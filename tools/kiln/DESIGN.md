# kiln: design and contracts

kiln builds game assets from scripts: model, unwrap, bake, rig, export, judge. One native binary, no Blender, no Node, no
browser, no external crates. It is made for coding agents that build many assets at once on one machine.

## Rules that shape everything
1. **The core knows no game.** No Tideborn literal in Rust. Axes, budgets, folders, texture ladders, looks, clip names and
   material recipes live in a project's `kiln.json` or in its scripts. Tideborn is one project; `examples/` holds others.
2. **Scripts are Python syntax with numpy arrays**, run by our own interpreter. Agents already write it; the geometry half of the
   existing asset scripts runs unchanged. A material or shape is a function of position: calling it once with symbolic inputs
   records a graph, which runs as an eight-lane SIMD program.
3. **Same input, same bytes.** No clock, no address, no thread count in any result. Random numbers come from seeds.
4. **Memory is a budget.** Stream tiles, free early, use u32/f32/u8, never clone a mesh to be tidy. A job states what it will need
   and the scheduler admits it.
5. **Errors tell an agent what to change**: script file:line, what was wrong, what is allowed. Never a silent fallback.
6. From scratch: std only. Algorithms may come from papers and public format specs; no code copied from GPL projects.

Not built (on purpose): FBX/USD/.blend, exact mesh booleans, sculpting, retopology, auto-rigging, physics, GUI, engine plugins, KTX2,
Draco, lightmaps, plugin systems.

## Conventions
- Authoring space: metres, z up, front = -y, right-handed. glTF space: y up. The export transform is a profile setting.
- Triangles counter-clockwise from outside. UV origin bottom-left (v up); image row 0 is the top. glTF's v is flipped on write.
- Colours are linear floats inside, sRGB u8 in base and emissive files. Normal maps are OpenGL style (+Y up). ORM = AO, roughness, metal.
- Units in names when not metres: `_px`, `_deg`, `_kb`.
- Kernels take slices and return owned results, never touch globals, files or the script runtime, and run their loops on `base::par`.
- Every crate: unit tests beside the code, `cargo test -p <crate>` under 30 s, no `todo!()`, no warnings, no dependency outside `crates/`.

## Crates
`base` (done; read it first): V2 V3 Quat M4, Mesh with named attributes, Image/ImageF, Json, Hasher, par (`par::follow` tells the pool for whom a loop runs, so memory is charged to the right asset), simd F8/I8, sys, Error/bail!.

