//! Subscripts: `a[key]` and `a[key] = v`. Integers, slices, None and `...` give views; index and mask arrays give copies.
use crate::*;
use base::par;
use std::rc::Rc;

/// One entry of a subscript.
#[derive(Clone)]
pub enum Ix {
    Int(i64),
    /// start, stop, step
    Slice(Option<i64>, Option<i64>, Option<i64>),
    /// `None` / `np.newaxis`
    New,
    Ellipsis,
    /// index array (any integer dtype) or bool mask
    Arr(Array),
}
impl Ix {
    /// `:`
    pub const ALL: Ix = Ix::Slice(None, None, None);
}
/// Python's `slice.indices` as (start, count, step).
pub fn slice_range(start: Option<i64>, stop: Option<i64>, step: Option<i64>, n: usize) -> Res<(i64, usize, i64)> {
    let (n, st) = (n as i64, step.unwrap_or(1));
    if st == 0 { bail!("ValueError: slice step cannot be zero") }
    let (lo, hi) = if st < 0 { (-1, n - 1) } else { (0, n) };
    let fix = |x: Option<i64>, d: i64| x.map_or(d, |x| if x < 0 { x.saturating_add(n) } else { x }.clamp(lo, hi));
    let (a, b) = if st < 0 { (fix(start, hi), fix(stop, lo)) } else { (fix(start, lo), fix(stop, hi)) };
    let c = if st < 0 { if a > b { (a - b - 1) / st.saturating_neg() + 1 } else { 0 } } else if a < b { (b - a - 1) / st + 1 } else { 0 };
    Ok((a, c as usize, if c <= 1 { 1 } else { st }))
}

/// where a fancy subscript points
struct Fancy { sub: Array, offs: Offs, m_shape: Vec<usize>, at: usize }
/// element offsets: computed, or an index array that already holds them
enum Offs { Own(Vec<isize>), Same(Array) }
impl std::ops::Deref for Offs {
    type Target = [isize];
    // i64 and isize are the same on every target base::simd builds for; fancy() took only a contiguous int64 array the write cannot touch
    fn deref(&self) -> &[isize] { match self { Offs::Own(v) => v, Offs::Same(a) => unsafe { std::slice::from_raw_parts(a.ptr(), a.size()) } } }
}

/// runs $e with T bound to an unsigned type of the element's size
macro_rules! by_size { ($dt:expr, $T:ident => $e:expr) => { match $dt.size() { 1 => { type $T = u8; $e } 4 => { type $T = u32; $e } _ => { type $T = u64; $e } } } }

impl Array {
    fn too_many(&self, n: usize) -> Error { Error(format!("IndexError: too many indices for array: array is {}-dimensional, but {n} were indexed", self.ndim())) }

