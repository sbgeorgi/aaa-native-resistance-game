//! Low-discrepancy points and the occlusion rays that use them.
use base::{simd::{F8, I8}, V3};
use bvh::{Bvh, Ray};

/// Owen scramble of bit-reversed numbers: each bit flips depending on the lower ones only (Laine and Karras 2011, with the constants
/// Vegdahl published in 2021, which spread small sets better).
#[inline(always)]
fn scramble(x: I8, seed: u32) -> I8 {
    let k = |v: u32| I8::splat(v as i32);
    let x = (x ^ x * k(0x3d20adea)) + k(seed);
    let x = x * k((seed >> 16) | 1);
    let x = x ^ x * k(0x05526c56);
    x ^ x * k(0x53a22864)
}
pub const fn mix(a: u32, b: u32) -> u32 {
    let mut x = a.wrapping_mul(0x9e3779b1) ^ b.wrapping_add(0x7f4a7c15);
    x = (x ^ (x >> 16)).wrapping_mul(0x85ebca6b);
    x = (x ^ (x >> 13)).wrapping_mul(0xc2b2ae35);
    x ^ (x >> 16)
}
#[inline(always)]
fn reverse(mut x: I8) -> I8 {
    for (s, m) in [(1, 0x5555_5555), (2, 0x3333_3333), (4, 0x0f0f_0f0f), (8, 0x00ff_00ff)] {
        x = (x.shr_u(s) & I8::splat(m)) | ((x & I8::splat(m)) << s);
    }
    x.shr_u(16) | (x << 16)
}
/// reversed bits to 0..1, never 1
#[inline(always)]
fn unit(x: I8) -> F8 { reverse(x).shr_u(8).to_f() * F8::splat(1.0 / (1 << 24) as f32) }
/// The seeds one pattern needs.
#[derive(Clone, Copy)]
pub struct Seed([u32; 4]);
impl Seed { pub const fn new(s: u32) -> Seed { Seed([mix(s, 0), mix(s, 1), mix(s, 2), mix(s, 3)]) } }
/// Third Sobol dimension (polynomial x^2 + x + 1, start 1, 3), columns bit-reversed. Runs longer than 2^20 points repeat it, which nothing here sees.
const THIRD: [u32; 20] = {
    let (mut m, mut c, mut k) = ([1u32, 3], [0; 20], 0);
    while k < 20 {
        c[k] = (m[0] << (31 - k)).reverse_bits();
        m = [m[1], (m[1] << 1) ^ (m[0] << 2) ^ m[0]];
        k += 1;
    }
    c
};
/// Points `i..i + 8` of the scrambled three-dimensional Sobol sequence. Any 2^k points of an aligned block are evenly spread, the first two
/// dimensions perfectly so. The order is first shuffled inside every aligned power-of-two block, so that
/// patterns with different seeds do not correlate.
#[inline(always)]
pub fn net(i: u32, s: &Seed) -> [F8; 3] {
    let i = reverse(I8::splat(i as i32) + I8::load(&[0, 1, 2, 3, 4, 5, 6, 7]));
    let x = reverse(scramble(i, s.0[0]));
    // the Pascal matrix mod 2 as five butterflies
    let mut y = x;
    for (s, m) in [(1, 0x5555_5555), (2, 0x3333_3333), (4, 0x0f0f_0f0f), (8, 0x00ff_00ff), (16, 0xffff)] { y = y ^ (y.shr_u(s) & I8::splat(m)); }
    let mut z = I8::splat(0);
    for (k, c) in THIRD.iter().enumerate() { z = z ^ (((x << (31 - k as i32)) >> 31) & I8::splat(*c as i32)); }
    [unit(scramble(x, s.0[1])), unit(scramble(y, s.0[2])), unit(scramble(z, s.0[3]))]
}
/// Texels in Z order take consecutive runs of the sequence, so neighbours complete each other's pattern and the error of a texel is
/// cancelled by the ones next to it (Ahmed and Wonka 2020).
pub fn morton(x: usize, y: usize) -> u32 {
    let part = |v: usize| {
        let mut v = v as u32 & 0xffff;
        v = (v | v << 8) & 0x00ff_00ff;
        v = (v | v << 4) & 0x0f0f_0f0f;
        v = (v | v << 2) & 0x3333_3333;
        (v | v << 1) & 0x5555_5555
    };
    part(x) | part(y) << 1
}

