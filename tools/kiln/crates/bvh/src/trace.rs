//! Rays. Triangles use the shear test of Woop, Benthin, Wald 2013: a vertex is transformed the same way for every triangle that has it,
//! and edge signs are exact, so no ray slips between neighbours. Eight lanes in f32 sort out most triangles, f64 decides the rest.
//! Boxes grow by the rounding error of the transform.
use crate::{Bvh, Crossing, Hit, Leaf, Node, Ray, Stack, LEAF};
use base::{par, simd::{each, F8, I8}, V3};
use core::arch::x86_64::*;

/// a ray with everything the kernels need
struct Pre {
    /// lane 3 of these is junk
    o: __m128,
    /// 1/d, finite; `err` is `Bvh::slack` in units of t
    inv: __m128,
    err: __m128,
    /// d's largest axis is k[2]; x' = x - s[0] z, y' = y - s[1] z, t = z / s[2]
    s: [f32; 3],
    k: [u8; 3],
    /// where in a node the entry planes of an axis start; the exit planes are at that ^ 8
    enter: [u8; 3],
    tmin: f32,
    tmax: f32,
}

const NONE: u32 = u32::MAX;
/// rays per task of the bulk calls
const BATCH: usize = 2048;
/// rays in flight per thread
const WAYS: usize = 16;
/// leaf units of a tree that no longer fits a core's 1 MB L2; below that, taking turns costs more than it hides
const BIG: usize = (1 << 20) / 16;

impl Bvh {
    /// Nearest hit with tmin <= t <= tmax; ties go to the lower triangle index. Both sides of a triangle count. d need not be unit, but a
    /// direction whose largest component is outside 1e-25..1e25 hits nothing.
    pub fn hit(&self, o: V3, d: V3, tmin: f32, tmax: f32) -> Option<Hit> { self.one::<false>(o, d, tmin, tmax, |_| true) }
    /// Like `hit`, but only triangles for which `ok(index)` is true exist.
    pub fn hit_if(&self, o: V3, d: V3, tmin: f32, tmax: f32, ok: &dyn Fn(u32) -> bool) -> Option<Hit> { self.one::<false>(o, d, tmin, tmax, ok) }
    /// Whether anything is hit with tmin <= t <= tmax. Faster than `hit`.
    pub fn blocked(&self, o: V3, d: V3, tmin: f32, tmax: f32) -> bool { self.one::<true>(o, d, tmin, tmax, |_| true).is_some() }
    /// `blocked` for many rays, on all threads, in any order; the same results as calling it for each. Hides memory latency on big meshes.
    pub fn blocked_n(&self, rays: &[Ray], out: &mut [bool]) {
        assert_eq!(rays.len(), out.len(), "blocked_n: one output per ray");
        par::chunks(out, BATCH, |c, out| self.batch::<true>(&rays[c * BATCH..][..out.len()], |i, h| out[i] = h.is_some()));
    }
    /// `hit` for many rays, on all threads; the same results as calling it for each.
    pub fn hit_n(&self, rays: &[Ray], out: &mut [Option<Hit>]) {
        assert_eq!(rays.len(), out.len(), "hit_n: one output per ray");
        par::chunks(out, BATCH, |c, out| self.batch::<false>(&rays[c * BATCH..][..out.len()], |i, h| out[i] = h));
    }

