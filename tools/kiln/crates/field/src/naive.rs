//! Every op written a second time from its documentation, one plain sample at a time, and compared with compiled programs.
use crate::tests::{eval, Rng};
use crate::*;

/// tables and the image as the caller gave them
struct Env { ramps: Vec<(u32, Vec<(f32, Vec<f32>)>, Interp)>, rows: (u32, Vec<Vec<f32>>), image: (u32, usize, usize, Vec<u8>) }
fn env(g: &mut Graph) -> Env {
    let short = vec![(0.0, vec![1.0, 2.0]), (0.3, vec![0.0, 5.0]), (0.3, vec![3.0, 1.0]), (2.0, vec![-1.0, 0.5])];
    let long: Vec<_> = (0..21).map(|i| (i as f32 * 0.1 - 1.0, vec![(i * 7 % 5) as f32, i as f32])).collect();
    let ramps = [(&short, Interp::Ease), (&short, Interp::Linear), (&long, Interp::Linear), (&long, Interp::Step)].map(|(s, how)| (g.table(s, how).unwrap(), s.clone(), how)).to_vec();
    let rows = vec![vec![3.0, 0.5], vec![1.0, 9.0], vec![4.0, -1.0]];
    let array = g.array(&rows.iter().map(|r| &r[..]).collect::<Vec<_>>()).unwrap();
    let px: Vec<u8> = (0..5 * 4 * 4).map(|i| (i * 37 % 256) as u8).collect();
    let image = g.image(&Arc::new(Tex::U8 { img: Image { w: 5, h: 4, ch: 4, px: px.clone() }, srgb: true })).unwrap();
    Env { ramps, rows: (array, rows), image: (image, 5, 4, px) }
}

fn seed_of(seed: u32) -> u32 {
    let h = seed ^ 0x3c6ef372;
    let h = (h ^ (h >> 16)).wrapping_mul(0x85ebca6b);
    let h = (h ^ (h >> 13)).wrapping_mul(0xc2b2ae35);
    h ^ (h >> 16)
}
/// hash of lattice point q
fn corner(q: [i64; 3], period: [u32; 3], seed: u32) -> u32 {
    let mut h = 0;
    for k in 0..3 {
        let id = if period[k] == 0 { q[k] } else { q[k].rem_euclid(period[k] as i64) } as u32;
        let a = id.wrapping_mul([0x1dde90c9, 0x43c42e4d, 0x6b9f2a57][k]).wrapping_add(seed);
        h ^= (a ^ (a >> 15)).wrapping_mul(0x165667b1);
    }
    h.wrapping_mul(0x27d4eb2d)
}
fn noise(p: [f32; 3], period: [u32; 3], seed: u32) -> f64 {
    let p = p.map(|v| v as f64);
    if p.iter().any(|v| !v.is_finite()) { return f64::NAN; }
    let c = p.map(|v| v.floor());
    let mut sum = 0.0;
    for i in 0..8 {
        let o = [i & 1, i >> 1 & 1, i >> 2];
        let d: [f64; 3] = [0, 1, 2].map(|k| p[k] - c[k] - o[k] as f64);
        // twelve directions: three pairs of axes, four pairs of signs
        let dir = ((corner([0, 1, 2].map(|k| c[k] as i64 + o[k]), period, seed) >> 16) * 12) >> 16;
        let (a, b) = [(0, 1), (0, 2), (1, 2)][dir as usize / 4];
        let (sa, sb) = (1.0 - 2.0 * (dir % 2) as f64, 1.0 - 2.0 * (dir / 2 % 2) as f64);
        let w: f64 = d.iter().map(|d| { let t = 1.0 - d.abs(); t * t * t * (t * (t * 6.0 - 15.0) + 10.0) }).product();
        sum += (sa * d[a] + sb * d[b]) * w;
    }
    0.982 * sum
}
fn fractal(p: [f32; 3], f: Fractal, ridged: bool) -> f64 {
    let (whole, frac, rough) = (f.detail as usize, f.detail.fract() as f64, f.rough as f64);
    let (mut sum, mut total, mut amp, mut above) = (0.0, 0.0, 1.0, 0.5);
    let mut means = vec![];
    for o in 0..whole + 2 {
        let scale = (1u32 << o) as f32;
        let mut v = noise(p.map(|v| v * scale), f.at.period.map(|p| (p as u32) << o), seed_of(f.at.seed).wrapping_add((o as u32).wrapping_mul(0x9e3779b1)));
        if ridged { v = (1.0 - v.abs()).powi(2) * f64::min(1.0, 2.0 * above); above = v; }
        sum += v * amp;
        total += amp;
        amp *= rough;
        means.push(sum / total);
    }
    let v = if frac == 0.0 { means[whole] } else { means[whole] * (1.0 - frac) + means[whole + 1] * frac };
    if ridged { v } else { (0.5 + 0.5 * v).clamp(0.0, 1.0) }
}
/// F1, F2, edge, id, x, y, z over a block of 7^3 cubes
fn cells(p: [f32; 3], c: Cells) -> [f64; 7] {
    let p = p.map(|v| v as f64);
    let at = p.map(|v| v.floor() as i64);
    let unit = |h: u32, k: u32| (h.wrapping_mul(k) >> 9) as f64 / (1 << 23) as f64;
    let mut pts: Vec<(f64, [f64; 3], f64)> = (0..343).map(|i| {
        let q = [i % 7 - 3 + at[0], i / 7 % 7 - 3 + at[1], i / 49 - 3 + at[2]];
        let h = corner(q, c.at.period.map(|v| v as u32), seed_of(c.at.seed));
        let h = h ^ (h >> 15);
        let r = [0, 1, 2].map(|k| q[k] as f64 - p[k] + 0.5 + (unit(h, [0x165667b1, 0x85ebca77, 0x9e3779b1][k]) - 0.5) * c.jitter as f64);
        (r.iter().map(|v| v * v).sum::<f64>().sqrt(), r, unit(h, 0xc2b2ae3d))
    }).collect();
    pts.sort_by(|a, b| a.0.total_cmp(&b.0));
    let n = pts[0].1;
    let edge = pts[1..].iter().map(|(d, r, _)| (d * d - pts[0].0 * pts[0].0) * 0.5 / (0..3).map(|k| (r[k] - n[k]).powi(2)).sum::<f64>().sqrt()).fold(f64::MAX, f64::min);
    [pts[0].0, pts[1].0, edge, pts[0].2, n[0] + p[0], n[1] + p[1], n[2] + p[2]]
}

