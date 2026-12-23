//! What is read from the text of a script instead of from its values: which files it imports, and on which line a function stands.
use std::path::{Path, PathBuf};

/// Calls `note` with the script and every file its import statements can reach, theirs included. Statements that are never executed count too:
/// for a cache key a file too many does no harm.
pub(crate) fn imported(file: &Path, text: &str, dirs: &[PathBuf], note: &mut dyn FnMut(&Path)) {
    let mut seen = vec![file.to_path_buf()];
    let mut todo = vec![(file.to_path_buf(), text.to_string())];
    note(file);
    while let Some((at, text)) = todo.pop() {
        for (dots, path) in modules(&text) {
            // "from ..a import b" starts at a parent of the file's folder
            let up = at.ancestors().nth(dots).map(Path::to_path_buf);
            let bases = if dots > 0 { up.as_slice() } else { dirs };
            let Some(i) = bases.iter().position(|b| { let p = b.join(&path[0]); p.with_extension("py").is_file() || p.join("__init__.py").is_file() }) else { continue };
            // a module that appears in an earlier folder takes over, so its absence there is an input
            for b in &bases[..i] { let p = b.join(&path[0]); note(&p.with_extension("py")); note(&p.join("__init__.py")); }
            let base = &bases[i];
            let mut p = base.clone();
            for part in &path {
                p.push(part);
                for f in [p.with_extension("py"), p.join("__init__.py")] {
                    if seen.contains(&f) { continue; }
                    if let Ok(t) = std::fs::read_to_string(&f) { note(&f); seen.push(f.clone()); todo.push((f, t)); }
                }
            }
        }
    }
}
/// (leading dots, dotted path) of every import statement; `from a import b` also gives a.b, which may be a file
fn modules(text: &str) -> Vec<(usize, Vec<String>)> {
    let mut out = vec![];
    let text = text.replace("\\\n", " ").replace("\\\r\n", " ");
    let mut lines = text.lines();
    let split = |s: &str| s.split('.').map(|p| p.trim().to_string()).filter(|p| !p.is_empty()).collect::<Vec<_>>();
    while let Some(line) = lines.next() {
        for st in line.split('#').next().unwrap().split(';').map(str::trim) {
            // "try: import x" and the like
            let st = st.rfind(": ").map_or(st, |i| if st[i + 2..].starts_with("import ") || st[i + 2..].starts_with("from ") { &st[i + 2..] } else { st });
            if let Some(names) = st.strip_prefix("import ") {
                out.extend(names.split(',').map(|n| (0, split(n.split(" as ").next().unwrap()))));
            } else if let Some((from, names)) = st.strip_prefix("from ").and_then(|r| r.split_once(" import")) {
                let dots = from.trim().bytes().take_while(|&b| b == b'.').count();
                let mut names = names.to_string();
                if names.contains('(') { while !names.contains(')') { match lines.next() { Some(l) => { names.push(' '); names += l.split('#').next().unwrap(); } None => break } } }
                let base = split(from);
                out.push((dots, base.clone()));
                for n in names.split([',', '(', ')']).filter(|n| !n.trim().is_empty()) { let mut b = base.clone(); b.extend(split(n.split(" as ").next().unwrap())); out.push((dots, b)); }
            }
        }
    }
    out.retain(|m| !m.1.is_empty());
    out
}

/// Line of `def name(`, else of the first mention of 'title' in quotes, else 1.
pub(crate) fn line_of(text: &str, name: &str, title: &str) -> u32 {
    let def = |l: &str| l.trim_start().strip_prefix("def ").and_then(|r| r.trim_start().strip_prefix(name)).is_some_and(|r| r.trim_start().starts_with('('));
    text.lines().position(def).or_else(|| text.lines().position(|l| l.contains(&format!("'{title}'")) || l.contains(&format!("\"{title}\"")))).map_or(1, |i| i as u32 + 1)
}

/// whether `def name(..)` takes both *args and **kwargs
pub(crate) fn open(text: &str, name: &str) -> bool {
    let head = text.split(&format!("def {name}(")).nth(1).and_then(|t| t.split("):").next()).unwrap_or("");
    head.contains("**") && head.split(',').any(|p| { let p = p.trim_start(); p.starts_with('*') && !p.starts_with("**") && p.trim_end() != "*" })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn finds_import_statements() {
        let m = modules("import a, b.c as d  # x\nfrom e import (f,\n  g as h)\ntry: import i\nfrom . import j; from ..k import l\nx = 'import'");
        let text: Vec<String> = m.iter().map(|(d, p)| format!("{}{}", ".".repeat(*d), p.join("."))).collect();
        assert_eq!(text, ["a", "b.c", "e", "e.f", "e.g", "i", ".j", "..k", "..k.l"]);
        assert_eq!((line_of("a\n def f(x)\ndef ff(\n", "ff", ""), line_of("a\nb('q', lambda: 1)", "<lambda>", "q")), (3, 2));
    }
}
