//! Triangle meshes as script values. Every entry of [`API`] is `k.name(mesh, ..)` and `mesh.name(..)`; ops return new meshes.
//! Arrays from `.v` and `m['name']` are live: writing into them changes the mesh.
use crate::field::{above0, fin, lift, run, Field};
use crate::ops;
use crate::scene::Glb;
use crate::table::{api, bound, method, Entry};
use crate::{asset, raise, state};
use ::field::{In, Program};
use base::{v3, Attr, Dom, Mesh, Quat, M4, V3};
use nd::Array;
use script::{Args, Host, Op, Res, Value, Vm};
use std::cell::RefCell;
use std::rc::Rc;

/// The host object `Mesh`.
pub(crate) struct Geo {
    m: RefCell<Rc<Mesh>>,
    /// materials (`k.Mat` values) that the face attribute "mat" counts through; empty = the part decides. A mesh out of a loaded file holds
    /// only that `Glb`: the numbers are of its materials
    pub mats: RefCell<Vec<Value>>,
    /// arrays handed out for writing: name ("" = positions), values
    live: RefCell<Vec<(String, Array)>>,
}

pub(crate) const API: &[Entry] = api! {
    "mesh(v, f, uv=None, **attrs)", "from points n x 3 and faces (n x 3, n x 4 with -1 for a triangle, or a list of polygons), counter-clockwise from outside; uv per point or corner; attrs per point, face or corner; mat= a k.Mat or numbers. Reads: m.v .f points and faces, m.n a normal per point, m.fn and m.centers one per face, m.area .volume .bounds .mat .attrs" => raw |vm, a| make(vm, a);
    "join(meshes)", "one mesh from a list; same as a + b" => f |vm, [l]| { let l = vm.collect(&l)?; join(&l) };
    "copy(mesh)", "independent copy" => f |_vm, [m]| edit(&m, |m| Ok(m.clone()));
    "at(mesh, xyz=(0,0,0), rot=(0,0,0), scale=1)", "scaled, turned (degrees around x, then y, then z; 4 numbers = quaternion x y z w), then moved" => raw |vm, a| {
        let [m, p, r, s] = a.bind("at(mesh, xyz=None, rot=None, scale=None)")?; let x = placement(vm, &p, &r, &s)?; edit(&m, |m| Ok(ops::moved(m, &M4::trs(x.0, x.1, x.2)))) };
    "xform(mesh, matrix)", "moved by a 4 x 4, 3 x 4 or 3 x 3 matrix M (M @ point); a mirroring one keeps the outside out" => f |vm, [m, x]| { let x = matrix(vm, &x)?; edit(&m, |m| Ok(ops::moved(m, &x))) };
    "mirror(mesh, axis='x')", "the mirror image across the plane axis = 0 (add it to the original for both halves)" => f |_vm, [m, a]| { let mut s = [1.0, 1.0, 1.0]; s[axis(&a)?] = -1.0; edit(&m, |m| Ok(ops::moved(m, &M4::trs(V3::default(), Quat::ID, v3(s[0], s[1], s[2]))))) };
    "weld(mesh, eps=1e-6)", "merges points closer than eps metres" => f |_vm, [m, e]| { let e = fin(&e, "eps")?; edit(&m, |m| geo::weld(m, e)) };
    "split(mesh)", "list of its connected pieces, largest first" => f |_vm, [m]| {
        let (g, me) = (geo(&m)?, geo(&m)?.get()?);
        let (part, n) = geo::components(&me)?;
        let me = &*me;
        let mut l: Vec<Mesh> = base::par::map(n, |i| ops::select(me, |f| part[f] as usize == i));
        l.sort_by_key(|m| std::cmp::Reverse(m.tri.len()));
        Ok(Value::list(l.into_iter().map(|m| new(m, g.mats.borrow().clone())).collect())) };
    "subdivide(mesh, levels=1, crease=180)", "Catmull-Clark: smooth and denser; edges sharper than crease degrees stay sharp; best on quads; keeps mat, drops the rest" => f |_vm, [m, l, c]| {
        let (l, c) = (l.int("levels")?, fin(&c, "crease")?);
        if !(0..=12).contains(&l) { raise!("ValueError", "levels must be 0 to 12, got {l}"); }
        edit(&m, |m| ops::subdivide(m, l as u32, c)) };
    "smooth(mesh, iters=5, amount=0.5, keep_volume=True, mask=None)", "relaxes the surface; mask per point 0..1 (array or field) limits it" => f |vm, [m, i, a, k, w]| {
        let (i, a, k) = (count(&i, "iters", 10_000)?, fin(&a, "amount")?, vm.truth(&k)?);
        let w = if w.is_none() { None } else { Some(on_verts(vm, &m, &w, "mask")?.remove(0)) };
        edit(&m, |m| { let pos = geo::smooth(m, i as u32, a, k, w.as_deref())?; Ok(ops::follow(m, pos)) }) };
    "bevel(mesh, width, segments=2, angle=30)", "rounds the edges sharper than angle degrees" => f |_vm, [m, w, s, a]| { let (w, s, a) = (fin(&w, "width")?, count(&s, "segments", 64)?, fin(&a, "angle")?); edit(&m, |m| geo::bevel(m, w, s as u32, a)) };
    "remesh(mesh, voxel, sharp=False)", "one closed skin around everything, cells of voxel metres; keeps only mat" => f |vm, [m, v, s]| {
        let (v, keep_sharp) = (above0(&v, "voxel")?, vm.truth(&s)?);
        edit(&m, |m| ops::remat(m, vox::remesh(m, v, &vox::Remesh { keep_sharp, ..Default::default() })?)) };
    "decimate(mesh, tris=0, max_err=0, keep_border=False, low=False)", "fewer triangles: down to tris, or as far as max_err metres allow; low=True for a mesh that has few already: rims and small parts keep their shape at the cost of large smooth ones" => f |vm, [m, t, e, b, l]| {
        let o = geo::Decimate { tris: count(&t, "tris", usize::MAX >> 8)?, max_err: fin(&e, "max_err")?, keep_border: vm.truth(&b)?, even: vm.truth(&l)?, ..Default::default() };
        edit(&m, |m| Ok(geo::decimate(m, &o)?.0)) };
    "hull(mesh, verts=0)", "convex hull of a mesh or of points n x 3; verts = most points, 0 = no limit" => f |vm, [m, n]| {
        let n = match count(&n, "verts", 1 << 24)? { 0 => usize::MAX, n => n };
        let p = if m.as_host::<Geo>().is_some() { geo(&m)?.get()?.pos.clone() } else { points(vm, &m, "points")?.0 };
        Ok(new(geo::hull(&p, n)?, vec![])) };
    "orient(mesh)", "turns every piece so that its outside faces out" => f |_vm, [m]| edit(&m, |m| { let mut m = m.clone(); geo::orient(&mut m)?; Ok(m) });
    "cut(mesh, plane, cap=True)", "plane = (point, normal): keeps what lies behind it and closes the opening" => f |vm, [m, p, c]| {
        let l = vm.collect(&p)?;
        let [o, n] = &l[..] else { raise!("ValueError", "plane must be (point, normal), got {} items", l.len()) };
        let (o, n, c) = (vec(vm, o, "point")?, vec(vm, n, "normal")?, vm.truth(&c)?);
        if !(n.len() > 1e-20) { raise!("ValueError", "the normal of the plane has no length"); }
        edit(&m, |m| ops::cut(m, o, n.norm(), c)) };
    "shell(mesh, thickness)", "gives a surface thickness metres of wall, inwards" => f |_vm, [m, t]| { let t = fin(&t, "thickness")?; edit(&m, |m| Ok(ops::shell(m, t))) };
    "delete(mesh, faces)", "without the faces of a mask, a field (true in the middle of the face) or a list of numbers" => f |vm, [m, k]| { let k = faces(vm, &m, &k)?; edit(&m, |m| Ok(ops::select(m, |f| !k[f]))) };
    "pick(mesh, faces)", "only the faces of a mask, a field or a list of numbers, e.g. m.pick(k.N.z > .9)" => f |vm, [m, k]| { let k = faces(vm, &m, &k)?; edit(&m, |m| Ok(ops::select(m, |f| k[f]))) };
    "unwrap(mesh, angle=66, stretch=1.25, hide=None, px=1024, margin=4)", "sets m['uv']: charts cut at angle degrees, packed for a map of px pixels; hide = direction to the viewer that seams avoid" => f |vm, [m, a, s, h, px, mg]| {
        let hide = if h.is_none() { None } else { Some(vec(vm, &h, "hide")?) };
        let o = uv::Unwrap { angle_deg: fin(&a, "angle")?, max_stretch: fin(&s, "stretch")?, hide };
        let p = uv::Pack { size_px: count(&px, "px", 16384)? as u32, margin_px: count(&mg, "margin", 1024)? as u32, ..Default::default() };
        edit(&m, |m| {
            let (mut c, chart) = uv::unwrap(m, &o)?;
            let n = chart.iter().max().map_or(0, |c| *c as usize + 1);
            uv::pack(&mut c, &chart, &vec![1.0; n], &p)?;
            let mut m = m.clone();
            m.set("uv", Dom::Corner, 2, c.iter().flat_map(|c| [c.x, c.y]).collect());
            Ok(m)
        }) };
    "flat(mesh)", "shaded with one normal per face" => f |_vm, [m]| edit(&m, |m| { let mut m = m.clone(); let n = (0..m.tri.len()).flat_map(|f| { let n = m.cross(f).norm(); [n.x, n.y, n.z].repeat(3) }).collect(); m.set("normal", Dom::Corner, 3, n); Ok(m) });
    "smooth_shaded(mesh, deg=180, weight='both', seams=False)", "shaded smooth across edges flatter than deg; weight = what a face counts for at its points: 'both' area and corner angle, 'angle' the corner angle alone (Blender's way), 'side' the largest flat side wins, for a bevelled mesh: its sides stay flat and the bevels take the whole turn (hardened normals). seams=True: hard only where the uv is cut as well. Normals per point instead: m['normal'] = m.n" => f |vm, [m, d, w, s]| {
        let (d, seams) = (fin(&d, "deg")?, vm.truth(&s)?.then_some("uv"));
        let by = match w.as_str() { Some("both") => geo::Weigh::Both, Some("angle") => geo::Weigh::Angle, Some("side") => geo::Weigh::Side, _ => raise!("ValueError", "weight must be 'both', 'angle' or 'side'") };
        edit(&m, |m| { let n = geo::normals_by(m, d, seams, by)?; let mut m = m.clone(); m.set("normal", Dom::Corner, 3, n); Ok(m) }) };
    "displace(mesh, by)", "moves points along their normals by metres, or by vectors: an array per point or a field; a 'normal' per point turns with the surface, one per corner is dropped" => f |vm, [m, by]| {
        let d = on_verts(vm, &m, &by, "by")?;
        if d.len() == 2 { raise!("ValueError", "by must be one number or a vec3 per point, got a vec2"); }
        edit(&m, |m| {
            let n = if d.len() == 1 { ops::normals(m) } else { vec![] };
            Ok(ops::follow(m, (0..m.pos.len()).map(|i| m.pos[i] + if d.len() == 1 { n[i] * d[0][i] } else { v3(d[0][i], d[1][i], d[2][i]) }).collect()))
        }) };
    "health(mesh)", "dict: ok, tris, components, open_edges, nonmanifold_edges, flipped, degenerate, duplicate, self_intersections (within one connected piece), overlaps (pieces that pass through each other: no fault), .." => f |vm, [m]| { let h = ops::health(&*geo(&m)?.get()?); asset::from_json(vm, &h) };
};

