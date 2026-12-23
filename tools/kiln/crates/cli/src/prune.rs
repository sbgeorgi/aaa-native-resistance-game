//! What kiln wrote for each script, so that the files of assets that are gone can be listed and, when asked, removed.
//! `.kiln/made/<script>.json`: {"script": "props.py", "files": {"build/crate.glb": ["crate", hash, "build"]}}; the id "" means no asset makes it any more,
//! the last word is the output folder of the run that wrote it: only a run into that folder may call it stale.
use crate::store::Store;
use base::{hash, Json, Res};
use std::collections::HashSet;
use std::path::{Component, Path, PathBuf};

/// The files one asset was given in this run; `out`: its output folder.
pub struct Made { pub id: String, pub out: PathBuf, /** reports and sheets: never stale */ pub report: PathBuf, pub files: Vec<PathBuf> }

fn folder(store: &Store) -> PathBuf { store.root.join(".kiln/made") }
/// relative to the project when below it, so that a moved project keeps its record
fn short(store: &Store, p: &Path) -> String {
    let p: PathBuf = std::path::absolute(p).unwrap_or(p.into()).components().collect();
    p.strip_prefix(&store.root).unwrap_or(&p).to_string_lossy().replace('\\', "/")
}
/// path, asset id, hash, output folder
type Entry = (String, String, String, String);
fn load(f: &Path) -> Option<(String, Vec<Entry>)> {
    let j = Json::parse(&std::fs::read_to_string(f).ok()?).ok()?;
    let word = |v: &Json, i: usize| v.at(i).and_then(|s| s.str()).unwrap_or("").to_string();
    // records without a folder: the file's own, so that nothing further up can claim it
    let folder = |p: &str, v: &Json| v.at(2).and_then(|s| s.str()).map_or_else(|| p.rsplit_once('/').map_or("", |s| s.0).into(), String::from);
    Some((j.get("script")?.str()?.to_string(), j.get("files")?.items().iter().map(|(p, v)| (p.clone(), word(v, 0), word(v, 1), folder(p, v))).collect()))
}
fn save(store: &Store, at: PathBuf, script: &str, files: &[Entry]) -> Res<()> {
    if files.is_empty() { std::fs::remove_file(at).ok(); return Ok(()); }
    let list = Json::Obj(files.iter().map(|(p, id, h, out)| (p.clone(), Json::from(vec![id.as_str(), h.as_str(), out.as_str()]))).collect());
    store.write(&[(at, Json::obj([("script", script.into()), ("files", list)]).pretty().as_bytes())])
}

/// Adds what a run of `script` wrote. `listed`: every asset the script has now, when the whole script was asked for.
pub fn record(store: &Store, script: &Path, made: &[Made], listed: Option<&[String]>) -> Res<()> {
    let script = short(store, script);
    let at = folder(store).join(format!("{}.json", hash::hash(script.as_bytes())));
    let mut files = load(&at).map_or(vec![], |l| l.1);
    for m in made {
        let new: Vec<(String, PathBuf)> = m.files.iter().map(|f| (short(store, f), f.clone())).collect();
        let out = short(store, &m.out);
        // a file this asset wrote into the same output folder before and not now; reports and sheets stay
        let report = format!("{}/", short(store, &m.report));
        for e in &mut files { if e.1 == m.id && e.3.eq_ignore_ascii_case(&out) && !e.0.starts_with(&report) && !new.iter().any(|n| n.0 == e.0) { e.1.clear(); } }
        for (name, path) in new {
            let Ok(b) = std::fs::read(path) else { continue };
            files.retain(|e| e.0 != name);
            files.push((name, m.id.clone(), hash::hash(&b), out.clone()));
        }
    }
    if let Some(ids) = listed { for e in &mut files { if !ids.contains(&e.1) { e.1.clear(); } } }
    files.sort();
    save(store, at, &script, &files)
}

/// The files `id` of `script` was given last time.
pub fn recorded(store: &Store, script: &Path, id: &str) -> Vec<PathBuf> {
    let script = short(store, script);
    let files = load(&folder(store).join(format!("{}.json", hash::hash(script.as_bytes())))).map_or(vec![], |l| l.1);
    files.into_iter().filter(|e| e.1 == id).map(|e| store.root.join(e.0)).collect()
}

/// Files kiln wrote into `out` that no asset makes now; what runs with another output folder wrote is theirs.
/// With `prune` they are removed, unless someone changed them since.
/// `listed`: the ids of the scripts of this run, failed ones included: their files stay, wherever they were recorded.
/// Returns (left alone or only listed, removed).
pub fn stale(store: &Store, out: &Path, prune: bool, listed: &HashSet<String>) -> Res<(Vec<PathBuf>, Vec<PathBuf>)> {
    let out = short(store, out);
    let all: Vec<(PathBuf, String, Vec<Entry>)> = std::fs::read_dir(folder(store)).into_iter().flatten().flatten()
        .filter_map(|e| load(&e.path()).map(|(s, f)| (e.path(), s, f))).collect();
    // any letter case: one file on Windows
    let live: HashSet<String> = all.iter().filter(|m| store.root.join(&m.1).is_file()).flat_map(|m| m.2.iter().filter(|e| !e.1.is_empty()).map(|e| e.0.to_lowercase())).collect();
    let (mut left, mut removed) = (vec![], vec![]);
    for (at, script, files) in all {
        let gone = !store.root.join(&script).is_file();
        let mut keep = vec![];
        for e in &files {
            if !e.3.eq_ignore_ascii_case(&out) || !(gone || e.1.is_empty()) || (gone && listed.contains(&e.1)) { keep.push(e.clone()); continue; }
            let path = store.root.join(&e.0);
            // another asset writes it now, it is gone already, or the record is not one of ours
            if live.contains(&e.0.to_lowercase()) || !path.is_file() || Path::new(&e.0).components().any(|c| c == Component::ParentDir) { continue; }
            if prune && std::fs::read(&path).is_ok_and(|b| hash::hash(&b) == e.2) && std::fs::remove_file(&path).is_ok() { removed.push(path); }
            else { left.push(path); keep.push(e.clone()); }
        }
        if keep.len() != files.len() { save(store, at, &script, &keep)?; }
    }
    left.sort();
    removed.sort();
    Ok((left, removed))
}
