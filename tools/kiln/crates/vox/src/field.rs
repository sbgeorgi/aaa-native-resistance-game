//! A function of position to signs on the lattice, sampled only in blocks the surface may pass through.
use crate::grid::{bits, key, point, unkey, Cross, Frame, Grid, Herm, MAX_BLOCKS};
use crate::soup::{axis, check_scale, down, up};
use base::{bail, par, v3, Error, Res, V3};

pub type Field<'a> = &'a (dyn Fn(&[V3], &mut [f32]) + Sync);

struct Sampler<'a> { f: Field<'a>, lo: V3, hi: V3 }
impl Sampler<'_> {
    fn raw(&self, p: &[V3], out: &mut Vec<f32>) -> Res<()> {
        out.clear();
        out.resize(p.len(), 0.0);
        (self.f)(p, out);
        match out.iter().position(|v| v.is_nan()) {
            Some(i) => Err(Error(format!("mesh_field: the function returned NaN at {:?}; guard its divisions, roots and logs", p[i]))),
            None => Ok(()),
        }
    }
    /// outside the bounds is outside the solid, so the result is closed where the bounds cut it
    fn clip(&self, p: V3, v: f32) -> f32 { v.max((self.lo - p).max(p - self.hi).max_el()).clamp(-1e30, 1e30) }
    fn eval(&self, p: &[V3], out: &mut Vec<f32>) -> Res<()> {
        self.raw(p, out)?;
        for (v, p) in out.iter_mut().zip(p) { *v = self.clip(*p, *v); }
        Ok(())
    }
}

/// Blocks that may hold surface: an octree from coarse cubes down, dropping a cube when the function's value at its centre and
/// corners is too large to reach zero inside at the slope seen there. The surface is then followed into any block this missed.
fn seeds(s: &Sampler, frame: &Frame, blocks: [i32; 3]) -> Res<Vec<u64>> {
    let mut size = 1;
    while blocks.iter().map(|&n| (n as usize).div_ceil(size)).product::<usize>() > 4096 { size *= 2; }
    let n = blocks.map(|n| (n as usize).div_ceil(size));
    let mut cubes: Vec<[i32; 3]> = (0..n[0] * n[1] * n[2]).map(|i| [i % n[0], i / n[0] % n[1], i / n[0] / n[1]].map(|v| (v * size) as i32)).collect();
    let mut usual = None;
    loop {
        let side = (size * 8) as f32 * frame.voxel as f32;
        // per cube: may hold surface by sign, nearest and centre value, slope
        let probe = par::map(cubes.len().div_ceil(32), |c| -> Res<Vec<(bool, f32, f32, f32)>> {
            let cubes = &cubes[c * 32..cubes.len().min(c * 32 + 32)];
            let half = size as f32 * 4.0;
            let p: Vec<V3> = cubes.iter().flat_map(|&b| (0..9).map(move |i| (b, i))).map(|(b, i)| {
                let o = |k: usize| if i == 8 { half } else { (i >> k & 1) as f32 * 2.0 * half };
                frame.world(b, v3(o(0), o(1), o(2)))
            }).collect();
            let mut v = vec![];
            s.raw(&p, &mut v)?;
            Ok(p.chunks(9).zip(v.chunks(9)).map(|(p, v)| {
                let inside = (0..9).filter(|&i| s.clip(p[i], v[i]) < 0.0).count();
                let near = v.iter().fold(f32::INFINITY, |m, v| m.min(v.abs()));
                let slope = v[..8].iter().map(|c| (c - v[8]).abs() / (side * 0.866)).filter(|s| s.is_finite()).fold(0.0, f32::max);
                let out = (0..3).any(|a| (0..8).all(|i| p[i][a] > s.hi[a]) || (0..8).all(|i| p[i][a] < s.lo[a]));
                (inside > 0 && inside < 9, if out { f32::INFINITY } else { near }, v[8].abs(), slope)
            }).collect())
        });
        let mut all = Vec::with_capacity(cubes.len());
        for p in probe { all.extend(p?); }
        let usual = *usual.get_or_insert_with(|| { let mut s: Vec<f32> = all.iter().map(|p| p.3).collect(); s.sort_unstable_by(f32::total_cmp); s[s.len() / 2] });
        // every point of a cube is within .87 sides of its centre and .56 of the nearest probe; 1.15 for slopes the probes miss
        let keep = cubes.iter().zip(&all).filter(|(_, &(cut, near, mid, slope))| {
            let reach = usual.max(slope) * 1.15 * side;
            cut || near.is_finite() && near <= reach * 0.56 && mid <= reach * 0.87
        }).map(|c| *c.0);
        if size == 1 { return Ok(keep.map(key).collect()); }
        size /= 2;
        let h = size as i32;
        cubes = keep.flat_map(|b| (0..8).map(move |i| [b[0] + (i & 1) * h, b[1] + (i >> 1 & 1) * h, b[2] + (i >> 2) * h])).filter(|b| (0..3).all(|a| b[a] < blocks[a])).collect();
        if cubes.len() > MAX_BLOCKS * 16 { bail!("{}", too_many(frame, cubes.len())); }
    }
}
fn too_many(frame: &Frame, n: usize) -> String { format!("mesh_field: the surface needs {n} or more blocks of 8^3 voxels, the limit is {MAX_BLOCKS}; use voxel >= {}, smaller bounds, or a function that grows like a distance", up(frame.voxel * (n as f64 / MAX_BLOCKS as f64).sqrt() * 1.05)) }

