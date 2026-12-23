//! Conversions, resizing and quality metrics.
use crate::{check, Image16, MAX_PIXELS};
use base::image::{srgb_to_linear, to_u8 as byte};
use base::{bail, par, Image, ImageF, Res};

/// alpha is the last channel of 2 and 4 channel images, and is never gamma coded
fn is_alpha(ch: usize, c: usize) -> bool { ch % 2 == 0 && c == ch - 1 }

/// Bytes to 0..1 floats; with `srgb` the colour channels are decoded to linear (alpha stays linear).
pub fn to_f32(img: &Image, srgb: bool) -> ImageF {
    check(img.w, img.h, img.ch, img.px.len());
    let plain: [f32; 256] = std::array::from_fn(|i| i as f32 / 255.0);
    let gamma: [f32; 256] = plain.map(srgb_to_linear);
    let ch = img.ch;
    let luts: Vec<&[f32; 256]> = (0..ch).map(|c| if srgb && !is_alpha(ch, c) { &gamma } else { &plain }).collect();
    let px = par::fill(img.px.len(), 1 << 16, |i| luts[i % ch][img.px[i] as usize]);
    ImageF { w: img.w, h: img.h, ch, px }
}

/// Floats to bytes, clamped and rounded; with `srgb` the linear colour channels are sRGB encoded (alpha is not).
pub fn to_u8(img: &ImageF, srgb: bool) -> Image {
    check(img.w, img.h, img.ch, img.px.len());
    let ch = img.ch;
    // where the rounded sRGB byte steps up, in linear light: a search is far cheaper than a powf per sample
    let steps: [f32; 255] = std::array::from_fn(|i| srgb_to_linear((i as f32 + 0.5) / 255.0));
    let px = par::fill(img.px.len(), 1 << 14, |i| {
        let v = img.px[i];
        if srgb && !is_alpha(ch, i % ch) { steps.partition_point(|&s| s <= v) as u8 } else { byte(v) }
    });
    Image { w: img.w, h: img.h, ch, px }
}

/// Floats to 16 bits, linear, for height maps and other data.
pub fn to_u16(img: &ImageF) -> Image16 {
    check(img.w, img.h, img.ch, img.px.len());
    Image16 { w: img.w, h: img.h, ch: img.ch, px: img.px.iter().map(|v| (v.clamp(0.0, 1.0) * 65535.0 + 0.5) as u16).collect() }
}

/// 16 bits to 0..1 floats, linear.
pub fn from_u16(img: &Image16) -> ImageF {
    check(img.w, img.h, img.ch, img.px.len());
    ImageF { w: img.w, h: img.h, ch: img.ch, px: img.px.iter().map(|&v| v as f32 / 65535.0).collect() }
}

/// Changes the channel count: grey spreads to RGB, RGB collapses to luma, alpha is dropped or added as opaque.
pub fn convert(img: &Image, ch: usize) -> Image {
    check(img.w, img.h, img.ch, img.px.len());
    assert!((1..=4).contains(&ch), "cannot convert to {ch} channels; use 1 to 4");
    let mut out = Image::new(img.w, img.h, ch);
    for (s, d) in img.px.chunks_exact(img.ch).zip(out.px.chunks_exact_mut(ch)) {
        let rgb = if img.ch < 3 { [s[0]; 3] } else { [s[0], s[1], s[2]] };
        let a = if img.ch % 2 == 0 { s[img.ch - 1] } else { 255 };
        if ch < 3 { d[0] = ((19595 * rgb[0] as u32 + 38470 * rgb[1] as u32 + 7471 * rgb[2] as u32 + 32768) >> 16) as u8; } else { d[..3].copy_from_slice(&rgb); }
        if ch % 2 == 0 { d[ch - 1] = a; }
    }
    out
}

