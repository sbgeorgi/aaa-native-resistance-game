//! What is wrong with a mesh.
use crate::topo::{edges, pieces};
use base::{par, Mesh, V3};

/// Counts of what tends to break baking, collision or rendering. Judged by vertex index: weld a mesh with split vertices first.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Health {
    pub verts: usize,
    pub tris: usize,
    /// pieces not connected to each other
    pub components: usize,
    /// not-finite positions and triangles that point past the vertices; nothing else is counted while there are any
    pub broken: usize,
    /// edges with one triangle
    pub open_edges: usize,
    /// edges with three or more triangles
    pub nonmanifold_edges: usize,
    /// edges whose two triangles disagree on winding
    pub flipped: usize,
    /// triangles without area
    pub degenerate: usize,
    /// triangles with the same three vertices as an earlier one
    pub duplicate: usize,
    /// vertices no triangle uses
    pub unused: usize,
    /// of `sampled` triangles spread over the mesh, how many cut through another one of their own piece
    pub self_intersections: usize,
    /// and how many only through another piece: how most props are put together, so no fault
    pub overlaps: usize,
    pub sampled: usize,
}
impl Health {
    /// closed, consistently wound, and none of the other faults
    pub fn ok(&self) -> bool {
        self.tris > 0 && self.broken + self.open_edges + self.nonmanifold_edges + self.flipped + self.degenerate + self.duplicate + self.unused + self.self_intersections == 0
    }
}

/// Counts the faults of a mesh; works on any input, broken indices included.
pub fn check(m: &Mesh) -> Health {
    let nv = m.pos.len();
    let mut h = Health { verts: nv, tris: m.tri.len(), ..Default::default() };
    h.broken = m.pos.iter().filter(|p| !p.finite()).count() + m.tri.iter().filter(|t| t.iter().any(|&i| i as usize >= nv)).count();
    if h.broken > 0 { return h; }
    let (piece, n) = pieces(&m.tri, nv);
    h.components = n;
    let t = m.tri.as_flattened();
    edges(&m.tri, nv, |_, _, g| match *g {
        [_] => h.open_edges += 1,
        [(_, x), (_, y)] => h.flipped += (t[x as usize] == t[y as usize]) as usize,
        _ => h.nonmanifold_edges += 1,
    });
    h.degenerate = (0..m.tri.len()).filter(|&f| { let [a, b, c] = m.corners(f); area(a, b, c) <= 1e-12 * (b - a).len2().max((c - a).len2()) }).count();
    let mut keys: Vec<[u32; 3]> = m.tri.iter().map(|t| { let mut t = *t; t.sort_unstable(); t }).collect();
    keys.sort_unstable();
    h.duplicate = keys.windows(2).filter(|w| w[0] == w[1]).count();
    let mut used = vec![false; nv];
    for &v in t { used[v as usize] = true; }
    h.unused = used.iter().filter(|u| !**u).count();
    (h.self_intersections, h.overlaps, h.sampled) = crossings(m, &piece, 4096);
    h
}
/// in f64: a millimetre triangle's cross product is fine in f32, its relative area is not
fn area(a: V3, b: V3, c: V3) -> f32 {
    let s = |p: V3, q: V3| [(p.x as f64 - q.x as f64), (p.y as f64 - q.y as f64), (p.z as f64 - q.z as f64)];
    let (u, v) = (s(b, a), s(c, a));
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    (n[0] * n[0] + n[1] * n[1] + n[2] * n[2]).sqrt() as f32
}

