//! Checks an unwrap and a packed atlas from first principles, in f64 and without any code of the crate.
use base::*;
use std::collections::HashMap;

type P = [f64; 2];
fn sub(a: P, b: P) -> P { [a[0] - b[0], a[1] - b[1]] }
fn cross(a: P, b: P) -> f64 { a[0] * b[1] - a[1] * b[0] }
fn corners(uv: &[V2], t: usize, k: f64) -> [P; 3] { [0, 1, 2].map(|i| { let p = uv[t * 3 + i]; [p.x as f64 * k, p.y as f64 * k] }) }
/// longest edge and height of the triangle in space, and its flat shape
fn real(m: &Mesh, t: usize) -> (f64, f64, [P; 3]) {
    let p = m.tri[t].map(|i| { let p = m.pos[i as usize]; [p.x as f64, p.y as f64, p.z as f64] });
    let d = |a: [f64; 3], b: [f64; 3]| [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    let dot = |a: [f64; 3], b: [f64; 3]| a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    let (e, f, g) = (d(p[0], p[1]), d(p[0], p[2]), d(p[1], p[2]));
    let l = dot(e, e).sqrt();
    let long = l.max(dot(f, f).sqrt()).max(dot(g, g).sqrt());
    let x = dot(e, f) / l.max(1e-300);
    let y = (dot(f, f) - x * x).max(0.0).sqrt();
    (long, l * y / long.max(1e-300), [[0.0, 0.0], [l, 0.0], [x, y]])
}

/// what is wrong with an unwrap: coverage, numbering, flips, stretch, chart scale, self-overlap. Triangles thinner than 1:200 only have
/// their longest edge judged. Second result: charts, worst stretch, worst change of a needle's length.
pub fn unwrapped(m: &Mesh, uv: &[V2], id: &[u32], limit: f64) -> (Vec<String>, (usize, f64, f64)) {
    let mut bad = vec![];
    let n = id.iter().max().map_or(0, |&k| k as usize + 1);
    if uv.len() != m.tri.len() * 3 || id.len() != m.tri.len() { return (vec!["wrong lengths".into()], (n, 0.0, 0.0)); }
    let mut size = vec![(0f64, 0f64, 0usize); n];
    let (mut flips, mut worst, mut needle) = (0, 1f64, 1f64);
    for t in 0..id.len() {
        let u = corners(uv, t, 1.0);
        if !u.iter().flatten().all(|x| x.is_finite()) { bad.push(format!("triangle {t} is not finite")); break; }
        let (long, high, q) = real(m, t);
        let s = &mut size[id[t] as usize];
        *s = (s.0 + long * high * 0.5, s.1 + cross(sub(u[1], u[0]), sub(u[2], u[0])) * 0.5, s.2 + 1);
        let a = cross(sub(u[1], u[0]), sub(u[2], u[0]));
        if high > long * 0.005 && a <= 0.0 { flips += 1; continue; }
        if long <= 1e-12 { continue; }
        if high <= long * 1e-6 { continue; } // collapsed: one point is as good as any
        if high <= long * 0.005 {
            let e = (0..3).map(|i| { let (a, b) = (sub(q[(i + 1) % 3], q[i]), sub(u[(i + 1) % 3], u[i])); (a[0].hypot(a[1]), b[0].hypot(b[1])) }).max_by(|a, b| a.0.total_cmp(&b.0)).unwrap();
            needle = needle.max(e.0 / e.1.max(1e-300)).max(e.1 / e.0);
            continue;
        }
        let i = 1.0 / (q[1][0] * q[2][1]);
        let (e, f) = (sub(u[1], u[0]), sub(u[2], u[0]));
        // columns of the 2x2 map, then its singular values
        let c0 = [e[0] * q[2][1] * i, e[1] * q[2][1] * i];
        let c1 = [(f[0] * q[1][0] - e[0] * q[2][0]) * i, (f[1] * q[1][0] - e[1] * q[2][0]) * i];
        let (p, r) = (0.5 * (c0[0] + c1[1]).hypot(c0[1] - c1[0]), 0.5 * (c0[0] - c1[1]).hypot(c0[1] + c1[0]));
        worst = worst.max(p + r).max(1.0 / (p - r).max(1e-300));
    }
    if flips > 0 { bad.push(format!("{flips} flipped triangles")); }
    if worst > limit * 1.003 { bad.push(format!("stretch {worst:.4} above {limit}")); }
    if needle > limit * 1.05 { bad.push(format!("a needle's length changed {needle:.3e} times")); }
    if size.iter().any(|s| s.2 == 0) { bad.push("a chart number is unused".into()); }
    let scale = size.iter().filter(|s| s.0 > 1e-14).map(|s| (s.1.max(0.0) / s.0).sqrt()).map(|k| (k - 1.0).abs()).fold(0.0, f64::max);
    if scale > 0.01 { bad.push(format!("a chart's scale is off by {:.2}%", scale * 100.0)); }
    // self-overlap: each chart rasterised on its own, about 400 texels along
    let mut of = vec![vec![]; n];
    for (t, &c) in id.iter().enumerate() { of[c as usize].push(t); }
    let twice: usize = par::map(n, |c| {
        let hi = of[c].iter().flat_map(|&t| corners(uv, t, 1.0)).flatten().fold(0.0, f64::max);
        if of[c].len() < 2 || hi <= 0.0 { return 0; }
        let mut hit = vec![0u8; 400 * 400];
        for &t in &of[c] { raster(corners(uv, t, 400.0 / hi), 400, |i| hit[i] = hit[i].saturating_add(1)); }
        hit.iter().filter(|&&h| h > 1).count()
    }).into_iter().sum();
    if twice > 0 { bad.push(format!("{twice} samples where a chart covers itself")); }
    (bad, (n, worst, needle))
}

/// texels whose centre is inside, a hair of tolerance off every edge so that neighbours never share one
fn raster(p: [P; 3], size: usize, mut hit: impl FnMut(usize)) {
    let turn = cross(sub(p[1], p[0]), sub(p[2], p[0]));
    if turn == 0.0 { return; }
    let p = if turn < 0.0 { [p[0], p[2], p[1]] } else { p };
    let r = |k: usize| (p.iter().map(|q| q[k]).fold(f64::INFINITY, f64::min).max(0.0) as usize, (p.iter().map(|q| q[k]).fold(0.0, f64::max) as usize + 1).min(size));
    let ((x0, x1), (y0, y1)) = (r(0), r(1));
    for y in y0..y1 {
        let (mut l, mut h) = (x0 as f64, x1 as f64);
        for i in 0..3 {
            let e = sub(p[(i + 1) % 3], p[i]);
            // inside: slope * x < room
            let room = e[0] * (y as f64 + 0.5 - p[i][1]) + e[1] * p[i][0] - 2e-3 * e[0].hypot(e[1]);
            if e[1] == 0.0 { if room <= 0.0 { h = 0.0; } } else if e[1] > 0.0 { h = h.min((room / e[1] - 0.5).ceil()); } else { l = l.max((room / e[1] - 0.5).floor() + 1.0); }
        }
        for x in l as usize..h.max(0.0) as usize { hit(y * size + x); }
    }
}

/// what is wrong with an atlas made from `src`: shape and density kept, inside the square, margins, overlaps, the reported fill
pub fn packed(src: &[V2], uv: &[V2], id: &[u32], density: &[f32], size: u32, margin: u32, px_per_m: f32, fill: f32) -> Vec<String> {
    let mut bad = vec![];
    let (g, s) = (size as usize, size as f64);
    let (mut off, mut edge, mut sum, mut round) = (0f64, f64::INFINITY, 0.0, 0.0);
    let mut own = vec![u32::MAX; g * g];
    let (mut own_twice, mut others, mut covered) = (0, 0, 0usize);
    // border edges: those that occur once in their chart
    let mut seen: HashMap<(u32, [u32; 4]), (usize, usize)> = HashMap::new();
    for t in 0..id.len() {
        let (a, b) = (corners(src, t, density[id[t] as usize] as f64 * px_per_m as f64), corners(uv, t, s));
        for i in 0..3 {
            let (e, f) = (sub(a[(i + 1) % 3], a[i]), sub(b[(i + 1) % 3], b[i]));
            round += f[0].hypot(f[1]);
            off = off.max((e[0].hypot(e[1]) - f[0].hypot(f[1])).abs());
            for x in b[i] { edge = edge.min(x).min(s - x); }
            let k = [uv[t * 3 + i], uv[t * 3 + (i + 1) % 3]].map(|p| (p.x.to_bits(), p.y.to_bits()));
            let (l, h) = (k[0].min(k[1]), k[0].max(k[1]));
            seen.entry((id[t], [l.0, l.1, h.0, h.1])).or_insert((0, t * 3 + i)).0 += 1;
        }
        let area = cross(sub(b[1], b[0]), sub(b[2], b[0]));
        if area * cross(sub(a[1], a[0]), sub(a[2], a[0])) < 0.0 && area.abs() > 0.05 { bad.push(format!("triangle {t} was mirrored")); }
        sum += area.abs() * 0.5;
        raster(b, g, |i| { if own[i] == u32::MAX { covered += 1; own[i] = id[t]; } else if own[i] == id[t] { own_twice += 1; } else { others += 1; } });
    }
    if off > 0.05 { bad.push(format!("an edge is {off:.3} px off its density")); }
    if edge < margin as f64 * 0.5 - 0.02 { bad.push(format!("{edge:.3} px from the border")); }
    if others > 0 { bad.push(format!("{others} texels shared by charts")); }
    if own_twice > 0 { bad.push(format!("{own_twice} texels covered twice by one chart")); }
    let (sum, seen_fill) = (sum / s / s, covered as f64 / s / s);
    if (sum - fill as f64).abs() > 2e-3 { bad.push(format!("fill {fill} reported, {sum:.4} is there")); }
    // the raster misses centres on edges, and counting centres can be wrong by half a texel along a chart's border (a strip 3.4 wide always covers 3)
    let rim: f64 = seen.values().filter(|e| e.0 == 1).map(|&(_, h)| { let b = corners(uv, h / 3, s); let e = sub(b[(h + 1) % 3], b[h % 3]); e[0].hypot(e[1]) }).sum();
    if (seen_fill - fill as f64).abs() > 2e-3 + (0.5 * rim + 5e-3 * round) / s / s { bad.push(format!("fill {fill} reported, {seen_fill:.4} of the texels")); }
    // points every quarter pixel along the borders, compared with those of other charts nearby
    let cell = margin.max(1) as f64;
    let mut at: HashMap<(i32, i32), Vec<(P, u32)>> = HashMap::new();
    for ((c, _), (n, h)) in &seen {
        if *n > 1 { continue; }
        let b = corners(uv, h / 3, s);
        let (a, e) = (b[h % 3], sub(b[(h + 1) % 3], b[h % 3]));
        let steps = (e[0].hypot(e[1]) * 4.0).ceil().max(1.0) as usize;
        for i in 0..=steps { let t = i as f64 / steps as f64; let p = [a[0] + e[0] * t, a[1] + e[1] * t]; at.entry(((p[0] / cell) as i32, (p[1] / cell) as i32)).or_default().push((p, *c)); }
    }
    let mut near = f64::INFINITY;
    for (k, v) in &at { for dx in -1..=1 { for dy in -1..=1 {
        let Some(w) = at.get(&(k.0 + dx, k.1 + dy)) else { continue };
        for (p, a) in v { for (q, b) in w { if a != b { let d = sub(*p, *q); near = near.min(d[0].hypot(d[1])); } } }
    } } }
    if near < margin as f64 - 0.02 { bad.push(format!("charts only {near:.3} px apart")); }
    bad
}
