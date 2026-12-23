//! The evaluator: frames, calls, classes, exceptions, imports.
use crate::{code::{self, Code, I, K_BIT, R}, fmt, methods, parse, value::*};
use std::{any::Any, cell::{Cell, RefCell}, collections::HashMap, mem::{offset_of, take, MaybeUninit}, path::{Path, PathBuf}, rc::Rc, sync::{atomic::{AtomicBool, Ordering::Relaxed}, Arc}, time::Instant};

/// What a script may use up. `steps` counts loop rounds, calls and items taken by native loops.
#[derive(Clone)]
pub struct Limits {
    pub steps: u64, pub deadline: Option<Instant>, /// set it from any thread to stop the script at its next check (clones of Limits share it)
    pub cancel: Arc<AtomicBool>, /// files are only written below these folders
    pub write_roots: Vec<PathBuf>, /// native stack a script may use, in bytes; keep it under half of the thread's stack. It also bounds nested script calls, one for every 480 bytes: 1024 by default, about 100000 with `with_stack`
    pub stack: usize, /// bytes the script's thread may hold, arrays of native code included; needs `Pool` as the global allocator
    pub memory: usize,
}
impl Default for Limits { fn default() -> Self { Limits { steps: 5_000_000_000, deadline: None, cancel: Default::default(), write_roots: vec![], stack: 480 << 10, memory: 2 << 30 } } }

/// What long native code polls on any thread to give up early (`Vm::stopper`); `Vm::poll` then raises the error.
#[derive(Clone)]
pub struct Stop { cancel: Arc<AtomicBool>, deadline: Option<Instant> }
impl Stop {
    /// the script was cancelled or is past its deadline
    pub fn now(&self) -> bool { self.cancel.load(Relaxed) || self.deadline.is_some_and(|d| Instant::now() > d) }
}

/// Runs `f` on a thread with a 64 MB stack (reserved, not committed) and passes it limits that use it: scripts then nest about 100000 calls.
pub fn with_stack<T: Send>(f: impl FnOnce(Limits) -> T + Send) -> T {
    std::thread::scope(|s| match std::thread::Builder::new().stack_size(64 << 20).spawn_scoped(s, || f(Limits { stack: 48 << 20, ..Limits::default() })) {
        Ok(t) => t.join().unwrap_or_else(|e| std::panic::resume_unwind(e)),
        Err(e) => panic!("cannot start the script thread: {e}"),
    })
}
/// One interpreter. Not Send: give every job its own.
pub struct Vm {
    pub limits: Limits, /// receives everything the script prints
    pub stdout: Box<dyn FnMut(&str)>, /// for the crates that add native functions
    pub host_data: Box<dyn Any>, /// sys.argv
    pub argv: Vec<String>,
    pub(crate) modules: HashMap<Sym, Rc<Module>>, sources: HashMap<Sym, Rc<Source>>,
    /// every module file the importer opened, for a host that keys a cache on them
    pub read_files: Vec<Rc<str>>, pub(crate) builtins: Rc<Module>, pub(crate) path: Value,
    fuel: u32, used: u64, base: usize, cells: Live<CellObj>, objs: Live<Object>, excs: HashMap<Rc<str>, Rc<Class>>,
    /// running frames, innermost last, and how many there may be
    acts: Vec<Act>, nest: usize,
    /// registers of the running frames, one after the other. A segment never moves, and `saved` holds `top` and `end` of the earlier ones.
    /// Everything below `top` is a live value, everything from it on is not.
    top: *mut Value, end: *mut Value, segs: Vec<Box<[MaybeUninit<Value>]>>, saved: Vec<(*mut Value, *mut Value)>,
    /// where f-strings are put together
    text: String,
    /// what the frame that stopped last returned or yielded: handed over here because a Value inside results inside results is copied at every level
    out: Value,
    /// what the generator that ended last returned
    pub(crate) gen_ret: Value,
    /// lists and dicts being printed, to stop at cycles
    pub(crate) seen: Vec<i64>,
    _caching: crate::alloc::Caching,
}
/// built-in exceptions and their parents
pub(crate) const EXC: &[(&str, &str)] = &[("BaseException", ""), ("Exception", "BaseException"), ("SystemExit", "BaseException"), ("KeyboardInterrupt", "BaseException"), ("GeneratorExit", "BaseException"), ("ArithmeticError", "Exception"),
    ("OverflowError", "ArithmeticError"), ("ZeroDivisionError", "ArithmeticError"), ("FloatingPointError", "ArithmeticError"), ("LookupError", "Exception"), ("IndexError", "LookupError"), ("KeyError", "LookupError"), ("ValueError", "Exception"),
    ("UnicodeError", "ValueError"), ("UnicodeDecodeError", "UnicodeError"), ("UnicodeEncodeError", "UnicodeError"), ("TypeError", "Exception"), ("NameError", "Exception"), ("UnboundLocalError", "NameError"), ("AttributeError", "Exception"), ("RuntimeError", "Exception"),
    ("NotImplementedError", "RuntimeError"), ("RecursionError", "RuntimeError"), ("StopIteration", "Exception"), ("AssertionError", "Exception"), ("ImportError", "Exception"), ("ModuleNotFoundError", "ImportError"), ("MemoryError", "Exception"),
    ("OSError", "Exception"), ("FileNotFoundError", "OSError"), ("FileExistsError", "OSError"), ("PermissionError", "OSError"), ("IsADirectoryError", "OSError"), ("NotADirectoryError", "OSError"), ("TimeoutError", "OSError"), ("EOFError", "Exception"),
    ("SyntaxError", "Exception"), ("Warning", "Exception"), ("UserWarning", "Warning"), ("DeprecationWarning", "Warning"), ("RuntimeWarning", "Warning"), ("PatternError", "Exception"), ("JSONDecodeError", "ValueError")];

/// A frame with registers of its own: a generator, a module or a class body.
pub struct Frame { func: Rc<Func>, regs: Vec<Value>, pc: usize }
/// A running frame. `d` is the caller's register for the result, `b` the one that holds the object while `__init__` runs.
struct Act { func: Rc<Func>, regs: *mut Value, pc: u32, d: R, b: R, kind: u8 }
/// kinds of Act, or-ed: runs `__init__`, opened a new segment, its registers belong to a `Frame`
const NEW: u8 = 1; const SEG: u8 = 2; const OWN: u8 = 4;
/// how a frame stopped; the value is in `Vm::out`
#[derive(PartialEq)] enum Flow { Ret, Yield }
struct Trace(Vec<(Rc<Source>, u32, Rc<str>)>);
impl Host for Trace { fn type_name(&self) -> &str { "traceback" } fn repr(&self) -> String { "<traceback>".into() } }

impl Drop for Vm {
    /// functions and their module hold each other: empty the modules, the captured variables and the live objects, or every job would leak its arrays
    fn drop(&mut self) {
        for m in self.modules.values() { let v = m.attrs.borrow_mut().drain(); drop(v); }
        while let Some(c) = self.cells.pop() { let v = c.v.take(); drop(v); }
        while let Some(o) = self.objs.pop() { let v = o.attrs.borrow_mut().drain(); drop(v); }
    }
}
impl Vm {
    /// a machine with the built-in names and the std modules
    pub fn new(limits: Limits) -> Vm {
        let builtins = Rc::new(Module::new("builtins"));
        for (n, parent) in EXC {
            let mro: Vec<_> = match builtins.get(parent) { Some(Value::Class(p)) => std::iter::once(p.clone()).chain(p.mro.iter().cloned()).collect(), _ => vec![] };
            let bases = !mro.is_empty() as usize;
            builtins.set(n, Value::Class(Rc::new(Class::new((*n).into(), mro, bases, Attrs::default(), None, false))));
        }
        crate::builtins::fill(&builtins);
        let mut vm = Vm { limits, stdout: Box::new(|s| print!("{s}")), host_data: Box::new(()), argv: vec![], modules: HashMap::new(), sources: HashMap::new(), read_files: vec![], builtins: builtins.clone(), path: Value::list(vec![]),
            fuel: FUEL, used: 0, base: 0, cells: Live::new(offset_of!(CellObj, link)), objs: Live::new(offset_of!(Object, link)), excs: HashMap::new(),
            acts: vec![], nest: 0, top: std::ptr::null_mut(), end: std::ptr::null_mut(), segs: vec![], saved: vec![], text: String::new(), out: Value::None, gen_ret: Value::None, seen: vec![], _caching: crate::alloc::Caching::new() };
        vm.modules.insert(Sym::new("builtins"), builtins);
        crate::stdlib::fill(&mut vm);
        vm
    }
    /// Make native functions importable under `name` ("numpy", "kiln").
    pub fn add_module(&mut self, name: &str, m: Module) { self.modules.insert(Sym::new(name), Rc::new(m)); }
    /// Make an exception type: `raise!(name, ..)` then raises it and scripts catch it as itself or as `parent`, a built-in kind or one added before.
    /// Put the class it returns into a module for scripts to name it. A `base::Error` text never becomes it.
    pub fn add_exception(&mut self, name: &str, parent: &str) -> Res<Value> {
        let p = match self.excs.get(parent).cloned() { Some(p) => p, None => match self.builtins.get(parent) { Some(Value::Class(p)) if p.is_named("BaseException") => p, _ => raise!("ValueError", "add_exception: '{parent}' is not an exception type") } };
        let mro = std::iter::once(p.clone()).chain(p.mro.iter().cloned()).collect();
        let c = Rc::new(Class::new(name.into(), mro, 1, Attrs::default(), None, false));
        self.excs.insert(name.into(), c.clone());
        Ok(Value::Class(c))
    }
    /// Make script text importable; `file` is what errors show.
    pub fn add_source(&mut self, name: &str, file: &str, text: &str) { self.sources.insert(Sym::new(name), Rc::new(Source { file: file.into(), text: text.into() })); }
    /// Run a script as `__main__`; its folder comes first in sys.path. Keep the Vm while the module is in use.
    pub fn run_file(&mut self, path: impl AsRef<Path>) -> Res<Rc<Module>> {
        let p = path.as_ref();
        let text = match std::fs::read(p) { Ok(b) => b, Err(e) => raise!("FileNotFoundError", "cannot read script {}: {e}", p.display()) };
        let Ok(text) = String::from_utf8(text) else { raise!("SyntaxError", "{} is not UTF-8 text", p.display()) };
        let dir = p.parent().map(|d| crate::stdlib::slash(d)).unwrap_or_default();
        if let Value::List(l) = &self.path { l.v.borrow_mut().insert(0, Value::from(if dir.is_empty() { ".".into() } else { dir })); }
        if self.argv.is_empty() { self.argv.push(crate::stdlib::slash(p)); }
        if let Some(m) = self.modules.get(&Sym::new("sys")) { m.set("argv", Value::list(self.argv.iter().map(|x| Value::str(x)).collect())); }
        self.run_source("__main__", &crate::stdlib::slash(p), &text)
    }
    /// Run script text as the module `name`.
    pub fn run_source(&mut self, name: &str, file: &str, text: &str) -> Res<Rc<Module>> { self.exec_module(Sym::new(name), &Rc::new(Source { file: file.into(), text: text.into() })) }
    fn exec_module(&mut self, name: Sym, src: &Rc<Source>) -> Res<Rc<Module>> {
        let m = Rc::new(Module::new(&name.str()));
        m.set("__name__", &*name.str());
        m.set("__file__", &*src.file);
        let code = code::compile(src, &parse::parse(src)?, &m, &self.builtins)?;
        let old = self.modules.insert(name, m.clone());
        if let Err(e) = self.run_frame(&mut Frame::new(code, m.clone()), None) { match old { Some(o) => { self.modules.insert(name, o); } None if &*name.str() != "__main__" => { self.modules.remove(&name); let v = m.attrs.borrow_mut().drain(); drop(v); } _ => {} } return Err(e); }
        Ok(m)
    }
    pub(crate) fn import(&mut self, name: Sym) -> Res<Rc<Module>> {
        if let Some(m) = self.modules.get(&name) { return Ok(m.clone()); }
        let n = name.str();
        if let Some((parent, _)) = n.rsplit_once('.') { self.import(Sym::new(parent))?; }
        let mut src = self.sources.get(&name).cloned().or_else(|| crate::stdlib::source(&n).map(|t| Rc::new(Source { file: format!("<{n}>").into(), text: t.into() })));
        if src.is_none() {
            let rel = n.replace('.', "/");
            for d in self.collect(&self.path.clone())? {
                let Some(d) = d.as_str() else { continue };
                for f in [format!("{d}/{rel}.py"), format!("{d}/{rel}/__init__.py")] {
                    if src.is_none() { if let Ok(t) = std::fs::read_to_string(&f) { src = Some(Rc::new(Source { file: f.replace("//", "/").into(), text: t.into() })); self.read_files.push(f.as_str().into()); } }
                }
            }
        }
        let Some(src) = src else {
            let mut known: Vec<Rc<str>> = self.modules.keys().chain(self.sources.keys()).map(|k| k.str()).chain(crate::stdlib::SOURCES.iter().map(|s| s.0.into())).filter(|k| !k.starts_with('_')).collect();
            known.sort();
            raise!("ModuleNotFoundError", "No module named '{n}'{}", suggest(&n, known.iter().map(|k| &**k), true))
        };
        let m = self.exec_module(name, &src)?;
        if let Some((parent, leaf)) = n.rsplit_once('.') { self.modules[&Sym::new(parent)].set(leaf, Value::Module(m.clone())); }
        Ok(m)
    }

