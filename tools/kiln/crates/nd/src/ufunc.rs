//! Elementwise operations with numpy 2 promotion.
use crate::fmath;
use crate::iter::{map1, map2, select, CHEAP, COSTLY};
use crate::*;

/// Two-input operations; names as in numpy (`Div` is true division, `Max` propagates NaN, `Fmax` ignores it).
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Bin { Add, Sub, Mul, Div, FloorDiv, Mod, Fmod, Pow, Max, Min, Fmax, Fmin, Hypot, Atan2, LogAddExp, Copysign, And, Or, Xor, Shl, Shr, Lt, Le, Gt, Ge, Eq, Ne, LogicalAnd, LogicalOr, LogicalXor }
/// One-input operations. `Not` is logical_not, `Invert` is `~`, `Rint` rounds halves to even.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Un { Neg, Pos, Abs, Sign, Square, Reciprocal, Floor, Ceil, Trunc, Rint, Invert, Sqrt, Cbrt, Exp, Exp2, Expm1, Log, Log2, Log10, Log1p, Sin, Cos, Tan, Asin, Acos, Atan, Sinh, Cosh, Tanh, Asinh, Acosh, Atanh, Radians, Degrees, IsNan, IsInf, IsFinite, Not }

/// An input: an array (strong dtype) or a Python scalar (weak).
#[derive(Clone, Copy)]
pub enum Operand<'a> { Arr(&'a Array), Py(Scalar) }
impl<'a> From<&'a Array> for Operand<'a> { fn from(a: &'a Array) -> Self { Operand::Arr(a) } }
impl<T: Into<Scalar>> From<T> for Operand<'_> { fn from(x: T) -> Self { Operand::Py(x.into()) } }
impl Operand<'_> {
    fn shape(&self) -> &[usize] { match self { Operand::Arr(a) => &a.shape, Operand::Py(_) => &[] } }
    /// As an array of dtype `dt`. A Python int that does not fit an integer dtype is an OverflowError.
    pub fn array_as(&self, dt: DType) -> Res<Array> {
        match *self {
            Operand::Arr(a) => a.as_type(dt),
            Operand::Py(s) => {
                if let Scalar::Int(i) = s {
                    if !dt.is_float() && dt != DType::Bool && !fits(i, dt) { bail!("OverflowError: Python integer {i} out of bounds for {}", dt.name()) }
                }
                Ok(by_dt!(dt, T => Array::scalar(match s { Scalar::Bool(b) => T::of_i(b as i64), Scalar::Int(i) => T::of_i(i), Scalar::Float(f) => T::of_f(f) })))
            }
        }
    }
    /// As an array with the dtype numpy would give it alone.
    pub fn array(&self) -> Res<Array> { match self { Operand::Arr(a) => Ok((*a).clone()), Operand::Py(s) => self.array_as(s.dtype()) } }
}
fn fits(i: i64, dt: DType) -> bool { match dt { DType::U8 => u8::try_from(i).is_ok(), DType::I32 => i32::try_from(i).is_ok(), DType::U32 => u32::try_from(i).is_ok(), _ => true } }

/// The dtype two arrays combine to.
pub fn promote(a: DType, b: DType) -> DType {
    use DType::*;
    let (a, b) = if (a as u8) < (b as u8) { (a, b) } else { (b, a) };
    match (a, b) { (I32, U32) => I64, (I32 | U32 | I64, F32) => F64, _ => b }
}
/// The dtype of an operation's inputs, with weak Python scalars.
pub fn result_type(a: &Operand, b: &Operand) -> DType {
    let weak = |d: DType, s: Scalar| match s { Scalar::Float(_) if !d.is_float() => DType::F64, Scalar::Int(_) if d == DType::Bool => DType::I64, _ => d };
    match (a, b) {
        (Operand::Arr(a), Operand::Arr(b)) => promote(a.dt, b.dt),
        (Operand::Arr(a), Operand::Py(s)) | (Operand::Py(s), Operand::Arr(a)) => weak(a.dt, *s),
        (Operand::Py(s), Operand::Py(t)) => promote(s.dtype(), t.dtype()),
    }
}