/// Value of the op, relative and absolute tolerance. None = the documentation promises nothing here.
fn naive(op: Op, e: &Env, v: [f32; 3]) -> Option<(f64, f64, f64)> {
    let [a, b, c] = v;
    let t = |x: bool| Some((x as u8 as f64, 0.0, 0.0));
    let is = |x: f32| Some((x as f64, 0.0, 0.0));
    let fract = |x: f32| x - x.floor();
    let small = v.iter().all(|x| x.abs() < 1e5);
    match op {
        Op::Neg => is(-a), Op::Abs => is(a.abs()), Op::Sqrt => is(a.sqrt()), Op::Floor => is(a.floor()), Op::Ceil => is(a.ceil()), Op::Round => is(a.round_ties_even()),
        Op::Fract | Op::Wave(Wave::Saw) => is(fract(a)),
        Op::Sign => is(if a > 0.0 { 1.0 } else if a < 0.0 { -1.0 } else { a }),
        Op::Exp => Some(((a.clamp(-87.33, 88.37) as f64).exp(), 3e-7, 0.0)),
        Op::Ln => Some(((a as f64).ln(), 2e-7, 1e-7)),
        Op::Sin | Op::Cos if a.abs() >= 2e7 => Some(if a.is_infinite() { f64::NAN } else { (op == Op::Cos) as u8 as f64 }).map(|v| (v, 0.0, 0.0)),
        Op::Sin => Some(((a as f64).sin(), 0.0, 3e-7)),
        Op::Cos => Some(((a as f64).cos(), 0.0, 3e-7)),
        Op::Add => is(a + b), Op::Sub => is(a - b), Op::Mul => is(a * b), Op::Div => is(a / b),
        Op::Mod => { let r = a as f64 % b as f64; Some((if r != 0.0 && (r < 0.0) != (b < 0.0) { r + b as f64 } else { r }, 0.0, 3e-7 * b.abs().min(1e30) as f64)) }
        Op::Min => is(if a < b { a } else { b }), Op::Max => is(if a > b { a } else { b }),
        Op::Pow => {
            let (x, y) = (a as f64, b as f64);
            if x == 0.0 && y < 0.0 && !x.is_sign_negative() { return is(f32::INFINITY); }
            if y.is_nan() { return is(f32::NAN); }
            let r = if x < 0.0 && y.is_finite() && y.fract() != 0.0 { 0.0 } else { x.powf(y) };
            let log = (y * x.abs().ln()).abs();
            (y.is_finite() && x.is_finite() && log < 80.0 || x.is_nan() || y == 0.0).then_some((r, 4e-7 + 3e-7 * log, 0.0))
        }
        Op::Atan2 => (!(a.abs() > 1e38 && b.abs() > 1e38)).then(|| ((a as f64).atan2((b + 0.0) as f64), 0.0, 4e-7)),
        Op::Trunc => is(a.trunc()),
        Op::Fmod => is(a % b),
        Op::Cbrt => Some(((a as f64).cbrt(), 3e-7, 0.0)),
        // near the end of the f32 range the two precisions disagree on where inf begins
        Op::Log1p | Op::Expm1 | Op::Sinh | Op::Cosh => {
            let x = a as f64;
            let r = match op { Op::Log1p => x.ln_1p(), Op::Expm1 => x.exp_m1(), Op::Sinh => x.sinh(), _ => x.cosh() };
            (!(r.is_finite() && r.abs() > 3e38)).then_some((r, 3e-7, 1e-45))
        }
        Op::Lt => t(a < b), Op::Le => t(a <= b), Op::Gt => t(a > b), Op::Ge => t(a >= b), Op::Eq => t(a == b), Op::Ne => t(a != b),
        Op::MulAdd => is(a.mul_add(b, c)),
        Op::Select => is(if a != 0.0 { b } else { c }),
        Op::Smoothstep => {
            let k = if c - b == 0.0 { (a >= b) as u8 as f32 } else { (a - b) / (c - b) };
            let k = if k.is_nan() { 0.0 } else { k.clamp(0.0, 1.0) } as f64;
            Some((k * k * (3.0 - 2.0 * k), 0.0, 3e-7))
        }
        Op::Wave(Wave::Sine) => Some((0.5 - 0.5 * (fract(a) as f64 * std::f64::consts::TAU).cos(), 0.0, 3e-7)),
        Op::Wave(Wave::Tri) => Some((1.0 - (2.0 * fract(a) as f64 - 1.0).abs(), 0.0, 2e-7)),
        Op::Noise(l) => (small || !v.iter().all(|x| x.is_finite())).then(|| (noise(v, l.period.map(|p| p as u32), seed_of(l.seed)), 0.0, 1e-6)),
        Op::Fbm(f) | Op::Ridged(f) => (small || !v.iter().all(|x| x.is_finite())).then(|| (fractal(v, f, matches!(op, Op::Ridged(_))), 0.0, 2e-6)),
        Op::Cells(c) => {
            if !small { return None; }
            let r = cells(v, c);
            // between two equally near points either may win
            if r[1] - r[0] < 1e-5 && c.out as usize > 2 { return None; }
            Some((r[c.out as usize], 1e-6, if c.out == Cell::Edge { 1e-4 } else { 2e-6 }))
        }
        Op::Hash { seed } => {
            let mut h = seed ^ 0x5bd1e995;
            for x in v { h = (h ^ (x + 0.0).to_bits()).wrapping_mul(0x27d4eb2d); h ^= h >> 15; }
            h = h.wrapping_mul(0x165667b1);
            h ^= h >> 13;
            Some(((h.wrapping_mul(0x85ebca77) >> 9) as f64 / (1 << 23) as f64, 0.0, 0.0))
        }
        Op::Ramp { table, ch } => {
            let (_, s, how) = e.ramps.iter().find(|r| r.0 == table).unwrap();
            let k = s.iter().rposition(|s| s.0 <= a).unwrap_or(0);
            let (p, q) = (&s[k], &s[(k + 1).min(s.len() - 1)]);
            let t = if *how == Interp::Step || !(q.0 > p.0) || a.is_nan() { 0.0 } else { ((a - p.0) as f64 / (q.0 - p.0) as f64).clamp(0.0, 1.0) };
            let t = if *how == Interp::Ease { t * t * (3.0 - 2.0 * t) } else { t };
            let (x, y) = (p.1[ch as usize] as f64, q.1[ch as usize] as f64);
            Some((x + (y - x) * t, 0.0, 1e-5))
        }
        Op::Lookup { ch, .. } => is(e.rows.1[if a >= 0.0 { a.min(2.0) as usize } else { 0 }][ch as usize]),
        Op::Image { ch, repeat, .. } => {
            let (_, w, h, px) = &e.image;
            let axis = |x: f32, n: usize| {
                let x = if repeat { fract(x) } else { x.clamp(0.0, 1.0) };
                if x.is_nan() { return (0, 0, 0.0); }
                let x = x as f64 * n as f64 - 0.5;
                let fit = |i: i64| if repeat { i.rem_euclid(n as i64) } else { i.clamp(0, n as i64 - 1) } as usize;
                (fit(x.floor() as i64), fit(x.floor() as i64 + 1), x - x.floor())
            };
            let ((x0, x1, fx), (y0, y1, fy)) = (axis(a, *w), axis(1.0 - b, *h));
            let at = |x: usize, y: usize| { let v = px[(y * w + x) * 4 + ch as usize] as f32 / 255.0; if ch < 3 { base::image::srgb_to_linear(v) as f64 } else { v as f64 } };
            Some(((at(x0, y0) * (1.0 - fx) + at(x1, y0) * fx) * (1.0 - fy) + (at(x0, y1) * (1.0 - fx) + at(x1, y1) * fx) * fy, 0.0, 3e-6))
        }
    }
}
fn check(op: Op, e: &Env, v: [f32; 3], got: f32) {
    let v = std::array::from_fn(|k| v[k.min(op.arity() - 1)]);
    let Some((want, rel, abs)) = naive(op, e, v) else { return };
    let mut got = got as f64;
    // a remainder that rounds up to b is 0
    if op == Op::Mod && got == 0.0 && (want - v[1] as f64).abs() <= abs { got = v[1] as f64; }
    assert!(got == want || got.is_nan() && want.is_nan() || (got - want).abs() <= rel * want.abs() + abs, "{op:?}{:?} = {got}, want {want}", &v[..op.arity()]);
}
fn all_ops(e: &Env, r: &mut Rng) -> Vec<Op> {
    let mut at = || Lattice { seed: r.next() as u32, period: [[0; 3], [4, 0, 7], [1, 2, 3], [0, 0, 5000]][r.below(4)] };
    let l = [(); 5].map(|_| at());
    let (detail, rough, jitter) = (r.below(13) as f32 * 0.5, r.f(0.0, 1.0), [1.0, 1.0, 0.8, 0.3][r.below(4)]);
    let mut v = vec![
        Op::Neg, Op::Abs, Op::Sqrt, Op::Floor, Op::Ceil, Op::Round, Op::Fract, Op::Sign, Op::Exp, Op::Ln, Op::Sin, Op::Cos, Op::Add, Op::Sub, Op::Mul, Op::Div, Op::Mod, Op::Min, Op::Max,
        Op::Pow, Op::Trunc, Op::Fmod, Op::Cbrt, Op::Log1p, Op::Expm1, Op::Sinh, Op::Cosh, Op::Atan2, Op::Lt, Op::Le, Op::Gt, Op::Ge, Op::Eq, Op::Ne, Op::MulAdd, Op::Select, Op::Smoothstep, Op::Wave(Wave::Sine), Op::Wave(Wave::Saw), Op::Wave(Wave::Tri),
        Op::Noise(l[0]), Op::Fbm(Fractal { detail, rough, at: l[1] }), Op::Ridged(Fractal { detail, rough, at: l[2] }), Op::Hash { seed: 7 },
    ];
    v.extend([Cell::F1, Cell::F2, Cell::Edge, Cell::Id, Cell::X, Cell::Y, Cell::Z].map(|out| Op::Cells(Cells { out, jitter, at: l[3] })));
    v.extend(e.ramps.iter().flat_map(|r| [0, 1].map(|ch| Op::Ramp { table: r.0, ch })));
    v.extend([0, 1].map(|ch| Op::Lookup { table: e.rows.0, ch }));
    v.extend([0, 1, 2, 3].map(|ch| Op::Image { image: e.image.0, ch, repeat: ch % 2 == 0 }));
    v
}

