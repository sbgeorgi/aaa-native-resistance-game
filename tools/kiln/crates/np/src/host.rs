//! The values scripts hold: arrays, numpy scalars, complex arrays, dtypes and ufuncs.
use crate::{convert::*, funcs};
use nd::{binary, binary_out, unary, Array, Bin, DType, Ix, Operand, Scalar, Un};
use script::{Args, Complex, Exc, Host, Op, Res, UnOp, Value, Vm};

/// `numpy.ndarray`.
pub struct Nd(pub Array);
/// A numpy scalar such as `np.float32(3)` or `a.sum()`: one number with a strong dtype.
pub struct Num { pub dt: DType, pub s: Scalar }
impl Num { pub(crate) fn array(&self) -> Res<Array> { Ok(Operand::Py(self.s).array_as(self.dt)?) } }
/// An array of complex numbers as real and imaginary part, for `np.angle(np.exp(1j * a))`.
pub struct Cx { pub re: Array, pub im: Array }
/// `a.dtype`.
pub struct DTypeObj(pub DType);

/// Runs a function of this crate: counts its work and gives AxisError and LinAlgError their classes.
pub(crate) fn run(vm: &mut Vm, f: funcs::F, args: Args) -> Res<Value> {
    let n: usize = args.pos.iter().filter_map(|v| v.as_host::<Nd>()).map(|a| a.0.size()).sum();
    vm.tick(1 + n as u64 / 1024)?;
    f(vm, args).map_err(|e| classed(vm, e))
}
/// numpy's own exception types live in the module `numpy.exceptions`, which only a script can define
fn classed(vm: &mut Vm, e: Exc) -> Exc {
    let Some((kind, msg)) = e.0.msg.split_once(": ").filter(|k| &*e.0.kind == "RuntimeError" && matches!(k.0, "AxisError" | "LinAlgError")) else { return e };
    let mut make = || { let m = vm.run_source("numpy.lookup", "<numpy>", "from numpy.exceptions import AxisError, LinAlgError")?; let c = m.get(kind).unwrap_or_default(); vm.call(&c, vec![Value::str(msg)]) };
    match make() { Ok(v) => { let mut x = Exc::new(kind, msg); x.0.value = Some(v); x } Err(_) => Exc::new("ValueError", msg) }
}
/// `me.name` as a callable
fn bound(me: &Value, name: &str, f: funcs::F) -> Value {
    let me = me.clone();
    Value::native(name, move |vm, mut a| { a.pos.insert(0, me.clone()); run(vm, f, a) })
}
const ATTRS: [&str; 10] = ["T", "shape", "ndim", "size", "dtype", "itemsize", "nbytes", "real", "imag", "strides"];
fn attr(me: &Value, a: &Array, name: &str) -> Res<Option<Value>> {
    let ints = |s: &[usize]| Value::tuple(s.iter().map(|n| Value::from(*n)).collect());
    Ok(Some(match name {
        "shape" => ints(a.shape()), "ndim" => a.ndim().into(), "size" => a.size().into(), "dtype" => Value::host(DTypeObj(a.dtype())),
        "T" => if a.ndim() < 2 { me.clone() } else { array_value(a.t()) },
        "itemsize" => a.dtype().size().into(), "nbytes" => (a.size() * a.dtype().size()).into(), "real" => me.clone(),
        "imag" => array_value(Array::zeros(a.shape(), a.dtype())?), "strides" => Value::tuple(a.strides().iter().map(|s| Value::Int(*s as i64 * a.dtype().size() as i64)).collect()),
        _ => return Ok(funcs::method(name).map(|f| bound(me, name, f))),
    }))
}
fn bin(op: Op) -> Option<Bin> {
    Some(match op {
        Op::Add => Bin::Add, Op::Sub => Bin::Sub, Op::Mul => Bin::Mul, Op::Div => Bin::Div, Op::FloorDiv => Bin::FloorDiv, Op::Mod => Bin::Mod, Op::Pow => Bin::Pow,
        Op::And => Bin::And, Op::Or => Bin::Or, Op::Xor => Bin::Xor, Op::Shl => Bin::Shl, Op::Shr => Bin::Shr,
        Op::Lt => Bin::Lt, Op::Le => Bin::Le, Op::Gt => Bin::Gt, Op::Ge => Bin::Ge, Op::Eq => Bin::Eq, Op::Ne => Bin::Ne, _ => return None,
    })
}
/// what an array operator takes as its other side; anything else gets the chance to handle the operator itself
fn operand(vm: &mut Vm, v: &Value) -> Res<Option<In>> {
    Ok(match v {
        Value::Float(_) | Value::Int(_) | Value::Bool(_) | Value::List(_) | Value::Tuple(_) | Value::Range(_) => Some(input(vm, v)?),
        Value::Host(_) if v.as_host::<Nd>().is_some() || v.as_host::<Num>().is_some() => Some(input(vm, v)?),
        _ => None,
    })
}
fn op2(vm: &mut Vm, op: Op, me: &Value, o: &Value, swapped: bool) -> Res<Option<Value>> {
    if o.as_host::<Cx>().is_some() || o.as_host::<Complex>().is_some() { return complex2(vm, op, me, o, swapped); }
    let (Some(a), Some(b)) = (operand(vm, me)?, operand(vm, o)?) else { return Ok(None) };
    let (a, b) = if swapped { (b, a) } else { (a, b) };
    let r = if let Some(r) = short(op, &a, &b) { r } else if op == Op::MatMul { nd::matmul(&a.arr()?, &b.arr()?)? } else { let Some(k) = bin(op) else { return Ok(None) }; binary(k, a.op(), b.op())? };
    vm.tick(1 + r.size() as u64 / 1024)?;
    Ok(Some(value(r)))
}

