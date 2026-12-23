use crate::{Pose, Skeleton, Xf};
use base::{bail, par, Quat, Res, V3};

/// Most frames a sampled or authored clip may have.
pub const MAX_FRAMES: usize = 1 << 18;
/// frames times animated bones: about 300 MB of keys
const MAX_KEYS: usize = 1 << 23;

/// What a channel can hold: how to interpolate it and how far two values are apart.
pub(crate) trait Value: Copy + Default {
    fn mix(a: Self, b: Self, t: f32) -> Self;
    /// metres for vectors, radians for rotations
    fn diff(a: Self, b: Self) -> f32;
    fn is_finite(self) -> bool;
}
impl Value for V3 {
    fn mix(a: V3, b: V3, t: f32) -> V3 { a + (b - a) * t }
    fn diff(a: V3, b: V3) -> f32 { (a - b).len() }
    fn is_finite(self) -> bool { self.finite() }
}
impl Value for Quat {
    fn mix(a: Quat, b: Quat, t: f32) -> Quat { a.slerp(b, t) }
    fn diff(a: Quat, b: Quat) -> f32 {
        // from the chord, not acos(dot): that loses all precision for small angles
        let s = 1f32.copysign(a.dot(b));
        let d = [a.x - s * b.x, a.y - s * b.y, a.z - s * b.z, a.w - s * b.w];
        4.0 * (d.iter().map(|v| v * v).sum::<f32>().sqrt() * 0.5).min(1.0).asin()
    }
    fn is_finite(self) -> bool { [self.x, self.y, self.z, self.w].iter().all(|v| v.is_finite()) }
}

/// Keys of one property: `values[i]` at `times[i]` (rising). `step` holds each value instead of interpolating.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Channel<T> {
    /// seconds, strictly rising
    pub times: Vec<f32>,
    /// one per time
    pub values: Vec<T>,
    /// glTF STEP instead of LINEAR
    pub step: bool,
}

#[allow(private_bounds)]
impl<T: Value> Channel<T> {
    fn keys(&self) -> usize { self.times.len().min(self.values.len()) }
    /// The value at `time`, held at both ends; None without keys.
    pub fn at(&self, time: f32) -> Option<T> {
        let n = self.keys();
        if n == 0 { return None; }
        let i = self.times[..n].partition_point(|&t| t <= time);
        if i == 0 { return Some(self.values[0]); }
        if i == n || self.step { return Some(self.values[i - 1]); }
        let (a, b) = (self.times[i - 1], self.times[i]);
        Some(T::mix(self.values[i - 1], self.values[i], (time - a) / (b - a)))
    }
    fn check(&self, what: &str) -> Res<()> {
        if self.times.len() != self.values.len() { bail!("{what}: {} times for {} values", self.times.len(), self.values.len()); }
        if self.times.len() > MAX_FRAMES + 1 { bail!("{what}: {} keys; the limit is {}", self.times.len(), MAX_FRAMES + 1); }
        if self.times.iter().any(|t| !t.is_finite()) || self.times.windows(2).any(|w| w[1] <= w[0]) { bail!("{what}: key times must be finite and strictly rising"); }
        if self.values.iter().any(|v| !v.is_finite()) { bail!("{what}: a key value is not finite"); }
        Ok(())
    }
    fn map_times(&self, times: &[f32]) -> Channel<T> {
        if self.keys() == 0 { return Channel::default(); }
        // a STEP key is meant for its frame even when the new time rounds to just before it
        let late = if self.step { 1e-5 } else { 0.0 };
        Channel { times: times.to_vec(), values: times.iter().filter_map(|&t| self.at(t + late)).collect(), step: self.step }
    }
    fn trim(&self, a: f32, b: f32) -> Channel<T> {
        if self.keys() == 0 { return Channel::default(); }
        let eps = 1e-5;
        let mut times = vec![a];
        times.extend(self.times.iter().copied().filter(|&t| t > a + eps && t < b - eps));
        times.push(b);
        let mut c = self.map_times(&times);
        for t in &mut c.times { *t -= a; }
        c
    }
    /// drop keys that interpolation gives back within `tol`; the first and last stay, so the length does not change
    fn reduce(&mut self, tol: f32) {
        let n = self.keys();
        if n <= 2 { return; }
        let tol = tol.max(0.0); // NaN would drop everything
        let mut keep = vec![false; n];
        (keep[0], keep[n - 1]) = (true, true);
        if self.step {
            // against the key that will be held, or a slow creep adds up unnoticed
            let mut held = 0;
            for i in 1..n - 1 {
                if T::diff(self.values[i], self.values[held]) > tol { (keep[i], held) = (true, i); }
            }
        } else {
            // fixed anchors bound the work: splitting one key off at a time would be quadratic in a long channel
            let mut stack: Vec<_> = (0..n - 1).step_by(1024).map(|i| (i, (i + 1024).min(n - 1))).collect();
            for &(i, _) in &stack { keep[i] = true; }
            while let Some((i, j)) = stack.pop() {
                let (mut worst, mut at) = (tol, 0);
                for k in i + 1..j {
                    let u = (self.times[k] - self.times[i]) / (self.times[j] - self.times[i]);
                    let e = T::diff(self.values[k], T::mix(self.values[i], self.values[j], u));
                    if e > worst { (worst, at) = (e, k); }
                }
                if at > 0 { keep[at] = true; stack.extend([(i, at), (at, j)]); }
            }
        }
        let mut k = keep.iter();
        self.times.retain(|_| *k.next().unwrap_or(&false));
        let mut k = keep.iter();
        self.values.retain(|_| *k.next().unwrap_or(&false));
    }
}

