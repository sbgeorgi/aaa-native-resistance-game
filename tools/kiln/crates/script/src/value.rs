//! What a script value is, and how other crates add their own. The np and kit crates need only this file plus `Vm`.
//! Rule for native code: never hold a RefCell borrow while calling back into the Vm (a script may touch the same object).
pub use crate::vm::Vm;
use crate::{code::Code, vm::Frame};
use std::{any::Any, cell::{Cell, RefCell}, collections::HashMap, hash::{BuildHasherDefault, Hasher}, mem::{ManuallyDrop, MaybeUninit}, rc::Rc, sync::atomic::{AtomicU32, Ordering::Relaxed}};

/// `Err` is a script exception
pub type Res<T> = Result<T, Exc>;

/// Any script value. Clone is a copy or a reference count. `Unbound` marks an unset variable and never reaches scripts.
// A whole word for the tag: with a byte, every copy of a fresh value read a word the CPU had just written in part, and waited some 15 cycles for the cache.
#[derive(Default)]
#[repr(u64)]
pub enum Value {
    Unbound, #[default] None, Ellipsis, Bool(bool), Int(i64), Float(f64), Str(Rc<str>), Bytes(Rc<Vec<u8>>),
    List(Rc<List>), Tuple(Rc<Tup>), Dict(Rc<DictObj>), Set(Rc<SetObj>), Slice(Rc<[Value; 3]>), Range(Rc<(i64, i64, i64)>), View(Rc<(Part, Rc<DictObj>)>),
    Func(Rc<Func>), Native(Rc<Native>), Bound(Rc<(Value, Value)>), Class(Rc<Class>), Object(Rc<Object>), Module(Rc<Module>),
    Iter(Rc<RefCell<Iter>>), Desc(Rc<Desc>), Cell(Rc<CellObj>), Host(Rc<dyn Host>),
}
use Value::*;
impl Clone for Value {
    #[inline]
    fn clone(&self) -> Value {
        let mut v = MaybeUninit::<Value>::uninit();
        // SAFETY: a copy of the bytes, with its reference counted
        unsafe { if self.heap() { self.keep(); } shift(self, v.as_mut_ptr()); v.assume_init() }
    }
}
const _: () = assert!(size_of::<Value>() == 24 && size_of::<Option<Value>>() == 24);
impl Value {
    /// holds a reference count
    #[inline(always)] pub(crate) fn heap(&self) -> bool { !matches!(self, Unbound | None | Ellipsis | Bool(_) | Int(_) | Float(_)) }
    /// Count one more reference, for a copy of the bytes. SAFETY: the value is `heap()`; knowing that, the compiler sees that all arms are the same instruction.
    #[inline(always)]
    pub(crate) unsafe fn keep(&self) {
        use std::mem::forget;
        match self {
            Str(x) => forget(x.clone()), Bytes(x) => forget(x.clone()), List(x) => forget(x.clone()), Tuple(x) => forget(x.clone()), Dict(x) => forget(x.clone()), Set(x) => forget(x.clone()), Slice(x) => forget(x.clone()), Range(x) => forget(x.clone()), View(x) => forget(x.clone()),
            Func(x) => forget(x.clone()), Native(x) => forget(x.clone()), Bound(x) => forget(x.clone()), Class(x) => forget(x.clone()), Object(x) => forget(x.clone()), Module(x) => forget(x.clone()), Iter(x) => forget(x.clone()), Desc(x) => forget(x.clone()), Cell(x) => forget(x.clone()), Host(x) => forget(x.clone()),
            Unbound | None | Ellipsis | Bool(_) | Int(_) | Float(_) => std::hint::unreachable_unchecked(),
        }
    }
}

/// A value that is not on the heap, as the 16 bytes it fills (repr(u64)): it owns nothing, so a copy of them is a clone.
/// A load that spans two recent stores waits some 15 cycles for them to reach the cache. So values are read as two words and written in one piece:
/// that serves every later reader, whichever way the compiler makes it load them. Volatile keeps the two loads apart.
#[derive(Clone, Copy)]
pub(crate) struct Plain(MaybeUninit<Wide>);
#[cfg(target_arch = "x86_64")]
type Wide = std::arch::x86_64::__m128i;
#[cfg(not(target_arch = "x86_64"))]
type Wide = [u64; 2];
impl Plain {
    // SAFETY: a repr(u64) enum starts with its tag
    const INT: u64 = { let v = ManuallyDrop::new(Value::Int(0)); unsafe { *(&raw const v as *const u64) } };
    const FLOAT: u64 = { let v = ManuallyDrop::new(Value::Float(0.0)); unsafe { *(&raw const v as *const u64) } };
    // SAFETY: both types are 16 bytes without any invalid pattern
    #[inline(always)] fn pair(a: MaybeUninit<u64>, b: MaybeUninit<u64>) -> Plain { unsafe { std::mem::transmute([a, b]) } }
    #[inline(always)] pub fn int(x: i64) -> Plain { Plain::pair(MaybeUninit::new(Self::INT), MaybeUninit::new(x as u64)) }
    #[inline(always)] pub fn float(x: f64) -> Plain { Plain::pair(MaybeUninit::new(Self::FLOAT), MaybeUninit::new(x.to_bits())) }
    /// the first 16 bytes; the whole of `v` if it is not `heap()`
    #[inline(always)] pub fn of(v: &Value) -> Plain { let p = v as *const Value as *const MaybeUninit<u64>; unsafe { Plain::pair(p.read_volatile(), p.add(1).read_volatile()) } }
    /// overwrites `to` without dropping what is there
    #[inline(always)] pub unsafe fn put(self, to: *mut Value) { (to as *mut MaybeUninit<Wide>).write_unaligned(self.0); }
}
/// The bytes of any value, read and written in the same way; they own nothing by themselves.
#[derive(Clone, Copy)]
pub(crate) struct Raw(Plain, MaybeUninit<u64>);
impl Raw {
    #[inline(always)] pub fn of(v: &Value) -> Raw { Raw(Plain::of(v), unsafe { (v as *const Value as *const MaybeUninit<u64>).add(2).read() }) }
    /// overwrites `to` without dropping what is there
    #[inline(always)] pub unsafe fn put(self, to: *mut Value) { self.0.put(to); (to as *mut MaybeUninit<u64>).add(2).write(self.1); }
}
/// Moves a value. What was at `to` is not dropped, and the caller forgets or overwrites `from`.
#[inline(always)]
pub(crate) unsafe fn shift(from: *const Value, to: *mut Value) { Raw::of(&*from).put(to) }

/// Binary operators, comparisons included. A Host sees everything up to `Ge`.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Op { Add, Sub, Mul, Div, FloorDiv, Mod, Pow, MatMul, And, Or, Xor, Shl, Shr, Eq, Ne, Lt, Le, Gt, Ge, In, NotIn, Is, IsNot }
impl Op {
    pub fn sign(self) -> &'static str {
        ["+", "-", "*", "/", "//", "%", "**", "@", "&", "|", "^", "<<", ">>", "==", "!=", "<", "<=", ">", ">=", "in", "not in", "is", "is not"][self as usize]
    }
    /// the comparison that holds with its operands exchanged: a < b is b > a
    pub fn mirror(self) -> Op { match self { Op::Lt => Op::Gt, Op::Le => Op::Ge, Op::Gt => Op::Lt, Op::Ge => Op::Le, o => o } }
    pub fn is_cmp(self) -> bool { self as u8 >= Op::Eq as u8 && self as u8 <= Op::Ge as u8 }
}
/// a unary operator
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum UnOp { Neg, Pos, Invert, Not }

