//! Charts by merging. Every triangle starts as its own flat chart; neighbours join along one shared path while the joined layout stays
//! within the stretch limit, does not fold and does not overlap itself. First only merges that unfold almost exactly (planes, tubes,
//! cones, planks), then merges that need a solve, then leftovers too small to be worth a margin. Each round joins the pairs that
//! choose each other, all in parallel, so the result does not depend on the thread count.
use crate::{solve::*, topo::*, Unwrap};
use base::*;
use std::cmp::Reverse;
use std::collections::{BinaryHeap, HashSet};

/// sharper than this is a knife edge: always a seam
const KNIFE: f32 = 100.0;
/// share of the mesh area below which a chart is absorbed by a neighbour if at all possible
const TINY: f32 = 0.0005;

#[derive(Default)]
struct Chart {
    tris: Vec<u32>, border: Vec<u32>, peri: f32, area: f32, n: V3, fill: f32, long: f32,
    /// of the layout: its convex hull, its own area, and the worst `strain` of its triangles
    hull: Vec<V2>, flat: f32, worst: (f32, f32),
}

struct State {
    twin: Vec<u32>, q: Vec<[V2; 3]>, n: Vec<V3>, z: Vec<[f32; 3]>, ang: Vec<f32>, len: Vec<f32>, vis: Vec<f32>, // fixed; per halfedge from `ang` on
    uv: Vec<V2>, class: Vec<u32>, glued: Vec<bool>,                                           // per corner / halfedge
    chart: Vec<u32>, slot: Vec<u32>,                                                          // per triangle: chart, place in its list
    charts: Vec<Chart>, limit: f32, max_stretch: f32, long: f32,
}
#[derive(Clone, Copy, PartialEq)]
enum Level { Exact, Solve, Tiny }
/// rotation (cos, sin) and shift
type Move = (V2, V2);
/// what a join makes: a new layout of both, or the larger chart as it is with the smaller one laid against it (uv and class per corner)
enum Laid { Both(Local), Onto { a: u32, b: u32, at: Vec<(V2, u32)>, hull: Vec<V2>, flat: f32, worst: (f32, f32) } }
struct Joined { laid: Laid, glue: Vec<u32>, fill: f32, long: f32 }
/// a border triangle's strip along the border
struct Collar { lo: V2, hi: V2, eps: f32, of: u32, p: [V2; 3] }

pub fn run(m: &Mesh, o: &Unwrap) -> (Vec<V2>, Vec<u32>) {
    let nt = m.tri.len();
    let vert = weld(m);
    let n = par::fill(nt, 4096, |t| normal(m.corners(t)));
    let twin = twins(m, &vert, &n);
    let collapsed = |t: usize| { let v = m.tri[t].map(|i| vert[i as usize]); v[0] == v[1] || v[1] == v[2] || v[0] == v[2] };
    // connected shells are independent of each other: largest first, so that the last one to finish is a small one
    let mut place = vec![NONE; nt];
    let mut shells: Vec<Vec<u32>> = vec![];
    for t in 0..nt {
        if place[t] != NONE || collapsed(t) { continue; }
        let mut s = vec![t as u32];
        place[t] = 0;
        let mut i = 0;
        while i < s.len() {
            for w in &twin[s[i] as usize * 3..s[i] as usize * 3 + 3] {
                if *w != NONE && place[*w as usize / 3] == NONE { place[*w as usize / 3] = s.len() as u32; s.push(w / 3); }
            }
            i += 1;
        }
        shells.push(s);
    }
    shells.sort_by_key(|s| (Reverse(s.len()), s[0]));
    let total: f32 = (0..nt).map(|t| { let q = flat(m.corners(t)); 0.5 * q[1].x * q[2].y }).sum();
    let done = par::map(shells.len(), |i| {
        let s = &shells[i];
        let near = s.iter().flat_map(|&t| (0..3).map(move |k| t as usize * 3 + k)).map(|h| if twin[h] == NONE { NONE } else { place[twin[h] as usize / 3] * 3 + twin[h] % 3 }).collect();
        // near size 1 no product of lengths leaves the range of f32; a power of two changes no digit
        let (lo, hi) = s.iter().flat_map(|&t| m.corners(t as usize)).fold((V3::splat(f32::INFINITY), V3::splat(f32::NEG_INFINITY)), |b, p| (b.0.min(p), b.1.max(p)));
        let k = 2f32.powi(-(hi - lo).max_el().max(1e-30).log2() as i32);
        let mut out = State::new(s.iter().map(|&t| m.corners(t as usize).map(|p| p * k)).collect(), s.iter().map(|&t| n[t as usize]).collect(), near, total * k * k, o).run(total * k * k);
        for p in &mut out.0 { *p = *p * (1.0 / k); }
        out
    });
    let (mut uv, mut chart, mut base) = (vec![V2::default(); nt * 3], vec![NONE; nt], 0);
    for (s, (u, c, n)) in shells.iter().zip(done) {
        for (i, &t) in s.iter().enumerate() {
            chart[t as usize] = base + c[i];
            uv[t as usize * 3..t as usize * 3 + 3].copy_from_slice(&u[i * 3..i * 3 + 3]);
        }
        base += n;
    }
    // triangles with a repeated vertex took part in nothing: give them one point of a neighbour
    let mut at = vec![NONE; m.pos.len()];
    for h in 0..nt * 3 { let v = vert[m.tri[h / 3][h % 3] as usize] as usize; if chart[h / 3] != NONE && at[v] == NONE { at[v] = h as u32; } }
    let any = shells.first().map_or(0, |s| s[0]) * 3;
    if shells.is_empty() { return (uv, vec![0; nt]); }
    for t in (0..nt).filter(|&t| place[t] == NONE) {
        let h = m.tri[t].iter().map(|&i| at[vert[i as usize] as usize]).find(|&h| h != NONE).unwrap_or(any) as usize;
        chart[t] = chart[h / 3];
        for i in 0..3 { uv[t * 3 + i] = uv[h]; }
    }
    // number the charts by their first triangle
    let mut id = vec![NONE; base as usize];
    let mut k = 0;
    for c in &mut chart { if id[*c as usize] == NONE { id[*c as usize] = k; k += 1; } *c = id[*c as usize]; }
    (uv, chart)
}

