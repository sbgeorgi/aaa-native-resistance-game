//! Complex scalars: enough for `np.exp(1j * a)`; arrays of them are the np crate's business.
use crate::{fmt::float_repr, value::*};

/// A complex number, as `2j` makes it: real and imaginary part. Reach it with `Value::as_host::<Complex>()`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Complex(pub f64, pub f64);
impl Complex {
    /// the number itself, or a real one
    pub fn of(v: &Value) -> Option<Complex> { v.as_host::<Complex>().copied().or_else(|| v.as_f64().map(|f| Complex(f, 0.0))) }
}
impl Host for Complex {
    fn type_name(&self) -> &str { "complex" }
    fn repr(&self) -> String {
        let t = |f: f64| { let s = float_repr(f); s.strip_suffix(".0").map(String::from).unwrap_or(s) };
        if self.0 == 0.0 && self.0.is_sign_positive() { return format!("{}j", t(self.1)); }
        format!("({}{}{}j)", t(self.0), if self.1.is_sign_negative() && !self.1.is_nan() { "" } else { "+" }, t(self.1))
    }
    fn dir(&self) -> Vec<&str> { vec!["real", "imag", "conjugate", "__abs__"] }
    fn truth(&self) -> Res<bool> { Ok(self.0 != 0.0 || self.1 != 0.0) }
    fn hash_key(&self) -> Option<u64> { Some(self.0.to_bits() ^ self.1.to_bits().rotate_left(32)) }
    fn getattr(&self, _: &Value, _: &mut Vm, n: &str) -> Res<Value> {
        let Complex(re, im) = *self;
        Ok(match n {
            "real" => Value::Float(re), "imag" => Value::Float(im),
            "conjugate" => Value::native(n, move |_, _| Ok(Value::host(Complex(re, -im)))),
            "__abs__" => Value::native(n, move |_, _| Ok(Value::Float(re.hypot(im)))),
            _ => return Err(self.no_attr(n)),
        })
    }
    fn unop(&self, me: &Value, _: &mut Vm, op: UnOp) -> Res<Value> { match op { UnOp::Neg => Ok(Value::host(Complex(-self.0, -self.1))), UnOp::Pos => Ok(me.clone()), _ => raise!("TypeError", "bad operand type for unary ~: 'complex'") } }
    fn binop(&self, _: &Value, _: &mut Vm, op: Op, o: &Value, swapped: bool) -> Res<Option<Value>> {
        let Some(o) = Complex::of(o) else { return Ok(None) };
        let (a, b) = if swapped { (o, *self) } else { (*self, o) };
        Ok(Some(Value::host(match op {
            Op::Add => Complex(a.0 + b.0, a.1 + b.1), Op::Sub => Complex(a.0 - b.0, a.1 - b.1), Op::Mul => Complex(a.0 * b.0 - a.1 * b.1, a.0 * b.1 + a.1 * b.0),
            Op::Div => { let d = b.0 * b.0 + b.1 * b.1; if d == 0.0 { raise!("ZeroDivisionError", "complex division by zero"); } Complex((a.0 * b.0 + a.1 * b.1) / d, (a.1 * b.0 - a.0 * b.1) / d) }
            Op::Eq => return Ok(Some(Value::Bool(a == b))), Op::Ne => return Ok(Some(Value::Bool(a != b))),
            _ => return Ok(None),
        })))
    }
}