/// A type defined by another crate (arrays, meshes, fields). `me` is the value that holds `self`, for results that keep a reference.
/// Only `type_name` and `repr` are required; the other defaults raise what CPython would.
#[allow(unused_variables)]
pub trait Host: Any {
    /// what type(x).__name__ and error texts call it
    fn type_name(&self) -> &str;
    /// repr(x)
    fn repr(&self) -> String;
    /// str() and print; repr unless overridden
    fn str(&self) -> String { self.repr() }
    /// `me.name`; end with `Err(self.no_attr(name))`
    fn getattr(&self, me: &Value, vm: &mut Vm, name: &str) -> Res<Value> { Err(self.no_attr(name)) }
    /// `me.name = v`
    fn setattr(&self, me: &Value, vm: &mut Vm, name: &str, v: Value) -> Res<()> { raise!("AttributeError", "cannot set '{name}' on '{}'", self.type_name()) }
    /// `me.name(args)`; override it to save building a bound method for every call
    fn method(&self, me: &Value, vm: &mut Vm, name: &str, args: Args) -> Res<Value> { let f = self.getattr(me, vm, name)?; vm.call(&f, args) }
    /// `me(args)`
    fn call(&self, me: &Value, vm: &mut Vm, args: Args) -> Res<Value> { raise!("TypeError", "'{}' object is not callable", self.type_name()) }
    /// `me[key]`; a slice arrives as Value::Slice, `a[i, j]` as a tuple
    fn index(&self, me: &Value, vm: &mut Vm, key: &Value) -> Res<Value> { raise!("TypeError", "'{}' object is not subscriptable", self.type_name()) }
    /// `me[key] = v`
    fn set_index(&self, me: &Value, vm: &mut Vm, key: &Value, v: Value) -> Res<()> { raise!("TypeError", "'{}' object does not support item assignment", self.type_name()) }
    /// `me op other`, or `other op me` when swapped (comparisons arrive already mirrored, never swapped). None: not implemented for `other`
    fn binop(&self, me: &Value, vm: &mut Vm, op: Op, other: &Value, swapped: bool) -> Res<Option<Value>> { Ok(Option::None) }
    /// `me op= other` in place; None falls back to `binop`
    fn inplace(&self, me: &Value, vm: &mut Vm, op: Op, other: &Value) -> Res<Option<Value>> { Ok(Option::None) }
    /// Neg, Pos, Invert
    fn unop(&self, me: &Value, vm: &mut Vm, op: UnOp) -> Res<Value> { raise!("TypeError", "bad operand type for unary {op:?}: '{}'", self.type_name()) }
    /// len(me)
    fn len(&self) -> Res<usize> { raise!("TypeError", "object of type '{}' has no len()", self.type_name()) }
    /// any iterable value; `Value::iter(closure)` builds one
    fn iter(&self, me: &Value, vm: &mut Vm) -> Res<Value> { raise!("TypeError", "'{}' object is not iterable", self.type_name()) }
    /// `v in me`
    fn contains(&self, me: &Value, vm: &mut Vm, v: &Value) -> Res<bool> {
        for x in { let it = self.iter(me, vm)?; vm.collect(&it)? } { if vm.eq(&x, v)? { return Ok(true); } }
        Ok(false)
    }
    /// bool(me)
    fn truth(&self) -> Res<bool> { Ok(self.len().map_or(true, |n| n > 0)) }
    /// equal keys must give equal hashes; two hosts with the same Some(hash) count as the same key
    fn hash_key(&self) -> Option<u64> { Option::None }
    /// the plain Int, Float or Bool this value stands for (0-d arrays, numpy scalars): used by float(), range(), math.*, indexing and formatting
    fn scalar(&self) -> Option<Value> { Option::None }
    /// format(x, spec) and f-strings; None: use `scalar`, or `str` with a string spec
    fn format(&self, spec: &str) -> Option<Res<String>> { Option::None }
    /// isinstance(me, class) for a type made with `Class::native`; override it for a type with several names or a base type
    fn is_a(&self, class: &str) -> bool { class == self.type_name() }
    /// attribute names, for error texts and dir()
    fn dir(&self) -> Vec<&str> { vec![] }
    /// the AttributeError for an unknown name, with the closest one of `dir`
    fn no_attr(&self, name: &str) -> Exc { Exc::new("AttributeError", format!("'{}' object has no attribute '{name}'{}", self.type_name(), suggest(name, self.dir().into_iter(), true))) }
}

// ---- errors ----
/// An exception on its way up. Make one with `raise!("ValueError", "text {x}")`; `?` also converts base::Error
/// ("ValueError: text" keeps its type, anything else is a RuntimeError).
pub struct Exc(pub Box<ExcData>);
/// What an `Exc` holds; reachable through its field 0.
pub struct ExcData {
    pub kind: Rc<str>, pub msg: String,
    /// the exception object once a script has seen it
    pub value: Option<Value>,
    /// innermost frame first: source, line, function
    pub trace: Vec<(Rc<Source>, u32, Rc<str>)>,
    /// step limit or deadline: no except clause catches it
    pub fatal: bool,
}
/// The text a trace line quotes.
pub struct Source { pub file: Rc<str>, pub text: Rc<str> }
/// `raise!("TypeError", "...", ..)` returns an Err from the current function
#[macro_export]
macro_rules! raise { ($k:expr, $($t:tt)*) => { return Err($crate::Exc::new($k, format!($($t)*))) } }
pub use raise;
impl Exc {
    /// an exception of a built-in kind such as "ValueError", or one made with `Vm::add_exception`
    pub fn new(kind: &str, msg: impl Into<String>) -> Exc { Exc(Box::new(ExcData { kind: kind.into(), msg: msg.into(), value: Option::None, trace: vec![], fatal: false })) }
}
impl From<base::Error> for Exc {
    fn from(e: base::Error) -> Exc {
        match e.0.split_once(": ") { Some((k, m)) if crate::vm::EXC.iter().any(|x| x.0 == k) => Exc::new(k, m), _ => Exc::new("RuntimeError", e.0) }
    }
}
impl From<Exc> for base::Error { fn from(e: Exc) -> base::Error { base::Error(e.to_string()) } }
/// Python's traceback in its shortest useful form: `file:line in function`, the source line, then `Kind: message`
impl std::fmt::Display for Exc {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        let (t, mut i) = (&self.0.trace, self.0.trace.len());
        while i > 0 {
            i -= 1;
            let same = t[..i].iter().rev().take_while(|x| x.1 == t[i].1 && Rc::ptr_eq(&x.0, &t[i].0)).count();
            writeln!(f, "{}:{} in {}", t[i].0.file, t[i].1, t[i].2)?;
            if let Some(l) = t[i].0.text.lines().nth((t[i].1 as usize).wrapping_sub(1)) { writeln!(f, "    {}", l.trim())?; }
            if same > 2 { writeln!(f, "  ... the same call {same} more times")?; i -= same; }
        }
        if self.0.msg.is_empty() { f.write_str(&self.0.kind) } else { write!(f, "{}: {}", self.0.kind, self.0.msg) }
    }
}
impl std::fmt::Debug for Exc { fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result { std::fmt::Display::fmt(self, f) } }