/// union-find: the lowest member of i's set, when sets are always hung below their lower root
fn root(up: &mut [u32], mut i: usize) -> usize { while up[i] as usize != i { up[i] = up[up[i] as usize]; i = up[i] as usize; } i }

/// rigid motion that brings `from` onto `to`, least squares
fn fit(pairs: &[(V2 /*to*/, V2 /*from*/, f32)]) -> Move {
    let w: f32 = pairs.iter().map(|p| p.2).sum::<f32>().max(1e-30);
    let (a, b) = pairs.iter().fold((V2::default(), V2::default()), |s, p| (s.0 + p.0 * p.2, s.1 + p.1 * p.2));
    let (a, b) = (a / w, b / w);
    let r = pairs.iter().fold(V2::default(), |s, p| { let (x, y) = (p.0 - a, p.1 - b); s + v2(y.dot(x), y.cross(x)) * (p.2 / w) }).norm();
    let r = if r.len2() > 0.0 { r } else { v2(1.0, 0.0) };
    (r, a - turn(b, r))
}

impl State {
    fn new(p: Vec<[V3; 3]>, n: Vec<V3>, twin: Vec<u32>, total: f32, o: &Unwrap) -> State {
        let nt = p.len();
        let q = par::fill(nt, 4096, |t| flat(p[t]));
        let look = o.hide.map(|h| h.norm()).filter(|h| h.len2() > 0.0).unwrap_or(v3(0.0, -0.6, 0.8));
        let edge = |h: usize| p[h / 3][next(h) % 3] - p[h / 3][h % 3];
        let ang = par::fill(nt * 3, 8192, |h| if twin[h] == NONE { 180.0 } else { let (a, b) = (n[h / 3], n[twin[h] as usize / 3]); a.cross(b).len().atan2(a.dot(b)).to_degrees() });
        let vis = par::fill(nt * 3, 8192, |h| {
            if twin[h] == NONE { return 0.0; }
            let (a, b) = (n[h / 3], n[twin[h] as usize / 3]);
            // a seam in a crease is hidden from most sides
            let crease = if a.cross(b).dot(edge(h)) < 0.0 && ang[h] > 5.0 { 0.3 } else { 0.0 };
            (0.5 + 0.5 * (a + b).norm().dot(look) - crease).max(0.0)
        });
        let len = par::fill(nt * 3, 8192, |h| edge(h).len());
        let mut charts = Vec::with_capacity(nt * 2);
        for t in 0..nt {
            let (a, l) = (area(&q[t]), &len[t * 3..t * 3 + 3]);
            charts.push(Chart { tris: vec![t as u32], border: (0..3).map(|i| (t * 3 + i) as u32).collect(), peri: l.iter().sum(), area: a, n: n[t] * a, fill: 0.5, long: l[0].max(l[1]).max(l[2]), hull: q[t].to_vec(), flat: a, worst: (1.0, 1.0) });
        }
        State {
            uv: q.iter().flatten().copied().collect(), class: (0..nt as u32 * 3).collect(), glued: vec![false; nt * 3], chart: (0..nt as u32).collect(), slot: vec![0; nt],
            z: p.iter().map(|p| p.map(|p| p.z)).collect(), limit: o.angle_deg, max_stretch: o.max_stretch.max(1.02), long: 1.25 * total.sqrt(), charts, len, twin, q, n, ang, vis,
        }
    }

    /// uv per corner, chart per triangle, how many charts
    fn run(mut self, total: f32) -> (Vec<V2>, Vec<u32>, u32) {
        for l in [Level::Exact, Level::Solve, Level::Tiny] { self.merge(l, total); }
        self.finish();
        let mut id = vec![NONE; self.charts.len()];
        let mut k = 0;
        for c in &mut self.chart { if id[*c as usize] == NONE { id[*c as usize] = k; k += 1; } *c = id[*c as usize]; }
        (self.uv, self.chart, k)
    }

    fn usable(&self, h: usize, level: Level, strip: bool) -> bool {
        let a = self.ang[h];
        match level { Level::Tiny => a <= KNIFE + 20.0, Level::Exact if strip => a <= KNIFE, _ => a <= self.limit }
    }
    /// sharp edges may stay inside a chart only where that turns a bundle of narrow faces into one strip
    fn strip(&self, a: usize, b: usize, shared: f32) -> bool { shared >= 0.35 * self.charts[a].peri.min(self.charts[b].peri) }