/// a mesh with its materials as a script value
pub(crate) fn new(m: Mesh, mats: Vec<Value>) -> Value { Value::host(Geo { m: RefCell::new(Rc::new(m)), mats: RefCell::new(mats), live: RefCell::default() }) }
/// the mesh in a script value
pub(crate) fn geo(v: &Value) -> Res<&Geo> { match v.as_host::<Geo>() { Some(g) => Ok(g), None => raise!("TypeError", "expected a Mesh, not {}{}", v.type_name(), if v.as_host::<Field>().is_some() { "; k.solid(field, bounds, voxel) makes one from a signed distance" } else { "" }) } }
fn edit(v: &Value, f: impl FnOnce(&Mesh) -> base::Res<Mesh>) -> Res<Value> {
    let g = geo(v)?;
    let r = f(&*g.get()?).map_err(|e| script::Exc::new("ValueError", e.0))?;
    Ok(new(r, g.mats.borrow().clone()))
}

impl Geo {
    /// the loaded file whose materials "mat" counts through
    pub fn file(&self) -> Option<Glb> { self.mats.borrow().first()?.as_host::<Glb>().map(|g| Glb(g.0.clone())) }
    /// The mesh with everything scripts wrote into its arrays.
    pub fn get(&self) -> Res<Rc<Mesh>> {
        for (name, a) in self.live.borrow().iter() {
            let d = a.to_vec::<f32>();
            if name.is_empty() {
                let new: Vec<V3> = d.chunks_exact(3).map(|p| v3(p[0], p[1], p[2])).collect();
                if new == self.m.borrow().pos { continue; }
                if let Some(i) = new.iter().position(|p| !p.finite()) { raise!("ValueError", "point {i} of the mesh is not finite: {:?}", new[i]); }
                Rc::make_mut(&mut self.m.borrow_mut()).pos = new;
            } else if self.m.borrow().attr(name).is_some_and(|a| a.data != d) {
                let (dom, n) = { let m = self.m.borrow(); let a = m.attr(name).unwrap(); (a.dom, a.n) };
                Rc::make_mut(&mut self.m.borrow_mut()).set(name, dom, n, d);
            }
        }
        Ok(self.m.borrow().clone())
    }
    fn live(&self, name: &str, rows: usize, n: usize, d: impl FnOnce(&Mesh) -> Vec<f64>) -> Res<Value> {
        let mut l = self.live.borrow_mut();
        if let Some(a) = l.iter().find(|a| a.0 == name) { return Ok(np::array_value(a.1.clone())); }
        let a = Array::from_vec(d(&self.m.borrow()), &if n == 1 { vec![rows] } else { vec![rows, n] })?;
        l.push((name.into(), a.clone()));
        Ok(np::array_value(a))
    }
    fn write(&self, vm: &mut Vm, name: &str, v: &Value) -> Res<()> {
        self.get()?;
        self.assign(vm, name, v)?;
        self.refresh(name)
    }
    /// An array the script still holds (`v = m.v; m.v += 1`) takes the new values; one of another shape lets go.
    fn refresh(&self, name: &str) -> Res<()> {
        let mut l = self.live.borrow_mut();
        let Some(i) = l.iter().position(|a| a.0 == name) else { return Ok(()) };
        let m = self.m.borrow();
        let data = if name.is_empty() { Some(m.pos.iter().flat_map(|p| [p.x as f64, p.y as f64, p.z as f64]).collect::<Vec<_>>()) } else { m.attr(name).map(|a| a.data.iter().map(|&x| x as f64).collect()) };
        let shape = l[i].1.shape().to_vec();
        match data.filter(|d| d.len() == shape.iter().product::<usize>() && m.attr(name).is_none_or(|a| a.n == shape.get(1).copied().unwrap_or(1))) {
            Some(d) => l[i].1.assign(&Array::from_vec(d, &shape)?)?,
            None => { l.remove(i); }
        }
        Ok(())
    }
    fn assign(&self, vm: &mut Vm, name: &str, v: &Value) -> Res<()> {
        if name.is_empty() {
            let p = points(vm, v, "v")?.0;
            if p.len() != self.m.borrow().pos.len() { raise!("ValueError", "the mesh has {} points, got {}; build another one with k.mesh(v, f)", self.m.borrow().pos.len(), p.len()); }
            Rc::make_mut(&mut self.m.borrow_mut()).pos = p;
            return Ok(());
        }
        if v.is_none() { Rc::make_mut(&mut self.m.borrow_mut()).attrs.retain(|a| a.name != name); return Ok(()); }
        // numbers a script gives are of the scene it puts the mesh into
        if name == "mat" && self.file().is_some() { self.mats.borrow_mut().clear(); }
        let m = self.m.borrow().clone();
        let a = if v.as_host::<Field>().is_some() { let f = lift(vm, v, name)?; let c = field_on(vm, &m, &f)?; let n = c.len(); Attr { name: name.into(), dom: Dom::Vert, n, data: (0..m.pos.len() * n).map(|i| c[i % n][i / n]).collect() } } else { attr(vm, &m, name, v, None)? };
        drop(m);
        Rc::make_mut(&mut self.m.borrow_mut()).set(name, a.dom, a.n, a.data);
        Ok(())
    }
}

