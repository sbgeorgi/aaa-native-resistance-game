//! `kiln.json`: what a project wants, over neutral defaults. Order: call argument > class > project > default.
use base::{bail, Error, Json, Res};
use std::path::{Path, PathBuf};

/// Everything a class can set. `bake`, `export` and `names` may also stand at the top of kiln.json, for all classes.
const CLASS: &str = r#"{
  "tris": 5000, "node_tris": 0, "lod": [0.25], "lod_size": 0.5, "size": 1024, "maps": { "base": null, "normal": 1024, "orm": 512, "emissive": null },
  "cap_kb": 0, "lod_cap_kb": 0, "quality": [86, 78, 70, 60], "lod_quality": null, "on_cap": "fail",
  "cull": true, "ground": null, "weld": 0.0001, "shade_deg": 38, "collision": 0,
  "unwrap": { "angle_deg": 66, "max_stretch": 1.25, "fill": 0.7, "rotate": true, "view": null },
  "vertex_ao": { "rays": 0, "radius": 1, "dark": [0, 0, 0], "lo": 0, "hi": 1 },
  "clip": { "deg": 0.02, "dist": 0.0001 },
  "need": { "nodes": [], "clips": [], "joints": 0 },
  "bake": { "samples": 8, "ao_rays": 32, "ao_radius": 0.25, "ao_falloff": 1, "mat_ao_rays": 16, "cage": 0.012, "depth": 0.05, "margin_px": 4, "sharpen": 0, "smooth_deg": 40 },
  "export": { "up": "y", "forward": "+z", "scale": 1, "meshopt": false, "webp": false, "quantize": "none", "declare_quantize": true, "png": true, "effort": 4,
              "attrs": true, "extras": true, "tangents": false, "colors": false, "merge_masks": true, "skin_per_mesh": false },
  "names": { "file": "{id}.glb", "lod": "{id}-lod{n}.glb", "map": "{id}-{map}.{ext}", "collision": "{node}-col", "rig": "{id}-rig" }
}"#;
/// The rest of the file. `project` is free space for a project's own data; `looks` and `sheet` belong to the viewer.
const PROJECT: &str = r##"{ "root": ".", "out": "build", "report": "build/reports", "import": ["lib"], "classes": {}, "looks": { "studio": {} },
  "sheet": { "look": ["studio"], "cells": "auto", "scale_ref": null }, "limits": { "mem_mb": 0, "threads": 0 }, "project": {} }"##;
/// objects whose keys are the project's own business
const FREE: [&str; 3] = ["looks", "sheet", "project"];
const SHARED: [&str; 3] = ["bake", "export", "names"];

/// A project's settings.
#[derive(Clone, Debug, PartialEq)]
pub struct Profile {
    /// the project folder: where kiln.json lies, then its "root"
    pub root: PathBuf,
    /// the whole file merged over the defaults, for scripts and the viewer
    pub json: Json,
}

fn parse(s: &str) -> Json { Json::parse(s).expect("built-in defaults") }

/// edit distance, for "did you mean"
fn far(a: &str, b: &str) -> usize {
    let mut row: Vec<usize> = (0..=b.len()).collect();
    for (i, x) in a.bytes().enumerate() {
        let mut diag = std::mem::replace(&mut row[0], i + 1);
        for (j, y) in b.bytes().enumerate() { let up = row[j + 1]; row[j + 1] = (diag + (x != y) as usize).min(up + 1).min(row[j] + 1); diag = up; }
    }
    row[b.len()]
}
/// The nearest of `known`; half of a word wrong is another word.
fn near<'a>(key: &str, known: impl Iterator<Item = &'a str>) -> Option<&'a str> { known.map(|k| (far(&key.to_lowercase(), &k.to_lowercase()), k)).min_by_key(|k| k.0).filter(|k| k.0 * 2 <= key.len() + 1).map(|k| k.1) }
/// "x is not known; did you mean y? Known: ..."
pub(crate) fn unknown(what: &str, key: &str, known: &[&str]) -> Error {
    let near = near(key, known.iter().copied());
    Error(format!("{what} {key:?} is not known; {}known: {}", near.map_or(String::new(), |k| format!("did you mean {k:?}? ")), known.join(", ")))
}

