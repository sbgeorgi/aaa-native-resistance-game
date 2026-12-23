//! Packs the true chart outlines, grown by half the margin, on a grid of bits. A chart is tested against 64 positions per word, so
//! every position is tried and holes fill up. The scale is searched; several orders and goals run side by side and the best wins.
use crate::{topo::*, Pack, Packed};
use base::*;
use std::collections::HashMap;

/// the scale search lets charts pile up this far past the top to learn how much too large the scale was
const fn rows(words: usize) -> usize { words * 80 }
const LEVELS: usize = 11;
/// heights of the blocks of rows whose longest free run is known: 4 << i rows, one block every 1 << i rows
const BLOCKS: usize = 5;
/// passes of the scale search; each one tries several orders side by side
const PASSES: usize = 9;
const FINE_PASSES: usize = 5;

/// a chart in one orientation as spans of cells per row
#[derive(Default)]
struct Mask {
    w: usize, h: usize, cells: usize,
    /// (row, first, last + 1), rows most likely to collide first
    spans: Vec<(u32, u32, u32)>,
    /// widest span: its row and width
    wide: (u32, u32),
    /// width of the widest span in row 0
    first: u32,
    /// lowest taken row per column
    floor: Vec<u32>,
    /// charts whose masks are equal have the same number
    shape: usize,
    /// the widest column of cells inside the chart that is sure to cover a whole block of rows: (block size, its lowest row, width), largest first
    core: Vec<(usize, usize, u32)>,
}

/// W words a row
struct Atlas<const W: usize> {
    /// row `k * rows + row`, bit x: any of x..x + 2^k is taken. Bits whose run would leave the row are noise: they mix in the row behind,
    /// and no valid place asks for them
    lv: Vec<u64>,
    /// longest free run per row
    free: Vec<u32>,
    /// per block size: the rows of each block together, W words each, and their longest free run
    block: [Vec<u64>; BLOCKS], room: [Vec<u32>; BLOCKS],
    /// per column, the first row above everything placed there
    sky: Vec<u32>,
    /// rows below this are full
    low: usize,
}
struct Spot { x: u32, y: u32, turn: u8 }

/// bit x of the result = bit x + by of the row that starts at word `at`
#[inline(always)] fn down<const W: usize>(lv: &[u64], at: usize, by: usize) -> [u64; W] {
    let (s, r) = (&lv[at + by / 64..at + by / 64 + W + 1], by % 64);
    let (a, b): (&[u64; W], &[u64; W]) = (s[..W].try_into().unwrap(), s[1..].try_into().unwrap());
    std::array::from_fn(|i| a[i] >> r | b[i] << 1 << (63 - r))
}
fn set(row: &mut [u64], a: usize, b: usize) {
    for i in a / 64..b.div_ceil(64) {
        let (l, h) = (a.max(i * 64) - i * 64, b.min(i * 64 + 64) - i * 64);
        row[i] |= (u64::MAX >> (64 - (h - l))) << l;
    }
}

