//! Sparse 8^3 blocks of inside/outside bits, and the dual surface through them.
//!
//! One vertex per surface loop of a cell and one quad per lattice edge that changes sign. Two neighbouring loops can share
//! both segments of a checkerboard face; that edge would carry four quads, so each segment gets its own middle vertex there.
//! With that the result is a closed 2-manifold for every pattern of signs.
use crate::adapt::{self, Level};
use base::{par, v3, V3};
use std::sync::OnceLock;

pub const NONE: u32 = u32::MAX;
/// lattice points per axis: 2^17, so a block coordinate fits 14 bits and a snapped one 29
pub const MAX_AXIS: f64 = 131_000.0;
/// about 20 M triangles and 270 MB of samples
pub const MAX_BLOCKS: usize = 1 << 17;

pub fn key(b: [i32; 3]) -> u64 { (b[2] as u64) << 28 | (b[1] as u64) << 14 | b[0] as u64 }
pub fn unkey(k: u64) -> [i32; 3] { [k, k >> 14, k >> 28].map(|v| (v & 0x3fff) as i32) }
/// neighbour slot 0..27 to block offset
pub fn offset(d: usize) -> [i32; 3] { [d % 3, d / 3 % 3, d / 9].map(|v| v as i32 - 1) }
/// the block a point in -8..16 falls in, as a neighbour slot, and its index there
#[inline]
fn locate(p: [i32; 3]) -> (usize, usize) {
    let s = p.map(|v| (v >> 3) + 1);
    ((s[0] + 3 * s[1] + 9 * s[2]) as usize, ((p[0] & 7) | (p[1] & 7) << 3 | (p[2] & 7) << 6) as usize)
}
#[inline]
pub fn point(i: usize) -> [i32; 3] { [i & 7, i >> 3 & 7, i >> 6].map(|v| v as i32) }

/// where the lattice sits: point k is at (base + k + 0.5) * voxel, so a model mirrored about 0 gets a mirrored lattice
pub struct Frame { pub base: [f64; 3], pub voxel: f64 }
impl Frame {
    /// covers lo..hi with a margin of at least one block below
    pub fn new(lo: V3, voxel: f32) -> Frame { let v = voxel as f64; Frame { base: [0, 1, 2].map(|a| (lo[a] as f64 / v).floor() - 10.0), voxel: v } }
    /// p in lattice units relative to block b
    #[inline]
    pub fn world(&self, b: [i32; 3], p: V3) -> V3 { let c = |a: usize| ((self.base[a] + (b[a] * 8) as f64 + p[a] as f64 + 0.5) * self.voxel) as f32; v3(c(0), c(1), c(2)) }
}

/// which of the 27 blocks around a block hold the corners of the four cells around lattice edge (axis << 9 | point)
pub fn need() -> &'static [u32; 1536] {
    static T: OnceLock<[u32; 1536]> = OnceLock::new();
    T.get_or_init(|| std::array::from_fn(|e| {
        let a = e >> 9;
        (0..18).fold(0, |m, c| {
            let mut p = point(e & 511);
            p[a] += c / 9;
            p[(a + 1) % 3] += c % 3 - 1;
            p[(a + 2) % 3] += c / 3 % 3 - 1;
            m | 1 << locate(p).0
        })
    }))
}

/// where the surface cuts a lattice edge (t from the lower point) and its outward unit normal there
#[derive(Clone, Copy)]
pub struct Herm { pub t: f32, pub n: V3 }

/// the cut edges of one block: a bit per (axis << 9 | point), and their data in bit order
pub struct Cross { pub m: [u64; 24], rank: [u16; 24], pub h: Vec<Herm> }
impl Cross {
    pub fn new(m: [u64; 24], h: Vec<Herm>) -> Cross {
        let mut rank = [0; 24];
        for i in 1..24 { rank[i] = rank[i - 1] + m[i - 1].count_ones() as u16; }
        Cross { m, rank, h }
    }
    #[inline]
    fn get(&self, e: usize) -> Herm { self.h[self.rank[e >> 6] as usize + (self.m[e >> 6] & ((1 << (e & 63)) - 1)).count_ones() as usize] }
}
/// calls f(axis << 9 | point) for each set bit, ascending
#[inline]
pub fn bits(m: &[u64], mut f: impl FnMut(usize)) {
    for (i, &w) in m.iter().enumerate() {
        let mut w = w;
        while w != 0 { f(i << 6 | w.trailing_zeros() as usize); w &= w - 1; }
    }
}

