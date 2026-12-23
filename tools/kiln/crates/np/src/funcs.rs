//! The functions of the module and the methods of arrays. A method is the function with the array as first argument.
use crate::{convert::*, host::*};
use nd::{Array, Bin, DType, Ix, Operand, Pad, Red, Scalar, Un};
use script::{Args, Res, Value, Vm};

pub(crate) type F = fn(&mut Vm, Args) -> Res<Value>;
pub(crate) fn method(name: &str) -> Option<F> { METHODS.iter().find(|m| m.0 == name).map(|m| m.1) }

/// arrays only as methods, or with their own calling style there
pub(crate) const METHODS: &[(&str, F)] = &[
    ("sum", |vm, a| reduce(vm, Red::Sum, a.bind("sum(a, axis=None, dtype=None, out=None, keepdims=False)")?)),
    ("copy", |vm, a| { let [a, _] = a.bind("copy(a, order=None)")?; Ok(like(&a, to_array(vm, &a)?.copy())) }),
    ("reshape", reshape),
    ("astype", |vm, a| { let [a, d, copy] = a.bind("astype(a, dtype, copy=True)")?; let (x, d) = (to_array(vm, &a)?, need_dtype(&d)?); Ok(like(&a, if vm.truth(&copy)? { x.astype(d)? } else { x.as_type(d)? })) }),
    ("mean", |vm, a| { let [a, ax, d, out, keep] = a.bind("mean(a, axis=None, dtype=None, out=None, keepdims=False)")?; let (x, ax, keep) = (typed(vm, &a, dtype(&d)?)?, axes(vm, &ax)?, vm.truth(&keep)?); done(x.mean(ax.as_deref(), keep)?, &out) }),
    ("max", |vm, a| extreme(vm, true, a.bind("max(a, axis=None, out=None, keepdims=False, initial=None)")?)),
    ("min", |vm, a| extreme(vm, false, a.bind("min(a, axis=None, out=None, keepdims=False, initial=None)")?)),
    ("ravel", |vm, a| { let [a, order] = a.bind("ravel(a, order=None)")?; c_order(&order, "ravel")?; Ok(array_value(to_array(vm, &a)?.ravel())) }),
    ("any", |vm, a| { let [a, ax, out, keep] = a.bind("any(a, axis=None, out=None, keepdims=False)")?; let (x, ax, keep) = (to_array(vm, &a)?, axes(vm, &ax)?, vm.truth(&keep)?); done(x.any(ax.as_deref(), keep)?, &out) }),
    ("all", |vm, a| { let [a, ax, out, keep] = a.bind("all(a, axis=None, out=None, keepdims=False)")?; let (x, ax, keep) = (to_array(vm, &a)?, axes(vm, &ax)?, vm.truth(&keep)?); done(x.all(ax.as_deref(), keep)?, &out) }),
    ("tolist", |vm, a| { let [a] = a.bind("tolist(a)")?; let a = to_array(vm, &a)?; to_list(vm, &a) }),
    ("item", |vm, mut a| { let k = a.pos.split_off(1.min(a.pos.len())); let [a] = a.bind("item(a)")?; let a = to_array(vm, &a)?; Ok(scalar_value(match k.len() { 0 => a.item()?, 1 if a.ndim() != 1 && k[0].as_i64().is_some() => a.ravel().get(&[Ix::Int(int(&k[0])?)])?.item()?, _ => a.get(&key(vm, &Value::tuple(k))?)?.item()? })) }),
    ("clip", clip), ("round", round), ("__round__", round),
    ("argmax", |vm, a| { let [a, ax, keep] = a.bind("argmax(a, axis=None, *, keepdims=False)")?; Ok(value(to_array(vm, &a)?.argmax(axis(&ax)?, vm.truth(&keep)?)?)) }),
    ("argmin", |vm, a| { let [a, ax, keep] = a.bind("argmin(a, axis=None, *, keepdims=False)")?; Ok(value(to_array(vm, &a)?.argmin(axis(&ax)?, vm.truth(&keep)?)?)) }),
    ("argsort", argsort), ("argpartition", |vm, a| { let [a, k, ax] = a.bind("argpartition(a, kth, axis=-1)")?; Ok(value(to_array(vm, &a)?.argpartition(int(&k)?, axis(&ax)?)?)) }),
    ("sort", |vm, a| { let [a, ax, _] = a.bind("sort(a, axis=-1, kind=None)")?; let a = to_array(vm, &a)?; a.assign(&a.sort(Some(int(&ax)? as isize))?)?; Ok(Value::None) }),
    ("std", |vm, a| spread(vm, true, a.bind("std(a, axis=None, dtype=None, out=None, ddof=0, keepdims=False)")?)),
    ("var", |vm, a| spread(vm, false, a.bind("var(a, axis=None, dtype=None, out=None, ddof=0, keepdims=False)")?)),
    ("prod", |vm, a| reduce(vm, Red::Prod, a.bind("prod(a, axis=None, dtype=None, out=None, keepdims=False)")?)),
    ("cumsum", |vm, a| { let [a, ax, d, out] = a.bind("cumsum(a, axis=None, dtype=None, out=None)")?; done(typed(vm, &a, dtype(&d)?)?.cumsum(axis(&ax)?)?, &out) }),
    ("cumprod", |vm, a| { let [a, ax, d, out] = a.bind("cumprod(a, axis=None, dtype=None, out=None)")?; done(typed(vm, &a, dtype(&d)?)?.cumprod(axis(&ax)?)?, &out) }),
    ("repeat", |vm, a| { let [a, n, ax] = a.bind("repeat(a, repeats, axis=None)")?; let n = ints(vm, &n)?; if n.iter().any(|n| *n < 0) { raise!("ValueError", "repeats may not contain negative values."); } Ok(value(nd::repeat(&to_array(vm, &a)?, &sizes(&n)?, axis(&ax)?)?)) }),
    ("transpose", |vm, mut a| {
        if a.pos.len() > 2 { let v = a.pos.split_off(1); a.pos.push(Value::tuple(v)); }
        let [a, ax] = a.bind("transpose(a, axes=None)")?;
        let ax = axes(vm, &ax)?;
        Ok(array_value(to_array(vm, &a)?.transpose(ax.as_deref())?))
    }),
    ("swapaxes", |vm, a| { let [a, x, y] = a.bind("swapaxes(a, axis1, axis2)")?; Ok(value(to_array(vm, &a)?.swapaxes(int(&x)? as isize, int(&y)? as isize)?)) }),
    ("squeeze", |vm, a| {
        let [a, ax] = a.bind("squeeze(a, axis=None)")?;
        let (mut r, ax) = (to_array(vm, &a)?, axes(vm, &ax)?);
        let Some(ax) = ax else { return Ok(array_value(r.squeeze(None)?)) };
        let n = r.ndim();
        let mut ax = ax.into_iter().map(|x| nd::norm_axis(x, n)).collect::<Result<Vec<_>, _>>()?;
        ax.sort();
        for x in ax.into_iter().rev() { r = r.squeeze(Some(x as isize))?; }
        Ok(array_value(r))
    }),
    ("take", |vm, a| { let [a, i, ax] = a.bind("take(a, indices, axis=None)")?; let i = index_array(vm, &i)?; Ok(value(nd::take(&to_array(vm, &a)?, &i, axis(&ax)?)?)) }),
    ("dot", |vm, a| { let [a, b] = a.bind("dot(a, b)")?; Ok(value(nd::dot(&to_array(vm, &a)?, &to_array(vm, &b)?)?)) }),
    ("searchsorted", |vm, a| {
        let [a, v, side] = a.bind("searchsorted(a, v, side='left')")?;
        let right = match side.text("side")? { "left" => false, "right" => true, s => raise!("ValueError", "search side must be 'left' or 'right' (got '{s}')") };
        Ok(value(nd::searchsorted(&to_array(vm, &a)?, input(vm, &v)?.op(), right)?))
    }),
    ("nonzero", |vm, a| { let [a] = a.bind("nonzero(a)")?; Ok(Value::tuple(nd::nonzero(&to_array(vm, &a)?)?.into_iter().map(array_value).collect())) }),
    ("diagonal", |vm, a| { let [a] = a.bind("diagonal(a)")?; let a = to_array(vm, &a)?; if a.ndim() != 2 { raise!("ValueError", "diag requires an array of two dimensions, not {}", a.ndim()); } Ok(array_value(nd::diag(&a)?)) }),
    ("trace", |vm, a| { let [a] = a.bind("trace(a)")?; let a = to_array(vm, &a)?; if a.ndim() != 2 { raise!("ValueError", "trace requires an array of two dimensions, not {}", a.ndim()); } Ok(value(nd::diag(&a)?.sum(None, false)?)) }),
    ("flatten", |vm, a| { let [a, order] = a.bind("flatten(a, order=None)")?; c_order(&order, "flatten")?; Ok(array_value(to_array(vm, &a)?.flatten())) }),
    ("fill", |vm, a| { let [a, v] = a.bind("fill(a, value)")?; let a = to_array(vm, &a)?; a.assign(input(vm, &v)?.op())?; Ok(Value::None) }),
    ("tobytes", |vm, a| { let [a] = a.bind("tobytes(a)")?; Ok(Value::Bytes(to_array(vm, &a)?.to_bytes().into())) }),
    ("view", |vm, a| { let [a] = a.bind("view(a)")?; Ok(like(&a, to_array(vm, &a)?)) }),
    ("conj", |_, a| { let [a] = a.bind("conj(a)")?; Ok(a) }),
    ("__len__", |vm, a| { let [a] = a.bind("__len__(a)")?; Ok(vm.len(&a)?.into()) }),
    ("__iter__", |vm, a| { let [a] = a.bind("__iter__(a)")?; vm.iter(&a) }),
    ("__abs__", |vm, a| { let [a] = a.bind("abs(a)")?; Ok(value(nd::unary(Un::Abs, &to_array(vm, &a)?)?)) }),
];

