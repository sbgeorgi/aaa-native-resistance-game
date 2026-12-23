//! Top-down binned SAH straight into eight-wide nodes. One 32-byte record per triangle is partitioned in place; big ranges are binned
//! and partitioned in parallel, small ones become independent tasks whose arrays are joined in task order.
use crate::{Bvh, Node, Unit, LEAF_PAD};
use base::{par, v3, V3};
use core::arch::x86_64::*;
use std::sync::OnceLock;

const LEAF_TRIS: usize = 8;
const LEAF_VERTS: usize = 16;
const BINS: usize = 16;
/// below this many triangles a subtree is one task
const TASK: usize = 4096;
/// above the tasks, ranges this small are not opened further
const SMALL: usize = 64;
/// records per parallel piece when one range is worth splitting over threads
const PIECE: usize = 16384;
/// Deeper than this, splits are balanced, which bounds the traversal stack: 7 wide levels take 2^32 triangles down to tasks, 10 binary ones a
/// task to leaves. A level leaves up to 7 entries behind; a binary level too, when the other half got all other slots of the node.
const TOP_DEPTH: u32 = 12;
const TASK_DEPTH: u32 = 24;
const _: () = assert!((TOP_DEPTH + 7 + TASK_DEPTH + 10) as usize * 7 + 8 <= crate::STACK && TASK == 4096);
/// f32 products of three lengths must not overflow
const LIMIT: f32 = 1e12;

/// box; lane 3 is junk
#[derive(Clone, Copy)]
struct Bx { lo: __m128, hi: __m128 }
// SAFETY of the intrinsics here and below: the workspace is built for x86-64-v3
impl Bx {
    #[inline(always)] fn empty() -> Bx { unsafe { Bx { lo: _mm_set1_ps(f32::INFINITY), hi: _mm_set1_ps(f32::NEG_INFINITY) } } }
    #[inline(always)] fn add(&mut self, o: Bx) { unsafe { self.lo = _mm_min_ps(self.lo, o.lo); self.hi = _mm_max_ps(self.hi, o.hi); } }
    #[inline(always)] fn point(&mut self, p: __m128) { self.add(Bx { lo: p, hi: p }) }
    /// half the surface area
    #[inline(always)] fn area(&self) -> f32 {
        unsafe {
            let d = _mm_sub_ps(self.hi, self.lo);
            let m = _mm_mul_ps(d, _mm_shuffle_ps::<0b11_00_10_01>(d, d));
            _mm_cvtss_f32(_mm_add_ss(_mm_add_ss(m, _mm_shuffle_ps::<1>(m, m)), _mm_movehl_ps(m, m)))
        }
    }
    #[inline(always)] fn arr(&self) -> ([f32; 4], [f32; 4]) { unsafe { (std::mem::transmute(self.lo), std::mem::transmute(self.hi)) } }
}
#[derive(Clone, Copy)]
#[repr(C, align(16))]
struct Ref { lo: [f32; 3], id: u32, hi: [f32; 3], _pad: u32 }
impl Ref {
    #[inline(always)] fn bx(&self) -> Bx { unsafe { Bx { lo: _mm_load_ps(self.lo.as_ptr()), hi: _mm_load_ps(self.hi.as_ptr()) } } }
    /// twice the centroid
    #[inline(always)] fn mid(&self) -> __m128 { let b = self.bx(); unsafe { _mm_add_ps(b.lo, b.hi) } }
}
/// records a..a+n with their box and the box of their centroids
#[derive(Clone, Copy)]
struct Range { a: usize, n: usize, bx: Bx, mid: Bx }

struct Ptr<T>(*mut T);
impl<T> Clone for Ptr<T> { fn clone(&self) -> Self { *self } }
impl<T> Copy for Ptr<T> {}
// SAFETY: every use hands disjoint index ranges to the tasks
unsafe impl<T: Send> Sync for Ptr<T> {}
unsafe impl<T: Send> Send for Ptr<T> {}
impl<T> Ptr<T> {
    /// SAFETY: a..a+n must be inside the allocation and used by nobody else meanwhile
    #[allow(clippy::mut_from_ref)]
    unsafe fn slice(&self, a: usize, n: usize) -> &mut [T] { std::slice::from_raw_parts_mut(self.0.add(a), n) }
    /// for memory that is not initialised yet; SAFETY: i must be inside the allocation
    unsafe fn at(&self, i: usize) -> *mut T { self.0.add(i) }
}

