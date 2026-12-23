//! `.kiln/` in the project folder: finished results under the hash of everything that went into them, and files that appear whole or not at all.
use base::{bail, hash, Error, Json, Res};
use kit::file_state as state;
use std::collections::HashMap;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering::Relaxed};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, SystemTime};

/// Identifies this build of kiln: another binary may build other bytes from the same script.
pub fn build_id() -> &'static str {
    static ID: OnceLock<String> = OnceLock::new();
    ID.get_or_init(|| {
        let m = std::env::current_exe().and_then(std::fs::metadata);
        let at = m.as_ref().ok().and_then(|m| m.modified().ok()?.duration_since(SystemTime::UNIX_EPOCH).ok()).map_or(0, |d| d.as_nanos());
        format!("{} {} {at}", env!("CARGO_PKG_VERSION"), m.map_or(0, |m| m.len()))
    })
}

/// versions remembered per asset and parameter set, so that going back to an earlier script is a hit
const VERSIONS: usize = 6;
/// bytes at which the oldest results go
const FULL: u64 = 2 << 30;

/// One project's cache, with the hashes of the files looked at during one command.
pub struct Store { pub root: PathBuf, dir: PathBuf, seen: Mutex<HashMap<PathBuf, String>> }
impl Store {
    pub fn new(root: &Path) -> Store { let root: PathBuf = root.components().collect(); Store { dir: root.join(".kiln"), root, seen: Mutex::default() } }
    fn file(&self, name: &str) -> PathBuf { self.dir.join("cache").join(name) }
    /// Paths below the project are kept relative, so that a moved project keeps its cache.
    fn short(&self, p: &Path) -> String { p.strip_prefix(&self.root).unwrap_or(p).to_string_lossy().replace('\\', "/") }
    /// `state` of an input, looked at once a command.
    fn stamp(&self, p: &str) -> String {
        let p = self.root.join(p);
        if let Some(h) = self.seen.lock().unwrap().get(&p) { return h.clone(); }
        let h = state(&p);
        self.seen.lock().unwrap().insert(p, h.clone());
        h
    }
    /// The value stored under `key` when all files it was made from are unchanged.
    pub fn get(&self, key: &str) -> Option<Json> {
        let all = Json::parse(&std::fs::read_to_string(self.file(&format!("{key}.json"))).ok()?).ok()?;
        let hit = all.arr().iter().find(|v| v.get("reads").is_some_and(|r| r.items().iter().all(|(p, h)| h.str() == Some(&self.stamp(p)))))?;
        hit.get("value").cloned()
    }
    /// The files the newest value under `key` was made from, changed since or not.
    pub fn reads(&self, key: &str) -> Vec<PathBuf> {
        let all = std::fs::read_to_string(self.file(&format!("{key}.json"))).ok().and_then(|t| Json::parse(&t).ok()).unwrap_or(Json::Null);
        all.at(0).and_then(|v| v.get("reads")).map_or(vec![], |r| r.items().iter().map(|(p, _)| self.root.join(p).components().collect()).collect())
    }
    /// Remembers `value`, made from `reads` in the state each had when it was read. Nothing is stored when one is not in that state any more, or
    /// was written after `since`, when the work began.
    pub fn put(&self, key: &str, reads: &[(PathBuf, String)], value: Json, since: SystemTime) -> Res<()> {
        let mut list = vec![];
        for (p, h) in reads {
            if state(p) != *h { return Ok(()); }
            if std::fs::metadata(p).is_ok_and(|m| m.is_file() && m.modified().is_ok_and(|t| t >= since)) { return Ok(()); }
            list.push((self.short(p), Json::from(h.as_str())));
        }
        list.sort_by(|a, b| a.0.cmp(&b.0));
        let new = Json::obj([("reads", Json::Obj(list)), ("value", value)]);
        let at = self.file(&format!("{key}.json"));
        let old = std::fs::read_to_string(&at).ok().and_then(|t| Json::parse(&t).ok()).unwrap_or(Json::Null);
        let mut all = vec![new];
        all.extend(old.arr().iter().filter(|o| o.get("reads") != all[0].get("reads")).take(VERSIONS - 1).cloned().collect::<Vec<_>>());
        self.write(&[(at, Json::Arr(all).dump().as_bytes())])
    }
    /// Stores bytes under their own hash.
    pub fn keep(&self, bytes: &[u8]) -> Res<String> {
        let h = hash::hash(bytes);
        let at = self.file(&h);
        if std::fs::metadata(&at).map_or(true, |m| m.len() != bytes.len() as u64) { self.write(&[(at, bytes)])?; }
        Ok(h)
    }
    /// Bytes stored by `keep`; None when they are gone or damaged.
    pub fn bytes(&self, h: &str) -> Option<Vec<u8>> {
        let b = std::fs::read(self.file(h)).ok()?;
        // a damaged blob goes, so that the next build writes it again
        if hash::hash(&b) != h { std::fs::remove_file(self.file(h)).ok(); return None; }
        Some(b)
    }
    /// One process at a time: for the record of outputs and the files it names.
    pub fn lock(&self) -> Res<std::fs::File> {
        std::fs::create_dir_all(&self.dir).map_err(|e| Error(format!("cannot create {}: {e}", self.dir.display())))?;
        let f = std::fs::File::create(self.dir.join("lock"))?;
        f.lock().map_err(|e| Error(format!("cannot lock {}: {e}", self.dir.display())))?;
        Ok(f)
    }

