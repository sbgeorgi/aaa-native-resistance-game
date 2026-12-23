//! Replays random cases from fuzz.py (numpy 2.1.3): dtype, shape and values must match, and where numpy raises, nd must return an error.
//! `NDFUZZ="seed count"` runs another batch. Skips when python with numpy 2.1 is missing.
use base::Json;
use nd::*;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::process::Command;

fn hex(s: &str) -> Vec<u8> { s.as_bytes().chunks(2).map(|c| u8::from_str_radix(std::str::from_utf8(c).unwrap(), 16).unwrap()).collect() }
fn ints(j: &Json) -> Vec<i64> { j.arr().iter().map(|x| x.num().unwrap() as i64).collect() }
fn isz(j: &Json) -> Vec<isize> { ints(j).iter().map(|&x| x as isize).collect() }
fn usz(j: &Json) -> Vec<usize> { ints(j).iter().map(|&x| x as usize).collect() }

enum Arg { None, Py(Scalar), Arr(Array, Array) } // (the memory, the view of it)
fn arg(j: &Json) -> Arg {
    if let Some(d) = j.get("d") {
        let base = Array::from_bytes(&hex(j.get("x").unwrap().str().unwrap()), DType::parse(d.str().unwrap()).unwrap()).unwrap().reshape(&isz(j.get("s").unwrap())).unwrap();
        let mut v = base.clone();
        for s in j.get("v").unwrap().arr() {
            let k = s.at(1).unwrap();
            v = if s.at(0).unwrap().str() == Some("k") { v.get(&key(k)).unwrap() } else { v.transpose(Some(&isz(k))).unwrap() };
        }
        return Arg::Arr(base, v);
    }
    match j {
        Json::Null => Arg::None,
        Json::Num(x) => Arg::Py(if x.fract() == 0.0 { Scalar::Int(*x as i64) } else { Scalar::Float(*x) }),
        _ => Arg::Py(if let Some(b) = j.get("b") { Scalar::Bool(b.bool().unwrap()) } else if let Some(i) = j.get("i") { Scalar::Int(i.str().unwrap().parse().unwrap()) }
            else { Scalar::Float(f64::from_le_bytes(hex(j.get("f").unwrap().str().unwrap()).try_into().unwrap())) }),
    }
}
impl Arg {
    fn op(&self) -> Operand<'_> { match self { Arg::Arr(_, v) => v.into(), Arg::Py(s) => (*s).into(), Arg::None => panic!("no operand") } }
    fn opt(&self) -> Option<Operand<'_>> { match self { Arg::None => None, _ => Some(self.op()) } }
    fn arr(&self) -> &Array { match self { Arg::Arr(_, v) => v, _ => panic!("no array") } }
    fn py(&self) -> Scalar { match self { Arg::Py(s) => *s, _ => panic!("no scalar") } }
}
fn key(j: &Json) -> Vec<Ix> {
    j.arr().iter().map(|k| {
        let n = |i: usize| k.at(i).unwrap().num().map(|x| x as i64);
        match k.at(0).unwrap().str().unwrap() { "i" => Ix::Int(n(1).unwrap()), "s" => Ix::Slice(n(1), n(2), n(3)), "n" => Ix::New, "e" => Ix::Ellipsis, _ => Ix::Arr(arg(k.at(1).unwrap()).arr().clone()) }
    }).collect()
}