impl<const W: usize> Atlas<W> {
    const G: usize = W * 64;
    const ROWS: usize = rows(W);
    fn new() -> Self { Atlas { lv: vec![0; (Self::ROWS * LEVELS + 1) * W + 1], free: vec![Self::G as u32; Self::ROWS], sky: vec![0; Self::G], low: 0,
        block: std::array::from_fn(|i| vec![0; (Self::ROWS >> i) * W]), room: std::array::from_fn(|i| vec![Self::G as u32; Self::ROWS >> i]) } }
    /// lowest free place with its row in from..end; of the gaps in that row the leftmost, or with `snug` the one that buries least
    fn find(&self, m: &Mask, from: usize, end: usize, snug: bool) -> Option<(usize, usize)> {
        let mut edge = [0u64; W];
        if m.w > 1 { set(&mut edge, Self::G + 1 - m.w, Self::G); }
        let mut y = self.low.max(from);
        let end = end.min(Self::ROWS + 1 - m.h);
        'row: while y < end {
            for &(i, from, w) in &m.core {
                let b = (y + from).div_ceil(1 << i);
                // every row up to there would put the core onto the same block
                if self.room[i][b] < w { y = (b << i) + 1 - from; continue 'row; }
            }
            y += 1;
            let y = y - 1;
            if self.free[y + m.wide.0 as usize] < m.wide.1 || self.free[y] < m.first { continue; }
            let mut no = edge;
            // only the words that still have a free position: after the first spans that is one or two
            let (mut l, mut h) = (0, W);
            for &(r, a, b) in &m.spans {
                let k = (b - a).ilog2() as usize;
                let s = (k * Self::ROWS + y + r as usize) * W;
                let b = b as usize - (1 << k);
                if h - l > W / 2 {
                    let (p, q): ([u64; W], [u64; W]) = (down(&self.lv, s, a as usize), down(&self.lv, s, b));
                    for i in 0..W { no[i] |= p[i] | q[i]; }
                } else {
                    let at = |i: usize, by: usize| { let q = s + i + by / 64; self.lv[q] >> (by % 64) | self.lv[q + 1] << 1 << (63 - by % 64) };
                    for i in l..h { no[i] |= at(i, a as usize) | at(i, b); }
                }
                while l < h && no[l] == u64::MAX { l += 1; }
                while l < h && no[h - 1] == u64::MAX { h -= 1; }
                if l == h { continue 'row; }
            }
            // a gap starts at each free position whose left neighbour is taken
            let mut left = 1;
            let mut best = (usize::MAX, 0);
            for (i, w) in no.iter().enumerate() {
                let mut starts = !w & (w << 1 | left);
                left = w >> 63;
                while starts != 0 {
                    let x = i * 64 + starts.trailing_zeros() as usize;
                    if !snug { return Some((x, y)); }
                    starts &= starts - 1;
                    best = best.min((self.buried(m, x, y), x));
                }
            }
            return Some((best.1, y));
        }
        None
    }
    /// free cells that would end up under the chart
    fn buried(&self, m: &Mask, x: usize, y: usize) -> usize {
        m.floor.iter().zip(&self.sky[x..]).map(|(&f, &s)| (y as u32 + f).saturating_sub(s) as usize).sum()
    }
    fn put(&mut self, m: &Mask, x: usize, y: usize) {
        for &(r, a, b) in &m.spans {
            let top = (y as u32) + r + 1;
            set(&mut self.lv[(y + r as usize) * W..], x + a as usize, x + b as usize);
            for s in &mut self.sky[x + a as usize..x + b as usize] { *s = (*s).max(top); }
        }
        for k in 1..LEVELS.min(W.ilog2() as usize + 7) { for r in y..y + m.h {
            let (from, to) = (((k - 1) * Self::ROWS + r) * W, (k * Self::ROWS + r) * W);
            let t: [u64; W] = down(&self.lv, from, 1 << (k - 1));
            for i in 0..W { self.lv[to + i] = self.lv[from + i] | t[i]; }
        } }
        for r in y..y + m.h { self.free[r] = longest(&self.lv[r * W..r * W + W]); }
        for i in 0..BLOCKS {
            for b in ((y + 1).saturating_sub(4 << i).div_ceil(1 << i)..((y + m.h - 1) >> i) + 1).take_while(|b| (b << i) + (4 << i) <= Self::ROWS) {
                let or: [u64; W] = if i == 0 { std::array::from_fn(|w| (0..4).fold(0, |s, r| s | self.lv[(b + r) * W + w])) }
                    else { std::array::from_fn(|w| self.block[i - 1][2 * b * W + w] | self.block[i - 1][(2 * b + 4) * W + w]) };
                self.block[i][b * W..b * W + W].copy_from_slice(&or);
                self.room[i][b] = longest(&or);
            }
        }
        while self.low < Self::ROWS && self.free[self.low] == 0 { self.low += 1; }
    }
}

/// longest run of zeros
fn longest(row: &[u64]) -> u32 {
    let (mut run, mut max) = (0, 0);
    for &w in row {
        if w == 0 { run += 64; continue; }
        max = max.max(run + w.trailing_zeros());
        let mut v = w >> w.trailing_zeros();
        loop {
            let o = v.trailing_ones();
            v = if o == 64 { 0 } else { v >> o };
            if v == 0 { break; }
            max = max.max(v.trailing_zeros());
            v >>= v.trailing_zeros();
        }
        run = w.leading_zeros();
    }
    max.max(run)
}

/// the widest part of (triangle grown by a disc of radius r) between heights y0 and y1
fn extent(p: &[V2; 3], r: f32, y0: f32, y1: f32) -> (f32, f32) {
    let side = |s: f32| {
        let far = (0..3).max_by(|&i, &j| (p[i].x * s).total_cmp(&(p[j].x * s))).unwrap();
        if p[far].y >= y0 && p[far].y <= y1 { return p[far].x * s + r; }
        let y = if p[far].y < y0 { y0 } else { y1 };
        let mut x = f32::NEG_INFINITY;
        for i in 0..3 {
            let (a, b) = (p[i], p[(i + 1) % 3]);
            let d = y - a.y;
            if d.abs() <= r { x = x.max(a.x * s + (r * r - d * d).sqrt()); }
            let e = b - a;
            if e.y.abs() < 1e-9 { continue; }
            let n = v2(e.y, -e.x) * (r * s * e.y.signum() / e.len());
            let t = (y - a.y - n.y) / e.y;
            if (0.0..=1.0).contains(&t) { x = x.max((a.x + n.x + e.x * t) * s); }
        }
        x
    };
    (-side(-1.0), side(1.0))
}

/// a chart's four orientations; `None` if it cannot fit the grid. Points in cells.
fn masks<const W: usize>(tris: &[[V2; 3]], k: f32, r: f32, turns: usize) -> Option<[Mask; 4]> {
    let g = (W * 64) as f32;
    let (mut lo, mut hi) = (V2::splat(f32::INFINITY), V2::splat(f32::NEG_INFINITY));
    for p in tris.iter().flatten() { lo = lo.min(*p * k); hi = hi.max(*p * k); }
    let size = hi - lo + V2::splat(2.0 * r);
    if !(size.x <= g && size.y <= g) { return None; }
    let (w, h) = ((size.x.ceil() as usize).max(1), (size.y.ceil() as usize).max(1));
    let mut row = vec![[0u64; W]; h];
    let mut col = vec![[0u64; W]; w];
    let off = V2::splat(r) - lo;
    for t in tris {
        let p = t.map(|p| p * k + off);
        let (y0, y1) = (p[0].y.min(p[1].y).min(p[2].y) - r, p[0].y.max(p[1].y).max(p[2].y) + r);
        for (j, line) in row.iter_mut().enumerate().take((y1.ceil().max(1.0) as usize).min(h)).skip((y0.max(0.0) as usize).min(h - 1)) {
            let (a, b) = extent(&p, r, (j as f32).max(y0), (j as f32 + 1.0).min(y1));
            if a > b { continue; }
            let a = (a.max(0.0) as usize).min(w - 1);
            set(line, a, (b.ceil() as usize).clamp(a + 1, w));
        }
    }
    if turns > 1 { for (j, line) in row.iter().enumerate() { for (i, c) in col.iter_mut().enumerate() { if line[i / 64] >> (i % 64) & 1 > 0 { c[j / 64] |= 1 << (j % 64); } } } }
    let make = |bits: &[[u64; W]], w: usize, flip_x: bool, flip_y: bool| {
        let h = bits.len();
        let mut m = Mask { w, h, floor: vec![h as u32; w], ..Default::default() };
        for (j, line) in bits.iter().enumerate() {
            let y = if flip_y { h - 1 - j } else { j } as u32;
            let mut x = 0;
            let bit = |x: usize| line[x / 64] >> (x % 64) & 1 > 0;
            while x < w {
                if !bit(x) { x += 1; continue; }
                let a = x;
                while x < w && bit(x) { x += 1; }
                m.cells += x - a;
                let (a, b) = if flip_x { (w - x, w - a) } else { (a, x) };
                m.spans.push((y, a as u32, b as u32));
                let n = (b - a) as u32;
                if n > m.wide.1 { m.wide = (y, n); }
                if y == 0 { m.first = m.first.max(n); }
                for f in &mut m.floor[a..b] { *f = (*f).min(y); }
            }
        }
        // widest span per row, then what 2, 4, 8.. rows in a row have in common
        let mut run = vec![(0u32, 0u32); h];
        for &(y, a, b) in &m.spans { let s = &mut run[y as usize]; if b - a > s.1 - s.0 { *s = (a, b); } }
        let both = |s: (u32, u32), t: (u32, u32)| { let a = s.0.max(t.0); (a, s.1.min(t.1).max(a)) };
        for j in 1.. {
            // now over n rows; a stretch of 5/4 n - 1 rows always holds a block of n
            let n = 1 << j;
            if n > h { break; }
            run = (0..=h - n).map(|y| both(run[y], run[y + n / 2])).collect();
            if j < 2 || j - 2 >= BLOCKS { continue; }
            let more = n / 4 - 1;
            if n + more > h { break; }
            let (w, y) = (0..=h - n - more).map(|y| { let s = both(run[y], run[y + more]); (s.1 - s.0, y) }).max().unwrap();
            if w > 1 { m.core.push((j - 2, y, w)); }
        }
        m.core.reverse();
        // the widest first, then top and bottom, then ever finer steps between
        let wide = m.wide.0;
        m.spans.sort_by_key(|s| { let y = s.0; (std::cmp::Reverse(if y == wide { 33 } else if y as usize == h - 1 { 32 } else { y.trailing_zeros() }), y, s.1) });
        m
    };
    let first = make(&row, w, false, false);
    if turns == 1 { return Some([first, Mask::default(), Mask::default(), Mask::default()]); }
    // quarter turns counter-clockwise: (x, y) -> (h - y, x) -> (w - x, h - y) -> (y, w - x)
    let quarter = [make(&col, h, true, false), make(&row, w, true, true), make(&col, h, false, true)];
    let [a, b, c] = quarter;
    Some([first, a, b, c])
}

struct Item { tris: Vec<[V2; 3]>, id: u32, dir: V2, turns: usize, area: f32, wide: f32, round: f32 }

pub fn run(uv: &mut [V2], chart: &[u32], density: &[f32], o: &Pack) -> Res<Packed> {
    let mut list: Vec<Vec<u32>> = vec![vec![]; density.len()];
    for (t, &c) in chart.iter().enumerate() { list[c as usize].push(t as u32); }
    let used: Vec<u32> = (0..density.len() as u32).filter(|&c| !list[c as usize].is_empty()).collect();
    let src = &*uv;
    let items: Vec<Item> = par::map(used.len(), |i| {
        let id = used[i];
        let mut tris: Vec<[V2; 3]> = list[id as usize].iter().map(|&t| [0, 1, 2].map(|k| src[t as usize * 3 + k] * density[id as usize])).collect();
        let flat: Vec<V2> = tris.iter().flatten().copied().collect();
        let (dir, w, h) = if o.rotate { min_rect(&flat) } else { (v2(1.0, 0.0), 0.0, 0.0) };
        for p in tris.iter_mut().flatten() { *p = turn(*p, dir); }
        let area = tris.iter().map(|t| area(t).abs()).sum::<f32>();
        // a rectangle looks the same upside down
        let turns = if !o.rotate { 1 } else if area > 0.97 * w * h { 2 } else { 4 };
        Item { id, dir, turns, area, wide: w.max(h), round: w + h, tris }
    });
    let total: f32 = items.iter().map(|i| i.area).sum();
    if items.is_empty() || !(total > 0.0) {
        // nothing to texture, but uvs outside the atlas would still upset whoever reads them
        uv.fill(V2::splat(0.5));
        return Ok(Packed { px_per_m: 0.0, fill: 0.0, overlaps: 0 });
    }
    // margins alone are disjoint discs, and a chart takes a cell of the finest grid at least: beyond that no search can succeed
    let disc = std::f32::consts::PI * (o.margin_px as f32 * 0.5 / o.size_px as f32).powi(2);
    let room = items.len() as f32 * disc.max(1.0 / (1 << 20) as f32) <= 1.0;
    // the fine grid wastes less on rounding: a few more passes from where the coarse one ended
    let best = if !room { None } else { match search::<8>(&items, total, o, None, PASSES) {
        Some(f) if fill_at(total, f.0) >= o.fill_target => Some(f),
        f => { let n = if f.is_some() { FINE_PASSES } else { PASSES }; search::<16>(&items, total, o, f, n) }
    } };
    let Some((k, grid, spots)) = best else {
        bail!("{} charts with a {} px margin do not fit a {} px atlas: raise size_px, lower margin_px or merge charts (larger angle_deg or max_stretch in unwrap)", items.len(), o.margin_px, o.size_px)
    };
    let (k, r) = (k * grid, o.margin_px as f32 * 0.5 / o.size_px as f32 * grid);

    for (it, s) in items.iter().zip(&spots) {
        let mut lo = V2::splat(f32::INFINITY);
        let mut hi = V2::splat(f32::NEG_INFINITY);
        for p in it.tris.iter().flatten() { lo = lo.min(*p * k); hi = hi.max(*p * k); }
        // the mask's own size in whole cells: quarter turns are about its grid, not the outline
        let size = hi - lo + V2::splat(2.0 * r);
        let (w, h) = (size.x.ceil().max(1.0), size.y.ceil().max(1.0));
        let at = v2(s.x as f32, s.y as f32);
        for &t in &list[it.id as usize] { for c in 0..3 {
            let p = turn(uv[t as usize * 3 + c] * density[it.id as usize], it.dir) * k + V2::splat(r) - lo;
            let p = match s.turn { 0 => p, 1 => v2(h - p.y, p.x), 2 => v2(w - p.x, h - p.y), _ => v2(p.y, w - p.x) };
            uv[t as usize * 3 + c] = (p + at) / grid;
        } }
    }
    Ok(Packed { px_per_m: k / grid * o.size_px as f32, fill: fill_at(total, k / grid), overlaps: overlaps(uv, o.size_px as usize) })
}

/// scale (atlas widths per unit), grid cells a side, places
type Best = (f32, f32, Vec<Spot>);
fn fill_at(total: f32, k: f32) -> f32 { total * k * k }

/// the largest scale at which every chart fits; `good` is what a coarser grid found
fn search<const W: usize>(items: &[Item], total: f32, o: &Pack, mut good: Option<Best>, passes: usize) -> Option<Best> {
    let g = (W * 64) as f32;
    let r = o.margin_px as f32 * 0.5 / o.size_px as f32; // in atlas widths, like k
    let longest = items.iter().map(|i| i.wide).fold(0.0, f32::max);
    let most = if longest > 0.0 { (1.0 - 2.0 * r) * 0.9999 / longest } else { f32::INFINITY };
    // share of the atlas taken by charts, margins and rounding to cells; and the scale that takes a given share
    let round: f32 = items.iter().map(|i| 2.0 * i.round.max(2.0 * i.area.sqrt())).sum();
    let rim = |g: f32| round * (r + 0.3 / g);
    let taken = |k: f32, g: f32| total * k * k + rim(g) * k + items.len() as f32 * 4.0 * r * r;
    let scale = |share: f32| {
        let (b, c) = (rim(g), items.len() as f32 * 4.0 * r * r - share);
        if c < 0.0 { (-b + (b * b - 4.0 * total * c).sqrt()) / (2.0 * total) } else { 0.1 / total.sqrt() }
    };
    let mut k = scale(good.as_ref().map_or(0.9, |b| taken(b.0, b.1) * 1.005)).min(most);
    let mut up = 0.012;
    // the order that did best so far, as sizes; later passes try variations of it
    let mut rank: Vec<f32> = items.iter().map(|i| i.area.sqrt() + 0.2 * i.wide).collect();
    let mut best = f32::INFINITY;
    // many charts average out: new orders gain little and cost much
    let tries = (3200 / items.len()).clamp(8, 32);
    let mut tired = 0;
    for pass in 0..40 {
        let mut set: Option<Vec<[Mask; 4]>> = par::map(items.len(), |i| masks::<W>(&items[i].tris, k * g, r * g, items[i].turns)).into_iter().collect();
        if let Some(set) = &mut set {
            let mut seen = HashMap::new();
            let shape: Vec<usize> = set.iter().flatten().map(|m| { let n = seen.len(); *seen.entry((m.w, &m.spans)).or_insert(n) }).collect();
            for (m, n) in set.iter_mut().flatten().zip(shape) { m.shape = n; }
        }
        // new random orders each time, so that a scale that failed narrowly gets fresh chances
        let tries = if let Some(set) = &set { par::map(tries, |t| arrange::<W>(items, set, t, pass, &rank)) } else { vec![] };
        let top = tries.iter().enumerate().filter_map(|(i, t)| t.as_ref().map(|t| (t.0, i))).min();
        let high = top.map_or(rows(W) as f32 * 1.1, |t| t.0 as f32);
        if let Some((_, i)) = top { if high / k / k < best || pass == 0 { best = high / k / k; rank.clone_from(&tries[i].as_ref().unwrap().2); } }
        // the scale at which this layout would just fill the atlas
        let fits = scale(taken(k, g) * g / high);
        if high <= g {
            good = Some((k, g, tries.into_iter().nth(top.unwrap().1).flatten().unwrap().1));
            if fill_at(total, k) >= o.fill_target || k >= most { break; }
            up = (fits / k - 1.0).max(0.004);
        } else {
            if up <= 0.002 { tired += 1; }
            up = (up * 0.5).max(0.002);
        }
        if good.is_some() && (pass + 1 >= passes || tired * items.len() >= 400) { break; }
        // a failure at one scale only says that these orders failed: later passes ask for less, never for nothing
        k = good.as_ref().map_or(fits.min(k * 0.997), |b| b.0 * (1.0 + up)).min(most);
    }
    good
}

/// places every chart; returns the height reached and the places
fn arrange<const W: usize>(items: &[Item], set: &[[Mask; 4]], how: usize, seed: usize, rank: &[f32]) -> Option<(usize, Vec<Spot>, Vec<f32>)> {
    let mut rng = ((seed << 8 | how) as u64).wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1;
    let mut noise = |a: f32| { rng ^= rng << 13; rng ^= rng >> 7; rng ^= rng << 17; 1.0 + a * ((rng >> 40) as f32 / (1u64 << 24) as f32 - 0.5) };
    let jitter = if seed == 0 && how < 8 { 0.0 } else { [0.05, 0.1, 0.2, 0.4, 0.6, 0.8, 1.0, 1.4][how / 4 % 8] };
    let rank: Vec<f32> = rank.iter().map(|r| r * noise(jitter)).collect();
    let mut order: Vec<usize> = (0..items.len()).collect();
    order.sort_by(|&a, &b| rank[b].total_cmp(&rank[a]).then(a.cmp(&b)));
    // goal: lowest top edge, or lowest middle
    let lift = [2.0, 1.0][how % 2];
    // and how much burying free cells counts
    let bury = [0.0, 0.5, 1.0, 2.0][how / 2 % 4];
    let mut atlas = Atlas::<W>::new();
    let mut spots: Vec<Spot> = items.iter().map(|_| Spot { x: 0, y: 0, turn: 0 }).collect();
    let mut top = 0;
    // the atlas only fills up: rows that had no place for a shape never will again
    let mut from = vec![0; items.len() * 4];
    for i in order {
        let mut best: Option<(f32, usize, usize, u8)> = None; // score, x, y, turn
        for t in 0..items[i].turns {
            let m = &set[i][t];
            let own = lift * m.h as f32;
            let end = best.map_or(rows(W), |b| ((b.0 - own) * 0.5).max(0.0).ceil() as usize);
            let spot = atlas.find(m, from[m.shape], end, bury > 0.0);
            from[m.shape] = spot.map_or(end.max(from[m.shape]), |s| s.1);
            if let Some((x, y)) = spot {
                let score = 2.0 * y as f32 + own + if bury > 0.0 { bury * atlas.buried(m, x, y) as f32 / m.w as f32 } else { 0.0 };
                if best.is_none_or(|b| score < b.0) { best = Some((score, x, y, t as u8)); }
            }
        }
        let (_, x, y, t) = best?;
        let m = &set[i][t as usize];
        atlas.put(m, x, y);
        top = top.max(y + m.h);
        spots[i] = Spot { x: x as u32, y: y as u32, turn: t };
    }
    Some((top, spots, rank))
}

/// texels whose centre lies in more than one triangle, on exact integer edges (shared edges belong to one side); a triangle with a uv that is no number covers none
pub fn overlaps(uv: &[V2], size: usize) -> u32 {
    const BAND: usize = 64;
    let snap = |x: f32| (x as f64 * size as f64 * 256.0).round().clamp(-1e18, 1e18) as i64;
    let mut band: Vec<Vec<u32>> = vec![vec![]; size.div_ceil(BAND)];
    let rows = |t: &[V2]| {
        let (a, b) = (t[0].y.min(t[1].y).min(t[2].y) * size as f32, t[0].y.max(t[1].y).max(t[2].y) * size as f32);
        (a.max(0.0) as usize, (b.clamp(0.0, size as f32).ceil() as usize + 1).min(size))
    };
    for (i, t) in uv.chunks_exact(3).enumerate() { let (a, b) = rows(t); if a < b { for l in &mut band[a / BAND..b.div_ceil(BAND)] { l.push(i as u32); } } }
    par::map(band.len(), |b| {
        let mut hit = vec![0u8; size * BAND];
        for &i in &band[b] {
            let t = &uv[i as usize * 3..i as usize * 3 + 3];
            let p: [(i64, i64); 3] = [0, 1, 2].map(|k| (snap(t[k].x), snap(t[k].y)));
            if !t.iter().all(|p| p.finite()) { continue; }
            // i64 holds the products of points up to 2^30 steps away, 256 atlas widths at the largest size
            macro_rules! cover { ($int:ty) => {{
                let mut p = p.map(|p| (p.0 as $int, p.1 as $int));
                let turn = (p[1].0 - p[0].0) * (p[2].1 - p[0].1) - (p[1].1 - p[0].1) * (p[2].0 - p[0].0);
                if turn == 0 { continue; }
                if turn < 0 { p.swap(1, 2); }
                let (ya, yb) = rows(t);
                for y in ya.max(b * BAND)..yb.min((b + 1) * BAND) {
                    let cy = y as $int * 256 + 128;
                    // inside is a run of texels: cut it down edge by edge
                    let (mut l, mut h) = (0, size as $int);
                    for k in 0..3 {
                        let (a, c) = (p[k], p[(k + 1) % 3]);
                        let (dx, dy) = (c.0 - a.0, c.1 - a.1);
                        // dx * (cy - ay) - dy * (x - ax) > 0, or = 0 on a left or bottom edge
                        let own = (dy < 0 || (dy == 0 && dx > 0)) as $int;
                        let f = dx * (cy - a.1) + dy * a.0 - dy * 128 + own - 1; // need f - 256 * dy * i >= 0
                        if dy == 0 { if f < 0 { h = 0; } } else if dy > 0 { h = h.min(f.div_euclid(256 * dy) + 1); } else { l = l.max(-f.div_euclid(256 * -dy)); }
                    }
                    for x in l..h { let q = &mut hit[(y - b * BAND) * size + x as usize]; *q = q.saturating_add(1); }
                }
            }} }
            if p.iter().all(|p| p.0.abs().max(p.1.abs()) < 1 << 30) { cover!(i64) } else { cover!(i128) }
        }
        hit.iter().filter(|&&n| n > 1).count() as u32
    }).into_iter().sum()
}
