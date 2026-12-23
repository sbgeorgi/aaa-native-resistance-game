//! Generalized winding number: far clusters count as one dipole each (Barill, Dickson, Schmidt, Levin, Jacobson 2018), near ones exactly.
use crate::{near::around, Bvh, LEAF, STACK};
use base::{par, simd::F8, v3, V3};
use std::f32::consts::{FRAC_PI_2, PI};

/// a cluster counts as far beyond this many of its radii; 2 as in the paper leaves errors of several percent near creases
const FAR: f32 = 3.0;

/// the eight children of a node, in units of the mesh size: area-weighted centre, summed area vector, squared (FAR x radius); unused lanes are always far and zero
#[derive(Clone, Copy)]
pub(crate) struct Dipoles { c: [[f32; 8]; 3], n: [[f32; 8]; 3], r2: [f32; 8] }

/// area vector, area, centre x area, box
#[derive(Clone, Copy)]
struct Sum { n: V3, area: f32, c: V3, lo: V3, hi: V3 }
impl Sum {
    const ZERO: Sum = Sum { n: v3(0.0, 0.0, 0.0), area: 0.0, c: v3(0.0, 0.0, 0.0), lo: v3(f32::MAX, f32::MAX, f32::MAX), hi: v3(f32::MIN, f32::MIN, f32::MIN) };
    fn add(self, o: Sum) -> Sum { Sum { n: self.n + o.n, area: self.area + o.area, c: self.c + o.c, lo: self.lo.min(o.lo), hi: self.hi.max(o.hi) } }
}

impl Bvh {
    /// Generalized winding number at p: 1 inside a closed counter-clockwise shell, 0 outside, in between near holes; overlapping shells
    /// add up. Within about 0.01 for each shell, so test `> 0.5` for inside. The first call builds a table (about 8 bytes a triangle).
    pub fn winding(&self, p: V3) -> f32 {
        if self.nodes.is_empty() || !p.finite() { return 0.0; }
        let table = self.dipoles.get_or_init(|| self.dipoles());
        let q = p * self.unit;
        let (mut sum, mut exact) = (F8::zero(), F8::zero());
        let (mut st, mut top) = ([0u32; STACK], 1);
        while top > 0 {
            top -= 1;
            let (node, d) = (self.node(st[top]), &table[st[top] as usize]);
            let r: [F8; 3] = std::array::from_fn(|a| F8::load(&d.c[a]) - F8::splat(q[a]));
            let d2 = r[0].mul_add(r[0], r[1].mul_add(r[1], r[2] * r[2]));
            let far = d2.gt(F8::load(&d.r2));
            let flux = F8::load(&d.n[0]).mul_add(r[0], F8::load(&d.n[1]).mul_add(r[1], F8::load(&d.n[2]) * r[2]));
            sum = sum + (flux / (d2 * d2.sqrt()) & far);
            let mut near = !far.bits() & 0xff;
            while near != 0 {
                let c = node.child(near.trailing_zeros());
                near &= near - 1;
                if c & LEAF != 0 { exact = exact + self.angles(c, p); } else { st[top] = c; top += 1; }
            }
        }
        // exact holds half solid angles
        let w = (sum.sum() + 2.0 * exact.sum()) / (4.0 * PI);
        // so far away that f32 overflows
        if w.is_finite() { w } else { 0.0 }
    }

    /// half the signed solid angle of each triangle in a leaf (Van Oosterom, Strackee 1983)
    #[inline(always)]
    fn angles(&self, leaf: u32, p: V3) -> F8 {
        let l = self.leaf(leaf);
        let [a, b, c] = around(l, p, self.unit);
        let dot = |a: [F8; 3], b: [F8; 3]| a[0].mul_add(b[0], a[1].mul_add(b[1], a[2] * b[2]));
        let num = a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
        let (la, lb, lc) = (dot(a, a).sqrt(), dot(b, b).sqrt(), dot(c, c).sqrt());
        let den = la * lb * lc + dot(a, b) * lc + dot(b, c) * la + dot(c, a) * lb;
        const IN: [[f32; 8]; 9] = { let mut m = [[0.0; 8]; 9]; let mut n = 0; while n < 9 { let mut i = 0; while i < n { m[n][i] = 1.0; i += 1; } n += 1; } m };
        // p in the triangle's plane or on a corner has no side: count nothing instead of a random half
        atan2(num, den) & F8::load(&IN[l.nt]).gt(F8::zero()) & num.abs().gt(F8::zero())
    }

    fn dipoles(&self) -> Vec<Dipoles> {
        fn set(d: &mut Dipoles, k: usize, s: &Sum) {
            let c = if s.area > 0.0 { s.c / s.area } else { (s.lo + s.hi) * 0.5 };
            for a in 0..3 { d.c[a][k] = c[a]; d.n[a][k] = s.n[a]; }
            d.r2[k] = (c - s.lo).max(s.hi - c).len2() * FAR * FAR;
        }
        // unused lanes sit where no p is, so that they never divide by zero
        const EMPTY: Dipoles = Dipoles { c: [[f32::MAX; 8]; 3], n: [[0.0; 8]; 3], r2: [-1.0; 8] };
        let mut out = vec![(EMPTY, Sum::ZERO); self.nodes.len()];
        par::chunks(&mut out, 256, |c, out| for (n, (d, total)) in self.nodes[c * 256..].iter().zip(out) {
            for i in n.inner()..n.count() { let s = self.leaf_sum(n.child(i)); set(d, i as usize, &s); *total = total.add(s); }
        });
        // from the back: children always come after their parent
        for i in (0..out.len()).rev() {
            let n = &self.nodes[i];
            for k in 0..n.inner() as usize { let s = out[n.kid as usize + k].1; set(&mut out[i].0, k, &s); out[i].1 = out[i].1.add(s); }
        }
        out.into_iter().map(|x| x.0).collect()
    }
    fn leaf_sum(&self, leaf: u32) -> Sum {
        let l = self.leaf(leaf);
        let t = around(l, V3::splat(0.0), self.unit).map(|c| c.map(|x| x.arr()));
        (0..l.nt).fold(Sum::ZERO, |s, i| {
            let [a, b, c] = [0, 1, 2].map(|k| v3(t[k][0][i], t[k][1][i], t[k][2][i]));
            let n = (b - a).cross(c - a) * 0.5;
            let area = n.len();
            s.add(Sum { n, area, c: (a + b + c) * (area / 3.0), lo: a.min(b).min(c), hi: a.max(b).max(c) })
        })
    }
}

/// |error| < 1e-6
#[inline(always)]
fn atan2(y: F8, x: F8) -> F8 {
    let s = F8::splat;
    let (ax, ay) = (x.abs(), y.abs());
    // z in 0..1, then around pi/4 so that |z| <= tan(pi/8)
    let z = ax.min(ay) / ax.max(ay);
    let hi = z.gt(s(0.414_213_57));
    let z = ((z - s(1.0)) / (z + s(1.0))).sel(hi, z);
    let q = z * z;
    let p = s(8.053_744_5e-2).mul_add(q, s(-1.387_768_6e-1)).mul_add(q, s(1.997_771_1e-1)).mul_add(q, s(-3.333_295e-1)).mul_add(q * z, z);
    let p = p + (s(PI / 4.0) & hi);
    let p = (s(FRAC_PI_2) - p).sel(ay.gt(ax), p);
    let p = (s(PI) - p).sel(x.lt(F8::zero()), p);
    p | (y & s(-0.0))
}
