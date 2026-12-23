use super::*;
use crate::{check, distance, normals, shapes::*, weld};
use base::v3;

fn to(tris: usize) -> Decimate { Decimate { tris, ..Default::default() } }
fn sheet(n: usize, f: impl Fn(f32, f32) -> f32) -> Mesh {
    let mut m = Mesh::default();
    for i in 0..=n { for j in 0..=n { let (x, y) = (i as f32 / n as f32, j as f32 / n as f32); m.pos.push(v3(x, y, f(x, y))); } }
    let at = |i: usize, j: usize| (i * (n + 1) + j) as u32;
    for i in 0..n { for j in 0..n { let q = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)]; m.tri.extend([[q[0], q[1], q[2]], [q[0], q[2], q[3]]]); } }
    m
}
#[test]
fn sculpt_to_low_poly() {
    let m = bumpy(300, 140); // 84k triangles: runs in pieces
    for n in [40000, 5000, 500] {
        let (d, e) = decimate(&m, &to(n)).unwrap();
        let h = check(&d);
        let (a, b) = (distance(&m, &d).unwrap(), distance(&d, &m).unwrap());
        println!("{n}: {} err {e:.6} high->low {a:?} low->high {b:?}", d.tri.len());
        assert!(d.tri.len() == n && h.ok() && h.components == 1, "{n}: {h:?}");
        assert!(a.0 < 14.0 / n as f32 && a.1.max(b.1) < 12.0 * a.0 && e >= a.0 * 0.5, "{n}: {a:?} {b:?} {e}");
    }
}
#[test]
fn same_result_on_any_thread_count() {
    let mut m = bumpy(300, 140);
    m.set("uv", Dom::Vert, 2, m.pos.iter().flat_map(|p| [p.x, p.y]).collect());
    let run = |n| { par::set_threads(n); decimate(&m, &to(3000)).unwrap() };
    let (a, b) = (run(1), run(5));
    par::set_threads(0);
    assert!(a == b);
}
#[test]
fn flat_sides_cost_nothing() {
    let (d, e) = decimate(&grid_box(80), &to(12)).unwrap();
    assert!(d.tri.len() == 12 && e < 1e-5 && check(&d).ok() && (volume(&d) - 1.0).abs() < 1e-4, "{} {e} {}", d.tri.len(), volume(&d));
    // the same without a count: dissolve what is flat
    let (d, _) = decimate(&grid_box(30), &Decimate { planar_deg: 1.0, ..Default::default() }).unwrap();
    assert!(d.tri.len() <= 20 && check(&d).ok() && (volume(&d) - 1.0).abs() < 1e-5, "{}", d.tri.len());
    let (d, e) = decimate(&bumpy(200, 80), &Decimate { max_err: 0.01, ..Default::default() }).unwrap();
    assert!(e <= 0.03 && distance(&d, &bumpy(200, 80)).unwrap().0 < 0.01 && d.tri.len() < 8000 && d.tri.len() > 200, "{} {e}", d.tri.len());
}
#[test]
fn borders_and_locks() {
    let m = sheet(60, |x, y| 0.1 * (x * 7.0).sin() * (y * 5.0).cos());
    let (d, _) = decimate(&m, &to(200)).unwrap();
    assert!((199..=200).contains(&d.tri.len()) && check(&d).nonmanifold_edges + check(&d).self_intersections == 0);
    let area: f32 = (0..d.tri.len()).map(|f| d.cross(f).z).sum::<f32>() * 0.5;
    assert!((area - 1.0).abs() < 0.01, "outline kept: {area}");
    let (d, _) = decimate(&m, &Decimate { keep_border: true, tris: 700, ..Default::default() }).unwrap();
    assert!((699..=700).contains(&d.tri.len()) && check(&d).open_edges == 240);
    let mut lock = vec![false; m.pos.len()];
    for i in (0..lock.len()).step_by(97) { lock[i] = true; }
    let (d, _) = decimate(&m, &Decimate { lock: Some(lock.clone()), ..to(300) }).unwrap();
    assert!((299..=300).contains(&d.tri.len()));
    assert!(lock.iter().zip(&m.pos).all(|(l, p)| !l || d.pos.contains(p)));
}
#[test]
fn attributes_follow() {
    // uv with seams in both directions, a colour, a material border, bones
    let (n, k) = (240, 100);
    let mut m = torus(n, k);
    let (mut uv, mut mat) = (vec![], vec![]);
    for i in 0..n { for j in 0..k { for t in [[(0, 0), (1, 0), (1, 1)], [(0, 0), (1, 1), (0, 1)]] {
        for (a, b) in t { uv.extend([(i + a) as f32 / n as f32, (j + b) as f32 / k as f32]); }
        mat.push((i >= n / 3) as u32 as f32);
    } } }
    m.set("uv", Dom::Corner, 2, uv);
    m.set("mat", Dom::Face, 1, mat);
    m.set("color", Dom::Vert, 3, m.pos.iter().flat_map(|p| [p.x, p.y, p.z]).collect());
    m.set("joints", Dom::Vert, 4, m.pos.iter().flat_map(|p| [if p.x > 0.0 { 3.0 } else { 7.0 }, 9.0, 0.0, 0.0]).collect());
    m.set("weights", Dom::Vert, 4, m.pos.iter().flat_map(|_| [0.75, 0.25, 0.0, 0.0]).collect());
    m.set("normal", Dom::Corner, 3, normals(&m, 180.0, None).unwrap());
    for keep in [vec![], vec![("uv".to_string(), 0.3), ("normal".to_string(), 0.02)]] {
        let (d, _) = decimate(&m, &Decimate { tris: 2000, keep_attrs: keep.clone(), ..Default::default() }).unwrap();
        d.check().unwrap();
        assert!(d.tri.len() == 2000 && check(&d).ok(), "{:?}", check(&d));
        let (uv, col, w, mat, no) = (d.attr("uv").unwrap(), d.attr("color").unwrap(), d.attr("weights").unwrap(), d.attr("mat").unwrap(), d.attr("normal").unwrap());
        let (mut worst, mut off, mut sum) = (0f32, 0f32, 0f64);
        let (mut turned, mut real) = (1f32, 1f32);
        let v3at = |a: &Attr, i: usize| { let x = at(a, i); v3(x[0], x[1], x[2]) };
        for c in 0..d.tri.len() * 3 {
            let v = d.tri[c / 3][c % 3] as usize;
            let p = d.pos[v];
            let turn = |a: f32, b: f32| { let x = (a - b).rem_euclid(1.0); x.min(1.0 - x) };
            let want = [p.y.atan2(p.x) / std::f32::consts::TAU, p.z.atan2(p.x.hypot(p.y) - 1.0) / std::f32::consts::TAU];
            let e = (0..2).map(|i| turn(at(uv, c)[i], want[i])).fold(0.0, f32::max);
            worst = worst.max(e);
            sum += e as f64;
            off = off.max((v3at(col, v) - p).len());
            assert!((at(w, v).iter().sum::<f32>() - 1.0).abs() < 1e-5);
            turned = turned.min(v3at(no, c).dot(d.cross(c / 3).norm()));
            real = real.min(v3((p.x - p.x / p.x.hypot(p.y)) / 0.3, (p.y - p.y / p.x.hypot(p.y)) / 0.3, p.z / 0.3).norm().dot(d.cross(c / 3).norm()));
        }
        // no triangle spans the seam, and each material keeps its share of the surface
        let span = (0..d.tri.len() * 3).map(|c| (0..2).map(|k| (at(uv, c)[k] - at(uv, nx(c))[k]).abs()).fold(0.0, f32::max)).fold(0.0, f32::max);
        let area = |i: f32| (0..d.tri.len()).filter(|&f| mat.data[f] == i).map(|f| d.cross(f).len()).sum::<f32>();
        let part = area(0.0) / (area(0.0) + area(1.0));
        println!("keep {keep:?}: uv off by {worst:.4} at most, {:.5} mean, widest {span:.3}, colour {off:.4}, first material {part:.4}, normals {turned:.3} of {real:.3}", sum / (d.tri.len() * 3) as f64);
        assert!(turned > real - 0.05 && worst < 0.02 && span < 0.4 && off < 0.03 && (part - 1.0 / 3.0).abs() < 0.01);
    }
    assert!(decimate(&m, &Decimate { tris: 10, keep_attrs: vec![("weights".into(), 1.0)], ..Default::default() }).is_err());
}
#[test]
fn closed_bits_that_leave_twin_triangles() {
    // shrunk from a real creature LOD: a dropped pair of equal triangles left a queued vertex without any
    let pos: [[f32; 3]; 17] = [[0.0308, -0.4134, -0.0239],[0.0939, -0.4051, -0.0020],[0.0404, -0.4331, -0.0020],[0.1100, -0.3832, -0.0239],[0.1025, -0.4433, -0.0129],[0.0212, -0.3936, -0.0021],[0.1379, -0.4428, -0.0023],[0.1172, -0.3636, -0.0011],[0.1072, -0.3809, 0.0181],[0.1132, -0.4424, 0.0212],[0.0309, -0.4135, 0.0200],[0.0085, -0.4952, -0.0098],[0.0179, -0.9252, -0.0107],[0.0336, -0.9241, -0.0264],[0.0184, -0.9238, -0.0425],[-0.0071, -0.4970, 0.0059],[0.0028, -0.9246, -0.0269]];
    let tri: [[u32; 3]; 19] = [[3, 5, 7], [3, 7, 6], [7, 5, 8], [7, 8, 6], [9, 8, 1], [9, 1, 4], [10, 8, 5], [1, 10, 2], [5, 0, 2], [5, 2, 10], [4, 6, 9], [11, 12, 13], [11, 13, 14], [12, 11, 15], [12, 15, 16], [16, 15, 11], [16, 11, 14], [14, 13, 12], [14, 12, 16]];
    let mut m = Mesh::new(pos.map(V3::from).to_vec(), tri.to_vec());
    m.set("uv", Dom::Corner, 2, vec![0.936, 0.851, 0.945, 0.826, 0.945, 0.85, 0.936, 0.851, 0.945, 0.85, 0.945, 0.869, 0.945, 0.85, 0.945, 0.826, 0.955, 0.851, 0.945, 0.85, 0.955, 0.851, 0.945, 0.869, 0.955, 0.869, 0.955, 0.851, 0.964, 0.851, 0.955, 0.869, 0.964, 0.851, 0.964, 0.869, 0.955, 0.826, 0.955, 0.851, 0.945, 0.826, 0.964, 0.851, 0.955, 0.826, 0.964, 0.826, 0.578, 0.979, 0.568, 0.979, 0.568, 0.97, 0.578, 0.979, 0.568, 0.97, 0.578, 0.97, 0.589, 0.97, 0.593, 0.979, 0.584, 0.979, 0.855, 0.16, 0.865, 0.292, 0.859, 0.292, 0.855, 0.16, 0.859, 0.292, 0.852, 0.292, 0.865, 0.292, 0.855, 0.16, 0.868, 0.16, 0.865, 0.292, 0.868, 0.16, 0.872, 0.292, 0.872, 0.292, 0.868, 0.16, 0.879, 0.16, 0.872, 0.292, 0.879, 0.16, 0.879, 0.292, 0.928, 0.97, 0.935, 0.97, 0.935, 0.977, 0.928, 0.97, 0.935, 0.977, 0.928, 0.977]);
    for t in 1..19 { for w in [0.0, 1.0] { decimate(&m, &Decimate { keep_attrs: vec![("uv".into(), w)], ..to(t) }).unwrap().0.check().unwrap(); } }
}
#[test]
fn debris_seams_and_garbage() {
    // 300 separate small boxes to fewer triangles than the boxes need: whole pieces go, the count is met
    let boxes: Vec<Mesh> = (0..300).map(|i| { let mut b = grid_box(2); for p in &mut b.pos { *p = *p * (0.2 + 0.002 * i as f32) + v3(i as f32, 0.0, 0.0); } b }).collect();
    let m = Mesh::concat(&boxes.iter().collect::<Vec<_>>()).unwrap();
    let (d, _) = decimate(&m, &to(900)).unwrap();
    assert!((890..=900).contains(&d.tri.len()) && check(&d).ok(), "{} {:?}", d.tri.len(), check(&d));
    // every triangle its own uv island
    let mut b = bumpy(60, 30);
    b.set("uv", Dom::Corner, 2, (0..b.tri.len() * 6).map(|i| (i * 7919 % 1000) as f32).collect());
    assert_eq!(decimate(&b, &to(400)).unwrap().0.tri.len(), 400);
    // random triangles, repeated points, zero areas: any answer, no panic
    let mut s = 1u32;
    let mut rnd = |n: u32| { s = s.wrapping_mul(1664525).wrapping_add(1013904223); (s >> 8) % n };
    for n in [1, 2, 5, 60, 3000] {
        let mut g = Mesh::default();
        for _ in 0..n { g.pos.push(v3(rnd(9) as f32, rnd(9) as f32, rnd(4) as f32 * 1e-4)); }
        for _ in 0..n * 3 { g.tri.push([rnd(n), rnd(n), rnd(n)]); }
        for t in [1, n as usize] {
            for g in [&g, &weld(&g, 0.0).unwrap()] { decimate(g, &to(t)).unwrap().0.check().unwrap(); }
        }
    }
    assert!(decimate(&b, &Decimate::default()).is_err());
    assert!(decimate(&b, &Decimate { max_err: f32::NAN, ..to(5) }).is_err());
    assert_eq!(decimate(&Mesh::default(), &to(5)).unwrap().0.tri.len(), 0);
}

