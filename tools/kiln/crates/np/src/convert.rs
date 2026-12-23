//! Script values to arrays, dtypes, shapes and subscripts, and back.
use crate::host::{Cx, DTypeObj, Nd, Num};
use nd::{Array, DType, Ix, Operand, Scalar};
use script::{Res, Value, Vm};

/// An operand: an array (strong dtype) or a Python number (weak).
pub(crate) enum In { A(Array), S(Scalar) }
impl In {
    pub fn op(&self) -> Operand<'_> { match self { In::A(a) => Operand::Arr(a), In::S(s) => Operand::Py(*s) } }
    pub fn arr(self) -> Res<Array> { Ok(match self { In::A(a) => a, In::S(s) => Operand::Py(s).array()? }) }
}
/// Python's bool, int or float; not numpy scalars, whose dtype counts
pub(crate) fn plain(v: &Value) -> Option<Scalar> {
    match v { Value::Float(f) => Some(Scalar::Float(*f)), Value::Int(i) => Some(Scalar::Int(*i)), Value::Bool(b) => Some(Scalar::Bool(*b)), _ => None }
}
pub(crate) fn input(vm: &mut Vm, v: &Value) -> Res<In> { match plain(v) { Some(s) => Ok(In::S(s)), None => to_array(vm, v).map(In::A) } }
pub(crate) fn opt_input(vm: &mut Vm, v: &Value) -> Res<Option<In>> { if v.is_none() { Ok(None) } else { input(vm, v).map(Some) } }

