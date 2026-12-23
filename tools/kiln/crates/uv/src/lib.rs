//! Unwrap and pack: `unwrap` cuts a mesh into flat charts in metres, `pack` arranges them in the unit square at one texel density.
mod pack;
pub use pack::overlaps;
mod solve;
#[cfg(test)]
mod tests;
mod topo;
mod unwrap;

use base::*;
use topo::*;

/// How to cut. 66, 1.25, None suits most assets.
#[derive(Clone, Debug)]
pub struct Unwrap {
    /// edges sharper than this become seams, except along narrow faces that unfold into one strip (planks, prisms)
    pub angle_deg: f32,
    /// largest allowed stretch of any triangle: max(s1, 1/s2), 1 = none. 1.25 suits organic shapes; nearer 1 gives more charts (below 1.02 counts as 1.02)
    pub max_stretch: f32,
    /// direction from the asset towards its viewer (front is -y): seams go to the far side and into creases. None = seen from the front and above
    pub hide: Option<V3>,
}
impl Default for Unwrap { fn default() -> Self { Unwrap { angle_deg: 66.0, max_stretch: 1.25, hide: None } } }

/// How to arrange.
#[derive(Clone, Debug)]
pub struct Pack {
    /// width and height of the atlas
    pub size_px: u32,
    /// smallest gap between two charts; half of it is kept to the atlas border
    pub margin_px: u32,
    /// allow any turn (never mirrored); off keeps every chart upright as given
    pub rotate: bool,
    /// stop searching once this share of the atlas is covered; 1.0 = search as long as it helps
    pub fill_target: f32,
}
impl Default for Pack { fn default() -> Self { Pack { size_px: 1024, margin_px: 4, rotate: true, fill_target: 1.0 } } }

/// What `pack` reached.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Packed {
    /// texture pixels per metre for a chart of density 1
    pub px_per_m: f32,
    /// share of the atlas inside charts (margins not counted)
    pub fill: f32,
    /// texels covered by more than one triangle: 0 unless the charts came in overlapping themselves
    pub overlaps: u32,
}

/// Cuts and flattens: uv per corner in metres (each chart upright with its lower left at 0,0) and the chart of each triangle, numbered from 0.
/// Ignores existing uvs. No triangle is mirrored, no chart overlaps itself; collapsed triangles get a single point.
pub fn unwrap(m: &Mesh, o: &Unwrap) -> Res<(Vec<V2>, Vec<u32>)> {
    m.check()?;
    if !(o.angle_deg > 0.0 && o.angle_deg <= 180.0) { bail!("angle_deg is {}, must be above 0 and at most 180 (66 is usual)", o.angle_deg); }
    if !(o.max_stretch >= 1.0 && o.max_stretch.is_finite()) { bail!("max_stretch is {}, must be 1 or more (1.25 is usual)", o.max_stretch); }
    if m.tri.len() > 20_000_000 { bail!("{} triangles are too many to unwrap; decimate first", m.tri.len()); }
    if m.tri.is_empty() { return Ok((vec![], vec![])); }
    if let Some(t) = m.tri.iter().flatten().find(|&&i| !(m.pos[i as usize].abs_max() < 1e14)) { bail!("vertex {t} is at {:?}; scale the mesh to metres", m.pos[*t as usize]); }
    Ok(unwrap::run(m, o))
}

/// Moves charts (uv per corner, from `unwrap` or your own) into the unit square. `density` has one entry per chart: its texel density
/// relative to the others (2 = twice the pixels per metre). Charts keep their shape; the common scale is as large as fits.
pub fn pack(uv: &mut [V2], chart: &[u32], density: &[f32], o: &Pack) -> Res<Packed> {
    if uv.len() != chart.len() * 3 { bail!("{} uvs for {} triangles: pack needs one uv per corner ({})", uv.len(), chart.len(), chart.len() * 3); }
    if let Some(c) = chart.iter().find(|&&c| c as usize >= density.len()) { bail!("chart {c} has no density: pass one per chart, got {}", density.len()); }
    if let Some(i) = density.iter().position(|d| !(*d > 0.0 && *d < 1e6)) { bail!("density of chart {i} is {}, must be above 0", density[i]); }
    if let Some(i) = uv.iter().position(|p| !(p.x.abs() < 1e12 && p.y.abs() < 1e12)) { bail!("uv of triangle {} is {:?}, not a usable number", i / 3, uv[i]); }
    if !(16..=16384).contains(&o.size_px) { bail!("size_px is {}, must be 16 to 16384", o.size_px); }
    if o.margin_px > o.size_px / 4 { bail!("margin_px {} is too wide for a {} px atlas", o.margin_px, o.size_px); }
    if o.fill_target.is_nan() { bail!("fill_target is not a number"); }
    pack::run(uv, chart, density, o)
}

