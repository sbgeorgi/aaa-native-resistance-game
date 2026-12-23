//! Triangle soup to signs on the lattice.
//!
//! Vertices snap to 1/2048 voxel, so ray tests are exact integer arithmetic. The boundary of any set of oriented triangles is a
//! sum of closed loops; coning every loop closes the soup, after which the number of shells around a lattice point is an exact
//! integer that a single sweep along x finds. The other two axes only say where the surface cuts the lattice.
use crate::grid::{bits, key, need, offset, unkey, Cross, Frame, Grid, Herm, MAX_AXIS, MAX_BLOCKS};
use crate::util::{sort, Uf};
use base::{bail, par, v3, Mesh, Res, V3};
use std::borrow::Cow;
use std::collections::HashMap;

/// snapped units per voxel
const C: i64 = 4096;
const FLIP: u32 = 1 << 31;
/// share of the surface that may vanish (sheets, parts thinner than a voxel) before it is an error
const LOST: f64 = 0.05;

pub struct Soup<'a> {
    pos: Cow<'a, [V3]>,
    q: Vec<[i32; 3]>,
    tri: Cow<'a, [[u32; 3]]>,
    /// per triangle: its part, and per part: 1, -1 = turned inside out, 0 = a sheet with no inside
    of: Vec<u32>,
    state: Vec<i8>,
    parts: Vec<Part>,
    frame: Frame,
}

struct Part { chain: u64, vol: f64, area: f64, cap: f64 }

/// a triangle crossing a lattice edge
#[derive(Clone, Copy)]
struct Hit {
    /// block key << 11 | axis << 9 | lower point
    e: u64,
    t: f32,
    /// FLIP set: leaves the solid going up the axis
    tri: u32,
}

/// four numbers as one sort key, first one first
fn wide(v: [u32; 4]) -> u128 { v.iter().fold(0, |w, &v| w << 32 | v as u128) }
fn mix(v: u64) -> u64 { let v = (v ^ v >> 32).wrapping_mul(0xd6e8feb86659fd93); (v ^ v >> 32).wrapping_mul(0xa0761d6478bd642f) ^ v >> 29 }

/// Position in 1/C voxel, always odd: a face lying exactly in a lattice plane would count as inside for one sweep and outside for
/// another. Ties go towards 0, so mirrored stays mirrored. A vertex no triangle uses may lie anywhere: it is clamped instead of wrapping.
fn snap(f: &Frame, p: V3) -> [i32; 3] {
    [0, 1, 2].map(|a| {
        let u = ((p[a] as f64 / f.voxel - 0.5 - f.base[a]) * C as f64).round().clamp(2.0, 5.4e8) as i32;
        if u & 1 == 1 { u } else if p[a] > 0.0 { u - 1 } else { u + 1 }
    })
}

/// for each vertex of `rim` the nearest earlier one of its group within half a voxel, else itself
fn stand_ins(rim: &[u32], q: &[[i32; 3]], group: impl Fn(u32) -> u32) -> HashMap<u32, u32> {
    let r = C as i32 / 2;
    let mut cells: HashMap<(u32, [i32; 3]), Vec<u32>> = HashMap::new();
    let mut rep = HashMap::with_capacity(rim.len());
    for &v in rim {
        let p = q[v as usize];
        let (g, c) = (group(v), p.map(|x| x / r));
        let d2 = |o: u32| (0..3).map(|k| (q[o as usize][k] - p[k]) as i64).map(|d| d * d).sum::<i64>();
        let best = (0..27).flat_map(|d| { let o = offset(d); cells.get(&(g, [c[0] + o[0], c[1] + o[1], c[2] + o[2]])).into_iter().flatten() })
            .map(|&o| (d2(o), o)).filter(|o| o.0 <= (r as i64).pow(2)).min();
        rep.insert(v, best.map_or(v, |b| b.1));
        if best.is_none() { cells.entry((g, c)).or_default().push(v); }
    }
    rep
}