type F2<T, O> = fn(&[T], &[T], &mut [O]);
type F1<T, O> = fn(&[T], &mut [O]);
macro_rules! k2 { ($t:ty, $o:ty, $f:expr) => { (|x, y, o| for ((o, &a), &b) in o.iter_mut().zip(x).zip(y) { *o = $f(a, b) }) as F2<$t, $o> } }
macro_rules! k1 { ($t:ty, $o:ty, $f:expr) => { (|x, o| for (o, &a) in o.iter_mut().zip(x) { *o = $f(a) }) as F1<$t, $o> } }

/// the arithmetic kernels of a dtype; None = not defined for it
trait Arith: El {
    fn bin(op: Bin) -> Option<F2<Self, Self>>;
    fn un(op: Un) -> Option<F1<Self, Self>>;
}
impl Arith for bool {
    fn bin(op: Bin) -> Option<F2<bool, bool>> {
        Some(match op {
            Bin::Add | Bin::Max | Bin::Or | Bin::Fmax => k2!(bool, bool, |a, b| a | b),
            Bin::Mul | Bin::Min | Bin::And | Bin::Fmin => k2!(bool, bool, |a, b| a & b),
            Bin::Xor => k2!(bool, bool, |a, b| a ^ b),
            _ => return None,
        })
    }
    fn un(op: Un) -> Option<F1<bool, bool>> {
        Some(match op { Un::Abs | Un::Square | Un::Floor | Un::Ceil | Un::Trunc => k1!(bool, bool, |a| a), Un::Invert => k1!(bool, bool, |a: bool| !a), _ => return None })
    }
}
macro_rules! arith_int { ($($t:ident $u:ident),*) => { $(impl Arith for $t {
    fn bin(op: Bin) -> Option<F2<$t, $t>> {
        Some(match op {
            Bin::Add => k2!($t, $t, |a: $t, b| a.wrapping_add(b)),
            Bin::Sub => k2!($t, $t, |a: $t, b| a.wrapping_sub(b)),
            Bin::Mul => k2!($t, $t, |a: $t, b| a.wrapping_mul(b)),
            Bin::FloorDiv => k2!($t, $t, |a: $t, b: $t| if b == 0 { 0 } else { let q = a.wrapping_div(b); if a.wrapping_rem(b) != 0 && (a < 0) != (b < 0) { q - 1 } else { q } }),
            Bin::Mod => k2!($t, $t, |a: $t, b: $t| if b == 0 { 0 } else { let r = a.wrapping_rem(b); if r != 0 && (r < 0) != (b < 0) { r + b } else { r } }),
            Bin::Fmod => k2!($t, $t, |a: $t, b: $t| if b == 0 { 0 } else { a.wrapping_rem(b) }),
            Bin::Pow => k2!($t, $t, |mut a: $t, b: $t| { let (mut r, mut b) = (1 as $t, b as u64); while b > 0 { if b & 1 == 1 { r = r.wrapping_mul(a); } a = a.wrapping_mul(a); b >>= 1; } r }),
            Bin::Max | Bin::Fmax => k2!($t, $t, |a: $t, b| a.max(b)),
            Bin::Min | Bin::Fmin => k2!($t, $t, |a: $t, b| a.min(b)),
            Bin::And => k2!($t, $t, |a: $t, b| a & b),
            Bin::Or => k2!($t, $t, |a: $t, b| a | b),
            Bin::Xor => k2!($t, $t, |a: $t, b| a ^ b),
            Bin::Shl => k2!($t, $t, |a: $t, b: $t| if (b as u64) < <$t>::BITS as u64 { a << b } else { 0 }),
            Bin::Shr => k2!($t, $t, |a: $t, b: $t| if (b as u64) < <$t>::BITS as u64 { a >> b } else if a < 0 { !0 } else { 0 }),
            _ => return None,
        })
    }
    fn un(op: Un) -> Option<F1<$t, $t>> {
        Some(match op {
            Un::Neg => k1!($t, $t, |a: $t| (0 as $t).wrapping_sub(a)),
            Un::Pos | Un::Floor | Un::Ceil | Un::Trunc => k1!($t, $t, |a| a),
            Un::Abs => k1!($t, $t, |a: $t| if a < 0 { (0 as $t).wrapping_sub(a) } else { a }),
            Un::Sign => k1!($t, $t, |a: $t| if a > 0 { 1 } else if a == 0 { 0 } else { !0 }),
            Un::Square => k1!($t, $t, |a: $t| a.wrapping_mul(a)),
            Un::Reciprocal => k1!($t, $t, |a: $t| if a == 0 { <$t as El>::of_f(f64::INFINITY) } else { (1 as $t).wrapping_div(a) }),
            Un::Invert => k1!($t, $t, |a: $t| !a),
            _ => return None,
        })
    }
})* } }
#[allow(unused_comparisons)]
mod ints { use super::*; arith_int!(u8 u8, i32 u32, u32 u32, i64 u64); }