fn kind(j: &Json) -> &'static str { match j { Json::Null => "null", Json::Bool(_) => "true or false", Json::Num(_) => "a number", Json::Str(_) => "a string", Json::Arr(_) => "a list", Json::Obj(_) => "an object" } }

/// Lays `over` on `base`. Keys must exist in `base`; with `flat`, a key of a group may also stand outside it ("cage" for "bake.cage").
fn overlay(base: &mut Json, over: &Json, path: &str, flat: bool) -> Res<()> {
    let Json::Obj(list) = over else { bail!("{} must be an object, not {}", if path.is_empty() { "the settings" } else { path }, kind(over)) };
    for (k, v) in list {
        let at = if path.is_empty() { k.clone() } else { format!("{path}.{k}") };
        let Json::Obj(o) = &mut *base else { unreachable!("defaults hold objects") };
        if let Some((_, slot)) = o.iter_mut().find(|(n, _)| n == k) {
            if FREE.contains(&at.as_str()) { for (k, v) in v.items() { slot.set(k, v.clone()); } }
            else if let Json::Obj(_) = slot { overlay(slot, v, &at, false)?; }
            else { *slot = v.clone(); }
            continue;
        }
        if flat { if let Some((_, group)) = o.iter_mut().find(|(_, g)| g.get(k).is_some()) { group.set(k, v.clone()); continue; } }
        // no edit distance finds this one
        if k.to_ascii_lowercase().contains("unit") { bail!("setting {at:?} is not known; units are set by \"scale\" under \"export\": the units of the engine to a metre (100 = centimetres)"); }
        if k.starts_with("tri") { bail!("setting {at:?} is not known; did you mean \"tris\"?"); }
        if k == "px" { bail!("setting {at:?} is not known; the pixels of each image are set by maps={{'base': 256, 'normal': 256, 'orm': 128}}, 0 = none"); }
        let known: Vec<&str> = o.iter().map(|e| e.0.as_str()).collect();
        let what = if path.is_empty() { "setting".into() } else { format!("setting {path}") };
        // a key of a group is a fair guess, but the list names the groups only
        if flat { if let Some(k2) = near(k, o.iter().flat_map(|(_, g)| g.items().iter().map(|e| e.0.as_str())).chain(known.iter().copied())) { bail!("{what} {k:?} is not known; did you mean {k2:?}?"); } }
        return Err(unknown(&what, k, &known));
    }
    Ok(())
}

/// `// comments` out, strings untouched
fn plain(s: &str) -> String {
    let (mut out, mut text, mut skip, mut it) = (String::with_capacity(s.len()), false, false, s.chars().peekable());
    while let Some(c) = it.next() {
        if skip { if c == '\n' { skip = false; out.push(c); } continue; }
        if text && c == '\\' { out.push(c); out.extend(it.next()); continue; }
        if c == '"' { text = !text; }
        if !text && c == '/' && it.peek() == Some(&'/') { skip = true; continue; }
        out.push(c);
    }
    out
}

impl Profile {
    /// The nearest kiln.json from `dir` upwards; without one, the defaults with `dir` as root.
    pub fn load(dir: impl AsRef<Path>) -> Res<Profile> {
        let dir = dir.as_ref();
        let full = std::path::absolute(dir)?;
        let Some(home) = full.ancestors().find(|d| d.join("kiln.json").is_file()) else { return Profile::from_json(&Json::Obj(vec![]), &full) };
        let file = home.join("kiln.json");
        let named = |e: Error| Error(format!("{}: {e}", file.display()));
        let text = std::fs::read_to_string(&file).map_err(|e| named(e.into()))?;
        Profile::from_json(&Json::parse(&plain(text.trim_start_matches('\u{feff}'))).map_err(named)?, home).map_err(named)
    }

