//! Skeletons, weights and clips as script values, in authoring space (metres, z up, front -y). Angles are degrees, times seconds.
//! `k.asset(rig=..)` asks [`attach`]; a loaded file's skin comes in through [`from_scene`] and its changed clips go back by [`to_scene`].
use crate::field::{above0, fin, numbers};
use crate::mesh::{self, count, geo, vec};
use crate::scene::{dict, nums};
use crate::table::{api, Entry};
use crate::raise;
use ::rig::{look_at, two_bone_ik, ypr, Bone, BoneDef, Channel, Clip, Frame, Influences, Skeleton, Track, Xf, MAX_FRAMES};
use base::{v3, Dom, Mesh, Quat, V3, M4};
use script::{Args, Exc, Host, Res, Value, Vm};
use std::cell::RefCell;
use std::rc::Rc;

struct Data {
    skel: Skeleton,
    /// the flag marks what a script made or changed: only that is written back into a file
    clips: Vec<(Clip, bool)>,
    /// from the file's space of its skin to authoring space; None for a rig a script built
    turn: Option<M4>,
}
/// The host object `Rig`.
struct Rig(Rc<RefCell<Data>>);

/// signature and help of the methods, for the docs; a test holds them to what the calls bind
pub(crate) const METHODS: &[(&str, &str)] = &[
    ("head(bone)", "start of a bone"),
    ("tail(bone)", "end of a bone"),
    ("parent(bone)", "name of the parent bone or None"),
    ("duration(clip)", "seconds of a clip"),
    ("clip(name, seconds, fn, loop=True, fps=30)", "records fn(u), u from 0 to 1 -> {bone: turn}, turn = (yaw, pitch, roll) in degrees, a quaternion (x, y, z, w) or {'rot': either, 'at': metres, 'scale': factor}. The axes are those of the asset whichever way the bone points, and turn with its parent: yaw about +z (counter-clockwise from above), pitch about +x (what points to the front, -y, dips), roll about +y (the top goes to +x). 'at' moves the bone from its rest place, in the turned frame of the parent. Beside bones: 'at': (x, y, z) moves the first root; 'ik': {lower bone: target or (target, pole)} bends it and its parent until its tip is at the target, the joint towards pole; 'look': {bone: target} points a bone at it; targets are points of the asset"),
    ("remove(clip)", "drops a clip"),
    ("pose(clip=None, t=0)", "bone positions at time t"),
    ("weights(mesh, weights=None, power=4, max=4)", "a copy of the mesh with 'joints' and 'weights' for this rig: by distance, or from weights = {bone: value per point}"),
    ("skin(mesh, clip=None, t=0)", "the mesh posed at time t"),
    ("mirror(clip, name=None, axis='x')", "the clip for the other side"),
    ("retime(clip, seconds=None, start=None, end=None, fps=None, name=None)", "resamples or cuts a clip"),
    ("reduce(clip, angle=0.1, dist=0.0005)", "drops keys that add less than this"),
    ("in_place(clip, bones)", "takes the travel out of a clip"),
    ("stride(clip, feet)", "ground speed of a walk"),
];

pub(crate) const API: &[Entry] = api! {
    "Rig(bones, roll=None)", "skeleton from {bone: (head, tail, parent)} (parent None or left out for a root), roll in degrees (one number or {bone: degrees}). Then r.clip(name, seconds, fn, loop=True, fps=30), r.weights(mesh), r.skin(mesh, clip, t), r.pose(clip, t), r.mirror, r.retime, r.stride, r.in_place, r.reduce, r.remove; use as @k.asset(rig=r) or return it as 'rig'" =>
        f |vm, [bones, roll]| { let skel = skeleton(vm, &bones, &roll)?; Ok(Value::host(Rig(Rc::new(RefCell::new(Data { skel, clips: vec![], turn: None }))))) };
};

