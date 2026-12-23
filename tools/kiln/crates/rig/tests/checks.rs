//! Checks against arithmetic written separately from the crate (f64 matrices, the shortest-arc formula, a naive skinning loop),
//! plus the awkward inputs: empty and one-key clips, zero-length bones, many children, zero weights, huge or bad numbers.
use base::{v3, Mesh, Quat, M4, V3};
use rig::*;
use std::f32::consts::{FRAC_PI_2, PI, TAU};

const X: V3 = v3(1.0, 0.0, 0.0);
const Y: V3 = v3(0.0, 1.0, 0.0);
const Z: V3 = v3(0.0, 0.0, 1.0);
const O: V3 = v3(0.0, 0.0, 0.0);

struct Rng(u64);
impl Rng {
    fn f(&mut self) -> f32 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 >> 40) as f32 / (1u64 << 24) as f32
    }
    fn s(&mut self) -> f32 { self.f() * 2.0 - 1.0 }
    fn v(&mut self) -> V3 { v3(self.s(), self.s(), self.s()) }
    fn q(&mut self) -> Quat { Quat::axis_angle(self.v(), self.s() * PI) }
}

type M = [[f64; 4]; 4]; // row major, so that the products below read as on paper
fn mul(a: M, b: M) -> M {
    let mut o = [[0.0; 4]; 4];
    for r in 0..4 { for c in 0..4 { o[r][c] = (0..4).map(|k| a[r][k] * b[k][c]).sum(); } }
    o
}
fn trs(x: &Xf) -> M {
    let (i, j, k, w) = (x.r.x as f64, x.r.y as f64, x.r.z as f64, x.r.w as f64);
    let n = i * i + j * j + k * k + w * w;
    let s = 2.0 / n;
    let r = [
        [1.0 - s * (j * j + k * k), s * (i * j - k * w), s * (i * k + j * w)],
        [s * (i * j + k * w), 1.0 - s * (i * i + k * k), s * (j * k - i * w)],
        [s * (i * k - j * w), s * (j * k + i * w), 1.0 - s * (i * i + j * j)],
    ];
    let mut m = [[0.0; 4]; 4];
    for a in 0..3 {
        for b in 0..3 { m[a][b] = r[a][b] * x.s[b] as f64; }
        m[a][3] = x.t[a] as f64;
    }
    m[3][3] = 1.0;
    m
}
fn apply(m: &M, p: V3) -> V3 {
    let f = |r: usize| (m[r][0] * p.x as f64 + m[r][1] * p.y as f64 + m[r][2] * p.z as f64 + m[r][3]) as f32;
    v3(f(0), f(1), f(2))
}

/// a random forest listed in a random order, with any scales
fn forest(r: &mut Rng, n: usize, uniform: bool) -> Skeleton {
    let mut id: Vec<usize> = (0..n).collect();
    for i in (1..n).rev() { id.swap(i, (r.f() * (i + 1) as f32) as usize % (i + 1)); }
    let mut bones = vec![None; n];
    for k in 0..n {
        let parent = (k > 1).then(|| id[(r.f() * k as f32) as usize % k]);
        let s = if uniform { V3::splat(0.8 + 0.4 * r.f()) } else { v3(0.5 + r.f(), 0.5 + r.f(), 0.5 + r.f()) };
        bones[id[k]] = Some(Bone { name: format!("b{}", id[k]), parent, rest: Xf { t: r.v(), r: r.q(), s }, tail: Y * 0.3, deform: true });
    }
    Skeleton::new(bones.into_iter().map(Option::unwrap).collect()).unwrap()
}
fn naive_world(s: &Skeleton, pose: &[Xf], b: usize) -> M {
    match s.bones()[b].parent {
        Some(p) => mul(naive_world(s, pose, p), trs(&pose[b])),
        None => trs(&pose[b]),
    }
}

