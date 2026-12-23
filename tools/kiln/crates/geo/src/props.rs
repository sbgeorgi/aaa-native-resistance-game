//! Properties that must hold on any mesh, tried on generated ones.
use crate::{shapes::*, topo::edges, *};
use base::{par, v3, Dom, Mesh, V3};

pub(crate) struct Rng(pub u64);
impl Rng {
    pub fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let z = (self.0 ^ self.0 >> 30).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        let z = (z ^ z >> 27).wrapping_mul(0x94d0_49bb_1331_11eb);
        z ^ z >> 31
    }
    pub fn f(&mut self) -> f32 { (self.next() >> 40) as f32 / (1u64 << 24) as f32 }
    pub fn n(&mut self, n: usize) -> usize { (self.next() % n as u64) as usize }
    pub fn p(&mut self) -> V3 { v3(self.f() - 0.5, self.f() - 0.5, self.f() - 0.5) }
}
fn moved(mut m: Mesh, f: impl Fn(V3) -> V3) -> Mesh { for p in &mut m.pos { *p = f(*p); } m }
fn ball(n: usize) -> Mesh { moved(grid_box(n), |p| p.norm() * 0.5) }
fn sheet(n: usize, seed: u64) -> Mesh {
    let mut m = Mesh::default();
    let mut r = Rng(seed);
    for i in 0..=n { for j in 0..=n { let (x, y) = (i as f32 / n as f32, j as f32 / n as f32); m.pos.push(v3(x, y, 0.1 * (5.0 * x).sin() * (4.0 * y).cos() + r.f() * 0.2 / n as f32)); } }
    let at = |i: usize, j: usize| (i * (n + 1) + j) as u32;
    for i in 0..n { for j in 0..n { let q = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)]; m.tri.extend([[q[0], q[1], q[2]], [q[0], q[2], q[3]]]); } }
    m
}
fn soup(nv: usize, nt: usize, seed: u64) -> Mesh {
    let mut r = Rng(seed);
    let pos = (0..nv).map(|_| r.p()).collect();
    Mesh::new(pos, (0..nt).map(|_| [0; 3].map(|_: u32| r.n(nv) as u32)).collect())
}
/// closed and tidy ones first, then the rest
fn clean() -> Vec<(&'static str, Mesh)> {
    let mut r = Rng(5);
    let many: Vec<Mesh> = (0..9).map(|i| { let (c, s) = (r.p() * 8.0, 0.2 + r.f()); moved(if i % 2 == 0 { ball(6) } else { torus(24, 10) }, |p| p * s + c) }).collect();
    vec![
        ("box", grid_box(12)), ("ball", ball(14)), ("torus", torus(60, 24)), ("bumpy", bumpy(90, 40)),
        ("needle", moved(ball(12), |p| v3(p.x * 200.0, p.y, p.z * 0.02))), ("tiny", moved(bumpy(60, 24), |p| p * 1e-4)),
        ("far", moved(bumpy(60, 24), |p| p + v3(300.0, -200.0, 90.0))), ("many", Mesh::concat(&many.iter().collect::<Vec<_>>()).unwrap()),
        ("cog", prism(&(0..48).map(|i| { let (s, c) = (i as f32 * std::f32::consts::TAU / 48.0).sin_cos(); let r = if i / 2 % 2 == 0 { 1.0 } else { 0.8 }; (c * r, s * r) }).collect::<Vec<_>>(), 0.3)),
    ]
}
fn rough() -> Vec<(&'static str, Mesh)> {
    let mut dup = grid_box(6);
    dup.tri.extend(grid_box(6).tri[..40].to_vec());
    dup.tri.push([3, 3, 9]);
    // two balls sharing one vertex, and boxes glued along an edge
    let mut tie = Mesh::concat(&[&ball(6), &moved(ball(6), |p| p + v3(1.0, 0.0, 0.0))]).unwrap();
    let n = tie.pos.len() as u32 / 2;
    for t in &mut tie.tri { for v in t { if *v == n + 7 { *v = 3; } } }
    let glued = weld(&Mesh::concat(&[&grid_box(6), &moved(grid_box(6), |p| p + v3(1.0, 1.0, 0.0))]).unwrap(), 1e-5).unwrap();
    vec![("sheet", sheet(30, 1)), ("soup", soup(300, 1500, 2)), ("dense soup", soup(40, 900, 3)), ("doubled", dup), ("tie", tie), ("glued", glued),
        ("loose", moved(soup(3000, 1000, 9), |p| p)), ("point", moved(ball(5), |_| v3(1.0, 2.0, 3.0))), ("line", moved(ball(5), |p| v3(p.x, 0.0, 0.0)))]
}
/// vertices whose triangles form more than one fan
fn pinched(m: &Mesh) -> usize {
    let mut fan: Vec<u32> = (0..m.tri.len() as u32 * 3).collect();
    edges(&m.tri, m.pos.len(), |a, b, g| for v in [a, b] {
        let mut c = g.iter().map(|&(_, h)| if m.tri[h as usize / 3][h as usize % 3] == v { h } else { topo::nx(h as usize) as u32 });
        let first = c.next().unwrap();
        for d in c { topo::union(&mut fan, first, d); }
    });
    let mut fans = vec![0; m.pos.len()];
    for c in 0..fan.len() { if topo::find(&mut fan, c as u32) == c as u32 { fans[m.tri[c / 3][c % 3] as usize] += 1; } }
    fans.iter().filter(|n| **n > 1).count()
}
/// largest distance from points of `a` (vertices, edge middles, centres) to `b`, by brute force
fn far(a: &Mesh, b: &Mesh) -> f32 {
    // no vertex that no triangle uses
    let mut p = if a.tri.is_empty() { a.pos.clone() } else { vec![] };
    for f in 0..a.tri.len() { let [x, y, z] = a.corners(f); p.extend([x, y, z, (x + y) * 0.5, (y + z) * 0.5, (x + y + z) / 3.0]); }
    par::map(p.len(), |i| (0..b.tri.len()).map(|f| (near::closest(p[i], b.corners(f)) - p[i]).len2()).fold(f32::INFINITY, f32::min).sqrt()).into_iter().fold(0.0, f32::max)
}
/// how far the furthest point lies in front of the triangle's plane
fn outside(t: [V3; 3], p: &[V3]) -> f32 {
    let sub = |a: V3, b: V3| [0, 1, 2].map(|k| a[k] as f64 - b[k] as f64);
    let (u, v) = (sub(t[1], t[0]), sub(t[2], t[0]));
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    let l = n.iter().map(|x| x * x).sum::<f64>().sqrt();
    p.iter().map(|&p| { let d = sub(p, t[0]); ((n[0] * d[0] + n[1] * d[1] + n[2] * d[2]) / l) as f32 }).fold(0.0, f32::max)
}
fn finish(bad: Vec<String>) { assert!(bad.is_empty(), "{} failures:\n{}", bad.len(), bad.join("\n")); }

