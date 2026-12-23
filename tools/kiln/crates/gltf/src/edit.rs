//! Scene edits. They keep every index table consistent; an edit that would silently change the picture is an error instead.
use crate::*;
use base::{bail, par, v3, Dom, Error, Res};
use std::collections::HashMap;

/// The turn from authoring space (z up, front -y, metres) to the axes a project wants, with a scale. Axes are "+x" "-x" ... "-z";
/// glTF viewers and engines expect up "+y", forward "+z".
pub fn axes(up: &str, forward: &str, scale: f32) -> Res<M4> {
    let axis = |s: &str| -> Res<V3> {
        let (sign, name) = match s.strip_prefix('-') { Some(n) => (-1.0, n), None => (1.0, s.strip_prefix('+').unwrap_or(s)) };
        Ok(match name { "x" | "X" => v3(sign, 0.0, 0.0), "y" | "Y" => v3(0.0, sign, 0.0), "z" | "Z" => v3(0.0, 0.0, sign), _ => bail!("axis {s:?} must be one of +x -x +y -y +z -z") })
    };
    let (u, f) = (axis(up)?, axis(forward)?);
    if u.dot(f) != 0.0 { bail!("up {up} and forward {forward} must be different axes"); }
    if !(scale.is_finite() && scale > 0.0) { bail!("export scale must be above 0, got {scale}"); }
    let col = |v: V3| [v.x * scale, v.y * scale, v.z * scale, 0.0];
    Ok(M4([col(u.cross(f)), col(-f), col(u), [0.0, 0.0, 0.0, 1.0]]))
}

fn cols(m: &M4) -> [V3; 3] { std::array::from_fn(|i| v3(m.0[i][0], m.0[i][1], m.0[i][2])) }
fn det(m: &M4) -> f32 { let [a, b, c] = cols(m); a.cross(b).dot(c) }
/// `M4::decompose` that also takes axes scaled to zero
pub(crate) fn decompose(m: &M4) -> (V3, Quat, V3) {
    let c = cols(m);
    let zero = c.map(|c| c.len() < 1e-20);
    if zero == [false; 3] { return m.decompose(); }
    let mut o = c.map(V3::norm);
    if zero == [true; 3] { o = cols(&M4::ID); }
    for i in 0..3 { // the first kept axis fixes the others when they are all gone
        let (j, k) = ((i + 1) % 3, (i + 2) % 3);
        if zero[i] && !zero[j] && !zero[k] { o[i] = o[j].cross(o[k]).norm(); }
        if !zero[i] && zero[j] && zero[k] { (o[j], o[k]) = o[i].frame(); }
    }
    let mut f = *m;
    for i in 0..3 { f.0[i] = [o[i].x, o[i].y, o[i].z, 0.0]; }
    let (t, r, s) = f.decompose();
    (t, r, v3(s.x * c[0].len(), s.y * c[1].len(), s.z * c[2].len()))
}
/// equal to about four digits
pub(crate) fn near(a: &M4, b: &M4) -> bool {
    let size = |r: std::ops::Range<usize>| b.0[r].iter().flatten().fold(1e-12f32, |s, v| s.max(v.abs()));
    let (lin, off) = (size(0..3) * 1e-4, size(3..4) * 1e-4);
    (0..4).all(|c| (0..3).all(|r| (a.0[c][r] - b.0[c][r]).abs() <= if c < 3 { lin } else { off.max(lin) }))
}