struct Bins { bx: [[Bx; BINS]; 3], n: [[u32; BINS]; 3] }
struct Binner { lo: __m128, scale: __m128, bins: usize }
impl Binner {
    fn new(r: &Range) -> Binner {
        let bins = if r.n < 64 { 8 } else { BINS };
        let (lo, hi) = r.mid.arr();
        let s = std::array::from_fn::<f32, 4, _>(|a| if a < 3 && hi[a] > lo[a] { bins as f32 / (hi[a] - lo[a]) } else { 0.0 });
        // a denormal extent would overflow the scale: treat it as flat
        let s = s.map(|s| if s.is_finite() { s } else { 0.0 });
        unsafe { Binner { lo: r.mid.lo, scale: _mm_loadu_ps(s.as_ptr()), bins } }
    }
    #[inline(always)]
    fn at(&self, r: &Ref) -> [i32; 4] {
        unsafe { std::mem::transmute(_mm_min_epi32(_mm_cvttps_epi32(_mm_mul_ps(_mm_sub_ps(r.mid(), self.lo), self.scale)), _mm_set1_epi32(self.bins as i32 - 1))) }
    }
    fn fill(&self, refs: &[Ref]) -> Bins {
        let mut b = Bins { bx: [[Bx::empty(); BINS]; 3], n: [[0; BINS]; 3] };
        for r in refs {
            let (k, x) = (self.at(r), r.bx());
            for a in 0..3 {
                let i = k[a] as usize & (BINS - 1);
                b.bx[a][i].add(x);
                b.n[a][i] += 1;
            }
        }
        b
    }
    /// moves records of bins below k to the front; returns how many, and both centroid boxes
    fn part(&self, refs: &mut [Ref], axis: usize, k: i32) -> (usize, Bx, Bx) {
        let (mut l, mut r) = (Bx::empty(), Bx::empty());
        let (mut i, mut j) = (0, refs.len());
        while i < j {
            let e = refs[i];
            if self.at(&e)[axis] < k { l.point(e.mid()); i += 1; } else { r.point(e.mid()); j -= 1; refs.swap(i, j); }
        }
        (i, l, r)
    }
}