/// module functions beside the ufuncs
pub(crate) const FUNCS: &[(&str, F)] = &[
    ("array", |vm, a| {
        let [x, d, _, min] = a.bind("array(object, dtype=None, copy=True, *, ndmin=0)")?;
        let mut r = typed(vm, &x, dtype(&d)?)?;
        while r.ndim() < int(&min)?.min(nd::MAX_NDIM as i64) as usize { r = r.expand_dims(0)?; }
        Ok(array_value(if x.as_host::<Nd>().is_some() { r.copy() } else { r }))
    }),
    ("asarray", |vm, a| { let [x, d] = a.bind("asarray(a, dtype=None)")?; let r = typed(vm, &x, dtype(&d)?)?; Ok(if let Some(n) = x.as_host::<Nd>().filter(|n| n.0.same_view(&r) && n.0.dtype() == r.dtype()) { let _ = n; x } else { array_value(r) }) }),
    ("ascontiguousarray", |vm, a| { let [x, d] = a.bind("ascontiguousarray(a, dtype=None)")?; let r = typed(vm, &x, dtype(&d)?)?; Ok(array_value(if r.is_contiguous() { r } else { r.copy() })) }),
    ("frombuffer", |_, a| { let [b, d] = a.bind("frombuffer(buffer, dtype='float64')")?; let Value::Bytes(b) = &b else { raise!("TypeError", "a bytes-like object is required, not '{}'", b.type_name()) }; Ok(array_value(Array::from_bytes(b, need_dtype(&d)?)?)) }),
    ("zeros", |vm, a| { let [s, d] = a.bind("zeros(shape, dtype=None)")?; fill(vm, &s, None, &d) }),
    ("empty", |vm, a| { let [s, d] = a.bind("empty(shape, dtype=None)")?; fill(vm, &s, None, &d) }),
    ("ones", |vm, a| { let [s, d] = a.bind("ones(shape, dtype=None)")?; fill(vm, &s, Some(Value::Float(1.0)), &d) }),
    ("full", |vm, a| { let [s, x, d] = a.bind("full(shape, fill_value, dtype=None)")?; fill(vm, &s, Some(x), &d) }),
    ("zeros_like", |vm, a| { let [a, d, s] = a.bind("zeros_like(a, dtype=None, *, shape=None)")?; fill_like(vm, &a, Value::Int(0), &d, &s) }),
    ("empty_like", |vm, a| { let [a, d, s] = a.bind("empty_like(prototype, dtype=None, *, shape=None)")?; fill_like(vm, &a, Value::Int(0), &d, &s) }),
    ("ones_like", |vm, a| { let [a, d, s] = a.bind("ones_like(a, dtype=None, *, shape=None)")?; fill_like(vm, &a, Value::Int(1), &d, &s) }),
    ("full_like", |vm, a| { let [a, x, d, s] = a.bind("full_like(a, fill_value, dtype=None, *, shape=None)")?; fill_like(vm, &a, x, &d, &s) }),
    ("arange", |_, a| {
        let [start, stop, step, d] = a.bind("arange(start, stop=None, step=1, dtype=None)")?;
        let (start, stop) = if stop.is_none() { (Value::Int(0), start) } else { (start, stop) };
        let r = nd::arange(number(&start)?, number(&stop)?, number(&step)?)?;
        Ok(array_value(match dtype(&d)? { Some(d) => r.as_type(d)?, None => r }))
    }),
    ("linspace", |vm, a| {
        let [start, stop, num, end, d] = a.bind("linspace(start, stop, num=50, endpoint=True, *, dtype=None)")?;
        let n = int(&num)?;
        if n < 0 { raise!("ValueError", "Number of samples, {n}, must be non-negative."); }
        let end = vm.truth(&end)?;
        let r = nd::linspace(input(vm, &start)?.op(), input(vm, &stop)?.op(), n as usize, end)?;
        Ok(array_value(match dtype(&d)? { Some(d) if !d.is_float() => nd::unary(Un::Floor, &r)?.as_type(d)?, Some(d) => r.as_type(d)?, None => r }))
    }),
    ("eye", |_, a| { let [n, m, k, d] = a.bind("eye(N, M=None, k=0, dtype=None)")?; let n = sizes(&[int(&n)?])?[0]; let m = if m.is_none() { n } else { sizes(&[int(&m)?])?[0] }; Ok(array_value(nd::eye(n, m, int(&k)? as isize, dtype(&d)?.unwrap_or(DType::F64))?)) }),
    ("identity", |_, a| { let [n, d] = a.bind("identity(n, dtype=None)")?; let n = sizes(&[int(&n)?])?[0]; Ok(array_value(nd::eye(n, n, 0, dtype(&d)?.unwrap_or(DType::F64))?)) }),
    ("diag", |vm, a| { 
        let [v, k] = a.bind("diag(v, k=0)")?;
        let (v, k) = (to_array(vm, &v)?, int(&k)?.clamp(-1 << 40, 1 << 40)); // farther out is as empty, or as much too big
        if k == 0 { return Ok(array_value(nd::diag(&v)?)); }
        let from = |a: &Array| a.get(&[Ix::Slice(Some((-k).max(0)), None, None), Ix::Slice(Some(k.max(0)), None, None)]);
        if v.ndim() != 1 { return Ok(array_value(nd::diag(&from(&v)?)?)); }
        let n = v.size().saturating_add(k.unsigned_abs() as usize);
        let d = Array::zeros(&[n, n], v.dtype())?;
        let m = nd::diag(&v)?;
        let at = |s: i64| Ix::Slice(Some(s.max(0)), Some(s.max(0) + v.size() as i64), None);
        d.get(&[at(-k), at(k)])?.assign(&m)?;
        Ok(array_value(d))
    }),
    ("stack", |vm, a| { let [l, ax] = a.bind("stack(arrays, axis=0)")?; Ok(array_value(nd::stack(&arrays(vm, &l)?, int(&ax)? as isize)?)) }),
    ("concatenate", |vm, a| { let [l, ax, d] = a.bind("concatenate(arrays, axis=0, *, dtype=None)")?; let r = nd::concat(&arrays(vm, &l)?, axis(&ax)?)?; Ok(array_value(match dtype(&d)? { Some(d) => r.as_type(d)?, None => r })) }),
    ("vstack", |vm, a| { let [l] = a.bind("vstack(tup)")?; Ok(array_value(nd::vstack(&arrays(vm, &l)?)?)) }),
    ("hstack", |vm, a| { let [l] = a.bind("hstack(tup)")?; Ok(array_value(nd::hstack(&arrays(vm, &l)?)?)) }),
    ("column_stack", |vm, a| { let [l] = a.bind("column_stack(tup)")?; Ok(array_value(nd::column_stack(&arrays(vm, &l)?)?)) }),
    ("append", |vm, a| { let [a, b, ax] = a.bind("append(arr, values, axis=None)")?; Ok(array_value(nd::append(&to_array(vm, &a)?, &to_array(vm, &b)?, axis(&ax)?)?)) }),
    ("where", |vm, a| {
        let [c, x, y] = a.bind("where(condition, x=None, y=None)")?;
        let c = to_array(vm, &c)?;
        if x.is_none() && y.is_none() { return Ok(Value::tuple(nd::nonzero(&c)?.into_iter().map(array_value).collect())); }
        if x.is_none() || y.is_none() { raise!("ValueError", "either both or neither of x and y should be given"); }
        Ok(array_value(nd::where_(&c, input(vm, &x)?.op(), input(vm, &y)?.op())?))
    }),
    ("around", round), ("amax", |vm, a| extreme(vm, true, a.bind("amax(a, axis=None, out=None, keepdims=False, initial=None)")?)), ("amin", |vm, a| extreme(vm, false, a.bind("amin(a, axis=None, out=None, keepdims=False, initial=None)")?)),
    ("sort", |vm, a| { let [a, ax, _] = a.bind("sort(a, axis=-1, kind=None)")?; Ok(array_value(to_array(vm, &a)?.sort(axis(&ax)?)?)) }),
    ("ptp", |vm, a| { let [a, ax, out, keep] = a.bind("ptp(a, axis=None, out=None, keepdims=False)")?; let (x, ax, keep) = (to_array(vm, &a)?, axes(vm, &ax)?, vm.truth(&keep)?); done(x.ptp(ax.as_deref(), keep)?, &out) }),
    ("count_nonzero", |vm, a| { 
        let [a, ax, keep] = a.bind("count_nonzero(a, axis=None, *, keepdims=False)")?;
        let (a, ax) = (to_array(vm, &a)?, axes(vm, &ax)?);
        Ok(if ax.is_none() { a.count_nonzero().into() } else { value(nd::binary(Bin::Ne, &a, 0)?.sum(ax.as_deref(), vm.truth(&keep)?)?) })
    }),
    ("flatnonzero", |vm, a| { let [a] = a.bind("flatnonzero(a)")?; Ok(array_value(nd::flatnonzero(&to_array(vm, &a)?)?)) }),
    ("argwhere", |vm, a| { let [a] = a.bind("argwhere(a)")?; Ok(array_value(nd::stack(&nd::nonzero(&to_array(vm, &a)?)?, 1)?)) }),
    ("median", |vm, a| { let [a, ax, keep] = a.bind("median(a, axis=None, *, keepdims=False)")?; Ok(value(to_array(vm, &a)?.median(axis(&ax)?, vm.truth(&keep)?)?)) }),
    ("percentile", |vm, a| { let [a, q, ax, keep] = a.bind("percentile(a, q, axis=None, *, keepdims=False)")?; Ok(value(to_array(vm, &a)?.percentile(&to_array(vm, &q)?, axis(&ax)?, vm.truth(&keep)?)?)) }),
    ("quantile", |vm, a| { let [a, q, ax, keep] = a.bind("quantile(a, q, axis=None, *, keepdims=False)")?; Ok(value(to_array(vm, &a)?.quantile(&to_array(vm, &q)?, axis(&ax)?, vm.truth(&keep)?)?)) }),
    ("cross", |vm, a| { let [a, b] = a.bind("cross(a, b)")?; Ok(value(nd::cross(&to_array(vm, &a)?, &to_array(vm, &b)?)?)) }),
    ("matmul", |vm, a| { let [a, b] = a.bind("matmul(a, b)")?; Ok(value(nd::matmul(&to_array(vm, &a)?, &to_array(vm, &b)?)?)) }),
    ("outer", |vm, a| { let [a, b] = a.bind("outer(a, b)")?; Ok(value(nd::outer(&to_array(vm, &a)?, &to_array(vm, &b)?)?)) }),
    ("kron", |vm, a| { let [a, b] = a.bind("kron(a, b)")?; Ok(value(nd::kron(&to_array(vm, &a)?, &to_array(vm, &b)?)?)) }),
    ("einsum", |vm, a| {
        if a.pos.is_empty() || !a.kw.is_empty() { raise!("TypeError", "einsum(subscripts, *operands) takes no keyword arguments here"); }
        let v = a.pos[1..].iter().map(|x| to_array(vm, x)).collect::<Res<Vec<_>>>()?;
        Ok(value(nd::einsum(a.pos[0].text("subscripts")?, &v.iter().collect::<Vec<_>>())?))
    }),
    ("interp", |vm, a| {
        let [x, xp, fp, l, r] = a.bind("interp(x, xp, fp, left=None, right=None)")?;
        let end = |v: &Value, n| if v.is_none() { Ok(None) } else { v.num(n).map(Some) };
        Ok(value(nd::interp(input(vm, &x)?.op(), &to_array(vm, &xp)?, &to_array(vm, &fp)?, end(&l, "left")?, end(&r, "right")?)?))
    }),
    ("diff", |vm, a| {
        let [a, n, ax, pre, app] = a.bind("diff(a, n=1, axis=-1, prepend=None, append=None)")?;
        let (pre, app, n) = (opt_input(vm, &pre)?, opt_input(vm, &app)?, int(&n)?);
        if n < 0 { raise!("ValueError", "order must be non-negative but got {n}"); }
        // more rounds than numbers leave nothing, so a huge n needs no huge loop
        let a = to_array(vm, &a)?;
        let most = [&pre, &app].into_iter().flatten().map(|x| match x { In::A(a) => a.size().max(1), In::S(_) => 1 }).sum::<usize>() + a.size() + 1;
        Ok(value(nd::diff(&a, (n as usize).min(most), int(&ax)? as isize, pre.as_ref().map(In::op), app.as_ref().map(In::op))?))
    }),
    ("gradient", |vm, mut a| {
        let sp = a.pos.split_off(1.min(a.pos.len()));
        let [f, ax] = a.bind("gradient(f, *, axis=None)")?;
        let (f, ax) = (to_array(vm, &f)?, axes(vm, &ax)?);
        let sp = sp.iter().map(|v| input(vm, v)).collect::<Res<Vec<_>>>()?;
        let mut r = nd::gradient(&f, &sp.iter().map(In::op).collect::<Vec<_>>(), ax.as_deref())?;
        Ok(if r.len() == 1 { value(r.remove(0)) } else { values(r) })
    }),
    ("meshgrid", |vm, mut a| {
        let l = Value::tuple(std::mem::take(&mut a.pos));
        let [ix] = a.bind("meshgrid(*, indexing='xy')")?;
        let ij = match ix.text("indexing")? { "ij" => true, "xy" => false, _ => raise!("ValueError", "Valid values for `indexing` are 'xy' and 'ij'.") };
        Ok(Value::tuple(nd::meshgrid(&arrays(vm, &l)?, ij)?.into_iter().map(array_value).collect()))
    }),
    ("tile", |vm, a| { let [a, r] = a.bind("tile(A, reps)")?; let r = shape(vm, &r)?; Ok(array_value(nd::tile(&to_array(vm, &a)?, &r)?)) }),
    ("roll", |vm, a| {
        let [a, by, ax] = a.bind("roll(a, shift, axis=None)")?;
        let (a, by, ax) = (to_array(vm, &a)?, ints(vm, &by)?, axes(vm, &ax)?);
        let Some(ax) = ax else { return Ok(array_value(nd::roll(&a, by.iter().sum(), None)?)) };
        if by.len() != ax.len() && by.len() != 1 && ax.len() != 1 { raise!("ValueError", "'shift' and 'axis' should be scalars or sequences of the same length"); }
        let mut r = a.copy();
        if by.is_empty() || ax.is_empty() { return Ok(array_value(r)); }
        for i in 0..by.len().max(ax.len()) { r = nd::roll(&r, by[i.min(by.len() - 1)], Some(ax[i.min(ax.len() - 1)]))?; }
        Ok(array_value(r))
    }),
    ("flip", |vm, a| { let [a, ax] = a.bind("flip(m, axis=None)")?; Ok(array_value(nd::flip(&to_array(vm, &a)?, axis(&ax)?)?)) }),
    ("flipud", |vm, a| { let [a] = a.bind("flipud(m)")?; Ok(array_value(nd::flip(&to_array(vm, &a)?, Some(0))?)) }),
    ("fliplr", |vm, a| { let [a] = a.bind("fliplr(m)")?; Ok(array_value(nd::flip(&to_array(vm, &a)?, Some(1))?)) }),
    ("moveaxis", |vm, a| { let [a, x, y] = a.bind("moveaxis(a, source, destination)")?; Ok(array_value(to_array(vm, &a)?.moveaxis(int(&x)? as isize, int(&y)? as isize)?)) }),
    ("expand_dims", |vm, a| { 
        let [a, x] = a.bind("expand_dims(a, axis)")?;
        let (mut a, x) = (to_array(vm, &a)?, axes(vm, &x)?.unwrap_or_default());
        let n = (a.ndim() + x.len()) as isize;
        let mut x: Vec<isize> = x.into_iter().map(|i| if i < 0 { i + n } else { i }).collect();
        x.sort();
        if x.windows(2).any(|w| w[0] == w[1]) { raise!("ValueError", "repeated axis"); }
        for i in x { a = a.expand_dims(i)?; }
        Ok(array_value(a))
    }),
    ("atleast_1d", |vm, a| { let [a] = a.bind("atleast_1d(a)")?; Ok(array_value(nd::atleast_1d(&to_array(vm, &a)?))) }),
    ("atleast_2d", |vm, a| { let [a] = a.bind("atleast_2d(a)")?; Ok(array_value(nd::atleast_2d(&to_array(vm, &a)?)?)) }),
    ("broadcast_to", |vm, a| { let [a, s] = a.bind("broadcast_to(array, shape)")?; let s = shape(vm, &s)?; Ok(array_value(to_array(vm, &a)?.broadcast_to(&s)?)) }),
    ("broadcast_arrays", |vm, mut a| { let l = Value::tuple(std::mem::take(&mut a.pos)); let [] = a.bind("broadcast_arrays()")?; Ok(Value::tuple(nd::broadcast_arrays(&arrays(vm, &l)?)?.into_iter().map(array_value).collect())) }),
    ("pad", |vm, a| {
        let [a, w, mode, fill] = a.bind("pad(array, pad_width, mode='constant', *, constant_values=0)")?;
        let (a, w) = (to_array(vm, &a)?, to_array(vm, &w)?);
        if w.dtype().is_float() { raise!("TypeError", "`pad_width` must be of integral type."); }
        let v: Vec<i64> = w.broadcast_to(&[a.ndim(), 2])?.to_vec();
        if v.iter().any(|x| *x < 0) { raise!("ValueError", "index can't contain negative values"); }
        let mode = match mode.text("mode")? { "constant" => Pad::Constant(number(&fill)?), "edge" => Pad::Edge, "wrap" => Pad::Wrap, "reflect" => Pad::Reflect, "symmetric" => Pad::Symmetric, m => raise!("ValueError", "mode '{m}' is not supported; use constant, edge, wrap, reflect or symmetric") };
        Ok(array_value(nd::pad(&a, &v.chunks(2).map(|p| (p[0] as usize, p[1] as usize)).collect::<Vec<_>>(), mode)?))
    }),
    ("isin", |vm, a| { let [a, t, _, inv] = a.bind("isin(element, test_elements, assume_unique=False, invert=False)")?; let inv = vm.truth(&inv)?; Ok(array_value(nd::isin(&to_array(vm, &a)?, &to_array(vm, &t)?, inv)?)) }),
    ("lexsort", |vm, a| { let [k, _] = a.bind("lexsort(keys, axis=-1)")?; Ok(array_value(nd::lexsort(&to_array(vm, &k)?)?)) }),
    ("unique", |vm, a| {
        let [a, i, inv, n, ax] = a.bind("unique(ar, return_index=False, return_inverse=False, return_counts=False, axis=None)")?;
        let rows = match axis(&ax)? { None => false, Some(0) => true, Some(x) => raise!("ValueError", "unique works with axis=None or axis=0, not {x}; transpose first") };
        let u = nd::unique(&to_array(vm, &a)?, rows)?;
        let mut out = vec![u.values];
        for (on, v) in [(i, u.index), (inv, u.inverse), (n, u.counts)] { if vm.truth(&on)? { out.push(v); } }
        Ok(if out.len() == 1 { array_value(out.remove(0)) } else { Value::tuple(out.into_iter().map(array_value).collect()) })
    }),
    ("take_along_axis", |vm, a| { let [a, i, ax] = a.bind("take_along_axis(arr, indices, axis)")?; Ok(array_value(nd::take_along_axis(&to_array(vm, &a)?, &to_array(vm, &i)?, axis(&ax)?)?)) }),
    ("put_along_axis", |vm, a| {
        let [a, i, v, ax] = a.bind("put_along_axis(arr, indices, values, axis)")?;
        let Some(a) = a.as_host::<Nd>() else { raise!("TypeError", "put_along_axis writes into its first argument, which must be an array, not {}", a.type_name()) };
        nd::put_along_axis(&a.0, &to_array(vm, &i)?, input(vm, &v)?.op(), int(&ax)? as isize)?;
        Ok(Value::None)
    }),
    ("isscalar", |_, a| { let [a] = a.bind("isscalar(element)")?; Ok((plain(&a).is_some() || matches!(a, Value::Str(_) | Value::Bytes(_)) || a.as_host::<Num>().is_some() || a.as_host::<script::Complex>().is_some()).into()) }),
    ("angle", |vm, a| {
        let [z, deg] = a.bind("angle(z, deg=False)")?;
        let r = match complex1(vm, "angle", &z) { Some(r) => to_array(vm, &r?)?, None => nd::angle(&to_array(vm, &z)?)? };
        Ok(value(if vm.truth(&deg)? { nd::binary(Bin::Mul, &r, 180.0 / std::f64::consts::PI)? } else { r }))
    }),
    ("bincount", |vm, a| {
        let [x, w, n] = a.bind("bincount(x, weights=None, minlength=0)")?;
        let w = opt_input(vm, &w)?.map(In::arr).transpose()?;
        Ok(array_value(nd::bincount(&index_array(vm, &x)?, w.as_ref(), sizes(&[int(&n)?])?[0])?))
    }),
    ("isclose", |vm, a| { 
        let [a, b, r, t, nan] = a.bind("isclose(a, b, rtol=1e-05, atol=1e-08, equal_nan=False)")?;
        let (a, b) = (input(vm, &a)?, input(vm, &b)?);
        let c = nd::isclose(a.op(), b.op(), r.num("rtol")?, t.num("atol")?)?;
        if !vm.truth(&nan)? { return Ok(value(c)); }
        let both = nd::binary(Bin::And, &nd::unary(Un::IsNan, &a.arr()?)?, &nd::unary(Un::IsNan, &b.arr()?)?)?;
        Ok(value(nd::binary(Bin::Or, &c, &both)?))
    }),
    ("allclose", |vm, a| { let [a, b, r, t] = a.bind("allclose(a, b, rtol=1e-05, atol=1e-08)")?; Ok(nd::allclose(input(vm, &a)?.op(), input(vm, &b)?.op(), r.num("rtol")?, t.num("atol")?)?.into()) }),
    ("array_equal", |vm, a| { let [a, b] = a.bind("array_equal(a1, a2)")?; let (a, b) = (to_array(vm, &a)?, to_array(vm, &b)?); Ok((a.shape() == b.shape() && nd::binary(Bin::Eq, &a, &b)?.all(None, false)?.truth()?).into()) }),
    ("modf", |vm, a| { let [x] = a.bind("modf(x)")?; let (f, i) = nd::modf(&to_array(vm, &x)?)?; Ok(Value::pair(value(f), value(i))) }),
    ("nan_to_num", |vm, a| {
        let [x, nan, hi, lo] = a.bind("nan_to_num(x, *, nan=0.0, posinf=None, neginf=None)")?;
        let x = to_array(vm, &x)?;
        if !x.dtype().is_float() { return Ok(value(x.copy())); }
        let big = if x.dtype() == DType::F32 { f32::MAX as f64 } else { f64::MAX };
        let or = |v: &Value, d: f64, n: &str| if v.is_none() { Ok(d) } else { v.num(n) };
        let r = nd::where_(&nd::unary(Un::IsNan, &x)?, nan.num("nan")?, &x)?;
        let r = nd::where_(&nd::binary(Bin::Eq, &r, f64::INFINITY)?, or(&hi, big, "posinf")?, &r)?;
        Ok(value(nd::where_(&nd::binary(Bin::Eq, &r, f64::NEG_INFINITY)?, or(&lo, -big, "neginf")?, &r)?))
    }),
    ("polyfit", |vm, a| { let [x, y, d] = a.bind("polyfit(x, y, deg)")?; let d = int(&d)?; if !(0..=1000).contains(&d) { raise!("ValueError", "expected deg >= 0 (and at most 1000), not {d}"); } Ok(array_value(nd::polyfit(&to_array(vm, &x)?, &to_array(vm, &y)?, d as usize)?)) }),
    ("polyval", |vm, a| { let [p, x] = a.bind("polyval(p, x)")?; Ok(value(nd::polyval(&to_array(vm, &p)?, input(vm, &x)?.op())?)) }),
    ("unravel_index", |vm, a| { let [i, s] = a.bind("unravel_index(indices, shape)")?; let s = shape(vm, &s)?; Ok(values(nd::unravel_index(&index_array(vm, &i)?, &s)?)) }),
    ("unwrap", |vm, a| { let [p, _, ax, period] = a.bind("unwrap(p, discont=None, axis=-1, *, period=6.283185307179586)")?; Ok(array_value(nd::unwrap(&to_array(vm, &p)?, int(&ax)? as isize, period.num("period")?)?)) }),
    ("shape", |vm, a| { let [a] = a.bind("shape(a)")?; Ok(Value::tuple(to_array(vm, &a)?.shape().iter().map(|n| Value::from(*n)).collect())) }),
    ("ndim", |vm, a| { let [a] = a.bind("ndim(a)")?; Ok(to_array(vm, &a)?.ndim().into()) }),
    ("size", |vm, a| { 
        let [a, ax] = a.bind("size(a, axis=None)")?;
        let a = to_array(vm, &a)?;
        let Some(x) = axis(&ax)? else { return Ok(a.size().into()) };
        let i = if x < 0 { x + a.ndim() as isize } else { x };
        match a.shape().get(i as usize) { Some(n) => Ok((*n).into()), None => raise!("IndexError", "tuple index out of range: the array has {} dimensions, axis is {x}", a.ndim()) }
    }),
];
/// methods that are module functions too
/// values in another order would be silently wrong ones
fn c_order(o: &Value, name: &str) -> Res<()> {
    if !o.is_none() && o.as_str() != Some("C") { raise!("ValueError", "{name} supports order='C' only; for 'F' use a.T.{name}()"); }
    Ok(())
}
pub(crate) const SHARED: &[&str] = &["sum", "copy", "reshape", "mean", "max", "min", "ravel", "any", "all", "clip", "round", "argmax", "argmin", "argsort", "argpartition", "std", "var", "prod", "cumsum", "cumprod",
    "repeat", "transpose", "swapaxes", "squeeze", "take", "dot", "searchsorted", "nonzero", "diagonal", "trace"];

