use crate::*;

/// xorshift, so the tests do not lean on the hash they check
pub struct Rng(pub u64);
impl Rng {
    pub fn next(&mut self) -> u64 { self.0 ^= self.0 << 13; self.0 ^= self.0 >> 7; self.0 ^= self.0 << 17; self.0 }
    pub fn below(&mut self, n: usize) -> usize { (self.next() >> 20) as usize % n }
    pub fn f(&mut self, lo: f32, hi: f32) -> f32 { lo + (hi - lo) * ((self.next() >> 40) as f32 / (1u64 << 24) as f32) }
    pub fn col(&mut self, n: usize, lo: f32, hi: f32) -> Vec<f32> { (0..n).map(|_| self.f(lo, hi)).collect() }
}
/// evaluates outputs over P columns
pub fn eval(g: &Graph, outs: &[Id], p: [&[f32]; 3]) -> Vec<Vec<f32>> {
    let prog = Program::new(g, outs);
    let n = p[0].len();
    let cols: Vec<&[f32]> = prog.inputs().iter().map(|i| match i { In::P(k) => p[*k as usize], _ => panic!() }).collect();
    let mut out = vec![vec![0.0; n]; outs.len()];
    prog.eval(&cols, n, &mut out.iter_mut().map(|v| &mut v[..]).collect::<Vec<_>>());
    out
}
/// one op on scalars through a real program, not through folding
fn op1(op: Op, v: [f32; 3]) -> f32 {
    let mut g = Graph::default();
    let p = g.p();
    let o = g.op(op, &p[..op.arity()]);
    eval(&g, &[o], [&[v[0]], &[v[1]], &[v[2]]])[0][0]
}

#[test]
fn graph_shares_folds_and_drops() {
    let mut g = Graph::default();
    let [x, y, _] = g.p();
    let (a, b) = (g.add(x, y), g.add(y, x));
    assert_eq!(a, b);
    let (two, three, zero) = (g.konst(2.0), g.konst(3.0), g.konst(0.0));
    let six = g.mul(two, three);
    assert_eq!(g.as_const(six), Some(6.0));
    // a layer of strength 0 and everything under it disappears
    let n = g.op(Op::Fbm(Fractal::default()), &[x, y, zero]);
    let k = g.mul(n, zero);
    assert_eq!(g.mix(x, y, k), x);
    let cube = g.op(Op::Pow, &[x, three]);
    let p = Program::new(&g, &[cube]);
    assert_eq!((p.stats().0, p.inputs()), (2, &[In::P(0)][..]));
    assert_eq!(eval(&g, &[cube, six], [&[-2.0], &[0.0], &[0.0]]), [[-8.0], [6.0]]);
    // folding and running give the same bits
    let mut r = Rng(3);
    for op in [Op::Sin, Op::Exp, Op::Pow, Op::Atan2, Op::Noise(Lattice::default()), Op::Cells(Cells::default()), Op::Hash { seed: 4 }, Op::Smoothstep] {
        for _ in 0..50 {
            let v = [r.f(-4.0, 4.0), r.f(-4.0, 4.0), r.f(-4.0, 4.0)];
            let c = v.map(|v| g.konst(v));
            let f = g.op(op, &c[..op.arity()]);
            assert_eq!(g.as_const(f).unwrap().to_bits(), op1(op, v).to_bits(), "{op:?} {v:?}");
        }
    }
    // four cell outputs are one instruction; a uniform input column holds for all samples
    let p3 = g.p();
    let cells: Vec<Id> = [Cell::F1, Cell::F2, Cell::Edge, Cell::Id].map(|out| g.op(Op::Cells(Cells { out, ..Default::default() }), &p3)).to_vec();
    assert_eq!(Program::new(&g, &cells).stats().0, 1);
    let t = g.input(In::Time);
    let s = g.add(x, t);
    let mut out = vec![0.0; 500];
    Program::new(&g, &[s]).eval(&[&vec![1.0; 500], &[2.0]], 500, &mut [&mut out]);
    assert!(out.iter().all(|&v| v == 3.0));
}

