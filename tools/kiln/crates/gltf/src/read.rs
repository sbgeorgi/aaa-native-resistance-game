//! GLB / .gltf to `Scene`. Every index, offset and count in the file is checked before it is used.
use crate::*;
use base::{bail, par, Dom, Error, Res, v3};
use std::borrow::Cow;
use std::sync::atomic::{AtomicUsize, Ordering::Relaxed};

/// most a file may decode to: a few bytes of JSON can ask for any amount of zeros
const MAX_DECODED: usize = 1 << 30;
const READABLE: [&str; 11] = [
    "EXT_meshopt_compression", "KHR_meshopt_compression", "KHR_mesh_quantization", "KHR_texture_transform", "EXT_texture_webp", "EXT_texture_avif",
    "KHR_texture_basisu", "KHR_materials_emissive_strength", "KHR_lights_punctual", "KHR_animation_pointer", "KHR_node_visibility",
];

/// Reads a .glb, or a .gltf whose buffers and images are data URIs.
pub fn read(file: &[u8]) -> Res<Scene> {
    read_with(file, &mut |uri| bail!("the file refers to a side file {uri:?}: use read_with and load it next to the .gltf"))
}

/// Like `read`; `load` gets each relative URI (percent-decoded) and returns that file's bytes.
pub fn read_with(file: &[u8], load: &mut dyn FnMut(&str) -> Res<Vec<u8>>) -> Res<Scene> {
    let (text, bin) = chunks(file)?;
    let j = Json::parse(std::str::from_utf8(text).map_err(|_| Error("the glTF JSON is not UTF-8".into()))?.trim_start_matches('\u{feff}'))?;
    if j.get("asset").and_then(|a| a.get("version")).and_then(Json::str).map_or(true, |v| !v.starts_with("2.")) {
        bail!("not glTF 2: asset.version is {:?}", j.get("asset").and_then(|a| a.get("version")));
    }
    for e in list(&j, "extensionsRequired") {
        let e = e.str().unwrap_or("?");
        if !READABLE.contains(&e) && !e.starts_with("KHR_materials_") {
            bail!("the file requires the extension {e}, which kiln cannot decode: re-export without it");
        }
    }
    let mut rd = Rd { j: &j, bufs: vec![], views: vec![], spent: AtomicUsize::new(0) };
    for (i, b) in list(&j, "buffers").iter().enumerate() {
        let want = uint(b, "byteLength", None)?;
        let data: Cow<[u8]> = match b.get("uri").and_then(Json::str) {
            Some(u) => Cow::Owned(uri(u, load)?.0),
            None if i == 0 && !bin.is_empty() => Cow::Borrowed(bin),
            None => { rd.bufs.push(Cow::Borrowed(&[])); continue; } // a meshopt fallback; any view that reads it is out of range
        };
        if data.len() < want { bail!("buffer {i} has {} bytes, the JSON says {want}: the file is cut short", data.len()); }
        rd.bufs.push(data);
    }
    rd.decompress()?;
    rd.scene(load)
}

/// JSON text and BIN chunk
fn chunks(f: &[u8]) -> Res<(&[u8], &[u8])> {
    if !f.starts_with(b"glTF") {
        if f.iter().find(|c| !c.is_ascii_whitespace() && !b"\xef\xbb\xbf".contains(c)) == Some(&b'{') { return Ok((f, &[])); }
        bail!("neither a GLB (no glTF magic) nor glTF JSON");
    }
    let u = |at: usize| f.get(at..at + 4).map(|b| u32::from_le_bytes(b.try_into().unwrap()) as usize).ok_or_else(|| Error("the GLB header is cut short".into()));
    if u(4)? != 2 { bail!("GLB container version {}, only 2 is supported", u(4)?); }
    let len = u(8)?;
    if len > f.len() { bail!("the GLB header says {len} bytes, the file has {}: it is cut short", f.len()); }
    let (mut at, mut text, mut bin) = (12, None, &f[..0]);
    while at + 8 <= len {
        let (n, kind) = (u(at)?, u(at + 4)?);
        let Some(body) = f[..len].get(at + 8..at + 8 + n) else { bail!("a GLB chunk of {n} bytes at offset {at} runs past the end of the file") };
        match (kind, text) {
            (0x4e4f534a, None) => text = Some(body),
            (0x004e4942, Some(_)) if bin.is_empty() => bin = body,
            _ => {}
        }
        at += 8 + n.next_multiple_of(4);
    }
    text.map(|t| (t, bin)).ok_or_else(|| Error("the GLB has no JSON chunk".into()))
}