    /// Every triangle every ray passes with tmin <= t <= tmax, into `out` (cleared first), by ray, then t, then triangle. For bundles of rays that
    /// run close together, such as those of one texel: the tree is walked once for eight of them, so rays that spread out are slow.
    pub fn crossings(&self, rays: &[Ray], out: &mut Vec<Crossing>) {
        out.clear();
        if self.nodes.is_empty() { return; }
        for (c, rays) in rays.chunks(8).enumerate() {
            let k = 1.0 / rays.len() as f32;
            let sum = rays.iter().fold(Ray { o: V3::default(), d: V3::default(), tmin: f32::INFINITY, tmax: f32::NEG_INFINITY }, |a, r| Ray { o: a.o + r.o * k, d: a.d + r.d * k, tmin: a.tmin.min(r.tmin), tmax: a.tmax.max(r.tmax) });
            // the middle ray meets every box one of them meets, once the boxes grow by how far they are apart at either end
            let apart = |t: f32| rays.iter().map(|r| ((r.o + r.d * t) - (sum.o + sum.d * t)).abs().max_el()).fold(0.0, f32::max);
            let grow = apart(sum.tmin).max(apart(sum.tmax)) * 1.001;
            // `max` drops NaN, so an end at infinity or a broken ray would leave `grow` too small and the others' boxes unseen
            let ends = rays.iter().all(|r| (r.o + r.d * sum.tmin).finite() && (r.o + r.d * sum.tmax).finite());
            if rays.len() > 1 && !(ends && grow <= (self.hi - self.lo).max_el() && sum.d.abs().max_el() > 1e-20) {
                for (i, r) in rays.iter().enumerate() { self.bundle(self.pre(r), std::slice::from_ref(r), (c * 8 + i) as u32, out); }
                continue;
            }
            let mut mid = self.pre(&sum);
            // SAFETY: baseline SSE
            unsafe { mid.err = _mm_mul_ps(_mm_andnot_ps(_mm_set1_ps(-0.0), mid.inv), _mm_set1_ps(self.slack(sum.o) + grow)); }
            self.bundle(mid, rays, c as u32 * 8, out);
        }
        out.sort_unstable_by(|a, b| a.ray.cmp(&b.ray).then(a.hit.t.total_cmp(&b.hit.t)).then(a.hit.tri.cmp(&b.hit.tri)));
    }
    /// crossings of up to 8 rays in the leaves that `mid` reaches
    fn bundle(&self, mid: Pre, rays: &[Ray], first: u32, out: &mut Vec<Crossing>) {
        let pre: [Pre; 8] = std::array::from_fn(|i| self.pre(&rays[i.min(rays.len() - 1)]));
        let (mut st, mut cur) = (Stack::new(), 0);
        loop {
            if cur & LEAF == 0 {
                let n = self.node(cur);
                st.push_any(n, boxes(n, &mid, mid.tmax).0);
            } else {
                let l = self.leaf(cur);
                for (k, r) in pre[..rays.len()].iter().enumerate() {
                    let mut m = candidates(l, r);
                    while m != 0 {
                        let i = m.trailing_zeros() as usize;
                        m &= m - 1;
                        let Some((t, u, v, front)) = solve(l, i, r) else { continue };
                        if t >= r.tmin && t <= r.tmax && t.abs() < f32::INFINITY { out.push(Crossing { ray: first + k as u32, front, hit: Hit { t, tri: l.id(i), u, v } }); }
                    }
                }
            }
            match st.pop_any() { Some(c) => cur = c, None => return }
        }
    }

    #[inline(always)]
    fn one<const ANY: bool>(&self, o: V3, d: V3, tmin: f32, tmax: f32, ok: impl Fn(u32) -> bool) -> Option<Hit> {
        if self.nodes.is_empty() { return None; }
        let r = self.pre(&Ray { o, d, tmin, tmax });
        let mut best = Hit { t: r.tmax, tri: NONE, u: 0.0, v: 0.0 };
        let (mut st, mut cur) = (Stack::new(), 0);
        while !self.step::<ANY>(cur & LEAF != 0, &r, &mut st, &mut cur, &mut best, &ok) {}
        (best.tri != NONE).then_some(best)
    }

