//! Fewer triangles where the surface is flat: vertices of a 2, 4 or 8 cell cube merge into one when their patch is a disc and
//! one point lies within the tolerance of all its planes. What still breaks the manifold is split again, so the result never does.
use crate::grid::{cases, edge_corner, edge_id, point, Cells, Qef};
use crate::util::Uf;
use base::V3;

/// what a vertex merges into at one level: the cluster's first vertex and the cluster's own data (valid at that vertex)
#[derive(Clone, Copy)]
pub struct Level { rep: u32, ok: bool, pos: V3, nrm: V3 }

/// clusters of a block's vertices for cubes of 2, 4 and 8 cells; `rep` is local to the block
pub fn levels(c: &Cells, qefs: &[Qef], tol: f64, world: impl Fn(V3) -> V3) -> Vec<[Level; 3]> {
    let cs = cases();
    // the smallest cube level that holds both cells v and v+1
    let lv = |v: i32| 31 - ((v ^ (v + 1)) as u32).leading_zeros() as usize;
    let (mut links, mut faces, mut cell) = (vec![], vec![], vec![0u16; qefs.len()]);
    c.each(|i, cfg, v0| {
        let (p, case) = (point(i), &cs[cfg as usize]);
        for k in 0..case.loops as usize { cell[v0 as usize + k] = i as u16; }
        for a in 0..3 {
            if p[a] < 7 {
                for &e in case.seg[a * 2 + 1].iter().filter(|&&e| e != 255) {
                    let (cfg, w0) = c.get(i + (1 << (3 * a)));
                    let there = edge_id(e as usize / 4, edge_corner(e as usize) & !(1 << a));
                    links.push((lv(p[a]), v0 + case.of[e as usize] as u16, w0 + cs[cfg as usize].of[there] as u16));
                }
            }
            let (u, v) = (p[(a + 1) % 3], p[(a + 2) % 3]);
            if u > 0 && v > 0 && case.of[a * 4] != 255 { faces.push((lv(u - 1).max(lv(v - 1)), v0 + case.of[a * 4] as u16)); }
        }
    });
    let n = qefs.len();
    let mut out = vec![[Level { rep: 0, ok: false, pos: V3::default(), nrm: V3::default() }; 3]; n];
    let mut uf = Uf::new(n);
    for l in 0..3 {
        for k in links.iter().filter(|k| k.0 == l) { uf.join(k.1 as u32, k.2 as u32); }
        // vertices - edges + faces of each patch; 1 = a disc
        let mut euler = vec![0i32; n];
        let mut sum = vec![Qef::default(); n];
        let mut ok = vec![true; n];
        for v in 0..n {
            let r = uf.find(v as u32) as usize;
            euler[r] += 1;
            ok[r] &= l == 0 || out[v][l - 1].ok;
            sum[r].merge(&qefs[v]);
        }
        for k in links.iter().filter(|k| k.0 <= l) { euler[uf.find(k.1 as u32) as usize] -= 1; }
        for f in faces.iter().filter(|f| f.0 <= l) { euler[uf.find(f.1 as u32) as usize] += 1; }
        // each cell must agree by itself: in a mean over the cluster a plane seen by one cell would drown
        let mut best = vec![[0f64; 3]; n];
        for v in 0..n {
            let r = uf.find(v as u32) as usize;
            if !ok[r] || euler[r] != 1 { continue; }
            if r == v {
                let size = 2 << l;
                let lo = point(cell[v] as usize).map(|p| (p & -size) as f64);
                best[r] = sum[r].solve(lo, size as f64);
                // a rounded mesh has no crease to snap to, so its bends stay fine
                ok[r] = !c.safe.is_empty() || sum[r].normal().len() > 0.9;
            }
            ok[r] &= qefs[v].err(best[r]) <= tol;
        }
        for v in 0..n {
            let r = uf.find(v as u32) as usize;
            if r == v {
                ok[r] &= euler[r] == 1;
                out[r][l] = Level { rep: 0, ok: false, pos: world(V3::from(best[r].map(|v| v as f32))), nrm: sum[r].normal() };
            }
            // r <= v, so the root is settled by now
            out[v][l].rep = r as u32;
            out[v][l].ok = ok[r];
        }
    }
    out
}

/// keeps vertex v out of every cluster
pub fn keep(levels: &mut [[Level; 3]], v: usize) {
    if levels.is_empty() { return; }
    for l in 0..3 { let r = levels[v][l].rep; for w in levels.iter_mut().filter(|w| w[l].rep == r) { w[l].ok = false; } }
}