#[test]
fn decimate_keeps_what_was_sound() {
    let mut bad = vec![];
    for (i, (name, m)) in clean().into_iter().chain(rough()).enumerate() {
        let was = (check(&m), pinched(&m));
        // everything there hangs on non-manifold edges and vertices, which stay
        let stuck = name.ends_with("soup") || name == "glued";
        if name == "dense soup" { continue; }
        let size = { let (l, h) = m.bounds(); (h - l).max_el() };
        for part in [2, 8, 40] {
            let goal = (m.tri.len() / part).max(8);
            let (d, e) = decimate(&m, &Decimate { tris: goal, ..Default::default() }).unwrap();
            let h = check(&d);
            let mut say = |what: String| bad.push(format!("{name} {} -> {goal}: {what}; {h:?}", m.tri.len()));
            if d.tri.len() > goal && !stuck || d.tri.len() + (goal / 100).max(2) < goal { say("count".into()); }
            if h.broken > 0 || h.nonmanifold_edges > was.0.nonmanifold_edges || h.flipped > was.0.flipped || h.duplicate > was.0.duplicate || h.open_edges > was.0.open_edges || h.unused > 0 { say("topology".into()); }
            if h.degenerate > was.0.degenerate { say("degenerate".into()); }
            if pinched(&d) > was.1 { say(format!("pinched {}", pinched(&d))); }
            let (there, back) = (far(&m, &d), far(&d, &m));
            println!("{name:10} {:6} -> {:5}: err {:.5} old->new {:.5} new->old {:.5}", m.tri.len(), d.tri.len(), e / size, there / size, back / size);
            if h.components == was.0.components && !(e >= there * 0.8 - 1e-6 * size && e <= there * 1.001 + 1e-6 * size) { say(format!("reported {e}, is {there}")); }
            if i < 9 && part <= 8 {
                // a blade 10000 times as long as thick is thinner than the error
                if !h.ok() && was.0.ok() && name != "needle" { say("no longer sound".into()); }
                if back > size * 0.08 { say(format!("off by {back}")); }
                // facing: against the old triangle nearest to the new one's centre
                let step = d.tri.len().div_ceil(400);
                let facing = par::map(d.tri.len() / step, |f| {
                    let [a, b, c] = d.corners(f * step);
                    let c = (a + b + c) / 3.0;
                    let off: Vec<f32> = (0..m.tri.len()).map(|g| (near::closest(c, m.corners(g)) - c).len2()).collect();
                    let near = off.iter().fold(f32::MAX, |a, b| a.min(*b)) * 1.5 + 1e-8 * size * size;
                    let n = d.cross(f * step).norm();
                    (0..m.tri.len()).filter(|&g| off[g] <= near).map(|g| m.cross(g).norm().dot(n)).fold(-1.0, f32::max)
                });
                if let Some(f) = facing.iter().position(|x| *x < 0.0) { say(format!("triangle {} faces the wrong way ({})", f * step, facing[f])); }
            }
        }
    }
    finish(bad);
}

