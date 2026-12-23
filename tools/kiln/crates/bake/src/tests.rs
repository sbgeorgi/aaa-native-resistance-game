use crate::*;
use base::{image::srgb_to_linear, v3};
use field::{In, Op, Wave};

/// faceted normals where there are none, and tangents from the uv
pub fn frames(m: &mut Mesh) {
    let uv = m.attr("uv").unwrap().data.clone();
    if m.attr("normal").is_none() {
        let n = (0..m.tri.len()).flat_map(|f| [<[f32; 3]>::from(m.cross(f).norm()); 3]).flatten().collect();
        m.set("normal", Dom::Corner, 3, n);
    }
    let t = (0..m.tri.len()).flat_map(|f| {
        let [a, b, c] = m.corners(f);
        let q = |k: usize| [uv[f * 6 + k * 2] - uv[f * 6], uv[f * 6 + k * 2 + 1] - uv[f * 6 + 1]];
        let ([u1, v1], [u2, v2]) = (q(1), q(2));
        let det = u1 * v2 - u2 * v1;
        let t = (((b - a) * v2 - (c - a) * v1) / det).norm();
        [[t.x, t.y, t.z, det.signum()]; 3]
    }).flatten().collect();
    m.set("tangent", Dom::Corner, 4, t);
}
/// a square of side 2 at height z, uv over the whole atlas; cut into n x n
fn plane(n: usize, z: f32) -> Mesh {
    let at = |i: usize| i as f32 / n as f32;
    let pos = (0..(n + 1) * (n + 1)).map(|i| v3(at(i % (n + 1)) * 2.0 - 1.0, at(i / (n + 1)) * 2.0 - 1.0, z)).collect();
    let tri: Vec<[u32; 3]> = (0..n * n).flat_map(|i| { let a = (i / n * (n + 1) + i % n) as u32; let b = a + n as u32 + 1; [[a, a + 1, b + 1], [a, b + 1, b]] }).collect();
    let mut m = Mesh::new(pos, tri);
    let uv = m.tri.as_flattened().iter().flat_map(|&i| { let p = m.pos[i as usize]; [p.x * 0.5 + 0.5, p.y * 0.5 + 0.5] }).collect();
    m.set("uv", Dom::Corner, 2, uv);
    frames(&mut m);
    m
}
/// box, one 1/4 x 1/2 uv cell a side
fn cuboid(half: V3, at: V3) -> Mesh {
    let (mut pos, mut tri, mut uv) = (vec![], vec![], vec![]);
    for f in 0..6usize {
        let (a, s) = (f / 2, if f % 2 == 0 { 1.0 } else { -1.0 });
        let (mut n, mut u) = (V3::default(), V3::default());
        n[a] = s;
        u[(a + 1) % 3] = 1.0;
        let v = n.cross(u);
        let k = pos.len() as u32;
        let cell = |x: f32, y: f32| [(f % 4) as f32 / 4.0 + 0.02 + x * 0.21, (f / 4) as f32 / 2.0 + 0.02 + y * 0.46];
        for (x, y) in [(-1., -1.), (1., -1.), (1., 1.), (-1., 1.)] { pos.push((n + u * x + v * y) * half + at); }
        tri.extend([[k, k + 1, k + 2], [k, k + 2, k + 3]]);
        for (x, y) in [(0., 0.), (1., 0.), (1., 1.), (0., 0.), (1., 1.), (0., 1.)] { uv.extend(cell(x, y)); }
    }
    let mut m = Mesh::new(pos, tri);
    m.set("uv", Dom::Corner, 2, uv);
    frames(&mut m);
    m
}
fn mats(m: &mut Mesh, f: impl Fn(usize) -> f32) { let d = (0..m.tri.len()).map(f).collect(); m.set("mat", Dom::Face, 1, d); }
fn bend(m: &mut Mesh, f: impl Fn(V3) -> V3) { for p in &mut m.pos { *p = f(*p); } }
/// materials 0, 1, 2 are pure red, green, blue
fn rgb() -> [Graph; 3] { [0, 1, 2].map(|_| Graph::default()) }
fn paint(g: &mut [Graph; 3]) -> Vec<Material<'_>> {
    g.iter_mut().enumerate().map(|(i, g)| { let c = [0, 1, 2].map(|k| g.konst((k == i) as u8 as f32)); Material { base: Some(c), ..Material::new(g) } }).collect()
}
fn job<'a>(low: &'a Mesh, high: &'a Mesh, m: &'a [Material<'a>], size: usize) -> Job<'a> {
    let z = Some((size, size));
    Job { sizes: Sizes { base: z, normal: z, orm: z, emissive: None }, ..Job::new(low, high, m) }
}
fn unit(p: &[u8]) -> V3 { v3(p[0] as f32, p[1] as f32, p[2] as f32) * (2.0 / 255.0) - V3::splat(1.0) }

#[test]
fn a_plane_baked_onto_itself_gives_its_own_material() {
    let m = plane(3, 0.0);
    let mut g = Graph::default();
    let (p, u, v) = (g.p(), g.input(In::Uv(0)), g.input(In::Uv(1)));
    let (one, half) = (g.konst(1.0), g.konst(0.5));
    let x = g.op(Op::Mul, &[p[0], half]);
    let x = g.op(Op::Add, &[x, half]);
    let t = Material { base: Some([x, v, half]), rough: Some(u), metal: Some(one), emissive: Some([half, x, v]), ..Material::new(&g) };
    let t = [t];
    let mut j = job(&m, &m, &t, 96);
    j.sizes.orm = Some((64, 64));
    j.sizes.emissive = Some((32, 32));
    let out = bake(&j).unwrap();
    let r = &out.report;
    assert_eq!((r.coverage, r.hit, r.near, r.miss, r.flat_uv, r.not_finite), (1.0, 1.0, 0.0, 0.0, 0, 0));
    assert!(r.overlap < 1e-3 && r.above < 1e-5 && r.below < 1e-5 && r.worst.is_empty(), "{r:?}");
    let near = |a: u8, b: f32, tol: f32| assert!((a as f32 / 255.0 - b).abs() < tol, "{a} is not {}", b * 255.0);
    let (base, orm, em, nm) = (out.base.unwrap(), out.orm.unwrap(), out.emissive.unwrap(), out.normal.unwrap());
    for y in 0..96 { for x in 0..96 {
        let (u, v) = ((x as f32 + 0.5) / 96.0, 1.0 - (y as f32 + 0.5) / 96.0);
        for (k, want) in [u, v, 0.5].into_iter().enumerate() { assert!((srgb_to_linear(base.at(x, y)[k] as f32 / 255.0) - want).abs() < 0.006); }
        assert_eq!(nm.at(x, y), [128, 128, 255]);
        if x < 64 && y < 64 {
            let q = orm.at(x, y);
            assert_eq!((q[0], q[2]), (255, 255));
            near(q[1], (x as f32 + 0.5) / 64.0, 0.004);
        }
        if x < 32 && y < 32 { assert!((srgb_to_linear(em.at(x, y)[2] as f32 / 255.0) - (1.0 - (y as f32 + 0.5) / 32.0)).abs() < 0.01); }
    } }
    assert_eq!(out.stats[1].texels, 96 * 96);
    assert!((out.stats[2].mean[1] - 0.5).abs() < 0.003 && (out.stats[2].dev[1] - 0.2886).abs() < 0.003 && out.stats[2].max[2] == 255);
}

#[test]
fn height_becomes_the_analytic_slope_in_any_uv_frame() {
    // 4 mm waves along x + y; uv plain, mirrored, and turned by 90 degrees
    let mut g = Graph::default();
    let p = g.p();
    let k = 3.0f32;
    let (c, a) = (g.konst(k), g.konst(0.004));
    let s = g.op(Op::Add, &[p[0], p[1]]);
    let s = g.op(Op::Mul, &[s, c]);
    let w = g.op(Op::Wave(Wave::Sine), &[s]);
    let attr = g.input(In::Attr("bmp".into(), 0));
    let h = g.op(Op::Mul, &[w, a]);
    for case in 0..4 {
        let mut m = plane(8, 0.0);
        if case > 0 {
            let q: Vec<f32> = m.attr("uv").unwrap().data.chunks(2).flat_map(|q| if case == 1 { [1.0 - q[0], q[1]] } else { [q[1], 1.0 - q[0]] }).collect();
            m.set("uv", Dom::Corner, 2, q);
            frames(&mut m);
        }
        // case 3: the slope comes from a vertex attribute instead
        let d = m.pos.iter().map(|p| p.x * 0.3 - p.y * 0.1).collect();
        m.set("bmp", Dom::Vert, 1, d);
        let mat = [Material { height: Some(if case == 3 { attr } else { h }), ..Material::new(&g) }];
        let mut j = job(&m, &m, &mat, 128);
        j.sizes = Sizes { normal: j.sizes.normal, ..Sizes::default() };
        let im = bake(&j).unwrap().normal.unwrap();
        let mut worst = 0f32;
        for y in 0..128 { for x in 0..128 {
            let (u, v) = ((x as f32 + 0.5) / 128.0, 1.0 - (y as f32 + 0.5) / 128.0);
            let (t, b, q) = match case {
                0 => (v3(1., 0., 0.), v3(0., 1., 0.), [u, v]),
                1 => (v3(-1., 0., 0.), v3(0., 1., 0.), [1.0 - u, v]),
                _ => (v3(0., 1., 0.), v3(-1., 0., 0.), [1.0 - v, u]),
            };
            let n = unit(im.at(x, y)).norm();
            let world = t * n.x + b * n.y + v3(0., 0., 1.) * n.z;
            let slope = 0.002 * k * std::f32::consts::TAU * ((q[0] * 2.0 - 1.0 + q[1] * 2.0 - 1.0) * k * std::f32::consts::TAU).sin();
            let want = if case == 3 { v3(-0.3, 0.1, 1.0) } else { v3(-slope, -slope, 1.0) }.norm();
            worst = worst.max((world - want).len());
        } }
        assert!(worst < 0.012, "case {case}: off by {worst}");
    }
}

/// a sphere's normals and position on a much coarser low mesh
#[test]
fn round_detail_on_a_coarse_low_mesh() {
    let round = |p: V3, r: f32| v3(p.x, p.y, (r * r - p.x * p.x - p.y * p.y).sqrt() - r + 0.4);
    let (mut low, mut high) = (plane(4, 0.0), plane(120, 0.0));
    for m in [&mut low, &mut high] {
        bend(m, |p| round(p, 2.0));
        let n = m.pos.iter().flat_map(|p| <[f32; 3]>::from(v3(p.x, p.y, p.z + 2.0 - 0.4).norm())).collect();
        m.set("normal", Dom::Vert, 3, n);
        frames(m);
    }
    let mut g = rgb();
    let mats = paint(&mut g);
    let mut j = job(&low, &high, &mats[..1], 64);
    j.ao.rays = 0;
    (j.cage, j.depth) = (0.1, 0.1);
    let out = bake(&j).unwrap();
    // along the border the slanted rays pass beside the high mesh
    assert!(out.report.miss == 0.0 && out.report.near < 0.02, "{:?}", out.report);
    assert!(out.report.above > 0.02 && out.report.above < 0.1 && out.report.below < 0.01, "{:?}", out.report);
    let (im, mut worst, uvs) = (out.normal.unwrap(), 0f32, |x: usize, y: usize| ((x as f32 + 0.5) / 32.0 - 1.0, 1.0 - (y as f32 + 0.5) / 32.0));
    // rebuild the world normal as a renderer does and compare with the sphere's under the ray
    let near = bvh::Bvh::new(&low.pos, &low.tri);
    for y in 2..62 { for x in 2..62 {
        let (px, py) = uvs(x, y);
        let h = near.hit(v3(px, py, 3.0), v3(0., 0., -1.), 0.0, 10.0).unwrap();
        let get = |name: &str, k: usize| shade::value(low.attr(name).unwrap(), &low, h.tri, k, h.u, h.v);
        let n = v3(get("normal", 0), get("normal", 1), get("normal", 2)).norm();
        let t = v3(get("tangent", 0), get("tangent", 1), get("tangent", 2)).norm();
        let b = n.cross(t).norm() * get("tangent", 3);
        let q = unit(im.at(x, y));
        let world = (t * q.x + b * q.y + n * q.z).norm();
        let p = v3(px, py, 3.0 - h.t);
        // where the ray along n meets the sphere around (0, 0, -1.6) with radius 2
        let o = p + v3(0., 0., 1.6);
        let b = o.dot(n);
        let s = -b + (b * b - o.len2() + 4.0).sqrt();
        worst = worst.max((world - ((o + n * s) / 2.0)).len());
    } }
    assert!(worst < 0.02, "world normal off by {worst}");
}

#[test]
fn thin_plates_and_neighbours_in_the_cage() {
    let mut g = rgb();
    let m = paint(&mut g);
    // 2 mm plate under a 12 mm cage: +z red, -z green, rims blue
    let mut plate = cuboid(v3(1., 1., 0.001), V3::default());
    mats(&mut plate, |f| match f / 2 { 4 => 0.0, 5 => 1.0, _ => 2.0 });
    let mut j = job(&plate, &plate, &m, 128);
    j.margin = 0;
    j.ao.rays = 0;
    let check = |j: &Job, what: &str| {
        let out = bake(j).unwrap();
        assert!(out.report.hit > 0.999, "{what}: {:?}", out.report);
        let im = out.base.unwrap();
        for f in 0..6usize { for (x, y) in [(5, 5), (16, 30), (26, 55)] {
            let q = im.at(f % 4 * 32 + x, 127 - (f / 4 * 64 + y));
            assert_eq!(q.iter().position(|&v| v == 255), Some([2, 2, 2, 2, 0, 1][f]), "{what}: side {f} is {q:?}");
        } }
    };
    check(&j, "plate");
    // a second plate 5 mm above, inside the cage, all blue: must not show on top
    let mut above = cuboid(v3(1., 1., 0.001), v3(0., 0., 0.006));
    mats(&mut above, |_| 2.0);
    let both = Mesh::concat(&[&plate, &above]).unwrap();
    j.high = &both;
    check(&j, "neighbour above");
    // a rivet sunk through the top must show
    let mut rivet = cuboid(v3(0.5, 0.5, 0.004), v3(0., 0., 0.002));
    mats(&mut rivet, |_| 2.0);
    let both = Mesh::concat(&[&plate, &rivet]).unwrap();
    j.high = &both;
    let im = bake(&j).unwrap().base.unwrap();
    assert_eq!((im.at(16, 32), im.at(3, 32)), (&[0, 0, 255][..], &[255, 0, 0][..]));
}

#[test]
fn misses_go_to_the_nearest_point_or_become_transparent() {
    let mut g = rgb();
    let m = paint(&mut g);
    let low = plane(2, 0.0);
    // covers the left half plus 2 cm; the low normal cannot see it from the rest
    let mut high = plane(2, 0.0);
    bend(&mut high, |p| v3((p.x - 1.0) * 0.5, p.y, 0.0));
    let mut j = job(&low, &high, &m[1..2], 64);
    (j.cage, j.depth) = (0.01, 0.125);
    let out = bake(&j).unwrap();
    let r = &out.report;
    // a texel is 1/32 m wide: 4 of the 32 empty columns are within reach
    assert!((r.hit - 0.5).abs() < 1e-3 && (r.near - 0.0625).abs() < 2e-3 && (r.hit + r.near + r.miss - 1.0).abs() < 1e-5, "{r:?}");
    assert!(r.worst.len() >= 2 && r.worst[0].1 > 0.3, "{r:?}");
    let im = out.base.unwrap();
    assert!((0..64).all(|x| im.at(x, 20) == [0, 255, 0]), "misses take their neighbours' colour");
    j.alpha = true;
    let out = bake(&j).unwrap();
    let im = out.base.unwrap();
    assert_eq!((im.ch, out.report.near, im.at(30, 9), im.at(33, 9), im.at(63, 63)), (4, 0.0, &[0, 255, 0, 255][..], &[0, 255, 0, 0][..], &[0, 255, 0, 0][..]));
    // nothing in reach at all
    bend(&mut high, |p| p + v3(0., 0., 9.));
    let e = bake(&job(&low, &high, &m[1..2], 64)).unwrap_err().0;
    assert!(e.contains("no ray reached") && e.contains("raise cage"), "{e}");
}

#[test]
fn both_sides_of_a_card_without_thickness() {
    let (up, mut down) = (plane(1, 0.0), plane(1, 0.0));
    for t in &mut down.tri { t.swap(1, 2); }
    let mut g = rgb();
    let m = paint(&mut g);
    // whichever comes first in the mesh
    for (parts, first) in [([&up, &down], 0.0), ([&down, &up], 1.0)] {
        let mut high = Mesh::concat(&parts).unwrap();
        high.attrs.clear();
        mats(&mut high, |f| if f < 2 { first } else { 1.0 - first });
        let mut j = job(&up, &high, &m, 32);
        j.alpha = true;
        let out = bake(&j).unwrap();
        assert_eq!((out.report.hit, out.base.unwrap().at(9, 9)), (1.0, &[255, 0, 0, 255][..]));
    }
}

#[test]
fn a_sheet_seen_from_behind_is_turned() {
    let low = plane(1, 0.0);
    let mut high = plane(1, 0.0);
    for t in &mut high.tri { t.swap(1, 2); }
    let n = vec![0., 0., -1., 0., 0., -1., 0., 0., -1., 0., 0., -1.];
    high.set("normal", Dom::Vert, 3, n);
    let mut g = rgb();
    let m = paint(&mut g);
    let out = bake(&job(&low, &high, &m[..1], 32)).unwrap();
    assert_eq!((out.normal.unwrap().at(7, 7), out.report.miss), (&[128, 128, 255][..], 0.0));
}

#[test]
fn occlusion_from_the_mesh_the_extras_and_the_materials() {
    // floor with a wall along x = 0.25 .. 0.35
    let floor = plane(1, 0.0);
    let wall = cuboid(v3(0.05, 2.0, 0.5), v3(0.3, 0.0, 0.5));
    let both = Mesh::concat(&[&floor, &wall]).unwrap();
    let mut g = Graph::default();
    let [ao, local, inside] = [(false, false), (false, true), (true, false)].map(|(inside, local)| g.input(In::Ao { radius: 0.25, inside, local }));
    let m = [Material { base: Some([ao, local, inside]), ..Material::new(&g) }];
    let mut j = job(&floor, &both, &m, 64);
    j.ao = Ao { rays: 64, radius: 0.25, falloff: 0.0 };
    j.mat_ao_rays = 64;
    let out = bake(&j).unwrap();
    let (base, orm) = (out.base.unwrap(), out.orm.unwrap());
    // openness at distance x from a high wall: rays shorter than R
    let want = |x: f64| {
        let n = 400;
        let mut open = 0;
        for i in 0..n { for k in 0..n {
            let (r, a) = ((i as f64 + 0.5) / n as f64, (k as f64 + 0.5) / n as f64 * std::f64::consts::TAU);
            let dx = r.sqrt() * a.cos();
            open += !(dx > 0.0 && x / dx <= 0.25) as u32;
        } }
        open as f64 / (n * n) as f64
    };
    for px in [2, 20, 34, 36, 38, 39] {
        let x = 0.25 - ((px as f64 + 0.5) / 32.0 - 1.0);
        let got = (0..64).map(|y| orm.at(px, y)[0] as f64 / 255.0).sum::<f64>() / 64.0;
        assert!((got - want(x)).abs() < 0.01, "column {px}: {got}, wanted {}", want(x));
        let b = base.at(px, 30).iter().map(|&v| srgb_to_linear(v as f32 / 255.0)).collect::<Vec<_>>();
        assert!((b[0] as f64 - want(x)).abs() < 0.05 && b[1] == 1.0 && b[2] == 1.0, "column {px}: {b:?}");
    }
    // the same wall as an extra occluder, which casts but is not baked
    j.high = &floor;
    let w = [&wall];
    j.occluders = &w;
    let again = bake(&j).unwrap();
    let d = again.orm.unwrap().px.iter().zip(&orm.px).enumerate().filter(|(i, _)| i % 192 / 3 < 40).map(|(_, (a, b))| a.abs_diff(*b)).max();
    assert!(d <= Some(4), "{d:?}");
}

#[test]
fn inside_occlusion_finds_edges() {
    let c = cuboid(v3(0.5, 0.5, 0.5), V3::default());
    let mut g = Graph::default();
    let e = g.input(In::Ao { radius: 0.1, inside: true, local: false });
    let m = [Material { base: Some([e; 3]), ..Material::new(&g) }];
    let mut j = job(&c, &c, &m, 128);
    j.margin = 0;
    j.mat_ao_rays = 128;
    let im = bake(&j).unwrap().base.unwrap();
    // a side is 0.21 of the map wide: texel 3 lies 35 mm from the edge, where 28% of 0.1 m rays leave the solid
    let mid = im.at(16, 31)[0];
    let rim = (20..44).map(|y| srgb_to_linear(im.at(3, y)[0] as f32 / 255.0)).sum::<f32>() / 24.0;
    assert!(mid == 255 && (rim - 0.718).abs() < 0.015, "middle {mid}, rim {rim}");
}

#[test]
fn vertex_occlusion() {
    let floor = plane(16, 0.0);
    let lid = plane(1, 0.1);
    let a = occlude_verts(&floor, &[], 64, 1.0).unwrap();
    assert!(a.iter().all(|&v| v == 1.0));
    let a = occlude_verts(&floor, &[&lid], 256, 1.0).unwrap();
    let (mid, corner) = (a[17 * 8 + 8], a[0]);
    assert!((0.05..0.25).contains(&mid) && corner > mid + 0.1, "{mid} {corner}");
    assert!(occlude_verts(&floor, &[], 0, 1.0).unwrap_err().0.contains("rays"));
}

#[test]
fn few_samples_do_the_work_of_many_random_ones() {
    // error of the mean over a texel of an edge plus a ramp, for our pattern with 8 points and random ones with 64
    let f = |q: [f32; 2]| if q[0] * 0.7 + q[1] < 0.8 { 1.0 } else { q[0] * q[1] } as f64;
    let n = 2000;
    let truth = (0..n * n).map(|i| f([(i % n) as f32 / n as f32, (i / n) as f32 / n as f32])).sum::<f64>() / (n * n) as f64;
    let mut seed = 1u32;
    let mut rnd = || { seed = sample::mix(seed, 3); seed as f32 / 4294967296.0 };
    let rms = |e: Vec<f64>| (e.iter().map(|e| e * e).sum::<f64>() / e.len() as f64).sqrt();
    let s = sample::Seed::new(9);
    let pt = |i: u32| { let q = sample::net(i, &s); [q[0].arr()[0], q[1].arr()[0]] };
    let ours = rms((0..1000).map(|t| (0..8).map(|i| f(pt(t * 8 + i))).sum::<f64>() / 8.0 - truth).collect());
    let block = rms((0..250).map(|t| (0..32).map(|i| f(pt(t * 32 + i))).sum::<f64>() / 32.0 - truth).collect());
    let mut random = |n: usize| rms((0..1000).map(|_| (0..n).map(|_| f([rnd(), rnd()])).sum::<f64>() / n as f64 - truth).collect());
    let (r16, r64) = (random(16), random(64));
    println!("rms: 8 ours {ours:.4}, the same over 2x2 texels {block:.4}; random 16 {r16:.4}, 64 {r64:.4}");
    // a hard edge is the worst case: 8 are worth about 16 there, and with the neighbours more than 64
    assert!(ours < r16 * 1.15 && block < r64 * 0.8);
}

fn grainy() -> (Mesh, Graph) {
    let mut m = plane(40, 0.0);
    bend(&mut m, |p| v3(p.x, p.y, 0.05 * (p.x * 9.0).sin() * (p.y * 7.0).cos()));
    m.attrs.retain(|a| a.name == "uv");
    frames(&mut m);
    mats(&mut m, |f| (f / 7 % 2) as f32);
    let mut g = Graph::default();
    let p = g.p();
    let q = p.map(|p| { let k = g.konst(30.0); g.op(Op::Mul, &[p, k]) });
    g.op(Op::Fbm(Default::default()), &q);
    (m, g)
}
#[test]
fn normals_can_come_from_outside_the_high_mesh() {
    let (mut m, mut g) = grainy();
    let n = m.attr("normal").cloned().unwrap_or_else(|| base::Attr { name: "normal".into(), dom: Dom::Vert, n: 3, data: m.pos.iter().flat_map(|p| { let n = p.norm(); [n.x, n.y, n.z] }).collect() });
    let m0 = Mesh { attrs: m.attrs.iter().filter(|a| a.name != "normal").cloned().collect(), ..m.clone() };
    m.set("normal", n.dom, 3, n.data.clone());
    let e = g.input(In::Ao { radius: 0.1, inside: false, local: false });
    let t = [Material { base: Some([e; 3]), ..Material::new(&g) }, Material::new(&g)];
    let apart = Job { high_normal: Some(&n), ..job(&m, &m0, &t, 64) };
    assert!(bake(&apart).unwrap() == bake(&job(&m, &m, &t, 64)).unwrap());
    let short = base::Attr { data: vec![0.0; 6], ..n.clone() };
    assert!(bake(&Job { high_normal: Some(&short), ..apart }).unwrap_err().0.contains("normals of the high mesh"));
}

#[test]
fn shared_rays_come_close_to_many_of_ones_own() {
    let floor = plane(1, 0.0);
    let high = Mesh::concat(&[&floor, &cuboid(v3(0.2, 0.3, 0.2), v3(0.1, 0.0, 0.2))]).unwrap();
    let g = Graph::default();
    let m = [Material::new(&g)];
    let mut j = job(&floor, &high, &m, 256);
    j.ao.radius = 0.5;
    let ao = |rays: u32, samples: u32| { let mut j = j.clone(); (j.ao.rays, j.samples) = (rays, samples); bake(&j).unwrap().orm.unwrap() };
    let (few, many) = (ao(32, 8), ao(2048, 8));
    let e = few.px.chunks(3).zip(many.px.chunks(3)).map(|(a, b)| (a[0] as f64 - b[0] as f64).powi(2)).sum::<f64>() / (256.0 * 256.0);
    // 32 random rays of one's own would give up to 0.5 / sqrt(32) * 255 = 22
    assert!(e.sqrt() < 4.0, "{}", e.sqrt());
}

/// With only a few rays a texel of the sample grid, 2 of them its own, the neighbours it borrowed from were picked by luck.
#[test]
fn a_half_size_orm_map_is_as_clean_as_its_rays() {
    let floor = plane(1, 0.0);
    let walls = [cuboid(v3(0.004, 0.5, 0.3), v3(-0.3, 0.0, 0.31)), cuboid(v3(0.5, 0.004, 0.3), v3(0.1, 0.2, 0.31))];
    let high = Mesh::concat(&[&floor, &walls[0], &walls[1]]).unwrap();
    let g = Graph::default();
    let m = [Material::new(&g)];
    let mut j = job(&floor, &high, &m, 256);
    (j.ao.radius, j.sizes.orm) = (0.5, Some((128, 128)));
    let ao = |rays: u32| { let mut j = j.clone(); j.ao.rays = rays; bake(&j).unwrap().orm.unwrap() };
    let (few, many) = (ao(32), ao(2048));
    let e = few.px.chunks(3).zip(many.px.chunks(3)).map(|(a, b)| (a[0] as f64 - b[0] as f64).powi(2)).sum::<f64>() / (128.0 * 128.0);
    assert!(e.sqrt() < 4.2, "{}", e.sqrt());
}

/// Texels at the border of a 32 texel tile used to have half as many neighbours to borrow rays from: 1.3 times the error of the others here.
#[test]
fn tiles_leave_no_seam_in_the_occlusion() {
    let floor = plane(1, 0.0);
    let high = Mesh::concat(&[&floor, &cuboid(v3(0.45, 0.45, 0.02), v3(0.0, 0.0, 0.2))]).unwrap();
    let g = Graph::default();
    let m = [Material::new(&g)];
    let mut j = job(&floor, &high, &m, 256);
    j.ao.radius = 0.5;
    let ao = |rays: u32| { let mut j = j.clone(); j.ao.rays = rays; bake(&j).unwrap().orm.unwrap() };
    let (few, many) = (ao(32), ao(2048));
    let (mut e, mut n) = ([0.0; 2], [0.0; 2]);
    for (i, (a, b)) in few.px.chunks(3).zip(many.px.chunks(3)).enumerate() {
        let edge = [i % 256, i / 256].iter().any(|c| (c + 1) % 32 < 2) as usize;
        e[edge] += (a[0] as f64 - b[0] as f64).powi(2);
        n[edge] += 1.0;
    }
    let ratio = (e[1] / n[1] / (e[0] / n[0])).sqrt();
    assert!(ratio < 1.1, "{ratio}");
}

/// Light through a slit falls onto one texel of a half size ORM map; a fifth of it used to go to the neighbours.
#[test]
fn a_line_one_texel_wide_stays_sharp() {
    let floor = plane(1, 0.0);
    let half = |s: f32| cuboid(v3(0.2, 0.4, 0.004), v3(s * 0.204, 0.0, 0.012));
    let high = Mesh::concat(&[&floor, &half(-1.0), &half(1.0)]).unwrap();
    let g = Graph::default();
    let m = [Material::new(&g)];
    let mut j = job(&floor, &high, &m, 256);
    (j.ao.radius, j.sizes.orm) = (0.1, Some((128, 128)));
    // mean of every column over the rows under the plates
    let line = |rays: u32| {
        let mut j = j.clone();
        j.ao.rays = rays;
        let im = bake(&j).unwrap().orm.unwrap();
        let col: Vec<f32> = (0..128).map(|x| (40..88).map(|y| im.px[(y * 128 + x) * 3] as f32).sum::<f32>() / 48.0).collect();
        let top = col[60..68].iter().fold(0.0f32, |a, &b| a.max(b));
        top - (col[58] + col[69]) / 2.0
    };
    let (few, many) = (line(32), line(2048));
    assert!(many > 20.0 && few > 0.9 * many, "{few} of {many}");
}

/// Every map size ratio the tiles allow, whole or not, on any number of threads.
#[test]
fn uneven_map_sizes_bake_alike_on_any_thread_count() {
    let floor = plane(1, 0.0);
    let high = Mesh::concat(&[&floor, &cuboid(v3(0.2, 0.3, 0.2), v3(0.1, 0.0, 0.2))]).unwrap();
    let mut g = Graph::default();
    let e = g.input(In::Ao { radius: 0.3, inside: false, local: false });
    let m = [Material { base: Some([e; 3]), ..Material::new(&g) }];
    let mut j = job(&floor, &high, &m, 512);
    (j.sizes.orm, j.ao.radius) = (Some((384, 128)), 0.3);
    let one = { base::par::set_threads(1); bake(&j).unwrap() };
    base::par::set_threads(5);
    let five = bake(&j).unwrap();
    base::par::set_threads(0);
    assert!(one == five);
    // open floor stays open, the side of the block stays dark
    let orm = one.orm.unwrap();
    assert_eq!((orm.w, orm.h), (384, 128));
    assert!(orm.px[3 * (64 * 384 + 20)] > 240, "{}", orm.px[3 * (64 * 384 + 20)]);
}

#[test]
fn threads_do_not_matter() {
    let (m, mut g) = grainy();
    let f = { let p = g.p(); let q = p.map(|p| { let k = g.konst(30.0); g.op(Op::Mul, &[p, k]) }); g.op(Op::Fbm(Default::default()), &q) };
    let e = g.input(In::Ao { radius: 0.1, inside: true, local: true });
    let t = [Material { base: Some([f, e, f]), height: Some(f), ..Material::new(&g) }, Material { rough: Some(f), ..Material::new(&g) }];
    let mut j = job(&m, &m, &t, 128);
    j.sizes.orm = Some((64, 64));
    j.sharpen = 0.5;
    let many = bake(&j).unwrap();
    base::par::set_threads(1);
    let one = bake(&j).unwrap();
    base::par::set_threads(0);
    assert!(many == one);
}

#[test]
fn errors_say_what_to_change() {
    let (m, mut g) = grainy();
    let pid = g.input(In::Attr("pid".into(), 0));
    let t = [Material { rough: Some(pid), ..Material::new(&g) }, Material::new(&g)];
    let good = job(&m, &m, &t, 64);
    let fails = |j: &Job, words: &[&str]| { let e = bake(j).unwrap_err().0; assert!(words.iter().all(|w| e.contains(w)), "{e}"); };
    fails(&good, &["material 0", "pid", "tangent"]);
    fails(&Job { materials: &t[1..], ..good.clone() }, &["material 1", "there are 1"]);
    let good = Job { materials: &[t[1], t[1]], ..good };
    bake(&good).unwrap();
    fails(&Job { samples: 0, ..good.clone() }, &["samples"]);
    // two sizes with no common divisor put the whole atlas into one tile
    fails(&Job { samples: 1024, sizes: Sizes { base: Some((251, 251)), normal: None, orm: Some((250, 250)), emissive: None }, ..good.clone() }, &["1024 samples", "fewer"]);
    fails(&Job { cage: f32::NAN, ..good.clone() }, &["cage"]);
    fails(&Job { sizes: Sizes::default(), ..good.clone() }, &["no map has a size"]);
    fails(&Job { only: Some(9), ..good.clone() }, &["only"]);
    fails(&Job { sizes: Sizes { base: Some((1024, 1024)), normal: Some((1023, 1023)), ..Sizes::default() }, ..good.clone() }, &["1023", "multiples"]);
    let mut heap = plane(80, 0.0);
    let uv = [0.0, 0.0, 1.0, 0.0, 0.0, 1.0].repeat(heap.tri.len());
    heap.set("uv", Dom::Corner, 2, uv);
    let g = Graph::default();
    let t = [Material::new(&g)];
    fails(&job(&heap, &heap, &t, 1024), &["overlaps itself"]);
    fails(&Job { sizes: Sizes { base: Some((1 << 40, 4)), ..Sizes::default() }, ..good.clone() }, &["8192"]);
    for name in ["uv", "normal", "tangent"] {
        let mut low = m.clone();
        low.attrs.retain(|a| a.name != name);
        fails(&Job { low: &low, ..good.clone() }, &[name, "low mesh has no"]);
    }
    let mut low = m.clone();
    low.tri[3][1] = 1 << 30;
    fails(&Job { low: &low, ..good.clone() }, &["low mesh", "triangle 3"]);
}

#[test]
fn only_one_material_of_the_low_mesh() {
    let (m, g) = grainy();
    let t = [Material::new(&g); 2];
    let j = job(&m, &m, &t, 64);
    let (a, b) = (bake(&Job { only: Some(0), ..j.clone() }).unwrap(), bake(&Job { only: Some(1), ..j }).unwrap());
    assert!(a.report.coverage < 0.9 && b.report.coverage < 0.9 && a.report.coverage + b.report.coverage >= 1.0, "{} {}", a.report.coverage, b.report.coverage);
}

#[test]
fn garbage_never_panics() {
    let mut seed = 7u32;
    let mut rnd = move || { seed = sample::mix(seed, 1); seed };
    let mut done = 0;
    for round in 0..300 {
        let n = 3 + rnd() as usize % 30;
        let wild = |r: u32| match r % 13 { 0 => 0.0, 1 => 1.0, 2 => 1e9, 3 => -3.0, 4 => 1e-30, _ => (r >> 8) as f32 / 16777216.0 };
        let make = |rnd: &mut dyn FnMut() -> u32| {
            let pos = (0..n).map(|_| v3(wild(rnd()), wild(rnd()), wild(rnd()))).collect();
            let mut m = Mesh::new(pos, (0..n).map(|_| [0; 3].map(|_| rnd() % n as u32)).collect());
            for (name, k) in [("uv", 2), ("normal", 3), ("tangent", 4)] { let d = (0..n * 3 * k).map(|_| wild(rnd())).map(|v| if name == "uv" && round % 8 > 0 { v.clamp(0.0, 1.0) } else { v }).collect(); m.set(name, Dom::Corner, k, d); }
            m
        };
        let (low, high) = (make(&mut rnd), make(&mut rnd));
        let mut g = Graph::default();
        let (p, a) = (g.p(), g.input(In::Ao { radius: 0.1, inside: false, local: true }));
        let bad = g.op(Op::Ln, &[p[0]]);
        let t = [Material { base: Some([bad, a, p[1]]), height: Some(bad), ..Material::new(&g) }];
        let mut j = job(&low, &high, &t, 16);
        j.alpha = round % 2 == 0;
        j.samples = 1 + rnd() % 11;
        j.sharpen = 0.5;
        done += bake(&j).is_ok() as u32;
        let _ = occlude_verts(&high, &[&low], 8, 0.5);
    }
    assert!(done > 100, "only {done} of 300 got through");
    // sizes no power of two, not square, one texel
    let (m, g) = grainy();
    let t = [Material::new(&g); 2];
    for z in [(1, 1), (7, 3), (100, 40), (48, 300)] {
        let mut j = job(&m, &m, &t, 1);
        j.sizes = Sizes { base: Some(z), normal: Some((z.0 * 2, z.1)), ..Sizes::default() };
        let out = bake(&j).unwrap();
        assert_eq!((out.report.coverage, out.report.miss), (1.0, 0.0), "{z:?}");
    }
}
