//! `kiln mcp`: a Model Context Protocol server over stdio, one JSON-RPC message a line. Calls run on threads of their own, so several work
//! at once in the same warm process and each can be cancelled.
use crate::mem::Job;
use crate::run::{self, guard, Call, Opts, Project};
use crate::{info, sheet, write_line};
use base::{bail, Error, Json, Res};
use kit::{Env, Repl};
use std::collections::HashMap;
use std::io::{BufRead, Read};
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering::SeqCst;
use std::sync::{Arc, Mutex};

/// newest first; an unknown request gets the newest
const VERSIONS: [&str; 3] = ["2025-06-18", "2025-03-26", "2024-11-05"];
/// longest message taken; a script is a file, not a message
const LONGEST: u64 = 16 << 20;

const TOOLS: &str = r#"[
{"name":"run","description":"Build the assets of kiln scripts into GLB files; unchanged ones come from the cache. One JSON line per asset: id, ok, files with KB, tris, warnings, sheet path, or error with file:line.",
 "inputSchema":{"type":"object","required":["files"],"properties":{"files":{"type":"array","items":{"type":"string"},"description":"script paths, 'x.py' for all its assets or 'x.py:asset' for one"},
  "params":{"type":"object","description":"parameters for the asset functions"},"draft":{"type":"boolean","description":"quarter-size maps and few rays, written to a draft folder"},
  "sheet":{"type":"boolean","description":"also draw a contact sheet"},"force":{"type":"boolean","description":"ignore the cache"},"prune":{"type":"boolean","description":"remove files kiln wrote that no asset makes now"},"out":{"type":"string","description":"output folder"}}}},
{"name":"check","description":"Run scripts up to the baking, without writing files: names, materials, geometry and the health of every part.",
 "inputSchema":{"type":"object","required":["files"],"properties":{"files":{"type":"array","items":{"type":"string"},"description":"'x.py' or 'x.py:asset'"}}}},
{"name":"sheet","description":"Contact sheet of a GLB as an image: hero, back, close, top, scale, LODs, textures; film strips for clips.",
 "inputSchema":{"type":"object","required":["file"],"properties":{"file":{"type":"string"},"look":{"type":"string","description":"studio, day, overcast, dark or one of the project's; several with commas"},
  "mode":{"type":"string","description":"extra views, with commas: normal, uv, wire, flat, matcap, base, orm, ao"},"clip":{"type":"string","description":"film strips of these clips only, with commas; 'all' for every clip; name@seconds poses the pictures there"},"node":{"type":"string","description":"only this node and below"},"at":{"type":"string","description":"close-up 'x,y,z,size', z up as k.load"},"view":{"type":"string","description":"these cameras only, with commas: front, side, back, top, three-quarter, close, or azimuth:elevation"},"compare":{"type":"string","description":"a second GLB to show under the first: same camera, light and scale; with clip, each film strip above the other file's"}}}},
{"name":"eval","description":"Run a snippet with np (numpy) and k (kiln) imported and return what it prints and its last value. Names stay for the next call.",
 "inputSchema":{"type":"object","required":["code"],"properties":{"code":{"type":"string"}}}},
{"name":"info","description":"What is in a GLB: nodes, triangles, maps, clips, extensions. With 'other', what changed between the two.",
 "inputSchema":{"type":"object","required":["file"],"properties":{"file":{"type":"string"},"other":{"type":"string"}}}},
{"name":"docs","description":"Signatures and one-line help of the script API, filtered by words. Call it without a word once for everything.",
 "inputSchema":{"type":"object","properties":{"word":{"type":"string"}}}}
]"#;

