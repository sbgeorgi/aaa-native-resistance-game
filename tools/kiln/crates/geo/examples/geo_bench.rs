//! cargo run --release --example geo_bench -p geo              timings and decimation error
//! ... bench -p geo -- obj high.obj                        writes the 300k test mesh, to reduce with another tool
//! ... bench -p geo -- compare low.obj                     measures that tool's result against it
use base::{v3, Dom, Mesh, V3};
use geo::*;
use std::time::Instant;
#[path = "../src/shapes.rs"]
#[allow(dead_code)]
mod shapes;

fn best<T>(n: usize, f: impl Fn() -> T) -> (f64, T) {
    let mut b = f64::INFINITY;
    let mut out = None;
    for _ in 0..n { let t = Instant::now(); let r = f(); b = b.min(t.elapsed().as_secs_f64() * 1e3); out = Some(r); }
    (b, out.unwrap())
}
/// both ways, plus how far low triangles turn from the surface they lie on
fn error(name: &str, high: &Mesh, low: &Mesh) {
    let mut up = vec![V3::default(); high.pos.len()];
    for f in 0..high.tri.len() { for v in high.tri[f] { up[v as usize] += high.cross(f); } }
    let ((a, am), (b, bm)) = (distance(high, low).unwrap(), distance(low, high).unwrap());
    let mut turn: Vec<f32> = (0..low.tri.len()).map(|f| {
        let c = low.corners(f);
        let mid = (c[0] + c[1] + c[2]) / 3.0;
        let i = (0..high.pos.len()).step_by(7).min_by(|&i, &j| (high.pos[i] - mid).len2().total_cmp(&(high.pos[j] - mid).len2())).unwrap();
        low.cross(f).norm().dot(up[i].norm()).clamp(-1.0, 1.0).acos().to_degrees()
    }).collect();
    turn.sort_by(f32::total_cmp);
    let h = check(low);
    println!("  {name:<18}{:>7} tris  rms {:.3}  max {:.2} e-3   turn 50% {:.1} 99% {:.0} max {:.0} deg   {}", low.tri.len(),
        ((a * a + b * b) * 0.5).sqrt() * 1e3, am.max(bm) * 1e3, turn[turn.len() / 2], turn[turn.len() * 99 / 100], turn[turn.len() - 1], if h.ok() { "sound".into() } else { format!("{h:?}") });
}

