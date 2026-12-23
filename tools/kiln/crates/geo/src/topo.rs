//! Connectivity helpers and the operations that are mostly connectivity: weld, split, normals, orient, components.
use base::{bail, par, v3, Attr, Dom, Mesh, Res, V3};

pub(crate) const NONE: u32 = u32::MAX;
/// next / previous corner inside the same triangle
#[inline] pub(crate) fn nx(c: usize) -> usize { if c % 3 == 2 { c - 2 } else { c + 1 } }
#[inline] pub(crate) fn pv(c: usize) -> usize { if c % 3 == 0 { c + 2 } else { c - 1 } }

/// Half-edge c runs from corner c to corner nx(c). Calls f(a, b, half-edges as (b, c)) once per undirected edge a < b, in
/// ascending order of edge and half-edge. Edges from a vertex to itself are skipped.
pub(crate) fn edges(tri: &[[u32; 3]], nv: usize, mut f: impl FnMut(u32, u32, &[(u32, u32)])) {
    let t = tri.as_flattened();
    let mut at = vec![0u32; nv + 2];
    for c in 0..t.len() { at[t[c].min(t[nx(c)]) as usize + 2] += 1; }
    for i in 2..at.len() { at[i] += at[i - 1]; }
    let mut he = vec![(0u32, 0u32); t.len()];
    for c in 0..t.len() {
        let (a, b) = (t[c], t[nx(c)]);
        let s = &mut at[a.min(b) as usize + 1];
        he[*s as usize] = (a.max(b), c as u32);
        *s += 1;
    }
    for v in 0..nv {
        let s = &mut he[at[v] as usize..at[v + 1] as usize];
        s.sort_unstable();
        for g in s.chunk_by(|x, y| x.0 == y.0) { if g[0].0 != v as u32 { f(v as u32, g[0].0, g); } }
    }
}
/// the half-edge on the other side; NONE at a border, a non-manifold edge, or where the two triangles disagree on winding
pub(crate) fn opposite(tri: &[[u32; 3]], nv: usize) -> Vec<u32> {
    let t = tri.as_flattened();
    let mut o = vec![NONE; t.len()];
    edges(tri, nv, |_, _, g| if let [(_, x), (_, y)] = *g { if t[x as usize] != t[y as usize] { o[x as usize] = y; o[y as usize] = x; } });
    o
}
pub(crate) fn find(p: &mut [u32], mut x: u32) -> u32 {
    while p[x as usize] != x { p[x as usize] = p[p[x as usize] as usize]; x = p[x as usize]; }
    x
}
pub(crate) fn union(p: &mut [u32], a: u32, b: u32) {
    let (a, b) = (find(p, a), find(p, b));
    p[a.max(b) as usize] = a.min(b);
}
pub(crate) fn corner_attr<'a>(m: &'a Mesh, name: &str) -> Res<&'a Attr> {
    match m.attr(name) {
        Some(a) if a.dom == Dom::Corner => Ok(a),
        Some(a) => bail!("attribute {name} has one value per {:?}; this needs one per corner", a.dom),
        None => bail!("the mesh has no attribute {name}; it has: {}", m.attrs.iter().map(|a| a.name.as_str()).collect::<Vec<_>>().join(", ")),
    }
}
#[inline] pub(crate) fn at(a: &Attr, i: usize) -> &[f32] { &a.data[i * a.n..(i + 1) * a.n] }
fn gather(a: &Attr, from: impl Iterator<Item = usize>) -> Vec<f32> { from.flat_map(|i| at(a, i).iter().copied()).collect() }
/// a new mesh from old vertices `verts`, triangles `tri` (new indices) and the old face each came from; corners keep their order
pub(crate) fn take(m: &Mesh, verts: &[u32], tri: Vec<[u32; 3]>, faces: &[u32]) -> Mesh {
    let mut o = Mesh::new(verts.iter().map(|&v| m.pos[v as usize]).collect(), tri);
    for a in &m.attrs {
        let d = match a.dom {
            Dom::Vert => gather(a, verts.iter().map(|&v| v as usize)),
            Dom::Face => gather(a, faces.iter().map(|&f| f as usize)),
            Dom::Corner => gather(a, faces.iter().flat_map(|&f| (0..3).map(move |k| f as usize * 3 + k))),
        };
        o.set(&a.name, a.dom, a.n, d);
    }
    o
}