#[test]
fn fk_and_skinning_match_matrix_products() {
    let mut r = Rng(11);
    for _ in 0..20 {
        let s = forest(&mut r, 24, false);
        let pose: Pose = s.bones().iter().map(|b| Xf { t: b.rest.t + r.v() * 0.2, r: r.q(), s: b.rest.s }).collect();
        let (w, m) = (s.fk(&pose), s.matrices(&pose));
        let pos: Vec<V3> = (0..40).map(|_| r.v() * 2.0).collect();
        let dense: Vec<f32> = (0..pos.len() * s.len()).map(|_| if r.f() < 0.12 { r.f() } else { 0.0 }).collect();
        let inf = Influences::from_dense(&dense, s.len(), 4).unwrap();
        let got = inf.skin(&m, &pos).unwrap();
        for (b, w) in w.iter().enumerate() {
            let want = naive_world(&s, &pose, b);
            for p in [O, X, Y, Z] { assert!((w.point(p) - apply(&want, p)).len() < 2e-3, "bone {b}: {:?} {:?}", w.point(p), apply(&want, p)); }
        }
        for (v, &p) in pos.iter().enumerate() {
            // strongest four of the table, renormalised, each as (posed world) * (rest world)^-1
            let mut top: Vec<(f32, usize)> = (0..s.len()).map(|b| (dense[v * s.len() + b], b)).filter(|x| x.0 > 0.0).collect();
            top.sort_by(|a, b| b.0.total_cmp(&a.0));
            top.truncate(4);
            let total: f32 = top.iter().map(|x| x.0).sum();
            let mut want = if total > 0.0 { O } else { p };
            for &(wt, b) in &top {
                let local = s.inverse_binds()[b].point(p);
                want += apply(&naive_world(&s, &pose, b), local) * (wt / total);
            }
            assert!((got[v] - want).len() < 3e-3, "vertex {v}: {:?} {want:?}", got[v]);
        }
        // the inverse bind undoes the rest pose
        for (b, ib) in s.inverse_binds().iter().enumerate() {
            let p = r.v();
            assert!((apply(&naive_world(&s, &s.rest_pose(), b), ib.point(p)) - p).len() < 2e-3);
        }
    }
}

#[test]
fn normals_do_not_favour_large_bones() {
    let inf = Influences::from_dense(&[0.5, 0.5], 2, 4).unwrap();
    let mats = [M4::trs(O, Quat::ID, V3::splat(10.0)), M4::trs(O, Quat::axis_angle(Z, FRAC_PI_2), V3::splat(1.0))];
    let n = inf.skin_normals(&mats, &[X]).unwrap()[0];
    assert!((n - (X + Y).norm()).len() < 1e-5, "{n:?}");
    // a bone scaled to nothing (hiding a part) must not give NaN
    let n = inf.skin_normals(&[M4::trs(O, Quat::ID, O), M4::ID], &[X]).unwrap()[0];
    assert!((n - X).len() < 1e-6, "{n:?}");
}

/// the shortest arc from +Y to d as a matrix (Rodrigues), then the roll about d: (bone X, bone Z)
fn frame_formula(d: V3, roll: f32) -> (V3, V3) {
    let l = ((d.x as f64).powi(2) + (d.y as f64).powi(2) + (d.z as f64).powi(2)).sqrt();
    let (x, y, z) = (d.x as f64 / l, d.y as f64 / l, d.z as f64 / l);
    let (bx, bz) = if y < 0.0 && x * x + z * z < 2.5e-4f64.powi(2) {
        ([-1.0, 0.0, 0.0], [0.0, 0.0, 1.0])
    } else {
        let h = if y > 0.0 { 1.0 + y } else { (x * x + z * z) / (1.0 - y) };
        ([1.0 - x * x / h, -x, -x * z / h], [-x * z / h, -z, 1.0 - z * z / h])
    };
    let turn = |v: [f64; 3]| {
        let v = v3(v[0] as f32, v[1] as f32, v[2] as f32);
        let a = v3(x as f32, y as f32, z as f32);
        v * roll.cos() + a.cross(v) * roll.sin() + a * (a.dot(v) * (1.0 - roll.cos()))
    };
    (turn(bx), turn(bz))
}