/// bytes and mime ("" when the URI does not say)
fn uri(u: &str, load: &mut dyn FnMut(&str) -> Res<Vec<u8>>) -> Res<(Vec<u8>, String)> {
    let plain = |s: &str| {
        let (b, mut o, mut i) = (s.as_bytes(), Vec::with_capacity(s.len()), 0);
        while i < b.len() {
            let hex = if b[i] == b'%' { s.get(i + 1..i + 3).and_then(|h| u8::from_str_radix(h, 16).ok()) } else { None };
            o.push(hex.unwrap_or(b[i]));
            i += if hex.is_some() { 3 } else { 1 };
        }
        o
    };
    let Some(d) = u.strip_prefix("data:") else {
        if u.contains("://") { bail!("the file links to {u}: kiln does not fetch from the network"); }
        let name = String::from_utf8(plain(u)).map_err(|_| Error(format!("bad URI {u:?}")))?;
        // a downloaded file must not open others, or a share on another machine
        let mut depth = 0;
        let below = !name.contains(':') && !name.starts_with(['/', '\\']) && name.split(['/', '\\']).all(|p| { depth += match p { ".." => -1, "" | "." => 0, _ => 1 }; depth >= 0 });
        if !below { bail!("the side file {name:?} is not in the folder of the .gltf or below it"); }
        return Ok((load(&name).map_err(|e| Error(format!("{name}: {e}")))?, String::new()));
    };
    let Some((head, body)) = d.split_once(',') else { bail!("a data URI has no comma") };
    let mime = head.split(';').next().unwrap_or("").to_string();
    if !head.ends_with(";base64") { return Ok((plain(body), mime)); }
    let (mut o, mut acc, mut bits) = (Vec::with_capacity(body.len() / 4 * 3), 0u32, 0);
    for c in plain(body) {
        let v = match c { b'A'..=b'Z' => c - b'A', b'a'..=b'z' => c - b'a' + 26, b'0'..=b'9' => c - b'0' + 52, b'+' | b'-' => 62, b'/' | b'_' => 63, b'=' => break,
            c if c.is_ascii_whitespace() => continue, _ => bail!("a data URI has a byte {c:#x} that is not base64") };
        acc = acc << 6 | v as u32;
        bits += 6;
        if bits >= 8 { bits -= 8; o.push((acc >> bits) as u8); }
    }
    Ok((o, mime))
}

fn list<'a>(j: &'a Json, k: &str) -> &'a [Json] { j.get(k).map_or(&[], Json::arr) }
fn uint(j: &Json, k: &str, default: Option<usize>) -> Res<usize> {
    match (j.get(k), default) {
        (Some(v), _) => v.idx().ok_or_else(|| Error(format!("{k} must be a whole number, got {}", v.dump()))),
        (None, Some(d)) => Ok(d),
        (None, None) => bail!("{k} is missing"),
    }
}
fn maybe(j: &Json, k: &str) -> Res<Option<usize>> { if j.get(k).is_some() { uint(j, k, None).map(Some) } else { Ok(None) } }
/// an index that must be below n
fn index(j: &Json, k: &str, n: usize) -> Res<Option<usize>> {
    match maybe(j, k)? { Some(i) if i >= n => bail!("{k} {i} does not exist: the file has {n}"), i => Ok(i) }
}
fn float(j: &Json, k: &str, d: f32) -> f32 { j.get(k).and_then(Json::num).map_or(d, |v| v as f32) }
fn floats<const N: usize>(j: &Json, k: &str, d: [f32; N]) -> Res<[f32; N]> {
    let Some(v) = j.get(k) else { return Ok(d) };
    let v: Vec<f32> = v.arr().iter().filter_map(Json::num).map(|v| v as f32).collect();
    v.try_into().map_err(|v: Vec<f32>| Error(format!("{k} needs {N} numbers, got {}", v.len())))
}
fn text(j: &Json, k: &str) -> String { j.get(k).and_then(Json::str).unwrap_or("").into() }
fn weights(j: &Json) -> Vec<f32> { list(j, "weights").iter().map(|w| w.num().unwrap_or(0.0) as f32).collect() }
fn extras(j: &Json) -> Json { j.get("extras").cloned().unwrap_or(Json::Null) }
fn ext<'a>(j: &'a Json, name: &str) -> Option<&'a Json> { j.get("extensions")?.get(name) }
/// names the object an error happened in
fn at<T>(r: Res<T>, what: &str, i: usize) -> Res<T> { r.map_err(|e| Error(format!("{what} {i}: {e}"))) }

/// "TEXCOORD_1" to "uv1"; other names stay
pub(crate) const SETS: [(&str, &str); 4] = [("TEXCOORD_", "uv"), ("COLOR_", "color"), ("JOINTS_", "joints"), ("WEIGHTS_", "weights")];
fn attr_name(g: &str) -> String {
    match g { "NORMAL" => return "normal".into(), "TANGENT" => return "tangent".into(), _ => {} }
    for (a, b) in SETS {
        if let Some(k) = g.strip_prefix(a) { if let Ok(k) = k.parse::<u32>() { return if k == 0 { b.into() } else { format!("{b}{k}") }; } }
    }
    own_name(g)
}
/// how the file spells an attribute glTF does not know; never a name kiln gives a meaning to
pub(crate) fn own_name(a: &str) -> String { if a.starts_with('_') { a.into() } else { format!("_{}", a.to_uppercase()) } }

