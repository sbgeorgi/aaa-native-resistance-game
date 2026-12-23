//! Light from the sky: prefiltered octahedral maps, one per roughness, and one for diffuse light. Also reads panoramas.
use crate::look::Sky;
use base::{bail, par, v3, ImageF, Res, V3};
use std::f32::consts::{PI, TAU};

/// Bytes of a .hdr (Radiance), PNG, JPEG or WebP panorama to linear RGB, at most 2048 wide.
pub(crate) fn equirect(d: &[u8]) -> Res<ImageF> {
    let im = if d.starts_with(b"#?") { hdr(d)? } else {
        let im = crate::tex::decode(d)?;
        img::to_f32(&if im.ch == 3 { im } else { img::convert(&im, 3) }, true)
    };
    if im.w < 4 || im.h < 2 { bail!("a panorama of {}x{} pixels is too small", im.w, im.h); }
    let w = im.w.min(2048);
    Ok(if w < im.w { img::resize(&im, w, (im.h * w / im.w).max(2), img::Filter::Box) } else { im })
}

/// Radiance RGBE with flat, old and new run-length rows, top row first.
fn hdr(d: &[u8]) -> Res<ImageF> {
    let mut at = 0;
    let mut line = || -> Option<&str> {
        let rest = &d[at..];
        let n = rest.iter().take(4096).position(|&b| b == b'\n')?;
        at += n + 1;
        std::str::from_utf8(&rest[..n]).ok()
    };
    let size = loop {
        match line() {
            Some(l) if l.starts_with("-Y ") => break l.to_string(),
            Some(l) if l.starts_with("FORMAT=") && l.trim() != "FORMAT=32-bit_rle_rgbe" => bail!("Radiance file with {l}; only 32-bit_rle_rgbe is read"),
            Some(_) => {}
            None => bail!("Radiance header without a \"-Y height +X width\" line"),
        }
    };
    let p: Vec<&str> = size.split_whitespace().collect();
    let (h, w) = match p[..] { ["-Y", h, "+X", w] => (h.parse::<usize>().unwrap_or(0), w.parse::<usize>().unwrap_or(0)), _ => bail!("Radiance size line {size:?}; only \"-Y height +X width\" is read") };
    if w == 0 || h == 0 || w > 32768 || h > 16384 || w * h > img::MAX_PIXELS { bail!("Radiance image of {w}x{h} pixels is outside the limits"); }
    // the shortest row is 2 bytes per 127 equal values and channel, or a few bytes of old runs
    if (d.len() - at) < h * 4 { bail!("Radiance file ends early"); }
    let mut out = ImageF { w, h, ch: 3, px: Vec::new() };
    let mut row = vec![[0u8; 4]; w];
    let next = |at: &mut usize| -> Res<u8> { let b = d.get(*at).copied(); *at += 1; b.ok_or_else(|| base::Error("Radiance file ends early".into())) };
    for _ in 0..h {
        let head = [next(&mut at)?, next(&mut at)?, next(&mut at)?, next(&mut at)?];
        if head[0] == 2 && head[1] == 2 && (head[2] as usize) << 8 | head[3] as usize == w && (8..32768).contains(&w) {
            for c in 0..4 {
                let mut x = 0;
                while x < w {
                    let n = next(&mut at)? as usize;
                    let (n, run) = if n > 128 { (n - 128, Some(next(&mut at)?)) } else { (n, None) };
                    if n == 0 || x + n > w { bail!("Radiance file has a run outside its row"); }
                    for p in &mut row[x..x + n] { p[c] = match run { Some(v) => v, None => next(&mut at)? }; }
                    x += n;
                }
            }
        } else {
            let (mut x, mut px, mut shift) = (0, head, 0);
            loop {
                if px[..3] == [1, 1, 1] && x > 0 {
                    let n = (px[3] as usize) << shift;
                    if x + n > w { bail!("Radiance file has a run outside its row"); }
                    let v = row[x - 1];
                    row[x..x + n].fill(v);
                    x += n;
                    shift = (shift + 8).min(24);
                } else { row[x] = px; x += 1; shift = 0; }
                if x >= w { break; }
                px = [next(&mut at)?, next(&mut at)?, next(&mut at)?, next(&mut at)?];
            }
        }
        for p in &row {
            let e = if p[3] == 0 { 0.0 } else { 2f32.powi(p[3] as i32 - 136) };
            out.px.extend(p[..3].iter().map(|&c| c as f32 * e));
        }
    }
    Ok(out)
}

