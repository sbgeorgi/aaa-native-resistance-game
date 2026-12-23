//! VP8L (lossless) encoder. Everything that is per pixel or per tile runs in parallel; only parsing and bit writing are serial.
use crate::bits::BitW;
use crate::tables::NEAR;
use crate::vp8l_dec::{delta, predict, LEN_ORDER};
use base::par;

const MAX_LEN: usize = 4096;
const WINDOW: usize = (1 << 20) - 120;
/// A histogram holds green + length + cache symbols, then red, blue, alpha (256 each) and distance (40): the last four are
/// TAIL long. Cache symbols start at CACHE.
const CACHE: usize = 280;
const TAIL: usize = 808;

#[inline(always)] fn sub(a: u32, b: u32) -> u32 {
    ((a | 0x00ff00ff).wrapping_sub(b & 0xff00ff00) & 0xff00ff00) | ((a | 0xff00ff00).wrapping_sub(b & 0xff00ff) & 0xff00ff)
}
/// symbol, extra bit count and extra bits of a length or distance code v >= 1
#[inline(always)] fn prefix(v: usize) -> (usize, u32, u32) {
    let v = v as u32 - 1;
    if v < 4 { return (v as usize, 0, 0); }
    let hb = 31 - v.leading_zeros();
    ((2 * hb + (v >> (hb - 1) & 1)) as usize, hb - 1, v & ((1 << (hb - 1)) - 1))
}
#[inline(always)] fn slot(v: u32, bits: u32) -> usize { (v.wrapping_mul(0x1e35a7bd) >> (32 - bits)) as usize }

/// v * log2(v)
fn vlog(v: u32) -> f32 {
    static T: std::sync::OnceLock<Vec<f32>> = std::sync::OnceLock::new();
    let t = T.get_or_init(|| (0..4096).map(|v| if v < 2 { 0.0 } else { v as f32 * (v as f32).log2() }).collect());
    if v < 4096 { t[v as usize] } else { v as f32 * (v as f32).log2() }
}
/// ideal bits of a symbol set plus a rough price for its code table
fn bits_of(h: &[u32]) -> f32 {
    let (mut n, mut s, mut used) = (0u32, 0.0, 0u32);
    for &c in h { if c > 0 { n += c; s += vlog(c); used += 1; } }
    if used < 2 { 0.0 } else { vlog(n) - s + 20.0 + 4.0 * used as f32 }
}
fn parts(h: &[u32]) -> [&[u32]; 5] {
    let g = h.len() - TAIL;
    let (a, r) = h.split_at(g);
    [a, &r[..256], &r[256..512], &r[512..768], &r[768..]]
}
fn hist_bits(h: &[u32]) -> f32 { parts(h).iter().map(|p| bits_of(p)).sum() }

