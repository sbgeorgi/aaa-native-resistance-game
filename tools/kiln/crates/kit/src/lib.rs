//! The script module `kiln` and what runs asset scripts: list, check, build, eval. Binds the kernels into the language and turns what a
//! script returns into a `pipe::Asset`. The functions scripts see are registered in `table`, one `API` list in the file that owns them.
//!
//! One `Vm` per call, on a thread of its own with a large stack; assets share nothing but `base::par`.
mod asset;
mod cap;
mod field;
mod image;
mod mesh;
mod ops;
mod query;
mod rig;
mod scene;
mod sdf;
mod table;
mod text;

pub use table::docs;

use base::{Error, Json};
use pipe::Profile;
use script::{Args, Exc, Module, Value, Vm};
use std::cell::RefCell;
use std::collections::HashMap;
use std::path::{Component, Path, PathBuf};
use std::rc::Rc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc};

/// `raise!("ValueError", "width must be above 0, got {w}")`: the script sees it as an exception at its own line
macro_rules! raise { ($kind:expr, $($t:tt)*) => { return Err(script::Exc::new($kind, format!($($t)*))) } }
pub(crate) use raise;

/// Where and how a script runs.
#[derive(Clone)]
pub struct Env {
    pub profile: Arc<Profile>,
    /// quarter-size maps and few rays
    pub draft: bool,
    /// where the files of the build go when that is not the profile's `out` (-o, drafts): writes under `out` are sent there
    pub out: Option<PathBuf>,
    /// set it to stop: the next kernel call, tile or few thousand steps of the script raise "cancelled"
    pub cancel: Arc<AtomicBool>,
    /// gets what the script prints, `k.log`, `k.warn` ("warning: ..") and the pipeline's progress
    pub log: Arc<dyn Fn(&str) + Send + Sync>,
}
impl Env {
    /// not cancelled, full quality, log dropped
    pub fn new(profile: Profile) -> Env { Env { profile: Arc::new(profile), draft: false, out: None, cancel: Arc::default(), log: Arc::new(|_| ()) } }
}

/// One `@k.asset` of a script.
#[derive(Clone, Debug, PartialEq)]
pub struct Listed {
    pub name: String,
    pub class: String,
    /// line of its function
    pub line: u32,
    /// parameters and their defaults; Null for one that has none
    pub params: Vec<(String, Json)>,
    /// asset name and the parameters it sets; `build` takes these names too
    pub variants: Vec<(String, Json)>,
}
/// A finished build.
pub struct Done {
    pub built: pipe::Built,
    /// every file the build read or looked for, the script and its imports included: input of the cache key. A path may name nothing (its
    /// absence mattered), a folder (its presence), or end in `*` (the names in the folder).
    /// With what `state` gave when it was read.
    pub read: Vec<(PathBuf, String)>,
}
/// The turn from a file's axes (`export.up`, `export.forward` of its class, else of the project) to the usual y up, +z front; None
/// when the file has those already.
pub fn to_usual_axes(p: &Profile, class: Option<&str>) -> Option<base::M4> {
    let (up, forward) = match class.and_then(|c| p.class(c).ok()) {
        Some(c) => (c.export.up.clone(), c.export.forward.clone()),
        None => { let e = |k: &str, d: &str| p.json.get("export").and_then(|e| e.get(k)?.str()).unwrap_or(d).to_string(); (e("up", "y"), e("forward", "+z")) }
    };
    let (file, usual) = (gltf::axes(&up, &forward, 1.0).ok()?, gltf::axes("y", "+z", 1.0).ok()?);
    (file != usual).then(|| usual * file.transpose())
}
/// What a script can have seen of a path: the hash of a file, the names in a folder (`folder/*`), that a folder is there, or "-" for nothing.
/// `<env>` stands for the environment variables.
pub fn file_state(p: &Path) -> String {
    if p.file_name().is_some_and(|n| n == "<env>") {
        let mut all: Vec<String> = std::env::vars_os().map(|(k, v)| format!("{}={}", k.to_string_lossy(), v.to_string_lossy())).collect();
        all.sort();
        return base::hash::hash(all.join("\0").as_bytes());
    }
    if p.file_name().is_some_and(|n| n == "*") {
        let Some(Ok(list)) = p.parent().map(std::fs::read_dir) else { return "-".into() };
        let mut names: Vec<String> = list.flatten().map(|e| e.file_name().to_string_lossy().into_owned()).collect();
        names.sort();
        return base::hash::hash(names.join("/").as_bytes());
    }
    std::fs::read(p).map_or_else(|_| if p.is_dir() { "dir".into() } else { "-".into() }, |b| base::hash::hash(&b))
}

