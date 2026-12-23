//! Modules implemented here: math, random, json, os, sys, time. The rest is script text in py/.
use crate::{fmt, libm, value::*};
use std::{cell::RefCell, path::{Component, Path, PathBuf}, rc::Rc, time::Instant};

/// importable script text, compiled on first use
pub(crate) const SOURCES: &[(&str, &str)] = &[("itertools", include_str!("py/itertools.py")), ("functools", include_str!("py/functools.py")), ("collections", include_str!("py/collections.py")), ("dataclasses", include_str!("py/dataclasses.py")),
    ("contextlib", include_str!("py/contextlib.py")), ("pathlib", include_str!("py/pathlib.py")), ("copy", include_str!("py/copy.py")), ("heapq", include_str!("py/heapq.py")), ("operator", include_str!("py/operator.py")), ("typing", include_str!("py/typing.py")), ("collections.abc", include_str!("py/typing.py"))];
pub(crate) fn source(n: &str) -> Option<&'static str> { SOURCES.iter().find(|s| s.0 == n).map(|s| s.1) }

/// math functions raise where C returns nan or inf from finite input
/// a result of `f(x, y)` by CPython's rules; `pole`: an infinite result is a point the function does not have, not an overflow
pub(crate) fn checked(r: f64, x: f64, y: f64, pole: bool) -> Res<Value> {
    if r.is_nan() && !x.is_nan() && !y.is_nan() || r.is_infinite() && x.is_finite() && y.is_finite() && pole { raise!("ValueError", "math domain error"); }
    if r.is_infinite() && x.is_finite() && y.is_finite() { raise!("OverflowError", "math range error"); }
    Ok(Value::Float(r))
}
fn whole(f: f64) -> Res<Value> { if f.is_nan() { raise!("ValueError", "cannot convert float NaN to integer"); } if f.abs() < 9.2e18 { Ok(Value::Int(f as i64)) } else { raise!("OverflowError", "{f:e} does not fit 64 bits") } }
fn gcd(a: i64, b: i64) -> i64 { let (mut a, mut b) = (a.unsigned_abs(), b.unsigned_abs()); while b != 0 { (a, b) = (b, a % b); } a as i64 }
fn math() -> Module {
    let m = Module::new("math");
    for (n, v) in [("pi", std::f64::consts::PI), ("e", std::f64::consts::E), ("tau", std::f64::consts::TAU), ("inf", f64::INFINITY), ("nan", f64::NAN)] { m.set(n, v); }
    let f1: [(&str, fn(f64) -> f64); 24] = [("sin", libm::sin), ("cos", libm::cos), ("tan", libm::tan), ("asin", libm::asin), ("acos", libm::acos), ("atan", libm::atan), ("sinh", libm::sinh), ("cosh", libm::cosh), ("tanh", libm::tanh), ("asinh", libm::asinh), ("acosh", libm::acosh), ("atanh", libm::atanh),
        ("exp", libm::exp), ("exp2", libm::exp2), ("expm1", libm::expm1), ("log2", libm::log2), ("log10", libm::log10), ("log1p", libm::log1p), ("sqrt", f64::sqrt), ("cbrt", libm::cbrt), ("fabs", f64::abs), ("radians", |x| x * (std::f64::consts::PI / 180.0)), ("degrees", |x| x * (180.0 / std::f64::consts::PI)), ("ulp", |x| { let x = x.abs(); x.next_up() - x })];
    for (n, f) in f1 { m.raw(n, NativeFn::F1(f)); }
    let f2: [(&str, fn(f64, f64) -> f64); 5] = [("atan2", libm::atan2), ("fmod", |a, b| a % b), ("copysign", f64::copysign), ("pow", libm::pow), ("nextafter", |a, b| if a == b { b } else if a < b { a.next_up() } else { a.next_down() })];
    for (n, f) in f2 { m.raw(n, NativeFn::F2(f)); }
    let round: [(&str, fn(&mut Vm, &[Value]) -> Res<Value>); 3] = [("floor", |_, a| if let Value::Int(_) = a[0] { Ok(a[0].clone()) } else { whole(a[0].num("floor() argument")?.floor()) }), ("ceil", |_, a| if let Value::Int(_) = a[0] { Ok(a[0].clone()) } else { whole(a[0].num("ceil() argument")?.ceil()) }), ("trunc", |_, a| if let Value::Int(_) = a[0] { Ok(a[0].clone()) } else { whole(a[0].num("trunc() argument")?.trunc()) })];
    for (n, f) in round { m.pos(n, 1, 1, f); }
    m.pos("log", 1, 2, |_, a| { let f = |v: &Value| -> Res<f64> { let x = v.num("log() argument")?; if x <= 0.0 { raise!("ValueError", "math domain error: log() of {x}"); } Ok(libm::log(x)) }; Ok(Value::Float(if a.len() == 2 { let d = f(&a[1])?; if d == 0.0 { raise!("ZeroDivisionError", "log() base must not be 1"); } f(&a[0])? / d } else { f(&a[0])? })) });
    m.pos("hypot", 0, 255, |_, a| { let v: Vec<f64> = a.iter().map(|x| x.num("hypot() argument")).collect::<Res<_>>()?; Ok(Value::Float(norm(&v))) });
    m.pos("dist", 2, 2, |vm, a| { let (p, q) = (vm.collect(&a[0])?, vm.collect(&a[1])?); if p.len() != q.len() { raise!("ValueError", "both points must have the same number of dimensions"); } let v = p.iter().zip(&q).map(|(x, y)| Ok(x.num("coordinate")? - y.num("coordinate")?)).collect::<Res<Vec<f64>>>()?; Ok(Value::Float(norm(&v))) });
    m.pos("isnan", 1, 1, |_, a| Ok(Value::Bool(a[0].num("isnan() argument")?.is_nan())));
    m.pos("isinf", 1, 1, |_, a| Ok(Value::Bool(a[0].num("isinf() argument")?.is_infinite())));
    m.pos("isfinite", 1, 1, |_, a| Ok(Value::Bool(a[0].num("isfinite() argument")?.is_finite())));
    m.func("isclose", |_, a| { let [a, b, rel, abs] = a.bind("isclose(a, b, *, rel_tol=1e-9, abs_tol=0.0)")?; let (a, b) = (a.num("a")?, b.num("b")?); Ok(Value::Bool(a == b || a.is_finite() && b.is_finite() && (a - b).abs() <= (rel.num("rel_tol")? * a.abs().max(b.abs())).max(abs.num("abs_tol")?))) });
    m.pos("gcd", 0, 255, |_, a| a.iter().try_fold(0, |g, x| Ok(gcd(g, x.int("gcd() argument")?))).map(Value::Int));
    m.pos("lcm", 0, 255, |_, a| a.iter().try_fold(1i64, |l, x| { let x = x.int("lcm() argument")?; if x == 0 { return Ok(0); } match (l / gcd(l, x).max(1)).checked_mul(x).and_then(i64::checked_abs) { Some(v) => Ok(v), None => raise!("OverflowError", "lcm() does not fit 64 bits") } }).map(Value::Int));
    m.pos("factorial", 1, 1, |_, a| { let n = a[0].int("factorial() argument")?; if !(0..=20).contains(&n) { raise!(if n < 0 { "ValueError" } else { "OverflowError" }, "factorial({n}) is negative or does not fit 64 bits; add up math.log(i) instead"); } Ok(Value::Int((1..=n).product())) });
    m.pos("perm", 1, 2, |_, a| {
        let n = a[0].int("n")?;
        let k = match a.get(1) { Some(k) if !k.is_none() => k.int("k")?, _ => n };
        if n < 0 || k < 0 { raise!("ValueError", "perm() needs non-negative integers"); }
        if k > n { return Ok(Value::Int(0)); }
        (n - k + 1..=n).try_fold(1i64, |r, x| r.checked_mul(x)).map(Value::Int).ok_or_else(|| Exc::new("OverflowError", "perm() does not fit 64 bits"))
    });
    m.pos("comb", 2, 2, |_, a| { let (n, k) = (a[0].int("n")?, a[1].int("k")?); if n < 0 || k < 0 { raise!("ValueError", "comb() needs non-negative integers"); } let mut r = 1i128; for i in 0..k.min((n - k).max(-1)) { r = r * (n - i) as i128 / (i + 1) as i128; if r > i64::MAX as i128 { raise!("OverflowError", "comb() does not fit 64 bits"); } } Ok(Value::Int(if k > n { 0 } else { r as i64 })) });
    m.pos("isqrt", 1, 1, |_, a| { let n = a[0].int("isqrt() argument")?; if n < 0 { raise!("ValueError", "isqrt() argument must be nonnegative"); } Ok(Value::Int((n as u64).isqrt() as i64)) });
    m.pos("ldexp", 2, 2, |_, a| {
        // two steps keep the scale itself inside the range; the first one is exact
        let (x, e) = (a[0].num("ldexp() argument")?, a[1].int("ldexp() exponent")?.clamp(-2200, 2200) as i32);
        let (m, up) = frexp(x);
        let e = e + up as i32;
        let r = if e < -1021 { m * 2f64.powi((e + 1074).max(-60)) * 2f64.powi(-1022) * 2f64.powi(-52) } else { m * 2f64.powi(e - 1) * 2.0 };
        if r.is_infinite() && x.is_finite() || e > 1025 && x != 0.0 { raise!("OverflowError", "math range error"); }
        Ok(Value::Float(r))
    });
    m.pos("frexp", 1, 1, |_, a| { let (m, e) = frexp(a[0].num("frexp() argument")?); Ok(Value::pair(Value::Float(m), Value::Int(e))) });
    m.pos("remainder", 2, 2, |_, a| {
        let (x, y) = (a[0].num("remainder() argument")?, a[1].num("remainder() argument")?);
        if x.is_nan() || y.is_nan() { return Ok(Value::Float(f64::NAN)); }
        if x.is_infinite() || y == 0.0 { raise!("ValueError", "math domain error: remainder({x}, {y})"); }
        if y.is_infinite() { return Ok(Value::Float(x)); }
        let (p, q) = (x.abs(), y.abs());
        let m = p % q;
        let r = if m < q - m { m } else if m > q - m { m - q } else { m - 2.0 * ((0.5 * (p - m)) % q) };
        Ok(Value::Float(if x < 0.0 { -r } else { r }))
    });
    m.pos("modf", 1, 1, |_, a| { let x = a[0].num("modf() argument")?; Ok(Value::pair(Value::Float(if x.is_infinite() { 0f64.copysign(x) } else { x.fract().copysign(x) }), Value::Float(x.trunc()))) });
    m.pos("fsum", 1, 1, |vm, a| {
        // Shewchuk's exact partial sums
        let mut p: Vec<f64> = vec![];
        for x in vm.collect(&a[0])? { let mut x = x.num("fsum() element")?; let mut k = 0; for j in 0..p.len() { let mut y = p[j]; if x.abs() < y.abs() { std::mem::swap(&mut x, &mut y); } let hi = x + y; let lo = y - (hi - x); if lo != 0.0 { p[k] = lo; k += 1; } x = hi; } p.truncate(k); p.push(x); }
        let Some(mut hi) = p.pop() else { return Ok(Value::Float(0.0)) };
        while let Some(y) = p.pop() { let x = hi; hi = x + y; let lo = y - (hi - x); if lo != 0.0 { if let Some(q) = p.last() { if (lo < 0.0) == (*q < 0.0) { let y = lo * 2.0; if y == hi + y - hi { hi += y; } } } break; } }
        Ok(Value::Float(hi))
    });
    m.func("prod", |vm, a| { let [x, mut p] = a.bind("prod(iterable, *, start=1)")?; for v in vm.collect(&x)? { p = vm.binop(Op::Mul, &p, &v)?; } Ok(p) });
    m
}
/// scaled, so that large and tiny components neither overflow nor vanish
/// x as m * 2^e with m in 0.5..1
fn frexp(x: f64) -> (f64, i64) {
    if x == 0.0 || !x.is_finite() { return (x, 0); }
    let (x, low) = if x.abs() < f64::MIN_POSITIVE { (x * 2f64.powi(64), 64) } else { (x, 0) };
    let b = x.to_bits();
    (f64::from_bits(b & !(0x7ff << 52) | 1022 << 52), (b >> 52 & 0x7ff) as i64 - 1022 - low)
}
/// Euclidean length as CPython computes it: scaled squares summed with their rounding errors, then one correction step
fn norm(v: &[f64]) -> f64 {
    if v.iter().any(|x| x.is_infinite()) { return f64::INFINITY; }
    if v.iter().any(|x| x.is_nan()) { return f64::NAN; }
    let m = v.iter().fold(0f64, |m, x| m.max(x.abs()));
    if m == 0.0 || v.len() == 1 { return m; }
    if m < f64::MIN_POSITIVE { return f64::MIN_POSITIVE * norm(&v.iter().map(|x| x / f64::MIN_POSITIVE).collect::<Vec<_>>()); }
    // in two steps: 2^-1024 alone would be subnormal
    let e = frexp(m).1 as i32;
    let (s1, s2) = (2f64.powi(-e / 2), 2f64.powi(-e - (-e / 2)));
    let (mut sum, mut lo1, mut lo2) = (1.0, 0.0, 0.0);
    let mut add = |x: f64, y: f64| { let hi = x * y; let s = sum + hi; lo1 += x.mul_add(y, -hi); lo2 += hi - (s - sum); sum = s; sum - 1.0 + (lo1 + lo2) };
    let mut rest = 0.0;
    for x in v { let x = x * s1 * s2; rest = add(x, x); }
    let h = f64::sqrt(rest);
    let x = add(-h, h);
    (h + x / (2.0 * h)) / s1 / s2
}
/// hash() of a number, as CPython defines it: the value modulo 2^61 - 1
pub(crate) fn hash_number(v: &Value) -> i64 {
    const P: u64 = (1 << 61) - 1;
    let (h, neg) = match v {
        Value::Float(f) if !f.is_finite() => return if f.is_nan() { 0 } else if *f > 0.0 { 314159 } else { -314159 },
        Value::Float(f) => {
            let (m, e) = frexp(f.abs());
            let h = ((m * 2f64.powi(53)) as u64) % P;
            let r = (e - 53).rem_euclid(61) as u32;
            (if r == 0 { h } else { (h << r | h >> (61 - r)) & P }, *f < 0.0)
        }
        _ => { let i = v.as_i64().unwrap_or(0); (i.unsigned_abs() % P, i < 0) }
    };
    match if neg { -(h as i64) } else { h as i64 } { -1 => -2, h => h }
}

