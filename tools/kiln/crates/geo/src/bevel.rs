//! Edge rounding. Every sharp edge becomes a strip of an elliptical cylinder tangent to both sides, every vertex where three or more
//! sharp edges meet a cap that is a sphere where the corner is regular; flat sides shrink to make room.
use crate::health::cuts;
use crate::topo::{angle, at, nx, opposite, pv, weld, NONE};
use base::{bail, par, Attr, Dom, Mesh, Res, V3};

/// Rounds convex and concave edges that turn more than `angle_deg`. `width` (metres) is how far the rounding reaches into each side,
/// `segments` how many strips it has (1 = chamfer). Where there is no room the width shrinks locally; a sharp edge that ends inside
/// a smooth surface runs out to a point. Vertices at identical positions are welded, "normal" and "tangent" dropped; do uv unwrapping
/// afterwards, on the new strips old uv is only blended.
pub fn bevel(m: &Mesh, width: f32, segments: u32, angle_deg: f32) -> Res<Mesh> {
    m.check()?;
    if !(width > 0.0 && width.is_finite()) { bail!("bevel width is {width}; give metres, more than 0"); }
    if !(1..=64).contains(&segments) { bail!("bevel segments is {segments}; give 1 to 64"); }
    if !(angle_deg > 0.0 && angle_deg < 180.0) { bail!("bevel angle is {angle_deg}; give degrees between 0 and 180, e.g. 30"); }
    let mut m = weld(m, 0.0)?;
    m.attrs.retain(|a| a.name != "normal" && a.name != "tangent");
    let opp = opposite(&m.tri, m.pos.len());
    let normal: Vec<V3> = par::fill(m.tri.len(), 4096, |f| m.cross(f).norm());
    let cos = angle_deg.to_radians().cos();
    let sharp: Vec<bool> = (0..opp.len()).map(|c| opp[c] != NONE && {
        let (a, b) = (normal[c / 3], normal[opp[c] as usize / 3]);
        a.dot(b) < cos && a != V3::default() && b != V3::default()
    }).collect();
    if !sharp.contains(&true) { return Ok(m); }
    let b = Bevel { fans: fans(&m, &opp, &sharp), m: &m, opp, normal, sharp, seg: segments as usize };
    let mut room = vec![width; m.pos.len()];
    // how a cap is filled: 0 = domed, 1 = one fan around its top, 2 = flat fan
    let mut plain = vec![0u8; m.pos.len()];
    for round in 0.. {
        // the last resort leaves the crowded places sharp, in the end all of them, which is the input again
        let shrink = match round { 0..=24 => 0.7, _ => 0.0 };
        if round > 60 { room.fill(0.0); }
        match b.build(&room, &plain) {
            Ok(m) => return Ok(m),
            Err((bad, false)) => for v in bad { room[v as usize] *= shrink; },
            // needle tips fold a domed cap however small it is
            Err((bad, true)) => for v in bad { if plain[v as usize] < 2 { plain[v as usize] += 1; } else { room[v as usize] *= shrink; } },
        }
    }
    unreachable!()
}

/// corners of each vertex counter-clockwise, starting at a sharp or open edge; empty where the vertex must not move
fn fans(m: &Mesh, opp: &[u32], sharp: &[bool]) -> Vec<Vec<u32>> {
    let mut count = vec![0u32; m.pos.len()];
    let mut first = vec![NONE; m.pos.len()];
    for (c, &v) in m.tri.as_flattened().iter().enumerate() {
        count[v as usize] += 1;
        if sharp[c] || sharp[pv(c)] { first[v as usize] = c as u32; }
    }
    par::map(m.pos.len(), |v| {
        if first[v] == NONE { return vec![]; }
        // back to an open edge if there is one, else to a sharp one
        let (mut c, mut open, mut start) = (first[v] as usize, false, first[v] as usize);
        loop {
            if sharp[c] { start = c; }
            if opp[c] == NONE { start = c; open = true; break; }
            c = nx(opp[c] as usize);
            if c == first[v] as usize { break; }
        }
        let mut fan = vec![start as u32];
        let mut c = start;
        while opp[pv(c)] != NONE && opp[pv(c)] as usize != start { c = opp[pv(c)] as usize; fan.push(c as u32); }
        let edges = fan.iter().filter(|&&c| sharp[c as usize]).count();
        // several fans at one vertex, or one sharp edge ending here
        if fan.len() != count[v] as usize || !open && edges < 2 { vec![] } else { fan }
    })
}

