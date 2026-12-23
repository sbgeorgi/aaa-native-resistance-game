//! Textures as a GPU samples them: mip chains, wrap modes, sRGB decoded before filtering, up to four anisotropic probes.
use base::{bail, image::{linear_to_srgb, srgb_to_linear}, par, Image, Res, V2};
use gltf::Tex;
use std::sync::OnceLock;

/// PNG, JPEG or WebP by its first bytes.
pub(crate) fn decode(d: &[u8]) -> Res<Image> {
    if d.starts_with(b"\x89PNG") { img::png_decode(d) }
    else if d.starts_with(&[0xff, 0xd8]) { img::jpeg_decode(d) }
    else if d.starts_with(b"RIFF") { webp::decode(d) }
    else { bail!("not a PNG, JPEG or WebP picture; convert it to one of these") }
}

struct Tables { linear: [f32; 256], srgb: Vec<u8> }
static TABLES: OnceLock<Tables> = OnceLock::new();
fn tables() -> &'static Tables {
    TABLES.get_or_init(|| Tables {
        linear: std::array::from_fn(|i| srgb_to_linear(i as f32 / 255.0)),
        // indexed by the square root, which spaces the entries evenly enough for the dark end
        srgb: (0..4097).map(|i| base::image::to_u8(linear_to_srgb((i as f32 / 4096.0).powi(2)))).collect(),
    })
}
/// Linear 0..1 to an sRGB byte.
#[inline]
pub(crate) fn srgb8(c: f32) -> u8 { tables().srgb[(c.clamp(0.0, 1.0).sqrt() * 4096.0 + 0.5) as usize] }

/// A decoded image with all its smaller versions.
pub(crate) struct Map { pub levels: Vec<Image>, srgb: bool }
impl Map {
    pub fn new(im: Image, srgb: bool) -> Map {
        // grey PNGs are rare: widen them rather than carry two more layouts
        let im = if im.ch < 3 { img::convert(&im, im.ch + 2) } else { im };
        let mut levels = vec![im];
        while let Some(l) = levels.last().filter(|l| l.w > 1 || l.h > 1) { let n = shrink(l, srgb); levels.push(n); }
        Map { levels, srgb }
    }
    pub fn bytes(&self) -> usize { self.levels.iter().map(|l| l.px.len()).sum() }
    /// pixels of the largest level
    pub fn texels(&self) -> usize { self.levels[0].w * self.levels[0].h }

    /// RGBA at `uv` (v up), colour linear. `dx`, `dy` = change of uv to the next pixel.
    pub fn sample(&self, slot: &Tex, uv: V2, dx: V2, dy: V2) -> [f32; 4] {
        let (w, h) = (self.levels[0].w as f32, self.levels[0].h as f32);
        let (a, b) = ((dx.x * w).hypot(dx.y * h), (dy.x * w).hypot(dy.y * h));
        let (major, minor, axis) = if a >= b { (a, b, dx) } else { (b, a, dy) };
        let s = slot.sampler;
        if major <= 1.0 || self.levels.len() == 1 || matches!(s.min, 9728 | 9729) {
            let near = if major <= 1.0 { s.mag } else { s.min } == 9728;
            return self.read(0, uv, s.wrap, near);
        }
        let near = matches!(s.min, 9984 | 9986);
        let minor = minor.max(major * 0.25);
        let n = (major / minor).ceil().clamp(1.0, 4.0);
        let lod = minor.max(1.0).log2().min((self.levels.len() - 1) as f32);
        let lod = if matches!(s.min, 9984 | 9985) { lod.round() } else { lod };
        let (l, f) = (lod as usize, lod.fract());
        let mut sum = [0.0; 4];
        for i in 0..n as usize {
            let p = uv + axis * ((i as f32 + 0.5) / n - 0.5);
            let mut c = self.read(l, p, s.wrap, near);
            if f > 0.0 { let d = self.read(l + 1, p, s.wrap, near); for k in 0..4 { c[k] += (d[k] - c[k]) * f; } }
            for k in 0..4 { sum[k] += c[k] / n; }
        }
        sum
    }