    // ---- limits ----
    /// Count `n` steps of native work; errors once the limit or the deadline is passed.
    pub fn tick(&mut self, n: u64) -> Res<()> { if n < self.fuel as u64 { self.fuel -= n as u32; return Ok(()); } self.refuel(n) }
    /// Check the cancel flag, the deadline and the other limits now: for native code between long pieces of work.
    pub fn poll(&mut self) -> Res<()> { self.refuel(0) }
    /// the cancel flag and the deadline, for native code that runs without the Vm
    pub fn stopper(&self) -> Stop { Stop { cancel: self.limits.cancel.clone(), deadline: self.limits.deadline } }
    /// before making a value of `n` elements of `each` bytes: refuses huge ones and counts the copying as steps, which also checks the memory held
    pub(crate) fn room(&mut self, n: usize, each: usize) -> Res<()> {
        let b = n.saturating_mul(each);
        if b > MAX_BYTES { raise!("MemoryError", "a single value of {n} elements is too large"); }
        self.tick(b as u64 / 256)
    }
    /// RecursionError when native code called by the script has used up the stack
    pub(crate) fn deep(&self) -> Res<()> {
        let mark = 0u8;
        if !self.acts.is_empty() && self.base.abs_diff(&raw const mark as usize) > self.limits.stack { raise!("RecursionError", "maximum recursion depth exceeded: the values are nested too deeply"); }
        Ok(())
    }
    #[cold]
    fn refuel(&mut self, n: u64) -> Res<()> {
        self.used = self.used.saturating_add((FUEL - self.fuel) as u64).saturating_add(n);
        self.fuel = FUEL;
        if crate::alloc::held() > self.limits.memory { let mut e = Exc::new("MemoryError", format!("the script holds more than its {} MB: drop what is no longer needed, or work in smaller pieces", self.limits.memory >> 20)); e.0.fatal = true; return Err(e); }
        let why = if self.limits.cancel.load(Relaxed) { "stopped: the job was cancelled".into() }
            else if self.used > self.limits.steps { format!("stopped after {} steps: the script loops too long; use array operations or raise the step limit", self.limits.steps) }
            else if self.limits.deadline.is_some_and(|d| Instant::now() > d) { "stopped at the deadline: the script takes too long".into() } else { return Ok(()) };
        let mut e = Exc::new("TimeoutError", why);
        e.0.fatal = true;
        Err(e)
    }
    fn cell(&mut self, v: Value) -> Value { let c = Rc::new(CellObj { link: Link::default(), v: RefCell::new(v) }); self.cells.add(&c); Value::Cell(c) }
    pub(crate) fn object(&mut self, class: &Rc<Class>, data: Value) -> Value {
        let mut o = Rc::<Object>::new_uninit();
        let p = Rc::get_mut(&mut o).expect("a new Rc").as_mut_ptr();
        // SAFETY: all four fields are written. In place, because an Object built on the stack first is copied before its small writes have arrived there
        let o = unsafe {
            (&raw mut (*p).link).write(Link::default());
            (&raw mut (*p).class).write(class.clone());
            (&raw mut (*p).attrs).write(RefCell::new(Attrs::with_capacity(class.size.get() as usize)));
            (&raw mut (*p).data).write(data);
            o.assume_init()
        };
        self.objs.add(&o);
        Value::Object(o)
    }

    // ---- frames ----
    /// registers for a frame that does not fit the open segment
    #[cold]
    fn segment(&mut self, n: usize) {
        let k = self.saved.len();
        self.saved.push((self.top, self.end));
        if self.segs.get(k).is_none_or(|s| s.len() < n) { self.segs.truncate(k); self.segs.push(Box::new_uninit_slice(n.max(2048 << k.min(6)))); }
        let s = self.segs[k].as_mut_ptr_range();
        (self.top, self.end) = (s.start as *mut Value, s.end as *mut Value);
    }
    #[cold]
    fn too_deep(&self) -> Exc { Exc::new("RecursionError", format!("maximum recursion depth exceeded ({} calls deep)", self.acts.len())) }
    #[inline(always)]
    fn act(&mut self, func: Rc<Func>, regs: *mut Value, pc: u32, d: R, b: R, kind: u8) {
        // not push(): it builds the Act elsewhere in small pieces and then waits for them to copy it in one
        if self.acts.len() == self.acts.capacity() { self.acts.reserve(64); }
        // SAFETY: there is room for one more, and every field is written before it counts
        unsafe {
            let a = self.acts.as_mut_ptr().add(self.acts.len());
            (&raw mut (*a).func).write(func);
            (&raw mut (*a).regs).write(regs);
            (&raw mut (*a).pc).write(pc);
            (&raw mut (*a).d).write(d);
            (&raw mut (*a).b).write(b);
            (&raw mut (*a).kind).write(kind);
            self.acts.set_len(self.acts.len() + 1);
        }
    }
    /// Make `g`, which is `simple`, the running frame: a copy of `me` unless it is null, then the `n` values at `w`, which move to the top of the register stack.
    /// SAFETY: `me` is null or points at a live value, `w` points at `n` live values outside the free part of the register stack, and n + me <= g.code.npos
    #[inline(always)]
    unsafe fn enter(&mut self, g: Rc<Func>, me: *const Value, w: *mut Value, n: usize, d: R, b: R, mut kind: u8) -> Res<()> {
        self.tick(1)?;
        let c = &*g.code;
        let has = n + !me.is_null() as usize;
        if self.acts.len() >= self.nest && !self.acts.is_empty() { return Err(self.too_deep()); }
        if has < c.npos && g.defaults[has..c.npos].iter().any(|v| matches!(v, Value::Unbound)) { return Err(self.missing(&g, |i| i < has)); }
        if (self.end as usize - self.top as usize) < c.nregs * size_of::<Value>() { self.segment(c.nregs); kind |= SEG; }
        let regs = self.top;
        // the frame has nregs registers and the segment has room for them
        if has > n { regs.write((*me).clone()); }
        for i in 0..n { shift(w.add(i), regs.add(has - n + i)); w.add(i).write(Value::Unbound); }
        for i in has..c.npos { regs.add(i).write(g.defaults[i].clone()); }
        for i in c.npos..c.nregs { regs.add(i).write(Value::Unbound); }
        for ((_, r), k) in c.captures.iter().zip(&g.closure) { *regs.add(*r as usize) = Value::Cell(k.clone()); }
        self.top = regs.add(c.nregs);
        self.act(g, regs, 0, d, b, kind);
        Ok(())
    }
    /// `enter` for registers that `bind_args` has filled
    fn enter_bound(&mut self, g: Rc<Func>, mut regs: Vec<Value>, d: R, b: R, mut kind: u8) -> Res<()> {
        self.tick(1)?;
        if self.acts.len() >= self.nest && !self.acts.is_empty() { return Err(self.too_deep()); }
        let n = regs.len();
        if (self.end as usize - self.top as usize) < n * size_of::<Value>() { self.segment(n); kind |= SEG; }
        // SAFETY: there is room for n values, and the Vec forgets the ones that moved
        unsafe { regs.as_ptr().copy_to_nonoverlapping(self.top, n); regs.set_len(0); }
        self.act(g, self.top, 0, d, b, kind);
        // SAFETY: as above
        self.top = unsafe { self.top.add(n) };
        Ok(())
    }
    /// drop the innermost frame
    #[inline(always)]
    fn leave(&mut self) -> (R, R, u8) {
        let a = self.acts.last().expect("a running frame");
        let r = (a.d, a.b, a.kind);
        if a.kind & OWN == 0 {
            // SAFETY: enter() put nregs live values there, and nothing uses them after this
            for i in 0..a.func.code.nregs { unsafe { let p = a.regs.add(i); if (*p).heap() { p.drop_in_place(); } } }
            self.top = a.regs;
            if a.kind & SEG != 0 { (self.top, self.end) = self.saved.pop().expect("an earlier segment"); }
        }
        // not pop(): it would copy the whole Act
        self.acts.truncate(self.acts.len() - 1);
        r
    }
    /// run the frame just entered, from native code
    fn run_entered(&mut self) -> Res<Value> {
        let r = self.run(self.acts.len() - 1, None);
        self.leave();
        r?;
        Ok(take(&mut self.out))
    }
    /// run a frame that keeps its registers
    fn run_frame(&mut self, f: &mut Frame, throw: Option<Exc>) -> Res<Flow> {
        if self.acts.len() >= self.nest && !self.acts.is_empty() { return Err(self.too_deep()); }
        self.act(f.func.clone(), f.regs.as_mut_ptr(), f.pc as u32, 0, 0, OWN);
        let r = self.run(self.acts.len() - 1, throw);
        f.pc = self.acts.last().map_or(0, |a| a.pc as usize);
        self.leave();
        r
    }

