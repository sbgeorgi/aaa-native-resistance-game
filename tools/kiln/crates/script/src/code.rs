//! Syntax tree to register code. Every local has a fixed register, temporaries stack above them, and an operand with the
//! top bit set is a constant. Eight bytes per instruction.
use crate::{parse::*, value::{s, Module, Name, Op, Res, Source, Sym, UnOp, Value}};
use std::{collections::{HashMap, HashSet}, rc::Rc};

pub(crate) type R = u16;
pub(crate) const K_BIT: u16 = 0x8000;
#[derive(Clone, Copy)]
pub(crate) enum I {
    Move { d: R, a: R }, Take { d: R, a: R }, Check { r: R, n: u16 }, LoadG { d: R, g: u16 }, LoadB { d: R, g: u16, b: u16 }, StoreG { g: u16, a: R }, DelG { g: u16 }, DelL { r: R, n: u16 },
    NewCell { r: R }, CellGet { d: R, r: R, n: u16 }, CellSet { r: R, a: R },
    Add { d: R, a: R, b: R }, Sub { d: R, a: R, b: R }, Mul { d: R, a: R, b: R }, Div { d: R, a: R, b: R }, Bin { op: Op, d: R, a: R, b: R }, Aug { op: Op, d: R, a: R, b: R }, Un { op: UnOp, d: R, a: R },
    Jmp { t: u32 }, Loop { t: u32 }, JT { a: R, t: u32 }, JF { a: R, t: u32 }, JCmpT { op: Op, a: R, b: R, t: u16 }, JCmpF { op: Op, a: R, b: R, t: u16 },
    Iter { d: R, a: R }, For { d: R, it: R, t: u16 }, ForN { n: u8, d: R, it: R, t: u16 }, Unpack { a: R, d: R, n: u16 }, UnpackEx { before: u8, a: R, d: R, after: u16 },
    Attr { d: R, o: R, n: u16 }, SetAttr { o: R, n: u16, a: R }, DelAttr { o: R, n: u16 }, Index { d: R, o: R, i: R }, SetIndex { o: R, i: R, a: R }, DelIndex { o: R, i: R },
    MkTuple { d: R, b: R, n: u16 }, MkList { d: R, b: R, n: u16 }, MkSet { d: R }, MkDict { d: R }, MkSlice { d: R, b: R }, Push { l: R, a: R }, SetAdd { l: R, a: R }, DictPut { o: R, k: R, v: R }, Extend { l: R, a: R }, SetExtend { l: R, a: R },
    DictExtend { call: bool, o: R, a: R }, ToTuple { d: R, a: R },
    Call { d: R, b: R, n: u16 }, CallM { n: u8, d: R, b: R, name: u16 }, CallKw { n: u8, d: R, b: R, kw: u16 }, CallMKw { n: u8, b: R, name: u16, kw: u16 }, CallEx { d: R, b: R },
    MkFn { d: R, c: u16, b: R }, MkClass { d: R, c: u16, b: R }, Ret { a: R }, GenRet { d: R }, Globals { d: R }, Yield { d: R, a: R }, /// `yield from`: hands out `d`; `resume` passes what comes in on to the iterator `it`
    Deleg { d: R, it: R }, Raise { a: R, cause: R }, Reraise { a: R }, NoRaise, ExcMatch { d: R, e: R, t: R },
    Import { top: bool, d: R, n: u16 }, ImportFrom { d: R, m: R, n: u16 }, ImportStar { m: R }, Fmt { conv: u8, d: R, a: R, spec: R }, Join { d: R, b: R, n: u16 }, Enter { d: R, a: R }, Exit { a: R }, ExitExc { a: R, e: R }, AssertFail { a: R },
}
pub struct Code {
    pub(crate) name: Rc<str>, pub(crate) src: Rc<Source>, pub(crate) ins: Vec<I>, pub(crate) lines: Vec<u32>, pub(crate) consts: Vec<Value>, pub(crate) nregs: usize,
    /// registers below this are named variables; temporaries are cleared once read, so big arrays die early
    pub(crate) nlocal: u16,
    pub(crate) params: Vec<Sym>, pub(crate) npos: usize, pub(crate) ponly: usize, pub(crate) nkw: usize, pub(crate) args: bool, pub(crate) kwargs: bool, pub(crate) is_gen: bool, /// positional parameters only and not a generator: a call needs no binding
    pub(crate) simple: bool, pub(crate) doc: Option<Value>,
    /// parameters that have a default, in the order MkFn finds the values
    pub(crate) defs: Vec<u16>,
    /// parent registers holding the captured cells, and where they go here
    pub(crate) captures: Vec<(R, R)>,
    /// from, to, handler, register for the exception; innermost first
    pub(crate) table: Vec<(u32, u32, u32, R)>,
    pub(crate) names: Vec<Name>, pub(crate) kws: Vec<Rc<[Sym]>>, pub(crate) codes: Vec<Rc<Code>>,
    pub(crate) class_names: Vec<(Sym, R)>, pub(crate) anns: Vec<Sym>, pub(crate) class_cell: Option<R>, pub(crate) nbases: u16,
}