/// every op on every combination of awkward values, and on plain ones
#[test]
fn ops_match_their_documentation() {
    let odd = [0.0, -0.0, 1.0, -1.0, 0.5, -2.5, 3.0, 0.3, -1e-9, 1e-40, 7e4, -4e8, 1e30, f32::MAX, f32::INFINITY, f32::NEG_INFINITY, f32::NAN];
    let mut r = Rng(7);
    let mut c: [Vec<f32>; 3] = Default::default();
    for x in odd { for y in odd { for z in odd { for (c, v) in c.iter_mut().zip([x, y, z]) { c.push(v); } } } }
    for s in [1.0, 9.0, 300.0, 9e4] { for c in &mut c { c.extend(r.col(1000, -s, s)); } }
    let mut g = Graph::default();
    let (e, p) = (env(&mut g), g.p());
    for op in all_ops(&e, &mut r) {
        let o = g.op(op, &p[..op.arity()]);
        let out = eval(&g, &[o], [&c[0], &c[1], &c[2]]);
        for i in 0..c[0].len() { check(op, &e, [c[0][i], c[1][i], c[2][i]], out[0][i]); }
    }
    // the same through constant folding
    for _ in 0..40 {
        for op in all_ops(&e, &mut r) {
            let v = [0; 3].map(|_| if r.below(2) == 0 { odd[r.below(12)] } else { r.f(-9.0, 9.0) });
            let k = v.map(|v| g.konst(v));
            let o = g.op(op, &k[..op.arity()]);
            check(op, &e, v, g.as_const(o).expect("constants fold"));
        }
    }
}

