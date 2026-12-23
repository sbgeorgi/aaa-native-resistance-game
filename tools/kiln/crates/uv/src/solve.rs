//! As-rigid-as-possible flattening of one chart (Liu et al. 2008), weighted towards the worst triangles so the maximum stretch drops, not just the mean.
use crate::topo::*;
use base::*;

/// one chart on its own: triangles indexing `uv`, and their flat shapes
pub struct Local { pub tri: Vec<u32>, pub idx: Vec<[u32; 3]>, pub q: Vec<[V2; 3]>, pub uv: Vec<V2> }

/// vertices that must share a coordinate: group 1..=2 per axis, 0 = free
pub struct Ties { pub x: Vec<u8>, pub y: Vec<u8> }

/// every edge once, and the three edges (01, 12, 20) of each triangle
struct Net { ends: Vec<[u32; 2]>, of: Vec<[u32; 3]> }
impl Net {
    fn new(idx: &[[u32; 3]], verts: usize) -> Net {
        // sorted by the lower end: counted into place, then each vertex's few edges among themselves
        let ends = |h: usize| { let (a, b) = (idx[h / 3][h % 3], idx[h / 3][(h + 1) % 3]); (a.min(b), a.max(b)) };
        let mut at = vec![0u32; verts + 1];
        for h in 0..idx.len() * 3 { at[ends(h).0 as usize + 1] += 1; }
        for v in 0..verts { at[v + 1] += at[v]; }
        let mut list = vec![(0u32, 0u32); idx.len() * 3];
        let mut next = at.clone();
        for h in 0..idx.len() * 3 { let (a, b) = ends(h); let n = &mut next[a as usize]; list[*n as usize] = (b, h as u32); *n += 1; }
        let mut net = Net { ends: Vec::with_capacity(idx.len() * 2), of: vec![[0; 3]; idx.len()] };
        for a in 0..verts {
            let l = &mut list[at[a] as usize..at[a + 1] as usize];
            l.sort_unstable();
            for g in l.chunk_by(|x, y| x.0 == y.0) {
                for &(_, h) in g { net.of[h as usize / 3][h as usize % 3] = net.ends.len() as u32; }
                net.ends.push([a as u32, g[0].0]);
            }
        }
        net
    }
}

impl Ties {
    /// per-vertex sums become per-group sums, written back to every member
    fn gather(&self, v: &mut [V2]) {
        let (mut sx, mut sy) = ([0.0; 3], [0.0; 3]);
        for (i, p) in v.iter().enumerate() { sx[self.x[i] as usize] += p.x; sy[self.y[i] as usize] += p.y; }
        for (i, p) in v.iter_mut().enumerate() {
            if self.x[i] > 0 { p.x = sx[self.x[i] as usize]; }
            if self.y[i] > 0 { p.y = sy[self.y[i] as usize]; }
        }
    }
}

impl Local {
    pub fn at(&self, t: usize) -> [V2; 3] { self.idx[t].map(|i| self.uv[i as usize]) }
    pub fn area(&self) -> f32 { self.q.iter().map(area).sum() }

    /// area of the layout, and its worst `strain`
    pub fn spread(&self) -> (f32, (f32, f32)) {
        (0..self.idx.len()).fold((0.0, (0.0, 0.0)), |(flat, w), t| { let (u, s) = (self.at(t), strain(&self.q[t], &self.at(t))); (flat + area(&u), (w.0.max(s.0), w.1.max(s.1))) })
    }
    /// area-weighted mean and maximum stretch, max(s1, 1/s2) after scaling the chart to its true area; infinite when a triangle is flipped
    pub fn stretch(&self) -> (f32, f32) {
        let (flat, real) = ((0..self.idx.len()).map(|t| area(&self.at(t))).sum::<f32>(), self.area());
        if real <= 0.0 { return (1.0, 1.0); }
        if !(flat > 0.0) { return (f32::INFINITY, f32::INFINITY); }
        let k = (real / flat).sqrt();
        let (sum, max) = (0..self.idx.len()).fold((0f32, 1f32), |(sum, max), t| { let s = strain(&self.q[t], &self.at(t)); let s = (s.0 * k).max(s.1 / k); (sum + s * area(&self.q[t]), max.max(s)) });
        (sum / real, max)
    }

    /// moves uv towards an isometric layout. Stops early once the worst stretch is at most `good`, or when it will not get down to `limit`.
    /// `uv` must start near a flip-free layout.
    pub fn relax(&mut self, ties: Option<&Ties>, iters: usize, good: f32, limit: f32) {
        let q = self.thick();
        let cot: Vec<[f32; 3]> = q.iter().map(cots).collect();
        let mut heavy = vec![1f32; q.len()];
        let net = Net::new(&self.idx, self.uv.len());
        let mut w = cot.clone();
        let mut best = (self.stretch().1, self.uv.clone());
        let (real, mut last) = (self.area(), f32::INFINITY);
        for it in 0..iters {
            let mut rhs = vec![V2::default(); self.uv.len()];
            for t in 0..q.len() {
                let (id, u) = (self.idx[t], self.at(t));
                let (mut c, mut s) = (0.0, 0.0);
                for i in 0..3 {
                    let j = (i + 1) % 3;
                    let (e, f) = (q[t][i] - q[t][j], u[i] - u[j]);
                    c += cot[t][i] * e.dot(f);
                    s += cot[t][i] * e.cross(f);
                    w[t][i] = cot[t][i] * heavy[t];
                }
                let r = v2(c, s).norm();
                for i in 0..3 {
                    let j = (i + 1) % 3;
                    let e = turn(q[t][i] - q[t][j], r) * w[t][i];
                    rhs[id[i] as usize] += e;
                    rhs[id[j] as usize] -= e;
                }
            }
            self.cg(&net, &w, rhs, ties, 14);
            // the pull of a triangle follows its stretch, half way each time: whole steps swing to and fro
            let flat: f32 = (0..q.len()).map(|t| area(&self.at(t))).sum();
            let k = if flat > 0.0 { (real / flat).sqrt() } else { 1.0 };
            let mut now = 1f32;
            for t in 0..q.len() {
                let s = strain(&self.q[t], &self.at(t));
                let s = (s.0 * k).max(s.1 / k);
                now = now.max(s);
                if !needle(&self.q[t]) { heavy[t] = (heavy[t] * s.min(5.0).powi(4)).sqrt(); }
            }
            let gain = best.0 - now;
            if now < best.0 { best = (now, self.uv.clone()); }
            if now <= good { break; }
            if it >= 2 {
                let more = gain.max(last);
                // folded past the big first steps, or further off than all later steps can bring; or nothing more to gain
                if if best.0 > limit { !(best.0 - limit < more * (iters - it) as f32) } else { more < 0.002 } { break; }
            }
            last = gain;
        }
        if best.0.is_finite() { self.uv = best.1; }
    }