/// a latitude-longitude ball with its poles closed
fn ball(r: f32, rings: u32, seg: u32, at: V3) -> Mesh {
    let mut m = Mesh::new(vec![at + v3(0.0, 0.0, r)], vec![]);
    for i in 1..rings { for j in 0..seg { let (a, b) = (i as f32 / rings as f32 * std::f32::consts::PI, j as f32 / seg as f32 * std::f32::consts::TAU); m.pos.push(at + v3(a.sin() * b.cos(), a.sin() * b.sin(), a.cos()) * r); } }
    m.pos.push(at - v3(0.0, 0.0, r));
    let p = |i: u32, j: u32| if i == 0 { 0 } else if i == rings { 1 + (rings - 1) * seg } else { 1 + (i - 1) * seg + j % seg };
    for i in 0..rings { for j in 0..seg { for t in [[p(i, j), p(i + 1, j), p(i + 1, j + 1)], [p(i, j), p(i + 1, j + 1), p(i, j + 1)]] { if t[0] != t[1] && t[1] != t[2] && t[2] != t[0] { m.tri.push(t); } } } }
    m
}
/// A quad's outline (the builder's hidden "poly" numbers them) is no border: counted as one, the flat grid could not give way and the ball paid.
#[test]
fn small_parts_outlive_flat_ground() {
    for (uv, even, tris) in [(false, false, 800), (true, false, 800), (false, true, 300), (true, true, 300)] {
        let mut m = Mesh::concat(&[&sheet(24, |_, _| 0.0), &ball(0.022, 6, 12, v3(0.5, 0.5, 0.03))]).unwrap();
        m.set("poly", Dom::Face, 1, (0..m.tri.len()).map(|f| (f / 2) as f32).collect());
        if uv { m.set("uv", Dom::Vert, 2, m.pos.iter().flat_map(|p| [p.x, p.y + p.z * 3.0]).collect()); }
        let (d, _) = decimate(&m, &Decimate { even, ..to(tris) }).unwrap();
        let ball = d.tri.iter().filter(|t| d.pos[t[0] as usize].z > 0.005).count();
        assert!(d.tri.len() <= tris && ball >= 110, "uv {uv} even {even}: {ball} of 120 faces of the ball in {}", d.tri.len());
        assert!(d.attr("poly").is_none());
    }
}

