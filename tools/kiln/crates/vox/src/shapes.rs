//! Shapes with a known answer: topology, distance both ways, corners, winding, limits, thread count, hostile input.
use crate::tests::*;
use crate::*;
use base::{par, v3, Quat};
use std::collections::HashMap;

type Dist<'a> = &'a (dyn Fn(V3) -> f32 + Sync);

fn turn() -> Quat { Quat::axis_angle(v3(0.36, 0.48, 0.8), 0.7) }
fn moved(mut m: Mesh, q: Quat, o: V3) -> Mesh { for p in &mut m.pos { *p = q.rot(*p) + o; } m }
fn euler(m: &Mesh) -> i32 { m.pos.len() as i32 - m.tri.len() as i32 / 2 }
fn boxd(p: V3, h: V3) -> f32 { let q = p.abs() - h; q.max(V3::default()).len() + q.max_el().min(0.0) }
/// a straight tube with open ends or discs on them
fn tube(a: V3, b: V3, r: f32, n: u32, caps: bool) -> Mesh {
    let (x, y) = (b - a).norm().frame();
    let mut m = Mesh::default();
    for p in [a, b] { for j in 0..n { let t = j as f32 / n as f32 * std::f32::consts::TAU; m.pos.push(p + (x * t.cos() + y * t.sin()) * r); } }
    if caps { m.pos.extend([a, b]); }
    for j in 0..n {
        let k = (j + 1) % n;
        m.tri.extend([[j, k, k + n], [j, k + n, j + n]]);
        if caps { m.tri.extend([[2 * n, k, j], [2 * n + 1, j + n, k + n]]); }
    }
    m
}
/// a closed outline of (radius, height), counter-clockwise, turned round z
fn lathe(line: &[[f32; 2]], n: usize) -> Mesh {
    let k = line.len();
    let pos = (0..n * k).map(|i| { let (a, [r, z]) = ((i / k) as f32 / n as f32 * std::f32::consts::TAU, line[i % k]); v3(a.cos() * r, a.sin() * r, z) }).collect();
    let at = |i: usize, j: usize| (i % n * k + j % k) as u32;
    Mesh::new(pos, (0..n * k).flat_map(|i| { let (i, j) = (i / k, i % k); [[at(i, j), at(i + 1, j), at(i + 1, j + 1)], [at(i, j), at(i + 1, j + 1), at(i, j + 1)]] }).collect())
}
fn torus(big: f32, r: f32, n: usize) -> Mesh {
    lathe(&(0..n / 2).map(|j| { let a = j as f32 / (n / 2) as f32 * std::f32::consts::TAU; [big + r * a.cos(), r * a.sin()] }).collect::<Vec<_>>(), n)
}
fn torus_dist(p: V3, big: f32, r: f32) -> f32 { v3((p.x * p.x + p.y * p.y).sqrt() - big, p.z, 0.0).len() - r }

fn to_tri(p: V3, [a, b, c]: [V3; 3]) -> f32 {
    let n = (b - a).cross(c - a);
    let seg = |a: V3, b: V3| { let d = b - a; (p - a - d * ((p - a).dot(d) / d.len2().max(1e-30)).clamp(0.0, 1.0)).len() };
    if n.len2() > 1e-24 && [(a, b), (b, c), (c, a)].iter().all(|&(a, b)| (b - a).cross(p - a).dot(n) >= 0.0) { return (p - a).dot(n.norm()).abs(); }
    seg(a, b).min(seg(b, c)).min(seg(c, a))
}
/// Largest distance both ways in voxels: points all over the result to `d`, and points of `m` where it bounds the union to the result
fn apart(r: &Mesh, m: &Mesh, v: f32, d: Dist) -> (f32, f32) {
    let max = |v: Vec<f32>| v.into_iter().fold(0.0, f32::max);
    let out = par::map(r.tri.len(), |f| { let [a, b, c] = r.corners(f); max([a, (a + b) * 0.5, (b + c) * 0.5, (a + b + c) / 3.0].map(|p| d(p).abs()).to_vec()) });
    let cell = |p: V3| [p.x, p.y, p.z].map(|x| (x / (v * 1.5)).floor() as i32);
    let mut near: HashMap<[i32; 3], Vec<u32>> = HashMap::new();
    for f in 0..r.tri.len() {
        let c = r.corners(f);
        let (lo, hi) = (cell(c[0].min(c[1]).min(c[2])), cell(c[0].max(c[1]).max(c[2])));
        for x in lo[0]..=hi[0] { for y in lo[1]..=hi[1] { for z in lo[2]..=hi[2] { near.entry([x, y, z]).or_default().push(f as u32); } } }
    }
    let back = par::map(m.tri.len(), |f| {
        let mut back = 0f32;
        let [a, b, c] = m.corners(f);
        let n = (((b - a).len().max((c - a).len()).max((c - b).len()) / (v * 0.7)) as i32 + 1).min(30);
        for i in 0..=n { for j in 0..=n - i {
            let p = a + (b - a) * (i as f32 / n as f32) + (c - a) * (j as f32 / n as f32);
            if d(p).abs() > v * 0.02 { continue; }
            let k = cell(p);
            let mut best = 1.5 * v;
            for o in 0..27 { for &f in near.get(&[k[0] + o % 3 - 1, k[1] + o / 3 % 3 - 1, k[2] + o / 9 - 1]).into_iter().flatten() { best = best.min(to_tri(p, r.corners(f as usize))); } }
            back = back.max(best);
        } }
        back
    });
    (max(out) / v, max(back) / v)
}