/// The three channels of one bone; an empty channel leaves the rest value.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Track {
    /// bone index in the skeleton
    pub bone: usize,
    /// translation keys
    pub t: Channel<V3>,
    /// rotation keys
    pub r: Channel<Quat>,
    /// scale keys
    pub s: Channel<V3>,
}

/// A named motion: parent-relative keys per bone, as glTF animations store them.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Clip {
    /// any name the project likes
    pub name: String,
    /// wraps in `sample`
    pub looping: bool,
    /// at most one per bone
    pub tracks: Vec<Track>,
}

/// One authored frame. Everything is a change from rest, in model axes, keyed by bone name.
#[derive(Clone, Debug, Default)]
pub struct Frame {
    /// rotation about the bone's head (see `ypr`); children inherit it
    pub rot: Vec<(String, Quat)>,
    /// offset of the bone's head in metres
    pub mov: Vec<(String, V3)>,
    /// scale along the bone's own axes (y = length)
    pub scale: Vec<(String, V3)>,
}

/// How far a clip's last keys are from its first: the worst bone of each kind.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Seam {
    /// radians
    pub angle: f32,
    /// metres
    pub dist: f32,
    /// difference of scale factors
    pub scale: f32,
    /// index of the worst bone
    pub bone: usize,
}
impl Seam {
    /// True when a loop would not visibly jump (1e-3 rad, 1 mm, 0.1 % scale).
    pub fn closed(&self) -> bool { self.angle <= 1e-3 && self.dist <= 1e-3 && self.scale <= 1e-3 }
}

/// Mix two poses of one skeleton: `w` = 0 gives `a`, 1 gives `b`.
pub fn blend(a: &[Xf], b: &[Xf], w: f32) -> Pose {
    a.iter().zip(b).map(|(a, b)| Xf { t: V3::mix(a.t, b.t, w), r: a.r.slerp(b.r, w), s: V3::mix(a.s, b.s, w) }).collect()
}

/// Keep only the listed clips, renamed: pairs of (new name, existing name).
pub fn keep_clips(clips: &[Clip], keep: &[(&str, &str)]) -> Res<Vec<Clip>> {
    keep.iter()
        .map(|&(new, old)| match clips.iter().find(|c| c.name == old) {
            Some(c) => Ok(Clip { name: new.into(), ..c.clone() }),
            None => bail!("no clip {old:?}; there are: {}", clips.iter().map(|c| c.name.as_str()).collect::<Vec<_>>().join(", ")),
        })
        .collect()
}

/// flip signs so neighbouring keys take the short way
pub(crate) fn continuous(q: &mut [Quat]) {
    for i in 1..q.len() {
        if q[i].dot(q[i - 1]) < 0.0 { q[i] = Quat { x: -q[i].x, y: -q[i].y, z: -q[i].z, w: -q[i].w }; }
    }
}