#[test]
fn deep_and_wide_graphs() {
    let mut g = Graph::default();
    let [x, y, _] = g.p();
    let mut c = x;
    for i in 0..200_000 { let k = g.konst(i as f32 * 1e-6); c = g.op(if i % 2 == 0 { Op::Add } else { Op::Sub }, &[c, k]); }
    let p = Program::new(&g, &[c]);
    assert_eq!((p.stats().1, p.stats().2), (1, 256));
    // 100 values alive at once: smaller batches, same answer
    let v: Vec<Id> = (0..100).map(|i| { let k = g.konst(i as f32 + 0.5); g.mul(y, k) }).collect();
    let p = Program::new(&g, &v);
    let (_, regs, lanes) = p.stats();
    assert!(regs == 100 && regs * lanes * 4 <= 20 << 10, "{regs} x {lanes}");
    Program::new(&g, &[]).eval(&[], 9, &mut []);
    let out = eval(&g, &v, [&[0.0; 77], &[2.0; 77], &[0.0; 77]]);
    assert!((0..100).all(|i| out[i].iter().all(|&o| o == 2.0 * i as f32 + 1.0)));
}

#[test]
fn ramps_arrays_images() {
    let mut g = Graph::default();
    let [x, y, _] = g.p();
    let q = [-1.0, 0.2, 0.3, 0.5, 0.6, 0.8, 9.0, f32::NAN];
    let stops = [(0.8, [1.0, 0.0, 0.0]), (0.2, [0.0, 0.0, 1.0]), (0.5, [0.5, 0.0, 1.0]), (0.5, [0.0, 1.0, 1.0])];
    let c = g.ramp(x, &stops, Interp::Linear).unwrap();
    let out = eval(&g, &c, [&q, &[0.0; 8], &[0.0; 8]]);
    let near = |a: &[f32], b: &[f32]| a.iter().zip(b).all(|(a, b)| (a - b).abs() < 1e-6);
    assert!(near(&out[0], &[0.0, 0.0, 0.5 / 3.0, 0.0, 1.0 / 3.0, 1.0, 1.0, 0.0]) && near(&out[1], &[0.0, 0.0, 0.0, 1.0, 2.0 / 3.0, 0.0, 0.0, 0.0]), "{out:?}");
    // any length: the short, exact and binary-search paths agree with a scan
    for n in [1usize, 2, 7, 8, 9, 16, 17, 100, 1000] {
        let mut r = Rng(n as u64);
        let mut s: Vec<(f32, Vec<f32>)> = (0..n).map(|_| (r.f(0.0, 1.0), vec![r.f(0.0, 1.0)])).collect();
        s.sort_by(|a, b| a.0.total_cmp(&b.0));
        let table = g.table(&s, Interp::Step).unwrap();
        let o = g.op(Op::Ramp { table, ch: 0 }, &[x]);
        let mut q = r.col(200, -0.1, 1.1);
        q.extend([s[n - 1].0, s[0].0, f32::INFINITY, f32::NEG_INFINITY]);
        let zero = vec![0.0; q.len()];
        let out = eval(&g, &[o], [&q, &zero, &zero]);
        for (q, o) in q.iter().zip(&out[0]) { assert_eq!(*o, s.iter().rev().find(|s| s.0 <= *q).unwrap_or(&s[0]).1[0], "{n} stops at {q}"); }
    }
    let rows: Vec<Vec<f32>> = (0..40).map(|i| vec![i as f32, -(i as f32)]).collect();
    let table = g.array(&rows.iter().map(|r| &r[..]).collect::<Vec<_>>()).unwrap();
    let o = g.op(Op::Lookup { table, ch: 1 }, &[x]);
    assert_eq!(eval(&g, &[o], [&[-5.0, 0.9, 12.5, 39.0, 1e9, f32::NAN], &[0.0; 6], &[0.0; 6]])[0], [0.0, 0.0, -12.0, -39.0, -39.0, 0.0]);
    assert!(g.table(&[], Interp::Linear).is_err() && g.table(&[(f32::NAN, vec![1.0])], Interp::Linear).is_err() && g.array(&[&[1.0], &[1.0, 2.0]]).is_err());

    // 2x2: top row 0 1, bottom row 2 3; v points up
    let t = Arc::new(Tex::F32(ImageF { w: 2, h: 2, ch: 1, px: vec![0.0, 1.0, 2.0, 3.0] }));
    let image = g.image(&t).unwrap();
    let (rep, clamp) = (g.op(Op::Image { image, ch: 0, repeat: true }, &[x, y]), g.op(Op::Image { image, ch: 0, repeat: false }, &[x, y]));
    let out = eval(&g, &[rep, clamp], [&[0.25, 0.75, 0.5, 0.0, 5.25, f32::NAN], &[0.75, 0.25, 0.5, 0.75, -0.25, f32::INFINITY], &[0.0; 6]]);
    assert_eq!((&out[0][..5], &out[1][..5]), (&[0.0, 3.0, 1.5, 0.5, 0.0][..], &[0.0, 3.0, 1.5, 0.0, 3.0][..]));
    assert!(g.image(&Arc::new(Tex::F32(ImageF { w: 9, h: 9, ch: 3, px: vec![0.0; 5] }))).is_err());
}