/// Moves a mesh by m: positions, normals, tangents, morph deltas, and winding when m mirrors. `points` names further 3-float
/// attributes that hold positions in mesh space; other attributes stay as they are.
pub fn xform_mesh(mesh: &mut Mesh, m: &M4, points: &[&str]) {
    let (d, mirror) = (det(m).abs(), det(m) < 0.0);
    let k = d.powf(-1.0 / 3.0);
    par::chunks(&mut mesh.pos, 8192, |_, p| for p in p { *p = m.point(*p) });
    for a in &mut mesh.attrs {
        let (morph, kind) = morph(&a.name).map_or((false, a.name.as_str()), |m| (true, m.1));
        let point = points.contains(&a.name.as_str());
        if a.n >= 3 && (point || matches!(kind, "normal" | "tangent") || (morph && kind == "pos")) {
            let f = |v: V3| match (kind, morph) {
                _ if point => m.point(v),
                ("normal", false) => m.normal(v).norm(),
                ("normal", true) => m.normal(v) * (k * k),
                ("tangent", false) => m.dir(v).norm(),
                ("tangent", true) => m.dir(v) * k,
                _ => m.dir(v),
            };
            let n = a.n;
            par::chunks(&mut a.data, 8192 * n, |_, d| for e in d.chunks_exact_mut(n) {
                let v = f(v3(e[0], e[1], e[2]));
                e[..3].copy_from_slice(&[v.x, v.y, v.z]);
                if mirror && n == 4 && kind == "tangent" { e[3] = -e[3]; }
            });
        }
        if mirror && a.dom == Dom::Corner { for t in a.data.chunks_exact_mut(3 * a.n) { let (b, c) = t[a.n..].split_at_mut(a.n); b.swap_with_slice(c); } }
    }
    if mirror { mesh.tri.iter_mut().for_each(|t| t.swap(1, 2)); }
}

/// the vertices in `keep`, in that order
fn pick(m: &Mesh, keep: &[u32], tri: Vec<[u32; 3]>) -> Mesh {
    let mut o = Mesh::new(keep.iter().map(|&i| m.pos[i as usize]).collect(), tri);
    for a in m.attrs.iter().filter(|a| a.dom == Dom::Vert) {
        o.set(&a.name, a.dom, a.n, keep.iter().flat_map(|&i| &a.data[i as usize * a.n..][..a.n]).copied().collect());
    }
    o
}
pub(crate) fn drop_unused_verts(m: &mut Mesh) {
    let mut map = vec![u32::MAX; m.pos.len()];
    m.tri.iter().flatten().for_each(|&i| map[i as usize] = 0);
    if !map.contains(&u32::MAX) { return; }
    let keep: Vec<u32> = (0..map.len() as u32).filter(|&i| map[i as usize] == 0).collect();
    for (n, &i) in keep.iter().enumerate() { map[i as usize] = n as u32; }
    *m = pick(m, &keep, m.tri.iter().map(|t| t.map(|i| map[i as usize])).collect());
}
/// joint 0 where the weight is 0: exporters leave anything there
pub(crate) fn clear_idle_joints(m: &mut Mesh) {
    for i in 0..m.attrs.len() {
        let Some(set) = m.attrs[i].name.strip_prefix("joints") else { continue };
        let Some(w) = m.attrs.iter().position(|a| a.name.strip_prefix("weights") == Some(set)) else { continue };
        if m.attrs[w].data.len() != m.attrs[i].data.len() { continue; }
        for k in 0..m.attrs[i].data.len() { if m.attrs[w].data[k] == 0.0 { m.attrs[i].data[k] = 0.0; } }
    }
}

