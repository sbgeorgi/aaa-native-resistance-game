//! One loop for each op over a batch of registers. Every loop loads all arguments of a step before it stores, so an output
//! register may be an argument register.
use crate::{Cell, Cells, Fractal, Lattice, Op, Shared, Table, Tex, Wave};
use base::simd::{each, F8, I8};
use core::arch::x86_64::*;

/// where an operand lives: consecutive F8s (step 1) or one value for all lanes (step 0). May be unaligned.
#[derive(Clone, Copy)]
pub struct Arg { pub p: *const F8, pub step: usize }
impl Arg {
    #[inline(always)]
    unsafe fn at(self, i: usize) -> F8 { F8(_mm256_loadu_ps(self.p.add(i * self.step) as *const f32)) }
}
/// one output: which member of the op's family, and its register
pub type Dst = (u8, *mut F8);

#[inline(always)] fn s(v: f32) -> F8 { F8::splat(v) }
#[inline(always)] fn bit(m: F8) -> F8 { m & s(1.0) }
#[inline(always)] fn ceil(x: F8) -> F8 { -(-x).floor() }
#[inline(always)] unsafe fn un(a: [Arg; 3], d: &[Dst], m: usize, f: impl Fn(F8) -> F8) { for i in 0..m { *d[0].1.add(i) = f(a[0].at(i)) } }
#[inline(always)] unsafe fn bi(a: [Arg; 3], d: &[Dst], m: usize, f: impl Fn(F8, F8) -> F8) { for i in 0..m { *d[0].1.add(i) = f(a[0].at(i), a[1].at(i)) } }
#[inline(always)] unsafe fn tri(a: [Arg; 3], d: &[Dst], m: usize, f: impl Fn(F8, F8, F8) -> F8) { for i in 0..m { *d[0].1.add(i) = f(a[0].at(i), a[1].at(i), a[2].at(i)) } }

/// runs one op on constants through the same kernels, so folding never changes a bit
pub fn fold(op: Op, res: &Shared, a: [f32; 3]) -> f32 {
    let (a, mut out) = (a.map(F8::splat), [F8::zero()]);
    let (op, ch) = op.family();
    // SAFETY: every operand is one F8 with step 0 or a single step, the output is one F8
    unsafe { run(op, res, [0, 1, 2].map(|k| Arg { p: &a[k], step: 0 }), &[(ch, out.as_mut_ptr())], 1) };
    out[0].arr()[0]
}