/// `np.asarray(v)`: the array itself without a copy, or a new one from a number or nested sequences.
pub fn to_array(vm: &mut Vm, v: &Value) -> Res<Array> {
    if let Some(a) = v.as_host::<Nd>() { return Ok(a.0.clone()); }
    if let Some(n) = v.as_host::<Num>() { return n.array(); }
    if let Some(s) = plain(v) { return Ok(Operand::Py(s).array()?); }
    convert(vm, v, 0)
}
const RAGGED: &str = "setting an array element with a sequence. The requested array has an inhomogeneous shape after";
fn convert(vm: &mut Vm, v: &Value, depth: usize) -> Res<Array> {
    if let Value::Range(r) = v { return Ok(nd::arange(r.0.into(), r.1.into(), r.2.into())?); }
    let Some(items) = seq(vm, v)? else { return if known(v).is_some() || v.as_host::<Num>().is_some() || plain(v).is_some() { to_array(vm, v) } else { Ok(Operand::Py(number(v)).array()?) } };
    if depth >= nd::MAX_NDIM { raise!("ValueError", "the list is nested deeper than {} levels, or contains itself", nd::MAX_NDIM); }
    // rows that are arrays already are copied whole; only numbers go one by one
    if holds_arrays(vm, &items, depth)? {
        let rows = items.iter().map(|x| match known(x) { Some(a) => Ok(a), None => convert(vm, x, depth + 1) }).collect::<Res<Vec<_>>>()?;
        if rows.iter().any(|r| r.shape() != rows[0].shape()) { raise!("ValueError", "{RAGGED} {} dimensions. The detected shape was ({},) + inhomogeneous part.", depth + 1, rows.len()); }
        return Ok(nd::stack(&rows, 0)?);
    }
    let mut w = Walk { shape: vec![], out: vec![], dt: None };
    w.items(vm, &items, depth, 0)?;
    let dt = w.dt.unwrap_or(DType::F64);
    let n = w.out;
    let int = |s: &Scalar| match *s { Scalar::Int(i) => i, s => s.f64() as i64 };
    Ok(match dt {
        DType::Bool => Array::from_vec(n.iter().map(|s| s.f64() != 0.0).collect(), &w.shape)?,
        d if d.is_float() => Array::from_vec(n.iter().map(|s| s.f64()).collect::<Vec<f64>>(), &w.shape)?.as_type(d)?,
        d => Array::from_vec(n.iter().map(int).collect::<Vec<i64>>(), &w.shape)?.as_type(d)?,
    })
}
fn known(v: &Value) -> Option<Array> { v.as_host::<Nd>().map(|a| a.0.clone()) }
fn holds_arrays(vm: &mut Vm, items: &[Value], depth: usize) -> Res<bool> {
    let Some(x) = items.first() else { return Ok(false) };
    if items.iter().any(|x| x.as_host::<Nd>().is_some()) { return Ok(true); }
    if depth >= nd::MAX_NDIM { return Ok(false); }
    match x { Value::List(_) | Value::Tuple(_) => { let v = vm.collect(x)?; holds_arrays(vm, &v, depth + 1) } _ => Ok(false) }
}
/// the elements when `v` is something numpy treats as a sequence; None for a number; an error for the rest
fn seq(vm: &mut Vm, v: &Value) -> Res<Option<Vec<Value>>> {
    match v {
        Value::List(_) | Value::Tuple(_) | Value::Range(_) => vm.collect(v).map(Some),
        _ if v.as_host::<Nd>().is_some() || v.as_host::<Num>().is_some() || plain(v).is_some() => Ok(None),
        Value::Host(h) if v.as_host::<Cx>().is_some() || v.as_host::<script::Complex>().is_some() =>
            raise!("TypeError", "'{}': complex numbers work with + - * /, np.exp, np.abs, np.angle, .real, .imag and .conj() only", h.type_name()),
        Value::Host(h) if h.len().is_ok() => vm.collect(v).map(Some),
        Value::Host(h) if h.scalar().is_some() => Ok(None),
        // an instance with __len__ and __iter__ or __getitem__
        Value::Object(_) if v.as_f64().is_none() && v.as_str().is_none() && vm.len(v).is_ok() => vm.collect(v).map(Some),
        Value::Object(_) if v.as_f64().is_some() => Ok(None),
        Value::Iter(_) | Value::View(_) | Value::Set(_) => raise!("TypeError", "cannot make an array from a {}; wrap it in list(...)", v.type_name()),
        _ => raise!("TypeError", "cannot make an array from {}: arrays hold bool, int and float", if v.is_none() { "None".into() } else { v.type_name() }),
    }
}
struct Walk { shape: Vec<usize>, out: Vec<Scalar>, dt: Option<DType> }
impl Walk {
    fn items(&mut self, vm: &mut Vm, items: &[Value], depth: usize, at: usize) -> Res<()> {
        let fail = |w: &Walk| script::Exc::new("ValueError", format!("{RAGGED} {at} dimensions. The detected shape was {} + inhomogeneous part.", tuple(&w.shape[..at])));
        if self.shape.len() == at { if self.out.is_empty() { self.shape.push(items.len()); } else { return Err(fail(self)); } } else if self.shape[at] != items.len() { return Err(fail(self)); }
        vm.tick(items.len() as u64 / 16)?;
        for x in items {
            let (s, dt) = match (plain(x), x.as_host::<Num>()) {
                (Some(s), _) => (s, s.dtype()),
                (_, Some(n)) => (n.s, n.dt),
                _ => {
                    if depth + at + 1 >= nd::MAX_NDIM { raise!("ValueError", "the list is nested deeper than {} levels, or contains itself", nd::MAX_NDIM); }
                    match seq(vm, x)? {
                        Some(v) => { self.items(vm, &v, depth, at + 1)?; continue; }
                        None => match known(x) {
                            Some(a) if a.ndim() > 0 => { let v = vm.collect(x)?; self.items(vm, &v, depth, at + 1)?; continue; }
                            Some(a) => (a.item()?, a.dtype()),
                            None => { let s = number(x); (s, s.dtype()) }
                        },
                    }
                }
            };
            if self.shape.len() != at + 1 { return Err(script::Exc::new("ValueError", format!("{RAGGED} {} dimensions. The detected shape was {} + inhomogeneous part.", at + 1, tuple(&self.shape[..=at])))); }
            self.dt = Some(self.dt.map_or(dt, |d| nd::promote(d, dt)));
            self.out.push(s);
        }
        Ok(())
    }
}
fn number(v: &Value) -> Scalar { v.as_i64().map(Scalar::Int).unwrap_or_else(|| Scalar::Float(v.as_f64().unwrap_or(f64::NAN))) }
/// `(3, 4)` / `(3,)`
pub(crate) fn tuple(s: &[usize]) -> String { let t: Vec<String> = s.iter().map(|n| n.to_string()).collect(); format!("({}{})", t.join(", "), if s.len() == 1 { "," } else { "" }) }

