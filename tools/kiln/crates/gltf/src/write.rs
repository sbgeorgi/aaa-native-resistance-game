//! `Scene` to GLB: JSON chunk plus one BIN chunk, images embedded, every offset on 4 bytes.
use crate::*;
use base::{bail, hash::hash, par, v3, Dom, Error, Res};
use std::collections::HashMap;

const VERTEX: u32 = 34962;
const INDEX: u32 = 34963;

/// How the file is laid out. Images are stored as they are: encode them to the wanted format before.
#[derive(Clone, Debug, PartialEq)]
pub struct WriteOpts {
    /// EXT_meshopt_compression on everything but images; the loader needs a meshopt decoder (codec v0)
    pub meshopt: bool,
    /// normals and tangents i16, uv u16 when inside 0..1, colours and weights u8, own scalars inside 0..1 u16; the rest stays f32
    pub quantize: bool,
    /// positions as i16: the scale and offset go into the inverse binds of a skinned mesh, else into the node (or, when the node has
    /// children, is animated or is a joint, into a new unnamed child that carries the mesh)
    pub quantize_pos: bool,
    /// weld identical vertices and order triangles and vertices for the GPU and for size
    pub optimize: bool,
    /// name KHR_mesh_quantization when only normals or tangents need it. The spec wants it; some three.js pipelines ship without.
    /// Quantised positions always name it.
    pub declare_quantization: bool,
    /// write the mesh's own attributes as _NAME
    pub attrs: bool,
    /// write `extras`
    pub extras: bool,
    pub generator: String,
}
impl WriteOpts {
    /// Floats, no extensions beyond the materials': for any engine or tool.
    pub fn plain() -> WriteOpts {
        WriteOpts { meshopt: false, quantize: false, quantize_pos: false, optimize: false, declare_quantization: true, attrs: true, extras: true, generator: "kiln".into() }
    }
    /// Small static files whose nodes stay exactly as they are: meshopt, float positions, all else quantised, quantisation not declared.
    pub fn packed() -> WriteOpts { WriteOpts { meshopt: true, quantize: true, optimize: true, declare_quantization: false, ..Self::plain() } }
    /// The smallest files: `packed` with i16 positions, for skinned meshes and for static ones whose node transforms are not an interface.
    pub fn packed_pos() -> WriteOpts { WriteOpts { quantize_pos: true, declare_quantization: true, ..Self::packed() } }
}
impl Default for WriteOpts { fn default() -> Self { Self::plain() } }

/// one attribute as bytes
struct Stream { name: String, comp: u32, n: usize, norm: bool, stride: usize, bytes: Vec<u8> }
struct Packed { streams: Vec<Stream>, index: Vec<u32>, verts: usize, morphs: usize }