#[test]
fn rest_frames_match_the_formula_everywhere() {
    let mut r = Rng(5);
    let mut dirs: Vec<V3> = (0..2000).map(|_| r.v()).collect();
    dirs.extend([X, -X, Y, -Y, Z, -Z]);
    // bones pointing down -Y (this project's "front"), with the noise arithmetic leaves behind
    for e in [1e-7, 2e-6, 3e-5, 2e-4, 1e-3, 2e-2] {
        for k in 0..12 { let a = k as f32 * TAU / 12.0; dirs.push(v3(e * a.cos(), -1.0, e * a.sin())); }
    }
    for d in dirs {
        for roll in [0.0, 1.1, -2.7] {
            let head = v3(0.3, -0.2, 0.9);
            let q = rest_rotation(head, head + d, roll);
            // the direction as f32 arithmetic sees it
            let d = (head + d) - head;
            let (x, z) = frame_formula(d, roll);
            assert!((q.rot(Y) - d.norm()).len() < 1e-6 + 2e-6, "{d:?} Y {:?}", q.rot(Y));
            assert!((q.rot(X) - x).len() < 6e-4 && (q.rot(Z) - z).len() < 6e-4, "{d:?} roll {roll}: X {:?} want {x:?}", q.rot(X));
        }
    }
}

#[test]
fn yaw_pitch_roll_survives_the_poles() {
    let mut r = Rng(9);
    for pole in [FRAC_PI_2, -FRAC_PI_2] {
        for off in [0.0f32, 1e-7, 1e-6, 2e-6, 5e-6, 1e-4, 1e-2] {
            for _ in 0..200 {
                let q = ypr(r.s() * PI, pole + off * r.s(), r.s() * PI);
                let [y, p, l] = to_ypr(q);
                for v in [X, Y, Z] { assert!((ypr(y, p, l).rot(v) - q.rot(v)).len() < 2e-5, "off {off}: {:?} {:?}", ypr(y, p, l).rot(v), q.rot(v)); }
            }
        }
    }
}

fn leg(knee: V3, ankle: V3) -> Skeleton {
    let d = BoneDef::new;
    Skeleton::from_defs(&[d("hip", None, Z * 1.2, Z), d("thigh", Some("hip"), Z, knee), d("shin", Some("thigh"), knee, ankle)]).unwrap()
}

#[test]
fn ik_hits_every_reachable_target() {
    let mut r = Rng(3);
    for _ in 0..400 {
        let knee = Z + v3(r.s() * 0.3, r.s() * 0.3, -0.3 - r.f() * 0.4);
        let ankle = knee + v3(r.s() * 0.3, r.s() * 0.3, -0.3 - r.f() * 0.4);
        let s = leg(knee, ankle);
        let (l1, l2) = ((knee - Z).len(), (ankle - knee).len());
        let dir = r.v().norm();
        let d = r.f() * 1.3 * (l1 + l2);
        let target = Z + dir * d;
        let pole = (r.f() < 0.5).then(|| Z + r.v() * 2.0);
        let mut p = s.rest_pose();
        let left = two_bone_ik(&s, &mut p, 2, target, pole, 1.0).unwrap();
        let want = (d - (l1 + l2)).max((l1 - l2).abs() - d).max(0.0);
        assert!((left - want).abs() < 2e-3, "reach {l1}+{l2}, target at {d}: left {left}, want {want}");
        let w = s.fk(&p);
        assert!(((s.head(&w, 2) - Z).len() - l1).abs() < 1e-4 && ((s.tail(&w, 2) - s.head(&w, 2)).len() - l2).abs() < 1e-4);
    }
}

#[test]
fn ik_without_a_pole_keeps_the_knee_on_its_side() {
    // knee forward (-y); kicking the foot forward must carry the knee up, not fold it under
    let s = leg(v3(0.0, -0.1, 0.55), v3(0.0, 0.0, 0.1));
    let mut p = s.rest_pose();
    two_bone_ik(&s, &mut p, 2, v3(0.0, -0.8, 1.0), None, 1.0).unwrap();
    let knee = s.head(&s.fk(&p), 2);
    assert!(knee.z > 1.05, "{knee:?}");
    // a dead straight limb has no side: it must still pick one that does not jump as the target moves
    let s = leg(v3(0.0, 0.0, 0.5), O);
    let mut last: Option<V3> = None;
    for i in 0..=200 {
        let a = i as f32 / 200.0 * 2.4 - 1.2;
        let mut p = s.rest_pose();
        two_bone_ik(&s, &mut p, 2, Z + v3(a.sin() * 0.3, a.sin() * 0.5, -a.cos()) * 0.8, None, 1.0).unwrap();
        let knee = s.head(&s.fk(&p), 2);
        if let Some(l) = last { assert!((knee - l).len() < 0.03, "step {i}: {l:?} -> {knee:?}"); }
        last = Some(knee);
    }
}

