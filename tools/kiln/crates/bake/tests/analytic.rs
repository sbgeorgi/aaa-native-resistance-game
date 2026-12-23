//! Bakes with a known answer, through the public API only.
use bake::*;
use base::{image::srgb_to_linear, v2, v3, Dom, Image, Mesh, V2, V3};
use field::{Graph, In, Op};

/// tangents from the uv, averaged over the triangles of a vertex, made perpendicular to the normal of each corner
fn tangents(m: &mut Mesh) {
    let (uv, nor) = (m.attr("uv").unwrap().clone(), m.attr("normal").unwrap().clone());
    let mut sum = vec![V3::default(); m.pos.len()];
    let mut sign = vec![];
    for f in 0..m.tri.len() {
        let ([a, b, c], q) = (m.corners(f), [0, 1, 2].map(|k| at2(&uv, m, f, k)));
        let (p, q) = (q[1] - q[0], q[2] - q[0]);
        let det = p.cross(q);
        for i in m.tri[f] { sum[i as usize] += (((b - a) * q.y - (c - a) * p.y) / det).norm(); }
        sign.push(det.signum());
    }
    let t = (0..m.tri.len() * 3).flat_map(|c| {
        let (n, t) = (at3(&nor, m, c / 3, c % 3), sum[m.tri[c / 3][c % 3] as usize]);
        let t = (t - n * n.dot(t)).norm();
        [t.x, t.y, t.z, sign[c / 3]]
    }).collect();
    m.set("tangent", Dom::Corner, 4, t);
}
fn idx(a: &base::Attr, m: &Mesh, f: usize, k: usize) -> usize { a.n * if a.dom == Dom::Vert { m.tri[f][k] as usize } else { f * 3 + k } }
fn at2(a: &base::Attr, m: &Mesh, f: usize, k: usize) -> V2 { let i = idx(a, m, f, k); v2(a.data[i], a.data[i + 1]) }
fn at3(a: &base::Attr, m: &Mesh, f: usize, k: usize) -> V3 { let i = idx(a, m, f, k); v3(a.data[i], a.data[i + 1], a.data[i + 2]) }
fn facet(m: &mut Mesh) { let n = (0..m.tri.len()).flat_map(|f| [<[f32; 3]>::from(m.cross(f).norm()); 3]).flatten().collect(); m.set("normal", Dom::Corner, 3, n); }

/// a square a side long, centred at c, spanned by u and v (u x v is its front), uv in the cell x0 y0 x1 y1
fn quad(c: V3, u: V3, v: V3, cell: [f32; 4]) -> Mesh {
    let mut m = Mesh::new([(-0.5, -0.5), (0.5, -0.5), (0.5, 0.5), (-0.5, 0.5)].map(|(x, y)| c + u * x + v * y).to_vec(), vec![[0, 1, 2], [0, 2, 3]]);
    let [a, b, x, y] = cell;
    m.set("uv", Dom::Vert, 2, vec![a, b, x, b, x, y, a, y]);
    facet(&mut m);
    tangents(&mut m);
    m
}
const FULL: [f32; 4] = [0.0, 0.0, 1.0, 1.0];
fn ground() -> Mesh { quad(V3::default(), v3(1., 0., 0.), v3(0., 1., 0.), FULL) }

