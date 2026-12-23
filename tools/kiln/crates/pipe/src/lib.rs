//! The asset pipeline: parts, materials, modules, a rig and clips in; GLB files, LODs or texture sets and a report out.
//! [`Profile`] holds a project's settings, [`Asset`] what a script made, [`build`] turns one into files. Nothing here knows a game:
//! budgets, map sizes, axes, compression and names all come from the [`Class`].
mod asset;
mod bakery;
mod low;
mod profile;
mod ship;
mod sprite;
pub use asset::*;
pub use profile::*;
pub use sprite::{sheet, Frame, Sheet};

use base::{bail, sys, v3, Dom, Error, Json, Mesh, Res, M4, V3};
use bakery::{High, Target};
use low::Piece;
use ship::Hang;
use std::sync::atomic::Ordering;
use std::time::Instant;

/// Times the steps, collects warnings, listens for cancel.
pub(crate) struct Run<'a> { ctx: &'a Ctx<'a>, from: Instant, start: Instant, steps: Vec<(String, f64, usize)>, warns: Vec<String> }
impl Run<'_> {
    /// ends the step that ran until now
    fn step(&mut self, name: &str) -> Res<()> {
        let s = self.from.elapsed().as_secs_f64();
        self.from = Instant::now();
        let mb = sys::peak_mem() >> 20;
        match self.steps.iter_mut().find(|e| e.0 == name) { Some(e) => { e.1 += s; e.2 = mb; } None => self.steps.push((name.into(), s, mb)) }
        if let Some(log) = self.ctx.log { log(&format!("{name} {s:.3} s, peak {mb} MB")); }
        if self.ctx.cancel.is_some_and(|c| c.load(Ordering::Relaxed)) { bail!("cancelled after {name}"); }
        Ok(())
    }
    fn warn(&mut self, s: String) { if let Some(log) = self.ctx.log { log(&format!("warning: {s}")); } self.warns.push(s); }
    fn close(self, head: Json) -> Json {
        let ms = |s: f64| Json::from((s * 1e4).round() / 1e4);
        let mut r = head;
        r.set("warnings", Json::Arr(self.warns.into_iter().map(Json::from).collect()));
        r.set("steps", Json::Obj(self.steps.into_iter().map(|(n, s, mb)| (n, Json::obj([("s", ms(s)), ("peak_mb", mb.into())]))).collect()));
        r.set("seconds", ms(self.start.elapsed().as_secs_f64()));
        r.set("peak_mb", sys::peak_mem() >> 20);
        r
    }
}

/// `{key}` in a name template; an unknown key is an error.
pub(crate) fn fill(name: &str, with: &[(&str, &str)]) -> Res<String> {
    let mut out = String::new();
    let mut rest = name;
    while let Some(a) = rest.find('{') {
        let Some(b) = rest[a..].find('}') else { bail!("name template {name:?} has a {{ without }}") };
        let key = &rest[a + 1..a + b];
        let Some(v) = with.iter().find(|w| w.0 == key) else { return Err(unknown(&format!("name template {name:?}: placeholder"), key, &with.iter().map(|w| w.0).collect::<Vec<_>>())) };
        out += &rest[..a]; out += v.1;
        rest = &rest[a + b + 1..];
    }
    Ok(out + rest)
}

