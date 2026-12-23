//! Baseline JPEG writer (ITU-T T.81) with per-image optimal Huffman tables.
use crate::{check, huff};
use base::simd::F8;
use base::{par, Image};
use std::sync::OnceLock;

/// zigzag index -> row-major index
pub(crate) const ZIGZAG: [usize; 64] = [
    0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28,
    35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63,
];
/// example quantisation tables of T.81 Annex K
const LUMA_Q: [u16; 64] = [
    16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62,
    18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99,
];
const CHROMA_Q: [u16; 64] = [
    17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99, 24, 26, 56, 99, 99, 99, 99, 99, 47, 66, 99, 99, 99, 99, 99, 99,
    99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99,
];

/// DCT-II basis as (m, transpose): m[x][u] = c(u)/2 cos((2x+1)u pi/16)
fn basis() -> &'static ([[f32; 8]; 8], [[f32; 8]; 8]) {
    static B: OnceLock<([[f32; 8]; 8], [[f32; 8]; 8])> = OnceLock::new();
    B.get_or_init(|| {
        let m: [[f32; 8]; 8] = std::array::from_fn(|x| std::array::from_fn(|u| {
            let c = if u == 0 { std::f64::consts::FRAC_1_SQRT_2 } else { 1.0 };
            (c / 2.0 * ((2 * x + 1) as f64 * u as f64 * std::f64::consts::PI / 16.0).cos()) as f32
        }));
        (m, std::array::from_fn(|u| std::array::from_fn(|x| m[x][u])))
    })
}

/// out[i] = sum over k of a[i][k] * b[k]
#[inline]
fn mm(a: &[[f32; 8]; 8], b: &[F8; 8]) -> [F8; 8] {
    std::array::from_fn(|i| (0..8).fold(F8::zero(), |s, k| F8::splat(a[i][k]).mul_add(b[k], s)))
}

/// 8x8 transform: the inverse DCT, or the forward one when `forward`
pub(crate) fn dct(block: &[f32; 64], forward: bool) -> [f32; 64] {
    let (m, t) = basis();
    let (first, second) = if forward { (t, m) } else { (m, t) };
    let rows: [F8; 8] = std::array::from_fn(|i| F8::from_slice(&block[i * 8..]));
    let tmp = mm(first, &rows).map(|r| r.arr());
    let cols: [F8; 8] = std::array::from_fn(|i| F8::load(&second[i]));
    let out = mm(&tmp, &cols);
    let mut v = [0.0; 64];
    for i in 0..8 { out[i].store(&mut v[i * 8..]); }
    v
}

/// a run/size symbol of table `t` with the magnitude bits of `v` (T.81 F.1.2): (table, symbol, bits, count)
fn symbol(t: usize, run: u8, v: i32) -> (usize, u8, u32, u32) {
    let n = 32 - v.unsigned_abs().leading_zeros();
    (t, run << 4 | n as u8, (if v < 0 { v - 1 } else { v }) as u32 & ((1 << n) - 1), n)
}

/// What to trade when writing a JPEG.
#[derive(Clone, Debug)]
pub struct JpegOpts {
    /// 1 to 100, the libjpeg scale
    pub quality: f32,
    /// 4:2:0 (half-resolution colour) instead of 4:4:4; keep false for normal maps and other data
    pub chroma420: bool,
    /// MCUs between restart markers, 0 for none
    pub restart: u16,
}

/// Encodes a baseline JPEG: 4:2:0 below quality 90, 4:4:4 from 90 up. Alpha is dropped, JPEG has none.
pub fn jpeg_encode(img: &Image, quality: f32) -> Vec<u8> {
    jpeg_encode_opts(img, &JpegOpts { quality, chroma420: quality < 90.0, restart: 0 })
}

