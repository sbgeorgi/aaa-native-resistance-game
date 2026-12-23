//! Assets, parts and materials: what the decorators register, and how a script's return value becomes a `pipe::Asset`.
use crate::field::{above0, fin, scalar, vec3, Field};
use crate::mesh::{self, count, geo, placement, Geo};
use crate::table::{api, Entry};
use crate::{ops, raise, rig, state, text, Listed, State};
use ::field::{In, Program};
use base::{v2, Dom, Json, Quat, V2, V3};
use pipe::{Alpha, Asset, Class, Kind, Low, Mat, Node, Part, Profile, To, Uv};
use script::{Args, Dict, Host, Res, Value, Vm};
use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

/// One registered asset.
#[derive(Clone)]
pub(crate) struct Reg {
    pub name: String,
    func: Value,
    /// the name in its `def`
    def: String,
    cls: String,
    /// settings of the decorator, laid over the class
    over: Json,
    pub variants: Vec<(String, Json)>,
    rig: Value,
    kind: Kind,
    pub out: Out,
    points: Vec<String>,
    extras: Json,
}
/// What a build leaves besides what `Kind` says.
#[derive(Clone)]
pub(crate) enum Out {
    Files,
    /// one png: the parts, built and rendered
    Sprite { px: u32, yaw: f32, pitch: f32, look: String },
    /// one glb: the convex hull of every part
    Collision,
}
/// The host object `Mat`.
pub(crate) struct Material(pub Mat);
/// The host object `Part`: a node of the asset, with or without geometry.
struct Piece { part: Option<Part>, parent: Option<String>, at: (V3, Quat, V3), fixed: bool, extras: Json }