/// Where every node stands, how it hangs in the scene, and which nodes never move against each other.
fn layout(a: &Asset) -> Res<(Vec<M4>, Vec<Hang>, Vec<usize>)> {
    let bone = |n: &str| a.rig.as_ref().and_then(|r| r.bones().iter().position(|b| b.name == n));
    let mut parent = vec![None; a.nodes.len()];
    for (i, n) in a.nodes.iter().enumerate() {
        if n.name.is_empty() { bail!("node {i} has no name"); }
        if a.nodes[..i].iter().any(|m| m.name == n.name) { bail!("two nodes are named {:?}", n.name); }
        if bone(&n.name).is_some() { bail!("node {:?} has the name of a bone", n.name); }
        if !(n.at.finite() && n.scale.finite() && [n.rot.x, n.rot.y, n.rot.z, n.rot.w].iter().all(|v| v.is_finite())) { bail!("node {}: its transform holds a value that is not a number", n.name); }
        if n.scale.x * n.scale.y * n.scale.z == 0.0 { bail!("node {}: a scale of 0 leaves nothing to build", n.name); }
        if let Some(p) = &n.parent {
            parent[i] = a.nodes.iter().position(|m| m.name == *p);
            if parent[i].is_none() && bone(p).is_none() {
                let known: Vec<&str> = a.nodes.iter().map(|m| &m.name[..]).chain(a.rig.iter().flat_map(|r| r.bones().iter().map(|b| &b.name[..]))).collect();
                return Err(unknown(&format!("node {}: parent", n.name), p, &known));
            }
        }
    }
    let (mut world, mut hang, mut group) = (vec![], vec![], vec![]);
    for (i, n) in a.nodes.iter().enumerate() {
        let (mut m, mut k, mut steps, mut g, mut stuck) = (n.m4(), i, 0, i, n.fixed);
        while let Some(p) = parent[k] {
            if stuck { g = p; stuck = a.nodes[p].fixed; }
            m = a.nodes[p].m4() * m;
            k = p; steps += 1;
            if steps > a.nodes.len() { bail!("node {} is its own ancestor", n.name); }
        }
        world.push(m); group.push(g);
        hang.push(match &n.parent { None if a.rig.is_some() && (n.part.is_some() || a.puts.iter().any(|p| p.node == n.name)) => Hang::Skin, Some(p) if parent[i].is_none() => Hang::Bone(bone(p).unwrap()), _ => Hang::Node });
    }
    Ok((world, hang, group))
}

fn header(a: &Asset, c: &Class, ctx: &Ctx) -> Json { Json::obj([("id", a.id.as_str().into()), ("class", c.name.as_str().into()), ("draft", ctx.draft.into())]) }
fn sizes(c: &Class, ctx: &Ctx) -> [u32; 4] { c.maps.map(|m| if ctx.draft { (m / 4).max(m.min(16)) } else { m }) }

/// Builds an asset with the settings of a class. Errors that start with "over budget:" mean a limit was passed, all others a mistake.
/// The same input gives the same bytes, whatever the number of threads.
pub fn build(a: &Asset, c: &Class, ctx: &Ctx) -> Res<Built> {
    if a.id.is_empty() || a.id.contains(['/', '\\', ':', '*', '?', '"', '<', '>', '|']) || a.id.starts_with('.') || a.id.chars().any(char::is_control) { bail!("asset id {:?} must work as a file name", a.id); }
    let mut run = Run { ctx, from: Instant::now(), start: Instant::now(), steps: vec![], warns: vec![] };
    let b = match a.kind { Kind::Mesh => mesh(a, c, &mut run), Kind::Texture { size, tile } => texture(a, size, tile, c, &mut run) };
    let (files, head) = b.map_err(|e| Error(if e.0.starts_with("over budget:") { format!("{} ({})", e.0, a.id) } else { format!("{}: {}", a.id, e.0) }))?;
    for (i, f) in files.iter().enumerate() { if files[..i].iter().any(|g| g.0 == f.0) { bail!("{}: two files are named {:?}; check the \"names\" templates", a.id, f.0); } }
    Ok(Built { files, report: run.close(head) })
}

type Files = (Vec<(String, Vec<u8>)>, Json);

/// Attributes that end nowhere: not exported, and read by no material and no step of the build.
fn unread(a: &Asset) -> Vec<&str> {
    let parts: Vec<&Part> = a.nodes.iter().filter_map(|n| n.part.as_ref()).chain(a.modules.iter().map(|m| &m.1)).collect();
    // the second line is what the shape library leaves on its meshes
    let used = |n: &str| matches!(n, "mat" | "uv" | "normal" | "tangent" | "color" | "joints" | "weights" | "rest" | "dens" | "full"
        | "id" | "n" | "poly" | "loc" | "piece" | "along" | "fin" | "skin") || n.starts_with('_')
        || a.points.iter().any(|p| p == n) || parts.iter().any(|q| q.mats.iter().any(|m| bakery::reads(m, n)));
    let mut out: Vec<&str> = parts.iter().flat_map(|q| q.high.attrs.iter().chain(if let Low::Given(m) = &q.low { &m.attrs[..] } else { &[] })).filter(|a| a.data.iter().any(|v| *v != 0.0)).map(|a| &a.name[..]).filter(|n| !used(n)).collect();
    out.sort_unstable();
    out.dedup();
    out
}

