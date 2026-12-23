use crate::*;
use base::{v2, v3, Dom, Res};

fn webp() -> Vec<u8> { b"RIFF\x04\0\0\0WEBP".to_vec() }

/// n x n bumpy patch around `at` with normals and uv
fn patch(n: usize, at: V3) -> Mesh {
    let mut m = Mesh::default();
    let (mut nor, mut uv) = (vec![], vec![]);
    for y in 0..n { for x in 0..n {
        let (u, v) = (x as f32 / (n - 1) as f32, y as f32 / (n - 1) as f32);
        m.pos.push(at + v3(u, v, (u * 7.0).sin() * (v * 5.0).cos() * 0.1));
        let k = v3(u - 0.5, v - 0.5, 1.0).norm();
        nor.extend([k.x, k.y, k.z]);
        uv.extend([u, v]);
    } }
    for y in 0..n - 1 { for x in 0..n - 1 {
        let i = (y * n + x) as u32;
        m.tri.extend([[i, i + 1, i + n as u32], [i + 1, i + n as u32 + 1, i + n as u32]]);
    } }
    m.set("normal", Dom::Vert, 3, nor);
    m.set("uv", Dom::Vert, 2, uv);
    m
}
fn tri(at: V3) -> Mesh { Mesh::new(vec![at, at + v3(1.0, 0.0, 0.0), at + v3(0.0, 2.0, 0.0)], vec![[0, 1, 2]]) }
fn one(mesh: Mesh) -> Scene {
    Scene { nodes: vec![Node { name: "a".into(), mesh: Some(0), ..Node::default() }], meshes: vec![Geo { prims: vec![Prim { mesh, material: None }], ..Geo::default() }], ..Scene::default() }
}

