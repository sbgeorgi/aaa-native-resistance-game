//! glTF 2.0 scenes in and out, and the edits an asset pipeline needs. Knows no game: names, axes and layouts are arguments.
//!
//! `read` takes any valid .glb (or .gltf with data URIs; `read_with` for side files). What the scene model cannot hold is listed
//! in `Scene::notes`, never dropped silently. `write` makes one GLB in the layout `WriteOpts` asks for.
//! Quantised positions of a skinned mesh are read in scene units (`Scene::bake_bind`), so vertices and bones share one space.
//!
//! Space: a scene read from a file is in glTF space (y up). A scene built in authoring space (z up, front -y) is turned with
//! `scene.transform(&axes("+y", "+z", 1.0)?, &[])` before writing.
//! Attributes: POSITION is `mesh.pos`; NORMAL "normal", TANGENT "tangent", TEXCOORD_0 "uv" (v up, flipped here), COLOR_0 "color",
//! JOINTS_0 "joints", WEIGHTS_0 "weights"; set k > 0 adds the number ("uv1"). Morph target k is "morphK.pos", "morphK.normal",
//! "morphK.tangent" (deltas), so mesh edits carry them along. Any other name is written as _NAME; one that starts with _ is kept as is.
use base::{Json, Mesh, Quat, V2, V3, M4};

mod edit;
mod read;
#[cfg(test)]
mod tests;
mod write;

pub use edit::{axes, split_by_material, xform_mesh};
pub use read::{read, read_with};
pub use write::{write, WriteOpts};

/// A whole file: one node forest plus the tables it points into by index.
#[derive(Clone, Debug, PartialEq)]
pub struct Scene {
    pub name: String,
    pub nodes: Vec<Node>,
    pub meshes: Vec<Geo>,
    pub materials: Vec<Material>,
    pub images: Vec<Img>,
    pub skins: Vec<Skin>,
    pub clips: Vec<Clip>,
    /// the scene object's `extras`; Null = none
    pub extras: Json,
    /// asset.copyright
    pub copyright: String,
    /// what `read` found in the file and could not keep; not written
    pub notes: Vec<String>,
}

/// A named transform, optionally with a mesh. An empty node is a socket or a bone.
#[derive(Clone, Debug, PartialEq)]
pub struct Node {
    pub name: String,
    pub parent: Option<usize>,
    pub t: V3,
    pub r: Quat,
    pub s: V3,
    pub mesh: Option<usize>,
    pub skin: Option<usize>,
    /// morph target weights of this node's mesh in place of `Geo::weights`; empty = the mesh's own
    pub weights: Vec<f32>,
    /// Null = none
    pub extras: Json,
}

/// A glTF mesh: its primitives, each with one material.
#[derive(Clone, Debug, PartialEq)]
pub struct Geo {
    pub name: String,
    pub prims: Vec<Prim>,
    /// default morph target weights
    pub weights: Vec<f32>,
    /// Null = none; morph target names live in extras.targetNames
    pub extras: Json,
}

/// Triangles with one material. All attributes are `Dom::Vert`.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Prim {
    pub mesh: Mesh,
    pub material: Option<usize>,
}

/// An encoded image, byte for byte as in the file.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Img {
    pub name: String,
    /// "image/webp", "image/png", ...; empty = found from the bytes on write
    pub mime: String,
    pub bytes: Vec<u8>,
}

/// Joints as node indices, with one inverse bind matrix each (empty = all identity).
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Skin {
    pub name: String,
    pub joints: Vec<usize>,
    pub ibm: Vec<M4>,
    pub skeleton: Option<usize>,
}

/// A named animation.
#[derive(Clone, Debug, PartialEq)]
pub struct Clip {
    pub name: String,
    pub channels: Vec<Channel>,
    /// Null = none
    pub extras: Json,
}

/// Keys of one property of one node.
#[derive(Clone, Debug, PartialEq)]
pub struct Channel {
    pub node: usize,
    pub path: Path,
    pub interp: Interp,
    /// seconds, increasing
    pub times: Vec<f32>,
    /// key-major; Cubic has in-tangent, value, out-tangent per key
    pub values: Vec<f32>,
}

/// What a channel drives. T and S have 3 floats a key, R 4 (xyzw), Weights one per morph target.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Path { T, R, S, Weights }

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Interp { Linear, Step, Cubic }

/// Metal/rough material with glTF's defaults; every other extension stays in `ext`.
#[derive(Clone, Debug, PartialEq)]
pub struct Material {
    pub name: String,
    /// linear RGBA
    pub base: [f32; 4],
    pub base_tex: Option<Tex>,
    pub metallic: f32,
    pub rough: f32,
    /// G = roughness, B = metallic
    pub mr_tex: Option<Tex>,
    pub normal_tex: Option<Tex>,
    pub normal_scale: f32,
    /// R = occlusion; may be the same image as mr_tex
    pub occlusion_tex: Option<Tex>,
    pub occlusion: f32,
    /// linear RGB factor. three.js files often go above 1, which glTF forbids: `write` moves the excess into the strength
    pub emissive: [f32; 3],
    pub emissive_tex: Option<Tex>,
    /// KHR_materials_emissive_strength
    pub emissive_strength: f32,
    pub alpha: Alpha,
    pub double_sided: bool,
    /// other material extensions, `{"KHR_materials_transmission": {...}}`; in it a texture is {"image": i, "sampler": [mag, min, wrapS, wrapT]}
    /// instead of glTF's {"index": texture}
    pub ext: Json,
    /// Null = none
    pub extras: Json,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Alpha { Opaque, /** the cutoff */ Mask(f32), Blend }

/// A texture slot: image, sampler, uv set and KHR_texture_transform.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Tex {
    pub image: usize,
    /// 0 = "uv", 1 = "uv1", ...
    pub uv: u32,
    pub sampler: Sampler,
    pub xform: Option<TexXform>,
}

