//! Catmull-Clark subdivision with semi-sharp creases (DeRose 1998), and volume-keeping smoothing (Taubin 1995).
use crate::topo::NONE;
use base::{bail, par, Mesh, Res, V3};
use std::collections::HashMap;

/// Catmull-Clark subdivision. Faces are quads, or triangles with `u32::MAX` as fourth index; creases are (vertex, vertex,
/// sharpness in levels, large = sharp for ever). Open and non-manifold edges stay sharp. Old vertices keep their numbers.
pub fn catmull_clark(pos: &[V3], faces: &[[u32; 4]], creases: &[(u32, u32, f32)], levels: u32) -> Res<(Vec<V3>, Vec<[u32; 4]>)> {
    let nv = pos.len() as u32;
    for (i, f) in faces.iter().enumerate() {
        let k = if f[3] == NONE { 3 } else { 4 };
        if f[..k].iter().any(|&v| v >= nv) { bail!("face {i} points past the {nv} vertices: {f:?}"); }
        if (0..k).any(|a| (0..a).any(|b| f[a] == f[b])) { bail!("face {i} uses a vertex twice: {f:?}; a triangle has 4294967295 as fourth index"); }
    }
    if let Some(i) = pos.iter().position(|p| !p.finite()) { bail!("vertex {i} is not finite: {:?}", pos[i]); }
    if levels > 12 || (faces.len() as u64).saturating_mul(4u64.saturating_pow(levels)) > 1 << 26 { bail!("{levels} levels would make {} x 4^{levels} faces; at most 12 levels and 67 million faces", faces.len()); }
    let mut sharp: HashMap<(u32, u32), f32> = HashMap::new();
    for &(a, b, s) in creases {
        if a >= nv || b >= nv || !(s >= 0.0) { bail!("crease ({a}, {b}, {s}): needs two of the {nv} vertices and a sharpness of 0 or more"); }
        sharp.insert((a.min(b), a.max(b)), s);
    }
    if !sharp.is_empty() {
        let mut has = std::collections::HashSet::new();
        for f in faces { let k = if f[3] == NONE { 3 } else { 4 }; for i in 0..k { let (a, b) = (f[i], f[(i + 1) % k]); has.insert((a.min(b), a.max(b))); } }
        if let Some((a, b)) = sharp.keys().filter(|e| !has.contains(e)).min() { bail!("crease ({a}, {b}) is not an edge of any face"); }
    }
    let (mut pos, mut faces) = (pos.to_vec(), faces.to_vec());
    for _ in 0..levels { (pos, faces, sharp) = level(&pos, &faces, &sharp); }
    Ok((pos, faces))
}

type Level = (Vec<V3>, Vec<[u32; 4]>, HashMap<(u32, u32), f32>);
fn level(pos: &[V3], faces: &[[u32; 4]], sharp: &HashMap<(u32, u32), f32>) -> Level {
    let nv = pos.len();
    let sides = |f: &[u32; 4]| if f[3] == NONE { 3 } else { 4 };
    let mid = par::fill(faces.len(), 4096, |i| { let k = sides(&faces[i]); faces[i][..k].iter().fold(V3::default(), |a, &v| a + pos[v as usize]) / k as f32 });
    // every face side as (edge, face, side), so equal edges end up together
    let mut side: Vec<(u64, u32)> = Vec::with_capacity(faces.len() * 4);
    for (i, f) in faces.iter().enumerate() {
        for k in 0..sides(f) { let (a, b) = (f[k], f[(k + 1) % sides(f)]); side.push(((a.min(b) as u64) << 32 | a.max(b) as u64, (i * 4 + k) as u32)); }
    }
    side.sort_unstable();
    let mut of = vec![0u32; faces.len() * 4];
    let mut out = vec![V3::default(); nv];
    let (mut next, mut child) = (HashMap::new(), vec![]);
    // per vertex: sum of edge middles, edges, sum over creases of the far end, creases, their sharpness
    let mut acc = vec![(V3::default(), 0u32, V3::default(), 0u32, 0f32); nv];
    for g in side.chunk_by(|x, y| x.0 == y.0) {
        let (a, b) = ((g[0].0 >> 32) as u32, g[0].0 as u32);
        let e = (nv + child.len()) as u32;
        for s in g { of[s.1 as usize] = e; }
        let (pa, pb) = (pos[a as usize], pos[b as usize]);
        let s = if g.len() != 2 { f32::INFINITY } else { sharp.get(&(a, b)).copied().unwrap_or(0.0) };
        let half = (pa + pb) * 0.5;
        child.push(if s >= 1.0 { half } else { let soft = (pa + pb + mid[g[0].1 as usize / 4] + mid[g[1].1 as usize / 4]) * 0.25; soft.lerp(half, s) });
        for (v, far) in [(a, pb), (b, pa)] {
            let x = &mut acc[v as usize];
            x.0 += half;
            x.1 += 1;
            if s > 0.0 { x.2 += far; x.3 += 1; x.4 += s.min(1e6); }
        }
        if s > 1.0 { for v in [a, b] { next.insert((v, e), s - 1.0); } }
    }
    let mut fan = vec![(V3::default(), 0u32); nv];
    for (i, f) in faces.iter().enumerate() { for &v in &f[..sides(f)] { fan[v as usize].0 += mid[i]; fan[v as usize].1 += 1; } }
    par::chunks(&mut out, 4096, |c, o| for (i, o) in o.iter_mut().enumerate() {
        let v = c * 4096 + i;
        let ((em, en, far, creases, s), (fm, fnum), p) = (acc[v], fan[v], pos[v]);
        *o = p;
        if fnum == 0 { continue; }
        let n = en as f32;
        let soft = (fm / fnum as f32 + em / n * 2.0 + p * (n - 3.0)) / n;
        *o = match creases { 0 | 1 => soft, 2 => soft.lerp((p * 6.0 + far) / 8.0, (s / 2.0).min(1.0)), k => soft.lerp(p, (s / k as f32).min(1.0)) };
    });
    let base = (nv + child.len()) as u32;
    let mut quads = Vec::with_capacity(faces.len() * 4);
    for (i, f) in faces.iter().enumerate() {
        let k = sides(f);
        for j in 0..k { quads.push([f[j], of[i * 4 + j], base + i as u32, of[i * 4 + (j + k - 1) % k]]); }
    }
    out.extend(child);
    out.extend(mid);
    (out, quads, next)
}