/// Turns an image upright from an EXIF orientation (1..=8; anything else is returned unchanged).
pub fn orient(img: &Image, orientation: u8) -> Image {
    check(img.w, img.h, img.ch, img.px.len());
    if !(2..=8).contains(&orientation) { return img.clone(); }
    let (w, h) = (img.w, img.h);
    let (ow, oh) = if orientation >= 5 { (h, w) } else { (w, h) };
    let mut out = Image::new(ow, oh, img.ch);
    for y in 0..oh {
        for x in 0..ow {
            let (sx, sy) = match orientation {
                2 => (w - 1 - x, y),
                3 => (w - 1 - x, h - 1 - y),
                4 => (x, h - 1 - y),
                5 => (y, x),
                6 => (y, h - 1 - x),
                7 => (w - 1 - y, h - 1 - x),
                _ => (w - 1 - y, x),
            };
            let i = (y * ow + x) * img.ch;
            out.px[i..i + img.ch].copy_from_slice(img.at(sx, sy));
        }
    }
    out
}

/// Resampling kernel. `CatmullRom` and `Lanczos3` are sharp, `Mitchell` balanced, `Box` averages, `Nearest` keeps pixel art and ids.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Filter { Nearest, Box, Triangle, CatmullRom, Mitchell, Lanczos3 }

/// What `resize_with` does beyond the kernel.
#[derive(Clone, Copy, Debug, Default)]
pub struct Sampling {
    /// read across the edges as if the image repeats, so tiling textures stay seamless
    pub wrap: bool,
    /// weight colour by alpha (channel 2 or 4), so invisible texels do not bleed into sprites and cut-outs
    pub alpha_weighted: bool,
}

impl Filter {
    fn radius(self) -> f64 {
        match self { Filter::Nearest | Filter::Box => 0.5, Filter::Triangle => 1.0, Filter::CatmullRom | Filter::Mitchell => 2.0, Filter::Lanczos3 => 3.0 }
    }
    fn weight(self, x: f64) -> f64 {
        let a = x.abs();
        // Mitchell & Netravali 1988
        let cubic = |b: f64, c: f64| {
            if a < 1.0 { ((12.0 - 9.0 * b - 6.0 * c) * a * a * a + (-18.0 + 12.0 * b + 6.0 * c) * a * a + 6.0 - 2.0 * b) / 6.0 }
            else if a < 2.0 { ((-b - 6.0 * c) * a * a * a + (6.0 * b + 30.0 * c) * a * a + (-12.0 * b - 48.0 * c) * a + 8.0 * b + 24.0 * c) / 6.0 }
            else { 0.0 }
        };
        let sinc = |x: f64| if x == 0.0 { 1.0 } else { (std::f64::consts::PI * x).sin() / (std::f64::consts::PI * x) };
        match self {
            Filter::Nearest | Filter::Box => if (-0.5..0.5).contains(&x) { 1.0 } else { 0.0 },
            Filter::Triangle => (1.0 - a).max(0.0),
            Filter::CatmullRom => cubic(0.0, 0.5),
            Filter::Mitchell => cubic(1.0 / 3.0, 1.0 / 3.0),
            Filter::Lanczos3 => if a < 3.0 { sinc(x) * sinc(x / 3.0) } else { 0.0 },
        }
    }
}

/// for each output index, its (source index, weight) list along one axis
fn taps(n: usize, out: usize, f: Filter, wrap: bool) -> Vec<Vec<(usize, f32)>> {
    let scale = n as f64 / out as f64;
    let stretch = scale.max(1.0);
    let index = |j: i64| if wrap { j.rem_euclid(n as i64) as usize } else { j.clamp(0, n as i64 - 1) as usize };
    (0..out).map(|o| {
        let c = (o as f64 + 0.5) * scale - 0.5;
        if f == Filter::Nearest { return vec![(index((c + 0.5).floor() as i64), 1.0)]; }
        let r = f.radius() * stretch;
        let mut t: Vec<(usize, f64)> = ((c - r).floor() as i64..=(c + r).ceil() as i64).map(|j| (index(j), f.weight((j as f64 - c) / stretch))).filter(|t| t.1 != 0.0).collect();
        let sum: f64 = t.iter().map(|t| t.1).sum();
        t.iter_mut().for_each(|t| t.1 /= sum);
        t.into_iter().map(|t| (t.0, t.1 as f32)).collect()
    }).collect()
}

