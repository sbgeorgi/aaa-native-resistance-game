//! Edge collapse by quadric error (Garland-Heckbert 1997, attributes after Hoppe 1999).
//!
//! Large meshes are cut into spatial pieces that collapse in parallel with their shared vertices frozen, all to the same cost
//! level, so the order stays close to one global queue; the pieces are then joined and one queue finishes to the exact count.
//! Every quadric is stored relative to its own vertex, which keeps f32 accurate at any distance from the origin.
use crate::near::{barycentric, closest, fit};
use crate::topo::{at, edges, nx, pv, take, wedges, NONE};
use base::{bail, par, Attr, Dom, Mesh, Res, V2, V3};

/// What to reduce to. Give at least one of `tris`, `max_err`, `planar_deg`; zero means "no such limit".
#[derive(Clone, Debug, Default)]
pub struct Decimate {
    /// triangle budget: the result has this many or one fewer (more only where locks, the limits below or non-manifold edges forbid it: `remesh` triangle soup first)
    pub tris: usize,
    /// metres a merged vertex may lie off the surface it stands for: a root mean square, single points can be 2 to 3 times further
    pub max_err: f32,
    /// open edges stay exactly as they are; otherwise they are simplified too, but keep their line
    pub keep_border: bool,
    /// attributes that count as error, e.g. ("uv", 0.5): a difference of 1.0 weighs as much as `weight` x the mesh's size.
    /// Lines where they are cut are kept, as uv seams always are. Every other attribute just follows the surface.
    pub keep_attrs: Vec<(String, f32)>,
    /// per vertex: true = never moves or disappears
    pub lock: Option<Vec<bool>>,
    /// no triangle may turn further than this from the way it faced at the start; alone it dissolves flat areas
    pub planar_deg: f32,
    /// every face counts by its length, not by its area: for a mesh that is low-poly already, where the narrow faces of a rim, a rod or
    /// an eye are there on purpose. By area they lose to the wide faces beside them; an outline that moves is seen along its length.
    pub even: bool,
}

/// f(x) = x'Ax + 2b.x + c, squared distance times weight, x relative to the owning vertex
#[derive(Clone, Copy, Default)]
struct Quad { a: [f32; 6], b: V3, c: f32, w: f32, /** surface that went in the merges so far, less what they added (`even` only) */ gone: f32 }
impl Quad {
    /// w * (n.x)^2
    fn plane(n: V3, w: f32) -> Quad { Quad { a: [n.x * n.x, n.x * n.y, n.x * n.z, n.y * n.y, n.y * n.z, n.z * n.z].map(|x| x * w), w, ..Default::default() } }
    fn add(&mut self, o: &Quad) { for i in 0..6 { self.a[i] += o.a[i]; } self.b += o.b; self.c += o.c; self.w += o.w; self.gone += o.gone; }
    #[inline] fn mul(&self, x: V3) -> V3 {
        let a = &self.a;
        base::v3(a[0] * x.x + a[1] * x.y + a[2] * x.z, a[1] * x.x + a[3] * x.y + a[4] * x.z, a[2] * x.x + a[4] * x.y + a[5] * x.z)
    }
    #[inline] fn eval(&self, x: V3) -> f32 { x.dot(self.mul(x) + self.b * 2.0) + self.c }
    /// the same function seen from an origin moved by d
    #[inline] fn moved(&self, d: V3) -> Quad { Quad { b: self.b + self.mul(d), c: self.eval(d), ..*self } }
    /// the minimum, drawn very slightly towards m so that flat and straight regions have an answer too
    fn min(&self, m: V3) -> V3 {
        let a = self.a.map(|x| x as f64);
        let l = (a[0] + a[3] + a[5]) * PULL + 1e-300;
        let (xx, yy, zz) = (a[0] + l, a[3] + l, a[5] + l);
        let r = [0, 1, 2].map(|k| l * m[k] as f64 - self.b[k] as f64);
        let (c0, c1, c2) = (yy * zz - a[4] * a[4], a[2] * a[4] - a[1] * zz, a[1] * a[4] - yy * a[2]);
        let det = xx * c0 + a[1] * c1 + a[2] * c2;
        let (c3, c4, c5) = (xx * zz - a[2] * a[2], a[1] * a[2] - xx * a[4], xx * yy - a[1] * a[1]);
        base::v3(((c0 * r[0] + c1 * r[1] + c2 * r[2]) / det) as f32, ((c1 * r[0] + c3 * r[1] + c4 * r[2]) / det) as f32, ((c2 * r[0] + c4 * r[1] + c5 * r[2]) / det) as f32)
    }
}
const PULL: f64 = 1e-6;
/// cost of length alone, so that flat areas shrink to even triangles
const LENGTH: f32 = 1e-6;
const BORDER: f32 = 10.0;
/// BORDER with `even`: just less than a face, or a rim hidden in another part wins over the face that is seen
const RIM: f32 = 0.7;
const SEAM: f32 = 1.0;
/// Height over length a new triangle needs. A stricter limit blocks the cheap collapses of thin sheets, and dear ones that
/// eat into the shape run in their place: four times the error at 0.04.
const SLIVER: f32 = 1e-4;
/// With `even`, what lost surface costs against surface that moved: by distance alone a thin rod keeps its bends and gives up its width,
/// until it is a needle
const THIN: f32 = 10.0;
/// THIN for closing the end of a three-sided rod, open or with a lid, after which the rest of it runs to a point for nothing
const SHUT: f32 = 50.0;
/// corners in a ring that is searched through once instead of once a neighbour
const HUB: usize = 48;
/// triangles in one parallel piece: its working set fits a core's L2
const PIECE: usize = 24000;

/// Face attribute that numbers the polygon each triangle came from. Its borders are every quad's outline, not lines of the surface,
/// and it means nothing once edges have collapsed.
const POLY: &str = "poly";

// what a vertex may do. Lower may merge into higher; two on lines only along the line
const FREE: u8 = 0;
const LINE: u8 = 1;
const JOINT: u8 = 2;
const PINNED: u8 = 3;
/// shared with another piece: not touched until the pieces are joined
const FROZEN: u8 = 4;

struct Plan<'a> {
    m: &'a Mesh,
    o: &'a Decimate,
    /// per-vertex and per-corner attributes, laid out one after another in a wedge's row
    cols: Vec<&'a Attr>,
    stride: usize,
    /// (start, floats) of the attributes whose cuts are lines to keep
    seams: Vec<(usize, usize)>,
    /// start of each uv layer
    uv: Vec<usize>,
    faces: Vec<&'a Attr>,
    /// (float in the row, scale) of the kept attributes
    keep: Vec<(usize, f32)>,
    unit: Vec<(usize, usize)>,
    skin: Option<(usize, usize)>,
    per_area: f32,
    cos: f32,
}

/// A wedge is one vertex with one set of attribute values; vertices on a seam have several.
struct Work<'a> {
    p: &'a Plan<'a>,
    pos: Vec<V3>,
    from: Vec<u32>,
    tri: Vec<[u32; 3]>,
    face: Vec<u32>,
    /// per triangle, bit k: the edge from corner k is a border or a seam
    line: Vec<u8>,
    /// corners of one vertex in a ring; dead ones are dropped when the ring is next walked
    next: Vec<u32>,
    head: Vec<u32>,
    kind: Vec<u8>,
    q: Vec<Quad>,
    wedge: Vec<u32>,
    row: Vec<f32>,
    aq: Vec<Quad>,
    /// per wedge and kept float: weighted sum of gradients and of values (relative to the row's value)
    ag: Vec<[f32; 4]>,
    live: usize,
    err: f32,
    relaxed: bool,
    // queue of vertices by the cost of the best edge each owns (an edge belongs to its lower vertex)
    heap: Vec<(f32, u32)>,
    slot: Vec<u32>,
    best: Vec<u32>,
    mark: Vec<u32>,
    stamp: u32,
    ru: Vec<u32>,
    rv: Vec<u32>,
    ga: Vec<[f32; 4]>,
    list: Vec<u32>,
    near: Vec<u32>,
    /// new rows of the pairs being collapsed
    rows: Vec<f32>,
    /// `source` of each pair, as the last `valid` found it; `seen` says it did
    found: [[(u32, f32); 3]; 2],
    seen: bool,
    /// the last corner of a three-sided hole that the collapse closes, or NONE
    shut: u32,
    /// a whole piece went
    lost: bool,
    /// the least that the last `valid` collapse may cost, because it takes a whole piece away; else 0
    price: f32,
    /// (stays, goes) of the whole section of a rod that the last `valid` collapse takes with it; empty for a single edge
    band: Vec<(u32, u32)>,
}