    fn best(&self, a: usize, level: Level, no: &HashSet<(u32, u32)>, tiny: f32) -> Option<(f32, u32)> {
        let c = &self.charts[a];
        let mut e: Vec<(u32, u32)> = c.border.iter().filter(|&&h| self.twin[h as usize] != NONE)
            .map(|&h| (self.chart[self.twin[h as usize] as usize / 3], h)).filter(|e| e.0 as usize != a).collect();
        e.sort_unstable();
        let mut best: Option<(f32, u32, u32)> = None;
        for g in e.chunk_by(|x, y| x.0 == y.0) {
            let b = g[0].0;
            let d = &self.charts[b as usize];
            if no.contains(&(b.min(a as u32), b.max(a as u32))) || (level == Level::Tiny && c.area.min(d.area) >= tiny) { continue; }
            let all: f32 = g.iter().map(|e| self.len[e.1 as usize]).sum();
            let strip = self.strip(a, b as usize, all);
            let (mut l, mut ang, mut vis) = (0.0, 0.0, 0.0);
            for &(_, h) in g { let h = h as usize; if self.usable(h, level, strip) { let w = self.len[h]; l += w; ang += w * self.ang[h]; vis += w * self.vis[h]; } }
            if !(l > 0.0) { continue; }
            let turn = 1.0 - c.n.norm().dot(d.n.norm());
            let cost = 1.5 * ang / l / self.limit.max(10.0) + 0.3 * turn + 1.0 - l / c.peri.min(d.peri).max(1e-30) - 0.3 * vis / l;
            // equal costs are common on regular meshes; a scrambled tie-break lets many pairs agree at once
            let tie = (b.min(a as u32).wrapping_mul(0x9E37_79B1) ^ b.max(a as u32).wrapping_mul(0x85EB_CA77)).wrapping_mul(0xC2B2_AE3D) >> 7;
            if best.is_none_or(|x| (cost, tie, b) < x) { best = Some((cost, tie, b)); }
        }
        best.map(|b| (b.0, b.2))
    }

    fn merge(&mut self, level: Level, total: f32) {
        let mut no: HashSet<(u32, u32)> = HashSet::new();
        let mut best: Vec<Option<(f32, u32)>> = vec![];
        let mut dirty: Vec<u32> = (0..self.charts.len() as u32).filter(|&c| !self.charts[c as usize].tris.is_empty()).collect();
        while !dirty.is_empty() {
            best.resize(self.charts.len(), None);
            let s = &*self;
            for (i, r) in chunked(dirty.len(), 32, |i| s.best(dirty[i] as usize, level, &no, total * TINY)).into_iter().enumerate() { best[dirty[i] as usize] = r; }
            // a new agreement has at least one side that was just looked at
            let mut pairs: Vec<(u32, u32)> = dirty.iter().filter_map(|&a| best[a as usize].map(|b| (a, b.1))).filter(|&(a, b)| best[b as usize].is_some_and(|x| x.1 == a)).map(|(a, b)| (a.min(b), a.max(b))).collect();
            pairs.sort_unstable();
            pairs.dedup();
            let done = chunked(pairs.len(), if level == Level::Exact { 16 } else { 1 }, |i| s.join(pairs[i].0, pairs[i].1, level));
            dirty.clear();
            for ((a, b), r) in pairs.into_iter().zip(done) {
                match r {
                    None => { no.insert((a, b)); dirty.extend([a, b]); }
                    Some(j) => {
                        for &h in &j.glue { self.glued[h as usize] = true; self.glued[self.twin[h as usize] as usize] = true; }
                        for x in [a, b] { best[x as usize] = None; }
                        let c = match j.laid {
                            Laid::Both(l) => self.commit(&[a, b], l, (j.fill, j.long)),
                            Laid::Onto { a, b, at, hull, flat, worst } => self.append(a, b, at, Chart { fill: j.fill, long: j.long, hull, flat, worst, ..Default::default() }),
                        };
                        dirty.push(c);
                        for &h in &self.charts[c as usize].border { let t = self.twin[h as usize]; if t != NONE { dirty.push(self.chart[t as usize / 3]); } }
                    }
                }
            }
            dirty.sort_unstable();
            dirty.dedup();
            dirty.retain(|&c| !self.charts[c as usize].tris.is_empty());
        }
    }

    fn commit(&mut self, old: &[u32], l: Local, (fill, long): (f32, f32)) -> u32 {
        let id = self.charts.len() as u32;
        for &o in old { self.charts[o as usize] = Chart::default(); }
        let mut c = Chart { fill, long, ..Default::default() };
        (c.flat, c.worst) = l.spread();
        let mut first = vec![NONE; l.uv.len()];
        for (i, &t) in l.tri.iter().enumerate() {
            let t = t as usize;
            (self.chart[t], self.slot[t]) = (id, i as u32);
            let a = area(&self.q[t]);
            c.area += a;
            c.n += self.n[t] * a;
            for k in 0..3 {
                let (h, v) = (t * 3 + k, l.idx[i][k] as usize);
                self.uv[h] = l.uv[v];
                if first[v] == NONE { first[v] = h as u32; }
                self.class[h] = first[v];
                if !self.glued[h] { c.border.push(h as u32); c.peri += self.len[h]; }
            }
        }
        c.hull = hull(c.border.iter().map(|&h| self.uv[h as usize]).collect());
        c.tris = l.tri;
        self.charts.push(c);
        id
    }
    /// b becomes part of a, which stays where it is; `c` brings what is known about the result
    fn append(&mut self, a: u32, b: u32, at: Vec<(V2, u32)>, mut c: Chart) -> u32 {
        let id = self.charts.len() as u32;
        let (x, y) = (std::mem::take(&mut self.charts[a as usize]), std::mem::take(&mut self.charts[b as usize]));
        (c.tris, c.border, c.area, c.n) = (x.tris, x.border, x.area + y.area, x.n + y.n);
        for &t in &c.tris { self.chart[t as usize] = id; }
        for (i, &t) in y.tris.iter().enumerate() {
            let t = t as usize;
            (self.chart[t], self.slot[t]) = (id, (c.tris.len() + i) as u32);
            for k in 0..3 { (self.uv[t * 3 + k], self.class[t * 3 + k]) = at[i * 3 + k]; }
        }
        c.tris.extend(y.tris);
        c.border.extend(y.border);
        c.border.retain(|&h| !self.glued[h as usize]);
        c.peri = c.border.iter().map(|&h| self.len[h as usize]).sum();
        self.charts.push(c);
        id
    }