#[test]
fn decimate_keeps_thin_sheared_walls() {
    let m = moved(bumpy(90, 34), |p| { let (s, c) = (p.z * 1.9).sin_cos(); v3(p.x * c - p.y * s, p.x * s + p.y * c, p.z * 0.05) });
    for (part, most) in [(5, 0.02), (25, 0.08)] {
        let (d, _) = decimate(&m, &Decimate { tris: m.tri.len() / part, ..Default::default() }).unwrap();
        let (a, b, h) = (distance(&m, &d).unwrap().1, distance(&d, &m).unwrap().1, check(&d));
        assert!(a.max(b) < most && h.self_intersections <= 4, "1/{part}: {a} {b} {h:?}");
    }
}

#[test]
fn nearest_point_is_the_nearest() {
    for (name, m) in clean().into_iter().chain(rough()) {
        let (lo, hi) = m.bounds();
        let mut r = Rng(4);
        let p = Mesh::new((0..300).map(|_| { let q = r.p() * 1.6 + V3::splat(0.5); v3(lo.x + (hi.x - lo.x) * q.x, lo.y + (hi.y - lo.y) * q.y, lo.z + (hi.z - lo.z) * q.z) }).collect(), vec![]);
        let (a, b) = (distance(&p, &m).unwrap().1, far(&p, &m));
        assert!((a - b).abs() <= 1e-5 * b, "{name}: {a} {b}");
    }
}