impl<'a> Work<'a> {
    fn new(p: &'a Plan<'a>, faces: &[u32], frozen: impl Fn(u32) -> bool) -> Work<'a> {
        // global to local vertex numbers in order of first use, through a small open hash
        let mask = (faces.len() * 6).next_power_of_two() - 1;
        let mut hash = vec![(NONE, 0u32); mask + 1];
        let (mut from, mut tri) = (vec![], Vec::with_capacity(faces.len()));
        for &f in faces {
            tri.push(p.m.tri[f as usize].map(|g| {
                let mut h = (g as usize).wrapping_mul(0x9e37_79b1) >> 7 & mask;
                while hash[h].0 != g && hash[h].0 != NONE { h = (h + 1) & mask; }
                if hash[h].0 == NONE { hash[h] = (g, from.len() as u32); from.push(g); }
                hash[h].1
            }));
        }
        drop(hash);
        let nv = from.len();
        let mut w = Work {
            p, pos: from.iter().map(|&g| p.m.pos[g as usize]).collect(), face: faces.to_vec(), line: vec![], next: vec![], head: vec![], kind: vec![],
            q: vec![Quad::default(); nv], wedge: vec![], row: vec![], aq: vec![], ag: vec![], live: tri.len(), err: 0.0, relaxed: false,
            heap: vec![], slot: vec![], best: vec![], mark: vec![], stamp: 0, ru: vec![], rv: vec![], ga: vec![], list: vec![], near: vec![], rows: vec![], found: Default::default(), seen: false, shut: NONE, lost: false, price: 0.0, band: vec![], from, tri,
        };
        if p.stride > 0 {
            let g = |c: usize| faces[c / 3] as usize * 3 + c % 3;
            let (of, rep) = wedges(&w.tri, nv, |a, b| p.cols.iter().all(|x| x.dom == Dom::Vert || at(x, g(a)) == at(x, g(b))));
            for &c in &rep {
                let c = g(c as usize);
                for x in &p.cols { w.row.extend_from_slice(at(x, if x.dom == Dom::Vert { p.m.tri[c / 3][c % 3] as usize } else { c })); }
            }
            w.wedge = of;
            if !p.keep.is_empty() { w.aq = vec![Quad::default(); rep.len()]; w.ag = vec![[0.0; 4]; rep.len() * p.keep.len()]; }
        }
        for f in 0..w.tri.len() {
            let c = w.tri[f].map(|v| w.pos[v as usize]);
            let n = (c[1] - c[0]).cross(c[2] - c[0]);
            let l = n.len();
            if l <= 0.0 { continue; }
            let area = l * 0.5 * p.per_area;
            // by the angle a corner fills, so that it does not matter which way a quad was cut
            let side = [0, 1, 2].map(|k| (c[(k + 1) % 3] - c[k]).norm());
            let long = side_max(&c) * p.per_area.sqrt();
            let share = [0, 1, 2].map(|k| if p.o.even { (-side[k].dot(side[(k + 2) % 3])).clamp(-1.0, 1.0).acos() * std::f32::consts::FRAC_2_PI * long } else { area });
            for (v, t) in w.tri[f].into_iter().zip(share) { w.q[v as usize].add(&Quad::plane(n / l, t)); }
            // gradient of each kept value over the triangle
            let grad = [0, 1, 2].map(|k| (n / l).cross(c[(k + 2) % 3] - c[(k + 1) % 3]) / l);
            for (j, &(col, s)) in p.keep.iter().enumerate() {
                let x = [0, 1, 2].map(|k| w.row[w.wedge[f * 3 + k] as usize * p.stride + col] * s);
                let g = grad[0] * x[0] + grad[1] * x[1] + grad[2] * x[2];
                for (k, t) in share.into_iter().enumerate() {
                    let mut q = Quad::plane(g, t);
                    if j > 0 { q.w = 0.0; }
                    let i = w.wedge[f * 3 + k] as usize;
                    w.aq[i].add(&q);
                    let s = &mut w.ag[i * p.keep.len() + j];
                    for (a, b) in s.iter_mut().zip([g.x, g.y, g.z]) { *a += b * t; }
                }
            }
        }
        w.link(|v| frozen(v), |a, b| !(frozen(a) && frozen(b)));
        w
    }
    /// corner rings, vertex kinds and line quadrics; `fresh` says which edges (global vertices) still need their quadric
    fn link(&mut self, frozen: impl Fn(u32) -> bool, fresh: impl Fn(u32, u32) -> bool) {
        let (nv, nt) = (self.pos.len(), self.tri.len());
        self.head = vec![NONE; nv];
        self.next = vec![0; nt * 3];
        for (c, &v) in self.tri.as_flattened().iter().enumerate() {
            let h = &mut self.head[v as usize];
            if *h == NONE { *h = c as u32; self.next[c] = c as u32; } else { self.next[c] = self.next[*h as usize]; self.next[*h as usize] = c as u32; }
        }
        self.line = vec![0; nt];
        self.kind = vec![0; nv];
        let mut lines = vec![0u32; nv];
        let Work { p, tri, pos, from, face, line, kind, q, wedge, row, .. } = self;
        let t = tri.as_flattened();
        edges(tri, nv, |a, b, g| {
            let same = |s: usize, n: usize, i: usize, j: usize| {
                let (i, j) = (wedge[i] as usize * p.stride + s, wedge[j] as usize * p.stride + s);
                i == j || row[i..i + n] == row[j..j + n]
            };
            let (hard, soft) = match *g {
                // a piece's own rim is not a border
                [_] => { let f = frozen(from[a as usize]) && frozen(from[b as usize]); (!f, false) }
                [(_, x), (_, y)] if t[x as usize] != t[y as usize] => {
                    let (x, y) = (x as usize, y as usize);
                    let cut = p.seams.iter().any(|&(s, n)| !same(s, n, x, nx(y)) || !same(s, n, nx(x), y));
                    (cut, !cut && p.faces.iter().any(|s| at(s, face[x / 3] as usize) != at(s, face[y / 3] as usize)))
                }
                _ => { for v in [a, b] { kind[v as usize] = PINNED; } (true, false) }
            };
            if g.len() == 1 && hard && p.o.keep_border { for v in [a, b] { kind[v as usize] = PINNED; } }
            if hard { for v in [a, b] { lines[v as usize] += 1; } for &(_, c) in g { line[c as usize / 3] |= 1 << (c % 3); } }
            if (hard || soft) && fresh(from[a as usize], from[b as usize]) {
                let e = pos[b as usize] - pos[a as usize];
                for &(_, c) in g {
                    let c = tri[c as usize / 3].map(|v| pos[v as usize]);
                    let n = e.cross((c[1] - c[0]).cross(c[2] - c[0])).norm();
                    let mut l = Quad::plane(n, if p.o.even { e.len() * p.per_area.sqrt() } else { e.len2() * p.per_area } * if g.len() > 1 { SEAM } else if p.o.even { RIM } else { BORDER });
                    l.w = 0.0;
                    for v in [a, b] { q[v as usize].add(&l); }
                }
            }
        });
        for v in 0..nv {
            let g = from[v];
            let k = match lines[v] { 0 => FREE, 2 => LINE, _ => JOINT };
            kind[v] = if frozen(g) { FROZEN } else if p.o.lock.as_ref().is_some_and(|l| l[g as usize]) { PINNED } else { kind[v].max(k) };
        }
        self.mark = vec![0; nv];
        self.stamp = 0;
        self.slot = vec![NONE; nv];
        self.best = vec![NONE; nv];
    }
    /// joins finished pieces; `frozen` tells which vertices they share
    fn join(p: &'a Plan<'a>, parts: Vec<Work<'a>>, frozen: impl Fn(u32) -> bool) -> Work<'a> {
        let mut o = Work::new(p, &[], |_| false);
        let mut of = std::collections::HashMap::new();
        for w in parts {
            o.err = o.err.max(w.err);
            o.lost |= w.lost;
            o.live += w.live;
            let rows = if p.stride > 0 { o.row.len() / p.stride } else { 0 } as u32;
            let mut map = vec![NONE; w.pos.len()];
            for f in (0..w.tri.len()).filter(|&f| w.tri[f][0] != NONE) {
                let t = w.tri[f].map(|v| {
                    let (v, g) = (v as usize, w.from[v as usize]);
                    if map[v] == NONE {
                        let mut add = || { o.pos.push(w.pos[v]); o.from.push(g); o.q.push(Quad::default()); o.pos.len() as u32 - 1 };
                        map[v] = if frozen(g) { *of.entry(g).or_insert_with(add) } else { add() };
                        o.q[map[v] as usize].add(&w.q[v]);
                    }
                    map[v]
                });
                o.tri.push(t);
                o.face.push(w.face[f]);
                if p.stride > 0 { o.wedge.extend_from_slice(&w.wedge[f * 3..f * 3 + 3]); let n = o.wedge.len(); for x in &mut o.wedge[n - 3..] { *x += rows; } }
            }
            o.row.extend(w.row);
            o.aq.extend(w.aq);
            o.ag.extend(w.ag);
        }
        if p.stride > 0 {
            let row = |i: usize| &o.row[i * p.stride..(i + 1) * p.stride];
            let (to, rep) = wedges(&o.tri, o.pos.len(), |a, b| o.wedge[a] == o.wedge[b] || row(o.wedge[a] as usize) == row(o.wedge[b] as usize));
            let nk = p.keep.len();
            let (mut aq, mut ag) = (vec![Quad::default(); if nk > 0 { rep.len() } else { 0 }], vec![[0f32; 4]; rep.len() * nk]);
            let mut seen = vec![false; o.row.len() / p.stride];
            for (c, &w) in to.iter().enumerate() {
                let (w, old) = (w as usize, o.wedge[c] as usize);
                if nk > 0 && !std::mem::replace(&mut seen[old], true) {
                    aq[w].add(&o.aq[old]);
                    for j in 0..nk { for k in 0..4 { ag[w * nk + j][k] += o.ag[old * nk + j][k]; } }
                }
            }
            o.row = rep.iter().flat_map(|&c| row(o.wedge[c as usize] as usize).iter().copied()).collect();
            (o.wedge, o.aq, o.ag) = (to, aq, ag);
        }
        o.link(|_| false, |a, b| frozen(a) && frozen(b));
        o
    }

    /// live corners of v into `out`, unlinking dead ones
    fn ring(&mut self, v: u32, out: &mut Vec<u32>) {
        out.clear();
        let h = self.head[v as usize];
        if h == NONE { return; }
        let (mut c, mut dead) = (h, false);
        loop {
            if self.tri[c as usize / 3][0] != NONE { out.push(c); } else { dead = true; }
            c = self.next[c as usize];
            if c == h { break; }
        }
        if dead { self.relink(v, out); }
    }
    fn relink(&mut self, v: u32, list: &[u32]) {
        self.head[v as usize] = list.first().copied().unwrap_or(NONE);
        for i in 0..list.len() { self.next[list[i] as usize] = list[if i + 1 == list.len() { 0 } else { i + 1 }]; }
    }
    #[inline] fn v(&self, c: usize) -> u32 { self.tri[c / 3][c % 3] }

    /// quadric of the merged wedge (a at the origin, b seen from a) before and after eliminating the values; sums go to self.ga
    fn merge_attr(&mut self, a: usize, b: usize, by: V3) -> (Quad, Quad) {
        let (nk, st) = (self.p.keep.len(), self.p.stride);
        let mut qb = self.aq[b];
        self.ga.clear();
        for (j, &(col, s)) in self.p.keep.iter().enumerate() {
            let d = (self.row[b * st + col] - self.row[a * st + col]) * s;
            let g = self.ag[b * nk + j];
            qb.c += d * (2.0 * g[3] + qb.w * d);
            qb.b += V3::from([g[0], g[1], g[2]]) * d;
            self.ga.push([g[0], g[1], g[2], g[3] + qb.w * d + g[0] * by.x + g[1] * by.y + g[2] * by.z]);
        }
        let mut q = qb.moved(by);
        q.add(&self.aq[a]);
        let mut r = q;
        for j in 0..nk {
            let g = &mut self.ga[j];
            for k in 0..4 { g[k] += self.ag[a * nk + j][k]; }
            let n = V3::from([g[0], g[1], g[2]]);
            let e = Quad::plane(n, -1.0 / q.w.max(1e-30));
            for k in 0..6 { r.a[k] += e.a[k]; }
            r.b += n * (g[3] * e.w);
            r.c += g[3] * g[3] * e.w;
        }
        (q, r)
    }
    /// pairs of wedges (at u, at v) that meet in the triangles on edge uv, and whether the edge is a border or seam
    fn pairs(&self, u: u32, v: u32, ru: &[u32]) -> ([(u32, u32); 2], usize, bool) {
        let (mut out, mut n, mut shared, mut line) = ([(NONE, NONE); 2], 0, 0, false);
        for &c in ru {
            let (c, f) = (c as usize, c as usize / 3);
            for (d, e) in [(nx(c), c), (pv(c), pv(c))] {
                if self.v(d) != v { continue; }
                shared += 1;
                line |= self.line[f] >> (e % 3) & 1 != 0;
                if !self.wedge.is_empty() {
                    let x = (self.wedge[c], self.wedge[d]);
                    if n < 2 && !out[..n].iter().any(|o| o.0 == x.0 || o.1 == x.1) { out[n] = x; n += 1; }
                }
            }
        }
        debug_assert!(self.v(ru[0] as usize) == u);
        (out, n, line || shared == 1)
    }
    /// where edge uv would collapse to, its cost and its geometric quadric seen from u
    fn edge(&mut self, u: u32, v: u32, ru: &[u32]) -> Option<(f32, V3, Quad)> {
        let (a, b) = (u as usize, v as usize);
        let (ka, kb) = (self.kind[a], self.kind[b]);
        let (lo, hi) = (ka.min(kb), ka.max(kb));
        if hi == FROZEN || lo >= PINNED { return None; }
        let loose = self.relaxed && hi < PINNED;
        if !loose && lo >= JOINT { return None; }
        let need = !self.p.keep.is_empty() || !loose && lo == LINE;
        let (pairs, n, line) = if need { self.pairs(u, v, ru) } else { ([(NONE, NONE); 2], 0, true) };
        if !line && !loose && lo == LINE { return None; }
        let e = self.pos[b] - self.pos[a];
        let mut g = self.q[b].moved(-e);
        g.add(&self.q[a]);
        let mut q = g;
        if !self.p.keep.is_empty() {
            for &(x, y) in &pairs[..n] { let r = self.merge_attr(x as usize, y as usize, -e).1; q.add(&r); }
        }
        let l2 = e.len2();
        let at = |x: V3| {
            let k = q.eval(x).max(0.0) + LENGTH * g.w * l2;
            if !self.p.o.even { return (k, x, g); }
            let (gone, _, long) = self.shrink(u, v, x);
            let g = Quad { gone: g.gone + gone, ..g };
            (k + THIN * g.gone * g.gone / long * self.p.per_area.sqrt(), x, g)
        };
        if !loose && ka != kb || hi >= PINNED { return Some(at(if ka > kb { V3::default() } else { e })); }
        let x = q.min(e * 0.5);
        // an end that is as good wins, which keeps corners exact; a solution that ran away along a free direction is no choice
        let x = if (x - e * 0.5).len2() <= 4.0 * l2 { x } else { e * 0.5 };
        [V3::default(), e, x].map(at).into_iter().reduce(|a, b| if b.0 < a.0 { b } else { a })
    }
    /// the area that goes when u and v meet at pos[u] + x, all there is around them, and the longest side
    fn shrink(&self, u: u32, v: u32, x: V3) -> (f32, f32, f32) {
        let p = self.pos[u as usize] + x;
        let (mut was, mut is, mut long) = (0.0, 0.0, 0f32);
        for (at, other) in [(u, v), (v, u)] {
            let (mut c, o) = (self.head[at as usize], self.pos[at as usize]);
            for _ in 0..HUB {
                let (i, j) = (nx(c as usize), pv(c as usize));
                if self.tri[c as usize / 3][0] != NONE {
                    let ends = [self.v(i), self.v(j)];
                    let [a, b] = ends.map(|w| self.pos[w as usize]);
                    let edge = ends.contains(&other);
                    long = long.max((a - o).len2()).max((b - a).len2());
                    // the faces on the edge itself are met twice
                    if !edge || at == u { was += (a - o).cross(b - o).len(); }
                    if !edge { is += (a - p).cross(b - p).len(); }
                }
                c = self.next[c as usize];
                if c == self.head[at as usize] { break; }
            }
        }
        ((was - is) * 0.5, was * 0.5, long.sqrt().max(1e-30))
    }
    /// may uv collapse to pos[u] + x? needs ru and rv. Refuses anything that folds, flips, pinches or leaves a doubled triangle.
    fn valid(&mut self, u: u32, v: u32, x: V3, g: &Quad) -> bool {
        let o = self.p.o;
        if o.max_err > 0.0 && (g.eval(x).max(0.0) / g.w.max(1e-30)).sqrt() > o.max_err { return false; }
        if self.stamp > u32::MAX - 8 { self.mark.fill(0); self.stamp = 0; }
        self.stamp += 4;
        let s = self.stamp;
        self.seen = false;
        self.price = 0.0;
        self.band.clear();
        if o.even && o.max_err == 0.0 && o.planar_deg == 0.0 && !self.relaxed { if let Some(ok) = self.rod(u, v) { return ok; } }
        let t = |w: &Work, c: u32| (w.v(nx(c as usize)), w.v(pv(c as usize)));
        let (mut shared, mut common, mut double_u, mut double_v, mut rest) = (0, 0, false, false, 0);
        for i in 0..self.ru.len() { let (a, b) = t(self, self.ru[i]); self.mark[a as usize] = s; self.mark[b as usize] = s; shared += (a == v || b == v) as u32; }
        for i in 0..self.rv.len() {
            let (a, b) = t(self, self.rv[i]);
            for w in [a, b] { if w != u && self.mark[w as usize] == s { self.mark[w as usize] = s + 1; common += 1; } }
            rest += (a != u && b != u) as u32;
            // later neighbours may still turn common, so look again below
        }
        self.shut = NONE;
        let mut end = false;
        if common != shared {
            // the third corner of a three-sided hole is a common neighbour without a triangle: the hole may close. Pinholes, as at the
            // pole of a lathed cap, would otherwise keep their corners to the end while the outline gives way.
            if common != 2 || shared != 1 || self.kind[u as usize] != LINE || self.kind[v as usize] != LINE { return false; }
            let (a, b) = (self.rim(&self.ru, v), self.rim(&self.rv, u));
            if a != b || a == NONE { return false; }
            self.shut = a;
            end = true;
        }
        let both = |w: &Work, c: u32, not: u32| { let (a, b) = t(w, c); a != not && b != not && w.mark[a as usize] == s + 1 && w.mark[b as usize] == s + 1 };
        for i in 0..self.ru.len() { double_u |= both(self, self.ru[i], v); let (a, b) = t(self, self.ru[i]); rest += (a != v && b != v) as u32; }
        for i in 0..self.rv.len() { double_v |= both(self, self.rv[i], u); }
        // a tetrahedron or a lone triangle vanishes whole when that costs less than shrinking what is larger, so a heap of shards loses
        // its smallest; without a budget to meet every piece stays
        if double_u && double_v || rest == 0 {
            // what goes is the piece, not the edge: a spine is no cheaper than its length for being thin
            let long = self.ru.iter().map(|&c| side_max(&self.tri[c as usize / 3].map(|v| self.pos[v as usize]))).fold(0.0, f32::max);
            self.price = g.w * long * long * 0.25;
            return o.tris > 0 && (rest == 2 || rest == 0);
        }
        if shared == 2 && (self.relaxed || self.kind[u as usize].min(self.kind[v as usize]) >= LINE) && self.open(0) && self.open(1) { return false; }
        if o.even && !self.relaxed && (end || self.ru.iter().any(|&c| { let (a, b) = t(self, c); (a == v || b == v) && self.lid(c / 3) })) {
            let (gone, _, long) = self.shrink(u, v, x);
            let gone = gone.max((self.pos[v as usize] - self.pos[u as usize]).len() * long * 0.5);
            self.price = SHUT * gone * gone / long * self.p.per_area.sqrt();
        }
        let p = self.pos[u as usize] + x;
        for i in 0..self.ru.len() + self.rv.len() {
            let c = if i < self.ru.len() { self.ru[i] } else { self.rv[i - self.ru.len()] };
            let (a, b) = t(self, c);
            if a == u || a == v || b == u || b == v { continue; }
            let (a, b, c0) = (self.pos[a as usize], self.pos[b as usize], self.pos[self.v(c as usize) as usize]);
            let (e, old, new) = (b - a, (a - c0).cross(b - c0), (a - p).cross(b - p));
            let (lo, ln) = (old.len(), new.len());
            // a sliver only where one was already; those have no side to keep
            let span = |p: V3| e.len2().max((a - p).len2()).max((b - p).len2());
            let thin = ln < SLIVER * span(p);
            if lo <= 0.0 || thin && lo < SLIVER * span(c0) { continue; }
            if thin || old.dot(new) <= 0.5 * lo * ln { return false; }
            if o.planar_deg > 0.0 { let n = self.p.m.cross(self.face[c as usize / 3] as usize); if n.dot(new) < self.p.cos * n.len() * ln { return false; } }
        }
        self.p.uv.is_empty() || self.relaxed || self.unfolded(u, v, x)
    }
    /// is f a face on its own, turned away from all around it: the end of a three-sided rod?
    fn lid(&self, f: u32) -> bool {
        let t = self.tri[f as usize];
        let n = |t: [u32; 3]| { let [a, b, c] = t.map(|v| self.pos[v as usize]); (b - a).cross(c - a) };
        let own = n(t);
        (0..3).all(|k| self.look(t[k]).map(|c| c / 3).find(|&g| g != f && self.tri[g as usize].contains(&t[(k + 1) % 3])).is_some_and(|g| { let o = n(self.tri[g as usize]); own.dot(o) < 0.5 * own.len() * o.len() }))
    }
    /// does every triangle that stays keep its side up in uv?
    fn unfolded(&mut self, u: u32, v: u32, x: V3) -> bool {
        let (st, e) = (self.p.stride, self.pos[v as usize] - self.pos[u as usize]);
        let (pairs, n, _) = self.pairs(u, v, &self.ru);
        let ok = pairs[..n].iter().enumerate().all(|(k, &(a, b))| {
            let from = self.source(u, (a, b), x, e, &self.ru, &self.rv);
            self.found[k] = from;
            self.p.uv.iter().all(|&s| {
                let at = |w: u32| { let i = w as usize * st + s; V2 { x: self.row[i], y: self.row[i + 1] } };
                let new = from.iter().fold(V2 { x: 0.0, y: 0.0 }, |q, &(w, k)| { let p = at(w); V2 { x: q.x + p.x * k, y: q.y + p.y * k } });
                self.ru.iter().map(|c| (c, a, v)).chain(self.rv.iter().map(|c| (c, b, u))).all(|(&c, w, other)| {
                    let (c, i, j) = (c as usize, nx(c as usize), pv(c as usize));
                    if self.wedge[c] != w || self.v(i) == other || self.v(j) == other { return true; }
                    let (i, j) = (at(self.wedge[i]), at(self.wedge[j]));
                    let area = |p: V2| (i.x - p.x) * (j.y - p.y) - (i.y - p.y) * (j.x - p.x);
                    let far = |p: V2| (i.x - p.x).powi(2) + (i.y - p.y).powi(2) + (j.x - p.x).powi(2) + (j.y - p.y).powi(2);
                    let (was, is) = (area(at(w)), area(new));
                    was == 0.0 || is * was.signum() > SLIVER * far(new)
                })
            })
        });
        self.seen = ok;
        ok
    }
    /// what the attributes at pos[u] + x are mixed from: wedges and shares. Read off the old surface around the edge, on this side
    /// of a seam, at the point nearest to the new vertex.
    fn source(&self, u: u32, (a, b): (u32, u32), x: V3, e: V3, ru: &[u32], rv: &[u32]) -> [(u32, f32); 3] {
        if x == V3::default() || x == e { return [(if x == e { b } else { a }, 1.0), (a, 0.0), (a, 0.0)]; }
        let p = self.pos[u as usize] + x;
        let sides = ru.iter().filter(|&&c| self.wedge[c as usize] == a).chain(rv.iter().filter(|&&c| self.wedge[c as usize] == b));
        // a plane further off than the best so far needs no closer look (slack for rounding, as in Near::cell)
        let mut near: Option<(f32, usize, V3, [V3; 3])> = None;
        for &c in sides {
            let t = c as usize / 3;
            let k = self.tri[t].map(|v| self.pos[v as usize]);
            if let Some((best, ..)) = near {
                let n = (k[1] - k[0]).cross(k[2] - k[0]);
                let h = (p - k[0]).dot(n);
                if h * h > best * n.len2() * 1.001 { continue; }
            }
            let q = closest(p, k);
            let d = (q - p).len2();
            if near.is_none_or(|b| d.total_cmp(&b.0).is_lt()) { near = Some((d, t, q, k)); }
        }
        near.map_or([(a, 1.0), (a, 0.0), (a, 0.0)], |(_, t, q, k)| { let f = barycentric(q, k); [0, 1, 2].map(|i| (self.wedge[t * 3 + i], f[i])) })
    }
    /// When uv runs along a rod, from one closed section of 3 or 4 corners to the next, one of the two sections goes as a whole: corner by
    /// corner a bend is left half done, with a plate across it. Says whether that is allowed and sets `band` and `price`; None: no rod.
    fn rod(&mut self, u: u32, v: u32) -> Option<bool> {
        let at = |w: u32| self.pos[w as usize];
        let ends = |c: u32| [self.v(nx(c as usize)), self.v(pv(c as usize))];
        // around the rod from triangle to triangle, one corner in each section
        let (mut us, mut vs, mut pairs) = (vec![u], vec![v], vec![(u, v)]);
        let (mut a, mut b, mut last) = (u, v, NONE);
        loop {
            let third = self.look(a).flat_map(|c| { let [x, y] = ends(c); [(x, y), (y, x)] }).find(|&(x, y)| x == b && y != last)?.1;
            let e = at(b) - at(a);
            let along = third == v || third != u && (at(third) - at(a)).dot(e) > 0.5 * e.len2();
            if along { last = b; b = third; } else { last = a; a = third; }
            if (a, b) == (u, v) { break; }
            if third != u && third != v {
                if us.contains(&third) || vs.contains(&third) { return None; }
                let side = if along { &mut vs } else { &mut us };
                side.push(third);
                if side.len() > 4 { return None; }
            } else if pairs.len() > 8 { return None; }
            pairs.push((a, b));
        }
        if us.len() != vs.len() || us.len() < 3 { return None; }
        let (mut rod, mut best) = (false, (f32::INFINITY, vec![]));
        for (gone, stay) in [(&us, &vs), (&vs, &us)] {
            // a section that ends the rod has nothing behind it, or a lid
            let behind = || gone.iter().flat_map(|&w| self.look(w)).map(|c| self.tri[c as usize / 3]).filter(|t| !t.iter().any(|x| stay.contains(x)));
            if behind().next().is_none() || behind().any(|t| t.iter().all(|x| gone.contains(x))) { continue; }
            rod = true;
            // corner to corner, by the turn that keeps every side of the rod a side: nearest would fold a slanted section flat
            let n = gone.len();
            let sides: Vec<[u32; 3]> = gone.iter().flat_map(|&w| self.look(w)).map(|c| self.tri[c as usize / 3]).filter(|t| t.iter().any(|x| stay.contains(x))).collect();
            let far = |k: usize| (0..n).map(|i| (at(gone[i]) - at(stay[(i + k) % n])).len2()).sum::<f32>();
            let Some(k) = (0..n).filter(|&k| sides.iter().all(|t| (0..n).any(|i| t.contains(&gone[i]) && t.contains(&stay[(i + k) % n])))).min_by(|&a, &b| far(a).total_cmp(&far(b))) else { continue };
            let to: Vec<(u32, u32)> = (0..n).map(|i| (stay[(i + k) % n], gone[i])).collect();
            let new = |x: u32| to.iter().find(|p| p.1 == x).map_or(x, |p| p.0);
            let turn = |t: [u32; 3]| (at(t[1]) - at(t[0])).cross(at(t[2]) - at(t[0]));
            // what lies behind must not touch the section that stays, or the rod is pressed flat
            if stay.iter().flat_map(|&w| self.look(w)).flat_map(ends).any(|x| !gone.contains(&x) && behind().any(|t| t.contains(&x))) { continue; }
            let (mut less, mut long) = (0.0, 0f32);
            let cut = !self.wedge.is_empty() && gone.iter().all(|&w| {
                let (dies, stays): (Vec<u32>, Vec<u32>) = self.look(w).partition(|&c| self.tri[c as usize / 3].iter().any(|x| stay.contains(x)));
                dies.iter().all(|&a| stays.iter().all(|&b| self.wedge[a as usize] != self.wedge[b as usize]))
            });
            let fits = gone.iter().flat_map(|&w| self.look(w)).map(|c| self.tri[c as usize / 3]).all(|t| {
                if t.iter().any(|x| stay.contains(x)) { less += turn(t).len() * 0.5 / t.iter().filter(|x| gone.contains(x)).count() as f32; return t.iter().all(|x| stay.contains(x) || gone.contains(x)); }
                let k = t.map(new);
                let (old, new) = (turn(t), turn(k));
                let n = t.iter().filter(|x| gone.contains(x)).count() as f32;
                // where another chart begins, what is behind can stretch over the gap but not bring back the picture that was there
                if !cut { less += (old.len() - new.len()) * 0.5 / n; }
                long = long.max(side_max(&t.map(at)));
                k[0] == k[1] || k[1] == k[2] || k[2] == k[0] || new.len() > 0.0 && old.dot(new) > 0.3 * old.len() * new.len()
            });
            if !fits { continue; }
            let cost = to.iter().map(|&(s, w)| self.kept(s, w).unwrap_or(f32::INFINITY)).sum::<f32>() / to.len() as f32 + THIN * (less / to.len() as f32).powi(2) / long * self.p.per_area.sqrt();
            if cost < best.0 { best = (cost, to); }
        }
        (self.price, self.band) = best;
        rod.then_some(self.price.is_finite())
    }
    /// what it costs that w goes to where s is, if it may
    fn kept(&self, s: u32, w: u32) -> Option<f32> {
        let (ks, kw) = (self.kind[s as usize], self.kind[w as usize]);
        if ks == FROZEN || kw > LINE || kw > ks || kw == LINE && !self.pairs(s, w, &self.look(s).collect::<Vec<_>>()).2 { return None; }
        let (e, q) = (self.pos[w as usize] - self.pos[s as usize], &self.q[w as usize]);
        Some((q.moved(-e).c + self.q[s as usize].c).max(0.0) + LENGTH * q.w * e.len2())
    }
    /// live corners of v, as `ring` without the tidying
    fn look(&self, v: u32) -> impl Iterator<Item = u32> + '_ {
        let h = self.head[v as usize];
        let mut c = h;
        std::iter::from_fn(move || { if c == NONE { return None; } let was = c; c = self.next[c as usize]; if c == h { c = NONE; } Some(was) }).filter(|&c| self.tri[c as usize / 3][0] != NONE)
    }
    /// takes the section away that the last `valid` found
    fn collapse_band(&mut self) {
        for (s, w) in std::mem::take(&mut self.band) {
            let (mut ru, mut rv) = (std::mem::take(&mut self.ru), std::mem::take(&mut self.rv));
            self.ring(s, &mut ru);
            self.ring(w, &mut rv);
            (self.ru, self.rv) = (ru, rv);
            let mut g = self.q[w as usize].moved(self.pos[s as usize] - self.pos[w as usize]);
            g.add(&self.q[s as usize]);
            (self.seen, self.shut) = (false, NONE);
            self.stamp += 4;
            self.collapse(s, w, V3::default(), &g);
        }
    }
    /// the other end of the border that reaches the middle of the ring from `from`; NONE when `from` is not on one or it branches
    fn rim(&self, ring: &[u32], from: u32) -> u32 {
        let ends = || ring.iter().flat_map(|&c| [self.v(nx(c as usize)), self.v(pv(c as usize))]);
        let mut rims = ends().filter(|&w| ends().filter(|&x| x == w).count() == 1);
        match (rims.next(), rims.next(), rims.next()) { (Some(a), Some(b), None) if a == from => b, (Some(a), Some(b), None) if b == from => a, _ => NONE }
    }
    /// takes a closed hole's last edge off the lines, unless attributes are cut there
    fn unline(&mut self, u: u32, w: u32) {
        for (v, o) in [(u, w), (w, u)] {
            let mut r = vec![];
            self.ring(v, &mut r);
            if self.wedge.is_empty() || r.iter().all(|&c| self.wedge[c as usize] == self.wedge[r[0] as usize]) {
                self.kind[v as usize] = FREE;
                for &c in &r { for (d, e) in [(nx(c as usize), c as usize), (pv(c as usize), pv(c as usize))] { if self.v(d) == o { self.line[e / 3] &= !(1 << (e % 3)); } } }
            }
        }
    }
    /// does the ring (0: ru, 1: rv) end at a border?
    fn open(&mut self, which: usize) -> bool {
        self.stamp += 1;
        let s = self.stamp;
        self.stamp += 3;
        let r = if which == 0 { &self.ru } else { &self.rv };
        let mut odd = 0i32;
        for &c in r { for d in [nx(c as usize), pv(c as usize)] {
            let w = self.tri[d / 3][d % 3] as usize;
            if self.mark[w] == s { self.mark[w] = s + 1; odd -= 1; } else { self.mark[w] = s; odd += 1; }
        } }
        odd != 0
    }

    /// puts v into the queue with its cheapest edge; `strict` tests each edge and keeps the cheapest that is allowed
    fn choose(&mut self, v: u32, strict: bool) {
        let mut r = std::mem::take(&mut self.ru);
        self.ring(v, &mut r);
        let mut list: Vec<(f32, u32, V3, Quad)> = vec![];
        let mut best = (f32::INFINITY, NONE);
        let both = self.relaxed || self.kind[v as usize] >= LINE;
        // at a hub (grass from one root) looking through the whole ring for each neighbour would be quadratic: sort it by neighbour
        if r.len() > HUB {
            let mut to: Vec<(u32, u32)> = r.iter().flat_map(|&c| [nx(c as usize), pv(c as usize)].map(|d| (self.v(d), c))).filter(|t| t.0 > v).collect();
            to.sort_by_key(|t| t.0);
            let mut some = vec![];
            for g in to.chunk_by(|a, b| a.0 == b.0) {
                some.clear();
                some.extend(g.iter().map(|t| t.1));
                if let Some((k, x, q)) = self.edge(v, g[0].0, &some) { if strict { list.push((k, g[0].0, x, q)); } else if (k, g[0].0) < best { best = (k, g[0].0); } }
            }
        } else { for &c in &r {
            for d in [nx(c as usize), pv(c as usize)].into_iter().take(1 + both as usize) {
                let n = self.v(d);
                if n <= v { continue; }
                if let Some((k, x, g)) = self.edge(v, n, &r) {
                    if strict { list.push((k, n, x, g)); } else if (k, n) < best { best = (k, n); }
                }
            }
        } }
        self.ru = r;
        if strict {
            list.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
            for (k, n, x, g) in list {
                let mut r = std::mem::take(&mut self.rv);
                self.ring(n, &mut r);
                self.rv = r;
                if self.valid(v, n, x, &g) { best = (k, n); break; }
            }
        }
        self.set(v, best.0, best.1);
    }
    fn set(&mut self, v: u32, cost: f32, to: u32) {
        self.best[v as usize] = to;
        let i = self.slot[v as usize];
        if to == NONE || !cost.is_finite() {
            if i == NONE { return; }
            self.slot[v as usize] = NONE;
            let last = self.heap.pop().unwrap();
            if i as usize == self.heap.len() { return; }
            self.heap[i as usize] = last;
            self.slot[last.1 as usize] = i;
            self.sift(i as usize);
        } else if i == NONE {
            self.heap.push((cost, v));
            self.slot[v as usize] = self.heap.len() as u32 - 1;
            self.sift(self.heap.len() - 1);
        } else {
            self.heap[i as usize].0 = cost;
            self.sift(i as usize);
        }
    }
    /// restores order around entry i of the four-way heap
    fn sift(&mut self, mut i: usize) {
        let e = self.heap[i];
        while i > 0 && e < self.heap[(i - 1) / 4] {
            self.heap[i] = self.heap[(i - 1) / 4];
            self.slot[self.heap[i].1 as usize] = i as u32;
            i = (i - 1) / 4;
        }
        loop {
            let c = i * 4 + 1;
            if c >= self.heap.len() { break; }
            let m = (c + 1..self.heap.len().min(c + 4)).fold(c, |m, k| if self.heap[k] < self.heap[m] { k } else { m });
            if self.heap[m] >= e { break; }
            self.heap[i] = self.heap[m];
            self.slot[self.heap[i].1 as usize] = i as u32;
            i = m;
        }
        self.heap[i] = e;
        self.slot[e.1 as usize] = i as u32;
    }
    fn seed(&mut self) { for v in 0..self.pos.len() as u32 { if self.head[v as usize] != NONE && self.kind[v as usize] != FROZEN { self.choose(v, false); } } }

    /// collapses in order of cost up to `cost`, but not below `floor` triangles
    fn run(&mut self, cost: f32, floor: usize) {
        while self.live > floor && self.heap.first().is_some_and(|h| h.0 <= cost) {
            let (paid, u) = self.heap[0];
            let v = self.best[u as usize];
            let (mut ru, mut rv) = (std::mem::take(&mut self.ru), std::mem::take(&mut self.rv));
            self.ring(u, &mut ru);
            self.ring(v, &mut rv);
            let e = self.edge(u, v, &ru);
            (self.ru, self.rv) = (ru, rv);
            match e {
                Some((_, x, g)) if self.valid(u, v, x, &g) => if self.price > paid { self.set(u, self.price, v) } else if self.band.is_empty() { self.collapse(u, v, x, &g) } else { self.collapse_band() },
                _ => self.choose(u, true),
            }
        }
    }
    fn collapse(&mut self, u: u32, v: u32, x: V3, g: &Quad) {
        let (a, b) = (u as usize, v as usize);
        let e = self.pos[b] - self.pos[a];
        self.err = self.err.max((g.eval(x).max(0.0) / g.w.max(1e-30)).sqrt());
        let (ru, rv) = (std::mem::take(&mut self.ru), std::mem::take(&mut self.rv));
        if !self.wedge.is_empty() { self.collapse_attrs(u, v, x, e, &ru, &rv); }
        let (mut list, mut near) = (std::mem::take(&mut self.list), std::mem::take(&mut self.near));
        list.clear();
        near.clear();
        // past the two marks `valid` left
        self.stamp += 2;
        for &c in ru.iter().chain(&rv) {
            let f = c as usize / 3;
            let t = self.tri[f];
            if t[0] == NONE { continue; }
            for w in t { if w != u && w != v && self.mark[w as usize] != self.stamp { self.mark[w as usize] = self.stamp; near.push(w); } }
            if t.contains(&u) && t.contains(&v) { self.tri[f] = [NONE; 3]; self.live -= 1; } else { self.tri[f][c as usize % 3] = u; list.push(c); }
        }
        let twin = list.len() == 2 && { let s = |c: u32| { let mut t = self.tri[c as usize / 3]; t.sort_unstable(); t }; s(list[0]) == s(list[1]) };
        if twin {
            // what is left of a tetrahedron is one triangle twice
            for c in list.drain(..) { self.tri[c as usize / 3] = [NONE; 3]; self.live -= 1; }
        }
        self.lost |= list.is_empty();
        self.relink(u, &list);
        self.head[b] = NONE;
        self.set(v, f32::INFINITY, NONE);
        self.pos[a] = if x == e { self.pos[b] } else { self.pos[a] + x };
        self.q[a] = g.moved(x);
        self.kind[a] = self.kind[a].max(self.kind[b]);
        (self.ru, self.rv) = (ru, rv);
        let shut = std::mem::replace(&mut self.shut, NONE);
        if shut != NONE { self.unline(u, shut); }
        self.choose(u, false);
        for &w in &near {
            if self.kind[w as usize] == FROZEN { continue; }
            let to = self.best[w as usize];
            // a twin pair takes edges between neighbours with it, so their choices may be gone too
            if twin || w == shut || to == u || to == v { self.choose(w, false); continue; }
            if w > u { continue; }
            let mut r = std::mem::take(&mut self.ru);
            self.ring(w, &mut r);
            let k = if r.is_empty() { None } else { self.edge(w, u, &r) };
            self.ru = r;
            if let Some((k, ..)) = k { if self.slot[w as usize] == NONE || k < self.heap[self.slot[w as usize] as usize].0 { self.set(w, k, u); } }
        }
        (self.list, self.near) = (list, near);
    }
    fn collapse_attrs(&mut self, u: u32, v: u32, x: V3, e: V3, ru: &[u32], rv: &[u32]) {
        let (nk, st) = (self.p.keep.len(), self.p.stride);
        let mut rows = std::mem::take(&mut self.rows);
        rows.clear();
        let (pairs, n, _) = self.pairs(u, v, ru);
        let pairs = &pairs[..n];
        // wedges that do not meet their other half keep their values and only see their origin move
        if nk > 0 {
            for (r, by, at_u) in [(ru, x, true), (rv, x - e, false)] {
                let mut own: Vec<u32> = r.iter().map(|&c| self.wedge[c as usize]).collect();
                own.sort_unstable();
                own.dedup();
                for w in own {
                    if pairs.iter().any(|p| w == if at_u { p.0 } else { p.1 }) { continue; }
                    self.aq[w as usize] = self.aq[w as usize].moved(by);
                    for g in &mut self.ag[w as usize * nk..][..nk] { g[3] += g[0] * by.x + g[1] * by.y + g[2] * by.z; }
                }
            }
        }
        for (k, &(a, b)) in pairs.iter().enumerate() {
            let (i, j) = (a as usize, b as usize);
            let from = if self.seen { self.found[k] } else { self.source(u, (a, b), x, e, ru, rv) };
            let row = |w: u32| &self.row[w as usize * st..][..st];
            rows.extend_from_slice(row(from[0].0));
            let r = &mut rows[k * st..];
            if from[0].1 != 1.0 {
                let from = from.map(|(w, f)| (row(w), f));
                for (n, r) in r.iter_mut().enumerate() { *r = from.iter().map(|(x, f)| x[n] * f).sum(); }
                if let Some((js, ws)) = self.p.skin { blend_skin(r, &from, js, ws); }
            }
            for &(c, n) in &self.p.unit { let l = r[c..c + n].iter().map(|x| x * x).sum::<f32>().sqrt(); if l > 1e-12 { for x in &mut r[c..c + n] { *x /= l; } } }
            if nk > 0 {
                let mut q = self.merge_attr(i, j, -e).0.moved(x);
                for (k, &(col, s)) in self.p.keep.iter().enumerate() {
                    let g = &mut self.ga[k];
                    let d = (self.row[i * st + col] - r[col]) * s;
                    g[3] += g[0] * x.x + g[1] * x.y + g[2] * x.z;
                    q.c += d * (2.0 * g[3] + q.w * d);
                    q.b += V3::from([g[0], g[1], g[2]]) * d;
                    g[3] += q.w * d;
                    self.ag[i * nk + k] = *g;
                }
                self.aq[i] = q;
            }
        }
        // written last: both sides of a seam read the old values
        for (k, &(a, b)) in pairs.iter().enumerate() {
            self.row[a as usize * st..][..st].copy_from_slice(&rows[k * st..][..st]);
            for &c in rv { if self.wedge[c as usize] == b { self.wedge[c as usize] = a; } }
        }
        self.rows = rows;
    }
    /// the mesh, and which vertices must stay exactly where they are
    fn finish(self) -> (Mesh, Vec<bool>) {
        let p = self.p;
        let mut map = vec![NONE; self.pos.len()];
        let (mut verts, mut tri, mut faces, mut corner) = (vec![], vec![], vec![], vec![]);
        for f in (0..self.tri.len()).filter(|&f| self.tri[f][0] != NONE) {
            for c in f * 3..f * 3 + 3 {
                let v = self.v(c) as usize;
                if map[v] == NONE { map[v] = verts.len() as u32; verts.push((v, c)); }
                corner.push(c);
            }
            tri.push(self.tri[f].map(|v| map[v as usize]));
            faces.push(self.face[f]);
        }
        let mut o = Mesh::new(verts.iter().map(|&(v, _)| self.pos[v]).collect(), tri);
        let mut col = 0;
        for a in p.m.attrs.iter().filter(|a| a.name != POLY) {
            let mut d = vec![];
            if a.dom == Dom::Face { for &f in &faces { d.extend_from_slice(at(a, f as usize)); } } else {
                let mut put = |c: usize| { let i = self.wedge[c] as usize * p.stride + col; d.extend_from_slice(&self.row[i..i + a.n]); };
                if a.dom == Dom::Vert { for &(_, c) in &verts { put(c); } } else { for &c in &corner { put(c); } }
                col += a.n;
            }
            o.set(&a.name, a.dom, a.n, d);
        }
        (o, verts.iter().map(|&(v, _)| self.kind[v] >= PINNED).collect())
    }
}

