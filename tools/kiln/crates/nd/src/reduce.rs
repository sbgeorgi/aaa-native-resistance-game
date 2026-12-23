//! Reductions. Floating sums add in exactly numpy's order (pairwise within blocks of 8192, the blocks one after another), so they
//! agree to the last bit; the blocks are also what lets a long sum run in parallel without changing the result.
use crate::iter::along;
use crate::*;
use base::par;

/// What a reduction does; `Any`/`All` test for non-zero.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Red { Sum, Prod, Min, Max, Any, All }

struct P<T>(*const T);
unsafe impl<T> Sync for P<T> {} // read-only use inside one loop
struct Out<T>(*mut T);
unsafe impl<T> Sync for Out<T> {} // tasks write disjoint elements

/// One reduction: elements S folded into A
trait Fold<S: El, A: El>: Sync {
    const INIT: A;
    /// reduced dimensions that do not run on are copied together, so that blocks are cut as in numpy
    const RAVEL: bool = false;
    fn one(a: A, x: S) -> A;
    /// folds n elements into a
    unsafe fn run(a: A, p: *const S, st: isize, n: usize) -> A {
        // eight lanes vectorise; every fold using this default is exact, so the order does not matter
        let (mut l, m) = ([Self::INIT; 8], n / 8 * 8);
        if st == 1 { for c in std::slice::from_raw_parts(p, m).chunks_exact(8) { for k in 0..8 { l[k] = Self::one(l[k], c[k]); } } }
        else { for i in 0..m { l[i % 8] = Self::one(l[i % 8], *p.offset(i as isize * st)); } }
        let mut a = a;
        for x in l { a = Self::join(a, x); }
        for i in m..n { a = Self::one(a, *p.offset(i as isize * st)); }
        a
    }
    fn join(a: A, b: A) -> A;
    unsafe fn long(a: A, p: *const S, st: isize, n: usize) -> A {
        const G: usize = 1 << 17;
        if n <= G { return Self::run(a, p, st, n); }
        let q = P(p);
        let q = &q;
        par::map(n.div_ceil(G), |c| Self::run(Self::INIT, q.0.offset((c * G) as isize * st), st, G.min(n - c * G))).into_iter().fold(a, Self::join)
    }
}
struct Sum;
struct Prod;
struct Min;
struct Max;
struct Any;
struct All;

