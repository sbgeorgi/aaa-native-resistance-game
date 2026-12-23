//! Sorting, searching and order statistics. NaN sorts last, as in numpy.
use crate::iter::{along, map1, COSTLY};
use crate::*;
use std::cmp::Ordering;

#[inline(always)]
fn ord<T: El>(a: &T, b: &T) -> Ordering {
    // only NaN is incomparable, and it goes last
    a.partial_cmp(b).unwrap_or_else(|| if a.partial_cmp(a).is_some() { Ordering::Less } else if b.partial_cmp(b).is_some() { Ordering::Greater } else { Ordering::Equal })
}
fn order<T: El>(x: &[T], o: &mut [i64]) {
    for (i, o) in o.iter_mut().enumerate() { *o = i as i64; }
    // sorting (value, index) pairs is stable without a stable sort, and keeps the values in cache
    if x.len() > 16 {
        let mut p: Vec<(T, u32)> = x.iter().zip(0u32..).map(|(&v, i)| (v, i)).collect();
        if p.len() == x.len() && x.len() < u32::MAX as usize {
            p.sort_unstable_by(|a, b| ord(&a.0, &b.0).then(a.1.cmp(&b.1)));
            for (o, p) in o.iter_mut().zip(&p) { *o = p.1 as i64; }
            return;
        }
    }
    o.sort_by(|&a, &b| ord(&x[a as usize], &x[b as usize]));
}
/// the i-th smallest value and the one after it (itself at the end)
fn pair(s: &mut [f64], i: usize) -> (f64, f64) {
    let (_, &mut a, after) = s.select_nth_unstable_by(i, ord);
    (a, if after.is_empty() { a } else { after.iter().copied().fold(f64::INFINITY, f64::min) })
}
impl Array {
    /// Sorted copy along an axis (None = flattened).
    pub fn sort(&self, axis: Option<isize>) -> Res<Array> {
        let (a, ax) = self.on_axis(axis)?;
        by_dt!(a.dt, T => along::<T, T>(&a, ax, a.shape[ax], &|x, o| { o.copy_from_slice(x); o.sort_unstable_by(ord); }))
    }
    /// Indices that sort; always stable (numpy's default kind may order equal values differently).
    pub fn argsort(&self, axis: Option<isize>) -> Res<Array> {
        let (a, ax) = self.on_axis(axis)?;
        by_dt!(a.dt, T => along::<T, i64>(&a, ax, a.shape[ax], &|x, o| order(x, o)))
    }
    /// `np.argpartition(a, kth, axis)`. The result is fully sorted, which satisfies the contract; order inside the parts differs from numpy.
    pub fn argpartition(&self, kth: i64, axis: Option<isize>) -> Res<Array> {
        let (a, ax) = self.on_axis(axis)?;
        let n = a.shape[ax] as i64;
        if kth < -n || kth >= n { bail!("ValueError: kth(={kth}) out of bounds ({n})") }
        a.argsort(Some(ax as isize))
    }
    /// `np.percentile(a, q, axis)`, linear interpolation, q in 0..=100. q's shape comes first in the result.
    pub fn percentile(&self, q: &Array, axis: Option<isize>, keepdims: bool) -> Res<Array> {
        self.quantile(&binary(Bin::Div, q, 100.0)?, axis, keepdims)
    }
    /// `np.quantile`, q in 0..=1.
    pub fn quantile(&self, q: &Array, axis: Option<isize>, keepdims: bool) -> Res<Array> {
        let qs = q.to_vec::<f64>();
        if qs.iter().any(|q| !(0.0..=1.0).contains(q)) { bail!("ValueError: Percentiles must be in the range [0, 100]") }
        self.stat(axis, keepdims, Some(&q.shape), qs.len(), &|s, o| for (o, &q) in o.iter_mut().zip(&qs) {
            let v = (s.len() - 1) as f64 * q;
            let (i, t) = (v.floor() as usize, v - v.floor());
            let (a, b) = pair(s, i);
            *o = if t >= 0.5 { b - (b - a) * (1.0 - t) } else { a + (b - a) * t };
        })
    }
    /// `np.median`; NaN for an empty axis.
    pub fn median(&self, axis: Option<isize>, keepdims: bool) -> Res<Array> {
        self.stat(axis, keepdims, None, 1, &|s, o| { let n = s.len(); let (a, b) = pair(s, (n - 1) / 2); o[0] = if n % 2 == 1 { a } else { (a + b) / 2.0 }; })
    }
    /// f on a copy of each lane; NaN anywhere gives NaN
    fn stat(&self, axis: Option<isize>, keep: bool, q_shape: Option<&[usize]>, m: usize, f: &(dyn Fn(&mut [f64], &mut [f64]) + Sync)) -> Res<Array> {
        let (a, ax) = self.on_axis(axis)?;
        if a.shape[ax] == 0 && q_shape.is_some() { bail!("IndexError: cannot take a percentile of an empty axis") }
        if a.dt == DType::Bool && q_shape.is_some() { bail!("TypeError: a percentile of bool values is not defined; use .astype(float)") }
        let r = along::<f64, f64>(&a, ax, m, &|x, o| {
            if x.is_empty() || x.iter().fold(false, |n, x| n | x.is_nan()) { o.fill(f64::NAN) } else { f(&mut x.to_vec(), o) }
        })?;
        let r = r.moveaxis(ax as isize, 0)?;
        let mut shape: Vec<isize> = q_shape.unwrap_or(&[]).iter().map(|&d| d as isize).collect();
        for i in 0..self.ndim() { let red = axis.is_none() || i == ax; if !red { shape.push(self.shape[i] as isize) } else if keep { shape.push(1) } }
        // a list of percentiles is f64 and widens the result; a single number is weak
        r.reshape(&shape)?.astype(if self.dt == DType::F32 && q_shape.unwrap_or(&[]).is_empty() { DType::F32 } else { DType::F64 })
    }
}

