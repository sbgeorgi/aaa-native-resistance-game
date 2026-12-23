//! Which triangles are neighbours, by position (a mesh split for normals or old uvs still counts as connected), and flat triangle geometry.
use crate::AbsMax;
use base::*;
use std::collections::HashMap;

pub const NONE: u32 = u32::MAX;
#[inline] pub fn next(h: usize) -> usize { if h % 3 == 2 { h - 2 } else { h + 1 } }

/// Vertices at one place get one id (the lowest index). One place is what rounding does to a coordinate, or up to a millionth of the mesh
/// where every edge is much longer than that. Vertices no triangle uses do not count.
pub fn weld(m: &Mesh) -> Vec<u32> {
    // per vertex the shortest edge that is more than rounding; NaN = unused
    let mut short = vec![f32::NAN; m.pos.len()];
    let (mut lo, mut hi) = (V3::splat(f32::INFINITY), V3::splat(f32::NEG_INFINITY));
    let round = |i: usize| m.pos[i].abs_max() * 1e-6;
    for t in &m.tri { for k in 0..3 {
        let (a, b) = (t[k] as usize, t[(k + 1) % 3] as usize);
        let l = (m.pos[b] - m.pos[a]).len();
        (lo, hi) = (lo.min(m.pos[a]), hi.max(m.pos[a]));
        let l = if l > round(a).max(round(b)) { l } else { f32::INFINITY };
        for v in [a, b] { short[v] = short[v].min(l); }
    } }
    let most = (hi - lo).len() * 1e-6;
    // reach per vertex as a power of two; each size has its own grid, or a finely cut part would share one cell
    let reach: Vec<Option<i32>> = (0..m.pos.len()).map(|i| (!short[i].is_nan()).then(|| (short[i] * 0.1).min(most).max(round(i)).max(1e-30).log2().floor() as i32)).collect();
    let mut sizes: Vec<i32> = reach.iter().flatten().copied().collect();
    sizes.sort_unstable();
    sizes.dedup();
    let mut at: HashMap<(i32, [i64; 3]), Vec<u32>> = HashMap::with_capacity(m.pos.len());
    let mut id: Vec<u32> = (0..m.pos.len() as u32).collect();
    for (i, p) in m.pos.iter().enumerate() {
        let Some(own) = reach[i] else { continue };
        let mut hit = i as u32;
        for &s in &sizes {
            let (cell, eps) = (2f64.powi(s + 3), 2f64.powi(s.min(own)));
            let key = |d: f64| [p.x, p.y, p.z].map(|x| ((x as f64 + d) / cell).floor() as i64);
            let (l, h) = (key(-eps), key(eps));
            for x in l[0]..=h[0] { for y in l[1]..=h[1] { for z in l[2]..=h[2] {
                if let Some(v) = at.get(&(s, [x, y, z])) { for &j in v { if j < hit && (m.pos[j as usize] - *p).len() as f64 <= eps { hit = j; } } }
            } } }
        }
        if hit == i as u32 {
            let cell = 2f64.powi(own + 3);
            at.entry((own, [p.x, p.y, p.z].map(|x| (x as f64 / cell).floor() as i64))).or_default().push(hit);
        }
        id[i] = hit;
    }
    id
}

/// unit normal of a triangle of any size
pub fn normal(p: [V3; 3]) -> V3 {
    let (e, f) = (p[1] - p[0], p[2] - p[0]);
    let k = 1.0 / e.abs_max().max(f.abs_max()).max(1e-30);
    (e * k).cross(f * k).norm()
}