/// Blender's noise as OSL defines it: Perlin's reference gradients on Bob Jenkins' hash, fBM normalised by the summed weights.
fn reference_fbm(p: [f32; 3], detail: f32, rough: f32) -> f32 {
    fn hash(x: i32, y: i32, z: i32) -> u32 {
        let k = 0xdeadbeefu32.wrapping_add((3 << 2) + 13);
        let (mut a, mut b, mut c) = (k.wrapping_add(x as u32), k.wrapping_add(y as u32), k.wrapping_add(z as u32));
        for (i, r) in [14, 11, 25, 16, 4, 14, 24].into_iter().enumerate() {
            match i % 3 { 0 => c = (c ^ b).wrapping_sub(b.rotate_left(r)), 1 => a = (a ^ c).wrapping_sub(c.rotate_left(r)), _ => b = (b ^ a).wrapping_sub(a.rotate_left(r)) }
        }
        c
    }
    fn noise(p: [f32; 3]) -> f32 {
        let c = p.map(|v| v.floor());
        let f = [p[0] - c[0], p[1] - c[1], p[2] - c[2]];
        let u = f.map(|t| t * t * t * (t * (t * 6.0 - 15.0) + 10.0));
        let mut sum = 0.0;
        for i in 0..8 {
            let o = [i & 1, i >> 1 & 1, i >> 2];
            let d = [0, 1, 2].map(|k| f[k] - o[k] as f32);
            let h = hash(c[0] as i32 + o[0], c[1] as i32 + o[1], c[2] as i32 + o[2]) & 15;
            let a = if h < 8 { d[0] } else { d[1] };
            let b = if h < 4 { d[1] } else if h == 12 || h == 14 { d[0] } else { d[2] };
            let g = if h & 1 == 1 { -a } else { a } + if h & 2 == 2 { -b } else { b };
            sum += g * (0..3).map(|k| if o[k] == 1 { u[k] } else { 1.0 - u[k] }).product::<f32>();
        }
        sum * 0.982
    }
    let at = |n: usize| { let (mut s, mut a, mut m) = (0.0, 1.0, 0.0); for i in 0..n { s += a * noise(p.map(|v| v * (1 << i) as f32)); m += a; a *= rough; } 0.5 * s / m + 0.5 };
    let (lo, f) = (at(detail as usize + 1), detail.fract());
    if f > 0.0 { lo + (at(detail as usize + 2) - lo) * f } else { lo }
}
fn stats(v: &[f32]) -> (f32, f32) { let m = v.iter().sum::<f32>() / v.len() as f32; (m, (v.iter().map(|x| (x - m) * (x - m)).sum::<f32>() / v.len() as f32).sqrt()) }
fn corr(a: &[f32], b: &[f32]) -> f32 { let ((ma, sa), (mb, sb)) = (stats(a), stats(b)); a.iter().zip(b).map(|(x, y)| (x - ma) * (y - mb)).sum::<f32>() / (a.len() as f32 * sa * sb) }

