//! Questions to a mesh, answered for whole arrays at once: rays, nearest points, inside, and scattering.
use crate::field::{fin, lift, Field};
use crate::mesh::{count, eval, geo, points};
use crate::table::{api, bound, method, Entry};
use crate::{ops, raise, state};
use ::field::In;
use base::{par, Dom, Mesh, V3};
use bvh::{Bvh, Ray};
use nd::Array;
use script::{Args, Host, Res, Value, Vm};
use std::collections::HashMap;

pub(crate) struct Query(Bvh);

pub(crate) const API: &[Entry] = api! {
    "query(mesh)", "prepares a mesh for q.hit, q.blocked, q.nearest and q.inside" => f |_vm, [m]| { let m = geo(&m)?.get()?; Ok(Value::host(Query(Bvh::new(&m.pos, &m.tri)))) };
    "scatter(mesh, n=None, density=None, mask=None, gap=0, seed=0)", "random spots on the surface as (points, normals, faces): n of them or density per square metre; mask 0..1 (field, per point or per face) thins them out; gap = least distance" => f |vm, [m, n, d, k, g, s]| scatter(vm, [m, n, d, k, g, s]);
};
pub(crate) const METHODS: &[Entry] = api! {
    "hit(q, o, d, far=1e30)", "first surface along rays from o in direction d: (distance in lengths of d, face, point); inf and -1 for a miss" => f |vm, [q, o, d, far]| {
        let (r, one) = rays(vm, &o, &d, &far)?;
        let mut h = vec![None; r.len()];
        tree(&q)?.hit_n(&r, &mut h);
        let t = h.iter().map(|h| h.map_or(f64::INFINITY, |h| h.t as f64)).collect();
        let p: Vec<V3> = h.iter().zip(&r).map(|(h, r)| h.map_or(V3::splat(f32::NAN), |h| r.o + r.d * h.t)).collect();
        answer(t, h.iter().map(|h| h.map_or(-1, |h| h.tri as i64)).collect(), &p, one) };
    "blocked(q, o, d, far=1e30)", "whether anything lies on the ray before far lengths of d" => f |vm, [q, o, d, far]| {
        let (r, one) = rays(vm, &o, &d, &far)?;
        let mut h = vec![false; r.len()];
        tree(&q)?.blocked_n(&r, &mut h);
        column(h, one) };
    "nearest(q, p)", "closest surface point: (distance, face, point)" => f |vm, [q, p]| {
        let ((p, one), t) = (points(vm, &p, "p")?, tree(&q)?);
        finite(&p, "p")?;
        if t.bounds().0.x > t.bounds().1.x { raise!("ValueError", "the mesh has no triangles"); }
        let r = par::map(p.len(), |i| t.nearest(p[i], f32::INFINITY));
        answer(r.iter().map(|r| r.map_or(f64::INFINITY, |r| r.d as f64)).collect(), r.iter().map(|r| r.map_or(-1, |r| r.tri as i64)).collect(), &r.iter().map(|r| r.map_or(V3::splat(f32::NAN), |r| r.p)).collect::<Vec<_>>(), one) };
    "inside(q, p)", "whether points lie inside the solid; small holes do not matter" => f |vm, [q, p]| { let ((p, one), t) = (points(vm, &p, "p")?, tree(&q)?); finite(&p, "p")?; column(par::map(p.len(), |i| t.winding(p[i]) > 0.5), one) };
};

fn tree(v: &Value) -> Res<&Bvh> { Ok(&v.as_host::<Query>().expect("a method of queries").0) }
fn finite(p: &[V3], what: &str) -> Res<()> { if let Some(i) = p.iter().position(|p| !p.finite()) { raise!("ValueError", "{what} is not finite in row {i}") } Ok(()) }
fn rays(vm: &mut Vm, o: &Value, d: &Value, far: &Value) -> Res<(Vec<Ray>, bool)> {
    let ((o, a), (d, b)) = (points(vm, o, "o")?, points(vm, d, "d")?);
    finite(&o, "o")?;
    finite(&d, "d")?;
    if !a && !b && o.len() != d.len() { raise!("ValueError", "{} origins but {} directions; give as many, or one for all", o.len(), d.len()); }
    let far = far.num("far")? as f32;
    let n = if a { d.len() } else { o.len() };
    Ok(((0..n).map(|i| Ray { o: o[if a { 0 } else { i }], d: d[if b { 0 } else { i }], tmin: 0.0, tmax: far }).collect(), a && b))
}
fn column<T: nd::El>(v: Vec<T>, one: bool) -> Res<Value> { let n = [v.len()]; Ok(np::value(Array::from_vec(v, if one { &[] } else { &n })?)) }
fn spots(p: &[V3], one: bool) -> Res<Value> { let n = [p.len(), 3]; Ok(np::array_value(Array::from_vec(p.iter().flat_map(|p| [p.x as f64, p.y as f64, p.z as f64]).collect(), if one { &n[1..] } else { &n })?)) }
fn answer(d: Vec<f64>, f: Vec<i64>, p: &[V3], one: bool) -> Res<Value> { Ok(Value::tuple(vec![column(d, one)?, column(f, one)?, spots(p, one)?])) }