fn big(p: &Json) -> Res<Vec<Array>> {
    let int = |k: &str| p.get(k).unwrap().num().unwrap() as i64;
    let m = int("m") as usize;
    let mut r = Rng::new(int("seed") as u64);
    let (a, b, ix) = (r.standard_normal(Some(&[3 * m]))?, r.random(Some(&[3 * m]), DType::F64)?, r.integers(0, Some((m as i64).into()), Some(&[2 * m]), DType::I64, false)?);
    let s = [Ix::Slice(None, None, Some(int("step")))];
    let (x, y, t) = (a.get(&s)?, b.get(&s)?, a.reshape(&[-1, 3])?);
    let (v, ix) = (t.get(&s)?, ix.get(&s)?);
    let f4 = |a: &Array| a.astype(DType::F32);
    let half = || binary(Bin::Gt, &y, 0.5);
    let r = match p.get("n").unwrap().str().unwrap() {
        "sum" => x.sum(None, false), "mean" => x.mean(None, false), "sum1" => v.sum(Some(&[1]), false), "sum0" => v.sum(Some(&[0]), false), "cumsum" => x.cumsum(None), "sort" => x.sort(None),
        "argsort" => binary(Bin::Mul, &y, 99)?.astype(DType::I64)?.argsort(None), "mask" => x.get(&[Ix::Arr(half()?)]), "fancy" => a.get(&[Ix::Arr(ix)]), "add" => binary(Bin::Add, &x, &y),
        "scale" => binary(Bin::Mul, 2.5, &v.t()), "mod" => binary(Bin::Mod, &x, 1.0), "sqrt" => unary(Un::Sqrt, &y), "max1" => v.max(Some(&[1]), false), "min0" => v.min(Some(&[0]), false),
        "argmax" => v.argmax(Some(1), false), "any1" => binary(Bin::Gt, &v, 1)?.any(Some(&[1]), false), "f32" => binary(Bin::Mul, &f4(&x)?, &f4(&y)?), "isum" => ix.sum(None, false),
        "rows" => t.get(&[Ix::Arr(ix)]), "clip" => clip(&x, Some((-0.5).into()), Some(0.5.into())), "where" => where_(&half()?, &x, 0), "cols" => v.get(&[Ix::ALL, Ix::Arr(Array::vec1(vec![2i64, 0]))]),
        "fsum" => f4(&x)?.sum(None, false), "fsum1" => f4(&v)?.sum(Some(&[1]), false), "max" => x.max(None, false),
        n => panic!("{n}?"),
    }?;
    let bits: Vec<u64> = if r.dtype().is_float() { r.to_vec::<f64>().iter().map(|x| x.to_bits()).collect() } else { r.to_vec::<i64>().iter().map(|&x| x as u64).collect() };
    Ok(vec![Array::vec1(vec![bits.iter().enumerate().fold(0u64, |s, (i, w)| s.wrapping_add(w.wrapping_mul(2 * i as u64 + 1))) as i64])])
}

macro_rules! named { ($n:expr, $E:ident: $($v:ident)*) => { match $n { $(stringify!($v) => $E::$v,)* n => panic!("{n}?") } } }
fn bin(n: &str) -> Bin { named!(n, Bin: Add Sub Mul Div FloorDiv Mod Fmod Pow Max Min Fmax Fmin Hypot Atan2 LogAddExp Copysign And Or Xor Shl Shr Lt Le Gt Ge Eq Ne LogicalAnd LogicalOr LogicalXor) }
fn un(n: &str) -> Un { named!(n, Un: Neg Pos Abs Sign Square Reciprocal Floor Ceil Trunc Rint Invert Sqrt Cbrt Exp Exp2 Expm1 Log Log2 Log10 Log1p Sin Cos Tan Asin Acos Atan Sinh Cosh Tanh Asinh Acosh Atanh Radians Degrees IsNan IsInf IsFinite Not) }

