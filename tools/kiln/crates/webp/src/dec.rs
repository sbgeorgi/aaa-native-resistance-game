//! VP8 key frame decoder (RFC 6386).
use crate::bits::BoolDec;
use crate::tables::*;
use crate::vp8::*;
use crate::yuv::Yuv;
use base::{bail, Res};

type Probs = [[[[u8; 11]; 3]; 8]; 4];

/// width and height from a frame header
pub fn size(d: &[u8]) -> Res<(usize, usize)> {
    if d.len() < 10 || d[3..6] != [0x9d, 1, 0x2a] { bail!("the VP8 frame has no key frame start code; the file is damaged"); }
    if d[0] & 1 != 0 { bail!("the VP8 frame is not a key frame; the file is damaged"); }
    let n = |i: usize| (u16::from_le_bytes([d[i], d[i + 1]]) & 0x3fff) as usize;
    let (w, h) = (n(6), n(8));
    if w == 0 || h == 0 { bail!("the VP8 frame says it is {w}x{h}; the file is damaged"); }
    Ok((w, h))
}

/// reads one block's coefficients from position n; returns the position after the last one, 0 when the block is empty
fn coefs(d: &mut BoolDec, p: &[[[u8; 11]; 3]; 8], mut ctx: usize, mut n: usize, q: [i32; 2], out: &mut [i16; 16]) -> usize {
    let mut pr = &p[BAND[n]][ctx];
    while n < 16 {
        if !d.get(pr[0]) { return n; }
        while !d.get(pr[1]) {
            n += 1;
            if n == 16 { return 16; }
            pr = &p[BAND[n]][0];
        }
        let v = if !d.get(pr[2]) { ctx = 1; 1 } else {
            ctx = 2;
            if !d.get(pr[3]) {
                if !d.get(pr[4]) { 2 } else { 3 + d.get(pr[5]) as i32 }
            } else {
                let c = if !d.get(pr[6]) { d.get(pr[7]) as usize } else if d.get(pr[8]) { 4 + d.get(pr[10]) as usize } else { 2 + d.get(pr[9]) as usize };
                CAT_BASE[c] + CAT[c].iter().fold(0, |v, &p| v << 1 | d.get(p) as i32)
            }
        };
        out[ZIGZAG[n]] = ((if d.flag() { -v } else { v }) * q[(n > 0) as usize]) as i16;
        n += 1;
        pr = &p[BAND[n]][ctx];
    }
    16
}