/// A polygon as triangles of its corners: a fan from the first, or, where that would leave a triangle without area or
/// turned over (points on a straight edge, a concave outline), ears cut one at a time.
fn triangles(p: &[V3]) -> Vec<[usize; 3]> {
    let n = p.len();
    let fan = || (1..n - 1).map(|k| [0, k, k + 1]).collect();
    if n == 3 { return fan(); }
    let normal = (1..n - 1).fold(V3::default(), |s, k| s + (p[k] - p[0]).cross(p[k + 1] - p[0]));
    let tiny = 1e-6 * normal.len();
    let turn = |a: usize, b: usize, c: usize| (p[b] - p[a]).cross(p[c] - p[a]).dot(normal) / normal.len().max(1e-30);
    // shortcut: ear cutting grows with the square of the corners, so huge outlines keep the fan
    if tiny <= 0.0 || n > 4096 || (1..n - 1).all(|k| turn(0, k, k + 1) > tiny) { return fan(); }
    let (mut left, mut out, mut i, mut tries): (Vec<usize>, Vec<[usize; 3]>, usize, usize) = ((0..n).collect(), vec![], 0, 0);
    while left.len() > 3 && tries < left.len() {
        let l = left.len();
        let [a, b, c] = [left[(i + l - 1) % l], left[i % l], left[(i + 1) % l]];
        let ear = turn(a, b, c) > tiny && !left.iter().any(|&q| ![a, b, c].contains(&q) && turn(a, b, q) >= -tiny && turn(b, c, q) >= -tiny && turn(c, a, q) > tiny);
        // cutting must not leave the rest on one line
        let flat = ear && left.iter().filter(|&&q| q != b).count() > 2 && { let r: Vec<usize> = left.iter().copied().filter(|&q| q != b).collect(); (1..r.len() - 1).all(|k| turn(r[0], r[k], r[k + 1]).abs() <= tiny) };
        if ear && !flat { out.push([a, b, c]); left.remove(i % l); tries = 0; } else { i += 1; tries += 1; }
    }
    // what is left of an outline that crosses itself
    out.extend((1..left.len() - 1).map(|k| [left[0], left[k], left[k + 1]]));
    out
}