pub(crate) const API: &[Entry] = api! {
    "asset(name=None, cls='prop', variants=None, kind='mesh', size=1, tile=True, rig=None, points=None, extras=None, **settings)",
    "decorator: the function returns {node name: k.Part, Mesh or None}. variants = {suffix: {parameter: value}} adds assets name-suffix; settings override the class (tris=, lod=, size of maps, cage=, ..); kind: 'mesh' (the GLB, its LODs; 'skinned' is the same: rig= is what makes it skinned; collision=N adds a hull node of at most N corners per part), 'texture' (tileable maps of what +z sees of size=(w, h) metres), 'sprite' (the parts built and rendered into {name}.png, px= yaw= pitch= look= as k.sprite; `return crate()` pictures another asset), 'collision' (a GLB with the convex hull of each part, collision=N corners, 64 by default). A variants entry adds name-suffix next to the base asset. size= of a mesh is the atlas side in pixels (size=512 overrides the class for this asset)" => raw |vm, a| decorator(vm, a);
    "material(fn)", "decorator: the function returns k.Mat and runs once per set of arguments" => f |vm, [f]| {
        if !callable(&f) { raise!("TypeError", "@k.material goes above a function, not on {}", f.type_name()); }
        let name = name_of(vm, &f);
        let made: RefCell<HashMap<String, (Args, Value)>> = RefCell::default();
        Ok(Value::native(&name.clone(), move |vm, a| {
            let mut k = String::new();
            for v in &a.pos { key(vm, v, &mut k)?; }
            for (n, v) in &a.kw { k += n; k += "="; key(vm, v, &mut k)?; }
            if let Some(m) = made.borrow().get(&k) { return Ok(m.1.clone()); }
            let r = vm.call(&f, a.clone())?;
            let Some(m) = r.as_host::<Material>() else { raise!("TypeError", "material {name}() must return k.Mat(..), got {}", r.type_name()) };
            let mut m = m.0.clone();
            if m.name.is_empty() { m.name = name.clone(); }
            let v = Value::host(Material(m));
            // the arguments stay alive with the entry, so an address in the key cannot be reused
            made.borrow_mut().insert(k, (a, v.clone()));
            Ok(v)
        })) };
    "Mat(base=0.8, rough=0.5, metal=0, height=None, emissive=None, alpha=None, ao=None, name='', to='texture', mask=0.5, blend=False, sided=False, glow=1, unlit=False, ext=None)",
    "material from numbers, colours and fields: height in metres along the normal; alpha cuts out below mask, or blends; to = texture (baked), constant (plain factors) or vertex (vertex colours)" => f |vm, [base, rough, metal, height, em, alpha, ao, name, to, mask, blend, sided, glow, unlit, ext]| {
        let mut m = Mat::new(name.text("name")?, &state(vm).graph);
        m.base = Some(colour(vm, &base, "base")?);
        m.rough = Some(scalar(vm, &rough, "rough")?);
        m.metal = Some(scalar(vm, &metal, "metal")?);
        if !height.is_none() { m.height = Some(scalar(vm, &height, "height")?); }
        if !em.is_none() { m.emissive = Some(colour(vm, &em, "emissive")?); }
        if !ao.is_none() { m.ao = Some(scalar(vm, &ao, "ao")?); }
        if !alpha.is_none() { m.alpha_out = Some(scalar(vm, &alpha, "alpha")?); m.alpha = if vm.truth(&blend)? { Alpha::Blend } else { Alpha::Mask(fin(&mask, "mask")?) }; }
        m.to = match to.text("to")? { "texture" => To::Texture, "constant" => To::Constant, "vertex" => To::Vertex, o => raise!("ValueError", "to must be texture, constant or vertex, got '{o}'") };
        (m.sided, m.unlit, m.glow) = (vm.truth(&sided)?, vm.truth(&unlit)?, fin(&glow, "glow")?);
        if !ext.is_none() { m.ext = object(vm, &ext, "ext")?; }
        Ok(Value::host(Material(m))) };
    "Part(mesh, mat=None, at=None, rot=None, scale=None, parent=None, low=None, uv=None, weight=1, density=1, tris=0, cage=None, depth=None, shade=None, cull=None, lod=True, fixed=False, extras=None)",
    "a node with geometry. mesh=None: a socket. at, rot (degrees) and scale place it under parent. low: None = reduced automatically, a Mesh, 'same', or a voxel size to remesh with; uv: None, 'new' or 'fixed'; weight = share of the triangles (in a LOD, of those the part has), density = of the texels, tris = most triangles; cage, depth = metres instead of bake.cage and bake.depth; shade = degrees; cull=False keeps faces nobody can see; lod=False: LODs leave the part out (single faces: low['full'] = 1 per face, 0 elsewhere); fixed = never moves against its parent. parent = another node, or a bone of the rig: the part then moves with that bone (the way to bind rigid parts; no node may have a bone's name). Below a bone the mesh and at= stay in the space of the asset, as modelled in the rest pose, and the part ships as a plain node (a draw call) under the node of the bone" =>
        f |vm, [m, mat, at, rot, scale, parent, low, uv, weight, density, tris, cage, depth, shade, cull, lod, fixed, extras]| {
        let mut p = Piece { part: None, parent: None, at: placement(vm, &at, &rot, &scale)?, fixed: vm.truth(&fixed)?, extras: if extras.is_none() { Json::Null } else { object(vm, &extras, "extras")? } };
        if !parent.is_none() { p.parent = Some(parent.text("parent")?.into()); }
        if m.is_none() { return Ok(Value::host(p)); }
        let mut q = part(vm, &m, &mat)?;
        q.low = match &low { l if l.is_none() => Low::Auto, l if l.as_host::<Geo>().is_some() => Low::Given((*geo(l)?.get()?).clone()), l if l.as_str() == Some("same") => Low::Same, l if l.as_f64().is_some() => Low::Remesh(above0(l, "low")?), l => raise!("ValueError", "low must be a Mesh, 'same' or a voxel size, got {}", vm.repr(l)?) };
        q.uv = match uv.as_str() { None if uv.is_none() => Uv::Auto, Some("new") => Uv::New, Some("fixed") => Uv::Fixed, _ => raise!("ValueError", "uv must be None, 'new' or 'fixed', got {}", vm.repr(&uv)?) };
        (q.weight, q.density, q.tris, q.lod) = (above0(&weight, "weight")?, above0(&density, "density")?, count(&tris, "tris", 1 << 26)?, vm.truth(&lod)?);
        let opt = |v: &Value, n: &str| if v.is_none() { Ok(None) } else { fin(v, n).map(Some) };
        (q.cage, q.depth, q.shade_deg) = (opt(&cage, "cage")?, opt(&depth, "depth")?, opt(&shade, "shade")?);
        if !cull.is_none() { q.cull = Some(vm.truth(&cull)?); }
        p.part = Some(q);
        Ok(Value::host(p)) };
    "profile", "the merged kiln.json as a dict; 'out' is the folder files are written to (-o DIR and --draft change it)" => raw |vm, _a| { let j = state(vm).profile_json(); from_json(vm, &j) };
    "log(*values)", "prints to the log" => raw |vm, a| { let t = words(vm, &a)?; (state(vm).env.log)(&t); Ok(Value::None) };
    "warn(*values)", "a warning in the log and in the report of the asset" => raw |vm, a| { let t = words(vm, &a)?; state(vm).warn(&t); Ok(Value::None) };
    "check(cond, msg='')", "stops the build with msg unless cond holds" => f |vm, [c, m]| { if !vm.truth(&c)? { let m = vm.str(&m)?; raise!("AssertionError", "check failed{}{m}", if m.is_empty() { "" } else { ": " }); } Ok(Value::None) };
};