    /// The same from parsed settings; `dir` is the folder "root" is relative to.
    pub fn from_json(over: &Json, dir: &Path) -> Res<Profile> {
        let (mut json, class) = (parse(PROJECT), parse(CLASS));
        for k in SHARED { json.set(k, class.get(k).unwrap().clone()); }
        let Json::Obj(list) = over else { bail!("the settings must be an object, not {}", kind(over)) };
        let (classes, rest): (Vec<_>, Vec<_>) = list.iter().cloned().partition(|e| e.0 == "classes");
        overlay(&mut json, &Json::Obj(rest), "", false)?;
        let mut all = Json::Obj(vec![]);
        for (_, c) in &classes {
            let Json::Obj(c) = c else { bail!("classes must be an object of name: settings, not {}", kind(c)) };
            for (name, c) in c { all.set(name, c.clone()); }
        }
        if all.items().is_empty() { all.set("prop", Json::Obj(vec![])); }
        json.set("classes", all);
        for (k, s) in [("root", true), ("out", true), ("report", true), ("import", false)] {
            let ok = if s { json.get(k).unwrap().str().is_some() } else { matches!(json.get(k), Some(Json::Arr(a)) if a.iter().all(|x| x.str().is_some())) };
            if !ok { bail!("{k} must be {}, not {}", if s { "a string" } else { "a list of strings" }, kind(json.get(k).unwrap())); }
        }
        for (k, v) in json.get("limits").unwrap().items() { if v.num().is_none_or(|n| n < 0.0) { bail!("limits.{k} must be a number of 0 or more"); } }
        let p = Profile { root: dir.join(json.get("root").and_then(Json::str).unwrap()), json };
        for (name, _) in p.json.get("classes").unwrap().items() { p.class(name)?; }
        Ok(p)
    }

    /// The settings of a class; an unknown name is an error that lists the classes there are.
    pub fn class(&self, name: &str) -> Res<Class> {
        let all = self.json.get("classes").unwrap();
        // the class of whoever names none is always there, but a project with its own classes hears of it
        let (own, stray) = match all.get(name) {
            Some(own) => (own.clone(), vec![]),
            None if name == "prop" => (Json::Obj(vec![]), all.items().iter().map(|e| e.0.clone()).collect()),
            None => return Err(unknown("class", name, &all.items().iter().map(|e| e.0.as_str()).collect::<Vec<_>>())),
        };
        let mut raw = parse(CLASS);
        for k in SHARED { raw.set(k, self.json.get(k).unwrap().clone()); }
        overlay(&mut raw, &own, "", true).and_then(|_| Class::read(name, raw)).map(|c| Class { stray, ..c }).map_err(|e| Error(format!("class {name}: {e}")))
    }
}

/// What to do when a file is over its byte cap at the lowest quality.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum OnCap { Fail, Warn }

/// How far vertices are stored as integers.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Quantize { None, /** all but positions */ Attrs, All }

/// Baking settings, metres unless named otherwise; see `bake::Job`.
#[derive(Clone, Debug, PartialEq)]
pub struct Bake {
    pub samples: u32, pub ao_rays: u32, pub ao_radius: f32, pub ao_falloff: f32, pub mat_ao_rays: u32, pub cage: f32, pub depth: f32, pub margin_px: u32,
    pub sharpen: f32,
    /// a high mesh without normals is shaded smooth except at edges sharper than this; 0 = faceted
    pub smooth_deg: f32,
}
/// File format settings.
#[derive(Clone, Debug, PartialEq)]
pub struct Export {
    /// "+y" and the like
    pub up: String, pub forward: String, pub scale: f32,
    pub meshopt: bool, pub webp: bool, pub quantize: Quantize, pub declare_quantize: bool,
    /// false and no webp = jpeg
    pub png: bool,
    /// WebP effort 0..6
    pub effort: u8,
    pub attrs: bool, pub extras: bool, pub tangents: bool,
    /// keep the vertex colours of textured parts too; they multiply the texture
    pub colors: bool,
    /// a node with cut out and opaque parts on one atlas gets one cut out material: some loaders draw a whole node with its first one
    pub merge_masks: bool,
    /// each skinned mesh gets a skin of its own (named like the rig node, over the same bones) instead of all sharing one
    pub skin_per_mesh: bool,
}
/// File and node names; `{id}`, `{n}` (LOD number), `{class}`, `{map}`, `{ext}`, `{node}` are filled in.
#[derive(Clone, Debug, PartialEq)]
pub struct Names { pub file: String, pub lod: String, pub map: String, pub collision: String, pub rig: String }
/// Unwrapping and packing; see `uv::Unwrap` and `uv::Pack`.
#[derive(Clone, Debug, PartialEq)]
pub struct Unwrap { pub angle_deg: f32, pub max_stretch: f32, pub fill: f32, pub rotate: bool, /** direction towards the viewer; seams hide from it */ pub view: Option<[f32; 3]> }
/// Occlusion between whole nodes and placed modules, multiplied into the vertex colours: openness lo..hi goes from `dark` to white.
#[derive(Clone, Debug, PartialEq)]
pub struct VertexAo { pub rays: u32, pub radius: f32, pub dark: [f32; 3], pub lo: f32, pub hi: f32 }
/// What a finished asset must have.
#[derive(Clone, Debug, PartialEq)]
pub struct Need { pub nodes: Vec<String>, /** exactly these clips, when not empty */ pub clips: Vec<String>, /** most joints, 0 = any */ pub joints: usize }