pub struct Grid {
    /// ascending
    pub keys: Vec<u64>,
    pub inside: Vec<[u64; 8]>,
    nb: Vec<[u32; 27]>,
}
impl Grid {
    pub fn new(keys: Vec<u64>, inside: Vec<[u64; 8]>) -> Grid {
        let nb = par::fill(keys.len(), 64, |i| {
            let b = unkey(keys[i]);
            std::array::from_fn(|d| {
                let o = offset(d);
                let c = [b[0] + o[0], b[1] + o[1], b[2] + o[2]];
                if c.iter().any(|&v| !(0..1 << 14).contains(&v)) { return NONE; }
                keys.binary_search(&key(c)).map_or(NONE, |j| j as u32)
            })
        });
        Grid { keys, inside, nb }
    }
    /// the block (NONE if missing) and index of a point given relative to block b
    pub fn at(&self, b: usize, p: [i32; 3]) -> (usize, usize) { let (d, i) = locate(p); (self.nb[b][d] as usize, i) }
    /// true if no surface passes the cell at c, given relative to block b
    fn empty(&self, b: usize, c: [i32; 3]) -> bool {
        let mut seen = 0;
        for i in 0..8 {
            let (j, i) = self.at(b, [c[0] + (i & 1), c[1] + (i >> 1 & 1), c[2] + (i >> 2)]);
            if j != NONE as usize { seen |= 1 << (self.inside[j][i >> 6] >> (i & 63) & 1); }
        }
        seen != 3
    }
    /// lattice edges of block b that change sign; a missing neighbour counts as unchanged
    pub fn edges(&self, b: usize) -> [u64; 24] {
        const LOW: u64 = 0x0101010101010101;
        let (w, nb) = (&self.inside[b], &self.nb[b]);
        let next = |d: usize| (nb[d] != NONE).then(|| &self.inside[nb[d] as usize]);
        let (nx, ny, nz) = (next(14), next(16), next(22));
        std::array::from_fn(|i| {
            let (z, c) = (i & 7, w[i & 7]);
            c ^ match i >> 3 {
                0 => c >> 1 & !(LOW << 7) | nx.map_or(c & LOW << 7, |n| (n[z] & LOW) << 7),
                1 => c >> 8 | ny.map_or(c & 0xff << 56, |n| n[z] << 56),
                _ if z < 7 => w[z + 1],
                _ => nz.map_or(c, |n| n[0]),
            }
        })
    }
    /// blocks the surface needs but the grid lacks; empty means every cell around every cut edge is complete
    pub fn missing(&self) -> Vec<u64> {
        let need = need();
        let mut out = par::map(self.keys.len().div_ceil(64), |c| {
            let mut out = vec![];
            for b in c * 64..self.keys.len().min(c * 64 + 64) {
                let mut m = 0;
                bits(&self.edges(b), |e| m |= need[e]);
                let p = unkey(self.keys[b]);
                out.extend((0..27).filter(|&d| m >> d & 1 == 1 && self.nb[b][d] == NONE).map(|d| { let o = offset(d); key([p[0] + o[0], p[1] + o[1], p[2] + o[2]]) }));
            }
            out
        }).concat();
        out.sort_unstable();
        out.dedup();
        out
    }
    /// the 8 blocks a cell of block b can reach: slot sx + 2 sy + 4 sz
    fn upper(&self, b: usize) -> [u32; 8] { std::array::from_fn(|i| self.nb[b][13 + (i & 1) + 3 * (i >> 1 & 1) + 9 * (i >> 2)]) }
}