/// Merges vertices closer than `eps` metres (0 = identical positions) into the first of them and drops triangles that collapse.
/// Corner attributes stay; per-vertex uv, normal, tangent and color become per-corner where merged vertices disagree.
pub fn weld(m: &Mesh, eps: f32) -> Res<Mesh> {
    m.check()?;
    if !(eps >= 0.0 && eps.is_finite()) { bail!("weld distance is {eps}; give metres, 0 or more"); }
    // hash grid of the kept vertices; two kept ones are never closer than eps, so cells stay short
    let cell = if eps > 0.0 { eps as f64 * 1.01 } else { 1.0 };
    // where a step of the coordinate is far wider than eps only equal ones match, and their cell number would not fit
    let key = |x: f32| { let c = (x as f64 / cell).floor(); if eps > 0.0 && c.abs() < 4e15 { c as i64 } else { (x + 0.0).to_bits() as i64 } };
    let bits = (m.pos.len().max(1) * 2).next_power_of_two().trailing_zeros().max(1);
    let slot = |k: [i64; 3]| {
        let h = k.iter().fold(0u64, |h, &x| (h ^ x as u64).wrapping_mul(0x9e37_79b9_7f4a_7c15).rotate_left(29));
        (h.wrapping_mul(0x9e37_79b9_7f4a_7c15) >> (64 - bits)) as usize
    };
    let mut head = vec![NONE; 1 << bits];
    let (mut next, mut verts, mut map) = (vec![], vec![], Vec::with_capacity(m.pos.len()));
    let r: i64 = if eps > 0.0 { 1 } else { 0 };
    for (i, &p) in m.pos.iter().enumerate() {
        let k = [key(p.x), key(p.y), key(p.z)];
        let mut best = (eps as f64 * eps as f64, NONE);
        for z in -r..=r { for y in -r..=r { for x in -r..=r {
            let mut j = head[slot([k[0].wrapping_add(x), k[1].wrapping_add(y), k[2].wrapping_add(z)])];
            while j != NONE {
                // f64: squares of very small steps would vanish and merge what is not equal
                let q = m.pos[verts[j as usize] as usize];
                let d: f64 = (0..3).map(|k| (q[k] as f64 - p[k] as f64).powi(2)).sum();
                if d < best.0 || d == best.0 && j < best.1 { best = (d, j); }
                j = next[j as usize];
            }
        } } }
        if best.1 == NONE {
            let s = slot(k);
            best.1 = verts.len() as u32;
            next.push(head[s]);
            head[s] = best.1;
            verts.push(i as u32);
        }
        map.push(best.1);
    }
    let (mut tri, mut faces) = (vec![], vec![]);
    for (f, t) in m.tri.iter().enumerate() {
        let t = t.map(|i| map[i as usize]);
        if t[0] != t[1] && t[1] != t[2] && t[2] != t[0] { tri.push(t); faces.push(f as u32); }
    }
    let mut o = take(m, &verts, tri, &faces);
    for a in m.attrs.iter().filter(|a| a.dom == Dom::Vert && (a.name.starts_with("uv") || ["normal", "tangent", "color"].contains(&a.name.as_str()))) {
        if (0..m.pos.len()).any(|i| at(a, i) != at(a, verts[map[i] as usize] as usize)) {
            let d = gather(a, faces.iter().flat_map(|&f| m.tri[f as usize]).map(|v| v as usize));
            o.set(&a.name, Dom::Corner, a.n, d);
        }
    }
    Ok(o)
}

