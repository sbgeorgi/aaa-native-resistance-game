use crate::{adapt::tangled, *};
use base::{par, v3};
use std::collections::HashMap;
use std::sync::atomic::{AtomicUsize, Ordering::Relaxed};

pub const SHARP: Remesh = Remesh { adaptivity: 0.0, keep_sharp: true, fill_inside: true };

pub fn boxy(lo: V3, hi: V3) -> Mesh {
    let pos = (0..8).map(|i| v3([lo.x, hi.x][i & 1], [lo.y, hi.y][i >> 1 & 1], [lo.z, hi.z][i >> 2])).collect();
    let q = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]];
    Mesh::new(pos, q.iter().flat_map(|q| [[q[0], q[1], q[2]], [q[0], q[2], q[3]]]).collect())
}
pub fn cube(c: V3, h: f32) -> Mesh { boxy(c - V3::splat(h), c + V3::splat(h)) }
pub fn ball(c: V3, r: f32, n: u32) -> Mesh {
    let mut pos = vec![c - v3(0.0, 0.0, r)];
    for i in 1..n { for j in 0..2 * n {
        let (a, b) = (i as f32 / n as f32 * std::f32::consts::PI, j as f32 / n as f32 * std::f32::consts::PI);
        pos.push(c + v3(a.sin() * b.cos(), a.sin() * b.sin(), -a.cos()) * r);
    } }
    pos.push(c + v3(0.0, 0.0, r));
    let (at, top) = (|i: u32, j: u32| 1 + (i - 1) * 2 * n + j % (2 * n), pos.len() as u32 - 1);
    let mut tri = vec![];
    for j in 0..2 * n {
        tri.push([0, at(1, j + 1), at(1, j)]);
        for i in 1..n - 1 { tri.push([at(i, j), at(i, j + 1), at(i + 1, j + 1)]); tri.push([at(i, j), at(i + 1, j + 1), at(i + 1, j)]); }
        tri.push([at(n - 1, j), at(n - 1, j + 1), top]);
    }
    Mesh::new(pos, tri)
}
pub fn flip(mut m: Mesh) -> Mesh { for t in &mut m.tri { t.swap(0, 1); } m }
pub fn join(p: &[&Mesh]) -> Mesh { Mesh::concat(p).unwrap() }
pub fn volume(m: &Mesh) -> f32 { (0..m.tri.len()).map(|f| { let [a, b, c] = m.corners(f); a.cross(b).dot(c) as f64 / 6.0 }).sum::<f64>() as f32 }
pub fn shells(m: &Mesh) -> usize {
    let mut uf = util::Uf::new(m.pos.len());
    for t in &m.tri { uf.join(t[0], t[1]); uf.join(t[0], t[2]); }
    (0..m.pos.len() as u32).filter(|&v| uf.find(v) == v).count()
}
/// every directed edge once and its reverse once, one fan per vertex, no loose vertex
pub fn solid(m: &Mesh) {
    m.check().unwrap();
    let mut e = HashMap::new();
    for t in &m.tri { for k in 0..3 { *e.entry((t[k], t[(k + 1) % 3])).or_insert(0) += 1; } }
    assert!(!e.is_empty());
    for (&(a, b), &n) in &e { assert!(n == 1 && a != b && e.get(&(b, a)) == Some(&1), "edge {a} {b}: used {n} times"); }
    assert!(tangled(&m.tri, m.pos.len()).is_empty());
    let mut used = vec![false; m.pos.len()];
    for t in &m.tri { for &v in t { used[v as usize] = true; } }
    assert!(used.iter().all(|&u| u));
}
/// edges whose two triangles lie back to back
pub fn folds(m: &Mesh) -> usize {
    let mut e = HashMap::new();
    for (f, t) in m.tri.iter().enumerate() { for k in 0..3 { e.insert((t[k], t[(k + 1) % 3]), m.cross(f).norm()); } }
    e.iter().filter(|(k, n)| n.dot(e[&(k.1, k.0)]) < -0.9).count() / 2
}
pub fn near(a: f32, b: f32, tol: f32) { assert!((a - b).abs() <= tol, "{a} is not {b} within {tol}"); }
pub fn box_dist(p: V3, h: f32) -> f32 { let q = p.abs() - V3::splat(h); q.max(V3::splat(0.0)).len() + q.max_el().min(0.0) }

