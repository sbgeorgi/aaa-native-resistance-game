//! sin, cos and exp in f64 without branches or tables, so the loops vectorise. Argument reduction and polynomials follow the
//! classic fdlibm kernels (under 1 ulp). Values outside the fast range are redone afterwards.

const P1: f64 = std::f64::consts::FRAC_PI_2;
const P2: f64 = 6.123_233_995_736_766e-17; // pi/2 - P1
const SHIFT: f64 = 6755399441055744.0; // 1.5 * 2^52: adding it leaves round(x) in the low mantissa bits
const TRIG_MAX: f64 = 1e12; // the two-part pi/2 is good to about 1e-31 * x

/// sin(x + quarter * pi/2)
#[inline(always)]
fn trig(x: f64, quarter: u64) -> f64 {
    let t = x.mul_add(std::f64::consts::FRAC_2_PI, SHIFT);
    let (q, n) = (t - SHIFT, t.to_bits().wrapping_add(quarter));
    // x - q * pi/2 as r + y
    let hi = q * P1;
    let a = x - hi;
    let c = q.mul_add(P2, q.mul_add(P1, -hi));
    let r = a - c;
    let y = (a - r) - c;
    let z = r * r;
    let ps = z.mul_add(z.mul_add(z.mul_add(z.mul_add(1.58969099521155010221e-10, -2.50507602534068634195e-08), 2.75573137070700676789e-06), -1.98412698298579493134e-04), 8.33333333332248946124e-03);
    let v = z * r;
    let s = r - ((z * (0.5 * y - v * ps) - y) - v * -1.66666666666666324348e-01);
    let pc = z * z.mul_add(z.mul_add(z.mul_add(z.mul_add(z.mul_add(-1.13596475577881948265e-11, 2.08757232129817482790e-09), -2.75573143513906633035e-07), 2.48015872894767294178e-05), -1.38888888888741095749e-03), 4.16666666666666019037e-02);
    let hz = 0.5 * z;
    let w = 1.0 - hz;
    let k = w + (((1.0 - w) - hz) + (z * pc - r * y));
    let m = if n & 1 == 0 { s } else { k };
    f64::from_bits(m.to_bits() ^ ((n & 2) << 62))
}
#[inline(always)]
pub fn sin1(x: f64) -> f64 { let y = trig(x, 0); if x == 0.0 { x } else { y } }
#[inline(always)]
pub fn cos1(x: f64) -> f64 { trig(x, 1) }

/// the binary digits of 2/pi
const TWO_OVER_PI: [u64; 19] = [
    0xA2F9836E4E441529, 0xFC2757D1F534DDC0, 0xDB6295993C439041, 0xFE5163ABDEBBC561, 0xB7246E3A424DD2E0, 0x06492EEA09D1921C, 0xFE1DEB1CB129A73E,
    0xE88235F52EBB4484, 0xE99C7026B45F7E41, 0x3991D639835339F4, 0x9C845F8BBDF9283B, 0x1FF897FFDE05980F, 0xEF2F118B5A0A6D1F, 0x6D367ECF27CB09B7,
    0x4F463F669E5FEA2D, 0x7527BAC7EBE5F17B, 0x3D0739F78A5292EA, 0x6BFB5FB11F8D5D08, 0x56033046FC7B6BAB];
/// trig for any |x| > TRIG_MAX (Payne and Hanek); the Windows C library is wrong in the second digit at 1e18
fn trig_big(x: f64, quarter: u64) -> f64 {
    if !x.is_finite() { return f64::NAN; }
    let bits = x.abs().to_bits();
    let (m, e) = ((bits & ((1 << 52) - 1) | 1 << 52) as u128, (bits >> 52) as i32 - 1075);
    // 128 digits of 2/pi * 2^e from weight 2 down; the ones above add whole turns to the product
    let digit = |j: i32| { let at = |w: i32| if w < 0 { 0 } else { TWO_OVER_PI[w as usize] as u128 }; let (w, s) = (j.div_euclid(64), j.rem_euclid(64)); ((at(w) << 64 | at(w + 1)) << s >> 64) as u64 as u128 };
    let p = (digit(e - 2) << 64 | digit(e + 62)).wrapping_mul(m); // quarter turns * 2^126, modulo 4
    let q = p.wrapping_add(1 << 125) >> 126;
    let r = p.wrapping_sub(q << 126) as i128 as f64 * (P1 / (1u128 << 126) as f64);
    // -x turns the other way
    let (r, q) = if x < 0.0 { (-r, (q as u64).wrapping_neg()) } else { (r, q as u64) };
    trig(r, q.wrapping_add(quarter))
}
/// tan for any |x|: the C library's is good near zero only
pub fn tan1(x: f64) -> f64 { if x.abs() <= 1e4 || x.is_nan() { x.tan() } else if x.abs() <= TRIG_MAX { trig(x, 0) / trig(x, 1) } else { trig_big(x, 0) / trig_big(x, 1) } }

/// valid for |x| <= 708
#[inline(always)]
pub fn exp1(x: f64) -> f64 {
    let t = x.mul_add(std::f64::consts::LOG2_E, SHIFT);
    let n = t - SHIFT;
    let hi = n.mul_add(-6.93147180369123816490e-01, x);
    let lo = n * 1.90821492927058770002e-10;
    let r = hi - lo;
    let z = r * r;
    let c = r - z * z.mul_add(z.mul_add(z.mul_add(z.mul_add(4.13813679705723846039e-08, -1.65339022054652515390e-06), 6.61375632143793436117e-05), -2.77777777770155933842e-03), 1.66666666666666019037e-01);
    let y = 1.0 - ((lo - (r * c) / (2.0 - c)) - hi);
    f64::from_bits(y.to_bits().wrapping_add(t.to_bits() << 52))
}

macro_rules! vector {
    ($name:ident, $f:ident, $slow:expr, $max:expr) => {
        pub fn $name<T: crate::El>(x: &[T], o: &mut [T]) {
            let mut ok = true;
            for (o, x) in o.iter_mut().zip(x) { let x = x.f(); ok &= x.abs() <= $max; *o = T::of_f($f(x)); }
            if !ok { for (o, x) in o.iter_mut().zip(x) { let x = x.f(); if !(x.abs() <= $max) { *o = T::of_f($slow(x)); } } }
        }
    };
}
vector!(sin, sin1, |x| trig_big(x, 0), TRIG_MAX);
vector!(cos, cos1, |x| trig_big(x, 1), TRIG_MAX);
vector!(exp, exp1, f64::exp, 708.0);