struct Bevel<'a> { m: &'a Mesh, opp: Vec<u32>, normal: Vec<V3>, sharp: Vec<bool>, fans: Vec<Vec<u32>>, seg: usize }
/// what grows while building: vertices with the old vertex they come from and a value per corner attribute float
struct Out<'a> { pos: Vec<V3>, from: Vec<u32>, row: Vec<f32>, cols: Vec<&'a Attr>, st: usize, tri: Vec<[u32; 3]>, face: Vec<u32> }
impl Out<'_> {
    fn vert(&mut self, p: V3, from: u32, row: &[f32]) -> u32 { self.pos.push(p); self.from.push(from); self.row.extend_from_slice(row); self.pos.len() as u32 - 1 }
    fn row(&self, i: u32) -> &[f32] { &self.row[i as usize * self.st..(i as usize + 1) * self.st] }
    fn mix(&self, a: u32, b: u32, t: f32) -> Vec<f32> { self.row(a).iter().zip(self.row(b)).map(|(a, b)| a + (b - a) * t).collect() }
    fn tri(&mut self, t: [u32; 3], face: u32) { if t[0] != t[1] && t[1] != t[2] && t[2] != t[0] { self.tri.push(t); self.face.push(face); } }
    /// split along the shorter diagonal
    fn quad(&mut self, q: [u32; 4], face: u32) {
        let d = |i: usize, j: usize| (self.pos[q[i] as usize] - self.pos[q[j] as usize]).len2();
        let k = (d(1, 3) < d(0, 2)) as usize;
        self.tri([q[k], q[k + 1], q[k + 2]], face);
        self.tri([q[k], q[k + 2], q[(k + 3) % 4]], face);
    }
    /// values of an old triangle's corner attributes, continued in its plane to p
    fn read(&self, m: &Mesh, f: usize, p: V3) -> Vec<f32> {
        let [a, b, c] = m.corners(f);
        let (e, g) = (b - a, c - a);
        let n = e.cross(g);
        let d = n.len2().max(1e-38);
        let (v, w) = ((p - a).cross(g).dot(n) / d, e.cross(p - a).dot(n) / d);
        self.cols.iter().flat_map(|x| (0..x.n).map(move |k| { let s = |i: usize| at(x, f * 3 + i)[k]; s(0) + (s(1) - s(0)) * v + (s(2) - s(0)) * w })).collect()
    }
}
fn slerp(a: V3, b: V3, t: f32) -> V3 {
    let g = angle(a, b);
    if g < 1e-3 { a.lerp(b, t).norm() } else { ((a * ((1.0 - t) * g).sin() + b * (t * g).sin()) / g.sin()).norm() }
}