/// "; did you mean 'x'?" for the closest name, or with `list` the names that exist
pub fn suggest<'a>(name: &str, known: impl Iterator<Item = &'a str>, list: bool) -> String {
    let mut seen = std::collections::HashSet::new();
    let known: Vec<&str> = known.filter(|k| seen.insert(*k)).collect();
    let lower = name.to_lowercase();
    let near = known.iter().map(|k| (distance(&lower, &k.to_lowercase()), *k)).min();
    match near {
        Some((d, k)) if d <= (name.len() / 3).max(1) && k != name => format!("; did you mean '{k}'?"),
        _ if list && !known.is_empty() => {
            let more = if known.len() > 40 { ", ..." } else { "" };
            format!("; it has: {}{more}", known[..known.len().min(40)].join(", "))
        }
        _ => String::new(),
    }
}
/// edit distance where swapping neighbours costs one
fn distance(a: &str, b: &str) -> usize {
    let (a, b): (Vec<char>, Vec<char>) = (a.chars().take(60).collect(), b.chars().take(60).collect());
    let mut rows = [vec![0; b.len() + 1], (0..=b.len()).collect::<Vec<_>>(), vec![0; b.len() + 1]];
    for i in 1..=a.len() {
        rows[2][0] = i;
        for j in 1..=b.len() {
            let mut d = (rows[1][j] + 1).min(rows[2][j - 1] + 1).min(rows[1][j - 1] + (a[i - 1] != b[j - 1]) as usize);
            if i > 1 && j > 1 && a[i - 1] == b[j - 2] && a[i - 2] == b[j - 1] { d = d.min(rows[0][j - 2] + 1); }
            rows[2][j] = d;
        }
        rows.rotate_left(1);
    }
    rows[1][b.len()]
}

// ---- call arguments ----
/// Arguments of a call to native code.
#[derive(Clone, Default)]
pub struct Args { pub pos: Vec<Value>, pub kw: Vec<(Rc<str>, Value)> }
impl From<Vec<Value>> for Args { fn from(pos: Vec<Value>) -> Args { Args { pos, kw: vec![] } } }
impl Args {
    /// Match against a signature: `let [a, lo, hi] = args.bind("clip(a, lo=None, hi=None)")?;`. Names after a lone `*` are keyword-only.
    /// Defaults: None, True, False, numbers, 'text'. Errors use Python's words and end with the signature.
    pub fn bind<const N: usize>(self, sig: &'static str) -> Res<[Value; N]> {
        let (name, rest) = sig.split_once('(').expect("signature needs (");
        let mut out: [Value; N] = std::array::from_fn(|_| Unbound);
        let given = self.pos.len();
        let (mut pos, mut kw, mut n, mut allowed, mut only) = (self.pos.into_iter(), self.kw, 0, 0, false);
        let mut missing = vec![];
        for p in rest.trim_end_matches(')').split(',').map(str::trim).filter(|p| !p.is_empty()) {
            if p == "*" { only = true; continue; }
            let (key, def) = p.split_once('=').map_or((p, Option::None), |(k, d)| (k, Some(d)));
            assert!(n < N, "{sig}: more parameters than bound");
            allowed += !only as usize;
            let k = kw.iter().position(|x| &*x.0 == key);
            out[n] = match (if only { Option::None } else { pos.next() }, k) {
                (Some(_), Some(_)) => raise!("TypeError", "{name}() got multiple values for argument '{key}'; signature: {sig}"),
                (Some(v), _) => v,
                (_, Some(i)) => kw.swap_remove(i).1,
                _ => match def {
                    Some("None") => None, Some("True") => Bool(true), Some("False") => Bool(false),
                    Some(d) if d.starts_with('\'') => Value::str(d.trim_matches('\'')),
                    Some(d) => d.parse().map(Int).or_else(|_| d.parse().map(Float)).unwrap_or_else(|_| panic!("{sig}: bad default {d}")),
                    _ => { missing.push(format!("'{key}'")); Unbound }
                },
            };
            n += 1;
        }
        assert!(n == N, "{sig}: fewer parameters than bound");
        if given > allowed { raise!("TypeError", "{name}() takes {allowed} positional argument{} but {given} were given; signature: {sig}", if allowed == 1 { "" } else { "s" }); }
        if let Some((k, _)) = kw.first() {
            let names = rest.trim_end_matches(')').split(',').map(|p| p.trim().split('=').next().unwrap()).filter(|p| *p != "*");
            raise!("TypeError", "{name}() got an unexpected keyword argument '{k}'{}; signature: {sig}", suggest(k, names, false));
        }
        if !missing.is_empty() { raise!("TypeError", "{name}() missing {} required argument{}: {}; signature: {sig}", missing.len(), if missing.len() == 1 { "" } else { "s" }, missing.join(", ")); }
        Ok(out)
    }
}

// ---- names ----
/// An interned name: comparing two is comparing integers. Interned per thread.
#[derive(Clone, Copy, PartialEq, Eq, Hash, Debug)]
pub struct Sym(pub u32);
#[derive(Default)]
struct Interner { map: HashMap<Rc<str>, u32>, names: Vec<Rc<str>> }
thread_local! { static NAMES: RefCell<Interner> = RefCell::new({ let mut t = Interner::default(); for n in FIXED { t.get(n.trim_start_matches("r#")); } t }); }
impl Interner {
    fn get(&mut self, s: &str) -> u32 {
        if let Some(&i) = self.map.get(s) { return i; }
        let r: Rc<str> = s.into();
        self.names.push(r.clone());
        self.map.insert(r, self.names.len() as u32 - 1);
        self.names.len() as u32 - 1
    }
}
impl Sym {
    /// the symbol of a name
    pub fn new(s: &str) -> Sym { NAMES.with(|n| Sym(n.borrow_mut().get(s))) }
    /// the name
    pub fn str(self) -> Rc<str> { NAMES.with(|n| n.borrow().names[self.0 as usize].clone()) }
}
macro_rules! syms { ($($id:ident)*) => {
    #[allow(non_camel_case_types, clippy::upper_case_acronyms)] enum Fixed { $($id),* }
    const FIXED: &[&str] = &[$(stringify!($id)),*];
    /// names the runtime itself matches on, as constants
    #[allow(non_upper_case_globals)] pub(crate) mod s { use super::{Fixed, Sym}; $(pub const $id: Sym = Sym(Fixed::$id as u32);)* }
} }
syms! { append extend insert pop remove clear index count sort reverse copy keys values items get setdefault update popitem fromkeys add discard union intersection difference
    symmetric_difference symmetric_difference_update bit_count fromhex indices issubset issuperset isdisjoint intersection_update difference_update split rsplit join strip lstrip rstrip startswith endswith replace find rfind rindex lower upper title capitalize
    swapcase center ljust rjust zfill splitlines encode decode format partition rpartition isdigit isalpha isalnum isspace isupper islower isnumeric isdecimal isidentifier casefold expandtabs
    removeprefix removesuffix translate maketrans hex is_integer bit_length to_bytes from_bytes as_integer_ratio real imag start stop step fget setter
    send throw close __class__ __name__ __qualname__ __doc__ __dict__ __module__ __init__ __new__ __call__ __getattr__ __setattr__ __delattr__ __getitem__ __setitem__ __delitem__ __len__ __iter__ __next__ __contains__
    __bool__ __repr__ __str__ __format__ __hash__ __eq__ __enter__ __exit__ __missing__ __mro__ __bases__ __annotations__ __file__ __cause__ __context__ __traceback__ __wrapped__ __defaults__ __code__ __float__ __int__ __index__
    __get__ __set__ __ne__ __lt__ __gt__ __le__ __ge__
    __add__ __radd__ __iadd__ __sub__ __rsub__ __isub__ __mul__ __rmul__ __imul__ __truediv__ __rtruediv__ __itruediv__ __floordiv__ __rfloordiv__ __ifloordiv__ __mod__ __rmod__ __imod__ __pow__ __rpow__ __ipow__ __matmul__ __rmatmul__ __imatmul__ __and__ __rand__ __iand__ __or__ __ror__ __ior__ __xor__ __rxor__ __ixor__ __lshift__ __rlshift__ __ilshift__ __rshift__ __rrshift__ __irshift__
    __abs__ __neg__ __pos__ __invert__ __round__ __reversed__ __all__ __post_init__ __set_name__ __init_subclass__ args value code with_traceback }