fn words(vm: &mut Vm, a: &Args) -> Res<String> { Ok(a.pos.iter().map(|v| vm.str(v)).collect::<Res<Vec<_>>>()?.join(" ")) }
fn callable(f: &Value) -> bool { matches!(f, Value::Func(_) | Value::Native(_) | Value::Bound(_)) }
fn name_of(vm: &mut Vm, f: &Value) -> String { vm.try_attr(f, script::Sym::new("__name__")).ok().flatten().and_then(|n| n.as_str().map(String::from)).unwrap_or_default() }
fn colour(vm: &mut Vm, v: &Value, what: &str) -> Res<::field::Id3> {
    if v.as_str().is_some() { let c = crate::field::numbers(vm, v, what)?; return Ok([0, 1, 2].map(|k| state(vm).graph.borrow_mut().konst(c[k]))); }
    vec3(vm, v, what)
}
fn object(vm: &mut Vm, v: &Value, what: &str) -> Res<Json> { match to_json(vm, v)? { j @ Json::Obj(_) => Ok(j), _ => raise!("TypeError", "{what} must be a dict, not {}", v.type_name()) } }

/// what tells two argument values apart
fn key(vm: &mut Vm, v: &Value, k: &mut String) -> Res<()> {
    if let Some(f) = v.as_host::<Field>() { *k += &format!("f{:?},", f.0); }
    else if v.as_host::<np::Nd>().is_some() { let a = np::to_array(vm, v)?; *k += &format!("{:?}{:?},", a.shape(), a.to_vec::<f64>().iter().map(|x| x.to_bits()).collect::<Vec<_>>()); }
    else if let Value::List(_) | Value::Tuple(_) = v { *k += "["; for x in vm.collect(v)? { key(vm, &x, k)?; } *k += "],"; }
    else if let (Value::Host(h), None) = (v, v.as_host::<np::Num>()) { *k += &format!("{:p},", Rc::as_ptr(h)); }
    else { *k += &format!("{}:{},", v.type_name(), vm.repr(v)?); }
    Ok(())
}

