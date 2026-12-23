//! VP8 key frame encoder. A sampled pass learns coefficient probabilities, then every macroblock row runs as a wavefront: a row
//! may work on a macroblock once the row above has finished the one up and to the right. Rows keep their tokens; the final
//! probabilities, the loop filter and the partitions are made from those, so output never depends on thread timing.
use crate::bits::BoolEnc;
use crate::tables::*;
use crate::vp8::*;
use crate::yuv::Yuv;
use base::{bail, par, Res};
use std::sync::atomic::{AtomicU64, AtomicUsize, Ordering::*};
use std::sync::Mutex;

const MAX_LEVEL: i32 = 2047;
/// rate weight per squared quantiser step, for rates in 1/256 bit
const LAMBDA: f32 = 0.024 / 256.0;
/// chroma steps are this many quantiser indices finer than luma's (dc and ac): a chroma sample colours four pixels, so its errors
/// weigh CHROMA times as much in the picture a reader shows
const FINER: i32 = -8;
const CHROMA: f32 = 3.5;
const DELTAS: [i32; 5] = [0, 0, 0, FINER, FINER];
/// a token is a bit with either a probability slot (type, band, context, node) or a constant probability
const CONST: u16 = 1 << 14;
const ONE: u16 = 1 << 15;

type Probs = [[[[u8; 11]; 3]; 8]; 4];

fn bit_cost(bit: bool, p: u8) -> u32 {
    static T: std::sync::OnceLock<[[u32; 256]; 2]> = std::sync::OnceLock::new();
    T.get_or_init(|| [false, true].map(|bit| std::array::from_fn(|p| {
        let p = p as f32 / 256.0;
        (-(if bit { 1.0 - p } else { p }).log2() * 256.0).round() as u32
    })))[bit as usize][p as usize]
}

/// level prices in 1/256 bit for one set of probabilities
struct Costs {
    /// [type][position][context][level up to 67]; includes "not the end" except in context 0
    level: Vec<[[[u16; 68]; 3]; 16]>,
    eob: [[[u16; 3]; 17]; 4],
    /// "not the end" in context 0, paid at a block's first coefficient only
    start: [u16; 4],
}
impl Costs {
    fn new(p: &Probs) -> Costs {
        let mut c = Costs { level: vec![[[[0; 68]; 3]; 16]; 4], eob: [[[0; 3]; 17]; 4], start: [0; 4] };
        for t in 0..4 {
            c.start[t] = bit_cost(true, p[t][if t == 0 { 1 } else { 0 }][0][0]) as u16;
            for n in 0..16 { for x in 0..3 {
                let p = &p[t][BAND[n]][x];
                c.eob[t][n][x] = bit_cost(false, p[0]) as u16;
                let base = if x > 0 { bit_cost(true, p[0]) } else { 0 };
                for l in 0..68 { c.level[t][n][x][l] = (base + tree(l as i32, |n, b| bit_cost(b, p[n]))) as u16; }
            } }
        }
        c
    }
}
/// sums f(node, bit) over the token tree path of a level
#[inline(always)] fn tree(l: i32, mut f: impl FnMut(usize, bool) -> u32) -> u32 {
    if l == 0 { return f(1, false); }
    let mut s = f(1, true) + f(2, l > 1);
    if l > 1 {
        s += f(3, l > 4);
        if l <= 4 { s += f(4, l > 2); if l > 2 { s += f(5, l > 3); } }
        else if l <= 10 { s += f(6, false) + f(7, l > 6); }
        else { s += f(6, true) + f(8, l > 34); if l <= 34 { s += f(9, l > 18); } else { s += f(10, l > 66); } }
    }
    s
}
fn cat(l: i32) -> Option<usize> { CAT_BASE.iter().rposition(|&b| l >= b) }

/// prices that never change: sign and extra bits per level, and mode trees
struct Fixed { level: Vec<u16>, bmode: [[[u16; 10]; 10]; 10], y16: [u16; 4], b_pred: u16, uv: [u16; 4] }
fn fixed() -> &'static Fixed {
    static F: std::sync::OnceLock<Fixed> = std::sync::OnceLock::new();
    F.get_or_init(|| {
        let c = |b, p| bit_cost(b, p) as u16;
        Fixed {
            level: (0..=MAX_LEVEL).map(|l| {
                let extra = cat(l).map_or(0, |k| {
                    let n = CAT[k].len();
                    CAT[k].iter().enumerate().map(|(i, &p)| c((l - CAT_BASE[k]) >> (n - 1 - i) & 1 != 0, p)).sum()
                });
                if l == 0 { 0 } else { 256 + extra }
            }).collect(),
            bmode: std::array::from_fn(|a| std::array::from_fn(|l| std::array::from_fn(|m| BMODE_PATH[m].iter().map(|&(n, b)| c(b, BMODE_PROB[a][l][n as usize])).sum()))),
            y16: [c(false, 156) + c(false, 163), c(true, 156) + c(true, 128), c(false, 156) + c(true, 163), c(true, 156) + c(false, 128)].map(|v| v + c(true, 145)),
            b_pred: c(false, 145),
            uv: [c(false, 142), c(true, 142) + c(true, 114) + c(true, 183), c(true, 142) + c(false, 114), c(true, 142) + c(true, 114) + c(false, 183)],
        }
    })
}