    /// the triangles as one indexed layout; corners are one vertex where `glued` edges connect them, at the mean of their moved positions
    fn local(&self, tri: Vec<u32>, slot: impl Fn(usize) -> usize, glued: impl Fn(usize) -> bool, place: impl Fn(usize, V2) -> V2) -> Local {
        let mut up: Vec<u32> = (0..tri.len() as u32 * 3).collect();
        for (i, &t) in tri.iter().enumerate() {
            for k in 0..3 {
                let h = t as usize * 3 + k;
                if self.twin[h] == NONE || self.twin[h] < h as u32 || !glued(h) { continue; }
                let w = self.twin[h] as usize;
                let j = slot(w / 3) * 3;
                for (a, b) in [(i * 3 + k, j + next(w) % 3), (i * 3 + next(h) % 3, j + w % 3)] {
                    let (a, b) = (root(&mut up, a), root(&mut up, b));
                    up[a.max(b)] = a.min(b) as u32;
                }
            }
        }
        let mut id = vec![NONE; up.len()];
        let mut sum: Vec<(V2, f32)> = vec![];
        let mut idx = vec![[0; 3]; tri.len()];
        for c in 0..up.len() {
            let r = root(&mut up, c);
            if id[r] == NONE { id[r] = sum.len() as u32; sum.push((V2::default(), 0.0)); }
            idx[c / 3][c % 3] = id[r];
            let s = &mut sum[id[r] as usize];
            s.0 += place(c / 3, self.uv[tri[c / 3] as usize * 3 + c % 3]);
            s.1 += 1.0;
        }
        Local { q: tri.iter().map(|&t| self.q[t as usize]).collect(), tri, idx, uv: sum.iter().map(|s| s.0 / s.1).collect() }
    }

