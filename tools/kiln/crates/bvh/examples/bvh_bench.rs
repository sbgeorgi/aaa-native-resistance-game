//! cargo run --release --example bvh_bench -p bvh [triangles, default 500000]
//! Best of several runs on a lumpy closed surface with fine detail, and on loose triangles.
use base::{par, sys::peak_mem, v3, V3};
use bvh::{Bvh, Points, Ray};
use std::time::Instant;

struct Rng(u64);
impl Rng {
    fn f(&mut self) -> f32 { self.0 ^= self.0 << 13; self.0 ^= self.0 >> 7; self.0 ^= self.0 << 17; (self.0 >> 40) as f32 / (1u64 << 24) as f32 }
    fn v(&mut self) -> V3 { v3(self.f(), self.f(), self.f()) * 2.0 - V3::splat(1.0) }
    fn dir(&mut self) -> V3 { loop { let v = self.v(); if v.len2() < 1.0 && v.len2() > 0.01 { return v.norm(); } } }
}
fn lumpy(tris: usize) -> (Vec<V3>, Vec<[u32; 3]>) {
    let h = (tris as f64 / 4.0).sqrt() as u32;
    let w = h * 2;
    let p = (0..w * h).map(|k| {
        let (a, b) = ((k % w) as f32 / w as f32 * std::f32::consts::TAU, (k / w) as f32 / h as f32 * std::f32::consts::TAU);
        let r = 0.4 + 0.08 * (a * 9.0).sin() * (b * 5.0).cos() + 0.02 * (a * 61.0).sin() * (b * 47.0).sin();
        v3(a.cos() * (1.0 + r * b.cos()), a.sin() * (1.0 + r * b.cos()), r * b.sin())
    }).collect();
    let t = (0..w * h).flat_map(|k| {
        let (i, j) = (k % w, k / w);
        let (i1, j1) = ((i + 1) % w, (j + 1) % h);
        [[j * w + i, j * w + i1, j1 * w + i1], [j * w + i, j1 * w + i1, j1 * w + i]]
    }).collect();
    (p, t)
}
fn best(n: usize, mut f: impl FnMut()) -> f64 {
    (0..n).map(|_| { let t = Instant::now(); f(); t.elapsed().as_secs_f64() }).fold(f64::INFINITY, f64::min)
}

fn main() {
    let n: usize = std::env::args().nth(1).map_or(500_000, |a| a.parse().expect("triangle count"));
    let mut r = Rng(1);
    let soup: Vec<V3> = (0..n).flat_map(|_| { let c = r.v(); [c + r.v() * 0.01, c + r.v() * 0.01, c + r.v() * 0.01] }).collect();
    let soup = (soup, (0..n as u32).map(|i| [i * 3, i * 3 + 1, i * 3 + 2]).collect::<Vec<_>>());
    for (name, (p, t)) in [("surface", lumpy(n)), ("loose", soup)] {
        let ms = best(40, || drop(Bvh::new(&p, &t))) * 1e3;
        let b = Bvh::new(&p, &t);
        println!("{name}: {} triangles, build {ms:.1} ms, {:.1} bytes/triangle, {} threads", t.len(), b.bytes() as f64 / t.len() as f64, par::threads());
        let (lo, hi) = b.bounds();
        let m = 1 << 18;
        // directions and origins without any order
        let random: Vec<Ray> = (0..m).map(|_| { let u = r.v() * 0.5 + V3::splat(0.5); Ray { o: lo + (hi - lo) * u, d: r.dir(), tmin: 0.0, tmax: f32::INFINITY } }).collect();
        // what an occlusion bake casts: hemisphere rays, 16 a point, points in texel order
        let mut ao = |far: f32| -> Vec<Ray> {
            (0..m / 16).flat_map(|k| {
                let f = t[k * t.len() / (m / 16)].map(|i| p[i as usize]);
                let nr = (f[1] - f[0]).cross(f[2] - f[0]).norm();
                let o = (f[0] + f[1] + f[2]) / 3.0 + nr * 1e-4;
                (0..16).map(|_| Ray { o, d: (nr + r.dir() * 0.999).norm(), tmin: 0.0, tmax: far }).collect::<Vec<_>>()
            }).collect()
        };
        for (kind, rays) in [("random", random), ("occlusion, unlimited", ao(f32::INFINITY)), ("occlusion, 0.2 far", ao(0.2))] {
            let (mut hits, mut any) = (vec![None; m], vec![false; m]);
            let rate = |s: f64| m as f64 / s * 1e-6;
            const G: usize = 2048;
            let hit = rate(best(40, || par::chunks(&mut hits, G, |c, o| for (r, h) in rays[c * G..].iter().zip(o) { *h = b.hit(r.o, r.d, r.tmin, r.tmax) })));
            let hit_n = rate(best(40, || b.hit_n(&rays, &mut hits)));
            let blk = rate(best(40, || par::chunks(&mut any, G, |c, o| for (r, h) in rays[c * G..].iter().zip(o) { *h = b.blocked(r.o, r.d, r.tmin, r.tmax) })));
            let blk_n = rate(best(40, || b.blocked_n(&rays, &mut any)));
            let share = any.iter().filter(|&&x| x).count() * 100 / m;
            println!("  {kind} ({share}% hit), M rays/s: hit {hit:.1}, hit_n {hit_n:.1}, blocked {blk:.1}, blocked_n {blk_n:.1}");
        }
        let q: Vec<V3> = (0..1 << 17).map(|_| r.v() * 1.5).collect();
        let on: Vec<V3> = q.iter().enumerate().map(|(i, &v)| p[i * p.len() / q.len()] + v * 0.005).collect();
        let mps = |q: &[V3], f: &(dyn Fn(V3) -> f32 + Sync)| { let mut o = vec![0f32; q.len()]; q.len() as f64 / best(5, || par::chunks(&mut o, 512, |c, o| for (q, o) in q[c * 512..].iter().zip(o) { *o = f(*q); })) * 1e-6 };
        let near = |p: V3| b.nearest(p, f32::INFINITY).unwrap().d;
        println!("  nearest, M/s: random points {:.2}, close to the surface {:.2}", mps(&q, &near), mps(&on, &near));
        let ms = Instant::now();
        b.winding(q[0]);
        println!("  winding: table {:.1} ms, then {:.2} M/s random, {:.2} M/s close; {:.1} bytes/triangle with it", ms.elapsed().as_secs_f64() * 1e3, mps(&q, &|p| b.winding(p)), mps(&on, &|p| b.winding(p)), b.bytes() as f64 / t.len() as f64);
        let ms = best(5, || drop(Points::new(&p))) * 1e3;
        let k = Points::new(&p);
        println!("  points: {} built in {ms:.1} ms, nearest {:.2} M/s", p.len(), mps(&on, &|p| k.nearest(p, f32::INFINITY).unwrap().1));
    }
    println!("peak memory {} MB (rays and meshes of the bench included)", peak_mem() >> 20);
}