fn base64(b: &[u8]) -> String {
    const ABC: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut o = String::with_capacity(b.len().div_ceil(3) * 4);
    for c in b.chunks(3) {
        let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        for i in 0..4 { o.push(if i <= c.len() { ABC[(n >> (18 - 6 * i) & 63) as usize] as char } else { '=' }); }
    }
    o
}
fn text(s: String) -> Json { Json::obj([("type", "text".into()), ("text", s.into())]) }
fn words(a: &Json, k: &str) -> Vec<String> { a.get(k).and_then(|s| s.str()).map_or(vec![], |s| crate::list(s)) }

/// A tool that ignored a misspelt argument would answer a question nobody asked.
fn check_args(name: &str, a: &Json) -> Res<()> {
    let tools = Json::parse(TOOLS)?;
    let Some(known) = tools.arr().iter().find(|t| t.get("name").and_then(|n| n.str()) == Some(name)).and_then(|t| t.get("inputSchema")?.get("properties")) else { return Ok(()) };
    for (k, v) in a.items() {
        let Some(p) = known.get(k) else { bail!("{name} has no argument {k:?}{}", script::suggest(k, known.items().iter().map(|p| &p.0[..]), true)) };
        let kind = p.get("type").and_then(|t| t.str()).unwrap_or("");
        let ok = match kind { "string" => v.str().is_some(), "boolean" => v.bool().is_some(), "array" => matches!(v, Json::Arr(l) if l.iter().all(|f| f.str().is_some())), _ => matches!(v, Json::Obj(_)) };
        if !ok { bail!("{name}: {k:?} must be {}", match kind { "array" => "a list of strings", "string" => "a string", "boolean" => "true or false", _ => "an object" }); }
    }
    Ok(())
}

/// the snippets' session, made anew when the settings change or it is lost
struct Session { repl: Repl, job: &'static Job, settings: Json }
#[derive(Default)]
struct Server { calls: Mutex<HashMap<String, Arc<Call>>>, session: Mutex<Option<Session>> }

impl Server {
    /// The content of a tool's answer, and whether it is an error.
    fn tool(self: &Arc<Self>, name: &str, a: &Json, call: &Call, lines: &Mutex<Vec<String>>) -> Res<(Vec<Json>, bool)> {
        check_args(name, a)?;
        let need = |k: &str| a.get(k).and_then(|s| s.str()).ok_or_else(|| Error(format!("{name} needs {k:?}, a string")));
        let files = || -> Res<Vec<String>> {
            let l: Vec<String> = a.get("files").map_or(&[][..], |f| f.arr()).iter().filter_map(|f| f.str().map(String::from)).collect();
            if l.is_empty() { bail!("{name} needs \"files\", a list of script paths"); }
            Ok(l)
        };
        let flag = |k: &str| a.get(k).and_then(|b| b.bool()).unwrap_or(false);
        let printed = |code: i32| (vec![text(lines.lock().unwrap().join("\n"))], code != 0);
        Ok(match name {
            "run" => {
                let o = Opts { params: a.get("params").map_or(vec![], |p| p.items().to_vec()), draft: flag("draft"), sheet: flag("sheet"), force: flag("force"), prune: flag("prune"), out: a.get("out").and_then(|s| s.str()).map(PathBuf::from) };
                printed(run::run(&files()?, &o, call))
            }
            "check" => printed(run::check(&files()?, call)),
            "sheet" => {
                let ask = sheet::Ask { looks: words(a, "look"), modes: words(a, "mode").iter().map(|m| view::Mode::parse(m)).collect::<Res<_>>()?, clips: words(a, "clip"), views: sheet::Ask::view(words(a, "view"))?, compare: a.get("compare").and_then(|s| s.str()).map(PathBuf::from), node: a.get("node").and_then(|s| s.str()).map(String::from), at: a.get("at").and_then(|s| s.str()).map(sheet::Ask::at).transpose()? };
                let f = PathBuf::from(need("file")?);
                let d = guard(call.job(2 << 30), move |j| j.count(|| sheet::of_file(&f, &ask, true)))?.2;
                let mut c: Vec<Json> = d.pictures.iter().map(|p| Json::obj([("type", "image".into()), ("data", base64(&p.1).into()), ("mimeType", "image/jpeg".into())])).collect();
                if !d.notes.is_empty() { c.push(text(d.notes.join("\n"))); }
                (c, false)
            }
            "eval" => { let code = need("code")?.to_string(); (vec![text(self.eval(code, call)?)], false) }
            "info" => {
                let (f, other) = (PathBuf::from(need("file")?), a.get("other").and_then(|s| s.str()).map(PathBuf::from));
                (vec![text(guard(call.job(2 << 30), move |j| j.count(|| match other { Some(o) => info::diff(&f, &o), None => info::info(&f) }))?.dump())], false)
            }
            "docs" => (vec![text(kit::docs(a.get("word").and_then(|s| s.str()).unwrap_or("")))], false),
            _ => bail!("no tool {name:?}: run, check, sheet, eval, info, docs"),
        })
    }
    fn eval(self: &Arc<Self>, code: String, call: &Call) -> Res<String> {
        // one snippet at a time: they share their names
        let mut held = self.session.lock().unwrap_or_else(|e| e.into_inner());
        let p = Project::of(Path::new("."))?;
        if held.as_ref().is_none_or(|s| s.settings != p.profile.json) {
            *held = None;
            let job = Job::new(p.limit());
            let env = Env { cancel: job.cancel.clone(), ..Env::new((*p.profile).clone()) };
            let repl = guard(job, move |j| j.track(|| { let mut r = Repl::new(&env); r.eval("None").map(|_| r) }))?;
            *held = Some(Session { repl, job, settings: p.profile.json.clone() });
        }
        let mut s = held.take().unwrap();
        s.job.over.store(false, SeqCst);
        s.job.cancel.store(call.stopped(), SeqCst);
        call.also(s.job);
        // a session that is lost for good is not put back
        let job = s.job;
        const GONE: &str = "; the snippet session was reset, earlier names are gone";
        let (r, s) = guard(job, move |j| { let r = j.count(|| s.repl.eval(&code)); Ok((r, s)) }).map_err(|e| Error(format!("{e}{GONE}")))?;
        if job.over.load(SeqCst) { return r.map_err(|e| Error(format!("{e}: more than the {} MB a snippet may hold{GONE}", job.limit_mb()))); }
        *held = Some(s);
        r
    }

