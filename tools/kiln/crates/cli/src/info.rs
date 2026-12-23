//! `info` and `diff`: what is in a GLB, and what changed between two.
use crate::{run::Project, sheet};
use base::{hash::Hasher, Error, Image, Json, Res};
use gltf::{Alpha, Scene};
use std::path::Path;

/// Decodes an image file; None when it is no format we know.
pub fn picture(b: &[u8]) -> Option<Res<Image>> {
    if b.starts_with(b"\x89PNG") { Some(img::png_decode(b)) } else if b.starts_with(&[0xff, 0xd8]) { Some(img::jpeg_decode(b)) } else if b.starts_with(b"RIFF") && b.get(8..12) == Some(b"WEBP") { Some(webp::decode(b)) } else { None }
}
/// Width and height as the header of an image file gives them.
fn size(b: &[u8]) -> Option<(usize, usize)> {
    let be = |i: usize, n: usize| b.get(i..i + n).map(|b| b.iter().fold(0, |a, &x| a << 8 | x as usize));
    if b.starts_with(b"\x89PNG") { return Some((be(16, 4)?, be(20, 4)?)); }
    if b.starts_with(b"RIFF") {
        let le = |i: usize, n: usize| b.get(i..i + n).map(|b| b.iter().rev().fold(0, |a, &x| a << 8 | x as usize));
        return match b.get(12..16)? {
            b"VP8X" => Some((le(24, 3)? + 1, le(27, 3)? + 1)),
            b"VP8L" => { let v = le(21, 4)?; Some(((v & 0x3fff) + 1, (v >> 14 & 0x3fff) + 1)) }
            _ => Some((le(26, 2)? & 0x3fff, le(28, 2)? & 0x3fff)),
        };
    }
    if !b.starts_with(&[0xff, 0xd8]) { return None; }
    let mut i = 2;
    loop {
        // any number of ff may stand before a marker
        while be(i, 1)? == 0xff && be(i + 1, 1)? == 0xff { i += 1; }
        match be(i, 2)? {
            0xffc4 | 0xffc8 | 0xffcc => {}
            0xffc0..=0xffcf => return Some((be(i + 7, 2)?, be(i + 5, 2)?)),
            0xffe0..=0xfffe | 0xffdb | 0xffdd => {}
            _ => return None,
        }
        i += 2 + be(i + 2, 2)?;
    }
}
fn kb(n: usize) -> Json { ((n as f64 / 100.0).round() / 10.0).into() }
/// three decimals are enough to read
fn short(v: &[f32]) -> Json { Json::Arr(v.iter().map(|x| ((*x as f64 * 1000.0).round() / 1000.0).into()).collect()) }

/// The names an object has, with the next number to try for each.
type Names = std::collections::HashMap<String, usize>;
/// Adds under a free name: glTF names need not be unique.
fn add(o: &mut Json, names: &mut Names, name: &str, v: Json) {
    let base = if name.is_empty() { "unnamed" } else { name };
    let mut n = base.to_string();
    let mut i = names.get(base).copied().unwrap_or(2);
    while names.contains_key(&n) { n = format!("{base}#{i}"); i += 1; }
    if n != base { names.insert(base.into(), i); }
    names.insert(n.clone(), 2);
    if let Json::Obj(all) = o { all.push((n, v)); }
}
fn read(file: &Path) -> Res<(Vec<u8>, Scene)> {
    let b = std::fs::read(file).map_err(|e| Error(format!("cannot read {}: {e}", file.display())))?;
    let s = gltf::read_with(&b, &mut |f| std::fs::read(file.with_file_name(f)).map_err(|e| Error(format!("cannot read {f}: {e}")))).map_err(|e| Error(format!("{}: {e}", file.display())))?;
    Ok((b, s))
}
fn extensions(b: &[u8]) -> Json {
    let json = if b.starts_with(b"glTF") { b.get(12..16).map(|n| u32::from_le_bytes(n.try_into().unwrap()) as usize).and_then(|n| b.get(20..20usize.checked_add(n)?)) } else { Some(b) };
    json.and_then(|t| Json::parse(std::str::from_utf8(t).ok()?.trim_start_matches('\u{feff}')).ok()?.get("extensionsUsed").cloned()).unwrap_or(Json::Arr(vec![]))
}

