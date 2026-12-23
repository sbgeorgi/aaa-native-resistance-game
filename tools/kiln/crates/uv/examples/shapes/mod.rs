//! Test shapes, shared by the bench and the unit tests.
#![allow(dead_code)]
use base::*;
use std::f32::consts::TAU;

/// rows * cols points; `wrap` closes the columns
pub fn grid(rows: usize, cols: usize, wrap: bool, f: impl Fn(f32, f32) -> V3) -> Mesh {
    let mut m = Mesh::default();
    for r in 0..rows { for c in 0..cols { m.pos.push(f(r as f32 / (rows - 1) as f32, c as f32 / if wrap { cols } else { cols - 1 } as f32)); } }
    let id = |r: usize, c: usize| (r * cols + c % cols) as u32;
    for r in 0..rows - 1 { for c in 0..if wrap { cols } else { cols - 1 } {
        let (a, b, d, e) = (id(r, c), id(r, c + 1), id(r + 1, c + 1), id(r + 1, c));
        m.tri.push([a, b, d]);
        m.tri.push([a, d, e]);
    } }
    m
}
/// tube around the z axis with radius r(height share)
pub fn lathe(h: f32, rows: usize, cols: usize, r: impl Fn(f32) -> f32) -> Mesh {
    grid(rows, cols, true, |t, a| { let (s, c) = (a * TAU).sin_cos(); v3(c * r(t), s * r(t), t * h) })
}
pub fn cap(m: &mut Mesh, ring: std::ops::Range<u32>, up: bool) {
    let c = ring.clone().fold(V3::default(), |s, i| s + m.pos[i as usize]) / ring.len() as f32;
    let k = m.pos.len() as u32;
    m.pos.push(c);
    let n = ring.len() as u32;
    for i in 0..n { let (a, b) = (ring.start + i, ring.start + (i + 1) % n); m.tri.push(if up { [k, a, b] } else { [k, b, a] }); }
}
pub fn cylinder(h: f32, r: f32, rows: usize, cols: usize) -> Mesh {
    let mut m = lathe(h, rows, cols, |_| r);
    let n = m.pos.len() as u32;
    cap(&mut m, 0..cols as u32, false);
    cap(&mut m, n - cols as u32..n, true);
    m
}
pub fn cuboid(x: f32, y: f32, z: f32) -> Mesh {
    let p = (0..8).map(|i| v3(if i & 1 > 0 { x } else { 0.0 }, if i & 2 > 0 { y } else { 0.0 }, if i & 4 > 0 { z } else { 0.0 })).collect();
    let f = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]];
    Mesh::new(p, f.iter().flat_map(|q| [[q[0], q[1], q[2]], [q[0], q[2], q[3]]]).collect())
}
/// closed ball with bumps
pub fn blob(r: f32, rows: usize, cols: usize, bump: f32) -> Mesh {
    let at = |t: f32, a: f32| {
        let ((s, c), (sa, ca)) = ((t * TAU * 0.5).sin_cos(), (a * TAU).sin_cos());
        let d = v3(s * ca, s * sa, -c);
        d * (r * (1.0 + bump * ((d.x * 5.0 + 1.0).sin() * (d.y * 4.0).cos() + (d.z * 6.0).sin() * 0.5)))
    };
    let mut m = grid(rows, cols, true, |t, a| at((t * (rows - 1) as f32 + 1.0) / (rows + 1) as f32, a));
    let n = m.pos.len() as u32;
    cap(&mut m, 0..cols as u32, false);
    cap(&mut m, n - cols as u32..n, true);
    m
}
/// curved tapering tube (horn, tentacle, handle)
pub fn horn(len: f32, r0: f32, r1: f32, bend: f32, rows: usize, cols: usize) -> Mesh {
    grid(rows, cols, true, |t, a| {
        let (s, c) = (a * TAU).sin_cos();
        let (r, w) = (r0 + (r1 - r0) * t, bend * t);
        let k = len / bend;
        let out = v3(-w.cos(), 0.0, w.sin());
        v3(k - k * w.cos(), 0.0, k * w.sin()) - out * (r * -c) + v3(0.0, r * s, 0.0)
    })
}
pub fn place(mut m: Mesh, turn: Quat, at: V3) -> Mesh { for p in &mut m.pos { *p = turn.rot(*p) + at; } m }
/// a kit of parts, about 5000 triangles for `n` = 1
pub fn kit(n: usize) -> Mesh {
    let mut all = vec![];
    for i in 0..n * 10 {
        let k = 0.6 + 0.09 * (i * 7 % 10) as f32;
        let q = Quat::axis_angle(v3(0.3, 0.5 + i as f32 * 0.1, 0.8).norm(), i as f32 * 0.7);
        for (j, m) in [cuboid(0.3 * k, 0.2, 0.25), cuboid(1.2 * k, 0.12, 0.05), cylinder(0.5 * k, 0.08, 3, 14), lathe(0.5, 9, 14, |t| k * (0.12 + 0.05 * (t * 5.0).sin())),
            horn(0.9 * k, 0.07, 0.02, 1.2, 9, 8), blob(0.15 * k, 7, 10, 0.1), cuboid(0.05, 0.08, 0.1)].into_iter().enumerate() {
            all.push(place(m, q, v3(i as f32 * 2.0, j as f32 * 2.0, 0.0)));
        }
    }
    Mesh::concat(&all.iter().collect::<Vec<_>>()).unwrap()
}
/// `n` flat charts of mixed kinds, uv per corner in metres and chart per triangle: rectangles, strips, discs, Ls, arcs, triangles, blobs
pub fn mixed(n: usize) -> (Vec<V2>, Vec<u32>) {
    let mut seed = 7u32;
    let mut rnd = |a: f32, b: f32| { seed = seed.wrapping_mul(1664525).wrapping_add(1013904223); a + (b - a) * ((seed >> 8) as f32 / (1 << 24) as f32) };
    let (mut uv, mut id) = (vec![], vec![]);
    for c in 0..n as u32 {
        let k = 0.25 * (rnd(0.0, 1.0) * 1.6).exp();
        // every shape is a band between two curves
        let kind = c % 7;
        let (a, b, d) = (rnd(0.3, 1.0), rnd(0.5, 2.6), rnd(0.0, 6.0));
        let steps = 24;
        let band = |t: f32| -> (V2, V2) { match kind {
            0 => (v2(t, 0.0), v2(t, a)),
            1 => (v2(t * 3.0, 0.0), v2(t * 3.0, 0.15 + 0.2 * a)),
            2 => { let s = (t * TAU * 0.5).sin() * 0.5; let x = -(t * TAU * 0.5).cos() * 0.5; (v2(x, -s), v2(x, s)) }
            3 => if t < 0.5 { (v2(t * 2.0, 0.0), v2(t * 2.0, 0.3)) } else { (v2(1.0 + (t - 0.5) * 0.6, 0.0), v2(1.0 + (t - 0.5) * 0.6, if t < 0.53 { 0.3 } else { 1.2 * a })) },
            4 => { let w = (t - 0.5) * b; (v2(w.sin(), w.cos()) * 0.6, v2(w.sin(), w.cos()) * 1.0) }
            5 => (v2(t, 0.0), v2(t, (t * 0.98 + 0.02) * (0.5 + a))),
            _ => { let s = (t * TAU * 0.5).sin() * 0.45 + 0.01; let w = 0.12 * (t * 9.0 + d).sin(); (v2(t * 1.3, w - s), v2(t * 1.3, w + s * (0.8 + 0.4 * (t * 7.0).cos()))) }
        } };
        for i in 0..steps {
            let ((p, q), (r, s)) = (band(i as f32 / steps as f32), band((i + 1) as f32 / steps as f32));
            // arcs run clockwise in t, outer side second: keep counter-clockwise
            for t in [[p, r, s], [p, s, q]] { uv.extend(t.map(|x| x * k)); id.push(c); }
        }
    }
    (uv, id)
}