/// SAFETY: the caller guarantees m readable F8s behind every used argument (one when step is 0) and m writable, 32-byte aligned ones behind every
/// output, and that table, image and channel numbers were checked by `Graph::op`.
pub unsafe fn run(op: Op, res: &Shared, a: [Arg; 3], d: &[Dst], m: usize) {
    match op {
        Op::Neg => un(a, d, m, |x| -x),
        Op::Abs => un(a, d, m, |x| x.abs()),
        Op::Sqrt => un(a, d, m, |x| x.sqrt()),
        Op::Floor => un(a, d, m, |x| x.floor()),
        Op::Ceil => un(a, d, m, ceil),
        Op::Round => un(a, d, m, |x| F8(_mm256_round_ps::<{ _MM_FROUND_TO_NEAREST_INT | _MM_FROUND_NO_EXC }>(x.0))),
        Op::Fract => un(a, d, m, |x| x - x.floor()),
        Op::Sign => un(a, d, m, |x| s(1.0).sel(x.gt(F8::zero()), s(-1.0).sel(x.lt(F8::zero()), x))),
        Op::Exp => un(a, d, m, |x| keep_nan(x, x.exp())),
        Op::Ln => un(a, d, m, |x| keep_nan(x, x.ln())),
        Op::Trunc => un(a, d, m, |x| F8(_mm256_round_ps::<{ _MM_FROUND_TO_ZERO | _MM_FROUND_NO_EXC }>(x.0))),
        // rare ops: libm on each lane, so they are as exact as numpy's
        Op::Cbrt => un(a, d, m, |x| lanes(x, x, |x, _| x.cbrt())),
        Op::Log1p => un(a, d, m, |x| lanes(x, x, |x, _| x.ln_1p())),
        Op::Expm1 => un(a, d, m, |x| lanes(x, x, |x, _| x.exp_m1())),
        Op::Sinh => un(a, d, m, |x| lanes(x, x, |x, _| x.sinh())),
        Op::Cosh => un(a, d, m, |x| lanes(x, x, |x, _| x.cosh())),
        Op::Fmod => bi(a, d, m, |x, y| lanes(x, y, |x, y| x % y)),
        Op::Sin | Op::Cos => for i in 0..m {
            // past 2^24 quarter turns the reduction fails and the polynomials would run away
            let x = a[0].at(i);
            let (sn, cs) = x.sel(x.abs().lt(s(2e7)), x * F8::zero()).sin_cos();
            for &(ch, p) in d { *p.add(i) = if ch == 0 { sn } else { cs } }
        },
        Op::Add => bi(a, d, m, |x, y| x + y),
        Op::Sub => bi(a, d, m, |x, y| x - y),
        Op::Mul => bi(a, d, m, |x, y| x * y),
        Op::Div => bi(a, d, m, |x, y| x / y),
        Op::Mod => bi(a, d, m, modulo),
        Op::Min => bi(a, d, m, |x, y| x.min(y)),
        Op::Max => bi(a, d, m, |x, y| x.max(y)),
        Op::Pow => bi(a, d, m, pow),
        Op::Atan2 => bi(a, d, m, atan2),
        Op::Lt => bi(a, d, m, |x, y| bit(x.lt(y))),
        Op::Le => bi(a, d, m, |x, y| bit(x.le(y))),
        Op::Gt => bi(a, d, m, |x, y| bit(x.gt(y))),
        Op::Ge => bi(a, d, m, |x, y| bit(x.ge(y))),
        Op::Eq => bi(a, d, m, |x, y| bit(x.eq(y))),
        Op::Ne => bi(a, d, m, |x, y| s(1.0) - bit(x.eq(y))),
        Op::MulAdd => tri(a, d, m, |x, y, z| x.mul_add(y, z)),
        Op::Select => tri(a, d, m, |c, x, y| y.sel(c.eq(F8::zero()), x)),
        Op::Smoothstep => tri(a, d, m, |x, lo, hi| {
            let w = hi - lo;
            let t = bit(x.ge(lo)).sel(w.eq(F8::zero()), (x - lo) / w);
            ease(t.max(F8::zero()).min(s(1.0)))
        }),
        Op::Wave(Wave::Sine) => un(a, d, m, |x| {
            let r = x - x.floor(); // reduce first: exact for any phase
            (-(r * s(std::f32::consts::TAU)).sin_cos().1).mul_add(s(0.5), s(0.5))
        }),
        Op::Wave(Wave::Saw) => un(a, d, m, |x| x - x.floor()),
        Op::Wave(Wave::Tri) => un(a, d, m, |x| s(1.0) - ((x - x.floor()) * s(2.0) - s(1.0)).abs()),
        Op::Noise(l) => fractal(a, d, m, Fractal { detail: 0.0, rough: 0.0, at: l }, |n, _, _| n, |v| limit(v, -1.0)),
        Op::Fbm(f) => fractal(a, d, m, f, |n, _, _| n, |v| limit(v.mul_add(s(0.5), s(0.5)), 0.0)),
        Op::Ridged(f) => fractal(a, d, m, f, |n, prev, first| {
            let r = s(1.0) - n.abs();
            if first { r * r } else { r * r * (prev * s(2.0)).min(s(1.0)) }
        }, |v| v),
        Op::Cells(c) => cells(a, d, m, c),
        Op::Hash { seed } => tri(a, d, m, |x, y, z| {
            let mix = |h: I8, v: F8| { let h = (h ^ (v + F8::zero()).as_bits()) * I8::splat(K[0]); h ^ h.shr_u(15) };
            let h = mix(mix(mix(I8::splat(seed as i32 ^ 0x5bd1e995), x), y), z) * I8::splat(K[1]);
            // whole numbers differ only in their high bits, so the last argument needs one more round
            unit((h ^ h.shr_u(13)) * I8::splat(K[2]))
        }),
        Op::Ramp { table, .. } => ramp(a, d, m, &res.tables[table as usize]),
        Op::Lookup { table, .. } => {
            let t = &*res.tables[table as usize];
            for i in 0..m {
                let k = a[0].at(i).floor().max(F8::zero()).min(s((t.rows - 1) as f32)).to_int();
                for &(ch, p) in d { *p.add(i) = pick(&t.val[ch as usize], k); }
            }
        }
        Op::Image { image, repeat, .. } => image_at(a, d, m, &res.images[image as usize], repeat),
    }
}

