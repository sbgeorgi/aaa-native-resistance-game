//! `bench` times the codec on made-up 1024x1024 maps. `bench jobs.txt [threads]` runs jobs for comparing with other codecs, one a line:
//!   enc raw w h ch quality effort lossless sharp out.webp out.raw     (0/1 flags; out.raw is our own decode)
//!   dec in.webp out.raw
use base::{par, Image};
use std::time::Instant;
use webp::{decode, encode, Opts};

fn noise(x: f32, y: f32) -> f32 {
    let h = |x: i32, y: i32| { let mut v = (x.wrapping_mul(374761393) ^ y.wrapping_mul(668265263)) as u32; v = (v ^ v >> 13).wrapping_mul(1274126177); (v >> 8 & 0xffff) as f32 / 65535.0 };
    let (i, j, u, v) = (x.floor() as i32, y.floor() as i32, x.fract(), y.fract());
    let (u, v) = (u * u * (3.0 - 2.0 * u), v * v * (3.0 - 2.0 * v));
    (h(i, j) * (1.0 - u) + h(i + 1, j) * u) * (1.0 - v) + (h(i, j + 1) * (1.0 - u) + h(i + 1, j + 1) * u) * v
}
fn height(x: f32, y: f32) -> f32 { (0..6).map(|o| noise(x * 0.008 * (1 << o) as f32, y * 0.008 * (1 << o) as f32) / (1 << o) as f32).sum::<f32>() * 0.5 }
fn map(kind: usize, n: usize) -> Image {
    let mut im = Image::new(n, n, if kind == 2 { 4 } else { 3 });
    let ch = im.ch;
    par::chunks(&mut im.px, n * ch, |y, row| for (x, p) in row.chunks_mut(ch).enumerate() {
        let (x, y) = (x as f32, y as f32);
        let h = height(x, y);
        let c = if kind == 1 {
            let (dx, dy) = ((height(x + 1.0, y) - h) * 20.0, (height(x, y + 1.0) - h) * 20.0);
            let l = (dx * dx + dy * dy + 1.0).sqrt();
            [0.5 - dx / l * 0.5, 0.5 + dy / l * 0.5, 0.5 + 0.5 / l]
        } else {
            let brick = if (x / 128.0).fract() < 0.05 || (y / 64.0).fract() < 0.08 { 0.45 } else { 1.0 };
            [(0.35 + 0.5 * h) * brick, (0.25 + 0.4 * h) * brick, (0.2 + 0.25 * h) * brick]
        };
        for k in 0..3 { p[k] = (c[k] * 255.0) as u8; }
        if ch == 4 { p[3] = ((h - 0.4) * 2000.0).clamp(0.0, 255.0) as u8; }
    });
    im
}
/// rgb only
fn psnr(a: &Image, b: &Image) -> f64 {
    let e: f64 = a.px.chunks(a.ch).zip(b.px.chunks(b.ch)).map(|(a, b)| (0..3).map(|c| (a[c] as f64 - b[c] as f64).powi(2)).sum::<f64>()).sum();
    10.0 * (65025.0 * 3.0 * (a.w * a.h) as f64 / e.max(1e-9)).log10()
}
fn best<T>(n: usize, f: impl Fn() -> T) -> (f64, T) {
    let mut b = f64::MAX;
    let mut out = None;
    for _ in 0..n { let t = Instant::now(); out = Some(f()); b = b.min(t.elapsed().as_secs_f64() * 1e3); }
    (b, out.unwrap())
}

fn main() {
    if let Some(n) = std::env::args().nth(2) { par::set_threads(n.parse().unwrap()); }
    if let Some(p) = std::env::args().nth(1) {
        for l in std::fs::read_to_string(p).unwrap().lines() {
            let a: Vec<&str> = l.split_whitespace().collect();
            if a[0] == "dec" {
                match decode(&std::fs::read(a[1]).unwrap()) { Ok(im) => std::fs::write(a[2], im.px).unwrap(), Err(e) => println!("{}: {e}", a[1]) }
                continue;
            }
            let n = |i: usize| a[i].parse::<usize>().unwrap();
            let im = Image { w: n(2), h: n(3), ch: n(4), px: std::fs::read(a[1]).unwrap() };
            let o = Opts { quality: a[5].parse().unwrap(), effort: n(6) as u8, lossless: n(7) == 1, sharp: n(8) == 1, ..Default::default() };
            let (ms, f) = best(3, || encode(&im, &o).unwrap());
            println!("{ms:.1} {}", f.len());
            std::fs::write(a[10], decode(&f).unwrap().px).unwrap();
            std::fs::write(a[9], f).unwrap();
        }
        return;
    }
    for (kind, name) in ["base", "normal", "cutout"].into_iter().enumerate() {
        let im = map(kind, 1024);
        for (label, o) in (0..=6).map(|e| (format!("lossy q80 e{e}"), Opts { effort: e, ..Default::default() }))
            .chain([("lossy q80 e4 plain chroma".into(), Opts { sharp: false, ..Default::default() })])
            .chain([0, 4].map(|e| (format!("lossless e{e}"), Opts { lossless: true, effort: e, ..Default::default() }))) {
            let (enc, f) = best(5, || encode(&im, &o).unwrap());
            let (dec, d) = best(3, || decode(&f).unwrap());
            println!("{name:7} {label:26} {enc:7.1} ms  {:7} bytes  {:6.2} dB  decode {dec:5.1} ms", f.len(), psnr(&im, &d).min(99.99));
        }
    }
    println!("{} threads", par::threads());
}
