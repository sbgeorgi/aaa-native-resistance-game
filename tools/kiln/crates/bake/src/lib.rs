//! High to low texture baking.
//!
//! Every texel of the low mesh's atlas sends `samples` rays from the cage down to the high mesh, runs the material found there and averages
//! the results; ambient occlusion and the materials' own `Ao` inputs are traced on the high mesh. Work goes tile by tile straight into the
//! u8 maps, so memory hardly grows with map size or sample count.
//!
//! ```no_run
//! # use base::Mesh; use bake::*; use field::Graph;
//! # let (low, high): (Mesh, Mesh) = (Mesh::default(), Mesh::default());
//! let mut g = Graph::default();
//! let p = g.p();
//! let oak = Material { base: Some(p), ..Material::new(&g) };
//! let mut job = Job::new(&low, &high, std::slice::from_ref(&oak));
//! job.sizes = Sizes { base: Some((1024, 1024)), normal: Some((1024, 1024)), orm: Some((512, 512)), emissive: None };
//! let maps = bake(&job).unwrap();
//! println!("{:.1}% missed", maps.report.miss * 100.0);
//! ```
mod fill;
mod light;
mod sample;
mod shade;
mod tile;
#[cfg(test)]
mod tests;

use base::{bail, par, Attr, Dom, Image, Mesh, Res, V3};
use bvh::Bvh;
use field::{Graph, Id, Id3};
use sample::{Probe, Scene, Seed, Spot};
use std::sync::Mutex;

/// What a surface looks like: nodes of one graph, evaluated at points of the high mesh. Outputs left `None` take the neutral value.
#[derive(Clone, Copy)]
pub struct Material<'a> {
    pub graph: &'a Graph,
    /// linear rgb (neutral 0.8)
    pub base: Option<Id3>,
    /// 1 = opaque; used when `Job::alpha` is on
    pub alpha: Option<Id>,
    /// neutral 0.5
    pub rough: Option<Id>,
    /// neutral 0
    pub metal: Option<Id>,
    /// multiplies the traced ambient occlusion
    pub ao: Option<Id>,
    /// linear rgb, neutral black
    pub emissive: Option<Id3>,
    /// metres along the normal; only its slope is baked, into the normal map
    pub height: Option<Id>,
}
impl<'a> Material<'a> {
    /// The neutral material over `graph`.
    pub fn new(graph: &'a Graph) -> Material<'a> {
        Material { graph, base: None, alpha: None, rough: None, metal: None, ao: None, emissive: None, height: None }
    }
}

/// (width, height) of each map; `None` = do not bake it. Sizes may differ, but need a common divisor of at least 1/256 of the largest.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Sizes { pub base: Option<(usize, usize)>, pub normal: Option<(usize, usize)>, pub orm: Option<(usize, usize)>, pub emissive: Option<(usize, usize)> }

/// Ambient occlusion of the ORM red channel. `rays` that an ORM texel's value rests on, 0 = none; where neighbours lie on one surface they share them. On a map smaller than the others every sample texel gets up to 32 of them, so that what is one texel wide stays sharp. A hit at distance t darkens by (1 - t/radius)^falloff; 0 = every hit counts fully.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Ao { pub rays: u32, pub radius: f32, pub falloff: f32 }

/// Everything `bake` needs; start from [`Job::new`].
#[derive(Clone)]
pub struct Job<'a> {
    /// "uv" inside 0..1, "normal" and, for a normal map, "tangent", each per corner or vertex. The normal is also the direction rays come from.
    pub low: &'a Mesh,
    /// "mat" per face picks the material (0 without it); the attributes the materials read; "normal" if it is not faceted.
    /// Baking a mesh onto itself is fine.
    pub high: &'a Mesh,
    /// normals to use instead of the high mesh's "normal", so that a big mesh need not be copied to get some
    pub high_normal: Option<&'a Attr>,
    pub materials: &'a [Material<'a>],
    /// meshes that only cast occlusion, such as the ground
    pub occluders: &'a [&'a Mesh],
    pub sizes: Sizes,
    /// base becomes RGBA and what no ray hits is transparent, instead of searched for: for leaf cards and cutouts
    pub alpha: bool,
    /// how far the high mesh may stand above the low one, metres
    pub cage: f32,
    /// how far it may lie below, metres
    pub depth: f32,
    /// rays per texel of the largest map
    pub samples: u32,
    pub ao: Ao,
    /// the same as `ao.rays` for each `Ao` input of a material, per texel of the largest map; a texel has one value
    pub mat_ao_rays: u32,
    /// texels each chart grows by; the rest is filled with a smooth background
    pub margin: u32,
    /// unsharp mask on the base map, 0 = off, 0.5 = clearly visible
    pub sharpen: f32,
    /// bake only low faces with this "mat"
    pub only: Option<u32>,
}
impl<'a> Job<'a> {
    /// Neutral settings; set `sizes` before baking.
    pub fn new(low: &'a Mesh, high: &'a Mesh, materials: &'a [Material<'a>]) -> Job<'a> {
        Job {
            low, high, high_normal: None, materials, occluders: &[], sizes: Sizes::default(), alpha: false, cage: 0.012, depth: 0.05, samples: 8,
            ao: Ao { rays: 32, radius: 0.25, falloff: 1.0 }, mat_ao_rays: 16, margin: 4, sharpen: 0.0, only: None,
        }
    }
}