/// The textbook scheme for comparison (Garland-Heckbert 1997, as most tools ship it): every triangle's plane counts the same,
/// one global queue, best position from the quadric, flip and link tests. Written for clarity, not speed.
fn textbook(m: &Mesh, goal: usize) -> Mesh {
    type Q = [f64; 10];
    let nv = m.pos.len();
    let (mut pos, mut tri) = (m.pos.clone(), m.tri.clone());
    let mut of: Vec<Vec<u32>> = vec![vec![]; nv];
    let mut q: Vec<Q> = vec![[0.0; 10]; nv];
    for (f, t) in tri.iter().enumerate() {
        let (n, p) = (m.cross(f).norm(), pos[t[0] as usize]);
        let (x, y, z) = (n.x as f64, n.y as f64, n.z as f64);
        let d = -(x * p.x as f64 + y * p.y as f64 + z * p.z as f64);
        for &v in t { of[v as usize].push(f as u32); for (a, b) in q[v as usize].iter_mut().zip([x * x, x * y, x * z, y * y, y * z, z * z, x * d, y * d, z * d, d * d]) { *a += b; } }
    }
    let solve = |a: &Q, b: &Q, m: V3| {
        let q: Q = std::array::from_fn(|i| a[i] + b[i]);
        let ev = |p: V3| { let (x, y, z) = (p.x as f64, p.y as f64, p.z as f64); q[0] * x * x + 2.0 * (q[1] * x * y + q[2] * x * z + q[4] * y * z + q[6] * x + q[7] * y + q[8] * z) + q[3] * y * y + q[5] * z * z + q[9] };
        let (c0, c1, c2) = (q[3] * q[5] - q[4] * q[4], q[2] * q[4] - q[1] * q[5], q[1] * q[4] - q[3] * q[2]);
        let det = q[0] * c0 + q[1] * c1 + q[2] * c2;
        let p = if det.abs() > 1e-8 {
            let (c3, c4, c5) = (q[0] * q[5] - q[2] * q[2], q[1] * q[2] - q[0] * q[4], q[0] * q[3] - q[1] * q[1]);
            let r = [-q[6] / det, -q[7] / det, -q[8] / det];
            v3((c0 * r[0] + c1 * r[1] + c2 * r[2]) as f32, (c1 * r[0] + c3 * r[1] + c4 * r[2]) as f32, (c2 * r[0] + c4 * r[1] + c5 * r[2]) as f32)
        } else { m };
        (ev(p).max(0.0), p)
    };
    let mut heap = std::collections::BinaryHeap::new();
    let mut ver = vec![0u32; nv];
    let near = |of: &Vec<Vec<u32>>, tri: &Vec<[u32; 3]>, v: u32| { let mut n: Vec<u32> = of[v as usize].iter().flat_map(|&f| tri[f as usize]).filter(|&w| w != v).collect(); n.sort_unstable(); n.dedup(); n };
    macro_rules! push { ($u:expr, $v:expr) => { let (u, v) = ($u, $v); let c = solve(&q[u as usize], &q[v as usize], (pos[u as usize] + pos[v as usize]) * 0.5).0; heap.push(std::cmp::Reverse((c.to_bits(), u, v, ver[u as usize], ver[v as usize]))); } }
    for u in 0..nv as u32 { for v in near(&of, &tri, u) { if u < v { push!(u, v); } } }
    let mut live = tri.len();
    while live > goal {
        let Some(std::cmp::Reverse((_, u, v, a, b))) = heap.pop() else { break };
        if ver[u as usize] != a || ver[v as usize] != b { continue; }
        let (nu, nw) = (near(&of, &tri, u), near(&of, &tri, v));
        if nu.iter().filter(|w| nw.contains(w)).count() != 2 { continue; }
        let p = solve(&q[u as usize], &q[v as usize], (pos[u as usize] + pos[v as usize]) * 0.5).1;
        let flips = [(u, v), (v, u)].iter().any(|&(u, v)| of[u as usize].iter().any(|&f| {
            let t = tri[f as usize];
            if t.contains(&v) { return false; }
            let (c, d) = (t.map(|i| pos[i as usize]), t.map(|i| if i == u { p } else { pos[i as usize] }));
            (c[1] - c[0]).cross(c[2] - c[0]).dot((d[1] - d[0]).cross(d[2] - d[0])) <= 0.0
        }));
        if flips { continue; }
        for f in std::mem::take(&mut of[v as usize]) {
            if tri[f as usize].contains(&u) { for w in tri[f as usize] { of[w as usize].retain(|&g| g != f); } tri[f as usize] = [u32::MAX; 3]; live -= 1; }
            else { for w in &mut tri[f as usize] { if *w == v { *w = u; } } of[u as usize].push(f); }
        }
        pos[u as usize] = p;
        for i in 0..10 { q[u as usize][i] += q[v as usize][i]; }
        ver[u as usize] += 1;
        ver[v as usize] += 1;
        for w in near(&of, &tri, u) { push!(u, w); }
    }
    // split_verts drops the vertices nothing uses
    split_verts(&Mesh::new(pos, tri.into_iter().filter(|t| t[0] != u32::MAX).collect()), &[]).unwrap()
}

/// a high poly with uneven triangles: noise on a sphere whose vertices crowd towards the poles
fn rock(n: usize) -> Mesh {
    let mut m = shapes::grid_box(n);
    for p in &mut m.pos {
        let d = p.norm();
        let f = |k: f32, s: f32| ((d.x * k + s).sin() * (d.y * k * 1.3 - s).cos() + (d.z * k * 0.9 + 2.0 * s).sin()) / k;
        *p = d * (1.0 + 0.35 * f(3.0, 1.0) + 0.5 * f(9.0, 2.0) + 0.6 * f(31.0, 3.0) - 0.25 * f(5.0, 0.3).abs());
    }
    m
}

