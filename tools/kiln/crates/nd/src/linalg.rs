//! Products and linear algebra. Results agree with numpy to a few ulp; numpy's own last bits depend on its BLAS build.
use crate::*;
use base::par;

fn fma_dot(a: &[f64], b: &[f64]) -> f64 {
    let (mut l, m) = ([0f64; 8], a.len() / 8 * 8);
    for (x, y) in a[..m].chunks_exact(8).zip(b[..m].chunks_exact(8)) { for k in 0..8 { l[k] = x[k].mul_add(y[k], l[k]); } }
    let s = ((l[0] + l[4]) + (l[2] + l[6])) + ((l[1] + l[5]) + (l[3] + l[7]));
    a[m..].iter().zip(&b[m..]).fold(s, |s, (x, y)| x.mul_add(*y, s))
}
macro_rules! gemm { ($name:ident, $t:ty, $mul:expr) => {
    /// c (n x m, zero) = a (n x k) * b (k x m)
    fn $name(a: &[$t], b: &[$t], c: &mut [$t], k: usize, m: usize) {
        let mul = $mul;
        // shortcut: no cache blocking, upgrade when matrices beyond ~1000 x 1000 matter
        par::chunks(c, m * (32768 / (k * m).max(1)).max(1), |i, c| {
            let i0 = i * (32768 / (k * m).max(1)).max(1);
            if (k, m) == (3, 3) {
                // rotating a vector list; fixed sizes unroll completely
                let b: &[$t; 9] = b.try_into().unwrap();
                for (o, a) in c.chunks_exact_mut(3).zip(a[i0 * 3..].chunks_exact(3)) { for j in 0..3 { o[j] = mul(a[2], b[6 + j], mul(a[1], b[3 + j], a[0] * b[j])); } }
                return;
            }
            for (r, o) in c.chunks_exact_mut(m).enumerate() {
                let a = &a[(i0 + r) * k..][..k];
                let mut j = 0;
                while j + 4 <= k {
                    let (p, q) = (&a[j..j + 4], &b[j * m..(j + 4) * m]);
                    let ((b0, b1), (b2, b3)) = (q[..2 * m].split_at(m), q[2 * m..].split_at(m));
                    for (o, (((x, y), z), w)) in o.iter_mut().zip(b0.iter().zip(b1).zip(b2).zip(b3)) { *o = mul(p[3], *w, mul(p[2], *z, mul(p[1], *y, mul(p[0], *x, *o)))); }
                    j += 4;
                }
                for j in j..k { for (o, x) in o.iter_mut().zip(&b[j * m..][..m]) { *o = mul(a[j], *x, *o); } }
            }
        });
    }
} }
gemm!(gemm64, f64, |a: f64, b: f64, c: f64| a.mul_add(b, c));
gemm!(gemm32, f32, |a: f32, b: f32, c: f32| a.mul_add(b, c));
gemm!(gemmi, i64, |a: i64, b: i64, c: i64| a.wrapping_mul(b).wrapping_add(c));