/// Which domain an array belongs to follows from its rows. `poly`: polygon of each triangle and corner of each corner, while a mesh is made from polygons.
fn attr(vm: &mut Vm, m: &Mesh, name: &str, v: &Value, poly: Option<(&[u32], &[u32], usize, usize)>) -> Res<Attr> {
    if name.is_empty() { raise!("ValueError", "an attribute needs a name"); }
    let a = np::to_array(vm, v)?;
    let mut d: Vec<f32> = a.to_vec();
    let (nv, nf) = (m.pos.len(), m.tri.len());
    let sh = a.shape();
    let face_first = matches!(name, "mat" | "dens" | "full" | "chart");
    // one value for all
    if sh.is_empty() { let (dom, n) = if face_first { (Dom::Face, nf) } else { (Dom::Vert, nv) }; return Ok(Attr { name: name.into(), dom, n: 1, data: vec![d[0]; n] }); }
    let (rows, n) = if sh.len() > 1 && sh[0] == nf && sh[1] == 3 && (sh.len() == 3 || (sh.len() == 2 && name != "uv" && nf != nv && name.starts_with("corner"))) { (nf * 3, sh[2..].iter().product()) } else { (sh[0], sh[1..].iter().product::<usize>()) };
    if n == 0 || n > 16 { raise!("ValueError", "m['{name}']: 1 to 16 values per row, got shape {sh:?}"); }
    let old = m.attr(name).filter(|o| m.count(o.dom) == rows).map(|o| o.dom);
    let dom = match old {
        Some(o) => o,
        None if rows == nf && face_first => Dom::Face,
        None if rows == nv => Dom::Vert,
        None if rows == nf => Dom::Face,
        None if rows == nf * 3 => Dom::Corner,
        None => match poly {
            Some((of, _, np, _)) if rows == np => { d = of.iter().flat_map(|&p| d[p as usize * n..][..n].to_vec()).collect(); Dom::Face }
            Some((_, co, _, nc)) if rows == nc => { d = co.iter().flat_map(|&c| d[c as usize * n..][..n].to_vec()).collect(); Dom::Corner }
            _ => raise!("ValueError", "'{name}' has {rows} rows; the mesh has {nv} points, {nf} triangles and {} corners", nf * 3),
        },
    };
    if let Some(i) = d.iter().position(|x| !x.is_finite()) { raise!("ValueError", "'{name}' is not finite in row {}", i / n); }
    Ok(Attr { name: name.into(), dom, n, data: d })
}

