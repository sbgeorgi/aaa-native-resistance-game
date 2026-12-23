//! DEFLATE (RFC 1951), zlib (RFC 1950) and their checksums.
use crate::huff;
use base::{bail, par, Res};

const CRC: [[u32; 256]; 8] = {
    let mut t = [[0u32; 256]; 8];
    let mut i = 0;
    while i < 256 {
        let mut c = i as u32;
        let mut k = 0;
        while k < 8 { c = if c & 1 != 0 { 0xedb8_8320 ^ (c >> 1) } else { c >> 1 }; k += 1; }
        t[0][i] = c;
        i += 1;
    }
    let mut k = 1;
    while k < 8 {
        let mut i = 0;
        while i < 256 { t[k][i] = (t[k - 1][i] >> 8) ^ t[0][(t[k - 1][i] & 255) as usize]; i += 1; }
        k += 1;
    }
    t
};

/// CRC-32 as used by PNG, gzip and zip.
pub fn crc32(data: &[u8]) -> u32 {
    let mut c = !0u32;
    let mut it = data.chunks_exact(8);
    for d in &mut it {
        let a = c ^ u32::from_le_bytes([d[0], d[1], d[2], d[3]]);
        c = CRC[7][(a & 255) as usize] ^ CRC[6][(a >> 8 & 255) as usize] ^ CRC[5][(a >> 16 & 255) as usize] ^ CRC[4][(a >> 24) as usize]
            ^ CRC[3][d[4] as usize] ^ CRC[2][d[5] as usize] ^ CRC[1][d[6] as usize] ^ CRC[0][d[7] as usize];
    }
    for &b in it.remainder() { c = (c >> 8) ^ CRC[0][((c ^ b as u32) & 255) as usize]; }
    !c
}

/// Adler-32, the zlib trailer.
pub fn adler32(data: &[u8]) -> u32 {
    let (mut a, mut b) = (1u32, 0u32);
    // 5552 is the longest run that cannot overflow u32
    for d in data.chunks(5552) {
        // sixteen at a time, written without a running sum so the lanes are independent
        let mut lanes = d.chunks_exact(16);
        for l in &mut lanes {
            let (sum, weighted) = l.iter().zip((1..=16u32).rev()).fold((0, 0), |(s, w), (&x, k)| (s + x as u32, w + k * x as u32));
            b += 16 * a + weighted;
            a += sum;
        }
        for &x in lanes.remainder() { a += x as u32; b += a; }
        a %= 65521;
        b %= 65521;
    }
    b << 16 | a
}

const LEN_BASE: [u16; 29] = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258];
const LEN_EXTRA: [u8; 29] = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0];
const DIST_BASE: [u16; 30] = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577];
const DIST_EXTRA: [u8; 30] = [0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13];
/// order in which code-length code lengths are stored
const ORDER: [usize; 19] = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];
const WIN: usize = 32768;
/// input is cut into segments compressed in parallel; fixed, so the bytes never depend on the thread count
const SEG: usize = 256 << 10;
const BLOCK_TOKENS: usize = 32 << 10;

/// Canonical codes for the given lengths, bit-reversed because deflate writes Huffman codes MSB first into an LSB-first stream.
fn codes(len: &[u8]) -> Vec<u16> {
    let mut count = [0u16; 16];
    for &l in len { count[l as usize] += 1; }
    count[0] = 0;
    let mut next = [0u16; 16];
    for l in 1..16 { next[l] = (next[l - 1] + count[l - 1]) << 1; }
    len.iter().map(|&l| {
        if l == 0 { return 0; }
        let c = next[l as usize];
        next[l as usize] += 1;
        c.reverse_bits() >> (16 - l)
    }).collect()
}

fn fixed_lengths() -> ([u8; 288], [u8; 30]) {
    let mut l = [8u8; 288];
    l[144..256].fill(9);
    l[256..280].fill(7);
    (l, [5; 30])
}