#[derive(Default)]
pub struct IdHash(u64);
impl Hasher for IdHash {
    fn write(&mut self, b: &[u8]) { for x in b { self.write_u32(*x as u32); } }
    fn write_u32(&mut self, i: u32) { self.0 = (self.0 ^ i as u64).wrapping_mul(0x9e3779b97f4a7c15); }
    fn finish(&self) -> u64 { self.0 ^ (self.0 >> 32) }
}
/// Named slots in definition order, for modules, classes and instances. A slot number stays valid until `remove`.
#[derive(Default)]
pub struct Attrs { v: Vec<(Sym, Value)>, /** only above 12 names */ map: Option<Box<HashMap<Sym, u32, BuildHasherDefault<IdHash>>>> }
impl Attrs {
    /// the name in slot `i`
    pub(crate) fn name(&self, i: usize) -> Sym { self.v[i].0 }
    #[inline]
    fn find(&self, n: Sym) -> Option<usize> { match &self.map { Some(m) => m.get(&n).map(|i| *i as usize), _ => self.v.iter().position(|e| e.0 == n) } }
    fn index(&mut self) { self.map = (self.v.len() > 12).then(|| Box::new(self.v.iter().enumerate().map(|(i, e)| (e.0, i as u32)).collect())); }
    pub fn get(&self, n: Sym) -> Option<&Value> { self.find(n).map(|i| &self.v[i].1).filter(|v| !matches!(v, Unbound)) }
    /// `get` that first tries the slot it was found in last time
    #[inline]
    pub(crate) fn get_hint(&self, n: Sym, hint: &Cell<u32>) -> Option<&Value> {
        if let Some((k, v)) = self.v.get(hint.get() as usize) { if *k == n && !matches!(v, Unbound) { return Some(v); } }
        let i = self.find(n)?;
        hint.set(i as u32);
        Some(&self.v[i].1).filter(|v| !matches!(v, Unbound))
    }
    #[inline]
    pub(crate) fn slot_hint(&mut self, n: Sym, hint: &Cell<u32>) -> &mut Value {
        let i = match self.v.get(hint.get() as usize) { Some(e) if e.0 == n => hint.get() as usize, _ => { let i = self.slot(n); hint.set(i as u32); i } };
        &mut self.v[i].1
    }
    /// the slot of a name, added unset when new
    pub(crate) fn slot(&mut self, n: Sym) -> usize {
        if let Some(i) = self.find(n) { return i; }
        self.v.push((n, Unbound));
        let i = self.v.len() - 1;
        if i == 12 { self.index(); } else if let Some(m) = &mut self.map { m.insert(n, i as u32); }
        i
    }
    #[inline] pub(crate) fn at(&self, i: usize) -> &Value { &self.v[i].1 }
    #[inline] pub(crate) fn put(&mut self, i: usize, v: Value) -> Value { std::mem::replace(&mut self.v[i].1, v) }
    pub fn set(&mut self, n: Sym, v: Value) { let i = self.slot(n); let _old = self.put(i, v); }
    pub fn remove(&mut self, n: Sym) -> Option<Value> {
        let i = self.find(n)?;
        let v = self.v.remove(i).1;
        self.index();
        Some(v).filter(|v| !matches!(v, Unbound))
    }
    pub fn iter(&self) -> impl Iterator<Item = (Sym, &Value)> { self.v.iter().filter(|e| !matches!(e.1, Unbound)).map(|e| (e.0, &e.1)) }
    pub(crate) fn drain(&mut self) -> Vec<(Sym, Value)> { self.map = Option::None; std::mem::take(&mut self.v) }
    pub(crate) fn len(&self) -> usize { self.v.len() }
    pub(crate) fn with_capacity(n: usize) -> Attrs { Attrs { v: Vec::with_capacity(n), map: Option::None } }
}
/// What an instruction remembers about a name: the slot it had last time, and where the class it met last keeps it.
pub(crate) struct Name { pub n: Sym, pub slot: Cell<u32>, class: Cell<(u32, u32)>, at: Cell<u32> }
impl Name { pub(crate) fn new(n: Sym) -> Name { Name { n, slot: Cell::new(0), class: Cell::new((0, 0)), at: Cell::new(0) } } }
const ABSENT: u32 = u32::MAX;
/// Changes whenever a class changes in a way that can move or hide a name; a remembered place is good for one epoch.
/// Shared by all threads only because reading a static is cheaper than a thread local: a change elsewhere costs a lookup, never a wrong answer.
static EPOCH: AtomicU32 = AtomicU32::new(1);
static CLASSES: AtomicU32 = AtomicU32::new(1);


// ---- containers ----
thread_local! { static DEEP: Cell<u32> = const { Cell::new(0) }; static LATER: RefCell<Vec<Value>> = const { RefCell::new(vec![]) }; }
/// Drop nested containers without using the stack for every level: a million nested lists must not crash.
/// The counter's top bit says that LATER holds something, which saves looking.
fn shed<'a>(it: impl Iterator<Item = &'a mut Value>) {
    const WAIT: u32 = 1 << 31;
    let fast = crate::alloc::deep();
    let get = || fast.map_or_else(|| DEEP.try_with(|d| d.get()).unwrap_or(0), |d| d.get());
    let set = |n| fast.map_or_else(|| { let _ = DEEP.try_with(|d| d.set(n)); }, |d| d.set(n));
    let deep = get();
    if deep & !WAIT > 100 { let _ = LATER.try_with(|l| l.borrow_mut().extend(it.map(std::mem::take))); set(deep | WAIT); return; }
    set(deep + 1);
    for v in it { if v.heap() { *v = Unbound; } }
    if deep == 0 && get() & WAIT != 0 { while let Ok(Some(v)) = LATER.try_with(|l| l.borrow_mut().pop()) { drop(v); } set(1); }
    set(get() - 1);
}
impl Value { fn nests(&self) -> bool { !matches!(self, Unbound | None | Bool(_) | Int(_) | Float(_) | Str(_)) } }

/// A list.
pub struct List { pub v: RefCell<Vec<Value>> }
impl Drop for List { fn drop(&mut self) { let v = self.v.get_mut(); if v.iter().any(Value::nests) { shed(v.iter_mut()); } } }
/// A tuple: derefs to `[Value]`.
#[repr(transparent)]
pub struct Tup([Value]);
impl Tup {
    // SAFETY: Tup is a transparent wrapper of [Value], so both pointers have the same layout and metadata. Saves an allocation per tuple.
    /// a tuple from its values, without a copy
    pub fn new(v: Rc<[Value]>) -> Rc<Tup> { unsafe { Rc::from_raw(Rc::into_raw(v) as *const Tup) } }
}
impl std::ops::Deref for Tup { type Target = [Value]; fn deref(&self) -> &[Value] { &self.0 } }
impl Drop for Tup { fn drop(&mut self) { if self.0.iter().any(Value::nests) { shed(self.0.iter_mut()); } } }
pub struct DictObj { pub d: RefCell<Dict>, /// set on the `__dict__` of an object or module: changes made through it reach the attributes
    pub(crate) owner: Option<Owner> }