/// Writes a GLB. Errors name the node, mesh or attribute that glTF cannot hold.
pub fn write(s: &Scene, o: &WriteOpts) -> Res<Vec<u8>> {
    s.check()?;
    let grid = if o.quantize_pos { grids(s) } else { vec![None; s.meshes.len()] };
    let flat: Vec<(usize, usize)> = s.meshes.iter().enumerate().flat_map(|(i, g)| (0..g.prims.len()).map(move |k| (i, k))).filter(|&(i, k)| !s.meshes[i].prims[k].mesh.tri.is_empty()).collect();
    let packed = par::map(flat.len(), |f| {
        let (i, k) = flat[f];
        pack(&s.meshes[i].prims[k].mesh, o, grid[i]).map_err(|e| Error(format!("mesh {i} {:?} primitive {k}: {e}", s.meshes[i].name)))
    });
    let mut w = Out::default();
    let mut root = Json::obj([("asset", Json::obj([("version", "2.0".into()), ("generator", o.generator.as_str().into())]))]);
    if !s.copyright.is_empty() { if let Json::Obj(r) = &mut root { r[0].1.set("copyright", s.copyright.as_str()); } }

    // meshes; one without triangles is not valid glTF, so its nodes become empty nodes
    let mut prims: Vec<Vec<Json>> = vec![vec![]; s.meshes.len()];
    for (&(i, k), p) in flat.iter().zip(packed) { prims[i].push(w.prim(p?, s.meshes[i].prims[k].material)); }
    let (mut mesh_at, mut meshes) = (vec![None; prims.len()], vec![]);
    for (i, p) in prims.into_iter().enumerate().filter(|p| !p.1.is_empty()) {
        let g = &s.meshes[i];
        mesh_at[i] = Some(meshes.len());
        let mut m = named(&g.name);
        m.set("primitives", p);
        if !g.weights.is_empty() { m.set("weights", g.weights.clone()); }
        put_extras(&mut m, &g.extras, o);
        meshes.push(m);
    }

    // nodes
    let mut animated = vec![false; s.nodes.len()];
    s.clips.iter().flat_map(|c| &c.channels).filter(|h| h.path != Path::Weights).for_each(|h| animated[h.node] = true);
    s.skins.iter().flat_map(|k| &k.joints).for_each(|&j| animated[j] = true);
    let mut kids: Vec<Vec<usize>> = vec![vec![]; s.nodes.len()];
    s.nodes.iter().enumerate().for_each(|(i, n)| if let Some(p) = n.parent { kids[p].push(i) });
    let (mut nodes, mut extra, mut mesh_node): (Vec<Json>, Vec<Json>, Vec<usize>) = (vec![], vec![], (0..s.nodes.len()).collect());
    for (i, n) in s.nodes.iter().enumerate() {
        let mut j = named(&n.name);
        let mesh = n.mesh.and_then(|m| Some((mesh_at[m]?, grid[m])));
        let (mut t, mut r, mut scale) = (n.t, n.r, n.s);
        let free = kids[i].is_empty() && !animated[i];
        // weights left over from a mesh that was swapped out no longer mean anything
        let own = n.weights.len() == n.mesh.and_then(|m| s.meshes[m].prims.first()).map_or(0, |p| crate::edit::morphs(&p.mesh)) && !n.weights.is_empty();
        let weigh = |j: &mut Json| if own { j.set("weights", n.weights.clone()) };
        match mesh {
            Some((m, _)) if n.skin.is_some() => {
                j.set("mesh", m);
                weigh(&mut j);
                j.set("skin", n.skin.unwrap_or(0));
                // a skinned mesh ignores its node; an identity node says so
                if free && o.quantize_pos { (t, r, scale) = (V3::splat(0.0), Quat::ID, V3::splat(1.0)); }
            }
            Some((m, Some((off, k)))) if free => { t = t + r.rot(scale * off); scale = scale * k; j.set("mesh", m); weigh(&mut j); }
            Some((m, Some((off, k)))) => {
                mesh_node[i] = s.nodes.len() + extra.len();
                kids[i].push(mesh_node[i]);
                let mut c = Json::obj([("mesh", m.into())]);
                trs(&mut c, off, Quat::ID, V3::splat(k));
                weigh(&mut c);
                extra.push(c);
            }
            Some((m, None)) => { j.set("mesh", m); weigh(&mut j); }
            None => {}
        }
        trs(&mut j, t, r, scale);
        if !kids[i].is_empty() { j.set("children", kids[i].clone()); }
        put_extras(&mut j, &n.extras, o);
        nodes.push(j);
    }
    nodes.append(&mut extra);

    // skins
    let mut skins = vec![];
    for (i, k) in s.skins.iter().enumerate() {
        let d = s.nodes.iter().filter(|n| n.skin == Some(i)).find_map(|n| grid[n.mesh?]).map(|(off, k)| M4::trs(off, Quat::ID, V3::splat(k)));
        let ibm: Vec<M4> = match d {
            Some(d) => (0..k.joints.len()).map(|j| k.ibm.get(j).map_or(d, |m| *m * d)).collect(),
            None => k.ibm.clone(),
        };
        let mut j = named(&k.name);
        if !ibm.is_empty() {
            // glTF wants the last row exact
            let data: Vec<f32> = ibm.iter().flat_map(|m| { let mut m = *m; for (c, v) in m.0.iter_mut().zip([0.0, 0.0, 0.0, 1.0]) { c[3] = v; } m.0.into_iter().flatten() }).collect();
            j.set("inverseBindMatrices", w.floats("ibm", "MAT4", 16, &data, false));
        }
        j.set("joints", k.joints.clone());
        if let Some(r) = k.skeleton { j.set("skeleton", r); }
        skins.push(j);
    }

    // clips
    let mut clips = vec![];
    for c in &s.clips {
        if c.channels.is_empty() { bail!("clip {:?} has no channels: remove it or key a node", c.name); }
        let (mut chans, mut samplers, mut seen) = (vec![], vec![], std::collections::HashSet::new());
        for h in &c.channels {
            // a mesh without triangles is left out, and its weight tracks with it
            if h.path == Path::Weights && s.nodes[h.node].mesh.and_then(|m| mesh_at[m]).is_none() { continue; }
            if !seen.insert((h.node, h.path.gltf())) { bail!("clip {:?} has two {} channels on node {:?}", c.name, h.path.gltf(), s.nodes[h.node].name); }
            let (kind, n) = match h.path { Path::T | Path::S => ("VEC3", 3), Path::R => ("VEC4", 4), Path::Weights => ("SCALAR", 1) };
            let mut turned = vec![];
            if h.path == Path::R && h.interp != Interp::Cubic { turned = h.values.chunks_exact(4).flat_map(|q| { let q = unit(Quat { x: q[0], y: q[1], z: q[2], w: q[3] }); [q.x, q.y, q.z, q.w] }).collect(); }
            let input = w.floats("time", "SCALAR", 1, &h.times, true);
            let output = w.floats(h.path.gltf(), kind, n, if turned.is_empty() { &h.values } else { &turned }, false);
            let node = if h.path == Path::Weights { mesh_node[h.node] } else { h.node };
            chans.push(Json::obj([("sampler", samplers.len().into()), ("target", Json::obj([("node", node.into()), ("path", h.path.gltf().into())]))]));
            let interp = match h.interp { Interp::Linear => "LINEAR", Interp::Step => "STEP", Interp::Cubic => "CUBICSPLINE" };
            samplers.push(Json::obj([("input", input.into()), ("interpolation", interp.into()), ("output", output.into())]));
        }
        if chans.is_empty() { continue; }
        let mut j = named(&c.name);
        j.set("channels", chans);
        j.set("samplers", samplers);
        put_extras(&mut j, &c.extras, o);
        clips.push(j);
    }

    // materials, textures, images
    let mut tx = Textures { s, list: vec![], samplers: vec![] };
    let materials = s.materials.iter().map(|m| tx.material(m, o).map_err(|e| Error(format!("material {:?}: {e}", m.name)))).collect::<Res<Vec<_>>>()?;
    let mut textures = vec![];
    for &(i, k) in &tx.list {
        let mut t = Json::obj([("sampler", k.into())]);
        match kind(&s.images[i], i)?.1 { "" => t.set("source", i), e => t.set("extensions", Json::obj([(e, Json::obj([("source", i.into())]))])) }
        textures.push(t);
    }
    let samplers: Vec<Json> = tx.samplers.iter().map(|k| Json::obj([("magFilter", k.mag.into()), ("minFilter", k.min.into()), ("wrapS", k.wrap[0].into()), ("wrapT", k.wrap[1].into())])).collect();

    let Out { groups, accessors, short_normals, .. } = w;
    let (mut views, mut bin, fallback) = views(groups, o.meshopt);
    let mut images = vec![];
    for (i, m) in s.images.iter().enumerate() {
        let mut j = Json::obj([("bufferView", views.len().into()), ("mimeType", kind(m, i)?.0.into())]);
        if !m.name.is_empty() { j.set("name", m.name.as_str()); }
        views.push(Json::obj([("buffer", 0.into()), ("byteOffset", bin.len().into()), ("byteLength", m.bytes.len().into())]));
        bin.extend_from_slice(&m.bytes);
        bin.resize(bin.len().next_multiple_of(4), 0);
        images.push(j);
    }

    // extensions
    let mut used = vec![];
    materials.iter().for_each(|m| ext_names(m, &mut used));
    let mut need: Vec<String> = vec![];
    textures.iter().for_each(|t| ext_names(t, &mut need));
    if fallback > 0 { need.push("EXT_meshopt_compression".into()); }
    if grid.iter().any(Option::is_some) || (short_normals && o.declare_quantization) { need.push("KHR_mesh_quantization".into()); }
    for v in [&mut need, &mut used] { v.sort(); v.dedup(); }
    used.extend(need.iter().cloned());
    used.sort();

    let mut buffers = vec![];
    if !bin.is_empty() { buffers.push(Json::obj([("byteLength", bin.len().into())])); }
    if fallback > 0 { buffers.push(Json::obj([("byteLength", fallback.into()), ("extensions", Json::obj([("EXT_meshopt_compression", Json::obj([("fallback", true.into())]))]))])); }
    // three.js renames a node or mesh that shares the scene's name ("x" becomes "x_1")
    let taken = s.nodes.iter().any(|n| n.name == s.name) || s.meshes.iter().any(|g| g.name == s.name);
    let mut scene = named(if taken { "" } else { &s.name });
    let roots: Vec<usize> = (0..s.nodes.len()).filter(|&i| s.nodes[i].parent.is_none()).collect();
    if !roots.is_empty() { scene.set("nodes", roots); }
    put_extras(&mut scene, &s.extras, o);
    let strings = |v: Vec<String>| v.into_iter().map(Json::Str).collect::<Vec<_>>();
    root.set("scene", 0);
    for (k, v) in [
        ("extensionsUsed", strings(used)), ("extensionsRequired", strings(need)), ("scenes", vec![scene]), ("nodes", nodes), ("meshes", meshes), ("skins", skins), ("animations", clips),
        ("materials", materials), ("textures", textures), ("samplers", samplers), ("images", images), ("accessors", accessors), ("bufferViews", views), ("buffers", buffers),
    ] { if !v.is_empty() { root.set(k, Json::Arr(v)); } }

    if let Some(p) = not_finite(&root) { bail!("{} is not a finite number", &p[1..]); }
    let mut text = root.dump().into_bytes();
    text.resize(text.len().next_multiple_of(4), b' ');
    let len = 20 + text.len() + if bin.is_empty() { 0 } else { 8 + bin.len() };
    if len > u32::MAX as usize { bail!("the file would be {len} bytes; a GLB holds 4 GiB"); }
    let mut out = Vec::with_capacity(len);
    out.extend_from_slice(b"glTF");
    for v in [2, len as u32, text.len() as u32, 0x4e4f534a] { out.extend_from_slice(&v.to_le_bytes()); }
    out.append(&mut text);
    if !bin.is_empty() {
        for v in [bin.len() as u32, 0x004e4942] { out.extend_from_slice(&v.to_le_bytes()); }
        out.append(&mut bin);
    }
    Ok(out)
}