/// The facts of a file. `deep` adds content hashes and material values, for comparing.
fn facts(b: &[u8], s: &Scene, deep: bool, scale: f32) -> Json {
    let empty = || Json::Obj(vec![]);
    let (mut joint, mut frame) = (vec![false; s.nodes.len()], vec![false; s.nodes.len()]);
    for k in &s.skins { for &j in &k.joints { if let Some(x) = joint.get_mut(j) { *x = true; } } }
    // the node above a skeleton is its frame, not a place to hang things on
    for i in 0..s.nodes.len() { if joint[i] && !s.nodes[i].parent.is_some_and(|p| joint[p]) { if let Some(p) = s.nodes[i].parent { frame[p] = true; } } }
    let (mut nodes, mut sockets, mut tris, mut verts) = (empty(), vec![], 0, 0);
    let mut names = Names::new();
    for (i, n) in s.nodes.iter().enumerate() {
        let geo = n.mesh.and_then(|m| s.meshes.get(m));
        let Some(g) = geo else { if !joint[i] && !frame[i] { sockets.push(Json::from(&n.name[..])); } continue };
        let (t, v) = (g.prims.iter().map(|p| p.mesh.tri.len()).sum::<usize>(), g.prims.iter().map(|p| p.mesh.pos.len()).sum::<usize>());
        tris += t;
        verts += v;
        if !deep { add(&mut nodes, &mut names, &n.name, t.into()); continue; }
        let mut h = Hasher::default();
        for p in &g.prims {
            for v in &p.mesh.pos { h.floats(&[v.x, v.y, v.z]); }
            for t in &p.mesh.tri { h.floats(&t.map(f32::from_bits)); }
        }
        let mats = g.prims.iter().map(|p| p.material.and_then(|m| s.materials.get(m)).map_or("none", |m| &m.name[..]).into()).collect();
        let parent = n.parent.and_then(|p| s.nodes.get(p)).map_or(Json::Null, |p| p.name.as_str().into());
        add(&mut nodes, &mut names, &n.name, Json::obj([("tris", t.into()), ("verts", v.into()), ("shape", h.hex()[..8].into()), ("at", short(&[n.t.x, n.t.y, n.t.z])), ("scale", short(&[n.s.x, n.s.y, n.s.z])), ("materials", Json::Arr(mats)), ("parent", parent)]));
    }
    let mut maps = empty();
    let mut names = Names::new();
    for im in &s.images {
        let mut m = Json::obj([("type", im.mime.trim_start_matches("image/").into()), ("kb", kb(im.bytes.len()))]);
        if let Some((w, h)) = size(&im.bytes) { m.set("w", w); m.set("h", h); }
        add(&mut maps, &mut names, &im.name, m);
    }
    let mats = if deep {
        let mut o = empty();
        let mut mats = Names::new();
        for m in &s.materials {
            let tex = |t: &Option<gltf::Tex>| t.as_ref().and_then(|t| s.images.get(t.image)).map_or(Json::Null, |i| i.name.as_str().into());
            add(&mut o, &mut mats, &m.name, Json::obj([("base", short(&m.base)), ("metal", short(&[m.metallic])), ("rough", short(&[m.rough])), ("emissive", short(&m.emissive.map(|e| e * m.emissive_strength))),
                ("alpha", match m.alpha { Alpha::Opaque => "opaque".into(), Alpha::Mask(c) => format!("mask {c}"), Alpha::Blend => "blend".into() }.into()), ("double_sided", m.double_sided.into()),
                ("base_map", tex(&m.base_tex)), ("orm_map", tex(&m.mr_tex)), ("normal_map", tex(&m.normal_tex)), ("emissive_map", tex(&m.emissive_tex)), ("extensions", m.ext.clone())]));
        }
        o
    } else { Json::Arr(s.materials.iter().map(|m| m.name.as_str().into()).collect()) };
    let mut clips = empty();
    let mut clip_names = Names::new();
    for c in &s.clips { add(&mut clips, &mut clip_names, &c.name, short(&[c.channels.iter().filter_map(|h| h.times.last()).fold(0.0, |a: f32, &t| a.max(t))]).at(0).unwrap().clone()); }
    let mut o = Json::obj([("kb", kb(b.len())), ("tris", tris.into()), ("verts", verts.into()), ("nodes", nodes)]);
    if let Ok(m) = view::Loaded::new(s) { if let Ok(t) = view::Stage::new(&[view::Item::new(&m)]) { if t.tris() > 0 { let d = (t.hi - t.lo) * (1.0 / scale); o.set("size_m", short(&[d.x, d.y, d.z])); } } }
    if scale != 1.0 { o.set("units_per_m", short(&[scale]).at(0).unwrap().clone()); }
    // only what is there
    if !sockets.is_empty() { o.set("sockets", Json::Arr(sockets)); }
    if !s.skins.is_empty() { o.set("joints", joint.iter().filter(|j| **j).count()); }
    o.set("materials", mats);
    if !s.images.is_empty() { o.set("maps", maps); }
    if !s.clips.is_empty() { o.set("clips", clips); }
    let ext = extensions(b);
    if !ext.arr().is_empty() { o.set("extensions", ext); }
    if !s.notes.is_empty() { o.set("notes", Json::Arr(s.notes.iter().map(|n| n.as_str().into()).collect())); }
    o
}
/// units of the file to a metre, from the project it lies in
fn units(file: &Path) -> Res<f32> {
    let p = Project::of(file)?;
    Ok(sheet::scale(&p, &sheet::report_of(&p, &file.file_stem().unwrap_or_default().to_string_lossy())))
}