#[test]
fn noise_looks_like_blenders() {
    let n = 40_000;
    let mut r = Rng(5);
    let c = [r.col(n, -300.0, 300.0), r.col(n, -300.0, 300.0), r.col(n, -300.0, 300.0)];
    let step: Vec<f32> = c[0].iter().map(|x| x + 0.125).collect();
    for (detail, rough) in [(0.0, 0.5), (2.0, 0.5), (4.0, 0.55), (5.0, 0.6), (3.5, 0.7), (15.0, 1.0)] {
        let mut g = Graph::default();
        let p = g.p();
        let f = g.op(Op::Fbm(Fractal { detail, rough, at: Lattice::default() }), &p);
        let mine = eval(&g, &[f], [&c[0], &c[1], &c[2]]).remove(0);
        let next = eval(&g, &[f], [&step, &c[1], &c[2]]).remove(0);
        let r0: Vec<f32> = (0..n).map(|i| reference_fbm([c[0][i], c[1][i], c[2][i]], detail, rough)).collect();
        let r1: Vec<f32> = (0..n).map(|i| reference_fbm([step[i], c[1][i], c[2][i]], detail, rough)).collect();
        // feature size: how much the value moves over 1/8 of a unit
        let slope = |a: &[f32], b: &[f32]| stats(&a.iter().zip(b).map(|(a, b)| a - b).collect::<Vec<_>>()).1;
        let ((m, sd), (rm, rsd)) = (stats(&mine), stats(&r0));
        let (sl, rsl) = (slope(&mine, &next), slope(&r0, &r1));
        let q = |v: &[f32]| { let mut v = v.to_vec(); v.sort_by(f32::total_cmp); [0.001, 0.05, 0.25, 0.75, 0.95, 0.999].map(|p| v[(p * n as f32) as usize]) };
        let (qa, qb) = (q(&mine), q(&r0));
        assert!((m - rm).abs() < 0.004 && (sd / rsd - 1.0).abs() < 0.03 && (sl / rsl - 1.0).abs() < 0.06, "detail {detail}: mean {m} {rm}, sd {sd} {rsd}, slope {sl} {rsl}");
        assert!(qa.iter().zip(qb).all(|(a, b)| (a - b).abs() < 0.02), "detail {detail}: {qa:?} {qb:?}");
        assert!(mine.iter().all(|v| (0.0..=1.0).contains(v)));
    }
}

#[test]
fn noise_has_no_direction_and_tiles() {
    let n = 60_000;
    let mut r = Rng(11);
    let c = [r.col(n, 0.0, 8.0), r.col(n, 0.0, 8.0), r.col(n, 0.0, 8.0)];
    let mut g = Graph::default();
    let p = g.p();
    let at = Lattice { seed: 9, period: [8, 4, 0] };
    let f = Fractal { detail: 3.5, rough: 0.6, at };
    let mut outs = vec![g.op(Op::Fbm(f), &p), g.op(Op::Ridged(f), &p)];
    for out in [Cell::F1, Cell::F2, Cell::Edge, Cell::Id] { outs.push(g.op(Op::Cells(Cells { out, jitter: 1.0, at }), &p)); }
    let warp = g.konst(0.3);
    outs.push(g.fbm(p, f, warp));
    let a = eval(&g, &outs, [&c[0], &c[1], &c[2]]);
    let shifted: Vec<Vec<f32>> = [8.0, -12.0].iter().enumerate().map(|(k, d)| c[k].iter().map(|x| x + d).collect()).collect();
    let b = eval(&g, &outs, [&shifted[0], &shifted[1], &c[2]]);
    for (a, b) in a.iter().zip(&b) { let bad = a.iter().zip(b).filter(|(a, b)| (*a - *b).abs() > 2e-3).count(); assert!(bad < n / 1000, "{bad} samples do not tile"); }
    assert!(a[1].iter().all(|v| (0.0..=1.0).contains(v)) && stats(&a[1]).1 > 0.1);

    // same slope along every axis and diagonal, and neighbouring cells and seeds are unrelated
    let mut far = |lo, hi| [r.col(n, lo, hi), r.col(n, lo, hi), r.col(n, lo, hi)];
    let c = far(-500.0, 500.0);
    let (n0, n1) = (g.op(Op::Noise(Lattice::default()), &p), g.op(Op::Noise(Lattice { seed: 1, period: [0; 3] }), &p));
    let base = eval(&g, &[n0, n1], [&c[0], &c[1], &c[2]]);
    let v = corr(&base[0], &base[1]);
    assert!(v.abs() < 0.02, "two seeds correlate: {v}");
    let moved = |d: [f32; 3]| { let q: Vec<Vec<f32>> = (0..3).map(|k| c[k].iter().map(|x| x + d[k]).collect()).collect(); eval(&g, &[n0], [&q[0], &q[1], &q[2]]).remove(0) };
    let s = 0.2;
    let near: Vec<f32> = [[s, 0.0, 0.0], [0.0, s, 0.0], [0.0, 0.0, s]].iter().map(|d| corr(&base[0], &moved(*d))).collect();
    assert!(near.iter().all(|v| (v - near[0]).abs() < 0.01), "{near:?}");
    // from 2 units on no lattice point is shared
    for d in [[2.0, 0.0, 0.0], [0.0, 2.0, 0.0], [0.0, 0.0, 2.0], [2.0, 2.0, 0.0], [-3.0, 5.0, 2.0], [64.0, 0.0, 0.0], [0.0, 256.0, 256.0]] { let v = corr(&base[0], &moved(d)); assert!(v.abs() < 0.03, "offset {d:?}: correlation {v}"); }
}