    // ---- calls ----
    /// Call anything callable.
    pub fn call(&mut self, f: &Value, args: impl Into<Args>) -> Res<Value> { let mut a = args.into(); if a.kw.is_empty() { self.call_pos(f, &mut a.pos) } else { self.call_kw(f, a) } }
    /// positional call; the arguments are taken out of the slice
    pub(crate) fn call_pos(&mut self, f: &Value, a: &mut [Value]) -> Res<Value> {
        match f {
            Value::Func(g) => self.call_func(g, Value::Unbound, a),
            Value::Native(n) => self.call_native(n, a),
            Value::Bound(b) => match &b.1 { Value::Func(g) => self.call_func(g, b.0.clone(), a), g => { let mut v: Vec<Value> = std::iter::once(b.0.clone()).chain(a.iter_mut().map(take)).collect(); self.call_pos(g, &mut v) } },
            Value::Class(c) => {
                let Some(init) = c.init() else { return self.construct(c, a.iter_mut().map(take).collect::<Vec<_>>().into()) };
                let o = self.object(c, Value::Unbound);
                let r = self.call_func(&init, o.clone(), a)?;
                if !r.is_none() { return Err(init_result(&r)); }
                Ok(o)
            }
            _ => self.call_kw(f, a.iter_mut().map(take).collect::<Vec<_>>().into()),
        }
    }
    fn call_native(&mut self, n: &Rc<Native>, a: &mut [Value]) -> Res<Value> {
        match (&n.f, &*a) {
            (NativeFn::F1(f), [x]) => { let v = if let Value::Float(x) = x { *x } else { x.num(&n.name)? }; crate::stdlib::checked(f(v), v, 0.0, v.abs() <= 1.0) }
            (NativeFn::F2(f), [x, y]) => { let (x, y) = (x.num(&n.name)?, y.num(&n.name)?); crate::stdlib::checked(f(x, y), x, y, x == 0.0) }
            (NativeFn::Pos(lo, hi, f), _) if a.len() >= *lo as usize && a.len() <= *hi as usize => f(self, a),
            (NativeFn::Quick(f, g), _) => { if let Some(v) = f(self, a)? { return Ok(v); } g(self, a.iter_mut().map(take).collect::<Vec<_>>().into()) }
            (NativeFn::Any(f), _) => f(self, a.iter_mut().map(take).collect::<Vec<_>>().into()),
            (k, _) => {
                let (lo, hi) = match k { NativeFn::F1(_) => (1, 1), NativeFn::F2(_) => (2, 2), NativeFn::Pos(a, b, _) => (*a, *b), _ => (0, 0) };
                raise!("TypeError", "{}() takes {} argument{} but {} were given", n.name, if lo == hi { lo.to_string() } else { format!("{lo} to {hi}") }, if hi == 1 { "" } else { "s" }, a.len())
            }
        }
    }
    /// `me` goes before the arguments unless it is Unbound
    fn call_func(&mut self, f: &Rc<Func>, me: Value, a: &mut [Value]) -> Res<Value> {
        if !fits(f, a.len() + !matches!(me, Value::Unbound) as usize) { return self.call_bound(f, Some(me).filter(|m| !matches!(m, Value::Unbound)).into_iter().chain(a.iter_mut().map(take)).collect::<Vec<_>>().into()); }
        // SAFETY: the slice is live and not in the free part of the register stack
        unsafe { self.enter(f.clone(), if let Value::Unbound = me { std::ptr::null() } else { &me }, a.as_mut_ptr(), a.len(), 0, 0, 0)?; }
        self.run_entered()
    }
    #[cold]
    fn missing(&self, f: &Func, has: impl Fn(usize) -> bool) -> Exc {
        let c = &f.code;
        let m: Vec<String> = (0..c.npos + c.nkw).filter(|&i| !has(i) && matches!(f.defaults[i], Value::Unbound)).map(|i| format!("'{}'", c.params[i].str())).collect();
        Exc::new("TypeError", format!("{}() missing {} required argument{}: {}; signature: {}", c.name, m.len(), if m.len() == 1 { "" } else { "s" }, m.join(", "), signature(f)))
    }
    fn call_bound(&mut self, f: &Rc<Func>, a: Args) -> Res<Value> {
        let regs = self.bind_args(f, a)?;
        if f.code.is_gen { self.tick(1)?; return Ok(Iter::Gen(Box::new(Frame { func: f.clone(), regs, pc: 0 })).into()); }
        self.enter_bound(f.clone(), regs, 0, 0, 0)?;
        self.run_entered()
    }
    /// A call whose result belongs in register `d` of the running frame. A script function becomes the running frame and the answer is None; anything else is called here.
    fn invoke(&mut self, f: &Value, mut a: Args, d: R, b: R) -> Res<Option<Value>> {
        match f {
            Value::Func(g) if !g.code.is_gen => { let r = self.bind_args(g, a)?; self.enter_bound(g.clone(), r, d, b, 0)?; Ok(None) }
            Value::Bound(m) if matches!(m.1, Value::Func(_)) => { a.pos.insert(0, m.0.clone()); self.invoke(&m.1, a, d, b) }
            Value::Class(c) => {
                let Some(g) = c.init() else { return self.construct(c, a).map(Some) };
                let o = self.object(c, Value::Unbound);
                a.pos.insert(0, o.clone());
                let r = self.bind_args(&g, a)?;
                // SAFETY: b is a register of the running frame
                unsafe { *self.acts.last().expect("a running frame").regs.add(b as usize) = o; }
                self.enter_bound(g, r, d, b, NEW)?;
                Ok(None)
            }
            _ => self.call(f, a).map(Some),
        }
    }
    /// the registers a call starts with
    fn bind_args(&mut self, f: &Func, a: Args) -> Res<Vec<Value>> {
        let c = &f.code;
        let named = c.npos + c.nkw;
        let mut regs = vec![Value::Unbound; c.nregs];
        let given = a.pos.len();
        let mut pos = a.pos.into_iter();
        for (r, v) in regs[..c.npos].iter_mut().zip(&mut pos) { *r = v; }
        let rest: Vec<Value> = pos.collect();
        if c.args { regs[named] = Value::tuple(rest); } else if !rest.is_empty() {
            raise!("TypeError", "{}() takes {} positional argument{} but {given} were given; signature: {}", c.name, c.npos, if c.npos == 1 { "" } else { "s" }, signature(f));
        }
        let mut extra = Dict::default();
        for (k, v) in a.kw {
            match c.params[..named].iter().position(|p| *p.str() == *k).filter(|i| *i >= c.ponly) {
                Some(i) if matches!(regs[i], Value::Unbound) => regs[i] = v,
                Some(_) => raise!("TypeError", "{}() got multiple values for argument '{k}'; signature: {}", c.name, signature(f)),
                None if c.kwargs => extra.set_str(&k, v),
                None => { let names: Vec<_> = c.params[..named].iter().map(|p| p.str()).collect(); raise!("TypeError", "{}() got an unexpected keyword argument '{k}'{}; signature: {}", c.name, suggest(&k, names.iter().map(|n| &**n), false), signature(f)) }
            }
        }
        if c.kwargs { regs[named + c.args as usize] = Value::dict(extra); }
        for i in 0..named { if matches!(regs[i], Value::Unbound) { if matches!(f.defaults[i], Value::Unbound) { return Err(self.missing(f, |i| !matches!(regs[i], Value::Unbound))); } regs[i] = f.defaults[i].clone(); } }
        for ((_, r), k) in c.captures.iter().zip(&f.closure) { regs[*r as usize] = Value::Cell(k.clone()); }
        Ok(regs)
    }
    fn call_kw(&mut self, f: &Value, mut a: Args) -> Res<Value> {
        match f {
            Value::Func(g) => self.call_bound(g, a),
            Value::Native(n) => match &n.f { NativeFn::Any(g) => g(self, a), NativeFn::Quick(_, g) => g(self, a), _ if a.kw.is_empty() => self.call_native(n, &mut a.pos), _ => raise!("TypeError", "{}() takes no keyword arguments", n.name) },
            Value::Bound(b) => { a.pos.insert(0, b.0.clone()); self.call_kw(&b.1, a) }
            Value::Class(c) => self.construct(c, a),
            Value::Object(o) => match o.class.lookup(s::__call__) { Some(g) => { a.pos.insert(0, f.clone()); self.call_kw(&g, a) } None => raise!("TypeError", "'{}' object is not callable", o.class.name) },
            Value::Host(h) => h.call(f, self, a),
            Value::Module(m) => raise!("TypeError", "'module' object is not callable: call a function of it, like {}.name(..)", m.name),
            _ => raise!("TypeError", "'{}' object is not callable", f.type_name()),
        }
    }
    /// `me.name(args)`, positional; `a[0]` is `me` itself
    fn call_method(&mut self, name: Sym, hint: &Cell<u32>, a: &mut [Value]) -> Res<Value> {
        let (me, rest) = a.split_first_mut().unwrap();
        let f = match me {
            Value::Module(m) => m.attrs.borrow().get_hint(name, hint).cloned(),
            Value::Object(o) => {
                let own = o.attrs.borrow().get(name).cloned();
                if own.is_none() { if let Some(Value::Func(f)) = o.class.lookup(name) { return self.call_func(&f, Value::Unbound, a); } }
                own
            }
            // the two that hot loops call; found here instead of in the long match behind methods::call
            Value::Dict(d) if name == s::get && matches!(rest.len(), 1 | 2) => return Ok(match self.dict_get(&d.d, &rest[0])? { Some(v) => v, None => rest.get_mut(1).map(take).unwrap_or_default() }),
            Value::Dict(d) if name == s::setdefault && rest.len() == 2 => {
                let (h, i) = self.dict_find(&d.d, &rest[0])?;
                if let Some(i) = i { return Ok(d.d.borrow().entry(i).expect("a found entry").1.clone()); }
                let v = rest[1].clone();
                d.d.borrow_mut().push(h, take(&mut rest[0]), v.clone());
                d.sync();
                return Ok(v);
            }
            Value::Host(h) => { let h = h.clone(); return h.method(me, self, &name.str(), rest.iter_mut().map(take).collect::<Vec<_>>().into()); }
            Value::List(_) | Value::Dict(_) | Value::Str(_) | Value::Set(_) | Value::Tuple(_) | Value::Bytes(_) => match methods::call(self, me, name, rest, &[]) { Some(r) => return r, None => None },
            _ => None,
        };
        let f = match f { Some(f) => f, None => self.getattr(me, name)? };
        self.call_pos(&f, rest)
    }
    /// `v.name(args)`
    pub fn method(&mut self, v: &Value, name: &str, args: impl Into<Args>) -> Res<Value> {
        let mut a = args.into();
        if a.kw.is_empty() { a.pos.insert(0, v.clone()); return self.call_method(Sym::new(name), &Cell::new(0), &mut a.pos); }
        self.method_kw(v, Sym::new(name), a)
    }
    fn method_kw(&mut self, v: &Value, name: Sym, a: Args) -> Res<Value> {
        if let Value::Host(h) = v { return h.clone().method(v, self, &name.str(), a); }
        if let Some(r) = methods::call(self, v, name, &a.pos, &a.kw) { return r; }
        // getattr would answer with a function that ends up here again
        if methods::names(&v.type_name()).any(|m| Sym::new(m) == name) && !matches!(v, Value::Object(_)) { return Err(self.no_attr(v, name)); }
        let f = self.getattr(v, name)?;
        self.call_kw(&f, a)
    }
    /// call a dunder method if the object's class defines it
    pub(crate) fn dunder(&mut self, o: &Value, name: Sym, args: &[Value]) -> Option<Res<Value>> {
        let Value::Object(x) = o else { return None };
        let f = x.class.lookup(name)?;
        if let Value::Func(f) = &f { if args.len() < 3 { let mut a = [Value::Unbound, Value::Unbound]; for (x, y) in a.iter_mut().zip(args) { *x = y.clone(); } return Some(self.call_func(f, o.clone(), &mut a[..args.len()])); } }
        let mut a = vec![o.clone()];
        a.extend(args.iter().cloned());
        Some(self.call_pos(&f, &mut a))
    }