impl Bevel<'_> {
    /// the bevelled mesh, or the old vertices around triangles that had no room
    fn build(&self, room: &[f32], plain: &[u8]) -> Result<Mesh, (Vec<u32>, bool)> {
        let (m, seg) = (self.m, self.seg);
        let cols: Vec<&Attr> = m.attrs.iter().filter(|a| a.dom == Dom::Corner).collect();
        let st = cols.iter().map(|a| a.n).sum();
        let mut o = Out { pos: m.pos.clone(), from: (0..m.pos.len() as u32).collect(), row: vec![0.0; m.pos.len() * st], cols, st, tri: vec![], face: vec![] };
        let mut of = m.tri.as_flattened().to_vec();
        // the profile where a sharp edge leaves a vertex, from its right side to its left; keyed by the half-edge that leaves
        let mut arcs: std::collections::HashMap<u32, Vec<u32>> = Default::default();
        for v in 0..m.pos.len() {
            let fan = &self.fans[v];
            if fan.is_empty() || room[v] <= 0.0 { continue; }
            let open = self.opp[fan[0] as usize] == NONE;
            let starts: Vec<usize> = (0..fan.len()).filter(|&i| i == 0 || self.sharp[fan[i] as usize]).collect();
            // one new vertex per side
            let sides: Vec<(u32, V3)> = starts.iter().enumerate().map(|(i, &s)| {
                let (a, b) = (fan[s] as usize, fan[starts.get(i + 1).copied().unwrap_or(fan.len()) - 1] as usize);
                let p = m.pos[v] + self.inset(v, a, b, room[v]);
                let id = o.vert(p, v as u32, &o.read(m, a / 3, p));
                for &c in &fan[s..starts.get(i + 1).copied().unwrap_or(fan.len())] { of[c as usize] = id; }
                (id, (self.normal[a / 3] + self.normal[b / 3]).norm())
            }).collect();
            let edges: Vec<usize> = (open as usize..starts.len()).collect();
            let half = |e: usize| angle(self.normal[fan[starts[e]] as usize / 3], self.normal[self.opp[fan[starts[e]] as usize] as usize / 3]) * 0.5;
            // two edges passing through share one profile
            let through = !open && edges.len() == 2;
            let mut ring: Vec<(u32, V3)> = vec![];
            for &e in &edges {
                let (h, k) = (fan[starts[e]], (e + starts.len() - 1) % starts.len());
                let (r, l) = (sides[k].0, sides[e].0);
                let ids = if through && e == 1 { let mut a = arcs[&fan[starts[0]]].clone(); a.reverse(); a } else {
                    let w = (if through { (half(0) + half(1)) * 0.5 } else { half(e) }).cos().max(0.05);
                    // the tangents of both sides meet on the old edge, level with the two ends
                    let (old, a, c) = (m.pos[v], o.pos[r as usize], o.pos[l as usize]);
                    let d = (m.pos[m.tri[h as usize / 3][nx(h as usize) % 3] as usize] - old).norm();
                    // (never behind the corner: at a narrow notch that is the other edge's side)
                    let peak = old + d * ((a + c - old * 2.0).dot(d) * 0.5).max(0.0);
                    let mut ids = vec![r];
                    for i in 1..seg {
                        let t = i as f32 / seg as f32;
                        let (a, b, c) = ((1.0 - t) * (1.0 - t), 2.0 * t * (1.0 - t) * w, t * t);
                        let p = (o.pos[r as usize] * a + peak * b + o.pos[l as usize] * c) / (a + b + c);
                        ids.push(o.vert(p, v as u32, &o.mix(r, l, t)));
                    }
                    ids.push(l);
                    ids
                };
                for (i, &id) in ids[..seg].iter().enumerate() { ring.push((id, slerp(sides[k].1, sides[e].1, i as f32 / seg as f32))); }
                arcs.insert(h, ids);
            }
            if open { ring.push(sides[sides.len() - 1]); }
            if if open { edges.len() > 1 } else { edges.len() > 2 } { self.cap(&mut o, v, &ring, fan[0] / 3, plain[v]); }
        }
        // the old triangles in their new places; a corner remembers which old corner its values come from
        let mut tri: Vec<[(u32, u32); 3]> = of.chunks_exact(3).enumerate().map(|(f, t)| [0, 1, 2].map(|k| (t[k], (f * 3 + k) as u32))).collect();
        let tight = self.settle(&o.pos, &mut tri);
        let mut bad: Vec<u32> = tight.iter().flat_map(|&f| tri[f]).map(|(v, _)| o.from[v as usize]).collect();
        for h in (0..self.opp.len()).filter(|&h| self.sharp[h] && h < self.opp[h] as usize) {
            let g = self.opp[h] as usize;
            let (v, w) = (of[h], of[nx(h)]);
            let (ov, ow) = (o.from[v as usize], o.from[w as usize]);
            let flat = |id: u32| vec![id; seg + 1];
            let a = arcs.get(&(h as u32)).cloned().unwrap_or_else(|| flat(ov));
            let b = arcs.get(&(g as u32)).cloned().unwrap_or_else(|| flat(ow));
            let along = m.pos[ow as usize] - m.pos[ov as usize];
            for k in [0, seg] { if (o.pos[b[seg - k] as usize] - o.pos[a[k] as usize]).dot(along) < 0.02 * along.len2() { bad.extend([ov, ow]); } }
            for k in 0..seg { o.quad([a[k], b[seg - k], b[seg - k - 1], a[k + 1]], h as u32 / 3); }
        }
        bad.sort_unstable();
        bad.dedup();
        bad.retain(|&v| room[v as usize] > 0.0 && !self.fans[v as usize].is_empty());
        if !bad.is_empty() { return Err((bad, false)); }
        let (o, m) = self.finish(o, tri);
        // two roundings at one old vertex can still run through each other; pieces that overlapped before may go on doing so
        let mut by: Vec<(u32, u32)> = m.tri.iter().enumerate().flat_map(|(f, t)| t.map(|v| (o[v as usize], f as u32))).collect();
        by.sort_unstable();
        by.dedup();
        let groups: Vec<&[(u32, u32)]> = by.chunk_by(|a, b| a.0 == b.0).collect();
        let kept = self.m.tri.len();
        let hit = par::map(groups.len(), |i| {
            let g = groups[i];
            g.iter().enumerate().any(|(k, a)| a.1 as usize >= kept && g[..k].iter().any(|b| cuts(m.corners(a.1 as usize), m.corners(b.1 as usize))))
        });
        let bad: Vec<u32> = groups.iter().zip(hit).filter(|(g, h)| *h && room[g[0].0 as usize] > 0.0 && !self.fans[g[0].0 as usize].is_empty()).map(|(g, _)| g[0].0).collect();
        if bad.is_empty() { Ok(m) } else { Err((bad, true)) }
    }

    /// how far the side between the edges leaving corner a and ending corner b moves in from its vertex
    fn inset(&self, v: usize, a: usize, b: usize, w: f32) -> V3 {
        let m = self.m;
        let to = |c: usize| (m.pos[m.tri[c / 3][c % 3] as usize] - m.pos[v]).norm();
        let (na, nb) = (self.normal[a / 3], self.normal[b / 3]);
        let (ua, ub) = (na.cross(to(nx(a))), to(pv(b)).cross(nb));
        // open edges stay where they are, sharp ones move by w
        let (wa, wb) = (if self.sharp[a] { w } else { 0.0 }, if self.sharp[pv(b)] { w } else { 0.0 });
        let n = (na + nb).norm();
        let det = ua.dot(ub.cross(n));
        let x = if det.abs() < 1e-3 && ua.dot(ub) > 0.0 { (ua * wa + ub * wb).norm() * wa.max(wb) } else { (ub.cross(n) * wa + n.cross(ua) * wb) / if det.abs() < 1e-3 { 1e-3 } else { det } };
        // a needle's tip would run far down its length, and behind a narrow notch the sides meet far away
        let far = if x.dot(to(nx(a)) + to(pv(b))) < 0.0 { 1.5 } else { 8.0 };
        x * (far * w / x.len().max(1e-30)).min(1.0)
    }

    /// closes the ring of profiles around a vertex
    fn cap(&self, o: &mut Out, v: usize, ring: &[(u32, V3)], face: u32, plain: u8) {
        let l = ring.len();
        let up = ring.iter().fold(V3::default(), |a, r| a + r.1).norm();
        let p = |o: &Out, i: usize| o.pos[ring[i % l].0 as usize];
        if self.seg == 1 || plain == 2 {
            // the fan whose worst triangle faces out most
            let worst = |s: usize| (1..l - 1).map(|i| (p(o, s + i) - p(o, s)).cross(p(o, s + i + 1) - p(o, s)).dot(up)).fold(f32::INFINITY, f32::min);
            let s = (0..l).max_by(|&a, &b| worst(a).total_cmp(&worst(b)).then(b.cmp(&a))).unwrap();
            for i in 1..l - 1 { o.tri([ring[s].0, ring[(s + i) % l].0, ring[(s + i + 1) % l].0], face); }
            return;
        }
        // Top of the cap: on the line from the old corner to the middle of the ring, where arcs that leave the ring along the
        // strips arrive flat. On a circular arc the chord is square to the sum of the two end normals.
        let old = self.m.pos[v];
        let down = (0..l).fold(V3::default(), |a, i| a + p(o, i)) / l as f32 - old;
        let (mut num, mut den) = (0.0, 0.0);
        for (i, r) in ring.iter().enumerate() { let n = (r.1 + up).norm(); let a = down.dot(n); num += a * (p(o, i) - old).dot(n); den += a * a; }
        let first = if den > 1e-6 * down.len2() { (num / den).clamp(0.0, 1.0) } else { 0.6 };
        // where bulges and hollows meet there is no such sphere: then the height at which the fan folds least
        let worst = |t: f32| (0..l).map(|i| {
            let (a, b) = (p(o, i), p(o, i + 1));
            (b - a).cross(old + down * t - a).norm().dot((ring[i].1 + ring[(i + 1) % l].1).norm())
        }).fold(1.0, f32::min);
        let mut best = (worst(first), first);
        if best.0 < 0.7 { for i in 0..=24 { let t = i as f32 / 16.0; let w = worst(t); if w > best.0 + 0.01 { best = (w, t); } } }
        let top = old + down * best.1;
        let mean: Vec<f32> = (0..o.st).map(|k| ring.iter().map(|r| o.row(r.0)[k]).sum::<f32>() / l as f32).collect();
        let top = o.vert(top, v as u32, &mean);
        let rings = if plain > 0 { 1 } else { self.seg / 2 };
        let mut outer: Vec<u32> = ring.iter().map(|r| r.0).collect();
        for j in 1..rings {
            let t = j as f32 / rings as f32;
            let inner: Vec<u32> = ring.iter().map(|&(id, n)| {
                let (a, b) = (o.pos[id as usize], o.pos[top as usize]);
                let e = b - a;
                // cubic with the length of tangents that makes it a circle
                let s = e.len() / (angle(n, up) * 0.25).cos().powi(2);
                let (ta, tb) = ((e - n * e.dot(n)).norm() * s, (e - up * e.dot(up)).norm() * s);
                let (t2, t3) = (t * t, t * t * t);
                let q = a + e * (3.0 * t2 - 2.0 * t3) + ta * (t3 - 2.0 * t2 + t) + tb * (t3 - t2);
                o.vert(q, v as u32, &o.mix(id, top, t))
            }).collect();
            for i in 0..l { o.quad([outer[i], outer[(i + 1) % l], inner[(i + 1) % l], inner[i]], face); }
            outer = inner;
        }
        for i in 0..l { o.tri([outer[i], outer[(i + 1) % l], top], face); }
    }

    /// Turns diagonals inside flat sides where moving the outline turned a triangle over; returns the triangles that stay wrong.
    fn settle(&self, pos: &[V3], tri: &mut [[(u32, u32); 3]]) -> Vec<usize> {
        let good = |t: &[(u32, u32); 3], n: V3| {
            let [a, b, c] = t.map(|v| pos[v.0 as usize]);
            let x = (b - a).cross(c - a);
            x.dot(n) > 1e-4 * (b - a).len2().max((c - a).len2()).max((c - b).len2())
        };
        // what was a sliver before may stay one
        let wrong = |tri: &[[(u32, u32); 3]]| (0..tri.len()).filter(|&f| self.normal[f] != V3::default() && !good(&tri[f], self.normal[f]) && tri[f].iter().any(|v| pos[v.0 as usize] != self.m.pos[self.m.tri[v.1 as usize / 3][v.1 as usize % 3] as usize])).collect::<Vec<_>>();
        let mut bad = wrong(tri);
        for _ in 0..16 {
            if bad.is_empty() { return bad; }
            let flat: Vec<[u32; 3]> = tri.iter().map(|t| t.map(|v| v.0)).collect();
            let opp = opposite(&flat, pos.len());
            let mut done = vec![false; tri.len()];
            let mut any = false;
            for &f in &bad {
                for c in f * 3..f * 3 + 3 {
                    let g = opp[c];
                    if g == NONE { continue; }
                    let (g, h) = (g as usize, g as usize / 3);
                    if done[f] || done[h] || self.normal[f].dot(self.normal[h]) < 0.9999 { continue; }
                    let at = |c: usize| tri[c / 3][c % 3];
                    let (a, b) = ([at(pv(c)), at(c), at(pv(g))], [at(pv(g)), at(nx(c)), at(pv(c))]);
                    let n = self.normal[f];
                    // better, if not yet right: the least height counts
                    let low = |x: &[(u32, u32); 3], y: &[(u32, u32); 3]| [x, y].map(|t| { let [a, b, c] = t.map(|v| pos[v.0 as usize]); (b - a).cross(c - a).dot(n) }).into_iter().fold(f32::INFINITY, f32::min);
                    if low(&a, &b) <= low(&tri[f], &tri[h]) { continue; }
                    (tri[f], tri[h], done[f], done[h], any) = (a, b, true, true, true);
                }
            }
            bad = wrong(tri);
            if !any { break; }
        }
        bad
    }

    /// the mesh, and the old vertex behind each new one
    fn finish(&self, o: Out, old: Vec<[(u32, u32); 3]>) -> (Vec<u32>, Mesh) {
        let m = self.m;
        let mut map = vec![NONE; o.pos.len()];
        let (mut pos, mut from) = (vec![], vec![]);
        let mut id = |v: u32| { if map[v as usize] == NONE { map[v as usize] = pos.len() as u32; pos.push(o.pos[v as usize]); from.push(o.from[v as usize]); } map[v as usize] };
        let tri: Vec<[u32; 3]> = old.iter().map(|t| t.map(|v| v.0)).chain(o.tri.iter().copied()).map(|t| t.map(&mut id)).collect();
        let mut rows: Vec<f32> = Vec::with_capacity(tri.len() * 3 * o.st);
        if o.st > 0 {
            for t in &old { for &(v, c) in t { rows.extend(o.read(m, c as usize / 3, o.pos[v as usize])); } }
            for t in &o.tri { for &v in t { rows.extend_from_slice(o.row(v)); } }
        }
        let mut out = Mesh::new(pos, tri);
        let mut col = 0;
        for a in &m.attrs {
            let d = match a.dom {
                Dom::Vert => from.iter().flat_map(|&v| at(a, v as usize)).copied().collect(),
                Dom::Face => (0..old.len() as u32).chain(o.face.iter().copied()).flat_map(|f| at(a, f as usize)).copied().collect(),
                Dom::Corner => { col += a.n; rows.chunks_exact(o.st).flat_map(|r| &r[col - a.n..col]).copied().collect() }
            };
            out.set(&a.name, a.dom, a.n, d);
        }
        (from, out)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{check, hull, shapes::*};
    #[test]
    fn box_corner_is_a_sphere() {
        for (n, seg) in [(1, 1), (1, 2), (1, 5), (3, 4), (1, 16)] {
            let mut b = grid_box(n);
            b.set("uv", Dom::Corner, 2, b.tri.as_flattened().iter().flat_map(|&v| [b.pos[v as usize].x, b.pos[v as usize].z]).collect());
            b.set("mat", Dom::Face, 1, vec![2.0; b.tri.len()]);
            let r = 0.1;
            let o = bevel(&b, r, seg, 30.0).unwrap();
            o.check().unwrap();
            assert!(check(&o).ok(), "{n} {seg}: {:?}", check(&o));
            // every vertex lies on the box of spheres of radius r
            for p in &o.pos {
                let q = p.abs() - V3::splat(0.5 - r);
                let d = q.max(V3::default()).len() - r;
                assert!(d.abs() < 0.0015, "{n} {seg}: {p:?} is {d} off");
            }
            // inner cube, six slabs, twelve quarter cylinders, one sphere
            let round = 0.512 + 6.0 * 0.064 + 12.0 * 0.8 * std::f32::consts::FRAC_PI_4 * 0.01 + 4.0 / 3.0 * std::f32::consts::PI * 0.001;
            assert!(seg < 16 || (volume(&o) - round).abs() < 1e-3, "{} {round}", volume(&o));
            assert!(o.attr("mat").unwrap().data.iter().all(|&x| x == 2.0));
            for (c, uv) in o.attr("uv").unwrap().data.chunks(2).take(b.tri.len() * 3).enumerate() {
                let p = o.pos[o.tri[c / 3][c % 3] as usize];
                assert!((uv[0] - p.x).abs() + (uv[1] - p.z).abs() < 1e-5);
            }
        }
    }
    #[test]
    fn hard_surface_props() {
        let l = [(0.0, 0.0), (2.0, 0.0), (2.0, 1.0), (1.0, 1.0), (1.0, 2.0), (0.0, 2.0)];
        let plus: Vec<(f32, f32)> = [(1, 0), (2, 0), (2, 1), (3, 1), (3, 2), (2, 2), (2, 3), (1, 3), (1, 2), (0, 2), (0, 1), (1, 1)].map(|(x, y)| (x as f32, y as f32)).to_vec();
        let stairs = [(0.0, 0.0), (3.0, 0.0), (3.0, 1.0), (2.0, 1.0), (2.0, 2.0), (1.0, 2.0), (1.0, 3.0), (0.0, 3.0)];
        let turn = |n: usize, f: &dyn Fn(usize) -> f32| (0..n).map(|i| { let (s, c) = (i as f32 / n as f32 * std::f32::consts::TAU).sin_cos(); (f(i) * c, f(i) * s) }).collect::<Vec<_>>();
        let star = turn(10, &|i| if i % 2 == 0 { 1.0 } else { 0.45 });
        let gear = turn(48, &|i| if i % 4 < 2 { 1.0 } else { 0.85 });
        let mut shapes = vec![("L", prism(&l, 1.0)), ("plus", prism(&plus, 0.5)), ("stairs", prism(&stairs, 2.0)), ("star", prism(&star, 0.4)), ("gear", prism(&gear, 0.3)), ("cylinder", prism(&turn(40, &|_| 1.0), 1.0)), ("wedge", prism(&[(0.0, 0.0), (2.0, 0.0), (0.0, 0.4)], 1.0))];
        let solid = |p: &[[f32; 3]]| hull(&p.iter().map(|&p| V3::from(p)).collect::<Vec<_>>(), 0).unwrap();
        shapes.push(("octahedron", solid(&[[1.0, 0.0, 0.0], [-1.0, 0.0, 0.0], [0.0, 1.0, 0.0], [0.0, -1.0, 0.0], [0.0, 0.0, 1.0], [0.0, 0.0, -1.0]])));
        let g = 1.618;
        shapes.push(("icosahedron", solid(&[[0.0, 1.0, g], [0.0, 1.0, -g], [0.0, -1.0, g], [0.0, -1.0, -g], [1.0, g, 0.0], [1.0, -g, 0.0], [-1.0, g, 0.0], [-1.0, -g, 0.0], [g, 0.0, 1.0], [g, 0.0, -1.0], [-g, 0.0, 1.0], [-g, 0.0, -1.0]])));
        shapes.push(("pyramid", solid(&[[1.0, 1.0, 0.0], [1.0, -1.0, 0.0], [-1.0, 1.0, 0.0], [-1.0, -1.0, 0.0], [0.0, 0.0, 1.5]])));
        for (name, s) in &shapes {
            assert!(check(s).ok(), "{name} itself");
            for (w, seg) in [(0.03, 1), (0.03, 3), (0.05, 4), (0.4, 3), (5.0, 2)] {
                let o = bevel(s, w, seg, 30.0).unwrap();
                let h = check(&o);
                // no face points against its neighbours by more than a sharp edge would
                let opp = opposite(&o.tri, o.pos.len());
                let fold = (0..opp.len()).map(|c| o.cross(c / 3).norm().dot(o.cross(opp[c] as usize / 3).norm())).fold(1.0, f32::min);
                println!("{name} {w} x{seg}: {} to {} triangles, volume {:.4} to {:.4}, sharpest {fold:.2}, crossings {}", s.tri.len(), o.tri.len(), volume(s), volume(&o), h.self_intersections);
                assert!(h.open_edges + h.nonmanifold_edges + h.flipped + h.duplicate + h.components == 1, "{name} {w} {seg}: {h:?}");
                if w <= 0.05 { assert!(h.ok() && fold > -0.5 && o.tri.len() > s.tri.len() && (volume(&o) / volume(s) - 1.0).abs() < 0.08, "{name} {w} {seg}: {h:?}"); }
            }
        }
    }
    #[test]
    fn narrow_tips_and_notches_are_rounded() {
        for n in [20, 80, 200] {
            let star: Vec<(f32, f32)> = (0..n).map(|i| { let (s, c) = (i as f32 / n as f32 * std::f32::consts::TAU).sin_cos(); let r = if i % 2 == 0 { 1.0 } else { 0.8 }; (c * r, s * r) }).collect();
            let m = prism(&star, 0.5);
            for w in [0.002, 0.02] {
                let b = bevel(&m, w, 4, 30.0).unwrap();
                assert!(check(&b).ok() && b.tri.len() > m.tri.len() * 15, "{n} {w}: {} {:?}", m.tri.len(), check(&b));
            }
        }
    }
    #[test]
    fn open_smooth_and_broken_meshes() {
        let t = torus(30, 12);
        assert_eq!(bevel(&t, 0.01, 2, 60.0).unwrap(), t); // nothing sharp, nothing changes
        // a folded sheet: the fold is rounded, the outline stays on its lines
        let s = Mesh::new([[0.0, 0.0, 0.0], [1.0, 0.0, 0.0], [1.0, 2.0, 0.0], [0.0, 2.0, 0.0], [0.0, 0.0, 1.0], [0.0, 2.0, 1.0]].map(V3::from).to_vec(), vec![[0, 1, 2], [0, 2, 3], [0, 3, 5], [0, 5, 4]]);
        let o = bevel(&s, 0.1, 4, 30.0).unwrap();
        assert!(check(&o).flipped + check(&o).nonmanifold_edges == 0 && o.tri.len() == 12 && o.pos.iter().all(|p| p.y == 0.0 || p.y == 2.0), "{o:?}");
        let mut g = grid_box(2);
        g.tri.push(g.tri[0]);
        g.tri.push([0, 0, 1]);
        g.tri[7].swap(0, 1);
        bevel(&g, 0.1, 3, 20.0).unwrap().check().unwrap();
        assert!(bevel(&g, 0.1, 0, 30.0).is_err() && bevel(&g, -1.0, 1, 30.0).is_err() && bevel(&g, 1.0, 1, f32::NAN).is_err());
    }
}