// ---- which names belong to which scope ----
#[derive(Default)]
struct Names { bound: Vec<Sym>, uses: HashSet<Sym>, inner: HashSet<Sym>, global: HashSet<Sym>, nonlocal: HashSet<Sym>, dels: HashSet<Sym>, walrus: bool, /** most comprehension variables alive at once */ comps: usize }
type Memo = HashMap<*const Def, Rc<HashSet<Sym>>>;
struct Walk<'a> { n: Names, memo: &'a mut Memo }
impl Walk<'_> {
    fn bind(&mut self, s: Sym) { if !self.n.bound.contains(&s) { self.n.bound.push(s); } }
    fn target(&mut self, e: &E) {
        match &e.k { K::Name(n) => self.bind(*n), K::Tuple(v) | K::List(v) => v.iter().for_each(|x| self.target(x)), K::Star(x) => self.target(x), _ => self.e(e) }
    }
    fn es(&mut self, v: &[E]) { v.iter().for_each(|x| self.e(x)) }
    fn args(&mut self, v: &[Arg]) { for a in v { match a { Arg::Pos(e) | Arg::Star(e) | Arg::Kw(_, e) | Arg::StarStar(e) => self.e(e) } } }
    fn def(&mut self, d: &Rc<Def>) {
        for p in &d.params { if let Some(e) = &p.1 { self.e(e); } }
        let f = free(d, self.memo);
        self.n.inner.extend(f.iter());
    }
    fn e(&mut self, e: &E) {
        match &e.k {
            K::Const(_) => {}
            K::Name(n) => { self.n.uses.insert(*n); if *n == Sym::new("super") { self.n.uses.insert(s::__class__); } }
            K::Bin(_, a, b) | K::Index(a, b) => { self.e(a); self.e(b); }
            K::Un(_, a) | K::Attr(a, _) | K::Star(a) | K::YieldFrom(a) => self.e(a),
            K::Logic(_, v) | K::Tuple(v) | K::List(v) | K::Set(v) => self.es(v),
            K::Cmp(a, v) => { self.e(a); v.iter().for_each(|x| self.e(&x.1)); }
            K::Cond(a, b, c) => { self.e(a); self.e(b); self.e(c); }
            K::Call(f, a) => { self.e(f); self.args(a); }
            K::Slice(a, b, c) => [a, b, c].into_iter().flatten().for_each(|x| self.e(x)),
            K::Dict(v) => for (k, v) in v { if let Some(k) = k { self.e(k); } self.e(v); },
            K::Comp(_, a, b, f) => {
                self.e(&f[0].iter);
                let mut w = Walk { n: Names::default(), memo: self.memo };
                w.comp(a, b.as_deref(), f);
                let n = w.n;
                let mine: HashSet<Sym> = targets(f).into_iter().collect();
                self.n.comps = self.n.comps.max(mine.len() + n.comps);
                self.n.uses.extend(n.uses.difference(&mine));
                self.n.inner.extend(n.inner.difference(&mine));
                self.n.walrus |= n.walrus;
                n.bound.into_iter().filter(|b| !mine.contains(b)).for_each(|b| self.bind(b));
            }
            K::Gen(d, first) => { self.e(first); self.def(d); }
            K::Lambda(d) => self.def(d),
            K::FStr(p) => self.pieces(p),
            K::Walrus(n, a) => { self.n.walrus = true; self.bind(*n); self.e(a); }
            K::Yield(a) => if let Some(a) = a { self.e(a) },
        }
    }
    /// everything of a comprehension but its first iterable, which belongs to the scope outside
    fn comp(&mut self, a: &E, b: Option<&E>, f: &[CompFor]) {
        self.e(a);
        if let Some(b) = b { self.e(b); }
        for (i, c) in f.iter().enumerate() { if i > 0 { self.e(&c.iter); } self.es(&c.conds); if !matches!(c.target.k, K::Name(_)) { self.target(&c.target); } }
    }
    fn pieces(&mut self, p: &[Piece]) { for x in p { if let Piece::Val(e, _, s) = x { self.e(e); self.pieces(s); } } }
    fn body(&mut self, b: &[S]) {
        for s in b {
            match &s.k {
                Sk::Expr(e) => self.e(e),
                Sk::Assign(t, v) => { self.e(v); t.iter().for_each(|t| self.target(t)); }
                Sk::Aug(_, t, v) => { self.e(t); self.target(t); self.e(v); }
                Sk::Ann(t, v) => if let Some(v) = v { self.e(v); self.target(t); },
                Sk::Return(v) => if let Some(v) = v { self.e(v) },
                Sk::If(c, a, b) | Sk::While(c, a, b) => { self.e(c); self.body(a); self.body(b); }
                Sk::For(t, i, a, b) => { self.e(i); self.target(t); self.body(a); self.body(b); }
                Sk::Break | Sk::Continue | Sk::Pass => {}
                Sk::Def(d, deco) => { self.es(deco); self.bind(d.name); self.def(d); }
                Sk::Class(n, bases, b, deco) => {
                    self.es(deco); self.args(bases); self.bind(*n);
                    let mut w = Walk { n: Names::default(), memo: self.memo };
                    w.body(b);
                    let n = w.n;
                    self.n.inner.extend(n.uses.into_iter().chain(n.inner).chain(n.nonlocal).filter(|x| *x != crate::value::s::__class__));
                }
                Sk::Import(v) => for (m, a) in v { self.bind(a.unwrap_or_else(|| Sym::new(m.split('.').next().unwrap()))); },
                Sk::From(_, _, v) => v.iter().for_each(|x| self.bind(x.1)),
                Sk::Global(v) => self.n.global.extend(v), Sk::Nonlocal(v) => self.n.nonlocal.extend(v),
                Sk::Assert(a, b) => { self.e(a); if let Some(b) = b { self.e(b); } }
                Sk::Raise(a, b) => [a, b].into_iter().flatten().for_each(|x| self.e(x)),
                Sk::Try(a, h, b, c) => {
                    self.body(a);
                    for h in h { if let Some(t) = &h.ty { self.e(t); } if let Some(n) = h.name { self.n.dels.insert(n); self.bind(n); } self.body(&h.body); }
                    self.body(b); self.body(c);
                }
                Sk::With(v, b) => { for (e, t) in v { self.e(e); if let Some(t) = t { self.target(t); } } self.body(b); }
                Sk::Del(v) => for t in v { if let K::Name(n) = t.k { self.n.dels.insert(n); self.bind(n); } else { self.e(t); } },
            }
        }
    }
}
fn targets(f: &[CompFor]) -> Vec<Sym> {
    fn go(e: &E, out: &mut Vec<Sym>) { match &e.k { K::Name(n) => if !out.contains(n) { out.push(*n) }, K::Tuple(v) | K::List(v) => v.iter().for_each(|x| go(x, out)), K::Star(x) => go(x, out), _ => {} } }
    let mut v = vec![];
    f.iter().for_each(|f| go(&f.target, &mut v));
    v
}
/// names a function takes from outside
fn free(d: &Rc<Def>, memo: &mut Memo) -> Rc<HashSet<Sym>> {
    if let Some(f) = memo.get(&Rc::as_ptr(d)) { return f.clone(); }
    let mut w = Walk { n: Names::default(), memo };
    w.body(&d.body);
    let n = w.n;
    let mine = |x: &Sym| d.params.iter().any(|p| p.0 == *x) || n.bound.contains(x) && !n.nonlocal.contains(x) || n.global.contains(x);
    let f = Rc::new(n.uses.iter().chain(&n.inner).chain(&n.nonlocal).filter(|x| !mine(x)).copied().collect::<HashSet<_>>());
    memo.insert(Rc::as_ptr(d), f.clone());
    f
}

// ---- code generation ----
enum Blk<'a> { Loop { breaks: Vec<usize>, conts: Vec<usize> }, Catch(Range), Fin(&'a [S], Range), With(R, Range), Handling(R) }
#[derive(Default)]
struct Range { segs: Vec<(u32, u32)>, start: u32 }
impl Range { fn close(&mut self, pc: u32) { if pc > self.start { self.segs.push((self.start, pc)); } self.start = pc; } }
#[derive(Clone, Copy)] enum Var { Reg(R), Cell(R), Global }
struct Fun<'a> { c: Code, vars: HashMap<Sym, Var>, over: Vec<(Sym, Var)>, top: u16, comp: u16, comps: usize, set: Vec<bool>, dels: HashSet<Sym>, copy: bool, blocks: Vec<Blk<'a>>, class: bool, module: bool }
struct Comp<'a> { f: Vec<Fun<'a>>, src: Rc<Source>, globals: &'a Module, builtins: &'a Module, line: u32, memo: Memo }