struct BitW { out: Vec<u8>, buf: u64, n: u32 }
impl BitW {
    #[inline]
    fn put(&mut self, bits: u32, len: u32) {
        self.buf |= (bits as u64) << self.n;
        self.n += len;
        if self.n >= 32 {
            self.out.extend_from_slice(&(self.buf as u32).to_le_bytes());
            self.buf >>= 32;
            self.n -= 32;
        }
    }
    fn align(&mut self) {
        while self.n > 0 {
            self.out.push(self.buf as u8);
            self.buf >>= 8;
            self.n = self.n.saturating_sub(8);
        }
    }
    fn stored(&mut self, raw: &[u8], last: bool) {
        let n = raw.len().div_ceil(65535).max(1);
        for i in 0..n {
            let part = &raw[(i * 65535).min(raw.len())..((i + 1) * 65535).min(raw.len())];
            self.put((last && i + 1 == n) as u32, 3);
            self.align();
            self.out.extend_from_slice(&(part.len() as u16).to_le_bytes());
            self.out.extend_from_slice(&(!(part.len() as u16)).to_le_bytes());
            self.out.extend_from_slice(part);
        }
    }
}

#[inline]
fn len_code(len: usize) -> usize {
    if len == 258 { return 28; }
    let v = len - 3;
    if v < 8 { return v; }
    let l = v.ilog2() as usize;
    4 * (l - 1) + ((v >> (l - 2)) & 3)
}
#[inline]
fn dist_code(d: usize) -> usize {
    let v = d - 1;
    if v < 4 { return v; }
    let l = v.ilog2() as usize;
    2 * l + ((v >> (l - 1)) & 1)
}

/// writes one block as stored, fixed or dynamic, whichever is smallest; a token is `dist << 16 | (literal or length)`
fn block(w: &mut BitW, toks: &[u32], raw: &[u8], last: bool) {
    let (mut lf, mut df) = ([0u32; 286], [0u32; 30]);
    let mut extra = 0u64;
    lf[256] = 1;
    for &t in toks {
        let (d, v) = ((t >> 16) as usize, (t & 0xffff) as usize);
        if d == 0 { lf[v] += 1; continue; }
        let (lc, dc) = (len_code(v), dist_code(d));
        lf[257 + lc] += 1;
        df[dc] += 1;
        extra += (LEN_EXTRA[lc] + DIST_EXTRA[dc]) as u64;
    }
    let (ll, dl) = (huff::lengths(&lf, 15), huff::lengths(&df, 15));
    let used = |l: &[u8]| l.iter().rposition(|&x| x > 0).map_or(1, |p| p + 1);
    let (hlit, hdist) = (used(&ll).max(257), used(&dl));
    // run-length code the two length tables: (symbol, extra value, extra bits)
    let seq: Vec<u8> = ll[..hlit].iter().chain(&dl[..hdist]).copied().collect();
    let mut rle: Vec<(u8, u8, u8)> = Vec::new();
    let mut i = 0;
    while i < seq.len() {
        let v = seq[i];
        let mut run = seq[i..].iter().take_while(|&&x| x == v).count();
        i += run;
        if v == 0 {
            while run >= 11 { let n = run.min(138); rle.push((18, (n - 11) as u8, 7)); run -= n; }
            if run >= 3 { rle.push((17, (run - 3) as u8, 3)); run = 0; }
        } else {
            rle.push((v, 0, 0));
            run -= 1;
            while run >= 3 { let n = run.min(6); rle.push((16, (n - 3) as u8, 2)); run -= n; }
        }
        for _ in 0..run { rle.push((v, 0, 0)); }
    }
    let mut cf = [0u32; 19];
    for r in &rle { cf[r.0 as usize] += 1; }
    let cl = huff::lengths(&cf, 7);
    let hclen = ORDER.iter().rposition(|&s| cl[s] > 0).map_or(4, |p| (p + 1).max(4));

    let (fl, fd) = fixed_lengths();
    let cost = |f: &[u32], l: &[u8]| f.iter().zip(l).map(|(&f, &l)| f as u64 * l as u64).sum::<u64>();
    let dynamic = 17 + 3 * hclen as u64 + rle.iter().map(|r| (cl[r.0 as usize] + r.2) as u64).sum::<u64>() + cost(&lf, &ll) + cost(&df, &dl) + extra;
    let fixed = 3 + cost(&lf, &fl) + cost(&df, &fd) + extra;
    let stored = (raw.len() + 5 * raw.len().div_ceil(65535).max(1)) as u64 * 8;
    if stored < dynamic.min(fixed) { return w.stored(raw, last); }

    let (ll, dl) = if fixed <= dynamic {
        w.put(last as u32 | 2, 3);
        (fl.to_vec(), fd.to_vec())
    } else {
        w.put(last as u32 | 4, 3);
        w.put((hlit - 257) as u32, 5);
        w.put((hdist - 1) as u32, 5);
        w.put((hclen - 4) as u32, 4);
        for &s in &ORDER[..hclen] { w.put(cl[s] as u32, 3); }
        let cc = codes(&cl);
        for &(s, v, n) in &rle {
            w.put(cc[s as usize] as u32, cl[s as usize] as u32);
            w.put(v as u32, n as u32);
        }
        (ll, dl)
    };
    let (lc, dc) = (codes(&ll), codes(&dl));
    for &t in toks {
        let (d, v) = ((t >> 16) as usize, (t & 0xffff) as usize);
        if d == 0 { w.put(lc[v] as u32, ll[v] as u32); continue; }
        let (a, b) = (len_code(v), dist_code(d));
        w.put(lc[257 + a] as u32, ll[257 + a] as u32);
        w.put((v - LEN_BASE[a] as usize) as u32, LEN_EXTRA[a] as u32);
        w.put(dc[b] as u32, dl[b] as u32);
        w.put((d - DIST_BASE[b] as usize) as u32, DIST_EXTRA[b] as u32);
    }
    w.put(lc[256] as u32, ll[256] as u32);
}

