//! Differential tests against a JavaScript meshoptimizer build. Each part needs `node` and skips with a note without
//! its variable:
//! - `KILN_MESHOPT_DECODER`: a `meshopt_decoder.module.js` (from the meshoptimizer package or three.js);
//! - `KILN_MESHOPT_ENCODER`: a `meshopt_encoder.module.js` (0.23+ also covers codec v1);
//! - `KILN_GLB_DIR`: a folder of meshopt-compressed `.glb` files, any producer;
//! - `KILN_ORACLE_FULL=1`: every stride and counts up to 70000 (run in release).
use meshopt::*;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::Command;

fn var(name: &str) -> Option<String> {
    std::env::var(name).ok().filter(|v| !v.is_empty())
}

fn decoder() -> Option<String> {
    let Some(d) = var("KILN_MESHOPT_DECODER") else {
        println!("skipped: set KILN_MESHOPT_DECODER to a meshopt_decoder.module.js");
        return None;
    };
    if Command::new("node").arg("--version").output().is_err() {
        println!("skipped: node is not on PATH");
        return None;
    }
    Some(d)
}

fn node(args: &[&str]) {
    let script = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/oracle.mjs");
    let out = Command::new("node").arg(script).args(args).output().expect("cannot run node");
    let text = [out.stdout, out.stderr].concat();
    println!("{}", String::from_utf8_lossy(&text));
    assert!(out.status.success(), "oracle.mjs failed:\n{}", String::from_utf8_lossy(&text));
}

fn scratch(name: &str) -> PathBuf {
    std::env::temp_dir().join(format!("kiln-meshopt-{}-{name}.bin", std::process::id()))
}

struct Records(Vec<u8>);
impl Records {
    fn add(&mut self, mode: u8, filter: u8, stride: usize, count: usize, enc: &[u8], want: &[u8]) {
        assert_eq!(want.len(), count * stride);
        self.0.extend_from_slice(&[mode, filter]);
        self.0.extend_from_slice(&(stride as u16).to_le_bytes());
        self.0.extend_from_slice(&(count as u32).to_le_bytes());
        self.0.extend_from_slice(&(enc.len() as u32).to_le_bytes());
        self.0.extend_from_slice(enc);
        self.0.extend_from_slice(want);
    }

    /// triangle and index-sequence streams of one list, at both index widths where it fits
    fn indices(&mut self, idx: &[u32]) {
        let tri = (idx.len() % 3 == 0).then(|| {
            let enc = encode_index(idx);
            let dec = decode_index(&enc, idx.len()).unwrap();
            let same = idx.chunks(3).zip(dec.chunks(3)).all(|(a, b)| (0..3).any(|r| (0..3).all(|k| a[(k + r) % 3] == b[k])));
            assert!(same, "triangle round trip: {idx:?} came back as {dec:?}");
            (enc, dec)
        });
        let seq = idx.iter().all(|&i| i < 1 << 30).then(|| encode_index_sequence(idx));
        if let Some(s) = &seq {
            assert_eq!(decode_index_sequence(s, idx.len()).unwrap(), idx);
        }
        let narrow = idx.iter().all(|&i| i <= u16::MAX as u32);
        for stride in [2usize, 4] {
            if stride == 2 && !narrow {
                continue;
            }
            let bytes = |v: &[u32]| -> Vec<u8> { v.iter().flat_map(|i| i.to_le_bytes()[..stride].to_vec()).collect() };
            if let Some((enc, dec)) = &tri {
                self.add(1, 0, stride, idx.len(), enc, &bytes(dec));
            }
            if let Some(enc) = &seq {
                self.add(2, 0, stride, idx.len(), enc, &bytes(idx));
            }
        }
    }

    fn check(&mut self, decoder: &str, name: &str) {
        let path = scratch(name);
        std::fs::write(&path, &self.0).unwrap();
        self.0.clear();
        node(&["check", decoder, path.to_str().unwrap()]);
        std::fs::remove_file(path).unwrap();
    }
}

struct Rng(u32);
impl Rng {
    fn next(&mut self) -> u32 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 17;
        self.0 ^= self.0 << 5;
        self.0
    }
}