pub(crate) enum Owner { Object(std::rc::Weak<Object>), Module(std::rc::Weak<Module>) }
impl DictObj {
    /// call after changing a dict a script can hold
    pub(crate) fn sync(&self) {
        match &self.owner {
            Some(Owner::Object(o)) => if let Some(o) = o.upgrade() { self.copy_to(&o.attrs) },
            Some(Owner::Module(m)) => if let Some(m) = m.upgrade() { self.copy_to(&m.attrs) },
            Option::None => {}
        }
    }
    fn copy_to(&self, attrs: &RefCell<Attrs>) {
        let d = self.d.borrow();
        let mut a = attrs.borrow_mut();
        // compiled code refers to module slots by number, so slots stay; the old values drop last, without a borrow
        let gone: Vec<Sym> = a.iter().map(|e| e.0).filter(|n| d.get_str(&n.str()).is_none()).collect();
        let mut old = vec![];
        for n in gone { let i = a.slot(n); old.push(a.put(i, Unbound)); }
        for (k, v) in d.iter() { if let Some(k) = k.as_str() { let i = a.slot(Sym::new(k)); old.push(a.put(i, v.clone())); } }
        drop(a);
    }
}
/// A set or frozenset: the keys of `d`.
pub struct SetObj { pub frozen: bool, pub d: RefCell<Dict> }
/// which part of a dict a view shows
#[derive(Clone, Copy, PartialEq)] pub enum Part { Keys, Values, Items }

/// Insertion-ordered hash table. Keys come with their hash (`Vm::hash`, or `Value::hash` for plain values).
#[derive(Default, Clone)]
pub struct Dict { ents: Vec<(u64, Value, Value)>, idx: Vec<u32>, live: usize }
const EMPTY: u32 = u32::MAX;
impl Drop for Dict { fn drop(&mut self) { if self.ents.iter().any(|e| e.2.nests() || e.1.nests()) { shed(self.ents.iter_mut().flat_map(|e| [&mut e.1, &mut e.2])); } } }
impl Dict {
    pub fn len(&self) -> usize { self.live }
    pub fn is_empty(&self) -> bool { self.live == 0 }
    fn at(h: u64, mask: usize) -> usize { (h.wrapping_mul(0x9e3779b97f4a7c15) >> 32) as usize & mask }
    /// entry number for a key
    pub(crate) fn find(&self, h: u64, k: &Value) -> Option<usize> { self.find_by(h, |x| x.same_key(k)) }
    pub(crate) fn find_by(&self, h: u64, mut eq: impl FnMut(&Value) -> bool) -> Option<usize> {
        let mut hit = |i: usize| self.ents[i].0 == h && !matches!(self.ents[i].1, Unbound) && eq(&self.ents[i].1);
        if self.idx.is_empty() { return (0..self.ents.len()).find(|&i| hit(i)); }
        let mask = self.idx.len() - 1;
        let mut p = Self::at(h, mask);
        while self.idx[p] != EMPTY { if hit(self.idx[p] as usize) { return Some(self.idx[p] as usize); } p = (p + 1) & mask; }
        Option::None
    }
    pub(crate) fn with_hash(&self, h: u64) -> Vec<Value> { let mut v = vec![]; self.find_by(h, |k| { v.push(k.clone()); false }); v }
    /// add a key known to be absent
    pub(crate) fn push(&mut self, h: u64, k: Value, v: Value) {
        if self.ents.len() >= 8 && (self.ents.len() + 1) * 3 > self.idx.len() * 2 {
            self.ents.retain(|e| !matches!(e.1, Unbound));
            let n = (self.ents.len() * 4).next_power_of_two().max(32);
            self.idx.clear();
            self.idx.resize(n, EMPTY);
            for i in 0..self.ents.len() { self.link(i); }
        }
        self.ents.push((h, k, v));
        self.live += 1;
        if !self.idx.is_empty() { self.link(self.ents.len() - 1); }
    }
    fn link(&mut self, i: usize) {
        let mask = self.idx.len() - 1;
        let mut p = Self::at(self.ents[i].0, mask);
        while self.idx[p] != EMPTY { p = (p + 1) & mask; }
        self.idx[p] = i as u32;
    }
    pub(crate) fn entry(&self, i: usize) -> Option<(&Value, &Value)> { self.ents.get(i).filter(|e| !matches!(e.1, Unbound)).map(|e| (&e.1, &e.2)) }
    pub(crate) fn slots(&self) -> usize { self.ents.len() }
    pub(crate) fn put_at(&mut self, i: usize, v: Value) -> Value { std::mem::replace(&mut self.ents[i].2, v) }
    pub(crate) fn take_at(&mut self, i: usize) -> (Value, Value) {
        self.live -= 1;
        let e = &mut self.ents[i];
        let kv = (std::mem::replace(&mut e.1, Unbound), std::mem::take(&mut e.2));
        // queue and stack use stays linear: gone entries at the end are dropped, a mostly gone table is rebuilt
        if self.live == 0 { self.ents.clear(); self.idx.clear(); }
        kv
    }
    pub fn get(&self, h: u64, k: &Value) -> Option<&Value> { self.find(h, k).map(|i| &self.ents[i].2) }
    pub fn set(&mut self, h: u64, k: Value, v: Value) { match self.find(h, &k) { Some(i) => { let _old = self.put_at(i, v); } _ => self.push(h, k, v) } }
    /// for string keys, the common case in native code
    pub fn get_str(&self, k: &str) -> Option<&Value> { let k = Value::str(k); self.get(k.hash().unwrap(), &k) }
    /// `d[k] = v` for a text key
    pub fn set_str(&mut self, k: &str, v: Value) { let k = Value::str(k); self.set(k.hash().unwrap(), k, v) }
    pub fn iter(&self) -> impl DoubleEndedIterator<Item = (&Value, &Value)> { self.ents.iter().filter(|e| !matches!(e.1, Unbound)).map(|e| (&e.1, &e.2)) }
    pub(crate) fn hashed(&self) -> impl Iterator<Item = &(u64, Value, Value)> { self.ents.iter().filter(|e| !matches!(e.1, Unbound)) }
}

// ---- callables, classes, modules ----
/// A function written in the script language.
pub struct Func { pub(crate) code: Rc<Code>, pub(crate) globals: Rc<Module>, /// one per parameter, Unbound when it has none
    pub(crate) defaults: Vec<Value>, pub(crate) closure: Vec<Rc<CellObj>>, pub(crate) attrs: RefCell<Attrs> }
