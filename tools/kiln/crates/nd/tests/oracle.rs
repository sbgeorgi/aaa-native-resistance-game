//! Compares against numpy 2.1.3. Each check names the Python expression; gen.py evaluates it into golden.txt.
use nd::Ix::{Ellipsis, Int, New};
use nd::*;
use std::collections::HashMap;

struct Gold { m: HashMap<&'static str, (&'static str, Vec<usize>, Vec<u8>, Vec<u8>)>, bad: Vec<String>, n: usize }
fn gold() -> Gold {
    let m = include_str!("golden.txt").lines().map(|l| {
        let p: Vec<&str> = l.split('\t').collect();
        let hex = |s: &str| s.as_bytes().chunks(2).map(|c| u8::from_str_radix(std::str::from_utf8(c).unwrap(), 16).unwrap()).collect();
        (p[0], (p[1], p[2].split(',').filter(|s| !s.is_empty()).map(|s| s.parse().unwrap()).collect(), hex(p[3]), hex(p.get(4).unwrap_or(&""))))
    }).collect();
    Gold { m, bad: vec![], n: 0 }
}
impl Gold {
    /// tol: allowed difference relative to max(|want|, 1e-300), in units of the dtype's epsilon; 0 = same bits (any NaN equals any NaN)
    fn check(&mut self, name: &str, tol: f64, got: Res<Array>) {
        self.n += 1;
        let Some((dt, shape, hex, digest)) = self.m.get(name) else { return self.bad.push(format!("{name}: not in golden.txt, run gen.py")) };
        let got = match got { Ok(a) => a, Err(e) => return self.bad.push(format!("{name}: {e}")) };
        if got.dtype().name() != *dt || got.shape() != &shape[..] { return self.bad.push(format!("{name}: got {} {:?}, want {dt} {shape:?}", got.dtype().name(), got.shape())); }
        let want = Array::from_bytes(hex, got.dtype()).unwrap();
        if tol == 0.0 && got.to_vec::<f64>().iter().all(|x| !x.is_nan()) {
            let mut b = got.to_bytes();
            b.resize(b.len().next_multiple_of(8), 0);
            let d = h(Array::from_bytes(&b, DType::I64)).unwrap();
            if d.to_bytes() != *digest { self.bad.push(format!("{name}: some element differs")); }
        }
        let got = got.ravel().get(&[sl(None, None, got.size().div_ceil(24).max(1) as i64)]).unwrap();
        let (g, w) = (got.to_vec::<f64>(), want.to_vec::<f64>());
        let eps = if got.dtype() == DType::F32 { f32::EPSILON as f64 } else { f64::EPSILON };
        if !got.dtype().is_float() { if got.to_bytes() != *hex { self.bad.push(format!("{name}: got {got} want {want}")); } return; }
        let mut worst = (0.0, 0);
        for (i, (&a, &b)) in g.iter().zip(&w).enumerate() {
            let d = if a.to_bits() == b.to_bits() || a.is_nan() && b.is_nan() { 0.0 } else { (a - b).abs() / b.abs().max(1e-300) / eps + 1e-9 };
            if d > worst.0 || d.is_nan() { worst = (if d.is_nan() { f64::INFINITY } else { d }, i); }
        }
        if worst.0 > tol { self.bad.push(format!("{name}: off by {:.2} eps at {}: {:e} want {:e}", worst.0, worst.1, g[worst.1], w[worst.1])); }
    }
    fn text(&mut self, name: &str, got: String) {
        self.n += 1;
        match self.m.get(name) { Some(w) if String::from_utf8_lossy(&w.2) == got => {} w => self.bad.push(format!("{name}: got\n{got}\nwant\n{}", w.map_or("?".into(), |w| String::from_utf8_lossy(&w.2).into_owned()))) }
    }
    fn done(self) { assert!(self.bad.is_empty(), "{} of {} differ from numpy:\n{}", self.bad.len(), self.n, self.bad.join("\n")); }
}
fn h(a: Res<Array>) -> Res<Array> {
    let a = a?;
    let b = a.to_bytes();
    let w = a.dtype().size();
    let (mut x, mut s) = (0u64, 0u64);
    for (i, c) in b.chunks(w).enumerate() { let mut t = [0u8; 8]; t[..w].copy_from_slice(c); let v = u64::from_le_bytes(t).wrapping_mul(2 * i as u64 + 1); x ^= v; s = s.wrapping_add(v); }
    Ok(Array::vec1(vec![x as i64, s as i64]))
}
fn rng(s: u64) -> Rng { Rng::new(s) }
fn sl(a: impl Into<Option<i64>>, b: impl Into<Option<i64>>, c: impl Into<Option<i64>>) -> Ix { Ix::Slice(a.into(), b.into(), c.into()) }
fn ints(v: &[i64]) -> Array { Array::vec1(v.to_vec()) }
fn fl(v: &[f64]) -> Array { Array::vec1(v.to_vec()) }
fn after(a: &Array, f: impl FnOnce(&Array) -> Res<()>) -> Res<Array> { let c = a.copy(); f(&c)?; Ok(c) }