/// One primitive per material: the "mat" Face attribute picks from `materials`; a mesh without it uses `materials[0]`.
/// Corner attributes must have been split into vertices first; Face attributes are used up here.
pub fn split_by_material(m: &Mesh, materials: &[Option<usize>]) -> Res<Vec<Prim>> {
    m.check()?;
    if let Some(a) = m.attrs.iter().find(|a| a.dom == Dom::Corner) { bail!("attribute {} is per corner: run geo::split_verts first", a.name); }
    let mat = m.attr("mat").filter(|a| a.dom == Dom::Face && a.n == 1);
    let mut by: Vec<Vec<u32>> = vec![vec![]; materials.len().max(1)];
    for f in 0..m.tri.len() {
        let k = mat.map_or(0.0, |a| a.data[f]);
        if !(k >= 0.0 && k.fract() == 0.0 && (k as usize) < by.len()) { bail!("triangle {f} has material index {k}, there are {} materials", materials.len()); }
        // several materials of the source may end up as one: that is one primitive, one draw call
        by[materials.iter().position(|o| *o == materials[k as usize]).unwrap_or(0)].push(f as u32);
    }
    let (mut map, mut out) = (vec![(u32::MAX, 0u32); m.pos.len()], vec![]);
    for (k, faces) in by.iter().enumerate().filter(|b| !b.1.is_empty()) {
        let mut keep = vec![];
        let tri = faces.iter().map(|&f| m.tri[f as usize].map(|i| {
            let e = &mut map[i as usize];
            if e.0 != k as u32 { *e = (k as u32, keep.len() as u32); keep.push(i); }
            e.1
        })).collect();
        out.push(Prim { mesh: pick(m, &keep, tri), material: materials.get(k).copied().flatten() });
    }
    Ok(out)
}

/// new index per old one; u32::MAX = gone
fn renumber(keep: impl Iterator<Item = bool>) -> Vec<usize> {
    let mut n = 0;
    keep.map(|k| if k { n += 1; n - 1 } else { usize::MAX }).collect()
}
fn retain<T>(v: &mut Vec<T>, map: &[usize]) { let mut i = 0; v.retain(|_| { i += 1; map[i - 1] != usize::MAX }); }

