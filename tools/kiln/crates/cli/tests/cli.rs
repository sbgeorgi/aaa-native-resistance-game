//! Drives the real binary in projects of its own.
use base::{hash::hash, Json};
use std::io::{BufRead, BufReader, Write};
use std::path::PathBuf;
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::time::{Duration, Instant};

struct Proj(PathBuf);
impl Drop for Proj { fn drop(&mut self) { std::fs::remove_dir_all(&self.0).ok(); } }
struct Out { code: i32, lines: Vec<Json>, text: String }
impl Out {
    fn of(&self, id: &str) -> &Json { self.lines.iter().find(|l| get(l, "id") == id).unwrap_or_else(|| panic!("no line for {id}: {}", self.text)) }
}
fn get<'a>(j: &'a Json, k: &str) -> &'a str { j.get(k).and_then(|s| s.str()).unwrap_or("") }
fn is(j: &Json, k: &str) -> bool { j.get(k).and_then(|b| b.bool()) == Some(true) }

/// small maps keep the tests quick
const CONF: &str = r#"{ "classes": { "prop": { "size": 64, "maps": {"normal": 64, "orm": 64} } } }"#;
const TWO: &str = "import kiln as k
from parts import side
@k.asset('box', variants={'big': {'w': 2.}})
def box(w=1.): return k.Part(k.box((w, side(), 1)), mat=paint())
@k.asset('ball')
def ball(): return k.Part(k.sphere(.5) if hasattr(k, 'sphere') else k.box(.5), mat=paint())
@k.material
def paint(): return k.Mat(base=k.mix(k.hex('#aa3311'), k.hex('#2244aa'), k.fbm(k.P * 4)))
";
/// spends many kernel calls, so that it can be cut or cancelled
const SLOW: &str = "import kiln as k
@k.asset('slow')
def slow():
    b = k.box(1)
    for i in range(1000000): b = b.at((0, 0, .001)); k.bevel(b, .01, 3)
    return b
";
fn proj(name: &str, files: &[(&str, &str)]) -> Proj {
    let d = std::env::temp_dir().join(format!("kiln-cli-{}-{name}", std::process::id()));
    std::fs::remove_dir_all(&d).ok();
    std::fs::create_dir_all(d.join("tmp")).unwrap();
    let p = Proj(d);
    p.put("kiln.json", CONF);
    for (f, t) in files { p.put(f, t); }
    p
}
impl Proj {
    fn put(&self, f: &str, t: &str) { let p = self.0.join(f); std::fs::create_dir_all(p.parent().unwrap()).unwrap(); std::fs::write(p, t).unwrap(); }
    fn cmd(&self, args: &[&str]) -> Command {
        let mut c = Command::new(env!("CARGO_BIN_EXE_kiln"));
        // a budget folder of its own: other kilns on the machine must not slow the test
        c.args(args).current_dir(&self.0).env("TMP", self.0.join("tmp")).env("TEMP", self.0.join("tmp")).env("TMPDIR", self.0.join("tmp")).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::piped());
        c
    }
    fn wait(c: Child) -> Out {
        let o = c.wait_with_output().unwrap();
        let text = String::from_utf8(o.stdout).unwrap();
        let err = String::from_utf8_lossy(&o.stderr).into_owned();
        assert!(!err.contains("panicked"), "{err}");
        Out { code: o.status.code().unwrap_or(-1), lines: text.lines().filter_map(|l| Json::parse(l).ok()).collect(), text: text + &err }
    }
    fn kiln(&self, args: &[&str]) -> Out { Proj::wait(self.cmd(args).spawn().unwrap()) }
    /// hash of every file below a folder
    fn files(&self, d: &str) -> Vec<(String, String)> {
        let mut v = vec![];
        let mut todo = vec![self.0.join(d)];
        while let Some(d) = todo.pop() {
            for e in std::fs::read_dir(d).into_iter().flatten().flatten() { let p = e.path(); if p.is_dir() { todo.push(p) } else { v.push((p.strip_prefix(&self.0).unwrap().to_string_lossy().replace('\\', "/"), hash(&std::fs::read(&p).unwrap()))) } }
        }
        v.sort();
        v
    }
    fn glbs(&self) -> Vec<(String, String)> { self.files("build").into_iter().filter(|f| f.0.ends_with(".glb")).collect() }
}

