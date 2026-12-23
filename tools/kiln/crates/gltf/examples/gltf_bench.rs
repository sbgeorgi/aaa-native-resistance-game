//! Best of 9 runs of write and read, per layout: cargo run --release --example gltf_bench -p gltf
use base::{v3, Dom, Mesh};
use gltf::*;
use std::time::Instant;

fn grid(n: usize) -> Mesh {
    let mut m = Mesh::default();
    let (mut nor, mut uv) = (vec![], vec![]);
    for y in 0..n { for x in 0..n {
        let (u, v) = (x as f32 / (n - 1) as f32, y as f32 / (n - 1) as f32);
        m.pos.push(v3(u, v, (u * 9.0).sin() * (v * 7.0).cos() * 0.1));
        let k = v3(-(u * 9.0).cos(), (v * 7.0).sin(), 1.5).norm();
        nor.extend([k.x, k.y, k.z]);
        uv.extend([u, v]);
    } }
    for y in 0..n as u32 - 1 { for x in 0..n as u32 - 1 {
        let i = y * n as u32 + x;
        m.tri.extend([[i, i + 1, i + n as u32], [i + 1, i + n as u32 + 1, i + n as u32]]);
    } }
    m.set("normal", Dom::Vert, 3, nor);
    m.set("uv", Dom::Vert, 2, uv);
    m
}
fn best<T>(mut f: impl FnMut() -> T) -> (f64, T) {
    let (mut b, mut r) = (f64::MAX, None);
    for _ in 0..9 { let t = Instant::now(); let v = f(); b = b.min(t.elapsed().as_secs_f64() * 1e3); r = Some(v); }
    (b, r.unwrap())
}
fn main() {
    for n in [51, 225, 501] {
        let mesh = grid(n);
        let tris = mesh.tri.len();
        let s = Scene { nodes: vec![Node { mesh: Some(0), ..Node::default() }], meshes: vec![Geo { prims: vec![Prim { mesh, material: None }], ..Geo::default() }], ..Scene::default() };
        for (name, o) in [("plain", WriteOpts::plain()), ("packed", WriteOpts::packed()), ("packed_pos", WriteOpts::packed_pos())] {
            let (w, f) = best(|| write(&s, &o).unwrap());
            let (r, _) = best(|| read(&f).unwrap());
            println!("{tris:>7} tris {name:<10} write {w:7.2} ms  read {r:6.2} ms  {:>9} bytes", f.len());
        }
    }
}