fn skeleton(vm: &mut Vm, bones: &Value, roll: &Value) -> Res<Skeleton> {
    let Value::Dict(d) = bones else { raise!("TypeError", "Rig takes a dict {{bone: (head, tail, parent)}}, not {}", bones.type_name()) };
    let items: Vec<(Value, Value)> = d.d.borrow().iter().map(|(k, v)| (k.clone(), v.clone())).collect();
    let mut rolls: Vec<(String, f32)> = vec![];
    let mut every = 0.0;
    if let Value::Dict(r) = roll {
        let l: Vec<(Value, Value)> = r.d.borrow().iter().map(|(k, v)| (k.clone(), v.clone())).collect();
        for (k, v) in l { rolls.push((k.text("bone")?.into(), fin(&v, "roll")?)); }
        if let Some(r) = rolls.iter().find(|r| !items.iter().any(|b| b.0.as_str() == Some(&r.0))) { raise!("KeyError", "roll names the bone '{}', which the rig does not have", r.0); }
    } else if !roll.is_none() { every = fin(roll, "roll")?; }
    let mut defs = vec![];
    for (name, v) in items {
        let name = name.text("bone name")?.to_string();
        let l = vm.collect(&v)?;
        let (head, tail, parent) = match &l[..] { [h, t] => (h, t, None), [h, t, p] => (h, t, if p.is_none() { None } else { Some(p.text("parent")?.to_string()) }), _ => raise!("ValueError", "bone '{name}' must be (head, tail) or (head, tail, parent)") };
        let (head, tail) = (vec(vm, head, "head")?, vec(vm, tail, "tail")?);
        if !((tail - head).len() > 1e-6) { raise!("ValueError", "bone '{name}': head and tail are the same point"); }
        let roll = rolls.iter().find(|r| r.0 == name).map_or(every, |r| r.1).to_radians();
        defs.push(BoneDef { name, parent, head, tail, roll, deform: true });
    }
    Ok(Skeleton::from_defs(&defs)?)
}

/// What one call of a clip function asked for.
#[derive(Default)]
struct Ask { frame: Frame, ik: Vec<(usize, V3, Option<V3>)>, look: Vec<(usize, V3)> }

fn entries(v: &Value, what: &str) -> Res<Vec<(String, Value)>> {
    let Value::Dict(d) = v else { raise!("TypeError", "{what} must be a dict, not {}", v.type_name()) };
    let l: Vec<(Value, Value)> = d.d.borrow().iter().map(|(k, v)| (k.clone(), v.clone())).collect();
    l.into_iter().map(|(k, v)| Ok((k.text("bone")?.to_string(), v))).collect()
}
/// (yaw, pitch, roll) in degrees, or a quaternion x y z w
fn turning(vm: &mut Vm, v: &Value) -> Res<Quat> {
    let a = np::to_array(vm, v)?;
    // `numbers` takes three at most
    let n = if a.shape() == [4] { a.to_vec::<f32>() } else { numbers(vm, v, "rot")? };
    if !n.iter().all(|x| x.is_finite()) { raise!("ValueError", "rot must be finite"); }
    match n[..] {
        [y, p, r] => Ok(ypr(y.to_radians(), p.to_radians(), r.to_radians())),
        [x, y, z, w] if x * x + y * y + z * z + w * w > 1e-12 => Ok(Quat { x, y, z, w }.norm()),
        _ => raise!("ValueError", "rot must be (yaw, pitch, roll) in degrees or a quaternion (x, y, z, w)"),
    }
}
fn ask(vm: &mut Vm, skel: &Skeleton, v: &Value) -> Res<Ask> {
    let mut a = Ask::default();
    for (name, v) in entries(v, "what a clip function returns")? {
        match &name[..] {
            "at" => {
                let Some(&root) = skel.order().first() else { continue };
                let p = vec(vm, &v, "at")?;
                a.frame.mov.push((skel.bones()[root].name.clone(), p));
            }
            "ik" => for (bone, t) in entries(&v, "ik")? {
                let bone = skel.find(&bone)?;
                let pair = match &t { Value::Tuple(_) | Value::List(_) => { let l = vm.collect(&t)?; if l.len() == 2 && l[0].as_f64().is_none() { Some(l) } else { None } } _ => None };
                let (target, pole) = match pair { Some(l) => (vec(vm, &l[0], "ik target")?, Some(vec(vm, &l[1], "ik pole")?)), None => (vec(vm, &t, "ik target")?, None) };
                a.ik.push((bone, target, pole));
            },
            "look" => for (bone, t) in entries(&v, "look")? { let p = vec(vm, &t, "look target")?; a.look.push((skel.find(&bone)?, p)); },
            _ => {
                skel.find(&name)?;
                if let Value::Dict(_) = v {
                    for (k, x) in entries(&v, &name)? {
                        match &k[..] {
                            "rot" => { let q = turning(vm, &x)?; a.frame.rot.push((name.clone(), q)); }
                            "at" => { let p = vec(vm, &x, "at")?; a.frame.mov.push((name.clone(), p)); }
                            "scale" => { let s = if x.as_f64().is_some() { V3::splat(fin(&x, "scale")?) } else { vec(vm, &x, "scale")? }; a.frame.scale.push((name.clone(), s)); }
                            o => raise!("ValueError", "bone '{name}': unknown key '{o}'; rot, at or scale"),
                        }
                    }
                } else { let q = turning(vm, &v)?; a.frame.rot.push((name, q)); }
            }
        }
    }
    Ok(a)
}