/// for each halfedge (corner c to the next corner) the opposite halfedge, or NONE at a border.
/// Where more than two triangles meet, the pairs with the flattest angle join. Triangles with a repeated vertex have no neighbours.
pub fn twins(m: &Mesh, vert: &[u32], n: &[V3]) -> Vec<u32> {
    let id = |h: usize| vert[m.tri[h / 3][h % 3] as usize];
    let collapsed = |t: usize| id(t * 3) == id(t * 3 + 1) || id(t * 3 + 1) == id(t * 3 + 2) || id(t * 3) == id(t * 3 + 2);
    let mut e: Vec<(u64, u32)> = (0..m.tri.len() * 3).filter(|h| !collapsed(h / 3)).map(|h| {
        let (a, b) = (id(h), id(next(h)));
        ((a.min(b) as u64) << 32 | a.max(b) as u64, h as u32)
    }).collect();
    e.sort_unstable();
    let mut twin = vec![NONE; m.tri.len() * 3];
    for g in e.chunk_by(|a, b| a.0 == b.0) {
        let mut pairs = vec![];
        // shortcut: only the first 16 triangles on one edge are considered, enough for any real mesh
        for (i, a) in g.iter().take(16).enumerate() { for b in g.iter().take(16).skip(i + 1) {
            if id(a.1 as usize) != id(b.1 as usize) { pairs.push((-n[a.1 as usize / 3].dot(n[b.1 as usize / 3]), a.1, b.1)); }
        } }
        pairs.sort_by(|a, b| a.0.total_cmp(&b.0).then((a.1, a.2).cmp(&(b.1, b.2))));
        for (_, a, b) in pairs { if twin[a as usize] == NONE && twin[b as usize] == NONE { twin[a as usize] = b; twin[b as usize] = a; } }
    }
    twin
}

/// the triangle laid flat: corner 0 at the origin, corner 1 on +x, counter-clockwise
pub fn flat(p: [V3; 3]) -> [V2; 3] {
    let (e, f) = (p[1] - p[0], p[2] - p[0]);
    let l = e.len();
    if l < 1e-20 { return [v2(0.0, 0.0), v2(0.0, 0.0), v2(f.len(), 0.0)]; }
    [v2(0.0, 0.0), v2(l, 0.0), v2(f.dot(e / l), (e / l).cross(f).len())]
}
pub fn area(q: &[V2; 3]) -> f32 { (q[1] - q[0]).cross(q[2] - q[0]) * 0.5 }
/// thinner than 1:200: its angles are noise, only its edges count for stretch
pub fn needle(q: &[V2; 3]) -> bool {
    let l2 = (q[1] - q[0]).len2().max((q[2] - q[0]).len2()).max((q[2] - q[1]).len2());
    !(area(q) * 2.0 > l2 * 0.005)
}
/// singular values (largest, smallest; the smallest is negative when mirrored) of the map from the flat triangle q to u
pub fn sigma(q: &[V2; 3], u: &[V2; 3]) -> (f32, f32) {
    let (q1, q2, u1, u2) = (q[1] - q[0], q[2] - q[0], u[1] - u[0], u[2] - u[0]);
    let i = 1.0 / q1.cross(q2);
    let (a, b) = ((u1.x * q2.y - u2.x * q1.y) * i, (u2.x * q1.x - u1.x * q2.x) * i);
    let (c, d) = ((u1.y * q2.y - u2.y * q1.y) * i, (u2.y * q1.x - u1.y * q2.x) * i);
    let (p, r) = (0.5 * v2(a + d, c - b).len(), 0.5 * v2(a - d, c + b).len());
    let s = if a * d - b * c < 0.0 { -1.0 } else { 1.0 };
    (p + r, (p - r).abs() * s)
}