#[test]
fn cells_are_voronoi() {
    let n = 20_000;
    let mut r = Rng(21);
    let c = [r.col(n, -50.0, 50.0), r.col(n, -50.0, 50.0), r.col(n, -50.0, 50.0)];
    let mut g = Graph::default();
    let p = g.p();
    let outs = [Cell::F1, Cell::F2, Cell::Edge, Cell::Id, Cell::X, Cell::Y, Cell::Z].map(|out| g.op(Op::Cells(Cells { out, ..Default::default() }), &p));
    let o = eval(&g, &outs, [&c[0], &c[1], &c[2]]);
    let at = eval(&g, &outs, [&o[4], &o[5], &o[6]]);
    // one output alone gives the same bits as all together
    for (k, f) in outs.iter().enumerate() { assert!(eval(&g, &[*f], [&c[0], &c[1], &c[2]])[0].iter().zip(&o[k]).all(|(a, b)| a.to_bits() == b.to_bits()), "output {k}"); }
    for i in 0..n {
        let d = ((c[0][i] - o[4][i]).powi(2) + (c[1][i] - o[5][i]).powi(2) + (c[2][i] - o[6][i]).powi(2)).sqrt();
        assert!((d - o[0][i]).abs() < 1e-4 && o[0][i] <= o[1][i] && o[2][i] >= 0.0 && (0.0..1.0).contains(&o[3][i]));
        assert!(o[2][i] <= (o[1][i] + o[0][i]) * 0.5 + 1e-4, "the wall is at most as far as the bisector with the second point");
        // standing on the feature point gives distance 0 and the same cell
        assert!(at[0][i] < 1e-4 && at[3][i] == o[3][i]);
    }
    // one uniform point in each unit cube, brute force over 5^3 cubes with another generator
    let brute: Vec<f32> = (0..4000).map(|_| {
        let q = [r.f(0.0, 1.0), r.f(0.0, 1.0), r.f(0.0, 1.0)];
        (0..125).map(|k| [k % 5, k / 5 % 5, k / 25].iter().zip(q).map(|(&o, q)| (o as f32 - 2.0 + r.f(0.0, 1.0) - q).powi(2)).sum::<f32>()).fold(9.0, f32::min).sqrt()
    }).collect();
    let ((m, s), (bm, bs)) = (stats(&o[0]), stats(&brute));
    assert!((m - bm).abs() < 0.015 && (s - bs).abs() < 0.01, "{m} {s} against {bm} {bs}");
    assert!((stats(&o[3]).0 - 0.5).abs() < 0.01);
    // no jitter: a regular grid of points in the cube centres
    let grid = g.op(Op::Cells(Cells { jitter: 0.0, ..Default::default() }), &p);
    assert_eq!(eval(&g, &[grid], [&[0.5, 1.0], &[0.5, 0.5], &[-0.5, 0.5]])[0], [0.0, 0.5]);
    let h = g.op(Op::Hash { seed: 0 }, &p);
    let h = eval(&g, &[h], [&c[0], &c[1], &c[2]]);
    let (m, s) = stats(&h[0]);
    assert!((m - 0.5).abs() < 0.01 && (s - 0.2887).abs() < 0.005);
}