/// a rotation that is unit already keeps its bits
fn unit(q: Quat) -> Quat { if (q.dot(q) - 1.0).abs() < 1e-6 { q } else { q.norm() } }
fn named(n: &str) -> Json { let mut j = Json::Obj(vec![]); if !n.is_empty() { j.set("name", n); } j }
fn put_extras(j: &mut Json, e: &Json, o: &WriteOpts) { if o.extras && *e != Json::Null { j.set("extras", e.clone()); } }
fn trs(j: &mut Json, t: V3, r: Quat, s: V3) {
    if t != V3::splat(0.0) { j.set("translation", vec![t.x, t.y, t.z]); }
    let r = unit(r);
    if r != Quat::ID { j.set("rotation", vec![r.x, r.y, r.z, r.w]); }
    if s != V3::splat(1.0) { j.set("scale", vec![s.x, s.y, s.z]); }
}
/// names under every "extensions" object, at any depth
fn ext_names(j: &Json, out: &mut Vec<String>) {
    j.arr().iter().for_each(|v| ext_names(v, out));
    for (k, v) in j.items() {
        if k == "extensions" { out.extend(v.items().iter().map(|e| e.0.clone())); }
        if k != "extras" { ext_names(v, out); }
    }
}
/// (mime, texture extension)
fn kind(m: &Img, i: usize) -> Res<(&str, &'static str)> {
    if m.bytes.is_empty() { bail!("image {i} {:?} has no bytes", m.name); }
    let mime = sniff(&m.bytes).unwrap_or(&m.mime);
    match KINDS.iter().find(|k| k.0 == mime) { Some(k) => Ok(*k), None => bail!("image {i} {:?} ({} bytes, mime {:?}) is not PNG, JPEG, WebP, AVIF or KTX2", m.name, m.bytes.len(), m.mime) }
}