/// Resizes each channel on its own, edges clamped. Filter linear values (`to_f32(img, true)`) for colour.
pub fn resize(img: &ImageF, w: usize, h: usize, f: Filter) -> ImageF { resize_with(img, w, h, f, Sampling::default()) }

/// `resize` with wrapping and alpha weighting. Sharp kernels overshoot; `to_u8` clamps.
pub fn resize_with(img: &ImageF, w: usize, h: usize, f: Filter, s: Sampling) -> ImageF {
    check(img.w, img.h, img.ch, img.px.len());
    // the pass between the two axes is w by the source height
    assert!(w.saturating_mul(h.max(img.h)) <= MAX_PIXELS, "resize of {}x{} to {w}x{h} passes the {MAX_PIXELS} pixel limit", img.w, img.h);
    let ch = img.ch;
    let mut out = ImageF::new(w, h, ch);
    if w == 0 || h == 0 { return out; }
    assert!(img.w > 0 && img.h > 0, "cannot resize an empty image to {w}x{h}");
    let weighted = s.alpha_weighted && ch % 2 == 0;
    let (tx, ty) = (taps(img.w, w, f, s.wrap), taps(img.h, h, f, s.wrap));
    let mut mid = vec![0.0f32; w * img.h * ch];
    par::chunks(&mut mid, w * ch * 8, |band, rows| {
        for (dy, row) in rows.chunks_mut(w * ch).enumerate() {
            let src = &img.px[(band * 8 + dy) * img.w * ch..][..img.w * ch];
            for (x, t) in tx.iter().enumerate() {
                for &(j, k) in t {
                    let p = &src[j * ch..][..ch];
                    for c in 0..ch { row[x * ch + c] += k * if weighted && c < ch - 1 { p[c] * p[ch - 1] } else { p[c] }; }
                }
            }
        }
    });
    let stride = w * ch;
    par::chunks(&mut out.px, stride * 8, |band, rows| {
        for (dy, row) in rows.chunks_mut(stride).enumerate() {
            for &(j, k) in &ty[band * 8 + dy] {
                for (o, &v) in row.iter_mut().zip(&mid[j * stride..][..stride]) { *o += k * v; }
            }
            if weighted {
                for p in row.chunks_mut(ch) {
                    let a = p[ch - 1];
                    for v in &mut p[..ch - 1] { *v = if a > 1e-6 { *v / a } else { 0.0 }; }
                }
            }
        }
    });
    out
}

fn same(a: &Image, b: &Image) -> Res<()> {
    if (a.w, a.h, a.ch) != (b.w, b.h, b.ch) || a.px.is_empty() {
        bail!("cannot compare {}x{}x{} with {}x{}x{}: resize or convert them to match first", a.w, a.h, a.ch, b.w, b.h, b.ch);
    }
    check(a.w, a.h, a.ch, a.px.len());
    check(b.w, b.h, b.ch, b.px.len());
    Ok(())
}

/// Peak signal to noise ratio in dB over all channels; infinity for identical images.
pub fn psnr(a: &Image, b: &Image) -> Res<f64> {
    same(a, b)?;
    let sum: u64 = a.px.iter().zip(&b.px).map(|(&x, &y)| (x as i64 - y as i64).pow(2) as u64).sum();
    Ok(10.0 * (65025.0 * a.px.len() as f64 / sum as f64).log10())
}

