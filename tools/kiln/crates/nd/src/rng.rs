//! `numpy.random.default_rng`, bit for bit: SeedSequence, PCG64 (XSL-RR 128/64), ziggurat normals, Lemire bounded integers.
//! Every method consumes the stream exactly as numpy 2.1 does, so a seeded script keeps its shapes.
use crate::zig::{FI, KI, WI};
use crate::*;

/// The generator behind `np.random.default_rng(seed)`. `size` None gives a 0-d array, numpy's scalar.
#[derive(Clone, Debug)]
pub struct Rng { state: u128, inc: u128, half: Option<u32> }

const MULT: u128 = 0x2360ED05_1FC65DA4_4385DF64_9FCCF645;
const R: f64 = 3.6541528853610087963519472518;
const INV_R: f64 = 0.27366123732975827203338247596;

/// SeedSequence(entropy).generate_state(4, uint64)
fn seed_words(entropy: &[u32]) -> [u64; 4] {
    let mut hc = 0x43b0d7e5u32;
    let mut hash = |v: u32| { let v = v ^ hc; hc = hc.wrapping_mul(0x931e8875); let v = v.wrapping_mul(hc); v ^ v >> 16 };
    let mix = |x: u32, y: u32| { let r = x.wrapping_mul(0xca01f9dd).wrapping_sub(y.wrapping_mul(0x4973f715)); r ^ r >> 16 };
    let mut pool = [0u32; 4];
    for (i, p) in pool.iter_mut().enumerate() { *p = hash(entropy.get(i).copied().unwrap_or(0)); }
    for s in 0..4 { for d in 0..4 { if s != d { pool[d] = mix(pool[d], hash(pool[s])); } } }
    for &e in entropy.iter().skip(4) { for p in &mut pool { *p = mix(*p, hash(e)); } }
    let mut hc = 0x8b51f9ddu32;
    let w: Vec<u32> = (0..8).map(|i| { let v = pool[i % 4] ^ hc; hc = hc.wrapping_mul(0x58f38ded); let v = v.wrapping_mul(hc); v ^ v >> 16 }).collect();
    std::array::from_fn(|i| w[2 * i] as u64 | (w[2 * i + 1] as u64) << 32)
}

