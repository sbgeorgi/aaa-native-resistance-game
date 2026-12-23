//! The loop machinery. Every elementwise operation walks its operands in blocks of flat C-order positions. An operand that is
//! contiguous and of the right type is used in place; anything else (strided, broadcast, other dtype) is gathered into a small
//! buffer first. So kernels only ever see contiguous slices, which the compiler vectorises.
use crate::*;
use base::par;
use std::mem::MaybeUninit;

/// Block length: fits L1 three times over and is a multiple of 2, 3 and 4, so blocks start on a row of small vectors
pub const B: usize = 1536;
/// elements per parallel task for cheap (one instruction) and for costly (sin, pow) kernels
pub const CHEAP: usize = 48 * B;
pub const COSTLY: usize = 4 * B;

/// One operand seen as a flat C-order sequence of the iteration shape
pub struct Lane { p: *mut u8, dt: DType, dims: Vec<(usize, isize)> }
// tasks touch disjoint flat ranges, and callers never run two loops on one buffer at once (Array is not Send)
unsafe impl Sync for Lane {}

type Tmp<T> = [MaybeUninit<T>; B];
fn tmp<T>() -> Tmp<T> { [const { MaybeUninit::uninit() }; B] }

impl Lane {
    /// `a` must already have the iteration shape (use broadcast_to)
    pub fn new(a: &Array) -> Lane {
        let mut dims: Vec<(usize, isize)> = Vec::with_capacity(a.ndim());
        for (&n, &s) in a.shape.iter().zip(&a.strides) {
            if n == 1 { continue; }
            match dims.last_mut() { Some(d) if d.1 == s * n as isize => *d = (d.0 * n, s), _ => dims.push((n, s)) }
        }
        if dims.is_empty() { dims.push((1, 1)); }
        Lane { p: a.ptr(), dt: a.dt, dims }
    }
    fn base<T>(&self) -> *mut T { self.p as *mut T }
    fn direct<T: El>(&self) -> bool { self.dt == T::DT && self.dims.len() == 1 && self.dims[0].1 == 1 }
    /// calls f(element offset, stride, count) for each straight run covering positions at..at+n
    #[inline(always)]
    fn runs(&self, at: usize, n: usize, mut f: impl FnMut(isize, isize, usize)) {
        let (&(len, st), outer) = self.dims.split_last().unwrap();
        let (mut idx, mut r, mut i, mut off, mut left) = ([0usize; MAX_NDIM], at / len, at % len, 0isize, n);
        for (d, &(l, s)) in outer.iter().enumerate().rev() { idx[d] = r % l; r /= l; off += idx[d] as isize * s; }
        while left > 0 {
            let m = left.min(len - i);
            f(off + i as isize * st, st, m);
            left -= m;
            i = 0;
            for (d, &(l, s)) in outer.iter().enumerate().rev() {
                idx[d] += 1;
                off += s;
                if idx[d] < l { break; }
                off -= l as isize * s;
                idx[d] = 0;
            }
        }
    }
    /// converts positions at..at+n into out[0..n]; safe as long as at + n is within the iteration and out holds n
    unsafe fn gather<T: El>(&self, at: usize, n: usize, out: *mut T) {
        if n == 0 { return; }
        by_dt!(self.dt, S => {
            let p = self.p as *const S;
            if let [(rows, rs), (k @ 2..=4, st)] = self.dims[..] {
                // (n, 3) with (3,) or (n, 1): the usual vector-list shapes, too short for the general run loop
                if at % k == 0 && n % k == 0 {
                    let q = p.offset((at / k % rows) as isize * rs);
                    return match k { 2 => small::<S, T, 2>(q, rs, st, n / k, out), 3 => small::<S, T, 3>(q, rs, st, n / k, out), _ => small::<S, T, 4>(q, rs, st, n / k, out) };
                }
            }
            let mut o = out;
            self.runs(at, n, |off, st, m| {
                let q = p.offset(off);
                match st {
                    1 => { for i in 0..m { *o.add(i) = (*q.add(i)).to(); } }
                    0 => { let v = (*q).to::<T>(); for i in 0..m { *o.add(i) = v; } }
                    _ => { for i in 0..m { *o.add(i) = (*q.offset(i as isize * st)).to(); } }
                }
                o = o.add(m);
            });
        })
    }
    #[inline(always)]
    unsafe fn read<'a, T: El>(&'a self, at: usize, n: usize, t: &'a mut Tmp<T>) -> &'a [T] {
        if self.direct::<T>() { return std::slice::from_raw_parts((self.p as *const T).add(at), n); }
        // a constant stays in the buffer from the first block on (blocks only get shorter)
        self.gather(at, n, t.as_mut_ptr() as *mut T);
        std::slice::from_raw_parts(t.as_ptr() as *const T, n)
    }
    /// stores v at positions at..
    pub unsafe fn write<T: El>(&self, at: usize, v: &[T]) {
        by_dt!(self.dt, D => {
            let p = self.p as *mut D;
            let mut k = 0;
            self.runs(at, v.len(), |off, st, m| {
                let (q, s) = (p.offset(off), &v[k..k + m]);
                if st == 1 { for (i, x) in s.iter().enumerate() { *q.add(i) = x.to(); } } else { for (i, x) in s.iter().enumerate() { *q.offset(i as isize * st) = x.to(); } }
                k += m;
            });
        })
    }
    /// runs `f` on the output positions at..at+n: in place when possible, else on a buffer stored afterwards
    #[inline(always)]
    unsafe fn emit<T: El>(&self, at: usize, n: usize, alias: bool, f: impl FnOnce(&mut [T])) {
        if !alias && self.direct::<T>() { return f(std::slice::from_raw_parts_mut((self.p as *mut T).add(at), n)); }
        let mut t = tmp::<T>();
        for x in &mut t[..n] { x.write(T::default()); }
        let s = std::slice::from_raw_parts_mut(t.as_mut_ptr() as *mut T, n);
        f(s);
        self.write(at, s);
    }
}
#[inline(always)]
unsafe fn small<S: El, T: El, const K: usize>(mut q: *const S, rs: isize, st: isize, rows: usize, mut o: *mut T) {
    for _ in 0..rows {
        for i in 0..K { *o.add(i) = (*q.offset(i as isize * st)).to(); }
        q = q.offset(rs);
        o = o.add(K);
    }
}