#[test]
fn decimate_leaves_seams_and_other_limits_alone() {
    let mut bad = vec![];
    // uv islands per box side: the same number of cut edges' length, and every uv value stays on its island
    let mut m = grid_box(16);
    let uv = (0..m.tri.len()).flat_map(|f| {
        let n = m.cross(f);
        let k = if n.x.abs() > n.y.abs().max(n.z.abs()) { 0 } else if n.y.abs() > n.z.abs() { 1 } else { 2 };
        let side = k as f32 * 2.0 + (n[k] > 0.0) as u8 as f32;
        m.corners(f).map(|p| [p[(k + 1) % 3] * n[k].signum() + 0.5 + side * 2.0, p[(k + 2) % 3] + 0.5])
    }).flatten().collect();
    m.set("uv", Dom::Corner, 2, uv);
    let bent = moved(m.clone(), |p| p + v3(0.0, (p.x * 3.0).sin() * 0.2, 0.0));
    for (name, m) in [("cube", m), ("bent", bent)] {
        for goal in [800, 200, 60] {
            let (d, _) = decimate(&m, &Decimate { tris: goal, ..Default::default() }).unwrap();
            let uv = &d.attr("uv").unwrap().data;
            for f in 0..d.tri.len() {
                let t = [0, 1, 2].map(|k| (uv[f * 6 + k * 2], uv[f * 6 + k * 2 + 1]));
                let isle = t.map(|t| (t.0 / 2.0).floor());
                if isle[0] != isle[1] || isle[1] != isle[2] || t.iter().any(|t| t.1 < -1e-3 || t.1 > 1.001 || t.0 / 2.0 - isle[0] > 0.501) { bad.push(format!("{name} {goal}: triangle {f} spans islands {t:?}")); }
                // 60 triangles are too few for the bent seams: there the count wins
                if (t[1].0 - t[0].0) * (t[2].1 - t[0].1) - (t[1].1 - t[0].1) * (t[2].0 - t[0].0) <= 0.0 && !(name == "bent" && goal < 100) { bad.push(format!("{name} {goal}: uv of {f} folded {t:?}")); }
            }
            if !check(&d).ok() || d.tri.len() > goal { bad.push(format!("{name} {goal}: {:?}", check(&d))); }
        }
    }
    // one island around a bumpy ring: no triangle may end up face down in uv
    let (n, k) = (90, 40);
    let mut m = bumpy(n, k);
    m.set("uv", Dom::Corner, 2, (0..m.tri.len()).flat_map(|f| {
        let (i, j) = (f / 2 / k, f / 2 % k);
        [[(0, 0), (1, 0), (1, 1)], [(0, 0), (1, 1), (0, 1)]][f % 2].map(|(a, b)| [(i + a) as f32 / n as f32, (j + b) as f32 / k as f32])
    }).flatten().collect());
    for goal in [1400, 280, 100] {
        let (d, _) = decimate(&m, &Decimate { tris: goal, ..Default::default() }).unwrap();
        let uv = &d.attr("uv").unwrap().data;
        let folded = uv.chunks(6).filter(|t| (t[2] - t[0]) * (t[5] - t[1]) - (t[3] - t[1]) * (t[4] - t[0]) <= 0.0).count();
        if folded > 0 || d.tri.len() > goal { bad.push(format!("ring {goal}: uv of {folded} folded, {} triangles", d.tri.len())); }
    }
    for (name, m) in clean() {
        let size = { let (l, h) = m.bounds(); (h - l).max_el() };
        let (d, e) = decimate(&m, &Decimate { max_err: size * 0.002, ..Default::default() }).unwrap();
        if e > size * 0.01 || d.tri.len() >= m.tri.len() && name != "cog" || check(&d).open_edges + check(&d).nonmanifold_edges + check(&d).flipped > 0 { bad.push(format!("{name} max_err: {} -> {}, error {}; {:?}", m.tri.len(), d.tri.len(), e / size, check(&d))); }
        let lock: Vec<bool> = (0..m.pos.len()).map(|v| v % 7 == 0).collect();
        let kept: Vec<V3> = m.pos.iter().zip(&lock).filter(|x| *x.1).map(|x| *x.0).collect();
        let (d, _) = decimate(&m, &Decimate { tris: 10, lock: Some(lock), ..Default::default() }).unwrap();
        if kept.iter().any(|p| !d.pos.contains(p)) { bad.push(format!("{name}: a locked vertex moved")); }
    }
    finish(bad);
}

