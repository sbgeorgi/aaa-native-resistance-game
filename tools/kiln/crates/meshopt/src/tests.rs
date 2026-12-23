//! Golden bytes come from the meshoptimizer 0.22 encoder (v1 streams from 0.25) fed the same inputs.
use super::*;
use base::{v3, Dom, Mesh};

const V0: &[u8] = &[
    160, 5, 42, 170, 170, 170, 170, 0, 0, 0, 5, 0, 128, 128, 128, 128, 0, 0, 0, 0, 5, 25, 153, 153, 153, 153, 0, 0, 0, 7, 0, 14, 42, 70, 98, 126,
    154, 182, 210, 238, 245, 217, 189, 161, 133, 105, 255, 0, 0, 0, 77, 49, 21, 6, 0, 1, 0, 0, 60, 0, 174, 173, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 200, 0, 0, 0, 3, 128,
];
const V1: &[u8] = &[
    161, 101, 139, 5, 42, 170, 170, 170, 170, 0, 0, 0, 1, 0, 128, 128, 128, 1, 0, 2, 5, 25, 153, 153, 153, 153, 0, 0, 0, 0, 14, 42, 70, 98, 126,
    154, 182, 210, 238, 245, 217, 189, 161, 133, 105, 77, 49, 21, 6, 1, 0, 6, 174, 173, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 200, 0, 0,
    0, 3, 128, 0, 0,
];
const V1F: &[u8] = &[
    161, 159, 159, 0, 117, 119, 117, 119, 117, 117, 119, 117, 119, 117, 117, 119, 117, 117, 119, 117, 119, 117, 117, 0, 64, 66, 66, 66, 64, 66, 66,
    66, 64, 66, 66, 66, 64, 66, 66, 66, 66, 64, 66, 0, 0, 1, 2, 1, 0, 2, 0, 117, 119, 117, 119, 117, 117, 119, 117, 119, 117, 117, 119, 117, 117,
    119, 117, 119, 117, 117, 0, 64, 66, 66, 66, 64, 66, 66, 66, 64, 66, 66, 66, 64, 66, 66, 66, 66, 64, 66, 0, 0, 1, 2, 1, 0, 2, 0, 0, 0, 0, 0, 0,
    0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 128, 63, 0, 0, 128, 63, 0, 0,
];
const TRI: &[u8] = &[
    225, 240, 16, 240, 240, 16, 159, 254, 255, 224, 197, 8, 0, 243, 199, 197, 8, 1, 0, 118, 135, 86, 103, 120, 169, 134, 101, 137, 104, 152, 1,
    105, 0, 0,
];
const SEQ: &[u8] = &[209, 0, 4, 4, 0, 2, 8, 4, 4, 4, 4, 4, 4, 0, 2, 8, 26, 6, 193, 139, 17, 2, 4, 4, 40, 2, 42, 0, 0, 0, 0];
const IDX: [u32; 24] = [0, 1, 2, 2, 1, 3, 4, 5, 6, 7, 8, 9, 9, 8, 10, 3, 1, 70000, 0, 1, 2, 12, 11, 0];

fn elements() -> Vec<u8> {
    (0..20u32).flat_map(|i| [i as u8, (i >> 2) as u8, 200, if i % 2 == 1 { 255 } else { 0 }, (i * i * 7) as u8, 0, if i == 9 { 90 } else { 3 }, 128]).collect()
}

fn random(n: usize, mut seed: u32) -> Vec<u8> {
    (0..n)
        .map(|_| {
            seed ^= seed << 13;
            seed ^= seed >> 17;
            seed ^= seed << 5;
            (seed >> 11) as u8
        })
        .collect()
}

/// each triangle equals the original up to rotation
fn same_triangles(a: &[u32], b: &[u32]) -> bool {
    a.len() == b.len() && a.chunks(3).zip(b.chunks(3)).all(|(a, b)| (0..3).any(|r| (0..3).all(|k| a[(k + r) % 3] == b[k])))
}

fn grid(w: u32, h: u32) -> Vec<u32> {
    (0..w * h)
        .flat_map(|q| {
            let a = q % w + q / w * (w + 1);
            [a, a + 1, a + w + 2, a, a + w + 2, a + w + 1]
        })
        .collect()
}