/// To `dt`; Python ints that do not fit are an OverflowError, as in numpy.
pub(crate) fn fits(s: Scalar, dt: DType) -> Res<()> {
    match s {
        Scalar::Float(x) if !x.is_finite() && !dt.is_float() && dt != DType::Bool => if x.is_nan() { raise!("ValueError", "cannot convert float NaN to integer") } else { raise!("OverflowError", "cannot convert float infinity to integer") },
        _ => Ok(()),
    }
}
/// `np.asarray(v, dt)`
pub(crate) fn typed(vm: &mut Vm, v: &Value, dt: Option<DType>) -> Res<Array> {
    let Some(dt) = dt else { return to_array(vm, v) };
    if let Some(s) = plain(v) { fits(s, dt)?; return Ok(Operand::Py(s).array_as(dt)?); }
    let a = to_array(vm, v)?;
    if a.dtype().is_float() && !dt.is_float() && matches!(v, Value::List(_) | Value::Tuple(_)) && a.size() > 0 {
        // max keeps NaN and shows inf, -min the other one
        for m in [a.max(None, false)?, a.min(None, false)?] { fits(m.item()?, dt)?; }
    }
    if matches!(dt, DType::U8 | DType::I32 | DType::U32) && a.dtype() == DType::I64 && a.size() > 0 && v.as_host::<Nd>().is_none() && v.as_host::<Num>().is_none() {
        for m in [a.min(None, false)?, a.max(None, false)?] { Operand::Py(m.item()?).array_as(dt)?; }
    }
    Ok(a.as_type(dt)?)
}
/// a dtype argument: np.float32, float, 'f4', an array's .dtype; None stays None
pub(crate) fn dtype(v: &Value) -> Res<Option<DType>> {
    Ok(Some(match v {
        Value::None => return Ok(None),
        Value::Class(c) => DType::parse(&c.name)?,
        Value::Str(s) => DType::parse(s)?,
        _ => match v.as_host::<DTypeObj>() { Some(d) => d.0, None => raise!("TypeError", "Cannot interpret '{}' as a data type; use np.float32, 'float32', float, ...", v.type_name()) },
    }))
}
/// one integer, with numpy's words for the rest
pub(crate) fn int(v: &Value) -> Res<i64> { match v.as_i64() { Some(i) => Ok(i), None => raise!("TypeError", "'{}' object cannot be interpreted as an integer", v.type_name()) } }
/// an int or a sequence of ints
pub(crate) fn ints(vm: &mut Vm, v: &Value) -> Res<Vec<i64>> {
    if let Some(i) = v.as_i64() { return Ok(vec![i]); }
    match v {
        Value::List(_) | Value::Tuple(_) | Value::Range(_) => vm.collect(v)?.iter().map(int).collect(),
        _ => match v.as_host::<Nd>() { Some(a) if !a.0.dtype().is_float() => Ok(a.0.to_vec()), _ => int(v).map(|i| vec![i]) },
    }
}
pub(crate) fn sizes(v: &[i64]) -> Res<Vec<usize>> { v.iter().map(|&i| if i < 0 { raise!("ValueError", "negative dimensions are not allowed") } else { Ok(i as usize) }).collect() }
pub(crate) fn shape(vm: &mut Vm, v: &Value) -> Res<Vec<usize>> { sizes(&ints(vm, v)?) }
pub(crate) fn size(vm: &mut Vm, v: &Value) -> Res<Option<Vec<usize>>> { if v.is_none() { Ok(None) } else { shape(vm, v).map(Some) } }
pub(crate) fn axis(v: &Value) -> Res<Option<isize>> { if v.is_none() { Ok(None) } else { Ok(Some(int(v)? as isize)) } }
pub(crate) fn axes(vm: &mut Vm, v: &Value) -> Res<Option<Vec<isize>>> { if v.is_none() { Ok(None) } else { Ok(Some(ints(vm, v)?.into_iter().map(|i| i as isize).collect())) } }
/// the arrays of a list argument; an array gives its rows
pub(crate) fn arrays(vm: &mut Vm, v: &Value) -> Res<Vec<Array>> {
    if let Value::Iter(_) = v { raise!("TypeError", "arrays to stack must be passed as a \"sequence\" type such as list or tuple."); }
    vm.collect(v)?.iter().map(|x| to_array(vm, x)).collect()
}