    fn join(&self, a: u32, b: u32, level: Level) -> Option<Joined> {
        // b is the smaller one and moves
        let (a, b) = if self.charts[a as usize].tris.len() >= self.charts[b as usize].tris.len() { (a, b) } else { (b, a) };
        let (ca, cb) = (&self.charts[a as usize], &self.charts[b as usize]);
        let shared: Vec<usize> = cb.border.iter().map(|&h| h as usize).filter(|&h| self.twin[h] != NONE && self.chart[self.twin[h] as usize / 3] == a).collect();
        let strip = self.strip(a as usize, b as usize, shared.iter().map(|&h| self.len[h]).sum());
        // corners at the two ends of h: (in b, in a)
        let ends = |h: usize| { let w = self.twin[h] as usize; [(h, next(w)), (next(h), w)] };
        // connected paths of usable edges
        let mut on: Vec<(u32, u32, usize)> = vec![];
        for (i, &h) in shared.iter().enumerate() { if self.usable(h, level, strip) { for (x, y) in ends(h) { on.push((self.class[x], self.class[y], i)); } } }
        on.sort_unstable();
        let mut up: Vec<u32> = (0..shared.len() as u32).collect();
        for w in on.windows(2) { if (w[0].0, w[0].1) == (w[1].0, w[1].1) {
            let (x, y) = (root(&mut up, w[0].2), root(&mut up, w[1].2));
            up[x.max(y)] = x.min(y) as u32;
        } }
        let path: Vec<usize> = (0..shared.len()).map(|i| root(&mut up, i)).collect();
        // leave the other paths as seams: glue the longest, and among equals the most visible
        let mut score = vec![0.0; shared.len()];
        for (i, &h) in shared.iter().enumerate() { if self.usable(h, level, strip) { score[path[i]] += self.len[h] * (0.7 + self.vis[h]); } }
        let top = (0..score.len()).max_by(|&i, &j| score[i].total_cmp(&score[j]).then(j.cmp(&i)))?;
        let on_top = |i: usize| path[i] == top && self.usable(shared[i], level, strip);
        let mut glue: Vec<usize> = (0..shared.len()).filter(|&i| on_top(i)).map(|i| shared[i]).collect();
        let pairs: Vec<(V2, V2, f32)> = glue.iter().flat_map(|&h| ends(h).map(|(x, y)| (self.uv[y], self.uv[x], self.len[h]))).collect();
        let (r, d) = fit(&pairs);
        let gap = |x: usize, y: usize| (turn(self.uv[x], r) + d - self.uv[y]).len();
        let (miss, l) = glue.iter().fold((0.0, 0.0), |s, &h| (s.0 + ends(h).map(|(x, y)| gap(x, y)).iter().sum::<f32>() * 0.5 * self.len[h], s.1 + self.len[h]));
        if miss > l * l * if level == Level::Exact { 0.02 } else { 0.3 } { return None; }
        // other shared edges that landed on each other anyway
        for (i, &h) in shared.iter().enumerate() { if !on_top(i) && ends(h).iter().all(|&(x, y)| gap(x, y) < 0.01 * self.len[h]) { glue.push(h); } }
        // a chart that is long or full of gaps costs more atlas than the seam it saves
        let shape = |hull: &[V2]| {
            let (_, w, h) = rect(hull);
            let (area, fill) = (ca.area + cb.area, (ca.area + cb.area) / (w * h).max(1e-30));
            let mean = (ca.area * ca.fill + cb.area * cb.fill) / area.max(1e-30);
            let ok = level == Level::Tiny || ((fill >= 0.62 || fill >= 0.95 * mean) && w.max(h) <= self.long.max(1.1 * ca.long.max(cb.long)));
            ok.then_some((fill, w.max(h)))
        };
        let good = if level == Level::Exact { 1.01f32.min(self.max_stretch) } else { self.max_stretch };
        glue.sort_unstable();
        // mostly b fits as it is, and a need not be looked at again
        let mut to: Vec<(u32, u32)> = glue.iter().flat_map(|&h| ends(h)).map(|(x, y)| (self.class[x], self.class[y])).collect();
        to.sort_unstable();
        to.dedup();
        let mut one: Vec<u32> = to.iter().map(|c| c.1).collect();
        one.sort_unstable();
        // a corner that ties two corners of the other chart together closes a slit: that needs a new layout
        if to.windows(2).all(|w| w[0].0 != w[1].0) && one.windows(2).all(|w| w[0] != w[1]) {
            let at: Vec<(V2, u32)> = cb.tris.iter().flat_map(|&t| [0, 1, 2].map(|k| t as usize * 3 + k)).map(|h| match to.binary_search_by_key(&self.class[h], |c| c.0) {
                Ok(i) => (self.uv[to[i].1 as usize], to[i].1),
                Err(_) => (turn(self.uv[h], r) + d, self.class[h]),
            }).collect();
            let (mut flat, mut worst) = (ca.flat, ca.worst);
            for (u, &t) in at.chunks_exact(3).zip(&cb.tris) {
                let u = [u[0].0, u[1].0, u[2].0];
                let s = strain(&self.q[t as usize], &u);
                flat += area(&u);
                worst = (worst.0.max(s.0), worst.1.max(s.1));
            }
            let k = ((ca.area + cb.area) / flat).sqrt();
            let bad = (worst.0 * k).max(worst.1 / k);
            // shared corners at the mean of both sides would halve the stretch at best
            if level == Level::Exact && !(bad <= 1.0 + 2.0 * (good - 1.0)) { return None; }
            if flat > 0.0 && bad <= good {
                let hull = hull(ca.hull.iter().copied().chain(cb.hull.iter().map(|&p| turn(p, r) + d)).collect());
                let fit = shape(&hull);
                if fit.is_none() && level == Level::Exact { return None; }
                if let Some((fill, long)) = fit {
                    if self.meets(ca, cb, &at, &glue) { return None; }
                    return Some(Joined { laid: Laid::Onto { a, b, at, hull, flat, worst }, glue: glue.into_iter().map(|h| h as u32).collect(), fill, long });
                }
            }
        }
        let na = ca.tris.len();
        let is_glued = |h: usize| self.glued[h] || glue.binary_search(&h).is_ok() || (self.twin[h] != NONE && glue.binary_search(&(self.twin[h] as usize)).is_ok());
        let slot = |t: usize| self.slot[t] as usize + if self.chart[t] == a { 0 } else { na };
        let mut l = self.local([&ca.tris[..], &cb.tris[..]].concat(), slot, is_glued, |i, p| if i < na { p } else { turn(p, r) + d });
        let rim: Vec<(usize, usize)> = [(&ca.border, 0), (&cb.border, na)].into_iter().flat_map(|(b, n)| b.iter().map(move |&h| (h as usize, n))).filter(|e| !is_glued(e.0)).map(|(h, n)| (self.slot[h / 3] as usize + n, h % 3)).collect();
        let shape = |l: &Local| shape(&hull(rim.iter().map(|&(i, k)| l.uv[l.idx[i][k] as usize]).collect()));
        // solves stop a little below the limit
        let near = 1.0 + (good - 1.0) * 0.95;
        if level == Level::Exact { shape(&l)?; }
        if l.stretch().1 > good {
            // only a strip that could still be straightened is worth a solve despite its gaps
            if level == Level::Exact || (shape(&l).is_none() && l.area() * 9.0 > (ca.peri + cb.peri).powi(2) * 0.25) { return None; }
            l.relax(None, 10, near, good);
            if l.stretch().1 > good { return None; }
        }
        let fill = match shape(&l) {
            None if level == Level::Solve => { l = self.straighten(&l, near, |t| self.chart[t] == a || self.chart[t] == b, is_glued)?; shape(&l)? }
            f => f?,
        };
        if self.folds(&l, is_glued) { return None; }
        Some(Joined { laid: Laid::Both(l), glue: glue.into_iter().map(|h| h as u32).collect(), fill: fill.0, long: fill.1 })
    }

