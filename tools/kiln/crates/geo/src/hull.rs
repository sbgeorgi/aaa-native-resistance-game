//! Convex hull: quickhull that always takes the farthest point next, so stopping early gives the best coarse hull.
use base::{bail, Mesh, Res, V3};
use std::collections::BinaryHeap;

type P = [f64; 3];
fn sub(a: P, b: P) -> P { [a[0] - b[0], a[1] - b[1], a[2] - b[2]] }
fn dot(a: P, b: P) -> f64 { a[0] * b[0] + a[1] * b[1] + a[2] * b[2] }
fn cross(a: P, b: P) -> P { [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]] }

struct Face { v: [u32; 3], near: [u32; 3], n: P, d: f64, out: Vec<u32>, far: f64, dead: bool }

/// Convex hull of a point cloud, for collision. With `max_verts` (0 = all, else 4 or more) it keeps the points that matter most,
/// so the result lies inside the full hull.
pub fn hull(p: &[V3], max_verts: usize) -> Res<Mesh> {
    if let Some(i) = p.iter().position(|p| !p.finite()) { bail!("hull: point {i} is not finite: {:?}", p[i]); }
    if (1..4).contains(&max_verts) { bail!("hull: max_verts is {max_verts}; a solid needs 4 or more (0 = no limit)"); }
    let q: Vec<P> = p.iter().map(|p| [p.x as f64, p.y as f64, p.z as f64]).collect();
    let most = |f: &dyn Fn(P) -> f64| (0..q.len()).map(|i| (f(q[i]), i)).fold((-1.0, 0), |a, b| if b.0 > a.0 { b } else { a });
    let ext = (0..3).map(|k| q.iter().fold(f64::NEG_INFINITY, |m, p| m.max(p[k])) - q.iter().fold(f64::INFINITY, |m, p| m.min(p[k]))).fold(0.0, f64::max);
    if q.len() < 4 || !(ext > 0.0) { bail!("hull needs at least 4 points that are not all the same; got {}", p.len()); }
    // first tetrahedron
    let a = (0..q.len()).min_by(|&i, &j| q[i].partial_cmp(&q[j]).unwrap()).unwrap();
    let (_, b) = most(&|x| dot(sub(x, q[a]), sub(x, q[a])));
    let ab = sub(q[b], q[a]);
    let (area, c) = most(&|x| { let n = cross(ab, sub(x, q[a])); dot(n, n).sqrt() });
    let n = cross(ab, sub(q[c], q[a]));
    let (vol, d) = most(&|x| dot(n, sub(x, q[a])).abs());
    if area <= ext * 1e-6 * dot(ab, ab).sqrt() || vol <= ext * 1e-6 * area { bail!("hull: the {} points lie in a plane or on a line (extent {ext:.4} m); give them thickness", p.len()); }
    // what lies this little outside counts as on the hull; for flat clouds it must be less, there it becomes a large tilt
    let eps = (ext * 3e-7).min(vol / area * 1e-5);
    let (b, c) = if dot(n, sub(q[d], q[a])) > 0.0 { (c, b) } else { (b, c) };
    let t = [a, b, c, d].map(|i| i as u32);
    let make = |v: [u32; 3], near: [u32; 3]| {
        let [a, b, c] = v.map(|i| q[i as usize]);
        let n = cross(sub(b, a), sub(c, a));
        let n = n.map(|x| x / dot(n, n).sqrt().max(1e-300));
        Face { v, near, n, d: dot(n, a), out: vec![], far: 0.0, dead: false }
    };
    // near[k] = face across the edge v[k] v[k+1]
    let mut faces = vec![make([t[0], t[1], t[2]], [1, 2, 3]), make([t[1], t[0], t[3]], [0, 3, 2]), make([t[2], t[1], t[3]], [0, 1, 3]), make([t[0], t[2], t[3]], [0, 2, 1])];
    let mut heap: BinaryHeap<(u64, u32, u32)> = BinaryHeap::new();
    // hands each point to the first face that sees it and queues the face by its farthest one
    let give = |faces: &mut Vec<Face>, new: std::ops::Range<usize>, pts: &[u32], heap: &mut BinaryHeap<(u64, u32, u32)>| {
        let mut top = vec![(0.0, 0u32); new.len()];
        for &i in pts {
            for f in new.clone() {
                let h = dot(faces[f].n, q[i as usize]) - faces[f].d;
                if h > eps { faces[f].out.push(i); if h > top[f - new.start].0 { top[f - new.start] = (h, i); } break; }
            }
        }
        for f in new.clone() { let (h, i) = top[f - new.start]; faces[f].far = h; if h > 0.0 { heap.push((h.to_bits(), f as u32, i)); } }
    };
    give(&mut faces, 0..4, &(0..q.len() as u32).collect::<Vec<_>>(), &mut heap);
    let mut verts = 4;
    while let Some((_, f, i)) = heap.pop() {
        if faces[f as usize].dead { continue; }
        if max_verts > 0 && verts >= max_verts { break; }
        // walk everything the point sees; the rim comes out in order
        let (x, mut seen, mut rim) = (q[i as usize], vec![f], vec![]);
        faces[f as usize].dead = true;
        let mut stack = vec![(f, 0usize, 0usize)];
        while let Some((g, first, done)) = stack.pop() {
            if done == 3 { continue; }
            stack.push((g, first, done + 1));
            let k = (first + done) % 3;
            let (a, b, o) = (faces[g as usize].v[k], faces[g as usize].v[(k + 1) % 3], faces[g as usize].near[k]);
            let n = &mut faces[o as usize];
            if n.dead { continue; }
            if dot(n.n, x) - n.d > eps { n.dead = true; seen.push(o); let j = (0..3).find(|&j| n.v[j] == b).unwrap(); stack.push((o, j, 0)); } else { rim.push((a, b, o)); }
        }
        let l = rim.len();
        // rounding can leave a rim that is no single loop; then the point is within rounding of the hull already
        if l < 3 || (0..l).any(|j| rim[j].1 != rim[(j + 1) % l].0) {
            for g in seen { faces[g as usize].dead = false; }
            let mut pts = std::mem::take(&mut faces[f as usize].out);
            pts.retain(|&p| p != i);
            give(&mut faces, f as usize..f as usize + 1, &pts, &mut heap);
            continue;
        }
        let s = faces.len();
        for (j, &(a, b, o)) in rim.iter().enumerate() {
            faces.push(make([a, b, i], [o, (s + (j + 1) % l) as u32, (s + (j + l - 1) % l) as u32]));
            let n = &mut faces[o as usize];
            let k = (0..3).find(|&k| n.v[k] == b && n.v[(k + 1) % 3] == a).unwrap();
            n.near[k] = (s + j) as u32;
        }
        let mut pts = vec![];
        for g in seen { pts.append(&mut faces[g as usize].out); }
        pts.retain(|&p| p != i);
        give(&mut faces, s..s + l, &pts, &mut heap);
        verts += 1;
    }
    let mut map = std::collections::HashMap::new();
    let mut m = Mesh::default();
    for f in faces.iter().filter(|f| !f.dead) { m.tri.push(f.v.map(|v| *map.entry(v).or_insert_with(|| { m.pos.push(p[v as usize]); m.pos.len() as u32 - 1 }))); }
    Ok(m)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{check, shapes::*};
    #[test]
    fn hulls_hold_their_points() {
        let b = hull(&grid_box(9).pos, 0).unwrap();
        assert!((volume(&b) - 1.0).abs() < 1e-5 && b.tri.len() <= 24, "{} {}", volume(&b), b.tri.len());
        for (cloud, cap) in [(torus(50, 24).pos, 0), (bumpy(100, 40).pos, 0), (bumpy(100, 40).pos, 32)] {
            let h = hull(&cloud, cap).unwrap();
            let c = check(&h);
            assert!(c.ok() && c.components == 1 && h.tri.len() == 2 * h.pos.len() - 4, "{c:?}");
            let out = |p: V3| (0..h.tri.len()).map(|f| h.cross(f).norm().dot(p - h.corners(f)[0])).fold(f32::MIN, f32::max);
            let worst = cloud.iter().map(|&p| out(p)).fold(f32::MIN, f32::max);
            assert!(worst < if cap == 0 { 1e-5 } else { 0.12 }, "{worst}");
            assert!(cap == 0 || h.pos.len() <= cap);
        }
        let flat: Vec<V3> = (0..20).map(|i| base::v3(i as f32, (i * i) as f32, 0.0)).collect();
        assert!(hull(&flat, 0).unwrap_err().0.contains("thickness"));
        assert!(hull(&[], 0).is_err() && hull(&flat, 3).is_err());
    }
}