/// The materials in a value: a `Mat` or a list of them; None if it is something else.
pub(crate) fn mats(vm: &mut Vm, v: &Value) -> Res<Option<Vec<Value>>> {
    if v.as_host::<Material>().is_some() { return Ok(Some(vec![v.clone()])); }
    if let Value::Func(_) | Value::Native(_) = v { raise!("TypeError", "the material is a function; call it: mat={}()", name_of(vm, v)); }
    let (Value::List(_) | Value::Tuple(_)) = v else { return Ok(None) };
    let l = vm.collect(v)?;
    Ok((!l.is_empty() && l.iter().all(|m| m.as_host::<Material>().is_some())).then_some(l))
}
/// a mesh and its materials as a part with default treatment
fn part(vm: &mut Vm, m: &Value, mat: &Value) -> Res<Part> {
    let g = geo(m)?;
    let high = (*g.get()?).clone();
    if high.tri.is_empty() { raise!("ValueError", "the mesh of the part has no triangles"); }
    let file = mat.is_none() && g.file().is_some();
    let own = if file { vec![] } else if mat.is_none() { g.mats.borrow().clone() } else { match mats(vm, mat)? { Some(l) => l, None => raise!("TypeError", "mat must be a k.Mat or a list of them, not {}", mat.type_name()) } };
    let mut list: Vec<Mat> = own.iter().map(|m| m.as_host::<Material>().unwrap().0.clone()).collect();
    if list.is_empty() { state(vm).warn(if file { "a part takes its mesh from a k.load file, whose materials an asset cannot take over, and turns out grey: pass mat=k.Mat(..), or put finished files together with s.add(name, other['node'].mesh) and k.save" } else { "a part has no material and turns out grey; pass mat= or set mesh.mat" }); list.push(Mat::new("grey", &state(vm).graph)); }
    let most = high.attr("mat").map_or(0.0, |a| a.data.iter().copied().fold(0.0, f32::max));
    if most as usize >= list.len() { raise!("ValueError", "a face has material number {most}, but there are {} materials (the first is 0)", list.len()); }
    let mut part_of = vec![];
    for m in &list {
        let ids: Vec<_> = [&m.alpha_out, &m.rough, &m.metal, &m.ao, &m.height].into_iter().flatten().copied().chain(m.base.into_iter().chain(m.emissive).flatten()).collect();
        let program = Program::new(&m.graph.borrow(), &ids);
        let inputs = program.inputs();
        for i in inputs {
            if let In::Attr(n, 0) = i { if high.attr(n).is_some_and(|a| a.n == 3) && !inputs.iter().any(|i| matches!(i, In::Attr(o, 1..) if o == n)) { part_of.push(format!("material {} reads only the first of the 3 numbers of '{n}'; k.attr('{n}', 3) reads them all", m.name)); } }
        }
        for i in inputs {
            if let In::Attr(n, c) = i { if high.attr(n).is_none_or(|a| *c as usize >= a.n) { raise!("ValueError", "material {} reads k.attr('{n}'){}, which the mesh does not have; set mesh['{n}'] = values{}", m.name, if *c > 0 { format!(" component {c}") } else { String::new() }, script::suggest(n, high.attrs.iter().map(|a| &a.name[..]).filter(|n| *n != "poly"), true)); } }
        }
    }
    part_of.iter().for_each(|w| state(vm).warn(w));
    Ok(Part::new(high, list))
}

fn decorator(vm: &mut Vm, mut a: Args) -> Res<Value> {
    // @k.asset without brackets
    if a.kw.is_empty() && a.pos.len() == 1 && callable(&a.pos[0]) { let f = a.pos.remove(0); return decorator(vm, a).and_then(|d| vm.call(&d, vec![f])); }
    const OWN: [&str; 9] = ["name", "cls", "variants", "kind", "size", "tile", "rig", "points", "extras"];
    const VIEW: [&str; 4] = ["px", "yaw", "pitch", "look"];
    // size= is the extent of a texture in metres; for a mesh it is the setting of that name
    let texture = a.kw.iter().any(|k| &*k.0 == "kind" && k.1.as_str() == Some("texture"));
    let sprite = a.kw.iter().any(|k| &*k.0 == "kind" && k.1.as_str() == Some("sprite"));
    let (view, rest): (Vec<_>, Vec<_>) = a.kw.into_iter().partition(|k| sprite && VIEW.contains(&&*k.0));
    let (kw, set): (Vec<_>, Vec<_>) = rest.into_iter().partition(|k| OWN.contains(&&*k.0) && (&*k.0 != "size" || texture));
    a.kw = kw;
    let [name, cls, variants, kind, size, tile, rig, points, extras] = a.bind("asset(name=None, cls='prop', variants=None, kind='mesh', size=1, tile=True, rig=None, points=None, extras=None)")?;
    let mut r = Reg { name: if name.is_none() { String::new() } else { name.text("name")?.into() }, func: Value::None, def: String::new(), cls: cls.text("cls")?.into(), over: Json::Obj(vec![]), variants: vec![], rig, kind: Kind::Mesh, out: Out::Files, points: vec![], extras: if extras.is_none() { Json::Null } else { object(vm, &extras, "extras")? } };
    for (k, v) in set { let v = to_json(vm, &v)?; r.over.set(&k, v); }
    match kind.text("kind")? {
        "mesh" | "skinned" => {}
        "texture" => { let s = np::to_array(vm, &size)?.to_vec::<f32>(); let size = match s[..] { [a] => [a, a], [a, b] => [a, b], _ => raise!("ValueError", "size must be one or two lengths in metres") }; if !size.iter().all(|s| *s > 0.0 && s.is_finite()) { raise!("ValueError", "size must be above 0, got {size:?}"); } r.kind = Kind::Texture { size, tile: vm.truth(&tile)? }; }
        "sprite" => {
            let [px, yaw, pitch, look] = Args { pos: vec![], kw: view }.bind("asset(px=256, yaw=35, pitch=20, look='studio')")?;
            r.out = Out::Sprite { px: count(&px, "px", 2048)?.max(8) as u32, yaw: fin(&yaw, "yaw")?, pitch: fin(&pitch, "pitch")?, look: look.text("look")?.into() };
        }
        "collision" => r.out = Out::Collision,
        o => raise!("ValueError", "kind must be mesh, skinned, texture, sprite or collision, got '{o}'"),
    }
    // a wrong class or setting is a mistake on this line, so say it now
    r.class(&state(vm).env.profile)?;
    if !points.is_none() { for p in vm.collect(&points)? { r.points.push(p.text("points")?.into()); } }
    let table = if variants.is_none() { Json::Obj(vec![]) } else { object(vm, &variants, "variants")? };
    if let Json::Obj(l) = table { for (n, v) in l { if !matches!(v, Json::Obj(_)) { raise!("TypeError", "variant '{n}' must be a dict of parameters"); } r.variants.push((n, v)); } }
    Ok(Value::native("asset", move |vm, a| {
        let [f] = a.bind("asset(fn)")?;
        if !callable(&f) { raise!("TypeError", "@k.asset goes above a function, not on {}", f.type_name()); }
        let mut r = r.clone();
        r.def = name_of(vm, &f);
        if r.name.is_empty() { r.name = r.def.clone(); }
        for v in &mut r.variants { v.0 = format!("{}-{}", r.name, v.0); }
        r.func = f.clone();
        let s = state(vm);
        for n in std::iter::once(&r.name).chain(r.variants.iter().map(|v| &v.0)) {
            if n.is_empty() || n.contains(['/', '\\', ':', '*', '?', '"', '<', '>', '|']) || n.starts_with('.') { raise!("ValueError", "'{n}' cannot be an asset name: it becomes a file name"); }
            if s.assets.borrow().iter().any(|o| o.name == *n || o.variants.iter().any(|v| v.0 == *n)) { raise!("ValueError", "two assets are called '{n}'"); }
        }
        s.assets.borrow_mut().push(r);
        Ok(f)
    }))
}