/// noise, slow ramps, mostly zero, and narrow deltas: together they reach every group width
fn elements(count: usize, stride: usize, kind: usize, rng: &mut Rng) -> Vec<u8> {
    (0..count * stride)
        .map(|i| {
            let (k, e) = (i % stride, i / stride);
            (match kind {
                0 => rng.next() as usize,
                1 => (e >> (k % 5)) + k,
                2 => {
                    if rng.next() % 29 == 0 {
                        rng.next() as usize
                    } else {
                        0
                    }
                }
                _ => (e * 3 + rng.next() as usize % if k % 2 == 1 { 4 } else { 16 }) >> (k % 3),
            }) as u8
        })
        .collect()
}

#[test]
fn js_decodes_kiln_vertex_streams() {
    let Some(d) = decoder() else { return };
    let full = var("KILN_ORACLE_FULL").is_some();
    let strides: Vec<usize> = if full { (1..=64).map(|i| i * 4).collect() } else { vec![4, 8, 12, 16, 64, 252, 256] };
    let mut counts = vec![0, 1, 2, 15, 16, 17, 31, 33, 255, 256, 257, 511, 1001];
    if full {
        counts.extend([3, 5, 127, 4097, 8191, 8193, 65535, 65537, 70000]);
    }
    let (mut r, mut rng) = (Records(Vec::new()), Rng(5));
    for stride in strides {
        for (n, &count) in counts.iter().enumerate() {
            let data = elements(count, stride, (n + stride / 4) % 4, &mut rng);
            let enc = encode_vertex(&data, stride);
            assert_eq!(decode_vertex(&enc, count, stride).unwrap(), data, "{count} x {stride}");
            r.add(0, 0, stride, count, &enc, &data);
        }
        r.check(&d, "vertex");
    }
    if full {
        // every count across several blocks
        for count in 0..=1100 {
            for stride in [4, 36, 256] {
                let data = elements(count, stride, count % 4, &mut rng);
                r.add(0, 0, stride, count, &encode_vertex(&data, stride), &data);
            }
        }
        r.check(&d, "vertex-counts");
    }
}

#[test]
fn js_decodes_kiln_index_streams() {
    let Some(d) = decoder() else { return };
    let full = var("KILN_ORACLE_FULL").is_some();
    let (mut r, mut rng) = (Records(Vec::new()), Rng(11));
    let grid = |w: u32, h: u32| -> Vec<u32> {
        (0..w * h).flat_map(|q| {
            let a = q % w + q / w * (w + 1);
            [a, a + 1, a + w + 2, a, a + w + 2, a + w + 1]
        }).collect()
    };
    r.indices(&[]);
    r.indices(&[0, 0, 0, 1, 1, 2, 3, 3, 3, 0, 1, 2, 0, 1, 2]); // degenerate triangles and a restart
    r.indices(&grid(200, 120));
    r.indices(&[grid(9, 9), grid(3, 3), grid(9, 9)].concat());
    r.indices(&optimize_cache(&grid(100, 100), 101 * 101).unwrap());
    // the "no index" value of the caches, used as a real index after a restart
    r.indices(&[0, 1, 2, u32::MAX, 5, 6, 0, 1, 2, 7, u32::MAX, 8, u32::MAX, u32::MAX, 9]);
    r.indices(&[(1 << 30) - 1, 0, (1 << 30) - 1, 29, 59, 30, 90, 0, 1]);
    for round in 0..if full { 1500 } else { 120 } {
        let n = rng.next() as usize % 900;
        let range = [1, 3, 9, 40, 2000, 100_000, u32::MAX][round % 7];
        let strip = round % 2 == 0;
        let idx: Vec<u32> = (0..n).map(|i| if strip { (i as u32 / 3).wrapping_add(rng.next() % 4) % range } else { rng.next() % range }).collect();
        r.indices(&idx[..n - if round % 5 == 0 { 0 } else { n % 3 }]);
    }
    if full {
        r.indices(&(0..70_002).map(|_| rng.next() % 70_000).collect::<Vec<u32>>());
        r.indices(&(0..69_999).map(|i| i / 2).collect::<Vec<u32>>());
    }
    r.check(&d, "index");
}