/// cell corner = x | y << 1 | z << 2. Edge = axis * 4 + the lower corner's bit on axis+1 + 2 * its bit on axis+2.
pub struct Case {
    pub loops: u8,
    /// loop of each edge, 255 where the edge is not cut
    pub of: [u8; 12],
    /// faces (axis * 2 + side) whose two segments belong to one loop
    twice: u8,
    /// per face up to two segments, each named by one of its edges (255 = none)
    pub seg: [[u8; 2]; 6],
}
pub fn edge_corner(e: usize) -> usize { let a = e / 4; (e & 1) << ((a + 1) % 3) | (e >> 1 & 1) << ((a + 2) % 3) }
pub fn edge_id(axis: usize, corner: usize) -> usize { axis * 4 + (corner >> ((axis + 1) % 3) & 1) + 2 * (corner >> ((axis + 2) % 3) & 1) }
pub fn cases() -> &'static [Case; 256] {
    static T: OnceLock<Box<[Case; 256]>> = OnceLock::new();
    T.get_or_init(|| Box::new(std::array::from_fn(|cfg| {
        let mut of: [u8; 12] = std::array::from_fn(|e| e as u8);
        let mut seg = [[255; 2]; 6];
        let cut = |i: usize, j: usize| (cfg >> i ^ cfg >> j) & 1 == 1;
        for f in 0..6 {
            let (a, side): (usize, usize) = (f / 2, (f & 1) << (f / 2));
            let (b, c) = (1 << ((a + 1) % 3), 1 << ((a + 2) % 3));
            let ring = [side, side | b, side | b | c, side | c];
            let edge = |i: usize| { let (p, q) = (ring[i % 4], ring[(i + 1) % 4]); edge_id((p ^ q).trailing_zeros() as usize, p & q) };
            let on: Vec<usize> = (0..4).filter(|&i| cut(ring[i], ring[(i + 1) % 4])).collect();
            let mut join = |k: usize, i: usize, j: usize| {
                seg[f][k] = edge(i) as u8;
                let (x, y) = (of[edge(i)], of[edge(j)]);
                for o in &mut of { if *o == x.max(y) { *o = x.min(y); } }
            };
            // a checkerboard face cuts round its outside corners: inside stays joined, so thin diagonal parts survive
            if on.len() == 4 { for (k, i) in (0..4).filter(|&i| cfg >> ring[i] & 1 == 0).enumerate() { join(k, i + 3, i); } }
            else if on.len() == 2 { join(0, on[0], on[1]); }
        }
        let mut roots: Vec<u8> = vec![];
        for e in 0..12 {
            let c = edge_corner(e);
            if !cut(c, c | 1 << (e / 4)) { of[e] = 255; continue; }
            if !roots.contains(&of[e]) { roots.push(of[e]); }
        }
        for o in of.iter_mut().filter(|o| **o != 255) { *o = roots.iter().position(|r| r == o).unwrap() as u8; }
        let twice = (0..6).filter(|&f| seg[f][1] != 255 && of[seg[f][0] as usize] == of[seg[f][1] as usize]).fold(0, |m, f| m | 1 << f);
        Case { loops: roots.len() as u8, of, twice, seg }
    })))
}