#[test]
fn builds_and_remembers() {
    let p = proj("run", &[("two.py", TWO), ("lib/parts.py", "def side(): return 1.\n")]);
    let a = p.kiln(&["run", "two.py", "--sheet"]);
    assert_eq!((a.code, a.lines.len()), (0, 3), "{}", a.text);
    let l = a.of("box");
    assert!(is(l, "ok") && l.get("cached").is_none() && l.get("seconds").is_some() && l.get("files").unwrap().get("build/box.glb").is_some_and(|k| k.num() > Some(0.5)), "{}", a.text);
    assert!(std::fs::read(p.0.join(get(l, "sheet"))).unwrap().starts_with(&[0xff, 0xd8]));
    assert!(p.0.join("build/reports/box.json").is_file());
    assert_eq!(p.files(".kiln/tmp"), []);
    let first = p.glbs();
    assert_eq!(first.len(), 6, "each with one LOD: {first:?}");

    let b = p.kiln(&["run", "two.py", "--sheet"]);
    assert!(b.code == 0 && b.lines.len() == 3 && b.lines.iter().all(|l| is(l, "cached")), "{}", b.text);
    // lost and damaged outputs come back from the cache
    std::fs::remove_file(p.0.join("build/ball.glb")).unwrap();
    std::fs::write(p.0.join("build/box.glb"), "x").unwrap();
    assert!(p.kiln(&["run", "two.py"]).lines.iter().all(|l| is(l, "cached")));
    assert_eq!(p.glbs(), first);
    // the same bytes without the cache, with one thread too
    assert!(p.kiln(&["run", "two.py", "--force"]).lines.iter().all(|l| !is(l, "cached")));
    assert_eq!(p.glbs(), first);

    // an imported module, a parameter and the settings are part of the key
    p.put("lib/parts.py", "def side(): return 3.\n");
    let c = p.kiln(&["run", "two.py"]);
    assert!(!is(c.of("box"), "cached"), "{}", c.text);
    assert_ne!(p.glbs(), first);
    p.put("lib/parts.py", "def side(): return 1.\n");
    assert!(p.kiln(&["run", "two.py"]).lines.iter().all(|l| is(l, "cached")), "going back is a hit");
    assert_eq!(p.glbs(), first);
    let one = |args: &[&str]| { let o = p.kiln(args); assert_eq!((o.code, o.lines.len()), (0, 1), "{}", o.text); is(&o.lines[0], "cached") };
    assert!(!one(&["run", "two.py:box", "-p", "w=1.5"]) && one(&["run", "two.py:box", "-p", "w=1.5"]) && one(&["run", "./two.py:box"]));
    assert!(!one(&["run", "two.py:box", "--draft", "-o", "elsewhere"]) && p.0.join("elsewhere/box.glb").is_file());
    p.put("kiln.json", &CONF.replace("64, \"maps\"", "32, \"tris\": 900, \"maps\""));
    assert!(!one(&["run", "two.py:box"]));
    p.put("kiln.json", &CONF.replace("{ \"classes\"", "{ \"limits\": {\"threads\": 1}, \"classes\""));
    p.kiln(&["run", "two.py", "--force"]);
    assert_eq!(p.glbs(), first, "one thread");
}