#[test]
fn known_shapes() {
    let v = 0.04;
    let q = turn();
    let back = q.conj();
    // a ball's wall, 2.5 voxels thick, cut off above and below
    let arc = |r: f32, s: f32| (0..=16).map(move |i| { let z = (i as f32 / 20.0 - 0.4) * s; [(r * r - z * z).sqrt(), z] });
    let wall: Vec<[f32; 2]> = arc(0.7, 1.0).chain(arc(0.6, -1.0)).collect();
    let mut list: Vec<(&str, Mesh, Box<dyn Fn(V3) -> f32 + Sync>, i32)> = vec![
        ("ball", ball(V3::splat(0.013), 0.7, 64), Box::new(|p| (p - V3::splat(0.013)).len() - 0.7), 2),
        ("torus", moved(torus(0.6, 0.2, 96), q, V3::default()), Box::new(move |p| torus_dist(back.rot(p), 0.6, 0.2)), 0),
        ("shell with two openings", lathe(&wall, 96), Box::new(|p| ((p.len() - 0.65).abs() - 0.05).max(p.z.abs() - 0.4)), 0),
        ("crossing boxes", join(&[&cube(V3::default(), 0.5), &moved(boxy(v3(-0.9, -0.2, -0.25), v3(0.9, 0.2, 0.25)), q, v3(0.3, 0.2, 0.1))]),
            Box::new(move |p| boxd(p, V3::splat(0.5)).min(boxd(back.rot(p - v3(0.3, 0.2, 0.1)), v3(0.9, 0.2, 0.25)))), 2),
    ];
    // faces half a voxel off, in a lattice plane and turned
    for t in [1.01f32, 2.0, 3.0] {
        let h = v3(0.6, 0.5, t * v / 2.0);
        for (r, o) in [(Quat::ID, 0.0), (Quat::ID, 0.3), (q, 0.0)] {
            let o = v3(0.0, 0.0, o * v);
            list.push(("plate", moved(boxy(-h, h), r, o), Box::new(move |p| boxd(r.conj().rot(p - o), h)), 2));
        }
    }
    for (name, m, d, chi) in &list {
        for (sharp, adaptivity) in [(false, 0.0), (true, 0.0), (true, 0.05)] {
            let r = remesh(m, v, &Remesh { keep_sharp: sharp, adaptivity, ..Remesh::default() }).unwrap();
            solid(&r);
            assert_eq!((euler(&r), shells(&r), folds(&r)), (*chi, 1, 0), "{name}");
            let a = apart(&r, m, v, d);
            // rounding takes at most 2/3 voxel off along each axis of a corner
            assert!(a.0.max(a.1) < if sharp { 0.6 } else { 1.2 }, "{name}, sharp {sharp}, adaptivity {adaptivity}: {a:?}");
        }
    }
}

/// corners of turned boxes, with the lattice anywhere: also where no lattice point lies in the tip
#[test]
fn turned_corners() {
    let v = 0.05;
    let mut folded = 0;
    for i in 0..40 {
        let f = i as f32;
        let q = Quat::axis_angle(v3((f * 1.7).sin(), (f * 2.3).cos(), (f * 0.9).sin() + 0.1).norm(), f * 0.61);
        let o = v3((f * 7.1).sin(), (f * 5.3).sin(), (f * 3.7).sin()) * v;
        let m = moved(boxy(v3(-0.4, -0.3, -0.5), v3(0.4, 0.3, 0.5)), q, o);
        for adaptivity in [0.0, 0.1] {
            let r = remesh(&m, v, &Remesh { adaptivity, ..SHARP }).unwrap();
            solid(&r);
            folded += folds(&r);
            for c in &m.pos { near(r.pos.iter().map(|p| (*p - *c).len()).fold(9.0, f32::min), 0.0, v * 0.1); }
        }
    }
    assert!(folded <= 20, "{folded} folds in 80 boxes");
}