/// Chart of each triangle for uvs from anywhere: triangles belong together where they share an edge in space and in uv.
pub fn charts(m: &Mesh, uv: &[V2]) -> Res<Vec<u32>> {
    fits(m, uv)?;
    let n = par::fill(m.tri.len(), 4096, |t| normal(m.corners(t)));
    let twin = twins(m, &weld(m), &n);
    let same = |a: usize, b: usize| (uv[a] - uv[b]).abs_max() <= 1e-5 * uv[a].abs_max().max(1e-3);
    let mut id = vec![NONE; m.tri.len()];
    let mut k = 0;
    for t in 0..m.tri.len() {
        if id[t] != NONE { continue; }
        id[t] = k;
        let mut todo = vec![t];
        while let Some(t) = todo.pop() { for h in t * 3..t * 3 + 3 {
            let w = twin[h] as usize;
            if twin[h] != NONE && id[w / 3] == NONE && same(h, next(w)) && same(next(h), w) { id[w / 3] = k; todo.push(w / 3); }
        } }
        k += 1;
    }
    Ok(id)
}

/// Charts of uvs a mesh brings along, each scaled in place to the mesh's own size (metres), ready for `pack`. Also the triangles of charts
/// that are of no use because their uvs are collapsed or squeezed to a line, as edits of a mesh leave them: at true area such a chart is
/// longer than all others together, and the atlas stays empty. `unwrap` those anew.
pub fn adopt(m: &Mesh, uv: &mut [V2]) -> Res<(Vec<u32>, Vec<u32>)> {
    let id = charts(m, uv)?;
    // per chart: area and summed edge lengths, in space and in uv
    let mut size = vec![[0f64; 4]; id.iter().max().map_or(0, |&k| k as usize + 1)];
    for (t, &c) in id.iter().enumerate() {
        let (p, u) = (flat(m.corners(t)), [uv[t * 3], uv[t * 3 + 1], uv[t * 3 + 2]]);
        let len = |p: &[V2; 3]| (0..3).map(|i| (p[(i + 1) % 3] - p[i]).len() as f64).sum::<f64>();
        for (s, v) in size[c as usize].iter_mut().zip([area(&p) as f64, area(&u).abs() as f64, len(&p), len(&u)]) { *s += v; }
    }
    // a true copy keeps the ratio of the lengths at 1, a stretch of 10:1 brings it to about 2
    let scale: Vec<f32> = size.iter().map(|s| { let k = (s[0] / s[1]).sqrt(); if k > 0.0 && k * s[3] <= 4.0 * s[2] { k as f32 } else { 0.0 } }).collect();
    for (i, p) in uv.iter_mut().enumerate() { *p = *p * scale[id[i / 3] as usize]; }
    let bad = (0..id.len() as u32).filter(|&t| scale[id[t as usize] as usize] == 0.0).collect();
    Ok((id, bad))
}

/// Area-weighted mean and largest stretch, max(s1, 1/s2) after scaling each chart to its true area, so 1 = shape kept. A collapsed
/// chart counts as infinite, a mirrored one like its mirror image. Of needles thinner than 1:200 only the edge lengths count.
pub fn stretch(m: &Mesh, uv: &[V2]) -> Res<(f32, f32)> {
    let id = charts(m, uv)?;
    let q = par::fill(m.tri.len(), 4096, |t| flat(m.corners(t)));
    let mut size = vec![(0f32, 0f32); id.iter().max().map_or(0, |&k| k as usize + 1)];
    let at = |t: usize| [uv[t * 3], uv[t * 3 + 1], uv[t * 3 + 2]];
    for (t, &c) in id.iter().enumerate() { size[c as usize].0 += area(&q[t]); size[c as usize].1 += area(&at(t)); }
    let (mut sum, mut all, mut max) = (0.0, 0.0, 1f32);
    for (t, &c) in id.iter().enumerate() {
        let (real, flat) = size[c as usize];
        if real <= 0.0 { continue; }
        let mut u = at(t);
        if flat < 0.0 { for p in &mut u { p.x = -p.x; } }
        let (k, s) = ((real / flat.abs()).sqrt(), strain(&q[t], &u));
        let s = (s.0 * k).max(s.1 / k);
        max = max.max(s);
        sum += s * area(&q[t]);
        all += area(&q[t]);
    }
    Ok((if all > 0.0 { sum / all } else { 1.0 }, max))
}

fn fits(m: &Mesh, uv: &[V2]) -> Res<()> {
    m.check()?;
    if uv.len() != m.tri.len() * 3 { bail!("{} uvs for {} triangles: need one per corner ({})", uv.len(), m.tri.len(), m.tri.len() * 3); }
    if let Some(i) = uv.iter().position(|p| !p.finite()) { bail!("uv of triangle {} is not finite", i / 3); }
    Ok(())
}

trait AbsMax { fn abs_max(self) -> f32; }
impl AbsMax for V2 { fn abs_max(self) -> f32 { self.x.abs().max(self.y.abs()) } }
impl AbsMax for V3 { fn abs_max(self) -> f32 { self.x.abs().max(self.y.abs()).max(self.z.abs()) } }
