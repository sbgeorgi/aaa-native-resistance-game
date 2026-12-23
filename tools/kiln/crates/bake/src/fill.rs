//! What happens to a finished map: margin, background, sharpening, statistics. All in place on u8, so a 2048 map needs little more.
use crate::Stat;
use base::{image::{linear_to_srgb, to_u8}, par, Image};
use std::{ops::Range, sync::OnceLock};

const NONE: u8 = 0;
const KNOWN: u8 = 1;
const QUEUED: u8 = 2;

/// `to_u8(linear_to_srgb(v))` without the power: codes start at `from`, and `near` has the code at the start of every 64th of an octave from 2^-12.
pub fn srgb8(v: f32) -> u8 {
    struct Table { from: [f32; 256], near: [u8; 12 * 64] }
    static TABLE: OnceLock<Table> = OnceLock::new();
    const LOW: u32 = (127 - 12) << 23;
    let t = TABLE.get_or_init(|| {
        let code = |bits: u32| to_u8(linear_to_srgb(f32::from_bits(bits)));
        Table {
            from: std::array::from_fn(|k| {
                let (mut lo, mut hi) = (0, 1f32.to_bits());
                while lo < hi { let m = (lo + hi) / 2; if code(m) as usize >= k { hi = m; } else { lo = m + 1; } }
                f32::from_bits(lo)
            }),
            near: std::array::from_fn(|i| code(LOW + ((i as u32) << 17))),
        }
    });
    if !(v < 1.0) { return if v >= 1.0 { 255 } else { 0 }; }
    let mut k = if v.to_bits() as i32 >= LOW as i32 { t.near[((v.to_bits() - LOW) >> 17) as usize] as usize } else { 0 };
    while k < 255 && v >= t.from[k + 1] { k += 1; }
    k as u8
}

fn around(i: usize, w: usize, h: usize) -> impl Iterator<Item = usize> {
    let (x, y) = (i % w, i / w);
    (y.saturating_sub(1)..(y + 2).min(h)).flat_map(move |b| (x.saturating_sub(1)..(x + 2).min(w)).map(move |a| b * w + a))
}
/// Grows the known texels by `steps`, each new one the mean of its known neighbours. `known` holds 1 or 0 and is updated.
pub fn dilate(im: &mut Image, ch: Range<usize>, known: &mut [u8], steps: u32) {
    let (w, h, n) = (im.w, im.h, im.ch);
    if steps == 0 { return; }
    let mut front: Vec<u32> = {
        let k = &*known;
        par::map(h, |y| (y * w..(y + 1) * w).filter(|&i| k[i] == NONE && around(i, w, h).any(|j| k[j] == KNOWN)).map(|i| i as u32).collect::<Vec<_>>()).concat()
    };
    for _ in 0..steps {
        if front.is_empty() { break; }
        let (k, px) = (&*known, &im.px);
        let new = par::fill(front.len(), 2048, |f| {
            let (mut s, mut c) = ([0u32; 4], 0);
            for j in around(front[f] as usize, w, h).filter(|&j| k[j] == KNOWN) {
                c += 1;
                for q in ch.clone() { s[q] += px[j * n + q] as u32; }
            }
            s.map(|s| ((s + c / 2) / c) as u8)
        });
        for (&i, v) in front.iter().zip(&new) {
            known[i as usize] = KNOWN;
            for q in ch.clone() { im.px[i as usize * n + q] = v[q]; }
        }
        let mut next = vec![];
        for &i in &front {
            for j in around(i as usize, w, h) { if known[j] == NONE { known[j] = QUEUED; next.push(j as u32); } }
        }
        front = next;
    }
    for i in front { if known[i as usize] == QUEUED { known[i as usize] = NONE; } }
}

