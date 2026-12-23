//! Operators, iteration, indexing, equality, hashing and text for every value type.
use crate::{fmt, libm, methods, value::*};
use std::{cell::RefCell, cmp::Ordering, rc::Rc};
use Value::*;

const BIG: &str = "integer result does not fit 64 bits: use floats, or mask with & 0xFFFFFFFF as you go";
fn repeat<T: Clone>(vm: &mut Vm, v: &[T], n: i64) -> Res<Vec<T>> { let n = n.max(0) as usize; vm.room(v.len().saturating_mul(n), std::mem::size_of::<T>())?; Ok(v.iter().cycle().take(v.len() * n).cloned().collect()) }
pub(crate) fn int_floor_div(a: i64, b: i64) -> Option<(i64, i64)> { let (q, r) = (a.checked_div(b)?, a.checked_rem(b)?); Some(if r != 0 && (r < 0) != (b < 0) { (q - 1, r + b) } else { (q, r) }) }
pub(crate) fn float_floor_div(a: f64, b: f64) -> (f64, f64) {
    let mut m = a % b;
    let mut d = (a - m) / b;
    if m != 0.0 { if (b < 0.0) != (m < 0.0) { m += b; d -= 1.0; } } else { m = 0f64.copysign(b); }
    let mut q = if d != 0.0 { d.floor() } else { 0f64.copysign(a / b) };
    if d - q > 0.5 { q += 1.0; }
    (q, m)
}
/// a / b rounded once, also where the ints themselves do not fit a float
fn int_div(a: i64, b: i64) -> f64 {
    let (n, d) = (a.unsigned_abs(), b.unsigned_abs());
    if (n | d) >> 53 == 0 || n == 0 { return a as f64 / b as f64; }
    let up = (n as u128).leading_zeros();
    let (q, r) = (((n as u128) << up) / d as u128, ((n as u128) << up) % d as u128);
    let v = (q | (r != 0) as u128) as f64 / 2f64.powi(up as i32);
    if (a < 0) != (b < 0) { -v } else { v }
}
fn ints(op: Op, a: i64, b: i64) -> Res<Option<Value>> {
    let v = match op {
        Op::Add => a.checked_add(b), Op::Sub => a.checked_sub(b), Op::Mul => a.checked_mul(b),
        Op::Div | Op::FloorDiv | Op::Mod if b == 0 => raise!("ZeroDivisionError", "{}", match op { Op::Div => "division by zero", Op::Mod => "integer modulo by zero", _ => "integer division or modulo by zero" }),
        Op::Div => return Ok(Some(Float(int_div(a, b)))),
        Op::FloorDiv => int_floor_div(a, b).map(|x| x.0), Op::Mod => int_floor_div(a, b).map(|x| x.1),
        Op::Pow if b < 0 => return floats(op, a as f64, b as f64),
        Op::Pow => match a { 0 => Some((b == 0) as i64), 1 => Some(1), -1 => Some(if b % 2 == 0 { 1 } else { -1 }), _ => u32::try_from(b).ok().and_then(|b| a.checked_pow(b)) },
        Op::And => Some(a & b), Op::Or => Some(a | b), Op::Xor => Some(a ^ b),
        Op::Shl | Op::Shr if b < 0 => raise!("ValueError", "negative shift count"),
        Op::Shl => if a == 0 { Some(0) } else { Some(a).filter(|_| b < 63).map(|a| a << b).filter(|v| v >> b == a) },
        Op::Shr => Some(a >> b.min(63)),
        Op::Eq => return Ok(Some(Bool(a == b))), Op::Ne => return Ok(Some(Bool(a != b))), Op::Lt => return Ok(Some(Bool(a < b))), Op::Le => return Ok(Some(Bool(a <= b))), Op::Gt => return Ok(Some(Bool(a > b))), Op::Ge => return Ok(Some(Bool(a >= b))),
        _ => return Ok(Option::None),
    };
    match v { Some(v) => Ok(Some(Int(v))), _ => raise!("OverflowError", "{BIG}") }
}
fn floats(op: Op, a: f64, b: f64) -> Res<Option<Value>> {
    Ok(Some(match op {
        Op::Add => Float(a + b), Op::Sub => Float(a - b), Op::Mul => Float(a * b),
        Op::Div | Op::FloorDiv | Op::Mod if b == 0.0 => raise!("ZeroDivisionError", "{}", match op { Op::Div => "float division by zero", Op::Mod => "float modulo by zero", _ => "float floor division by zero" }),
        Op::Div => Float(a / b), Op::FloorDiv => Float(float_floor_div(a, b).0), Op::Mod => Float(float_floor_div(a, b).1),
        Op::Pow => {
            if a == 0.0 && b < 0.0 { raise!("ZeroDivisionError", "0.0 cannot be raised to a negative power"); }
            if a < 0.0 && a.is_finite() && b.is_finite() && b.fract() != 0.0 { raise!("ValueError", "a negative number to a fractional power is complex, which is not supported: use abs() or max(x, 0)"); }
            let r = libm::pow(a, b);
            if r.is_infinite() && a.is_finite() && b.is_finite() { raise!("OverflowError", "float power too large"); }
            Float(r)
        }
        Op::Eq => Bool(a == b), Op::Ne => Bool(a != b), Op::Lt => Bool(a < b), Op::Le => Bool(a <= b), Op::Gt => Bool(a > b), Op::Ge => Bool(a >= b),
        _ => return Ok(Option::None),
    }))
}
/// the operator, its reflected form, its in-place form (comparisons have none and never ask)
const DUNDER: [(Sym, Sym, Sym); 19] = [
    (s::__add__, s::__radd__, s::__iadd__), (s::__sub__, s::__rsub__, s::__isub__), (s::__mul__, s::__rmul__, s::__imul__), (s::__truediv__, s::__rtruediv__, s::__itruediv__),
    (s::__floordiv__, s::__rfloordiv__, s::__ifloordiv__), (s::__mod__, s::__rmod__, s::__imod__), (s::__pow__, s::__rpow__, s::__ipow__), (s::__matmul__, s::__rmatmul__, s::__imatmul__),
    (s::__and__, s::__rand__, s::__iand__), (s::__or__, s::__ror__, s::__ior__), (s::__xor__, s::__rxor__, s::__ixor__), (s::__lshift__, s::__rlshift__, s::__ilshift__),
    (s::__rshift__, s::__rrshift__, s::__irshift__), (s::__eq__, s::__eq__, s::__eq__), (s::__ne__, s::__ne__, s::__ne__), (s::__lt__, s::__gt__, s::__lt__),
    (s::__le__, s::__ge__, s::__le__), (s::__gt__, s::__lt__, s::__gt__), (s::__ge__, s::__le__, s::__ge__),
];
/// the value under an instance of a class that extends list, dict, str, ...
fn plain(v: &Value) -> Option<Value> { if let Object(o) = v { Some(o.data.clone()).filter(|d| !matches!(d, Unbound)) } else { Option::None } }
/// NotImplemented is the Ellipsis-like marker a dunder returns to decline
pub(crate) fn declined(v: &Value) -> bool { matches!(v, Native(n) if &*n.name == "NotImplemented") }