fn run(c: &Json) -> Res<Vec<Array>> {
    let p = c.get("p").unwrap();
    if c.get("o").unwrap().str() == Some("big") {
        base::par::set_threads(1);
        let one = big(p)?;
        base::par::set_threads(0);
        let many = big(p)?;
        assert_eq!(one[0].to_bytes(), many[0].to_bytes(), "result depends on the thread count");
        return Ok(many);
    }
    let a: Vec<Arg> = c.get("a").unwrap().arr().iter().map(arg).collect();
    let g = |k: &str| p.get(k).unwrap_or(&Json::Null);
    let int = |k: &str| g(k).num().map(|x| x as i64);
    let (n, ax) = (g("n").str().unwrap_or(""), int("ax").map(|x| x as isize));
    let (k, ij) = (int("k").unwrap_or(0), g("ij").bool() == Some(true));
    let x = |i: usize| a[i].arr();
    let list = || a.iter().map(|x| x.arr().clone()).collect::<Vec<_>>();
    let one = match c.get("o").unwrap().str().unwrap() {
        "bin" => binary(bin(n), a[0].op(), a[1].op()),
        "bin_out" => binary_out(bin(n), x(0), a[1].op(), x(0)).map(|_| x(0).clone()),
        "un" => unary(un(n), x(0)),
        "get" => x(0).get(&key(g("key"))),
        o @ ("set" | "add_at") => {
            let Arg::Arr(base, v) = &a[0] else { panic!() };
            if o == "set" { v.set(&key(g("key")), a[1].op())? } else { v.add_at(&key(g("key")), a[1].op())? }
            Ok(base.clone())
        }
        "reduce" => {
            let (x, kd) = (x(0), g("kd").bool().unwrap());
            let axes = if let Json::Arr(_) = g("axes") { Some(isz(g("axes"))) } else { None };
            let (axes, one) = (axes.as_deref(), int("axes").map(|x| x as isize));
            let dd = int("dd").unwrap_or(0) as usize;
            match n {
                "sum" => x.sum(axes, kd), "prod" => x.prod(axes, kd), "min" => x.min(axes, kd), "max" => x.max(axes, kd), "any" => x.any(axes, kd), "all" => x.all(axes, kd),
                "mean" => x.mean(axes, kd), "var" => x.var(axes, dd, kd), "std" => x.std(axes, dd, kd), "ptp" => x.ptp(axes, kd),
                "argmax" => x.argmax(one, kd), "argmin" => x.argmin(one, kd), "cumsum" => x.cumsum(one), "cumprod" => x.cumprod(one), "median" => x.median(one, kd),
                "percentile" => x.percentile(arg(g("q")).arr(), one, kd), "quantile" => x.quantile(arg(g("q")).arr(), one, kd),
                "norm" => norm(x, match g("ord") { Json::Null => Ord::Two, Json::Str(s) if s == "inf" => Ord::Inf, Json::Str(_) => Ord::NegInf, o => match o.num().unwrap() as i64 { 0 => Ord::Zero, 1 => Ord::One, 2 => Ord::Two, p => Ord::P(p as f64) } }, axes, kd),
                "count" => Ok(Array::scalar(x.count_nonzero() as i64)),
                "min_initial" => x.min_initial(axes, kd, int("init").unwrap().into()), "max_initial" => x.max_initial(axes, kd, int("init").unwrap().into()),
                _ => panic!("{n}?"),
            }
        }
        "shape" => {
            let (x, s) = (x(0), isz(g("s")));
            let bytes = |b: Vec<u8>| Ok(Array::vec1(b));
            match n {
                "reshape" => x.reshape(&s), "squeeze" => x.squeeze(ax), "flip" => flip(x, ax), "moveaxis" => x.moveaxis(s[0], s[1]), "swapaxes" => x.swapaxes(s[0], s[1]),
                "expand_dims" => x.expand_dims(ax.unwrap()), "broadcast_to" => x.broadcast_to(&usz(g("s"))), "transpose" => x.transpose(Some(&s)), "ravel" => Ok(x.ravel()),
                "astype" => x.astype(DType::parse(g("dt").str().unwrap())?), "roll" => roll(x, k, ax), "tile" => tile(x, &usz(g("s"))), "repeat" => repeat(x, &usz(g("s")), ax),
                "diag" => diag(x), "diff" => diff(x, k as usize, ax.unwrap(), int("prepend").map(Into::into), int("append").map(Into::into)),
                "gradient" => {
                    let sp: Vec<Arg> = g("sp").arr().iter().map(arg).collect();
                    let ax = ax.map(|a| [a]);
                    return gradient(x, &sp.iter().map(|s| s.op()).collect::<Vec<_>>(), ax.as_ref().map(|a| &a[..]));
                }
                "unwrap" => unwrap(x, ax.unwrap(), std::f64::consts::TAU),
                "pad" => pad(x, &g("w").arr().iter().map(|w| { let w = usz(w); (w[0], w[1]) }).collect::<Vec<_>>(), match g("m").str().unwrap() { "constant" => Pad::Constant(0.into()), "edge" => Pad::Edge, "wrap" => Pad::Wrap, "reflect" => Pad::Reflect, _ => Pad::Symmetric }),
                "nonzero" => return nonzero(x),
                "str" => bytes(x.to_string().into_bytes()), "repr" => bytes(format!("{x:?}").into_bytes()), "bytes" => bytes(x.to_bytes()),
                _ => panic!("{n}?"),
            }
        }
        "join" => match n {
            "concatenate" => concat(&list(), ax), "stack" => stack(&list(), ax.unwrap()), "vstack" => vstack(&list()), "hstack" => hstack(&list()), "column_stack" => column_stack(&list()),
            "meshgrid" => return meshgrid(&list(), ij), "append" => append(x(0), x(1), ax), "where" => where_(x(0), a[1].op(), a[2].op()), "clip" => clip(x(0), a[1].opt(), a[2].opt()),
            "round" => round(x(0), k as i32), "modf" => return modf(x(0)).map(|(a, b)| vec![a, b]), "isclose" => isclose(x(0), x(1), 1e-5, 1e-8),
            "arange" => arange(a[0].py(), a[1].py(), a[2].py()), "linspace" => linspace(a[0].op(), a[1].op(), k as usize, ij),
            "eye" => { let s = isz(g("s")); eye(s[0] as usize, s[1] as usize, s[2], DType::F64) }
            "outer" => outer(x(0), x(1)), "kron" => kron(x(0), x(1)), "cross" => cross(x(0), x(1)), "take" => take(x(0), x(1), ax), "taa" => take_along_axis(x(0), x(1), ax),
            "paa" => put_along_axis(x(0), x(1), 7, ax.unwrap()).map(|_| x(0).clone()), "unravel" => return unravel_index(x(0), &usz(g("s"))),
            _ => panic!("{n}?"),
        },
        "sort" => match n {
            "sort" => x(0).sort(ax), "argsort" => x(0).argsort(ax),
            "argpartition" => { let i = x(0).argpartition(k, ax)?; take(&take_along_axis(x(0), &i, ax)?, &Array::vec1(vec![k]), ax.or(Some(-1))) }
            "unique" | "unique_rows" => { let u = unique(x(0), n == "unique_rows")?; return Ok(vec![u.values, u.index, u.inverse, u.counts]); }
            "searchsorted" => searchsorted(x(0), a[1].op(), ij), "interp" => interp(x(0), x(1), x(2), g("l").num(), g("r").num()),
            "bincount" => bincount(x(0), a.get(1).map(|w| w.arr()), k as usize),
            _ => panic!("{n}?"),
        },
        "linalg" => match n {
            "matmul" => matmul(x(0), x(1)), "dot" => dot(x(0), x(1)), "einsum" => { let l = list(); einsum(g("spec").str().unwrap(), &l.iter().collect::<Vec<_>>()) }
            "det" => det(x(0)), "solve" => solve(x(0), x(1)), "inv" => inv(x(0)), "svd" => svd(x(0)).map(|r| r.1), "eigh" => eigh(x(0)).map(|r| r.0),
            "lstsq" => lstsq(x(0), x(1), None), "polyfit" => polyfit(x(0), x(1), k as usize), "polyval" => polyval(x(0), a[1].op()),
            _ => panic!("{n}?"),
        },
        "rng" => {
            let mut r = Rng::new(g("seed").str().unwrap().parse().unwrap());
            let size = if let Json::Arr(_) = g("size") { Some(usz(g("size"))) } else { None };
            let sz = size.as_deref();
            match n {
                "random" => r.random(sz, DType::F64), "random32" => r.random(sz, DType::F32), "uniform" => r.uniform(a[0].op(), a[1].op(), sz), "normal" => r.normal(a[0].op(), a[1].op(), sz),
                "integers" => r.integers(a[0].op(), a[1].opt(), sz, DType::parse(g("dt").str().unwrap())?, g("ep").bool().unwrap()),
                "choice" | "choice_p" => r.choice_index(k as usize, sz, g("rep").bool().unwrap(), a.first().map(|w| w.arr()), g("sh").bool().unwrap()),
                "permutation" => r.permutation(x(0), ax.unwrap()), "shuffle" => r.shuffle(x(0), ax.unwrap()).map(|_| x(0).clone()),
                _ => return Ok(vec![r.integers(0, Some(9.into()), Some(&[3]), DType::U8, false)?, r.random(Some(&[2]), DType::F64)?, r.integers(0, Some(70000.into()), Some(&[3]), DType::I32, false)?,
                    r.normal(0, 1, Some(&[3]))?, r.permutation_n(5), r.random(Some(&[3]), DType::F32)?, r.integers(0, Some(2.into()), Some(&[5]), DType::Bool, false)?, r.integers(0, Some(1000.into()), Some(&[3]), DType::I64, false)?]),
            }
        }
        o => panic!("{o}?"),
    };
    Ok(vec![one?])
}

