//! What the VP8 encoder and decoder share: prediction, transforms, quantiser steps, loop filter (RFC 6386 sections 11 to 15).
use crate::tables::*;

pub const ZIGZAG: [usize; 16] = [0, 1, 4, 8, 5, 2, 3, 6, 9, 12, 13, 10, 7, 11, 14, 15];
/// coefficient position to probability band; entry 16 is only looked up, never used
pub const BAND: [usize; 17] = [0, 1, 2, 3, 6, 4, 5, 6, 6, 6, 6, 6, 6, 6, 6, 7, 0];
/// extra-bit probabilities of the token categories, and each category's smallest level
pub const CAT: [&[u8]; 6] = [&[159], &[165, 145], &[173, 148, 140], &[176, 155, 140, 135], &[180, 157, 141, 134, 130],
    &[254, 254, 243, 230, 196, 177, 153, 140, 133, 130, 129]];
pub const CAT_BASE: [i32; 6] = [5, 7, 11, 19, 35, 67];

// 16x16 and chroma modes
pub const DC: u8 = 0;
pub const TM: u8 = 1;
pub const VE: u8 = 2;
pub const HE: u8 = 3;
/// luma mode of a macroblock predicted in 4x4 blocks
pub const B_PRED: u8 = 4;
/// Paths of the 4x4 mode tree: (node, bit) steps per mode, mode order DC TM VE HE LD RD VR VL HD HU.
pub const BMODE_PATH: [&[(u8, bool)]; 10] = [
    &[(0, false)],
    &[(0, true), (1, false)],
    &[(0, true), (1, true), (2, false)],
    &[(0, true), (1, true), (2, true), (3, false), (4, false)],
    &[(0, true), (1, true), (2, true), (3, true), (6, false)],
    &[(0, true), (1, true), (2, true), (3, false), (4, true), (5, false)],
    &[(0, true), (1, true), (2, true), (3, false), (4, true), (5, true)],
    &[(0, true), (1, true), (2, true), (3, true), (6, true), (7, false)],
    &[(0, true), (1, true), (2, true), (3, true), (6, true), (7, true), (8, false)],
    &[(0, true), (1, true), (2, true), (3, true), (6, true), (7, true), (8, true)],
];

#[inline(always)] pub fn clip(v: i32) -> u8 { v.clamp(0, 255) as u8 }

/// Quantiser steps (dc, ac) for luma, second-order luma and chroma; deltas are y1dc, y2dc, y2ac, uvdc, uvac.
pub fn steps(q: i32, d: [i32; 5]) -> [[i32; 2]; 3] {
    let i = |d: i32| (q + d).clamp(0, 127) as usize;
    [[DC_Q[i(d[0])] as i32, AC_Q[i(0)] as i32],
     [DC_Q[i(d[1])] as i32 * 2, (AC_Q[i(d[2])] as i32 * 155 / 100).max(8)],
     [(DC_Q[i(d[3])] as i32).min(132), AC_Q[i(d[4])] as i32]]
}

/// Whole-block prediction, N = 16 or 8, written with stride 16. Outside the frame `top` is 127, `left` 129.
pub fn pred_n<const N: usize>(mode: u8, top: &[u8; N], left: &[u8; N], tl: u8, has: (bool, bool), out: &mut [u8]) {
    match mode {
        TM => for r in 0..N {
            let d = left[r] as i32 - tl as i32;
            let o: &mut [u8; N] = (&mut out[r * 16..r * 16 + N]).try_into().unwrap();
            for c in 0..N { o[c] = clip(top[c] as i32 + d); }
        },
        VE => for r in 0..N { out[r * 16..r * 16 + N].copy_from_slice(top); },
        HE => for r in 0..N { out[r * 16..r * 16 + N].fill(left[r]); },
        _ => {
            let sum = |a: &[u8; N]| a.iter().map(|&v| v as usize).sum::<usize>();
            let v = match has {
                (true, true) => (sum(top) + sum(left) + N) / (2 * N),
                (true, false) => (sum(top) + N / 2) / N,
                (false, true) => (sum(left) + N / 2) / N,
                _ => 128,
            } as u8;
            for r in 0..N { out[r * 16..r * 16 + N].fill(v); }
        }
    }
}