#[test]
fn vertex_matches_reference() {
    let v = elements();
    assert_eq!(encode_vertex(&v, 8), V0);
    assert_eq!(decode_vertex(V0, 20, 8).unwrap(), v);
    assert_eq!(decode_vertex(V1, 20, 8).unwrap(), v);
    let floats: Vec<u8> = (0..40).flat_map(|i| ((1.0 + (i >> 1) as f64 * 0.001) as f32).to_le_bytes()).collect();
    assert_eq!(decode_vertex(V1F, 20, 8).unwrap(), floats);
}

#[test]
fn vertex_round_trips() {
    for stride in [4, 12, 16, 64, 256] {
        for count in [0, 1, 15, 16, 17, 255, 256, 257, 700] {
            let noise = random(count * stride, 9);
            let smooth: Vec<u8> = (0..count * stride).map(|i| (i / stride / 3 + i % stride) as u8).collect();
            for data in [noise, smooth] {
                assert_eq!(decode_vertex(&encode_vertex(&data, stride), count, stride).unwrap(), data, "{count} x {stride}");
            }
        }
    }
}

#[test]
fn index_matches_reference() {
    assert_eq!(encode_index(&IDX), TRI);
    assert!(same_triangles(&decode_index(TRI, 24).unwrap(), &IDX));
    assert_eq!(encode_index_sequence(&IDX), SEQ);
    assert_eq!(decode_index_sequence(SEQ, 24).unwrap(), IDX);
}

#[test]
fn index_round_trips() {
    let soup: Vec<u32> = random(3000, 3).chunks(2).map(|c| u32::from_le_bytes([c[0], c[1] & 3, 0, 0])).collect();
    let twice = [grid(5, 5), grid(5, 5)].concat(); // restarts the "next" counter
    for idx in [vec![], soup, twice, grid(60, 40), vec![7, 7, 7, u32::MAX, 0, 1 << 31]] {
        assert!(same_triangles(&decode_index(&encode_index(&idx), idx.len()).unwrap(), &idx));
    }
    let mut old = TRI.to_vec();
    old[0] = 0xe0; // the reference decodes this one to the same list
    assert_eq!(decode_index(&old, 24).unwrap(), IDX);
}

/// expected bytes from meshoptimizer's JS reference decoder
#[test]
fn v1_delta_modes_and_rotations() {
    let stream = [
        161, 255, 255, 255, 122, 175, 160, 234, 211, 98, 152, 56, 120, 76, 190, 223, 66, 103, 11, 252, 93, 114, 74, 130, 239, 65, 204, 109, 213, 37,
        153, 65, 32, 195, 105, 71, 77, 34, 165, 6, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 23, 46, 69, 92, 115, 138, 161, 184, 207, 230, 253, 16, 241, 114,
    ];
    let want = [
        61, 140, 122, 107, 125, 241, 47, 194, 59, 29, 162, 87, 229, 34, 150, 202, 201, 194, 112, 40, 123, 147, 232, 28, 53, 83, 210, 90, 195, 137,
        120, 241, 252, 8, 228, 46,
    ];
    assert_eq!(decode_vertex(&stream, 3, 12).unwrap(), want);
}

/// inputs where rounding half away from zero differs from three.js's decoder
#[test]
fn filters_round_like_the_js_decoder() {
    let bytes = |v: [i16; 12]| -> Vec<u8> { v.iter().flat_map(|x| x.to_le_bytes()).collect() };
    let mut q = bytes([-7, 0, 7, 4, -1648, -1580, -1350, 2046, -1432, 1027, -113, 2046]);
    decode_filter_quat(&mut q).unwrap();
    assert_eq!(q, bytes([8, -23170, 0, 23170, -17884, -15280, 13130, -18654, 11624, -1279, 25965, -16209]));
    let mut o = bytes([-26, 135, 511, 661, 1958, -1701, 2047, 710, 12269, 8995, 32767, 1499]);
    decode_filter_oct(&mut o, 8).unwrap();
    assert_eq!(o, bytes([-2266, 11764, 30498, 661, 6866, -1766, -31991, 710, 21079, 15454, 19763, 1499]));
}

/// the encoder empties its vertex cache at a restart and the decoder does not: index u32::MAX once matched the hole
#[test]
fn no_index_value_survives_a_restart() {
    let idx = [0, 1, 2, u32::MAX, 5, 6, 0, 1, 2, 7, u32::MAX, 8, u32::MAX, u32::MAX, 9];
    assert!(same_triangles(&decode_index(&encode_index(&idx), idx.len()).unwrap(), &idx));
}