/// tol 0: same bits. 1: 1e-12 relative (f32 1e-6). 2: 1e-9 of the largest value, for results that depend on the order of rounding; 3: 1e-5 of it.
/// 4: as 1, but absolute below 1, for results that cancel to near zero.
fn differs(g: &Array, w: &Array, tol: f64) -> Option<String> {
    if g.dtype() != w.dtype() || g.shape() != w.shape() { return Some(format!("got {} {:?}, want {} {:?}", g.dtype().name(), g.shape(), w.dtype().name(), w.shape())); }
    let (a, b) = (g.to_vec::<f64>(), w.to_vec::<f64>());
    let f32s = g.dtype() == DType::F32;
    let rel = if tol == 3.0 { 1e-5 } else if tol == 2.0 { if f32s { 1e-4 } else { 1e-9 } } else if f32s { 1e-6 } else { 1e-12 };
    let top = b.iter().filter(|x| x.is_finite()).fold(1.0, |m: f64, x| m.max(x.abs()));
    let same = |x: f64, y: f64| x.to_bits() == y.to_bits() || x.is_nan() && y.is_nan();
    let ok = |x: f64, y: f64| same(x, y) || tol > 0.0 && (x - y).abs() <= rel * if tol == 4.0 { y.abs().max(1.0) } else if tol >= 2.0 { top } else { y.abs().max(if f32s { 1e-37 } else { 1e-300 }) };
    let bad = if g.dtype().is_float() { (0..a.len()).find(|&i| !ok(a[i], b[i])) } else { (0..a.len()).find(|&i| g.at(i) != w.at(i)) };
    bad.map(|i| format!("{} {:?}, at {i}: got {:?}, want {:?}", g.dtype().name(), g.shape(), g.at(i).unwrap(), w.at(i).unwrap()))
}