fn make(vm: &mut Vm, a: Args) -> Res<Value> {
    let mut a = a;
    let own = |k: &str| matches!(k, "v" | "f" | "uv");
    let (kw, extra): (Vec<_>, Vec<_>) = a.kw.into_iter().partition(|k| own(&k.0));
    a.kw = kw;
    let [v, f, uv] = a.bind("mesh(v, f, uv=None)")?;
    let mut m = Mesh::new(points(vm, &v, "v")?.0, vec![]);
    if let Some(i) = m.pos.iter().position(|p| !p.finite()) { raise!("ValueError", "point {i} is not finite: {:?}", m.pos[i]); }
    // triangles as (polygon, corners); a fan from the first corner
    let (mut of, mut co, mut polys, mut corners, mut big) = (vec![], vec![], 0u32, 0u32, false);
    let nv = m.pos.len();
    let mut face = |p: &[i64]| -> Res<()> {
        if p.len() < 3 { raise!("ValueError", "face {polys} has {} points, needs 3 or more", p.len()); }
        if let Some(i) = p.iter().find(|i| **i < 0 || **i as usize >= nv) { raise!("ValueError", "face {polys} uses point {i}, but there are {nv} (0 to {})", nv as i64 - 1); }
        big |= p.len() > 3;
        let at: Vec<V3> = p.iter().map(|&i| m.pos[i as usize]).collect();
        for t in triangles(&at) { m.tri.push(t.map(|k| p[k] as u32)); of.push(polys); co.extend(t.map(|k| corners + k as u32)); }
        polys += 1; corners += p.len() as u32;
        Ok(())
    };
    let table = if let Value::List(_) | Value::Tuple(_) = f { let l = vm.collect(&f)?; let n = l.first().map(|p| vm.len(p)).transpose()?; let mut even = true; for p in &l { even &= Some(vm.len(p)?) == n; } if even && matches!(n, None | Some(3 | 4)) { None } else { Some(l) } } else { None };
    if let Some(l) = table {
        for p in l { let p = np::to_array(vm, &p)?.to_vec::<i64>(); face(&p)?; }
    } else {
        let a = np::to_array(vm, &f)?;
        let c = match *a.shape() { [_, c @ 3..=4] => c, [0] | [0, _] => 3, _ => raise!("ValueError", "f must be n x 3, n x 4 (-1 = triangle) or a list of polygons, got shape {:?}", a.shape()) };
        if a.dtype().is_float() && a.size() > 0 { raise!("TypeError", "f holds point numbers and must be whole numbers, got {}", a.dtype().name()); }
        for p in a.to_vec::<i64>().chunks_exact(c) { face(if c == 4 && p[3] == -1 { &p[..3] } else { p })?; }
    }
    if big { let p = of.iter().map(|&p| p as f32).collect(); m.set("poly", Dom::Face, 1, p); }
    let mut mats = vec![];
    let uv = (!uv.is_none()).then(|| ("uv".into(), uv));
    for (name, v) in uv.into_iter().chain(extra) {
        if &*name == "mat" { if let Some(l) = asset::mats(vm, &v)? { mats = l; continue; } }
        let at = attr(vm, &m, &name, &v, Some((&of, &co, polys as usize, corners as usize)))?;
        if &*name == "uv" && at.n != 2 { raise!("ValueError", "uv needs 2 values per row, got {}", at.n); }
        m.set(&name, at.dom, at.n, at.data);
    }
    Ok(new(m, mats))
}

