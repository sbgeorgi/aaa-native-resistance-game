//! `run` and `check`: which assets a command means, which of them the cache has, and building the rest at the same time within the memory budget.
use crate::mem::{self, Job};
use crate::prune::{self, Made};
use crate::sheet;
use crate::store::{build_id, inside, Store};
use base::{bail, hash::Hasher, par, Error, Json, Res};
use kit::Env;
use pipe::Profile;
use std::collections::{hash_map::Entry, HashMap, HashSet};
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicI32, Ordering::*};
use std::sync::{mpsc, Arc, Condvar, Mutex};
use std::time::{Duration, Instant, SystemTime};

pub type Log = Arc<dyn Fn(&str) + Send + Sync>;

/// One command or tool call: where its lines go and how it is stopped.
pub struct Call { stopped: AtomicBool, cancels: Mutex<Vec<Arc<AtomicBool>>>, pub log: Log, line: Box<dyn Fn(Json) + Send + Sync>, pub progress: Box<dyn Fn(usize, usize, &str) + Send + Sync> }
impl Call {
    pub fn new(log: Log, line: Box<dyn Fn(Json) + Send + Sync>, progress: Box<dyn Fn(usize, usize, &str) + Send + Sync>) -> Call { Call { stopped: AtomicBool::new(false), cancels: Mutex::default(), log, line, progress } }
    /// a job this call can stop
    pub fn job(&self, limit: usize) -> &'static Job {
        let j = Job::new(limit);
        self.cancels.lock().unwrap().push(j.cancel.clone());
        if self.stopped.load(SeqCst) { j.cancel.store(true, SeqCst); }
        j
    }
    /// a job made elsewhere that stops with this call
    pub fn also(&self, j: &Job) { self.cancels.lock().unwrap().push(j.cancel.clone()); if self.stopped() { j.cancel.store(true, SeqCst); } }
    pub fn stop(&self) { self.stopped.store(true, SeqCst); for c in &*self.cancels.lock().unwrap() { c.store(true, SeqCst); } }
    pub fn stopped(&self) -> bool { self.stopped.load(SeqCst) }
}

/// Where the last panics happened; the payload that reaches us has only the text.
static PANICS: Mutex<Vec<(String, String)>> = Mutex::new(vec![]);
fn text(p: &(dyn std::any::Any + Send)) -> String { p.downcast_ref::<String>().cloned().or(p.downcast_ref::<&str>().map(|s| s.to_string())).unwrap_or("unknown".into()) }
/// Keeps panics off stderr: they are reported as the asset's error.
pub fn quiet_panics() {
    std::panic::set_hook(Box::new(|i| {
        let mut l = PANICS.lock().unwrap_or_else(|e| e.into_inner());
        if l.len() > 32 { l.remove(0); }
        l.push((text(i.payload()), i.location().map_or(String::new(), |l| format!(" at {}:{}", l.file().replace('\\', "/"), l.line()))));
    }));
}
fn panicked(p: Box<dyn std::any::Any + Send>) -> Error {
    let t = text(&*p);
    let at = PANICS.lock().unwrap_or_else(|e| e.into_inner()).iter().rev().find(|l| l.0 == t).map_or(String::new(), |l| l.1.clone());
    Error(format!("kiln itself failed: {t}{at}. This is a bug in kiln, not in the script; other arguments may avoid it"))
}

