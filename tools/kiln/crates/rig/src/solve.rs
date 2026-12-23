//! Point bones at things: analytic two-bone IK and damped-track look-at. Both edit a pose; bake it with `Clip::from_poses`.
use crate::{Skeleton, Xf};
use base::{bail, v3, Quat, Res, M4, V3};

/// shortest rotation from direction a to direction b, accurate up to half a turn
fn arc(a: V3, b: V3) -> Quat {
    let c = a.cross(b);
    if c.len() < 1e-7 * a.len() * b.len() { return if a.dot(b) < 0.0 { Quat::axis_angle(a.norm().frame().0, std::f32::consts::PI) } else { Quat::ID }; }
    Quat::axis_angle(c, c.len().atan2(a.dot(b)))
}

/// rotate bone `b` (and so its children) by the model-space rotation `q` about its head
fn turn(skel: &Skeleton, pose: &mut [Xf], world: &[M4], b: usize, q: Quat) {
    let p = skel.bones()[b].parent.map_or(Quat::ID, |p| world[p].decompose().1);
    pose[b].r = (p.conj() * q * p * pose[b].r).norm();
}

fn check(skel: &Skeleton, pose: &[Xf], bone: usize, target: V3, weight: f32) -> Res<()> {
    if bone >= skel.len() || pose.len() != skel.len() { bail!("bone {bone} and a pose of {} bones for a skeleton of {}", pose.len(), skel.len()); }
    if !(target.finite() && weight.is_finite()) { bail!("target {target:?} and weight {weight} must be finite"); }
    Ok(())
}

/// Bend `lower` and its parent so that the tip of `lower` reaches `target` (model space). The middle joint bends towards
/// `pole` if given, else it keeps its side (a dead straight limb bends to the upper bone's local -Z).
/// `weight` 0..1 mixes with the input. Returns the distance still left to `target`.
pub fn two_bone_ik(skel: &Skeleton, pose: &mut [Xf], lower: usize, target: V3, pole: Option<V3>, weight: f32) -> Res<f32> {
    check(skel, pose, lower, target, weight)?;
    if let Some(p) = pole.filter(|p| !p.finite()) { bail!("pole is not finite: {p:?}"); }
    let Some(upper) = skel.bones()[lower].parent else { bail!("two-bone IK: {:?} has no parent bone", skel.bones()[lower].name) };
    let w = skel.fk(pose);
    let (a, b, c) = (skel.head(&w, upper), skel.head(&w, lower), skel.tail(&w, lower));
    let (l1, l2) = ((b - a).len(), (c - b).len());
    if !(l1 > 1e-6 && l2 > 1e-6) { bail!("two-bone IK: {:?} or its parent has zero length", skel.bones()[lower].name); }
    let dir = if (target - a).len() > 1e-6 { (target - a).norm() } else { (b - a).norm() };
    let d = (target - a).len().clamp((l1 - l2).abs().max(1e-6), l1 + l2);
    let across = |v: V3| v - dir * v.dot(dir);
    // without a pole the bend is carried along by the swing of the whole limb
    let swing = arc(c - a, dir);
    let side = [pole.map(|p| p - a), Some(swing.rot(b - a)), Some(swing.rot(-w[upper].dir(v3(0.0, 0.0, 1.0))))]
        .into_iter().flatten().map(across).find(|s| s.len() > 1e-4 * l1).map_or_else(|| dir.frame().0, V3::norm);
    let cos = ((l1 * l1 + d * d - l2 * l2) / (2.0 * l1 * d)).clamp(-1.0, 1.0);
    let knee = dir * cos + side * (1.0 - cos * cos).sqrt();
    let was = [pose[upper].r, pose[lower].r];

    // swing the upper bone, then twist it so that the hinge of the limb lands in the new plane
    let mut q = arc(b - a, knee);
    let hinge = (b - a).cross(c - b);
    if hinge.len() > 1e-4 * l1 * l2 {
        let (from, to) = (q.rot(hinge.norm()), side.cross(dir).norm());
        q = Quat::axis_angle(knee, from.cross(to).dot(knee).atan2(from.dot(to))) * q;
    }
    turn(skel, pose, &w, upper, q);
    let w = skel.fk(pose);
    let (b, c) = (skel.head(&w, lower), skel.tail(&w, lower));
    turn(skel, pose, &w, lower, arc(c - b, a + dir * d - b));

    let weight = weight.clamp(0.0, 1.0);
    if weight < 1.0 { for (i, was) in [upper, lower].into_iter().zip(was) { pose[i].r = was.slerp(pose[i].r, weight); } }
    Ok((skel.tail(&skel.fk(pose), lower) - target).len())
}

/// Damped track: swing `bone` by the shortest rotation so that its local `axis` (default: towards its tail) points at `target`.
pub fn look_at(skel: &Skeleton, pose: &mut [Xf], bone: usize, axis: Option<V3>, target: V3, weight: f32) -> Res<()> {
    check(skel, pose, bone, target, weight)?;
    let w = skel.fk(pose);
    let axis = axis.unwrap_or(skel.bones()[bone].tail);
    if !(axis.finite() && axis.len() > 1e-9) { bail!("look_at axis must be a finite non-zero direction in the bone's space, got {axis:?}"); }
    let (from, to) = (w[bone].dir(axis), target - w[bone].point(v3(0.0, 0.0, 0.0)));
    if !(from.len() > 1e-9 && to.len() > 1e-9) { return Ok(()); }
    let was = pose[bone].r;
    turn(skel, pose, &w, bone, arc(from, to));
    pose[bone].r = was.slerp(pose[bone].r, weight.clamp(0.0, 1.0));
    Ok(())
}
