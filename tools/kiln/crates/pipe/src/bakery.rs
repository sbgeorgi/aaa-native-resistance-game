//! The shared atlas: charts, packing, and baking parts that stand apart into one set of maps.
use crate::low::{clear, corners, ground, join, mat_of, per_vertex, pick, scale, Piece};
use crate::{Class, Ctx, Low, Mat, To, Uv};
use base::{bail, par, v2, v3, Attr, Dom, Error, Image, Json, Mesh, Res, M4, V2, V3};
use field::{Graph, Id, In, Op, Program};
use std::borrow::Cow;

/// every output of a material in a fixed order: base, emissive, alpha, rough, metal, ao, height
fn outs(m: &Mat) -> [Option<Id>; 11] {
    let c = |v: Option<[Id; 3]>, k: usize| v.map(|v| v[k]);
    [c(m.base, 0), c(m.base, 1), c(m.base, 2), c(m.emissive, 0), c(m.emissive, 1), c(m.emissive, 2), m.alpha_out, m.rough, m.metal, m.ao, m.height]
}
pub(crate) fn busy(m: &Mat) -> Error { Error(format!("material {}: its graph is borrowed; drop the borrow before build", m.name)) }
fn inputs(m: &Mat) -> Vec<In> {
    let ids: Vec<Id> = outs(m).into_iter().flatten().collect();
    m.graph.try_borrow().map_or(vec![], |g| Program::new(&g, &ids).inputs().to_vec())
}
pub(crate) fn reads(m: &Mat, name: &str) -> bool { inputs(m).iter().any(|i| matches!(i, In::Attr(n, _) if n == name) || (name == "uv" && matches!(i, In::Uv(_)))) }
/// the furthest occlusion a material asks for
fn reach(m: &Mat) -> f32 { inputs(m).iter().map(|i| if let In::Ao { radius, .. } = i { *radius } else { 0.0 }).fold(0.0, f32::max) }

/// A material in a message about the part `of`.
pub(crate) fn called(m: &Mat, of: &str) -> String { if m.name.is_empty() { format!("{of}: its unnamed material") } else { format!("{of}: material {}", m.name) } }
/// Error when a material reads an attribute that `m` lacks.
pub(crate) fn has_inputs(name: &str, mat: &Mat, m: &Mesh, which: &str) -> Res<()> {
    mat.graph.try_borrow().map_err(|_| busy(mat))?;
    for i in inputs(mat) {
        let (attr, k) = match &i { In::Attr(n, k) => (n.as_str(), *k), In::Uv(k) => ("uv", *k), _ => continue };
        if !m.attr(attr).is_some_and(|a| a.n > k as usize) {
            bail!("{} reads component {k} of attribute {attr:?}, which its {which} mesh does not have; it has: {}", called(mat, name), m.attrs.iter().map(|a| format!("{} ({})", a.name, a.n)).collect::<Vec<_>>().join(", "));
        }
    }
    Ok(())
}

/// The constant outputs of a material: base rgba, emissive, rough, metal. Outputs that vary are `None`.
pub(crate) struct Flat { pub base: Option<[f32; 4]>, pub emissive: Option<[f32; 3]>, pub rough: Option<f32>, pub metal: Option<f32> }
pub(crate) fn flat(m: &Mat) -> Res<Flat> {
    let g = m.graph.try_borrow().map_err(|_| busy(m))?;
    let one = |v: Option<Id>, d: f32| v.map_or(Some(d), |v| g.as_const(v));
    let rgb = |v: Option<[Id; 3]>, d: f32| v.map_or(Some([d; 3]), |v| Some([g.as_const(v[0])?, g.as_const(v[1])?, g.as_const(v[2])?]));
    let a = one(m.alpha_out, 1.0);
    Ok(Flat { base: rgb(m.base, 0.8).zip(a).map(|(c, a)| [c[0], c[1], c[2], a]), emissive: rgb(m.emissive, 0.0), rough: one(m.rough, 0.5), metal: one(m.metal, 0.0) })
}