struct Level { w: usize, h: usize, px: Vec<[u8; 4]> }
/// Fills the first three channels of every unknown texel from ever coarser averages of the known ones: smooth, cheap to compress, clean mips.
pub fn push_pull(im: &mut Image, known: &[u8]) {
    let n = im.ch;
    if !known.contains(&NONE) { return; }
    let half = |w: usize, h: usize, get: &(dyn Fn(usize, usize) -> [u8; 4] + Sync)| {
        let (cw, ch) = (w.div_ceil(2), h.div_ceil(2));
        let px = par::fill(cw * ch, 4096, |i| {
            let (x, y) = (i % cw * 2, i / cw * 2);
            let mut s = [0u32; 4];
            for (x, y) in [(x, y), (x + 1, y), (x, y + 1), (x + 1, y + 1)] {
                if x < w && y < h {
                    let t = get(x, y);
                    for q in 0..3 { s[q] += t[q] as u32 * t[3] as u32; }
                    s[3] += t[3] as u32;
                }
            }
            let m = s[3];
            if m == 0 { return [0; 4]; }
            [(s[0] + m / 2) / m, (s[1] + m / 2) / m, (s[2] + m / 2) / m, m.div_ceil(4)].map(|v| v as u8)
        });
        Level { w: cw, h: ch, px }
    };
    let (w, px) = (im.w, &im.px);
    let mut up = vec![half(w, im.h, &|x, y| { let i = y * w + x; [px[i * n], px[i * n + 1], px[i * n + 2], if known[i] == KNOWN { 255 } else { 0 }] })];
    while up.last().is_some_and(|l| l.w > 1 || l.h > 1) {
        let l = up.last().unwrap();
        let next = half(l.w, l.h, &|x, y| l.px[y * l.w + x]);
        up.push(next);
    }
    let blend = |c: &Level, x: usize, y: usize| -> [u8; 4] {
        let side = |x: usize, n: usize| (if x % 2 == 1 { x / 2 + 1 } else { (x / 2).saturating_sub(1) }).min(n - 1);
        let (x0, y0, x1, y1) = (x / 2, y / 2, side(x, c.w), side(y, c.h));
        let [a, b, d, e] = [(x0, y0), (x1, y0), (x0, y1), (x1, y1)].map(|(x, y)| c.px[y * c.w + x]);
        std::array::from_fn(|q| ((a[q] as u32 * 9 + (b[q] as u32 + d[q] as u32) * 3 + e[q] as u32 + 8) / 16) as u8)
    };
    let mut c = up.pop().unwrap();
    while let Some(mut l) = up.pop() {
        let lw = l.w;
        par::chunks(&mut l.px, lw, |y, row| for (x, p) in row.iter_mut().enumerate() { if p[3] == 0 { *p = blend(&c, x, y); } });
        c = l;
    }
    par::chunks(&mut im.px, w * n, |y, row| {
        for x in 0..w { if known[y * w + x] != KNOWN { row[x * n..x * n + 3].copy_from_slice(&blend(&c, x, y)[..3]); } }
    });
}

/// Unsharp mask on the first three channels: adds `k` times the difference to the mean of the four neighbours. Wraps at the borders, so tiles stay tiles.
pub fn sharpen(im: &mut Image, k: f32) {
    const BAND: usize = 32;
    let (w, h, n) = (im.w, im.h, im.ch);
    let stride = w * n;
    // rows next to a band belong to another task that may already have changed them
    let edge: Vec<[Vec<u8>; 2]> = (0..h.div_ceil(BAND)).map(|b| {
        let (y0, y1) = (b * BAND, ((b + 1) * BAND).min(h));
        [(y0 + h - 1) % h, y1 % h].map(|y| im.px[y * stride..(y + 1) * stride].to_vec())
    }).collect();
    par::chunks(&mut im.px, BAND * stride, |b, band| {
        let [mut above, last] = edge[b].clone();
        let mut row = vec![0; stride];
        for y in 0..band.len() / stride {
            row.copy_from_slice(&band[y * stride..(y + 1) * stride]);
            for x in 0..w {
                let (l, r) = ((x + w - 1) % w * n, (x + 1) % w * n);
                for q in 0..3 {
                    let i = x * n + q;
                    let below = band.get((y + 1) * stride + i).copied().unwrap_or(last[i]);
                    let c = row[i] as f32;
                    let m = (above[i] as f32 + below as f32 + row[l + q] as f32 + row[r + q] as f32) / 4.0;
                    band[y * stride + i] = to_u8((c + (c - m) * k) / 255.0);
                }
            }
            std::mem::swap(&mut above, &mut row);
        }
    });
}