/// offset and scale of each mesh's i16 positions. Meshes that share a skin share one, because it goes into the skin.
fn grids(s: &Scene) -> Vec<Option<(V3, f32)>> {
    let mut team: Vec<usize> = (0..s.meshes.len()).collect();
    let mut by_skin = vec![None; s.skins.len()];
    for n in &s.nodes {
        let (Some(m), Some(k)) = (n.mesh, n.skin) else { continue };
        let (a, b) = (team[m], team[*by_skin[k].get_or_insert(m)]);
        team.iter_mut().for_each(|t| if *t == a { *t = b });
    }
    let mut b = vec![(V3::splat(f32::INFINITY), V3::splat(f32::NEG_INFINITY)); s.meshes.len()];
    for (i, g) in s.meshes.iter().enumerate() {
        for p in g.prims.iter().filter(|p| !p.mesh.tri.is_empty()) { let (l, h) = p.mesh.bounds(); let e = &mut b[team[i]]; *e = (e.0.min(l), e.1.max(h)); }
    }
    // positions that came from such a file fit its grid: keep it, or every pass would move them a little
    let mut fits: Vec<bool> = b.iter().map(|(l, h)| (h.max_el().max((-*l).max_el()) - 1.0).abs() < 1e-6).collect();
    for (i, g) in s.meshes.iter().enumerate() {
        fits[team[i]] &= g.prims.iter().flat_map(|p| &p.mesh.pos).all(|p| [p.x, p.y, p.z].iter().all(|v| (v * 32767.0 - (v * 32767.0).round()).abs() < 0.004));
    }
    team.iter().map(|&t| { if fits[t] { return Some((V3::splat(0.0), 1.0)); } let (l, h) = b[t]; (l.x <= h.x).then(|| { let k = (h - l).max_el() * 0.5; ((l + h) * 0.5, if k > 0.0 { k } else { 1.0 }) }) }).collect()
}

fn attr_name(a: &str) -> String {
    match a { "normal" => return "NORMAL".into(), "tangent" => return "TANGENT".into(), _ => {} }
    for (g, m) in read::SETS { if let Some(k) = a.strip_prefix(m) { if k.is_empty() || k.parse::<u32>().is_ok() { return format!("{g}{}", if k.is_empty() { "0" } else { k }); } } }
    read::own_name(a)
}
/// path of the first NaN or infinity, which JSON would turn into null
fn not_finite(j: &Json) -> Option<String> {
    match j {
        Json::Num(n) if !n.is_finite() => Some(String::new()),
        Json::Arr(v) => v.iter().enumerate().find_map(|(i, v)| Some(format!("[{i}]{}", not_finite(v)?))),
        Json::Obj(o) => o.iter().find_map(|(k, v)| Some(format!(".{k}{}", not_finite(v)?))),
        _ => None,
    }
}

/// `n` bytes a value, `stride` a vertex; f writes vertex i's bytes
fn stream(name: String, count: usize, comp: u32, n: usize, norm: bool, f: impl Fn(usize, &mut [u8]) + Sync) -> Stream {
    const GRAIN: usize = 4096;
    let size = match comp { 5126 => 4, 5122 | 5123 => 2, _ => 1 };
    let stride = (n * size).next_multiple_of(4);
    let mut bytes = vec![0; count * stride];
    par::chunks(&mut bytes, GRAIN * stride, |c, b| for (i, e) in b.chunks_exact_mut(stride).enumerate() { f(c * GRAIN + i, e) });
    Stream { name, comp, n, norm, stride, bytes }
}
fn put(b: &mut [u8], k: usize, v: &[u8]) { b[k * v.len()..][..v.len()].copy_from_slice(v); }

