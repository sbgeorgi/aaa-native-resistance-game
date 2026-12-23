//! VP8L (lossless) decoder, RFC 9649 section 3. Pixels are 0xAARRGGBB.
use crate::bits::BitR;
use crate::tables::NEAR;
use base::{bail, Res};

pub const LEN_ORDER: [usize; 19] = [17, 18, 0, 1, 2, 3, 4, 5, 16, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15];
const LUT: u32 = 8;

/// Canonical prefix code: a table for codes up to 8 bits, a bitwise walk for longer ones.
struct Huff { lut: Vec<(u8, u16)>, mask: u32, count: [u16; 16], syms: Vec<u16> }
impl Huff {
    fn new(len: &[u8]) -> Res<Huff> {
        let mut count = [0u16; 16];
        for &l in len { count[l as usize] += 1; }
        count[0] = 0;
        let max = (1..16).rev().find(|&l| count[l] > 0).unwrap_or(0) as u32;
        let used: u32 = count.iter().map(|&c| c as u32).sum();
        if used <= 1 {
            let s = len.iter().position(|&l| l > 0).unwrap_or(0) as u16;
            return Ok(Huff { lut: vec![(0, s)], mask: 0, count, syms: vec![] });
        }
        if (1..16).map(|l| (count[l] as u32) << (15 - l)).sum::<u32>() != 1 << 15 { bail!("a VP8L prefix code is incomplete; the file is damaged"); }
        let mut at = [0u16; 17];
        for l in 1..16 { at[l + 1] = at[l] + count[l]; }
        let mut syms = vec![0u16; used as usize];
        for (s, &l) in len.iter().enumerate() { if l > 0 { syms[at[l as usize] as usize] = s as u16; at[l as usize] += 1; } }
        let bits = max.min(LUT);
        let mut lut = vec![(0xffu8, 0u16); 1 << bits];
        let (mut code, mut i) = (0u32, 0);
        for l in 1..=bits {
            for _ in 0..count[l as usize] {
                let r = code.reverse_bits() >> (32 - l);
                for k in (r..1 << bits).step_by(1 << l) { lut[k as usize] = (l as u8, syms[i]); }
                i += 1;
                code += 1;
            }
            code <<= 1;
        }
        Ok(Huff { lut, mask: (1 << bits) - 1, count, syms })
    }
    #[inline(always)] fn read(&self, r: &mut BitR) -> usize {
        r.fill();
        let (l, s) = self.lut[(r.peek() & self.mask) as usize];
        if l != 0xff { r.skip(l as u32); return s as usize; }
        let (mut code, mut first, mut index, bits) = (0i32, 0i32, 0i32, r.peek());
        for l in 1..16 {
            code |= (bits >> (l - 1) & 1) as i32;
            let c = self.count[l] as i32;
            if code - first < c { r.skip(l as u32); return self.syms[(index + code - first) as usize] as usize; }
            index += c;
            first = (first + c) << 1;
            code <<= 1;
        }
        0 // not reachable: the code is complete
    }
}

fn code(r: &mut BitR, n: usize) -> Res<Huff> {
    let mut len = vec![0u8; n];
    if r.get(1) == 1 {
        let two = r.get(1) == 1;
        let wide = r.get(1);
        let a = r.get(1 + 7 * wide) as usize;
        let b = if two { r.get(8) as usize } else { a };
        if a.max(b) >= n { bail!("a VP8L prefix code names symbol {} of {n}; the file is damaged", a.max(b)); }
        (len[a], len[b]) = (1, 1);
        return Huff::new(&len);
    }
    let mut cl = [0u8; 19];
    let k = 4 + r.get(4) as usize;
    for &i in &LEN_ORDER[..k] { cl[i] = r.get(3) as u8; }
    let h = Huff::new(&cl)?;
    let mut left = if r.get(1) == 1 { let b = 2 + 2 * r.get(3); 2 + r.get(b) as usize } else { n };
    if left > n { bail!("a VP8L prefix code has {left} lengths for {n} symbols; the file is damaged"); }
    let (mut i, mut prev) = (0, 8u8);
    while i < n && left > 0 {
        left -= 1;
        let (v, rep) = match h.read(r) {
            16 => (prev, 3 + r.get(2)),
            17 => (0, 3 + r.get(3)),
            18 => (0, 11 + r.get(7)),
            v => { if v > 0 { prev = v as u8; } (v as u8, 1) }
        };
        let e = i + rep as usize;
        if e > n { bail!("a VP8L code length run passes the end of its table; the file is damaged"); }
        len[i..e].fill(v);
        i = e;
    }
    Huff::new(&len)
}