/// One kind of occlusion query.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Probe { pub radius: f32, pub falloff: f32, pub inside: bool, pub local: bool }

/// Where occlusion rays start: position, unit shading normal, unit facet normal on the same side, triangle.
#[derive(Clone, Copy)]
pub struct Spot { pub p: V3, pub n: V3, pub ng: V3, pub tri: u32 }

/// What occlusion rays can meet.
pub struct Scene<'a> {
    pub own: &'a Bvh,
    pub tri: &'a [[u32; 3]],
    /// piece of every vertex of `own`; needed for local probes
    pub piece: Option<&'a [u32]>,
    pub extra: Option<&'a Bvh>,
}
impl Scene<'_> {
    /// How far a ray must start off the surface to miss it.
    pub fn eps(&self) -> f32 {
        let (lo, hi) = self.own.bounds();
        4e-6 * lo.abs().max(hi.abs()).max_el()
    }
    /// Occlusion rays `first..first + 8` of a sequence, cosine-weighted, each from its own point.
    #[inline]
    pub fn aim(&self, spots: [&Spot; 8], q: &Probe, first: u32, seed: &Seed) -> [Ray; 8] {
        let [r, a, l] = net(first, seed);
        let (s, c) = (a * F8::splat(std::f32::consts::TAU)).sin_cos();
        let one = F8::splat(1.0);
        let side = r.sqrt();
        let (x, y, z, eps) = ((c * side).arr(), (s * side).arr(), (one - r).sqrt().arr(), self.eps());
        // a ray of random length L with P(L > t) = (1 - t/radius)^falloff counts a hit at t with exactly that weight,
        // and needs no nearest hit
        let far = if q.falloff == 0.0 { [q.radius; 8] }
            else if q.falloff == 1.0 { ((one - l) * F8::splat(q.radius)).arr() }
            else { l.arr().map(|l| q.radius * (1.0 - l.powf(1.0 / q.falloff))) };
        std::array::from_fn(|k| {
            let (n, ng) = if q.inside { (-spots[k].n, -spots[k].ng) } else { (spots[k].n, spots[k].ng) };
            let (t, b) = n.frame();
            let d = t * x[k] + b * y[k] + n * z[k];
            // a smooth normal lets rays dip below the facet: mirror them back up
            Ray { o: spots[k].p + ng * eps, d: d - ng * (d.dot(ng).min(0.0) * 2.0), tmin: 0.0, tmax: far[k] }
        })
    }
    /// Which rays are stopped; `face(i)` is the triangle ray i starts on. More than 2048 rays go to all threads.
    pub fn shut(&self, rays: &[Ray], q: &Probe, face: impl Fn(usize) -> u32) -> Vec<bool> {
        if let (true, Some(piece)) = (q.local, self.piece) {
            let of = |f: u32| piece[self.tri[f as usize][0] as usize];
            return rays.iter().enumerate().map(|(i, r)| { let me = of(face(i)); self.own.hit_if(r.o, r.d, r.tmin, r.tmax, &|f| of(f) == me).is_some() }).collect();
        }
        let mut shut = vec![false; rays.len()];
        self.own.blocked_n(rays, &mut shut);
        if let (false, Some(e)) = (q.inside, self.extra) { for (s, r) in shut.iter_mut().zip(rays) { *s = *s || e.blocked(r.o, r.d, r.tmin, r.tmax); } }
        shut
    }
    /// Share of `rays` rays from one point that nothing stops.
    pub fn open(&self, s: Spot, q: &Probe, rays: u32, seed: &Seed) -> f32 {
        let all: Vec<Ray> = (0..rays).step_by(8).flat_map(|i| self.aim([&s; 8], q, i, seed).into_iter().take((rays - i) as usize)).collect();
        self.shut(&all, q, |_| s.tri).iter().filter(|s| !**s).count() as f32 / rays as f32
    }
}
/// For every vertex the lowest vertex it is connected to by triangles.
pub fn pieces(tri: &[[u32; 3]], verts: usize) -> Vec<u32> {
    let mut p: Vec<u32> = (0..verts as u32).collect();
    fn root(p: &mut [u32], mut i: u32) -> u32 {
        while p[i as usize] != i { p[i as usize] = p[p[i as usize] as usize]; i = p[i as usize]; }
        i
    }
    for t in tri {
        for (a, b) in [(t[0], t[1]), (t[1], t[2])] {
            let (a, b) = (root(&mut p, a), root(&mut p, b));
            p[a.max(b) as usize] = a.min(b);
        }
    }
    for i in 0..verts as u32 { p[i as usize] = root(&mut p, i); }
    p
}