/// Groups corners that share a vertex and all values of `attrs`: (group per corner, one corner per group, by vertex order).
pub(crate) fn wedges(tri: &[[u32; 3]], nv: usize, same: impl Fn(usize, usize) -> bool) -> (Vec<u32>, Vec<u32>) {
    let t = tri.as_flattened();
    let mut start = vec![0u32; nv + 2];
    for &v in t { start[v as usize + 2] += 1; }
    for i in 2..start.len() { start[i] += start[i - 1]; }
    let mut list = vec![0u32; t.len()];
    for (c, &v) in t.iter().enumerate() { let s = &mut start[v as usize + 1]; list[*s as usize] = c as u32; *s += 1; }
    let (mut of, mut rep) = (vec![0u32; t.len()], vec![]);
    for v in 0..nv {
        let first = rep.len();
        for &c in &list[start[v] as usize..start[v + 1] as usize] {
            let w = (first..rep.len()).find(|&w| same(rep[w] as usize, c as usize)).unwrap_or_else(|| { rep.push(c); rep.len() - 1 });
            of[c as usize] = w as u32;
        }
    }
    (of, rep)
}

/// Turns the named corner attributes into vertex attributes, splitting vertices where values differ (what a GPU needs).
/// Names that are per-vertex already are fine. Vertices no triangle uses are dropped.
pub fn split_verts(m: &Mesh, names: &[&str]) -> Res<Mesh> {
    m.check()?;
    let mut list = vec![];
    for n in names { if m.attr(n).is_none_or(|a| a.dom != Dom::Vert) { list.push(corner_attr(m, n)?); } }
    let (of, rep) = wedges(&m.tri, m.pos.len(), |a, b| list.iter().all(|x| at(x, a) == at(x, b)));
    let verts: Vec<u32> = rep.iter().map(|&c| m.tri[c as usize / 3][c as usize % 3]).collect();
    let faces: Vec<u32> = (0..m.tri.len() as u32).collect();
    let mut o = take(m, &verts, of.chunks_exact(3).map(|t| [t[0], t[1], t[2]]).collect(), &faces);
    for a in list { o.set(&a.name, Dom::Vert, a.n, gather(a, rep.iter().map(|&c| c as usize))); }
    Ok(o)
}

#[inline] pub(crate) fn angle(a: V3, b: V3) -> f32 { a.cross(b).len().atan2(a.dot(b)) }

/// What the faces round a point count for in its normal.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Weigh {
    /// area times corner angle
    Both,
    /// corner angle alone, as most modellers do: a large face counts no more than a small one
    Angle,
    /// the largest flat side wins: sides stay flat up to their bevels, which take up the whole turn ("hardened" normals)
    Side,
}

/// Unit normals per corner (3 floats each), weighted by area and corner angle. Edges that turn more than `hard_deg` split the
/// normal; with `seams` only where that corner attribute (say "uv") is cut too, which is what a baked normal map wants.
pub fn normals(m: &Mesh, hard_deg: f32, seams: Option<&str>) -> Res<Vec<f32>> { normals_by(m, hard_deg, seams, Weigh::Both) }
/// `normals` with a choice of weights
pub fn normals_by(m: &Mesh, hard_deg: f32, seams: Option<&str>, by: Weigh) -> Res<Vec<f32>> {
    m.check()?;
    let cut = seams.map(|n| corner_attr(m, n)).transpose()?;
    let mut face = par::fill(m.tri.len(), 4096, |f| m.cross(f));
    let cos = if hard_deg >= 180.0 { -2.0 } else { hard_deg.max(0.0).to_radians().cos() - 1e-6 };
    let mut fan: Vec<u32> = (0..m.tri.len() as u32 * 3).collect();
    let t = m.tri.as_flattened();
    edges(&m.tri, m.pos.len(), |_, _, g| {
        let [(_, x), (_, y)] = *g else { return };
        let (x, y) = (x as usize, y as usize);
        if t[x] == t[y] { return; }
        let (n, o) = (face[x / 3], face[y / 3]);
        let sharp = n.dot(o) < cos * n.len() * o.len();
        if sharp && cut.is_none_or(|a| at(a, x) != at(a, nx(y)) || at(a, nx(x)) != at(a, y)) { return; }
        union(&mut fan, x as u32, nx(y) as u32);
        union(&mut fan, nx(x) as u32, y as u32);
    });
    if by != Weigh::Both {
        let mut side = if by == Weigh::Side { sides(m, &face) } else { vec![1.0; face.len()] };
        let top = side.iter().copied().fold(0.0, f32::max);
        // to the fourth: at twice the size a side has all but settled it
        for s in &mut side { *s = (*s / top.max(1e-30)).max(1e-6).powi(4); }
        for (n, s) in face.iter_mut().zip(side) { let l = n.abs().max_el(); *n = if l > 0.0 { (*n / l).norm() * s } else { V3::default() }; }
    }
    let weighted = par::fill(t.len(), 4096, |c| {
        let p = m.pos[t[c] as usize];
        face[c / 3] * angle(m.pos[t[nx(c)] as usize] - p, m.pos[t[pv(c)] as usize] - p)
    });
    let mut sum = vec![V3::default(); t.len()];
    for c in 0..t.len() { sum[find(&mut fan, c as u32) as usize] += weighted[c]; }
    let mut out = Vec::with_capacity(t.len() * 3);
    for c in 0..t.len() {
        // scaled first: the squared length of a millimetre triangle's normal underflows the zero test in norm()
        let unit = |v: V3| { let s = v.abs().max_el(); if s > 0.0 { (v / s).norm() } else { V3::default() } };
        let mut n = unit(sum[fan[c] as usize]);
        if n == V3::default() { n = unit(face[c / 3]); }
        if n == V3::default() { n = v3(0.0, 0.0, 1.0); }
        out.extend([n.x, n.y, n.z]);
    }
    Ok(out)
}