impl Sky {
    /// Radiance from the unit direction `d`.
    pub(crate) fn radiance(&self, d: V3) -> V3 {
        let mut c = match &self.image {
            Some(im) => {
                // the picture's centre is +x, as in three.js
                let u = (d.z.atan2(d.x) + self.turn) / TAU + 0.5;
                let (x, y) = ((u - u.floor()) * im.w as f32 - 0.5, (d.y.clamp(-1.0, 1.0).acos() / PI * im.h as f32 - 0.5).clamp(0.0, im.h as f32 - 1.0));
                let (x0, y0) = (x.floor(), y.floor());
                let (fx, fy) = (x - x0, y - y0);
                let (xa, xb) = ((x0 as i64).rem_euclid(im.w as i64) as usize, (x0 as i64 + 1).rem_euclid(im.w as i64) as usize);
                let (ya, yb) = (y0 as usize, (y0 as usize + 1).min(im.h - 1));
                let p = |x, y| { let p = im.at(x, y); v3(p[0], p[1], p[2]) };
                p(xa, ya).lerp(p(xb, ya), fx).lerp(p(xa, yb).lerp(p(xb, yb), fx), fy)
            }
            None => {
                let k = (1.0 - d.y.abs().min(1.0)).powi(4);
                if d.y >= 0.0 { self.top.lerp(self.horizon, k) } else { self.ground.lerp(self.horizon, k * k * k) }
            }
        };
        for l in &self.lobes {
            let a = l.from.dot(d).clamp(-1.0, 1.0).acos() / l.size;
            let t = ((1.15 - a) / 0.3).clamp(0.0, 1.0);
            c += l.color * (t * t * (3.0 - 2.0 * t));
        }
        c
    }
}

/// Square octahedral map with a one-texel border, so that bilinear reads need no wrapping.
struct Oct { n: usize, px: Vec<[f32; 4]> }
/// square coordinates in -1..1 (a little outside is the wrapped neighbour) to a unit direction
fn oct_dir(mut u: f32, mut v: f32) -> V3 {
    if u.abs() > 1.0 { u = u.signum() * 2.0 - u; v = -v; }
    if v.abs() > 1.0 { v = v.signum() * 2.0 - v; u = -u; }
    let y = 1.0 - u.abs() - v.abs();
    if y >= 0.0 { v3(u, y, v) } else { v3((1.0 - v.abs()) * 1f32.copysign(u), y, (1.0 - u.abs()) * 1f32.copysign(v)) }.norm()
}
impl Oct {
    fn new(n: usize, f: impl Fn(V3) -> V3 + Sync) -> Oct {
        let w = n + 2;
        let at = |i: usize| (i as f32 - 0.5) / n as f32 * 2.0 - 1.0;
        let px = par::fill(w * w, w * 2, |i| { let c = f(oct_dir(at(i % w), at(i / w))); [c.x, c.y, c.z, 0.0] });
        Oct { n, px }
    }
    #[inline]
    fn get(&self, d: V3) -> V3 {
        let s = 1.0 / (d.x.abs() + d.y.abs() + d.z.abs()).max(1e-20);
        let (mut u, mut v) = (d.x * s, d.z * s);
        if d.y < 0.0 { (u, v) = ((1.0 - v.abs()) * 1f32.copysign(u), (1.0 - u.abs()) * 1f32.copysign(v)); }
        let n = self.n as f32;
        // in bordered texels; NaN goes to 0
        let (x, y) = (((u * 0.5 + 0.5) * n + 0.5).max(0.0).min(n + 0.5), ((v * 0.5 + 0.5) * n + 0.5).max(0.0).min(n + 0.5));
        let (xi, yi) = (x as usize, y as usize);
        let (fx, fy, w) = (x - xi as f32, y - yi as f32, self.n + 2);
        let i = yi * w + xi;
        let (a, b, c, e) = (self.px[i], self.px[i + 1], self.px[i + w], self.px[i + w + 1]);
        let k = |j: usize| { let t = a[j] + (b[j] - a[j]) * fx; let l = c[j] + (e[j] - c[j]) * fx; t + (l - t) * fy };
        v3(k(0), k(1), k(2))
    }
    fn half(&self) -> Oct {
        let (n, w) = (self.n / 2, self.n + 2);
        let mut o = Oct { n, px: vec![[0.0; 4]; (n + 2) * (n + 2)] };
        for y in 0..n { for x in 0..n {
            let i = (y * 2 + 1) * w + x * 2 + 1;
            o.px[(y + 1) * (n + 2) + x + 1] = std::array::from_fn(|k| [i, i + 1, i + w, i + w + 1].iter().map(|&j| self.px[j][k]).sum::<f32>() * 0.25);
        } }
        // the border is the mirrored edge
        for i in 1..=n { let m = n + 1 - i; for (to, from) in [((i, 0), (m, 1)), ((i, n + 1), (m, n)), ((0, i), (1, m)), ((n + 1, i), (n, m))] { o.px[to.1 * (n + 2) + to.0] = o.px[from.1 * (n + 2) + from.0]; } }
        for (to, from) in [((0, 0), (n, n)), ((n + 1, 0), (1, n)), ((0, n + 1), (n, 1)), ((n + 1, n + 1), (1, 1))] { o.px[to.1 * (n + 2) + to.0] = o.px[from.1 * (n + 2) + from.0]; }
        o
    }
}

