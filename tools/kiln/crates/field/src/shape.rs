//! Compositions of plain ops: vectors, colour, and signed distances (negative inside, metres, z up). Every size is a node, so it can
//! be a constant or vary in space.
use crate::{Fractal, Graph, Id, Id3, Interp, Lattice, Op};
use base::Res;

impl Graph {
    /// a + b
    pub fn add(&mut self, a: Id, b: Id) -> Id { self.op(Op::Add, &[a, b]) }
    /// a - b
    pub fn sub(&mut self, a: Id, b: Id) -> Id { self.op(Op::Sub, &[a, b]) }
    /// a * b
    pub fn mul(&mut self, a: Id, b: Id) -> Id { self.op(Op::Mul, &[a, b]) }
    /// smaller of two; the union of two shapes
    pub fn min(&mut self, a: Id, b: Id) -> Id { self.op(Op::Min, &[a, b]) }
    /// larger of two; the intersection of two shapes (with -b: a minus b)
    pub fn max(&mut self, a: Id, b: Id) -> Id { self.op(Op::Max, &[a, b]) }
    /// a limited to lo..hi
    pub fn clamp(&mut self, a: Id, lo: f32, hi: f32) -> Id { let (l, h) = (self.konst(lo), self.konst(hi)); let m = self.max(a, l); self.min(m, h) }
    /// a at t = 0, b at t = 1 (exact at both ends for a constant t); t is not clamped
    pub fn mix(&mut self, a: Id, b: Id, t: Id) -> Id {
        if a == b || self.as_const(t) == Some(1.0) { return b; }
        let d = self.sub(b, a);
        self.op(Op::MulAdd, &[d, t, a])
    }
    /// `mix` for a point or colour
    pub fn mix3(&mut self, a: Id3, b: Id3, t: Id) -> Id3 { [0, 1, 2].map(|k| self.mix(a[k], b[k], t)) }
    /// a + b by component
    pub fn add3(&mut self, a: Id3, b: Id3) -> Id3 { [0, 1, 2].map(|k| self.add(a[k], b[k])) }
    /// a - b by component
    pub fn sub3(&mut self, a: Id3, b: Id3) -> Id3 { [0, 1, 2].map(|k| self.sub(a[k], b[k])) }
    /// a * b by component
    pub fn mul3(&mut self, a: Id3, b: Id3) -> Id3 { [0, 1, 2].map(|k| self.mul(a[k], b[k])) }
    /// dot product
    pub fn dot(&mut self, a: Id3, b: Id3) -> Id {
        let z = self.mul(a[2], b[2]);
        let y = self.op(Op::MulAdd, &[a[1], b[1], z]);
        self.op(Op::MulAdd, &[a[0], b[0], y])
    }
    /// length of a vector
    pub fn len3(&mut self, a: Id3) -> Id { let d = self.dot(a, a); self.op(Op::Sqrt, &[d]) }
    /// length of (a, b)
    pub fn len2(&mut self, a: Id, b: Id) -> Id { let y = self.mul(b, b); let d = self.op(Op::MulAdd, &[a, a, y]); self.op(Op::Sqrt, &[d]) }

    /// Fbm whose input is pushed around by one octave of noise of strength `warp` (Blender's Distortion; 0 costs nothing).
    pub fn fbm(&mut self, p: Id3, f: Fractal, warp: Id) -> Id {
        let q = [0, 1, 2].map(|k| {
            let at = Lattice { seed: f.at.seed ^ (0x51ed270b + k as u32), ..f.at };
            let n = self.op(Op::Noise(at), &p);
            self.op(Op::MulAdd, &[n, warp, p[k]])
        });
        self.op(Op::Fbm(f), &q)
    }
    /// Colour ramp over x with any number of (position, linear rgb) stops.
    pub fn ramp(&mut self, x: Id, stops: &[(f32, [f32; 3])], how: Interp) -> Res<Id3> {
        let rows: Vec<_> = stops.iter().map(|(p, c)| (*p, c.to_vec())).collect();
        let table = self.table(&rows, how)?;
        Ok([0, 1, 2].map(|ch| self.op(Op::Ramp { table, ch }, &[x])))
    }
    /// rgb to hue (0..1), saturation, value
    pub fn hsv(&mut self, [r, g, b]: Id3) -> Id3 {
        let (hi, lo) = (self.max(r, g), self.min(r, g));
        let (v, lo) = (self.max(hi, b), self.min(lo, b));
        let d = self.sub(v, lo);
        let tiny = self.konst(1e-20);
        let (dd, vv) = (self.max(d, tiny), self.max(v, tiny));
        // hue in sixths from the largest channel
        let mut part = |x: Id, y: Id, off: f32| { let k = self.konst(off); let e = self.sub(x, y); let q = self.op(Op::Div, &[e, dd]); self.add(q, k) };
        let (hr, hg, hb) = (part(g, b, 0.0), part(b, r, 2.0), part(r, g, 4.0));
        let (is_r, is_g) = (self.op(Op::Eq, &[v, r]), self.op(Op::Eq, &[v, g]));
        let h = self.op(Op::Select, &[is_g, hg, hb]);
        let h = self.op(Op::Select, &[is_r, hr, h]);
        let sixth = self.konst(1.0 / 6.0);
        let h = self.mul(h, sixth);
        [self.op(Op::Fract, &[h]), self.op(Op::Div, &[d, vv]), v]
    }
    /// hue (any number, wraps), saturation, value to rgb
    pub fn rgb(&mut self, [h, s, v]: Id3) -> Id3 {
        [0.0, 2.0 / 3.0, 1.0 / 3.0].map(|off| {
            // 1 around the channel's own hue, falling to 0 a third away
            let (o, six, three, one) = (self.konst(off), self.konst(6.0), self.konst(3.0), self.konst(1.0));
            let x = self.add(h, o);
            let x = self.op(Op::Fract, &[x]);
            let x = self.mul(x, six);
            let x = self.sub(x, three);
            let x = self.op(Op::Abs, &[x]);
            let x = self.sub(x, one);
            let x = self.clamp(x, 0.0, 1.0);
            let w = self.mix(one, x, s);
            self.mul(v, w)
        })
    }

