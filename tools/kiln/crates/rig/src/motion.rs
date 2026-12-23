//! Operations that need to know where bones are: root removal, ground speed, mirroring.
use crate::{clip::continuous, Channel, Clip, Skeleton, Track};
use base::{bail, Quat, Res, V3};

/// What `Clip::in_place` removed, from the first bone listed.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Travel {
    /// horizontal offset from the first frame to the last, model space
    pub travel: V3,
    /// largest horizontal distance from the first frame, m
    pub peak: f32,
}

/// Ground speed measured from the feet.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Stride {
    /// metres per second over the ground
    pub speed: f32,
    /// unit direction the body moves, model space
    pub dir: V3,
    /// share of foot samples on the ground
    pub planted: f32,
    /// metres covered in one clip duration
    pub length: f32,
}

fn unit_up(up: V3) -> Res<V3> {
    if !(up.finite() && up.len() > 1e-6) { bail!("up must be a non-zero direction, got {up:?}"); }
    Ok(up.norm())
}

fn track_of(clip: &mut Clip, bone: usize) -> &mut Track {
    let i = match clip.tracks.iter().position(|t| t.bone == bone) {
        Some(i) => i,
        None => { clip.tracks.push(Track { bone, ..Default::default() }); clip.tracks.len() - 1 }
    };
    &mut clip.tracks[i]
}

impl Clip {
    /// Hold the named bones over their first-frame spot: their horizontal motion (across `up`) is removed, vertical kept.
    pub fn in_place(&mut self, skel: &Skeleton, bones: &[&str], up: V3) -> Res<Travel> {
        let up = unit_up(up)?;
        self.check(skel)?;
        let ids = bones.iter().map(|b| skel.find(b)).collect::<Res<Vec<_>>>()?;
        let times = self.times();
        if times.len().saturating_mul(skel.len()) > 1 << 24 { bail!("clip {:?} has {} key times; resample it first", self.name, times.len()); }
        if times.is_empty() || ids.is_empty() { return Ok(Travel::default()); }
        let flat = |v: V3| v - up * v.dot(up);
        let path = |c: &Clip, b: usize| -> Vec<V3> { times.iter().map(|&t| skel.head(&skel.fk(&c.sample(skel, t)), b)).collect() };
        let first = path(self, ids[0]);
        let travel = Travel {
            travel: flat(first[first.len() - 1] - first[0]),
            peak: first.iter().map(|&p| flat(p - first[0]).len()).fold(0.0, f32::max),
        };
        // parents first, so that a listed child is measured after its parent stopped moving
        for &b in skel.order().iter().filter(|b| ids.contains(b)) {
            let mut start = None;
            let values: Vec<V3> = times.iter()
                .map(|&t| {
                    let pose = self.sample(skel, t);
                    let world = skel.fk(&pose);
                    let p = skel.head(&world, b);
                    let p = p - flat(p - *start.get_or_insert(p));
                    skel.bones()[b].parent.map_or(p, |q| world[q].inv().point(p))
                })
                .collect();
            track_of(self, b).t = Channel { times: times.clone(), values, step: false };
        }
        Ok(travel)
    }

    /// Speed over the ground, from how the planted `feet` slide. Works on in-place clips and on root motion (the net travel
    /// of the feet's common ancestor is added back).
    pub fn stride(&self, skel: &Skeleton, feet: &[&str], up: V3) -> Res<Stride> {
        let up = unit_up(up)?;
        self.check(skel)?;
        let ids = feet.iter().map(|b| skel.find(b)).collect::<Res<Vec<_>>>()?;
        let (a, b) = self.span();
        let dur = b - a;
        if !(dur > 0.0) || ids.is_empty() { bail!("stride needs at least one foot bone and a clip that lasts, got {} feet and {dur} s", ids.len()); }
        let n = (dur * 120.0).round().clamp(8.0, 2000.0) as usize;
        let dt = dur / n as f32;
        let rest = skel.fk(&skel.rest_pose());
        // the lower end of each foot bone is what touches the ground
        let tip: Vec<bool> = ids.iter().map(|&f| skel.tail(&rest, f).dot(up) < skel.head(&rest, f).dot(up)).collect();
        let mut pts = vec![Vec::with_capacity(n + 1); ids.len()];
        for i in 0..=n {
            let world = skel.fk(&self.sample(skel, a + dt * i as f32));
            for (k, &f) in ids.iter().enumerate() { pts[k].push(if tip[k] { skel.tail(&world, f) } else { skel.head(&world, f) }); }
        }
        // net body motion, not frame by frame: hips that sway in place must not count
        let up_chain = |b: usize| std::iter::successors(skel.bones()[b].parent, |&p| skel.bones()[p].parent);
        let body = up_chain(ids[0]).find(|&c| ids.iter().all(|&f| up_chain(f).any(|p| p == c)));
        let drift = body.map_or(V3::splat(0.0), |c| {
            let at = |t| skel.head(&skel.fk(&self.sample(skel, t)), c);
            (at(b) - at(a)) / dur
        });
        let mut vel = vec![];
        let mut planted = 0;
        for p in &pts {
            let (lo, hi) = p.iter().map(|p| p.dot(up)).fold((f32::INFINITY, f32::NEG_INFINITY), |(l, h), v| (l.min(v), h.max(v)));
            let floor = lo + 0.15 * (hi - lo) + 1e-4;
            planted += p[..n].iter().filter(|p| p.dot(up) <= floor).count();
            for i in 0..n {
                if p[i].dot(up) > floor || p[i + 1].dot(up) > floor { continue; }
                let v = drift - (p[i + 1] - p[i]) / dt;
                vel.push(v - up * v.dot(up));
            }
        }
        let dir = vel.iter().fold(V3::splat(0.0), |s, &v| s + v).norm();
        let mut along: Vec<f32> = vel.iter().map(|v| v.dot(dir)).collect();
        along.sort_by(f32::total_cmp);
        // the median ignores the frames where a foot is just landing or lifting
        let speed = along.get(along.len() / 2).copied().unwrap_or(0.0);
        // below a tenth of a millimetre a second it is rounding noise or jitter, with a random direction
        if !(speed > 1e-4) { bail!("clip {:?}: no foot slides along the ground; is this a walk, and are {feet:?} the feet?", self.name); }
        Ok(Stride { speed, dir, planted: planted as f32 / (n * ids.len()) as f32, length: speed * dur })
    }

