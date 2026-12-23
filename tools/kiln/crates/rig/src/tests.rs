use crate::*;
use base::{v3, Mesh, Quat, M4, V3};
use std::f32::consts::{FRAC_PI_2, PI, TAU};

fn near(a: V3, b: V3) { assert!((a - b).len() < 1e-4, "{a:?} != {b:?}") }
const X: V3 = v3(1.0, 0.0, 0.0);
const Y: V3 = v3(0.0, 1.0, 0.0);
const Z: V3 = v3(0.0, 0.0, 1.0);

/// a two-armed, two-footed thing with skew bones; the child "l_fore" is listed before its parent
fn rig() -> Skeleton {
    let d = BoneDef::new;
    Skeleton::from_defs(&[
        d("body", None, v3(0.0, 0.0, 1.0), v3(0.0, 0.0, 1.5)),
        d("l_fore", Some("l_arm"), v3(0.6, 0.1, 1.3), v3(0.9, -0.1, 1.2)),
        d("l_arm", Some("body"), v3(0.2, 0.0, 1.4), v3(0.6, 0.1, 1.3)),
        d("r_arm", Some("body"), v3(-0.2, 0.0, 1.4), v3(-0.6, 0.1, 1.3)),
        d("r_fore", Some("r_arm"), v3(-0.6, 0.1, 1.3), v3(-0.9, -0.1, 1.2)),
        d("l_foot", Some("body"), v3(0.2, 0.0, 0.1), v3(0.2, -0.2, 0.0)),
        d("r_foot", Some("body"), v3(-0.2, 0.0, 0.1), v3(-0.2, -0.2, 0.0)),
    ])
    .unwrap()
}
fn frame(rot: &[(&str, Quat)], mov: &[(&str, V3)]) -> Frame {
    Frame { rot: rot.iter().map(|&(n, q)| (n.into(), q)).collect(), mov: mov.iter().map(|&(n, v)| (n.into(), v)).collect(), scale: vec![] }
}

#[test]
fn rest_frames_follow_blender() {
    for (tail, x, z) in [(Z, X, -Y), (Y, X, Z), (-Y, -X, Z), (-Z, X, Y), (X, -Y, Z)] {
        let q = rest_rotation(V3::splat(0.0), tail, 0.0);
        near(q.rot(Y), tail);
        near(q.rot(X), x);
        near(q.rot(Z), z);
    }
    for tail in [v3(1e-7, -1.0, 0.0), v3(0.0, -1.0, 1e-4), v3(3e-3, -1.0, -2e-3)] {
        near(rest_rotation(V3::splat(0.0), tail, 0.0).rot(Y), tail.norm());
    }
    let tail = v3(0.3, -0.5, 0.8);
    let roll = align_roll(V3::splat(0.0), tail, X);
    let q = rest_rotation(V3::splat(0.0), tail, roll);
    near(q.rot(Z), (X - tail.norm() * tail.norm().x).norm());
    near(q.rot(Y), tail.norm());
}

#[test]
fn skeleton_from_heads_and_tails() {
    let s = rig();
    let w = s.fk(&s.rest_pose());
    let f = s.find("l_fore").unwrap();
    near(s.head(&w, f), v3(0.6, 0.1, 1.3));
    near(s.tail(&w, f), v3(0.9, -0.1, 1.2));
    assert!(s.matrices(&s.rest_pose()).iter().all(|m| (m.point(v3(1.0, 2.0, 3.0)) - v3(1.0, 2.0, 3.0)).len() < 1e-4));
    let e = s.find("tail").unwrap_err().0;
    assert!(e.contains("\"tail\"") && e.contains("l_arm"), "{e}");

    let d = |n: &str, p: Option<&str>| BoneDef::new(n, p, V3::splat(0.0), Z);
    for (defs, want) in [
        (vec![d("a", None), d("a", None)], "unique"),
        (vec![d("a", Some("b")), d("b", Some("a"))], "cycle"),
        (vec![d("a", Some("nope"))], "not a bone"),
        (vec![BoneDef::new("a", None, Z, Z)], "apart"),
    ] {
        let e = Skeleton::from_defs(&defs).unwrap_err().0;
        assert!(e.contains(want), "{e}");
    }
    let bad = Bone { name: "a".into(), parent: Some(7), rest: Xf::ID, tail: Z, deform: true };
    assert!(Skeleton::new(vec![bad]).is_err());

    // imported nodes without tails: towards the child, leaves as long as their parent
    let node = |name: &str, parent, t| Bone { name: name.into(), parent, rest: Xf { t, ..Xf::ID }, tail: V3::splat(0.0), deform: true };
    let s = Skeleton::new(vec![node("leaf", Some(1), X * 2.0), node("root", None, Z)]).unwrap();
    near(s.bones()[1].tail, X * 2.0);
    near(s.bones()[0].tail, Y * 2.0);

    let mut s = rig();
    let n = s.add(&BoneDef::new("jaw", Some("body"), v3(0.0, -0.1, 1.5), v3(0.0, -0.4, 1.45))).unwrap();
    let w = s.fk(&s.rest_pose());
    near(s.head(&w, n), v3(0.0, -0.1, 1.5));
    near(s.tail(&w, n), v3(0.0, -0.4, 1.45));
}