/// Nodes with their triangles, maps, clips, extensions, size in metres.
pub fn info(file: &Path) -> Res<Json> { let (b, s) = read(file)?; Ok(facts(&b, &s, false, units(file)?)) }

fn walk(at: String, a: &Json, b: &Json, out: &mut Json) {
    if a == b { return; }
    match (a, b) {
        (Json::Obj(x), Json::Obj(y)) => {
            let sub = |k: &str| if at.is_empty() { k.to_string() } else { format!("{at}.{k}") };
            for (k, v) in x { walk(sub(k), v, b.get(k).unwrap_or(&Json::Null), out); }
            for (k, v) in y { if a.get(k).is_none() { walk(sub(k), &Json::Null, v, out); } }
        }
        // a whole thing that came or went needs no details
        (Json::Null, Json::Obj(_)) => out.set(&at, "added"),
        (Json::Obj(_), Json::Null) => out.set(&at, "removed"),
        _ => out.set(&at, vec![a.clone(), b.clone()]),
    }
}
/// `{"same": false, "changed": {"nodes.body.tris": [old, new]}}`. Maps of equal size get the mean difference of their pixels, 0 to 1.
pub fn diff(a: &Path, b: &Path) -> Res<Json> {
    let ((ab, sa), (bb, sb)) = (read(a)?, read(b)?);
    let mut o = Json::Obj(vec![]);
    if ab != bb {
        walk(String::new(), &facts(&ab, &sa, true, units(a)?), &facts(&bb, &sb, true, units(b)?), &mut o);
        // one pair at a time: a few KB of solid colour can stand for 100 MB of pixels
        for im in &sa.images {
            let Some(k) = sb.images.iter().position(|x| x.name == im.name) else { continue };
            let (x, y) = (&im.bytes, &sb.images[k].bytes);
            if x == y || size(x) != size(y) { continue; }
            if let (Some(Ok(x)), Some(Ok(y))) = (picture(x), picture(y)) { if (x.w, x.h, x.ch) == (y.w, y.h, y.ch) { o.set(&format!("maps.{}.pixels", im.name), (view::mean_difference(&x, &y)? as f64 * 1e5).round() / 1e5); } }
        }
        if o.items().is_empty() { o.set("bytes", "only the encoding differs"); }
    }
    Ok(Json::obj([("same", (ab == bb).into()), ("changed", o)]))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn sizes_come_from_the_header() {
        let im = Image { w: 37, h: 21, ch: 3, px: vec![90; 37 * 21 * 3] };
        let mut jpg = img::jpeg_encode(&im, 80.0);
        let mut clear = Image::new(37, 21, 4);
        clear.px[3] = 9;
        let webp = |im, lossless| webp::encode(im, &webp::Opts { lossless, ..Default::default() }).unwrap();
        for b in [img::png_encode(&im), jpg.clone(), webp(&im, false), webp(&im, true), webp(&clear, false)] {
            assert_eq!(size(&b), Some((37, 21)));
            for n in 0..b.len().min(200) { size(&b[..n]); }
        }
        // padding before a marker, as some cameras write it
        jpg.insert(2, 0xff);
        assert_eq!(size(&jpg), Some((37, 21)));
        assert_eq!(size(b"\xff\xd8\xff\xff\xff"), None);
    }
}
