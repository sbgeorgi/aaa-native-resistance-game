//! cargo run --release --example img_bench -p img
use base::{Image, ImageF};
use img::*;
use std::time::Instant;

/// best of five, in ms
fn time<T>(mut f: impl FnMut() -> T) -> (f64, T) {
    let mut best = f64::MAX;
    let mut out = None;
    for _ in 0..5 {
        let t = Instant::now();
        out = Some(f());
        best = best.min(t.elapsed().as_secs_f64() * 1e3);
    }
    (best, out.unwrap())
}

/// a texture-like test image: smooth shading, edges and grain
fn texture(n: usize, ch: usize) -> Image {
    let mut x = 9u64;
    let px = (0..n * n * ch).map(|i| {
        let (u, v, c) = ((i / ch % n) as f32 / n as f32, (i / ch / n) as f32 / n as f32, (i % ch) as f32);
        x ^= x << 13; x ^= x >> 7; x ^= x << 17;
        let tile = if ((u * 8.0) as u32 + (v * 8.0) as u32) % 2 == 0 { 30.0 } else { 0.0 };
        let base = 110.0 + 60.0 * ((u * 23.0 + c).sin() * (v * 17.0).cos()) + tile;
        if c == 3.0 { 255 } else { (base + (x >> 60) as f32 - 8.0) as u8 }
    }).collect();
    Image { w: n, h: n, ch, px }
}

fn main() {
    let a = texture(1024, 3);
    println!("threads {}, image 1024x1024x3 ({} KB raw)", base::par::threads(), a.px.len() >> 10);
    for level in [1, 6, 9] {
        let (t, d) = time(|| png_encode_level(&a, level));
        println!("png encode level {level}: {t:.1} ms, {} KB", d.len() >> 10);
    }
    let d = png_encode(&a);
    println!("png decode: {:.1} ms", time(|| png_decode(&d).unwrap()).0);
    for (q, name) in [(85.0, "4:2:0 q85"), (92.0, "4:4:4 q92")] {
        let (t, d) = time(|| jpeg_encode(&a, q));
        let (td, b) = time(|| jpeg_decode(&d).unwrap());
        println!("jpeg {name}: encode {t:.1} ms, decode {td:.1} ms, {} KB, {:.2} dB", d.len() >> 10, psnr(&a, &b).unwrap());
    }
    let raw = a.px.repeat(4);
    let mb = raw.len() as f64 / 1e6;
    let (t, z) = time(|| zlib(&raw));
    let (ti, _) = time(|| unzlib(&z).unwrap());
    println!("zlib: {:.0} MB/s in, {:.0} MB/s out, ratio {:.3}; crc32 {:.0} MB/s", mb / t * 1e3, mb / ti * 1e3, z.len() as f64 / raw.len() as f64, mb / time(|| crc32(&raw)).0 * 1e3);
    let big = texture(2048, 4);
    let (t, f) = time(|| to_f32(&big, true));
    println!("to_f32 srgb 2048x2048x4: {t:.1} ms; to_u8 srgb: {:.1} ms", time(|| to_u8(&f, true)).0);
    for filter in [Filter::Box, Filter::Mitchell, Filter::Lanczos3] {
        let (t, _): (f64, ImageF) = time(|| resize(&f, 1024, 1024, filter));
        println!("resize 2048 -> 1024 x4 {filter:?}: {t:.1} ms");
    }
    let b = jpeg_decode(&jpeg_encode(&a, 70.0)).unwrap();
    println!("ssim 1024x1024x3: {:.1} ms", time(|| ssim(&a, &b).unwrap()).0);
    println!("peak memory {} MB", base::sys::peak_mem() >> 20);
}
