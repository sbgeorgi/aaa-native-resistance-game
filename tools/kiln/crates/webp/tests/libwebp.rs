//! Against libwebp. `golden.bin` holds small files it made (some with settings bytes changed by hand, to reach the simple filter,
//! sharpness, deltas and partitions) with a hash of the pixels it reads from them. The live test needs Python with PIL and numpy.
use base::Image;
use webp::{decode, encode, Opts};

fn u32s<const N: usize>(d: &[u8], at: &mut usize) -> [usize; N] {
    std::array::from_fn(|_| { *at += 4; u32::from_le_bytes(d[*at - 4..*at].try_into().unwrap()) as usize })
}
fn take<'a>(d: &'a [u8], at: &mut usize, n: usize) -> &'a [u8] { *at += n; &d[*at - n..*at] }
/// FNV-1a
fn hash(d: &[u8]) -> u64 { d.iter().fold(0xcbf29ce484222325, |h, &b| (h ^ b as u64).wrapping_mul(0x100000001b3)) }

#[test]
fn golden_files_read_exactly() {
    let d = include_bytes!("golden.bin");
    let (mut at, mut n) = (0, 0);
    while at < d.len() {
        let [size, w, h, ch, lo, hi] = u32s(d, &mut at);
        let im = decode(take(d, &mut at, size)).unwrap();
        assert_eq!((im.w, im.h, im.ch, hash(&im.px)), (w, h, ch, lo as u64 | (hi as u64) << 32), "golden file {n}");
        n += 1;
    }
    assert!(n >= 40, "{n}");
}

fn texture(w: usize, h: usize, ch: usize) -> Image {
    let mut im = Image::new(w, h, ch);
    let mut s = 9u32;
    for (i, p) in im.px.chunks_exact_mut(ch).enumerate() {
        let (x, y) = ((i % w) as f32, (i / w) as f32);
        s = s.wrapping_mul(1664525).wrapping_add(1013904223);
        let v = (x * 0.05 + (y * 0.031).sin() * 3.0).sin() * 50.0 + if (x / 23.0).fract() < 0.1 || (y / 17.0).fract() < 0.12 { -50.0 } else { 0.0 } + (s >> 27) as f32;
        for (k, p) in p.iter_mut().enumerate() { *p = [130.0 + v, 105.0 + v * 0.8, 90.0 + v * 0.4 + 30.0 * (y * 0.02).cos(), 160.0 + 2.0 * v][k].clamp(0.0, 255.0) as u8; }
    }
    im
}

#[test]
fn libwebp_agrees_both_ways() {
    let dir = std::env::temp_dir().join(format!("kiln-webp-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let py = |mode: &str| {
        let r = std::process::Command::new("python").args(["-X", "utf8", concat!(env!("CARGO_MANIFEST_DIR"), "/tests/oracle.py"), mode]).arg(dir.join(mode)).output();
        r.map(|r| (r.status.success(), String::from_utf8_lossy(&r.stdout).into_owned() + &String::from_utf8_lossy(&r.stderr)))
    };
    match py("make") {
        Ok((true, _)) => {}
        r => { eprintln!("skipped: needs python with PIL and numpy ({r:?})"); return; }
    }
    let d = std::fs::read(dir.join("make")).unwrap();
    let (mut at, mut n, mut refused) = (0, 0, 0);
    while at < d.len() {
        let [size, w, h, ch] = u32s(&d, &mut at);
        let f = take(&d, &mut at, size);
        let px = take(&d, &mut at, w * h * ch);
        n += 1;
        match decode(f) {
            Ok(im) => assert!((im.w, im.h, im.ch) == (w, h, ch) && im.px == px, "file {n} reads differently: {:?}", std::fs::write(dir.join("differs.webp"), f)),
            // libwebp forgives a few damaged files; everything it wrote itself (the first 480) must read
            Err(e) => { refused += 1; assert!(n > 480, "file {n}: {e}"); }
        }
    }
    assert!(n > 1000 && refused * 50 < n, "{refused} of {n} refused");

    let mut o = vec![];
    for (w, h, ch) in [(1, 1, 3), (1, 1, 4), (2, 9, 3), (16, 16, 4), (33, 15, 3), (130, 77, 4), (240, 260, 3), (16383, 2, 3), (1, 16383, 4)] {
        let im = texture(w, h, ch);
        for effort in [0, 2, 4, 6] {
            for (lossless, quality) in [(true, 0.0), (false, 0.0), (false, 70.0), (false, 100.0)] {
                if w * h > 1 << 13 && (lossless && effort == 6 || quality == 0.0 && effort != 4) { continue; }
                let f = encode(&im, &Opts { quality, lossless, effort, ..Default::default() }).unwrap();
                let own = decode(&f).unwrap();
                // the curves of effort 0 are not meant to match method 4
                let rate = if effort < 4 && w * h > 1 << 13 && !lossless { continue } else { quality as usize };
                for v in [f.len(), w, h, ch, own.ch, lossless as usize, rate] { o.extend((v as u32).to_le_bytes()); }
                for b in [&f, &im.px, &own.px] { o.extend(b); }
            }
        }
    }
    std::fs::write(dir.join("check"), o).unwrap();
    let (ok, text) = py("check").unwrap();
    eprintln!("{text}");
    assert!(ok, "{text}");
    std::fs::remove_dir_all(dir).unwrap();
}