/// Base colour (rgba) of a material at the corners of the faces `faces` of `m`.
pub(crate) fn colours(name: &str, mat: &Mat, m: &Mesh, faces: &[u32]) -> Res<Vec<[f32; 4]>> {
    let mut g = mat.graph.try_borrow_mut().map_err(|_| busy(mat))?;
    let (grey, one) = (g.konst(0.8), g.konst(1.0));
    let ids = { let b = mat.base.unwrap_or([grey; 3]); [b[0], b[1], b[2], mat.alpha_out.unwrap_or(one)] };
    let prog = Program::new(&g, &ids);
    let n = faces.len() * 3;
    let mut cols = vec![];
    for i in prog.inputs() {
        let of = |name: &str, k: usize| -> Vec<f32> { let a = m.attr(name).unwrap(); let c = corners(m, a); faces.iter().flat_map(|&f| (0..3).map(move |j| f as usize * 3 + j)).map(|c0| c[c0 * a.n + k]).collect() };
        cols.push(match i {
            In::P(k) => faces.iter().flat_map(|&f| m.tri[f as usize]).map(|v| m.pos[v as usize][*k as usize]).collect(),
            In::N(k) => of("normal", *k as usize),
            In::Uv(k) => of("uv", *k as usize),
            In::Attr(a, k) => of(a, *k as usize),
            In::Time => vec![0.0; n],
            In::Ao { .. } => bail!("{}: it asks for occlusion, which only a baked texture can hold; give it to='texture', or leave ao out of it and set vertex_ao in the class", called(mat, name)),
        });
    }
    let mut out = vec![vec![0.0; n]; 4];
    prog.eval(&cols.iter().map(|c| &c[..]).collect::<Vec<_>>(), n, &mut out.iter_mut().map(|o| &mut o[..]).collect::<Vec<_>>());
    Ok((0..n).map(|i| [0, 1, 2, 3].map(|k| out[k][i].clamp(0.0, 1.0))).collect())
}

/// `mat` for a part that is baked standing at `at`: it still sees its own P and N. Emission is scaled by `glow`.
fn placed(mat: &Mat, at: &M4, glow: f32) -> Res<[Option<Id>; 11]> {
    let mut o = outs(mat);
    let mut g = mat.graph.try_borrow_mut().map_err(|_| busy(mat))?;
    let g = &mut *g;
    if glow != 1.0 { let k = g.konst(glow); for v in o[3..6].iter_mut().flatten() { *v = g.op(Op::Mul, &[*v, k]); } }
    if *at == M4::ID { return Ok(o); }
    let (inv, size) = (at.inv(), scale(at));
    if !size.is_finite() || size < 1e-9 { bail!("material {}: its part is scaled to nothing", mat.name); }
    let sum = |g: &mut Graph, x: [Id; 3], m: [f32; 3], c: f32| -> Id {
        let mut s = g.konst(c);
        for k in 0..3 { let f = g.konst(m[k]); let t = g.op(Op::Mul, &[x[k], f]); s = g.op(Op::Add, &[s, t]); }
        s
    };
    // two rounds, because the new P mentions the old one
    let (p, n) = (g.p(), g.n());
    let hold: [Id; 6] = std::array::from_fn(|k| g.input(In::Attr(format!("\u{1}{k}"), 0)));
    let pp: [Id; 3] = std::array::from_fn(|r| sum(g, p, [inv.0[0][r], inv.0[1][r], inv.0[2][r]], inv.0[3][r]));
    let mut nn: [Id; 3] = std::array::from_fn(|r| sum(g, n, [at.0[r][0] / size, at.0[r][1] / size, at.0[r][2] / size], 0.0));
    let len = |c: usize| v3(at.0[c][0], at.0[c][1], at.0[c][2]).len();
    if (0..3).any(|c| (len(c) / size - 1.0).abs() > 1e-4) {
        let mut s = g.konst(0.0);
        for c in nn { let q = g.op(Op::Mul, &[c, c]); s = g.op(Op::Add, &[s, q]); }
        let l = g.op(Op::Sqrt, &[s]);
        nn = nn.map(|c| g.op(Op::Div, &[c, l]));
    }
    for v in o.iter_mut().flatten() {
        for k in 0..3 { *v = g.replace(*v, p[k], hold[k]); *v = g.replace(*v, n[k], hold[k + 3]); }
        for k in 0..3 { *v = g.replace(*v, hold[k], pp[k]); *v = g.replace(*v, hold[k + 3], nn[k]); }
    }
    if let Some(h) = &mut o[10] { let k = g.konst(size); *h = g.op(Op::Mul, &[*h, k]); }
    Ok(o)
}