/// Finds an asset or variant: its entry, its id, the parameters the variant sets.
pub(crate) fn pick(s: &State, name: &str) -> Res<(Reg, String, Json)> {
    let l = s.assets.borrow();
    for r in l.iter() {
        if r.name == name { return Ok((r.clone(), r.name.clone(), Json::Obj(vec![]))); }
        if let Some(v) = r.variants.iter().find(|v| v.0 == name) { return Ok((r.clone(), v.0.clone(), v.1.clone())); }
    }
    let names: Vec<&str> = l.iter().flat_map(|r| std::iter::once(&r.name[..]).chain(r.variants.iter().map(|v| &v.0[..]))).collect();
    if names.is_empty() { raise!("ValueError", "the script registers no asset; put @k.asset('{name}') above a function that returns its parts"); }
    raise!("ValueError", "the script has no asset '{name}'{}", script::suggest(name, names.into_iter(), true))
}

impl Reg {
    pub fn line(&self, text: &str) -> u32 { text::line_of(text, &self.def, &self.name) }
    /// The settings it is built with.
    pub fn class(&self, p: &Profile) -> Res<Class> { Ok(p.class(&self.cls)?.merge(&self.over)?) }
    /// The parameters with their defaults, and whether it takes any other name too.
    fn params(&self, vm: &mut Vm) -> (Vec<(String, Option<Value>)>, bool) {
        // the language has no other way to ask: a call that cannot fit answers with the signature before the body runs
        let a = Args { pos: vec![Value::None; 300], kw: vec![("\u{1}".into(), Value::None)] };
        // with both *args and **kwargs every call fits
        if text::open(&state(vm).text.borrow(), &self.def) { return (vec![], true); }
        let Err(e) = vm.call(&self.func, a) else { return (vec![], true) };
        let Some((_, sig)) = e.0.msg.split_once("signature: ") else { return (vec![], true) };
        let sig = sig.split_once('(').map_or("", |s| s.1);
        let given = vm.try_attr(&self.func, script::Sym::new("__defaults__")).ok().flatten();
        let mut given = given.filter(|g| !g.is_none()).and_then(|g| vm.collect(&g).ok()).unwrap_or_default().into_iter();
        let (mut out, mut any, mut quote, mut from) = (vec![], false, false, 0);
        for (i, c) in sig.char_indices() {
            if c == '\'' { quote = !quote; }
            if quote || (c != ',' && !(c == ')' && i + 1 == sig.len())) { continue; }
            let p = sig[from..i].trim();
            from = i + 1;
            any |= p.starts_with("**");
            if p.is_empty() || p.starts_with('*') { continue; }
            match p.split_once('=') { Some((n, _)) => out.push((n.to_string(), given.next())), None => out.push((p.to_string(), None)) }
        }
        (out, any)
    }
    /// What `list` tells about it.
    pub fn listed(&self, vm: &mut Vm, text: &str) -> Res<Listed> {
        let params = self.params(vm).0.into_iter().map(|(n, v)| Ok((n, match v { Some(v) => to_json(vm, &v)?, None => Json::Null }))).collect::<Res<_>>()?;
        Ok(Listed { name: self.name.clone(), class: self.cls.clone(), line: self.line(text), params, variants: self.variants.clone() })
    }
    /// Runs the function and turns what it returns into an asset.
    pub fn make(&self, vm: &mut Vm, id: &str, set: &Json, params: &[(String, Json)]) -> Res<Asset> {
        let (known, any) = self.params(vm);
        let mut kw: Vec<(Rc<str>, Value)> = vec![];
        let set = if let Json::Obj(o) = set { &o[..] } else { &[] };
        for (n, j) in set.iter().chain(params) {
            let d = known.iter().find(|k| k.0 == *n);
            if d.is_none() && !any { raise!("TypeError", "asset '{}' has no parameter '{n}'{}", self.name, script::suggest(n, known.iter().map(|k| &k.0[..]), true)); }
            // JSON has one kind of number and one of list: follow the default
            let v = match (j, d.and_then(|d| d.1.as_ref())) { (Json::Num(x), Some(Value::Float(_))) => Value::Float(*x), (Json::Arr(_), Some(Value::Tuple(_))) => { let l = from_json(vm, j)?; Value::tuple(vm.collect(&l)?) } _ => from_json(vm, j)? };
            match kw.iter_mut().find(|k| *k.0 == **n) { Some(k) => k.1 = v, None => kw.push((n[..].into(), v)) }
        }
        let r = vm.call(&self.func, Args { pos: vec![], kw })?;
        let mut a = Asset::new(id);
        (a.class, a.kind, a.points, a.extras) = (self.cls.clone(), self.kind, self.points.clone(), self.extras.clone());
        if let Value::Dict(d) = &r {
            let items: Vec<(Value, Value)> = d.d.borrow().iter().map(|(k, v)| (k.clone(), v.clone())).collect();
            for (k, v) in items { let n = k.text("node name")?.to_string(); if n == "rig" && rig::is_rig(&v) { rig::attach(vm, &mut a, &v)?; continue; } let n = node(vm, &n, &v)?; a.nodes.push(n); }
        } else { let n = node(vm, id, &r)?; a.nodes.push(n); }
        if a.nodes.iter().all(|n| n.part.is_none()) { raise!("ValueError", "asset '{id}' has no geometry: return {{'body': k.Part(mesh, mat=..)}} (for a picture of another asset: kind='sprite' and return that_asset())"); }
        if !self.rig.is_none() { rig::attach(vm, &mut a, &self.rig)?; }
        if matches!(self.out, Out::Collision) { hulls(vm, &mut a, self.class(&state(vm).env.profile)?.collision)?; }
        for n in &mut a.nodes {
            let Some(p) = &mut n.part else { continue };
            if overlapping(p) {
                p.uv = Uv::New;
                // the shapes of the library bring such uv, so this is no news to a script
                (state(vm).env.log)(&format!("{}: its own uv overlap (bevel, cut and subdivide smear them), so it was unwrapped anew; uv='fixed' keeps them as they are", n.name));
            }
        }
        if a.rig.is_none() { for n in &a.nodes { if let Some(p) = &n.parent { if !a.nodes.iter().any(|o| o.name == *p) { raise!("ValueError", "node '{}' has the parent '{p}', which is not a node of the asset{}", n.name, script::suggest(p, a.nodes.iter().map(|n| &n.name[..]), true)); } } } }
        Ok(a)
    }
}
/// Whether a part that keeps its own uv (low='same' or a given mesh) has triangles lying on each other inside a chart.
/// Packed as the pipeline would, at a small size.
fn overlapping(p: &Part) -> bool {
    let m = match &p.low { Low::Same => &p.high, Low::Given(m) => m, _ => return false };
    if p.uv != Uv::Auto || p.mats.iter().any(|m| matches!(m.to, To::Images(_))) { return false; }
    let Some(a) = m.attrs.iter().find(|a| a.name == "uv" && a.n == 2 && a.dom != Dom::Face) else { return false };
    let mut uvs: Vec<V2> = (0..m.tri.len() * 3).map(|c| { let i = if a.dom == Dom::Vert { m.tri[c / 3][c % 3] as usize } else { c }; v2(a.data[i * 2], a.data[i * 2 + 1]) }).collect();
    // what cannot be read or packed is the pipeline's to report
    let Ok(ids) = uv::charts(m, &uvs) else { return false };
    let n = ids.iter().max().map_or(0, |i| i + 1) as usize;
    uv::pack(&mut uvs, &ids, &vec![1.0; n], &uv::Pack { size_px: 512, margin_px: 2, rotate: false, fill_target: 0.5 }).is_ok_and(|r| r.overlaps > 32)
}