    /// Answers one message; None for notifications.
    fn answer(self: &Arc<Self>, m: Json) -> Option<Json> {
        let id = m.get("id").cloned();
        let ok = |r: Json| Some(Json::obj([("jsonrpc", "2.0".into()), ("id", id.clone()?), ("result", r)]));
        let fail = |code: i32, t: &str| Some(error(id.clone()?, code, t));
        let none = Json::Obj(vec![]);
        let params = m.get("params").unwrap_or(&none);
        match m.get("method").and_then(|s| s.str()) {
            // an answer to something we never ask
            None if m.get("result").is_some() || m.get("error").is_some() => None,
            None => Some(error(id.unwrap_or(Json::Null), -32600, "not a request: it has no method")),
            Some("initialize") => {
                let want = params.get("protocolVersion").and_then(|v| v.str()).unwrap_or("");
                ok(Json::obj([("protocolVersion", VERSIONS.iter().find(|v| **v == want).unwrap_or(&VERSIONS[0]).to_string().into()), ("capabilities", Json::obj([("tools", Json::Obj(vec![]))])),
                    ("serverInfo", Json::obj([("name", "kiln".into()), ("version", env!("CARGO_PKG_VERSION").into())])),
                    ("instructions", "kiln builds game assets from Python-like scripts. Call docs for the script API, check while writing, run to build, sheet to look at the result.".into())]))
            }
            Some("ping") => ok(none),
            Some("tools/list") => ok(Json::obj([("tools", Json::parse(TOOLS).expect("written above"))])),
            Some("notifications/cancelled") => { if let Some(c) = params.get("requestId").and_then(|i| self.calls.lock().unwrap().get(&i.dump()).cloned()) { c.stop(); } None }
            Some("tools/call") => {
                let key = id.as_ref()?.dump();
                let Some(name) = params.get("name").and_then(|n| n.str()).map(String::from) else { return fail(-32602, "tools/call needs a name") };
                let args = params.get("arguments").cloned().unwrap_or(Json::Obj(vec![]));
                let token = params.get("_meta").and_then(|m| m.get("progressToken")).cloned();
                let lines: Arc<Mutex<Vec<String>>> = Arc::default();
                let to = lines.clone();
                let call = Arc::new(Call::new(Arc::new(|_| ()), Box::new(move |l| to.lock().unwrap().push(l.dump())), Box::new(move |n, of, what| if let Some(t) = &token {
                    write_line(&Json::obj([("jsonrpc", "2.0".into()), ("method", "notifications/progress".into()), ("params", Json::obj([("progressToken", t.clone()), ("progress", n.into()), ("total", of.into()), ("message", what.into())]))]).dump());
                })));
                if self.calls.lock().unwrap().insert(key.clone(), call.clone()).is_some() { return fail(-32600, "a request with this id is still running"); }
                let me = self.clone();
                std::thread::spawn(move || {
                    let r = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| me.tool(&name, &args, &call, &lines))).unwrap_or(Err(Error("kiln itself failed; this is a bug in kiln".into())));
                    me.calls.lock().unwrap().remove(&key);
                    // whoever cancelled does not wait for an answer
                    if call.stopped() { return; }
                    let (content, bad) = r.unwrap_or_else(|e| (vec![text(e.0)], true));
                    let mut r = Json::obj([("content", Json::Arr(content))]);
                    if bad { r.set("isError", true); }
                    write_line(&Json::obj([("jsonrpc", "2.0".into()), ("id", id.unwrap_or(Json::Null)), ("result", r)]).dump());
                });
                None
            }
            Some(other) => fail(-32601, &format!("no method {other}")),
        }
    }
}
fn error(id: Json, code: i32, t: &str) -> Json { Json::obj([("jsonrpc", "2.0".into()), ("id", id), ("error", Json::obj([("code", code.into()), ("message", t.into())]))]) }