pub fn grid(bounds: (V3, V3), voxel: f32, f: Field) -> Res<(Grid, Vec<Cross>, Frame)> {
    let (lo, hi) = bounds;
    if !(lo.finite() && hi.finite() && (hi - lo).min_el() > 0.0) { bail!("mesh_field: bounds must be finite with low < high on every axis, got {lo:?} .. {hi:?}"); }
    check_scale("mesh_field", lo, hi, voxel)?;
    let thin = (hi - lo).min_el();
    if voxel > thin { bail!("mesh_field: voxel {voxel} is larger than the bounds, {thin} m on their short side; use voxel <= {}", down(thin as f64 / 8.0)); }
    let frame = Frame::new(lo, voxel);
    let s = Sampler { f, lo, hi };
    let blocks = [0, 1, 2].map(|a| (((hi[a] as f64 / frame.voxel - frame.base[a]) as i32) >> 3) + 1);
    let mut fresh = seeds(&s, &frame, blocks)?;
    fresh.sort_unstable();
    // samples by block, in the order the blocks were found
    let (mut val, mut signs, mut found): (Vec<Vec<f32>>, Vec<[u64; 8]>, Vec<(u64, u32)>) = (vec![], vec![], vec![]);
    let g = loop {
        if found.len() + fresh.len() > MAX_BLOCKS { bail!("{}", too_many(&frame, found.len() + fresh.len())); }
        for r in par::map(fresh.len(), |i| -> Res<(Vec<f32>, [u64; 8])> {
            let b = unkey(fresh[i]);
            let p: Vec<V3> = (0..512).map(|i| { let p = point(i); frame.world(b, v3(p[0] as f32, p[1] as f32, p[2] as f32)) }).collect();
            let mut v = Vec::with_capacity(512);
            s.eval(&p, &mut v)?;
            let bits = std::array::from_fn(|w| v[w * 64..w * 64 + 64].iter().enumerate().fold(0, |b, (i, v)| b | ((*v < 0.0) as u64) << i));
            Ok((v, bits))
        }).into_iter().enumerate() {
            let (v, b) = r.1?;
            found.push((fresh[r.0], val.len() as u32));
            val.push(v);
            signs.push(b);
        }
        found.sort_unstable();
        let g = Grid::new(found.iter().map(|f| f.0).collect(), found.iter().map(|f| signs[f.1 as usize]).collect());
        fresh = g.missing();
        if fresh.is_empty() { break g; }
    };
    let cross = par::map(g.keys.len(), |b| cuts(&s, &frame, &g, b, |b| &val[found[b].1 as usize]));
    let mut out = Vec::with_capacity(cross.len());
    for c in cross { out.push(c?); }
    if out.iter().all(|c| c.h.is_empty()) { bail!("mesh_field: no surface in {lo:?} .. {hi:?} at voxel {voxel}: the function is positive (outside) at every sample. Check the sign (f < 0 is inside), the bounds, or use a voxel smaller than the thinnest part"); }
    Ok((g, out, frame))
}