/// What the functions of one Vm share.
pub(crate) struct State {
    pub env: Env,
    /// holds the nodes of every field and material
    pub graph: Rc<RefCell<::field::Graph>>,
    /// folder of the script
    pub dir: PathBuf,
    pub text: RefCell<String>,
    pub read: RefCell<Vec<(PathBuf, String)>>,
    /// files the script wrote: outputs of the build, as its GLB is
    pub wrote: RefCell<Vec<PathBuf>>,
    pub libs: RefCell<HashMap<&'static str, Rc<Module>>>,
    pub assets: RefCell<Vec<asset::Reg>>,
    pub warned: RefCell<Vec<String>>,
    pub tex: RefCell<HashMap<(PathBuf, bool), Arc<::field::Tex>>>,
}
impl State {
    /// Where a path of the script points: beside the script, else in the project folder.
    pub fn find(&self, p: &str) -> PathBuf {
        let near = self.real(self.dir.join(p));
        let root = self.real(root(&self.env.profile).join(p));
        if near.exists() { return near; }
        // that the file beside the script is absent is an input too: when it appears it wins
        self.note(&near);
        if root.exists() { root } else { self.note(&root); near }
    }
    /// Remembers a file as an input of the build.
    pub fn note(&self, p: &Path) {
        let p = std::path::absolute(p).unwrap_or(p.into());
        let mut r = self.read.borrow_mut();
        if !r.iter().any(|r| r.0 == p) { let h = file_state(&p); r.push((p, h)); }
    }
    fn dest(&self) -> PathBuf { self.env.out.as_ref().map_or_else(|| self.out(), |d| plain(&std::path::absolute(d).unwrap_or(d.clone()))) }
    /// The profile as the script sees it: `out` names the folder really written to, from the project folder if it is below it.
    fn profile_json(&self) -> base::Json {
        let (mut j, dest) = (self.env.profile.json.clone(), self.dest());
        if dest != self.out() { j.set("out", dest.strip_prefix(root(&self.env.profile)).unwrap_or(&dest).to_string_lossy().replace('\\', "/")); }
        j
    }
    /// A path below `out` moved to where this build's files go.
    fn moved(&self, at: &Path) -> Option<PathBuf> {
        let (dest, out, at) = (self.dest(), self.out(), plain(at));
        // drafts: the folder written to lies below `out`, so what names it is there already
        if dest == out || (dest.starts_with(&out) && at.starts_with(&dest)) { return None; }
        Some(dest.join(at.strip_prefix(out).ok()?))
    }
    /// What this run has put in place wins over what an earlier one left in `out`.
    /// Read through k.profile['out'], a file this run does not make is still found in `out`.
    fn real(&self, at: PathBuf) -> PathBuf {
        if let Some(m) = self.moved(&at).filter(|m| m.exists()) { return m; }
        if at.exists() { return at; }
        plain(&at).strip_prefix(self.dest()).ok().map(|rel| self.out().join(rel)).filter(|o| o.exists()).unwrap_or(at)
    }
    /// Where a write below `out` really goes; `keep`: the file is an output of the build.
    pub fn write_to(&self, at: &Path, keep: bool) -> PathBuf {
        let to = match self.moved(at) { Some(m) => { if let Some(d) = m.parent() { std::fs::create_dir_all(d).ok(); } m } None => { if plain(at).starts_with(self.dest()) { std::fs::create_dir_all(self.dest()).ok(); } at.to_path_buf() } };
        if keep && plain(&to).starts_with(self.dest()) { self.wrote.borrow_mut().push(plain(&to)); }
        to
    }
    /// Where a relative path the script writes, makes or removes points: from the project folder, and to where the build's files go.
    fn writing(&self, p: &str, keep: bool) -> PathBuf {
        let at = root(&self.env.profile).join(p);
        if plain(&at).starts_with(self.out()) { std::fs::create_dir_all(self.out()).ok(); }
        self.write_to(&at, keep)
    }
    /// Reads a file of the project and remembers it.
    pub fn load(&self, p: &str) -> script::Res<Vec<u8>> {
        let at = self.find(p);
        self.note(&at);
        std::fs::read(&at).map_err(|e| Exc::new("FileNotFoundError", format!("cannot read {}: {e} (relative paths start at the script's folder, then at the project's)", at.display())))
    }
    pub fn warn(&self, m: &str) { (self.env.log)(&format!("warning: {m}")); self.warned.borrow_mut().push(m.into()); }
    fn out(&self) -> PathBuf { out(&self.env.profile) }
}
/// the project folder without the "." a profile may end it with, so that messages show plain paths
fn root(p: &Profile) -> PathBuf { p.root.components().collect() }
fn out(p: &Profile) -> PathBuf { plain(&root(p).join(p.json.get("out").and_then(|o| o.str()).unwrap_or("build"))) }
/// The path without `.` and `..`.
fn plain(p: &Path) -> PathBuf {
    let mut o = PathBuf::new();
    for c in p.components() { match c { Component::CurDir => {} Component::ParentDir if matches!(o.components().next_back(), Some(Component::Normal(_))) => { o.pop(); } c => o.push(c) } }
    o
}
/// A look by name: the project's, which may build on a preset of the same name, else a preset. `reads` collects the files it names.
pub fn named_look(p: &Profile, name: &str, reads: &mut Vec<PathBuf>) -> base::Res<view::Look> {
    let own = p.json.get("looks");
    let Some(j) = own.and_then(|l| l.get(name)) else {
        let known: Vec<&str> = own.map_or(&[][..], |l| l.items()).iter().map(|l| &l.0[..]).chain(view::LOOKS).collect();
        if !view::LOOKS.contains(&name) { base::bail!("no look '{name}'{}", script::suggest(name, known.into_iter(), true)); }
        return view::Look::preset(name);
    };
    let mut j = j.clone();
    if j.get("name").is_none() { j.set("name", name); }
    if j.get("base").is_none() && view::LOOKS.contains(&name) { j.set("base", name); }
    view::Look::from_json(&j, &mut |f| { let f = p.root.join(f); reads.push(f.clone()); std::fs::read(&f).map_err(|e| Error(format!("cannot read {}: {e}", f.display()))) }).map_err(|e| Error(format!("looks.{name}: {e}")))
}