macro_rules! arith_float { ($($t:ident)*) => { $(impl Arith for $t {
    fn bin(op: Bin) -> Option<F2<$t, $t>> {
        // exact remainder by one fused step while the quotient is small; the C library handles the rest
        fn rem(x: &[$t], y: &[$t], o: &mut [$t]) {
            const BIG: $t = (1u64 << (<$t>::MANTISSA_DIGITS - 1)) as $t;
            let mut ok = true;
            for ((o, &a), &b) in o.iter_mut().zip(x).zip(y) {
                let q = (a / b).trunc();
                ok &= q.abs() < BIG && b.abs() < <$t>::MAX;
                let r = q.mul_add(-b, a);
                // a quotient rounded up to the next integer leaves r just past zero on the other side
                let r = if r * a < 0.0 || (r != 0.0 && (r < 0.0) != (a < 0.0)) { r + b.abs().copysign(a) } else { r };
                *o = r.copysign(a);
            }
            if !ok { for ((o, &a), &b) in o.iter_mut().zip(x).zip(y) { *o = a % b; } }
        }
        #[inline(always)]
        fn py_mod(m: $t, b: $t) -> $t { if m == 0.0 { (0.0 as $t).copysign(b) } else if (b < 0.0) != (m < 0.0) { m + b } else { m } }
        fn fdiv(a: $t, b: $t) -> $t {
            if b == 0.0 { return a / b; }
            let m = a % b;
            let mut d = (a - m) / b;
            if m != 0.0 && (b < 0.0) != (m < 0.0) { d -= 1.0; }
            if d == 0.0 { return (0.0 as $t).copysign(a / b); }
            let f = d.floor();
            if d - f > 0.5 { f + 1.0 } else { f }
        }
        Some(match op {
            Bin::Add => k2!($t, $t, |a: $t, b| a + b),
            Bin::Sub => k2!($t, $t, |a: $t, b| a - b),
            Bin::Mul => k2!($t, $t, |a: $t, b| a * b),
            Bin::Div => k2!($t, $t, |a: $t, b| a / b),
            Bin::FloorDiv => k2!($t, $t, fdiv),
            Bin::Fmod => rem,
            Bin::Mod => |x, y, o| { rem(x, y, o); for (o, &b) in o.iter_mut().zip(y) { *o = py_mod(*o, b); } },
            Bin::Pow => |x, y, o| {
                // one exponent for the whole block is the normal case; these agree with pow() exactly
                let e = y.first().copied().unwrap_or(0.0);
                let same = y.iter().all(|&b| b == e);
                if same && e == 2.0 { for (o, &a) in o.iter_mut().zip(x) { *o = a * a; } }
                else if same && e == 1.0 { o.copy_from_slice(x) }
                else { for ((o, &a), &b) in o.iter_mut().zip(x).zip(y) { *o = a.powf(b); } }
            },
            Bin::Max => k2!($t, $t, |a: $t, b| if a >= b || a.is_nan() { a } else { b }),
            Bin::Min => k2!($t, $t, |a: $t, b| if a <= b || a.is_nan() { a } else { b }),
            Bin::Fmax => k2!($t, $t, |a: $t, b: $t| if a >= b || b.is_nan() { a } else { b }),
            Bin::Fmin => k2!($t, $t, |a: $t, b: $t| if a <= b || b.is_nan() { a } else { b }),
            Bin::Hypot => |x, y, o| {
                let mut ok = true;
                for ((o, &a), &b) in o.iter_mut().zip(x).zip(y) {
                    let s = (a as f64).mul_add(a as f64, b as f64 * b as f64);
                    ok &= s < 1e300 && (s > 1e-280 || s == 0.0 && a == 0.0 && b == 0.0);
                    *o = s.sqrt() as $t;
                }
                if !ok { for ((o, &a), &b) in o.iter_mut().zip(x).zip(y) { *o = a.hypot(b); } }
            },
            Bin::Atan2 => k2!($t, $t, |a: $t, b| a.atan2(b)),
            Bin::LogAddExp => k2!($t, $t, |a: $t, b: $t| if a == b { a + std::$t::consts::LN_2 } else { let d = a - b; if d > 0.0 { a + (-d).exp().ln_1p() } else if d <= 0.0 { b + d.exp().ln_1p() } else { d } }),
            Bin::Copysign => k2!($t, $t, |a: $t, b| a.copysign(b)),
            _ => return None,
        })
    }
    fn un(op: Un) -> Option<F1<$t, $t>> {
        Some(match op {
            Un::Neg => k1!($t, $t, |a: $t| -a),
            Un::Pos => k1!($t, $t, |a| a),
            Un::Abs => k1!($t, $t, |a: $t| a.abs()),
            Un::Sign => k1!($t, $t, |a: $t| if a > 0.0 { 1.0 } else if a < 0.0 { -1.0 } else { a + 0.0 }),
            Un::Square => k1!($t, $t, |a: $t| a * a),
            Un::Reciprocal => k1!($t, $t, |a: $t| 1.0 / a),
            Un::Floor => k1!($t, $t, |a: $t| a.floor()),
            Un::Ceil => k1!($t, $t, |a: $t| a.ceil()),
            Un::Trunc => k1!($t, $t, |a: $t| a.trunc()),
            Un::Rint => k1!($t, $t, |a: $t| a.round_ties_even()),
            Un::Sqrt => k1!($t, $t, |a: $t| a.sqrt()),
            Un::Cbrt => k1!($t, $t, |a: $t| a.cbrt()),
            Un::Exp => fmath::exp::<$t>,
            Un::Exp2 => k1!($t, $t, |a: $t| a.exp2()),
            Un::Expm1 => k1!($t, $t, |a: $t| a.exp_m1()),
            Un::Log => k1!($t, $t, |a: $t| a.ln()),
            Un::Log2 => k1!($t, $t, |a: $t| a.log2()),
            Un::Log10 => k1!($t, $t, |a: $t| a.log10()),
            Un::Log1p => k1!($t, $t, |a: $t| a.ln_1p()),
            Un::Sin => fmath::sin::<$t>,
            Un::Cos => fmath::cos::<$t>,
            Un::Tan => k1!($t, $t, |a: $t| fmath::tan1(a as f64) as $t),
            Un::Asin => k1!($t, $t, |a: $t| a.asin()),
            Un::Acos => k1!($t, $t, |a: $t| a.acos()),
            Un::Atan => k1!($t, $t, |a: $t| a.atan()),
            Un::Sinh => k1!($t, $t, |a: $t| a.sinh()),
            Un::Cosh => k1!($t, $t, |a: $t| a.cosh()),
            Un::Tanh => k1!($t, $t, |a: $t| a.tanh()),
            Un::Asinh => k1!($t, $t, |a: $t| a.asinh()),
            Un::Acosh => k1!($t, $t, |a: $t| a.acosh()),
            Un::Atanh => k1!($t, $t, |a: $t| a.abs().atanh().copysign(a)) /* std's formula loses digits near -1 */,
            Un::Radians => k1!($t, $t, |a: $t| a * (std::$t::consts::PI / 180.0)),
            Un::Degrees => k1!($t, $t, |a: $t| a * (180.0 / std::$t::consts::PI)),
            Un::Invert | Un::IsNan | Un::IsInf | Un::IsFinite | Un::Not => return None,
        })
    }
})* } }
arith_float!(f32 f64);

