//! Making, joining and reshuffling arrays, plus the calculus helpers (diff, gradient, cross, unwrap).
use crate::iter::along;
use crate::*;

/// `np.full(shape, x, dt)`; dt None = the value's own dtype.
pub fn full(shape: &[usize], x: impl Into<Scalar>, dt: Option<DType>) -> Res<Array> {
    let x = x.into();
    let a = Array::zeros(shape, dt.unwrap_or(x.dtype()))?;
    a.fill(x)?;
    Ok(a)
}
/// `np.arange(start, stop, step)`: int64 when all three are ints.
pub fn arange(start: Scalar, stop: Scalar, step: Scalar) -> Res<Array> {
    if step.f64() == 0.0 { bail!("ZeroDivisionError: arange step cannot be zero") }
    if let (false, false, false) = (matches!(start, Scalar::Float(_)), matches!(stop, Scalar::Float(_)), matches!(step, Scalar::Float(_))) {
        let i = |s: Scalar| match s { Scalar::Int(i) => i, s => s.f64() as i64 };
        let (a, b, c) = (i(start) as i128, i(stop) as i128, i(step) as i128);
        let n = ((b - a + c - c.signum()) / c).max(0);
        let mut v = Array::zeros(&[usize::try_from(n).unwrap_or(usize::MAX)], DType::I64)?;
        for (k, x) in v.fresh_mut::<i64>().iter_mut().enumerate() { *x = (a + k as i128 * c) as i64; }
        return Ok(v);
    }
    let (a, c) = (start.f64(), step.f64());
    let n = ((stop.f64() - a) / c).ceil();
    if !n.is_finite() { bail!("ValueError: arange: cannot compute length; start, stop and step must be finite") }
    let d = (a + c) - a; // numpy steps by the difference of the first two elements
    let mut v = Array::zeros(&[n.max(0.0) as usize], DType::F64)?;
    for (k, x) in v.fresh_mut::<f64>().iter_mut().enumerate() { *x = a + k as f64 * d; }
    Ok(v)
}
/// `np.linspace(start, stop, num, endpoint)`; array ends give a new first axis.
pub fn linspace<'a, 'b>(start: impl Into<Operand<'a>>, stop: impl Into<Operand<'b>>, num: usize, endpoint: bool) -> Res<Array> {
    let (start, stop) = (start.into(), stop.into());
    let dt = match result_type(&start, &stop) { DType::F32 => DType::F32, _ => DType::F64 };
    let (start, stop) = (start.array_as(dt)?, stop.array_as(dt)?);
    let delta = binary(Bin::Sub, &stop, &start)?;
    let mut shape = vec![1isize; delta.ndim() + 1];
    shape[0] = -1;
    let mut y = Array::zeros(&[num], dt)?;
    const RUN: usize = 1 << 15;
    by_dt!(dt, T => base::par::chunks(y.fresh_mut::<T>(), RUN, |c, v| for (i, x) in v.iter_mut().enumerate() { *x = T::of_i((c * RUN + i) as i64); }));
    let y = y.reshape(&shape)?;
    let div = if endpoint { num.saturating_sub(1) } else { num } as f64;
    let y = if div > 0.0 {
        let step = binary(Bin::Div, &delta, div)?;
        if binary(Bin::Eq, &step, 0.0)?.any(None, false)?.truth()? { binary(Bin::Mul, &binary(Bin::Div, &y, div)?, &delta)? } else { binary(Bin::Mul, &y, &step)? }
    } else { binary(Bin::Mul, &y, &delta)? };
    binary_out(Bin::Add, &y, &start, &y)?;
    if endpoint && num > 1 { y.set(&[Ix::Int(-1)], &stop)?; }
    Ok(y)
}
/// `np.eye(n, m, k)`.
pub fn eye(n: usize, m: usize, k: isize, dt: DType) -> Res<Array> {
    let a = Array::zeros(&[n, m], dt)?;
    for i in 0..n { let j = i as isize + k; if j >= 0 && (j as usize) < m { a.set(&[Ix::Int(i as i64), Ix::Int(j as i64)], 1)?; } }
    Ok(a)
}
/// `np.diag`: a matrix from a vector, or the diagonal of a matrix.
pub fn diag(a: &Array) -> Res<Array> {
    match a.shape[..] {
        [n] => { let d = Array::zeros(&[n, n], a.dt)?; d.view(0, vec![n], vec![n as isize + 1]).assign(a)?; Ok(d) }
        [n, m] => Ok(a.view(a.off, vec![n.min(m)], vec![a.strides[0] + a.strides[1]]).copy()),
        _ => bail!("ValueError: Input must be 1- or 2-d."),
    }
}