/// The operators scripts run most, on float64 arrays up to 1 MB: skips nd's general set-up and the zeroing of the result.
fn short(op: Op, a: &In, b: &In) -> Option<Array> {
    match op {
        Op::Add => each(a, b, |a, b| a + b),
        Op::Sub => each(a, b, |a, b| a - b),
        Op::Mul => each(a, b, |a, b| a * b),
        Op::Div => each(a, b, |a, b| a / b),
        Op::Pow if matches!(b, In::S(Scalar::Int(2) | Scalar::Float(2.0))) => each(a, b, |a, _| a * a),
        _ => None,
    }
}
/// f over two float64 arrays of one shape, or an array and a Python number; None when they are anything else
pub(crate) fn each(a: &In, b: &In, f: impl Fn(f64, f64) -> f64) -> Option<Array> {
    let ok = |a: &Array| a.dtype() == DType::F64 && a.ndim() > 0 && a.size() <= 1 << 17; // up to there one thread wins
    // SAFETY: nothing writes to the arrays while the slices live
    let (v, like): (Vec<f64>, _) = match (a, b) {
        (In::A(a), In::A(b)) if ok(a) && a.shape() == b.shape() => (unsafe { a.as_slice::<f64>()?.iter().zip(b.as_slice::<f64>()?).map(|(a, b)| f(*a, *b)).collect() }, a),
        (In::A(a), In::S(s)) if ok(a) => { let s = s.f64(); (unsafe { a.as_slice::<f64>()?.iter().map(|a| f(*a, s)).collect() }, a) }
        (In::S(s), In::A(b)) if ok(b) => { let s = s.f64(); (unsafe { b.as_slice::<f64>()?.iter().map(|b| f(s, *b)).collect() }, b) }
        _ => return None,
    };
    Array::from_vec(v, like.shape()).ok()
}