/// `a @ b` with numpy's rules for 1-d operands and stacks of matrices.
pub fn matmul(a: &Array, b: &Array) -> Res<Array> {
    if a.ndim() == 0 || b.ndim() == 0 { bail!("ValueError: matmul: Input operand does not have enough dimensions (a scalar); use *") }
    let (x, y) = (if a.ndim() == 1 { a.expand_dims(0)? } else { a.clone() }, if b.ndim() == 1 { b.expand_dims(1)? } else { b.clone() });
    let (p, q) = (x.ndim() - 2, y.ndim() - 2);
    let (n, k, k2, m) = (x.shape[p], x.shape[p + 1], y.shape[q], y.shape[q + 1]);
    if k != k2 { bail!("ValueError: matmul: Input operand 1 has a mismatch in its core dimension 0: shapes {} and {} (size {k2} is different from {k})", tup(&a.shape), tup(&b.shape)) }
    let batch = broadcast_shape(&x.shape[..p], &y.shape[..q])?;
    let dt = promote(a.dt, b.dt);
    let mut out = Array::zeros(&[&batch[..], &[n, m]].concat(), if dt.is_float() { dt } else { DType::I64 })?;
    macro_rules! go { ($t:ty, $f:ident) => {{
        let (xs, ys) = (x.broadcast_to(&[&batch[..], &[n, k]].concat())?, y.broadcast_to(&[&batch[..], &[k, m]].concat())?);
        // one matrix on a side is packed once even when the other is a stack
        let (px, py) = (if x.size() == n * k { x.values::<$t>() } else { xs.values() }, if y.size() == k * m { y.values::<$t>() } else { ys.values() });
        if k * n * m > 0 {
            for (i, c) in out.fresh_mut::<$t>().chunks_exact_mut(n * m).enumerate() {
                let at = |v: &[$t], s: usize| if v.len() == s { 0 } else { i * s };
                $f(&px[at(&px, n * k)..][..n * k], &py[at(&py, k * m)..][..k * m], c, k, m);
            }
        }
    }} }
    match dt {
        DType::F64 if m == 1 && batch.is_empty() => { let (u, v) = (x.values::<f64>(), y.values::<f64>()); if k > 0 { par::chunks(out.fresh_mut(), 32768 / k + 1, |c, o| for (i, o) in o.iter_mut().enumerate() { *o = fma_dot(&u[(c * (32768 / k + 1) + i) * k..][..k], &v); }) } }
        DType::F64 => go!(f64, gemm64),
        DType::F32 => go!(f32, gemm32),
        _ => go!(i64, gemmi),
    }
    let mut out = if dt.is_float() { out } else { out.as_type(dt)? };
    if b.ndim() == 1 { out = out.squeeze(Some(-1))?; }
    if a.ndim() == 1 { out = out.squeeze(Some(if b.ndim() == 1 { -1 } else { -2 }))?; }
    Ok(out)
}
/// `np.dot`.
pub fn dot(a: &Array, b: &Array) -> Res<Array> {
    if a.ndim() == 0 || b.ndim() == 0 { return binary(Bin::Mul, a, b); }
    if b.ndim() <= 2 { return matmul(a, b).map_err(|_| Error(format!("ValueError: shapes {} and {} not aligned", tup(&a.shape), tup(&b.shape)))); }
    // sum over the last axis of a and the second to last of b, all other axes side by side
    let b2 = b.moveaxis(-2, 0)?;
    let (rest, k) = (b2.shape[1..].to_vec(), b2.shape[0] as isize);
    let shape: Vec<isize> = a.shape[..a.ndim() - 1].iter().chain(&rest).map(|&d| d as isize).collect();
    matmul(a, &b2.reshape(&[k, rest.iter().product::<usize>() as isize])?)?.reshape(&shape)
}
/// `np.outer`.
pub fn outer(a: &Array, b: &Array) -> Res<Array> { binary(Bin::Mul, &a.ravel().expand_dims(1)?, &b.ravel()) }
/// `np.kron`.
pub fn kron(a: &Array, b: &Array) -> Res<Array> {
    let n = a.ndim().max(b.ndim());
    let at = |s: &[usize], i: usize| if i + s.len() >= n { s[i + s.len() - n] as isize } else { 1 };
    let (mut x, mut y, mut end) = (vec![], vec![], vec![]);
    for i in 0..n { let (p, q) = (at(&a.shape, i), at(&b.shape, i)); x.extend([p, 1]); y.extend([1, q]); end.push(p * q); }
    binary(Bin::Mul, &a.reshape(&x)?, &b.reshape(&y)?)?.reshape(&end)
}
/// `np.einsum(spec, *arrays)`: letters, repeated letters (diagonals) and an optional `->`; no `...`.
pub fn einsum(spec: &str, args: &[&Array]) -> Res<Array> {
    let s: String = spec.chars().filter(|c| !c.is_whitespace()).collect();
    let (ins, out) = match s.split_once("->") { Some((a, b)) => (a, Some(b)), None => (&s[..], None) };
    let terms: Vec<Vec<char>> = ins.split(',').map(|t| t.chars().collect()).collect();
    if let Some(c) = ins.chars().chain(out.unwrap_or("").chars()).find(|c| !c.is_ascii_alphabetic() && *c != ',') { bail!("ValueError: einsum: '{c}' is not supported in '{spec}'; use letters, commas and '->'") }
    if terms.len() != args.len() { bail!("ValueError: einsum: '{spec}' names {} operands but {} were given", terms.len(), args.len()) }
    let count = |c: char| ins.chars().filter(|&d| d == c).count();
    let out: Vec<char> = match out { Some(o) => o.chars().collect(), None => { let mut v: Vec<char> = ins.chars().filter(|&c| c != ',' && count(c) == 1).collect(); v.sort(); v } };
    if let Some(c) = out.iter().find(|&&c| count(c) == 0 || out.iter().filter(|&&d| d == c).count() > 1) { bail!("ValueError: einsum: output letter '{c}' must appear once in the output and at least once in an input") }
    let mut dim = std::collections::BTreeMap::new();
    let dt = args.iter().fold(DType::Bool, |d, a| promote(d, a.dt));
    // each operand with every letter once
    let mut ops = vec![];
    for (t, a) in terms.iter().zip(args) {
        if t.len() != a.ndim() { bail!("ValueError: einsum: '{}' has {} letters but the operand has shape {}", t.iter().collect::<String>(), t.len(), tup(&a.shape)) }
        let (mut l, mut sh, mut st) = (vec![], vec![], vec![]);
        for (i, &c) in t.iter().enumerate() {
            let n = *dim.entry(c).or_insert(a.shape[i]);
            if n != a.shape[i] { bail!("ValueError: einsum: letter '{c}' stands for sizes {n} and {}", a.shape[i]) }
            match l.iter().position(|&x| x == c) { Some(k) => st[k] += a.strides[i], None => { l.push(c); sh.push(n); st.push(a.strides[i]); } }
        }
        ops.push((l, a.view(a.off, sh, st).as_type(dt)?));
    }
    let mut ops = ops.into_iter();
    let (mut l, mut a) = ops.next().unwrap();
    let mut left: Vec<_> = ops.collect();
    loop {
        // letters nobody needs any more are summed away
        let needed = |c: &char| out.contains(c) || left.iter().any(|o| o.0.contains(c));
        let gone: Vec<isize> = (0..l.len()).filter(|&i| !needed(&l[i])).map(|i| i as isize).collect();
        if !gone.is_empty() { a = a.sum(Some(&gone), false)?.as_type(dt)?; l.retain(needed); }
        if left.is_empty() { break; }
        let (m, b) = left.remove(0);
        let later = |c: &char| out.contains(c) || left.iter().any(|o| o.0.contains(c));
        let pick = |v: &[char], f: &dyn Fn(&char) -> bool| v.iter().copied().filter(|c| f(c)).collect::<Vec<char>>();
        let batch = pick(&l, &|c| m.contains(c) && later(c));
        let sum = pick(&l, &|c| m.contains(c) && !later(c));
        let (fa, fb) = (pick(&l, &|c| !m.contains(c)), pick(&m, &|c| !l.contains(c)));
        let lay = |x: &Array, from: &[char], g: [&[char]; 3]| {
            let ax: Vec<isize> = g.concat().iter().map(|c| from.iter().position(|d| d == c).unwrap() as isize).collect();
            let sh: Vec<isize> = g.iter().map(|g| g.iter().map(|c| dim[c]).product::<usize>() as isize).collect();
            x.transpose(Some(&ax))?.reshape(&sh)
        };
        let (x, y) = (lay(&a, &l, [&batch, &fa, &sum])?, lay(&b, &m, [&batch, &sum, &fb])?);
        let n = x.shape[2];
        a = if fa.is_empty() && fb.is_empty() && n <= 16 {
            // many short dot products
            let mut out = Array::zeros(&[x.shape[0]], dt)?;
            by_dt!(dt, T => {
                let (x, y, per) = (x.values::<T>(), y.values::<T>(), (1usize << 15).div_ceil(n.max(1)));
                par::chunks(out.fresh_mut::<T>(), per, |c, o| for (i, o) in o.iter_mut().enumerate() {
                    let r = (c * per + i) * n..(c * per + i + 1) * n;
                    let xy = x[r.clone()].iter().zip(&y[r]);
                    *o = if T::DT.is_float() { T::of_f(xy.fold(0.0, |s, (a, b)| s + a.f() * b.f())) } else { T::of_i(xy.fold(0, |s: i64, (a, b)| s.wrapping_add(a.i().wrapping_mul(b.i())))) };
                })
            });
            out
        } else { matmul(&x, &y)? };
        l = [batch, fa, fb].concat();
        a = a.reshape(&l.iter().map(|c| dim[c] as isize).collect::<Vec<_>>())?;
    }
    Ok(a.transpose(Some(&out.iter().map(|c| l.iter().position(|d| d == c).unwrap() as isize).collect::<Vec<_>>()))?.copy())
}