pub(crate) fn state(vm: &Vm) -> Rc<State> { vm.host_data.downcast_ref::<Rc<State>>().expect("set when the Vm was made").clone() }
/// Every entry of the table passes here first, so a cancelled job stops at its next kernel call.
pub(crate) fn alive(vm: &Vm) -> script::Res<()> {
    if vm.host_data.downcast_ref::<Rc<State>>().is_some_and(|s| s.env.cancel.load(Ordering::Relaxed)) { let mut e = Exc::new("RuntimeError", "cancelled"); e.0.fatal = true; return Err(e); }
    Ok(())
}

/// The innermost line the user wrote: names in <> are ours or the standard library's.
fn place(e: &Exc) -> Option<(&str, u32)> { e.0.trace.iter().find(|t| !t.0.file.starts_with('<')).map(|t| (&*t.0.file, t.1)) }
/// `file:line: what is wrong`, then the user's calls that led there. `skip`: lines put in front of a snippet. `or`: the place when no line of the user took part
fn explain(e: Exc, skip: u32, or: Option<(&str, u32)>) -> Error {
    let kind = match &*e.0.kind { "ValueError" | "TypeError" | "RuntimeError" | "AssertionError" if !e.0.msg.is_empty() => String::new(), k if e.0.msg.is_empty() => k.into(), k => format!("{k}: ") };
    let mut t = match place(&e).map(|(f, l)| (f, l.saturating_sub(skip).max(1))).or(or) { Some((f, l)) => format!("{f}:{l}: {kind}{}", e.0.msg), None => format!("{kind}{}", e.0.msg) };
    let calls: Vec<_> = e.0.trace.iter().filter(|t| !t.0.file.starts_with('<')).skip(1).collect();
    for c in calls.iter().take(4) { t += &format!("\n  called from {}:{} in {}", c.0.file, c.1.saturating_sub(skip).max(1), c.2); }
    if calls.len() > 4 { t += &format!("\n  and {} calls above", calls.len() - 4); }
    Error(t)
}