fn pack(m: &Mesh, o: &WriteOpts, grid: Option<(V3, f32)>) -> Res<Packed> {
    let count = m.pos.len();
    let f32s = |name: String, n: usize, d: &(dyn Fn(usize, usize) -> f32 + Sync)| stream(name, count, 5126, n, false, |i, b| for k in 0..n { put(b, k, &(d(i, k) + 0.0).to_le_bytes()) }); // + 0.0 turns -0 into 0
    let i16s = |name: String, n: usize, d: &(dyn Fn(usize, usize) -> f32 + Sync)| stream(name, count, 5122, n, true, |i, b| for k in 0..n { put(b, k, &meshopt::snorm16(d(i, k)).to_le_bytes()) });
    let u16s = |name: String, n: usize, d: &(dyn Fn(usize, usize) -> f32 + Sync)| stream(name, count, 5123, n, true, |i, b| for k in 0..n { put(b, k, &meshopt::unorm16(d(i, k)).to_le_bytes()) });
    let mut streams = vec![match grid {
        Some((off, s)) => i16s("POSITION".into(), 3, &|i, k| (m.pos[i][k] - off[k]) / s),
        None => f32s("POSITION".into(), 3, &|i, k| m.pos[i][k]),
    }];
    let morphs = edit::morphs(m);
    // glTF order, so files do not depend on the order edits ran in
    let rank = |a: &str| ["NORMAL", "TANGENT", "TEXCOORD_", "COLOR_", "JOINTS_", "WEIGHTS_"].iter().position(|p| a.starts_with(p)).unwrap_or(6);
    let mut attrs: Vec<(String, &base::Attr)> = m.attrs.iter().filter(|a| edit::morph(&a.name).is_none()).map(|a| (attr_name(&a.name), a)).collect();
    attrs.sort_by(|a, b| (rank(&a.0), &a.0).cmp(&(rank(&b.0), &b.0)));
    for k in 1..attrs.len() { if attrs[k].0 == attrs[k - 1].0 { bail!("attributes {:?} and {:?} would both be written as {}: rename one", attrs[k - 1].1.name, attrs[k].1.name, attrs[k].0); } }
    let sets: Vec<&[f32]> = attrs.iter().filter(|a| a.0.starts_with("WEIGHTS_") && a.1.dom == Dom::Vert && a.1.n == 4).map(|a| a.1.data.as_slice()).collect();
    if sets.iter().any(|s| s.iter().any(|w| !(0.0..=1e6).contains(w))) { bail!("skin weights must be 0 or more and finite"); }
    if let Some(i) = (0..count).find(|i| !sets.is_empty() && sets.iter().flat_map(|s| &s[i * 4..][..4]).sum::<f32>() <= 1e-6) { bail!("vertex {i} has no skin weight"); }
    let set_of = |d: &[f32]| sets.iter().position(|s| std::ptr::eq(s.as_ptr(), d.as_ptr())).unwrap_or(0);
    for (name, a) in attrs {
        let own = name.starts_with('_');
        if own && !o.attrs { continue; }
        let r = rank(&name);
        if a.dom != Dom::Vert { bail!("attribute {:?} is per {}; glTF has vertex attributes only: {}", a.name, if a.dom == Dom::Face { "face" } else { "corner" }, if a.dom == Dom::Face { "remove it, or use split_by_material for \"mat\"" } else { "run geo::split_verts first" }); }
        let want: &[usize] = [&[3usize][..], &[4], &[2], &[3, 4], &[4], &[4], &[1, 2, 3, 4, 9, 16]][r];
        if !want.contains(&a.n) { bail!("attribute {:?} has {} values a vertex, glTF needs {want:?}", a.name, a.n); }
        if let Some(i) = a.data.iter().position(|v| !v.is_finite()) { bail!("attribute {:?} is not finite at vertex {}", a.name, i / a.n); }
        let (n, d) = (a.n, &a.data);
        let within = |lo: f32, hi: f32| d.iter().all(|v| (lo..=hi).contains(v));
        let at = |i: usize, k: usize| d[i * n + k];
        // unit length, but untouched when it already is, give or take i16 rounding
        let normal = |i: usize, k: usize| {
            let l = v3(at(i, 0), at(i, 1), at(i, 2)).len2();
            if k == 3 || l < 1e-20 || (l - 1.0).abs() < 2e-4 { at(i, k) } else { at(i, k) / l.sqrt() }
        };
        streams.push(match r {
            0 | 1 if o.quantize => i16s(name, n, &normal),
            0 | 1 => f32s(name, n, &normal),
            2 => {
                let v = |i: usize, k: usize| if k == 1 { 1.0 - at(i, 1) } else { at(i, k) };
                // flipping v twice leaves rounding dust just outside 0..1
                if o.quantize && within(-1e-5, 1.0 + 1e-5) { u16s(name, n, &v) } else { f32s(name, n, &v) }
            }
            // a colour of 1.0000001 is the rounding of arithmetic, not light to keep; unorm8 clamps
            3 if o.quantize && within(-1e-5, 1.0 + 1e-5) => stream(name, count, 5121, n, true, |i, b| for k in 0..n { b[k] = meshopt::unorm8(at(i, k)) }),
            4 => {
                // same set number as its weights: both lists are sorted by it
                let w = m.attr(&a.name.replacen("joints", "weights", 1)).filter(|w| w.data.len() == d.len());
                let Some(w) = w else { bail!("{:?} has no weights beside it", a.name) };
                if !within(0.0, 65535.0) { bail!("joint indices must be 0..65535"); }
                let set = set_of(&w.data);
                // joint 0 where the stored weight is 0, also where rounding made it 0
                let row = |i: usize| -> [f32; 4] {
                    let mut q = [1u8; 4];
                    if o.quantize { weights_u8(&sets, i, set, &mut q); }
                    std::array::from_fn(|k| if q[k] == 0 || w.data[i * 4 + k] == 0.0 { 0.0 } else { at(i, k) })
                };
                if within(0.0, 255.0) { stream(name, count, 5121, n, false, |i, b| for (b, j) in b.iter_mut().zip(row(i)) { *b = j as u8 }) }
                else { stream(name, count, 5123, n, false, |i, b| for (k, j) in row(i).into_iter().enumerate() { put(b, k, &(j as u16).to_le_bytes()) }) }
            }
            5 => {
                let set = set_of(d);
                if o.quantize { stream(name, count, 5121, n, true, |i, b| weights_u8(&sets, i, set, b)) }
                // a sum that is 1 give or take rounding stays, so writing a file again changes nothing
                else { f32s(name, n, &|i, k| { let w: f32 = sets.iter().flat_map(|s| &s[i * 4..][..4]).sum(); if (w - 1.0).abs() < 1e-6 { at(i, k) } else { at(i, k) / w } }) }
            }
            6 if n == 1 && o.quantize && within(0.0, 1.0) => u16s(name, n, &at),
            _ => f32s(name, n, &at),
        });
    }
    if let Some(a) = m.attrs.iter().find(|a| edit::morph(&a.name).is_some_and(|k| edit::MORPH.iter().all(|m| m.0 != k.1))) { bail!("{:?}: a morph target holds pos, normal and tangent only", a.name); }
    for t in 0..morphs {
        let mut any = false;
        for (key, sem) in edit::MORPH {
            let Some(a) = m.attr(&format!("morph{t}.{key}")) else { continue };
            if a.dom != Dom::Vert || a.n != 3 { bail!("{:?} must be 3 values a vertex", a.name); }
            if a.data.iter().any(|v| !v.is_finite()) { bail!("{:?} is not finite", a.name); }
            let k = if key == "pos" { grid.map_or(1.0, |g| 1.0 / g.1) } else { 1.0 };
            streams.push(f32s(format!("{t}/{sem}"), 3, &|i, c| a.data[i * 3 + c] * k));
            any = true;
        }
        if !any { bail!("morph target {t} is missing: targets are \"morph0.pos\", \"morph1.pos\", ... without gaps"); }
    }
    let mut p = Packed { streams, index: m.tri.iter().flatten().copied().collect(), verts: count, morphs };
    if o.optimize { optimize(&mut p)?; }
    Ok(p)
}