impl Host for Nd {
    fn type_name(&self) -> &str { "ndarray" }
    fn repr(&self) -> String {
        if self.0.ndim() > 0 { return format!("{:?}", self.0); }
        // array(5.) is array([5.]) without the brackets
        self.0.reshape(&[1]).map(|a| format!("{a:?}").replace(['[', ']'], "")).unwrap_or_default()
    }
    fn str(&self) -> String { self.0.to_string() }
    fn dir(&self) -> Vec<&str> { ATTRS.into_iter().chain(["flat"]).chain(funcs::METHODS.iter().map(|m| m.0)).collect() }
    fn getattr(&self, me: &Value, _: &mut Vm, name: &str) -> Res<Value> {
        if name == "flat" {
            // a copy is read-only: writing through it would be lost
            let r = self.0.ravel();
            return Ok(array_value(if r.may_share_memory(&self.0) || r.size() == 0 { r } else { let n = [r.size()]; r.broadcast_to(&n)? }));
        }
        match attr(me, &self.0, name)? { Some(v) => Ok(v), None => Err(self.no_attr(name)) }
    }
    fn method(&self, me: &Value, vm: &mut Vm, name: &str, mut args: Args) -> Res<Value> {
        match funcs::method(name) { Some(f) => { args.pos.insert(0, me.clone()); run(vm, f, args) } None => { let f = self.getattr(me, vm, name)?; vm.call(&f, args) } }
    }
    fn setattr(&self, _: &Value, _: &mut Vm, name: &str, _: Value) -> Res<()> { raise!("AttributeError", "'{name}' of an ndarray cannot be set{}", if name == "shape" { "; use a = a.reshape(...)" } else { "" }) }
    fn index(&self, _: &Value, vm: &mut Vm, k: &Value) -> Res<Value> {
        let a = &self.0;
        // one element by integers: no view needed
        let one = match k {
            Value::Int(i) if a.ndim() == 1 => flat(a.shape(), std::iter::once(*i)),
            Value::Tuple(t) if t.len() == a.ndim() && t.iter().all(|k| matches!(k, Value::Int(_))) => flat(a.shape(), t.iter().map(|k| k.as_i64().unwrap_or(0))),
            _ => None,
        };
        if let Some(s) = one.and_then(|i| a.at(i)) { return Ok(Value::host(Num { dt: a.dtype(), s })); }
        let key = key(vm, k)?;
        let r = a.get(&key)?;
        vm.tick(1 + if key.iter().any(|k| matches!(k, Ix::Arr(_))) { r.size() as u64 / 1024 } else { 0 })?;
        Ok(if key.iter().any(|k| matches!(k, Ix::Ellipsis)) { array_value(r) } else { value(r) })
    }
    fn set_index(&self, _: &Value, vm: &mut Vm, k: &Value, v: Value) -> Res<()> {
        let (k, v) = (key(vm, k)?, input(vm, &v)?);
        if let In::S(s) = &v { fits(*s, self.0.dtype())?; }
        vm.tick(1 + self.0.size() as u64 / 4096)?;
        Ok(self.0.set(&k, v.op())?)
    }
    fn binop(&self, me: &Value, vm: &mut Vm, op: Op, o: &Value, swapped: bool) -> Res<Option<Value>> {
        // no number equals None or a text, element by element
        if let (Op::Eq | Op::Ne, Value::None | Value::Str(_)) = (op, o) { return Ok(Some(array_value(nd::full(self.0.shape(), op == Op::Ne, None)?))); }
        op2(vm, op, me, o, swapped)
    }
    fn inplace(&self, me: &Value, vm: &mut Vm, op: Op, o: &Value) -> Res<Option<Value>> {
        if op == Op::MatMul { let r = nd::matmul(&self.0, &to_array(vm, o)?)?; self.0.assign(&r)?; return Ok(Some(me.clone())); }
        let (Some(k), Some(b)) = (bin(op), operand(vm, o)?) else { return Ok(None) };
        vm.tick(1 + self.0.size() as u64 / 1024)?;
        binary_out(k, &self.0, b.op(), &self.0)?;
        Ok(Some(me.clone()))
    }
    fn unop(&self, _: &Value, vm: &mut Vm, op: UnOp) -> Res<Value> { vm.tick(1 + self.0.size() as u64 / 1024)?; Ok(value(unary(un(op), &self.0)?)) }
    fn len(&self) -> Res<usize> { Ok(self.0.len0()?) }
    fn iter(&self, _: &Value, _: &mut Vm) -> Res<Value> {
        if self.0.ndim() == 0 { raise!("TypeError", "iteration over a 0-d array"); }
        let (a, n, mut i) = (self.0.clone(), self.0.len0()?, 0);
        Ok(Value::iter(move |_| {
            if i == n { return Ok(None); }
            i += 1;
            Ok(Some(if a.ndim() == 1 { Value::host(Num { dt: a.dtype(), s: a.at(i - 1).expect("below the length") }) } else { value(a.get(&[Ix::Int(i as i64 - 1)])?) }))
        }))
    }
    fn contains(&self, _: &Value, vm: &mut Vm, v: &Value) -> Res<bool> { let v = input(vm, v)?; Ok(binary(Bin::Eq, &self.0, v.op())?.any(None, false)?.truth()?) }
    fn truth(&self) -> Res<bool> { Ok(self.0.truth()?) }
    fn scalar(&self) -> Option<Value> { if self.0.size() == 1 { self.0.item().ok().map(scalar_value) } else { None } }
    fn format(&self, spec: &str) -> Option<Res<String>> {
        if self.0.ndim() == 0 { return None; }
        Some(if spec.is_empty() { Ok(self.str()) } else { Err(Exc::new("TypeError", "unsupported format string passed to numpy.ndarray.__format__; format the elements one by one")) })
    }
}
fn un(op: UnOp) -> Un { match op { UnOp::Neg => Un::Neg, UnOp::Pos => Un::Pos, _ => Un::Invert } }
/// the element number of an index within bounds
fn flat(shape: &[usize], ix: impl Iterator<Item = i64>) -> Option<usize> {
    let mut at = 0;
    for (i, &n) in ix.zip(shape) {
        let i = if i < 0 { i + n as i64 } else { i };
        if i < 0 || i >= n as i64 { return None; }
        at = at * n + i as usize;
    }
    Some(at)
}

