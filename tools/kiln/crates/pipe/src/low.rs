//! Mesh helpers and the way from high to low: weld, reduce, drop what nobody sees, share the budget, shade.
use crate::{Class, Low, Mat, Part, Run, To};
use base::{bail, par, v3, Attr, Dom, Error, Mesh, Res, M4, V3};
use bvh::Bvh;
use std::borrow::Cow;

/// One part or module on its way: `low` lives in the part's own space, `place` puts it where it is baked.
pub(crate) struct Piece<'a> {
    pub name: String,
    pub part: &'a Part,
    pub place: M4,
    pub group: usize,
    pub skinned: bool,
    /// how often it appears in the asset
    pub count: usize,
    pub module: bool,
    pub low: Mesh,
    /// number of its first material among those of all pieces
    pub mat0: usize,
}

pub(crate) fn mat_of(m: &Mesh, f: usize) -> usize { m.attr("mat").map_or(0, |a| a.data[f] as usize) }

/// an attribute once per corner
pub(crate) fn corners(m: &Mesh, a: &Attr) -> Vec<f32> {
    if a.dom == Dom::Corner { return a.data.clone(); }
    let mut out = Vec::with_capacity(m.tri.len() * 3 * a.n);
    for (f, t) in m.tri.iter().enumerate() { for &v in t { let i = if a.dom == Dom::Face { f } else { v as usize }; out.extend_from_slice(&a.data[i * a.n..][..a.n]); } }
    out
}

/// `corner` normals once per vertex where no vertex has two: a quarter of the memory on a smooth mesh.
pub(crate) fn per_vertex(m: &Mesh, corner: Vec<f32>) -> (Dom, Vec<f32>) {
    let mut one = vec![f32::NAN; m.pos.len() * 3];
    let smooth = m.tri.iter().flatten().zip(corner.chunks_exact(3)).all(|(&v, c)| {
        let o = &mut one[v as usize * 3..][..3];
        if o[0].is_nan() { o.copy_from_slice(c); }
        o == c
    });
    if !smooth { return (Dom::Corner, corner); }
    one.iter_mut().for_each(|v| if v.is_nan() { *v = 0.0; });
    (Dom::Vert, one)
}

/// Without the faces a script keeps for the full model.
pub(crate) fn lasting(m: &Mesh) -> Mesh {
    let Some(a) = m.attr("full") else { return m.clone() };
    pick(m, &(0..m.tri.len() as u32).filter(|&f| a.data[f as usize] == 0.0).collect::<Vec<_>>())
}
/// positions, triangles and the "full" mark: what `cull` needs
pub(crate) fn bare(m: &Mesh) -> Mesh { Mesh { pos: m.pos.clone(), tri: m.tri.clone(), attrs: m.attr("full").cloned().into_iter().collect() } }
/// the faces `keep`, with only the vertices they use
pub(crate) fn pick(m: &Mesh, keep: &[u32]) -> Mesh {
    let (mut map, mut old) = (vec![u32::MAX; m.pos.len()], vec![]);
    let tri = keep.iter().map(|&f| m.tri[f as usize].map(|v| { let e = &mut map[v as usize]; if *e == u32::MAX { *e = old.len() as u32; old.push(v); } *e })).collect();
    let mut o = Mesh::new(old.iter().map(|&v| m.pos[v as usize]).collect(), tri);
    for a in &m.attrs {
        let (list, k) = if a.dom == Dom::Vert { (&old[..], a.n) } else { (keep, if a.dom == Dom::Corner { 3 * a.n } else { a.n }) };
        o.set(&a.name, a.dom, a.n, list.iter().flat_map(|&i| &a.data[i as usize * k..][..k]).copied().collect());
    }
    o
}

/// `Mesh::concat` for meshes that keep the same attribute in different places
pub(crate) fn join(mut parts: Vec<Cow<Mesh>>) -> Res<Mesh> {
    if parts.len() == 1 { return Ok(parts.pop().unwrap().into_owned()); }
    let mut mixed: Vec<String> = vec![];
    for a in parts.iter().flat_map(|m| &m.attrs) { if !mixed.contains(&a.name) && parts.iter().any(|m| m.attr(&a.name).is_some_and(|b| b.dom != a.dom)) { mixed.push(a.name.clone()); } }
    for m in &mut parts { for name in &mixed { if let Some(a) = m.attr(name) { if a.dom != Dom::Corner { let (n, d) = (a.n, corners(m, a)); m.to_mut().set(name, Dom::Corner, n, d); } } } }
    Mesh::concat(&parts.iter().map(|m| &**m).collect::<Vec<_>>())
}