/// A high mesh to bake from, standing at `at`.
pub(crate) struct High<'a> { pub name: &'a str, pub mesh: &'a Mesh, pub mats: &'a [Mat], pub at: M4 }
/// Low faces with one cage; uv, normals and tangents ready, in the space the highs stand in.
pub(crate) struct Target { pub mesh: Mesh, pub cage: f32, pub depth: f32, pub alpha: bool }
/// Finished maps: base, normal, orm, emissive.
pub(crate) struct Atlas { pub maps: [Option<Image>; 4], pub strength: f32, pub report: Json }
impl Default for Atlas { fn default() -> Atlas { Atlas { maps: [None, None, None, None], strength: 0.0, report: Json::Null } } }

/// `geo::normals` for a mesh without hard edges, at a sixth of its memory: one normal a vertex. `None` when a face stands more than half
/// of `deg` off its vertex, because only then can two neighbours be `deg` apart.
pub(crate) fn soft_normals(m: &Mesh, deg: f32) -> Option<Vec<f32>> {
    // scaled first: the squared length of a millimetre triangle's normal underflows the zero test in norm()
    let unit = |v: V3| { let s = v.abs().max_el(); if s > 0.0 { (v / s).norm() } else { V3::default() } };
    let mut sum = vec![V3::default(); m.pos.len()];
    // the angles on all threads, a block at a time; the sums in the order of the triangles
    for part in m.tri.chunks(1 << 16) {
        let angles = par::fill(part.len(), 2048, |i| {
            let p = part[i].map(|i| m.pos[i as usize]);
            let at = |k: usize| unit(p[(k + 1) % 3] - p[k]).dot(unit(p[(k + 2) % 3] - p[k])).clamp(-1.0, 1.0).acos();
            [at(0), at(1), at(2)]
        });
        for (t, angle) in part.iter().zip(angles) {
            let p = t.map(|i| m.pos[i as usize]);
            let face = (p[1] - p[0]).cross(p[2] - p[0]);
            for k in 0..3 { sum[t[k] as usize] = sum[t[k] as usize] + face * angle[k]; }
        }
    }
    par::chunks(&mut sum, 4096, |_, n| n.iter_mut().for_each(|n| *n = unit(*n)));
    let cos = if deg >= 180.0 { -2.0 } else { (deg.max(0.0) * 0.5).to_radians().cos() - 1e-6 };
    let ok = m.tri.iter().all(|t| {
        let [a, b, c] = t.map(|i| m.pos[i as usize]);
        let face = unit((b - a).cross(c - a));
        t.iter().all(|&v| { let n = sum[v as usize]; n != V3::default() && (face == V3::default() || face.dot(n) >= cos) })
    });
    ok.then(|| sum.iter().flat_map(|n| [n.x, n.y, n.z]).collect())
}

/// Rays and samples of a build, thinned out for a draft.
fn effort(c: &Class, ctx: &Ctx) -> (u32, u32, u32) {
    let b = &c.bake;
    if ctx.draft { (1, b.ao_rays.min(4), b.mat_ao_rays.min(4)) } else { (b.samples, b.ao_rays, b.mat_ao_rays) }
}