impl Num {
    /// both sides float64 or Python numbers, or int64 where nothing can overflow: the plain operation, as numpy does it
    fn quick(&self, op: Op, o: &Value, swapped: bool) -> Option<Value> {
        let (dt, s) = match plain(o) { Some(s) => (None, s), None => { let n = o.as_host::<Num>()?; (Some(n.dt), n.s) } };
        if self.dt == DType::F64 && (dt.is_none() || dt == Some(DType::F64)) {
            let (a, b) = if swapped { (s.f64(), self.s.f64()) } else { (self.s.f64(), s.f64()) };
            let f = |x: f64| Some(Value::host(Num { dt: DType::F64, s: Scalar::Float(x) }));
            return match op { Op::Add => f(a + b), Op::Sub => f(a - b), Op::Mul => f(a * b), Op::Div => f(a / b), Op::Lt => truth(a < b), Op::Le => truth(a <= b), Op::Gt => truth(a > b), Op::Ge => truth(a >= b), Op::Eq => truth(a == b), Op::Ne => truth(a != b), _ => None };
        }
        let (Scalar::Int(x), Scalar::Int(y), DType::I64, None | Some(DType::I64)) = (self.s, s, self.dt, dt) else { return None };
        let (a, b) = if swapped { (y, x) } else { (x, y) };
        let i = |x: Option<i64>| x.map(|x| Value::host(Num { dt: DType::I64, s: Scalar::Int(x) }));
        match op { Op::Add => i(a.checked_add(b)), Op::Sub => i(a.checked_sub(b)), Op::Mul => i(a.checked_mul(b)), Op::Lt => truth(a < b), Op::Le => truth(a <= b), Op::Gt => truth(a > b), Op::Ge => truth(a >= b), Op::Eq => truth(a == b), Op::Ne => truth(a != b), _ => None }
    }
}
fn truth(b: bool) -> Option<Value> { Some(Value::host(Num { dt: DType::Bool, s: Scalar::Bool(b) })) }
impl Host for Num {
    /// float64 calls itself float: numpy's float64 is a subclass, and scripts test `isinstance(x, (int, float))`
    fn type_name(&self) -> &str { if self.dt == DType::F64 { "float" } else { self.dt.name() } }
    fn repr(&self) -> String { self.array().map(|a| format!("{a:?}")).unwrap_or_default() }
    fn str(&self) -> String { self.array().map(|a| a.to_string()).unwrap_or_default() }
    fn dir(&self) -> Vec<&str> { ATTRS.into_iter().chain(funcs::METHODS.iter().map(|m| m.0)).collect() }
    fn getattr(&self, me: &Value, vm: &mut Vm, name: &str) -> Res<Value> {
        match name {
            "__len__" | "__iter__" => return Err(self.no_attr(name)),
            "T" | "real" => return Ok(me.clone()),
            "imag" => return Ok(Value::host(Num { dt: self.dt, s: Scalar::Int(0) })),
            "is_integer" | "as_integer_ratio" | "hex" | "bit_length" => return vm.getattr(&scalar_value(self.s), script::Sym::new(name)),
            _ => {}
        }
        match attr(me, &self.array()?, name)? { Some(v) => Ok(v), None => Err(self.no_attr(name)) }
    }
    fn index(&self, me: &Value, vm: &mut Vm, k: &Value) -> Res<Value> {
        match key(vm, k)?.as_slice() {
            [] => Ok(me.clone()),
            k if k.iter().all(|k| matches!(k, Ix::New | Ix::Ellipsis)) => Ok(array_value(self.array()?.get(k)?)),
            _ => raise!("IndexError", "invalid index to scalar variable: this is one number, not an array"),
        }
    }
    fn binop(&self, me: &Value, vm: &mut Vm, op: Op, o: &Value, swapped: bool) -> Res<Option<Value>> {
        if let Some(v) = self.quick(op, o, swapped) { return Ok(Some(v)); }
        // [0] * np.int64(3) repeats the list
        if let (Op::Mul, Value::List(_) | Value::Tuple(_) | Value::Str(_), Scalar::Int(n)) = (op, o, self.s) { return vm.binop(op, o, &Value::Int(n)).map(Some); }
        op2(vm, op, me, o, swapped)
    }
    fn unop(&self, _: &Value, _: &mut Vm, op: UnOp) -> Res<Value> { Ok(value(unary(un(op), &self.array()?)?)) }
    fn truth(&self) -> Res<bool> { Ok(self.s.f64() != 0.0) }
    fn hash_key(&self) -> Option<u64> { scalar_value(self.s).hash() }
    fn scalar(&self) -> Option<Value> { Some(scalar_value(self.s)) }
    /// numpy formats a float32 as the Python float it equals
    fn format(&self, spec: &str) -> Option<Res<String>> { if spec.is_empty() && self.dt == DType::F32 { Some(Ok(script::float_repr(self.s.f64()))) } else { None } }
}