/// sums for the point that lies best on a set of tangent planes, in lattice units relative to the block
#[derive(Clone, Copy, Default)]
pub struct Qef { a: [f64; 6], b: [f64; 3], c: f64, p: [f64; 3], n: [f64; 3], k: f64 }
impl Qef {
    #[inline]
    fn add(&mut self, p: V3, n: V3) {
        let (p, n) = ([p.x as f64, p.y as f64, p.z as f64], [n.x as f64, n.y as f64, n.z as f64]);
        let d = n[0] * p[0] + n[1] * p[1] + n[2] * p[2];
        for (s, v) in self.a.iter_mut().zip([n[0] * n[0], n[0] * n[1], n[0] * n[2], n[1] * n[1], n[1] * n[2], n[2] * n[2]]) { *s += v; }
        for i in 0..3 { self.b[i] += n[i] * d; self.p[i] += p[i]; self.n[i] += n[i]; }
        self.c += d * d;
        self.k += 1.0;
    }
    pub fn merge(&mut self, o: &Qef) {
        for i in 0..6 { self.a[i] += o.a[i]; }
        for i in 0..3 { self.b[i] += o.b[i]; self.p[i] += o.p[i]; self.n[i] += o.n[i]; }
        self.c += o.c;
        self.k += o.k;
    }
    /// mean of the cut points
    pub fn mean(&self) -> [f64; 3] { self.p.map(|v| v / self.k) }
    fn mul(&self, x: [f64; 3]) -> [f64; 3] {
        let a = &self.a;
        [a[0] * x[0] + a[1] * x[1] + a[2] * x[2], a[1] * x[0] + a[3] * x[1] + a[4] * x[2], a[2] * x[0] + a[4] * x[1] + a[5] * x[2]]
    }
    /// The mean and the step from it to the best point. A weak pull to the mean (`pull` per plane) decides what the planes leave
    /// open and damps noisy normals.
    fn best(&self, pull: f64) -> ([f64; 3], [f64; 3]) {
        let g = self.mean();
        let ag = self.mul(g);
        let r = [self.b[0] - ag[0], self.b[1] - ag[1], self.b[2] - ag[2]];
        let pull = pull * self.k;
        let [xx, xy, xz, yy, yz, zz] = self.a;
        let (xx, yy, zz) = (xx + pull, yy + pull, zz + pull);
        let (c0, c1, c2) = (yy * zz - yz * yz, xz * yz - xy * zz, xy * yz - xz * yy);
        let det = xx * c0 + xy * c1 + xz * c2;
        let inv = |r: [f64; 3]| [
            (c0 * r[0] + c1 * r[1] + c2 * r[2]) / det,
            (c1 * r[0] + (xx * zz - xz * xz) * r[1] + (xy * xz - xx * yz) * r[2]) / det,
            (c2 * r[0] + (xy * xz - xx * yz) * r[1] + (xx * yy - xy * xy) * r[2]) / det,
        ];
        // the second step takes back what the pull cost where the planes do decide
        let y = inv(r);
        let ay = self.mul(y);
        let z = inv([r[0] - ay[0], r[1] - ay[1], r[2] - ay[2]]);
        (g, [y[0] + z[0], y[1] + z[1], y[2] + z[2]])
    }
    /// best point inside the box lo..lo+size
    pub fn solve(&self, lo: [f64; 3], size: f64) -> [f64; 3] {
        let (g, y) = self.best(PULL);
        // stop at the wall on the way from the mean, which keeps a point on its plane; the margin keeps neighbours apart
        let m = 0.005;
        let s = (0..3).fold(1f64, |s, i| {
            let room = if y[i] > 0.0 { lo[i] + size - m - g[i] } else { g[i] - lo[i] - m };
            if y[i].abs() > room.max(0.0) { s.min(room.max(0.0) / y[i].abs()) } else { s }
        });
        [g[0] + s * y[0], g[1] + s * y[1], g[2] + s * y[2]]
    }
    /// The best point for the cell at c and, if that lies in a neighbour, where. A crease that pokes into a neighbour without
    /// enclosing a lattice point leaves that cell empty; the vertex may then go there, or the edge would be cut off in notches.
    fn reach(&self, c: [i32; 3], empty: impl Fn([i32; 3]) -> bool) -> ([f64; 3], Option<[f64; 3]>) {
        let (g, y) = self.best(PULL);
        let x = [g[0] + y[0], g[1] + y[1], g[2] + y[2]];
        let to = x.map(|v| v.floor() as i32);
        if to == c || self.normal().len() > CREASE || y.iter().map(|v| v * v).sum::<f64>() > 1.0 { return (self.solve(c.map(|v| v as f64), 1.0), None); }
        if empty(to) { (x, None) } else { (self.solve(c.map(|v| v as f64), 1.0), Some(x)) }
    }
    /// root mean square distance from x to the planes
    pub fn err(&self, x: [f64; 3]) -> f64 {
        let ax = self.mul(x);
        ((0..3).map(|i| x[i] * (ax[i] - 2.0 * self.b[i])).sum::<f64>() + self.c).max(0.0).sqrt() / self.k.sqrt()
    }
    /// mean of the normals: length 1 on a flat, less on a crease or corner
    pub fn normal(&self) -> V3 { V3::from(self.n.map(|v| (v / self.k) as f32)) }
}

