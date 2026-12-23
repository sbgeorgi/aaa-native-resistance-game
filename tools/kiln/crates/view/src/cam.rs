//! Cameras in glTF space (y up), free or framed around what is on the stage.
use crate::{look::closest, Stage};
use base::{bail, v3, Quat, Res, V3};

/// Where the picture is taken from.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Cam {
    pub eye: V3,
    pub target: V3,
    pub up: V3,
    /// vertical field of view; ignored when `ortho` is set
    pub fov_deg: f32,
    /// height of the picture in metres for a parallel projection
    pub ortho: Option<f32>,
}

/// Ready-made views. "Front" looks at the side that faces +z, turned by the caller's heading.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum View { Hero, Front, Back, Side, Top, /** the hero view, a third of the asset wide */ Close }
impl View {
    /// All views with their names.
    pub const ALL: [(&'static str, View); 6] = [("hero", View::Hero), ("front", View::Front), ("back", View::Back), ("side", View::Side), ("top", View::Top), ("close", View::Close)];
    /// By name.
    pub fn parse(s: &str) -> Res<View> { pick(s, "view", &Self::ALL) }
    /// Its name.
    pub fn name(self) -> &'static str { Self::ALL[self as usize].0 }
    /// heading (0 = in front, 90 = from the asset's left, +x) and height angle
    pub(crate) fn angles(self) -> (f32, f32) {
        match self { View::Hero => (35.0, 20.0), View::Front => (0.0, 6.0), View::Back => (215.0, 24.0), View::Side => (90.0, 6.0), View::Top => (0.0, 89.9), View::Close => (24.0, 16.0) }
    }
}
pub(crate) fn pick<T: Copy>(s: &str, what: &str, all: &[(&str, T)]) -> Res<T> {
    let names: Vec<&str> = all.iter().map(|a| a.0).collect();
    match all.iter().find(|a| a.0 == s) { Some(a) => Ok(a.1), None => bail!("unknown {what} {s:?}, did you mean {:?}? Allowed: {}", closest(s, &names), names.join(", ")) }
}

/// unit direction from the target to the eye
fn heading(yaw_deg: f32, pitch_deg: f32) -> V3 {
    let ((sy, cy), (sp, cp)) = (yaw_deg.to_radians().sin_cos(), pitch_deg.to_radians().sin_cos());
    v3(sy * cp, sp, cy * cp)
}
const FOV: f32 = 28.0;

impl Cam {
    /// A free perspective camera, y up.
    pub fn new(eye: V3, target: V3, fov_deg: f32) -> Cam { Cam { eye, target, up: v3(0.0, 1.0, 0.0), fov_deg, ortho: None } }

    /// Looks from `yaw_deg` around the asset (0 = from +z, 90 = from +x) and `pitch_deg` above it, as near as all `points` allow. `aspect` = width / height.
    pub fn fit(points: &[V3], yaw_deg: f32, pitch_deg: f32, fov_deg: f32, aspect: f32) -> Cam {
        let dir = heading(yaw_deg, pitch_deg.clamp(-89.9, 89.9));
        let c = Cam::new(dir, V3::splat(0.0), fov_deg);
        let (r, u, f) = c.axes();
        const ROOM: f32 = 1.12;
        let ty = (fov_deg.to_radians() * 0.5).tan() / ROOM;
        let tx = ty * aspect;
        // each frustum plane must have every point inside: the supports give the tightest pyramid
        let mut m = [f32::NEG_INFINITY; 4];
        let (mut near, mut far) = (f32::NEG_INFINITY, f32::INFINITY);
        for &p in points {
            let (x, y, z) = (p.dot(r), p.dot(u), -p.dot(f));
            for (m, v) in m.iter_mut().zip([x + z * tx, z * tx - x, y + z * ty, z * ty - y]) { *m = m.max(v); }
            (near, far) = (near.max(z), far.min(z));
        }
        if points.is_empty() { return Cam::new(dir * 3.0, V3::splat(0.0), fov_deg); }
        let (cx, cy) = ((m[0] - m[1]) * 0.5, (m[2] - m[3]) * 0.5);
        let z = ((m[0] + m[1]) * 0.5 / tx).max((m[2] + m[3]) * 0.5 / ty);
        // no closer to the nearest point than half the depth: else the near end of a long thin subject fills the picture
        let z = z.max(near + ((near - far) * 0.5).max(1e-5));
        let eye = r * cx + u * cy - f * z;
        Cam { eye, target: eye + f * (z - (near + far) * 0.5), ..c }
    }

    /// One of the ready-made views of a stage. `front_deg` turns "front" for assets that do not face +z.
    pub fn view(s: &Stage, v: View, front_deg: f32, aspect: f32) -> Cam {
        let (yaw, pitch) = v.angles();
        let whole = Cam::fit(s.points(), yaw + front_deg, pitch, FOV, aspect);
        if v != View::Close { return whole; }
        // aim at what the camera sees in the middle, or at the nearest vertex to it when that is a hole
        let (mid, _) = s.ball();
        let d = (mid - whole.eye).norm();
        let at = match s.bvh.hit(whole.eye, d, 0.0, f32::INFINITY) {
            Some(h) => whole.eye + d * h.t,
            None => s.points().iter().copied().min_by(|a, b| { let k = |p: V3| (p - whole.eye).cross(d).len2(); k(*a).total_cmp(&k(*b)) }).unwrap_or(mid),
        };
        let dist = (whole.target - whole.eye).len().max((at - whole.eye).len()) * 0.34;
        Cam::new(at - d * dist, at, FOV)
    }

    /// Right, up and forward unit vectors.
    pub fn axes(&self) -> (V3, V3, V3) {
        let f = (self.target - self.eye).norm();
        let f = if f.len2() == 0.0 { v3(0.0, 0.0, -1.0) } else { f };
        let r = f.cross(self.up).norm();
        let r = if r.len2() < 0.5 { f.cross(v3(0.0, 0.0, -1.0)).norm() } else { r };
        let r = if r.len2() < 0.5 { v3(1.0, 0.0, 0.0) } else { r };
        (r, r.cross(f), f)
    }
    /// The same camera moved round the vertical axis through its target.
    pub fn orbit(&self, deg: f32) -> Cam {
        let q = Quat::axis_angle(v3(0.0, 1.0, 0.0), deg.to_radians());
        Cam { eye: self.target + q.rot(self.eye - self.target), up: q.rot(self.up), ..*self }
    }
    /// radians about y from +z to where the camera stands; straight from above it is the bottom of the picture that counts
    pub(crate) fn yaw(&self) -> f32 {
        let (_, u, f) = self.axes();
        let h = if f.x.hypot(f.z) > 0.05 { -f } else { -u };
        h.x.atan2(h.z)
    }
    pub(crate) fn check(&self) -> Res<()> {
        if !(self.eye.finite() && self.target.finite() && self.up.finite()) { bail!("camera position is not finite: {self:?}"); }
        match self.ortho {
            Some(h) if !(h > 0.0 && h.is_finite()) => bail!("camera: the ortho height must be positive, not {h}"),
            None if !(self.fov_deg > 0.1 && self.fov_deg < 170.0) => bail!("camera: fov_deg must be between 0.1 and 170, not {}", self.fov_deg),
            _ => Ok(()),
        }
    }
}
