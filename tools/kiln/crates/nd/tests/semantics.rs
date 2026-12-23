//! Aliasing, errors and thread independence: the things a table of numpy results cannot show.
use nd::Ix::{Ellipsis, Int};
use nd::*;

fn grid() -> Array { arange(0.into(), 12.into(), 1.into()).unwrap().astype(DType::F64).unwrap().reshape(&[4, 3]).unwrap() }
fn col(a: &Array, i: i64) -> Array { a.get(&[Ix::ALL, Int(i)]).unwrap() }
fn iadd<'a>(a: &Array, x: impl Into<Operand<'a>>) { binary_out(Bin::Add, a, x, a).unwrap() }

#[test]
fn views_write_through() {
    let v = grid();
    // a = v[:, 2]; a *= 2
    let a = col(&v, 2);
    binary_out(Bin::Mul, &a, 2, &a).unwrap();
    assert_eq!(v.to_vec::<i64>(), [0, 1, 4, 3, 4, 10, 6, 7, 16, 9, 10, 22]);
    // v[:, 0] += x, the way an interpreter runs it: get, in-place op, set the same view
    let c = col(&v, 0);
    iadd(&c, &Array::vec1(vec![100.0, 200.0, 300.0, 400.0]));
    v.set(&[Ix::ALL, Int(0)], &c).unwrap();
    assert_eq!(col(&v, 0).to_vec::<i64>(), [100, 203, 306, 409]);
    // through reshape, transpose, ravel, reversed slice, newaxis
    let v = grid();
    v.reshape(&[2, 6]).unwrap().t().get(&[Ix::Slice(None, None, Some(-1))]).unwrap().set(&[Int(0), Int(1)], -1).unwrap();
    v.ravel().set(&[Int(1)], -2).unwrap();
    v.get(&[Ix::New, Ellipsis, Int(2)]).unwrap().fill(9).unwrap();
    assert_eq!(v.to_vec::<i64>(), [0, -2, 9, 3, 4, 9, 6, 7, 9, 9, 10, 9]);
    // a strided view splits into more axes without a copy, and still aliases
    let c = col(&v, 1);
    let s = c.reshape(&[2, 2]).unwrap();
    assert!(s.may_share_memory(&v));
    s.set(&[Int(1), Int(1)], 77).unwrap();
    assert_eq!(v.at(10), Some(Scalar::Float(77.0)));
    // copies do not alias
    for c in [v.copy(), v.get(&[Ix::Arr(Array::vec1(vec![0i64, 1]))]).unwrap(), v.t().ravel(), v.flatten()] { assert!(!c.may_share_memory(&v)); }
    assert!(!col(&v, 0).same_view(&col(&v, 1)));
}
#[test]
fn overlapping_operands() {
    for n in [10i64, 100_000, 500_000] {
        let want: Vec<i64> = std::iter::once(0).chain((1..n).map(|i| 2 * i - 1)).collect();
        // v[1:] += v[:-1] must read the old values
        let v = arange(0.into(), n.into(), 1.into()).unwrap();
        let (hi, lo) = (v.get(&[Ix::Slice(Some(1), None, None)]).unwrap(), v.get(&[Ix::Slice(None, Some(-1), None)]).unwrap());
        binary_out(Bin::Add, &hi, &lo, &hi).unwrap();
        assert_eq!(v.to_vec::<i64>(), want);
        // v[:] = v[::-1]
        let v = arange(0.into(), n.into(), 1.into()).unwrap();
        v.assign(&flip(&v, None).unwrap()).unwrap();
        assert_eq!(v.to_vec::<i64>(), (0..n).rev().collect::<Vec<_>>());
    }
    // a += a[0], a -= a.T
    let a = grid();
    iadd(&a, &a.get(&[Int(1)]).unwrap());
    assert_eq!(a.to_vec::<i64>(), [3, 5, 7, 6, 8, 10, 9, 11, 13, 12, 14, 16]);
    let m = grid().get(&[Ix::Slice(None, Some(3), None)]).unwrap();
    binary_out(Bin::Sub, &m, &m.t(), &m).unwrap();
    assert_eq!(m.to_vec::<i64>(), [0, -2, -4, 2, 0, -2, 4, 2, 0]);
}
#[test]
fn in_place_keeps_the_dtype() {
    let u = Array::vec1(vec![250u8, 1]);
    iadd(&u, 10);
    assert_eq!(u.to_vec::<u8>(), [4, 11]);
    assert!(binary_out(Bin::Add, &u, 0.5, &u).unwrap_err().0.contains("Cannot cast"));
    assert!(binary_out(Bin::Add, &u, 300, &u).unwrap_err().0.starts_with("OverflowError"));
    let f = Array::vec1(vec![1f32, 2.0]);
    iadd(&f, &Array::vec1(vec![0.5f64, 0.5]));
    assert_eq!((f.dtype(), f.to_vec::<f64>()), (DType::F32, vec![1.5, 2.5]));
    f.assign(&Array::vec1(vec![1e300, 2.9])).unwrap();
    assert_eq!(f.astype(DType::I32).unwrap().to_vec::<i32>(), [i32::MIN, 2]);
}
#[test]
fn bad_input_is_an_error() {
    let v = grid();
    let e = |r: Res<Array>, s: &str| { let m = r.expect_err(s).0; assert!(m.contains(s), "{m}") };
    let ix = |x: Vec<i64>| Ix::Arr(Array::vec1(x));
    e(v.get(&[Int(4)]), "index 4 is out of bounds for axis 0 with size 4");
    e(v.get(&[ix(vec![0, -5])]), "index -5 is out of bounds");
    e(v.get(&[Int(0), Int(0), Int(0)]), "too many indices");
    e(v.get(&[Ix::Slice(None, None, Some(0))]), "step cannot be zero");
    e(v.get(&[Ellipsis, Ellipsis]), "single ellipsis");
    e(v.get(&[Ix::Arr(Array::vec1(vec![0.5]))]), "integer (or boolean)");
    e(v.get(&[Ix::Arr(Array::vec1(vec![true; 3]))]), "boolean index did not match");
    e(v.get(&[ix(vec![0, 1]), ix(vec![0, 1, 2])]), "could not be broadcast");
    e(v.reshape(&[5, -1]), "cannot reshape array of size 12");
    e(v.reshape(&[isize::MAX, 4]), "cannot reshape");
    e(v.reshape(&[1; 40]), "maximum supported dimension");
    e(binary(Bin::Add, &v, &v.t()), "shapes (4, 3) (3, 4)");
    e(Array::zeros(&[usize::MAX, 2], DType::F64), "unable to allocate");
    e(Array::zeros(&[usize::MAX, 0], DType::F64), "unable to allocate");
    e(Array::zeros(&[1 << 46], DType::F64), "unable to allocate");
    e(arange(0.into(), 1e300.into(), 1.into()), "unable to allocate");
    e(arange(0.into(), f64::NAN.into(), 1.into()), "cannot compute length");
    e(tile(&v, &[usize::MAX / 2]), "MemoryError");
    e(repeat(&v, &[usize::MAX], None), "unable to allocate");
    e(pad(&v, &[(usize::MAX, 9), (0, 0)], Pad::Edge), "unable to allocate");
    e(v.broadcast_to(&[1 << 40, 4, 3]), "unable to allocate");
    e(v.transpose(Some(&[0, 0])), "axes");
    e(v.sum(Some(&[2]), false), "axis 2 is out of bounds");
    e(v.sum(Some(&[0, 0]), false), "duplicate");
    e(Array::zeros(&[0, 3], DType::F64).unwrap().max(None, false), "zero-size");
    e(Array::zeros(&[0], DType::F64).unwrap().argmax(None, false), "empty sequence");
    e(Array::zeros(&[0], DType::F64).unwrap().percentile(&Array::scalar(50.0), None, false), "empty");
    e(binary(Bin::Pow, &Array::vec1(vec![2i64]), -1), "negative integer powers");
    e(binary(Bin::Sub, &Array::vec1(vec![true]), &Array::vec1(vec![true])), "boolean subtract");
    e(binary(Bin::And, &v, &v), "not supported");
    e(inv(&Array::zeros(&[2, 2], DType::F64).unwrap()), "Singular");
    e(matmul(&v, &v), "mismatch");
    e(einsum("ij,j->k", &[&v, &v]), "einsum");
    e(einsum("i...", &[&v]), "not supported");
    e(einsum("", &[&v]), "0 letters");
    e(svd(&Array::vec1(vec![f64::NAN; 4]).reshape(&[2, 2]).unwrap()).map(|s| s.0), "NaN");
    e(interp(1.0, &Array::zeros(&[0], DType::F64).unwrap(), &v, None, None), "empty");
    let mut r = Rng::new(0);
    e(r.integers(5, Some(5.into()), None, DType::I64, false), "low >= high");
    e(r.integers(0, Some(300.into()), None, DType::U8, false), "out of bounds for uint8");
    e(r.choice_index(3, Some(&[4]), false, None, true), "larger sample");
    e(r.choice_index(2, Some(&[4]), true, Some(&Array::vec1(vec![0.5, 0.6])), true), "sum to 1");
    e(r.random(Some(&[1 << 50]), DType::F64), "unable to allocate");
    assert!(v.broadcast_to(&[2, 4, 3]).unwrap().fill(0).unwrap_err().0.contains("read-only"));
    assert!(v.set(&[Int(0)], &Array::zeros(&[4], DType::F64).unwrap()).unwrap_err().0.contains("could not broadcast"));
    assert!(v.truth().unwrap_err().0.contains("ambiguous") && DType::parse("float16").is_err());
}
// found by fuzz.rs, kept here so they also run without python; expected values from numpy 2.1.3
#[test]
fn fuzz_findings() {
    let x = Array::vec1(vec![10000000000000.0, -1e+18, 1e+300, 9007199254740992.0, -3e+22]);
    for (op, want) in [(Un::Sin, [-0.2888852948175251, 0.9929693207404051, -0.8178819121159085, -0.848925964814655, 0.08097173303374905]), (Un::Cos, [0.95736371690084, 0.11837199021871073, -0.5753861119575491, -0.5285117844130887, -0.9967163982043795]), (Un::Tan, [-0.3017508285698347, 8.388549680593687, 1.4214488238747245, 1.6062574002155612, -0.08123848787842013])] {
        for (g, w) in unary(op, &x).unwrap().to_vec::<f64>().iter().zip(want) { assert!((g - w).abs() <= 1e-14 * w.abs(), "{op:?}: {g} {w}"); }
    }
    let t = unary(Un::Atanh, &Array::vec1(vec![-0.985f32, 0.985])).unwrap().to_vec::<f32>();
    assert_eq!(t[0], -t[1]);
    let empty = Array::zeros(&[2, 0], DType::I64).unwrap();
    assert_eq!(grid().get(&[Ix::Arr(empty.clone())]).unwrap().shape(), [2, 0, 3]);
    assert!(grid().get(&[Ix::Arr(empty), Int(9)]).is_err());
    let a = Rng::new(3).standard_normal(Some(&[30000])).unwrap();
    let sum = |a: &Array| a.sum(None, false).unwrap().item().unwrap().f64();
    assert_eq!(sum(&a), 179.57124554203642);
    assert_eq!(sum(&a.reshape(&[-1, 5]).unwrap().get(&[Ix::ALL, Ix::Slice(None, Some(4), None)]).unwrap()), 220.9686531740203);
    let singular = Array::vec1(vec![0.1, 0.3, 0.2, 0.6]).reshape(&[2, 2]).unwrap();
    assert!(inv(&singular).unwrap_err().0.starts_with("LinAlgError"));
    let byte = Array::vec1(vec![1u8, 5, 9]);
    assert_eq!(searchsorted(&byte, -3, false).unwrap().item().unwrap(), Scalar::Int(0));
}
#[test]
fn huge_sizes_are_errors() {
    let (one, big) = (Array::scalar(1.0), usize::MAX / 2);
    let v = grid();
    let col = |n: usize, d: usize| { let mut s = vec![1isize; 3]; s[d] = -1; Ix::Arr(Array::zeros(&[n], DType::I64).unwrap().reshape(&s).unwrap()) };
    let t = Array::zeros(&[1, 1, 1], DType::F64).unwrap();
    let wide = Array::zeros(&[1 << 22, 1], DType::U8).unwrap();
    let mut r = Rng::new(1);
    let all = [
        Array::zeros(&[1 << 45], DType::F64), Array::zeros(&[big, big], DType::U8), Array::zeros(&[0, big, big], DType::U8), one.broadcast_to(&[1 << 45]), one.broadcast_to(&[big, 9]),
        t.get(&[col(1 << 20, 0), col(1 << 20, 1), col(1 << 20, 2)]), z_reshape(), full(&[1 << 45], 1, None), eye(1 << 30, 1 << 30, 0, DType::F64),
        arange(0.into(), i64::MAX.into(), 1.into()), arange(0.0.into(), 1e300.into(), 1.0.into()), linspace(0, 1, big, true), tile(&v, &[big, 2]), tile(&v, &[1 << 45]), repeat(&v, &[big], None), repeat(&v, &[1 << 45], Some(0)),
        pad(&v, &[(big, big), (0, 0)], Pad::Edge), pad(&v, &[(1 << 45, 0), (0, 0)], Pad::Constant(0.into())), binary(Bin::Add, &wide, &wide.t()), matmul(&wide.astype(DType::F64).unwrap(), &wide.t()), outer(&wide, &wide), kron(&wide, &wide),
        r.random(Some(&[1 << 45]), DType::F64), r.normal(0, 1, Some(&[big, big])), r.integers(5, None, Some(&[1 << 45]), DType::I64, false), r.choice_index(9, Some(&[1 << 45]), true, None, true), r.choice_index(9, Some(&[big, big]), false, None, true),
        bincount(&Array::vec1(vec![1i64 << 45]), None, 0), bincount(&Array::vec1(vec![1i64]), None, big), meshgrid(&[wide.ravel(), wide.ravel()], true).map(|m| m[0].clone()),
    ];
    for (i, r) in all.into_iter().enumerate() { let e = r.expect_err(&format!("case {i}")).0; assert!(e.starts_with("MemoryError") || e.starts_with("ValueError"), "case {i}: {e}"); }
}
fn z_reshape() -> Res<Array> { Array::zeros(&[0, 3], DType::F64)?.reshape(&[0, isize::MAX, isize::MAX]) }
#[test]
fn empty_and_zero_dim() {
    let z = Array::zeros(&[0, 3], DType::F64).unwrap();
    for a in [z.get(&[Ix::ALL, Int(0)]).unwrap(), z.sum(Some(&[1]), false).unwrap(), z.max(Some(&[1]), false).unwrap(), norm(&z, Ord::Two, Some(&[1]), false).unwrap(), z.argsort(Some(0)).unwrap(), z.cumsum(None).unwrap(), flatnonzero(&z).unwrap()] { assert_eq!(a.size(), 0); }
    assert_eq!(z.sum(Some(&[0]), false).unwrap().to_vec::<f64>(), [0.0; 3]);
    assert_eq!((unary(Un::Sin, &z).unwrap().shape(), cross(&z, &z).unwrap().shape()), (&[0usize, 3][..], &[0usize, 3][..]));
    assert_eq!(matmul(&z.t(), &z).unwrap().to_vec::<f64>(), [0.0; 9]);
    assert_eq!(concat(&[z.clone(), grid()], Some(0)).unwrap().shape(), [4, 3]);
    assert_eq!(z.reshape(&[3, 0, 7]).unwrap().shape(), [3, 0, 7]);
    assert_eq!(z.max_initial(None, false, 3.into()).unwrap().item().unwrap(), Scalar::Float(3.0));
    let s = Array::scalar(2.5);
    assert_eq!(binary(Bin::Mul, &s, 2).unwrap().item().unwrap(), Scalar::Float(5.0));
    s.set(&[], 4).unwrap();
    s.set(&[Ellipsis], 5).unwrap();
    assert_eq!((s.item().unwrap(), s.sum(None, false).unwrap().ndim()), (Scalar::Float(5.0), 0));
}
#[test]
fn threads_do_not_change_results() {
    // the same numbers through the parallel path and in pieces below the parallel threshold
    let n = 300_000;
    let a = Rng::new(3).standard_normal(Some(&[n])).unwrap();
    let part = |a: &Array, i: usize| a.get(&[Ix::Slice(Some(i as i64 * 5000), Some((i as i64 + 1) * 5000), None)]).unwrap();
    for op in [Un::Sin, Un::Exp, Un::Tanh, Un::Floor] {
        let whole = unary(op, &a).unwrap();
        let pieces = concat(&(0..n / 5000).map(|i| unary(op, &part(&a, i)).unwrap()).collect::<Vec<_>>(), Some(0)).unwrap();
        assert_eq!(whole.to_bytes(), pieces.to_bytes(), "{op:?}");
    }
    let v = a.reshape(&[-1, 3]).unwrap();
    let ix = Rng::new(4).integers(0, Some(100_000.into()), Some(&[200_000]), DType::I64, false).unwrap();
    let g = v.get(&[Ix::Arr(ix.clone())]).unwrap();
    let (all, rows) = (v.to_vec::<f64>(), ix.to_vec::<i64>());
    assert!(g.to_vec::<f64>().chunks(3).zip(rows).all(|(g, i)| g == &all[i as usize * 3..][..3]));
    assert_eq!(v.max(Some(&[1]), false).unwrap().to_vec::<f64>(), all.chunks(3).map(|c| c[0].max(c[1]).max(c[2])).collect::<Vec<_>>());
    assert_eq!(a.max(None, false).unwrap().item().unwrap().f64(), all.iter().copied().fold(f64::MIN, f64::max));
}