impl<'a> Soup<'a> {
    pub fn new(m: &'a Mesh, voxel: f32) -> Res<Soup<'a>> {
        m.check()?;
        if m.tri.is_empty() { bail!("remesh: the mesh has no triangles"); }
        if m.tri.len() >= 1 << 29 { bail!("remesh: {} triangles is more than the 536 M it can index", m.tri.len()); }
        let mut lo = V3::splat(f32::INFINITY);
        let mut hi = -lo;
        for t in &m.tri { for &v in t { lo = lo.min(m.pos[v as usize]); hi = hi.max(m.pos[v as usize]); } }
        check_scale("remesh", lo, hi, voxel)?;
        let frame = Frame::new(lo, voxel);
        let q = par::fill(m.pos.len(), 8192, |i| snap(&frame, m.pos[i]));
        let mut s = Soup { pos: Cow::Borrowed(&m.pos), q, tri: Cow::Borrowed(&m.tri), of: vec![], state: vec![], parts: vec![], frame };
        let mut parts = s.parts(usize::MAX);
        let fits = |parts: &[Part]| -> Res<()> {
            let n = parts.iter().map(|p| p.area + p.cap).sum::<f64>() * 3.0;
            if n > 2.4e7 { bail!("remesh: voxel {voxel} gives about {:.0} M triangles, the limit is 24 M; use voxel >= {}", n * 1e-6, up(voxel as f64 * (n / 2.4e7).sqrt())); }
            Ok(())
        };
        fits(&parts)?;
        // open, or so thin that front and back cancel (a mesh exported two-sided)
        let open: Vec<bool> = parts.iter().map(|p| p.chain != 0 || p.vol.abs() < p.area * 0.01).collect();
        if open.contains(&true) {
            let caps = s.close(&open);
            parts = s.parts(caps);
            fits(&parts)?;
        }
        let area: f64 = parts.iter().map(|p| p.area).sum();
        if area == 0.0 { bail!("remesh: every triangle is smaller than voxel {voxel} can show or has no area"); }
        // the caps of a sheet are about as large as itself, so they enclose nothing meant
        s.state = parts.iter().map(|p| (p.cap <= 0.75 * p.area) as i8).collect();
        let sheets: f64 = parts.iter().zip(&s.state).filter(|p| *p.1 == 0).map(|p| p.0.area).sum();
        if sheets > LOST * area {
            bail!("remesh: {} of {} parts are open sheets with nothing inside ({:.0}% of the surface); give them thickness (solidify/extrude) or leave them out",
                s.state.iter().filter(|&&v| v == 0).count(), parts.len(), sheets / area * 100.0);
        }
        s.parts = parts;
        s.turn();
        Ok(s)
    }

    /// connected parts with their sums; triangles from `caps` on count as caps. Area is in voxel^2, volume in voxel^3.
    fn parts(&mut self, caps: usize) -> Vec<Part> {
        let (q, tri) = (&self.q, &self.tri);
        let mut uf = Uf::new(q.len());
        for t in tri.iter() { uf.join(t[0], t[1]); uf.join(t[0], t[2]); }
        // each directed edge adds a random number that its reverse takes away: 0 = every edge is matched
        let sums = par::fill(tri.len(), 4096, |i| {
            let p = tri[i].map(|v| q[v as usize]);
            let h = p.map(|p| mix(mix(p[0] as u64 | (p[1] as u64) << 32).wrapping_add(p[2] as u64)));
            let edge = |a: u64, b: u64| if a < b { mix(a ^ b.rotate_left(17)) } else if a > b { mix(b ^ a.rotate_left(17)).wrapping_neg() } else { 0 };
            let chain = edge(h[0], h[1]).wrapping_add(edge(h[1], h[2])).wrapping_add(edge(h[2], h[0]));
            let f = p.map(|p| p.map(|v| v as f64 / C as f64));
            let d = |a: usize, b: usize| f[a][b] - f[0][b];
            let n = [d(1, 1) * d(2, 2) - d(1, 2) * d(2, 1), d(1, 2) * d(2, 0) - d(1, 0) * d(2, 2), d(1, 0) * d(2, 1) - d(1, 1) * d(2, 0)];
            let area = (n[0] * n[0] + n[1] * n[1] + n[2] * n[2]).sqrt() * 0.5;
            (chain, area, n.map(|v| v / 6.0))
        });
        let mut id = vec![u32::MAX; q.len()];
        let mut parts: Vec<Part> = vec![];
        let mut origin = vec![];
        self.of = Vec::with_capacity(tri.len());
        for (i, (t, s)) in tri.iter().zip(&sums).enumerate() {
            let r = uf.find(t[0]) as usize;
            if id[r] == u32::MAX {
                id[r] = parts.len() as u32;
                origin.push(q[r]);
                parts.push(Part { chain: 0, vol: 0.0, area: 0.0, cap: 0.0 });
            }
            let p = &mut parts[id[r] as usize];
            let (a, o) = (q[t[0] as usize], origin[id[r] as usize]);
            p.chain = p.chain.wrapping_add(s.0);
            p.vol += (0..3).map(|k| (a[k] - o[k]) as f64 / C as f64 * s.2[k]).sum::<f64>();
            if i < caps { p.area += s.1; } else { p.cap += s.1; }
            self.of.push(id[r]);
        }
        parts
    }

    /// Welds the open parts, drops their doubled faces, makes neighbours agree on a side and closes every boundary loop. Returns the
    /// index of the first cap.
    fn close(&mut self, open: &[bool]) -> usize {
        let (mut good, mut bad) = (vec![], vec![]);
        for (t, &p) in self.tri.iter().zip(&self.of) { if open[p as usize] { bad.push(*t); } else { good.push(*t); } }
        let mut used = vec![false; self.q.len()];
        for t in &bad { for &v in t { used[v as usize] = true; } }
        let used: Vec<u32> = (0..used.len() as u32).filter(|&v| used[v as usize]).collect();
        let q = &mut self.q;
        let pos = self.pos.to_mut();
        let parts = |n: usize| (0..n.div_ceil(16384)).map(move |c| c * 16384..n.min(c * 16384 + 16384));
        let mut to = vec![0; q.len()];
        for same in sort(parts(used.len()).map(|r| r.map(|i| (q[used[i] as usize], used[i])).collect()).collect(), |v| wide([v.0[0] as u32, v.0[1] as u32, v.0[2] as u32, v.1])).chunk_by(|a, b| a.0 == b.0) {
            for v in same { to[v.1 as usize] = same[0].1; }
        }
        let welded: Vec<[u32; 3]> = bad.iter().map(|t| t.map(|v| to[v as usize])).filter(|t| t[0] != t[1] && t[1] != t[2] && t[2] != t[0]).collect();
        let faces = sort(parts(welded.len()).map(|r| r.map(|i| { let mut t = welded[i]; t.sort_unstable(); (t, i as u32) }).collect()).collect(), |f| wide([f.0[0], f.0[1], f.0[2], f.1]));
        let mut first = vec![false; welded.len()];
        for same in faces.chunk_by(|a, b| a.0 == b.0) { first[same[0].1 as usize] = true; }
        let mut tri: Vec<[u32; 3]> = welded.iter().zip(&first).filter(|t| *t.1).map(|t| *t.0).collect();
        drop((faces, welded));

        // (low vertex, high vertex, triangle, corner << 1 | runs from high to low)
        let edges = sort(parts(tri.len()).map(|r| r.flat_map(|i| {
            let t = tri[i];
            (0..3u32).map(move |k| { let (a, b) = (t[k as usize], t[(k as usize + 1) % 3]); (a.min(b), a.max(b), i as u32, k << 1 | (a > b) as u32) })
        }).collect()).collect(), |e| wide([e.0, e.1, e.2, e.3]));
        let mut near = vec![[u32::MAX; 3]; tri.len()]; // across each corner's edge: triangle << 1 | must turn
        for g in edges.chunk_by(|a, b| (a.0, a.1) == (b.0, b.1)) {
            if let [a, b] = g {
                let turn = ((a.3 ^ b.3) & 1) ^ 1;
                near[a.2 as usize][a.3 as usize >> 1] = b.2 << 1 | turn;
                near[b.2 as usize][b.3 as usize >> 1] = a.2 << 1 | turn;
            }
        }
        let mut side = vec![2u32; tri.len()];
        let mut of = vec![0u32; tri.len()];
        let (mut patch, mut patches) = (vec![], 0);
        for s in 0..tri.len() {
            if side[s] != 2 { continue; }
            side[s] = 0;
            patch.clear();
            patch.push(s);
            let mut i = 0;
            while i < patch.len() {
                let t = patch[i];
                i += 1;
                for n in near[t].into_iter().filter(|&n| n != u32::MAX) {
                    let o = (n >> 1) as usize;
                    if side[o] == 2 { side[o] = side[t] ^ (n & 1); patch.push(o); }
                }
            }
            // keep the majority as it came
            let turned: usize = patch.iter().map(|&t| side[t] as usize).sum();
            for &t in &patch { of[t] = patches; if turned * 2 > patch.len() { side[t] ^= 1; } }
            patches += 1;
        }
        drop(near);
        for (t, &s) in tri.iter_mut().zip(&side) { if s == 1 { t.swap(1, 2); } }

        // Patches that leave the same edge open belong together. A closed one that only touches others stays by itself: it may be
        // wound the other way.
        let mut sum: Vec<(u32, i32)> = vec![];
        let mut left = |g: &[(u32, u32, u32, u32)], id: &[u32], f: &mut dyn FnMut(u32, i32)| {
            sum.clear();
            sum.extend(g.iter().map(|e| (id[of[e.2 as usize] as usize], if (e.3 & 1) ^ side[e.2 as usize] == 0 { 1 } else { -1 })));
            sum.sort_unstable();
            for s in sum.chunk_by(|a, b| a.0 == b.0) { let n = s.iter().map(|s| s.1).sum(); if n != 0 { f(s[0].0, n); } }
        };
        let mut uf = Uf::new(patches as usize);
        let mut group: Vec<u32> = (0..patches).collect();
        for g in edges.chunk_by(|a, b| (a.0, a.1) == (b.0, b.1)) {
            let mut one = None;
            left(g, &group, &mut |p, _| uf.join(*one.get_or_insert(p), p));
        }
        for p in 0..patches { group[p as usize] = uf.find(p); }
        // every group gets its own vertices
        let mut owner = vec![u32::MAX; q.len()];
        let mut copy: HashMap<(u32, u32), u32> = HashMap::new();
        for (t, &p) in tri.iter_mut().zip(&of) {
            let g = group[p as usize];
            for v in t {
                if owner[*v as usize] == u32::MAX { owner[*v as usize] = g; }
                if owner[*v as usize] == g { continue; }
                *v = *copy.entry((*v, g)).or_insert_with(|| { pos.push(pos[*v as usize]); q.push(q[*v as usize]); owner.push(g); q.len() as u32 - 1 });
            }
        }
        // what is left over on each edge, as directed edges; at every vertex as many leave as arrive
        let mut open = vec![];
        for e in edges.chunk_by(|a, b| (a.0, a.1) == (b.0, b.1)) {
            left(e, &group, &mut |g, net| {
                let [a, b] = [e[0].0, e[0].1].map(|v| if owner[v as usize] == g { v } else { copy[&(v, g)] });
                for _ in 0..net.abs() { open.push(if net > 0 { (a, b) } else { (b, a) }); }
            });
        }
        drop((edges, copy));
        // Boundary vertices within half a voxel stand for one another, so seams that nearly meet close along themselves. Groups that
        // share less than a quarter of their seams only happen to be near and must not be tied together.
        let mut rim: Vec<u32> = open.iter().map(|e| e.0).collect();
        rim.sort_unstable();
        rim.dedup();
        let rep = stand_ins(&rim, q, |_| 0);
        let mut seams: HashMap<(u32, u32), [Vec<u32>; 2]> = HashMap::new();
        let mut size: HashMap<u32, u32> = HashMap::new();
        for &(a, b) in &open {
            let (ra, rb, g) = (rep[&a], rep[&b], owner[a as usize]);
            *size.entry(g).or_default() += 1;
            if ra != rb { seams.entry((ra.min(rb), ra.max(rb))).or_default()[(ra < rb) as usize].push(g); }
        }
        let mut shared: HashMap<(u32, u32), u32> = HashMap::new();
        for [a, b] in seams.into_values() { for (a, b) in a.into_iter().zip(b) { if a != b { *shared.entry((a.min(b), a.max(b))).or_default() += 1; } } }
        for ((a, b), n) in shared { if n * 4 >= size[&a].min(size[&b]) { uf.join(a, b); } }
        for g in &mut owner { if *g != u32::MAX { *g = uf.find(*g); } }
        let rep = stand_ins(&rim, q, |v| owner[v as usize]);
        let solid = |t: &[u32; 3]| t[0] != t[1] && t[1] != t[2] && t[2] != t[0];
        let mut net: std::collections::BTreeMap<(u32, u32), i32> = Default::default();
        for &(a, b) in &open {
            let (ra, rb) = (rep[&a], rep[&b]);
            // two triangles move the edge onto its stand-ins; along a loop their other sides cancel
            tri.extend([[b, a, ra], [b, ra, rb]].iter().filter(|t| solid(t)));
            if ra != rb { *net.entry((ra.min(rb), ra.max(rb))).or_default() += if ra < rb { 1 } else { -1 }; }
        }
        let mut out: std::collections::BTreeMap<u32, Vec<u32>> = Default::default();
        for ((a, b), n) in net {
            let (a, b) = if n > 0 { (a, b) } else { (b, a) };
            for _ in 0..n.abs() { out.entry(a).or_default().push(b); }
        }
        let caps = tri.len();
        // walk; whenever the walk meets itself, cut that loop off and close it with a cone
        let mut on = HashMap::new();
        while let Some((&start, _)) = out.first_key_value() {
            let mut path = vec![start];
            on.clear();
            on.insert(start, 0);
            while let Some(next) = out.get_mut(path.last().unwrap()) {
                let v = next.pop().unwrap();
                if next.is_empty() { out.remove(path.last().unwrap()); }
                let Some(&s) = on.get(&v) else { on.insert(v, path.len()); path.push(v); continue; };
                let ring = &path[s..];
                let mid = ring.iter().fold([0f64; 3], |s, &v| { let p = pos[v as usize]; [s[0] + p.x as f64, s[1] + p.y as f64, s[2] + p.z as f64] }).map(|s| (s / ring.len() as f64) as f32);
                let c = pos.len() as u32;
                pos.push(mid.into());
                q.push(snap(&self.frame, mid.into()));
                for k in 0..ring.len() { tri.push([ring[(k + 1) % ring.len()], ring[k], c]); }
                for v in path.drain(s + 1..) { on.remove(&v); }
            }
        }
        let caps = good.len() + caps;
        good.append(&mut tri);
        self.tri = Cow::Owned(good);
        caps
    }

    /// Turns parts that are inside out. The outermost part around another, or the part itself, decides: whatever is wound against
    /// it is a cavity, and a shell turned as a whole keeps its cavities. A part that only crosses another is not inside it.
    fn turn(&mut self) {
        let parts = &self.parts;
        if parts.iter().zip(&self.state).all(|(p, &s)| s == 0 || p.vol >= 0.0) { return; }
        let size = |i: u32| parts[i as usize].vol.abs();
        let hits = self.hits(1);
        let rows: Vec<&[Hit]> = hits.chunk_by(|a, b| a.e >> 25 == b.e >> 25).collect();
        // per part: the larger parts that hold it at every hit (its own double is as large)
        let around = par::map(rows.len(), |r| {
            let mut open: [Vec<(u32, i32)>; 64] = std::array::from_fn(|_| vec![]);
            let mut around: HashMap<u32, Vec<u32>> = HashMap::new();
            for h in rows[r] {
                let (line, c) = (&mut open[(h.e & 511) as usize >> 3], self.of[(h.tri & !FLIP) as usize]);
                around.entry(c).and_modify(|a| a.retain(|o| line.iter().any(|l| l.0 == *o))).or_insert_with(|| line.iter().map(|l| l.0).filter(|&o| size(o) > size(c) * 1.001).collect());
                let step = if h.tri & FLIP == 0 { 1 } else { -1 };
                match line.iter().position(|l| l.0 == c) {
                    Some(i) => { line[i].1 += step; if line[i].1 == 0 { line.swap_remove(i); } }
                    None => line.push((c, step)),
                }
            }
            around
        });
        let mut all: HashMap<u32, Vec<u32>> = HashMap::new();
        for (c, a) in around.into_iter().flatten() { all.entry(c).and_modify(|b| b.retain(|o| a.contains(o))).or_insert(a); }
        let state = (0..parts.len() as u32).map(|c| {
            let top = all.get(&c).into_iter().flatten().copied().chain([c]).max_by(|&a, &b| size(a).total_cmp(&size(b)).then(b.cmp(&a))).unwrap();
            if parts[top as usize].vol < 0.0 { -self.state[c as usize] } else { self.state[c as usize] }
        }).collect();
        self.state = state;
    }

    /// hits with the lattice lines along the first `axes` axes, sorted
    fn hits(&self, axes: usize) -> Vec<Hit> {
        const GRAIN: usize = 4096;
        let small = par::map(self.tri.len().div_ceil(GRAIN), |c| {
            let (mut out, mut big) = (vec![], vec![]);
            for i in c * GRAIN..self.tri.len().min(c * GRAIN + GRAIN) {
                if self.state[self.of[i] as usize] == 0 { continue; }
                for a in 0..axes {
                    let (u, v) = (self.range(i, (a + 1) % 3), self.range(i, (a + 2) % 3));
                    if u.is_empty() || v.is_empty() { continue; }
                    if (u.end - u.start) * (v.end - v.start) > 4096 { big.extend(v.clone().step_by(16).map(|s| (i, a, s..v.end.min(s + 16)))); } else { self.cross(i, a, v, &mut out); }
                }
            }
            (out, big)
        });
        let (mut parts, big): (Vec<_>, Vec<_>) = small.into_iter().unzip();
        let big = big.concat();
        parts.extend(par::map(big.len(), |i| { let (mut out, (t, a, v)) = (vec![], big[i].clone()); self.cross(t, a, v, &mut out); out }));
        sort(parts, |h| (h.e as u128) << 64 | (h.t.to_bits() as u128) << 32 | h.tri as u128)
    }
    /// lattice planes across `axis` that triangle i reaches
    fn range(&self, i: usize, axis: usize) -> std::ops::Range<i64> {
        let p = self.tri[i].map(|v| self.q[v as usize][axis] as i64);
        let (lo, hi) = (p[0].min(p[1]).min(p[2]), p[0].max(p[1]).max(p[2]));
        (lo + C - 1) / C..hi / C + 1
    }
    /// hits of triangle i with the lattice lines along axis a in rows `vs`
    fn cross(&self, i: usize, a: usize, vs: std::ops::Range<i64>, out: &mut Vec<Hit>) {
        let (u, v) = ((a + 1) % 3, (a + 2) % 3);
        let mut p = self.tri[i].map(|k| self.q[k as usize].map(|x| x as i64));
        let area = |p: &[[i64; 3]; 3]| (p[1][u] - p[0][u]) * (p[2][v] - p[0][v]) - (p[1][v] - p[0][v]) * (p[2][u] - p[0][u]);
        let mut det = area(&p);
        if det == 0 { return; }
        let leaves = (det > 0) == (self.state[self.of[i] as usize] > 0);
        if det < 0 { p.swap(1, 2); det = -det; }
        let us = self.range(i, u);
        let (lo, hi) = (p[0][a].min(p[1][a]).min(p[2][a]) as f64, p[0][a].max(p[1][a]).max(p[2][a]) as f64);
        let d = |i: usize, k: usize| (p[i][k] - p[0][k]) as f64;
        let gu = (d(1, a) * d(2, v) - d(2, a) * d(1, v)) / det as f64;
        let gv = (d(2, a) * d(1, u) - d(1, a) * d(2, u)) / det as f64;
        for kv in vs {
            let y = kv * C;
            let (mut from, mut to) = (us.start, us.end);
            for (s, e) in [(0, 1), (1, 2), (2, 0)] {
                // k + run * x > 0, or = 0 on edges that own their points; an edge and its reverse never both do
                let (du, dv) = (p[e][u] - p[s][u], p[e][v] - p[s][v]);
                let k = du * (y - p[s][v]) + dv * p[s][u];
                let own = dv > 0 || dv == 0 && du > 0;
                if dv == 0 { if k < 0 || k == 0 && !own { to = from; } }
                else if dv > 0 { to = to.min(if own { k.div_euclid(dv * C) + 1 } else { -(-k).div_euclid(dv * C) }); }
                else { let f = (-k).div_euclid(-dv * C); from = from.max(if own { -k.div_euclid(-dv * C) } else { f + 1 }); }
            }
            for ku in from..to {
                let x = (p[0][a] as f64 + gu * (ku * C - p[0][u]) as f64 + gv * (y - p[0][v]) as f64).clamp(lo, hi) / C as f64;
                let k = x.floor();
                let t = (x - k) as f32;
                let mut put = |k: i64, t: f32| {
                    let mut c = [0i64; 3];
                    (c[a], c[u], c[v]) = (k, ku, kv);
                    let e = key(c.map(|c| (c >> 3) as i32)) << 11 | (a as u64) << 9 | (c[0] & 7 | (c[1] & 7) << 3 | (c[2] & 7) << 6) as u64;
                    out.push(Hit { e, t, tri: i as u32 | (leaves as u32) << 31 });
                };
                put(k as i64, t);
                // rounding may put a lattice point on the other side in another sweep: y and z edges that end there see the hit too
                if a > 0 && t < 1e-4 { put(k as i64 - 1, 1.0); }
                if a > 0 && t > 0.9999 { put(k as i64 + 1, 0.0); }
            }
        }
    }

    pub fn into_frame(self) -> Frame { self.frame }

    fn normal(&self, tri: u32) -> V3 {
        let i = (tri & !FLIP) as usize;
        let [a, b, c] = self.tri[i].map(|v| self.pos[v as usize]);
        // scaled first, or the squares of tiny triangles underflow
        let s = 1.0 / self.frame.voxel as f32;
        ((b - a) * s).cross((c - a) * s).norm() * self.state[self.of[i] as usize] as f32
    }

    /// an error if parts too thin to hold a lattice point make up a good share of the surface
    fn thin(&self, hits: &[Hit]) -> Res<()> {
        // leaving at x minus entering at x adds up to the points inside
        let mut n = vec![0i64; self.parts.len()];
        for h in hits.iter().filter(|h| h.e & 2047 < 512) {
            let x = (unkey(h.e >> 11)[0] as i64) << 3 | (h.e & 7) as i64;
            n[self.of[(h.tri & !FLIP) as usize] as usize] += if h.tri & FLIP == 0 { -x } else { x };
        }
        // twice the volume over the surface is at most the thickness, whatever the shape
        let mut lost: Vec<(f64, f64)> = self.parts.iter().zip(&n).zip(&self.state).filter(|((_, &n), &s)| n == 0 && s != 0).map(|p| p.0.0)
            .map(|p| (2.0 * p.vol.abs() / (p.area + p.cap).max(1e-30), p.area)).collect();
        let (mut gone, all): (f64, f64) = (lost.iter().map(|l| l.1).sum(), self.parts.iter().map(|p| p.area).sum());
        if gone <= LOST * all && lost.len() < n.len() { return Ok(()); }
        let what = format!("remesh: {} of {} parts ({:.0}% of the surface) are thinner than voxel {} and would vanish", lost.len(), n.len(), gone / all * 100.0, self.frame.voxel as f32);
        lost.sort_unstable_by(|a, b| b.0.total_cmp(&a.0));
        let mut fit = 0.0;
        for (t, a) in lost { if gone > LOST * all || fit == 0.0 { fit = t; gone -= a; } }
        if fit < 1e-3 { bail!("{what}; they enclose next to nothing, so leave them out or give them thickness"); }
        bail!("{what}; use voxel <= {} or leave them out", down(fit * self.frame.voxel));
    }

    /// blocks along the surface with the signs in them, and where the surface cuts their edges
    pub fn grid(&self) -> Res<(Grid, Vec<Cross>)> {
        let hits = self.hits(3);
        self.thin(&hits)?;
        let need = need();
        let mut keys = vec![];
        for b in hits.chunk_by(|a, b| a.e >> 11 == b.e >> 11) {
            let m = b.iter().fold(0, |m, h| m | need[(h.e & 2047) as usize]);
            let c = unkey(b[0].e >> 11);
            keys.extend((0..27).filter(|d| m >> d & 1 == 1).map(|d| { let o = offset(d); key([c[0] + o[0], c[1] + o[1], c[2] + o[2]]) }));
        }
        let grid = loop {
            keys.sort_unstable();
            keys.dedup();
            if keys.len() > MAX_BLOCKS { bail!("remesh: the surface needs {} blocks of 8^3 voxels, the limit is {MAX_BLOCKS}; use voxel >= {}", keys.len(), up(self.frame.voxel * (keys.len() as f64 / MAX_BLOCKS as f64).sqrt() * 1.05)); }
            let g = Grid::new(keys.clone(), signs(&keys, &hits));
            let more = g.missing();
            if more.is_empty() { break g; }
            keys.extend(more);
        };
        let cross = par::map(grid.keys.len(), |b| {
            let m = grid.edges(b);
            let of = |k: u64| hits.partition_point(|h| h.e < k << 11);
            let hits = &hits[of(grid.keys[b])..of(grid.keys[b] + 1)];
            let (mut at, mut h) = (0, Vec::with_capacity(m.iter().map(|w| w.count_ones() as usize).sum()));
            bits(&m, |e| {
                while at < hits.len() && ((hits[at].e & 2047) as usize) < e { at += 1; }
                let n = hits[at..].iter().take_while(|h| (h.e & 2047) as usize == e).count();
                let run = &hits[at..at + n];
                let low = grid.inside[b][(e & 511) >> 6] >> (e & 63) & 1 == 1;
                // seen from the outside end, the first triangle that enters the solid
                let hit = if low { run.iter().rev().find(|h| h.tri & FLIP != 0).or(run.last()) } else { run.iter().find(|h| h.tri & FLIP == 0).or(run.first()) };
                let mut axis = V3::default();
                axis[e >> 9] = if low { 1.0 } else { -1.0 };
                let (t, n) = hit.map_or((0.5, axis), |h| (h.t, self.normal(h.tri)));
                h.push(Herm { t, n: if n.len2() > 0.5 { n } else { axis } });
            });
            Cross::new(m, h)
        });
        Ok((grid, cross))
    }
}

/// inside bits per block from one sweep along x. Between blocks of a row nothing changes, so the count just carries over.
fn signs(keys: &[u64], hits: &[Hit]) -> Vec<[u64; 8]> {
    let rows: Vec<&[u64]> = keys.chunk_by(|a, b| a >> 14 == b >> 14).collect();
    par::map(rows.len(), |r| {
        let mut depth = [0i32; 64];
        let mut at = hits.partition_point(|h| h.e < rows[r][0] >> 14 << 25);
        rows[r].iter().map(|&k| {
            let mut step = [0i32; 512];
            let mut any = false;
            while at < hits.len() && hits[at].e < (k << 11) + 512 {
                if hits[at].e & 2047 < 512 { step[(hits[at].e & 511) as usize] += if hits[at].tri & FLIP == 0 { 1 } else { -1 }; any = true; }
                at += 1;
            }
            let mut b = [0u64; 8];
            for (l, d) in depth.iter_mut().enumerate() {
                if !any { if *d > 0 { b[l >> 3] |= 0xff << (8 * (l & 7)); } continue; }
                for x in 0..8 { if *d > 0 { b[l >> 3] |= 1 << (8 * (l & 7) + x); } *d += step[l * 8 + x]; }
            }
            b
        }).collect::<Vec<_>>()
    }).concat()
}

/// two digits, rounded so that the advice holds: a voxel at least v, or at most v
pub fn up(v: f64) -> f64 { digits(v, f64::ceil) }
pub fn down(v: f64) -> f64 { digits(v, f64::floor) }
fn digits(v: f64, round: fn(f64) -> f64) -> f64 {
    let e = v.log10().floor() as i32 - 1;
    // through text, or 3 * 0.1 prints as 0.30000000000000004
    format!("{}e{e}", round(v / 10f64.powi(e))).parse().unwrap_or(v)
}

pub fn check_scale(who: &str, lo: V3, hi: V3, voxel: f32) -> Res<()> {
    if !(voxel > 0.0 && voxel.is_finite()) { bail!("{who}: voxel must be a positive size in metres, got {voxel}"); }
    let v = voxel as f64;
    let size = (0..3).map(|a| hi[a] as f64 - lo[a] as f64).fold(0.0, f64::max);
    if size / v > MAX_AXIS { bail!("{who}: {size} m at voxel {voxel} is {:.0} voxels along one axis, the limit is {MAX_AXIS:.0}; use voxel >= {}", size / v, up(size / MAX_AXIS)); }
    let far = lo.abs().max(hi.abs()).max_el() as f64;
    if far / v > 4e6 { bail!("{who}: at {far} m from the origin floats cannot resolve voxel {voxel}; move the shape to the origin or use voxel >= {}", up(far / 4e6)); }
    Ok(())
}

/// unit axes for normals that cannot be measured
pub fn axis(a: usize, s: f32) -> V3 { let mut v = v3(0.0, 0.0, 0.0); v[a] = s; v }