impl Vm {
    /// `a op b`, comparisons included
    pub fn binop(&mut self, op: Op, a: &Value, b: &Value) -> Res<Value> {
        match op {
            Op::Is => return Ok(Bool(a.is(b))), Op::IsNot => return Ok(Bool(!a.is(b))),
            Op::In => return self.contains(b, a).map(Bool), Op::NotIn => return self.contains(b, a).map(|x| Bool(!x)),
            _ => {}
        }
        let done = match (a, b) {
            (Int(x), Int(y)) => ints(op, *x, *y)?,
            (Bool(x), Bool(y)) if matches!(op, Op::And | Op::Or | Op::Xor) => Some(Bool(match op { Op::And => x & y, Op::Or => x | y, _ => x ^ y })),
            (Bool(_) | Int(_), Bool(_) | Int(_)) => ints(op, a.as_i64().unwrap(), b.as_i64().unwrap())?,
            // past 2^53 the float neighbour of an int is not the int
            (Int(x), Float(y)) | (Float(y), Int(x)) if op.is_cmp() && x.unsigned_abs() > 1 << 53 && y.abs() < 9.3e18 => Some({ let o = (*x as i128).cmp(&(*y as i128)); let o = if let Int(_) = a { o } else { o.reverse() }; Bool(match op { Op::Eq => o.is_eq(), Op::Ne => o.is_ne(), Op::Lt => o.is_lt(), Op::Le => o.is_le(), Op::Gt => o.is_gt(), _ => o.is_ge() }) }),
            (Bool(_) | Int(_) | Float(_), Bool(_) | Int(_) | Float(_)) => floats(op, a.as_f64().unwrap(), b.as_f64().unwrap())?,
            (Host(_), _) | (_, Host(_)) | (Object(_), _) | (_, Object(_)) => self.user_op(op, a, b)?,
            _ => self.builtin_op(op, a, b)?,
        };
        if let Some(v) = done { return Ok(v); }
        match op {
            Op::Eq => Ok(Bool(a.is(b))), Op::Ne => Ok(Bool(!a.is(b))),
            _ if op.is_cmp() => raise!("TypeError", "'{}' not supported between instances of '{}' and '{}'", op.sign(), a.type_name(), b.type_name()),
            _ => raise!("TypeError", "unsupported operand type(s) for {}: '{}' and '{}'{}", op.sign(), a.type_name(), b.type_name(), match (op, a, b) { (Op::Add, Str(_), _) | (Op::Add, _, Str(_)) => "; convert with str(x) or use an f-string", (_, None, _) | (_, _, None) => "; one side is None", _ => "" }),
        }
    }
    fn user_op(&mut self, op: Op, a: &Value, b: &Value) -> Res<Option<Value>> {
        if let (Op::Mod, Str(x)) = (op, a) { return fmt::percent(self, x, b).map(|s| Some(Value::from(s))); }
        if let Host(h) = a { if let Some(v) = h.clone().binop(a, self, op, b, false)? { return Ok(Some(v)); } }
        let (n, r, _) = DUNDER[op as usize];
        // a subclass that redefines the reflected operator goes first
        if let (Object(x), Object(y)) = (a, b) { if y.class.mro.iter().any(|c| Rc::ptr_eq(c, &x.class)) && y.class.attrs.borrow().get(r).is_some() { if let Some(v) = self.dunder(b, r, std::slice::from_ref(a)) { let v = v?; if !declined(&v) { return Ok(Some(v)); } } } }
        if let Some(v) = self.dunder(a, n, std::slice::from_ref(b)) { let v = v?; if !declined(&v) { return Ok(Some(v)); } }
        if let Host(h) = b { if let Some(v) = h.clone().binop(b, self, op.mirror(), a, !op.is_cmp())? { return Ok(Some(v)); } }
        if let Some(v) = self.dunder(b, r, std::slice::from_ref(a)) { let v = v?; if !declined(&v) { return Ok(Some(v)); } }
        if op == Op::Ne { if let (Object(_), _) | (_, Object(_)) = (a, b) { let e = self.binop(Op::Eq, a, b)?; return Ok(Some(Bool(!self.truth(&e)?))); } }
        match (plain(a), plain(b)) { (Option::None, Option::None) => Ok(Option::None), (x, y) => self.binop(op, &x.unwrap_or_else(|| a.clone()), &y.unwrap_or_else(|| b.clone())).map(Some) }
    }
    fn builtin_op(&mut self, op: Op, a: &Value, b: &Value) -> Res<Option<Value>> {
        Ok(Some(match (op, a, b) {
            (Op::Add, Str(x), Str(y)) => { self.room(x.len() + y.len(), 1)?; let mut s = String::with_capacity(x.len() + y.len()); s.push_str(x); s.push_str(y); Value::from(s) }
            (Op::Mod, Str(x), _) => Value::from(fmt::percent(self, x, b)?),
            (Op::Mul, Str(x), Int(_) | Bool(_)) => { let n = b.as_i64().unwrap().max(0) as usize; self.room(x.len().saturating_mul(n), 1)?; Value::from(x.repeat(n)) }
            (Op::Mul, Int(_) | Bool(_), Str(_) | List(_) | Tuple(_) | Bytes(_)) => return self.builtin_op(op, b, a),
            (Op::Add, Bytes(x), Bytes(y)) => { self.room(x.len() + y.len(), 1)?; Bytes(Rc::new([&x[..], &y[..]].concat())) }
            (Op::Mul, Bytes(x), Int(_) | Bool(_)) => Bytes(Rc::new(repeat(self, x, b.as_i64().unwrap())?)),
            (Op::Add, List(x), List(y)) => { self.room(x.v.borrow().len() + y.v.borrow().len(), 16)?; let mut v = x.v.borrow().clone(); v.extend(y.v.borrow().iter().cloned()); Value::list(v) }
            (Op::Add, Tuple(x), Tuple(y)) => { self.room(x.len() + y.len(), 16)?; Value::tuple(x.iter().chain(y.iter()).cloned().collect()) }
            (Op::Mul, List(x), Int(_) | Bool(_)) => { let x = x.v.borrow(); Value::list(repeat(self, &x, b.as_i64().unwrap())?) }
            (Op::Mul, Tuple(x), Int(_) | Bool(_)) => Value::tuple(repeat(self, x, b.as_i64().unwrap())?),
            (Op::Or, Dict(x), Dict(y)) => { let mut d = x.d.borrow().clone(); for e in y.d.borrow().hashed() { d.set(e.0, e.1.clone(), e.2.clone()); } Value::dict(d) }
            (Op::And | Op::Or | Op::Xor | Op::Sub, Set(_) | View(_), Set(_) | View(_)) => { let m = match op { Op::And => s::intersection, Op::Or => s::union, Op::Xor => s::symmetric_difference, _ => s::difference }; let a = self.to_set(a)?; methods::call(self, &a, m, &[b.clone()], &[]).unwrap()? }
            (Op::Or, Class(_), _) | (Op::Or, _, Class(_)) => a.clone(), // annotations such as int | None
            _ if op.is_cmp() => return self.compare(op, a, b),
            _ => return Ok(Option::None),
        }))
    }
    pub(crate) fn to_set(&mut self, v: &Value) -> Res<Value> { if let Set(_) = v { return Ok(v.clone()); } let d = RefCell::new(crate::value::Dict::default()); for x in self.collect(v)? { self.dict_set(&d, x, None)?; } Ok(Value::set(d.into_inner(), false)) }
    fn compare(&mut self, op: Op, a: &Value, b: &Value) -> Res<Option<Value>> {
        let seq = |v: &Value| match v { List(l) => l.v.borrow().clone(), Tuple(t) => t.to_vec(), _ => vec![] };
        if let List(_) | Tuple(_) | Dict(_) = a { self.deep()?; }
        let ord = match (a, b) {
            (Str(x), Str(y)) => x.cmp(y), (Bytes(x), Bytes(y)) => x.cmp(y),
            (List(_), List(_)) | (Tuple(_), Tuple(_)) => {
                let (x, y) = (seq(a), seq(b));
                if matches!(op, Op::Eq | Op::Ne) && x.len() != y.len() { return Ok(Some(Bool(op == Op::Ne))); }
                self.tick(x.len().min(y.len()) as u64)?;
                let mut o = x.len().cmp(&y.len());
                for (p, q) in x.iter().zip(&y) { if !self.eq(p, q)? { if matches!(op, Op::Eq | Op::Ne) { return Ok(Some(Bool(op == Op::Ne))); } let r = self.binop(op, p, q)?; return Ok(Some(r)); } }
                if x.is_empty() || y.is_empty() { o = x.len().cmp(&y.len()); }
                o
            }
            (Set(x), Set(y)) => {
                let (x, y) = (x.d.borrow(), y.d.borrow());
                let sub = |p: &crate::value::Dict, q: &crate::value::Dict| p.hashed().all(|e| q.find(e.0, &e.1).is_some());
                return Ok(Some(Bool(match op { Op::Eq => x.len() == y.len() && sub(&x, &y), Op::Ne => x.len() != y.len() || !sub(&x, &y), Op::Le => sub(&x, &y), Op::Lt => x.len() < y.len() && sub(&x, &y), Op::Ge => sub(&y, &x), _ => x.len() > y.len() && sub(&y, &x) })));
            }
            (Dict(x), Dict(y)) if matches!(op, Op::Eq | Op::Ne) => {
                let x: Vec<_> = x.d.borrow().iter().map(|(k, v)| (k.clone(), v.clone())).collect();
                let mut same = x.len() == y.d.borrow().len();
                for (k, v) in x { if !same { break; } same = match self.dict_get(&y.d, &k)? { Some(w) => self.eq(&v, &w)?, _ => false }; }
                return Ok(Some(Bool(same == (op == Op::Eq))));
            }
            (View(_), _) | (_, View(_)) if matches!(op, Op::Eq | Op::Ne) => { let (x, y) = (self.to_set(a)?, self.to_set(b)?); return self.compare(op, &x, &y); }
            _ => return Ok(if matches!(op, Op::Eq | Op::Ne) { Some(Bool(a.same_key(b) == (op == Op::Eq))) } else { Option::None }),
        };
        Ok(Some(Bool(match op { Op::Eq => ord == Ordering::Equal, Op::Ne => ord != Ordering::Equal, Op::Lt => ord == Ordering::Less, Op::Le => ord != Ordering::Greater, Op::Gt => ord == Ordering::Greater, _ => ord != Ordering::Less })))
    }
    /// `a == b` as a truth value; identical objects count as equal, like in containers
    pub fn eq(&mut self, a: &Value, b: &Value) -> Res<bool> {
        match (a, b) {
            (Int(x), Int(y)) => Ok(x == y), (Str(x), Str(y)) => Ok(x == y), (Float(x), Float(y)) => Ok(x == y), (None, None) => Ok(true),
            _ if !matches!(a, Float(_)) && a.is(b) => Ok(true),
            _ => { let v = self.binop(Op::Eq, a, b)?; self.truth(&v) }
        }
    }
    pub(crate) fn less(&mut self, a: &Value, b: &Value) -> Res<bool> { match (a, b) { (Float(x), Float(y)) => Ok(x < y), (Int(x), Int(y)) => Ok(x < y), _ => { let v = self.binop(Op::Lt, a, b)?; self.truth(&v) } } }
    /// `a op= b`: changes lists, dicts, sets and hosts in place, otherwise the plain operator
    pub(crate) fn inplace(&mut self, op: Op, a: &Value, b: &Value) -> Res<Value> {
        match (op, a) {
            // an array on the right adds itself to the list, as CPython's __radd__ does before the list extends
            (Op::Add, List(l)) if !matches!(b, Host(_)) => { let v = self.collect(b)?; self.room(l.v.borrow().len() + v.len(), 16)?; l.v.borrow_mut().extend(v); return Ok(a.clone()); }
            (Op::Mul, List(l)) if b.as_i64().is_some() => { let v = { let v = l.v.borrow(); repeat(self, &v, b.as_i64().unwrap())? }; let old = l.v.replace(v); drop(old); return Ok(a.clone()); }
            (Op::Or, Dict(_)) => { methods::call(self, a, s::update, &[b.clone()], &[]).unwrap()?; return Ok(a.clone()); }
            (Op::Or | Op::And | Op::Sub | Op::Xor, Set(x)) if !x.frozen && matches!(b, Set(_) | View(_)) => {
                methods::call(self, a, match op { Op::Or => s::update, Op::And => s::intersection_update, Op::Xor => s::symmetric_difference_update, _ => s::difference_update }, &[b.clone()], &[]).unwrap()?;
                return Ok(a.clone());
            }
            (_, Host(h)) => if let Some(v) = h.clone().inplace(a, self, op, b)? { return Ok(v); },
            (_, Object(_)) => if let Some(v) = self.dunder(a, DUNDER[op as usize].2, std::slice::from_ref(b)) { let v = v?; if !declined(&v) { return Ok(v); } },
            _ => {}
        }
        self.binop(op, a, b)
    }
    pub(crate) fn unop(&mut self, op: UnOp, a: &Value) -> Res<Value> {
        if op == UnOp::Not { return Ok(Bool(!self.truth(a)?)); }
        match (op, a) {
            (UnOp::Neg, Float(x)) => Ok(Float(-x)), (UnOp::Pos, Float(_) | Int(_)) => Ok(a.clone()),
            (UnOp::Neg, Int(_) | Bool(_)) => match a.as_i64().unwrap().checked_neg() { Some(v) => Ok(Int(v)), _ => raise!("OverflowError", "{BIG}") },
            (UnOp::Pos, Bool(b)) => Ok(Int(*b as i64)), (UnOp::Invert, Int(_) | Bool(_)) => Ok(Int(!a.as_i64().unwrap())),
            (_, Host(h)) => h.clone().unop(a, self, op),
            _ => {
                if let Some(r) = self.dunder(a, match op { UnOp::Neg => s::__neg__, UnOp::Pos => s::__pos__, _ => s::__invert__ }, &[]) { return r; }
                if let Some(d) = plain(a) { return self.unop(op, &d); }
                raise!("TypeError", "bad operand type for unary {}: '{}'", match op { UnOp::Neg => "-", UnOp::Pos => "+", _ => "~" }, a.type_name())
            }
        }
    }
    /// bool(v)
    pub fn truth(&mut self, v: &Value) -> Res<bool> {
        Ok(match v {
            Unbound | None => false, Bool(b) => *b, Int(i) => *i != 0, Float(f) => *f != 0.0, Str(s) => !s.is_empty(), Bytes(b) => !b.is_empty(), List(l) => !l.v.borrow().is_empty(), Tuple(t) => !t.is_empty(),
            Dict(d) => !d.d.borrow().is_empty(), Set(s) => !s.d.borrow().is_empty(), Range(_) | View(_) => self.len(v)? > 0, Host(h) => h.truth()?,
            Object(o) => {
                if let Some(r) = self.dunder(v, s::__bool__, &[]) { return match r? { Bool(b) => Ok(b), x => raise!("TypeError", "__bool__ should return bool, returned {}", x.type_name()) }; }
                if let Some(r) = self.dunder(v, s::__len__, &[]) { return Ok(r?.as_i64() != Some(0)); }
                if matches!(o.data, Unbound) { true } else { self.truth(&o.data.clone())? }
            }
            _ => true,
        })
    }
    /// len(v)
    pub fn len(&mut self, v: &Value) -> Res<usize> {
        Ok(match v {
            Str(s) => if s.is_ascii() { s.len() } else { s.chars().count() }, Bytes(b) => b.len(), List(l) => l.v.borrow().len(), Tuple(t) => t.len(), Dict(d) => d.d.borrow().len(), Set(s) => s.d.borrow().len(), View(x) => x.1.d.borrow().len(),
            Range(r) => fmt::range_len(r.0, r.1, r.2), Host(h) => h.len()?,
            _ => {
                if let Some(r) = self.dunder(v, s::__len__, &[]) { let r = r?; return match r.as_i64() { Some(n) if n >= 0 => Ok(n as usize), _ => raise!("ValueError", "__len__() should return an int >= 0") }; }
                if let Some(d) = plain(v) { return self.len(&d); }
                raise!("TypeError", "object of type '{}' has no len()", v.type_name())
            }
        })
    }