// ---- random: MT19937 as CPython seeds and reads it ----
#[derive(Clone)]
struct Twister { mt: [u32; 624], i: usize, gauss: Option<f64> }
impl Twister {
    fn new(key: &[u32]) -> Twister {
        let mut t = Twister { mt: [0; 624], i: 624, gauss: None };
        let m = &mut t.mt;
        m[0] = 19650218;
        for i in 1..624 { m[i] = 1812433253u32.wrapping_mul(m[i - 1] ^ m[i - 1] >> 30).wrapping_add(i as u32); }
        let (mut i, mut j) = (1, 0);
        for _ in 0..key.len().max(624) { m[i] = (m[i] ^ (m[i - 1] ^ m[i - 1] >> 30).wrapping_mul(1664525)).wrapping_add(key[j]).wrapping_add(j as u32); i += 1; j += 1; if i == 624 { m[0] = m[623]; i = 1; } if j == key.len() { j = 0; } }
        for _ in 0..623 { m[i] = (m[i] ^ (m[i - 1] ^ m[i - 1] >> 30).wrapping_mul(1566083941)).wrapping_sub(i as u32); i += 1; if i == 624 { m[0] = m[623]; i = 1; } }
        m[0] = 0x80000000;
        t
    }
    fn seed(v: &Value) -> Res<Twister> {
        Ok(match v {
            // no clock: an unseeded generator is seed 0, so a script gives the same asset every time
            Value::None => Twister::new(&[0]),
            Value::Int(_) | Value::Bool(_) => { let i = v.as_i64().unwrap().unsigned_abs(); let w = [i as u32, (i >> 32) as u32]; Twister::new(&w[..1 + (w[1] != 0) as usize]) }
            Value::Float(_) => { let h = hash_number(v) as u64; let w = [h as u32, (h >> 32) as u32]; Twister::new(&w[..1 + (w[1] != 0) as usize]) }
            Value::Str(_) | Value::Bytes(_) => {
                let mut b = match v { Value::Str(s) => s.as_bytes().to_vec(), Value::Bytes(b) => b.to_vec(), _ => vec![] };
                b.extend(sha512(&b));
                b.reverse(); // the bytes are one big-endian number, the key its little-endian words
                while b.last() == Some(&0) { b.pop(); }
                Twister::new(&b.chunks(4).map(|c| c.iter().rev().fold(0, |w, x| w << 8 | *x as u32)).collect::<Vec<_>>())
            }
            _ => raise!("TypeError", "seed must be None, int, float, str or bytes, not {}", v.type_name()),
        })
    }
    fn next(&mut self) -> u32 {
        if self.i == 624 {
            for k in 0..624 { let y = self.mt[k] & 0x80000000 | self.mt[(k + 1) % 624] & 0x7fffffff; self.mt[k] = self.mt[(k + 397) % 624] ^ y >> 1 ^ if y & 1 == 1 { 0x9908b0df } else { 0 }; }
            self.i = 0;
        }
        let mut y = self.mt[self.i];
        self.i += 1;
        y ^= y >> 11; y ^= y << 7 & 0x9d2c5680; y ^= y << 15 & 0xefc60000;
        y ^ y >> 18
    }
    fn float(&mut self) -> f64 { let (a, b) = (self.next() >> 5, self.next() >> 6); (a as f64 * 67108864.0 + b as f64) / 9007199254740992.0 }
    fn bits(&mut self, k: u32) -> u64 { if k <= 32 { (self.next() >> (32 - k)) as u64 } else { let lo = self.next() as u64; lo | ((self.next() >> (64 - k)) as u64) << 32 } }
    fn below(&mut self, n: u64) -> u64 { let k = 64 - n.leading_zeros(); loop { let r = self.bits(k); if r < n { return r; } } }
}
fn sha512(d: &[u8]) -> [u8; 64] {
    // round constants: the fraction bits of the cube roots of the first 80 primes, found in integers; the start state likewise from square roots
    let primes: Vec<u128> = (2u128..).filter(|n| (2..*n).take_while(|d| d * d <= *n).all(|d| n % d != 0)).take(80).collect();
    let root = |p: u128, cube: bool| -> u64 {
        // the largest r with (r / 2^64)^k <= p, by bisection on exact products
        let (mut lo, mut hi) = (0u128, 1 << 69);
        while hi - lo > 1 { let m = (lo + hi) / 2; if fits(m, p, cube) { lo = m } else { hi = m } }
        lo as u64
    };
    let k: Vec<u64> = primes.iter().map(|p| root(*p, true)).collect();
    let mut h: Vec<u64> = primes[..8].iter().map(|p| root(*p, false)).collect();
    let mut m = d.to_vec();
    m.push(0x80);
    while m.len() % 128 != 112 { m.push(0); }
    m.extend((d.len() as u128 * 8).to_be_bytes());
    for c in m.chunks(128) {
        let mut w: Vec<u64> = c.chunks(8).map(|b| u64::from_be_bytes(b.try_into().unwrap())).collect();
        for i in 16..80 { let (a, b) = (w[i - 15], w[i - 2]); w.push(w[i - 16].wrapping_add(a.rotate_right(1) ^ a.rotate_right(8) ^ a >> 7).wrapping_add(w[i - 7]).wrapping_add(b.rotate_right(19) ^ b.rotate_right(61) ^ b >> 6)); }
        let mut s = h.clone();
        for i in 0..80 {
            let t1 = s[7].wrapping_add(s[4].rotate_right(14) ^ s[4].rotate_right(18) ^ s[4].rotate_right(41)).wrapping_add(s[4] & s[5] ^ !s[4] & s[6]).wrapping_add(k[i]).wrapping_add(w[i]);
            let t2 = (s[0].rotate_right(28) ^ s[0].rotate_right(34) ^ s[0].rotate_right(39)).wrapping_add(s[0] & s[1] ^ s[0] & s[2] ^ s[1] & s[2]);
            s.rotate_right(1);
            s[4] = s[4].wrapping_add(t1);
            s[0] = t1.wrapping_add(t2);
        }
        for i in 0..8 { h[i] = h[i].wrapping_add(s[i]); }
    }
    let mut o = [0; 64];
    for (o, h) in o.chunks_mut(8).zip(h) { o.copy_from_slice(&h.to_be_bytes()); }
    o
}
/// m^2 <= p * 2^128, or m^3 <= p * 2^192, on 32-bit limbs
fn fits(m: u128, p: u128, cube: bool) -> bool {
    let limbs = |v: u128| (0..4).map(|i| (v >> (32 * i)) as u32 as u64).collect::<Vec<_>>();
    let mul = |a: &[u64], b: &[u64]| { let mut r = vec![0u64; a.len() + b.len()]; for i in 0..a.len() { let mut c = 0; for j in 0..b.len() { let t = r[i + j] + a[i] * b[j] + c; r[i + j] = t & 0xffffffff; c = t >> 32; } r[i + b.len()] += c; } r };
    let a = limbs(m);
    let mut l = mul(&a, &a);
    if cube { l = mul(&l, &a); }
    let mut r = vec![0u64; if cube { 6 } else { 4 }];
    r.extend(limbs(p));
    let n = l.len().max(r.len());
    l.resize(n, 0);
    r.resize(n, 0);
    l.iter().rev().cmp(r.iter().rev()) != std::cmp::Ordering::Greater
}
struct Random(RefCell<Twister>);
const RANDOM: &[&str] = &["random", "uniform", "randint", "randrange", "choice", "choices", "shuffle", "sample", "gauss", "normalvariate", "triangular", "getrandbits", "seed", "expovariate", "lognormvariate", "gammavariate", "betavariate", "paretovariate", "weibullvariate", "vonmisesvariate", "randbytes", "getstate", "setstate"];
impl Host for Random {
    fn type_name(&self) -> &str { "Random" }
    fn repr(&self) -> String { "<random.Random object>".into() }
    fn dir(&self) -> Vec<&str> { RANDOM.to_vec() }
    fn truth(&self) -> Res<bool> { Ok(true) }
    fn getattr(&self, me: &Value, _: &mut Vm, name: &str) -> Res<Value> {
        if !RANDOM.contains(&name) { return Err(self.no_attr(name)); }
        let (me, n) = (me.clone(), name.to_string());
        Ok(Value::native(name, move |vm, a| me.as_host::<Random>().unwrap().method(&me, vm, &n, a)))
    }
    fn method(&self, me: &Value, vm: &mut Vm, name: &str, a: Args) -> Res<Value> {
        let r = || self.0.borrow_mut();
        let span = |lo: i64, hi: i64| -> Res<i64> { if lo >= hi { raise!("ValueError", "empty range in {name}({lo}, {hi})"); } Ok(lo.wrapping_add(r().below(hi.wrapping_sub(lo) as u64) as i64)) };
        let f = |x: f64| Ok(Value::Float(x));
        match name {
            "random" => { let [] = a.bind("random()")?; f(r().float()) }
            "uniform" => { let [a, b] = a.bind("uniform(a, b)")?; let (a, b) = (a.num("a")?, b.num("b")?); f(a + (b - a) * r().float()) }
            "randint" => { let [a, b] = a.bind("randint(a, b)")?; let (a, b) = (a.int("a")?, b.int("b")?); if b == i64::MAX { raise!("OverflowError", "randint() upper bound is too large"); } Ok(Value::Int(span(a, b + 1)?)) }
            "randrange" => {
                let [a, b, st] = a.bind("randrange(start, stop=None, step=1)")?;
                let (lo, hi) = if b.is_none() { (0, a.int("start")?) } else { (a.int("start")?, b.int("stop")?) };
                let st = st.int("step")?;
                if st == 1 { return Ok(Value::Int(span(lo, hi)?)); }
                if st == 0 { raise!("ValueError", "zero step for randrange()"); }
                Ok(Value::Int(lo + span(0, fmt::range_len(lo, hi, st) as i64)? * st))
            }
            "choice" => { let [s] = a.bind("choice(seq)")?; let n = vm.len(&s)?; if n == 0 { raise!("IndexError", "cannot choose from an empty sequence"); } let i = r().below(n as u64); vm.index(&s, &Value::Int(i as i64)) }
            "choices" => {
                let [s, w, cum, k] = a.bind("choices(population, weights=None, *, cum_weights=None, k=1)")?;
                let (p, k) = (vm.collect(&s)?, k.int("k")?.max(0));
                vm.tick(k as u64)?;
                if p.is_empty() { raise!("IndexError", "cannot choose from an empty population"); }
                let n = p.len() as f64;
                if w.is_none() && cum.is_none() { return Ok(Value::list((0..k).map(|_| p[(r().float() * n).floor() as usize].clone()).collect())); }
                let mut t = 0.0;
                let c: Vec<f64> = vm.collect(if cum.is_none() { &w } else { &cum })?.iter().map(|x| { let x = x.num("weight")?; t = if cum.is_none() { t + x } else { x }; Ok(t) }).collect::<Res<_>>()?;
                if c.len() != p.len() { raise!("ValueError", "The number of weights does not match the population"); }
                if !(t > 0.0) { raise!("ValueError", "Total of weights must be greater than zero"); }
                Ok(Value::list((0..k).map(|_| { let x = r().float() * t; p[c.partition_point(|v| *v <= x).min(p.len() - 1)].clone() }).collect()))
            }
            "shuffle" => { let [s] = a.bind("shuffle(x)")?; let n = vm.len(&s)?; for i in (1..n).rev() { let j = r().below(i as u64 + 1) as i64; let i = i as i64; let (x, y) = (vm.index(&s, &Value::Int(i))?, vm.index(&s, &Value::Int(j))?); vm.set_index(&s, &Value::Int(i), y)?; vm.set_index(&s, &Value::Int(j), x)?; } Ok(Value::None) }
            "sample" => {
                let [s, k] = a.bind("sample(population, k)")?;
                if let Value::Set(_) | Value::Dict(_) = s { raise!("TypeError", "Population must be a sequence. For dicts or sets, use sorted(d)."); }
                let (mut p, k) = (vm.collect(&s)?, k.int("k")?);
                let n = p.len();
                if k < 0 || k as usize > n { raise!("ValueError", "Sample larger than population or is negative: {k} of {n}"); }
                let k = k as usize;
                let size = if k > 5 { 21 + 4usize.pow((libm::log((k * 3) as f64) / libm::log(4.0)).ceil() as u32) } else { 21 };
                let mut o = Vec::with_capacity(k);
                if n <= size { for i in 0..k { let j = r().below((n - i) as u64) as usize; o.push(p[j].clone()); p[j] = p[n - i - 1].clone(); } }
                else { let mut seen = std::collections::HashSet::new(); for _ in 0..k { let mut j = r().below(n as u64); while !seen.insert(j) { j = r().below(n as u64); } o.push(p[j as usize].clone()); } }
                Ok(Value::list(o))
            }
            "gauss" => {
                let [mu, sigma] = a.bind("gauss(mu=0.0, sigma=1.0)")?;
                let mut t = r();
                let z = match t.gauss.take() { Some(z) => z, None => { let x = t.float() * std::f64::consts::TAU; let g = (-2.0 * libm::log(1.0 - t.float())).sqrt(); t.gauss = Some(libm::sin(x) * g); libm::cos(x) * g } };
                f(mu.num("mu")? + z * sigma.num("sigma")?)
            }
            "normalvariate" => {
                let [mu, sigma] = a.bind("normalvariate(mu=0.0, sigma=1.0)")?;
                let magic = 4.0 * libm::exp(-0.5) / 2f64.sqrt();
                let z = loop { let u1 = r().float(); let u2 = 1.0 - r().float(); let z = magic * (u1 - 0.5) / u2; if z * z / 4.0 <= -libm::log(u2) { break z; } };
                f(mu.num("mu")? + z * sigma.num("sigma")?)
            }
            "triangular" => {
                let [lo, hi, mode] = a.bind("triangular(low=0.0, high=1.0, mode=None)")?;
                let (mut lo, mut hi, mut u) = (lo.num("low")?, hi.num("high")?, r().float());
                if hi == lo { return f(lo); }
                let mut c = if mode.is_none() { 0.5 } else { (mode.num("mode")? - lo) / (hi - lo) };
                if u > c { u = 1.0 - u; c = 1.0 - c; std::mem::swap(&mut lo, &mut hi); }
                f(lo + (hi - lo) * (u * c).sqrt())
            }
            "expovariate" => { let [l] = a.bind("expovariate(lambd=1.0)")?; f(-libm::log(1.0 - r().float()) / l.num("lambd")?) }
            "getrandbits" => { let [k] = a.bind("getrandbits(k)")?; let k = k.int("k")?; if !(0..=63).contains(&k) { raise!("ValueError", "getrandbits() takes 0 to 63 bits here: ints are 64-bit"); } Ok(Value::Int(if k == 0 { 0 } else { r().bits(k as u32) as i64 })) }
            "seed" => { let [s] = a.bind("seed(a=None)")?; let t = Twister::seed(&s)?; *r() = t; Ok(Value::None) }
            "lognormvariate" => { let [mu, sigma] = a.bind("lognormvariate(mu=0.0, sigma=1.0)")?; let z = self.method(me, vm, "normalvariate", vec![mu, sigma].into())?; f(libm::exp(z.num("z")?)) }
            "paretovariate" => { let [k] = a.bind("paretovariate(alpha)")?; f(libm::pow(1.0 - r().float(), -1.0 / k.num("alpha")?)) }
            "weibullvariate" => { let [x, k] = a.bind("weibullvariate(alpha, beta)")?; let u = 1.0 - r().float(); f(x.num("alpha")? * libm::pow(-libm::log(u), 1.0 / k.num("beta")?)) }
            "betavariate" => {
                let [x, y] = a.bind("betavariate(alpha, beta)")?;
                let p = self.method(me, vm, "gammavariate", vec![x, Value::Float(1.0)].into())?.num("p")?;
                if p == 0.0 { return f(0.0); }
                let q = self.method(me, vm, "gammavariate", vec![y, Value::Float(1.0)].into())?.num("q")?;
                f(p / (p + q))
            }
            "gammavariate" => {
                let [k, beta] = a.bind("gammavariate(alpha, beta)")?;
                let (k, beta) = (k.num("alpha")?, beta.num("beta")?);
                if !(k > 0.0 && beta > 0.0 && k.is_finite()) { raise!("ValueError", "gammavariate: alpha and beta must be > 0.0"); }
                let e = std::f64::consts::E;
                if k == 1.0 { return f(-libm::log(1.0 - r().float()) * beta); }
                loop {
                    vm.tick(1)?;
                    if k > 1.0 {
                        // Cheng 1977
                        let (ainv, ccc) = ((2.0 * k - 1.0).sqrt(), k + (2.0 * k - 1.0).sqrt());
                        let u1 = r().float();
                        if !(1e-7 < u1 && u1 < 0.9999999) { continue; }
                        let u2 = 1.0 - r().float();
                        let v = libm::log(u1 / (1.0 - u1)) / ainv;
                        let x = k * libm::exp(v);
                        let (z, t) = (u1 * u1 * u2, (k - libm::log(4.0)) + ccc * v - x);
                        if t + (1.0 + libm::log(4.5)) - 4.5 * z >= 0.0 || t >= libm::log(z) { return f(x * beta); }
                    } else {
                        // algorithm GS of Kennedy and Gentle
                        let b = (e + k) / e;
                        let p = b * r().float();
                        let x = if p <= 1.0 { libm::pow(p, 1.0 / k) } else { -libm::log((b - p) / k) };
                        let u = r().float();
                        if if p > 1.0 { u <= libm::pow(x, k - 1.0) } else { u <= libm::exp(-x) } { return f(x * beta); }
                    }
                }
            }
            "vonmisesvariate" => {
                let [mu, kappa] = a.bind("vonmisesvariate(mu, kappa)")?;
                let (mu, kappa, tau, pi) = (mu.num("mu")?, kappa.num("kappa")?, std::f64::consts::TAU, std::f64::consts::PI);
                if kappa <= 1e-6 { return f(tau * r().float()); }
                let s = 0.5 / kappa;
                let q = s + (1.0 + s * s).sqrt();
                let z = loop {
                    vm.tick(1)?;
                    let z = libm::cos(pi * r().float());
                    let d = z / (q + z);
                    let u = r().float();
                    if u < 1.0 - d * d || u <= (1.0 - d) * libm::exp(d) { break z; }
                };
                let p = 1.0 / q;
                let t = libm::acos((p + z) / (1.0 + p * z));
                let m = crate::ops::float_floor_div;
                f(if r().float() > 0.5 { m(mu + t, tau).1 } else { m(mu - t, tau).1 })
            }
            "getstate" => { let t = r().clone(); Ok(Value::host(Random(RefCell::new(t)))) }
            "setstate" => { let [s] = a.bind("setstate(state)")?; let Some(o) = s.as_host::<Random>() else { raise!("TypeError", "setstate() takes what getstate() returned, not {}", s.type_name()) }; let t = o.0.borrow().clone(); *r() = t; Ok(Value::None) }
            "randbytes" => { let [n] = a.bind("randbytes(n)")?; let n = n.int("n")?; if !(0..=1 << 27).contains(&n) { raise!("ValueError", "randbytes() takes 0 to 2**27 bytes"); }
                // the generator fills an integer from its low word up and drops the surplus bits of the last word
                let mut v = Vec::with_capacity(n as usize + 4);
                let mut left = n;
                while left > 0 { let w = r().bits(32) as u32; let k = left.min(4); v.extend_from_slice(&(w >> (32 - 8 * k)).to_le_bytes()[..k as usize]); left -= k; }
                Ok(Value::Bytes(Rc::new(v))) }
            _ => Err(self.no_attr(name)),
        }
    }
}
fn random() -> Module {
    let m = Module::new("random");
    m.set("Random", Class::native("Random", |_, a| { let [s] = a.bind("Random(x=None)")?; Ok(Value::host(Random(RefCell::new(Twister::seed(&s)?)))) }));
    let shared = Value::host(Random(RefCell::new(Twister::new(&[0]))));
    for n in RANDOM { let g = shared.clone(); m.func(n, move |vm, a| g.as_host::<Random>().unwrap().method(&g, vm, n, a)); }
    m
}