    /// Writes files so that each appears whole: first all under temporary names in `.kiln/tmp`, then renamed in one go.
    pub fn write(&self, files: &[(PathBuf, &[u8])]) -> Res<()> {
        static N: AtomicUsize = AtomicUsize::new(0);
        let tmp = self.dir.join("tmp");
        if !tmp.is_dir() {
            std::fs::create_dir_all(&tmp).map_err(|e| Error(format!("cannot create {}: {e}", tmp.display())))?;
            std::fs::write(self.dir.join(".gitignore"), "*\n").ok();
        }
        let mut made = Temps(vec![]);
        for (to, bytes) in files {
            if let Some(d) = to.parent() { std::fs::create_dir_all(d).map_err(|e| Error(format!("cannot create the folder {}: {e}", d.display())))?; }
            let t = tmp.join(format!("{}-{}", std::process::id(), N.fetch_add(1, Relaxed)));
            made.0.push(t.clone());
            std::fs::write(&t, bytes).map_err(|e| Error(format!("cannot write {}: {e}", t.display())))?;
        }
        for ((to, bytes), t) in files.iter().zip(&made.0) { swap(t, to, bytes)?; }
        Ok(())
    }
    /// Puts one asset's files in `out`, leaving those that are already right alone.
    pub fn place(&self, out: &Path, files: &[(String, Vec<u8>)]) -> Res<()> {
        let mut new: Vec<(PathBuf, &[u8])> = vec![];
        for (name, bytes) in files {
            let to = inside(out, name)?;
            if !same(&to, bytes) { new.push((to, bytes)); }
        }
        if new.is_empty() { Ok(()) } else { self.write(&new) }
    }
    /// Drops what a killed run left behind and, when the cache is over its size, its oldest files.
    pub fn sweep(&self) {
        let list = |d: &str| std::fs::read_dir(self.dir.join(d)).into_iter().flatten().flatten().filter_map(|e| { let m = e.metadata().ok()?; Some((m.modified().ok()?, m.len(), e.path())) }).collect::<Vec<_>>();
        for (t, _, p) in list("tmp") { if t.elapsed().is_ok_and(|a| a > Duration::from_secs(3600)) { std::fs::remove_file(p).ok(); } }
        let mut all = list("cache");
        let mut size: u64 = all.iter().map(|f| f.1).sum();
        if size <= FULL { return; }
        all.sort();
        for (_, n, p) in all { if size <= FULL / 4 * 3 { break; } if std::fs::remove_file(p).is_ok() { size -= n; } }
    }
}
/// removes what was not renamed
struct Temps(Vec<PathBuf>);
impl Drop for Temps { fn drop(&mut self) { for t in &self.0 { std::fs::remove_file(t).ok(); } } }

/// `out/name`, never above `out`.
pub fn inside(out: &Path, name: &str) -> Res<PathBuf> {
    if name.is_empty() || !Path::new(name).components().all(|c| matches!(c, Component::Normal(_))) || name.contains(':') { bail!("file name {name:?} must stay inside the output folder; check the asset's name and \"names\" in kiln.json"); }
    Ok(out.join(name))
}
fn same(p: &Path, b: &[u8]) -> bool { std::fs::metadata(p).is_ok_and(|m| m.len() == b.len() as u64) && std::fs::read(p).is_ok_and(|o| o == b) }

