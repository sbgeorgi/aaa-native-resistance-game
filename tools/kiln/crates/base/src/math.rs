//! f32 vectors, quaternions (x,y,z,w) and column-major 4x4 matrices, glTF layout.
use std::ops::*;

#[derive(Clone, Copy, Debug, Default, PartialEq)]
#[repr(C)]
pub struct V2 { pub x: f32, pub y: f32 }
#[derive(Clone, Copy, Debug, Default, PartialEq)]
#[repr(C)]
pub struct V3 { pub x: f32, pub y: f32, pub z: f32 }
pub const fn v2(x: f32, y: f32) -> V2 { V2 { x, y } }
pub const fn v3(x: f32, y: f32, z: f32) -> V3 { V3 { x, y, z } }

macro_rules! ops { ($t:ident, $($f:ident),+) => {
    impl Add for $t { type Output = Self; #[inline] fn add(self, o: Self) -> Self { $t { $($f: self.$f + o.$f),+ } } }
    impl Sub for $t { type Output = Self; #[inline] fn sub(self, o: Self) -> Self { $t { $($f: self.$f - o.$f),+ } } }
    impl Mul for $t { type Output = Self; #[inline] fn mul(self, o: Self) -> Self { $t { $($f: self.$f * o.$f),+ } } }
    impl Mul<f32> for $t { type Output = Self; #[inline] fn mul(self, s: f32) -> Self { $t { $($f: self.$f * s),+ } } }
    impl Div<f32> for $t { type Output = Self; #[inline] fn div(self, s: f32) -> Self { $t { $($f: self.$f / s),+ } } }
    impl Neg for $t { type Output = Self; #[inline] fn neg(self) -> Self { $t { $($f: -self.$f),+ } } }
    impl AddAssign for $t { #[inline] fn add_assign(&mut self, o: Self) { $(self.$f += o.$f;)+ } }
    impl SubAssign for $t { #[inline] fn sub_assign(&mut self, o: Self) { $(self.$f -= o.$f;)+ } }
    impl MulAssign<f32> for $t { #[inline] fn mul_assign(&mut self, s: f32) { $(self.$f *= s;)+ } }
    impl $t {
        #[inline] pub fn splat(s: f32) -> Self { $t { $($f: s),+ } }
        #[inline] pub fn dot(self, o: Self) -> f32 { 0.0 $(+ self.$f * o.$f)+ }
        #[inline] pub fn len2(self) -> f32 { self.dot(self) }
        #[inline] pub fn len(self) -> f32 { self.len2().sqrt() }
        /// zero stays zero
        #[inline] pub fn norm(self) -> Self { let l = self.len(); if l > 1e-20 { self / l } else { Self::splat(0.0) } }
        #[inline] pub fn min(self, o: Self) -> Self { $t { $($f: self.$f.min(o.$f)),+ } }
        #[inline] pub fn max(self, o: Self) -> Self { $t { $($f: self.$f.max(o.$f)),+ } }
        #[inline] pub fn lerp(self, o: Self, t: f32) -> Self { self + (o - self) * t }
        #[inline] pub fn finite(self) -> bool { true $(&& self.$f.is_finite())+ }
    }
} }
ops!(V2, x, y);
ops!(V3, x, y, z);
impl V2 {
    #[inline] pub fn cross(self, o: V2) -> f32 { self.x * o.y - self.y * o.x }
}
impl V3 {
    #[inline] pub fn cross(self, o: V3) -> V3 {
        v3(self.y * o.z - self.z * o.y, self.z * o.x - self.x * o.z, self.x * o.y - self.y * o.x)
    }
    #[inline] pub fn abs(self) -> V3 { v3(self.x.abs(), self.y.abs(), self.z.abs()) }
    #[inline] pub fn max_el(self) -> f32 { self.x.max(self.y).max(self.z) }
    #[inline] pub fn min_el(self) -> f32 { self.x.min(self.y).min(self.z) }
    /// two unit vectors that complete a right-handed frame (t, b, self); self must be unit (Duff et al. 2017)
    #[inline] pub fn frame(self) -> (V3, V3) {
        let s = 1f32.copysign(self.z);
        let a = -1.0 / (s + self.z);
        let b = self.x * self.y * a;
        (v3(1.0 + s * self.x * self.x * a, s * b, -s * self.x), v3(b, s + self.y * self.y * a, -self.y))
    }
}
impl Index<usize> for V3 {
    type Output = f32;
    #[inline] fn index(&self, i: usize) -> &f32 { match i { 0 => &self.x, 1 => &self.y, 2 => &self.z, _ => panic!("V3[{i}]") } }
}
impl IndexMut<usize> for V3 {
    #[inline] fn index_mut(&mut self, i: usize) -> &mut f32 { match i { 0 => &mut self.x, 1 => &mut self.y, 2 => &mut self.z, _ => panic!("V3[{i}]") } }
}
impl From<[f32; 3]> for V3 { #[inline] fn from(a: [f32; 3]) -> V3 { v3(a[0], a[1], a[2]) } }
impl From<V3> for [f32; 3] { #[inline] fn from(a: V3) -> [f32; 3] { [a.x, a.y, a.z] } }
impl From<[f32; 2]> for V2 { #[inline] fn from(a: [f32; 2]) -> V2 { v2(a[0], a[1]) } }

#[derive(Clone, Copy, Debug, PartialEq)]
#[repr(C)]
pub struct Quat { pub x: f32, pub y: f32, pub z: f32, pub w: f32 }
impl Default for Quat { fn default() -> Self { Quat::ID } }
impl Quat {
    pub const ID: Quat = Quat { x: 0.0, y: 0.0, z: 0.0, w: 1.0 };
    pub fn axis_angle(axis: V3, rad: f32) -> Quat {
        let (s, c) = (rad * 0.5).sin_cos();
        let a = axis.norm() * s;
        Quat { x: a.x, y: a.y, z: a.z, w: c }
    }
    /// shortest rotation taking unit a to unit b
    pub fn between(a: V3, b: V3) -> Quat {
        let d = a.dot(b);
        if d < -0.999999 { return Quat::axis_angle(a.frame().0, std::f32::consts::PI); }
        let c = a.cross(b);
        Quat { x: c.x, y: c.y, z: c.z, w: 1.0 + d }.norm()
    }
    pub fn norm(self) -> Quat {
        let l = (self.x * self.x + self.y * self.y + self.z * self.z + self.w * self.w).sqrt();
        if l < 1e-20 { return Quat::ID; }
        Quat { x: self.x / l, y: self.y / l, z: self.z / l, w: self.w / l }
    }
    pub fn conj(self) -> Quat { Quat { x: -self.x, y: -self.y, z: -self.z, w: self.w } }
    pub fn dot(self, o: Quat) -> f32 { self.x * o.x + self.y * o.y + self.z * o.z + self.w * o.w }
    #[inline] pub fn rot(self, v: V3) -> V3 {
        let u = v3(self.x, self.y, self.z);
        let t = u.cross(v) * 2.0;
        v + t * self.w + u.cross(t)
    }
    pub fn slerp(self, mut o: Quat, t: f32) -> Quat {
        let mut d = self.dot(o);
        if d < 0.0 { o = Quat { x: -o.x, y: -o.y, z: -o.z, w: -o.w }; d = -d; }
        let (a, b) = if d > 0.9995 { (1.0 - t, t) } else {
            let th = d.acos();
            (((1.0 - t) * th).sin() / th.sin(), (t * th).sin() / th.sin())
        };
        Quat { x: self.x * a + o.x * b, y: self.y * a + o.y * b, z: self.z * a + o.z * b, w: self.w * a + o.w * b }.norm()
    }
}
/// (a * b).rot(v) == a.rot(b.rot(v))
impl Mul for Quat {
    type Output = Quat;
    fn mul(self, o: Quat) -> Quat {
        Quat {
            x: self.w * o.x + self.x * o.w + self.y * o.z - self.z * o.y,
            y: self.w * o.y - self.x * o.z + self.y * o.w + self.z * o.x,
            z: self.w * o.z + self.x * o.y - self.y * o.x + self.z * o.w,
            w: self.w * o.w - self.x * o.x - self.y * o.y - self.z * o.z,
        }
    }
}

/// column-major: `m[c][r]`, same memory order as glTF
#[derive(Clone, Copy, Debug, PartialEq)]
#[repr(C)]
pub struct M4(pub [[f32; 4]; 4]);
impl Default for M4 { fn default() -> Self { M4::ID } }
impl M4 {
    pub const ID: M4 = M4([[1.0, 0.0, 0.0, 0.0], [0.0, 1.0, 0.0, 0.0], [0.0, 0.0, 1.0, 0.0], [0.0, 0.0, 0.0, 1.0]]);
    pub fn trs(t: V3, r: Quat, s: V3) -> M4 {
        let (x, y, z) = (r.rot(v3(1.0, 0.0, 0.0)) * s.x, r.rot(v3(0.0, 1.0, 0.0)) * s.y, r.rot(v3(0.0, 0.0, 1.0)) * s.z);
        M4([[x.x, x.y, x.z, 0.0], [y.x, y.y, y.z, 0.0], [z.x, z.y, z.z, 0.0], [t.x, t.y, t.z, 1.0]])
    }
    #[inline] pub fn point(&self, p: V3) -> V3 {
        let m = &self.0;
        v3(m[0][0] * p.x + m[1][0] * p.y + m[2][0] * p.z + m[3][0], m[0][1] * p.x + m[1][1] * p.y + m[2][1] * p.z + m[3][1], m[0][2] * p.x + m[1][2] * p.y + m[2][2] * p.z + m[3][2])
    }
    #[inline] pub fn dir(&self, p: V3) -> V3 {
        let m = &self.0;
        v3(m[0][0] * p.x + m[1][0] * p.y + m[2][0] * p.z, m[0][1] * p.x + m[1][1] * p.y + m[2][1] * p.z, m[0][2] * p.x + m[1][2] * p.y + m[2][2] * p.z)
    }
    /// transforms a normal (inverse transpose of the 3x3 part, up to scale); normalise after
    pub fn normal(&self, n: V3) -> V3 {
        let c = |i: usize| v3(self.0[i][0], self.0[i][1], self.0[i][2]);
        let (a, b, d) = (c(0), c(1), c(2));
        let r = b.cross(d) * n.x + d.cross(a) * n.y + a.cross(b) * n.z;
        if a.cross(b).dot(d) < 0.0 { -r } else { r }
    }
    pub fn transpose(&self) -> M4 {
        let mut o = [[0.0; 4]; 4];
        for (c, col) in o.iter_mut().enumerate() { for (r, e) in col.iter_mut().enumerate() { *e = self.0[r][c]; } }
        M4(o)
    }
    /// affine inverse (bottom row 0 0 0 1); a singular matrix gives non-finite entries
    pub fn inv(&self) -> M4 {
        let c = |i: usize| v3(self.0[i][0], self.0[i][1], self.0[i][2]);
        let (a, b, d, t) = (c(0), c(1), c(2), c(3));
        let det = 1.0 / a.dot(b.cross(d));
        let (r0, r1, r2) = (b.cross(d) * det, d.cross(a) * det, a.cross(b) * det);
        M4([[r0.x, r1.x, r2.x, 0.0], [r0.y, r1.y, r2.y, 0.0], [r0.z, r1.z, r2.z, 0.0], [-r0.dot(t), -r1.dot(t), -r2.dot(t), 1.0]])
    }
    /// translation, rotation, scale; a mirrored matrix comes back with scale.x negative
    pub fn decompose(&self) -> (V3, Quat, V3) {
        let c = |i: usize| v3(self.0[i][0], self.0[i][1], self.0[i][2]);
        let (mut a, b, d) = (c(0), c(1), c(2));
        let mut s = v3(a.len(), b.len(), d.len());
        if a.cross(b).dot(d) < 0.0 { s.x = -s.x; }
        a = a / s.x;
        let (b, d) = (b / s.y, d / s.z);
        let tr = a.x + b.y + d.z;
        let q = if tr > 0.0 {
            let k = (tr + 1.0).sqrt() * 2.0;
            Quat { w: 0.25 * k, x: (b.z - d.y) / k, y: (d.x - a.z) / k, z: (a.y - b.x) / k }
        } else if a.x > b.y && a.x > d.z {
            let k = (1.0 + a.x - b.y - d.z).sqrt() * 2.0;
            Quat { w: (b.z - d.y) / k, x: 0.25 * k, y: (b.x + a.y) / k, z: (d.x + a.z) / k }
        } else if b.y > d.z {
            let k = (1.0 + b.y - a.x - d.z).sqrt() * 2.0;
            Quat { w: (d.x - a.z) / k, x: (b.x + a.y) / k, y: 0.25 * k, z: (d.y + b.z) / k }
        } else {
            let k = (1.0 + d.z - a.x - b.y).sqrt() * 2.0;
            Quat { w: (a.y - b.x) / k, x: (d.x + a.z) / k, y: (d.y + b.z) / k, z: 0.25 * k }
        };
        (c(3), q.norm(), s)
    }
}
impl Mul for M4 {
    type Output = M4;
    fn mul(self, o: M4) -> M4 {
        let mut r = [[0.0; 4]; 4];
        for c in 0..4 { for k in 0..4 { for w in 0..4 { r[c][w] += self.0[k][w] * o.0[c][k]; } } }
        M4(r)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    fn near(a: V3, b: V3) { assert!((a - b).len() < 1e-4, "{a:?} {b:?}") }
    #[test]
    fn transforms_agree() {
        let q = Quat::axis_angle(v3(1.0, 2.0, -0.5), 1.3) * Quat::axis_angle(v3(0.0, 0.0, 1.0), 2.9);
        for s in [v3(2.0, 0.5, 1.5), v3(-2.0, 0.5, 1.5)] {
            let (m, p) = (M4::trs(v3(1.0, 2.0, 3.0), q, s), v3(0.3, -0.7, 1.1));
            near(m.point(p), q.rot(p * s) + v3(1.0, 2.0, 3.0));
            near((m.inv() * m).point(p), p);
            let (t, r, k) = m.decompose();
            near(M4::trs(t, r, k).point(p), m.point(p));
            let (a, b) = (v3(1.0, 0.2, 0.0), v3(0.0, 1.0, 0.4));
            let n = m.normal(a.cross(b)).norm();
            assert!(n.dot(m.dir(a)).abs() < 1e-4 && n.dot(m.dir(b)).abs() < 1e-4);
        }
        near(Quat::between(v3(1.0, 0.0, 0.0), v3(-1.0, 0.0, 0.0)).rot(v3(1.0, 0.0, 0.0)), v3(-1.0, 0.0, 0.0));
        for n in [v3(0.0, 0.0, -1.0), v3(0.6, 0.0, 0.8)] { let (t, b) = n.frame(); near(t.cross(b), n); }
    }
}