/// seconds after which a job is given up, for what no cancel point reaches: a pattern that backtracks for ever, a kernel that never ends
fn patience() -> Res<u64> {
    match std::env::var("KILN_JOB_SECONDS") { Err(_) => Ok(600), Ok(s) => s.parse().or_else(|_| Err(Error(format!("KILN_JOB_SECONDS must be a whole number of seconds, got {s:?}")))) }
}
/// Runs `f` on a thread of its own, so that a panic, a thread stopped for its memory or one that does not come back ends only this job.
pub fn guard<T: Send + 'static>(job: &'static Job, f: impl FnOnce(&'static Job) -> Res<T> + Send + 'static) -> Res<T> {
    let limit = patience()?;
    let (tx, rx) = mpsc::channel();
    std::thread::Builder::new().stack_size(8 << 20).spawn(move || { tx.send(catch_unwind(AssertUnwindSafe(|| f(job)))).ok(); })?;
    let (from, mut stopping) = (Instant::now(), None);
    let r = loop {
        match rx.recv_timeout(Duration::from_millis(50)) {
            Ok(Ok(r)) => break r,
            Ok(Err(p)) => break Err(panicked(p)),
            Err(mpsc::RecvTimeoutError::Timeout) if !job.dead.load(Acquire) => {
                // a thread left behind runs on until the process ends or it comes back
                if from.elapsed().as_secs() >= limit {
                    job.cancel.store(true, SeqCst);
                    // time to reach a cancel point (a k.* call, a step of the pipeline, a few thousand steps of a script): that gives its thread and memory back
                    let late = |more: &str| Err(Error(format!("stopped after {limit} s: it takes too long (a loop or a regex that never ends?); KILN_JOB_SECONDS raises the limit{more}")));
                    break match rx.recv_timeout(Duration::from_secs(2)) {
                        Ok(Ok(r)) if r.is_ok() => r,
                        Err(mpsc::RecvTimeoutError::Timeout) => late("; it reaches no cancel point, so its thread and memory are held until the process ends"),
                        _ => late(""),
                    };
                }
                if job.cancel.load(Relaxed) && !job.over.load(Relaxed) && stopping.get_or_insert_with(Instant::now).elapsed() > Duration::from_secs(2) { break Err(Error("cancelled".into())); }
            }
            Err(_) => break Err(Error("cancelled".into())),
        }
    };
    if !job.over.load(Relaxed) { return r; }
    let why = format!("out of memory: it needs more than {} MB; use a coarser voxel size, fewer triangles or smaller maps, or raise limits.mem_mb in kiln.json", job.limit_mb());
    r.map_err(|e| Error(if e.0.contains("cancelled") { e.0.replace("TimeoutError: stopped: the job was cancelled", "cancelled").replacen("cancelled", &why, 1) } else { e.0 }))
}

/// A project as one command sees it.
pub struct Project { pub profile: Arc<Profile>, pub store: Arc<Store>, /** has a kiln.json */ pub real: bool, /** the settings as text, for keys */ text: String }
impl Project {
    /// The project a file or folder belongs to.
    pub fn of(p: &Path) -> Res<Project> {
        let full = std::path::absolute(p)?;
        let dir = if full.is_dir() { &full } else { full.parent().unwrap_or(&full) };
        let profile = Profile::load(dir)?;
        let threads = profile.json.get("limits").and_then(|l| l.get("threads")?.idx()).unwrap_or(0);
        // has an effect until the first loop runs
        // a huge number would start that many threads
        if threads > 0 { par::set_threads(threads.min(256)); }
        Ok(Project { store: Arc::new(Store::new(&profile.root)), real: dir.ancestors().any(|d| d.join("kiln.json").is_file()), text: profile.json.dump(), profile: Arc::new(profile) })
    }
    pub fn dir(&self, key: &str) -> PathBuf { self.profile.root.join(self.profile.json.get(key).and_then(|s| s.str()).unwrap_or(".")).components().collect() }
    fn limit_mb(&self) -> usize { self.profile.json.get("limits").and_then(|l| l.get("mem_mb")?.num()).unwrap_or(0.0).ceil() as usize }
    /// what a job may hold: the budget, else as much as a script may
    pub fn limit(&self) -> usize { match self.limit_mb() { 0 => 2 << 30, m => m.saturating_mul(1 << 20) } }
    /// key of a cached value
    pub fn key(&self, parts: &[&str]) -> String {
        let mut h = Hasher::default();
        h.write(build_id().as_bytes()).write(self.text.as_bytes());
        for p in parts { h.write(p.as_bytes()); }
        h.hex()
    }
}

/// What `run` was asked for.
#[derive(Clone, Default)]
pub struct Opts { pub params: Vec<(String, Json)>, pub draft: bool, pub sheet: bool, pub force: bool, pub prune: bool, pub out: Option<PathBuf> }