#[test]
fn ik_is_smooth_through_full_reach_and_rejects_bad_input() {
    let s = leg(v3(0.0, -0.05, 0.5), O);
    let mut last: Option<Vec<M4>> = None;
    for i in 0..=400 {
        let t = i as f32 / 400.0;
        let mut p = s.rest_pose();
        two_bone_ik(&s, &mut p, 2, v3(0.2 * t, -0.4 * t, 0.4 - t), Some(v3(0.0, -2.0, 0.5)), 1.0).unwrap();
        let w = s.fk(&p);
        if let Some(l) = &last {
            for b in 1..3 { for axis in [X, Y, Z] { assert!((w[b].dir(axis) - l[b].dir(axis)).len() < 0.12, "step {i} bone {b}"); } }
        }
        last = Some(w);
    }
    let mut p = s.rest_pose();
    let nan = v3(f32::NAN, 0.0, 0.0);
    assert!(two_bone_ik(&s, &mut p, 2, X, Some(nan), 1.0).is_err());
    assert!(two_bone_ik(&s, &mut p, 2, X, None, f32::NAN).is_err());
    assert!(look_at(&s, &mut p, 1, None, X, f32::NAN).is_err());
    assert!(look_at(&s, &mut p, 1, Some(O), X, 1.0).is_err());
    assert!(look_at(&s, &mut p, 1, Some(nan), X, 1.0).is_err());
    assert!(look_at(&s, &mut p, 9, None, X, 1.0).is_err());
    assert!(s.set_global(&mut p, 9, M4::ID).is_err() && s.set_global(&mut p[..1], 2, M4::ID).is_err());
    assert!(s.set_global(&mut p, 1, M4::trs(O, Quat::ID, O)).is_err());
    assert_eq!(p, s.rest_pose());
    s.set_global(&mut p, 2, M4::trs(X, ypr(1.0, 0.0, 0.0), V3::splat(1.0))).unwrap();
    assert!((s.head(&s.fk(&p), 2) - X).len() < 1e-5);
}

fn continuous(c: &Clip) {
    for t in &c.tracks { assert!(t.r.values.windows(2).all(|w| w[0].dot(w[1]) >= 0.0), "{} bone {}", c.name, t.bone); }
}

/// two legs, two arms and a chain, mirrored by construction
fn biped() -> Skeleton {
    let d = BoneDef::new;
    let mut defs = vec![d("hips", None, Z, Z * 1.2), d("spine", Some("hips"), Z * 1.2, Z * 1.6)];
    for (side, x) in [("L", 1.0f32), ("R", -1.0)] {
        let n = |b: &str| format!("{b}.{side}");
        defs.push(d(&n("leg"), Some("hips"), v3(0.2 * x, 0.0, 1.0), v3(0.2 * x, -0.1, 0.5)));
        defs.push(d(&n("shin"), Some(&n("leg")), v3(0.2 * x, -0.1, 0.5), v3(0.2 * x, 0.0, 0.1)));
        defs.push(d(&n("foot"), Some(&n("shin")), v3(0.2 * x, 0.0, 0.1), v3(0.2 * x, -0.2, 0.0)));
        // a control bone lying exactly on the foot
        defs.push(d(&n("ctl"), Some(&n("shin")), v3(0.2 * x, 0.0, 0.1), v3(0.2 * x, -0.2, 0.0)));
        defs.push(d(&n("toe"), Some(&n("ctl")), v3(0.2 * x, -0.2, 0.0), v3(0.2 * x, -0.3, 0.0)));
    }
    Skeleton::from_defs(&defs).unwrap()
}

/// every bone turning fast about its own slowly drifting axis
fn tumble(s: &Skeleton, r: &mut Rng, frames: usize) -> Clip {
    let motion: Vec<(String, V3, V3, f32)> = s.bones().iter().map(|b| (b.name.clone(), r.v(), r.v() * 2.0, 4.0 + 12.0 * r.f())).collect();
    Clip::from_frames(s, "tumble", frames as f32 / 30.0, 30.0, false, |u| {
        Ok(Frame { rot: motion.iter().map(|(n, a, b, k)| (n.clone(), Quat::axis_angle(*a + *b * u, *k * u))).collect(), mov: vec![("hips".into(), v3(u, (u * 9.0).sin(), 0.0))], scale: vec![] })
    })
    .unwrap()
}