/// closed or open, and whichever of them are inside out: the same solid
#[test]
fn hundred_tubes() {
    let mut s = 1u32;
    let mut r = || { s = s.wrapping_mul(1664525).wrapping_add(1013904223); (s >> 8) as f32 / 16777216.0 * 2.0 - 1.0 };
    let ends: Vec<[V3; 2]> = (0..100).map(|_| [v3(r(), r(), r()), v3(r(), r(), r())]).collect();
    let v = 0.025;
    let mut first = None;
    for (caps, inverted) in [(true, false), (false, false), (true, true), (false, true)] {
        let parts: Vec<Mesh> = ends.iter().enumerate().map(|(i, e)| { let t = tube(e[0], e[1], 0.05, 24, caps); if inverted && i % 3 == 0 { flip(t) } else { t } }).collect();
        let out = remesh(&join(&parts.iter().collect::<Vec<_>>()), v, &Remesh { fill_inside: false, ..SHARP }).unwrap();
        solid(&out);
        let got = (euler(&out), shells(&out), volume(&out));
        let want = *first.get_or_insert(got);
        assert_eq!((got.0, got.1), (want.0, want.1), "caps {caps} inverted {inverted}");
        near(got.2, want.2, 1e-3);
        assert!(folds(&out) * 1000 < out.tri.len(), "{} folds", folds(&out));
        // one way only: slits between tubes narrower than a voxel close
        let worst = par::map(out.pos.len(), |i| ends.iter().map(|&[a, b]| {
            let (p, l, d) = (out.pos[i], (b - a).len(), (b - a).norm());
            let (h, u) = (((p - a).dot(d) - l / 2.0).abs() - l / 2.0, (p - a - d * (p - a).dot(d)).len() - 0.05);
            v3(h.max(0.0), u.max(0.0), 0.0).len() + h.max(u).min(0.0)
        }).fold(9.0, f32::min).abs()).into_iter().fold(0.0, f32::max);
        assert!(worst < v, "{}", worst / v);
    }
}

/// rectangles pushed up into a solid, no two faces sharing a vertex, as letters come from outlines
fn letter(rects: &[[i32; 4]], h: f32) -> Mesh {
    let on = |x: i32, y: i32| rects.iter().any(|r| x >= r[0] && x < r[2] && y >= r[1] && y < r[3]);
    let mut m = Mesh::default();
    let mut quad = |q: [V3; 4]| { let n = m.pos.len() as u32; m.pos.extend(q); m.tri.extend([[n, n + 1, n + 2], [n, n + 2, n + 3]]); };
    for (x, y) in (0..144).map(|i| (i % 12, i / 12)).filter(|&(x, y)| on(x, y)) {
        let p = |i: i32, j: i32, z: f32| v3((x + i) as f32, (y + j) as f32, z);
        quad([p(0, 0, h), p(1, 0, h), p(1, 1, h), p(0, 1, h)]);
        quad([p(0, 0, 0.0), p(0, 1, 0.0), p(1, 1, 0.0), p(1, 0, 0.0)]);
        for (dx, dy, a, b) in [(-1, 0, (0, 1), (0, 0)), (1, 0, (1, 0), (1, 1)), (0, -1, (0, 0), (1, 0)), (0, 1, (1, 1), (0, 1))] {
            if !on(x + dx, y + dy) { quad([p(a.0, a.1, 0.0), p(b.0, b.1, 0.0), p(b.0, b.1, h), p(a.0, a.1, h)]); }
        }
    }
    m
}
#[test]
fn letters() {
    // E, B with its two holes, i with its dot
    let shapes: [(&[[i32; 4]], i32, usize); 3] = [
        (&[[0, 0, 2, 11], [0, 0, 8, 2], [0, 5, 6, 7], [0, 9, 8, 11]], 2, 1),
        (&[[0, 0, 2, 11], [6, 0, 8, 11], [0, 0, 8, 2], [0, 5, 8, 6], [0, 9, 8, 11]], -2, 1),
        (&[[0, 0, 2, 7], [0, 9, 2, 11]], 4, 2),
    ];
    for (rects, chi, n) in shapes {
        let m = letter(rects, 2.0);
        for (r, v) in [(Quat::ID, 0.31f32), (turn(), 0.31), (turn(), 0.6)] {
            for o in [Remesh::default(), SHARP, Remesh { adaptivity: 0.1, ..SHARP }] {
                let out = remesh(&moved(m.clone(), r, V3::splat(0.1)), v, &o).unwrap();
                solid(&out);
                assert_eq!((euler(&out), shells(&out)), (chi, n), "voxel {v}");
                near(volume(&out), volume(&m), volume(&m) * if o.keep_sharp { 0.02 } else { 0.2 });
            }
        }
    }
}