/// Encodes a baseline JPEG; 1 and 2 channel images are written as greyscale, alpha is dropped. Sides are at most 65535.
pub fn jpeg_encode_opts(img: &Image, o: &JpegOpts) -> Vec<u8> {
    check(img.w, img.h, img.ch, img.px.len());
    let (w, h) = (img.w, img.h);
    assert!((1..=65535).contains(&w) && (1..=65535).contains(&h), "JPEG sides are 1 to 65535, got {w}x{h}");
    let q = if o.quality.is_nan() { 75.0 } else { o.quality.clamp(1.0, 100.0) };
    let scale = if q < 50.0 { 5000.0 / q } else { 200.0 - 2.0 * q };
    let qt: [[u16; 64]; 2] = [LUMA_Q, CHROMA_Q].map(|t| t.map(|v| ((v as f32 * scale + 50.0) / 100.0).floor().clamp(1.0, 255.0) as u16));
    let n = if img.ch < 3 { 1 } else { 3 };
    let sub = if n == 3 && o.chroma420 { 2 } else { 1 };
    let (mx, my) = (w.div_ceil(8 * sub), h.div_ceil(8 * sub));
    // quantised blocks of each component, zigzag order
    let comps: Vec<Vec<[i16; 64]>> = (0..n).map(|c| {
        let (f, step) = if c == 0 { (sub, 1) } else { (1, sub) };
        let (bw, bh) = (mx * f, my * f);
        let sample = |x: usize, y: usize| -> f32 {
            let i = (y.min(h - 1) * w + x.min(w - 1)) * img.ch;
            if n == 1 { return img.px[i] as f32; }
            let (r, g, b) = (img.px[i] as f32, img.px[i + 1] as f32, img.px[i + 2] as f32);
            match c {
                0 => 0.299 * r + 0.587 * g + 0.114 * b,
                1 => -0.168736 * r - 0.331264 * g + 0.5 * b + 128.0,
                _ => 0.5 * r - 0.418688 * g - 0.081312 * b + 128.0,
            }
        };
        let mut blocks = vec![[0i16; 64]; bw * bh];
        let table = &qt[(c > 0) as usize];
        par::chunks(&mut blocks, bw, |by, row| {
            for (bx, out) in row.iter_mut().enumerate() {
                let mut s = [0.0f32; 64];
                for (k, v) in s.iter_mut().enumerate() {
                    let (x, y) = ((bx * 8 + k % 8) * step, (by * 8 + k / 8) * step);
                    let mut sum = 0.0;
                    for dy in 0..step { for dx in 0..step { sum += sample(x + dx, y + dy); } }
                    *v = sum / (step * step) as f32 - 128.0;
                }
                let f = dct(&s, true);
                for (k, v) in out.iter_mut().enumerate() {
                    let z = ZIGZAG[k];
                    let limit = if k == 0 { 1024.0 } else { 1023.0 };
                    *v = (f[z] / table[z] as f32).round().clamp(-limit, limit) as i16;
                }
            }
        });
        blocks
    }).collect();

    // every symbol of the scan in order: table (DC luma, AC luma, DC chroma, AC chroma), symbol, extra bits
    let walk = |f: &mut dyn FnMut(Option<(usize, u8, u32, u32)>)| {
        let mut pred = [0i32; 3];
        for m in 0..mx * my {
            if o.restart > 0 && m > 0 && m % o.restart as usize == 0 {
                pred = [0; 3];
                f(None);
            }
            for (c, blocks) in comps.iter().enumerate() {
                let k = if c == 0 { sub } else { 1 };
                for v in 0..k {
                    for u in 0..k {
                        let b = &blocks[(m / mx * k + v) * mx * k + m % mx * k + u];
                        let t = 2 * (c > 0) as usize;
                        f(Some(symbol(t, 0, b[0] as i32 - pred[c])));
                        pred[c] = b[0] as i32;
                        let mut run = 0;
                        for &v in &b[1..] {
                            if v == 0 { run += 1; continue; }
                            while run > 15 { f(Some((t + 1, 0xf0, 0, 0))); run -= 16; }
                            f(Some(symbol(t + 1, run, v as i32)));
                            run = 0;
                        }
                        if run > 0 { f(Some((t + 1, 0, 0, 0))); }
                    }
                }
            }
        }
    };
    let tables = if n == 1 { 2 } else { 4 };
    let mut freq = vec![[0u32; 257]; tables];
    walk(&mut |s| if let Some(s) = s { freq[s.0][s.1 as usize] += 2; });

    let mut out = vec![0xff, 0xd8];
    let seg = |out: &mut Vec<u8>, marker: u8, body: &[u8]| {
        out.extend([0xff, marker]);
        out.extend((body.len() as u16 + 2).to_be_bytes());
        out.extend_from_slice(body);
    };
    seg(&mut out, 0xe0, b"JFIF\0\x01\x01\0\0\x01\0\x01\0\0");
    for (i, t) in qt.iter().take(tables / 2).enumerate() {
        let mut b = vec![i as u8];
        b.extend(ZIGZAG.map(|z| t[z] as u8));
        seg(&mut out, 0xdb, &b);
    }
    let mut sof = vec![8];
    sof.extend((h as u16).to_be_bytes());
    sof.extend((w as u16).to_be_bytes());
    sof.push(n as u8);
    for c in 0..n { sof.extend([c as u8 + 1, if c == 0 { (sub * 17) as u8 } else { 0x11 }, (c > 0) as u8]); }
    seg(&mut out, 0xc0, &sof);
    let codes: Vec<Vec<(u32, u32)>> = freq.iter_mut().enumerate().map(|(i, f)| {
        // a reserved symbol rarer than any real one takes the longest code, so no real code is all ones
        f[256] = 1;
        let len = huff::lengths(f, 16);
        let mut order: Vec<usize> = (0..257).filter(|&s| len[s] > 0).collect();
        order.sort_by_key(|&s| (len[s], s));
        let mut codes = vec![(0u32, 0u32); 256];
        let (mut code, mut at, mut count) = (0u32, 0u32, [0u8; 16]);
        let mut syms = vec![];
        for &s in &order {
            code <<= len[s] as u32 - at;
            at = len[s] as u32;
            if s < 256 {
                codes[s] = (code, at);
                count[at as usize - 1] += 1;
                syms.push(s as u8);
            }
            code += 1;
        }
        // class (0 DC, 1 AC) in the high nibble, table id in the low one
        let mut b = vec![((i as u8 & 1) << 4) | (i as u8 >> 1)];
        b.extend(count);
        b.extend(syms);
        seg(&mut out, 0xc4, &b);
        codes
    }).collect();
    if o.restart > 0 { seg(&mut out, 0xdd, &o.restart.to_be_bytes()); }
    let mut sos = vec![n as u8];
    for c in 0..n { sos.extend([c as u8 + 1, if c == 0 { 0 } else { 0x11 }]); }
    sos.extend([0, 63, 0]);
    seg(&mut out, 0xda, &sos);

    // MSB-first bits, 0xff stuffed with 0x00
    let (mut buf, mut bits, mut rst) = (0u64, 0u32, 0u8);
    let mut push = |out: &mut Vec<u8>, v: u32, n: u32| {
        buf = buf << n | v as u64;
        bits += n;
        while bits >= 8 {
            bits -= 8;
            let b = (buf >> bits) as u8;
            out.push(b);
            if b == 0xff { out.push(0); }
        }
        bits
    };
    walk(&mut |s| match s {
        Some((t, sym, extra, n)) => {
            let (c, l) = codes[t][sym as usize];
            push(&mut out, c, l);
            push(&mut out, extra, n);
        }
        None => {
            let left = push(&mut out, 0, 0);
            if left > 0 { push(&mut out, (1 << (8 - left)) - 1, 8 - left); }
            out.extend([0xff, 0xd0 + (rst & 7)]);
            rst = rst.wrapping_add(1);
        }
    });
    let left = push(&mut out, 0, 0);
    if left > 0 { push(&mut out, (1 << (8 - left)) - 1, 8 - left); }
    out.extend([0xff, 0xd9]);
    out
}