/// steps of one block kind with what quantising needs
#[derive(Clone, Copy)]
struct Quant { q: [i32; 16], inv: [i32; 16], bias: [i32; 16], weight: f32, lambda: f32 }
impl Quant {
    fn new(s: [i32; 2], weight: f32, lambda: f32) -> Quant {
        let v = |dc: i32, ac: i32| { let mut a = [ac; 16]; a[0] = dc; a };
        Quant { q: v(s[0], s[1]), inv: v((1 << 17) / s[0], (1 << 17) / s[1]), bias: v(56_000, 48_000), weight, lambda }
    }
}
struct Seg { q: i32, y1: Quant, y2: Quant, uv: Quant, lambda: f32 }
impl Seg {
    fn new(q: i32) -> Seg {
        let s = steps(q, DELTAS);
        let l = LAMBDA * (s[0][1] * s[0][1]) as f32;
        // coefficients are twice the orthonormal ones, second-order ones four times
        Seg { q, y1: Quant::new(s[0], 0.25, l), y2: Quant::new(s[1], 0.0625, l), uv: Quant::new(s[2], 0.25 * CHROMA, l), lambda: l }
    }
}

/// quantised block: levels in zigzag order, end position, and what coding it costs (distortion + lambda * rate)
#[derive(Clone, Copy)]
struct Block { lv: [i16; 16], end: usize, score: f32 }

struct Coder<'a> { c: &'a Costs, f: &'static Fixed }
impl Coder<'_> {
    /// plain dead-zone quantiser; gives up with an infinite score once the distortion alone reaches `limit`
    #[inline] fn fast(&self, t: usize, first: usize, ctx: usize, co: &[i16; 16], q: &Quant, limit: f32) -> Block {
        let (mut l, mut err) = ([0i32; 16], [0i32; 16]);
        for i in 0..16 {
            let a = (co[i] as i32).abs();
            l[i] = ((a * q.inv[i] + q.bias[i]) >> 17).min(MAX_LEVEL);
            err[i] = a - l[i] * q.q[i];
        }
        let mut d = 0i64;
        for i in first..16 { d += (err[i] * err[i]) as i64; }
        let mut b = Block { lv: [0; 16], end: first, score: f32::MAX };
        if d as f32 * q.weight >= limit { return b; }
        for n in first..16 {
            let z = ZIGZAG[n];
            if l[z] != 0 { b.end = n + 1; b.lv[n] = if co[z] < 0 { -l[z] } else { l[z] } as i16; }
        }
        b.score = d as f32 * q.weight + q.lambda * self.rate(t, first, ctx, &b) as f32;
        b
    }
    #[inline] fn rate(&self, t: usize, first: usize, mut ctx: usize, b: &Block) -> u32 {
        if b.end == first { return self.c.eob[t][first][ctx] as u32; }
        let mut r = if ctx == 0 { self.c.start[t] as u32 } else { 0 };
        for n in first..b.end {
            let l = b.lv[n].unsigned_abs() as usize;
            r += self.c.level[t][n][ctx][l.min(67)] as u32 + self.f.level[l] as u32;
            ctx = l.min(2);
        }
        r + self.c.eob[t][b.end][ctx] as u32
    }
    /// rate-distortion optimal levels: shortest path over (position, context), each level its floor, one more, or zero
    fn trellis(&self, t: usize, first: usize, ctx: usize, co: &[i16; 16], q: &Quant) -> Block {
        let mut zero = 0i64;
        let mut stop = first;
        for n in first..16 {
            let a = (co[ZIGZAG[n]] as i32).abs();
            zero += (a * a) as i64;
            if a * 5 > q.q[ZIGZAG[n]] * 2 { stop = n + 1; }
        }
        // scores are relative to a block of zeros, so ending early needs no look at the tail
        let mut best = (q.lambda * self.c.eob[t][first][ctx] as f32, first, 0);
        let mut s = [f32::MAX; 3];
        s[ctx] = if ctx == 0 { q.lambda * self.c.start[t] as f32 } else { 0.0 };
        let mut back = [[(0u8, 0i16); 3]; 16];
        for n in first..stop {
            let z = ZIGZAG[n];
            let (a, step) = ((co[z] as i32).abs(), q.q[z]);
            let l0 = (a / step).min(MAX_LEVEL);
            let mut new = [f32::MAX; 3];
            let tab = &self.c.level[t][n];
            let cand = [l0, (l0 + 1).min(MAX_LEVEL), 0];
            for &l in &cand[..if l0 == 1 { 3 } else { 2 }] {
                let e = a - l * step;
                let d = (e as f32 * e as f32 - a as f32 * a as f32) * q.weight + q.lambda * self.f.level[l as usize] as f32;
                let to = l.min(2) as usize;
                for p in 0..3 {
                    if s[p] == f32::MAX { continue; }
                    let v = s[p] + d + q.lambda * tab[p][l.min(67) as usize] as f32;
                    if v < new[to] { new[to] = v; back[n][to] = (p as u8, l as i16); }
                }
                if l > 0 {
                    let v = new[to] + q.lambda * self.c.eob[t][n + 1][to] as f32;
                    if v < best.0 { best = (v, n + 1, to); }
                }
            }
            s = new;
        }
        let mut b = Block { lv: [0; 16], end: best.1, score: best.0 + zero as f32 * q.weight };
        let mut x = best.2;
        for n in (first..best.1).rev() {
            let (p, l) = back[n][x];
            b.lv[n] = if co[ZIGZAG[n]] < 0 { -l } else { l };
            x = p as usize;
        }
        b
    }
}
fn dequant(b: &Block, q: &Quant) -> [i16; 16] {
    let mut o = [0i16; 16];
    for n in 0..b.end { let z = ZIGZAG[n]; o[z] = (b.lv[n] as i32 * q.q[z]) as i16; }
    o
}