/// x in lo..1; NaN stays NaN
#[inline(always)] fn limit(x: F8, lo: f32) -> F8 { s(1.0).min(s(lo).max(x)) }
/// y, or NaN where x is NaN
#[inline(always)] fn keep_nan(x: F8, y: F8) -> F8 { y.sel(x.eq(x), x) }
#[inline(always)] fn ease(t: F8) -> F8 { t * t * (s(-2.0)).mul_add(t, s(3.0)) }
#[inline(always)] fn modulo(x: F8, y: F8) -> F8 {
    let z = F8::zero();
    let q = (x / y).floor();
    let r = (-q).mul_add(y, x);
    // the rounded quotient can be one off: bring r back into [0, y)
    let r = (r + y).sel((r.lt(z) ^ y.lt(z)) & (r.lt(z) | r.gt(z)), r);
    let r = (r - y).sel(r.abs().ge(y.abs()), r);
    // a large quotient has no room for its last digit, and an infinite y needs the definition
    let ok = q.abs().lt(s(4e6)) & y.abs().lt(s(f32::INFINITY));
    if ok.bits() == 255 { r } else { r.sel(ok, exact_mod(x, y)) }
}
#[cold]
fn exact_mod(x: F8, y: F8) -> F8 {
    let (x, y) = (x.arr(), y.arr());
    F8::load(&std::array::from_fn(|i| {
        let r = x[i] % y[i];
        if r == 0.0 || (r < 0.0) == (y[i] < 0.0) { return r; }
        let r = r + y[i];
        if r == y[i] && r.is_finite() { 0.0 } else { r }
    }))
}
#[inline(always)] fn pow(x: F8, y: F8) -> F8 {
    let z = F8::zero();
    let r = x.pow(y);
    let r = s(f32::INFINITY).sel(x.eq(z) & y.lt(z), r);
    let r = s(1.0).sel(y.eq(z), keep_nan(x, keep_nan(y, r)));
    // exp(y ln x) has neither the sign nor the last digit of (-2)^3, and clamps where the answer is inf or 0
    let exact = x.le(z) & y.floor().eq(y);
    if exact.bits() == 0 { r } else { lanes(x, y, f32::powf).sel(exact, r) }
}
#[inline(always)] fn lanes(x: F8, y: F8, f: impl Fn(f32, f32) -> f32) -> F8 {
    let (x, y) = (x.arr(), y.arr());
    F8::load(&std::array::from_fn(|i| f(x[i], y[i])))
}
/// Cephes-style: one reduction to |t| <= tan(pi/8), then an odd polynomial
#[inline(always)] fn atan2(y: F8, x: F8) -> F8 {
    let z = F8::zero();
    let (ax, ay) = (x.abs(), y.abs());
    let (hi, lo) = (ax.max(ay), ax.min(ay));
    let big = lo.gt(hi * s(0.41421356));
    let t = (lo - hi).sel(big, lo) / (lo + hi).sel(big, hi);
    let t = t.sel(hi.gt(z), z); // atan2(0, 0) = 0, and NaN is put back below
    let q = t * t;
    let p = s(8.05374449538e-2).mul_add(q, s(-1.38776856032e-1)).mul_add(q, s(1.99777106478e-1)).mul_add(q, s(-3.33329491539e-1)).mul_add(q * t, t);
    let r = p + (s(std::f32::consts::FRAC_PI_4) & big);
    let r = (s(std::f32::consts::FRAC_PI_2) - r).sel(ay.gt(ax), r);
    let r = (s(std::f32::consts::PI) - r).sel(x.lt(z), r);
    let r = r | (y & s(-0.0));
    r.sel(x.eq(x) & y.eq(y), s(f32::NAN))
}

