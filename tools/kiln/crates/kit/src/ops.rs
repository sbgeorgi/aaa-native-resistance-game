//! Mesh operations that are too small for a kernel crate: moving, selecting, cutting, shells, and quads for subdivision.
use base::{bail, par, Dom, Json, Mesh, Quat, Res, M4, V3};
use bvh::Bvh;
use std::collections::HashMap;

pub(crate) fn det(x: &M4) -> f32 { let c = |i: usize| V3 { x: x.0[i][0], y: x.0[i][1], z: x.0[i][2] }; c(0).cross(c(1)).dot(c(2)) }
/// six times the signed volume over six, in f64 because the terms cancel
pub(crate) fn volume(m: &Mesh) -> f64 {
    let o = m.pos.first().copied().unwrap_or_default();
    (0..m.tri.len()).map(|f| { let [a, b, c] = m.corners(f).map(|p| p - o); a.dot(b.cross(c)) as f64 }).sum::<f64>() / 6.0
}
pub(crate) fn area(m: &Mesh) -> f64 { (0..m.tri.len()).map(|f| m.cross(f).len() as f64 * 0.5).sum() }
/// normal per point, faces weighted by their angle there, so that how a flat face is cut into triangles does not matter; points without faces point up
pub(crate) fn normals(m: &Mesh) -> Vec<V3> {
    let mut n = vec![V3::default(); m.pos.len()];
    for (f, t) in m.tri.iter().enumerate() {
        let (c, p) = (m.cross(f), m.corners(f));
        if !(c.len() > 0.0) { continue; }
        let c = c.norm();
        for k in 0..3 { let (a, b) = (p[(k + 1) % 3] - p[k], p[(k + 2) % 3] - p[k]); n[t[k] as usize] = n[t[k] as usize] + c * a.cross(b).len().atan2(a.dot(b)); }
    }
    n.iter().map(|n| if n.len() > 0.0 { n.norm() } else { V3 { x: 0.0, y: 0.0, z: 1.0 } }).collect()
}
/// component c of an attribute per point: corners and faces give their mean
pub(crate) fn per_vert(m: &Mesh, name: &str, c: usize) -> Res<Vec<f32>> {
    let Some(a) = m.attr(name) else { bail!("the field reads '{name}', which the mesh does not have{}", script::suggest(name, m.attrs.iter().map(|a| &a.name[..]).filter(|n| *n != "poly"), true)) };
    if c >= a.n { bail!("the field reads component {c} of '{name}', which has {}", a.n); }
    if a.dom == Dom::Vert { return Ok(a.data.iter().skip(c).step_by(a.n).copied().collect()); }
    let mut s = vec![(0f32, 0f32); m.pos.len()];
    for (f, t) in m.tri.iter().enumerate() { for (k, &v) in t.iter().enumerate() { let i = if a.dom == Dom::Face { f } else { f * 3 + k }; let e = &mut s[v as usize]; e.0 += a.data[i * a.n + c]; e.1 += 1.0; } }
    Ok(s.iter().map(|s| s.0 / s.1.max(1.0)).collect())
}

