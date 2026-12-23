//! Vertex weights (up to four bones each) and linear-blend skinning.
use crate::{Skeleton, MAX_BONES};
use base::{bail, par, v3, Dom, Mesh, Res, M4, V3};
use bvh::Bvh;

/// Up to four bone weights per vertex. Weights sum to 1; all zero means the vertex follows no bone and stays put.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Influences {
    /// bone indices, one set per vertex
    pub joints: Vec<[u32; 4]>,
    /// matching weights, strongest first
    pub weights: Vec<[f32; 4]>,
}

/// the strongest four, strongest first; an equal later one does not displace an earlier one
#[derive(Clone, Copy, Default)]
struct Top { j: [u32; 4], w: [f32; 4] }
impl Top {
    fn push(&mut self, joint: u32, w: f32) {
        let Some(at) = self.w.iter().position(|&x| w > x) else { return };
        self.j[at..].rotate_right(1);
        self.w[at..].rotate_right(1);
        (self.j[at], self.w[at]) = (joint, w);
    }
    /// keep `max`, drop what is under a thousandth, normalise
    fn finish(mut self, max: usize) -> ([u32; 4], [f32; 4]) {
        let sum: f32 = self.w[..max].iter().sum();
        for k in 0..4 { if k >= max || self.w[k] <= 1e-3 * sum { (self.j[k], self.w[k]) = (0, 0.0); } }
        let sum: f32 = self.w.iter().sum();
        if sum > 0.0 { for w in &mut self.w { *w /= sum; } }
        (self.j, self.w)
    }
}

fn max_ok(max: usize) -> Res<()> {
    if !(1..=4).contains(&max) { bail!("max influences must be 1 to 4 (glTF's JOINTS_0), got {max}"); }
    Ok(())
}

impl Influences {
    fn fill(n: usize, f: impl Fn(usize) -> ([u32; 4], [f32; 4]) + Sync) -> Influences {
        let v = par::fill(n, 1024, f);
        Influences { joints: v.iter().map(|x| x.0).collect(), weights: v.iter().map(|x| x.1).collect() }
    }
    /// Vertices covered.
    pub fn len(&self) -> usize { self.joints.len() }
    /// True without vertices.
    pub fn is_empty(&self) -> bool { self.joints.is_empty() }

    /// From a script's own table: `dense[v * bones + b]` is the weight of bone b on vertex v. Keeps the `max` strongest.
    pub fn from_dense(dense: &[f32], bones: usize, max: usize) -> Res<Influences> {
        max_ok(max)?;
        if bones == 0 || bones > MAX_BONES || dense.len() % bones != 0 { bail!("a weight table of {} values does not divide into {bones} bones", dense.len()); }
        if let Some(i) = dense.iter().position(|w| !(*w >= 0.0 && w.is_finite())) { bail!("weight of vertex {}, bone {} is {}; weights must be finite and not negative", i / bones, i % bones, dense[i]); }
        Ok(Influences::fill(dense.len() / bones, |v| {
            let mut top = Top::default();
            for (b, &w) in dense[v * bones..][..bones].iter().enumerate() { top.push(b as u32, w); }
            top.finish(max)
        }))
    }

    /// Automatic weights from the distance to each deforming bone's head-tail segment at bind time (mesh space, so a file's
    /// inverse binds count); higher `power` (about 4) gives tighter joints. Keeps the `max` strongest.
    pub fn by_distance(skel: &Skeleton, pos: &[V3], max: usize, power: f32) -> Res<Influences> {
        max_ok(max)?;
        if !(power > 0.0 && power.is_finite()) { bail!("power must be positive, got {power}"); }
        let mut seg = vec![];
        for (i, b) in skel.bones().iter().enumerate().filter(|(_, b)| b.deform) {
            let bind = skel.inverse_binds()[i].inv();
            let (head, tail) = (bind.point(v3(0.0, 0.0, 0.0)), bind.point(b.tail));
            if !(head.finite() && tail.finite()) { bail!("bone {:?} has a singular inverse bind matrix", b.name); }
            seg.push((i as u32, head, tail - head));
        }
        if seg.is_empty() { bail!("no deforming bone to weight against"); }
        if let Some(i) = pos.iter().position(|p| !p.finite()) { bail!("vertex {i} is not finite"); }
        Ok(Influences::fill(pos.len(), |v| {
            let p = pos[v];
            let mut top = Top::default();
            for &(j, a, d) in &seg {
                let t = ((p - a).dot(d) / d.len2().max(1e-20)).clamp(0.0, 1.0);
                top.push(j, 1.0 / ((p - a - d * t).len() + 1e-5));
            }
            let near = top.w[0];
            for w in &mut top.w { if *w > 0.0 { *w = (*w / near).powf(power); } }
            top.finish(max)
        }))
    }

    /// Copy weights from the nearest point of a skinned `src` mesh, blended across that triangle.
    /// Joint numbers are `src`'s: use `remap` if the target skeleton differs.
    pub fn transfer(src: &Mesh, pos: &[V3]) -> Res<Influences> {
        src.check()?;
        if src.tri.is_empty() { bail!("weight transfer needs a source mesh with triangles"); }
        let from = Influences::from_mesh(src)?;
        if let Some(i) = pos.iter().position(|p| !p.finite()) { bail!("target vertex {i} is not finite"); }
        let tree = Bvh::new(&src.pos, &src.tri);
        Ok(Influences::fill(pos.len(), |v| {
            let Some(near) = tree.nearest(pos[v], f32::INFINITY) else { return ([0; 4], [0.0; 4]) };
            let mut sum = [(0u32, 0.0f32); 12];
            let mut n = 0;
            for (&i, b) in src.tri[near.tri as usize].iter().zip([1.0 - near.u - near.v, near.u, near.v]) {
                for k in 0..4 {
                    let (j, w) = (from.joints[i as usize][k], from.weights[i as usize][k] * b.max(0.0));
                    if w <= 0.0 { continue; }
                    match sum[..n].iter_mut().find(|e| e.0 == j) {
                        Some(e) => e.1 += w,
                        None => { sum[n] = (j, w); n += 1; }
                    }
                }
            }
            sum[..n].sort_by_key(|e| e.0);
            let mut top = Top::default();
            for &(j, w) in &sum[..n] { top.push(j, w); }
            top.finish(4)
        }))
    }