/// Sky light ready for shading.
pub(crate) struct Env { rough: Vec<(f32, Oct)>, diffuse: Oct }
const SRC: usize = 256;

/// i-th of n well spread points of the unit square
pub(crate) fn hammersley(i: u32, n: u32) -> (f32, f32) { ((i as f32 + 0.5) / n as f32, i.reverse_bits() as f32 / 4294967296.0) }
/// i-th of n even directions
pub(crate) fn sphere(i: u32, n: u32) -> V3 {
    let (a, b) = hammersley(i, n);
    let (y, (s, c)) = (a * 2.0 - 1.0, (b * TAU).sin_cos());
    let r = (1.0 - y * y).max(0.0).sqrt();
    v3(r * c, y, r * s)
}
/// cosine-weighted direction about `n`
pub(crate) fn cosine(n: V3, (a, b): (f32, f32)) -> V3 {
    let (t, s) = n.frame();
    let (r, (sn, cs)) = (a.sqrt(), (b * TAU).sin_cos());
    (t * (r * cs) + s * (r * sn) + n * (1.0 - a).max(0.0).sqrt()).norm()
}

impl Env {
    pub fn new(sky: &Sky) -> Env {
        let grid = if sky.image.is_some() { 4 } else { 1 };
        let src = Oct::new(SRC, |d| {
            if grid == 1 { return sky.radiance(d); }
            // a panorama is finer than the map: average what a texel covers
            let (t, b) = d.frame();
            let mut c = V3::splat(0.0);
            for i in 0..grid * grid {
                let o = |k: usize| ((k as f32 + 0.5) / grid as f32 - 0.5) * 3.0 / SRC as f32;
                c += sky.radiance((d + t * o(i % grid) + b * o(i / grid)).norm());
            }
            c / (grid * grid) as f32
        });
        let mut pyr = vec![src];
        while pyr[pyr.len() - 1].n > 4 { let h = pyr[pyr.len() - 1].half(); pyr.push(h); }
        // the pyramid level whose texel is about the solid angle one sample stands for
        let level = |n: u32, pdf: f32| {
            let l = 0.5 * ((SRC * SRC) as f32 / (n as f32 * pdf.max(1e-6) * 4.0 * PI)).log2() + 1.0;
            (l.max(0.0) + 0.5).min((pyr.len() - 1) as f32) as usize
        };
        let diffuse = Oct::new(16, |d| {
            const N: u32 = 256;
            (0..N).map(|i| { let l = cosine(d, hammersley(i, N)); pyr[level(N, l.dot(d) / PI)].get(l) }).fold(V3::splat(0.0), |a, c| a + c) / N as f32
        });
        let mut rough: Vec<(f32, Oct)> = [(0.1, 128, 32), (0.2, 64, 48), (0.35, 48, 96), (0.5, 32, 128), (0.7, 24, 192), (1.0, 16, 256)].map(|(r, size, n): (f32, usize, u32)| {
            let a2 = r.powi(4);
            // view = normal = reflection, so the half vectors and their weights are the same for every texel
            let h: Vec<(V3, f32, usize)> = (0..n).filter_map(|i| {
                let (a, b) = hammersley(i, n);
                let c = ((1.0 - a) / (1.0 + (a2 - 1.0) * a)).sqrt();
                let (s, (sn, cs)) = ((1.0 - c * c).max(0.0).sqrt(), (b * TAU).sin_cos());
                let l = v3(s * cs, s * sn, c) * (2.0 * c) - v3(0.0, 0.0, 1.0);
                let k = c * c * (a2 - 1.0) + 1.0;
                (l.z > 0.0).then(|| (l, l.z, level(n, a2 / (PI * k * k) / 4.0)))
            }).collect();
            let total: f32 = h.iter().map(|h| h.1).sum();
            (r, Oct::new(size, |d| { let (t, b) = d.frame(); h.iter().fold(V3::splat(0.0), |c, (l, w, k)| c + pyr[*k].get(t * l.x + b * l.y + d * l.z) * *w) / total }))
        }).into();
        rough.insert(0, (0.0, pyr.swap_remove(0)));
        Env { rough, diffuse }
    }
    /// Mean radiance over the cosine lobe about `n` (irradiance / pi).
    pub fn diffuse(&self, n: V3) -> V3 { self.diffuse.get(n) }
    /// Radiance reflected towards `d` by a surface of this roughness.
    pub fn specular(&self, d: V3, r: f32) -> V3 {
        let i = self.rough.iter().rposition(|l| l.0 <= r).unwrap_or(0).min(self.rough.len() - 2);
        let ((r0, a), (r1, b)) = (&self.rough[i], &self.rough[i + 1]);
        a.get(d).lerp(b.get(d), ((r - r0) / (r1 - r0)).clamp(0.0, 1.0))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn sky(top: f32, ground: f32) -> Sky { Sky { top: V3::splat(top), horizon: V3::splat((top + ground) * 0.5), ground: V3::splat(ground), lobes: vec![], image: None, turn: 0.0 } }

    #[test]
    fn a_white_sky_stays_white_at_every_roughness() {
        let e = Env::new(&sky(1.0, 1.0));
        for i in 0..200 {
            let d = sphere(i, 200);
            assert!((e.diffuse(d).x - 1.0).abs() < 1e-3);
            for r in [0.0, 0.07, 0.3, 0.6, 1.0] { assert!((e.specular(d, r).x - 1.0).abs() < 1e-3); }
        }
    }
    #[test]
    fn a_lamp_lights_like_its_integral() {
        // a disc of angular radius s about the normal gives sin^2(s) of its radiance
        let mut s = sky(0.0, 0.0);
        s.lobes = vec![crate::look::Lobe { from: v3(0.6, 0.64, 0.48), size: 0.5, color: V3::splat(1.0) }];
        let e = Env::new(&s);
        let (got, want) = (e.diffuse(v3(0.6, 0.64, 0.48)).x, 0.5f32.sin().powi(2));
        assert!((got - want).abs() < 0.03, "{got} {want}");
        assert!(e.diffuse(-v3(0.6, 0.64, 0.48)).x < 1e-3);
        assert!(e.specular(v3(0.6, 0.64, 0.48), 0.1).x > 0.98);
    }
    #[test]
    fn octahedral_maps_have_no_seams() {
        let e = Oct::new(64, |d| d);
        for i in 0..4000u32 {
            let d = sphere(i, 4000);
            assert!((e.get(d) - d).len() < 0.02 && (e.half().get(d) - d).len() < 0.06, "{d:?}");
        }
        assert!(e.get(V3::splat(f32::NAN)).finite());
    }
    #[test]
    fn radiance_files() {
        let mut f = b"#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y 2 +X 8\n".to_vec();
        f.extend([2, 2, 0, 8, 136, 128, 136, 64, 136, 32, 136, 129]); // one new-style row of runs
        for _ in 0..8 { f.extend([128, 64, 32, 129]); } // one flat row
        let im = hdr(&f).unwrap();
        assert_eq!((im.w, im.h, im.at(3, 0), im.at(7, 1)), (8, 2, &[1.0, 0.5, 0.25][..], &[1.0, 0.5, 0.25][..]));
        for n in 0..f.len() { assert!(hdr(&f[..n]).is_err()); }
        assert!(hdr(b"#?RADIANCE\n-Y 99999999 +X 99999999\nxxxx").is_err());
    }
}