pub(crate) fn face_area(m: &Mesh, t: &[u32; 3]) -> f32 { let [a, b, c] = t.map(|i| m.pos[i as usize]); (b - a).cross(c - a).len() * 0.5 }
/// mean scale of a placement
pub(crate) fn scale(m: &M4) -> f32 { let c = |i: usize| v3(m.0[i][0], m.0[i][1], m.0[i][2]); c(0).cross(c(1)).dot(c(2)).abs().cbrt() }
pub(crate) fn moved(m: &Mesh, by: &M4) -> Mesh { let mut m = m.clone(); if *by != M4::ID { gltf::xform_mesh(&mut m, by, &[]); } m }

/// attributes a low mesh keeps: what is exported, steers the build, or feeds vertex colours
fn follows(name: &str, part: &Part) -> bool {
    matches!(name, "mat" | "dens" | "full" | "rest" | "joints" | "weights" | "color") || name.starts_with('_') || part.mats.iter().any(|m| matches!(m.to, To::Vertex) && crate::bakery::reads(m, name))
}

/// The class's weld distance, but never more than a thousandth of the mesh: a tiny asset keeps its shape.
pub(crate) fn weld_of(c: &Class, m: &Mesh) -> f32 { let (lo, hi) = m.bounds(); c.weld.min((hi - lo).len() * 1e-3) }

/// Separate pieces of a mesh.
pub(crate) fn pieces(m: &Mesh) -> usize { geo::components(m).map_or(0, |c| c.1) }

/// Whether `m` is a closed surface whose faces point inward.
pub(crate) fn inside_out(m: &Mesh) -> bool {
    let (lo, hi) = m.bounds();
    let mid = (lo + hi) * 0.5;
    let six: f64 = m.tri.iter().map(|t| { let [a, b, c] = t.map(|i| m.pos[i as usize] - mid); a.dot(b.cross(c)) as f64 }).sum();
    // the sign is cheap, so only a suspect is welded and tested for holes
    six < 0.0 && geo::weld(&Mesh::new(m.pos.clone(), m.tri.clone()), (hi - lo).len() * 1e-6).is_ok_and(|w| geo::check(&w).open_edges == 0)
}

