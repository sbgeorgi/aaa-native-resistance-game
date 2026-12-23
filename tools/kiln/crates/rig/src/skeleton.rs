use crate::Clip;
use base::{bail, v3, Quat, Res, M4, V3};

/// Most bones a skeleton may have.
pub const MAX_BONES: usize = 4096;

/// Translation, rotation, scale relative to the parent bone.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Xf {
    /// translation
    pub t: V3,
    /// rotation
    pub r: Quat,
    /// scale
    pub s: V3,
}
impl Xf {
    /// The identity transform.
    pub const ID: Xf = Xf { t: v3(0.0, 0.0, 0.0), r: Quat::ID, s: v3(1.0, 1.0, 1.0) };
    /// As a matrix.
    pub fn m4(&self) -> M4 { M4::trs(self.t, self.r, self.s) }
}
/// One `Xf` per bone, in the skeleton's bone order.
pub type Pose = Vec<Xf>;

/// A bone as stored: what a glTF joint node holds, plus where its tip is.
#[derive(Clone, Debug, PartialEq)]
pub struct Bone {
    /// unique within the skeleton
    pub name: String,
    /// index of the parent bone, None for a root
    pub parent: Option<usize>,
    /// parent-relative rest transform
    pub rest: Xf,
    /// tip in the bone's own space; zero = guess from the children (imports), else the parent's length along +Y
    pub tail: V3,
    /// false = a control bone: never gets automatic weights
    pub deform: bool,
}

/// A bone as a script states it: head and tail in model space, roll about the head-to-tail axis (Blender's convention).
#[derive(Clone, Debug)]
pub struct BoneDef {
    /// unique within the skeleton
    pub name: String,
    /// parent's name, None for a root
    pub parent: Option<String>,
    /// joint position
    pub head: V3,
    /// tip; local +Y points here
    pub tail: V3,
    /// radians about the head-to-tail axis
    pub roll: f32,
    /// false = control bone, no automatic weights
    pub deform: bool,
}
impl BoneDef {
    /// A deforming bone with roll 0.
    pub fn new(name: &str, parent: Option<&str>, head: V3, tail: V3) -> BoneDef {
        BoneDef { name: name.into(), parent: parent.map(String::from), head, tail, roll: 0.0, deform: true }
    }
}

/// Shortest rotation taking +Y to the unit vector `d`; straight down is half a turn about Z.
fn from_y(d: V3) -> Quat {
    let xz = d.x * d.x + d.z * d.z;
    // 1 + d.y cancels near -Y, so take it from the other two components there
    let w = if d.y > 0.0 { 1.0 + d.y } else { xz / (1.0 - d.y) };
    // Blender's cut-off: closer to -Y than this the azimuth is rounding noise, so keep the roll of half a turn about Z
    if d.y < 0.0 && xz < 6.25e-8 { return Quat::between(v3(0.0, -1.0, 0.0), d) * Quat { x: 0.0, y: 0.0, z: 1.0, w: 0.0 }; }
    // normalised by hand: near -Y every component is tiny and Quat::norm would give up
    let l = (xz + w * w).sqrt();
    Quat { x: d.z / l, y: 0.0, z: -d.x / l, w: w / l }
}

/// Model-space rest rotation of a bone: local +Y runs from head to tail, `roll` turns about it.
/// Roll 0 is the shortest rotation from model +Y, which is what Blender's edit bones do.
pub fn rest_rotation(head: V3, tail: V3, roll: f32) -> Quat {
    let d = (tail - head).norm();
    if d == V3::splat(0.0) { return Quat::ID; }
    Quat::axis_angle(d, roll) * from_y(d)
}

/// The roll that turns a bone's local +Z as close as possible to `z` (Blender's align_roll).
pub fn align_roll(head: V3, tail: V3, z: V3) -> f32 {
    let d = (tail - head).norm();
    let cur = rest_rotation(head, tail, 0.0).rot(v3(0.0, 0.0, 1.0));
    let want = (z - d * z.dot(d)).norm();
    cur.cross(want).dot(d).atan2(cur.dot(want))
}