    /// ball of radius r
    pub fn sphere(&mut self, p: Id3, r: Id) -> Id { let l = self.len3(p); self.sub(l, r) }
    /// box with half sizes `half`; exact distance
    pub fn cuboid(&mut self, p: Id3, half: Id3) -> Id {
        let zero = self.konst(0.0);
        let q = [0, 1, 2].map(|k| { let a = self.op(Op::Abs, &[p[k]]); self.sub(a, half[k]) });
        let out = q.map(|c| self.max(c, zero));
        let out = self.len3(out);
        let m = self.max(q[1], q[2]);
        let m = self.max(q[0], m);
        let inside = self.min(m, zero);
        self.add(out, inside)
    }
    /// box with outer half sizes `half` and edges rounded by radius r, at most the smallest half size
    pub fn round_box(&mut self, p: Id3, half: Id3, r: Id) -> Id {
        let core = half.map(|h| self.sub(h, r));
        let d = self.cuboid(p, core);
        self.sub(d, r)
    }
    /// all points within r of the segment a-b (a = b is a ball)
    pub fn capsule(&mut self, p: Id3, a: Id3, b: Id3, r: Id) -> Id {
        let (pa, ba) = (self.sub3(p, a), self.sub3(b, a));
        let (h, l, tiny) = (self.dot(pa, ba), self.dot(ba, ba), self.konst(1e-20));
        let l = self.max(l, tiny);
        let h = self.op(Op::Div, &[h, l]);
        let h = self.clamp(h, 0.0, 1.0);
        let along = ba.map(|c| self.mul(c, h));
        let q = self.sub3(pa, along);
        self.sphere(q, r)
    }
    /// ring around z: centre line radius `ring`, tube radius r
    pub fn torus(&mut self, p: Id3, ring: Id, r: Id) -> Id {
        let l = self.len2(p[0], p[1]);
        let q = self.sub(l, ring);
        let l = self.len2(q, p[2]);
        self.sub(l, r)
    }
    /// capped cylinder along z, radius r, from -half to half; exact distance
    pub fn cylinder(&mut self, p: Id3, r: Id, half: Id) -> Id {
        let zero = self.konst(0.0);
        let l = self.len2(p[0], p[1]);
        let z = self.op(Op::Abs, &[p[2]]);
        let (dx, dz) = (self.sub(l, r), self.sub(z, half));
        let (ox, oz) = (self.max(dx, zero), self.max(dz, zero));
        let out = self.len2(ox, oz);
        let m = self.max(dx, dz);
        let inside = self.min(m, zero);
        self.add(out, inside)
    }
    /// Union with a fillet: min(a, b) where they differ by more than k, up to k/4 lower where they meet; k <= 0 is min.
    pub fn smin(&mut self, a: Id, b: Id, k: Id) -> Id {
        let (tiny, zero, quarter) = (self.konst(1e-9), self.konst(0.0), self.konst(0.25));
        let k = self.max(k, tiny);
        let d = self.sub(a, b);
        let d = self.op(Op::Abs, &[d]);
        let h = self.sub(k, d);
        let h = self.max(h, zero);
        let q = self.mul(h, h);
        let q = self.op(Op::Div, &[q, k]);
        let q = self.mul(q, quarter);
        let m = self.min(a, b);
        self.sub(m, q)
    }
    /// Intersection with a fillet, -smin(-a, -b, k); smax(a, -b, k) cuts b out of a.
    pub fn smax(&mut self, a: Id, b: Id, k: Id) -> Id {
        let (a, b) = (self.op(Op::Neg, &[a]), self.op(Op::Neg, &[b]));
        let m = self.smin(a, b, k);
        self.op(Op::Neg, &[m])
    }
    /// Point to evaluate a shape at so that the shape turns `rate` radians a metre about z. Distances stretch: scale the result down when rate * radius is near 1 or more.
    pub fn twist(&mut self, p: Id3, rate: Id) -> Id3 {
        let t = self.mul(p[2], rate);
        let (s, c) = (self.op(Op::Sin, &[t]), self.op(Op::Cos, &[t]));
        let (cx, cy) = (self.mul(c, p[0]), self.mul(c, p[1]));
        let (sx, sy) = (self.mul(s, p[0]), self.mul(s, p[1]));
        [self.add(cx, sy), self.sub(cy, sx), p[2]]
    }
    /// Point to evaluate a shape at so that it repeats every `cell` metres, centred on 0; a constant 0 leaves that axis alone. The shape must fit its cell.
    pub fn repeat(&mut self, p: Id3, cell: Id3) -> Id3 {
        [0, 1, 2].map(|k| {
            if self.as_const(cell[k]) == Some(0.0) { return p[k]; }
            let q = self.op(Op::Div, &[p[k], cell[k]]);
            let q = self.op(Op::Round, &[q]);
            let q = self.mul(q, cell[k]);
            self.sub(p[k], q)
        })
    }
}