/// one vertex's weights over all sets as bytes that add up to 255: floor, then the largest remainders get what is left
fn weights_u8(sets: &[&[f32]], i: usize, set: usize, out: &mut [u8]) {
    let all: Vec<f32> = sets.iter().flat_map(|s| &s[i * 4..][..4]).copied().collect();
    let k = 255.0 / all.iter().sum::<f32>();
    let mut q: Vec<u32> = all.iter().map(|w| (w * k) as u32).collect();
    let mut order: Vec<usize> = (0..all.len()).collect();
    order.sort_by(|&a, &b| (all[b] * k).fract().total_cmp(&(all[a] * k).fract()));
    let left = 255u32.saturating_sub(q.iter().sum());
    for j in 0..left as usize { q[order[j % order.len()]] += 1; }
    // rounding in k can overshoot by one
    let over = q.iter().sum::<u32>() - 255;
    if let Some(m) = q.iter_mut().max() { *m -= over; }
    for (o, v) in out.iter_mut().zip(&q[set * 4..]) { *o = *v as u8; }
}

/// welds vertices whose bytes are all equal, then orders triangles for the vertex cache and vertices by first use
fn optimize(p: &mut Packed) -> Res<()> {
    let row = |i: u32| p.streams.iter().map(move |s| &s.bytes[i as usize * s.stride..][..s.stride]);
    let hashes = par::fill(p.verts, 4096, |i| {
        let h = row(i as u32).flat_map(|b| b.chunks_exact(4)).fold(0u64, |h, w| (h ^ u32::from_le_bytes([w[0], w[1], w[2], w[3]]) as u64).wrapping_mul(0x9e37_79b9_7f4a_7c15).rotate_left(29));
        h ^ h >> 32
    });
    let mask = (p.verts * 2).next_power_of_two() - 1;
    let (mut table, mut same) = (vec![u32::MAX; mask + 1], vec![0u32; p.verts]);
    for i in 0..p.verts as u32 {
        let mut at = hashes[i as usize] as usize & mask;
        same[i as usize] = loop {
            let t = table[at];
            if t == u32::MAX { table[at] = i; break i; }
            if hashes[t as usize] == hashes[i as usize] && row(t).eq(row(i)) { break t; }
            at = (at + 1) & mask;
        };
    }
    drop((table, hashes));
    p.index.iter_mut().for_each(|i| *i = same[*i as usize]);
    // an order that is about as good already stays, so packing a packed file changes nothing or next to nothing
    let sorted = meshopt::optimize_cache(&p.index, p.verts)?;
    if misses(&sorted, p.verts) * 100 < misses(&p.index, p.verts) * 95 { p.index = sorted; }
    if in_first_use_order(&p.index, p.verts) { return Ok(()); }
    let map = meshopt::optimize_fetch(&mut p.index, p.verts)?;
    let n = map.iter().filter(|m| **m != u32::MAX).count();
    for s in &mut p.streams {
        let mut b = vec![0; n * s.stride];
        for (old, &new) in map.iter().enumerate().filter(|m| *m.1 != u32::MAX) { b[new as usize * s.stride..][..s.stride].copy_from_slice(&s.bytes[old * s.stride..][..s.stride]); }
        s.bytes = b;
    }
    p.verts = n;
    Ok(())
}

