//! Images as arrays (h x w x channels, row 0 at the top), tileable sets, trim sheets, atlases and sprites.
use crate::asset::{from_json, Material};
use crate::field::{above0, fin};
use crate::mesh::count;
use crate::scene::{dict, Glb};
use crate::table::{api, Entry};
use crate::{raise, state, State};
use base::{v3, Dom, Image, Json, Mesh, V3};
use nd::{Array, DType};
use pipe::{Asset, Kind, Low, Mat, Node, Part};
use script::{Exc, Res, Value, Vm};
use std::path::PathBuf;

pub(crate) const API: &[Entry] = api! {
    "image_load(path, linear=False)", "png, jpeg or webp as an array h x w x channels: uint8 as stored, or with linear=True float32 0..1 with the colours turned linear" => f |vm, [p, linear]| {
        let px = read(&state(vm), p.text("path")?)?;
        if !vm.truth(&linear)? { return array_of(&px); }
        let f = img::to_f32(&px, true);
        Ok(np::array_value(Array::from_vec(f.px, &[f.h, f.w, f.ch])?)) };
    "image_save(path, image, linear=False, quality=90, lossless=False)", "writes an array (uint8, or floats 0..1) as png, jpeg or webp by the file name. The path starts at the project folder and must lie inside the output folder ('build/icon.png', not 'icon.png'; with -o DIR or --draft it lands where the asset's files go, k.profile['out'] does not change); linear=True: the colours are linear and get turned to sRGB; returns the path" => f |vm, [p, i, linear, q, lossless]| {
        let p = p.text("path")?.to_string();
        let mut px = image_of(vm, &i, "image")?;
        if vm.truth(&linear)? {
            // from the floats themselves, so that dark values keep their steps
            let f = floats(vm, &i)?;
            px = img::to_u8(&f, true);
        }
        let q = above0(&q, "quality")?.min(100.0);
        let lower = p.to_ascii_lowercase();
        let bytes = if lower.ends_with(".png") { img::png_encode(&px) }
            else if lower.ends_with(".webp") { webp::encode(&px, &webp::Opts { quality: q, lossless: vm.truth(&lossless)?, ..Default::default() })? }
            else if lower.ends_with(".jpg") || lower.ends_with(".jpeg") { if px.ch == 2 || px.ch == 4 { raise!("ValueError", "jpeg has no alpha; save as png or webp, or drop the last channel"); } img::jpeg_encode(&px, q) }
            else { raise!("ValueError", "{p}: the name must end in .png, .webp, .jpg or .jpeg") };
        let at = target(&state(vm), &p)?;
        whole(&at, &bytes)?;
        Ok(Value::str(&at.to_string_lossy())) };
    "resize(image, width, height, filter='lanczos')", "an image array at another size, same dtype; filter: nearest, box, triangle, catmullrom, mitchell or lanczos" => f |vm, [i, w, h, filter]| {
        let px = image_of(vm, &i, "image")?;
        let (w, h) = (count(&w, "width", 1 << 14)?, count(&h, "height", 1 << 14)?);
        if w == 0 || h == 0 || w * h > 1 << 26 { raise!("ValueError", "width and height must be above 0 and give at most {} pixels, got {w} x {h}", 1 << 26); }
        let filter = match filter.text("filter")? { "nearest" => img::Filter::Nearest, "box" => img::Filter::Box, "triangle" => img::Filter::Triangle, "catmullrom" => img::Filter::CatmullRom, "mitchell" => img::Filter::Mitchell, "lanczos" => img::Filter::Lanczos3, o => raise!("ValueError", "unknown filter '{o}': nearest, box, triangle, catmullrom, mitchell or lanczos") };
        let float = i.as_host::<np::Nd>().is_some_and(|a| a.0.dtype().is_float());
        let src = if float { floats(vm, &i)? } else { img::to_f32(&px, false) };
        let out = img::resize(&src, w, h, filter);
        if float { Ok(np::array_value(Array::from_vec(out.px, &[h, w, out.ch])?)) } else { array_of(&img::to_u8(&out, false)) } };
    "tile(mat, size=1, px=512)", "bakes a k.Mat over size metres (or (w, h)) into a texture set that repeats without seams: {'base', 'normal', 'orm', 'emissive'} arrays, those the material has" => f |vm, [m, size, px]| {
        let Some(m) = m.as_host::<Material>() else { raise!("TypeError", "tile takes a k.Mat, not {}", m.type_name()) };
        let size = pair(vm, &size, "size")?;
        let part = plane(vec![m.0.clone()], 0.0, size);
        bake(vm, vec![Node::new("tile", part)], size, &px) };
    "trim(mats, px=1024, size=1, heights=None)", "bakes strips of materials, top to bottom, into one trim sheet that repeats along u; size: metres along u (the sheet is square); heights: share of each strip; returns the maps plus 'rects': {material name: (u0, v0, u1, v1)}" => f |vm, [mats, px, size, heights]| {
        let l = vm.collect(&mats)?;
        if l.is_empty() || l.len() > 64 { raise!("ValueError", "trim takes 1 to 64 materials, got {}", l.len()); }
        let size = above0(&size, "size")?;
        let shares = if heights.is_none() { vec![1.0; l.len()] } else { crate::field::numbers(vm, &heights, "heights")? };
        if shares.len() != l.len() || !shares.iter().all(|h| *h > 0.0 && h.is_finite()) { raise!("ValueError", "heights must be {} numbers above 0", l.len()); }
        let all: f32 = shares.iter().sum();
        let (mut top, mut nodes, mut rects) = (size, vec![], vec![]);
        for (i, (v, share)) in l.iter().zip(&shares).enumerate() {
            let Some(m) = v.as_host::<Material>() else { raise!("TypeError", "trim takes k.Mat values, not {}", v.type_name()) };
            let h = size * share / all;
            top -= h;
            nodes.push(Node::new(&format!("strip{i}"), plane(vec![m.0.clone()], top.max(0.0), [size, h])));
            let name = if rects.iter().any(|r: &(String, Value)| r.0 == m.0.name) { format!("{}{i}", m.0.name) } else { m.0.name.clone() };
            rects.push((name, crate::scene::nums(&[0.0, (top / size).max(0.0), 1.0, (top + h) / size])));
        }
        let maps = bake(vm, nodes, [size, size], &px)?;
        if let Value::Dict(d) = &maps { let mut r = script::Dict::default(); for (n, v) in rects { r.set_str(&n, v); } d.d.borrow_mut().set_str("rects", Value::dict(r)); }
        Ok(maps) };
    "atlas(images, px=1024, gap=2, trim=False)", "packs sprites ({name: array or path}, or a list) into one RGBA sheet of at most px a side; returns (array, {'w', 'h', 'frames': {name: {'rect', 'off', 'full'}}})" => f |vm, [images, px, gap, cut]| {
        let list: Vec<(String, Value)> = match &images {
            Value::Dict(d) => { let l: Vec<_> = d.d.borrow().iter().map(|(k, v)| (k.clone(), v.clone())).collect(); l.into_iter().map(|(k, v)| Ok((vm.str(&k)?, v))).collect::<Res<_>>()? }
            v => vm.collect(v)?.into_iter().enumerate().map(|(i, v)| (i.to_string(), v)).collect(),
        };
        let frames = list.into_iter().map(|(name, v)| Ok(pipe::Frame { image: rgba(image_of(vm, &v, &name)?), name })).collect::<Res<Vec<_>>>()?;
        let o = pipe::Sheet { max: count(&px, "px", 1 << 14)?, gap: count(&gap, "gap", 256)?, trim: vm.truth(&cut)?, pow2: true };
        let (image, about) = pipe::sheet(&frames, &o)?;
        let about = from_json(vm, &about)?;
        Ok(Value::tuple(vec![array_of(&image)?, about])) };
    "sprite(scene, px=256, yaw=35, pitch=20, look='studio')", "renders a scene from k.load as an RGBA picture on a clear background, seen from yaw, pitch degrees (yaw 0 = front). For an icon the build writes by itself use @k.asset(kind='sprite')" => f |vm, [s, px, yaw, pitch, look]| {
        let Some(g) = s.as_host::<Glb>() else { raise!("TypeError", "sprite takes a scene from k.load, not {}", s.type_name()) };
        let px = count(&px, "px", 2048)?.max(8);
        let (yaw, pitch) = (fin(&yaw, "yaw")?, fin(&pitch, "pitch")?);
        let d = g.0.borrow();
        let out = picture(&state(vm), &d.s, px as u32, yaw, pitch, look.text("look")?)?;
        array_of(&out) };
};