/// Every part becomes its convex hull, plain and unbaked.
fn hulls(vm: &mut Vm, a: &mut Asset, corners: usize) -> Res<()> {
    let mut m = Mat::new("collision", &state(vm).graph);
    let half = m.graph.borrow_mut().konst(0.5);
    (m.base, m.to) = (Some([half; 3]), To::Constant);
    for n in &mut a.nodes {
        let Some(p) = &n.part else { continue };
        let hull = geo::hull(&p.high.pos, if corners == 0 { 64 } else { corners }).map_err(|e| script::Exc::new("ValueError", format!("{}: collision hull: {e}", n.name)))?;
        n.part = Some(Part { low: Low::Same, cull: Some(false), lod: false, ..Part::new(hull, vec![m.clone()]) });
    }
    Ok(())
}

/// What `pipe::build` would refuse before it does any work (names against bones, parents, transforms, what the class needs),
/// so that `check` and `run` agree. The build is started already cancelled: it validates and stops at its first step.
pub(crate) fn validate(a: &Asset, c: &Class) -> Res<()> {
    let stop = std::sync::atomic::AtomicBool::new(true);
    if let Err(e) = pipe::build(a, c, &pipe::Ctx { cancel: Some(&stop), ..Default::default() }) { if !e.0.contains("cancelled after") { raise!("ValueError", "{e}"); } }
    Ok(())
}