#[test]
fn random() {
    let mut g = gold();
    macro_rules! ck { ($n:literal, $t:expr, $e:expr) => { g.check($n, $t as f64, $e) } }
    ck!("rng(0).random(5)", 0, rng(0).random(Some(&[5]), DType::F64));
    ck!("rng(12345678901234).random(5)", 0, rng(12345678901234).random(Some(&[5]), DType::F64));
    ck!("rng([1, 2**40, 3, 4, 5, 6]).random(5)", 0, Rng::from_ints(&[1, 1 << 40, 3, 4, 5, 6]).random(Some(&[5]), DType::F64));
    ck!("rng(3).random((3, 5), np.float32)", 0, rng(3).random(Some(&[3, 5]), DType::F32));
    ck!("rng(4).uniform(-2.5, 7.1, (4, 3))", 0, rng(4).uniform(-2.5, 7.1, Some(&[4, 3])));
    ck!("rng(4).uniform([0, 1, 2], [[3], [5]])", 0, rng(4).uniform(&ints(&[0, 1, 2]), &ints(&[3, 5]).reshape(&[2, 1]).unwrap(), None));
    ck!("h(rng(5).normal(size=400000))", 0, h(rng(5).standard_normal(Some(&[400000]))));
    ck!("h(rng(77).normal(size=1000000))", 0, h(rng(77).standard_normal(Some(&[1000000]))));
    ck!("rng(5).normal(2, 0.5, 7)", 0, rng(5).normal(2, 0.5, Some(&[7])));
    ck!("rng(5).normal(0, [1, 2, 3], (2, 3))", 0, rng(5).normal(0, &ints(&[1, 2, 3]), Some(&[2, 3])));
    ck!("rng(6).integers(10, size=20)", 0, rng(6).integers(10, None, Some(&[20]), DType::I64, false));
    ck!("rng(6).integers(-5, 5, 20, endpoint=True)", 0, rng(6).integers(-5, Some(5.into()), Some(&[20]), DType::I64, true));
    ck!("rng(6).integers(0, 2**32, 9)", 0, rng(6).integers(0, Some((1i64 << 32).into()), Some(&[9]), DType::I64, false));
    ck!("rng(6).integers(0, 3 * 2**61, 9)", 0, rng(6).integers(0, Some((3i64 << 61).into()), Some(&[9]), DType::I64, false));
    ck!("rng(6).integers(-2**63, 2**63 - 1, 9)", 0, rng(6).integers(i64::MIN, Some(i64::MAX.into()), Some(&[9]), DType::I64, false));
    ck!("rng(6).integers(0, 3 * 2**30, 300).sum()", 0, rng(6).integers(0, Some((3i64 << 30).into()), Some(&[300]), DType::I64, false).unwrap().sum(None, false));
    ck!("rng(6).integers(0, 256, 9, np.uint8)", 0, rng(6).integers(0, Some(256.into()), Some(&[9]), DType::U8, false));
    ck!("rng(6).integers(3, 200, 99, np.uint8)", 0, rng(6).integers(3, Some(200.into()), Some(&[99]), DType::U8, false));
    ck!("rng(6).integers(0, 2, 40, bool)", 0, rng(6).integers(0, Some(2.into()), Some(&[40]), DType::Bool, false));
    ck!("rng(6).integers(-9, 9, 9, np.int32)", 0, rng(6).integers(-9, Some(9.into()), Some(&[9]), DType::I32, false));
    ck!("rng(6).integers(0, [3, 1000, 2**40])", 0, rng(6).integers(0, Some((&ints(&[3, 1000, 1 << 40])).into()), None, DType::I64, false));
    let p = fl(&[0.1, 0.0, 0.4, 0.3, 0.2]);
    ck!("rng(8).choice(9, 12)", 0, rng(8).choice_index(9, Some(&[12]), true, None, true));
    ck!("rng(8).choice(5, (3, 4), p=[0.1, 0, 0.4, 0.3, 0.2])", 0, rng(8).choice_index(5, Some(&[3, 4]), true, Some(&p), true));
    ck!("rng(8).choice(5, 4, replace=False, p=[0.1, 0, 0.4, 0.3, 0.2])", 0, rng(8).choice_index(5, Some(&[4]), false, Some(&p), true));
    ck!("rng(8).choice(300, 80, replace=False)", 0, rng(8).choice_index(300, Some(&[80]), false, None, true));
    ck!("rng(8).choice(300, 80, replace=False, shuffle=False)", 0, rng(8).choice_index(300, Some(&[80]), false, None, false));
    ck!("rng(8).choice(20000, 500, replace=False)", 0, rng(8).choice_index(20000, Some(&[500]), false, None, true));
    ck!("rng(8).choice(20000, 100, replace=False)", 0, rng(8).choice_index(20000, Some(&[100]), false, None, true));
    ck!("h(rng(8).choice(20000, 20000, replace=False))", 0, h(rng(8).choice_index(20000, Some(&[20000]), false, None, true)));
    ck!("rng(8).choice([1.5, 2.5, 3.5])", 0, rng(8).choice(&fl(&[1.5, 2.5, 3.5]), None, true, None, 0, true));
    ck!("rng(8).choice(T, 3, axis=1)", 0, rng(8).choice(&d().t, Some(&[3]), true, None, 1, true));
    ck!("rng(9).permutation(100)", 0, Ok(rng(9).permutation_n(100)));
    ck!("rng(9).permutation(V)", 0, rng(9).permutation(&d().v, 0));
    ck!("shuffled(X, 9)", 0, after(&d().x, |a| rng(9).shuffle(a, 0)));
    ck!("shuffled(V, 9)", 0, after(&d().v, |a| rng(9).shuffle(a, 0)));
    ck!("shuffled(T, 9, 1)", 0, after(&d().t, |a| rng(9).shuffle(a, 1)));
    ck!("h(rng(9).permutation(300000))", 0, h(Ok(rng(9).permutation_n(300000))));
    let mut r = rng(10);
    r.integers(5, None, None, DType::I64, false).unwrap();
    ck!("[(r := rng(10)), r.integers(5), r.random(), r.integers(9)][2:]", 0, (|| concat(&[r.random(Some(&[1]), DType::F64)?, r.integers(9, None, Some(&[1]), DType::I64, false)?], Some(0)))());
    g.done();
}

struct D { v: Array, w: Array, f: Array, i: Array, j: Array, u: Array, t: Array, l: Array, m: Array, n: Array, x: Array }
fn d() -> D {
    let s = |s: &[usize]| s.to_vec();
    let v = rng(1).standard_normal(Some(&s(&[50, 3]))).unwrap();
    D {
        w: rng(2).standard_normal(Some(&[50, 3])).unwrap(),
        f: v.astype(DType::F32).unwrap(),
        v,
        i: rng(3).integers(-20, Some(20.into()), Some(&[6, 7]), DType::I64, false).unwrap(),
        j: rng(4).integers(1, Some(9.into()), Some(&[6, 7]), DType::I64, false).unwrap(),
        u: rng(5).integers(0, Some(256.into()), Some(&[4, 5]), DType::U8, false).unwrap(),
        t: rng(6).random(Some(&[4, 5, 6]), DType::F64).unwrap(),
        l: binary(Bin::Mul, &rng(7).standard_normal(Some(&[1201])).unwrap(), 10.0).unwrap(),
        m: rng(8).standard_normal(Some(&[5, 5])).unwrap(),
        n: fl(&[1.5, f64::NAN, -2.0, f64::INFINITY, -0.0, f64::NEG_INFINITY, 0.0, 7.0]),
        x: rng(9).random(Some(&[40]), DType::F64).unwrap().sort(None).unwrap(),
    }
}