/// Huffman code lengths no longer than `limit`; all zero when nothing is counted
fn lengths(count: &[u32], limit: u32) -> Vec<u8> {
    let mut len = vec![0u8; count.len()];
    let used: Vec<usize> = (0..count.len()).filter(|&i| count[i] > 0).collect();
    if used.len() < 2 { for i in used { len[i] = 1; } return len; }
    let mut floor = 1;
    loop {
        // two sorted queues: leaves and the nodes made from them, which come out in rising order
        let mut leaf: Vec<(u32, usize)> = used.iter().map(|&i| (count[i].max(floor), i)).collect();
        leaf.sort_unstable();
        let n = leaf.len();
        let (mut w, mut parent) = (leaf.iter().map(|l| l.0).collect::<Vec<_>>(), vec![0usize; 2 * n - 1]);
        let (mut a, mut b) = (0, n);
        for k in n..2 * n - 1 {
            let mut take = || { let i = if a < n && (b >= k || w[a] <= w[b]) { a += 1; a - 1 } else { b += 1; b - 1 }; parent[i] = k; w[i] };
            let s = take() + take();
            w.push(s);
        }
        let mut depth = vec![0u32; 2 * n - 1];
        for i in (0..2 * n - 2).rev() { depth[i] = depth[parent[i]] + 1; }
        if depth[..n].iter().all(|&d| d <= limit) {
            for (l, d) in leaf.iter().zip(&depth) { len[l.1] = *d as u8; }
            return len;
        }
        floor *= 2;
    }
}
/// (bits, length) per symbol, bits already reversed for the stream; a lone symbol costs nothing
fn codes(len: &[u8]) -> Vec<(u32, u32)> {
    if len.iter().filter(|&&l| l > 0).count() < 2 { return vec![(0, 0); len.len()]; }
    let mut next = [0u32; 17];
    for l in 1..16 { next[l + 1] = (next[l] + len.iter().filter(|&&v| v as usize == l).count() as u32) << 1; }
    len.iter().map(|&l| if l == 0 { (0, 0) } else { let c = next[l as usize]; next[l as usize] += 1; (c.reverse_bits() >> (32 - l as u32), l as u32) }).collect()
}
fn write_code(w: &mut BitW, len: &[u8]) {
    let used: Vec<usize> = (0..len.len()).filter(|&i| len[i] > 0).collect();
    if used.len() <= 2 && used.iter().all(|&i| i < 256) {
        let a = used.first().copied().unwrap_or(0) as u32;
        w.put(1, 1);
        w.put((used.len() == 2) as u32, 1);
        w.put((a > 1) as u32, 1);
        w.put(a, if a > 1 { 8 } else { 1 });
        if used.len() == 2 { w.put(used[1] as u32, 8); }
        return;
    }
    let mut seq: Vec<(usize, u32, u32)> = vec![];
    let (mut i, mut prev) = (0, 8);
    while i < len.len() {
        let v = len[i];
        let mut run = len[i..].iter().take_while(|&&l| l == v).count();
        i += run;
        if v == 0 {
            while run >= 11 { let k = run.min(138); seq.push((18, k as u32 - 11, 7)); run -= k; }
            if run >= 3 { seq.push((17, run as u32 - 3, 3)); run = 0; }
        } else {
            if v != prev { seq.push((v as usize, 0, 0)); run -= 1; prev = v; }
            while run >= 3 { let k = run.min(6); seq.push((16, k as u32 - 3, 2)); run -= k; }
        }
        for _ in 0..run { seq.push((v as usize, 0, 0)); }
    }
    let mut count = [0u32; 19];
    for s in &seq { count[s.0] += 1; }
    let cl = lengths(&count, 7);
    let c = codes(&cl);
    let n = LEN_ORDER.iter().rposition(|&i| cl[i] > 0).unwrap_or(0).max(3) + 1;
    w.put(0, 1);
    w.put(n as u32 - 4, 4);
    for &i in &LEN_ORDER[..n] { w.put(cl[i] as u32, 3); }
    // leave out the zeros at the end when saying so is shorter
    let keep = seq.iter().rposition(|s| s.0 != 0 && s.0 < 17).map_or(0, |p| p + 1);
    let tail: u32 = seq[keep..].iter().map(|s| c[s.0].1 + s.2).sum();
    let nb = (32 - (keep.max(2) as u32 - 2).leading_zeros()).max(2).next_multiple_of(2);
    let short = keep >= 2 && tail > 3 + nb;
    w.put(short as u32, 1);
    if short { w.put(nb / 2 - 1, 3); w.put(keep as u32 - 2, nb); }
    for s in &seq[..if short { keep } else { seq.len() }] { w.put(c[s.0].0, c[s.0].1); w.put(s.1, s.2); }
}

/// A run of the parse: len 1 is one pixel (literal or cache hit), more is a copy from `dist` back.
#[derive(Clone, Copy)]
struct Tok { len: u32, dist: u32 }

struct Dist { w: usize, near: [[u8; 17]; 8] }
impl Dist {
    fn new(w: usize) -> Dist {
        let mut near = [[0u8; 17]; 8];
        for (i, &(a, b)) in NEAR.iter().enumerate() { near[b as usize][(a + 8) as usize] = i as u8 + 1; }
        Dist { w, near }
    }
    #[inline] fn code(&self, d: usize) -> usize {
        let (x, y) = (d % self.w, d / self.w);
        if y < 8 && x <= 8 && self.near[y][x + 8] > 0 { return self.near[y][x + 8] as usize; }
        if y < 7 && self.w - x <= 8 && self.near[y + 1][8 + x - self.w] > 0 { return self.near[y + 1][8 + x - self.w] as usize; }
        d + 120
    }
}

