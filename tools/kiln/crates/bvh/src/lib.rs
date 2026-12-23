//! Eight-wide BVH: rays, nearest point, winding number; point k-d tree.
//!
//! Nodes are 80 bytes with boxes quantized to 8 bits; leaves hold up to 8 triangles over at most 16 shared vertices, so a mesh costs
//! about 25 bytes a triangle and the caller's arrays can be freed. Results never depend on thread count, and the single and the
//! bulk ray calls agree bit for bit.
//!
//! ```
//! use base::v3;
//! let b = bvh::Bvh::new(&[v3(0., 0., 0.), v3(1., 0., 0.), v3(0., 1., 0.)], &[[0, 1, 2]]);
//! let h = b.hit(v3(0.2, 0.2, 1.0), v3(0., 0., -1.), 0.0, f32::INFINITY).unwrap();
//! assert_eq!((h.tri, h.t), (0, 1.0));
//! ```
mod build;
mod near;
mod points;
mod trace;
mod winding;
use base::{simd::F8, V3};
use core::arch::x86_64::*;
pub use points::Points;
use std::{mem::MaybeUninit, sync::OnceLock};

/// A ray hit. The point is `a(1-u-v) + b u + c v` on triangle `tri`; `t` is in units of the direction's length.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Hit { pub t: f32, pub tri: u32, pub u: f32, pub v: f32 }

/// The closest surface point `p = a(1-u-v) + b u + c v` on triangle `tri`, at distance `d`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Near { pub d: f32, pub tri: u32, pub p: V3, pub u: f32, pub v: f32 }

/// One ray of a bulk call. `d` need not be unit; hits count when `tmin <= t <= tmax`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Ray { pub o: V3, pub d: V3, pub tmin: f32, pub tmax: f32 }

/// Where ray `ray` of a bundle passes through a triangle; `front` = against its normal, from the side it counts counter-clockwise.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Crossing { pub ray: u32, pub front: bool, pub hit: Hit }

/// Triangles prepared for ray, distance and inside queries. Keeps its own copy; triangle numbers are those of the input.
pub struct Bvh {
    nodes: Vec<Node>,
    /// leaf blocks in 16-byte units, see `build::leaf`; ends with LEAF_PAD spare units because the kernels read past the last block
    leaves: Vec<Unit>,
    lo: V3,
    hi: V3,
    skipped: usize,
    /// a power of two that brings the largest extent to 1..2, for formulas of high degree
    unit: f32,
    /// built by the first `winding` call: most users never need it
    dipoles: OnceLock<Vec<winding::Dipoles>>,
}

type Unit = [u32; 4];
const LEAF_PAD: usize = 4;
/// a child reference with this bit is a leaf (offset in units), without it a node index
const LEAF: u32 = 1 << 31;
/// enough for the deepest tree `build` makes, which checks it
const STACK: usize = 384;

/// Children are packed: the `inner` first ones are nodes `kid..`, the others are leaves at `leaf + off[i]`.
#[derive(Clone, Copy, Default)]
#[cfg_attr(test, derive(PartialEq))]
#[repr(C, align(16))]
struct Node {
    p: [f32; 3],
    /// box grid step per axis is 2^e
    e: [i8; 3],
    /// inner count | child count << 4
    n: u8,
    kid: u32,
    leaf: u32,
    off: [u8; 8],
    /// lo x, hi x, lo y, hi y, lo z, hi z
    q: [[u8; 8]; 6],
}
impl Node {
    #[inline(always)] fn inner(&self) -> u32 { (self.n & 15) as u32 }
    #[inline(always)] fn count(&self) -> u32 { (self.n >> 4) as u32 }
    #[inline(always)] fn step(&self, a: usize) -> f32 { f32::from_bits(((self.e[a] as i32 + 127) as u32) << 23) }
    #[inline(always)] fn child(&self, i: u32) -> u32 {
        if i < self.inner() { self.kid + i } else { LEAF | (self.leaf + self.off[i as usize & 7] as u32) }
    }
}

/// A leaf block as the kernels read it: 2 count bytes, 3 x nt corner bytes, padding to 4, all x, all y, all z of the nv vertices,
/// then nt triangle numbers, ascending.
#[derive(Clone, Copy)]
struct Leaf { p: *const u8, nt: usize, nv: usize }
impl Leaf {
    #[inline(always)] fn xyz(self) -> *const f32 { unsafe { self.p.add((2 + 3 * self.nt + 3) & !3) as *const f32 } }
    #[inline(always)] fn id(self, i: usize) -> u32 { debug_assert!(i < self.nt); unsafe { *(self.xyz().add(3 * self.nv + i) as *const u32) } }
}