fn frames_for(seconds: f32, fps: f32) -> Res<usize> {
    let n = (seconds as f64 * fps as f64).round();
    if !(seconds > 0.0 && fps > 0.0 && n.is_finite()) { bail!("a clip needs positive seconds and fps, got {seconds} s at {fps} fps"); }
    if n > MAX_FRAMES as f64 { bail!("{seconds} s at {fps} fps is {n} frames; the limit is {MAX_FRAMES}"); }
    Ok((n as usize).max(1))
}

impl Clip {
    /// First and last key time over all channels.
    pub fn span(&self) -> (f32, f32) {
        let mut s = (f32::INFINITY, f32::NEG_INFINITY);
        for t in &self.tracks {
            for times in [&t.t.times, &t.r.times, &t.s.times] {
                if let (Some(&a), Some(&b)) = (times.first(), times.last()) { s = (s.0.min(a), s.1.max(b)); }
            }
        }
        if s.0 <= s.1 { s } else { (0.0, 0.0) }
    }
    /// Seconds from the first key to the last.
    pub fn duration(&self) -> f32 { let (a, b) = self.span(); b - a }

    /// Every distinct key time, rising.
    pub(crate) fn times(&self) -> Vec<f32> {
        let mut v: Vec<f32> = self.tracks.iter().flat_map(|t| t.t.times.iter().chain(&t.r.times).chain(&t.s.times)).copied().collect();
        v.sort_by(f32::total_cmp);
        v.dedup_by(|a, b| *a - *b < 1e-5);
        v
    }

    /// Call on clips from outside: bones in range, one track each, rising finite keys, matching lengths.
    pub fn check(&self, skel: &Skeleton) -> Res<()> {
        let mut seen = vec![false; skel.len()];
        for t in &self.tracks {
            let Some(b) = skel.bones().get(t.bone) else { bail!("clip {:?} animates bone {}, but the skeleton has {}", self.name, t.bone, skel.len()) };
            if std::mem::replace(&mut seen[t.bone], true) { bail!("clip {:?} has two tracks for bone {:?}; merge their channels into one", self.name, b.name); }
            let what = |k| format!("clip {:?}, bone {:?}, {k}", self.name, b.name);
            t.t.check(&what("translation"))?;
            t.r.check(&what("rotation"))?;
            t.s.check(&what("scale"))?;
        }
        Ok(())
    }

    /// The pose at `time`. A looping clip wraps outside its span, others hold their ends.
    pub fn sample(&self, skel: &Skeleton, mut time: f32) -> Pose {
        let (a, b) = self.span();
        if self.looping && b > a && !(a..=b).contains(&time) { time = a + (time - a).rem_euclid(b - a); }
        let mut p = skel.rest_pose();
        for t in &self.tracks {
            let Some(x) = p.get_mut(t.bone) else { continue };
            if let Some(v) = t.t.at(time) { x.t = v; }
            if let Some(v) = t.r.at(time) { x.r = v; }
            if let Some(v) = t.s.at(time) { x.s = v; }
        }
        p
    }

    /// Bake poses at `fps` (pose i at i / fps) - for results of IK, look-at or blending. Only channels that leave rest are kept.
    pub fn from_poses(skel: &Skeleton, name: &str, fps: f32, poses: &[Pose], looping: bool) -> Res<Clip> {
        if poses.is_empty() || poses.len() > MAX_FRAMES + 1 || !(fps > 0.0 && fps.is_finite()) { bail!("clip {name:?}: needs 1 to {MAX_FRAMES} poses and a positive fps"); }
        if let Some(p) = poses.iter().find(|p| p.len() != skel.len()) { bail!("clip {name:?}: a pose has {} bones, the skeleton {}", p.len(), skel.len()); }
        let times: Vec<f32> = (0..poses.len()).map(|i| i as f32 / fps).collect();
        fn channel<T: Value>(times: &[f32], poses: &[Pose], rest: T, get: impl Fn(&Pose) -> T) -> Channel<T> {
            if poses.iter().all(|p| T::diff(get(p), rest) <= 1e-6) { return Channel::default(); }
            Channel { times: times.to_vec(), values: poses.iter().map(get).collect(), step: false }
        }
        let mut tracks = vec![];
        for (i, b) in skel.bones().iter().enumerate() {
            let mut t = Track { bone: i, t: channel(&times, poses, b.rest.t, |p| p[i].t), r: channel(&times, poses, b.rest.r, |p| p[i].r), s: channel(&times, poses, b.rest.s, |p| p[i].s) };
            continuous(&mut t.r.values);
            if !(t.t.times.is_empty() && t.r.times.is_empty() && t.s.times.is_empty()) { tracks.push(t); }
        }
        let c = Clip { name: name.into(), looping, tracks };
        c.check(skel)?;
        Ok(c)
    }