    // ---- classes ----
    fn construct(&mut self, c: &Rc<Class>, a: Args) -> Res<Value> {
        if let Some(n) = &c.ctor { return if let NativeFn::Any(f) = &n.f { f(self, a) } else { unreachable!("constructors take Args") }; }
        let init = c.lookup(s::__init__);
        let o = if let Some(new) = c.lookup(s::__new__) {
            let mut b = a.clone();
            b.pos.insert(0, Value::Class(c.clone()));
            let o = self.call_kw(&new, b)?;
            if !matches!(&o, Value::Object(x) if x.class.is(c)) { return Ok(o); }
            o
        } else {
            let data = match c.mro.iter().find_map(|b| b.ctor.clone().filter(|_| &*b.name != "object").map(|f| (b.name.clone(), f))) {
                Some((n, f)) => { let NativeFn::Any(f) = &f.f else { unreachable!() }; let own = init.is_some() && matches!(&*n, "list" | "dict" | "set"); f(self, if own { Args::default() } else { a.clone() })? }
                None => Value::Unbound,
            };
            let plain = matches!(data, Value::Unbound) && init.is_none() && !c.is_named("BaseException");
            if plain && (!a.pos.is_empty() || !a.kw.is_empty()) { raise!("TypeError", "{}() takes no arguments: the class has no __init__", c.name); }
            let o = self.object(c, data);
            if c.is_named("BaseException") { if let Value::Object(x) = &o { x.attrs.borrow_mut().set(s::args, Value::tuple(a.pos.clone())); } }
            o
        };
        if let Some(f) = init { let mut a = a; a.pos.insert(0, o.clone()); let r = self.call_kw(&f, a)?; if !r.is_none() { return Err(init_result(&r)); } }
        Ok(o)
    }
    fn make_class(&mut self, code: &Rc<Code>, bases: Vec<Value>, regs: &[Value], globals: &Rc<Module>) -> Res<Value> {
        let mut f = Frame::new(code.clone(), globals.clone());
        for (p, r) in &code.captures { f.regs[*r as usize] = regs[*p as usize].clone(); }
        self.run_frame(&mut f, None)?;
        // C3 order, so that diamonds resolve as in Python
        let mut lists: Vec<Vec<Rc<Class>>> = vec![];
        for b in &bases { let Value::Class(b) = b else { raise!("TypeError", "a base class must be a class, not {}", b.type_name()) }; lists.push(std::iter::once(b.clone()).chain(b.mro.iter().cloned()).collect()); }
        lists.push(lists.iter().map(|l| l[0].clone()).collect());
        let mut mro = vec![];
        loop {
            lists.retain(|l| !l.is_empty());
            if lists.is_empty() { break; }
            let Some(n) = lists.iter().map(|l| &l[0]).find(|c| !lists.iter().any(|l| l[1..].iter().any(|x| Rc::ptr_eq(x, c)))).cloned() else { raise!("TypeError", "cannot order the base classes of {}", code.name) };
            lists.iter_mut().for_each(|l| if Rc::ptr_eq(&l[0], &n) { l.remove(0); });
            mro.push(n);
        }
        let mut attrs = Attrs::default();
        for (n, r) in &code.class_names { let v = take(&mut f.regs[*r as usize]); if !matches!(v, Value::Unbound) { attrs.set(*n, v); } }
        attrs.set(s::__module__, Value::Str(globals.name.clone()));
        if attrs.get(s::__doc__).is_none() { attrs.set(s::__doc__, code.doc.clone().unwrap_or_default()); }
        if !code.anns.is_empty() { let mut d = Dict::default(); for n in &code.anns { d.set_str(&n.str(), Value::None); } attrs.set(s::__annotations__, Value::dict(d)); }
        let named: Vec<(Sym, Value)> = attrs.iter().filter(|e| matches!(e.1, Value::Object(o) if o.class.lookup(s::__set_name__).is_some())).map(|e| (e.0, e.1.clone())).collect();
        let plain = mro.iter().all(|c| c.plain || &*c.name == "object");
        let c = Value::Class(Rc::new(Class::new(code.name.clone(), mro, bases.len(), attrs, None, plain)));
        if let Some(Value::Cell(k)) = code.class_cell.map(|r| &f.regs[r as usize]) { *k.v.borrow_mut() = c.clone(); }
        drop(f);
        for (n, v) in named { self.dunder(&v, s::__set_name__, &[c.clone(), Value::Str(n.str())]).transpose()?; }
        if let Value::Class(k) = &c { if let Some(f) = k.mro.iter().find_map(|b| b.attrs.borrow().get(s::__init_subclass__).cloned()) { let f = if let Value::Desc(d) = &f { if let Desc::ClassMethod(f) = &**d { f.clone() } else { f.clone() } } else { f }; self.call(&f, vec![c.clone()])?; } }
        Ok(c)
    }
    /// what an attribute found on a class gives when read through `me`
    fn bind(&mut self, me: &Value, v: Value) -> Res<Value> {
        Ok(match &v {
            Value::Func(_) => Value::Bound(Rc::new((me.clone(), v))),
            Value::Desc(d) => match &**d {
                Desc::Property(g, _) => return self.call(&g.clone(), vec![me.clone()]),
                Desc::Static(f) => f.clone(),
                Desc::ClassMethod(f) => Value::Bound(Rc::new((match me { Value::Object(o) => Value::Class(o.class.clone()), _ => me.clone() }, f.clone()))),
                Desc::Super(..) => v,
            },
            Value::Object(_) => match self.dunder(&v, s::__get__, &[me.clone(), self.type_of(me)]) { Some(r) => return r, None => v },
            _ => v,
        })
    }
    /// `v.name`
    pub fn getattr(&mut self, v: &Value, name: Sym) -> Res<Value> {
        if let Value::Host(h) = v { return h.getattr(v, self, &name.str()); }
        match self.find_attr(v, name)? { Some(x) => Ok(x), None => Err(self.no_attr(v, name)) }
    }
    fn no_attr(&self, v: &Value, name: Sym) -> Exc {
        let n = name.str();
        let known = self.dir(v);
        let head = match v { Value::Module(m) => format!("module '{}'", m.name), Value::Class(c) => format!("type object '{}'", c.name), _ => format!("'{}' object", v.type_name()) };
        Exc::new("AttributeError", format!("{head} has no attribute '{n}'{}", suggest(&n, known.iter().map(|k| &**k).filter(|k| !k.starts_with("__")), !matches!(v, Value::Module(_)))))
    }
    pub(crate) fn dir(&self, v: &Value) -> Vec<Rc<str>> {
        let of = |a: &RefCell<Attrs>| a.borrow().iter().map(|e| e.0.str()).collect::<Vec<_>>();
        match v {
            Value::Object(o) => { let mut d = of(&o.attrs); for c in std::iter::once(&o.class).chain(&o.class.mro) { d.extend(of(&c.attrs)); } if !matches!(o.data, Value::Unbound) { d.extend(self.dir(&o.data)); } d }
            Value::Class(c) => { let mut d = of(&c.attrs); for c in &c.mro { d.extend(of(&c.attrs)); } d.extend(methods::names(&c.name).map(Into::into)); d }
            Value::Module(m) => m.names(), Value::Func(f) => of(&f.attrs), Value::Host(h) => h.dir().into_iter().map(Into::into).collect(),
            _ => methods::names(&v.type_name()).map(Into::into).collect(),
        }
    }
    pub(crate) fn type_of(&self, v: &Value) -> Value {
        if let Value::Object(o) = v { return Value::Class(o.class.clone()); }
        let n = v.type_name();
        if let Some(c) = self.builtins.get(&n) { if matches!(c, Value::Class(_)) { return c; } }
        // a Host's class lives in the module that made it
        if let Value::Host(_) = v { for m in self.modules.values() { if let Some(c @ Value::Class(_)) = m.get(&n) { return c; } } }
        Value::Class(Rc::new(Class::new(n, vec![], 0, Attrs::default(), None, false)))
    }
    /// StopIteration with the value the generator returned
    pub(crate) fn stop(&mut self) -> Exc {
        let v = take(&mut self.gen_ret);
        let c = self.builtins.get("StopIteration").unwrap_or_default();
        match self.call(&c, if v.is_none() { vec![] } else { vec![v] }) { Ok(e) => self.exc_from(&e), Err(e) => e }
    }
    /// `v.name`, None when it is missing or `__getattr__` says so
    pub fn try_attr(&mut self, v: &Value, name: Sym) -> Res<Option<Value>> { match self.find_attr(v, name) { Err(e) if &*e.0.kind == "AttributeError" => Ok(None), r => r } }
    /// `v.name`, None when there is no such attribute
    pub(crate) fn find_attr(&mut self, v: &Value, name: Sym) -> Res<Option<Value>> {
        let some = |v: Value| Ok(Some(v));
        match v {
            Value::Object(o) => {
                if let Some(x) = o.attrs.borrow().get(name) { return some(x.clone()); }
                if let Some(x) = o.class.lookup(name) { return self.bind(v, x).map(Some); }
                match name {
                    s::__class__ => return some(Value::Class(o.class.clone())),
                    s::__dict__ => { let mut d = Dict::default(); for (k, x) in o.attrs.borrow().iter() { d.set_str(&k.str(), x.clone()); } return some(Value::Dict(Rc::new(DictObj { d: RefCell::new(d), owner: Some(Owner::Object(Rc::downgrade(o))) }))); }
                    s::__doc__ | s::__cause__ | s::__traceback__ => return some(Value::None),
                    s::value | s::code if o.class.is_named("StopIteration") || o.class.is_named("SystemExit") => return some(match o.attrs.borrow().get(s::args) { Some(Value::Tuple(t)) if !t.is_empty() => t[0].clone(), _ => Value::None }),
                    s::__init__ => { let me = v.clone(); return some(Value::native("__init__", move |vm, a| vm.init_data(&me, a))); }
                    s::with_traceback => { let me = v.clone(); return some(Value::native("with_traceback", move |_, _| Ok(me.clone()))); }
                    _ => {}
                }
                if !matches!(o.data, Value::Unbound) { if let Some(x) = self.find_attr(&o.data.clone(), name)? { return some(x); } }
                if let Some(r) = self.dunder(v, s::__getattr__, &[Value::Str(name.str())]) { return r.map(Some); }
                Ok(None)
            }
            Value::Class(c) => {
                if let Some(x) = c.lookup(name) {
                    return some(match &x { Value::Desc(d) => match &**d { Desc::Static(f) => f.clone(), Desc::ClassMethod(f) => Value::Bound(Rc::new((v.clone(), f.clone()))), _ => x }, _ => x });
                }
                match name {
                    s::__name__ | s::__qualname__ => return some(Value::Str(c.name.clone())), s::__doc__ => return some(Value::None),
                    s::__mro__ => return some(Value::tuple(std::iter::once(v.clone()).chain(c.mro.iter().map(|c| Value::Class(c.clone()))).chain(self.builtins.get("object").filter(|o| !o.is(v))).collect())),
                    s::__bases__ => return some(Value::tuple(c.mro.iter().take(c.bases).map(|c| Value::Class(c.clone())).collect())),
                    s::__annotations__ => return some(Value::dict(Dict::default())),
                    s::__dict__ => { let mut d = Dict::default(); for (k, x) in c.attrs.borrow().iter() { d.set_str(&k.str(), x.clone()); } return some(Value::dict(d)); }
                    s::__new__ => return some(builtin_new()),
                    s::__setattr__ => return some(Value::native("__setattr__", |_, a| { let [o, n, v] = a.bind("__setattr__(self, name, value)")?; set_raw(&o, &n, v) })),
                    s::__init__ => return some(Value::native("__init__", |vm, mut a| { if a.pos.is_empty() { raise!("TypeError", "__init__ needs an object"); } let me = a.pos.remove(0); vm.init_data(&me, a) })),
                    _ => {}
                }
                let Some(base) = std::iter::once(c).chain(&c.mro).find(|b| b.ctor.is_some()) else { return Ok(None) };
                if matches!((&*base.name, name), ("dict", s::fromkeys) | ("str", s::maketrans) | ("bytes", s::fromhex) | ("int", s::from_bytes)) {
                    let (n, empty) = (name, match &*base.name { "dict" => Value::dict(Dict::default()), "int" => Value::Int(0), "bytes" => Value::Bytes(Rc::new(vec![])), _ => Value::str("") });
                    return some(Value::native(&name.str(), move |vm, a| methods::call(vm, &empty, n, &a.pos, &a.kw).unwrap()));
                }
                if !methods::names(&base.name).any(|m| Sym::new(m) == name) { return Ok(None); }
                some(Value::native(&name.str(), move |vm, mut a| { if a.pos.is_empty() { raise!("TypeError", "unbound method {}() needs an argument", name.str()); } let me = a.pos.remove(0); vm.method_kw(&me, name, a) }))
            }
            Value::Module(m) => {
                if let Some(x) = m.attrs.borrow().get(name) { return some(x.clone()); }
                match name {
                    s::__name__ => some(Value::Str(m.name.clone())),
                    s::__dict__ => { let mut d = Dict::default(); for (k, x) in m.attrs.borrow().iter() { d.set_str(&k.str(), x.clone()); } some(Value::Dict(Rc::new(DictObj { d: RefCell::new(d), owner: Some(Owner::Module(Rc::downgrade(m))) }))) }
                    s::__doc__ | s::__file__ => some(Value::None), _ => Ok(None),
                }
            }
            Value::Func(f) => {
                if let Some(x) = f.attrs.borrow().get(name) { return some(x.clone()); }
                match name {
                    s::__name__ | s::__qualname__ => some(Value::Str(f.code.name.clone())), s::__doc__ => some(f.code.doc.clone().unwrap_or_default()), s::__module__ => some(Value::Str(f.globals.name.clone())),
                    s::__defaults__ => some(Value::tuple(f.defaults.iter().filter(|d| !matches!(d, Value::Unbound)).cloned().collect())),
                    s::__dict__ => { let mut d = Dict::default(); for (k, x) in f.attrs.borrow().iter() { d.set_str(&k.str(), x.clone()); } some(Value::dict(d)) }
                    _ => Ok(None),
                }
            }
            Value::Native(f) => Ok(matches!(name, s::__name__ | s::__qualname__).then(|| Value::Str(f.name.clone())).or((name == s::__doc__).then_some(Value::None))),
            Value::Bound(b) => if &*name.str() == "__self__" { some(b.0.clone()) } else { self.find_attr(&b.1.clone(), name) },
            Value::Desc(d) => match (&**d, name) {
                (Desc::Super(c, me), _) => {
                    let of = match me { Value::Object(o) => o.class.clone(), Value::Class(k) => k.clone(), _ => raise!("TypeError", "super() needs an object") };
                    let next: Vec<Rc<Class>> = std::iter::once(&of).chain(&of.mro).skip_while(|k| !Rc::ptr_eq(k, c)).skip(1).cloned().collect();
                    for k in &next { let x = k.attrs.borrow().get(name).cloned(); if let Some(x) = x { return if name == s::__new__ { some(if let Value::Desc(d) = &x { if let Desc::Static(f) = &**d { f.clone() } else { x } } else { x }) } else { self.bind(me, x).map(Some) }; } }
                    match (name, me) {
                        (s::__setattr__, _) => { let me = me.clone(); some(Value::native("__setattr__", move |_, a| { let [n, v] = a.bind("__setattr__(name, value)")?; set_raw(&me, &n, v) })) }
                        (s::__init__, _) => { let me = me.clone(); some(Value::native("__init__", move |vm, a| vm.init_data(&me, a))) }
                        (s::__new__, _) => some(builtin_new()),
                        (s::__delattr__, _) => { let me = me.clone(); some(Value::native("__delattr__", move |vm, a| { let [n] = a.bind("__delattr__(name)")?; vm.del_raw(&me, Sym::new(n.text("name")?))?; Ok(Value::None) })) }
                        (s::__init_subclass__, _) => some(Value::native("__init_subclass__", |_, _| Ok(Value::None))),
                        (s::__getitem__ | s::__setitem__ | s::__repr__ | s::__str__ | s::__len__ | s::__contains__ | s::__iter__, Value::Object(o)) => {
                            let d = if matches!(o.data, Value::Unbound) { if matches!(name, s::__repr__ | s::__str__) { let t = self.default_repr(o)?; return some(Value::native("__repr__", move |_, _| Ok(Value::str(&t)))); } return Ok(None) } else { o.data.clone() };
                            some(Value::native(&name.str(), move |vm, a| Ok(match (name, &a.pos[..]) {
                                (s::__getitem__, [k]) => vm.index(&d, k)?, (s::__setitem__, [k, v]) => { vm.set_index(&d, k, v.clone())?; Value::None } (s::__len__, []) => Value::from(vm.len(&d)?), (s::__contains__, [x]) => Value::Bool(vm.contains(&d, x)?),
                                (s::__iter__, []) => vm.iter(&d)?, (_, []) => Value::from(vm.repr(&d)?), _ => raise!("TypeError", "{}(): wrong number of arguments", name.str()),
                            })))
                        }
                        (_, Value::Object(o)) if !matches!(o.data, Value::Unbound) => self.find_attr(&o.data.clone(), name),
                        _ => Ok(None),
                    }
                }
                (Desc::Property(g, _), s::setter) => { let g = g.clone(); some(Value::native("setter", move |_, a| { let [f] = a.bind("setter(f)")?; Ok(Value::Desc(Rc::new(Desc::Property(g.clone(), f)))) })) }
                (Desc::Property(g, _), s::fget) => some(g.clone()),
                _ => Ok(None),
            },
            Value::Slice(p) => match name { s::start => some(p[0].clone()), s::stop => some(p[1].clone()), s::step => some(p[2].clone()), s::indices => { let me = v.clone(); some(Value::native("indices", move |vm, a| vm.method_kw(&me, s::indices, a))) } _ => Ok(None) },
            Value::Range(p) if !matches!(name, s::index | s::count) => match name { s::start => some(Value::Int(p.0)), s::stop => some(Value::Int(p.1)), s::step => some(Value::Int(p.2)), _ => Ok(None) },
            Value::Int(_) | Value::Float(_) | Value::Bool(_) if name == s::real => some(if let Value::Bool(b) = v { Value::Int(*b as i64) } else { v.clone() }),
            Value::Float(_) if name == s::imag => some(Value::Float(0.0)),
            Value::Int(_) | Value::Bool(_) if name == s::imag => some(Value::Int(0)),
            Value::Host(h) => match h.getattr(v, self, &name.str()) { Ok(x) => some(x), Err(e) if &*e.0.kind == "AttributeError" => Ok(None), Err(e) => Err(e) },
            _ if name == s::__class__ => some(self.type_of(v)),
            _ if methods::names(&v.type_name()).any(|m| Sym::new(m) == name) => { let me = v.clone(); some(Value::native(&name.str(), move |vm, a| vm.method_kw(&me, name, a))) }
            _ => Ok(None),
        }
    }
    /// what the built-in `__init__` does: fill the list, dict or set under an object, or keep an exception's arguments
    fn init_data(&mut self, me: &Value, a: Args) -> Res<Value> {
        let Value::Object(o) = me else { return Ok(Value::None) };
        match (&o.data, a.pos.first()) {
            (d @ Value::Dict(_), _) => { methods::call(self, d, s::update, &a.pos, &a.kw).unwrap()?; }
            (d @ Value::List(_), Some(x)) => { methods::call(self, d, s::extend, std::slice::from_ref(x), &[]).unwrap()?; }
            (d @ Value::Set(_), Some(x)) => { methods::call(self, d, s::update, std::slice::from_ref(x), &[]).unwrap()?; }
            _ if o.class.is_named("BaseException") => o.attrs.borrow_mut().set(s::args, Value::tuple(a.pos)),
            (Value::Unbound, Some(_)) => raise!("TypeError", "object.__init__() takes no arguments"),
            _ => {}
        }
        Ok(Value::None)
    }
    /// `o.name = v`
    pub fn setattr(&mut self, o: &Value, name: Sym, v: Value) -> Res<()> {
        match o {
            Value::Object(x) => {
                if let Some(d) = x.class.lookup(name) { if let Value::Desc(d) = &d { if let Desc::Property(_, set) = &**d {
                    if set.is_none() { raise!("AttributeError", "property '{}' of '{}' object has no setter", name.str(), x.class.name); }
                    self.call(&set.clone(), vec![o.clone(), v])?;
                    return Ok(());
                } } else if let Some(r) = self.dunder(&d, s::__set__, &[o.clone(), v.clone()]) { return r.map(|_| ()); } }
                if x.class.lookup(s::__setattr__).is_some() { self.dunder(o, s::__setattr__, &[Value::Str(name.str()), v]).unwrap()?; return Ok(()); }
                if name == s::__class__ { raise!("TypeError", "changing __class__ is not supported"); }
                if name == s::__dict__ {
                    let Value::Dict(d) = &v else { raise!("TypeError", "__dict__ must be set to a dictionary, not a '{}'", v.type_name()) };
                    DictObj { d: RefCell::new(d.d.borrow().clone()), owner: Some(Owner::Object(Rc::downgrade(x))) }.sync();
                    return Ok(());
                }
                x.attrs.borrow_mut().set(name, v);
            }
            Value::Class(c) if c.ctor.is_none() => { c.put(name, Some(v)); }
            Value::Module(m) => m.attrs.borrow_mut().set(name, v),
            Value::Func(f) => f.attrs.borrow_mut().set(name, v),
            Value::Host(h) => h.clone().setattr(o, self, &name.str(), v)?,
            _ => raise!("AttributeError", "cannot set attribute '{}' on '{}' object", name.str(), o.type_name()),
        }
        Ok(())
    }
    pub(crate) fn delattr(&mut self, o: &Value, name: Sym) -> Res<()> {
        if let Some(r) = self.dunder(o, s::__delattr__, &[Value::Str(name.str())]) { return r.map(|_| ()); }
        self.del_raw(o, name)
    }
    fn del_raw(&mut self, o: &Value, name: Sym) -> Res<()> {
        let old = match o {
            Value::Object(x) => x.attrs.borrow_mut().remove(name), Value::Class(c) => c.put(name, None), Value::Func(f) => f.attrs.borrow_mut().remove(name),
            // compiled code refers to module slots by number, so the slot stays
            Value::Module(m) => { let mut a = m.attrs.borrow_mut(); let i = a.slot(name); Some(a.put(i, Value::Unbound)).filter(|v| !matches!(v, Value::Unbound)) }
            _ => None,
        };
        if old.is_none() { return Err(self.no_attr(o, name)); }
        Ok(())
    }