/// Checks a part and makes the unreduced low mesh.
pub(crate) fn start(name: &str, part: &Part, c: &Class) -> Res<Mesh> {
    let bad = |e: Error| Error(format!("{name}: {e}"));
    let check = |m: &Mesh, what: &str| -> Res<()> {
        m.check().map_err(|e| Error(format!("{name}: {what}: {e}")))?;
        if m.tri.is_empty() { bail!("{name}: the {what} mesh has no triangles"); }
        if let Some(a) = m.attr("mat") {
            if a.dom != Dom::Face || a.n != 1 { bail!("{name}: \"mat\" of the {what} mesh must be one value per face"); }
            if let Some(v) = a.data.iter().find(|v| !(**v >= 0.0 && v.fract() == 0.0 && (**v as usize) < part.mats.len())) { bail!("{name}: a face of the {what} mesh has material {v}, but the part has {} materials (0 is the first)", part.mats.len()); }
        }
        if let Some(a) = m.attrs.iter().find(|a| a.data.iter().any(|v| !v.is_finite())) { bail!("{name}: {:?} of the {what} mesh holds a value that is not a number", a.name); }
        if m.attr("full").is_some_and(|a| a.dom != Dom::Face || a.n != 1) { bail!("{name}: \"full\" of the {what} mesh must be one value per face, as np.ones(len(m.f)): 1 = not in LODs") }
        if let Some(a) = m.attr("dens") { if a.dom != Dom::Face || a.n != 1 || a.data.iter().any(|v| *v <= 0.0) { bail!("{name}: \"dens\" of the {what} mesh must be one value above 0 per face"); } }
        if !m.tri.iter().any(|t| face_area(m, t) > 0.0) { bail!("{name}: no face of the {what} mesh has any area"); }
        Ok(())
    };
    if part.mats.is_empty() { bail!("{name}: the part has no material; give it at least one"); }
    check(&part.high, "high")?;
    for (v, what) in [(part.weight, "weight"), (part.density, "density")] { if !(v > 0.0 && v.is_finite()) { bail!("{name}: {what} must be above 0, got {v}"); } }
    if matches!(part.low, Low::Remesh(_)) && part.high.attr("full").is_some_and(|a| a.data.iter().any(|v| *v != 0.0)) { bail!("{name}: \"full\" needs separate pieces, and a voxel low fuses them; make the marked faces a part of their own with lod=False"); }
    // only the attributes a low mesh needs; with nothing to drop the high mesh is welded as it is, one copy less
    let drop_some = !part.high.attrs.iter().all(|a| follows(&a.name, part));
    let slim = (matches!(part.low, Low::Auto) && drop_some).then(|| Mesh { pos: part.high.pos.clone(), tri: part.high.tri.clone(), attrs: part.high.attrs.iter().filter(|a| follows(&a.name, part)).cloned().collect() });
    let mut low = match &part.low {
        Low::Auto => geo::weld(slim.as_ref().unwrap_or(&part.high), weld_of(c, &part.high)).map_err(bad)?,
        Low::Remesh(voxel) => vox::remesh(&Mesh::new(part.high.pos.clone(), part.high.tri.clone()), *voxel, &vox::Remesh::default()).map_err(bad)?,
        Low::Same => part.high.clone(),
        Low::Given(m) => { check(m, "low")?; m.clone() }
    };
    if !matches!(part.low, Low::Auto | Low::Same) {
        let lacks: Vec<&Attr> = ["mat", "full"].iter().filter(|n| low.attr(n).is_none()).filter_map(|n| part.high.attr(n)).collect();
        if !lacks.is_empty() {
            let tree = Bvh::new(&part.high.pos, &part.high.tri);
            let near = par::map(low.tri.len(), |f| { let t = low.tri[f].map(|i| low.pos[i as usize]); tree.nearest((t[0] + t[1] + t[2]) / 3.0, f32::INFINITY).map(|n| n.tri as usize) });
            for a in lacks { low.set(&a.name, Dom::Face, 1, near.iter().map(|n| n.map_or(0.0, |n| a.data[n])).collect()); }
        }
        if low.attr("joints").is_none() && part.high.attr("joints").is_some() { rig::Influences::transfer(&part.high, &low.pos).and_then(|i| i.write(&mut low)).map_err(bad)?; }
    }
    if low.attr("mat").is_none() { low.set("mat", Dom::Face, 1, vec![0.0; low.tri.len()]); }
    if low.tri.is_empty() { bail!("{name}: nothing is left of it: all its triangles collapse when welded or remeshed; use a smaller voxel or \"weld\", or model it larger"); }
    // normals that came with a finished mesh ship as they are, so they must be unit vectors
    if matches!(part.low, Low::Same | Low::Given(_)) {
        if let Some(a) = low.attrs.iter_mut().find(|a| a.name == "normal" && a.n == 3) {
            for n in a.data.chunks_exact_mut(3) {
                let l = v3(n[0], n[1], n[2]).len();
                if !(l > 1e-6 && l.is_finite()) { bail!("{name}: a \"normal\" has length {l}; give unit vectors, or drop the attribute to have them computed"); }
                n.iter_mut().for_each(|v| *v /= l);
            }
        }
    }
    Ok(low)
}