/// A scene on a clear background, framed to fit.
pub(crate) fn picture(st: &State, s: &gltf::Scene, px: u32, yaw: f32, pitch: f32, look: &str) -> Res<Image> {
    let mut reads = vec![];
    let mut l = crate::named_look(&st.env.profile, look, &mut reads)?;
    reads.iter().for_each(|f| st.note(f));
    l.background = view::Background::None;
    l.ground = None;
    let world = s.world()?;
    let points: Vec<V3> = s.nodes.iter().zip(&world).filter_map(|(n, w)| Some((n.mesh?, w))).flat_map(|(m, w)| s.meshes[m].prims.iter().flat_map(|p| p.mesh.pos.iter().map(|p| w.point(*p)))).collect();
    if points.is_empty() { raise!("ValueError", "the scene has no mesh to show"); }
    let cam = view::Cam::fit(&points, yaw, pitch, 20.0, 1.0);
    Ok(view::render(s, &cam, &l, px as _, px as _, 8)?)
}

/// Decodes a png, jpeg or webp of the project; the file becomes an input of the build.
pub(crate) fn read(s: &State, path: &str) -> Res<Image> { decode(&s.load(path)?, path) }

pub(crate) fn decode(d: &[u8], name: &str) -> Res<Image> {
    let r = if d.starts_with(b"\x89PNG") { img::png_decode(d) } else if d.starts_with(&[0xff, 0xd8]) { img::jpeg_decode(d) } else if d.starts_with(b"RIFF") { webp::decode(d) } else { raise!("ValueError", "{name} is not a png, jpeg or webp file") };
    r.map_err(|e| Exc::new("ValueError", format!("{name}: {e}")))
}

