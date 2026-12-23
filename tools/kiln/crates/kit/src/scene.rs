//! Existing GLB files as editable objects. The file's own `gltf::Scene` stays the truth and keeps its space (y up); only what a
//! script reads or assigns is turned to authoring space (z up, front -y), by exact swaps, so what nobody touches is written back as
//! it was read. Nodes are held by an id and materials by their number, which never changes; unused ones are dropped only on save.
use crate::asset::{from_json, to_json};
use crate::image::{array_of, decode, image_of, target};
use crate::mesh::{self, geo, placement};
use crate::table::{api, Entry};
use crate::{raise, rig, state};
use base::{v3, Attr, Dom, Json, Mesh, Quat, V3};
use script::{Args, Dict, Exc, Host, Res, Value, Vm};
use std::cell::RefCell;
use std::rc::Rc;

/// One loaded file and what its layout was.
pub(crate) struct Doc {
    pub s: gltf::Scene,
    /// one per node, so that a handle survives removals
    ids: Vec<u64>,
    next: u64,
    meshopt: bool,
    quantized: bool,
    /// something was removed or replaced: drop what nothing uses when writing
    loose: bool,
    /// what turned the file to y up, +z front when it was loaded; undone when writing
    turn: Option<base::M4>,
}
type Shared = Rc<RefCell<Doc>>;
/// The host object `Scene`.
pub(crate) struct Glb(pub Shared);
struct NodeRef(Shared, u64);
struct MatRef(Shared, usize);

/// signature and help of the methods, for the docs; a test holds them to what the calls bind
pub(crate) const METHODS: &[(&str, &str)] = &[
    ("node(name)", "the node of that name or number; s[name] is the same"),
    ("add(name, mesh=None, parent=None, at=None, rot=None, scale=None)", "a new node; a mesh of another k.load file brings its materials and images: s.add('gate', other['door'].mesh) puts finished files together"),
    ("remove(node)", "takes a node and what hangs below it out"),
    ("reparent(node, parent=None, keep=True)", "hangs a node under another; keep = it stays where it is"),
    ("join(nodes, into=None)", "the meshes of several nodes become one"),
    ("copy()", "an independent copy of the scene"),
    ("lod(ratio=0.5, tris=None)", "a new scene with decimated meshes"),
    ("image(name_or_number)", "pixels of an image of the file"),
    ("set_image(name_or_number, path_or_array)", "replaces an image"),
    ("add_material(name, **settings)", "a new material; settings as on s.materials"),
    ("remove_clip(name)", "drops an animation"),
    ("rename_clip(name, new_name)", "renames an animation"),
    ("rig(skin=0)", "the skin and its clips as a k.Rig"),
    ("set_rig(rig)", "writes the clips of a rig back into the scene"),
];

pub(crate) const API: &[Entry] = api! {
    "load(path)", "opens a glb to edit: s.nodes, s['name'], s.materials, s.images, s.clips, s.skins, s.extras, s.add, s.remove, s.reparent, s.join, s.lod, s.rig, s.set_rig; node.name/parent/at/rot/scale/mesh/extras; mesh coordinates are z up and in the units of the file: a GLB exported with export.scale=100 loads (and r.stride answers) in centimetres" =>
        f |vm, [p]| { let p = p.text("path")?.to_string(); load(vm, &p) };
    "save(scene, path, meshopt=None, quantize=None, webp=None, quality=90, cap_kb=0)", "writes the scene as glb into the output folder; None keeps what the file had (quantize='all' also packs positions to 16 bit, which may add a child node per mesh); cap_kb lowers webp quality until it fits, else raises; returns {path, bytes, tris}" =>
        f |vm, [s, p, meshopt, quantize, webp, quality, cap]| {
        let Some(g) = s.as_host::<Glb>() else { raise!("TypeError", "save takes a scene from k.load, not {}", s.type_name()) };
        let opt = |v: &Value, vm: &mut Vm| if v.is_none() { Ok::<_, Exc>(None) } else { vm.truth(v).map(Some) };
        let positions = quantize.as_str() == Some("all");
        let how = (opt(&meshopt, vm)?, opt(&quantize, vm)?, opt(&webp, vm)?, positions);
        let (quality, cap) = (crate::field::above0(&quality, "quality")?.min(100.0), crate::field::fin(&cap, "cap_kb")?);
        let p = p.text("path")?.to_string();
        let at = target(&state(vm), &p)?;
        let d = g.0.borrow();
        let (bytes, tris) = write(&d, how, quality, cap)?;
        std::fs::write(&at, &bytes).map_err(|e| Exc::new("OSError", format!("cannot write {}: {e}", at.display())))?;
        Ok(dict([("path", Value::str(&at.to_string_lossy())), ("bytes", Value::Int(bytes.len() as i64)), ("tris", Value::Int(tris as i64))])) };
};

pub(crate) fn dict<const N: usize>(l: [(&str, Value); N]) -> Value { let mut d = Dict::default(); for (k, v) in l { d.set_str(k, v); } Value::dict(d) }
pub(crate) fn nums(v: &[f32]) -> Value { Value::tuple(v.iter().map(|&x| Value::Float(x as f64)).collect()) }
fn method(name: &'static str, f: impl Fn(&mut Vm, Args) -> Res<Value> + 'static) -> Value { Value::native(name, f) }