/// Reduces to `tris`, by the part's own way if it has one. `even`: the mesh is low-poly already, see `geo::Decimate`.
/// `uv_follows` is for LODs: they share the finished atlas, and small bevelled blocks have a uv seam on nearly every edge, so keeping
/// the seams leaves nothing to collapse but the shape itself.
pub(crate) fn reduce(m: &Mesh, tris: usize, own: Option<&crate::Reduce>, even: bool, uv_follows: bool) -> Res<Mesh> {
    if m.tri.len() <= tris { return Ok(m.clone()); }
    if let Some(f) = own { if let Some(r) = f(m, tris)? { r.check()?; return Ok(r); } }
    let (m, keep) = ready(m, uv_follows);
    let mut o = geo::decimate(&m, &geo::Decimate { tris, keep_attrs: keep, even, ..Default::default() })?.0;
    if uv_follows { rename(&mut o, "st", "uv"); }
    Ok(o)
}
fn rename(m: &mut Mesh, a: &str, b: &str) { for x in &mut m.attrs { if x.name == a { x.name = b.into(); } } }
/// `m` as the decimator should see it, and the attributes it is to keep.
fn ready(m: &Mesh, uv_follows: bool) -> (Cow<'_, Mesh>, Vec<(String, f32)>) {
    let old = |a: &Attr| a.name == "normal" || a.name == "tangent";
    let mut m = Cow::Borrowed(m);
    if m.attrs.iter().any(old) { m.to_mut().attrs.retain(|a| !old(a)); }
    if uv_follows && m.attr("uv").is_some() { rename(m.to_mut(), "uv", "st"); }
    let keep = m.attr("color").filter(|a| a.dom != Dom::Face).map(|_| ("color".to_string(), 0.2)).into_iter().collect();
    (m, keep)
}
/// Reduces `m` as a LOD. Its separate pieces lose their corners each in its own way, so a hoop sinks into its barrel and a rim comes off
/// its basket. Every place where one piece lies closely over another is remembered with the gap; afterwards, where the lower one came
/// through or the gap grew, they move along that line until it is right.
pub(crate) fn reduce_lod(m: &Mesh, tris: usize, own: Option<&crate::Reduce>) -> Res<Mesh> {
    let parts = geo::components(m)?;
    // a pose of its own ("rest") is what ships, and moving `pos` would not reach it
    if own.is_some() || parts.1 < 2 || m.attr("rest").is_some() { return reduce(m, tris, own, true, true); }
    let mut tagged = m.clone();
    tagged.set("piece", Dom::Face, 1, parts.0.iter().map(|&p| p as f32).collect());
    let mut low = reduce(&tagged, tris, None, true, true)?;
    let of: Vec<u32> = low.attr("piece").unwrap().data.iter().map(|&p| p as u32).collect();
    low.attrs.retain(|a| a.name != "piece");
    let (lo, hi) = m.bounds();
    let (size, near) = ((hi - lo).max_el(), (hi - lo).max_el() * 0.03);
    let tree = Bvh::new(&m.pos, &m.tri);
    let up = |m: &Mesh, f: u32, n: V3| { let c = m.cross(f as usize); c.dot(n) / c.len().max(1e-30) };
    // (point, direction, piece there, piece beneath, whether that shows its back, gap)
    let touch: Vec<(V3, V3, u32, u32, bool, f32)> = par::map(m.tri.len(), |f| {
        let t = m.tri[f].map(|v| m.pos[v as usize]);
        let n = (t[1] - t[0]).cross(t[2] - t[0]);
        if n.len() < 1e-14 { return vec![]; }
        let (n, me) = (n.norm(), parts.0[f]);
        let k = ((0..3).map(|i| (t[i] - t[(i + 1) % 3]).len()).fold(0.0, f32::max) / size * 40.0).ceil().clamp(1.0, 12.0) as usize;
        (0..k).flat_map(|i| (0..k - i).map(move |j| ((i as f32 + 0.33) / k as f32, (j as f32 + 0.33) / k as f32))).filter_map(|(u, v)| {
            let p = t[0] + (t[1] - t[0]) * u + (t[2] - t[0]) * v;
            let h = tree.hit_if(p, -n, 0.0, near, &|g| parts.0[g as usize] != me)?;
            // faces that stand on edge tell nothing about up and down
            let side = up(m, h.tri, n);
            (side.abs() > 0.5).then_some((p, n, me, parts.0[h.tri as usize], side < 0.0, h.t))
        }).collect()
    }).into_iter().flatten().collect();
    if touch.is_empty() { return Ok(low); }
    let most = near * 0.5;
    // the smaller piece moves: a lashing does not bend the pole it is tied to
    let mut size_of = vec![0.0f32; parts.1 as usize];
    for f in 0..m.tri.len() { size_of[parts.0[f] as usize] += m.cross(f).len(); }
    let was = low.pos.clone();
    for _ in 0..32 {
        let tree = Bvh::new(&low.pos, &low.tri);
        let find = |p: V3, n: V3, piece: u32, back: bool| [n, -n].into_iter().filter_map(|d| tree.hit_if(p, d, 0.0, near, &|g| of[g as usize] == piece && up(&low, g, if back { -n } else { n }) > 0.3).map(|h| (h.t * d.dot(n), h))).min_by(|a, b| a.0.abs().total_cmp(&b.0.abs()));
        let pulls = par::map(touch.len(), |i| {
            let (p, n, a, b, back, gap) = touch[i];
            let ((x, ha), (y, hb)) = (find(p, n, a, false)?, find(p - n * gap, n, b, back)?);
            // both offsets are from where the two were
            let now = gap + x - y;
            let off = (now.clamp(gap.min(near * 0.1), gap + near * 0.4) - now) / (size_of[a as usize] + size_of[b as usize]);
            (off != 0.0).then_some([(ha, n * (off * size_of[b as usize])), (hb, n * (-off * size_of[a as usize]))])
        });
        let mut sum = vec![(V3::default(), 0.0f32); low.pos.len()];
        for (h, by) in pulls.into_iter().flatten().flatten() {
            for (&v, w) in low.tri[h.tri as usize].iter().zip([1.0 - h.u - h.v, h.u, h.v]) { let s = &mut sum[v as usize]; s.0 += by * w; s.1 += w; }
        }
        for ((p, w), s) in low.pos.iter_mut().zip(&was).zip(sum) {
            if s.1 > 0.0 { let by = *p + s.0 / s.1 - *w; *p = *w + by * (most / by.len().max(most)); }
        }
    }
    // a face that this turned over goes back
    for t in &low.tri {
        let n = |p: &[V3]| { let [a, b, c] = t.map(|v| p[v as usize]); (b - a).cross(c - a) };
        let (a, b) = (n(&was), n(&low.pos));
        if a.dot(b) < 0.5 * a.len() * b.len() { for v in t.map(|v| v as usize) { low.pos[v] = was[v]; } }
    }
    Ok(low)
}
/// The triangles of each LOD body, from what it has and its weight: every body gives up the same part. The full model already says what
/// each is worth. Equal error does not: it takes a third of a body for the curves of its trinkets, and leaves small parts of a kit bare.
pub(crate) fn shares(list: &[(usize, f32)], tris: usize) -> Vec<usize> {
    let of = |k: f64| list.iter().map(|&(n, w)| ((n as f64 * k * w as f64) as usize).max(12).min(n)).collect::<Vec<_>>();
    let mut lo = 0.0;
    let mut hi = 1.0 / list.iter().map(|l| l.1 as f64).fold(f64::MAX, f64::min);
    if of(hi).iter().sum::<usize>() <= tris { return of(hi * 2.0); }
    // no body gets more than it has or fewer than 12, so the part that spends the budget is searched
    for _ in 0..60 { let k = (lo + hi) / 2.0; if of(k).iter().sum::<usize>() > tris { hi = k } else { lo = k } }
    of(lo)
}

