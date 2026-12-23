use super::*;
use base::{par, v3};

struct Rng(u64);
impl Rng {
    fn next(&mut self) -> u64 { self.0 ^= self.0 << 13; self.0 ^= self.0 >> 7; self.0 ^= self.0 << 17; self.0 }
    fn f(&mut self) -> f32 { (self.next() >> 40) as f32 / (1u64 << 24) as f32 }
    /// in -1..1
    fn v(&mut self) -> V3 { v3(self.f(), self.f(), self.f()) * 2.0 - V3::splat(1.0) }
    fn dir(&mut self) -> V3 { loop { let v = self.v(); if v.len2() < 1.0 && v.len2() > 0.01 { return v.norm(); } } }
}
/// closed lumpy ball with its poles, counter-clockwise from outside
fn ball(n: u32, lumps: f32) -> (Vec<V3>, Vec<[u32; 3]>) {
    let (w, h) = (n * 2, n);
    let mut p = vec![v3(0., 0., 1.), v3(0., 0., -1.)];
    for j in 1..h { for i in 0..w {
        let (a, b) = (i as f32 / w as f32 * std::f32::consts::TAU, j as f32 / h as f32 * std::f32::consts::PI);
        p.push(v3(a.cos() * b.sin(), a.sin() * b.sin(), b.cos()) * (1.0 + lumps * (a * 5.0).sin() * (b * 7.0).sin()));
    } }
    let at = |i: u32, j: u32| 2 + (j - 1) * w + i % w;
    let mut t = vec![];
    for i in 0..w {
        t.push([0, at(i, 1), at(i + 1, 1)]);
        t.push([1, at(i + 1, h - 1), at(i, h - 1)]);
        for j in 1..h - 1 { t.push([at(i, j), at(i, j + 1), at(i + 1, j + 1)]); t.push([at(i, j), at(i + 1, j + 1), at(i + 1, j)]); }
    }
    (p, t)
}
fn soup(n: usize, size: f32, r: &mut Rng) -> (Vec<V3>, Vec<[u32; 3]>) {
    let p = (0..n).flat_map(|_| { let c = r.v(); [c + r.v() * size, c + r.v() * size, c + r.v() * size] }).collect();
    (p, (0..n as u32).map(|i| [i * 3, i * 3 + 1, i * 3 + 2]).collect())
}
/// long and thin: every third corner almost on the line of the other two
fn slivers(n: usize, thin: f32, r: &mut Rng) -> (Vec<V3>, Vec<[u32; 3]>) {
    let p = (0..n).flat_map(|_| { let (c, e) = (r.v(), r.v()); [c, c + e, c + e * r.f() + r.v() * thin] }).collect();
    (p, (0..n as u32).map(|i| [i * 3, i * 3 + 1, i * 3 + 2]).collect())
}
/// few big triangles among many tiny ones, copies, segments and points
fn mixed(r: &mut Rng) -> (Vec<V3>, Vec<[u32; 3]>) {
    let (mut p, mut t) = soup(150, 0.002, r);
    for v in &mut p[..60] { *v = r.v() * 1.5; }
    t.extend(t.clone());
    t.extend((0..40).flat_map(|i| [[i, i, i + 1], [i, i, i]]));
    (p, t)
}
/// unit size, placed off the origin, far too small, far too big
const PLACES: [(f32, V3); 4] = [(1.0, v3(0., 0., 0.)), (0.01, v3(100., -50., 20.)), (1e-15, v3(0., 0., 0.)), (1e11, v3(0., 0., 0.))];

type D = [f64; 3];
fn f(v: V3) -> D { [v.x as f64, v.y as f64, v.z as f64] }
fn sub(a: D, b: D) -> D { [a[0] - b[0], a[1] - b[1], a[2] - b[2]] }
fn dot(a: D, b: D) -> f64 { a[0] * b[0] + a[1] * b[1] + a[2] * b[2] }
fn len(a: D) -> f64 { dot(a, a).sqrt() }
fn cross(a: D, b: D) -> D { [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]] }
fn mix(c: [D; 3], u: f64, v: f64) -> D { [0, 1, 2].map(|i| c[0][i] * (1.0 - u - v) + c[1][i] * u + c[2][i] * v) }

