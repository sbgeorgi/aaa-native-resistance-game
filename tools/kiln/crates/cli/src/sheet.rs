//! Contact sheets of finished files, drawn once and kept in the cache.
use crate::run::{show, Project};
use base::{bail, hash, Error, Json, Res};
use pipe::Profile;
use std::sync::Arc;
use std::path::{Path, PathBuf};
use std::time::SystemTime;
use view::{Aim, Cell, ClipSheet, Compare, Grid, Loaded, Mode, PropSheet, Scenery, Side, What};

/// What to draw; empty lists mean the project's or the usual choice.
#[derive(Clone, Default)]
pub struct Ask { pub looks: Vec<String>, pub modes: Vec<Mode>, /** film strips of these clips only; "all" = every clip */ pub clips: Vec<String>, pub views: Vec<(String, Aim)>, /** a second file to show under the first */ pub compare: Option<PathBuf>, /** draw only this node and what hangs below it */ pub node: Option<String>, /** close-up: a point, z up as k.load has it, and how much to frame around it */ pub at: Option<[f32; 4]> }
impl Ask {
    pub fn at(s: &str) -> Res<[f32; 4]> {
        let v: Vec<f32> = s.split(',').filter_map(|w| w.trim().parse().ok().filter(|v: &f32| v.is_finite())).collect();
        match v[..] { [x, y, z, size] if size > 0.0 && s.split(',').count() == 4 => Ok([x, y, z, size]), _ => bail!("--at {s:?}: write x,y,z,size: the point (z up, as k.load) and how much to frame around it, as 0,0,1.5,0.4") }
    }
    pub fn view(words: Vec<String>) -> Res<Vec<(String, Aim)>> { words.into_iter().map(|w| Ok((w.clone(), Aim::parse(&w)?))).collect() }
}

/// The report of the asset a file is named after (`crate-lod1` and `tile-normal` are their asset's), else null.
pub fn report_of(p: &Project, stem: &str) -> Json {
    let mut s = stem;
    loop {
        let found = std::fs::read_to_string(p.dir("report").join(format!("{s}.json"))).ok().and_then(|t| Json::parse(&t).ok()).filter(|j| j.get("class").is_some());
        if let Some(j) = found { return j; }
        let Some((a, _)) = s.rsplit_once('-') else { return Json::Null };
        s = a;
    }
}
/// Units of a finished file to a metre: `export.scale` of the asset's class, else of the project.
pub fn scale(p: &Project, about: &Json) -> f32 {
    let class = about.get("class").and_then(|c| p.profile.class(c.str()?).ok()).map(|c| c.export.scale);
    class.or_else(|| Some(p.profile.json.get("export")?.get("scale")?.num()? as f32)).filter(|s| *s > 0.0).unwrap_or(1.0)
}

/// Finished pictures as JPEG: what the name of the file ends in, and the bytes.
pub struct Drawn { pub pictures: Vec<(String, Vec<u8>)>, pub notes: Vec<String> }