/// where the files of an asset go; a draft must not replace a finished file
fn out_dir(p: &Project, o: &Opts) -> PathBuf { match &o.out { Some(d) => d.clone(), None => p.dir("out").join(if o.draft { "draft" } else { "" }) } }
/// lower case and forward slashes, to compare paths and find them in messages
fn flat(s: &str) -> String { s.replace("\\\\", "/").replace('\\', "/").to_lowercase() }
/// Every file an asset can be expected to write, to tell who reads whose output.
fn expected(t: &Todo, o: &Opts) -> Vec<String> {
    let name = |key: &str| t.p.profile.json.get("names").and_then(|n| n.get(key)?.str()).map(String::from);
    let out = std::path::absolute(out_dir(&t.p, o)).unwrap_or_default();
    let fill = |s: String, n: &str, map: &str, ext: &str| s.replace("{id}", &t.id).replace("{n}", n).replace("{map}", map).replace("{ext}", ext).replace("{class}", &t.class);
    let mut all = vec![fill(name("file").unwrap_or("{id}.glb".into()), "", "", "")];
    for n in 1..9 { all.push(fill(name("lod").unwrap_or("{id}-lod{n}.glb".into()), &n.to_string(), "", "")); }
    for map in ["base", "normal", "orm", "emissive"] { for ext in ["png", "jpg", "webp"] { all.push(fill(name("map").unwrap_or("{id}-{map}.{ext}".into()), "", map, ext)); } }
    all.iter().map(|f| flat(&out.join(f).components().collect::<PathBuf>().to_string_lossy())).collect()
}
/// the path below the project folder, as a failed read names it from whatever folder it started at
fn tail<'a>(p: &Project, file: &'a str) -> &'a str { file.strip_prefix(&flat(&p.profile.root.components().collect::<PathBuf>().to_string_lossy())).unwrap_or(file) }

/// One asset to build.
struct Todo { p: Arc<Project>, file: PathBuf, id: String, key: String, class: String, mb: usize, /** `mb` comes from its last report */ known: bool }

/// `path/x.py:asset` into its parts; the colon of a drive is not one.
pub fn target(s: &str) -> (PathBuf, Option<&str>) {
    match s.rsplit_once(':') { Some((f, a)) if f.len() > 1 && !a.contains(['/', '\\']) => (f.into(), Some(a)), _ => (s.into(), None) }
}
/// How a path is shown: from the current folder if it is below it, with forward slashes.
pub fn show(p: &Path) -> String {
    let p = std::path::absolute(p).unwrap_or(p.into());
    let here = std::env::current_dir().unwrap_or_default();
    p.strip_prefix(&here).unwrap_or(&p).to_string_lossy().replace('\\', "/")
}
fn failed(name: &str, v: &str, e: &str) -> Json { Json::obj([(name, v.into()), ("ok", false.into()), ("error", e.into())]) }
/// 3 when a budget of the class was the only problem
fn code_of(e: &str) -> i32 { if e.contains("over budget:") { 3 } else { 1 } }

/// The assets a target means. The list of a script comes from the cache when the script and its imports are unchanged.
fn plan(p: &Arc<Project>, t: &str, o: &Opts, call: &Call) -> Res<(Vec<Todo>, Option<(String, Json)>)> {
    let (file, one) = target(t);
    if !file.is_file() { bail!("no script at {}{}", file.display(), if file.is_dir() { ": it is a folder; name the .py files in it" } else { "" }); }
    let full = std::path::absolute(&file)?;
    let path = full.strip_prefix(&p.store.root).unwrap_or(&full).to_string_lossy().replace('\\', "/");
    let mode = if o.draft { "draft" } else { "full" };
    let params = Json::Obj(o.params.clone()).dump();
    let todo = |id: &str, class: &str| {
        let (mb, known) = estimate(p, id, class, o.draft);
        Todo { p: p.clone(), file: file.clone(), key: p.key(&["asset", &path, id, &params, mode]), class: class.into(), mb, known, id: id.into() }
    };
    if let Some(a) = one { return Ok((vec![todo(a, "prop")], None)); }
    let key = p.key(&["list", &path]);
    // the list is as old as this: a script edited since must not keep it
    let since = SystemTime::now();
    let list = match p.store.get(&key).filter(|_| !o.force) {
        Some(l) => l,
        None => {
            let (f, env) = (file.clone(), env(p, o, call, &path));
            let (all, reads) = guard(call.job(p.limit()), move |j| { let env = Env { cancel: j.cancel.clone(), ..env }; j.track(|| kit::list(&f, &env)) })?;
            if all.is_empty() { bail!("{} registers no asset; put @k.asset('name') above a function that returns its parts", file.display()); }
            let list = Json::Arr(all.iter().flat_map(|l| std::iter::once(&l.name).chain(l.variants.iter().map(|v| &v.0)).map(|n| Json::from(vec![n.as_str(), &l.class]))).collect());
            p.store.put(&key, &reads, list.clone(), since)?;
            list
        }
    };
    let word = |j: &Json, i: usize| j.at(i).and_then(|s| s.str()).unwrap_or("").to_string();
    Ok((list.arr().iter().map(|a| todo(&word(a, 0), &word(a, 1))).collect(), Some((key, list))))
}
fn env(p: &Project, o: &Opts, call: &Call, name: &str) -> Env {
    let (log, name) = (call.log.clone(), name.to_string());
    let out = (o.draft || o.out.is_some()).then(|| out_dir(p, o));
    Env { profile: p.profile.clone(), draft: o.draft, out, cancel: Arc::default(), log: Arc::new(move |m| log(&format!("{name}: {m}"))) }
}
fn report_file(p: &Project, id: &str, draft: bool) -> Res<PathBuf> { inside(&p.dir("report").join(if draft { "draft" } else { "" }), &format!("{id}.json")) }
/// a quarter above what was measured, for what pool workers held and nobody counted
fn margin(mb: f64) -> usize { (mb * 1.25) as usize + 8 }
/// MB an asset will need and whether that is known from its last report; if not, it follows from the map sizes of its class.
fn estimate(p: &Project, id: &str, class: &str, draft: bool) -> (usize, bool) {
    let last = report_file(p, id, draft).ok().and_then(|f| Json::parse(&std::fs::read_to_string(f).ok()?).ok()?.get("peak_mb")?.num());
    let mb = match last {
        Some(m) => margin(m),
        // what a texel of a map costs while baking, over a high poly of some 500k triangles
        None => 64 + p.profile.class(class).map_or(28, |c| c.maps.iter().map(|&s| s as usize * s as usize * 12).sum::<usize>() >> if draft { 24 } else { 20 }),
    };
    (mb.min(p.limit() >> 20), last.is_some())
}