#[test]
fn distances_and_gradients() {
    let n = 5000;
    let mut r = Rng(31);
    let c = [r.col(n, -2.0, 2.0), r.col(n, -2.0, 2.0), r.col(n, -2.0, 2.0)];
    let mut g = Graph::default();
    let p = g.p();
    let (r1, r2, half) = (g.konst(0.7), g.konst(0.2), g.konst3(V3 { x: 0.5, y: 0.8, z: 0.3 }));
    let (a, b) = (g.konst3(V3 { x: -0.5, y: 0.0, z: 0.1 }), g.konst3(V3 { x: 0.6, y: 0.4, z: -0.3 }));
    let shapes = [g.sphere(p, r1), g.cuboid(p, half), g.round_box(p, half, r2), g.capsule(p, a, b, r2), g.torus(p, r1, r2), g.cylinder(p, r1, r2)];
    // a distance field has slope 1, and stepping by the distance lands on the surface
    for s in shapes {
        let d = g.grad(s, 1e-3);
        let o = eval(&g, &[s, d[0], d[1], d[2]], [&c[0], &c[1], &c[2]]);
        let slope: Vec<f32> = (0..n).map(|i| (o[1][i].powi(2) + o[2][i].powi(2) + o[3][i].powi(2)).sqrt()).collect();
        assert!(slope.iter().filter(|s| (*s - 1.0).abs() > 0.02).count() < n / 50, "slope {:?}", stats(&slope));
        let q: Vec<Vec<f32>> = (0..3).map(|k| (0..n).map(|i| c[k][i] - o[0][i] * o[k + 1][i]).collect()).collect();
        let on = eval(&g, &[s], [&q[0], &q[1], &q[2]]);
        assert!(on[0].iter().zip(&o[0]).filter(|(v, d)| **d > 0.0 && v.abs() > 0.02).count() < n / 50);
    }
    let at = |g: &Graph, id: Id, q: [f32; 3]| eval(g, &[id], [&[q[0]], &[q[1]], &[q[2]]])[0][0];
    assert!((at(&g, shapes[1], [1.5, 0.0, 0.0]) - 1.0).abs() < 1e-6 && (at(&g, shapes[1], [0.0; 3]) + 0.3).abs() < 1e-6);
    assert!((at(&g, shapes[2], [1.5, 0.0, 0.0]) - 1.0).abs() < 1e-6 && (at(&g, shapes[4], [0.7, 0.0, 0.0]) + 0.2).abs() < 1e-6);
    let (k, zero) = (g.konst(0.4), g.konst(0.0));
    let (u, i) = (g.smin(p[0], p[1], k), g.smax(p[0], p[1], k));
    assert!((at(&g, u, [1.0, 1.0, 0.0]) - 0.9).abs() < 1e-6 && at(&g, u, [1.0, 2.0, 0.0]) == 1.0 && (at(&g, i, [1.0, 1.0, 0.0]) - 1.1).abs() < 1e-6);
    let hard = g.smin(p[0], p[1], zero);
    assert_eq!(at(&g, hard, [1.0, 1.0, 0.0]), 1.0);
    let rate = g.konst(std::f32::consts::FRAC_PI_2);
    let t = g.twist(p, rate);
    assert!((at(&g, t[0], [0.0, 1.0, 1.0]) - 1.0).abs() < 1e-6 && at(&g, t[1], [0.0, 1.0, 1.0]).abs() < 1e-6, "a quarter turn at 1 m carries x to y");
    let cell = [k, zero, zero];
    let q = g.repeat(p, cell);
    assert!(q[1] == p[1] && (at(&g, q[0], [0.9, 0.0, 0.0]) - 0.1).abs() < 1e-6);
    // what does not depend on an axis costs nothing in its gradient
    let f = g.op(Op::Sin, &[p[0]]);
    let d = g.grad(f, 1e-3);
    assert_eq!((g.as_const(d[1]), g.as_const(d[2])), (Some(0.0), Some(0.0)));
    assert!((at(&g, d[0], [0.4, 0.0, 0.0]) - 0.4f32.cos()).abs() < 2e-3);
    // hsv there and back
    let (h, m) = (g.hsv(p), c.each_ref().map(|c| c.iter().map(|v| v * 0.25 + 0.5).collect::<Vec<_>>()));
    let back = g.rgb(h);
    let o = eval(&g, &back, [&m[0], &m[1], &m[2]]);
    for k in 0..3 { for i in 0..n { assert!((o[k][i] - m[k][i]).abs() < 2e-6, "{k} {i}"); } }
    let o = eval(&g, &h, [&[0.0, 0.5], &[1.0, 0.5], &[0.0, 0.5]]);
    assert!((o[0][0] - 1.0 / 3.0).abs() < 1e-6 && o[1] == [1.0, 0.0] && o[2] == [1.0, 0.5]);
}