/// Result of [`unique`]: sorted values, first index of each, index of each input in the values, counts.
pub struct Unique { pub values: Array, pub index: Array, pub inverse: Array, pub counts: Array }
/// `np.unique(a, return_index, return_inverse, return_counts)`; `rows` = `axis=0`. The inverse has the shape numpy 2.1 gives it.
pub fn unique(a: &Array, rows: bool) -> Res<Unique> {
    if rows && a.ndim() == 0 { bail!("AxisError: axis 0 is out of bounds for array of dimension 0") }
    let n = if rows { a.shape[0] } else { a.size() };
    let w = if n == 0 { 0 } else { a.size() / n };
    let mut ord_ix = vec![0i64; n];
    let same: Vec<bool> = by_dt!(a.dt, T => {
        let v = a.values::<T>();
        let row = |i: i64| &v[i as usize * w..(i as usize + 1) * w];
        if w == 1 { order(&v, &mut ord_ix); } else {
            for (i, o) in ord_ix.iter_mut().enumerate() { *o = i as i64; }
            ord_ix.sort_by(|&x, &y| row(x).iter().zip(row(y)).map(|(a, b)| ord(a, b)).find(|o| o.is_ne()).unwrap_or(Ordering::Equal));
        }
        ord_ix.windows(2).map(|p| row(p[0]).iter().zip(row(p[1])).all(|(a, b)| ord(a, b).is_eq())).collect()
    });
    let (mut index, mut inverse, mut counts) = (vec![], vec![0i64; n], vec![]);
    for (k, &i) in ord_ix.iter().enumerate() {
        if k == 0 || !same[k - 1] { index.push(i); counts.push(0i64); }
        inverse[i as usize] = index.len() as i64 - 1;
        *counts.last_mut().unwrap() += 1;
    }
    let index = Array::vec1(index);
    let values = take(a, &index, if rows { Some(0) } else { None })?;
    Ok(Unique { values, index, inverse: Array::from_vec(inverse, if rows { &a.shape[..1] } else { &a.shape })?, counts: Array::vec1(counts) })
}
fn sorted_pos<T: El>(a: &[T], x: T, right: bool) -> usize { a.partition_point(|v| { let c = ord(v, &x); c.is_lt() || right && c.is_eq() }) }
/// `np.searchsorted(a, v, side)`; `a` is 1-d and sorted.
pub fn searchsorted<'a>(a: &Array, v: impl Into<Operand<'a>>, right: bool) -> Res<Array> {
    if a.ndim() != 1 { bail!("ValueError: object too deep for desired array: searchsorted needs a 1-d sorted array, got shape {}", tup(&a.shape)) }
    let v = v.into().array()?; // a Python number keeps its value, it need not fit a's dtype
    let dt = promote(a.dt, v.dt);
    let v = v.as_type(dt)?;
    let out = Array::zeros(&v.shape, DType::I64)?;
    by_dt!(dt, T => { let s = a.values::<T>(); map1::<T, i64>(&v, &out, COSTLY, &|x, o| for (o, &x) in o.iter_mut().zip(x) { *o = sorted_pos(&s, x, right) as i64; }) });
    Ok(out)
}
/// `np.interp(x, xp, fp, left, right)`; result f64.
pub fn interp<'a>(x: impl Into<Operand<'a>>, xp: &Array, fp: &Array, left: Option<f64>, right: Option<f64>) -> Res<Array> {
    let (xs, ys) = (xp.values::<f64>(), fp.values::<f64>());
    if xs.is_empty() { bail!("ValueError: array of sample points is empty") }
    if xp.ndim() != 1 || fp.ndim() != 1 || xs.len() != ys.len() { bail!("ValueError: fp and xp are not of the same length: shapes {} and {}", tup(&fp.shape), tup(&xp.shape)) }
    let x = x.into().array_as(DType::F64)?;
    let n = xs.len();
    let (l, r) = (left.unwrap_or(ys[0]), right.unwrap_or(ys[n - 1]));
    let out = Array::zeros(&x.shape, DType::F64)?;
    map1::<f64, f64>(&x, &out, COSTLY, &|x, o| {
        let mut j = 0; // neighbours in x are usually neighbours in xp
        for (o, &x) in o.iter_mut().zip(x) {
            if x.is_nan() { *o = x; continue; }
            if x > xs[n - 1] { *o = r; continue; }
            if x < xs[0] { *o = l; continue; }
            if !(xs[j] <= x && (j + 1 == n || x < xs[j + 1])) { j = sorted_pos(&xs, x, true).saturating_sub(1); }
            *o = if j == n - 1 || xs[j] == x { ys[j] } else {
                let s = (ys[j + 1] - ys[j]) / (xs[j + 1] - xs[j]);
                let y = s * (x - xs[j]) + ys[j];
                if !y.is_nan() { y } else { let y = s * (x - xs[j + 1]) + ys[j + 1]; if y.is_nan() && ys[j] == ys[j + 1] { ys[j] } else { y } }
            };
        }
    });
    Ok(out)
}
/// `np.bincount(x, weights, minlength)`: int64 counts, or f64 sums of weights.
pub fn bincount(x: &Array, weights: Option<&Array>, minlength: usize) -> Res<Array> {
    if x.ndim() != 1 || x.dt.is_float() { bail!("TypeError: bincount needs a 1-d integer array, got {} with shape {}", x.dt.name(), tup(&x.shape)) }
    let v = x.values::<i64>();
    if v.iter().any(|&i| i < 0) { bail!("ValueError: 'list' argument must have no negative elements") }
    let n = v.iter().max().map_or(0, |&m| (m as usize).saturating_add(1)).max(minlength);
    let mut out = Array::zeros(&[n], if weights.is_some() { DType::F64 } else { DType::I64 })?;
    match weights {
        None => { let o = out.fresh_mut::<i64>(); for &i in v.iter() { o[i as usize] += 1; } }
        Some(w) => {
            let w = w.to_vec::<f64>();
            if w.len() != v.len() { bail!("ValueError: The weights and list don't have the same length.") }
            let o = out.fresh_mut::<f64>();
            for (&i, w) in v.iter().zip(w) { o[i as usize] += w; }
        }
    }
    Ok(out)
}
/// `np.isin`: which elements of `a` are among those of `test`; NaN is among nothing.
pub fn isin(a: &Array, test: &Array, invert: bool) -> Res<Array> {
    fn find<T: El>(a: &Array, test: &Array, invert: bool) -> Vec<bool> {
        let mut t = test.to_vec::<T>();
        t.sort_unstable_by(ord);
        a.to_vec::<T>().iter().map(|x| (x.partial_cmp(x).is_some() && t.binary_search_by(|y| ord(y, x)).is_ok()) != invert).collect()
    }
    let float = |a: &Array| matches!(a.dt, DType::F32 | DType::F64);
    Array::from_vec(if float(a) || float(test) { find::<f64>(a, test, invert) } else { find::<i64>(a, test, invert) }, &a.shape)
}
/// `np.lexsort`: the order by the last row of `keys`, ties by the row before it, and so on; a 1-d array is one key.
pub fn lexsort(keys: &Array) -> Res<Array> {
    let (rows, n) = match keys.shape[..] { [n] => (1, n), [rows, n] if rows > 0 => (rows, n), _ => bail!("ValueError: lexsort needs keys of one length: a tuple of 1-d arrays or a 2-d array") };
    let flat = keys.ravel();
    let mut order: Vec<i64> = (0..n as i64).collect();
    for r in 0..rows {
        let at = order.iter().map(|&i| (r * n) as i64 + i).collect();
        let by = take(&flat, &Array::from_vec(at, &[n])?, None)?.argsort(None)?.to_vec::<i64>();
        order = by.iter().map(|&i| order[i as usize]).collect();
    }
    Array::from_vec(order, &[n])
}