/// numpy scalars stay scalars, 0-d arrays stay arrays
fn like(v: &Value, a: Array) -> Value { if v.as_host::<Nd>().is_some() { array_value(a) } else { value(a) } }
/// a result, written to `out` when the script gave one
fn done(r: Array, out: &Value) -> Res<Value> {
    if out.is_none() { return Ok(value(r)); }
    let Some(o) = out.as_host::<Nd>() else { raise!("TypeError", "output must be an array") };
    if o.0.shape() != r.shape() { raise!("ValueError", "output array has shape {}, the result needs {}", tuple(o.0.shape()), tuple(r.shape())); }
    o.0.assign(&r)?;
    Ok(out.clone())
}
fn need_dtype(v: &Value) -> Res<DType> { Ok(dtype(v)?.unwrap_or(DType::F64)) }
fn number(v: &Value) -> Res<Scalar> { if let Some(s) = plain(v) { return Ok(s); } match v.as_i64() { Some(i) => Ok(Scalar::Int(i)), None => Ok(Scalar::Float(v.num("the value")?)) } }
/// an empty list is a float array, but as indices it means no indices
fn index_array(vm: &mut Vm, v: &Value) -> Res<Array> { let a = to_array(vm, v)?; if a.size() == 0 { Ok(a.astype(DType::I64)?) } else { Ok(a) } }
fn reduce(vm: &mut Vm, op: Red, [a, ax, d, out, keep]: [Value; 5]) -> Res<Value> {
    let (x, ax, keep) = (typed(vm, &a, dtype(&d)?)?, axes(vm, &ax)?, vm.truth(&keep)?);
    done(x.reduce(op, ax.as_deref(), keep)?, &out)
}
fn spread(vm: &mut Vm, std: bool, [a, ax, d, out, ddof, keep]: [Value; 6]) -> Res<Value> {
    let (x, ax, keep, dd) = (typed(vm, &a, dtype(&d)?)?, axes(vm, &ax)?, vm.truth(&keep)?, sizes(&[int(&ddof)?])?[0]);
    done(if std { x.std(ax.as_deref(), dd, keep)? } else { x.var(ax.as_deref(), dd, keep)? }, &out)
}
fn extreme(vm: &mut Vm, max: bool, [a, ax, out, keep, initial]: [Value; 5]) -> Res<Value> {
    let (x, ax, keep) = (to_array(vm, &a)?, axes(vm, &ax)?, vm.truth(&keep)?);
    let ax = ax.as_deref();
    done(match (max, initial.is_none()) {
        (true, true) => x.max(ax, keep)?, (false, true) => x.min(ax, keep)?,
        (true, _) => x.max_initial(ax, keep, number(&initial)?)?, (false, _) => x.min_initial(ax, keep, number(&initial)?)?,
    }, &out)
}
fn clip(vm: &mut Vm, a: Args) -> Res<Value> {
    let [a, lo, hi, out, min, max] = a.bind("clip(a, a_min=None, a_max=None, out=None, *, min=None, max=None)")?;
    let (lo, hi) = (opt_input(vm, if lo.is_none() { &min } else { &lo })?, opt_input(vm, if hi.is_none() { &max } else { &hi })?);
    let a = to_array(vm, &a)?;
    if let (Some(In::S(l)), Some(In::S(h))) = (&lo, &hi) {
        let (l, h) = (l.f64(), h.f64());
        // one pass instead of maximum, then minimum; NaN stays
        let r = if l.is_nan() || h.is_nan() { None } else { each(&In::A(a.clone()), &In::S(Scalar::Int(0)), |x, _| { let x = if x < l { l } else { x }; if x > h { h } else { x } }) };
        if let Some(r) = r { return done(r, &out); }
    }
    done(nd::clip(&a, lo.as_ref().map(In::op), hi.as_ref().map(In::op))?, &out)
}
fn round(vm: &mut Vm, a: Args) -> Res<Value> {
    let [a, n, out] = a.bind("round(a, decimals=0, out=None)")?;
    let n = if n.is_none() { 0 } else { int(&n)? };
    done(nd::round(&to_array(vm, &a)?, n.clamp(-400, 400) as i32)?, &out)
}
fn argsort(vm: &mut Vm, a: Args) -> Res<Value> { let [a, ax, _, _] = a.bind("argsort(a, axis=-1, kind=None, *, stable=None)")?; Ok(array_value(to_array(vm, &a)?.argsort(axis(&ax)?)?)) }
/// `a.reshape(3, -1)`, `a.reshape((3, -1))` and `np.reshape(a, (3, -1))`
fn reshape(vm: &mut Vm, mut a: Args) -> Res<Value> {
    if a.pos.len() > 2 { let v = a.pos.split_off(1); a.pos.push(Value::tuple(v)); }
    let [a, s, order] = a.bind("reshape(a, shape, *, order='C')")?;
    if order.as_str() != Some("C") { raise!("ValueError", "reshape supports order='C' only; for 'F' use a.T.reshape(shape[::-1]).T"); }
    let s: Vec<isize> = ints(vm, &s)?.into_iter().map(|i| i as isize).collect();
    Ok(array_value(to_array(vm, &a)?.reshape(&s)?))
}
fn fill(vm: &mut Vm, s: &Value, x: Option<Value>, d: &Value) -> Res<Value> {
    let (s, d) = (shape(vm, s)?, dtype(d)?);
    let Some(x) = x else { return Ok(array_value(Array::zeros(&s, d.unwrap_or(DType::F64))?)) };
    let x = typed(vm, &x, d)?;
    let r = Array::zeros(&s, x.dtype())?;
    r.assign(&x)?;
    Ok(array_value(r))
}
fn fill_like(vm: &mut Vm, a: &Value, x: Value, d: &Value, s: &Value) -> Res<Value> {
    let (a, s) = (to_array(vm, a)?, size(vm, s)?);
    let r = Array::zeros(s.as_deref().unwrap_or(a.shape()), dtype(d)?.unwrap_or(a.dtype()))?;
    r.assign(input(vm, &x)?.op())?;
    Ok(array_value(r))
}