    /// Renumber joints from skeleton `from` to skeleton `to`, matching bones by name.
    pub fn remap(&mut self, from: &Skeleton, to: &Skeleton) -> Res<()> {
        let map: Vec<Option<usize>> = from.bones().iter().map(|b| to.find(&b.name).ok()).collect();
        let mut joints = self.joints.clone();
        for (v, (j, w)) in joints.iter_mut().zip(&self.weights).enumerate() {
            for k in 0..4 {
                if w[k] <= 0.0 { j[k] = 0; continue; }
                let Some(b) = from.bones().get(j[k] as usize) else { bail!("vertex {v} uses joint {}, the source skeleton has {}", j[k], from.len()) };
                let Some(new) = map[j[k] as usize] else { bail!("the target skeleton has no bone {:?}, which vertex {v} needs", b.name) };
                j[k] = new as u32;
            }
        }
        self.joints = joints;
        Ok(())
    }

    /// Read the "joints" and "weights" vertex attributes.
    pub fn from_mesh(m: &Mesh) -> Res<Influences> {
        let get = |name: &str| match m.attr(name) {
            Some(a) if a.dom == Dom::Vert && a.n == 4 && a.data.len() == m.pos.len() * 4 => Ok(a.data.as_chunks::<4>().0),
            _ => bail!("the mesh needs a per-vertex attribute {name:?} with 4 values"),
        };
        let (j, w) = (get("joints")?, get("weights")?);
        for (v, (j, w)) in j.iter().zip(w).enumerate() {
            let ok = j.iter().all(|&j| j >= 0.0 && j < MAX_BONES as f32 && j.fract() == 0.0) && w.iter().all(|&w| w >= 0.0 && w.is_finite());
            if !ok { bail!("vertex {v} has joints {j:?} and weights {w:?}; joints must be whole bone numbers, weights finite and not negative"); }
        }
        Ok(Influences { joints: j.iter().map(|j| j.map(|j| j as u32)).collect(), weights: w.to_vec() })
    }
    /// Store as the "joints" and "weights" vertex attributes.
    pub fn write(&self, m: &mut Mesh) -> Res<()> {
        if self.len() != m.pos.len() || self.weights.len() != self.len() { bail!("weights for {} vertices on a mesh of {}", self.len(), m.pos.len()); }
        m.set("joints", Dom::Vert, 4, self.joints.iter().flatten().map(|&j| j as f32).collect());
        m.set("weights", Dom::Vert, 4, self.weights.iter().flatten().copied().collect());
        Ok(())
    }

    fn blend(&self, mats: &[M4], v: &[V3], f: impl Fn(&M4, V3) -> V3 + Sync) -> Res<Vec<V3>> {
        if self.len() != v.len() || self.weights.len() != v.len() { bail!("weights for {} vertices, {} to skin", self.len(), v.len()); }
        let bad = self.joints.iter().zip(&self.weights).position(|(j, w)| (0..4).any(|k| w[k] != 0.0 && j[k] as usize >= mats.len()));
        if let Some(i) = bad { bail!("vertex {i} uses joint {:?}, but there are {} bones", self.joints[i], mats.len()); }
        let mut out = v.to_vec();
        par::chunks(&mut out, 4096, |c, out| {
            for (k, o) in out.iter_mut().enumerate() {
                let i = c * 4096 + k;
                let (j, w) = (&self.joints[i], &self.weights[i]);
                let (mut sum, mut total) = (v3(0.0, 0.0, 0.0), 0.0);
                for s in 0..4 {
                    if w[s] != 0.0 { sum += f(&mats[j[s] as usize], v[i]) * w[s]; total += w[s]; }
                }
                if total > 0.0 { *o = sum / total; }
            }
        });
        Ok(out)
    }
    /// Deformed positions; `mats` comes from `Skeleton::matrices`.
    pub fn skin(&self, mats: &[M4], pos: &[V3]) -> Res<Vec<V3>> { self.blend(mats, pos, M4::point) }
    /// Deformed unit normals (one per vertex).
    pub fn skin_normals(&self, mats: &[M4], normals: &[V3]) -> Res<Vec<V3>> {
        let cof: Vec<M4> = mats.iter()
            .map(|m| {
                let mut o = M4::ID;
                for (c, axis) in [v3(1.0, 0.0, 0.0), v3(0.0, 1.0, 0.0), v3(0.0, 0.0, 1.0)].into_iter().enumerate() {
                    let n = m.normal(axis);
                    o.0[c] = [n.x, n.y, n.z, 0.0];
                }
                // the cofactor grows with the square of the scale: undo that, or a large bone would outvote its neighbours
                let det = m.dir(v3(1.0, 0.0, 0.0)).dot(m.dir(v3(0.0, 1.0, 0.0)).cross(m.dir(v3(0.0, 0.0, 1.0)))).abs();
                if det > 1e-30 {
                    let k = det.cbrt().powi(-2);
                    o.0.iter_mut().take(3).flatten().for_each(|v| *v *= k);
                }
                o
            })
            .collect();
        let mut out = self.blend(&cof, normals, M4::dir)?;
        for n in &mut out { *n = n.norm(); }
        Ok(out)
    }
}
