//! Test meshes. Also included by examples/geo_bench.rs, so it depends on base only.
use base::{v3, Mesh, V3};
use std::f32::consts::TAU;

/// unit cube around the origin, n x n quads a side, shared vertices
pub fn grid_box(n: usize) -> Mesh {
    let mut id = std::collections::HashMap::new();
    let mut m = Mesh::default();
    for (n0, u, v) in [([1, 0, 0], [0, 1, 0], [0, 0, 1]), ([0, 1, 0], [0, 0, 1], [1, 0, 0]), ([0, 0, 1], [1, 0, 0], [0, 1, 0])] {
        for s in [1i32, -1] {
            let mut at = |i: usize, j: usize| {
                let c = [0, 1, 2].map(|k| s * n0[k] * n as i32 + u[k] * (2 * i as i32 - n as i32) + v[k] * (2 * j as i32 - n as i32));
                *id.entry(c).or_insert_with(|| { m.pos.push(V3::from(c.map(|x| x as f32 / (2 * n) as f32))); m.pos.len() as u32 - 1 })
            };
            for i in 0..n { for j in 0..n {
                let q = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)];
                for t in [[q[0], q[1], q[2]], [q[0], q[2], q[3]]] { m.tri.push(if s > 0 { t } else { [t[0], t[2], t[1]] }); }
            } }
        }
    }
    m
}
/// closed n x k grid from f(u, v) in turns, wrapping both ways
pub fn wrap(n: usize, k: usize, f: impl Fn(f32, f32) -> V3) -> Mesh {
    let mut m = Mesh::default();
    for i in 0..n { for j in 0..k { m.pos.push(f(i as f32 / n as f32, j as f32 / k as f32)); } }
    let at = |i: usize, j: usize| ((i % n) * k + j % k) as u32;
    for i in 0..n { for j in 0..k {
        let q = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)];
        m.tri.extend([[q[0], q[1], q[2]], [q[0], q[2], q[3]]]);
    } }
    m
}
pub fn torus(n: usize, k: usize) -> Mesh { wrap(n, k, |u, v| ring(u, v, 0.3)) }
fn ring(u: f32, v: f32, r: f32) -> V3 {
    let ((s, c), (t, d)) = ((u * TAU).sin_cos(), (v * TAU).sin_cos());
    v3((1.0 + r * d) * c, (1.0 + r * d) * s, r * t)
}
/// torus with bumps at several scales: a stand-in for a sculpted high poly
pub fn bumpy(n: usize, k: usize) -> Mesh {
    wrap(n, k, |u, v| {
        let (a, b) = (u * TAU, v * TAU);
        let r = 0.3 + 0.05 * (5.0 * a).sin() * (2.0 * b).cos() + 0.015 * (17.0 * a + 3.0 * b).sin() + 0.006 * (41.0 * a).cos() * (13.0 * b).sin();
        ring(u, v, r)
    })
}
/// prism over a counter-clockwise outline, caps cut into ears
#[allow(dead_code)]
pub fn prism(p: &[(f32, f32)], h: f32) -> Mesh {
    let n = p.len() as u32;
    let mut m = Mesh::default();
    for z in [0.0, h] { m.pos.extend(p.iter().map(|&(x, y)| v3(x, y, z))); }
    let cr = |a: u32, b: u32, c: u32| { let (a, b, c) = (p[a as usize], p[b as usize], p[c as usize]); (b.0 - a.0) * (c.1 - a.1) - (b.1 - a.1) * (c.0 - a.0) };
    let mut left: Vec<u32> = (0..n).collect();
    while left.len() > 2 {
        let l = left.len();
        let i = (0..l).find(|&i| {
            let (a, b, c) = (left[(i + l - 1) % l], left[i], left[(i + 1) % l]);
            cr(a, b, c) > 1e-9 && left.iter().all(|&q| [a, b, c].contains(&q) || !(cr(a, b, q) >= 0.0 && cr(b, c, q) >= 0.0 && cr(c, a, q) >= 0.0))
        }).unwrap();
        let t = [left[(i + l - 1) % l], left[i], left[(i + 1) % l]];
        m.tri.extend([[t[0], t[2], t[1]], t.map(|v| v + n)]);
        left.remove(i);
    }
    for i in 0..n { let j = (i + 1) % n; m.tri.extend([[i, j, j + n], [i, j + n, i + n]]); }
    m
}
#[allow(dead_code)]
pub fn volume(m: &Mesh) -> f32 {
    // from a corner of the mesh and in f64, so that it holds far from the origin
    let o = m.pos[0];
    let of = |f: usize| { let [a, b, c] = m.corners(f).map(|p| p - o); (0..3).map(|k| a[k] as f64 * b.cross(c)[k] as f64).sum::<f64>() };
    ((0..m.tri.len()).map(of).sum::<f64>() / 6.0) as f32
}
