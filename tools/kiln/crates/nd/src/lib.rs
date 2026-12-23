//! Strided n-dimensional arrays with numpy semantics: views share memory, numpy 2 promotion, broadcasting, `default_rng` bit for bit.
//!
//! - Cloning an [`Array`] is what binding a Python name does: both see the same memory. `copy()` makes a new one.
//! - Writes go through `&self` (`set`, `fill`, `binary_out`), because any number of views may alias one buffer.
//! - Error texts start with the Python exception name and a colon (`"ValueError: ..."`), so a script host can raise the right type.
//! - A reduction to a single value returns a 0-d array; `item()` reads it.
mod fmath;
mod fmt;
mod index;
mod iter;
mod linalg;
mod make;
mod reduce;
mod rng;
mod sort;
mod ufunc;
mod zig;

pub use base::{bail, Error, Res};
pub use index::*;
pub use linalg::*;
pub use make::*;
pub use reduce::*;
pub use rng::Rng;
pub use sort::*;
pub use ufunc::*;

use std::alloc::Layout;
use std::rc::Rc;

/// Most dimensions an array may have.
pub const MAX_NDIM: usize = 32;

/// Element types, in promotion order.
#[derive(Clone, Copy, PartialEq, Eq, Debug, Hash)]
pub enum DType { Bool, U8, I32, U32, I64, F32, F64 }
impl DType {
    /// Bytes per element.
    pub fn size(self) -> usize { match self { DType::Bool | DType::U8 => 1, DType::I32 | DType::U32 | DType::F32 => 4, _ => 8 } }
    /// numpy's name, e.g. `float32`.
    pub fn name(self) -> &'static str {
        match self { DType::Bool => "bool", DType::U8 => "uint8", DType::I32 => "int32", DType::U32 => "uint32", DType::I64 => "int64", DType::F32 => "float32", DType::F64 => "float64" }
    }
    /// Reads `float32`, `f4`, `<f4`, `float`, `int`, ...
    pub fn parse(s: &str) -> Res<DType> {
        Ok(match s.trim_start_matches(['<', '=', '|']) {
            "bool" | "bool_" | "?" | "b1" => DType::Bool,
            "uint8" | "u1" | "B" | "ubyte" => DType::U8,
            "int32" | "i4" | "i" | "intc" => DType::I32,
            "uint32" | "u4" | "I" | "uintc" => DType::U32,
            "int64" | "i8" | "int" | "int_" | "intp" | "q" => DType::I64,
            "float32" | "f4" | "f" | "single" => DType::F32,
            "float64" | "f8" | "float" | "d" | "double" => DType::F64,
            _ => bail!("TypeError: data type '{s}' not understood; allowed: bool, uint8, int32, uint32, int64, float32, float64"),
        })
    }
    pub fn is_float(self) -> bool { matches!(self, DType::F32 | DType::F64) }
}

/// A Python scalar. As an operand it is weak: it does not widen the array's dtype within its kind.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Scalar { Bool(bool), Int(i64), Float(f64) }
impl Scalar {
    /// The dtype it gets when it stands alone.
    pub fn dtype(self) -> DType { match self { Scalar::Bool(_) => DType::Bool, Scalar::Int(_) => DType::I64, Scalar::Float(_) => DType::F64 } }
    pub fn f64(self) -> f64 { match self { Scalar::Bool(b) => b as u8 as f64, Scalar::Int(i) => i as f64, Scalar::Float(f) => f } }
}
impl From<f64> for Scalar { fn from(x: f64) -> Self { Scalar::Float(x) } }
impl From<i64> for Scalar { fn from(x: i64) -> Self { Scalar::Int(x) } }
impl From<i32> for Scalar { fn from(x: i32) -> Self { Scalar::Int(x as i64) } }
impl From<bool> for Scalar { fn from(x: bool) -> Self { Scalar::Bool(x) } }