/// 4x4 prediction. e = left column bottom to top, corner, eight pixels above.
pub fn pred_4(mode: u8, e: &[u8; 13]) -> [u8; 16] {
    let a3 = |i: usize| ((e[i - 1] as u32 + 2 * e[i] as u32 + e[(i + 1).min(12)] as u32 + 2) >> 2) as u8;
    let a2 = |i: usize| ((e[i] as u32 + e[i + 1] as u32 + 1) >> 1) as u8;
    let mut b = [0u8; 16];
    match mode {
        0 => { let s = e[..4].iter().chain(&e[5..9]).map(|&v| v as u32).sum::<u32>(); b = [((s + 4) >> 3) as u8; 16]; }
        1 => for r in 0..4 { for c in 0..4 { b[r * 4 + c] = clip(e[3 - r] as i32 + e[5 + c] as i32 - e[4] as i32); } },
        2 => for c in 0..4 { let v = a3(5 + c); for r in 0..4 { b[r * 4 + c] = v; } },
        3 => {
            for r in 0..3 { b[r * 4..r * 4 + 4].fill(a3(3 - r)); }
            b[12..].fill(((e[1] as u32 + 3 * e[0] as u32 + 2) >> 2) as u8);
        }
        4 => { let d: [u8; 7] = std::array::from_fn(|i| a3(6 + i)); for r in 0..4 { b[r * 4..r * 4 + 4].copy_from_slice(&d[r..r + 4]); } }
        5 => { let d: [u8; 7] = std::array::from_fn(|i| a3(1 + i)); for r in 0..4 { b[r * 4..r * 4 + 4].copy_from_slice(&d[3 - r..7 - r]); } }
        6 => {
            let (p, q): ([u8; 4], [u8; 4]) = (std::array::from_fn(|c| a2(4 + c)), std::array::from_fn(|c| a3(4 + c)));
            b = [p[0], p[1], p[2], p[3], q[0], q[1], q[2], q[3], a3(3), p[0], p[1], p[2], a3(2), q[0], q[1], q[2]];
        }
        7 => {
            let (p, q): ([u8; 4], [u8; 5]) = (std::array::from_fn(|c| a2(5 + c)), std::array::from_fn(|c| a3(6 + c)));
            b = [p[0], p[1], p[2], p[3], q[0], q[1], q[2], q[3], p[1], p[2], p[3], q[4], q[1], q[2], q[3], a3(11)];
        }
        8 => {
            let (p, q): ([u8; 4], [u8; 6]) = (std::array::from_fn(|c| a2(c)), std::array::from_fn(|c| a3(1 + c)));
            b = [p[3], q[3], q[4], q[5], p[2], q[2], p[3], q[3], p[1], q[1], p[2], q[2], p[0], q[0], p[1], q[1]];
        }
        _ => {
            let l = e[0];
            let (p, q) = ([a2(2), a2(1), a2(0)], [a3(2), a3(1), ((e[1] as u32 + 3 * l as u32 + 2) >> 2) as u8]);
            b = [p[0], q[0], p[1], q[1], p[1], q[1], p[2], q[2], p[2], q[2], l, l, l, l, l, l];
        }
    }
    b
}

type V = [i32; 4];
// whole-row arithmetic, so the compiler can keep each row in one register
#[inline(always)] fn row(a: V, b: V, f: impl Fn(i32, i32) -> i32) -> V { [f(a[0], b[0]), f(a[1], b[1]), f(a[2], b[2]), f(a[3], b[3])] }
// std's array map and from_fn stay calls when the crate has several codegen units
#[inline(always)] fn one(a: V, f: impl Fn(i32) -> i32) -> V { row(a, a, |x, _| f(x)) }
#[inline(always)] fn flip(m: [V; 4]) -> [V; 4] { let c = |r: usize| [m[0][r], m[1][r], m[2][r], m[3][r]]; [c(0), c(1), c(2), c(3)] }