    // ---- iteration ----
    /// iter(v): always `Value::Iter`
    pub fn iter(&mut self, v: &Value) -> Res<Value> {
        Ok(match v {
            Value::Iter(_) => v.clone(), List(l) => crate::value::Iter::List(l.clone(), 0).into(), Tuple(t) => crate::value::Iter::Tuple(t.clone(), 0).into(),
            Range(r) => crate::value::Iter::Range(r.0, fmt::range_len(r.0, r.1, r.2) as i64, r.2).into(), Str(s) => crate::value::Iter::Str(s.clone(), 0).into(),
            Dict(d) => crate::value::Iter::Dict(Part::Keys, d.clone(), 0, d.d.borrow().len()).into(), View(x) => crate::value::Iter::Dict(x.0, x.1.clone(), 0, x.1.d.borrow().len()).into(), Set(s) => crate::value::Iter::Set(s.clone(), 0, s.d.borrow().len()).into(),
            Bytes(b) => { let (b, mut i) = (b.clone(), 0); Value::iter(move |_| { i += 1; Ok(b.get(i - 1).map(|x| Int(*x as i64))) }) }
            Host(h) => { let x = h.clone().iter(v, self)?; if let Host(_) = x { raise!("TypeError", "'{}' iter() must not return a host", v.type_name()); } self.iter(&x)? }
            Object(o) => {
                if let Some(r) = self.dunder(v, s::__iter__, &[]) { let r = r?; return if matches!(&r, Object(o) if o.class.lookup(s::__next__).is_some()) { Ok(crate::value::Iter::Object(r).into()) } else if r.is(v) { raise!("TypeError", "iter() returned non-iterator of type '{}'", v.type_name()) } else { self.iter(&r) }; }
                if o.class.lookup(s::__next__).is_some() { return Ok(crate::value::Iter::Object(v.clone()).into()); }
                if let Some(d) = plain(v) { return self.iter(&d); }
                if o.class.lookup(s::__getitem__).is_some() { return Ok(crate::value::Iter::Seq(v.clone(), 0).into()); }
                raise!("TypeError", "'{}' object is not iterable", v.type_name())
            }
            _ => raise!("TypeError", "'{}' object is not iterable{}", v.type_name(), if let Int(_) = v { "; use range(n) to count" } else { "" }),
        })
    }
    pub(crate) fn next(&mut self, it: &Rc<RefCell<crate::value::Iter>>) -> Res<Option<Value>> {
        let Ok(mut g) = it.try_borrow_mut() else { raise!("ValueError", "generator already executing") };
        Ok(match &mut *g {
            crate::value::Iter::Done => Option::None,
            crate::value::Iter::Range(n, left, step) => if *left > 0 { let v = *n; *left -= 1; if *left > 0 { *n += *step; } Some(Int(v)) } else { Option::None },
            crate::value::Iter::List(l, i) => { let v = l.v.borrow().get(*i).cloned(); match v { Some(v) => { *i += 1; Some(v) } _ => { *g = crate::value::Iter::Done; Option::None } } }
            crate::value::Iter::Tuple(t, i) => { *i += 1; t.get(*i - 1).cloned() }
            crate::value::Iter::Str(s, i) => match s[*i..].chars().next() { Some(c) => { let v = Value::str(&s[*i..*i + c.len_utf8()]); *i += c.len_utf8(); Some(v) } _ => Option::None },
            crate::value::Iter::Dict(part, d, i, n) => {
                let d = d.d.borrow();
                if d.len() != *n { raise!("RuntimeError", "dictionary changed size during iteration: loop over list(d) instead"); }
                loop { if *i >= d.slots() { break Option::None; } *i += 1; if let Some((k, v)) = d.entry(*i - 1) { break Some(match part { Part::Keys => k.clone(), Part::Values => v.clone(), Part::Items => Value::pair(k.clone(), v.clone()) }); } }
            }
            crate::value::Iter::Set(s, i, n) => {
                let d = s.d.borrow();
                if d.len() != *n { raise!("RuntimeError", "set changed size during iteration: loop over list(s) instead"); }
                loop { if *i >= d.slots() { break Option::None; } *i += 1; if let Some((k, _)) = d.entry(*i - 1) { break Some(k.clone()); } }
            }
            crate::value::Iter::Enumerate(x, n) => { self.deep()?; let x = x.clone(); let v = self.next(&x)?; *n += 1; v.map(|v| Value::pair(Int(*n - 1), v)) }
            crate::value::Iter::Zip(v, strict) => {
                self.deep()?;
                let mut out = Vec::with_capacity(v.len());
                for (i, x) in v.iter().enumerate() {
                    match self.next(x)? { Some(v) => out.push(v), _ => {
                        if *strict { for (j, y) in v.iter().enumerate() { if j < i || j > i && self.next(y)?.is_some() { raise!("ValueError", "zip() arguments have different lengths"); } } }
                        return Ok(Option::None);
                    } }
                }
                if v.is_empty() { Option::None } else { Some(Value::tuple(out)) }
            }
            crate::value::Iter::Map(f, v) => { self.deep()?; let mut a = Vec::with_capacity(v.len()); for x in v.iter() { match self.next(x)? { Some(v) => a.push(v), _ => return Ok(Option::None) } } Some(self.call_pos(f, &mut a)?) }
            crate::value::Iter::Filter(f, x) => loop {
                self.deep()?;
                self.tick(1)?;
                let Some(v) = self.next(x)? else { break Option::None };
                let keep = if f.is_none() { self.truth(&v)? } else { let r = self.call_pos(f, &mut [v.clone()])?; self.truth(&r)? };
                if keep { break Some(v); }
            },
            crate::value::Iter::Gen(_) => return self.drive(&mut g, Option::None),
            crate::value::Iter::Seq(o, i) => { *i += 1; match self.index(o, &Int(*i - 1)) { Ok(v) => Some(v), Err(e) if &*e.0.kind == "IndexError" => Option::None, Err(e) => return Err(e) } }
            crate::value::Iter::Object(o) => match self.dunder(o, s::__next__, &[]).unwrap() { Ok(v) => Some(v), Err(e) if &*e.0.kind == "StopIteration" => Option::None, Err(e) => return Err(e) },
            crate::value::Iter::Native(f) => { self.deep()?; f(self)? }
        })
    }
    /// next element straight into `out`, saving the tuple; false at the end
    pub(crate) fn next_n(&mut self, it: &Rc<RefCell<crate::value::Iter>>, out: &mut [Value]) -> Res<bool> {
        if let Ok(mut g) = it.try_borrow_mut() {
            match &mut *g {
                crate::value::Iter::Enumerate(x, n) if out.len() == 2 => { let x = x.clone(); let Some(v) = self.next(&x)? else { return Ok(false) }; out[0] = Int(*n); out[1] = v; *n += 1; return Ok(true); }
                crate::value::Iter::Zip(v, false) if out.len() == v.len() => { for (x, o) in v.iter().zip(out) { match self.next(x)? { Some(v) => *o = v, _ => return Ok(false) } } return Ok(true); }
                crate::value::Iter::Dict(Part::Items, d, i, n) if out.len() == 2 => {
                    let d = d.d.borrow();
                    if d.len() != *n { raise!("RuntimeError", "dictionary changed size during iteration: loop over list(d.items()) instead"); }
                    while *i < d.slots() { *i += 1; if let Some((k, v)) = d.entry(*i - 1) { let (k, v) = (k.clone(), v.clone()); drop(d); out[0] = k; out[1] = v; return Ok(true); } }
                    return Ok(false);
                }
                _ => {}
            }
        }
        let Some(v) = self.next(it)? else { return Ok(false) };
        self.unpack(&v, out)?;
        Ok(true)
    }
    pub(crate) fn unpack(&mut self, v: &Value, out: &mut [Value]) -> Res<()> {
        let mut put = |x: &[Value]| -> Res<()> {
            if x.len() != out.len() { raise!("ValueError", "{} values to unpack (expected {}, got {})", if x.len() > out.len() { "too many" } else { "not enough" }, out.len(), x.len()); }
            out.iter_mut().zip(x).for_each(|(o, x)| *o = x.clone());
            Ok(())
        };
        match v { Tuple(t) => put(t), List(l) => put(&l.v.borrow()), Int(_) | Float(_) | None | Bool(_) => raise!("TypeError", "cannot unpack non-iterable {} object", v.type_name()), _ => { let x = self.collect(v)?; put(&x) } }
    }
    /// every element of an iterable
    pub fn collect(&mut self, v: &Value) -> Res<Vec<Value>> {
        match v {
            List(l) => { self.room(l.v.borrow().len(), 16)?; return Ok(l.v.borrow().clone()); } Tuple(t) => { self.room(t.len(), 16)?; return Ok(t.to_vec()); }
            Range(r) => self.room(fmt::range_len(r.0, r.1, r.2), 16)?, _ => {}
        }
        let Value::Iter(it) = self.iter(v)? else { unreachable!("iter() gives an iterator") };
        let mut out = vec![];
        while let Some(x) = self.next(&it)? { self.tick(1)?; if out.len() == out.capacity() { self.room(out.len() * 2, 16)?; } out.push(x); }
        Ok(out)
    }
    /// calls `f` for each element without collecting them
    pub fn each(&mut self, v: &Value, mut f: impl FnMut(&mut Vm, Value) -> Res<bool>) -> Res<()> {
        let Value::Iter(it) = self.iter(v)? else { unreachable!("iter() gives an iterator") };
        while let Some(x) = self.next(&it)? { self.tick(1)?; if !f(self, x)? { break; } }
        Ok(())
    }
    pub(crate) fn pairs(&mut self, v: &Value) -> Res<Vec<(Value, Value)>> {
        match v {
            Dict(d) => Ok(d.d.borrow().iter().map(|(k, v)| (k.clone(), v.clone())).collect()),
            Object(o) if matches!(o.data, Dict(_)) => self.pairs(&o.data.clone()),
            _ => { let mut out = vec![]; for x in self.collect(v)? { let mut p = [None, None]; self.unpack(&x, &mut p)?; let [k, v] = p; out.push((k, v)); } Ok(out) }
        }
    }