/// longest earlier match of every pixel, packed len << 20 | dist
fn matches(px: &[u32], w: usize, tries: usize) -> Vec<u32> {
    let n = px.len();
    let bits = (usize::BITS - n.leading_zeros()).clamp(8, 18);
    // inside a run of one colour the key is how long it still lasts, or runs would fill the chains with themselves
    let mut run = 0u32;
    let mut head = vec![u32::MAX; 1 << bits];
    let mut prev = vec![u32::MAX; n];
    for i in 0..n.saturating_sub(1) {
        if run == 0 { run = px[i + 1..].iter().take_while(|&&p| p == px[i]).count() as u32; }
        let next = if run > 1 { run.min(MAX_LEN as u32) ^ 0x5bd1e995 } else { px[i + 1] };
        run = run.saturating_sub(1);
        let k = (px[i].wrapping_mul(0x9e3779b1) ^ next.wrapping_mul(0x85ebca6b)).wrapping_mul(0xc2b2ae35) >> (32 - bits);
        prev[i] = std::mem::replace(&mut head[k as usize], i as u32);
    }
    drop(head);
    let mut out = vec![0u32; n];
    par::chunks(&mut out, 1 << 14, |c, o| {
        let (mut len, mut dist) = (0usize, 0usize);
        for (k, o) in o.iter_mut().enumerate() {
            let i = (c << 14) + k;
            let max = (n - i).min(MAX_LEN);
            let run = |d: usize| px[i..i + max].iter().zip(&px[i - d..]).take_while(|(a, b)| a == b).count();
            // a match one pixel ago still holds here, one shorter; inside a long one there is nothing to look for
            len = len.saturating_sub(1);
            if len < 128 {
                if len > 0 { len = run(dist); }
                for d in [1, w] { if d <= i { let l = run(d); if l > len { (len, dist) = (l, d); } } }
                let mut j = prev[i];
                for _ in 0..tries {
                    if j == u32::MAX || i - j as usize > WINDOW || len >= max { break; }
                    let d = i - j as usize;
                    if px[i + len] == px[i + len - d] { let l = run(d); if l > len { (len, dist) = (l, d); } }
                    j = prev[j as usize];
                }
            }
            if len > 1 && dist <= WINDOW { *o = (len.min(MAX_LEN - 1) << 20 | dist) as u32; }
        }
    });
    out
}

fn count(h: &mut [u32], px: u32, t: Tok, hit: bool, cb: u32, d: &Dist) {
    let r = h.len() - TAIL;
    if t.len > 1 {
        h[256 + prefix(t.len as usize).0] += 1;
        h[r + 768 + prefix(d.code(t.dist as usize)).0] += 1;
    } else if hit { h[CACHE + slot(px, cb)] += 1; } else {
        for (o, s) in [(0, 8), (r, 16), (r + 256, 0), (r + 512, 24)] { h[o + (px >> s & 255) as usize] += 1; }
    }
}
/// which pixels the colour cache already holds; it depends on the pixels alone, not on the parse
fn hits(px: &[u32], cb: u32) -> Vec<bool> {
    if cb == 0 { return vec![false; px.len()]; }
    let mut c = vec![0u32; 1 << cb];
    px.iter().map(|&p| std::mem::replace(&mut c[slot(p, cb)], p) == p).collect()
}
fn hist_len(cb: u32) -> usize { CACHE + if cb > 0 { 1 << cb } else { 0 } + TAIL }
fn total(px: &[u32], toks: &[Tok], hit: &[bool], cb: u32, d: &Dist) -> Vec<u32> {
    let mut h = vec![0u32; hist_len(cb)];
    let mut i = 0;
    for &t in toks { count(&mut h, px[i], t, hit[i], cb, d); i += t.len as usize; }
    h
}

/// price in bits of every symbol under a histogram
fn prices(h: &[u32]) -> Vec<f32> {
    let mut out = Vec::with_capacity(h.len());
    for p in parts(h) {
        let n: u32 = p.iter().sum();
        let l = (n.max(1) as f32).log2();
        out.extend(p.iter().map(|&c| if c > 0 { l - (c as f32).log2() } else { l + 2.0 }));
    }
    out
}