/// odd multipliers of the lattice hash
const P: [i32; 3] = [0x1dde90c9, 0x43c42e4d, 0x6b9f2a57];
const K: [i32; 5] = [0x27d4eb2d, 0x165667b1, 0x85ebca77u32 as i32, 0x9e3779b1u32 as i32, 0xc2b2ae3du32 as i32];
/// Mixes one lattice coordinate; the three axes are then xored and multiplied once more for each corner, which is cheaper than a full
/// hash for each corner and still leaves neighbours and seeds uncorrelated (tested).
#[inline(always)] fn axis_hash(id: I8, k: usize, seed: I8) -> I8 { scramble(id * I8::splat(P[k]) + seed) }
#[inline(always)] fn scramble(h: I8) -> I8 { (h ^ h.shr_u(15)) * I8::splat(K[1]) }
/// Lattice seed of an octave. The user's seed is scrambled first: were the two just added, seed 1 at twice the scale would repeat the
/// octaves of seed 0.
fn seed_of(seed: u32, octave: usize) -> I8 {
    let h = seed ^ 0x3c6ef372; // so that seed 0 does not hash cube 0 to 0
    let h = (h ^ h >> 16).wrapping_mul(0x85ebca6b);
    let h = (h ^ h >> 13).wrapping_mul(0xc2b2ae35);
    I8::splat((h ^ h >> 16).wrapping_add((octave as u32).wrapping_mul(0x9e3779b1)) as i32)
}
/// top 23 bits as 0..1 (1 excluded)
#[inline(always)] fn unit(h: I8) -> F8 { (h.shr_u(9) | I8::splat(0x3f800000)).as_f() - s(1.0) }
#[inline(always)] fn wrap(cell: F8, period: F8) -> I8 { (-(cell / period).floor()).mul_add(period, cell).to_int() }

/// The twelve cube-edge directions as (x, y, z) signs; `GRAD[k][d]` is the top byte of the float 2, -2 or 0.
const EDGES: [[i8; 3]; 12] = [[1, 1, 0], [-1, 1, 0], [1, -1, 0], [-1, -1, 0], [1, 0, 1], [-1, 0, 1], [1, 0, -1], [-1, 0, -1], [0, 1, 1], [0, -1, 1], [0, 1, -1], [0, -1, -1]];
const GRAD: [[i8; 32]; 3] = {
    let mut t = [[0; 32]; 3];
    let mut i = 0;
    while i < 96 { if i % 32 % 16 < 12 { t[i / 32][i % 32] = [-64, 0, 64][(EDGES[i % 32 % 16][i / 32] + 1) as usize]; } i += 1; }
    t
};

/// Gradient noise: Perlin 2002 lattice, quintic fade, the twelve cube-edge directions, all equally likely. The factor is the one OSL and
/// Blender use, so contrast is the same.
#[inline(always)]
unsafe fn perlin(p: [F8; 3], seed: I8, period: Option<[F8; 3]>) -> F8 {
    let cell = each(p, |v| v.floor());
    let f = [p[0] - cell[0], p[1] - cell[1], p[2] - cell[2]];
    let h = |k: usize| {
        // the next lattice line is one multiplier further, or line 0 at the end of a period
        let one = I8::splat(P[k]);
        let (id, last) = match period {
            Some(w) if w[k].bits() == 0 => { let id = wrap(cell[k], w[k]); (id, Some((id + I8::splat(1)).eq(w[k].to_int()))) }
            _ => (cell[k].to_int(), None),
        };
        let lo = id * one + seed;
        let hi = lo + one;
        [scramble(lo), scramble(match last { Some(m) => seed.as_f().sel(m.as_f(), hi.as_f()).as_bits(), None => hi })]
    };
    let (hx, hy, hz) = (h(0), h(1), h(2));
    let g = each(f, |v| v - s(1.0));
    let table = |k: usize| _mm256_loadu_si256(GRAD[k].as_ptr() as *const __m256i);
    let (tx, ty, tz) = (table(0), table(1), table(2));
    let (twelve, clear) = (_mm256_set1_epi32(0x0c00 << 16), _mm256_set1_epi32(0x808080));
    let corner = |hyz: I8, i: usize, y: F8, z: F8| {
        let x = if i == 0 { f[0] } else { g[0] };
        let h = (hx[i] ^ hyz) * I8::splat(K[0]);
        // the top byte becomes hash * 12 / 2^16; the byte shuffle turns the other three into 0
        let d = _mm256_or_si256(_mm256_mulhi_epu16(h.0, twelve), clear);
        let dir = |t: __m256i| I8(_mm256_shuffle_epi8(t, d)).as_f();
        dir(tx).mul_add(x, dir(ty).mul_add(y, dir(tz) * z))
    };
    let u = each(f, |t| t * t * t * t.mul_add(s(6.0), s(-15.0)).mul_add(t, s(10.0)));
    let edge = |j: usize, k: usize| {
        let (y, z) = (if j == 0 { f[1] } else { g[1] }, if k == 0 { f[2] } else { g[2] });
        let hyz = hy[j] ^ hz[k];
        corner(hyz, 0, y, z).lerp(corner(hyz, 1, y, z), u[0])
    };
    let a = edge(0, 0).lerp(edge(1, 0), u[1]);
    let b = edge(0, 1).lerp(edge(1, 1), u[1]);
    a.lerp(b, u[2]) * s(0.982 / 2.0)
}