fn emit(out: &mut Vec<u16>, t: usize, first: usize, mut ctx: usize, b: &Block) {
    let slot = |n: usize, x: usize| (t * 264 + BAND[n] * 33 + x * 11) as u16;
    let bit = |b: bool| if b { ONE } else { 0 };
    let mut zero = false; // no end mark can follow a zero
    for n in first..b.end {
        let l = b.lv[n].unsigned_abs() as i32;
        let s = slot(n, ctx);
        if !zero { out.push(s | ONE); }
        tree(l, |k, v| { out.push((s + k as u16) | bit(v)); 0 });
        if let Some(k) = cat(l) {
            for (i, &p) in CAT[k].iter().enumerate() { out.push(p as u16 | CONST | bit((l - CAT_BASE[k]) >> (CAT[k].len() - 1 - i) & 1 != 0)); }
        }
        if l > 0 { out.push(128 | CONST | bit(b.lv[n] < 0)); }
        ctx = l.min(2) as usize;
        zero = l == 0;
    }
    if b.end < 16 { out.push(slot(b.end, ctx)); }
}

#[derive(Clone, Copy)]
struct Mb { seg: u8, y: u8, uv: u8, skip: bool, bm: [u8; 16] }
struct Row { mbs: Vec<Mb>, tokens: Vec<u16>, planes: Option<[Vec<u8>; 3]> }

/// what one macroblock leaves for the row below: bottom luma, bottom u and v, then modes and coefficient flags
type Line = [AtomicU64; 5];

struct Pass<'a> { src: &'a Yuv, seg_of: &'a [u8], segs: &'a [Seg], costs: &'a Costs, effort: u8 }

/// marks a row as finished even when it unwinds, so the row below cannot wait forever
struct Done<'a>(&'a AtomicUsize);
impl Drop for Done<'_> { fn drop(&mut self) { self.0.store(usize::MAX, Release); } }