pub fn decode(data: &[u8]) -> Res<Yuv> {
    let (w, h) = size(data)?;
    let (mbw, mbh) = (w.div_ceil(16), h.div_ceil(16));
    let tag = data[0] as usize | (data[1] as usize) << 8 | (data[2] as usize) << 16;
    let body = &data[10..];
    let p0 = tag >> 5;
    if p0 > body.len() { bail!("the VP8 frame is cut off: its header needs {p0} bytes and {} are left", body.len()); }
    // every macroblock costs at least two bits of mode data, so a tiny file cannot claim a huge frame
    if p0 * 8 + 64 < mbw * mbh { bail!("the VP8 frame claims {w}x{h} pixels but holds only {p0} header bytes; the file is damaged"); }
    let d = &mut BoolDec::new(&body[..p0]);
    d.num(2); // colour space and clamping type do not change the output of any known encoder
    let (seg, mut seg_map, mut abs) = (d.flag(), false, true);
    let (mut seg_q, mut seg_f, mut seg_p) = ([0i32; 4], [0i32; 4], [255u8; 3]);
    if seg {
        seg_map = d.flag();
        if d.flag() {
            abs = d.flag();
            for q in &mut seg_q { *q = d.opt_signed(7); }
            for f in &mut seg_f { *f = d.opt_signed(6); }
        }
        if seg_map { for p in &mut seg_p { if d.flag() { *p = d.num(8) as u8; } } }
    }
    let (simple, level, sharp) = (d.flag(), d.num(6) as i32, d.num(3) as i32);
    let (use_delta, mut delta) = (d.flag(), [0i32; 8]);
    if use_delta && d.flag() { for v in &mut delta { if d.flag() { *v = d.signed(6); } } }
    let parts = 1usize << d.num(2);
    let q0 = d.num(7) as i32;
    let dq: [i32; 5] = std::array::from_fn(|_| d.opt_signed(4));
    // like libwebp, segment quantisers and filter levels are clamped only after their deltas are added
    let q: [_; 4] = std::array::from_fn(|s| steps(if !seg { q0 } else if abs { seg_q[s] } else { q0 + seg_q[s] }, dq));
    d.flag(); // refresh_entropy_probs only matters to later frames
    let mut probs: Probs = COEF_DEFAULT;
    for (t, u) in probs.iter_mut().zip(&COEF_UPDATE) {
        for (t, u) in t.iter_mut().flatten().flatten().zip(u.iter().flatten().flatten()) { if d.get(*u) { *t = d.num(8) as u8; } }
    }
    let skip_p = if d.flag() { d.num(8) as u8 } else { 0 };

    let sizes = &body[p0..];
    if sizes.len() < 3 * (parts - 1) { bail!("the VP8 frame is cut off before its coefficient partitions"); }
    let (table, mut rest) = sizes.split_at(3 * (parts - 1));
    let mut token: Vec<BoolDec> = vec![];
    for i in 0..parts {
        let n = table.get(i * 3..i * 3 + 3).map_or(rest.len(), |b| b[0] as usize | (b[1] as usize) << 8 | (b[2] as usize) << 16);
        if rest.is_empty() { bail!("the VP8 frame is cut off before coefficient partition {i} of {parts}"); }
        let (a, b) = rest.split_at(n.min(rest.len()));
        token.push(BoolDec::new(a));
        rest = b;
    }

    let mut out = Yuv::new(w, h);
    let (ys, cs) = (mbw * 16, mbw * 8);
    let mut filt = vec![Filter::default(); mbw * mbh];
    let mut top_modes = vec![0u8; mbw * 4];
    let mut top_nz = vec![[0u8; 9]; mbw]; // 4 luma, 2 u, 2 v, second-order
    for my in 0..mbh {
        let (mut left_modes, mut left_nz) = ([0u8; 4], [0u8; 9]);
        let td = &mut token[my & (parts - 1)];
        for mx in 0..mbw {
            let s = if !seg_map { 0 } else if d.get(seg_p[0]) { 2 + d.get(seg_p[2]) as usize } else { d.get(seg_p[1]) as usize };
            let skip = skip_p != 0 && d.get(skip_p);
            let tm: &mut [u8; 4] = (&mut top_modes[mx * 4..mx * 4 + 4]).try_into().unwrap();
            let mut bm = [0u8; 16];
            let ymode = if !d.get(145) {
                for r in 0..4 {
                    for c in 0..4 {
                        let p = &BMODE_PROB[tm[c] as usize][left_modes[r] as usize];
                        let m = if !d.get(p[0]) { 0 } else if !d.get(p[1]) { 1 } else if !d.get(p[2]) { 2 }
                            else if !d.get(p[3]) { if !d.get(p[4]) { 3 } else { 5 + d.get(p[5]) as u8 } }
                            else if !d.get(p[6]) { 4 } else if !d.get(p[7]) { 7 } else { 8 + d.get(p[8]) as u8 };
                        (tm[c], left_modes[r], bm[r * 4 + c]) = (m, m, m);
                    }
                }
                B_PRED
            } else {
                let m = if !d.get(156) { if d.get(163) { VE } else { DC } } else if d.get(128) { TM } else { HE };
                (*tm, left_modes) = ([m; 4], [m; 4]); // the first four 4x4 modes carry the same numbers
                m
            };
            let uvmode = if !d.get(142) { DC } else if !d.get(114) { VE } else if d.get(183) { TM } else { HE };

            let mut c = [[0i16; 16]; 24];
            let (tn, ln) = (&mut top_nz[mx], &mut left_nz);
            let mut any = false;
            if skip {
                let keep = (tn[8], ln[8]);
                (*tn, *ln) = ([0; 9], [0; 9]);
                if ymode == B_PRED { (tn[8], ln[8]) = keep; }
            } else {
                let (mut first, mut kind) = (0, 3);
                if ymode != B_PRED {
                    let mut y2 = [0i16; 16];
                    let n = coefs(td, &probs[1], (tn[8] + ln[8]) as usize, 0, q[s][1], &mut y2);
                    (tn[8], ln[8]) = ((n > 0) as u8, (n > 0) as u8);
                    for (b, v) in c.iter_mut().zip(iwht(&y2)) { b[0] = v; any |= v != 0; }
                    (first, kind) = (1, 0);
                }
                for b in 0..24 {
                    // luma uses slots 0..4, u 4..6, v 6..8
                    let (t, l, k, qi, f) = if b < 16 { (b % 4, b / 4, kind, 0, first) }
                        else { let (p, b) = ((b - 16) / 4, b % 4); (4 + p * 2 + b % 2, 4 + p * 2 + b / 2, 2, 2, 0) };
                    let n = coefs(td, &probs[k], (tn[t] + ln[l]) as usize, f, q[s][qi], &mut c[b]);
                    (tn[t], ln[l]) = ((n > f) as u8, (n > f) as u8);
                    any |= n > f;
                }
            }
            let mut lv = if !seg { level } else if abs { seg_f[s] } else { level + seg_f[s] };
            if use_delta { lv += delta[0] + if ymode == B_PRED { delta[4] } else { 0 }; }
            filt[my * mbw + mx] = Filter { level: lv.clamp(0, 63), inner: any || ymode == B_PRED };

            let at = my * 16 * ys + mx * 16;
            if ymode == B_PRED {
                let mut tr = [127u8; 4];
                if my > 0 {
                    let i = at - ys + 16;
                    if mx + 1 < mbw { tr.copy_from_slice(&out.y[i..i + 4]); } else { tr = [out.y[i - 1]; 4]; }
                }
                for b in 0..16 {
                    let (r, col) = (b / 4, b % 4);
                    let i = at + r * 4 * ys + col * 4;
                    let mut e = [127u8; 13];
                    for k in 0..4 { e[3 - k] = if mx + col > 0 { out.y[i + k * ys - 1] } else { 129 }; }
                    if my + r > 0 {
                        e[4] = if mx + col > 0 { out.y[i - ys - 1] } else { 129 };
                        e[5..9].copy_from_slice(&out.y[i - ys..i - ys + 4]);
                        if col < 3 { e[9..].copy_from_slice(&out.y[i - ys + 4..i - ys + 8]); }
                    }
                    if col == 3 { e[9..].copy_from_slice(&tr); }
                    let p = pred_4(bm[b], &e);
                    for k in 0..4 { out.y[i + k * ys..i + k * ys + 4].copy_from_slice(&p[k * 4..k * 4 + 4]); }
                    idct_add(&c[b], &mut out.y, i, ys);
                }
            } else {
                whole::<16>(&mut out.y, at, ys, (mx, my), ymode);
                for b in 0..16 { idct_add(&c[b], &mut out.y, at + b / 4 * 4 * ys + b % 4 * 4, ys); }
            }
            let at = my * 8 * cs + mx * 8;
            for (p, c) in [&mut out.u, &mut out.v].into_iter().zip(c[16..].chunks(4)) {
                whole::<8>(p, at, cs, (mx, my), uvmode);
                for b in 0..4 { idct_add(&c[b], p, at + b / 2 * 4 * cs + b % 2 * 4, cs); }
            }
        }
        if td.overrun() || d.overrun() { bail!("the VP8 frame is cut off in macroblock row {my} of {mbh}"); }
    }
    // a frame level of 0 turns the filter off whatever the segments say
    if level > 0 { loop_filter([&mut out.y, &mut out.u, &mut out.v], mbw, &filt, sharp, simple); }
    Ok(out)
}

/// predicts a whole N x N block in place
fn whole<const N: usize>(p: &mut [u8], at: usize, s: usize, (mx, my): (usize, usize), mode: u8) {
    let top: [u8; N] = if my > 0 { p[at - s..at - s + N].try_into().unwrap() } else { [127; N] };
    let left: [u8; N] = if mx > 0 { std::array::from_fn(|r| p[at + r * s - 1]) } else { [129; N] };
    let tl = if my == 0 { 127 } else if mx == 0 { 129 } else { p[at - s - 1] };
    let mut b = [0u8; 256];
    pred_n(mode, &top, &left, tl, (my > 0, mx > 0), &mut b);
    for r in 0..N { p[at + r * s..at + r * s + N].copy_from_slice(&b[r * 16..r * 16 + N]); }
}