/// Serves until stdin closes, then stops what still runs.
pub fn serve() -> i32 {
    let s: Arc<Server> = Arc::default();
    let mut input = std::io::stdin().lock();
    loop {
        let mut line = vec![];
        match input.by_ref().take(LONGEST + 1).read_until(b'\n', &mut line) { Ok(0) | Err(_) => break, Ok(_) => {} }
        if line.len() as u64 > LONGEST {
            while !line.ends_with(b"\n") { line.clear(); if !matches!(input.by_ref().take(LONGEST).read_until(b'\n', &mut line), Ok(1..)) { break; } }
            write_line(&error(Json::Null, -32600, "message longer than 16 MB").dump());
            continue;
        }
        if line.iter().all(|c| c.is_ascii_whitespace()) { continue; }
        let r = match std::str::from_utf8(&line).map_err(|_| Error("not UTF-8".into())).and_then(Json::parse) {
            Ok(m @ Json::Obj(_)) => s.answer(m),
            Ok(_) => Some(error(Json::Null, -32600, "a message must be one JSON object; batches are not supported")),
            Err(e) => Some(error(Json::Null, -32700, &e.0)),
        };
        if let Some(r) = r { write_line(&r.dump()); }
    }
    for c in s.calls.lock().unwrap().values() { c.stop(); }
    0
}

#[test]
fn base64_pads() { for (a, b) in [("", ""), ("f", "Zg=="), ("fo", "Zm8="), ("foo", "Zm9v"), ("foobar", "Zm9vYmFy")] { assert_eq!(base64(a.as_bytes()), b); } }