    // ---- dicts and sets ----
    /// hash of a dict key
    pub fn hash(&mut self, k: &Value) -> Res<u64> {
        if let Some(h) = k.hash() { return Ok(h); }
        if let Some(r) = self.dunder(k, s::__hash__, &[]) { return Ok(r?.int("__hash__() result")? as u64); }
        if let Tuple(t) = k { self.deep()?; let mut h = t.len() as u64; for x in t.iter() { h = (h.rotate_left(7) ^ self.hash(x)?).wrapping_mul(0x9e3779b97f4a7c15); } return Ok(h); }
        raise!("TypeError", "unhashable type: '{}'{}", k.type_name(), if let List(_) = k { "; use a tuple" } else { "" })
    }
    pub(crate) fn dict_find(&mut self, d: &RefCell<crate::value::Dict>, k: &Value) -> Res<(u64, Option<usize>)> {
        let h = self.hash(k)?;
        let mut other = false;
        let i = d.borrow().find_by(h, |x| x.same_key(k) || { other = true; false });
        // a different key with the same hash: equality written in the script runs without a borrow of the table
        if i.is_some() || !other || matches!(k, None | Bool(_) | Func(_) | Class(_)) { return Ok((h, i)); }
        // taken first: the comparison is script code and may change this table
        let same = d.borrow().with_hash(h);
        for c in same { if self.eq(&c, k)? { return Ok((h, d.borrow().find_by(h, |x| x.is(&c)))); } }
        Ok((h, Option::None))
    }
    pub(crate) fn dict_get(&mut self, d: &RefCell<crate::value::Dict>, k: &Value) -> Res<Option<Value>> { let i = self.dict_find(d, k)?.1; Ok(i.map(|i| d.borrow().entry(i).unwrap().1.clone())) }
    pub(crate) fn dict_set(&mut self, d: &RefCell<crate::value::Dict>, k: Value, v: Value) -> Res<()> {
        let (h, i) = self.dict_find(d, &k)?;
        match i { Some(i) => { let old = d.borrow_mut().put_at(i, v); drop(old); } _ => d.borrow_mut().push(h, k, v) }
        Ok(())
    }
    pub(crate) fn key_error(&mut self, k: &Value, d: &RefCell<crate::value::Dict>) -> Exc {
        let near = if let Str(x) = k { let known: Vec<Value> = d.borrow().iter().filter(|(k, _)| matches!(k, Str(_))).map(|e| e.0.clone()).collect(); suggest(x, known.iter().filter_map(|k| k.as_str()), true) } else { String::new() };
        let mut e = Exc::new("KeyError", format!("{}{near}", self.repr(k).unwrap_or_default()));
        if let Some(Class(c)) = self.builtins.get("KeyError") { let o = self.object(&c, Unbound); if let Object(x) = &o { x.attrs.borrow_mut().set(s::args, Value::tuple(vec![k.clone()])); } e.0.value = Some(o); }
        e
    }
    pub(crate) fn contains(&mut self, c: &Value, v: &Value) -> Res<bool> {
        Ok(match c {
            Dict(d) => self.dict_find(&d.d, v)?.1.is_some(), Set(d) => self.dict_find(&d.d, v)?.1.is_some(),
            Str(s) => match v { Str(x) => s.contains(&**x), _ => raise!("TypeError", "'in <string>' requires string as left operand, not {}", v.type_name()) },
            Range(r) => match v.as_i64() { Some(i) => { let n = fmt::range_len(r.0, r.1, r.2) as i128; let o = i as i128 - r.0 as i128; o % r.2 as i128 == 0 && o / r.2 as i128 >= 0 && o / (r.2 as i128) < n } _ => false },
            View(x) if x.0 == Part::Keys => self.dict_find(&x.1.d, v)?.1.is_some(),
            Host(h) => h.clone().contains(c, self, v)?,
            Bytes(b) => match v { Bytes(x) => x.is_empty() || b.windows(x.len()).any(|w| w == &x[..]), _ => b.iter().any(|x| Some(*x as i64) == v.as_i64()) },
            _ => {
                if let Some(r) = self.dunder(c, s::__contains__, std::slice::from_ref(v)) { let r = r?; return self.truth(&r); }
                if let (Some(d), true) = (plain(c), self.is_bare(c)) { return self.contains(&d, v); }
                if let List(l) = c { let n = l.v.borrow().len(); for i in 0..n { let x = l.v.borrow().get(i).cloned(); if let Some(x) = x { if self.eq(&x, v)? { return Ok(true); } } } return Ok(false); }
                let mut hit = false;
                self.each(c, |vm, x| { hit = vm.eq(&x, v)?; Ok(!hit) })?;
                hit
            }
        })
    }
    /// a class over a built-in that does not redefine iteration
    fn is_bare(&self, c: &Value) -> bool { matches!(c, Object(o) if o.class.lookup(s::__iter__).is_none()) }