/// other positions: stored normals no longer fit
pub(crate) fn reshaped(m: &Mesh, pos: Vec<V3>) -> Mesh { Mesh { pos, tri: m.tri.clone(), attrs: m.attrs.iter().filter(|a| a.name != "normal" && a.name != "tangent").cloned().collect() } }
/// `reshaped`, but normals stored per point turn along with the surface: dropping them would have them made again per corner
pub(crate) fn follow(m: &Mesh, pos: Vec<V3>) -> Mesh {
    let mut r = reshaped(m, pos);
    if let Some(a) = m.attr("normal").filter(|a| a.dom == Dom::Vert && a.n == 3) {
        let turned = a.data.chunks_exact(3).zip(normals(m).into_iter().zip(normals(&r))).flat_map(|(n, (was, is))| <[f32; 3]>::from(Quat::between(was, is).rot(V3 { x: n[0], y: n[1], z: n[2] }).norm())).collect();
        r.set("normal", Dom::Vert, 3, turned);
    }
    r
}
fn flip(m: &mut Mesh) {
    for t in &mut m.tri { t.swap(1, 2); }
    for a in m.attrs.iter_mut().filter(|a| a.dom == Dom::Corner) { let n = a.n; for c in a.data.chunks_exact_mut(3 * n) { for k in 0..n { c.swap(n + k, 2 * n + k); } } }
}
pub(crate) fn moved(m: &Mesh, x: &M4) -> Mesh {
    let mut r = m.clone();
    par::chunks(&mut r.pos, 1 << 14, |_, c| for p in c { *p = x.point(*p); });
    r.attrs.retain(|a| a.name != "tangent");
    if let Some(a) = r.attrs.iter_mut().find(|a| a.name == "normal" && a.n == 3) { for n in a.data.chunks_exact_mut(3) { let v = x.normal(V3 { x: n[0], y: n[1], z: n[2] }).norm(); n.copy_from_slice(&[v.x, v.y, v.z]); } }
    if det(x) < 0.0 { flip(&mut r); }
    r
}
/// the faces for which `keep` says yes, without unused points
pub(crate) fn select(m: &Mesh, keep: impl Fn(usize) -> bool) -> Mesh {
    let f: Vec<usize> = (0..m.tri.len()).filter(|&f| keep(f)).collect();
    let mut to = vec![u32::MAX; m.pos.len()];
    for &f in &f { for v in m.tri[f] { to[v as usize] = 0; } }
    let v: Vec<usize> = (0..m.pos.len()).filter(|&v| to[v] == 0).collect();
    for (i, &v) in v.iter().enumerate() { to[v] = i as u32; }
    let mut r = Mesh::new(v.iter().map(|&v| m.pos[v]).collect(), f.iter().map(|&f| m.tri[f].map(|v| to[v as usize])).collect());
    for a in &m.attrs {
        let row = |i: usize| a.data[i * a.n..][..a.n].iter().copied();
        r.set(&a.name, a.dom, a.n, match a.dom { Dom::Vert => v.iter().flat_map(|&v| row(v)).collect(), Dom::Face => f.iter().flat_map(|&f| row(f)).collect(), Dom::Corner => f.iter().flat_map(|&f| (0..3).flat_map(move |k| row(f * 3 + k))).collect() });
    }
    r
}
/// gives a new skin the materials of the nearest old faces
pub(crate) fn remat(old: &Mesh, mut new: Mesh) -> Res<Mesh> {
    if let Some(a) = old.attr("mat") {
        let t = Bvh::new(&old.pos, &old.tri);
        let d = par::map(new.tri.len(), |f| { let [a0, b, c] = new.corners(f); t.nearest((a0 + b + c) / 3.0, f32::INFINITY).map_or(0.0, |n| a.data[n.tri as usize]) });
        new.set("mat", Dom::Face, 1, d);
    }
    Ok(new)
}

/// Catmull-Clark over the polygons the mesh was made from ("poly" numbers them); shortcut: pairs of triangles become quads, a larger polygon several.
pub(crate) fn subdivide(m: &Mesh, levels: u32, crease: f32) -> Res<Mesh> {
    if levels == 0 { return Ok(m.clone()); }
    if m.tri.len() as f64 * 4f64.powi(levels as i32) > 3e7 { bail!("{levels} levels turn {} triangles into more than 30 million; use fewer levels", m.tri.len()); }
    let poly = m.attr("poly").map(|a| &a.data[..]);
    let (mut quads, mut of) = (vec![], vec![]);
    let mut f = 0;
    while f < m.tri.len() {
        let [a, b, c] = m.tri[f];
        of.push(f);
        // a fan: a b c, a c d
        if let (Some(p), Some(&[x, y, d])) = (poly, m.tri.get(f + 1)) { if p[f] >= 0.0 && p[f] == p[f + 1] && (x, y) == (a, c) && d != a && d != b { quads.push([a, b, c, d]); f += 2; continue; } }
        quads.push([a, b, c, u32::MAX]);
        f += 1;
    }
    let mut edge: HashMap<(u32, u32), V3> = HashMap::new();
    let mut sharp = vec![];
    if crease < 180.0 {
        for (q, &f) in quads.iter().zip(&of) {
            let k = if q[3] == u32::MAX { 3 } else { 4 };
            let n = if k == 4 { (m.cross(f) + m.cross(f + 1)).norm() } else { m.cross(f).norm() };
            for i in 0..k { let (a, b) = (q[i], q[(i + 1) % k]); let e = (a.min(b), a.max(b)); if let Some(o) = edge.insert(e, n) { if o.dot(n) < crease.to_radians().cos() { sharp.push((e.0, e.1, levels as f32)); } } }
        }
    }
    let (pos, faces) = geo::catmull_clark(&m.pos, &quads, &sharp, levels)?;
    let mut r = Mesh::new(pos, faces.iter().flat_map(|q| [[q[0], q[1], q[2]], [q[0], q[2], q[3]]]).collect());
    r.set("poly", Dom::Face, 1, (0..r.tri.len()).map(|f| (f / 2) as f32).collect());
    if let Some(mat) = m.attr("mat") {
        // every level turns a face with k sides into k neighbouring quads
        let later = 4usize.pow(levels - 1);
        let d = quads.iter().zip(&of).flat_map(|(q, &f)| std::iter::repeat_n(mat.data[f], (if q[3] == u32::MAX { 3 } else { 4 }) * later * 2)).collect();
        r.set("mat", Dom::Face, 1, d);
    }
    Ok(r)
}