pub(crate) fn bake(highs: &[High], targets: &[Target], sizes: [Option<(usize, usize)>; 4], floor: Option<f32>, c: &Class, ctx: &Ctx) -> Res<Atlas> {
    let glow = highs.iter().flat_map(|h| h.mats).filter(|m| matches!(m.to, To::Texture) && m.emissive.is_some()).map(|m| m.glow).fold(0.0, f32::max);
    let mut ids = vec![];
    for h in highs { for m in h.mats { ids.push((m, placed(m, &h.at, if glow > 0.0 { m.glow / glow } else { 1.0 })?)); } }
    let graphs = ids.iter().map(|(m, _)| m.graph.try_borrow().map_err(|_| busy(m))).collect::<Res<Vec<_>>>()?;
    let mats: Vec<bake::Material> = ids.iter().zip(&graphs).map(|((_, o), graph)| {
        let rgb = |k: usize| Some([o[k]?, o[k + 1]?, o[k + 2]?]);
        bake::Material { graph, base: rgb(0), emissive: rgb(3), alpha: o[6], rough: o[7], metal: o[8], ao: o[9], height: o[10] }
    }).collect();
    let many = highs.len() > 1;
    let mut mat0 = 0;
    let (mut list, mut normal) = (vec![], None);
    for h in highs {
        for (k, m) in h.mats.iter().enumerate() { if (0..h.mesh.tri.len()).any(|f| mat_of(h.mesh, f) == k) { has_inputs(h.name, m, h.mesh, "high")?; } }
        let smooth = h.mesh.attr("normal").is_none() && (many || c.bake.smooth_deg > 0.0);
        let mut m = Cow::Borrowed(h.mesh);
        if smooth {
            let (dom, n) = match soft_normals(&m, c.bake.smooth_deg) { Some(n) => (Dom::Vert, n), None => per_vertex(&m, geo::normals(&m, c.bake.smooth_deg, None)?) };
            // a lone mesh in place stays borrowed: a copy would set the memory peak of the whole build
            if many || h.at != M4::ID { m.to_mut().set("normal", dom, 3, n); } else { normal = Some(Attr { name: "normal".into(), dom, n: 3, data: n }); }
        }
        if h.at != M4::ID { gltf::xform_mesh(m.to_mut(), &h.at, &[]); }
        if mat0 > 0 { let d = (0..m.tri.len()).map(|f| (mat_of(&m, f) + mat0) as f32).collect(); m.to_mut().set("mat", Dom::Face, 1, d); }
        mat0 += h.mats.len();
        list.push(m);
    }
    let high = if many { Cow::Owned(join(list)?) } else { list.pop().unwrap() };
    let floor = floor.map(|z| { let (lo, hi) = high.bounds(); ground(z, lo, hi, c.bake.ao_radius) });
    let floor: Vec<&Mesh> = floor.iter().collect();
    let (samples, rays, mat_rays) = effort(c, ctx);
    let mut out = Atlas { strength: glow.max(0.0), ..Default::default() };
    let (mut cover, mut stats) = (0.0, [0.0f32; 5]);
    for (i, t) in targets.iter().enumerate() {
        let mut job = bake::Job::new(&t.mesh, &high, &mats);
        job.occluders = &floor;
        job.high_normal = normal.as_ref();
        job.sizes = bake::Sizes { base: sizes[0], normal: sizes[1], orm: sizes[2], emissive: sizes[3].filter(|_| glow > 0.0) };
        (job.alpha, job.cage, job.depth, job.samples, job.mat_ao_rays, job.margin, job.sharpen) = (t.alpha, t.cage, t.depth, samples, mat_rays, c.bake.margin_px, c.bake.sharpen);
        job.ao = bake::Ao { rays, radius: c.bake.ao_radius, falloff: c.bake.ao_falloff };
        let m = bake::bake(&job)?;
        let r = &m.report;
        cover += r.coverage;
        for (s, v) in stats.iter_mut().zip([r.miss, r.near, r.overlap, r.above, r.below]) { *s = s.max(v); }
        let new = [m.base, m.normal, m.orm, m.emissive];
        if i == 0 { out.maps = new; continue; }
        for (old, new) in out.maps.iter_mut().zip(new) { if let (Some(o), Some(n)) = (old, new) { lay_over(o, n, &t.mesh, c.bake.margin_px as f32 * 0.5, sizes.iter().flatten().map(|s| s.0).max().unwrap()); } }
    }
    let pct = |v: f32| Json::from((v * 1e4).round() / 100.0);
    out.report = Json::obj([("coverage_pct", pct(cover)), ("miss_pct", pct(stats[0])), ("near_pct", pct(stats[1])), ("overlap_pct", pct(stats[2])), ("above_pct", pct(stats[3])), ("below_pct", pct(stats[4]))]);
    Ok(out)
}