/// What a viewer would miss in `now`, a reduced `was`: surface that is gone, or an outline that moved. `None` when it is a fair copy.
pub(crate) fn damage(was: &Mesh, now: &Mesh) -> Option<String> {
    let ((a, b), (c, d)) = (was.bounds(), now.bounds());
    let size = (b - a).max_el();
    let tree = Bvh::new(&now.pos, &now.tri);
    let far = par::map(was.tri.len(), |f| {
        let t = was.tri[f].map(|i| was.pos[i as usize]);
        let mid = (t[0] + t[1] + t[2]) / 3.0;
        // its middle and halfway to each corner stand for a quarter of the face each
        let n = [mid, (mid + t[0]) * 0.5, (mid + t[1]) * 0.5, (mid + t[2]) * 0.5].iter().filter(|&&p| tree.nearest(p, size * 0.03).is_none()).count();
        (face_area(was, &was.tri[f]) as f64, n as f64 * 0.25)
    });
    let gone = far.iter().map(|(a, n)| a * n).sum::<f64>() / far.iter().map(|f| f.0).sum::<f64>().max(1e-30);
    if gone > 0.1 { return Some(format!("{:.0}% of its surface is gone", gone * 100.0)); }
    let off = (a - c).max(d - b).max_el() / size;
    if off > 0.05 { return Some(format!("it sticks out by {:.0}% of its size", off * 100.0)); }
    let off = (c - a).max(b - d).max_el() / size;
    (off > 0.05).then(|| format!("it is {:.0}% shorter on one side", off * 100.0))
}