#[test]
fn smooth_keeps_volume_and_stays_calm() {
    let mut bad = vec![];
    for (name, m) in clean().into_iter().chain([("sheet", sheet(30, 1))]) {
        let (lo, hi) = m.bounds();
        for amount in [0.3, 0.6, 1.0] { for iters in [1, 10, 100] {
            let s = Mesh::new(smooth(&m, iters, amount, true, None).unwrap(), m.tri.clone());
            let (l, h) = s.bounds();
            let r = volume(&s) / volume(&m);
            println!("{name:8} amount {amount} x{iters}: volume {r:.4}");
            // the caps of a cog have no vertices inside: nothing there to be smooth
            if name != "cog" && (l - lo).abs().max((h - hi).abs()).max_el() > 0.12 * (hi - lo).max_el() { bad.push(format!("{name} {amount} x{iters}: bounds {l:?} {h:?} were {lo:?} {hi:?}")); }
            if name != "sheet" && !(r - 1.0).abs().lt(&0.03) { bad.push(format!("{name} {amount} x{iters}: volume x{r}")); }
        } }
    }
    finish(bad);
}

#[test]
fn bevel_is_closed_at_any_width() {
    let ngon = |n: usize, r: f32| (0..n).map(|i| { let (s, c) = (i as f32 * std::f32::consts::TAU / n as f32).sin_cos(); (c * r, s * r) }).collect::<Vec<_>>();
    let step = [(0.0, 0.0), (3.0, 0.0), (3.0, 1.0), (2.0, 1.0), (2.0, 2.0), (1.0, 2.0), (1.0, 3.0), (0.0, 3.0)];
    let mut r = Rng(11);
    let mut list = vec![("box", grid_box(1)), ("fine box", grid_box(4)), ("slab", moved(grid_box(2), |p| v3(p.x * 4.0, p.y * 2.0, p.z * 0.05))), ("steps", prism(&step, 1.0)), ("can", prism(&ngon(24, 1.0), 0.5)),
        ("triangle", prism(&ngon(3, 1.0), 0.4)), ("cog", clean().pop().unwrap().1), ("boxes", Mesh::concat(&[&grid_box(1), &moved(grid_box(2), |p| p * 0.6 + v3(3.0, 0.0, 0.0))]).unwrap()), ("tiny", moved(prism(&step, 1.0), |p| p * 1e-3))];
    for _ in 0..12 { let p: Vec<V3> = (0..8 + r.n(20)).map(|_| r.p()).collect(); list.push(("rock", hull(&p, 0).unwrap())); }
    for _ in 0..8 {
        let n = 5 + r.n(9);
        let p: Vec<(f32, f32)> = ngon(n, 1.0).iter().map(|p| { let k = 0.35 + 0.65 * r.f(); (p.0 * k, p.1 * k) }).collect();
        list.push(("star", prism(&p, 0.2 + r.f())));
    }
    let mut bad = vec![];
    for (i, (name, m)) in list.iter().enumerate() {
        let size = { let (l, h) = m.bounds(); (h - l).max_el() };
        if !check(m).ok() { bad.push(format!("{name} {i}: the test mesh itself {:?}", check(m))); continue; }
        for width in [0.002, 0.03, 0.15, 0.6, 5.0] { for seg in [1, 4] {
            let b = bevel(m, width * size, seg, 30.0).unwrap();
            let h = check(&b);
            let v = volume(&b) / volume(m);
            if !h.ok() || pinched(&b) > 0 || h.components != check(m).components || !(0.2..1.6).contains(&v) { bad.push(format!("{name} {i} width {width} x{seg}: volume x{v:.3} {h:?}")); }
            if b.tri.len() == m.tri.len() { bad.push(format!("{name} {i} width {width} x{seg}: nothing was rounded")); }
        } }
    }
    finish(bad);
}