/// weighted sum of octaves; `shape(noise, value above, is first)` makes an octave's value, `end` maps the sum
#[inline(always)]
unsafe fn fractal(a: [Arg; 3], d: &[Dst], m: usize, f: Fractal, shape: impl Fn(F8, F8, bool) -> F8 + Copy, end: impl Fn(F8) -> F8 + Copy) {
    // the mean over n octaves and over n+1 octaves, blended by the fraction of detail, as one set of weights
    let (n, frac) = (f.detail as usize + 1, f.detail.fract());
    let mut w = [0.0f32; 17];
    let (mut amp, mut sum) = (1.0, 0.0);
    for v in &mut w[..n] { *v = amp; sum += amp; amp *= f.rough; }
    for v in &mut w[..n] { *v = *v * (1.0 - frac) / sum + *v * frac / (sum + amp); }
    w[n] = amp * frac / (sum + amp);
    let w = &w[..n + (w[n] > 0.0) as usize];
    let seed = |o: usize| seed_of(f.at.seed, o);
    if f.at.period == [0; 3] {
        for i in 0..m {
            let mut p = [a[0].at(i), a[1].at(i), a[2].at(i)];
            let (mut v, mut prev) = (F8::zero(), F8::zero());
            for (o, &w) in w.iter().enumerate() {
                prev = shape(perlin(p, seed(o), None), prev, o == 0);
                v = prev.mul_add(s(w), v);
                p = each(p, |x| x + x);
            }
            *d[0].1.add(i) = end(v);
        }
    } else {
        for i in 0..m {
            let mut p = [a[0].at(i), a[1].at(i), a[2].at(i)];
            let mut per = periods(f.at);
            let (mut v, mut prev) = (F8::zero(), F8::zero());
            for (o, &w) in w.iter().enumerate() {
                prev = shape(perlin(p, seed(o), Some(per)), prev, o == 0);
                v = prev.mul_add(s(w), v);
                p = each(p, |x| x + x);
                per = each(per, |x| x + x);
            }
            *d[0].1.add(i) = end(v);
        }
    }
}
/// negative = this axis does not repeat
fn periods(l: Lattice) -> [F8; 3] { each(l.period, |p| s(if p == 0 { -1.0 } else { p as f32 })) }

/// nearest points so far, seen from the sample: squared distances, position, hash
struct Best { d1: F8, d2: F8, at: [F8; 3], id: F8 }
/// one lattice line of cubes: its hash, and where jitter 0 starts, seen from the sample
type Line = (I8, F8);