/// Copies the texels in and around the charts of `m` from `new` to `old`. `margin` is in texels of a map `full` wide.
fn lay_over(old: &mut Image, new: Image, m: &Mesh, margin: f32, full: usize) {
    let four = |i: &Image| if i.ch == 3 { Image { ch: 4, px: i.px.chunks_exact(3).flat_map(|p| [p[0], p[1], p[2], 255]).collect(), ..*i } } else { i.clone() };
    let new = if old.ch != new.ch { *old = four(old); four(&new) } else { new };
    let (w, h, ch) = (new.w, new.h, new.ch);
    let r = margin * w as f32 / full as f32 + 0.75;
    let uv = corners(m, m.attr("uv").unwrap());
    let mut own = vec![false; w * h];
    for t in uv.chunks_exact(6) {
        let p: [V2; 3] = std::array::from_fn(|k| v2(t[2 * k] * w as f32, (1.0 - t[2 * k + 1]) * h as f32));
        let span = |a: [f32; 3], n: usize| { let (lo, hi) = (a[0].min(a[1]).min(a[2]) - r, a[0].max(a[1]).max(a[2]) + r); lo.max(0.0) as usize..(hi.ceil().max(0.0) as usize).min(n) };
        for y in span(p.map(|p| p.y), h) { for x in span(p.map(|p| p.x), w) {
            let q = v2(x as f32 + 0.5, y as f32 + 0.5);
            let mut side = [0.0; 3];
            let mut d = f32::MAX;
            for k in 0..3 {
                let (a, b) = (p[k], p[(k + 1) % 3]);
                let (e, f) = (v2(b.x - a.x, b.y - a.y), v2(q.x - a.x, q.y - a.y));
                side[k] = e.x * f.y - e.y * f.x;
                let s = ((e.x * f.x + e.y * f.y) / (e.x * e.x + e.y * e.y).max(1e-12)).clamp(0.0, 1.0);
                d = d.min((f.x - e.x * s).hypot(f.y - e.y * s));
            }
            if d <= r || side.iter().all(|s| *s >= 0.0) || side.iter().all(|s| *s <= 0.0) { own[y * w + x] = true; }
        } }
    }
    for (i, _) in own.iter().enumerate().filter(|o| *o.1) { old.px[i * ch..(i + 1) * ch].copy_from_slice(&new.px[i * ch..(i + 1) * ch]); }
}

pub(crate) fn textured(q: &Piece, f: usize) -> bool { matches!(q.part.mats[mat_of(&q.low, f)].to, To::Texture) }