#[inline(always)] fn prefix(r: &mut BitR, s: usize) -> usize {
    if s < 4 { return s + 1; }
    let extra = (s as u32 - 2) >> 1;
    ((2 + (s & 1)) << extra) + r.get(extra) as usize + 1
}

/// entropy-coded image; `main` allows the entropy image of the full picture
fn image(r: &mut BitR, w: usize, h: usize, main: bool) -> Res<Vec<u32>> {
    let cache_bits = if r.get(1) == 1 { r.get(4) } else { 0 };
    if cache_bits > 11 { bail!("the VP8L colour cache has {cache_bits} bits, 11 is the limit; the file is damaged"); }
    let (mut meta, mut mb, mut groups) = (vec![], 0, 1);
    if main && r.get(1) == 1 {
        mb = r.get(3) + 2;
        meta = image(r, w.div_ceil(1 << mb), h.div_ceil(1 << mb), false)?;
        for m in &mut meta { *m = *m >> 8 & 0xffff; groups = groups.max(*m as usize + 1); }
    }
    let cache_n = if cache_bits > 0 { 1usize << cache_bits } else { 0 };
    let mut codes = vec![];
    for _ in 0..groups {
        codes.push([code(r, 280 + cache_n)?, code(r, 256)?, code(r, 256)?, code(r, 256)?, code(r, 40)?]);
        if r.overrun() { bail!("the VP8L data is cut off in its prefix codes"); }
    }
    let mut cache = vec![0u32; cache_n];
    let slot = |v: u32| (v.wrapping_mul(0x1e35a7bd) >> (32 - cache_bits)) as usize;
    let n = w * h;
    let mut px: Vec<u32> = Vec::with_capacity(n);
    let mbw = w.div_ceil(1 << mb);
    let (mut x, mut y) = (0, 0);
    let mut g = &codes[0];
    while px.len() < n {
        if groups > 1 { g = &codes[meta[(y >> mb) * mbw + (x >> mb)] as usize]; }
        let s = g[0].read(r);
        let from = px.len();
        if s < 256 {
            let (rd, bl, al) = (g[1].read(r) as u32, g[2].read(r) as u32, g[3].read(r) as u32);
            px.push(al << 24 | rd << 16 | (s as u32) << 8 | bl);
        } else if s < 280 {
            let len = prefix(r, s - 256);
            let ds = g[4].read(r);
            let d = prefix(r, ds);
            let d = if d > 120 { d - 120 } else { let (a, b) = NEAR[d - 1]; (a as i64 + b as i64 * w as i64).max(1) as usize };
            if d > from || len > n - from { bail!("a VP8L copy of {len} pixels from {d} back at pixel {from} of {n} leaves the picture; the file is damaged"); }
            if d >= len { px.extend_from_within(from - d..from - d + len); } else { for i in from..from + len { px.push(px[i - d]); } }
        } else { px.push(cache[s - 280]); }
        if cache_n > 0 { for i in from..px.len() { cache[slot(px[i])] = px[i]; } }
        x += px.len() - from;
        if x >= w {
            y += x / w;
            x %= w;
            if r.overrun() { bail!("the VP8L data is cut off in row {y} of {h}"); }
        }
    }
    if r.overrun() { bail!("the VP8L data is cut off"); }
    Ok(px)
}

#[inline(always)] pub fn add(a: u32, b: u32) -> u32 {
    ((a & 0xff00ff00).wrapping_add(b & 0xff00ff00) & 0xff00ff00) | ((a & 0xff00ff).wrapping_add(b & 0xff00ff) & 0xff00ff)
}
#[inline(always)] fn avg(a: u32, b: u32) -> u32 { (((a ^ b) & 0xfefefefe) >> 1) + (a & b) }
#[inline(always)] fn per(f: impl Fn(u32) -> i32) -> u32 { (0..4).fold(0, |v, c| v | (f(c * 8).clamp(0, 255) as u32) << (c * 8)) }
#[inline(always)] fn ch(v: u32, s: u32) -> i32 { (v >> s & 255) as i32 }