/// Lattice quality: nothing repeats within 4096 cells, no rows, columns or rectangles stand out.
#[test]
fn lattice_has_no_structure() {
    // noise, cell id and hash at the points f(k, i)
    let sample = |seed: u32, n: usize, f: &dyn Fn(usize, usize) -> f32| {
        let mut g = Graph::default();
        let (p, at) = (g.p(), Lattice { seed, period: [0; 3] });
        let outs = [g.op(Op::Noise(at), &p), g.op(Op::Cells(Cells { out: Cell::Id, jitter: 0.0, at }), &p), g.op(Op::Hash { seed }, &p)];
        let c = [0, 1, 2].map(|k| (0..n).map(|i| f(k, i)).collect::<Vec<_>>());
        eval(&g, &outs, [&c[0], &c[1], &c[2]]).into_iter().map(|o| { let (m, sd) = stats(&o); o.iter().map(|x| (x - m) / sd).collect::<Vec<f32>>() })
    };
    // 8192 cells along axes and diagonals, near 0 and far out, against every shift up to 4096
    for (seed, dir, start) in [(0, [1.0, 0.0, 0.0], 0.0), (0, [0.0, 1.0, 0.0], -4096.0), (1, [0.0, 0.0, 1.0], 1e6), (2, [1.0, 1.0, 0.0], -1e6), (3, [1.0, -1.0, 1.0], 0.0)] {
        for v in sample(seed, 8192, &|k, i| start + 0.5 + i as f32 * dir[k]) {
            let worst = (2..=4096).map(|s| ((0..4096).map(|i| v[i] * v[i + s]).sum::<f32>() / 4096.0).abs()).fold(0.0, f32::max);
            assert!(worst < 0.085, "{dir:?}: a shift correlates by {worst}");
        }
    }
    // sheets of 256 x 256 cells: sums over rows and columns, and products over rectangles, spread as for independent numbers
    // (noise 4/3 as much, because neighbours share corners)
    let n = 256;
    for plane in 0..3 {
        let mut sum = [[0.0f32; 3]; 3];
        for seed in 0..16 {
            for (v, sum) in sample(seed, n * n, &|k, i| if k == plane { 3.5 } else if k == (plane + 1) % 3 { (i % n) as f32 - 127.5 } else { (i / n) as f32 + 0.5 }).zip(&mut sum) {
                let line = |step: usize, next: usize| (0..n).map(|a| (0..n).map(|b| v[a * next + b * step]).sum::<f32>().powi(2)).sum::<f32>() / (n * n) as f32;
                let rect = |dx: usize, dy: usize| { let k = (0..(n - dy) * n).filter(|i| i % n + dx < n); k.map(|i| v[i] * v[i + dx] * v[i + dy * n] * v[i + dy * n + dx]).sum::<f32>().powi(2) / ((n - dx) * (n - dy)) as f32 };
                for (s, x) in sum.iter_mut().zip([line(1, n), line(n, 1), (rect(2, 3) + rect(16, 16) + rect(64, 2) + rect(128, 128)) / 4.0]) { *s += x / 16.0; }
            }
        }
        for (k, [rows, cols, rect]) in sum.into_iter().enumerate() {
            let want = if k == 0 { 4.0 / 3.0 } else { 1.0 };
            assert!((rows - want).abs() < 0.12 && (cols - want).abs() < 0.12 && rect < 1.8, "plane {plane}, kind {k}: rows {rows}, columns {cols}, rectangles {rect}");
        }
    }
}

#[test]
fn noise_is_continuous_and_seeds_differ() {
    let n = 30_000;
    let mut r = Rng(3);
    let mut g = Graph::default();
    let p = g.p();
    // across a cell border the values move no more than their slope allows, near 0 and far out
    for size in [8.0f32, 4000.0, 60_000.0] {
        let e = size / (1 << 22) as f32;
        let mid: Vec<f32> = r.col(n, -size, size).iter().map(|v| v.floor()).collect();
        let (y, z) = (r.col(n, -size, size), r.col(n, -size, size));
        let (lo, hi): (Vec<f32>, Vec<f32>) = mid.iter().map(|c| (c - e, c + e)).unzip();
        let mut o = vec![g.op(Op::Noise(Lattice::default()), &p)];
        for out in [Cell::F1, Cell::F2, Cell::Edge] { o.push(g.op(Op::Cells(Cells { out, ..Default::default() }), &p)); }
        for k in 0..3 {
            let run = |x: &[f32]| { let mut c = [x, &y, &z]; c.swap(0, k); eval(&g, &o, c) };
            for (j, (a, b)) in run(&lo).iter().zip(&run(&hi)).enumerate() {
                let jump = a.iter().zip(b).map(|(a, b)| (a - b).abs()).fold(0.0, f32::max);
                assert!(jump < 2.5 * e + 2e-6, "output {j} jumps by {jump} at a border of axis {k}, size {size}");
            }
        }
    }
    // fBMs of different seeds are unrelated, also at scales where their octaves line up
    let c = [0; 3].map(|_| r.col(n, -500.0, 500.0));
    let mut outs = vec![];
    for seed in 0..5 { for scale in [1.0, 2.0, 4.0] { let k = g.konst(scale); let q = p.map(|p| g.mul(p, k)); outs.push(g.op(Op::Fbm(Fractal { detail: 4.0, rough: 0.7, at: Lattice { seed, period: [0; 3] } }), &q)); } }
    let o = eval(&g, &outs, [&c[0], &c[1], &c[2]]);
    for a in 0..o.len() { for b in 0..a / 3 * 3 { let v = corr(&o[a], &o[b]); assert!(v.abs() < 0.03, "seeds {} and {} correlate: {v}", a / 3, b / 3); } }
}