/// A Rust type an array can hold. Conversions follow C (and so numpy's `astype`): truncate, wrap.
pub trait El: Copy + Send + Sync + PartialOrd + Default + std::fmt::Debug + 'static {
    const DT: DType;
    fn f(self) -> f64;
    fn i(self) -> i64;
    fn of_f(x: f64) -> Self;
    fn of_i(x: i64) -> Self;
    #[inline(always)]
    fn to<D: El>(self) -> D { if Self::DT.is_float() { D::of_f(self.f()) } else { D::of_i(self.i()) } }
    fn scalar(self) -> Scalar { match Self::DT { DType::Bool => Scalar::Bool(self.i() != 0), DType::F32 | DType::F64 => Scalar::Float(self.f()), _ => Scalar::Int(self.i()) } }
}
macro_rules! el {
    ($($t:ty, $dt:ident, $of_f:expr, $of_i:expr);*) => { $(impl El for $t {
        const DT: DType = DType::$dt;
        #[inline(always)] fn f(self) -> f64 { self as f64 }
        #[inline(always)] fn i(self) -> i64 { self as i64 }
        #[inline(always)] fn of_f(x: f64) -> Self { $of_f(x) }
        #[inline(always)] fn of_i(x: i64) -> Self { $of_i(x) }
    })* }
}
// out of range and NaN give the lowest value, as x86 conversions (and numpy) do
#[inline(always)]
fn f_i32(x: f64) -> i32 { if x > -2147483649.0 && x < 2147483648.0 { x as i32 } else { i32::MIN } }
#[inline(always)]
fn f_i64(x: f64) -> i64 { if x < 9223372036854775808.0 { x as i64 } else { i64::MIN } }
el! { u8, U8, |x| f_i32(x) as u8, |x| x as u8; i32, I32, f_i32, |x| x as i32; u32, U32, |x| f_i64(x) as u32, |x| x as u32;
      i64, I64, f_i64, |x| x; f32, F32, |x| x as f32, |x| x as f32; f64, F64, |x| x, |x| x as f64 }
impl El for bool {
    const DT: DType = DType::Bool;
    #[inline(always)] fn f(self) -> f64 { self as u8 as f64 }
    #[inline(always)] fn i(self) -> i64 { self as i64 }
    #[inline(always)] fn of_f(x: f64) -> Self { x != 0.0 }
    #[inline(always)] fn of_i(x: i64) -> Self { x != 0 }
}

/// `by_dt!(dt, T => expr)`: expr with T bound to the Rust type of dt
macro_rules! by_dt {
    ($dt:expr, $T:ident => $e:expr) => { match $dt {
        $crate::DType::Bool => { type $T = bool; $e } $crate::DType::U8 => { type $T = u8; $e } $crate::DType::I32 => { type $T = i32; $e }
        $crate::DType::U32 => { type $T = u32; $e } $crate::DType::I64 => { type $T = i64; $e } $crate::DType::F32 => { type $T = f32; $e }
        $crate::DType::F64 => { type $T = f64; $e }
    } };
}
pub(crate) use by_dt;

/// Owned memory. Written through raw pointers only, since views alias it; `Rc` keeps it on one thread, and parallel loops
/// inside this crate split it into disjoint ranges.
struct Buf { p: *mut u8, layout: Layout }
impl Drop for Buf { fn drop(&mut self) { unsafe { std::alloc::dealloc(self.p, self.layout) } } }

/// An n-dimensional view of a shared buffer. Strides and offset count elements.
#[derive(Clone)]
pub struct Array { buf: Rc<Buf>, off: isize, shape: Vec<usize>, strides: Vec<isize>, dt: DType, ro: bool }

pub(crate) fn c_strides(shape: &[usize]) -> Vec<isize> {
    let mut s = vec![1isize; shape.len()];
    for i in (1..shape.len()).rev() { s[i - 1] = s[i] * shape[i].max(1) as isize; }
    s
}
/// `(3, 4)` / `(3,)`, for messages
pub(crate) fn tup<T: std::fmt::Display>(s: &[T]) -> String {
    let v: Vec<String> = s.iter().map(|x| x.to_string()).collect();
    if v.len() == 1 { format!("({},)", v[0]) } else { format!("({})", v.join(", ")) }
}
/// Turns a possibly negative axis into an index below `ndim`.
pub fn norm_axis(axis: isize, ndim: usize) -> Res<usize> {
    let a = if axis < 0 { axis + ndim as isize } else { axis };
    if a < 0 || a >= ndim as isize { bail!("AxisError: axis {axis} is out of bounds for array of dimension {ndim}") }
    Ok(a as usize)
}
/// The shape both operands stretch to, or numpy's error.
pub fn broadcast_shape(a: &[usize], b: &[usize]) -> Res<Vec<usize>> {
    let n = a.len().max(b.len());
    let at = |s: &[usize], i: usize| if i + s.len() >= n { s[i + s.len() - n] } else { 1 };
    (0..n).map(|i| match (at(a, i), at(b, i)) {
        (x, y) if x == y => Ok(x),
        (1, y) => Ok(y),
        (x, 1) => Ok(x),
        _ => Err(Error(format!("ValueError: operands could not be broadcast together with shapes {} {}", tup(a), tup(b)))),
    }).collect()
}

