//! Nearest point on a mesh for points that lie close to it, and what is built on that: distance, and the decimator's last fit.
use crate::topo::{at, nx, opposite, pv, NONE};
use base::{par, v3, Dom, Mesh, V3};

/// weights of the corners at a point of the triangle; they sum to one
pub(crate) fn barycentric(p: V3, [a, b, c]: [V3; 3]) -> [f32; 3] {
    let n = (b - a).cross(c - a);
    let d = n.len2();
    if d <= 0.0 { return [1.0, 0.0, 0.0]; }
    let (v, w) = ((c - a).cross(a - p).dot(n) / d, (a - p).cross(b - a).dot(n) / d);
    let (v, w) = (v.clamp(0.0, 1.0), w.clamp(0.0, 1.0));
    [1.0 - v - w, v, w]
}
pub(crate) fn closest(p: V3, [a, b, c]: [V3; 3]) -> V3 {
    let (ab, ac) = (b - a, c - a);
    let n = ab.cross(ac);
    let on = |a: V3, b: V3| { let e = b - a; a + e * ((p - a).dot(e) / e.len2().max(1e-30)).clamp(0.0, 1.0) };
    let inside = [(a, b), (b, c), (c, a)].iter().all(|&(s, e)| (e - s).cross(p - s).dot(n) >= 0.0);
    if inside && n.len2() > 0.0 { return p - n * ((p - a).dot(n) / n.len2()); }
    [on(a, b), on(b, c), on(c, a)].into_iter().min_by(|x, y| (*x - p).len2().total_cmp(&(*y - p).len2())).unwrap()
}