/// predictor modes 0..13 from left, top, top-right and top-left
#[inline(always)] pub fn predict(m: u32, l: u32, t: u32, tr: u32, tl: u32) -> u32 {
    match m {
        1 => l,
        2 => t,
        3 => tr,
        4 => tl,
        5 => avg(avg(l, tr), t),
        6 => avg(l, tl),
        7 => avg(l, t),
        8 => avg(tl, t),
        9 => avg(t, tr),
        10 => avg(avg(l, tl), avg(t, tr)),
        11 => {
            let d = |a: u32| (0..4).map(|c| (ch(a, c * 8) - ch(tl, c * 8)).abs()).sum::<i32>();
            if d(t) < d(l) { l } else { t }
        }
        12 => per(|s| ch(l, s) + ch(t, s) - ch(tl, s)),
        13 => { let a = avg(l, t); per(|s| ch(a, s) + (ch(a, s) - ch(tl, s)) / 2) }
        _ => 0xff000000,
    }
}
#[inline(always)] pub fn delta(t: u32, c: u32) -> u32 { ((t as i8 as i32 * c as i8 as i32) >> 5) as u32 }

/// Decodes the stream after the size header. Fails before allocating when the size cannot be believed.
pub fn decode(data: &[u8], w: usize, h: usize) -> Res<Vec<u32>> {
    // a solid picture needs almost no data, so sizes up to 8192x8192 are always believed and larger ones must show some
    if w * h > 1 << 26 && w * h / 4096 > data.len() { bail!("the VP8L data claims {w}x{h} pixels in {} bytes, which is not believed above 8192x8192", data.len()); }
    let r = &mut BitR::new(data);
    let (mut list, mut seen, mut cw) = (vec![], 0u32, w);
    while r.get(1) == 1 {
        let kind = r.get(2);
        if seen >> kind & 1 != 0 { bail!("a VP8L transform appears twice; the file is damaged"); }
        seen |= 1 << kind;
        match kind {
            0 | 1 => { let b = r.get(3) + 2; list.push((kind, b, cw, image(r, cw.div_ceil(1 << b), h.div_ceil(1 << b), false)?)); }
            2 => list.push((2, 0, cw, vec![])),
            _ => {
                let n = r.get(8) as usize + 1;
                let mut pal = image(r, n, 1, false)?;
                for i in 1..n { pal[i] = add(pal[i], pal[i - 1]); }
                let b = if n <= 2 { 3 } else if n <= 4 { 2 } else { (n <= 16) as u32 };
                pal.resize(256, 0);
                list.push((3, b, cw, pal));
                cw = cw.div_ceil(1 << b);
            }
        }
    }
    let mut px = image(r, cw, h, true)?;
    for (kind, b, w, d) in list.into_iter().rev() {
        let tw = w.div_ceil(1 << b);
        match kind {
            0 => for y in 0..h {
                for x in 0..w {
                    let i = y * w + x;
                    let p = if y == 0 { if x == 0 { 0xff000000 } else { px[i - 1] } } else if x == 0 { px[i - w] } else {
                        predict(d[(y >> b) * tw + (x >> b)] >> 8 & 15, px[i - 1], px[i - w], px[i - w + 1], px[i - w - 1])
                    };
                    px[i] = add(px[i], p);
                }
            },
            1 => for (y, row) in px.chunks_mut(w).enumerate() {
                for (x, p) in row.iter_mut().enumerate() {
                    let t = d[(y >> b) * tw + (x >> b)];
                    let (r, g, b) = (*p >> 16, *p >> 8, *p);
                    let r = r.wrapping_add(delta(t, g)) & 255;
                    let b = b.wrapping_add(delta(t >> 8, g)).wrapping_add(delta(t >> 16, r)) & 255;
                    *p = *p & 0xff00ff00 | r << 16 | b;
                }
            },
            2 => for p in &mut px { let g = *p >> 8 & 255; *p = add(*p, g << 16 | g); },
            _ if b == 0 => for p in &mut px { *p = d[(*p >> 8 & 255) as usize]; },
            _ => {
                let bits = 8 >> b;
                px = (0..w * h).map(|i| {
                    let (x, y) = (i % w, i / w);
                    d[(px[y * tw + (x >> b)] >> (8 + (x as u32 & ((1 << b) - 1)) * bits) & ((1 << bits) - 1)) as usize]
                }).collect();
            }
        }
    }
    Ok(px)
}