fn load(vm: &mut Vm, path: &str) -> Res<Value> {
    let st = state(vm);
    let bytes = st.load(path)?;
    let mut s = gltf::read(&bytes).map_err(|e| Exc::new("ValueError", format!("{path}: {e}")))?;
    for n in &s.notes { st.warn(&format!("{path}: {n}")); }
    // the writer is told the layout the file came in
    let head = bytes.get(20..).and_then(|b| b.get(..u32::from_le_bytes(bytes[12..16].try_into().unwrap()) as usize)).unwrap_or(&bytes);
    let has = |w: &str| head.windows(w.len()).any(|x| x == w.as_bytes());
    let n = s.nodes.len() as u64;
    // the report of the asset that made the file knows its class
    let profile = &st.env.profile;
    let report = std::path::Path::new(path).file_stem().map(|f| profile.root.join(profile.json.get("report").and_then(|r| r.str()).unwrap_or("build/reports")).join(f).with_extension("json"));
    let class = report.and_then(|f| base::Json::parse(&std::fs::read_to_string(f).ok()?).ok()?.get("class")?.str().map(String::from));
    let turn = crate::to_usual_axes(profile, class.as_deref());
    if let Some(t) = &turn { s.transform(t, &[])?; }
    Ok(Value::host(Glb(Rc::new(RefCell::new(Doc { meshopt: has("EXT_meshopt_compression"), quantized: has("KHR_mesh_quantization"), ids: (0..n).collect(), next: n, s, loose: false, turn })))))
}

type How = (Option<bool>, Option<bool>, Option<bool>, bool);
fn write(d: &Doc, (meshopt, quantize, webp, positions): How, quality: f32, cap_kb: f32) -> Res<(Vec<u8>, usize)> {
    let mut s = d.s.clone();
    if d.loose { s.remove_unused()?; }
    if let Some(t) = &d.turn { s.transform(&t.transpose(), &[])?; }
    let tris = s.nodes.iter().filter_map(|n| n.mesh).flat_map(|m| &s.meshes[m].prims).map(|p| p.mesh.tri.len()).sum();
    let o = gltf::WriteOpts { meshopt: meshopt.unwrap_or(d.meshopt), quantize: quantize.unwrap_or(d.quantized), quantize_pos: positions, ..gltf::WriteOpts::plain() };
    let source = s.images.clone();
    // lower qualities only when a cap asks for them, and every try starts from the file's own pixels
    let ladder: &[f32] = if cap_kb > 0.0 { &[82.0, 74.0, 66.0, 55.0, 45.0] } else { &[] };
    let mut tried = None;
    for q in std::iter::once(quality).chain(ladder.iter().copied().filter(|&q| q < quality)) {
        for (to, from) in s.images.iter_mut().zip(&source) {
            let is_webp = from.bytes.starts_with(b"RIFF");
            let shrink = tried.is_some() && webp != Some(false);
            if !(shrink || webp == Some(true) && !is_webp) { continue; }
            let px = decode(&from.bytes, &from.name)?;
            let out = webp::encode(&px, &webp::Opts { quality: q, ..Default::default() })?;
            if out.len() < to.bytes.len() || webp == Some(true) { to.bytes = out; to.mime = "image/webp".into(); }
        }
        let bytes = gltf::write(&s, &o)?;
        if cap_kb <= 0.0 || bytes.len() as f32 <= cap_kb * 1000.0 { return Ok((bytes, tris)); }
        tried = Some((bytes.len(), q));
    }
    let (len, q) = tried.expect("at least one try");
    let images: usize = s.images.iter().map(|i| i.bytes.len()).sum();
    raise!("ValueError", "over budget: the file is {} kB at quality {q}, the cap is {cap_kb} kB: {} kB images, {} kB geometry and clips. Make images smaller (s.set_image(i, k.resize(s.image(i), 512, 512))), build s.lod(..), or raise cap_kb", len / 1000, images / 1000, (len - images.min(len)) / 1000)
}

// The two spaces differ by a quarter turn around x, so every conversion is a swap and a sign: exact both ways.
fn to_z(v: V3) -> V3 { v3(v.x, -v.z, v.y) }
fn to_y(v: V3) -> V3 { v3(v.x, v.z, -v.y) }
fn turn(m: &mut Mesh, f: fn(V3) -> V3) {
    for p in &mut m.pos { *p = f(*p); }
    for a in &mut m.attrs {
        let n = a.n;
        if n < 3 || !(a.name == "normal" || a.name == "tangent" || a.name.starts_with("morph")) { continue; }
        for c in a.data.chunks_exact_mut(n) { let r = f(v3(c[0], c[1], c[2])); (c[0], c[1], c[2]) = (r.x, r.y, r.z); }
    }
}