/// Order of a [`norm`].
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Ord { Two, One, Inf, NegInf, Zero, P(f64), Fro }
/// `np.linalg.norm(a, ord, axis, keepdims)` for vectors (axis None = all elements) and the Frobenius norm of matrices.
pub fn norm(a: &Array, ord: Ord, axes: Option<&[isize]>, keepdims: bool) -> Res<Array> {
    let a = a.as_type(if a.dt.is_float() { a.dt } else { DType::F64 })?;
    if axes.is_some_and(|x| x.len() > 1) && !matches!(ord, Ord::Two | Ord::Fro) || axes.is_none() && a.ndim() > 1 && !matches!(ord, Ord::Two | Ord::Fro) { bail!("ValueError: norm over several axes supports the Frobenius norm only; pass one axis") }
    match ord {
        Ord::Two | Ord::Fro => {
            if a.shape.last() == Some(&3) && matches!(axes, Some(&[x]) if norm_axis(x, a.ndim())? == a.ndim() - 1) {
                // vector lists, without the temporary for the squares
                let mut s = a.shape.clone();
                *s.last_mut().unwrap() = 1;
                let mut o = Array::zeros(&s, a.dt)?;
                macro_rules! go { ($t:ty) => {{
                    let v = a.values::<$t>();
                    par::chunks(o.fresh_mut::<$t>(), 16384, |c, o| for (o, v) in o.iter_mut().zip(v[c * 49152..].chunks_exact(3)) { *o = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt(); });
                }} }
                if a.dt == DType::F32 { go!(f32) } else { go!(f64) }
                return if keepdims { Ok(o) } else { o.squeeze(Some(-1)) };
            }
            let r = binary(Bin::Mul, &a, &a)?.sum(axes, keepdims)?;
            unary(Un::Sqrt, &r)
        }
        Ord::One => unary(Un::Abs, &a)?.sum(axes, keepdims),
        Ord::Inf => unary(Un::Abs, &a)?.max(axes, keepdims),
        Ord::NegInf => unary(Un::Abs, &a)?.min(axes, keepdims),
        Ord::Zero => binary(Bin::Ne, &a, 0.0)?.astype(a.dt)?.sum(axes, keepdims),
        Ord::P(p) => binary(Bin::Pow, &binary(Bin::Pow, &unary(Un::Abs, &a)?, p)?.sum(axes, keepdims)?, 1.0 / p),
    }
}