#[test]
fn js_filters_like_kiln() {
    let Some(d) = decoder() else { return };
    let (mut r, mut rng) = (Records(Vec::new()), Rng(3));
    let mut filtered = |filter: u8, stride: usize, data: Vec<u8>| {
        let count = data.len() / stride;
        let mut want = data.clone();
        match filter {
            1 => decode_filter_oct(&mut want, stride),
            2 => decode_filter_quat(&mut want),
            _ => decode_filter_exp(&mut want),
        }
        .unwrap();
        r.add(0, filter, stride, count, &encode_vertex(&data, stride), &want);
    };
    // every i8 octahedral input at every precision, so that each rounding tie is hit
    for bits in 2..=8u32 {
        let one = (1i32 << (bits - 1)) - 1;
        let data = (-one..=one).flat_map(|x| (-one..=one).flat_map(move |y| [x as u8, y as u8, one as u8, (x ^ y) as u8])).collect();
        filtered(1, 4, data);
    }
    // degenerate and out of range inputs: a damaged file must still give the same bytes
    filtered(1, 4, vec![0, 0, 0, 7, 127, 127, 127, 1, 128, 128, 1, 2, 0, 0, 128, 3]);
    filtered(2, 8, [[0i16, 0, 0, 0], [32767, -32768, 32767, -32768], [9, 9, 9, 1], [-5, 5, -5, -1]].concat().iter().flat_map(|v| v.to_le_bytes()).collect());
    let mut signed = |one: i32| (rng.next() % (2 * one as u32 + 1)) as i32 - one;
    for bits in [9u32, 12, 16] {
        let one = (1i32 << (bits - 1)) - 1;
        let data = (0..60_000).flat_map(|i| [signed(one), signed(one), one, i].map(|v| (v as i16).to_le_bytes()).concat()).collect();
        filtered(1, 8, data);
    }
    for bits in [4u32, 10, 16] {
        let one = (1i32 << (bits - 1)) - 1;
        let data = (0..60_000).flat_map(|i| [signed(one), signed(one), signed(one), (one & !3) | (i & 3)].map(|v| (v as i16).to_le_bytes()).concat()).collect();
        filtered(2, 8, data);
    }
    let data = (0..60_000).flat_map(|_| {
        let (e, m) = (signed(100), signed(0x7f_ffff));
        ((e << 24) | (m & 0xff_ffff)).to_le_bytes()
    }).collect();
    filtered(3, 4, data);
    r.check(&d, "filter");
}

/// The encoders rarely pick some v1 delta modes, so build streams by hand: literal blocks, every mode and rotation.
#[test]
fn js_decodes_v1_like_kiln() {
    let Some(d) = decoder() else { return };
    let (mut r, mut rng) = (Records(Vec::new()), Rng(21));
    for round in 0..48 {
        let stride = [4, 16, 64, 256][round % 4];
        let count = 1 + rng.next() as usize % 600;
        let block = ((8192 / stride) & !15).min(256);
        let mut enc = vec![0xa1];
        for start in (0..count).step_by(block) {
            enc.resize(enc.len() + stride / 4, 0xff);
            enc.extend((0..block.min(count - start) * stride).map(|_| rng.next() as u8));
        }
        enc.resize(enc.len() + (stride + stride / 4).max(24) - stride - stride / 4, 0);
        enc.extend((0..stride).map(|_| rng.next() as u8));
        enc.extend((0..stride / 4).map(|c| ((round / 4 + c) % 3) as u8 | ((round + c) as u8 % 16) << 4));
        let want = decode_vertex(&enc, count, stride).unwrap();
        r.add(0, 0, stride, count, &enc, &want);
    }
    r.check(&d, "v1");
}

