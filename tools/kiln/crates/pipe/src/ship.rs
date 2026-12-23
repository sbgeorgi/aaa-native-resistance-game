//! From baked pieces to files: node meshes per level, materials, images under a byte cap, the scene.
use crate::bakery::{colours, flat, has_inputs, Atlas};
use crate::low::{clear, corners, cull, mat_of, moved, pick, shade, Piece};
use crate::{Alpha, Asset, Class, Ctx, Mat, OnCap, Quantize, Run, Set, To};
use base::{bail, par, v3, Dom, Error, Image, Json, Mesh, Quat, Res, M4, V3};
use img::{Filter, Sampling};
use std::{borrow::{Borrow, Cow}, rc::Rc};

/// How a node hangs in the scene.
#[derive(Clone, Copy, PartialEq)]
pub(crate) enum Hang { Node, Bone(usize), /** its mesh is in asset space and follows the skin */ Skin }

/// Replaces "color" by what ships: evaluated vertex materials, and the low mesh's own colours if the class keeps them.
pub(crate) fn paint(q: &mut Piece, c: &Class) -> Res<()> {
    let own = q.low.attr("color").filter(|a| c.export.colors && (a.n == 3 || a.n == 4)).map(|a| {
        let d = corners(&q.low, a);
        if a.n == 4 { d } else { d.chunks_exact(3).flat_map(|c| [c[0], c[1], c[2], 1.0]).collect() }
    });
    let any = q.part.mats.iter().any(|m| matches!(m.to, To::Vertex));
    let mut col = own.unwrap_or_default();
    if any {
        if col.is_empty() { col = vec![1.0; q.low.tri.len() * 12]; }
        for (k, m) in q.part.mats.iter().enumerate().filter(|m| matches!(m.1.to, To::Vertex)) {
            let faces: Vec<u32> = (0..q.low.tri.len()).filter(|&f| mat_of(&q.low, f) == k).map(|f| f as u32).collect();
            if faces.is_empty() { continue; }
            has_inputs(&q.name, m, &q.low, "low")?;
            for (f, v) in faces.iter().zip(colours(&q.name, m, &q.low, &faces)?.chunks_exact(3)) { col[*f as usize * 12..][..12].copy_from_slice(v.as_flattened()); }
        }
    }
    q.low.attrs.retain(|a| a.name != "color");
    if !col.is_empty() { q.low.set("color", Dom::Corner, 4, col); }
    Ok(())
}

/// One node's mesh before it is reduced for a level.
#[derive(Clone)]
pub(crate) struct Body { pub node: usize, pub mesh: Mesh, deg: f32, pub own: Option<crate::Reduce>, /** share of a level's triangles, relative to those it has */ weight: f32, puts: bool, /** normals no longer fit */ stale: bool }

fn loose<'a>(p: &'a [Piece]) -> impl Fn(usize) -> bool + 'a {
    let kinds: Vec<bool> = p.iter().flat_map(|q| &q.part.mats).map(|m| !matches!(m.to, To::Texture)).collect();
    move |k| kinds[k]
}

