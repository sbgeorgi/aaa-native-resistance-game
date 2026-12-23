//! Fixtures in data/ were written by Pillow (libjpeg-turbo).
use base::Image;
use img::*;

const BASE: &[u8] = include_bytes!("data/base420.jpg");
const PROG: &[u8] = include_bytes!("data/prog420.jpg");
const RST: &[u8] = include_bytes!("data/rst420.jpg");
const EXIF: &[u8] = include_bytes!("data/exif6.jpg");
const CMYK: &[u8] = include_bytes!("data/cmyk.jpg");

fn picture(w: usize, h: usize, ch: usize) -> Image {
    let px = (0..w * h * ch).map(|i| { let (x, y) = (i / ch % w, i / ch / w); // smooth, no wrap-around: hard colour edges are what 4:2:0 is allowed to lose
        (x + y + i % ch * 25) as u8 }).collect();
    Image { w, h, ch, px }
}

#[test]
fn progressive_and_restarts_decode_like_baseline() {
    let a = jpeg_decode(BASE).unwrap();
    assert_eq!((a.w, a.h, a.ch), (43, 35, 3));
    // the same coefficients written three ways
    assert_eq!(jpeg_decode(PROG).unwrap(), a);
    assert_eq!(jpeg_decode(RST).unwrap(), a);
    // and they are the picture: libjpeg's own decode of this file is within 2 of these
    assert!(a.at(0, 0)[0].abs_diff(128) < 8 && a.at(42, 0)[1].abs_diff(252) < 16, "{:?} {:?}", a.at(0, 0), a.at(42, 0));
}

#[test]
fn exif_and_cmyk() {
    assert_eq!((jpeg_orientation(EXIF), jpeg_orientation(BASE), jpeg_orientation(b"junk")), (6, 1, 1));
    let turned = orient(&jpeg_decode(EXIF).unwrap(), 6);
    assert_eq!((turned.w, turned.h), (8, 16));
    let red = jpeg_decode(CMYK).unwrap();
    assert_eq!(red.ch, 3);
    assert!(red.at(5, 5)[0] > 250 && red.at(5, 5)[1] < 5 && red.at(5, 5)[2] < 5, "{:?}", red.at(5, 5));
}

#[test]
fn encode_round_trips() {
    for ch in 1..=4 {
        for (w, h) in [(1, 1), (8, 8), (17, 9), (64, 48)] {
            let a = picture(w, h, ch);
            let want = convert(&a, if ch < 3 { 1 } else { 3 });
            for (chroma420, restart) in [(false, 0), (true, 0), (true, 1), (false, 5)] {
                let d = jpeg_encode_opts(&a, &JpegOpts { quality: 95.0, chroma420, restart });
                let b = jpeg_decode(&d).unwrap();
                let db = psnr(&want, &b).unwrap();
                assert!(db > if chroma420 && ch > 2 { 28.0 } else { 38.0 }, "{w}x{h}x{ch} 420={chroma420} rst={restart}: {db} dB");
            }
        }
    }
    let a = picture(120, 80, 3);
    let (lo, hi) = (jpeg_encode(&a, 30.0), jpeg_encode(&a, 98.0));
    assert!(lo.len() < hi.len());
    assert!(psnr(&a, &jpeg_decode(&hi).unwrap()).unwrap() > psnr(&a, &jpeg_decode(&lo).unwrap()).unwrap() + 5.0);
}

#[test]
fn damaged_files_never_panic() {
    let big = jpeg_encode_opts(&picture(40, 24, 3), &JpegOpts { quality: 80.0, chroma420: true, restart: 2 });
    for good in [BASE, PROG, RST, EXIF, CMYK, &big] {
        for n in 0..good.len() - 2 { assert!(jpeg_decode(&good[..n]).is_err(), "cut at {n} of {}", good.len()); }
        for i in 0..good.len() {
            for flip in [1, 0x80, 0xff] {
                let mut g = good.to_vec();
                g[i] ^= flip;
                let _ = jpeg_decode(&g);
                let _ = jpeg_orientation(&g);
            }
        }
    }
    // a huge frame in a tiny file must fail before allocating
    let mut g = BASE.to_vec();
    let sof = g.windows(2).position(|w| w == [0xff, 0xc0]).unwrap();
    g[sof + 5..sof + 9].copy_from_slice(&[0x1f, 0xff, 0x1f, 0xff]);
    assert!(jpeg_decode(&g).unwrap_err().0.contains("too little"));
}