fn side_max(c: &[V3; 3]) -> f32 { (c[1] - c[0]).len2().max((c[2] - c[1]).len2()).max((c[0] - c[2]).len2()).sqrt() }

/// mixes sets of bone weights and keeps the strongest four
fn blend_skin(r: &mut [f32], from: &[(&[f32], f32)], js: usize, ws: usize) {
    let mut s: Vec<(f32, f32)> = vec![];
    for &(row, k) in from {
        for i in 0..4 {
            let (j, w) = (row[js + i], row[ws + i] * k);
            if w <= 0.0 { continue; }
            match s.iter_mut().find(|x| x.0 == j) { Some(x) => x.1 += w, None => s.push((j, w)) }
        }
    }
    s.sort_by(|x, y| y.1.total_cmp(&x.1).then(x.0.total_cmp(&y.0)));
    s.truncate(4);
    let sum: f32 = s.iter().map(|x| x.1).sum();
    for i in 0..4 { let (j, w) = s.get(i).copied().unwrap_or((0.0, 0.0)); r[js + i] = j; r[ws + i] = if sum > 0.0 { w / sum } else { 0.0 }; }
}

/// Reduces a mesh by collapsing edges in order of the error they add; returns it with the largest distance
/// (metres) of the old surface from the new one, measured at vertices and inside larger triangles, so it can drive LOD switches. Never flips or folds a triangle or makes a non-manifold edge.
/// Attributes of all kinds come along; uv seams, borders and Face-attribute borders keep their lines.
pub fn decimate(m: &Mesh, o: &Decimate) -> Res<(Mesh, f32)> {
    m.check()?;
    for (n, x) in [("max_err", o.max_err), ("planar_deg", o.planar_deg)] { if !(x >= 0.0 && x.is_finite()) { bail!("decimate: {n} is {x}; give a number of 0 or more (0 = no limit)"); } }
    if o.tris == 0 && o.max_err == 0.0 && o.planar_deg == 0.0 { bail!("decimate has no goal: give tris, max_err (metres) or planar_deg"); }
    if let Some(l) = &o.lock { if l.len() != m.pos.len() { bail!("decimate: lock has {} entries, the mesh has {} vertices", l.len(), m.pos.len()); } }
    // unused vertices have no say in the size, which weighs the attributes
    let (lo, hi) = m.tri.as_flattened().iter().map(|&v| m.pos[v as usize]).fold((V3::splat(f32::INFINITY), V3::splat(f32::NEG_INFINITY)), |(l, h), p| (l.min(p), h.max(p)));
    let size = if m.tri.is_empty() { 1.0 } else { (hi - lo).max_el().max(1e-30) };
    // cutting the corner off a flat sheet turns nothing, so the angle alone would let it go
    let flat = o.tris == 0 && o.max_err == 0.0;
    let o = &if flat { Decimate { max_err: size * 1e-4, ..o.clone() } } else { o.clone() };
    let cols: Vec<&Attr> = m.attrs.iter().filter(|a| a.dom != Dom::Face).collect();
    let start = |name: &str| { let mut s = 0; cols.iter().find_map(|a| { let at = s; s += a.n; (a.name == name).then_some((at, a.n)) }) };
    let mut keep = vec![];
    for (name, w) in &o.keep_attrs {
        let Some((c, n)) = start(name).filter(|_| name != "joints" && name != "weights") else {
            bail!("decimate: cannot keep attribute {name}; per-vertex and per-corner attributes here (skin weights always follow by themselves): {}", cols.iter().map(|a| a.name.as_str()).collect::<Vec<_>>().join(", "))
        };
        if !(*w >= 0.0 && w.is_finite()) { bail!("decimate: weight of {name} is {w}; give a number of 0 or more"); }
        if *w > 0.0 { keep.extend((c..c + n).map(|c| (c, w * size))); }
    }
    let p = Plan {
        m, o, stride: cols.iter().map(|a| a.n).sum(), keep,
        seams: cols.iter().filter(|a| a.dom == Dom::Corner && (a.name.starts_with("uv") || o.keep_attrs.iter().any(|k| k.0 == a.name))).filter_map(|a| start(&a.name)).collect(),
        uv: cols.iter().filter(|a| a.n == 2 && a.name.starts_with("uv")).filter_map(|a| start(&a.name)).map(|s| s.0).collect(),
        faces: m.attrs.iter().filter(|a| a.dom == Dom::Face && a.name != POLY).collect(),
        unit: ["normal", "tangent"].iter().filter_map(|n| start(n)).map(|(c, n)| (c, n.min(3))).collect(),
        skin: match (start("joints"), start("weights")) { (Some((j, 4)), Some((w, 4))) => Some((j, w)), _ => None },
        per_area: 1.0 / (size * size), cos: o.planar_deg.to_radians().cos(), cols,
    };
    if o.tris >= m.tri.len() { return Ok((m.clone(), 0.0)); }
    // a triangle that uses a vertex twice covers nothing and has no ring to walk
    let mut faces: Vec<u32> = (0..m.tri.len() as u32).filter(|&f| { let t = m.tri[f as usize]; t[0] != t[1] && t[1] != t[2] && t[2] != t[0] }).collect();
    let mut w = if m.tri.len() < PIECE * 2 { Work::new(&p, &faces, |_| false) } else {
        let cuts = split(m, &mut faces);
        // which piece owns a vertex; NONE - 1 = several
        let mut own = vec![NONE; m.pos.len()];
        for (i, c) in cuts.windows(2).enumerate() {
            for &f in &faces[c[0]..c[1]] { for v in m.tri[f as usize] { let s = &mut own[v as usize]; *s = if *s == NONE || *s == i as u32 { i as u32 } else { NONE - 1 }; } }
        }
        let frozen = |v: u32| own[v as usize] == NONE - 1;
        let mut parts: Vec<Work> = par::map(cuts.len() - 1, |i| { let mut w = Work::new(&p, &faces[cuts[i]..cuts[i + 1]], frozen); w.seed(); w });
        drop(faces);
        // raise the cost level step by step until about twice the goal is left besides the frozen seams between pieces;
        // no piece goes below its even share
        let band: usize = par::map(parts.len(), |i| { let w = &parts[i]; w.tri.iter().filter(|t| t.iter().any(|&v| w.kind[v as usize] == FROZEN)).count() }).iter().sum();
        let area: f32 = m.tri.iter().enumerate().map(|(f, _)| m.cross(f).len()).sum::<f32>() * 0.5 * p.per_area;
        let goal = o.tris + o.tris.min((m.tri.len() - o.tris) / 8) + band;
        let mut cost = area / m.tri.len() as f32 * size * size * 1e-9;
        while parts.iter().map(|w| w.live).sum::<usize>() > goal && cost.is_finite() && parts.iter().any(|w| !w.heap.is_empty()) {
            par::chunks(&mut parts, 1, |_, w| { let w = &mut w[0]; let share = w.tri.len() * o.tris * 5 / 4 / m.tri.len(); w.run(cost, share); });
            cost *= 1.7;
        }
        Work::join(&p, parts, frozen)
    };
    loop {
        let before = w.live;
        w.seed();
        w.run(f32::INFINITY, o.tris);
        if w.live <= o.tris { break; }
        if w.live == before {
            if w.relaxed || o.tris == 0 { break; }
            // only seams and borders are left: give those up too
            w.relaxed = true;
        }
    }
    // a script that built the same triangle twice made every edge there non-manifold, which freezes it
    if o.tris > 0 && w.live > o.tris {
        let mut seen = std::collections::HashSet::new();
        let once: Vec<u32> = (0..m.tri.len() as u32).filter(|&f| {
            let t = m.tri[f as usize];
            let k = (0..3).min_by_key(|&k| t[k]).unwrap();
            seen.insert([t[k], t[(k + 1) % 3], t[(k + 2) % 3]])
        }).collect();
        if once.len() < m.tri.len() {
            let all: Vec<u32> = (0..m.pos.len() as u32).collect();
            return decimate(&take(m, &all, once.iter().map(|&f| m.tri[f as usize]).collect(), &once), o);
        }
    }
    // a count that forced whole pieces out leaves samples that belong to nothing
    let slides = o.planar_deg == 0.0 && !w.relaxed && !w.lost && !o.even;
    let (mut low, pinned) = w.finish();
    if low.tri.is_empty() { return Ok((low, size)); }
    let err = fit(m, &mut low, &pinned, slides, o.keep_attrs.is_empty());
    Ok((low, err))
}