/// Puts the nodes together: their own part, then the modules placed in them, welded and rid of what their neighbours hide.
pub(crate) fn bodies(a: &Asset, p: &[Piece], hang: &[Hang], world: &[M4], groups: &[usize], c: &Class, lod: bool) -> Res<Vec<Body>> {
    let points: Vec<&str> = a.points.iter().map(String::as_str).chain(["rest"]).collect();
    let mut out = vec![];
    for (i, n) in a.nodes.iter().enumerate() {
        let mut list = vec![];
        let base = |q: &Piece| { let mut m = q.low.clone(); let d = (0..m.tri.len()).map(|f| (mat_of(&m, f) + q.mat0) as f32).collect(); m.set("mat", Dom::Face, 1, d); m };
        let mut own = None;
        let mut deg = c.shade_deg;
        let mut weight = 1.0;
        if let Some(q) = p.iter().find(|q| !q.module && q.name == n.name).filter(|q| !lod || q.part.lod) {
            let mut m = base(q);
            if hang[i] == Hang::Skin { gltf::xform_mesh(&mut m, &world[i], &points); }
            own = q.part.reduce.clone();
            deg = q.part.shade_deg.unwrap_or(deg);
            // an automatic low has had its weight when it was made
            if matches!(q.part.low, crate::Low::Same | crate::Low::Given(_)) { weight = q.part.weight; }
            list.push(m);
        }
        let mut stale = false;
        let puts: Vec<_> = a.puts.iter().filter(|u| u.node == n.name && (!lod || u.lod)).collect();
        for u in &puts {
            let q = p.iter().find(|q| q.module && q.name == u.module).unwrap();
            if lod && !q.part.lod { continue; }
            let mut m = base(q);
            gltf::xform_mesh(&mut m, &u.xf, &points);
            if let Some(w) = &u.warp { for p in &mut m.pos { *p = w(*p); } stale = true; if m.pos.iter().any(|p| !p.finite()) { bail!("{}: the warp of module {} returns a position that is not a number", n.name, u.module); } }
            if u.tint != [1.0; 3] {
                let mut col = m.attr("color").map_or_else(|| vec![1.0; m.tri.len() * 12], |a| a.data.clone());
                for v in col.chunks_exact_mut(4) { for k in 0..3 { v[k] *= u.tint[k]; } }
                m.set("color", Dom::Corner, 4, col);
            }
            list.push(m);
        }
        if list.is_empty() { continue; }
        // a mesh without colours is white next to one that has them
        if list.iter().any(|m| m.attr("color").is_some()) { for m in &mut list { if m.attr("color").is_none() { let n = m.tri.len() * 12; m.set("color", Dom::Corner, 4, vec![1.0; n]); } } }
        let mut mesh = crate::low::join(list.into_iter().map(std::borrow::Cow::Owned).collect())?;
        if !puts.is_empty() { mesh = geo::weld(&mesh, crate::low::weld_of(c, &mesh))?; }
        out.push(Body { node: i, mesh, deg, own, weight, puts: !puts.is_empty(), stale });
    }
    if c.cull && out.iter().any(|b| b.puts) {
        let list: Vec<_> = out.iter().map(|b| (moved(&crate::low::bare(&b.mesh), &world[b.node]), groups[b.node], b.puts)).collect();
        let sides: Vec<bool> = p.iter().flat_map(|q| &q.part.mats).map(|m| m.sided).collect();
        let mats: Vec<Vec<bool>> = out.iter().map(|b| (0..b.mesh.tri.len()).map(|f| sides[mat_of(&b.mesh, f)]).collect()).collect();
        for (b, k) in out.iter_mut().zip(cull(&list, c, &|i, f| mats[i][f])?) { if let Some(k) = k { b.mesh = pick(&b.mesh, &k); } }
    }
    if let Some(rig) = &a.rig {
        for b in out.iter_mut().filter(|b| hang[b.node] == Hang::Skin) {
            let name = &a.nodes[b.node].name;
            if b.mesh.attr("joints").is_none() {
                let at: Vec<V3> = b.mesh.attr("rest").filter(|r| r.n == 3 && r.dom == Dom::Vert).map_or_else(|| b.mesh.pos.clone(), |r| r.data.chunks_exact(3).map(|v| v3(v[0], v[1], v[2])).collect());
                rig::Influences::by_distance(rig, &at, 4, 4.0)?.write(&mut b.mesh)?;
            }
            let (j, w) = (b.mesh.attr("joints").unwrap(), b.mesh.attr("weights"));
            if let Some(j) = j.data.iter().find(|j| !(**j >= 0.0 && (**j as usize) < rig.len())) { bail!("{name}: a vertex follows bone {j}, but the rig has {} bones", rig.len()); }
            if !w.is_some_and(|w| w.data.chunks_exact(w.n).all(|w| w.iter().sum::<f32>() > 0.0)) { bail!("{name}: a vertex has no skin weights"); }
        }
    }
    Ok(out)
}