    /// does a layout without flipped triangles overlap itself? Then its border crosses itself, so two border triangles overlap.
    fn folds(&self, l: &Local, glued: impl Fn(usize) -> bool) -> bool {
        crossing(l.tri.iter().enumerate().flat_map(|(i, &t)| [0, 1, 2].map(|k| (i, t, k))).filter(|&(_, t, k)| !glued(t as usize * 3 + k)).filter_map(|(i, t, k)| collar(t, &l.at(i), k)).collect())
    }
    /// does b, with its corners at `at` and joined to a along `glue`, lie on a?
    fn meets(&self, a: &Chart, b: &Chart, at: &[(V2, u32)], glue: &[usize]) -> bool {
        let new: Vec<Collar> = b.border.iter().filter(|&&h| glue.binary_search(&(h as usize)).is_err()).filter_map(|&h| {
            let i = self.slot[h as usize / 3] as usize * 3;
            collar(h / 3, &[at[i].0, at[i + 1].0, at[i + 2].0], h as usize % 3)
        }).collect();
        let (lo, hi) = new.iter().fold((V2::splat(f32::INFINITY), V2::splat(f32::NEG_INFINITY)), |s, c| (s.0.min(c.lo), s.1.max(c.hi)));
        let old: Vec<Collar> = a.border.iter().map(|&h| h as usize).filter_map(|h| {
            let t = h / 3 * 3;
            let u = [self.uv[t], self.uv[t + 1], self.uv[t + 2]];
            let (l, m) = (u[0].min(u[1]).min(u[2]), u[0].max(u[1]).max(u[2]));
            let near = l.x < hi.x && l.y < hi.y && m.x > lo.x && m.y > lo.y;
            if !near || (self.twin[h] != NONE && glue.binary_search(&(self.twin[h] as usize)).is_ok()) { return None; }
            collar(h as u32 / 3, &u, h % 3)
        }).collect();
        !old.is_empty() && crossing(new.into_iter().chain(old).collect())
    }

    /// border halfedges in walking order (counter-clockwise), if there is exactly one simple loop
    fn rim(&self, l: &Local, glued: impl Fn(usize) -> bool) -> Option<Vec<(usize, usize)>> {
        let mut from = vec![(usize::MAX, 0); l.uv.len()];
        let mut n = 0;
        for (i, &t) in l.tri.iter().enumerate() { for k in 0..3 {
            let h = t as usize * 3 + k;
            if glued(h) { continue; }
            let v = l.idx[i][k] as usize;
            if from[v].0 != usize::MAX { return None; }
            from[v] = (h, l.idx[i][next(h) % 3] as usize);
            n += 1;
        } }
        let start = from.iter().position(|f| f.0 != usize::MAX)?;
        let (mut v, mut out) = (start, Vec::with_capacity(n));
        loop {
            out.push((from[v].0, v));
            v = from[v].1;
            if v == start { break; }
        }
        (out.len() == n).then_some(out)
    }

    fn whole(&self, c: usize) -> Local { self.local(self.charts[c].tris.clone(), |t| self.slot[t] as usize, |h| self.glued[h], |_, p| p) }

    /// where a tube was cut: positions in the rim of the four ends [cut start, cut end, other side start, other side end]
    fn cut_ends(&self, inside: impl Fn(usize) -> bool, rim: &[(usize, usize)]) -> Option<[usize; 4]> {
        let n = rim.len();
        let own = |i: usize| { let w = self.twin[rim[i % n].0]; w != NONE && inside(w as usize / 3) };
        let flips: Vec<usize> = (0..n).filter(|&i| own(i) != own(i + n - 1)).collect();
        if flips.len() != 4 { return None; }
        let o = if own(flips[0]) { 0 } else { 1 };
        Some([0, 1, 2, 3].map(|k| flips[(o + k) % 4]))
    }