/// GL constants, as in the file. The default is trilinear and repeating.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Sampler { pub mag: u32, pub min: u32, pub wrap: [u32; 2] }

/// KHR_texture_transform in the file's own uv space (v down). `Tex::apply` does the arithmetic.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct TexXform { pub offset: [f32; 2], pub scale: [f32; 2], pub rot: f32 }

impl Tex {
    /// a texture on the first uv set with the default sampler
    pub fn new(image: usize) -> Tex { Tex { image, ..Tex::default() } }
    /// mesh uv (v up) to the uv to sample at (v up)
    #[inline]
    pub fn apply(&self, uv: V2) -> V2 {
        let Some(x) = &self.xform else { return uv };
        let (s, c) = x.rot.sin_cos();
        let (u, v) = (uv.x * x.scale[0], (1.0 - uv.y) * x.scale[1]);
        base::v2(c * u + s * v + x.offset[0], 1.0 - (c * v - s * u + x.offset[1]))
    }
}
impl Default for Sampler { fn default() -> Self { Sampler { mag: 9729, min: 9987, wrap: [10497; 2] } } }
impl Default for TexXform { fn default() -> Self { TexXform { offset: [0.0; 2], scale: [1.0; 2], rot: 0.0 } } }
impl Default for Scene {
    fn default() -> Self {
        Scene {
            name: String::new(), nodes: vec![], meshes: vec![], materials: vec![], images: vec![], skins: vec![], clips: vec![],
            extras: Json::Null, copyright: String::new(), notes: vec![],
        }
    }
}
impl Default for Node {
    fn default() -> Self {
        Node { name: String::new(), parent: None, t: V3::splat(0.0), r: Quat::ID, s: V3::splat(1.0), mesh: None, skin: None, weights: vec![], extras: Json::Null }
    }
}
impl Default for Geo { fn default() -> Self { Geo { name: String::new(), prims: vec![], weights: vec![], extras: Json::Null } } }
impl Default for Clip { fn default() -> Self { Clip { name: String::new(), channels: vec![], extras: Json::Null } } }
impl Default for Material {
    fn default() -> Self {
        Material {
            name: String::new(), base: [1.0; 4], base_tex: None, metallic: 1.0, rough: 1.0, mr_tex: None, normal_tex: None, normal_scale: 1.0,
            occlusion_tex: None, occlusion: 1.0, emissive: [0.0; 3], emissive_tex: None, emissive_strength: 1.0, alpha: Alpha::Opaque,
            double_sided: false, ext: Json::Obj(vec![]), extras: Json::Null,
        }
    }
}
impl Material {
    /// the five standard texture slots
    pub fn slots_mut(&mut self) -> [&mut Option<Tex>; 5] {
        [&mut self.base_tex, &mut self.mr_tex, &mut self.normal_tex, &mut self.occlusion_tex, &mut self.emissive_tex]
    }
}
impl Node { /** local matrix */ pub fn local(&self) -> M4 { M4::trs(self.t, self.r, self.s) } }
impl Path {
    /// floats a key; `None` for Weights, which depends on the mesh
    pub fn width(self) -> Option<usize> { match self { Path::T | Path::S => Some(3), Path::R => Some(4), Path::Weights => None } }
    fn gltf(self) -> &'static str { match self { Path::T => "translation", Path::R => "rotation", Path::S => "scale", Path::Weights => "weights" } }
}

/// Image kinds by first bytes: (mime, texture extension or "").
const KINDS: [(&str, &str); 5] = [("image/png", ""), ("image/jpeg", ""), ("image/webp", "EXT_texture_webp"), ("image/avif", "EXT_texture_avif"), ("image/ktx2", "KHR_texture_basisu")];
fn sniff(b: &[u8]) -> Option<&'static str> {
    let k = if b.starts_with(b"\x89PNG") { 0 } else if b.starts_with(&[0xff, 0xd8]) { 1 }
        else if b.starts_with(b"RIFF") && b.get(8..12) == Some(b"WEBP") { 2 }
        else if b.get(4..12) == Some(b"ftypavif") { 3 } else if b.starts_with(b"\xabKTX 20\xbb") { 4 } else { return None };
    Some(KINDS[k].0)
}

/// calls f on every texture reference (an object under a key ending in "Texture") inside material extensions; f false = delete it
fn ext_textures(j: &mut Json, f: &mut dyn FnMut(&mut Json) -> base::Res<bool>) -> base::Res<()> {
    let Json::Obj(o) = j else { return Ok(()) };
    let mut i = 0;
    while i < o.len() {
        let keep = if o[i].0.ends_with("Texture") && matches!(o[i].1, Json::Obj(_)) { f(&mut o[i].1)? } else { ext_textures(&mut o[i].1, f)?; true };
        if keep { i += 1 } else { o.remove(i); }
    }
    Ok(())
}