    // ---- exceptions ----
    /// the exception object a script sees; keeps the traceback for a later re-raise
    pub(crate) fn exc_value(&mut self, e: Exc) -> Value {
        let e = *e.0;
        let v = e.value.unwrap_or_else(|| {
            let c = match self.excs.get(&e.kind).cloned().map(Value::Class).or_else(|| self.builtins.get(&e.kind)) { Some(Value::Class(c)) => c, _ => match self.builtins.get("RuntimeError") { Some(Value::Class(c)) => c, _ => unreachable!() } };
            let o = self.object(&c, Value::Unbound);
            if let Value::Object(x) = &o { x.attrs.borrow_mut().set(s::args, { let m = &*e.msg; let m = if &*e.kind == "KeyError" { m.strip_prefix('\'').and_then(|m| m.strip_suffix('\'')).unwrap_or(m) } else { m }; Value::tuple(if m.is_empty() { vec![] } else { vec![Value::str(m)] }) }); }
            o
        });
        if let Value::Object(x) = &v { x.attrs.borrow_mut().set(s::__traceback__, Value::host(Trace(e.trace))); }
        v
    }
    /// an exception object or class on its way up
    pub(crate) fn exc_from(&mut self, v: &Value) -> Exc {
        let v = match v { Value::Class(c) if c.is_named("BaseException") => match self.call(v, vec![]) { Ok(v) => v, Err(e) => return e }, _ => v.clone() };
        let Value::Object(o) = &v else { return Exc::new("TypeError", format!("exceptions must derive from BaseException, not {}", v.type_name())) };
        if !o.class.is_named("BaseException") { return Exc::new("TypeError", format!("exceptions must derive from BaseException, not {}", o.class.name)); }
        let trace = o.attrs.borrow().get(s::__traceback__).and_then(|t| t.as_host::<Trace>().map(|t| t.0.clone())).unwrap_or_default();
        let msg = self.str(&v).unwrap_or_else(|_| "?".into());
        let mut e = Exc::new(&o.class.name, msg);
        (e.0.trace, e.0.value) = (trace, Some(v.clone()));
        e
    }
    pub(crate) fn isinstance(&mut self, v: &Value, c: &Value) -> Res<bool> {
        Ok(match c {
            Value::Tuple(t) => { for c in t.iter() { if self.isinstance(v, c)? { return Ok(true); } } false }
            Value::Class(c) => match v {
                _ if &*c.name == "object" && c.ctor.is_some() => true,
                Value::Object(o) => o.class.is(c), Value::Bool(_) => matches!(&*c.name, "bool" | "int") && c.ctor.is_some(),
                _ => c.ctor.is_some() && *c.name == *v.type_name() || c.ctor.is_some() && matches!((v, &*c.name), (Value::Func(_) | Value::Bound(_) | Value::Native(_), "Callable") | (Value::List(_) | Value::Tuple(_), "Sequence") | (Value::Dict(_), "Mapping"))
                    || matches!(v, Value::Host(h) if c.ctor.is_some() && h.is_a(&c.name)),
            },
            _ => raise!("TypeError", "isinstance() needs a class or a tuple of classes, not {}", c.type_name()),
        })
    }

    // ---- generators ----
    pub(crate) fn resume(&mut self, it: &Rc<RefCell<Iter>>, send: Option<Value>, throw: Option<Exc>) -> Res<Option<Value>> {
        let Ok(mut i) = it.try_borrow_mut() else { raise!("ValueError", "generator already executing") };
        let Iter::Gen(f) = &mut *i else { return match throw { Some(e) => Err(e), None => Ok(None) } };
        let last = f.pc.checked_sub(1).map(|p| f.func.code.ins[p]);
        let (mut send, mut throw) = (send, throw);
        if let (Some(I::Deleg { it, .. }), true) = (last, throw.is_some() || send.is_some()) {
            if let Value::Iter(sub) = &f.regs[it as usize] {
                let sub = sub.clone();
                if matches!(sub.try_borrow().as_deref(), Ok(Iter::Gen(_))) {
                    self.deep()?;
                    match self.resume(&sub, send.take(), throw.take()) {
                        Ok(Some(v)) => return Ok(Some(v)),
                        Ok(None) => f.pc += 1, // over the Loop, to the GenRet behind it
                        Err(e) => throw = Some(e),
                    }
                }
            }
        }
        let fresh = send.as_ref().is_some_and(|v| !v.is_none());
        if let (Some(v), Some(I::Yield { d, .. })) = (send, last) { f.regs[d as usize] = v; }
        if f.pc == 0 && fresh { raise!("TypeError", "can't send non-None value to a just-started generator"); }
        if throw.is_some() && f.pc == 0 { *i = Iter::Done; return Err(throw.unwrap()); }
        self.drive(&mut i, throw)
    }

    /// run the generator in `i` to its next value; a plain `next` needs nothing else of `resume`
    #[inline]
    pub(crate) fn drive(&mut self, i: &mut Iter, throw: Option<Exc>) -> Res<Option<Value>> {
        let Iter::Gen(f) = i else { unreachable!("a generator") };
        match self.run_frame(f, throw) { Ok(Flow::Yield) => Ok(Some(take(&mut self.out))), Ok(Flow::Ret) => { *i = Iter::Done; self.gen_ret = take(&mut self.out); Ok(None) } Err(e) => { *i = Iter::Done; if &*e.0.kind == "StopIteration" { raise!("RuntimeError", "generator raised StopIteration: use return") } Err(e) } }
    }