/// side f of the cube: its axis and the two along it, u x v = axis
fn side(f: usize) -> [V3; 3] {
    let e = [v3(1., 0., 0.), v3(0., 1., 0.), v3(0., 0., 1.)];
    let (a, s) = (f / 2, if f % 2 == 0 { 1.0 } else { -1.0 });
    [e[a] * s, e[(a + 1) % 3] * s, e[(a + 2) % 3]]
}
/// atlas position of a point of side f, x and y in 0..1; sides 1 and 4 are mirrored
fn cell(f: usize, x: f32, y: f32) -> V2 {
    let x = if f == 1 || f == 4 { 1.0 - x } else { x };
    v2(((f % 3) as f32 + 0.04 + 0.92 * x) / 3.0, ((f / 3) as f32 + 0.04 + 0.92 * y) / 2.0)
}
/// sphere from a cube cut n x n a side, one chart a side; `bent` turns the normals away from the true ones
fn ball(n: usize, at: V3, r: f32, bent: f32) -> Mesh {
    let (mut m, mut uv, mut nor) = (Mesh::default(), vec![], vec![]);
    for f in 0..6 {
        let ([a, u, v], k) = (side(f), m.pos.len() as u32);
        for i in 0..(n + 1) * (n + 1) {
            let (x, y) = ((i % (n + 1)) as f32 / n as f32, (i / (n + 1)) as f32 / n as f32);
            let p = (a + u * (x * 2.0 - 1.0) + v * (y * 2.0 - 1.0)).norm();
            m.pos.push(at + p * r);
            nor.extend(<[f32; 3]>::from((p + v3(p.y * p.z, (p.x * 3.0).sin(), p.x) * bent).norm()));
            let q = cell(f, x, y);
            uv.extend([q.x, q.y]);
        }
        for i in 0..n * n { let a = k + (i / n * (n + 1) + i % n) as u32; let b = a + n as u32 + 1; m.tri.extend([[a, a + 1, b + 1], [a, b + 1, b]]); }
    }
    m.set("uv", Dom::Vert, 2, uv);
    m.set("normal", Dom::Vert, 3, nor);
    tangents(&mut m);
    m
}
/// low mesh at an atlas position: position, normal and tangent as a renderer interpolates them
fn surface(m: &Mesh, q: V2) -> Option<(V3, V3, [V3; 3])> {
    let (uv, nor, tan) = (m.attr("uv").unwrap(), m.attr("normal").unwrap(), m.attr("tangent").unwrap());
    for f in 0..m.tri.len() {
        let c = [0, 1, 2].map(|k| at2(uv, m, f, k));
        let det = (c[1] - c[0]).cross(c[2] - c[0]);
        let (u, v) = ((q - c[0]).cross(c[2] - c[0]) / det, (c[1] - c[0]).cross(q - c[0]) / det);
        if u < -1e-5 || v < -1e-5 || u + v > 1.00001 { continue; }
        let mix = |p: [V3; 3]| p[0] * (1.0 - u - v) + p[1] * u + p[2] * v;
        let n = mix([0, 1, 2].map(|k| at3(nor, m, f, k))).norm();
        let t = mix([0, 1, 2].map(|k| at3(tan, m, f, k))).norm();
        let b = n.cross(t) * tan.data[idx(tan, m, f, 0) + 3];
        return Some((mix(m.corners(f)), n, [t, b, n]));
    }
    None
}
/// bilinear, 0..1
fn look(im: &Image, q: V2) -> V3 {
    let (x, y) = (q.x * im.w as f32 - 0.5, (1.0 - q.y) * im.h as f32 - 0.5);
    let (x0, y0) = (x.floor(), y.floor());
    let get = |dx: f32, dy: f32| {
        let p = im.at((x0 + dx).clamp(0.0, im.w as f32 - 1.0) as usize, (y0 + dy).clamp(0.0, im.h as f32 - 1.0) as usize);
        v3(p[0] as f32, p[1] as f32, p[2] as f32) / 255.0 * ((if dx > 0.0 { x - x0 } else { 1.0 - x + x0 }) * (if dy > 0.0 { y - y0 } else { 1.0 - y + y0 }))
    };
    get(0., 0.) + get(1., 0.) + get(0., 1.) + get(1., 1.)
}
fn world(c: V3, [t, b, n]: [V3; 3]) -> V3 { let c = c * 2.0 - V3::splat(1.0); (t * c.x + b * c.y + n * c.z).norm() }
fn deg(a: V3, b: V3) -> f32 { a.cross(b).len().atan2(a.dot(b)).to_degrees() }
fn job<'a>(low: &'a Mesh, high: &'a Mesh, m: &'a [Material<'a>], size: (usize, usize)) -> Job<'a> {
    Job { sizes: Sizes { base: Some(size), normal: Some(size), orm: Some(size), emissive: None }, ..Job::new(low, high, m) }
}

/// near the origin, far from it, tiny and huge
#[test]
fn sphere_normals_and_seams() {
    for (at, r) in [(V3::default(), 1.0), (v3(40., -30., 5.), 1.0), (V3::default(), 1e-3), (V3::default(), 1e3)] {
        let (low, high) = (ball(5, at, r, 0.2), ball(80, at, r, 0.0));
        let mut g = Graph::default();
        // colour = position over the sphere, so that both charts of an edge must agree
        let p = g.p();
        let base = [0, 1, 2].map(|k| { let (a, b, half) = (g.konst(-at[k]), g.konst(0.5 / r), g.konst(0.5)); let q = g.op(Op::Add, &[p[k], a]); let q = g.op(Op::Mul, &[q, b]); g.op(Op::Add, &[q, half]) });
        let m = [Material { base: Some(base), ..Material::new(&g) }];
        let mut j = job(&low, &high, &m, (288, 192));
        (j.cage, j.depth, j.ao.radius) = (0.05 * r, 0.05 * r, r);
        let out = bake(&j).unwrap();
        assert!(out.report.hit > 0.999 && out.report.miss == 0.0 && out.report.overlap < 1e-3, "{at:?} {r}: {:?}", out.report);
        let (nm, bm, orm) = (out.normal.unwrap(), out.base.unwrap(), out.orm.unwrap());
        let (mut sum, mut worst, mut count, mut shut) = (0.0, 0f32, 0, 0);
        for y in 0..192 { for x in 0..288 {
            let q = v2((x as f32 + 0.5) / 288.0, 1.0 - (y as f32 + 0.5) / 192.0);
            let Some((p, n, frame)) = surface(&low, q) else { continue };
            // where the ray along n meets the sphere
            let o = (p - at) / r;
            let b = o.dot(n);
            let want = o + n * (-b + (b * b - o.len2() + 1.0).sqrt());
            let e = deg(world(look(&nm, q), frame), want);
            (sum, worst, count) = (sum + e, worst.max(e), count + 1);
            shut += (orm.at(x, y)[0] < 255) as u32;
        } }
        let mean = sum / count as f32;
        // a convex body does not shade itself; the bent quads of the cube leave a few hollow edges of a hundredth of a degree
        assert!(shut < count / 1000, "{shut} of {count} texels are shaded");
        // the two charts beside each edge of the cube
        let (mut seam_n, mut seam_c) = (0f32, 0f32);
        for a in 0..6 { for b in 0..a {
            let ([na, ua, va], [nb, ub, vb]) = (side(a), side(b));
            if na.dot(nb) != 0.0 { continue; }
            let along = na.cross(nb);
            for i in 1..60 {
                let p = na + nb + along * (i as f32 / 30.0 - 1.0);
                let [qa, qb] = [(a, ua, va), (b, ub, vb)].map(|(f, u, v)| cell(f, p.dot(u) * 0.5 + 0.5, p.dot(v) * 0.5 + 0.5));
                let (sa, sb) = (surface(&low, qa).unwrap(), surface(&low, qb).unwrap());
                seam_n = seam_n.max(deg(world(look(&nm, qa), sa.2), world(look(&nm, qb), sb.2)));
                seam_c = seam_c.max((look(&bm, qa) - look(&bm, qb)).abs().max_el() * 255.0);
            }
        } }
        println!("sphere at {at:?} radius {r}: normal error mean {mean:.3} worst {worst:.3} degrees; across seams {seam_n:.3} degrees, {seam_c:.1} of 255");
        // one step of an 8 bit normal map is 0.45 degrees; the colour changes 2.3 steps a texel
        assert!(mean < 0.25 && worst < 0.6 && seam_n < 0.8 && seam_c < 3.0, "{at:?} {r}");
    }
}

/// openness of floor and lid seen from closed forms: form factors of rectangles at right angles
#[test]
fn occlusion_in_an_open_box_a_closed_one_and_on_a_plane() {
    let (x, y, z) = (v3(1., 0., 0.), v3(0., 1., 0.), v3(0., 0., 1.));
    let h = 0.6f32;
    let floor = ground();
    // walls look inwards
    let walls = [quad(x * 0.5 + z * h * 0.5, z * h, y, FULL), quad(x * -0.5 + z * h * 0.5, y, z * h, FULL), quad(y * 0.5 + z * h * 0.5, x, z * h, FULL), quad(y * -0.5 + z * h * 0.5, z * h, x, FULL)];
    let lid = quad(z * h, y, x, FULL);
    let g = Graph::default();
    let m = [Material::new(&g)];
    let ao = |high: &Mesh| {
        let mut j = job(&floor, high, &m, (32, 32));
        j.ao = Ao { rays: 1024, radius: 100.0, falloff: 0.0 };
        (j.cage, j.depth) = (0.001, 0.001);
        bake(&j).unwrap().orm.unwrap()
    };
    assert!(ao(&floor).px.chunks(3).all(|p| p[0] == 255));
    let mut parts = vec![&floor];
    parts.extend(&walls);
    let open = ao(&Mesh::concat(&parts).unwrap());
    // a wall of height h at distance c that reaches b to one side: Howell's catalogue, B-4
    let factor = |c: f32, b: f32| { let s = c.hypot(h); ((b / c).atan() - c / s * (b / s).atan()) / std::f32::consts::TAU };
    let (mut worst, mut mean) = (0f32, 0f32);
    for py in 0..32 { for px in 0..32 {
        let (a, b) = ((px as f32 + 0.5) / 32.0, (py as f32 + 0.5) / 32.0);
        let shut: f32 = [(a, b), (1.0 - a, b), (b, a), (1.0 - b, a)].iter().map(|&(c, s)| factor(c, s) + factor(c, 1.0 - s)).sum();
        let e = open.at(px, py)[0] as f32 / 255.0 - (1.0 - shut);
        (worst, mean) = (worst.max(e.abs()), mean + e / 1024.0);
    } }
    println!("open box: ao off by at most {worst:.4}, on average {mean:.5}");
    assert!(worst < 0.025 && mean.abs() < 0.002);
    parts.push(&lid);
    let shut = Mesh::concat(&parts).unwrap();
    assert!(ao(&shut).px.chunks(3).all(|p| p[0] == 0), "no light gets into a closed box, not at its edges either");
    // the vertex version: corner of the floor in the open box
    let v = occlude_verts(&floor, &walls.each_ref(), 4096, 100.0).unwrap();
    let want = 0.25 - 2.0 * factor(1.0, 1.0);
    println!("floor corner of the box: {v:?}, exact {want}");
    assert!(v.iter().all(|v| (*v - want).abs() < 0.02), "{v:?} are not {want}");
}

#[test]
fn margins_stay_with_their_chart_and_cutouts_have_the_right_area() {
    let (x, y) = (v3(1., 0., 0.), v3(0., 1., 0.));
    // two charts, 12 texels apart
    let a = quad(x * -1.0, x, y, [8.0 / 64.0, 8.0 / 64.0, 26.0 / 64.0, 56.0 / 64.0]);
    let b = quad(x, x, y, [38.0 / 64.0, 8.0 / 64.0, 56.0 / 64.0, 56.0 / 64.0]);
    let mut low = Mesh::concat(&[&a, &b]).unwrap();
    low.set("mat", Dom::Face, 1, vec![0., 0., 1., 1.]);
    let mut g = Graph::default();
    let (one, zero) = (g.konst(1.0), g.konst(0.0));
    let m = [Material { base: Some([one, zero, zero]), ..Material::new(&g) }, Material { base: Some([zero, zero, one]), ..Material::new(&g) }];
    let mut j = job(&low, &low, &m, (64, 64));
    j.margin = 5;
    let im = bake(&j).unwrap().base.unwrap();
    for y in 3..61 { for x in 0..64 {
        let want: Option<&[u8]> = match x { 3..=30 => Some(&[255, 0, 0]), 33..=60 => Some(&[0, 0, 255]), _ => None };
        if let Some(w) = want { assert_eq!(im.at(x, y), w, "{x},{y}"); }
    } }
    // a disc cut out of a card: area, colour behind the transparent part, no dark rim
    let card = ground();
    let n = 200;
    let mut disc = Mesh::new(std::iter::once(V3::default()).chain((0..n).map(|i| { let a = i as f32 / n as f32 * std::f32::consts::TAU; v3(a.cos(), a.sin(), 0.0) * 0.4 })).collect(),
        (0..n).map(|i| [0, i + 1, (i + 1) % n + 1]).collect());
    facet(&mut disc);
    let mut j = job(&card, &disc, &m[..1], (64, 64));
    j.alpha = true;
    let out = bake(&j).unwrap();
    let im = out.base.unwrap();
    let area = im.px.chunks(4).map(|p| p[3] as f64 / 255.0).sum::<f64>() / 4096.0;
    assert!((area - 0.16 * std::f64::consts::PI).abs() < 0.002, "area {area}");
    assert!(im.px.chunks(4).all(|p| p[..3] == [255, 0, 0]));
}

/// zero-area triangles in either mesh change nothing; uv outside the atlas is an error, unless `only` leaves those faces out
#[test]
fn degenerate_triangles_and_uv_outside_the_atlas() {
    let low = ground();
    let g = Graph::default();
    let m = [Material::new(&g), Material::new(&g)];
    let clean = bake(&job(&low, &low, &m, (32, 32))).unwrap();
    let mut bad = quad(V3::default(), v3(1., 0., 0.), v3(0., 1., 0.), FULL);
    // a point, a line, and in the low mesh a uv sliver
    bad.tri.extend([[1, 1, 1], [0, 2, 0], [0, 1, 1]]);
    for a in &mut bad.attrs { if a.dom == Dom::Corner { let k = a.n * 3; let first = a.data[..k].to_vec(); for _ in 0..3 { a.data.extend(&first); } } }
    let got = bake(&job(&bad, &bad, &m, (32, 32))).unwrap();
    assert_eq!((got.report.flat_uv, got.report.miss), (3, 0.0));
    assert!((got.base, got.normal, got.orm) == (clean.base, clean.normal, clean.orm));

    let mut out = Mesh::concat(&[&low, &quad(v3(2., 0., 0.), v3(1., 0., 0.), v3(0., 1., 0.), [0.5, 0.5, 1.5, 0.9])]).unwrap();
    out.set("mat", Dom::Face, 1, vec![0., 0., 1., 1.]);
    let j = job(&out, &out, &m, (32, 32));
    let e = bake(&j).unwrap_err().0;
    assert!(e.contains("low face 2") && e.contains("0..1"), "{e}");
    bake(&Job { only: Some(0), ..j }).unwrap();
}

/// error against 1024 samples: a colour edge, noise-free ao off
#[test]
fn more_samples_converge() {
    let low = ground();
    let mut g = Graph::default();
    let p = g.p();
    let (k, half) = (g.konst(23.0), g.konst(0.5));
    let s = g.op(Op::Mul, &[p[0], p[1]]);
    let s = g.op(Op::Mul, &[s, k]);
    let s = g.op(Op::Fract, &[s]);
    let step = g.op(Op::Lt, &[half, s]);
    let m = [Material { rough: Some(step), ..Material::new(&g) }];
    let shot = |samples: u32| { let mut j = Job::new(&low, &low, &m); (j.sizes.orm, j.samples, j.ao.rays) = (Some((64, 64)), samples, 0); bake(&j).unwrap().orm.unwrap() };
    let truth = shot(1024);
    let e = [1, 4, 16].map(|n| { let s: f64 = shot(n).px.iter().zip(&truth.px).map(|(a, b)| (*a as f64 - *b as f64).powi(2)).sum(); (s / 4096.0).sqrt() });
    println!("rms of 255 against 1024 samples: 1: {:.1}, 4: {:.1}, 16: {:.1}", e[0], e[1], e[2]);
    // random samples would halve it each time
    assert!(e[1] < e[0] * 0.5 && e[2] < e[1] * 0.45, "{e:?}");
}

/// a low plate lying under a thin high one: the ray finds nothing in front, and the nearest surface is the far side
#[test]
fn the_nearest_point_faces_the_ray() {
    let (x, y, z) = (v3(1., 0., 0.), v3(0., 1., 0.), v3(0., 0., 1.));
    let low = quad(z * -0.004, x, y, FULL);
    let mut high = Mesh::concat(&[&quad(V3::default(), x, y, FULL), &quad(z * -0.002, y, x, FULL)]).unwrap();
    high.set("mat", Dom::Face, 1, vec![0., 0., 1., 1.]);
    let mut g = Graph::default();
    let (one, zero) = (g.konst(1.0), g.konst(0.0));
    let m = [Material { base: Some([one, zero, zero]), ..Material::new(&g) }, Material { base: Some([zero, one, zero]), ..Material::new(&g) }];
    let mut j = job(&low, &high, &m, (16, 16));
    (j.cage, j.depth) = (0.001, 0.01);
    let out = bake(&j).unwrap();
    assert_eq!((out.report.near, out.base.unwrap().at(8, 8)), (1.0, &[255, 0, 0][..]));
}

#[test]
fn attributes_come_through_at_the_hit() {
    let low = ground();
    let mut high = ground();
    let c = high.pos.iter().flat_map(|p| [p.x + 0.5, p.y + 0.5, 0.25]).collect();
    high.set("color", Dom::Vert, 3, c);
    let mut g = Graph::default();
    let c = [0, 1, 2].map(|k| g.input(In::Attr("color".into(), k)));
    let m = [Material { base: Some(c), ..Material::new(&g) }];
    let im = bake(&job(&low, &high, &m, (32, 32))).unwrap().base.unwrap();
    for y in 0..32 { for x in 0..32 {
        let want = [(x as f32 + 0.5) / 32.0, 1.0 - (y as f32 + 0.5) / 32.0, 0.25];
        for k in 0..3 { assert!((srgb_to_linear(im.at(x, y)[k] as f32 / 255.0) - want[k]).abs() < 0.012); }
    } }
}