fn make_clip(vm: &mut Vm, skel: &Skeleton, name: &str, seconds: f32, fps: f32, looping: bool, f: &Value) -> Res<Clip> {
    let frames = (seconds as f64 * fps as f64).round().max(1.0);
    if frames >= MAX_FRAMES as f64 || frames * skel.len() as f64 > 4e6 { raise!("ValueError", "{seconds} s at {fps} fps is too long for {} bones", skel.len()); }
    let n = frames as usize;
    let mut asks = vec![];
    for i in 0..=n { let v = vm.call(f, vec![Value::Float(i as f64 / n as f64)])?; asks.push(ask(vm, skel, &v)?); }
    let solved = asks.iter().any(|a| !a.ik.is_empty() || !a.look.is_empty());
    let mut next = asks.iter_mut();
    let clip = Clip::from_frames(skel, name, seconds, fps, looping && !solved, |_| Ok(std::mem::take(&mut next.next().expect("one per frame").frame)))?;
    if !solved { return Ok(clip); }
    // solvers work on the finished pose of each key
    let mut poses = vec![];
    for (i, a) in asks.iter().enumerate() {
        // the base clip has its keys at i / fps, which is not seconds * i / n when seconds * fps is no whole number
        let mut pose = clip.sample(skel, i as f32 / fps);
        for &(bone, target, pole) in &a.ik { two_bone_ik(skel, &mut pose, bone, target, pole, 1.0)?; }
        for &(bone, target) in &a.look { look_at(skel, &mut pose, bone, None, target, 1.0)?; }
        poses.push(pose);
    }
    let clip = Clip::from_poses(skel, name, n as f32 / seconds, &poses, looping)?;
    let s = clip.seam();
    if looping && !s.closed() {
        raise!("ValueError", "clip {name:?} does not loop: bone {:?} differs between u=0 and u=1 by {:.4} rad, {:.4} m, scale {:.4}; make f(0) equal f(1) or pass loop=False", skel.bones()[s.bone].name, s.angle, s.dist, s.scale);
    }
    Ok(clip)
}

impl Data {
    fn find(&self, v: &Value) -> Res<usize> {
        let name = v.text("clip")?;
        match self.clips.iter().position(|c| c.0.name == name) { Some(i) => Ok(i), None => raise!("KeyError", "the rig has no clip '{name}'{}", script::suggest(name, self.clips.iter().map(|c| &c.0.name[..]), true)) }
    }
    fn put(&mut self, c: Clip) { match self.clips.iter_mut().find(|x| x.0.name == c.name) { Some(x) => *x = (c, true), None => self.clips.push((c, true)) } }
}

fn influences(d: &Data, m: &Mesh) -> Res<Influences> {
    Ok(if m.attr("joints").is_some() { Influences::from_mesh(m)? } else { Influences::by_distance(&d.skel, &m.pos, 4, 4.0)? })
}