impl Pass<'_> {
    /// every row, as a wavefront; `keep` rows return their unfiltered planes
    fn run(&self, keep: impl Fn(usize) -> bool + Sync) -> Vec<Row> {
        let (mbw, mbh) = (self.src.mbw(), self.src.y.len() / 256 / self.src.mbw());
        let line: Vec<Line> = (0..mbw).map(|_| Default::default()).collect();
        let at: Vec<AtomicUsize> = (0..mbh).map(|_| AtomicUsize::new(0)).collect();
        // waiting rows spin, so a preempted worker stalls all behind it: on a busy machine 16 workers took 5x as long as 4.
        // A row trails the one above by two macroblocks, so a narrow picture cannot use even those
        let (next, rows) = (AtomicUsize::new(0), Mutex::new(vec![]));
        par::each(par::threads().min(4).min(mbw.div_ceil(2)).min(mbh), |_| loop {
            let y = next.fetch_add(1, Relaxed);
            if y >= mbh { break; }
            let _done = Done(&at[y]);
            let row = self.row(y, Some((&line, &at)), keep(y));
            rows.lock().unwrap().push((y, row));
        });
        let mut rows = rows.into_inner().unwrap();
        rows.sort_unstable_by_key(|r| r.0);
        rows.into_iter().map(|r| r.1).collect()
    }

    /// one row; without a wavefront the source stands in for the row above, which is close enough to learn statistics
    fn row(&self, my: usize, wave: Option<(&[Line], &[AtomicUsize])>, keep: bool) -> Row {
        let (src, f) = (self.src, fixed());
        let mbw = src.mbw();
        let (ys, cs) = (mbw * 16, mbw * 8);
        let k = Coder { c: self.costs, f };
        let mut out = Row { mbs: Vec::with_capacity(mbw), tokens: vec![], planes: keep.then(|| [vec![0; ys * 16], vec![0; cs * 8], vec![0; cs * 8]]) };
        let candidates = [0, 1, 1, 1, 1, 3, 10][self.effort as usize];
        let trellis = self.effort >= 2;
        let tries = if self.effort <= 4 { 6 } else { 10 };
        let quant = |t, first, ctx, co: &[i16; 16], q: &Quant| if trellis { k.trellis(t, first, ctx, co, q) } else { k.fast(t, first, ctx, co, q, f32::MAX) };

        let (mut ly, mut lc, mut lm, mut lnz) = ([129u8; 16], [[129u8; 8]; 2], [0u8; 4], 0u16);
        let mut corner = [if my == 0 { 127u8 } else { 129 }; 3];
        for mx in 0..mbw {
            // the row above
            let (mut ty, mut tc, mut tm, mut tnz) = ([127u8; 20], [[127u8; 8]; 2], [0u8; 4], 0u16);
            if my > 0 {
                let load = |x: usize| {
                    let (mut y, mut c) = ([0u8; 16], [[0u8; 8]; 2]);
                    let mut info = 0;
                    if let Some((line, _)) = wave {
                        let l = &line[x];
                        for i in 0..2 {
                            y[i * 8..i * 8 + 8].copy_from_slice(&l[i].load(Relaxed).to_le_bytes());
                            c[i] = l[2 + i].load(Relaxed).to_le_bytes();
                        }
                        info = l[4].load(Relaxed);
                    } else {
                        y.copy_from_slice(&src.y[(my * 16 - 1) * ys + x * 16..][..16]);
                        for (c, p) in c.iter_mut().zip([&src.u, &src.v]) { c.copy_from_slice(&p[(my * 8 - 1) * cs + x * 8..][..8]); }
                    }
                    (y, c, info)
                };
                if let Some((_, at)) = wave {
                    let need = (mx + 2).min(mbw);
                    let mut spins = 0;
                    while at[my - 1].load(Acquire) < need { spins += 1; if spins < 200 { std::hint::spin_loop() } else { std::thread::yield_now() } }
                }
                let (y, c, info) = load(mx);
                ty[..16].copy_from_slice(&y);
                tc = c;
                if wave.is_some() { tm = (info as u32).to_le_bytes(); tnz = (info >> 32) as u16; } else { tm = lm; tnz = lnz; }
                if mx + 1 < mbw { ty[16..].copy_from_slice(&load(mx + 1).0[..4]); } else { ty[16..].fill(y[15]); }
            }
            let has = (my > 0, mx > 0);
            let top16: &[u8; 16] = ty[..16].try_into().unwrap();
            let s = self.seg_of[my * mbw + mx];
            let seg = &self.segs[s as usize];
            let lam = seg.lambda;
            let mut sy = [0u8; 256];
            for r in 0..16 { sy[r * 16..r * 16 + 16].copy_from_slice(&src.y[(my * 16 + r) * ys + mx * 16..][..16]); }

            // whole-block luma: plain quantiser picks the mode, the trellis then sets the levels
            let nz = |v: u16, i: usize| (v >> i & 1) as usize;
            let try16 = |mode: u8, fine: bool, limit: f32| {
                let mut p = [0u8; 256];
                pred_n(mode, top16, &ly, corner[0], has, &mut p);
                let (mut co, mut dc) = ([[0i16; 16]; 16], [0i16; 16]);
                for b in 0..16 { co[b] = fdct(&residual(&sy, &p, b / 4 * 64 + b % 4 * 4, 16)); dc[b] = co[b][0]; }
                let q = |t, first, ctx, co: &[i16; 16], q: &Quant| if fine { quant(t, first, ctx, co, q) } else { k.fast(t, first, ctx, co, q, f32::MAX) };
                let y2 = q(1, 0, nz(tnz, 8) + nz(lnz, 8), &fwht(&dc), &seg.y2);
                let mut score = y2.score + lam * f.y16[mode as usize] as f32;
                let (mut t, mut l) = (tnz, lnz);
                let mut bs = [y2; 16];
                for b in 0..16 {
                    let (c, r) = (b % 4, b / 4);
                    bs[b] = q(0, 1, nz(t, c) + nz(l, r), &co[b], &seg.y1);
                    score += bs[b].score;
                    set(&mut t, c, bs[b].end > 1);
                    set(&mut l, r, bs[b].end > 1);
                    if score >= limit { break; }
                }
                (score, mode, p, y2, bs)
            };
            let mut best16 = try16(0, false, f32::MAX);
            for m in 1..4 { let t = try16(m, false, best16.0); if t.0 < best16.0 { best16 = t; } }
            if trellis { best16 = try16(best16.1, true, f32::MAX); }

            // sixteen 4x4 blocks, each predicted from finished neighbours
            let mut bm = [0u8; 16];
            let mut b4 = [best16.3; 16];
            let mut rec4 = [0u8; 256];
            let mut use4 = candidates > 0;
            if use4 {
                let mut total = lam * f.b_pred as f32;
                let (mut t, mut l, mut am, mut lm) = (tnz, lnz, tm, lm);
                for b in 0..16 {
                    let (c, r) = (b % 4, b / 4);
                    let at = r * 64 + c * 4;
                    let mut e = [0u8; 13];
                    for i in 0..4 { e[3 - i] = if c > 0 { rec4[at + i * 16 - 1] } else { ly[r * 4 + i] }; }
                    e[4] = match (r, c) { (0, 0) => corner[0], (0, _) => ty[c * 4 - 1], (_, 0) => ly[r * 4 - 1], _ => rec4[at - 17] };
                    if r == 0 { e[5..].copy_from_slice(&ty[c * 4..c * 4 + 8]); } else {
                        e[5..9].copy_from_slice(&rec4[at - 16..at - 12]);
                        if c < 3 { e[9..].copy_from_slice(&rec4[at - 12..at - 8]); } else { e[9..].copy_from_slice(&ty[16..]); }
                    }
                    let ctx = nz(t, c) + nz(l, r);
                    let price = &f.bmode[am[c] as usize][lm[r] as usize];
                    let mut co = [[0i16; 16]; 10];
                    let mut pr = [[0u8; 16]; 10];
                    let mut plain = [best16.3; 10];
                    let mut want = [0u8; 16];
                    for i in 0..4 { want[i * 4..i * 4 + 4].copy_from_slice(&sy[at + i * 16..at + i * 16 + 4]); }
                    // the raw prediction error says which modes are worth a transform
                    let mut order: [(f32, u8); 10] = std::array::from_fn(|m| {
                        pr[m] = pred_4(m as u8, &e);
                        let ssd: i32 = want.iter().zip(&pr[m]).map(|(&a, &b)| { let d = a as i16 - b as i16; d as i32 * d as i32 }).sum();
                        (ssd as f32 + lam * price[m] as f32, m as u8)
                    });
                    if tries < 10 { order.select_nth_unstable_by(tries, |a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1))); }
                    let mut all = [(f32::MAX, 0u8); 10];
                    // modes that cannot enter the shortlist are dropped on distortion alone
                    let mut short = [f32::MAX; 10];
                    for &(_, m) in &order[..tries] {
                        let m = m as usize;
                        co[m] = fdct(&std::array::from_fn(|i| want[i] as i16 - pr[m][i] as i16));
                        plain[m] = k.fast(3, 0, ctx, &co[m], &seg.y1, short[candidates - 1]);
                        all[m] = (plain[m].score + lam * price[m] as f32, m as u8);
                        let mut v = all[m].0;
                        for s in &mut short[..candidates] { if v < *s { std::mem::swap(s, &mut v); } }
                    }
                    if trellis {
                        all.sort_unstable_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
                        let near = all[0].0 * 1.15; // a mode this far behind does not win it back
                        for a in &mut all[..candidates] {
                            if a.0 > near { break; }
                            let m = a.1 as usize;
                            plain[m] = k.trellis(3, 0, ctx, &co[m], &seg.y1);
                            a.0 = plain[m].score + lam * price[m] as f32;
                        }
                    }
                    let n = if trellis { candidates } else { 10 };
                    let &(score, m) = all[..n].iter().min_by(|a, b| a.0.total_cmp(&b.0)).unwrap();
                    total += score;
                    if total >= best16.0 { use4 = false; break; }
                    b4[b] = plain[m as usize];
                    (bm[b], am[c], lm[r]) = (m, m, m);
                    for i in 0..4 { rec4[at + i * 16..at + i * 16 + 4].copy_from_slice(&pr[m as usize][i * 4..i * 4 + 4]); }
                    if b4[b].end > 0 { idct_add(&dequant(&b4[b], &seg.y1), &mut rec4, at, 16); }
                    set(&mut t, c, b4[b].end > 0);
                    set(&mut l, r, b4[b].end > 0);
                }
            }

            // chroma; u and v sit side by side
            let mut best_c = (f32::MAX, 0u8, [0u8; 256], [best16.3; 8]);
            for step in 0..5 {
                // the fifth round repeats the winner with the trellis
                let (m, fine) = if step < 4 { (step as u8, false) } else { (best_c.1, true) };
                if fine && !trellis { break; }
                let mut p = [0u8; 256];
                let mut score = lam * f.uv[m as usize] as f32;
                let mut bs = [best16.3; 8];
                let (mut t, mut l) = (tnz >> 4, lnz >> 4);
                for (pl, src) in [&src.u, &src.v].into_iter().enumerate() {
                    pred_n(m, &tc[pl], &lc[pl], corner[1 + pl], has, &mut p[pl * 8..]);
                    for b in 0..4 {
                        let (c, r) = (b % 2, b / 2);
                        let mut d = [0i16; 16];
                        for i in 0..4 {
                            let row = &src[(my * 8 + r * 4 + i) * cs + mx * 8 + c * 4..][..4];
                            for j in 0..4 { d[i * 4 + j] = row[j] as i16 - p[(r * 4 + i) * 16 + pl * 8 + c * 4 + j] as i16; }
                        }
                        let co = fdct(&d);
                        let ctx = nz(t, pl * 2 + c) + nz(l, pl * 2 + r);
                        let q = if fine { k.trellis(2, 0, ctx, &co, &seg.uv) } else { k.fast(2, 0, ctx, &co, &seg.uv, best_c.0) };
                        score += q.score;
                        set(&mut t, pl * 2 + c, q.end > 0);
                        set(&mut l, pl * 2 + r, q.end > 0);
                        bs[pl * 4 + b] = q;
                    }
                }
                if fine || score < best_c.0 { best_c = (score, m, p, bs); }
            }
            let (_, uv, mut pc, bc) = best_c;

            // write tokens, rebuild what the decoder will see
            let (_, mode16, mut py, y2, b16) = best16;
            let mode = if use4 { B_PRED } else { mode16 };
            let skip = bc.iter().all(|b| b.end == 0) && if use4 { b4.iter().all(|b| b.end == 0) } else { y2.end == 0 && b16.iter().all(|b| b.end <= 1) };
            if skip {
                let keep = if use4 { 1 << 8 } else { 0 };
                (tnz, lnz) = (tnz & keep, lnz & keep);
            } else {
                let (t, first, bs) = if use4 { (3, 0, &b4) } else { (0, 1, &b16) };
                if !use4 {
                    emit(&mut out.tokens, 1, 0, nz(tnz, 8) + nz(lnz, 8), &y2);
                    set(&mut tnz, 8, y2.end > 0);
                    set(&mut lnz, 8, y2.end > 0);
                }
                for (b, q) in bs.iter().enumerate() {
                    emit(&mut out.tokens, t, first, nz(tnz, b % 4) + nz(lnz, b / 4), q);
                    set(&mut tnz, b % 4, q.end > first);
                    set(&mut lnz, b / 4, q.end > first);
                }
                for (b, q) in bc.iter().enumerate() {
                    let (c, r) = (4 + b / 4 * 2 + b % 2, 4 + b / 4 * 2 + b % 4 / 2);
                    emit(&mut out.tokens, 2, 0, nz(tnz, c) + nz(lnz, r), q);
                    set(&mut tnz, c, q.end > 0);
                    set(&mut lnz, r, q.end > 0);
                }
            }
            if use4 {
                py = rec4;
                tm = bm[12..].try_into().unwrap();
                lm = [bm[3], bm[7], bm[11], bm[15]];
            } else {
                let dc = iwht(&dequant(&y2, &seg.y2));
                for b in 0..16 {
                    let mut c = dequant(&b16[b], &seg.y1);
                    c[0] = dc[b];
                    idct_add(&c, &mut py, b / 4 * 64 + b % 4 * 4, 16);
                }
                (tm, lm) = ([mode16; 4], [mode16; 4]);
            }
            for (b, q) in bc.iter().enumerate() { if q.end > 0 { idct_add(&dequant(q, &seg.uv), &mut pc, b % 4 / 2 * 64 + b / 4 * 8 + b % 2 * 4, 16); } }
            out.mbs.push(Mb { seg: s, y: mode, uv, skip, bm });
            if let Some([y, u, v]) = &mut out.planes {
                for r in 0..16 { y[r * ys + mx * 16..][..16].copy_from_slice(&py[r * 16..r * 16 + 16]); }
                for r in 0..8 {
                    u[r * cs + mx * 8..][..8].copy_from_slice(&pc[r * 16..r * 16 + 8]);
                    v[r * cs + mx * 8..][..8].copy_from_slice(&pc[r * 16 + 8..r * 16 + 16]);
                }
            }
            corner = if my == 0 { [127; 3] } else { [ty[15], tc[0][7], tc[1][7]] };
            for r in 0..16 { ly[r] = py[r * 16 + 15]; }
            for r in 0..8 { lc[0][r] = pc[r * 16 + 7]; lc[1][r] = pc[r * 16 + 15]; }
            if let Some((line, at)) = wave {
                let w = |a: &[u8]| u64::from_le_bytes(a.try_into().unwrap());
                let info = u32::from_le_bytes(tm) as u64 | (tnz as u64) << 32;
                for (l, v) in line[mx].iter().zip([w(&py[240..248]), w(&py[248..]), w(&pc[112..120]), w(&pc[120..128]), info]) { l.store(v, Relaxed); }
                at[my].store(mx + 1, Release);
            }
        }
        out
    }
}
#[inline(always)] fn set(v: &mut u16, i: usize, on: bool) { *v = *v & !(1 << i) | (on as u16) << i; }
#[inline(always)] fn residual(a: &[u8; 256], b: &[u8; 256], at: usize, s: usize) -> [i16; 16] {
    let mut d = [0i16; 16];
    for r in 0..4 { for c in 0..4 { d[r * 4 + c] = a[at + r * s + c] as i16 - b[at + r * s + c] as i16; } }
    d
}