    /// harmonic start for a layout with straight sides: groups x1, y1 sit at 0, x2 at w, y2 at h
    pub fn stretch_to_rect(&mut self, ties: &Ties, w: f32, h: f32) {
        // uniform-ish positive weights keep the map one-to-one (Tutte)
        let c: Vec<[f32; 3]> = self.thick().iter().map(|q| cots(q).map(|c| c.max(0.05))).collect();
        let mut stiff = Ties { x: ties.x.clone(), y: ties.y.clone() };
        for i in 0..self.uv.len() {
            self.uv[i] = v2([0.5, 0.0, 1.0][ties.x[i] as usize] * w, [0.5, 0.0, 1.0][ties.y[i] as usize] * h);
            // group 3 marks "held in place" for cg
            if ties.x[i] > 0 { stiff.x[i] = 3; }
            if ties.y[i] > 0 { stiff.y[i] = 3; }
        }
        let n = self.uv.len();
        self.cg(&Net::new(&self.idx, n), &c, vec![V2::default(); n], Some(&stiff), 40 + 4 * (n as f32).sqrt() as usize);
    }

    /// the flat shapes with needles thickened a little, so that the weights stay finite
    fn thick(&self) -> Vec<[V2; 3]> {
        self.q.iter().map(|q| {
            let l = (q[1] - q[0]).len().max((q[2] - q[0]).len()).max(1e-12);
            [q[0], v2(q[1].x.max(l * 0.01), 0.0), v2(q[2].x, q[2].y.max(l * 0.01))]
        }).collect()
    }

    /// Jacobi-preconditioned conjugate gradients on both coordinates at once, from the current uv
    fn cg(&mut self, net: &Net, w: &[[f32; 3]], rhs: Vec<V2>, ties: Option<&Ties>, iters: usize) {
        let mut pull = vec![0f32; net.ends.len()];
        for (e, w) in net.of.iter().zip(w) { for i in 0..3 { pull[e[i] as usize] += w[i]; } }
        let mul = |x: &[V2], y: &mut [V2]| {
            y.fill(V2::default());
            for (&[a, b], &w) in net.ends.iter().zip(&pull) {
                let f = (x[a as usize] - x[b as usize]) * w;
                y[a as usize] += f;
                y[b as usize] -= f;
            }
        };
        let held = ties.is_some_and(|t| t.x.contains(&3) || t.y.contains(&3));
        let gather = |v: &mut [V2]| if let Some(t) = ties {
            if held { for (i, p) in v.iter_mut().enumerate() { if t.x[i] == 3 { p.x = 0.0; } if t.y[i] == 3 { p.y = 0.0; } } } else { t.gather(v) }
        };
        let n = self.uv.len();
        let mut d = vec![V2::default(); n];
        for (e, &w) in net.ends.iter().zip(&pull) { for v in e { d[*v as usize] += V2::splat(w); } }
        if !held { gather(&mut d); }
        let inv: Vec<V2> = d.iter().map(|d| v2(1.0 / d.x.max(1e-12), 1.0 / d.y.max(1e-12))).collect();
        let dot = |a: &[V2], b: &[V2]| a.iter().zip(b).map(|(a, b)| a.dot(*b) as f64).sum::<f64>();
        let mut ap = vec![V2::default(); n];
        mul(&self.uv, &mut ap);
        let mut r: Vec<V2> = rhs.iter().zip(&ap).map(|(b, a)| *b - *a).collect();
        let mut z = r.clone();
        gather(&mut z);
        for i in 0..n { z[i] = z[i] * inv[i]; }
        let mut p = z.clone();
        let mut rz = dot(&r, &z);
        let stop = rz * 1e-8;
        for _ in 0..iters {
            if !(rz > stop && rz > 1e-30) { break; }
            mul(&p, &mut ap);
            let pap = dot(&p, &ap);
            if !(pap > 0.0) { break; }
            let a = (rz / pap) as f32;
            for i in 0..n { self.uv[i] += p[i] * a; r[i] -= ap[i] * a; }
            z.copy_from_slice(&r);
            gather(&mut z);
            for i in 0..n { z[i] = z[i] * inv[i]; }
            let next = dot(&r, &z);
            let b = (next / rz) as f32;
            rz = next;
            for i in 0..n { p[i] = z[i] + p[i] * b; }
        }
    }
}

/// half cotangent of the angle opposite edges 01, 12, 20
fn cots(q: &[V2; 3]) -> [f32; 3] {
    let k = 0.5 / (area(q) * 2.0).max(1e-30);
    [2, 0, 1].map(|i| (q[(i + 1) % 3] - q[i]).dot(q[(i + 2) % 3] - q[i]) * k)
}