/// `np.concatenate(list, axis)`; None joins the flattened arrays.
pub fn concat(list: &[Array], axis: Option<isize>) -> Res<Array> {
    let Some(first) = list.first() else { bail!("ValueError: need at least one array to concatenate") };
    if axis.is_none() { return concat(&list.iter().map(|a| a.ravel()).collect::<Vec<_>>(), Some(0)); }
    if first.ndim() == 0 { bail!("ValueError: zero-dimensional arrays cannot be concatenated") }
    let ax = norm_axis(axis.unwrap(), first.ndim())?;
    let (mut shape, mut dt) = (first.shape.clone(), first.dt);
    shape[ax] = 0;
    for (i, a) in list.iter().enumerate() {
        if a.ndim() != first.ndim() { bail!("ValueError: all the input array dimensions must match: array 0 has {} dimension(s) and array {i} has {}", first.ndim(), a.ndim()) }
        if let Some(d) = (0..a.ndim()).find(|&d| d != ax && a.shape[d] != first.shape[d]) {
            bail!("ValueError: all the input array dimensions except for the concatenation axis must match exactly, but along dimension {d}, the array at index 0 has size {} and the array at index {i} has size {}", first.shape[d], a.shape[d])
        }
        shape[ax] += a.shape[ax];
        dt = promote(dt, a.dt);
    }
    let out = Array::zeros(&shape, dt)?;
    let mut at = 0;
    for a in list { iter::copy(&out.part(ax, at, a.shape[ax]), a); at += a.shape[ax]; }
    Ok(out)
}
/// `np.stack(list, axis)`: same shapes, joined along a new axis.
pub fn stack(list: &[Array], axis: isize) -> Res<Array> {
    if list.is_empty() { bail!("ValueError: need at least one array to stack") }
    if let Some(a) = list.iter().find(|a| a.shape != list[0].shape) { bail!("ValueError: all input arrays must have the same shape, got {} and {}", tup(&list[0].shape), tup(&a.shape)) }
    concat(&list.iter().map(|a| a.expand_dims(axis)).collect::<Res<Vec<_>>>()?, Some(norm_axis(axis, list[0].ndim() + 1)? as isize))
}
/// `np.vstack`.
pub fn vstack(list: &[Array]) -> Res<Array> { concat(&list.iter().map(atleast_2d).collect::<Res<Vec<_>>>()?, Some(0)) }
/// `np.hstack`.
pub fn hstack(list: &[Array]) -> Res<Array> {
    let l: Vec<Array> = list.iter().map(atleast_1d).collect();
    let ax = if l.first().is_some_and(|a| a.ndim() == 1) { 0 } else { 1 };
    concat(&l, Some(ax))
}
/// `np.column_stack` and, for up to 2-d parts, `np.c_`: 1-d arrays become columns.
pub fn column_stack(list: &[Array]) -> Res<Array> {
    concat(&list.iter().map(|a| if a.ndim() < 2 { a.reshape(&[-1, 1]) } else { Ok(a.clone()) }).collect::<Res<Vec<_>>>()?, Some(1))
}
/// `np.c_[...]`.
pub fn c_(list: &[Array]) -> Res<Array> { if list.iter().any(|a| a.ndim() > 2) { concat(list, Some(-1)) } else { column_stack(list) } }
/// `np.r_[...]` for arrays and scalars (slices: pass them through `arange`).
pub fn r_(list: &[Array]) -> Res<Array> { concat(&list.iter().map(atleast_1d).collect::<Vec<_>>(), Some(0)) }
/// `np.append(a, b, axis)`.
pub fn append(a: &Array, b: &Array, axis: Option<isize>) -> Res<Array> { concat(&[a.clone(), b.clone()], axis) }
pub fn atleast_1d(a: &Array) -> Array { if a.ndim() == 0 { a.ravel() } else { a.clone() } }
pub fn atleast_2d(a: &Array) -> Res<Array> { if a.ndim() < 2 { a.reshape(&[1, -1]) } else { Ok(a.clone()) } }