    /// Author a clip: `f(u)` is called for u = 0, 1/n, .. 1 with n = round(seconds * fps), in order.
    /// A looping clip whose ends differ is an error that names the bone.
    pub fn from_frames(skel: &Skeleton, name: &str, seconds: f32, fps: f32, looping: bool, mut f: impl FnMut(f32) -> Res<Frame>) -> Res<Clip> {
        let n = frames_for(seconds, fps)?;
        // the whole number of steps fills `seconds` exactly
        let fps = n as f32 / seconds;
        if n.saturating_mul(skel.len()) > MAX_KEYS { bail!("clip {name:?}: {n} frames of {} bones is too much; lower fps or seconds", skel.len()); }
        let world = skel.fk(&skel.rest_pose());
        let rot: Vec<Quat> = world.iter().map(|m| m.decompose().1).collect();
        let parent_rot = |i: usize| skel.bones()[i].parent.map_or(Quat::ID, |p| rot[p]);
        let parent_world = |i: usize| skel.bones()[i].parent.map(|p| world[p]);
        let mut slot = vec![usize::MAX; skel.len()];
        let mut tracks: Vec<Track> = vec![];
        let mut index = std::collections::HashMap::new();
        for (i, b) in skel.bones().iter().enumerate() { index.insert(b.name.as_str(), i); }
        for k in 0..=n {
            let frame = f(k as f32 / n as f32)?;
            let mut track = |name: &str| -> Res<(usize, usize)> {
                let i = match index.get(name) { Some(&i) => i, None => skel.find(name)? };
                if slot[i] == usize::MAX { slot[i] = tracks.len(); tracks.push(Track { bone: i, ..Default::default() }); }
                Ok((i, slot[i]))
            };
            // a bone named in some frames only is at rest in the others
            fn key<T: Value>(c: &mut Channel<T>, frame: usize, fps: f32, rest: T, v: T) {
                while c.values.len() < frame { c.times.push(c.values.len() as f32 / fps); c.values.push(rest); }
                if c.values.len() > frame { c.values[frame] = v; } else { c.times.push(frame as f32 / fps); c.values.push(v); }
            }
            let mut put = Vec::with_capacity(frame.rot.len());
            for (b, q) in &frame.rot {
                let (i, s) = track(b)?;
                let r = parent_rot(i).conj() * q.norm() * rot[i];
                put.push((s, i, Some(r.norm()), None, None));
            }
            for (b, d) in &frame.mov {
                let (i, s) = track(b)?;
                let local = parent_world(i).map_or(*d, |p| p.inv().dir(*d));
                put.push((s, i, None, Some(skel.bones()[i].rest.t + local), None));
            }
            for (b, v) in &frame.scale {
                let (i, s) = track(b)?;
                put.push((s, i, None, None, Some(skel.bones()[i].rest.s * *v)));
            }
            for (s, i, r, t, sc) in put {
                let rest = skel.bones()[i].rest;
                if let Some(v) = r { key(&mut tracks[s].r, k, fps, rest.r, v); }
                if let Some(v) = t { key(&mut tracks[s].t, k, fps, rest.t, v); }
                if let Some(v) = sc { key(&mut tracks[s].s, k, fps, rest.s, v); }
            }
        }
        for t in &mut tracks {
            let rest = skel.bones()[t.bone].rest;
            fn pad<T: Value>(c: &mut Channel<T>, len: usize, fps: f32, rest: T) {
                while !c.values.is_empty() && c.values.len() < len { c.times.push(c.values.len() as f32 / fps); c.values.push(rest); }
            }
            pad(&mut t.t, n + 1, fps, rest.t);
            pad(&mut t.r, n + 1, fps, rest.r);
            pad(&mut t.s, n + 1, fps, rest.s);
            continuous(&mut t.r.values);
        }
        tracks.sort_by_key(|t| t.bone);
        let c = Clip { name: name.into(), looping, tracks };
        c.check(skel)?;
        if looping {
            let s = c.seam();
            if !s.closed() {
                bail!("clip {name:?} does not loop: bone {:?} differs between u=0 and u=1 by {:.4} rad, {:.4} m, scale {:.4}; make f(0) equal f(1) or pass loop=False", skel.bones()[s.bone].name, s.angle, s.dist, s.scale);
            }
        }
        Ok(c)
    }

