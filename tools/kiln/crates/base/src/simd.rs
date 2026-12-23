//! Eight f32 lanes (AVX2 + FMA) for the hot kernels, with the transcendental functions the field VM needs.
//! Comparisons return a mask: all bits set where true. Use it with `sel`, `any`, `bits`.
use core::arch::x86_64::*;
use std::ops::*;
#[derive(Clone, Copy)]
#[repr(transparent)]
pub struct F8(pub __m256);
#[derive(Clone, Copy)]
#[repr(transparent)]
pub struct I8(pub __m256i);
// SAFETY for the whole file: .cargo/config.toml builds everything for x86-64-v3, and kiln refuses to start on less.
macro_rules! bin { ($t:ident, $($tr:ident $f:ident $i:ident),+) => { $(impl $tr for $t { type Output = $t; #[inline(always)] fn $f(self, o: $t) -> $t { $t(unsafe { $i(self.0, o.0) }) } })+ } }
bin!(F8, Add add _mm256_add_ps, Sub sub _mm256_sub_ps, Mul mul _mm256_mul_ps, Div div _mm256_div_ps, BitAnd bitand _mm256_and_ps, BitOr bitor _mm256_or_ps, BitXor bitxor _mm256_xor_ps);
bin!(I8, Add add _mm256_add_epi32, Sub sub _mm256_sub_epi32, Mul mul _mm256_mullo_epi32, BitAnd bitand _mm256_and_si256, BitOr bitor _mm256_or_si256, BitXor bitxor _mm256_xor_si256);
/// `[T; 3]::map` for kernels: with several codegen units std's version stays a call, and its registers go through memory
#[inline(always)] pub fn each<T, U>([a, b, c]: [T; 3], mut f: impl FnMut(T) -> U) -> [U; 3] { [f(a), f(b), f(c)] }
impl Neg for F8 { type Output = F8; #[inline(always)] fn neg(self) -> F8 { self ^ F8::splat(-0.0) } }
macro_rules! cmp { ($($n:ident $k:ident),+) => { $(#[inline(always)] pub fn $n(self, o: F8) -> F8 { F8(unsafe { _mm256_cmp_ps::<$k>(self.0, o.0) }) })+ } }
impl F8 {
    #[inline(always)] pub fn splat(v: f32) -> F8 { F8(unsafe { _mm256_set1_ps(v) }) }
    #[inline(always)] pub fn zero() -> F8 { F8(unsafe { _mm256_setzero_ps() }) }
    #[inline(always)] pub fn load(a: &[f32; 8]) -> F8 { F8(unsafe { _mm256_loadu_ps(a.as_ptr()) }) }
    /// first 8 of the slice; panics when it is shorter
    #[inline(always)] pub fn from_slice(a: &[f32]) -> F8 { assert!(a.len() >= 8); F8(unsafe { _mm256_loadu_ps(a.as_ptr()) }) }
    #[inline(always)] pub fn store(self, a: &mut [f32]) { assert!(a.len() >= 8); unsafe { _mm256_storeu_ps(a.as_mut_ptr(), self.0) } }
    #[inline(always)] pub fn arr(self) -> [f32; 8] { let mut a = [0.0; 8]; self.store(&mut a); a }
    cmp!(lt _CMP_LT_OQ, le _CMP_LE_OQ, gt _CMP_GT_OQ, ge _CMP_GE_OQ, eq _CMP_EQ_OQ);
    /// self where the mask is set, else o
    #[inline(always)] pub fn sel(self, mask: F8, o: F8) -> F8 { F8(unsafe { _mm256_blendv_ps(o.0, self.0, mask.0) }) }
    #[inline(always)] pub fn bits(self) -> u32 { unsafe { _mm256_movemask_ps(self.0) as u32 } }
    #[inline(always)] pub fn any(self) -> bool { self.bits() != 0 }
    #[inline(always)] pub fn min(self, o: F8) -> F8 { F8(unsafe { _mm256_min_ps(self.0, o.0) }) }
    #[inline(always)] pub fn max(self, o: F8) -> F8 { F8(unsafe { _mm256_max_ps(self.0, o.0) }) }
    /// self * a + b
    #[inline(always)] pub fn mul_add(self, a: F8, b: F8) -> F8 { F8(unsafe { _mm256_fmadd_ps(self.0, a.0, b.0) }) }
    #[inline(always)] pub fn sqrt(self) -> F8 { F8(unsafe { _mm256_sqrt_ps(self.0) }) }
    #[inline(always)] pub fn floor(self) -> F8 { F8(unsafe { _mm256_floor_ps(self.0) }) }
    #[inline(always)] pub fn abs(self) -> F8 { F8(unsafe { _mm256_andnot_ps(_mm256_set1_ps(-0.0), self.0) }) }
    /// rounds to nearest
    #[inline(always)] pub fn to_int(self) -> I8 { I8(unsafe { _mm256_cvtps_epi32(self.0) }) }
    #[inline(always)] pub fn as_bits(self) -> I8 { I8(unsafe { _mm256_castps_si256(self.0) }) }
    #[inline(always)] pub fn lerp(self, o: F8, t: F8) -> F8 { (o - self).mul_add(t, self) }
    pub fn sum(self) -> f32 { self.arr().iter().sum() }

    /// sin and cos, |error| < 3e-7 for |x| < 8192
    #[inline] pub fn sin_cos(self) -> (F8, F8) {
        let s = F8::splat;
        let q = (self * s(std::f32::consts::FRAC_2_PI)).to_int();
        let k = q.to_f();
        // pi/2 in three parts keeps the reduction exact for large x
        let r = (-k).mul_add(s(1.5703125), self);
        let r = (-k).mul_add(s(4.837512969970703e-4), r);
        let r = (-k).mul_add(s(7.549789948768648e-8), r);
        let z = r * r;
        let sn = s(-1.9515295891e-4).mul_add(z, s(8.3321608736e-3)).mul_add(z, s(-1.6666654611e-1)).mul_add(z * r, r);
        let cs = s(2.443315711809948e-5).mul_add(z, s(-1.388731625493765e-3)).mul_add(z, s(4.166664568298827e-2)).mul_add(z * z, s(-0.5).mul_add(z, s(1.0)));
        let swap = (q << 31).as_f();
        let (a, b) = (cs.sel(swap, sn), sn.sel(swap, cs));
        let sign = |i: I8| ((i >> 1) << 31).as_f();
        (a ^ sign(q), b ^ sign(q + I8::splat(1)))
    }
    /// e^x, relative error < 3e-7, clamped to the finite range
    #[inline] pub fn exp(self) -> F8 {
        let s = F8::splat;
        let x = self.max(s(-87.33)).min(s(88.37));
        let n = (x * s(std::f32::consts::LOG2_E)).to_int();
        let k = n.to_f();
        let r = (-k).mul_add(s(-2.12194440e-4), (-k).mul_add(s(0.693359375), x));
        let p = s(1.9875691500e-4).mul_add(r, s(1.3981999507e-3)).mul_add(r, s(8.3334519073e-3)).mul_add(r, s(4.1665795894e-2)).mul_add(r, s(1.6666665459e-1)).mul_add(r, s(5.0000001201e-1));
        let p = p.mul_add(r * r, r) + s(1.0);
        // two half-steps so n = 128 does not overflow the exponent
        let h = n >> 1;
        let pow2 = |i: I8| ((i + I8::splat(127)) << 23).as_f();
        p * pow2(h) * pow2(n - h)
    }
    /// natural log; x <= 0 gives -inf (0) or NaN
    #[inline] pub fn ln(self) -> F8 {
        let s = F8::splat;
        let tiny = self.lt(s(f32::MIN_POSITIVE));
        let x = (self * s(8388608.0)).sel(tiny, self);
        let b = x.as_bits();
        let e = ((b >> 23) - I8::splat(127)).to_f() - s(23.0).sel(tiny, F8::zero());
        let m = ((b & I8::splat(0x7fffff)) | I8::splat(0x3f800000)).as_f();
        let big = m.gt(s(std::f32::consts::SQRT_2));
        let (m, e) = ((m * s(0.5)).sel(big, m) - s(1.0), e + s(1.0).sel(big, F8::zero()));
        let z = m * m;
        let p = s(7.0376836292e-2).mul_add(m, s(-1.1514610310e-1)).mul_add(m, s(1.1676998740e-1)).mul_add(m, s(-1.2420140846e-1)).mul_add(m, s(1.4249322787e-1))
            .mul_add(m, s(-1.6668057665e-1)).mul_add(m, s(2.0000714765e-1)).mul_add(m, s(-2.4999993993e-1)).mul_add(m, s(3.3333331174e-1));
        let y = p * m * z + e * s(-2.12194440e-4) - z * s(0.5);
        let r = m + y + e * s(0.693359375);
        let r = s(f32::NEG_INFINITY).sel(self.eq(F8::zero()), r);
        let r = s(f32::INFINITY).sel(self.eq(s(f32::INFINITY)), r);
        s(f32::NAN).sel(self.lt(F8::zero()), r)
    }
    /// x^y for x >= 0; a negative base gives 0, as shader languages leave it undefined
    #[inline] pub fn pow(self, y: F8) -> F8 {
        let r = (self.max(F8::zero()).ln() * y).exp();
        let zero = self.le(F8::zero());
        let r = F8::zero().sel(zero, r);
        F8::splat(1.0).sel(y.eq(F8::zero()), r)
    }
}
impl I8 {
    #[inline(always)] pub fn splat(v: i32) -> I8 { I8(unsafe { _mm256_set1_epi32(v) }) }
    #[inline(always)] pub fn to_f(self) -> F8 { F8(unsafe { _mm256_cvtepi32_ps(self.0) }) }
    #[inline(always)] pub fn as_f(self) -> F8 { F8(unsafe { _mm256_castsi256_ps(self.0) }) }
    #[inline(always)] pub fn arr(self) -> [i32; 8] { unsafe { std::mem::transmute(self.0) } }
    #[inline(always)] pub fn load(a: &[i32; 8]) -> I8 { I8(unsafe { _mm256_loadu_si256(a.as_ptr() as _) }) }
    #[inline(always)] pub fn gt(self, o: I8) -> I8 { I8(unsafe { _mm256_cmpgt_epi32(self.0, o.0) }) }
    #[inline(always)] pub fn eq(self, o: I8) -> I8 { I8(unsafe { _mm256_cmpeq_epi32(self.0, o.0) }) }
    /// logical (unsigned) shift right
    #[inline(always)] pub fn shr_u(self, n: i32) -> I8 { I8(unsafe { _mm256_srl_epi32(self.0, _mm_cvtsi32_si128(n)) }) }
}
impl Shl<i32> for I8 { type Output = I8; #[inline(always)] fn shl(self, n: i32) -> I8 { I8(unsafe { _mm256_sll_epi32(self.0, _mm_cvtsi32_si128(n)) }) } }
/// arithmetic shift
impl Shr<i32> for I8 { type Output = I8; #[inline(always)] fn shr(self, n: i32) -> I8 { I8(unsafe { _mm256_sra_epi32(self.0, _mm_cvtsi32_si128(n)) }) } }

/// call once at start, before any kernel
pub fn check_cpu() -> crate::Res<()> {
    if is_x86_feature_detected!("avx2") && is_x86_feature_detected!("fma") && is_x86_feature_detected!("bmi2") { Ok(()) } else { crate::bail!("kiln needs a CPU with AVX2, FMA and BMI2 (any x86-64 since about 2013)") }
}
#[test]
fn matches_std() {
    let mut x = -80.0f32;
    while x < 80.0 {
        let v = F8::splat(x);
        let (s, c) = v.sin_cos();
        assert!((s.arr()[3] - x.sin()).abs() < 5e-7 && (c.arr()[3] - x.cos()).abs() < 5e-7, "sincos {x}");
        assert!((v.exp().arr()[0] / x.exp() - 1.0).abs() < 1e-6, "exp {x}");
        let l = x.exp();
        assert!((F8::splat(l).ln().arr()[0] - x).abs() < 1e-5, "ln {l}");
        assert!((F8::splat(x.abs()).pow(F8::splat(0.4545)).arr()[0] - x.abs().powf(0.4545)).abs() < 2e-5, "pow {x}");
        x += 0.0371;
    }
    assert_eq!(F8::splat(0.0).ln().arr()[0], f32::NEG_INFINITY);
    assert!(F8::splat(-1.0).ln().arr()[0].is_nan());
    assert_eq!(F8::splat(0.0).pow(F8::splat(2.0)).arr()[0], 0.0);
}