#[cfg(test)]
mod tests {
    use super::*;
    use base::v3;
    #[test]
    fn every_block_of_16_is_a_net() {
        for (seed, block) in [(1, 0), (7, 3), (99, 1000)] {
            let s = Seed::new(seed);
            let p: Vec<[f32; 3]> = [0, 8].iter().flat_map(|k| { let q = net(block * 16 + k, &s).map(|q| q.arr()); (0..8).map(move |i| [q[0][i], q[1][i], q[2][i]]) }).collect();
            assert!(p.iter().flatten().all(|x| (0.0..1.0).contains(x)));
            for (w, h, a, b) in [(16, 1, 0, 1), (8, 2, 0, 1), (4, 4, 0, 1), (2, 8, 0, 1), (1, 16, 0, 1), (16, 1, 2, 0)] {
                let mut seen = [0; 16];
                for q in &p { seen[(q[a] * w as f32) as usize + w * (q[b] * h as f32) as usize] += 1; }
                assert_eq!(seen, [1; 16], "seed {seed} block {block}, {w}x{h} boxes");
            }
        }
    }
    #[test]
    fn morton_order() { assert_eq!([(0, 0), (1, 0), (0, 1), (1, 1), (2, 0), (3, 5)].map(|(x, y)| morton(x, y)), [0, 1, 2, 3, 4, 39]); }
    #[test]
    fn pieces_by_shared_vertices() { assert_eq!(pieces(&[[4, 3, 2], [0, 1, 5], [5, 6, 0]], 8), [0, 0, 2, 2, 2, 0, 0, 7]); }
    #[test]
    fn a_wall_shuts_half_and_falloff_weighs_distance() {
        // a big ceiling 1 above the point: the exact openness with weight (1 - t/R) comes from the cosine integral
        let (s, v) = (1e3, [[-1., -1.], [1., -1.], [1., 1.], [-1., 1.]]);
        let pos: Vec<V3> = v.iter().map(|q| v3(q[0] * s, q[1] * s, 1.0)).collect();
        let b = Bvh::new(&pos, &[[0, 1, 2], [0, 2, 3]]);
        let sc = Scene { own: &b, tri: &[], piece: None, extra: None };
        let up = v3(0., 0., 1.);
        for falloff in [0.0f64, 1.0, 2.0] {
            // P(cos) = 2 cos; t = 1/cos; blocked when t < R = 4
            let n = 200_000;
            let shut: f64 = (0..n).map(|i| { let c = (i as f64 + 0.5) / n as f64; let t = 1.0 / c / 4.0; if t < 1.0 { 2.0 * c * (1.0 - t).powf(falloff) } else { 0.0 } }).sum::<f64>() / n as f64;
            let got = sc.open(Spot { p: v3(0., 0., 0.), n: up, ng: up, tri: 0 }, &Probe { radius: 4.0, falloff: falloff as f32, inside: false, local: false }, 4096, &Seed::new(5));
            assert!((got as f64 - (1.0 - shut)).abs() < 0.004, "falloff {falloff}: {got} wanted {}", 1.0 - shut);
        }
    }
}