/// cheapest parse under fixed prices
fn best_parse(px: &[u32], m: &[u32], hit: &[bool], cb: u32, h: &[u32], d: &Dist) -> Vec<Tok> {
    let p = prices(h);
    let r = h.len() - TAIL;
    let n = px.len();
    let mut cost = vec![f32::MAX; n + 1];
    let mut from = vec![Tok { len: 1, dist: 0 }; n + 1];
    cost[0] = 0.0;
    let len_price: Vec<f32> = (0..=MAX_LEN).map(|l| if l == 0 { 0.0 } else { let (s, e, _) = prefix(l); p[256 + s] + e as f32 }).collect();
    let mut last = (0, 0.0);
    for i in 0..n {
        let v = px[i];
        let c = cost[i];
        let lit = c + if hit[i] { p[CACHE + slot(v, cb)] } else {
            p[(v >> 8 & 255) as usize] + p[r + (v >> 16 & 255) as usize] + p[r + 256 + (v & 255) as usize] + p[r + 512 + (v >> 24) as usize]
        };
        if lit < cost[i + 1] { cost[i + 1] = lit; from[i + 1] = Tok { len: 1, dist: 0 }; }
        let (len, dist) = ((m[i] >> 20) as usize, m[i] & 0xfffff);
        if len < 2 { continue; }
        if last.0 != dist { let (s, e, _) = prefix(d.code(dist as usize)); last = (dist, p[r + 768 + s] + e as f32); }
        // the price only steps where the length symbol changes, so only the longest length of each symbol can win
        let mut l = len;
        while l > 1 {
            let t = c + last.1 + len_price[l];
            if t < cost[i + l] { cost[i + l] = t; from[i + l] = Tok { len: l as u32, dist }; }
            let (_, _, b) = prefix(l);
            l -= b as usize + 1;
        }
    }
    let (mut toks, mut i) = (vec![], n);
    while i > 0 { toks.push(from[i]); i -= from[i].len as usize; }
    toks.reverse();
    toks
}

