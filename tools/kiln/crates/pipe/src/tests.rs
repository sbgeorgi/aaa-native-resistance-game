use super::*;
use base::{v2, Image, Quat};
use field::{Graph, Op};
use std::cell::RefCell;
use std::rc::Rc;

type G = Rc<RefCell<Graph>>;
fn graph() -> G { Rc::new(RefCell::new(Graph::default())) }
fn set(s: &str) -> Class { Class::default().merge(&Json::parse(s).unwrap()).unwrap() }
/// small and quick
fn quick() -> Class { set(r#"{"tris": 800, "size": 128, "samples": 2, "ao_rays": 8, "fill": 0.5, "ao_radius": 0.1}"#) }
fn go(a: &Asset, c: &Class) -> Built { build(a, c, &Ctx::default()).unwrap() }
fn err(a: &Asset, c: &Class) -> String { build(a, c, &Ctx::default()).err().expect("must fail").0 }
fn glb(b: &Built, k: usize) -> gltf::Scene { gltf::read(&b.files[k].1).unwrap() }
fn image(s: &gltf::Scene, name: &str) -> Image {
    let i = s.images.iter().find(|i| i.name == name).unwrap_or_else(|| panic!("no image {name}"));
    if i.mime == "image/webp" { webp::decode(&i.bytes).unwrap() } else { img::png_decode(&i.bytes).unwrap() }
}
fn mean(i: &Image) -> [f32; 4] { let mut s = [0.0; 4]; for p in i.px.chunks_exact(i.ch) { for k in 0..i.ch { s[k] += p[k] as f32; } } s.map(|v| v / (i.w * i.h) as f32) }
fn tris(s: &gltf::Scene) -> usize { s.meshes.iter().flat_map(|g| &g.prims).map(|p| p.mesh.tri.len()).sum() }

fn cube(h: V3) -> Mesh {
    let pos = (0..8).map(|i| v3(if i & 1 == 0 { -h.x } else { h.x }, if i & 2 == 0 { -h.y } else { h.y }, if i & 4 == 0 { -h.z } else { h.z })).collect();
    Mesh::new(pos, vec![[0, 2, 3], [0, 3, 1], [4, 5, 7], [4, 7, 6], [0, 1, 5], [0, 5, 4], [2, 6, 7], [2, 7, 3], [0, 4, 6], [0, 6, 2], [1, 3, 7], [1, 7, 5]])
}
/// a closed grid, or a tube with open ends
fn grid(n: usize, m: usize, ends: bool, f: impl Fn(f32, f32) -> V3) -> Mesh {
    let pos = (0..n).flat_map(|i| (0..m).map(move |j| (i, j))).map(|(i, j)| f(i as f32 / (n - ends as usize) as f32, j as f32 / m as f32)).collect();
    let at = |i: usize, j: usize| ((i % n) * m + j % m) as u32;
    Mesh::new(pos, (0..n - ends as usize).flat_map(|i| (0..m).flat_map(move |j| [[at(i, j), at(i + 1, j), at(i + 1, j + 1)], [at(i, j), at(i + 1, j + 1), at(i, j + 1)]])).collect())
}
fn torus(n: usize, m: usize) -> Mesh {
    let t = std::f32::consts::TAU;
    grid(n, m, false, |u, v| { let r = 0.4 + 0.12 * (v * t).cos(); v3(r * (u * t).cos(), r * (u * t).sin(), 0.12 * (v * t).sin()) })
}
/// brown rings around z, with grain in the height
fn wood(g: &G) -> Mat {
    let mut m = Mat::new("wood", g);
    let mut b = g.borrow_mut();
    let p = b.p();
    let k = b.konst(60.0);
    let w = b.op(Op::Mul, &[p[2], k]);
    let s = b.op(Op::Sin, &[w]);
    let (half, dark) = (b.konst(0.5), b.konst3(v3(0.12, 0.05, 0.02)));
    let t = { let x = b.op(Op::Mul, &[s, half]); b.op(Op::Add, &[x, half]) };
    let light = b.konst3(v3(0.45, 0.25, 0.1));
    m.base = Some(b.mix3(dark, light, t));
    m.rough = Some(b.konst(0.8));
    let deep = b.konst(0.005);
    m.height = Some(b.op(Op::Mul, &[s, deep]));
    drop(b);
    m
}
fn metal(g: &G) -> Mat { let mut m = Mat::new("metal", g); let mut b = g.borrow_mut(); m.base = Some(b.konst3(v3(0.7, 0.7, 0.75))); m.rough = Some(b.konst(0.25)); m.metal = Some(b.konst(1.0)); drop(b); m }
fn wooden_box() -> Asset {
    let mut a = Asset::new("box");
    let m = geo::bevel(&cube(v3(0.5, 0.3, 0.2)), 0.04, 3, 30.0).unwrap();
    a.nodes.push(Node::new("base", Part::new(m, vec![wood(&graph())])));
    a
}
fn chest() -> Asset {
    let mut a = Asset::new("chest");
    let g = graph();
    a.nodes.push(Node::new("base", Part::new(cube(v3(0.4, 0.3, 0.2)), vec![wood(&g)])));
    let mut lid = Node::new("lid", Part::new(cube(v3(0.4, 0.3, 0.05)), vec![metal(&g)]));
    lid.at = v3(0.0, 0.3, 0.25);
    lid.extras = Json::obj([("hinge", "x".into())]);
    a.nodes.push(lid);
    let mut s = Node::new("socket", None);
    s.parent = Some("lid".into());
    s.at = v3(0.0, -0.3, 0.1);
    a.nodes.push(s);
    a
}
fn worm() -> Asset {
    let mut a = Asset::new("worm");
    let t = std::f32::consts::TAU;
    let body = grid(60, 24, true, |u, v| { let r = 0.1 * (1.0 - (2.0 * u - 1.0).powi(4)).max(0.02); v3(r * (v * t).cos(), u * 2.0 - 1.0, r * (v * t).sin() + 0.1) });
    let mut body = body;
    body.tri.iter_mut().for_each(|t| t.swap(1, 2));
    a.nodes.push(Node::new("body", Part::new(body, vec![wood(&graph())])));
    let bones: Vec<rig::BoneDef> = (0..5).map(|i| { let y = i as f32 * 0.4 - 1.0; rig::BoneDef::new(&format!("b{i}"), (i > 0).then(|| format!("b{}", i - 1)).as_deref(), v3(0.0, y, 0.1), v3(0.0, y + 0.4, 0.1)) }).collect();
    let rig = rig::Skeleton::from_defs(&bones).unwrap();
    a.clips.push(rig::Clip::from_frames(&rig, "crawl", 1.0, 24.0, true, |u| Ok(rig::Frame { rot: (1..5).map(|i| (format!("b{i}"), Quat::axis_angle(v3(0.0, 0.0, 1.0), 0.3 * (u * t + i as f32).sin()))).collect(), mov: vec![], scale: vec![] })).unwrap());
    a.rig = Some(rig);
    let mut hat = Node::new("hat", Part::new(cube(v3(0.05, 0.05, 0.05)), vec![metal(&graph())]));
    hat.parent = Some("b4".into());
    hat.at = v3(0.0, 0.9, 0.25);
    a.nodes.push(hat);
    a
}
fn leaves() -> Asset {
    let mut a = Asset::new("leaf");
    let mut m = Mesh::new(vec![v3(-0.1, 0.0, 0.0), v3(0.1, 0.0, 0.0), v3(0.1, 0.0, 0.2), v3(-0.1, 0.0, 0.2)], vec![[0, 1, 2], [0, 2, 3]]);
    m.set("uv", Dom::Vert, 2, vec![0.0, 0.0, 1.0, 0.0, 1.0, 1.0, 0.0, 1.0]);
    let g = graph();
    let mut leaf = Mat::new("leaf", &g);
    let mut b = g.borrow_mut();
    leaf.base = Some(b.konst3(v3(0.1, 0.4, 0.05)));
    // a disc of radius 0.08 around the middle
    let p = b.p();
    let c = b.konst(0.1);
    let z = b.op(Op::Sub, &[p[2], c]);
    let (x2, z2) = (b.op(Op::Mul, &[p[0], p[0]]), b.op(Op::Mul, &[z, z]));
    let r2 = b.op(Op::Add, &[x2, z2]);
    let edge = b.konst(0.0064);
    leaf.alpha_out = Some(b.op(Op::Lt, &[r2, edge]));
    drop(b);
    (leaf.alpha, leaf.sided) = (Alpha::Mask(0.5), true);
    a.nodes.push(Node::new("leaf", Part { low: Low::Same, ..Part::new(m, vec![leaf]) }));
    a
}

#[test]
fn box_with_wood() {
    let a = wooden_box();
    let b = go(&a, &quick());
    assert_eq!(b.files.iter().map(|f| &f.0[..]).collect::<Vec<_>>(), ["box.glb", "box-lod1.glb"]);
    let (s, l) = (glb(&b, 0), glb(&b, 1));
    assert_eq!((s.nodes.len(), &s.nodes[0].name[..], s.materials.len(), s.images.len()), (1, "base", 1, 3));
    assert!(tris(&l) < tris(&s) && tris(&s) <= 800, "{} {}", tris(&s), tris(&l));
    // y is up and the front (-y) faces +z in the file
    let (lo, hi) = s.meshes[0].prims[0].mesh.bounds();
    assert!((hi - v3(0.5, 0.2, 0.3)).len() < 1e-3 && (lo + v3(0.5, 0.2, 0.3)).len() < 1e-3, "{lo:?} {hi:?}");
    let base = mean(&image(&s, "base"));
    assert!(base[0] > base[1] + 15.0 && base[1] > base[2] + 10.0, "brown, not {base:?}");
    let orm = mean(&image(&s, "orm"));
    assert!((orm[1] - 204.0).abs() < 3.0 && orm[2] < 2.0 && orm[0] > 200.0, "{orm:?}");
    assert_eq!((image(&s, "base").w, image(&l, "base").w), (128, 64));
    let n = image(&s, "normal");
    assert!(n.px.chunks_exact(n.ch).any(|p| (p[0] as i32 - 128).abs() > 20 || (p[1] as i32 - 128).abs() > 20), "the grain must show in the normal map");
    assert_eq!(b.report.get("tris").unwrap().idx(), Some(tris(&s)));
    assert!(b.report.get("bake").unwrap().get("miss_pct").unwrap().num().unwrap() < 0.5, "{}", b.report.pretty());
    assert!(b.report.get("warnings").unwrap().arr().is_empty(), "{}", b.report.pretty());
}

#[test]
fn torus_with_metal_is_repeatable_and_hits_its_budget() {
    let mut a = Asset::new("ring");
    a.nodes.push(Node::new("ring", Part::new(torus(200, 80), vec![metal(&graph())])));
    let c = quick();
    let b = go(&a, &c);
    let s = glb(&b, 0);
    assert!((760..=800).contains(&tris(&s)) && (190..=200).contains(&tris(&glb(&b, 1))), "{} {}", tris(&s), tris(&glb(&b, 1)));
    let orm = mean(&image(&s, "orm"));
    assert!((orm[1] - 64.0).abs() < 3.0 && orm[2] > 252.0, "{orm:?}");
    let v = &s.meshes[0].prims[0].mesh;
    let n = &v.attr("normal").unwrap().data;
    for (p, n) in v.pos.iter().zip(n.chunks_exact(3)) { let out = *p - v3(p.x, 0.0, p.z).norm() * 0.4; assert!(out.dot(v3(n[0], n[1], n[2])) > 0.0, "normals point outwards"); }
    assert_eq!(go(&a, &c).files, b.files);
    base::par::set_threads(1);
    let one = go(&a, &c);
    base::par::set_threads(0);
    assert!(one.files == b.files, "bytes depend on the thread count");
}

#[test]
fn chest_keeps_nodes_and_neither_shades_the_other() {
    let a = chest();
    let mut c = quick().merge(&Json::parse(r#"{"collision": 8, "need": {"nodes": ["lid"]}}"#).unwrap()).unwrap();
    let b = go(&a, &c);
    let s = glb(&b, 0);
    let names: Vec<&str> = s.nodes.iter().map(|n| &n.name[..]).collect();
    for n in ["base", "lid", "socket", "base-col", "lid-col"] { assert!(names.contains(&n), "{names:?}"); }
    let lid = &s.nodes[s.find("lid").unwrap()];
    assert!((lid.t - v3(0.0, 0.25, -0.3)).len() < 1e-5 && lid.r == Quat::ID, "{:?}", lid.t);
    assert_eq!(lid.extras.get("hinge").and_then(Json::str), Some("x"));
    assert_eq!(s.nodes[s.find("socket").unwrap()].parent, Some(s.find("lid").unwrap()));
    assert_eq!(s.materials.len(), 1);
    assert!(mean(&image(&s, "orm"))[0] > 250.0, "a closed lid must not darken the box: {:?}", mean(&image(&s, "orm")));
    // a lid that never moves hides what is under it
    let mut fixed = a.clone();
    fixed.nodes[1].parent = Some("base".into());
    fixed.nodes[1].at = v3(0.0, 0.0, 0.25);
    fixed.nodes[1].fixed = true;
    let f = glb(&go(&fixed, &c), 0);
    assert!(tris(&f) < tris(&s), "{} {}", tris(&f), tris(&s));
    c.need.nodes = vec!["handle".into()];
    assert!(err(&a, &c).contains("handle"));
}

#[test]
fn worm_moves_after_a_round_trip() {
    let a = worm();
    let b = go(&a, &set(r#"{"tris": 900, "size": 128, "samples": 1, "ao_rays": 4, "meshopt": true, "quantize": "all", "webp": true, "need": {"clips": ["crawl"], "joints": 5}}"#));
    for k in 0..2 {
        let s = glb(&b, k);
        assert_eq!((s.skins.len(), s.skins[0].joints.len(), s.clips.len(), &s.clips[0].name[..]), (1, 5, 1, "crawl"));
        assert_eq!(s.clips[0].extras.get("loop").and_then(Json::bool), Some(true));
        assert!(s.clips[0].channels.iter().any(|c| c.path == gltf::Path::R && c.times.last() == Some(&1.0)));
        let node = |n: &str| &s.nodes[s.find(n).unwrap()];
        assert_eq!((node("body").skin, node("hat").skin, node("hat").parent), (Some(0), None, Some(s.find("b4").unwrap())));
        // the hat stays where it was put, now with y up
        let hat = s.world().unwrap()[s.find("hat").unwrap()].point(V3::default());
        assert!((hat - v3(0.0, 0.25, -0.9)).len() < 1e-4, "{hat:?}");
        // joints times inverse binds are the identity at rest, up to where quantisation put the mesh
        let w = s.world().unwrap();
        let body = &s.meshes[node("body").mesh.unwrap()].prims[0].mesh;
        let (j, wt) = (body.attr("joints").unwrap(), body.attr("weights").unwrap());
        let (mut lo, mut hi) = (V3::splat(f32::MAX), V3::splat(f32::MIN));
        for (i, p) in body.pos.iter().enumerate() {
            let mut q = V3::default();
            for k in 0..j.n { let b = j.data[i * j.n + k] as usize; q = q + (w[s.skins[0].joints[b]] * s.skins[0].ibm[b]).point(*p) * wt.data[i * j.n + k]; }
            lo = lo.min(q); hi = hi.max(q);
        }
        assert!((hi - v3(0.1, 0.2, 1.0)).len() < 0.02 && (lo - v3(-0.1, 0.0, -1.0)).len() < 0.02, "{lo:?} {hi:?}");
    }
    let mut c = quick();
    c.need.clips = vec!["swim".into()];
    assert!(err(&a, &c).contains("swim"));
}

#[test]
fn rest_positions_ship_and_the_pose_bakes() {
    let mut a = worm();
    let part = a.nodes[0].part.as_mut().unwrap();
    let rest: Vec<f32> = part.high.pos.iter().flat_map(|p| [p.x, p.y, p.z]).collect();
    part.high.set("rest", Dom::Vert, 3, rest);
    for p in &mut part.high.pos { p.x += 0.3 * p.y * p.y; }
    let s = glb(&go(&a, &quick()), 0);
    let (lo, hi) = s.meshes[s.nodes[s.find("body").unwrap()].mesh.unwrap()].prims[0].mesh.bounds();
    assert!((hi.x - 0.1).abs() < 0.01 && (lo.x + 0.1).abs() < 0.01, "{lo:?} {hi:?}");
}

#[test]
fn leaf_is_cut_out() {
    let b = go(&leaves(), &quick());
    let s = glb(&b, 0);
    assert!(matches!(s.materials[0].alpha, gltf::Alpha::Mask(c) if c == 0.5) && s.materials[0].double_sided);
    let base = image(&s, "base");
    assert_eq!(base.ch, 4);
    let uv = &s.meshes[0].prims[0].mesh.attr("uv").unwrap().data;
    let (lo, hi) = uv.chunks_exact(2).fold((v2(9.0, 9.0), v2(-9.0, -9.0)), |s, u| (v2(s.0.x.min(u[0]), s.0.y.min(u[1])), v2(s.1.x.max(u[0]), s.1.y.max(u[1]))));
    let a = |u: f32, v: f32| { let (x, y) = (lo.x + (hi.x - lo.x) * u, lo.y + (hi.y - lo.y) * v); base.px[((base.h as f32 * (1.0 - y)) as usize * base.w + (x * base.w as f32) as usize) * 4 + 3] };
    assert!(a(0.5, 0.5) == 255 && a(0.05, 0.05) == 0 && a(0.95, 0.95) == 0);
    let solid = base.px.chunks_exact(4).filter(|p| p[3] > 127).count() as f32 / ((hi.x - lo.x) * (hi.y - lo.y) * (base.w * base.h) as f32);
    assert!((solid - 0.503).abs() < 0.03, "disc covers {solid}");
}

#[test]
fn cutouts_and_two_cages_share_one_atlas() {
    let mut a = leaves();
    let g = graph();
    let mut far = Node::new("far", Part { cage: Some(0.05), depth: Some(0.1), ..Part::new(cube(v3(0.1, 0.1, 0.1)), vec![metal(&g)]) });
    far.at = v3(1.0, 0.0, 0.0);
    a.nodes.push(far);
    let s = glb(&go(&a, &quick()), 0);
    assert_eq!(s.materials.len(), 2);
    let base = image(&s, "base");
    assert_eq!(base.ch, 4);
    // each mesh finds its own colour at its own uvs
    for (node, red) in [("leaf", 89.0), ("far", 218.0)] {
        let m = &s.meshes[s.nodes[s.find(node).unwrap()].mesh.unwrap()].prims[0].mesh;
        let uv = &m.attr("uv").unwrap().data;
        for t in &m.tri {
            let c = t.iter().fold([0.0; 2], |s, &i| [s[0] + uv[i as usize * 2] / 3.0, s[1] + uv[i as usize * 2 + 1] / 3.0]);
            let p = &base.px[((c[1].mul_add(-1.0, 1.0) * base.h as f32) as usize * base.w + (c[0] * base.w as f32) as usize) * 4..][..4];
            assert!((p[0] as f32 - red).abs() < 6.0, "{node} {p:?}");
        }
    }
}

#[test]
fn a_turned_and_stretched_node_keeps_its_own_pattern() {
    let g = graph();
    let mut m = Mat::new("axes", &g);
    // red = side the normal points to, green = position, both in the part's own axes
    { let mut b = g.borrow_mut(); let (p, n) = (b.p(), b.n()); let half = b.konst(0.5); let z = b.konst(0.0); m.base = Some([b.op(Op::Abs, &[n[0]]), b.op(Op::Add, &[p[1], half]), z]); }
    let mut a = Asset::new("turned");
    for (name, scale) in [("one", v3(2.0, 1.0, 0.5)), ("two", v3(-1.0, 1.0, 1.0))] {
        let mut n = Node::new(name, Part { low: Low::Same, shade_deg: Some(10.0), ..Part::new(cube(v3(0.3, 0.3, 0.3)), vec![m.clone()]) });
        (n.at, n.rot, n.scale) = (v3(5.0, 1.0, 2.0), Quat::axis_angle(v3(0.3, 1.0, 0.2).norm(), 1.1), scale);
        a.nodes.push(n);
    }
    let s = glb(&go(&a, &quick()), 0);
    let base = image(&s, "base");
    for n in ["one", "two"] {
        let m = &s.meshes[s.nodes[s.find(n).unwrap()].mesh.unwrap()].prims[0].mesh;
        let uv = &m.attr("uv").unwrap().data;
        for t in &m.tri {
            let c = t.iter().fold([0.0; 2], |s, &i| [s[0] + uv[i as usize * 2] / 3.0, s[1] + uv[i as usize * 2 + 1] / 3.0]);
            let q = &base.px[(((1.0 - c[1]) * base.h as f32) as usize * base.w + (c[0] * base.w as f32) as usize) * base.ch..];
            let p = t.map(|i| m.pos[i as usize]);
            let (mid, side) = ((p[0] + p[1] + p[2]) / 3.0, (p[1] - p[0]).cross(p[2] - p[0]).norm().x.abs());
            let want = [side, 0.5 - mid.z].map(|v| base::image::linear_to_srgb(v) * 255.0); // authoring y is -z in the file
            assert!((q[0] as f32 - want[0]).abs() < 4.0 && (q[1] as f32 - want[1]).abs() < 6.0, "{n} {:?} {want:?}", &q[..3]);
        }
    }
}

#[test]
fn remeshed_and_given_lows() {
    let g = graph();
    let mut far = cube(v3(0.1, 0.1, 0.3));
    far.pos.iter_mut().for_each(|p| p.z += 0.2);
    let mut high = Mesh::concat(&[&cube(v3(0.2, 0.2, 0.2)), &far]).unwrap();
    high.set("mat", Dom::Face, 1, (0..24).map(|f| (f / 12) as f32).collect());
    let mats = vec![wood(&g), metal(&g)];
    let mut a = Asset::new("mix");
    a.nodes.push(Node::new("post", Part { low: Low::Remesh(0.02), cage: Some(0.03), ..Part::new(high.clone(), mats.clone()) }));
    let mut given = Node::new("given", Part { low: Low::Given(geo::hull(&high.pos, 0).unwrap()), cage: Some(0.2), depth: Some(0.3), ..Part::new(high, mats) });
    given.at.x = 1.0;
    a.nodes.push(given);
    let b = go(&a, &quick().merge(&Json::parse(r#"{"node_tris": 150, "lod": [], "size": 256}"#).unwrap()).unwrap());
    let n = b.report.get("nodes").unwrap();
    let post = n.get("post").unwrap();
    assert!(post.get("open_edges").unwrap().idx() == Some(0) && post.get("tris").unwrap().idx().unwrap() <= 150, "{}", b.report.pretty());
    let orm = image(&glb(&b, 0), "orm");
    let metal = orm.px.chunks_exact(orm.ch).filter(|p| p[2] > 200).count() as f32 / (orm.w * orm.h) as f32;
    assert!(metal > 0.1 && metal < 0.7, "both materials show: {metal}");
}

#[test]
fn a_squeezed_face_does_not_take_the_atlas() {
    // one side of the cube has almost no width in its uv, as decimation leaves some: scaled to its area it was a chart of endless length
    let mut m = cube(v3(0.2, 0.2, 0.2));
    let uv = (0..12).flat_map(|f| {
        let c = m.tri[f].map(|i| m.pos[i as usize]);
        let n = (c[1] - c[0]).cross(c[2] - c[0]).abs();
        c.map(|p| { let q = if n.x > n.y && n.x > n.z { [p.y, p.z] } else if n.y > n.z { [p.x, p.z] } else { [p.x, p.y] }; [(f / 2) as f32 + q[0] * if f < 2 { 1e-4 } else { 1.0 }, q[1]] })
    }).flatten().collect();
    m.set("uv", Dom::Corner, 2, uv);
    let mut a = Asset::new("sq");
    a.nodes.push(Node::new("sq", Part { low: Low::Same, ..Part::new(m, vec![metal(&graph())]) }));
    let s = glb(&go(&a, &quick()), 0);
    let m = &s.meshes[0].prims[0].mesh;
    let uv = &m.attr("uv").unwrap().data;
    let area: f32 = m.tri.iter().map(|t| { let [a, b, c] = t.map(|i| v2(uv[i as usize * 2], uv[i as usize * 2 + 1])); ((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)).abs() * 0.5 }).sum();
    assert!(area > 0.25, "{area}");
}

#[test]
fn materials_without_textures() {
    let g = graph();
    let mut a = Asset::new("toy");
    let mut m = cube(v3(0.2, 0.2, 0.2));
    m.set("mat", Dom::Face, 1, (0..12).map(|f| (f / 6) as f32).collect());
    let mut shiny = metal(&g);
    shiny.to = To::Constant;
    (shiny.unlit, shiny.glow, shiny.emissive) = (true, 3.0, Some(g.borrow_mut().konst3(v3(0.0, 2.0, 0.5))));
    let mut paint = Mat::new("paint", &g);
    paint.to = To::Vertex;
    { let mut b = g.borrow_mut(); let p = b.p(); let z = b.konst(0.0); let half = b.konst(0.5); let x = b.op(Op::Add, &[p[0], half]); paint.base = Some([x, z, z]); }
    a.nodes.push(Node::new("toy", Part { low: Low::Same, ..Part::new(m, vec![shiny, paint]) }));
    let s = glb(&go(&a, &quick()), 0);
    assert_eq!((s.images.len(), s.materials.len(), s.meshes[0].prims.len()), (0, 2, 2));
    // the scene must not take the name of the node: three.js would rename the node
    assert_eq!((s.name.as_str(), s.nodes[0].name.as_str()), ("", "toy"));
    let shiny = s.materials.iter().find(|m| m.name == "metal").unwrap();
    assert!((shiny.base[2] - 0.75).abs() < 1e-5 && shiny.metallic == 1.0 && shiny.emissive == [0.0, 1.0, 0.25] && shiny.emissive_strength == 6.0 && shiny.ext.get("KHR_materials_unlit").is_some());
    let painted = s.meshes[0].prims.iter().find(|p| s.materials[p.material.unwrap()].name == "paint").unwrap();
    let c = painted.mesh.attr("color").unwrap();
    for (p, c) in painted.mesh.pos.iter().zip(c.data.chunks_exact(c.n)) { assert!((c[0] - p.x - 0.5).abs() < 0.01 && c[1] == 0.0, "{p:?} {c:?}"); }
    // a varying colour cannot be a factor
    let part = a.nodes[0].part.as_mut().unwrap();
    part.mats[1].to = To::Constant;
    assert!(err(&a, &quick()).contains("base colour varies"));
}

#[test]
fn finished_images_keep_their_uv() {
    let mut a = Asset::new("wall");
    let mut m = cube(v3(1.0, 0.1, 1.0));
    m.set("uv", Dom::Vert, 2, m.pos.iter().flat_map(|p| [p.x * 3.0, p.z * 3.0]).collect());
    let mut brick = Mat::new("brick", &graph());
    brick.to = To::Images(Rc::new(Set { name: "brick".into(), base: Some(Image { w: 4, h: 4, ch: 3, px: vec![99; 48] }), ..Default::default() }));
    a.nodes.push(Node::new("wall", Part { low: Low::Same, ..Part::new(m, vec![brick]) }));
    let s = glb(&go(&a, &quick()), 0);
    assert_eq!((s.images.len(), &s.images[0].name[..], image(&s, "brick-base").px[0]), (1, "brick-base", 99));
    assert!(s.meshes[0].prims[0].mesh.attr("uv").unwrap().data.contains(&3.0));
}

#[test]
fn modules_are_baked_once_and_placed_often() {
    let mut a = Asset::new("fence");
    a.modules.push(("plank".into(), Part { low: Low::Same, ..Part::new(cube(v3(0.05, 0.02, 0.5)), vec![wood(&graph())]) }));
    a.nodes.push(Node::new("base", None));
    for i in 0..4 {
        let mut p = Put::new("plank", "base", M4::trs(v3(i as f32 * 0.1, 0.0, 0.5), Quat::ID, v3(if i == 1 { -1.0 } else { 1.0 }, 1.0, 1.0)));
        if i == 2 { p.tint = [0.5, 1.0, 1.0]; }
        if i == 3 { p.lod = false; p.warp = Some(Rc::new(|p| v3(p.x, p.y + 0.2 * p.z, p.z))); }
        a.puts.push(p);
    }
    let c = quick().merge(&Json::parse(r#"{"ground": 0, "lod": [1], "vertex_ao": {"rays": 16, "radius": 0.3}}"#).unwrap()).unwrap();
    let b = go(&a, &c);
    let (s, l) = (glb(&b, 0), glb(&b, 1));
    let m = &s.meshes[0].prims[0].mesh;
    // 12 a plank, less the undersides and the walls between the straight ones
    assert!((tris(&s), tris(&l)) == (48 - 8 - 8, 36 - 6 - 8), "{} {}", tris(&s), tris(&l));
    let (lo, hi) = m.bounds();
    assert!((hi - v3(0.35, 1.0, 0.02)).len() < 1e-3 && (lo.z + 0.22).abs() < 1e-3, "{lo:?} {hi:?}");
    let n = &m.attr("normal").unwrap().data;
    for t in &m.tri { let p = t.map(|i| m.pos[i as usize]); let f = (p[1] - p[0]).cross(p[2] - p[0]).norm(); assert!(t.iter().all(|&i| f.dot(v3(n[i as usize * 3], n[i as usize * 3 + 1], n[i as usize * 3 + 2])) > 0.0), "a mirrored copy faces outwards too"); }
    let col = m.attr("color").unwrap();
    assert!(col.data.chunks_exact(col.n).any(|c| c[0] < 0.55 * c[1] && c[1] > 0.5) && col.data.iter().any(|c| *c > 0.6 && *c < 1.0));
    let bad = Put::new("plonk", "base", M4::ID);
    a.puts.push(bad);
    assert!(err(&a, &c).contains("did you mean \"plank\""));
}

#[test]
fn caps_step_down_and_then_fail_or_warn() {
    let a = wooden_box();
    let c = set(r#"{"tris": 300, "size": 256, "samples": 1, "ao_rays": 0, "webp": true, "meshopt": true, "quantize": "attrs", "lod": []}"#);
    let kb = |b: &Built| b.files[0].1.len() as f32 / 1000.0;
    let free = go(&a, &c);
    let q = |b: &Built| b.report.get("files").unwrap().at(0).unwrap().get("quality").unwrap().num();
    assert_eq!(q(&free), Some(86.0));
    let with = |k: &str, v: Json| c.merge(&Json::obj([(k, v)])).unwrap();
    let tight = with("cap_kb", (kb(&free) * 0.93).into());
    let b = go(&a, &tight);
    assert!(q(&b).unwrap() < 86.0 && kb(&b) <= tight.cap_kb, "{:?} {} {}", q(&b), kb(&b), tight.cap_kb);
    let none = with("cap_kb", 1.0.into());
    assert!(err(&a, &none).starts_with("over budget: box.glb is "), "{}", err(&a, &none));
    let warn = go(&a, &none.merge(&Json::parse(r#"{"on_cap": "warn"}"#).unwrap()).unwrap());
    assert_eq!(warn.report.get("warnings").unwrap().arr().len(), 1);
    // a draft is small and has no LODs
    let d = build(&a, &quick(), &Ctx { draft: true, ..Default::default() }).unwrap();
    assert_eq!((d.files.len(), image(&glb(&d, 0), "base").w), (1, 32));
}

#[test]
fn another_project_with_other_axes_and_names() {
    let p = Profile::from_json(&Json::parse(r#"{"export": {"up": "z", "forward": "+x", "scale": 100}, "names": {"file": "SM_{id}.glb", "lod": "SM_{id}_LOD{n}.glb", "collision": "UCX_{node}"},
        "classes": {"crate": {"tris": 200, "size": 64, "ao_rays": 0, "samples": 1, "lod": [0.5, 40], "collision": 8, "maps": {"orm": 0}}}}"#).unwrap(), std::path::Path::new(".")).unwrap();
    let b = go(&wooden_box(), &p.class("crate").unwrap());
    assert_eq!(b.files.iter().map(|f| &f.0[..]).collect::<Vec<_>>(), ["SM_box.glb", "SM_box_LOD1.glb", "SM_box_LOD2.glb"]);
    let s = glb(&b, 0);
    let (_, hi) = s.meshes[0].prims[0].mesh.bounds();
    assert!((hi - v3(30.0, 50.0, 20.0)).len() < 0.1, "{hi:?}");
    assert!(s.find("UCX_base").is_ok() && s.images.len() == 2 && tris(&glb(&b, 2)) == 40 + 12, "{:?} {} {}", s.nodes.iter().map(|n| &n.name).collect::<Vec<_>>(), s.images.len(), tris(&glb(&b, 2)));
}

#[test]
fn a_tile_repeats() {
    let mut a = Asset::new("tiles");
    let g = graph();
    let mut plane = cube(v3(0.5, 0.5, 0.05));
    plane.pos.iter_mut().for_each(|p| *p = *p + v3(0.5, 0.5, -0.05));
    a.nodes.push(Node::new("ground", Part::new(plane, vec![metal(&g)])));
    // a red stud over the right border shows at the left one
    let mut red = Mat::new("red", &g);
    red.base = Some(g.borrow_mut().konst3(v3(1.0, 0.0, 0.0)));
    let mut stud = Node::new("stud", Part::new(cube(v3(0.1, 0.1, 0.05)), vec![red]));
    stud.at = v3(1.0, 0.5, 0.0);
    a.nodes.push(stud);
    a.kind = Kind::Texture { size: [1.0, 1.0], tile: true };
    let b = go(&a, &quick());
    assert_eq!(b.files.iter().map(|f| &f.0[..]).collect::<Vec<_>>(), ["tiles-base.png", "tiles-normal.png", "tiles-orm.png"]);
    let i = img::png_decode(&b.files[0].1).unwrap();
    let at = |x: usize, y: usize| { let p = &i.px[(y * i.w + x) * i.ch..]; (p[0] > 250 && p[1] < 5) as u8 };
    assert_eq!([at(3, 64), at(124, 64), at(64, 64), at(3, 20)], [1, 1, 0, 0]);
    let r = b.report.get("rects").unwrap().get("stud").unwrap();
    assert!((r.at(0).unwrap().num().unwrap() - 0.9).abs() < 1e-6 && b.report.get("warnings").unwrap().arr().is_empty(), "{}", b.report.pretty());
    a.kind = Kind::Texture { size: [0.0, 1.0], tile: true };
    assert!(err(&a, &quick()).contains("above 0"));
}

#[test]
fn sprites_pack_without_overlap() {
    let frames: Vec<Frame> = (0..13usize).map(|i| { let (w, h) = (20 + i * 3, 50 - i * 2); let mut m = Image::new(w, h, 4); for y in 5..h - 5 { for x in 4..w - 3 { m.px[(y * w + x) * 4..][..4].copy_from_slice(&[i as u8 + 1, 0, 0, 255]); } } Frame { name: format!("f{i}"), image: m } }).collect();
    let (s, j) = sheet(&frames, &Sheet::default()).unwrap();
    for (i, f) in frames.iter().enumerate() {
        let r: Vec<usize> = j.get("frames").unwrap().get(&f.name).unwrap().get("rect").unwrap().arr().iter().map(|v| v.idx().unwrap()).collect();
        assert_eq!((r[2], r[3]), (f.image.w - 7, f.image.h - 10));
        for y in r[1]..r[1] + r[3] { for x in r[0]..r[0] + r[2] { assert_eq!(s.px[(y * s.w + x) * 4], i as u8 + 1); } }
    }
    assert!(sheet(&frames, &Sheet { max: 64, ..Default::default() }).is_err() && sheet(&[], &Sheet::default()).is_err());
}

#[test]
fn garbage_is_an_error_that_says_what_to_do() {
    let c = quick();
    let mut a = Asset::new("x");
    assert!(err(&a, &c).contains("nothing to build"));
    let check = |f: &dyn Fn(&mut Asset), want: &str| { let mut b = wooden_box(); f(&mut b); let e = err(&b, &c); assert!(e.contains(want), "{want:?} in {e}"); };
    check(&|a| a.id = "../x".into(), "file name");
    check(&|a| a.nodes[0].part.as_mut().unwrap().high.pos[3].x = f32::NAN, "vertex 3 is not finite");
    check(&|a| a.nodes[0].part.as_mut().unwrap().high.tri[3][1] = 1 << 30, "base: high");
    check(&|a| a.nodes[0].part.as_mut().unwrap().high.tri.clear(), "no triangles");
    check(&|a| a.nodes[0].part.as_mut().unwrap().mats.clear(), "no material");
    check(&|a| { let m = &mut a.nodes[0].part.as_mut().unwrap().high; let n = m.tri.len(); m.set("mat", Dom::Face, 1, vec![4.0; n]); }, "has material 4");
    check(&|a| a.nodes[0].parent = Some("base".into()), "own ancestor");
    check(&|a| a.nodes[0].parent = Some("bose".into()), "did you mean \"base\"");
    check(&|a| a.nodes[0].scale.x = 0.0, "scale of 0");
    check(&|a| { let n = a.nodes[0].clone(); a.nodes.push(n); }, "two nodes");
    check(&|a| a.clips.push(rig::Clip { name: "x".into(), looping: false, tracks: vec![] }), "no rig");
    check(&|a| { let m = &mut a.nodes[0].part.as_mut().unwrap().mats[0]; let i = m.graph.borrow_mut().input(field::In::Attr("wear".into(), 0)); m.rough = Some(i); }, "attribute \"wear\"");
    a = wooden_box();
    let g = a.nodes[0].part.as_ref().unwrap().mats[0].graph.clone();
    let hold = g.borrow_mut();
    assert!(err(&a, &c).contains("borrow"));
    drop(hold);
    let stop = std::sync::atomic::AtomicBool::new(true);
    assert!(build(&a, &c, &Ctx { cancel: Some(&stop), ..Default::default() }).err().unwrap().0.contains("cancelled"));
    assert!(err(&a, &c.merge(&Json::parse(r#"{"file": "{ide}.glb"}"#).unwrap()).unwrap()).contains("did you mean \"id\""));
}

/// three.js reads the packed file as the plain one. Needs node and KILN_THREE = path of the three package.
#[test]
fn three_js_decodes_the_packed_file() {
    let Ok(three) = std::env::var("KILN_THREE") else { return eprintln!("skipped: set KILN_THREE to a three package") };
    let dir = std::env::temp_dir().join(format!("kiln-pipe-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let mut jobs = vec![];
    for a in [worm(), chest()] {
        let c = quick();
        let mut pair = vec![Json::from(&a.id[..])];
        for (n, over) in [("plain", "{}"), ("packed", r#"{"meshopt": true, "quantize": "attrs"}"#)] {
            let f = dir.join(format!("{}-{n}.glb", a.id));
            std::fs::write(&f, &go(&a, &c.merge(&Json::parse(over).unwrap()).unwrap()).files[0].1).unwrap();
            pair.push(Json::from(f.to_str().unwrap()));
        }
        jobs.push(Json::Arr(pair));
    }
    std::fs::write(dir.join("jobs.json"), Json::Arr(jobs).dump()).unwrap();
    let out = std::process::Command::new("node").arg(concat!(env!("CARGO_MANIFEST_DIR"), "/../gltf/tests/three.mjs")).arg(three).arg(dir.join("jobs.json")).output().expect("node");
    std::fs::remove_dir_all(&dir).unwrap();
    let text = String::from_utf8_lossy(&out.stdout).into_owned() + &String::from_utf8_lossy(&out.stderr);
    println!("{text}");
    assert!(out.status.success(), "{text}");
}

#[test]
fn tiny_assets_keep_their_shape_and_empty_ones_fail() {
    let one = |m: Mesh| { let mut a = Asset::new("a"); a.nodes.push(Node::new("t", Part::new(m, vec![metal(&graph())]))); a };
    // the weld distance of the class is far coarser than this mesh
    let mut m = torus(60, 24);
    m.pos.iter_mut().for_each(|p| *p = *p * 1e-5);
    assert!(tris(&glb(&go(&one(m), &quick()), 0)) > 700);
    assert!(err(&one(Mesh::new(vec![V3::default(); 3], vec![[0, 1, 2]])), &quick()).contains("area"));
    let mut bad = cube(v3(1.0, 1.0, 1.0));
    bad.set("dens", Dom::Vert, 1, vec![1.0; 8]);
    assert!(err(&one(bad), &quick()).contains("dens"));
    let mut bad = cube(v3(1.0, 1.0, 1.0));
    bad.set("_x", Dom::Vert, 1, vec![f32::NAN; 8]);
    assert!(err(&one(bad), &quick()).contains("_x"));
    let mut bad = one({ let mut m = cube(v3(1.0, 1.0, 1.0)); m.set("normal", Dom::Vert, 3, vec![0.0; 24]); m });
    bad.nodes[0].part.as_mut().unwrap().low = Low::Same;
    assert!(err(&bad, &quick()).contains("normal"));
    let mut inside = torus(60, 24);
    inside.tri.iter_mut().for_each(|t| t.swap(1, 2));
    assert!(err(&one(inside), &quick()).contains("inward"));
    assert!(err(&one(torus(60, 24)), &set(r#"{"tris": 2}"#)).contains("at least 4"));
}

#[test]
fn lost_pieces_are_reported_and_the_cap_holds_to_the_byte() {
    let mut soup = cube(v3(0.01, 0.01, 0.01));
    for i in 1..100 {
        let mut c = cube(v3(0.01, 0.01, 0.01));
        c.pos.iter_mut().for_each(|p| *p = *p + v3((i % 10) as f32 * 0.05, (i / 10) as f32 * 0.05, 0.0));
        soup = Mesh::concat(&[&soup, &c]).unwrap();
    }
    let mut a = Asset::new("soup");
    a.nodes.push(Node::new("t", Part::new(soup, vec![metal(&graph())])));
    let b = go(&a, &set(r#"{"tris": 160, "size": 128, "samples": 1, "ao_rays": 4}"#));
    assert!(b.report.get("warnings").unwrap().dump().contains("pieces vanished"), "{}", b.report.pretty());
    // one byte under the size it comes out at must be met by a lower quality, not missed by a little
    let c = set(r#"{"tris": 800, "size": 128, "samples": 1, "ao_rays": 4, "webp": true, "lod": [], "quality": [90, 60, 30, 10]}"#);
    let full = go(&wooden_box(), &c).files[0].1.len();
    let c = c.merge(&Json::obj([("cap_kb", ((full - 1) as f64 / 1000.0).into())])).unwrap();
    assert!(go(&wooden_box(), &c).files[0].1.len() < full);
}

#[test]
fn light_normals_equal_the_full_ones() {
    let m = torus(120, 48);
    let full = geo::normals(&m, 40.0, None).unwrap();
    let light = crate::bakery::soft_normals(&m, 40.0).expect("a smooth torus");
    for (c, &v) in m.tri.iter().flatten().enumerate() { for k in 0..3 { assert!((full[c * 3 + k] - light[v as usize * 3 + k]).abs() < 1e-4, "corner {c}"); } }
    assert!(crate::bakery::soft_normals(&cube(v3(1.0, 1.0, 1.0)), 40.0).is_none(), "hard edges need the full way");
}

#[test]
fn a_missing_node_fails_before_the_work_and_overlaps_are_named() {
    let mut c = quick();
    c.need.nodes = vec!["handle".into()];
    let stop = std::sync::atomic::AtomicBool::new(true);
    let e = build(&wooden_box(), &c, &Ctx { cancel: Some(&stop), ..Default::default() }).err().unwrap().0;
    assert!(e.contains("needs a node named \"handle\""), "{e}");

    let mut a = wooden_box();
    let mut m = cube(v3(0.2, 0.2, 0.2));
    m = geo::weld(&m, 1e-6).unwrap();
    // seen from above every side lies on the top
    let uv = m.tri.iter().flatten().flat_map(|&i| { let p = m.pos[i as usize]; [p.x + p.z * 0.1, p.y] }).collect();
    m.set("uv", Dom::Corner, 2, uv);
    a.nodes.push(Node::new("smeared", Part { low: Low::Same, ..Part::new(m, vec![wood(&graph())]) }));
    let w = go(&a, &quick()).report.get("warnings").unwrap().dump();
    assert!(w.contains("came with smeared overlap"), "{w}");
    assert!(Profile::from_json(&Json::parse(r#"{"export": {"units": "cm"}}"#).unwrap(), std::path::Path::new(".")).err().unwrap().0.contains("\"scale\" under \"export\""));
}

#[test]
fn a_faceted_mesh_baked_onto_itself_has_a_flat_normal_map() {
    let n = 8u32;
    let mut pos: Vec<V3> = (0..2 * n).map(|i| { let (s, c) = ((i % n) as f32 * std::f32::consts::TAU / n as f32).sin_cos(); v3(c * 0.2, s * 0.2, if i < n { -0.25 } else { 0.25 }) }).collect();
    pos.extend([v3(0.0, 0.0, -0.25), v3(0.0, 0.0, 0.25)]);
    let tri = (0..n).flat_map(|i| { let j = (i + 1) % n; [[i, j, n + j], [i, n + j, n + i], [2 * n, j, i], [2 * n + 1, n + i, n + j]] }).collect();
    let mut m = Mesh::new(pos, tri);
    let flat = (0..m.tri.len()).flat_map(|f| [<[f32; 3]>::from(m.cross(f).norm()); 3]).flatten().collect();
    m.set("normal", Dom::Corner, 3, flat);
    let mut a = Asset::new("x");
    a.nodes.push(Node::new("post", Part { low: Low::Same, uv: Uv::New, ..Part::new(m, vec![wood(&graph())]) }));
    a.nodes[0].part.as_mut().unwrap().mats[0].height = None;
    let b = go(&a, &quick().merge(&Json::parse(r#"{"size": 512, "samples": 4, "ao_rays": 0}"#).unwrap()).unwrap());
    let s = glb(&b, 0);
    let i = s.images.iter().find(|i| i.name.contains("normal")).unwrap_or_else(|| panic!("{:?}", s.images.iter().map(|i| &i.name).collect::<Vec<_>>()));
    let i = image(&s, &i.name);
    let bad = i.px.chunks_exact(i.ch).filter(|p| p[0].abs_diff(128).max(p[1].abs_diff(128)) > 40).count();
    assert_eq!(bad, 0, "texels that hold the normal of the next face");
}

/// a crate wall: bevelled planks with a small knob on each, every bevel a uv seam
fn planks(n: usize) -> Mesh {
    let mut all = vec![];
    for i in 0..n {
        let y = i as f32 * 0.11;
        for (h, at, w) in [(v3(0.5, 0.05, 0.02), v3(0.0, y, 0.0), 0.006), (v3(0.012, 0.012, 0.012), v3(0.4, y, 0.034), 0.003)] {
            let mut m = geo::bevel(&cube(h), w, 2, 30.0).unwrap();
            for p in &mut m.pos { *p = *p + at; }
            all.push(m);
        }
    }
    let mut m = Mesh::concat(&all.iter().collect::<Vec<_>>()).unwrap();
    let uv = (0..m.tri.len()).flat_map(|f| { let n = m.cross(f); let n = v3(n.x.abs(), n.y.abs(), n.z.abs()); m.corners(f).into_iter().flat_map(move |p| if n.x > n.y && n.x > n.z { [p.y, p.z] } else if n.y > n.z { [p.x, p.z + 3.0] } else { [p.x, p.y + 6.0] }) }).collect();
    m.set("uv", Dom::Corner, 2, uv);
    m
}
/// Where each separate piece is (x, y) and its volume.
fn bulks(m: &Mesh) -> Vec<[f32; 3]> {
    let (l, n) = geo::components(m).unwrap();
    let mut v = vec![[0.0; 3]; n];
    for (f, &k) in l.iter().enumerate() {
        let [a, b, c] = m.corners(f);
        let (w, p) = (a.dot(b.cross(c)) / 6.0, (a + b + c) / 4.0);
        for (o, x) in v[k as usize].iter_mut().zip([w * p.x, w * p.y, w]) { *o += x; }
    }
    v.into_iter().map(|v| [v[0] / v[2], v[1] / v[2], v[2]]).collect()
}
/// With quad outlines kept as borders a knob fell to 4% of its volume here: a spike.
#[test]
fn a_lod_of_bevelled_blocks_has_no_spikes_and_no_holes() {
    let mut m = planks(12);
    m.set("poly", Dom::Face, 1, (0..m.tri.len()).map(|f| (f / 2) as f32).collect());
    let ((lo, hi), was) = (m.bounds(), bulks(&m));
    for even in [false, true] {
        let small = low::reduce(&m, m.tri.len() / 5, None, even, true).unwrap();
        assert!(small.tri.len() <= m.tri.len() / 5 && small.attr("uv").is_some());
        let one = geo::weld(&Mesh::new(small.pos.clone(), small.tri.clone()), 1e-6).unwrap();
        let mut sides = std::collections::HashMap::new();
        for t in &one.tri { for i in 0..3 { let (a, b) = (t[i], t[(i + 1) % 3]); *sides.entry((a.min(b), a.max(b))).or_insert(0) += 1; } }
        assert_eq!(sides.values().filter(|n| **n != 2).count(), 0, "open edges");
        let (a, b) = one.bounds();
        assert!((a - lo).len() < 0.004 && (b - hi).len() < 0.004, "{a:?} {b:?} was {lo:?} {hi:?}");
        let now = bulks(&one);
        assert_eq!(now.len(), 24);
        for w in &was {
            let left = now.iter().filter(|n| (n[0] - w[0]).abs() < 0.1 && (n[1] - w[1]).abs() < 0.03).map(|n| n[2] / w[2]).fold(0.0, f32::max);
            assert!(left > if w[2] < 1e-4 { 0.7 } else { 0.85 }, "even {even}: the piece at {:.2}, {:.2} keeps {left:.2} of its volume", w[0], w[1]);
        }
    }
}

/// A surface of revolution about z through `line` (radius, height), its faces outwards where the line goes up.
fn turned(line: &[(f32, f32)], n: u32, close: bool) -> Mesh {
    let k = line.len() as u32;
    let pos = (0..n).flat_map(|i| { let a = i as f32 * std::f32::consts::TAU / n as f32; line.iter().map(move |&(r, z)| v3(r * a.cos(), r * a.sin(), z)) }).collect();
    let tri = (0..n).flat_map(|i| (0..if close { k } else { k - 1 }).flat_map(move |j| { let (a, b, c, d) = (i * k + j, (i + 1) % n * k + j, (i + 1) % n * k + (j + 1) % k, i * k + (j + 1) % k); [[a, b, c], [a, c, d]] })).collect();
    Mesh::new(pos, tri)
}
/// The staves of a barrel came through its hoops.
#[test]
fn a_lod_keeps_the_hoops_on_the_barrel() {
    let bulge = |z: f32| 0.2 + 0.04 * (z * 6.0).sin();
    let wall: Vec<(f32, f32)> = (0..13).map(|i| i as f32 / 24.0).map(|z| (bulge(z), z)).collect();
    let mut all = vec![turned(&wall, 40, false)];
    let at = [0.06, 0.16, 0.36, 0.46];
    for z in at { all.push(turned(&[(bulge(z) - 0.004, z - 0.02), (bulge(z - 0.02) + 0.005, z - 0.02), (bulge(z + 0.02) + 0.005, z + 0.02), (bulge(z) - 0.004, z + 0.02)], 28, true)); }
    let m = Mesh::concat(&all.iter().collect::<Vec<_>>()).unwrap();
    // seen from outside a hoop hides the wall
    let pierced = |m: &Mesh| {
        let (piece, tree) = (geo::components(m).unwrap(), bvh::Bvh::new(&m.pos, &m.tri));
        let mut size = vec![0.0; piece.1 as usize];
        for f in 0..m.tri.len() { size[piece.0[f] as usize] += m.cross(f).len(); }
        let wall = (0..size.len()).max_by(|&a, &b| f32::total_cmp(&size[a], &size[b])).unwrap() as u32;
        at.iter().flat_map(|&z| (0..180).map(move |i| (z, i as f32 * std::f32::consts::TAU / 180.0))).filter(|&(z, a)| {
            let d = v3(a.cos(), a.sin(), 0.0);
            tree.hit(d + v3(0.0, 0.0, z), -d, 0.0, 9.0).is_none_or(|h| piece.0[h.tri as usize] == wall)
        }).count()
    };
    assert_eq!(pierced(&m), 0);
    let (old, new) = (low::reduce(&m, 600, None, true, true).unwrap(), low::reduce_lod(&m, 600, None).unwrap());
    assert_eq!(old.tri, new.tri);
    assert!(pierced(&old) > 20 && pierced(&new) < 4, "of 720 views {} went through before, {} now", pierced(&old), pierced(&new));
}
/// The yellow tip of a sea whip, a uv chart of its own, went into the chart below it.
#[test]
fn a_lod_keeps_the_chart_at_the_tip_of_a_rod() {
    let (n, mut all) = (13u32, vec![]);
    for r in 0..5 {
        let (mut pos, mut tri, mut uv) = (vec![], vec![], vec![]);
        for i in 0..n { let t = i as f32 / (n - 1) as f32; for k in 0..4 { let (a, w) = (k as f32 * std::f32::consts::FRAC_PI_2, 0.03 * (1.5 - t)); pos.push(v3(r as f32 * 0.3 + w * a.cos() + 0.2 * t * t, w * a.sin(), t)); } }
        for i in 0..n - 1 { for k in 0..4 {
            let (p, q) = (i * 4 + k, i * 4 + (k + 1) % 4);
            let at = |s: u32, h: u32| [(k + s) as f32 * 0.02 + if i + 3 >= n { 5.0 } else { r as f32 * 0.2 }, h as f32 / n as f32];
            tri.extend([[p, q, q + 4], [p, q + 4, p + 4]]);
            for (s, h) in [(0, i), (1, i), (1, i + 1), (0, i), (1, i + 1), (0, i + 1)] { uv.extend(at(s, h)); }
        } }
        let mut m = Mesh::new(pos, tri);
        m.set("uv", Dom::Corner, 2, uv);
        all.push(m);
    }
    let m = Mesh::concat(&all.iter().collect::<Vec<_>>()).unwrap();
    let low = low::reduce_lod(&m, 5 * 32, None).unwrap();
    let uv = &low.attr("uv").unwrap().data;
    for r in 0..5 {
        let tip = (0..low.tri.len()).filter(|&f| uv[f * 6] > 4.0 && low.corners(f).iter().all(|p| (p.x - 0.2 - r as f32 * 0.3).abs() < 0.12 && p.z > 0.8)).count();
        assert!(tip >= 6, "rod {r} keeps {tip} faces of its tip");
    }
}

#[test]
fn faces_marked_full_are_left_out_of_lods_only() {
    let g = graph();
    let (ball, trim) = (torus(24, 12), cube(v3(0.05, 0.05, 2.0)));
    let mut low = Mesh::concat(&[&ball, &trim]).unwrap();
    low.set("full", Dom::Face, 1, (0..low.tri.len()).map(|f| (f >= ball.tri.len()) as u8 as f32).collect());
    let mut a = Asset::new("trim");
    a.nodes.push(Node::new("n", Part { low: Low::Given(low.clone()), ..Part::new(low, vec![metal(&g)]) }));
    let b = go(&a, &quick().merge(&Json::parse(r#"{"tris": 2000, "lod": [0.5]}"#).unwrap()).unwrap());
    let high = |k: usize| glb(&b, k).meshes[0].prims.iter().flat_map(|p| &p.mesh.pos).fold(0.0f32, |m, p| m.max(p.x.abs()).max(p.y.abs()).max(p.z.abs()));
    assert!(high(0) > 1.9 && high(1) < 1.9, "{} and {}", high(0), high(1));
    assert!(!warns(&b).contains("full"), "{}", warns(&b));
}

/// A band marked full around a pole: every LOD drops the band, so the pole below it must not have been culled away.
#[test]
fn faces_marked_full_hide_nothing_in_a_lod() {
    let g = graph();
    let pole = grid(25, 16, true, |u, v| { let (a, z) = (v * std::f32::consts::TAU, u * 2.0 - 1.0); let r = 0.2 * (1.0 - z.powi(8)); v3(r * a.cos(), -r * a.sin(), z) });
    let band = cube(v3(0.3, 0.3, 0.4));
    let mut m = Mesh::concat(&[&pole, &band]).unwrap();
    m.set("full", Dom::Face, 1, (0..m.tri.len()).map(|f| (f >= pole.tri.len()) as u8 as f32).collect());
    let class = quick().merge(&Json::parse(r#"{"tris": 2000, "lod": [0.5]}"#).unwrap()).unwrap();
    for low in [Low::Auto, Low::Same, Low::Given(Mesh { attrs: vec![], ..m.clone() })] {
        let mut a = Asset::new("band");
        a.nodes.push(Node::new("n", Part { low, ..Part::new(m.clone(), vec![metal(&g)]) }));
        let s = glb(&go(&a, &class), 1);
        let parts: Vec<Mesh> = s.meshes[0].prims.iter().map(|p| Mesh::new(p.mesh.pos.clone(), p.mesh.tri.clone())).collect();
        let m = geo::weld(&Mesh::concat(&parts.iter().collect::<Vec<_>>()).unwrap(), 1e-3).unwrap();
        // the file is y up; a face of the pole crosses or lies near the middle of the band, and none reaches the band's width
        assert!((0..m.tri.len()).any(|f| { let c = m.corners(f).map(|p| p.y); c.iter().any(|y| *y <= 0.0) && c.iter().any(|y| *y >= 0.0) }), "the pole has a gap");
        assert!(m.pos.iter().all(|p| p.y.abs() > 0.5 || p.x.hypot(p.z) < 0.28), "the band is still there");
    }
    let fails = |low, m: &Mesh, why: &str| {
        let mut a = Asset::new("none");
        a.nodes.push(Node::new("n", Part { low, ..Part::new(m.clone(), vec![metal(&g)]) }));
        let e = build(&a, &class, &Ctx::default()).err().unwrap().to_string();
        assert!(e.contains(why), "{e}");
    };
    fails(Low::Remesh(0.05), &m, "fuses");
    m.set("full", Dom::Face, 1, vec![1.0; m.tri.len()]);
    fails(Low::Auto, &m, "LOD 1 is empty");
}

#[test]
fn weight_steers_the_lod_of_a_given_low() {
    let g = graph();
    let mut a = Asset::new("two");
    for (n, w) in [("body", 1.0), ("face", 4.0)] { a.nodes.push(Node::new(n, Part { low: Low::Same, weight: w, ..Part::new(torus(24, 12), vec![metal(&g)]) })); }
    let b = go(&a, &quick().merge(&Json::parse(r#"{"tris": 2000, "lod": [0.4]}"#).unwrap()).unwrap());
    let s = glb(&b, 1);
    let n = |k: usize| s.meshes[s.nodes[k].mesh.unwrap()].prims.iter().map(|p| p.mesh.tri.len()).sum::<usize>();
    assert!(n(0) + n(1) <= 461 && n(1) > n(0) * 3, "{} and {}", n(0), n(1));
}

/// A plate under a disc: its corners, their surroundings and its middle are hidden or not, the ring between them shows.
#[test]
fn a_large_face_that_shows_in_part_is_not_culled() {
    let g = graph();
    let mut a = Asset::new("plinth");
    let mut m = Mesh::concat(&[&cube(v3(0.5, 0.5, 0.05))]).unwrap();
    let block = |at: V3, h: V3| { let mut c = cube(h); for p in &mut c.pos { *p = *p + at; } c };
    // blocks on the middle and on all corners leave a cross with gaps
    let mut all = vec![block(v3(0.0, 0.0, 0.15), v3(0.2, 0.2, 0.1))];
    for (x, y) in [(-1.0, -1.0), (-1.0, 1.0), (1.0, -1.0), (1.0, 1.0)] { all.push(block(v3(x * 0.4, y * 0.4, 0.15), v3(0.1, 0.1, 0.1))); }
    for (x, y) in [(-1.0, 1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, -1.0)] { all.push(block(v3(x * 0.17, y * 0.17, 0.15), v3(0.1, 0.1, 0.1))); }
    for b in &all { m = Mesh::concat(&[&m, b]).unwrap(); }
    a.nodes.push(Node::new("p", Part { low: Low::Same, ..Part::new(m, vec![metal(&g)]) }));
    let s = glb(&go(&a, &quick()), 0);
    let top = s.meshes[0].prims.iter().map(|p| p.mesh.tri.iter().filter(|t| t.iter().all(|&i| { let q = s.world().unwrap()[0].point(p.mesh.pos[i as usize]); (q.y - 0.05).abs() < 1e-3 })).count()).sum::<usize>();
    assert_eq!(top, 2, "the top of the plate");
}

fn warns(b: &Built) -> String { b.report.get("warnings").map_or(String::new(), Json::dump) }
fn plain(name: &str) -> Mat { let mut m = Mat::new(name, &graph()); m.to = To::Constant; m }

#[test]
fn a_lod_that_saves_nothing_or_loses_the_shape_is_reported() {
    let mut a = Asset::new("crate");
    a.nodes.push(Node::new("body", Part::new(cube(v3(0.5, 0.5, 0.5)), vec![plain("m")])));
    let b = go(&a, &quick().merge(&Json::parse(r#"{"lod": [0.5]}"#).unwrap()).unwrap());
    assert!(warns(&b).contains("LOD 1 saves next to nothing: 12 triangles after 12"), "{}", warns(&b));
    let (full, half) = (cube(v3(1.0, 1.0, 1.0)), cube(v3(1.0, 1.0, 0.5)));
    assert!(low::damage(&full, &full).is_none());
    assert!(low::damage(&full, &half).unwrap().contains("of its surface is gone"));
    let mut wide = full.clone();
    for p in &mut wide.pos { p.x *= 1.15; }
    // within reach of the sides that moved, but larger
    assert!(low::damage(&full, &wide).is_some());
    let mut a = Asset::new("rings");
    a.nodes.push(Node::new("ring", Part { low: Low::Same, ..Part::new(torus(32, 16), vec![plain("m")]) }));
    let b = go(&a, &quick().merge(&Json::parse(r#"{"tris": 1024, "lod": [0.25]}"#).unwrap()).unwrap());
    assert!(!warns(&b).contains("LOD"), "{}", warns(&b));
}
#[test]
fn a_skin_for_every_skinned_mesh() {
    let mut a = worm();
    let mut twin = a.nodes.iter().find(|n| n.name == "body").unwrap().clone();
    twin.name = "coat".into();
    a.nodes.push(twin);
    for (each, want) in [(false, (1, 0)), (true, (2, 1))] {
        let mut c = quick().merge(&Json::parse(r#"{"quantize": "all", "meshopt": true, "lod": [0.5], "tris": 900, "need": {"clips": ["crawl"]}}"#).unwrap()).unwrap();
        c.export.skin_per_mesh = each;
        let b = go(&a, &c);
        for k in 0..2 {
            let s = glb(&b, k);
            let skin = |n: &str| s.nodes[s.find(n).unwrap()].skin;
            assert_eq!((s.skins.len(), skin("body"), skin("coat"), skin("hat")), (want.0, Some(0), Some(want.1), None));
            assert!(s.skins.iter().all(|k| k.joints == s.skins[0].joints && k.name == if each { "worm-rig" } else { "worm" }), "{}", s.skins[0].name);
        }
    }
}
#[test]
fn own_attributes_ship_with_an_underscore_and_warn_without() {
    let mut a = Asset::new("plant");
    let mut m = cube(v3(0.5, 0.5, 0.5));
    let n = m.pos.len();
    m.set("wind", Dom::Vert, 1, vec![0.5; n]);
    m.set("_sway", Dom::Vert, 1, vec![0.25; n]);
    // says nothing, so nothing is lost
    m.set("cav", Dom::Vert, 1, vec![0.0; n]);
    a.nodes.push(Node::new("body", Part::new(m, vec![plain("m")])));
    let b = go(&a, &quick());
    assert!(warns(&b).contains("no material reads: wind; only names") && !warns(&b).contains("sway"), "{}", warns(&b));
    // read by the material of another part
    let mut other = Part::new(a.nodes[0].part.as_ref().unwrap().high.clone(), vec![plain("w")]);
    let wind = other.mats[0].graph.borrow_mut().input(field::In::Attr("wind".into(), 0));
    other.mats[0].rough = Some(wind);
    other.mats[0].to = To::default();
    a.nodes.push(Node::new("other", other));
    assert!(!warns(&go(&a, &quick())).contains("no material reads"));
    let s = glb(&b, 0);
    assert!(s.meshes[0].prims[0].mesh.attr("_sway").is_some());
}
#[test]
fn an_asset_without_a_class_hears_of_it() {
    let p = |s: &str| Profile::from_json(&Json::parse(s).unwrap(), std::path::Path::new(".")).unwrap();
    let mut a = Asset::new("a");
    a.nodes.push(Node::new("body", Part::new(cube(v3(0.5, 0.5, 0.5)), vec![plain("m")])));
    let own = p(r#"{"classes": {"low": {"tris": 300, "lod": []}}}"#);
    let c = own.class("prop").unwrap().merge(&Json::parse(r#"{"lod": []}"#).unwrap()).unwrap();
    assert!(warns(&go(&a, &c)).contains("give it cls= one of: low"));
    assert!(!warns(&go(&a, &own.class("low").unwrap())).contains("cls"));
    assert!(p("{}").class("prop").unwrap().stray.is_empty() && own.class("hero").is_err());
}
#[test]
fn messages_speak_the_language_of_scripts() {
    let g = graph();
    let mut m = Mat::new("", &g);
    m.to = To::Vertex;
    m.rough = Some({ let mut b = g.borrow_mut(); b.p()[0] });
    let mut a = Asset::new("a");
    a.nodes.push(Node::new("body", Part::new(cube(v3(0.5, 0.5, 0.5)), vec![m])));
    let e = err(&a, &quick());
    assert!(e.contains("body: its unnamed material: its roughness varies") && e.contains("to='texture'"), "{e}");
    let e = Class::default().merge(&Json::parse(r#"{"px": 128}"#).unwrap()).unwrap_err().0;
    assert!(e.contains("maps={'base': 256"), "{e}");
    let e = Class::default().merge(&Json::parse(r#"{"trs": 128}"#).unwrap()).unwrap_err().0;
    assert!(e.contains("did you mean \"tris\"") && !e.contains("samples"), "{e}");
    a.nodes[0].part.as_mut().unwrap().mats = vec![plain("m")];
    let e = err(&a, &quick().merge(&Json::parse(r#"{"cap_kb": 0.4}"#).unwrap()).unwrap());
    assert!(e.contains("geometry and clips; reduce tris or lod, or raise the cap") && !e.contains("quality") && e.contains("kB, the cap is 0.4 kB"), "{e}");
}

/// A flat pyramid on a square, one uv over both sides: at the rim the larger underside wins the average.
#[test]
fn a_board_folded_flat_keeps_its_faces_lit() {
    let p = [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0), (0.5, 0.5)];
    let mut m = Mesh::new(p.iter().enumerate().map(|(i, p)| v3(p.0, p.1, if i == 4 { 0.01 } else { 0.0 })).collect(), vec![[0, 1, 4], [1, 2, 4], [2, 3, 4], [3, 0, 4], [0, 2, 1], [0, 3, 2]]);
    m.set("uv", Dom::Vert, 2, p.iter().flat_map(|p| [p.0, p.1]).collect());
    let away = |m: &Mesh| m.attr("normal").unwrap().data.chunks_exact(9).enumerate().filter(|(f, n)| n.chunks_exact(3).any(|n| m.cross(*f).dot(v3(n[0], n[1], n[2])) <= 0.0)).count();
    crate::low::shade(&mut m, 38.0, false, |_| false).unwrap();
    assert!(away(&m) > 0, "the plain way no longer needs help");
    crate::low::shade_cut(&mut m, 38.0, false, &[false; 6]).unwrap();
    assert_eq!(away(&m), 0);
}

/// Counts of an underwater kit and of a shark with a bell in its teeth: by equal error the starfish got 38 of its 197, the bell more than the shark.
#[test]
fn a_lod_takes_the_same_part_of_every_node() {
    use crate::low::shares;
    let kit = [536, 440, 356, 752, 656, 782, 768, 752];
    let n = shares(&kit.map(|n| (n, 1.0)), 1520);
    for (n, k) in n.iter().zip(kit) { assert!((*n as f32 / k as f32 - 1520.0 / 5042.0).abs() < 0.004, "{n} of {k}"); }
    assert!((1512..=1520).contains(&n.iter().sum::<usize>()));
    assert_eq!(shares(&[(15022, 1.0), (3690, 1.745)], 5000), [3500, 1500]);
    // what a small or heavy one cannot use goes to the others, and nothing drops below 12
    assert_eq!(shares(&[(4, 1.0), (30, 1.0), (100, 50.0), (1000, 1.0)], 250)[..3], [4, 12, 100]);
    assert_eq!(shares(&[(1000, 1.0), (1000, 0.5)], 5000), [1000, 1000]);
    assert_eq!(shares(&[(1000, 1.0), (1000, 1.0)], 0), [12, 12]);
}

/// A sea fan: a cut out card on an opaque foot. A loader that draws the node with its first material would show the card's whole rectangle.
#[test]
fn a_node_with_cut_out_and_opaque_parts_has_one_material() {
    let g = graph();
    let mut a = leaves();
    let mut m = a.nodes[0].part.as_ref().unwrap().high.clone();
    let card = m.tri.len();
    m = Mesh::concat(&[&Mesh::new(m.pos.clone(), m.tri.clone()), &cube(v3(0.05, 0.05, 0.05))]).unwrap();
    m.set("mat", Dom::Face, 1, (0..m.tri.len()).map(|f| (f >= card) as u32 as f32).collect());
    let part = a.nodes[0].part.as_mut().unwrap();
    part.high = m;
    part.low = Low::Same;
    part.mats.push(wood(&g));
    a.nodes.push(Node::new("post", Part::new(cube(v3(0.1, 0.1, 0.1)), vec![wood(&g)])));
    let s = glb(&go(&a, &quick()), 0);
    let of = |s: &gltf::Scene, n: &str| s.meshes[s.nodes[s.find(n).unwrap()].mesh.unwrap()].prims.iter().map(|p| s.materials[p.material.unwrap()].alpha).collect::<Vec<_>>();
    let name = a.nodes[0].name.clone();
    assert_eq!(of(&s, &name), [gltf::Alpha::Mask(0.5)]);
    assert_eq!(of(&s, "post"), [gltf::Alpha::Opaque], "nodes without a cut out part stay as they are");
    // the foot keeps every texel under it
    let (base, m) = (image(&s, "base"), &s.meshes[s.nodes[s.find(&name).unwrap()].mesh.unwrap()].prims[0].mesh);
    let uv = &m.attr("uv").unwrap().data;
    for t in m.tri.iter().filter(|t| t.iter().all(|&i| m.pos[i as usize].len() < 0.1)) {
        for w in [[0.98, 0.01, 0.01], [0.01, 0.98, 0.01], [0.01, 0.01, 0.98], [0.33, 0.33, 0.34]] {
            let c = [0, 1].map(|k| (0..3).map(|i| uv[t[i] as usize * 2 + k] * w[i]).sum::<f32>());
            assert_eq!(base.px[(((1.0 - c[1]) * base.h as f32) as usize * base.w + (c[0] * base.w as f32) as usize) * 4 + 3], 255);
        }
    }
    let mut c = quick();
    c.export.merge_masks = false;
    assert_eq!(of(&glb(&go(&a, &c), 0), &name).len(), 2);
}

#[test]
fn a_part_with_one_endless_chart_is_named() {
    let mut a = Asset::new("radio");
    a.nodes.push(Node::new("case", Part::new(cube(v3(0.15, 0.1, 0.1)), vec![Mat::new("a", &graph())])));
    let wire = Part { low: Low::Same, ..Part::new(cube(v3(1.0, 0.004, 0.004)), vec![Mat::new("b", &graph())]) };
    a.nodes.push(Node::new("wire", wire));
    let b = go(&a, &quick());
    assert!(warns(&b).contains("the longest chart, of wire"), "{}", b.report.dump());
    a.nodes.pop();
    assert!(!warns(&go(&a, &quick())).contains("longest chart"));
}
#[test]
fn triangles_means_tris() {
    assert!(Class::default().merge(&Json::parse(r#"{"triangles": 100}"#).unwrap()).err().unwrap().0.contains("did you mean \"tris\""));
}