impl Scene {
    /// Index of the only node with this name.
    pub fn find(&self, name: &str) -> Res<usize> {
        let mut hit = self.nodes.iter().enumerate().filter(|n| n.1.name == name).map(|n| n.0);
        match (hit.next(), hit.next()) {
            (Some(i), None) => Ok(i),
            (Some(a), Some(b)) => bail!("nodes {a} and {b} are both named {name:?}: rename one"),
            _ => bail!("no node {name:?}; the scene has: {}", self.nodes.iter().take(60).map(|n| n.name.as_str()).collect::<Vec<_>>().join(", ")),
        }
    }
    /// Renames a node. Clips, skins and children point at it by index, so nothing else changes.
    pub fn rename(&mut self, from: &str, to: &str) -> Res<()> {
        let i = self.find(from)?;
        if from != to && self.nodes.iter().any(|n| n.name == to) { bail!("cannot rename {from:?}: a node {to:?} exists already"); }
        self.nodes[i].name = to.into();
        Ok(())
    }
    /// Node indices with every parent before its children; an error when the hierarchy is broken.
    pub fn order(&self) -> Res<Vec<usize>> {
        let n = self.nodes.len();
        let mut kids = vec![vec![]; n];
        let mut out = vec![];
        for (i, k) in self.nodes.iter().enumerate() {
            match k.parent { None => out.push(i), Some(p) if p < n => kids[p].push(i), Some(p) => bail!("node {i} {:?} has parent {p}, there are {n} nodes", k.name) }
        }
        let mut at = 0;
        while at < out.len() { out.extend_from_slice(&kids[out[at]]); at += 1; }
        if out.len() < n { bail!("the node hierarchy has a cycle"); }
        Ok(out)
    }
    /// World matrix of every node at rest.
    pub fn world(&self) -> Res<Vec<M4>> {
        let mut w = vec![M4::ID; self.nodes.len()];
        for i in self.order()? { let l = self.nodes[i].local(); w[i] = self.nodes[i].parent.map_or(l, |p| w[p] * l); }
        Ok(w)
    }
    /// Everything that must hold before a scene is used: indices in range, no cycles, matching array lengths. `read` and `write` call it.
    pub fn check(&self) -> Res<()> {
        self.order()?;
        let want = |i: Option<usize>, n: usize, what: &str| -> Res<()> { match i { Some(i) if i >= n => bail!("{what} {i} does not exist, there are {n}"), _ => Ok(()) } };
        for (i, k) in self.skins.iter().enumerate() {
            if k.joints.is_empty() || k.joints.len() > 65535 { bail!("skin {i} has {} joints", k.joints.len()); }
            if !k.ibm.is_empty() && k.ibm.len() != k.joints.len() { bail!("skin {i} has {} inverse bind matrices for {} joints", k.ibm.len(), k.joints.len()); }
            if k.ibm.iter().flat_map(|m| m.0.iter().flatten()).any(|v| !v.is_finite()) { bail!("skin {i} has an inverse bind matrix that is not finite"); }
            for &j in k.joints.iter().chain(&k.skeleton) { want(Some(j), self.nodes.len(), &format!("skin {i}: node"))?; }
        }
        for (i, g) in self.meshes.iter().enumerate() {
            for (k, p) in g.prims.iter().enumerate() {
                let here = |e: Error| Error(format!("mesh {i} {:?} primitive {k}: {e}", g.name));
                p.mesh.check().map_err(here)?;
                want(p.material, self.materials.len(), "material").map_err(here)?;
                for a in &p.mesh.attrs {
                    let pair = a.name.strip_prefix("joints").map(|k| format!("weights{k}")).or_else(|| a.name.strip_prefix("weights").map(|k| format!("joints{k}")));
                    if let Some(b) = pair.filter(|b| p.mesh.attr(b).is_none()) { return Err(here(Error(format!("joints and weights must come together: {:?} has no {b:?}", a.name)))); }
                }
                let (n, first) = (morphs(&p.mesh), morphs(&g.prims[0].mesh));
                if n != first || !(g.weights.is_empty() || g.weights.len() == n) { return Err(here(Error(format!("it has {n} morph targets, primitive 0 has {first} and the mesh {} weights: they must agree", g.weights.len())))); }
            }
        }
        for (i, n) in self.nodes.iter().enumerate() {
            let here = |e: Error| Error(format!("node {i} {:?}: {e}", n.name));
            want(n.mesh, self.meshes.len(), "mesh").and(want(n.skin, self.skins.len(), "skin")).map_err(here)?;
            if ![n.r.x, n.r.y, n.r.z, n.r.w].iter().all(|v| v.is_finite()) || !n.t.finite() || !n.s.finite() { return Err(here(Error("its transform is not finite".into()))); }
            let Some(k) = n.skin else { continue };
            let Some(m) = n.mesh else { return Err(here(Error("it has a skin but no mesh".into()))) };
            let joints = self.skins[k].joints.len() as f32;
            for p in &self.meshes[m].prims {
                if p.mesh.attr("joints").is_none() { return Err(here(Error("it has a skin, but its mesh has no joints and weights".into()))); }
                let bad = p.mesh.attrs.iter().filter(|a| a.name.starts_with("joints")).flat_map(|a| &a.data).find(|j| !(**j >= 0.0 && **j < joints));
                if let Some(j) = bad { return Err(here(Error(format!("a vertex uses joint {j}, skin {k} has {joints}")))); }
            }
        }
        let mut img = Ok(());
        for (i, m) in self.materials.iter().enumerate() {
            let mut m = m.clone();
            for t in m.slots_mut().into_iter().flatten() { img = img.and(want(Some(t.image), self.images.len(), &format!("material {i} {:?}: image", t))); }
            ext_textures(&mut m.ext, &mut |t| {
                let Some(k) = t.get("image").and_then(Json::idx) else { bail!("material {i} {:?}: a texture in ext needs \"image\"", m.name) };
                want(Some(k), self.images.len(), &format!("material {i}: image")).map(|_| true)
            })?;
        }
        img?;
        for c in &self.clips {
            for (k, h) in c.channels.iter().enumerate() {
                let here = |e: String| Error(format!("clip {:?} channel {k} ({}): {e}", c.name, h.path.gltf()));
                want(Some(h.node), self.nodes.len(), "node").map_err(|e| here(e.0))?;
                let width = match h.path.width() { Some(w) => w, None => self.nodes[h.node].mesh.and_then(|m| self.meshes[m].prims.first()).map_or(0, |p| morphs(&p.mesh)) };
                let need = h.times.len() * width * if h.interp == Interp::Cubic { 3 } else { 1 };
                if h.times.is_empty() || h.values.len() != need { return Err(here(format!("{} keys need {need} values, got {}", h.times.len(), h.values.len()))); }
                if !(h.times[0] >= 0.0 && h.times.windows(2).all(|t| t[0] < t[1]) && h.times[h.times.len() - 1].is_finite()) { return Err(here("times must start at 0 or later and increase".into())); }
                if h.values.iter().any(|v| !v.is_finite()) { return Err(here("a value is not finite".into())); }
            }
        }
        Ok(())
    }