/// A large ground square under `lo..hi`.
pub(crate) fn ground(z: f32, lo: V3, hi: V3, reach: f32) -> Mesh {
    let r = (hi - lo).len() + reach;
    Mesh::new(vec![v3(lo.x - r, lo.y - r, z), v3(hi.x + r, lo.y - r, z), v3(hi.x + r, hi.y + r, z), v3(lo.x - r, hi.y + r, z)], vec![[0, 1, 2], [0, 2, 3]])
}

/// The faces of `m` from which the outside can be seen, `m` standing among `others`. `sided(face)`: visible from behind too.
fn seen(m: &Mesh, others: &[Mesh], floor: Option<f32>, lift: f32, sided: &(dyn Fn(usize) -> bool + Sync)) -> Res<Vec<u32>> {
    let all = Mesh::concat(&std::iter::once(m).chain(others).map(|m| Mesh::new(m.pos.clone(), m.tri.clone())).collect::<Vec<_>>().iter().collect::<Vec<_>>())?;
    let (lo, hi) = all.bounds();
    let far = (hi - lo).len();
    let tree = Bvh::new(&all.pos, &all.tri);
    // LODs lack the faces marked "full", so those hide only each other: what lies under them has to stay
    let marks: Vec<bool> = std::iter::once(m).chain(others).flat_map(|m| { let a = m.attr("full"); (0..m.tri.len()).map(move |f| a.is_some_and(|a| a.data[f] != 0.0)) }).collect();
    let rest = marks.contains(&true).then(|| Bvh::new(&all.pos, &all.tri.iter().zip(&marks).filter(|t| !t.1).map(|t| *t.0).collect::<Vec<_>>()));
    let lift = lift.min(far * 1e-3).max(far * 1e-4);
    // nobody looks from under the ground
    let sunk = |o: V3, d: V3| floor.is_some_and(|z| o.z.min(o.z + d.z * far) < z);
    // even directions over the sphere
    let dirs: Vec<V3> = (0..48).map(|i| { let z = 1.0 - (2 * i + 1) as f32 / 48.0; let (r, a) = ((1.0 - z * z).sqrt(), i as f32 * 2.399_963); v3(r * a.cos(), r * a.sin(), z) }).collect();
    let open = par::map(m.tri.len(), |f| {
        let tree = if marks[f] { &tree } else { rest.as_ref().unwrap_or(&tree) };
        let t = m.tri[f].map(|i| m.pos[i as usize]);
        let n = (t[1] - t[0]).cross(t[2] - t[0]);
        if n.len() < 1e-14 { return false; }
        let (n, mid) = (n.norm(), (t[0] + t[1] + t[2]) / 3.0);
        // a large face may show only between its corners and its middle
        let long = (0..3).map(|i| (t[i] - t[(i + 1) % 3]).len()).fold(0.0, f32::max);
        let k = (long / far * 24.0).ceil().min(8.0) as usize;
        let within = |k: usize| (0..k).flat_map(move |i| (0..k - i).map(move |j| (i as f32 + 0.33, j as f32 + 0.33))).map(move |(i, j)| t[0] + (t[1] - t[0]) * (i / k as f32) + (t[2] - t[0]) * (j / k as f32));
        let open = |at: &[V3]| [n, -n].iter().take(1 + sided(f) as usize).any(|&n| at.iter().any(|&p| {
            let o = p + n * lift;
            dirs.iter().any(|&d| { let c = d.dot(n); let d = if c < 0.0 { -d } else { d }; c.abs() > 0.03 && !sunk(o, d) && !tree.blocked(o, d, 0.0, far) })
        }));
        let at: Vec<V3> = std::iter::once(mid).chain(t.iter().map(|&p| mid + (p - mid) * 0.8)).chain(within(if k > 1 { k } else { 0 })).collect();
        // before a face goes for good, a closer look: branches that run into each other leave slivers of faces in the open
        open(&at) || long > far * 1e-3 && open(&within(k + 6).collect::<Vec<_>>())
    });
    Ok((0..m.tri.len() as u32).filter(|&f| open[f as usize]).collect())
}

