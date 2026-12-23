//! The `numpy` script module over `nd`: `install(&mut vm)` makes `import numpy as np` work.
//!
//! - Scripts hold [`Nd`] (an ndarray) or [`Num`] (a numpy scalar). Other crates read arguments with [`to_array`] and return arrays with
//!   [`value`]; `v.as_host::<Nd>()` gives the array without conversion, and writes through it are seen by the script.
//! - Other types can take part in np functions: a [`script::Host`] with a method `__np__(name, *args, **kw)` is asked first whenever it is
//!   an argument, or in a list that is one. `np.sin(field)` becomes `field.__np__("sin", field)`, `np.maximum.reduce(l)` `"maximum.reduce"`,
//!   `np.c_[a, b]` `"c_"`, `np.float32(field)` `"float32"`. Operators between an array and such a value go to its `binop` with `swapped` set.
//! - Unlike numpy: strings, objects and complex numbers do not fit in arrays (`np.exp(1j * a)` and `np.angle` do work), `default_rng`
//!   needs a seed, there are no warnings, and float64 scalars call their type `float`.
/// script::raise! names a private path of its crate, so it only works there
macro_rules! raise { ($k:expr, $($t:tt)*) => { return Err(script::Exc::new($k, format!($($t)*))) } }

mod convert;
mod funcs;
mod host;
mod random;
pub use convert::{array_value, to_array, value};
pub use host::{Cx, DTypeObj, Nd, Num};
pub use random::Generator;

use convert::{dtype, typed};
use host::{run, Uf, Ufunc};
use nd::{Bin, DType, Un};
use script::{Args, Class, Host, Module, Res, Value, Vm};
use std::rc::Rc;

const ONE: &[(&str, Un)] = &[("abs", Un::Abs), ("absolute", Un::Abs), ("fabs", Un::Abs), ("negative", Un::Neg), ("positive", Un::Pos), ("sign", Un::Sign), ("square", Un::Square), ("reciprocal", Un::Reciprocal), ("floor", Un::Floor), ("ceil", Un::Ceil),
    ("trunc", Un::Trunc), ("rint", Un::Rint), ("invert", Un::Invert), ("bitwise_not", Un::Invert), ("sqrt", Un::Sqrt), ("cbrt", Un::Cbrt), ("exp", Un::Exp), ("exp2", Un::Exp2), ("expm1", Un::Expm1), ("log", Un::Log), ("log2", Un::Log2), ("log10", Un::Log10),
    ("log1p", Un::Log1p), ("sin", Un::Sin), ("cos", Un::Cos), ("tan", Un::Tan), ("arcsin", Un::Asin), ("arccos", Un::Acos), ("arctan", Un::Atan), ("sinh", Un::Sinh), ("cosh", Un::Cosh), ("tanh", Un::Tanh), ("arcsinh", Un::Asinh), ("arccosh", Un::Acosh),
    ("arctanh", Un::Atanh), ("radians", Un::Radians), ("deg2rad", Un::Radians), ("degrees", Un::Degrees), ("rad2deg", Un::Degrees), ("isnan", Un::IsNan), ("isinf", Un::IsInf), ("isfinite", Un::IsFinite), ("logical_not", Un::Not)];
const TWO: &[(&str, Bin)] = &[("add", Bin::Add), ("subtract", Bin::Sub), ("multiply", Bin::Mul), ("divide", Bin::Div), ("true_divide", Bin::Div), ("floor_divide", Bin::FloorDiv), ("mod", Bin::Mod), ("remainder", Bin::Mod), ("fmod", Bin::Fmod),
    ("power", Bin::Pow), ("maximum", Bin::Max), ("minimum", Bin::Min), ("fmax", Bin::Fmax), ("fmin", Bin::Fmin), ("hypot", Bin::Hypot), ("arctan2", Bin::Atan2), ("logaddexp", Bin::LogAddExp), ("copysign", Bin::Copysign),
    ("bitwise_and", Bin::And), ("bitwise_or", Bin::Or), ("bitwise_xor", Bin::Xor), ("left_shift", Bin::Shl), ("right_shift", Bin::Shr), ("less", Bin::Lt), ("less_equal", Bin::Le), ("greater", Bin::Gt), ("greater_equal", Bin::Ge),
    ("equal", Bin::Eq), ("not_equal", Bin::Ne), ("logical_and", Bin::LogicalAnd), ("logical_or", Bin::LogicalOr), ("logical_xor", Bin::LogicalXor)];