/// parts turned inside out that cross or touch others, and hollow things turned as a whole
#[test]
fn inverted_parts() {
    let o = Remesh { fill_inside: false, ..SHARP };
    let vol = |m: &[&Mesh]| { let r = remesh(&join(m), 0.05, &o).unwrap(); solid(&r); volume(&r) };
    let a = cube(V3::default(), 0.5);
    // starts inside and leaves through one side
    let bar = boxy(v3(-0.2, -0.2, -0.2), v3(1.0, 0.2, 0.2));
    near(vol(&[&a, &flip(bar.clone())]), 1.08, 0.01);
    near(vol(&[&flip(a.clone()), &bar]), 1.08, 0.01);
    near(vol(&[&flip(a.clone()), &flip(bar)]), 1.08, 0.01);
    // within the bounds of the ring but not within the ring
    let (ring, c) = (torus(0.6, 0.2, 64), cube(v3(0.4, 0.0, 0.0), 0.15));
    near(vol(&[&ring, &flip(c.clone())]), vol(&[&ring, &c]), 0.002);
    let hollow = join(&[&a, &flip(cube(V3::default(), 0.3)), &cube(V3::default(), 0.1)]);
    near(vol(&[&hollow]), 0.792, 0.005);
    near(vol(&[&flip(hollow)]), 0.792, 0.005);
    // an open box with two turned ones that share a corner and a face with it
    let mut open = a;
    open.tri.drain(2..4);
    near(vol(&[&open, &flip(cube(V3::splat(1.0), 0.5)), &flip(cube(v3(-1.0, 0.0, 0.0), 0.5))]), 3.0, 0.02);
    // open tubes with ends that all but touch
    let t = |a: V3, b: V3| tube(a, b, 0.2, 32, false);
    let (a, b) = (t(v3(-1.0, 0.0, 0.0), V3::default()), t(v3(0.21, 0.19, 0.0), v3(0.21, 1.2, 0.0)));
    near(vol(&[&a, &flip(b.clone())]), vol(&[&a, &b]), 1e-4);
}

/// thin and hollow things from a function, away from the origin, in wide bounds and with any slope
#[test]
fn thin_fields() {
    let (v, q, o) = (0.03, turn().conj(), v3(40.0, -30.0, 7.0));
    let list: [(f32, i32, Dist); 3] = [
        (1.0, 2, &|p| boxd(q.rot(p), v3(0.6, 0.5, 0.0152))),
        (70.0, 0, &|p| ((p.len() - 0.65).abs() - 0.03).max(p.z.abs() - 0.4)),
        (0.01, 0, &|p| torus_dist(p, 0.6, 0.05)),
    ];
    for (slope, chi, f) in list {
        let r = mesh_field((o - V3::splat(9.0), o + V3::splat(5.0)), v, &|p, out| for (out, p) in out.iter_mut().zip(p) { *out = f(*p - o) * slope; }).unwrap();
        solid(&r);
        assert_eq!((euler(&r), shells(&r)), (chi, 1), "slope {slope}");
        for p in &r.pos { near(f(*p - o), 0.0, v * 0.6); }
    }
}

#[test]
fn one_and_sixteen_threads() {
    let m = join(&[&ball(V3::default(), 0.5, 40), &flip(torus(0.5, 0.2, 48)), &moved(cube(V3::default(), 0.4), turn(), V3::default()), &tube(v3(-0.9, 0.0, 0.1), v3(0.9, 0.1, 0.0), 0.1, 20, false)]);
    let run = || {
        let o = Remesh { adaptivity: 0.05, ..SHARP };
        [remesh(&m, 0.013, &Remesh::default()), remesh(&m, 0.013, &o), mesh_field((V3::splat(-1.0), V3::splat(1.0)), 0.02, &|p, o| for (o, p) in o.iter_mut().zip(p) { *o = torus_dist(*p, 0.6, 0.2); })].map(Result::unwrap)
    };
    par::set_threads(1);
    let one = run();
    par::set_threads(16);
    let many = run();
    par::set_threads(0);
    for (a, b) in one.iter().zip(&many) { assert!(a.tri == b.tri && a.pos.iter().zip(&b.pos).all(|(a, b)| [a.x, a.y, a.z].map(f32::to_bits) == [b.x, b.y, b.z].map(f32::to_bits))); }
}