/// The bodies at level `lod`, 0 the full one: `tris` in total, shaded for good, in the pose that ships. In the full one only bodies made of modules shrink.
#[allow(clippy::too_many_arguments)]
pub(crate) fn level(a: &Asset, b: &[Body], p: &[Piece], tris: usize, lod: usize, world: &[M4], groups: &[usize], c: &Class, run: &mut Run) -> Res<Vec<(usize, Mesh)>> {
    let less: Vec<Body>;
    let b = if lod > 0 && b.iter().any(|q| q.mesh.attr("full").is_some()) {
        less = b.iter().map(|q| Body { mesh: crate::low::lasting(&q.mesh), ..q.clone() }).filter(|q| !q.mesh.tri.is_empty()).collect();
        &less[..]
    } else { b };
    let may = |q: &Body| q.puts || lod > 0;
    let fixed = b.iter().filter(|q| !may(q)).map(|q| q.mesh.tri.len()).sum();
    let cuts: Vec<_> = b.iter().filter(|q| may(q)).map(|q| (q.mesh.tri.len(), q.weight)).collect();
    let mut want = crate::low::shares(&cuts, tris.saturating_sub(fixed)).into_iter();
    let off = loose(p);
    let mut out = vec![];
    for q in b {
        let most = if c.node_tris > 0 { c.node_tris } else { usize::MAX };
        let want = if may(q) { want.next().unwrap().min(most) } else { usize::MAX };
        let cut = q.mesh.tri.len() > want;
        let mut m = if cut { crate::low::reduce_lod(&q.mesh, want, q.own.as_ref())? } else { q.mesh.clone() };
        // a part's own way of reducing is somebody's intent
        if cut && q.own.is_none() {
            let (had, has) = (crate::low::pieces(&q.mesh), crate::low::pieces(&m));
            // the smallest specks of many may go; `damage` sees what matters
            let what = if has * 10 < had * 9 { Some(format!("{} of its {had} separate pieces vanished", had - has)) } else { crate::low::damage(&q.mesh, &m) };
            if let Some(what) = what { run.warn(format!("{}{}: {what} at {} triangles; give it more weight or raise the triangles{}", if lod > 0 { format!("LOD {lod}: ") } else { String::new() }, a.nodes[q.node].name, m.tri.len(), if lod > 0 { ", leave the LOD out, or put small pieces into a part of their own with lod=False" } else { "" })); }
        }
        if let Some(r) = m.attr("rest") {
            if r.n != 3 || r.dom != Dom::Vert { bail!("\"rest\" must be three floats per vertex"); }
            m.pos = r.data.chunks_exact(3).map(|v| v3(v[0], v[1], v[2])).collect();
        }
        if cut || q.stale || m.attr("rest").is_some() || m.attr("normal").is_none() {
            let mats: Vec<bool> = (0..m.tri.len()).map(|f| off(mat_of(&m, f))).collect();
            let tangents = c.maps[1] > 0 || c.export.tangents;
            if cut { crate::low::shade_cut(&mut m, q.deg, tangents, &mats)?; } else { shade(&mut m, q.deg, tangents, |f| mats[f])?; }
        }
        m.attrs.retain(|a| !matches!(&a.name[..], "rest" | "dens" | "full"));
        out.push((q.node, m));
    }
    if c.vertex_ao.rays > 0 { contact(&mut out, world, groups, c)?; }
    Ok(out)
}

/// Multiplies occlusion between and within nodes of a group into the vertex colours.
fn contact(list: &mut [(usize, Mesh)], world: &[M4], groups: &[usize], c: &Class) -> Res<()> {
    let ao = &c.vertex_ao;
    let bare: Vec<Mesh> = list.iter().map(|(n, m)| moved(&Mesh::new(m.pos.clone(), m.tri.clone()), &world[*n])).collect();
    let own: Vec<usize> = list.iter().map(|l| groups[l.0]).collect();
    for (i, (_, m)) in list.iter_mut().enumerate() {
        let (lo, hi) = bare[i].bounds();
        let floor = c.ground.map(|z| crate::low::ground(z, lo, hi, ao.radius));
        let near: Vec<&Mesh> = (0..bare.len()).filter(|&k| k != i && own[k] == own[i]).map(|k| &bare[k]).chain(&floor).collect();
        let open = bake::occlude_verts(&bare[i], &near, ao.rays, ao.radius)?;
        let mut col = m.attr("color").map_or_else(|| vec![1.0; m.tri.len() * 12], |a| corners(m, a));
        for (v, c) in m.tri.iter().flatten().zip(col.chunks_exact_mut(4)) {
            let t = ((open[*v as usize] - ao.lo) / (ao.hi - ao.lo)).clamp(0.0, 1.0);
            let t = t * t * (3.0 - 2.0 * t);
            for k in 0..3 { c[k] *= ao.dark[k] + (1.0 - ao.dark[k]) * t; }
        }
        m.set("color", Dom::Corner, 4, col);
    }
    Ok(())
}

/// An image on its way into a file; `kind` 0 base, 1 normal, 2 orm, 3 emissive.
pub(crate) struct Pic { pub name: String, pub kind: usize, pub px: Image }
pub(crate) const KINDS: [&str; 4] = ["base", "normal", "orm", "emissive"];