/// splits a range of two or more in two non-empty ones
fn split(refs: Ptr<Ref>, r: &Range, balanced: bool) -> [Range; 2] {
    // SAFETY: the caller owns the records of r
    let s = unsafe { refs.slice(r.a, r.n) };
    let b = Binner::new(r);
    let big = r.n >= 4 * PIECE;
    let pieces = r.n.div_ceil(PIECE);
    if !balanced {
        let bins = if big {
            let v = &*s;
            par::map(pieces, |i| b.fill(&v[i * PIECE..r.n.min((i + 1) * PIECE)])).into_iter().reduce(|mut x, y| {
                for a in 0..3 { for i in 0..BINS { x.bx[a][i].add(y.bx[a][i]); x.n[a][i] += y.n[a][i]; } }
                x
            }).unwrap()
        } else { b.fill(s) };
        // a leaf costs the same whether it holds 1 or 8 triangles, so count blocks, which also fills the leaves
        let blocks = |n: u32| n.div_ceil(LEAF_TRIS as u32) as f32;
        let mut best = (f32::INFINITY, 0, 0);
        for a in 0..3 {
            let (mut acc, mut n, mut right) = (Bx::empty(), 0, [f32::INFINITY; BINS]);
            for k in (1..b.bins).rev() {
                n += bins.n[a][k];
                acc.add(bins.bx[a][k]);
                if n > 0 { right[k] = acc.area() * blocks(n); }
            }
            (acc, n) = (Bx::empty(), 0);
            for k in 1..b.bins {
                n += bins.n[a][k - 1];
                acc.add(bins.bx[a][k - 1]);
                if n == 0 || right[k] == f32::INFINITY { continue; }
                let c = acc.area() * blocks(n) + right[k];
                if c < best.0 { best = (c, a, k); }
            }
        }
        let (cost, a, k) = best;
        if cost < f32::INFINITY {
            let bx = |ks: std::ops::Range<usize>| bins.bx[a][ks].iter().fold(Bx::empty(), |mut x, &y| { x.add(y); x });
            let (n, l, h) = if big { part_big(refs, r, pieces, &b, a, k as i32) } else { b.part(s, a, k as i32) };
            return [Range { a: r.a, n, bx: bx(0..k), mid: l }, Range { a: r.a + n, n: r.n - n, bx: bx(k..b.bins), mid: h }];
        }
    }
    // all centroids in one place, or the tree got too deep: halves by count
    let (lo, hi) = r.mid.arr();
    let a = (0..3).max_by(|&a, &b| (hi[a] - lo[a]).total_cmp(&(hi[b] - lo[b]))).unwrap();
    let n = r.n / 2;
    s.select_nth_unstable_by(n, |x, y| (x.lo[a] + x.hi[a]).total_cmp(&(y.lo[a] + y.hi[a])).then(x.id.cmp(&y.id)));
    let (l, h) = s.split_at(n);
    [measure(l, r.a), measure(h, r.a + n)]
}
fn measure(refs: &[Ref], a: usize) -> Range {
    let mut r = Range { a, n: refs.len(), bx: Bx::empty(), mid: Bx::empty() };
    for x in refs { r.bx.add(x.bx()); r.mid.point(x.mid()); }
    r
}
/// `Binner::part` over threads: every piece is partitioned alone, then what ended on the wrong side of the total is swapped
fn part_big(refs: Ptr<Ref>, r: &Range, pieces: usize, b: &Binner, axis: usize, k: i32) -> (usize, Bx, Bx) {
    let span = |i: usize| (i * PIECE, r.n.min((i + 1) * PIECE));
    let done = par::map(pieces, |i| { let (x, y) = span(i); b.part(unsafe { refs.slice(r.a + x, y - x) }, axis, k) });
    let n: usize = done.iter().map(|d| d.0).sum();
    let (mut l, mut h) = (Bx::empty(), Bx::empty());
    // rights sitting before n, lefts sitting from n on: equal totals
    let (mut rights, mut lefts) = (vec![], vec![]);
    for (i, d) in done.iter().enumerate() {
        l.add(d.1);
        h.add(d.2);
        let (x, y) = span(i);
        let m = x + d.0;
        if m < y.min(n) { rights.push((m, y.min(n))); }
        if x.max(n) < m { lefts.push((x.max(n), m)); }
    }
    let mut swaps = vec![];
    let (mut i, mut j) = (0, 0);
    while i < rights.len() && j < lefts.len() {
        let c = (rights[i].1 - rights[i].0).min(lefts[j].1 - lefts[j].0);
        swaps.push((rights[i].0, lefts[j].0, c));
        rights[i].0 += c;
        lefts[j].0 += c;
        if rights[i].0 == rights[i].1 { i += 1; }
        if lefts[j].0 == lefts[j].1 { j += 1; }
    }
    par::each(swaps.len(), |i| { let (x, y, c) = swaps[i]; unsafe { refs.slice(r.a + x, c).swap_with_slice(refs.slice(r.a + y, c)) } });
    (n, l, h)
}

/// the vertices of up to 8 triangles, each position once
struct Verts { v: [[f32; LEAF_VERTS]; 3], n: usize, corner: [[u8; LEAF_TRIS]; 3] }
struct Out { nodes: Vec<Node>, leaves: Vec<Unit> }
struct Ctx<'a> { pos: &'a [V3], tri: &'a [[u32; 3]], refs: Ptr<Ref> }
/// a child of a node to be: its records and, inside a task, its place in the binary tree
struct Kid { r: Range, leaf: bool, pair: usize }
/// inner ones first
type Kids = Vec<Kid>;

/// A node of a task's binary tree. cost[i] is the least summed area of eight-wide nodes when it may fill up to i+1 slots of its
/// parent, and take[i] how these divide over its halves; (0, 0) fills one slot with itself (Ylitalo, Karras, Aila 2017).
struct Pair { r: Range, half: Option<[usize; 2]>, cost: [f32; 8], take: [(u8, u8); 8], open: (u8, u8) }