/// flipped bits and cuts in good streams reach far deeper than noise does
#[test]
fn damaged_streams_do_not_panic() {
    let rounds = std::env::var("KILN_FUZZ_ROUNDS").ok().and_then(|v| v.parse().ok()).unwrap_or(4000);
    let idx: Vec<u32> = (0..300).map(|i| (i / 3 + i * 7 % 5) % 90).collect();
    let good = [encode_index(&idx), encode_index_sequence(&idx), encode_vertex(&elements(), 8), V1.to_vec(), V1F.to_vec()];
    let noise = random(rounds * 16, 77);
    for (round, n) in noise.chunks_exact(16).enumerate() {
        let mut s = good[round % good.len()].clone();
        for c in n.chunks_exact(3).take(1 + n[15] as usize % 4) {
            let at = u16::from_le_bytes([c[0], c[1]]) as usize % s.len();
            s[at] ^= c[2];
        }
        if n[12] % 8 == 0 {
            s.truncate(n[13] as usize % (s.len() + 1));
        }
        let count = [20, 24, 300, u16::from_le_bytes([n[13], n[14]]) as usize][n[12] as usize / 8 % 4];
        let stride = [8, 4, 256][n[14] as usize % 3];
        let _ = decode_vertex(&s, count, stride);
        let _ = decode_index(&s, count - count % 3);
        let _ = decode_index_sequence(&s, count);
    }
}

#[test]
fn garbage_is_an_error_not_a_panic() {
    let v = encode_vertex(&elements(), 8);
    let i = encode_index(&IDX);
    let s = encode_index_sequence(&IDX);
    for n in 0..v.len().max(V1.len()) {
        assert!(decode_vertex(&v[..n.min(v.len() - 1)], 20, 8).is_err());
        assert!(decode_vertex(&V1[..n.min(V1.len() - 1)], 20, 8).is_err());
    }
    assert!((0..i.len()).all(|n| decode_index(&i[..n], 24).is_err()));
    assert!((0..s.len()).all(|n| decode_index_sequence(&s[..n], 24).is_err()));
    for seed in 1..400 {
        let mut junk = random(seed as usize % 300, seed);
        let header = [0xa0, 0xa1, 0xe1, 0xe0, 0xd1][seed as usize % 5];
        if let Some(h) = junk.first_mut() {
            *h = header;
        }
        let _ = decode_vertex(&junk, 20, 16);
        let _ = decode_index(&junk, 3 * (seed as usize % 60));
        let _ = decode_index_sequence(&junk, seed as usize % 200);
    }
    for count in [usize::MAX, u32::MAX as usize, 1 << 24] {
        assert!(decode_vertex(&v, count, 8).is_err());
        assert!(decode_vertex(V1, count, 8).is_err());
        assert!(decode_index(&i, count - count % 3).is_err());
        assert!(decode_index_sequence(&s, count).is_err());
    }
    assert!(decode_vertex(&v, 20, 6).is_err());
    assert!(decode_vertex(&v, 19, 8).is_err() || decode_vertex(&v, 19, 8).unwrap().len() == 152);
    assert!(optimize_cache(&[0, 1, 9], 3).is_err());
    assert!(optimize_fetch(&mut [0, 1], 3).is_err());
}