    /// Applies the basic parts; returns the view and, for each array index, the view axis it selects on.
    fn basic(&self, ix: &[Ix]) -> Res<(Array, Vec<(usize, Array)>, bool)> {
        let fancy = ix.iter().any(|i| matches!(i, Ix::Arr(_)));
        let used: usize = ix.iter().map(|i| match i { Ix::Int(_) | Ix::Slice(..) => 1, Ix::Arr(a) if a.dt == DType::Bool => a.ndim(), Ix::Arr(_) => 1, _ => 0 }).sum();
        if used > self.ndim() { return Err(self.too_many(used)); }
        if ix.iter().filter(|i| matches!(i, Ix::Ellipsis)).count() > 1 { bail!("IndexError: an index can only have a single ellipsis ('...')") }
        let (mut off, mut shape, mut st, mut ax) = (self.off, vec![], vec![], 0);
        let mut adv: Vec<(usize, Array)> = vec![];
        let (mut groups, mut open) = (0, false); // runs of adjacent array indices
        for i in ix {
            let is_adv = matches!(i, Ix::Arr(_)) || fancy && matches!(i, Ix::Int(_));
            if is_adv && !open { groups += 1; }
            open = is_adv;
            match i {
                Ix::Int(k) if !fancy => {
                    let n = self.shape[ax] as i64;
                    if *k < -n || *k >= n { bail!("IndexError: index {k} is out of bounds for axis {ax} with size {n}") }
                    off += (if *k < 0 { k + n } else { *k }) as isize * self.strides[ax];
                    ax += 1;
                }
                Ix::Slice(a, b, c) => {
                    let (a, n, c) = slice_range(*a, *b, *c, self.shape[ax])?;
                    if n > 0 { off += a as isize * self.strides[ax]; }
                    shape.push(n);
                    st.push(self.strides[ax].wrapping_mul(c as isize));
                    ax += 1;
                }
                Ix::New => { shape.push(1); st.push(0); }
                Ix::Ellipsis => for _ in 0..self.ndim() - used { shape.push(self.shape[ax]); st.push(self.strides[ax]); ax += 1; },
                Ix::Int(_) | Ix::Arr(_) => {
                    let list = match i {
                        Ix::Int(k) => vec![Array::scalar(*k)],
                        Ix::Arr(a) if a.dt == DType::Bool => {
                            if a.shape[..] != self.shape[ax..ax + a.ndim()] { bail!("IndexError: boolean index did not match indexed array: mask shape {} but the indexed axes have shape {}", tup(&a.shape), tup(&self.shape[ax..ax + a.ndim()])) }
                            if a.ndim() == 0 { bail!("IndexError: a single bool cannot index an array here; use a mask array") }
                            nonzero(a)?
                        }
                        Ix::Arr(a) if a.dt.is_float() && a.size() > 0 => bail!("IndexError: arrays used as indices must be of integer (or boolean) type, not {}; add .astype(int)", a.dt.name()),
                        Ix::Arr(a) => vec![a.clone()],
                        _ => unreachable!(),
                    };
                    for a in list { adv.push((shape.len(), a)); shape.push(self.shape[ax]); st.push(self.strides[ax]); ax += 1; }
                }
            }
        }
        shape.extend(&self.shape[ax..]);
        st.extend(&self.strides[ax..]);
        if shape.len() > MAX_NDIM { bail!("IndexError: number of dimensions must be within [0, {MAX_NDIM}]") }
        Ok((self.view(off, shape, st), adv, groups > 1))
    }
    fn fancy(&self, v: Array, adv: Vec<(usize, Array)>, split: bool) -> Res<Fancy> {
        let m_shape = adv.iter().try_fold(vec![], |s, (_, a)| broadcast_shape(&s, &a.shape))
            .map_err(|_| Error(format!("IndexError: shape mismatch: indexing arrays could not be broadcast together with shapes {}", adv.iter().map(|a| tup(&a.1.shape)).collect::<Vec<_>>().join(" "))))?;
        let keep: Vec<usize> = (0..v.ndim()).filter(|i| adv.iter().all(|a| a.0 != *i)).collect();
        let sub = v.view(v.off, keep.iter().map(|&i| v.shape[i]).collect(), keep.iter().map(|&i| v.strides[i]).collect());
        // separated array indices put their dimensions first, adjacent ones stay in place
        let at = if split { 0 } else { adv[0].0 };
        if let [(axis, a)] = &adv[..] {
            if a.dt == DType::I64 && v.strides[*axis] == 1 && a.is_contiguous() && !Rc::ptr_eq(&a.buf, &v.buf) {
                let n = v.shape[*axis] as i64;
                if a.values::<i64>().iter().fold(true, |ok, &k| ok & (k >= 0) & (k < n)) { return Ok(Fancy { sub, offs: Offs::Same(a.clone()), m_shape, at }); }
            }
        }
        let mut offs: Vec<isize> = vec![];
        let fits = m_shape.iter().try_fold(1usize, |n, &d| n.checked_mul(d)).is_some_and(|n| offs.try_reserve_exact(n).map(|_| offs.resize(n, 0)).is_ok());
        if !fits { bail!("MemoryError: index arrays that broadcast to shape {} select too many elements", tup(&m_shape)) }
        for (axis, a) in &adv {
            let (n, st) = (v.shape[*axis] as i64, v.strides[*axis]);
            // a plain integer is checked even when the arrays beside it are empty
            let ix = if a.ndim() == 0 && offs.is_empty() { a.clone() } else { a.broadcast_to(&m_shape)? };
            let ix = ix.values::<i64>();
            let mut ok = true;
            if offs.is_empty() { ok = ix.iter().all(|&k| k >= -n && k < n); }
            for (o, &k) in offs.iter_mut().zip(ix.iter()) { ok &= k >= -n && k < n; *o = o.wrapping_add((if k < 0 { k.wrapping_add(n) } else { k } as isize).wrapping_mul(st)); }
            if !ok { let k = ix.iter().find(|&&k| k < -n || k >= n).unwrap(); bail!("IndexError: index {k} is out of bounds for axis {axis} with size {n}") }
        }
        Ok(Fancy { sub, offs: Offs::Own(offs), m_shape, at })
    }
    /// `a[key]`: a view for ints, slices, None and `...`; a copy when an index or mask array is involved.
    pub fn get(&self, ix: &[Ix]) -> Res<Array> {
        if let [Ix::Arr(m)] = ix {
            // a[mask] over all axes: squeeze the values together without an index list
            if m.dt == DType::Bool && m.ndim() > 0 && m.shape == self.shape {
                let m = m.values::<bool>();
                let n = m.iter().filter(|&&x| x).count();
                let mut out = Array::zeros(&[n], self.dt)?;
                by_dt!(self.dt, T => {
                    let (x, o) = (self.values::<T>(), out.fresh_mut::<T>());
                    let (mut i, mut k) = (0, 0);
                    while k < n { o[k] = x[i]; k += m[i] as usize; i += 1; }
                });
                return Ok(out);
            }
        }
        let (v, adv, split) = self.basic(ix)?;
        if adv.is_empty() { return Ok(v); }
        let f = self.fancy(v, adv, split)?;
        let out = Array::zeros(&f.shape(), self.dt)?;
        f.transfer(&out, false);
        Ok(out)
    }
    /// `a[key] = value`, seen by every view. With repeated indices the last value wins.
    pub fn set<'a>(&self, ix: &[Ix], value: impl Into<Operand<'a>>) -> Res<()> {
        self.check_write()?;
        let (v, adv, split) = self.basic(ix)?;
        if adv.is_empty() { return v.assign(value); }
        let val = value.into().array_as(self.dt)?;
        if let ([Ix::Arr(m)], 0) = (ix, val.ndim()) {
            // a[mask] = number
            if m.dt == DType::Bool && m.shape == self.shape { by_dt!(self.dt, T => iter::select::<T>(m, &val, self, self)); return Ok(()); }
        }
        let f = self.fancy(v, adv, split)?;
        let val = val.broadcast_into(&f.shape())?;
        f.transfer(&if val.may_share_memory(self) { val.copy() } else { val }, true);
        Ok(())
    }
    /// `np.add.at(a, key, value)`: adds with repeats counted, in index order.
    pub fn add_at<'a>(&self, ix: &[Ix], value: impl Into<Operand<'a>>) -> Res<()> {
        self.check_write()?;
        let (v, adv, split) = self.basic(ix)?;
        let val = value.into().array_as(self.dt)?;
        if adv.is_empty() { return binary_out(Bin::Add, &v, &val.broadcast_into(&v.shape)?, &v); }
        let f = self.fancy(v, adv, split)?;
        // the values with the index dimensions first, so there is one block of the array per index
        let (at, k) = (f.at as isize, f.m_shape.len() as isize);
        let order: Vec<isize> = (at..at + k).chain(0..at).chain(at + k..k + f.sub.ndim() as isize).collect();
        let val = val.broadcast_into(&f.shape())?.transpose(Some(&order))?;
        let val = if val.may_share_memory(self) || !val.is_contiguous() { val.copy() } else { val };
        let mut block = vec![0isize];
        for (&n, &s) in f.sub.shape.iter().zip(&f.sub.strides) { block = block.iter().flat_map(|&b| (0..n as isize).map(move |i| b + i * s)).collect(); }
        by_dt!(self.dt, T => {
            let (p, mut v) = (f.sub.ptr::<T>(), val.ptr::<T>());
            // in range: fancy() checked every offset, and val holds one value for each pair
            for &o in f.offs.iter() { for &b in &block { unsafe {
                let (c, x) = (p.offset(o + b), *v);
                *c = if T::DT.is_float() { T::of_f((*c).f() + x.f()) } else { T::of_i((*c).i().wrapping_add(x.i())) };
                v = v.add(1);
            } } }
        });
        Ok(())
    }
}