/// A rotation in model axes: Rz(yaw) * Rx(pitch) * Ry(roll).
pub fn ypr(yaw: f32, pitch: f32, roll: f32) -> Quat {
    Quat::axis_angle(v3(0.0, 0.0, 1.0), yaw) * Quat::axis_angle(v3(1.0, 0.0, 0.0), pitch) * Quat::axis_angle(v3(0.0, 1.0, 0.0), roll)
}

/// Inverse of `ypr` as [yaw, pitch, roll]; of the two solutions, the one with the smallest total angle.
pub fn to_ypr(q: Quat) -> [f32; 3] {
    use std::f32::consts::PI;
    let q = q.norm();
    let (x, y) = (q.rot(v3(1.0, 0.0, 0.0)), q.rot(v3(0.0, 1.0, 0.0)));
    let cp = y.x.hypot(y.y);
    // at the poles only yaw +- roll is defined: put it all in yaw
    let yaw = if cp < 1e-6 { x.y.atan2(x.x) } else { (-y.x).atan2(y.y) };
    let pitch = y.z.atan2(cp);
    // roll is what is left after yaw and pitch: near a pole that absorbs the error in yaw
    let left = (ypr(yaw, pitch, 0.0).conj() * q).rot(v3(1.0, 0.0, 0.0));
    let a = [yaw, pitch, (-left.z).atan2(left.x)];
    let turn = |v: f32| if v > 0.0 { v - PI } else { v + PI };
    let b = [turn(a[0]), if a[1] > 0.0 { PI - a[1] } else { -PI - a[1] }, turn(a[2])];
    let size = |v: [f32; 3]| v[0].abs() + v[1].abs() + v[2].abs();
    if size(b) < size(a) { b } else { a }
}

/// A bone tree with a rest pose and inverse bind matrices.
#[derive(Clone, Debug)]
pub struct Skeleton {
    bones: Vec<Bone>,
    /// parents before children
    order: Vec<usize>,
    inv_bind: Vec<M4>,
}

impl Skeleton {
    /// Any order; names must be unique and the parents must form a forest. Inverse binds come from the rest pose.
    pub fn new(mut bones: Vec<Bone>) -> Res<Skeleton> {
        let n = bones.len();
        if n > MAX_BONES { bail!("skeleton has {n} bones; the limit is {MAX_BONES}"); }
        let mut names = std::collections::HashSet::new();
        let mut depth = vec![0; n];
        for (i, b) in bones.iter().enumerate() {
            if !names.insert(b.name.as_str()) { bail!("two bones are named {:?}; bone names must be unique", b.name); }
            let v = [b.rest.t, b.rest.s, b.tail, v3(b.rest.r.x, b.rest.r.y, b.rest.r.z), v3(b.rest.r.w, 0.0, 0.0)];
            if v.iter().any(|v| !v.finite()) { bail!("bone {:?} has a non-finite rest transform or tail", b.name); }
            let mut p = b.parent;
            while let Some(j) = p {
                if j >= n { bail!("bone {:?} has parent index {j}, but there are {n} bones", b.name); }
                depth[i] += 1;
                if depth[i] > n { bail!("bone {:?} is its own ancestor: break the parent cycle", b.name); }
                p = bones[j].parent;
            }
        }
        let mut order: Vec<usize> = (0..n).collect();
        order.sort_by_key(|&i| depth[i]);
        for b in &mut bones { b.rest.r = b.rest.r.norm(); }
        let mut kids = vec![(V3::splat(0.0), 0u32); n];
        for b in &bones { if let Some(p) = b.parent { kids[p].0 += b.rest.t; kids[p].1 += 1; } }
        for &i in &order {
            if bones[i].tail != V3::splat(0.0) { continue; }
            let (sum, k) = kids[i];
            let avg = sum / k.max(1) as f32;
            bones[i].tail = if avg.len() > 1e-6 {
                avg
            } else {
                let len = bones[i].parent.map_or(0.1, |p| bones[p].tail.len());
                v3(0.0, len, 0.0)
            };
        }
        let mut s = Skeleton { bones, order, inv_bind: vec![] };
        s.inv_bind = s.fk(&s.rest_pose()).iter().map(M4::inv).collect();
        if let Some(i) = s.inv_bind.iter().position(|m| m.0.iter().flatten().any(|v| !v.is_finite())) {
            bail!("bone {:?} has a zero scale in its rest chain; scales must be non-zero", s.bones[i].name);
        }
        Ok(s)
    }