#[derive(Default)] pub struct CellObj { pub(crate) link: Link, pub(crate) v: RefCell<Value> }
impl Drop for CellObj { fn drop(&mut self) { self.link.cut(); let v = self.v.get_mut(); if v.nests() { shed(std::iter::once(v)); } } }
/// A place in a `Live` list. It costs a few pointer writes; a Weak per object kept the memory of dead ones until the next sweep.
/// `next` is null outside a list.
pub(crate) struct Link { prev: Cell<*const Link>, next: Cell<*const Link> }
impl Default for Link { fn default() -> Link { Link { prev: Cell::new(std::ptr::null()), next: Cell::new(std::ptr::null()) } } }
impl Link {
    // SAFETY (all of Link and Live): a link leaves the list before its owner is freed, and the ring has a link of its own on the heap, so neighbours are always alive
    fn cut(&self) {
        let (p, n) = (self.prev.get(), self.next.replace(std::ptr::null()));
        if !n.is_null() { unsafe { (*p).next.set(n); (*n).prev.set(p); } }
    }
}
/// The live cells or objects of a Vm, so that it can break their reference cycles when it goes.
pub(crate) struct Live<T> { ring: Rc<Link>, offset: usize, of: std::marker::PhantomData<T> }
impl<T> Live<T> {
    /// `offset`: where T keeps its link
    pub(crate) fn new(offset: usize) -> Live<T> { let ring = Rc::new(Link::default()); ring.prev.set(&*ring); ring.next.set(&*ring); Live { ring, offset, of: std::marker::PhantomData } }
    #[inline]
    pub(crate) fn add(&self, o: &Rc<T>) {
        unsafe {
            let l = Rc::as_ptr(o).byte_add(self.offset) as *const Link;
            let first = self.ring.next.get();
            (*l).prev.set(&*self.ring);
            (*l).next.set(first);
            (*first).prev.set(l);
            self.ring.next.set(l);
        }
    }
    /// takes one out of the list
    pub(crate) fn pop(&self) -> Option<Rc<T>> {
        let l = self.ring.next.get();
        if std::ptr::eq(l, &*self.ring) { return Option::None; }
        unsafe {
            (*l).cut();
            let p = l.byte_sub(self.offset) as *const T;
            Rc::increment_strong_count(p);
            Some(Rc::from_raw(p))
        }
    }
}
/// How native code is called: the first three avoid building an `Args`.
pub enum NativeFn {
    F1(fn(f64) -> f64), F2(fn(f64, f64) -> f64),
    /// least and most positional arguments, no keywords
    Pos(u8, u8, fn(&mut Vm, &[Value]) -> Res<Value>),
    Any(Box<dyn Fn(&mut Vm, Args) -> Res<Value>>),
    /// the first gets positional arguments and may pass (None) to the second
    Quick(fn(&mut Vm, &[Value]) -> Res<Option<Value>>, fn(&mut Vm, Args) -> Res<Value>),
}
/// A function written in Rust; made by `Value::native`.
pub struct Native { pub name: Rc<str>, pub f: NativeFn }
/// property, staticmethod, classmethod and super() in a class or on the way to one
pub enum Desc { Property(Value, Value), Static(Value), ClassMethod(Value), Super(Rc<Class>, Value) }

/// A class, built in or written in a script.
pub struct Class {
    pub name: Rc<str>, /// base classes in lookup order, without the class itself
    pub mro: Vec<Rc<Class>>, pub(crate) bases: usize, pub(crate) attrs: RefCell<Attrs>,
    /// set for built-in types: makes the value
    pub ctor: Option<Rc<Native>>,
    /// written in a script, not derived from a built-in type or exception: making an object needs no more than `__init__`
    pub(crate) plain: bool,
    pub(crate) id: u32,
    /// for a plain class without `__new__` whose `__init__` is a function: that function, good for one epoch
    made: RefCell<(u32, Option<Rc<Func>>)>,
    /// attributes the last instances ended up with
    pub(crate) size: Cell<u32>,
}
impl Class {
    pub(crate) fn new(name: Rc<str>, mro: Vec<Rc<Class>>, bases: usize, attrs: Attrs, ctor: Option<Rc<Native>>, plain: bool) -> Class {
        let id = CLASSES.fetch_add(1, Relaxed);
        Class { name, mro, bases, attrs: RefCell::new(attrs), ctor, plain, id, made: Default::default(), size: Cell::new(0) }
    }
    /// A type implemented in Rust, callable and usable with isinstance: `type_name` of its Host must equal `name`.
    pub fn native(name: &str, ctor: impl Fn(&mut Vm, Args) -> Res<Value> + 'static) -> Value {
        Value::Class(Rc::new(Class::new(name.into(), vec![], 0, Attrs::default(), Some(Rc::new(Native { name: name.into(), f: NativeFn::Any(Box::new(ctor)) })), false)))
    }
    /// constants and static functions on the type
    pub fn set(&self, name: &str, v: Value) { self.put(Sym::new(name), Some(v)); }
    /// set or remove an attribute, and forget remembered places that this can change
    pub(crate) fn put(&self, n: Sym, v: Option<Value>) -> Option<Value> {
        let binds = |v: Option<&Value>| !matches!(v, Some(None | Bool(_) | Int(_) | Float(_) | Str(_) | List(_) | Dict(_) | Tuple(_)));
        let mut a = self.attrs.borrow_mut();
        if binds(v.as_ref()) || binds(a.get(n)) { EPOCH.fetch_add(1, Relaxed); }
        match v { Some(v) => { let i = a.slot(n); Some(a.put(i, v)) } _ => a.remove(n) }
    }
    /// what calling the class runs, when making an object needs nothing else
    #[inline]
    pub(crate) fn init(&self) -> Option<Rc<Func>> {
        if !self.plain { return Option::None; }
        let e = EPOCH.load(Relaxed);
        if self.made.borrow().0 != e { let f = match self.lookup(s::__init__) { Some(Func(f)) if self.lookup(s::__new__).is_none() => Some(f), _ => Option::None }; self.made.replace((e, f)); }
        self.made.borrow().1.clone()
    }
    /// `lookup` that remembers the place in `at`
    #[inline]
    pub(crate) fn find(&self, at: &Name) -> Option<Value> {
        let now = (self.id, EPOCH.load(Relaxed));
        if at.class.get() != now {
            let place = std::iter::once(self).chain(self.mro.iter().map(|c| &**c)).enumerate().find_map(|(i, c)| { let a = c.attrs.borrow(); a.find(at.n).filter(|j| !matches!(a.at(*j), Unbound)).map(|j| ((i as u32) << 16 | j as u32, i.max(j) < 65535)) });
            if let Some((_, false)) = place { return self.lookup(at.n); }
            at.at.set(place.map_or(ABSENT, |p| p.0));
            at.class.set(now);
        }
        let p = at.at.get();
        if p == ABSENT { return Option::None; }
        let c = if p >> 16 == 0 { self } else { &*self.mro[(p >> 16) as usize - 1] };
        let a = c.attrs.borrow();
        Some(a.at(p as u16 as usize).clone())
    }
    /// writing this name to an instance goes straight into its attributes: no property, descriptor or `__setattr__`
    #[inline]
    pub(crate) fn settable(&self, at: &Name) -> bool {
        let now = (self.id, EPOCH.load(Relaxed));
        if at.class.get() != now {
            let ok = !matches!(self.lookup(at.n), Some(Desc(_) | Object(_))) && self.lookup(s::__setattr__).is_none() && !matches!(at.n, s::__class__ | s::__dict__);
            at.at.set(ok as u32);
            at.class.set(now);
        }
        at.at.get() == 1
    }
    pub(crate) fn lookup(&self, n: Sym) -> Option<Value> {
        self.attrs.borrow().get(n).cloned().or_else(|| self.mro.iter().find_map(|c| c.attrs.borrow().get(n).cloned()))
    }
    pub(crate) fn is(&self, other: &Rc<Class>) -> bool { std::ptr::eq(self, &**other) || self.mro.iter().any(|c| Rc::ptr_eq(c, other)) }
    pub(crate) fn is_named(&self, n: &str) -> bool { &*self.name == n || self.mro.iter().any(|c| &*c.name == n) }
}
/// Instance of a script class; `data` holds the built-in value when the class extends list, dict, str, ...
pub struct Object { pub(crate) link: Link, pub class: Rc<Class>, pub(crate) attrs: RefCell<Attrs>, pub(crate) data: Value }
impl Drop for Object { fn drop(&mut self) { self.link.cut(); let a = self.attrs.get_mut(); if a.v.iter().any(|e| e.1.nests()) { shed(a.v.iter_mut().map(|e| &mut e.1)); } } }