    /// The left-right twin of a clip across the plane through the origin with this `normal` (usually +X).
    /// Partners are found by mirrored rest head and tail under the mirrored parent, so any naming works (bones lying on
    /// each other pair in the order they were listed); the rig itself must be symmetric.
    pub fn mirror(&self, skel: &Skeleton, normal: V3) -> Res<Clip> {
        let n = unit_up(normal)?;
        self.check(skel)?;
        let flip = |v: V3| v - n * (2.0 * v.dot(n));
        let turn = |q: Quat| {
            let v = -flip(base::v3(q.x, q.y, q.z));
            Quat { x: v.x, y: v.y, z: v.z, w: q.w }
        };
        let rest = skel.fk(&skel.rest_pose());
        let rot: Vec<Quat> = rest.iter().map(|m| m.decompose().1).collect();
        let ends: Vec<(V3, V3)> = (0..skel.len()).map(|b| (skel.head(&rest, b), skel.tail(&rest, b))).collect();
        let size = ends.iter().fold(0.0f32, |m, e| m.max(e.0.len()).max(e.1.len()));
        let near = |i: usize, (h, t): (V3, V3)| (ends[i].0 - h).len() + (ends[i].1 - t).len() <= 1e-3 * size + 1e-5;
        // parents first: a twin hangs under the parent's twin, and of bones lying on each other the k-th takes the k-th
        let parent = |b: usize| skel.bones()[b].parent;
        let mut twin = vec![None; skel.len()];
        for &b in skel.order() {
            let under = match parent(b) { Some(p) if twin[p].is_none() => continue, p => p.and_then(|p| twin[p]) };
            let k = (0..b).filter(|&i| parent(i) == parent(b) && near(i, ends[b])).count();
            let want = (flip(ends[b].0), flip(ends[b].1));
            twin[b] = (0..skel.len()).filter(|&i| parent(i) == under && near(i, want)).nth(k);
        }
        let partner = |b: usize| -> Res<usize> {
            match twin[b] {
                Some(i) => Ok(i),
                None => bail!("cannot mirror clip {:?}: bone {:?} or one of its parents has no mirror twin in the rest pose", self.name, skel.bones()[b].name),
            }
        };
        let mut tracks = vec![];
        for t in &self.tracks {
            let (p, b) = (t.bone, partner(t.bone)?);
            let (bp, bb) = (&skel.bones()[p], &skel.bones()[b]);
            let prot = |p: Option<usize>| p.map_or(Quat::ID, |p| rot[p]);
            let (from, to) = (prot(bp.parent), prot(bb.parent));
            let mut o = Track { bone: b, t: t.t.clone(), r: t.r.clone(), s: t.s.clone() };
            for q in &mut o.r.values { *q = (to.conj() * turn(from * *q * rot[p].conj()) * rot[b]).norm(); }
            continuous(&mut o.r.values);
            for v in &mut o.t.values {
                let model = bp.parent.map_or(*v - bp.rest.t, |q| rest[q].dir(*v - bp.rest.t));
                let model = flip(model);
                *v = bb.rest.t + bb.parent.map_or(model, |q| rest[q].inv().dir(model));
            }
            for v in &mut o.s.values { *v = bb.rest.s * base::v3(v.x / bp.rest.s.x, v.y / bp.rest.s.y, v.z / bp.rest.s.z); }
            tracks.push(o);
        }
        tracks.sort_by_key(|t| t.bone);
        Ok(Clip { name: self.name.clone(), looping: self.looping, tracks })
    }
}