#[test]
fn yaw_pitch_roll_round_trip() {
    for i in 0..400 {
        let a = |k: u32| ((i * k) as f32 * 0.7137).sin() * 3.1;
        let q = ypr(a(3), a(5), a(7));
        let [y, p, r] = to_ypr(q);
        for v in [X, Y, Z] { near(ypr(y, p, r).rot(v), q.rot(v)); }
    }
    let [y, p, r] = to_ypr(ypr(0.2, 0.3, -0.4));
    near(v3(y, p, r), v3(0.2, 0.3, -0.4));
    near(ypr(0.7, FRAC_PI_2, 0.0).rot(Y), Z);
}

#[test]
fn authored_keys_are_in_model_axes() {
    let s = rig();
    let c = Clip::from_frames(&s, "wave", 1.0, 30.0, true, |u| {
        Ok(frame(&[("l_arm", ypr((u * TAU).sin() * 0.5, 0.0, 0.0))], &[("body", Z * (u * PI).sin() * 0.1)]))
    })
    .unwrap();
    assert_eq!(c.tracks.len(), 2);
    assert_eq!(c.tracks[0].t.times.len(), 31);
    assert!((c.duration() - 1.0).abs() < 1e-5);
    let w = s.fk(&c.sample(&s, 0.25 * 30.0 / 30.0));
    let arm = s.find("l_arm").unwrap();
    let lift = Z * (0.25f32 * PI).sin() * 0.1;
    // 0.25 s is between frames 7 and 8, so compare on a frame
    let w8 = s.fk(&c.sample(&s, 8.0 / 30.0));
    let u = 8.0 / 30.0;
    let rest = s.fk(&s.rest_pose());
    let offset = s.tail(&rest, arm) - s.head(&rest, arm);
    near(s.tail(&w8, arm) - s.head(&w8, arm), ypr((u * TAU as f32).sin() * 0.5, 0.0, 0.0).rot(offset));
    assert!((s.head(&w, 0) - s.head(&rest, 0) - lift).len() < 2e-3);
    // looping wraps
    assert_eq!(c.sample(&s, 1.25), c.sample(&s, 0.25));

    let e = Clip::from_frames(&s, "open", 1.0, 30.0, true, |u| Ok(frame(&[("r_arm", ypr(0.0, u, 0.0))], &[]))).unwrap_err().0;
    assert!(e.contains("r_arm") && e.contains("does not loop"), "{e}");
    let e = Clip::from_frames(&s, "x", 1.0, 30.0, false, |_| Ok(frame(&[("wing", Quat::ID)], &[]))).unwrap_err().0;
    assert!(e.contains("wing"), "{e}");
    assert!(Clip::from_frames(&s, "x", 1e9, 30.0, false, |_| Ok(Frame::default())).is_err());
    assert!(Clip::from_frames(&s, "x", f32::NAN, 30.0, false, |_| Ok(Frame::default())).is_err());

    // a full turn keeps neighbouring quaternions on one side; a bone keyed only sometimes rests otherwise
    let c = Clip::from_frames(&s, "spin", 1.0, 24.0, true, |u| {
        Ok(if u > 0.4 && u < 0.6 { frame(&[("body", ypr(u * TAU, 0.0, 0.0)), ("l_arm", ypr(1.0, 0.0, 0.0))], &[]) } else { frame(&[("body", ypr(u * TAU, 0.0, 0.0))], &[]) })
    })
    .unwrap();
    for t in &c.tracks {
        assert_eq!(t.r.values.len(), 25);
        assert!(t.r.values.windows(2).all(|w| w[0].dot(w[1]) > 0.0 || t.bone != 0));
    }
}

