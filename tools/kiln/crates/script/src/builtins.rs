//! The names every script has without an import.
use crate::{fmt, stdlib, value::*};
use std::{cell::RefCell, rc::Rc};

fn class(m: &Module, name: &'static str, f: fn(&mut Vm, Args) -> Res<Value>) { m.set(name, Class::native(name, f)); }
/// at most `N` positional arguments, no keywords, missing ones Unbound
fn few<const N: usize>(name: &str, lo: usize, a: Args) -> Res<[Value; N]> {
    if !a.kw.is_empty() { raise!("TypeError", "{name}() takes no keyword arguments"); }
    if a.pos.len() < lo || a.pos.len() > N { raise!("TypeError", "{name}() takes {} arguments but {} were given", if lo == N { lo.to_string() } else { format!("{lo} to {N}") }, a.pos.len()); }
    let mut p = a.pos.into_iter();
    Ok(std::array::from_fn(|_| p.next().unwrap_or(Value::Unbound)))
}
/// takes the named keywords out; anything left is an error
fn keys<const N: usize>(name: &str, a: &mut Args, names: [&str; N]) -> Res<[Option<Value>; N]> {
    let out = names.map(|n| a.kw.iter().position(|k| &*k.0 == n).map(|i| a.kw.swap_remove(i).1));
    if let Some((k, _)) = a.kw.first() { raise!("TypeError", "{name}() got an unexpected keyword argument '{k}'{}; it takes {}", suggest(k, names.into_iter(), false), names.join(", ")); }
    Ok(out)
}
/// without the spaces around it and the `_` between two digits; a `_` anywhere else stays and fails to parse
fn plain_digits(s: &str) -> String {
    let s = s.trim();
    let c = s.as_bytes();
    let inside = |i: usize| i > 0 && c[i - 1].is_ascii_alphanumeric() && c.get(i + 1).is_some_and(u8::is_ascii_alphanumeric);
    s.char_indices().filter(|(i, c)| *c != '_' || !inside(*i)).map(|c| c.1).collect()
}
fn to_int(vm: &mut Vm, a: Args) -> Res<Value> {
    let [x, base] = if a.kw.is_empty() { few("int", 0, a)? } else { a.bind("int(x=0, base=10)")? };
    if matches!(x, Value::Unbound) { return Ok(Value::Int(0)); }
    if let Some(s) = x.as_str() {
        let t = plain_digits(s).to_lowercase();
        let radix = if let Value::Unbound = base { 10 } else { base.int("base")? };
        let (neg, d) = t.strip_prefix('-').map_or((false, t.strip_prefix('+').unwrap_or(&t)), |d| (true, d));
        let auto = radix == 0;
        let (radix, d) = match (radix, d.get(..2)) { (16 | 0, Some("0x")) => (16, &d[2..]), (8 | 0, Some("0o")) => (8, &d[2..]), (2 | 0, Some("0b")) => (2, &d[2..]), (0, _) => (10, d), _ => (radix, d) };
        if auto && radix == 10 && d.starts_with('0') && d.bytes().any(|c| c != b'0') { raise!("ValueError", "int('{s}', 0): leading zeros are ambiguous; write 0o for octal"); }
        if !(2..=36).contains(&radix) { raise!("ValueError", "int() base must be >= 2 and <= 36, or 0"); }
        return match i64::from_str_radix(d, radix as u32) { Ok(v) if !d.starts_with(['+', '-']) => Ok(Value::Int(if neg { -v } else { v })), Err(e) if matches!(e.kind(), std::num::IntErrorKind::PosOverflow) => raise!("OverflowError", "int('{s}') does not fit 64 bits"), _ => raise!("ValueError", "invalid literal for int() with base {radix}: {}", fmt::str_repr(s)) };
    }
    if let Some(i) = x.as_i64() { return Ok(Value::Int(i)); }
    if let Some(r) = vm.dunder(&x, s::__int__, &[]) { return r; }
    match x.as_f64() {
        Some(f) if f.is_nan() => raise!("ValueError", "cannot convert float NaN to integer"), Some(f) if f.is_infinite() => raise!("OverflowError", "cannot convert float infinity to integer"),
        Some(f) if f.abs() < 9.223372036854775e18 => Ok(Value::Int(f as i64)), Some(f) => raise!("OverflowError", "int({f:e}) does not fit 64 bits"),
        None => raise!("TypeError", "int() argument must be a string or a number, not '{}'", x.type_name()),
    }
}
fn to_float(vm: &mut Vm, a: Args) -> Res<Value> {
    let [x] = few("float", 0, a)?;
    if matches!(x, Value::Unbound) { return Ok(Value::Float(0.0)); }
    if let Some(f) = x.as_f64() { return Ok(Value::Float(f)); }
    if let Some(s) = x.as_str() { return match plain_digits(s).parse() { Ok(f) => Ok(Value::Float(f)), _ => raise!("ValueError", "could not convert string to float: {}", fmt::str_repr(s)) }; }
    if let Some(r) = vm.dunder(&x, s::__float__, &[]) { return r; }
    raise!("TypeError", "float() argument must be a string or a real number, not '{}'", x.type_name())
}
/// min(a, b), max(a, b) and those of a tuple
fn two(vm: &mut Vm, a: &[Value], min: bool) -> Res<Option<Value>> {
    let [x, y] = a else {
        let [Value::Tuple(t)] = a else { return Ok(None) };
        vm.tick(t.len() as u64)?;
        let Some((mut best, rest)) = t.split_first() else { return Ok(None) };
        for x in rest { if if min { vm.less(x, best)? } else { vm.less(best, x)? } { best = x; } }
        return Ok(Some(best.clone()));
    };
    Ok(Some(if if min { vm.less(y, x)? } else { vm.less(x, y)? } { y } else { x }.clone()))
}
fn extreme(vm: &mut Vm, name: &'static str, mut a: Args) -> Res<Value> {
    let [key, default] = keys(name, &mut a, ["key", "default"])?;
    let v = if a.pos.len() == 1 { vm.collect(&a.pos[0])? } else { a.pos };
    let mut best: Option<(Value, Value)> = None;
    for x in v {
        let k = match &key { Some(k) if !k.is_none() => vm.call(k, vec![x.clone()])?, _ => x.clone() };
        let better = match &best { None => true, Some((b, _)) => if name == "min" { vm.less(&k, b)? } else { vm.less(b, &k)? } };
        if better { best = Some((k, x)); }
    }
    match (best, default) { (Some(b), _) => Ok(b.1), (None, Some(d)) => Ok(d), _ => raise!("ValueError", "{name}() iterable argument is empty; pass default=.. to allow that") }
}
fn sum(vm: &mut Vm, mut a: Args) -> Res<Value> {
    let [start] = keys("sum", &mut a, ["start"])?;
    let [it, s0] = few("sum", 1, a)?;
    let mut acc = start.unwrap_or(if let Value::Unbound = s0 { Value::Int(0) } else { s0 });
    if let Value::Str(_) = acc { raise!("TypeError", "sum() can't sum strings [use ''.join(seq) instead]"); }
    // floats are summed with compensation, as CPython does since 3.12
    let mut comp = 0.0;
    vm.each(&it, |vm, x| {
        acc = match (&acc, &x) {
            (Value::Int(a), Value::Int(b)) if a.checked_add(*b).is_some() => Value::Int(a + b),
            (Value::Float(a), Value::Float(x)) => { let t = a + x; comp += if a.abs() >= x.abs() { (a - t) + x } else { (x - t) + a }; Value::Float(t) }
            (Value::Float(a), Value::Int(x)) => Value::Float(a + *x as f64),
            (Value::Int(a), Value::Float(x)) => Value::Float(*a as f64 + x),
            (a, x) => { let a = if let (Value::Float(f), true) = (a, comp != 0.0) { let v = Value::Float(f + comp); comp = 0.0; v } else { a.clone() }; vm.binop(Op::Add, &a, x)? }
        };
        Ok(true)
    })?;
    Ok(match acc { Value::Float(f) if comp != 0.0 && comp.is_finite() => Value::Float(f + comp), v => v })
}
pub(crate) fn round(x: &Value, n: Option<i64>) -> Res<Value> {
    let Some(n) = n else {
        if let Some(i) = x.as_i64() { return Ok(Value::Int(i)); }
        let f = x.num("round() argument")?.round_ties_even();
        if !(f.abs() < 9.2e18) { raise!("OverflowError", "cannot convert float {f} to integer"); }
        return Ok(Value::Int(f as i64));
    };
    let n = n.max(-1000);
    if let Some(i) = x.as_i64() {
        if n >= 0 { return Ok(Value::Int(i)); }
        let Some(p) = 10i64.checked_pow((-n).min(100) as u32) else { return Ok(Value::Int(0)) };
        let (q, r) = (i.div_euclid(p), i.rem_euclid(p));
        return (q + (r > p - r || r == p - r && q % 2 != 0) as i64).checked_mul(p).map(Value::Int).ok_or_else(|| Exc::new("OverflowError", "round() result does not fit 64 bits"));
    }
    let f = x.num("round() argument")?;
    if !f.is_finite() || n > 400 { return Ok(Value::Float(f)); }
    // the decimal text is correctly rounded, which multiplying by a power of ten is not
    Ok(Value::Float(if n >= 0 { format!("{f:.*}", n as usize).parse().unwrap() } else { let p = 10f64.powi((-n).min(400) as i32); if p.is_infinite() { 0.0 } else { (f / p).round_ties_even() * p } }))
}
fn print(vm: &mut Vm, mut a: Args) -> Res<Value> {
    let [sep, end, file, _] = keys("print", &mut a, ["sep", "end", "file", "flush"])?;
    let sep = match &sep { Some(Value::None) | None => " ", Some(s) => s.text("sep")? };
    let mut o = String::new();
    for (i, x) in a.pos.iter().enumerate() { if i > 0 { o.push_str(sep); } o += &vm.str(x)?; }
    o.push_str(match &end { Some(Value::None) | None => "\n", Some(s) => s.text("end")? });
    match file { Some(f) if !f.is_none() => { vm.method(&f, "write", vec![Value::from(o)])?; } _ => (vm.stdout)(&o) }
    Ok(Value::None)
}
fn iter_of(vm: &mut Vm, v: &Value) -> Res<Rc<RefCell<Iter>>> { let Value::Iter(i) = vm.iter(v)? else { unreachable!("iter() gives an iterator") }; Ok(i) }

pub(crate) fn fill(m: &Module) {
    class(m, "object", |vm, a| { let _: [Value; 0] = few("object", 0, a)?; let c = vm.builtins.get("object"); let Some(Value::Class(c)) = c else { unreachable!() }; Ok(vm.object(&c, Value::Unbound)) });
    class(m, "int", to_int);
    class(m, "float", to_float);
    class(m, "bool", |vm, a| { let [x] = few("bool", 0, a)?; Ok(Value::Bool(vm.truth(&x)?)) });
    class(m, "str", |vm, a| { let [x, enc, _] = few("str", 0, a)?; Ok(match (&x, enc) { (Value::Unbound, _) => Value::str(""), (Value::Str(_), _) => x, (Value::Bytes(_), Value::Str(_)) => vm.method(&x, "decode", vec![])?, _ => Value::from(vm.str(&x)?) }) });
    class(m, "bytes", |vm, a| {
        let [x, _] = few("bytes", 0, a)?;
        Ok(Value::Bytes(Rc::new(match &x {
            Value::Unbound => vec![], Value::Bytes(b) => b.to_vec(), Value::Str(s) => s.as_bytes().to_vec(), Value::Int(n) => { vm.room((*n).max(0) as usize, 1)?; vec![0; (*n).max(0) as usize] }
            _ => vm.collect(&x)?.iter().map(|v| match v.as_i64() { Some(b @ 0..=255) => Ok(b as u8), _ => raise!("ValueError", "bytes must be in range(0, 256)") }).collect::<Res<_>>()?,
        })))
    });
    class(m, "list", |vm, a| { let [x] = few("list", 0, a)?; Ok(Value::list(if let Value::Unbound = x { vec![] } else { vm.collect(&x)? })) });
    class(m, "tuple", |vm, a| { let [x] = few("tuple", 0, a)?; Ok(match x { Value::Unbound => Value::tuple(vec![]), Value::Tuple(_) => x, _ => Value::tuple(vm.collect(&x)?) }) });
    class(m, "dict", |vm, a| { let d = Value::dict(Dict::default()); crate::methods::call(vm, &d, s::update, &a.pos, &a.kw).unwrap()?; Ok(d) });
    for frozen in [false, true] {
        let n = if frozen { "frozenset" } else { "set" };
        m.set(n, Class::native(n, move |vm, a| { let [x] = few(n, 0, a)?; let s = Value::set(Dict::default(), false); if !matches!(x, Value::Unbound) { crate::methods::call(vm, &s, s::update, &[x], &[]).unwrap()?; } let Value::Set(s) = &s else { unreachable!() }; Ok(Value::set(s.d.take(), frozen)) }));
    }
    class(m, "range", |vm, a| {
        let [x, y, z] = few("range", 1, a)?;
        let mut i = |v: &Value| match vm.dunder(v, s::__index__, &[]) { Some(r) => r?.int("__index__() result"), None => v.int("range() argument") };
        let (s, e, st) = match (&y, &z) { (Value::Unbound, _) => (0, i(&x)?, 1), (_, Value::Unbound) => (i(&x)?, i(&y)?, 1), _ => (i(&x)?, i(&y)?, i(&z)?) };
        if st == 0 { raise!("ValueError", "range() arg 3 must not be zero"); }
        Ok(Value::Range(Rc::new((s, e, st))))
    });
    class(m, "slice", |_, a| { let [x, y, z] = few("slice", 1, a)?; let or = |v| if let Value::Unbound = v { Value::None } else { v }; if [&x, &y, &z].iter().any(|v| matches!(v, Value::Slice(_))) { raise!("TypeError", "slice bounds must be integers or None, not slice"); } Ok(Value::Slice(Rc::new(if let Value::Unbound = y { [Value::None, x, Value::None] } else { [x, y, or(z)] }))) });
    class(m, "type", |vm, a| { let [x] = few("type", 1, a)?; Ok(vm.type_of(&x)) });
    class(m, "property", |_, a| { let [g, s] = a.bind("property(fget, fset=None)")?; Ok(Value::Desc(Rc::new(Desc::Property(g, s)))) });
    class(m, "staticmethod", |_, a| { let [f] = few("staticmethod", 1, a)?; Ok(Value::Desc(Rc::new(Desc::Static(f)))) });
    class(m, "classmethod", |_, a| { let [f] = few("classmethod", 1, a)?; Ok(Value::Desc(Rc::new(Desc::ClassMethod(f)))) });
    class(m, "super", |_, a| { let [c, o] = few("super", 2, a)?; let Value::Class(c) = c else { raise!("TypeError", "super() needs a class") }; Ok(Value::Desc(Rc::new(Desc::Super(c, o)))) });
    class(m, "enumerate", |vm, a| { let [x, n] = a.bind("enumerate(iterable, start=0)")?; Ok(Iter::Enumerate(iter_of(vm, &x)?, n.int("start")?).into()) });
    class(m, "zip", |vm, mut a| { let [st] = keys("zip", &mut a, ["strict"])?; let v = a.pos.iter().map(|x| iter_of(vm, x)).collect::<Res<_>>()?; Ok(Iter::Zip(v, matches!(st, Some(Value::Bool(true)))).into()) });
    class(m, "map", |vm, mut a| { if a.pos.len() < 2 { raise!("TypeError", "map() must have at least two arguments"); } let f = a.pos.remove(0); let v = a.pos.iter().map(|x| iter_of(vm, x)).collect::<Res<_>>()?; Ok(Iter::Map(f, v).into()) });
    class(m, "filter", |vm, a| { let [f, x] = few("filter", 2, a)?; Ok(Iter::Filter(f, iter_of(vm, &x)?).into()) });
    for n in ["NoneType", "function", "method", "builtin_function_or_method", "module", "generator", "ellipsis"] { m.set(n, Class::native(n, move |_, _| raise!("TypeError", "cannot create '{n}' instances"))); }

    m.pos("len", 1, 1, |vm, a| Ok(Value::from(vm.len(&a[0])?)));
    m.pos("abs", 1, 1, |vm, a| match &a[0] {
        Value::Float(f) => Ok(Value::Float(f.abs())), Value::Int(i) if *i != i64::MIN => Ok(Value::Int(i.abs())), Value::Bool(b) => Ok(Value::Int(*b as i64)),
        x => { if let Some(r) = vm.dunder(x, s::__abs__, &[]) { return r; } if let Value::Host(_) = x { let f = vm.getattr(x, s::__abs__)?; return vm.call(&f, vec![]); } raise!("TypeError", "bad operand type for abs(): '{}'", x.type_name()) }
    });
    m.pos("all", 1, 1, |vm, a| { let mut r = true; vm.each(&a[0], |vm, x| { r = vm.truth(&x)?; Ok(r) })?; Ok(Value::Bool(r)) });
    m.pos("any", 1, 1, |vm, a| { let mut r = false; vm.each(&a[0], |vm, x| { r = vm.truth(&x)?; Ok(!r) })?; Ok(Value::Bool(r)) });
    m.raw("min", NativeFn::Quick(|vm, a| two(vm, a, true), |vm, a| extreme(vm, "min", a)));
    m.raw("max", NativeFn::Quick(|vm, a| two(vm, a, false), |vm, a| extreme(vm, "max", a)));
    m.func("sum", sum);
    m.func("print", print);
    m.pos("bin", 1, 1, |_, a| Ok(Value::from(fmt::format_plain(&Value::Int(a[0].int("bin() argument")?), "#b")?)));
    m.pos("oct", 1, 1, |_, a| Ok(Value::from(fmt::format_plain(&Value::Int(a[0].int("oct() argument")?), "#o")?)));
    m.pos("hex", 1, 1, |_, a| Ok(Value::from(fmt::format_plain(&Value::Int(a[0].int("hex() argument")?), "#x")?)));
    m.pos("callable", 1, 1, |vm, a| Ok(Value::Bool(match &a[0] { Value::Func(_) | Value::Native(_) | Value::Bound(_) | Value::Class(_) => true, Value::Object(o) => o.class.lookup(s::__call__).is_some(), Value::Host(_) => vm.find_attr(&a[0], s::__call__)?.is_some(), _ => false })));
    m.pos("chr", 1, 1, |_, a| match u32::try_from(a[0].int("chr() argument")?).ok().and_then(char::from_u32) { Some(c) => Ok(Value::from(c.to_string())), None => raise!("ValueError", "chr() arg not in range(0x110000)") });
    m.pos("ord", 1, 1, |_, a| { let s = a[0].text("ord() argument")?; let mut c = s.chars(); match (c.next(), c.next()) { (Some(c), None) => Ok(Value::Int(c as i64)), _ => raise!("TypeError", "ord() expected a character, but string of length {} found", s.chars().count()) } });
    m.pos("divmod", 2, 2, |vm, a| { let q = vm.binop(Op::FloorDiv, &a[0], &a[1])?; Ok(Value::pair(q, vm.binop(Op::Mod, &a[0], &a[1])?)) });
    m.pos("pow", 2, 3, |vm, a| {
        if a.len() == 2 { return vm.binop(Op::Pow, &a[0], &a[1]); }
        let (b, mut e, n) = (a[0].int("pow() base")?, a[1].int("pow() exponent")?, a[2].int("pow() modulus")? as i128);
        if n == 0 { raise!("ValueError", "pow() 3rd argument cannot be 0"); }
        let (sign, n) = (n, n.abs());
        let (mut r, mut b) = (1 % n, (b as i128).rem_euclid(n));
        if e < 0 {
            // extended Euclid: b * x = gcd (mod n)
            let (mut g, mut h, mut x, mut y) = (b, n, 1i128, 0i128);
            while h != 0 { let q = g / h; (g, h, x, y) = (h, g - q * h, y, x - q * y); }
            if g != 1 { raise!("ValueError", "base is not invertible for the given modulus"); }
            (b, e) = (x.rem_euclid(n), e.checked_neg().ok_or_else(|| Exc::new("OverflowError", "pow() exponent is too small"))?);
        }
        while e > 0 { if e & 1 == 1 { r = r * b % n; } b = b * b % n; e >>= 1; }
        Ok(Value::Int((if sign < 0 && r != 0 { r + sign } else { r }) as i64))
    });
    m.func("round", |vm, a| {
        let [x, n] = a.bind("round(number, ndigits=None)")?;
        let n = if n.is_none() { None } else { Some(n.int("ndigits")?) };
        if let Some(r) = vm.dunder(&x, s::__round__, &n.map(Value::Int).into_iter().collect::<Vec<_>>()) { return r; }
        if let (Value::Host(h), None) = (&x, x.as_f64()) { return h.clone().method(&x, vm, "__round__", n.map(Value::Int).into_iter().collect::<Vec<_>>().into()); }
        round(&x, n)
    });
    m.pos("getattr", 2, 3, |vm, a| { let n = Sym::new(a[1].text("attribute name")?); if a.len() == 2 { return vm.getattr(&a[0], n); } Ok(vm.try_attr(&a[0], n)?.unwrap_or_else(|| a[2].clone())) });
    m.pos("hasattr", 2, 2, |vm, a| Ok(Value::Bool(vm.try_attr(&a[0], Sym::new(a[1].text("attribute name")?))?.is_some())));
    m.pos("setattr", 3, 3, |vm, a| { vm.setattr(&a[0], Sym::new(a[1].text("attribute name")?), a[2].clone())?; Ok(Value::None) });
    m.pos("delattr", 2, 2, |vm, a| { vm.delattr(&a[0], Sym::new(a[1].text("attribute name")?))?; Ok(Value::None) });
    m.pos("vars", 1, 1, |vm, a| vm.find_attr(&a[0], s::__dict__)?.ok_or_else(|| Exc::new("TypeError", "vars() argument must have __dict__ attribute")));
    m.pos("dir", 1, 1, |vm, a| { let mut d = vm.dir(&a[0]); d.sort(); d.dedup(); Ok(Value::list(d.into_iter().map(Value::Str).collect())) });
    m.pos("isinstance", 2, 2, |vm, a| Ok(Value::Bool(vm.isinstance(&a[0], &a[1])?)));
    m.pos("issubclass", 2, 2, |_, a| { let l = if let Value::Tuple(t) = &a[1] { t.to_vec() } else { vec![a[1].clone()] }; let Value::Class(c) = &a[0] else { raise!("TypeError", "issubclass() arg 1 must be a class") }; Ok(Value::Bool(l.iter().any(|b| matches!(b, Value::Class(b) if c.is(b) || c.ctor.is_some() && b.ctor.is_some() && *c.name == *"bool" && *b.name == *"int" || &*b.name == "object")))) });
    m.pos("iter", 1, 2, |vm, a| { if a.len() == 1 { return vm.iter(&a[0]); } let (f, end) = (a[0].clone(), a[1].clone()); Ok(Value::iter(move |vm| { let v = vm.call(&f, vec![])?; Ok(if vm.eq(&v, &end)? { None } else { Some(v) }) })) });
    m.pos("next", 1, 2, |vm, a| {
        vm.gen_ret = Value::None;
        let v = match &a[0] { Value::Iter(i) => vm.next(i)?, o => match vm.dunder(o, s::__next__, &[]) { Some(Err(e)) if &*e.0.kind == "StopIteration" => None, Some(r) => Some(r?), None => raise!("TypeError", "'{}' object is not an iterator; use iter(..) first", o.type_name()) } };
        match (v, a.get(1)) { (Some(v), _) => Ok(v), (None, Some(d)) => Ok(d.clone()), _ => Err(vm.stop()) }
    });
    m.pos("reversed", 1, 1, |vm, a| {
        if let Some(r) = vm.dunder(&a[0], s::__reversed__, &[]) { return r; }
        if let Value::Range(r) = &a[0] { let n = fmt::range_len(r.0, r.1, r.2) as i64; return Ok(Iter::Range(r.0 + (n - 1).max(0) * r.2, n, -r.2).into()); }
        if let Value::Iter(_) | Value::Set(_) = &a[0] { raise!("TypeError", "'{}' object is not reversible; use list(..) first", a[0].type_name()); }
        let mut v = vm.collect(&a[0])?;
        v.reverse();
        vm.iter(&Value::list(v))
    });
    m.func("sorted", |vm, mut a| { let [key, rev] = keys("sorted", &mut a, ["key", "reverse"])?; let [x] = few("sorted", 1, a)?; let v = vm.collect(&x)?; let rev = vm.truth(&rev.unwrap_or_default())?; Ok(Value::list(vm.sort(v, &key.unwrap_or_default(), rev)?)) });
    m.pos("hash", 1, 1, |vm, a| Ok(Value::Int(match &a[0] { v @ (Value::Int(_) | Value::Bool(_) | Value::Float(_)) => crate::stdlib::hash_number(v), v => vm.hash(v)? as i64 })));
    m.pos("id", 1, 1, |_, a| Ok(Value::Int(a[0].id())));
    m.pos("ascii", 1, 1, |vm, a| Ok(Value::from(fmt::ascii(&vm.repr(&a[0])?))));
    m.pos("repr", 1, 1, |vm, a| Ok(Value::from(vm.repr(&a[0])?)));
    m.pos("format", 1, 2, |vm, a| { let s = match a.get(1) { Some(s) => s.text("format spec")?, None => "" }; Ok(Value::from(vm.format(&a[0], s)?)) });
    m.func("open", stdlib::open);
    m.pos("input", 0, 1, |_, _| raise!("EOFError", "scripts have no keyboard input"));
    m.func("NotImplemented", |_, _| raise!("TypeError", "NotImplemented is not callable; did you mean raise NotImplementedError?"));
    m.set("Ellipsis", Value::Ellipsis);
    m.set("__debug__", true);
}