/// Mean structural similarity (Wang et al. 2004: 11x11 Gaussian, sigma 1.5), averaged over channels; 1 for identical images.
pub fn ssim(a: &Image, b: &Image) -> Res<f64> {
    same(a, b)?;
    let (w, h, ch) = (a.w, a.h, a.ch);
    // small images get the largest odd window that fits
    let n = (w.min(h).min(11) - 1) | 1;
    let g: Vec<f32> = {
        let g: Vec<f64> = (0..n).map(|i| (-((i as f64 - (n / 2) as f64).powi(2)) / 4.5).exp()).collect();
        let sum: f64 = g.iter().sum();
        g.iter().map(|v| (v / sum) as f32).collect()
    };
    let (ow, oh) = (w - n + 1, h - n + 1);
    const BAND: usize = 32;
    let sums = par::map(oh.div_ceil(BAND) * ch, |job| {
        let (band, c) = (job / ch, job % ch);
        let y0 = band * BAND;
        let rows = BAND.min(oh - y0);
        // horizontal pass of x, y, xx, yy, xy over the rows this band needs
        let mut hor = vec![[0.0f32; 5]; (rows + n - 1) * ow];
        for (dy, out) in hor.chunks_mut(ow).enumerate() {
            let at = (y0 + dy) * w * ch + c;
            for (x, o) in out.iter_mut().enumerate() {
                for k in 0..n {
                    let (p, q) = (a.px[at + (x + k) * ch] as f32, b.px[at + (x + k) * ch] as f32);
                    for (o, v) in o.iter_mut().zip([p, q, p * p, q * q, p * q]) { *o += g[k] * v; }
                }
            }
        }
        let (c1, c2) = ((0.01f32 * 255.0).powi(2), (0.03f32 * 255.0).powi(2));
        let mut total = 0.0f64;
        for y in 0..rows {
            for x in 0..ow {
                let mut m = [0.0f32; 5];
                for k in 0..n { for (m, &v) in m.iter_mut().zip(&hor[(y + k) * ow + x]) { *m += g[k] * v; } }
                let [p, q, pp, qq, pq] = m;
                let (vp, vq, cov) = (pp - p * p, qq - q * q, pq - p * q);
                total += ((2.0 * p * q + c1) * (2.0 * cov + c2) / ((p * p + q * q + c1) * (vp + vq + c2))) as f64;
            }
        }
        total
    });
    Ok(sums.iter().sum::<f64>() / (ow * oh * ch) as f64)
}

