//! Scenes made ready to draw: decoded materials (`Loaded`) and posed triangles in one tree (`Stage`).
use crate::tex::{decode, Map};
use base::{bail, par, v2, v3, Dom, Error, Json, Mesh, Quat, Res, M4, V2, V3};
use bvh::Bvh;
use gltf::{Alpha, Interp, Path, Sampler, Scene, Tex, TexXform};
use std::{collections::HashMap, sync::{Arc, Mutex}};

/// A scene with its textures decoded; make it once and pose it as often as needed.
pub struct Loaded<'a> {
    pub scene: &'a Scene,
    /// what the pictures will not show, for the caller to pass on
    pub notes: Vec<String>,
    pub(crate) maps: Vec<Map>,
    /// one per scene material, then glTF's default material
    pub(crate) mats: Vec<Mat>,
}
/// a texture of a material: which decoded map, and how to read it
pub(crate) struct Slot { pub map: usize, pub tex: Tex }
pub(crate) struct Mat {
    pub base: [f32; 4], pub base_tex: Option<Slot>,
    pub metal: f32, pub rough: f32, pub mr_tex: Option<Slot>,
    pub normal_tex: Option<Slot>, pub normal_scale: f32,
    pub ao: f32, pub ao_tex: Option<Slot>, /** occlusion is the red channel of `mr_tex`: one read serves both */ pub ao_in_mr: bool,
    pub emissive: V3, pub emissive_tex: Option<Slot>,
    pub alpha: Alpha, pub double: bool, pub unlit: bool, pub phys: Option<Box<Phys>>,
}
/// the MeshPhysicalMaterial part, from KHR_materials_*
pub(crate) struct Phys {
    pub ior: f32, pub specular: f32, pub specular_tex: Option<Slot>, pub specular_color: V3, pub specular_color_tex: Option<Slot>,
    pub coat: f32, pub coat_tex: Option<Slot>, pub coat_rough: f32, pub coat_rough_tex: Option<Slot>,
    pub sheen: V3, pub sheen_tex: Option<Slot>, pub sheen_rough: f32, pub sheen_rough_tex: Option<Slot>,
    pub transmission: f32, pub transmission_tex: Option<Slot>, /** absorption of the whole thickness */ pub tint: V3,
}

fn ext_num(j: &Json, k: &str, or: f32) -> f32 { j.get(k).and_then(Json::num).map_or(or, |v| v as f32) }
fn ext_v3(j: &Json, k: &str, or: V3) -> V3 { match j.get(k).map(Json::arr) { Some([a, b, c]) => { let f = |j: &Json| j.num().unwrap_or(0.0) as f32; v3(f(a), f(b), f(c)) } _ => or } }
/// a texture inside a material extension, in the form `gltf::Material::ext` documents
fn ext_tex(j: &Json, k: &str) -> Option<Tex> {
    let t = j.get(k)?;
    let mut o = Tex::new(t.get("image")?.idx()?);
    if let Some([mag, min, u, v]) = t.get("sampler").map(Json::arr) { let n = |j: &Json| j.idx().unwrap_or(0) as u32; o.sampler = Sampler { mag: n(mag), min: n(min), wrap: [n(u), n(v)] }; }
    o.uv = t.get("texCoord").and_then(Json::idx).unwrap_or(0) as u32;
    if let Some(x) = t.get("extensions").and_then(|e| e.get("KHR_texture_transform")) {
        let two = |k: &str, or: f32| match x.get(k).map(Json::arr) { Some([a, b]) => [a.num().unwrap_or(0.0) as f32, b.num().unwrap_or(0.0) as f32], _ => [or; 2] };
        o.xform = Some(TexXform { offset: two("offset", 0.0), scale: two("scale", 1.0), rot: ext_num(x, "rotation", 0.0) });
        if let Some(uv) = x.get("texCoord").and_then(Json::idx) { o.uv = uv as u32; }
    }
    Some(o)
}

/// decoded texels (largest levels) one scene may hold: eight 2048 x 2048 pictures
const TEXELS: usize = 1 << 25;
/// vertices and triangles one stage may hold, every node that shows a mesh counted
const PARTS: usize = 1 << 23;