/// area of the flat side each face belongs to: neighbours within a degree
fn sides(m: &Mesh, cross: &[V3]) -> Vec<f32> {
    let mut of: Vec<u32> = (0..m.tri.len() as u32).collect();
    edges(&m.tri, m.pos.len(), |_, _, g| {
        let [(_, x), (_, y)] = *g else { return };
        let (n, o) = (cross[x as usize / 3], cross[y as usize / 3]);
        if n.dot(o) > 0.99985 * n.len() * o.len() { union(&mut of, x / 3, y / 3); }
    });
    let mut sum = vec![0.0; of.len()];
    for f in 0..of.len() { sum[find(&mut of, f as u32) as usize] += cross[f].len(); }
    (0..of.len()).map(|f| sum[find(&mut of, f as u32) as usize]).collect()
}

/// Component number of every triangle and how many there are; triangles that share a vertex are connected.
pub fn components(m: &Mesh) -> Res<(Vec<u32>, usize)> {
    m.check()?;
    Ok(pieces(&m.tri, m.pos.len()))
}
pub(crate) fn pieces(tri: &[[u32; 3]], nv: usize) -> (Vec<u32>, usize) {
    let mut p: Vec<u32> = (0..nv as u32).collect();
    for t in tri { union(&mut p, t[0], t[1]); union(&mut p, t[1], t[2]); }
    let (mut id, mut n) = (vec![NONE; nv], 0);
    let of = tri.iter().map(|t| {
        let r = find(&mut p, t[0]) as usize;
        if id[r] == NONE { id[r] = n; n += 1; }
        id[r]
    }).collect();
    (of, n as usize)
}