    #[inline(always)]
    fn pre(&self, r: &Ray) -> Pre {
        let d: [f32; 3] = r.d.into();
        let a = d.map(f32::abs);
        // by table: the axis of a random ray is a branch nobody can predict
        let z = [2, 1, 0, 0][(a[1] >= a[2]) as usize | ((a[0] >= a[1]) & (a[0] >= a[2])) as usize * 2];
        let [x, y] = [[1, 2], [2, 0], [0, 1]][z];
        // a component this far below the largest moves the ray by less than the slack; raising it keeps 1/d finite
        let tiny = a[z] * 1e-8;
        // a NaN interval accepts nothing
        let usable = r.o.finite() && r.d.finite() && a[z] > 1e-25 && a[z] < 1e25;
        // SAFETY: baseline SSE
        unsafe {
            let sign = _mm_set1_ps(-0.0);
            let dv = _mm_setr_ps(d[0], d[1], d[2], 1.0);
            let inv = _mm_div_ps(_mm_set1_ps(1.0), _mm_or_ps(_mm_max_ps(_mm_andnot_ps(sign, dv), _mm_set1_ps(tiny)), _mm_and_ps(sign, dv)));
            let i: [f32; 4] = std::mem::transmute(inv);
            Pre {
                o: _mm_setr_ps(r.o.x, r.o.y, r.o.z, 0.0), inv, err: _mm_mul_ps(_mm_andnot_ps(sign, inv), _mm_set1_ps(self.slack(r.o))),
                s: [d[x] * i[z], d[y] * i[z], d[z]], k: [x as u8, y as u8, z as u8],
                enter: std::array::from_fn(|a| (std::mem::offset_of!(Node, q) + 16 * a) as u8 + 8 * d[a].is_sign_negative() as u8), tmin: r.tmin, tmax: if usable { r.tmax } else { f32::NAN },
            }
        }
    }

    /// tests one node or leaf and moves `cur` on; true when the ray is done
    #[inline(always)]
    fn step<const ANY: bool>(&self, leaf: bool, r: &Pre, st: &mut Stack, cur: &mut u32, best: &mut Hit, ok: &impl Fn(u32) -> bool) -> bool {
        if !leaf {
            let n = self.node(*cur);
            let (m, near) = boxes(n, r, best.t);
            if ANY { st.push_any(n, m); } else {
                if m != 0 && m & (m - 1) == 0 { *cur = n.child(m.trailing_zeros()); return false; }
                st.push(n, m, near);
            }
        } else if self.leaf_hit::<ANY>(*cur, r, best, ok) { return true; }
        match if ANY { st.pop_any() } else { st.pop(best.t) } { Some(c) => { *cur = c; false } None => true }
    }

    /// true when ANY is satisfied
    #[inline(always)]
    fn leaf_hit<const ANY: bool>(&self, leaf: u32, r: &Pre, best: &mut Hit, ok: &impl Fn(u32) -> bool) -> bool {
        let l = self.leaf(leaf);
        let mut m = candidates(l, r);
        while m != 0 {
            let i = m.trailing_zeros() as usize;
            m &= m - 1;
            let Some((t, u, v, _)) = solve(l, i, r) else { continue };
            // an infinite t is an overflow, not a hit
            if !((t >= r.tmin) & (t <= best.t) & (t.abs() < f32::INFINITY)) { continue; }
            if ANY { best.tri = 0; return true; } // any() callers only ask whether
            let tri = l.id(i);
            if (t < best.t || tri < best.tri) && ok(tri) { *best = Hit { t, tri, u, v }; }
        }
        false
    }