#[test]
fn clip_editing() {
    let s = rig();
    let c = Clip::from_frames(&s, "a", 2.0, 30.0, false, |u| Ok(frame(&[("body", ypr(u * 2.0, 0.0, 0.0))], &[("body", X * u)]))).unwrap();
    let r = c.resample(10.0).unwrap();
    assert_eq!(r.tracks[0].r.times.len(), 21);
    assert_eq!(r.duration(), c.duration());
    let t = c.trim(0.5, 1.5).unwrap();
    assert_eq!(t.span(), (0.0, 1.0));
    near(t.sample(&s, 0.0)[0].t, c.sample(&s, 0.5)[0].t);
    assert!(c.trim(1.0, 9.0).is_err() && c.trim(1.0, 1.0).is_err());
    let mut l = c.clone();
    l.reduce(1e-3, 1e-4);
    assert_eq!((l.tracks[0].t.times.len(), l.duration()), (2, c.duration()));
    assert!(l.tracks[0].r.times.len() < 61);
    for i in 0..=40 {
        let (a, b) = (l.sample(&s, i as f32 * 0.05), c.sample(&s, i as f32 * 0.05));
        near(a[0].t, b[0].t);
        near(a[0].r.rot(Y), b[0].r.rot(Y));
    }
    assert!(!c.seam().closed());
    let mut o = c.clone();
    o.close_loop(1.0 / 30.0).unwrap();
    assert!(o.seam().closed() && o.looping);
    let kept = keep_clips(&[c.clone()], &[("walk", "a")]).unwrap();
    assert_eq!(kept[0].name, "walk");
    assert!(keep_clips(&[c.clone()], &[("walk", "b")]).unwrap_err().0.contains("there are: a"));
    let half = blend(&s.rest_pose(), &c.sample(&s, 2.0), 0.5);
    near(half[0].t - s.bones()[0].rest.t, s.bones()[0].rest.r.conj().rot(v3(0.0, 0.0, 0.0)) + X * 0.5);

    // files from outside: errors, not panics
    let mut bad = c.clone();
    bad.tracks[0].bone = 99;
    assert!(bad.check(&s).is_err());
    bad.sample(&s, 0.3);
    let mut bad = c.clone();
    bad.tracks[0].r.times.pop();
    assert!(bad.check(&s).is_err());
    bad.sample(&s, 9.0);
    let mut bad = c.clone();
    bad.tracks[0].t.times[3] = f32::NAN;
    assert!(bad.check(&s).is_err() && bad.resample(30.0).map(|c| c.sample(&s, f32::NAN)).is_ok());
}

#[test]
fn ik_reaches_and_bends_to_the_pole() {
    let d = BoneDef::new;
    // a slightly bent leg and a dead straight one
    for knee in [v3(0.0, -0.05, 0.5), v3(0.0, 0.0, 0.5)] {
        let s = Skeleton::from_defs(&[d("hip", None, Z * 1.2, Z), d("thigh", Some("hip"), Z, knee), d("shin", Some("thigh"), knee, v3(0.0, 0.0, 0.0))]).unwrap();
        let l = (knee - Z).len() + knee.len();
        for (target, pole) in [(v3(0.2, -0.3, 0.3), -Y), (v3(0.0, 0.4, 0.5), Y), (v3(-0.5, 0.0, 0.6), X), (Z * 0.2, -Y), (Z * 1.6, -Y)] {
            let mut p = s.rest_pose();
            let left = two_bone_ik(&s, &mut p, 2, target, Some(Z * 0.5 + pole * 3.0), 1.0).unwrap();
            assert!(left < 2e-3, "{target:?} {left}");
            let w = s.fk(&p);
            let (a, k) = (s.head(&w, 1), s.head(&w, 2));
            near(s.tail(&w, 1), k);
            let dir = (target - a).norm();
            let side = |v: V3| (v - dir * v.dot(dir)).norm();
            assert!(side(k - a).dot(side(Z * 0.5 + pole * 3.0 - a)) > 0.999, "{target:?} knee {k:?}");
            assert!(((k - a).len() - (knee - Z).len()).abs() < 1e-4);
        }
        let mut p = s.rest_pose();
        let left = two_bone_ik(&s, &mut p, 2, Z * -3.0, None, 1.0).unwrap();
        assert!((left - (4.0 - l)).abs() < 1e-3, "{left}");
        let mut p = s.rest_pose();
        two_bone_ik(&s, &mut p, 2, X, None, 0.0).unwrap();
        near(s.tail(&s.fk(&p), 2), v3(0.0, 0.0, 0.0));
        assert!(two_bone_ik(&s, &mut p, 0, X, None, 1.0).is_err());
        assert!(two_bone_ik(&s, &mut p, 2, v3(f32::NAN, 0.0, 0.0), None, 1.0).is_err());
    }
    let s = rig();
    let arm = s.find("l_arm").unwrap();
    for target in [v3(0.0, -2.0, 1.0), v3(3.0, 0.0, 2.0)] {
        let mut p = s.rest_pose();
        look_at(&s, &mut p, arm, None, target, 1.0).unwrap();
        let w = s.fk(&p);
        near((s.tail(&w, arm) - s.head(&w, arm)).norm(), (target - s.head(&w, arm)).norm());
    }
    let mut p = s.rest_pose();
    let w = s.fk(&p);
    let back = s.head(&w, arm) * 2.0 - s.tail(&w, arm);
    look_at(&s, &mut p, arm, None, back, 1.0).unwrap();
    let w = s.fk(&p);
    near((s.tail(&w, arm) - s.head(&w, arm)).norm(), (back - s.head(&w, arm)).norm());
    // baked poses become a clip with channels only for what moved
    let c = Clip::from_poses(&s, "look", 30.0, &[s.rest_pose(), p], false).unwrap();
    assert_eq!((c.tracks.len(), c.tracks[0].bone, c.tracks[0].t.times.len()), (1, arm, 0));
}