const PULL: f64 = 0.01;
/// mean normals longer than this are taken as flat (a bend of 28 degrees)
const CREASE: f32 = 0.97;
fn near(a: [i32; 3], b: [i32; 3]) -> bool { (0..3).all(|i| (a[i] - b[i]).abs() <= 1) }

/// The corner where the flat faces around the cell at c meet, though no single cell may see all of them; None if they do not meet
/// in a point close by.
fn corner(g: &Grid, cross: &[Cross], b: usize, c: [i32; 3]) -> Option<([f64; 3], V3)> {
    let mut q = Qef::default();
    for i in 0..64 {
        let p = [c[0] - 1 + (i & 3), c[1] - 1 + (i >> 2 & 3), c[2] - 1 + (i >> 4)];
        let (j, k) = g.at(b, p);
        if j == NONE as usize { continue; }
        for a in 0..3 {
            let e = a << 9 | k;
            if p[a] == c[a] + 2 || cross[j].m[e >> 6] >> (e & 63) & 1 == 0 { continue; }
            let h = cross[j].get(e);
            let mut p = v3(p[0] as f32, p[1] as f32, p[2] as f32);
            p[a] += h.t;
            q.add(p, h.n);
        }
    }
    let [xx, xy, xz, yy, yz, zz] = q.a.map(|v| v / q.k);
    // three directions or it is only an edge
    if xx * (yy * zz - yz * yz) - xy * (xy * zz - yz * xz) + xz * (xy * yz - yy * xz) < 1e-3 { return None; }
    // all planes count in full here, or one seen by a single edge would be outvoted
    let (m, y) = q.best(1e-5);
    let x = [m[0] + y[0], m[1] + y[1], m[2] + y[2]];
    (near(x.map(|v| v.floor() as i32), c) && q.err(x) < 0.01).then(|| (x, q.normal()))
}

/// a better place for the vertex of the cell that holds `p` (relative to the block that found it)
struct Move { p: [f64; 3], n: V3, corner: bool }

/// Puts corners and creases that a neighbour found into the cells they lie in, corners first. A corner in an empty cell goes to the nearest one.
fn shift(g: &Grid, cl: &mut [Cells], frame: &Frame) {
    let mut done = std::collections::HashSet::new();
    for corner in [true, false] {
        for b in 0..cl.len() {
            for m in std::mem::take(&mut cl[b].moves) {
                if m.corner != corner { if corner { cl[b].moves.push(m); } continue; }
                let to = m.p.map(|v| v.floor() as i32);
                let gap = |o: [i32; 3]| (0..3).map(|a| (to[a] as f64 + o[a] as f64 - m.p[a]).max(m.p[a] - (to[a] + o[a] + 1) as f64).max(0.0).powi(2)).sum::<f64>();
                let cell = |o: [i32; 3]| { let (j, i) = g.at(b, [to[0] + o[0], to[1] + o[1], to[2] + o[2]]); (j != NONE as usize && cl[j].mask[i >> 6] >> (i & 63) & 1 == 1).then_some((j, i)) };
                let at = if corner { (0..27).map(offset).filter_map(|o| Some((gap(o), cell(o)?))).min_by(|a, b| a.0.total_cmp(&b.0)).map(|c| c.1) } else { cell([0; 3]) };
                let Some((j, i)) = at else { continue };
                let (cfg, v) = cl[j].get(i);
                let v = v as usize;
                if cases()[cfg as usize].loops != 1 || !corner && cl[j].nrm[v].len() <= CREASE || !done.insert((j, v)) { continue; }
                let p = frame.world(unkey(g.keys[b]), m.p.map(|v| v as f32).into());
                // a corner stays put, its neighbours give way
                (cl[j].safe[v], cl[j].pos[v], cl[j].nrm[v]) = (if corner { p } else { cl[j].pos[v] }, p, m.n);
                if corner { adapt::keep(&mut cl[j].levels, v); }
            }
        }
    }
}

