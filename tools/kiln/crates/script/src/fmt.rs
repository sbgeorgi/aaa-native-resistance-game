//! Values as text: repr, str, format specs, `%`. Digit for digit what CPython prints.
use crate::value::*;
use std::rc::Rc;

pub(crate) fn range_len(a: i64, b: i64, step: i64) -> usize {
    let (a, b, s) = (a as i128, b as i128, step as i128);
    (if s > 0 && a < b { (b - a + s - 1) / s } else if s < 0 && a > b { (a - b - s - 1) / -s } else { 0 }) as usize
}
/// start, stop, step and length of a slice over `n` elements, as Python's slice.indices; for Hosts too
pub fn slice_range(p: &[Value; 3], n: usize) -> Res<(i64, i64, i64, usize)> {
    let get = |v: &Value| -> Res<Option<i64>> { if v.is_none() { Ok(None) } else { v.as_i64().map(Some).ok_or_else(|| Exc::new("TypeError", format!("slice indices must be integers or None, not {}", v.type_name()))) } };
    let (n, step) = (n as i64, get(&p[2])?.unwrap_or(1).max(-i64::MAX));
    if step == 0 { raise!("ValueError", "slice step cannot be zero"); }
    let (lo, hi) = if step < 0 { (-1, n - 1) } else { (0, n) };
    let fix = |v: Option<i64>, d: i64| v.map_or(d, |v| if v < 0 { v.saturating_add(n).max(lo) } else { v.min(hi) });
    let (a, b) = (fix(get(&p[0])?, if step < 0 { hi } else { lo }), fix(get(&p[1])?, if step < 0 { lo } else { hi }));
    Ok((a, b, step, range_len(a, b, step)))
}

/// shortest digits that read back the same, in Python's layout
pub fn float_repr(f: f64) -> String {
    if f.is_nan() { return "nan".into(); }
    if f.is_infinite() { return if f > 0.0 { "inf" } else { "-inf" }.into(); }
    if f == 0.0 || (1e-4..1e16).contains(&f.abs()) { return if f == f.trunc() { format!("{f}.0") } else { format!("{f}") }; }
    exponent(&format!("{f:e}"))
}
/// Rust writes 1e5, Python 1e+05
fn exponent(e: &str) -> String { let (m, x) = e.split_once('e').unwrap(); let x: i32 = x.parse().unwrap(); format!("{m}e{}{:02}", if x < 0 { '-' } else { '+' }, x.abs()) }
/// C's %g; `dot` is Python's variant for a precision without a type, which always looks like a float
fn general(f: f64, prec: usize, alt: bool, dot: bool) -> String {
    let p = prec.max(1);
    let e = format!("{f:.*e}", p - 1);
    let (m, x) = e.split_once('e').unwrap();
    let x: i32 = x.parse().unwrap();
    let trim = |s: String| if alt || !s.contains('.') { s } else { s.trim_end_matches('0').trim_end_matches('.').to_string() };
    if x < -4 || x >= p as i32 - dot as i32 { return exponent(&format!("{}e{x}", trim(m.into()))); }
    let s = trim(format!("{f:.*}", (p as i32 - 1 - x) as usize));
    if dot && !s.contains('.') { s + ".0" } else { s }
}