    /// Deletes nodes with everything below them, and their animation channels. Joints of a skin still in use are an error.
    pub fn remove_nodes(&mut self, gone: &[usize]) -> Res<()> {
        let mut dead = vec![false; self.nodes.len()];
        for &g in gone { match dead.get_mut(g) { Some(d) => *d = true, None => bail!("node {g} does not exist") } }
        for i in self.order()? { if self.nodes[i].parent.is_some_and(|p| dead[p]) { dead[i] = true; } }
        let mut lost = vec![false; self.skins.len()];
        for (i, k) in self.skins.iter().enumerate() {
            let Some(&j) = k.joints.iter().find(|&&j| dead[j]) else { continue };
            if let Some(n) = self.nodes.iter().zip(&dead).find(|(n, d)| !**d && n.skin == Some(i)) { bail!("node {:?} is a joint of the skin that {:?} uses", self.nodes[j].name, n.0.name); }
            lost[i] = true;
        }
        let (map, skins) = (renumber(dead.iter().map(|d| !d)), renumber(lost.iter().map(|d| !d)));
        retain(&mut self.nodes, &map);
        retain(&mut self.skins, &skins);
        for n in &mut self.nodes { n.parent = n.parent.map(|p| map[p]); n.skin = n.skin.map(|k| skins[k]); }
        for k in &mut self.skins { k.joints.iter_mut().for_each(|j| *j = map[*j]); k.skeleton = k.skeleton.map(|j| map[j]).filter(|j| *j != usize::MAX); }
        for c in &mut self.clips { c.channels.retain(|h| map[h.node] != usize::MAX); c.channels.iter_mut().for_each(|h| h.node = map[h.node]); }
        self.clips.retain(|c| !c.channels.is_empty());
        Ok(())
    }