/// Drops the hidden faces of every mesh in `list` (world space); `may` says which. Meshes of one group hide each other.
pub(crate) fn cull(list: &[(Mesh, usize, bool)], c: &Class, sided: &(dyn Fn(usize, usize) -> bool + Sync)) -> Res<Vec<Option<Vec<u32>>>> {
    (0..list.len()).map(|i| {
        let (m, group, may) = &list[i];
        if !may { return Ok(None); }
        let others: Vec<Mesh> = list.iter().enumerate().filter(|(k, o)| *k != i && o.1 == *group).map(|(_, o)| o.0.clone()).collect();
        let keep = seen(m, &others, c.ground, c.weld, &|f| sided(i, f))?;
        Ok((keep.len() < m.tri.len()).then_some(keep))
    }).collect()
}

/// Triangles per copy of each piece: what is left of the budget goes to the automatic parts by area times weight.
fn share(p: &[Piece], budget: usize, node: usize) -> Res<Vec<usize>> {
    let auto = |q: &Piece| matches!(q.part.low, Low::Auto | Low::Remesh(_));
    let cap = |q: &Piece| [q.part.tris, if q.module { 0 } else { node }].iter().filter(|n| **n > 0).fold(q.low.tri.len(), |a, b| a.min(*b));
    let given: usize = p.iter().filter(|q| !auto(q) && !q.module).map(cap).sum();
    let autos = p.iter().filter(|q| auto(q)).count();
    let mut left = budget.saturating_sub(given) as f32;
    let copies: usize = p.iter().filter(|q| auto(q)).map(|q| q.count).sum();
    if autos > 0 && left < 4.0 * copies as f32 {
        if given == 0 { bail!("over budget: {budget} triangles cannot hold {copies} automatic parts of at least 4 each; raise \"tris\""); }
        bail!("over budget: the given meshes take {given} of {budget} triangles and leave too little for {autos} automatic parts; raise \"tris\" or reduce the given meshes");
    }
    let area: Vec<f32> = p.iter().map(|q| { let s = scale(&q.place); q.low.tri.iter().map(|t| face_area(&q.low, t)).sum::<f32>() * s * s * q.part.weight }).collect();
    let mut out: Vec<Option<usize>> = p.iter().map(|q| if auto(q) { None } else if given > budget && !q.module { Some((cap(q) as f64 * budget as f64 / given as f64) as usize) } else { Some(cap(q)) }).collect();
    loop { // parts that need less than their share leave the rest to the others
        let total: f32 = (0..p.len()).filter(|&i| out[i].is_none()).map(|i| area[i] * p[i].count as f32).sum();
        let want = |i: usize| left * if total > 0.0 { area[i] / total } else { 1.0 / autos as f32 };
        let full: Vec<usize> = (0..p.len()).filter(|&i| out[i].is_none() && want(i) >= cap(&p[i]) as f32).collect();
        if full.is_empty() { return Ok((0..p.len()).map(|i| out[i].unwrap_or_else(|| (want(i) as usize).max(4))).collect()); }
        for i in full { out[i] = Some(cap(&p[i])); left -= (cap(&p[i]) * p[i].count) as f32; }
    }
}