/// numpy's buffer size
const BLOCK: usize = 8192;
unsafe fn pairwise<A: El + std::ops::Add<Output = A>>(p: *const A, st: isize, n: usize) -> A {
    let at = |i: usize| *p.offset(i as isize * st);
    if n < 8 { return (0..n).fold(A::of_f(-0.0), |r, i| r + at(i)); }
    if n <= 128 {
        let mut r = [at(0), at(1), at(2), at(3), at(4), at(5), at(6), at(7)];
        let m = n - n % 8;
        for i in (8..m).step_by(8) { for (k, r) in r.iter_mut().enumerate() { *r = *r + at(i + k); } }
        let s = ((r[0] + r[1]) + (r[2] + r[3])) + ((r[4] + r[5]) + (r[6] + r[7]));
        return (m..n).fold(s, |s, i| s + at(i));
    }
    let h = n / 2 - n / 2 % 8;
    pairwise(p, st, h) + pairwise(p.offset(h as isize * st), st, n - h)
}
macro_rules! fold_float { ($($t:ident)*) => { $(
    impl Fold<$t, $t> for Sum {
        const INIT: $t = 0.0;
        #[inline(always)] fn one(a: $t, x: $t) -> $t { a + x }
        fn join(a: $t, b: $t) -> $t { a + b }
        const RAVEL: bool = true;
        #[inline(always)] unsafe fn run(a: $t, p: *const $t, st: isize, n: usize) -> $t {
            if n <= BLOCK { return a + pairwise(p, st, n); }
            (0..n.div_ceil(BLOCK)).fold(a, |a, c| a + pairwise(p.offset((c * BLOCK) as isize * st), st, BLOCK.min(n - c * BLOCK)))
        }
        unsafe fn long(a: $t, p: *const $t, st: isize, n: usize) -> $t {
            if n <= 1 << 17 { return Self::run(a, p, st, n); }
            let q = P(p);
            let q = &q;
            par::map(n.div_ceil(BLOCK), |c| pairwise(q.0.offset((c * BLOCK) as isize * st), st, BLOCK.min(n - c * BLOCK))).into_iter().fold(a, |a, x| a + x)
        }
    }
    impl Fold<$t, $t> for Prod {
        const INIT: $t = 1.0;
        #[inline(always)] fn one(a: $t, x: $t) -> $t { a * x }
        fn join(a: $t, b: $t) -> $t { a * b }
        unsafe fn run(a: $t, p: *const $t, st: isize, n: usize) -> $t { (0..n).fold(a, |a, i| a * *p.offset(i as isize * st)) }
        unsafe fn long(a: $t, p: *const $t, st: isize, n: usize) -> $t { Self::run(a, p, st, n) }
    }
    impl Fold<$t, $t> for Min {
        const INIT: $t = $t::INFINITY;
        #[inline(always)] fn one(a: $t, x: $t) -> $t { if a <= x || a.is_nan() { a } else { x } }
        fn join(a: $t, b: $t) -> $t { Self::one(a, b) }
    }
    impl Fold<$t, $t> for Max {
        const INIT: $t = $t::NEG_INFINITY;
        #[inline(always)] fn one(a: $t, x: $t) -> $t { if a >= x || a.is_nan() { a } else { x } }
        fn join(a: $t, b: $t) -> $t { Self::one(a, b) }
    }
)* } }
fold_float!(f32 f64);
macro_rules! fold_int { ($($t:ident $lo:expr, $hi:expr;)*) => { $(
    impl Fold<$t, i64> for Sum { const INIT: i64 = 0; #[inline(always)] fn one(a: i64, x: $t) -> i64 { a.wrapping_add(x as i64) } fn join(a: i64, b: i64) -> i64 { a.wrapping_add(b) } }
    impl Fold<$t, i64> for Prod { const INIT: i64 = 1; #[inline(always)] fn one(a: i64, x: $t) -> i64 { a.wrapping_mul(x as i64) } fn join(a: i64, b: i64) -> i64 { a.wrapping_mul(b) } }
    impl Fold<$t, $t> for Min { const INIT: $t = $hi; #[inline(always)] fn one(a: $t, x: $t) -> $t { a.min(x) } fn join(a: $t, b: $t) -> $t { a.min(b) } }
    impl Fold<$t, $t> for Max { const INIT: $t = $lo; #[inline(always)] fn one(a: $t, x: $t) -> $t { a.max(x) } fn join(a: $t, b: $t) -> $t { a.max(b) } }
)* } }
fold_int!(bool false, true; u8 0, u8::MAX; i32 i32::MIN, i32::MAX; u32 0, u32::MAX; i64 i64::MIN, i64::MAX;);
/// is any (or all) of n elements non-zero, stopping at the first block that settles it
unsafe fn settle<S: El>(any: bool, p: *const S, st: isize, n: usize) -> bool {
    let hit = |x: S| (x != S::default()) == any;
    for lo in (0..n).step_by(1024) {
        let m = (n - lo).min(1024);
        let found = if st == 1 { std::slice::from_raw_parts(p.add(lo), m).iter().fold(false, |f, &x| f | hit(x)) } else { (lo..lo + m).any(|i| hit(*p.offset(i as isize * st))) };
        if found { return any; }
    }
    !any
}
impl<S: El> Fold<S, bool> for Any { const INIT: bool = false; #[inline(always)] fn one(a: bool, x: S) -> bool { a | (x != S::default()) } fn join(a: bool, b: bool) -> bool { a | b } unsafe fn run(a: bool, p: *const S, st: isize, n: usize) -> bool { a || settle(true, p, st, n) } }
impl<S: El> Fold<S, bool> for All { const INIT: bool = true; #[inline(always)] fn one(a: bool, x: S) -> bool { a & (x != S::default()) } fn join(a: bool, b: bool) -> bool { a & b } unsafe fn run(a: bool, p: *const S, st: isize, n: usize) -> bool { a && settle(false, p, st, n) } }

/// a dimension of the loop: length, input stride, output stride (0 = reduced)
#[derive(Clone, Copy)]
struct D { n: usize, s: isize, o: isize, red: bool }

fn fold<F: Fold<S, A>, S: El, A: El>(a: &Array, red: &[bool], shape: &[usize]) -> Res<Array> {
    let mut out = Array::zeros(shape, A::DT)?;
    out.fresh_mut::<A>().fill(F::INIT);
    if a.size() == 0 { return Ok(out); }
    // longest input stride outermost, as numpy orders it; then merge neighbours that run on
    let mut ds: Vec<D> = (0..a.ndim()).filter(|&i| a.shape[i] > 1).map(|i| D { n: a.shape[i], s: a.strides[i], o: if red[i] { 0 } else { out.strides[i] }, red: red[i] }).collect();
    ds.sort_by_key(|d| std::cmp::Reverse(d.s.abs()));
    let mut m: Vec<D> = vec![];
    for d in ds { match m.last_mut() { Some(l) if l.red == d.red && l.s == d.s * d.n as isize && l.o == d.o * d.n as isize => *l = D { n: l.n * d.n, ..d }, _ => m.push(d) } }
    let (p, q) = (P(a.ptr::<S>() as *const S), Out(out.ptr::<A>()));
    match m.as_slice() {
        [] => unsafe { *q.0 = F::one(*q.0, *p.0) },
        [d] if d.red => unsafe { *q.0 = F::long(*q.0, p.0, d.s, d.n) },
        m => {
            let top = m[0];
            // outputs of different outermost positions are disjoint only when that dimension is kept
            let tasks = if top.red { 1 } else { (a.size() >> 16).clamp(1, top.n) };
            let (p, q) = (&p, &q);
            par::each(tasks, |t| {
                let (lo, hi) = (top.n * t / tasks, top.n * (t + 1) / tasks);
                unsafe { nest::<F, S, A>(&m[1..], D { n: hi - lo, ..top }, p.0.offset(lo as isize * top.s), q.0.offset(lo as isize * top.o)) }
            });
        }
    }
    Ok(out)
}
/// the elements in loop order, handed on in full blocks; the rest stays in buf
unsafe fn gather<S: El>(ds: &[D], p: *const S, buf: &mut Vec<S>, full: &mut dyn FnMut(&[S])) {
    for i in 0..ds[0].n as isize {
        let p = p.offset(i * ds[0].s);
        if ds.len() > 1 { gather(&ds[1..], p, buf, full); continue; }
        buf.push(*p);
        if buf.len() == BLOCK { full(buf); buf.clear(); }
    }
}
unsafe fn nest<F: Fold<S, A>, S: El, A: El>(rest: &[D], d: D, p: *const S, q: *mut A) {
    if F::RAVEL && d.red && !rest.is_empty() && rest.iter().all(|e| e.red) {
        let mut buf = Vec::with_capacity(BLOCK);
        gather(&[&[d], rest].concat(), p, &mut buf, &mut |b| *q = F::run(*q, b.as_ptr(), 1, b.len()));
        if !buf.is_empty() { *q = F::run(*q, buf.as_ptr(), 1, buf.len()); }
        return;
    }
    match rest {
        [] if d.red => *q = F::run(*q, p, d.s, d.n),
        [] => for i in 0..d.n as isize { let o = q.offset(i * d.o); *o = F::one(*o, *p.offset(i * d.s)); },
        // the two shapes every vector list meets: v.sum(axis=1) and v.sum(axis=0) with short rows
        [e] if e.red && !d.red && e.n <= 4 => for i in 0..d.n as isize {
            let (o, r) = (q.offset(i * d.o), p.offset(i * d.s));
            let mut a = *o;
            for k in 0..e.n as isize { a = F::one(a, *r.offset(k * e.s)); }
            *o = a;
        },
        [e] if d.red && !e.red && e.n <= 4 => {
            let mut a = [F::INIT; 4];
            for (k, a) in a[..e.n].iter_mut().enumerate() { *a = *q.offset(k as isize * e.o); }
            for i in 0..d.n as isize { let r = p.offset(i * d.s); for (k, a) in a[..e.n].iter_mut().enumerate() { *a = F::one(*a, *r.offset(k as isize * e.s)); } }
            for (k, a) in a[..e.n].iter().enumerate() { *q.offset(k as isize * e.o) = *a; }
        }
        [e] if d.red && e.s == 1 && e.o == 1 => for i in 0..d.n as isize {
            let (o, r) = (std::slice::from_raw_parts_mut(q, e.n), std::slice::from_raw_parts(p.offset(i * d.s), e.n));
            for (o, &x) in o.iter_mut().zip(r) { *o = F::one(*o, x); }
        },
        [e, rest @ ..] => for i in 0..d.n as isize { nest::<F, S, A>(rest, *e, p.offset(i * d.s), q.offset(i * d.o)) },
    }
}

/// which axes are reduced
fn mask(axes: Option<&[isize]>, n: usize) -> Res<Vec<bool>> {
    let mut m = vec![axes.is_none(); n];
    for &a in axes.unwrap_or(&[]) { let i = norm_axis(a, n)?; if m[i] { bail!("ValueError: duplicate value in 'axis'") } m[i] = true; }
    Ok(m)
}
fn drop_dims(a: Array, red: &[bool], keep: bool) -> Array {
    if keep { return a; }
    let ix: Vec<usize> = (0..red.len()).filter(|&i| !red[i]).collect();
    a.view(a.off, ix.iter().map(|&i| a.shape[i]).collect(), ix.iter().map(|&i| a.strides[i]).collect())
}
/// A cumulative operation along one lane
fn scan<S: El, A: El + Arith2>(a: &Array, axis: usize, mul: bool) -> Res<Array> {
    along::<S, A>(a, axis, a.shape[axis], &|x, o| {
        let Some(first) = x.first() else { return };
        let mut s: A = first.to(); // not 0 + first, which would lose the sign of -0.0
        o[0] = s;
        for (o, &x) in o[1..].iter_mut().zip(&x[1..]) { s = if mul { s.times(x.to()) } else { s.plus(x.to()) }; *o = s; }
    })
}
trait Arith2 { fn plus(self, b: Self) -> Self; fn times(self, b: Self) -> Self; }
impl Arith2 for f32 { fn plus(self, b: f32) -> f32 { self + b } fn times(self, b: f32) -> f32 { self * b } }
impl Arith2 for f64 { fn plus(self, b: f64) -> f64 { self + b } fn times(self, b: f64) -> f64 { self * b } }
impl Arith2 for i64 { fn plus(self, b: i64) -> i64 { self.wrapping_add(b) } fn times(self, b: i64) -> i64 { self.wrapping_mul(b) } }

impl Array {
    /// Any reduction over some axes (None = all). Integer sums and products are int64.
    pub fn reduce(&self, op: Red, axes: Option<&[isize]>, keepdims: bool) -> Res<Array> {
        let red = mask(axes, self.ndim())?;
        let shape: Vec<usize> = self.shape.iter().zip(&red).map(|(&n, &r)| if r { 1 } else { n }).collect();
        if matches!(op, Red::Min | Red::Max) && self.shape.iter().zip(&red).any(|(&n, &r)| r && n == 0) { bail!("ValueError: zero-size array to reduction operation {op:?} which has no identity; pass initial=") }
        let s = &shape;
        let out = match op {
            Red::Any => by_dt!(self.dt, T => fold::<Any, T, bool>(self, &red, s)),
            Red::All => by_dt!(self.dt, T => fold::<All, T, bool>(self, &red, s)),
            Red::Min => by_dt!(self.dt, T => fold::<Min, T, T>(self, &red, s)),
            Red::Max => by_dt!(self.dt, T => fold::<Max, T, T>(self, &red, s)),
            _ => {
                macro_rules! acc { ($($d:ident $t:ty, $a:ty;)*) => { match self.dt { $(DType::$d => if op == Red::Sum { fold::<Sum, $t, $a>(self, &red, s) } else { fold::<Prod, $t, $a>(self, &red, s) },)* } } }
                acc!(Bool bool, i64; U8 u8, i64; I32 i32, i64; U32 u32, i64; I64 i64, i64; F32 f32, f32; F64 f64, f64;)
            }
        }?;
        Ok(drop_dims(out, &red, keepdims))
    }
    pub fn sum(&self, axes: Option<&[isize]>, keepdims: bool) -> Res<Array> { self.reduce(Red::Sum, axes, keepdims) }
    pub fn prod(&self, axes: Option<&[isize]>, keepdims: bool) -> Res<Array> { self.reduce(Red::Prod, axes, keepdims) }
    /// NaN wins, as in numpy. For `initial=x` combine the result with `binary(Bin::Min, r, x)`, see [`Array::min_initial`].
    pub fn min(&self, axes: Option<&[isize]>, keepdims: bool) -> Res<Array> { self.reduce(Red::Min, axes, keepdims) }
    pub fn max(&self, axes: Option<&[isize]>, keepdims: bool) -> Res<Array> { self.reduce(Red::Max, axes, keepdims) }
    /// `a.min(axis, initial=x)`; also works on empty arrays.
    pub fn min_initial(&self, axes: Option<&[isize]>, keepdims: bool, initial: Scalar) -> Res<Array> { self.extreme(Red::Min, Bin::Min, axes, keepdims, initial) }
    /// `a.max(axis, initial=x)`; also works on empty arrays.
    pub fn max_initial(&self, axes: Option<&[isize]>, keepdims: bool, initial: Scalar) -> Res<Array> { self.extreme(Red::Max, Bin::Max, axes, keepdims, initial) }
    fn extreme(&self, r: Red, b: Bin, axes: Option<&[isize]>, keep: bool, x: Scalar) -> Res<Array> {
        let x = Operand::Py(x).array_as(self.dt)?;
        if self.size() > 0 { return binary(b, &self.reduce(r, axes, keep)?, &x); }
        let t = self.sum(axes, keep)?.astype(self.dt)?;
        t.assign(&x)?;
        Ok(t)
    }
    pub fn any(&self, axes: Option<&[isize]>, keepdims: bool) -> Res<Array> { self.reduce(Red::Any, axes, keepdims) }
    pub fn all(&self, axes: Option<&[isize]>, keepdims: bool) -> Res<Array> { self.reduce(Red::All, axes, keepdims) }
    /// Integers average in f64, f32 stays f32.
    pub fn mean(&self, axes: Option<&[isize]>, keepdims: bool) -> Res<Array> {
        let a = if self.dt.is_float() { self.clone() } else { self.astype(DType::F64)? };
        let s = a.sum(axes, keepdims)?;
        binary_out(Bin::Div, &s, (self.size() / s.size().max(1)) as f64, &s)?;
        Ok(s)
    }
    pub fn var(&self, axes: Option<&[isize]>, ddof: usize, keepdims: bool) -> Res<Array> {
        let m = self.mean(axes, true)?;
        let d = binary(Bin::Sub, self, &m)?;
        binary_out(Bin::Mul, &d, &d, &d)?;
        let s = d.sum(axes, keepdims)?;
        binary_out(Bin::Div, &s, (self.size() / s.size().max(1)).saturating_sub(ddof) as f64, &s)?;
        Ok(s)
    }
    pub fn std(&self, axes: Option<&[isize]>, ddof: usize, keepdims: bool) -> Res<Array> { unary(Un::Sqrt, &self.var(axes, ddof, keepdims)?) }
    /// max - min.
    pub fn ptp(&self, axes: Option<&[isize]>, keepdims: bool) -> Res<Array> { binary(Bin::Sub, &self.max(axes, keepdims)?, &self.min(axes, keepdims)?) }
    /// Number of non-zero elements.
    pub fn count_nonzero(&self) -> usize {
        let b = if self.dt == DType::Bool { Ok(self.clone()) } else { binary(Bin::Ne, self, 0) };
        b.and_then(|b| b.sum(None, false)).and_then(|s| s.item()).map_or(0, |s| s.f64() as usize)
    }
    /// Running sum along an axis (None = flattened).
    pub fn cumsum(&self, axis: Option<isize>) -> Res<Array> { self.scan(axis, false) }
    pub fn cumprod(&self, axis: Option<isize>) -> Res<Array> { self.scan(axis, true) }
    fn scan(&self, axis: Option<isize>, mul: bool) -> Res<Array> {
        let (a, ax) = self.on_axis(axis)?;
        match self.dt { DType::F32 => scan::<f32, f32>(&a, ax, mul), DType::F64 => scan::<f64, f64>(&a, ax, mul), d => by_dt!(d, T => scan::<T, i64>(&a, ax, mul)) }
    }
    /// axis=None means the flattened array
    pub(crate) fn on_axis(&self, axis: Option<isize>) -> Res<(Array, usize)> {
        Ok(match axis { None => (self.ravel(), 0), Some(x) => (self.clone(), norm_axis(x, self.ndim())?) })
    }
    /// Index of the first largest element (or first NaN), int64.
    pub fn argmax(&self, axis: Option<isize>, keepdims: bool) -> Res<Array> { self.arg(axis, keepdims, true) }
    pub fn argmin(&self, axis: Option<isize>, keepdims: bool) -> Res<Array> { self.arg(axis, keepdims, false) }
    fn arg(&self, axis: Option<isize>, keep: bool, max: bool) -> Res<Array> {
        let (a, ax) = self.on_axis(axis)?;
        if a.shape[ax] == 0 { bail!("ValueError: attempt to get {} of an empty sequence", if max { "argmax" } else { "argmin" }) }
        let r = by_dt!(a.dt, T => along::<T, i64>(&a, ax, 1, &|x, o| {
            #[allow(clippy::eq_op)] // x != x is the NaN test for any element type
            let better = |v: T, b: T| if max { v > b || v != v } else { v < b || v != v };
            // the search inside a block runs only when something in it wins
            let (mut b, mut at) = (x[0], 0);
            for (k, c) in x.chunks(256).enumerate() {
                #[allow(clippy::eq_op)]
                if b != b { break; }
                if c.iter().fold(false, |hit, &v| hit | better(v, b)) { for (i, &v) in c.iter().enumerate() { if better(v, b) { (b, at) = (v, k * 256 + i); if v.partial_cmp(&v).is_none() { break; } } } }
            }
            o[0] = at as i64;
        }))?;
        match (axis, keep) { (_, false) => r.squeeze(Some(ax as isize)), (None, true) => r.reshape(&vec![1; self.ndim()]), _ => Ok(r) }
    }
}
