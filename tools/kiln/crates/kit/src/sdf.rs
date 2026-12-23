//! Solids as signed distances: fields that are negative inside. Shapes, blends, bent space, and the mesh around one.
use crate::field::{above0, fin, lift, scalar, vec3, Field};
use crate::table::{api, method, Entry};
use crate::{mesh, raise, state};
use ::field::{Graph, Id, Id3, In, Op, Program};
use base::V3;
use script::{Args, Res, Value, Vm};

pub(crate) const API: &[Entry] = api! {
    "sd_sphere(p, r)", "ball of radius r around the origin; move it with p - (x, y, z)" => f |vm, [p, r]| { let (p, r) = (vec3(vm, &p, "p")?, scalar(vm, &r, "r")?); go(vm, |g| g.sphere(p, r)) };
    "sd_box(p, half, r=0)", "box with half sizes half, edges rounded by r" => f |vm, [p, h, r]| { let (p, h, r) = (vec3(vm, &p, "p")?, vec3(vm, &h, "half")?, scalar(vm, &r, "r")?); go(vm, |g| g.round_box(p, h, r)) };
    "sd_capsule(p, a, b, r)", "everything within r of the line from a to b" => f |vm, [p, a, b, r]| { let (p, a, b, r) = (vec3(vm, &p, "p")?, vec3(vm, &a, "a")?, vec3(vm, &b, "b")?, scalar(vm, &r, "r")?); go(vm, |g| g.capsule(p, a, b, r)) };
    "sd_cyl(p, r, half)", "cylinder along z from -half to half" => f |vm, [p, r, h]| { let (p, r, h) = (vec3(vm, &p, "p")?, scalar(vm, &r, "r")?, scalar(vm, &h, "half")?); go(vm, |g| g.cylinder(p, r, h)) };
    "sd_torus(p, ring, r)", "ring around z: radius of its centre line, radius of the tube" => f |vm, [p, a, r]| { let (p, a, r) = (vec3(vm, &p, "p")?, scalar(vm, &a, "ring")?, scalar(vm, &r, "r")?); go(vm, |g| g.torus(p, a, r)) };
    "sd_path(p, points, r, closed=False)", "round tube along points; r one number or one per point" => f |vm, [p, l, r, c]| {
        let (p, l, c) = (vec3(vm, &p, "p")?, mesh::points(vm, &l, "points")?.0, vm.truth(&c)?);
        if l.len() < 2 || l.len() > 2000 || l.iter().any(|p| !p.finite()) { raise!("ValueError", "points must be 2 to 2000 finite rows, got {}", l.len()); }
        let r = np::to_array(vm, &r)?.to_vec::<f32>();
        if (r.len() != 1 && r.len() != l.len()) || r.iter().any(|r| !r.is_finite()) { raise!("ValueError", "r must be one number or one for each of the {} points, got {}", l.len(), r.len()); }
        go(vm, |g| {
            let at = |i: usize| (l[i % l.len()], r[if r.len() == 1 { 0 } else { i % l.len() }]);
            let mut d: Vec<Id> = (0..if c { l.len() } else { l.len() - 1 }).map(|i| segment(g, p, at(i), at(i + 1))).collect();
            // as a balanced tree, so that long paths stay cheap to schedule
            while d.len() > 1 { d = d.chunks(2).map(|c| if let [a, b] = *c { g.min(a, b) } else { c[0] }).collect(); }
            d[0]
        }) };
    "union(a, b, blend=0)", "both solids together, melted over blend metres" => f |vm, [a, b, k]| pair(vm, [a, b, k], |g, a, b, k| g.smin(a, b, k), |g, a, b| g.min(a, b));
    "both(a, b, blend=0)", "only where the solids overlap" => f |vm, [a, b, k]| pair(vm, [a, b, k], |g, a, b, k| g.smax(a, b, k), |g, a, b| g.max(a, b));
    "cut(a, b, blend=0)", "solid a without solid b; with a mesh it is mesh.cut(plane)" => raw |vm, a| {
        if let Some(r) = on_mesh(vm, "cut", &a) { return r; }
        let [a, b, k] = a.bind("cut(a, b, blend=0)")?;
        let b = lift(vm, &b, "b")?;
        let b = Value::host(Field(with(vm, |g| b.0.iter().map(|&b| g.op(Op::Neg, &[b])).collect())));
        pair(vm, [a, b, k], |g, a, b, k| g.smax(a, b, k), |g, a, b| g.max(a, b)) };
    "twist(p, rate)", "space turned around z by rate degrees per metre" => f |vm, [p, r]| { let (p, r) = (vec3(vm, &p, "p")?, fin(&r, "rate")?.to_radians()); go3(vm, |g| { let r = g.konst(r); g.twist(p, r) }) };
    "bend(p, rate)", "space whose x axis curves up (towards z) by rate degrees per metre" => f |vm, [p, r]| {
        let (p, r) = (vec3(vm, &p, "p")?, fin(&r, "rate")?.to_radians());
        if r == 0.0 { return go3(vm, |_| p); }
        go3(vm, |g| {
            // distance from the centre of the circle and the way along it
            let (big, sign, len) = (g.konst(1.0 / r.abs()), g.konst(r.signum()), g.konst(1.0 / r.abs()));
            let up = g.mul(p[2], sign);
            let down = g.sub(big, up);
            let (a, l) = (g.op(Op::Atan2, &[p[0], down]), g.len2(p[0], down));
            let z = g.sub(big, l);
            [g.mul(a, len), p[1], g.mul(z, sign)]
        }) };
    "repeat(p, cell)", "space that repeats every cell metres (number or one per axis, 0 = that axis does not repeat), centred on the origin" => f |vm, [p, c]| {
        let p = vec3(vm, &p, "p")?;
        let c = crate::field::numbers(vm, &c, "cell")?;
        if c.iter().any(|c| !(*c >= 0.0 && c.is_finite())) || c.len() == 2 { raise!("ValueError", "cell must be one number or three, 0 or more, got {c:?}"); }
        go3(vm, |g| [0, 1, 2].map(|k| { let s = c[if c.len() == 1 { 0 } else { k }]; if s == 0.0 { return p[k]; } let (w, s) = (g.konst(1.0 / s), g.konst(s)); let q = g.mul(p[k], w); let q = g.op(Op::Round, &[q]); let q = g.mul(q, s); g.sub(p[k], q) })) };
    "mirror(p, axis='x')", "space whose negative side of the axis shows the positive one; with a mesh it is mesh.mirror(axis)" => raw |vm, a| {
        if let Some(r) = on_mesh(vm, "mirror", &a) { return r; }
        let [p, a] = a.bind("mirror(p, axis='x')")?;
        let (mut p, a) = (vec3(vm, &p, "p")?, mesh::axis(&a)?);
        go3(vm, |g| { p[a] = g.op(Op::Abs, &[p[a]]); p }) };
    "solid(field, bounds, voxel, sharp=True)", "mesh of the surface where the field is 0 inside bounds = (low corner, high corner), detail down to voxel metres" => f |vm, [f, b, v, s]| {
        let f = scalar(vm, &f, "field")?;
        let (b, _) = mesh::points(vm, &b, "bounds")?;
        let [lo, hi] = b[..] else { raise!("ValueError", "bounds must be (low corner, high corner)") };
        let (v, keep_sharp) = (above0(&v, "voxel")?, vm.truth(&s)?);
        let prog = Program::new(&state(vm).graph.borrow(), &[f]);
        let axes = prog.inputs().iter().map(|i| match i { In::P(c) => Ok(*c as usize), i => raise!("ValueError", "a solid can only depend on k.P, this one reads {}", match i { In::N(_) => "k.N", In::Uv(_) => "k.UV", In::Ao { .. } => "k.ao", In::Attr(a, _) => a, _ => "the time" }) }).collect::<Res<Vec<_>>>()?;
        let m = vox::mesh_field_with((lo, hi), v, &vox::Remesh { keep_sharp, fill_inside: false, ..Default::default() }, &|p: &[V3], out: &mut [f32]| {
            let cols: Vec<Vec<f32>> = axes.iter().map(|&c| p.iter().map(|p| p[c]).collect()).collect();
            prog.eval(&cols.iter().map(|c| &c[..]).collect::<Vec<_>>(), p.len(), &mut [out]);
        })?;
        Ok(mesh::new(m, vec![])) };
};