impl Bvh {
    /// Builds in parallel. Triangles with a bad index, a non-finite vertex or a coordinate beyond 1e12 are left out: see `skipped`.
    pub fn new(pos: &[V3], tri: &[[u32; 3]]) -> Bvh { build::build(pos, tri) }
    /// Triangles `new` left out because an index or a coordinate was unusable; 0 for a mesh that passes `Mesh::check`.
    pub fn skipped(&self) -> usize { self.skipped }
    /// Heap bytes held now (the winding table is added by the first `winding` call).
    pub fn bytes(&self) -> usize {
        self.nodes.capacity() * size_of::<Node>() + self.leaves.capacity() * size_of::<Unit>() + self.dipoles.get().map_or(0, |d| d.capacity() * size_of::<winding::Dipoles>())
    }
    /// The box around all triangles (lo, hi); infinite and inverted when there are none.
    pub fn bounds(&self) -> (V3, V3) { (self.lo, self.hi) }
    #[inline(always)]
    fn leaf(&self, r: u32) -> Leaf {
        let u = (r & !LEAF) as usize;
        debug_assert!(u + LEAF_PAD < self.leaves.len());
        // SAFETY: `build` is the only writer of references, and every block it wrote is inside `leaves`
        unsafe { let p = self.leaves.as_ptr().add(u) as *const u8; Leaf { p, nt: *p as usize, nv: *p.add(1) as usize } }
    }
    #[inline(always)]
    fn node(&self, r: u32) -> &Node {
        debug_assert!((r as usize) < self.nodes.len());
        // SAFETY: as in `leaf`
        unsafe { self.nodes.get_unchecked(r as usize) }
    }
    /// how far rounding can move a coordinate relative to p, anywhere in the mesh, with room to spare
    #[inline(always)]
    fn slack(&self, p: V3) -> f32 { (self.lo - p).abs().max((self.hi - p).abs()).max_el() * 1e-6 }
}

/// Traversal stack of (distance bits << 32 | reference), nearest on top.
struct Stack { v: [MaybeUninit<u64>; STACK], n: usize }
/// PACK[mask]: the lanes whose bit is set, moved together, one byte each
static PACK: [u64; 256] = {
    let mut t = [0u64; 256];
    let mut m = 0;
    while m < 256 {
        let (mut i, mut n) = (0, 0);
        while i < 8 { if m >> i & 1 != 0 { t[m] |= i << (8 * n); n += 1; } i += 1; }
        m += 1;
    }
    t
};
impl Stack {
    // uninitialised because clearing 3 KB a ray costs more than a node
    #[inline(always)] fn new() -> Stack { Stack { v: [MaybeUninit::uninit(); STACK], n: 0 } }
    /// adds the children in `mask`, so that the nearest is popped first; equal distances pop in reference order
    #[inline(always)]
    fn push(&mut self, node: &Node, mut mask: u32, dist: F8) {
        let (base, dist) = (self.n, dist.arr());
        assert!(base + 8 <= STACK);
        while mask != 0 {
            let i = mask.trailing_zeros();
            mask &= mask - 1;
            let key = (dist[i as usize & 7].to_bits() as u64) << 32 | node.child(i) as u64;
            let mut j = self.n;
            // SAFETY: base <= j <= n < STACK, and everything below n was written
            unsafe {
                while j > base && self.v.get_unchecked(j - 1).assume_init() < key { *self.v.get_unchecked_mut(j) = *self.v.get_unchecked(j - 1); j -= 1; }
                self.v.get_unchecked_mut(j).write(key);
            }
            self.n += 1;
        }
    }
    /// Adds the children in `mask` as they come, leaves on top, without a branch to mispredict. For stacks that hold only references, which
    /// take half the room: never mix with `push` and `pop`.
    #[inline(always)]
    fn push_any(&mut self, node: &Node, mask: u32) {
        assert!(self.n + 8 <= STACK);
        // SAFETY: eight entries from n fit as asserted
        unsafe {
            let pack = _mm256_cvtepu8_epi32(_mm_cvtsi64_si128(PACK[mask as usize & 255] as i64));
            let lane = _mm256_setr_epi32(0, 1, 2, 3, 4, 5, 6, 7);
            let inner = _mm256_add_epi32(lane, _mm256_set1_epi32(node.kid as i32));
            let leaf = _mm256_add_epi32(_mm256_cvtepu8_epi32(_mm_cvtsi64_si128(i64::from_ne_bytes(node.off))), _mm256_set1_epi32((node.leaf | LEAF) as i32));
            let refs = _mm256_blendv_epi8(leaf, inner, _mm256_cmpgt_epi32(_mm256_set1_epi32(node.inner() as i32), lane));
            _mm256_storeu_si256((self.v.as_mut_ptr() as *mut u32).add(self.n) as _, _mm256_permutevar8x32_epi32(refs, pack));
        }
        self.n += mask.count_ones() as usize;
    }
    #[inline(always)]
    fn pop_any(&mut self) -> Option<u32> {
        if self.n == 0 { return None; }
        self.n -= 1;
        // SAFETY: below the old n, so written
        Some(unsafe { *(self.v.as_ptr() as *const u32).add(self.n) })
    }
    /// next reference whose distance is not beyond `far`
    #[inline(always)]
    fn pop(&mut self, far: f32) -> Option<u32> {
        while self.n > 0 {
            self.n -= 1;
            // SAFETY: below the old n, so written
            let e = unsafe { self.v.get_unchecked(self.n).assume_init() };
            if f32::from_bits((e >> 32) as u32) <= far { return Some(e as u32); }
        }
        None
    }
}

#[cfg(test)]
mod tests;