impl<'a> Loaded<'a> {
    /// Checks the scene and decodes the images its materials use.
    pub fn new(scene: &'a Scene) -> Res<Loaded<'a>> {
        scene.check()?;
        let mut used = vec![false; scene.materials.len()];
        for p in scene.meshes.iter().flat_map(|g| &g.prims) { if let Some(m) = p.material { used[m] = true; } }
        let mut notes = scene.notes.clone();
        let bare = scene.meshes.iter().flat_map(|g| &g.prims).filter(|p| p.material.is_none()).count();
        if bare > 0 { notes.push(format!("{bare} primitive(s) have no material: drawn as glTF's default, a rough white metal that looks dark")); }
        // the same image is decoded once per colour space
        let (mut jobs, mut ids) = (Vec::<(usize, bool)>::new(), HashMap::new());
        let mut mats = Vec::with_capacity(used.len() + 1);
        let fallback = gltf::Material::default();
        for (i, m) in scene.materials.iter().chain([&fallback]).enumerate() {
            let on = used.get(i).copied().unwrap_or(true);
            let mut slot = |t: Option<Tex>, srgb: bool| -> Res<Option<Slot>> {
                let Some(tex) = t.filter(|_| on) else { return Ok(None) };
                if tex.image >= scene.images.len() { bail!("material {i} {:?} uses image {}, there are {}", m.name, tex.image, scene.images.len()); }
                let map = *ids.entry((tex.image, srgb)).or_insert_with(|| { jobs.push((tex.image, srgb)); jobs.len() - 1 });
                Ok(Some(Slot { map, tex }))
            };
            let ext = |name: &str| m.ext.get(&format!("KHR_materials_{name}")).unwrap_or(&Json::Null);
            for (e, _) in m.ext.items() {
                if on && !["unlit", "ior", "specular", "clearcoat", "sheen", "transmission", "volume", "emissive_strength"].iter().any(|k| e.strip_prefix("KHR_materials_") == Some(k)) {
                    notes.push(format!("material {i} {:?}: {e} is not drawn", m.name));
                }
            }
            let (sp, cc, sh, tr, vol) = (ext("specular"), ext("clearcoat"), ext("sheen"), ext("transmission"), ext("volume"));
            let any = [sp, cc, sh, tr, ext("ior")].iter().any(|e| **e != Json::Null);
            if on && cc.get("clearcoatNormalTexture").is_some() { notes.push(format!("material {i} {:?}: the clearcoat normal map is not drawn", m.name)); }
            let one = V3::splat(1.0);
            let phys = if any && on {
                let (thick, dist) = (ext_num(vol, "thicknessFactor", 0.0), ext_num(vol, "attenuationDistance", f32::INFINITY));
                let c = ext_v3(vol, "attenuationColor", one);
                let tint = |c: f32| if dist > 0.0 && dist.is_finite() { c.max(1e-4).powf(thick / dist) } else { 1.0 };
                Some(Box::new(Phys {
                    ior: ext_num(ext("ior"), "ior", 1.5), specular: ext_num(sp, "specularFactor", 1.0), specular_tex: slot(ext_tex(sp, "specularTexture"), false)?,
                    specular_color: ext_v3(sp, "specularColorFactor", one), specular_color_tex: slot(ext_tex(sp, "specularColorTexture"), true)?,
                    coat: ext_num(cc, "clearcoatFactor", 0.0), coat_tex: slot(ext_tex(cc, "clearcoatTexture"), false)?,
                    coat_rough: ext_num(cc, "clearcoatRoughnessFactor", 0.0), coat_rough_tex: slot(ext_tex(cc, "clearcoatRoughnessTexture"), false)?,
                    sheen: ext_v3(sh, "sheenColorFactor", V3::splat(0.0)), sheen_tex: slot(ext_tex(sh, "sheenColorTexture"), true)?,
                    sheen_rough: ext_num(sh, "sheenRoughnessFactor", 0.0), sheen_rough_tex: slot(ext_tex(sh, "sheenRoughnessTexture"), false)?,
                    transmission: ext_num(tr, "transmissionFactor", 0.0), transmission_tex: slot(ext_tex(tr, "transmissionTexture"), false)?,
                    tint: v3(tint(c.x), tint(c.y), tint(c.z)),
                }))
            } else { None };
            let mat = Mat {
                base: m.base, base_tex: slot(m.base_tex.clone(), true)?, metal: m.metallic, rough: m.rough, mr_tex: slot(m.mr_tex.clone(), false)?,
                normal_tex: slot(m.normal_tex.clone(), false)?, normal_scale: m.normal_scale, ao: m.occlusion, ao_tex: slot(m.occlusion_tex.clone(), false)?,
                ao_in_mr: m.occlusion_tex.is_some() && m.occlusion_tex == m.mr_tex, emissive: V3::from(m.emissive) * m.emissive_strength,
                emissive_tex: slot(m.emissive_tex.clone(), true)?, alpha: m.alpha, double: m.double_sided, unlit: *ext("unlit") != Json::Null, phys,
            };
            mats.push(mat);
        }
        for (i, g) in scene.meshes.iter().enumerate() {
            let needs = |m: &Mat| m.base_tex.is_some() || m.normal_tex.is_some() || m.mr_tex.is_some();
            if g.prims.iter().any(|p| p.mesh.attr("uv").is_none() && p.material.is_some_and(|m| needs(&mats[m]))) { notes.push(format!("mesh {i} {:?} has textures but no uv", g.name)); }
        }
        // a few at a time, trimmed as they come: a small file of large pictures never sits in memory at full size
        let (mut maps, mut full) = (Vec::<Map>::with_capacity(jobs.len()), 0);
        for batch in jobs.chunks(4) {
            let new = par::map(batch.len(), |k| {
                let (i, srgb) = batch[k];
                let im = &scene.images[i];
                decode(&im.bytes).map(|d| Map::new(d, srgb)).map_err(|e| Error(format!("image {i} {:?} ({}): {e}", im.name, im.mime)))
            });
            for m in new { let m = m?; full += m.texels(); maps.push(m); }
            while maps.iter().map(Map::texels).sum::<usize>() > TEXELS {
                let big = maps.iter().map(Map::texels).max().unwrap_or(0);
                maps.iter_mut().filter(|m| m.texels() == big).for_each(|m| { m.levels.remove(0); });
            }
        }
        if full > TEXELS { notes.push(format!("the textures hold {} Mpx, drawn reduced to fit {} Mpx", full >> 20, TEXELS >> 20)); }
        Ok(Loaded { scene, notes, maps, mats })
    }
    /// Triangles over all nodes that show a mesh.
    pub fn tris(&self) -> usize { self.scene.nodes.iter().filter_map(|n| n.mesh).map(|m| self.scene.meshes[m].prims.iter().map(|p| p.mesh.tri.len()).sum::<usize>()).sum() }
    /// Bytes held by the decoded textures.
    pub fn bytes(&self) -> usize { self.maps.iter().map(Map::bytes).sum() }

    /// world matrix and morph weights of every node, at rest or `t` seconds into a clip
    fn pose(&self, clip: Option<(&str, f32)>) -> Res<(Vec<M4>, HashMap<usize, Vec<f32>>)> {
        let s = self.scene;
        let mut local: Vec<rig::Xf> = s.nodes.iter().map(|n| rig::Xf { t: n.t, r: n.r, s: n.s }).collect();
        let mut morph = HashMap::new();
        if let Some((name, t)) = clip {
            let Some(c) = s.clips.iter().find(|c| c.name == name) else {
                bail!("no clip {name:?}; the scene has: {}", s.clips.iter().map(|c| c.name.as_str()).collect::<Vec<_>>().join(", "));
            };
            for h in &c.channels {
                let x = &mut local[h.node];
                match h.path {
                    Path::T => x.t = V3::from(at::<3>(h, t)),
                    Path::S => x.s = V3::from(at::<3>(h, t)),
                    Path::R => {
                        let [x0, y, z, w] = if h.interp == Interp::Cubic { at::<4>(h, t) } else {
                            // slerp belongs to rig
                            let i = h.times.partition_point(|&k| k <= t).saturating_sub(1);
                            let j = (i + 1).min(h.times.len() - 1);
                            let q = |k: usize| { let v = &h.values[k * 4..]; Quat { x: v[0], y: v[1], z: v[2], w: v[3] } };
                            let c = rig::Channel { times: if i == j { vec![h.times[i]] } else { vec![h.times[i], h.times[j]] }, values: if i == j { vec![q(i)] } else { vec![q(i), q(j)] }, step: h.interp == Interp::Step };
                            let q = c.at(t).unwrap_or(Quat::ID);
                            [q.x, q.y, q.z, q.w]
                        };
                        x.r = Quat { x: x0, y, z, w }.norm();
                    }
                    Path::Weights => { morph.insert(h.node, lerp_keys(h, t)); }
                }
            }
        }
        let mut world = vec![M4::ID; s.nodes.len()];
        for i in s.order()? { let l = local[i].m4(); world[i] = s.nodes[i].parent.map_or(l, |p| world[p] * l); }
        Ok((world, morph))
    }
}
/// value of a channel at `t`, componentwise (linear, step or cubic Hermite)
fn lerp_keys(h: &gltf::Channel, t: f32) -> Vec<f32> {
    let cubic = h.interp == Interp::Cubic;
    let w = h.values.len() / h.times.len() / if cubic { 3 } else { 1 };
    let i = h.times.partition_point(|&k| k <= t).saturating_sub(1);
    let j = (i + 1).min(h.times.len() - 1);
    let dt = h.times[j] - h.times[i];
    let f = if dt > 0.0 { ((t - h.times[i]) / dt).clamp(0.0, 1.0) } else { 0.0 };
    let v = |k: usize, part: usize, c: usize| if cubic { h.values[(k * 3 + part) * w + c] } else { h.values[k * w + c] };
    (0..w).map(|c| {
        let (a, b) = (v(i, 1, c), v(j, 1, c));
        match h.interp {
            Interp::Step => a,
            Interp::Linear => a + (b - a) * f,
            Interp::Cubic => { let (f2, f3) = (f * f, f * f * f); a * (2.0 * f3 - 3.0 * f2 + 1.0) + v(i, 2, c) * dt * (f3 - 2.0 * f2 + f) + b * (3.0 * f2 - 2.0 * f3) + v(j, 0, c) * dt * (f3 - f2) }
        }
    }).collect()
}
fn at<const N: usize>(h: &gltf::Channel, t: f32) -> [f32; N] { let v = lerp_keys(h, t); std::array::from_fn(|i| v[i]) }

/// One scene on the stage.
#[derive(Clone, Copy)]
pub struct Item<'a> {
    pub model: &'a Loaded<'a>,
    pub at: M4,
    /// clip name and seconds; None = rest pose
    pub clip: Option<(&'a str, f32)>,
    /// only these nodes and what hangs below them
    pub nodes: Option<&'a [usize]>,
}
impl<'a> Item<'a> {
    /// The whole scene at rest, where it stands.
    pub fn new(model: &'a Loaded<'a>) -> Item<'a> { Item { model, at: M4::ID, clip: None, nodes: None } }
}

/// one primitive of one node, as it stands in the shared arrays
pub(crate) struct Inst<'a> {
    pub mat: &'a Mat, pub maps: &'a [Map],
    v0: u32, pub t0: u32,
    /// mirrored by its transform: the winding is reversed
    flip: bool,
    flat: bool,
    uv: Vec<Option<&'a [f32]>>,
    color: Option<(&'a [f32], usize)>,
    /// start in `Stage::tan`, and the attribute that holds the bitangent signs
    tan: Option<(u32, &'a [f32])>,
}

impl Inst<'_> {
    pub(crate) fn has_uv(&self, set: u32) -> bool { matches!(self.uv.get(set as usize), Some(Some(_))) }
}

/// Posed triangles of one or more scenes, ready for any number of pictures.
pub struct Stage<'a> {
    pub(crate) insts: Vec<Inst<'a>>,
    pub(crate) pos: Vec<V3>, nrm: Vec<V3>, tan: Vec<V3>,
    pub(crate) tri: Vec<[u32; 3]>,
    pub(crate) bvh: Bvh,
    /// the box around everything
    pub lo: V3, pub hi: V3,
    /// something is see-through, so shadow rays must look at alpha
    pub(crate) holes: bool,
    pub(crate) contact: Mutex<Option<(u32, Arc<crate::shade::Contact>)>>,
}