/// feet slide back for half a cycle and swing forward, lifted, for the other half
fn walk(s: &Skeleton, root_motion: f32) -> Clip {
    let foot = |u: f32| {
        let u = u.rem_euclid(1.0);
        if u < 0.5 { v3(0.0, -0.2 + 0.8 * u, 0.0) } else { v3(0.0, 0.2 - 0.8 * (u - 0.5), 0.15 * ((u - 0.5) * TAU).sin()) }
    };
    Clip::from_frames(s, "walk", 1.0, 60.0, root_motion == 0.0, |u| {
        let go = -Y * root_motion * u;
        Ok(frame(&[], &[("body", go + Z * 0.02 * (u * TAU * 2.0).sin()), ("l_foot", foot(u) - Z * 0.02 * (u * TAU * 2.0).sin()), ("r_foot", foot(u + 0.5) - Z * 0.02 * (u * TAU * 2.0).sin())]))
    })
    .unwrap()
}

#[test]
fn stride_and_in_place() {
    let s = rig();
    let w = walk(&s, 0.0).stride(&s, &["l_foot", "r_foot"], Z).unwrap();
    assert!((w.speed - 0.8).abs() < 0.03 && (w.length - 0.8).abs() < 0.03, "{w:?}");
    near(w.dir, -Y);
    let mut moving = walk(&s, 0.8);
    // with root motion the stance foot stands still: its offset cancels the body
    let w = moving.stride(&s, &["l_foot", "r_foot"], Z).unwrap();
    assert!((w.speed - 0.8).abs() < 0.03, "{w:?}");
    let t = moving.in_place(&s, &["body"], Z).unwrap();
    near(t.travel, -Y * 0.8);
    assert!((t.peak - 0.8).abs() < 1e-4);
    let start = s.head(&s.fk(&moving.sample(&s, 0.0)), 0);
    for i in 0..=20 {
        let time = i as f32 / 20.0;
        let p = s.head(&s.fk(&moving.sample(&s, time)), 0);
        assert!((p.x - start.x).abs() < 1e-4 && (p.y - start.y).abs() < 1e-4);
        assert!((p.z - start.z - 0.02 * (time * TAU * 2.0).sin()).abs() < 1e-3);
    }
    // a child listed with its parent is not moved twice
    let mut both = walk(&s, 0.8);
    both.in_place(&s, &["l_foot", "body"], Z).unwrap();
    let w = s.fk(&both.sample(&s, 0.25));
    let foot = s.find("l_foot").unwrap();
    assert!((s.head(&w, foot).y - s.head(&s.fk(&both.sample(&s, 0.0)), foot).y).abs() < 1e-4);
    // root motion keyed on the hips under a motionless root still counts, and hips that sway in place do not
    let d = BoneDef::new;
    let h = Skeleton::from_defs(&[d("root", None, V3::splat(0.0), Z * 0.2), d("body", Some("root"), Z, Z * 1.5), d("l_foot", Some("body"), v3(0.2, 0.0, 0.1), v3(0.2, -0.2, 0.0)), d("r_foot", Some("body"), v3(-0.2, 0.0, 0.1), v3(-0.2, -0.2, 0.0))]).unwrap();
    let w = walk(&h, 0.8).stride(&h, &["l_foot", "r_foot"], Z).unwrap();
    assert!((w.speed - 0.8).abs() < 0.03, "{w:?}");
    let still = Clip::from_frames(&s, "idle", 1.0, 30.0, true, |_| Ok(Frame::default())).unwrap();
    assert!(still.stride(&s, &["l_foot"], Z).is_err());
}