/// Distance of the origin's ray along d to a triangle and how far inside it passes (negative: outside), with the error of t that a ray moved
/// sideways by eps would make.
fn cast(c: [D; 3], d: D, eps: f64) -> (f64, f64, f64) {
    let n = cross(sub(c[1], c[0]), sub(c[2], c[0]));
    let e = [0, 1, 2].map(|i| dot(cross(c[(i + 1) % 3], c[(i + 2) % 3]), d));
    let sign = (e[0] + e[1] + e[2]).signum();
    let inside = (0..3).map(|i| e[i] * sign / len(cross(sub(c[(i + 2) % 3], c[(i + 1) % 3]), d)).max(1e-300)).fold(f64::INFINITY, f64::min);
    (dot(c[0], n) / dot(n, d), inside, eps * len(n) / dot(n, d).abs())
}

#[test]
fn rays_match_brute_force() {
    let r = &mut Rng(7);
    let mut meshes = vec![ball(12, 0.1), soup(500, 0.2, r), soup(9, 1.0, r), soup(1, 1.0, r), slivers(200, 1e-2, r), slivers(200, 1e-4, r), slivers(200, 1e-6, r), mixed(r)];
    let (mut p, t) = ball(12, 0.1);
    for v in &mut p { v.z = 0.25 * v.z.signum(); } // two flat sheets: boxes with no thickness
    meshes.push((p, t));
    for (m, (unit, t)) in meshes.iter().enumerate() { for (scale, off) in PLACES {
        let p: Vec<V3> = unit.iter().map(|&v| v * scale + off).collect();
        let b = Bvh::new(&p, t);
        let rays: Vec<Ray> = (0..1200).map(|i| {
            let c = t[r.next() as usize % t.len()].map(|i| p[i as usize]);
            // a corner, a point on an edge, a point inside: to aim at and to start from
            let on = [c[0], c[0].lerp(c[1], r.f()), c[0].lerp(c[1], r.f()).lerp(c[2], r.f())][r.next() as usize % 3];
            let any = off + r.v() * (scale * 1.5);
            let mut d = if i % 3 == 0 { on - any } else { r.dir() * (0.2 + 3.0 * r.f()) };
            if i % 5 == 0 { d[i / 5 % 3] = -0.0; }
            if i % 7 == 0 { d = [v3(1., 0., 0.), v3(0., -1., 0.), v3(0., 0., 1.)][i / 7 % 3]; }
            let unit = scale / d.abs().max_el().max(1e-30);
            Ray { o: if i % 4 == 0 { on } else { any }, d, tmin: if i % 2 == 0 { 0.0 } else { r.f() * 0.2 * unit }, tmax: if i % 5 < 3 { f32::INFINITY } else { r.f() * 2.0 * unit } }
        }).collect();
        let (mut hits, mut any) = (vec![None; rays.len()], vec![false; rays.len()]);
        b.hit_n(&rays, &mut hits);
        b.blocked_n(&rays, &mut any);
        for (i, x) in rays.iter().enumerate() {
            let h = b.hit(x.o, x.d, x.tmin, x.tmax);
            assert_eq!((h, h.is_some(), h.is_some()), (hits[i], any[i], b.blocked(x.o, x.d, x.tmin, x.tmax)), "mesh {m} x {scale:e}: single and bulk differ on {x:?}");
            // where f64 is sure of a hit, that hit or a nearer one must be found
            let mut sure = f64::INFINITY;
            for (k, t) in t.iter().enumerate() {
                let c = t.map(|i| sub(f(p[i as usize]), f(x.o)));
                let eps = 2e-6 * c.iter().flatten().fold(0f64, |m, x| m.max(x.abs()));
                let (at, inside, e) = cast(c, f(x.d), eps);
                if inside > eps && at - e > x.tmin as f64 && at + e < x.tmax as f64 { sure = sure.min(at + 2.0 * e); }
                let Some(h) = h.filter(|h| h.tri as usize == k) else { continue };
                assert!(inside >= -eps, "mesh {m} x {scale:e}: {h:?} is a miss of {inside:e} on {x:?}");
                let q = mix(c, h.u as f64, h.v as f64);
                let gap = len([0, 1, 2].map(|a| q[a] - x.d[a] as f64 * h.t as f64));
                assert!(h.u >= 0.0 && h.v >= 0.0 && h.u + h.v < 1.000001 && gap <= 2.0 * eps, "mesh {m} x {scale:e}: {h:?} is {gap:e} off the ray {x:?}");
            }
            assert!(h.map_or(f64::INFINITY, |h| h.t as f64 * (1.0 - 1e-6)) <= sure, "mesh {m} x {scale:e}: {h:?}, but there is one at {sure:e} on {x:?}");
            let Some(h) = h else { continue };
            // both ends count, nothing is nearer, and no lower number is as near
            assert_eq!((b.hit(x.o, x.d, h.t, x.tmax), b.hit(x.o, x.d, x.tmin, h.t)), (Some(h), Some(h)));
            assert_eq!(b.hit(x.o, x.d, x.tmin, h.t.next_down()), None);
            assert_eq!(b.hit_if(x.o, x.d, x.tmin, h.t, &|k| k < h.tri), None);
        }
    } }
}
#[test]
fn bulk_matches_single_on_a_big_mesh() {
    let mut r = Rng(21);
    let (p, t) = ball(130, 0.1);
    let b = Bvh::new(&p, &t);
    assert!(b.bytes() > 3 << 19, "too small for the interleaved path");
    for n in [0, 1, 15, 17, 5000] {
        let rays: Vec<Ray> = (0..n).map(|i| Ray { o: r.v() * 1.5, d: r.dir(), tmin: 0.0, tmax: if i % 9 == 0 { f32::NAN } else if i % 2 == 0 { 0.5 } else { f32::INFINITY } }).collect();
        let (mut hits, mut any) = (vec![None; n], vec![false; n]);
        b.hit_n(&rays, &mut hits);
        b.blocked_n(&rays, &mut any);
        for (i, x) in rays.iter().enumerate() {
            assert_eq!(b.hit(x.o, x.d, x.tmin, x.tmax), hits[i]);
            assert_eq!(hits[i].is_some(), any[i]);
        }
    }
}
#[test]
fn no_leaks_at_edges_and_vertices() {
    let mut r = Rng(3);
    // millimetres to kilometres, near and far from the origin, and sizes nobody should use
    for (scale, off) in [(1.0, V3::splat(0.0)), (0.01, v3(3.0, -2.0, 1.0)), (1000.0, v3(-500.0, 0.0, 9000.0)), (1e-12, V3::splat(0.0)), (1e10, V3::splat(0.0))] {
        let (mut p, t) = ball(40, 0.05);
        for v in &mut p { *v = *v * scale + off; }
        let b = Bvh::new(&p, &t);
        for k in 0..15 {
            let o = if k == 0 { off } else { off + r.v() * (0.4 * scale) };
            for t in &t {
                let [a, b2, c] = t.map(|i| p[i as usize]);
                for q in [a, (a + b2) * 0.5, b2.lerp(c, r.f())] {
                    assert!(b.blocked(o, q - o, 0.0, f32::INFINITY), "leak from {o:?} to {q:?}");
                    assert!(b.hit(q + (q - o) * 5.0, o - q, 0.0, f32::INFINITY).is_some(), "leak from outside at {q:?}");
                }
            }
        }
    }
    // axis rays through the corners of an integer grid
    let n = 33;
    let p: Vec<V3> = (0..n * n).map(|i| v3((i % n) as f32, (i / n) as f32, 0.0)).collect();
    let t: Vec<[u32; 3]> = (0..n * n).filter(|i| i % n < n - 1 && i / n < n - 1).flat_map(|i| [[i, i + 1, i + n], [i + 1, i + n + 1, i + n]]).collect();
    let b = Bvh::new(&p, &t);
    for q in &p { for d in [1.0, -1.0] { assert!(b.hit(*q - v3(0., 0., d), v3(0., 0., d), 0.0, 1.0).is_some_and(|h| h.t == 1.0), "leak at {q:?}"); } }
}
#[test]
fn ties_filters_and_limits() {
    // 40 copies of one triangle: more than a leaf, no centroid spread
    let p = [v3(0., 0., 0.), v3(1., 0., 0.), v3(0., 1., 0.)];
    let b = Bvh::new(&p, &[[0, 1, 2]; 40]);
    let (o, d) = (v3(0.25, 0.25, 2.0), v3(0., 0., -0.5));
    assert_eq!(b.hit(o, d, 0.0, 4.0), Some(Hit { t: 4.0, tri: 0, u: 0.25, v: 0.25 }));
    assert_eq!(b.hit(o, d, 0.0, 3.99), None);
    assert_eq!(b.hit(o, d, 4.01, 9.0), None);
    for k in [1, 13, 39] { assert_eq!(b.hit_if(o, d, 0.0, 9.0, &|i| i >= k).unwrap().tri, k); }
    assert_eq!(b.hit_if(o, d, 0.0, 9.0, &|_| false), None);
    assert_eq!(b.nearest(o, 9.0).unwrap(), Near { d: 2.0, tri: 0, p: v3(0.25, 0.25, 0.0), u: 0.25, v: 0.25 });
}
#[test]
fn garbage_is_survived() {
    let nan = f32::NAN;
    let p = [v3(0., 0., 0.), v3(1., 0., 0.), v3(0., 1., 0.), v3(nan, 0., 0.), v3(0., f32::INFINITY, 0.), v3(1e30, 0., 0.)];
    let b = Bvh::new(&p, &[[0, 1, 9], [0, 1, 3], [0, 1, 2], [0, 4, 1], [5, 1, 2], [1, 1, 1], [0, 1, 1]]);
    assert_eq!(b.skipped(), 4);
    assert_eq!(b.hit(v3(0.2, 0.2, 1.), v3(0., 0., -1.), 0., 9.).unwrap().tri, 2);
    let bad = [v3(nan, 0., 0.), v3(f32::INFINITY, 0., 0.), v3(0., 0., 0.), v3(1e30, 1e38, 1.), v3(1e-40, 0., 0.)];
    for o in bad { for d in bad { for t in [0.0, nan, f32::INFINITY, -1.0] {
        let _ = b.hit(o, d, -t, t);
        assert_eq!(b.hit(v3(nan, 0., 1.), d, t, 9.0), None);
        let mut out = [true; 9];
        b.blocked_n(&[Ray { o, d, tmin: t, tmax: 1.0 }; 9], &mut out);
        assert!(b.nearest(o, t).is_none_or(|n| n.d <= t) && b.winding(o).is_finite());
    } } }
    assert_eq!(b.hit(v3(0.2, 0.2, 1.), v3(0., 0., 0.), 0., 9.), None);
    for e in [Bvh::new(&[], &[]), Bvh::new(&p, &[[7, 8, 9]])] {
        assert_eq!((e.hit(p[0], p[1], 0., 9.), e.nearest(p[0], 9.), e.winding(p[0]), e.blocked(p[0], p[1], 0., 9.)), (None, None, 0.0, false));
        e.blocked_n(&[Ray { o: p[0], d: p[1], tmin: 0., tmax: 1. }], &mut [true]);
    }
}
/// distance from the origin
fn near_brute(c: [D; 3]) -> f64 {
    let seg = |a: D, b: D| {
        let e = sub(b, a);
        let t = if dot(e, e) > 0.0 { (-dot(a, e) / dot(e, e)).clamp(0.0, 1.0) } else { 0.0 };
        len(mix([a, b, b], t, 0.0))
    };
    let n = cross(sub(c[1], c[0]), sub(c[2], c[0]));
    let inside = dot(n, n) > 0.0 && (0..3).all(|i| dot(cross(c[i], c[(i + 1) % 3]), n) >= 0.0);
    let edges = seg(c[0], c[1]).min(seg(c[1], c[2])).min(seg(c[2], c[0]));
    if inside { edges.min(dot(c[0], n).abs() / len(n)) } else { edges }
}
#[test]
fn nearest_matches_brute_force() {
    let r = &mut Rng(11);
    for (m, (unit, t)) in [ball(12, 0.1), soup(300, 0.3, r), slivers(200, 1e-2, r), slivers(200, 1e-6, r), mixed(r)].iter().enumerate() { for (scale, off) in PLACES {
        let p: Vec<V3> = unit.iter().map(|&v| v * scale + off).collect();
        let b = Bvh::new(&p, t);
        for i in 0..400 {
            let c = t[r.next() as usize % t.len()].map(|i| p[i as usize]);
            let q = [c[0], c[0].lerp(c[1], r.f()).lerp(c[2], r.f()) + r.v() * (scale * 0.01), off + r.v() * (scale * 2.0), off + r.v() * (scale * 100.0)][i % 4];
            let h = b.nearest(q, f32::INFINITY).unwrap();
            let far = p.iter().map(|&v| (v - q).len()).fold(0.0, f32::max) as f64;
            let want = t.iter().map(|t| near_brute(t.map(|i| sub(f(p[i as usize]), f(q))))).fold(f64::INFINITY, f64::min);
            assert!((h.d as f64 - want).abs() < 2e-6 * far, "mesh {m} x {scale:e} {q:?}: {h:?} but {want:e}");
            // the point, its weights and the distance agree
            let g = mix(t[h.tri as usize].map(|i| sub(f(p[i as usize]), f(q))), h.u as f64, h.v as f64);
            assert!((len(g) - h.d as f64).abs() < 1e-6 * far && len(sub(g, sub(f(h.p), f(q)))) < 1e-6 * (far + off.len() as f64), "mesh {m} x {scale:e} {q:?}: {h:?}");
            assert!(h.u >= 0.0 && h.v >= 0.0 && h.u + h.v < 1.000001);
            // max counts, less does not
            assert_eq!(b.nearest(q, h.d), Some(h));
            assert!(h.d == 0.0 || b.nearest(q, h.d.next_down()).is_none());
        }
    } }
}
#[test]
fn winding_matches_the_exact_sum() {
    let r = &mut Rng(5);
    let shell = ball(12, 0.1);
    // the same shell twice, one copy moved: numbers add up
    let mut two = shell.clone();
    two.0.extend(shell.0.iter().map(|&v| v + v3(1., 0., 0.)));
    two.1.extend(shell.1.iter().map(|t| t.map(|i| i + shell.0.len() as u32)));
    let open = (shell.0.clone(), shell.1.iter().copied().filter(|t| t[0] % 5 != 0).collect());
    for (m, (unit, t)) in [shell, two, open, soup(300, 0.3, r), slivers(200, 1e-2, r), mixed(r)].iter().enumerate() { for (scale, off) in PLACES {
        let p: Vec<V3> = unit.iter().map(|&v| v * scale + off).collect();
        let b = Bvh::new(&p, t);
        for i in 0..300 {
            let c = t[r.next() as usize % t.len()].map(|i| p[i as usize]);
            let q = if i % 2 == 0 { (c[0] + c[1] + c[2]) / 3.0 + r.dir() * (scale * 0.03) } else { off + r.v() * (scale * 2.0) };
            // solid angles, Van Oosterom and Strackee
            let want = t.iter().map(|t| {
                let [a, b, c] = t.map(|i| sub(f(p[i as usize]), f(q)));
                let (x, y, z) = (len(a), len(b), len(c));
                dot(a, cross(b, c)).atan2(x * y * z + dot(a, b) * z + dot(b, c) * x + dot(c, a) * y) / std::f64::consts::TAU
            }).sum::<f64>();
            let w = b.winding(q);
            assert!((w as f64 - want).abs() < 0.02, "mesh {m} x {scale:e} {q:?}: {w} but {want}");
            if m == 0 && i % 2 == 1 { assert!((w - w.round()).abs() < 0.01, "a closed shell has whole numbers, not {w}"); }
        }
    } }
}
#[test]
fn winding_on_a_face_is_half() {
    let p = [v3(0., 0., 0.), v3(1., 0., 0.), v3(0., 1., 0.), v3(0., 0., 1.)];
    let w = Bvh::new(&p, &[[0, 2, 1], [0, 1, 3], [0, 3, 2], [1, 2, 3]]).winding(v3(0.2, 0.2, 0.0));
    assert!((w - 0.5).abs() < 1e-5, "{w}");
}
#[test]
fn same_tree_on_one_and_many_threads() {
    // more than 4 pieces, so the parallel split runs
    let (p, t) = ball(200, 0.2);
    let a = Bvh::new(&p, &t);
    par::set_threads(1);
    let one = Bvh::new(&p, &t);
    par::set_threads(0);
    assert!(a.nodes == one.nodes && a.leaves == one.leaves);
    // every triangle once
    let mut seen = vec![0; t.len()];
    for n in &a.nodes { for i in n.inner()..n.count() { let l = a.leaf(n.child(i)); for k in 0..l.nt { seen[l.id(k) as usize] += 1; } } }
    assert!(seen.iter().all(|&n| n == 1));
    assert!(a.bytes() < 40 * t.len(), "{} bytes a triangle", a.bytes() as f32 / t.len() as f32);
}
#[test]
fn deep_trees_stay_in_the_stack() {
    // entries a traversal needs when it descends into the worst child first
    fn need(b: &Bvh, i: u32) -> usize {
        let n = b.node(i);
        n.count() as usize - 1 + (0..n.inner()).map(|c| need(b, n.kid + c)).max().unwrap_or(1)
    }
    for (levels, per, ratio) in [(40, 1, 0.5f64), (72, 40, 0.35), (83, 56, 0.4), (150, 64, 0.5), (12, 5000, 0.1)] {
        // clusters around one point, each a fraction of the size of the one before: SAH peels them off one by one
        let (mut p, mut t) = (vec![], vec![]);
        for i in 0..levels { for k in 0..per {
            let s = (1e11 * ratio.powi(i)) as f32;
            let (b, c) = (p.len() as u32, v3(1.0, (k % 8) as f32 / 8.0, (k / 8 % 8) as f32 / 8.0) * s);
            p.extend([c, c + v3(0.0, 0.1, 0.0) * s, c + v3(0.0, 0.0, 0.1) * s]);
            t.push([b, b + 1, b + 2]);
        } }
        let b = Bvh::new(&p, &t);
        assert!(need(&b, 0) + 8 <= STACK, "{levels} x {per}: {}", need(&b, 0));
        let (o, d) = (V3::splat(0.0), v3(1.0, 0.01, 0.01));
        assert!(b.nearest(o, f32::INFINITY).is_some() && b.winding(o).is_finite() && b.blocked(o, d, 0.0, f32::INFINITY));
        assert_eq!(b.hit(o, d, 0.0, f32::INFINITY).unwrap().tri as usize / per, levels as usize - 1);
    }
}
#[test]
fn points_match_brute_force() {
    let mut r = Rng(9);
    for n in [0usize, 1, 7, 8, 9, 200, 30000] {
        let mut p: Vec<V3> = (0..n).map(|_| r.v()).collect();
        if n > 100 { for i in 0..50 { p[i + 50] = p[i]; } p[3].x = f32::NAN; }
        let t = Points::new(&p);
        let mut out = vec![];
        for _ in 0..if n > 1000 { 50 } else { 300 } {
            let q = r.v() * 1.5;
            let d: Vec<f32> = p.iter().map(|&x| (x - q).len2()).collect();
            let want = (0..n).filter(|&i| !d[i].is_nan()).min_by(|&a, &b| d[a].total_cmp(&d[b])).map(|i| (i as u32, d[i].sqrt()));
            assert_eq!(t.nearest(q, f32::INFINITY), want);
            if let Some((i, near)) = want { assert_eq!((t.nearest(q, near), t.nearest(q, near.next_down())), (Some((i, near)), None)); }
            // the distance of a point is a radius that includes it
            let rad = if n > 0 { d[r.next() as usize % n].min(9.0).sqrt() } else { r.f() };
            t.within(q, rad, &mut out);
            assert_eq!(out, (0..n as u32).filter(|&i| d[i as usize].sqrt() <= rad).collect::<Vec<_>>());
        }
    }
}