// ---- np.linalg ----
pub(crate) const LINALG: &[(&str, F)] = &[
    ("norm", |vm, a| {
        let [x, ord, ax, keep] = a.bind("norm(x, ord=None, axis=None, keepdims=False)")?;
        let (a, ax, keep) = (to_array(vm, &x)?, axes(vm, &ax)?, vm.truth(&keep)?);
        let matrix = ax.as_ref().map_or(a.ndim(), |x| x.len()) == 2;
        let o = match (&ord, matrix) {
            (Value::None, false) => nd::Ord::Two, (Value::None, true) => nd::Ord::Fro,
            (Value::Str(s), true) if &**s == "fro" => nd::Ord::Fro,
            (v, true) if v.as_f64() == Some(2.0) && a.ndim() == 2 => return Ok(value(nd::svd(&a)?.1.max(None, false)?)),
            (_, true) => raise!("ValueError", "matrix norms take ord=None, 'fro' or 2; for the length of each row use axis=1"),
            (v, _) => match v.as_f64() { Some(2.0) => nd::Ord::Two, Some(1.0) => nd::Ord::One, Some(0.0) => nd::Ord::Zero, Some(f64::INFINITY) => nd::Ord::Inf, Some(f64::NEG_INFINITY) => nd::Ord::NegInf, Some(p) => nd::Ord::P(p), None => raise!("ValueError", "Invalid norm order for vectors: use a number, np.inf or -np.inf") },
        };
        Ok(value(nd::norm(&a, o, ax.as_deref(), keep)?))
    }),
    ("det", |vm, a| { let [a] = a.bind("det(a)")?; Ok(value(nd::det(&to_array(vm, &a)?)?)) }),
    ("inv", |vm, a| { let [a] = a.bind("inv(a)")?; Ok(array_value(nd::inv(&to_array(vm, &a)?)?)) }),
    ("solve", |vm, a| { let [a, b] = a.bind("solve(a, b)")?; Ok(array_value(nd::solve(&to_array(vm, &a)?, &to_array(vm, &b)?)?)) }),
    ("eigh", |vm, a| { let [a] = a.bind("eigh(a)")?; let (w, v) = nd::eigh(&to_array(vm, &a)?)?; Ok(Value::pair(array_value(w), array_value(v))) }),
    ("eigvalsh", |vm, a| { let [a] = a.bind("eigvalsh(a)")?; Ok(array_value(nd::eigh(&to_array(vm, &a)?)?.0)) }),
    ("svd", |vm, a| {
        let [a, full, uv] = a.bind("svd(a, full_matrices=True, compute_uv=True)")?;
        let (a, uv) = (to_array(vm, &a)?, vm.truth(&uv)?);
        if uv && vm.truth(&full)? && a.ndim() == 2 && a.shape()[0] != a.shape()[1] { raise!("ValueError", "svd of a {} matrix needs full_matrices=False here", tuple(a.shape())); }
        let (u, s, vt) = nd::svd(&a)?;
        Ok(if uv { Value::tuple(vec![array_value(u), array_value(s), array_value(vt)]) } else { array_value(s) })
    }),
    ("lstsq", |vm, a| {
        let [a, b, rcond] = a.bind("lstsq(a, b, rcond=None)")?;
        let (a, b, rc) = (to_array(vm, &a)?, to_array(vm, &b)?, if rcond.is_none() { None } else { Some(rcond.num("rcond")?) });
        let x = nd::lstsq(&a, &b, rc)?;
        let s = nd::svd(&a)?.1;
        let (m, n) = (a.shape()[0], a.shape()[1]);
        let top = if s.size() == 0 { 0.0 } else { s.max(None, false)?.item()?.f64() };
        let rank = s.to_vec::<f64>().iter().filter(|v| **v > rc.unwrap_or(f64::EPSILON * m.max(n) as f64) * top).count();
        let e = nd::binary(Bin::Sub, &nd::matmul(&a, &x)?, &b)?;
        let left = if rank == n && m > n { nd::atleast_1d(&nd::binary(Bin::Mul, &e, &e)?.sum(Some(&[0]), false)?) } else { Array::vec1::<f64>(vec![]) };
        Ok(Value::tuple(vec![array_value(x), array_value(left), Value::host(Num { dt: DType::I32, s: Scalar::Int(rank as i64) }), array_value(s)]))
    }),
];