impl Rng {
    /// `default_rng(seed)`.
    pub fn new(seed: u64) -> Rng { Rng::from_ints(&[seed]) }
    /// `default_rng([a, b, ...])`.
    pub fn from_ints(seed: &[u64]) -> Rng {
        let words: Vec<u32> = seed.iter().flat_map(|&s| if s >> 32 == 0 { vec![s as u32] } else { vec![s as u32, (s >> 32) as u32] }).collect();
        let w = seed_words(&words).map(|x| x as u128);
        let mut r = Rng { state: 0, inc: (w[2] << 64 | w[3]) << 1 | 1, half: None };
        r.step();
        r.state = r.state.wrapping_add(w[0] << 64 | w[1]);
        r.step();
        r
    }
    #[inline(always)]
    fn step(&mut self) { self.state = self.state.wrapping_mul(MULT).wrapping_add(self.inc); }
    /// The next raw 64 bits.
    #[inline(always)]
    pub fn next_u64(&mut self) -> u64 { self.step(); ((self.state >> 64) as u64 ^ self.state as u64).rotate_right((self.state >> 122) as u32) }
    #[inline(always)]
    fn next_u32(&mut self) -> u32 {
        if let Some(h) = self.half.take() { return h; }
        let x = self.next_u64();
        self.half = Some((x >> 32) as u32);
        x as u32
    }
    /// One `random()`.
    #[inline(always)]
    pub fn next_f64(&mut self) -> f64 { (self.next_u64() >> 11) as f64 * (1.0 / 9007199254740992.0) }
    /// One `standard_normal()`. The tail beyond 3.65 (1 draw in 4000) needs log1p, where numpy calls the C library and libraries differ in
    /// the last bit now and then, so a rare draw (under 1 in 10 million) is one ulp away from numpy's.
    #[inline(always)]
    pub fn next_normal(&mut self) -> f64 {
        loop {
            let r = self.next_u64();
            let (i, r) = ((r & 0xff) as usize, r >> 8);
            let a = (r >> 1) & 0x000f_ffff_ffff_ffff;
            let x = a as f64 * f64::from_bits(WI[i]);
            let x = if r & 1 == 1 { -x } else { x };
            if a < KI[i] { return x; }
            if let Some(x) = self.normal_edge(i, a, x) { return x; }
        }
    }
    #[cold]
    fn normal_edge(&mut self, i: usize, a: u64, x: f64) -> Option<f64> {
        if i > 0 {
            let (f0, f1) = (f64::from_bits(FI[i - 1]), f64::from_bits(FI[i]));
            return ((f0 - f1) * self.next_f64() + f1 < (-0.5 * x * x).exp()).then_some(x);
        }
        loop {
            let xx = -INV_R * (-self.next_f64()).ln_1p();
            let yy = -(-self.next_f64()).ln_1p();
            if yy + yy > xx * xx { return Some(if (a >> 8) & 1 == 1 { -(R + xx) } else { R + xx }); }
        }
    }
    /// uniform in 0..=rng (random_bounded_uint64)
    #[inline(always)]
    fn bounded(&mut self, rng: u64) -> u64 {
        if rng == 0 { return 0; }
        if rng == u64::MAX { return self.next_u64(); }
        if rng < u32::MAX as u64 {
            let ex = rng as u32 + 1;
            let mut m = self.next_u32() as u64 * ex as u64;
            if (m as u32) < ex { let t = (u32::MAX - rng as u32) % ex; while (m as u32) < t { m = self.next_u32() as u64 * ex as u64; } }
            return m >> 32;
        }
        if rng == u32::MAX as u64 { return self.next_u32() as u64; }
        let ex = rng + 1;
        let mut m = self.next_u64() as u128 * ex as u128;
        if (m as u64) < ex { let t = (u64::MAX - rng) % ex; while (m as u64) < t { m = self.next_u64() as u128 * ex as u128; } }
        (m >> 64) as u64
    }
    fn make<T: El>(size: Option<&[usize]>, mut f: impl FnMut() -> T) -> Res<Array> {
        let mut a = Array::zeros(size.unwrap_or(&[]), T::DT)?;
        for x in a.fresh_mut::<T>() { *x = f(); }
        Ok(a)
    }
    /// `random(size, dtype)`: f64 or f32 in [0, 1).
    pub fn random(&mut self, size: Option<&[usize]>, dt: DType) -> Res<Array> {
        match dt {
            DType::F64 => Rng::make(size, || self.next_f64()),
            DType::F32 => Rng::make(size, || (self.next_u32() >> 8) as f32 * (1.0 / 16777216.0)),
            _ => bail!("TypeError: Unsupported dtype {} for random; use float32 or float64", dt.name()),
        }
    }
    /// two parameters broadcast against each other and `size`, drawn in C order
    fn pair(&mut self, a: Operand, b: Operand, size: Option<&[usize]>, mut f: impl FnMut(&mut Rng, f64, f64) -> f64) -> Res<Array> {
        let (a, b) = (a.array_as(DType::F64)?, b.array_as(DType::F64)?);
        if a.ndim() == 0 && b.ndim() == 0 { let (a, b) = (a.item()?.f64(), b.item()?.f64()); return Rng::make(size, || f(self, a, b)); }
        let shape = broadcast_shape(&a.shape, &b.shape)?;
        let shape = size.unwrap_or(&shape);
        let (a, b) = (a.broadcast_to(shape)?.to_vec::<f64>(), b.broadcast_to(shape)?.to_vec::<f64>());
        let mut i = 0;
        Rng::make(Some(shape), || { i += 1; f(self, a[i - 1], b[i - 1]) })
    }
    /// `uniform(low, high, size)`.
    pub fn uniform<'a, 'b>(&mut self, low: impl Into<Operand<'a>>, high: impl Into<Operand<'b>>, size: Option<&[usize]>) -> Res<Array> {
        let (lo, hi) = (low.into(), high.into());
        let span = binary(Bin::Sub, &hi.array_as(DType::F64)?, &lo.array_as(DType::F64)?)?;
        if binary(Bin::Lt, &span, 0.0)?.any(None, false)?.truth()? { bail!("ValueError: high - low < 0") }
        if !unary(Un::IsFinite, &span)?.all(None, false)?.truth()? { bail!("OverflowError: Range exceeds valid bounds") }
        self.pair(lo, hi, size, |r, lo, hi| lo + (hi - lo) * r.next_f64())
    }
    /// `normal(loc, scale, size)`.
    pub fn normal<'a, 'b>(&mut self, loc: impl Into<Operand<'a>>, scale: impl Into<Operand<'b>>, size: Option<&[usize]>) -> Res<Array> {
        let (m, s) = (loc.into(), scale.into());
        if binary(Bin::Lt, s, 0.0)?.any(None, false)?.truth()? { bail!("ValueError: scale < 0") }
        self.pair(m, s, size, |r, m, s| m + s * r.next_normal())
    }
    /// `standard_normal(size)`.
    pub fn standard_normal(&mut self, size: Option<&[usize]>) -> Res<Array> { Rng::make(size, || self.next_normal()) }
    /// `integers(low, high, size, dtype, endpoint)`; `high` None means `0..low`. The dtype changes which bits are drawn, as in numpy.
    pub fn integers<'a, 'b>(&mut self, low: impl Into<Operand<'a>>, high: Option<Operand<'b>>, size: Option<&[usize]>, dt: DType, endpoint: bool) -> Res<Array> {
        let low = low.into();
        let (lo, hi) = match high { Some(h) => (low, h), None => (Operand::Py(Scalar::Int(0)), low) };
        let (min, max) = match dt { DType::Bool => (0, 1), DType::U8 => (0, 255), DType::I32 => (i32::MIN as i64, i32::MAX as i64), DType::U32 => (0, u32::MAX as i64), DType::I64 => (i64::MIN, i64::MAX), _ => bail!("TypeError: Unsupported dtype {} for integers", dt.name()) };
        let (lo, hi) = (lo.array()?.astype(DType::I64)?, hi.array()?.astype(DType::I64)?);
        let shape = broadcast_shape(&lo.shape, &hi.shape)?;
        let scalar = shape.is_empty();
        let shape = if scalar { size.unwrap_or(&[]) } else { size.unwrap_or(&shape) };
        let span = |lo: i64, hi: i64| {
            let top = hi as i128 - !endpoint as i128;
            if (lo as i128) > top { bail!("ValueError: low >= high") }
            if lo < min || top > max as i128 { bail!("ValueError: {} is out of bounds for {}", if lo < min { "low" } else { "high" }, dt.name()) }
            Ok((top - lo as i128) as u64)
        };
        let out = if scalar {
            let lo = lo.item()?.i();
            let n = span(lo, hi.item()?.i())?;
            // narrow types take several numbers from one 32-bit draw; the leftover is dropped at the end of the call
            let (mut buf, mut left) = (0u32, 0);
            match dt {
                DType::U8 if n > 0 => Rng::make(Some(shape), || {
                    let mut byte = || { if left == 0 { buf = self.next_u32(); left = 3; } else { buf >>= 8; left -= 1; } buf & 0xff };
                    if n == 255 { return lo + byte() as i64; }
                    let ex = n as u32 + 1;
                    let mut m = byte() * ex;
                    if m & 0xff < ex { let t = (255 - n as u32) % ex; while m & 0xff < t { m = byte() * ex; } }
                    lo + (m >> 8) as i64
                })?,
                DType::Bool if n > 0 => Rng::make(Some(shape), || { if left == 0 { buf = self.next_u32(); left = 31; } else { buf >>= 1; left -= 1; } (buf & 1) as i64 })?,
                _ => {
                    let mut r = self.clone(); // a local generator stays in registers
                    let a = Rng::make(Some(shape), || lo.wrapping_add(r.bounded(n) as i64))?;
                    *self = r;
                    a
                }
            }
        } else {
            if dt != DType::I64 { bail!("ValueError: integers with array bounds supports dtype int64 only; use .astype afterwards") }
            let (a, b) = (lo.broadcast_to(shape)?.to_vec::<i64>(), hi.broadcast_to(shape)?.to_vec::<i64>());
            let n = a.iter().zip(&b).map(|(&a, &b)| span(a, b)).collect::<Res<Vec<u64>>>()?;
            let mut i = 0;
            Rng::make(Some(shape), || { i += 1; a[i - 1].wrapping_add(self.bounded(n[i - 1]) as i64) })?
        };
        out.as_type(dt)
    }
    /// `choice(n, size, replace, p, shuffle)`: int64 indices below n.
    pub fn choice_index(&mut self, n: usize, size: Option<&[usize]>, replace: bool, p: Option<&Array>, shuffle: bool) -> Res<Array> {
        let shape = size.unwrap_or(&[]);
        let count = shape.iter().try_fold(1usize, |a, &b| a.checked_mul(b)).unwrap_or(usize::MAX);
        if n == 0 && count > 0 { bail!("ValueError: a cannot be empty unless no samples are taken") }
        let mut pr = vec![];
        if let Some(p) = p {
            pr = p.to_vec::<f64>();
            if p.ndim() != 1 || pr.len() != n { bail!("ValueError: a and p must have same size: {n} and {}", pr.len()) }
            if pr.iter().any(|x| x.is_nan()) { bail!("ValueError: Probabilities contain NaN") }
            if pr.iter().any(|&x| x < 0.0) { bail!("ValueError: Probabilities are not non-negative") }
            if (pr.iter().sum::<f64>() - 1.0).abs() > 1.5e-8 { bail!("ValueError: Probabilities do not sum to 1; divide p by p.sum()") }
        }
        let cdf = |p: &[f64]| { let mut s = 0.0; let c: Vec<f64> = p.iter().map(|x| { s += x; s }).collect(); c.iter().map(|x| x / s).collect::<Vec<_>>() };
        if replace {
            if p.is_none() { return Rng::make(size, || self.bounded(n as u64 - 1) as i64); }
            let c = cdf(&pr);
            return Rng::make(size, || { let x = self.next_f64(); c.partition_point(|&v| v <= x) as i64 });
        }
        if count > n { bail!("ValueError: Cannot take a larger sample than population when replace is False") }
        let ix: Vec<i64> = if p.is_some() {
            if pr.iter().filter(|&&x| x > 0.0).count() < count { bail!("ValueError: Fewer non-zero entries in p than size") }
            let mut found: Vec<i64> = vec![];
            while found.len() < count {
                let x: Vec<f64> = (found.len()..count).map(|_| self.next_f64()).collect();
                for &f in &found { pr[f as usize] = 0.0; }
                let c = cdf(&pr);
                let old = found.len();
                for x in x { let i = c.partition_point(|&v| v <= x) as i64; if !found[old..].contains(&i) { found.push(i); } }
            }
            found
        } else if n > 10000 && count > n / if shuffle { 50 } else { 20 } {
            let mut v: Vec<i64> = (0..n as i64).collect();
            self.shuffle_slice(&mut v, (n - count).max(1));
            v.split_off(n - count)
        } else {
            // Floyd's sampling
            let mut seen = std::collections::HashSet::with_capacity(count);
            let mut v = Vec::with_capacity(count);
            for j in n - count..n { let x = self.bounded(j as u64); let x = if seen.insert(x) { x } else { seen.insert(j as u64); j as u64 }; v.push(x as i64); }
            if shuffle { self.shuffle_slice(&mut v, 1); }
            v
        };
        Array::from_vec(ix, shape)
    }
    /// `choice(a, size, replace, p, axis)` on an array.
    pub fn choice(&mut self, a: &Array, size: Option<&[usize]>, replace: bool, p: Option<&Array>, axis: isize, shuffle: bool) -> Res<Array> {
        let ax = norm_axis(axis, a.ndim())?;
        let ix = self.choice_index(a.shape[ax], size, replace, p, shuffle)?;
        take(a, &ix, Some(ax as isize))
    }
    /// uniform in 0..=max by masking (random_interval), which numpy still uses for shuffles
    fn interval(&mut self, max: u64) -> u64 {
        let mask = u64::MAX >> max.leading_zeros().min(63);
        loop { let v = mask & if max <= u32::MAX as u64 { self.next_u32() as u64 } else { self.next_u64() }; if v <= max { return v; } }
    }
    fn shuffle_slice<T>(&mut self, v: &mut [T], first: usize) { for i in (first..v.len()).rev() { let j = self.bounded(i as u64) as usize; v.swap(i, j); } }
    /// `permutation(n)`; also the order `shuffle` puts a Python list of n items into.
    pub fn permutation_n(&mut self, n: usize) -> Array { let mut v: Vec<i64> = (0..n as i64).collect(); for i in (1..n).rev() { let j = self.interval(i as u64) as usize; v.swap(i, j); } Array::vec1(v) }
    /// `permutation(a, axis)`: a shuffled copy.
    pub fn permutation(&mut self, a: &Array, axis: isize) -> Res<Array> {
        let ax = norm_axis(axis, a.ndim())?;
        let ix = self.permutation_n(a.shape[ax]);
        take(a, &ix, Some(ax as isize))
    }
    /// `shuffle(a, axis)`, in place.
    pub fn shuffle(&mut self, a: &Array, axis: isize) -> Res<()> { a.check_write()?; let p = self.permutation(a, axis)?; a.assign(&p) }
}
impl Scalar { fn i(self) -> i64 { match self { Scalar::Int(i) => i, s => s.f64() as i64 } } }