/// A LOD of `m`: its triangles, its size and volume against the old ones.
fn lod(m: &Mesh, tris: usize) -> (Mesh, V3, f32) {
    let d = decimate(m, &Decimate { tris, even: true, ..Default::default() }).unwrap().0;
    let ((a, b), (c, e)) = (m.bounds(), d.bounds());
    let (p, q) = (b - a, e - c);
    let v = volume(&d) / volume(m);
    (d, v3(q.x / p.x, q.y / p.y, q.z / p.z), v)
}
#[test]
fn thin_tubes_stay_round_and_drums_keep_their_width() {
    // a handle: half a circle of 1 m, 10 cm thick
    let rings = 25u32;
    let mut m = Mesh::default();
    for i in 0..rings { let a = i as f32 / (rings - 1) as f32 * 3.141_59; for k in 0..8 { let b = k as f32 * 0.785_398; m.pos.push(v3(a.cos(), 0.0, a.sin()) * (1.0 + 0.05 * b.cos()) + v3(0.0, 0.05 * b.sin(), 0.0)); } }
    for i in 0..rings - 1 { for k in 0..8 { let (a, b) = (i * 8 + k, i * 8 + (k + 1) % 8); m.tri.extend([[a, a + 8, b], [b, a + 8, b + 8]]); } }
    for i in 1..7 { let z = (rings - 1) * 8; m.tri.extend([[0, i, i + 1], [z, z + i + 1, z + i]]); }
    crate::orient(&mut m).unwrap();
    let (d, s, v) = lod(&m, 80);
    assert!(d.tri.len() <= 80 && v > 0.85 && (s - V3::splat(1.0)).abs().max_el() < 0.08 && check(&d).open_edges == 0, "tube: {s:?} {v}");
    // a lathed drum whose poles are holes of three edges, as welding leaves them
    let mut m = Mesh::default();
    for (r, z) in [(0.001, 0.0), (0.42, 0.0), (0.5, 0.05), (0.5, 0.35), (0.42, 0.4), (0.001, 0.4)] { for k in 0..12 { let a = if r < 0.01 { k / 4 * 4 } else { k } as f32 * 0.523_599; m.pos.push(v3(r * a.cos(), r * a.sin(), z)); } }
    for i in 0..5 { for k in 0..12 { let (a, b) = (i * 12 + k, i * 12 + (k + 1) % 12); m.tri.extend([[a, b, a + 12], [b, b + 12, a + 12]]); } }
    let m = weld(&m, 1e-5).unwrap();
    assert_eq!(check(&m).open_edges, 6);
    let (d, s, v) = lod(&m, 28);
    assert!(d.tri.len() <= 28 && v > 0.8 && s.x > 0.93 && s.y > 0.93 && s.z > 0.98, "drum: {} {s:?} {v}", d.tri.len());
}
#[test]
fn a_bevelled_post_does_not_taper() {
    let quads = [[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]];
    let b = Mesh::new((0..8).map(|i| v3((i & 1) as f32 * 0.1, (i >> 1 & 1) as f32 * 0.1, (i >> 2) as f32)).collect(), quads.iter().flat_map(|q| [[q[0], q[1], q[2]], [q[0], q[2], q[3]]]).collect());
    let m = crate::bevel(&b, 0.012, 1, 30.0).unwrap();
    let (d, _, v) = lod(&m, m.tri.len() / 2);
    assert!(v > 0.9, "{v}");
    // both ends keep the section of the post
    for z in [0.0, 1.0] {
        let end: Vec<V3> = d.pos.iter().filter(|p| (p.z - z).abs() < 0.1).copied().collect();
        let (lo, hi) = end.iter().fold((end[0], end[0]), |(l, h), p| (l.min(*p), h.max(*p)));
        assert!(hi.x - lo.x > 0.085 && hi.y - lo.y > 0.085, "{lo:?} {hi:?}");
    }
}
#[test]
fn a_fan_of_blades_is_not_quadratic() {
    // every ring at the root holds all blades: walking it again for each neighbour took 38 s here
    let mut m = Mesh::new(vec![V3::splat(0.0)], vec![]);
    for i in 0..2000u32 { let a = i as f32 * 2.4; let r = 0.1 + (i % 17) as f32 * 0.01; m.pos.extend([v3(a.cos() * r, a.sin() * r, 1.0), v3(a.cos() * r + 0.01, a.sin() * r, 0.9)]); m.tri.push([0, 2 * i + 1, 2 * i + 2]); }
    let t = std::time::Instant::now();
    assert!(decimate(&m, &to(500)).unwrap().0.tri.len() <= 500);
    assert!(t.elapsed().as_secs() < 12, "{:?}", t.elapsed());
}
#[test]
fn a_stray_vertex_changes_nothing() {
    let mut m = bumpy(60, 40);
    m.set("uv", Dom::Vert, 2, m.pos.iter().flat_map(|p| [p.x * 0.5, p.y * 0.5]).collect());
    let o = Decimate { tris: 600, keep_attrs: vec![("uv".into(), 1.0)], ..Default::default() };
    let clean = decimate(&m, &o).unwrap();
    m.pos.push(V3::splat(1000.0));
    m.attrs[0].data.extend([0.0, 0.0]);
    let stray = decimate(&m, &o).unwrap();
    assert!(clean.0.tri == stray.0.tri && clean.1 == stray.1, "{} {}", clean.1, stray.1);
}
#[test]
fn dissolving_flat_sheets_keeps_their_outline() {
    let square = sheet(20, |_, _| 0.0);
    let cut = |out: &dyn Fn(f32, f32) -> bool| { let mut m = square.clone(); m.tri.retain(|t| { let p = t.iter().map(|&i| square.pos[i as usize]).fold(V3::splat(0.0), |a, b| a + b) / 3.0; !out(p.x, p.y) }); m };
    for (m, most) in [(square.clone(), 2), (cut(&|x, y| x > 0.5 && y > 0.5), 4), (cut(&|x, y| (x - 0.5).abs().max((y - 0.5).abs()) < 0.25), 8)] {
        let d = decimate(&m, &Decimate { planar_deg: 2.0, ..Default::default() }).unwrap().0;
        let area = |m: &Mesh| m.tri.iter().map(|t| { let [a, b, c] = t.map(|i| m.pos[i as usize]); (b - a).cross(c - a).len() * 0.5 }).sum::<f32>();
        assert!(d.tri.len() <= most && (area(&d) - area(&m)).abs() < 1e-3, "{} of {most}: {} {}", d.tri.len(), area(&d), area(&m));
    }
}
/// Fur, leaves, shingles: each piece used to shrink to one triangle before any could go, which left a haze of slivers.
#[test]
fn a_heap_of_shards_loses_its_smallest() {
    let shards: Vec<Mesh> = (0..300).map(|i| {
        let (size, at) = (0.01 + 0.09 * (i as f32 / 299.0).powi(3), v3((i % 20) as f32 * 0.2, (i / 20) as f32 * 0.2, 0.0));
        let mut s = sheet(2, |x, y| 0.3 * (x * x + y));
        for p in &mut s.pos { *p = at + *p * size; }
        s
    }).collect();
    let m = Mesh::concat(&shards.iter().collect::<Vec<_>>()).unwrap();
    let area = |m: &Mesh| (0..m.tri.len()).map(|f| m.cross(f).len()).sum::<f32>();
    for even in [false, true] {
        let d = decimate(&m, &Decimate { even, ..to(300) }).unwrap().0;
        let (of, n) = crate::components(&d).unwrap();
        let mut size = vec![0; n];
        for f in &of { size[*f as usize] += 1; }
        let lone = size.iter().filter(|s| **s == 1).count();
        assert!(d.tri.len() <= 300 && d.tri.len() > 290 && n < 250 && lone < 150, "even {even}: {n} pieces, {lone} of one triangle, {} triangles", d.tri.len());
        assert!(area(&d) > if even { 0.85 } else { 0.9 } * area(&m), "even {even}: {} of {}", area(&d), area(&m));
    }
    // with an error to keep instead of a budget no piece may go
    let d = decimate(&m, &Decimate { max_err: 0.01, ..Default::default() }).unwrap().0;
    assert_eq!(crate::components(&d).unwrap().1, 300);
}