/// Triangles from the coarsest clusters and sharpest places that keep the surface manifold and unfolded.
/// `levels` is empty for a uniform mesh, `safe` when every vertex is there already; `first`: first vertex of each block.
pub fn settle(mut pos: Vec<V3>, mut nrm: Vec<V3>, safe: &[V3], levels: &[[Level; 3]], first: &[u32], build: impl Fn(&[V3], &[V3], &[u32]) -> Vec<[u32; 3]>) -> (Vec<V3>, Vec<[u32; 3]>) {
    let mut cur: Vec<u8> = levels.iter().map(|l| l.iter().take_while(|l| l.ok).count() as u8).collect();
    let block: Vec<u32> = if cur.is_empty() { vec![] } else { first.windows(2).flat_map(|w| std::iter::repeat_n(w[0], (w[1] - w[0]) as usize)).collect() };
    // clusters overwrite their first vertex; this is what to put back when one splits
    let fine = if cur.is_empty() { (vec![], vec![]) } else { (pos.clone(), nrm.clone()) };
    let mut soft = vec![false; safe.len()];
    let mut map: Vec<u32> = vec![];
    for round in 0.. {
        if !cur.is_empty() { map = (0..pos.len() as u32).collect(); }
        for (v, &c) in cur.iter().enumerate() {
            if c > 0 { map[v] = block[v] + levels[v][c as usize - 1].rep; }
            if map[v] as usize != v { continue; }
            (pos[v], nrm[v]) = if c > 0 { let l = &levels[v][c as usize - 1]; (l.pos, l.nrm) } else { (if !soft.is_empty() && soft[v] { safe[v] } else { fine.0[v] }, fine.1[v]) };
        }
        let tri = build(&pos, &nrm, &map);
        let tangled = if cur.is_empty() { vec![] } else { tangled(&tri, pos.len()) };
        // a few rounds settle nearly all folds; more would chase the ones the shape itself has
        let folded = if round < 6 { folded(&tri, &pos, &nrm) } else { vec![] };
        let mut changed = false;
        for &v in tangled.iter().chain(&folded) {
            let v = v as usize;
            let c = cur.get(v).copied().unwrap_or(0);
            if c > 0 {
                changed = true;
                // the cluster's members all lie in its block, from its first vertex on
                let rep = levels[v][c as usize - 1].rep;
                for w in v..cur.len() {
                    if block[w] != block[v] { break; }
                    if cur[w] == c && levels[w][c as usize - 1].rep == rep { cur[w] = c - 1; }
                }
            } else if v < soft.len() && !soft[v] {
                changed = true;
                soft[v] = true;
                if cur.is_empty() { pos[v] = safe[v]; }
            }
        }
        if !changed {
            if tangled.is_empty() { return (pos, tri); }
            cur.fill(0);
        }
    }
    unreachable!()
}

/// vertices of triangles that face against the surface they belong to
fn folded(tri: &[[u32; 3]], pos: &[V3], nrm: &[V3]) -> Vec<u32> {
    let mut out = base::par::map(tri.len().div_ceil(8192), |c| {
        tri[c * 8192..tri.len().min(c * 8192 + 8192)].iter().filter(|t| {
            let ([a, b, c], n) = (t.map(|v| pos[v as usize]), t.map(|v| nrm[v as usize]));
            (b - a).cross(c - a).dot(n[0] + n[1] + n[2]) < 0.0
        }).flatten().copied().collect::<Vec<u32>>()
    }).concat();
    out.sort_unstable();
    out.dedup();
    out
}

/// vertices on an edge used more than once in one direction, or whose triangles form more than one fan (with their neighbours)
pub fn tangled(tri: &[[u32; 3]], n: usize) -> Vec<u32> {
    let mut at = vec![0u32; n + 1];
    for t in tri { for &v in t { at[v as usize + 1] += 1; } }
    for i in 0..n { at[i + 1] += at[i]; }
    let mut fill = at.clone();
    let mut out = vec![[0u32; 2]; tri.len() * 3];
    for t in tri { for k in 0..3 { let f = &mut fill[t[k] as usize]; out[*f as usize] = [t[(k + 1) % 3], t[(k + 2) % 3]]; *f += 1; } }
    let bad = base::par::map(n.div_ceil(4096), |c| {
        let mut bad = vec![];
        for v in c * 4096..n.min(c * 4096 + 4096) {
            let fan = &out[at[v] as usize..at[v + 1] as usize];
            if fan.is_empty() { continue; }
            let (mut at, mut steps) = (fan[0], 0);
            loop {
                let mut next = fan.iter().filter(|f| f[0] == at[1]);
                steps += 1;
                match (next.next(), next.next()) {
                    (Some(f), None) if *f != fan[0] && steps < fan.len() => at = *f,
                    (Some(f), None) if *f == fan[0] && steps == fan.len() => break,
                    _ => { bad.push(v as u32); bad.extend(fan.iter().map(|f| f[0])); break; }
                }
            }
        }
        bad
    });
    let mut bad = bad.concat();
    bad.sort_unstable();
    bad.dedup();
    bad
}