impl Array {
    /// All zeros. Fails (never aborts) when the size overflows or memory runs out.
    pub fn zeros(shape: &[usize], dt: DType) -> Res<Array> {
        if shape.len() > MAX_NDIM { bail!("ValueError: maximum supported dimension for an ndarray is {MAX_NDIM}, found {}", shape.len()) }
        let too_big = || Error(format!("MemoryError: unable to allocate an array with shape {} and data type {}", tup(shape), dt.name()));
        // dims are multiplied as if non-zero, so strides of an empty array cannot overflow either
        let n = shape.iter().try_fold(dt.size(), |n, &d| n.checked_mul(d.max(1))).filter(|&n| n <= isize::MAX as usize / 2).ok_or_else(too_big)?;
        let bytes = if shape.contains(&0) { 8 } else { n };
        let layout = Layout::from_size_align(bytes, 64).map_err(|_| too_big())?;
        let p = unsafe { std::alloc::alloc_zeroed(layout) };
        if p.is_null() { return Err(too_big()); }
        Ok(Array { buf: Rc::new(Buf { p, layout }), off: 0, strides: c_strides(shape), shape: shape.to_vec(), dt, ro: false })
    }
    /// Takes a Vec without copying.
    pub fn from_vec<T: El>(v: Vec<T>, shape: &[usize]) -> Res<Array> {
        if shape.iter().try_fold(1usize, |n, &d| n.checked_mul(d)) != Some(v.len()) { bail!("ValueError: cannot reshape array of size {} into shape {}", v.len(), tup(shape)) }
        if v.is_empty() || shape.len() > MAX_NDIM { return Array::zeros(shape, T::DT); }
        let mut v = std::mem::ManuallyDrop::new(v);
        let buf = Buf { p: v.as_mut_ptr() as *mut u8, layout: Layout::array::<T>(v.capacity()).unwrap() };
        Ok(Array { buf: Rc::new(buf), off: 0, strides: c_strides(shape), shape: shape.to_vec(), dt: T::DT, ro: false })
    }
    /// A 1-d array.
    pub fn vec1<T: El>(v: Vec<T>) -> Array { let n = v.len(); Array::from_vec(v, &[n]).expect("length matches") }
    /// A 0-d array, i.e. a typed numpy scalar such as `np.float32(3)`. Unlike [`Scalar`] it takes part in promotion.
    pub fn scalar<T: El>(x: T) -> Array { Array::from_vec(vec![x], &[]).expect("one element") }
    /// Raw little-endian bytes read as `dt` (`np.frombuffer`, but copied).
    pub fn from_bytes(b: &[u8], dt: DType) -> Res<Array> {
        if b.len() % dt.size() != 0 { bail!("ValueError: buffer size {} is not a multiple of the {}-byte element", b.len(), dt.size()) }
        let a = Array::zeros(&[b.len() / dt.size()], dt)?;
        unsafe { std::ptr::copy_nonoverlapping(b.as_ptr(), a.ptr::<u8>(), b.len()) };
        if dt == DType::Bool { for i in 0..b.len() { unsafe { *a.ptr::<u8>().add(i) = (b[i] != 0) as u8 } } }
        Ok(a)
    }
    pub fn shape(&self) -> &[usize] { &self.shape }
    /// Strides in elements, not bytes.
    pub fn strides(&self) -> &[isize] { &self.strides }
    pub fn ndim(&self) -> usize { self.shape.len() }
    /// Number of elements.
    pub fn size(&self) -> usize { self.shape.iter().product() }
    pub fn dtype(&self) -> DType { self.dt }
    /// False for `broadcast_to` results.
    pub fn writeable(&self) -> bool { !self.ro }
    /// `len(a)`.
    pub fn len0(&self) -> Res<usize> { self.shape.first().copied().ok_or_else(|| Error("TypeError: len() of unsized object".into())) }

