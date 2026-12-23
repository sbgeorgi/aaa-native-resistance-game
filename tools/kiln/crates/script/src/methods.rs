//! Methods of the built-in types.
use crate::{value::{s::*, Dict, *}};
use std::{cell::RefCell, rc::Rc};
use Option::None as No;

const LIST: &str = "append extend insert pop remove clear index count sort reverse copy";
const TUPLE: &str = "index count";
const DICT: &str = "keys values items get setdefault update pop popitem clear copy";
const SET: &str = "add remove discard pop clear copy update union intersection difference symmetric_difference issubset issuperset isdisjoint intersection_update difference_update symmetric_difference_update";
const STR: &str = "split rsplit join strip lstrip rstrip startswith endswith replace find rfind index rindex count lower upper title capitalize swapcase center ljust rjust zfill splitlines encode format partition rpartition isdigit isalpha isalnum isspace isupper islower isnumeric isdecimal isidentifier casefold expandtabs removeprefix removesuffix translate";
const BYTES: &str = "decode hex find startswith endswith join split strip replace count index fromhex";
/// method names of a built-in type
pub(crate) fn names(ty: &str) -> impl Iterator<Item = &'static str> {
    match ty { "list" => LIST, "tuple" => TUPLE, "dict" => DICT, "set" | "frozenset" => SET, "str" => STR, "bytes" => BYTES, "float" => "is_integer as_integer_ratio", "int" | "bool" => "bit_length bit_count to_bytes is_integer", "generator" => "send throw close __next__", "iterator" | "zip" | "map" | "enumerate" => "__next__", "slice" => "indices", "range" => "index count", _ => "" }.split_whitespace()
}
/// None when the type has no such method
pub(crate) fn call(vm: &mut Vm, me: &Value, name: Sym, a: &[Value], kw: &[(Rc<str>, Value)]) -> Option<Res<Value>> {
    let r = match me {
        Value::List(l) => list(vm, l, name, a, kw), Value::Dict(d) => { let r = dict(vm, d, me, name, a, kw); if matches!(name, update | setdefault | pop | popitem | clear) { d.sync(); } r } Value::Str(s) => string(vm, s, me, name, a, kw), Value::Set(s) => set(vm, s, me, name, a),
        Value::Tuple(t) => tuple(vm, t, name, a), Value::Bytes(b) => bytes(vm, b, name, a), Value::Iter(i) => iterator(vm, i, name, a), Value::Int(_) | Value::Float(_) | Value::Bool(_) => number(me, name, a, kw),
        Value::Range(r) if matches!(name, index | count) => argc(name, a, 1, 1).and_then(|_| {
            let hit = vm.contains(me, &a[0])?;
            if name == count { return Ok(Some(Value::Int(hit as i64))); }
            if !hit { raise!("ValueError", "{} is not in range", vm.repr(&a[0])?); }
            Ok(Some(Value::Int((a[0].as_i64().unwrap() - r.0) / r.2)))
        }),
        Value::Slice(p) if name == indices => argc(name, a, 1, 1).and_then(|_| { let (a, b, c, _) = crate::fmt::slice_range(p, a[0].int("length")?.max(0) as usize)?; Ok(Some(Value::tuple(vec![Value::Int(a), Value::Int(b), Value::Int(c)]))) }),
        _ => return No,
    };
    match r { Ok(Some(_)) if !kw.is_empty() && !matches!(name, sort | popitem | split | rsplit | update | format | encode | decode | splitlines | to_bytes | from_bytes) => Some(Err(Exc::new("TypeError", format!("{}() takes no keyword arguments", name.str())))), r => r.transpose() }
}
fn argc(name: Sym, a: &[Value], lo: usize, hi: usize) -> Res<()> {
    if (lo..=hi).contains(&a.len()) { return Ok(()); }
    raise!("TypeError", "{}() takes {} argument{} but {} were given", name.str(), if lo == hi { lo.to_string() } else { format!("{lo} to {hi}") }, if hi == 1 { "" } else { "s" }, a.len())
}
fn kwarg(kw: &[(Rc<str>, Value)], n: &str) -> Option<Value> { kw.iter().find(|k| &*k.0 == n).map(|k| k.1.clone()) }
const NONE: Res<Option<Value>> = Ok(Some(Value::None));