    /// The jump from the last key back to the first.
    pub fn seam(&self) -> Seam {
        fn gap<T: Value>(c: &Channel<T>) -> f32 {
            let n = c.keys();
            if n < 2 { 0.0 } else { T::diff(c.values[0], c.values[n - 1]) }
        }
        let mut s = Seam::default();
        let mut worst = 0.0;
        for t in &self.tracks {
            let (a, d, k) = (gap(&t.r), gap(&t.t), gap(&t.s));
            (s.angle, s.dist, s.scale) = (s.angle.max(a), s.dist.max(d), s.scale.max(k));
            if a.max(d).max(k) > worst { (worst, s.bone) = (a.max(d).max(k), t.bone); }
        }
        s
    }

    /// Append the first key again `dt` seconds after the end, so that the clip returns to its start.
    pub fn close_loop(&mut self, dt: f32) -> Res<()> {
        let last = self.span().1;
        let end = last + dt;
        if !(end > last && end.is_finite()) { bail!("close_loop needs a positive gap in seconds (one that changes a time of {last} s), got {dt}"); }
        fn add<T: Value>(c: &mut Channel<T>, end: f32) {
            if c.keys() > 0 { let v = c.values[0]; c.times.push(end); c.values.push(v); }
        }
        for t in &mut self.tracks {
            add(&mut t.t, end);
            add(&mut t.r, end);
            add(&mut t.s, end);
            continuous(&mut t.r.values);
        }
        self.looping = true;
        Ok(())
    }

    /// Evenly spaced keys at about `fps`, keeping the duration exactly; starts at time 0.
    pub fn resample(&self, fps: f32) -> Res<Clip> {
        let (a, b) = self.span();
        let n = if b > a { frames_for(b - a, fps)? } else { 0 };
        if n.saturating_mul(self.tracks.len()) > MAX_KEYS { bail!("clip {:?}: {n} frames of {} tracks is too much; lower fps", self.name, self.tracks.len()); }
        let at: Vec<f32> = (0..=n).map(|i| a + (b - a) * (i as f32 / n.max(1) as f32)).collect();
        let shift: Vec<f32> = at.iter().map(|t| t - a).collect();
        let tracks = self.tracks.iter()
            .map(|t| {
                let mut o = Track { bone: t.bone, t: t.t.map_times(&at), r: t.r.map_times(&at), s: t.s.map_times(&at) };
                for times in [&mut o.t.times, &mut o.r.times, &mut o.s.times] { if !times.is_empty() { times.clone_from(&shift); } }
                continuous(&mut o.r.values);
                o
            })
            .collect();
        Ok(Clip { name: self.name.clone(), looping: self.looping, tracks })
    }

    /// The part between `from` and `to` seconds, shifted to start at 0. The result does not loop.
    pub fn trim(&self, from: f32, to: f32) -> Res<Clip> {
        let (a, b) = self.span();
        if !(from < to && from >= a - 1e-4 && to <= b + 1e-4) { bail!("trim {from}..{to} s is outside clip {:?} ({a}..{b} s)", self.name); }
        let tracks = self.tracks.iter().map(|t| Track { bone: t.bone, t: t.t.trim(from, to), r: t.r.trim(from, to), s: t.s.trim(from, to) }).collect();
        Ok(Clip { name: self.name.clone(), looping: false, tracks })
    }

    /// Remove keys that interpolation reproduces within `angle` radians and `dist` metres (scale uses `dist` too).
    /// The first and last key of a channel stay, and in a long interpolated one every 1024th.
    pub fn reduce(&mut self, angle: f32, dist: f32) {
        par::chunks(&mut self.tracks, 1, |_, track| {
            for t in track {
                t.t.reduce(dist);
                t.r.reduce(angle);
                t.s.reduce(dist);
            }
        });
    }
}