impl Host for Rig {
    fn type_name(&self) -> &str { "Rig" }
    fn repr(&self) -> String { let d = self.0.borrow(); format!("<Rig {} bones, {} clips>", d.skel.len(), d.clips.len()) }
    fn dir(&self) -> Vec<&str> { vec!["bones", "clips", "head", "tail", "parent", "clip", "remove", "pose", "weights", "skin", "mirror", "retime", "in_place", "stride", "reduce", "duration"] }
    fn getattr(&self, _me: &Value, _vm: &mut Vm, name: &str) -> Res<Value> {
        let d = self.0.clone();
        let m = |name: &'static str, f: Box<dyn Fn(&mut Vm, Rc<RefCell<Data>>, Args) -> Res<Value>>| { let d = d.clone(); Value::native(name, move |vm, a| f(vm, d.clone(), a)) };
        let end = |v: Value, d: &Data, tip: bool| -> Res<Value> { let b = d.skel.find(v.text("bone")?)?; let w = d.skel.fk(&d.skel.rest_pose()); let p = if tip { d.skel.tail(&w, b) } else { d.skel.head(&w, b) }; Ok(nums(&[p.x, p.y, p.z])) };
        Ok(match name {
            "bones" => Value::list(d.borrow().skel.bones().iter().map(|b| Value::str(&b.name)).collect()),
            "clips" => Value::list(d.borrow().clips.iter().map(|c| Value::str(&c.0.name)).collect()),
            "head" => m("head", Box::new(move |_, d, a| { let [b] = a.bind("head(bone)")?; end(b, &d.borrow(), false) })),
            "tail" => m("tail", Box::new(move |_, d, a| { let [b] = a.bind("tail(bone)")?; end(b, &d.borrow(), true) })),
            "parent" => m("parent", Box::new(|_, d, a| { let [b] = a.bind("parent(bone)")?; let d = d.borrow(); let i = d.skel.find(b.text("bone")?)?; Ok(d.skel.bones()[i].parent.map_or(Value::None, |p| Value::str(&d.skel.bones()[p].name))) })),
            "duration" => m("duration", Box::new(|_, d, a| { let [c] = a.bind("duration(clip)")?; let d = d.borrow(); let i = d.find(&c)?; Ok(Value::Float(d.clips[i].0.duration() as f64)) })),
            "clip" => m("clip", Box::new(|vm, d, a| {
                let [name, seconds, f, looping, fps] = a.bind("clip(name, seconds, fn, loop=True, fps=30)")?;
                let (seconds, fps) = (above0(&seconds, "seconds")?, above0(&fps, "fps")?);
                let name = name.text("name")?.to_string();
                let looping = vm.truth(&looping)?;
                // the function may look at the rig, so nothing is borrowed while it runs
                let skel = d.borrow().skel.clone();
                let c = make_clip(vm, &skel, &name, seconds, fps, looping, &f)?;
                d.borrow_mut().put(c);
                Ok(Value::None) })),
            "remove" => m("remove", Box::new(|_, d, a| { let [c] = a.bind("remove(clip)")?; let mut d = d.borrow_mut(); let i = d.find(&c)?; d.clips.remove(i); Ok(Value::None) })),
            "pose" => m("pose", Box::new(|_, d, a| {
                let [c, t] = a.bind("pose(clip=None, t=0)")?;
                let d = d.borrow();
                let pose = if c.is_none() { d.skel.rest_pose() } else { d.clips[d.find(&c)?].0.sample(&d.skel, fin(&t, "t")?) };
                let w = d.skel.fk(&pose);
                let mut out = script::Dict::default();
                for (i, b) in d.skel.bones().iter().enumerate() {
                    let (h, t) = (d.skel.head(&w, i), d.skel.tail(&w, i));
                    out.set_str(&b.name, dict([("head", nums(&[h.x, h.y, h.z])), ("tail", nums(&[t.x, t.y, t.z]))]));
                }
                Ok(Value::dict(out)) })),
            "weights" => m("weights", Box::new(|vm, d, a| {
                let [mesh, weights, power, max] = a.bind("weights(mesh, weights=None, power=4, max=4)")?;
                let g = geo(&mesh)?;
                let mut out: Mesh = (*g.get()?).clone();
                let (power, max) = (above0(&power, "power")?, count(&max, "max", 4)?.max(1));
                let d = d.borrow();
                let (n, bones) = (out.pos.len(), d.skel.len());
                let inf = if weights.is_none() { Influences::by_distance(&d.skel, &out.pos, max, power)? } else {
                    let dense = if let Value::Dict(_) = weights {
                        if n.saturating_mul(bones) > 1 << 26 { raise!("ValueError", "too many vertices times bones for a weight table"); }
                        let mut dense = vec![0.0; n * bones];
                        for (bone, v) in entries(&weights, "weights")? {
                            let b = d.skel.find(&bone)?;
                            let w = np::to_array(vm, &v)?.to_vec::<f32>();
                            if w.len() != n && w.len() != 1 { raise!("ValueError", "weights['{bone}'] has {} values, the mesh {n} vertices", w.len()); }
                            for i in 0..n { dense[i * bones + b] = w[if w.len() == 1 { 0 } else { i }]; }
                        }
                        dense
                    } else {
                        let a = np::to_array(vm, &weights)?;
                        if a.shape() != [n, bones] { raise!("ValueError", "weights must be {n} vertices x {bones} bones (or a dict of bone: values), got {:?}", a.shape()); }
                        a.to_vec::<f32>()
                    };
                    Influences::from_dense(&dense, bones, max)?
                };
                inf.write(&mut out)?;
                let mats = g.mats.borrow().clone();
                Ok(mesh::new(out, mats)) })),
            "skin" => m("skin", Box::new(|_, d, a| {
                let [mesh, c, t] = a.bind("skin(mesh, clip=None, t=0)")?;
                let g = geo(&mesh)?;
                let mut out: Mesh = (*g.get()?).clone();
                let d = d.borrow();
                let pose = if c.is_none() { d.skel.rest_pose() } else { d.clips[d.find(&c)?].0.sample(&d.skel, fin(&t, "t")?) };
                let (inf, mats) = (influences(&d, &out)?, d.skel.matrices(&pose));
                out.pos = inf.skin(&mats, &out.pos)?;
                // stored normals are of the rest shape
                if let Some(a) = out.attrs.iter_mut().find(|a| a.name == "normal" && a.dom == Dom::Vert && a.n == 3) {
                    let n: Vec<V3> = a.data.chunks_exact(3).map(|c| v3(c[0], c[1], c[2])).collect();
                    a.data = inf.skin_normals(&mats, &n)?.iter().flat_map(|n| [n.x, n.y, n.z]).collect();
                } else { out.attrs.retain(|a| a.name != "normal" && a.name != "tangent"); }
                let mats = g.mats.borrow().clone();
                Ok(mesh::new(out, mats)) })),
            "mirror" => m("mirror", Box::new(|_, d, a| {
                let [c, name, axis] = a.bind("mirror(clip, name=None, axis='x')")?;
                let n = [v3(1.0, 0.0, 0.0), v3(0.0, 1.0, 0.0), v3(0.0, 0.0, 1.0)][mesh::axis(&axis)?];
                let mut d = d.borrow_mut();
                let i = d.find(&c)?;
                let mut out = d.clips[i].0.mirror(&d.skel, n)?;
                out.name = if name.is_none() { format!("{}_mirror", d.clips[i].0.name) } else { name.text("name")?.into() };
                d.put(out);
                Ok(Value::None) })),
            "retime" => m("retime", Box::new(|_, d, a| {
                let [c, seconds, start, stop, fps, name] = a.bind("retime(clip, seconds=None, start=None, end=None, fps=None, name=None)")?;
                let mut d = d.borrow_mut();
                let mut out = d.clips[d.find(&c)?].0.clone();
                if !start.is_none() || !stop.is_none() {
                    let (a, b) = out.span();
                    out = out.trim(if start.is_none() { a } else { fin(&start, "start")? }, if stop.is_none() { b } else { fin(&stop, "end")? })?;
                }
                if !fps.is_none() { out = out.resample(above0(&fps, "fps")?)?; }
                if !seconds.is_none() {
                    let (s, dur) = (above0(&seconds, "seconds")?, out.duration());
                    if !(dur > 0.0) { raise!("ValueError", "the clip has no length to stretch"); }
                    let k = s / dur;
                    for t in &mut out.tracks { for x in t.t.times.iter_mut().chain(&mut t.r.times).chain(&mut t.s.times) { *x *= k; } }
                }
                if !name.is_none() { out.name = name.text("name")?.into(); }
                d.put(out);
                Ok(Value::None) })),
            "reduce" => m("reduce", Box::new(|_, d, a| {
                let [c, angle, dist] = a.bind("reduce(clip, angle=0.1, dist=0.0005)")?;
                let mut d = d.borrow_mut();
                let i = d.find(&c)?;
                d.clips[i].0.reduce(fin(&angle, "angle")?.to_radians(), fin(&dist, "dist")?);
                d.clips[i].1 = true;
                Ok(Value::None) })),
            "in_place" => m("in_place", Box::new(|vm, d, a| {
                let [c, bones] = a.bind("in_place(clip, bones)")?;
                let names = vm.collect(&bones)?;
                let names = names.iter().map(|v| v.text("bone")).collect::<Res<Vec<_>>>()?;
                let mut d = d.borrow_mut();
                let i = d.find(&c)?;
                let Data { skel, clips, .. } = &mut *d;
                let t = clips[i].0.in_place(skel, &names, v3(0.0, 0.0, 1.0))?;
                clips[i].1 = true;
                Ok(dict([("travel", nums(&[t.travel.x, t.travel.y, t.travel.z])), ("peak", Value::Float(t.peak as f64))])) })),
            "stride" => m("stride", Box::new(|vm, d, a| {
                let [c, feet] = a.bind("stride(clip, feet)")?;
                let names = vm.collect(&feet)?;
                let names = names.iter().map(|v| v.text("bone")).collect::<Res<Vec<_>>>()?;
                let d = d.borrow();
                let s = d.clips[d.find(&c)?].0.stride(&d.skel, &names, v3(0.0, 0.0, 1.0))?;
                Ok(dict([("speed", Value::Float(s.speed as f64)), ("dir", nums(&[s.dir.x, s.dir.y, s.dir.z])), ("planted", Value::Float(s.planted as f64)), ("length", Value::Float(s.length as f64))])) })),
            _ => return Err(self.no_attr(name)),
        })
    }
}