#[test]
fn sharp_box_is_exact() {
    for (h, v) in [(0.5, 0.1), (0.53, 0.07)] {
        let m = remesh(&cube(V3::default(), h), v, &SHARP).unwrap();
        solid(&m);
        near(volume(&m), 8.0 * h * h * h, 0.004);
        for p in &m.pos { assert!(box_dist(*p, h).abs() < v * 0.01, "{p:?}"); }
        assert!(m.pos.iter().any(|p| (*p - V3::splat(h)).len() < v * 0.02));
        // the crease is one straight line: no triangle cuts across it
        for f in 0..m.tri.len() { assert!(m.cross(f).norm().abs().max_el() > 0.99); }
    }
}
#[test]
fn round_box_is_mirrored() {
    let m = remesh(&cube(V3::default(), 0.5), 0.1, &Remesh::default()).unwrap();
    solid(&m);
    near(volume(&m), 1.0, 0.03);
    let has: std::collections::HashSet<_> = m.pos.iter().map(|p| [p.x, p.y, p.z].map(|v| (v * 1e4).round() as i32)).collect();
    assert!(has.iter().all(|p| has.contains(&[-p[0], p[1], p[2]])));
}
#[test]
fn overlapping_shells_become_one() {
    let m = join(&[&cube(V3::default(), 0.5), &cube(v3(0.45, 0.35, 0.25), 0.5), &ball(v3(0.0, 0.0, 0.6), 0.3, 24)]);
    for sharp in [false, true] {
        let r = remesh(&m, 0.04, &Remesh { keep_sharp: sharp, ..SHARP }).unwrap();
        solid(&r);
        assert_eq!((shells(&r), folds(&r)), (1, 0));
    }
    let two = remesh(&join(&[&cube(V3::default(), 0.5), &cube(v3(0.5, 0.0, 0.0), 0.5)]), 0.05, &SHARP).unwrap();
    near(volume(&two), 1.5, 0.005);
}
#[test]
fn inside_out_and_mixed_winding() {
    let want = 4.0 / 3.0 * 3.14 * 0.125;
    let b = ball(V3::default(), 0.5, 32);
    near(volume(&remesh(&flip(b.clone()), 0.03, &SHARP).unwrap()), want, 0.01);
    let mut mixed = b.clone();
    for t in mixed.tri.iter_mut().step_by(3) { t.swap(1, 2); }
    near(volume(&remesh(&mixed, 0.03, &SHARP).unwrap()), want, 0.01);
    // the same faces twice, back to back
    let double = remesh(&join(&[&b, &flip(b.clone())]), 0.03, &SHARP).unwrap();
    solid(&double);
    near(volume(&double), want, 0.01);
}
#[test]
fn soup_with_holes_and_seams() {
    let b = ball(V3::default(), 0.5, 32);
    let want = volume(&b);
    // every triangle with its own vertices, a few triangles gone
    let mut pos = vec![];
    for (i, _) in b.tri.iter().enumerate().filter(|t| t.0 % 97 != 5) { pos.extend(b.corners(i)); }
    let loose = Mesh::new(pos.clone(), (0..pos.len() as u32 / 3).map(|i| [3 * i, 3 * i + 1, 3 * i + 2]).collect());
    let r = remesh(&loose, 0.03, &SHARP).unwrap();
    solid(&r);
    assert_eq!(shells(&r), 1);
    near(volume(&r), want, 0.01);
    // corners that only nearly meet
    for (i, p) in pos.iter_mut().enumerate() { let h = (i as u32).wrapping_mul(2654435761); *p += v3((h & 255) as f32, (h >> 8 & 255) as f32, (h >> 16 & 255) as f32) * (0.004 / 255.0); }
    let r = remesh(&Mesh::new(pos, loose.tri), 0.03, &SHARP).unwrap();
    solid(&r);
    near(volume(&r), want, 0.02);
    // two halves whose rims do not share a single vertex
    let half = |n: u32, up: bool| { let mut m = ball(V3::default(), 0.5, n); let p = m.pos.clone(); m.tri.retain(|t| (t.iter().map(|&v| p[v as usize].z).sum::<f32>() > 0.0) == up); m };
    let r = remesh(&join(&[&half(32, true), &half(20, false)]), 0.03, &SHARP).unwrap();
    solid(&r);
    assert_eq!(shells(&r), 1);
    near(volume(&r), want, 0.02);
    // an open box is closed flat
    let mut open = cube(V3::default(), 0.5);
    open.tri.drain(2..4);
    near(volume(&remesh(&open, 0.05, &SHARP).unwrap()), 1.0, 0.004);
}
#[test]
fn cavities() {
    let m = join(&[&cube(V3::default(), 0.5), &flip(cube(V3::default(), 0.3)), &cube(V3::default(), 0.1)]);
    let keep = remesh(&m, 0.04, &Remesh { fill_inside: false, ..SHARP }).unwrap();
    solid(&keep);
    assert_eq!(shells(&keep), 3);
    near(volume(&keep), 1.0 - 0.216 + 0.008, 0.004);
    let fill = remesh(&m, 0.04, &SHARP).unwrap();
    solid(&fill);
    assert_eq!(shells(&fill), 1);
    near(volume(&fill), 1.0, 0.004);
}
#[test]
fn adaptive_saves_triangles_and_stays_close() {
    let m = join(&[&cube(V3::default(), 0.5), &ball(v3(0.5, 0.5, 0.5), 0.3, 48)]);
    let full = remesh(&m, 0.02, &SHARP).unwrap();
    let mut last = full.tri.len();
    for tol in [0.02, 0.1, 0.4] {
        for sharp in [true, false] {
            let r = remesh(&m, 0.02, &Remesh { adaptivity: tol, keep_sharp: sharp, ..SHARP }).unwrap();
            solid(&r);
            assert_eq!(folds(&r), 0, "{tol} {sharp}");
            if !sharp { continue; }
            assert!(r.tri.len() < last, "{tol}: {} of {last}", r.tri.len());
            last = r.tri.len();
            near(volume(&r), volume(&full), 0.001 + 0.02 * tol);
            for p in &r.pos { assert!(box_dist(*p, 0.5).min((*p - V3::splat(0.5)).len() - 0.3).abs() < 0.02 * (tol + 0.1), "{tol} {p:?}"); }
        }
    }
    assert!(last * 6 < full.tri.len(), "{last} of {}", full.tri.len());
}
#[test]
fn field_shapes() {
    let ball = |p: &[V3], o: &mut [f32]| for (o, p) in o.iter_mut().zip(p) { *o = p.len() - 0.7; };
    let n = AtomicUsize::new(0);
    let counted = |p: &[V3], o: &mut [f32]| { n.fetch_add(p.len(), Relaxed); ball(p, o) };
    let b = (V3::splat(-1.0), V3::splat(1.0));
    let m = mesh_field(b, 0.01, &counted).unwrap();
    solid(&m);
    for p in &m.pos { near(p.len(), 0.7, 1e-4); }
    assert!(n.load(Relaxed) * 5 < 200 * 200 * 200, "{} samples", n.load(Relaxed));
    // any slope, also one that grows, finds the same surface; the bounds cut it with a flat lid
    for f in [|p: V3| (p.len() - 0.7) * 0.01, |p: V3| p.len2() - 0.49] {
        let r = mesh_field(b, 0.01, &|p, o| for (o, p) in o.iter_mut().zip(p) { *o = f(*p); }).unwrap();
        assert_eq!(r.tri.len(), m.tri.len());
    }
    let cut = mesh_field((V3::splat(-1.0), v3(1.0, 1.0, 0.0)), 0.02, &ball).unwrap();
    solid(&cut);
    near(volume(&cut), 2.0 / 3.0 * 3.14159 * 0.343, 0.002);
    // a box from its distance has its exact corners
    let c = mesh_field(b, 0.03, &|p, o| for (o, p) in o.iter_mut().zip(p) { *o = box_dist(*p, 0.5); }).unwrap();
    solid(&c);
    near(volume(&c), 1.0, 0.001);
    // yes/no functions work too, only coarser
    let s = mesh_field(b, 0.05, &|p, o| for (o, p) in o.iter_mut().zip(p) { *o = if p.len() < 0.7 { -1.0 } else { 1.0 }; }).unwrap();
    solid(&s);
    near(volume(&s), 1.437, 0.05);
    let coarse = mesh_field_with(b, 0.01, &Remesh { adaptivity: 0.05, ..SHARP }, &ball).unwrap();
    solid(&coarse);
    assert!(coarse.tri.len() * 3 < m.tri.len(), "{}", coarse.tri.len());
}
/// random signs hit every one of the 256 cells and every ambiguous face
#[test]
fn noise_is_manifold() {
    for (cut, seed) in [(0x4000_0000u32, 1), (0x8000_0000, 2), (0xb000_0000, 3)] {
        let noise = move |p: &[V3], o: &mut [f32]| for (o, p) in o.iter_mut().zip(p) {
            let h = p.x.floor() as i32 as u32 ^ (p.y.floor() as i32 as u32) << 10 ^ (p.z.floor() as i32 as u32) << 20 ^ seed << 30;
            let h = (h ^ h >> 15).wrapping_mul(0x2c1b3c6d);
            let h = (h ^ h >> 12).wrapping_mul(0x297a2d39);
            *o = if h ^ h >> 15 < cut { -1.0 } else { 1.0 };
        };
        for adaptivity in [0.0, 0.5, 3.0] {
            for keep_sharp in [true, false] {
                solid(&mesh_field_with((V3::splat(0.0), V3::splat(30.0)), 1.0, &Remesh { adaptivity, keep_sharp, fill_inside: false }, &noise).unwrap());
            }
        }
    }
}
/// slanted, touching and coincident faces, and vertices exactly on lattice lines
#[test]
fn degenerate_soup() {
    let mut seed = 7u32;
    let mut r = |n: u32| { seed = seed.wrapping_mul(1664525).wrapping_add(1013904223); (seed >> 16) % n };
    for _ in 0..60 {
        let parts: Vec<Mesh> = (0..6).map(|_| { let mut p = || v3(r(9) as f32, r(9) as f32, r(9) as f32) * 0.5; let (a, b) = (p(), p()); boxy(a.min(b), a.max(b) + V3::splat(0.5)) }).collect();
        let m = join(&parts.iter().collect::<Vec<_>>());
        for v in [1.0 / 3.0, 0.2] { solid(&remesh(&m, v, &SHARP).unwrap()); }
        // any triangles at all: open, crossing, inside out
        let pos: Vec<V3> = (0..30).map(|_| v3(r(9) as f32, r(9) as f32, r(9) as f32) * 0.25).collect();
        let m = Mesh::new(pos, (0..60).map(|_| [r(30), r(30), r(30)]).collect());
        if let Ok(m) = remesh(&m, 0.125, &SHARP) { solid(&m); }
    }
}
#[test]
fn garbage_is_an_error() {
    let c = cube(V3::default(), 0.5);
    let e = |m: &Mesh, v: f32| remesh(m, v, &SHARP).unwrap_err().0;
    for v in [0.0, -1.0, f32::NAN, f32::INFINITY] { assert!(e(&c, v).contains("voxel must be")); }
    assert!(e(&c, 1e-6).contains("use voxel >="));
    assert!(e(&c, 1e-4).contains("limit is 24 M"));
    assert!(e(&c, 9.0).contains("use voxel <= 0.33"));
    assert!(e(&Mesh::default(), 0.1).contains("no triangles"));
    assert!(e(&Mesh::new(vec![V3::splat(f32::NAN); 3], vec![[0, 1, 2]]), 0.1).contains("not finite"));
    assert!(e(&Mesh::new(c.pos.clone(), vec![[0, 1, 99]]), 0.1).contains("points past"));
    assert!(e(&Mesh::new(c.pos.clone(), c.tri[..2].to_vec()), 0.1).contains("open sheets"));
    let far = cube(V3::splat(1e6), 0.5);
    assert!(e(&far, 0.1).contains("move the shape to the origin"));
    assert!(remesh(&c, 0.1, &Remesh { adaptivity: f32::NAN, ..SHARP }).is_err());
    let b = (V3::splat(-1.0), V3::splat(1.0));
    let f = |b, v, x: f32| mesh_field(b, v, &move |_: &[V3], o: &mut [f32]| o.fill(x)).unwrap_err().0;
    assert!(f(b, 0.1, f32::NAN).contains("NaN at"));
    assert!(f(b, 0.1, 1.0).contains("no surface"));
    assert!(f(b, 0.1, f32::INFINITY).contains("no surface"));
    assert!(f((b.1, b.0), 0.1, 1.0).contains("low < high"));
    assert!(f(b, 1e-4, 0.0).contains("use voxel >="));
    // all inside: the bounds themselves
    let full = mesh_field(b, 0.1, &|_, o| o.fill(-1.0)).unwrap();
    solid(&full);
    near(volume(&full), 8.0, 0.01);
}
#[test]
fn parallel_sort_agrees() {
    let v: Vec<Vec<u64>> = (0..40).map(|i| (0..1000 * (i % 3)).map(|j| (i * 7919u64 + j).wrapping_mul(0x9e3779b97f4a7c15) >> 20).collect()).collect();
    let mut want = v.concat();
    want.sort_unstable();
    assert_eq!(util::sort(v, |x| *x), want);
    assert_eq!(par::map(3, |i| i), [0, 1, 2]);
}