#[test]
fn hull_holds_every_point() {
    let mut bad = vec![];
    let mut r = Rng(3);
    for i in 0..400 {
        let n = 4 + r.n(300);
        let (scale, at) = ([1.0, 1e-3, 1e3, 1.0][i / 8 % 4], if i % 5 == 0 { v3(50.0, -20.0, 7.0) } else { V3::default() });
        let p: Vec<V3> = (0..n).map(|_| {
            let q = r.p();
            let q = match i % 8 {
                0 => q,
                1 => q.norm(),
                // lattice: many points on one plane and one line
                2 => v3((q.x * 4.0).round(), (q.y * 4.0).round(), (q.z * 4.0).round()),
                3 => { let a = (r.n(16) as f32) * std::f32::consts::TAU / 16.0; v3(a.cos(), a.sin(), r.n(2) as f32) }
                4 => v3(q.x, q.y, q.z * 1e-3),
                5 => v3(q.x, q.y * 1e-2, q.z * 1e-2),
                6 => { let k = r.n(3); let mut q = q; q = match k { 0 => v3(0.5, q.y, q.z), 1 => v3(q.x, 0.5, q.z), _ => v3(q.x, q.y, 0.5) }; q }
                _ => q * r.f() * r.f(),
            };
            q * scale + at
        }).collect();
        for cap in [0, 12] {
            let h = match hull(&p, cap) { Ok(h) => h, Err(e) => { if e.0.contains("thickness") && n < 12 { continue; } bad.push(format!("{i}: {n} points: {}", e.0)); continue; } };
            let c = check(&h);
            let size = { let (l, u) = h.bounds(); (u - l).max_el() };
            let out = if cap > 0 { 0.0 } else { (0..h.tri.len()).map(|f| outside(h.corners(f), &p)).fold(0.0, f32::max) };
            if !c.ok() || c.components != 1 || out > 2e-5 * size || cap > 0 && h.pos.len() > cap || h.pos.iter().any(|v| !p.contains(v)) { bad.push(format!("{i} (kind {}) cap {cap}: {n} points, {out:e} of {size} outside, {c:?}", i % 8)); }
        }
    }
    finish(bad);
}

#[test]
fn weld_split_orient_round_trips() {
    let mut r = Rng(8);
    for (name, m) in clean().into_iter().chain(rough()) {
        let size = { let (l, h) = m.bounds(); (h - l).max_el() };
        for eps in [0.0, size * 1e-4, size * 0.05] {
            let a = weld(&m, eps).unwrap();
            assert_eq!(weld(&a, eps).unwrap(), a, "{name} {eps}");
        }
        let mut s = m.clone();
        s.set("n", Dom::Corner, 3, normals(&m, 40.0, None).unwrap());
        let t = split_verts(&s, &["n"]).unwrap();
        assert_eq!(t.tri.len(), m.tri.len(), "{name}");
        assert!((0..m.tri.len()).all(|f| t.corners(f) == m.corners(f)), "{name}");
        assert_eq!(split_verts(&t, &["n"]).unwrap(), t, "{name}");
        if check(&m).ok() {
            let mut o = m.clone();
            for t in &mut o.tri { if r.n(2) == 0 { t.swap(1, 2); } }
            orient(&mut o).unwrap();
            assert!(check(&o).ok() && (volume(&o) / volume(&m) - 1.0).abs() < 1e-3, "{name}");
        }
    }
}