    // ---- the loop ----
    /// runs the frames from number `floor` up until that one returns or yields; it stays for the caller to remove
    fn run(&mut self, floor: usize, mut throw: Option<Exc>) -> Res<Flow> {
        let mark = 0u8;
        let at = &raw const mark as usize;
        if floor == 0 { self.base = at; self.nest = (self.limits.stack / 480).max(8); }
        if self.base.abs_diff(at) > self.limits.stack { return Err(self.too_deep()); }
        loop {
            let r = match throw.take() { Some(e) => Err(e), None => self.exec(floor) };
            let mut e = match r { Ok(x) => return Ok(x), Err(e) => e };
            loop {
                let a = self.acts.last().expect("a running frame");
                let (func, regs, at) = (a.func.clone(), a.regs, a.pc.saturating_sub(1) as usize);
                let code = &func.code;
                if !matches!(code.ins[at], I::Reraise { .. } | I::ExitExc { .. }) || e.0.trace.is_empty() { if e.0.trace.len() < 1000 { e.0.trace.push((code.src.clone(), code.lines[at], code.name.clone())); } }
                let h = if e.0.fatal { None } else { code.table.iter().find(|t| (t.0..t.1).contains(&(at as u32))) };
                if let Some(&(_, _, to, r)) = h {
                    // SAFETY: the compiler counts r in nregs
                    unsafe { *regs.add(r as usize) = self.exc_value(e); }
                    self.acts.last_mut().expect("a running frame").pc = to;
                    break;
                }
                if self.acts.len() - 1 == floor { return Err(e); }
                self.leave();
            }
        }
    }
    fn exec(&mut self, floor: usize) -> Res<Flow> {
        // SAFETY, for every unsafe block here: the frame in self.acts keeps func, and with it code and consts, alive; register numbers are below code.nregs
        // and constant numbers below consts.len() because the compiler counts them, and all nregs registers are live values that neither move nor get
        // touched by the frames above; every code ends in Ret, so ip stays inside it. What rd! gives is used up before its register is written.
        let (mut func, mut ip, mut consts, mut regs, mut nlocal): (&Func, *const I, *const Value, *mut Value, u16);
        macro_rules! load { () => { {
            let a = self.acts.last().expect("a running frame");
            func = unsafe { &*Rc::as_ptr(&a.func) };
            (ip, consts, regs, nlocal) = (unsafe { func.code.ins.as_ptr().add(a.pc as usize) }, func.code.consts.as_ptr(), a.regs, func.code.nlocal);
        } } }
        load!();
        macro_rules! save { () => { self.acts.last_mut().expect("a running frame").pc = unsafe { ip.offset_from(func.code.ins.as_ptr()) } as u32 } }
        macro_rules! jump { ($t:expr) => { ip = unsafe { func.code.ins.as_ptr().add($t as usize) } } }
        macro_rules! reg { ($r:expr) => { { debug_assert!(($r as usize) < func.code.nregs); unsafe { &mut *regs.add($r as usize) } } } }
        macro_rules! window { ($b:expr, $n:expr) => { { debug_assert!($b as usize + $n as usize <= func.code.nregs); unsafe { std::slice::from_raw_parts_mut(regs.add($b as usize), $n as usize) } } } }
        macro_rules! rd { ($r:expr) => { { let r = $r; if r & K_BIT != 0 { unsafe { &*consts.add((r & !K_BIT) as usize) } } else { debug_assert!((r as usize) < func.code.nregs); unsafe { &*regs.add(r as usize) } } } } }
        // reads a RefCell without counting the borrow, which would write to it twice; what it gives is copied before anything else runs
        macro_rules! peek { ($c:expr) => { unsafe { $c.try_borrow_unguarded() }.expect("no borrow outlives an instruction") } }
        macro_rules! fail { ($e:expr) => { { cold(); let e = $e; save!(); return Err(e); } } }
        macro_rules! t { ($e:expr) => { match $e { Ok(v) => v, Err(e) => fail!(e) } } }
        // the check saves the call to drop for numbers
        macro_rules! set { ($d:expr, $v:expr) => { { let v = std::mem::ManuallyDrop::new($v); let p: *mut Value = reg!($d); unsafe { if (*p).heap() { p.drop_in_place(); } shift(&*v, p); } } } }
        macro_rules! num { ($d:expr, $w:expr) => { { let w: Plain = $w; let p: *mut Value = reg!($d); unsafe { if (*p).heap() { p.drop_in_place(); } w.put(p); } } } }
        macro_rules! float { ($d:expr, $x:expr) => { num!($d, Plain::float($x)) } }
        macro_rules! int { ($d:expr, $x:expr) => { num!($d, Plain::int($x)) } }
        // a temporary has one reader: dropping it now frees arrays early
        macro_rules! done { ($($r:expr),*) => { $(if $r >= nlocal && $r & K_BIT == 0 { let p = reg!($r); if p.heap() { *p = Value::Unbound; } })* } }
        macro_rules! slow { ($op:expr, $d:expr, $a:expr, $b:expr) => { { let v = t!(self.binop($op, rd!($a), rd!($b))); done!($a, $b); set!($d, v); } } }
        macro_rules! arith { ($op:expr, $int:ident, $f:tt, $d:expr, $a:expr, $b:expr) => { match (rd!($a), rd!($b)) {
            (Value::Float(x), Value::Float(y)) => { let v = x $f y; float!($d, v) }
            (Value::Int(x), Value::Int(y)) => match x.$int(*y) { Some(v) => int!($d, v), None => slow!($op, $d, $a, $b) },
            (Value::Float(x), Value::Int(y)) => { let v = x $f *y as f64; float!($d, v) }
            (Value::Int(x), Value::Float(y)) => { let v = *x as f64 $f y; float!($d, v) }
            _ => slow!($op, $d, $a, $b),
        } } }
        macro_rules! cmp { ($op:expr, $a:expr, $b:expr) => { match (rd!($a), rd!($b)) {
            (Value::Int(x), Value::Int(y)) if CMP[$op as usize] != 0 => CMP[$op as usize] & ((x < y) as u8 | ((x == y) as u8) << 1 | ((x > y) as u8) << 2) != 0,
            (Value::Float(x), Value::Float(y)) if $op.is_cmp() => float_cmp($op, *x, *y),
            // up to 2^53 an int is its float
            (Value::Float(x), Value::Int(y)) if $op.is_cmp() && y.unsigned_abs() < 1 << 53 => float_cmp($op, *x, *y as f64),
            (Value::Int(x), Value::Float(y)) if $op.is_cmp() && x.unsigned_abs() < 1 << 53 => float_cmp($op, *x as f64, *y),
            (x, Value::None) if matches!($op, Op::Is | Op::IsNot) => { let r = matches!(x, Value::None) == ($op == Op::Is); done!($a); r }
            _ => { let v = t!(self.binop($op, rd!($a), rd!($b))); let r = if let Value::Bool(b) = v { b } else { t!(self.truth(&v)) }; done!($a, $b); r }
        } } }
        'run: loop {
            // register d = a copy of $s, with the operands done in between
            macro_rules! copy { ($d:expr, $s:expr $(, $r:expr)*) => { { let s: &Value = $s; if s.heap() { unsafe { s.keep(); } let w = Raw::of(s); done!($($r),*); let p: *mut Value = reg!($d); unsafe { if (*p).heap() { p.drop_in_place(); } w.put(p); } } else { let w = Plain::of(s); done!($($r),*); num!($d, w); } continue 'run; } } }
            let i = unsafe { *ip };
            ip = unsafe { ip.add(1) };
            // an arm either finishes its instruction or leaves with a call that makes a new frame: function, object to put first, arguments, their number, d, b, kind
            let (g, me, w, n, d, b, kind): (Rc<Func>, *const Value, *mut Value, usize, R, R, u8) = 'call: { match i {
                I::Move { d, a } => copy!(d, rd!(a)),
                I::Take { d, a } => {
                    let (from, to): (*mut Value, *mut Value) = (reg!(a), reg!(d));
                    unsafe { if (*to).heap() { to.drop_in_place(); } shift(from, to); from.write(Value::Unbound); }
                }
                I::Check { r, n } => if let Value::Unbound = reg!(r) { fail!(unbound(func, n, false)) },
                I::LoadG { d, g } => { let v = peek!(func.globals.attrs).at(g as usize); if let Value::Unbound = v { fail!(self.undefined(func, g)) } copy!(d, v) }
                I::LoadB { d, g, b } => { let v = peek!(func.globals.attrs).at(g as usize); copy!(d, if let Value::Unbound = v { peek!(self.builtins.attrs).at(b as usize) } else { v }) }
                I::StoreG { g, a } => { let v = if a >= nlocal && a & K_BIT == 0 { take(reg!(a)) } else { rd!(a).clone() }; let old = func.globals.attrs.borrow_mut().put(g as usize, v); drop(old); }
                I::CellGet { d, r, n } => {
                    let Value::Cell(c) = reg!(r) else { unreachable!("cell register") };
                    let v = peek!(c.v);
                    if let Value::Unbound = v { fail!(unbound(func, n, true)) }
                    copy!(d, v)
                }
                I::CellSet { r, a } => { let v = rd!(a).clone(); done!(a); let Value::Cell(c) = reg!(r) else { unreachable!("cell register") }; let old = c.v.replace(v); drop(old); }
                I::Add { d, a, b } => arith!(Op::Add, checked_add, +, d, a, b),
                I::Sub { d, a, b } => arith!(Op::Sub, checked_sub, -, d, a, b),
                I::Mul { d, a, b } => arith!(Op::Mul, checked_mul, *, d, a, b),
                I::Div { d, a, b } => match (rd!(a), rd!(b)) {
                    (Value::Float(x), Value::Float(y)) if *y != 0.0 => { let v = x / y; float!(d, v) }
                    (Value::Float(x), Value::Int(y)) if *y != 0 => { let v = x / *y as f64; float!(d, v) }
                    _ => slow!(Op::Div, d, a, b),
                },
                I::Bin { op, d, a, b } => match (op, rd!(a), rd!(b)) {
                    (Op::Mod, Value::Int(x), Value::Int(y)) if *y > 0 => { let v = x.rem_euclid(*y); int!(d, v) }
                    (Op::FloorDiv, Value::Int(x), Value::Int(y)) if *y > 0 => { let v = x.div_euclid(*y); int!(d, v) }
                    (Op::And, Value::Int(x), Value::Int(y)) => { let v = x & y; int!(d, v) }
                    _ => slow!(op, d, a, b),
                },
                I::Aug { op, d, a, b } => match (op, rd!(a), rd!(b)) {
                    (Op::Add, Value::Float(x), Value::Float(y)) => { let v = x + y; float!(d, v) }
                    (Op::Sub, Value::Float(x), Value::Float(y)) => { let v = x - y; float!(d, v) }
                    (Op::Mul, Value::Float(x), Value::Float(y)) => { let v = x * y; float!(d, v) }
                    (Op::Add, Value::Int(x), Value::Int(y)) if x.checked_add(*y).is_some() => { let v = x + y; int!(d, v) }
                    (_, x, y) => { let v = t!(self.inplace(op, x, y)); done!(b); if a != d { done!(a); } set!(d, v) }
                },
                I::Jmp { t } => jump!(t),
                I::Loop { t } => { self.fuel -= 1; if self.fuel == 0 { t!(self.refuel(0)); } jump!(t) }
                I::JT { a, t } => { let x = match rd!(a) { Value::Bool(b) => *b, v => t!(self.truth(v)) }; if x { jump!(t) } }
                I::JF { a, t } => { let x = match rd!(a) { Value::Bool(b) => *b, v => t!(self.truth(v)) }; if !x { jump!(t) } }
                I::JCmpT { op, a, b, t } => if cmp!(op, a, b) { jump!(t) },
                I::JCmpF { op, a, b, t } => if !cmp!(op, a, b) { jump!(t) },
                I::Iter { d, a } => { let v = t!(self.iter(rd!(a))); done!(a); set!(d, v) }
                I::For { d, it, t } => {
                    let Value::Iter(i) = reg!(it) else { unreachable!("iterator register") };
                    if let Ok(mut g) = i.try_borrow_mut() {
                        match &mut *g {
                            Iter::Range(n, left, step) => if *left > 0 { let v = *n; *left -= 1; if *left > 0 { *n += *step; } int!(d, v); continue 'run; },
                            Iter::List(l, k) => if let Some(v) = peek!(l.v).get(*k) { *k += 1; copy!(d, v) },
                            Iter::Tuple(l, k) => if let Some(v) = l.get(*k) { *k += 1; copy!(d, v) },
                            _ => {}
                        }
                    }
                    let i = i.clone();
                    match t!(self.next(&i)) { Some(v) => set!(d, v), None => { *reg!(it) = Value::Unbound; jump!(t) } }
                }
                I::ForN { n, d, it, t } => {
                    let Value::Iter(i) = reg!(it) else { unreachable!("iterator register") };
                    let i = i.clone();
                    if !t!(self.next_n(&i, window!(d, n))) { *reg!(it) = Value::Unbound; jump!(t) }
                }
                I::Unpack { a, d, n } => {
                    if let Value::Tuple(x) = rd!(a) { if x.len() == n as usize { let x = x.clone(); done!(a); for (to, v) in window!(d, n).iter_mut().zip(x.iter()) { *to = v.clone(); } continue 'run; } }
                    let v = rd!(a).clone();
                    done!(a);
                    t!(self.unpack(&v, window!(d, n)))
                }
                I::Attr { d, o, n } => {
                    let name = &func.code.names[n as usize];
                    let v = match rd!(o) {
                        Value::Object(x) => {
                            if let Some(v) = peek!(x.attrs).get_hint(name.n, &name.slot) { copy!(d, v, o) }
                            match x.class.find(name) {
                                Some(Value::Desc(p)) => match &*p {
                                    // the frame's end clears o, or d again when o is a variable
                                    Desc::Property(Value::Func(g), _) if fits(g, 1) => break 'call (g.clone(), rd!(o), regs, 0, d, if o >= nlocal && o & K_BIT == 0 { o } else { d }, 0),
                                    _ => t!(self.getattr(rd!(o), name.n)),
                                },
                                Some(v) if !matches!(v, Value::Func(_) | Value::Object(_)) => v,
                                _ => t!(self.getattr(rd!(o), name.n)),
                            }
                        }
                        Value::Module(m) => { if let Some(v) = peek!(m.attrs).get_hint(name.n, &name.slot) { copy!(d, v, o) } t!(self.getattr(rd!(o), name.n)) }
                        x => t!(self.getattr(x, name.n)),
                    };
                    done!(o);
                    set!(d, v)
                }
                I::SetAttr { o, n, a } => {
                    let name = &func.code.names[n as usize];
                    match rd!(o) {
                        Value::Object(x) if x.class.settable(name) => {
                            let mut to = x.attrs.borrow_mut();
                            let had = to.len();
                            let p: *mut Value = to.slot_hint(name.n, &name.slot);
                            let v = std::mem::ManuallyDrop::new(rd!(a).clone());
                            if to.len() > had && to.len() as u32 > x.class.size.get() { x.class.size.set(to.len().min(64) as u32); }
                            // the old value goes last: dropping it may reach this object again
                            unsafe { if (*p).heap() { let old = p.read(); shift(&*v, p); drop(to); drop(old); } else { shift(&*v, p); } }
                        }
                        x => t!(self.setattr(x, name.n, rd!(a).clone())),
                    }
                    done!(o, a);
                }
                I::Index { d, o, i } => {
                    match (rd!(o), rd!(i)) {
                        (Value::List(l), Value::Int(k)) => { let l = peek!(l.v); if let Some(v) = l.get(if *k < 0 { (*k + l.len() as i64) as usize } else { *k as usize }) { copy!(d, v, o, i) } }
                        (Value::Tuple(l), Value::Int(k)) => if let Some(v) = l.get(if *k < 0 { (*k + l.len() as i64) as usize } else { *k as usize }) { copy!(d, v, o, i) },
                        _ => {}
                    }
                    let v = t!(self.index(rd!(o), rd!(i)));
                    done!(o, i);
                    set!(d, v)
                }
                I::SetIndex { o, i, a } => {
                    if let (Value::List(l), Value::Int(k)) = (rd!(o), rd!(i)) {
                        let mut l = l.v.borrow_mut();
                        if let Some(x) = l.get_mut(*k as usize) {
                            let (s, p) = (rd!(a), x as *mut Value);
                            if s.heap() || x.heap() { let old = std::mem::replace(x, s.clone()); drop(l); drop(old); } else { unsafe { Plain::of(s).put(p); } drop(l); }
                            done!(o, i, a);
                            continue 'run;
                        }
                    }
                    t!(self.set_index(rd!(o), rd!(i), rd!(a).clone()));
                    done!(o, i, a);
                }
                I::MkTuple { d, b, n } => {
                    let w = window!(b, n);
                    let mut v: Rc<[MaybeUninit<Value>]> = Rc::new_uninit_slice(w.len());
                    // every element is written before the tuple is one
                    let v = unsafe { for (to, x) in Rc::get_mut(&mut v).expect("a new Rc").iter_mut().zip(w) { shift(x, to.as_mut_ptr()); (x as *mut Value).write(Value::Unbound); } v.assume_init() };
                    set!(d, Value::Tuple(Tup::new(v)))
                }
                I::MkList { d, b, n } => {
                    let (w, mut v) = (window!(b, n), Vec::<Value>::with_capacity(n as usize));
                    unsafe { for (i, x) in w.iter_mut().enumerate() { shift(x, v.as_mut_ptr().add(i)); (x as *mut Value).write(Value::Unbound); } v.set_len(n as usize); }
                    set!(d, Value::list(v))
                }
                I::Push { l, a } => { let v = rd!(a).clone(); done!(a); let Value::List(l) = reg!(l) else { unreachable!("list register") }; l.v.borrow_mut().push(v); }
                I::Call { d, b, n } => {
                    let w = window!(b, n + 1);
                    let (h, w) = w.split_first_mut().expect("the callee");
                    let (p, n) = (w.as_mut_ptr(), w.len());
                    match h {
                        Value::Func(g) if fits(g, n) => { let Value::Func(g) = take(h) else { unreachable!("matched") }; break 'call (g, std::ptr::null(), p, n, d, b, 0) }
                        Value::Class(c) => if let Some(g) = c.init() { if fits(&g, n + 1) { let o = self.object(c, Value::Unbound); *h = o; break 'call (g, h, p, n, d, b, NEW) } }
                        Value::Bound(m) => if let Value::Func(g) = &m.1 { if fits(g, n + 1) { break 'call (g.clone(), &m.0, p, n, d, b, 0) } },
                        _ => {}
                    }
                    let v = t!(self.call_pos(h, w));
                    for r in window!(b, n as u16 + 1) { if r.heap() { *r = Value::Unbound; } }
                    set!(d, v)
                }
                I::CallM { n, d, b, name } => {
                    let name = &func.code.names[name as usize];
                    let w = window!(b, n as u16 + 1);
                    if let ([Value::List(l), x], true) = (&mut *w, name.n == s::append) { let mut v = l.v.borrow_mut(); if v.capacity() == 0 { v.reserve_exact(2); } v.push(take(x)); drop(v); w[0] = Value::Unbound; set!(d, Value::None); continue 'run; }
                    if let Value::Object(o) = &w[0] {
                        if peek!(o.attrs).get(name.n).is_none() { if let Some(Value::Func(g)) = o.class.find(name) { if fits(&g, w.len()) { break 'call (g, std::ptr::null(), w.as_mut_ptr(), w.len(), d, b, 0) } } }
                    }
                    let v = t!(self.call_method(name.n, &name.slot, w));
                    for r in window!(b, n as u16 + 1) { if r.heap() { *r = Value::Unbound; } }
                    set!(d, v)
                }
                I::GenRet { d } => set!(d, take(&mut self.gen_ret)),
                I::Ret { a } => {
                    let v = if a & K_BIT == 0 { take(reg!(a)) } else { rd!(a).clone() };
                    if self.acts.len() - 1 == floor { self.out = v; save!(); return Ok(Flow::Ret); }
                    let (d, b, kind) = self.leave();
                    load!();
                    if kind & NEW == 0 { let p = reg!(b); if p.heap() { *p = Value::Unbound; } set!(d, v) } else { if !v.is_none() { fail!(init_result(&v)) } let o = take(reg!(b)); set!(d, o) }
                }
                I::Deleg { d, .. } => { save!(); self.out = take(reg!(d)); return Ok(Flow::Yield); }
                I::Yield { d, a } => { let v = rd!(a).clone(); done!(a); set!(d, Value::None); self.out = v; save!(); return Ok(Flow::Yield); }
                // it may have entered a function
                i => { save!(); self.rare(i, func, window!(0, func.code.nregs))?; load!(); }
            } continue 'run; };
            save!();
            unsafe { self.enter(g, me, w, n, d, b, kind)?; }
            load!();
        }
    }
    /// instructions that are rare or cost much more than a call: kept out of `exec` so that its stack frame, and with it the cost of a script call, stays small
    #[inline(never)]
    fn rare(&mut self, i: I, func: &Func, regs: &mut [Value]) -> Res<()> {
        let code = &*func.code;
        let (consts, nlocal) = (&code.consts[..], code.nlocal);
        macro_rules! rd { ($r:expr) => { if $r & K_BIT != 0 { &consts[($r & !K_BIT) as usize] } else { &regs[$r as usize] } } }
        macro_rules! t { ($e:expr) => { $e? } }
        macro_rules! set { ($d:expr, $v:expr) => { { let v = $v; regs[$d as usize] = v; } } }
        macro_rules! done { ($($r:expr),*) => { $(if $r >= nlocal && $r & K_BIT == 0 { regs[$r as usize] = Value::Unbound; })* } }
        macro_rules! err { ($k:expr, $($x:tt)*) => { return Err(Exc::new($k, format!($($x)*))) } }
        match i {
            I::DelL { r, n } => if let Value::Unbound = std::mem::replace(&mut regs[r as usize], Value::Unbound) { return Err(unbound(func, n, false)) },
            I::Un { op, d, a } => { let v = match (op, rd!(a)) { (UnOp::Neg, Value::Float(x)) => Value::Float(-x), (_, x) => t!(self.unop(op, x)) }; done!(a); set!(d, v) }
            I::UnpackEx { before, a, d, after } => {
            let mut v = t!(self.collect(rd!(a)));
            let (b, e) = (before as usize, after as usize);
            if v.len() < b + e { err!("ValueError", "not enough values to unpack (expected at least {}, got {})", b + e, v.len()) }
            let tail = v.split_off(v.len() - e);
            let mid = v.split_off(b);
            for (i, x) in v.into_iter().chain([Value::list(mid)]).chain(tail).enumerate() { regs[d as usize + i] = x; }
        }
            I::DelG { g } => { let old = func.globals.attrs.borrow_mut().put(g as usize, Value::Unbound); if let Value::Unbound = old { return Err(self.undefined(func, g)); } }
            I::NewCell { r } => { let v = take(&mut regs[r as usize]); let v = if let Value::Cell(_) = v { Value::Unbound } else { v }; let c = self.cell(v); set!(r, c) }
            I::MkDict { d } => set!(d, Value::dict(Dict::default())),
            I::SetAdd { l, a } => { let v = rd!(a).clone(); let Value::Set(x) = &regs[l as usize] else { unreachable!("set register") }; t!(self.dict_set(&x.d, v, Value::None)); }
            I::DictPut { o, k, v } => { let (kv, vv) = (rd!(k).clone(), rd!(v).clone()); done!(k, v); let Value::Dict(x) = &regs[o as usize] else { unreachable!("dict register") }; t!(self.dict_set(&x.d, kv, vv)); }
            I::Raise { a, cause } => {
                let e = self.exc_from(rd!(a));
                if a != cause { if let Some(Value::Object(o)) = &e.0.value { let c = rd!(cause).clone(); o.attrs.borrow_mut().set(s::__cause__, c); } }
                return Err(e);
            }
            I::Reraise { a } => return Err(self.exc_from(&regs[a as usize])),
            I::NoRaise => err!("RuntimeError", "No active exception to reraise: write 'raise' directly in the except block"),
            I::ExcMatch { d, e, t } => { let v = t!(self.isinstance(&regs[e as usize], rd!(t))); set!(d, Value::Bool(v)) }
            I::ExitExc { a, e } => {
                let (v, x) = (rd!(a).clone(), regs[e as usize].clone());
                let ty = self.type_of(&x);
                let tb = t!(self.find_attr(&x, s::__traceback__)).unwrap_or_default();
                let r = t!(self.method(&v, "__exit__", vec![ty, x.clone(), tb]));
                if !t!(self.truth(&r)) { return Err(self.exc_from(&x)); }
            }
            I::AssertFail { a } => { let v = rd!(a); let m = if v.is_none() { String::new() } else { t!(self.str(v)) }; return Err(Exc::new("AssertionError", m)); }
            I::DelAttr { o, n } => t!(self.delattr(rd!(o), code.names[n as usize].n)),
            I::DelIndex { o, i } => t!(self.del_index(rd!(o), rd!(i))),
            I::MkSet { d } => set!(d, Value::set(Dict::default(), false)),
            I::MkSlice { d, b } => { let v = Value::Slice(Rc::new([0, 1, 2].map(|i| take(&mut regs[b as usize + i])))); set!(d, v) }
            I::Extend { l, a } => { let v = t!(self.collect(rd!(a))); let Value::List(l) = &regs[l as usize] else { unreachable!("list register") }; t!(self.room(l.v.borrow().len() + v.len(), 16)); l.v.borrow_mut().extend(v); }
            I::SetExtend { l, a } => { let v = t!(self.collect(rd!(a))); let Value::Set(x) = &regs[l as usize] else { unreachable!("set register") }; for v in v { t!(self.dict_set(&x.d, v, Value::None)); } }
            I::DictExtend { call, o, a } => {
            let v = t!(self.pairs(rd!(a)));
            let Value::Dict(x) = &regs[o as usize] else { unreachable!("dict register") };
            for (k, v) in v {
                if call { let Some(n) = k.as_str() else { err!("TypeError", "keywords must be strings") }; if x.d.borrow().get_str(n).is_some() { err!("TypeError", "got multiple values for keyword argument '{n}'") } }
                t!(self.dict_set(&x.d, k, v));
            }
        }
            I::ToTuple { d, a } => { let v = t!(self.collect(rd!(a))); set!(d, Value::tuple(v)) }
            I::CallKw { n, d, b, kw } => {
            let a = kwargs(&code.kws[kw as usize], &mut regs[b as usize + 1..b as usize + 1 + n as usize]);
            let h = take(&mut regs[b as usize]);
            if let Some(v) = t!(self.invoke(&h, a, d, b)) { set!(d, v) }
        }
            I::CallMKw { n, b, name, kw } => {
            let a = kwargs(&code.kws[kw as usize], &mut regs[b as usize + 1..b as usize + 1 + n as usize]);
            let name = &code.names[name as usize];
            let me = take(&mut regs[b as usize]);
            let quick = match &me { Value::Module(m) => m.attrs.borrow().get_hint(name.n, &name.slot).cloned(), Value::Object(o) if matches!(o.data, Value::Unbound) => Some(t!(self.getattr(&me, name.n))), _ => None };
            let v = match quick { Some(g) => t!(self.invoke(&g, a, b, b)), None => Some(t!(self.method_kw(&me, name.n, a))) };
            if let Some(v) = v { set!(b, v) }
        }
            I::CallEx { d, b } => {
            let [h, l, o] = [0, 1, 2].map(|i| take(&mut regs[b as usize + i]));
            let kw = if let Value::Dict(o) = &o { o.d.borrow().iter().map(|(k, v)| (k.as_str().unwrap_or("").into(), v.clone())).collect() } else { vec![] };
            let a = Args { pos: if let Value::List(l) = &l { l.v.take() } else { vec![] }, kw };
            if let Some(v) = t!(self.invoke(&h, a, d, b)) { set!(d, v) }
        }
            I::MkFn { d, c, b } => {
            let c = code.codes[c as usize].clone();
            let mut defaults = vec![Value::Unbound; c.npos + c.nkw];
            for (i, p) in c.defs.iter().enumerate() { defaults[*p as usize] = take(&mut regs[b as usize + i]); }
            let closure = c.captures.iter().map(|(p, _)| if let Value::Cell(x) = &regs[*p as usize] { x.clone() } else { unreachable!("cell register") }).collect();
            set!(d, Value::Func(Rc::new(Func { code: c, globals: func.globals.clone(), defaults, closure, attrs: Default::default() })))
        }
            I::Globals { d } => { let v = t!(self.find_attr(&Value::Module(func.globals.clone()), s::__dict__)).unwrap_or_default(); set!(d, v) }
            I::MkClass { d, c, b } => {
            let c = &code.codes[c as usize];
            let bases = regs[b as usize..b as usize + c.nbases as usize].iter_mut().map(take).collect();
            let v = t!(self.make_class(c, bases, regs, &func.globals));
            set!(d, v)
        }
            I::Import { top, d, n } => {
            let n = code.names[n as usize].n;
            let mut m = t!(self.import(n));
            if top { if let Some((r, _)) = n.str().split_once('.') { m = t!(self.import(Sym::new(r))); } }
            set!(d, Value::Module(m))
        }
            I::ImportFrom { d, m, n } => {
            let (Value::Module(m), n) = (&regs[m as usize], code.names[n as usize].n) else { unreachable!("module register") };
            let m = m.clone();
            let mut v = m.attrs.borrow().get(n).cloned();
            if v.is_none() { v = self.import(Sym::new(&format!("{}.{}", m.name, n.str()))).ok().map(Value::Module); }
            let Some(v) = v else { err!("ImportError", "cannot import name '{}' from '{}'{}", n.str(), m.name, suggest(&n.str(), m.names().iter().map(|n| &**n), true)) };
            set!(d, v)
        }
            I::ImportStar { m: slot } => {
            let Value::Module(m) = &regs[slot as usize] else { unreachable!("module register") };
            let all = m.attrs.borrow().get(s::__all__).cloned();
            let names: Vec<Sym> = match all { Some(l) => t!(self.collect(&l)).iter().filter_map(|n| n.as_str()).map(Sym::new).collect(), None => m.names().iter().filter(|n| !n.starts_with('_')).map(|n| Sym::new(n)).collect() };
            let Value::Module(m) = &regs[slot as usize] else { unreachable!("module register") };
            for n in names { let v = m.attrs.borrow().get(n).cloned(); if let Some(v) = v { func.globals.attrs.borrow_mut().set(n, v); } }
        }
            I::Fmt { conv, d, a, spec } => {
            let v = rd!(a);
            let Value::Str(sp) = rd!(spec) else { unreachable!("format spec") };
            // Join writes these itself
            if conv == 0 && sp.is_empty() && matches!(v, Value::Str(_) | Value::Int(_)) { let v = v.clone(); done!(a); set!(d, v); return Ok(()); }
            let x = match conv { 0 => t!(self.format(v, sp)), b's' => { let x = Value::from(t!(self.str(v))); t!(self.format(&x, sp)) } b'a' => { let x = Value::from(fmt::ascii(&t!(self.repr(v)))); t!(self.format(&x, sp)) } _ => { let x = Value::from(t!(self.repr(v))); t!(self.format(&x, sp)) } };
            done!(a);
            set!(d, Value::from(x))
        }
            I::Join { d, b, n } => {
            let w = &mut regs[b as usize..(b + n) as usize];
            let v = if let [Value::Str(_)] = w { take(&mut w[0]) } else {
                t!(self.room(w.iter().map(|v| v.as_str().map_or(20, str::len)).sum(), 1));
                let mut x = take(&mut self.text);
                for v in w { match &*v { Value::Int(i) => fmt::digits(&mut x, *i < 0, i.unsigned_abs(), 0), v => x.push_str(v.as_str().unwrap_or("")) } *v = Value::Unbound; }
                let v = Value::str(&x);
                if x.capacity() <= 4096 { x.clear(); self.text = x; }
                v
            };
            set!(d, v)
        }
            I::Enter { d, a } => {
            let v = rd!(a).clone();
            let f1 = t!(self.find_attr(&v, s::__enter__));
            let Some(g) = f1 else { err!("TypeError", "'{}' object cannot be used in a with statement: it has no __enter__", v.type_name()) };
            let v = t!(self.call(&g, vec![]));
            set!(d, v)
        }
            I::Exit { a } => { let v = rd!(a).clone(); t!(self.method(&v, "__exit__", vec![Value::None; 3])); set!(a, Value::Unbound) }
            _ => unreachable!("handled in exec"),
        }
        Ok(())
    }
    #[cold]
    fn undefined(&self, func: &Func, g: u16) -> Exc {
        let (code, globals) = (&func.code, &func.globals);
        let n = globals.attrs.borrow().name(g as usize);
        let known: Vec<Rc<str>> = code.params.iter().chain(code.class_names.iter().map(|c| &c.0)).map(|p| p.str()).chain(globals.names()).chain(self.builtins.names()).collect();
        Exc::new("NameError", format!("name '{}' is not defined{}", n.str(), suggest(&n.str(), known.iter().map(|k| &**k), false)))
    }
}
const FUEL: u32 = 4096;
/// one value may not be larger than this; stops `[0] * 10**12` before it asks for the memory
pub(crate) const MAX_BYTES: usize = 1 << 28;
/// whether `n` positional arguments need no more than `enter`
#[inline(always)]
fn fits(g: &Func, n: usize) -> bool { g.code.simple && n <= g.code.npos }
/// what an ordering of two ints answers, bit 0 for less, 1 for equal, 2 for greater, by `Op`; 0 for what is no comparison of ints
const CMP: [u8; 23] = { let mut t = [0; 23]; t[Op::Eq as usize] = 2; t[Op::Is as usize] = 2; t[Op::Ne as usize] = 5; t[Op::IsNot as usize] = 5; t[Op::Lt as usize] = 1; t[Op::Le as usize] = 3; t[Op::Gt as usize] = 4; t[Op::Ge as usize] = 6; t };
#[inline(always)]
fn float_cmp(op: Op, x: f64, y: f64) -> bool { match op { Op::Lt => x < y, Op::Le => x <= y, Op::Gt => x > y, Op::Ge => x >= y, Op::Eq => x == y, _ => x != y } }
/// marks the way to an error, which the compiler then moves out of the loop
#[cold]
fn cold() {}
#[cold]
fn unbound(f: &Func, n: u16, cell: bool) -> Exc {
    let n = f.code.names[n as usize].n.str();
    if cell { Exc::new("NameError", format!("variable '{n}' has no value yet in the enclosing scope")) } else { Exc::new("UnboundLocalError", format!("local variable '{n}' is used before it has a value")) }
}
#[cold]
fn init_result(r: &Value) -> Exc { Exc::new("TypeError", format!("__init__() should return None, not '{}'", r.type_name())) }
impl Frame {
    fn new(code: Rc<Code>, globals: Rc<Module>) -> Frame { Frame { regs: vec![Value::Unbound; code.nregs], func: Rc::new(Func { code, globals, defaults: vec![], closure: vec![], attrs: Default::default() }), pc: 0 } }
}
/// object.__setattr__: past a class's own `__setattr__`
fn set_raw(o: &Value, n: &Value, v: Value) -> Res<Value> { let Value::Object(x) = o else { raise!("TypeError", "can't set attributes of '{}'", o.type_name()) }; x.attrs.borrow_mut().set(Sym::new(n.text("attribute name")?), v); Ok(Value::None) }
fn kwargs(names: &[Sym], w: &mut [Value]) -> Args {
    // keywords may stand between positional arguments only in source order, and the parser refuses that
    let np = w.len() - names.len();
    let mut v = w.iter_mut().map(take);
    Args { pos: v.by_ref().take(np).collect(), kw: names.iter().map(|n| n.str()).zip(v).collect() }
}
pub(crate) fn signature(f: &Func) -> String {
    let c = &f.code;
    let mut p = vec![];
    for i in 0..c.npos + c.nkw {
        if i == c.npos && !c.args { p.push("*".into()); }
        if i == c.npos && c.args { p.push(format!("*{}", c.params[c.npos + c.nkw].str())); }
        let d = match &f.defaults[i] { Value::Unbound => String::new(), Value::None => "=None".into(), Value::Bool(b) => if *b { "=True".into() } else { "=False".into() }, Value::Int(i) => format!("={i}"), Value::Float(x) => format!("={x:?}"), Value::Str(s) if s.len() < 30 => format!("='{s}'"), _ => "=...".into() };
        p.push(format!("{}{d}", c.params[i].str()));
    }
    if c.nkw == 0 && c.args { p.push(format!("*{}", c.params[c.npos].str())); }
    if c.kwargs { p.push(format!("**{}", c.params.last().unwrap().str())); }
    format!("{}({})", c.name, p.join(", "))
}
/// object.__new__, or the constructor of the built-in type a class extends
fn builtin_new() -> Value {
    Value::native("__new__", |vm, a| {
        let Some(Value::Class(c)) = a.pos.first() else { raise!("TypeError", "__new__ needs a class") };
        let data = match c.mro.iter().find_map(|b| b.ctor.clone().filter(|_| &*b.name != "object")) { Some(f) => vm.call(&Value::Native(f), Args { pos: a.pos[1..].to_vec(), kw: vec![] })?, None => Value::Unbound };
        Ok(vm.object(c, data))
    })
}
