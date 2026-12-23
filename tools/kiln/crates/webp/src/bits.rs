//! Bit input and output: the VP8 boolean coder (RFC 6386 section 7) and the least-significant-bit-first streams of VP8L.

/// VP8 boolean encoder.
pub struct BoolEnc { low: u64, range: u32, bits: u32, buf: Vec<u8> }
impl BoolEnc {
    pub fn new() -> BoolEnc { BoolEnc { low: 0, range: 255, bits: 8, buf: vec![] } }
    /// writes one bit whose probability of being 0 is prob / 256
    #[inline(always)] pub fn put(&mut self, bit: bool, prob: u8) {
        let split = 1 + (((self.range - 1) * prob as u32) >> 8);
        if bit { self.low += split as u64; self.range -= split; } else { self.range = split; }
        let s = self.range.leading_zeros() - 24;
        self.range <<= s;
        self.low <<= s;
        self.bits += s;
        if self.bits >= 48 { self.spill(4); }
    }
    fn spill(&mut self, bytes: u32) {
        if self.low >> self.bits != 0 {
            // a carry runs back through finished bytes; the coder's interval never exceeds 1, so it stops inside the buffer
            for b in self.buf.iter_mut().rev() { *b = b.wrapping_add(1); if *b != 0 { break; } }
            self.low &= (1 << self.bits) - 1;
        }
        for _ in 0..bytes { self.bits -= 8; self.buf.push((self.low >> self.bits) as u8); }
        self.low &= (1 << self.bits) - 1;
    }
    /// n-bit number, most significant bit first
    pub fn num(&mut self, v: u32, n: u32) { for i in (0..n).rev() { self.put(v >> i & 1 != 0, 128); } }
    /// flag, then magnitude and sign when v is not zero
    pub fn opt_signed(&mut self, v: i32, n: u32) {
        self.put(v != 0, 128);
        if v != 0 { self.num(v.unsigned_abs(), n); self.put(v < 0, 128); }
    }
    pub fn finish(mut self) -> Vec<u8> {
        let pad = self.bits.next_multiple_of(8) - self.bits;
        self.low <<= pad;
        self.bits += pad;
        self.spill(self.bits / 8);
        self.buf
    }
}

/// VP8 boolean decoder; reads zeros past the end and counts them.
pub struct BoolDec<'a> { data: &'a [u8], pos: usize, val: u64, range: u32, bits: i32 }
impl<'a> BoolDec<'a> {
    pub fn new(data: &'a [u8]) -> BoolDec<'a> { BoolDec { data, pos: 0, val: 0, range: 255, bits: -8 } }
    #[inline(always)] pub fn get(&mut self, prob: u8) -> bool {
        // val holds bits + 8 unread bits; the top 8 are compared with the split
        if self.bits < 0 {
            for _ in 0..6 {
                self.val = self.val << 8 | self.data.get(self.pos).copied().unwrap_or(0) as u64;
                self.pos += 1;
            }
            self.bits += 48;
        }
        let split = 1 + (((self.range - 1) * prob as u32) >> 8);
        let big = (split as u64) << self.bits;
        let bit = self.val >= big;
        if bit { self.val -= big; self.range -= split; } else { self.range = split; }
        let s = self.range.leading_zeros() - 24;
        self.range <<= s;
        self.bits -= s as i32;
        bit
    }
    #[inline] pub fn flag(&mut self) -> bool { self.get(128) }
    pub fn num(&mut self, n: u32) -> u32 { (0..n).fold(0, |v, _| v << 1 | self.flag() as u32) }
    pub fn signed(&mut self, n: u32) -> i32 { let v = self.num(n) as i32; if self.flag() { -v } else { v } }
    pub fn opt_signed(&mut self, n: u32) -> i32 { if self.flag() { self.signed(n) } else { 0 } }
    /// true once bits depended on data past the end; the last bit may look up to 7 bits ahead, which encoders need not store
    pub fn overrun(&self) -> bool { self.pos as i64 * 8 - self.bits.max(0) as i64 > self.data.len() as i64 * 8 + 7 }
}

/// VP8L bit writer.
#[derive(Default)]
pub struct BitW { acc: u64, n: u32, pub buf: Vec<u8> }
impl BitW {
    #[inline(always)] pub fn put(&mut self, v: u32, n: u32) {
        debug_assert!(n <= 32 && (v as u64) >> n == 0);
        self.acc |= (v as u64) << self.n;
        self.n += n;
        if self.n >= 32 { self.buf.extend_from_slice(&(self.acc as u32).to_le_bytes()); self.acc >>= 32; self.n -= 32; }
    }
    pub fn finish(mut self) -> Vec<u8> {
        self.buf.extend_from_slice(&self.acc.to_le_bytes()[..self.n.div_ceil(8) as usize]);
        self.buf
    }
}

/// VP8L bit reader; reads zeros past the end and counts them.
pub struct BitR<'a> { data: &'a [u8], pos: usize, acc: u64, n: u32 }
impl<'a> BitR<'a> {
    pub fn new(data: &'a [u8]) -> BitR<'a> { BitR { data, pos: 0, acc: 0, n: 0 } }
    /// makes at least 32 bits available
    #[inline(always)] pub fn fill(&mut self) {
        if self.n >= 32 { return; }
        let w = match self.data.get(self.pos..self.pos + 4) {
            Some(b) => u32::from_le_bytes(b.try_into().unwrap()),
            None => (0..4).fold(0, |w, i| w | (self.data.get(self.pos + i).copied().unwrap_or(0) as u32) << (8 * i)),
        };
        self.acc |= (w as u64) << self.n;
        self.pos += 4;
        self.n += 32;
    }
    #[inline(always)] pub fn peek(&self) -> u32 { self.acc as u32 }
    #[inline(always)] pub fn skip(&mut self, n: u32) { self.acc >>= n; self.n -= n; }
    #[inline(always)] pub fn get(&mut self, n: u32) -> u32 {
        self.fill();
        let v = (self.acc & ((1u64 << n) - 1)) as u32;
        self.skip(n);
        v
    }
    pub fn overrun(&self) -> bool { self.pos * 8 > self.data.len() * 8 + self.n as usize }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn coders_round_trip() {
        let mut s = 1u32;
        let v: Vec<(bool, u8)> = (0..50_000).map(|i| {
            s = s.wrapping_mul(1664525).wrapping_add(1013904223);
            let p = if i % 3000 < 1000 { 255 } else { (s >> 20) as u8 };
            // long runs of the unlikely side force carries through many bytes
            ((s >> 8 & 255) as u8 >= p || i % 7000 > 6900, p)
        }).collect();
        let mut e = BoolEnc::new();
        for &(b, p) in &v { e.put(b, p); }
        e.opt_signed(-9, 4);
        let b = e.finish();
        let mut d = BoolDec::new(&b);
        assert!(v.iter().all(|&(b, p)| d.get(p) == b));
        assert_eq!(d.opt_signed(4), -9);
        assert!(!d.overrun());
        for _ in 0..500 { d.get(128); }
        assert!(d.overrun());

        let mut w = BitW::default();
        for i in 0..5000u32 { w.put(i.wrapping_mul(2654435761) >> 1 & ((1u64 << (i % 25)) - 1) as u32, i % 25); }
        let b = w.finish();
        let mut r = BitR::new(&b);
        assert!((0..5000u32).all(|i| r.get(i % 25) == i.wrapping_mul(2654435761) >> 1 & ((1u64 << (i % 25)) - 1) as u32));
        assert!(!r.overrun());
        r.get(32); r.get(32); r.get(32);
        assert!(r.overrun());
    }
}
