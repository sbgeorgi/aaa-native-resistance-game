//! cargo run --release --example vox_bench -p vox [threads]: best of 7 runs, plus a hash that must not depend on the thread count
use base::{hash::Hasher, par, sys, v3, Mesh, V3};
use vox::{mesh_field, mesh_field_with, remesh, Remesh};

/// a bumpy ball of 4 n^2 triangles
fn ball(c: V3, r: f32, n: u32) -> Mesh {
    let mut m = Mesh::default();
    for i in 0..=n { for j in 0..2 * n {
        let (a, b) = (i as f32 / n as f32 * std::f32::consts::PI, j as f32 / n as f32 * std::f32::consts::PI);
        let d = if i == 0 || i == n { v3(0.0, 0.0, if i == 0 { -1.0 } else { 1.0 }) } else { v3(a.sin() * b.cos(), a.sin() * b.sin(), -a.cos()) };
        m.pos.push(c + d * r * (1.0 + 0.02 * (d.x * 9.0).sin() * (d.y * 11.0).sin() * (d.z * 7.0).cos()));
    } }
    for i in 0..n { for j in 0..2 * n {
        let (a, b) = (i * 2 * n + j, i * 2 * n + (j + 1) % (2 * n));
        m.tri.push([a, b, b + 2 * n]);
        m.tri.push([a, b + 2 * n, a + 2 * n]);
    } }
    m
}
fn run(name: &str, f: impl Fn() -> Mesh) {
    let mut best = f64::INFINITY;
    let mut m = Mesh::default();
    for _ in 0..7 {
        let t = std::time::Instant::now();
        m = f();
        best = best.min(t.elapsed().as_secs_f64() * 1e3);
    }
    let mut h = Hasher::default();
    for p in &m.pos { h.floats(&[p.x, p.y, p.z]); }
    for t in &m.tri { h.write(&t.map(u32::to_le_bytes).concat()); }
    println!("{name:<44} {best:7.1} ms  {:>8} tris  {}  peak {} MB", m.tri.len(), &h.hex()[..12], sys::peak_mem() >> 20);
}

fn main() {
    if let Some(n) = std::env::args().nth(1) { par::set_threads(n.parse().expect("thread count")); }
    println!("{} threads", par::threads());
    let parts: Vec<Mesh> = (0..8).map(|i| ball(v3((i & 1) as f32 * 0.6, (i >> 1 & 1) as f32 * 0.6, (i >> 2) as f32 * 0.6), 0.45, 125)).collect();
    let mut soup = Mesh::concat(&parts.iter().collect::<Vec<_>>()).unwrap();
    println!("8 overlapping bumpy balls, {} triangles", soup.tri.len());
    let v = 0.0102;
    run("remesh", || remesh(&soup, v, &Remesh::default()).unwrap());
    run("remesh sharp", || remesh(&soup, v, &Remesh { keep_sharp: true, ..Default::default() }).unwrap());
    run("remesh sharp, adaptive 0.05", || remesh(&soup, v, &Remesh { keep_sharp: true, adaptivity: 0.05, ..Default::default() }).unwrap());
    let mut i = 0;
    soup.tri.retain(|_| { i += 1; i % 5000 != 0 });
    run("remesh with 100 holes (weld and close)", || remesh(&soup, v, &Remesh::default()).unwrap());
    drop(soup);
    let small = ball(V3::default(), 0.5, 40);
    run("12.8k triangles up to 300k", || remesh(&small, 0.0056, &Remesh::default()).unwrap());
    let n = std::sync::atomic::AtomicUsize::new(0);
    let f = |p: &[V3], o: &mut [f32]| {
        n.fetch_add(p.len(), std::sync::atomic::Ordering::Relaxed);
        for (o, p) in o.iter_mut().zip(p) { let a = v3((p.x * p.x + p.y * p.y).sqrt() - 0.6, p.z, 0.0).len() - 0.25; let q = p.abs() - V3::splat(0.5); *o = a.min(q.max(V3::splat(0.0)).len() + q.max_el().min(0.0)); }
    };
    let b = (V3::splat(-1.0), V3::splat(1.0));
    run("mesh_field torus + box", || mesh_field(b, 2.0 / 256.0, &f).unwrap());
    println!("  {:.2} M samples of {:.1} M lattice points", n.load(std::sync::atomic::Ordering::Relaxed) as f64 / 7e6, 256f64.powi(3) / 1e6);
    run("same, adaptive 0.05", || mesh_field_with(b, 2.0 / 256.0, &Remesh { keep_sharp: true, adaptivity: 0.05, fill_inside: false }, &f).unwrap());
}