#[test]
fn elementwise() {
    let mut g = gold();
    macro_rules! ck { ($n:literal, $t:expr, $e:expr) => { g.check($n, $t as f64, $e) } }
    let D { v, w, f, i, j, u, t: _, l, m: _, n, x: _ } = &d();
    let b = |op, a: &Array, b: &Array| binary(op, a, b);
    ck!("V * W[0] + 2", 0, binary(Bin::Add, &b(Bin::Mul, v, &w.get(&[Int(0)]).unwrap()).unwrap(), 2));
    ck!("V * W[:, :1]", 0, b(Bin::Mul, v, &w.get(&[Ix::ALL, sl(None, 1, None)]).unwrap()));
    ck!("V.T - 1", 0, binary(Bin::Sub, &v.t(), 1));
    ck!("F * 2.5", 0, binary(Bin::Mul, f, 2.5));
    ck!("F * V", 0, b(Bin::Mul, f, v));
    ck!("U + 1", 0, binary(Bin::Add, u, 1));
    ck!("U * 1.5", 0, binary(Bin::Mul, u, 1.5));
    ck!("U / 255", 0, binary(Bin::Div, u, 255));
    ck!("U + np.int32(3)", 0, b(Bin::Add, u, &Array::scalar(3i32)));
    ck!("I.astype(np.int32) * F[:6, :1]", 0, b(Bin::Mul, &i.astype(DType::I32).unwrap(), &f.get(&[sl(None, 6, None), sl(None, 1, None)]).unwrap()));
    ck!("I // J", 0, b(Bin::FloorDiv, i, j));
    ck!("I // -J", 0, b(Bin::FloorDiv, i, &unary(Un::Neg, j).unwrap()));
    ck!("I % J", 0, b(Bin::Mod, i, j));
    ck!("I % -J", 0, b(Bin::Mod, i, &unary(Un::Neg, j).unwrap()));
    ck!("J ** 3", 0, binary(Bin::Pow, j, 3));
    ck!("I / J", 0, b(Bin::Div, i, j));
    ck!("L % 1.0", 0, binary(Bin::Mod, l, 1.0));
    ck!("L % 0.7", 0, binary(Bin::Mod, l, 0.7));
    ck!("L % -0.7", 0, binary(Bin::Mod, l, -0.7));
    ck!("np.fmod(L, 0.3)", 0, binary(Bin::Fmod, l, 0.3));
    ck!("L // 0.7", 0, binary(Bin::FloorDiv, l, 0.7));
    ck!("L // -0.1", 0, binary(Bin::FloorDiv, l, -0.1));
    ck!("N % 2", 0, binary(Bin::Mod, n, 2));
    ck!("N // 2", 0, binary(Bin::FloorDiv, n, 2));
    ck!("5 % N", 0, binary(Bin::Mod, 5, n));
    ck!("F % 0.1", 0, binary(Bin::Mod, f, 0.1));
    ck!("L ** 2", 0, binary(Bin::Pow, l, 2));
    ck!("np.abs(L) ** 0.5", 0, binary(Bin::Pow, &unary(Un::Abs, l).unwrap(), 0.5));
    ck!("np.abs(L) ** 1.7", 4, binary(Bin::Pow, &unary(Un::Abs, l).unwrap(), 1.7));
    ck!("L ** -1", 0, binary(Bin::Pow, l, -1));
    ck!("L ** 3", 1, binary(Bin::Pow, l, 3));
    ck!("2 ** V", 1, binary(Bin::Pow, 2, v));
    ck!("np.maximum(N, 1)", 0, binary(Bin::Max, n, 1));
    ck!("np.minimum(1, N)", 0, binary(Bin::Min, 1, n));
    ck!("np.fmax(N, 1)", 0, binary(Bin::Fmax, n, 1));
    ck!("np.hypot(V, W)", 1, b(Bin::Hypot, v, w));
    ck!("np.hypot(V * 1e200, W * 1e200)", 1, b(Bin::Hypot, &binary(Bin::Mul, v, 1e200).unwrap(), &binary(Bin::Mul, w, 1e200).unwrap()));
    ck!("np.arctan2(V, W)", 1, b(Bin::Atan2, v, w));
    ck!("np.logaddexp(V, W)", 16, b(Bin::LogAddExp, v, w));
    ck!("V < W", 0, b(Bin::Lt, v, w));
    ck!("U > 300", 0, binary(Bin::Gt, u, 300));
    ck!("U == -1", 0, binary(Bin::Eq, u, -1));
    ck!("(I > 3) & (J < 5)", 0, b(Bin::And, &binary(Bin::Gt, i, 3).unwrap(), &binary(Bin::Lt, j, 5).unwrap()));
    ck!("(I > 3) + (J < 5)", 0, b(Bin::Add, &binary(Bin::Gt, i, 3).unwrap(), &binary(Bin::Lt, j, 5).unwrap()));
    ck!("(I > 3) * 2", 0, binary(Bin::Mul, &binary(Bin::Gt, i, 3).unwrap(), 2));
    ck!("(I > 3) * 0.5", 0, binary(Bin::Mul, &binary(Bin::Gt, i, 3).unwrap(), 0.5));
    ck!("I >> 1 ^ J << 2", 0, b(Bin::Xor, &binary(Bin::Shr, i, 1).unwrap(), &binary(Bin::Shl, j, 2).unwrap()));
    ck!("np.logical_and(I, V[:6, :1])", 0, b(Bin::LogicalAnd, i, &v.get(&[sl(None, 6, None), sl(None, 1, None)]).unwrap()));
    ck!("~(I > 3)", 0, unary(Un::Invert, &binary(Bin::Gt, i, 3).unwrap()));
    ck!("-I", 0, unary(Un::Neg, i));
    ck!("np.sign(N)", 0, unary(Un::Sign, n));
    ck!("np.isnan(N)", 0, unary(Un::IsNan, n));
    ck!("np.isfinite(N)", 0, unary(Un::IsFinite, n));
    ck!("np.sqrt(I * I)", 0, unary(Un::Sqrt, &b(Bin::Mul, i, i).unwrap()));
    let big = binary(Bin::Mul, l, 1000.0).unwrap();
    ck!("np.sin(L)", 1.01, unary(Un::Sin, l));
    ck!("np.cos(L)", 1.01, unary(Un::Cos, l));
    ck!("np.sin(L * 1000)", 1.01, unary(Un::Sin, &big));
    ck!("np.cos(L * 1000)", 1.01, unary(Un::Cos, &big));
    ck!("np.sin(L * 1e6)", 1.01, unary(Un::Sin, &binary(Bin::Mul, l, 1e6).unwrap()));
    ck!("np.sin(N)", 1.01, unary(Un::Sin, n));
    ck!("np.exp(L)", 1.01, unary(Un::Exp, l));
    ck!("np.exp(N * 200)", 1.01, unary(Un::Exp, &binary(Bin::Mul, n, 200).unwrap()));
    ck!("np.sin(F)", 1.01, unary(Un::Sin, f));
    ck!("np.exp(F)", 2.01, unary(Un::Exp, f));
    ck!("np.log(np.abs(L))", 1.01, unary(Un::Log, &unary(Un::Abs, l).unwrap()));
    ck!("np.tanh(V)", 2.01, unary(Un::Tanh, v));
    ck!("np.tan(V)", 1.01, unary(Un::Tan, v));
    ck!("np.arccos(np.clip(V, -1, 1))", 1.01, unary(Un::Acos, &clip(v, Some((-1).into()), Some(1.into())).unwrap()));
    ck!("np.radians(L)", 0, unary(Un::Radians, l));
    ck!("np.degrees(L)", 0, unary(Un::Degrees, l));
    ck!("np.floor(L)", 0, unary(Un::Floor, l));
    ck!("np.floor(I)", 0, unary(Un::Floor, i));
    ck!("np.round(L)", 0, round(l, 0));
    ck!("np.round(L, 2)", 0, round(l, 2));
    ck!("np.round(F, 3)", 0, round(f, 3));
    ck!("np.round(L, -1)", 0, round(l, -1));
    ck!("np.clip(U, 10, 100)", 0, clip(u, Some(10.into()), Some(100.into())));
    ck!("np.clip(I, 0, 2.5)", 0, clip(i, Some(0.into()), Some(2.5.into())));
    ck!("np.clip(V, W, None)", 0, clip(v, Some(w.into()), None));
    ck!("np.where(V > 0, V, W[0])", 0, where_(&binary(Bin::Gt, v, 0).unwrap(), v, &w.get(&[Int(0)]).unwrap()));
    ck!("np.where(I > 0, 1, 0.5)", 0, where_(&binary(Bin::Gt, i, 0).unwrap(), 1, 0.5));
    ck!("np.where(I > 0, F[0, 0], 0)", 0, where_(&binary(Bin::Gt, i, 0).unwrap(), &f.get(&[Int(0), Int(0)]).unwrap(), 0));
    ck!("np.modf(N)[0]", 0, modf(n).map(|m| m.0));
    ck!("np.modf(N)[1]", 0, modf(n).map(|m| m.1));
    ck!("np.isclose(N, N + 1e-9)", 0, isclose(n, &binary(Bin::Add, n, 1e-9).unwrap(), 1e-5, 1e-8));
    ck!("(L * 7).astype(np.uint8)", 0, binary(Bin::Mul, l, 7).unwrap().astype(DType::U8));
    ck!("(L * 7).astype(np.int32)", 0, binary(Bin::Mul, l, 7).unwrap().astype(DType::I32));
    ck!("N.astype(np.int64)", 0, n.astype(DType::I64));
    ck!("N.astype(bool)", 0, n.astype(DType::Bool));
    ck!("(I * 2**30).astype(np.int32)", 0, binary(Bin::Mul, i, 1 << 30).unwrap().astype(DType::I32));
    g.done();
}