/// A namespace: a script file or a set of native functions.
pub struct Module { pub name: Rc<str>, pub(crate) attrs: RefCell<Attrs> }
impl Module {
    /// an empty module
    pub fn new(name: &str) -> Module { Module { name: name.into(), attrs: Default::default() } }
    /// `module.name`
    pub fn get(&self, name: &str) -> Option<Value> { self.attrs.borrow().get(Sym::new(name)).cloned() }
    /// `module.name = v`
    pub fn set(&self, name: &str, v: impl Into<Value>) { self.attrs.borrow_mut().set(Sym::new(name), v.into()) }
    /// `m.func("clip", |vm, args| { let [a, lo] = args.bind("clip(a, lo=None)")?; .. })`
    pub fn func(&self, name: &str, f: impl Fn(&mut Vm, Args) -> Res<Value> + 'static) { self.set(name, Value::native(name, f)) }
    pub(crate) fn pos(&self, name: &str, lo: u8, hi: u8, f: fn(&mut Vm, &[Value]) -> Res<Value>) { self.set(name, Native(Rc::new(self::Native { name: name.into(), f: NativeFn::Pos(lo, hi, f) }))) }
    pub(crate) fn raw(&self, name: &str, f: NativeFn) { self.set(name, Native(Rc::new(self::Native { name: name.into(), f }))) }
    /// the names set so far, in order
    pub fn names(&self) -> Vec<Rc<str>> { self.attrs.borrow().iter().map(|e| e.0.str()).collect() }
}

/// Running iterators, generators among them.
pub enum Iter {
    Done, Range(i64, i64, i64) /* next, left, step */, List(Rc<List>, usize), Tuple(Rc<Tup>, usize), Str(Rc<str>, usize), Dict(Part, Rc<DictObj>, usize, usize), Set(Rc<SetObj>, usize, usize),
    Enumerate(Rc<RefCell<Iter>>, i64), Zip(Vec<Rc<RefCell<Iter>>>, bool), Map(Value, Vec<Rc<RefCell<Iter>>>), Filter(Value, Rc<RefCell<Iter>>),
    Gen(Box<Frame>), Seq(Value, i64), Object(Value), Native(NextFn),
}
impl Drop for Iter {
    fn drop(&mut self) {
        match self {
            Iter::Zip(v, _) | Iter::Map(_, v) => { let mut v: Vec<Value> = v.drain(..).map(Value::Iter).collect(); shed(v.iter_mut()); }
            Iter::Enumerate(x, _) | Iter::Filter(_, x) if Rc::strong_count(x) == 1 => shed(std::iter::once(&mut Value::Iter(std::mem::replace(x, Rc::new(RefCell::new(Iter::Done)))))),
            _ => {}
        }
    }
}
/// one step of a native iterator: None ends it
pub type NextFn = Box<dyn FnMut(&mut Vm) -> Res<Option<Value>>>;

// ---- conversions ----
impl From<bool> for Value { fn from(v: bool) -> Value { Bool(v) } }
impl From<i64> for Value { fn from(v: i64) -> Value { Int(v) } }
impl From<usize> for Value { fn from(v: usize) -> Value { Int(v as i64) } }
impl From<f64> for Value { fn from(v: f64) -> Value { Float(v) } }
impl From<&str> for Value { fn from(v: &str) -> Value { Str(v.into()) } }
impl From<String> for Value { fn from(v: String) -> Value { Str(v.into()) } }
impl From<Vec<Value>> for Value { fn from(v: Vec<Value>) -> Value { Value::list(v) } }

impl Value {
    /// a str
    #[inline]
    pub fn str(s: &str) -> Value { Str(s.into()) }
    /// a new list
    #[inline]
    pub fn list(v: Vec<Value>) -> Value { List(Rc::new(self::List { v: RefCell::new(v) })) }
    /// a tuple
    pub fn tuple(v: Vec<Value>) -> Value { Tuple(Tup::new(v.into())) }
    pub fn pair(a: Value, b: Value) -> Value { let r: Rc<[Value]> = Rc::new([a, b]); Tuple(Tup::new(r)) }
    /// a new dict
    pub fn dict(d: self::Dict) -> Value { Dict(Rc::new(DictObj { d: RefCell::new(d), owner: Option::None })) }
    /// a new set or frozenset of the keys of `d`
    pub fn set(d: self::Dict, frozen: bool) -> Value { Set(Rc::new(SetObj { frozen, d: RefCell::new(d) })) }
    /// a value of a type defined in Rust
    pub fn host(h: impl Host) -> Value { Host(Rc::new(h)) }
    pub fn native(name: &str, f: impl Fn(&mut Vm, Args) -> Res<Value> + 'static) -> Value { Native(Rc::new(self::Native { name: name.into(), f: NativeFn::Any(Box::new(f)) })) }
    /// an iterator from a closure that returns None at the end
    pub fn iter(f: impl FnMut(&mut Vm) -> Res<Option<Value>> + 'static) -> Value { self::Iter::Native(Box::new(f)).into() }
    /// the Rust value behind a Host: `v.as_host::<Array>()`
    pub fn as_host<T: self::Host>(&self) -> Option<&T> { if let Host(h) = self { (&**h as &dyn Any).downcast_ref() } else { Option::None } }
    pub fn is_none(&self) -> bool { matches!(self, None) }
    /// type(x).__name__
    pub fn type_name(&self) -> Rc<str> {
        match self {
            Unbound => "unset", None => "NoneType", Ellipsis => "ellipsis", Bool(_) => "bool", Int(_) => "int", Float(_) => "float", Str(_) => "str", Bytes(_) => "bytes", List(_) => "list", Tuple(_) => "tuple",
            Dict(_) => "dict", Set(s) => if s.frozen { "frozenset" } else { "set" }, Slice(_) => "slice", Range(_) => "range",
            View(v) => match v.0 { Part::Keys => "dict_keys", Part::Values => "dict_values", Part::Items => "dict_items" },
            Func(_) => "function", Native(_) => "builtin_function_or_method", Bound(_) => "method", Class(_) => "type", Object(o) => return o.class.name.clone(), Module(_) => "module",
            Iter(i) => match i.try_borrow().as_deref() { Ok(self::Iter::Gen(_)) | Err(_) => "generator", Ok(self::Iter::Zip(..)) => "zip", Ok(self::Iter::Enumerate(..)) => "enumerate", Ok(self::Iter::Map(..)) => "map", _ => "iterator" },
            Desc(d) => match **d { self::Desc::Property(..) => "property", self::Desc::Static(_) => "staticmethod", self::Desc::ClassMethod(_) => "classmethod", _ => "super" }, Cell(_) => "cell", Host(h) => h.type_name(),
        }.into()
    }
    /// Int, Float, Bool or a Host that stands for one
    pub fn as_f64(&self) -> Option<f64> { match self { Float(f) => Some(*f), Int(i) => Some(*i as f64), Bool(b) => Some(*b as i64 as f64), Object(o) => o.data.as_f64(), Host(h) => h.scalar()?.as_f64(), _ => Option::None } }
    /// Int, Bool or an integer Host scalar; a float is not an int
    pub fn as_i64(&self) -> Option<i64> { match self { Int(i) => Some(*i), Bool(b) => Some(*b as i64), Object(o) => o.data.as_i64(), Host(h) => h.scalar()?.as_i64(), _ => Option::None } }
    pub fn as_str(&self) -> Option<&str> { match self { Str(s) => Some(s), Object(o) => o.data.as_str(), _ => Option::None } }
    /// `v.num("radius")?` with an error that names the argument
    pub fn num(&self, what: &str) -> Res<f64> { match self.as_f64() { Some(v) => Ok(v), _ => raise!("TypeError", "{what} must be a number, not {}", self.type_name()) } }
    pub fn int(&self, what: &str) -> Res<i64> { match self.as_i64() { Some(v) => Ok(v), _ => raise!("TypeError", "{what} must be an integer, not {}", self.type_name()) } }
    pub fn text(&self, what: &str) -> Res<&str> { match self.as_str() { Some(v) => Ok(v), _ => raise!("TypeError", "{what} must be a string, not {}", self.type_name()) } }
    /// id(): an address, so good for telling objects apart and nothing else
    pub(crate) fn id(&self) -> i64 {
        let p: *const u8 = match self {
            Bytes(x) => Rc::as_ptr(x) as _, List(x) => Rc::as_ptr(x) as _, Tuple(x) => Rc::as_ptr(x) as _, Dict(x) => Rc::as_ptr(x) as _, Set(x) => Rc::as_ptr(x) as _, Slice(x) => Rc::as_ptr(x) as _, Range(x) => Rc::as_ptr(x) as _, View(x) => Rc::as_ptr(x) as _,
            Func(x) => Rc::as_ptr(x) as _, Native(x) => Rc::as_ptr(x) as _, Class(x) => Rc::as_ptr(x) as _, Object(x) => Rc::as_ptr(x) as _, Module(x) => Rc::as_ptr(x) as _, Iter(x) => Rc::as_ptr(x) as _, Desc(x) => Rc::as_ptr(x) as _, Host(x) => Rc::as_ptr(x) as *const u8,
            _ => return self.hash().unwrap_or(0) as i64 | 1,
        };
        p as i64
    }
    /// `is`: the same object, or equal small values
    pub fn is(&self, o: &Value) -> bool {
        match (self, o) {
            (None, None) | (Ellipsis, Ellipsis) => true, (Bool(a), Bool(b)) => a == b, (Int(a), Int(b)) => a == b, (Float(a), Float(b)) => a.to_bits() == b.to_bits(),
            (Str(a), Str(b)) => a == b, (Bytes(a), Bytes(b)) => Rc::ptr_eq(a, b), (List(a), List(b)) => Rc::ptr_eq(a, b), (Tuple(a), Tuple(b)) => Rc::ptr_eq(a, b), (Dict(a), Dict(b)) => Rc::ptr_eq(a, b),
            (Set(a), Set(b)) => Rc::ptr_eq(a, b), (Func(a), Func(b)) => Rc::ptr_eq(a, b), (Native(a), Native(b)) => Rc::ptr_eq(a, b), (Class(a), Class(b)) => Rc::ptr_eq(a, b), (Object(a), Object(b)) => Rc::ptr_eq(a, b),
            (Module(a), Module(b)) => Rc::ptr_eq(a, b), (Iter(a), Iter(b)) => Rc::ptr_eq(a, b), (Bound(a), Bound(b)) => a.0.is(&b.0) && a.1.is(&b.1), (Desc(a), Desc(b)) => Rc::ptr_eq(a, b), (Host(a), Host(b)) => Rc::ptr_eq(a, b),
            (Range(a), Range(b)) => Rc::ptr_eq(a, b), (Slice(a), Slice(b)) => Rc::ptr_eq(a, b), (View(a), View(b)) => Rc::ptr_eq(a, b), _ => false,
        }
    }
    /// equality of dict keys without running script code
    pub(crate) fn same_key(&self, o: &Value) -> bool {
        match (self, o) {
            (Str(a), Str(b)) => a == b, (Bytes(a), Bytes(b)) => a == b, (Slice(a), Slice(b)) => a.iter().zip(b.iter()).all(|(x, y)| x.same_key(y)), (Tuple(a), Tuple(b)) => a.len() == b.len() && a.iter().zip(b.iter()).all(|(x, y)| if let (Int(x), Int(y)) = (x, y) { x == y } else { x.same_key(y) }),
            (Set(a), Set(b)) => { let (a, b) = (a.d.borrow(), b.d.borrow()); a.len() == b.len() && a.hashed().all(|e| b.find(e.0, &e.1).is_some()) }
            (Int(a), Int(b)) => a == b, (Bool(_) | Int(_) | Float(_), Bool(_) | Int(_) | Float(_)) => self.as_f64() == o.as_f64(), (Range(a), Range(b)) => { let n = crate::fmt::range_len(a.0, a.1, a.2); n == crate::fmt::range_len(b.0, b.1, b.2) && (n == 0 || a.0 == b.0 && (n == 1 || a.2 == b.2)) }
            (Host(a), Host(b)) => Rc::ptr_eq(a, b) || a.hash_key().is_some_and(|h| Some(h) == b.hash_key()),
            (Host(h), v) | (v, Host(h)) => h.scalar().is_some_and(|s| s.same_key(v)), _ => self.is(o),
        }
    }
    /// hash of a plain value; None for lists, dicts, sets and for objects whose class has its own `__hash__` or `__eq__`
    pub fn hash(&self) -> Option<u64> { self.hash_at(0) }
    /// None below 100 levels too: `Vm::hash` goes on from there and watches the stack
    fn hash_at(&self, deep: u32) -> Option<u64> {
        if deep > 100 { return Option::None; }
        const M: u64 = 0xff51afd7ed558ccd;
        let ptr = |p: *const u8| Some((p as u64 >> 4).wrapping_mul(M));
        match self {
            None => Some(1), Ellipsis => Some(2), Bool(b) => Some(*b as u64), Int(i) => Some(*i as u64),
            Float(f) => Some(if *f == (*f as i64) as f64 { *f as i64 as u64 } else { f.to_bits().wrapping_mul(M) }),
            Str(s) => Some(bytes_hash(s.as_bytes())), Bytes(b) => Some(bytes_hash(b)),
            Tuple(t) => t.iter().try_fold(t.len() as u64 + 7, |h, v| Some((h ^ if let Int(i) = v { *i as u64 } else { v.hash_at(deep + 1)? }).wrapping_mul(M).rotate_left(29))),
            Set(s) if s.frozen => Some(s.d.borrow().hashed().fold(9, |h, e| h ^ e.0.wrapping_mul(M))),
            Range(r) => Some((r.0 as u64 ^ (r.1 as u64) << 20 ^ (r.2 as u64) << 40).wrapping_mul(M)),
            Func(f) => ptr(Rc::as_ptr(f) as _), Native(f) => ptr(Rc::as_ptr(f) as _), Class(f) => ptr(Rc::as_ptr(f) as _), Module(f) => ptr(Rc::as_ptr(f) as _), Iter(f) => ptr(Rc::as_ptr(f) as _), Desc(f) => ptr(Rc::as_ptr(f) as _),
            Object(o) => match o.data { Unbound | None if o.class.lookup(s::__eq__).is_none() && o.class.lookup(s::__hash__).is_none() => ptr(Rc::as_ptr(o) as _), Unbound | None => Option::None, _ => o.data.hash_at(deep + 1) },
            Bound(b) => Some(b.0.hash_at(deep + 1)? ^ b.1.hash_at(deep + 1)?.rotate_left(9)), Host(h) => h.scalar().and_then(|s| s.hash()).or_else(|| h.hash_key()), _ => Option::None,
        }
    }
}
impl From<Iter> for Value { fn from(i: self::Iter) -> Value { Iter(Rc::new(RefCell::new(i))) } }
fn bytes_hash(b: &[u8]) -> u64 {
    let mut h = b.len() as u64 ^ 0x51_7c_c1_b7_27_22_0a_95;
    let mut c = b.chunks_exact(8);
    for w in &mut c { h = (h.rotate_left(5) ^ u64::from_le_bytes(w.try_into().unwrap())).wrapping_mul(0x517cc1b727220a95); }
    for x in c.remainder() { h = (h.rotate_left(5) ^ *x as u64).wrapping_mul(0x517cc1b727220a95); }
    h ^ (h >> 29)
}