fn compare<T: El>(op: Bin) -> F2<T, bool> {
    match op {
        Bin::Lt => k2!(T, bool, |a: T, b: T| a < b),
        Bin::Le => k2!(T, bool, |a: T, b: T| a <= b),
        Bin::Gt => k2!(T, bool, |a: T, b: T| a > b),
        Bin::Ge => k2!(T, bool, |a: T, b: T| a >= b),
        Bin::Eq => k2!(T, bool, |a: T, b: T| a == b),
        _ => k2!(T, bool, |a: T, b: T| a != b),
    }
}

/// loop dtype and result dtype
fn bin_types(op: Bin, a: &Operand, b: &Operand) -> (DType, DType) {
    use Bin::*;
    let c = result_type(a, b);
    let float = if c.is_float() { c } else { DType::F64 };
    match op {
        Div | Hypot | Atan2 | LogAddExp | Copysign => (float, float),
        LogicalAnd | LogicalOr | LogicalXor => (DType::Bool, DType::Bool),
        Lt | Le | Gt | Ge | Eq | Ne => {
            // a Python int beyond the array's range still compares by value
            let wide = |s: &Operand| matches!(s, Operand::Py(Scalar::Int(i)) if !fits(*i, c));
            (if wide(a) || wide(b) { DType::I64 } else { c }, DType::Bool)
        }
        FloorDiv | Mod | Fmod | Pow | Shl | Shr if c == DType::Bool => (DType::I64, DType::I64),
        _ => (c, c),
    }
}
fn run_bin(op: Bin, a: &Operand, b: &Operand, lt: DType, out: &Array) -> Res<()> {
    use Bin::*;
    // `x ** 0.5` with a Python exponent is sqrt in numpy, which differs from pow() in the last bit
    if let (Pow, Operand::Arr(x), Operand::Py(e)) = (op, a, b) {
        if lt.is_float() {
            if e.f64() == 0.5 { return run_un(Un::Sqrt, x, lt, out); }
            if e.f64() == -1.0 { return run_un(Un::Reciprocal, x, lt, out); }
        }
    }
    let logical = matches!(op, LogicalAnd | LogicalOr | LogicalXor);
    // arrays stay in their own dtype and are converted block by block
    let get = |x: &Operand| match x {
        Operand::Arr(a) => Ok((*a).clone()),
        Operand::Py(s) if logical => Ok(Array::scalar(s.f64() != 0.0)),
        _ => x.array_as(lt),
    };
    let (x, y) = (get(a)?, get(b)?);
    if op == Pow && !lt.is_float() && out.size() > 0 && by_dt!(y.dt, T => y.to_vec::<T>().iter().any(|v| v.f() < 0.0)) { bail!("ValueError: Integers to negative integer powers are not allowed; make the base a float") }
    let op = match op { LogicalAnd => And, LogicalOr => Or, LogicalXor => Xor, o => o };
    let grain = if matches!(op, Pow | Atan2 | LogAddExp | FloorDiv | Mod | Fmod) { COSTLY } else { CHEAP };
    by_dt!(lt, T => match op {
        Lt | Le | Gt | Ge | Eq | Ne => map2::<T, T, bool>(&x, &y, out, grain, &compare::<T>(op)),
        _ => match T::bin(op) {
            Some(f) => map2::<T, T, T>(&x, &y, out, grain, &f),
            None if op == Sub => bail!("TypeError: numpy boolean subtract, the `-` operator, is not supported, use the bitwise_xor, the `^` operator, or the logical_xor function instead."),
            None => bail!("TypeError: '{op:?}' is not supported for {} arrays", lt.name()),
        },
    });
    Ok(())
}
/// `a op b` into a new array.
pub fn binary<'a, 'b>(op: Bin, a: impl Into<Operand<'a>>, b: impl Into<Operand<'b>>) -> Res<Array> {
    let (a, b) = (a.into(), b.into());
    let (lt, ot) = bin_types(op, &a, &b);
    let out = Array::zeros(&broadcast_shape(a.shape(), b.shape())?, ot)?;
    run_bin(op, &a, &b, lt, &out)?;
    Ok(out)
}
fn check_cast(op: &dyn std::fmt::Debug, from: DType, to: DType) -> Res<()> {
    let kind = |d| match d { DType::Bool => 0, DType::U8 | DType::U32 => 1, DType::I32 | DType::I64 => 2, _ => 3 };
    if kind(from) > kind(to) { bail!("TypeError: Cannot cast '{op:?}' output from dtype('{}') to dtype('{}') in place; write a = a op b, or make the array a wider type first", from.name(), to.name()) }
    Ok(())
}
/// `a op b` stored into `out` (also `a += b` with `out` = `a`): seen by every view of that memory, dtype of `out` kept.
pub fn binary_out<'a, 'b>(op: Bin, a: impl Into<Operand<'a>>, b: impl Into<Operand<'b>>, out: &Array) -> Res<()> {
    let (a, b) = (a.into(), b.into());
    out.check_write()?;
    let shape = broadcast_shape(a.shape(), b.shape())?;
    if shape != out.shape { bail!("ValueError: non-broadcastable output operand with shape {} doesn't match the broadcast shape {}", tup(&out.shape), tup(&shape)) }
    let (lt, ot) = bin_types(op, &a, &b);
    check_cast(&op, ot, out.dt)?;
    run_bin(op, &a, &b, lt, out)
}