/// groups tiles that code well together: seeds by entropy class, pairwise merging, then reassignment
fn cluster(tiles: &[Vec<u32>], rounds: usize) -> (Vec<u32>, Vec<Vec<u32>>) {
    let live: Vec<usize> = (0..tiles.len()).filter(|&i| tiles[i].iter().any(|&c| c > 0)).collect();
    let stat = par::map(live.len(), |i| {
        let p = parts(&tiles[live[i]]);
        [bits_of(p[0]), bits_of(p[1]), bits_of(p[2])]
    });
    let mut lo = [f32::MAX; 3];
    let mut hi = [0f32; 3];
    for s in &stat { for c in 0..3 { lo[c] = lo[c].min(s[c]); hi[c] = hi[c].max(s[c]); } }
    let mut bins: Vec<Vec<usize>> = vec![vec![]; 80];
    for (s, &t) in stat.iter().zip(&live) {
        let q = |c: usize, n: f32| ((s[c] - lo[c]) / (hi[c] - lo[c] + 1.0) * n) as usize;
        bins[q(0, 5.0) * 16 + q(1, 4.0) * 4 + q(2, 4.0)].push(t);
    }
    bins.retain(|b| !b.is_empty());
    let sum = |b: &[usize]| {
        let mut h = vec![0u32; tiles[0].len()];
        for &t in b { for (a, b) in h.iter_mut().zip(&tiles[t]) { *a += b; } }
        h
    };
    let mut hs: Vec<Vec<u32>> = par::map(bins.len(), |i| sum(&bins[i]));
    let mut map = vec![0u32; tiles.len()];
    for round in 0..=rounds {
        // merge the best pair while that saves bits
        let mut bits: Vec<f32> = par::map(hs.len(), |i| hist_bits(&hs[i]));
        let gain = |a: &[u32], b: &[u32], ba: f32, bb: f32| {
            let s: Vec<u32> = a.iter().zip(b).map(|(a, b)| a + b).collect();
            ba + bb - hist_bits(&s)
        };
        let mut g: Vec<Vec<f32>> = par::map(hs.len(), |i| (0..i).map(|j| gain(&hs[i], &hs[j], bits[i], bits[j])).collect());
        loop {
            let mut best = (0.0, 0, 0);
            for (i, r) in g.iter().enumerate() { for (j, &v) in r.iter().enumerate() { if v > best.0 { best = (v, i, j); } } }
            let (v, i, j) = best;
            if v <= 0.0 { break; }
            let b = hs.swap_remove(i);
            for (a, b) in hs[j].iter_mut().zip(b) { *a += b; }
            bits.swap_remove(i);
            bits[j] = hist_bits(&hs[j]);
            // the last histogram moved into slot i, so rows i and j are stale
            g.pop();
            let fresh = par::map(hs.len(), |k| [i, j].map(|t| if k == t || t >= hs.len() { 0.0 } else { gain(&hs[k], &hs[t], bits[k], bits[t]) }));
            for (k, f) in fresh.iter().enumerate() {
                for (t, v) in [i, j].into_iter().zip(f) { if t < hs.len() && k != t { g[k.max(t)][k.min(t)] = *v; } }
            }
        }
        // then move every tile to the group that codes it best
        let price: Vec<Vec<f32>> = par::map(hs.len(), |i| prices(&hs[i]));
        let pick = par::map(live.len(), |i| {
            let nz: Vec<(usize, f32)> = tiles[live[i]].iter().enumerate().filter(|(_, &c)| c > 0).map(|(k, &c)| (k, c as f32)).collect();
            let cost = |p: &Vec<f32>| nz.iter().map(|&(k, c)| p[k] * c).sum::<f32>();
            (0..price.len()).map(|g| (cost(&price[g]), g)).min_by(|a, b| a.0.total_cmp(&b.0)).unwrap_or((0.0, 0)).1
        });
        let mut groups = vec![vec![]; hs.len()];
        for (&t, &g) in live.iter().zip(&pick) { groups[g].push(t); }
        groups.retain(|g| !g.is_empty());
        for (k, g) in groups.iter().enumerate() { for &t in g { map[t] = k as u32; } }
        hs = par::map(groups.len(), |i| sum(&groups[i]));
        if hs.len() == 1 || round == rounds { break; }
    }
    // tiles in which no run starts take their left neighbour's group, which costs nothing to store
    for t in 1..tiles.len() { if tiles[t].iter().all(|&c| c == 0) { map[t] = map[t - 1]; } }
    (map, hs)
}

