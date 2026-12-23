use super::*;

/// a texture-like picture: gradients, hard edges, grain; alpha as a soft disc
fn picture(w: usize, h: usize, ch: usize) -> Image {
    let mut im = Image::new(w, h, ch);
    let mut s = 7u32;
    for (i, p) in im.px.chunks_exact_mut(ch).enumerate() {
        let (x, y) = ((i % w) as f32, (i / w) as f32);
        s = s.wrapping_mul(1664525).wrapping_add(1013904223);
        let g = (s >> 28) as f32 - 8.0;
        let edge = if (x * 0.13).sin() * (y * 0.09).cos() > 0.2 { 70.0 } else { 0.0 };
        let c = [90.0 + 60.0 * (x * 0.02).sin() + edge + g, 80.0 + 0.3 * y + edge * 0.6 + g, 140.0 - 40.0 * (y * 0.03).cos() - edge + g];
        for k in 0..ch.min(3) { p[k] = c[k].clamp(0.0, 255.0) as u8; }
        if ch % 2 == 0 {
            let r = ((x / w as f32 - 0.5).powi(2) + (y / h as f32 - 0.5).powi(2)).sqrt();
            p[ch - 1] = ((0.45 - r) * 900.0).clamp(0.0, 255.0) as u8;
        }
    }
    im
}
fn psnr(a: &Image, b: &Image) -> f64 {
    assert_eq!((a.w, a.h, a.ch, a.px.len()), (b.w, b.h, b.ch, b.px.len()));
    let e: f64 = a.px.iter().zip(&b.px).map(|(&a, &b)| (a as f64 - b as f64).powi(2)).sum();
    10.0 * (255.0 * 255.0 * a.px.len() as f64 / e.max(1e-9)).log10()
}
fn lossy(quality: f32, effort: u8) -> Opts { Opts { quality, effort, ..Default::default() } }
fn exact(effort: u8) -> Opts { Opts { lossless: true, effort, ..Default::default() } }

#[test]
fn lossless_keeps_every_pixel() {
    for effort in 0..=6 {
        for (w, h) in [(1, 1), (3, 1), (1, 9), (17, 5), (120, 90)] {
            let im = picture(w, h, 4);
            let d = decode(&encode(&im, &exact(effort)).unwrap()).unwrap();
            if im.px.chunks(4).any(|p| p[3] != 255) { assert_eq!(d, im); } else { assert_eq!(d.ch, 3); }
        }
    }
    // palettes of every packing, noise that no transform helps, long runs, transparent colour
    for n in [1usize, 2, 3, 4, 5, 16, 17, 200, 256, 300] {
        let mut im = Image::new(71, 53, 3);
        let mut s = 1u32;
        for (i, p) in im.px.chunks_exact_mut(3).enumerate() {
            s = s.wrapping_mul(1664525).wrapping_add(1013904223);
            let k = if i / 71 > 40 { 0 } else { (s >> 16) as usize % n };
            p.copy_from_slice(&[(k * 37) as u8, (k * 91) as u8, (k / 256 * 80 + k % 7) as u8]);
        }
        for e in [0, 4, 6] { assert_eq!(decode(&encode(&im, &exact(e)).unwrap()).unwrap(), im, "{n} colours, effort {e}"); }
    }
}

#[test]
fn lossy_quality_rises_with_bytes() {
    let im = picture(200, 136, 3);
    let mut last = (0, 0.0);
    for q in [0.0, 20.0, 50.0, 80.0, 95.0, 100.0] {
        let f = encode(&im, &lossy(q, 4)).unwrap();
        let p = psnr(&decode(&f).unwrap(), &im);
        assert!(f.len() > last.0 && p > last.1, "quality {q}: {} bytes, {p:.2} dB after {last:?}", f.len());
        last = (f.len(), p);
    }
    assert!(last.1 > 31.0, "{last:?}");
    for effort in 0..=6 {
        for (w, h) in [(1, 1), (15, 17), (16, 16), (33, 2), (90, 300)] {
            let im = picture(w, h, 3);
            let p = psnr(&decode(&encode(&im, &lossy(90.0, effort)).unwrap()).unwrap(), &im);
            assert!(p > 26.0, "{w}x{h} effort {effort}: {p:.2} dB");
        }
    }
}

#[test]
fn alpha_and_channels() {
    let im = picture(70, 61, 4);
    let a = |i: &Image| i.px.iter().skip(3).step_by(4).copied().collect::<Vec<u8>>();
    let d = decode(&encode(&im, &lossy(80.0, 4)).unwrap()).unwrap();
    assert_eq!(a(&d), a(&im));
    let d = decode(&encode(&im, &Opts { alpha_quality: 50, ..Default::default() }).unwrap()).unwrap();
    assert!(a(&d).iter().zip(a(&im)).all(|(&x, y)| x.abs_diff(y) < 24));
    assert!(a(&d) != a(&im));
    for ch in [1, 2] {
        let im = picture(40, 30, ch);
        let d = decode(&encode(&im, &exact(4)).unwrap()).unwrap();
        assert_eq!(d.ch, ch + 2);
        for (p, q) in im.px.chunks(ch).zip(d.px.chunks(ch + 2)) { assert!(q[..3] == [p[0]; 3] && (ch == 1 || q[3] == p[1])); }
    }
}

#[test]
fn same_bytes_every_time() {
    let im = picture(300, 280, 4);
    for o in [lossy(75.0, 4), lossy(75.0, 5), exact(4)] {
        let a = encode(&im, &o).unwrap();
        // nested loops shift which thread does what
        for b in base::par::map(6, |_| encode(&im, &o).unwrap()) { assert!(a == b, "{o:?}"); }
    }
}

#[test]
fn bad_input_is_an_error() {
    let im = picture(40, 30, 3);
    assert!(encode(&Image::new(0, 4, 3), &Opts::default()).is_err());
    assert!(encode(&Image { px: vec![0; 5], ..im.clone() }, &Opts::default()).is_err());
    assert!(encode(&im, &lossy(f32::NAN, 4)).is_err());
    assert!(encode(&Image { w: 20000, h: 1, ch: 1, px: vec![0; 20000] }, &Opts::default()).is_err());
    let rgba = picture(64, 48, 4);
    let mut s = 3u32;
    for f in [encode(&im, &lossy(60.0, 4)).unwrap(), encode(&rgba, &lossy(60.0, 4)).unwrap(), encode(&rgba, &exact(4)).unwrap()] {
        // the coder may finish a few bytes early, so only real cuts must fail
        for n in 0..f.len() { let r = decode(&f[..n]); if n + 4 < f.len() { assert!(r.is_err(), "cut at {n} of {}", f.len()); } }
        for _ in 0..4000 {
            let mut g = f.clone();
            for _ in 0..3 {
                s = s.wrapping_mul(1664525).wrapping_add(1013904223);
                // sizes get hit too: a claim of 16383x16383 must be refused or stay cheap
                let i = (s >> 8) as usize % if s & 64 != 0 { 60 } else { g.len() };
                g[i] = (s >> 24) as u8;
            }
            let _ = decode(&g);
        }
    }
}