/// name and maker (size factor -> mesh) of meshes that break unwrappers
pub fn nasty() -> Vec<(&'static str, fn(usize) -> Mesh)> {
    vec![
        ("sphere", |k| { let s = (k as f32).sqrt(); blob(1.0, (32.0 * s) as usize, (48.0 * s) as usize, 0.0) }),
        ("torus", |k| { let s = (k as f32).sqrt(); torus(1.0, 0.35, (60.0 * s) as usize, (30.0 * s) as usize) }),
        ("spiky", |k| { let s = (k as f32).sqrt(); blob(1.0, (40.0 * s) as usize, (60.0 * s) as usize, 0.6) }),
        ("terrain", |k| { let n = (50.0 * (k as f32).sqrt()) as usize; grid(n, n, false, |r, c| v3(c, r, 0.15 * (c * 9.0).sin() * (r * 7.0).cos() + 0.03 * (c * 31.0 + r * 23.0).sin())) }),
        ("plane", |k| { let n = (50.0 * (k as f32).sqrt()) as usize; grid(n, n, false, |r, c| v3(c, r, 0.0)) }),
        ("boxes", |k| scatter(500 * k, |i, _| cuboid(0.1 + 0.01 * (i % 17) as f32, 0.2, 0.05 + 0.02 * (i % 5) as f32))),
        ("spikes", |k| scatter(60 * k, |i, _| lathe(1.0 + i as f32 * 0.02, 2, 5 + i % 9, |t| 0.01 * (1.0 - t)))),
        ("wires", |k| scatter(20 * k, |i, _| lathe(6.0, 3, 6 + i % 3, |_| 0.004))),
        ("ribbons", |k| scatter(20, move |i, _| grid(120 * k, 2, false, |t, a| { let (s, c) = (t * 9.0 + i as f32).sin_cos(); v3(c, s, t * 0.5 + 0.02 * a) }))),
        ("longstrip", |k| grid(2, 2500 * k, false, |r, c| v3(c * 20.0, 0.02 * r, 0.05 * (c * 40.0).sin()))),
        ("fan", |k| { let mut m = Mesh::default(); let n = 2000 * k as u32; for i in 0..n { let (s, c) = (i as f32 / n as f32 * TAU).sin_cos(); m.pos.push(v3(c, s, 0.0)); } cap(&mut m, 0..n, true); m }),
        ("drill", |k| grid(400 * k, 5, false, |t, a| { let (s, c) = (t * 60.0).sin_cos(); v3(c * (a - 0.5) * 0.2, s * (a - 0.5) * 0.2, t * 3.0) })),
        ("moebius", |k| grid(100 * k, 8, false, |t, a| { let ((s, c), (h, g)) = ((t * TAU).sin_cos(), (t * TAU * 0.5).sin_cos()); let r = 1.0 + (a - 0.5) * 0.5 * g; v3(r * c, r * s, (a - 0.5) * 0.5 * h) })),
        ("onetri", |k| scatter(1000 * k, |_, r| Mesh::new(vec![v3(0.0, 0.0, 0.0), v3(0.2 + r(1.0), 0.0, 0.0), v3(r(1.0), 0.1 + r(1.0), 0.0)], vec![[0, 1, 2]]))),
        ("tiny", |k| scatter(5000 * k, |_, r| cuboid_face(0.02 + r(0.03), 0.02 + r(0.03)))),
        ("bigsmall", |k| Mesh::concat(&[&scatter(400 * k, |_, r| cuboid_face(0.002 + r(0.003), 0.002 + r(0.02))), &grid(9, 9, false, |r, c| v3(c, r - 5.0, 0.0))]).unwrap()),
        ("lace", |k| { let mut m = torus(1.0, 0.35, 40 * k, 24); let n = m.tri.len(); // repeated, collapsed and doubled triangles, vertices moved onto neighbours
            for t in (0..n).step_by(7) { let [a, b, c] = m.tri[t]; m.tri.extend([[a, a, b], [c, b, c]]); if t % 3 == 0 { m.tri.push([a, b, c]); } if t % 5 == 0 { m.pos[a as usize] = m.pos[b as usize]; } }
            m }),
        ("sieve", |k| { let n = (70.0 * (k as f32).sqrt()) as usize; let mut m = grid(n, n, false, |r, c| v3(c, r, 0.0)); let mut i = 0u32; m.tri.retain(|_| { i += 1; (i / 2).wrapping_mul(0x9E37_79B1) >> 24 > 90 }); m }),
        ("stairs", |k| { let n = 300 * k; let mut m = Mesh::default(); for i in 0..=n { for x in 0..2 { m.pos.push(v3(x as f32, (i / 2) as f32 * 0.2, i.div_ceil(2) as f32 * 0.2)); } } for i in 0..n as u32 * 2 { m.tri.push(if i % 2 == 0 { [i, i + 1, i + 3] } else { [i - 1, i + 2, i + 1] }); } m }),
        ("facets", |k| { let n = (40.0 * (k as f32).sqrt()) as usize; let mut s = 5u32; let mut m = grid(n, n, false, |r, c| v3(c, r, 0.0)); for p in &mut m.pos { s = s.wrapping_mul(1664525).wrapping_add(1013904223); p.z = (s >> 8) as f32 / (1 << 24) as f32 * 1.5 / n as f32; } m }),
    ]
}
pub fn torus(r: f32, s: f32, around: usize, tube: usize) -> Mesh {
    let mut m = grid(around + 1, tube, true, |t, a| { let ((sa, ca), (sb, cb)) = ((t * TAU).sin_cos(), (a * TAU).sin_cos()); let d = r + s * cb; v3(d * ca, d * sa, s * sb) });
    let n = (around * tube) as u32;
    for t in &mut m.tri { *t = t.map(|i| i % n); t.swap(1, 2); }
    m.pos.truncate(n as usize);
    m
}
fn cuboid_face(x: f32, y: f32) -> Mesh { Mesh::new(vec![v3(0.0, 0.0, 0.0), v3(x, 0.0, 0.0), v3(x, y, 0.0), v3(0.0, y, 0.0)], vec![[0, 1, 2], [0, 2, 3]]) }
/// n parts, each turned its own way, on a grid of places; the maker gets a source of random numbers below its argument
fn scatter(n: usize, part: impl Fn(usize, &mut dyn FnMut(f32) -> f32) -> Mesh) -> Mesh {
    let mut s = 3u32;
    let mut rnd = |a: f32| { s = s.wrapping_mul(1664525).wrapping_add(1013904223); a * ((s >> 8) as f32 / (1 << 24) as f32) };
    let side = (n as f32).sqrt().ceil() as usize;
    let all: Vec<Mesh> = (0..n).map(|i| { let m = part(i, &mut rnd); place(m, Quat::axis_angle(v3(0.2, 0.9, 0.1 + (i % 7) as f32).norm(), i as f32), v3((i % side) as f32 * 2.0, (i / side) as f32 * 2.0, 0.0)) }).collect();
    Mesh::concat(&all.iter().collect::<Vec<_>>()).unwrap()
}