/// The primitives of a mesh as one, in authoring space, with "mat" per face = material number of the scene (one past the last = none).
fn joined(s: &gltf::Scene, mesh: usize) -> Mesh {
    let prims = &s.meshes[mesh].prims;
    let mut out = Mesh::default();
    let mut names: Vec<(String, usize)> = vec![];
    for a in prims.iter().flat_map(|p| &p.mesh.attrs) { if a.name != "mat" && !names.iter().any(|n| n.0 == a.name) { names.push((a.name.clone(), a.n)); } }
    let mut mat = vec![];
    for p in prims {
        let base = out.pos.len() as u32;
        out.pos.extend_from_slice(&p.mesh.pos);
        out.tri.extend(p.mesh.tri.iter().map(|t| t.map(|i| i + base)));
        mat.extend(std::iter::repeat_n(p.material.unwrap_or(s.materials.len()) as f32, p.mesh.tri.len()));
    }
    for (name, n) in names {
        let fill = if name == "color" { 1.0 } else { 0.0 };
        let mut data = Vec::with_capacity(out.pos.len() * n);
        for p in prims {
            match p.mesh.attr(&name).filter(|a| a.n == n) { Some(a) => data.extend_from_slice(&a.data), None => data.extend(std::iter::repeat_n(fill, p.mesh.pos.len() * n)) }
        }
        out.attrs.push(Attr { name, dom: Dom::Vert, n, data });
    }
    out.set("mat", Dom::Face, 1, mat);
    turn(&mut out, to_z);
    out
}

/// A script mesh as primitives of the file, one per material number; `first` is for a mesh without "mat".
fn prims(s: &gltf::Scene, m: &Mesh, first: Option<usize>) -> Res<Vec<gltf::Prim>> {
    if m.tri.is_empty() { raise!("ValueError", "the mesh has no triangles; to empty a node set node.mesh = None"); }
    let mut m = m.clone();
    if m.attr("normal").is_none() { let n = geo::normals(&m, 40.0, None)?; m.set("normal", Dom::Corner, 3, n); }
    let corner: Vec<String> = m.attrs.iter().filter(|a| a.dom == Dom::Corner).map(|a| a.name.clone()).collect();
    if !corner.is_empty() { m = geo::split_verts(&m, &corner.iter().map(|s| &s[..]).collect::<Vec<_>>())?; }
    turn(&mut m, to_y);
    let mats: Vec<Option<usize>> = match m.attr("mat") {
        Some(a) => {
            if let Some(x) = a.data.iter().find(|&&x| !(x >= 0.0 && x as usize <= s.materials.len())) { raise!("ValueError", "a face has material number {x}; the scene has {} materials (s.materials, or s.add_material)", s.materials.len()); }
            (0..s.materials.len()).map(Some).chain([None]).collect()
        }
        None => vec![first],
    };
    Ok(gltf::split_by_material(&m, &mats)?)
}

/// Reduces a primitive to `tris` triangles, keeping uv lines and borders.
fn reduce(p: &gltf::Prim, tris: usize) -> Res<gltf::Prim> {
    if tris >= p.mesh.tri.len() { return Ok(p.clone()); }
    let (lo, hi) = p.mesh.bounds();
    let w = geo::weld(&p.mesh, (hi - lo).len() * 1e-6)?;
    let keep = [("uv", 1.0), ("normal", 0.5)].iter().filter(|k| w.attr(k.0).is_some()).map(|k| (k.0.to_string(), k.1)).collect();
    // a foreign mesh can trip the reducer's own asserts; that must not take the session with it
    let how = geo::Decimate { tris: tris.max(1), keep_attrs: keep, even: true, ..Default::default() };
    let Ok(done) = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| geo::decimate(&w, &how))) else { raise!("RuntimeError", "the reducer crashed on a mesh of {} triangles; lod() cannot reduce this file", w.tri.len()) };
    let mut m = done?.0;
    let corner: Vec<String> = m.attrs.iter().filter(|a| a.dom == Dom::Corner).map(|a| a.name.clone()).collect();
    if !corner.is_empty() { m = geo::split_verts(&m, &corner.iter().map(|s| &s[..]).collect::<Vec<_>>())?; }
    Ok(gltf::Prim { mesh: m, material: p.material })
}