impl Fancy {
    fn shape(&self) -> Vec<usize> { [&self.sub.shape[..self.at], &self.m_shape, &self.sub.shape[self.at..]].concat() }
    /// copies between the selected elements and `r` (which has the result's shape); set = into the selection
    fn transfer(&self, r: &Array, set: bool) {
        if r.size() == 0 { return; }
        let (at, k) = (self.at, self.m_shape.len());
        let mstr = &r.strides[at..at + k];
        // the m dimensions of r as one run, or go through a compact copy
        let run = (0..k).filter(|&i| self.m_shape[i] != 1).collect::<Vec<_>>();
        if run.windows(2).any(|w| mstr[w[0]] != mstr[w[1]] * self.m_shape[w[1]] as isize) { return self.transfer(&r.copy(), set); }
        let rm = run.last().map_or(0, |&i| mstr[i]);
        // what is left per selected index: dims with their stride in the array and in r
        let rest: Vec<(usize, isize, isize)> = (0..self.sub.ndim()).map(|i| (self.sub.shape[i], self.sub.strides[i], r.strides[if i < at { i } else { i + k }])).filter(|d| d.0 != 1).collect();
        let block: usize = rest.iter().map(|d| d.0).product();
        let offs = &self.offs[..];
        by_size!(r.dt, T => {
            struct Ptrs(*mut T, *mut T);
            unsafe impl Sync for Ptrs {} // reads may overlap; parallel writes go to distinct positions of a fresh result
            let p = Ptrs(self.sub.ptr(), r.ptr());
            let p = &p;
            let go = |lo: usize, hi: usize| unsafe {
                if rest.is_empty() { // single elements
                    for (m, &o) in offs[lo..hi].iter().enumerate() { let (a, b) = (p.0.offset(o), p.1.offset((lo + m) as isize * rm)); if set { *a = *b } else { *b = *a } }
                    return;
                }
                for (m, &o) in offs[lo..hi].iter().enumerate() {
                    let (a, b) = (p.0.offset(o), p.1.offset((lo + m) as isize * rm));
                    if set { nest(&rest, b, a, true) } else { nest(&rest, a, b, false) }
                }
            };
            let per = (1usize << 15).div_ceil(block);
            if set || offs.len() <= per { go(0, offs.len()) } else { par::each(offs.len().div_ceil(per), |c| go(c * per, ((c + 1) * per).min(offs.len()))) }
        })
    }
}
/// copies one block; rest holds (n, stride in the array, stride in r), rev = the source is r
#[inline(always)]
unsafe fn nest<T: Copy>(rest: &[(usize, isize, isize)], src: *const T, dst: *mut T, rev: bool) {
    match *rest {
        [] => *dst = *src,
        [(n, a, r)] => { let (s, d) = if rev { (r, a) } else { (a, r) }; for i in 0..n as isize { *dst.offset(i * d) = *src.offset(i * s); } }
        _ => nest_deep(rest, src, dst, rev),
    }
}
unsafe fn nest_deep<T: Copy>(rest: &[(usize, isize, isize)], src: *const T, dst: *mut T, rev: bool) {
    let (n, a, r) = rest[0];
    let (s, d) = if rev { (r, a) } else { (a, r) };
    for i in 0..n as isize { nest(&rest[1..], src.offset(i * s), dst.offset(i * d), rev); }
}