/// Joins meshes and, when they carry materials, their material lists.
fn join(l: &[Value]) -> Res<Value> {
    let mut parts = vec![];
    let mut file: Option<Glb> = None;
    for v in l {
        let g = geo(v)?;
        let m = g.get()?;
        if m.tri.is_empty() && m.pos.is_empty() { continue; }
        let from = g.file();
        parts.push((m, if from.is_some() { vec![] } else { g.mats.borrow().clone() }));
        let Some(from) = from else { continue };
        if file.as_ref().is_some_and(|f| !Rc::ptr_eq(&f.0, &from.0) && f.0.borrow().s.materials != from.0.borrow().s.materials) { raise!("ValueError", "these meshes come from two files with materials of their own; put both into one scene with s.add(name, mesh), which brings the materials, and s.join the nodes, or give each m.mat = 0 first"); }
        file = Some(from);
    }
    let carried = parts.iter().filter(|p| !p.1.is_empty()).count();
    if carried != 0 && carried != parts.len() { raise!("ValueError", "one of the meshes has a material and another has none; set m.mat on all of them or on none"); }
    let poly = parts.iter().any(|p| p.0.attr("poly").is_some());
    let normal = parts.iter().all(|p| p.0.attr("normal").is_some());
    let mut mats: Vec<Value> = vec![];
    let ready: Vec<Mesh> = parts.iter().map(|(m, own)| {
        let mut m = (**m).clone();
        let n = m.tri.len();
        // normals of only some parts would read as zero vectors on the others
        if !normal { m.attrs.retain(|a| a.name != "normal"); }
        if poly && m.attr("poly").is_none() { m.set("poly", Dom::Face, 1, vec![-1.0; n]); }
        if carried > 0 {
            let to: Vec<f32> = own.iter().map(|v| mats.iter().position(|o| o.is(v)).unwrap_or_else(|| { mats.push(v.clone()); mats.len() - 1 }) as f32).collect();
            let of = m.attr("mat").map_or(vec![0.0; n], |a| a.data.clone());
            m.set("mat", Dom::Face, 1, of.iter().map(|&i| to.get(i as usize).copied().unwrap_or(0.0)).collect());
        }
        m
    }).collect();
    if let Some(f) = file { mats.push(Value::host(f)); }
    Ok(new(Mesh::concat(&ready.iter().collect::<Vec<_>>())?, mats))
}

/// points as V3 and whether it was a single one
pub(crate) fn points(vm: &mut Vm, v: &Value, what: &str) -> Res<(Vec<V3>, bool)> {
    let a = np::to_array(vm, v)?;
    let one = match *a.shape() { [3] => true, [_, 3] | [0] => false, _ => raise!("ValueError", "{what} must be n x 3, got shape {:?}", a.shape()) };
    Ok((a.to_vec::<f32>().chunks_exact(3).map(|p| v3(p[0], p[1], p[2])).collect(), one))
}
pub(crate) fn vec(vm: &mut Vm, v: &Value, what: &str) -> Res<V3> {
    let (p, one) = points(vm, v, what)?;
    if !one || !p[0].finite() { raise!("ValueError", "{what} must be 3 finite numbers"); }
    Ok(p[0])
}
pub(crate) fn count(v: &Value, what: &str, most: usize) -> Res<usize> { let n = v.int(what)?; if n < 0 || n as u64 > most as u64 { raise!("ValueError", "{what} must be 0 to {most}, got {n}") } Ok(n as usize) }
/// 'x', 'y', 'z' or 0, 1, 2
pub(crate) fn axis(v: &Value) -> Res<usize> { match (v.as_str(), v.as_i64()) { (Some("x"), _) | (_, Some(0)) => Ok(0), (Some("y"), _) | (_, Some(1)) => Ok(1), (Some("z"), _) | (_, Some(2)) => Ok(2), _ => raise!("ValueError", "axis must be 'x', 'y' or 'z'") } }
/// position, rotation and scale as scripts give them
pub(crate) fn placement(vm: &mut Vm, p: &Value, r: &Value, s: &Value) -> Res<(V3, Quat, V3)> {
    let p = if p.is_none() { V3::default() } else { vec(vm, p, "position")? };
    let r = if r.is_none() { Quat::ID } else {
        match np::to_array(vm, r)?.to_vec::<f32>()[..] {
            [x, y, z] if (x + y + z).is_finite() => { let q = |a, d: f32| Quat::axis_angle(a, d.to_radians()); q(v3(0.0, 0.0, 1.0), z) * q(v3(0.0, 1.0, 0.0), y) * q(v3(1.0, 0.0, 0.0), x) }
            [x, y, z, w] if (x * x + y * y + z * z + w * w) > 1e-12 && (x + y + z + w).is_finite() => (Quat { x, y, z, w }).norm(),
            _ => raise!("ValueError", "rot must be 3 angles in degrees or a quaternion (x, y, z, w)"),
        }
    };
    let s = match s { s if s.is_none() => v3(1.0, 1.0, 1.0), s if s.as_f64().is_some() => V3::splat(fin(s, "scale")?), s => vec(vm, s, "scale")? };
    if s.x * s.y * s.z == 0.0 { raise!("ValueError", "scale must not be 0"); }
    Ok((p, r, s))
}
fn matrix(vm: &mut Vm, v: &Value) -> Res<M4> {
    let a = np::to_array(vm, v)?;
    let (r, c) = match *a.shape() { [r @ 3..=4, c @ 3..=4] if (r, c) != (4, 3) => (r, c), _ => raise!("ValueError", "the matrix must be 4 x 4, 3 x 4 or 3 x 3, got shape {:?}", a.shape()) };
    let d: Vec<f32> = a.to_vec();
    if d.iter().any(|x| !x.is_finite()) || (r == 4 && d[12..] != [0.0, 0.0, 0.0, 1.0]) { raise!("ValueError", "the matrix must be finite and its last row 0 0 0 1"); }
    let mut m = M4::ID;
    for i in 0..3 { for j in 0..c { m.0[j][i] = d[i * c + j]; } }
    if ops::det(&m).abs() < 1e-30 { raise!("ValueError", "the matrix flattens the mesh: its determinant is 0"); }
    Ok(m)
}
fn faces(vm: &mut Vm, m: &Value, v: &Value) -> Res<Vec<bool>> {
    let g = geo(m)?.get()?;
    let n = g.tri.len();
    if let Some(f) = v.as_host::<Field>() {
        if f.0.len() != 1 { raise!("ValueError", "faces must be a single value per face, got a vec{}", f.0.len()); }
        return Ok(crate::query::at_faces(vm, &g, f)?.iter().map(|x| *x > 0.5).collect());
    }
    let a = np::to_array(vm, v)?;
    if a.dtype() == nd::DType::Bool { if a.shape() != [n] { raise!("ValueError", "the mask needs one value for each of the {n} triangles, got shape {:?}", a.shape()); } return Ok(a.to_vec::<u8>().iter().map(|b| *b != 0).collect()); }
    if a.dtype().is_float() && a.size() > 0 { raise!("TypeError", "faces must be a mask of booleans or whole numbers, not {}", a.dtype().name()); }
    let mut k = vec![false; n];
    for i in a.to_vec::<i64>() { match if i < 0 { i + n as i64 } else { i } { j if (0..n as i64).contains(&j) => k[j as usize] = true, _ => raise!("IndexError", "face {i} of a mesh with {n} triangles") } }
    Ok(k)
}