/// triangles by grid cell
struct Near<'a> { m: &'a Mesh, lo: V3, hi: V3, cell: f32, dim: [usize; 3], start: Vec<u32>, list: Vec<u32> }
impl<'a> Near<'a> {
    fn new(m: &'a Mesh) -> Near<'a> {
        let (lo, hi) = m.bounds();
        let mut cell = ((hi - lo).max_el() / ((m.tri.len() as f32).sqrt() * 0.7).max(1.0)).max(1e-20);
        // triangles that span the mesh would each fill thousands of cells
        let filled = |cell: f32| (0..m.tri.len()).map(|f| {
            let [a, b, c] = m.corners(f);
            let d = a.max(b).max(c) - a.min(b).min(c);
            (0..3).map(|k| (d[k] / cell) as f64 + 1.0).product::<f64>()
        }).sum::<f64>();
        while filled(cell) > m.tri.len() as f64 * 50.0 + 1e5 || (0..3).map(|k| ((hi[k] - lo[k]) / cell) as f64 + 1.0).product::<f64>() > m.tri.len() as f64 * 4.0 + 1e6 { cell *= 1.2; }
        let dim = [0, 1, 2].map(|k| ((hi[k] - lo[k]) / cell) as usize + 1);
        let mut g = Near { m, lo, hi, cell, dim, start: vec![0; dim[0] * dim[1] * dim[2] + 2], list: vec![] };
        // counted first, then filled
        for fill in [false, true] {
            for f in 0..m.tri.len() {
                let c = m.corners(f);
                let (l, h) = (g.cell_of(c[0].min(c[1]).min(c[2])), g.cell_of(c[0].max(c[1]).max(c[2])));
                for z in l[2]..=h[2] { for y in l[1]..=h[1] { for x in l[0]..=h[0] {
                    let i = g.index(x, y, z);
                    if fill { let s = &mut g.start[i + 1]; g.list[*s as usize] = f as u32; *s += 1; } else { g.start[i + 2] += 1; }
                } } }
            }
            if !fill { for i in 2..g.start.len() { g.start[i] += g.start[i - 1]; } g.list = vec![0; g.start[g.start.len() - 1] as usize]; }
        }
        g
    }
    fn cell_of(&self, p: V3) -> [isize; 3] { [0, 1, 2].map(|k| (((p[k] - self.lo[k]) / self.cell) as isize).clamp(0, self.dim[k] as isize - 1)) }
    #[inline] fn index(&self, x: isize, y: isize, z: isize) -> usize { (z as usize * self.dim[1] + y as usize) * self.dim[0] + x as usize }
    /// `find` for many points; None gives (0, 0, origin). Points that follow each other should lie close together: each starts from
    /// the last one's triangle.
    fn all(&self, n: usize, point: impl Fn(usize) -> Option<V3> + Sync) -> Vec<Hit> {
        let mut out = vec![(0.0, 0, V3::default()); n];
        par::chunks(&mut out, 512, |c, o| {
            let mut hint = NONE;
            for (i, o) in o.iter_mut().enumerate() { if let Some(p) = point(c * 512 + i) { *o = self.find(p, hint); hint = o.1; } }
        });
        out
    }
    /// tries the triangles of a cell
    #[inline] fn cell(&self, i: usize, p: V3, best: &mut Hit) {
        for &f in &self.list[self.start[i] as usize..self.start[i + 1] as usize] {
            if f == best.1 && best.0 < f32::INFINITY { continue; }
            let t = self.m.corners(f as usize);
            let n = (t[1] - t[0]).cross(t[2] - t[0]);
            let h = (p - t[0]).dot(n);
            // its plane is further away already; a little slack for rounding
            if h * h > best.0 * n.len2() * 1.001 { continue; }
            let q = closest(p, t);
            let d = (q - p).len2();
            if (d, f) < (best.0, best.1) { *best = (d, f, q); }
        }
    }
    /// (squared distance, triangle, nearest point); `hint` is a triangle that is probably close, or NONE
    fn find(&self, p: V3, hint: u32) -> Hit {
        if hint != NONE {
            let q = closest(p, self.m.corners(hint as usize));
            let mut best = ((q - p).len2(), hint, q);
            let d = best.0.sqrt() * 1.001 + self.cell * 1e-3;
            if d < self.cell * 1.5 {
                let (l, h) = (self.cell_of(p - V3::splat(d)), self.cell_of(p + V3::splat(d)));
                for z in l[2]..=h[2] { for y in l[1]..=h[1] { for x in l[0]..=h[0] { self.cell(self.index(x, y, z), p, &mut best); } } }
                return best;
            }
        }
        let c = self.cell_of(p);
        let q = v3(p.x.clamp(self.lo.x, self.hi.x), p.y.clamp(self.lo.y, self.hi.y), p.z.clamp(self.lo.z, self.hi.z));
        let out = (p - q).len();
        // to the nearest wall of the own cell: shell r is complete up to r cells and this
        let room = (0..3).map(|k| { let t = q[k] - self.lo[k] - c[k] as f32 * self.cell; t.min(self.cell - t) }).fold(f32::INFINITY, f32::min).max(0.0);
        let mut best = (f32::INFINITY, 0, p);
        for r in 0..=self.dim.iter().fold(0, |a, &b| a.max(b)) as isize {
            let axis = |k: usize| (c[k] - r).max(0)..=(c[k] + r).min(self.dim[k] as isize - 1);
            for z in axis(2) { for y in axis(1) {
                // inside the shell only the two ends of a row are new
                let step = if (z - c[2]).abs() == r || (y - c[1]).abs() == r { 1 } else { 2 * r };
                let mut x = c[0] - r;
                while x <= c[0] + r {
                    if x >= 0 && x < self.dim[0] as isize {
                        let i = self.index(x, y, z);
                        self.cell(i, p, &mut best);
                    }
                    x += step.max(1);
                }
            } }
            if best.0.sqrt() <= r as f32 * self.cell + room - out { break; }
        }
        best
    }
}

/// Distance from the surface of `a` (its vertices and triangle centres) to the surface of `b`: (root mean square, largest), metres.
/// Both ways round tell how much a decimated or remeshed version lost.
pub fn distance(a: &Mesh, b: &Mesh) -> base::Res<(f32, f32)> {
    a.check()?;
    b.check()?;
    if a.pos.is_empty() || b.tri.is_empty() { base::bail!("distance needs two meshes with triangles; got {} and {} triangles", a.tri.len(), b.tri.len()); }
    let near = Near::new(b);
    let n = a.pos.len() + a.tri.len();
    let d = near.all(n, |i| Some(if i < a.pos.len() { a.pos[i] } else { let [x, y, z] = a.corners(i - a.pos.len()); (x + y + z) / 3.0 }));
    Ok(((d.iter().map(|x| x.0 as f64).sum::<f64>() / n as f64).sqrt() as f32, d.iter().fold(0f32, |m, x| m.max(x.0)).sqrt()))
}