#[test]
fn same_as_numpy() {
    let conf = std::env::var("NDFUZZ").unwrap_or("1 3000".into());
    let py = |a: &[&str]| Command::new("python").args(["-X", "utf8"]).args(a).output().ok().filter(|o| o.status.success()).map(|o| String::from_utf8(o.stdout).unwrap());
    if !py(&["-c", "import numpy; print(numpy.__version__)"]).is_some_and(|v| v.starts_with("2.1.")) { return println!("skipped: needs python with numpy 2.1"); }
    let file = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/fuzz.py");
    let text = py(&[&[file], &conf.split(' ').collect::<Vec<_>>()[..]].concat()).expect("fuzz.py runs");
    let (mut bad, mut n) = (vec![], 0);
    for l in text.lines() {
        n += 1;
        let c = Json::parse(l).unwrap();
        let (w, tol) = (c.get("w").unwrap(), c.get("t").unwrap().num().unwrap());
        let r = catch_unwind(AssertUnwindSafe(|| run(&c)));
        let err = match (r, w.str()) {
            (Err(p), _) => Some(format!("PANIC {}", p.downcast_ref::<String>().cloned().or(p.downcast_ref::<&str>().map(|s| s.to_string())).unwrap_or_default())),
            (Ok(Err(e)), None) => Some(format!("{e:?}")),
            (Ok(Ok(_)), Some(e)) => Some(format!("no error, numpy raises {e}")),
            (Ok(Err(e)), Some(w)) => { let (g, w) = (e.0.split(':').next().unwrap(), if w == "UFuncTypeError" || w == "_UFuncOutputCastingError" { "TypeError" } else { w }); (g != w && !e.0.contains("broadcast")).then(|| /* two mistakes at once: either name will do */ format!("raises {}, numpy raises {w}", e.0)) }
            (Ok(Ok(g)), None) => { let w = w.arr(); if g.len() != w.len() { Some(format!("{} results", g.len())) } else { g.iter().zip(w).enumerate().find_map(|(i, (g, w))| differs(g, arg(w).arr(), tol).map(|d| format!("[{i}] {d}"))) } }
        };
        if let Some(e) = err {
            let sh = |a: &Json| match arg(a) { Arg::None => "None".into(), Arg::Py(s) => format!("{s:?}"), Arg::Arr(_, v) => format!("{}{:?}", v.dtype().name(), v.shape()) };
            let mut p = c.get("p").unwrap().dump();
            if p.len() > 300 { p.truncate(p.char_indices().map(|c| c.0).take_while(|&i| i < 300).last().unwrap()) }
            bad.push(format!("{} {p} {}: {e}", c.get("o").unwrap().str().unwrap(), c.get("a").unwrap().arr().iter().map(sh).collect::<Vec<_>>().join(" ")));
        }
    }
    assert!(bad.is_empty(), "{} of {n} cases differ from numpy:\n{}", bad.len(), bad.join("\n"));
}
