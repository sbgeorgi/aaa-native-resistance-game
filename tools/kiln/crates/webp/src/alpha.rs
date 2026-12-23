//! The ALPH chunk: alpha as raw bytes or as the green channel of a headerless VP8L stream, with optional prediction.
use crate::{vp8l_dec, vp8l_enc};
use base::{bail, par, Image, Res};

/// what filter f (1 left, 2 above, 3 gradient) predicts at (x, y)
#[inline(always)] fn pred(a: &[u8], w: usize, x: usize, y: usize, f: u8) -> u8 {
    let i = y * w + x;
    match (x, y, f) {
        (_, _, 0) | (0, 0, _) => 0,
        (_, 0, _) => a[i - 1],
        (0, _, _) => a[i - w],
        (_, _, 1) => a[i - 1],
        (_, _, 2) => a[i - w],
        _ => (a[i - 1] as i32 + a[i - w] as i32 - a[i - w - 1] as i32).clamp(0, 255) as u8,
    }
}

pub fn decode(d: &[u8], im: &mut Image) -> Res<()> {
    let (w, h) = (im.w, im.h);
    let Some((&head, d)) = d.split_first() else { bail!("the ALPH chunk is empty; the file is damaged") };
    let mut a: Vec<u8> = match head & 3 {
        0 if d.len() >= w * h => d[..w * h].to_vec(),
        0 => bail!("the ALPH chunk holds {} of {} bytes; the file is cut off", d.len(), w * h),
        1 => vp8l_dec::decode(d, w, h)?.iter().map(|p| (p >> 8) as u8).collect(),
        k => bail!("ALPH compression {k} is not known"),
    };
    let f = head >> 2 & 3;
    if f > 0 { for y in 0..h { for x in 0..w { a[y * w + x] = a[y * w + x].wrapping_add(pred(&a, w, x, y, f)); } } }
    for (p, a) in im.px.chunks_exact_mut(im.ch).zip(a) { p[im.ch - 1] = a; }
    Ok(())
}

pub fn encode(mut a: Vec<u8>, w: usize, h: usize, quality: u8, effort: u8) -> Vec<u8> {
    let q = quality.min(100) as usize;
    let reduced = q < 100;
    if reduced { reduce(&mut a, if q <= 70 { 2 + q / 5 } else { 16 + (q - 70) * 8 }); }
    let filtered = |f: u8| (0..w * h).map(|i| a[i].wrapping_sub(pred(&a, w, i % w, i / w, f))).collect::<Vec<u8>>();
    // the entropy of the residuals picks one filter; the plain plane competes at full encode because masks repeat
    let bits = par::map(4, |f| {
        let mut c = [0u32; 256];
        for v in filtered(f as u8) { c[v as usize] += 1; }
        c.iter().filter(|&&n| n > 0).map(|&n| n as f32 * ((w * h) as f32 / n as f32).log2()).sum::<f32>()
    });
    let f = (0..4).min_by(|&i, &j| bits[i].total_cmp(&bits[j])).unwrap() as u8;
    let tries = if f == 0 || effort < 2 { vec![f] } else { vec![0, f] };
    // the lossless coder's wider search costs 5x the time for about 3 % of an alpha plane: only the slow efforts pay it
    let inner = if effort > 4 { effort } else { effort.min(1) };
    let best = par::map(tries.len(), |k| {
        let px = filtered(tries[k]).iter().map(|&v| 0xff000000 | (v as u32) << 8).collect();
        (vp8l_enc::encode(px, w, h, inner), tries[k])
    }).into_iter().min_by_key(|r| r.0.len()).unwrap();
    let pre = (reduced as u8) << 4;
    let (head, body) = if best.0.len() < w * h { (pre | best.1 << 2 | 1, best.0) } else { (pre, a) };
    let mut out = vec![head];
    out.extend(body);
    out
}

/// keeps `n` alpha values, placed by k-means over the histogram; the smallest and largest value always survive
fn reduce(a: &mut [u8], n: usize) {
    let mut hist = [0u64; 256];
    for &v in a.iter() { hist[v as usize] += 1; }
    let used: Vec<usize> = (0..256).filter(|&v| hist[v] > 0).collect();
    if used.len() <= n { return; }
    let (lo, hi) = (used[0] as f64, used[used.len() - 1] as f64);
    let mut c: Vec<f64> = (0..n).map(|i| lo + (hi - lo) * i as f64 / (n - 1) as f64).collect();
    let near = |c: &[f64], v: usize| (0..n).min_by(|&i, &j| (c[i] - v as f64).abs().total_cmp(&(c[j] - v as f64).abs())).unwrap();
    for _ in 0..8 {
        let mut s = vec![(0.0, 0.0); n];
        for &v in &used { let k = near(&c, v); s[k].0 += hist[v] as f64 * v as f64; s[k].1 += hist[v] as f64; }
        for k in 1..n - 1 { if s[k].1 > 0.0 { c[k] = s[k].0 / s[k].1; } }
    }
    let lut: Vec<u8> = (0..256).map(|v| c[near(&c, v)].round() as u8).collect();
    for v in a { *v = lut[*v as usize]; }
}