/// Moves every vertex towards the middle of its neighbours, `amount` (0..1) of the way, `iters` times; returns the new positions.
/// `keep_volume` pushes back out after each step so the form does not shrink; closed pieces keep their volume to rounding. Open
/// edges only slide along themselves. `mask` (one factor 0..1 per vertex) scales the move.
pub fn smooth(m: &Mesh, iters: u32, amount: f32, keep_volume: bool, mask: Option<&[f32]>) -> Res<Vec<V3>> {
    m.check()?;
    if !(0.0..=1.0).contains(&amount) { bail!("smooth: amount is {amount}; give 0 to 1"); }
    if let Some(k) = mask {
        if k.len() != m.pos.len() { bail!("smooth: mask has {} values, the mesh has {} vertices", k.len(), m.pos.len()); }
        if let Some(i) = k.iter().position(|x| !(0.0..=1.0).contains(x)) { bail!("smooth: mask of vertex {i} is {}; give 0 to 1", k[i]); }
    }
    if iters > 10000 { bail!("smooth: {iters} steps; give at most 10000"); }
    let nv = m.pos.len();
    let mut pairs = vec![];
    let mut rim = vec![false; nv];
    crate::topo::edges(&m.tri, nv, |a, b, g| { let open = g.len() == 1; if open { rim[a as usize] = true; rim[b as usize] = true; } pairs.push((a, b, open)); });
    let mut start = vec![0u32; nv + 2];
    let on = |v: u32, open: bool| open || !rim[v as usize];
    for &(a, b, o) in &pairs { for v in [a, b] { if on(v, o) { start[v as usize + 2] += 1; } } }
    for i in 2..start.len() { start[i] += start[i - 1]; }
    let mut near = vec![0u32; start[nv + 1] as usize];
    for &(a, b, o) in &pairs { for (v, w) in [(a, b), (b, a)] { if on(v, o) { let s = &mut start[v as usize + 1]; near[*s as usize] = w; *s += 1; } } }
    drop(pairs);
    let mut p = m.pos.clone();
    let step = |p: &[V3], k: f32| par::fill(nv, 4096, |v| {
        let n = &near[start[v] as usize..start[v + 1] as usize];
        if n.is_empty() { return p[v]; }
        let mid = n.iter().fold(V3::default(), |a, &w| a + p[w as usize]) / n.len() as f32;
        p[v] + (mid - p[v]) * (k * mask.map_or(1.0, |m| m[v]))
    });
    if !keep_volume {
        for _ in 0..iters { p = step(&p, amount); }
        return Ok(p);
    }
    // pushing out again multiplies zigzags for amounts above 0.7: those go in two halves
    let (iters, amount) = if amount > 0.6 { (iters * 2, amount * 0.5) } else { (iters, amount) };
    let full = Volume::new(m);
    for _ in 0..iters {
        // pass band 0.1: features longer than about ten edges keep their size
        p = step(&step(&p, amount), -amount / (1.0 - 0.1 * amount));
        full.restore(m, &mut p, mask);
    }
    Ok(p)
}