struct Rd<'a> {
    j: &'a Json,
    bufs: Vec<Cow<'a, [u8]>>,
    /// per bufferView: decompressed bytes, for compressed ones
    views: Vec<Option<Vec<u8>>>,
    spent: AtomicUsize,
}

/// where an accessor's values are
struct Lay<'a> { data: &'a [u8], off: usize, stride: usize, count: usize, comp: usize, offs: &'a [usize] }

impl<'a> Rd<'a> {
    fn item(&self, table: &str, i: usize) -> Res<&'a Json> {
        list(self.j, table).get(i).ok_or_else(|| Error(format!("{table}[{i}] does not exist")))
    }
    fn spend(&self, count: usize, size: usize) -> Res<()> {
        let n = count.checked_mul(size).filter(|n| *n <= MAX_DECODED);
        if n.map_or(true, |n| self.spent.fetch_add(n, Relaxed) + n > MAX_DECODED) { bail!("the file decodes to more than 1 GiB: it is damaged or must be split"); }
        Ok(())
    }
    fn slice(&self, v: &Json) -> Res<&[u8]> {
        let (b, off, len) = (uint(v, "buffer", None)?, uint(v, "byteOffset", Some(0))?, uint(v, "byteLength", None)?);
        let Some(buf) = self.bufs.get(b) else { bail!("buffer {b} does not exist") };
        buf.get(off..off + len).ok_or_else(|| Error(format!("bytes {off}..{} are outside buffer {b}, which has {}", off + len, buf.len())))
    }
    fn view(&self, i: usize) -> Res<&[u8]> {
        match self.views.get(i) { Some(Some(d)) => Ok(d), _ => at(self.item("bufferViews", i).and_then(|v| self.slice(v)), "bufferView", i) }
    }
    fn decompress(&mut self) -> Res<()> {
        let vs = list(self.j, "bufferViews");
        let one = |i: usize| -> Res<Option<Vec<u8>>> {
            let Some(e) = ext(&vs[i], "EXT_meshopt_compression").or_else(|| ext(&vs[i], "KHR_meshopt_compression")) else { return Ok(None) };
            let (src, stride, count) = (self.slice(e)?, uint(e, "byteStride", None)?, uint(e, "count", None)?);
            self.spend(count, stride)?;
            let pack = |v: Vec<u32>| -> Res<Vec<u8>> {
                match stride {
                    2 => Ok(v.iter().flat_map(|&i| (i as u16).to_le_bytes()).collect()),
                    4 => Ok(v.iter().flat_map(|&i| i.to_le_bytes()).collect()),
                    s => bail!("meshopt index stride {s}, must be 2 or 4"),
                }
            };
            let mut d = match e.get("mode").and_then(Json::str) {
                Some("ATTRIBUTES") => meshopt::decode_vertex(src, count, stride)?,
                Some("TRIANGLES") => pack(meshopt::decode_index(src, count)?)?,
                Some("INDICES") => pack(meshopt::decode_index_sequence(src, count)?)?,
                m => bail!("unknown meshopt mode {m:?}"),
            };
            match e.get("filter").and_then(Json::str).unwrap_or("NONE") {
                "NONE" => {}
                "OCTAHEDRAL" => meshopt::decode_filter_oct(&mut d, stride)?,
                "QUATERNION" if stride == 8 => meshopt::decode_filter_quat(&mut d)?,
                "EXPONENTIAL" => meshopt::decode_filter_exp(&mut d)?,
                f => bail!("meshopt filter {f} with stride {stride} is not supported"),
            }
            Ok(Some(d))
        };
        let out = par::map(vs.len(), one);
        self.views = out.into_iter().enumerate().map(|(i, r)| at(r, "bufferView", i)).collect::<Res<_>>()?;
        Ok(())
    }

    /// values of accessor i, normalised integers as -1..1 or 0..1, and the floats per element
    fn floats(&self, i: usize) -> Res<(Vec<f32>, usize)> {
        let norm = self.item("accessors", i)?.get("normalized").and_then(Json::bool).unwrap_or(false);
        at(self.accessor(i, |l| {
            let k = |m: f32| if norm { m } else { 1.0 }; // divided, not multiplied by 1/m: exact as the spec has it
            Ok(match l.comp {
                5120 => { let k = k(127.0); gather(l, move |b| (b[0] as i8 as f32 / k).max(if norm { -1.0 } else { f32::MIN })) }
                5121 => { let k = k(255.0); gather(l, move |b| b[0] as f32 / k) }
                5122 => { let k = k(32767.0); gather(l, move |b| (i16::from_le_bytes([b[0], b[1]]) as f32 / k).max(if norm { -1.0 } else { f32::MIN })) }
                5123 => { let k = k(65535.0); gather(l, move |b| u16::from_le_bytes([b[0], b[1]]) as f32 / k) }
                5125 => { let k = k(4294967295.0); gather(l, move |b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]) as f32 / k) }
                _ => gather(l, |b| f32::from_le_bytes([b[0], b[1], b[2], b[3]])),
            })
        }), "accessor", i)
    }
    fn uints(&self, i: usize) -> Res<Vec<u32>> {
        let (v, n) = at(self.accessor(i, |l| Ok(match l.comp {
            5121 => gather(l, |b| b[0] as u32),
            5123 => gather(l, |b| u16::from_le_bytes([b[0], b[1]]) as u32),
            5125 => gather(l, |b| u32::from_le_bytes([b[0], b[1], b[2], b[3]])),
            c => bail!("indices need an unsigned component type, got {c}"),
        })), "accessor", i)?;
        if n != 1 { bail!("accessor {i}: indices must be SCALAR"); }
        Ok(v)
    }
    fn accessor<T: Copy + Default>(&self, i: usize, get: impl Fn(&Lay) -> Res<Vec<T>>) -> Res<(Vec<T>, usize)> {
        let a = self.item("accessors", i)?;
        let (count, comp) = (uint(a, "count", None)?, uint(a, "componentType", None)?);
        let size = comp_size(comp)?;
        let kind = a.get("type").and_then(Json::str).unwrap_or("");
        let (cols, rows) = match kind {
            "SCALAR" => (1, 1), "VEC2" => (1, 2), "VEC3" => (1, 3), "VEC4" => (1, 4), "MAT2" => (2, 2), "MAT3" => (3, 3), "MAT4" => (4, 4),
            k => bail!("unknown type {k:?}"),
        };
        // matrix columns start on 4 bytes
        let col = if cols > 1 { (rows * size).next_multiple_of(4) } else { rows * size };
        let offs: Vec<usize> = (0..cols * rows).map(|k| k / rows * col + k % rows * size).collect();
        self.spend(count, offs.len() * 4)?;
        let lay = |view: usize, off: usize, count: usize, comp: usize, offs: &[usize], elem: usize, strided: bool| -> Res<Vec<T>> {
            let data = self.view(view)?;
            let stride = match maybe(self.item("bufferViews", view)?, "byteStride")? {
                // a stride shorter than its element would let any count fit a few bytes
                Some(s) if strided && (s < elem || !(4..=252).contains(&s)) => bail!("bufferView {view}: byteStride {s} does not hold an element of {elem} bytes; glTF allows 4 to 252"),
                Some(s) if strided => s,
                _ => elem,
            };
            let end = count.checked_sub(1).map_or(Some(0), |c| c.checked_mul(stride)?.checked_add(elem)?.checked_add(off));
            if end.map_or(true, |e| e > data.len()) { bail!("{count} elements of {stride} bytes from offset {off} do not fit bufferView {view}, which has {}", data.len()); }
            get(&Lay { data, off, stride, count, comp, offs })
        };
        let elem = cols * col;
        let sparse = a.get("sparse");
        let mut out = match maybe(a, "bufferView")? {
            Some(v) => lay(v, uint(a, "byteOffset", Some(0))?, count, comp, &offs, elem, true)?,
            None => {
                // no bytes in the file vouch for this count: charge more, so a damaged one is refused before it takes the memory.
                // Sparse data over no view is how shape keys are stored: that pays its real size only
                if sparse.is_none() { self.spend(count, offs.len() * 4 * 15)?; }
                vec![T::default(); count * offs.len()]
            }
        };
        if let Some(s) = sparse {
            let (Some(ix), Some(vals)) = (s.get("indices"), s.get("values")) else { bail!("sparse needs indices and values") };
            let (n, c) = (uint(s, "count", None)?, uint(ix, "componentType", None)?);
            if n > count { bail!("sparse count {n} is more than the accessor's {count}"); }
            // the closure reads any component type, but only integers index: read those as bytes here
            let (iv, io, is) = (self.view(uint(ix, "bufferView", None)?)?, uint(ix, "byteOffset", Some(0))?, comp_size(c)?);
            let Some(ib) = iv.get(io..io + n * is) else { bail!("sparse indices run past their bufferView") };
            if ![5121, 5123, 5125].contains(&c) { bail!("sparse indices need an unsigned component type, got {c}"); }
            let v = lay(uint(vals, "bufferView", None)?, uint(vals, "byteOffset", Some(0))?, n, comp, &offs, elem, false)?;
            for (k, b) in ib.chunks_exact(is).enumerate() {
                let at = b.iter().rev().fold(0usize, |a, &b| a << 8 | b as usize);
                if at >= count { bail!("sparse index {at} is past the accessor's {count} elements"); }
                out[at * offs.len()..][..offs.len()].copy_from_slice(&v[k * offs.len()..][..offs.len()]);
            }
        }
        Ok((out, offs.len()))
    }

    fn scene(&self, load: &mut dyn FnMut(&str) -> Res<Vec<u8>>) -> Res<Scene> {
        let j = self.j;
        let mut s = Scene { copyright: j.get("asset").map(|a| text(a, "copyright")).unwrap_or_default(), ..Scene::default() };
        if !list(j, "cameras").is_empty() { s.notes.push(format!("{} cameras dropped", list(j, "cameras").len())); }
        for (k, _) in j.get("extensions").map_or(&[][..], Json::items) { s.notes.push(format!("extension {k} dropped")); }
        if j.get("extras").is_some() { s.notes.push("extras of the file dropped (those of its scene are kept)".into()); }
        for table in ["accessors", "animations", "bufferViews", "buffers", "images", "meshes", "samplers", "scenes", "skins", "textures"] {
            let mut gone: Vec<&str> = vec![];
            for o in list(j, table) {
                gone.extend(o.get("extensions").map_or(&[][..], Json::items).iter().map(|e| e.0.as_str()).filter(|e| !READABLE.contains(e)));
                if o.get("extras").is_some() && !["animations", "meshes", "scenes"].contains(&table) { gone.push("extras"); }
            }
            gone.sort();
            gone.dedup();
            if !gone.is_empty() { s.notes.push(format!("{table}: {} dropped", gone.join(", "))); }
        }

        for (i, m) in list(j, "images").iter().enumerate() {
            let mut img = Img { name: text(m, "name"), mime: text(m, "mimeType"), bytes: vec![] };
            if let Some(u) = m.get("uri").and_then(Json::str) {
                let (b, mime) = at(uri(u, load), "image", i)?;
                if img.mime.is_empty() { img.mime = mime; }
                if img.name.is_empty() && !u.starts_with("data:") { img.name = u.rsplit('/').next().unwrap_or(u).split('.').next().unwrap_or("").into(); }
                img.bytes = b;
            } else {
                let b = at(uint(m, "bufferView", None).and_then(|v| self.view(v)), "image", i)?;
                self.spend(b.len(), 1)?;
                img.bytes = b.to_vec();
            }
            // the bytes know better than the label
            if let Some(k) = sniff(&img.bytes) { img.mime = k.into(); }
            s.images.push(img);
        }
        for (i, m) in list(j, "materials").iter().enumerate() { s.materials.push(at(self.material(m, &mut s.notes), "material", i)?); }

        let ms = list(j, "meshes");
        for (i, r) in par::map(ms.len(), |i| self.geo(&ms[i])).into_iter().enumerate() {
            let (g, notes) = at(r, "mesh", i)?;
            s.notes.extend(notes.into_iter().map(|n| format!("mesh {i} {:?}: {n}", g.name)));
            s.meshes.push(g);
        }

        let ns = list(j, "nodes");
        for (i, n) in ns.iter().enumerate() {
            let mut o = Node { name: text(n, "name"), mesh: index(n, "mesh", ms.len())?, skin: index(n, "skin", list(j, "skins").len())?, extras: extras(n), ..Node::default() };
            if o.mesh.is_none() { o.skin = None; }
            o.weights = weights(n);
            if let Some(m) = o.mesh.filter(|_| !o.weights.is_empty()) {
                let want = s.meshes[m].prims.first().map_or(0, |p| edit::morphs(&p.mesh));
                if o.weights.len() != want {
                    s.notes.push(format!("node {i} {:?}: its {} morph weights do not fit the {want} targets of its mesh, dropped", o.name, o.weights.len()));
                    o.weights.clear();
                }
            }
            if n.get("matrix").is_some() {
                let m = floats::<16>(n, "matrix", [0.0; 16])?;
                let m = M4(std::array::from_fn(|c| std::array::from_fn(|r| m[c * 4 + r])));
                (o.t, o.r, o.s) = edit::decompose(&m);
                if !edit::near(&o.local(), &m) { s.notes.push(format!("node {i} {:?}: its matrix has shear, which translation, rotation and scale cannot hold", o.name)); }
            } else {
                o.t = floats(n, "translation", [0.0; 3])?.into();
                let q = floats(n, "rotation", [0.0, 0.0, 0.0, 1.0])?;
                o.r = Quat { x: q[0], y: q[1], z: q[2], w: q[3] };
                o.s = floats(n, "scale", [1.0; 3])?.into();
            }
            for (k, _) in n.get("extensions").map_or(&[][..], Json::items) { s.notes.push(format!("node {i} {:?}: extension {k} dropped", o.name)); }
            s.nodes.push(o);
        }
        for (i, n) in ns.iter().enumerate() {
            for c in list(n, "children") {
                let Some(c) = c.idx().filter(|&c| c < ns.len()) else { bail!("node {i} has a child {} that does not exist", c.dump()) };
                if let Some(p) = s.nodes[c].parent.replace(i) { bail!("node {c} is a child of both node {p} and node {i}"); }
            }
        }
        for (i, k) in list(j, "skins").iter().enumerate() {
            let joints = list(k, "joints").iter().map(|v| v.idx().ok_or_else(|| Error(format!("skin {i}: bad joint {}", v.dump())))).collect::<Res<Vec<_>>>()?;
            let ibm = match maybe(k, "inverseBindMatrices")? {
                Some(a) => match self.floats(a)? {
                    (v, 16) => v.chunks_exact(16).map(|m| M4(std::array::from_fn(|c| std::array::from_fn(|r| m[c * 4 + r])))).take(joints.len()).collect(),
                    _ => bail!("skin {i}: inverse bind matrices must be MAT4"),
                },
                None => vec![],
            };
            s.skins.push(Skin { name: text(k, "name"), joints, ibm, skeleton: index(k, "skeleton", ns.len())? });
        }
        // quantised positions of a skinned mesh are folded into its inverse binds: take that out, so vertices and bones share one space
        let packed = |m: usize| list(&ms[m], "primitives").iter().any(|p| {
            let a = p.get("attributes").and_then(|a| a.get("POSITION")).and_then(Json::idx).and_then(|a| list(j, "accessors").get(a));
            a.and_then(|a| a.get("componentType")).and_then(Json::idx).is_some_and(|c| c != 5126)
        });
        let mut folded: Vec<usize> = s.nodes.iter().filter(|n| n.mesh.is_some_and(packed)).filter_map(|n| n.skin).collect();
        folded.sort_unstable();
        folded.dedup();
        for k in folded { if let Err(e) = s.bake_bind(k, &[]) { s.notes.push(format!("skin {k}: positions stay in their packed units: {}", e.0)); } }
        for (i, a) in list(j, "animations").iter().enumerate() {
            let mut c = Clip { name: text(a, "name"), channels: vec![], extras: extras(a) };
            for ch in list(a, "channels") {
                let Some(ch) = at(self.channel(a, ch, i, &mut s.notes), "animation", i)? else { continue };
                // points and lines are dropped with their targets, so their weight tracks have nothing left to drive
                if ch.path == Path::Weights && s.nodes[ch.node].mesh.and_then(|m| s.meshes[m].prims.first()).map_or(0, |p| edit::morphs(&p.mesh)) == 0 {
                    s.notes.push(format!("animation {i}: weights channel of node {} dropped, it has no mesh with morph targets", ch.node));
                    continue;
                }
                c.channels.push(ch);
            }
            if c.channels.is_empty() { s.notes.push(format!("animation {i} {:?} has no usable channels, dropped", c.name)); } else { s.clips.push(c); }
        }
        s.check()?;
        let scenes = list(j, "scenes");
        if let Some(d) = scenes.get(uint(j, "scene", Some(0))?) {
            (s.name, s.extras) = (text(d, "name"), extras(d));
            let shown: Vec<usize> = list(d, "nodes").iter().filter_map(Json::idx).collect();
            let gone: Vec<usize> = (0..s.nodes.len()).filter(|i| s.nodes[*i].parent.is_none() && !shown.contains(i)).collect();
            if !gone.is_empty() {
                let n = s.nodes.len();
                match s.remove_nodes(&gone) {
                    Ok(()) => s.notes.push(format!("{} nodes outside the default scene dropped", n - s.nodes.len())),
                    Err(e) => s.notes.push(format!("nodes outside the default scene kept as roots: {e}")),
                }
            }
        }
        Ok(s)
    }

    fn channel(&self, a: &Json, ch: &Json, clip: usize, notes: &mut Vec<String>) -> Res<Option<Channel>> {
        let t = ch.get("target").unwrap_or(&Json::Null);
        let path = match t.get("path").and_then(Json::str) {
            Some("translation") => Path::T, Some("rotation") => Path::R, Some("scale") => Path::S, Some("weights") => Path::Weights,
            p => { notes.push(format!("animation {clip}: a channel on {p:?} dropped")); return Ok(None); }
        };
        let Some(node) = index(t, "node", list(self.j, "nodes").len())? else { return Ok(None) }; // the spec says ignore it
        let Some(k) = list(a, "samplers").get(uint(ch, "sampler", None)?) else { bail!("a channel uses a sampler that does not exist") };
        let interp = match k.get("interpolation").and_then(Json::str).unwrap_or("LINEAR") {
            "LINEAR" => Interp::Linear, "STEP" => Interp::Step, "CUBICSPLINE" => Interp::Cubic, i => bail!("unknown interpolation {i}"),
        };
        let ((times, n), (values, m)) = (self.floats(uint(k, "input", None)?)?, self.floats(uint(k, "output", None)?)?);
        if n != 1 || m != path.width().unwrap_or(1) { bail!("a {} channel has the wrong accessor type", path.gltf()); }
        Ok(Some(Channel { node, path, interp, times, values }))
    }

    fn geo(&self, m: &Json) -> Res<(Geo, Vec<String>)> {
        let mut notes = vec![];
        let mut g = Geo { name: text(m, "name"), extras: extras(m), ..Geo::default() };
        g.weights = weights(m);
        for (i, p) in list(m, "primitives").iter().enumerate() {
            let mode = uint(p, "mode", Some(4))?;
            let attrs = p.get("attributes").map_or(&[][..], Json::items);
            let pos = attrs.iter().find(|a| a.0 == "POSITION").map(|a| a.1.idx());
            let Some(pos) = pos.filter(|_| (4..=6).contains(&mode)) else {
                notes.push(format!("primitive {i} dropped: {}", if mode < 4 { "points and lines are not kept" } else { "it has no positions" }));
                continue;
            };
            let (v, n) = self.floats(pos.ok_or_else(|| Error("a bad POSITION index".into()))?)?;
            if n != 3 { bail!("primitive {i}: POSITION must be VEC3"); }
            let mut mesh = Mesh { pos: v.chunks_exact(3).map(|p| v3(p[0], p[1], p[2])).collect(), ..Mesh::default() };
            drop(v);
            let ix = match maybe(p, "indices")? { Some(a) => self.uints(a)?, None => (0..mesh.pos.len() as u32).collect() };
            mesh.tri = match mode {
                4 if ix.len() % 3 != 0 => bail!("primitive {i}: {} indices are not whole triangles", ix.len()),
                4 => ix.chunks_exact(3).map(|t| [t[0], t[1], t[2]]).collect(),
                5 => ix.windows(3).enumerate().map(|(k, t)| if k % 2 == 0 { [t[0], t[1], t[2]] } else { [t[0], t[2], t[1]] }).collect(),
                _ => (2..ix.len()).map(|k| [ix[0], ix[k - 1], ix[k]]).collect(),
            };
            for (name, a) in attrs.iter().filter(|a| a.0 != "POSITION") { self.attr(&mut mesh, attr_name(name), a)?; }
            for (k, t) in list(p, "targets").iter().enumerate() {
                for (name, a) in t.items() {
                    let Some(m) = edit::MORPH.iter().find(|m| m.1 == name) else { notes.push(format!("primitive {i} morph target {k}: {name} dropped")); continue };
                    self.attr(&mut mesh, format!("morph{k}.{}", m.0), a)?;
                }
                // targets are counted by name, so one that moves nothing still needs an entry
                if !edit::MORPH.iter().any(|m| t.get(m.1).is_some()) {
                    self.spend(mesh.pos.len(), 12)?;
                    mesh.set(&format!("morph{k}.pos"), Dom::Vert, 3, vec![0.0; mesh.pos.len() * 3]);
                }
            }
            at(mesh.check(), "primitive", i)?;
            edit::drop_unused_verts(&mut mesh); // primitives often share one big vertex buffer
            edit::clear_idle_joints(&mut mesh);
            for (k, _) in p.get("extensions").map_or(&[][..], Json::items) { notes.push(format!("primitive {i}: extension {k} dropped")); }
            if p.get("extras").is_some() { notes.push(format!("primitive {i}: extras dropped")); }
            g.prims.push(Prim { mesh, material: index(p, "material", list(self.j, "materials").len())? });
        }
        Ok((g, notes))
    }
    fn attr(&self, mesh: &mut Mesh, name: String, a: &Json) -> Res<()> {
        let Some(a) = a.idx() else { bail!("attribute {name} has a bad accessor index") };
        let (mut data, n) = self.floats(a)?;
        if data.len() != mesh.pos.len() * n { bail!("attribute {name} has {} elements for {} vertices", data.len() / n, mesh.pos.len()); }
        let need: &[usize] = match name.trim_end_matches(|c: char| c.is_ascii_digit()) { "uv" => &[2], "normal" => &[3], "tangent" | "joints" | "weights" => &[4], "color" => &[3, 4], _ => &[] };
        if !need.is_empty() && !need.contains(&n) { bail!("attribute {name} has {n} values a vertex, needs {need:?}"); }
        if name.starts_with("uv") { data.chunks_exact_mut(2).for_each(|t| t[1] = 1.0 - t[1]); }
        mesh.set(&name, Dom::Vert, n, data);
        Ok(())
    }

    /// image and sampler of a texture; None when it has no image
    fn texture(&self, i: usize) -> Res<Option<(usize, Sampler)>> {
        let t = self.item("textures", i)?;
        let images = list(self.j, "images").len();
        // webp is taken over a plain copy, a plain copy over avif (the pictures cannot decode it); ktx2 only when nothing else is there
        let from = |e: &str| ext(t, e).map_or(Ok(None), |e| index(e, "source", images));
        let mut src = from("EXT_texture_webp")?;
        if src.is_none() { src = index(t, "source", images)?; }
        if src.is_none() { src = from("EXT_texture_avif")?; }
        let Some(image) = (if src.is_some() { src } else { from("KHR_texture_basisu")? }) else { return Ok(None) };
        let mut k = Sampler::default();
        if let Some(s) = maybe(t, "sampler")? {
            let s = self.item("samplers", s)?;
            let g = |n: &str, d: u32| uint(s, n, Some(d as usize)).map(|v| v as u32);
            k = Sampler { mag: g("magFilter", k.mag)?, min: g("minFilter", k.min)?, wrap: [g("wrapS", k.wrap[0])?, g("wrapT", k.wrap[1])?] };
        }
        Ok(Some((image, k)))
    }
    fn tex(&self, owner: &Json, k: &str, notes: &mut Vec<String>) -> Res<Option<Tex>> {
        let Some(i) = owner.get(k) else { return Ok(None) };
        let Some((image, sampler)) = self.texture(uint(i, "index", None)?)? else { notes.push(format!("{k} has no image, dropped")); return Ok(None) };
        for (e, _) in i.get("extensions").map_or(&[][..], Json::items).iter().filter(|e| e.0 != "KHR_texture_transform") { notes.push(format!("{k}: extension {e} dropped")); }
        let mut t = Tex { image, sampler, uv: uint(i, "texCoord", Some(0))? as u32, xform: None };
        if let Some(x) = ext(i, "KHR_texture_transform") {
            t.uv = uint(x, "texCoord", Some(t.uv as usize))? as u32;
            t.xform = Some(TexXform { offset: floats(x, "offset", [0.0; 2])?, scale: floats(x, "scale", [1.0; 2])?, rot: float(x, "rotation", 0.0) });
        }
        Ok(Some(t))
    }
    fn material(&self, m: &Json, notes: &mut Vec<String>) -> Res<Material> {
        let none = Json::Null;
        let (p, d) = (m.get("pbrMetallicRoughness").unwrap_or(&none), Material::default());
        let of = |k: &str, f: &str| m.get(k).map_or(1.0, |t| float(t, f, 1.0));
        let mut o = Material {
            name: text(m, "name"),
            base: floats(p, "baseColorFactor", d.base)?, base_tex: self.tex(p, "baseColorTexture", notes)?,
            metallic: float(p, "metallicFactor", 1.0), rough: float(p, "roughnessFactor", 1.0), mr_tex: self.tex(p, "metallicRoughnessTexture", notes)?,
            normal_tex: self.tex(m, "normalTexture", notes)?, normal_scale: of("normalTexture", "scale"),
            occlusion_tex: self.tex(m, "occlusionTexture", notes)?, occlusion: of("occlusionTexture", "strength"),
            emissive: floats(m, "emissiveFactor", d.emissive)?, emissive_tex: self.tex(m, "emissiveTexture", notes)?,
            alpha: match m.get("alphaMode").and_then(Json::str).unwrap_or("OPAQUE") {
                "OPAQUE" => Alpha::Opaque, "MASK" => Alpha::Mask(float(m, "alphaCutoff", 0.5)), "BLEND" => Alpha::Blend, a => bail!("unknown alphaMode {a}"),
            },
            double_sided: m.get("doubleSided").and_then(Json::bool).unwrap_or(false),
            extras: extras(m),
            ..d
        };
        for (k, v) in m.get("extensions").map_or(&[][..], Json::items) {
            if k == "KHR_materials_emissive_strength" { o.emissive_strength = float(v, "emissiveStrength", 1.0); } else { o.ext.set(k, v.clone()); }
        }
        ext_textures(&mut o.ext, &mut |t| {
            let Some((image, s)) = self.texture(uint(t, "index", None)?)? else { return Ok(false) };
            if let Json::Obj(o) = t { o.retain(|(k, _)| k != "index"); }
            t.set("image", image);
            t.set("sampler", vec![s.mag, s.min, s.wrap[0], s.wrap[1]]);
            Ok(true)
        })?;
        Ok(o)
    }
}

fn comp_size(c: usize) -> Res<usize> { Ok(match c { 5120 | 5121 => 1, 5122 | 5123 => 2, 5125 | 5126 => 4, c => bail!("unknown componentType {c}") }) }

/// bounds were checked by the caller
fn gather<T: Copy + Default + Send>(l: &Lay, f: impl Fn(&[u8]) -> T + Sync) -> Vec<T> {
    const GRAIN: usize = 16384;
    let n = l.offs.len();
    let mut out = vec![T::default(); l.count * n];
    par::chunks(&mut out, GRAIN * n, |c, o| {
        for (e, o) in o.chunks_exact_mut(n).enumerate() {
            let b = &l.data[l.off + (c * GRAIN + e) * l.stride..];
            for (x, &k) in o.iter_mut().zip(l.offs) { *x = f(&b[k..]); }
        }
    });
    out
}