/// A barrel's hoop, open inside: its band sank into the staves to spare the hidden rims.
#[test]
fn a_hoop_keeps_its_band_not_its_hidden_rims() {
    let ring = [(0.213, 0.0), (0.221, 0.0), (0.223, 0.04), (0.213, 0.04)];
    let pos = (0..64).map(|i| { let ((r, z), a) = (ring[i % 4], (i / 4) as f32 * std::f32::consts::TAU / 16.0); v3(r * a.cos(), r * a.sin(), z) }).collect();
    let tri = (0..16u32).flat_map(|i| (0..3).flat_map(move |k| { let (a, b) = (i * 4 + k, (i + 1) % 16 * 4 + k); [[a, b, b + 1], [a, b + 1, a + 1]] })).collect();
    let d = decimate(&Mesh::new(pos, tri), &Decimate { tris: 32, even: true, ..Default::default() }).unwrap().0;
    let r = d.pos.iter().map(|p| p.x.hypot(p.y)).sum::<f32>() / d.pos.len() as f32;
    assert!(r > 0.218, "the hoop shrank to a mean radius of {r}");
}
#[test]
fn a_closed_three_sided_rod_keeps_its_blunt_ends() {
    // rope handles and stakes: bent, with a lid at each end
    let n = 12u32;
    let (mut pos, mut tri) = (vec![], vec![]);
    for r in 0..6u32 {
        let b = pos.len() as u32;
        for i in 0..n {
            let t = i as f32 / (n - 1) as f32;
            for k in 0..3 { let a = k as f32 * std::f32::consts::TAU / 3.0; pos.push(v3(t, r as f32 * 0.2 + 0.03 * a.cos(), 0.3 * (t * 3.1).sin() + 0.03 * a.sin())); }
        }
        for i in 0..n - 1 { for k in 0..3 { let (p, q) = (b + i * 3 + k, b + i * 3 + (k + 1) % 3); tri.push([p, p + 3, q]); tri.push([q, p + 3, q + 3]); } }
        let e = b + n * 3 - 3;
        tri.extend([[b, b + 1, b + 2], [e, e + 2, e + 1]]);
    }
    let d = decimate(&Mesh::new(pos, tri), &Decimate { tris: 6 * 14, even: true, ..Default::default() }).unwrap().0;
    for r in 0..6 {
        for x in [0.0, 1.0] {
            let lid: f32 = (0..d.tri.len()).filter(|&f| d.corners(f).iter().all(|p| (p.x - x).abs() < 0.03 && (p.y - r as f32 * 0.2).abs() < 0.05)).map(|f| d.cross(f).len() * 0.5).sum();
            assert!(lid > 0.0008, "the end of rod {r} at {x} has {lid} of 0.00117");
        }
    }
}
#[test]
fn a_basket_of_three_sided_rods_keeps_its_rods() {
    // bent open rods of the same length: with a third of the faces each is still a rod with two whole ends
    let (n, rods) = (9u32, 8u32);
    let (mut pos, mut tri) = (vec![], vec![]);
    for r in 0..rods {
        let b = pos.len() as u32;
        for i in 0..n {
            let t = i as f32 / (n - 1) as f32;
            for k in 0..3 {
                let a = k as f32 * std::f32::consts::TAU / 3.0 + r as f32;
                pos.push(V3 { x: t, y: r as f32 * 0.1 + 0.01 * a.cos(), z: 0.15 * (t * (2.0 + r as f32 * 0.1)).sin() + 0.01 * a.sin() });
            }
        }
        for i in 0..n - 1 { for k in 0..3 { let (p, q) = (b + i * 3 + k, b + i * 3 + (k + 1) % 3); tri.push([p, p + 3, q]); tri.push([q, p + 3, q + 3]); } }
    }
    let m = Mesh::new(pos, tri);
    let area = |m: &Mesh| m.tri.iter().map(|t| { let [a, b, c] = t.map(|i| m.pos[i as usize]); (b - a).cross(c - a).len() * 0.5 }).sum::<f32>();
    let d = decimate(&m, &Decimate { tris: m.tri.len() / 3, even: true, ..Default::default() }).unwrap().0;
    assert!(d.tri.len() <= m.tri.len() / 3 + 2, "{}", d.tri.len());
    let ratio = area(&d) / area(&m);
    assert!(ratio > 0.93 && ratio < 1.03, "area {ratio}");
    for r in 0..rods {
        for x in [0.0, 1.0] {
            let end = d.pos.iter().filter(|p| (p.x - x).abs() < 1e-3 && (p.y - r as f32 * 0.1).abs() < 0.02).count();
            assert_eq!(end, 3, "rod {r} at {x}");
        }
    }
}