type Hit = (f32, u32, V3);
/// Last step of decimation, against the real surface instead of its quadrics: turns edges and slides vertices along their normals
/// to where `low` lies closest to the vertices of `high` (least squares). Returns the largest distance left.
pub(crate) fn fit(high: &Mesh, low: &mut Mesh, pinned: &[bool], slides: bool, turns: bool) -> f32 {
    let up = |m: &Mesh| { let mut n = vec![V3::default(); m.pos.len()]; for f in 0..m.tri.len() { let c = m.cross(f); for v in m.tri[f] { n[v as usize] += c; } } n };
    let far = up(high);
    let mut used = vec![false; high.pos.len()];
    for &v in high.tri.as_flattened() { used[v as usize] = true; }
    for last in [false, true] {
        let near = Near::new(low);
        // an unused old vertex says nothing about the surface
        let mut hits: Vec<Hit> = near.all(high.pos.len(), |i| used[i].then(|| high.pos[i]));
        // with few samples a vertex this would fit the samples and not the surface between them
        if last || !slides || high.pos.len() < low.pos.len() * 6 {
            // old triangles that are not small against the new ones are furthest off somewhere inside, and so may any near the worst vertex
            let top = 0.25 * hits.iter().fold(0f32, |m, h| m.max(h.0));
            let area: f32 = (0..low.tri.len()).map(|f| low.cross(f).len()).sum();
            let small = 0.1 * area / low.tri.len() as f32;
            let inner = near.all(high.tri.len() * 2, |i| {
                let [a, b, c] = high.corners(i / 2);
                let (l, m) = [(a, b), (b, c), (c, a)].map(|(a, b)| ((a - b).len2(), (a + b) * 0.5)).into_iter().reduce(|x, y| if y.0 > x.0 { y } else { x }).unwrap();
                (l > small || high.tri[i / 2].iter().any(|&v| hits[v as usize].0 > top)).then_some(if i % 2 == 0 { m } else { (a + b + c) / 3.0 })
            });
            return hits.iter().chain(&inner).fold(0f32, |m, h| m.max(h.0)).sqrt();
        }
        drop(near);
        if turns { for _ in 0..4 { if !turn(high, low, &far, &mut hits) { break; } } }
        let n: Vec<V3> = up(low).into_iter().map(V3::norm).collect();
        // normal equations of the offsets: one symmetric 3 x 3 block and its right side per triangle
        let mut block = vec![[0f64; 9]; low.tri.len()];
        for (i, &(_, f, q)) in hits.iter().enumerate() {
            let face = low.cross(f as usize).norm();
            let w = far[i].dot(face);
            // the nearest sheet can be the other side of a thin wall
            if w <= 0.5 * far[i].len() { continue; }
            let (t, b) = (low.tri[f as usize], barycentric(q, low.corners(f as usize)));
            let a = [0, 1, 2].map(|k| (b[k] * n[t[k] as usize].dot(face)) as f64);
            let (r, w) = ((high.pos[i] - q).dot(face) as f64, w as f64);
            for (s, x) in block[f as usize].iter_mut().zip([a[0] * a[0], a[0] * a[1], a[0] * a[2], a[1] * a[1], a[1] * a[2], a[2] * a[2], r * a[0], r * a[1], r * a[2]]) { *s += w * x; }
        }
        let x = solve(&low.tri, &block, pinned);
        slide(low, &n, &x);
    }
    unreachable!()
}
/// One round of edge turns, best gains first, each triangle at most once; false when nothing improved.
fn turn(high: &Mesh, low: &mut Mesh, far: &[V3], hits: &mut [Hit]) -> bool {
    let opp = opposite(&low.tri, low.pos.len());
    // samples by triangle
    let mut start = vec![0u32; low.tri.len() + 2];
    for h in hits.iter() { start[h.1 as usize + 2] += 1; }
    for i in 2..start.len() { start[i] += start[i - 1]; }
    let mut list = vec![0u32; hits.len()];
    for (i, h) in hits.iter().enumerate() { let s = &mut start[h.1 as usize + 1]; list[*s as usize] = i as u32; *s += 1; }
    let of = |f: usize| &list[start[f] as usize..start[f + 1] as usize];
    let key = |a: u32, b: u32| (a.min(b) as u64) << 32 | a.max(b) as u64;
    let t = low.tri.as_flattened();
    let mut have: Vec<u64> = (0..t.len()).map(|c| key(t[c], t[nx(c)])).collect();
    have.sort_unstable();
    let quad = |c: usize| { let g = opp[c] as usize; ([pv(c), c, pv(g)], [pv(g), nx(c), pv(c)]) };
    let (view, seen) = (&*low, &*hits);
    let gain = par::fill(t.len(), 64, |c| {
        let g = opp[c] as usize;
        if opp[c] == NONE || g < c { return 0.0; }
        let (a, b) = quad(c);
        if have.binary_search(&key(t[a[0]], t[a[2]])).is_ok() { return 0.0; }
        // a seam or material border stays where it is
        if view.attrs.iter().any(|x| match x.dom { Dom::Corner => at(x, c) != at(x, nx(g)) || at(x, nx(c)) != at(x, g), Dom::Face => at(x, c / 3) != at(x, g / 3), Dom::Vert => false }) { return 0.0; }
        // nor may the new pair fold in uv, where the four corners can lie quite differently
        let folds = view.attrs.iter().filter(|x| x.n == 2 && x.name.starts_with("uv")).any(|x| {
            let area = |c: [usize; 3]| {
                let [p, q, r] = c.map(|c| at(x, if x.dom == Dom::Vert { t[c] as usize } else { c }));
                (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])
            };
            let (old, new) = ([area([c, nx(c), pv(c)]), area([g, nx(g), pv(g)])], [area(a), area(b)]);
            old.iter().any(|o| *o != 0.0 && new.iter().any(|n| n * o.signum() < 0.02 * o.abs()))
        });
        if folds { return 0.0; }
        let (a, b) = (a.map(|c| view.pos[t[c] as usize]), b.map(|c| view.pos[t[c] as usize]));
        let old = [view.cross(c / 3), view.cross(g / 3)];
        for p in [a, b] {
            let n = (p[1] - p[0]).cross(p[2] - p[0]);
            if old.iter().any(|o| o.dot(n) <= 0.6 * o.len() * n.len()) || n.len() < 0.05 * (p[1] - p[0]).len2().max((p[2] - p[0]).len2()).max((p[2] - p[1]).len2()) { return 0.0; }
        }
        let (mut was, mut is) = (0f32, 0f32);
        for &i in of(c / 3).iter().chain(of(g / 3)) {
            let (p, w) = (high.pos[i as usize], far[i as usize].len());
            was += w * seen[i as usize].0;
            is += w * (closest(p, a) - p).len2().min((closest(p, b) - p).len2());
        }
        if is < was * 0.98 { was - is } else { 0.0 }
    });
    let mut order: Vec<usize> = (0..gain.len()).filter(|&c| gain[c] > 0.0).collect();
    order.sort_by(|&a, &b| gain[b].total_cmp(&gain[a]).then(a.cmp(&b)));
    let (mut done, mut new) = (vec![false; low.tri.len()], std::collections::HashSet::new());
    let mut moves = vec![];
    for c in order {
        let (f, h) = (c / 3, opp[c] as usize / 3);
        let (a, b) = quad(c);
        if done[f] || done[h] || !new.insert(key(t[a[0]], t[a[2]])) { continue; }
        (done[f], done[h]) = (true, true);
        moves.push((f, h, a, b));
    }
    for (f, h, a, b) in &moves {
        let (ta, tb) = (a.map(|c| low.tri[c / 3][c % 3]), b.map(|c| low.tri[c / 3][c % 3]));
        for x in low.attrs.iter_mut().filter(|x| x.dom == Dom::Corner) {
            let v: Vec<f32> = a.iter().chain(b).flat_map(|&c| at(x, c).to_vec()).collect();
            x.data[f * 3 * x.n..(f + 1) * 3 * x.n].copy_from_slice(&v[..3 * x.n]);
            x.data[h * 3 * x.n..(h + 1) * 3 * x.n].copy_from_slice(&v[3 * x.n..]);
        }
        (low.tri[*f], low.tri[*h]) = (ta, tb);
        for &i in of(*f).iter().chain(of(*h)) {
            let p = high.pos[i as usize];
            hits[i as usize] = [*f, *h].map(|f| { let q = closest(p, low.corners(f)); ((q - p).len2(), f as u32, q) }).into_iter().reduce(|a, b| if b.0 < a.0 { b } else { a }).unwrap();
        }
    }
    !moves.is_empty()
}
/// conjugate gradients on the sum of the blocks, scaled by the diagonal and held slightly at zero
fn solve(tri: &[[u32; 3]], block: &[[f64; 9]], pinned: &[bool]) -> Vec<f64> {
    let nv = pinned.len();
    let (mut diag, mut r, mut x) = (vec![0f64; nv], vec![0f64; nv], vec![0f64; nv]);
    for (t, b) in tri.iter().zip(block) { for k in 0..3 { diag[t[k] as usize] += b[[0, 3, 5][k]]; r[t[k] as usize] += b[6 + k]; } }
    let hold = diag.iter().sum::<f64>() / nv as f64 * 0.02 + 1e-300;
    for v in 0..nv { diag[v] += hold; if pinned[v] { r[v] = 0.0; } }
    let mut z: Vec<f64> = (0..nv).map(|v| r[v] / diag[v]).collect();
    let mut d = z.clone();
    let mut rz: f64 = r.iter().zip(&z).map(|(a, b)| a * b).sum();
    let stop = rz * 1e-6;
    for _ in 0..40 {
        if rz <= stop { break; }
        let mut ad: Vec<f64> = d.iter().map(|x| x * hold).collect();
        for (t, b) in tri.iter().zip(block) {
            let [i, j, k] = t.map(|v| v as usize);
            ad[i] += b[0] * d[i] + b[1] * d[j] + b[2] * d[k];
            ad[j] += b[1] * d[i] + b[3] * d[j] + b[4] * d[k];
            ad[k] += b[2] * d[i] + b[4] * d[j] + b[5] * d[k];
        }
        for v in 0..nv { if pinned[v] { ad[v] = 0.0; } }
        let a = rz / d.iter().zip(&ad).map(|(a, b)| a * b).sum::<f64>();
        for v in 0..nv { x[v] += a * d[v]; r[v] -= a * ad[v]; z[v] = r[v] / diag[v]; }
        let new: f64 = r.iter().zip(&z).map(|(a, b)| a * b).sum();
        for v in 0..nv { d[v] = z[v] + d[v] * (new / rz); }
        rz = new;
    }
    x
}
/// moves vertices along n, no further than a third of their shortest edge, and takes back what turns a triangle far
fn slide(low: &mut Mesh, n: &[V3], x: &[f64]) {
    let mut short = vec![f32::INFINITY; x.len()];
    let t = low.tri.as_flattened();
    for c in 0..t.len() {
        let (a, b) = (t[c] as usize, t[pv(c)] as usize);
        let l = (low.pos[a] - low.pos[b]).len() / 3.0;
        short[a] = short[a].min(l);
        short[b] = short[b].min(l);
    }
    let old = low.pos.clone();
    for v in 0..x.len() { let d = (x[v] as f32).clamp(-short[v], short[v]); if d != 0.0 && d.is_finite() { low.pos[v] += n[v] * d; } }
    loop {
        let mut undone = false;
        for t in &low.tri {
            let c = |p: &[V3]| { let [a, b, c] = t.map(|v| p[v as usize]); (b - a).cross(c - a) };
            let (a, b) = (c(&old), c(&low.pos));
            if a.dot(b) < 0.7 * a.len() * b.len() { for v in t.map(|v| v as usize) { undone |= low.pos[v] != old[v]; low.pos[v] = old[v]; } }
        }
        if !undone { return; }
    }
}

#[test]
fn distance_is_exact_on_boxes() {
    let (a, mut b) = (crate::shapes::grid_box(3), crate::shapes::grid_box(2));
    assert!(distance(&a, &b).unwrap().1 < 1e-6);
    for p in &mut b.pos { *p *= 1.2; }
    assert!((distance(&a, &b).unwrap().1 - 0.1).abs() < 1e-6);
    assert!((distance(&b, &a).unwrap().1 - 0.1 * 3f32.sqrt()).abs() < 1e-5);
}