#[test]
fn reductions_and_order() {
    let mut g = gold();
    macro_rules! ck { ($n:literal, $t:expr, $e:expr) => { g.check($n, $t as f64, $e) } }
    let D { v, f, i, u, t, l, n, x, .. } = &d();
    ck!("L.sum()", 0, l.sum(None, false));
    ck!("L[::3].sum()", 0, l.get(&[sl(None, None, 3)]).unwrap().sum(None, false));
    ck!("rng(1).random(700000).sum()", 0, rng(1).random(Some(&[700000]), DType::F64).unwrap().sum(None, false));
    ck!("rng(1).random((300, 1100), np.float32).sum(axis=1)", 0, rng(1).random(Some(&[300, 1100]), DType::F32).unwrap().sum(Some(&[1]), false));
    ck!("rng(1).random((300, 1100), np.float32).sum(axis=0)", 0, rng(1).random(Some(&[300, 1100]), DType::F32).unwrap().sum(Some(&[0]), false));
    ck!("rng(1).random((90, 1100)).T.mean(axis=0)", 0, rng(1).random(Some(&[90, 1100]), DType::F64).unwrap().t().mean(Some(&[0]), false));
    ck!("V.sum(axis=0)", 0, v.sum(Some(&[0]), false));
    ck!("V.sum(axis=1, keepdims=True)", 0, v.sum(Some(&[1]), true));
    ck!("V.T.sum(axis=0)", 0, v.t().sum(Some(&[0]), false));
    ck!("T.sum(axis=(0, 2))", 0, t.sum(Some(&[0, 2]), false));
    ck!("T.sum(axis=1)", 0, t.sum(Some(&[1]), false));
    ck!("T[:, ::2].sum(axis=(0, 1))", 0, t.get(&[Ix::ALL, sl(None, None, 2)]).unwrap().sum(Some(&[0, 1]), false));
    ck!("I.sum(axis=-1)", 0, i.sum(Some(&[-1]), false));
    ck!("(I > 0).sum()", 0, binary(Bin::Gt, i, 0).unwrap().sum(None, false));
    ck!("I.prod(axis=0)", 0, i.prod(Some(&[0]), false));
    ck!("V.mean(axis=0)", 0, v.mean(Some(&[0]), false));
    ck!("U.mean()", 0, u.mean(None, false));
    ck!("F.mean()", 0, f.mean(None, false));
    ck!("V.std(axis=0)", 0, v.std(Some(&[0]), 0, false));
    ck!("L.var(ddof=1)", 0, l.var(None, 1, false));
    ck!("N.max()", 0, n.max(None, false));
    ck!("V.min(axis=1)", 0, v.min(Some(&[1]), false));
    ck!("V.max(axis=0)", 0, v.max(Some(&[0]), false));
    ck!("U.max(axis=0, initial=99)", 0, u.max_initial(Some(&[0]), false, 99.into()));
    ck!("np.ptp(V, axis=0)", 0, v.ptp(Some(&[0]), false));
    ck!("np.maximum.reduce([V, V * 2, V - 1])", 0, stack(&[v.clone(), binary(Bin::Mul, v, 2).unwrap(), binary(Bin::Sub, v, 1).unwrap()], 0).unwrap().max(Some(&[0]), false));
    ck!("(V > 1).any(axis=1)", 0, binary(Bin::Gt, v, 1).unwrap().any(Some(&[1]), false));
    ck!("(V < 2).all(axis=0)", 0, binary(Bin::Lt, v, 2).unwrap().all(Some(&[0]), false));
    ck!("V.argmax(axis=0)", 0, v.argmax(Some(0), false));
    ck!("V.argmin()", 0, v.argmin(None, false));
    ck!("np.argmax(N)", 0, n.argmax(None, false));
    ck!("np.cumsum(V, axis=0)", 0, v.cumsum(Some(0)));
    ck!("np.cumsum(V)", 0, v.cumsum(None));
    ck!("np.cumsum(I > 0)", 0, binary(Bin::Gt, i, 0).unwrap().cumsum(None));
    ck!("np.cumprod(F, axis=1)", 0, f.cumprod(Some(1)));
    ck!("np.sort(V, axis=0)", 0, v.sort(Some(0)));
    ck!("np.sort(N)", 0, n.sort(Some(-1)));
    ck!("np.argsort(I, axis=1, kind=\"stable\")", 0, i.argsort(Some(1)));
    ck!("np.argsort(L)", 0, l.argsort(Some(-1)));
    ck!("np.median(V, axis=1)", 0, v.median(Some(1), false));
    ck!("np.median(T)", 0, t.median(None, false));
    ck!("np.percentile(L, 37)", 0, l.percentile(&Array::scalar(37i64), None, false));
    ck!("np.percentile(V, [2, 50, 98.5], axis=0)", 0, v.percentile(&fl(&[2.0, 50.0, 98.5]), Some(0), false));
    ck!("np.percentile(F, 37)", 4, f.percentile(&Array::scalar(37i64), None, false));
    ck!("np.percentile(F, [37, 80], axis=0)", 0, f.percentile(&ints(&[37, 80]), Some(0), false));
    ck!("np.median(F, axis=0, keepdims=True)", 1, f.median(Some(0), true));
    let q = unique(i, false).unwrap();
    ck!("np.unique(I)", 0, Ok(q.values.clone()));
    ck!("np.unique(I, return_inverse=True)[1]", 0, Ok(q.inverse.clone()));
    ck!("np.unique(I, return_index=True)[1]", 0, Ok(q.index.clone()));
    ck!("np.unique(I, return_counts=True)[1]", 0, Ok(q.counts.clone()));
    let r = unique(&round(v, 0).unwrap(), true).unwrap();
    ck!("np.unique(np.round(V) + 0.0, axis=0)", 0, binary(Bin::Add, &r.values, 0.0));
    ck!("np.unique(np.round(V), axis=0, return_inverse=True)[1]", 0, Ok(r.inverse));
    ck!("np.searchsorted(X, V)", 0, searchsorted(x, v, false));
    ck!("np.searchsorted([1, 2, 2, 3], [2, 2.5, 9], side=\"right\")", 0, searchsorted(&ints(&[1, 2, 2, 3]), &fl(&[2.0, 2.5, 9.0]), true));
    let y = v.ravel().get(&[sl(None, 40, None)]).unwrap();
    ck!("np.interp(V, X, V.ravel()[:40])", 0, interp(v, x, &y, None, None));
    ck!("np.interp(X, X, V.ravel()[:40])", 0, interp(x, x, &y, None, None));
    ck!("np.interp(V, X, V.ravel()[:40], left=-1, right=9)", 0, interp(v, x, &y, Some(-1.0), Some(9.0)));
    ck!("np.bincount(I.ravel() % 5, minlength=8)", 0, bincount(&binary(Bin::Mod, i, 5).unwrap().ravel(), None, 8));
    ck!("np.bincount(I.ravel() % 5, weights=L[:42])", 0, bincount(&binary(Bin::Mod, i, 5).unwrap().ravel(), Some(&l.get(&[sl(None, 42, None)]).unwrap()), 0));
    g.done();
}