/// the surface cells of one block
pub struct Cells {
    mask: [u64; 8],
    rank: [u16; 8],
    /// corner bits and first vertex (local to the block)
    pub list: Vec<(u8, u16)>,
    pos: Vec<V3>,
    nrm: Vec<V3>,
    /// where the vertex goes when its sharp place folds the surface; empty when that is `pos`
    pub safe: Vec<V3>,
    moves: Vec<Move>,
    levels: Vec<[Level; 3]>,
}
impl Cells {
    #[inline]
    pub fn get(&self, c: usize) -> (u8, u16) { self.list[self.rank[c >> 6] as usize + (self.mask[c >> 6] & ((1 << (c & 63)) - 1)).count_ones() as usize] }
    pub fn each(&self, mut f: impl FnMut(usize, u8, u16)) { let mut i = 0; bits(&self.mask, |c| { let (cfg, v) = self.list[i]; f(c, cfg, v); i += 1; }); }
}

fn cells(g: &Grid, cross: &[Cross], b: usize, frame: &Frame, sharp: bool, tol: f32) -> Cells {
    let (cs, up, at) = (cases(), g.upper(b), unkey(g.keys[b]));
    // the 9 points along x at y, z; a missing block reads as 0 and `whole` skips its cells
    let row = |y: usize, z: usize| (0..2).fold(0u16, |r, sx| {
        let j = up[sx | (y >> 3) << 1 | (z >> 3) << 2];
        if j == NONE { r } else { r | ((g.inside[j as usize][z & 7] >> (8 * (y & 7))) as u16 & if sx == 0 { 0xff } else { 1 }) << (8 * sx) }
    });
    let mut o = Cells { mask: [0; 8], rank: [0; 8], list: vec![], pos: vec![], nrm: vec![], safe: vec![], moves: vec![], levels: vec![] };
    let mut qefs = vec![];
    for z in 0..8 {
        o.rank[z] = o.list.len() as u16;
        for y in 0..8 {
            let whole = |sx: usize| (0..4).all(|i| (i & 1 > y / 7) || (i >> 1 > z / 7) || up[sx | i << 1] != NONE);
            if !whole(0) { continue; }
            let r = [row(y, z), row(y + 1, z), row(y, z + 1), row(y + 1, z + 1)];
            let (all, any) = (r[0] & r[1] & r[2] & r[3], r[0] | r[1] | r[2] | r[3]);
            let mut m = (any | any >> 1) & !(all & all >> 1) & if whole(1) { 0xff } else { 0x7f };
            o.mask[z] |= (m as u64) << (8 * y);
            while m != 0 {
                let x = m.trailing_zeros() as usize;
                m &= m - 1;
                let cfg = (0..4).fold(0, |c, i| c | (r[i] >> x & 3) << (2 * i)) as u8;
                let case = &cs[cfg as usize];
                let mut q = [Qef::default(); 4];
                for e in (0..12).filter(|&e| case.of[e] != 255) {
                    let (a, c) = (e / 4, edge_corner(e));
                    let p = [x + (c & 1), y + (c >> 1 & 1), z + (c >> 2)].map(|v| v as i32);
                    let (d, i) = locate(p);
                    let h = cross[g.nb[b][d] as usize].get(a << 9 | i);
                    let mut p = v3(p[0] as f32, p[1] as f32, p[2] as f32);
                    p[a] += h.t;
                    q[case.of[e] as usize].add(p, h.n);
                }
                o.list.push((cfg, o.pos.len() as u16));
                for q in &q[..case.loops as usize] {
                    let world = |p: [f64; 3]| frame.world(at, p.map(|v| v as f32).into());
                    let mean = world(q.mean());
                    if !sharp { o.pos.push(mean); } else {
                        let c = [x as i32, y as i32, z as i32];
                        let (p, out) = q.reach(c, |c| g.empty(b, c));
                        o.pos.push(world(p));
                        // back to the own cell first, to the mean only if it never left
                        o.safe.push(if p.map(|v| v.floor() as i32) == c { mean } else { world(q.solve(c.map(|v| v as f64), 1.0)) });
                        o.moves.extend(out.map(|p| Move { p, n: q.normal(), corner: false }));
                        if q.normal().len() < CREASE { o.moves.extend(corner(g, cross, b, c).map(|(p, n)| Move { p, n, corner: true })); }
                    }
                    o.nrm.push(q.normal());
                    if tol > 0.0 { qefs.push(*q); }
                }
            }
        }
    }
    if tol > 0.0 { o.levels = adapt::levels(&o, &qefs, tol as f64, |p| frame.world(at, p)); }
    o
}