/// Gives every textured piece its place in the atlas. Returns what there is to report.
pub(crate) fn unwrap(p: &mut [Piece], size: u32, c: &Class) -> Res<Option<(uv::Packed, Vec<String>, (f32, String))>> {
    let (mut all, mut chart, mut dens) = (vec![], vec![], vec![]);
    let mut spots = vec![];
    let fixed = p.iter().any(|q| q.part.uv == Uv::Fixed);
    let view = c.unwrap.view.map(V3::from);
    for (i, q) in p.iter_mut().enumerate() {
        let faces: Vec<u32> = (0..q.low.tri.len() as u32).filter(|&f| textured(q, f as usize)).collect();
        let images = q.part.mats.iter().any(|m| matches!(m.to, To::Images(_)));
        let own = q.low.attr("uv").filter(|a| a.n == 2 && a.dom != Dom::Face).map(|a| corners(&q.low, a));
        if own.as_ref().is_some_and(|u| u.iter().any(|v| !v.is_finite())) { bail!("{}: \"uv\" holds a value that is not a number", q.name); }
        if (images || (q.part.uv == Uv::Fixed && !faces.is_empty())) && own.is_none() { bail!("{}: it wants its own \"uv\" (two floats per corner or vertex), but the low mesh has none; use Low::Given or Low::Same", q.name); }
        if faces.is_empty() { continue; }
        if fixed && q.part.uv != Uv::Fixed { bail!("{}: the atlas mixes fixed and packed uvs; give every textured part Uv::Fixed, or none", q.name); }
        let own = own.unwrap_or_else(|| vec![0.0; q.low.tri.len() * 6]);
        if fixed { q.low.set("uv", Dom::Corner, 2, own); continue; }
        let m = if faces.len() == q.low.tri.len() { Cow::Borrowed(&q.low) } else { Cow::Owned(pick(&q.low, &faces)) };
        let mut uv: Vec<V2> = faces.iter().flat_map(|&f| own[f as usize * 6..][..6].chunks_exact(2)).map(|u| v2(u[0], u[1])).collect();
        let mut ids = vec![0u32; faces.len()];
        let mut loose: Vec<u32> = (0..faces.len() as u32).collect();
        let mut n = 0;
        if q.part.uv == Uv::Auto && matches!(q.part.low, Low::Same | Low::Given(_)) && q.low.attr("uv").is_some() {
            (ids, loose) = uv::adopt(&m, &mut uv)?;
            n = ids.iter().max().map_or(0, |m| m + 1);
        }
        if !loose.is_empty() {
            let (u, k) = uv::unwrap(&pick(&m, &loose), &uv::Unwrap { angle_deg: c.unwrap.angle_deg, max_stretch: c.unwrap.max_stretch, hide: view }).map_err(|e| Error(format!("{}: {e}", q.name)))?;
            for (i, &f) in loose.iter().enumerate() { ids[f as usize] = n + k[i]; uv[f as usize * 3..][..3].copy_from_slice(&u[i * 3..][..3]); }
        }
        // numbers without gaps, and the mean density per chart
        let mut sum: Vec<(f32, f32)> = vec![];
        let mut map = std::collections::HashMap::new();
        for (f, k) in ids.iter_mut().enumerate() {
            *k = *map.entry(*k).or_insert_with(|| { sum.push((0.0, 0.0)); sum.len() as u32 - 1 });
            let (a, d) = (crate::low::face_area(&m, &m.tri[f]).max(1e-12), m.attr("dens").map_or(1.0, |d| d.data[f]));
            sum[*k as usize].0 += a; sum[*k as usize].1 += a * d;
        }
        let k = q.part.density * scale(&q.place);
        let base = dens.len() as u32;
        for (a, d) in sum { let v = d / a * k; if !(v > 0.0 && v.is_finite()) { bail!("{}: texel density must be above 0, got {v}; check \"dens\"", q.name); } dens.push(v); }
        spots.push((i, faces, all.len()));
        all.extend(uv); chart.extend(ids.iter().map(|k| k + base));
    }
    if all.is_empty() { return Ok(None); }
    let pack = uv::pack(&mut all, &chart, &dens, &uv::Pack { size_px: size, margin_px: c.bake.margin_px, rotate: c.unwrap.rotate, fill_target: c.unwrap.fill })?;
    // the longest chart decides how large all can be
    let mut span = vec![[f32::MAX, f32::MAX, f32::MIN, f32::MIN]; dens.len()];
    for (c, u) in all.iter().enumerate() { let s = &mut span[chart[c / 3] as usize]; *s = [s[0].min(u.x), s[1].min(u.y), s[2].max(u.x), s[3].max(u.y)]; }
    let (mut over, mut long) = (vec![], (0.0, String::new()));
    for (i, faces, at) in spots {
        for k in 0..faces.len() { let s = span[chart[at / 3 + k] as usize]; let l = (s[2] - s[0]).max(s[3] - s[1]); if l > long.0 { long = (l, p[i].name.clone()); } }
        if pack.overlaps > 0 && uv::overlaps(&all[at..at + faces.len() * 3], size as usize) > 0 { over.push(p[i].name.clone()); }
        let low = &mut p[i].low;
        let mut uv = low.attr("uv").map_or_else(|| vec![0.0; low.tri.len() * 6], |a| corners(low, a));
        for (k, f) in faces.iter().enumerate() { for j in 0..3 { let u = all[at + k * 3 + j]; uv[*f as usize * 6 + j * 2] = u.x; uv[*f as usize * 6 + j * 2 + 1] = u.y; } }
        low.set("uv", Dom::Corner, 2, uv);
    }
    Ok(Some((pack, over, long)))
}