fn node(vm: &mut Vm, name: &str, v: &Value) -> Res<Node> {
    if v.is_none() { return Ok(Node::new(name, None)); }
    if v.as_host::<Geo>().is_some() { let p = part(vm, v, &Value::None)?; return Ok(Node::new(name, p)); }
    let Some(p) = v.as_host::<Piece>() else { raise!("TypeError", "'{name}' is {}; an asset returns a k.Part, a Mesh, or a dict of node names with a k.Part, a Mesh or None (an empty node) each", v.type_name()) };
    let mut n = Node::new(name, p.part.clone());
    ((n.at, n.rot, n.scale), n.parent, n.fixed, n.extras) = (p.at, p.parent.clone(), p.fixed, p.extras.clone());
    Ok(n)
}

/// What `check` says about one asset.
pub(crate) fn health(a: &Asset, c: &Class) -> Json {
    let mut tris = 0;
    let nodes = a.nodes.iter().map(|n| {
        let mut j = Json::Obj(vec![]);
        if let Some(p) = &n.parent { j.set("parent", p.as_str()); }
        if let Some(p) = &n.part {
            tris += p.high.tri.len();
            let (lo, hi) = p.high.bounds();
            let s = hi - lo;
            j.set("size", Json::Arr([s.x, s.y, s.z].map(|v| ((v as f64 * 1e4).round() / 1e4).into()).to_vec()));
            j.set("mats", Json::Arr(p.mats.iter().map(|m| m.name.as_str().into()).collect()));
            // a sound part says only that: the counts are noise
            let h = ops::health(&p.high);
            j.set("z", Json::Arr([lo.z, hi.z].map(|v| ((v as f64 * 1e4).round() / 1e4).into()).to_vec()));
            let over = h.get("overlaps").and_then(|o| o.num()).unwrap_or(0.0);
            j.set("health", if h.get("ok").and_then(|o| o.bool()) != Some(true) { h } else if over > 0.0 { Json::obj([("ok", true.into()), ("overlaps", over.into())]) } else { Json::obj([("ok", true.into())]) });
            if let Some(a) = p.high.attrs.iter().find(|a| a.name == "mat" && a.dom != Dom::Face) { j.set("error", Json::Str(format!("\"mat\" is stored per {:?}, must be per face", a.dom))); }
        }
        (n.name.clone(), j)
    }).collect();
    let mut j = Json::obj([("id", a.id.as_str().into()), ("class", a.class.as_str().into()), ("ok", true.into()), ("tris", (tris as f64).into()), ("budget", (c.tris as f64).into())]);
    if tris > c.tris { j.set("note", "tris are those of the parts as modelled; a build drops faces nobody can see and then reduces to the budget"); }
    j.set("nodes", Json::Obj(nodes));
    j
}