// ---- complex ----
/// real and imaginary part of anything numeric
fn parts(vm: &mut Vm, v: &Value) -> Res<(Array, Array)> {
    if let Some(c) = v.as_host::<Cx>() { return Ok((c.re.clone(), c.im.clone())); }
    if let Some(c) = v.as_host::<Complex>() { return Ok((Array::scalar(c.0), Array::scalar(c.1))); }
    Ok((to_array(vm, v)?, Array::scalar(0.0)))
}
fn complex(re: Array, im: Array) -> Res<Value> {
    if re.ndim() == 0 && im.ndim() == 0 { return Ok(Value::host(Complex(re.item()?.f64(), im.item()?.f64()))); }
    let s = nd::broadcast_shape(re.shape(), im.shape())?;
    Ok(Value::host(Cx { re: re.broadcast_to(&s)?, im: im.broadcast_to(&s)? }))
}
fn complex2(vm: &mut Vm, op: Op, me: &Value, o: &Value, swapped: bool) -> Res<Option<Value>> {
    let (a, b) = if swapped { (o, me) } else { (me, o) };
    let ((ar, ai), (br, bi)) = (parts(vm, a)?, parts(vm, b)?);
    vm.tick(1 + ar.size().max(br.size()) as u64 / 256)?;
    let f = |k: Bin, x: &Array, y: &Array| binary(k, x, y);
    let mul = |bi: &Array| -> Res<(Array, Array)> { Ok((f(Bin::Sub, &f(Bin::Mul, &ar, &br)?, &f(Bin::Mul, &ai, bi)?)?, f(Bin::Add, &f(Bin::Mul, &ar, bi)?, &f(Bin::Mul, &ai, &br)?)?)) };
    let (re, im) = match op {
        Op::Add => (f(Bin::Add, &ar, &br)?, f(Bin::Add, &ai, &bi)?), Op::Sub => (f(Bin::Sub, &ar, &br)?, f(Bin::Sub, &ai, &bi)?),
        Op::Mul => mul(&bi)?,
        Op::Div => { let ((re, im), d) = (mul(&unary(Un::Neg, &bi)?)?, f(Bin::Add, &f(Bin::Mul, &br, &br)?, &f(Bin::Mul, &bi, &bi)?)?); (f(Bin::Div, &re, &d)?, f(Bin::Div, &im, &d)?) }
        Op::Eq => return Ok(Some(value(f(Bin::And, &f(Bin::Eq, &ar, &br)?, &f(Bin::Eq, &ai, &bi)?)?))),
        Op::Ne => return Ok(Some(value(f(Bin::Or, &f(Bin::Ne, &ar, &br)?, &f(Bin::Ne, &ai, &bi)?)?))),
        _ => return Ok(None),
    };
    complex(re, im).map(Some)
}
/// np.exp, np.abs and np.angle of a complex value; None when `v` is not complex
pub(crate) fn complex1(vm: &mut Vm, name: &str, v: &Value) -> Option<Res<Value>> {
    if v.as_host::<Cx>().is_none() && v.as_host::<Complex>().is_none() { return None; }
    Some((|| {
        let (re, im) = parts(vm, v)?;
        Ok(match name {
            "exp" => { let e = unary(Un::Exp, &re)?; complex(binary(Bin::Mul, &e, &unary(Un::Cos, &im)?)?, binary(Bin::Mul, &e, &unary(Un::Sin, &im)?)?)? }
            "abs" | "absolute" => value(binary(Bin::Hypot, &re, &im)?),
            "angle" => value(binary(Bin::Atan2, &im, &re)?),
            _ => raise!("TypeError", "np.{name} does not take complex numbers; they work with + - * /, np.exp, np.abs, np.angle, .real, .imag and .conj()"),
        })
    })())
}
impl Host for Cx {
    fn type_name(&self) -> &str { "ndarray" }
    fn repr(&self) -> String { format!("complex array(real={}, imag={})", Nd(self.re.clone()).repr(), Nd(self.im.clone()).repr()) }
    fn dir(&self) -> Vec<&str> { vec!["real", "imag", "conj", "shape", "ndim", "size"] }
    fn getattr(&self, me: &Value, vm: &mut Vm, name: &str) -> Res<Value> {
        Ok(match name {
            "real" => value(self.re.clone()), "imag" => value(self.im.clone()), "shape" | "ndim" | "size" => return Nd(self.re.clone()).getattr(me, vm, name),
            "conj" | "conjugate" => { let (re, im) = (self.re.clone(), self.im.clone()); Value::native("conj", move |_, _| complex(re.clone(), unary(Un::Neg, &im)?)) }
            "__abs__" => { let me = me.clone(); Value::native(name, move |vm, _| complex1(vm, "abs", &me).expect("complex")) }
            _ => return Err(self.no_attr(name)),
        })
    }
    fn index(&self, _: &Value, vm: &mut Vm, k: &Value) -> Res<Value> { let k = key(vm, k)?; complex(self.re.get(&k)?, self.im.get(&k)?) }
    fn binop(&self, me: &Value, vm: &mut Vm, op: Op, o: &Value, swapped: bool) -> Res<Option<Value>> { if operand(vm, o)?.is_none() && o.as_host::<Cx>().is_none() && o.as_host::<Complex>().is_none() { return Ok(None); } complex2(vm, op, me, o, swapped) }
    fn unop(&self, _: &Value, _: &mut Vm, op: UnOp) -> Res<Value> { complex(unary(un(op), &self.re)?, unary(un(op), &self.im)?) }
    fn len(&self) -> Res<usize> { Ok(self.re.len0()?) }
}