/// vertices a 16-entry FIFO cache would transform
fn misses(index: &[u32], verts: usize) -> usize {
    let (mut at, mut n) = (vec![0usize; verts], 16);
    for &i in index { let a = &mut at[i as usize]; if n - *a >= 16 { n += 1; *a = n; } }
    n - 16
}
/// every vertex used, new ones in order; the index codec turns triangles, so within one the order is free
fn in_first_use_order(index: &[u32], verts: usize) -> bool {
    let (mut seen, mut used, mut next) = (vec![false; verts], 0, 0);
    for t in index.chunks_exact(3) {
        for &i in t { if !std::mem::replace(&mut seen[i as usize], true) { used += 1; } next = next.max(i as usize + 1); }
        if next != used { return false; }
    }
    used == verts
}

/// Accessors of one kind share a bufferView: less JSON, and like data packs better.
struct Group { role: String, target: u32, stride: usize, data: Vec<u8> }
#[derive(Default)]
struct Out { groups: Vec<Group>, accessors: Vec<Json>, seen: HashMap<String, usize>, short_normals: bool }

impl Out {
    /// index of an accessor over `data`; equal data is stored once (clips repeat their times, plants and kits their triangles)
    fn put(&mut self, role: &str, target: u32, stride: usize, comp: u32, kind: &str, data: &[u8], more: Vec<(&str, Json)>) -> usize {
        let key = format!("{role} {comp} {kind} {} {}", data.len(), hash(data));
        if let Some(&a) = self.seen.get(&key) { return a; }
        let g = self.groups.iter().position(|g| g.target == target && g.stride == stride && g.role == role).unwrap_or_else(|| {
            self.groups.push(Group { role: role.into(), target, stride, data: vec![] });
            self.groups.len() - 1
        });
        let off = self.groups[g].data.len();
        self.groups[g].data.extend_from_slice(data);
        let mut j = Json::obj([("bufferView", g.into()), ("componentType", comp.into()), ("count", (data.len() / stride).into()), ("type", kind.into())]);
        if off > 0 { j.set("byteOffset", off); }
        for (k, v) in more { j.set(k, v); }
        self.accessors.push(j);
        self.seen.insert(key, self.accessors.len() - 1);
        self.accessors.len() - 1
    }
    /// f32 data that is not per vertex
    fn floats(&mut self, role: &str, kind: &str, n: usize, data: &[f32], range: bool) -> usize {
        let bytes: Vec<u8> = data.iter().flat_map(|v| (v + 0.0).to_le_bytes()).collect();
        let more = if range { vec![("min", vec![data[0]].into()), ("max", vec![data[data.len() - 1]].into())] } else { vec![] };
        self.put(role, 0, n * 4, 5126, kind, &bytes, more)
    }
    fn prim(&mut self, p: Packed, material: Option<usize>) -> Json {
        // 65535 is the primitive restart index
        let (comp, size) = if p.verts <= 65535 { (5123, 2) } else { (5125, 4) };
        let ix: Vec<u8> = p.index.iter().flat_map(|i| i.to_le_bytes().into_iter().take(size)).collect();
        let index = self.put("index", INDEX, size, comp, "SCALAR", &ix, vec![]);
        let mut attrs = vec![];
        let mut targets = vec![Json::Obj(vec![]); p.morphs];
        for s in p.streams {
            let mut more = vec![];
            if s.norm { more.push(("normalized", true.into())); }
            if s.name.ends_with("POSITION") { more.extend(range(&s)); }
            self.short_normals |= s.comp == 5122;
            let kind = match s.n { 1 => "SCALAR", 2 => "VEC2", 3 => "VEC3", 4 => "VEC4", 9 => "MAT3", _ => "MAT4" };
            let a = self.put(&s.name, VERTEX, s.stride, s.comp, kind, &s.bytes, more);
            match s.name.split_once('/') { Some((t, sem)) => targets[t.parse::<usize>().unwrap_or(0)].set(sem, a), None => attrs.push((s.name, a.into())) }
        }
        let mut j = Json::obj([("attributes", Json::Obj(attrs)), ("indices", index.into())]);
        if let Some(m) = material { j.set("material", m); }
        if !targets.is_empty() { j.set("targets", targets); }
        j
    }
}
/// min and max in the stored numbers
fn range(s: &Stream) -> [(&'static str, Json); 2] {
    let (mut l, mut h) = ([f32::INFINITY; 3], [f32::NEG_INFINITY; 3]);
    for e in s.bytes.chunks_exact(s.stride) {
        for k in 0..3 {
            let v = if s.comp == 5126 { f32::from_le_bytes([e[k * 4], e[k * 4 + 1], e[k * 4 + 2], e[k * 4 + 3]]) } else { i16::from_le_bytes([e[k * 2], e[k * 2 + 1]]) as f32 };
            (l[k], h[k]) = (l[k].min(v), h[k].max(v));
        }
    }
    [("min", l.to_vec().into()), ("max", h.to_vec().into())]
}

/// bufferViews, BIN so far, and the size of the fallback buffer (0 = nothing compressed)
fn views(groups: Vec<Group>, pack: bool) -> (Vec<Json>, Vec<u8>, usize) {
    let small: Vec<Vec<u8>> = if !pack { vec![] } else {
        par::map(groups.len(), |i| {
            let g = &groups[i];
            if g.target != INDEX { return meshopt::encode_vertex(&g.data, g.stride); }
            let ix: Vec<u32> = g.data.chunks_exact(g.stride).map(|b| b.iter().rev().fold(0, |a, &b| a << 8 | b as u32)).collect();
            meshopt::encode_index(&ix)
        })
    };
    let (mut views, mut bin, mut raw) = (vec![], vec![], 0);
    for (i, g) in groups.into_iter().enumerate() {
        let len = g.data.len();
        let mut v = Json::obj([("buffer", (pack as usize).into()), ("byteOffset", if pack { raw } else { bin.len() }.into()), ("byteLength", len.into())]);
        if g.target != 0 { v.set("target", g.target); }
        if g.target == VERTEX { v.set("byteStride", g.stride); }
        if pack {
            let mode = if g.target == INDEX { "TRIANGLES" } else { "ATTRIBUTES" };
            v.set("extensions", Json::obj([("EXT_meshopt_compression", Json::obj([
                ("buffer", 0.into()), ("byteOffset", bin.len().into()), ("byteLength", small[i].len().into()), ("mode", mode.into()), ("byteStride", g.stride.into()), ("count", (len / g.stride).into()),
            ]))]));
        }
        bin.extend_from_slice(if pack { &small[i] } else { &g.data });
        bin.resize(bin.len().next_multiple_of(4), 0);
        raw = (raw + len).next_multiple_of(4);
        views.push(v);
    }
    (views, bin, if pack { raw } else { 0 })
}

/// (image, sampler) pairs become glTF textures as materials ask for them
struct Textures<'a> { s: &'a Scene, list: Vec<(usize, usize)>, samplers: Vec<Sampler> }
fn intern<T: PartialEq>(v: &mut Vec<T>, x: T) -> usize { v.iter().position(|y| *y == x).unwrap_or_else(|| { v.push(x); v.len() - 1 }) }