unsafe fn cells(a: [Arg; 3], d: &[Dst], m: usize, c: Cells) {
    let per = periods(c.at);
    let seed = seed_of(c.at.seed, 0);
    let (jit, base) = (s(c.jitter), s(0.5 - 0.5 * c.jitter));
    let want = |k: Cell| d.iter().any(|x| x.0 == k as u8);
    let (edge, f2) = (want(Cell::Edge), want(Cell::F2));
    let mut pts = [[F8::zero(); 4]; 125];
    for i in 0..m {
        let p = [a[0].at(i), a[1].at(i), a[2].at(i)];
        let cell = each(p, |v| v.floor());
        let line = |k: usize, o: i32| -> Line {
            let q = cell[k] + s(o as f32);
            let id = if c.at.period[k] == 0 { q.to_int() } else { wrap(q, per[k]) };
            (axis_hash(id, k, seed), q - p[k] + base)
        };
        let far = s(f32::MAX);
        let mut b = Best { d1: far, d2: far, at: [F8::zero(); 3], id: F8::zero() };
        let mut len = 0;
        let (ax, ay, az) = (each([-1, 0, 1], |o| line(0, o)), each([-1, 0, 1], |o| line(1, o)), each([-1, 0, 1], |o| line(2, o)));
        for z in az { for y in ay { for x in ax { pts[len] = point(x, y, z, jit); nearer(&mut b, pts[len], f2); len += 1; } } }

        // Points outside these 27 cubes matter only within `reach`. That is rare, so a side of the 5x5x5 block is opened only where reach
        // goes past gap[axis][side], the distance to the first place a point beyond that side can be.
        let gap = each([0, 1, 2], |k| { let f = p[k] - cell[k] + s(1.0) + base; [f, s(3.0) + base + base - f] });
        let first = gap.iter().fold(far, |a, g| a.min(g[0].min(g[1])));
        let d1 = b.d1.sqrt();
        let mut reach = if f2 { b.d2.sqrt() } else { d1 };
        let mut w = far;
        if edge {
            w = wall(&pts[..27], b.at);
            // a wall w away belongs to a point at most 2w + F1 away; where F1 itself is in doubt, look at everything
            reach = reach.max(s(9.0).sel(d1.gt(first), w.mul_add(s(2.0), d1)));
        }
        let reach = reach + s(1e-4);
        if reach.gt(first).any() {
            let open = |k: usize, o: i32| match o { -2 => reach.gt(gap[k][0]), 2 => reach.gt(gap[k][1]), _ => reach.gt(first) };
            for oz in -2..=2 {
                let mz = open(2, oz);
                if !mz.any() { continue; }
                for oy in -2..=2i32 {
                    let my = mz & open(1, oy);
                    if !my.any() { continue; }
                    for ox in -2..=2i32 {
                        let mx = my & open(0, ox);
                        if ox.abs().max(oy.abs()).max(i32::abs(oz)) < 2 || !mx.any() { continue; }
                        // closed lanes get a point too far to count: a lane's result must not depend on its neighbours
                        let [px, py, pz, id] = point(line(0, ox), line(1, oy), line(2, oz), jit);
                        let or_far = |v: F8| v.sel(mx, s(1e9));
                        pts[len] = [or_far(px), or_far(py), or_far(pz), or_far(id)];
                        nearer(&mut b, pts[len], f2);
                        len += 1;
                    }
                }
            }
            if edge { w = wall(&pts[..len], b.at); }
        }
        for &(ch, out) in d {
            *out.add(i) = match ch {
                0 => b.d1.sqrt(),
                1 => b.d2.sqrt(),
                2 => w.max(F8::zero()),
                3 => unit(b.id.as_bits() * I8::splat(K[4])),
                k => b.at[k as usize - 4] + p[k as usize - 4],
            };
        }
    }
}
/// The feature point of a cube, seen from the sample, and the cube's hash.
#[inline(always)] fn point(x: Line, y: Line, z: Line, jit: F8) -> [F8; 4] {
    let h = (x.0 ^ (y.0 ^ z.0)) * I8::splat(K[0]);
    let h = h ^ h.shr_u(15);
    [unit(h * I8::splat(K[1])).mul_add(jit, x.1), unit(h * I8::splat(K[2])).mul_add(jit, y.1), unit(h * I8::splat(K[3])).mul_add(jit, z.1), h.as_f()]
}
#[inline(always)] fn nearer(b: &mut Best, [x, y, z, h]: [F8; 4], f2: bool) {
    let q = dot([x, y, z], [x, y, z]);
    let lt = q.lt(b.d1);
    if f2 { b.d2 = b.d1.sel(lt, b.d2.min(q)); }
    b.d1 = q.sel(lt, b.d1);
    b.at = [x.sel(lt, b.at[0]), y.sel(lt, b.at[1]), z.sel(lt, b.at[2])];
    b.id = h.sel(lt, b.id);
}
/// distance to the nearest plane halfway between `near` and another point, all seen from the sample
#[inline(always)] fn wall(pts: &[[F8; 4]], near: [F8; 3]) -> F8 {
    let mut w = s(f32::MAX);
    for r in pts {
        let v = [r[0] - near[0], r[1] - near[1], r[2] - near[2]];
        let l = dot(v, v);
        let mid = [r[0] + near[0], r[1] + near[1], r[2] + near[2]];
        let t = dot(mid, v) * s(0.5) / l.sqrt();
        w = t.min(w).sel(l.gt(s(1e-6)), w);
    }
    w
}
#[inline(always)] fn dot(a: [F8; 3], b: [F8; 3]) -> F8 { a[0].mul_add(b[0], a[1].mul_add(b[1], a[2] * b[2])) }