/// Sorts the triangles into spatial pieces of at most PIECE by halving the longest side; returns the pieces' bounds.
fn split(m: &Mesh, faces: &mut [u32]) -> Vec<usize> {
    let mid = par::fill(m.tri.len(), 4096, |f| { let [a, b, c] = m.corners(f); a + b + c });
    let mut parts = vec![faces];
    // every piece of one level at once
    while parts.iter().any(|p| p.len() > PIECE) {
        par::chunks(&mut parts, 1, |_, p| {
            let faces = &mut *p[0];
            if faces.len() <= PIECE { return; }
            let (lo, hi) = faces.iter().fold((V3::splat(f32::INFINITY), V3::splat(f32::NEG_INFINITY)), |(l, h), &f| (l.min(mid[f as usize]), h.max(mid[f as usize])));
            let d = hi - lo;
            let k = if d.x >= d.y && d.x >= d.z { 0 } else if d.y >= d.z { 1 } else { 2 };
            faces.select_nth_unstable_by(faces.len() / 2, |&a, &b| mid[a as usize][k].total_cmp(&mid[b as usize][k]).then(a.cmp(&b)));
        });
        parts = parts.into_iter().flat_map(|p| {
            let h = if p.len() > PIECE { p.len() / 2 } else { 0 };
            let (a, b) = p.split_at_mut(h);
            [a, b]
        }).filter(|p| !p.is_empty()).collect();
    }
    std::iter::once(0).chain(parts.iter().scan(0, |end, p| { *end += p.len(); Some(*end) })).collect()
}

#[cfg(test)]
mod tests;