/// hash chains over one segment plus the 32 KiB before it
struct Matcher<'a> { d: &'a [u8], head: Vec<u32>, prev: Vec<u32>, chain: usize, nice: usize, min: usize }
impl Matcher<'_> {
    #[inline]
    fn hash(&self, i: usize) -> usize {
        let v = match self.d.get(i..i + 8) {
            Some(w) => u64::from_le_bytes(w.try_into().unwrap()),
            None => self.d[i..].iter().rev().fold(0, |v, &x| v << 8 | x as u64),
        };
        // only the bytes a match must share: more of them means far shorter chains
        let bytes = if self.min > 3 { 5 } else { 3 };
        ((v & (!0 >> (64 - 8 * bytes))).wrapping_mul(0x9e37_79b9_7f4a_7c15) >> 49) as usize
    }
    #[inline]
    fn insert(&mut self, i: usize) {
        if i + 3 > self.d.len() { return; }
        let h = self.hash(i);
        self.prev[i & (WIN - 1)] = self.head[h];
        self.head[h] = i as u32;
    }
    /// longest match at i that is longer than `best`, as (length, distance); inserts i
    fn find(&mut self, i: usize, best: usize) -> (usize, usize) {
        let d = self.d;
        let max = (d.len() - i).min(258);
        if max < 3 { return (0, 0); }
        let (mut best, mut dist) = (best.max(2), 0);
        let mut c = self.head[self.hash(i)] as usize;
        let mut left = self.chain;
        while c < i && i - c <= WIN && left > 0 && best < max {
            left -= 1;
            if d[c + best] == d[i + best] {
                let mut n = 0;
                while n + 8 <= max {
                    let x = u64::from_le_bytes(d[c + n..c + n + 8].try_into().unwrap()) ^ u64::from_le_bytes(d[i + n..i + n + 8].try_into().unwrap());
                    if x != 0 { n += x.trailing_zeros() as usize / 8; break; }
                    n += 8;
                }
                if n + 8 > max { while n < max && d[c + n] == d[i + n] { n += 1; } }
                if n > best {
                    best = n;
                    dist = i - c;
                    if n >= self.nice { break; }
                }
            }
            let p = self.prev[c & (WIN - 1)] as usize;
            if p >= c { break; }
            c = p;
        }
        self.insert(i);
        // a short far match costs more bits than three literals
        if dist == 0 || best < self.min || (best == 3 && dist > 4096) { (0, 0) } else { (best, dist) }
    }
}