struct Spec { fill: char, align: Option<char>, sign: char, alt: bool, width: usize, comma: Option<char>, prec: Option<usize>, ty: Option<char> }
fn parse_spec(s: &str, of: &Value) -> Res<Spec> {
    let c: Vec<char> = s.chars().collect();
    let mut i = 0;
    let mut o = Spec { fill: ' ', align: None, sign: '-', alt: false, width: 0, comma: None, prec: None, ty: None };
    let is_align = |x: Option<&char>| x.is_some_and(|x| "<>=^".contains(*x));
    if is_align(c.get(1)) { o.fill = c[0]; o.align = Some(c[1]); i = 2; } else if is_align(c.first()) { o.align = Some(c[0]); i = 1; }
    if let Some(x) = c.get(i).filter(|x| "+- ".contains(**x)) { o.sign = *x; i += 1; }
    if c.get(i) == Some(&'#') { o.alt = true; i += 1; }
    if c.get(i) == Some(&'0') { if i == 0 || !is_align(c.get(1)) { o.fill = '0'; } if o.align.is_none() { o.align = Some('='); } i += 1; }
    let num = |i: &mut usize| { let st = *i; while c.get(*i).is_some_and(|x| x.is_ascii_digit()) { *i += 1; } c[st..*i].iter().collect::<String>().parse::<usize>().ok() };
    o.width = num(&mut i).unwrap_or(0);
    if let Some(x) = c.get(i).filter(|x| ",_".contains(**x)) { o.comma = Some(*x); i += 1; }
    if c.get(i) == Some(&'.') { i += 1; o.prec = num(&mut i); if o.prec.is_none() { raise!("ValueError", "Format specifier missing precision: '{s}'"); } }
    if let Some(x) = c.get(i) { o.ty = Some(*x); i += 1; }
    if i < c.len() || o.width > 100_000 || o.prec.is_some_and(|p| p > 10_000) { raise!("ValueError", "Invalid format specifier '{s}' for object of type '{}'", of.type_name()); }
    Ok(o)
}
fn pad(o: &Spec, neg: &str, body: String, def: char) -> String {
    let n = neg.chars().count() + body.chars().count();
    let gap = o.width.saturating_sub(n);
    let fill = |k: usize| std::iter::repeat_n(o.fill, k).collect::<String>();
    match o.align.unwrap_or(def) { '<' => format!("{neg}{body}{}", fill(gap)), '^' => format!("{}{neg}{body}{}", fill(gap / 2), fill(gap - gap / 2)), '=' => format!("{neg}{}{body}", fill(gap)), _ => format!("{}{neg}{body}", fill(gap)) }
}
/// digits before the point in groups of `every`
fn group(s: &str, sep: char, every: usize) -> String {
    let end = s.find(|c: char| !c.is_ascii_alphanumeric()).unwrap_or(s.len());
    let mut out = String::new();
    for (i, c) in s[..end].chars().enumerate() { if i > 0 && (end - i) % every == 0 { out.push(sep); } out.push(c); }
    out + &s[end..]
}
fn bad<T>(ty: char, of: &Value) -> Res<T> { raise!("ValueError", "Unknown format code '{ty}' for object of type '{}'", of.type_name()) }
pub(crate) fn format_plain(v: &Value, spec: &str) -> Res<String> {
    if !matches!(v, Value::Int(_) | Value::Float(_) | Value::Bool(_) | Value::Str(_)) { raise!("TypeError", "unsupported format string passed to {}.__format__: '{spec}'; format its parts, or str(x)", v.type_name()); }
    format_spec(v, parse_spec(spec, v)?)
}
fn format_spec(v: &Value, o: Spec) -> Res<String> {
    let sign = |neg: bool| if neg { "-" } else if o.sign == '-' { "" } else if o.sign == '+' { "+" } else { " " };
    let grouped = |s: String, every: usize, used: usize| {
        let Some(sep) = o.comma else { return s };
        // zero fill takes part in the grouping
        let digits = s.find(|c: char| !c.is_ascii_alphanumeric()).unwrap_or(s.len());
        let room = if o.fill == '0' && o.align == Some('=') { o.width.saturating_sub(used + s.len() - digits) } else { 0 };
        let mut n = room * every / (every + 1);
        while n + n.saturating_sub(1) / every < room { n += 1; }
        group(&("0".repeat(n.saturating_sub(digits)) + &s), sep, every)
    };
    match v {
        Value::Int(_) | Value::Bool(_) if !matches!(o.ty, Some('e' | 'E' | 'f' | 'F' | 'g' | 'G' | '%')) => {
            let i = v.as_i64().unwrap();
            let u = i.unsigned_abs();
            if o.prec.is_some() { raise!("ValueError", "Precision not allowed in integer format specifier"); }
            if o.comma == Some(',') && matches!(o.ty, Some('x' | 'X' | 'b' | 'o')) { raise!("ValueError", "Cannot specify ',' with '{}'.", o.ty.unwrap()); }
            let (pre, d, every) = match o.ty { None | Some('d' | 'n') => ("", u.to_string(), 3), Some('x') => ("0x", format!("{u:x}"), 4), Some('X') => ("0X", format!("{u:X}"), 4), Some('b') => ("0b", format!("{u:b}"), 4), Some('o') => ("0o", format!("{u:o}"), 4),
                Some('c') => return Ok(pad(&o, "", char::from_u32(i as u32).map(String::from).unwrap_or_default(), '<')), Some(t) => return bad(t, v) };
            let head = format!("{}{}", sign(i < 0), if o.alt { pre } else { "" });
            let d = grouped(d, every, head.len());
            Ok(pad(&o, &head, d, '>'))
        }
        Value::Int(_) | Value::Float(_) | Value::Bool(_) => {
            let f = v.as_f64().unwrap();
            let a = f.abs();
            let ty = o.ty.unwrap_or('r');
            let s = if !f.is_finite() { format!("{}{}", if f.is_nan() { "nan" } else { "inf" }, if ty == '%' { "%" } else { "" }) } else {
                match ty {
                    'f' | 'F' => format!("{a:.*}", o.prec.unwrap_or(6)), 'e' | 'E' => exponent(&format!("{a:.*e}", o.prec.unwrap_or(6))), 'g' | 'G' | 'n' => general(a, o.prec.unwrap_or(6), o.alt, false),
                    '%' => format!("{:.*}%", o.prec.unwrap_or(6), a * 100.0),
                    'r' => match o.prec { None => float_repr(a), Some(p) => general(a, p, o.alt, true) },
                    t => return bad(t, v),
                }
            };
            // '#' keeps the point even when no digit follows it
            let s = if o.alt && f.is_finite() && !s.contains('.') { let i = s.find(['e', '%']).unwrap_or(s.len()); format!("{}.{}", &s[..i], &s[i..]) } else { s };
            let s = if ty.is_ascii_uppercase() { s.to_uppercase() } else { s };
            let head = sign(f.is_sign_negative() && !f.is_nan());
            Ok(pad(&o, head, grouped(s, 3, head.len()), '>'))
        }
        Value::Str(s) => {
            if !matches!(o.ty, None | Some('s')) { return bad(o.ty.unwrap(), v); }
            if o.sign != '-' { raise!("ValueError", "Sign not allowed in string format specifier"); }
            if let Some(c) = o.comma { raise!("ValueError", "Cannot specify '{c}' with 's'."); }
            if o.align == Some('=') && o.fill != '0' { raise!("ValueError", "'=' alignment not allowed in string format specifier"); }
            let o = if o.align == Some('=') { Spec { align: Some('<'), ..o } } else { o };
            Ok(pad(&o, "", match o.prec { Some(p) => s.chars().take(p).collect(), None => s.to_string() }, '<'))
        }
        _ => unreachable!("numbers and text only"),
    }
}
pub(crate) fn str_repr(s: &str) -> String {
    let q = if s.contains('\'') && !s.contains('"') { '"' } else { '\'' };
    let mut o = String::with_capacity(s.len() + 2);
    o.push(q);
    for c in s.chars() {
        match c { '\n' => o.push_str("\\n"), '\r' => o.push_str("\\r"), '\t' => o.push_str("\\t"), '\\' => o.push_str("\\\\"), c if c == q => { o.push('\\'); o.push(c) } c if (c as u32) < 32 || (127..160).contains(&(c as u32)) => o.push_str(&format!("\\x{:02x}", c as u32)),
            // characters that do not show
            '\u{a0}' | '\u{ad}' => o.push_str(&format!("\\x{:02x}", c as u32)), '\u{1680}' | '\u{2000}'..='\u{200f}' | '\u{2028}'..='\u{202f}' | '\u{205f}'..='\u{206f}' | '\u{3000}' | '\u{feff}' | '\u{e000}'..='\u{f8ff}' => o.push_str(&format!("\\u{:04x}", c as u32)), c => o.push(c) }
    }
    o.push(q);
    o
}
/// ascii(): everything else escaped
pub(crate) fn ascii(s: &str) -> String { s.chars().map(|c| match c as u32 { n @ ..=127 => (n as u8 as char).to_string(), n @ ..=255 => format!("\\x{n:02x}"), n @ ..=0xffff => format!("\\u{n:04x}"), n => format!("\\U{n:08x}") }).collect() }
/// `"%.2f of %s" % (a, b)`
pub(crate) fn percent(vm: &mut Vm, f: &str, a: &Value) -> Res<String> {
    let args = if let Value::Tuple(t) = a { t.to_vec() } else { vec![a.clone()] };
    let (mut out, mut c, mut n) = (String::new(), f.chars().peekable(), 0);
    while let Some(x) = c.next() {
        if x != '%' { out.push(x); continue; }
        if c.peek() == Some(&'%') { c.next(); out.push('%'); continue; }
        let mut key = None;
        if c.peek() == Some(&'(') { c.next(); key = Some(c.by_ref().take_while(|x| *x != ')').collect::<String>()); }
        let mut o = Spec { fill: ' ', align: Some('>'), sign: '-', alt: false, width: 0, comma: None, prec: None, ty: None };
        let (mut left, mut zero) = (false, false);
        while let Some(x) = c.peek().filter(|x| "-+ #0".contains(**x)) { match x { '-' => left = true, '#' => o.alt = true, '0' => zero = true, '+' => o.sign = '+', _ => if o.sign != '+' { o.sign = ' ' } } c.next(); }
        let mut arg = |vm: &mut Vm| match &key { Some(k) => { if !matches!(a, Value::Dict(_) | Value::Object(_) | Value::Host(_)) { raise!("TypeError", "format requires a mapping"); } vm.index(a, &Value::str(k)) } None => { n += 1; match args.get(n - 1) { Some(v) => Ok(v.clone()), None => raise!("TypeError", "not enough arguments for format string") } } };
        // a number written out, or * for one from the arguments
        let mut size = |vm: &mut Vm, c: &mut std::iter::Peekable<std::str::Chars>| -> Res<i64> {
            if c.peek() == Some(&'*') { c.next(); return arg(vm)?.int("* in a format"); }
            let mut n = 0i64;
            while let Some(d) = c.peek().and_then(|x| x.to_digit(10)) { n = n.saturating_mul(10).saturating_add(d as i64); c.next(); }
            Ok(n)
        };
        let w = size(vm, &mut c)?;
        left |= w < 0;
        o.width = w.unsigned_abs() as usize;
        if c.peek() == Some(&'.') { c.next(); o.prec = Some(size(vm, &mut c)?.max(0) as usize); }
        if o.width > 100_000 || o.prec.is_some_and(|p| p > 10_000) { raise!("ValueError", "width or precision too large in '{f}'"); }
        let Some(t) = c.next() else { raise!("ValueError", "incomplete format at the end of '{f}'") };
        if !"sradiuxXocfFeEgG".contains(t) { raise!("ValueError", "unsupported format character '{t}'"); }
        let v = arg(vm)?;
        let v = match t {
            's' => Value::from(vm.str(&v)?), 'r' => Value::from(vm.repr(&v)?), 'a' => Value::from(ascii(&vm.repr(&v)?)),
            'c' => match &v { Value::Str(s) if s.chars().count() == 1 => v, Value::Int(_) => Value::from(char::from_u32(v.as_i64().unwrap() as u32).map(String::from).unwrap_or_default()), _ => raise!("TypeError", "%c requires an int or a unicode character, not {}", v.type_name()) },
            'd' | 'i' | 'u' => match (&v, v.as_f64()) { (_, Some(x)) if v.as_i64().is_none() => { let i = x as i64; if x.is_nan() || i as f64 != x.trunc() { raise!("OverflowError", "cannot convert {} to a 64-bit integer", float_repr(x)); } Value::Int(i) } (_, Some(_)) => Value::Int(v.as_i64().unwrap()), _ => raise!("TypeError", "%{t} format: a real number is required, not {}", v.type_name()) },
            'x' | 'X' | 'o' => match v.as_i64() { Some(i) => Value::Int(i), None => raise!("TypeError", "%{t} format: an integer is required, not {}", v.type_name()) },
            _ => Value::Float(v.num("%f argument")?),
        };
        if left { o.align = Some('<'); } else if zero && !matches!(v, Value::Str(_)) { o.fill = '0'; o.align = Some('='); }
        o.ty = Some(match t { 'r' | 'a' | 'c' => 's', 'i' | 'u' => 'd', t => t });
        if let Value::Str(_) = v { o.sign = '-'; }
        // "%.3d": at least three digits
        if let (Some(p), Value::Int(i), true) = (o.prec, &v, "diuxXo".contains(t)) {
            let width = o.width;
            let extra = usize::from(*i < 0 || o.sign != '-') + if o.alt && "xXo".contains(t) { 2 } else { 0 };
            o.width = (p + extra).max(if zero && !left { width } else { 0 });
            (o.prec, o.fill, o.align) = (None, '0', Some('='));
            let s = format_spec(&v, o)?;
            out += &if left { format!("{s:<width$}") } else { format!("{s:>width$}") };
            continue;
        }
        out += &format_spec(&v, o)?;
    }
    if n < args.len() && !matches!(a, Value::Dict(_) | Value::List(_) | Value::Object(_) | Value::Host(_)) { raise!("TypeError", "not all arguments converted during string formatting"); }
    Ok(out)
}

