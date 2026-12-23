//! RGB to YUV 4:2:0 (BT.601, limited range) and back, with the chroma upsampling every WebP reader uses.
use base::{par, Image};
use std::sync::Mutex;

/// Planes padded to whole macroblocks; w and h are the picture size.
pub struct Yuv { pub w: usize, pub h: usize, pub y: Vec<u8>, pub u: Vec<u8>, pub v: Vec<u8> }
impl Yuv {
    pub fn new(w: usize, h: usize) -> Yuv {
        let n = w.div_ceil(16) * h.div_ceil(16);
        Yuv { w, h, y: vec![0; n * 256], u: vec![0; n * 64], v: vec![0; n * 64] }
    }
    pub fn mbw(&self) -> usize { self.w.div_ceil(16) }
}

/// 9:3:3:1 chroma interpolation of one picture row from its nearer and farther chroma rows
fn upsample(near: &[u8], far: &[u8], out: &mut [u8]) {
    let w = out.len();
    let ends = |a: u8, b: u8| ((3 * a as u32 + b as u32 + 2) >> 2) as u8;
    out[0] = ends(near[0], far[0]);
    let m = (w - 1) / 2;
    let (near, far) = (&near[..w.div_ceil(2)], &far[..w.div_ceil(2)]);
    for (((o, n), f), _) in out[1..].chunks_exact_mut(2).zip(near.windows(2)).zip(far.windows(2)).zip(0..m) {
        let (a, b, c, d) = (n[0] as u32, n[1] as u32, f[0] as u32, f[1] as u32);
        let s = a + b + c + d + 8;
        o[0] = ((((s + 2 * (b + c)) >> 3) + a) >> 1) as u8;
        o[1] = ((((s + 2 * (a + d)) >> 3) + b) >> 1) as u8;
    }
    if w % 2 == 0 { out[w - 1] = ends(near[w / 2 - 1], far[w / 2 - 1]); }
}

/// One picture row as a reader shows it, a slice per channel; `tmp` is scratch of the picture's width.
fn show(y: &[u8], uv: [&[u8]; 2], cs: usize, row: usize, h: usize, tmp: &mut [Vec<u8>; 2], out: &mut [Vec<i32>; 3]) {
    let near = row / 2;
    let far = if row % 2 == 0 { near.saturating_sub(1) } else { (near + 1).min(h.div_ceil(2) - 1) };
    for (s, d) in uv.into_iter().zip(tmp.iter_mut()) { upsample(&s[near * cs..][..cs], &s[far * cs..][..cs], d); }
    let [u, v] = tmp;
    let [r, g, b] = out;
    for (((((y, u), v), r), g), b) in y.iter().zip(&*u).zip(&*v).zip(r).zip(g).zip(b) {
        let (y, u, v) = ((*y as i32 * 19077) >> 8, *u as i32, *v as i32);
        let c = |v: i32| (v >> 6).clamp(0, 255);
        *r = c(y + ((v * 26149) >> 8) - 14234);
        *g = c(y - ((u * 6419) >> 8) - ((v * 13320) >> 8) + 8708);
        *b = c(y + ((u * 33050) >> 8) - 17685);
    }
}

/// Writes the picture into the first three channels of an image with `ch` channels.
pub fn to_rgb(p: &Yuv, ch: usize) -> Image {
    let mut out = Image { w: p.w, h: p.h, ch, px: vec![255; p.w * p.h * ch] };
    let ys = p.mbw() * 16;
    par::chunks(&mut out.px, p.w * ch * 16, |band, o| {
        let mut tmp = [vec![0u8; p.w], vec![0u8; p.w]];
        let mut c = [vec![0i32; p.w], vec![0i32; p.w], vec![0i32; p.w]];
        for (r, o) in o.chunks_mut(p.w * ch).enumerate() {
            let y = band * 16 + r;
            show(&p.y[y * ys..], [&p.u, &p.v], ys / 2, y, p.h, &mut tmp, &mut c);
            for (((o, r), g), b) in o.chunks_exact_mut(ch).zip(&c[0]).zip(&c[1]).zip(&c[2]) { (o[0], o[1], o[2]) = (*r as u8, *g as u8, *b as u8); }
        }
    });
    out
}