fn segment(data: &[u8], start: usize, end: usize, level: u8, min: usize, last: bool) -> Vec<u8> {
    let (chain, lazy, nice) =
        [(4, 0, 8), (8, 0, 16), (16, 0, 32), (16, 4, 32), (32, 16, 64), (128, 16, 128), (256, 32, 128), (1024, 128, 258), (4096, 258, 258)][level.clamp(1, 9) as usize - 1];
    let base = start.saturating_sub(WIN);
    let d = &data[base..end];
    let mut m = Matcher { d, head: vec![u32::MAX; 1 << 15], prev: vec![u32::MAX; WIN], chain, nice, min };
    let mut i = start - base;
    for k in 0..i { m.insert(k); }
    let mut w = BitW { out: Vec::with_capacity((end - start) / 3 + 64), buf: 0, n: 0 };
    let mut toks: Vec<u32> = Vec::with_capacity(BLOCK_TOKENS + 1);
    // the match found one position back, waiting to see whether this position has a longer one
    let mut held: Option<(usize, usize)> = None;
    let (mut from, mut covered) = (i, i);
    macro_rules! emit {
        ($t:expr, $n:expr) => {{
            toks.push($t);
            covered += $n;
            if toks.len() >= BLOCK_TOKENS {
                block(&mut w, &toks, &d[from..covered], false);
                toks.clear();
                from = covered;
            }
        }};
    }
    while i < d.len() {
        let had = held.map_or(0, |h| h.0);
        let (len, dist) = if had < 3 || had < lazy { m.find(i, had) } else { m.insert(i); (0, 0) };
        match held {
            Some((hl, hd)) if hl >= 3 && len <= hl => {
                emit!((hd << 16 | hl) as u32, hl);
                for k in i + 1..i - 1 + hl { m.insert(k); }
                i += hl - 1;
                held = None;
                continue;
            }
            Some(_) => emit!(d[i - 1] as u32, 1),
            None => {}
        }
        held = Some((len, dist));
        i += 1;
    }
    match held {
        Some((hl, hd)) if hl >= 3 => emit!((hd << 16 | hl) as u32, hl),
        Some(_) => emit!(d[i - 1] as u32, 1),
        None => {}
    }
    if !toks.is_empty() || last { block(&mut w, &toks, &d[from..covered], last); }
    // an empty stored block ends on a byte boundary, so segments concatenate
    if !last { w.stored(&[], false); }
    w.align();
    w.out
}

/// Raw DEFLATE stream at level 6.
pub fn deflate(data: &[u8]) -> Vec<u8> { deflate_level(data, 6) }

/// Raw DEFLATE stream; level 0 stores, 1 is fastest, 9 smallest.
pub fn deflate_level(data: &[u8], level: u8) -> Vec<u8> { compress(data, level, 3) }

/// `min` is the shortest match worth taking
fn compress(data: &[u8], level: u8, min: usize) -> Vec<u8> {
    if level == 0 {
        let mut w = BitW { out: Vec::with_capacity(data.len() + data.len() / 13000 + 16), buf: 0, n: 0 };
        w.stored(data, true);
        return w.out;
    }
    let n = data.len().div_ceil(SEG).max(1);
    par::map(n, |i| segment(data, i * SEG, ((i + 1) * SEG).min(data.len()), level, min, i + 1 == n)).concat()
}

/// zlib stream (header, DEFLATE, Adler-32) at level 6.
pub fn zlib(data: &[u8]) -> Vec<u8> { zlib_level(data, 6) }

/// zlib stream at the given level (0..=9).
pub fn zlib_level(data: &[u8], level: u8) -> Vec<u8> { wrap(data, compress(data, level, 3)) }

/// zlib for filtered image rows, where short matches cost more bits than the near-zero literals they replace
pub(crate) fn zlib_filtered(data: &[u8], level: u8) -> Vec<u8> { wrap(data, compress(data, level, 6)) }

fn wrap(data: &[u8], body: Vec<u8>) -> Vec<u8> {
    let mut out = vec![0x78, 0x9c];
    out.extend(body);
    out.extend(adler32(data).to_be_bytes());
    out
}