    /// a tube's cut moved to the best hidden line from end to end
    fn reseam(&self, c: u32) -> Option<(Local, Vec<usize>, Vec<usize>)> {
        let l = self.whole(c as usize);
        let rim = self.rim(&l, |h| self.glued[h])?;
        let [a, b, a2, b2] = self.cut_ends(|t| self.chart[t] == c, &rim)?;
        let n = rim.len();
        let arc = |i: usize, j: usize| (0..(j + n - i) % n).map(move |k| (i + k) % n);
        let cost = |h: usize| self.len[h] * (0.1 + self.vis[h]) * if self.ang[h] < 2.0 { 1.3 } else { 1.0 };
        let now: f32 = arc(a, b).map(|i| cost(rim[i].0)).sum();
        // Dijkstra over inner edges from one open end to the other
        let mut near: Vec<Vec<(u32, usize)>> = vec![vec![]; l.uv.len()];
        for (i, &t) in l.tri.iter().enumerate() { for k in 0..3 {
            let h = t as usize * 3 + k;
            if self.glued[h] { near[l.idx[i][k] as usize].push((l.idx[i][next(h) % 3], h)); }
        } }
        let mut dist = vec![(f32::INFINITY, usize::MAX, 0); l.uv.len()];
        let mut goal = vec![false; l.uv.len()];
        for i in arc(b, a2) { goal[rim[i].1] = true; }
        goal[rim[a2].1] = true;
        let mut heap = BinaryHeap::new();
        for v in arc(b2, a).map(|i| rim[i].1).chain([rim[a].1]) { dist[v].0 = 0.0; heap.push(Reverse((0u32, v))); }
        let mut end = None;
        while let Some(Reverse((d, v))) = heap.pop() {
            let d = f32::from_bits(d); // non-negative floats order like their bits
            if d > dist[v].0 { continue; }
            if goal[v] { end = Some(v); break; }
            for &(w, h) in &near[v] {
                let e = d + cost(h);
                if e < dist[w as usize].0 { dist[w as usize] = (e, h, v); heap.push(Reverse((e.to_bits(), w as usize))); }
            }
        }
        let mut v = end?;
        if dist[v].0 > now * 0.85 { return None; }
        let mut cut = vec![];
        while dist[v].1 != usize::MAX { cut.push(dist[v].1); cut.push(self.twin[dist[v].1] as usize); v = dist[v].2; }
        cut.sort_unstable();
        let seam: Vec<usize> = arc(a, b).map(|i| rim[i].0).collect();
        // the part behind the new cut moves over to the other side of the old one
        let mut part = vec![false; l.tri.len()];
        let mut todo = vec![self.slot[self.twin[seam[0]] as usize / 3] as usize];
        part[todo[0]] = true;
        while let Some(i) = todo.pop() { for k in 0..3 {
            let h = l.tri[i] as usize * 3 + k;
            if self.glued[h] && cut.binary_search(&h).is_err() { let j = self.slot[self.twin[h] as usize / 3] as usize; if !part[j] { part[j] = true; todo.push(j); } }
        } }
        if seam.iter().any(|&h| part[self.slot[h / 3] as usize]) { return None; }
        let pairs: Vec<_> = seam.iter().flat_map(|&h| { let w = self.twin[h] as usize; [(self.uv[h], self.uv[next(w)], self.len[h]), (self.uv[next(h)], self.uv[w], self.len[h])] }).collect();
        let (r, d) = fit(&pairs);
        let mut glue: Vec<usize> = seam.iter().flat_map(|&h| [h, self.twin[h] as usize]).collect();
        glue.sort_unstable();
        let glued = |h: usize| (self.glued[h] && cut.binary_search(&h).is_err()) || glue.binary_search(&h).is_ok();
        let mut out = self.local(l.tri.clone(), |t| self.slot[t] as usize, glued, |i, p| if part[i] { turn(p, r) + d } else { p });
        if out.stretch().1 > l.stretch().1.max(1.01) { out.relax(None, 12, 1.0, self.max_stretch); }
        (out.stretch().1 <= self.max_stretch && !self.folds(&out, glued)).then_some((out, cut, glue))
    }

    /// a strip or patch with four corners as a true rectangle, when that stays within the stretch limit
    /// (`good`: stretch at which to stop improving)
    fn straighten(&self, l: &Local, good: f32, inside: impl Fn(usize) -> bool, glued: impl Fn(usize) -> bool) -> Option<Local> {
        let rim = self.rim(l, &glued)?;
        let n = rim.len();
        let p: Vec<V2> = rim.iter().map(|r| l.uv[r.1]).collect();
        let (_, w, h) = min_rect(&p);
        if n < 5 || l.area() > 0.985 * w * h { return None; }
        let mut run = vec![0.0; n + 1];
        for i in 0..n { run[i + 1] = run[i] + (p[(i + 1) % n] - p[i]).len(); }
        let round = run[n];
        let corner = self.cut_ends(inside, &rim).or_else(|| {
            // the four sharpest left turns, judged over a piece of the outline on either side that is shorter than the strip is wide
            let span = (0.03 * round).min(0.8 * l.area() / round);
            let at = |s: f32| { let s = s.rem_euclid(round); let i = run.partition_point(|&r| r <= s).clamp(1, n) - 1; p[i].lerp(p[(i + 1) % n], (s - run[i]) / (run[i + 1] - run[i]).max(1e-20)) };
            let bend = |i: usize| { let (x, y) = (p[i] - at(run[i] - span), at(run[i] + span) - p[i]); x.cross(y).atan2(x.dot(y)) };
            let mut t: Vec<(f32, usize)> = (0..n).map(|i| (bend(i), i)).collect();
            t.sort_by(|x, y| y.0.total_cmp(&x.0).then(x.1.cmp(&y.1)));
            let mut pick: Vec<usize> = vec![];
            for (b, i) in t { if b > 0.9 && pick.len() < 4 && pick.iter().all(|&j| { let d = (run[i] - run[j]).abs(); d.min(round - d) > span }) { pick.push(i); } }
            pick.sort_unstable();
            pick.try_into().ok()
        })?;
        let mut ties = Ties { x: vec![0; l.uv.len()], y: vec![0; l.uv.len()] };
        let mut side = [0.0; 4];
        for k in 0..4 {
            let (i, j) = (corner[k], corner[(k + 1) % 4]);
            for s in 0..=(j + n - i) % n {
                let v = rim[(i + s) % n].1;
                // sides in walking order: bottom, right, top, left
                if k % 2 == 0 { ties.y[v] = [1, 0, 2, 0][k]; } else { ties.x[v] = [0, 2, 0, 1][k]; }
            }
            side[k] = (run[j] - run[i]).rem_euclid(round);
        }
        let (w, h) = (0.5 * (side[0] + side[2]), 0.5 * (side[1] + side[3]));
        // the edges along a side stretch at least by what the whole side does
        let k = (l.area() / (w * h)).sqrt();
        if (0..4).any(|i| { let s = k * [w, h][i % 2] / side[i]; !(s.max(1.0 / s) <= self.max_stretch) }) { return None; }
        let mut out = Local { tri: l.tri.clone(), idx: l.idx.clone(), q: l.q.clone(), uv: l.uv.clone() };
        out.stretch_to_rect(&ties, w, h);
        out.relax(Some(&ties), 16, good, self.max_stretch);
        let (now, was) = (out.stretch(), l.stretch());
        (now.1 <= self.max_stretch && now.0 <= was.0 * 1.1 && !self.folds(&out, &glued)).then_some(out)
    }