    /// one bilinear (or nearest) read
    fn read(&self, level: usize, uv: V2, wrap: [u32; 2], near: bool) -> [f32; 4] {
        let l = &self.levels[level];
        // a texel index pair and the weight of the second, per axis
        let axis = |c: f32, n: usize, wrap: u32| -> (usize, usize, f32) {
            let c = if c.is_finite() { c } else { 0.0 };
            let c = match wrap { 33071 => c.clamp(0.0, 1.0), 33648 => { let m = c - (c * 0.5).floor() * 2.0; if m > 1.0 { 2.0 - m } else { m } } _ => c - c.floor() };
            if near { let i = ((c * n as f32) as usize).min(n - 1); return (i, i, 0.0); }
            let x = c * n as f32 - 0.5;
            let f = x.floor();
            let i = f as i64;
            let last = n as i64 - 1;
            let (a, b) = if wrap == 33071 || wrap == 33648 { (i.clamp(0, last), (i + 1).clamp(0, last)) } else { (if i < 0 { last } else { i.min(last) }, if i >= last { 0 } else { i + 1 }) };
            (a as usize, b as usize, x - f)
        };
        let ((x0, x1, fx), (y0, y1, fy)) = (axis(uv.x, l.w, wrap[0]), axis(1.0 - uv.y, l.h, wrap[1]));
        let t = &tables().linear;
        let get = |x: usize, y: usize| -> [f32; 4] {
            let p = &l.px[(y * l.w + x) * l.ch..][..l.ch];
            let a = if l.ch == 4 { p[3] as f32 / 255.0 } else { 1.0 };
            if self.srgb { [t[p[0] as usize], t[p[1] as usize], t[p[2] as usize], a] } else { [p[0] as f32 / 255.0, p[1] as f32 / 255.0, p[2] as f32 / 255.0, a] }
        };
        if near { return get(x0, y0); }
        let (a, b, c, d) = (get(x0, y0), get(x1, y0), get(x0, y1), get(x1, y1));
        let (wa, wb, wc, wd) = ((1.0 - fx) * (1.0 - fy), fx * (1.0 - fy), (1.0 - fx) * fy, fx * fy);
        std::array::from_fn(|k| a[k] * wa + b[k] * wb + c[k] * wc + d[k] * wd)
    }
}

/// Half size, averaged in linear light.
fn shrink(l: &Image, srgb: bool) -> Image {
    let (w, h, ch, t) = ((l.w / 2).max(1), (l.h / 2).max(1), l.ch, tables());
    let mut o = Image::new(w, h, ch);
    par::chunks(&mut o.px, w * ch * 32, |c, rows| for (r, row) in rows.chunks_mut(w * ch).enumerate() {
        let y = c * 32 + r;
        let (a, b) = (&l.px[(y * 2).min(l.h - 1) * l.w * ch..][..l.w * ch], &l.px[(y * 2 + 1).min(l.h - 1) * l.w * ch..][..l.w * ch]);
        for (x, p) in row.chunks_mut(ch).enumerate() {
            let (i, j) = ((x * 2).min(l.w - 1) * ch, (x * 2 + 1).min(l.w - 1) * ch);
            for (k, p) in p.iter_mut().enumerate() {
                let v = [a[i + k], a[j + k], b[i + k], b[j + k]];
                *p = if srgb && k < 3 { srgb8(v.iter().map(|&v| t.linear[v as usize]).sum::<f32>() * 0.25) } else { ((v.iter().map(|&v| v as u32).sum::<u32>() + 2) / 4) as u8 };
            }
        }
    });
    o
}

#[cfg(test)]
mod tests {
    use super::*;
    use base::v2;
    #[test]
    fn srgb_bytes_survive() { for i in 0..256 { assert_eq!(srgb8(srgb_to_linear(i as f32 / 255.0)) as usize, i); } }
    #[test]
    fn a_minified_checker_is_its_linear_mean() {
        let mut im = Image::new(64, 48, 3);
        for (i, p) in im.px.chunks_mut(3).enumerate() { p.fill(if (i % 64 + i / 64) % 2 == 0 { 255 } else { 0 }); }
        let m = Map::new(im, true);
        let far = m.sample(&Tex::new(0), v2(0.3, 0.7), v2(0.3, 0.0), v2(0.0, 0.3));
        assert!((far[0] - 0.5).abs() < 0.01 && far[3] == 1.0, "{far:?}");
        // exactly on a texel centre there is no blur
        assert!(m.sample(&Tex::new(0), v2(0.5 / 64.0, 1.0 - 0.5 / 48.0), v2(0.0, 0.0), v2(0.0, 0.0))[0] > 0.9999);
        // stretched footprint: detail across the long axis stays
        let mut bars = Image::new(64, 64, 3);
        for (i, p) in bars.px.chunks_mut(3).enumerate() { p.fill(if i / 64 % 16 < 8 { 255 } else { 0 }); }
        let m = Map::new(bars, false);
        let c = m.sample(&Tex::new(0), v2(0.5, 1.0 - 4.0 / 64.0), v2(4.0 / 64.0, 0.0), v2(0.0, 1.0 / 64.0));
        assert!(c[0] > 0.98, "{c:?}");
    }
    #[test]
    fn wrap_modes() {
        let im = Image { w: 2, h: 1, ch: 3, px: vec![0, 0, 0, 255, 255, 255] };
        let m = Map::new(im, false);
        let at = |u: f32, wrap: u32| { let mut t = Tex::new(0); t.sampler.wrap = [wrap; 2]; m.sample(&t, v2(u, 0.5), v2(0.0, 0.0), v2(0.0, 0.0))[0] };
        assert_eq!([at(1.25, 10497), at(-0.25, 10497), at(1.0, 10497)], [0.0, 1.0, 0.5]);
        assert_eq!([at(1.25, 33071), at(-0.25, 33071)], [1.0, 0.0]);
        assert_eq!([at(1.25, 33648), at(1.75, 33648), at(-0.25, 33648)], [1.0, 0.0, 0.0]);
        for u in [f32::NAN, f32::INFINITY, 1e30, -1e30] { assert!(at(u, 10497).is_finite() && at(u, 33071).is_finite() && at(u, 33648).is_finite()); }
    }
}