impl Ctx<'_> {
    /// None when they have more than 16 vertices
    fn verts(&self, refs: &[Ref]) -> Option<Verts> {
        let mut o = Verts { v: [[0.0; LEAF_VERTS]; 3], n: 0, corner: [[0; LEAF_TRIS]; 3] };
        for (i, r) in refs.iter().enumerate() {
            for (c, &j) in self.tri[r.id as usize].iter().enumerate() {
                let p = self.pos[j as usize];
                let k = (0..o.n).find(|&k| o.v[0][k] == p.x && o.v[1][k] == p.y && o.v[2][k] == p.z).unwrap_or(o.n);
                if k == LEAF_VERTS { return None; }
                if k == o.n { for a in 0..3 { o.v[a][k] = p[a]; } o.n += 1; }
                o.corner[c][i] = k as u8;
            }
        }
        Some(o)
    }
    fn splits(&self, r: &Range) -> bool {
        // 5 triangles never have more than 16 vertices
        r.n > LEAF_TRIS || r.n * 3 > LEAF_VERTS && self.verts(unsafe { self.refs.slice(r.a, r.n) }).is_none()
    }
    /// Children for a node above the tasks: opens the range with the largest box, or once the tree is too deep the one with the most
    /// records, until there are 8. Going on below TASK keeps the upper nodes full.
    fn open(&self, r: &Range, depth: u32) -> Kids {
        let mut k = vec![*r];
        while k.len() < 8 {
            let deep = depth >= TOP_DEPTH;
            let size = |i: usize| if deep { k[i].n as f32 } else { k[i].bx.area() };
            let Some(i) = (0..k.len()).filter(|&i| k[i].n > SMALL).max_by(|&i, &j| size(i).total_cmp(&size(j))) else { break };
            let [l, h] = split(self.refs, &k[i], deep);
            k[i] = l;
            k.push(h);
        }
        let mut k: Vec<_> = k.into_iter().enumerate().map(|(i, r)| Kid { r, leaf: !self.splits(&r), pair: i }).collect();
        k.sort_by_key(|x| x.leaf);
        k
    }
    /// writes the leaves and quantizes the boxes; the inner children go to nodes kid.. later
    fn node(&self, k: &Kids, kid: usize, leaves: &mut Vec<Unit>) -> Node {
        let mut all = Bx::empty();
        for k in k { all.add(k.r.bx); }
        let inner = k.iter().filter(|k| !k.leaf).count();
        let (lo, hi) = all.arr();
        let mut o = Node { p: [lo[0], lo[1], lo[2]], n: (inner | k.len() << 4) as u8, kid: kid as u32, leaf: leaves.len() as u32, ..Default::default() };
        for a in 0..3 {
            let ext = hi[a] as f64 - lo[a] as f64;
            // smallest power of two with ext <= 255 steps
            let mut e = if ext > 0.0 { ((ext / 255.0).log2().ceil() as i32).max(-126) } else { -126 };
            if ext > 255.0 * 2f64.powi(e) { e += 1; }
            o.e[a] = e as i8;
            let inv = 2f64.powi(-e);
            for i in 0..8 {
                (o.q[a * 2][i], o.q[a * 2 + 1][i]) = if i < k.len() {
                    let (l, h) = k[i].r.bx.arr();
                    (((l[a] as f64 - lo[a] as f64) * inv).floor() as u8, ((h[a] as f64 - lo[a] as f64) * inv).ceil() as u8)
                } else { (255, 0) };
            }
        }
        for i in inner..k.len() {
            o.off[i] = (leaves.len() - o.leaf as usize) as u8;
            self.leaf(&k[i].r, leaves);
        }
        o
    }
    /// block layout: see `crate::Leaf`
    fn leaf(&self, r: &Range, out: &mut Vec<Unit>) {
        let refs = unsafe { self.refs.slice(r.a, r.n) };
        refs.sort_unstable_by_key(|r| r.id); // the lowest lane of a tie is the lowest triangle
        let v = self.verts(refs).expect("open() checked the vertex count");
        let mut b = [0u8; 256];
        (b[0], b[1]) = (r.n as u8, v.n as u8);
        let mut at = 2;
        for c in &v.corner { b[at..at + r.n].copy_from_slice(&c[..r.n]); at += r.n; }
        at = (at + 3) & !3;
        let mut word = |w: u32| { b[at..at + 4].copy_from_slice(&w.to_ne_bytes()); at += 4; };
        for x in &v.v { for f in &x[..v.n] { word(f.to_bits()); } }
        for r in refs.iter() { word(r.id); }
        out.extend(b[..at.next_multiple_of(16)].chunks_exact(16).map(|u| std::array::from_fn(|i| u32::from_ne_bytes([u[i * 4], u[i * 4 + 1], u[i * 4 + 2], u[i * 4 + 3]]))));
    }
    /// binary SAH tree of a range, in preorder
    fn pairs(&self, r: Range, depth: u32, out: &mut Vec<Pair>) -> usize {
        let at = out.len();
        out.push(Pair { r, half: None, cost: [0.0; 8], take: [(0, 0); 8], open: (0, 0) });
        if self.splits(&r) {
            let [l, h] = split(self.refs, &r, depth >= TASK_DEPTH);
            let l = self.pairs(l, depth + 1, out);
            out[at].half = Some([l, self.pairs(h, depth + 1, out)]);
        }
        at
    }
    /// a whole task: the best way to gather the binary tree in eight-wide nodes, then writes them
    fn task(&self, r: Range) -> (Node, Out) {
        let mut t = vec![];
        self.pairs(r, 0, &mut t);
        for i in (0..t.len()).rev() {
            let Some([l, h]) = t[i].half else { continue };
            // split[s]: cheapest way to fill at most s + 2 slots with both halves
            let split: [(f32, (u8, u8)); 7] = std::array::from_fn(|s| {
                (0..=s).map(|a| (t[l].cost[a] + t[h].cost[s - a], (a as u8 + 1, (s - a) as u8 + 1))).min_by(|x, y| x.0.total_cmp(&y.0)).unwrap()
            });
            let own = t[i].r.bx.area() + split[6].0;
            let p = &mut t[i];
            p.open = split[6].1;
            (p.cost[0], p.take[0]) = (own, (0, 0));
            for s in 0..7 { (p.cost[s + 1], p.take[s + 1]) = if split[s].0 < p.cost[s] { split[s] } else { (p.cost[s], p.take[s]) }; }
        }
        // close to what a connected mesh needs (9 vertices a leaf, 6 children a node), so that growing does not double the peak
        let leaves = t.len() / 2 + 1;
        let mut out = Out { nodes: Vec::with_capacity(leaves / 5), leaves: Vec::with_capacity(leaves * 11) };
        (self.wide(&t, 0, &mut out), out)
    }
    fn wide(&self, t: &[Pair], i: usize, out: &mut Out) -> Node {
        fn gather(t: &[Pair], i: usize, take: (u8, u8), kids: &mut Kids) {
            match t[i].half {
                Some(half) if take != (0, 0) => for (h, n) in half.into_iter().zip([take.0, take.1]) { gather(t, h, t[h].take[n as usize - 1], kids); },
                half => kids.push(Kid { r: t[i].r, leaf: half.is_none(), pair: i }),
            }
        }
        let mut k = Kids::with_capacity(8);
        gather(t, i, t[i].open, &mut k);
        k.sort_by_key(|x| x.leaf);
        let kid = out.nodes.len();
        let node = self.node(&k, kid, &mut out.leaves);
        let inner = node.inner() as usize;
        out.nodes.resize(kid + inner, Node::default());
        for c in 0..inner { out.nodes[kid + c] = self.wide(t, k[c].pair, out); }
        node
    }
}