    /// seams hidden, strips straight, last polish, true scale, upright
    fn finish(&mut self) {
        let live: Vec<u32> = (0..self.charts.len() as u32).filter(|&c| self.charts[c as usize].tris.len() > 1).collect();
        let s = &*self;
        let new = par::map(live.len(), |i| s.reseam(live[i]));
        for (c, r) in live.iter().zip(new) {
            let Some((l, cut, glue)) = r else { continue };
            for h in cut { self.glued[h] = false; }
            for h in glue { self.glued[h] = true; }
            let id = self.commit(&[*c], l, (0.0, 0.0));
            self.charts.swap(*c as usize, id as usize);
            for &t in &self.charts[*c as usize].tris { self.chart[t as usize] = *c; }
        }
        let s = &*self;
        let live: Vec<usize> = (0..s.charts.len()).filter(|&c| !s.charts[c].tris.is_empty()).collect();
        let uv = par::map(live.len(), |i| {
            let mut l = s.whole(live[i]);
            if l.stretch().1 > 1.01 {
                let old = l.uv.clone();
                l.relax(None, 12, 1.0, s.max_stretch);
                if s.folds(&l, |h| s.glued[h]) { l.uv = old; }
            }
            if let Some(r) = s.straighten(&l, 1.0, |t| s.chart[t] == live[i] as u32, |h| s.glued[h]) { l = r; }
            let flat: f32 = (0..l.tri.len()).map(|t| area(&l.at(t))).sum();
            let (k, (d, ..)) = (if flat > 0.0 { (l.area() / flat).sqrt() } else { 1.0 }, min_rect(&l.uv));
            for p in l.uv.iter_mut() { *p = turn(*p, d) * k; }
            // which way does height grow?
            let z = |t: usize, j: usize| s.z[l.tri[t] as usize][j];
            let mean = l.uv.iter().fold(V2::default(), |s, p| s + *p) / l.uv.len() as f32;
            let zm = (0..l.tri.len()).map(|t| z(t, 0)).sum::<f32>() / l.tri.len() as f32;
            let g = (0..l.tri.len()).flat_map(|t| [0, 1, 2].map(|j| (t, j))).fold(V2::default(), |s, (t, j)| s + (l.at(t)[j] - mean) * (z(t, j) - zm));
            let d = if g.x.abs() > g.y.abs() * 1.001 { v2(0.0, 1f32.copysign(g.x)) } else { v2(if g.y < 0.0 { -1.0 } else { 1.0 }, 0.0) };
            let mut lo = V2::splat(f32::INFINITY);
            for p in l.uv.iter_mut() { *p = turn(*p, d); lo = lo.min(*p); }
            for p in l.uv.iter_mut() { *p = *p - lo; }
            l
        });
        for l in uv { for (i, &t) in l.tri.iter().enumerate() { for k in 0..3 { self.uv[t as usize * 3 + k] = l.uv[l.idx[i][k] as usize]; } } }
    }
}

/// of a border triangle only a collar along the border, or the long wedges of a fan would all have to be compared
fn collar(of: u32, u: &[V2; 3], k: usize) -> Option<Collar> {
    let (p, q, far, a) = (u[k], u[(k + 1) % 3], u[(k + 2) % 3], area(u));
    let (mid, len) = ((p + q) * 0.5, (q - p).len());
    if !(a > 0.0 && len > 0.0) { return None; }
    let s = (0.5 * len / (far - mid).len()).min(1.0);
    let c = mid + (far - mid) * s;
    Some(Collar { lo: p.min(q).min(c), hi: p.max(q).max(c), eps: (a.sqrt() * 2e-3).min(0.1 * a * s / len), of, p: [p, q, c] })
}
fn crossing(mut b: Vec<Collar>) -> bool {
    // sweep along the longer way, askew so that straight borders do not stand in line
    let span = |d: V2| { let (l, h) = b.iter().fold((f32::INFINITY, f32::NEG_INFINITY), |s, c| { let x = turn(c.p[0], d).x; (s.0.min(x), s.1.max(x)) }); h - l };
    let d = if span(v2(0.8, 0.6)) > span(v2(0.6, -0.8)) { v2(0.8, 0.6) } else { v2(0.6, -0.8) };
    for c in &mut b { c.p = c.p.map(|p| turn(p, d)); c.lo = c.p[0].min(c.p[1]).min(c.p[2]); c.hi = c.p[0].max(c.p[1]).max(c.p[2]); }
    b.sort_by(|x, y| x.lo.x.total_cmp(&y.lo.x));
    b.iter().enumerate().any(|(i, x)| b[i + 1..].iter().take_while(|y| y.lo.x < x.hi.x).any(|y| y.lo.y < x.hi.y && x.lo.y < y.hi.y && x.of != y.of && overlap(&x.p, &y.p, x.eps.min(y.eps))))
}

/// f(0..n) on the pool in index order, `grain` at a time
fn chunked<T: Send>(n: usize, grain: usize, f: impl Fn(usize) -> T + Sync) -> Vec<T> {
    par::map(n.div_ceil(grain), |c| (c * grain..((c + 1) * grain).min(n)).map(&f).collect::<Vec<T>>()).into_iter().flatten().collect()
}