/// index(x, start, stop) for lists and tuples
fn position(vm: &mut Vm, v: &[Value], a: &[Value], what: &str) -> Res<Option<Value>> {
    let n = v.len() as i64;
    let at = |i: usize, d: i64| -> Res<i64> { match a.get(i) { Some(x) => { let x = x.int("index")?; Ok(if x < 0 { (x + n).max(0) } else { x.min(n) }) } No => Ok(d) } };
    for i in at(1, 0)?..at(2, n)? { if vm.eq(&v[i as usize], &a[0])? { return Ok(Some(Value::Int(i))); } }
    raise!("ValueError", "{} is not in {what}", vm.repr(&a[0])?)
}
fn list(vm: &mut Vm, l: &Rc<List>, name: Sym, a: &[Value], kw: &[(Rc<str>, Value)]) -> Res<Option<Value>> {
    match name {
        append => { argc(name, a, 1, 1)?; l.v.borrow_mut().push(a[0].clone()); }
        extend => { argc(name, a, 1, 1)?; let v = vm.collect(&a[0])?; l.v.borrow_mut().extend(v); }
        insert => { argc(name, a, 2, 2)?; let i = a[0].int("index")?; let mut v = l.v.borrow_mut(); let n = v.len() as i64; v.insert(if i < 0 { (i + n).max(0) } else { i.min(n) } as usize, a[1].clone()); }
        pop => {
            argc(name, a, 0, 1)?;
            let mut v = l.v.borrow_mut();
            let n = v.len() as i64;
            let i = match a.first() { Some(i) => i.int("index")?, No => -1 };
            let j = if i < 0 { i + n } else { i };
            if n == 0 { raise!("IndexError", "pop from empty list"); }
            if j < 0 || j >= n { raise!("IndexError", "pop index {i} out of range: the list has {n} elements"); }
            return Ok(Some(v.remove(j as usize)));
        }
        remove => { argc(name, a, 1, 1)?; let v = l.v.borrow().clone(); let i = position(vm, &v, a, "list")?.unwrap().as_i64().unwrap() as usize; drop(v); if i < l.v.borrow().len() { let old = l.v.borrow_mut().remove(i); drop(old); } }
        clear => { let old = l.v.take(); drop(old); }
        index => { argc(name, a, 1, 3)?; let v = l.v.borrow().clone(); return position(vm, &v, a, "list"); }
        count => { argc(name, a, 1, 1)?; let v = l.v.borrow().clone(); let mut n = 0; for x in &v { n += vm.eq(x, &a[0])? as i64; } return Ok(Some(Value::Int(n))); }
        reverse => l.v.borrow_mut().reverse(),
        copy => return Ok(Some(Value::list(l.v.borrow().clone()))),
        sort => {
            if !a.is_empty() { raise!("TypeError", "sort() takes no positional arguments: write key=.. and reverse=.."); }
            if let Some(k) = kw.iter().find(|k| !matches!(&*k.0, "key" | "reverse")) { raise!("TypeError", "sort() got an unexpected keyword argument '{}'; signature: sort(*, key=None, reverse=False)", k.0); }
            let (key, rev) = (kwarg(kw, "key").unwrap_or_default(), kwarg(kw, "reverse").unwrap_or_default());
            let rev = vm.truth(&rev)?;
            let v = l.v.borrow().clone();
            let v = vm.sort(v, &key, rev)?;
            let old = l.v.replace(v);
            drop(old);
        }
        _ => return Ok(No),
    }
    NONE
}
fn tuple(vm: &mut Vm, t: &Rc<Tup>, name: Sym, a: &[Value]) -> Res<Option<Value>> {
    match name {
        index => { argc(name, a, 1, 3)?; position(vm, t, a, "tuple") }
        count => { argc(name, a, 1, 1)?; let mut n = 0; for x in t.iter() { n += vm.eq(x, &a[0])? as i64; } Ok(Some(Value::Int(n))) }
        _ => Ok(No),
    }
}
fn dict(vm: &mut Vm, d: &Rc<DictObj>, me: &Value, name: Sym, a: &[Value], kw: &[(Rc<str>, Value)]) -> Res<Option<Value>> {
    let view = |p| Ok(Some(Value::View(Rc::new((p, d.clone())))));
    match name {
        keys => return view(Part::Keys), values => return view(Part::Values), items => return view(Part::Items),
        get => { argc(name, a, 1, 2)?; return Ok(Some(match vm.dict_get(&d.d, &a[0])? { Some(v) => v, No => a.get(1).cloned().unwrap_or_default() })); }
        setdefault => { argc(name, a, 1, 2)?; if let Some(v) = vm.dict_get(&d.d, &a[0])? { return Ok(Some(v)); } let v = a.get(1).cloned().unwrap_or_default(); vm.dict_set(&d.d, a[0].clone(), v.clone())?; return Ok(Some(v)); }
        update => {
            argc(name, a, 0, 1)?;
            if let Some(x) = a.first() { if !x.is(me) { for (k, v) in vm.pairs(x)? { vm.dict_set(&d.d, k, v)?; } } }
            for (k, v) in kw { vm.dict_set(&d.d, Value::Str(k.clone()), v.clone())?; }
        }
        pop => {
            argc(name, a, 1, 2)?;
            let i = vm.dict_find(&d.d, &a[0])?.1;
            return match (i, a.get(1)) { (Some(i), _) => { let kv = d.d.borrow_mut().take_at(i); Ok(Some(kv.1)) } (No, Some(v)) => Ok(Some(v.clone())), _ => Err(vm.key_error(&a[0], &d.d)) };
        }
        popitem => { let last = !matches!(a.first().cloned().or_else(|| kwarg(kw, "last")), Some(Value::Bool(false))); let mut x = d.d.borrow_mut(); let n = x.slots(); let Some(i) = (0..n).map(|i| if last { n - 1 - i } else { i }).find(|i| x.entry(*i).is_some()) else { raise!("KeyError", "'popitem(): dictionary is empty'") }; let (k, v) = x.take_at(i); return Ok(Some(Value::pair(k, v))); }
        clear => { let old = d.d.take(); drop(old); }
        copy => return Ok(Some(Value::dict(d.d.borrow().clone()))),
        fromkeys => { argc(name, a, 1, 2)?; let o = RefCell::new(Dict::default()); for k in vm.collect(&a[0])? { vm.dict_set(&o, k, a.get(1).cloned().unwrap_or_default())?; } return Ok(Some(Value::dict(o.into_inner()))); }
        _ => return Ok(No),
    }
    NONE
}
fn set(vm: &mut Vm, x: &Rc<SetObj>, me: &Value, name: Sym, a: &[Value]) -> Res<Option<Value>> {
    if x.frozen && matches!(name, add | remove | discard | pop | clear | update | intersection_update | difference_update | symmetric_difference_update) { raise!("AttributeError", "'frozenset' object has no attribute '{}': it cannot change", name.str()); }
    let has = |vm: &mut Vm, d: &Value, v: &Value| vm.contains(d, v);
    let own = || -> Vec<Value> { x.d.borrow().iter().map(|e| e.0.clone()).collect() };
    match name {
        add => { argc(name, a, 1, 1)?; if vm.dict_find(&x.d, &a[0])?.1.is_none() { vm.dict_set(&x.d, a[0].clone(), Value::None)?; } }
        remove | discard => { argc(name, a, 1, 1)?; match vm.dict_find(&x.d, &a[0])?.1 { Some(i) => { let old = x.d.borrow_mut().take_at(i); drop(old); } No if name == remove => return Err(vm.key_error(&a[0], &x.d)), _ => {} } }
        pop => { let mut d = x.d.borrow_mut(); let Some(i) = (0..d.slots()).find(|i| d.entry(*i).is_some()) else { raise!("KeyError", "'pop from an empty set'") }; return Ok(Some(d.take_at(i).0)); }
        clear => { let old = x.d.take(); drop(old); }
        copy => return Ok(Some(Value::set(x.d.borrow().clone(), x.frozen))),
        update => for b in a { for v in vm.collect(b)? { if vm.dict_find(&x.d, &v)?.1.is_none() { vm.dict_set(&x.d, v, Value::None)?; } } },
        union => { let r = Value::set(x.d.borrow().clone(), false); call(vm, &r, update, a, &[]).unwrap()?; if let (true, Value::Set(r)) = (x.frozen, &r) { return Ok(Some(Value::set(r.d.take(), true))); } return Ok(Some(r)); }
        intersection | difference | intersection_update | difference_update => {
            let mut keep = own();
            for b in a { let b = vm.to_set(b)?; let mut k = vec![]; for v in keep { if has(vm, &b, &v)? == matches!(name, intersection | intersection_update) { k.push(v); } } keep = k; }
            let d = RefCell::new(Dict::default());
            for v in keep { vm.dict_set(&d, v, Value::None)?; }
            if matches!(name, intersection | difference) { return Ok(Some(Value::set(d.into_inner(), x.frozen))); }
            let old = x.d.replace(d.into_inner());
            drop(old);
        }
        symmetric_difference | symmetric_difference_update => {
            argc(name, a, 1, 1)?;
            let b = vm.to_set(&a[0])?;
            let d = RefCell::new(Dict::default());
            for (p, q) in [(me, &b), (&b, me)] { for v in vm.collect(p)? { if !has(vm, q, &v)? { vm.dict_set(&d, v, Value::None)?; } } }
            if name == symmetric_difference { return Ok(Some(Value::set(d.into_inner(), x.frozen))); }
            let old = x.d.replace(d.into_inner());
            drop(old);
        }
        issubset | issuperset | isdisjoint => {
            argc(name, a, 1, 1)?;
            let b = vm.to_set(&a[0])?;
            let (p, q) = if name == issuperset { (&b, me) } else { (me, &b) };
            for v in vm.collect(p)? { if has(vm, q, &v)? == (name == isdisjoint) { return Ok(Some(Value::Bool(false))); } }
            return Ok(Some(Value::Bool(true)));
        }
        _ => return Ok(No),
    }
    NONE
}
fn number(me: &Value, name: Sym, a: &[Value], kw: &[(Rc<str>, Value)]) -> Res<Option<Value>> {
    let little = |i: usize| -> Res<bool> { match a.get(i).cloned().or_else(|| kwarg(kw, "byteorder")) { Some(b) => Ok(b.text("byteorder")? == "little"), No => Ok(false) } };
    Ok(Some(match (name, me) {
        (is_integer, Value::Float(f)) => Value::Bool(f.is_finite() && f.fract() == 0.0),
        (is_integer, _) => Value::Bool(true),
        (bit_count, Value::Int(_) | Value::Bool(_)) => Value::Int(me.as_i64().unwrap().unsigned_abs().count_ones() as i64),
        (as_integer_ratio, Value::Float(f)) => {
            if !f.is_finite() { raise!("OverflowError", "cannot convert {f} to an integer ratio"); }
            let (mut n, mut d) = (*f, 1i64);
            while n.fract() != 0.0 && d < 1 << 61 { n *= 2.0; d *= 2; }
            if n.fract() != 0.0 || n.abs() > 9e18 { raise!("OverflowError", "the ratio does not fit 64 bits"); }
            Value::pair(Value::Int(n as i64), Value::Int(d))
        }
        (bit_length, Value::Int(_) | Value::Bool(_)) => Value::Int(64 - me.as_i64().unwrap().unsigned_abs().leading_zeros() as i64),
        (to_bytes, Value::Int(i)) => {
            let n = match a.first() { Some(n) => n.int("length")?, No => 1 };
let signed = match a.get(2).cloned().or_else(|| kwarg(kw, "signed")) { Some(v) => matches!(v, Value::Bool(true) | Value::Int(1)), No => false };
            if !(0..=1 << 20).contains(&n) { raise!("ValueError", "length must be 0 to 2**20"); }
            let bits = 64 - if *i < 0 { (!*i).leading_zeros() } else { i.leading_zeros() } as i64 + signed as i64;
            if *i < 0 && !signed { raise!("OverflowError", "can't convert negative int to unsigned; pass signed=True"); }
            if bits > 8 * n { raise!("OverflowError", "int too big to convert to {n} bytes"); }
            let mut b = i.to_le_bytes().to_vec();
            b.resize(n as usize, if *i < 0 { 255 } else { 0 });
            if !little(1)? { b.reverse(); }
            Value::Bytes(Rc::new(b))
        }
        (from_bytes, Value::Int(_)) => {
            let Some(Value::Bytes(b)) = a.first() else { raise!("TypeError", "from_bytes() needs bytes") };
            let mut b = b.to_vec();
            if !little(1)? { b.reverse(); }
            let neg = kwarg(kw, "signed").is_some_and(|v| matches!(v, Value::Bool(true))) && b.last().is_some_and(|x| *x > 127);
            let fill = if neg { 255 } else { 0 };
            while b.len() > 8 && b.last() == Some(&fill) { b.pop(); }
            if b.len() > 8 || b.len() == 8 && (b[7] > 127) != neg { raise!("OverflowError", "the integer does not fit 64 bits"); }
            b.resize(8, fill);
            Value::Int(i64::from_le_bytes(b.try_into().unwrap()))
        }
        _ => return Ok(No),
    }))
}
fn iterator(vm: &mut Vm, i: &Rc<RefCell<Iter>>, name: Sym, a: &[Value]) -> Res<Option<Value>> {
    if name == send || name == throw || name == __next__ { vm.gen_ret = Value::None; }
    match name {
        __next__ => { let v = vm.next(i)?; v.map(Some).ok_or_else(|| vm.stop()) }
        send => { argc(name, a, 1, 1)?; let v = vm.resume(i, Some(a[0].clone()), No)?; v.map(Some).ok_or_else(|| vm.stop()) }
        throw => { argc(name, a, 1, 3)?; let e = vm.exc_from(if a.len() > 1 && !a[1].is_none() { &a[1] } else { &a[0] }); let v = vm.resume(i, No, Some(e))?; v.map(Some).ok_or_else(|| vm.stop()) }
        close => match vm.resume(i, No, Some(Exc::new("GeneratorExit", ""))) { Err(e) if &*e.0.kind != "GeneratorExit" => Err(e), Ok(Some(_)) => raise!("RuntimeError", "generator ignored GeneratorExit"), _ => NONE },
        _ => Ok(No),
    }
}
fn bytes(vm: &mut Vm, b: &Rc<Vec<u8>>, name: Sym, a: &[Value]) -> Res<Option<Value>> {
    let raw = |i: usize| -> Res<Rc<Vec<u8>>> { match a.get(i) { Some(Value::Bytes(b)) => Ok(b.clone()), Some(v) => raise!("TypeError", "a bytes-like object is required, not '{}'", v.type_name()), No => raise!("TypeError", "{}() needs a bytes argument", name.str()) } };
    let at = |x: &[u8]| if x.is_empty() { Some(0) } else { b.windows(x.len()).position(|w| w == x) };
    let wrap = |v: Vec<u8>| Ok(Some(Value::Bytes(Rc::new(v))));
    Ok(Some(match name {
        fromhex => {
            argc(name, a, 1, 1)?;
            let t: Vec<u8> = a[0].text("fromhex() argument")?.bytes().filter(|c| !c.is_ascii_whitespace()).collect();
            let v: Option<Vec<u8>> = t.chunks(2).map(|c| if let [h, l] = c { Some(((*h as char).to_digit(16)? * 16 + (*l as char).to_digit(16)?) as u8) } else { No }).collect();
            match v { Some(v) => Value::Bytes(Rc::new(v)), No => raise!("ValueError", "fromhex() needs pairs of hexadecimal digits") }
        }
        decode => match std::str::from_utf8(b) { Ok(s) => Value::str(s), Err(e) => { if a.get(1).and_then(|e| e.as_str()).is_some_and(|e| e != "strict") { return Ok(Some(Value::from(String::from_utf8_lossy(b).into_owned()))); } raise!("UnicodeDecodeError", "'utf-8' codec can't decode the byte at position {}", e.valid_up_to()) } },
        hex => Value::from(b.iter().map(|x| format!("{x:02x}")).collect::<String>()),
        find => Value::Int(at(&raw(0)?).map_or(-1, |i| i as i64)),
        index => match at(&raw(0)?) { Some(i) => Value::from(i), No => raise!("ValueError", "subsection not found") },
        startswith => Value::Bool(b.starts_with(&raw(0)?)), endswith => Value::Bool(b.ends_with(&raw(0)?)),
        count => { let x = raw(0)?; let (mut n, mut i) = (0, 0); while !x.is_empty() && i + x.len() <= b.len() { if b[i..].starts_with(&x) { n += 1; i += x.len(); } else { i += 1; } } Value::Int(n) }
        join => { let mut o = vec![]; for (i, x) in vm.collect(a.first().unwrap_or(&Value::None))?.iter().enumerate() { if i > 0 { o.extend(b.iter()); } let Value::Bytes(x) = x else { raise!("TypeError", "sequence item {i}: expected bytes, {} found", x.type_name()) }; o.extend(x.iter()); } return wrap(o); }
        split => { let x = raw(0)?; if x.is_empty() { raise!("ValueError", "empty separator"); } let (mut o, mut st, mut i) = (vec![], 0, 0); while i + x.len() <= b.len() { if b[i..].starts_with(&x) { o.push(Value::Bytes(Rc::new(b[st..i].to_vec()))); i += x.len(); st = i; } else { i += 1; } } o.push(Value::Bytes(Rc::new(b[st..].to_vec()))); Value::list(o) }
        replace => { let (x, y) = (raw(0)?, raw(1)?); if x.is_empty() { raise!("ValueError", "empty search text"); } let (mut o, mut i) = (vec![], 0); while i < b.len() { if b[i..].starts_with(&x) { o.extend(y.iter()); i += x.len(); } else { o.push(b[i]); i += 1; } } return wrap(o); }
        strip => { let cut = if a.is_empty() { Rc::new(b" \t\r\n".to_vec()) } else { raw(0)? }; let s = b.iter().position(|c| !cut.contains(c)).unwrap_or(b.len()); let e = b.iter().rposition(|c| !cut.contains(c)).map_or(s, |e| e + 1); return wrap(b[s..e].to_vec()); }
        _ => return Ok(No),
    }))
}
/// byte offset of a character position, clamped like a slice bound
fn offset(x: &str, i: i64) -> usize {
    let n = if x.is_ascii() { x.len() } else { x.chars().count() } as i64;
    let i = if i < 0 { (i + n).max(0) } else { i.min(n) } as usize;
    if x.is_ascii() { i } else { x.char_indices().nth(i).map_or(x.len(), |c| c.0) }
}
fn string(vm: &mut Vm, me: &Rc<str>, v: &Value, name: Sym, a: &[Value], kw: &[(Rc<str>, Value)]) -> Res<Option<Value>> {
    let x: &str = me;
    let text = |i: usize| -> Res<&str> { match a.get(i) { Some(v) => v.text(&format!("{}() argument", name.str())), No => raise!("TypeError", "{}() takes at least {} argument{}", name.str(), i + 1, if i == 0 { "" } else { "s" }) } };
    let test = |f: fn(char) -> bool| Ok(Some(Value::Bool(!x.is_empty() && x.chars().all(f))));
    let chars = |x: &str| if x.is_ascii() { x.len() } else { x.chars().count() };
    // start and stop arguments of the searching methods
    let window = || -> Res<(usize, usize)> { let at = |i: usize, d: usize| -> Res<usize> { match a.get(i) { Some(v) if !v.is_none() => Ok(offset(x, v.int("index")?)), _ => Ok(d) } }; let (s, e) = (at(1, 0)?, at(2, x.len())?); Ok((s, e.max(s))) };
    let affix = |f: &dyn Fn(&str) -> bool| -> Res<Option<Value>> { Ok(Some(Value::Bool(match a.first() { Some(Value::Tuple(t)) => t.iter().any(|p| p.as_str().is_some_and(f)), _ => f(text(0)?) }))) };
    Ok(Some(match name {
        split | rsplit => {
            let sep = a.first().cloned().or_else(|| kwarg(kw, "sep")).unwrap_or_default();
            let max = match a.get(1).cloned().or_else(|| kwarg(kw, "maxsplit")) { Some(m) => m.int("maxsplit")?, No => -1 };
            let max = if max < 0 { usize::MAX } else { max as usize };
            let mut out: Vec<&str> = vec![];
            if sep.is_none() {
                let mut rest = if name == split { x.trim_start() } else { x.trim_end() };
                while !rest.is_empty() {
                    if out.len() == max { out.push(rest); break; }
                    if name == split { let e = rest.find(char::is_whitespace).unwrap_or(rest.len()); out.push(&rest[..e]); rest = rest[e..].trim_start(); }
                    else { let e = rest.char_indices().rev().find(|c| c.1.is_whitespace()).map_or(0, |c| c.0 + c.1.len_utf8()); out.push(&rest[e..]); rest = rest[..e].trim_end(); }
                }
                // a fully trimmed last piece may be empty
                out.retain(|p| !p.is_empty());
            } else {
                let s = sep.text("separator")?;
                if s.is_empty() { raise!("ValueError", "empty separator"); }
                if name == split { out.extend(x.splitn(max.saturating_add(1), s)); } else { out.extend(x.rsplitn(max.saturating_add(1), s)); }
            }
            if name == rsplit { out.reverse(); }
            Value::list(out.into_iter().map(Value::str).collect())
        }
        join => {
            argc(name, a, 1, 1)?;
            let (list, l);
            let l: &[Value] = match &a[0] { Value::List(v) => { list = v.v.borrow(); &list } Value::Tuple(t) => t, v => { l = vm.collect(v)?; &l } };
            let len = l.iter().map(|p| p.as_str().map_or(0, str::len)).fold(x.len().saturating_mul(l.len()), usize::saturating_add);
            vm.room(len, 1)?;
            vm.tick(l.len() as u64)?;
            let mut o = String::with_capacity(len);
            for (i, p) in l.iter().enumerate() { if i > 0 { o.push_str(x); } let Some(p) = p.as_str() else { raise!("TypeError", "sequence item {i}: expected str instance, {} found; use str(..) on each", p.type_name()) }; o.push_str(p); }
            Value::from(o)
        }
        strip | lstrip | rstrip => {
            let set: Option<Vec<char>> = match a.first() { No | Some(Value::None) => No, _ => Some(text(0)?.chars().collect()) };
            let cut = |c: char| set.as_ref().map_or(c.is_whitespace(), |s| s.contains(&c));
            let mut r = x;
            if name != rstrip { r = r.trim_start_matches(cut); }
            if name != lstrip { r = r.trim_end_matches(cut); }
            if r.len() == x.len() { v.clone() } else { Value::str(r) }
        }
        startswith => { let (s, e) = window()?; return affix(&|p| x[s..e].starts_with(p)); }
        endswith => { let (s, e) = window()?; return affix(&|p| x[s..e].ends_with(p)); }
        replace => {
            argc(name, a, 2, 3)?;
            let (p, q, n) = (text(0)?, text(1)?, match a.get(2) { Some(n) => n.int("count")?, No => -1 });
            if q.len() > p.len() { vm.room(x.len() + x.matches(p).count() * (q.len() - p.len()), 1)?; }
            Value::from(if n < 0 { x.replace(p, q) } else { x.replacen(p, q, n as usize) })
        }
        find | rfind | index | rindex => {
            let (s, e) = window()?;
            let p = text(0)?;
            match if matches!(name, find | index) { x[s..e].find(p) } else { x[s..e].rfind(p) } { Some(i) => Value::from(chars(&x[..s + i])), No if matches!(name, find | rfind) => Value::Int(-1), No => raise!("ValueError", "substring not found: {}", crate::fmt::str_repr(p)) }
        }
        count => { let (s, e) = window()?; let p = text(0)?; Value::from(if p.is_empty() { chars(&x[s..e]) + 1 } else { x[s..e].matches(p).count() }) }
        lower | casefold => Value::from(x.to_lowercase()), upper => Value::from(x.to_uppercase()),
        capitalize => { let mut c = x.chars(); Value::from(c.next().map_or(String::new(), |f| f.to_uppercase().collect::<String>() + &c.as_str().to_lowercase())) }
        title => { let mut up = true; Value::from(x.chars().flat_map(|c| { let r: Vec<char> = if up { c.to_uppercase().collect() } else { c.to_lowercase().collect() }; up = !c.is_alphabetic(); r }).collect::<String>()) }
        swapcase => Value::from(x.chars().flat_map(|c| if c.is_uppercase() { c.to_lowercase().collect::<Vec<_>>() } else { c.to_uppercase().collect() }).collect::<String>()),
        center | ljust | rjust | zfill => {
            argc(name, a, 1, 2)?;
            let gap = (a[0].int("width")?.max(0) as usize).saturating_sub(chars(x));
            let fill = if a.len() > 1 { text(1)? } else if name == zfill { "0" } else { " " };
            if chars(fill) != 1 { raise!("TypeError", "The fill character must be exactly one character long"); }
            vm.room(gap.saturating_mul(4), 1)?;
            let f = |n: usize| fill.repeat(n);
            Value::from(match name { ljust => format!("{x}{}", f(gap)), rjust => format!("{}{x}", f(gap)), center => { let w = gap + chars(x); let l = gap / 2 + (gap & w & 1); format!("{}{x}{}", f(l), f(gap - l)) } _ => { let (s, d) = if x.starts_with(['-', '+']) { x.split_at(1) } else { ("", x) }; format!("{s}{}{d}", f(gap)) } })
        }
        splitlines => { let keep = a.first().cloned().or_else(|| kwarg(kw, "keepends")).is_some_and(|k| matches!(k, Value::Bool(true))); Value::list(x.split_inclusive('\n').map(|l| Value::str(if keep { l } else { l.trim_end_matches(['\n', '\r']) })).collect()) }
        encode => {
            let how = match a.first().cloned().or_else(|| kwarg(kw, "encoding")) { Some(h) => h.text("encoding")?.to_lowercase(), No => "utf-8".into() };
            let top = match &*how { "utf-8" | "utf8" => char::MAX, "ascii" => '\x7f', "latin-1" | "latin1" | "iso-8859-1" => '\u{ff}', _ => raise!("LookupError", "unknown encoding: {how}; use utf-8, ascii or latin-1") };
            if top == char::MAX { return Ok(Some(Value::Bytes(Rc::new(x.as_bytes().to_vec())))); }
            let errors = match a.get(1).cloned().or_else(|| kwarg(kw, "errors")) { Some(e) => e.text("errors")?.to_string(), No => String::new() };
            let mut o = Vec::with_capacity(x.len());
            for c in x.chars() {
                match &*errors { _ if c <= top => o.push(c as u8), "ignore" => {} "replace" => o.push(b'?'), _ => raise!("UnicodeEncodeError", "'{how}' codec can't encode character '{c}'") }
            }
            Value::Bytes(Rc::new(o))
        }
        format => Value::from(vm.str_format(x, a, kw)?),
        partition => { let p = text(0)?; let (l, m, r) = x.split_once(p).map_or((x, "", ""), |(l, r)| (l, p, r)); Value::tuple([l, m, r].map(Value::str).to_vec()) }
        rpartition => { let p = text(0)?; let (l, m, r) = x.rsplit_once(p).map_or(("", "", x), |(l, r)| (l, p, r)); Value::tuple([l, m, r].map(Value::str).to_vec()) }
        isdecimal => return test(|c| c.is_ascii_digit()), isdigit => return test(|c| c.is_ascii_digit() || matches!(c, '\u{b2}' | '\u{b3}' | '\u{b9}' | '\u{2070}'..='\u{2079}' | '\u{2080}'..='\u{2089}')), isnumeric => return test(char::is_numeric), isalpha => return test(char::is_alphabetic), isalnum => return test(char::is_alphanumeric), isspace => return test(char::is_whitespace),
        isupper => Value::Bool(x.chars().any(char::is_uppercase) && !x.chars().any(char::is_lowercase)), islower => Value::Bool(x.chars().any(char::is_lowercase) && !x.chars().any(char::is_uppercase)),
        isidentifier => Value::Bool(x.chars().next().is_some_and(|c| c == '_' || c.is_alphabetic()) && x.chars().all(|c| c == '_' || c.is_alphanumeric())),
        expandtabs => { let n = match a.first() { Some(n) => n.int("tabsize")?.clamp(0, 100) as usize, No => 8 }; let (mut o, mut col) = (String::new(), 0); for c in x.chars() { match c { '\t' if n > 0 => { let k = n - col % n; o.extend(std::iter::repeat_n(' ', k)); col += k; } '\n' => { o.push(c); col = 0; } _ => { o.push(c); col += 1; } } } Value::from(o) }
        removeprefix => { let p = text(0)?; Value::str(x.strip_prefix(p).unwrap_or(x)) } removesuffix => { let p = text(0)?; Value::str(if p.is_empty() { x } else { x.strip_suffix(p).unwrap_or(x) }) }
        maketrans => {
            let d = RefCell::new(Dict::default());
            if let Some(Value::Dict(m)) = a.first() { for (k, v) in m.d.borrow().iter() { let k = match k { Value::Str(s) => Value::Int(s.chars().next().unwrap_or('\0') as i64), k => k.clone() }; d.borrow_mut().set(k.hash().unwrap_or(0), k, v.clone()); } }
            else { for (p, q) in text(0)?.chars().zip(text(1)?.chars()) { vm.dict_set(&d, Value::Int(p as i64), Value::from(q.to_string()))?; } if a.len() > 2 { for p in text(2)?.chars() { vm.dict_set(&d, Value::Int(p as i64), Value::None)?; } } }
            Value::dict(d.into_inner())
        }
        translate => { let Some(Value::Dict(m)) = a.first() else { raise!("TypeError", "translate() needs a table from str.maketrans") }; let mut o = String::new(); for c in x.chars() { match m.d.borrow().get(c as u64, &Value::Int(c as i64)) { Some(Value::Str(s)) => o.push_str(s), Some(Value::Int(i)) => o.extend(char::from_u32(*i as u32)), Some(_) => {} No => o.push(c) } } Value::from(o) }
        _ => return Ok(No),
    }))
}