impl Doc {
    fn at(&self, id: u64) -> Res<usize> { match self.ids.iter().position(|&i| i == id) { Some(i) => Ok(i), None => raise!("ValueError", "this node was removed from the scene") } }
    /// A node given as a name or a node object.
    fn pick(&self, v: &Value) -> Res<usize> {
        if let Some(n) = v.as_host::<NodeRef>() { return self.at(n.1); }
        let name = v.text("node")?;
        Ok(self.s.find(name)?)
    }
    fn image(&self, v: &Value) -> Res<usize> {
        if let Some(name) = v.as_str() {
            return match self.s.images.iter().position(|m| m.name == name) { Some(i) => Ok(i), None => raise!("KeyError", "no image '{name}'{}", script::suggest(name, self.s.images.iter().map(|m| &m.name[..]), true)) };
        }
        let i = v.int("image")?;
        if i < 0 || i as usize >= self.s.images.len() { raise!("IndexError", "image {i} of {}", self.s.images.len()); }
        Ok(i as usize)
    }
    fn parent_must_not_be_below(&self, node: usize, parent: usize) -> Res<()> {
        let mut p = Some(parent);
        while let Some(i) = p {
            if i == node { raise!("ValueError", "'{}' cannot hang below itself", self.s.nodes[node].name); }
            p = self.s.nodes[i].parent;
        }
        Ok(())
    }
    fn set_mesh(&mut self, node: usize, v: &Value) -> Res<()> {
        self.loose = true;
        if v.is_none() { (self.s.nodes[node].mesh, self.s.nodes[node].skin) = (None, None); return Ok(()); }
        let g = geo(v)?;
        let file = g.file();
        if file.is_none() && !g.mats.borrow().is_empty() { raise!("ValueError", "this mesh carries k.Mat materials, which are baked by an asset build; for a file set mesh.mat to numbers of s.materials (s.add_material makes new ones)"); }
        let mut m = g.get()?;
        // material numbers of another file mean nothing here: its materials come along
        if let Some(from) = file.filter(|f| !std::ptr::eq(f.0.as_ptr(), self)) {
            let from = from.0.borrow();
            if let Some(mut a) = m.attr("mat").cloned() {
                let mut to: Vec<Option<usize>> = vec![None; from.s.materials.len()];
                for &x in &a.data { if let Some(t @ None) = to.get_mut(x as usize) { *t = Some(self.s.adopt(&from.s, x as usize)?); } }
                for x in &mut a.data { *x = to.get(*x as usize).copied().flatten().unwrap_or(self.s.materials.len()) as f32; }
                std::rc::Rc::make_mut(&mut m).set("mat", a.dom, a.n, a.data);
            }
        }
        let old = self.s.nodes[node].mesh.map(|i| &self.s.meshes[i]);
        let first = old.and_then(|o| o.prims.first()).and_then(|p| p.material);
        let new = gltf::Geo { name: old.map_or_else(|| self.s.nodes[node].name.clone(), |o| o.name.clone()), prims: prims(&self.s, &m, first)?, weights: old.map_or(vec![], |o| o.weights.clone()), extras: old.map_or(Json::Null, |o| o.extras.clone()) };
        if self.s.nodes[node].skin.is_some() && new.prims.iter().any(|p| p.mesh.attr("joints").is_none()) { raise!("ValueError", "node '{}' is skinned but the new mesh has no weights; set it from rig.weights(mesh)", self.s.nodes[node].name); }
        // other nodes may share the old mesh, so it is not written over
        self.s.meshes.push(new);
        self.s.nodes[node].mesh = Some(self.s.meshes.len() - 1);
        Ok(())
    }
    fn add(&mut self, name: &str, parent: Option<usize>, at: (V3, Quat, V3)) -> u64 {
        let (t, r, s) = at;
        self.s.nodes.push(gltf::Node { name: name.into(), parent, t: to_y(t), r: rot_y(r), s: v3(s.x, s.z, s.y), ..Default::default() });
        self.ids.push(self.next);
        self.next += 1;
        self.next - 1
    }
    fn remove(&mut self, gone: &[usize]) -> Res<()> {
        let mut dead = vec![false; self.ids.len()];
        for &g in gone { dead[g] = true; }
        for i in self.s.order()? { if self.s.nodes[i].parent.is_some_and(|p| dead[p]) { dead[i] = true; } }
        self.s.remove_nodes(gone)?;
        let mut i = 0;
        self.ids.retain(|_| { i += 1; !dead[i - 1] });
        self.loose = true;
        Ok(())
    }
}
fn rot_z(q: Quat) -> Quat { let v = to_z(v3(q.x, q.y, q.z)); Quat { x: v.x, y: v.y, z: v.z, w: q.w } }
fn rot_y(q: Quat) -> Quat { let v = to_y(v3(q.x, q.y, q.z)); Quat { x: v.x, y: v.y, z: v.z, w: q.w } }

fn node(d: &Shared, i: usize) -> Value { let id = d.borrow().ids[i]; Value::host(NodeRef(d.clone(), id)) }