/// `np.tile(a, reps)`.
pub fn tile(a: &Array, reps: &[usize]) -> Res<Array> {
    let n = a.ndim().max(reps.len());
    if 2 * n > MAX_NDIM { bail!("ValueError: tile supports up to {} dimensions", MAX_NDIM / 2) }
    let at = |s: &[usize], i: usize| if i + s.len() >= n { s[i + s.len() - n] } else { 1 };
    let (mut one, mut wide, mut end) = (vec![], vec![], vec![]);
    for i in 0..n {
        let (d, r) = (at(&a.shape, i), at(reps, i));
        one.extend([1, d as isize]);
        wide.extend([r, d]);
        end.push(d.checked_mul(r).ok_or_else(|| Error("MemoryError: tile result is too large".into()))? as isize);
    }
    a.reshape(&one)?.broadcast_to(&wide)?.copy_checked()?.reshape(&end)
}
/// `np.repeat(a, counts, axis)`: one count for all, or one per element.
pub fn repeat(a: &Array, counts: &[usize], axis: Option<isize>) -> Res<Array> {
    let (a, ax) = a.on_axis(axis)?;
    let n = a.shape[ax];
    if counts.len() != 1 && counts.len() != n { bail!("ValueError: operands could not be broadcast together with shape ({n},) ({},)", counts.len()) }
    if let [c] = *counts {
        let (mut wide, mut end) = (a.shape.clone(), a.shape.iter().map(|&d| d as isize).collect::<Vec<_>>());
        wide.insert(ax + 1, c);
        end[ax] = n.checked_mul(c).and_then(|n| isize::try_from(n).ok()).ok_or_else(|| Error("MemoryError: unable to allocate the result of repeat".into()))?;
        return a.expand_dims(ax as isize + 1)?.broadcast_to(&wide)?.astype(a.dt)?.reshape(&end);
    }
    let total = counts.iter().try_fold(0usize, |t, &c| t.checked_add(c)).unwrap_or(usize::MAX);
    let mut ix = Array::zeros(&[total], DType::I64)?;
    let mut s = ix.fresh_mut::<i64>();
    for (i, &c) in counts.iter().enumerate() { let (h, t) = s.split_at_mut(c); h.fill(i as i64); s = t; }
    take(&a, &ix, Some(ax as isize))
}
/// `np.roll(a, shift, axis)`; None rolls the flattened array. Several axes: call once per axis.
pub fn roll(a: &Array, shift: i64, axis: Option<isize>) -> Res<Array> {
    let Some(x) = axis else { return roll(&a.ravel(), shift, Some(0))?.reshape(&a.shape.iter().map(|&d| d as isize).collect::<Vec<_>>()); };
    let ax = norm_axis(x, a.ndim())?;
    let n = a.shape[ax];
    let out = Array::zeros(&a.shape, a.dt)?;
    if n == 0 { return Ok(out); }
    let s = shift.rem_euclid(n as i64) as usize;
    iter::copy(&out.part(ax, s, n - s), &a.part(ax, 0, n - s));
    iter::copy(&out.part(ax, 0, s), &a.part(ax, n - s, s));
    Ok(out)
}
/// `np.flip(a, axis)`, a view; None flips every axis.
pub fn flip(a: &Array, axis: Option<isize>) -> Res<Array> {
    let one = match axis { Some(x) => Some(norm_axis(x, a.ndim())?), None => None };
    a.get(&(0..a.ndim()).map(|i| if one.is_none_or(|x| x == i) { Ix::Slice(None, None, Some(-1)) } else { Ix::ALL }).collect::<Vec<_>>())
}
/// Border rules of [`pad`].
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Pad { Constant(Scalar), Edge, Wrap, Reflect, Symmetric }
/// `np.pad(a, widths, mode)`; one (before, after) pair per axis.
pub fn pad(a: &Array, widths: &[(usize, usize)], mode: Pad) -> Res<Array> {
    if widths.len() != a.ndim() { bail!("ValueError: pad needs one (before, after) pair per axis: got {} for {} axes", widths.len(), a.ndim()) }
    let mut out = a.clone();
    if let Pad::Constant(x) = mode {
        let shape: Vec<usize> = a.shape.iter().zip(widths).map(|(&n, w)| n.saturating_add(w.0).saturating_add(w.1)).collect();
        out = full(&shape, x, Some(a.dt))?;
        let mut v = out.clone();
        for (i, w) in widths.iter().enumerate() { v = v.part(i, w.0, a.shape[i]); }
        iter::copy(&v, a);
        return Ok(out);
    }
    for (ax, &(b, e)) in widths.iter().enumerate() {
        let n = a.shape[ax] as i64;
        if b == 0 && e == 0 { continue; }
        if n == 0 { bail!("ValueError: can't extend empty axis {ax} using modes other than 'constant'") }
        let mut ix = Array::zeros(&[a.shape[ax].saturating_add(b).saturating_add(e)], DType::I64)?;
        for (k, v) in ix.fresh_mut::<i64>().iter_mut().enumerate() {
            let i = k as i64 - b as i64;
            *v = match mode {
                Pad::Wrap => i.rem_euclid(n),
                Pad::Reflect if n > 1 => { let j = i.rem_euclid(2 * n - 2); j.min(2 * n - 2 - j) }
                Pad::Symmetric => { let j = i.rem_euclid(2 * n); j.min(2 * n - 1 - j) }
                _ => i.clamp(0, n - 1),
            };
        }
        out = take(&out, &ix, Some(ax as isize))?;
    }
    Ok(if out.may_share_memory(a) { out.copy() } else { out })
}
/// `np.meshgrid(*list, indexing="ij" or "xy")`.
pub fn meshgrid(list: &[Array], ij: bool) -> Res<Vec<Array>> {
    let n = list.len();
    let axis = |i: usize| if !ij && n > 1 && i < 2 { 1 - i } else { i };
    let mut shape = vec![1; n];
    for (i, a) in list.iter().enumerate() { shape[axis(i)] = a.size(); }
    list.iter().enumerate().map(|(i, a)| {
        let mut s = vec![1isize; n];
        s[axis(i)] = a.size() as isize;
        a.reshape(&s)?.broadcast_to(&shape)?.copy_checked()
    }).collect()
}
/// `np.mgrid[...]`: pass each slice as an `arange` (or `linspace` for `5j` steps).
pub fn mgrid(list: &[Array]) -> Res<Array> { stack(&meshgrid(list, true)?, 0) }
/// `np.broadcast_arrays`: read-only views of one shape.
pub fn broadcast_arrays(list: &[Array]) -> Res<Vec<Array>> {
    let s = list.iter().try_fold(vec![], |s, a| broadcast_shape(&s, &a.shape))?;
    list.iter().map(|a| a.broadcast_to(&s)).collect()
}