/// Bakes the textured faces of all pieces. Groups stand apart, so that what moves separately does not shade its neighbour.
pub(crate) fn atlas(p: &[Piece], sizes: [Option<(usize, usize)>; 4], c: &Class, ctx: &Ctx) -> Res<Atlas> {
    let used: Vec<usize> = (0..p.len()).filter(|&i| (0..p[i].low.tri.len()).any(|f| textured(&p[i], f))).collect();
    if used.is_empty() || sizes.iter().all(Option::is_none) { return Ok(Atlas::default()); }
    // everything of a group that holds a textured piece takes part, for its shadow
    let on: Vec<usize> = (0..p.len()).filter(|&i| used.iter().any(|&u| p[u].group == p[i].group)).collect();
    let gap = on.iter().flat_map(|&i| &p[i].part.mats).map(reach).fold(c.bake.ao_radius.max(c.bake.cage + c.bake.depth), f32::max) * 1.5;
    let mut span: Vec<(usize, f32, f32)> = vec![]; // group, lowest and highest x
    for &i in &on {
        let (lo, hi) = p[i].part.high.pos.iter().chain(&p[i].low.pos).fold((f32::MAX, f32::MIN), |s, v| { let x = p[i].place.point(*v).x; (s.0.min(x), s.1.max(x)) });
        match span.iter_mut().find(|s| s.0 == p[i].group) { Some(s) => { s.1 = s.1.min(lo); s.2 = s.2.max(hi); } None => span.push((p[i].group, lo, hi)) }
    }
    let mut x = span[0].1;
    let shift: Vec<(usize, f32)> = span.iter().enumerate().map(|(k, (g, lo, hi))| { let d = if k == 0 { 0.0 } else { x - lo }; x += hi - lo + gap; (*g, d) }).collect();
    let at = |i: usize| { let mut m = p[i].place; m.0[3][0] += shift.iter().find(|s| s.0 == p[i].group).unwrap().1; m };
    let highs: Vec<High> = on.iter().map(|&i| High { name: &p[i].name, mesh: &p[i].part.high, mats: &p[i].part.mats, at: at(i) }).collect();
    let mut sets: Vec<((u32, u32, bool), Vec<Mesh>)> = vec![];
    for &i in &used {
        let q = &p[i];
        let (cage, depth) = (q.part.cage.unwrap_or(c.bake.cage), q.part.depth.unwrap_or(c.bake.depth));
        if !(cage >= 0.0 && depth >= 0.0 && cage + depth > 0.0 && (cage + depth).is_finite()) { bail!("{}: cage {cage} and depth {depth} must be 0 or more, and not both 0", q.name); }
        for alpha in [false, true] {
            let faces: Vec<u32> = (0..q.low.tri.len()).filter(|&f| textured(q, f) && clear(&q.part.mats[mat_of(&q.low, f)]) == alpha).map(|f| f as u32).collect();
            if faces.is_empty() { continue; }
            let mut m = pick(&q.low, &faces);
            m.attrs.retain(|a| matches!(a.name.as_str(), "uv" | "normal" | "tangent"));
            gltf::xform_mesh(&mut m, &at(i), &[]);
            let key = (cage.to_bits(), depth.to_bits(), alpha);
            match sets.iter_mut().find(|s| s.0 == key) { Some(s) => s.1.push(m), None => sets.push((key, vec![m])) }
        }
    }
    let targets = sets.into_iter().map(|((cage, depth, alpha), m)| Ok(Target { mesh: join(m.into_iter().map(Cow::Owned).collect())?, cage: f32::from_bits(cage), depth: f32::from_bits(depth), alpha })).collect::<Res<Vec<_>>>()?;
    bake(&highs, &targets, sizes, c.ground, c, ctx)
}