/// One map's values (0..1 as stored in the file) over the texels the high mesh reached; channels the map lacks stay 0.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Stat { pub texels: usize, pub mean: [f32; 4], pub dev: [f32; 4], pub min: [u8; 4], pub max: [u8; 4] }

/// How well the high mesh was reached. `hit`, `near` and `miss` are shares of all samples and sum to 1.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Report {
    /// share of the atlas covered by charts
    pub coverage: f32,
    pub hit: f32,
    /// no ray hit, taken from the nearest surface point within the larger of cage and depth
    pub near: f32,
    /// nothing within reach: filled from neighbours, or transparent
    pub miss: f32,
    /// low faces that missed most: (face, share of its samples), at most 8. Raise cage or depth, or fix the low mesh there.
    pub worst: Vec<(u32, f32)>,
    /// share of samples wanted by more than one low face; the lowest face number gets them
    pub overlap: f32,
    /// low faces whose uv triangle has no area; they get no texels
    pub flat_uv: usize,
    /// highest hit above the low surface and deepest below it, metres. Close to cage or depth means they are tight.
    pub above: f32,
    pub below: f32,
    /// samples where a material gave NaN or infinity; they count as 0
    pub not_finite: usize,
}

/// The baked maps, 3 channels each (base has 4 with `Job::alpha`), row 0 at the top.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Maps {
    /// sRGB
    pub base: Option<Image>,
    /// tangent space, +Y up
    pub normal: Option<Image>,
    /// occlusion, roughness, metal
    pub orm: Option<Image>,
    /// sRGB
    pub emissive: Option<Image>,
    pub report: Report,
    /// base, normal, orm, emissive; zero for maps that were not asked for
    pub stats: [Stat; 4],
}

/// Largest map side.
const MAX_SIDE: usize = 8192;
/// Tile side aimed for, and the largest one put up with when the map sizes have no better common divisor.
const TILE: usize = 32;
const MAX_TILE: usize = 256;

/// Tiles along one axis so that every map gets whole texels in each.
fn split(sizes: &[usize], samples: u32) -> Res<usize> {
    let g = sizes.iter().fold(0, |mut a, &b| { let mut b = b; while b > 0 { (a, b) = (b, a % b); } a });
    let top = *sizes.iter().max().unwrap();
    let t = (1..=g).find(|t| g % t == 0 && top / t <= ((1 << 14) / samples).isqrt().clamp(4, TILE as u32) as usize).unwrap_or(g);
    if top / t > MAX_TILE { bail!("map sizes {sizes:?} have no useful common divisor; use multiples of one power of two, such as 1024 and 512"); }
    Ok(t)
}

fn check(j: &Job) -> Res<()> {
    let named = |m: &Mesh, who: &str| m.check().map_err(|e| base::Error(format!("{who} mesh: {e}")));
    named(j.low, "low")?;
    named(j.high, "high")?;
    for o in j.occluders { named(o, "occluder")?; }
    if j.low.tri.is_empty() { bail!("the low mesh has no triangles"); }
    if j.high.tri.is_empty() { bail!("the high mesh has no triangles; pass the low mesh as high to bake it onto itself"); }
    let ok = |v: f32, hi: f32| v >= 0.0 && v <= hi;
    if !ok(j.cage, 1e6) || !ok(j.depth, 1e6) || j.cage + j.depth == 0.0 { bail!("cage {} and depth {} are metres, at least 0 and not both 0", j.cage, j.depth); }
    if !(1..=1024).contains(&j.samples) { bail!("samples {} must be 1..=1024", j.samples); }
    if j.ao.rays > 4096 || !(1..=4096).contains(&j.mat_ao_rays) { bail!("ao rays {} must be 0..=4096 and mat_ao_rays {} 1..=4096", j.ao.rays, j.mat_ao_rays); }
    if j.ao.rays > 0 && !(ok(j.ao.radius, 1e6) && j.ao.radius > 0.0 && ok(j.ao.falloff, 100.0)) { bail!("ao radius {} must be above 0 metres and falloff {} 0..=100", j.ao.radius, j.ao.falloff); }
    if !ok(j.sharpen, 10.0) { bail!("sharpen {} must be 0..=10", j.sharpen); }
    if j.alpha && j.sizes.base.is_none() { bail!("alpha is stored in the base map: give it a size"); }
    if let Some(a) = j.high.attr("mat") {
        if (a.dom, a.n) != (Dom::Face, 1) { bail!("attribute mat of the high mesh must hold one number per face, it is {:?} x {}", a.dom, a.n); }
        let n = j.materials.len() as f32;
        if let Some(i) = a.data.iter().position(|&m| !(m >= 0.0 && m < n)) { bail!("face {i} of the high mesh has material {}, but there are {n}", a.data[i]); }
    } else if j.materials.is_empty() { bail!("the job has no materials"); }
    Ok(())
}