/// Script values as JSON; what has no JSON form becomes its text.
pub(crate) fn to_json(vm: &mut Vm, v: &Value) -> Res<Json> {
    vm.tick(1)?;
    Ok(match v {
        Value::None => Json::Null,
        Value::Bool(b) => Json::Bool(*b),
        Value::Str(s) => Json::Str(s.to_string()),
        Value::List(_) | Value::Tuple(_) => Json::Arr(vm.collect(v)?.iter().map(|x| to_json(vm, x)).collect::<Res<_>>()?),
        Value::Dict(d) => { let l: Vec<_> = d.d.borrow().iter().map(|(k, v)| (k.clone(), v.clone())).collect(); Json::Obj(l.iter().map(|(k, v)| Ok((vm.str(k)?, to_json(vm, v)?))).collect::<Res<_>>()?) }
        v if v.as_host::<np::Nd>().is_some() => { let l = vm.method(v, "tolist", Args::default())?; to_json(vm, &l)? }
        v => match v.as_f64() { Some(x) => Json::Num(x), None => Json::Str(vm.repr(v)?) },
    })
}
/// JSON as script values; whole numbers become ints.
pub(crate) fn from_json(vm: &mut Vm, j: &Json) -> Res<Value> {
    Ok(match j {
        Json::Null => Value::None,
        Json::Bool(b) => Value::Bool(*b),
        Json::Num(x) if x.fract() == 0.0 && x.abs() < 9e15 => Value::Int(*x as i64),
        Json::Num(x) => Value::Float(*x),
        Json::Str(s) => Value::str(s),
        Json::Arr(l) => Value::list(l.iter().map(|x| from_json(vm, x)).collect::<Res<_>>()?),
        Json::Obj(l) => { let mut d = Dict::default(); for (k, v) in l { let v = from_json(vm, v)?; d.set_str(k, v); } Value::dict(d) }
    })
}

impl Host for Material {
    fn type_name(&self) -> &str { "Mat" }
    fn repr(&self) -> String { format!("<Mat {}>", self.0.name) }
    fn getattr(&self, _me: &Value, _vm: &mut Vm, name: &str) -> Res<Value> {
        let m = &self.0;
        let ids = match name { "name" => return Ok(Value::str(&m.name)), "base" => m.base.map(|i| i.to_vec()), "emissive" => m.emissive.map(|i| i.to_vec()), "rough" => m.rough.map(|i| vec![i]), "metal" => m.metal.map(|i| vec![i]), "height" => m.height.map(|i| vec![i]), "alpha" => m.alpha_out.map(|i| vec![i]), "ao" => m.ao.map(|i| vec![i]), _ => return Err(self.no_attr(name)) };
        Ok(ids.map_or(Value::None, |i| Value::host(Field(i))))
    }
    fn dir(&self) -> Vec<&str> { vec!["name", "base", "rough", "metal", "height", "emissive", "alpha", "ao"] }
}
impl Host for Piece {
    fn type_name(&self) -> &str { "Part" }
    fn repr(&self) -> String { match &self.part { Some(p) => format!("<Part {} tris, {} materials>", p.high.tri.len(), p.mats.len()), None => "<Part empty>".into() } }
    fn getattr(&self, _me: &Value, _vm: &mut Vm, name: &str) -> Res<Value> { match (name, &self.part) { ("mesh", Some(p)) => Ok(mesh::new(p.high.clone(), p.mats.iter().map(|m| Value::host(Material(m.clone()))).collect())), ("mesh", None) => Ok(Value::None), _ => Err(self.no_attr(name)) } }
    fn dir(&self) -> Vec<&str> { vec!["mesh"] }
}
