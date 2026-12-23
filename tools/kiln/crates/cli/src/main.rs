//! `kiln`: arguments in, JSON lines out. See docs/API.md for the commands.
mod bench;
mod info;
mod mcp;
mod mem;
mod prune;
mod run;
mod sheet;
mod store;

use base::{bail, Error, Json, Res};
use run::{guard, show, Call, Opts, Project};
use std::io::{BufRead, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::Arc;

#[global_allocator]
static MEMORY: mem::Meter = mem::Meter;

const USAGE: &str = "kiln builds game assets from scripts. One JSON object a line on stdout; -v adds what happens on stderr, before or after the command.

  kiln run FILE[:asset] ... [-p name=value] [--draft] [--sheet] [--force] [--prune] [-o DIR]
                                         build; unchanged assets come from the cache; --prune removes what no asset makes now
  kiln check FILE[:asset] ...            everything but baking: names, materials, geometry, health of every part
  kiln sheet FILE.glb ... [--look L,..] [--mode normal,uv,wire,..] [--clip C,..|all|C@s] [--view V,..] [--compare OTHER.glb]
             [--node NAME] [--at X,Y,Z,SIZE] [--force] [-o DIR]
                                         contact sheet; V: front side back top three-quarter close, or azimuth:elevation; mode ao too;
                                         C@s: posed at s seconds; --at: close-up of SIZE around a point, z up as k.load has it
  kiln info FILE.glb ...                 nodes, triangles, maps, clips, extensions, size
  kiln diff A.glb B.glb                  what changed
  kiln eval CODE [-o DIR]                run a snippet (np and k are imported), print its last value; - reads it from stdin
  kiln repl                              snippets from stdin, names stay; an indented block ends with an empty line
  kiln docs [word ...]                   the script API: signatures with one line of help
  kiln init [DIR]                        a commented kiln.json and an example
  kiln mcp                               serve the same as MCP tools over stdio
  kiln bench                             time this build on this machine

exit codes: 0 all built, 1 something failed, 2 wrong usage, 3 over a budget of kiln.json
A job is given up after 600 s; the environment variable KILN_JOB_SECONDS changes that.
";

/// One line on stdout, whole even when several threads write. A reader that went away is not our problem.
pub fn write_line(s: &str) { let mut o = std::io::stdout().lock(); o.write_all(format!("{s}\n").as_bytes()).and_then(|_| o.flush()).ok(); }
fn emit(j: Json) { write_line(&j.dump()); }
/// "a, b" -> [a, b]
pub fn list(s: &str) -> Vec<String> { s.split(',').map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).collect() }