#[test]
fn mirror_swaps_sides() {
    let s = rig();
    let c = Clip::from_frames(&s, "a", 1.0, 30.0, false, |u| {
        Ok(frame(&[("body", ypr(0.3 * u, 0.2 * u, 0.1)), ("l_arm", ypr(0.5 * u, -u, 0.3)), ("l_fore", ypr(0.0, 0.4, u))], &[("l_arm", v3(0.1 * u, 0.2 * u, 0.3))]))
    })
    .unwrap();
    let m = c.mirror(&s, X).unwrap();
    let flip = |v: V3| v3(-v.x, v.y, v.z);
    let pair = |b: usize| {
        let n = &s.bones()[b].name;
        let other = if let Some(r) = n.strip_prefix("l_") { format!("r_{r}") } else if let Some(r) = n.strip_prefix("r_") { format!("l_{r}") } else { n.clone() };
        s.find(&other).unwrap()
    };
    for time in [0.0, 0.5, 1.0] {
        let (a, b) = (s.fk(&c.sample(&s, time)), s.fk(&m.sample(&s, time)));
        for i in 0..s.len() {
            near(s.head(&b, pair(i)), flip(s.head(&a, i)));
            near(s.tail(&b, pair(i)), flip(s.tail(&a, i)));
        }
    }
    let lop = Skeleton::from_defs(&[BoneDef::new("a", None, X, X + Z)]).unwrap();
    let c = Clip::from_frames(&lop, "a", 1.0, 2.0, false, |u| Ok(frame(&[("a", ypr(u, 0.0, 0.0))], &[]))).unwrap();
    assert!(c.mirror(&lop, X).unwrap_err().0.contains("no mirror twin"));
}

/// a small cloud around the rig
fn cloud(n: usize) -> Vec<V3> { (0..n).map(|i| { let f = |k: f32| (i as f32 * k).sin(); v3(f(1.7), 0.4 * f(2.9), 0.8 + f(0.37)) }).collect() }

