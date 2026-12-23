//! What a script hands over: nodes, parts, materials, placed modules, a rig and its clips.
use base::{v3, Image, Json, Mesh, Quat, Res, M4, V3};
use field::{Graph, Id, Id3};
use std::cell::RefCell;
use std::rc::Rc;
use std::sync::atomic::AtomicBool;

/// An asset: a tree of nodes, modules baked once and placed many times, and for creatures a skeleton with clips.
/// Space: metres, z up, front -y.
#[derive(Clone)]
pub struct Asset {
    pub id: String,
    /// the settings it is built with, see `Profile::class`; `build` takes the resolved `Class`
    pub class: String,
    pub kind: Kind,
    pub nodes: Vec<Node>,
    /// parts that share the atlas but only appear where `puts` places them
    pub modules: Vec<(String, Part)>,
    pub puts: Vec<Put>,
    /// with a rig, the parts of nodes without a parent are skinned; a node whose parent is a bone moves rigidly with it
    pub rig: Option<rig::Skeleton>,
    pub clips: Vec<rig::Clip>,
    /// three-float vertex attributes that hold positions and follow the export transform, such as "_ROOT"
    pub points: Vec<String>,
    /// stored on the scene
    pub extras: Json,
}
impl Asset {
    /// An empty asset.
    pub fn new(id: &str) -> Asset { Asset { id: id.into(), class: "prop".into(), kind: Kind::Mesh, nodes: vec![], modules: vec![], puts: vec![], rig: None, clips: vec![], points: vec![], extras: Json::Null } }
}

/// What the parts become.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum Kind {
    /// one GLB, and one per LOD
    #[default]
    Mesh,
    /// images only: everything seen from +z over the rectangle 0..size (metres). `tile`: what crosses a border comes in at the opposite one
    Texture { size: [f32; 2], tile: bool },
}

/// A named node. Without a part it is an empty: a socket, a pivot, a group.
#[derive(Clone)]
pub struct Node {
    pub name: String,
    /// another node, or a bone of the rig (then `at`, `rot`, `scale` are in the space of the asset at rest)
    pub parent: Option<String>,
    pub at: V3,
    pub rot: Quat,
    pub scale: V3,
    pub part: Option<Part>,
    /// never moves against its parent: they shade and hide each other. Otherwise every node is baked by itself
    pub fixed: bool,
    pub extras: Json,
}
impl Node {
    /// A node at the origin.
    pub fn new(name: &str, part: impl Into<Option<Part>>) -> Node {
        Node { name: name.into(), parent: None, at: V3::default(), rot: Quat::ID, scale: v3(1.0, 1.0, 1.0), part: part.into(), fixed: false, extras: Json::Null }
    }
    /// The transform relative to the parent.
    pub fn m4(&self) -> M4 { M4::trs(self.at, self.rot, self.scale) }
}

/// Moves points of a module after `Put::xf`, before welding; bends a straight panel around a corner.
pub type Warp = Rc<dyn Fn(V3) -> V3>;
/// Reduces a low mesh to about so many triangles; `None` leaves it to `geo::decimate`.
pub type Reduce = Rc<dyn Fn(&Mesh, usize) -> Res<Option<Mesh>>>;

/// One placement of a module inside a node.
#[derive(Clone)]
pub struct Put {
    pub module: String,
    pub node: String,
    /// module to node space; may mirror
    pub xf: M4,
    pub warp: Option<Warp>,
    /// multiplies the colour, linear; white = none
    pub tint: [f32; 3],
    /// false: LODs leave it out
    pub lod: bool,
}
impl Put {
    /// An untinted placement.
    pub fn new(module: &str, node: &str, xf: M4) -> Put { Put { module: module.into(), node: node.into(), xf, warp: None, tint: [1.0; 3], lod: true } }
}

/// Where the mesh that ships comes from.
#[derive(Clone, Default)]
pub enum Low {
    /// the high mesh, reduced to its share of the budget
    #[default]
    Auto,
    /// remeshed with this voxel size first: for intersecting or broken pieces
    Remesh(f32),
    /// the high mesh as it is
    Same,
    /// a mesh of your own: "mat" per face, if missing taken from the nearest high face; "uv" is used as the charts
    Given(Mesh),
}

/// Where the atlas coordinates come from.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Uv {
    /// the charts of a `Same` or `Given` mesh that has "uv", unwrapped where they have no area; else unwrapped
    #[default]
    Auto,
    /// always unwrapped
    New,
    /// "uv" exactly as given, overlaps included; all textured parts must say so
    Fixed,
}