/// probabilities that code the tokens best, sending only those that pay for themselves; and which are sent
fn learn(rows: &[Row]) -> (Probs, [bool; 1056]) {
    let mut n = vec![[0u32; 2]; 1056];
    for c in par::map(rows.len(), |i| {
        let mut n = vec![[0u32; 2]; 1056];
        for &t in &rows[i].tokens { if t & CONST == 0 { n[(t & 0x3fff) as usize][(t >> 15) as usize] += 1; } }
        n
    }) { for (a, b) in n.iter_mut().zip(c) { a[0] += b[0]; a[1] += b[1]; } }
    let (mut p, mut sent) = (COEF_DEFAULT, [false; 1056]);
    for (i, v) in p.iter_mut().flatten().flatten().flatten().enumerate() {
        let u = COEF_UPDATE[i / 264][i / 33 % 8][i / 11 % 3][i % 11];
        let [a, b] = n[i].map(|v| v as u64);
        if a + b == 0 { continue; }
        let new = ((a * 256 + (a + b) / 2) / (a + b)).clamp(1, 255) as u8;
        let cost = |p: u8| a * bit_cost(false, p) as u64 + b * bit_cost(true, p) as u64;
        if cost(new) + 8 * 256 + (bit_cost(true, u) as u64) < cost(*v) + bit_cost(false, u) as u64 { *v = new; sent[i] = true; }
    }
    (p, sent)
}

