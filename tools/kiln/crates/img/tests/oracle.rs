//! Cross-checks against Pillow and zlib (tests/oracle.py), then a mutation fuzz of every decoder over the same files.
//! The Python part is skipped with a note when Python, numpy or Pillow are missing; the fuzz always runs.
use base::Image;
use img::*;
use std::alloc::{GlobalAlloc, Layout, System};
use std::path::Path;
use std::process::Command;
use std::sync::atomic::{AtomicUsize, Ordering::Relaxed};

/// remembers the largest single allocation, so a forged size field cannot hide
struct Watch;
static LARGEST: AtomicUsize = AtomicUsize::new(0);
unsafe impl GlobalAlloc for Watch {
    unsafe fn alloc(&self, l: Layout) -> *mut u8 { LARGEST.fetch_max(l.size(), Relaxed); System.alloc(l) }
    unsafe fn alloc_zeroed(&self, l: Layout) -> *mut u8 { LARGEST.fetch_max(l.size(), Relaxed); System.alloc_zeroed(l) }
    unsafe fn realloc(&self, p: *mut u8, l: Layout, n: usize) -> *mut u8 { LARGEST.fetch_max(n, Relaxed); System.realloc(p, l, n) }
    unsafe fn dealloc(&self, p: *mut u8, l: Layout) { System.dealloc(p, l) }
}
#[global_allocator]
static ALLOC: Watch = Watch;

/// a .raw file: "w h ch depth\n" then little-endian samples
fn read_raw(p: &Path) -> (usize, usize, usize, usize, Vec<u8>) {
    let d = std::fs::read(p).unwrap();
    let nl = d.iter().position(|&b| b == b'\n').unwrap();
    let v: Vec<usize> = std::str::from_utf8(&d[..nl]).unwrap().split(' ').map(|x| x.parse().unwrap()).collect();
    (v[0], v[1], v[2], v[3], d[nl + 1..].to_vec())
}

fn write_raw(p: &Path, w: usize, h: usize, ch: usize, depth: usize, px: &[u8]) {
    let mut d = format!("{w} {h} {ch} {depth}\n").into_bytes();
    d.extend_from_slice(px);
    std::fs::write(p, d).unwrap();
}

fn check_png(data: &[u8], raw: &Path) -> Result<(), String> {
    let (w, h, ch, depth, px) = read_raw(raw);
    let got = png_decode(data).map_err(|e| e.0)?;
    if (got.w, got.h, got.ch) != (w, h, ch) { return Err(format!("is {}x{}x{}, want {w}x{h}x{ch}", got.w, got.h, got.ch)); }
    let wide = png_decode16(data).map_err(|e| e.0)?;
    if depth == 16 {
        let want: Vec<u16> = px.chunks(2).map(|p| u16::from_le_bytes([p[0], p[1]])).collect();
        if wide.px != want { return Err("16-bit pixels differ".into()); }
        if got.px.iter().zip(&want).any(|(&a, &b)| a as u32 != (b as u32 + 128) / 257) { return Err("8-bit view is not the rounded 16-bit one".into()); }
    } else if got.px != px || wide.px.iter().zip(&px).any(|(&a, &b)| a != b as u16 * 257) {
        return Err("pixels differ".into());
    }
    Ok(())
}

fn check_jpeg(data: &[u8], raw: &Path) -> Result<(), String> {
    let (w, h, ch, _, px) = read_raw(raw);
    let got = jpeg_decode(data).map_err(|e| e.0)?;
    if (got.w, got.h, got.ch) != (w, h, ch) { return Err(format!("is {}x{}x{}, want {w}x{h}x{ch}", got.w, got.h, got.ch)); }
    let worst = got.px.iter().zip(&px).map(|(&a, &b)| a.abs_diff(b)).max().unwrap();
    let mean = got.px.iter().zip(&px).map(|(&a, &b)| a.abs_diff(b) as f64).sum::<f64>() / px.len() as f64;
    // the IDCT and colour rounding differ from libjpeg's integer ones; anything past that is a bug
    if worst > 6 || mean > 1.0 { return Err(format!("is {worst} levels (mean {mean:.2}) from libjpeg")); }
    Ok(())
}

fn picture(w: usize, h: usize, ch: usize, kind: usize) -> Image {
    let mut s = 0x2545_f491_4f6c_dd1du64;
    let px = (0..w * h * ch).map(|i| {
        let (x, y, c) = (i / ch % w, i / ch / w, i % ch);
        s ^= s << 13; s ^= s >> 7; s ^= s << 17;
        match kind {
            0 => (s >> 32) as u8,
            1 => (40 + c * 60) as u8,
            2 => (x * 3 + y * 2 + c * 50) as u8,
            _ => (110.0 + 70.0 * (x as f32 / 9.0 + c as f32).sin() * (y as f32 / 7.0).cos() + (s >> 61) as f32) as u8,
        }
    }).collect();
    Image { w, h, ch, px }
}