impl Vm {
    /// str(v)
    pub fn str(&mut self, v: &Value) -> Res<String> {
        Ok(match v {
            Value::Str(s) => s.to_string(), Value::Host(h) => h.str(),
            Value::Object(o) => {
                for n in [s::__str__, s::__repr__] { if let Some(r) = self.dunder(v, n, &[]) { return match r? { Value::Str(s) => Ok(s.to_string()), x => raise!("TypeError", "{}() returned {} instead of a string", n.str(), x.type_name()) }; } }
                if o.class.is_named("BaseException") {
                    let a = o.attrs.borrow().get(s::args).cloned();
                    return match &a { Some(Value::Tuple(t)) if t.is_empty() => Ok(String::new()), Some(Value::Tuple(t)) if t.len() >= 2 && o.class.is_named("OSError") => { let e = format!("[Errno {}] {}", self.str(&t[0])?, self.str(&t[1])?); Ok(match t.get(2) { Some(f) => format!("{e}: {}", self.repr(f)?), None => e }) }
                        Some(Value::Tuple(t)) if t.len() == 1 => if o.class.is_named("KeyError") { self.repr(&t[0]) } else { self.str(&t[0]) }, Some(t) => self.repr(t), None => Ok(String::new()) };
                }
                self.repr(v)?
            }
            _ => self.repr(v)?,
        })
    }
    /// repr(v)
    pub fn repr(&mut self, v: &Value) -> Res<String> { let mut o = String::new(); self.write_repr(v, &mut o, 0)?; Ok(o) }
    fn write_repr(&mut self, v: &Value, o: &mut String, deep: u32) -> Res<()> {
        if let Value::Object(_) | Value::Tuple(_) = v { self.deep()?; }
        if !matches!(v, Value::List(_) | Value::Dict(_)) { return self.write_one(v, o, deep); }
        self.room(o.len(), 1)?;
        let id = v.id();
        if self.seen.contains(&id) { o.push_str(if let Value::List(_) = v { "[...]" } else { "{...}" }); return Ok(()); }
        self.seen.push(id);
        let r = self.write_one(v, o, deep);
        self.seen.pop();
        r
    }
    fn write_one(&mut self, v: &Value, o: &mut String, deep: u32) -> Res<()> {
        if deep > 100 { o.push_str("..."); return Ok(()); }
        let seq = |vm: &mut Vm, o: &mut String, a: &str, v: &[Value], b: &str| -> Res<()> { vm.tick(v.len() as u64)?; o.push_str(a); for (i, x) in v.iter().enumerate() { if i > 0 { o.push_str(", "); } vm.write_repr(x, o, deep + 1)?; } o.push_str(b); Ok(()) };
        match v {
            Value::Unbound => o.push_str("<unset>"), Value::None => o.push_str("None"), Value::Ellipsis => o.push_str("Ellipsis"), Value::Bool(b) => o.push_str(if *b { "True" } else { "False" }), Value::Int(i) => o.push_str(&i.to_string()), Value::Float(f) => o.push_str(&float_repr(*f)),
            Value::Str(s) => o.push_str(&str_repr(s)),
            Value::Bytes(b) => { let q = if b.contains(&b'\'') && !b.contains(&b'"') { '"' } else { '\'' }; o.push('b'); o.push(q); for c in b.iter() { match c { b'\n' => o.push_str("\\n"), b'\r' => o.push_str("\\r"), b'\t' => o.push_str("\\t"), b'\\' => o.push_str("\\\\"), c if *c as char == q => { o.push('\\'); o.push(q) } 32..=126 => o.push(*c as char), _ => o.push_str(&format!("\\x{c:02x}")) } } o.push(q); }
            Value::List(l) => { let l = l.v.borrow().clone(); seq(self, o, "[", &l, "]")?; }
            Value::Tuple(t) => seq(self, o, "(", t, if t.len() == 1 { ",)" } else { ")" })?,
            Value::Set(x) => { let k: Vec<Value> = x.d.borrow().iter().map(|e| e.0.clone()).collect(); match (x.frozen, k.is_empty()) { (false, true) => o.push_str("set()"), (true, true) => o.push_str("frozenset()"), (false, _) => seq(self, o, "{", &k, "}")?, _ => seq(self, o, "frozenset({", &k, "})")? } }
            Value::Dict(_) => { let p = self.pairs(v)?; self.tick(p.len() as u64)?; o.push('{'); for (i, (k, v)) in p.iter().enumerate() { if i > 0 { o.push_str(", "); } self.write_repr(k, o, deep + 1)?; o.push_str(": "); self.write_repr(v, o, deep + 1)?; } o.push('}'); }
            Value::View(x) => { o.push_str(&v.type_name()); o.push('('); let l = self.collect(v)?; let _ = x; seq(self, o, "[", &l, "]")?; o.push(')'); }
            Value::Range(r) => o.push_str(&if r.2 == 1 { format!("range({}, {})", r.0, r.1) } else { format!("range({}, {}, {})", r.0, r.1, r.2) }),
            Value::Slice(p) => { let p = p.to_vec(); seq(self, o, "slice(", &p, ")")?; }
            Value::Func(f) => o.push_str(&format!("<function {}>", f.code.name)), Value::Native(f) => o.push_str(&if crate::ops::declined(v) { f.name.to_string() } else { format!("<built-in function {}>", f.name) }), Value::Module(m) => o.push_str(&format!("<module '{}'>", m.name)),
            Value::Class(c) => { let m = c.attrs.borrow().get(s::__module__).and_then(|m| m.as_str().map(String::from)); o.push_str(&match m { Some(m) => format!("<class '{m}.{}'>", c.name), None => format!("<class '{}'>", c.name) }) }
            Value::Bound(b) => { o.push_str("<bound method "); if let Value::Func(f) = &b.1 { o.push_str(&f.code.name); } o.push_str(" of "); self.write_repr(&b.0, o, deep + 1)?; o.push('>'); }
            Value::Host(h) => o.push_str(&h.repr()),
            Value::Object(x) => match self.dunder(v, s::__repr__, &[]) { Some(r) => o.push_str(r?.text("__repr__() result")?), None => { let t = self.default_repr(x)?; o.push_str(&t); } },
            _ => o.push_str(&format!("<{} object>", v.type_name())),
        }
        Ok(())
    }
    /// repr without looking at `__repr__`; no address in it, so output stays the same between runs
    pub(crate) fn default_repr(&mut self, x: &Rc<Object>) -> Res<String> {
        if x.class.is_named("BaseException") { let a = x.attrs.borrow().get(s::args).cloned().unwrap_or_default(); let t = self.repr(&a)?; return Ok(format!("{}{}", x.class.name, t.strip_suffix(",)").map_or(t.clone(), |t| format!("{t})")))); }
        if !matches!(x.data, Value::Unbound) { let t = self.repr(&x.data.clone())?; return Ok(t); }
        let m = x.class.lookup(s::__module__).and_then(|m| m.as_str().map(String::from)).unwrap_or_default();
        Ok(format!("<{m}{}{} object>", if m.is_empty() { "" } else { "." }, x.class.name))
    }
    /// format(v, spec)
    pub fn format(&mut self, v: &Value, spec: &str) -> Res<String> {
        match v {
            // {x:.3f} is by far the most common
            Value::Float(f) if f.is_finite() && matches!(spec.as_bytes(), [b'.', b'0'..=b'9', b'f']) => { let mut o = String::new(); fixed(&mut o, *f, (spec.as_bytes()[1] - b'0') as u32); return Ok(o); }
            Value::Float(_) | Value::Int(_) if !spec.is_empty() => return format_plain(v, spec),
            Value::Host(h) => { if let Some(r) = h.format(spec) { return r; } if let Some(x) = h.scalar() { return if spec.is_empty() { Ok(h.str()) } else { format_plain(&x, spec) }; } }
            Value::Object(o) => { if let Some(r) = self.dunder(v, s::__format__, &[Value::str(spec)]) { return Ok(r?.text("__format__() result")?.to_string()); } if !spec.is_empty() && !matches!(o.data, Value::Unbound) { return self.format(&o.data.clone(), spec); } }
            _ => {}
        }
        if spec.is_empty() { return self.str(v); }
        format_plain(v, spec)
    }
    /// "..".format(..)
    pub(crate) fn str_format(&mut self, f: &str, pos: &[Value], kw: &[(Rc<str>, Value)]) -> Res<String> { let mut n = 0; self.format_fields(f, pos, kw, &mut n, 0) }
    fn format_fields(&mut self, f: &str, pos: &[Value], kw: &[(Rc<str>, Value)], n: &mut usize, deep: u32) -> Res<String> {
        if deep > 2 { raise!("ValueError", "format string nested too deeply"); }
        let (mut out, mut rest) = (String::new(), f);
        while let Some(i) = rest.find(['{', '}']) {
            out.push_str(&rest[..i]);
            let c = &rest[i..i + 1];
            if rest[i + 1..].starts_with(c) { out.push_str(c); rest = &rest[i + 2..]; continue; }
            if c == "}" { raise!("ValueError", "Single '}}' encountered in format string"); }
            let (mut d, mut end) = (0, None);
            for (j, c) in rest[i..].char_indices() { match c { '{' => d += 1, '}' => { d -= 1; if d == 0 { end = Some(i + j); break; } } _ => {} } }
            let Some(end) = end else { raise!("ValueError", "expected '}}' before end of string") };
            let body = &rest[i + 1..end];
            rest = &rest[end + 1..];
            let (field, spec) = body.split_once(':').unwrap_or((body, ""));
            let (field, conv) = field.split_once('!').unwrap_or((field, ""));
            let cut = field.find(['.', '[']).unwrap_or(field.len());
            let (head, mut path) = field.split_at(cut);
            let mut v = if head.is_empty() || head.bytes().all(|c| c.is_ascii_digit()) {
                // n: fields numbered so far, usize::MAX once a field gave its own number
                if if head.is_empty() { *n == usize::MAX } else { !matches!(*n, 0 | usize::MAX) } { raise!("ValueError", "cannot mix {{}} and {{0}} in one format string"); }
                let i = if head.is_empty() { *n += 1; *n - 1 } else { *n = usize::MAX; head.parse().unwrap_or(usize::MAX) };
                match pos.get(i) { Some(v) => v.clone(), None => raise!("IndexError", "Replacement index {i} out of range for positional args tuple") }
            } else { match kw.iter().find(|k| &*k.0 == head) { Some(k) => k.1.clone(), None => raise!("KeyError", "'{head}'") } };
            while !path.is_empty() {
                if let Some(p) = path.strip_prefix('.') { let e = p.find(['.', '[']).unwrap_or(p.len()); v = self.getattr(&v, Sym::new(&p[..e]))?; path = &p[e..]; }
                else { let Some((k, p)) = path.strip_prefix('[').and_then(|p| p.split_once(']')) else { raise!("ValueError", "bad field '{field}' in format string") }; v = self.index(&v, &k.parse().map_or_else(|_| Value::str(k), Value::Int))?; path = p; }
            }
            let spec = if spec.contains('{') { self.format_fields(spec, pos, kw, n, deep + 1)? } else { spec.into() };
            if conv == "r" { v = Value::from(self.repr(&v)?); } else if conv == "s" { v = Value::from(self.str(&v)?); } else if conv == "a" { v = Value::from(ascii(&self.repr(&v)?)); } else if !conv.is_empty() { raise!("ValueError", "Unknown conversion specifier '{conv}'"); }
            out += &self.format(&v, &spec)?;
        }
        out.push_str(rest);
        Ok(out)
    }
}
/// `x` in decimal, with a point before the last `places` digits
pub(crate) fn digits(o: &mut String, neg: bool, mut x: u64, places: usize) {
    let (mut b, mut i) = ([b'0'; 32], 32);
    while x > 0 || 32 - i <= places + (places > 0) as usize {
        i -= 1;
        if places > 0 && 32 - i == places + 1 { b[i] = b'.'; continue; }
        b[i] = b'0' + (x % 10) as u8;
        x /= 10;
    }
    if neg { i -= 1; b[i] = b'-'; }
    o.push_str(std::str::from_utf8(&b[i..]).expect("digits"));
}
/// `{f:.nf}` for finite f and n below 10, in integers: the exact value times 10^n, half to even
fn fixed(o: &mut String, f: f64, n: u32) {
    let (bits, a) = (f.to_bits(), f.abs());
    if a >= 1e9 { return { use std::fmt::Write; let _ = write!(o, "{f:.*}", n as usize); }; }
    // a = m / 2^e, and e is over 0 because a is below 2^52
    let raw = (bits >> 52 & 0x7ff) as u32;
    let (m, e) = ((bits & ((1 << 52) - 1)) | ((raw > 0) as u64) << 52, 1075 - raw.max(1));
    let x = m as u128 * 10u128.pow(n);
    // x is below 2^83
    let q = if e > 90 { 0 } else { let (q, r, half) = (x >> e, x & ((1 << e) - 1), 1u128 << (e - 1)); q + (r > half || r == half && q & 1 == 1) as u128 };
    digits(o, f.is_sign_negative(), q as u64, n as usize);
}