/// A Vm with numpy, kiln, the import folders and the recorded `open`.
fn machine(mut limits: script::Limits, env: &Env, dir: &Path) -> script::Res<(Vm, Rc<State>)> {
    limits.write_roots = vec![out(&env.profile)];
    limits.write_roots.extend(env.out.clone());
    limits.cancel = env.cancel.clone();
    let mut vm = Vm::new(limits);
    let log = env.log.clone();
    let mut line = String::new();
    vm.stdout = Box::new(move |s| { line += s; while let Some(i) = line.find('\n') { log(&line[..i]); line.drain(..=i); } });
    let s = Rc::new(State { env: env.clone(), graph: Rc::default(), dir: dir.into(), text: RefCell::default(), read: RefCell::default(), wrote: RefCell::default(), libs: RefCell::default(), assets: RefCell::default(), warned: RefCell::default(), tex: RefCell::default() });
    vm.host_data = Box::new(s.clone());
    np::install(&mut vm)?;
    let boot = vm.run_source("kiln.boot", "<kiln/boot>", "import builtins, sys, numpy, os")?;
    let part = |n: &str| match boot.get(n) { Some(Value::Module(m)) => m, _ => unreachable!("just imported") };
    table::install(&mut vm, &part("numpy"))?;
    if let Some(Value::List(l)) = part("sys").get("path") { l.v.borrow_mut().extend(imports(env).iter().map(|p| Value::str(&p.to_string_lossy()))); }
    let (b, st) = (part("builtins"), s.clone());
    let real = b.get("open").expect("a builtin");
    b.set("open", Value::native("open", move |vm, a| open(vm, &st, &real, a)));
    let os = part("os");
    let Some(Value::Module(os_path)) = os.get("path") else { unreachable!("os has a path") };
    for (m, name) in [(&os_path, "exists"), (&os_path, "isfile"), (&os_path, "isdir"), (&os_path, "getsize"), (&os, "listdir")] {
        let (st, real) = (s.clone(), m.get(name).expect("a stdlib function"));
        m.set(name, Value::native(name, move |vm, a| look(vm, &st, &real, name == "listdir", a)));
    }
    for (name, paths) in [("makedirs", 1), ("mkdir", 1), ("remove", 1), ("unlink", 1), ("rmdir", 1), ("rename", 2), ("replace", 2)] {
        let (st, real) = (s.clone(), os.get(name).expect("a stdlib function"));
        os.set(name, Value::native(name, move |vm, a| change(vm, &st, &real, paths, a)));
    }
    Ok((vm, s))
}
fn imports(env: &Env) -> Vec<PathBuf> { env.profile.json.get("import").map_or(vec![], |l| l.arr().iter().filter_map(|p| p.str()).map(|p| root(&env.profile).join(p)).collect()) }

/// The script's `open`: reads are recorded, relative paths do not depend on where the program was started.
fn open(vm: &mut Vm, s: &State, real: &Value, mut a: Args) -> script::Res<Value> {
    let mode = a.pos.get(1).or_else(|| a.kw.iter().find(|k| &*k.0 == "mode").map(|k| &k.1)).and_then(|m| m.as_str()).unwrap_or("r").to_string();
    let slot = match a.pos.first_mut() { Some(v) => Some(v), None => a.kw.iter_mut().find(|k| &*k.0 == "file").map(|k| &mut k.1) };
    if let Some(v) = slot {
        let p = vm.str(v)?;
        let write = mode.contains(['w', 'a', 'x', '+']);
        // an appended file is shared between builds: not the output of one
        let at = if write { s.writing(&p, mode.contains(['w', 'x'])) } else { let at = s.find(&p); s.note(&at); at };
        *v = Value::str(&at.to_string_lossy());
    }
    vm.call(real, a)
}