/// The rename. A reader without share rights (a game engine, a virus scanner) blocks it for a moment on Windows; another drive needs its own copy.
fn swap(t: &Path, to: &Path, bytes: &[u8]) -> Res<()> {
    let mut wait = 5;
    loop {
        let e = match std::fs::rename(t, to) { Ok(()) => return Ok(()), Err(e) => e };
        if e.kind() == std::io::ErrorKind::CrossesDevices {
            let near = to.with_file_name(format!(".{}.{}.tmp", to.file_name().unwrap_or_default().to_string_lossy(), std::process::id()));
            let gone = Temps(vec![near.clone()]);
            std::fs::write(&near, bytes).and_then(|_| std::fs::rename(&near, to)).map_err(|e| Error(format!("cannot write {}: {e}", to.display())))?;
            drop(gone);
            return Ok(());
        }
        if wait > 320 || to.is_dir() { bail!("cannot replace {}: {e} (is it open in another program?)", to.display()); }
        std::thread::sleep(Duration::from_millis(wait));
        wait *= 2;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn remembers_versions_and_notices_changes() {
        let root = std::env::temp_dir().join(format!("kiln-store-{}", std::process::id()));
        std::fs::remove_dir_all(&root).ok();
        std::fs::create_dir_all(&root).unwrap();
        let f = root.join("a.txt");
        let none = root.join("none");
        let reads = || [f.clone(), none.clone()].map(|p| { let h = state(&p); (p, h) });
        let later = || SystemTime::now() + Duration::from_secs(9);
        std::fs::write(&f, "1").unwrap();
        Store::new(&root).put("k", &reads(), 1.into(), later()).unwrap();
        assert_eq!(Store::new(&root).get("k"), Some(1.into()));
        std::fs::write(&f, "2").unwrap();
        assert_eq!(Store::new(&root).get("k"), None);
        Store::new(&root).put("k", &reads(), 2.into(), SystemTime::UNIX_EPOCH).unwrap();
        assert_eq!(Store::new(&root).get("k"), None, "changed while the work ran");
        // the file was looked at, then edited before the work began: the new content is what the work saw
        let s = Store::new(&root);
        s.get("k");
        std::fs::write(&f, "3").unwrap();
        s.put("k", &reads(), 3.into(), later()).unwrap();
        std::fs::write(&f, "2").unwrap();
        assert_ne!(Store::new(&root).get("k"), Some(3.into()), "stored under what was seen before the work");
        Store::new(&root).put("k", &reads(), 2.into(), later()).unwrap();
        std::fs::write(&f, "1").unwrap();
        assert_eq!(Store::new(&root).get("k"), Some(1.into()), "going back is a hit");
        // replaced between the read and the end of the work, whatever its time says
        let old = reads();
        std::fs::write(&f, "4").unwrap();
        Store::new(&root).put("j", &old, 4.into(), later()).unwrap();
        assert_eq!(Store::new(&root).get("j"), None);
        std::fs::write(&f, "1").unwrap();
        std::fs::write(&none, "").unwrap();
        assert_eq!(Store::new(&root).get("k"), None, "a missing file appeared");

        let s = Store::new(&root);
        let h = s.keep(b"xyz").unwrap();
        assert_eq!(s.bytes(&h).unwrap(), b"xyz");
        std::fs::write(s.file(&h), "xxx").unwrap();
        assert!(s.bytes(&h).is_none() && s.keep(b"xyz").unwrap() == h && s.bytes(&h).is_some(), "a damaged blob is written again");
        std::fs::write(s.file(&h), "xyy").unwrap();
        assert_eq!(s.bytes(&h), None);
        for bad in ["../x", "/x", "C:/x", "a/../b", "", "x:y"] { assert!(s.place(&root, &[(bad.into(), vec![])]).is_err(), "{bad}"); }
        s.place(&root, &[("sub/x.glb".into(), vec![1])]).unwrap();
        assert_eq!(std::fs::read(root.join("sub/x.glb")).unwrap(), [1]);
        assert_eq!(std::fs::read_dir(root.join(".kiln/tmp")).unwrap().count(), 0);
        std::fs::remove_dir_all(&root).ok();
    }
}