/// writes k_* files with what a reader must get back from them
fn encode(dir: &Path) {
    let mut n = 0;
    for (w, h) in [(1, 1), (7, 5), (33, 17), (2, 41), (129, 70)] {
        for ch in 1..=4 {
            n += 1;
            let a = picture(w, h, ch, n % 4);
            let name = |ext: &str| dir.join(format!("k_{n}.{ext}"));
            std::fs::write(name("png"), png_encode_level(&a, [0, 1, 6, 9][(n / 4 + n) % 4])).unwrap();
            write_raw(&name("raw"), w, h, ch, 8, &a.px);
            let b = Image16 { w, h, ch, px: a.px.iter().map(|&v| v as u16 * 251 + n as u16).collect() };
            std::fs::write(dir.join(format!("k_w{n}.png")), png_encode16(&b)).unwrap();
            write_raw(&dir.join(format!("k_w{n}.raw")), w, h, ch, 16, &b.px.iter().flat_map(|v| v.to_le_bytes()).collect::<Vec<_>>());
            let opts = JpegOpts { quality: [1.0, 40.0, 75.0, 92.0, 100.0][n % 5], chroma420: n % 2 == 0, restart: [0, 0, 1, 7][(n / 2) % 4] };
            let j = jpeg_encode_opts(&a, &opts);
            let back = jpeg_decode(&j).unwrap();
            std::fs::write(dir.join(format!("k_j{n}.jpg")), j).unwrap();
            write_raw(&dir.join(format!("k_j{n}.raw")), w, h, back.ch, 8, &back.px);
        }
    }
    let datas = [vec![], vec![9], picture(300, 300, 3, 0).px, picture(700, 500, 1, 3).px, vec![0; 700_000], b"kiln ".repeat(70_000)];
    for (i, d) in datas.iter().enumerate() {
        for level in if i < 3 { &[6][..] } else { &[0, 1, 3, 6, 9][..] } {
            std::fs::write(dir.join(format!("k_z{i}_{level}.zz")), zlib_level(d, *level)).unwrap();
            std::fs::write(dir.join(format!("k_z{i}_{level}.bin")), d).unwrap();
        }
    }
}

/// resize and ssim results, for numpy and Pillow to recompute
fn metrics(dir: &Path) {
    let floats = |v: &[f32]| v.iter().flat_map(|x| x.to_le_bytes()).collect::<Vec<u8>>();
    let filters = [("NEAREST", Filter::Nearest), ("BOX", Filter::Box), ("BILINEAR", Filter::Triangle), ("BICUBIC", Filter::CatmullRom), ("LANCZOS", Filter::Lanczos3)];
    // all sizes odd: no sample then falls exactly on a kernel edge, where either side is a fair answer
    for (i, (w, h, ow, oh)) in [(63, 47, 23, 17), (31, 29, 97, 61), (91, 71, 31, 35), (51, 1, 17, 1)].into_iter().enumerate() {
        let a = to_f32(&picture(w, h, 1, [0, 3, 2, 0][i]), false);
        for (name, f) in filters {
            let mut d = format!("{w} {h} {ow} {oh} {name}\n").into_bytes();
            d.extend(floats(&a.px));
            d.extend(floats(&resize(&a, ow, oh, f).px));
            std::fs::write(dir.join(format!("k_{i}{name}.resize")), d).unwrap();
        }
    }
    for (i, (w, h, ch)) in [(40, 33, 3), (11, 11, 1), (7, 90, 2), (100, 75, 4)].into_iter().enumerate() {
        let (a, mut b) = (picture(w, h, ch, 3), picture(w, h, ch, 3));
        b.px.iter_mut().enumerate().for_each(|(k, v)| *v = v.saturating_add((k * 7 % 23) as u8));
        let mut d = format!("{w} {h} {ch} {}\n", ssim(&a, &b).unwrap()).into_bytes();
        d.extend(&a.px);
        d.extend(&b.px);
        std::fs::write(dir.join(format!("k_{i}.ssim")), d).unwrap();
    }
}

/// every decoder on the same bytes: each may refuse, none may panic
fn feed(d: &[u8]) {
    let _ = png_decode(d);
    let _ = png_decode16(d);
    let _ = jpeg_decode(d);
    let _ = jpeg_orientation(d);
    let _ = unzlib_max(d, 1 << 22);
    let _ = inflate_max(d, 1 << 22);
}

/// recomputes chunk CRCs so that mutations reach the parser behind them
fn fix_crcs(d: &mut [u8]) {
    let mut i = 8;
    while i + 12 <= d.len() {
        let n = u32::from_be_bytes(d[i..i + 4].try_into().unwrap()) as usize;
        if n > d.len() - i - 12 { break; }
        let crc = crc32(&d[i + 4..i + 8 + n]);
        d[i + 8 + n..i + 12 + n].copy_from_slice(&crc.to_be_bytes());
        i += n + 12;
    }
}