// ---- json ----
struct Reader<'a> { s: &'a str, i: usize, deep: u32 }
impl Reader<'_> {
    fn err<T>(&self, m: &str) -> Res<T> { let i = self.i.min(self.s.len()); let b = &self.s.as_bytes()[..i]; raise!("JSONDecodeError", "{m}: line {} column {} (char {i})", b.iter().filter(|c| **c == b'\n').count() + 1, i - b.iter().rposition(|c| *c == b'\n').map_or(0, |p| p + 1) + 1) }
    fn peek(&mut self) -> u8 { let b = self.s.as_bytes(); while self.i < b.len() && matches!(b[self.i], b' ' | b'\n' | b'\r' | b'\t') { self.i += 1; } *b.get(self.i).unwrap_or(&0) }
    fn value(&mut self) -> Res<Value> {
        let c = self.peek();
        match c {
            b'{' | b'[' => {
                self.deep += 1;
                if self.deep > 200 { return self.err("nested too deeply"); }
                self.i += 1;
                let (end, mut l, mut d) = (if c == b'{' { b'}' } else { b']' }, vec![], Dict::default());
                if self.peek() == end { self.i += 1; } else {
                    loop {
                        if c == b'{' { if self.peek() != b'"' { return self.err("Expecting property name enclosed in double quotes"); } let k = self.string()?; if self.peek() != b':' { return self.err("Expecting ':' delimiter"); } self.i += 1; let v = self.value()?; d.set_str(&k, v); } else { let v = self.value()?; l.push(v); }
                        let n = self.peek();
                        if n != b',' && n != end { return self.err("Expecting ',' delimiter"); }
                        self.i += 1;
                        if n == end { break; }
                    }
                }
                self.deep -= 1;
                Ok(if c == b'{' { Value::dict(d) } else { Value::list(l) })
            }
            b'"' => Ok(Value::from(self.string()?)),
            _ => {
                let st = self.i;
                let n = self.s[st..].find(|c: char| !c.is_ascii_alphanumeric() && !"+-.".contains(c)).unwrap_or(self.s.len() - st);
                let w = &self.s[st..st + n];
                let v = match w { "null" => Value::None, "true" => Value::Bool(true), "false" => Value::Bool(false), "NaN" => Value::Float(f64::NAN), "Infinity" => Value::Float(f64::INFINITY), "-Infinity" => Value::Float(f64::NEG_INFINITY),
                    _ if !w.starts_with(|c: char| c == '-' || c.is_ascii_digit()) => return self.err("Expecting value"),
                    _ if { let d = w.strip_prefix('-').unwrap_or(w).as_bytes(); d.len() > 1 && d[0] == b'0' && d[1].is_ascii_digit() || w.ends_with('.') || w.contains(".e") || w.contains(".E") || w.contains("inf") } => return self.err("Invalid number"),
                    _ => match w.parse::<i64>() { Ok(i) => Value::Int(i), _ => match w.parse() { Ok(f) => Value::Float(f), _ => return self.err("Expecting value") } } };
                self.i += n;
                Ok(v)
            }
        }
    }
    fn string(&mut self) -> Res<String> {
        self.i += 1;
        let mut o = String::new();
        loop {
            let Some(n) = self.s[self.i..].find(['"', '\\']) else { return self.err("Unterminated string") };
            let part = &self.s[self.i..self.i + n];
            if part.bytes().any(|c| c < 32) { return self.err("Invalid control character"); }
            o.push_str(part);
            self.i += n + 1;
            if self.s.as_bytes()[self.i - 1] == b'"' { return Ok(o); }
            let e = *self.s.as_bytes().get(self.i).unwrap_or(&0);
            self.i += 1;
            let hex = |me: &mut Self| { let h = me.s.get(me.i..me.i + 4).and_then(|h| u32::from_str_radix(h, 16).ok()); me.i += 4; h };
            o.push(match e {
                b'"' | b'\\' | b'/' => e as char, b'n' => '\n', b't' => '\t', b'r' => '\r', b'b' => '\x08', b'f' => '\x0c',
                b'u' => { let Some(mut u) = hex(self) else { return self.err("Invalid \\uXXXX escape") }; if (0xd800..0xdc00).contains(&u) && self.s.get(self.i..self.i + 2) == Some("\\u") { self.i += 2; let Some(l) = hex(self) else { return self.err("Invalid \\uXXXX escape") }; u = 0x10000 + ((u - 0xd800) << 10) + (l.wrapping_sub(0xdc00) & 0x3ff); } char::from_u32(u).unwrap_or('\u{fffd}') }
                _ => return self.err("Invalid \\escape"),
            });
        }
    }
}
struct Writer { indent: Option<String>, item: String, key: String, sort: bool, ascii: bool, default: Value }
impl Writer {
    fn text(&self, s: &str, o: &mut String) {
        o.push('"');
        for c in s.chars() { match c { '"' => o.push_str("\\\""), '\\' => o.push_str("\\\\"), '\n' => o.push_str("\\n"), '\r' => o.push_str("\\r"), '\t' => o.push_str("\\t"), '\x08' => o.push_str("\\b"), '\x0c' => o.push_str("\\f"),
            c if (c as u32) < 32 || self.ascii && c as u32 > 126 => { let mut b = [0; 2]; for u in c.encode_utf16(&mut b) { o.push_str(&format!("\\u{u:04x}")); } } c => o.push(c) } }
        o.push('"');
    }
    fn put(&self, vm: &mut Vm, v: &Value, o: &mut String, deep: usize) -> Res<()> {
        if deep > 200 { raise!("ValueError", "Circular reference or nesting over 200 levels"); }
        let line = |o: &mut String, d: usize| if let Some(i) = &self.indent { o.push('\n'); for _ in 0..d { o.push_str(i); } };
        match v {
            Value::None => o.push_str("null"), Value::Bool(b) => o.push_str(if *b { "true" } else { "false" }), Value::Int(i) => o.push_str(&i.to_string()),
            Value::Float(f) => o.push_str(&if f.is_nan() { "NaN".into() } else if f.is_infinite() { if *f > 0.0 { "Infinity".into() } else { "-Infinity".into() } } else { fmt::float_repr(*f) }),
            Value::Str(s) => self.text(s, o),
            Value::List(_) | Value::Tuple(_) => { let l = vm.collect(v)?; vm.tick(l.len() as u64)?; o.push('['); for (i, x) in l.iter().enumerate() { if i > 0 { o.push_str(&self.item); } line(o, deep + 1); self.put(vm, x, o, deep + 1)?; } if !l.is_empty() { line(o, deep); } o.push(']'); }
            Value::Dict(_) => {
                let mut p = vec![];
                for (k, v) in vm.pairs(v)? { let k = match &k { Value::Str(s) => s.to_string(), Value::None => "null".into(), Value::Bool(b) => b.to_string(), Value::Int(_) | Value::Float(_) => vm.str(&k)?, _ => raise!("TypeError", "json keys must be str, int, float, bool or None, not {}", k.type_name()) }; p.push((k, v)); }
                if self.sort { p.sort_by(|a, b| a.0.cmp(&b.0)); }
                o.push('{');
                for (i, (k, x)) in p.iter().enumerate() { if i > 0 { o.push_str(&self.item); } line(o, deep + 1); self.text(k, o); o.push_str(&self.key); self.put(vm, x, o, deep + 1)?; }
                if !p.is_empty() { line(o, deep); }
                o.push('}');
            }
            Value::Object(x) if !matches!(x.data, Value::Unbound) => self.put(vm, &x.data.clone(), o, deep)?,
            // np.float64 is a float to CPython
            Value::Host(h) if &*v.type_name() == "float" && h.scalar().is_some() => { let x = h.scalar().unwrap(); self.put(vm, &x, o, deep)? }
            _ if !self.default.is_none() => { let x = vm.call(&self.default, vec![v.clone()])?; self.put(vm, &x, o, deep + 1)?; }
            _ => raise!("TypeError", "Object of type {} is not JSON serializable{}", v.type_name(), match v { Value::Host(h) => match h.scalar() { Some(_) => "; use float(x) or int(x)", None => "; use x.tolist()" }, Value::Set(_) => "; use sorted(x)", _ => "" }),
        }
        Ok(())
    }
}
fn dumps(vm: &mut Vm, a: Args, sig: &'static str) -> Res<(Value, Value)> {
    let [x, fp, indent, sort, seps, ascii, default] = a.bind(sig)?;
    let indent = match &indent { Value::None => None, Value::Str(s) => Some(s.to_string()), v => Some(" ".repeat(v.int("indent")?.clamp(0, 64) as usize)) };
    let (item, key) = if seps.is_none() { (if indent.is_some() { "," } else { ", " }.into(), ": ".into()) } else { let mut p = [Value::None, Value::None]; vm.unpack(&seps, &mut p)?; (p[0].text("separator")?.to_string(), p[1].text("separator")?.to_string()) };
    let w = Writer { indent, item, key, sort: vm.truth(&sort)?, ascii: vm.truth(&ascii)?, default };
    let mut o = String::new();
    w.put(vm, &x, &mut o, 0)?;
    Ok((Value::from(o), fp))
}
fn json() -> Module {
    let m = Module::new("json");
    let loads = |s: &Value| -> Res<Value> { let t = match s { Value::Bytes(b) => String::from_utf8_lossy(b).into_owned(), s => s.text("json text")?.to_string() }; let mut r = Reader { s: &t, i: 0, deep: 0 }; let v = r.value()?; r.peek(); if r.i < t.len() { return r.err("Extra data"); } Ok(v) };
    m.func("loads", move |_, a| { let [s] = a.bind("loads(s)")?; loads(&s) });
    m.func("load", move |vm, a| { let [f] = a.bind("load(fp)")?; let s = vm.method(&f, "read", vec![])?; loads(&s) });
    m.func("dumps", |vm, mut a| { if a.pos.len() == 1 { a.pos.push(Value::None); } Ok(dumps(vm, a, "dumps(obj, fp=None, *, indent=None, sort_keys=False, separators=None, ensure_ascii=True, default=None)")?.0) });
    m.func("dump", |vm, a| { let (s, f) = dumps(vm, a, "dump(obj, fp, *, indent=None, sort_keys=False, separators=None, ensure_ascii=True, default=None)")?; vm.method(&f, "write", vec![s])?; Ok(Value::None) });
    m
}