/// a middle vertex on side `side` (from corner `side` to the next) of quad `quad`; the two quads that meet there agree on `key`
struct Mid { quad: u32, side: u8, key: u64, p: V3 }

/// one quad per cut edge of block b, counter-clockwise from outside
fn quads(g: &Grid, cross: &[Cross], cl: &[Cells], first: &[u32], b: usize, frame: &Frame) -> (Vec<[u32; 4]>, Vec<Mid>) {
    let (cs, nb, at) = (cases(), &g.nb[b], unkey(g.keys[b]));
    let (mut out, mut mids) = (vec![], vec![]);
    bits(&cross[b].m, |e| {
        let (a, i) = (e >> 9, e & 511);
        let (u, v, p) = ((a + 1) % 3, (a + 2) % 3, point(i));
        let mut case = [&cs[0]; 4];
        let mut q: [u32; 4] = std::array::from_fn(|k| {
            let (du, dv) = [(1, 1), (0, 1), (0, 0), (1, 0)][k];
            let mut c = p;
            c[u] -= du;
            c[v] -= dv;
            let (d, i) = locate(c);
            let j = nb[d] as usize;
            let (cfg, v0) = cl[j].get(i);
            case[k] = &cs[cfg as usize];
            first[j] + v0 as u32 + case[k].of[a * 4 + (du + 2 * dv) as usize] as u32
        });
        let low_inside = g.inside[b][i >> 6] >> (i & 63) & 1 == 1;
        for side in 0..4 {
            // the face between cells k and k+1: its axis, which side of cell k, and where it extends from the edge
            let (fa, s, da, dir) = [(u, 1, v, -1), (v, 1, u, 1), (u, 0, v, 1), (v, 0, u, -1)][side];
            if case[side].twice >> (fa * 2 + s) & 1 == 0 || case[(side + 1) % 4].twice >> (fa * 2 + 1 - s) & 1 == 0 { continue; }
            let mut o = p; // the outside corner the segment goes round
            o[a] += low_inside as i32;
            let mut lower = o;
            lower[da] += dir.min(0);
            let (d, j) = locate(lower);
            let h = [cross[b].get(e), cross[nb[d] as usize].get(da << 9 | j)];
            let f3 = |p: [i32; 3]| v3(p[0] as f32, p[1] as f32, p[2] as f32);
            let mut c = [f3(p), f3(lower)];
            c[0][a] += h[0].t;
            c[1][da] += h[1].t;
            let gl = |k: usize| (at[k] * 8 + o[k]) as u64;
            // the outside corner, the face's axis and the quadrant around the corner name one segment
            let along = low_inside as u64; // the edge leaves the corner downward
            let across = (dir < 0) as u64;
            let quad = if (fa + 1) % 3 == a { along | across << 1 } else { across | along << 1 };
            let key = gl(2) << 38 | gl(1) << 21 | gl(0) << 4 | (fa as u64) << 2 | quad;
            mids.push(Mid { quad: out.len() as u32, side: if low_inside { side } else { (6 - side) % 4 } as u8, key, p: frame.world(at, (c[0] + c[1]) * 0.5) });
        }
        if !low_inside { q.reverse(); }
        out.push(q);
    });
    (out, mids)
}