/// two bones, a skinned patch, a static child, every kind of channel, a material that uses everything
fn full() -> Scene {
    let mut skin = patch(5, v3(1.0, 2.0, 3.0));
    let n = skin.pos.len();
    skin.set("joints", Dom::Vert, 4, (0..n).flat_map(|_| [0.0, 1.0, 0.0, 0.0]).collect());
    skin.set("weights", Dom::Vert, 4, (0..n).flat_map(|i| { let w = i as f32 / n as f32 * 0.5 + 0.25; [w, 1.0 - w, 0.0, 0.0] }).collect());
    let mut lid = tri(v3(0.0, 0.0, 0.0));
    lid.set("normal", Dom::Vert, 3, [0.0, 0.0, 1.0].repeat(3));
    lid.set("tangent", Dom::Vert, 4, [1.0, 0.0, 0.0, -1.0].repeat(3));
    lid.set("uv", Dom::Vert, 2, vec![0.0, 0.25, 0.5, 1.0, 0.75, 0.5]);
    lid.set("uv1", Dom::Vert, 2, vec![-3.0, 0.25, 0.5, 1.0, 0.75, 9.0]);
    lid.set("color", Dom::Vert, 3, vec![1.0, 0.0, 0.2, 0.4, 0.6, 0.8, 0.0, 0.0, 0.0]);
    lid.set("_FURL", Dom::Vert, 3, (0..9).map(|i| i as f32).collect());
    lid.set("_SWAY", Dom::Vert, 1, vec![0.0, 0.5, 1.0]);
    lid.set("morph0.pos", Dom::Vert, 3, (0..9).map(|i| i as f32 * 0.5).collect());
    let tex = |i| Some(Tex { xform: Some(TexXform { offset: [0.5, 0.25], scale: [2.0, 3.0], rot: 0.5 }), uv: 1, sampler: Sampler { wrap: [33071, 10497], ..Sampler::default() }, ..Tex::new(i) });
    let mat = Material {
        name: "gold".into(), base: [0.5, 0.25, 1.0, 1.0], base_tex: Some(Tex::new(0)), metallic: 0.0, rough: 0.7, mr_tex: tex(1), normal_tex: Some(Tex::new(1)), normal_scale: 0.8,
        occlusion_tex: Some(Tex::new(1)), occlusion: 0.9, emissive: [1.0; 3], emissive_tex: Some(Tex::new(0)), emissive_strength: 1.7, alpha: Alpha::Mask(0.4), double_sided: true,
        ext: Json::parse(r#"{"KHR_materials_transmission":{"transmissionFactor":0.5,"transmissionTexture":{"texCoord":1,"image":1,"sampler":[9729,9987,10497,10497]}}}"#).unwrap(),
        extras: Json::parse(r#"{"kind":"metal"}"#).unwrap(),
    };
    let node = |name: &str, parent, t| Node { name: name.into(), parent, t, ..Node::default() };
    let q = Quat::axis_angle(v3(0.3, 1.0, 0.2), 0.7);
    let ch = |node, path, interp, times: &[f32], values: Vec<f32>| Channel { node, path, interp, times: times.into(), values };
    let mut s = Scene {
        name: "main".into(), copyright: "CC0".into(), extras: Json::parse(r#"{"units":"m"}"#).unwrap(),
        nodes: vec![
            node("rig", None, v3(0.0, 0.5, 0.0)), node("root", Some(0), v3(0.0, 1.0, 0.0)), node("jaw.L", Some(1), v3(0.0, 1.0, 0.5)),
            Node { mesh: Some(0), skin: Some(0), ..node("body", Some(0), v3(0.0, 0.0, 0.0)) },
            Node { mesh: Some(1), r: q, s: v3(1.0, 2.0, 1.0), extras: Json::parse(r#"{"axis":[0,1]}"#).unwrap(), ..node("lid", None, v3(4.0, 0.0, 0.0)) },
            node("socket", Some(4), v3(0.0, 0.0, 1.0)),
        ],
        meshes: vec![
            Geo { name: "body".into(), prims: vec![Prim { mesh: skin, material: Some(0) }], ..Geo::default() },
            Geo { name: "lid".into(), prims: vec![Prim { mesh: lid, material: None }], weights: vec![0.5], ..Geo::default() },
        ],
        materials: vec![mat],
        images: vec![Img { name: "base".into(), mime: "image/webp".into(), bytes: webp() }, Img { name: "orm".into(), mime: "image/png".into(), bytes: b"\x89PNG\r\n\x1a\nxyz".to_vec() }],
        skins: vec![Skin { name: "rig".into(), joints: vec![1, 2], ibm: vec![], skeleton: Some(1) }],
        clips: vec![Clip { name: "walk".into(), channels: vec![
            ch(1, Path::T, Interp::Linear, &[0.0, 0.5], vec![0.0, 1.0, 0.0, 0.0, 1.5, 0.0]),
            ch(2, Path::R, Interp::Step, &[0.0, 0.5], vec![0.0, 0.0, 0.0, 1.0, 0.0, 1.0, 0.0, 0.0]),
            ch(2, Path::S, Interp::Cubic, &[0.0], vec![0.0, 0.0, 0.0, 1.0, 1.0, 1.0, 0.0, 0.0, 0.0]),
            ch(4, Path::Weights, Interp::Linear, &[0.0, 0.5], vec![0.0, 1.0]),
            ch(4, Path::T, Interp::Linear, &[0.0], vec![4.0, 0.0, 0.0]),
        ], extras: Json::Null }],
        notes: vec![],
    };
    let w = s.world().unwrap();
    s.skins[0].ibm = vec![w[1].inv(), w[2].inv()];
    s
}

/// every triangle corner in the world at rest, skinned or not, sorted: what a viewer shows
fn shown(s: &Scene) -> Vec<[f32; 3]> {
    let w = s.world().unwrap();
    let mut out = vec![];
    for (n, node) in s.nodes.iter().enumerate() {
        let Some(m) = node.mesh else { continue };
        for p in &s.meshes[m].prims {
            for &i in p.mesh.tri.iter().flatten() {
                let v = p.mesh.pos[i as usize];
                let q = match node.skin {
                    None => w[n].point(v),
                    Some(k) => {
                        let (j, wt) = (&p.mesh.attr("joints").unwrap().data[i as usize * 4..][..4], &p.mesh.attr("weights").unwrap().data[i as usize * 4..][..4]);
                        (0..4).fold(V3::splat(0.0), |a, c| a + (w[s.skins[k].joints[j[c] as usize]] * s.skins[k].ibm[j[c] as usize]).point(v) * wt[c])
                    }
                };
                out.push([q.x, q.y, q.z]);
            }
        }
    }
    out
}
/// same points in any order
fn same(a: &[[f32; 3]], b: &[[f32; 3]], eps: f32) {
    assert_eq!(a.len(), b.len());
    for p in a { assert!(b.iter().any(|q| (0..3).all(|k| (p[k] - q[k]).abs() < eps)), "{p:?} is gone"); }
    for p in b { assert!(a.iter().any(|q| (0..3).all(|k| (p[k] - q[k]).abs() < eps)), "{p:?} is new"); }
}
fn json(glb: &[u8]) -> Json { let n = u32::from_le_bytes(glb[12..16].try_into().unwrap()) as usize; Json::parse(std::str::from_utf8(&glb[20..20 + n]).unwrap()).unwrap() }
fn strs(j: &Json, k: &str) -> Vec<String> { j.get(k).map_or(vec![], |v| v.arr().iter().map(|s| s.str().unwrap().to_string()).collect()) }

#[test]
fn plain_file_reads_back_the_same_scene() {
    let s = full();
    let f = write(&s, &WriteOpts::plain()).unwrap();
    assert_eq!(f.len() % 4, 0);
    assert_eq!(u32::from_le_bytes(f[8..12].try_into().unwrap()) as usize, f.len());
    let r = read(&f).unwrap();
    assert_eq!(r.nodes, s.nodes);
    assert_eq!(r.materials, s.materials);
    assert_eq!((&r.images, &r.skins, &r.clips, &r.name, &r.extras, &r.copyright), (&s.images, &s.skins, &s.clips, &s.name, &s.extras, &s.copyright));
    assert!(r.notes.is_empty(), "{:?}", r.notes);
    assert_eq!(r.meshes[1].weights, s.meshes[1].weights);
    for (a, b) in r.meshes.iter().zip(&s.meshes) {
        let (a, b) = (&a.prims[0].mesh, &b.prims[0].mesh);
        assert_eq!((&a.pos, &a.tri, a.attrs.len()), (&b.pos, &b.tri, b.attrs.len()));
        for x in &b.attrs { for (p, q) in a.attr(&x.name).unwrap().data.iter().zip(&x.data) { assert!((p - q).abs() < 1e-6, "{}", x.name); } }
    }
    assert_eq!(write(&r, &WriteOpts::plain()).unwrap(), f);
    let j = json(&f);
    assert_eq!(strs(&j, "extensionsRequired"), ["EXT_texture_webp"]);
    assert_eq!(strs(&j, "extensionsUsed"), ["EXT_texture_webp", "KHR_materials_emissive_strength", "KHR_materials_transmission", "KHR_texture_transform"]);
    let bare = WriteOpts { attrs: false, extras: false, ..WriteOpts::plain() };
    let r = read(&write(&s, &bare).unwrap()).unwrap();
    assert!(r.meshes[1].prims[0].mesh.attr("_SWAY").is_none() && r.nodes[4].extras == Json::Null);
}

#[test]
fn packed_layout_follows_the_contract() {
    let mut s = one(patch(40, v3(0.0, 0.0, 0.0)));
    s.meshes[0].prims[0].mesh.set("_SWAY", Dom::Vert, 1, vec![0.5; 1600]);
    let f = write(&s, &WriteOpts::packed()).unwrap();
    let j = json(&f);
    assert_eq!(strs(&j, "extensionsUsed"), ["EXT_meshopt_compression"]);
    assert_eq!(strs(&j, "extensionsRequired"), ["EXT_meshopt_compression"]);
    let bufs = j.get("buffers").unwrap();
    assert_eq!(bufs.arr().len(), 2);
    assert_eq!(bufs.at(1).unwrap().get("extensions").unwrap().dump(), r#"{"EXT_meshopt_compression":{"fallback":true}}"#);
    assert!(bufs.at(1).unwrap().get("uri").is_none());
    for v in j.get("bufferViews").unwrap().arr() {
        let e = v.get("extensions").unwrap().get("EXT_meshopt_compression").unwrap();
        let g = |j: &Json, k: &str| j.get(k).unwrap().idx().unwrap();
        assert_eq!((g(v, "buffer"), g(e, "buffer"), g(v, "byteOffset") % 4, g(e, "byteOffset") % 4), (1, 0, 0, 0));
        assert_eq!(g(v, "byteLength"), g(e, "count") * g(e, "byteStride"));
        assert_eq!(v.get("byteStride").is_some(), g(v, "target") == 34962);
    }
    let a = |k: &str| { let i = j.get("meshes").unwrap().at(0).unwrap().get("primitives").unwrap().at(0).unwrap().get("attributes").unwrap().get(k).unwrap().idx().unwrap(); j.get("accessors").unwrap().at(i).unwrap() };
    for (k, comp, stride) in [("POSITION", 5126, 12), ("NORMAL", 5122, 8), ("TEXCOORD_0", 5123, 4), ("_SWAY", 5123, 4)] {
        assert_eq!(a(k).get("componentType").unwrap().idx(), Some(comp), "{k}");
        assert_eq!(a(k).get("min").is_some(), k == "POSITION");
        assert_eq!(j.get("bufferViews").unwrap().at(a(k).get("bufferView").unwrap().idx().unwrap()).unwrap().get("byteStride").unwrap().idx(), Some(stride));
    }
    let r = read(&f).unwrap();
    same(&shown(&r), &shown(&s), 1e-7);
    assert!(f.len() < write(&s, &WriteOpts::plain()).unwrap().len() / 2);
    let strict = json(&write(&s, &WriteOpts { declare_quantization: true, ..WriteOpts::packed() }).unwrap());
    assert!(strs(&strict, "extensionsRequired").contains(&"KHR_mesh_quantization".to_string()));
}

#[test]
fn quantised_positions_show_the_same_picture() {
    let s = full();
    let f = write(&s, &WriteOpts::packed_pos()).unwrap();
    let j = json(&f);
    assert!(strs(&j, "extensionsRequired").contains(&"KHR_mesh_quantization".to_string()));
    let mut r = read(&f).unwrap();
    same(&shown(&r), &shown(&s), 2e-4);
    // the lid is animated and has a child: its own transform must not change, a child carries the mesh
    assert_eq!((r.nodes[4].t, r.nodes[4].s, r.nodes[4].mesh), (s.nodes[4].t, s.nodes[4].s, None));
    assert_eq!((r.nodes[6].parent, r.nodes[6].mesh), (Some(4), Some(1)));
    assert_eq!(r.clips[0].channels[3].node, 6);
    let w = &r.meshes[0].prims[0].mesh.attr("weights").unwrap().data;
    for w in w.chunks(4) { assert_eq!(w.iter().map(|w| (w * 255.0).round()).sum::<f32>(), 255.0); }
    // back to metres
    let before = shown(&r);
    r.bake_bind(0, &[]).unwrap();
    same(&shown(&r), &before, 1e-4);
    let (l, h) = r.meshes[0].prims[0].mesh.bounds();
    assert!((l - v3(1.0, 2.0, 2.9)).max_el() < 0.02 && ((h - l).x - 1.0).abs() < 1e-3, "{l:?} {h:?}");

    let mut s = one(patch(9, v3(5.0, 5.0, 5.0)));
    (s.nodes[0].t, s.nodes[0].r, s.nodes[0].s) = (v3(1.0, 0.0, 0.0), Quat::axis_angle(v3(0.0, 1.0, 0.0), 1.0), v3(1.0, 3.0, 1.0));
    let r = read(&write(&s, &WriteOpts::packed_pos()).unwrap()).unwrap();
    assert_eq!(r.nodes.len(), 1);
    same(&shown(&r), &shown(&s), 2e-4);
}

#[test]
fn packing_twice_changes_nothing() {
    let mut s = full();
    s.meshes.push(Geo { prims: vec![Prim { mesh: patch(60, v3(3.0, 0.0, 0.0)), material: Some(0) }], ..Geo::default() });
    s.nodes[5].mesh = Some(2);
    for o in [WriteOpts::packed(), WriteOpts::packed_pos()] {
        let a = write(&s, &o).unwrap();
        let b = write(&read(&a).unwrap(), &o).unwrap();
        assert!(a == b, "{} and {} bytes", a.len(), b.len());
    }
}

#[test]
fn weights_are_exact_over_two_sets() {
    let mut s = full();
    s.nodes[4].mesh = None;
    s.clips.clear();
    let m = &mut s.meshes[0].prims[0].mesh;
    let n = m.pos.len();
    m.set("weights", Dom::Vert, 4, [0.1f32, 0.13, 0.17, 0.11].repeat(n));
    m.set("joints1", Dom::Vert, 4, [1.0, 0.0, 1.0, 0.0].repeat(n));
    m.set("weights1", Dom::Vert, 4, [0.09, 0.2, 0.07, 0.0].repeat(n));
    for o in [WriteOpts::plain(), WriteOpts::packed()] {
        let r = read(&write(&s, &o).unwrap()).unwrap();
        let m = &r.meshes[0].prims[0].mesh;
        let sum: f32 = ["weights", "weights1"].iter().flat_map(|k| &m.attr(k).unwrap().data[..4]).sum();
        assert!((sum - 1.0).abs() < 1e-6, "{sum}");
    }
}

fn b64(d: &[u8]) -> String {
    const A: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    d.chunks(3).flat_map(|c| { let v = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32; (0..4).map(move |i| if i > c.len() { '=' } else { A[(v >> (18 - 6 * i)) as usize & 63] as char }) }).collect()
}
/// interleaved u8 normalised uv, a strip, sparse positions, a matrix, two scenes, a camera
fn foreign(uri: &str) -> String {
    format!(r#"{{"asset":{{"version":"2.0"}},"scene":1,"scenes":[{{"nodes":[2]}},{{"nodes":[0]}}],"cameras":[{{"type":"perspective"}}],
    "nodes":[{{"name":"m","mesh":0,"matrix":[0,2,0,0,-2,0,0,0,0,0,2,0,5,6,7,1]}},{{"name":"k"}},{{"name":"hidden","children":[1]}}],
    "meshes":[{{"primitives":[{{"mode":5,"attributes":{{"POSITION":0,"TEXCOORD_0":1,"_ID":2}}}},{{"mode":1,"attributes":{{"POSITION":0}}}}]}}],
    "accessors":[{{"bufferView":0,"componentType":5126,"count":4,"type":"VEC3","sparse":{{"count":1,"indices":{{"bufferView":1,"componentType":5121}},"values":{{"bufferView":1,"byteOffset":4}}}}}},
      {{"bufferView":0,"byteOffset":12,"componentType":5121,"normalized":true,"count":4,"type":"VEC2"}},{{"componentType":5123,"count":4,"type":"SCALAR"}}],
    "bufferViews":[{{"buffer":0,"byteLength":64,"byteStride":16}},{{"buffer":0,"byteOffset":64,"byteLength":16}}],"buffers":[{{"byteLength":80,"uri":"{uri}"}}]}}"#)
}
fn foreign_bin() -> Vec<u8> {
    let mut b = vec![];
    for (i, p) in [[0.0f32, 0.0, 0.0], [1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [1.0, 1.0, 0.0]].iter().enumerate() {
        p.iter().for_each(|v| b.extend(v.to_le_bytes()));
        b.extend([i as u8 * 51, 255, 0, 0]);
    }
    b.extend([3, 0, 0, 0]);
    [9.0f32, 8.0, 7.0].iter().for_each(|v| b.extend(v.to_le_bytes()));
    b
}

#[test]
fn reads_what_other_tools_write() {
    let inline = foreign(&format!("data:application/octet-stream;base64,{}", b64(&foreign_bin())));
    let s = read(inline.as_bytes()).unwrap();
    let side = foreign("my%20mesh.bin");
    assert_eq!(read_with(side.as_bytes(), &mut |u| { assert_eq!(u, "my mesh.bin"); Ok(foreign_bin()) }).unwrap(), s);
    assert!(read(side.as_bytes()).unwrap_err().0.contains("read_with"));
    for out in ["../x.bin", "a/../../x.bin", "%2e%2e/x.bin", "/x.bin", "C:/x.bin", "C:x.bin", "\\\\\\\\host\\\\share\\\\x.bin"] {
        let e = read_with(side.replace("my%20mesh.bin", out).as_bytes(), &mut |u| panic!("{u} was opened")).unwrap_err().0;
        assert!(e.contains("not in the folder"), "{out}: {e}");
    }
    let m = &s.meshes[0].prims[0].mesh;
    assert_eq!((m.pos[3], &m.tri), (v3(9.0, 8.0, 7.0), &vec![[0, 1, 2], [1, 3, 2]]));
    assert_eq!(m.attr("uv").unwrap().data, [0.0, 0.0, 0.2, 0.0, 0.4, 0.0, 0.6, 0.0]);
    assert_eq!(m.attr("_ID").unwrap().data, [0.0; 4]);
    assert_eq!((s.nodes.len(), s.nodes[0].t, s.nodes[0].s), (1, v3(5.0, 6.0, 7.0), v3(2.0, 2.0, 2.0)));
    assert!((s.world().unwrap()[0].point(v3(1.0, 0.0, 0.0)) - v3(5.0, 8.0, 7.0)).len() < 1e-5);
    assert_eq!(s.notes.len(), 3, "{:?}", s.notes);
}

#[test]
fn garbage_is_an_error_not_a_crash() {
    let mut s = full();
    s.meshes[1].prims[0].mesh.attrs.retain(|a| a.name != "color");
    for o in [WriteOpts::plain(), WriteOpts::packed_pos()] {
        let f = write(&s, &o).unwrap();
        for n in (0..f.len()).step_by(37) { assert!(read(&f[..n]).is_err()); }
        let mut seed = 1u64;
        let mut rnd = || { seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407); (seed >> 33) as usize };
        for _ in 0..4000 {
            let mut g = f.clone();
            for _ in 0..1 + rnd() % 4 {
                let i = rnd() % g.len();
                // digits for digits keeps the JSON valid, so the damage reaches the code behind it
                g[i] = if g[i].is_ascii_digit() { b'0' + (rnd() % 10) as u8 } else { rnd() as u8 };
            }
            if let Ok(s) = read(&g) { let _ = write(&s, &o); }
        }
    }
    let bad = |from: &str, to: &str| { let t = foreign("x"); assert!(t.contains(from), "{from}"); read_with(t.replacen(from, to, 1).as_bytes(), &mut |_| Ok(foreign_bin())).unwrap_err().0 };
    assert!(bad(r#""componentType":5123,"count":4"#, r#""componentType":5123,"count":4000000000"#).contains("1 GiB"));
    assert!(bad(r#""count":4"#, r#""count":5"#).contains("do not fit"));
    assert!(bad(r#""children":[1]"#, r#""children":[2]"#).contains("cycle"));
    assert!(bad(r#""scene":1"#, r#""extensionsRequired":["KHR_draco_mesh_compression"]"#).contains("KHR_draco"));
    assert!(bad(r#""byteLength":80"#, r#""byteLength":81"#).contains("cut short"));
}

#[test]
fn writer_refuses_what_gltf_cannot_hold() {
    let err = |f: &dyn Fn(&mut Scene)| { let mut s = full(); f(&mut s); write(&s, &WriteOpts::plain()).unwrap_err().0 };
    assert!(err(&|s| s.meshes[0].prims[0].mesh.set("tone", Dom::Corner, 1, vec![0.0; 96])).contains("split_verts"));
    assert!(err(&|s| s.meshes[0].prims[0].mesh.set("_sway", Dom::Vert, 5, vec![0.0; 125])).contains("5 values"));
    assert!(err(&|s| s.meshes[1].prims[0].mesh.set("sway", Dom::Vert, 1, vec![0.0; 3])).contains("_SWAY"));
    assert!(err(&|s| s.meshes[1].prims[0].mesh.attrs[0].data[0] = f32::NAN).contains("not finite"));
    assert!(err(&|s| s.images[0].bytes.clear()).contains("no bytes"));
    assert!(err(&|s| s.nodes[1].parent = Some(2)).contains("cycle"));
    assert!(err(&|s| s.meshes[0].prims[0].mesh.attrs.iter_mut().find(|a| a.name == "weights").unwrap().data[..4].fill(0.0)).contains("no skin weight"));
    assert!(err(&|s| { let m = &mut s.meshes[0].prims[0].mesh; m.set("weights1", Dom::Vert, 3, vec![0.1; 75]); m.set("joints1", Dom::Vert, 4, vec![0.0; 100]); }).contains("no weights beside"));
    assert!(err(&|s| { let m = &mut s.meshes[0].prims[0].mesh; m.set("weights1", Dom::Vert, 4, vec![-0.2; 100]); m.set("joints1", Dom::Vert, 4, vec![0.0; 100]); }).contains("0 or more"));
    assert!(err(&|s| { let c = s.clips[0].channels[0].clone(); s.clips[0].channels.push(c); }).contains("two translation"));
    assert!(write(&Scene::default(), &WriteOpts::packed()).and_then(|f| read(&f)).is_ok());
}

#[test]
fn export_transform_turns_everything_together() {
    let a = axes("+y", "+z", 1.0).unwrap();
    assert_eq!((a.point(v3(1.0, -2.0, 3.0)), a.point(v3(0.0, 0.0, 1.0))), (v3(1.0, 3.0, 2.0), v3(0.0, 1.0, 0.0)));
    assert_eq!(axes("z", "-y", 1.0).unwrap(), M4::ID);
    assert!(axes("+y", "-y", 1.0).is_err() && axes("up", "x", 1.0).is_err());
    let mirror = M4::trs(V3::splat(0.0), Quat::ID, v3(-2.0, 2.0, 2.0));
    for m in [a, axes("+z", "+x", 100.0).unwrap(), mirror] {
        let (s, mut t) = (full(), full());
        t.transform(&m, &["_FURL"]).unwrap();
        let want: Vec<[f32; 3]> = shown(&s).iter().map(|p| m.point(v3(p[0], p[1], p[2])).into()).collect();
        let size = m.dir(v3(1.0, 0.0, 0.0)).len();
        same(&shown(&t), &want, 1e-4 * size);
        // pivots move with the scene and faces still look the way their normals do
        for (a, b) in s.world().unwrap().iter().zip(t.world().unwrap()) { assert!((m.point(a.point(V3::splat(0.0))) - b.point(V3::splat(0.0))).len() < 1e-4 * size); }
        for g in &t.meshes { let p = &g.prims[0].mesh; let n = &p.attr("normal").unwrap().data; let i = p.tri[0][0] as usize * 3; assert!(p.cross(0).norm().dot(v3(n[i], n[i + 1], n[i + 2])) > 0.4); }
        let f = &t.meshes[1].prims[0].mesh.attr("_FURL").unwrap().data;
        assert_eq!(m.point(v3(3.0, 4.0, 5.0)), v3(f[3], f[4], f[5]));
        // a posed frame agrees too
        let pose = |s: &mut Scene| { let v = s.clips[0].channels[0].values.clone(); s.nodes[1].t = v3(v[3], v[4], v[5]); let v = s.clips[0].channels[1].values.clone(); s.nodes[2].r = Quat { x: v[4], y: v[5], z: v[6], w: v[7] }; };
        let mut s = s;
        pose(&mut s);
        pose(&mut t);
        let want: Vec<[f32; 3]> = shown(&s).iter().map(|p| m.point(v3(p[0], p[1], p[2])).into()).collect();
        same(&shown(&t), &want, 1e-4 * size);
    }
    let tilt = M4::trs(V3::splat(0.0), Quat::axis_angle(v3(1.0, 0.0, 0.0), 0.3), V3::splat(1.0));
    assert!(full().transform(&tilt, &[]).unwrap_err().0.contains("uneven scale"));
}

#[test]
fn edits_keep_the_picture() -> Res<()> {
    // bake: shared mesh, child, mirror
    let mut s = one(tri(v3(0.0, 0.0, 0.0)));
    s.nodes[0].s = v3(-2.0, 1.0, 1.0);
    s.nodes[0].t = v3(0.0, 0.0, 3.0);
    s.nodes.push(Node { name: "b".into(), parent: Some(0), t: v3(1.0, 0.0, 0.0), mesh: Some(0), ..Node::default() });
    let before = shown(&s);
    s.bake_transform(0, &[])?;
    same(&shown(&s), &before, 1e-6);
    assert_eq!((s.nodes[0].local(), s.meshes.len()), (M4::ID, 2));
    assert!(s.meshes[1].prims[0].mesh.cross(0).z > 0.0);
    let mut t = full();
    assert!(t.bake_transform(1, &[]).unwrap_err().0.contains("joint"));
    assert!(t.bake_transform(4, &[]).unwrap_err().0.contains("walk"));

    // split by material and back, then drop what is unused
    let mut m = patch(6, v3(0.0, 0.0, 0.0));
    m.set("mat", Dom::Face, 1, (0..50).map(|i| (i % 3) as f32).collect());
    let mut s = one(Mesh::default());
    s.materials = ["a", "b", "c", "never"].map(|n| Material { name: n.into(), ..Material::default() }).into();
    s.images = (0..3).map(|i| Img { bytes: if i == 2 { b"\x89PNG".to_vec() } else { webp() }, ..Img::default() }).collect();
    s.materials[0].base_tex = Some(Tex::new(1));
    s.materials[2].normal_tex = Some(Tex::new(0));
    s.materials[3].base_tex = Some(Tex::new(2));
    // two source materials that end up as one make one primitive
    assert_eq!(split_by_material(&m, &[Some(2), Some(0), Some(2)])?.iter().map(|p| (p.material, p.mesh.tri.len())).collect::<Vec<_>>(), [(Some(2), 33), (Some(0), 17)]);
    s.meshes[0].prims = split_by_material(&m, &[Some(2), Some(0), Some(1)])?;
    s.meshes[0].prims[2].material = Some(2);
    let before = shown(&s);
    s.merge_prims()?;
    s.remove_unused()?;
    same(&shown(&s), &before, 1e-9);
    assert_eq!(s.meshes[0].prims.iter().map(|p| (s.materials[p.material.unwrap()].name.as_str(), p.mesh.tri.len())).collect::<Vec<_>>(), [("c", 33), ("a", 17)]);
    assert_eq!((s.materials.len(), s.images.len()), (2, 1));
    assert!(split_by_material(&m, &[None]).is_err());

    // names and deletion
    let mut s = full();
    s.rename("lid", "hatch")?;
    assert!(s.rename("hatch", "root").is_err() && s.find("lid").unwrap_err().0.contains("hatch"));
    assert!(s.remove_nodes(&[2]).unwrap_err().0.contains("joint"));
    s.remove_nodes(&[0])?;
    s.remove_unused()?;
    assert_eq!((s.nodes.len(), s.meshes.len(), s.skins.len(), s.clips[0].channels.len(), s.nodes[1].parent), (2, 1, 0, 2, Some(0)));
    s.check()?;
    s.drop_attr("tangent");
    assert!(s.meshes[0].prims[0].mesh.attr("tangent").is_none());
    Ok(())
}

#[test]
fn welding_keeps_seams_and_drops_copies() {
    // unindexed patch: every corner its own vertex
    let m = patch(20, v3(0.0, 0.0, 0.0));
    let mut soup = Mesh::new(m.tri.iter().flatten().map(|&i| m.pos[i as usize]).collect(), (0..m.tri.len() as u32).map(|f| [f * 3, f * 3 + 1, f * 3 + 2]).collect());
    let mut uv: Vec<f32> = m.tri.iter().flatten().flat_map(|&i| m.attr("uv").unwrap().data[i as usize * 2..][..2].to_vec()).collect();
    soup.set("uv", Dom::Vert, 2, uv.clone());
    let verts = |m: Mesh| { let s = one(m); let r = read(&write(&s, &WriteOpts::packed()).unwrap()).unwrap(); same(&shown(&r), &shown(&s), 1e-7); r.meshes[0].prims[0].mesh.pos.len() };
    assert_eq!(verts(soup.clone()), 400);
    uv[2] = 0.5; // a seam at one corner of a shared vertex
    soup.set("uv", Dom::Vert, 2, uv);
    assert_eq!(verts(soup), 401);
}

#[test]
fn texture_transform_matches_the_spec_matrix() {
    let t = Tex { xform: Some(TexXform { offset: [0.1, 0.2], scale: [2.0, 0.5], rot: std::f32::consts::FRAC_PI_2 }), ..Tex::new(0) };
    // spec: uv' = T * R * S * uv with R = [c s; -s c], v down; (0.25, 0.5) scales to (0.5, 0.25), turns to (0.25, -0.5), moves to (0.35, -0.3)
    let r = t.apply(v2(0.25, 0.5));
    assert!((r.x - 0.35).abs() < 1e-6 && (r.y - 1.3).abs() < 1e-6, "{r:?}");
}

/// a GLB with its JSON replaced
fn with_json(glb: &[u8], j: &Json) -> Vec<u8> {
    let old = 20 + u32::from_le_bytes(glb[12..16].try_into().unwrap()) as usize;
    let mut t = j.dump().into_bytes();
    t.resize(t.len().next_multiple_of(4), b' ');
    let mut f = glb[..8].to_vec();
    f.extend(((20 + t.len() + glb.len() - old) as u32).to_le_bytes());
    f.extend((t.len() as u32).to_le_bytes());
    f.extend(b"JSON");
    f.extend(t);
    f.extend(&glb[old..]);
    f
}
/// replaces one value of the tree: number n counted depth first
fn damage(j: &mut Json, n: &mut usize, new: &Json) {
    if *n == 0 { *j = new.clone(); }
    *n = n.wrapping_sub(1);
    if *n > usize::MAX / 2 { return; }
    let kids: Vec<&mut Json> = match j { Json::Arr(v) => v.iter_mut().collect(), Json::Obj(o) => o.iter_mut().map(|x| &mut x.1).collect(), _ => return };
    for k in kids { damage(k, n, new); if *n > usize::MAX / 2 { return; } }
}
fn size(j: &Json) -> usize { 1 + match j { Json::Arr(v) => v.iter().map(size).sum(), Json::Obj(o) => o.iter().map(|x| size(&x.1)).sum(), _ => 0 } }

#[test]
fn every_json_value_replaced_by_every_wrong_one() {
    let wrong: Vec<Json> = ["null", "true", "0", "1", "3", "-1", "0.5", "255", "65536", "4294967295", "4294967296", "1e15", "1e300", "\"\"", "\"POSITION\"", "[]", "{}", "[0,0,0,0]"].iter().map(|t| Json::parse(t).unwrap()).collect();
    let mut files = vec![write(&full(), &WriteOpts::plain()).unwrap(), write(&full(), &WriteOpts::packed_pos()).unwrap()];
    // sparse accessors, a strip and interleaved bytes, as a GLB
    let (mut j, bin) = (Json::parse(&foreign("").replace(r#","uri":"""#, "")).unwrap(), foreign_bin());
    j.set("scene", 1);
    let mut g = b"glTF\x02\0\0\0\0\0\0\0\0\0\0\0JSON".to_vec();
    g.extend((bin.len() as u32).to_le_bytes());
    g.extend(b"BIN\0");
    g.extend(bin);
    files.push(with_json(&g, &j));
    for f in &files {
        read(f).unwrap();
        let j = json(f);
        base::par::each(size(&j), |at| for w in &wrong {
            let mut k = j.clone();
            damage(&mut k, &mut { at }, w);
            if let Ok(s) = read(&with_json(f, &k)) { let _ = write(&s, &WriteOpts::packed_pos()); }
        });
    }
}

#[test]
fn equal_accessors_are_stored_once() {
    let (mut s, m) = (one(patch(12, v3(0.0, 0.0, 0.0))), patch(12, v3(5.0, 0.0, 0.0)));
    s.meshes[0].prims.push(Prim { mesh: m, material: None });
    for o in [WriteOpts::plain(), WriteOpts::packed()] {
        let f = write(&s, &o).unwrap();
        // two positions; one normal, uv and index
        assert_eq!(json(&f).get("accessors").unwrap().arr().len(), 5);
        same(&shown(&read(&f).unwrap()), &shown(&s), 1e-6);
    }
    // the same bytes as RGB and as RGBA are two accessors
    let mut s = one(tri(v3(0.0, 0.0, 0.0)));
    let p = s.meshes[0].prims[0].clone();
    s.meshes[0].prims.push(p);
    for (k, n) in [(0, 3), (1, 4)] { s.meshes[0].prims[k].mesh.set("color", Dom::Vert, n, vec![0.0; 3 * n]); }
    let r = read(&write(&s, &WriteOpts::packed()).unwrap()).unwrap();
    assert_eq!(r.meshes[0].prims.iter().map(|p| p.mesh.attr("color").unwrap().n).collect::<Vec<_>>(), [3, 4]);
}

#[test]
fn nothing_is_lost_in_silence() {
    let s = full();
    // numbers JSON cannot hold, factors other readers refuse
    let err = |f: &dyn Fn(&mut Scene)| { let mut s = s.clone(); f(&mut s); write(&s, &WriteOpts::plain()).unwrap_err().0 };
    assert!(err(&|s| s.materials[0].rough = f32::NAN).contains("rough is NaN"));
    assert!(err(&|s| s.materials[0].normal_scale = f32::INFINITY).contains("materials[0].normalTexture.scale"));
    assert!(err(&|s| s.nodes[4].extras.set("mass", f64::NAN)).contains("nodes[4].extras.mass"));
    assert!(err(&|s| s.materials[0].base[3] = 1.5).contains("base is 1.5"));
    // sets and targets that do not fit together
    assert!(err(&|s| s.meshes[0].prims[0].mesh.set("weights1", Dom::Vert, 4, vec![0.1; 100])).contains("joints1"));
    assert!(err(&|s| s.meshes[1].weights = vec![0.5, 0.5]).contains("2 weights"));
    assert!(err(&|s| s.meshes[1].prims[0].mesh.set("morph0.uv", Dom::Vert, 2, vec![0.0; 6])).contains("morph0.uv"));
    assert!(err(&|s| { s.meshes[1].weights.clear(); s.meshes[1].prims[0].mesh.set("morph65535.pos", Dom::Vert, 3, vec![0.0; 9]); }).contains("131072 values"));
    // what the scene cannot hold is named
    let f = write(&s, &WriteOpts::plain()).unwrap();
    let mut t = json(&f).dump();
    for (a, b) in [
        (r#""scene":0"#, r#""scene":0,"extras":{"a":1}"#), (r#""skins":[{"#, r#""skins":[{"extras":{"a":1},"extensions":{"EXT_x":{}},"#),
        (r#""_FURL""#, r#""morph7.pos""#), (r#""targets":[{"POSITION""#, r#""targets":[{"TEXCOORD_0""#), (r#""baseColorTexture":{"#, r#""baseColorTexture":{"extensions":{"EXT_y":{}},"#),
    ] { assert_eq!(t.matches(a).count(), 1, "{a}"); t = t.replacen(a, b, 1); }
    let r = read(&with_json(&f, &Json::parse(&t).unwrap())).unwrap();
    for n in ["extras of the file", "skins: EXT_x, extras", "target 0: TEXCOORD_0", "EXT_y"] { assert!(r.notes.iter().any(|x| x.contains(n)), "{n}: {:?}", r.notes); }
    let m = &r.meshes[1].prims[0].mesh;
    assert!(m.attr("_MORPH7.POS").is_some() && m.attr("morph0.pos").unwrap().data == [0.0; 9]);
}

#[test]
fn zeros_the_file_does_not_hold_are_limited() {
    let t = foreign("x").replacen(r#"{"componentType":5123,"count":4"#, r#"{"componentType":5123,"count":50000000"#, 1);
    assert!(read_with(t.as_bytes(), &mut |_| Ok(foreign_bin())).unwrap_err().0.contains("1 GiB"));
}

/// one triangle at accessor 0 and a morph target (up 3) at 1, 36 bytes each; `rest` is the JSON after the buffers
fn morph_doc(rest: &str) -> String {
    let bin: Vec<u8> = [0.0f32, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 3.0, 0.0, 0.0, 3.0, 0.0, 0.0, 3.0, 0.0].iter().flat_map(|v| v.to_le_bytes()).collect();
    format!(r#"{{"asset":{{"version":"2.0"}},"buffers":[{{"byteLength":72,"uri":"data:application/octet-stream;base64,{}"}}],
        "bufferViews":[{{"buffer":0,"byteLength":36}},{{"buffer":0,"byteOffset":36,"byteLength":36}}],{rest}}}"#, b64(&bin))
}
const POS: &str = r#"{"bufferView":0,"componentType":5126,"count":3,"type":"VEC3"}"#;
const UP: &str = r#"{"bufferView":1,"componentType":5126,"count":3,"type":"VEC3"}"#;

#[test]
fn sparse_shape_keys_are_charged_their_real_size() {
    // 6M elements: 72 MB of values, over 1 GiB only with the surcharge meant for plain zeros
    let big = r#"{"componentType":5126,"count":6000000,"type":"VEC3","sparse":{"count":1,"indices":{"bufferView":0,"componentType":5121},"values":{"bufferView":0}}}"#;
    let s = read(morph_doc(&format!(r#""accessors":[{big}],"meshes":[{{"primitives":[{{"attributes":{{"POSITION":0}},"mode":4,"indices":1}}]}}]"#)).replace(r#""indices":1}]"#, r#""targets":[]}]"#).as_bytes());
    assert!(!s.err().is_some_and(|e| e.0.contains("1 GiB")));
}

#[test]
fn empty_targets_and_short_strides_count_against_the_file() {
    let empty = vec!["{}"; 100].join(",");
    let many = r#"{"componentType":5126,"count":900000,"type":"VEC3","sparse":{"count":1,"indices":{"bufferView":0,"componentType":5121},"values":{"bufferView":0}}}"#;
    let doc = morph_doc(&format!(r#""accessors":[{many}],"meshes":[{{"primitives":[{{"attributes":{{"POSITION":0}},"targets":[{empty}]}}]}}]"#));
    assert!(read(doc.as_bytes()).unwrap_err().0.contains("1 GiB"));
    for stride in [0, 2, 8, 256] {
        let doc = morph_doc(&format!(r#""accessors":[{POS}],"meshes":[{{"primitives":[{{"attributes":{{"POSITION":0}}}}]}}]"#)).replacen(r#""byteLength":36}"#, &format!(r#""byteLength":36,"byteStride":{stride}}}"#), 1);
        assert!(read(doc.as_bytes()).unwrap_err().0.contains("byteStride"), "{stride}");
    }
}

#[test]
fn node_weights_survive() {
    let doc = morph_doc(&format!(r#""accessors":[{POS},{UP}],"meshes":[{{"weights":[0],"primitives":[{{"attributes":{{"POSITION":0}},"targets":[{{"POSITION":1}}]}}]}}],
        "nodes":[{{"mesh":0,"weights":[1]}},{{"mesh":0,"weights":[1,2]}}]"#));
    let s = read(doc.as_bytes()).unwrap();
    assert_eq!((&s.nodes[0].weights[..], &s.nodes[1].weights[..]), (&[1.0f32][..], &[][..]));
    assert!(s.notes.iter().any(|n| n.contains("morph weights")), "{:?}", s.notes);
    for o in [WriteOpts::plain(), WriteOpts::packed_pos()] {
        assert_eq!(read(&write(&s, &o).unwrap()).unwrap().nodes[0].weights, [1.0]);
    }
}

#[test]
fn weight_tracks_of_dropped_or_empty_meshes_go_with_them() {
    let points = morph_doc(&format!(r#""accessors":[{POS},{UP},{{"bufferView":0,"componentType":5126,"count":2,"type":"SCALAR"}}],
        "meshes":[{{"primitives":[{{"mode":0,"attributes":{{"POSITION":0}},"targets":[{{"POSITION":1}}]}}]}}],"nodes":[{{"mesh":0}}],
        "animations":[{{"channels":[{{"sampler":0,"target":{{"node":0,"path":"weights"}}}}],"samplers":[{{"input":2,"output":2}}]}}]"#))
        .replacen(r#""byteOffset":36"#, r#""byteOffset":36"#, 1);
    // times 0, 0 would be refused: take x of the first two corners, 0 and 1
    let points = points.replacen(r#"{"bufferView":0,"componentType":5126,"count":2,"type":"SCALAR"}"#, r#"{"bufferView":0,"byteOffset":8,"componentType":5126,"count":2,"type":"SCALAR"}"#, 1);
    let s = read(points.as_bytes()).unwrap();
    assert!(s.clips.is_empty() && s.notes.iter().any(|n| n.contains("weights channel")), "{:?}", s.notes);

    let mut mesh = tri(v3(0.0, 0.0, 0.0));
    mesh.set("morph0.pos", Dom::Vert, 3, vec![0.0; 9]);
    mesh.tri.clear();
    let mut s = one(mesh);
    s.clips.push(Clip { name: "c".into(), channels: vec![Channel { node: 0, path: Path::Weights, interp: Interp::Linear, times: vec![0.0, 1.0], values: vec![0.0, 1.0] }], extras: Json::Null });
    assert!(read(&write(&s, &WriteOpts::plain()).unwrap()).unwrap().clips.is_empty());
}

#[test]
fn a_plain_picture_is_taken_over_avif() {
    let doc = r#"{"asset":{"version":"2.0"},"images":[{"uri":"data:image/png;base64,iVBORw0KGgo="},{"uri":"data:image/avif;base64,AAAA"}],
        "textures":[{"source":0,"extensions":{"EXT_texture_avif":{"source":1}}}],"materials":[{"pbrMetallicRoughness":{"baseColorTexture":{"index":0}}}]}"#;
    assert_eq!(read(doc.as_bytes()).unwrap().materials[0].base_tex.as_ref().unwrap().image, 0);
}

#[test]
fn same_bytes_on_any_thread_count() {
    let mut s = full();
    s.meshes[0].prims.push(Prim { mesh: patch(90, v3(0.0, 0.0, 0.0)), material: None });
    s.nodes[3].skin = None;
    let go = || [WriteOpts::plain(), WriteOpts::packed(), WriteOpts::packed_pos()].map(|o| { let f = write(&s, &o).unwrap(); (read(&f).unwrap(), f) });
    let many = go();
    let was = base::par::threads();
    base::par::set_threads(1);
    let single = go();
    base::par::set_threads(was);
    assert!(many == single);
}

/// KILN_GLB_DIR=folder: every .glb below it, in every layout, shows the same corners, and damaged copies are errors
#[test]
fn files_from_a_folder() {
    let Ok(dir) = std::env::var("KILN_GLB_DIR") else { eprintln!("skipped: set KILN_GLB_DIR to a folder of .glb files"); return };
    let (mut dirs, mut files) = (vec![std::path::PathBuf::from(dir)], vec![]);
    while let Some(d) = dirs.pop() { for e in std::fs::read_dir(d).unwrap() { let p = e.unwrap().path(); if p.is_dir() { dirs.push(p) } else if p.extension().is_some_and(|e| e == "glb") { files.push(p) } } }
    files.sort();
    for (n, p) in files.iter().enumerate() {
        let f = std::fs::read(p).unwrap();
        let s = match read(&f) { Ok(s) => s, Err(e) => { eprintln!("{}: {e}", p.display()); continue } };
        let (a, mut seed) = (shown(&s), n as u64 + 1);
        let sum = |v: &[[f32; 3]]| (0..3).map(|k| v.iter().map(|p| p[k] as f64).sum::<f64>() / v.len().max(1) as f64).collect::<Vec<_>>();
        let big = a.iter().flatten().fold(0.0f32, |m, v| m.max(v.abs()));
        for o in [WriteOpts::plain(), WriteOpts::packed(), WriteOpts::packed_pos()] {
            let w = write(&s, &o).unwrap_or_else(|e| panic!("{}: {e}", p.display()));
            let b = shown(&read(&w).unwrap());
            assert_eq!(a.len(), b.len(), "{}", p.display());
            for (x, y) in sum(&a).iter().zip(sum(&b)) { assert!((x - y).abs() < 1e-5 * big as f64, "{}: {x} {y}", p.display()); }
        }
        let text = 20 + u32::from_le_bytes(f[12..16].try_into().unwrap()) as usize;
        for k in 0..60 {
            let mut rnd = || { seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407); (seed >> 33) as usize };
            if k < 12 { assert!(read(&f[..rnd() % f.len()]).is_err()); continue; }
            let mut g = f.clone();
            for _ in 0..1 + rnd() % 3 { let i = if k % 2 == 0 { rnd() % text } else { rnd() % g.len() }; g[i] = if g[i].is_ascii_digit() { b'0' + (rnd() % 10) as u8 } else { rnd() as u8 }; }
            if let Ok(s) = read(&g) { let _ = write(&s, &WriteOpts::packed_pos()); }
        }
    }
    eprintln!("{} files", files.len());
}

/// KILN_THREE=path/to/node_modules/three: three.js' GLTFLoader sees the same scene in every layout
#[test]
fn three_js_agrees() {
    let Ok(three) = std::env::var("KILN_THREE") else { eprintln!("skipped: set KILN_THREE to a three package (0.150 or newer)"); return };
    let dir = std::env::temp_dir().join(format!("kiln-gltf-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let path = |n: &str| dir.join(n).to_string_lossy().replace('\\', "/");
    let mut jobs = vec![];
    let mut s = full();
    s.clips[0].channels.remove(2); // three divides by the length of a one-key spline
    for (n, o) in [("plain", WriteOpts::plain()), ("packed", WriteOpts::packed()), ("packed_pos", WriteOpts::packed_pos())] {
        std::fs::write(path(n), write(&s, &o).unwrap()).unwrap();
        jobs.push(Json::Arr(["same", &path("plain"), &path(n)].map(Json::from).into()));
    }
    std::fs::write(path("jobs.json"), Json::Arr(jobs).dump()).unwrap();
    let out = std::process::Command::new("node").arg(concat!(env!("CARGO_MANIFEST_DIR"), "/tests/three.mjs")).args([&three, &path("jobs.json")]).output();
    let _ = std::fs::remove_dir_all(&dir);
    match out { Err(e) => eprintln!("skipped: node does not run: {e}"), Ok(o) => assert!(o.status.success(), "{}{}", String::from_utf8_lossy(&o.stdout), String::from_utf8_lossy(&o.stderr)) }
}

#[test]
fn packed_skinned_positions_come_back_beside_the_bones() {
    let mut mesh = patch(4, v3(2.0, 3.0, 4.0));
    let n = mesh.pos.len();
    mesh.set("joints", Dom::Vert, 4, vec![0.0; n * 4]);
    mesh.set("weights", Dom::Vert, 4, [1.0, 0.0, 0.0, 0.0].repeat(n));
    let mut s = one(mesh);
    s.nodes[0].skin = Some(0);
    s.nodes.push(Node { name: "bone".into(), ..Node::default() });
    s.skins.push(Skin { joints: vec![1], ..Skin::default() });
    let back = read(&write(&s, &WriteOpts::packed_pos()).unwrap()).unwrap();
    let centre = |m: &Mesh| m.pos.iter().fold(v3(0.0, 0.0, 0.0), |a, &p| a + p) * (1.0 / m.pos.len() as f32);
    assert!((centre(&back.meshes[0].prims[0].mesh) - centre(&s.meshes[0].prims[0].mesh)).len() < 1e-3);
}

#[test]
fn emissive_above_one_is_written_as_strength_and_the_scene_name_gives_way() {
    let mut s = one(tri(v3(0.0, 0.0, 0.0)));
    s.name = "a".into();
    s.materials.push(Material { emissive: [2.0, 0.5, 0.0], ..Material::default() });
    s.meshes[0].prims[0].material = Some(0);
    let w = write(&s, &WriteOpts::plain()).unwrap();
    assert!(json(&w).get("scenes").unwrap().arr()[0].get("name").is_none());
    let m = &read(&w).unwrap().materials[0];
    assert_eq!((m.emissive, m.emissive_strength), ([1.0, 0.25, 0.0], 2.0));
}

#[test]
fn a_colour_a_rounding_above_one_is_still_bytes() {
    let mut m = tri(v3(0.0, 0.0, 0.0));
    m.set("color", Dom::Vert, 3, vec![1.000_000_2, 0.5, -0.000_000_1, 1.0, 1.0, 1.0, 0.0, 0.0, 0.0]);
    let j = json(&write(&one(m), &WriteOpts::packed()).unwrap());
    let at = j.get("meshes").unwrap().arr()[0].get("primitives").unwrap().arr()[0].get("attributes").unwrap().get("COLOR_0").unwrap().idx().unwrap();
    assert_eq!(j.get("accessors").unwrap().arr()[at].get("componentType").unwrap().num(), Some(5121.0));
}