fn with<T>(vm: &Vm, f: impl FnOnce(&mut Graph) -> T) -> T { f(&mut state(vm).graph.borrow_mut()) }
fn go(vm: &Vm, f: impl FnOnce(&mut Graph) -> Id) -> Res<Value> { Ok(Value::host(Field(vec![with(vm, f)]))) }
fn go3(vm: &Vm, f: impl FnOnce(&mut Graph) -> Id3) -> Res<Value> { Ok(Value::host(Field(with(vm, f).to_vec()))) }
fn on_mesh(vm: &mut Vm, name: &str, a: &Args) -> Option<Res<Value>> {
    let mut a = Args { pos: a.pos.clone(), kw: a.kw.clone() };
    // the mesh op documents its first argument as `mesh`, so it may come by that name
    if a.pos.is_empty() { let i = a.kw.iter().position(|k| &*k.0 == "mesh")?; a.pos.push(a.kw.remove(i).1); }
    let m = a.pos.first().filter(|m| m.as_host::<mesh::Geo>().is_some())?.clone();
    a.pos.remove(0);
    method(mesh::API, &m, vm, name, a)
}
fn pair(vm: &mut Vm, [a, b, k]: [Value; 3], soft: fn(&mut Graph, Id, Id, Id) -> Id, hard: fn(&mut Graph, Id, Id) -> Id) -> Res<Value> {
    for (v, n) in [(&a, "a"), (&b, "b")] { if v.as_host::<mesh::Geo>().is_some() { raise!("TypeError", "{n} is a Mesh; solids are fields of signed distance, joined with k.solid at the end (meshes join with +, and .remesh(voxel) melts them)"); } }
    let (a, b, k) = (scalar(vm, &a, "a")?, scalar(vm, &b, "b")?, scalar(vm, &k, "blend")?);
    go(vm, |g| if g.as_const(k).is_some_and(|k| k <= 0.0) { hard(g, a, b) } else { soft(g, a, b, k) })
}
/// a capsule whose radius runs from one end to the other
fn segment(g: &mut Graph, p: Id3, (a, ra): (V3, f32), (b, rb): (V3, f32)) -> Id {
    let d = b - a;
    let (o, w, ba) = (g.konst3(a), g.konst3(d * (1.0 / d.dot(d).max(1e-20))), g.konst3(d));
    let pa = g.sub3(p, o);
    let h = g.dot(pa, w);
    let h = g.clamp(h, 0.0, 1.0);
    let along = ba.map(|c| g.mul(c, h));
    let q = g.sub3(pa, along);
    let (r, dr) = (g.konst(ra), g.konst(rb - ra));
    let r = g.op(Op::MulAdd, &[h, dr, r]);
    g.sphere(q, r)
}