#[test]
fn quaternions_stay_on_one_side_through_every_edit() {
    let s = biped();
    let c = tumble(&s, &mut Rng(21), 120);
    continuous(&c);
    continuous(&c.resample(13.0).unwrap());
    continuous(&c.trim(0.3, 3.1).unwrap());
    continuous(&c.mirror(&s, X).unwrap());
    let mut l = c.clone();
    l.close_loop(0.1).unwrap();
    continuous(&l);
    let mut red = c.clone();
    red.reduce(0.02, 1e-3);
    continuous(&red);
    let poses: Vec<Pose> = (0..60).map(|i| c.sample(&s, i as f32 / 30.0)).collect();
    continuous(&Clip::from_poses(&s, "baked", 30.0, &poses, false).unwrap());
}

#[test]
fn mirroring_twice_gives_the_clip_back_even_with_coincident_bones() {
    let s = biped();
    let c = tumble(&s, &mut Rng(4), 30);
    let m = c.mirror(&s, X).unwrap();
    assert_eq!(m.tracks.iter().map(|t| t.bone).collect::<Vec<_>>(), (0..s.len()).collect::<Vec<_>>(), "one track per bone");
    m.check(&s).unwrap();
    for (name, other) in [("ctl.L", "ctl.R"), ("foot.L", "foot.R"), ("toe.R", "toe.L"), ("spine", "spine")] {
        let (a, b) = (s.find(name).unwrap(), s.find(other).unwrap());
        for time in [0.2, 0.9] {
            let (wa, wb) = (s.fk(&c.sample(&s, time)), s.fk(&m.sample(&s, time)));
            let flip = |v: V3| v3(-v.x, v.y, v.z);
            assert!((s.tail(&wb, b) - flip(s.tail(&wa, a))).len() < 1e-3, "{name} -> {other}");
        }
    }
    let back = m.mirror(&s, X).unwrap();
    for i in 0..=30 {
        for (a, b) in back.sample(&s, i as f32 / 30.0).iter().zip(c.sample(&s, i as f32 / 30.0)) {
            assert!((a.t - b.t).len() < 1e-4 && a.r.dot(b.r).abs() > 0.99999);
        }
    }
}

fn angle(a: Quat, b: Quat) -> f32 {
    let q = a.conj() * b;
    2.0 * v3(q.x, q.y, q.z).len().atan2(q.w.abs())
}

#[test]
fn reduce_keeps_within_tolerance() {
    let s = biped();
    let mut r = Rng(8);
    let mut c = tumble(&s, &mut r, 90);
    for t in &mut c.tracks { for q in &mut t.r.values { *q = (*q * Quat::axis_angle(r.v(), 0.004 * r.f())).norm(); } }
    for (ang, dist) in [(0.002, 0.001), (0.05, 0.02)] {
        let mut red = c.clone();
        red.reduce(ang, dist);
        assert!(red.duration() == c.duration());
        for i in 0..=900 {
            for (a, b) in red.sample(&s, i as f32 / 300.0).iter().zip(c.sample(&s, i as f32 / 300.0)) {
                assert!(angle(a.r, b.r) <= ang * 1.02 + 5e-4 && (a.t - b.t).len() <= dist * 1.001 + 1e-6, "{} {}", angle(a.r, b.r), (a.t - b.t).len());
            }
        }
    }
    // a STEP channel creeping by less than the tolerance a key must not be flattened
    let times: Vec<f32> = (0..500).map(|i| i as f32 * 0.1).collect();
    let values: Vec<V3> = (0..500).map(|i| X * (i as f32 * 0.001)).collect();
    let mut c = Clip { name: "creep".into(), looping: false, tracks: vec![Track { bone: 0, t: Channel { times, values, step: true }, ..Default::default() }] };
    let was = c.clone();
    c.reduce(0.01, 0.01);
    assert!(c.tracks[0].t.times.len() < 60);
    for i in 0..500 {
        let at = i as f32 * 0.1;
        let off = (c.tracks[0].t.at(at).unwrap() - was.tracks[0].t.at(at).unwrap()).len();
        assert!(off <= 0.0101, "at {at}: {off}");
    }
    // a nonsense tolerance must not throw the animation away
    let mut c = was.clone();
    c.reduce(f32::NAN, f32::NAN);
    assert_eq!(c, was);
    // the worst shape for splitting must still finish quickly
    let n = 100_000;
    let values: Vec<V3> = (0..n).map(|i| X * (1.0 / (1.0 + i as f32))).collect();
    let mut c = Clip { name: "spike".into(), looping: false, tracks: vec![Track { bone: 0, t: Channel { times: (0..n).map(|i| i as f32 / 60.0).collect(), values, step: false }, ..Default::default() }] };
    c.reduce(0.0, 0.0);
    assert_eq!(c.duration(), (n - 1) as f32 / 60.0);
}