/// writes an entropy-coded image; `main` images may use several code groups
fn image(out: &mut BitW, px: &[u32], w: usize, h: usize, main: bool, effort: u8) {
    let d = Dist::new(w);
    let m = matches(px, w, [2, 4, 8, 16, 64, 128, 256][effort as usize]);
    // first parse: take a match when it beats the one at the next pixel and costs less than its literals; too many short
    // copies here would teach the prices that copies are cheap
    let literal = entropy(px) as f32 / px.len() as f32;
    let (mut toks, mut i) = (vec![], 0);
    while i < px.len() {
        let l = m[i] >> 20;
        let price = |t: u32| 8.0 + prefix(d.code(t as usize & 0xfffff)).1 as f32;
        let copy = l >= 2 && l as f32 * literal > price(m[i]) && (i + 1 >= px.len() || m[i + 1] >> 20 <= l);
        let t = if copy { Tok { len: l, dist: m[i] & 0xfffff } } else { Tok { len: 1, dist: 0 } };
        toks.push(t);
        i += t.len as usize;
    }
    let pick_cache = |toks: &[Tok]| if !main { 0 } else {
        let b = par::map(11, |cb| hist_bits(&total(px, toks, &hits(px, cb as u32), cb as u32, &d)));
        (0..11).min_by(|&a, &c| b[a].total_cmp(&b[c])).unwrap() as u32
    };
    let mut cb = pick_cache(&toks);
    let mut hit = hits(px, cb);
    if effort >= 2 {
        for k in 0..if effort >= 5 { 3 } else { 1 + (effort >= 4) as usize } {
            toks = best_parse(px, &m, &hit, cb, &total(px, &toks, &hit, cb, &d), &d);
            if k == 0 { cb = pick_cache(&toks); hit = hits(px, cb); }
        }
    }
    drop(m);
    out.put((cb > 0) as u32, 1);
    if cb > 0 { out.put(cb, 4); }

    let mut hb = 2;
    let (mut map, mut hs) = (vec![0u32], vec![]);
    if main && effort > 0 {
        // tiles small enough to follow the picture, few enough to keep histograms cheap
        hb = if effort >= 5 { 3 } else { 4 };
        while w.div_ceil(1 << hb) * h.div_ceil(1 << hb) > if effort >= 4 { 2600 } else { 1100 } { hb += 1; }
        if hb <= 9 {
            let tw = w.div_ceil(1 << hb);
            let mut tiles = vec![vec![0u32; hist_len(cb)]; tw * h.div_ceil(1 << hb)];
            let mut i = 0;
            for &t in &toks { count(&mut tiles[(i / w >> hb) * tw + (i % w >> hb)], px[i], t, hit[i], cb, &d); i += t.len as usize; }
            (map, hs) = cluster(&tiles, if effort >= 4 { 2 } else { 0 });
        }
    }
    if hs.len() < 2 { map = vec![0]; hs = vec![total(px, &toks, &hit, cb, &d)]; }
    let multi = hs.len() > 1;
    let tw = w.div_ceil(1 << hb);
    if main {
        out.put(multi as u32, 1);
        if multi {
            out.put(hb - 2, 3);
            let e: Vec<u32> = map.iter().map(|&g| g << 8).collect();
            image(out, &e, tw, h.div_ceil(1 << hb), false, effort);
        }
    }
    let r = hist_len(cb) - TAIL;
    let mut book: Vec<Vec<(u32, u32)>> = vec![];
    for h in &hs {
        let mut all = vec![];
        for p in parts(h) { let l = lengths(p, 15); write_code(out, &l); all.extend(codes(&l)); }
        book.push(all);
    }
    let mut i = 0;
    for &t in &toks {
        let c = &book[if multi { map[(i / w >> hb) * tw + (i % w >> hb)] as usize } else { 0 }];
        let mut put = |s: usize| out.put(c[s].0, c[s].1);
        let v = px[i];
        if t.len > 1 {
            let (s, n, e) = prefix(t.len as usize);
            put(256 + s);
            out.put(e, n);
            let (s, n, e) = prefix(d.code(t.dist as usize));
            out.put(c[r + 768 + s].0, c[r + 768 + s].1);
            out.put(e, n);
        } else if hit[i] { put(CACHE + slot(v, cb)); } else {
            for (o, s) in [(0, 8), (r, 16), (r + 256, 0), (r + 512, 24)] { put(o + (v >> s & 255) as usize); }
        }
        i += t.len as usize;
    }
}

/// per channel price of a residual byte: a guess at first, then measured
type Price = [[f32; 256]; 4];
fn guess() -> Price { [std::array::from_fn(|v| (1.0 + (v as u8 as i8 as f32).abs()).log2()); 4] }
fn measure(px: &[u32]) -> Price {
    let mut c = [[1u32; 256]; 4];
    for &p in px { for k in 0..4 { c[k][(p >> (8 * k) & 255) as usize] += 1; } }
    let l = (px.len() as f32 + 256.0).log2();
    c.map(|c| c.map(|n| l - (n as f32).log2()))
}
#[inline(always)] fn price(p: &Price, v: u32) -> f32 {
    p[0][(v & 255) as usize] + p[1][(v >> 8 & 255) as usize] + p[2][(v >> 16 & 255) as usize] + p[3][(v >> 24) as usize]
}

/// order-0 size of an image in bits
fn entropy(px: &[u32]) -> f64 { let c = measure(px); px.iter().map(|&v| price(&c, v) as f64).sum() }

