//! Disjoint sets, a parallel sort and the clean-up both entry points share.
use base::{par, V3};

/// disjoint sets; the smallest member is the root, so results do not depend on the order of joins
pub struct Uf(Vec<u32>);
impl Uf {
    pub fn new(n: usize) -> Uf { Uf((0..n as u32).collect()) }
    #[inline]
    pub fn find(&mut self, mut i: u32) -> u32 {
        while self.0[i as usize] != i {
            let up = self.0[self.0[i as usize] as usize];
            self.0[i as usize] = up;
            i = up;
        }
        i
    }
    #[inline]
    pub fn join(&mut self, a: u32, b: u32) {
        let (a, b) = (self.find(a), self.find(b));
        if a != b { self.0[a.max(b) as usize] = a.min(b); }
    }
}

/// all pieces joined and sorted; keys must be distinct for the order to be unique
pub fn sort<T: Copy + Send + Sync, K: Ord + Copy + Send + Sync>(parts: Vec<Vec<T>>, key: impl Fn(&T) -> K + Sync) -> Vec<T> {
    let n: usize = parts.iter().map(Vec::len).sum();
    if n < 1 << 14 {
        let mut all = parts.concat();
        all.sort_unstable_by_key(&key);
        return all;
    }
    let mut cut: Vec<K> = parts.iter().flatten().step_by(n / 2048).map(&key).collect();
    cut.sort_unstable();
    let cut: Vec<K> = cut.iter().copied().skip(16).step_by(32).collect();
    let split = par::map(parts.len(), |i| {
        let mut b = vec![vec![]; cut.len() + 1];
        for t in &parts[i] { let k = key(t); b[cut.partition_point(|c| *c <= k)].push(*t); }
        b
    });
    drop(parts);
    let done = par::map(cut.len() + 1, |b| {
        let mut all: Vec<T> = Vec::with_capacity(split.iter().map(|s| s[b].len()).sum());
        for s in &split { all.extend_from_slice(&s[b]); }
        all.sort_unstable_by_key(&key);
        all
    });
    drop(split);
    done.concat()
}

/// signed turns of the closed surface around p: 1 inside, 0 outside
pub fn winding(p: V3, tris: impl Iterator<Item = [V3; 3]>) -> f64 {
    let d = |a: V3| [a.x as f64 - p.x as f64, a.y as f64 - p.y as f64, a.z as f64 - p.z as f64];
    let dot = |a: [f64; 3], b: [f64; 3]| a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    tris.map(|t| {
        let [a, b, c] = t.map(d);
        let (la, lb, lc) = (dot(a, a).sqrt(), dot(b, b).sqrt(), dot(c, c).sqrt());
        let x = [b[1] * c[2] - b[2] * c[1], b[2] * c[0] - b[0] * c[2], b[0] * c[1] - b[1] * c[0]];
        dot(a, x).atan2(la * lb * lc + dot(a, b) * lc + dot(b, c) * la + dot(c, a) * lb)
    }).sum::<f64>() / std::f64::consts::TAU
}

/// drops the walls of closed cavities and whatever floats inside them; true if there were any
pub fn fill_cavities(pos: &[V3], tri: &mut Vec<[u32; 3]>) -> bool {
    let mut uf = Uf::new(pos.len());
    for t in tri.iter() { uf.join(t[0], t[1]); uf.join(t[0], t[2]); }
    struct Part { vol: f64, lo: V3, hi: V3, at: V3, tris: Vec<u32> }
    let mut id = vec![u32::MAX; pos.len()];
    let mut parts: Vec<Part> = vec![];
    let of: Vec<u32> = tri.iter().map(|t| {
        let r = uf.find(t[0]);
        if id[r as usize] == u32::MAX {
            let at = pos[r as usize];
            id[r as usize] = parts.len() as u32;
            parts.push(Part { vol: 0.0, lo: at, hi: at, at, tris: vec![] });
        }
        id[r as usize]
    }).collect();
    if parts.len() == 1 { return false; }
    for (t, &c) in tri.iter().zip(&of) {
        let (q, p) = (t.map(|v| pos[v as usize]), &mut parts[c as usize]);
        // relative to a point of the part: f32 is then enough to tell the sign
        p.vol += (q[0] - p.at).cross(q[1] - p.at).dot(q[2] - p.at) as f64;
        for q in q { p.lo = p.lo.min(q); p.hi = p.hi.max(q); }
    }
    let holes: Vec<usize> = (0..parts.len()).filter(|&i| parts[i].vol < 0.0).collect();
    if holes.is_empty() { return false; }
    for (i, &c) in of.iter().enumerate() { if parts[c as usize].vol < 0.0 { parts[c as usize].tris.push(i as u32); } }
    let keep = par::map(parts.len(), |i| {
        let p = &parts[i];
        p.vol > 0.0 && !holes.iter().map(|&h| &parts[h]).any(|h| {
            h.lo.min(p.lo) == h.lo && h.hi.max(p.hi) == h.hi && winding(p.at, h.tris.iter().map(|&t| tri[t as usize].map(|v| pos[v as usize]))).abs() > 0.5
        })
    });
    let mut c = of.iter();
    tri.retain(|_| keep[*c.next().unwrap() as usize]);
    true
}

/// removes vertices no triangle uses, keeping the order
pub fn compact(pos: &mut Vec<V3>, tri: &mut [[u32; 3]]) {
    let mut to = vec![0u32; pos.len()];
    for t in tri.iter() { for &v in t { to[v as usize] = 1; } }
    let mut n = 0;
    for i in 0..pos.len() { if to[i] == 1 { to[i] = n; pos[n as usize] = pos[i]; n += 1; } }
    pos.truncate(n as usize);
    pos.shrink_to_fit();
    for t in tri { *t = t.map(|v| to[v as usize]); }
}