/// Alpha and sidedness of every material as they ship. The atlas is opaque under opaque parts, so where a node also has a cut out
/// material they can take that one's.
fn faces_of(a: &Asset, p: &[Piece], used: &[bool], c: &Class) -> Vec<(Alpha, bool)> {
    let list: Vec<&Mat> = p.iter().flat_map(|q| &q.part.mats).collect();
    let mut out: Vec<_> = list.iter().map(|m| (m.alpha, m.sided)).collect();
    if !c.export.merge_masks { return out; }
    for n in &a.nodes {
        let on = |q: &&Piece| if q.module { a.puts.iter().any(|u| u.node == n.name && u.module == q.name) } else { q.name == n.name };
        let here: Vec<usize> = p.iter().filter(on).flat_map(|q| q.mat0..q.mat0 + q.part.mats.len()).filter(|&i| used[i] && matches!(list[i].to, To::Texture)).collect();
        for &i in here.iter().filter(|&&i| list[i].alpha == Alpha::Opaque) {
            let Some(&k) = here.iter().find(|&&k| matches!(list[k].alpha, Alpha::Mask(_)) && list[k].unlit == list[i].unlit && list[k].ext == list[i].ext) else { continue };
            // both sides drawn is what the cut out part needs; behind a closed surface nobody sees it
            let sided = out[k].1 || out[i].1;
            (out[i], out[k].1) = ((list[k].alpha, sided), sided);
        }
    }
    out
}

/// The glTF materials: textured ones share the atlas, and those drawn alike are one.
pub(crate) fn materials(a: &Asset, p: &[Piece], used: &[bool], atlas: Atlas, c: &Class) -> Res<(Vec<gltf::Material>, Vec<Option<usize>>, Vec<Pic>)> {
    let (mut mats, mut of, mut pics): (Vec<gltf::Material>, _, Vec<Pic>) = (vec![], vec![None; used.len()], vec![]);
    let mut names: Vec<Vec<&str>> = vec![];
    let mut sets: Vec<(&Rc<Set>, [Option<usize>; 4])> = vec![];
    let strength = atlas.strength;
    let mut add = |name: &str, maps: [Option<Image>; 4]| {
        let mut k = 0;
        maps.map(|m| { k += 1; m.map(|px| { pics.push(Pic { name: if name.is_empty() { KINDS[k - 1].into() } else { format!("{name}-{}", KINDS[k - 1]) }, kind: k - 1, px }); pics.len() - 1 }) })
    };
    let shared = add("", atlas.maps);
    let faces = faces_of(a, p, used, c);
    for (i, (q, m)) in p.iter().flat_map(|q| q.part.mats.iter().map(move |m| (q, m))).enumerate() {
        if !used[i] { continue; }
        let mut o = gltf::Material { name: m.name.clone(), double_sided: faces[i].1, ..Default::default() };
        o.alpha = match faces[i].0 { Alpha::Opaque => gltf::Alpha::Opaque, Alpha::Mask(v) => gltf::Alpha::Mask(v), Alpha::Blend => gltf::Alpha::Blend };
        if m.ext != Json::Null { o.ext = m.ext.clone(); }
        if m.unlit { o.ext.set("KHR_materials_unlit", Json::Obj(vec![])); }
        let f = flat(m)?;
        let need = |v: bool, what: &str| if v { Ok(()) } else { Err(Error(format!("{}: its {what} varies, but it is not baked into a texture; make it constant or give the material to='texture'", crate::bakery::called(m, &q.name)))) };
        let tex = match &m.to {
            To::Texture => Some(shared),
            To::Images(s) => Some(match sets.iter().find(|e| Rc::ptr_eq(e.0, s)) { Some(e) => e.1, None => { let t = add(if s.name.is_empty() { &m.name } else { &s.name }, [s.base.clone(), s.normal.clone(), s.orm.clone(), s.emissive.clone()]); sets.push((s, t)); t } }),
            _ => None,
        };
        if tex.is_none() { need(f.emissive.is_some(), "emissive")?; need(f.rough.is_some(), "roughness")?; need(f.metal.is_some(), "metalness")?; }
        if matches!(m.to, To::Constant) { need(f.base.is_some(), "base colour")?; }
        let t = tex.unwrap_or_default().map(|k| k.map(gltf::Tex::new));
        (o.base_tex, o.normal_tex, o.mr_tex, o.occlusion_tex, o.emissive_tex) = (t[0].clone(), t[1].clone(), t[2].clone(), t[2].clone(), t[3].clone());
        o.base = if o.base_tex.is_some() || matches!(m.to, To::Vertex) { [1.0; 4] } else { f.base.unwrap_or([0.8, 0.8, 0.8, 1.0]) };
        (o.rough, o.metallic) = if o.mr_tex.is_some() { (1.0, 1.0) } else { (f.rough.unwrap_or(0.5), f.metal.unwrap_or(0.0)) };
        if o.emissive_tex.is_some() { o.emissive = [1.0; 3]; o.emissive_strength = if matches!(m.to, To::Texture) { strength } else { m.glow }; }
        else {
            // a factor ends at 1; what is brighter goes into the strength
            let e = f.emissive.unwrap_or([0.0; 3]);
            let top = e.iter().copied().fold(1.0, f32::max);
            o.emissive = e.map(|v| v / top);
            o.emissive_strength = if e == [0.0; 3] { 1.0 } else { m.glow * top };
        }
        let same = mats.iter().position(|q| gltf::Material { name: o.name.clone(), ..q.clone() } == o && (matches!(m.to, To::Texture) || q.name == o.name));
        of[i] = Some(same.unwrap_or(mats.len()));
        match same { Some(k) => names[k].push(&m.name), None => { mats.push(o); names.push(vec![&m.name]); } }
    }
    for (m, n) in mats.iter_mut().zip(names) { if n.iter().any(|x| *x != n[0]) { m.name = a.id.clone(); } }
    Ok((mats, of, pics))
}