// ---- dtype ----
impl Host for DTypeObj {
    fn type_name(&self) -> &str { "dtype" }
    fn repr(&self) -> String { format!("dtype('{}')", self.0.name()) }
    fn str(&self) -> String { self.0.name().into() }
    fn dir(&self) -> Vec<&str> { vec!["name", "kind", "itemsize", "str", "type"] }
    fn getattr(&self, _: &Value, _: &mut Vm, name: &str) -> Res<Value> {
        let kind = match self.0 { DType::Bool => 'b', DType::U8 | DType::U32 => 'u', DType::I32 | DType::I64 => 'i', _ => 'f' };
        Ok(match name {
            "name" => self.0.name().into(), "kind" => kind.to_string().into(), "itemsize" => self.0.size().into(), "type" => crate::scalar_class(self.0),
            "str" => format!("{}{}{}", if self.0.size() == 1 { '|' } else { '<' }, kind, self.0.size()).into(), _ => return Err(self.no_attr(name)),
        })
    }
    fn binop(&self, _: &Value, _: &mut Vm, op: Op, o: &Value, _: bool) -> Res<Option<Value>> {
        let same = dtype(o).ok().flatten() == Some(self.0);
        Ok(match op { Op::Eq => Some(Value::Bool(same)), Op::Ne => Some(Value::Bool(!same)), _ => None })
    }
    fn truth(&self) -> Res<bool> { Ok(true) }
    fn hash_key(&self) -> Option<u64> { Some(0xd7 + self.0 as u64) }
}