fn fuzz(corpus: &[Vec<u8>], rounds: usize) {
    let mut s = 0x9e37_79b9_7f4a_7c15u64;
    let mut rnd = move |n: usize| { s ^= s << 13; s ^= s >> 7; s ^= s << 17; (s >> 16) as usize % n };
    LARGEST.store(0, Relaxed);
    for r in 0..rounds {
        let mut d = corpus[r % corpus.len()].clone();
        if d.is_empty() { continue; }
        for _ in 0..1 + rnd(4) {
            // half the edits land in the first bytes, where headers and tables are
            let at = if rnd(2) == 0 { rnd(d.len().min(200)) } else { rnd(d.len()) };
            match rnd(6) {
                0 => d[at] ^= 1 << rnd(8),
                1 => d[at] = [0, 1, 0x7f, 0x80, 0xfe, 0xff][rnd(6)],
                2 => for k in at..d.len().min(at + 4) { d[k] = 0xff; },
                3 => d.truncate(at.max(1)),
                4 => { let n = rnd(64).min(d.len() - at); let part = d[at..at + n].to_vec(); d.splice(at..at, part); }
                _ => { let n = rnd(64).min(d.len() - at); d.drain(at..at + n); if d.is_empty() { d.push(0); } }
            }
        }
        if d.starts_with(b"\x89PNG") && r % 4 != 0 { fix_crcs(&mut d); }
        if let Err(e) = std::panic::catch_unwind(|| feed(&d)) {
            let p = std::env::temp_dir().join("kiln-img-fuzz-crash.bin");
            std::fs::write(&p, &d).unwrap();
            panic!("round {r} panicked, input saved to {}: {:?}", p.display(), e.downcast_ref::<String>());
        }
    }
    let big = LARGEST.load(Relaxed);
    assert!(big <= 96 << 20, "a mutated file of a few KB made a decoder allocate {} MB at once", big >> 20);
}

fn python(args: &[&str]) -> Option<std::process::Output> {
    Command::new("python").args(["-X", "utf8"]).args(args).output().ok()
}

#[test]
fn pillow_zlib_and_fuzz() {
    let dir = std::env::temp_dir().join(format!("kiln-img-oracle-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let script = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/oracle.py");
    let at = dir.to_str().unwrap();
    let have = python(&["-c", "import numpy, PIL"]).is_some_and(|o| o.status.success());
    let mut bad = vec![];
    if have {
        let o = python(&[script, "gen", at]).unwrap();
        assert!(o.status.success(), "{}", String::from_utf8_lossy(&o.stderr));
    } else {
        eprintln!("skipped: the Pillow/zlib cross-check needs python with numpy and Pillow");
    }
    encode(&dir);
    metrics(&dir);
    let mut corpus: Vec<Vec<u8>> = ["base420", "prog420", "rst420", "exif6", "cmyk"]
        .iter().map(|n| std::fs::read(format!("{}/tests/data/{n}.jpg", env!("CARGO_MANIFEST_DIR"))).unwrap()).collect();
    let mut names: Vec<_> = std::fs::read_dir(&dir).unwrap().map(|e| e.unwrap().path()).collect();
    names.sort();
    for p in &names {
        let ext = p.extension().and_then(|e| e.to_str()).unwrap_or("");
        if !["png", "jpg", "zz"].contains(&ext) { continue; }
        let data = std::fs::read(p).unwrap();
        let ours = p.file_name().unwrap().to_str().unwrap().starts_with("k_");
        let res = match ext {
            "png" => check_png(&data, &p.with_extension("raw")),
            "jpg" if !ours => check_jpeg(&data, &p.with_extension("raw")),
            "zz" => {
                let want = std::fs::read(p.with_extension("bin")).unwrap();
                if unzlib(&data).is_ok_and(|g| g == want) && inflate(&data[2..]).is_ok_and(|g| g == want) { Ok(()) } else { Err("inflates to something else".into()) }
            }
            _ => Ok(()),
        };
        if let Err(e) = res { bad.push(format!("{}: {e}", p.file_name().unwrap().to_string_lossy())); }
        if data.len() < 6000 { corpus.push(data); }
    }
    assert!(bad.is_empty(), "kiln misreads {} files:\n{}", bad.len(), bad[..bad.len().min(25)].join("\n"));
    if have {
        let o = python(&[script, "check", at]).unwrap();
        assert!(o.status.success(), "{}", String::from_utf8_lossy(&o.stderr));
    }
    fuzz(&corpus, 40_000);
    std::fs::remove_dir_all(&dir).unwrap();
}