    /// Traces WAYS rays in turns, one node each. What a ray needs next is fetched while the others work, so a tree far bigger than the
    /// cache costs little more than a small one.
    fn batch<const ANY: bool>(&self, rays: &[Ray], mut out: impl FnMut(usize, Option<Hit>)) {
        if self.leaves.len() < BIG { return rays.iter().enumerate().for_each(|(i, r)| out(i, self.one::<ANY>(r.o, r.d, r.tmin, r.tmax, |_| true))); }
        struct Way { r: Pre, best: Hit, cur: u32, i: usize, st: Stack }
        let start = |i: usize| { let r = self.pre(&rays[i]); Way { best: Hit { t: r.tmax, tri: NONE, u: 0.0, v: 0.0 }, r, cur: 0, i, st: Stack::new() } };
        let mut next = WAYS.min(rays.len());
        let mut ways: Vec<Way> = (0..next).map(start).collect();
        // rays at a node and rays at a leaf take turns, so that the branch between the two needs no guessing
        let (mut now, mut n) = ([[0u8; WAYS]; 2], [next, 0]);
        for k in 0..next { now[0][k] = k as u8; }
        while n[0] + n[1] > 0 {
            for kind in 0..2 {
                let (list, len) = (now[kind], std::mem::take(&mut n[kind]));
                for &k in &list[..len] {
                    let w = &mut ways[k as usize & (WAYS - 1)];
                    if self.step::<ANY>(kind == 1, &w.r, &mut w.st, &mut w.cur, &mut w.best, &|_| true) {
                        out(w.i, (w.best.tri != NONE).then_some(w.best));
                        if next == rays.len() { continue; }
                        w.r = self.pre(&rays[next]);
                        (w.best, w.cur, w.i, w.st.n) = (Hit { t: w.r.tmax, tri: NONE, u: 0.0, v: 0.0 }, 0, next, 0);
                        next += 1;
                    } else { self.fetch(w.cur); }
                    let to = (w.cur >> 31) as usize;
                    now[to][n[to] & (WAYS - 1)] = k;
                    n[to] += 1;
                }
            }
        }
    }
    #[inline(always)]
    fn fetch(&self, r: u32) {
        // SAFETY: a prefetch cannot fault
        unsafe {
            let p = if r & LEAF == 0 { self.nodes.as_ptr().wrapping_add(r as usize) as *const i8 } else { self.leaves.as_ptr().wrapping_add((r & !LEAF) as usize) as *const i8 };
            _mm_prefetch::<_MM_HINT_T0>(p);
            _mm_prefetch::<_MM_HINT_T0>(p.wrapping_add(64));
            if r & LEAF != 0 { _mm_prefetch::<_MM_HINT_T0>(p.wrapping_add(128)); }
        }
    }
}

#[inline(always)]
fn lanes(n: u32) -> u32 { (1u32 << n) - 1 }

/// children the ray enters before `far`, and where. Max and min keep their second operand when the first is NaN.
#[inline(always)]
fn boxes(n: &Node, r: &Pre, far: f32) -> (u32, F8) {
    // SAFETY: p and the 4 bytes behind it (e, n) are inside the node
    let (k, c0, c1): ([f32; 4], [f32; 4], [f32; 4]) = unsafe {
        let step = _mm_castsi128_ps(_mm_slli_epi32::<23>(_mm_add_epi32(_mm_cvtepi8_epi32(_mm_loadu_si32(n.e.as_ptr() as _)), _mm_set1_epi32(127))));
        let c = _mm_mul_ps(_mm_sub_ps(_mm_loadu_ps(n.p.as_ptr()), r.o), r.inv);
        std::mem::transmute((_mm_mul_ps(step, r.inv), _mm_sub_ps(c, r.err), _mm_add_ps(c, r.err)))
    };
    let plane = |a: usize, at: u8, c: &[f32; 4]| {
        debug_assert!(at as usize + 8 <= size_of::<Node>());
        // SAFETY: `enter` holds offsets of rows of q
        unsafe { widen((n as *const Node as *const u8).add(at as usize)) }.to_f().mul_add(F8::splat(k[a]), F8::splat(c[a]))
    };
    let t0 = each([0, 1, 2], |a| plane(a, r.enter[a], &c0));
    let t1 = each([0, 1, 2], |a| plane(a, r.enter[a] ^ 8, &c1));
    let near = t0[0].max(t0[1]).max(t0[2]).max(F8::splat(r.tmin));
    let away = t1[0].min(t1[1]).min(t1[2]).min(F8::splat(far));
    (near.le(away).bits() & lanes(n.count()), near)
}
/// picks a lane out of 16 values per index; bit 3 of the index chooses the half
#[inline(always)]
pub(crate) fn pick(v: [F8; 2], i: I8) -> F8 {
    unsafe { F8(_mm256_blendv_ps(_mm256_permutevar8x32_ps(v[0].0, i.0), _mm256_permutevar8x32_ps(v[1].0, i.0), _mm256_castsi256_ps(_mm256_slli_epi32::<28>(i.0)))) }
}
/// Eight bytes as lanes; SAFETY: they must be readable. Loaded as an i64, which the compiler folds into the conversion, unlike the SSE load.
#[inline(always)]
pub(crate) unsafe fn widen(p: *const u8) -> I8 { I8(_mm256_cvtepu8_epi32(_mm_cvtsi64_si128((p as *const i64).read_unaligned()))) }
/// corner c of the block's triangles as vertex lanes
#[inline(always)]
pub(crate) fn corners(l: Leaf, c: usize) -> I8 {
    // SAFETY: at most 8 bytes past the corner table, inside the block and its padding
    unsafe { widen(l.p.add(2 + c * l.nt)) }
}
/// axis a of all vertices; lanes past nv are other data
#[inline(always)]
pub(crate) fn axis(l: Leaf, a: usize) -> [F8; 2] {
    // SAFETY: reads at most 64 bytes past the block, which LEAF_PAD provides after the last one
    unsafe { let p = l.xyz().add(a * l.nv); [F8(_mm256_loadu_ps(p)), F8(_mm256_loadu_ps(p.add(8)))] }
}