/// what a caller is told to do works
#[test]
fn errors_name_the_size() {
    let c = cube(V3::default(), 0.5);
    let e = |r: Res<Mesh>, want: &str| { let e = r.unwrap_err().0; assert!(e.contains(want), "{e}"); };
    let o = Remesh::default();
    e(remesh(&c, 9.0, &o), "use voxel <= 0.33 ");
    remesh(&c, 0.33, &o).unwrap();
    e(remesh(&c, 1e-4, &o), "use voxel >= 0.00087");
    e(remesh(&c, 1e-9, &o), "use voxel >= 0.0000077");
    e(remesh(&boxy(V3::splat(-3e38), V3::splat(3e38)), 0.1, &o), "use voxel >= 46");
    e(remesh(&Mesh::new(vec![V3::default(); 3], vec![[0, 1, 2]]), 0.1, &o), "no area");
    // legs thinner than a voxel under a table, then a leaf beside a cube
    let leg = |x: f32| boxy(v3(x, 0.0, -1.0), v3(x + 0.06, 0.06, 0.0));
    let table = join(&[&boxy(v3(-0.5, -0.5, -0.1), v3(0.5, 0.5, 0.1)), &leg(-0.413), &leg(0.355)]);
    e(remesh(&table, 0.1, &o), "2 of 3 parts (15% of the surface) are thinner than voxel 0.1 and would vanish; use voxel <= 0.029 ");
    remesh(&table, 0.029, &o).unwrap();
    let mut leaf = cube(V3::default(), 0.5);
    leaf.tri.truncate(2);
    e(remesh(&join(&[&c, &leaf]), 0.1, &o), "1 of 2 parts are open sheets");
    let b = (V3::splat(-1.0), V3::splat(1.0));
    let f = |p: &[V3], o: &mut [f32]| for (o, p) in o.iter_mut().zip(p) { *o = p.len() - 0.5; };
    e(mesh_field(b, 9.0, &f), "use voxel <= 0.25");
    e(mesh_field(b, 1e-4, &f), "use voxel >= 0.00063");
    e(mesh_field(b, 1e-9, &f), "use voxel >= 0.000016");
}

/// two boxes 5 km apart take the same mesh and no more memory than two side by side
#[test]
fn empty_space_is_free() {
    let far = |d: f32| {
        let m = join(&[&cube(V3::splat(-d), 0.5), &cube(V3::splat(d), 0.5)]);
        let s = soup::Soup::new(&m, 0.05).unwrap();
        (s.grid().unwrap().0.keys.len(), remesh(&m, 0.05, &Remesh::default()).unwrap())
    };
    let (a, b) = (far(1.0), far(2500.0));
    solid(&b.1);
    assert_eq!((shells(&b.1), euler(&b.1), b.0, b.1.tri.len()), (2, 4, a.0, a.1.tri.len()));
}

/// a fan round one edge and a crowd of loose triangles in one voxel must not take the square of their number
#[test]
fn crowds_stay_fast() {
    let n = 60_000u32;
    let mut s = 1u32;
    let mut r = || { s = s.wrapping_mul(1664525).wrapping_add(1013904223); (s >> 8) as f32 / 16777216.0 };
    let mut fan = vec![V3::default(), v3(0.0, 0.0, 1.0)];
    for _ in 0..n { fan.push(v3(r(), r(), r())); }
    let crowd: Vec<V3> = (0..3 * n).map(|_| v3(r(), r(), r()) * 0.1).collect();
    let t = std::time::Instant::now();
    for m in [Mesh::new(fan, (0..n).map(|i| [0, 1, i + 2]).collect()), Mesh::new(crowd, (0..n).map(|i| [3 * i, 3 * i + 1, 3 * i + 2]).collect())] {
        if let Ok(r) = remesh(&m, 0.09, &SHARP) { solid(&r); }
    }
    assert!(t.elapsed().as_secs() < 20, "{:?}", t.elapsed());
}