fn main() {
    let arg: Vec<String> = std::env::args().skip(1).collect();
    let high = shapes::bumpy(600, 250);
    let base_mb = base::sys::peak_mem() >> 20;
    if arg.len() == 2 && arg[0] == "obj" {
        let mut s: String = high.pos.iter().map(|p| format!("v {} {} {}\n", p.x, p.y, p.z)).collect();
        for t in &high.tri { s += &format!("f {} {} {}\n", t[0] + 1, t[1] + 1, t[2] + 1); }
        return std::fs::write(&arg[1], s).unwrap();
    }
    if arg.len() == 2 && arg[0] == "compare" {
        let s = std::fs::read_to_string(&arg[1]).unwrap();
        let rows = |k: &str| s.lines().filter_map(|l| l.strip_prefix(k)).map(|l| l.split_whitespace().map(|x| x.split('/').next().unwrap().parse::<f32>().unwrap()).collect::<Vec<_>>()).collect::<Vec<_>>();
        let low = Mesh::new(rows("v ").iter().map(|r| v3(r[0], r[1], r[2])).collect(), rows("f ").iter().map(|r| [0, 1, 2].map(|k| r[k] as u32 - 1)).collect());
        error("other tool", &high, &low);
        return error("kiln", &high, &decimate(&high, &Decimate { tris: low.tri.len(), ..Default::default() }).unwrap().0);
    }
    decimate(&high, &Decimate { tris: 5000, ..Default::default() }).unwrap();
    println!("peak memory: {} MB, of which the 300k mesh and the program {base_mb} MB", base::sys::peak_mem() >> 20);
    println!("decimate, error against the high mesh (both ways)");
    for (name, m, goals) in [("sculpted ring", &high, &[5000usize, 1000][..]), ("rock", &rock(158), &[5000, 1000])] {
        println!(" {name}, {} triangles", m.tri.len());
        for &tris in goals {
            let (t, (d, e)) = best(8, || decimate(m, &Decimate { tris, ..Default::default() }).unwrap());
            error("kiln", m, &d);
            println!("  {t:.0} ms, reported error {:.2} e-3", e * 1e3);
            let (t, d) = best(1, || textbook(m, tris));
            error("textbook", m, &d);
            println!("  {t:.0} ms");
        }
    }
    let row = |name: &str, t: f64| println!("{name:<44}{t:>8.1} ms");
    let mut uv = high.clone();
    uv.set("uv", Dom::Corner, 2, high.tri.as_flattened().iter().enumerate().flat_map(|(c, &v)| { let f = (c / 6) as u32; let (i, j) = (v / 250, v % 250); let wrap = |x: u32, at: u32, n: u32| if x < at { x + n } else { x }; [wrap(i, f / 250, 600) as f32 / 600.0, wrap(j, f % 250, 250) as f32 / 250.0] }).collect());
    let (t, d) = best(3, || decimate(&uv, &Decimate { tris: 5000, ..Default::default() }).unwrap().0);
    row("decimate 300k to 5k, uv follows", t);
    error("with uv seams", &high, &d);
    row("decimate 300k to 5k, uv counts as error", best(3, || decimate(&uv, &Decimate { tris: 5000, keep_attrs: vec![("uv".into(), 0.2)], ..Default::default() }).unwrap()).0);
    row("decimate 300k to 150k", best(3, || decimate(&high, &Decimate { tris: 150000, ..Default::default() }).unwrap()).0);
    row("weld 300k", best(3, || weld(&high, 1e-5).unwrap()).0);
    let (t, n) = best(3, || normals(&high, 40.0, None).unwrap());
    row("normals 300k", t);
    uv.set("normal", Dom::Corner, 3, n);
    row("tangents 300k", best(3, || tangents(&uv).unwrap()).0);
    row("split_verts 300k", best(3, || split_verts(&uv, &["uv", "normal"]).unwrap()).0);
    row("smooth 300k, 10 steps, keep volume", best(3, || smooth(&high, 10, 0.5, true, None).unwrap()).0);
    row("orient 300k", best(3, || { let mut m = high.clone(); orient(&mut m).unwrap(); m }).0);
    row("check 300k", best(3, || check(&high)).0);
    row("hull of 150k points", best(3, || hull(&high.pos, 0).unwrap()).0);
    row("hull of 150k points, 64 kept", best(3, || hull(&high.pos, 64).unwrap()).0);
    let quads: Vec<[u32; 4]> = high.tri.iter().map(|t| [t[0], t[1], t[2], u32::MAX]).take(20000).collect();
    row("catmull_clark 20k triangles, 2 levels", best(3, || catmull_clark(&high.pos, &quads, &[], 2).unwrap()).0);
    let star: Vec<(f32, f32)> = (0..400).map(|i| { let (s, c) = (i as f32 / 400.0 * std::f32::consts::TAU).sin_cos(); let r = if i % 2 == 0 { 1.0 } else { 0.9 }; (r * c, r * s) }).collect();
    row("bevel 400-point star prism, 4 segments", best(3, || bevel(&shapes::prism(&star, 0.5), 0.002, 4, 30.0).unwrap()).0);
}