/// out of line so the bit reader stays small enough to inline
#[cold]
fn truncated() -> base::Error { base::Error("deflate data is truncated".into()) }

struct Bits<'a> { d: &'a [u8], pos: usize, buf: u64, n: u32 }
impl Bits<'_> {
    #[inline]
    fn fill(&mut self) {
        if let Some(w) = self.d.get(self.pos..self.pos + 8) {
            // whole-word refill: bits above `n` are the ones the next refill ORs in again
            self.buf |= u64::from_le_bytes(w.try_into().unwrap()) << self.n;
            self.pos += (63 - self.n as usize) >> 3;
            self.n |= 56;
            return;
        }
        while self.n <= 56 && self.pos < self.d.len() {
            self.buf |= (self.d[self.pos] as u64) << self.n;
            self.n += 8;
            self.pos += 1;
        }
    }
    #[inline]
    fn drop_bits(&mut self, k: u32) -> Res<()> {
        if k > self.n { return Err(truncated()); }
        self.buf >>= k;
        self.n -= k;
        Ok(())
    }
    #[inline]
    fn take(&mut self, k: u32) -> Res<usize> {
        if self.n < k { self.fill(); }
        let v = self.buf & ((1u64 << k) - 1);
        self.drop_bits(k)?;
        Ok(v as usize)
    }
}

const FAST: u32 = 10;
struct Table { fast: [u16; 1 << FAST], count: [u16; 16], sym: Vec<u16> }
impl Table {
    fn new(len: &[u8]) -> Res<Table> {
        let mut count = [0u16; 16];
        for &l in len { count[l as usize] += 1; }
        count[0] = 0;
        let mut left = 1i32;
        for &c in &count[1..] {
            left = (left << 1) - c as i32;
            if left < 0 { bail!("deflate data has an over-subscribed Huffman code"); }
        }
        // only the degenerate one-code (or empty) table may be incomplete
        if left > 0 && count.iter().map(|&c| c as u32).sum::<u32>() > 1 { bail!("deflate data has an incomplete Huffman code"); }
        let mut off = [0u16; 16];
        for l in 1..15 { off[l + 1] = off[l] + count[l]; }
        let mut sym = vec![0u16; len.len()];
        for (s, &l) in len.iter().enumerate() {
            if l > 0 { sym[off[l as usize] as usize] = s as u16; off[l as usize] += 1; }
        }
        let mut fast = [0u16; 1 << FAST];
        for (s, (&l, &c)) in len.iter().zip(&codes(len)).enumerate() {
            if l == 0 || l as u32 > FAST { continue; }
            for k in (c as usize..1 << FAST).step_by(1 << l) { fast[k] = (s as u16) << 4 | l as u16; }
        }
        Ok(Table { fast, count, sym })
    }
    /// the next symbol only if it is a literal whose whole code is already loaded
    #[inline]
    fn literal(&self, b: &mut Bits) -> Option<u8> {
        let e = self.fast[(b.buf & ((1 << FAST) - 1)) as usize];
        let len = (e & 15) as u32;
        if len == 0 || e >= 256 << 4 || len > b.n { return None; }
        b.buf >>= len;
        b.n -= len;
        Some((e >> 4) as u8)
    }
    #[inline]
    fn read(&self, b: &mut Bits) -> Res<usize> {
        if b.n < 15 { b.fill(); }
        let e = self.fast[(b.buf & ((1 << FAST) - 1)) as usize];
        if e != 0 {
            b.drop_bits((e & 15) as u32)?;
            return Ok((e >> 4) as usize);
        }
        let (mut code, mut first, mut index) = (0usize, 0usize, 0usize);
        for l in 1..16 {
            code |= b.take(1)?;
            let c = self.count[l] as usize;
            if code < first + c { return Ok(self.sym[index + code - first] as usize); }
            index += c;
            first = (first + c) << 1;
            code <<= 1;
        }
        bail!("deflate data has an invalid Huffman code")
    }
}