// ---- files ----
/// paths in scripts use forward slashes on every system
pub(crate) fn slash(p: &Path) -> String { p.to_string_lossy().replace('\\', "/") }
fn clean(p: &str) -> String {
    let p = p.replace('\\', "/");
    let root = if p.starts_with('/') { "/" } else { "" };
    let mut o: Vec<&str> = vec![];
    for c in p.split('/') { match c { "" | "." => {} ".." if o.last().is_some_and(|l| *l != ".." && !l.ends_with(':')) => { o.pop(); } ".." if !root.is_empty() || o.last().is_some_and(|l| l.ends_with(':')) => {} c => o.push(c) } }
    let mut s = format!("{root}{}", o.join("/"));
    if s.ends_with(':') { s.push('/'); }
    if s.is_empty() { ".".into() } else { s }
}
fn absolute(p: &str) -> String { let q = Path::new(p); clean(&if q.is_absolute() { p.to_string() } else { slash(&std::env::current_dir().unwrap_or_default().join(q)) }) }
fn io_err(e: std::io::Error, p: &str) -> Exc {
    use std::io::ErrorKind::*;
    let (k, m) = match e.kind() { NotFound => ("FileNotFoundError", "No such file or directory".into()), AlreadyExists => ("FileExistsError", "File exists".into()), PermissionDenied => ("PermissionError", "Permission denied".into()), IsADirectory => ("IsADirectoryError", "Is a directory".into()), _ => ("OSError", e.to_string()) };
    Exc::new(k, format!("{m}: '{p}'"))
}
impl Vm {
    /// The real path for writing `p`, or a PermissionError when it is outside `Limits::write_roots`. Links and `..` cannot escape.
    pub fn may_write(&self, p: &str) -> Res<PathBuf> {
        let real = real(p)?;
        for r in &self.limits.write_roots {
            if self::real(&slash(r)).is_ok_and(|r| real.starts_with(r)) { std::fs::create_dir_all(r).map_err(|e| io_err(e, &slash(r)))?; return Ok(real); }
        }
        let roots: Vec<String> = self.limits.write_roots.iter().map(|r| slash(r)).collect();
        raise!("PermissionError", "writing '{p}' is not allowed; scripts may write below: {}", if roots.is_empty() { "nothing (no output folder was given)".into() } else { roots.join(", ") })
    }
}
/// `p` with its links followed; it need not exist.
fn real(p: &str) -> Res<PathBuf> {
    let mut have = PathBuf::from(absolute(p));
    let mut rest = vec![];
    Ok(loop {
        if let Ok(r) = have.canonicalize() { break rest.iter().rev().fold(r, |r: PathBuf, x: &std::ffi::OsString| r.join(x)); }
        // a link to nowhere would be followed on creation
        if have.symlink_metadata().is_ok() { raise!("PermissionError", "'{p}' is a broken link"); }
        match have.components().next_back() { Some(Component::Normal(n)) => rest.push(n.to_owned()), _ => raise!("PermissionError", "cannot write '{p}'") }
        have.pop();
    })
}
/// A file: read whole when opened, written whole when closed.
struct File { name: String, to: Option<PathBuf>, binary: bool, append: bool, s: RefCell<FileState> }
struct FileState { data: Vec<u8>, at: usize, open: bool }
impl File {
    fn close(&self) -> Res<()> {
        let mut s = self.s.borrow_mut();
        if !std::mem::replace(&mut s.open, false) { return Ok(()); }
        let Some(p) = &self.to else { return Ok(()) };
        let r = if self.append { use std::io::Write; std::fs::OpenOptions::new().append(true).create(true).open(p).and_then(|mut f| f.write_all(&s.data)) } else { std::fs::write(p, &s.data) };
        s.data = vec![];
        r.map_err(|e| io_err(e, &self.name))
    }
    fn wrap(&self, b: Vec<u8>) -> Res<Value> { if self.binary { return Ok(Value::Bytes(Rc::new(b))); } match String::from_utf8(b) { Ok(s) => Ok(Value::from(if s.contains('\r') { s.replace("\r\n", "\n") } else { s })), _ => raise!("UnicodeDecodeError", "'{}' is not UTF-8 text; open it with mode 'rb'", self.name) } }
    fn line(&self) -> Res<Option<Value>> { let b = { let mut s = self.s.borrow_mut(); let r = &s.data[s.at..]; if r.is_empty() { return Ok(None); } let n = r.iter().position(|c| *c == b'\n').map_or(r.len(), |i| i + 1); let b = r[..n].to_vec(); s.at += n; b }; self.wrap(b).map(Some) }
}
impl Drop for File { fn drop(&mut self) { let _ = self.close(); } }
const FILE: &[&str] = &["read", "readline", "readlines", "write", "writelines", "close", "flush", "seek", "tell", "__enter__", "__exit__"];
impl Host for File {
    fn type_name(&self) -> &str { "file" }
    fn repr(&self) -> String { format!("<file '{}'>", self.name) }
    fn dir(&self) -> Vec<&str> { FILE.to_vec() }
    fn truth(&self) -> Res<bool> { Ok(true) }
    fn getattr(&self, me: &Value, _: &mut Vm, name: &str) -> Res<Value> {
        if name == "name" { return Ok(Value::str(&self.name)); }
        if name == "closed" { return Ok(Value::Bool(!self.s.borrow().open)); }
        if !FILE.contains(&name) { return Err(self.no_attr(name)); }
        let (me, n) = (me.clone(), name.to_string());
        Ok(Value::native(name, move |vm, a| me.as_host::<File>().unwrap().method(&me, vm, &n, a)))
    }
    fn iter(&self, me: &Value, _: &mut Vm) -> Res<Value> { let me = me.clone(); Ok(Value::iter(move |_| me.as_host::<File>().unwrap().line())) }
    fn method(&self, me: &Value, vm: &mut Vm, name: &str, a: Args) -> Res<Value> {
        if !matches!(name, "close" | "__exit__") && !self.s.borrow().open { raise!("ValueError", "I/O operation on closed file '{}'", self.name); }
        if name.starts_with("read") && self.to.is_some() { raise!("OSError", "'{}' is open for writing, not reading", self.name); }
        Ok(match name {
            "read" => { let [n] = a.bind("read(size=-1)")?; let n = if n.is_none() { -1 } else { n.int("size")? }; let b = { let mut s = self.s.borrow_mut(); let end = if n < 0 { s.data.len() } else { s.data.len().min(s.at + n as usize) }; let b = if s.at == 0 && end == s.data.len() { s.data.clone() } else { s.data[s.at..end].to_vec() }; s.at = end; b }; self.wrap(b)? }
            "readline" => self.line()?.unwrap_or(self.wrap(vec![])?),
            "readlines" => { let mut v = vec![]; while let Some(l) = self.line()? { v.push(l); } Value::list(v) }
            "write" => {
                let [x] = a.bind("write(data)")?;
                if self.to.is_none() { raise!("OSError", "'{}' is open for reading, not writing", self.name); }
                let mut s = self.s.borrow_mut();
                match (&x, self.binary) { (Value::Str(t), false) => { s.data.extend(t.as_bytes()); Value::from(t.chars().count()) } (Value::Bytes(b), true) => { s.data.extend(b.iter()); Value::from(b.len()) } _ => raise!("TypeError", "write() argument must be {}, not {}", if self.binary { "bytes: mode is binary" } else { "str" }, x.type_name()) }
            }
            "writelines" => { let [x] = a.bind("writelines(lines)")?; for l in vm.collect(&x)? { self.method(me, vm, "write", vec![l].into())?; } Value::None }
            "seek" => { let [n] = a.bind("seek(offset)")?; let mut s = self.s.borrow_mut(); s.at = (n.int("offset")?.max(0) as usize).min(s.data.len()); Value::None }
            "tell" => Value::from(self.s.borrow().at), "flush" => Value::None, "close" | "__exit__" => { self.close()?; Value::None } "__enter__" => me.clone(),
            _ => return Err(self.no_attr(name)),
        })
    }
}
fn path_arg(vm: &mut Vm, v: &Value) -> Res<String> { if let Some(s) = v.as_str() { return Ok(s.into()); } match v { Value::Object(_) => vm.str(v), _ => raise!("TypeError", "expected a path as str or Path, not {}", v.type_name()) } }
pub(crate) fn open(vm: &mut Vm, a: Args) -> Res<Value> {
    let [p, mode, _, enc, _, _] = a.bind("open(file, mode='r', buffering=-1, encoding=None, errors=None, newline=None)")?;
    let (p, mode) = (path_arg(vm, &p)?, mode.text("mode")?);
    if let Some(e) = enc.as_str() { if !matches!(e.to_lowercase().replace('_', "-").as_str(), "utf-8" | "utf8" | "ascii" | "utf-8-sig") { raise!("ValueError", "encoding '{e}' is not supported; files are UTF-8"); } }
    let (kind, binary) = (mode.replace(['b', 't'], ""), mode.contains('b'));
    let (data, to) = match kind.as_str() {
        "r" => { if Path::new(&p).is_dir() { raise!("IsADirectoryError", "Is a directory: '{p}'"); } (std::fs::read(&p).map_err(|e| io_err(e, &p))?, None) }
        "w" | "a" | "x" => { let q = vm.may_write(&p)?; if kind == "x" && q.exists() { raise!("FileExistsError", "File exists: '{p}'"); } if !q.parent().is_some_and(|d| d.is_dir()) { raise!("FileNotFoundError", "No such folder for '{p}': call os.makedirs first"); } if kind != "a" { std::fs::write(&q, []).map_err(|e| io_err(e, &p))?; } (vec![], Some(q)) }
        _ => raise!("ValueError", "invalid mode: '{mode}'; use r, w, a or x, with b for bytes"),
    };
    Ok(Value::host(File { name: p, to, binary, append: kind == "a", s: RefCell::new(FileState { data, at: 0, open: true }) }))
}
fn split(p: &str) -> (&str, &str) { let i = p.rfind(['/', '\\']).map_or(0, |i| i + 1); let (d, b) = p.split_at(i); let t = d.trim_end_matches(['/', '\\']); (if t.is_empty() || t.ends_with(':') { d } else { t }, b) }
fn splitext(p: &str) -> (&str, &str) { let b = split(p).1; match b.trim_start_matches('.').rfind('.') { Some(i) => p.split_at(p.len() - b.trim_start_matches('.').len() + i), None => (p, "") } }
fn os() -> (Module, Module) {
    let (o, q) = (Module::new("os"), Module::new("os.path"));
    fn f(m: &Module, n: &'static str, g: fn(&mut Vm, &str) -> Res<Value>) { m.func(n, move |vm, a| { let [p] = a.bind::<1>("path(path)")?; let p = path_arg(vm, &p)?; g(vm, &p) }); }
    f(&q, "exists", |_, p| Ok(Value::Bool(Path::new(p).exists()))); f(&q, "isfile", |_, p| Ok(Value::Bool(Path::new(p).is_file()))); f(&q, "isdir", |_, p| Ok(Value::Bool(Path::new(p).is_dir()))); f(&q, "isabs", |_, p| Ok(Value::Bool(Path::new(p).is_absolute())));
    f(&q, "dirname", |_, p| Ok(Value::str(split(p).0))); f(&q, "basename", |_, p| Ok(Value::str(split(p).1))); f(&q, "split", |_, p| { let (a, b) = split(p); Ok(Value::pair(Value::str(a), Value::str(b))) }); f(&q, "splitext", |_, p| { let (a, b) = splitext(p); Ok(Value::pair(Value::str(a), Value::str(b))) });
    f(&q, "abspath", |_, p| Ok(Value::from(absolute(p)))); f(&q, "realpath", |_, p| Ok(Value::from(absolute(p)))); f(&q, "normpath", |_, p| Ok(Value::from(clean(p)))); f(&q, "expanduser", |_, p| Ok(Value::str(p)));
    f(&q, "getsize", |_, p| Ok(Value::Int(std::fs::metadata(p).map_err(|e| io_err(e, p))?.len() as i64)));
    q.func("relpath", |vm, a| { let [p, s] = a.bind("relpath(path, start='.')")?; let (p, s) = (absolute(&path_arg(vm, &p)?), absolute(&path_arg(vm, &s)?)); let (a, b): (Vec<&str>, Vec<&str>) = (p.split('/').collect(), s.split('/').filter(|x| !x.is_empty()).collect()); let n = a.iter().zip(&b).take_while(|(x, y)| x == y).count(); let mut o = vec![".."; b.len() - n]; o.extend(&a[n..]); Ok(Value::from(if o.is_empty() { ".".into() } else { o.join("/") })) });
    q.func("join", |vm, a| { let mut o = String::new(); for p in &a.pos { let p = path_arg(vm, p)?; if Path::new(&p).is_absolute() || p.starts_with('/') || o.is_empty() { o = p; } else { if !o.ends_with(['/', '\\']) { o.push('/'); } o += &p; } } Ok(Value::from(o)) });
    o.func("makedirs", |vm, a| { let [p, _, ok] = a.bind("makedirs(name, mode=511, exist_ok=False)")?; let p = path_arg(vm, &p)?; let q = vm.may_write(&p)?; if q.exists() && !(vm.truth(&ok)? && q.is_dir()) { raise!("FileExistsError", "File exists: '{p}'; pass exist_ok=True"); } std::fs::create_dir_all(&q).map_err(|e| io_err(e, &p))?; Ok(Value::None) });
    f(&o, "mkdir", |vm, p| { let q = vm.may_write(p)?; std::fs::create_dir(q).map_err(|e| io_err(e, p))?; Ok(Value::None) });
    for n in ["remove", "unlink"] { f(&o, n, |vm, p| { let q = vm.may_write(p)?; std::fs::remove_file(q).map_err(|e| io_err(e, p))?; Ok(Value::None) }); }
    f(&o, "rmdir", |vm, p| { let q = vm.may_write(p)?; std::fs::remove_dir(q).map_err(|e| io_err(e, p))?; Ok(Value::None) });
    for n in ["rename", "replace"] { o.func(n, |vm, a| { let [x, y] = a.bind("rename(src, dst)")?; let (x, y) = (path_arg(vm, &x)?, path_arg(vm, &y)?); std::fs::rename(vm.may_write(&x)?, vm.may_write(&y)?).map_err(|e| io_err(e, &x))?; Ok(Value::None) }); }
    // sorted, because the order of a folder differs between file systems
    o.func("listdir", |vm, a| { let [p] = a.bind("listdir(path='.')")?; let p = path_arg(vm, &p)?; let mut v: Vec<String> = std::fs::read_dir(&p).map_err(|e| io_err(e, &p))?.filter_map(|e| e.ok()).map(|e| e.file_name().to_string_lossy().into_owned()).collect(); v.sort(); Ok(Value::list(v.into_iter().map(Value::from).collect())) });
    o.func("getcwd", |_, _| Ok(Value::from(absolute(".")))); f(&o, "fspath", |_, p| Ok(Value::str(p)));
    o.func("getenv", |_, a| { let [k, d] = a.bind("getenv(key, default=None)")?; Ok(std::env::var(k.text("key")?).map_or(d, Value::from)) });
    let mut env = Dict::default();
    let mut vars: Vec<(String, String)> = std::env::vars_os().filter_map(|(k, v)| Some((k.into_string().ok()?, v.into_string().ok()?))).collect();
    vars.sort();
    for (k, v) in vars { env.set_str(&k, Value::from(v)); }
    o.set("environ", Value::dict(env));
    o.set("sep", "/"); q.set("sep", "/"); o.set("linesep", "\n"); o.set("name", if cfg!(windows) { "nt" } else { "posix" });
    (o, q)
}
/// sys.stdout: what is written goes where print goes
struct Out;
impl Host for Out {
    fn type_name(&self) -> &str { "TextIOWrapper" }
    fn repr(&self) -> String { "<stdout>".into() }
    fn dir(&self) -> Vec<&str> { vec!["write", "flush"] }
    fn getattr(&self, _: &Value, _: &mut Vm, n: &str) -> Res<Value> { match n { "write" => Ok(Value::native("write", |vm, a| { let [s] = a.bind("write(s)")?; (vm.stdout)(s.text("text")?); Ok(Value::None) })), "flush" => Ok(Value::native("flush", |_, _| Ok(Value::None))), _ => Err(self.no_attr(n)) } }
}

pub(crate) fn fill(vm: &mut Vm) {
    let (o, q) = os();
    for (n, m) in [("math", math()), ("random", random()), ("json", json()), ("re", crate::re::module())] { vm.add_module(n, m); }
    for (m, n, e) in [("re", "error", "PatternError"), ("json", "JSONDecodeError", "JSONDecodeError")] { vm.modules[&Sym::new(m)].set(n, vm.builtins.get(e).unwrap()); }
    vm.add_module("os.path", q);
    o.set("path", Value::Module(vm.modules[&Sym::new("os.path")].clone()));
    vm.add_module("os", o);
    let s = Module::new("sys");
    s.set("path", vm.path.clone());
    s.set("argv", Value::list(vec![]));
    s.set("stdout", Value::host(Out)); s.set("stderr", Value::host(Out));
    s.set("maxsize", i64::MAX); s.set("platform", if cfg!(windows) { "win32" } else { "linux" }); s.set("byteorder", "little"); s.set("executable", "kiln"); s.set("modules", Value::dict(Dict::default()));
    s.set("version", "3.13 (kiln)"); s.set("version_info", Value::tuple(vec![Value::Int(3), Value::Int(13), Value::Int(0)]));
    s.func("exit", |vm, a| { let [c] = a.bind("exit(code=None)")?; let e = vm.builtins.get("SystemExit").unwrap(); let e = vm.call(&e, if c.is_none() { vec![] } else { vec![c] })?; Err(vm.exc_from(&e)) });
    s.func("setrecursionlimit", |_, _| Ok(Value::None)); s.func("getrecursionlimit", |_, _| Ok(Value::Int(1000)));
    s.func("getsizeof", |_, _| Ok(Value::Int(0)));
    vm.add_module("sys", s);
    // clocks only for progress messages: they count from the start of the job, so nothing in an asset can depend on the date
    let t = Module::new("time");
    let t0 = Instant::now();
    for n in ["time", "perf_counter", "monotonic", "process_time"] { t.func(n, move |_, _| Ok(Value::Float(t0.elapsed().as_secs_f64()))); }
    t.func("sleep", |vm, a| { let [s] = a.bind("sleep(secs)")?; let s = s.num("secs")?; if !(0.0..=3600.0).contains(&s) { raise!("ValueError", "sleep length must be 0 to 3600 seconds"); } let end = Instant::now() + std::time::Duration::from_secs_f64(s); while Instant::now() < end { std::thread::sleep((end - Instant::now()).min(std::time::Duration::from_millis(20))); vm.tick(4096)?; } Ok(Value::None) });
    vm.add_module("time", t);
}