    // ---- indexing ----
    /// `o[k]`
    pub fn index(&mut self, o: &Value, k: &Value) -> Res<Value> {
        match o {
            Dict(d) => match self.dict_get(&d.d, k)? { Some(v) => Ok(v), _ => Err(self.key_error(k, &d.d)) },
            Host(h) => h.clone().index(o, self, k),
            Object(x) => {
                if let Some(r) = self.dunder(o, s::__getitem__, std::slice::from_ref(k)) { return r; }
                match &x.data {
                    Unbound => raise!("TypeError", "'{}' object is not subscriptable", o.type_name()),
                    Dict(d) => { if let Some(v) = self.dict_get(&d.d, k)? { return Ok(v); } match self.dunder(o, s::__missing__, std::slice::from_ref(k)) { Some(r) => r, _ => Err(self.key_error(k, &d.d)) } }
                    d => self.index(&d.clone(), k),
                }
            }
            Class(_) => Ok(o.clone()), // list[int] in an annotation
            Iter(_) | Func(_) | Native(_) | Set(_) | None | Int(_) | Float(_) | Bool(_) | View(_) | Bound(_) | Module(_) => raise!("TypeError", "'{}' object is not subscriptable{}", o.type_name(), match o { Func(_) | Native(_) | Bound(_) => "; did you mean to call it?", View(_) | Iter(_) | Set(_) => "; make a list(..) first", _ => "" }),
            _ => {
                let n = self.len(o)?;
                if let Slice(p) = k {
                    let (st, end, step, len) = fmt::slice_range(p, n)?;
                    self.room(len, if let Str(_) | Bytes(_) = o { 1 } else { 16 })?;
                    let at = |i: usize| (st + i as i64 * step) as usize;
                    return Ok(match o {
                        List(l) => { let l = l.v.borrow(); if step == 1 { Value::list(l[st as usize..st as usize + len].to_vec()) } else { Value::list((0..len).map(|i| l[at(i)].clone()).collect()) } }
                        Tuple(l) => Value::tuple((0..len).map(|i| l[at(i)].clone()).collect()),
                        Bytes(b) => Bytes(Rc::new((0..len).map(|i| b[at(i)]).collect())),
                        Str(x) if x.is_ascii() => if step == 1 { Value::str(&x[st as usize..st as usize + len]) } else { let b = x.as_bytes(); Value::from((0..len).map(|i| b[at(i)] as char).collect::<String>()) },
                        Str(x) => { let c: Vec<char> = x.chars().collect(); Value::from((0..len).map(|i| c[at(i)]).collect::<String>()) }
                        Range(r) => { let g = |i: i64| r.0 + i * r.2; Range(Rc::new((g(st), g(end), step.saturating_mul(r.2)))) }
                        _ => raise!("TypeError", "'{}' object is not subscriptable", o.type_name()),
                    });
                }
                let i = self.position(o, k, n)?;
                Ok(match o {
                    List(l) => l.v.borrow()[i].clone(), Tuple(t) => t[i].clone(), Bytes(b) => Int(b[i] as i64), Range(r) => Int(r.0 + i as i64 * r.2),
                    Str(x) => if x.is_ascii() { Value::str(&x[i..i + 1]) } else { Value::from(x.chars().nth(i).unwrap().to_string()) }, _ => raise!("TypeError", "'{}' object is not subscriptable", o.type_name()),
                })
            }
        }
    }
    fn position(&mut self, o: &Value, k: &Value, n: usize) -> Res<usize> {
        let i = match k.as_i64() { Some(i) => i, _ => match self.dunder(k, s::__index__, &[]) { Some(r) => r?.int("__index__() result")?, _ => raise!("TypeError", "{} indices must be integers or slices, not {}{}", o.type_name(), k.type_name(), if let Float(_) = k { "; use int(i) or //" } else { "" }) } };
        // __index__ may have changed the list
        let n = if let List(l) = o { l.v.borrow().len() } else { n };
        let j = if i < 0 { i + n as i64 } else { i };
        if j < 0 || j >= n as i64 { raise!("IndexError", "{} index {i} out of range: it has {n} elements", o.type_name()); }
        Ok(j as usize)
    }
    /// `o[k] = v`
    pub fn set_index(&mut self, o: &Value, k: &Value, v: Value) -> Res<()> {
        match o {
            Dict(d) => { self.dict_set(&d.d, k.clone(), v)?; d.sync(); Ok(()) }
            Host(h) => h.clone().set_index(o, self, k, v),
            List(l) => {
                let mut n = l.v.borrow().len();
                if let Slice(p) = k {
                    let new = self.collect(&v)?;
                    // a generator on the right may have changed the list
                    n = l.v.borrow().len();
                    self.room(n + new.len(), 16)?;
                    let (st, _, step, len) = fmt::slice_range(p, n)?;
                    let old: Vec<Value> = if step == 1 { l.v.borrow_mut().splice(st as usize..st as usize + len, new).collect() } else {
                        if new.len() != len { raise!("ValueError", "attempt to assign sequence of size {} to extended slice of size {len}", new.len()); }
                        let mut l = l.v.borrow_mut();
                        new.into_iter().enumerate().map(|(i, x)| std::mem::replace(&mut l[(st + i as i64 * step) as usize], x)).collect()
                    };
                    drop(old);
                    return Ok(());
                }
                let i = self.position(o, k, n)?;
                let old = std::mem::replace(&mut l.v.borrow_mut()[i], v);
                drop(old);
                Ok(())
            }
            Object(x) => { if let Some(r) = self.dunder(o, s::__setitem__, &[k.clone(), v.clone()]) { return r.map(|_| ()); } if matches!(x.data, Unbound) { raise!("TypeError", "'{}' object does not support item assignment", o.type_name()); } self.set_index(&x.data.clone(), k, v) }
            _ => raise!("TypeError", "'{}' object does not support item assignment", o.type_name()),
        }
    }
    pub(crate) fn del_index(&mut self, o: &Value, k: &Value) -> Res<()> {
        match o {
            Dict(d) => { let i = self.dict_find(&d.d, k)?.1; match i { Some(i) => { let old = d.d.borrow_mut().take_at(i); drop(old); d.sync(); Ok(()) } _ => Err(self.key_error(k, &d.d)) } }
            List(l) => {
                let n = l.v.borrow().len();
                let old: Vec<Value> = if let Slice(p) = k {
                    let (st, _, step, len) = fmt::slice_range(p, n)?;
                    let gone: std::collections::HashSet<usize> = (0..len).map(|i| (st + i as i64 * step) as usize).collect();
                    let (mut keep, mut old) = (vec![], vec![]);
                    for (i, x) in l.v.take().into_iter().enumerate() { if gone.contains(&i) { old.push(x) } else { keep.push(x) } }
                    *l.v.borrow_mut() = keep;
                    old
                } else { let i = self.position(o, k, n)?; vec![l.v.borrow_mut().remove(i)] };
                drop(old);
                Ok(())
            }
            Object(x) => { if let Some(r) = self.dunder(o, s::__delitem__, std::slice::from_ref(k)) { return r.map(|_| ()); } if matches!(x.data, Unbound) { raise!("TypeError", "'{}' object does not support item deletion", o.type_name()); } self.del_index(&x.data.clone(), k) }
            _ => raise!("TypeError", "'{}' object does not support item deletion", o.type_name()),
        }
    }
    /// stable sort by `key`, values and keys kept in step
    pub(crate) fn sort(&mut self, v: Vec<Value>, key: &Value, reverse: bool) -> Res<Vec<Value>> {
        self.tick(v.len() as u64)?;
        let mut p: Vec<(Value, Value)> = Vec::with_capacity(v.len());
        for x in v { let k = if key.is_none() { x.clone() } else { self.call_pos(key, &mut [x.clone()])? }; p.push((k, x)); }
        if reverse { p.reverse(); }
        if p.iter().all(|e| matches!(e.0, Float(f) if !f.is_nan())) || p.iter().all(|e| matches!(e.0, Int(_))) || p.iter().all(|e| matches!(e.0, Str(_))) {
            p.sort_by(|a, b| match (&a.0, &b.0) { (Float(x), Float(y)) => x.partial_cmp(y).unwrap_or(Ordering::Equal), (Int(x), Int(y)) => x.cmp(y), (Str(x), Str(y)) => x.cmp(y), _ => Ordering::Equal });
        } else {
            // own merge sort: the library's may panic when a script's ordering contradicts itself
            let mut w = 1;
            while w < p.len() {
                let mut out = Vec::with_capacity(p.len());
                let mut it = p.into_iter().peekable();
                while it.peek().is_some() {
                    let a: Vec<_> = it.by_ref().take(w).collect();
                    let (mut a, mut b) = (a.into_iter().peekable(), it.by_ref().take(w).collect::<Vec<_>>().into_iter().peekable());
                    while let (Some(x), Some(y)) = (a.peek(), b.peek()) { if self.less(&y.0, &x.0)? { out.extend(b.next()); } else { out.extend(a.next()); } }
                    out.extend(a);
                    out.extend(b);
                }
                p = out;
                w *= 2;
            }
        }
        if reverse { p.reverse(); }
        Ok(p.into_iter().map(|e| e.1).collect())
    }
}