impl Host for Glb {
    fn type_name(&self) -> &str { "Scene" }
    fn repr(&self) -> String { let s = &self.0.borrow().s; format!("<Scene {} nodes, {} materials, {} clips>", s.nodes.len(), s.materials.len(), s.clips.len()) }
    fn dir(&self) -> Vec<&str> { vec!["nodes", "materials", "images", "clips", "skins", "extras", "node", "add", "remove", "reparent", "join", "lod", "copy", "image", "set_image", "add_material", "remove_clip", "rename_clip", "rig", "set_rig"] }
    fn index(&self, _me: &Value, _vm: &mut Vm, key: &Value) -> Res<Value> { let i = self.0.borrow().pick(key)?; Ok(node(&self.0, i)) }
    fn contains(&self, _me: &Value, _vm: &mut Vm, v: &Value) -> Res<bool> { Ok(v.as_str().is_some_and(|n| self.0.borrow().s.nodes.iter().any(|x| x.name == n))) }
    fn setattr(&self, _me: &Value, vm: &mut Vm, name: &str, v: Value) -> Res<()> {
        if name != "extras" { raise!("AttributeError", "only extras can be assigned on a Scene, not '{name}'"); }
        let j = to_json(vm, &v)?;
        self.0.borrow_mut().s.extras = j;
        Ok(())
    }
    fn getattr(&self, _me: &Value, vm: &mut Vm, name: &str) -> Res<Value> {
        let d = self.0.clone();
        let texts = |l: Vec<&String>| Value::list(l.iter().map(|s| Value::str(s)).collect());
        Ok(match name {
            "nodes" => { let n = d.borrow().ids.len(); Value::list((0..n).map(|i| node(&d, i)).collect()) }
            "materials" => { let n = d.borrow().s.materials.len(); Value::list((0..n).map(|i| Value::host(MatRef(d.clone(), i))).collect()) }
            "images" => texts(d.borrow().s.images.iter().map(|i| &i.name).collect()),
            "clips" => texts(d.borrow().s.clips.iter().map(|c| &c.name).collect()),
            "skins" => { let b = d.borrow(); Value::list(b.s.skins.iter().map(|k| dict([("name", Value::str(&k.name)), ("joints", texts(k.joints.iter().map(|&j| &b.s.nodes[j].name).collect()))])).collect()) }
            "extras" => { let j = d.borrow().s.extras.clone(); from_json(vm, &j)? }
            "node" => method("node", move |_vm, a| { let [n] = a.bind("node(name)")?; let i = d.borrow().pick(&n)?; Ok(node(&d, i)) }),
            "add" => method("add", move |vm, a| {
                let [name, m, parent, at, rot, scale] = a.bind("add(name, mesh=None, parent=None, at=None, rot=None, scale=None)")?;
                let x = placement(vm, &at, &rot, &scale)?;
                let mut b = d.borrow_mut();
                let parent = if parent.is_none() { None } else { Some(b.pick(&parent)?) };
                let name = name.text("name")?.to_string();
                let id = b.add(&name, parent, x);
                let i = b.at(id)?;
                if !m.is_none() { if let Err(e) = b.set_mesh(i, &m) { b.remove(&[i])?; return Err(e); } }
                drop(b);
                Ok(node(&d, i)) }),
            "remove" => method("remove", move |_vm, a| {
                let mut b = d.borrow_mut();
                let gone = a.pos.iter().map(|v| b.pick(v)).collect::<Res<Vec<_>>>()?;
                b.remove(&gone)?;
                Ok(Value::None) }),
            "reparent" => method("reparent", move |_vm, a| {
                let [n, parent, keep] = a.bind("reparent(node, parent=None, keep=True)")?;
                let mut b = d.borrow_mut();
                let i = b.pick(&n)?;
                let parent = if parent.is_none() { None } else { Some(b.pick(&parent)?) };
                if let Some(p) = parent { b.parent_must_not_be_below(i, p)?; }
                if !matches!(keep, Value::Bool(false)) {
                    let w = b.s.world()?;
                    let local = parent.map_or(w[i], |p| w[p].inv() * w[i]);
                    let n = &mut b.s.nodes[i];
                    (n.t, n.r, n.s) = local.decompose();
                }
                b.s.nodes[i].parent = parent;
                Ok(Value::None) }),
            "join" => method("join", move |vm, a| {
                let [nodes, into] = a.bind("join(nodes, into=None)")?;
                let l = vm.collect(&nodes)?;
                let mut b = d.borrow_mut();
                let mut list = l.iter().map(|v| b.pick(v)).collect::<Res<Vec<_>>>()?;
                let into = if into.is_none() { match list.first() { Some(&i) => i, None => raise!("ValueError", "join needs at least one node") } } else { b.pick(&into)? };
                list.retain(|&i| i != into);
                list.sort_unstable();
                list.dedup();
                let w = b.s.world()?;
                let skin = b.s.nodes[into].skin;
                let Some(first) = b.s.nodes[into].mesh else { raise!("ValueError", "join: the node joined into, '{}', has no mesh", b.s.nodes[into].name) };
                let mut g = b.s.meshes[first].clone();
                for &i in &list {
                    let n = &b.s.nodes[i];
                    let Some(m) = n.mesh else { raise!("ValueError", "join: node '{}' has no mesh", n.name) };
                    if n.skin != skin { raise!("ValueError", "join: '{}' and '{}' do not share a skin", n.name, b.s.nodes[into].name); }
                    if b.s.nodes.iter().any(|c| c.parent == Some(i)) { raise!("ValueError", "join: '{}' has children; reparent them first", n.name); }
                    for p in &b.s.meshes[m].prims {
                        let mut p = p.clone();
                        // skinned vertices are in the skin's space, not the node's
                        if skin.is_none() { gltf::xform_mesh(&mut p.mesh, &(w[into].inv() * w[i]), &[]); }
                        let same = g.prims.iter_mut().find(|q| q.material == p.material && q.mesh.attrs.len() == p.mesh.attrs.len() && p.mesh.attrs.iter().all(|a| q.mesh.attr(&a.name).is_some_and(|x| x.n == a.n && x.dom == a.dom)));
                        match same { Some(q) => append(&mut q.mesh, &p.mesh), None => g.prims.push(p) }
                    }
                }
                b.s.meshes.push(g);
                b.s.nodes[into].mesh = Some(b.s.meshes.len() - 1);
                let id = b.ids[into];
                b.remove(&list)?;
                let i = b.at(id)?;
                drop(b);
                Ok(node(&d, i)) }),
            "copy" => method("copy", move |_vm, a| { let [] = a.bind("copy()")?; Ok(Value::host(Glb(Rc::new(RefCell::new(copy(&d.borrow())))))) }),
            "lod" => method("lod", move |_vm, a| {
                let [ratio, tris] = a.bind("lod(ratio=0.5, tris=None)")?;
                let mut c = copy(&d.borrow());
                let used: Vec<usize> = { let mut l: Vec<usize> = c.s.nodes.iter().filter_map(|n| n.mesh).collect(); l.sort_unstable(); l.dedup(); l };
                let all: usize = used.iter().flat_map(|&m| &c.s.meshes[m].prims).map(|p| p.mesh.tri.len()).sum();
                let ratio = if !tris.is_none() { tris.int("tris")?.max(1) as f64 / all.max(1) as f64 } else { let r = ratio.num("ratio")?; if !(r > 0.0 && r <= 1.0) { raise!("ValueError", "ratio must be above 0 and at most 1, got {r}"); } r };
                for m in used {
                    for p in &mut c.s.meshes[m].prims {
                        if p.mesh.attrs.iter().any(|a| a.name.starts_with("morph")) { raise!("ValueError", "lod does not reduce meshes with morph targets"); }
                        *p = reduce(p, (p.mesh.tri.len() as f64 * ratio.min(1.0)).floor() as usize)?;
                    }
                }
                Ok(Value::host(Glb(Rc::new(RefCell::new(c))))) }),
            "image" => method("image", move |_vm, a| {
                let [i] = a.bind("image(name_or_number)")?;
                let b = d.borrow();
                let i = &b.s.images[b.image(&i)?];
                array_of(&decode(&i.bytes, &i.name)?) }),
            "set_image" => method("set_image", move |vm, a| {
                let [i, v] = a.bind("set_image(name_or_number, path_or_array)")?;
                let webp = { let b = d.borrow(); b.s.images[b.image(&i)?].bytes.starts_with(b"RIFF") };
                let (bytes, mime) = encoded(vm, &v, webp)?;
                let mut b = d.borrow_mut();
                let i = b.image(&i)?;
                (b.s.images[i].bytes, b.s.images[i].mime) = (bytes, mime);
                Ok(Value::None) }),
            "add_material" => method("add_material", move |vm, mut a| {
                if a.pos.len() != 1 { raise!("TypeError", "add_material(name, **settings) takes the name and then settings by keyword"); }
                let name = a.pos.remove(0).text("name")?.to_string();
                let i = { let mut b = d.borrow_mut(); b.s.materials.push(gltf::Material { name, ..Default::default() }); b.s.materials.len() - 1 };
                for (k, v) in a.kw {
                    if let Err(e) = set_material(vm, &d, i, &k, v) { d.borrow_mut().s.materials.pop(); return Err(e); }
                }
                Ok(Value::host(MatRef(d.clone(), i))) }),
            "remove_clip" => method("remove_clip", move |_vm, a| {
                let [n] = a.bind("remove_clip(name)")?;
                let n = n.text("name")?.to_string();
                let mut b = d.borrow_mut();
                let i = clip(&b.s, &n)?;
                b.s.clips.remove(i);
                Ok(Value::None) }),
            "rename_clip" => method("rename_clip", move |_vm, a| {
                let [from, to] = a.bind("rename_clip(name, new_name)")?;
                let (from, to) = (from.text("name")?.to_string(), to.text("new_name")?.to_string());
                let mut b = d.borrow_mut();
                let i = clip(&b.s, &from)?;
                if from != to && b.s.clips.iter().any(|c| c.name == to) { raise!("ValueError", "a clip '{to}' exists already"); }
                b.s.clips[i].name = to;
                Ok(Value::None) }),
            "rig" => method("rig", move |_vm, a| { let [skin] = a.bind("rig(skin=0)")?; let n = skin.int("skin")?; rig::from_scene(&d.borrow().s, usize::try_from(n).unwrap_or(usize::MAX)) }),
            "set_rig" => method("set_rig", move |_vm, a| { let [r] = a.bind("set_rig(rig)")?; rig::to_scene(&mut d.borrow_mut().s, &r)?; Ok(Value::None) }),
            _ => return Err(self.no_attr(name)),
        })
    }
}
fn copy(d: &Doc) -> Doc { Doc { s: d.s.clone(), ids: d.ids.clone(), ..*d } }
fn clip(s: &gltf::Scene, name: &str) -> Res<usize> {
    match s.clips.iter().position(|c| c.name == name) { Some(i) => Ok(i), None => raise!("KeyError", "no clip '{name}'{}", script::suggest(name, s.clips.iter().map(|c| &c.name[..]), true)) }
}
/// `b` behind `a`; both have the same attributes, all per vertex.
fn append(a: &mut Mesh, b: &Mesh) {
    let base = a.pos.len() as u32;
    a.pos.extend_from_slice(&b.pos);
    a.tri.extend(b.tri.iter().map(|t| t.map(|i| i + base)));
    for x in &mut a.attrs { x.data.extend_from_slice(&b.attr(&x.name).expect("checked by the caller").data); }
}
/// Image bytes for a file: a path keeps its bytes, an array is encoded as png, or webp when `webp`.
fn encoded(vm: &mut Vm, v: &Value, webp: bool) -> Res<(Vec<u8>, String)> {
    if let Some(p) = v.as_str() {
        let b = state(vm).load(p)?;
        decode(&b, p)?;
        let mime = if b.starts_with(b"RIFF") { "image/webp" } else if b.starts_with(&[0xff, 0xd8]) { "image/jpeg" } else { "image/png" };
        return Ok((b, mime.into()));
    }
    let px = image_of(vm, v, "image")?;
    Ok(if webp { (webp::encode(&px, &webp::Opts { quality: 90.0, ..Default::default() })?, "image/webp".into()) } else { (img::png_encode(&px), "image/png".into()) })
}