/// Compile a whole file; names it defines get slots in `globals`.
pub(crate) fn compile(src: &Rc<Source>, body: &[S], globals: &Module, builtins: &Module) -> Res<Rc<Code>> {
    let mut c = Comp { f: vec![], src: src.clone(), globals, builtins, line: 1, memo: HashMap::new() };
    c.f.push(c.fun("<module>".into()));
    c.cur().module = true;
    let mut w = Walk { n: Names::default(), memo: &mut c.memo };
    w.body(body);
    let r = w.n.comps as R;
    let f = c.cur();
    (f.top, f.c.nlocal, f.c.nregs) = (r, r, r as usize);
    c.block(body)?;
    c.finish()
}
impl<'a> Comp<'a> {
    fn cur(&mut self) -> &mut Fun<'a> { self.f.last_mut().unwrap() }
    fn err<V>(&self, m: impl Into<String>) -> Res<V> { error(&self.src, self.line, m.into()) }
    fn fun(&self, name: Rc<str>) -> Fun<'a> {
        let c = Code { name, src: self.src.clone(), ins: vec![], lines: vec![], consts: vec![], nregs: 0, nlocal: 0, params: vec![], npos: 0, ponly: 0, nkw: 0, args: false, kwargs: false, is_gen: false, simple: false, doc: None, defs: vec![], captures: vec![],
            table: vec![], names: vec![], kws: vec![], codes: vec![], class_names: vec![], anns: vec![], class_cell: None, nbases: 0 };
        Fun { c, vars: HashMap::new(), over: vec![], top: 0, comp: 0, comps: 0, set: vec![], dels: HashSet::new(), copy: false, blocks: vec![], class: false, module: false }
    }
    fn finish(&mut self) -> Res<Rc<Code>> {
        let none = self.konst(Value::None)?;
        self.op(I::Ret { a: none });
        let mut c = self.f.pop().unwrap().c;
        c.simple = !(c.args || c.kwargs || c.is_gen || c.nkw > 0);
        if c.ins.len() >= 65535 { return self.err(format!("'{}' is too long: split it into functions", c.name)); }
        Ok(Rc::new(c))
    }
    fn op(&mut self, i: I) -> usize { let l = self.line; let c = &mut self.cur().c; c.ins.push(i); c.lines.push(l); c.ins.len() - 1 }
    fn pc(&mut self) -> u32 { self.cur().c.ins.len() as u32 }
    fn patch(&mut self, v: Vec<usize>) { let t = self.pc(); for i in v { self.patch_to(i, t); } }
    fn patch_to(&mut self, i: usize, to: u32) {
        match &mut self.cur().c.ins[i] {
            I::Jmp { t } | I::Loop { t } | I::JT { t, .. } | I::JF { t, .. } => *t = to,
            I::JCmpT { t, .. } | I::JCmpF { t, .. } | I::For { t, .. } | I::ForN { t, .. } => *t = to as u16, // finish() bounds the length
            _ => unreachable!("not a jump"),
        }
    }
    fn tmp(&mut self) -> Res<R> {
        let f = self.cur();
        f.top += 1;
        f.c.nregs = f.c.nregs.max(f.top as usize);
        if f.top > 30000 { return self.err("too many values in one expression: split it"); }
        Ok(self.cur().top - 1)
    }
    fn konst(&mut self, v: Value) -> Res<R> {
        let c = &mut self.cur().c.consts;
        let i = c.iter().take(100).position(|x| std::mem::discriminant(x) == std::mem::discriminant(&v) && x.is(&v)).unwrap_or_else(|| { c.push(v); c.len() - 1 });
        if i >= 30000 { return self.err("too many constants in one function: split it"); }
        Ok(i as u16 | K_BIT)
    }
    /// each use gets its own entry, because it also remembers the slot found last
    fn nm(&mut self, n: Sym) -> Res<u16> {
        let v = &mut self.cur().c.names;
        v.push(Name::new(n));
        if v.len() > 65535 { return self.err("too many names in one function: split it"); }
        Ok(self.cur().c.names.len() as u16 - 1)
    }
    fn var(&mut self, n: Sym) -> Var { let f = self.cur(); f.over.iter().rev().find(|o| o.0 == n).map(|o| o.1).or_else(|| f.vars.get(&n).copied()).unwrap_or(Var::Global) }
    fn slot(&mut self, n: Sym) -> Res<u16> { let i = self.globals.attrs.borrow_mut().slot(n); if i > 65000 { return self.err("too many global names"); } Ok(i as u16) }
    fn is_set(&mut self, r: R) -> bool { self.cur().set.get(r as usize).copied().unwrap_or(true) }
    fn load(&mut self, n: Sym, d: Option<R>) -> Res<R> {
        match self.var(n) {
            Var::Reg(r) if !(self.cur().class && !self.is_set(r)) => {
                if !self.is_set(r) || self.cur().dels.contains(&n) { let n = self.nm(n)?; self.op(I::Check { r, n }); }
                let d = match d { Some(d) => d, None if self.cur().copy => self.tmp()?, None => return Ok(r) };
                self.op(I::Move { d, a: r });
                Ok(d)
            }
            Var::Cell(r) => { let d = match d { Some(d) => d, None => self.tmp()? }; let n = self.nm(n)?; self.op(I::CellGet { d, r, n }); Ok(d) }
            _ => {
                let d = match d { Some(d) => d, None => self.tmp()? };
                let g = self.slot(n)?;
                let b = { let mut b = self.builtins.attrs.borrow_mut(); b.get(n).is_some().then(|| b.slot(n)) };
                self.op(match b { Some(b) => I::LoadB { d, g, b: b as u16 }, None => I::LoadG { d, g } });
                Ok(d)
            }
        }
    }
    fn store(&mut self, n: Sym, a: R) -> Res<()> {
        match self.var(n) {
            Var::Reg(d) => { if d != a { let take = a & K_BIT == 0 && a >= self.cur().c.nlocal; self.op(if take { I::Take { d, a } } else { I::Move { d, a } }); } if let Some(s) = self.cur().set.get_mut(d as usize) { *s = true; } }
            Var::Cell(r) => { self.op(I::CellSet { r, a }); }
            Var::Global => { let g = self.slot(n)?; self.op(I::StoreG { g, a }); }
        }
        Ok(())
    }
    /// value of `e` somewhere readable: a constant, a variable's own register, or a new temporary
    fn val(&mut self, e: &'a E) -> Res<R> {
        self.line = e.line;
        match &e.k {
            K::Const(v) => self.konst(v.clone()),
            K::Name(n) => self.load(*n, None),
            K::Tuple(v) if v.iter().all(|x| matches!(x.k, K::Const(_))) => self.konst(Value::tuple(v.iter().map(|x| if let K::Const(c) = &x.k { c.clone() } else { Value::None }).collect())),
            _ => { let d = self.tmp()?; self.to(e, d)?; Ok(d) }
        }
    }
    /// value of `e` into register `d`, which is written last; temporaries are released
    fn to(&mut self, e: &'a E, d: R) -> Res<()> {
        let top = self.cur().top;
        self.line = e.line;
        match &e.k {
            K::Const(_) => { let a = self.val(e)?; self.op(I::Move { d, a }); }
            K::Name(n) => { self.load(*n, Some(d))?; }
            K::Bin(op, a, b) => {
                let (a, b) = (self.val(a)?, self.val(b)?);
                self.line = e.line;
                self.op(match op { Op::Add => I::Add { d, a, b }, Op::Sub => I::Sub { d, a, b }, Op::Mul => I::Mul { d, a, b }, Op::Div => I::Div { d, a, b }, _ => I::Bin { op: *op, d, a, b } });
            }
            K::Un(op, a) => { let a = self.val(a)?; self.op(I::Un { op: *op, d, a }); }
            K::Cmp(a, v) if v.len() == 1 => { let (a, b) = (self.val(a)?, self.val(&v[0].1)?); self.line = e.line; self.op(I::Bin { op: v[0].0, d, a, b }); }
            K::Cmp(a, v) => {
                let (t, mut a, mut out) = (self.tmp()?, self.val(a)?, vec![]);
                for (i, (op, b)) in v.iter().enumerate() {
                    let b = self.val(b)?;
                    // comparing clears a temporary operand, and the middle one is needed again
                    let keep = self.tmp()?;
                    self.op(I::Move { d: keep, a: b });
                    self.op(I::Bin { op: *op, d: t, a, b });
                    if i + 1 < v.len() { out.push(self.op(I::JF { a: t, t: 0 })); }
                    a = keep;
                }
                self.patch(out);
                self.op(I::Take { d, a: t });
            }
            K::Logic(and, v) => {
                let (t, mut out) = (self.tmp()?, vec![]);
                for (i, x) in v.iter().enumerate() { self.to(x, t)?; if i + 1 < v.len() { out.push(self.op(if *and { I::JF { a: t, t: 0 } } else { I::JT { a: t, t: 0 } })); } }
                self.patch(out);
                self.op(I::Take { d, a: t });
            }
            K::Cond(c, a, b) => {
                let mut no = vec![];
                self.cond(c, false, &mut no)?;
                self.to(a, d)?;
                let end = self.op(I::Jmp { t: 0 });
                self.patch(no);
                self.to(b, d)?;
                self.patch(vec![end]);
            }
            K::Call(f, args) => self.call(e.line, f, args, d)?,
            K::Attr(o, n) => { let o = self.val(o)?; let n = self.nm(*n)?; self.line = e.line; self.op(I::Attr { d, o, n }); }
            K::Index(o, i) => { let (o, i) = (self.val(o)?, self.val(i)?); self.line = e.line; self.op(I::Index { d, o, i }); }
            K::Slice(a, b, c) => {
                let base = self.cur().top;
                for x in [a, b, c] { let r = self.tmp()?; match x { Some(x) => self.to(x, r)?, None => { let a = self.konst(Value::None)?; self.op(I::Move { d: r, a }); } } }
                self.op(I::MkSlice { d, b: base });
            }
            K::Tuple(v) if v.iter().all(|x| matches!(x.k, K::Const(_))) => { let a = self.val(e)?; self.op(I::Move { d, a }); }
            K::Tuple(v) | K::List(v) => {
                let tup = matches!(e.k, K::Tuple(_));
                let base = self.cur().top;
                if v.len() <= 64 && !v.iter().any(|x| matches!(x.k, K::Star(_))) {
                    for x in v { let r = self.tmp()?; self.to(x, r)?; }
                    let n = v.len() as u16;
                    self.op(if tup { I::MkTuple { d, b: base, n } } else { I::MkList { d, b: base, n } });
                } else {
                    let l = self.tmp()?;
                    self.op(I::MkList { d: l, b: 0, n: 0 });
                    self.fill(v, l)?;
                    self.op(if tup { I::ToTuple { d, a: l } } else { I::Take { d, a: l } });
                }
            }
            K::Set(v) => {
                let l = self.tmp()?;
                self.op(I::MkSet { d: l });
                for x in v { let top = self.cur().top; if let K::Star(x) = &x.k { let a = self.val(x)?; self.op(I::SetExtend { l, a }); } else { let a = self.val(x)?; self.op(I::SetAdd { l, a }); } self.cur().top = top; }
                self.op(I::Take { d, a: l });
            }
            K::Dict(v) => {
                let o = self.tmp()?;
                self.op(I::MkDict { d: o });
                for (k, v) in v {
                    let top = self.cur().top;
                    match k { Some(k) => { let (k, v) = (self.val(k)?, self.val(v)?); self.op(I::DictPut { o, k, v }); } None => { let a = self.val(v)?; self.op(I::DictExtend { call: false, o, a }); } }
                    self.cur().top = top;
                }
                self.op(I::Take { d, a: o });
            }
            K::Comp(kind, a, b, f) => self.comprehension(*kind, a, b.as_deref(), f, d)?,
            K::Gen(def, first) => {
                let b = self.tmp()?;
                self.func(def, b, None)?;
                let a = self.tmp()?;
                self.to(first, a)?;
                self.op(I::Iter { d: a, a });
                self.op(I::Call { d, b, n: 1 });
            }
            K::Lambda(def) => self.func(def, d, None)?,
            K::FStr(p) => self.fstr(p, d)?,
            K::Walrus(n, x) => {
                let r = self.tmp()?;
                self.to(x, r)?;
                self.op(I::Move { d, a: r });
                // it binds in the function, even from inside a comprehension
                let over = std::mem::take(&mut self.cur().over);
                let had = self.cur().set.clone();
                self.store(*n, r)?;
                self.cur().over = over;
                self.cur().set = had; // it may sit in a branch of the expression, so later reads keep their check
            }
            K::Star(_) => return self.err("a starred expression is only allowed in a call, list, tuple or set"),
            K::Yield(x) => { let a = match x { Some(x) => self.val(x)?, None => self.konst(Value::None)? }; self.op(I::Yield { d, a }); }
            K::YieldFrom(x) => {
                let (it, v) = (self.tmp()?, self.tmp()?);
                let a = self.val(x)?;
                self.op(I::Iter { d: it, a });
                self.op(I::GenRet { d: v }); // forgets an older value
                let start = self.pc();
                let end = self.op(I::For { d: v, it, t: 0 });
                self.op(I::Deleg { d: v, it });
                self.op(I::Loop { t: start });
                self.patch(vec![end]);
                self.op(I::GenRet { d });
            }
        }
        self.cur().top = top;
        Ok(())
    }
    fn fill(&mut self, v: &'a [E], l: R) -> Res<()> {
        for x in v { let top = self.cur().top; if let K::Star(x) = &x.k { let a = self.val(x)?; self.op(I::Extend { l, a }); } else { let a = self.val(x)?; self.op(I::Push { l, a }); } self.cur().top = top; }
        Ok(())
    }
    fn fstr(&mut self, p: &'a [Piece], d: R) -> Res<()> {
        let base = self.cur().top;
        for x in p {
            let r = self.tmp()?;
            match x {
                Piece::Lit(s) => { let a = self.konst(Value::str(s))?; self.op(I::Move { d: r, a }); }
                Piece::Val(e, conv, spec) => {
                    let a = self.val(e)?;
                    let spec = if spec.is_empty() { self.konst(Value::str(""))? } else { let s = self.tmp()?; self.fstr(spec, s)?; s };
                    self.op(I::Fmt { conv: *conv, d: r, a, spec });
                    self.cur().top = r + 1;
                }
            }
        }
        self.op(I::Join { d, b: base, n: p.len() as u16 });
        self.cur().top = base;
        Ok(())
    }
    /// jump when the truth of `e` equals `want`, else fall through
    fn cond(&mut self, e: &'a E, want: bool, out: &mut Vec<usize>) -> Res<()> {
        let top = self.cur().top;
        self.line = e.line;
        match &e.k {
            K::Un(UnOp::Not, x) => self.cond(x, !want, out)?,
            K::Logic(and, v) => {
                let mut skip = vec![];
                for (i, x) in v.iter().enumerate() {
                    // `and` leaves early on false, `or` on true; that is a jump only when it is what the caller waits for
                    if i + 1 == v.len() || *and != want { self.cond(x, want, out)?; } else { self.cond(x, !want, &mut skip)?; }
                }
                self.patch(skip);
            }
            K::Cmp(a, v) if v.len() == 1 => {
                let (a, b) = (self.val(a)?, self.val(&v[0].1)?);
                let op = v[0].0;
                self.line = e.line;
                out.push(self.op(if want { I::JCmpT { op, a, b, t: 0 } } else { I::JCmpF { op, a, b, t: 0 } }));
            }
            _ => { let a = self.val(e)?; out.push(self.op(if want { I::JT { a, t: 0 } } else { I::JF { a, t: 0 } })); }
        }
        self.cur().top = top;
        Ok(())
    }
    fn call(&mut self, line: u32, f: &'a E, args: &'a [Arg], d: R) -> Res<()> {
        let b = self.tmp()?;
        if let (K::Name(n), true) = (&f.k, args.is_empty()) {
            if *n == Sym::new("globals") && matches!(self.var(*n), Var::Global) { self.op(I::Globals { d }); return Ok(()); }
            if *n == Sym::new("super") {
                let Some(me) = self.cur().c.params.first().copied() else { return self.err("super() needs a method with self") };
                self.load(*n, Some(b))?;
                for n in [s::__class__, me] { let r = self.tmp()?; self.load(n, Some(r))?; }
                self.op(I::Call { d, b, n: 2 });
                return Ok(());
            }
        }
        let plain = args.iter().all(|a| matches!(a, Arg::Pos(_) | Arg::Kw(..))) && args.len() <= 200;
        if !plain {
            self.to(f, b)?;
            let (l, o) = (self.tmp()?, self.tmp()?);
            self.op(I::MkList { d: l, b: 0, n: 0 });
            self.op(I::MkDict { d: o });
            for a in args {
                let top = self.cur().top;
                match a {
                    Arg::Pos(e) => { let a = self.val(e)?; self.op(I::Push { l, a }); }
                    Arg::Star(e) => { let a = self.val(e)?; self.op(I::Extend { l, a }); }
                    Arg::Kw(n, e) => { let (k, v) = (self.konst(Value::Str(n.str()))?, self.val(e)?); self.op(I::DictPut { o, k, v }); }
                    Arg::StarStar(e) => { let a = self.val(e)?; self.op(I::DictExtend { call: true, o, a }); }
                }
                self.cur().top = top;
            }
            self.line = line;
            self.op(I::CallEx { d, b });
            return Ok(());
        }
        let method = if let K::Attr(o, n) = &f.k { self.to(o, b)?; Some(*n) } else { self.to(f, b)?; None };
        let mut kws = vec![];
        for a in args { let r = self.tmp()?; match a { Arg::Kw(n, e) => { kws.push(*n); self.to(e, r)?; } Arg::Pos(e) => self.to(e, r)?, _ => {} } }
        let (n, kw) = (args.len() as u8, self.cur().c.kws.len() as u16);
        self.line = line;
        let name = match method { Some(m) => self.nm(m)?, None => 0 };
        if !kws.is_empty() { self.cur().c.kws.push(kws.into()); }
        match (method, kw as usize == self.cur().c.kws.len()) {
            (Some(_), true) => { self.op(I::CallM { n, d, b, name }); }
            (Some(_), false) => { self.op(I::CallMKw { n, b, name, kw }); self.op(I::Take { d, a: b }); }
            (None, true) => { self.op(I::Call { d, b, n: n as u16 }); }
            (None, false) => { self.op(I::CallKw { n, d, b, kw }); }
        }
        Ok(())
    }
    fn comprehension(&mut self, kind: Kind, a: &'a E, b: Option<&'a E>, f: &'a [CompFor], d: R) -> Res<()> {
        let acc = self.tmp()?;
        self.op(match kind { Kind::List => I::MkList { d: acc, b: 0, n: 0 }, Kind::Set => I::MkSet { d: acc }, Kind::Dict => I::MkDict { d: acc } });
        let mut its = vec![];
        for _ in f { its.push(self.tmp()?); }
        let r = self.val(&f[0].iter)?;
        self.op(I::Iter { d: its[0], a: r });
        let mut memo = std::mem::take(&mut self.memo);
        let mut w = Walk { n: Names::default(), memo: &mut memo };
        w.comp(a, b, f);
        let (inner, uses) = (w.n.inner, w.n.uses);
        self.memo = memo;
        let over = self.cur().over.len();
        if self.cur().class {
            // a comprehension in a class body sees the variables around the class, all but its first iterable
            let own: Vec<Sym> = self.cur().c.class_names.iter().map(|c| c.0).filter(|n| uses.contains(n) || inner.contains(n)).collect();
            for n in own {
                if self.f[..self.f.len() - 1].iter().any(|f| !f.module && f.vars.contains_key(&n)) { return self.err(format!("'{}' is both a variable around the class and a name in its body; rename one", n.str())); }
                self.cur().over.push((n, Var::Global));
            }
        }
        let first = self.cur().comp;
        for t in targets(f) {
            let r = self.cur().comp;
            self.cur().comp += 1;
            let cell = inner.contains(&t);
            if cell { self.op(I::NewCell { r }); }
            self.cur().over.push((t, if cell { Var::Cell(r) } else { Var::Reg(r) }));
        }
        let mut loops: Vec<(u32, usize)> = vec![];
        for (i, c) in f.iter().enumerate() {
            let top = self.cur().top;
            if i > 0 { let r = self.val(&c.iter)?; self.op(I::Iter { d: its[i], a: r }); }
            let start = self.pc();
            let end = self.for_step(&c.target, its[i])?;
            loops.push((start, end));
            // a failed condition goes on with the innermost loop
            let mut no = vec![];
            for x in &c.conds { self.cond(x, false, &mut no)?; }
            for i in no { self.patch_to(i, start); }
            self.cur().top = top;
        }
        let x = self.val(a)?;
        match b { Some(b) => { let v = self.val(b)?; self.op(I::DictPut { o: acc, k: x, v }) } None if kind == Kind::Set => self.op(I::SetAdd { l: acc, a: x }), None => self.op(I::Push { l: acc, a: x }) };
        for (start, end) in loops.into_iter().rev() { self.op(I::Loop { t: start }); self.patch(vec![end]); }
        self.cur().over.truncate(over);
        // the last values must not live on until the function ends
        let gone = self.konst(Value::Unbound)?;
        for r in first..self.cur().comp { self.op(I::Move { d: r, a: gone }); }
        self.cur().comp = first;
        self.op(I::Take { d, a: acc });
        Ok(())
    }
    /// the loop instruction and the assignment to its target
    fn for_step(&mut self, t: &'a E, it: R) -> Res<usize> {
        let top = self.cur().top;
        self.line = t.line;
        let end = match &t.k {
            K::Name(n) => match self.var(*n) {
                Var::Reg(d) => { if let Some(s) = self.cur().set.get_mut(d as usize) { *s = true; } self.op(I::For { d, it, t: 0 }) }
                _ => { let d = self.tmp()?; let e = self.op(I::For { d, it, t: 0 }); self.store(*n, d)?; e }
            },
            K::Tuple(v) | K::List(v) if v.len() < 100 && !v.is_empty() && !v.iter().any(|x| matches!(x.k, K::Star(_))) => {
                for _ in v { self.tmp()?; }
                let e = self.op(I::ForN { n: v.len() as u8, d: top, it, t: 0 });
                for (i, x) in v.iter().enumerate() { self.assign(x, top + i as u16)?; }
                e
            }
            _ => { let d = self.tmp()?; let e = self.op(I::For { d, it, t: 0 }); self.assign(t, d)?; e }
        };
        self.cur().top = top;
        Ok(end)
    }
    fn assign(&mut self, t: &'a E, a: R) -> Res<()> {
        let top = self.cur().top;
        self.line = t.line;
        match &t.k {
            K::Name(n) => self.store(*n, a)?,
            K::Attr(o, n) => { let o = self.val(o)?; let n = self.nm(*n)?; self.op(I::SetAttr { o, n, a }); }
            K::Index(o, i) => { let (o, i) = (self.val(o)?, self.val(i)?); self.op(I::SetIndex { o, i, a }); }
            K::Tuple(v) | K::List(v) => {
                for _ in v { self.tmp()?; }
                match v.iter().position(|x| matches!(x.k, K::Star(_))) {
                    Some(i) if i < 255 => self.op(I::UnpackEx { before: i as u8, a, d: top, after: (v.len() - i - 1) as u16 }),
                    _ => self.op(I::Unpack { a, d: top, n: v.len() as u16 }),
                };
                for (i, x) in v.iter().enumerate() { self.assign(if let K::Star(x) = &x.k { x } else { x }, top + i as u16)?; }
            }
            _ => return self.err("cannot assign to this expression"),
        }
        self.cur().top = top;
        Ok(())
    }
    /// compiles the function and leaves it in `d`; `class` is the body of a class instead of a function
    fn func(&mut self, def: &'a Rc<Def>, d: R, deco: Option<&'a [E]>) -> Res<()> {
        let line = self.line;
        let base = self.cur().top;
        let mut defs = vec![];
        for (i, p) in def.params.iter().enumerate() { if let Some(e) = &p.1 { let r = self.tmp()?; self.to(e, r)?; defs.push(i as u16); } }
        let mut w = Walk { n: Names::default(), memo: &mut self.memo };
        w.body(&def.body);
        let n = w.n;
        let free = free(def, &mut self.memo);
        let mut f = self.fun(def.name.str());
        (f.c.npos, f.c.ponly, f.c.nkw, f.c.args, f.c.kwargs, f.c.is_gen, f.c.doc, f.c.defs) = (def.npos, def.ponly, def.nkw, def.args, def.kwargs, def.is_gen, def.doc.clone(), defs);
        f.c.params = def.params.iter().map(|p| p.0).collect();
        for x in &n.bound { if f.c.params.contains(x) && n.global.contains(x) { return self.err(format!("name '{}' is parameter and global", x.str())); } }
        let own: Vec<Sym> = f.c.params.iter().copied().chain(n.bound.iter().copied().filter(|x| !f.c.params.contains(x) && !n.global.contains(x) && !n.nonlocal.contains(x))).collect();
        let mut cells = vec![];
        for (i, x) in own.iter().enumerate() { f.vars.insert(*x, if n.inner.contains(x) { cells.push(i as R); Var::Cell(i as R) } else { Var::Reg(i as R) }); f.set.push(i < f.c.params.len()); }
        f.dels = n.dels;
        (f.copy, f.comps) = (n.walrus, n.comps);
        self.enter(f, own.len(), &free, Some(&n.nonlocal))?;
        for r in cells { self.op(I::NewCell { r }); }
        self.block(&def.body)?;
        let c = self.finish()?;
        self.line = line;
        let codes = &mut self.cur().c.codes;
        codes.push(c);
        let c = codes.len() as u16 - 1;
        self.op(I::MkFn { d, c, b: base });
        self.cur().top = base;
        debug_assert!(deco.is_none());
        Ok(())
    }
    /// captured names get registers after the locals, then the new function becomes current
    fn enter(&mut self, mut f: Fun<'a>, nown: usize, free: &HashSet<Sym>, nonlocal: Option<&HashSet<Sym>>) -> Res<()> {
        let mut free: Vec<Sym> = free.iter().copied().collect();
        free.sort_by_key(|s| s.0);
        let mut r = nown as R;
        let parent = self.cur();
        for x in free {
            let v = parent.over.iter().rev().find(|o| o.0 == x).map(|o| o.1).or_else(|| parent.vars.get(&x).copied());
            if let Some(Var::Cell(p)) = v { f.vars.insert(x, Var::Cell(r)); f.c.captures.push((p, r)); f.set.push(true); r += 1; }
            else if nonlocal.is_some_and(|n| n.contains(&x)) { return self.err(format!("no binding for nonlocal '{}' found", x.str())); }
        }
        f.comp = r;
        r += f.comps as R;
        (f.top, f.c.nlocal, f.c.nregs) = (r, r, r as usize);
        self.f.push(f);
        Ok(())
    }
    fn class(&mut self, name: Sym, bases: &'a [Arg], body: &'a [S], d: R) -> Res<()> {
        let line = self.line;
        let base = self.cur().top;
        let mut nb = 0;
        for a in bases {
            match a { Arg::Pos(e) => { let r = self.tmp()?; self.to(e, r)?; nb += 1; } _ => return self.err("only plain base classes are supported in a class statement") }
        }
        let mut w = Walk { n: Names::default(), memo: &mut self.memo };
        w.body(body);
        let n = w.n;
        let mut f = self.fun(name.str());
        (f.class, f.c.nbases, f.dels, f.comps) = (true, nb, n.dels.clone(), n.comps);
        if let Some(S { k: Sk::Expr(E { k: K::Const(Value::Str(s)), .. }), .. }) = body.first() { f.c.doc = Some(Value::Str(s.clone())); }
        for (i, x) in n.bound.iter().filter(|x| !n.global.contains(x)).enumerate() { f.vars.insert(*x, Var::Reg(i as R)); f.c.class_names.push((*x, i as R)); f.set.push(false); }
        let mut own = f.c.class_names.len();
        if n.inner.contains(&s::__class__) { f.vars.insert(s::__class__, Var::Cell(own as R)); f.c.class_cell = Some(own as R); f.set.push(true); own += 1; }
        // a method sees the variables around the class, never those of the class body
        let outer: HashSet<Sym> = n.uses.iter().chain(&n.inner).copied().filter(|x| *x != s::__class__ && !n.bound.contains(x)).collect();
        if let Some(x) = n.inner.iter().find(|x| n.bound.contains(x) && matches!(self.f.last().unwrap().vars.get(x), Some(Var::Cell(_)))) {
            return self.err(format!("'{}' is both a variable around class {} and a name in its body; rename one", x.str(), name.str()));
        }
        self.enter(f, own, &outer, None)?;
        if let Some(r) = self.cur().c.class_cell { self.op(I::NewCell { r }); }
        self.block(body)?;
        let c = self.finish()?;
        self.line = line;
        let codes = &mut self.cur().c.codes;
        codes.push(c);
        let c = codes.len() as u16 - 1;
        self.op(I::MkClass { d, c, b: base });
        self.cur().top = base;
        Ok(())
    }

    // ---- statements ----
    /// true when control never reaches the end
    fn block(&mut self, b: &'a [S]) -> Res<bool> {
        let mut ends = false;
        for s in b {
            self.line = s.line;
            let top = self.cur().top;
            ends |= self.stmt(s)?;
            self.cur().top = top;
        }
        Ok(ends)
    }
    fn open(&mut self) -> Range { Range { segs: vec![], start: self.pc() } }
    fn guard(&mut self, mut r: Range, end: u32, reg: R) { r.close(end); let h = self.pc(); for (a, b) in r.segs { self.cur().c.table.push((a, b, h, reg)); } }
    /// run the finally and with exits between here and block number `to`, then `last`, all outside the handlers being left
    fn leave(&mut self, to: usize, last: I) -> Res<usize> {
        let mut out = vec![];
        while self.cur().blocks.len() > to {
            let mut b = self.cur().blocks.pop().unwrap();
            let pc = self.pc();
            if let Blk::Catch(r) | Blk::Fin(_, r) | Blk::With(_, r) = &mut b { r.close(pc); }
            match &b {
                Blk::Fin(f, _) => { let (f, set) = (*f, self.cur().set.clone()); self.block(f)?; self.cur().set = set; }
                Blk::With(a, _) => { let a = *a; self.op(I::Exit { a }); }
                _ => {}
            }
            out.push(b);
        }
        let i = self.op(last);
        let pc = self.pc();
        for mut b in out.into_iter().rev() { if let Blk::Catch(r) | Blk::Fin(_, r) | Blk::With(_, r) = &mut b { r.start = pc; } self.cur().blocks.push(b); }
        Ok(i)
    }
    fn meet(a: &mut Vec<bool>, b: &[bool]) { a.iter_mut().zip(b).for_each(|(x, y)| *x &= y); }
    fn looped(&mut self, b: &'a [S], els: &'a [S], start: u32, exits: Vec<usize>, set: Vec<bool>) -> Res<()> {
        self.cur().blocks.push(Blk::Loop { breaks: vec![], conts: vec![] });
        self.block(b)?;
        let Some(Blk::Loop { breaks, conts }) = self.cur().blocks.pop() else { unreachable!() };
        for i in conts { self.patch_to(i, start); }
        self.op(I::Loop { t: start });
        self.patch(exits);
        self.cur().set = set.clone();
        self.block(els)?;
        self.patch(breaks);
        self.cur().set = set;
        Ok(())
    }
    fn stmt(&mut self, st: &'a S) -> Res<bool> {
        match &st.k {
            Sk::Expr(E { k: K::Const(_), .. }) | Sk::Pass | Sk::Global(_) | Sk::Nonlocal(_) => {}
            Sk::Expr(e) => { let d = self.tmp()?; self.to(e, d)?; }
            Sk::Assign(t, v) => {
                if let ([E { k: K::Tuple(ts), .. }], K::Tuple(vs)) = (&t[..], &v.k) {
                    if ts.len() == vs.len() && !ts.iter().chain(vs).any(|x| matches!(x.k, K::Star(_))) {
                        let base = self.cur().top;
                        for x in vs { let r = self.tmp()?; self.to(x, r)?; }
                        for (i, x) in ts.iter().enumerate() { self.assign(x, base + i as R)?; }
                        return Ok(false);
                    }
                }
                if let [E { k: K::Name(n), .. }] = &t[..] {
                    if let Var::Reg(d) = self.var(*n) { self.to(v, d)?; if let Some(s) = self.cur().set.get_mut(d as usize) { *s = true; } return Ok(false); }
                }
                let a = self.val(v)?;
                for (i, x) in t.iter().enumerate() {
                    // storing from a temporary takes it, so all but the last target get a copy
                    let c = if i + 1 < t.len() { let c = self.tmp()?; self.op(I::Move { d: c, a }); c } else { a };
                    self.assign(x, c)?;
                }
            }
            Sk::Aug(op, t, v) => match &t.k {
                K::Name(n) => {
                    let a = self.load(*n, None)?;
                    let b = self.val(v)?;
                    self.line = st.line;
                    if let Var::Reg(d) = self.var(*n) { self.op(I::Aug { op: *op, d, a, b }); if let Some(s) = self.cur().set.get_mut(d as usize) { *s = true; } }
                    else { let d = self.tmp()?; self.op(I::Aug { op: *op, d, a, b }); self.store(*n, d)?; }
                }
                K::Attr(o, n) => {
                    let (o, d) = (self.val(o)?, self.tmp()?);
                    let keep = self.tmp()?;
                    self.op(I::Move { d: keep, a: o });
                    let n = self.nm(*n)?;
                    self.op(I::Attr { d, o, n });
                    let b = self.val(v)?;
                    self.line = st.line;
                    self.op(I::Aug { op: *op, d, a: d, b });
                    self.op(I::SetAttr { o: keep, n, a: d });
                }
                K::Index(o, i) => {
                    let (o, i, d) = (self.val(o)?, self.val(i)?, self.tmp()?);
                    let (o2, i2) = (self.tmp()?, self.tmp()?);
                    self.op(I::Move { d: o2, a: o });
                    self.op(I::Move { d: i2, a: i });
                    self.op(I::Index { d, o, i });
                    let b = self.val(v)?;
                    self.line = st.line;
                    self.op(I::Aug { op: *op, d, a: d, b });
                    self.op(I::SetIndex { o: o2, i: i2, a: d });
                }
                _ => return self.err("cannot assign to this expression"),
            },
            Sk::Ann(t, v) => {
                if let (K::Name(n), true) = (&t.k, self.cur().class) { if !self.cur().c.anns.contains(n) { self.cur().c.anns.push(*n); } }
                if let Some(v) = v { let a = self.val(v)?; self.assign(t, a)?; }
            }
            Sk::Return(v) => {
                let mut a = match v { Some(v) => self.val(v)?, None => self.konst(Value::None)? };
                // a finally block may change the variable after its value was taken
                if a & K_BIT == 0 && !self.cur().blocks.is_empty() { let d = self.tmp()?; self.op(I::Move { d, a }); a = d; }
                self.leave(0, I::Ret { a })?;
                return Ok(true);
            }
            Sk::Break | Sk::Continue => {
                let at = self.cur().blocks.iter().rposition(|b| matches!(b, Blk::Loop { .. })).expect("the parser checked");
                let brk = matches!(st.k, Sk::Break);
                let i = self.leave(at + 1, if brk { I::Jmp { t: 0 } } else { I::Loop { t: 0 } })?;
                if let Blk::Loop { breaks, conts } = &mut self.cur().blocks[at] { if brk { breaks.push(i) } else { conts.push(i) } }
                return Ok(true);
            }
            Sk::If(c, a, b) => {
                let mut no = vec![];
                self.cond(c, false, &mut no)?;
                let set = self.cur().set.clone();
                let e1 = self.block(a)?;
                if b.is_empty() { self.patch(no); if e1 { self.cur().set = set; } else { Self::meet(&mut self.cur().set, &set); } return Ok(false); }
                let end = if e1 { None } else { Some(self.op(I::Jmp { t: 0 })) };
                self.patch(no);
                let s1 = std::mem::replace(&mut self.cur().set, set);
                let e2 = self.block(b)?;
                self.patch(end.into_iter().collect());
                if e2 { self.cur().set = s1; } else if !e1 { Self::meet(&mut self.cur().set, &s1); }
                return Ok(e1 && e2);
            }
            Sk::While(c, b, els) => {
                let (start, set, mut no) = (self.pc(), self.cur().set.clone(), vec![]);
                self.cond(c, false, &mut no)?;
                self.looped(b, els, start, no, set)?;
            }
            Sk::For(t, i, b, els) => {
                let it = self.tmp()?;
                let a = self.val(i)?;
                self.op(I::Iter { d: it, a });
                self.cur().top = it + 1;
                let (start, set) = (self.pc(), self.cur().set.clone());
                let end = self.for_step(t, it)?;
                self.looped(b, els, start, vec![end], set)?;
            }
            Sk::Def(..) | Sk::Class(..) => {
                let (n, deco) = match &st.k { Sk::Def(d, x) => (d.name, x), Sk::Class(n, _, _, x) => (*n, x), _ => unreachable!() };
                let mut fs = vec![];
                for x in deco { let r = self.tmp()?; self.to(x, r)?; fs.push(r); }
                let r = self.tmp()?;
                self.line = st.line;
                match &st.k { Sk::Def(d, _) => self.func(d, r, None)?, Sk::Class(n, b, body, _) => self.class(*n, b, body, r)?, _ => {} }
                // the decorators already lie right below their argument
                for b in fs.into_iter().rev() { self.op(I::Call { d: b, b, n: 1 }); }
                let first = if deco.is_empty() { r } else { r - deco.len() as R };
                self.store(n, first)?;
            }
            Sk::Import(v) => for (m, a) in v {
                let d = self.tmp()?;
                let n = self.nm(Sym::new(m))?;
                self.op(I::Import { top: a.is_none(), d, n });
                self.store(a.unwrap_or_else(|| Sym::new(m.split('.').next().unwrap())), d)?;
            },
            Sk::From(m, dots, v) => {
                if *dots > 0 && m.is_empty() { return self.err("'from . import x' is not supported: write 'import x'"); }
                if &**m == "__future__" { return Ok(false); }
                let r = self.tmp()?;
                let n = self.nm(Sym::new(m))?;
                self.op(I::Import { top: false, d: r, n });
                if v.is_empty() { if !self.cur().module { return self.err("'import *' is only allowed at the top of a file"); } self.op(I::ImportStar { m: r }); }
                for (n, a) in v { let d = self.tmp()?; let n = self.nm(*n)?; self.op(I::ImportFrom { d, m: r, n }); self.store(*a, d)?; }
            }
            Sk::Assert(c, m) => {
                let mut ok = vec![];
                self.cond(c, true, &mut ok)?;
                let a = match m { Some(m) => self.val(m)?, None => self.konst(Value::None)? };
                self.op(I::AssertFail { a });
                self.patch(ok);
            }
            Sk::Raise(e, cause) => {
                let Some(e) = e else {
                    let r = self.cur().blocks.iter().rev().find_map(|b| if let Blk::Handling(r) = b { Some(*r) } else { None });
                    self.op(match r { Some(a) => I::Reraise { a }, None => I::NoRaise });
                    return Ok(true);
                };
                let a = self.val(e)?;
                let cause = match cause { Some(c) => self.val(c)?, None => a };
                self.op(I::Raise { a, cause });
                return Ok(true);
            }
            Sk::Try(b, hs, els, fin) => return self.try_(b, hs, els, fin),
            Sk::With(v, b) => return self.with(v, b),
            Sk::Del(v) => for t in v {
                match &t.k {
                    K::Name(n) => {
                        let v = self.var(*n);
                        match v { Var::Reg(r) => { let n = self.nm(*n)?; self.op(I::DelL { r, n }); } Var::Cell(r) => { let a = self.konst(Value::Unbound)?; self.op(I::CellSet { r, a }); } Var::Global => { let g = self.slot(*n)?; self.op(I::DelG { g }); } }
                    }
                    K::Attr(o, n) => { let o = self.val(o)?; let n = self.nm(*n)?; self.op(I::DelAttr { o, n }); }
                    K::Index(o, i) => { let (o, i) = (self.val(o)?, self.val(i)?); self.op(I::DelIndex { o, i }); }
                    _ => return self.err("cannot delete this expression"),
                }
            },
        }
        Ok(false)
    }
    fn try_(&mut self, b: &'a [S], hs: &'a [Handler], els: &'a [S], fin: &'a [S]) -> Res<bool> {
        let before = self.cur().set.clone();
        let e = self.tmp()?;
        if !fin.is_empty() { let r = self.open(); self.cur().blocks.push(Blk::Fin(fin, r)); }
        let mut out = vec![];
        let mut ends;
        if hs.is_empty() { ends = self.block(b)?; } else {
            let r = self.open();
            self.cur().blocks.push(Blk::Catch(r));
            ends = self.block(b)?;
            let Some(Blk::Catch(r)) = self.cur().blocks.pop() else { unreachable!() };
            let end = self.pc();
            ends |= self.block(els)?;
            if !ends { out.push(self.op(I::Jmp { t: 0 })); }
            let mut after = if ends { None } else { Some(self.cur().set.clone()) };
            self.guard(r, end, e);
            for h in hs {
                self.cur().set = before.clone();
                let mut no = vec![];
                if let Some(t) = &h.ty { let t = self.val(t)?; let d = self.tmp()?; self.op(I::ExcMatch { d, e, t }); no.push(self.op(I::JF { a: d, t: 0 })); }
                if let Some(n) = h.name { let c = self.tmp()?; self.op(I::Move { d: c, a: e }); self.store(n, c)?; }
                self.cur().blocks.push(Blk::Handling(e));
                let end = self.block(&h.body)?;
                self.cur().blocks.pop();
                if !end { if let Some(n) = h.name { let u = self.konst(Value::Unbound)?; self.store(n, u)?; } out.push(self.op(I::Jmp { t: 0 })); let set = self.cur().set.clone(); match &mut after { Some(a) => Self::meet(a, &set), None => after = Some(set) } }
                ends &= end;
                self.patch(no);
            }
            self.op(I::Reraise { a: e });
            if let Some(a) = after { self.cur().set = a; }
        }
        self.patch(out);
        if !fin.is_empty() {
            let Some(Blk::Fin(_, r)) = self.cur().blocks.pop() else { unreachable!() };
            let end = self.pc();
            ends |= self.block(fin)?;
            let set = std::mem::replace(&mut self.cur().set, before);
            let skip = self.op(I::Jmp { t: 0 });
            self.guard(r, end, e);
            self.cur().blocks.push(Blk::Handling(e));
            self.block(fin)?;
            self.cur().blocks.pop();
            self.op(I::Reraise { a: e });
            self.patch(vec![skip]);
            self.cur().set = set;
        }
        Ok(ends)
    }
    fn with(&mut self, v: &'a [(E, Option<E>)], b: &'a [S]) -> Res<bool> {
        let Some(((x, t), rest)) = v.split_first() else { return self.block(b) };
        let set = self.cur().set.clone();
        let (cm, e, d) = (self.tmp()?, self.tmp()?, self.tmp()?);
        self.to(x, cm)?;
        self.op(I::Enter { d, a: cm });
        let r = self.open();
        self.cur().blocks.push(Blk::With(cm, r));
        if let Some(t) = t { self.assign(t, d)?; }
        self.with(rest, b)?;
        let Some(Blk::With(_, r)) = self.cur().blocks.pop() else { unreachable!() };
        let end = self.pc();
        self.op(I::Exit { a: cm });
        let skip = self.op(I::Jmp { t: 0 });
        self.guard(r, end, e);
        self.op(I::ExitExc { a: cm, e });
        self.patch(vec![skip]);
        self.cur().set = set;
        Ok(false)
    }
}
const _: () = assert!(std::mem::size_of::<I>() == 8);