/// Lanes the ray may pass through. Rounding keeps the order of two products, so an edge sign here is right or zero, never wrong.
#[inline(always)]
fn candidates(l: Leaf, r: &Pre) -> u32 {
    let [kx, ky, kz] = each(r.k, |k| k as usize & 3);
    let o: [f32; 4] = unsafe { std::mem::transmute(r.o) };
    let s = F8::splat;
    let (x, y, z) = (axis(l, kx), axis(l, ky), axis(l, kz));
    let z = [z[0] - s(o[kz]), z[1] - s(o[kz])];
    let shear = |v: [F8; 2], o: f32, k: f32| { let (o, k) = (s(o), s(-k)); [z[0].mul_add(k, v[0] - o), z[1].mul_add(k, v[1] - o)] };
    let (x, y) = (shear(x, o[kx], r.s[0]), shear(y, o[ky], r.s[1]));
    let [a, b, c] = [corners(l, 0), corners(l, 1), corners(l, 2)];
    let (ax, bx, cx) = (pick(x, a), pick(x, b), pick(x, c));
    let (ay, by, cy) = (pick(y, a), pick(y, b), pick(y, c));
    // no fused products here: they would break the order
    let (u, v, w) = (cx * by - cy * bx, ax * cy - ay * cx, bx * ay - by * ax);
    // a NaN from overflow is ignored or passes: `solve` decides
    let mixed = u.min(v).min(w).lt(F8::zero()) & u.max(v).max(w).gt(F8::zero());
    !mixed.bits() & lanes(l.nt as u32)
}
/// t, u, v of lane i, and whether the ray comes from the front. The same sheared vertices as in `candidates`, but edge functions in f64, where products of two f32 are exact: the two
/// triangles of an edge always agree on its sign, and thin triangles keep their digits.
#[inline(always)]
fn solve(l: Leaf, i: usize, r: &Pre) -> Option<(f32, f32, f32, bool)> {
    let [kx, ky, kz] = each(r.k, |k| k as usize & 3);
    let o: [f32; 4] = unsafe { std::mem::transmute(r.o) };
    let corner = |c: usize| {
        debug_assert!(i < l.nt);
        // SAFETY: lane i < nt, and corner bytes are below nv
        let at = |a: usize| unsafe { *l.xyz().add(a * l.nv + *l.p.add(2 + c * l.nt + i) as usize) } - o[a];
        let z = at(kz);
        (z.mul_add(-r.s[0], at(kx)) as f64, z.mul_add(-r.s[1], at(ky)) as f64, z as f64)
    };
    let (a, b, c) = (corner(0), corner(1), corner(2));
    let (u, v, w) = (c.0 * b.1 - c.1 * b.0, a.0 * c.1 - a.1 * c.0, b.0 * a.1 - b.1 * a.0);
    // `|` instead of `||`: the signs are random, their mix is not
    if ((u < 0.0) | (v < 0.0) | (w < 0.0)) & ((u > 0.0) | (v > 0.0) | (w > 0.0)) { return None; }
    let det = u + v + w;
    if det == 0.0 { return None; } // seen edge-on: its neighbours are hit instead
    let k = 1.0 / det;
    Some((((u * a.2 + v * b.2 + w * c.2) * k / r.s[2] as f64) as f32, (v * k) as f32, (w * k) as f32, (det > 0.0) == (r.s[2] > 0.0)))
}