#[test]
fn failures_stay_with_their_asset() {
    let p = proj("fail", &[("mix.py", "import kiln as k
@k.asset('good')
def good(): return k.box(1)
@k.asset('bad')
def bad():
    return k.box(1).nothing()
@k.asset('fat', cap_kb=1)
def fat(): return k.box(1)
"), ("syntax.py", "def f(:\n"), ("empty.py", "x = 1\n"), ("twin.py", "import kiln as k\n@k.asset('good')\ndef g(): return k.box(2)\n")]);
    let o = p.kiln(&["run", "mix.py"]);
    assert!(o.code == 1 && o.lines.len() == 3 && is(o.of("good"), "ok"), "{}", o.text);
    assert!(get(o.of("bad"), "error").starts_with("mix.py:6: "), "{}", o.text);
    assert!(get(o.of("fat"), "error").contains("over budget: "), "{}", o.text);
    assert_eq!(p.kiln(&["run", "mix.py:fat"]).code, 3, "only over a budget");
    let o = p.kiln(&["run", "syntax.py", "empty.py", "none.py", "mix.py:good", "mix.py:goood"]);
    assert!(o.code == 1 && o.lines.len() == 5 && is(o.of("good"), "ok") && o.text.contains("syntax.py:1") && o.text.contains("registers no asset") && o.text.contains("no script at none.py") && o.text.contains("did you mean"), "{}", o.text);
    assert!(p.kiln(&["run", "mix.py:good", "twin.py"]).text.contains("both have an asset 'good'"));

    let o = p.kiln(&["check", "mix.py"]);
    assert!(o.code == 1 && is(o.of("good"), "ok") && o.of("good").get("nodes").is_some() && !is(o.of("bad"), "ok"), "{}", o.text);
    assert_eq!(p.kiln(&["check", "mix.py:good"]).code, 0);
    for (args, say) in [(&["run"][..], "needs a script"), (&["run", "--drft", "x.py"], "--draft"), (&["bild"], "unknown command"), (&["run", "x.py", "-p", "w"], "name=value"), (&["diff", "a"], "two"), (&["sheet", "x.glb", "--mode", "nrmal"], "normal"), (&["run", "x.py", "-o"], "needs a value"), (&[], "")] {
        let o = p.kiln(args);
        assert!(o.code == 2 && o.text.contains(say), "{args:?} {}", o.text);
    }
    p.put("kiln.json", r#"{ "clases": {} }"#);
    assert!(p.kiln(&["run", "mix.py"]).text.contains("classes"));
}

#[test]
fn an_asset_over_its_memory_fails_alone() {
    let p = proj("memory", &[("big.py", "import numpy as np\nimport kiln as k
@k.asset('small')
def small(): return k.box(1)
@k.asset('many')
def many():
    keep = []
    for i in range(100): keep.append(np.ones(1000000)); k.box(1)
    return k.box(1)
@k.asset('one')
def one(): return k.Part(k.box(float(np.ones(80000000).sum())))
")]);
    p.put("kiln.json", r#"{ "limits": { "mem_mb": 120 }, "classes": { "prop": { "size": 64, "maps": {"normal": 64, "orm": 64} } } }"#);
    let o = p.kiln(&["run", "big.py"]);
    assert!(o.code == 1 && is(o.of("small"), "ok"), "{}", o.text);
    for id in ["many", "one"] { assert!(get(o.of(id), "error").contains("more than 120 MB"), "{}", o.text); }
}

#[test]
fn two_processes_and_a_kill() {
    let p = proj("two", &[("two.py", TWO), ("lib/parts.py", "def side(): return 1.\n"), ("slow.py", SLOW)]);
    let args = ["run", "two.py", "--sheet"];
    let (a, b) = (p.cmd(&args).spawn().unwrap(), p.cmd(&args).spawn().unwrap());
    let (a, b) = (Proj::wait(a), Proj::wait(b));
    assert!(a.code == 0 && b.code == 0, "{} {}", a.text, b.text);
    let good = p.files("build");
    assert_eq!(p.files(".kiln/tmp"), []);

    // a killed process holds a reservation; the next one must see that it is gone
    let mut k = p.cmd(&["run", "slow.py"]).spawn().unwrap();
    let held = || std::fs::read_dir(p.0.join("tmp/kiln-budget")).is_ok_and(|mut d| d.any(|e| e.unwrap().path().extension().is_some_and(|e| e == "mb")));
    let t = Instant::now();
    while !held() && t.elapsed() < Duration::from_secs(20) { std::thread::sleep(Duration::from_millis(5)); }
    std::thread::sleep(Duration::from_millis(100));
    assert!(k.try_wait().unwrap().is_none(), "it should still run");
    k.kill().unwrap();
    k.wait().unwrap();
    assert!(held(), "the kill left its file behind");
    let t = Instant::now();
    assert_eq!(p.kiln(&["run", "two.py", "--force", "--sheet"]).code, 0);
    assert!(t.elapsed() < Duration::from_secs(20) && !held());

    // cut a build at several moments: whatever is there is whole, and the next run repairs the rest
    for ms in [15, 40, 80, 160, 320] {
        std::fs::remove_dir_all(p.0.join("build")).unwrap();
        let mut k = p.cmd(&["run", "two.py", "--sheet", "--force"]).spawn().unwrap();
        std::thread::sleep(Duration::from_millis(ms));
        k.kill().ok();
        k.wait().unwrap();
        for f in p.files("build") { if !f.0.ends_with(".json") { assert!(good.contains(&f), "{} after {ms} ms", f.0); } else { Json::parse(&std::fs::read_to_string(p.0.join(&f.0)).unwrap()).unwrap(); } }
        assert_eq!(p.kiln(&["run", "two.py", "--sheet"]).code, 0);
        assert_eq!(p.files("build").iter().filter(|f| !f.0.ends_with(".json")).collect::<Vec<_>>(), good.iter().filter(|f| !f.0.ends_with(".json")).collect::<Vec<_>>());
    }
}

#[test]
fn looks_at_files() {
    let p = proj("look", &[("two.py", TWO), ("lib/parts.py", "def side(): return 1.\n")]);
    assert_eq!(p.kiln(&["run", "two.py"]).code, 0);
    let o = p.kiln(&["info", "build/box.glb", "kiln.json", "none.glb"]);
    let l = &o.lines[0];
    assert!(o.code == 1 && l.get("tris").unwrap().idx() == Some(12) && l.get("maps").is_some() && l.get("size_m").unwrap().dump() == "[1,1,1]", "{}", o.text);
    assert!(get(&o.lines[1], "error").contains("kiln.json") && get(&o.lines[2], "error").contains("cannot read"), "{}", o.text);
    assert!(is(&p.kiln(&["diff", "build/box.glb", "build/box.glb"]).lines[0], "same"));
    let o = p.kiln(&["diff", "build/box.glb", "build/box-big.glb"]);
    assert!(!is(&o.lines[0], "same") && o.text.contains("size_m"), "{}", o.text);

    let o = p.kiln(&["sheet", "build/box.glb", "--look", "studio,day", "--mode", "uv"]);
    let s = o.lines[0].get("sheet").unwrap().arr().to_vec();
    assert!(o.code == 0 && s.len() == 2 && s[1].str() == Some("build/reports/box.sheet-day.jpg") && p.0.join(s[1].str().unwrap()).is_file(), "{}", o.text);
    assert!(p.kiln(&["sheet", "build/box.glb", "--look", "stduio"]).text.contains("studio"));
    assert!(p.kiln(&["sheet", "build/box.glb", "--clip", "walk"]).text.contains("the file has none"));
    // cut files are errors, not crashes
    let b = std::fs::read(p.0.join("build/box.glb")).unwrap();
    for n in [0, 3, 12, 20, 200, b.len() / 2, b.len() - 1] {
        std::fs::write(p.0.join("cut.glb"), &b[..n]).unwrap();
        for c in ["info", "sheet"] { let o = p.kiln(&[c, "cut.glb"]); assert!(o.code == 1 && !o.text.contains("kiln itself"), "{n} {}", o.text); }
    }
}

#[test]
fn snippets_docs_and_init() {
    let p = proj("misc", &[]);
    let o = p.kiln(&["eval", "print('hi')\n6 * 7"]);
    assert_eq!(get(&o.lines[0], "value"), "hi\n42", "{}", o.text);
    let o = p.kiln(&["eval", "1 +\n"]);
    assert!(o.code == 1 && get(&o.lines[0], "error").contains("SyntaxError"), "{}", o.text);
    let mut c = p.cmd(&["repl"]).stdin(Stdio::piped()).spawn().unwrap();
    c.stdin.take().unwrap().write_all(b"x = 2\ndef f(a):\n    return a * x\n\nf(21)\nnope\nx").unwrap();
    let o = Proj::wait(c);
    let l: Vec<String> = o.lines.iter().map(|l| l.get("value").map_or("error".into(), |v| v.str().unwrap().into())).collect();
    assert_eq!((l, o.code), (["", "", "42", "error", "2"].map(String::from).to_vec(), 1), "{}", o.text);
    assert!(p.kiln(&["docs", "bevel"]).text.contains("k.bevel(mesh"));

    let o = p.kiln(&["init"]);
    assert!(o.code == 1 && o.text.contains("exists already") && std::fs::read_to_string(p.0.join("kiln.json")).unwrap() == CONF);
    assert_eq!(p.kiln(&["init", "new"]).code, 0);
    let o = p.kiln(&["check", "new/props.py"]);
    assert!(o.code == 0 && o.lines.len() == 2, "{}", o.text);
}

struct Mcp { child: Child, to: ChildStdin, from: BufReader<ChildStdout> }
impl Mcp {
    fn send(&mut self, s: &str) { writeln!(self.to, "{s}").unwrap(); }
    fn read(&mut self) -> Json { let mut l = String::new(); self.from.read_line(&mut l).unwrap(); Json::parse(&l).unwrap_or_else(|e| panic!("{e}: {l}")) }
    fn ask(&mut self, s: &str) -> Json { self.send(s); self.read() }
    fn call(&mut self, id: u32, name: &str, args: &str) -> Json { self.ask(&format!(r#"{{"jsonrpc":"2.0","id":{id},"method":"tools/call","params":{{"name":"{name}","arguments":{args}}}}}"#)) }
}
fn text(j: &Json) -> &str { j.get("result").and_then(|r| r.get("content")?.at(0)).map_or("", |c| get(c, "text")) }

#[test]
fn an_mcp_session() {
    let p = proj("mcp", &[("two.py", TWO), ("lib/parts.py", "def side(): return 1.\n"), ("slow.py", SLOW)]);
    let mut child = p.cmd(&["mcp"]).stdin(Stdio::piped()).stderr(Stdio::null()).spawn().unwrap();
    let mut m = Mcp { to: child.stdin.take().unwrap(), from: BufReader::new(child.stdout.take().unwrap()), child };
    let r = m.ask(r#"{"jsonrpc":"2.0","id":0,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"t","version":"1"}}}"#);
    let r = r.get("result").unwrap();
    assert_eq!((get(r, "protocolVersion"), get(r.get("serverInfo").unwrap(), "name")), ("2024-11-05", "kiln"));
    m.send(r#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#);
    let r = m.ask(r#"{"jsonrpc":"2.0","id":"a","method":"tools/list"}"#);
    let tools: Vec<&str> = r.get("result").unwrap().get("tools").unwrap().arr().iter().map(|t| { assert!(t.get("inputSchema").is_some()); get(t, "name") }).collect();
    assert_eq!((tools, get(&r, "id")), (vec!["run", "check", "sheet", "eval", "info", "docs"], "a"));

    // progress comes before the answer, once per asset
    m.send(r#"{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"run","_meta":{"progressToken":"p"},"arguments":{"files":["two.py"]}}}"#);
    for i in 1..4 { let n = m.read(); let q = n.get("params").unwrap(); assert_eq!((get(&n, "method"), q.get("progress").unwrap().idx(), q.get("total").unwrap().idx(), get(q, "progressToken")), ("notifications/progress", Some(i), Some(3), "p")); }
    let r = m.read();
    assert!(text(&r).lines().count() == 3 && r.get("result").unwrap().get("isError").is_none(), "{}", r.dump());
    assert_eq!(text(&m.call(2, "run", r#"{"files":["two.py"]}"#)).matches("\"cached\":true").count(), 3);
    let r = m.call(3, "sheet", r#"{"file":"build/box.glb"}"#);
    let c = r.get("result").unwrap().get("content").unwrap().at(0).unwrap();
    assert!((get(c, "type"), get(c, "mimeType")) == ("image", "image/jpeg") && get(c, "data").starts_with("/9j/"));
    assert_eq!(text(&m.call(4, "eval", r#"{"code":"x = 5"}"#)), "");
    assert_eq!(text(&m.call(5, "eval", r#"{"code":"x + 1"}"#)), "6");
    let r = m.call(6, "run", r#"{"files":["none.py"]}"#);
    assert!(is(r.get("result").unwrap(), "isError") && text(&r).contains("no script"), "{}", r.dump());
    assert!(text(&m.call(7, "docs", r#"{"word":"bevel"}"#)).contains("k.bevel(") && text(&m.call(8, "info", r#"{"file":"build/box.glb"}"#)).contains("\"tris\":12"));
    assert!(text(&m.call(9, "check", r#"{"files":["two.py:ball"]}"#)).contains("\"id\":\"ball\""));

    // garbage gets an answer and the server lives on
    for (s, code) in [("{", -32700.0), ("[]", -32600.0), (r#"{"id":1}"#, -32600.0), (r#"{"id":1,"method":"nope"}"#, -32601.0), (r#"{"id":1,"method":"tools/call"}"#, -32602.0)] {
        assert_eq!(m.ask(s).get("error").unwrap().get("code").unwrap().num(), Some(code), "{s}");
    }
    let r = m.call(12, "docs", r#"{"words":"bevel"}"#);
    assert!(is(r.get("result").unwrap(), "isError") && text(&r).contains("did you mean") && text(&r).contains("word"), "{}", r.dump());
    assert!(is(m.call(10, "nope", "{}").get("result").unwrap(), "isError") && is(m.call(11, "run", "3").get("result").unwrap(), "isError"));

    // others are served while one works; a cancelled one is not answered, a snippet neither, and its session goes on
    m.send(r#"{"jsonrpc":"2.0","id":20,"method":"tools/call","params":{"name":"run","arguments":{"files":["slow.py"]}}}"#);
    m.send(r#"{"jsonrpc":"2.0","id":21,"method":"tools/call","params":{"name":"eval","arguments":{"code":"for i in range(10000000): k.box(1)"}}}"#);
    assert!(m.ask(r#"{"id":22,"method":"ping"}"#).get("result").is_some());
    std::thread::sleep(Duration::from_millis(100));
    for i in [20, 21] { m.send(&format!(r#"{{"jsonrpc":"2.0","method":"notifications/cancelled","params":{{"requestId":{i}}}}}"#)); }
    let t = Instant::now();
    assert_eq!(text(&m.call(23, "eval", r#"{"code":"x + 2"}"#)), "7");
    assert!(t.elapsed() < Duration::from_secs(5), "{:?}", t.elapsed());

    // a loop with no cancel point does not hold up the next snippet either
    m.send(r#"{"jsonrpc":"2.0","id":24,"method":"tools/call","params":{"name":"eval","arguments":{"code":"while True: pass"}}}"#);
    std::thread::sleep(Duration::from_millis(100));
    m.send(r#"{"jsonrpc":"2.0","method":"notifications/cancelled","params":{"requestId":24}}"#);
    let t = Instant::now();
    assert_eq!(text(&m.call(25, "eval", r#"{"code":"1 + 1"}"#)), "2");
    assert!(t.elapsed() < Duration::from_secs(8), "{:?}", t.elapsed());

    // the end of the input ends the server, with work under way
    m.send(r#"{"jsonrpc":"2.0","id":30,"method":"tools/call","params":{"name":"run","arguments":{"files":["slow.py"]}}}"#);
    let Mcp { mut child, to, .. } = m;
    drop(to);
    let t = Instant::now();
    while child.try_wait().unwrap().is_none() { assert!(t.elapsed() < Duration::from_secs(5)); std::thread::sleep(Duration::from_millis(5)); }
}

#[test]
fn files_do_not_depend_on_the_number_of_threads() {
    let of = |n: &str| {
        let p = proj(&format!("threads{n}"), &[("two.py", TWO), ("lib/parts.py", "def side(): return 1.\n")]);
        p.put("kiln.json", &CONF.replacen('{', &format!("{{ \"limits\": {{\"threads\": {n}}},"), 1));
        let r = p.kiln(&["run", "two.py", "--sheet"]);
        assert_eq!(r.code, 0, "{}", r.text);
        p.files("build").into_iter().filter(|f| !f.0.ends_with(".json")).collect::<Vec<_>>()
    };
    let one = of("1");
    assert!(one.len() == 9 && one == of("5"), "6 GLBs and 3 sheets: {one:?}");
}

/// What a script only looked at is an input too: a file that was not there, the names in a folder, a module that another now hides.
#[test]
fn what_a_script_looked_for_is_part_of_the_key() {
    let p = proj("looked", &[("lib/m.py", "W = 1.\n"), ("parts/a", ""), ("s.py", "import os, m, kiln as k
@k.asset
def thing(): return k.Part(k.box((m.W, 2. if os.path.exists('flag') else 1., len(os.listdir('parts')))), mat=k.Mat(base=k.hex('#aa3311')))
")]);
    let cached = |why: &str| {
        let r = p.kiln(&["run", "s.py"]);
        assert_eq!(r.code, 0, "{why}: {}", r.text);
        is(r.of("thing"), "cached")
    };
    assert!(!cached("first") && cached("again"));
    p.put("other/o.py", "D = 1.\n");
    p.put("s.py", &std::fs::read_to_string(p.0.join("s.py")).unwrap().replacen("import os, ", "import sys\nsys.path.append('other')\nimport o, os, ", 1).replacen("len(os.listdir('parts'))", "o.D * len(os.listdir('parts'))", 1));
    assert!(!cached("a folder added to sys.path") && cached("again"));
    for (f, t) in [("flag", ""), ("parts/b", ""), ("m.py", "W = 3.\n"), ("other/o.py", "D = 2.\n")] {
        p.put(f, t);
        assert!(!cached(f) && cached(f), "{f}");
    }
}

#[test]
fn loops_nothing_can_stop_are_left_behind() {
    let p = proj("stuck", &[("re.py", "import re, kiln as k\n@k.asset\ndef a():\n    re.match('(a+)+b', 'a' * 60)\n    return k.box(1)\n"),
        ("two.py", "import kiln as k\n@k.asset('Box')\ndef a(): return k.box(1)\n@k.asset('box')\ndef b(): return k.box(2)\n")]);
    let mut c = p.cmd(&["run", "re.py"]);
    let r = Proj::wait(c.env("KILN_JOB_SECONDS", "1").spawn().unwrap());
    assert!(r.code == 1 && r.text.contains("stopped after 1 s"), "{}", r.text);
    // a loop without a k.* call is cut and gives its thread back
    p.put("loop.py", "import numpy as np, kiln as k\n@k.asset\ndef a():\n    while True: x = np.zeros(10) + 1\n");
    let r = Proj::wait(p.cmd(&["run", "loop.py"]).env("KILN_JOB_SECONDS", "1").spawn().unwrap());
    assert!(r.code == 1 && r.text.contains("stopped after 1 s") && !r.text.contains("held until"), "{}", r.text);
    // one file on Windows
    let r = p.kiln(&["run", "two.py"]);
    assert!(r.code == 1 && r.text.contains("would write the same files"), "{}", r.text);
    // a silly thread count is not obeyed
    p.put("kiln.json", &CONF.replacen('{', "{ \"limits\": {\"threads\": 1000000000},", 1));
    assert_eq!(p.kiln(&["run", "two.py:box"]).code, 0);
}

fn jpeg_width(p: &std::path::Path) -> usize {
    let b = std::fs::read(p).unwrap();
    let i = b.windows(2).position(|w| w == [0xff, 0xc0]).unwrap();
    usize::from(b[i + 7]) << 8 | usize::from(b[i + 8])
}

#[test]
fn sizes_are_in_metres_and_units_point_to_scale() {
    let p = proj("units", &[("a.py", "import kiln as k\n@k.asset('box')\ndef a(): return k.box((1, 2, 3))\n")]);
    p.put("kiln.json", &CONF.replacen('{', "{ \"export\": {\"scale\": 100},", 1));
    assert_eq!(p.kiln(&["run", "a.py"]).code, 0);
    let r = p.kiln(&["info", "build/box.glb"]);
    assert!(r.text.contains("\"size_m\":[1,3,2]") && r.text.contains("\"units_per_m\":100"), "{}", r.text);
    p.put("kiln.json", r#"{ "export": {"units": "cm"} }"#);
    let r = p.kiln(&["check", "a.py"]);
    assert!(r.code != 0 && r.text.contains("scale") && !r.text.contains("mean \\\"up"), "{}", r.text);
}

#[test]
fn views_compare_and_tiles() {
    let tile = "import kiln as k\n@k.asset('tile', kind='texture', size=1)\ndef a(): return k.Part(k.grid(1, 1), mat=paint())\n@k.material\ndef paint(): return k.Mat(base=k.mix(k.hex('#aa3311'), k.hex('#2244aa'), k.fbm(k.P * 4)))\n";
    let p = proj("views", &[("a.py", "import kiln as k\n@k.asset('box')\ndef a(): return k.box(1)\n@k.asset('long')\ndef b(): return k.box((2, 1, 1))\n"), ("t.py", tile)]);
    assert_eq!(p.kiln(&["run", "a.py"]).code, 0);
    let r = p.kiln(&["sheet", "build/box.glb", "--view", "front,three-quarter,45:20"]);
    assert_eq!(r.code, 0, "{}", r.text);
    assert_eq!(jpeg_width(&p.0.join("build/reports/box.sheet.jpg")), 1600);
    let r = p.kiln(&["sheet", "build/box.glb", "--compare", "build/long.glb"]);
    assert_eq!(r.code, 0, "{}", r.text);
    assert!(p.0.join("build/reports/box.compare.jpg").is_file(), "{}", r.text);
    // two rows more for a mode
    let height = || { let b = std::fs::read(p.0.join("build/reports/box.compare.jpg")).unwrap(); img::jpeg_decode(&b).unwrap().h };
    let one = height();
    let r = p.kiln(&["sheet", "build/box.glb", "--compare", "build/long.glb", "--mode", "wire"]);
    assert_eq!((r.code, height()), (0, one * 2), "{}", r.text);
    let r = p.kiln(&["sheet", "build/box.glb", "--compare", "build/long.glb", "--clip", "all"]);
    assert!(r.code != 0 && r.text.contains("neither file has clips"), "{}", r.text);
    let r = p.kiln(&["sheet", "build/box.glb", "draft/box.glb", "-o", "s"]);
    assert!(r.code == 2 && r.text.contains("overwrite each other"), "{}", r.text);
    let r = p.kiln(&["sheet", "build/box.glb", "--view", "sideways"]);
    assert!(r.code == 2 && r.text.contains("three-quarter"), "{}", r.text);
    let r = p.kiln(&["run", "t.py", "--sheet"]);
    assert_eq!(r.code, 0, "{}", r.text);
    // each map beside itself tiled
    assert_eq!(jpeg_width(&p.0.join(get(r.of("tile"), "sheet"))), 1024, "{}", r.text);
}

#[test]
fn what_no_asset_makes_is_listed_and_pruned_on_request() {
    let two = "import kiln as k\n@k.asset('a')\ndef a(): return k.box(1)\n@k.asset('b')\ndef b(): return k.box(2)\n";
    let p = proj("prune", &[("s.py", two), ("build/mine.txt", "by hand")]);
    let r = p.kiln(&["run", "s.py"]);
    assert_eq!((r.code, r.lines.len()), (0, 2), "{}", r.text);
    p.put("s.py", &two[..two.find("@k.asset('b')").unwrap()]);
    let r = p.kiln(&["run", "s.py"]);
    assert!(r.text.contains("\"stale\"") && r.text.contains("build/b.glb") && !r.text.contains("build/a.glb\",\"build"), "{}", r.text);
    assert!(p.0.join("build/b.glb").is_file(), "listed only");
    p.put("build/b-lod1.glb", "changed by hand");
    let r = p.kiln(&["run", "s.py", "--prune"]);
    assert!(r.text.contains("\"pruned\"") && !p.0.join("build/b.glb").exists() && !p.0.join("build/reports/b.json").exists(), "{}", r.text);
    assert!(p.0.join("build/b-lod1.glb").is_file() && p.0.join("build/a.glb").is_file() && p.0.join("build/mine.txt").is_file(), "{}", r.text);
}

#[test]
fn an_asset_waits_for_the_one_it_reads() {
    let s = "import kiln as k\n@k.asset('icon')\ndef i():\n    k.load('build/shell.glb')\n    return k.box(1)\n@k.asset('shell')\ndef s(w=1.): return k.box(w)\n";
    let p = proj("deps", &[("s.py", s)]);
    let r = p.kiln(&["run", "s.py"]);
    assert!(r.code == 0 && r.lines.len() == 2 && get(&r.lines[0], "id") == "shell" && is(r.of("icon"), "ok"), "{}", r.text);
    assert!(p.kiln(&["run", "s.py"]).lines.iter().all(|l| is(l, "cached")));
    // another shell: the icon that read it is built again, after it
    p.put("s.py", &s.replace("w=1.", "w=2."));
    let r = p.kiln(&["run", "s.py"]);
    assert!(r.code == 0 && get(&r.lines[0], "id") == "shell" && !is(r.of("icon"), "cached"), "{}", r.text);
    p.put("c.py", "import kiln as k\n@k.asset('x')\ndef x():\n    k.load('build/y.glb')\n    return k.box(1)\n@k.asset('y')\ndef y():\n    k.load('build/x.glb')\n    return k.box(1)\n");
    let r = p.kiln(&["run", "c.py"]);
    assert!(r.code == 1 && r.text.contains("dependency cycle: x -> y -> x"), "{}", r.text);
}

#[test]
fn files_a_script_writes_are_outputs_and_inputs_are_those_it_read() {
    let p = proj("wrote", &[("s.py", "import kiln as k, sys, numpy as np
@k.asset('a')
def a():
    sys.path.append('other'); import o
    k.image_save('build/icon.png', np.full((4, 4, 3), o.W, np.uint8))
    with open('build/meta.json', 'w') as f: f.write(str(o.W))
    return k.box(o.W / 100)
"), ("other/o.py", "W = 100\n")]);
    let read = |f: &str| std::fs::read_to_string(p.0.join(f)).unwrap();
    assert_eq!(p.kiln(&["run", "s.py"]).code, 0);
    let icon = std::fs::read(p.0.join("build/icon.png")).unwrap();
    std::fs::remove_dir_all(p.0.join("build")).unwrap();
    let o = p.kiln(&["run", "s.py"]);
    assert!(is(o.of("a"), "cached") && read("build/meta.json") == "100" && std::fs::read(p.0.join("build/icon.png")).unwrap() == icon, "{}", o.text);
    // a module imported inside the function, from a folder the function added
    p.put("other/o.py", "W = 200\n");
    let o = p.kiln(&["run", "s.py"]);
    assert!(!is(o.of("a"), "cached") && read("build/meta.json") == "200", "{}", o.text);
    // -o takes them with it and leaves the finished ones alone
    p.put("other/o.py", "W = 50\n");
    let o = p.kiln(&["run", "s.py", "-o", "elsewhere"]);
    assert!(read("elsewhere/meta.json") == "50" && read("build/meta.json") == "200", "{}", o.text);
}

#[test]
fn a_run_does_not_take_another_runs_files_and_two_assets_cannot_share_one() {
    let p = proj("owners", &[("a.py", "import kiln as k\n@k.asset('x')\ndef x(): return k.box(1)\n")]);
    assert_eq!(p.kiln(&["run", "a.py"]).code, 0);
    // renamed script, and the asset fails: its last good files stay
    std::fs::remove_file(p.0.join("a.py")).unwrap();
    p.put("b.py", "import kiln as k\n@k.asset('x')\ndef x(): return nothing\n");
    let o = p.kiln(&["run", "b.py", "--prune"]);
    assert!(o.code == 1 && p.0.join("build/x.glb").is_file(), "{}", o.text);
    p.put("c.py", "import kiln as k\n@k.asset('y')\ndef y(): return k.box(1)\n@k.asset('y-lod1')\ndef z(): return k.box(2)\n");
    let o = p.kiln(&["run", "c.py"]);
    assert!(o.code == 1 && o.text.contains("would both write"), "{}", o.text);
}

#[test]
fn scripts_see_the_folder_that_is_written() {
    let s = "import kiln as k\n@k.asset('a')\ndef a():\n    with open(k.profile['out'] + '/meta.txt', 'w') as f: f.write(k.profile['out'])\n    return k.box(1)\n";
    let p = proj("seen", &[("s.py", s)]);
    let r = p.kiln(&["run", "s.py", "-o", "there"]);
    assert_eq!(r.code, 0, "{}", r.text);
    assert_eq!(std::fs::read_to_string(p.0.join("there/meta.txt")).unwrap(), "there", "{}", r.text);
    let r = p.kiln(&["eval", "k.profile['out']", "-o", "there", "-v"]);
    assert!(r.code == 0 && r.text.contains("there"), "{}", r.text);
    // and may write what they name by it, but still nowhere else
    let save = |to: &str| format!("k.image_save({to}, np.zeros((4, 4, 3)))");
    for out in ["there", "../kiln-cli-seen-outside"] {
        let r = p.kiln(&["eval", &save("k.profile['out'] + '/sub/a.png'"), "-o", out]);
        assert!(r.code == 0 && p.0.join(out).join("sub/a.png").is_file(), "{}", r.text);
    }
    std::fs::remove_dir_all(p.0.join("../kiln-cli-seen-outside")).unwrap();
    let r = p.kiln(&["eval", &save("'elsewhere/a.png'"), "-o", "there"]);
    assert!(r.code != 0 && r.text.contains("scripts write only inside") && !p.0.join("elsewhere").exists(), "{}", r.text);
    // drafts write below `out`, and what names that folder is not moved a second time
    let r = p.kiln(&["run", "s.py", "--draft"]);
    assert!(r.code == 0 && p.0.join("build/draft/meta.txt").is_file() && !p.0.join("build/draft/draft").exists(), "{}", r.text);
}

#[test]
fn relative_os_paths_mean_what_they_mean_for_open() {
    let s = "import os, kiln as k\n@k.asset('a')\ndef a():\n    os.makedirs('build/sub/deep', exist_ok=True)\n    with open('build/sub/x', 'w') as f: f.write('1')\n    os.replace('build/sub/x', 'build/sub/y')\n    os.rmdir('build/sub/deep')\n    return k.box(1)\n";
    let p = proj("ospaths", &[("in/kiln.json", "{}"), ("in/s.py", s)]);
    // started from the folder above the project
    let r = p.kiln(&["run", "in/s.py"]);
    assert!(r.code == 0 && p.0.join("in/build/sub/y").is_file() && !p.0.join("in/build/sub/deep").exists() && !p.0.join("build").exists(), "{}", r.text);
}

#[test]
fn prune_leaves_what_runs_with_another_folder_wrote() {
    let many: String = (0..8).map(|i| format!("@k.asset('a{i}')\ndef a{i}(): return k.box(1)\n")).collect();
    let p = proj("others", &[("s.py", &format!("import kiln as k\n{many}")), ("t.py", "import kiln as k\n@k.asset('b')\ndef b(): return k.box(1)\n")]);
    assert_eq!(p.kiln(&["run", "s.py", "-o", "build/theirs"]).code, 0);
    assert_eq!(p.kiln(&["run", "s.py"]).code, 0);
    p.put("s.py", "import kiln as k\n@k.asset('z')\ndef z(): return k.box(1)\n");
    let r = p.kiln(&["run", "s.py", "--prune"]);
    assert!(p.0.join("build/theirs/a0.glb").is_file() && !p.0.join("build/a0.glb").exists(), "{}", r.text);
    let l = r.lines.iter().find(|l| l.get("pruned").is_some()).unwrap_or_else(|| panic!("{}", r.text));
    assert!(l.get("pruned").unwrap().arr().len() == 5 && l.get("count").and_then(|n| n.num()).unwrap() > 5.0, "{}", r.text);
}

#[test]
fn sheet_close_ups_nodes_poses_and_looks() {
    let s = "import kiln as k\n@k.asset('two')\ndef two():\n    return {'low': k.box(1), 'high': k.box(.5).at((0, 0, 2))}\n";
    let p = proj("closeup", &[("in/kiln.json", r#"{"looks": {"sea": {"base": "day"}}}"#), ("in/s.py", s), ("other/kiln.json", "{}")]);
    assert_eq!(p.kiln(&["run", "in/s.py"]).code, 0);
    let glb = "in/build/two.glb";
    let r = p.kiln(&["sheet", glb, "--node", "high", "--mode", "ao"]);
    assert_eq!(r.code, 0, "{}", r.text);
    assert!(p.kiln(&["sheet", glb, "--node", "hihg"]).text.contains("did you mean 'high'"));
    // beside a skinned mesh, whose node loses its skin with it
    std::fs::write(p.0.join("in/rig.py"), "import kiln as k\nr = k.Rig({'hips': ((0, 0, .6), (0, 0, 1))})\n@k.asset(kind='skinned', rig=r)\ndef leg(): return {'body': k.Part(k.box((.2, .4, .2)), mat=k.Mat(base='#888')), 'bell': k.Part(k.box(.1), mat=k.Mat(base='#888'), parent='hips')}\n").unwrap();
    let r = p.kiln(&["run", "in/rig.py"]);
    assert_eq!(r.code, 0, "{}", r.text);
    for n in ["bell", "body"] { let r = p.kiln(&["sheet", "in/build/leg.glb", "--node", n]); assert_eq!(r.code, 0, "{}", r.text); }
    let r = p.kiln(&["sheet", glb, "--at", "0,0,2,1", "--compare", glb, "--view", "front"]);
    assert!(r.code == 0 && r.text.contains("two.close.jpg"), "{}", r.text);
    assert_eq!(p.kiln(&["sheet", glb, "--at", "0,0,2"]).code, 2);
    assert!(p.kiln(&["sheet", glb, "--clip", "walk@0.4"]).text.contains("the file has none"));
    assert!(p.kiln(&["sheet", glb, "--clip", "walk@x"]).text.contains("name@seconds"));
    // the file lies in a project that has no such look; the folder the command runs in does
    std::fs::copy(p.0.join(glb), p.0.join("other/two.glb")).unwrap();
    let r = Proj::wait(p.cmd(&["sheet", "../other/two.glb", "--look", "sea"]).current_dir(p.0.join("in")).spawn().unwrap());
    assert_eq!(r.code, 0, "{}", r.text);
}

#[test]
fn a_first_try_at_the_command_line_works() {
    let p = proj("first", &[]);
    p.put("a.py", "import kiln as k\n@k.asset('a', tris=50)\ndef a():\n    k.log('hello')\n    r = k.Rig({'b': ((0,0,0), (0,0,1))})\n    r.clip('c', 1, lambda u: {'b': (0,0,0)})\n    m = k.sphere(.5, 8, 12)\n    return {'rig': r, 'body': k.Part(r.weights(m), mat=k.Mat(to='constant')), 'grip': None}\n");
    // the flag in front of the command
    let c = p.cmd(&["-v", "run", "a.py"]).spawn().unwrap().wait_with_output().unwrap();
    assert!(c.status.success() && String::from_utf8_lossy(&c.stderr).contains("hello"), "{c:?}");
    // the node that holds the skeleton is no socket
    let o = p.kiln(&["info", "build/a.glb"]);
    assert_eq!(o.lines[0].get("sockets").map(Json::dump), Some("[\"grip\"]".into()), "{}", o.text);
    // more triangles than the budget is no fault, and check says why
    let o = p.kiln(&["check", "a.py"]);
    assert!(o.code == 0 && get(&o.lines[0], "note").contains("drops faces"), "{}", o.text);
}