// ---- np.r_, np.c_, np.s_, np.mgrid ----
/// The objects that are indexed instead of called.
pub(crate) enum Trick { R, C, S, Mgrid }
impl script::Host for Trick {
    fn type_name(&self) -> &str { match self { Trick::R => "r_", Trick::C => "c_", Trick::S => "s_", Trick::Mgrid => "mgrid" } }
    fn repr(&self) -> String { format!("<numpy.{}, use it with [...]>", self.type_name()) }
    fn index(&self, _: &Value, vm: &mut Vm, k: &Value) -> Res<Value> {
        if let Trick::S = self { return Ok(k.clone()); }
        let items = if let Value::Tuple(t) = k { t.to_vec() } else { vec![k.clone()] };
        let items = match crate::delegate(vm, self.type_name(), items.into()) { Ok(r) => return r, Err(a) => a.pos };
        if let Some(s) = items.iter().find_map(|v| v.as_str()) { raise!("ValueError", "np.{}['{s}', ...] is not supported; use np.stack or np.concatenate with axis=", self.type_name()); }
        let v = items.iter().map(|v| if let Value::Slice(s) = v { steps(s) } else { to_array(vm, v) }).collect::<Res<Vec<_>>>()?;
        vm.tick(1 + v.iter().map(|a| a.size() as u64).sum::<u64>() / 1024)?;
        Ok(array_value(match self {
            Trick::R => nd::r_(&v)?, Trick::C => nd::c_(&v)?,
            _ => { if !items.iter().all(|k| matches!(k, Value::Slice(_))) { raise!("TypeError", "np.mgrid takes slices: np.mgrid[0:h, 0:w]"); } if let [a] = &v[..] { a.clone() } else { nd::mgrid(&v)? } }
        }))
    }
}
/// a slice as numbers: `0:1:5j` is a linspace with five
fn steps(s: &[Value; 3]) -> Res<Array> {
    let start = if s[0].is_none() { Scalar::Int(0) } else { number(&s[0])? };
    if s[1].is_none() { raise!("ValueError", "the slice needs an end, as in 0:n"); }
    let stop = number(&s[1])?;
    if let Some(n) = s[2].as_host::<script::Complex>() { return Ok(nd::linspace(Operand::Py(start), Operand::Py(stop), n.1.abs().min(1e12) as usize, true)?); }
    Ok(nd::arange(start, stop, if s[2].is_none() { Scalar::Int(1) } else { number(&s[2])? })?)
}