#[test]
fn loops_are_detected() {
    let s = biped();
    let spin = |turns: f32| Clip::from_frames(&s, "spin", 1.0, 24.0, false, |u| Ok(Frame { rot: vec![("spine".into(), ypr(u * turns * TAU, 0.0, 0.0))], ..Default::default() })).unwrap();
    assert!(spin(1.0).seam().closed() && spin(2.0).seam().closed());
    let s2 = spin(0.99).seam();
    assert!(!s2.closed() && (s2.angle - 0.01 * TAU).abs() < 1e-3 && s2.bone == 1, "{s2:?}");
    let scaled = Clip::from_frames(&s, "grow", 1.0, 24.0, true, |u| Ok(Frame { scale: vec![("spine".into(), V3::splat(1.0 + u))], ..Default::default() }));
    assert!(scaled.unwrap_err().0.contains("does not loop"));
}

#[test]
fn stride_on_other_axes_and_duty_factors() {
    // y-up, walking towards +z, six legs, each on the ground 70 % of the time
    let d = BoneDef::new;
    let mut defs = vec![d("body", None, Y, v3(0.0, 1.0, 1.0))];
    for i in 0..6 {
        let at = v3(if i % 2 == 0 { 0.5 } else { -0.5 }, 0.3, (i / 2) as f32 * 0.4 - 0.4);
        defs.push(d(&format!("f{i}"), Some("body"), at, at - Y * 0.3));
    }
    let s = Skeleton::from_defs(&defs).unwrap();
    let names: Vec<String> = (0..6).map(|i| format!("f{i}")).collect();
    let feet: Vec<&str> = names.iter().map(String::as_str).collect();
    let (speed, duty, period) = (1.7f32, 0.7f32, 0.8f32);
    let stroke = speed * duty * period;
    let c = Clip::from_frames(&s, "run", period, 60.0, true, |u| {
        let mov = (0..6).map(|i| {
            let p = (u + i as f32 / 6.0).rem_euclid(1.0);
            let off = if p < duty { v3(0.0, 0.0, stroke * (0.5 - p / duty)) } else { let k = (p - duty) / (1.0 - duty); v3(0.0, 0.2 * (k * PI).sin(), stroke * (k - 0.5)) };
            (format!("f{i}"), off)
        });
        Ok(Frame { mov: mov.collect(), ..Default::default() })
    })
    .unwrap();
    let w = c.stride(&s, &feet, Y).unwrap();
    assert!((w.speed - speed).abs() < 0.03 * speed && (w.dir - Z).len() < 1e-3 && (w.planted - duty).abs() < 0.12, "{w:?}");
    // an idle whose feet only jitter has no speed
    let idle = Clip::from_frames(&s, "idle", 1.0, 30.0, true, |u| Ok(Frame { mov: vec![("f0".into(), v3((u * TAU).sin() * 1e-6, 0.0, (u * TAU).cos() * 1e-6))], ..Default::default() })).unwrap();
    assert!(idle.stride(&s, &feet, Y).is_err());
    assert!(c.stride(&s, &[], Y).is_err() && c.stride(&s, &feet, O).is_err() && c.stride(&s, &["nope"], Y).is_err());
}