fn looks(p: &Project, ask: &Ask) -> Vec<String> {
    if !ask.looks.is_empty() { return ask.looks.clone(); }
    let own = p.profile.json.get("sheet").and_then(|s| s.get("look")).map_or(vec![], |l| match l.str() { Some(s) => vec![s.into()], None => l.arr().iter().filter_map(|s| s.str().map(String::from)).collect() });
    if own.is_empty() { vec!["studio".into()] } else { own }
}
/// The profile that has the look: the file's project's, else that of the folder the command runs in.
fn owner(p: &Project, look: &str) -> Arc<Profile> {
    let has = |p: &Profile| p.json.get("looks").and_then(|l| l.get(look)).is_some();
    if has(&p.profile) || view::LOOKS.contains(&look) { return p.profile.clone(); }
    std::env::current_dir().ok().and_then(|d| Project::of(&d).ok()).filter(|h| has(&h.profile)).map_or_else(|| p.profile.clone(), |h| h.profile)
}
/// Only the node called `name`, and what hangs below it, keeps its mesh.
fn only(mut s: gltf::Scene, name: &str, file: &str) -> Res<gltf::Scene> {
    let Some(top) = s.nodes.iter().position(|n| n.name == name) else { bail!("{file}: no node '{name}'{}", script::suggest(name, s.nodes.iter().map(|n| &n.name[..]), true)) };
    let mut keep = vec![false; s.nodes.len()];
    for i in s.order()? { keep[i] = i == top || s.nodes[i].parent.is_some_and(|p| keep[p]); }
    for (n, keep) in s.nodes.iter_mut().zip(keep) { if !keep { (n.mesh, n.skin) = (None, None); } }
    Ok(s)
}
/// `walk@0.4` poses the pictures at that second instead of drawing strips of the clip.
fn pose(clips: &[String]) -> Res<Option<(&str, f32)>> {
    let Some(c) = clips.iter().find(|c| c.contains('@')) else { return Ok(None) };
    match c.rsplit_once('@').and_then(|(n, t)| Some((n, t.parse::<f32>().ok().filter(|t| t.is_finite())?))) {
        Some(p) if clips.len() == 1 => Ok(Some(p)),
        _ => bail!("--clip {c:?}: a pose is one name@seconds on its own, as walk@0.4"),
    }
}
/// sheets are drawn of y up, +z front, whatever the file's axes are
fn turn(p: &Project, about: &Json) -> Option<base::M4> { kit::to_usual_axes(&p.profile, about.get("class").and_then(|c| c.str())) }
fn key(p: &Project, name: &str, files: &[(&str, &[u8])], ask: &Ask, about: &Json) -> String {
    let mut words = vec!["sheet".to_string(), name.into(), looks(p, ask).join(","), ask.clips.join(",")];
    words.push(format!("{} {} {:?}", scale(p, about), about.get("rects").is_some(), turn(p, about).map(|t| t.0)));
    words.push(ask.views.iter().map(|v| &v.0[..]).collect::<Vec<_>>().join(","));
    words.extend(ask.compare.iter().map(|f| format!("{} {}", f.display(), std::fs::read(f).map_or(String::new(), |b| hash::hash(&b)))));
    words.extend(ask.modes.iter().map(|m| m.name().into()));
    words.push(format!("{:?} {:?}", ask.node, ask.at));
    words.extend(looks(p, ask).iter().map(|l| owner(p, l).json.get("looks").map_or(String::new(), |j| j.dump())));
    words.extend(files.iter().map(|f| hash::hash(f.1)));
    p.key(&words.iter().map(|w| &w[..]).collect::<Vec<_>>())
}
/// The sheets from the cache.
pub fn find(p: &Project, name: &str, files: &[(&str, &[u8])], ask: &Ask, about: &Json) -> Option<Drawn> {
    let v = p.store.get(&key(p, name, files, ask, about))?;
    let pictures = v.get("pictures")?.items().iter().map(|(n, h)| Some((n.clone(), p.store.bytes(h.str()?)?))).collect::<Option<_>>()?;
    Some(Drawn { pictures, notes: v.get("notes")?.arr().iter().filter_map(|n| n.str().map(String::from)).collect() })
}