/// Feature points of cubes up to 3 apart on each axis are unrelated in every pair of coordinates.
#[test]
fn feature_points_are_unrelated() {
    let n = 24usize;
    for seed in 0..4 {
        let mut g = Graph::default();
        let p = g.p();
        let outs = [Cell::X, Cell::Y, Cell::Z].map(|out| g.op(Op::Cells(Cells { out, jitter: 0.5, at: Lattice { seed, period: [0; 3] } }), &p));
        // with jitter 0.5 a cube's own point is the nearest to its centre
        let c = [1, n, n * n].map(|step| (0..n * n * n).map(|i| (i / step % n) as f32 - 11.5).collect::<Vec<_>>());
        let o = eval(&g, &outs, [&c[0], &c[1], &c[2]]);
        // -1/4..1/4 to variance 1
        let v = [0, 1, 2].map(|k| o[k].iter().zip(&c[k]).map(|(o, c)| (o - c) * 48f32.sqrt()).collect::<Vec<_>>());
        for d in (0..64).map(|i| [i % 4, i / 4 % 4, i / 16]) {
            let shift = d[0] + (d[1] + d[2] * n) * n;
            let near: Vec<usize> = (0..n * n * n).filter(|i| i % n + d[0] < n && i / n % n + d[1] < n && i / n / n + d[2] < n).collect();
            for (a, b) in (0..9).map(|i| (i / 3, i % 3)).filter(|(a, b)| shift > 0 || a < b) {
                let r = near.iter().map(|&i| v[a][i] * v[b][i + shift]).sum::<f32>() / (near.len() as f32).sqrt();
                assert!(r.abs() < 5.0, "seed {seed}: axes {a} and {b} of cubes {d:?} apart correlate, {r} sigma");
            }
        }
    }
}

#[test]
fn numpy_answers() {
    // np.float32 results, run once with numpy
    let pow = [(-2.0, 3.0, -8.0), (-2.0, 200.0, f32::INFINITY), (-2.0, -201.0, -0.0), (-1.5, 2.0, 2.25), (-2.0, -2.0, 0.25), (-0.0, -1.0, f32::NEG_INFINITY), (-3.0, 21.0, -10460353536.0f32), (-1.1, 17.0, -5.054472)];
    for (a, b, want) in pow {
        let got = op1(Op::Pow, [a, b, 0.0]);
        assert_eq!(got.to_bits(), want.to_bits(), "{a}^{b} = {got}, numpy {want}");
    }
    let x = [-2.5, 1e-4, -27.0, 3.0];
    let n = f32::NAN;
    for (op, want) in [
        (Op::Trunc, [-2.0, 0.0, -27.0, 3.0]),
        (Op::Cbrt, [-1.3572088, 0.046415888, -3.0, 1.4422495]),
        (Op::Log1p, [n, 9.9995e-05, n, 1.3862944]),
        (Op::Expm1, [-0.917915, 0.000100005, -1.0, 19.085537]),
        (Op::Sinh, [-6.0502043, 1e-4, -2.6602412e11, 10.017875]),
        (Op::Cosh, [6.1322894, 1.0, 2.6602412e11, 10.067662]),
        (Op::Fmod, [-0.5, 1e-4, -1.0, 1.0]),
    ] {
        for (x, want) in x.into_iter().zip(want) {
            let got = op1(op, [x, 2.0, 0.0]);
            assert!(got.is_nan() && f32::is_nan(want) || (got - want).abs() <= 3e-7 * want.abs(), "{op:?}({x}) = {got}, numpy {want}");
        }
    }
}