#[test]
fn indexing_and_shapes() {
    let mut g = gold();
    macro_rules! ck { ($n:literal, $t:expr, $e:expr) => { g.check($n, $t as f64, $e) } }
    let D { v, i, j, t, l, u, x, w, .. } = &d();
    let a = |x: &[i64]| Ix::Arr(ints(x));
    let e = Ix::ALL;
    ck!("V[::-7, 1:]", 0, v.get(&[sl(None, None, -7), sl(1, None, None)]));
    ck!("V[-3:100, -1]", 0, v.get(&[sl(-3, 100, None), Int(-1)]));
    ck!("T[..., 0]", 0, t.get(&[Ellipsis, Int(0)]));
    ck!("T[1, None, ..., 2:0:-1]", 0, t.get(&[Int(1), New, Ellipsis, sl(2, 0, -1)]));
    ck!("V[[3, 1, -1, 1]]", 0, v.get(&[a(&[3, 1, -1, 1])]));
    ck!("V[I % 50]", 0, v.get(&[Ix::Arr(binary(Bin::Mod, i, 50).unwrap())]));
    ck!("V[:, [2, 0]]", 0, v.get(&[e.clone(), a(&[2, 0])]));
    ck!("V[[1, 2, 3], [0, 1, 2]]", 0, v.get(&[a(&[1, 2, 3]), a(&[0, 1, 2])]));
    ck!("T[0, :, [1, 3]]", 0, t.get(&[Int(0), e.clone(), a(&[1, 3])]));
    ck!("T[:, 0, [1, 3]]", 0, t.get(&[e.clone(), Int(0), a(&[1, 3])]));
    ck!("T[:, [[0, 1], [2, 3]], 1:4]", 0, t.get(&[e.clone(), Ix::Arr(ints(&[0, 1, 2, 3]).reshape(&[2, 2]).unwrap()), sl(1, 4, None)]));
    ck!("V[V[:, 0] > 0.5]", 0, v.get(&[Ix::Arr(binary(Bin::Gt, &v.get(&[Ix::ALL, Int(0)]).unwrap(), 0.5).unwrap())]));
    ck!("V[V > 1]", 0, v.get(&[Ix::Arr(binary(Bin::Gt, v, 1).unwrap())]));
    ck!("T[:, T[0, :, 0] > 0.5]", 0, t.get(&[e.clone(), Ix::Arr(binary(Bin::Gt, &t.get(&[Int(0), Ix::ALL, Int(0)]).unwrap(), 0.5).unwrap())]));
    let set = |k: &[Ix], val: &Array| after(v, |c| c.set(k, val));
    ck!("after(V, lambda a: a.__setitem__((slice(None), 0), 5))", 0, after(v, |c| c.set(&[Ix::ALL, Int(0)], 5)));
    ck!("after(V, lambda a: a.__setitem__(slice(1, None), a[:-1]))", 0, after(v, |c| c.set(&[sl(1, None, None)], &c.get(&[sl(None, -1, None)])?)));
    ck!("after(V, lambda a: a.__setitem__([4, 2, 4], W[:3]))", 0, set(&[a(&[4, 2, 4])], &w.get(&[sl(None, 3, None)]).unwrap()));
    ck!("after(V, lambda a: a.__setitem__((slice(None), [2, 0]), W[:, :2]))", 0, set(&[e.clone(), a(&[2, 0])], &w.get(&[Ix::ALL, sl(None, 2, None)]).unwrap()));
    ck!("after(V, lambda a: a.__setitem__(a > 0, 0))", 0, after(v, |c| c.set(&[Ix::Arr(binary(Bin::Gt, c, 0)?)], 0)));
    ck!("after(V, lambda a: a.__setitem__(a[:, 1] > 0, [1, 2, 3]))", 0, after(v, |c| c.set(&[Ix::Arr(binary(Bin::Gt, &c.get(&[Ix::ALL, Int(1)])?, 0)?)], &ints(&[1, 2, 3]))));
    ck!("after(V, lambda a: a.__setitem__([1, 0], a[[0, 1]]))", 0, after(v, |c| c.set(&[a(&[1, 0])], &c.get(&[a(&[0, 1])])?)));
    ck!("after(I, lambda a: a.__setitem__((slice(None), 2), L[:6]))", 0, after(i, |c| c.set(&[Ix::ALL, Int(2)], &l.get(&[sl(None, 6, None)])?)));
    ck!("after(V, lambda a: np.add.at(a, [1, 1, 3], W[:3]))", 0, after(v, |c| c.add_at(&[a(&[1, 1, 3])], &w.get(&[sl(None, 3, None)])?)));
    ck!("np.take_along_axis(V, np.argsort(V, axis=1), axis=1)", 0, take_along_axis(v, &v.argsort(Some(1)).unwrap(), Some(1)));
    ck!("np.take_along_axis(V, V.argmin(axis=0)[None], axis=0)", 0, take_along_axis(v, &v.argmin(Some(0), true).unwrap(), Some(0)));
    ck!("after(V, lambda a: np.put_along_axis(a, a.argmax(axis=1)[:, None], 7, axis=1))", 0, after(v, |c| put_along_axis(c, &c.argmax(Some(1), true)?, 7, 1)));
    ck!("np.stack(np.nonzero(I > 5))", 0, stack(&nonzero(&binary(Bin::Gt, i, 5).unwrap()).unwrap(), 0));
    ck!("np.flatnonzero(I > 5)", 0, flatnonzero(&binary(Bin::Gt, i, 5).unwrap()));
    ck!("np.stack(np.unravel_index([5, 17, 100], (4, 5, 6)))", 0, stack(&unravel_index(&ints(&[5, 17, 100]), &[4, 5, 6]).unwrap(), 0));

    ck!("np.arange(7)", 0, arange(0.into(), 7.into(), 1.into()));
    ck!("np.arange(10, 1, -3)", 0, arange(10.into(), 1.into(), (-3).into()));
    ck!("np.arange(0.3, 9.1, 0.1)", 0, arange(0.3.into(), 9.1.into(), 0.1.into()));
    ck!("np.linspace(-1.1, 7.3, 77)", 0, linspace(-1.1, 7.3, 77, true));
    ck!("np.linspace(0, 1, 30, endpoint=False)", 0, linspace(0, 1, 30, false));
    ck!("np.linspace(2, 5, 1)", 0, linspace(2, 5, 1, true));
    ck!("np.linspace(3, 3, 4)", 0, linspace(3, 3, 4, true));
    ck!("np.linspace(V[0], V[1], 9)", 0, linspace(&v.get(&[Int(0)]).unwrap(), &v.get(&[Int(1)]).unwrap(), 9, true));
    ck!("np.eye(4)", 0, eye(4, 4, 0, DType::F64));
    ck!("np.eye(3, 5, -1)", 0, eye(3, 5, -1, DType::F64));
    ck!("np.full((2, 3), 7)", 0, full(&[2, 3], 7, None));
    ck!("np.concatenate([V, I[:, :3]])", 0, concat(&[v.clone(), i.get(&[Ix::ALL, sl(None, 3, None)]).unwrap()], Some(0)));
    ck!("np.concatenate([V, W], axis=1)", 0, concat(&[v.clone(), w.clone()], Some(1)));
    ck!("np.stack([V, W], axis=-1)", 0, stack(&[v.clone(), w.clone()], -1));
    ck!("np.stack([V, W], 1)", 0, stack(&[v.clone(), w.clone()], 1));
    ck!("np.c_[V[:, 0], W]", 0, c_(&[v.get(&[Ix::ALL, Int(0)]).unwrap(), w.clone()]));
    ck!("np.r_[X, 0, X[:2]]", 0, r_(&[x.clone(), Array::scalar(0i64), x.get(&[sl(None, 2, None)]).unwrap()]));
    ck!("np.append(I, 3)", 0, append(i, &Array::scalar(3i64), None));
    ck!("np.tile(I[0], 3)", 0, tile(&i.get(&[Int(0)]).unwrap(), &[3]));
    ck!("np.tile(I, (2, 1, 2))", 0, tile(i, &[2, 1, 2]));
    ck!("np.repeat(V, 2, axis=0)", 0, repeat(v, &[2], Some(0)));
    ck!("np.repeat(V[:3], [1, 0, 3], axis=1)", 0, repeat(&v.get(&[sl(None, 3, None)]).unwrap(), &[1, 0, 3], Some(1)));
    ck!("np.repeat(I, 2)", 0, repeat(i, &[2], None));
    ck!("np.roll(I, 2, axis=1)", 0, roll(i, 2, Some(1)));
    ck!("np.roll(I, -9)", 0, roll(i, -9, None));
    ck!("np.flip(I, 0)", 0, flip(i, Some(0)));
    let w2 = [(2, 1), (3, 4)];
    ck!("np.pad(U, ((2, 1), (3, 4)))", 0, pad(u, &w2, Pad::Constant(0.into())));
    ck!("np.pad(U, ((2, 1), (3, 4)), mode=\"edge\")", 0, pad(u, &w2, Pad::Edge));
    ck!("np.pad(U, ((2, 1), (3, 4)), mode=\"wrap\")", 0, pad(u, &w2, Pad::Wrap));
    ck!("np.pad(U, ((2, 1), (3, 4)), mode=\"reflect\")", 0, pad(u, &w2, Pad::Reflect));
    ck!("np.pad(U, ((2, 1), (3, 4)), mode=\"symmetric\")", 0, pad(u, &w2, Pad::Symmetric));
    let (p, q) = (ints(&[0, 1, 2]), fl(&[5.0, 6.0]));
    ck!("np.meshgrid([0, 1, 2], [5., 6.])[1]", 0, meshgrid(&[p.clone(), q.clone()], false).map(|m| m[1].clone()));
    ck!("np.meshgrid([0, 1, 2], [5., 6.], indexing=\"ij\")[0]", 0, meshgrid(&[p.clone(), q], true).map(|m| m[0].clone()));
    ck!("np.mgrid[0:3, 0:2]", 0, mgrid(&[p, ints(&[0, 1])]));
    ck!("T.transpose(1, 2, 0)", 0, t.transpose(Some(&[1, 2, 0])));
    ck!("T.transpose(1, 0, 2).reshape(10, -1)", 0, t.transpose(Some(&[1, 0, 2])).unwrap().reshape(&[10, -1]));
    ck!("T[:, ::2].reshape(2, 2, 3, 3, 2)", 0, t.get(&[Ix::ALL, sl(None, None, 2)]).unwrap().reshape(&[2, 2, 3, 3, 2]));

    ck!("np.diff(V, axis=0)", 0, diff(v, 1, 0, None, None));
    ck!("np.diff(L, n=2)", 0, diff(l, 2, -1, None, None));
    ck!("np.diff(X, append=1)", 0, diff(x, 1, -1, None, Some(1.into())));
    ck!("np.diff(I > 0, axis=1)", 0, diff(&binary(Bin::Gt, i, 0).unwrap(), 1, 1, None, None));
    ck!("np.gradient(L)", 0, gradient(l, &[], None).map(|g| g[0].clone()));
    ck!("np.gradient(V, axis=0)", 0, gradient(v, &[], Some(&[0])).map(|g| g[0].clone()));
    ck!("np.gradient(T, 0.5)[1]", 0, gradient(t, &[0.5.into()], None).map(|g| g[1].clone()));
    ck!("np.gradient(V[:40], X, axis=0)", 0, gradient(&v.get(&[sl(None, 40, None)]).unwrap(), &[x.into()], Some(&[0])).map(|g| g[0].clone()));
    ck!("np.gradient(J[:, :2], axis=1)", 0, gradient(&j.get(&[Ix::ALL, sl(None, 2, None)]).unwrap(), &[], Some(&[1])).map(|g| g[0].clone()));
    ck!("np.cross(V, W)", 0, cross(v, w));
    ck!("np.cross(V, [0, 0, 1])", 0, cross(v, &ints(&[0, 0, 1])));
    ck!("np.cross(I[:3, :3], [1, 2, 3])", 0, cross(&i.get(&[sl(None, 3, None), sl(None, 3, None)]).unwrap(), &ints(&[1, 2, 3])));
    ck!("np.unwrap(F * 9, axis=0)", 256, unwrap(&binary(Bin::Mul, &d().f, 9).unwrap(), 0, std::f64::consts::TAU));
    ck!("np.unwrap(L)", 0, unwrap(l, -1, std::f64::consts::TAU));
    g.done();
}