/// `os` questions about files: what they saw is an input of the build like a file that was read, and relative paths mean what they mean for `open`.
fn look(vm: &mut Vm, s: &State, real: &Value, list: bool, mut a: Args) -> script::Res<Value> {
    if list && a.pos.is_empty() && a.kw.is_empty() { a.pos.push(Value::str(".")); }
    if let Some(v) = a.pos.first_mut().or_else(|| a.kw.first_mut().map(|k| &mut k.1)) {
        let p = match v { Value::Object(_) => Some(vm.str(v)?.to_string()), _ => v.as_str().map(String::from) };
        if let Some(p) = p {
            let at = s.find(&p);
            // "folder/*" stands for the names in a folder
            s.note(&if list { at.join("*") } else { at.clone() });
            *v = Value::str(&at.to_string_lossy());
        }
    }
    vm.call(real, a)
}

/// `os` functions that change files: relative paths mean what they mean for `open`.
fn change(vm: &mut Vm, s: &State, real: &Value, paths: usize, mut a: Args) -> script::Res<Value> {
    for v in a.pos.iter_mut().chain(a.kw.iter_mut().map(|k| &mut k.1)).take(paths) {
        let p = match v { Value::Object(_) => Some(vm.str(v)?.to_string()), _ => v.as_str().map(String::from) };
        if let Some(p) = p { *v = Value::str(&s.writing(&p, false).to_string_lossy()); }
    }
    vm.call(real, a)
}

/// Runs `f` with the script loaded. Errors come back as `file:line: text`.
fn session<T: Send>(file: &Path, env: &Env, f: impl FnOnce(&mut Vm, &Rc<State>, &str) -> script::Res<T> + Send) -> base::Res<T> {
    script::with_stack(|limits| {
        let text = std::fs::read_to_string(file).map_err(|e| Error(format!("cannot read the script {}: {e}", file.display())))?;
        let dir = std::path::absolute(file).ok().and_then(|p| p.parent().map(Path::to_path_buf)).unwrap_or_default();
        let (mut vm, s) = machine(limits, env, &dir).map_err(|e| explain(e, 0, None))?;
        *s.text.borrow_mut() = text.clone();
        let mut dirs = vec![dir];
        dirs.extend(imports(env));
        text::imported(file, &text, &dirs, &mut |p| s.note(p));
        let r = vm.run_file(file).and_then(|_| {
            // again along sys.path as the script left it: it may have added folders or put one first
            let sys = vm.run_source("kiln.path", "<kiln/path>", "import sys")?;
            if let Some(Value::Module(m)) = sys.get("sys") { if let Some(Value::List(l)) = m.get("path") {
                let path: Vec<PathBuf> = l.v.borrow().iter().filter_map(|p| p.as_str().map(PathBuf::from)).collect();
                text::imported(file, &text, &path, &mut |p| s.note(p));
            } }
            f(&mut vm, &s, &text)
        });
        // the registered functions hold the module that holds them
        s.assets.borrow_mut().clear();
        r.map_err(|e| explain(e, 0, None))
    })
}

/// Notes what the importer really opened, however the statement was spelled and whenever it ran; to be called when the script is done.
fn note_modules(vm: &Vm, s: &State, text: &str) {
    let mut env_read = text.contains("environ") || text.contains("getenv");
    for file in &vm.read_files {
        let file = Path::new(&**file);
        if !file.is_file() { continue; }
        s.note(file);
        env_read |= std::fs::read_to_string(file).is_ok_and(|t| t.contains("environ") || t.contains("getenv"));
    }
    if env_read { s.note(&root(&s.env.profile).join("<env>")); }
}

/// The assets of a script, in order. Runs the module body, builds nothing.
/// Also the files the listing read, for its cache entry.
pub fn list(file: &Path, env: &Env) -> base::Res<(Vec<Listed>, Vec<(PathBuf, String)>)> {
    let read = std::sync::Mutex::new(vec![]);
    let all = session(file, env, |vm, s, text| {
        let regs = s.assets.borrow().clone();
        let all = regs.iter().map(|r| r.listed(vm, text)).collect();
        note_modules(vm, s, text);
        *read.lock().unwrap() = s.read.borrow().clone();
        all
    })?;
    Ok((all, read.into_inner().unwrap()))
}