#[test]
fn filters() {
    let normals = [v3(0.0, 0.0, 1.0), v3(0.0, 0.0, -1.0), v3(1.0, 0.0, 0.0), v3(-0.5, 0.7, -0.51).norm(), v3(0.3, -0.2, 0.9).norm()];
    let mut wide: Vec<u8> = normals.iter().flat_map(|&n| encode_oct(n, 16).into_iter().chain([-7]).flat_map(i16::to_le_bytes)).collect();
    decode_filter_oct(&mut wide, 8).unwrap();
    let mut narrow: Vec<u8> = normals.iter().flat_map(|&n| encode_oct(n, 8).map(|x| x as u8).into_iter().chain([9])).collect();
    decode_filter_oct(&mut narrow, 4).unwrap();
    for (k, n) in normals.iter().enumerate() {
        let w: [f32; 3] = std::array::from_fn(|c| from_snorm16(i16::from_le_bytes([wide[k * 8 + c * 2], wide[k * 8 + c * 2 + 1]])));
        let b: [f32; 3] = std::array::from_fn(|c| from_snorm8(narrow[k * 4 + c] as i8));
        assert!((0..3).all(|c| (w[c] - n[c]).abs() < 2e-4 && (b[c] - n[c]).abs() < 0.02), "{n:?} {w:?} {b:?}");
        assert_eq!(wide[k * 8 + 6..k * 8 + 8], (-7i16).to_le_bytes());
        assert_eq!(narrow[k * 4 + 3], 9);
    }
    // identity rotation: three zero components, the dropped one is w (index 3)
    let mut q: Vec<u8> = [0i16, 0, 0, 2047 << 2 | 3].iter().flat_map(|x| x.to_le_bytes()).collect();
    decode_filter_quat(&mut q).unwrap();
    assert_eq!(q, [0, 0, 0, 0, 0, 0, 0xff, 0x7f]);
    let mut e: Vec<u8> = [(-2i32 << 24) | 5, (3 << 24) | 0x00ff_ffff].iter().flat_map(|x| x.to_le_bytes()).collect();
    decode_filter_exp(&mut e).unwrap();
    assert_eq!(e, [1.25f32.to_le_bytes(), (-8.0f32).to_le_bytes()].concat());
    assert!(decode_filter_oct(&mut q, 12).is_err() && decode_filter_exp(&mut [0; 5]).is_err());
}

#[test]
fn order_shrinks_and_keeps_the_mesh() {
    let (w, h) = (80, 60);
    let mut tri: Vec<[u32; 3]> = grid(w, h).chunks(3).map(|t| [t[0], t[1], t[2]]).collect();
    let r = random(tri.len() * 4, 5);
    for i in (1..tri.len()).rev() {
        tri.swap(i, u32::from_le_bytes(r[i * 4..i * 4 + 4].try_into().unwrap()) as usize % (i + 1));
    }
    // one unused vertex at the end
    let pos = (0..(w + 1) * (h + 1) + 1).map(|i| v3((i % (w + 1)) as f32, (i / (w + 1)) as f32, 0.0)).collect();
    let mut m = Mesh::new(pos, tri);
    m.set("id", Dom::Vert, 3, m.pos.iter().flat_map(|p| [p.x, p.y, p.z]).collect());
    m.set("uv", Dom::Corner, 3, (0..m.tri.len()).flat_map(|f| m.corners(f)).flat_map(|p| [p.x, p.y, p.z]).collect());
    m.set("mat", Dom::Face, 1, (0..m.tri.len()).map(|f| m.corners(f)[0].x).collect());
    let faces = |m: &Mesh| {
        let mut f: Vec<String> = (0..m.tri.len()).map(|f| format!("{:?}", m.corners(f))).collect();
        f.sort();
        f
    };
    let size = |m: &Mesh| encode_index(m.tri.as_flattened()).len();
    let (before, was) = (faces(&m), size(&m));
    optimize_mesh(&mut m).unwrap();
    assert_eq!(faces(&m), before);
    assert_eq!(m.pos.len(), ((w + 1) * (h + 1)) as usize);
    for f in 0..m.tri.len() {
        let c = m.corners(f);
        assert_eq!(m.attr("uv").unwrap().data[f * 9..f * 9 + 9], c.map(|p| [p.x, p.y, p.z]).concat());
        assert_eq!(m.attr("mat").unwrap().data[f], c[0].x);
    }
    assert!(m.pos.iter().zip(m.attr("id").unwrap().data.chunks(3)).all(|(p, a)| [p.x, p.y, p.z] == a));
    // about one byte a triangle once ordered
    assert!(size(&m) * 3 < was && size(&m) < m.tri.len() * 5 / 4, "{} from {was}", size(&m));
}

#[test]
fn huge_fans_do_not_stall() {
    let n = 100_000;
    let idx: Vec<u32> = (0..n).flat_map(|i| [0, 1 + i, 1 + (i + 1) % n]).collect();
    let out = optimize_cache(&idx, n as usize + 1).unwrap();
    assert_eq!(out.len(), idx.len());
    assert!(encode_index(&out).len() < n as usize * 2);
}

#[test]
fn quantisation_clamps() {
    assert_eq!((snorm8(-2.0), snorm8(1.0), snorm16(-1.0), unorm8(0.5), unorm16(7.0)), (-127, 127, -32767, 128, 65535));
    assert_eq!((snorm8(f32::NAN), unorm16(f32::NAN), from_snorm8(-128), from_snorm16(-32768)), (0, 0, -1.0, -1.0));
}