    /// Drops meshes, skins, materials and images nothing uses, and joins images with the same bytes. Nodes stay: an empty one may be a socket.
    pub fn remove_unused(&mut self) -> Res<()> {
        self.check()?;
        let mut used = (vec![false; self.meshes.len()], vec![false; self.skins.len()]);
        for n in &self.nodes { if let Some(m) = n.mesh { used.0[m] = true; } if let Some(k) = n.skin { used.1[k] = true; } }
        let (mm, sm) = (renumber(used.0.into_iter()), renumber(used.1.into_iter()));
        retain(&mut self.meshes, &mm);
        retain(&mut self.skins, &sm);
        for n in &mut self.nodes { n.mesh = n.mesh.map(|m| mm[m]); n.skin = n.skin.map(|k| sm[k]); }

        let mut used = vec![false; self.materials.len()];
        let mut prims: Vec<&mut Prim> = self.meshes.iter_mut().flat_map(|g| &mut g.prims).collect();
        prims.iter().filter_map(|p| p.material).for_each(|m| used[m] = true);
        let map = renumber(used.into_iter());
        prims.iter_mut().for_each(|p| p.material = p.material.map(|m| map[m]));
        retain(&mut self.materials, &map);

        let mut first: HashMap<&[u8], usize> = HashMap::new();
        let same: Vec<usize> = self.images.iter().enumerate().map(|(i, m)| *first.entry(&m.bytes).or_insert(i)).collect();
        let mut used = vec![false; same.len()];
        self.each_image(&mut |i| { used[same[i]] = true; same[i] })?;
        let map = renumber(used.into_iter());
        self.each_image(&mut |i| map[i])?;
        retain(&mut self.images, &map);
        Ok(())
    }
    /// The number here of a material of another file: copied over with its images, unless an equal one is there already.
    pub fn adopt(&mut self, from: &Scene, material: usize) -> Res<usize> {
        let mut one = Scene { materials: vec![from.materials[material].clone()], ..Default::default() };
        one.each_image(&mut |i| self.images.iter().position(|m| m.bytes == from.images[i].bytes).unwrap_or_else(|| { self.images.push(from.images[i].clone()); self.images.len() - 1 }))?;
        // the same number first: a copy of a file keeps the numbers it had
        let known = std::iter::once(material).chain(0..self.materials.len()).find(|&i| self.materials.get(i) == one.materials.first());
        Ok(known.unwrap_or_else(|| { self.materials.append(&mut one.materials); self.materials.len() - 1 }))
    }
    /// replaces every image index in the materials by f(index)
    fn each_image(&mut self, f: &mut dyn FnMut(usize) -> usize) -> Res<()> {
        for m in &mut self.materials {
            m.slots_mut().into_iter().flatten().for_each(|t| t.image = f(t.image));
            ext_textures(&mut m.ext, &mut |t| { if let Some(i) = t.get("image").and_then(Json::idx) { t.set("image", f(i)); } Ok(true) })?;
        }
        Ok(())
    }

    /// Joins primitives of the same mesh that share a material (one draw call each). Those with different attributes stay apart.
    pub fn merge_prims(&mut self) -> Res<()> {
        let key = |p: &Prim| { let mut k: Vec<_> = p.mesh.attrs.iter().map(|a| (a.name.clone(), a.n)).collect(); k.sort(); (p.material, k) };
        for g in &mut self.meshes {
            let mut groups: Vec<(_, Vec<Prim>)> = vec![];
            for p in std::mem::take(&mut g.prims) {
                let k = key(&p);
                match groups.iter_mut().find(|x| x.0 == k) { Some(x) => x.1.push(p), None => groups.push((k, vec![p])) }
            }
            for (k, mut v) in groups {
                let mesh = if v.len() == 1 { v.remove(0).mesh } else { Mesh::concat(&v.iter().map(|p| &p.mesh).collect::<Vec<_>>())? };
                g.prims.push(Prim { mesh, material: k.0 });
            }
        }
        Ok(())
    }
    /// Removes a vertex attribute by its mesh name ("tangent", "color", "_SWAY") from every primitive.
    pub fn drop_attr(&mut self, name: &str) { for p in self.meshes.iter_mut().flat_map(|g| &mut g.prims) { p.mesh.attrs.retain(|a| a.name != name); } }