fn un_types(op: Un, d: DType) -> Res<(DType, DType)> {
    use Un::*;
    Ok(match op {
        IsNan | IsInf | IsFinite => (if d.is_float() { d } else { DType::F64 }, DType::Bool),
        Not => (DType::Bool, DType::Bool),
        Neg | Pos | Sign if d == DType::Bool => bail!("TypeError: '{op:?}' is not supported for bool arrays; use ~ or logical_not"),
        Invert if d.is_float() => bail!("TypeError: ufunc 'invert' not supported for float arrays"),
        Neg | Pos | Abs | Sign | Square | Reciprocal | Floor | Ceil | Trunc | Invert => (d, d),
        _ if d.is_float() => (d, d),
        _ => (DType::F64, DType::F64),
    })
}
fn run_un(op: Un, a: &Array, lt: DType, out: &Array) -> Res<()> {
    use Un::*;
    let grain = if matches!(op, Neg | Pos | Abs | Sign | Square | Reciprocal | Floor | Ceil | Trunc | Rint | Invert | Sqrt | Radians | Degrees | IsNan | IsInf | IsFinite | Not) { CHEAP } else { COSTLY };
    by_dt!(lt, T => match op {
        IsNan => map1::<T, bool>(a, out, grain, &k1!(T, bool, |x: T| x.f().is_nan())),
        IsInf => map1::<T, bool>(a, out, grain, &k1!(T, bool, |x: T| x.f().is_infinite())),
        IsFinite => map1::<T, bool>(a, out, grain, &k1!(T, bool, |x: T| x.f().is_finite())),
        Not => map1::<bool, bool>(a, out, grain, &k1!(bool, bool, |x: bool| !x)),
        _ => match T::un(op) {
            Some(f) => map1::<T, T>(a, out, grain, &f),
            None => bail!("TypeError: '{op:?}' is not supported for {} arrays", lt.name()),
        },
    });
    Ok(())
}
/// `op(a)` into a new array. Integers become f64 where the result is not an integer.
pub fn unary(op: Un, a: &Array) -> Res<Array> {
    let (lt, ot) = un_types(op, a.dt)?;
    let out = Array::zeros(&a.shape, ot)?;
    run_un(op, a, lt, &out)?;
    Ok(out)
}
/// `op(a, out=out)`.
pub fn unary_out(op: Un, a: &Array, out: &Array) -> Res<()> {
    out.check_write()?;
    let (lt, ot) = un_types(op, a.dt)?;
    check_cast(&op, ot, out.dt)?;
    if broadcast_shape(&a.shape, &out.shape)? != out.shape { bail!("ValueError: output shape {} does not fit input shape {}", tup(&out.shape), tup(&a.shape)) }
    run_un(op, a, lt, out)
}
/// `np.where(c, a, b)`.
pub fn where_<'a, 'b>(c: &Array, a: impl Into<Operand<'a>>, b: impl Into<Operand<'b>>) -> Res<Array> {
    let (a, b) = (a.into(), b.into());
    let dt = result_type(&a, &b);
    let out = Array::zeros(&broadcast_shape(&c.shape, &broadcast_shape(a.shape(), b.shape())?)?, dt)?;
    let get = |x: &Operand| match x { Operand::Arr(a) => Ok((*a).clone()), _ => x.array_as(dt) };
    let (x, y) = (get(&a)?, get(&b)?);
    by_dt!(dt, T => select::<T>(c, &x, &y, &out));
    Ok(out)
}
/// `np.clip(a, lo, hi)`; None leaves that side open.
pub fn clip(a: &Array, lo: Option<Operand>, hi: Option<Operand>) -> Res<Array> {
    match (lo, hi) {
        (Some(l), Some(h)) => {
            let t = binary(Bin::Max, a, l)?;
            let (lt, _) = bin_types(Bin::Min, &(&t).into(), &h);
            if lt == t.dt && broadcast_shape(&t.shape, h.shape())? == t.shape { binary_out(Bin::Min, &t, h, &t)?; Ok(t) } else { binary(Bin::Min, &t, h) }
        }
        (Some(l), None) => binary(Bin::Max, a, l),
        (None, Some(h)) => binary(Bin::Min, a, h),
        (None, None) => Ok(a.copy()),
    }
}
/// `np.round(a, decimals)`, halves to even.
pub fn round(a: &Array, decimals: i32) -> Res<Array> {
    if !a.dt.is_float() && decimals >= 0 { return Ok(a.copy()); }
    if decimals == 0 { return unary(Un::Rint, a); }
    let p = 10f64.powi(decimals.unsigned_abs().min(308) as i32);
    let (first, last) = if decimals > 0 { (Bin::Mul, Bin::Div) } else { (Bin::Div, Bin::Mul) };
    let t = binary(first, a, p)?;
    unary_out(Un::Rint, &t, &t)?;
    binary_out(last, &t, p, &t)?;
    t.as_type(a.dt)
}
/// `np.modf(a)`: fractional and whole parts.
pub fn modf(a: &Array) -> Res<(Array, Array)> {
    let a = a.as_type(if a.dt.is_float() { a.dt } else { DType::F64 })?;
    let whole = unary(Un::Trunc, &a)?;
    let frac = where_(&unary(Un::IsInf, &a)?, 0.0, &binary(Bin::Sub, &a, &whole)?)?;
    Ok((binary(Bin::Copysign, &frac, &a)?, whole))
}
/// `np.isclose(a, b, rtol, atol)`; NaN is close to nothing.
pub fn isclose<'a, 'b>(a: impl Into<Operand<'a>>, b: impl Into<Operand<'b>>, rtol: f64, atol: f64) -> Res<Array> {
    let (a, b) = (a.into().array_as(DType::F64)?, b.into().array_as(DType::F64)?);
    let out = Array::zeros(&broadcast_shape(&a.shape, &b.shape)?, DType::Bool)?;
    map2::<f64, f64, bool>(&a, &b, &out, CHEAP, &|x, y, o| for ((o, &a), &b) in o.iter_mut().zip(x).zip(y) { *o = a == b || b.is_finite() && (a - b).abs() <= atol + rtol * b.abs() });
    Ok(out)
}
/// `np.allclose`.
pub fn allclose<'a, 'b>(a: impl Into<Operand<'a>>, b: impl Into<Operand<'b>>, rtol: f64, atol: f64) -> Res<bool> { isclose(a, b, rtol, atol)?.all(None, false)?.truth() }