/// Flip bytes in good streams: whatever kiln still accepts, the JS decoder must read the same way. This also covers
/// code paths the encoders never take, the 0xe0 index format among them.
#[test]
fn js_agrees_on_damaged_streams() {
    let Some(d) = decoder() else { return };
    let rounds = if var("KILN_ORACLE_FULL").is_some() { 60_000 } else { 6_000 };
    let (mut r, mut rng) = (Records(Vec::new()), Rng(17));
    let idx: Vec<u32> = (0..300).map(|i| (i / 3 + rng.next() % 4) % 90).collect();
    let data = elements(40, 12, 3, &mut rng);
    let good = [encode_index(&idx), encode_index_sequence(&idx), encode_vertex(&data, 12)];
    let mut accepted = [0; 3];
    for round in 0..rounds {
        let kind = round % 3;
        let mut enc = good[kind].clone();
        if kind == 0 && round % 2 == 0 {
            enc[0] = 0xe0;
        }
        for _ in 0..rng.next() % 4 {
            let at = 1 + rng.next() as usize % (enc.len() - 1);
            enc[at] ^= 1 << (rng.next() % 8);
        }
        let bytes = |v: Vec<u32>| v.iter().flat_map(|i| i.to_le_bytes()).collect();
        let out: Option<Vec<u8>> = match kind {
            0 => decode_index(&enc, 300).ok().map(bytes),
            1 => decode_index_sequence(&enc, 300).ok().map(bytes),
            _ => decode_vertex(&enc, 40, 12).ok(),
        };
        if let Some(want) = out {
            let (mode, stride, count) = [(1, 4, 300), (2, 4, 300), (0, 12, 40)][kind];
            r.add(mode, 0, stride, count, &enc, &want);
            accepted[kind] += 1;
        }
    }
    println!("damaged streams kiln accepted (triangle, sequence, vertex): {accepted:?} of {rounds}");
    r.check(&d, "damaged");
}

fn take(f: &mut impl Read, n: usize) -> Vec<u8> {
    let mut v = vec![0; n];
    f.read_exact(&mut v).unwrap();
    v
}

#[test]
fn kiln_decodes_js_streams() {
    let Some(d) = decoder() else { return };
    let (encoder, glbs) = (var("KILN_MESHOPT_ENCODER"), var("KILN_GLB_DIR"));
    if encoder.is_none() && glbs.is_none() {
        println!("skipped: set KILN_MESHOPT_ENCODER and/or KILN_GLB_DIR");
        return;
    }
    let path = scratch("from-js");
    node(&["make", &d, path.to_str().unwrap(), encoder.as_deref().unwrap_or(""), glbs.as_deref().unwrap_or("")]);
    let mut f = std::io::BufReader::new(std::fs::File::open(&path).unwrap());
    // per mode: streams, their bytes, kiln's bytes for the same content, identical streams
    let mut size = [[0u64; 4]; 3];
    let mut n = 0;
    let mut head = [0u8; 12];
    while f.read_exact(&mut head).is_ok() {
        let (mode, filter, stride) = (head[0] as usize, head[1], u16::from_le_bytes([head[2], head[3]]) as usize);
        let count = u32::from_le_bytes(head[4..8].try_into().unwrap()) as usize;
        let enc = take(&mut f, u32::from_le_bytes(head[8..].try_into().unwrap()) as usize);
        let want = take(&mut f, count * stride);
        n += 1;
        let at = format!("record {n}: mode {mode} filter {filter} {count} x {stride} header {:#04x}", enc[0]);
        let ours;
        let got = if mode == 0 {
            let mut out = decode_vertex(&enc, count, stride).unwrap_or_else(|e| panic!("{at}: {e}"));
            ours = encode_vertex(&out, stride);
            match filter {
                1 => decode_filter_oct(&mut out, stride).unwrap(),
                2 => decode_filter_quat(&mut out).unwrap(),
                3 => decode_filter_exp(&mut out).unwrap(),
                _ => {}
            }
            out
        } else {
            let idx = if mode == 1 { decode_index(&enc, count) } else { decode_index_sequence(&enc, count) };
            let idx = idx.unwrap_or_else(|e| panic!("{at}: {e}"));
            ours = if mode == 1 { encode_index(&idx) } else { encode_index_sequence(&idx) };
            idx.iter().flat_map(|i| i.to_le_bytes()[..stride].to_vec()).collect()
        };
        assert!(got == want, "{at}: differs from the JS decoder at byte {:?}", got.iter().zip(&want).position(|(a, b)| a != b));
        // codec v1 input is not comparable with our v0 output
        if enc[0] != 0xa1 {
            let s = &mut size[mode];
            *s = [s[0] + 1, s[1] + enc.len() as u64, s[2] + ours.len() as u64, s[3] + (ours == enc) as u64];
        }
    }
    std::fs::remove_file(path).unwrap();
    for (mode, [streams, theirs, ours, same]) in ["vertex", "triangle", "sequence"].into_iter().zip(size) {
        println!("{mode}: {streams} streams, {same} byte-identical when re-encoded, {theirs} bytes there, {ours} here");
    }
    println!("{n} JS streams decoded identically");
    std::io::stdout().flush().unwrap();
    assert!(n > 0, "no compressed streams found");
}