#[cfg(test)]
mod tests {
    use super::*;
    const ALL: [Filter; 6] = [Filter::Nearest, Filter::Box, Filter::Triangle, Filter::CatmullRom, Filter::Mitchell, Filter::Lanczos3];
    fn flat(w: usize, h: usize, p: &[f32]) -> ImageF { ImageF { w, h, ch: p.len(), px: p.repeat(w * h) } }
    #[test]
    fn resize_keeps_constants_and_identity() {
        for f in ALL {
            for (w, h) in [(3, 5), (16, 16), (40, 1)] {
                let r = resize(&flat(16, 16, &[0.25, 0.5, 0.75]), w, h, f);
                assert_eq!((r.w, r.h), (w, h));
                assert!(r.px.chunks(3).all(|p| (p[0] - 0.25).abs() < 1e-5 && (p[2] - 0.75).abs() < 1e-5), "{f:?}");
            }
        }
        let a = ImageF { w: 8, h: 8, ch: 1, px: (0..64).map(|i| (i * 7 % 64) as f32 / 64.0).collect() };
        for f in ALL.into_iter().filter(|&f| f != Filter::Mitchell) {
            let r = resize(&a, 8, 8, f);
            assert!(r.px.iter().zip(&a.px).all(|(x, y)| (x - y).abs() < 1e-5), "{f:?}");
        }
        let h = resize(&a, 4, 4, Filter::Box);
        assert!((h.px[0] - (a.px[0] + a.px[1] + a.px[8] + a.px[9]) / 4.0).abs() < 1e-6);
    }
    #[test]
    fn wrap_and_alpha_weighting() {
        let a = ImageF { w: 4, h: 1, ch: 1, px: vec![1.0, 0.0, 0.0, 0.0] };
        let at_end = |wrap| resize_with(&a, 16, 1, Filter::Triangle, Sampling { wrap, ..Default::default() }).px[15];
        assert!(at_end(true) > 0.3 && at_end(false) == 0.0);
        // an opaque red texel beside an invisible green one stays red
        let a = ImageF { w: 2, h: 1, ch: 4, px: vec![1.0, 0.0, 0.0, 1.0, 0.0, 1.0, 0.0, 0.0] };
        let r = resize_with(&a, 1, 1, Filter::Box, Sampling { alpha_weighted: true, ..Default::default() });
        assert_eq!(r.px, [1.0, 0.0, 0.0, 0.5]);
    }
    #[test]
    fn conversions() {
        let a = Image { w: 256, h: 1, ch: 2, px: (0..256).flat_map(|i| [i as u8, i as u8]).collect() };
        for srgb in [false, true] { assert_eq!(to_u8(&to_f32(&a, srgb), srgb), a); }
        let f = to_f32(&a, true);
        assert!(f.px[256] < 0.25 && (f.px[257] - 128.0 / 255.0).abs() < 1e-6);
        let rgba = convert(&a, 4);
        assert_eq!(rgba.at(9, 0), [9, 9, 9, 9]);
        assert_eq!(convert(&rgba, 2), a);
        assert_eq!(to_u16(&from_u16(&Image16 { w: 2, h: 1, ch: 1, px: vec![1, 65534] })).px, [1, 65534]);
    }
    #[test]
    fn srgb_bytes_match_the_formula() {
        let px: Vec<f32> = (-100..=4100).map(|i| i as f32 / 4000.0 + 1e-5).chain([f32::NAN, f32::INFINITY, -1.0, 0.0]).collect();
        let got = to_u8(&ImageF { w: px.len(), h: 1, ch: 1, px: px.clone() }, true);
        for (v, g) in px.iter().zip(got.px) { assert_eq!(g, byte(base::image::linear_to_srgb(v.clamp(0.0, 1.0))), "{v}"); }
    }
    #[test]
    fn orientations() {
        // stored 2x3, values name the stored position
        let a = Image { w: 2, h: 3, ch: 1, px: vec![0, 1, 2, 3, 4, 5] };
        let want: [&[u8]; 8] = [&[0, 1, 2, 3, 4, 5], &[1, 0, 3, 2, 5, 4], &[5, 4, 3, 2, 1, 0], &[4, 5, 2, 3, 0, 1], &[0, 2, 4, 1, 3, 5], &[4, 2, 0, 5, 3, 1], &[5, 3, 1, 4, 2, 0], &[1, 3, 5, 0, 2, 4]];
        for (i, w) in want.iter().enumerate() { assert_eq!(orient(&a, i as u8 + 1).px, *w, "orientation {}", i + 1); }
    }
    #[test]
    fn metrics() {
        let a = Image { w: 40, h: 50, ch: 3, px: (0..6000).map(|i| (i % 97) as u8 * 2).collect() };
        let b = Image { px: a.px.iter().map(|&v| v + 5).collect(), ..a.clone() };
        assert_eq!(psnr(&a, &a).unwrap(), f64::INFINITY);
        assert!((psnr(&a, &b).unwrap() - 20.0 * 51f64.log10()).abs() < 1e-9);
        assert!((ssim(&a, &a).unwrap() - 1.0).abs() < 1e-6);
        let s = ssim(&a, &b).unwrap();
        assert!(s < 1.0 && s > 0.9, "{s}");
        assert!(ssim(&a, &Image::new(40, 49, 3)).is_err());
        let tiny = Image::new(2, 2, 1);
        assert!((ssim(&tiny, &tiny).unwrap() - 1.0).abs() < 1e-6);
    }
}