/// Bakes the maps `job.sizes` asks for. The same job gives the same bytes on any number of threads.
pub fn bake(job: &Job) -> Res<Maps> {
    check(job)?;
    let s = &job.sizes;
    let wanted: Vec<(usize, (usize, usize))> = [s.base, s.normal, s.orm, s.emissive].into_iter().enumerate().filter_map(|(k, s)| Some((k, s?))).collect();
    if wanted.is_empty() { bail!("no map has a size: set at least one of job.sizes"); }
    if let Some((_, (w, h))) = wanted.iter().find(|(_, (w, h))| !(1..=MAX_SIDE).contains(w) || !(1..=MAX_SIDE).contains(h)) { bail!("map size {w} x {h} must be 1..={MAX_SIDE} on each side"); }
    let nx = split(&wanted.iter().map(|m| m.1.0).collect::<Vec<_>>(), job.samples)?;
    let ny = split(&wanted.iter().map(|m| m.1.1).collect::<Vec<_>>(), job.samples)?;
    let (w, h) = (wanted.iter().map(|m| m.1.0).max().unwrap(), wanted.iter().map(|m| m.1.1).max().unwrap());
    // a thread holds the samples of a whole tile
    if (w / nx) * (h / ny) * job.samples as usize > 1 << 19 { bail!("{} samples a texel need too much memory for map sizes that share so few divisors: use fewer, or multiples of one power of two, such as 1024 and 512", job.samples); }

    let own = Bvh::new(&job.high.pos, &job.high.tri);
    let (shaders, probes) = shade::compile(job)?;
    let extra = (!job.occluders.is_empty()).then(|| join(job.occluders));
    let pieces = probes.iter().any(|p| p.local).then(|| sample::pieces(&job.high.tri, job.high.pos.len()));
    let scene = Scene { own: &own, tri: &job.high.tri, piece: pieces.as_deref(), extra: extra.as_ref() };
    let plan = tile::Plan::new(job, scene, (shaders, probes), &wanted, (nx, ny))?;

    // maps of one size share a mask: bit k = map k has a value there, bit 4 = a chart is there
    let mut masks: Vec<((usize, usize), Vec<u8>)> = vec![];
    for (_, z) in &wanted { if !masks.iter().any(|m| m.0 == *z) { masks.push((*z, vec![0; z.0 * z.1])); } }
    let mut images: Vec<Image> = wanted.iter().map(|&(k, (w, h))| Image::new(w, h, if k == tile::BASE && job.alpha { 4 } else { 3 })).collect();
    let sink = Mutex::new((&mut images, &mut masks, tile::Tally::new(job.low.tri.len())));
    par::each(nx * ny, |t| {
        let out = plan.tile(t % nx, t / nx);
        let mut g = sink.lock().unwrap();
        let (images, masks, tally) = &mut *g;
        for (i, m) in out.maps.iter().enumerate() {
            let ((k, z), im) = (wanted[i], &mut images[i]);
            let mask = &mut masks.iter_mut().find(|m| m.0 == z).unwrap().1;
            let (tw, th, ch) = (z.0 / nx, z.1 / ny, im.ch);
            for y in 0..th {
                let at = (t / nx * th + y) * z.0 + t % nx * tw;
                im.px[at * ch..(at + tw) * ch].copy_from_slice(&m.px[y * tw * ch..(y + 1) * tw * ch]);
                for (d, s) in mask[at..at + tw].iter_mut().zip(&m.mask[y * tw..]) { *d |= (s & 1) << k | (s >> 1) << 4; }
            }
        }
        tally.add(&out.tally);
    });
    let tally = sink.into_inner().unwrap().2;
    let flat_uv = plan.flat_uv;
    drop(plan);
    drop((own, extra, pieces));
    let report = tally.report(job, flat_uv, w * h)?;

    let mut out = Maps { report, ..Maps::default() };
    for ((k, z), mut im) in wanted.into_iter().zip(images) {
        let mask = &masks.iter().find(|m| m.0 == z).unwrap().1;
        let bit = |b: u8| -> Vec<u8> { par::fill(mask.len(), 1 << 16, |i| (mask[i] >> b) & 1) };
        let mut known = bit(k as u8);
        fill::dilate(&mut im, 0..3, &mut known, job.margin);
        fill::push_pull(&mut im, &known);
        if im.ch == 4 { fill::dilate(&mut im, 3..4, &mut bit(4), job.margin); }
        if k == tile::BASE && job.sharpen > 0.0 { fill::sharpen(&mut im, job.sharpen); }
        out.stats[k] = fill::stat(&im, mask, 1 << k);
        *[&mut out.base, &mut out.normal, &mut out.orm, &mut out.emissive][k] = Some(im);
    }
    Ok(out)
}