/// `np.nonzero(a)`: one int64 index array per axis.
pub fn nonzero(a: &Array) -> Res<Vec<Array>> {
    if a.ndim() == 0 { bail!("ValueError: Calling nonzero on 0d arrays is not allowed. Use np.atleast_1d(scalar).nonzero() instead") }
    let flat = flatnonzero(a)?;
    if a.ndim() == 1 { return Ok(vec![flat]); }
    unravel_index(&flat, &a.shape)
}
/// `np.flatnonzero(a)`.
pub fn flatnonzero(a: &Array) -> Res<Array> {
    let b = if a.dt == DType::Bool { a.clone() } else { binary(Bin::Ne, a, 0)? };
    let b = b.values::<bool>();
    let mut v = vec![0i64; b.iter().filter(|&&x| x).count()];
    let (mut i, mut k) = (0, 0);
    while k < v.len() { v[k] = i as i64; k += b[i] as usize; i += 1; }
    Ok(Array::vec1(v))
}
/// `np.unravel_index(idx, shape)`.
pub fn unravel_index(idx: &Array, shape: &[usize]) -> Res<Vec<Array>> {
    let mut v = idx.to_vec::<i64>();
    let n = shape.iter().try_fold(1usize, |n, &d| n.checked_mul(d)).unwrap_or(0);
    if let Some(i) = v.iter().find(|&&i| i < 0 || i as usize >= n) { bail!("ValueError: index {i} is out of bounds for array with size {n}") }
    let mut out = vec![];
    for &d in shape.iter().rev() {
        let mut r = vec![0i64; v.len()];
        for (r, v) in r.iter_mut().zip(&mut v) { *r = *v % d as i64; *v /= d as i64; }
        out.insert(0, Array::from_vec(r, &idx.shape)?);
    }
    Ok(out)
}
/// The flat positions `take_along_axis` reads, as a subscript for get and set
fn along_key(a: &Array, idx: &Array, axis: Option<isize>) -> Res<(Array, Vec<Ix>)> {
    let (a, ax) = a.on_axis(axis)?;
    if idx.dt.is_float() || idx.dt == DType::Bool { bail!("IndexError: `indices` must be an integer array") }
    if idx.ndim() != a.ndim() { bail!("ValueError: `indices` and `arr` must have the same number of dimensions, got {} and {}", idx.ndim(), a.ndim()) }
    let key = (0..a.ndim()).map(|d| if d == ax { Ok(Ix::Arr(idx.clone())) } else {
        let s: Vec<isize> = (0..a.ndim()).map(|e| if e == d { -1 } else { 1 }).collect();
        Array::vec1((0..a.shape[d] as i64).collect()).reshape(&s).map(Ix::Arr)
    }).collect::<Res<_>>()?;
    Ok((a, key))
}
/// `np.take_along_axis(a, idx, axis)`, e.g. to apply an argsort.
pub fn take_along_axis(a: &Array, idx: &Array, axis: Option<isize>) -> Res<Array> { let (a, k) = along_key(a, idx, axis)?; a.get(&k) }
/// `np.put_along_axis(a, idx, values, axis)`, in place.
pub fn put_along_axis<'a>(a: &Array, idx: &Array, values: impl Into<Operand<'a>>, axis: isize) -> Res<()> { let (a, k) = along_key(a, idx, Some(axis))?; a.set(&k, values) }
/// `np.take(a, idx, axis)`.
pub fn take(a: &Array, idx: &Array, axis: Option<isize>) -> Res<Array> {
    let (a, ax) = a.on_axis(axis)?;
    let mut k = vec![Ix::ALL; ax];
    k.push(Ix::Arr(idx.clone()));
    a.get(&k)
}