/// groups macroblocks by how busy they are: (segment of each, quantiser index of each segment)
fn segment(src: &Yuv, q: i32) -> (Vec<u8>, Vec<i32>) {
    let mbw = src.mbw();
    let ys = mbw * 16;
    let n = src.y.len() / 256;
    let busy = par::fill(n, mbw, |i| {
        let at = i / mbw * 16 * ys + i % mbw * 16;
        (0..4).map(|b| {
            let (mut s, mut s2) = (0u32, 0u32);
            for r in 0..8 { for &v in &src.y[at + (b / 2 * 8 + r) * ys + b % 2 * 8..][..8] { s += v as u32; s2 += v as u32 * v as u32; } }
            (1.0 + (s2 - s * s / 64) as f32 / 64.0).log2()
        }).sum::<f32>() / 4.0
    });
    let (lo, hi) = busy.iter().fold((f32::MAX, 0f32), |(a, b), &v| (a.min(v), b.max(v)));
    let mean = busy.iter().map(|&v| v as f64).sum::<f64>() as f32 / n as f32;
    let mut c: [f32; 4] = std::array::from_fn(|k| lo + (hi - lo) * (k as f32 + 0.5) / 4.0);
    let near = |c: &[f32; 4], v: f32| (0..4).min_by(|&a, &b| (c[a] - v).abs().total_cmp(&(c[b] - v).abs())).unwrap();
    for _ in 0..6 {
        let mut s = [(0f64, 0f64); 4];
        for &v in &busy { let k = near(&c, v); s[k].0 += v as f64; s[k].1 += 1.0; }
        for k in 0..4 { if s[k].1 > 0.0 { c[k] = (s[k].0 / s[k].1) as f32; } }
    }
    // one quantiser index per doubling of variance: smooth areas, where errors show, get finer steps
    let qs: Vec<i32> = c.iter().map(|&c| (q + (c - mean).round().clamp(-12.0, 3.0) as i32).clamp(0, 127)).collect();
    if qs[0] == qs[3] { return (vec![0; n], vec![qs[0]]); }
    (busy.iter().map(|&v| near(&c, v) as u8).collect(), qs)
}