/// a point on a triangle, as the shader wants it
pub(crate) struct Surf<'s> {
    pub inst: &'s Inst<'s>,
    pub p: V3,
    /// unit normal of the triangle, on the side the camera sees
    pub ng: V3,
    /// interpolated normal, flipped on the back of a double-sided face
    pub n: V3,
    /// how much `n` changes to the next pixel (largest component)
    pub bend: f32,
    pub front: bool,
    pub tri: usize,
    pub bary: [f32; 3],
    /// change of `bary[1..]` to the next pixel right and down
    pub dx: V2, pub dy: V2,
}

impl<'a> Stage<'a> {
    /// Poses the scenes and builds the ray tree.
    pub fn new(items: &[Item<'a>]) -> Res<Stage<'a>> {
        let mut s = Stage { insts: vec![], pos: vec![], nrm: vec![], tan: vec![], tri: vec![], bvh: Bvh::new(&[], &[]), lo: V3::splat(0.0), hi: V3::splat(0.0), holes: false, contact: Mutex::new(None) };
        let (mut verts, mut tris) = (0usize, 0usize);
        for it in items {
            let (world, morph) = it.model.pose(it.clip)?;
            let scene = it.model.scene;
            let mut show = vec![it.nodes.is_none(); scene.nodes.len()];
            if let Some(only) = it.nodes {
                for &n in only { if n >= show.len() { bail!("node {n} does not exist, there are {}", show.len()); } show[n] = true; }
                for i in scene.order()? { show[i] |= scene.nodes[i].parent.is_some_and(|p| show[p]); }
            }
            // every node gets its own posed copy: add them up before the first one is made
            for p in scene.nodes.iter().zip(&show).filter(|n| *n.1).filter_map(|n| n.0.mesh).flat_map(|m| &scene.meshes[m].prims).filter(|p| !p.mesh.tri.is_empty()) {
                (verts, tris) = (verts + p.mesh.pos.len(), tris + p.mesh.tri.len());
                if verts > PARTS || tris > PARTS { bail!("too much to draw: the nodes show more than {PARTS} vertices or triangles; draw fewer nodes or a lighter level of detail"); }
            }
            for (i, node) in scene.nodes.iter().enumerate() {
                let Some(geo) = node.mesh.filter(|_| show[i]).map(|m| &scene.meshes[m]) else { continue };
                let weights = morph.get(&i).unwrap_or(if node.weights.is_empty() { &geo.weights } else { &node.weights });
                let joints: Option<Vec<M4>> = node.skin.map(|k| {
                    let k = &scene.skins[k];
                    k.joints.iter().enumerate().map(|(j, &n)| it.at * world[n] * k.ibm.get(j).copied().unwrap_or(M4::ID)).collect()
                });
                for p in &geo.prims {
                    if p.mesh.tri.is_empty() { continue; }
                    s.add(&p.mesh, &it.model.mats[p.material.unwrap_or(it.model.mats.len() - 1)], &it.model.maps, &(it.at * world[i]), joints.as_deref(), weights)
                        .map_err(|e| Error(format!("node {i} {:?}: {e}", node.name)))?;
                }
            }
        }
        if s.tri.is_empty() { bail!("nothing to draw: no node shows a mesh with triangles"); }
        s.bvh = Bvh::new(&s.pos, &s.tri);
        if s.bvh.skipped() > 0 { bail!("{} triangles are not finite after posing", s.bvh.skipped()); }
        (s.lo, s.hi) = s.bvh.bounds();
        Ok(s)
    }

    fn add(&mut self, m: &'a Mesh, mat: &'a Mat, maps: &'a [Map], at: &M4, joints: Option<&[M4]>, weights: &[f32]) -> Res<()> {
        let get = |name: &str, n: usize| -> Res<Option<&'a [f32]>> {
            match m.attr(name) {
                None => Ok(None),
                Some(a) if a.dom == Dom::Vert && a.n == n => Ok(Some(&a.data[..])),
                Some(a) => bail!("attribute {name:?} must have {n} floats per vertex, it has {} per {:?}; split the mesh first (geo::split_verts)", a.n, a.dom),
            }
        };
        let three = |d: &[f32]| -> Vec<V3> { d.chunks_exact(3).map(|p| v3(p[0], p[1], p[2])).collect() };
        let (v0, t0) = (self.pos.len(), self.tri.len());
        if v0 + m.pos.len() > u32::MAX as usize || t0 + m.tri.len() > u32::MAX as usize / 2 { bail!("too many triangles to draw"); }
        let normals = get("normal", 3)?;
        let tangents = if mat.normal_tex.is_some() { get("tangent", 4)? } else { None };
        let (mut pos, mut nrm, mut tan) = (vec![], normals.map_or(vec![], three), tangents.map_or(vec![], |d| d.chunks_exact(4).map(|p| v3(p[0], p[1], p[2])).collect()));
        for (k, &w) in weights.iter().enumerate().filter(|w| *w.1 != 0.0) {
            if pos.is_empty() { pos = m.pos.clone(); }
            for (what, to) in [("pos", &mut pos), ("normal", &mut nrm), ("tangent", &mut tan)] {
                if to.is_empty() { continue; }
                if let Some(d) = get(&format!("morph{k}.{what}"), 3)? { for (p, d) in to.iter_mut().zip(three(d)) { *p += d * w; } }
            }
        }
        let src = if pos.is_empty() { &m.pos } else { &pos };
        // three.js turns the front face by the node's world matrix, skinned or not
        let c = |i: usize| v3(at.0[i][0], at.0[i][1], at.0[i][2]);
        let flip = c(0).cross(c(1)).dot(c(2)) < 0.0;
        match joints {
            Some(mats) if m.attr("joints").is_some() => {
                let inf = rig::Influences::from_mesh(m)?;
                let p = inf.skin(mats, src)?;
                if !tan.is_empty() {
                    // skinning is linear: a direction is the difference of two points
                    let tips: Vec<V3> = src.iter().zip(&tan).map(|(p, t)| *p + *t).collect();
                    for (t, (a, b)) in tan.iter_mut().zip(inf.skin(mats, &tips)?.iter().zip(&p)) { *t = (*a - *b).norm(); }
                }
                if !nrm.is_empty() { nrm = inf.skin_normals(mats, &nrm)?; }
                self.pos.extend(p);
            }
            _ => {
                self.pos.extend(src.iter().map(|&p| at.point(p)));
                for n in &mut nrm { *n = at.normal(*n).norm(); }
                for t in &mut tan { *t = at.dir(*t).norm(); }
            }
        }
        self.tri.extend(m.tri.iter().map(|t| t.map(|i| i + v0 as u32)));
        let flat = nrm.is_empty();
        if flat { nrm = vec![V3::splat(0.0); m.pos.len()]; }
        self.nrm.append(&mut nrm);
        let sets = m.attrs.iter().filter_map(|a| if a.name == "uv" { Some(1) } else { a.name.strip_prefix("uv")?.parse::<usize>().ok().map(|k| k + 1) }).max().unwrap_or(0).min(8);
        let uv = (0..sets).map(|k| get(&if k == 0 { "uv".into() } else { format!("uv{k}") }, 2)).collect::<Res<_>>()?;
        let color = m.attr("color").filter(|a| a.dom == Dom::Vert && (a.n == 3 || a.n == 4)).map(|a| (&a.data[..], a.n));
        self.holes |= !matches!(mat.alpha, Alpha::Opaque) || mat.phys.as_ref().is_some_and(|p| p.transmission > 0.0);
        self.insts.push(Inst { mat, maps, v0: v0 as u32, t0: t0 as u32, flip, flat, uv, color, tan: tangents.map(|d| (self.tan.len() as u32, d)) });
        self.tan.append(&mut tan);
        Ok(())
    }

    /// Triangles on the stage.
    pub fn tris(&self) -> usize { self.tri.len() }
    /// Centre of the box and the radius of the ball around it.
    pub fn ball(&self) -> (V3, f32) { ((self.lo + self.hi) * 0.5, ((self.hi - self.lo).len() * 0.5).max(1e-6)) }
    /// Every posed vertex, for `Cam::fit`.
    pub fn points(&self) -> &[V3] { &self.pos }
    pub(crate) fn inst(&self, tri: usize) -> &Inst<'a> { &self.insts[self.insts.partition_point(|i| i.t0 as usize <= tri) - 1] }

    /// `dp`: how far the ray's point moves to the next pixel (right, down) on a plane facing the ray at the hit
    pub(crate) fn surf<'s>(&'s self, h: &bvh::Hit, d: V3, dp: [V3; 2]) -> Surf<'s> {
        let tri = h.tri as usize;
        let inst = self.inst(tri);
        let [i, j, k] = self.tri[tri].map(|i| i as usize);
        let (a, e1, e2) = (self.pos[i], self.pos[j] - self.pos[i], self.pos[k] - self.pos[i]);
        let big = e1.cross(e2);
        let area2 = big.len2().max(1e-38);
        let g = big / area2.sqrt();
        let bary = [1.0 - h.u - h.v, h.u, h.v];
        // slide the neighbouring pixels' points along their rays onto the triangle's plane
        let dn = d.dot(g);
        let step = |dp: V3| {
            let q = dp - d * (dp.dot(g) / if dn.abs() < 1e-4 { 1e-4f32.copysign(dn) } else { dn });
            v2(q.cross(e2).dot(big) / area2, e1.cross(q).dot(big) / area2)
        };
        let (dx, dy) = (step(dp[0]), step(dp[1]));
        let front = (dn < 0.0) != inst.flip;
        let ng = if dn < 0.0 { g } else { -g };
        let (n, bend) = if inst.flat { (ng, 0.0) } else {
            let (n0, n1, n2) = (self.nrm[i], self.nrm[j], self.nrm[k]);
            let n = n0 * bary[0] + n1 * bary[1] + n2 * bary[2];
            let l = n.len();
            let n = if l > 1e-6 { n / l } else { ng };
            let (d1, d2) = (n1 - n0, n2 - n0);
            let turn = |d: V2| { let v = d1 * d.x + d2 * d.y; ((v - n * v.dot(n)) / l.max(1e-6)).abs().max_el() };
            (if !front && inst.mat.double { -n } else { n }, turn(dx).max(turn(dy)))
        };
        Surf { inst, p: a + e1 * h.u + e2 * h.v, ng, n, bend, front, tri, bary, dx, dy }
    }

    /// whether nothing solid lies from `p` towards `l`: cut-out and clear parts let light through
    pub(crate) fn lit(&self, p: V3, l: V3, far: f32) -> bool {
        if !self.holes { return !self.bvh.blocked(p, l, 0.0, far); }
        let (mut from, mut done) = (0.0, [u32::MAX; 24]);
        for i in 0..done.len() {
            let seen = &done[..i];
            let Some(h) = self.bvh.hit_if(p, l, from, far, &|t| !seen.contains(&t)) else { return true };
            (from, done[i]) = (h.t, h.tri);
            let s = self.surf(&h, l, [V3::splat(0.0); 2]);
            let m = s.inst.mat;
            let solid = match m.alpha { Alpha::Opaque => true, Alpha::Mask(c) => self.base(&s)[3] >= c, Alpha::Blend => self.base(&s)[3] >= 0.5 };
            if solid && m.phys.as_ref().is_none_or(|p| p.transmission < 0.5) { return false; }
        }
        true
    }
    /// Point to start a shadow ray from: on the curved surface the normals describe, not on the flat triangle, which would show
    /// its facets along the shadow line (Hanika, Hacking the Shadow Terminator).
    pub(crate) fn lifted(&self, s: &Surf) -> V3 {
        if s.inst.flat { return s.p; }
        let side = s.side();
        let mut p = s.p;
        for (&i, b) in self.tri[s.tri].iter().zip(s.bary) {
            let n = self.nrm[i as usize] * side;
            p -= n * ((s.p - self.pos[i as usize]).dot(n).min(0.0) * b);
        }
        p
    }

    /// uv of a set, and its change to the next pixel right and down
    pub(crate) fn uv(&self, s: &Surf, set: u32) -> (V2, V2, V2) {
        let Some(Some(uv)) = s.inst.uv.get(set as usize) else { return Default::default() };
        let [a, b, c] = self.tri[s.tri].map(|i| { let i = (i - s.inst.v0) as usize * 2; v2(uv[i], uv[i + 1]) });
        let (e1, e2) = (b - a, c - a);
        (a + e1 * s.bary[1] + e2 * s.bary[2], e1 * s.dx.x + e2 * s.dx.y, e1 * s.dy.x + e2 * s.dy.y)
    }
    pub(crate) fn read(&self, s: &Surf, slot: &Slot) -> [f32; 4] {
        let (uv, dx, dy) = self.uv(s, slot.tex.uv);
        let map = &s.inst.maps[slot.map];
        if slot.tex.xform.is_none() { return map.sample(&slot.tex, uv, dx, dy); }
        let p = slot.tex.apply(uv);
        map.sample(&slot.tex, p, slot.tex.apply(uv + dx) - p, slot.tex.apply(uv + dy) - p)
    }
    pub(crate) fn color(&self, s: &Surf) -> [f32; 4] {
        let Some((d, n)) = s.inst.color else { return [1.0; 4] };
        let mut o = [0.0, 0.0, 0.0, if n == 3 { 1.0 } else { 0.0 }];
        for (&i, b) in self.tri[s.tri].iter().zip(s.bary) { for (o, c) in o.iter_mut().zip(&d[(i - s.inst.v0) as usize * n..][..n]) { *o += c * b; } }
        o
    }
    /// base colour with alpha: factor, texture, vertex colour
    pub(crate) fn base(&self, s: &Surf) -> [f32; 4] {
        let m = s.inst.mat;
        let c = self.color(s);
        let t = m.base_tex.as_ref().map_or([1.0; 4], |t| self.read(s, t));
        std::array::from_fn(|k| m.base[k] * c[k] * t[k])
    }
    /// tangent and bitangent for a normal map in texture `tex`, for the normal `s.n`
    pub(crate) fn frame(&self, s: &Surf, tex: &Tex) -> (V3, V3) {
        let side = s.side();
        if let Some((t0, signs)) = s.inst.tan {
            let (mut t, mut w) = (V3::splat(0.0), 0.0);
            for (&i, b) in self.tri[s.tri].iter().zip(s.bary) { let i = (i - s.inst.v0) as usize; t += self.tan[t0 as usize + i] * b; w += signs[i * 4 + 3] * b; }
            let t = t.norm() * side;
            // s.n already carries `side`, t does too: apply it once more
            return (t, s.n.cross(t).norm() * (1f32.copysign(w) * side));
        }
        // three.js getTangentFrame, with the triangle's edges in place of screen derivatives
        let [a, b, c] = self.tri[s.tri].map(|i| self.pos[i as usize]);
        let Some(Some(uv)) = s.inst.uv.get(tex.uv as usize) else { return (V3::splat(0.0), V3::splat(0.0)) };
        let [ua, ub, uc] = self.tri[s.tri].map(|i| { let i = (i - s.inst.v0) as usize * 2; tex.apply(v2(uv[i], uv[i + 1])) });
        let (mut q0, mut q1, mut t0, mut t1) = (b - a, c - a, ub - ua, uc - ua);
        // the pair must turn counter-clockwise as the camera sees it
        if s.front == s.inst.flip { (q0, q1, t0, t1) = (q1, q0, t1, t0); }
        let (p1, p0) = (q1.cross(s.n), s.n.cross(q0));
        let (t, b) = (p1 * t0.x + p0 * t1.x, p1 * t0.y + p0 * t1.y);
        let k = t.len2().max(b.len2());
        if k < 1e-30 { return (V3::splat(0.0), V3::splat(0.0)); }
        (t * (side / k.sqrt()), b * (side / k.sqrt()))
    }
}
impl Surf<'_> {
    /// -1 on the back of a smooth double-sided face, where three.js turns the whole tangent frame round
    fn side(&self) -> f32 { if self.front || !self.inst.mat.double || self.inst.flat { 1.0 } else { -1.0 } }
}