/// A piece of geometry and how to treat it.
/// Low attributes with meaning: "dens" per face = relative texel density; "full" per face = 1 where LODs leave it out; "rest" (3 floats, vertex) = the position to ship when the part was
/// modelled in another pose; "joints"/"weights"; "color" for `To::Vertex`; names starting with "_" are exported.
#[derive(Clone)]
pub struct Part {
    /// "mat" per face = index into `mats`; shaded smooth up to `bake.smooth_deg` unless it has "normal"
    pub high: Mesh,
    pub low: Low,
    pub mats: Vec<Mat>,
    pub uv: Uv,
    /// share of the triangle budget against other `Auto` parts, per area
    pub weight: f32,
    /// texel density against other parts; 0.5 for undersides and insides
    pub density: f32,
    /// most triangles, 0 = no limit of its own
    pub tris: usize,
    /// metres instead of the class's `bake.cage` and `bake.depth`
    pub cage: Option<f32>,
    pub depth: Option<f32>,
    /// degrees instead of the class's `shade_deg`; 180 = all smooth
    pub shade_deg: Option<f32>,
    /// drop faces that cannot be seen; `None` = the class's `cull`, but never for skinned parts, which open up when they move
    pub cull: Option<bool>,
    /// false: LODs leave the part out
    pub lod: bool,
    /// own reducer for the budget and the LODs, for grass, cards and chains that decimation would shred
    pub reduce: Option<Reduce>,
}
impl Part {
    /// A part with an automatic low mesh.
    pub fn new(high: Mesh, mats: Vec<Mat>) -> Part {
        Part { high, low: Low::Auto, mats, uv: Uv::Auto, weight: 1.0, density: 1.0, tris: 0, cage: None, depth: None, shade_deg: None, cull: None, lod: true, reduce: None }
    }
}

/// What a material turns into.
#[derive(Clone, Default)]
pub enum To {
    /// baked into the shared atlas
    #[default]
    Texture,
    /// plain factors, no texture space: every output must be a constant
    Constant,
    /// base becomes vertex colour, the rest plain factors
    Vertex,
    /// finished tiling images, laid out by the low mesh's own "uv"
    Images(Rc<Set>),
}
/// Finished images; base and emissive sRGB, orm = occlusion, roughness, metalness.
#[derive(Clone, Default)]
pub struct Set { pub name: String, pub base: Option<Image>, pub normal: Option<Image>, pub orm: Option<Image>, pub emissive: Option<Image> }

/// How a material deals with transparency.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub enum Alpha { #[default] Opaque, /** cut out below this */ Mask(f32), Blend }

/// A material: nodes of a graph over the part's own space, and how the surface is drawn.
#[derive(Clone)]
pub struct Mat {
    pub name: String,
    /// shared by materials built together; not borrowed while `build` runs
    pub graph: Rc<RefCell<Graph>>,
    /// linear rgb (neutral 0.8)
    pub base: Option<Id3>,
    pub alpha_out: Option<Id>,
    /// neutral 0.5
    pub rough: Option<Id>,
    /// neutral 0
    pub metal: Option<Id>,
    /// multiplies the traced occlusion
    pub ao: Option<Id>,
    /// linear rgb, 0..1 times `glow`
    pub emissive: Option<Id3>,
    /// metres along the normal
    pub height: Option<Id>,
    pub to: To,
    pub alpha: Alpha,
    /// seen from both sides
    pub sided: bool,
    /// emissive strength; above 1 needs KHR_materials_emissive_strength
    pub glow: f32,
    /// drawn without light (KHR_materials_unlit)
    pub unlit: bool,
    /// further glTF material extensions, name: value
    pub ext: Json,
}
impl Mat {
    /// The neutral material over `graph`.
    pub fn new(name: &str, graph: &Rc<RefCell<Graph>>) -> Mat {
        Mat { name: name.into(), graph: graph.clone(), base: None, alpha_out: None, rough: None, metal: None, ao: None, emissive: None, height: None,
              to: To::Texture, alpha: Alpha::Opaque, sided: false, glow: 1.0, unlit: false, ext: Json::Obj(vec![]) }
    }
}

/// What surrounds a build.
#[derive(Clone, Copy, Default)]
pub struct Ctx<'a> {
    /// told what each step did
    pub log: Option<&'a dyn Fn(&str)>,
    /// quarter-size maps, few rays, no LODs, no byte cap
    pub draft: bool,
    /// set it from another thread to stop before the next step
    pub cancel: Option<&'a AtomicBool>,
}

/// The files and what there is to know about them.
#[derive(Clone, Debug)]
pub struct Built { pub files: Vec<(String, Vec<u8>)>, pub report: Json }