/// `im` at `k` times its size, at least 4 pixels a side.
fn shrink(p: &Pic, k: f32) -> Image {
    let size = |n: usize| ((n as f32 * k).round() as usize).max(4).min(n);
    let (w, h) = (size(p.px.w), size(p.px.h));
    let srgb = p.kind == 0 || p.kind == 3;
    // in bands where rows of the result share no source rows, as a whole map in floats takes four times its memory
    let (full, line) = (p.px.h, p.px.w * p.px.ch);
    let band = if full % h == 0 { 16 } else { h };
    let px = par::map(h.div_ceil(band), |b| {
        let (from, to) = (b * band, ((b + 1) * band).min(h));
        let (a, z) = (from * full / h, to * full / h);
        let part = Image { w: p.px.w, h: z - a, ch: p.px.ch, px: p.px.px[a * line..z * line].to_vec() };
        let mut f = img::resize_with(&img::to_f32(&part, srgb), w, to - from, Filter::Box, Sampling { wrap: false, alpha_weighted: p.px.ch == 4 });
        if p.kind == 1 { for v in f.px.chunks_exact_mut(p.px.ch) { let n = v3(v[0] * 2.0 - 1.0, v[1] * 2.0 - 1.0, v[2] * 2.0 - 1.0).norm(); (v[0], v[1], v[2]) = (n.x * 0.5 + 0.5, n.y * 0.5 + 0.5, n.z * 0.5 + 0.5); } }
        img::to_u8(&f, srgb).px
    }).concat();
    Image { w, h, ch: p.px.ch, px }
}

/// Encodes one image the way the class wants: mime, file ending, bytes.
fn encode(px: &Image, kind: usize, q: f32, c: &Class) -> Res<(&'static str, &'static str, Vec<u8>)> {
    let e = &c.export;
    Ok(if e.webp { ("image/webp", "webp", webp::encode(px, &webp::Opts { quality: q, effort: e.effort, ..Default::default() })?) }
    else if e.png || px.ch == 4 { ("image/png", "png", img::png_encode(px)) }
    else { ("image/jpeg", "jpg", img::jpeg_encode_opts(px, &img::JpegOpts { quality: q.max(1.0), chroma420: kind == 0 && q < 90.0, restart: 0 })) })
}

