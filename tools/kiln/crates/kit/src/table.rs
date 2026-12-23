//! The one table of the script API. A function is registered by adding a line to the `API` list of the file that owns it:
//! `"bevel(mesh, width, segments=2)", "rounds sharp edges" => f |vm, [m, w, s]| { .. };`. The signature string is what the call is
//! checked against, what error texts quote and what [`docs`] prints, so they cannot disagree.
//! Functions written in the script language are the public `def`s of the files in [`PY`]; signature and docstring are read from the text.
use crate::{asset, field, image, mesh, query, rig, scene, sdf};
use script::{Args, Class, Module, Res, Value, Vm};

/// one thing scripts can reach
pub struct Entry {
    /// `name(arg, opt=1)`, or just a name for a constant
    pub sig: &'static str,
    /// one line for `kiln docs`
    pub help: &'static str,
    pub f: fn(&mut Vm, Args) -> Res<Value>,
}
impl Entry {
    /// the signature before its bracket
    pub fn name(&self) -> &'static str { self.sig.split('(').next().unwrap() }
}

/// Builds a list of entries. `f` binds the arguments by the signature; `raw` hands over the `Args` as they came.
macro_rules! api {
    ($($sig:literal, $help:literal => $k:ident |$vm:ident, $a:pat_param| $body:expr;)*) => { &[$($crate::table::Entry { sig: $sig, help: $help, f: $crate::table::api!(@$k $sig, $vm, $a, $body) }),*] };
    (@f $sig:literal, $vm:ident, $a:pat_param, $body:expr) => { |$vm: &mut script::Vm, args: script::Args| -> script::Res<script::Value> { $crate::alive($vm)?; let b = args.bind($sig)?; $crate::table::finite(&b, $sig)?; let $a = b; $body } };
    (@raw $sig:literal, $vm:ident, $a:pat_param, $body:expr) => { |$vm: &mut script::Vm, $a: script::Args| -> script::Res<script::Value> { $crate::alive($vm)?; $body } };
}
pub(crate) use api;

/// NaN and infinity never mean anything here and would surface as a broken mesh or a black map much later.
/// Lists and arrays are checked by what reads them, which can name the row.
pub(crate) fn finite(args: &[Value], sig: &str) -> Res<()> {
    if let Some(i) = args.iter().position(|v| matches!(v, Value::Float(x) if !x.is_finite())) {
        let name = sig.split_once('(').and_then(|(_, p)| p.split(',').nth(i)).unwrap_or("argument");
        crate::raise!("ValueError", "{} must be finite", name.split('=').next().unwrap_or(name).trim_matches([' ', '*', ')']));
    }
    Ok(())
}

/// title for the docs, how to call it, entries
type Group = (&'static str, &'static str, &'static [Entry]);
/// Everything written in Rust. The prefix `k.` marks functions of the module, any other one methods of an object.
fn groups() -> [Group; 10] {
    [("assets", "k.", asset::API), ("fields", "k.", field::API), ("field methods", "field.", field::METHODS), ("meshes (also as methods of a mesh)", "k.", mesh::API), ("queries", "k.", query::API),
        ("query methods", "q.", query::METHODS), ("solids", "k.", sdf::API), ("scenes", "k.", scene::API), ("rigs", "k.", rig::API), ("images", "k.", image::API)]
}
const SETTINGS: &[(&str, &str)] = &[
    ("tris", "triangle budget of the whole asset"),
    ("node_tris", "most triangles of one node, 0 = no limit"),
    ("lod", "one more file per entry: up to 1 a share of the full mesh, above 1 a triangle count; [] = none"),
    ("lod_size", "map side of a LOD relative to the level above it; a list gives each level"),
    ("size", "side of the atlas in pixels"),
    ("maps", "{base, normal, orm, emissive} side in pixels; null = size, 0 = not baked"),
    ("cap_kb", "most kB of the full file, 0 = no cap"),
    ("lod_cap_kb", "the same for the LODs; a list gives each level"),
    ("quality", "image qualities tried in turn until the cap fits"),
    ("lod_quality", "the same for LODs; null = quality"),
    ("on_cap", "'fail' or 'warn' when the lowest quality is still over the cap"),
    ("cull", "drop faces of the low mesh that nothing can see"),
    ("ground", "height of a ground plane that shades; faces lying on it are culled; null = none"),
    ("weld", "low vertices closer than this (metres) become one"),
    ("shade_deg", "low edges sharper than this are hard where they are uv seams too"),
    ("collision", "most corners of a convex hull node per part, 0 = none"),
    ("unwrap", "{angle_deg, max_stretch, fill, rotate, view} of the automatic uv"),
    ("vertex_ao", "{rays, radius, dark, lo, hi}: occlusion written to vertex colours; rays 0 = off; openness lo..hi fades from the dark colour; nodes shade each other only when fixed (k.Part(fixed=True))"),
    ("clip", "{deg, dist}: animation keys that interpolation gives back this closely are dropped"),
    ("need", "{nodes, clips, joints}: names the asset must have and the most joints; the build fails without them"),
    ("bake", "{samples, ao_rays, ao_radius, cage, depth, margin_px, sharpen, ...}: texture baking, metres"),
    ("export", "{up, forward, scale, meshopt, webp, quantize, png, attrs, extras, tangents, colors, merge_masks, skin_per_mesh, ...}: the file format; see docs/API.md. merge_masks=False: cut out and opaque parts of one node keep a material each instead of sharing a cut out one"),
];
/// Script libraries: name, text. Every public top-level `def` becomes `k.<name>`; a file is run when one of its functions is first called.
const PY: &[(&str, &str)] = &[("shapes", include_str!("py/shapes.py")), ("materials", include_str!("py/materials.py")), ("creatures", include_str!("py/creatures.py"))];

/// (signature, first docstring line) of the public functions of a library
fn defs(text: &'static str) -> Vec<(String, &'static str)> {
    let mut out = vec![];
    let mut at = 0;
    for line in text.split_inclusive('\n') {
        let rest = &text[at..];
        at += line.len();
        let Some(head) = rest.strip_prefix("def ").filter(|h| !h.starts_with('_')) else { continue };
        let end = head.find(":\n").or_else(|| head.find(":\r\n")).unwrap_or(line.trim_end().len() - 4);
        let doc = head[end..].trim_start_matches([':', '\r', '\n', ' ']).strip_prefix("\"\"\"").and_then(|d| d.lines().next()).unwrap_or("");
        out.push((head[..end].split_whitespace().collect::<Vec<_>>().join(" "), doc.trim_end_matches("\"\"\"").trim()));
    }
    out
}

/// Fills the module `kiln`.
pub(crate) fn install(vm: &mut Vm, np: &Module) -> Res<()> {
    let m = Module::new("kiln");
    // numpy's functions take fields too, so these are the very same objects
    for n in field::NUMPY { if let Some(f) = np.get(n) { m.set(n, f); } }
    for &(lib, text) in PY {
        for (sig, _) in defs(text) {
            let name = sig.split('(').next().unwrap().to_string();
            m.func(&name.clone(), move |vm, a| { let f = library(vm, lib, text)?.get(&name).expect("a def of the file"); vm.call(&f, a) });
        }
    }
    for (_, how, list) in groups() {
        for e in list.iter().filter(|_| how == "k.") {
            let v = if !e.sig.contains('(') { (e.f)(vm, Args::default())? } else if e.name().starts_with(char::is_uppercase) { Class::native(e.name(), e.f) } else { Value::native(e.name(), e.f) };
            m.set(e.name(), v);
        }
    }
    vm.add_module("kiln", m);
    Ok(())
}
fn library(vm: &mut Vm, name: &'static str, text: &str) -> Res<std::rc::Rc<Module>> {
    let s = crate::state(vm);
    if let Some(m) = s.libs.borrow().get(name) { return Ok(m.clone()); }
    let m = vm.run_source(&format!("kiln.{name}"), &format!("<kiln/{name}>"), text)?;
    s.libs.borrow_mut().insert(name, m.clone());
    Ok(m)
}

/// Calls `name` from a list whose functions take the object first; None if the list has no such function.
pub(crate) fn method(list: &'static [Entry], me: &Value, vm: &mut Vm, name: &str, mut args: Args) -> Option<Res<Value>> {
    let e = list.iter().find(|e| e.name() == name)?;
    args.pos.insert(0, me.clone());
    Some((e.f)(vm, args))
}
/// The same as a value: `f = m.bevel`.
pub(crate) fn bound(list: &'static [Entry], me: &Value, name: &str) -> Option<Value> {
    let e = list.iter().find(|e| e.name() == name)?;
    let me = me.clone();
    Some(Value::native(e.name(), move |vm, mut a| { a.pos.insert(0, me.clone()); (e.f)(vm, a) }))
}

/// Signatures and one-line help of the script API; with a filter, the entries that contain one of its words.
pub fn docs(filter: &str) -> String {
    let words: Vec<String> = filter.to_lowercase().split_whitespace().map(|w| w.trim_start_matches("k.").into()).collect();
    let mut out = String::new();
    let mut names: Vec<String> = vec![];
    let mut group = |title: &str, how: &str, list: Vec<(String, &str)>| {
        let whole = words.iter().any(|w| title.split(|c: char| !c.is_alphanumeric()).any(|t| t == w));
        let mut head = false;
        for (sig, help) in list {
            names.push(sig.split('(').next().unwrap().to_string());
            // one word, spelled two ways
            let us = |s: &str| s.replace("colour", "color");
            let text = us(&format!("{sig} {help}").to_lowercase());
            if !words.is_empty() && !whole && !words.iter().any(|w| text.contains(&us(w))) { continue; }
            if !head { out += &format!("# {title}\n"); head = true; }
            out += &format!("{how}{sig}  {help}\n");
        }
    };
    // a query method's signature starts with the object it is called on, which the call does not repeat
    for (title, how, list) in groups() { group(title, how, list.iter().map(|e| (if how == "q." { e.sig.replacen("(q, ", "(", 1) } else { e.sig.to_string() }, e.help)).collect()); }
    for (title, how, list) in [("scene methods", "s.", scene::METHODS), ("rig methods", "r.", rig::METHODS)] { group(title, how, list.iter().map(|m| (m.0.to_string(), m.1)).collect()); }
    for &(lib, text) in PY { group(lib, "k.", defs(text)); }
    group("settings of a class in kiln.json, also keywords of @k.asset", "", SETTINGS.iter().map(|s| (s.0.to_string(), s.1)).collect());
    group("numpy functions that also take fields", "", vec![(field::NUMPY.map(|n| format!("k.{n}")).join(" "), "(the same as np.*)")]);
    if out.is_empty() { out = format!("nothing matches {filter:?}{}\n", script::suggest(&words.join(" "), names.iter().map(|n| &n[..]), true)); }
    out
}