#[test]
fn linear_algebra() {
    let mut g = gold();
    macro_rules! ck { ($n:literal, $t:expr, $e:expr) => { g.check($n, $t as f64, $e) } }
    let D { v, w, f, i, j, t, m, l, x, .. } = &d();
    let r = m.get(&[sl(None, 3, None), sl(None, 3, None)]).unwrap();
    let sym = binary(Bin::Add, m, &m.t()).unwrap();
    ck!("np.linalg.norm(V, axis=1)", 0, norm(v, Ord::Two, Some(&[1]), false));
    ck!("np.linalg.norm(V, axis=-1, keepdims=True)", 0, norm(v, Ord::Two, Some(&[-1]), true));
    ck!("np.linalg.norm(V.T, axis=0)", 0, norm(&v.t(), Ord::Two, Some(&[0]), false));
    ck!("np.linalg.norm(T, axis=1)", 0, norm(t, Ord::Two, Some(&[1]), false));
    ck!("np.linalg.norm(F, axis=1)", 0, norm(f, Ord::Two, Some(&[1]), false));
    ck!("np.linalg.norm(L)", 4, norm(l, Ord::Two, None, false));
    ck!("np.linalg.norm(I)", 4, norm(i, Ord::Two, None, false));
    ck!("np.linalg.norm(V, np.inf, axis=1)", 0, norm(v, Ord::Inf, Some(&[1]), false));
    ck!("np.linalg.norm(V, 1, axis=0)", 0, norm(v, Ord::One, Some(&[0]), false));
    ck!("np.linalg.norm(V, 3, axis=1)", 4, norm(v, Ord::P(3.0), Some(&[1]), false));
    ck!("V @ M[:3, :3] + 9", 8, binary(Bin::Add, &matmul(v, &r).unwrap(), 9));
    ck!("V.T @ W + 99", 8, binary(Bin::Add, &matmul(&v.t(), w).unwrap(), 99));
    ck!("V @ W[0] + 9", 8, binary(Bin::Add, &matmul(v, &w.get(&[Int(0)]).unwrap()).unwrap(), 9));
    ck!("V[0] @ W[0]", 8, matmul(&v.get(&[Int(0)]).unwrap(), &w.get(&[Int(0)]).unwrap()));
    ck!("I @ J.T", 0, matmul(i, &j.t()));
    ck!("T @ T[0].T", 8, matmul(t, &t.get(&[Int(0)]).unwrap().t()));
    ck!("np.dot(T, T.transpose(0, 2, 1))", 8, dot(t, &t.transpose(Some(&[0, 2, 1])).unwrap()));
    ck!("np.outer(X, X[:3])", 0, outer(x, &x.get(&[sl(None, 3, None)]).unwrap()));
    ck!("np.kron(I[:2], J[:, :2])", 0, kron(&i.get(&[sl(None, 2, None)]).unwrap(), &j.get(&[Ix::ALL, sl(None, 2, None)]).unwrap()));
    ck!("np.einsum(\"ij,ij->i\", V, V)", 8, einsum("ij,ij->i", &[v, v]));
    ck!("np.einsum(\"ij,jk\", I, J.T)", 0, einsum("ij,jk", &[i, &j.t()]));
    ck!("np.einsum(\"ii\", M @ M.T)", 16, einsum("ii", &[&matmul(m, &m.t()).unwrap()]));
    ck!("np.einsum(\"abc,b,dc->da\", T, X[:5], T[1])", 16, einsum("abc,b,dc->da", &[t, &x.get(&[sl(None, 5, None)]).unwrap(), &t.get(&[Int(1)]).unwrap()]));
    ck!("np.linalg.det(M)", 64, det(m));
    ck!("np.linalg.det(np.stack([M, M.T, M @ M]))", 256, det(&stack(&[m.clone(), m.t(), matmul(m, m).unwrap()], 0).unwrap()));
    ck!("np.linalg.inv(M)", 512, inv(m));
    ck!("np.linalg.solve(M, M[:, 0] + 1)", 512, solve(m, &binary(Bin::Add, &m.get(&[Ix::ALL, Int(0)]).unwrap(), 1).unwrap()));
    ck!("np.linalg.svd(V)[1]", 32, svd(v).map(|s| s.1));
    ck!("np.linalg.svd(M[:3])[1]", 32, svd(&m.get(&[sl(None, 3, None)]).unwrap()).map(|s| s.1));
    ck!("np.linalg.eigh(M + M.T)[0]", 64, eigh(&sym).map(|s| s.0));
    ck!("np.polyfit(X, X**3 + np.sin(X), 4)", 1e6, polyfit(x, &binary(Bin::Add, &binary(Bin::Pow, x, 3).unwrap(), &unary(Un::Sin, x).unwrap()).unwrap(), 4));
    ck!("np.polyval([1.5, -2, 0.25], X)", 4, polyval(&fl(&[1.5, -2.0, 0.25]), x));
    g.done();
    let (u, s, vt) = svd(v).unwrap();
    assert!(allclose(&matmul(&binary(Bin::Mul, &u, &s).unwrap(), &vt).unwrap(), v, 1e-12, 1e-12).unwrap());
    let (e, q) = eigh(&sym).unwrap();
    assert!(allclose(&matmul(&sym, &q).unwrap(), &binary(Bin::Mul, &q, &e).unwrap(), 1e-11, 1e-11).unwrap());
}