/// Every node of random graphs against the naive value of its arguments (folding, simplification, kernels); then a few outputs alone,
/// which reuses registers and splits batches differently, must give the same bits.
#[test]
fn random_graphs_match() {
    let mut r = Rng(99);
    for round in 0..80 {
        let mut g = Graph::default();
        let e = env(&mut g);
        let mut ids: Vec<Id> = g.p().to_vec();
        ids.extend([0.7, 0.0, 1.0, 2.0, -3.0].map(|v| g.konst(v)));
        let mut made = vec![];
        for _ in 0..80 {
            let ops = all_ops(&e, &mut r);
            let op = ops[r.below(ops.len())];
            // wide graphs in odd rounds, chains in even ones
            let a: Vec<Id> = (0..op.arity()).map(|_| if round % 2 == 0 { ids[ids.len() - 1 - r.below(4)] } else { ids[r.below(ids.len())] }).collect();
            ids.push(g.op(op, &a));
            made.push((op, a, ids[ids.len() - 1]));
        }
        let n = [0, 1, 7, 8, 9, 255, 256, 257, 1000, 40_000][round % 10];
        let c = [0; 3].map(|_| r.col(n, -3.0, 3.0));
        let nodes: Vec<Id> = (0..g.nodes.len() as Id).collect();
        let all = eval(&g, &nodes, [&c[0], &c[1], &c[2]]);
        for (op, a, o) in &made {
            for i in (0..n).step_by(n / 60 + 1).chain(n.saturating_sub(3)..n) {
                let v = std::array::from_fn(|k| all[a[k.min(a.len() - 1)] as usize][i]);
                if v.iter().all(|x: &f32| x.abs() < 1e15) { check(*op, &e, v, all[*o as usize][i]); }
            }
        }
        let outs: Vec<Id> = (0..1 + r.below(9)).map(|_| ids[r.below(ids.len())]).collect();
        for (o, got) in outs.iter().zip(eval(&g, &outs, [&c[0], &c[1], &c[2]])) {
            assert!(got.iter().zip(&all[*o as usize]).all(|(a, b)| a.to_bits() == b.to_bits()), "round {round}, n {n}, node {o}");
        }
    }
}