/// v[i] for 0 <= i < v.len(); columns hold at least 8 values
#[inline(always)]
unsafe fn pick(v: &[f32], i: I8) -> F8 {
    F8(if v.len() == 8 { _mm256_permutevar8x32_ps(_mm256_loadu_ps(v.as_ptr()), i.0) } else { _mm256_i32gather_ps::<4>(v.as_ptr(), i.0) })
}
unsafe fn ramp(a: [Arg; 3], d: &[Dst], m: usize, t: &Table) {
    for i in 0..m {
        let x = a[0].at(i);
        // last stop at or before x
        let mut k = I8::splat(0);
        if t.rows <= 8 {
            for &p in &t.pos[1..t.rows] { k = k + (x.ge(s(p)).as_bits().shr_u(31)); }
        } else {
            let mut step = t.pos.len() as i32 / 2;
            while step > 0 {
                let c = k + I8::splat(step);
                k = c.as_f().sel(x.ge(pick(&t.pos, c)), k.as_f()).as_bits();
                step /= 2;
            }
            // x = inf also passes the padding
            k = I8(_mm256_min_epi32(k.0, _mm256_set1_epi32(t.rows as i32 - 1)));
        }
        let r = ((x - pick(&t.pos, k)) * pick(&t.inv, k)).max(F8::zero()).min(s(1.0));
        let r = if t.ease { ease(r) } else { r };
        for &(ch, p) in d { *p.add(i) = r.mul_add(pick(&t.del[ch as usize], k), pick(&t.val[ch as usize], k)); }
    }
}

unsafe fn image_at(a: [Arg; 3], d: &[Dst], m: usize, t: &Tex, repeat: bool) {
    match t {
        Tex::F32(i) => bilinear(a, d, m, t, repeat, |k, _| i.px[k]),
        Tex::U8 { img, srgb } => {
            static LUT: std::sync::OnceLock<[[f32; 256]; 2]> = std::sync::OnceLock::new();
            let [linear, light] = LUT.get_or_init(|| [std::array::from_fn(|i| i as f32 / 255.0), std::array::from_fn(|i| base::image::srgb_to_linear(i as f32 / 255.0))]);
            let colours = if !srgb { 0 } else if img.ch % 2 == 0 { img.ch - 1 } else { img.ch };
            bilinear(a, d, m, t, repeat, |k, ch| if ch < colours { light } else { linear }[img.px[k] as usize])
        }
    }
}
/// plain scalar code: the time goes into cache misses, not arithmetic
#[inline(always)]
unsafe fn bilinear(a: [Arg; 3], d: &[Dst], m: usize, t: &Tex, repeat: bool, at: impl Fn(usize, usize) -> f32) {
    let (w, h, nch, _) = t.size();
    // two neighbours and the weight of the second; NaN lands on 0
    let axis = |x: f32, n: usize| {
        let x = if repeat { x - x.floor() } else { x.clamp(0.0, 1.0) } * n as f32 - 0.5;
        let (i, f) = (x.floor() as i64, x - x.floor());
        let fit = |i: i64| if repeat { i.rem_euclid(n as i64) } else { i.clamp(0, n as i64 - 1) } as usize;
        (fit(i), fit(i + 1), if f >= 0.0 { f } else { 0.0 })
    };
    for i in 0..m {
        let (u, v) = (a[0].at(i).arr(), a[1].at(i).arr());
        let near: [_; 8] = std::array::from_fn(|l| (axis(u[l], w), axis(1.0 - v[l], h)));
        for &(ch, p) in d {
            *p.add(i) = F8::load(&near.map(|((x0, x1, fx), (y0, y1, fy))| {
                let px = |x: usize, y: usize| at((y * w + x) * nch + ch as usize, ch as usize);
                let row = |y: usize| { let (a, b) = (px(x0, y), px(x1, y)); a + (b - a) * fx };
                let (p, q) = (row(y0), row(y1));
                p + (q - p) * fy
            }));
        }
    }
}