#[test]
fn empty_and_one_key_clips() {
    let s = biped();
    let empty = Clip { name: "none".into(), looping: true, tracks: vec![] };
    empty.check(&s).unwrap();
    assert_eq!(empty.sample(&s, 3.0), s.rest_pose());
    assert_eq!((empty.duration(), empty.seam().closed()), (0.0, true));
    assert!(empty.resample(30.0).unwrap().tracks.is_empty());
    let mut e = empty.clone();
    e.reduce(0.1, 0.1);
    e.close_loop(0.1).unwrap();
    assert!(e.mirror(&s, X).unwrap().tracks.is_empty());
    assert_eq!(e.in_place(&s, &["hips"], Z).unwrap(), Travel::default());
    assert!(empty.stride(&s, &["foot.L"], Z).is_err() && empty.trim(0.0, 1.0).is_err());

    let q = ypr(0.4, 0.0, 0.0);
    let one = Clip { name: "one".into(), looping: true, tracks: vec![Track { bone: 1, r: Channel { times: vec![0.5], values: vec![q], step: false }, ..Default::default() }, Track { bone: 2, ..Default::default() }] };
    one.check(&s).unwrap();
    for t in [-1.0, 0.5, 9.0, f32::NAN, f32::INFINITY] { assert_eq!(one.sample(&s, t)[1].r, q); }
    let r = one.resample(30.0).unwrap();
    assert_eq!((r.tracks[0].r.times.len(), r.tracks[0].r.times[0], r.tracks[1].r.times.len()), (1, 0.0, 0));
    let mut o = one.clone();
    o.reduce(0.1, 0.1);
    assert_eq!(o, one);
    o.close_loop(1.0).unwrap();
    assert_eq!(o.tracks[0].r.times, [0.5, 1.5]);
    assert!(o.close_loop(1e-9).is_err(), "a gap below f32 resolution would repeat a key time");

    // two tracks for one bone would silently shadow each other
    let mut twice = one.clone();
    twice.tracks[1] = twice.tracks[0].clone();
    assert!(twice.check(&s).unwrap_err().0.contains("two tracks"));
}

#[test]
fn step_keys_keep_their_frame_when_resampled() {
    let ch = |step| Channel { times: vec![0.0, 0.1, 0.2, 0.3, 0.7], values: vec![O, X, Y, Z, X], step };
    let c = Clip { name: "s".into(), looping: false, tracks: vec![Track { bone: 0, t: ch(true), ..Default::default() }] };
    let r = c.resample(10.0).unwrap();
    assert_eq!(r.tracks[0].t.values, [O, X, Y, Z, Z, Z, Z, X]);
}

#[test]
fn the_longest_clips_allowed_are_accepted() {
    let s = Skeleton::from_defs(&[BoneDef::new("a", None, O, Z)]).unwrap();
    let poses: Vec<Pose> = (0..=MAX_FRAMES).map(|i| vec![Xf { t: X * (i % 7) as f32, ..s.bones()[0].rest }]).collect();
    let c = Clip::from_poses(&s, "long", 60.0, &poses, false).unwrap();
    c.check(&s).unwrap();
    assert!(Clip::from_frames(&s, "l", (MAX_FRAMES + 2) as f32, 1.0, false, |_| Ok(Frame::default())).is_err());
    Clip::from_frames(&s, "l", MAX_FRAMES as f32, 1.0, false, |_| Ok(Frame { mov: vec![("a".into(), X)], ..Default::default() })).unwrap();
}

#[test]
fn zero_length_bones_and_many_children() {
    // an imported rig where nodes sit on top of each other and one joint has many children
    let node = |name: String, parent, t| Bone { name, parent, rest: Xf { t, ..Xf::ID }, tail: O, deform: true };
    let mut bones = vec![node("root".into(), None, Z), node("same".into(), Some(0), O)];
    for i in 0..20 { let a = i as f32 * TAU / 20.0; bones.push(node(format!("c{i}"), Some(1), v3(a.cos(), a.sin(), 0.0))); }
    let s = Skeleton::new(bones).unwrap();
    assert!(s.bones().iter().all(|b| b.tail.len() > 1e-3));
    let pos: Vec<V3> = (0..50).map(|i| v3((i as f32).sin(), (i as f32).cos(), 1.0)).collect();
    let w = Influences::by_distance(&s, &pos, 4, 4.0).unwrap();
    assert!(w.weights.iter().all(|w| (w.iter().sum::<f32>() - 1.0).abs() < 1e-5));
    let mut p = s.rest_pose();
    look_at(&s, &mut p, 1, None, v3(3.0, 1.0, 1.0), 1.0).unwrap();
    s.matrices(&p).iter().for_each(|m| assert!(m.0.iter().flatten().all(|v| v.is_finite())));
    assert!(Influences::by_distance(&s, &[v3(f32::NAN, 0.0, 0.0)], 4, 4.0).unwrap_err().0.contains("vertex 0"));
    // all-zero weights leave vertices alone
    let z = Influences::from_dense(&vec![0.0; s.len() * pos.len()], s.len(), 4).unwrap();
    let posed = z.skin(&s.matrices(&p), &pos).unwrap();
    assert_eq!(posed, pos);
    let mut m = Mesh::new(vec![O, X, Y], vec![[0, 1, 2]]);
    z.skin(&s.matrices(&p), &m.pos).unwrap_err();
    Influences::from_dense(&[0.0; 3], 1, 4).unwrap().write(&mut m).unwrap();
    assert_eq!(Influences::transfer(&m, &[Z]).unwrap().weights, [[0.0; 4]]);
}