/// Whether the value is a rig.
pub(crate) fn is_rig(v: &Value) -> bool { v.as_host::<Rig>().is_some() }

/// Puts a rig and its clips on an asset.
pub(crate) fn attach(_vm: &mut Vm, a: &mut pipe::Asset, rig: &Value) -> Res<()> {
    let Some(r) = rig.as_host::<Rig>() else { raise!("TypeError", "rig= takes a k.Rig, not {}", rig.type_name()) };
    let d = r.0.borrow();
    a.rig = Some(d.skel.clone());
    a.clips = d.clips.iter().map(|c| c.0.clone()).collect();
    Ok(())
}

/// glTF's y up to z up
fn upright() -> M4 { M4([[1.0, 0.0, 0.0, 0.0], [0.0, 0.0, 1.0, 0.0], [0.0, -1.0, 0.0, 0.0], [0.0, 0.0, 0.0, 1.0]]) }

/// Skin number `skin` of a file, with every animation of its joints, as a rig in authoring space.
pub(crate) fn from_scene(s: &gltf::Scene, skin: usize) -> Res<Value> {
    let Some(k) = s.skins.get(skin) else { raise!("IndexError", "the scene has {} skins, not one with number {skin}", s.skins.len()) };
    let bone_of = |node: usize| k.joints.iter().position(|&j| j == node);
    let (mut bones, mut above) = (vec![], None);
    for &j in &k.joints {
        let n = &s.nodes[j];
        let parent = n.parent.and_then(bone_of);
        if parent.is_none() {
            let mut p = n.parent;
            while let Some(x) = p { if bone_of(x).is_some() { raise!("ValueError", "joint '{}' hangs below another joint through a node that is not one; such a skeleton cannot be edited", n.name); } p = s.nodes[x].parent; }
            if above.is_some_and(|a| a != n.parent) { raise!("ValueError", "the roots of the skin hang under different nodes; such a skeleton cannot be edited"); }
            above = Some(n.parent);
        }
        // kiln writes where the last bone of a chain ends; without it the tip is a guess
        let tip: Vec<f32> = n.extras.get("_tail").map_or(vec![], |t| t.arr().iter().filter_map(|x| x.num()).map(|x| x as f32).collect());
        let tail = if let [x, y, z] = tip[..] { v3(x, y, z) } else { V3::default() };
        bones.push(Bone { name: n.name.clone(), parent, rest: Xf { t: n.t, r: n.r, s: n.s }, tail: if tail.finite() { tail } else { V3::default() }, deform: true });
    }
    let mut skel = Skeleton::new(bones)?;
    if !k.ibm.is_empty() { skel.set_inverse_binds(k.ibm.clone())?; }
    let mut clips = vec![];
    for c in &s.clips {
        let mut tracks: Vec<Track> = vec![];
        for ch in &c.channels {
            let Some(bone) = bone_of(ch.node) else { continue };
            let i = match tracks.iter().position(|t| t.bone == bone) { Some(i) => i, None => { tracks.push(Track { bone, t: Channel::default(), r: Channel::default(), s: Channel::default() }); tracks.len() - 1 } };
            let width = match ch.path { gltf::Path::R => 4, gltf::Path::Weights => continue, _ => 3 };
            // cubic keys are (in tangent, value, out tangent); the values alone are kept
            let cubic = ch.interp == gltf::Interp::Cubic;
            let keys = ch.values.chunks_exact(if cubic { width * 3 } else { width }).map(|c| &c[if cubic { width } else { 0 }..][..width]);
            let step = ch.interp == gltf::Interp::Step;
            match ch.path {
                gltf::Path::R => tracks[i].r = Channel { times: ch.times.clone(), values: keys.map(|v| Quat { x: v[0], y: v[1], z: v[2], w: v[3] }).collect(), step },
                path => { let c = Channel { times: ch.times.clone(), values: keys.map(|v| v3(v[0], v[1], v[2])).collect(), step }; if path == gltf::Path::T { tracks[i].t = c } else { tracks[i].s = c } }
            }
        }
        if !tracks.is_empty() { clips.push(Clip { name: c.name.clone(), looping: false, tracks }); }
    }
    let world = s.world()?;
    let turn = above.flatten().map_or(upright(), |p| upright() * world[p]);
    skel.transform(&mut clips, turn)?;
    let clips = clips.into_iter().map(|mut c| { c.looping = c.seam().closed(); (c, false) }).collect();
    Ok(Value::host(Rig(Rc::new(RefCell::new(Data { skel, clips, turn: Some(turn) })))))
}