/// Forward 4x4 transform of a residual; coefficients are twice the orthonormal ones.
#[inline(always)] pub fn fdct(d: &[i16; 16]) -> [i16; 16] {
    let pass = |m: [V; 4]| {
        let (a, b) = (row(m[0], m[3], |x, y| x + y), row(m[1], m[2], |x, y| x + y));
        let (c, d) = (row(m[1], m[2], |x, y| x - y), row(m[0], m[3], |x, y| x - y));
        (row(a, b, |x, y| x + y), row(c, d, |x, y| x * 2217 + y * 5352), row(a, b, |x, y| x - y), row(d, c, |x, y| x * 2217 - y * 5352))
    };
    let line = |r: usize| [d[r * 4] as i32, d[r * 4 + 1] as i32, d[r * 4 + 2] as i32, d[r * 4 + 3] as i32];
    let m = [line(0), line(1), line(2), line(3)];
    let (a, b, c, d) = pass(m);
    let m = flip([one(a, |v| v * 8), one(b, |v| (v + 1812) >> 9), one(c, |v| v * 8), one(d, |v| (v + 937) >> 9)]);
    let (a, b, c, d) = pass(m);
    let m = flip([one(a, |v| (v + 7) >> 4), one(b, |v| (v + 32768) >> 16), one(c, |v| (v + 7) >> 4), one(d, |v| (v + 32768) >> 16)]);
    let mut o = [0i16; 16];
    for r in 0..4 { for c in 0..4 { o[r * 4 + c] = m[r][c] as i16; } }
    o
}

/// Adds the inverse transform of c to the 4x4 block at p[at..].
#[inline] pub fn idct_add(c: &[i16; 16], p: &mut [u8], at: usize, stride: usize) {
    // damaged files hold coefficients that overflow here
    let m1 = |v: i32| v + (v.wrapping_mul(20091) >> 16);
    let m2 = |v: i32| v.wrapping_mul(35468) >> 16;
    let pass = |i0: i32, i1: i32, i2: i32, i3: i32| {
        let (a, b, c, d) = (i0 + i2, i0 - i2, m2(i1) - m1(i3), m1(i1) + m2(i3));
        [a + d, b + c, b - c, a - d]
    };
    let mut t = [[0i32; 4]; 4];
    for i in 0..4 { t[i] = pass(c[i] as i32, c[4 + i] as i32, c[8 + i] as i32, c[12 + i] as i32); }
    for r in 0..4 {
        let o = pass(t[0][r] + 4, t[1][r], t[2][r], t[3][r]);
        let row: &mut [u8; 4] = (&mut p[at + r * stride..at + r * stride + 4]).try_into().unwrap();
        for k in 0..4 { row[k] = clip(row[k] as i32 + (o[k] >> 3)); }
    }
}

fn wht(i: &[i16; 16], round: i32, shift: i32) -> [i16; 16] {
    let pass = |i0: i32, i1: i32, i2: i32, i3: i32| {
        let (a, b, c, d) = (i0 + i3, i1 + i2, i1 - i2, i0 - i3);
        [a + b, c + d, a - b, d - c]
    };
    let mut t = [[0i32; 4]; 4];
    for k in 0..4 { t[k] = pass(i[k] as i32, i[4 + k] as i32, i[8 + k] as i32, i[12 + k] as i32); }
    let mut o = [0i16; 16];
    for r in 0..4 {
        let v = pass(t[0][r], t[1][r], t[2][r], t[3][r]);
        for k in 0..4 { o[r * 4 + k] = ((v[k] + round) >> shift) as i16; }
    }
    o
}
/// Second-order luma transform of the 16 block DCs, and its inverse.
pub fn fwht(dc: &[i16; 16]) -> [i16; 16] { wht(dc, 0, 1) }
pub fn iwht(c: &[i16; 16]) -> [i16; 16] { wht(c, 3, 3) }

/// Loop filter settings of one macroblock.
#[derive(Clone, Copy, Default)]
pub struct Filter { pub level: i32, pub inner: bool }