impl Textures<'_> {
    fn id(&mut self, image: usize, k: Sampler) -> usize { let k = intern(&mut self.samplers, k); intern(&mut self.list, (image, k)) }
    fn tex(&mut self, t: &Tex) -> Json {
        let mut j = Json::obj([("index", self.id(t.image, t.sampler).into())]);
        if t.uv > 0 { j.set("texCoord", t.uv); }
        if let Some(x) = &t.xform {
            j.set("extensions", Json::obj([("KHR_texture_transform", Json::obj([("offset", x.offset.to_vec().into()), ("rotation", x.rot.into()), ("scale", x.scale.to_vec().into())]))]));
        }
        j
    }
    fn material(&mut self, m: &Material, o: &WriteOpts) -> Res<Json> {
        let mut j = named(&m.name);
        for (what, v) in [("base", &m.base[..]), ("metallic", &[m.metallic]), ("rough", &[m.rough]), ("occlusion", &[m.occlusion])] {
            if let Some(v) = v.iter().find(|v| !(0.0..=1.0).contains(*v)) { bail!("{what} is {v}, glTF allows 0..1"); }
        }
        let mut p = Json::Obj(vec![]);
        if m.base != [1.0; 4] { p.set("baseColorFactor", m.base.to_vec()); }
        if let Some(t) = &m.base_tex { p.set("baseColorTexture", self.tex(t)); }
        if m.metallic != 1.0 { p.set("metallicFactor", m.metallic); }
        if m.rough != 1.0 { p.set("roughnessFactor", m.rough); }
        if let Some(t) = &m.mr_tex { p.set("metallicRoughnessTexture", self.tex(t)); }
        j.set("pbrMetallicRoughness", p);
        for (key, t, k, v) in [("normalTexture", &m.normal_tex, "scale", m.normal_scale), ("occlusionTexture", &m.occlusion_tex, "strength", m.occlusion), ("emissiveTexture", &m.emissive_tex, "", 1.0)] {
            let Some(t) = t else { continue };
            let mut t = self.tex(t);
            if v != 1.0 { t.set(k, v); }
            j.set(key, t);
        }
        // the factor stops at 1: what is above goes into the strength
        let peak = m.emissive.iter().fold(1.0f32, |a, &b| a.max(b));
        let glow = m.emissive_strength * peak;
        if m.emissive != [0.0; 3] { j.set("emissiveFactor", m.emissive.map(|v| v / peak).to_vec()); }
        match m.alpha { Alpha::Opaque => {} Alpha::Mask(c) => { j.set("alphaMode", "MASK"); j.set("alphaCutoff", c); } Alpha::Blend => j.set("alphaMode", "BLEND") }
        if m.double_sided { j.set("doubleSided", true); }
        let mut e = m.ext.clone();
        if !matches!(e, Json::Obj(_)) { bail!("ext must be an object of extensions"); }
        ext_textures(&mut e, &mut |t| {
            let image = t.get("image").and_then(Json::idx).filter(|i| *i < self.s.images.len());
            let Some(image) = image else { bail!("a texture in ext needs \"image\", an index into the scene's images") };
            let mut k = Sampler::default();
            if let Some(v) = t.get("sampler") {
                let v: Vec<u32> = v.arr().iter().filter_map(|v| v.idx().map(|v| v as u32)).collect();
                let [mag, min, a, b] = v[..] else { bail!("sampler in ext must be [mag, min, wrapS, wrapT]") };
                k = Sampler { mag, min, wrap: [a, b] };
            }
            if let Json::Obj(o) = t { o.retain(|(k, _)| k != "image" && k != "sampler"); }
            t.set("index", self.id(image, k));
            Ok(true)
        })?;
        if glow != 1.0 { e.set("KHR_materials_emissive_strength", Json::obj([("emissiveStrength", glow.into())])); }
        if !e.items().is_empty() { j.set("extensions", e); }
        put_extras(&mut j, &m.extras, o);
        Ok(j)
    }
}
