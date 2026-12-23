//! Closest point on the surface.
use crate::{trace::{axis, corners, pick, widen}, Bvh, Leaf, Near, Node, Stack, LEAF};
use base::{simd::F8, v3, V3};

impl Bvh {
    /// Closest surface point within `max` (inclusive, may be infinite). Equal distances go to the lower triangle index. The error is about
    /// 1e-7 of the distance to the far end of the mesh, up to 3e-6 on needle-thin triangles; from more than 1e18 mesh sizes away it is None.
    pub fn nearest(&self, p: V3, max: f32) -> Option<Near> {
        if self.nodes.is_empty() || !p.finite() || !(max >= 0.0) { return None; }
        // everything in units of the mesh size, so that fourth powers of lengths stay in range; best.d holds the square until the end
        let k = self.unit;
        let mut best = Near { d: square(max * k), tri: u32::MAX, p, u: 0.0, v: 0.0 };
        let slack = self.slack(p) * k;
        let mut st = Stack::new();
        let mut cur = 0;
        loop {
            if cur & LEAF == 0 {
                let n = self.node(cur);
                let d = boxes(n, p, slack, k);
                st.push(n, d.le(F8::splat(best.d)).bits() & ((1 << n.count()) - 1), d);
            } else { closest(self.leaf(cur), p, k, &mut best); }
            match st.pop(best.d) { Some(c) => cur = c, None => break }
        }
        best.d = best.d.sqrt() / k;
        (best.tri != u32::MAX).then_some(best)
    }
}

/// squared distance to the children's boxes, never more than the true one
#[inline(always)]
fn boxes(n: &Node, p: V3, slack: f32, k: f32) -> F8 {
    let q: [F8; 6] = std::array::from_fn(|i| unsafe { widen(n.q[i].as_ptr()) }.to_f());
    let mut d2 = F8::zero();
    for a in 0..3 {
        let (s, c) = (F8::splat(n.step(a) * k), (n.p[a] - p[a]) * k);
        let d = q[a * 2].mul_add(s, F8::splat(c - slack)).max(-q[a * 2 + 1].mul_add(s, F8::splat(c + slack))).max(F8::zero());
        d2 = d.mul_add(d, d2);
    }
    d2 * F8::splat(1.0 - 1e-6)
}

type V = [F8; 3];
#[inline(always)] fn sub(a: V, b: V) -> V { [a[0] - b[0], a[1] - b[1], a[2] - b[2]] }
#[inline(always)] fn dot(a: V, b: V) -> F8 { a[0].mul_add(b[0], a[1].mul_add(b[1], a[2] * b[2])) }
#[inline(always)] fn cross(a: V, b: V) -> V { [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]] }

/// The largest f32 whose root is at most r, so that a distance read off a query is inside a radius of the same value.
pub(crate) fn square(r: f32) -> f32 {
    let mut x = (r * r).min(f32::MAX);
    while x.sqrt() > r { x = x.next_down(); }
    while x < f32::MAX && x.next_up().sqrt() <= r { x = x.next_up(); }
    x
}

/// The leaf's triangles with p as the origin, times k.
#[inline(always)]
pub(crate) fn around(l: Leaf, p: V3, k: f32) -> [V; 3] {
    let v: [[F8; 2]; 3] = std::array::from_fn(|a| axis(l, a).map(|x| (x - F8::splat(p[a])) * F8::splat(k)));
    std::array::from_fn(|c| { let i = corners(l, c); [pick(v[0], i), pick(v[1], i), pick(v[2], i)] })
}

#[inline(always)]
fn closest(l: Leaf, p: V3, k: f32, best: &mut Near) {
    let [a, b, c] = around(l, p, k);
    let (zero, one) = (F8::zero(), F8::splat(1.0));
    // the closest of the three edges, as weights of b and c; an edge of no length gives NaN, which max turns into its start
    let edge = |a: V, b: V| {
        let e = sub(b, a);
        let t = (-dot(a, e) / dot(e, e)).max(zero).min(one);
        let q = [e[0].mul_add(t, a[0]), e[1].mul_add(t, a[1]), e[2].mul_add(t, a[2])];
        (dot(q, q), t)
    };
    let ((d, t), (d1, t1), (d2, t2)) = (edge(a, b), edge(b, c), edge(a, c));
    let (mut d, mut u, mut v) = (d, t, zero);
    let m = d2.lt(d);
    (d, u, v) = (d2.sel(m, d), zero.sel(m, u), t2.sel(m, v));
    let m = d1.lt(d);
    (d, u, v) = (d1.sel(m, d), (one - t1).sel(m, u), t1.sel(m, v));
    // The foot of the perpendicular counts when it is inside. Its distance is that of the point the weights give, not the plane's: on a
    // thin triangle both are inexact, but the point is still on the triangle, so it can only lose to an edge.
    let (e, f) = (sub(b, a), sub(c, a));
    let n = cross(e, f);
    let n2 = dot(n, n);
    let (wb, wc) = (dot(cross(f, a), n) / n2, dot(cross(a, e), n) / n2);
    let q: V = std::array::from_fn(|i| f[i].mul_add(wc, e[i].mul_add(wb, a[i])));
    let dp = dot(q, q);
    let m = wb.ge(zero) & wc.ge(zero) & (wb + wc).le(one) & dp.lt(d);
    (d, u, v) = (dp.sel(m, d), wb.sel(m, u), wc.sel(m, v));

    let mask = d.le(F8::splat(best.d)).bits() & ((1 << l.nt) - 1);
    if mask == 0 { return; }
    let da = d.arr();
    let i = (0..8).filter(|i| mask >> i & 1 != 0).fold(8, |b: usize, i| if b == 8 || da[i] < da[b] { i } else { b });
    let tri = l.id(i);
    if da[i] == best.d && tri >= best.tri { return; }
    let (u, v) = (u.arr()[i], v.arr()[i]);
    let at = |x: V| v3(x[0].arr()[i], x[1].arr()[i], x[2].arr()[i]);
    *best = Near { d: da[i], tri, p: p + (at(a) * (1.0 - u - v) + at(b) * u + at(c) * v) / k, u, v };
}