#[test]
fn weights_and_skinning() {
    let s = rig();
    let pos = cloud(3000);
    let w = Influences::by_distance(&s, &pos, 4, 4.0).unwrap();
    for (j, w) in w.joints.iter().zip(&w.weights) {
        assert!((w.iter().sum::<f32>() - 1.0).abs() < 1e-5 && w.windows(2).all(|w| w[0] >= w[1]) && j.iter().all(|&j| (j as usize) < s.len()));
    }
    let foot = Influences::by_distance(&s, &[v3(0.2, -0.1, 0.05)], 2, 4.0).unwrap();
    assert_eq!(foot.joints[0][0] as usize, s.find("l_foot").unwrap());
    let posed = w.skin(&s.matrices(&s.rest_pose()), &pos).unwrap();
    for (a, b) in posed.iter().zip(&pos) { near(*a, *b); }

    let dense = [0.1, 0.5, 0.0, 0.2, 0.05, 0.15, /* unweighted */ 0.0, 0.0, 0.0, 0.0, 0.0, 0.0];
    let d = Influences::from_dense(&dense, 6, 4).unwrap();
    assert_eq!(d.joints[0], [1, 3, 5, 0]);
    assert!((d.weights[0][0] - 0.5 / 0.95).abs() < 1e-6 && d.weights[1] == [0.0; 4]);
    assert_eq!(Influences::from_dense(&dense, 6, 1).unwrap().weights[0], [1.0, 0.0, 0.0, 0.0]);
    assert_eq!(d.skin(&[M4::trs(X, Quat::ID, V3::splat(1.0)); 6], &[Z, Y]).unwrap(), [Z + X, Y]);
    assert!(Influences::from_dense(&dense, 5, 4).is_err() && Influences::from_dense(&dense, 6, 8).is_err());
    assert!(Influences::from_dense(&[-1.0], 1, 4).is_err());
    assert!(d.skin(&[M4::ID; 2], &[Z, Y]).is_err() && d.skin(&[M4::ID; 6], &[Z]).is_err());

    // normals follow the inverse transpose
    let one = Influences::from_dense(&[1.0], 1, 4).unwrap();
    let n = one.skin_normals(&[M4::trs(X, ypr(FRAC_PI_2, 0.0, 0.0), v3(2.0, 1.0, 1.0))], &[v3(1.0, 1.0, 0.0).norm()]).unwrap();
    near(n[0], v3(-1.0, 0.5, 0.0).norm());

    // transfer blends over the triangle and survives the mesh round trip
    let mut m = Mesh::new(vec![v3(0.0, 0.0, 0.0), v3(1.0, 0.0, 0.0), v3(0.0, 1.0, 0.0)], vec![[0, 1, 2]]);
    assert!(Influences::transfer(&m, &pos).unwrap_err().0.contains("joints"));
    let src = Influences::from_dense(&[1.0, 0.0, 0.0, 1.0, 0.0, 1.0], 2, 4).unwrap();
    src.write(&mut m).unwrap();
    assert_eq!(Influences::from_mesh(&m).unwrap(), src);
    let t = Influences::transfer(&m, &[v3(0.25, 0.25, 0.3), v3(-1.0, -1.0, 0.0)]).unwrap();
    assert_eq!((t.joints[0][0], t.joints[0][1], t.joints[1]), (0, 1, [0, 0, 0, 0]));
    assert!((t.weights[0][0] - 0.5).abs() < 1e-5 && t.weights[1] == [1.0, 0.0, 0.0, 0.0]);
    m.set("joints", base::Dom::Vert, 4, vec![0.5; 12]);
    assert!(Influences::from_mesh(&m).is_err());

    // by name onto another skeleton
    let d2 = BoneDef::new;
    let from = Skeleton::from_defs(&[d2("a", None, X, Y), d2("b", None, Y, Z)]).unwrap();
    let to = Skeleton::from_defs(&[d2("b", None, Y, Z), d2("z", None, X, Z), d2("a", None, X, Y)]).unwrap();
    let mut r = src.clone();
    r.remap(&from, &to).unwrap();
    assert_eq!((r.joints[0][0], r.joints[1][0]), (2, 0));
    assert!(src.clone().remap(&from, &s).unwrap_err().0.contains("no bone \"a\""));
}

#[test]
fn another_up_axis_and_unit_moves_everything_together() {
    let mut s = rig();
    let pos = cloud(500);
    let w = Influences::by_distance(&s, &pos, 4, 4.0).unwrap();
    let c = walk(&s, 0.8);
    let before = w.skin(&s.matrices(&c.sample(&s, 0.3)), &pos).unwrap();
    // z-up metres to y-up centimetres, shifted
    let m = M4::trs(v3(5.0, -2.0, 1.0), Quat::axis_angle(X, -FRAC_PI_2), V3::splat(100.0));
    let mut clips = [c];
    s.transform(&mut clips, m).unwrap();
    let after = w.skin(&s.matrices(&clips[0].sample(&s, 0.3)), &pos.iter().map(|&p| m.point(p)).collect::<Vec<_>>()).unwrap();
    for (a, b) in before.iter().zip(&after) { assert!((m.point(*a) - *b).len() < 2e-2, "{a:?} {b:?}"); }
    assert!(s.bones().iter().all(|b| (b.rest.s - V3::splat(1.0)).len() < 1e-4));
    assert!(s.transform(&mut [], M4::trs(X, Quat::ID, v3(1.0, 2.0, 1.0))).is_err());
}

#[test]
fn a_clip_lasts_the_seconds_asked_for() {
    let s = Skeleton::from_defs(&[BoneDef::new("a", None, V3::splat(0.0), Y)]).unwrap();
    for (seconds, fps) in [(0.95, 30.0), (0.55, 30.0), (0.25, 30.0), (0.001, 7.0), (1.5, 24.0)] {
        // the second bone key starts late, so that filling up is covered too
        let c = Clip::from_frames(&s, "x", seconds, fps, false, |u| Ok(frame(&[("a", ypr(u, 0.0, 0.0))], &if u < 0.5 { vec![] } else { vec![("a", X)] }))).unwrap();
        assert!((c.duration() - seconds).abs() < 1e-6, "{} for {seconds}", c.duration());
        assert!(c.tracks[0].t.times.windows(2).all(|t| t[1] > t[0]) && c.tracks[0].t.times[0] == 0.0);
    }
}