    /// Build from head/tail/roll statements; a parent may be listed after its child.
    pub fn from_defs(defs: &[BoneDef]) -> Res<Skeleton> {
        if defs.len() > MAX_BONES { bail!("skeleton has {} bones; the limit is {MAX_BONES}", defs.len()); }
        let find = |n: &str| defs.iter().position(|d| d.name == n);
        let rot: Vec<Quat> = defs.iter().map(|d| rest_rotation(d.head, d.tail, d.roll)).collect();
        let mut bones = Vec::with_capacity(defs.len());
        for (i, d) in defs.iter().enumerate() {
            let len = (d.tail - d.head).len();
            if !(len > 1e-6 && len.is_finite()) { bail!("bone {:?}: head {:?} and tail {:?} must be finite and apart", d.name, d.head, d.tail); }
            let parent = match &d.parent {
                None => None,
                Some(p) => match find(p) {
                    Some(j) => Some(j),
                    None => bail!("bone {:?} names parent {p:?}, which is not a bone", d.name),
                },
            };
            let (pr, ph) = parent.map_or((Quat::ID, V3::splat(0.0)), |p| (rot[p], defs[p].head));
            let rest = Xf { t: pr.conj().rot(d.head - ph), r: pr.conj() * rot[i], s: V3::splat(1.0) };
            bones.push(Bone { name: d.name.clone(), parent, rest, tail: v3(0.0, len, 0.0), deform: d.deform });
        }
        Skeleton::new(bones)
    }

    /// Append one bone to an existing (e.g. imported) skeleton; returns its index. Keeps the other inverse binds; the new one
    /// shares its parent's bind space, so vertices given to it sit where the parent would put them.
    pub fn add(&mut self, d: &BoneDef) -> Res<usize> {
        let parent = match &d.parent { Some(p) => Some(self.find(p)?), None => None };
        let len = (d.tail - d.head).len();
        if !(len > 1e-6 && len.is_finite()) { bail!("bone {:?}: head and tail must be finite and apart", d.name); }
        let world = self.fk(&self.rest_pose());
        let pw = parent.map_or(M4::ID, |p| world[p]);
        let want = M4::trs(d.head, rest_rotation(d.head, d.tail, d.roll), V3::splat(1.0));
        let (t, r, s) = (pw.inv() * want).decompose();
        let mut bones = self.bones.clone();
        bones.push(Bone { name: d.name.clone(), parent, rest: Xf { t, r, s }, tail: v3(0.0, len / s.y.abs(), 0.0), deform: d.deform });
        let mut next = Skeleton::new(bones)?;
        let n = self.bones.len();
        next.inv_bind[..n].copy_from_slice(&self.inv_bind);
        // a file's mesh may be in other units than its skeleton: take that factor over from the parent (or the first root)
        if let Some(a) = parent.or_else(|| self.order.first().copied()) { next.inv_bind[n] = next.fk(&next.rest_pose())[n].inv() * world[a] * self.inv_bind[a]; }
        *self = next;
        Ok(self.bones.len() - 1)
    }