/// Makes winding consistent across manifold edges, then turns each connected piece outward (positive volume; an open piece is
/// judged from its centre). Corner values and stored normals follow the flip.
pub fn orient(m: &mut Mesh) -> Res<()> {
    m.check()?;
    let (nt, t) = (m.tri.len(), m.tri.as_flattened());
    // (neighbour << 1 | disagrees) per half-edge
    let mut near = vec![NONE; nt * 3];
    edges(&m.tri, m.pos.len(), |_, _, g| if let [(_, x), (_, y)] = *g {
        let bad = (t[x as usize] == t[y as usize]) as u32;
        near[x as usize] = y / 3 * 2 | bad;
        near[y as usize] = x / 3 * 2 | bad;
    });
    let mut flip = vec![2u8; nt];
    let mut piece = vec![];
    for s in 0..nt {
        if flip[s] != 2 { continue; }
        flip[s] = 0;
        piece.clear();
        piece.push(s);
        let mut i = 0;
        while i < piece.len() {
            let f = piece[i];
            for &n in &near[f * 3..f * 3 + 3] {
                if n != NONE && flip[n as usize / 2] == 2 { flip[n as usize / 2] = flip[f] ^ (n & 1) as u8; piece.push(n as usize / 2); }
            }
            i += 1;
        }
        let mid = piece.iter().fold([0f64; 3], |a, &f| { let c = m.corners(f); [0, 1, 2].map(|k| a[k] + (c[0][k] + c[1][k] + c[2][k]) as f64) })
            .map(|x| (x / (piece.len() * 3) as f64) as f32);
        let vol: f64 = piece.iter().map(|&f| {
            let c = m.corners(f).map(|p| p - V3::from(mid));
            c[0].dot(c[1].cross(c[2])) as f64 * if flip[f] == 1 { -1.0 } else { 1.0 }
        }).sum();
        if vol < 0.0 { for &f in &piece { flip[f] ^= 1; } }
    }
    let mut turned = vec![false; m.pos.len()];
    for f in (0..nt).filter(|&f| flip[f] == 1) { for v in m.tri[f] { turned[v as usize] = true; } m.tri[f].swap(1, 2); }
    for a in &mut m.attrs {
        // the bitangent is cross(normal, tangent) * w, so w changes sign with the normal
        let neg = match a.name.as_str() { "normal" => 0..3.min(a.n), "tangent" if a.n == 4 => 3..4, _ => 0..0 };
        let n = a.n;
        match a.dom {
            Dom::Corner => for f in (0..nt).filter(|&f| flip[f] == 1) {
                let d = &mut a.data[f * 3 * n..(f + 1) * 3 * n];
                for k in 0..n { d.swap(n + k, 2 * n + k); }
                for c in 0..3 { for k in neg.clone() { d[c * n + k] *= -1.0; } }
            },
            Dom::Vert => for v in (0..turned.len()).filter(|&v| turned[v]) { for k in neg.clone() { a.data[v * n + k] *= -1.0; } },
            Dom::Face => {}
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{check, shapes::*};

    /// Scripts had to weigh normals themselves: a bevelled block lit by plain normals looks inflated.
    #[test]
    fn normals_weighed_by_angle_and_by_side() {
        // a long flat side cut into slivers beside narrow bevels
        let m = crate::bevel(&Mesh::new([(0, 0, 0), (1, 0, 0), (1, 1, 0), (0, 1, 0), (0, 0, 1), (1, 0, 1), (1, 1, 1), (0, 1, 1)].map(|(x, y, z)| v3(x as f32 * 2.0, y as f32 * 0.6, z as f32 * 0.4)).to_vec(),
            vec![[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]]), 0.02, 2, 30.0).unwrap();
        // the worst turn of a normal on the six flat sides
        let off = |by: Weigh| {
            let n = normals_by(&m, 180.0, None, by).unwrap();
            (0..m.tri.len()).filter(|&f| m.cross(f).norm().abs().max_el() > 0.99999).flat_map(|f| (0..3).map(move |k| (f, k))).map(|(f, k)| { let n = &n[(f * 3 + k) * 3..][..3]; angle(m.cross(f), v3(n[0], n[1], n[2])) }).fold(0.0, f32::max).to_degrees()
        };
        assert!(off(Weigh::Side) < 0.5 && off(Weigh::Angle) > 5.0, "{} {}", off(Weigh::Side), off(Weigh::Angle));
        // a large and a small face at a right angle: by angle they count the same
        let two = Mesh::new(vec![v3(0.0, 0.0, 0.0), v3(0.0, 1.0, 0.0), v3(9.0, 0.0, 0.0), v3(0.0, 0.0, 0.1)], vec![[0, 2, 1], [0, 1, 3]]);
        let n = normals_by(&two, 180.0, None, Weigh::Angle).unwrap();
        assert!((n[0] - n[2]).abs() < 1e-5 && n[0] > 0.7, "{:?}", &n[..3]);
    }

    #[test]
    fn a_weld_distance_below_the_precision_means_exact() {
        // cells of 1e-25 m cannot be counted in an integer: all points fell into a few of them and were compared pairwise
        let n = 40_000u32;
        let m = Mesh::new((0..n * 3).map(|i| { let a = (i / 2) as f32; v3(a.sin(), a.cos(), a * 1e-5) }).collect(), (0..n).map(|i| [i * 3, i * 3 + 1, i * 3 + 2]).collect());
        let t = std::time::Instant::now();
        assert_eq!(weld(&m, 1e-25).unwrap().pos.len(), weld(&m, 0.0).unwrap().pos.len());
        assert!(t.elapsed().as_secs() < 5, "{:?}", t.elapsed());
    }
    #[test]
    fn weld_joins_soup_and_keeps_seams() {
        let b = grid_box(4);
        // soup with per-vertex uv: every corner its own vertex
        let mut s = Mesh::new(b.tri.as_flattened().iter().map(|&v| b.pos[v as usize]).collect(), (0..b.tri.len() as u32).map(|f| [f * 3, f * 3 + 1, f * 3 + 2]).collect());
        let uv: Vec<f32> = (0..s.pos.len()).flat_map(|i| [i as f32, 0.0]).collect();
        s.set("uv", Dom::Vert, 2, uv.clone());
        for eps in [0.0, 1e-5] {
            let w = weld(&s, eps).unwrap();
            assert_eq!((w.pos.len(), w.tri.len()), (b.pos.len(), b.tri.len()));
            assert_eq!((w.attr("uv").unwrap().dom, &w.attr("uv").unwrap().data), (Dom::Corner, &uv));
            assert!(check(&w).ok());
        }
        // a coarse weld drops what collapses and never leaves two vertices closer than eps
        let w = weld(&torus(60, 30), 0.1).unwrap();
        assert!(w.tri.len() < 3600 && w.tri.iter().all(|t| t[0] != t[1] && t[1] != t[2] && t[2] != t[0]));
        assert!(w.pos.iter().enumerate().all(|(i, &a)| w.pos[..i].iter().all(|&b| (a - b).len() > 0.0999)));
        assert!(weld(&b, f32::NAN).is_err());
        assert!(weld(&Mesh::new(vec![], vec![[0, 1, 2]]), 0.0).is_err());
    }
    #[test]
    fn split_and_normals() {
        let mut b = grid_box(3);
        let hard = normals(&b, 30.0, None).unwrap();
        for (c, n) in hard.chunks(3).enumerate() { assert!((V3::from([n[0], n[1], n[2]]) - b.cross(c / 3).norm()).len() < 1e-5); }
        // a corner of a box is shared evenly by its three sides, however they are cut into triangles
        let soft = normals(&b, 180.0, None).unwrap();
        for (c, n) in soft.chunks(3).enumerate() {
            let p = b.pos[b.tri[c / 3][c % 3] as usize];
            if p.abs().min_el() > 0.499 { for k in 0..3 { assert!((n[k].abs() - 0.57735).abs() < 1e-4, "{n:?}"); } }
        }
        b.set("normal", Dom::Corner, 3, hard);
        b.set("uv", Dom::Corner, 2, vec![0.0; b.tri.len() * 6]);
        assert_eq!(normals(&b, 30.0, Some("uv")).unwrap(), soft); // no uv cut anywhere: nothing splits
        let s = split_verts(&b, &["normal"]).unwrap();
        assert_eq!(s.pos.len(), 6 * 16);
        assert_eq!(s.attr("normal").unwrap().dom, Dom::Vert);
        assert_eq!(s.attr("uv").unwrap().dom, Dom::Corner);
        assert!(split_verts(&b, &["nope"]).unwrap_err().0.contains("normal, uv"));
    }
    #[test]
    fn orient_repairs_random_flips() {
        let mut m = Mesh::concat(&[&torus(24, 12), &grid_box(3)]).unwrap();
        let want = m.clone();
        for (i, t) in m.tri.iter_mut().enumerate() { if i * 7919 % 5 < 2 { t.swap(1, 2); } }
        let c: Vec<f32> = m.tri.as_flattened().iter().map(|&v| v as f32).collect();
        m.set("id", Dom::Corner, 1, c);
        assert!(check(&m).flipped > 0);
        orient(&mut m).unwrap();
        assert_eq!(check(&m).flipped, 0);
        assert!((volume(&m) - volume(&want)).abs() < 1e-5);
        assert!(m.tri.as_flattened().iter().zip(&m.attr("id").unwrap().data).all(|(&v, &d)| v as f32 == d));
        assert_eq!(components(&m).unwrap().1, 2);
    }
}