impl Host for NodeRef {
    fn type_name(&self) -> &str { "Node" }
    fn repr(&self) -> String { let b = self.0.borrow(); b.at(self.1).map_or("<Node removed>".into(), |i| format!("<Node {}>", b.s.nodes[i].name)) }
    fn dir(&self) -> Vec<&str> { vec!["name", "parent", "children", "at", "rot", "scale", "position", "mesh", "extras", "skinned"] }
    fn getattr(&self, _me: &Value, vm: &mut Vm, name: &str) -> Res<Value> {
        let b = self.0.borrow();
        let i = b.at(self.1)?;
        let n = &b.s.nodes[i];
        let vec = |v: V3| nums(&[v.x, v.y, v.z]);
        Ok(match name {
            "name" => Value::str(&n.name),
            "parent" => n.parent.map_or(Value::None, |p| node(&self.0, p)),
            "children" => Value::list((0..b.s.nodes.len()).filter(|&c| b.s.nodes[c].parent == Some(i)).map(|c| node(&self.0, c)).collect()),
            "at" => vec(to_z(n.t)),
            "rot" => { let q = rot_z(n.r); nums(&[q.x, q.y, q.z, q.w]) }
            "scale" => vec(v3(n.s.x, n.s.z, n.s.y)),
            "position" => vec(to_z(b.s.world()?[i].point(V3::default()))),
            "mesh" => match n.mesh { Some(m) => mesh::new(joined(&b.s, m), vec![Value::host(Glb(self.0.clone()))]), None => Value::None },
            "skinned" => Value::Bool(n.skin.is_some()),
            "extras" => { let j = n.extras.clone(); drop(b); from_json(vm, &j)? }
            _ => return Err(self.no_attr(name)),
        })
    }
    fn setattr(&self, _me: &Value, vm: &mut Vm, name: &str, v: Value) -> Res<()> {
        let extras = if name == "extras" && !v.is_none() { Some(to_json(vm, &v)?) } else { None };
        let none = Value::None;
        let x = match name { "at" => Some(placement(vm, &v, &none, &none)?), "rot" => Some(placement(vm, &none, &v, &none)?), "scale" => Some(placement(vm, &none, &none, &v)?), _ => None };
        let mut b = self.0.borrow_mut();
        let i = b.at(self.1)?;
        match name {
            "name" => { let to = v.text("name")?.to_string(); b.s.nodes[i].name = to; }
            "parent" => { let p = if v.is_none() { None } else { Some(b.pick(&v)?) }; if let Some(p) = p { b.parent_must_not_be_below(i, p)?; } b.s.nodes[i].parent = p; }
            "at" => b.s.nodes[i].t = to_y(x.expect("made above").0),
            "rot" => b.s.nodes[i].r = rot_y(x.expect("made above").1),
            "scale" => { let s = x.expect("made above").2; b.s.nodes[i].s = v3(s.x, s.z, s.y); }
            "mesh" => b.set_mesh(i, &v)?,
            "extras" => b.s.nodes[i].extras = extras.unwrap_or(Json::Null),
            _ => raise!("AttributeError", "cannot set '{name}' on a Node; name, parent, at, rot, scale, mesh and extras can be set"),
        }
        Ok(())
    }
}