/// Builds one asset (or variant) with `params` over its defaults.
pub fn build(file: &Path, asset: &str, params: &[(String, Json)], env: &Env) -> base::Res<Done> {
    session(file, env, |vm, s, text| {
        let (reg, id, set) = asset::pick(s, asset)?;
        let line = reg.line(text);
        let at = |e: Exc| if place(&e).is_some() { e } else { Exc::new("RuntimeError", explain(e, 0, Some((&file.to_string_lossy(), line))).0) };
        let class = reg.class(&env.profile).map_err(at)?;
        // what the module body writes belongs to no asset
        s.wrote.borrow_mut().clear();
        let made = reg.make(vm, &id, &set, params).map_err(at)?;
        std::fs::create_dir_all(s.out()).ok();
        let log = |m: &str| (env.log)(m);
        let mut class = class;
        // a picture is of the finished model as three.js would load it, whatever the project exports
        if matches!(reg.out, asset::Out::Sprite { .. }) { class = class.merge(&Json::parse(r#"{"export":{"up":"y","forward":"+z","scale":1},"lod":[],"collision":0,"cap_kb":0}"#).map_err(|e| at(e.into()))?).map_err(|e| at(e.into()))?; }
        if matches!(reg.out, asset::Out::Collision) { class = class.merge(&Json::parse(r#"{"lod":[],"collision":0,"cap_kb":0}"#).map_err(|e| at(e.into()))?).map_err(|e| at(e.into()))?; }
        let mut built = pipe::build(&made, &class, &pipe::Ctx { log: Some(&log), draft: env.draft, cancel: Some(&env.cancel) }).map_err(|e| at(e.into()))?;
        if let asset::Out::Sprite { px, yaw, pitch, look } = &reg.out {
            let glb = built.files.iter().find(|f| f.0.ends_with(".glb")).ok_or_else(|| at(Exc::new("RuntimeError", "the build made no glb to picture")))?;
            let scene = gltf::read(&glb.1).map_err(|e| at(e.into()))?;
            let png = img::png_encode(&image::picture(s, &scene, *px, *yaw, *pitch, look).map_err(at)?);
            let name = format!("{id}.png");
            built.report.set("files", Json::Arr(vec![Json::obj([("name", name.as_str().into()), ("bytes", (png.len() as f64).into())])]));
            built.files = vec![(name, png)];
        }
        let warned = s.warned.borrow();
        if !warned.is_empty() {
            let mut all = built.report.get("warnings").map_or(vec![], |w| w.arr().to_vec());
            all.extend(warned.iter().map(|w| Json::from(&w[..])));
            built.report.set("warnings", Json::Arr(all));
        }
        let mut wrote = s.wrote.borrow().clone();
        wrote.sort();
        wrote.dedup();
        let dest = s.dest();
        for p in &wrote {
            let Some(name) = p.strip_prefix(&dest).ok().map(|n| n.to_string_lossy().replace('\\', "/")) else { continue };
            // gone again (a temporary file), or the build's own file of that name
            if built.files.iter().any(|f| f.0.eq_ignore_ascii_case(&name)) { continue; }
            if let Ok(b) = std::fs::read(p) { built.files.push((name, b)); }
        }
        note_modules(vm, s, text);
        let mut read = s.read.borrow().clone();
        read.retain(|r| !wrote.contains(&plain(&r.0)));
        Ok(Done { built, read })
    })
}

/// Runs assets up to the baking: geometry, its health, traced materials. One failing asset does not hide the others: it has "ok": false and "error".
pub fn check(file: &Path, asset: Option<&str>, env: &Env) -> base::Res<Json> {
    session(file, env, |vm, s, text| {
        let names = match asset { Some(a) => vec![a.to_string()], None => s.assets.borrow().iter().flat_map(|r| std::iter::once(r.name.clone()).chain(r.variants.iter().map(|v| v.0.clone()))).collect() };
        let mut out = vec![];
        let mut ok = true;
        for n in &names {
            let (reg, id, set) = asset::pick(s, n)?;
            s.warned.borrow_mut().clear();
            let r = reg.class(&env.profile).and_then(|c| Ok((reg.make(vm, &id, &set, &[])?, c))).and_then(|(a, c)| { asset::validate(&a, &c)?; Ok(asset::health(&a, &c)) });
            let mut j = match r {
                Ok(j) => j,
                Err(e) if e.0.fatal => return Err(e),
                Err(e) => Json::obj([("id", n.as_str().into()), ("ok", false.into()), ("error", explain(e, 0, Some((&file.to_string_lossy(), reg.line(text)))).0.as_str().into())]),
            };
            ok &= j.get("ok").and_then(|o| o.bool()) == Some(true);
            if !s.warned.borrow().is_empty() { j.set("warnings", Json::Arr(s.warned.borrow().iter().map(|w| Json::from(&w[..])).collect())); }
            out.push(j);
        }
        Ok(Json::obj([("file", file.to_string_lossy().as_ref().into()), ("ok", ok.into()), ("assets", Json::Arr(out))]))
    })
}

/// Runs a snippet with `np` and `k` imported; the result is what it printed, then the value of its last expression.
pub fn eval(code: &str, env: &Env) -> base::Res<String> { Repl::new(env).eval(code) }

/// Runs snippets one after the other and keeps their names. Lives on a thread of its own.
pub struct Repl { send: Option<mpsc::Sender<String>>, recv: mpsc::Receiver<base::Res<String>>, thread: Option<std::thread::JoinHandle<()>> }
impl Repl {
    /// Paths in snippets start at the project folder.
    pub fn new(env: &Env) -> Repl {
        let (send, codes) = mpsc::channel::<String>();
        let (answers, recv) = mpsc::channel();
        let env = env.clone();
        let thread = std::thread::spawn(move || script::with_stack(|limits| {
            let printed = Arc::new(std::sync::Mutex::new(String::new()));
            let mut m = machine(limits, &env, &env.profile.root);
            let mut names = Module::new("__kept__");
            if let Ok((vm, _)) = &mut m { let p = printed.clone(); vm.stdout = Box::new(move |s| p.lock().unwrap().push_str(s)); }
            for code in codes {
                let r = match &mut m {
                    Ok((vm, _)) => snippet(vm, &mut names, &code).map_err(|e| explain(e, BEFORE, None)).map(|v| std::mem::take(&mut *printed.lock().unwrap()) + &v),
                    Err(e) => Err(Error(e.0.msg.clone())),
                };
                printed.lock().unwrap().clear();
                if answers.send(r).is_err() { break; }
            }
        }));
        Repl { send: Some(send), recv, thread: Some(thread) }
    }
    /// What the snippet printed, then its last value unless that is None.
    pub fn eval(&mut self, code: &str) -> base::Res<String> {
        let gone = |_| Error("the session ended after a crash; start a new one".into());
        self.send.as_ref().expect("open until dropped").send(code.into()).map_err(|_| gone(()))?;
        self.recv.recv().map_err(|_| gone(()))?
    }
}
impl Drop for Repl { fn drop(&mut self) { self.send = None; if let Some(t) = self.thread.take() { t.join().ok(); } } }

/// lines `snippet` puts before the code
const BEFORE: u32 = 3;
fn snippet(vm: &mut Vm, names: &mut Module, code: &str) -> script::Res<String> {
    let run = |vm: &mut Vm, body: &str| {
        let kept = Module::new("__kept__");
        for n in names.names() { if let Some(v) = names.get(&n) { kept.set(&n, v); } }
        vm.add_module("__kept__", kept);
        let m = vm.run_source("__main__", "eval", &format!("import numpy as np\nimport kiln as k\nfrom __kept__ import *\n{body}"))?;
        for n in m.names().iter().filter(|n| !n.starts_with('_')) { if let Some(v) = m.get(n) { names.set(n, v); } }
        Ok::<_, Exc>(m)
    };
    // a file is compiled as a whole before it runs, so trying where the last expression starts has no effects
    let starts = code.char_indices().filter(|&(i, c)| i == 0 || (code[..i].ends_with('\n') && !c.is_whitespace()) || code[..i].ends_with(';')).map(|c| c.0).collect::<Vec<_>>();
    for &i in starts.iter().rev().take(64) {
        if code[i..].trim_start().is_empty() || code[i..].trim_start().starts_with('#') { continue; }
        match run(vm, &format!("{}__last__ = ({}\n)", &code[..i], code[i..].trim_start_matches([' ', '\t']))) {
            Err(e) if &*e.0.kind == "SyntaxError" => (),
            Err(e) => return Err(e),
            Ok(m) => { let v = m.get("__last__").unwrap_or_default(); return if v.is_none() { Ok(String::new()) } else { vm.repr(&v) }; }
        }
    }
    run(vm, code).map(|_| String::new())
}