/// Statistics over the texels whose mask has `bit`.
pub fn stat(im: &Image, mask: &[u8], bit: u8) -> Stat {
    let n = im.ch;
    // whole numbers, so the order of the sum cannot matter
    let rows = par::map(im.h, |y| {
        let (mut c, mut s, mut q, mut lo, mut hi) = (0u64, [0u64; 4], [0u64; 4], [255u8; 4], [0u8; 4]);
        for x in 0..im.w {
            if mask[y * im.w + x] & bit == 0 { continue; }
            c += 1;
            for (k, &v) in im.px[(y * im.w + x) * n..][..n].iter().enumerate() {
                s[k] += v as u64;
                q[k] += v as u64 * v as u64;
                lo[k] = lo[k].min(v);
                hi[k] = hi[k].max(v);
            }
        }
        (c, s, q, lo, hi)
    });
    let c = rows.iter().map(|r| r.0).sum::<u64>();
    let m = c.max(1) as f64;
    let mean: [f64; 4] = std::array::from_fn(|k| rows.iter().map(|r| r.1[k]).sum::<u64>() as f64 / m);
    Stat {
        texels: c as usize,
        mean: mean.map(|v| (v / 255.0) as f32),
        dev: std::array::from_fn(|k| ((rows.iter().map(|r| r.2[k]).sum::<u64>() as f64 / m - mean[k] * mean[k]).max(0.0).sqrt() / 255.0) as f32),
        min: std::array::from_fn(|k| rows.iter().map(|r| r.3[k]).min().unwrap_or(0)),
        max: std::array::from_fn(|k| rows.iter().map(|r| r.4[k]).max().unwrap_or(0)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn spot(w: usize, h: usize, at: &[(usize, usize, u8)]) -> (Image, Vec<u8>) {
        let (mut im, mut k) = (Image::new(w, h, 3), vec![0; w * h]);
        for &(x, y, v) in at { im.px[(y * w + x) * 3..][..3].fill(v); k[y * w + x] = 1; }
        (im, k)
    }
    #[test]
    fn the_srgb_table_is_the_formula() {
        for i in 0..400_000 { let v = i as f32 / 390_000.0 - 0.01; assert_eq!(srgb8(v), to_u8(linear_to_srgb(v)), "{v}"); }
        for v in [f32::NEG_INFINITY, -0.0, 1e-30, f32::INFINITY] { assert_eq!(srgb8(v), to_u8(linear_to_srgb(v)), "{v}"); }
    }
    #[test]
    fn dilate_goes_exactly_as_far_as_asked() {
        let (mut im, mut k) = spot(20, 11, &[(5, 5, 200)]);
        dilate(&mut im, 0..3, &mut k, 3);
        for y in 0..11usize { for x in 0..20usize {
            let near = x.abs_diff(5).max(y.abs_diff(5)) <= 3;
            assert_eq!((im.at(x, y)[1], k[y * 20 + x]), (if near { 200 } else { 0 }, near as u8), "{x},{y}");
        } }
    }
    #[test]
    fn push_pull_fills_everything_and_keeps_what_was_there() {
        for (w, h) in [(64, 64), (37, 5), (1, 9), (1, 1)] {
            let (mut im, k) = spot(w, h, &[(0, 0, 90), (w - 1, h - 1, 210)]);
            push_pull(&mut im, &k);
            assert!(im.px.iter().all(|v| (90..=210).contains(v)), "{w}x{h}");
            assert_eq!(im.at(w - 1, h - 1)[0], 210);
            assert!(w * h == 1 || im.at(0, 0)[0] == 90);
        }
        let (mut im, k) = spot(8, 8, &[]);
        push_pull(&mut im, &k);
        assert!(im.px.iter().all(|&v| v == 0));
    }
    #[test]
    fn sharpen_matches_the_plain_formula() {
        let (w, h) = (9, 70);
        let mut im = Image::new(w, h, 4);
        for (i, p) in im.px.iter_mut().enumerate() { *p = (i * i * 7 % 251) as u8; }
        let old = im.clone();
        sharpen(&mut im, 0.55);
        for y in 0..h { for x in 0..w { for q in 0..4 {
            let g = |x: usize, y: usize| old.at(x % w, y % h)[q] as f32;
            let want = if q == 3 { g(x, y) } else { let m = (g(x + w - 1, y) + g(x + 1, y) + g(x, y + h - 1) + g(x, y + 1)) / 4.0; (g(x, y) + (g(x, y) - m) * 0.55).clamp(0.0, 255.0) };
            assert!((im.at(x, y)[q] as f32 - want).abs() <= 0.51, "{x},{y},{q}");
        } } }
    }
}