type Files = Vec<(String, Vec<u8>)>;
fn parts(f: &Files) -> Vec<(&str, &[u8])> { f.iter().map(|(n, b)| (&n[..], &b[..])).collect() }
/// A finished asset from the cache, its files included.
fn hit(t: &Todo) -> Option<(Json, Files)> {
    let v = t.p.store.get(&t.key)?;
    let files = v.get("files")?.items().iter().map(|(n, h)| Some((n.clone(), t.p.store.bytes(h.str()?)?))).collect::<Option<_>>()?;
    Some((v.get("report")?.clone(), files))
}
/// The build itself; stores the result. With the files it read.
fn build(t: &Todo, o: &Opts, env: &Env, job: &'static Job) -> Res<((Json, Files), Vec<(PathBuf, String)>)> {
    let since = SystemTime::now();
    let done = job.track(|| kit::build(&t.file, &t.id, &o.params, env))?;
    let (files, mut report) = (done.built.files, done.built.report);
    if job.peak() > 0 { report.set("peak_mb", (job.peak() >> 20).max(1)); }
    let store = &t.p.store;
    let kept = files.iter().map(|(n, b)| Ok((n.clone(), Json::from(store.keep(b)?)))).collect::<Res<Vec<_>>>()?;
    store.put(&t.key, &done.read, Json::obj([("report", report.clone()), ("files", Json::Obj(kept))]), since)?;
    Ok(((report, files), done.read))
}
/// who of this run placed which file
type Placed = Mutex<HashMap<String, String>>;
/// Puts the files in place, draws the sheet and makes the line of the asset. Everything written is recorded at once, so that another
/// process's --prune sees it and a killed run has not lost it.
fn finish(t: &Todo, o: &Opts, (report, files): (Json, Files), cached: bool, start: Instant, placed: &Placed) -> Res<Json> {
    let out = out_dir(&t.p, o);
    let report_dir = t.p.dir("report");
    let record = |files: Vec<PathBuf>| prune::record(&t.p.store, &t.file, &[Made { id: t.id.clone(), out: out.clone(), report: report_dir.clone(), files }], None);
    let mut wrote: Vec<PathBuf> = files.iter().map(|f| out.join(&f.0)).collect();
    {
        let _lock = t.p.store.lock()?;
        let mut taken = placed.lock().unwrap();
        for f in &wrote {
            if let Some(other) = taken.get(&flat(&f.to_string_lossy())).filter(|i| **i != t.id) { bail!("'{other}' and '{}' would both write {}; rename one, or change \"names\" in kiln.json", t.id, show(f)); }
        }
        for f in &wrote { taken.insert(flat(&f.to_string_lossy()), t.id.clone()); }
        drop(taken);
        t.p.store.place(&out, &files)?;
        let at = report_file(&t.p, &t.id, o.draft)?;
        let text = report.pretty();
        if std::fs::read(&at).map_or(true, |b| b != text.as_bytes()) { t.p.store.write(&[(at.clone(), text.as_bytes())])?; }
        wrote.push(at);
        record(wrote.clone())?;
    }
    let kb = |b: &[u8]| Json::from((b.len() as f64 / 100.0).round() / 10.0);
    let mut l = Json::obj([("id", t.id.as_str().into()), ("ok", true.into()), ("files", Json::Obj(files.iter().map(|(n, b)| (show(&out.join(n)), kb(b))).collect()))]);
    if let Some(n) = report.get("tris") { l.set("tris", n.clone()); }
    if cached { l.set("cached", true); } else { l.set("seconds", (start.elapsed().as_secs_f64() * 100.0).round() / 100.0); }
    if let Some(n) = report.get("peak_mb") { l.set("peak_mb", n.clone()); }
    if let Some(w) = report.get("warnings").filter(|w| !w.arr().is_empty()) { l.set("warnings", w.clone()); }
    if o.sheet {
        let r = sheet::draw(&t.p, &t.id, &parts(&files), &sheet::Ask::default(), &report, !o.force)?;
        let dir = t.p.dir("report").join(if o.draft { "draft" } else { "" });
        wrote.extend(r.pictures.iter().map(|p| dir.join(format!("{}.{}.jpg", t.id, p.0))));
        l.set("sheet", sheet::save(&t.p, &dir, &t.id, &r)?);
        let _lock = t.p.store.lock()?;
        record(wrote)?;
    }
    Ok(l)
}