#[inline(always)] fn s8(v: i32) -> i32 { v.clamp(-128, 127) }
/// Filters n pixels along an edge; `s` steps across it, `along` follows it. MB edges use the wide filter.
#[inline(always)]
fn edge(p: &mut [u8], at: usize, s: usize, along: usize, n: usize, lim: i32, ilim: i32, hev: i32, mb: bool) {
    for k in 0..n {
        let i = at + k * along;
        let g = |o: usize| p[i + o * s - 4 * s] as i32;
        let (p1, p0, q0, q1) = (g(2), g(3), g(4), g(5));
        if 4 * (p0 - q0).abs() + (p1 - q1).abs() > 2 * lim + 1 { continue; }
        let (p3, p2, q2, q3) = (g(0), g(1), g(6), g(7));
        if (p3 - p2).abs() > ilim || (p2 - p1).abs() > ilim || (p1 - p0).abs() > ilim
            || (q3 - q2).abs() > ilim || (q2 - q1).abs() > ilim || (q1 - q0).abs() > ilim { continue; }
        let hv = (p1 - p0).abs() > hev || (q1 - q0).abs() > hev;
        let c = |v: i32| s8(v - 128);
        let mut w = |o: usize, v: i32| p[i + o * s - 4 * s] = (s8(v - 128) + 128) as u8;
        if hv || !mb {
            let a = s8((if hv { s8(c(p1) - c(q1)) } else { 0 }) + 3 * (q0 - p0));
            let (f, b) = (s8(a + 4) >> 3, s8(a + 3) >> 3);
            w(4, q0 - f);
            w(3, p0 + b);
            if !hv { let a = (f + 1) >> 1; w(5, q1 - a); w(2, p1 + a); }
        } else {
            let a = s8(s8(c(p1) - c(q1)) + 3 * (q0 - p0));
            for (o, m) in [27, 18, 9].into_iter().enumerate() {
                let d = (m * a + 63) >> 7;
                let (q, r) = ([q0, q1, q2][o], [p0, p1, p2][o]);
                w(4 + o, q - d);
                w(3 - o, r + d);
            }
        }
    }
}
fn simple_edge(p: &mut [u8], at: usize, s: usize, along: usize, lim: i32) {
    for k in 0..16 {
        let i = at + k * along;
        let (p1, p0, q0, q1) = (p[i - 2 * s] as i32, p[i - s] as i32, p[i] as i32, p[i + s] as i32);
        if 4 * (p0 - q0).abs() + (p1 - q1).abs() > 2 * lim + 1 { continue; }
        let a = s8(s8(p1 - q1) + 3 * (q0 - p0));
        p[i] = clip(q0 - (s8(a + 4) >> 3));
        p[i - s] = clip(p0 + (s8(a + 3) >> 3));
    }
}

/// Runs the loop filter in place over macroblock-aligned planes; `f` has one entry per macroblock.
pub fn loop_filter(planes: [&mut [u8]; 3], mbw: usize, f: &[Filter], sharp: i32, simple: bool) {
    let [yp, up, vp] = planes;
    let (ys, cs) = (mbw * 16, mbw * 8);
    for (i, m) in f.iter().enumerate() {
        if m.level == 0 { continue; }
        let (x, y) = (i % mbw, i / mbw);
        let mut il = m.level;
        if sharp > 0 { il = (il >> if sharp > 4 { 2 } else { 1 }).min(9 - sharp); }
        let il = il.max(1);
        let lim = 2 * m.level + il;
        let hev = if m.level >= 40 { 2 } else { (m.level >= 15) as i32 };
        let (a, c) = (y * 16 * ys + x * 16, y * 8 * cs + x * 8);
        if simple {
            if x > 0 { simple_edge(yp, a, 1, ys, lim + 4); }
            if m.inner { for k in [4, 8, 12] { simple_edge(yp, a + k, 1, ys, lim); } }
            if y > 0 { simple_edge(yp, a, ys, 1, lim + 4); }
            if m.inner { for k in [4, 8, 12] { simple_edge(yp, a + k * ys, ys, 1, lim); } }
            continue;
        }
        if x > 0 {
            edge(yp, a, 1, ys, 16, lim + 4, il, hev, true);
            for p in [&mut *up, &mut *vp] { edge(p, c, 1, cs, 8, lim + 4, il, hev, true); }
        }
        if m.inner {
            for k in [4, 8, 12] { edge(yp, a + k, 1, ys, 16, lim, il, hev, false); }
            for p in [&mut *up, &mut *vp] { edge(p, c + 4, 1, cs, 8, lim, il, hev, false); }
        }
        if y > 0 {
            edge(yp, a, ys, 1, 16, lim + 4, il, hev, true);
            for p in [&mut *up, &mut *vp] { edge(p, c, cs, 1, 8, lim + 4, il, hev, true); }
        }
        if m.inner {
            for k in [4, 8, 12] { edge(yp, a + k * ys, ys, 1, 16, lim, il, hev, false); }
            for p in [&mut *up, &mut *vp] { edge(p, c + 4 * cs, cs, 1, 8, lim, il, hev, false); }
        }
    }
}
