//! `run file.py [args]` runs a script; `run --check dir..` only parses and compiles every .py file below the folders.
use script::{check, with_stack, Limits, Vm};
use std::path::{Path, PathBuf};

#[global_allocator]
static A: script::Pool = script::Pool;
fn files(p: &Path, o: &mut Vec<PathBuf>) {
    if p.is_file() { if p.extension().is_some_and(|e| e == "py") { o.push(p.into()); } return; }
    for e in std::fs::read_dir(p).into_iter().flatten().flatten() { files(&e.path(), o); }
}
fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    if a.first().is_some_and(|x| x == "--check") {
        let mut v = vec![];
        for d in &a[1..] { files(Path::new(d), &mut v); }
        let (t, mut bad, mut lines) = (std::time::Instant::now(), 0, 0);
        for f in &v {
            let text = std::fs::read_to_string(f).unwrap_or_default();
            lines += text.lines().count();
            if let Err(e) = check(&f.display().to_string(), &text) { bad += 1; println!("{e}\n"); }
        }
        println!("{} files, {lines} lines, {bad} failed, {:.1} ms", v.len(), t.elapsed().as_secs_f64() * 1e3);
        std::process::exit((bad > 0 || v.is_empty()) as i32);
    }
    let Some(f) = a.first() else { eprintln!("usage: run file.py [args] | run --check dir.."); std::process::exit(2) };
    let failed = with_stack(|l| {
        let mut vm = Vm::new(Limits { write_roots: vec![std::env::temp_dir()], ..l });
        vm.argv = a.clone();
        vm.run_file(f).map_err(|e| eprintln!("{e}")).is_err()
    });
    std::process::exit(failed as i32);
}