const TYPES: [(&str, DType, &[&str]); 7] = [("bool", DType::Bool, &["bool_"]), ("uint8", DType::U8, &["ubyte"]), ("int32", DType::I32, &["intc"]), ("uint32", DType::U32, &["uintc"]),
    ("int64", DType::I64, &["int_", "intp"]), ("float32", DType::F32, &["single"]), ("float64", DType::F64, &["double"])];

/// Makes `import numpy` work in this Vm, with `numpy.linalg`, `numpy.random` and `numpy.exceptions`.
pub fn install(vm: &mut Vm) -> Res<()> {
    let exc = vm.run_source("numpy.exceptions", "<numpy>", "class AxisError(ValueError, IndexError): pass\nclass LinAlgError(ValueError): pass")?;
    let linalg = || { let m = Module::new("numpy.linalg"); for &(n, f) in funcs::LINALG { add(&m, n, f); } m.set("LinAlgError", exc.get("LinAlgError").unwrap_or_default()); m };
    let m = Module::new("numpy");
    for &(name, f) in ONE { m.set(name, Value::host(Ufunc { name, f: Uf::One(f) })); }
    for &(name, f) in TWO { m.set(name, Value::host(Ufunc { name, f: Uf::Two(f) })); }
    for &(n, f) in funcs::FUNCS { add(&m, n, f); }
    for &n in funcs::SHARED { add(&m, n, funcs::method(n).expect("SHARED names methods")); }
    let class = |d: DType| m.get(TYPES[d as usize].0).unwrap_or_default();
    for (name, d, more) in TYPES { let c = scalar_class(d); m.set(name, c.clone()); for n in more { m.set(n, c.clone()); } }
    // isinstance(x, np.integer) and the like: a tuple of classes does what the abstract base does
    let group = |v: &[DType]| Value::tuple(v.iter().map(|d| class(*d)).collect());
    let (i, f) = ([DType::I64, DType::I32, DType::U32, DType::U8], [DType::F64, DType::F32]);
    m.set("integer", group(&i));
    m.set("floating", group(&f));
    m.set("number", group(&[i.as_slice(), &f].concat()));
    m.set("generic", group(&[i.as_slice(), &f, &[DType::Bool]].concat()));
    m.set("ndarray", Class::native("ndarray", |vm, a| { let [s, d] = a.bind("ndarray(shape, dtype=None)")?; let s = convert::shape(vm, &s)?; Ok(array_value(nd::Array::zeros(&s, dtype(&d)?.unwrap_or(DType::F64))?)) }));
    m.set("dtype", Class::native("dtype", |_, a| { let [d] = a.bind("dtype(dtype)")?; Ok(Value::host(DTypeObj(dtype(&d)?.unwrap_or(DType::F64)))) }));
    for (n, x) in [("pi", std::f64::consts::PI), ("e", std::f64::consts::E), ("inf", f64::INFINITY), ("nan", f64::NAN), ("euler_gamma", 0.5772156649015329)] { m.set(n, x); }
    for (n, b) in [("True_", true), ("False_", false)] { m.set(n, Value::host(Num { dt: DType::Bool, s: b.into() })); }
    m.set("newaxis", Value::None);
    m.set("s_", Value::host(funcs::Trick::S));
    m.set("r_", Value::host(funcs::Trick::R));
    m.set("c_", Value::host(funcs::Trick::C));
    m.set("mgrid", Value::host(funcs::Trick::Mgrid));
    m.func("finfo", |_, a| {
        let [d] = a.bind("finfo(dtype)")?;
        let (d, r) = (dtype(&d)?.unwrap_or(DType::F64), Module::new("finfo"));
        let v = match d { DType::F64 => [f64::EPSILON, f64::MAX, f64::MIN, f64::MIN_POSITIVE], DType::F32 => [f32::EPSILON, f32::MAX, f32::MIN, f32::MIN_POSITIVE].map(|x| x as f64), _ => raise!("ValueError", "data type {} is not inexact; use np.iinfo", d.name()) };
        for (n, x) in ["eps", "max", "min", "tiny"].into_iter().zip(v) { r.set(n, Value::host(Num { dt: d, s: x.into() })); }
        Ok(Value::Module(Rc::new(r)))
    });
    m.func("iinfo", |_, a| {
        let [d] = a.bind("iinfo(dtype)")?;
        let (d, r) = (dtype(&d)?.unwrap_or(DType::I64), Module::new("iinfo"));
        let (lo, hi) = match d { DType::U8 => (0, 255), DType::I32 => (i32::MIN as i64, i32::MAX as i64), DType::U32 => (0, u32::MAX as i64), DType::I64 => (i64::MIN, i64::MAX), _ => raise!("ValueError", "Invalid integer data type '{}'; use np.finfo", d.name()) };
        r.set("min", lo);
        r.set("max", hi);
        Ok(Value::Module(Rc::new(r)))
    });
    m.func("errstate", |_, _| Ok(Value::host(ErrState)));
    m.set("linalg", Value::Module(Rc::new(linalg())));
    m.set("random", Value::Module(Rc::new(random::module())));
    vm.add_module("numpy.linalg", linalg());
    vm.add_module("numpy.random", random::module());
    m.set("exceptions", Value::Module(exc.clone()));
    vm.add_module("numpy", m);
    Ok(())
}
fn add(m: &Module, name: &'static str, f: funcs::F) { m.func(name, move |vm, a| match delegate(vm, name, a) { Ok(r) => r, Err(a) => run(vm, f, a) }); }

/// Hands the call to an argument that brings its own np functions, or gives the arguments back.
pub(crate) fn delegate(vm: &mut Vm, name: &str, a: Args) -> Result<Res<Value>, Args> {
    // shortcut: only the first 16 elements of a list are looked at, so that long number lists cost nothing; raise it if such values hide further back
    let inner = |v: &Value| match v { Value::List(l) => l.v.borrow().iter().take(16).find(|v| foreign(v)).cloned(), Value::Tuple(t) => t.iter().take(16).find(|v| foreign(v)).cloned(), v if foreign(v) => Some(v.clone()), _ => None };
    for v in a.pos.iter().chain(a.kw.iter().map(|k| &k.1)).filter_map(inner).collect::<Vec<_>>() {
        if let Ok(Some(_)) = vm.try_attr(&v, script::Sym::new("__np__")) {
            let mut a = a;
            a.pos.insert(0, name.into());
            return Ok(vm.method(&v, "__np__", a));
        }
    }
    Err(a)
}
fn foreign(v: &Value) -> bool {
    match v { Value::Object(_) => true, Value::Host(_) => v.as_host::<Nd>().is_none() && v.as_host::<Num>().is_none(), _ => false }
}

/// `np.float32` and the others: makes scalars, converts arrays, and names a dtype
pub(crate) fn scalar_class(d: DType) -> Value {
    thread_local! { static CLASSES: [Value; 7] = TYPES.map(|(name, d, _)| Class::native(if d == DType::F64 { "float" } else { name }, move |vm, a| {
        let a = match delegate(vm, name, a) { Ok(r) => return r, Err(a) => a };
        let [x] = a.bind("scalar(x=0)")?;
        let r = match x.as_str() {
            Some(s) => match s.trim().parse::<f64>() { Ok(f) => nd::Array::scalar(f).as_type(d)?, Err(_) => raise!("ValueError", "could not convert string to {}: '{s}'", d.name()) },
            None => typed(vm, &x, Some(d))?,
        };
        Ok(value(if x.as_host::<Nd>().is_some() { r.copy() } else { r }))
    })); }
    CLASSES.with(|c| c[d as usize].clone())
}

/// `with np.errstate(divide='ignore'):` nothing here ever warns, so it does nothing
struct ErrState;
impl Host for ErrState {
    fn type_name(&self) -> &str { "errstate" }
    fn repr(&self) -> String { "<numpy.errstate>".into() }
    fn getattr(&self, _: &Value, _: &mut Vm, name: &str) -> Res<Value> { match name { "__enter__" | "__exit__" => Ok(Value::native(name, |_, _| Ok(Value::None))), _ => Err(self.no_attr(name)) } }
}