/// a subscript
pub(crate) fn key(vm: &mut Vm, k: &Value) -> Res<Vec<Ix>> {
    if let Value::Tuple(t) = k { t.iter().map(|k| key1(vm, k)).collect() } else { Ok(vec![key1(vm, k)?]) }
}
fn key1(vm: &mut Vm, k: &Value) -> Res<Ix> {
    const WHAT: &str = "only integers, slices (`:`), ellipsis (`...`), numpy.newaxis (`None`) and integer or boolean arrays are valid indices";
    Ok(match k {
        Value::Int(i) => Ix::Int(*i),
        Value::Slice(s) => { let e = |v: &Value| if v.is_none() { Ok(None) } else if let Some(i) = v.as_i64() { Ok(Some(i)) } else { raise!("TypeError", "slice indices must be integers or None or have an __index__ method, not {}", v.type_name()) }; Ix::Slice(e(&s[0])?, e(&s[1])?, e(&s[2])?) }
        Value::None => Ix::New,
        Value::Ellipsis => Ix::Ellipsis,
        Value::Bool(b) => Ix::Arr(Array::scalar(*b)),
        Value::List(_) | Value::Tuple(_) | Value::Range(_) => { let a = to_array(vm, k)?; Ix::Arr(if a.size() == 0 { a.astype(DType::I64)? } else { a }) }
        _ => if let Some(n) = k.as_host::<Num>() { match n.s { Scalar::Int(i) => Ix::Int(i), Scalar::Bool(b) => Ix::Arr(Array::scalar(b)), _ => raise!("IndexError", "{WHAT}, not {}", n.dt.name()) } }
            else if let Some(a) = k.as_host::<Nd>() { if a.0.dtype().is_float() { raise!("IndexError", "arrays used as indices must be of integer (or boolean) type, not {}; use .astype(int)", a.0.dtype().name()) } Ix::Arr(a.0.clone()) }
            else if let Some(i) = k.as_i64() { Ix::Int(i) }
            else { raise!("IndexError", "{WHAT}, not {}", k.type_name()) },
    })
}

pub(crate) fn scalar_value(s: Scalar) -> Value { match s { Scalar::Bool(b) => Value::Bool(b), Scalar::Int(i) => Value::Int(i), Scalar::Float(f) => Value::Float(f) } }
/// A result: a numpy scalar when it has no dimensions, else an array.
pub fn value(a: Array) -> Value { if a.ndim() == 0 { Value::host(Num { dt: a.dtype(), s: a.at(0).expect("0-d arrays hold one element") }) } else { Value::host(Nd(a)) } }
/// The array as an `ndarray` even without dimensions, as `np.asarray(3.0)` gives.
pub fn array_value(a: Array) -> Value { Value::host(Nd(a)) }
pub(crate) fn values(v: Vec<Array>) -> Value { Value::tuple(v.into_iter().map(value).collect()) }
/// nested lists of Python numbers
pub(crate) fn to_list(vm: &mut Vm, a: &Array) -> Res<Value> {
    if a.ndim() == 0 { return Ok(scalar_value(a.item()?)); }
    vm.tick(a.len0()? as u64 / 8)?;
    if a.ndim() == 1 { return Ok(Value::list((0..a.size()).filter_map(|i| a.at(i)).map(scalar_value).collect())); }
    Ok(Value::list((0..a.len0()?).map(|i| { let r = a.get(&[Ix::Int(i as i64)])?; to_list(vm, &r) }).collect::<Res<_>>()?))
}