/// The surface, a copy `t` metres inside, and walls along open edges.
pub(crate) fn shell(m: &Mesh, t: f32) -> Mesh {
    let n = normals(m);
    let mut inner = reshaped(m, m.pos.iter().zip(&n).map(|(p, n)| *p - *n * t).collect());
    flip(&mut inner);
    let outer = reshaped(m, m.pos.clone());
    let mut r = Mesh::concat(&[&outer, &inner]).expect("the same attributes");
    let mut open: HashMap<(u32, u32), i32> = HashMap::new();
    for t in &m.tri { for k in 0..3 { let (a, b) = (t[k], t[(k + 1) % 3]); *open.entry((a.min(b), a.max(b))).or_default() += 1; } }
    let nv = m.pos.len() as u32;
    for (f, t) in m.tri.iter().enumerate() {
        for k in 0..3 {
            let (ka, kb) = (k, (k + 1) % 3);
            let (a, b) = (t[ka], t[kb]);
            if open[&(a.min(b), a.max(b))] != 1 { continue; }
            r.tri.extend([[b, a, a + nv], [b, a + nv, b + nv]]);
            for x in r.attrs.iter_mut() {
                let row = |i: usize| m.attr(&x.name).unwrap().data[i * x.n..][..x.n].to_vec();
                match x.dom { Dom::Vert => (), Dom::Face => for _ in 0..2 { x.data.extend(row(f)) }, Dom::Corner => for c in [kb, ka, ka, kb, ka, kb] { x.data.extend(row(f * 3 + c)) } }
            }
        }
    }
    if let Some(p) = r.attrs.iter_mut().find(|a| a.name == "poly") { p.data.fill(-1.0); }
    r
}