### script: the language
Lexer, parser, compiler to a compact form, evaluator. The Python subset is what asset scripts use: functions, closures,
lambdas, defaults, *args/**kw, keyword-only, classes with inheritance/super/properties/dunder operators, comprehensions, generators,
f-strings with format specs, slices, star-unpacking, try/except/finally/raise from, with, global/nonlocal, assert, walrus, chained
comparison, conditional imports, decorators (incl. @contextmanager), dataclass basics. ints are i64 (overflow is an error).
Std modules: math, random (Random bit-equal to CPython), json, re (small backtracking engine), os/os.path (subset), sys, time, itertools,
functools, collections, dataclasses, contextlib, pathlib basics. File writes only below roots the host allows.
```rust
pub enum Value { None, Bool(bool), Int(i64), Float(f64), Str(Rc<str>), List(..), Tuple(..), Dict(..), Set(..), Slice(..), Func(..), Class(..),
                 Object(..), Module(..), Native(..), Host(Rc<dyn Host>), .. }   // clone is cheap
/// how other crates add types (arrays, fields, meshes) without the interpreter knowing them
pub trait Host: Any {
    fn type_name(&self) -> &str;                    fn repr(&self) -> String;
    fn getattr(&self, me: &Value, vm: &mut Vm, name: &str) -> Res<Value>;     // default: AttributeError listing dir()
    fn setattr(..);  fn call(&self, me, vm, args: Args) -> Res<Value>;
    fn index(&self, me, vm, key: &Value) -> Res<Value>;  fn set_index(..);
    fn binop(&self, me, vm, op: Op, other: &Value, swapped: bool) -> Res<Option<Value>>; // Op includes comparisons, @, **; None = not implemented
    fn unop(..);  fn len(..);  fn iter(..) -> Res<Value>;  fn truth(..) -> Res<bool>;  fn hash_key(&self) -> Option<u64>;  fn dir(&self) -> Vec<&str>;
}
pub struct Args { pub pos: Vec<Value>, pub kw: Vec<(Rc<str>, Value)> }   // helpers: bind(&["a","b=None"]) with Python's error texts
pub struct Vm { .. }  // Vm::new(Limits{steps, deadline, write_roots}), add_module(name, Module), add_source(name, file, text),
                      // run_file(path) -> Res<Module>, call(&Value, Args) -> Res<Value>, stdout: callback, `host_data: Box<dyn Any>`
```
Errors carry file:line and the source line, and look like Python's traceback, shortest useful form. Oracle: CPython 3.13 runs the same files.

### nd: arrays, and np: the numpy module
`nd::Array`: strided views over a shared buffer (`Rc`), dtypes bool u8 i32 u32 i64 f32 f64, numpy 2 promotion, broadcasting, basic and fancy
indexing and assignment through views, ufuncs, reductions, sort/argsort(stable)/unique/searchsorted/interp/percentile, linalg, einsum
basics, `default_rng` (SeedSequence + PCG64) bit-equal to numpy for random, uniform, normal, integers, choice, permutation, shuffle.
Large loops go through par and auto-vectorise. `np` wraps it as a `Host` and fills module `numpy` with every function in
Oracle: numpy 2.1.3.

### bvh
```rust
pub struct Hit { pub t: f32, pub tri: u32, pub u: f32, pub v: f32 }   // p = a(1-u-v) + b u + c v
pub struct Near { pub d: f32, pub tri: u32, pub p: V3, pub u: f32, pub v: f32 }
impl Bvh { pub fn new(pos: &[V3], tri: &[[u32;3]]) -> Bvh;  /* keeps its own compact copy */ pub fn bytes(&self) -> usize;
  pub fn hit(&self, o: V3, d: V3, tmin: f32, tmax: f32) -> Option<Hit>;     // nearest; ties go to the lower triangle index
  pub fn hit_if(&self, o, d, tmin, tmax, ok: &dyn Fn(u32) -> bool) -> Option<Hit>;
  pub fn blocked(&self, o: V3, d: V3, tmin: f32, tmax: f32) -> bool;        // any hit, must be faster than hit
  pub fn blocked_n(&self, rays: &[Ray], out: &mut [bool]);                 // bulk
  pub fn nearest(&self, p: V3, max: f32) -> Option<Near>;
  pub fn winding(&self, p: V3) -> f32; }                                   // generalized winding number (fast, for inside tests on soup)