// ---- ufuncs ----
/// What a ufunc computes.
#[derive(Clone, Copy)]
pub(crate) enum Uf { One(Un), Two(Bin) }
/// `np.sin`, `np.maximum`, ...: callable, with reduce, accumulate, outer and at for two inputs.
pub(crate) struct Ufunc { pub name: &'static str, pub f: Uf }
impl Ufunc {
    fn go(&self, vm: &mut Vm, mut a: Args) -> Res<Value> {
        let name = self.name;
        let mut out = a.kw.iter().position(|k| &*k.0 == "out").map(|i| a.kw.swap_remove(i).1).filter(|v| !v.is_none());
        if let Some((k, _)) = a.kw.first() { raise!("TypeError", "{name}() got an unexpected keyword argument '{k}'; it takes only out="); }
        let n = if let Uf::One(_) = self.f { 1 } else { 2 };
        if a.pos.len() == n + 1 && out.is_none() { out = a.pos.pop().filter(|v| !v.is_none()); }
        if a.pos.len() != n { raise!("TypeError", "{name}() takes from {n} to {} positional arguments but {} were given", n + 1, a.pos.len()); }
        if n == 1 { if let Some(r) = complex1(vm, name, &a.pos[0]) { return r; } }
        let out = match &out { Some(v) => match v.as_host::<Nd>() { Some(o) => Some((v, &o.0)), None => raise!("TypeError", "return arrays must be of ArrayType: out= needs an array, not {}", v.type_name()) }, None => None };
        let r = match self.f {
            Uf::One(f) => { let mut x = to_array(vm, &a.pos[0])?; if name == "fabs" && !x.dtype().is_float() { x = x.as_type(DType::F64)?; } if let Some((v, o)) = out { nd::unary_out(f, &x, o)?; return Ok(v.clone()); } unary(f, &x)? }
            Uf::Two(f) => { let (x, y) = (input(vm, &a.pos[0])?, input(vm, &a.pos[1])?); if let Some((v, o)) = out { binary_out(f, x.op(), y.op(), o)?; return Ok(v.clone()); } binary(f, x.op(), y.op())? }
        };
        Ok(value(r))
    }
    fn part(&self, vm: &mut Vm, name: &str, args: Args) -> Res<Value> {
        let Uf::Two(f) = self.f else { return Err(self.no_attr(name)) };
        Ok(match name {
            "reduce" => {
                let [a, ax, dt, keep, initial] = args.bind("reduce(array, axis=0, dtype=None, keepdims=False, initial=None)")?;
                let (dt, a) = (dtype(&dt)?, to_array(vm, &a)?);
                let (mut a, ax, keep) = (if let Some(d) = dt { a.as_type(d)? } else { a }, axes(vm, &ax)?, vm.truth(&keep)?);
                if a.ndim() == 0 { raise!("TypeError", "cannot reduce on a scalar"); }
                let red = match f { Bin::Add => Some(nd::Red::Sum), Bin::Mul => Some(nd::Red::Prod), Bin::Max => Some(nd::Red::Max), Bin::Min => Some(nd::Red::Min), Bin::LogicalAnd => Some(nd::Red::All), Bin::LogicalOr => Some(nd::Red::Any), _ => None };
                let initial = opt_input(vm, &initial)?;
                let r = match (red, &initial) {
                    // an empty list has a result once there is a start value
                    (Some(nd::Red::Max), Some(In::S(s))) => a.max_initial(ax.as_deref(), keep, *s)?, (Some(nd::Red::Min), Some(In::S(s))) => a.min_initial(ax.as_deref(), keep, *s)?,
                    (Some(r), _) => a.reduce(r, ax.as_deref(), keep)?,
                    _ => {
                        let all = ax.unwrap_or_else(|| (0..a.ndim() as isize).collect());
                        let [axis] = all[..] else { raise!("ValueError", "{}.reduce takes one axis at a time", self.name) };
                        let kept = nd::norm_axis(axis, a.ndim()).map_err(Exc::from)?;
                        a = a.moveaxis(axis, 0)?;
                        let n = a.len0()?;
                        if n == 0 { raise!("ValueError", "zero-size array to reduction operation {} which has no identity", self.name); }
                        let mut r = a.get(&[Ix::Int(0)])?;
                        for i in 1..n { vm.tick(1)?; r = binary(f, &r, &a.get(&[Ix::Int(i as i64)])?)?; }
                        if keep { r.expand_dims(kept as isize)? } else { r }
                    }
                };
                value(match (&initial, f) { (Some(_), Bin::Max | Bin::Min) | (None, _) => r, (Some(i), _) => binary(f, i.op(), &r)? })
            }
            "accumulate" => {
                let [a, ax] = args.bind("accumulate(array, axis=0)")?;
                let (a, ax) = (to_array(vm, &a)?, int(&ax)? as isize);
                match f { Bin::Add => return Ok(value(a.cumsum(Some(ax))?)), Bin::Mul => return Ok(value(a.cumprod(Some(ax))?)), _ => {} }
                let out = a.copy();
                let v = out.moveaxis(ax, 0)?;
                for i in 1..v.len0()? as i64 { vm.tick(1)?; let (p, r) = (v.get(&[Ix::Int(i - 1), Ix::Ellipsis])?, v.get(&[Ix::Int(i), Ix::Ellipsis])?); binary_out(f, &p, &r, &r)?; }
                array_value(out)
            }
            "outer" => {
                let [a, b] = args.bind("outer(A, B)")?;
                let (a, b) = (to_array(vm, &a)?, to_array(vm, &b)?);
                let shape: Vec<isize> = a.shape().iter().map(|n| *n as isize).chain(b.shape().iter().map(|_| 1)).collect();
                value(binary(f, &a.reshape(&shape)?, &b)?)
            }
            "at" => {
                let [a, ix, b] = args.bind("at(a, indices, b)")?;
                let Some(a) = a.as_host::<Nd>() else { raise!("TypeError", "first operand must be array") };
                let (ix, b) = (key(vm, &ix)?, input(vm, &b)?);
                if f == Bin::Add { a.0.add_at(&ix, b.op())?; return Ok(Value::None); }
                // element by element, since an index may come twice
                let at = nd::arange(0.into(), (a.0.size() as i64).into(), 1.into())?.reshape(&a.0.shape().iter().map(|n| *n as isize).collect::<Vec<_>>())?.get(&ix)?;
                let (flat, b) = (a.0.ravel(), b.op().array()?.broadcast_to(at.shape())?.copy());
                for (k, i) in at.to_vec::<i64>().into_iter().enumerate() { vm.tick(1)?; let e = flat.get(&[Ix::Int(i), Ix::Ellipsis])?; binary_out(f, &e, &b.ravel().get(&[Ix::Int(k as i64), Ix::Ellipsis])?, &e)?; }
                if !flat.may_share_memory(&a.0) { a.0.assign(&flat.reshape(&a.0.shape().iter().map(|n| *n as isize).collect::<Vec<_>>())?)?; }
                Value::None
            }
            _ => return Err(self.no_attr(name)),
        })
    }
}
impl Host for Ufunc {
    fn type_name(&self) -> &str { "ufunc" }
    fn repr(&self) -> String { format!("<ufunc '{}'>", self.name) }
    fn dir(&self) -> Vec<&str> { if let Uf::Two(_) = self.f { vec!["reduce", "accumulate", "outer", "at"] } else { vec![] } }
    fn call(&self, _: &Value, vm: &mut Vm, a: Args) -> Res<Value> {
        let a = match crate::delegate(vm, self.name, a) { Ok(r) => return r, Err(a) => a };
        let n: usize = a.pos.iter().filter_map(|v| v.as_host::<Nd>()).map(|a| a.0.size()).sum();
        vm.tick(1 + n as u64 / 1024)?;
        self.go(vm, a)
    }
    fn getattr(&self, me: &Value, _: &mut Vm, name: &str) -> Res<Value> {
        if name == "__name__" { return Ok(self.name.into()); }
        if name == "__call__" { return Ok(me.clone()); } // callable(np.sin)
        if !self.dir().contains(&name) { return Err(self.no_attr(name)); }
        let (me, n) = (me.clone(), name.to_string());
        Ok(Value::native(name, move |vm, a| {
            let u = me.as_host::<Ufunc>().expect("bound to a ufunc");
            let a = match crate::delegate(vm, &format!("{}.{n}", u.name), a) { Ok(r) => return r, Err(a) => a };
            u.part(vm, &n, a).map_err(|e| classed(vm, e))
        }))
    }
    fn truth(&self) -> Res<bool> { Ok(true) }
    fn hash_key(&self) -> Option<u64> { Value::str(self.name).hash() }
}