const MAT: [&str; 16] = ["name", "base", "rough", "metal", "emissive", "glow", "alpha", "cutoff", "sided", "normal_scale", "occlusion", "base_image", "mr_image", "normal_image", "ao_image", "emissive_image"];
fn set_material(vm: &mut Vm, d: &Shared, i: usize, name: &str, v: Value) -> Res<()> {
    let colour = |vm: &mut Vm, v: &Value| -> Res<Vec<f32>> { let c = crate::field::numbers(vm, v, name)?; if !c.iter().all(|x| x.is_finite() && *x >= 0.0) { raise!("ValueError", "{name} must be finite and not negative"); } Ok(c) };
    if name.ends_with("_image") && MAT.contains(&name) {
        // the new image gets the number of the last one, so it is made before the scene is borrowed
        let at = if v.is_none() { None } else if v.as_i64().is_some() { Some(d.borrow().image(&v)?) } else {
            let (bytes, mime) = encoded(vm, &v, d.borrow().s.images.iter().any(|i| i.bytes.starts_with(b"RIFF")))?;
            let mut b = d.borrow_mut();
            let label = format!("{}_{}", b.s.materials[i].name, &name[..name.len() - 6]);
            b.s.images.push(gltf::Img { name: label, mime, bytes });
            Some(b.s.images.len() - 1)
        };
        let mut b = d.borrow_mut();
        b.loose = true;
        let m = &mut b.s.materials[i];
        let slot = match name { "base_image" => &mut m.base_tex, "mr_image" => &mut m.mr_tex, "normal_image" => &mut m.normal_tex, "ao_image" => &mut m.occlusion_tex, _ => &mut m.emissive_tex };
        match (at, slot.as_mut()) { (Some(x), Some(t)) => t.image = x, (x, _) => *slot = x.map(gltf::Tex::new) }
        return Ok(());
    }
    let num = |v: &Value| crate::field::fin(v, name);
    match name {
        "name" => { let t = v.text("name")?.to_string(); d.borrow_mut().s.materials[i].name = t; }
        "base" => { let c = colour(vm, &v)?; let c = match c[..] { [r, g, b] => [r, g, b, 1.0], [r, g, b, a] => [r, g, b, a], _ => raise!("ValueError", "base must have 3 or 4 components") }; d.borrow_mut().s.materials[i].base = c; }
        "emissive" => { let c = colour(vm, &v)?; let [r, g, b] = c[..] else { raise!("ValueError", "emissive must have 3 components") }; d.borrow_mut().s.materials[i].emissive = [r, g, b]; }
        "rough" => { let x = num(&v)?; d.borrow_mut().s.materials[i].rough = x; }
        "metal" => { let x = num(&v)?; d.borrow_mut().s.materials[i].metallic = x; }
        "glow" => { let x = num(&v)?; d.borrow_mut().s.materials[i].emissive_strength = x; }
        "normal_scale" => { let x = num(&v)?; d.borrow_mut().s.materials[i].normal_scale = x; }
        "occlusion" => { let x = num(&v)?; d.borrow_mut().s.materials[i].occlusion = x; }
        "sided" => { let x = vm.truth(&v)?; d.borrow_mut().s.materials[i].double_sided = x; }
        "alpha" => { let a = match v.text("alpha")? { "opaque" => gltf::Alpha::Opaque, "mask" => gltf::Alpha::Mask(0.5), "blend" => gltf::Alpha::Blend, o => raise!("ValueError", "alpha must be opaque, mask or blend, got '{o}'") }; d.borrow_mut().s.materials[i].alpha = a; }
        "cutoff" => { let x = num(&v)?; d.borrow_mut().s.materials[i].alpha = gltf::Alpha::Mask(x); }
        _ => raise!("AttributeError", "a material has no '{name}'{}", script::suggest(name, MAT.into_iter(), true)),
    }
    Ok(())
}
impl Host for MatRef {
    fn type_name(&self) -> &str { "SceneMaterial" }
    fn repr(&self) -> String { format!("<material {} {}>", self.1, self.0.borrow().s.materials.get(self.1).map_or("", |m| &m.name)) }
    fn dir(&self) -> Vec<&str> { MAT.into_iter().chain(["index"]).collect() }
    fn getattr(&self, _me: &Value, _vm: &mut Vm, name: &str) -> Res<Value> {
        let b = self.0.borrow();
        let Some(m) = b.s.materials.get(self.1) else { raise!("ValueError", "this material was removed") };
        let f = |x: f32| Value::Float(x as f64);
        let tex = |t: &Option<gltf::Tex>| t.as_ref().map_or(Value::None, |t| Value::Int(t.image as i64));
        Ok(match name {
            "index" => Value::Int(self.1 as i64),
            "name" => Value::str(&m.name),
            "base" => nums(&m.base),
            "rough" => f(m.rough),
            "metal" => f(m.metallic),
            "emissive" => nums(&m.emissive),
            "glow" => f(m.emissive_strength),
            "normal_scale" => f(m.normal_scale),
            "occlusion" => f(m.occlusion),
            "sided" => Value::Bool(m.double_sided),
            "alpha" => Value::str(match m.alpha { gltf::Alpha::Opaque => "opaque", gltf::Alpha::Mask(_) => "mask", gltf::Alpha::Blend => "blend" }),
            "cutoff" => match m.alpha { gltf::Alpha::Mask(c) => f(c), _ => Value::None },
            "base_image" => tex(&m.base_tex),
            "mr_image" => tex(&m.mr_tex),
            "normal_image" => tex(&m.normal_tex),
            "ao_image" => tex(&m.occlusion_tex),
            "emissive_image" => tex(&m.emissive_tex),
            _ => return Err(self.no_attr(name)),
        })
    }
    fn setattr(&self, _me: &Value, vm: &mut Vm, name: &str, v: Value) -> Res<()> {
        if self.1 >= self.0.borrow().s.materials.len() { raise!("ValueError", "this material was removed"); }
        set_material(vm, &self.0, self.1, name, v)
    }
}