/// what a pixel is predicted from; borders ignore the tile's mode
#[inline(always)] fn guess_px(px: &[u32], w: usize, i: usize, x: usize, m: u32) -> u32 {
    if i < w { if i == 0 { 0xff000000 } else { px[i - 1] } } else if x == 0 { px[i - w] }
    else { predict(m, px[i - 1], px[i - w], px[i - w + 1], px[i - w - 1]) }
}
/// predictor transform: (tile modes, residuals)
fn predictor(px: &[u32], w: usize, h: usize, tb: u32, effort: u8) -> (Vec<u32>, Vec<u32>) {
    let (tw, th) = (w.div_ceil(1 << tb), h.div_ceil(1 << tb));
    let step = if effort >= 3 { 1 } else { 2 };
    let mut p = guess();
    let mut out = (vec![], vec![]);
    for _ in 0..if effort >= 4 { 2 } else { 1 } {
        let modes = par::map(tw * th, |t| {
            let (x0, y0) = ((t % tw) << tb, (t / tw) << tb);
            let mut best = (f32::MAX, 0);
            for m in 0..14 {
                let mut c = if m == 11 { 0.0 } else { 2.0 };
                for y in (y0.max(1)..(y0 + (1 << tb)).min(h)).step_by(step) {
                    for x in x0.max(1)..(x0 + (1 << tb)).min(w) { let i = y * w + x; c += price(&p, sub(px[i], guess_px(px, w, i, x, m))); }
                    if c >= best.0 { break; }
                }
                if c < best.0 { best = (c, m); }
            }
            0xff000000 | best.1 << 8
        });
        let mut res = vec![0u32; w * h];
        par::chunks(&mut res, w * 16, |b, o| for (k, o) in o.iter_mut().enumerate() {
            let i = b * w * 16 + k;
            let (x, y) = (i % w, i / w);
            *o = sub(px[i], guess_px(px, w, i, x, modes[(y >> tb) * tw + (x >> tb)] >> 8 & 15));
        });
        p = measure(&res);
        out = (modes, res);
    }
    out
}

/// colour transform in place: takes out what red and blue share with green (and blue with red), tile by tile
fn cross(px: &mut [u32], w: usize, h: usize, tb: u32) -> Vec<u32> {
    let tw = w.div_ceil(1 << tb);
    let p = measure(px);
    let apply = |t: u32, v: u32| {
        let (r, g, b) = (v >> 16, v >> 8, v);
        v & 0xff00ff00 | (r.wrapping_sub(delta(t, g)) & 255) << 16 | b.wrapping_sub(delta(t >> 8, g)).wrapping_sub(delta(t >> 16, r)) & 255
    };
    let src = &*px;
    let el = par::map(tw * h.div_ceil(1 << tb), |t| {
        let (x0, y0) = ((t % tw) << tb, (t / tw) << tb);
        let rows = || (y0..(y0 + (1 << tb)).min(h)).flat_map(|y| src[y * w + x0..y * w + (x0 + (1 << tb)).min(w)].iter().copied());
        let (mut gg, mut gr, mut gb, mut rr, mut rb) = (1.0f32, 0.0, 0.0, 1.0f32, 0.0);
        for v in rows() {
            let [_, r, g, b] = v.to_be_bytes().map(|b| b as i8 as f32);
            gg += g * g; gr += g * r; gb += g * b; rr += r * r; rb += r * b;
        }
        let q = |v: f32| ((v * 32.0).round().clamp(-128.0, 127.0) as i32 & 255) as u32;
        let det = gg * rr - gr * gr;
        let both = if det > 1e-3 * gg * rr { (q((gb * rr - rb * gr) / det), q((rb * gg - gb * gr) / det)) } else { (q(gb / gg), 0) };
        let g2r = q(gr / gg);
        // least squares only proposes; the measured price decides
        [0, g2r, g2r | both.0 << 8 | both.1 << 16, both.0 << 8 | both.1 << 16, g2r | q(gb / gg) << 8].into_iter().enumerate()
            .map(|(k, t)| (rows().map(|v| price(&p, apply(t, v))).sum::<f32>() + if k == 0 { 0.0 } else { 12.0 }, t))
            .min_by(|a, b| a.0.total_cmp(&b.0)).unwrap().1 | 0xff000000
    });
    par::chunks(px, w, |y, o| for (x, o) in o.iter_mut().enumerate() { *o = apply(el[(y >> tb) * tw + (x >> tb)], *o); });
    el
}

fn sub_green(px: &[u32]) -> Vec<u32> { px.iter().map(|&p| { let g = p >> 8 & 255; sub(p, g << 16 | g) }).collect() }