/// Writes the clips a script made or changed back into the file, over clips of the same name; channels of other nodes stay.
pub(crate) fn to_scene(s: &mut gltf::Scene, rig: &Value) -> Res<()> {
    let Some(r) = rig.as_host::<Rig>() else { raise!("TypeError", "set_rig takes the rig from s.rig(), not {}", rig.type_name()) };
    let d = r.0.borrow();
    // a rig built by a script is in authoring space too
    let back = d.turn.unwrap_or_else(upright).inv();
    let mut skel = d.skel.clone();
    let mut clips: Vec<Clip> = d.clips.iter().filter(|c| c.1).map(|c| c.0.clone()).collect();
    skel.transform(&mut clips, back)?;
    let nodes = skel.bones().iter().map(|b| s.find(&b.name)).collect::<base::Res<Vec<_>>>().map_err(|e| Exc::new("ValueError", format!("the scene lacks a node for a bone of the rig: {e}")))?;
    for c in clips {
        let at = s.clips.iter().position(|x| x.name == c.name);
        let mut channels: Vec<gltf::Channel> = at.map_or(vec![], |i| s.clips[i].channels.iter().filter(|x| !nodes.contains(&x.node) || x.path == gltf::Path::Weights).cloned().collect());
        for t in &c.tracks {
            let node = nodes[t.bone];
            let mut put = |path, times: &[f32], step: bool, values: Vec<f32>| if !times.is_empty() { channels.push(gltf::Channel { node, path, interp: if step { gltf::Interp::Step } else { gltf::Interp::Linear }, times: times.to_vec(), values }) };
            put(gltf::Path::T, &t.t.times, t.t.step, t.t.values.iter().flat_map(|v| [v.x, v.y, v.z]).collect());
            put(gltf::Path::R, &t.r.times, t.r.step, t.r.values.iter().flat_map(|q| [q.x, q.y, q.z, q.w]).collect());
            put(gltf::Path::S, &t.s.times, t.s.step, t.s.values.iter().flat_map(|v| [v.x, v.y, v.z]).collect());
        }
        match at { Some(i) => s.clips[i].channels = channels, None => s.clips.push(gltf::Clip { name: c.name, channels, extras: base::Json::Null }) }
    }
    Ok(())
}