/// How a queued asset ended: its line, or the assets it has to wait for.
enum Built { Done(Json, bool), Later(Vec<usize>) }
struct Queue { items: Vec<(usize, Option<(Json, Files)>)>, /** whom each asset reads */ deps: Vec<HashSet<usize>>, /** finished, and whether well */ done: Vec<Option<bool>>, running: usize }
/// "a -> b -> a", following what `from` waits for.
fn cycle(q: &Queue, todo: &[Arc<Todo>], from: usize) -> String {
    let (mut path, mut at) = (vec![from], from);
    while let Some(&next) = q.deps[at].iter().filter(|&&d| q.done[d].is_none()).min() {
        if let Some(i) = path.iter().position(|&p| p == next) {
            path.push(next);
            return path[i..].iter().map(|&p| &todo[p].id[..]).collect::<Vec<_>>().join(" -> ");
        }
        path.push(next);
        at = next;
    }
    todo[from].id.clone()
}

/// Builds everything `targets` mean; one line per asset as it gets ready. The exit code.
pub fn run(targets: &[String], o: &Opts, call: &Call) -> i32 {
    let code = AtomicI32::new(0);
    let fail = |name: &str, v: &str, e: &Error| {
        let c = code_of(&e.0);
        code.try_update(SeqCst, SeqCst, |old| Some(if old == 1 { 1 } else { c })).ok();
        (call.line)(failed(name, v, &e.0));
    };
    let mut projects: HashMap<PathBuf, Arc<Project>> = HashMap::new();
    let mut of = |t: &String| -> Res<Arc<Project>> {
        let p = Project::of(&target(t).0)?;
        Ok(projects.entry(p.profile.root.clone()).or_insert(Arc::new(p)).clone())
    };
    let of: Vec<Res<Arc<Project>>> = targets.iter().map(&mut of).collect();
    let plans = par::map(targets.len(), |i| of[i].clone().and_then(|p| plan(&p, &targets[i], o, call)));
    // script -> its project, and every asset it has when the whole of it was asked for
    let mut scripts: HashMap<PathBuf, (Arc<Project>, Option<(String, Json)>)> = HashMap::new();
    for (i, t) in targets.iter().enumerate() {
        let (Ok(p), Ok(l)) = (&of[i], &plans[i]) else { continue };
        let file = target(t).0;
        let s = scripts.entry(std::path::absolute(&file).unwrap_or(file)).or_insert((p.clone(), None));
        if l.1.is_some() { s.1 = l.1.clone(); }
    }
    let mut todo: Vec<Todo> = vec![];
    // names that differ only in case are one file on Windows
    let mut taken: HashMap<(PathBuf, String), (PathBuf, String)> = HashMap::new();
    for (t, r) in targets.iter().zip(plans) {
        for j in match r { Ok(l) => l.0, Err(e) => { fail("file", t, &e); continue; } } {
            let full = std::path::absolute(&j.file).unwrap_or(j.file.clone());
            match taken.entry((o.out.clone().unwrap_or(j.p.dir("out")), j.id.to_lowercase())) {
                Entry::Vacant(e) => { e.insert((full, j.id.clone())); todo.push(j); }
                Entry::Occupied(e) => { let (f, id) = e.get(); if *f != full || *id != j.id { fail("id", &j.id, &Error(format!("{} and {} both have an asset '{id}'{} and would write the same files; rename one", f.display(), full.display(), if *id == j.id { "" } else { " (the names differ only in case)" }))); } }
            }
        }
    }
    let total = todo.len();
    let ready = AtomicI32::new(0);
    let step = |id: &str| { let n = ready.fetch_add(1, SeqCst) + 1; (call.progress)(n as usize, total, id); };

    // who read whose output last time: those are built in that order
    // those kiln names, and those the script wrote itself the last time
    let files: Arc<Vec<Vec<String>>> = Arc::new(todo.iter().map(|t| {
        let mut f = expected(t, o);
        f.extend(prune::recorded(&t.p.store, &t.file, &t.id).iter().filter(|p| p.extension().is_none_or(|e| e != "json" && e != "jpg")).map(|p| flat(&p.to_string_lossy())));
        f
    }).collect());
    let owners = |i: usize, reads: &[PathBuf], files: &[Vec<String>]| -> Vec<usize> {
        let reads: Vec<String> = reads.iter().map(|r| flat(&r.to_string_lossy())).collect();
        (0..files.len()).filter(|&j| j != i && reads.iter().any(|r| files[j].contains(r))).collect()
    };
    let deps: Vec<HashSet<usize>> = (0..total).map(|i| owners(i, &todo[i].p.store.reads(&todo[i].key), &files).into_iter().collect()).collect();

    // what the cache has costs a few file reads; a sheet still to be drawn waits for its share of the memory below
    let placed: Arc<Placed> = Arc::default();
    let hits = par::map(total, |i| {
        let t = &todo[i];
        let h = if o.force || !deps[i].is_empty() { return None } else { hit(t)? };
        if o.sheet && sheet::find(&t.p, &t.id, &parts(&h.1), &sheet::Ask::default(), &h.0).is_none() { return Some(Err(h)); }
        Some(Ok(catch_unwind(AssertUnwindSafe(|| finish(t, o, h, true, Instant::now(), &placed))).unwrap_or_else(|p| Err(panicked(p)))))
    });
    let todo: Vec<Arc<Todo>> = todo.into_iter().map(Arc::new).collect();
    let mut q = Queue { items: vec![], deps, done: vec![None; total], running: 0 };
    // assets that failed to find a file of the output folder: an asset of this run may write it, so they go again when all else is done
    let last: Mutex<HashSet<usize>> = Mutex::default();
    for (i, h) in hits.into_iter().enumerate() {
        let t = &todo[i];
        match h {
            Some(Ok(Ok(l))) => { q.done[i] = Some(true); (call.line)(l); step(&t.id); }
            Some(Ok(Err(e))) => { q.done[i] = Some(false); fail("id", &t.id, &e); step(&t.id); }
            Some(Err(h)) => q.items.push((i, Some(h))),
            None => q.items.push((i, None)),
        }
    }
    let built = !q.items.is_empty();
    // the largest first, so that none of them is left to run alone at the end
    q.items.sort_by_key(|i| std::cmp::Reverse(todo[i.0].mb));
    let workers = q.items.len().min(par::threads());
    let (queue, wake) = (Mutex::new(q), Condvar::new());
    // class -> how many were measured in this run, and the largest: a better guess for the rest of a new batch than the map sizes
    let peers: Mutex<HashMap<String, (usize, usize)>> = Mutex::default();
    // an asset whose inputs are ready and that fits in the memory budget
    let next = || {
        let mut q = queue.lock().unwrap();
        let from = Instant::now();
        loop {
            if call.stopped() || (q.items.is_empty() && q.running == 0) { return None; }
            let mut ready: Vec<usize> = (0..q.items.len()).filter(|&k| q.deps[q.items[k].0].iter().all(|&d| q.done[d].is_some())).collect();
            {
                let last = last.lock().unwrap();
                if ready.iter().any(|&k| !last.contains(&q.items[k].0)) { ready.retain(|&k| !last.contains(&q.items[k].0)); }
                else if q.running > 0 { ready.clear(); }
            }
            // nothing runs and nothing is ready: what is left waits for itself
            if ready.is_empty() && q.running == 0 { return None; }
            let want: Vec<_> = { let l = peers.lock().unwrap(); ready.iter().map(|&k| { let t = &todo[q.items[k].0]; (match l.get(&t.class) { Some(&(2.., m)) if !t.known => t.mb.min(margin(m as f64 * 1.5)), _ => t.mb }, t.p.limit_mb()) }).collect() };
            // shortcut: after five seconds an idle process goes over the shared budget by one asset, instead of queueing fairly
            if let Some(i) = (!want.is_empty()).then(|| mem::reserve(&want, from.elapsed() > Duration::from_secs(5))).flatten() {
                q.running += 1;
                let (n, have) = q.items.remove(ready[i]);
                let failed = q.deps[n].iter().copied().find(|&d| q.done[d] == Some(false));
                return Some((n, have, want[i].0, q.done.clone(), failed));
            }
            // our own jobs wake us, those of other processes cannot
            q = wake.wait_timeout(q, Duration::from_millis(20)).unwrap().0;
        }
    };
    std::thread::scope(|s| for _ in 0..workers {
        s.spawn(|| while let Some((n, have, mb, done, broken)) = next() {
            let t = todo[n].clone();
            let start = Instant::now();
            let job = call.job(t.p.limit());
            let env = Env { cancel: job.cancel.clone(), ..env(&t.p, o, call, &t.id) };
            let r = match broken {
                Some(d) => Err(Error(format!("it reads the output of '{}', which failed", todo[d].id))),
                None => {
                    let (t2, o2, files2, done2, placed2) = (t.clone(), o.clone(), files.clone(), done.clone(), placed.clone());
                    guard(job, move |j| {
                        let had = have.or_else(|| (!o2.force).then(|| hit(&t2)).flatten());
                        let cached = had.is_some();
                        let made = match had {
                            Some(h) => h,
                            None => {
                                let (made, reads) = build(&t2, &o2, &env, j)?;
                                // it may have read what another asset is about to replace
                                let reads: Vec<PathBuf> = reads.into_iter().map(|r| r.0).collect();
                                let early: Vec<usize> = owners(n, &reads, &files2).into_iter().filter(|&d| done2[d].is_none()).collect();
                                if !early.is_empty() { return Ok(Built::Later(early)); }
                                made
                            }
                        };
                        j.count(|| finish(&t2, &o2, made, cached, start, &placed2)).map(|l| Built::Done(l, cached))
                    })
                }
            };
            // a read that failed on the output of an asset still to be built is no failure yet
            let r = r.or_else(|e| {
                let text = flat(&e.0);
                let early: Vec<usize> = (0..total).filter(|&d| d != n && done[d].is_none() && files[d].iter().any(|f| text.contains(tail(&todo[d].p, f)))).collect();
                if !(text.contains("cannot read") || text.contains("filenotfounderror")) { return Err(e); }
                if !early.is_empty() { return Ok(Built::Later(early)); }
                let out = flat(&std::path::absolute(out_dir(&t.p, o)).unwrap_or_default().to_string_lossy());
                if text.contains(tail(&t.p, &out).trim_start_matches('/')) && done.iter().filter(|d| d.is_none()).count() > 1 && last.lock().unwrap().insert(n) { return Ok(Built::Later(vec![])); }
                Err(e)
            });
            mem::release(mb);
            let mut q = queue.lock().unwrap();
            q.running -= 1;
            match r {
                Ok(Built::Later(d)) => { q.deps[n].extend(d); q.items.push((n, None)); }
                Ok(Built::Done(l, cached)) => {
                    if !cached { let mut l = peers.lock().unwrap(); let e = l.entry(t.class.clone()).or_default(); *e = (e.0 + 1, e.1.max(job.peak() >> 20)); }
                    q.done[n] = Some(true);
                    (call.line)(l);
                    step(&t.id);
                }
                Err(e) => { q.done[n] = Some(false); fail("id", &t.id, &e); step(&t.id); }
            }
            drop(q);
            wake.notify_all();
        });
    });
    let q = queue.into_inner().unwrap();
    if !call.stopped() {
        for &(n, _) in &q.items {
            fail("id", &todo[n].id, &Error(format!("dependency cycle: {}; each reads the output of the next, so none can be built first", cycle(&q, &todo, n))));
            step(&todo[n].id);
        }
        let ids = |l: &Json| l.arr().iter().filter_map(|a| Some(a.at(0)?.str()?.to_string())).collect::<Vec<_>>();
        let listed: HashSet<String> = scripts.values().filter_map(|s| s.1.as_ref()).flat_map(|l| ids(&l.1)).collect();
        for p in projects.values() {
            let done = p.store.lock().and_then(|_lock| {
                // a script edited while it was built may have assets this run never saw: then nothing of it is marked as gone
                let now = Store::new(&p.store.root);
                for (file, (sp, list)) in &scripts {
                    if let Some((key, list)) = list { if sp.store.root == p.store.root && now.get(key).as_ref().is_some_and(|l| l.dump() == list.dump()) { prune::record(&p.store, file, &[], Some(&ids(list)))?; } }
                }
                prune::stale(&p.store, &out_dir(p, o), o.prune, &listed)
            });
            match done {
                Ok((left, removed)) => {
                    let say = |key: &str, v: &[PathBuf], note: &str| if !v.is_empty() {
                        (call.line)(Json::obj([(key, v.iter().take(5).map(|f| show(f)).collect::<Vec<_>>().into()), ("count", v.len().into()), ("note", note.into())]));
                    };
                    say("pruned", &removed, "no asset makes them now");
                    say("stale", &left, if o.prune { "changed since kiln wrote them, so they are kept" } else { "kiln wrote these and no asset makes them now; kiln run --prune removes them" });
                }
                Err(e) => fail("file", &show(&p.store.root), &e),
            }
        }
    }
    if built { for p in projects.values() { p.store.sweep(); } }
    if call.stopped() { 1 } else { code.load(SeqCst) }
}