/// The settings of one build. Change them with [`Class::merge`].
#[derive(Clone, Debug, PartialEq)]
pub struct Class {
    pub name: String,
    /// for the built-in class of a project that defines others: their names
    pub stray: Vec<String>,
    /// triangle budget of the whole asset
    pub tris: usize,
    /// most triangles of one node, 0 = no limit
    pub node_tris: usize,
    /// one entry per LOD file: up to 1 a share of the full mesh, above 1 a triangle count
    pub lod: Vec<f32>,
    /// map side of a LOD relative to the level above it; the last entry repeats
    pub lod_size: Vec<f32>,
    /// base, normal, orm, emissive side in pixels; 0 = not baked
    pub maps: [u32; 4],
    /// most kB (1000 bytes) of the full file, 0 = no cap
    pub cap_kb: f32,
    /// the same for the LODs; the last entry repeats
    pub lod_cap_kb: Vec<f32>,
    /// image qualities tried in turn until the cap fits
    pub quality: Vec<f32>,
    /// the same for LODs; null in the settings = `quality`
    pub lod_quality: Vec<f32>,
    pub on_cap: OnCap,
    /// drop low faces nothing can see
    pub cull: bool,
    /// height of a ground plane: it shades, and faces lying on it are culled
    pub ground: Option<f32>,
    /// low vertices closer than this are one, metres
    pub weld: f32,
    /// low edges sharper than this are hard where they are uv seams too
    pub shade_deg: f32,
    /// most corners of a convex hull node per part, 0 = none
    pub collision: usize,
    pub unwrap: Unwrap,
    pub vertex_ao: VertexAo,
    /// keys that interpolation reproduces within (radians, metres) are dropped
    pub clip: (f32, f32),
    pub need: Need,
    pub bake: Bake,
    pub export: Export,
    pub names: Names,
    raw: Json,
}