/// finds the zero on every cut edge of block b by two guarded secant steps, and the gradient there by differences
fn cuts<'a>(s: &Sampler, frame: &Frame, g: &Grid, b: usize, val: impl Fn(usize) -> &'a Vec<f32>) -> Res<Cross> {
    let m = g.edges(b);
    let at = unkey(g.keys[b]);
    // per edge: axis, lower point, then the bracket (t, value) at both ends
    let mut e: Vec<(usize, V3, [f32; 2], [f32; 2])> = vec![];
    bits(&m, |i| {
        let (a, p) = (i >> 9, point(i & 511));
        let mut q = p;
        q[a] += 1;
        let (j, k) = g.at(b, q);
        e.push((a, v3(p[0] as f32, p[1] as f32, p[2] as f32), [0.0, val(b)[i & 511]], [1.0, val(j)[k]]));
    });
    let secant = |l: [f32; 2], h: [f32; 2]| l[0] + (h[0] - l[0]) * (l[1] / (l[1] - h[1])).clamp(0.0, 1.0);
    let place = |a: usize, mut p: V3, t: f32| { p[a] += t; p };
    let mut t: Vec<f32> = e.iter().map(|e| secant(e.2, e.3)).collect();
    let mut todo: Vec<usize> = (0..e.len()).collect();
    let (mut p, mut v) = (vec![], vec![]);
    for _ in 0..2 {
        p.clear();
        p.extend(todo.iter().map(|&i| frame.world(at, place(e[i].0, e[i].1, t[i]))));
        s.eval(&p, &mut v)?;
        let mut k = 0;
        todo.retain(|&i| {
            let (e, v) = (&mut e[i], v[k]);
            k += 1;
            if (v < 0.0) == (e.2[1] < 0.0) { e.2 = [t[i], v]; } else { e.3 = [t[i], v]; }
            // good to 1/500 voxel for a function that runs like a distance along this edge
            let done = v.abs() <= 0.002 * (e.2[1] - e.3[1]).abs() || v == 0.0;
            if v != 0.0 { t[i] = secant(e.2, e.3); }
            !done
        });
        if todo.is_empty() { break; }
    }
    // four points of a tetrahedron give a central difference
    const H: f32 = 0.05;
    const K: [V3; 4] = [v3(1.0, -1.0, -1.0), v3(-1.0, -1.0, 1.0), v3(-1.0, 1.0, -1.0), v3(1.0, 1.0, 1.0)];
    p.clear();
    p.extend(e.iter().zip(&t).flat_map(|(e, &t)| K.map(|k| frame.world(at, place(e.0, e.1, t) + k * H))));
    s.eval(&p, &mut v)?;
    let h = e.iter().zip(&t).zip(v.chunks(4)).map(|((e, &t), v)| {
        // relative to one of them, so large values do not drown the difference
        let n = (K[1] * (v[1] - v[0]) + K[2] * (v[2] - v[0]) + K[3] * (v[3] - v[0])) * (1.0 / (H * frame.voxel as f32));
        let n = n.norm();
        let up = axis(e.0, if e.2[1] < 0.0 { 1.0 } else { -1.0 });
        Herm { t, n: if n.finite() && n.len2() > 0.5 { n } else { up } }
    }).collect();
    Ok(Cross::new(m, h))
}