    /// Moves a node's translation, rotation and scale into its mesh and its children, leaving the node at identity; nothing moves in the
    /// world. A mesh other nodes use too is copied first. `points` as in `xform_mesh`.
    pub fn bake_transform(&mut self, node: usize, points: &[&str]) -> Res<()> {
        self.check()?;
        let Some(n) = self.nodes.get(node) else { bail!("node {node} does not exist") };
        let (m, name) = (n.local(), n.name.clone());
        if det(&m) == 0.0 { bail!("cannot bake {name:?}: its scale has a zero"); }
        if n.skin.is_some() { bail!("cannot bake {name:?}: a skinned mesh ignores its node's transform; use bake_bind"); }
        if self.skins.iter().any(|k| k.joints.contains(&node)) { bail!("cannot bake {name:?}: it is a joint"); }
        let kids: Vec<usize> = (0..self.nodes.len()).filter(|&i| self.nodes[i].parent == Some(node)).collect();
        if let Some(h) = self.clips.iter().find(|c| c.channels.iter().any(|h| h.path != Path::Weights && (h.node == node || kids.contains(&h.node)))) {
            bail!("cannot bake {name:?}: clip {:?} animates it or a child", h.name);
        }
        let mut moved = vec![];
        for &k in &kids {
            let w = m * self.nodes[k].local();
            let (t, r, s) = decompose(&w);
            if !near(&M4::trs(t, r, s), &w) { bail!("cannot bake {name:?}: its uneven scale would shear the child {:?}", self.nodes[k].name); }
            moved.push((k, t, r, s));
        }
        for (k, t, r, s) in moved { let c = &mut self.nodes[k]; (c.t, c.r, c.s) = (t, r, s); }
        if let Some(mut g) = self.nodes[node].mesh {
            if self.nodes.iter().filter(|n| n.mesh == Some(g)).count() > 1 {
                self.meshes.push(self.meshes[g].clone());
                g = self.meshes.len() - 1;
                self.nodes[node].mesh = Some(g);
            }
            self.meshes[g].prims.iter_mut().for_each(|p| xform_mesh(&mut p.mesh, &m, points));
        }
        let n = &mut self.nodes[node];
        (n.t, n.r, n.s) = (V3::splat(0.0), Quat::ID, V3::splat(1.0));
        Ok(())
    }

    /// Puts the vertices of a skin's meshes where the rest pose shows them, in scene units, and takes that transform out of the inverse binds.
    /// Undoes folded position quantisation, so tolerances in metres (decimate, weld) work on a packed creature.
    pub fn bake_bind(&mut self, skin: usize, points: &[&str]) -> Res<()> {
        self.check()?;
        let Some(k) = self.skins.get(skin) else { bail!("skin {skin} does not exist") };
        let w = self.world()?;
        let ibm = if k.ibm.is_empty() { vec![M4::ID; k.joints.len()] } else { k.ibm.clone() };
        let b = w[k.joints[0]] * ibm[0];
        if let Some(i) = (0..ibm.len()).find(|&i| !near(&(w[k.joints[i]] * ibm[i]), &b)) {
            bail!("skin {skin}: joint {:?} at rest is not in its bind pose, so the mesh has no single rest shape to bake", self.nodes[k.joints[i]].name);
        }
        if det(&b) == 0.0 { bail!("skin {skin}: its bind matrices are flat"); }
        let on: Vec<usize> = self.nodes.iter().filter(|n| n.skin == Some(skin)).filter_map(|n| n.mesh).collect();
        if let Some(n) = self.nodes.iter().find(|n| n.skin != Some(skin) && n.mesh.is_some_and(|m| on.contains(&m))) { bail!("node {:?} uses the same mesh without this skin", n.name); }
        let inv = b.inv();
        self.skins[skin].ibm = ibm.iter().map(|m| *m * inv).collect();
        for (i, g) in self.meshes.iter_mut().enumerate() { if on.contains(&i) { g.prims.iter_mut().for_each(|p| xform_mesh(&mut p.mesh, &b, points)); } }
        Ok(())
    }