/// typed reads that name the setting
struct Get<'a>(&'a Json);
impl Get<'_> {
    fn at(&self, path: &str) -> &Json { path.split('.').fold(self.0, |j, k| j.get(k).unwrap_or_else(|| panic!("no default for {path}"))) }
    fn wrong<T>(&self, path: &str, want: &str) -> Res<T> { bail!("{path} must be {want}, not {}", self.at(path).dump()) }
    fn num(&self, path: &str, lo: f64, hi: f64) -> Res<f32> { self.at(path).num().filter(|n| *n >= lo && *n <= hi).map_or_else(|| self.wrong(path, &format!("a number from {lo} to {hi}")), |n| Ok(n as f32)) }
    fn int(&self, path: &str, lo: usize, hi: usize) -> Res<usize> { self.at(path).idx().filter(|n| (lo..=hi).contains(n)).map_or_else(|| self.wrong(path, &format!("a whole number from {lo} to {hi}")), Ok) }
    fn bool(&self, path: &str) -> Res<bool> { self.at(path).bool().map_or_else(|| self.wrong(path, "true or false"), Ok) }
    fn str(&self, path: &str) -> Res<String> { self.at(path).str().map_or_else(|| self.wrong(path, "a string"), |s| Ok(s.into())) }
    fn strs(&self, path: &str) -> Res<Vec<String>> {
        let j = self.at(path);
        if !matches!(j, Json::Arr(a) if a.iter().all(|x| x.str().is_some())) { return self.wrong(path, "a list of strings"); }
        Ok(j.arr().iter().map(|x| x.str().unwrap().into()).collect())
    }
    /// a list of numbers; one number is a list of one
    fn nums(&self, path: &str, lo: f64, hi: f64) -> Res<Vec<f32>> {
        let j = self.at(path);
        let list = if let Json::Arr(a) = j { a.as_slice() } else { std::slice::from_ref(j) };
        list.iter().map(|x| x.num().filter(|n| *n >= lo && *n <= hi).map(|n| n as f32)).collect::<Option<Vec<f32>>>().map_or_else(|| self.wrong(path, &format!("numbers from {lo} to {hi}")), Ok)
    }
    fn three(&self, path: &str) -> Res<[f32; 3]> { let v = self.nums(path, -1e6, 1e6)?; <[f32; 3]>::try_from(v).or_else(|_| self.wrong(path, "three numbers")) }
}