/// Where a script may write `p`: under the output folder; the folders are made.
pub(crate) fn target(s: &State, p: &str) -> Res<PathBuf> {
    let at = crate::plain(&crate::root(&s.env.profile).join(p));
    let out = s.dest();
    if !at.starts_with(&out) && !at.starts_with(s.out()) { raise!("PermissionError", "cannot write {p}: scripts write only inside {} (paths start at the project folder)", out.display()); }
    let at = s.write_to(&at, true);
    if let Some(dir) = at.parent() { std::fs::create_dir_all(dir).map_err(|e| Exc::new("OSError", format!("cannot make {}: {e}", dir.display())))?; }
    Ok(at)
}

/// Written under another name first: a killed run leaves the old file, never half a one.
pub(crate) fn whole(at: &std::path::Path, bytes: &[u8]) -> Res<()> {
    let t = at.with_file_name(format!(".{}.{}.tmp", at.file_name().unwrap_or_default().to_string_lossy(), std::process::id()));
    std::fs::write(&t, bytes).and_then(|_| std::fs::rename(&t, at)).map_err(|e| { std::fs::remove_file(&t).ok(); Exc::new("OSError", format!("cannot write {}: {e}", at.display())) })
}
pub(crate) fn array_of(i: &Image) -> Res<Value> { Ok(np::array_value(Array::from_vec(i.px.clone(), &[i.h, i.w, i.ch])?)) }

fn shape(a: &Array, what: &str) -> Res<[usize; 3]> {
    let s = match *a.shape() { [h, w] => [h, w, 1], [h, w, c] => [h, w, c], _ => raise!("ValueError", "{what} must have the shape h x w or h x w x channels, got {:?}", a.shape()) };
    if s[0] == 0 || s[1] == 0 || s[0] > 1 << 14 || s[1] > 1 << 14 || !(1..=4).contains(&s[2]) { raise!("ValueError", "{what} must be 1 to 16384 pixels a side with 1 to 4 channels, got {:?}", a.shape()); }
    Ok(s)
}