/// Goes down the quality ladder until `rest` bytes plus the images fit `cap` kB. Returns images and quality.
#[allow(clippy::type_complexity)]
pub(crate) fn fit<P: Borrow<Image> + Sync>(pics: &[(usize, P)], rest: usize, cap: f32, ladder: &[f32], what: &str, c: &Class, run: &mut Run) -> Res<(Vec<(&'static str, &'static str, Vec<u8>)>, f32)> {
    let steps = if !pics.is_empty() && (c.export.webp || (!c.export.png && pics.iter().any(|p| p.1.borrow().ch != 4))) { ladder } else { &ladder[..1] };
    let mut last = None;
    for &q in steps {
        let list = par::map(pics.len(), |i| encode(pics[i].1.borrow(), pics[i].0, q, c)).into_iter().collect::<Res<Vec<_>>>()?;
        let bytes = rest + list.iter().map(|i| i.2.len().next_multiple_of(4)).sum::<usize>();
        if cap <= 0.0 || bytes as f32 <= cap * 1000.0 { return Ok((list, q)); }
        last = Some((list, q, bytes));
    }
    let (list, q, bytes) = last.unwrap();
    // a near miss must show
    let kb = |n: usize| { let k = n as f64 / 1000.0; if k < 10.0 { format!("{k:.2} kB") } else if k < 100.0 { format!("{k:.1} kB") } else { format!("{k:.0} kB") } };
    let made: Vec<String> = (rest > 0).then(|| format!("{} geometry and clips", kb(rest))).into_iter()
        .chain(list.iter().zip(pics).map(|(b, (k, p))| { let p = p.borrow(); format!("{} {}x{} {}", KINDS[*k], p.w, p.h, kb(b.2.len())) })).collect();
    let msg = format!("over budget: {what} is {}{}, the cap is {cap} kB: {}", kb(bytes), if steps.len() > 1 { format!(" at quality {q}") } else { String::new() }, made.join(", "));
    if c.on_cap == OnCap::Fail { bail!("{msg}; reduce {}, or raise the cap", match (pics.is_empty(), rest) { (true, _) => "tris or lod", (_, 0) => "maps", _ => "maps, tris or lod" }); }
    run.warn(msg);
    Ok((list, q))
}

/// What a GLB is made of apart from the level's meshes.
pub(crate) struct Parts<'a> { pub a: &'a Asset, pub hang: &'a [Hang], pub world: &'a [M4], pub mats: &'a [gltf::Material], pub of: &'a [Option<usize>], pub pics: &'a [Pic], pub hulls: &'a [(usize, Mesh)] }