/// quads to triangles. `map` renames merged vertices (empty = none merged); a quad with fewer than three left disappears.
fn triangles(quads: &[[u32; 4]], mids: &[(u32, u8, u32)], pos: &[V3], nrm: &[V3], map: &[u32]) -> Vec<[u32; 3]> {
    const GRAIN: usize = 4096;
    par::map(quads.len().div_ceil(GRAIN), |c| {
        let mut out = Vec::with_capacity(GRAIN * 2);
        let mut mi = mids.partition_point(|m| (m.0 as usize) < c * GRAIN);
        for (i, q) in quads.iter().enumerate().take((c + 1) * GRAIN).skip(c * GRAIN) {
            let q = if map.is_empty() { *q } else { q.map(|v| map[v as usize]) };
            if mids.get(mi).is_some_and(|m| m.0 as usize == i) {
                let mut mid = [NONE; 4];
                while let Some(m) = mids.get(mi).filter(|m| m.0 as usize == i) { mid[m.1 as usize] = m.2; mi += 1; }
                let mut ring = vec![];
                for k in 0..4 { ring.push(q[k]); if mid[k] != NONE && q[k] != q[(k + 1) % 4] { ring.push(mid[k]); } }
                // a fan from a middle vertex: only this quad and its partner know it, so no other edge can coincide
                let s = ring.iter().position(|v| mid.contains(v)).unwrap_or(0);
                ring.rotate_left(s);
                for k in 1..ring.len() - 1 { let t = [ring[0], ring[k], ring[k + 1]]; if t[0] != t[1] && t[1] != t[2] && t[2] != t[0] { out.push(t); } }
                continue;
            }
            let [a, b, c, d] = q;
            if a == c || b == d { continue; }
            if a == b || c == d || b == c || d == a {
                let t = if a == b { [a, c, d] } else if b == c || c == d { [a, b, d] } else { [a, b, c] };
                if t[0] != t[1] && t[1] != t[2] && t[2] != t[0] { out.push(t); }
                continue;
            }
            let p = q.map(|v| pos[v as usize]);
            let s = q.map(|v| nrm[v as usize]);
            let len = s.map(V3::len);
            let (ac, bd) = (p[2] - p[0], p[3] - p[1]);
            // along a crease if there is one, else the shorter diagonal; the bias keeps flats from flickering on rounding
            let crease = len[1] + len[3] - len[0] - len[2];
            let mut first = if crease.abs() > 0.02 { crease > 0.0 } else { ac.len2() <= bd.len2() * 1.01 };
            let folds = |t: [usize; 3]| (p[t[1]] - p[t[0]]).cross(p[t[2]] - p[t[0]]).dot(s[t[0]] + s[t[1]] + s[t[2]]) <= 0.0;
            let bad = [folds([0, 1, 2]) || folds([0, 2, 3]), folds([1, 2, 3]) || folds([1, 3, 0])];
            if bad[!first as usize] && !bad[first as usize] { first = !first; }
            out.extend(if first { [[a, b, c], [a, c, d]] } else { [[b, c, d], [b, d, a]] });
        }
        out
    }).concat()
}

/// The surface of a complete grid (`missing()` is empty): vertices in world space and triangles. `tol` in voxels, 0 = uniform.
pub fn surface(g: &Grid, cross: &[Cross], frame: &Frame, sharp: bool, tol: f32) -> (Vec<V3>, Vec<[u32; 3]>) {
    let n = g.keys.len();
    let mut cl = par::map(n, |b| cells(g, cross, b, frame, sharp, tol));
    if sharp { shift(g, &mut cl, frame); }
    let mut first = Vec::with_capacity(n + 1);
    first.push(0u32);
    for c in &cl { first.push(first.last().unwrap() + c.pos.len() as u32); }
    let per = par::map(n, |b| quads(g, cross, &cl, &first, b, frame));
    let mut pos: Vec<V3> = Vec::with_capacity(first[n] as usize);
    let (mut nrm, mut safe) = (Vec::with_capacity(first[n] as usize), vec![]);
    for c in &mut cl { pos.append(&mut c.pos); nrm.append(&mut c.nrm); safe.append(&mut c.safe); }
    let (mut all, mut mids) = (Vec::with_capacity(per.iter().map(|q| q.0.len()).sum()), vec![]);
    let mut seen = std::collections::HashMap::new();
    for (q, m) in per {
        for m in m {
            let id = *seen.entry(m.key).or_insert_with(|| { pos.push(m.p); nrm.push(V3::default()); pos.len() as u32 - 1 });
            mids.push((all.len() as u32 + m.quad, m.side, id));
        }
        all.extend_from_slice(&q);
    }
    let levels: Vec<[Level; 3]> = cl.iter_mut().flat_map(|c| std::mem::take(&mut c.levels)).collect();
    adapt::settle(pos, nrm, &safe, &levels, &first, |p, n, map| triangles(&all, &mids, p, n, map))
}