    /// address of the first element; T is only the pointer type
    pub(crate) fn ptr<T>(&self) -> *mut T { unsafe { self.buf.p.offset(self.off * self.dt.size() as isize) as *mut T } }
    pub(crate) fn view(&self, off: isize, shape: Vec<usize>, strides: Vec<isize>) -> Array {
        Array { buf: self.buf.clone(), off, shape, strides, dt: self.dt, ro: self.ro }
    }
    pub(crate) fn check_write(&self) -> Res<()> {
        if self.ro { bail!("ValueError: assignment destination is read-only (it is a broadcast view; use .copy())") }
        Ok(())
    }
    /// One block in C order without gaps.
    pub fn is_contiguous(&self) -> bool {
        let mut want = 1;
        self.size() == 0 || self.shape.iter().zip(&self.strides).rev().all(|(&n, &s)| { let ok = n == 1 || s == want; want *= n as isize; ok })
    }
    /// Lowest and highest element offset touched
    fn extent(&self) -> (isize, isize) {
        let (mut lo, mut hi) = (self.off, self.off);
        for (&n, &s) in self.shape.iter().zip(&self.strides) { let d = (n as isize - 1) * s; if d < 0 { lo += d } else { hi += d } }
        (lo, hi)
    }
    /// True when writing one may change the other (bounds check only, like `np.may_share_memory`).
    pub fn may_share_memory(&self, o: &Array) -> bool {
        if !Rc::ptr_eq(&self.buf, &o.buf) || self.size() == 0 || o.size() == 0 { return false; }
        let ((a, b), (c, d)) = (self.extent(), o.extent());
        a <= d && c <= b
    }
    /// Exactly the same elements in the same order.
    pub fn same_view(&self, o: &Array) -> bool { Rc::ptr_eq(&self.buf, &o.buf) && self.off == o.off && self.shape == o.shape && self.strides == o.strides }

    /// The elements in C order, converted to T.
    pub fn to_vec<T: El>(&self) -> Vec<T> {
        let mut v = vec![T::default(); self.size()];
        iter::read_all(self, &mut v);
        v
    }
    /// The elements in place, when contiguous and of type T.
    /// # Safety
    /// Nothing may write to this array or any view of it while the slice lives.
    pub unsafe fn as_slice<T: El>(&self) -> Option<&[T]> {
        (self.dt == T::DT && self.is_contiguous()).then(|| std::slice::from_raw_parts(self.ptr::<T>(), self.size()))
    }
    /// as_slice when possible, else to_vec; for kernels that finish reading before anything is written
    pub(crate) fn values<T: El>(&self) -> std::borrow::Cow<'_, [T]> { match unsafe { self.as_slice() } { Some(s) => s.into(), None => self.to_vec().into() } }
    /// The slice of an array nobody else has seen yet
    pub(crate) fn fresh_mut<T: El>(&mut self) -> &mut [T] {
        assert!(self.dt == T::DT && self.is_contiguous() && Rc::strong_count(&self.buf) == 1);
        unsafe { std::slice::from_raw_parts_mut(self.ptr::<T>(), self.size()) }
    }
    /// Raw little-endian bytes in C order (`tobytes`).
    pub fn to_bytes(&self) -> Vec<u8> {
        by_dt!(self.dt, T => { let v = self.to_vec::<T>(); unsafe { std::slice::from_raw_parts(v.as_ptr() as *const u8, std::mem::size_of_val(&v[..])) }.to_vec() })
    }
    /// Element at a flat C-order index; None past the end.
    pub fn at(&self, mut flat: usize) -> Option<Scalar> {
        if flat >= self.size() { return None; }
        let mut o = 0;
        for (&n, &s) in self.shape.iter().zip(&self.strides).rev() { o += (flat % n) as isize * s; flat /= n; }
        Some(by_dt!(self.dt, T => unsafe { *self.ptr::<T>().offset(o) }.scalar()))
    }
    /// The only element (`float(a)`, `a.item()`).
    pub fn item(&self) -> Res<Scalar> {
        if self.size() != 1 { bail!("ValueError: can only convert an array of size 1 to a Python scalar, this one has shape {}", tup(&self.shape)) }
        Ok(self.at(0).unwrap())
    }
    /// `if a:`; an error for more than one element.
    pub fn truth(&self) -> Res<bool> {
        if self.size() != 1 { bail!("ValueError: The truth value of an array with shape {} is ambiguous. Use a.any() or a.all()", tup(&self.shape)) }
        Ok(self.item()?.f64() != 0.0)
    }