/// What lies behind the plane through o with unit normal n; `cap` closes the opening.
pub(crate) fn cut(m: &Mesh, o: V3, n: V3, cap: bool) -> Res<Mesh> {
    let (lo, hi) = m.bounds();
    let eps = 1e-6 * (hi - lo).len();
    let d: Vec<f32> = m.pos.iter().map(|p| { let d = (*p - o).dot(n); if d.abs() <= eps { 0.0 } else { d } }).collect();
    if d.iter().all(|d| *d <= 0.0) { return Ok(m.clone()); }
    let src: Vec<_> = m.attrs.iter().filter(|a| a.name != "poly" && a.name != "tangent" && !(cap && a.name == "normal")).collect();
    let mut data: Vec<Vec<f32>> = vec![vec![]; src.len()];
    let (mut pos, mut tri): (Vec<V3>, Vec<[u32; 3]>) = (vec![], vec![]);
    // point of the result: an old one, or where an edge (lower number first) crosses
    let mut made: HashMap<(u32, u32), u32> = HashMap::new();
    let mut rim: Vec<(u32, u32, usize)> = vec![];
    for (f, t) in m.tri.iter().enumerate() {
        // corners of the kept piece: point, and the two corners and share its values come from
        let mut out: Vec<(u32, usize, usize, f32)> = vec![];
        let (mut leave, mut enter) = (None, None);
        // a face in the plane that closes what is above it goes away with that
        let floor = t.iter().all(|&v| d[v as usize] == 0.0) && m.cross(f).dot(n) < 0.0;
        for k in 0..3 {
            let (j, a, b) = ((k + 1) % 3, t[k], t[(k + 1) % 3]);
            let (da, db) = (d[a as usize], d[b as usize]);
            let mut point = |a: u32, b: u32, s: f32| *made.entry((a, b)).or_insert_with(|| {
                let (p, q) = (m.pos[a as usize], m.pos[b as usize]);
                pos.push(p + (q - p) * s);
                for (x, o) in src.iter().zip(&mut data).filter(|x| x.0.dom == Dom::Vert) { for i in 0..x.n { let (p, q) = (x.data[a as usize * x.n + i], x.data[b as usize * x.n + i]); o.push(p + (q - p) * s); } }
                pos.len() as u32 - 1
            });
            if floor { let v = [point(a, a, 0.0), point(b, b, 0.0)]; rim.push((v[0], v[1], f)); continue; }
            if da <= 0.0 { let v = point(a, a, 0.0); out.push((v, k, k, 0.0)); }
            if (da <= 0.0) != (db <= 0.0) {
                let (inn, dn) = if da <= 0.0 { (a, da) } else { (b, db) };
                let v = if dn == 0.0 { point(inn, inn, 0.0) } else {
                    let v = if a < b { point(a, b, da / (da - db)) } else { point(b, a, db / (db - da)) };
                    out.push((v, k, j, da / (da - db)));
                    v
                };
                if da <= 0.0 { leave = Some(v) } else { enter = Some(v) }
            }
        }
        if let (Some(a), Some(b)) = (leave, enter) { if a != b { rim.push((b, a, f)); } }
        for i in 1..out.len().max(2) - 1 {
            let c = [out[0], out[i], out[i + 1]];
            tri.push(c.map(|c| c.0));
            for (x, o) in src.iter().zip(&mut data) {
                match x.dom { Dom::Vert => (), Dom::Face => o.extend(&x.data[f * x.n..][..x.n]),
                    Dom::Corner => for c in c { for i in 0..x.n { let (p, q) = (x.data[(f * 3 + c.1) * x.n + i], x.data[(f * 3 + c.2) * x.n + i]); o.push(p + (q - p) * c.3); } } }
            }
        }
    }
    let both: std::collections::HashSet<(u32, u32)> = rim.iter().map(|r| (r.0, r.1)).collect();
    rim.retain(|r| !both.contains(&(r.1, r.0)));
    if cap && !rim.is_empty() {
        let u = if n.x.abs() < 0.7 { V3 { x: 1.0, y: 0.0, z: 0.0 } } else { V3 { x: 0.0, y: 1.0, z: 0.0 } };
        let u = (u - n * u.dot(n)).norm();
        let v = n.cross(u);
        let flat: Vec<[f64; 2]> = pos.iter().map(|p| { let p = *p - o; [p.dot(u) as f64, p.dot(v) as f64] }).collect();
        let from: HashMap<u32, usize> = rim.iter().map(|r| (r.0, r.2)).collect();
        for t in crate::cap::fill(&flat, &rim.iter().map(|r| (r.0, r.1)).collect::<Vec<_>>())? {
            tri.push(t);
            let f = from.get(&t[0]).copied().unwrap_or(rim[0].2);
            for (x, o) in src.iter().zip(&mut data) { match x.dom { Dom::Vert => (), Dom::Face => o.extend(&x.data[f * x.n..][..x.n]), Dom::Corner => o.extend(std::iter::repeat_n(0.0, 3 * x.n)) } }
        }
    }
    let mut r = Mesh::new(pos, tri);
    for (x, d) in src.iter().zip(data) { r.set(&x.name, x.dom, x.n, d); }
    Ok(select(&r, |_| true))
}

/// `geo::check` as JSON, points at the same place counted as one
pub(crate) fn health(m: &Mesh) -> Json {
    let w = Mesh::new(m.pos.clone(), m.tri.clone());
    let h = geo::check(&geo::weld(&w, 0.0).unwrap_or(w));
    let n = |x: usize| Json::from(x as f64);
    let mut j = Json::obj([("ok", h.ok().into()), ("verts", n(h.verts)), ("tris", n(h.tris)), ("components", n(h.components)), ("broken", n(h.broken)), ("open_edges", n(h.open_edges)), ("nonmanifold_edges", n(h.nonmanifold_edges)), ("flipped", n(h.flipped)),
        ("degenerate", n(h.degenerate)), ("duplicate", n(h.duplicate)), ("self_intersections", n(h.self_intersections)), ("overlaps", n(h.overlaps))]);
    if !h.ok() {
        let faults = [(h.broken, "broken points or triangles"), (h.open_edges, "open edges (the surface has a hole or a free border)"), (h.nonmanifold_edges, "edges shared by 3 or more triangles"),
            (h.flipped, "edges with faces wound against each other"), (h.degenerate, "triangles without area"), (h.duplicate, "doubled triangles"), (h.unused, "unused points"), (h.self_intersections, "faces that cut through others of their own piece")];
        let why: Vec<String> = faults.iter().filter(|f| f.0 > 0).map(|f| format!("{} {}", f.0, f.1)).collect();
        j.set("why", if h.tris == 0 { "no triangles".into() } else { why.join(", ") }.as_str());
    }
    j
}