/// loop filter level per segment, by trying strengths on the kept rows against the source
fn filter_levels(src: &Yuv, rows: &[Row], bands: &[std::ops::Range<usize>], qs: &[i32]) -> Vec<i32> {
    const TRY: [i32; 7] = [0, 2, 4, 6, 8, 11, 14]; // eighths of a quarter of the ac step
    let level = |k: i32, q: i32| (AC_Q[q as usize] as i32 * k / 32).clamp(0, 63);
    let mbw = src.mbw();
    let (ys, cs) = (mbw * 16, mbw * 8);
    let err = par::map(TRY.len() * bands.len(), |i| {
        let (k, band) = (TRY[i / bands.len()], &bands[i % bands.len()]);
        let mut p = [vec![], vec![], vec![]];
        let mut f = vec![];
        for r in &rows[band.clone()] {
            for (p, r) in p.iter_mut().zip(r.planes.as_ref().unwrap()) { p.extend_from_slice(r); }
            f.extend(r.mbs.iter().map(|m| Filter { level: level(k, qs[m.seg as usize]), inner: !m.skip || m.y == B_PRED }));
        }
        let [y, u, v] = &mut p;
        loop_filter([y, u, v], mbw, &f, 0, false);
        let e = |a: &[u8], b: &[u8]| a.iter().zip(b).map(|(&a, &b)| { let d = a as i32 - b as i32; (d * d) as u32 as u64 }).sum::<u64>();
        e(&p[0], &src.y[band.start * 16 * ys..]) + e(&p[1], &src.u[band.start * 8 * cs..]) + e(&p[2], &src.v[band.start * 8 * cs..])
    });
    let sum: Vec<u64> = err.chunks(bands.len()).map(|c| c.iter().sum()).collect();
    let min = *sum.iter().min().unwrap();
    // block edges bother the eye more than the numbers say: take the strongest filter within 0.3 % of the best
    let k = (0..TRY.len()).rev().find(|&i| sum[i] <= min + min / 300).unwrap();
    qs.iter().map(|&q| level(TRY[k], q)).collect()
}

/// Encodes a picture as one VP8 key frame.
pub fn encode(src: &Yuv, quality: f32, effort: u8) -> Res<Vec<u8>> {
    let (mbw, mbh) = (src.mbw(), src.y.len() / 256 / src.mbw());
    // the quality scale libwebp made common: file size grows about evenly with it
    let c = quality / 100.0;
    let q = (127.0 * (1.0 - (if c < 0.75 { c * 2.0 / 3.0 } else { 2.0 * c - 1.0 }).cbrt())).round() as i32;
    let (seg_of, qs) = if effort > 0 { segment(src, q) } else { (vec![0; mbw * mbh], vec![q]) };
    let segs: Vec<Seg> = qs.iter().map(|&q| Seg::new(q)).collect();

    // up to four bands of rows answer for the whole picture when choosing the filter
    let bands: Vec<_> = if mbh <= 16 { vec![0..mbh] } else { (0..4).map(|b| { let a = (2 * b + 1) * mbh / 8 - 2; a..a + 4 }).collect() };
    let keep = |y: usize| bands.iter().any(|b| b.contains(&y));

    let mut costs = Costs::new(&COEF_DEFAULT);
    for _ in 0..if effort >= 4 { 2 } else { 1 } {
        let pass = Pass { src, seg_of: &seg_of, segs: &segs, costs: &costs, effort: effort.min(1) };
        let step = (mbh / 8).clamp(1, 8);
        let rows = par::map(mbh / step, |i| pass.row(i * step + step / 2, None, false));
        costs = Costs::new(&learn(&rows).0);
    }
    let mut rows = vec![];
    for left in (0..match effort { 6 => 3, 5 => 2, _ => 1 }).rev() {
        let pass = Pass { src, seg_of: &seg_of, segs: &segs, costs: &costs, effort };
        rows = pass.run(|y| left == 0 && keep(y));
        if left > 0 { costs = Costs::new(&learn(&rows).0); }
    }
    let mut first = header(src, &rows, &bands, &segs);
    if first.0.len() >= 1 << 19 {
        // the format stores the mode partition's size in 19 bits; whole-block modes always need less
        rows = Pass { src, seg_of: &seg_of, segs: &segs, costs: &costs, effort: 0 }.run(keep);
        first = header(src, &rows, &bands, &segs);
        if first.0.len() >= 1 << 19 { bail!("a {}x{} picture is too large for lossy WebP: split it or use lossless", src.w, src.h); }
    }
    let (first, probs) = first;

    let parts = 1usize << parts_log2(mbh);
    let flat: Vec<u8> = probs.iter().flatten().flatten().flatten().copied().collect();
    let part = par::map(parts, |i| {
        let mut e = BoolEnc::new();
        for r in rows[i.min(rows.len())..].iter().step_by(parts) {
            for &t in &r.tokens { e.put(t & ONE != 0, if t & CONST != 0 { t as u8 } else { flat[(t & 0x3fff) as usize] }); }
        }
        e.finish()
    });
    let mut out = vec![];
    let tag = 1 << 4 | (first.len() as u32) << 5; // key frame, profile 0, shown
    out.extend_from_slice(&tag.to_le_bytes()[..3]);
    out.extend_from_slice(&[0x9d, 1, 0x2a]);
    out.extend_from_slice(&(src.w as u16).to_le_bytes());
    out.extend_from_slice(&(src.h as u16).to_le_bytes());
    out.extend(first);
    for p in &part[..parts - 1] {
        if p.len() >= 1 << 24 { bail!("a {}x{} picture at quality {quality} is too large for lossy WebP: lower the quality", src.w, src.h); }
        out.extend_from_slice(&(p.len() as u32).to_le_bytes()[..3]);
    }
    for p in part { out.extend(p); }
    Ok(out)
}
/// small pictures keep one partition: each costs a few bytes
fn parts_log2(mbh: usize) -> u32 { if mbh >= 32 { 3 } else if mbh >= 16 { 1 } else { 0 } }