impl Class {
    fn read(name: &str, raw: Json) -> Res<Class> {
        let g = Get(&raw);
        let big = 1e9;
        let size = g.int("size", 16, 8192)? as u32;
        let mut maps = [0; 4];
        for (k, m) in maps.iter_mut().enumerate() {
            let path = ["maps.base", "maps.normal", "maps.orm", "maps.emissive"][k];
            *m = match g.at(path) {
                Json::Null => if k == 3 { size / 2 } else { size },
                Json::Bool(false) => 0,
                _ => { let v = g.int(path, 0, 8192)? as u32; if v > 0 && v < 16 { return g.wrong(path, "0 (off) or 16 to 8192"); } v.min(size) }
            };
        }
        let axis = |path: &str| -> Res<String> {
            let s = g.str(path)?.to_lowercase();
            let s = if s.len() == 1 { format!("+{s}") } else { s };
            if !["+x", "-x", "+y", "-y", "+z", "-z"].contains(&s.as_str()) { return g.wrong(path, "an axis such as \"+y\" or \"-z\""); }
            Ok(s)
        };
        let c = Class {
            name: name.into(), stray: vec![],
            tris: g.int("tris", 1, 20_000_000)?, node_tris: g.int("node_tris", 0, 20_000_000)?,
            lod: g.nums("lod", 1e-6, 2e7)?, lod_size: g.nums("lod_size", 0.01, 1.0)?, maps,
            cap_kb: g.num("cap_kb", 0.0, big)?, lod_cap_kb: g.nums("lod_cap_kb", 0.0, big)?, quality: g.nums("quality", 0.0, 100.0)?,
            lod_quality: g.nums(if *g.at("lod_quality") == Json::Null { "quality" } else { "lod_quality" }, 0.0, 100.0)?,
            on_cap: match g.at("on_cap").str() { Some("fail") => OnCap::Fail, Some("warn") => OnCap::Warn, _ => return g.wrong("on_cap", "\"fail\" or \"warn\"") },
            cull: g.bool("cull")?,
            ground: if *g.at("ground") == Json::Null { None } else { Some(g.num("ground", -1e6, 1e6)?) },
            weld: g.num("weld", 0.0, 1.0)?, shade_deg: g.num("shade_deg", 0.0, 180.0)?,
            collision: match g.int("collision", 0, 4096)? { 1..=3 => return g.wrong("collision", "0 (none) or at least 4 corners"), n => n },
            unwrap: Unwrap {
                angle_deg: g.num("unwrap.angle_deg", 1.0, 180.0)?, max_stretch: g.num("unwrap.max_stretch", 1.0, 100.0)?, fill: g.num("unwrap.fill", 0.0, 1.0)?, rotate: g.bool("unwrap.rotate")?,
                view: if *g.at("unwrap.view") == Json::Null { None } else { Some(g.three("unwrap.view")?) },
            },
            vertex_ao: VertexAo { rays: g.int("vertex_ao.rays", 0, 65536)? as u32, radius: g.num("vertex_ao.radius", 1e-6, 1e6)?, dark: g.three("vertex_ao.dark")?, lo: g.num("vertex_ao.lo", 0.0, 1.0)?, hi: g.num("vertex_ao.hi", 0.0, 1.0)? },
            clip: (g.num("clip.deg", 0.0, 180.0)?.to_radians(), g.num("clip.dist", 0.0, big)?),
            need: Need { nodes: g.strs("need.nodes")?, clips: g.strs("need.clips")?, joints: g.int("need.joints", 0, 65535)? },
            bake: Bake {
                samples: g.int("bake.samples", 1, 256)? as u32, ao_rays: g.int("bake.ao_rays", 0, 4096)? as u32, ao_radius: g.num("bake.ao_radius", 1e-6, 1e6)?, ao_falloff: g.num("bake.ao_falloff", 0.0, 100.0)?,
                mat_ao_rays: g.int("bake.mat_ao_rays", 1, 4096)? as u32, cage: g.num("bake.cage", 0.0, 1e6)?, depth: g.num("bake.depth", 0.0, 1e6)?, margin_px: g.int("bake.margin_px", 0, 256)? as u32,
                sharpen: g.num("bake.sharpen", 0.0, 10.0)?, smooth_deg: g.num("bake.smooth_deg", 0.0, 180.0)?,
            },
            export: Export {
                up: axis("export.up")?, forward: axis("export.forward")?, scale: g.num("export.scale", 1e-6, 1e6)?, meshopt: g.bool("export.meshopt")?, webp: g.bool("export.webp")?,
                quantize: match g.at("export.quantize").str() { Some("none") => Quantize::None, Some("attrs") => Quantize::Attrs, Some("all") => Quantize::All, _ => return g.wrong("export.quantize", "\"none\", \"attrs\" (all but positions) or \"all\"") },
                declare_quantize: g.bool("export.declare_quantize")?, png: g.bool("export.png")?, effort: g.int("export.effort", 0, 6)? as u8,
                attrs: g.bool("export.attrs")?, extras: g.bool("export.extras")?, tangents: g.bool("export.tangents")?, colors: g.bool("export.colors")?, merge_masks: g.bool("export.merge_masks")?, skin_per_mesh: g.bool("export.skin_per_mesh")?,
            },
            names: Names { file: g.str("names.file")?, lod: g.str("names.lod")?, map: g.str("names.map")?, collision: g.str("names.collision")?, rig: g.str("names.rig")? },
            raw: Json::Null,
        };
        for (path, empty) in [("lod_size", c.lod_size.is_empty()), ("lod_cap_kb", c.lod_cap_kb.is_empty()), ("quality", c.quality.is_empty()), ("lod_quality", c.lod_quality.is_empty())] { if empty { return g.wrong(path, "at least one number"); } }
        if c.vertex_ao.lo >= c.vertex_ao.hi { bail!("vertex_ao.lo {} must be below vertex_ao.hi {}", c.vertex_ao.lo, c.vertex_ao.hi); }
        if c.bake.cage + c.bake.depth == 0.0 { bail!("bake.cage and bake.depth cannot both be 0"); }
        gltf::axes(&c.export.up, &c.export.forward, c.export.scale)?;
        Ok(Class { raw, ..c })
    }

    /// These settings with `over` on top: the class's own keys, groups as objects, or a group's key by itself ("cage" for "bake.cage").
    pub fn merge(&self, over: &Json) -> Res<Class> {
        let mut raw = self.raw.clone();
        overlay(&mut raw, over, "", true)?;
        Ok(Class { stray: self.stray.clone(), ..Class::read(&self.name, raw)? })
    }