/// The stream after the size header.
pub fn encode(px: Vec<u32>, w: usize, h: usize, effort: u8) -> Vec<u8> {
    let mut pal: Vec<u32> = vec![];
    let mut last = !px[0];
    for &p in &px {
        if p == last { continue; }
        last = p;
        if let Err(i) = pal.binary_search(&p) { pal.insert(i, p); if pal.len() > 256 { break; } }
    }
    if pal.len() > 256 { return full(&px, w, h, effort); }
    // smooth greys also fit a palette but predict far better, so both ways are tried
    let mut two = par::map(if pal.len() > 16 && effort > 0 { 2 } else { 1 }, |k| if k == 0 { palette(&px, &pal, w, h, effort) } else { full(&px, w, h, effort) });
    let a = two.swap_remove(0);
    match two.pop() { Some(b) if b.len() < a.len() => b, _ => a }
}
fn palette(px: &[u32], pal: &[u32], w: usize, h: usize, effort: u8) -> Vec<u8> {
    let mut out = BitW::default();
    out.put(0b111, 3); // a transform follows, kind 3
    out.put(pal.len() as u32 - 1, 8);
    let d: Vec<u32> = (0..pal.len()).map(|i| if i == 0 { pal[0] } else { sub(pal[i], pal[i - 1]) }).collect();
    image(&mut out, &d, d.len(), 1, false, effort);
    out.put(0, 1);
    let b = if pal.len() <= 2 { 3 } else if pal.len() <= 4 { 2 } else { (pal.len() <= 16) as u32 };
    let tw = w.div_ceil(1 << b);
    let mut idx = vec![0xff000000u32; tw * h];
    par::chunks(&mut idx, tw, |y, o| for (x, &p) in px[y * w..(y + 1) * w].iter().enumerate() {
        o[x >> b] |= (pal.binary_search(&p).unwrap() as u32) << (8 + (x as u32 & ((1 << b) - 1)) * (8 >> b));
    });
    image(&mut out, &idx, tw, h, true, effort);
    out.finish()
}
fn full(px: &[u32], w: usize, h: usize, effort: u8) -> Vec<u8> {
    let green = sub_green(px);
    // channels of normal maps and packed masks are unrelated: there subtracting green only adds noise
    let left = |p: &[u32]| { let d: Vec<u32> = p.iter().enumerate().map(|(i, &v)| if i == 0 { v } else { sub(v, p[i - 1]) }).collect(); entropy(&d) };
    let use_green = left(&green) < left(px);
    let tb = match effort { 0..=2 => 5, 3 => 4, _ => 3 };
    let (modes, mut res) = predictor(if use_green { &green } else { px }, w, h, tb, effort);
    let mut cost = [px, &green[..], &res[..]].map(entropy);
    cost[2] += modes.len() as f64 * 3.0;
    // flat artwork repeats exactly, which prediction hides from the matcher, so high effort encodes both ways
    let mut ways = vec![cost[2] < cost[0].min(cost[1])];
    if effort >= 5 || !ways[0] { ways = vec![true, false]; }
    let el = if effort >= 1 { cross(&mut res, w, h, tb) } else { vec![] };
    let both = par::map(ways.len(), |k| {
        let mut out = BitW::default();
        let tiles = (w.div_ceil(1 << tb), h.div_ceil(1 << tb));
        if if ways[k] { use_green } else { cost[1] < cost[0] } { out.put(0b101, 3); } // subtract green
        if !ways[k] {
            out.put(0, 1);
            image(&mut out, if cost[1] < cost[0] { &green } else { px }, w, h, true, effort);
            return out.finish();
        }
        out.put(0b001, 3); // predictor
        out.put(tb - 2, 3);
        image(&mut out, &modes, tiles.0, tiles.1, false, effort);
        if el.iter().any(|&e| e != 0xff000000) {
            out.put(0b011, 3); // colour
            out.put(tb - 2, 3);
            image(&mut out, &el, tiles.0, tiles.1, false, effort);
        }
        out.put(0, 1);
        image(&mut out, &res, w, h, true, effort);
        out.finish()
    });
    both.into_iter().min_by_key(|b| b.len()).unwrap()
}