#[test]
fn crossings_are_all_hits_of_every_ray() {
    let mut seed = 7u32;
    let mut rnd = || { seed = seed.wrapping_mul(1664525).wrapping_add(1013904223); (seed >> 8) as f32 / (1 << 24) as f32 - 0.5 };
    let pos: Vec<V3> = (0..3000).map(|_| v3(rnd(), rnd(), rnd())).collect();
    let pos: Vec<V3> = pos.chunks(3).flat_map(|t| [t[0], t[0] + (t[1] - t[0]) * 0.5, t[0] + (t[2] - t[0]) * 0.5]).collect();
    let tri: Vec<[u32; 3]> = (0..1000).map(|i| [i * 3, i * 3 + 1, i * 3 + 2]).collect();
    let b = Bvh::new(&pos, &tri);
    let mut all = vec![];
    let mut total = 0;
    // from parallel hairs to rays that go anywhere, and two that cancel out
    for (spread, tmax) in [(0.0, 8.0), (0.001, 8.0), (0.05, 8.0), (1.0, 8.0), (-1.0, 8.0), (0.05, f32::INFINITY), (1.0, f32::INFINITY), (1.0, f32::MAX)] {
        for n in [1, 5, 8, 11] {
            let (o, d) = (v3(rnd(), rnd(), rnd()) * 2.0, v3(rnd(), rnd(), rnd()));
            let rays: Vec<Ray> = (0..n).map(|i| {
                let (o, d) = if spread < 0.0 { (o, if i % 2 == 0 { d } else { -d }) } else { (o + v3(rnd(), rnd(), rnd()) * spread, d + v3(rnd(), rnd(), rnd()) * spread) };
                Ray { o, d, tmin: 0.0, tmax }
            }).collect();
            // a broken ray in the bundle must not take the others' crossings with it
            let mut rays = rays;
            if n == 11 { rays[1].o.x = f32::NAN; rays[2].d.y = f32::INFINITY; }
            b.crossings(&rays, &mut all);
            for (i, r) in rays.iter().enumerate() {
                let seen = std::cell::RefCell::new(vec![]);
                b.hit_if(r.o, r.d, r.tmin, r.tmax, &|f| { seen.borrow_mut().push(f); false });
                let mut want = seen.into_inner();
                let mut got: Vec<u32> = all.iter().filter(|c| c.ray == i as u32).map(|c| c.hit.tri).collect();
                for c in all.iter().filter(|c| c.ray == i as u32) {
                    let [p, q, s] = tri[c.hit.tri as usize].map(|v| pos[v as usize]);
                    assert_eq!(c.front, (q - p).cross(s - p).dot(r.d) < 0.0);
                }
                (want.sort(), got.sort());
                assert_eq!(want, got, "spread {spread}, ray {i} of {n}");
                total += got.len();
            }
            assert!(all.windows(2).all(|w| (w[0].ray, w[0].hit.t) <= (w[1].ray, w[1].hit.t)));
        }
    }
    assert!(total > 100, "{total}");
}

#[test]
fn crossings_of_diverging_rays_without_an_end() {
    // a fine sheet far away: rays that start together end up far apart, and an infinite tmax must not hide that
    let at = |i: usize, j: usize| v3(i as f32, j as f32, 100.0);
    let pos: Vec<V3> = (0..100).flat_map(|j| (0..100).flat_map(move |i| [at(i, j), at(i + 1, j), at(i, j + 1)])).collect();
    let tri: Vec<[u32; 3]> = (0..10_000).map(|i| [i * 3, i * 3 + 1, i * 3 + 2]).collect();
    let b = Bvh::new(&pos, &tri);
    for tmax in [200.0, f32::INFINITY, f32::MAX] {
        let rays: Vec<Ray> = (0..8).map(|i| Ray { o: V3::default(), d: v3(0.102 + 0.09 * i as f32, 0.503 - 0.05 * i as f32, 1.0), tmin: 0.0, tmax }).collect();
        let mut all = vec![];
        b.crossings(&rays, &mut all);
        assert_eq!(all.iter().map(|c| c.ray).collect::<Vec<_>>(), [0, 1, 2, 3, 4, 5, 6, 7], "tmax {tmax}");
    }
}