/// Runs a field with columns that `get` fetches for each input.
pub(crate) fn eval(vm: &Vm, f: &Field, n: usize, get: impl Fn(&In) -> Res<Vec<f32>>) -> Res<Vec<Vec<f32>>> {
    let prog = Program::new(&state(vm).graph.borrow(), &f.0);
    let cols = prog.inputs().iter().map(|i| match i { In::Ao { .. } => raise!("ValueError", "k.ao and k.curvature only work in materials, where the surface is traced"), i => get(i) }).collect::<Res<Vec<_>>>()?;
    Ok(run(&prog, &cols.iter().map(|c| &c[..]).collect::<Vec<_>>(), n, f.0.len()))
}
/// values of a field at the points of a mesh, by component
fn field_on(vm: &Vm, m: &Mesh, f: &Field) -> Res<Vec<Vec<f32>>> {
    let n = std::cell::OnceCell::new();
    eval(vm, f, m.pos.len(), |i| Ok(match i {
        In::P(c) => m.pos.iter().map(|p| p[*c as usize]).collect(),
        In::N(c) => n.get_or_init(|| ops::normals(m)).iter().map(|p| p[*c as usize]).collect(),
        In::Uv(c) => ops::per_vert(m, "uv", *c as usize)?,
        In::Attr(a, c) => ops::per_vert(m, a, *c as usize)?,
        _ => vec![0.0],
    }))
}
/// a field, an array with a row per point or one value, as components
fn on_verts(vm: &mut Vm, m: &Value, v: &Value, what: &str) -> Res<Vec<Vec<f32>>> {
    let m = geo(m)?.get()?;
    if v.as_host::<Field>().is_some() { let f = lift(vm, v, what)?; return field_on(vm, &m, &f); }
    let a = np::to_array(vm, v)?;
    let n = m.pos.len();
    let d: Vec<f32> = a.to_vec();
    if d.iter().any(|x| !x.is_finite()) { raise!("ValueError", "{what} holds a value that is not finite"); }
    match *a.shape() { [] => Ok(vec![vec![d[0]; n]]), [r] if r == n => Ok(vec![d]), [r, c @ 1..=3] if r == n => Ok(crate::field::columns(&a, c)), _ => raise!("ValueError", "{what} needs one row for each of the {n} points, got shape {:?}", a.shape()) }
}
fn table(p: &[V3]) -> Res<Value> { fixed(p.iter().flat_map(|p| [p.x as f64, p.y as f64, p.z as f64]).collect(), &[p.len(), 3]) }
/// An array that cannot be written to: it is computed, so a change would be lost without a word.
fn fixed<T: nd::El>(d: Vec<T>, shape: &[usize]) -> Res<Value> { Ok(np::array_value(Array::from_vec(d, shape)?.broadcast_to(shape)?)) }