pub struct Points; impl Points { pub fn new(&[V3]) -> Points; pub fn nearest(&self, p: V3, max: f32) -> Option<(u32, f32)>; pub fn within(&self, p: V3, r: f32, out: &mut Vec<u32>); }
```
Eight-wide nodes with quantized boxes, SAH build in parallel. Watertight: no ray leaks between triangles that share an edge.

### geo: mesh topology
```rust
pub fn weld(m: &Mesh, eps: f32) -> Mesh;                      // merges by distance, drops collapsed triangles, keeps corner attributes
pub fn split_verts(m: &Mesh, names: &[&str]) -> Mesh;         // corner attributes to vertex attributes, splitting where they differ
pub fn normals(m: &Mesh, hard_deg: f32, seams: Option<&str>) -> Vec<f32>;   // per corner, angle+area weighted; `seams`: only split where that corner attr is also cut
pub fn normals_by(m: &Mesh, hard_deg: f32, seams: Option<&str>, by: Weigh /*Both | Angle | Side = hardened*/) -> Res<Vec<f32>>;
pub fn tangents(m: &Mesh) -> Vec<f32>;                        // MikkTSpace-compatible, per corner x4
pub fn orient(m: &mut Mesh);                                  // consistent winding, outward per component
pub fn components(m: &Mesh) -> (Vec<u32> /*per tri*/, usize);
pub struct Decimate { pub tris: usize, pub max_err: f32, pub keep_border: bool, pub keep_attrs: Vec<(String, f32)>, pub lock: Option<Vec<bool>>, pub planar_deg: f32, pub even: bool /*for a mesh that is low-poly already: small faces weigh as much as large ones*/ }
pub fn decimate(m: &Mesh, o: &Decimate) -> (Mesh, f32 /*max error, m*/);    // quadric collapse; hits the count within 1%; never flips or folds; face attributes (mat) keep their borders, the builder's hidden "poly" (quad outlines) does not count
pub fn catmull_clark(pos: &[V3], faces: &[[u32;4]] /*[3]=u32::MAX for a triangle*/, creases: &[(u32,u32,f32)], levels: u32) -> (Vec<V3>, Vec<[u32;4]>);
pub fn smooth(m: &Mesh, iters: u32, amount: f32, keep_volume: bool, mask: Option<&[f32]>) -> Vec<V3>;
pub fn bevel(m: &Mesh, width: f32, segments: u32, angle_deg: f32) -> Mesh;   // rounds convex and concave edges sharper than angle
pub fn hull(p: &[V3], max_verts: usize) -> Mesh;              // convex hull, for collision
pub fn check(m: &Mesh) -> Health;                             // open edges, non-manifold edges, flipped, degenerate, duplicate, self-intersections (sampled)
```
### vox: solids from soup and from functions
```rust
pub fn remesh(m: &Mesh, voxel: f32, o: &Remesh{ adaptivity, keep_sharp, fill_inside }) -> Res<Mesh>;    // closed, manifold; takes overlapping closed shells and soup
pub fn mesh_field(bounds: (V3,V3), voxel: f32, f: &(dyn Fn(&[V3], &mut [f32]) + Sync)) -> Res<Mesh>;   // f<0 inside; sparse: evaluates only near the surface
```
Sparse 8^3 blocks; memory grows with surface, not volume. Dual contouring / surface nets with manifold output.

### uv
```rust
pub struct Unwrap { pub angle_deg: f32, pub max_stretch: f32, pub hide: Option<V3> }   // hide: put seams away from this view direction
pub fn unwrap(m: &Mesh, o: &Unwrap) -> (Vec<V2> /*per corner, metres*/, Vec<u32> /*chart per tri*/);
pub struct Pack { pub size_px: u32, pub margin_px: u32, pub rotate: bool, pub fill_target: f32 }
pub fn pack(uv: &mut [V2], chart: &[u32], density: &[f32] /*per chart*/, o: &Pack) -> Packed { px_per_m: f32, fill: f32, overlaps: u32 };  // real chart shapes, not boxes
pub fn charts(m: &Mesh, uv: &[V2]) -> Vec<u32>;    pub fn adopt(m: &Mesh, uv: &mut [V2]) -> Res<(Vec<u32> /*chart per tri*/, Vec<u32> /*triangles that need a fresh unwrap*/)>;   // scales given uvs to metres
pub fn stretch(m: &Mesh, uv: &[V2]) -> (f32 /*mean*/, f32 /*max*/);
```
### field: functions of position as SIMD programs
```rust
pub struct Graph; pub type Id = u32;                          // hash-consed expression graph; constant folding, dead code, common subexpressions
pub enum In { P(u8), N(u8), Uv(u8), Attr(String, u8), Ao { radius: f32, inside: bool, local: bool }, Time }
impl Graph { pub fn input(In)->Id; konst(f32)->Id; op(Op, &[Id])->Id; }    // Op: arithmetic, min max, trig, exp ln pow, floor fract, step smoothstep, select,
                                                                         // noise3 (gradient, unit range), fbm, ridged, cells F1/F2/edge/id, wave, image sample, hash