pub(crate) fn build(pos: &[V3], tri: &[[u32; 3]]) -> Bvh {
    let mut bvh = Bvh { nodes: vec![], leaves: vec![], lo: V3::splat(f32::INFINITY), hi: V3::splat(f32::NEG_INFINITY), skipped: 0, unit: 1.0, dipoles: OnceLock::new() };
    assert!(tri.len() < u32::MAX as usize, "too many triangles for 32-bit numbers");
    const BAD: u32 = u32::MAX;
    let mut refs: Vec<Ref> = Vec::with_capacity(tri.len());
    let out = Ptr(refs.as_mut_ptr());
    let pieces = par::map(tri.len().div_ceil(PIECE), |c| {
        let (a, n) = (c * PIECE, PIECE.min(tri.len() - c * PIECE));
        let mut bad = 0;
        for i in a..a + n {
            let [x, y, z] = tri[i].map(|j| pos.get(j as usize).copied().unwrap_or(V3::splat(f32::NAN)));
            let ok = [x, y, z].iter().all(|p| p.x.abs() <= LIMIT && p.y.abs() <= LIMIT && p.z.abs() <= LIMIT);
            let (lo, hi) = if ok { (x.min(y).min(z), x.max(y).max(z)) } else { bad += 1; (V3::splat(0.0), V3::splat(0.0)) };
            // SAFETY: capacity is tri.len(), and each index is written by one task
            unsafe { out.at(i).write(Ref { lo: lo.into(), id: if ok { i as u32 } else { BAD }, hi: hi.into(), _pad: 0 }); }
        }
        (bad, measure(unsafe { out.slice(a, n) }, a))
    });
    // SAFETY: all of them were written above
    unsafe { refs.set_len(tri.len()); }
    bvh.skipped = pieces.iter().map(|p| p.0).sum();
    let mut root = Range { a: 0, n: refs.len(), bx: Bx::empty(), mid: Bx::empty() };
    if bvh.skipped > 0 {
        refs.retain(|r| r.id != BAD);
        root = measure(&refs, 0);
    } else { for p in &pieces { root.bx.add(p.1.bx); root.mid.add(p.1.mid); } }
    if refs.is_empty() { return bvh; }
    let (lo, hi) = root.bx.arr();
    (bvh.lo, bvh.hi) = (v3(lo[0], lo[1], lo[2]), v3(hi[0], hi[1], hi[2]));

    let size = (bvh.hi - bvh.lo).max_el();
    if size > 0.0 { bvh.unit = 2f32.powi(-(size.log2().floor() as i32).clamp(-126, 126)); }

    let cx = Ctx { pos, tri, refs: Ptr(refs.as_mut_ptr()) };
    let mut top = Out { nodes: vec![Node::default()], leaves: vec![] };
    let mut front = vec![(0, root)];
    let mut tasks = vec![];
    let mut depth = 0;
    while !front.is_empty() {
        let kids = par::map(front.len(), |i| cx.open(&front[i].1, depth));
        depth += 1;
        let mut next = vec![];
        for ((slot, _), k) in front.iter().zip(&kids) {
            let kid = top.nodes.len();
            top.nodes[*slot] = cx.node(k, kid, &mut top.leaves);
            let inner = top.nodes[*slot].inner() as usize;
            top.nodes.resize(kid + inner, Node::default());
            for (i, k) in k[..inner].iter().enumerate() { if k.r.n > TASK { next.push((kid + i, k.r)) } else { tasks.push((kid + i, k.r)) } }
        }
        front = next;
    }
    let mut subs = par::map(tasks.len(), |i| cx.task(tasks[i].1));
    drop(refs);
    // join: a subtree's references move by where its arrays land
    let (mut n, mut l) = (top.nodes.len(), top.leaves.len());
    let mut at = Vec::with_capacity(subs.len());
    for (_, o) in &subs { at.push((n, l)); n += o.nodes.len(); l += o.leaves.len(); }
    assert!(l < crate::LEAF as usize, "mesh too large for 31-bit leaf offsets");
    for ((t, s), &(n, l)) in tasks.iter().zip(&subs).zip(&at) { top.nodes[t.0] = Node { kid: s.0.kid + n as u32, leaf: s.0.leaf + l as u32, ..s.0 }; }
    bvh.nodes.reserve_exact(n);
    bvh.leaves.reserve_exact(l + LEAF_PAD);
    bvh.nodes.append(&mut top.nodes);
    bvh.leaves.append(&mut top.leaves);
    let (pn, pl, ps) = (Ptr(bvh.nodes.as_mut_ptr()), Ptr(bvh.leaves.as_mut_ptr()), Ptr(subs.as_mut_ptr()));
    par::each(at.len(), |i| {
        // SAFETY: destinations are disjoint and inside the reserved capacity; each task takes its own subtree
        unsafe {
            let o = std::mem::replace(&mut ps.slice(i, 1)[0].1, Out { nodes: vec![], leaves: vec![] });
            let (n, l) = at[i];
            for (k, x) in o.nodes.iter().enumerate() { pn.at(n + k).write(Node { kid: x.kid + n as u32, leaf: x.leaf + l as u32, ..*x }); }
            std::ptr::copy_nonoverlapping(o.leaves.as_ptr(), pl.at(l), o.leaves.len());
        }
    });
    // SAFETY: written above, in full
    unsafe { bvh.nodes.set_len(n); bvh.leaves.set_len(l); }
    bvh.leaves.resize(l + LEAF_PAD, [0; 4]);
    bvh
}