    /// Turns and scales the whole scene: vertices, pivots, bones, inverse binds and clips. m must be a rotation or mirror with one scale
    /// (see `axes`). Node rotations are expressed in the new axes, so a node at rest stays unrotated. `points` as in `xform_mesh`.
    pub fn transform(&mut self, m: &M4, points: &[&str]) -> Res<()> {
        self.check()?;
        let c = cols(m);
        let k = c[0].len();
        if !(k > 1e-12 && k.is_finite()) || (0..3).any(|i| (c[i].len() / k - 1.0).abs() > 1e-4 || c[i].dot(c[(i + 1) % 3]).abs() > 1e-4 * k * k) { bail!("the export transform must be a rotation or mirror with one scale"); }
        if m.0[3] != [0.0, 0.0, 0.0, 1.0] { bail!("the export transform cannot move the scene: move its root nodes"); }
        let q = c.map(|c| c / k);
        let turn = |v: V3| q[0] * v.x + q[1] * v.y + q[2] * v.z;
        let sign = if det(m) < 0.0 { -1.0 } else { 1.0 };
        let straight = q.iter().all(|c| c.abs().max_el() > 1.0 - 1e-6);
        let rot = |r: Quat| { let v = turn(v3(r.x, r.y, r.z)) * sign; Quat { x: v.x, y: v.y, z: v.z, w: r.w } };
        let size = |s: V3| -> Res<V3> {
            if straight { return Ok(q[0].abs() * s.x + q[1].abs() * s.y + q[2].abs() * s.z); }
            if (s.x - s.y).abs() + (s.x - s.z).abs() > 1e-5 * s.abs().max_el() { bail!("a node has uneven scale {s:?}, which only turns by quarter circles keep: bake_transform it first"); }
            Ok(s)
        };
        let each = |v: &mut [f32], f: &dyn Fn(V3) -> Res<V3>| -> Res<()> { for e in v.chunks_exact_mut(3) { let r = f(v3(e[0], e[1], e[2]))?; e.copy_from_slice(&[r.x, r.y, r.z]); } Ok(()) };
        // sizes can fail: do them all before anything changes
        let sizes = self.nodes.iter().map(|n| size(n.s)).collect::<Res<Vec<_>>>()?;
        for h in self.clips.iter_mut().flat_map(|c| &mut c.channels).filter(|h| h.path == Path::S) {
            if !straight { for e in h.values.chunks_exact(3) { size(v3(e[0], e[1], e[2]))?; } }
        }
        for (n, s) in self.nodes.iter_mut().zip(sizes) {
            (n.t, n.r, n.s) = (m.dir(n.t), rot(n.r), s);
            // where kiln says a last bone ends, in the bone's own space, whose axes turn too
            if let Some(v) = n.extras.get("_tail").map(|t| t.arr().iter().filter_map(|x| x.num()).map(|x| x as f32).collect::<Vec<_>>()) {
                if let [x, y, z] = v[..] { let p = m.dir(v3(x, y, z)); n.extras.set("_tail", vec![p.x, p.y, p.z]); }
            }
        }
        for h in self.clips.iter_mut().flat_map(|c| &mut c.channels) {
            match h.path {
                Path::T => each(&mut h.values, &|v| Ok(m.dir(v)))?,
                Path::S => each(&mut h.values, &size)?,
                Path::R => for e in h.values.chunks_exact_mut(4) { let r = rot(Quat { x: e[0], y: e[1], z: e[2], w: e[3] }); e.copy_from_slice(&[r.x, r.y, r.z, r.w]); },
                Path::Weights => {}
            }
        }
        let inv = m.inv();
        for b in self.skins.iter_mut().flat_map(|k| &mut k.ibm) { *b = *m * *b * inv; }
        for p in self.meshes.iter_mut().flat_map(|g| &mut g.prims) { xform_mesh(&mut p.mesh, m, points); }
        Ok(())
    }
}

/// what a morph target can hold: (name after "morphK.", glTF semantic)
pub(crate) const MORPH: [(&str, &str); 3] = [("pos", "POSITION"), ("normal", "NORMAL"), ("tangent", "TANGENT")];
/// (k, rest) of an attribute named "morphK.rest"
pub(crate) fn morph(a: &str) -> Option<(usize, &str)> { let (k, rest) = a.strip_prefix("morph")?.split_once('.')?; Some((k.parse::<u16>().ok()?.into(), rest)) }
/// number of morph targets
pub(crate) fn morphs(m: &Mesh) -> usize {
    m.attrs.iter().filter_map(|a| Some(morph(&a.name)?.0)).max().map_or(0, |k| k + 1)
}