const PROPS: [&str; 10] = ["v", "f", "n", "fn", "centers", "area", "bounds", "volume", "mat", "attrs"];
impl Host for Geo {
    fn type_name(&self) -> &str { "Mesh" }
    fn repr(&self) -> String { let m = self.m.borrow(); let (a, b) = m.bounds(); let s = b - a; format!("<Mesh {} points, {} tris, {:.3} x {:.3} x {:.3} m{}>", m.pos.len(), m.tri.len(), s.x, s.y, s.z, m.attrs.iter().filter(|a| a.name != "poly").map(|a| format!(", {}", a.name)).collect::<String>()) }
    fn getattr(&self, me: &Value, _vm: &mut Vm, name: &str) -> Res<Value> {
        if !PROPS.contains(&name) { return bound(API, me, name).ok_or_else(|| self.no_attr(name)); }
        let m = self.get()?;
        match name {
            "v" => self.live("", m.pos.len(), 3, |m| m.pos.iter().flat_map(|p| [p.x as f64, p.y as f64, p.z as f64]).collect()),
            "f" => fixed(m.tri.iter().flatten().map(|&i| i as i64).collect(), &[m.tri.len(), 3]),
            "n" => table(&ops::normals(&m)),
            "fn" => table(&(0..m.tri.len()).map(|f| m.cross(f).norm()).collect::<Vec<_>>()),
            "centers" => table(&(0..m.tri.len()).map(|f| { let [a, b, c] = m.corners(f); (a + b + c) / 3.0 }).collect::<Vec<_>>()),
            "area" => Ok(Value::Float(ops::area(&m))),
            // names that m[name] takes
            "attrs" => Ok(Value::list(m.attrs.iter().filter(|a| a.name != "poly").map(|a| Value::str(&a.name)).collect())),
            "volume" => Ok(Value::Float(ops::volume(&m))),
            "bounds" => { let (a, b) = m.bounds(); if m.pos.is_empty() { raise!("ValueError", "an empty mesh has no bounds"); } table(&[a, b]) }
            _ => { let l = self.mats.borrow(); if l.is_empty() || self.file().is_some() { drop(l); fixed(m.attr("mat").map_or(vec![0i64; m.tri.len()], |a| a.data.iter().map(|&x| x as i64).collect()), &[m.tri.len()]) } else if l.len() == 1 { Ok(l[0].clone()) } else { Ok(Value::list(l.clone())) } }
        }
    }
    fn setattr(&self, _me: &Value, vm: &mut Vm, name: &str, v: Value) -> Res<()> {
        match name {
            "v" => self.write(vm, "", &v),
            "mat" => { if let Some(l) = asset::mats(vm, &v)? { if l.len() == 1 { self.write(vm, "mat", &Value::None)?; } *self.mats.borrow_mut() = l; Ok(()) } else { self.write(vm, "mat", &v) } }
            _ => raise!("AttributeError", "cannot set .{name}; a mesh takes .v, .mat and m['name'] for attributes"),
        }
    }
    fn method(&self, me: &Value, vm: &mut Vm, name: &str, a: Args) -> Res<Value> {
        if matches!(name, "mesh" | "join") { return Err(self.no_attr(name)); }
        method(API, me, vm, name, a).unwrap_or_else(|| Err(self.no_attr(name)))
    }
    fn index(&self, _me: &Value, _vm: &mut Vm, key: &Value) -> Res<Value> {
        let Some(name) = key.as_str() else { raise!("TypeError", "a mesh is indexed by attribute name: m['uv']; for faces use m.pick(mask)") };
        let m = self.get()?;
        let Some(a) = m.attr(name) else { raise!("KeyError", "the mesh has no attribute '{name}'{}", script::suggest(name, m.attrs.iter().map(|a| &a.name[..]), true)) };
        self.live(name, m.count(a.dom), a.n, |_| a.data.iter().map(|&x| x as f64).collect())
    }
    fn set_index(&self, _me: &Value, vm: &mut Vm, key: &Value, v: Value) -> Res<()> {
        let Some(name) = key.as_str().filter(|n| !n.is_empty()) else { raise!("TypeError", "a mesh is indexed by attribute name: m['uv'] = array") };
        self.write(vm, name, &v)
    }
    fn contains(&self, _me: &Value, _vm: &mut Vm, v: &Value) -> Res<bool> { Ok(v.as_str().is_some_and(|n| self.m.borrow().attr(n).is_some())) }
    fn binop(&self, me: &Value, _vm: &mut Vm, op: Op, other: &Value, swapped: bool) -> Res<Option<Value>> {
        if op != Op::Add { return Ok(None); }
        // sum(meshes) starts at 0
        if let Value::Int(0) = other { return Ok(Some(me.clone())); }
        if other.as_host::<Geo>().is_none() { return Ok(None); }
        join(&if swapped { [other.clone(), me.clone()] } else { [me.clone(), other.clone()] }).map(Some)
    }
    fn truth(&self) -> Res<bool> { Ok(!self.m.borrow().tri.is_empty()) }
    fn dir(&self) -> Vec<&str> { PROPS.into_iter().chain(API.iter().map(|e| e.name()).filter(|n| !matches!(*n, "mesh" | "join"))).collect() }
}