/// An image given as a path or an array (uint8 or whole numbers 0..255, or floats 0..1).
pub(crate) fn image_of(vm: &mut Vm, v: &Value, what: &str) -> Res<Image> {
    if let Some(p) = v.as_str() { return read(&state(vm), p); }
    let a = np::to_array(vm, v)?;
    let [h, w, ch] = shape(&a, what)?;
    let px = if a.dtype() == DType::U8 { a.to_vec::<u8>() }
        else if a.dtype().is_float() { a.to_vec::<f32>().into_iter().map(|c| (c.clamp(0.0, 1.0) * 255.0 + 0.5) as u8).collect() }
        else { a.to_vec::<i64>().into_iter().map(|x| match u8::try_from(x) { Ok(x) => Ok(x), Err(_) => raise!("ValueError", "{what}: whole numbers must be 0 to 255, got {x}") }).collect::<Res<_>>()? };
    Ok(Image { w, h, ch, px })
}

/// The array as floats: its own for floats, 0..1 from bytes.
fn floats(vm: &mut Vm, v: &Value) -> Res<base::ImageF> {
    if v.as_str().is_none() {
        let a = np::to_array(vm, v)?;
        if a.dtype().is_float() { let [h, w, ch] = shape(&a, "image")?; return Ok(base::ImageF { w, h, ch, px: a.to_vec::<f32>() }); }
    }
    Ok(img::to_f32(&image_of(vm, v, "image")?, false))
}

fn pair(vm: &mut Vm, v: &Value, what: &str) -> Res<[f32; 2]> {
    let s = crate::field::numbers(vm, v, what)?;
    let s = match s[..] { [a] => [a, a], [a, b] => [a, b], _ => raise!("ValueError", "{what} must be one or two lengths in metres") };
    if !s.iter().all(|s| *s > 0.0 && s.is_finite()) { raise!("ValueError", "{what} must be above 0, got {s:?}"); }
    Ok(s)
}

/// Grey, grey with alpha or RGB as RGBA.
fn rgba(i: Image) -> Image {
    if i.ch == 4 { return i; }
    let px = i.px.chunks_exact(i.ch).flat_map(|p| match *p { [g] => [g, g, g, 255], [g, a] => [g, g, g, a], _ => [p[0], p[1], p[2], 255] }).collect();
    Image { px, ch: 4, ..i }
}

/// A flat rectangle at (0, y) facing up, the thing a texture is baked from.
fn plane(mats: Vec<Mat>, y: f32, [w, h]: [f32; 2]) -> Part {
    let mut m = Mesh::new(vec![v3(0.0, y, 0.0), v3(w, y, 0.0), v3(w, y + h, 0.0), v3(0.0, y + h, 0.0)], vec![[0, 1, 2], [0, 2, 3]]);
    m.set("mat", Dom::Face, 1, vec![0.0; 2]);
    let mut p = Part::new(m, mats);
    p.low = Low::Same;
    p
}

fn bake(vm: &mut Vm, nodes: Vec<Node>, size: [f32; 2], px: &Value) -> Res<Value> {
    let px = count(px, "px", 8192)?;
    if px < 16 { raise!("ValueError", "px must be at least 16, got {px}"); }
    let env = state(vm).env.clone();
    let mut a = Asset::new("tile");
    (a.kind, a.nodes) = (Kind::Texture { size, tile: true }, nodes);
    // lossless files under known names, decoded back right away
    let set = format!(r#"{{ "size": {px}, "maps": {{ "base": null, "normal": null, "orm": null, "emissive": null }}, "cap_kb": 0, "export": {{ "png": true, "webp": false }}, "names": {{ "map": "{{map}}.{{ext}}" }} }}"#);
    let class = env.profile.class("prop")?.merge(&Json::parse(&set)?)?;
    let log = |m: &str| (env.log)(m);
    let built = pipe::build(&a, &class, &pipe::Ctx { log: Some(&log), draft: env.draft, cancel: Some(&env.cancel) })?;
    let maps = built.files.iter().map(|(name, bytes)| Ok((name.split('.').next().unwrap_or(name).to_string(), array_of(&decode(bytes, name)?)?))).collect::<Res<Vec<_>>>()?;
    let out = dict([]);
    if let Value::Dict(d) = &out { for (n, v) in maps { d.d.borrow_mut().set_str(&n, v); } }
    Ok(out)
}