    /// A contiguous copy.
    pub fn copy(&self) -> Array { self.astype(self.dt).expect("a second array of this size") }
    /// A converted copy (always a copy, like numpy's default).
    pub fn astype(&self, dt: DType) -> Res<Array> {
        let a = Array::zeros(&self.shape, dt)?;
        iter::copy(&a, self);
        Ok(a)
    }
    /// This array when it already has the dtype, else a converted copy (`np.asarray(a, dt)`).
    pub fn as_type(&self, dt: DType) -> Res<Array> { if dt == self.dt { Ok(self.clone()) } else { self.astype(dt) } }
    /// Sets every element; an integer outside the dtype's range is an error, a float is truncated.
    pub fn fill(&self, x: impl Into<Scalar>) -> Res<()> { self.assign(x.into()) }
    /// `self[...] = value`, broadcasting and converting.
    pub fn assign<'a>(&self, value: impl Into<Operand<'a>>) -> Res<()> {
        self.check_write()?;
        let v = value.into().array_as(self.dt)?;
        if v.same_view(self) { return Ok(()); }
        let v = v.broadcast_into(&self.shape)?;
        iter::copy(self, &if v.may_share_memory(self) { v.copy() } else { v });
        Ok(())
    }
    /// like broadcast_to, but extra leading axes of length 1 are dropped, as assignment allows
    pub(crate) fn broadcast_into(&self, shape: &[usize]) -> Res<Array> {
        let mut v = self.clone();
        while v.ndim() > shape.len() && v.shape[0] == 1 { v.shape.remove(0); v.strides.remove(0); }
        v.broadcast_to(shape).map_err(|_| Error(format!("ValueError: could not broadcast input array from shape {} into shape {}", tup(&self.shape), tup(shape))))
    }
    /// A read-only view stretched to `shape`.
    pub fn broadcast_to(&self, shape: &[usize]) -> Res<Array> {
        let extra = shape.len().wrapping_sub(self.ndim());
        if self.ndim() > shape.len() || shape.len() > MAX_NDIM || self.shape.iter().zip(shape.iter().skip(extra)).any(|(&a, &b)| a != b && a != 1)
            || shape.iter().try_fold(8usize, |n, &d| n.checked_mul(d.max(1))).is_none() {
            bail!("ValueError: cannot broadcast array of shape {} to shape {}", tup(&self.shape), tup(shape))
        }
        // copying such a view must not be able to abort the process, so ask for the memory once, untouched
        if shape.iter().product::<usize>() > (1 << 28).max(self.size()) { Array::zeros(shape, DType::F64)?; }
        let st = (0..shape.len()).map(|i| if i < extra || self.shape[i - extra] != shape[i] || shape[i] == 1 { 0 } else { self.strides[i - extra] }).collect();
        let mut v = self.view(self.off, shape.to_vec(), st);
        v.ro = true;
        Ok(v)
    }
    /// Reorders axes; None reverses them.
    pub fn transpose(&self, axes: Option<&[isize]>) -> Res<Array> {
        let n = self.ndim();
        let ax: Vec<usize> = match axes { None => (0..n).rev().collect(), Some(a) => a.iter().map(|&x| norm_axis(x, n)).collect::<Res<_>>()? };
        if ax.len() != n || (0..n).any(|i| !ax.contains(&i)) { bail!("ValueError: axes {} do not name each of the {n} axes once", tup(&ax)) }
        Ok(self.view(self.off, ax.iter().map(|&i| self.shape[i]).collect(), ax.iter().map(|&i| self.strides[i]).collect()))
    }
    /// `a.T`.
    pub fn t(&self) -> Array { self.transpose(None).expect("reversal is a permutation") }
    pub fn swapaxes(&self, a: isize, b: isize) -> Res<Array> {
        let (a, b) = (norm_axis(a, self.ndim())?, norm_axis(b, self.ndim())?);
        let mut v = self.clone();
        v.shape.swap(a, b);
        v.strides.swap(a, b);
        Ok(v)
    }
    pub fn moveaxis(&self, from: isize, to: isize) -> Res<Array> {
        let (a, b) = (norm_axis(from, self.ndim())?, norm_axis(to, self.ndim())?);
        let mut v = self.clone();
        let (n, s) = (v.shape.remove(a), v.strides.remove(a));
        v.shape.insert(b, n);
        v.strides.insert(b, s);
        Ok(v)
    }
    pub fn expand_dims(&self, axis: isize) -> Res<Array> {
        if self.ndim() == MAX_NDIM { bail!("ValueError: maximum supported dimension for an ndarray is {MAX_NDIM}") }
        let a = norm_axis(axis, self.ndim() + 1)?;
        let mut v = self.clone();
        v.shape.insert(a, 1);
        v.strides.insert(a, 0);
        Ok(v)
    }
    /// Drops one axis of length 1, or all of them.
    pub fn squeeze(&self, axis: Option<isize>) -> Res<Array> {
        let one = match axis { None => None, Some(a) => Some(norm_axis(a, self.ndim())?) };
        if let Some(a) = one { if self.shape[a] != 1 { bail!("ValueError: cannot select an axis to squeeze out which has size not equal to one: axis {a} has {}", self.shape[a]) } }
        let keep: Vec<usize> = (0..self.ndim()).filter(|&i| one.map_or(self.shape[i] != 1, |a| i != a)).collect();
        Ok(self.view(self.off, keep.iter().map(|&i| self.shape[i]).collect(), keep.iter().map(|&i| self.strides[i]).collect()))
    }
    /// A view when the memory layout allows it, else a copy. One dimension may be -1.
    pub fn reshape(&self, shape: &[isize]) -> Res<Array> {
        let bad = || Error(format!("ValueError: cannot reshape array of size {} into shape {}", self.size(), tup(shape)));
        if shape.iter().filter(|&&d| d < 0).count() > 1 { bail!("ValueError: can only specify one unknown dimension") }
        if shape.len() > MAX_NDIM { bail!("ValueError: maximum supported dimension for an ndarray is {MAX_NDIM}") }
        let known = shape.iter().filter(|&&d| d >= 0).try_fold(1usize, |n, &d| n.checked_mul(d as usize)).ok_or_else(bad)?;
        let auto = shape.iter().any(|&d| d < 0);
        if auto && (known == 0 || self.size() % known != 0) || !auto && known != self.size() || shape.iter().try_fold(8isize, |n, &d| n.checked_mul(d.max(1))).is_none() { return Err(bad()); }
        let new: Vec<usize> = shape.iter().map(|&d| if d < 0 { self.size() / known } else { d as usize }).collect();
        let strides = if self.is_contiguous() { Some(c_strides(&new)) } else { self.split_strides(&new) };
        Ok(match strides { Some(s) => self.view(self.off, new, s), None => { let mut c = self.astype(self.dt)?; c.strides = c_strides(&new); c.shape = new; c } })
    }
    /// strides for `new` over the same memory, when each group of old axes that merges or splits is itself contiguous
    fn split_strides(&self, new: &[usize]) -> Option<Vec<isize>> {
        let old: Vec<(usize, isize)> = self.shape.iter().copied().zip(self.strides.iter().copied()).filter(|d| d.0 != 1).collect();
        let mut out = vec![0isize; new.len()];
        let (mut i, mut j) = (0, 0);
        while j < new.len() && i < old.len() {
            let (mut a, mut b, i0, j0) = (old[i].0, new[j], i, j);
            (i, j) = (i + 1, j + 1);
            // both shapes hold the same number of elements, so the products meet before either runs out
            while a != b { if b < a { b *= new[j]; j += 1; } else { a *= old[i].0; i += 1; } }
            if (i0 + 1..i).any(|k| old[k - 1].1 != old[k].1 * old[k].0 as isize) { return None; }
            let mut s = old[i - 1].1;
            for k in (j0..j).rev() { out[k] = s; s *= new[k] as isize; }
        }
        Some(out)
    }
    /// 1-d: a view when contiguous, else a copy.
    pub fn ravel(&self) -> Array { if self.is_contiguous() { self.view(self.off, vec![self.size()], vec![1]) } else { self.flatten() } }
    /// 1-d copy.
    pub fn flatten(&self) -> Array { self.copy().ravel() }
}