/// The sheets of one asset: its GLB, its LODs after it, or its images. `about`: its report, else null.
pub fn draw(p: &Project, name: &str, files: &[(&str, &[u8])], ask: &Ask, about: &Json, cached: bool) -> Res<Drawn> {
    if let Some(d) = cached.then(|| find(p, name, files, ask, about)).flatten() { return Ok(d); }
    let conf = p.profile.json.get("sheet");
    let looks = looks(p, ask);
    let since = SystemTime::now();
    let mut reads = vec![];
    let jpg = |im: &base::Image| view::encode(im, view::Format::Jpeg, 90.0);
    let mut pictures = vec![];
    let mut notes = vec![];
    if files.iter().any(|f| f.1.starts_with(b"glTF") || f.0.ends_with(".gltf")) {
        let turn = turn(p, about);
        let turned = |mut s: gltf::Scene| -> Res<gltf::Scene> { if let Some(t) = &turn { s.transform(t, &[])?; } Ok(s) };
        let scenes = files.iter().filter(|f| f.1.starts_with(b"glTF") || f.0.ends_with(".gltf")).map(|f| gltf::read(f.1).map_err(|e| Error(format!("{}: {e}", f.0))).and_then(turned).and_then(|s| match &ask.node { Some(n) => only(s, n, &f.0), None => Ok(s) })).collect::<Res<Vec<_>>>()?;
        let models = scenes.iter().map(Loaded::new).collect::<Res<Vec<_>>>()?;
        let lods: Vec<_> = models[1..].iter().map(|m| (m, 0)).collect();
        let front_deg = 0.0;
        let figure = match conf.and_then(|s| s.get("scale_ref")?.str()) {
            None => None,
            Some(f) => { let f = p.profile.root.join(f); reads.push(f.clone()); Some(std::fs::read(&f).map_err(Error::from).and_then(|b| gltf::read(&b)).and_then(turned).map_err(|e| Error(format!("sheet.scale_ref {}: {e}", f.display())))?) }
        };
        let figure = match &figure { Some(s) => Some(Loaded::new(s)?), None => None };
        notes = models[0].notes.clone();
        let other = match &ask.compare {
            None => None,
            Some(f) => {
                let b = std::fs::read(f).map_err(|e| Error(format!("cannot read {}: {e}", f.display())))?;
                reads.push(std::path::absolute(f)?);
                let s = gltf::read(&b).map_err(|e| Error(format!("{}: {e}", f.display()))).and_then(turned)?;
                Some((match &ask.node { Some(n) => only(s, n, &show(f))?, None => s }, b.len(), show(f)))
            }
        };
        let clip = pose(&ask.clips)?;
        let strips: &[String] = if clip.is_some() { &[] } else { &ask.clips };
        let clips: Vec<&str> = if strips.iter().any(|c| c == "all") { vec![] } else { strips.iter().map(|c| &c[..]).collect() };
        let known: Vec<&str> = scenes[..1].iter().chain(other.iter().map(|o| &o.0)).flat_map(|s| &s.clips).map(|c| &c.name[..]).collect();
        for c in clips.iter().chain(clip.as_ref().map(|c| &c.0)) { if !known.contains(c) { bail!("no clip '{c}'{}", if known.is_empty() { "; the file has none".into() } else { script::suggest(c, known.iter().copied(), true) }); } }
        let views: Vec<(&str, Aim)> = ask.views.iter().map(|v| (&v.0[..], v.1)).collect();
        let scale = scale(p, about);
        for (i, l) in looks.iter().enumerate() {
            let look = kit::named_look(&owner(p, l), l, &mut reads).map_err(|e| Error(format!("{e} (looks come from the kiln.json of the file's project or of the current folder)")))?;
            let k = Scenery::new(look);
            let end = if i == 0 { String::new() } else { format!("-{l}") };
            let second = other.as_ref().map(|o| Loaded::new(&o.0)).transpose()?;
            // the shortest ends of the two paths that tell them apart
            let tail = |s: &str, n: usize| { let w: Vec<&str> = s.split('/').collect(); w[w.len().saturating_sub(n)..].join("/") };
            let names = other.as_ref().map(|(_, _, file)| {
                let n = (1..9).find(|&n| tail(files[0].0, n) != tail(file, n)).unwrap_or(1);
                (tail(files[0].0, n), tail(file, n))
            });
            if let (0, Some(s), Some((_, file))) = (i, &second, &names) { notes.extend(s.notes.iter().map(|n| format!("{file}: {n}"))); }
            if let Some([x, y, z, size]) = ask.at {
                let mut sides = vec![(names.as_ref().map_or("", |n| &n.0), &models[0])];
                if let (Some(s), Some((_, file))) = (&second, &names) { sides.push((file, s)); }
                // z up as k.load gives points, y up as the sheet is drawn
                pictures.push((format!("close{end}"), jpg(&view::close_sheet(&sides, &k, base::v3(x, z, -y), size, &Compare { views: &views, modes: &ask.modes, scale, front_deg, clip })?)?));
                continue;
            }
            if let (Some((_, bytes, _)), Some(second), Some((mine, file))) = (&other, &second, &names) {
                let sides = [Side { model: &models[0], name: mine, bytes: files[0].1.len() }, Side { model: second, name: file, bytes: *bytes }];
                if !strips.is_empty() {
                    if known.is_empty() { bail!("neither file has clips"); }
                    pictures.push((format!("compare-clips{end}"), jpg(&view::clip_sheet(&models[0], &k, &ClipSheet { front_deg, clips: &clips, views: &views, other: Some((second, [mine, file])), ..Default::default() })?)?));
                    continue;
                }
                pictures.push((format!("compare{end}"), jpg(&view::compare_sheet(&sides, &k, &Compare { views: &views, modes: &ask.modes, scale, front_deg, clip })?)?));
                continue;
            }
            if strips.is_empty() {
                let im = view::prop_sheet(&models[0], &k, &PropSheet { front_deg, name, kb: files[0].1.len() as f32 / 1000.0, modes: &ask.modes, lods: &lods, figure: figure.as_ref(), views: &views, scale, clip, ..Default::default() })?;
                pictures.push((format!("sheet{end}"), jpg(&im)?));
            }
            if clip.is_none() && (!known.is_empty() || !clips.is_empty()) { pictures.push((format!("clips{end}"), jpg(&view::clip_sheet(&models[0], &k, &ClipSheet { front_deg, clips: &clips, views: &views, ..Default::default() })?)?)); }
        }
        if pictures.is_empty() { bail!("the file has no clips"); }
    } else {
        let images = files.iter().filter_map(|f| Some((f.0, crate::info::picture(f.1)?))).map(|(n, im)| Ok((n, im?))).collect::<Res<Vec<_>>>()?;
        if images.is_empty() { bail!("{name}: neither a GLB nor images to draw"); }
        if !ask.views.is_empty() || ask.compare.is_some() { bail!("{name}: views and --compare are for models, this is a picture"); }
        // a texture asset repeats: show each map as it will tile
        let tile = about.get("rects").is_some();
        let cols = if tile { 2 } else { images.len().min(3) };
        let mut cells = vec![];
        for (n, im) in images {
            let l = format!("{n} {} x {}", im.w, im.h);
            let again = if tile { Some(Cell::new(What::Picture(view::tiled(&im)?), format!("{n} 3 x 3"))) } else { None };
            cells.push(Cell::new(What::Picture(im), l));
            cells.extend(again);
        }
        let rows = cells.len().div_ceil(cols);
        pictures.push(("sheet".into(), jpg(&view::sheet(&cells, &Grid { w: 512 * cols, h: (512 * rows).min(view::MAX_SIDE), cols, rows, spp: 1, front_deg: 0.0 })?)?));
    }
    let kept = pictures.iter().map(|(n, b)| Ok((n.clone(), Json::from(p.store.keep(b)?)))).collect::<Res<Vec<_>>>()?;
    let reads: Vec<_> = reads.into_iter().map(|f| { let h = kit::file_state(&f); (f, h) }).collect();
    p.store.put(&key(p, name, files, ask, about), &reads, Json::obj([("pictures", Json::Obj(kept)), ("notes", notes.iter().map(|n| Json::from(&n[..])).collect::<Vec<_>>().into())]), since)?;
    Ok(Drawn { pictures, notes })
}