/// Brings all pieces to their share of the budget.
pub(crate) fn lows(p: &mut [Piece], c: &Class, run: &mut Run) -> Res<()> {
    let near = share(p, c.tris, c.node_tris)?;
    // decimation may lose whole pieces of a part; that must not pass silently
    let before: Vec<usize> = p.iter().map(|q| pieces(&q.low)).collect();
    for (q, n) in p.iter_mut().zip(&near) {
        // hidden faces should not eat budget, and finding them is cheaper on a mesh that is roughly reduced already
        if matches!(q.part.low, Low::Auto | Low::Remesh(_)) && q.part.reduce.is_none() && q.low.tri.len() > n * 12 { q.low = reduce(&q.low, n * 8, None, false, false)?; }
    }
    run.step("reduce")?;
    let list: Vec<_> = p.iter().map(|q| (moved(&bare(&q.low), &q.place), q.group, q.part.cull.unwrap_or(c.cull && !q.skinned && !q.module))).collect();
    let sided: Vec<Vec<bool>> = p.iter().map(|q| (0..q.low.tri.len()).map(|f| q.part.mats[mat_of(&q.low, f)].sided).collect()).collect();
    let keep = cull(&list, c, &|i, f| sided[i][f])?;
    for (q, k) in p.iter_mut().zip(keep) {
        if let Some(k) = k {
            if k.is_empty() { bail!("{}: nothing of it can be seen from outside; {}", q.name, if inside_out(&q.low) { "its faces point inward, so flip their winding" } else { "set its cull to false or move it" }); }
            q.low = pick(&q.low, &k);
        }
    }
    run.step("cull")?;
    let want = share(p, c.tris, c.node_tris)?;
    for ((q, n), was) in p.iter_mut().zip(want).zip(before) {
        // culling may have removed pieces on purpose
        let had = was.min(pieces(&q.low));
        if q.low.tri.len() > n {
            if matches!(q.part.low, Low::Same | Low::Given(_)) { run.warn(format!("{}: reduced from {} to {n} triangles to fit the budget", q.name, q.low.tri.len())); }
            q.low = reduce(&q.low, n, q.part.reduce.as_ref(), matches!(q.part.low, Low::Same | Low::Given(_)), false).map_err(|e| Error(format!("{}: {e}", q.name)))?;
        }
        let now = pieces(&q.low);
        if now < had && q.part.reduce.is_none() { run.warn(format!("{}: {} of its {had} separate pieces vanished at {} triangles; raise \"tris\"", q.name, had - now, q.low.tri.len())); }
    }
    run.step("decimate")
}

/// Normals, and tangents where a normal map wants them. `loose(face)`: not in the atlas, so its edges are hard by angle alone.
pub(crate) fn shade(m: &mut Mesh, deg: f32, tangents: bool, loose: impl Fn(usize) -> bool) -> Res<()> {
    let mut cut = m.attr("uv").map_or_else(|| vec![0.0; m.tri.len() * 6], |a| corners(m, a));
    for (f, c) in cut.chunks_exact_mut(6).enumerate() { if loose(f) { for k in 0..3 { c[2 * k] = f as f32 + 2.0; c[2 * k + 1] = 9.0; } } }
    m.set("cut", Dom::Corner, 2, cut);
    let n = geo::normals(m, deg, Some("cut"));
    m.attrs.retain(|a| a.name != "cut");
    m.set("normal", Dom::Corner, 3, n?);
    if tangents && m.attr("uv").is_some() { let t = geo::tangents(m)?; m.set("tangent", Dom::Corner, 4, t); }
    Ok(())
}
/// `shade` for a reduced mesh: a thin board folds flat there, and where its uv runs on around the fold the two sides cancel out, which
/// leaves normals that point away from their face. Such faces get edges that are hard by angle alone.
pub(crate) fn shade_cut(m: &mut Mesh, deg: f32, tangents: bool, loose: &[bool]) -> Res<()> {
    shade(m, deg, tangents, |f| loose[f])?;
    let n = &m.attr("normal").unwrap().data;
    let bad: Vec<bool> = n.chunks_exact(9).enumerate().map(|(f, n)| { let c = m.cross(f); loose[f] || n.chunks_exact(3).any(|n| c.dot(v3(n[0], n[1], n[2])) < 0.5 * c.len()) }).collect();
    if bad != loose { shade(m, deg, tangents, |f| bad[f])?; }
    Ok(())
}

/// the glTF alpha of a material is cut out or blended
pub(crate) fn clear(m: &Mat) -> bool { m.alpha != crate::Alpha::Opaque }
