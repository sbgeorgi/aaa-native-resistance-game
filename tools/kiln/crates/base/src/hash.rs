//! 128-bit content hash for cache keys and determinism checks. Not cryptographic: never use it against an adversary.
#[derive(Clone, Copy)]
pub struct Hasher { a: u64, b: u64, n: u64 }
#[inline] fn mum(x: u64, y: u64) -> u64 { let r = x as u128 * y as u128; r as u64 ^ (r >> 64) as u64 }
const K: [u64; 4] = [0xa0761d6478bd642f, 0xe7037ed1a0b428db, 0x8ebc6af09c88c6e3, 0x589965cc75374cc3];
impl Default for Hasher { fn default() -> Self { Hasher { a: K[0], b: K[1], n: 0 } } }
impl Hasher {
    fn word(&mut self, w: u64) { self.a = mum(self.a ^ w, K[2]); self.b = mum(self.b.rotate_left(23) ^ w, K[3] ^ self.a); }
    /// length-prefixed, so ("ab","c") and ("a","bc") differ
    pub fn write(&mut self, d: &[u8]) -> &mut Self {
        self.word(d.len() as u64 ^ K[1]);
        let mut c = d.chunks_exact(8);
        for w in &mut c { self.word(u64::from_le_bytes(w.try_into().unwrap())); }
        let mut t = [0u8; 8];
        t[..c.remainder().len()].copy_from_slice(c.remainder());
        self.word(u64::from_le_bytes(t));
        self.n += d.len() as u64;
        self
    }
    pub fn floats(&mut self, d: &[f32]) -> &mut Self {
        self.word(d.len() as u64);
        for p in d.chunks(2) { self.word(p[0].to_bits() as u64 | (p.get(1).map_or(0, |v| v.to_bits() as u64) << 32)); }
        self
    }
    pub fn hex(&self) -> String { format!("{:016x}{:016x}", mum(self.a ^ self.n, K[0]), mum(self.b ^ self.n, K[1])) }
}
pub fn hash(d: &[u8]) -> String { Hasher::default().write(d).hex() }
#[test]
fn separates() {
    let h = |p: &[&str]| { let mut h = Hasher::default(); for s in p { h.write(s.as_bytes()); } h.hex() };
    assert_ne!(h(&["ab", "c"]), h(&["a", "bc"]));
    assert_ne!(hash(b"\0"), hash(b"\0\0"));
    assert_eq!(hash(b"kiln").len(), 32);
}