/// Positional arguments and options by their long name; `known`: (long, short, takes a value).
type Parsed = (Vec<String>, Vec<(&'static str, String)>);
fn parse(args: &[String], known: &[(&'static str, &str, bool)]) -> Res<Parsed> {
    let (mut pos, mut opts, mut it, mut plain) = (vec![], vec![], args.iter(), false);
    while let Some(a) = it.next() {
        if plain || !a.starts_with('-') || a == "-" { pos.push(a.clone()); continue; }
        if a == "--" { plain = true; continue; }
        let (name, given) = match a.split_once('=') { Some((n, v)) if n.starts_with("--") => (n, Some(v.to_string())), _ => (&a[..], None) };
        let Some(&(long, _, takes)) = known.iter().find(|k| k.0 == name || k.1 == name) else { bail!("unknown option {name}{}", script::suggest(name, known.iter().map(|k| k.0), true)) };
        let v = match (takes, given) {
            (true, Some(v)) => v,
            (true, None) => it.next().ok_or_else(|| Error(format!("{name} needs a value")))?.clone(),
            (false, None) => String::new(),
            (false, Some(_)) => bail!("{name} takes no value"),
        };
        opts.push((long, v));
    }
    Ok((pos, opts))
}

const V: (&str, &str, bool) = ("--verbose", "-v", false);
fn call(verbose: bool) -> Call {
    let log: run::Log = if verbose { Arc::new(|m| { writeln!(std::io::stderr().lock(), "{m}").ok(); }) } else { Arc::new(|_| ()) };
    Call::new(log, Box::new(emit), Box::new(|_, _, _| ()))
}

/// Err is wrong usage.
fn command(args: &[String]) -> Res<i32> {
    // "kiln -v run x.py"
    if let [v, cmd, rest @ ..] = args { if v == V.0 || v == V.1 { return command(&[&[cmd.clone(), v.clone()], rest].concat()); } }
    let Some(cmd) = args.first() else { eprint!("{USAGE}"); return Ok(2) };
    // "kiln run --help"; not for eval, whose argument is code
    if cmd != "eval" && args[1..].iter().any(|a| a == "--help" || a == "-h") { write_line(USAGE.trim_end()); return Ok(0); }
    let rest = &args[1..];
    let has = |o: &Parsed, n: &str| o.1.iter().any(|e| e.0 == n);
    let last = |o: &Parsed, n: &str| o.1.iter().rev().find(|e| e.0 == n).map(|e| e.1.clone());
    let some = |o: &Parsed, what: &str| if o.0.is_empty() { bail!("kiln {cmd} needs {what}") } else { Ok(()) };
    let at_most = |o: &Parsed, n: usize| match o.0.get(n) { Some(a) => bail!("kiln {cmd} takes no argument {a:?}"), None => Ok(()) };
    // one line per file, a failing one does not hide the others
    let each = |files: &[String], f: &dyn Fn(PathBuf) -> Res<Json>| {
        let mut code = 0;
        for a in files {
            let mut l = Json::obj([("file", a.as_str().into())]);
            match f(a.into()) { Ok(j) => for (k, v) in j.items() { l.set(k, v.clone()); }, Err(e) => { code = 1; l.set("ok", false); l.set("error", e.0); } }
            emit(l);
        }
        code
    };
    Ok(match &cmd[..] {
        "run" => {
            let o = parse(rest, &[("--param", "-p", true), ("--draft", "", false), ("--sheet", "", false), ("--force", "", false), ("--prune", "", false), ("--out", "-o", true), V])?;
            some(&o, "a script: kiln run props.py, or props.py:crate for one asset")?;
            let mut params: Vec<(String, Json)> = vec![];
            for (_, p) in o.1.iter().filter(|e| e.0 == "--param") {
                let Some((k, v)) = p.split_once('=') else { bail!("-p {p}: write it as name=value") };
                // what is no JSON is text, so that -p kind=oak needs no quotes; True and None are what a script author types
                let v = match v { "True" => true.into(), "False" => false.into(), "None" => Json::Null, _ => Json::parse(v).unwrap_or_else(|_| v.into()) };
                params.retain(|e| e.0 != k);
                params.push((k.into(), v));
            }
            run::run(&o.0, &Opts { params, draft: has(&o, "--draft"), sheet: has(&o, "--sheet"), force: has(&o, "--force"), prune: has(&o, "--prune"), out: last(&o, "--out").map(PathBuf::from) }, &call(has(&o, V.0)))
        }
        "check" => { let o = parse(rest, &[V])?; some(&o, "a script")?; run::check(&o.0, &call(has(&o, V.0))) }
        "sheet" => {
            let o = parse(rest, &[("--look", "-l", true), ("--mode", "-m", true), ("--clip", "-c", true), ("--view", "", true), ("--compare", "", true), ("--node", "", true), ("--at", "", true), ("--force", "", false), ("--out", "-o", true), V])?;
            some(&o, "a GLB file")?;
            let stem = |f: &String| Path::new(f).file_stem().map(|s| s.to_ascii_lowercase());
            for (i, f) in o.0.iter().enumerate() { if o.0[..i].iter().any(|g| stem(g) == stem(f)) { bail!("two files are named {}: their sheets would overwrite each other; draw them one at a time, each with its own -o folder", stem(f).unwrap_or_default().to_string_lossy()); } }
            let words = |n: &str| last(&o, n).map_or(vec![], |s| list(&s));
            let ask = sheet::Ask { looks: words("--look"), modes: words("--mode").iter().map(|m| view::Mode::parse(m)).collect::<Res<_>>()?, clips: words("--clip"), views: sheet::Ask::view(words("--view"))?, compare: last(&o, "--compare").map(PathBuf::from), node: last(&o, "--node"), at: last(&o, "--at").map(|s| sheet::Ask::at(&s)).transpose()? };
            let (out, cached, call) = (last(&o, "--out").map(PathBuf::from), !has(&o, "--force"), call(false));
            each(&o.0, &|f| {
                let (ask, out) = (ask.clone(), out.clone());
                guard(call.job(2 << 30), move |j| j.count(|| {
                    let (p, name, d) = sheet::of_file(&f, &ask, cached)?;
                    // a file outside any project gets its sheet beside it
                    let dir = out.unwrap_or_else(|| if p.real { p.dir("report") } else { f.parent().map_or(PathBuf::new(), PathBuf::from) });
                    let mut l = Json::obj([("ok", true.into()), ("sheet", sheet::save(&p, &dir, &name, &d)?)]);
                    if !d.notes.is_empty() { l.set("notes", Json::Arr(d.notes.iter().map(|n| n.as_str().into()).collect())); }
                    Ok(l)
                }))
            })
        }
        "info" => { let o = parse(rest, &[])?; some(&o, "a GLB file")?; let c = call(false); each(&o.0, &|f| guard(c.job(2 << 30), move |j| j.count(|| info::info(&f)))) }
        "diff" => {
            let o = parse(rest, &[])?;
            let [a, b] = &o.0[..] else { bail!("kiln diff needs two GLB files") };
            let (a, b) = (PathBuf::from(a), PathBuf::from(b));
            match guard(call(false).job(2 << 30), move |j| j.count(|| info::diff(&a, &b))) { Ok(j) => { emit(j); 0 } Err(e) => { emit(Json::obj([("ok", false.into()), ("error", e.0.into())])); 1 } }
        }
        "eval" => {
            // code may start with a minus: only these words are options
            let (mut code, mut out, mut verbose, mut it) = (vec![], None, false, rest.iter());
            while let Some(a) = it.next() {
                match &a[..] {
                    "-v" | "--verbose" => verbose = true,
                    "-o" | "--out" => out = Some(PathBuf::from(it.next().ok_or_else(|| Error(format!("{a} needs a value")))?)),
                    _ => code.push(a),
                }
            }
            let code = match &code[..] { [c] if *c == "-" => { let mut s = String::new(); std::io::stdin().read_to_string(&mut s)?; s } [c] => (*c).clone(), _ => bail!("kiln eval needs one argument, the code in quotes, or - to read it from stdin") };
            let p = Project::of(Path::new("."))?;
            let call = call(verbose);
            let log = call.log.clone();
            let env = kit::Env { out, log: Arc::new(move |m| log(m)), ..kit::Env::new((*p.profile).clone()) };
            snippet(guard(call.job(p.limit()), move |j| { let env = kit::Env { cancel: j.cancel.clone(), ..env }; j.track(|| kit::eval(&code, &env)) }))
        }
        "repl" => { at_most(&parse(rest, &[])?, 0)?; repl()? }
        "docs" => { let o = parse(rest, &[])?; let t = kit::docs(&o.0.join(" ")); write_line(t.trim_end()); 0 }
        "init" => { let o = parse(rest, &[])?; at_most(&o, 1)?; init(Path::new(o.0.first().map_or(".", |d| d)))? }
        "mcp" => { at_most(&parse(rest, &[])?, 0)?; mcp::serve() }
        "bench" => { at_most(&parse(rest, &[])?, 0)?; bench::run()? }
        "help" | "--help" | "-h" => { write_line(USAGE.trim_end()); 0 }
        "--version" | "-V" => { write_line(&format!("kiln {}", store::build_id())); 0 }
        c => bail!("unknown command {c}{}", script::suggest(c, ["run", "check", "sheet", "info", "diff", "eval", "repl", "docs", "init", "mcp", "bench"].into_iter(), true)),
    })
}

/// Prints a snippet's result, returns the exit code.
fn snippet(r: Res<String>) -> i32 {
    let (l, c) = match r { Ok(v) => (Json::obj([("ok", true.into()), ("value", v.into())]), 0), Err(e) => (Json::obj([("ok", false.into()), ("error", e.0.into())]), 1) };
    emit(l);
    c
}
/// One line is one snippet; one that opens a block, a bracket or a decorator goes on to the next empty line.
fn repl() -> Res<i32> {
    let p = Project::of(Path::new("."))?;
    let mut r = kit::Repl::new(&kit::Env::new((*p.profile).clone()));
    let (mut code, mut open, mut bad) = (String::new(), false, 0);
    for l in std::io::stdin().lock().lines().map(|l| l.map(Some)).chain(std::iter::once(Ok(None))) {
        match l? {
            Some(l) => {
                let t = l.trim_end();
                if code.is_empty() { open = t.starts_with('@') || t.ends_with([':', '(', '[', '{', ',', '\\']) || t.matches("'''").count() % 2 == 1 || t.matches("\"\"\"").count() % 2 == 1; }
                if !t.is_empty() || !code.is_empty() { code += &l; code.push('\n'); }
                if open && !t.is_empty() { continue; }
            }
            None => open = false,
        }
        if !code.trim().is_empty() { bad |= snippet(r.eval(&code)); }
        code.clear();
    }
    Ok(bad)
}

/// Writes a project to start from; never replaces a file.
fn init(dir: &Path) -> Res<i32> {
    let files = [(dir.join("kiln.json"), include_str!("init/kiln.json")), (dir.join("props.py"), include_str!("init/props.py"))];
    for (p, _) in &files { if p.exists() { emit(Json::obj([("ok", false.into()), ("error", format!("{} exists already; nothing was written", show(p)).into())])); return Ok(1); } }
    std::fs::create_dir_all(dir)?;
    for (p, t) in &files { std::fs::write(p, t)?; }
    emit(Json::obj([("ok", true.into()), ("files", files.iter().map(|f| show(&f.0)).collect::<Vec<_>>().into()), ("next", format!("kiln run {} --sheet", show(&files[1].0)).into())]));
    Ok(0)
}

fn main() {
    mem::init();
    run::quiet_panics();
    let args: Vec<String> = std::env::args_os().skip(1).map(|a| a.to_string_lossy().into_owned()).collect();
    let code = base::simd::check_cpu().and_then(|_| command(&args)).unwrap_or_else(|e| { emit(Json::obj([("ok", false.into()), ("error", e.0.into())])); 2 });
    mem::leave();
    std::process::exit(code);
}