/// f(start, len) over 0..n in blocks, split into parallel tasks of `grain` elements (a multiple of B)
fn blocks(n: usize, grain: usize, f: impl Fn(std::ops::Range<usize>) + Sync) {
    if n <= grain { return f(0..n); }
    par::each(n.div_ceil(grain), |c| f(c * grain..((c + 1) * grain).min(n)));
}
fn steps(r: std::ops::Range<usize>) -> impl Iterator<Item = (usize, usize)> { r.clone().step_by(B).map(move |a| (a, B.min(r.end - a))) }

/// Arrays for a loop into `out`: inputs stretched to its shape, copied first if they partly overlap it.
/// The flag says an input is `out` itself, so results go through a buffer.
fn setup(ins: &[&Array], out: &Array) -> (Vec<Array>, bool) {
    let mut alias = false;
    let v = ins.iter().map(|a| {
        let a = a.broadcast_to(&out.shape).expect("shapes were checked");
        if !a.may_share_memory(out) { return a; }
        if a.off == out.off && a.shape.iter().zip(&a.strides).zip(&out.strides).all(|((&n, s), t)| n == 1 || s == t) { alias = true; a } else { a.copy() }
    }).collect();
    (v, alias)
}
/// out = f(a), elementwise
pub fn map1<A: El, O: El>(a: &Array, out: &Array, grain: usize, f: &(dyn Fn(&[A], &mut [O]) + Sync)) {
    let (v, alias) = setup(&[a], out);
    let (x, o) = (Lane::new(&v[0]), Lane::new(out));
    blocks(out.size(), grain, |r| { let mut t = tmp(); for (at, n) in steps(r) { unsafe { let x = x.read(at, n, &mut t); o.emit(at, n, alias, |o| f(x, o)); } } });
}
/// out = f(a, b), elementwise with broadcasting
pub fn map2<A: El, C: El, O: El>(a: &Array, b: &Array, out: &Array, grain: usize, f: &(dyn Fn(&[A], &[C], &mut [O]) + Sync)) {
    let (v, alias) = setup(&[a, b], out);
    let (x, y, o) = (Lane::new(&v[0]), Lane::new(&v[1]), Lane::new(out));
    // writing with gaps goes through a buffer and costs several times more per element
    let grain = if o.direct::<O>() { grain } else { grain / 3 };
    blocks(out.size(), grain, |r| {
        let (mut t, mut u) = (tmp(), tmp());
        for (at, n) in steps(r) { unsafe { let (x, y) = (x.read(at, n, &mut t), y.read(at, n, &mut u)); o.emit(at, n, alias, |o| f(x, y, o)); } }
    });
}
/// out = c ? a : b
pub fn select<T: El>(c: &Array, a: &Array, b: &Array, out: &Array) {
    let (v, alias) = setup(&[c, a, b], out);
    let (c, x, y, o) = (Lane::new(&v[0]), Lane::new(&v[1]), Lane::new(&v[2]), Lane::new(out));
    blocks(out.size(), CHEAP, |r| {
        let (mut s, mut t, mut u) = (tmp::<bool>(), tmp::<T>(), tmp::<T>());
        for (at, n) in steps(r) {
            unsafe {
                let (c, x, y) = (c.read(at, n, &mut s), x.read(at, n, &mut t), y.read(at, n, &mut u));
                o.emit(at, n, alias, |o: &mut [T]| for (((o, &c), &x), &y) in o.iter_mut().zip(c).zip(x).zip(y) { *o = if c { x } else { y } });
            }
        }
    });
}
/// dst[...] = src; src has dst's shape and does not overlap it
pub fn copy(dst: &Array, src: &Array) {
    let (d, s) = (Lane::new(dst), Lane::new(src));
    by_dt!(dst.dt, T => blocks(dst.size(), CHEAP, |r| unsafe {
        if d.direct::<T>() { return s.gather(r.start, r.len(), d.base::<T>().add(r.start)); }
        let mut t = tmp::<T>();
        for (at, n) in steps(r) { d.write(at, s.read(at, n, &mut t)); }
    }))
}
pub fn read_all<T: El>(a: &Array, v: &mut [T]) {
    let s = Lane::new(a);
    let grain = CHEAP;
    par::chunks(v, grain, |c, o| unsafe { s.gather(c * grain, o.len(), o.as_mut_ptr()) });
}
/// Runs f(lane, out) on every 1-d lane along `axis`; the output lane has `m` elements. Lanes run in parallel.
pub fn along<S: El, O: El>(a: &Array, axis: usize, m: usize, f: &(dyn Fn(&[S], &mut [O]) + Sync)) -> Res<Array> {
    let n = a.shape[axis];
    let mut shape = a.shape.clone();
    shape[axis] = m;
    let out = Array::zeros(&shape, O::DT)?;
    let (av, ov) = (a.moveaxis(axis as isize, -1)?, out.moveaxis(axis as isize, -1)?);
    let lanes: usize = ov.shape[..ov.ndim() - 1].iter().product();
    if lanes == 0 || m == 0 { return Ok(out); }
    let (s, d) = (Lane::new(&av), Lane::new(&ov));
    let per = (COSTLY / n.max(1)).max(1);
    let run = |c: usize| unsafe {
        let (mut x, mut y) = (vec![S::default(); if s.direct::<S>() { 0 } else { n }], vec![O::default(); if d.direct::<O>() { 0 } else { m }]);
        for l in c * per..((c + 1) * per).min(lanes) {
            let i: &[S] = if s.direct::<S>() { std::slice::from_raw_parts(s.base::<S>().add(l * n), n) } else { if n > 0 { s.gather(l * n, n, x.as_mut_ptr()); } &x };
            if d.direct::<O>() { f(i, std::slice::from_raw_parts_mut(d.base::<O>().add(l * m), m)); } else { f(i, &mut y); d.write(l * m, &y); }
        }
    };
    let tasks = lanes.div_ceil(per);
    if tasks == 1 { run(0) } else { par::each(tasks, run) }
    Ok(out)
}