#[test]
fn transfer_uses_the_right_corner_and_ignores_slivers() {
    let mut m = Mesh::new(vec![O, X, Y, X * 0.5], vec![[0, 1, 2], [0, 3, 1]]);
    Influences::from_dense(&[1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 1.0, 0.0], 3, 4).unwrap().write(&mut m).unwrap();
    let t = Influences::transfer(&m, &[v3(0.2, 0.7, 0.1), v3(0.8, -0.5, 0.0)]).unwrap();
    assert_eq!((t.joints[0][0], t.joints[1][0]), (2, 1));
    let w: Vec<f32> = (0..3).map(|b| (0..4).filter(|&k| t.joints[0][k] == b).map(|k| t.weights[0][k]).sum()).collect();
    assert!((w[0] - 0.1).abs() < 1e-5 && (w[1] - 0.2).abs() < 1e-5 && (w[2] - 0.7).abs() < 1e-5, "{w:?}");
    assert!((t.weights[1].iter().sum::<f32>() - 1.0).abs() < 1e-5);
    // remap either does all of it or none
    let from = Skeleton::from_defs(&[BoneDef::new("a", None, O, X), BoneDef::new("b", None, O, Y), BoneDef::new("c", None, O, Z)]).unwrap();
    let to = Skeleton::from_defs(&[BoneDef::new("c", None, O, Z), BoneDef::new("a", None, O, X)]).unwrap();
    let mut r = Influences::from_mesh(&m).unwrap();
    let was = r.clone();
    assert!(r.remap(&from, &to).is_err());
    assert_eq!(r, was);
}

#[test]
fn files_with_their_own_bind_space() {
    // a mesh stored in centimetres under a skeleton in metres: the inverse binds carry the factor
    let mut s = biped();
    let cm = M4::trs(O, Quat::ID, V3::splat(0.01));
    let ib: Vec<M4> = s.inverse_binds().iter().map(|&m| m * cm).collect();
    s.set_inverse_binds(ib).unwrap();
    let w = Influences::by_distance(&s, &[v3(20.0, -10.0, 5.0)], 1, 4.0).unwrap();
    let foot = w.joints[0][0] as usize;
    assert!(["foot.L", "ctl.L", "toe.L"].contains(&s.bones()[foot].name.as_str()), "{}", s.bones()[foot].name);
    // a bone added later moves its vertices exactly as its parent does until it is posed itself
    let n = s.add(&BoneDef::new("tail", Some("hips"), Z, v3(0.0, 0.4, 0.9))).unwrap();
    let mut pose = s.rest_pose();
    pose[0].r = ypr(0.7, 0.2, 0.0);
    let m = s.matrices(&pose);
    let p = v3(3.0, 40.0, 90.0);
    assert!((m[n].point(p) - m[0].point(p)).len() < 1e-5, "{:?} {:?}", m[n].point(p), m[0].point(p));
    let head = s.head(&s.fk(&s.rest_pose()), n);
    assert!((head - Z).len() < 1e-5);
    // garbage moves are refused
    let skew = M4([[1.0, 0.0, 0.0, 0.0], [0.6, 0.8, 0.0, 0.0], [0.0, 0.0, 1.0, 0.0], [0.0, 0.0, 0.0, 1.0]]);
    assert!(s.transform(&mut [], skew).is_err());
    assert!(s.transform(&mut [], M4::trs(v3(f32::NAN, 0.0, 0.0), Quat::ID, V3::splat(1.0))).is_err());
}