/// the volumes of the closed pieces of a mesh
struct Volume {
    /// per vertex; NONE where the piece is open or no triangle is
    piece: Vec<u32>,
    was: Vec<f64>,
}
impl Volume {
    fn new(m: &Mesh) -> Volume {
        let (of, n) = crate::topo::pieces(&m.tri, m.pos.len());
        let (mut open, t) = (vec![false; n], m.tri.as_flattened());
        crate::topo::edges(&m.tri, m.pos.len(), |_, _, g| {
            if !matches!(*g, [(_, x), (_, y)] if t[x as usize] != t[y as usize]) { open[of[g[0].1 as usize / 3] as usize] = true; }
        });
        let mut piece = vec![NONE; m.pos.len()];
        for (t, &k) in m.tri.iter().zip(&of) { if !open[k as usize] { for v in t { piece[*v as usize] = k; } } }
        let mut o = Volume { piece, was: vec![0.0; n] };
        o.was = o.measure(m, &m.pos).0;
        o
    }
    /// volume of each piece, and for each vertex how the volume grows when it moves
    fn measure(&self, m: &Mesh, p: &[V3]) -> (Vec<f64>, Vec<V3>) {
        let (mut vol, mut grow, mut from) = (vec![0f64; self.was.len()], vec![V3::default(); p.len()], vec![None; self.was.len()]);
        for t in &m.tri {
            let k = self.piece[t[0] as usize] as usize;
            if k == NONE as usize { continue; }
            let [a, b, c] = t.map(|v| p[v as usize]);
            let n = (b - a).cross(c - a) / 6.0;
            // measured from a point of the piece: far from the origin f32 would lose it
            vol[k] += (a - *from[k].get_or_insert(a)).dot(n) as f64;
            for v in t { grow[*v as usize] += n; }
        }
        (vol, grow)
    }
    /// moves each closed piece in or out along its normals by one distance, so that it holds what it held at the start
    fn restore(&self, m: &Mesh, p: &mut [V3], mask: Option<&[f32]>) {
        let (vol, grow) = self.measure(m, p);
        let free = |v: usize| mask.map_or(1.0, |m| m[v]);
        let mut area = vec![0f64; vol.len()];
        for v in 0..p.len() { if self.piece[v] != NONE { area[self.piece[v] as usize] += (grow[v].len() * free(v)) as f64; } }
        for v in 0..p.len() {
            if self.piece[v] == NONE { continue; }
            let k = self.piece[v] as usize;
            let d = ((self.was[k] - vol[k]) / area[k]) as f32;
            if d.is_finite() { p[v] += grow[v].norm() * (d * free(v)); }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{check, shapes::*};
    fn cube() -> (Vec<V3>, Vec<[u32; 4]>) {
        let p = (0..8).map(|i| base::v3((i & 1) as f32 - 0.5, (i >> 1 & 1) as f32 - 0.5, (i >> 2) as f32 - 0.5)).collect();
        (p, vec![[0, 2, 3, 1], [4, 5, 7, 6], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]])
    }
    fn tris(p: Vec<V3>, q: &[[u32; 4]]) -> Mesh { Mesh::new(p, q.iter().flat_map(|q| [[q[0], q[1], q[2]], [q[0], q[2], q[3]]]).collect()) }
    #[test]
    fn known_masks_and_closed_results() {
        let (p, f) = cube();
        let (a, q) = catmull_clark(&p, &f, &[], 1).unwrap();
        assert_eq!((a.len(), q.len()), (26, 24));
        // a cube corner has valence 3: (mean face + 2 mean edge) / 3 = 0.5 * (1/3 + 2 * 2/3) / 3
        assert!((a[7].x - 0.5 * (1.0 / 3.0 + 4.0 / 3.0) / 3.0).abs() < 1e-6);
        let (a, q) = catmull_clark(&p, &f, &[], 3).unwrap();
        assert!(check(&tris(a, &q)).ok());
        // all edges sharp for ever: still a cube; sharp for two levels: between the two
        let e = |s: f32| [(0, 1), (0, 2), (0, 4), (1, 3), (1, 5), (2, 3), (2, 6), (3, 7), (4, 5), (4, 6), (5, 7), (6, 7)].map(|(a, b)| (a, b, s));
        let vol = |s: f32| { let (a, q) = catmull_clark(&p, &f, &e(s), 3).unwrap(); volume(&tris(a, &q)) };
        let v = [vol(0.0), vol(0.5), vol(1.5), vol(2.0), vol(99.0)];
        assert!(v.windows(2).all(|w| w[0] < w[1]) && (v[4] - 1.0).abs() < 1e-5, "{v:?}");
        // a triangle face, an open sheet, and bad input
        let (a, q) = catmull_clark(&p[..3], &[[0, 1, 2, NONE]], &[], 2).unwrap();
        assert!(q.len() == 12 && a.iter().all(|p| p.z == -0.5));
        assert!(catmull_clark(&p, &[[0, 1, 2, 9]], &[], 1).is_err());
        assert!(catmull_clark(&p, &f, &[], 40).is_err());
    }
    #[test]
    fn smoothing_keeps_volume() {
        let m = bumpy(160, 60);
        let v = volume(&m);
        let mut s = m.clone();
        s.pos = smooth(&m, 10, 0.6, true, None).unwrap();
        assert!((volume(&s) / v - 1.0).abs() < 0.01, "{}", volume(&s) / v);
        s.pos = smooth(&m, 10, 0.6, false, Some(&vec![0.0; m.pos.len()])).unwrap();
        assert_eq!(s.pos, m.pos);
        assert!(smooth(&m, 1, 0.5, false, Some(&[1.0])).is_err());
    }
}