    /// All settings as they stand, for reports and cache keys.
    pub fn json(&self) -> &Json { &self.raw }
}
/// The neutral class: what "prop" is without a kiln.json.
impl Default for Class { fn default() -> Class { Class::read("prop", parse(CLASS)).expect("built-in defaults") } }

#[cfg(test)]
mod tests {
    use super::*;
    fn load(s: &str) -> Res<Profile> { Profile::from_json(&Json::parse(&plain(s)).unwrap(), Path::new("C:/game")) }
    fn err<T>(r: Res<T>) -> String { r.err().expect("must fail").0 }

    #[test]
    fn precedence_is_call_class_project_default() {
        let p = load(r#"{ "bake": { "cage": 0.02, "samples": 4 }, "classes": { "hero": { "tris": 9000, "cage": 0.03, "maps": { "orm": 0 } }, "prop": { "size": 512 } } } // end"#).unwrap();
        let hero = p.class("hero").unwrap();
        assert_eq!((hero.tris, hero.bake.cage, hero.bake.samples, hero.bake.depth, hero.maps), (9000, 0.03, 4, 0.05, [1024, 1024, 0, 512]));
        assert_eq!(p.class("prop").unwrap().maps, [512, 512, 512, 256]);
        let call = hero.merge(&Json::parse(r#"{"cage": 0.04, "bake": {"samples": 2}, "lod": []}"#).unwrap()).unwrap();
        assert_eq!((call.bake.cage, call.bake.samples, call.tris, call.lod.len()), (0.04, 2, 9000, 0));
        assert_eq!(Class::default(), load("{}").unwrap().class("prop").unwrap());
        assert_eq!(p.json.get("bake").unwrap().get("cage").unwrap().num(), Some(0.02));
    }
    #[test]
    fn mistakes_name_the_nearest_key() {
        for (s, want) in [
            (r#"{"clases": {}}"#, "\"classes\""), (r#"{"bake": {"cagee": 1}}"#, "\"cage\""), (r#"{"classes": {"hero": {"triss": 1}}}"#, "\"tris\""),
            (r#"{"classes": {"hero": {"tris": "many"}}}"#, "class hero: tris must be a whole number"), (r#"{"export": {"up": "w"}}"#, "export.up must be an axis"),
            (r#"{"classes": {"hero": {"export": {"up": "y", "forward": "-y"}}}}"#, "hero"), (r#"{"import": "lib"}"#, "import must be"),
            (r#"{"bake": 3}"#, "bake must be an object"), (r#"{"classes": 3}"#, "classes must be"), (r#"{"out": 3}"#, "out must be a string"),
        ] { let e = err(load(s)); assert!(e.contains(want), "{s}: {e}"); }
        let p = load(r#"{"classes": {"building": {}}}"#).unwrap();
        assert!(err(p.class("bilding")).contains("did you mean \"building\"?"));
        assert!(err(p.class("prop").unwrap().merge(&Json::parse(r#"{"sample": 3}"#).unwrap())).contains("\"samples\""));
    }
    #[test]
    fn files_are_found_upwards_and_may_hold_comments() {
        let dir = std::env::temp_dir().join(format!("kiln-profile-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("a/b")).unwrap();
        std::fs::write(dir.join("kiln.json"), "{ \"out\": \"http://x\", // note \"here\"\n \"project\": {\"palette\": [\"#112233\"]}, \"looks\": {\"dusk\": {\"sun\": 1}} }").unwrap();
        let p = Profile::load(dir.join("a/b")).unwrap();
        std::fs::write(dir.join("kiln.json"), "{ \"out\": ").unwrap();
        let broken = err(Profile::load(&dir));
        std::fs::remove_dir_all(&dir).unwrap();
        assert_eq!(p.json.get("out").unwrap().str(), Some("http://x"));
        assert!(p.json.get("looks").unwrap().get("dusk").is_some() && p.json.get("looks").unwrap().get("studio").is_some() && p.json.get("project").unwrap().get("palette").is_some());
        assert!(p.root.starts_with(&dir) && broken.contains("kiln.json"), "{broken}");
    }
}