pub struct Program; Program::new(&Graph, outs: &[Id]) -> Program;  inputs(&self) -> &[In];
pub fn eval(&self, cols: &[&[f32]] /*one per input*/, n: usize, out: &mut [&mut [f32]]);   // 256-lane batches, no allocation per batch
```
Noise must match Blender's look (same feature size, contrast and fBM weighting for scale/detail/roughness/distortion), own code.

### img (png, jpeg, deflate, resize) and webp
```rust
pub fn png_encode(&Image)->Vec<u8>; png_decode; jpeg_encode(&Image, quality: f32); jpeg_decode (baseline + progressive); deflate/inflate/zlib/crc32;
pub fn resize(&ImageF, w, h, Filter) -> ImageF;  to_f32(&Image, srgb: bool), to_u8(..);  psnr, ssim
webp: pub fn encode(&Image, &Opts{ quality: f32, lossless: bool, effort: u8, alpha_quality }) -> Vec<u8>;  decode(&[u8]) -> Res<Image>   // VP8 + VP8L + ALPH
```
Files must decode in Chrome, sharp and PIL; at equal bytes PSNR within 0.7 dB of libwebp (effort 4).

### meshopt, gltf
```rust
meshopt: encode_vertex(&[u8], stride) -> Vec<u8> (codec v0, header 0xa0); decode_vertex(&[u8], count, stride) -> Res<Vec<u8>> (v0 and v1); encode_index / decode_index (0xe1; also 0xe0 on read);
         decode_index_sequence; decode filters (oct, quat, exp); optimize_cache, optimize_fetch(-> remap); quantize helpers
gltf:    Scene { nodes: Vec<Node{name, parent, t, r, s, mesh, skin, extras: Json}>, meshes: Vec<Vec<Prim{mesh: Mesh, material}>>, materials, images: Vec<Img{name, mime, bytes}>, skins, clips, extras }
         read(&[u8]) -> Res<Scene>;  write(&Scene, &WriteOpts{ meshopt, quantize_pos, webp, .. }) -> Vec<u8>