/// decodes a raw stream of at most `max` output bytes; also returns how many input bytes it used
fn inflate_used(data: &[u8], max: usize) -> Res<(Vec<u8>, usize)> {
    let mut b = Bits { d: data, pos: 0, buf: 0, n: 0 };
    let mut out: Vec<u8> = Vec::with_capacity(data.len().saturating_mul(3).min(max).min(1 << 26));
    let room = |out: &Vec<u8>, n: usize| -> Res<()> {
        if n > max - out.len() { bail!("deflate data expands past the {max} byte limit"); }
        Ok(())
    };
    loop {
        let last = b.take(1)? != 0;
        match b.take(2)? {
            0 => {
                b.drop_bits(b.n & 7)?;
                let (n, inv) = (b.take(16)?, b.take(16)?);
                if n ^ 0xffff != inv { bail!("deflate stored block has a bad length"); }
                let start = b.pos - b.n as usize / 8;
                let Some(src) = data.get(start..start + n) else { bail!("deflate data is truncated") };
                room(&out, n)?;
                out.extend_from_slice(src);
                (b.pos, b.buf, b.n) = (start + n, 0, 0);
            }
            3 => bail!("deflate data has block type 3, which does not exist"),
            kind => {
                let (lt, dt) = if kind == 1 {
                    // the 30 fixed distance codes are incomplete; decoding needs all 32
                    (Table::new(&fixed_lengths().0)?, Table::new(&[5; 32])?)
                } else {
                    let (hlit, hdist, hclen) = (b.take(5)? + 257, b.take(5)? + 1, b.take(4)? + 4);
                    if hlit > 286 || hdist > 30 { bail!("deflate data declares too many Huffman codes"); }
                    let mut cl = [0u8; 19];
                    for &s in &ORDER[..hclen] { cl[s] = b.take(3)? as u8; }
                    let ct = Table::new(&cl)?;
                    let mut len = [0u8; 316];
                    let mut i = 0;
                    while i < hlit + hdist {
                        let s = ct.read(&mut b)?;
                        let (v, n) = match s {
                            0..=15 => (s as u8, 1),
                            16 if i > 0 => (len[i - 1], 3 + b.take(2)?),
                            17 => (0, 3 + b.take(3)?),
                            18 => (0, 11 + b.take(7)?),
                            _ => bail!("deflate data repeats a code length before the first one"),
                        };
                        if i + n > hlit + hdist { bail!("deflate code lengths overrun the table"); }
                        len[i..i + n].fill(v);
                        i += n;
                    }
                    if len[256] == 0 { bail!("deflate block has no end code"); }
                    (Table::new(&len[..hlit])?, Table::new(&len[hlit..hlit + hdist])?)
                };
                loop {
                    // 48 bits cover a whole match: length code, extra, distance code, extra
                    if b.n < 48 { b.fill(); }
                    let s = lt.read(&mut b)?;
                    if s < 256 {
                        room(&out, 1)?;
                        out.push(s as u8);
                        // two more usually fit in the bits already loaded
                        for _ in 0..2 {
                            let Some(x) = lt.literal(&mut b) else { break };
                            room(&out, 1)?;
                            out.push(x);
                        }
                        continue;
                    }
                    if s == 256 { break; }
                    let s = s - 257;
                    if s >= 29 { bail!("deflate data has an invalid length code"); }
                    let n = LEN_BASE[s] as usize + b.take(LEN_EXTRA[s] as u32)?;
                    let ds = dt.read(&mut b)?;
                    if ds >= 30 { bail!("deflate data has an invalid distance code"); }
                    let d = DIST_BASE[ds] as usize + b.take(DIST_EXTRA[ds] as u32)?;
                    if d > out.len() { bail!("deflate data points before the start of the output"); }
                    room(&out, n)?;
                    // a match may overlap itself: each pass can copy twice what the last one did
                    let (from, end) = (out.len() - d, out.len() + n);
                    while out.len() < end { out.extend_from_within(from..from + (end - out.len()).min(out.len() - from)); }
                }
            }
        }
        if last { return Ok((out, b.pos - b.n as usize / 8)); }
    }
}

/// Decodes a raw DEFLATE stream of at most 512 MiB.
pub fn inflate(data: &[u8]) -> Res<Vec<u8>> { inflate_max(data, 1 << 29) }