    /// The bones, in the order given to the constructor.
    pub fn bones(&self) -> &[Bone] { &self.bones }
    /// Number of bones.
    pub fn len(&self) -> usize { self.bones.len() }
    /// True without bones.
    pub fn is_empty(&self) -> bool { self.bones.is_empty() }
    /// Bone indices with parents before children.
    pub fn order(&self) -> &[usize] { &self.order }
    /// Bone index by name; the error lists the names there are.
    pub fn find(&self, name: &str) -> Res<usize> {
        match self.bones.iter().position(|b| b.name == name) {
            Some(i) => Ok(i),
            None => bail!("no bone {name:?}; the skeleton has: {}", self.bones.iter().take(64).map(|b| b.name.as_str()).collect::<Vec<_>>().join(", ")),
        }
    }
    /// Model-to-bone matrices at bind time.
    pub fn inverse_binds(&self) -> &[M4] { &self.inv_bind }
    /// Replace the inverse binds with a file's own.
    pub fn set_inverse_binds(&mut self, m: Vec<M4>) -> Res<()> {
        if m.len() != self.len() { bail!("{} inverse bind matrices for {} bones", m.len(), self.len()); }
        if m.iter().any(|m| m.0.iter().flatten().any(|v| !v.is_finite())) { bail!("an inverse bind matrix is not finite"); }
        self.inv_bind = m;
        Ok(())
    }
    /// Every bone at rest.
    pub fn rest_pose(&self) -> Pose { self.bones.iter().map(|b| b.rest).collect() }
    /// Model-space matrix of every bone. A pose shorter than the skeleton is filled from the rest pose.
    pub fn fk(&self, pose: &[Xf]) -> Vec<M4> {
        let mut w = vec![M4::ID; self.len()];
        for &i in &self.order {
            let local = pose.get(i).unwrap_or(&self.bones[i].rest).m4();
            w[i] = self.bones[i].parent.map_or(local, |p| w[p] * local);
        }
        w
    }
    /// Skinning matrices of a pose (bone matrix times inverse bind), for `Influences::skin`.
    pub fn matrices(&self, pose: &[Xf]) -> Vec<M4> { self.fk(pose).iter().zip(&self.inv_bind).map(|(&w, &b)| w * b).collect() }
    /// Model-space joint position of bone `b`, given `fk` output.
    pub fn head(&self, world: &[M4], b: usize) -> V3 { world[b].point(V3::splat(0.0)) }
    /// Model-space tip of bone `b`, given `fk` output.
    pub fn tail(&self, world: &[M4], b: usize) -> V3 { world[b].point(self.bones[b].tail) }
    /// Set bone `b` so that its model-space matrix becomes `m`; children follow.
    pub fn set_global(&self, pose: &mut [Xf], b: usize, m: M4) -> Res<()> {
        if b >= self.len() || pose.len() != self.len() { bail!("set_global: bone {b} and a pose of {} bones for a skeleton of {}", pose.len(), self.len()); }
        let p = self.bones[b].parent.map_or(M4::ID, |p| self.fk(pose)[p]);
        let (t, r, s) = (p.inv() * m).decompose();
        if !(t.finite() && s.finite() && r.dot(r).is_finite() && s.x != 0.0 && s.y != 0.0 && s.z != 0.0) { bail!("set_global: bone {:?} cannot take this matrix; it, or its parent, is not finite or has a zero scale", self.bones[b].name); }
        pose[b] = Xf { t, r, s };
        Ok(())
    }

    /// Move the whole rig and its clips by a rotation, uniform scale and translation (another up axis or unit).
    /// Bone scales stay as they were; transform the mesh by the same `m`.
    pub fn transform(&mut self, clips: &mut [Clip], m: M4) -> Res<()> {
        let (t, q, s) = m.decompose();
        let k = s.y;
        let same = M4::trs(t, q, s).0.iter().flatten().zip(m.0.iter().flatten()).all(|(a, b)| (a - b).abs() <= 1e-4 * (k + b.abs()));
        if !(k > 0.0 && (s - V3::splat(k)).len() < 1e-4 * k && t.finite() && same) { bail!("transform needs a rotation, a positive uniform scale and a translation (no shear); got scale {s:?}, offset {t:?}"); }
        let grow = M4::trs(V3::splat(0.0), Quat::ID, V3::splat(k));
        let back = m.inv();
        for ib in &mut self.inv_bind { *ib = grow * *ib * back; }
        for b in &mut self.bones {
            b.tail = b.tail * k;
            if b.parent.is_some() { b.rest.t = b.rest.t * k; } else { b.rest.t = m.point(b.rest.t); b.rest.r = q * b.rest.r; }
        }
        for track in clips.iter_mut().flat_map(|c| &mut c.tracks) {
            let Some(b) = self.bones.get(track.bone) else { continue };
            if b.parent.is_some() {
                for t in &mut track.t.values { *t = *t * k; }
            } else {
                for t in &mut track.t.values { *t = m.point(*t); }
                for r in &mut track.r.values { *r = q * *r; }
            }
        }
        Ok(())
    }
}