fn mesh(a: &Asset, c: &Class, run: &mut Run) -> Res<Files> {
    let ctx = run.ctx;
    if !c.stray.is_empty() { run.warn(format!("it has the built-in class \"prop\", which kiln.json does not define; give it cls= one of: {}", c.stray.join(", "))); }
    let (world, hang, groups) = layout(a)?;
    if !a.clips.is_empty() && a.rig.is_none() { bail!("it has clips but no rig; clips move bones, so give moving props a rig too"); }
    for (i, (n, _)) in a.modules.iter().enumerate() { if a.modules[..i].iter().any(|m| m.0 == *n) { bail!("two modules are named {n:?}"); } }
    for p in &a.puts {
        if !a.modules.iter().any(|m| m.0 == p.module) { return Err(unknown("module", &p.module, &a.modules.iter().map(|m| &m.0[..]).collect::<Vec<_>>())); }
        if !a.nodes.iter().any(|n| n.name == p.node) { return Err(unknown("node of a put:", &p.node, &a.nodes.iter().map(|n| &n.name[..]).collect::<Vec<_>>())); }
        if !p.xf.0.iter().flatten().all(|v| v.is_finite()) || low::scale(&p.xf) < 1e-9 { bail!("module {} is placed in {} with a transform that is not finite or flattens it", p.module, p.node); }
    }
    let mut p: Vec<Piece> = vec![];
    let parts = a.nodes.iter().enumerate().filter_map(|(i, n)| Some((&n.name, n.part.as_ref()?, world[i], groups[i], hang[i] == Hang::Skin, 1, false)))
        .chain(a.modules.iter().enumerate().map(|(i, (n, q))| (n, q, M4::ID, a.nodes.len() + i, false, a.puts.iter().filter(|u| u.module == *n).count(), true)));
    for (name, part, place, group, skinned, count, module) in parts {
        if count == 0 { run.warn(format!("module {name} is never placed")); continue; }
        let low = low::start(name, part, c)?;
        if low::inside_out(&low) { run.warn(format!("{name}: its faces point inward (inside out); flip their winding")); }
        let mat0 = p.last().map_or(0, |q| q.mat0 + q.part.mats.len());
        p.push(Piece { name: name.clone(), part, place, group, skinned, count, module, low, mat0 });
    }
    let lost = if c.export.attrs { unread(a) } else { vec![] };
    if !lost.is_empty() { run.warn(format!("vertex attributes that are not in the file and that no material reads: {}; only names that start with _ are exported, so write m['_{}'] to ship one", lost.join(", "), lost[0])); }
    if p.is_empty() { bail!("there is nothing to build: no node has a part and no module is placed"); }
    needs(a, c)?;
    run.step("start")?;
    low::lows(&mut p, c, run)?;

    let size = sizes(c, ctx);
    let big = *size.iter().max().unwrap();
    let baked = big > 0 && p.iter().any(|q| q.part.mats.iter().any(|m| matches!(m.to, To::Texture)));
    let pack = if baked { bakery::unwrap(&mut p, big, c)? } else { None };
    run.step("unwrap")?;
    for q in &mut p {
        let loose: Vec<bool> = (0..q.low.tri.len()).map(|f| !bakery::textured(q, f)).collect();
        // normals that came with a finished mesh are someone's intent
        let keep = matches!(q.part.low, Low::Same | Low::Given(_)) && q.part.shade_deg.is_none() && q.low.attr("normal").is_some_and(|n| n.n == 3 && n.dom != Dom::Face);
        if keep { if size[1] > 0 || c.export.tangents { if q.low.attr("uv").is_some() { let t = geo::tangents(&q.low)?; q.low.set("tangent", Dom::Corner, 4, t); } } }
        else { low::shade(&mut q.low, q.part.shade_deg.unwrap_or(c.shade_deg), size[1] > 0 || c.export.tangents, |f| loose[f])?; }
        ship::paint(q, c)?;
    }
    run.step("shade")?;
    let atlas = bakery::atlas(&p, size.map(|s| (s > 0).then_some((s as usize, s as usize))), c, ctx)?;
    let baked = atlas.report.clone();
    run.step("bake")?;

    let body = ship::bodies(a, &p, &hang, &world, &groups, c, false)?;
    let count = |b: &[ship::Body]| b.iter().map(|b| b.mesh.tri.len()).sum::<usize>();
    let full = ship::level(a, &body, &p, c.tris.min(count(&body)), 0, &world, &groups, c, run)?;
    let total: usize = full.iter().map(|m| m.1.tri.len()).sum();
    if total > c.tris {
        let msg = format!("over budget: {total} triangles, the limit is {}; open edges, locked seams or given meshes kept it from going lower", c.tris);
        if c.on_cap == OnCap::Fail { bail!("{msg}"); }
        run.warn(msg);
    }
    let mut hulls = vec![];
    if c.collision > 0 { for (i, m) in full.iter().filter(|m| hang[m.0] != Hang::Skin) { hulls.push((*i, geo::hull(&m.pos, c.collision).map_err(|e| Error(format!("{}: collision hull: {e}", a.nodes[*i].name)))?)); } }
    let mut used = vec![false; p.last().unwrap().mat0 + p.last().unwrap().part.mats.len()];
    for (_, m) in &full { for f in 0..m.tri.len() { used[low::mat_of(m, f)] = true; } }
    let (mats, of, pics) = ship::materials(a, &p, &used, atlas, c)?;
    run.step("assemble")?;

    let health = |m: &Mesh| { let h = geo::check(m); Json::obj([("verts", h.verts.into()), ("tris", h.tris.into()), ("pieces", h.components.into()), ("open_edges", h.open_edges.into()), ("nonmanifold", h.nonmanifold_edges.into()), ("flipped", h.flipped.into()), ("degenerate", h.degenerate.into())]) };
    let nodes = Json::Obj(full.iter().map(|(i, m)| (a.nodes[*i].name.clone(), health(m))).collect());
    run.step("health")?;
    let s = ship::Parts { a, hang: &hang, world: &world, mats: &mats, of: &of, pics: &pics, hulls: &hulls };
    let name = |t: &str, n: usize| fill(t, &[("id", &a.id), ("n", &n.to_string()), ("class", &c.name)]);
    let mut files = vec![];
    let mut about = vec![];
    let file = name(&c.names.file, 0)?;
    let (bytes, r) = ship::glb(&s, &full, &file, None, c.cap_kb, c, ctx, run)?;
    files.push((file, bytes)); about.push(r);
    if !ctx.draft && !c.lod.is_empty() {
        let body = ship::bodies(a, &p, &hang, &world, &groups, c, true)?;
        let (mut shrunk, mut before) = (1.0, total);
        for (k, &l) in c.lod.iter().enumerate() {
            shrunk *= c.lod_size[k.min(c.lod_size.len() - 1)];
            let want = if l <= 1.0 { (total as f64 * l as f64) as usize } else { l as usize }.max(1);
            let m = ship::level(a, &body, &p, want, k + 1, &world, &groups, c, run)?;
            let got: usize = m.iter().map(|m| m.1.tri.len()).sum();
            if got == 0 { bail!("LOD {} is empty: every part has lod=False or all its faces are marked 'full'; set lod to [] for this asset", k + 1); }
            if got * 10 > before * 9 { run.warn(format!("LOD {} saves next to nothing: {got} triangles after {before}; set lod to [] for an asset this simple, or give it more triangles to lose", k + 1)); }
            else if got as f32 > want as f32 * 1.05 + 24.0 { run.warn(format!("LOD {} has {got} triangles instead of {want}; open edges, texture seams and at least 12 per node keep it from going lower", k + 1)); }
            before = got;
            run.step("lod")?;
            let file = name(&c.names.lod, k + 1)?;
            let (bytes, r) = ship::glb(&s, &m, &file, Some(shrunk), c.lod_cap_kb[k.min(c.lod_cap_kb.len() - 1)], c, ctx, run)?;
            files.push((file, bytes)); about.push(r);
        }
    }
    let mut head = header(a, c, ctx);
    head.set("tris", total); head.set("nodes", nodes); head.set("files", Json::Arr(about));
    if let Some((u, over, long)) = pack {
        head.set("atlas", Json::obj([("fill_pct", ((u.fill * 1000.0).round() / 10.0).into()), ("px_per_m", u.px_per_m.into()), ("overlaps", u.overlaps.into())]));
        // one endless chart sets the scale of all the others
        if u.fill < 0.15 || u.fill < 0.5 && long.0 > 0.8 { run.warn(format!("only {:.0}% of the atlas is used, so the textures are coarse: the longest chart, of {}, spans {:.0}% of its side and sets the scale of all others; split that part into shorter meshes, or give it less density", u.fill * 100.0, long.1, long.0 * 100.0)); }
        if u.overlaps > 0 { run.warn(format!("{} texels of the atlas belong to more than one triangle: the uv that came with {} overlap; have them unwrapped anew (uv='new')", u.overlaps, over.join(", "))); }
    }
    if baked != Json::Null {
        if baked.get("miss_pct").and_then(Json::num).unwrap_or(0.0) > 1.0 && !p.iter().any(|q| ship::any_clear(&q.part.mats)) { run.warn(format!("{}% of the texels met no high surface: raise cage or depth", baked.get("miss_pct").unwrap().dump())); }
        head.set("bake", baked);
    }
    if let Some(r) = &a.rig { head.set("rig", Json::obj([("joints", r.len().into()), ("clips", Json::Obj(a.clips.iter().map(|c| (c.name.clone(), Json::obj([("seconds", c.duration().into()), ("loop", c.looping.into())]))).collect()))])); }
    Ok((files, head))
}