```
Must satisfy the byte layout three.js and the game's loaders read. Vertex attributes in a Prim's mesh are Dom::Vert; unknown ones round-trip as `_NAME`.

### rig
Skeleton (names, parents, rest TRS, inverse binds), Clip (named, per-bone T/R/S tracks), sample, blend, fk, skin (linear), two-bone IK, look-at,
weights by nearest surface / bone distance, limit to 4 + normalise, resample/trim/mirror/reduce clips, stride speed from planted feet.

### bake (needs bvh, field, img)
`bake(&Job) -> Maps`: rays from the low poly to the high poly inside cage/depth, several jittered samples a texel, attributes interpolated at the hit,
material programs run in batches, AO by cosine-weighted low-discrepancy rays, height differentiated in the tangent plane for bump, normals into the low poly's
tangent space, dilation by push-pull, alpha. Tiles stream straight into u8 maps. `occlude_verts` for vertex AO.

### pipe (needs bake, geo, uv, vox, bvh, field, img, webp, gltf, rig)
From parts to finished files, with no script type in sight, so it can be tested in plain Rust. `kit` fills these structs from a script.
```rust
Profile::load(dir) -> Res<Profile>      // kiln.json over the neutral defaults of docs/API.md; an unknown key is an error naming the closest known key
Profile::class(&self, name) -> Res<Class>   // class over project over neutral; Class::merge(&Json) applies call arguments on top
Look (JSON) belongs to view; the profile only carries it as Json.
Asset { id, class, nodes: Vec<Node{ name, parent, at, rot, scale, part: Option<Part>, extras }>, rig: Option<rig::Skeleton>, clips: Vec<rig::Clip>, kind, extras }
Part  { high: Mesh ("mat" per face), low: Low, mats: Vec<Mat>, .. }   // Low::Auto (decimate high) | Same (high is low) | Given(Mesh); plus unwrap, weight, cage, share-of-atlas hints
Mat   { name, graph and outputs as in bake::Material, sided, alpha, emissive strength, constant-only flag (no texture needed) }
build(&Asset, &Class, &Ctx{ log, draft, cancel }) -> Res<Built{ files: Vec<(name, bytes)>, report: Json }>
```
Steps: health check of the input, low poly to the class's triangle budget (shared over parts by area and weight), unwrap, one shared atlas per asset (parts that
do not move together must not occlude each other), bake, sharpen, tangents, LODs from the low poly with their own cap (uv follows, its seams do not hold edges; `Part.weight` steers the share of a given or same low), skin weights, export transform, quality ladder until the byte cap fits, GLB.
The report has what an agent needs to judge without opening the file: tris, fill, texel density, ray miss %, KB per map, seconds per step, peak MB, warnings.
Texture-only outputs (tileable sets, atlases, sprites) use the same Mat and the same writer.

### view (needs bvh, gltf, img)
Ray-cast renderer that looks like three.js: metal/rough GGX, hemisphere + directional + point lights, sky or image environment, shadows, fog, ACES/AgX/none tone map.
`Look` is data (JSON). `render(&Scene, &Cam, &Look, w, h, spp) -> Image`; `sheet(cells)` with labels from a built-in font. `turntable`, `flat`/`wire`/`uv`/`normal`/`matcap` modes for judging.

### kit (needs script, np, pipe, view and the kernels), cli (needs kit)
`kit` binds the kernels into the script module `kiln` (docs/API.md) and turns a script's return value into `pipe::Asset`. One `Vm` per asset, on the thread that
builds it; nothing is shared between assets but `base::par` and read-only data. The library modules (shapes, materials, creatures) are script files embedded in the binary.
```rust
pub struct Env { pub profile: Arc<pipe::Profile>, pub draft: bool, pub out: Option<PathBuf> /*-o*/, pub cancel: Arc<AtomicBool>, pub log: Arc<dyn Fn(&str) + Send + Sync> }
pub struct Listed { pub name: String, pub class: String, pub line: u32, pub params: Vec<(String, Json)>, pub variants: Vec<(String, Json)> }   // defaults of the parameters
pub struct Done { pub built: pipe::Built, pub read: Vec<PathBuf> }     // every file the build read, imports included: the cache checks their hashes
pub fn list(file: &Path, env: &Env) -> Res<Vec<Listed>>                // runs the module body, builds nothing
pub fn build(file: &Path, asset: &str, params: &[(String, Json)], env: &Env) -> Res<Done>
pub fn check(file: &Path, asset: Option<&str>, env: &Env) -> Res<Json> // geometry and traced materials, no baking
pub fn eval(code: &str, env: &Env) -> Res<String>;  pub struct Repl    // keeps names between calls
pub fn docs(filter: &str) -> String                                    // from one table that also registers the functions, so it cannot go stale
```
An error's text is `file:line: what is wrong (what is allowed)`. A numpy function given a kiln object calls that object's method of the same name (np's `foreign`).

Asset kinds (`k.asset(kind=..)`), all returning `pipe::Built{files, report}` so the cache and the CLI treat them alike:
- `mesh` / `skinned` (default): GLB and LODs; the class setting `collision=N` adds a `{node}-col` hull node per part.
- `texture`: tileable maps, no GLB (`pipe::Kind::Texture`).
- `sprite`: `{id}.png` only. kit builds the returned parts to a GLB in memory (default export transform, no LODs) and renders it with view
  (`px`, `yaw`, `pitch`, `look` as `k.sprite`), so an icon needs no `kiln eval` and no second build of another file.
- `collision`: one GLB whose nodes are the convex hulls of the returned parts (`collision=N` corners, 64 by default), plain material, nothing baked.
`check` validates an asset as `run` does (`pipe::build` started cancelled).
`cli` owns the process: arguments, projects, the scheduler with its memory budget, the content-hash cache, JSON lines, MCP over stdio, bench.

## Performance targets (Ryzen 7 7840HS, 8 cores)
| step | target |
|---|---|
| bvh build, 500k tris | 60 ms, under 40 bytes a triangle |
| nearest hit / blocked rays, all cores, incoherent | 40 M/s / 80 M/s |
| field fbm detail 5 | 60 M samples/s a core |
| voxel remesh to 300k tris | 150 ms |
| decimate 300k to 5k | 200 ms |
| unwrap + pack, 5k tris, 200 charts | 80 ms |
| WebP 1024x1024, effort 4 | 60 ms |
| whole prop (500k high, 5k low, four 1024 maps + LOD) | under 1 s and 64 MB (Blender: 90 s, 1300 MB) |