impl Host for Query {
    fn type_name(&self) -> &str { "Query" }
    fn repr(&self) -> String { "<Query>".into() }
    fn getattr(&self, me: &Value, _vm: &mut Vm, name: &str) -> Res<Value> { bound(METHODS, me, name).ok_or_else(|| self.no_attr(name)) }
    fn method(&self, me: &Value, vm: &mut Vm, name: &str, a: Args) -> Res<Value> { method(METHODS, me, vm, name, a).unwrap_or_else(|| Err(self.no_attr(name))) }
    fn dir(&self) -> Vec<&str> { METHODS.iter().map(|e| e.name()).collect() }
}

/// splitmix64 as numbers in 0..1
struct Dice(u64);
impl Dice {
    fn roll(&mut self) -> f64 {
        self.0 = self.0.wrapping_add(0x9e3779b97f4a7c15);
        let z = (self.0 ^ (self.0 >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
        let z = (z ^ (z >> 27)).wrapping_mul(0x94d049bb133111eb);
        ((z ^ (z >> 31)) >> 11) as f64 / (1u64 << 53) as f64
    }
}

fn scatter(vm: &mut Vm, [mv, n, d, k, g, s]: [Value; 6]) -> Res<Value> {
    let m = geo(&mv)?.get()?;
    let mut sum = 0.0;
    let area: Vec<f64> = (0..m.tri.len()).map(|f| { sum += m.cross(f).len() as f64 * 0.5; sum }).collect();
    if !(sum > 0.0) { raise!("ValueError", "the mesh has no area to scatter on"); }
    const MOST: usize = 4_000_000;
    // with a density the mask lowers the number, with n it only says where
    let (want, tries) = match (n.is_none(), d.is_none()) {
        (false, true) => (count(&n, "n", MOST)?, 64),
        (true, false) => { let w = fin(&d, "density")? as f64 * sum; if !(0.0..=MOST as f64).contains(&w) { raise!("ValueError", "density {} on {sum:.3} square metres gives {w:.0} spots; 0 to {MOST} are possible", fin(&d, "density")?); } (w.round() as usize, 1) }
        _ => raise!("TypeError", "k.scatter needs either n or density"),
    };
    let gap = fin(&g, "gap")?.max(0.0);
    let mut dice = Dice(s.int("seed")? as u64);
    let nrm = shading(&m)?;
    let field = if k.as_host::<Field>().is_some() { let f = lift(vm, &k, "mask")?; if f.0.len() != 1 { raise!("ValueError", "mask must be a single value per point, got a vec{}", f.0.len()); } Some(f) } else { None };
    let table = if k.is_none() || field.is_some() { None } else { let a = np::to_array(vm, &k)?; if a.ndim() != 1 || (a.size() != m.pos.len() && a.size() != m.tri.len()) { raise!("ValueError", "mask must have a value per point ({}) or per face ({}), got shape {:?}", m.pos.len(), m.tri.len(), a.shape()); } Some(a.to_vec::<f32>()) };
    let (mut out, mut faces): (Vec<(V3, V3)>, Vec<i64>) = (vec![], vec![]);
    let mut near: HashMap<[i32; 3], Vec<u32>> = HashMap::new();
    let cell = |p: V3| [p.x, p.y, p.z].map(|c| (c / gap).floor() as i32);
    for _ in 0..tries {
        if out.len() >= want { break; }
        let batch: Vec<Spot> = (0..if tries == 1 { want } else { want.max(64) }).map(|_| {
            let at = dice.roll() * sum;
            let f = area.partition_point(|a| *a <= at).min(area.len() - 1);
            let (r, u) = (dice.roll().sqrt() as f32, dice.roll() as f32);
            (f, [1.0 - r, r * (1.0 - u), r * u], dice.roll())
        }).collect();
        let spot: Vec<(V3, V3)> = batch.iter().map(|b| place(&m, &nrm, b)).collect();
        let chance: Option<Vec<f32>> = match (&field, &table) {
            (Some(f), _) => Some(at_spots(vm, &m, f, &batch, &spot)?),
            (_, Some(t)) => Some(batch.iter().map(|b| if t.len() == m.pos.len() { (0..3).map(|k| t[m.tri[b.0][k] as usize] * b.1[k]).sum() } else { t[b.0] }).collect()),
            _ => None,
        };
        for (i, b) in batch.iter().enumerate() {
            if out.len() >= want { break; }
            if chance.as_ref().is_some_and(|c| !(b.2 < c[i] as f64)) { continue; }
            let p = spot[i].0;
            if gap > 0.0 {
                let c = cell(p);
                let close = (0..27).any(|j| near.get(&[c[0].saturating_add(j % 3 - 1), c[1].saturating_add(j / 3 % 3 - 1), c[2].saturating_add(j / 9 - 1)]).is_some_and(|l| l.iter().any(|&o| (out[o as usize].0 - p).len() < gap)));
                if close { continue; }
                near.entry(c).or_default().push(out.len() as u32);
            }
            out.push(spot[i]);
            faces.push(b.0 as i64);
        }
        vm.tick(want as u64)?;
    }
    if tries > 1 && out.len() < want { state(vm).warn(&format!("k.scatter found room for {} of {want} spots; lower n or gap, or widen the mask", out.len())); }
    Ok(Value::tuple(vec![spots(&out.iter().map(|o| o.0).collect::<Vec<_>>(), false)?, spots(&out.iter().map(|o| o.1).collect::<Vec<_>>(), false)?, column(faces, false)?]))
}
/// a face, the weights of its corners, and a die for the mask
type Spot = (usize, [f32; 3], f64);
/// normals per corner as the surface is seen: the stored ones, or smooth across flat edges only
fn shading(m: &Mesh) -> Res<Vec<V3>> {
    let n = match m.attr("normal") { Some(a) if a.dom == Dom::Corner && a.n == 3 => a.data.clone(), _ => geo::normals(m, 40.0, None)? };
    Ok(n.chunks_exact(3).map(|n| V3 { x: n[0], y: n[1], z: n[2] }).collect())
}
fn place(m: &Mesh, nrm: &[V3], (f, w, _): &Spot) -> (V3, V3) {
    let (p, n) = (m.corners(*f), &nrm[f * 3..]);
    (p[0] * w[0] + p[1] * w[1] + p[2] * w[2], (n[0] * w[0] + n[1] * w[1] + n[2] * w[2]).norm())
}
fn at_spots(vm: &Vm, m: &Mesh, f: &Field, at: &[Spot], spot: &[(V3, V3)]) -> Res<Vec<f32>> {
    Ok(eval(vm, f, at.len(), |i| Ok(match i {
        In::P(c) => spot.iter().map(|s| s.0[*c as usize]).collect(),
        In::N(c) => spot.iter().map(|s| s.1[*c as usize]).collect(),
        In::Uv(c) => values(m, "uv", *c as usize, at)?,
        In::Attr(a, c) => values(m, a, *c as usize, at)?,
        _ => vec![0.0],
    }))?.remove(0))
}
/// a single-valued field in the middle of every face
pub(crate) fn at_faces(vm: &Vm, m: &Mesh, f: &Field) -> Res<Vec<f32>> {
    let nrm = shading(m)?;
    let at: Vec<Spot> = (0..m.tri.len()).map(|f| (f, [1.0 / 3.0; 3], 0.0)).collect();
    let spot: Vec<_> = at.iter().map(|s| place(m, &nrm, s)).collect();
    at_spots(vm, m, f, &at, &spot)
}
fn values(m: &Mesh, name: &str, c: usize, at: &[Spot]) -> Res<Vec<f32>> {
    let Some(a) = m.attr(name).filter(|a| c < a.n) else { ops::per_vert(m, name, c)?; unreachable!("the line above fails for the same reasons") };
    Ok(at.iter().map(|(f, w, _)| (0..3).map(|k| w[k] * a.data[match a.dom { Dom::Vert => m.tri[*f][k] as usize, Dom::Face => *f, Dom::Corner => f * 3 + k } * a.n + c]).sum()).collect())
}