/// Runs the scripts up to the baking and prints the health of every part, one line per asset.
pub fn check(targets: &[String], call: &Call) -> i32 {
    let bad = AtomicBool::new(false);
    let seen = Mutex::new(HashSet::new());
    let lines = par::map(targets.len(), |i| -> Res<Vec<Json>> {
        let (file, one) = target(&targets[i]);
        if !seen.lock().unwrap().insert(targets[i].clone()) { return Ok(vec![]); }
        if !file.is_file() { bail!("no script at {}", file.display()); }
        let p = Project::of(&file)?;
        let (one, env) = (one.map(String::from), env(&p, &Opts::default(), call, &targets[i]));
        let shown = file.display().to_string();
        let r = guard(call.job(p.limit()), move |j| { let env = Env { cancel: j.cancel.clone(), ..env }; j.track(|| kit::check(&file, one.as_deref(), &env)) })?;
        let all = r.get("assets").map_or(vec![], |a| a.arr().to_vec());
        if all.is_empty() { bail!("{shown} registers no asset; put @k.asset('name') above a function that returns its parts"); }
        Ok(all)
    });
    for (t, r) in targets.iter().zip(lines) {
        for l in r.unwrap_or_else(|e| vec![failed("file", t, &e.0)]) {
            if l.get("ok").and_then(|o| o.bool()) != Some(true) { bad.store(true, SeqCst); }
            (call.line)(l);
        }
    }
    bad.load(SeqCst) as i32
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_job_over_its_time_gives_its_memory_back() {
        static FREED: AtomicBool = AtomicBool::new(false);
        struct Held;
        impl Drop for Held { fn drop(&mut self) { FREED.store(true, SeqCst); } }
        std::env::set_var("KILN_JOB_SECONDS", "1");
        let r: Res<()> = guard(Job::new(1 << 30), |j| {
            let _held = Held;
            // what a kernel call does when the job is cancelled
            while !j.cancel.load(SeqCst) { std::thread::sleep(Duration::from_millis(5)); }
            std::thread::sleep(Duration::from_millis(200));
            bail!("cancelled")
        });
        std::env::remove_var("KILN_JOB_SECONDS");
        let e = r.unwrap_err().0;
        assert!(FREED.load(SeqCst) && e.contains("stopped after 1 s") && !e.contains("held until"), "{e}");
    }
}