#[test]
fn thread_count_changes_nothing() {
    let run = |n| {
        par::set_threads(n);
        let mut out = vec![];
        for m in [bumpy(200, 140), sheet(60, 4), soup(400, 3000, 6), clean().pop().unwrap().1] {
            let mut d = decimate(&m, &Decimate { tris: m.tri.len() / 9, ..Default::default() }).unwrap().0;
            d.set("normal", Dom::Corner, 3, normals(&d, 50.0, None).unwrap());
            d.set("uv", Dom::Corner, 2, (0..d.tri.len()).flat_map(|f| d.corners(f)).flat_map(|p| [p.x, p.y + p.z]).collect());
            d.set("tangent", Dom::Corner, 4, tangents(&d).unwrap());
            let p = smooth(&m, 5, 0.7, true, None).unwrap();
            out.push((d, bevel(&m, 0.01, 2, 40.0).unwrap(), p, weld(&m, 0.01).unwrap(), hull(&m.pos, 30).unwrap(), check(&m)));
        }
        out
    };
    let same = run(1) == run(16);
    par::set_threads(0);
    assert!(same);
}

#[test]
fn garbage_never_panics() {
    let mut r = Rng(77);
    for i in 0..250 {
        let mut m = match i % 5 { 0 => soup(1 + r.n(12), r.n(60), i), 1 => grid_box(1 + r.n(3)), 2 => sheet(1 + r.n(5), i), 3 => torus(3 + r.n(5), 3 + r.n(4)), _ => prism(&[(0.0, 0.0), (1.0, 0.0), (0.3, 0.3), (0.0, 1.0)], 1.0) };
        let s = [1.0, 1e-3, 1e-12, 1e-25, 1e6, 1e15, 1e30][r.n(7)];
        for p in &mut m.pos { *p *= s; }
        for _ in 0..r.n(6) {
            if m.tri.is_empty() { break; }
            let (f, k, v) = (r.n(m.tri.len()), r.n(3), r.n(m.pos.len()));
            match r.n(5) { 0 => m.tri[f][k] = v as u32, 1 => m.tri[f].swap(0, 1), 2 => { m.tri.swap_remove(f); } 3 => { let t = m.tri[f]; m.tri.push(t); } _ => { let w = r.n(m.pos.len()); m.pos[v] = m.pos[w]; } }
        }
        m.set("uv", Dom::Corner, 2, (0..m.tri.len() * 6).map(|_| [0.0, 1.0, r.f(), f32::NAN][r.n(if i % 7 == 0 { 4 } else { 3 })]).collect());
        m.set("normal", Dom::Corner, 3, (0..m.tri.len() * 9).map(|_| r.f() - 0.5).collect());
        let nt = m.tri.len();
        let _ = check(&m);
        for t in [1, nt / 2, nt] { if let Ok((d, _)) = decimate(&m, &Decimate { tris: t, keep_attrs: if i % 3 == 0 { vec![("uv".into(), 0.5)] } else { vec![] }, ..Default::default() }) { d.check().unwrap(); } }
        for (w, a) in [(0.1, 30.0), (10.0, 1.0)] { if let Ok(b) = bevel(&m, w * s, 1 + r.n(5) as u32, a) { b.check().unwrap(); } }
        for f in [weld(&m, s * 0.1), split_verts(&m, &["uv", "normal"]), hull(&m.pos, 0)] { if let Ok(b) = f { b.check().unwrap(); } }
        let _ = (tangents(&m), normals(&m, 30.0, Some("uv")), components(&m), smooth(&m, 3, 1.0, true, None), distance(&m, &grid_box(1)), orient(&mut m));
    }
    let empty = Mesh::default();
    let _ = (check(&empty), decimate(&empty, &Decimate { tris: 5, ..Default::default() }), bevel(&empty, 0.1, 1, 30.0), weld(&empty, 0.1), normals(&empty, 30.0, None), distance(&empty, &empty), smooth(&empty, 3, 0.5, true, None), tangents(&empty));
    assert!(catmull_clark(&[], &[], &[], u32::MAX).is_err());
}