/// how many of up to `most` triangles, spread evenly, cut through one of their own piece, how many only through another piece, and how many were tried
fn crossings(m: &Mesh, piece: &[u32], most: usize) -> (usize, usize, usize) {
    let (nt, n) = (m.tri.len(), m.tri.len().min(most));
    if nt < 2 { return (0, 0, nt); }
    // candidates are found by sorting along the longest side
    let (lo, hi) = m.bounds();
    let d = hi - lo;
    let k = if d.x >= d.y && d.x >= d.z { 0 } else if d.y >= d.z { 1 } else { 2 };
    let mut by: Vec<(f32, f32, u32)> = (0..nt).map(|f| { let [a, b, c] = m.corners(f); (a[k].min(b[k]).min(c[k]), a[k].max(b[k]).max(c[k]), f as u32) }).collect();
    by.sort_unstable_by(|a, b| a.0.total_cmp(&b.0).then(a.2.cmp(&b.2)));
    // furthest reach of everything up to here: where a scan may start
    let reach: Vec<f32> = by.iter().scan(f32::NEG_INFINITY, |r, e| { *r = r.max(e.1); Some(*r) }).collect();
    let hit = par::map(n, |i| {
        let f = (i as u64 * nt as u64 / n as u64) as usize;
        let a = m.corners(f);
        let (al, ah) = (a[0].min(a[1]).min(a[2]), a[0].max(a[1]).max(a[2]));
        let from = reach.partition_point(|&r| r < al[k]);
        let mut other = false;
        for e in by[from..].iter().take_while(|e| e.0 <= ah[k]) {
            let (g, own) = (e.2 as usize, piece[e.2 as usize] == piece[f]);
            if e.1 < al[k] || g == f || !own && other || !cuts(a, m.corners(g)) { continue; }
            if own { return (true, false); }
            other = true;
        }
        (false, other)
    });
    (hit.iter().filter(|h| h.0).count(), hit.iter().filter(|h| h.1).count(), n)
}
/// Do two triangles cut through each other? Neighbours along an edge cannot; two that share one vertex can.
pub(crate) fn cuts(a: [V3; 3], b: [V3; 3]) -> bool {
    let bounds = |t: [V3; 3]| (t[0].min(t[1]).min(t[2]), t[0].max(t[1]).max(t[2]));
    let ((al, ah), (bl, bh)) = (bounds(a), bounds(b));
    (bl - ah).max_el() <= 0.0 && (al - bh).max_el() <= 0.0 && a.iter().filter(|p| b.contains(p)).count() < 2
        && (0..3).any(|k| pierces(a[k], a[(k + 1) % 3], b) || pierces(b[k], b[(k + 1) % 3], a))
}
/// does the segment pq pass through the inside of the triangle?
fn pierces(p: V3, q: V3, t: [V3; 3]) -> bool {
    let vol = |a: V3, b: V3, c: V3, d: V3| (b - a).cross(c - a).dot(d - a);
    let (s0, s1) = (vol(t[0], t[1], t[2], p), vol(t[0], t[1], t[2], q));
    // touching within rounding is not a cut
    let eps = 1e-6 * (t[1] - t[0]).cross(t[2] - t[0]).len() * (t[1] - t[0]).len().max((q - p).len());
    if !(s0 > eps && s1 < -eps || s0 < -eps && s1 > eps) { return false; }
    let v = [0, 1, 2].map(|k| vol(p, q, t[k], t[(k + 1) % 3]));
    v.iter().all(|x| *x > 0.0) || v.iter().all(|x| *x < 0.0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::shapes::*;
    use base::v3;
    #[test]
    fn finds_each_fault() {
        let good = grid_box(2);
        assert!(check(&good).ok());
        let mut m = good.clone();
        m.tri[5].swap(0, 1);
        assert_eq!(check(&m).flipped, 3);
        m.tri[5].swap(0, 1);
        m.tri.pop();
        assert_eq!(check(&m).open_edges, 3);
        m.tri.push(m.tri[0]);
        assert_eq!((check(&m).duplicate, check(&m).nonmanifold_edges), (1, 3));
        m.pos.push(V3::default());
        let i = m.pos.len() as u32 - 1;
        assert_eq!(check(&m).unused, 1);
        m.tri.push([i, i, 0]);
        assert_eq!(check(&m).degenerate, 1);
        m.tri.push([0, 1, 999]);
        assert_eq!(check(&m).broken, 1);
        // two boxes, one pushed into the other
        let mut b = good.clone();
        for p in &mut b.pos { *p = *p * 0.7 + v3(0.4, 0.31, 0.23); }
        let mut two = Mesh::concat(&[&good, &b]).unwrap();
        let h = check(&two);
        assert!(h.ok() && h.overlaps > 4 && h.components == 2, "{h:?}");
        // the same crossing inside one piece is a fault
        let (i, j) = (0, good.tri.len());
        let (s, t) = (two.tri[i], two.tri[j]);
        two.tri.push([s[0], s[1], t[0]]);
        assert!(check(&two).self_intersections > 4 && check(&two).components == 1);
        assert!(check(&torus(200, 80)).ok());
        check(&Mesh::default());
    }
}