/// Decodes a raw DEFLATE stream, failing once the output would pass `max` bytes.
pub fn inflate_max(data: &[u8], max: usize) -> Res<Vec<u8>> { inflate_used(data, max).map(|x| x.0) }

/// Decodes a zlib stream of at most 512 MiB and checks its Adler-32.
pub fn unzlib(data: &[u8]) -> Res<Vec<u8>> { unzlib_max(data, 1 << 29) }

/// Decodes a zlib stream of at most `max` output bytes and checks its Adler-32.
pub fn unzlib_max(data: &[u8], max: usize) -> Res<Vec<u8>> {
    if data.len() < 6 || data[0] & 15 != 8 || data[0] >> 4 > 7 || (data[0] as u32 * 256 + data[1] as u32) % 31 != 0 || data[1] & 32 != 0 {
        bail!("not a zlib stream (bad or truncated header)");
    }
    let (out, used) = inflate_used(&data[2..], max)?;
    let Some(sum) = data.get(2 + used..6 + used) else { bail!("zlib stream has no checksum (truncated)") };
    if sum != adler32(&out).to_be_bytes() { bail!("zlib checksum mismatch (corrupt data)"); }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    pub fn noise(n: usize, seed: u64) -> Vec<u8> {
        let mut x = seed | 1;
        (0..n).map(|_| { x ^= x << 13; x ^= x >> 7; x ^= x << 17; (x >> 32) as u8 }).collect()
    }
    #[test]
    fn checksums() {
        assert_eq!(crc32(b"123456789"), 0xcbf4_3926);
        assert_eq!(adler32(b"Wikipedia"), 0x11e6_0398);
    }
    #[test]
    fn symbol_codes_match_the_tables() {
        for l in 3..=258usize {
            let c = len_code(l);
            assert!(l >= LEN_BASE[c] as usize && l < LEN_BASE[c] as usize + (1 << LEN_EXTRA[c]), "{l}");
        }
        for d in 1..=32768usize {
            let c = dist_code(d);
            assert!(d >= DIST_BASE[c] as usize && d < DIST_BASE[c] as usize + (1 << DIST_EXTRA[c]), "{d}");
        }
    }
    #[test]
    fn round_trips() {
        let text = b"the quick brown fox jumps over the lazy dog. ".repeat(20000);
        let mixed: Vec<u8> = noise(100_000, 3).into_iter().chain(vec![0; 400_000]).chain(noise(200_000, 9).iter().map(|x| x & 3)).collect();
        for d in [vec![], vec![7], b"abcabcabc".to_vec(), text, mixed, noise(70_000, 1)] {
            for level in [0, 1, 4, 6, 9] {
                let c = zlib_level(&d, level);
                assert_eq!(unzlib(&c).unwrap(), d, "len {} level {level}", d.len());
                assert!(c.len() <= d.len() + d.len() / 1000 + 32);
            }
        }
        assert!(deflate(&vec![0; 1 << 20]).len() < 2000);
    }
    #[test]
    fn same_bytes_at_any_thread_count() {
        let d: Vec<u8> = (0..900_000u32).map(|i| (i % 251) as u8 ^ (i >> 11) as u8).collect();
        let a = deflate(&d);
        base::par::set_threads(1);
        let b = deflate(&d);
        base::par::set_threads(0);
        assert_eq!(a, b);
    }
    #[test]
    fn garbage_is_an_error() {
        for bad in [&[][..], &[0x78], &[6], &[1, 5, 0, 0, 0], &[0x78, 0x9c, 3, 0, 0, 0, 0, 9]] {
            assert!(unzlib(bad).is_err());
        }
        assert!(inflate(&[6, 0]).is_err());
        assert!(inflate_max(&deflate(&[0; 1000]), 999).is_err());
        let good = zlib(&b"hello hello hello".repeat(100));
        for n in 0..good.len() - 1 { assert!(unzlib(&good[..n]).is_err(), "cut at {n}"); }
        // every single-byte corruption is an error or (in unused padding) harmless, never a panic
        for i in 0..good.len() { let mut g = good.clone(); g[i] ^= 0x55; let _ = unzlib(&g); }
        for s in 0..2000 { let _ = inflate_max(&noise(64, s), 4096); }
    }
}