/// `np.diff(a, n, axis, prepend, append)`.
pub fn diff(a: &Array, n: usize, axis: isize, prepend: Option<Operand>, append: Option<Operand>) -> Res<Array> {
    if n == 0 { return Ok(a.clone()); }
    if a.ndim() == 0 { bail!("ValueError: diff requires input that is at least one dimensional") }
    let ax = norm_axis(axis, a.ndim())?;
    let mut parts = vec![a.clone()];
    for (o, front) in [(prepend, true), (append, false)] {
        let Some(o) = o else { continue };
        let mut e = o.array()?;
        if e.ndim() == 0 { let mut s = a.shape.clone(); s[ax] = 1; e = e.broadcast_to(&s)?; }
        parts.insert(if front { 0 } else { parts.len() }, e);
    }
    let mut v = if parts.len() > 1 { concat(&parts, Some(ax as isize))? } else { a.clone() };
    let op = if v.dt == DType::Bool { Bin::Ne } else { Bin::Sub };
    for _ in 0..n {
        let m = v.shape[ax].saturating_sub(1);
        v = binary(op, &v.part(ax, v.shape[ax] - m, m), &v.part(ax, 0, m))?;
    }
    Ok(v)
}
/// `np.gradient(f, *spacing, axis=axes)`: one array per axis. Spacing is empty (1), one number, or per axis a number or coordinates.
pub fn gradient(f: &Array, spacing: &[Operand], axes: Option<&[isize]>) -> Res<Vec<Array>> {
    let ax: Vec<usize> = match axes { None => (0..f.ndim()).collect(), Some(a) => a.iter().map(|&x| norm_axis(x, f.ndim())).collect::<Res<_>>()? };
    if spacing.len() > 1 && spacing.len() != ax.len() { bail!("TypeError: gradient: got {} spacings for {} axes", spacing.len(), ax.len()) }
    let f = f.as_type(if f.dt.is_float() { f.dt } else { DType::F64 })?;
    ax.iter().enumerate().map(|(i, &ax)| {
        let n = f.shape[ax];
        if n < 2 { bail!("ValueError: Shape of array too small to calculate a numerical gradient, at least 2 elements are required (axis {ax} has {n})") }
        let mut h = match spacing { [] => vec![1.0], [one] => one.array()?.to_vec::<f64>(), s => s[i].array()?.to_vec() };
        let scalar = match spacing { [] => true, [one] => one.array()?.ndim() == 0, s => s[i].array()?.ndim() == 0 };
        if !scalar {
            if h.len() != n { bail!("ValueError: when 1d, distances must match the length of the corresponding dimension: {} for {n}", h.len()) }
            h = h.windows(2).map(|w| w[1] - w[0]).collect();
            if h.iter().all(|&d| d == h[0]) { h.truncate(1); }
        }
        let out = Array::zeros(&f.shape, f.dt)?;
        let p = |a, m| f.part(ax, a, m);
        let mid = out.part(ax, 1, n - 2);
        if h.len() == 1 && n > 2 {
            binary_out(Bin::Sub, &p(2, n - 2), &p(0, n - 2), &mid)?;
            binary_out(Bin::Div, &mid, 2.0 * h[0], &mid)?;
        } else if n > 2 {
            let mut s = vec![1isize; f.ndim()];
            s[ax] = -1;
            let co = |g: &dyn Fn(f64, f64) -> f64| Array::vec1(h.windows(2).map(|w| g(w[0], w[1])).collect::<Vec<f64>>()).reshape(&s);
            let (a, b, c) = (co(&|x, y| -y / (x * (x + y)))?, co(&|x, y| (y - x) / (x * y))?, co(&|x, y| x / (y * (x + y)))?);
            let t = binary(Bin::Add, &binary(Bin::Mul, &a, &p(0, n - 2))?, &binary(Bin::Mul, &b, &p(1, n - 2))?)?;
            mid.assign(&binary(Bin::Add, &t, &binary(Bin::Mul, &c, &p(2, n - 2))?)?)?;
        }
        for (at, lo, d) in [(0, 0, h[0]), (n - 1, n - 2, h[h.len() - 1])] {
            let o = out.part(ax, at, 1);
            binary_out(Bin::Sub, &p(lo + 1, 1), &p(lo, 1), &o)?;
            binary_out(Bin::Div, &o, d, &o)?;
        }
        Ok(out)
    }).collect()
}
/// `np.cross(a, b)` over the last axis (length 3, or 2 taken as z = 0).
pub fn cross(a: &Array, b: &Array) -> Res<Array> {
    let last = |x: &Array| x.shape.last().copied().unwrap_or(0);
    if !(2..=3).contains(&last(a)) || !(2..=3).contains(&last(b)) { bail!("ValueError: incompatible dimensions for cross product (dimension must be 2 or 3): shapes {} and {}", tup(&a.shape), tup(&b.shape)) }
    let c = |x: &Array, i: i64| if i as usize >= last(x) { Ok(Array::scalar(0i64)) } else { x.get(&[Ix::Ellipsis, Ix::Int(i)]) };
    let term = |i, j| binary(Bin::Sub, &binary(Bin::Mul, &c(a, i)?, &c(b, j)?)?, &binary(Bin::Mul, &c(a, j)?, &c(b, i)?)?);
    if last(a) == 2 && last(b) == 2 { return term(0, 1); }
    let dt = promote(a.dt, b.dt);
    if a.ndim() == b.ndim() && a.shape == b.shape && dt.is_float() {
        // the usual case in one pass
        let out = Array::zeros(&a.shape, dt)?;
        macro_rules! go { ($t:ty) => { iter::map2::<$t, $t, $t>(a, b, &out, iter::CHEAP, &|x, y, o| for ((o, a), b) in o.chunks_exact_mut(3).zip(x.chunks_exact(3)).zip(y.chunks_exact(3)) {
            o[0] = a[1] * b[2] - a[2] * b[1];
            o[1] = a[2] * b[0] - a[0] * b[2];
            o[2] = a[0] * b[1] - a[1] * b[0];
        }) } }
        if dt == DType::F32 { go!(f32) } else { go!(f64) }
        return Ok(out);
    }
    stack(&broadcast_arrays(&[term(1, 2)?, term(2, 0)?, term(0, 1)?])?, -1)
}
/// `np.unwrap(p, axis=axis, period=period)`.
pub fn unwrap(p: &Array, axis: isize, period: f64) -> Res<Array> {
    let ax = norm_axis(axis, p.ndim())?;
    // f32 input is computed in f32, as numpy does
    macro_rules! go { ($t:ty) => { along::<$t, $t>(p, ax, p.shape[ax], &|x, o| {
        let (period, mut sum) = (period as $t, 0.0);
        let h = period / 2.0;
        for i in 0..x.len() {
            if i > 0 {
                let d = x[i] - x[i - 1];
                let mut m = (d + h).rem_euclid(period) - h;
                if m == -h && d > 0.0 { m = h; }
                if d.abs() >= h { sum += m - d; }
            }
            o[i] = x[i] + sum;
        }
    }) } }
    if p.dt == DType::F32 { go!(f32) } else { go!(f64) }
}
/// `np.angle` for real input: 0 or pi.
pub fn angle(a: &Array) -> Res<Array> { binary(Bin::Atan2, 0.0, a) }

impl Array {
    /// view of m entries from `at` along an axis
    pub(crate) fn part(&self, ax: usize, at: usize, m: usize) -> Array {
        let mut v = self.clone();
        if m > 0 { v.off += at as isize * v.strides[ax]; }
        v.shape[ax] = m;
        v
    }
    /// copy() for a view that may be far larger than its memory
    pub(crate) fn copy_checked(&self) -> Res<Array> { self.astype(self.dt) }
}