/// Converts an image; edges are repeated into the padding. `sharp` refines the planes against what a reader will show, which
/// keeps coloured edges and fine normal-map detail that plain 2x2 chroma averaging washes out.
pub fn from_rgb(im: &Image, sharp: bool) -> Yuv {
    let mut p = Yuv::new(im.w, im.h);
    p.y.fill(16);
    p.u.fill(128);
    p.v.fill(128);
    project(im, &mut p, false);
    if sharp && im.ch >= 3 { for _ in 0..SHARPEN { project(im, &mut p, true); } }
    p
}
const SHARPEN: usize = 3;

/// adds the difference between the image and black, or what a reader shows of the planes so far, to the planes
fn project(im: &Image, p: &mut Yuv, shown: bool) {
    let (w, h, ys, cs) = (p.w, p.h, p.mbw() * 16, p.mbw() * 8);
    let old = if shown { [p.u.clone(), p.v.clone()] } else { [vec![], vec![]] };
    let bands: Vec<_> = p.y.chunks_mut(ys * 16).zip(p.u.chunks_mut(cs * 8)).zip(p.v.chunks_mut(cs * 8)).map(Mutex::new).collect();
    par::each(bands.len(), |band| {
        let ((py, pu), pv) = &mut *bands[band].lock().unwrap();
        let mut tmp = [vec![0u8; w], vec![0u8; w]];
        let mut seen = [vec![0i32; w], vec![0i32; w], vec![0i32; w]];
        let mut d = [vec![0i32; ys], vec![0i32; ys], vec![0i32; ys]];
        let mut sum = [vec![0i32; cs], vec![0i32; cs], vec![0i32; cs]];
        for r in 0..16 {
            let y = (band * 16 + r).min(h - 1);
            let line = &mut py[r * ys..(r + 1) * ys];
            // rows of padding below the picture repeat the last row's difference, already in d
            if band * 16 + r < h {
                if shown { show(line, [&old[0], &old[1]], cs, y, h, &mut tmp, &mut seen); }
                let src = &im.px[y * w * im.ch..(y + 1) * w * im.ch];
                for c in 0..3 {
                    let k = if im.ch < 3 { 0 } else { c };
                    for ((d, p), s) in d[c].iter_mut().zip(src.chunks_exact(im.ch)).zip(&seen[c]) { *d = p[k] as i32 - s; }
                    let last = d[c][w - 1];
                    d[c][w..].fill(last);
                }
            }
            let [dr, dg, db] = &d;
            for (((o, r), g), b) in line.iter_mut().zip(dr).zip(dg).zip(db) { *o = (*o as i32 + ((16839 * r + 33059 * g + 6420 * b + (1 << 15)) >> 16)).clamp(0, 255) as u8; }
            for (s, d) in sum.iter_mut().zip(&d) { for (s, d) in s.iter_mut().zip(d.chunks_exact(2)) { *s = if r % 2 == 0 { 0 } else { *s } + d[0] + d[1]; } }
            if r % 2 == 1 {
                let [r0, g0, b0] = &sum;
                let at = r / 2 * cs;
                for ((((u, v), r), g), b) in pu[at..at + cs].iter_mut().zip(&mut pv[at..at + cs]).zip(r0).zip(g0).zip(b0) {
                    *u = (*u as i32 + ((-9719 * r - 19081 * g + 28800 * b + (1 << 17)) >> 18)).clamp(0, 255) as u8;
                    *v = (*v as i32 + ((28800 * r - 24116 * g - 4684 * b + (1 << 17)) >> 18)).clamp(0, 255) as u8;
                }
            }
        }
    });
}