fn square(a: &Array) -> Res<usize> {
    match a.shape[..] { [.., n, m] if n == m => Ok(n), _ => bail!("LinAlgError: Last 2 dimensions of the array must be square, got shape {}", tup(&a.shape)) }
}
fn out_type(a: &Array) -> DType { if a.dt == DType::F32 { DType::F32 } else { DType::F64 } }
/// Gauss elimination with partial pivoting on a (n x n) and b (n x m); returns the determinant, 0 when singular
fn eliminate(a: &mut [f64], b: &mut [f64], n: usize, m: usize) -> f64 {
    let mut det = 1.0;
    for c in 0..n {
        let p = (c..n).fold(c, |p, r| if a[r * n + c].abs() > a[p * n + c].abs() { r } else { p });
        let d = a[p * n + c];
        det *= if p != c { -d } else { d };
        if d == 0.0 || d.is_nan() { return if d == 0.0 { 0.0 } else { d }; }
        if p != c { for k in 0..n { a.swap(p * n + k, c * n + k); } for k in 0..m { b.swap(p * m + k, c * m + k); } }
        for r in c + 1..n {
            // no fused multiply-add: it leaves a tiny pivot where a singular matrix gives an exact zero
            let f = a[r * n + c] / d;
            if f == 0.0 { continue; }
            for k in c..n { a[r * n + k] -= f * a[c * n + k]; }
            for k in 0..m { b[r * m + k] -= f * b[c * m + k]; }
        }
    }
    det
}
/// `np.linalg.det`, also for stacks of matrices.
pub fn det(a: &Array) -> Res<Array> {
    let n = square(a)?;
    let mut v = a.to_vec::<f64>();
    let d: Vec<f64> = if n == 0 { vec![1.0; a.shape[..a.ndim() - 2].iter().product()] } else { v.chunks_exact_mut(n * n).map(|m| eliminate(m, &mut [], n, 0)).collect() };
    Array::from_vec(d, &a.shape[..a.ndim() - 2])?.as_type(out_type(a))
}
/// `np.linalg.solve(a, b)`; `b` is a vector or a matrix of right-hand sides (or a stack matching `a`).
pub fn solve(a: &Array, b: &Array) -> Res<Array> {
    let n = square(a)?;
    let bb = if b.ndim() == 1 { b.expand_dims(1)? } else { b.clone() };
    let bad = || Error(format!("ValueError: solve: shapes {} and {} do not match", tup(&a.shape), tup(&b.shape)));
    if bb.ndim() < 2 || bb.shape[bb.ndim() - 2] != n { return Err(bad()); }
    let (m, lead) = (bb.shape[bb.ndim() - 1], broadcast_shape(&a.shape[..a.ndim() - 2], &bb.shape[..bb.ndim() - 2]).map_err(|_| bad())?);
    let full = |x: &Array, k: usize| x.broadcast_to(&[&lead[..], &[n, k]].concat())?.astype(DType::F64);
    let (l, x) = (full(a, n)?, full(&bb, m)?);
    let (mut l, mut x) = (l.to_vec::<f64>(), x.to_vec::<f64>());
    if n * m > 0 {
        for (l, x) in l.chunks_exact_mut(n * n).zip(x.chunks_exact_mut(n * m)) {
            if eliminate(l, x, n, m) == 0.0 && (0..n).any(|i| l[i * n + i] == 0.0) { bail!("LinAlgError: Singular matrix") }
            for r in (0..n).rev() { for k in 0..m {
                let s = (r + 1..n).fold(x[r * m + k], |s, c| (-l[r * n + c]).mul_add(x[c * m + k], s));
                x[r * m + k] = s / l[r * n + r];
            } }
        }
    }
    let x = Array::from_vec(x, &[&lead[..], &[n, m]].concat())?;
    (if b.ndim() == 1 { x.squeeze(Some(-1))? } else { x }).as_type(if out_type(a) == DType::F32 && out_type(b) == DType::F32 { DType::F32 } else { DType::F64 })
}
/// `np.linalg.inv`, also for stacks of matrices.
pub fn inv(a: &Array) -> Res<Array> {
    let n = square(a)?;
    solve(a, &eye(n, n, 0, out_type(a))?.broadcast_to(&a.shape)?)
}
fn matrix(a: &Array) -> Res<(usize, usize)> { match a.shape[..] { [n, m] => Ok((n, m)), _ => bail!("LinAlgError: {}-dimensional array given. Array must be two-dimensional", a.ndim()) } }
/// Thin `np.linalg.svd(a, full_matrices=False)`: u, s (falling), vt. Signs of the vectors may differ from LAPACK's.
pub fn svd(a: &Array) -> Res<(Array, Array, Array)> {
    let (n, m) = matrix(a)?;
    if n < m { let (u, s, vt) = svd(&a.t())?; return Ok((vt.t(), s, u.t())); }
    if !unary(Un::IsFinite, a)?.all(None, false)?.truth()? { bail!("LinAlgError: SVD did not converge (the matrix holds NaN or inf)") }
    // one-sided Jacobi: rotate columns until they are orthogonal; columns are stored as rows
    let mut c: Vec<Vec<f64>> = (0..m).map(|j| a.part(1, j, 1).to_vec()).collect();
    let mut v: Vec<Vec<f64>> = (0..m).map(|j| (0..m).map(|i| (i == j) as u8 as f64).collect()).collect();
    for _ in 0..60 {
        let mut worst = 0f64;
        for p in 0..m { for q in p + 1..m {
            let (x, y, z) = (fma_dot(&c[p], &c[p]), fma_dot(&c[q], &c[q]), fma_dot(&c[p], &c[q]));
            if z == 0.0 || z.abs() <= 1e-16 * (x * y).sqrt() { continue; }
            worst = worst.max(z.abs() / (x * y).sqrt());
            let t = (y - x) / (2.0 * z);
            let t = t.signum() / (t.abs() + (1.0 + t * t).sqrt());
            let cs = 1.0 / (1.0 + t * t).sqrt();
            for w in [&mut c, &mut v] {
                let (h, l) = w.split_at_mut(q);
                for (a, b) in h[p].iter_mut().zip(&mut l[0]) { (*a, *b) = (cs * *a - cs * t * *b, cs * t * *a + cs * *b); }
            }
        } }
        if worst < 1e-15 { break; }
    }
    let s: Vec<f64> = c.iter().map(|c| fma_dot(c, c).sqrt()).collect();
    let mut o: Vec<usize> = (0..m).collect();
    o.sort_by(|&a, &b| s[b].total_cmp(&s[a]));
    let tiny = o.first().map_or(0.0, |&i| s[i]) * 1e-300;
    // a zero singular value leaves its u column free: complete the basis
    let mut u: Vec<Vec<f64>> = vec![];
    for &j in &o {
        let mut w: Vec<f64> = c[j].iter().map(|x| x / s[j]).collect();
        let mut e = 0;
        while s[j] <= tiny && e < n {
            w = (0..n).map(|i| (i == e) as u8 as f64).collect();
            for _ in 0..2 { for b in &u { let d = fma_dot(b, &w); for (w, b) in w.iter_mut().zip(b) { *w -= d * b; } } }
            let l = fma_dot(&w, &w).sqrt();
            e += 1;
            if l > 0.5 / (n as f64).sqrt() { for w in &mut w { *w /= l; } break; }
        }
        u.push(w);
    }
    let dt = out_type(a);
    let u = Array::from_vec(u.concat(), &[m, n])?.t().copy();
    let vt = Array::from_vec(o.iter().flat_map(|&j| v[j].iter().copied()).collect(), &[m, m])?;
    Ok((u.as_type(dt)?, Array::vec1(o.iter().map(|&j| s[j]).collect::<Vec<_>>()).as_type(dt)?, vt.as_type(dt)?))
}
/// `np.linalg.eigh`: eigenvalues rising and eigenvectors in columns of a symmetric matrix (lower triangle is read).
pub fn eigh(a: &Array) -> Res<(Array, Array)> {
    let n = square(a)?;
    matrix(a)?;
    let mut m = a.to_vec::<f64>();
    if m.iter().any(|x| !x.is_finite()) { bail!("LinAlgError: Eigenvalues did not converge (the matrix holds NaN or inf)") }
    for i in 0..n { for j in i + 1..n { m[i * n + j] = m[j * n + i]; } }
    let mut v = vec![0f64; n * n];
    for i in 0..n { v[i * n + i] = 1.0; }
    let total = fma_dot(&m, &m);
    for _ in 0..60 {
        let off: f64 = (0..n).map(|i| (0..i).map(|j| m[i * n + j] * m[i * n + j]).sum::<f64>()).sum();
        if off <= total * 1e-34 { break; }
        for p in 0..n { for q in p + 1..n {
            let z = m[p * n + q];
            if z == 0.0 { continue; }
            let t = (m[q * n + q] - m[p * n + p]) / (2.0 * z);
            let t = (if t < 0.0 { -1.0 } else { 1.0 }) / (t.abs() + (1.0 + t * t).sqrt());
            let c = 1.0 / (1.0 + t * t).sqrt();
            let s = c * t;
            for k in 0..n { let (x, y) = (m[k * n + p], m[k * n + q]); m[k * n + p] = c * x - s * y; m[k * n + q] = s * x + c * y; }
            for k in 0..n { let (x, y) = (m[p * n + k], m[q * n + k]); m[p * n + k] = c * x - s * y; m[q * n + k] = s * x + c * y; }
            for k in 0..n { let (x, y) = (v[k * n + p], v[k * n + q]); v[k * n + p] = c * x - s * y; v[k * n + q] = s * x + c * y; }
        } }
    }
    let mut o: Vec<usize> = (0..n).collect();
    o.sort_by(|&a, &b| m[a * n + a].total_cmp(&m[b * n + b]));
    let w: Vec<f64> = o.iter().map(|&i| m[i * n + i]).collect();
    let v: Vec<f64> = (0..n * n).map(|k| v[k / n * n + o[k % n]]).collect();
    let dt = out_type(a);
    Ok((Array::vec1(w).as_type(dt)?, Array::from_vec(v, &[n, n])?.as_type(dt)?))
}
/// `np.linalg.lstsq(a, b)[0]`: least squares by SVD; directions weaker than `rcond` times the strongest are dropped.
pub fn lstsq(a: &Array, b: &Array, rcond: Option<f64>) -> Res<Array> {
    let (n, m) = matrix(a)?;
    if b.ndim() == 0 || b.ndim() > 2 || b.shape[0] != n { bail!("LinAlgError: Incompatible dimensions: {} and {}", tup(&a.shape), tup(&b.shape)) }
    let (u, s, vt) = svd(&a.as_type(DType::F64)?)?;
    let s = s.to_vec::<f64>();
    let cut = rcond.unwrap_or(f64::EPSILON * n.max(m) as f64) * s.first().unwrap_or(&0.0);
    let w = Array::vec1(s.iter().map(|&x| if x > cut { 1.0 / x } else { 0.0 }).collect::<Vec<_>>());
    let scaled = binary(Bin::Mul, &vt.t(), &w)?;
    matmul(&scaled, &matmul(&u.t(), b)?)
}
/// `np.polyfit(x, y, deg)`: coefficients, highest power first.
pub fn polyfit(x: &Array, y: &Array, deg: usize) -> Res<Array> {
    if x.ndim() != 1 || x.size() == 0 || y.ndim() == 0 || y.shape[0] != x.size() { bail!("TypeError: polyfit expects a non-empty 1-d x and a y of the same length, got {} and {}", tup(&x.shape), tup(&y.shape)) }
    let xs = x.to_vec::<f64>();
    let m = deg + 1;
    let mut v = Array::zeros(&[xs.len(), m], DType::F64)?;
    for (r, &x) in v.fresh_mut::<f64>().chunks_exact_mut(m).zip(&xs) { let mut p = 1.0; for c in r.iter_mut().rev() { *c = p; p *= x; } }
    let scale = unary(Un::Sqrt, &binary(Bin::Mul, &v, &v)?.sum(Some(&[0]), false)?)?;
    let scale = where_(&binary(Bin::Eq, &scale, 0.0)?, 1.0, &scale)?;
    let c = lstsq(&binary(Bin::Div, &v, &scale)?, y, Some(xs.len() as f64 * f64::EPSILON))?;
    binary(Bin::Div, &c, &if y.ndim() == 2 { scale.expand_dims(1)? } else { scale })
}
/// `np.polyval(p, x)`.
pub fn polyval<'a>(p: &Array, x: impl Into<Operand<'a>>) -> Res<Array> {
    let x = x.into().array()?;
    let (mut y, p) = (Array::zeros(&x.shape, x.dt)?, p.ravel());
    for i in 0..p.size() { y = binary(Bin::Add, &binary(Bin::Mul, &y, &x)?, &p.get(&[Ix::Int(i as i64)])?)?; }
    Ok(y)
}