/// Writes the pictures as `dir/name.sheet.jpg`, ...; their paths, one as text and more as a list.
pub fn save(p: &Project, dir: &Path, name: &str, d: &Drawn) -> Res<Json> {
    let files: Vec<(String, Vec<u8>)> = d.pictures.iter().map(|(n, b)| (format!("{name}.{n}.jpg"), b.clone())).collect();
    p.store.place(dir, &files)?;
    let mut all: Vec<Json> = files.iter().map(|f| show(&dir.join(&f.0)).into()).collect();
    Ok(if all.len() == 1 { all.remove(0) } else { Json::Arr(all) })
}

/// The sheet of a GLB on disk. LODs are found beside it by the project's naming.
pub fn of_file(file: &Path, ask: &Ask, cached: bool) -> Res<(Project, String, Drawn)> {
    let read = |f: &Path| std::fs::read(f).map_err(|e| Error(format!("cannot read {}: {e}", f.display())));
    let main = read(file)?;
    let mut p = Project::of(file)?;
    // a file outside any project is looked at from the one the caller works in: its looks, scale and cache
    if !p.real { let here = Project::of(&std::env::current_dir()?)?; if here.real { p = here; p.real = false; } }
    let name = file.file_stem().unwrap_or_default().to_string_lossy().into_owned();
    let mut files = vec![(show(file), main)];
    // the template with the id in it, for a file that is no LOD itself
    let lod = p.profile.json.get("names").and_then(|n| n.get("lod")?.str()).unwrap_or("").to_string();
    let lod = Path::new(&lod).file_name().unwrap_or_default().to_string_lossy().replace("{id}", &name);
    if lod.contains("{n}") && ask.clips.is_empty() && ask.compare.is_none() { for n in 1..9 { let f = file.with_file_name(lod.replace("{n}", &n.to_string())); if !f.is_file() { break; } files.push((show(&f), read(&f)?)); } }
    let list: Vec<(&str, &[u8])> = files.iter().map(|f| (&f.0[..], &f.1[..])).collect();
    let about = report_of(&p, &name);
    let d = draw(&p, &name, &list, ask, &about, cached)?;
    Ok((p, name, d))
}