#[test]
fn text() {
    let mut g = gold();
    macro_rules! ck { ($n:literal, $e:expr) => { g.text($n, $e) } }
    let D { v, f, i, u, t, n, l, .. } = &d();
    ck!("repr(V[:4])", format!("{:?}", v.get(&[sl(None, 4, None)]).unwrap()));
    ck!("str(V[:4])", format!("{}", v.get(&[sl(None, 4, None)]).unwrap()));
    ck!("repr(F[:2])", format!("{:?}", f.get(&[sl(None, 2, None)]).unwrap()));
    ck!("repr(I)", format!("{i:?}"));
    ck!("repr(U)", format!("{u:?}"));
    ck!("str(I > 0)", format!("{}", binary(Bin::Gt, i, 0).unwrap()));
    ck!("repr(N)", format!("{n:?}"));
    ck!("str(np.array([1., 2.5, 100.]))", format!("{}", fl(&[1.0, 2.5, 100.0])));
    ck!("str(np.array([1e-9, 2.5, 100.]))", format!("{}", fl(&[1e-9, 2.5, 100.0])));
    ck!("str(T[:2, :2])", format!("{}", t.get(&[sl(None, 2, None), sl(None, 2, None)]).unwrap()));
    ck!("repr(L)", format!("{l:?}"));
    ck!("repr(L[:30])", format!("{:?}", l.get(&[sl(None, 30, None)]).unwrap()));
    ck!("str(np.arange(60000).reshape(200, 300))", format!("{}", arange(0.into(), 60000.into(), 1.into()).unwrap().reshape(&[200, 300]).unwrap()));
    ck!("repr(np.zeros((0, 3)))", format!("{:?}", Array::zeros(&[0, 3], DType::F64).unwrap()));
    ck!("repr(np.zeros(0))", format!("{:?}", Array::zeros(&[0], DType::F64).unwrap()));
    ck!("repr(np.float64(0.1))", format!("{:?}", Array::scalar(0.1)));
    ck!("str(np.float32(0.1))", format!("{}", Array::scalar(0.1f32)));
    ck!("str(np.float64(1e-7))", format!("{}", Array::scalar(1e-7)));
    g.done();
}