/// the first partition (all settings and modes) and the probabilities it announces
fn header(src: &Yuv, rows: &[Row], bands: &[std::ops::Range<usize>], segs: &[Seg]) -> (Vec<u8>, Probs) {
    let (probs, sent) = learn(rows);
    let qs: Vec<i32> = segs.iter().map(|s| s.q).collect();
    let levels = filter_levels(src, rows, bands, &qs);
    let mbs = || rows.iter().flat_map(|r| &r.mbs);
    let prob = |zeros: usize, n: usize| if n == 0 { 255 } else { ((zeros * 256 + n / 2) / n).clamp(1, 255) as u8 };
    let mut e = BoolEnc::new();
    e.num(0, 2); // colour space, clamping
    let mut seg_p = [255u8; 3];
    e.put(segs.len() > 1, 128);
    if segs.len() > 1 {
        let mut n = [0usize; 4];
        for m in mbs() { n[m.seg as usize] += 1; }
        seg_p = [prob(n[0] + n[1], n.iter().sum()), prob(n[0], n[0] + n[1]), prob(n[2], n[2] + n[3])];
        e.num(0b111, 3); // map and data follow, absolute values
        for &q in &qs { e.opt_signed(q, 7); }
        for &l in &levels { e.opt_signed(l, 6); }
        for p in seg_p { e.put(p != 255, 128); if p != 255 { e.num(p as u32, 8); } }
    }
    e.put(false, 128); // normal filter
    e.num(*levels.iter().max().unwrap() as u32, 6);
    e.num(0, 3); // sharpness
    e.put(false, 128); // no filter deltas
    e.num(parts_log2(rows.len()), 2);
    e.num(qs[0] as u32, 7);
    for d in DELTAS { e.opt_signed(d, 4); }
    e.put(false, 128); // probabilities are not kept for a next frame
    for (i, &p) in probs.iter().flatten().flatten().flatten().enumerate() {
        e.put(sent[i], COEF_UPDATE[i / 264][i / 33 % 8][i / 11 % 3][i % 11]);
        if sent[i] { e.num(p as u32, 8); }
    }
    let skip_p = prob(mbs().filter(|m| !m.skip).count(), mbs().count());
    e.put(true, 128);
    e.num(skip_p as u32, 8);
    let mut top = vec![0u8; src.mbw() * 4];
    for r in rows {
        let mut left = [0u8; 4];
        for (m, top) in r.mbs.iter().zip(top.chunks_exact_mut(4)) {
            if segs.len() > 1 { e.put(m.seg > 1, seg_p[0]); e.put(m.seg & 1 != 0, seg_p[1 + (m.seg > 1) as usize]); }
            e.put(m.skip, skip_p);
            e.put(m.y != B_PRED, 145);
            if m.y == B_PRED {
                for (i, &b) in m.bm.iter().enumerate() {
                    let p = &BMODE_PROB[top[i % 4] as usize][left[i / 4] as usize];
                    for &(n, bit) in BMODE_PATH[b as usize] { e.put(bit, p[n as usize]); }
                    (top[i % 4], left[i / 4]) = (b, b);
                }
            } else {
                e.put(m.y == TM || m.y == HE, 156);
                if m.y == TM || m.y == HE { e.put(m.y == TM, 128); } else { e.put(m.y == VE, 163); }
                top.fill(m.y);
                left = [m.y; 4];
            }
            e.put(m.uv != DC, 142);
            if m.uv != DC { e.put(m.uv != VE, 114); if m.uv != VE { e.put(m.uv == TM, 183); } }
        }
    }
    (e.finish(), probs)
}

#[cfg(test)]
mod tests {
    /// the prices decide every mode and level, so the table must hold the exact rounded logarithms
    #[test]
    fn bit_prices_are_rounded_logarithms() {
        for p in 0..=255u8 {
            let zero = p as f32 / 256.0;
            assert_eq!(super::bit_cost(false, p), (-zero.log2() * 256.0).round() as u32);
            assert_eq!(super::bit_cost(true, p), (-(1.0 - zero).log2() * 256.0).round() as u32);
        }
    }
}