fn join(m: &[&Mesh]) -> Bvh {
    let (mut pos, mut tri) = (vec![], vec![]);
    for m in m {
        let at = pos.len() as u32;
        pos.extend_from_slice(&m.pos);
        tri.extend(m.tri.iter().map(|t| t.map(|i| i + at)));
    }
    Bvh::new(&pos, &tri)
}

/// Ambient occlusion per vertex, 1 = open, 0 = shut in: `rays` cosine-weighted rays of length `radius` against the mesh itself and `occluders`,
/// a hit at distance t counting 1 - t/radius. Uses "normal" when the mesh has it, else area-weighted face normals.
pub fn occlude_verts(mesh: &Mesh, occluders: &[&Mesh], rays: u32, radius: f32) -> Res<Vec<f32>> {
    mesh.check()?;
    for o in occluders { o.check()?; }
    if !(1..=65536).contains(&rays) || !(radius > 0.0 && radius.is_finite()) { bail!("rays {rays} must be 1..=65536 and radius {radius} above 0 metres"); }
    let mut face = vec![V3::default(); mesh.pos.len()];
    // the largest triangle at each vertex and its doubled area squared
    let mut big = vec![(0f32, 0u32); mesh.pos.len()];
    for (f, t) in mesh.tri.iter().enumerate() {
        let c = mesh.cross(f);
        for &i in t { face[i as usize] += c; if c.len2() > big[i as usize].0 { big[i as usize] = (c.len2(), f as u32); } }
    }
    let given = mesh.attr("normal");
    if let Some(a) = given.filter(|a| a.n != 3 || a.dom == Dom::Face) { bail!("attribute normal must hold 3 floats per vertex or corner, it is {:?} x {}", a.dom, a.n); }
    let mut n = vec![V3::default(); if given.is_some() { mesh.pos.len() } else { 0 }];
    if let Some(a) = given {
        let v = |i: usize| V3::from([a.data[i * 3], a.data[i * 3 + 1], a.data[i * 3 + 2]]);
        if a.dom == Dom::Vert { for (i, n) in n.iter_mut().enumerate() { *n = v(i); } }
        else { for (c, &i) in mesh.tri.as_flattened().iter().enumerate() { n[i as usize] += v(c); } }
    }
    let own = Bvh::new(&mesh.pos, &mesh.tri);
    let extra = (!occluders.is_empty()).then(|| join(occluders));
    let scene = Scene { own: &own, tri: &mesh.tri, piece: None, extra: extra.as_ref() };
    let q = Probe { radius, falloff: 1.0, inside: false, local: false };
    const SEED: Seed = Seed::new(1);
    // a few thousand rays a task
    Ok(par::fill(mesh.pos.len(), (4096 / rays as usize).max(1), |i| {
        let dir = n.get(i).map(|n| n.norm()).filter(|n| n.finite() && n.len2() > 0.5).unwrap_or(face[i].norm());
        if dir.len2() < 0.5 { return 1.0; }
        // every vertex uses the same pattern: neighbours then err alike and the shading stays smooth
        let ((area, f), p) = (big[i], mesh.pos[i]);
        if area == 0.0 { return scene.open(Spot { p, n: dir, ng: dir, tri: 0 }, &q, rays, &SEED); }
        // a little way into a triangle: at the vertex itself the faces of a hard inner edge touch the ray's origin, and rounding would decide
        let ([a, b, c], g) = (mesh.corners(f as usize), mesh.cross(f as usize).norm());
        let p = p + ((a + b + c) / 3.0 - p) * 0.01;
        scene.open(Spot { p, n: dir, ng: if g.dot(dir) < 0.0 { -g } else { g }, tri: f }, &q, rays, &SEED)
    }))
}
