use crate::*;
use base::{v3, Json, Mesh, Quat, M4, V3};
use gltf::*;

/// (curve, linear colour in, linear colour out), printed by tests/tone_oracle.py
pub(crate) const TONES: [(Tone, [f32; 3], [f32; 3]); 6] = [
    (Tone::Aces, [0.18, 0.18, 0.18], [0.213105, 0.213105, 0.213103]),
    (Tone::Aces, [1.0, 0.4, 0.1], [0.813260, 0.497453, 0.166767]),
    (Tone::Aces, [0.02, 0.3, 4.0], [0.331634, 0.415185, 0.980610]),
    (Tone::Agx, [0.18, 0.18, 0.18], [0.214549, 0.214502, 0.214499]),
    (Tone::Agx, [1.0, 0.4, 0.1], [0.622399, 0.375986, 0.198847]),
    (Tone::Agx, [0.02, 0.3, 4.0], [0.280814, 0.505963, 0.986403]),
];

/// a 2 x 2 square at height z that faces +z, uv 0..1
fn quad(z: f32) -> Mesh {
    let mut m = Mesh { pos: vec![v3(-1.0, -1.0, z), v3(1.0, -1.0, z), v3(1.0, 1.0, z), v3(-1.0, 1.0, z)], tri: vec![[0, 1, 2], [0, 2, 3]], ..Default::default() };
    m.set("uv", base::Dom::Vert, 2, vec![0.0, 0.0, 1.0, 0.0, 1.0, 1.0, 0.0, 1.0]);
    m
}
fn matte(c: [f32; 4]) -> Material { Material { base: c, metallic: 0.0, rough: 1.0, ..Default::default() } }
fn glow(c: [f32; 4]) -> Material { Material { ext: Json::parse(r#"{"KHR_materials_unlit":{}}"#).unwrap(), ..matte(c) } }
const GREY: [f32; 4] = [0.5, 0.5, 0.5, 1.0];
/// one node per (mesh, material)
fn scene(parts: Vec<(Mesh, Material)>) -> Scene {
    let mut s = Scene::default();
    for (i, (mesh, m)) in parts.into_iter().enumerate() {
        s.materials.push(m);
        s.meshes.push(Geo { prims: vec![Prim { mesh, material: Some(i) }], ..Default::default() });
        s.nodes.push(Node { name: format!("n{i}"), mesh: Some(i), ..Default::default() });
    }
    s
}
fn image(s: &mut Scene, w: usize, h: usize, px: &[u8]) -> Tex {
    let mut im = Image::new(w, h, 3);
    im.px.copy_from_slice(px);
    s.images.push(Img { bytes: img::png_encode_level(&im, 1), ..Default::default() });
    Tex::new(s.images.len() - 1)
}
fn look(extra: &str) -> Look { custom(&format!(r#"{{"background":"none","env":0,"tone":"none"{extra}}}"#)) }
fn custom(json: &str) -> Look { Look::from_json(&Json::parse(json).unwrap(), &mut |_| unreachable!()).unwrap() }
const SUN: &str = r#","lights":[{"type":"sun","from":[0,0,1],"intensity":2}]"#;
/// 5 m in front; parallel, 2 m high
fn front() -> Cam { Cam { ortho: Some(2.0), ..Cam::new(v3(0.0, 0.0, 5.0), v3(0.0, 0.0, 0.0), 30.0) } }
fn lens() -> Cam { Cam { ortho: None, ..front() } }
fn shoot(s: &Scene, k: &Look, c: &Cam) -> Image { render(s, c, k, 32, 32, 1).unwrap() }
/// linear colour and alpha of a pixel
fn px(im: &Image, x: usize, y: usize) -> [f32; 4] { let p = im.at(x, y); std::array::from_fn(|i| if i == 3 { p.get(3).map_or(1.0, |&a| a as f32 / 255.0) } else { base::image::srgb_to_linear(p[i] as f32 / 255.0) }) }
#[track_caller]
fn near(got: [f32; 4], want: [f32; 4]) { assert!(got.iter().zip(want).all(|(a, b)| (a - b).abs() < 0.004 + b * 0.01), "{got:?}, wanted {want:?}"); }
/// Lambert and GGX with everything head on, per unit of light
fn head_on(c: f32, rough: f32) -> f32 { (c + 0.04 * 0.25 / rough.powi(4)) / std::f32::consts::PI }

#[test]
fn sun_on_a_plane_is_lambert_plus_ggx() {
    for r in [1.0, 0.6] {
        let im = shoot(&scene(vec![(quad(0.0), Material { rough: r, ..matte([0.8, 0.4, 0.1, 1.0]) })]), &look(SUN), &front());
        near(px(&im, 16, 16), [2.0 * head_on(0.8, r), 2.0 * head_on(0.4, r), 2.0 * head_on(0.1, r), 1.0]);
    }
}

#[test]
fn culling_mirroring_and_double_sides() {
    let mut s = scene(vec![(quad(0.0), matte(GREY))]);
    let behind = Cam { eye: v3(0.0, 0.0, -5.0), ..front() };
    assert_eq!(px(&shoot(&s, &look(SUN), &behind), 16, 16)[3], 0.0);
    s.materials[0].double_sided = true;
    assert_eq!(px(&shoot(&s, &look(SUN), &behind), 16, 16)[3], 1.0);
    // a mirrored node turns the winding round, and the engine turns it back
    s.materials[0].double_sided = false;
    s.nodes[0].s = v3(-1.0, 1.0, 1.0);
    let c = 2.0 * head_on(0.5, 1.0);
    near(px(&shoot(&s, &look(SUN), &front()), 16, 16), [c, c, c, 1.0]);
}

#[test]
fn mask_blend_and_vertex_colour() {
    let mut a = quad(1.0);
    a.set("color", base::Dom::Vert, 4, [1.0, 0.5, 1.0, 0.5].repeat(4));
    let mut s = scene(vec![(a, Material { alpha: Alpha::Blend, ..glow([1.0, 1.0, 0.0, 1.0]) }), (quad(0.0), glow([0.0, 0.0, 0.6, 1.0]))]);
    for (alpha, want) in [(Alpha::Blend, [0.5, 0.25, 0.3, 1.0]), (Alpha::Mask(0.6), [0.0, 0.0, 0.6, 1.0]), (Alpha::Mask(0.4), [1.0, 0.5, 0.0, 1.0])] {
        s.materials[0].alpha = alpha;
        near(px(&shoot(&s, &look(""), &front()), 16, 16), want);
    }
}

#[test]
fn fog_absorption_and_exposure() {
    let mut s = scene(vec![(quad(0.0), matte([0.0, 0.0, 0.0, 1.0]))]);
    s.materials[0].emissive = [0.8, 0.8, 0.8];
    near(px(&shoot(&s, &look(r#","absorb":[0.3,0.1,0],"exposure":0.5"#), &lens()), 16, 16), [0.4 * (-1.5f32).exp(), 0.4 * (-0.5f32).exp(), 0.4, 1.0]);
    let k = 1.0 - (-(0.1f32 * 5.0).powi(2)).exp();
    near(px(&shoot(&s, &look(r#","fog":{"color":[0,0,1],"density":0.1}"#), &lens()), 16, 16), [0.8 * (1.0 - k), 0.8 * (1.0 - k), 0.8 * (1.0 - k) + k, 1.0]);
}

#[test]
fn point_and_hemisphere_lights() {
    let s = scene(vec![(quad(0.0), matte(GREY))]);
    let c = 4.0 / 4.0 * head_on(0.5, 1.0);
    near(px(&shoot(&s, &look(r#","lights":[{"type":"point","at":[0,0,2],"intensity":4}]"#), &front()), 16, 16), [c, c, c, 1.0]);
    // a normal along the horizon gets half of each
    let c = 0.5 / std::f32::consts::PI;
    near(px(&shoot(&s, &look(r#","lights":[{"type":"hemisphere","sky":[2,0,0],"ground":[0,2,0]}]"#), &front()), 16, 16), [c, c, 0.0, 1.0]);
}

#[test]
fn shadows_fall_and_masks_let_light_through() {
    let mut s = scene(vec![(quad(0.0), matte(GREY)), (quad(1.0), matte(GREY))]);
    // the blocker stands aside for the camera, not for the light
    s.nodes[1].t = v3(1.0, 0.0, 0.0);
    let k = look(r#","lights":[{"type":"sun","from":[1,0,1]}]"#);
    let c = Cam { ortho: Some(4.0), ..front() };
    assert_eq!(px(&shoot(&s, &k, &c), 14, 16), [0.0, 0.0, 0.0, 1.0]);
    s.materials[1].alpha = Alpha::Mask(0.5);
    s.materials[1].base[3] = 0.2;
    assert!(px(&shoot(&s, &k, &c), 14, 16)[0] > 0.1);
}

#[test]
fn textures_turn_shift_and_fade_to_their_mean() {
    let mut s = scene(vec![(quad(0.0), glow([1.0; 4]))]);
    // red, green over blue, white
    let mut t = image(&mut s, 2, 2, &[255, 0, 0, 0, 255, 0, 0, 0, 255, 255, 255, 255]);
    t.sampler = Sampler { mag: 9728, min: 9728, wrap: [10497; 2] };
    let mut at = |t: &Tex| { s.materials[0].base_tex = Some(t.clone()); let p = shoot(&s, &look(""), &front()); [(8, 8), (24, 8), (8, 24)].map(|(x, y)| [p.at(x, y)[0], p.at(x, y)[1], p.at(x, y)[2]]) };
    assert_eq!(at(&t), [[255, 0, 0], [0, 255, 0], [0, 0, 255]]);
    t.xform = Some(TexXform { offset: [0.5, 0.0], ..Default::default() });
    assert_eq!(at(&t), [[0, 255, 0], [255, 0, 0], [255, 255, 255]]);
    // 400 checks a side on 32 pixels: the picture must be even grey at the linear mean
    let mut t = image(&mut s, 2, 2, &[255, 255, 255, 0, 0, 0, 0, 0, 0, 255, 255, 255]);
    t.xform = Some(TexXform { scale: [200.0; 2], ..Default::default() });
    s.materials[0].base_tex = Some(t);
    let p = shoot(&s, &look(""), &front());
    for (x, y) in [(3, 5), (16, 16), (30, 9)] { near(px(&p, x, y), GREY); }
}

#[test]
fn normal_maps_agree_with_and_without_tangents() {
    let mut s = scene(vec![(quad(0.0), matte(GREY))]);
    // leans to +u and up by the same amount
    let t = image(&mut s, 1, 1, &[191, 191, 218]);
    s.materials[0].normal_tex = Some(t);
    s.meshes[0].prims[0].mesh.set("normal", base::Dom::Vert, 3, [0.0, 0.0, 1.0].repeat(4));
    let k = Scenery::new(look(SUN));
    let shot = |s: &Scene| { let l = Loaded::new(s).unwrap(); let im = Stage::new(&[Item::new(&l)]).unwrap().render(&front(), &k, Mode::Normal, 32, 32, 1).unwrap(); im.at(16, 16).to_vec() };
    let bare = shot(&s);
    s.meshes[0].prims[0].mesh.set("tangent", base::Dom::Vert, 4, [1.0, 0.0, 0.0, 1.0].repeat(4));
    let given = shot(&s);
    assert!(bare.iter().zip(&given).all(|(a, b)| a.abs_diff(*b) <= 1), "{bare:?} {given:?}");
    assert!(given.iter().zip([191u8, 191, 218]).all(|(a, b)| a.abs_diff(b) <= 3), "{given:?}");
}

/// a square whose joint lifts it by 2 m within a second
fn lifted() -> Scene {
    let mut s = scene(vec![(quad(0.0), matte(GREY))]);
    let m = &mut s.meshes[0].prims[0].mesh;
    m.set("joints", base::Dom::Vert, 4, vec![0.0; 16]);
    m.set("weights", base::Dom::Vert, 4, [1.0, 0.0, 0.0, 0.0].repeat(4));
    s.nodes[0].skin = Some(0);
    // the format ignores where a skinned node itself stands
    s.nodes[0].t = v3(50.0, 0.0, 0.0);
    s.nodes.push(Node { name: "joint".into(), ..Default::default() });
    s.skins.push(Skin { joints: vec![1], ..Default::default() });
    s.clips.push(Clip { name: "up".into(), channels: vec![Channel { node: 1, path: Path::T, interp: Interp::Linear, times: vec![0.0, 1.0], values: vec![0.0, 0.0, 0.0, 0.0, 2.0, 0.0] }], ..Default::default() });
    s
}

#[test]
fn skins_and_clips_pose() {
    let s = lifted();
    let l = Loaded::new(&s).unwrap();
    let low = |t: f32| Stage::new(&[Item { clip: Some(("up", t)), ..Item::new(&l) }]).unwrap().lo;
    for (t, y) in [(0.0, -1.0), (0.5, 0.0), (1.0, 1.0), (9.0, 1.0)] { assert!((low(t) - v3(-1.0, y, 0.0)).len() < 1e-5, "{t}: {:?}", low(t)); }
    let e = Stage::new(&[Item { clip: Some(("upp", 0.0)), ..Item::new(&l) }]).err().unwrap().to_string();
    assert!(e.ends_with("has: up"), "{e}");
    let im = clip_sheet(&l, &Scenery::new(Look::preset("day").unwrap()), &ClipSheet { w: 400, frames: 4, ..Default::default() }).unwrap();
    assert_eq!((im.w, im.h), (400, 100));
    // two files that list their clips in different orders, one of them only in the second
    let (mut a, mut b) = (lifted(), lifted());
    let named = |s: &Scene, n: &str| Clip { name: n.into(), ..s.clips[0].clone() };
    a.clips.push(named(&a, "down"));
    b.clips.insert(0, named(&b, "bow"));
    b.clips.insert(1, named(&b, "down"));
    let (a, b) = (Loaded::new(&a).unwrap(), Loaded::new(&b).unwrap());
    let k = Scenery::new(Look::preset("day").unwrap());
    let strips = |clips: &[&str], other| clip_sheet(&a, &k, &ClipSheet { w: 400, frames: 4, clips, other, ..Default::default() });
    let both = strips(&[], Some((&b, ["a", "b"]))).unwrap();
    assert_eq!((both.w, both.h), (400, 500), "bow of b, down and up of both");
    let row = |im: &Image, r: usize| im.px[r * 100 * 400 * 3..][..100 * 400 * 3].to_vec();
    // the first cell's label names the file, so compare from the second on
    let rest = |r: Vec<u8>| r.chunks(400 * 3).flat_map(|l| l[100 * 3..].to_vec()).collect::<Vec<_>>();
    assert!(rest(row(&both, 1)) == rest(row(&both, 2)) && rest(row(&both, 3)) == rest(row(&both, 4)) && rest(row(&both, 0)) != rest(row(&both, 1)));
    assert_eq!(strips(&["bow"], Some((&b, ["a", "b"]))).unwrap().h, 100);
    assert!(strips(&["bow"], None).unwrap_err().0.contains("down"));
}

#[test]
fn every_vertex_is_in_the_picture() {
    let mut s = scene(vec![(quad(0.0), matte(GREY)), (quad(0.3), matte(GREY))]);
    s.nodes[0].r = Quat::axis_angle(v3(0.3, 0.9, 0.1).norm(), 1.1);
    s.nodes[1].t = v3(7.0, 0.2, -3.0);
    let l = Loaded::new(&s).unwrap();
    let g = Stage::new(&[Item::new(&l)]).unwrap();
    for (name, v) in View::ALL { if v != View::Close { for aspect in [0.3, 1.0, 3.0] {
        let c = Cam::view(&g, v, 40.0, aspect);
        let (r, u, f) = c.axes();
        let ty = (c.fov_deg.to_radians() * 0.5).tan();
        let reach = |p: V3| { let d = p - c.eye; let z = d.dot(f); assert!(z > 0.0, "{name}"); (d.dot(r) / z / ty / aspect).abs().max((d.dot(u) / z / ty).abs()) };
        let far = g.points().iter().map(|&p| reach(p)).fold(0.0, f32::max);
        assert!((0.6..=1.0).contains(&far), "{name} {aspect}: {far}");
    } } }
}

#[test]
fn looks_name_their_mistakes() {
    for n in LOOKS { assert_eq!(Look::preset(n).unwrap().name, n); }
    let bad = |j: &str| Look::from_json(&Json::parse(j).unwrap(), &mut |f| base::bail!("no file {f}")).unwrap_err().to_string();
    for (j, hint) in [
        (r#"{"exposre":1}"#, "\"exposure\""), (r#"{"base":"overcats"}"#, "\"overcast\""), (r#"{"tone":"aecs"}"#, "\"aces\""), (r#"{"fog":{"colour":[1,1,1]}}"#, "\"color\""),
        (r#"{"lights":[{"type":"sunn"}]}"#, "\"sun\""), (r#"{"exposure":-1}"#, "from 0"), (r#"{"sky":{"image":"a.hdr"}}"#, "a.hdr"), (r##"{"background":"#12"}"##, "#rrggbb"), ("[1]", "object"),
    ] { let e = bad(j); assert!(e.contains(hint), "{j}: {e}"); }
    assert!(Mode::parse("wires").unwrap_err().to_string().contains("\"wire\""));
    for (n, m) in Mode::ALL { assert!(Mode::parse(n).unwrap() == m && m.name() == n); }
    for (n, v) in View::ALL { assert!(View::parse(n).unwrap() == v && v.name() == n); }
}

#[test]
fn sheets_repeat_and_hold_their_cells() {
    let mut s = scene(vec![(quad(0.0), matte([0.5, 0.4, 0.3, 1.0])), (quad(0.6), matte([0.2, 0.4, 0.7, 1.0]))]);
    let t = image(&mut s, 8, 8, &[200; 192]);
    s.materials[0].mr_tex = Some(t);
    let l = Loaded::new(&s).unwrap();
    let k = Scenery::new(Look::preset("studio").unwrap());
    let lods = [(&l, 60)];
    let o = PropSheet { w: 640, h: 480, spp: 4, name: "box", kb: 1.5, lods: &lods, figure: Some(&l), ..Default::default() };
    let a = prop_sheet(&l, &k, &o).unwrap();
    assert_eq!((a.w, a.h, a.ch), (640, 480, 3));
    assert_eq!(a.px, prop_sheet(&l, &k, &o).unwrap().px);
    let g = Stage::new(&[Item::new(&l)]).unwrap();
    let round = g.turntable(&k, 2, 40, 30, 1).unwrap();
    assert!(round.len() == 2 && mean_difference(&round[0], &round[1]).unwrap() > 0.01);
    assert_eq!(kit_sheet(&l, &k, 400, 4, 0.0, 1).unwrap().h, 100);
    let cell = || Cell::new(What::Picture(Image::new(3, 3, 4)), "a label that is far too long for the cell it is in");
    let g = Grid { w: 200, h: 100, cols: 2, rows: 1, spp: 1, front_deg: 0.0 };
    assert!(sheet(&[cell(), cell()], &g).is_ok());
    assert!(sheet(&[cell(), cell(), cell()], &g).unwrap_err().to_string().contains("does not fit"));
    assert!(sheet(&[], &Grid { cols: 0, ..g }).is_err());
    assert_eq!(mean_difference(&a, &a).unwrap(), 0.0);
    assert!(mean_difference(&a, &Image::new(1, 1, 3)).is_err());
}

#[test]
fn pictures_survive_their_formats() {
    let im = shoot(&scene(vec![(quad(0.0), matte([0.5, 0.4, 0.3, 1.0]))]), &Look::preset("day").unwrap(), &front());
    for (n, back) in [("a.png", img::png_decode as fn(&[u8]) -> Res<Image>), ("jpg", img::jpeg_decode), ("webp", webp::decode)] {
        let b = back(&encode(&im, Format::parse(n).unwrap(), 95.0).unwrap()).unwrap();
        assert!(mean_difference(&im, &b).unwrap() < 0.03, "{n}");
    }
    assert!(Format::parse("x.gif").is_err() && encode(&im, Format::Png, f32::NAN).is_err());
}

#[test]
fn staff_bands_follow_the_size() {
    for (size, unit, top) in [(0.3, 0.1, 0.3), (1.2, 0.1, 1.2), (3.7, 1.0, 4.0), (40.0, 10.0, 40.0)] {
        let (s, u) = scale_staff(size);
        let hi = Stage::new(&[Item::new(&Loaded::new(&s).unwrap())]).unwrap().hi.y;
        // a size on a band's edge may round up to one more
        assert!((u - unit).abs() < 1e-4 * unit && hi > top - 0.01 * unit && hi < top + 1.01 * unit, "{size}: {u} {hi}");
    }
}

#[test]
fn garbage_is_an_error() {
    let k = look("");
    let fails = |s: &Scene| render(s, &front(), &k, 8, 8, 1).unwrap_err().to_string();
    fails(&Scene::default());
    let good = scene(vec![(quad(0.0), matte(GREY))]);
    for (w, h, spp) in [(0, 8, 1), (8, 100_000, 1), (8, 8, 0)] { assert!(render(&good, &front(), &k, w, h, spp).is_err()); }
    for c in [Cam { eye: v3(f32::NAN, 0.0, 0.0), ..front() }, Cam { ortho: Some(0.0), ..front() }, Cam { fov_deg: 180.0, ..lens() }] { assert!(render(&good, &c, &k, 8, 8, 1).is_err()); }
    let with = |f: fn(&mut Scene)| { let mut s = good.clone(); f(&mut s); s };
    assert!(fails(&with(|s| { s.images.push(Img { bytes: vec![1, 2, 3], ..Default::default() }); s.materials[0].base_tex = Some(Tex::new(0)); })).contains("PNG"));
    fails(&with(|s| s.materials[0].base_tex = Some(Tex::new(7))));
    fails(&with(|s| s.meshes[0].prims[0].mesh.tri[0] = [0, 1, 99]));
    fails(&with(|s| s.meshes[0].prims[0].mesh.pos[0].x = f32::INFINITY));
    fails(&with(|s| s.nodes[0].parent = Some(0)));
}

/// a unit sphere with smooth normals
fn ball() -> Mesh {
    const N: usize = 48;
    let mut m = Mesh::default();
    for j in 0..=N { for i in 0..=N {
        let ((s, c), (sp, cp)) = ((i as f32 / N as f32 * std::f32::consts::TAU).sin_cos(), (j as f32 / N as f32 * std::f32::consts::PI).sin_cos());
        m.pos.push(v3(sp * s, cp, sp * c));
    } }
    let k = N as u32 + 1;
    for j in 0..N as u32 { for i in 0..N as u32 { let a = j * k + i; m.tri.extend([[a, a + k, a + 1], [a + 1, a + k, a + k + 1]]); } }
    let n = m.pos.iter().flat_map(|p| [p.x, p.y, p.z]).collect();
    m.set("normal", base::Dom::Vert, 3, n);
    m
}

#[test]
fn a_white_sphere_in_a_white_world_stays_white() {
    let k = custom(r#"{"background":"none","env":1,"tone":"none","exposure":0.5,"lights":[],"ground":null,"sky":{"top":[1,1,1],"horizon":[1,1,1],"ground":[1,1,1],"lobes":[]}}"#);
    for (metallic, rough) in [(1.0, 0.05), (1.0, 0.35), (1.0, 0.7), (1.0, 1.0), (0.0, 0.2), (0.0, 1.0)] {
        let im = shoot(&scene(vec![(ball(), Material { metallic, rough, ..matte([1.0; 4]) })]), &k, &front());
        // middle, halfway and near the outline
        for (x, y) in [(16, 16), (24, 16), (16, 4), (29, 16)] {
            let c = px(&im, x, y)[0] * 2.0;
            assert!((c - 1.0).abs() < 0.02, "metal {metallic} rough {rough} at {x},{y}: {c}");
        }
    }
}

#[test]
fn skinning_matches_numpy() {
    // printed by tests/skin_oracle.py
    const WANT: [[f32; 3]; 4] = [[0.534746, -0.183136, 0.000000], [1.323728, 1.510517, 0.467542], [0.162768, 2.469313, -0.198950], [0.664790, 2.142044, 0.223389]];
    let mut m = Mesh { pos: vec![v3(0.5, 0.0, 0.0), v3(1.5, 1.2, 0.3), v3(0.8, 2.5, -0.4), v3(1.0, 2.0, 0.0)], tri: vec![[0, 1, 2], [0, 2, 3]], ..Default::default() };
    m.set("joints", base::Dom::Vert, 4, vec![0.0, 1.0, 2.0, 0.0, 0.0, 1.0, 2.0, 0.0, 1.0, 2.0, 0.0, 0.0, 2.0, 0.0, 0.0, 0.0]);
    m.set("weights", base::Dom::Vert, 4, vec![1.0, 0.0, 0.0, 0.0, 0.25, 0.75, 0.0, 0.0, 0.4, 0.5, 0.1, 0.0, 1.0, 0.0, 0.0, 0.0]);
    let mut s = scene(vec![(m, matte(GREY))]);
    // the skinned mesh's own node must be ignored
    s.nodes[0].t = v3(5.0, 5.0, 5.0);
    s.nodes[0].skin = Some(0);
    for (i, (t, parent)) in [(v3(1.0, 0.0, 0.0), None), (v3(0.0, 1.0, 0.0), Some(1)), (v3(0.0, 1.0, 0.0), Some(2))].into_iter().enumerate() {
        s.nodes.push(Node { name: format!("j{i}"), t, parent, ..Default::default() });
    }
    // rest joints sit at (1,0,0), (1,1,0), (1,2,0)
    let ibm = (0..3).map(|i| M4::trs(v3(-1.0, -(i as f32), 0.0), Quat::ID, V3::splat(1.0))).collect();
    s.skins.push(Skin { joints: vec![1, 2, 3], ibm, ..Default::default() });
    let ch = |node, path, interp, values: Vec<f32>| Channel { node, path, interp, times: vec![0.2, 1.8], values };
    s.clips.push(Clip { name: "c".into(), channels: vec![
        ch(1, Path::R, Interp::Linear, vec![0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.6f32.sin(), 0.6f32.cos()]),
        ch(2, Path::T, Interp::Cubic, vec![0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 2.0, 0.0, 0.0, 0.0, 0.0, -1.0, 0.0, 1.5, 0.5, 0.0, 0.0, 0.0]),
        ch(3, Path::S, Interp::Step, vec![2.0, 1.0, 1.0, 3.0, 3.0, 3.0]),
    ], ..Default::default() });
    let l = Loaded::new(&s).unwrap();
    let st = Stage::new(&[Item { clip: Some(("c", 0.7)), ..Item::new(&l) }]).unwrap();
    for (p, w) in st.points().iter().zip(WANT) { assert!((*p - V3::from(w)).len() < 1e-4, "{p:?} {w:?}"); }
}

#[test]
fn a_mirrored_placement_of_a_skinned_mesh_is_not_culled() {
    let s = lifted();
    let l = Loaded::new(&s).unwrap();
    let at = M4::trs(V3::splat(0.0), Quat::ID, v3(-1.0, 1.0, 1.0));
    let st = Stage::new(&[Item { at, ..Item::new(&l) }]).unwrap();
    let im = st.render(&front(), &Scenery::new(look(SUN)), Mode::Lit, 32, 32, 1).unwrap();
    assert_eq!(px(&im, 16, 16)[3], 1.0);
}

/// bytes of the middle pixel in a data mode
fn middle(s: &Scene, mode: Mode) -> [u8; 3] {
    let l = Loaded::new(s).unwrap();
    let im = Stage::new(&[Item::new(&l)]).unwrap().render(&front(), &Scenery::new(look("")), mode, 32, 32, 1).unwrap();
    std::array::from_fn(|i| im.at(16, 16)[i])
}

#[test]
fn normal_maps_follow_mirrored_and_turned_uvs() {
    let mut s = scene(vec![(quad(0.0), matte(GREY))]);
    let t = image(&mut s, 1, 1, &[191, 191, 218]);
    s.materials[0].normal_tex = Some(t);
    s.meshes[0].prims[0].mesh.set("normal", base::Dom::Vert, 3, [0.0, 0.0, 1.0].repeat(4));
    // u runs to the left: the lean along +u points left, up stays up
    s.meshes[0].prims[0].mesh.set("uv", base::Dom::Vert, 2, vec![1.0, 0.0, 0.0, 0.0, 0.0, 1.0, 1.0, 1.0]);
    let [r, g, _] = middle(&s, Mode::Normal);
    assert!(r < 100 && g > 156, "mirrored: {r} {g}");
    s.meshes[0].prims[0].mesh.set("tangent", base::Dom::Vert, 4, [-1.0, 0.0, 0.0, -1.0].repeat(4));
    let [r, g, _] = middle(&s, Mode::Normal);
    assert!(r < 100 && g > 156, "mirrored with tangents: {r} {g}");
    // a quarter turn of the texture turns the frame with it: +u now points down, +v right
    let mut s = scene(vec![(quad(0.0), matte(GREY))]);
    let mut t = image(&mut s, 1, 1, &[191, 191, 218]);
    t.xform = Some(TexXform { rot: std::f32::consts::FRAC_PI_2, ..Default::default() });
    s.materials[0].normal_tex = Some(t);
    let [r, g, _] = middle(&s, Mode::Normal);
    assert!(r > 156 && g < 100, "turned: {r} {g}");
    // no uv: there is no frame, the surface keeps its normal
    s.meshes[0].prims[0].mesh.attrs.clear();
    let [r, g, b] = middle(&s, Mode::Normal);
    assert!(r.abs_diff(128) <= 1 && g.abs_diff(128) <= 1 && b == 255, "no uv: {r} {g} {b}");
}

#[test]
fn only_colour_maps_are_read_as_srgb() {
    let mut s = scene(vec![(quad(0.0), glow([1.0; 4]))]);
    let t = image(&mut s, 1, 1, &[128, 128, 128]);
    // one image in both roles is decoded once for each
    s.materials[0].base_tex = Some(t.clone());
    s.materials[0].mr_tex = Some(t);
    (s.materials[0].metallic, s.materials[0].rough) = (1.0, 1.0);
    assert_eq!(middle(&s, Mode::Base), [128; 3]);
    assert_eq!(middle(&s, Mode::Orm), [255, 128, 128]);
    let mut s = scene(vec![(quad(0.0), Material { emissive: [1.0; 3], ..matte([0.0, 0.0, 0.0, 1.0]) })]);
    let t = image(&mut s, 1, 1, &[128, 128, 128]);
    s.materials[0].emissive_tex = Some(t);
    // black dielectric in the dark: only the glow is left
    assert!(shoot(&s, &look(r#","lights":[]"#), &front()).at(16, 16)[0].abs_diff(128) <= 1);
}

#[test]
fn a_mesh_without_uv_is_marked_in_uv_mode() {
    let mut s = scene(vec![(quad(0.0), matte(GREY))]);
    let with = middle(&s, Mode::Uv);
    s.meshes[0].prims[0].mesh.attrs.clear();
    let [r, g, b] = middle(&s, Mode::Uv);
    assert!(r > 100 && g < 60 && b > 80 && with != [r, g, b], "{r} {g} {b}");
}

#[test]
fn cut_out_cards_cast_no_contact_shadow() {
    let flat = |mut m: Mesh, y: f32| { for p in &mut m.pos { *p = v3(p.x, y, -p.y); } m.attrs.clear(); m };
    let card = |alpha: f32| Material { alpha: Alpha::Mask(0.5), ..matte([1.0, 1.0, 1.0, alpha]) };
    // a lid close over the middle of the floor, and a second one high up that only widens the box
    let s = |alpha: f32| scene(vec![(flat(quad(0.0), -0.9), card(alpha)), (flat(quad(0.0), 1.0), card(0.0))]);
    let k = |contact: u32| custom(&format!(r##"{{"background":"#808080","env":1,"tone":"none","lights":[],"sky":{{"top":[1,1,1],"horizon":[1,1,1],"ground":[1,1,1],"lobes":[]}},"ground":{{"y":-1,"color":[0.5,0.5,0.5],"contact":{contact}}}}}"##));
    let c = Cam::new(v3(0.0, 2.0, 4.0), v3(0.0, -1.0, 0.0), 30.0);
    let floor = |alpha: f32, contact: u32| shoot(&s(alpha), &k(contact), &c).at(16, 16)[0];
    assert_eq!(floor(0.0, 1), floor(0.0, 0));
    // and a solid lid does shade the floor under it
    let flat_floor = floor(0.0, 1);
    let mut solid = s(1.0);
    solid.materials[0].double_sided = true;
    let im = shoot(&solid, &k(1), &Cam::new(v3(0.0, -0.95, 4.0), v3(0.0, -1.0, 0.0), 30.0));
    assert!(im.at(16, 15)[0] + 30 < flat_floor, "{} {flat_floor}", im.at(16, 15)[0]);
}

#[test]
fn odd_scenes_draw_or_say_why() {
    let k = Scenery::new(look(SUN));
    // no material, no normals, no uv, an empty node, a triangle without area
    let mut s = scene(vec![(quad(0.0), matte(GREY))]);
    s.materials.clear();
    s.meshes[0].prims[0].material = None;
    s.meshes[0].prims[0].mesh.attrs.clear();
    s.meshes[0].prims[0].mesh.tri.push([0, 0, 1]);
    s.nodes.push(Node::default());
    assert_eq!(px(&shoot(&s, &look(SUN), &front()), 16, 16)[3], 1.0);
    // numbers that are not finite in normals and uv do not stop the picture
    let mut s = scene(vec![(quad(0.0), matte(GREY))]);
    let t = image(&mut s, 2, 2, &[255; 12]);
    (s.materials[0].base_tex, s.materials[0].normal_tex) = (Some(t.clone()), Some(t));
    s.meshes[0].prims[0].mesh.set("normal", base::Dom::Vert, 3, vec![f32::NAN; 12]);
    s.meshes[0].prims[0].mesh.set("uv", base::Dom::Vert, 2, vec![f32::NAN; 8]);
    for m in Mode::ALL { let l = Loaded::new(&s).unwrap(); Stage::new(&[Item::new(&l)]).unwrap().render(&lens(), &k, m.1, 16, 16, 4).unwrap(); }
    // a corner that is not a number is refused by name
    let mut s = scene(vec![(quad(0.0), matte(GREY))]);
    s.meshes[0].prims[0].mesh.pos[3] = v3(f32::NAN, f32::INFINITY, 0.0);
    assert!(Loaded::new(&s).err().unwrap().to_string().contains("vertex 3 is not finite"));
    // thousands of nodes: drawn, and a kit sheet of them is refused before anything that large is made
    let mut s = scene(vec![(quad(0.0), matte(GREY))]);
    for i in 0..5000 { s.nodes.push(Node { mesh: Some(0), t: v3((i % 70) as f32 * 3.0, (i / 70) as f32 * 3.0, 0.0), ..Default::default() }); }
    let l = Loaded::new(&s).unwrap();
    assert_eq!(Stage::new(&[Item::new(&l)]).unwrap().tris(), 10002);
    assert!(kit_sheet(&l, &k, 1600, 5, 0.0, 1).unwrap_err().to_string().contains("each side"));
    let s = lifted();
    let l = Loaded::new(&s).unwrap();
    assert!(clip_sheet(&l, &k, &ClipSheet { w: 1 << 30, frames: 2, ..Default::default() }).is_err());
}

/// a quad lit by a sun of 2 at an angle and seen from another, without any light from around
fn lit_at(light: f32, view: f32, m: Material) -> [f32; 4] {
    let (l, v) = (light.to_radians(), view.to_radians());
    let k = look(&format!(r#","follow_camera":false,"lights":[{{"type":"sun","from":[{},0,{}],"intensity":2}}]"#, l.sin(), l.cos()));
    px(&shoot(&scene(vec![(quad(0.0), m)]), &k, &Cam { ortho: Some(1.0), ..Cam::new(v3(v.sin() * 5.0, 0.0, v.cos() * 5.0), V3::splat(0.0), 30.0) }), 16, 16)
}

#[test]
fn direct_light_matches_three_at_angles() {
    // printed by tests/brdf_oracle.py
    const WANT: [[f32; 3]; 7] = [[0.484242, 0.293256, 0.165932], [0.272305, 0.137258, 0.047226], [0.303249, 0.207756, 0.144094], [0.270780, 0.149449, 0.068562],
        [0.337973, 0.168992, 0.056935], [0.364204, 0.222621, 0.128233], [0.259876, 0.128067, 0.047233]];
    let m = |rough: f32, metallic: f32, ext: &str| Material { rough, metallic, ext: Json::parse(ext).unwrap(), ..matte([0.6, 0.3, 0.1, 1.0]) };
    let cases = [
        (0.0, 0.0, m(0.5, 0.0, "{}")), (45.0, 0.0, m(0.3, 0.0, "{}")), (60.0, -45.0, m(0.5, 0.0, "{}")), (-70.0, 60.0, m(0.8, 1.0, "{}")),
        (30.0, 30.0, m(0.5, 0.0, r#"{"KHR_materials_ior":{"ior":2},"KHR_materials_specular":{"specularFactor":0.5,"specularColorFactor":[1,0.5,0.25]}}"#)),
        (40.0, -20.0, m(0.5, 0.0, r#"{"KHR_materials_clearcoat":{"clearcoatFactor":0.8,"clearcoatRoughnessFactor":0.3}}"#)),
        (50.0, 40.0, m(0.5, 0.0, r#"{"KHR_materials_sheen":{"sheenColorFactor":[0.9,0.4,0.2],"sheenRoughnessFactor":0.4}}"#)),
    ];
    for ((light, view, m), w) in cases.into_iter().zip(WANT) { near(lit_at(light, view, m), [w[0], w[1], w[2], 1.0]); }
}

#[test]
fn transmission_shows_what_is_behind_through_its_tint() {
    let ext = r#"{"KHR_materials_transmission":{"transmissionFactor":1},"KHR_materials_volume":{"thicknessFactor":2,"attenuationDistance":1,"attenuationColor":[0.5,1,1]}}"#;
    let m = Material { rough: 0.5, ext: Json::parse(ext).unwrap(), ..matte([0.8, 0.5, 0.2, 1.0]) };
    let im = shoot(&scene(vec![(quad(0.0), m)]), &custom(r##"{"background":"#ffffff","env":0,"tone":"none","lights":[],"ground":null}"##), &front());
    // what the surface itself would reflect of f0 = 0.04 head on (DFGApprox at roughness 0.5) is missing from the light behind
    let k = 1.0 - 0.03066;
    near(px(&im, 16, 16), [0.8 * 0.25 * k, 0.5 * k, 0.2 * k, 1.0]);
}

#[test]
fn a_picture_sky_has_plus_x_in_its_middle() {
    let mut im = Image::new(16, 8, 3);
    for (i, p) in im.px.chunks_mut(3).enumerate() { p.copy_from_slice(if i % 16 < 8 { &[128, 0, 0] } else { &[0, 0, 128] }); }
    let png = img::png_encode_level(&im, 1);
    let k = Look::from_json(&Json::parse(r#"{"background":"sky","tone":"none","ground":null,"follow_camera":false,"sky":{"image":"s.png","lobes":[]}}"#).unwrap(), &mut |_| Ok(png.clone())).unwrap();
    let s = scene(vec![(quad(0.0), matte(GREY))]);
    let behind = |x: f32, z: f32| shoot(&s, &k, &Cam::new(v3(0.0, 0.0, z), v3(x, 0.0, z * 2.0), 30.0)).at(1, 1).to_vec();
    // looking away from the quad, towards -z, sees the left half; towards +z the right half
    assert_eq!((behind(0.0, -1.0), behind(0.3, 1.0)), (vec![128, 0, 0], vec![0, 0, 128]));
}

#[test]
fn a_chosen_view_and_a_tiled_picture() {
    assert!(matches!(crate::Aim::parse("three-quarter").unwrap(), crate::Aim::View(View::Hero)));
    assert!(matches!(crate::Aim::parse("45:-10").unwrap(), crate::Aim::Angle(a, e) if a == 45.0 && e == -10.0));
    for bad in ["sideways", "45:", "a:b", "0:91", "nan:0"] { assert!(crate::Aim::parse(bad).unwrap_err().0.contains("view"), "{bad}"); }
    let im = Image { w: 2, h: 1, ch: 3, px: vec![255, 0, 0, 0, 0, 255] };
    let t = crate::tiled(&im).unwrap();
    assert_eq!((t.w, t.h), (6, 3));
    assert_eq!(&t.px[t.px.len() - 6..], &im.px[..]);
}

#[test]
fn two_files_side_by_side() {
    let (a, b) = (scene(vec![(quad(0.0), matte([1.0; 4]))]), scene(vec![(quad(0.0), matte([0.2, 0.2, 0.2, 1.0]))]));
    let (a, b) = (Loaded::new(&a).unwrap(), Loaded::new(&b).unwrap());
    let k = Scenery::new(Look::preset("studio").unwrap());
    let sides = [crate::Side { model: &a, name: "new", bytes: 1234 }, crate::Side { model: &b, name: "shipped", bytes: 5 }];
    let im = crate::compare_sheet(&sides, &k, &crate::Compare { views: &[("front", crate::Aim::View(View::Front))], ..Default::default() }).unwrap();
    assert_eq!((im.w, im.h), (1600, 1280));
    // the same camera: the two rows differ by colour alone
    assert_ne!(im.at(800, 300)[..3], im.at(800, 940)[..3]);
}

#[test]
fn a_long_thin_subject_is_not_framed_from_its_near_tip() {
    let stick: Vec<V3> = (0..8).map(|i| v3((i & 1) as f32 * 0.05, (i & 2) as f32 * 0.025, (i / 4) as f32 * 2.0)).collect();
    let c = Cam::fit(&stick, 0.0, 0.0, 28.0, 1.0);
    assert!((c.eye - v3(0.025, 0.025, 2.0)).len() >= 0.99, "{:?}", c.eye);
}

#[test]
fn many_large_pictures_are_drawn_reduced() {
    let mut s = scene((0..9).map(|_| (quad(0.0), glow([1.0; 4]))).collect());
    let t = image(&mut s, 2048, 2048, &vec![200; 2048 * 2048 * 3]);
    for (i, m) in s.materials.iter_mut().enumerate() {
        if i > 0 { s.images.push(s.images[0].clone()); }
        m.base_tex = Some(Tex { image: i, ..t.clone() });
    }
    let l = Loaded::new(&s).unwrap();
    assert!(l.bytes() < 9 * 2048 * 2048 * 3 && l.notes.iter().any(|n| n.contains("reduced")), "{} {:?}", l.bytes(), l.notes);
}

#[test]
fn a_stage_counts_every_copy_before_it_makes_one() {
    let mut s = scene(vec![(Mesh::new(vec![v3(0.0, 0.0, 0.0); 100_000], vec![[0, 1, 2]]), matte(GREY))]);
    s.nodes = vec![s.nodes[0].clone(); 100];
    let l = Loaded::new(&s).unwrap();
    assert!(Stage::new(&[Item::new(&l)]).err().unwrap().0.contains("too much to draw"));
}

#[test]
fn node_weights_override_the_mesh() {
    let mut m = quad(0.0);
    m.set("morph0.pos", base::Dom::Vert, 3, [0.0, 3.0, 0.0].repeat(4));
    let mut s = scene(vec![(m, matte(GREY))]);
    s.nodes[0].weights = vec![1.0];
    let l = Loaded::new(&s).unwrap();
    assert_eq!(Stage::new(&[Item::new(&l)]).unwrap().lo.y, 2.0);
}