/// The most a triangle lengthens and shortens from q to u: at scale k its stretch is max(.0 * k, .1 / k). Infinite when mirrored.
/// A needle has the worst change of its edge lengths instead: its height may vanish next to a neighbour that gave way, its length may not.
pub fn strain(q: &[V2; 3], u: &[V2; 3]) -> (f32, f32) {
    if !needle(q) {
        let (a, b) = sigma(q, u);
        return (a, if b > 0.0 { 1.0 / b } else { f32::INFINITY });
    }
    if area(u) < 0.0 && !needle(&[u[1], u[0], u[2]]) { return (f32::INFINITY, f32::INFINITY); }
    let len = |p: &[V2; 3]| [0, 1, 2].map(|i| (p[(i + 1) % 3] - p[i]).len());
    let (a, b) = (len(q), len(u));
    let long = a[0].max(a[1]).max(a[2]);
    // edges near the rounding of the positions say nothing
    (0..3).filter(|&i| a[i] > long * 1e-3).fold((0.0, 0.0), |s, i| (s.0.max(b[i] / a[i]), s.1.max(a[i] / b[i])))
}

/// smallest rectangle around the points: the turn (cos, sin) that makes it axis-aligned, then its width and height
pub fn min_rect(p: &[V2]) -> (V2, f32, f32) { rect(&hull(p.to_vec())) }
/// convex outline, counter-clockwise
pub fn hull(mut s: Vec<V2>) -> Vec<V2> {
    s.sort_by(|a, b| a.x.total_cmp(&b.x).then(a.y.total_cmp(&b.y)));
    s.dedup();
    let mut hull: Vec<V2> = vec![];
    for pass in 0..2 {
        let base = hull.len();
        for &q in s.iter() {
            while hull.len() >= base + 2 && (hull[hull.len() - 1] - hull[hull.len() - 2]).cross(q - hull[hull.len() - 1]) <= 0.0 { hull.pop(); }
            hull.push(q);
        }
        hull.pop();
        if pass == 0 { s.reverse(); }
    }
    hull
}
/// `min_rect` of a convex outline
pub fn rect(hull: &[V2]) -> (V2, f32, f32) {
    let n = hull.len();
    let size = |d: V2| {
        let (l, h) = hull.iter().fold((V2::splat(f32::INFINITY), V2::splat(f32::NEG_INFINITY)), |s, &q| { let r = turn(q, d); (s.0.min(r), s.1.max(r)) });
        h - l
    };
    let mut best = (v2(1.0, 0.0), if n == 0 { V2::default() } else { size(v2(1.0, 0.0)) });
    // one side lies on an edge; the corners that touch the other three move around with it: [right, top, left]
    let mut far = [1, 1, 1];
    for i in 0..n {
        let e = hull[(i + 1) % n] - hull[i];
        let d = v2(e.x, -e.y).norm();
        if d.len2() < 0.5 { continue; }
        let x = |j: usize| turn(hull[j % n], d);
        let up = [|p: V2| p.x, |p: V2| p.y, |p: V2| -p.x];
        for k in 0..3 {
            far[k] = far[k].max(if k == 0 { i + 1 } else { far[k - 1] });
            while far[k] < i + n && up[k](x(far[k] + 1)) >= up[k](x(far[k])) { far[k] += 1; }
        }
        let s = v2(x(far[0]).x - x(far[2]).x, x(far[1]).y - x(i).y);
        if s.x * s.y < best.1.x * best.1.y * 0.9999 { best = (d, s); }
    }
    (best.0, best.1.x, best.1.y)
}
/// p rotated by the angle whose (cos, sin) is d
#[inline] pub fn turn(p: V2, d: V2) -> V2 { v2(p.x * d.x - p.y * d.y, p.x * d.y + p.y * d.x) }

/// separating axis test; triangles that only touch, or dig in less than eps, do not overlap
pub fn overlap(a: &[V2; 3], b: &[V2; 3], eps: f32) -> bool {
    for (s, o) in [(a, b), (b, a)] {
        for i in 0..3 {
            let e = s[(i + 1) % 3] - s[i];
            let l = e.len();
            if l < 1e-20 { return false; }
            let n = v2(e.y, -e.x) / l;
            // signed: s lies on n's negative side (counter-clockwise triangles)
            if (0..3).map(|k| (o[k] - s[i]).dot(n)).fold(f32::INFINITY, f32::min) >= -eps { return false; }
        }
    }
    true
}