/// Writes one level; `lod` is the map size of a LOD against the full one.
pub(crate) fn glb(s: &Parts, meshes: &[(usize, Mesh)], file: &str, lod: Option<f32>, cap: f32, c: &Class, ctx: &Ctx, run: &mut Run) -> Res<(Vec<u8>, Json)> {
    let a = s.a;
    let mut o = gltf::Scene { name: a.id.clone(), materials: s.mats.to_vec(), ..Default::default() };
    if c.export.extras { o.extras = a.extras.clone(); }
    let first = a.rig.as_ref().map_or(0, |r| r.len() + 1);
    if let Some(rig) = &a.rig {
        o.nodes.push(gltf::Node { name: crate::fill(&c.names.rig, &[("id", &a.id), ("class", &c.name)])?, ..Default::default() });
        for (i, b) in rig.bones().iter().enumerate() {
            // nothing else in the file says where the last bone of a chain ends
            let tip = c.export.extras && !rig.bones().iter().any(|k| k.parent == Some(i));
            o.nodes.push(gltf::Node { name: b.name.clone(), parent: Some(b.parent.map_or(0, |p| p + 1)), t: b.rest.t, r: b.rest.r, s: b.rest.s, extras: if tip { Json::obj([("_tail", vec![b.tail.x, b.tail.y, b.tail.z].into())]) } else { Json::Null }, ..Default::default() });
        }
        o.skins.push(gltf::Skin { name: if c.export.skin_per_mesh { o.nodes[0].name.clone() } else { a.id.clone() }, joints: (1..first).collect(), ibm: rig.inverse_binds().to_vec(), skeleton: Some(0) });
        for clip in &a.clips {
            let mut clip = clip.clone();
            clip.check(rig)?;
            clip.reduce(c.clip.0, c.clip.1);
            let mut to = gltf::Clip { name: clip.name.clone(), channels: vec![], extras: if clip.looping && c.export.extras { Json::obj([("loop", true.into())]) } else { Json::Null } };
            for t in &clip.tracks {
                let mut add = |path, times: &[f32], values: Vec<f32>, step| if !times.is_empty() { to.channels.push(gltf::Channel { node: t.bone + 1, path, interp: if step { gltf::Interp::Step } else { gltf::Interp::Linear }, times: times.to_vec(), values }); };
                add(gltf::Path::T, &t.t.times, t.t.values.iter().flat_map(|v| [v.x, v.y, v.z]).collect(), t.t.step);
                add(gltf::Path::R, &t.r.times, t.r.values.iter().flat_map(|q| [q.x, q.y, q.z, q.w]).collect(), t.r.step);
                add(gltf::Path::S, &t.s.times, t.s.values.iter().flat_map(|v| [v.x, v.y, v.z]).collect(), t.s.step);
            }
            o.clips.push(to);
        }
    }
    let bones = a.rig.as_ref().map(|r| r.fk(&r.rest_pose()));
    for (i, n) in a.nodes.iter().enumerate() {
        let (t, r, sc) = match s.hang[i] { Hang::Node => (n.at, n.rot, n.scale), Hang::Bone(b) => (bones.as_ref().unwrap()[b].inv() * s.world[i]).decompose(), Hang::Skin => (V3::default(), Quat::ID, v3(1.0, 1.0, 1.0)) };
        let parent = match s.hang[i] { Hang::Node => n.parent.as_ref().map(|p| first + a.nodes.iter().position(|q| q.name == *p).unwrap()), Hang::Bone(b) => Some(b + 1), Hang::Skin => Some(0) };
        o.nodes.push(gltf::Node { name: n.name.clone(), parent, t, r, s: sc, extras: if c.export.extras { n.extras.clone() } else { Json::Null }, ..Default::default() });
    }
    let mut tris = Json::Obj(vec![]);
    let (mut total, mut skinned) = (0, 0);
    for (i, m) in meshes {
        let mut m = m.clone();
        tris.set(&a.nodes[*i].name, m.tri.len());
        total += m.tri.len();
        let skin = s.hang[*i] == Hang::Skin;
        m.attrs.retain(|a| match a.name.as_str() { "mat" | "uv" | "normal" | "color" => true, "tangent" => c.export.tangents, "joints" | "weights" => skin, n => c.export.attrs && n.starts_with('_') && a.dom != Dom::Face });
        let split: Vec<String> = m.attrs.iter().filter(|a| a.dom == Dom::Corner).map(|a| a.name.clone()).collect();
        let mut prims = gltf::split_by_material(&geo::split_verts(&m, &split.iter().map(String::as_str).collect::<Vec<_>>())?, s.of)?;
        for p in &mut prims {
            let textured = p.material.is_some_and(|k| o.materials[k].slots_mut().iter().any(|t| t.is_some()));
            p.mesh.attrs.retain(|a| match a.name.as_str() { "uv" | "tangent" => textured, "color" => a.data.iter().any(|v| *v != 1.0), _ => true });
            // alpha 1 throughout says nothing
            if let Some(a) = p.mesh.attr("color").filter(|a| a.data.chunks_exact(4).all(|c| c[3] == 1.0)) { let d = a.data.chunks_exact(4).flat_map(|c| [c[0], c[1], c[2]]).collect(); p.mesh.set("color", Dom::Vert, 3, d); }
        }
        let node = &mut o.nodes[first + i];
        node.mesh = Some(o.meshes.len());
        if skin {
            node.skin = Some(if c.export.skin_per_mesh { skinned } else { 0 });
            if skinned > 0 && c.export.skin_per_mesh { let k = o.skins[0].clone(); o.skins.push(k); }
            skinned += 1;
        }
        o.meshes.push(gltf::Geo { name: if skin && meshes.len() == 1 { a.id.clone() } else { a.nodes[*i].name.clone() }, prims, ..Default::default() });
    }
    for (i, h) in s.hulls {
        let name = crate::fill(&c.names.collision, &[("node", &a.nodes[*i].name), ("id", &a.id), ("class", &c.name)])?;
        o.nodes.push(gltf::Node { name: name.clone(), parent: Some(first + i), mesh: Some(o.meshes.len()), ..Default::default() });
        o.meshes.push(gltf::Geo { name, prims: vec![gltf::Prim { mesh: h.clone(), material: None }], ..Default::default() });
    }
    // three.js makes names unique in loading order, the scene first: a node of its name would come out as name_1
    if o.nodes.iter().any(|n| n.name == o.name) { o.name.clear(); }
    // the size without pixels first, so that only images are encoded again on the way down the ladder
    let tiny = img::png_encode(&Image::new(1, 1, 3));
    o.images = s.pics.iter().map(|p| gltf::Img { name: p.name.clone(), mime: "image/png".into(), bytes: tiny.clone() }).collect();
    o.transform(&gltf::axes(&c.export.up, &c.export.forward, c.export.scale)?, &a.points.iter().map(String::as_str).collect::<Vec<_>>())?;
    let e = &c.export;
    let opts = gltf::WriteOpts { meshopt: e.meshopt, quantize: e.quantize != Quantize::None, quantize_pos: e.quantize == Quantize::All, declare_quantization: e.declare_quantize, optimize: true, attrs: e.attrs, extras: e.extras, ..gltf::WriteOpts::plain() };
    // the last few bytes are the difference between names and lengths in the JSON
    let rest = gltf::write(&o, &opts)?.len() + 64 * s.pics.len() - tiny.len() * s.pics.len();
    let small: Vec<(usize, Cow<Image>)> = s.pics.iter().map(|p| (p.kind, match lod { Some(k) if k < 1.0 => Cow::Owned(shrink(p, k)), _ => Cow::Borrowed(&p.px) })).collect();
    run.step("write")?;
    let cap = if ctx.draft { 0.0 } else { cap };
    let mut rest = rest;
    let warned = run.warns.len();
    let (images, q, bytes) = loop {
        let (images, q) = fit(&small, rest, cap, if lod.is_none() { &c.quality } else { &c.lod_quality }, file, c, run)?;
        for (i, (mime, _, bytes)) in o.images.iter_mut().zip(&images) { i.mime = (*mime).into(); i.bytes.clone_from(bytes); }
        let bytes = gltf::write(&o, &opts)?;
        // `rest` was an estimate: what the file is over it counts too, unless `fit` has already given up
        let over = bytes.len() as f32 - cap * 1000.0;
        if cap <= 0.0 || over <= 0.0 || run.warns.len() > warned { break (images, q, bytes); }
        rest += over.ceil() as usize;
    };
    let maps = Json::Obj(s.pics.iter().zip(&small).zip(&images).map(|((p, s), i)| (p.name.clone(), Json::obj([("w", s.1.w.into()), ("h", s.1.h.into()), ("kb", (i.2.len() as f64 / 1000.0).into())]))).collect());
    run.step("images")?;
    let report = Json::obj([("name", file.into()), ("kb", (bytes.len() as f64 / 1000.0).into()), ("tris", total.into()), ("nodes", tris), ("quality", if images_vary(c) && !s.pics.is_empty() { q.into() } else { Json::Null }), ("maps", maps)]);
    Ok((bytes, report))
}
fn images_vary(c: &Class) -> bool { c.export.webp || !c.export.png }