/// What the class says a finished asset must have.
fn needs(a: &Asset, c: &Class) -> Res<()> {
    let bones = a.rig.iter().flat_map(|r| r.bones().iter().map(|b| &b.name));
    let have: Vec<&String> = a.nodes.iter().map(|n| &n.name).chain(bones).collect();
    if let Some(n) = c.need.nodes.iter().find(|n| !have.contains(n)) { bail!("class {} needs a node named {n:?}", c.name); }
    if !c.need.clips.is_empty() {
        let (want, got): (Vec<_>, Vec<_>) = (c.need.clips.iter().collect(), a.clips.iter().map(|c| &c.name).collect());
        if let Some(n) = want.iter().find(|n| !got.contains(n)) { bail!("class {} needs a clip named {n:?}", c.name); }
        if let Some(n) = got.iter().find(|n| !want.contains(n)) { bail!("clip {n:?} is not one class {} knows: {}", c.name, c.need.clips.join(", ")); }
    }
    let joints = a.rig.as_ref().map_or(0, |r| r.len());
    if c.need.joints > 0 && joints > c.need.joints { bail!("over budget: {joints} joints, class {} allows {}", c.name, c.need.joints); }
    Ok(())
}

fn texture(a: &Asset, size: [f32; 2], tile: bool, c: &Class, run: &mut Run) -> Res<Files> {
    let ctx = run.ctx;
    let [w, h] = size;
    if !(w > 0.0 && h > 0.0 && w.is_finite() && h.is_finite() && (w / h).max(h / w) <= 64.0) { bail!("a texture of {w} x {h} metres cannot be made: both sides must be above 0, and one at most 64 times the other"); }
    if a.rig.is_some() || !a.puts.is_empty() { bail!("a texture is made of plain nodes; it takes no rig and no placed modules"); }
    let (world, _, _) = layout(a)?;
    let parts: Vec<(&Node, &Part, M4)> = a.nodes.iter().zip(&world).filter_map(|(n, w)| Some((n, n.part.as_ref()?, *w))).collect();
    if parts.is_empty() { bail!("there is nothing to bake: no node has a part"); }
    let (mut highs, mut rects) = (vec![], Json::Obj(vec![]));
    let (mut top, mut deep) = (0.0f32, 0.0f32);
    for (n, part, at) in &parts {
        low::start(&n.name, &Part { low: Low::Same, ..(*part).clone() }, c)?;
        if let Some(m) = part.mats.iter().find(|m| !matches!(m.to, To::Texture)) { bail!("{} needs to='texture' to be baked into an image", bakery::called(m, &n.name)); }
        let (lo, hi) = part.high.pos.iter().fold((V3::splat(f32::MAX), V3::splat(f32::MIN)), |s, p| { let p = at.point(*p); (s.0.min(p), s.1.max(p)) });
        top = top.max(hi.z); deep = deep.max(-lo.z);
        rects.set(&n.name, vec![lo.x / w, lo.y / h, hi.x / w, hi.y / h]);
        let pad = if tile { c.bake.ao_radius } else { f32::MAX };
        for (i, j) in (-1..=1).flat_map(|i| (-1..=1).map(move |j| (i, j))) {
            let (dx, dy) = (i as f32 * w, j as f32 * h);
            // copies of what crosses a border, close enough to be seen or to shade
            if (i, j) != (0, 0) && !(tile && lo.x + dx < w + pad && hi.x + dx > -pad && lo.y + dy < h + pad && hi.y + dy > -pad) { continue; }
            highs.push(High { name: &n.name, mesh: &part.high, mats: &part.mats, at: M4::trs(v3(dx, dy, 0.0), base::Quat::ID, V3::splat(1.0)) * *at });
        }
    }
    run.step("start")?;
    let mut quad = Mesh::new(vec![v3(0.0, 0.0, 0.0), v3(w, 0.0, 0.0), v3(w, h, 0.0), v3(0.0, h, 0.0)], vec![[0, 1, 2], [0, 2, 3]]);
    quad.set("uv", Dom::Vert, 2, vec![0.0, 0.0, 1.0, 0.0, 1.0, 1.0, 0.0, 1.0]);
    quad.set("normal", Dom::Vert, 3, [0.0, 0.0, 1.0].repeat(4));
    quad.set("tangent", Dom::Vert, 4, [1.0, 0.0, 0.0, 1.0].repeat(4));
    let slack = (w.max(h) * 1e-3).max(1e-4);
    let side = |s: u32| (s > 0).then(|| { let f = |k: f32| ((s as f32 * k / 4.0).round() as usize * 4).max(4); (f((w / h).min(1.0)), f((h / w).min(1.0))) });
    let alpha = parts.iter().any(|p| ship::any_clear(&p.1.mats));
    let mut c2 = c.clone();
    c2.bake.margin_px = 0;
    let atlas = bakery::bake(&highs, &[Target { mesh: quad, cage: top + slack, depth: deep + slack, alpha }], sizes(c, ctx).map(side), None, &c2, ctx)?;
    run.step("bake")?;
    let (mut head, report) = (header(a, c, ctx), atlas.report);
    if report.get("miss_pct").and_then(Json::num).unwrap_or(0.0) > 0.0 && !alpha { run.warn("some texels show nothing: close the ground, or give a material an alpha mode to bake them transparent".into()); }
    let (files, about) = ship::files(&a.id, atlas.maps, c, ctx, run)?;
    run.step("images")?;
    head.set("files", about); head.set("bake", report); head.set("size_m", vec![w, h]); head.set("rects", rects);
    if atlas.strength > 0.0 { head.set("emissive_strength", atlas.strength); }
    Ok((files, head))
}

#[cfg(test)]
mod tests;