/// The images of a texture set as files.
pub(crate) fn files(id: &str, maps: [Option<Image>; 4], c: &Class, ctx: &Ctx, run: &mut Run) -> Res<(Vec<(String, Vec<u8>)>, Json)> {
    let pics: Vec<(usize, Image)> = maps.into_iter().enumerate().filter_map(|(k, m)| Some((k, m?))).collect();
    let (list, q) = fit(&pics, 0, if ctx.draft { 0.0 } else { c.cap_kb }, &c.quality, id, c, run)?;
    let mut report = vec![];
    let out = list.into_iter().zip(&pics).map(|((_, ext, bytes), (k, px))| {
        let name = crate::fill(&c.names.map, &[("id", id), ("map", KINDS[*k]), ("ext", ext), ("class", &c.name)])?;
        report.push(Json::obj([("name", name.as_str().into()), ("kb", (bytes.len() as f64 / 1000.0).into()), ("w", px.w.into()), ("h", px.h.into()), ("quality", if ext == "png" { Json::Null } else { q.into() })]));
        Ok((name, bytes))
    }).collect::<Res<Vec<_>>>()?;
    Ok((out, Json::Arr(report)))
}

/// Whether the parts cut anything out.
pub(crate) fn any_clear(mats: &[Mat]) -> bool { mats.iter().any(clear) }

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn a_map_shrinks_in_bands_as_it_does_whole() {
        for (w, h, ch, k) in [(96, 80, 3, 0.5), (64, 160, 4, 0.25), (60, 90, 3, 0.7)] {
            let px = Image { w, h, ch, px: (0..w * h * ch).map(|i| (i * 7919 % 251) as u8).collect() };
            let size = |n: usize| (n as f32 * k).round() as usize;
            let whole = img::resize_with(&img::to_f32(&px, true), size(w), size(h), Filter::Box, Sampling { wrap: false, alpha_weighted: ch == 4 });
            let got = shrink(&Pic { name: String::new(), kind: 0, px }, k);
            assert!((got.w, got.h) == (size(w), size(h)) && got.px == img::to_u8(&whole, true).px, "{w}x{h}");
        }
    }
}
