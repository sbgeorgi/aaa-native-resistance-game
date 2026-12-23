//! Contact sheets: labelled cells on a grid, and the ready-made layouts for props, clips and kits.
use crate::{cam::pick, check_size, draw_text, text_width, Cam, Item, Loaded, Mode, Scenery, Stage, View, MAX_SIDE};
use base::{bail, par, v3, Image, Mesh, Res, M4, V3};
use gltf::{Geo, Material, Node, Prim, Scene};

/// Where a cell's camera stands.
#[derive(Clone, Copy, Debug)]
pub enum Aim { View(View), /** heading and height in degrees, framed */ Angle(f32, f32), Free(Cam) }
impl Aim {
    /// "front", "side", "back", "top", "three-quarter" (the hero view), "close", or azimuth:elevation in degrees.
    pub fn parse(s: &str) -> Res<Aim> {
        if let Some((a, e)) = s.split_once(':') {
            let n = |v: &str| v.trim().parse::<f32>().ok().filter(|x| x.is_finite());
            let (Some(a), Some(e)) = (n(a), n(e).filter(|e| e.abs() <= 90.0)) else { bail!("view {s:?}: write azimuth:elevation in degrees, as 45:20, the elevation from -90 to 90") };
            return Ok(Aim::Angle(a, e));
        }
        pick(s, "view (or azimuth:elevation)", &[("three-quarter", View::Hero), ("front", View::Front), ("side", View::Side), ("back", View::Back), ("top", View::Top), ("hero", View::Hero), ("close", View::Close)]).map(Aim::View)
    }
    /// heading and height; a free camera has none
    fn angles(self) -> (f32, f32) { match self { Aim::View(v) => v.angles(), Aim::Angle(a, e) => (a, e), Aim::Free(_) => View::Hero.angles() } }
}

/// What a cell shows.
pub enum What<'a> {
    Shot { stage: &'a Stage<'a>, aim: Aim, scenery: &'a Scenery, mode: Mode },
    /// two versions side by side under one camera, `px` pixels large and magnified without smoothing; the label gains that size and `mean_difference`
    Pair { a: &'a Stage<'a>, b: &'a Stage<'a>, scenery: &'a Scenery, px: usize },
    /// a picture, shrunk to fit; transparency shows as a checker
    Picture(Image),
}
/// One labelled field of a sheet, `span` columns by rows large.
pub struct Cell<'a> { pub what: What<'a>, pub label: String, pub span: (usize, usize) }
impl<'a> Cell<'a> {
    /// A 1 x 1 cell.
    pub fn new(what: What<'a>, label: impl Into<String>) -> Cell<'a> { Cell { what, label: label.into(), span: (1, 1) } }
}

/// Size of a sheet in pixels and in cells. `front_deg` turns "front" for assets that do not face +z.
#[derive(Clone, Copy, Debug)]
pub struct Grid { pub w: usize, pub h: usize, pub cols: usize, pub rows: usize, pub spp: u32, pub front_deg: f32 }

const GAP: usize = 2;
const PAPER: [u8; 3] = [24, 25, 27];
const INK: [u8; 3] = [236, 236, 230];

/// Draws the cells, each in the first free place in reading order.
pub fn sheet(cells: &[Cell], g: &Grid) -> Res<Image> {
    check_size(g.w, g.h)?;
    if g.cols == 0 || g.rows == 0 || g.w / g.cols < 48 || g.h / g.rows < 48 { bail!("a {}x{} sheet cannot hold {} x {} cells: each needs 48 pixels", g.w, g.h, g.cols, g.rows); }
    let mut out = Image::new(g.w, g.h, 3);
    out.px.chunks_mut(3).for_each(|p| p.copy_from_slice(&PAPER));
    let mut used = vec![false; g.cols * g.rows];
    for (n, c) in cells.iter().enumerate() {
        let (cw, ch) = c.span;
        let free = |i: usize| {
            let (x, y) = (i % g.cols, i / g.cols);
            cw > 0 && ch > 0 && x + cw <= g.cols && y + ch <= g.rows && (0..ch).all(|r| (0..cw).all(|k| !used[(y + r) * g.cols + x + k]))
        };
        let Some(at) = (0..used.len()).find(|&i| free(i)) else { bail!("cell {n} {:?} ({cw} x {ch}) does not fit on the {} x {} sheet", c.label, g.cols, g.rows) };
        let (x, y) = (at % g.cols, at / g.cols);
        for r in 0..ch { used[(y + r) * g.cols + x..][..cw].fill(true); }
        // cell edges from the grid, so that rounding never adds up
        let (x0, y0) = (x * g.w / g.cols + GAP / 2, y * g.h / g.rows + GAP / 2);
        let (w, h) = ((x + cw) * g.w / g.cols - GAP / 2 - x0, (y + ch) * g.h / g.rows - GAP / 2 - y0);
        // a pair's label grows by its size and difference
        let more = if matches!(c.what, What::Pair { .. }) { 16 * 12 } else { 0 };
        let small = w < 260 || text_width(&c.label, 2) + more + 8 > w;
        let scale = if small { 1 } else { 2 };
        let bar = 8 * scale + 6;
        let mut label = c.label.clone();
        let im = draw(&c.what, w, h - bar, g, &mut label)?;
        let (dx, dy) = (x0 + (w - im.w) / 2, y0 + (h - bar - im.h) / 2);
        for r in 0..im.h {
            let row = &mut out.px[((dy + r) * g.w + dx) * 3..][..im.w * 3];
            if im.ch == 3 { row.copy_from_slice(&im.px[r * im.w * 3..][..im.w * 3]); continue; }
            for (k, (p, q)) in row.chunks_mut(3).zip(im.px[r * im.w * 4..].chunks(4)).enumerate() {
                let back = if (k / 8 + r / 8) % 2 == 0 { 96 } else { 128 };
                for i in 0..3 { p[i] = ((q[i] as u32 * q[3] as u32 + back * (255 - q[3] as u32) + 127) / 255) as u8; }
            }
        }
        // cut the label to its own cell
        let fits = (w.saturating_sub(4) + scale) / (6 * scale);
        let label: String = label.chars().take(fits).collect();
        draw_text(&mut out, x0 + 4, y0 + h - bar + 4, scale, INK, &label);
    }
    Ok(out)
}

fn draw(what: &What, w: usize, h: usize, g: &Grid, label: &mut String) -> Res<Image> {
    let aspect = w as f32 / h as f32;
    match what {
        What::Shot { stage, aim, scenery, mode } => {
            let cam = match *aim {
                Aim::View(v) => Cam::view(stage, v, g.front_deg, aspect),
                Aim::Angle(yaw, pitch) => Cam::fit(stage.points(), yaw + g.front_deg, pitch, 28.0, aspect),
                Aim::Free(c) => c,
            };
            stage.render(&cam, scenery, *mode, w, h, g.spp)
        }
        What::Pair { a, b, scenery, px } => {
            let half = (w - GAP) / 2;
            let s = (*px).clamp(8, half.min(h));
            let zoom = (half.min(h) / s).max(1);
            let cam = Cam::view(a, View::Hero, g.front_deg, 1.0);
            let (p, q) = (a.render(&cam, scenery, Mode::Lit, s, s, g.spp)?, b.render(&cam, scenery, Mode::Lit, s, s, g.spp)?);
            // over the pixels either one covers: a mean over the backdrop too would shrink with every bit of empty picture
            let (m, n) = (a.render(&cam, scenery, Mode::Flat, s, s, 1)?, b.render(&cam, scenery, Mode::Flat, s, s, 1)?);
            let back = m.px[..3].to_vec();
            let on: Vec<usize> = (0..s * s).filter(|&i| m.px[i * 3..][..3] != back[..] || n.px[i * 3..][..3] != back[..]).collect();
            let covered = |im: &Image| Image { w: on.len(), h: 1, ch: 3, px: on.iter().flat_map(|&i| im.px[i * im.ch..][..3].to_vec()).collect() };
            *label += &format!(" {s}px off {:.1}%", mean_difference(&covered(&p), &covered(&q))? * 100.0);
            let side = s * zoom;
            let mut o = Image::new(side * 2 + GAP, side, 3);
            for (n, im) in [p, q].iter().enumerate() {
                for y in 0..side { for x in 0..side {
                    let i = (y * o.w + x + n * (side + GAP)) * 3;
                    o.px[i..i + 3].copy_from_slice(&im.at(x / zoom, y / zoom)[..3]);
                } }
            }
            Ok(o)
        }
        What::Picture(im) => shrink(im, w, h),
    }
}
/// A colour picture no larger than `w` x `h`.
fn shrink(im: &Image, w: usize, h: usize) -> Res<Image> {
    if im.w == 0 || im.h == 0 || !(1..=4).contains(&im.ch) || im.px.len() != im.w * im.h * im.ch { bail!("a picture of {}x{}x{} with {} bytes", im.w, im.h, im.ch, im.px.len()); }
    let im = if im.ch < 3 { img::convert(im, im.ch + 2) } else { im.clone() };
    let k = (w as f32 / im.w as f32).min(h as f32 / im.h as f32).min(1.0);
    if k == 1.0 { return Ok(im); }
    let (nw, nh) = (((im.w as f32 * k) as usize).max(1), ((im.h as f32 * k) as usize).max(1));
    Ok(img::to_u8(&img::resize(&img::to_f32(&im, true), nw, nh, img::Filter::Box), true))
}
/// The picture laid out 3 x 3, as a texture repeats; shrunk first, so that a large map stays small.
pub fn tiled(im: &Image) -> Res<Image> {
    let s = shrink(im, 342, 342)?;
    let mut o = Image::new(s.w * 3, s.h * 3, s.ch);
    let row = s.w * s.ch;
    for (y, out) in o.px.chunks_mut(row * 3).enumerate() { out.chunks_mut(row).for_each(|c| c.copy_from_slice(&s.px[y % s.h * row..][..row])); }
    Ok(o)
}

/// Mean over all pixels of the largest channel difference, 0 to 1.
pub fn mean_difference(a: &Image, b: &Image) -> Res<f32> {
    if (a.w, a.h, a.ch) != (b.w, b.h, b.ch) || a.px.is_empty() { bail!("cannot compare a {}x{}x{} picture with one of {}x{}x{}", a.w, a.h, a.ch, b.w, b.h, b.ch); }
    let sum: u64 = a.px.chunks(a.ch).zip(b.px.chunks(a.ch)).map(|(p, q)| p.iter().zip(q).map(|(x, y)| x.abs_diff(*y)).max().unwrap_or(0) as u64).sum();
    Ok(sum as f32 / (a.w * a.h) as f32 / 255.0)
}

/// 12345 -> "12,345"
fn count(n: usize) -> String {
    let s = n.to_string();
    s.bytes().enumerate().flat_map(|(i, c)| [(i > 0 && (s.len() - i) % 3 == 0).then_some(','), Some(c as char)]).flatten().collect()
}

/// A measuring staff for something `size` metres large: light and dark bands of 1, 10, 100 m or 1 dm, 1 cm, ... Returns the scene
/// (standing on y = 0) and the height of a band.
pub fn scale_staff(size: f32) -> (Scene, f32) {
    let size = size.clamp(1e-4, 1e6);
    let unit = 10f32.powf((size / 1.5).log10().floor());
    let (n, r) = ((size / unit).ceil().max(1.0) as usize, size * 0.025);
    let mut s = Scene::default();
    for (i, c) in [0.75, 0.03].into_iter().enumerate() {
        let mut m = Mesh::default();
        for b in (i..n).step_by(2) {
            let k = m.pos.len() as u32;
            for y in [b, b + 1] { for (x, z) in [(-r, r), (r, r), (r, -r), (-r, -r)] { m.pos.push(v3(x, y as f32 * unit, z)); } }
            for q in [[0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7], [4, 5, 6, 7], [3, 2, 1, 0]] { m.tri.extend([[k + q[0], k + q[1], k + q[2]], [k + q[0], k + q[2], k + q[3]]]); }
        }
        s.materials.push(Material { base: [c, c, c, 1.0], metallic: 0.0, rough: 0.8, ..Default::default() });
        s.meshes.push(Geo { prims: vec![Prim { mesh: m, material: Some(i) }], ..Default::default() });
        s.nodes.push(Node { name: format!("staff{i}"), mesh: Some(i), ..Default::default() });
    }
    (s, unit)
}

/// What a prop sheet shows beside the standard views.
#[derive(Default)]
pub struct PropSheet<'a> {
    /// size in pixels; 0 = 1600 x 1200
    pub w: usize, pub h: usize,
    /// samples for edge pixels; 0 = 8
    pub spp: u32,
    pub front_deg: f32,
    /// first word of the hero label
    pub name: &'a str,
    /// file size for the label; 0 = leave it out
    pub kb: f32,
    /// hero views in these modes too
    pub modes: &'a [Mode],
    /// lower levels of detail, each with the height in pixels at which it takes over; 0 = guessed from its triangle count
    pub lods: &'a [(&'a Loaded<'a>, usize)],
    /// a figure to stand beside the asset; None = only the measuring staff
    pub figure: Option<&'a Loaded<'a>>,
    /// pose; None = rest
    pub clip: Option<(&'a str, f32)>,
    /// only these views, each with its name; empty = the usual layout
    pub views: &'a [(&'a str, Aim)],
    /// units of the file to a metre; 0 = 1
    pub scale: f32,
}

/// Hero, back, close, top, scale, each LOD beside the original, texture thumbnails, and wire or uv views in what room is left.
pub fn prop_sheet(model: &Loaded, k: &Scenery, o: &PropSheet) -> Res<Image> {
    let stage = Stage::new(&[Item { clip: o.clip, ..Item::new(model) }])?;
    let size = stage.hi - stage.lo;
    let look = &k.look().name;
    let scale = if o.scale > 0.0 { o.scale } else { 1.0 };
    let m = size * (1.0 / scale);
    let metres = format!("{0:.3$} x {1:.3$} x {2:.3$} m", m.x, m.z, m.y, if m.max_el() < 10.0 { 2 } else { 1 });
    let mut hero = format!("{} {look}  {} tris", if o.name.is_empty() { "hero" } else { o.name }, count(stage.tris()));
    if o.kb > 0.0 { hero += &format!("  {} KB", count(o.kb.round() as usize)); }
    let (w, h) = (if o.w == 0 { 1600 } else { o.w }, if o.h == 0 { 1200 } else { o.h });
    let spp = if o.spp == 0 { 8 } else { o.spp };
    if !o.views.is_empty() {
        let modes: Vec<Mode> = std::iter::once(Mode::Lit).chain(o.modes.iter().copied().filter(|m| *m != Mode::Lit)).collect();
        let cells: Vec<Cell> = o.views.iter().flat_map(|v| modes.iter().map(move |&mode| (v, mode))).enumerate().map(|(i, (&(view, aim), mode))| {
            let label = if i == 0 { format!("{view}  {hero}  {metres}") } else if mode == Mode::Lit { view.into() } else { format!("{view} {}", mode.name()) };
            Cell::new(What::Shot { stage: &stage, aim, scenery: k, mode }, label)
        }).collect();
        let cols = (cells.len() as f32).sqrt().ceil() as usize;
        let rows = cells.len().div_ceil(cols);
        return sheet(&cells, &Grid { w, h: (w / cols * 3 / 4 * rows).min(MAX_SIDE), cols, rows, spp, front_deg: o.front_deg });
    }

    // the staff is measured in metres and drawn in the file's units
    let (staff, unit) = scale_staff(m.max_el());
    let staff = Loaded::new(&staff)?;
    let mut beside = vec![Item { clip: o.clip, ..Item::new(model) }];
    let turn = |s: f32| M4::trs(V3::splat(0.0), base::Quat::axis_angle(v3(0.0, 1.0, 0.0), o.front_deg.to_radians()), V3::splat(s));
    // stand to the picture's left of the asset, whatever way it faces
    let mid = (stage.lo + stage.hi) * 0.5;
    let right = turn(1.0).dir(v3(1.0, 0.0, 0.0));
    let reach = stage.points().iter().map(|p| (mid - *p).dot(right)).fold(0.0, f32::max);
    let foot = v3(mid.x, stage.lo.y, mid.z);
    let place = |d: f32, s: f32| { let mut m = turn(s); let p = foot - right * d; m.0[3] = [p.x, p.y, p.z, 1.0]; m };
    beside.push(Item { at: place(reach + size.max_el() * 0.09, scale), ..Item::new(&staff) });
    if let Some(f) = o.figure {
        let s = Stage::new(&[Item::new(f)])?;
        let mut at = place(reach + size.max_el() * 0.2 + (s.hi.x - s.lo.x) * 0.5, 1.0);
        at.0[3][1] -= s.lo.y;
        beside.push(Item { at, ..Item::new(f) });
    }
    let measured = Stage::new(&beside)?;
    let ruled = k.with_ground(None, unit * scale);

    let mut cells = vec![Cell { span: (2, 2), ..shot(&stage, View::Hero, k, Mode::Lit, hero) }];
    for v in [View::Back, View::Close, View::Top] { cells.push(shot(&stage, v, k, Mode::Lit, format!("{} {look}", v.name()))); }
    let units = if scale == 1.0 { String::new() } else { format!(" ({scale} units = 1 m)") };
    cells.push(Cell::new(What::Shot { stage: &measured, aim: Aim::View(View::Front), scenery: &ruled, mode: Mode::Lit }, format!("{metres}, band {unit} m{units}")));
    let lods: Vec<Stage> = o.lods.iter().map(|l| Stage::new(&[Item { clip: o.clip, ..Item::new(l.0) }])).collect::<Res<_>>()?;
    for (i, (l, (_, px))) in lods.iter().zip(o.lods).enumerate() {
        // a dozen pixels for each triangle that faces the camera
        let px = if *px > 0 { *px } else { ((l.tris() as f32 * 12.0).sqrt() as usize).max(48) };
        cells.push(Cell::new(What::Pair { a: &stage, b: l, scenery: k, px }, format!("lod{} {} tris", i + 1, count(l.tris()))));
    }
    for &m in o.modes.iter().filter(|m| **m != Mode::Lit) { cells.push(shot(&stage, View::Hero, k, m, m.name().into())); }
    let must = cells.len() + 3;
    let rows = must.div_ceil(4).max(3);
    check_size(w, h)?;
    let mut extra: Vec<Cell> = model.thumbs(w.max(4) / 4).into_iter().take(3).map(|(l, im)| Cell::new(What::Picture(im), l)).collect();
    for (v, m) in [(View::Hero, Mode::Wire), (View::Hero, Mode::Uv), (View::Hero, Mode::Matcap), (View::Front, Mode::Lit), (View::Side, Mode::Lit)] {
        if m == Mode::Lit || !o.modes.contains(&m) { extra.push(shot(&stage, v, k, m, if m == Mode::Lit { v.name() } else { m.name() }.into())); }
    }
    cells.extend(extra.into_iter().take(rows * 4 - must));
    sheet(&cells, &Grid { w, h, cols: 4, rows, spp, front_deg: o.front_deg })
}
fn shot<'a>(stage: &'a Stage<'a>, v: View, scenery: &'a Scenery, mode: Mode, label: String) -> Cell<'a> { Cell::new(What::Shot { stage, aim: Aim::View(v), scenery, mode }, label) }

impl Loaded<'_> {
    /// Copies of the textures with labels, at the smallest mip level that is still `px` pixels large, in the order the materials name them.
    pub fn thumbs(&self, px: usize) -> Vec<(String, Image)> {
        let mut seen = vec![];
        let mut out = vec![];
        for m in &self.mats {
            for (what, slot) in [("base", &m.base_tex), ("normal", &m.normal_tex), ("orm", &m.mr_tex), ("emissive", &m.emissive_tex)] {
                let Some(s) = slot.as_ref().filter(|s| !seen.contains(&s.map)) else { continue };
                seen.push(s.map);
                let levels = &self.maps[s.map].levels;
                let l = levels.iter().rev().find(|l| l.w.max(l.h) >= px).unwrap_or(&levels[0]);
                // alpha of an opaque material is not seen in the game either
                let im = if l.ch == 4 && (what != "base" || m.alpha == gltf::Alpha::Opaque) { img::convert(l, 3) } else { l.clone() };
                out.push((format!("{what} {} x {}", levels[0].w, levels[0].h), im));
            }
        }
        out
    }
}

/// Which clips a film strip sheet shows, and how.
pub struct ClipSheet<'a> {
    pub w: usize,
    /// pictures in a row, first and last key included
    pub frames: usize,
    /// one row each; empty = all clips
    pub clips: &'a [&'a str],
    /// heading and height of the camera in degrees
    pub angle: (f32, f32),
    pub front_deg: f32,
    pub spp: u32,
    /// a strip for each of these views instead of the one at `angle`
    pub views: &'a [(&'a str, Aim)],
    /// a second file, its strip under the first one's by the same camera, and what to call the two
    pub other: Option<(&'a Loaded<'a>, [&'a str; 2])>,
}
impl Default for ClipSheet<'_> { fn default() -> Self { ClipSheet { w: 1600, frames: 8, clips: &[], angle: (62.0, 12.0), front_deg: 0.0, spp: 6, views: &[], other: None } } }

/// One film strip per clip, by name, under a camera that holds the whole motion; the ground stays where the rest pose stands.
pub fn clip_sheet(model: &Loaded, k: &Scenery, o: &ClipSheet) -> Res<Image> {
    let mut models = vec![(model, "")];
    if let Some((m, [a, b])) = o.other { models = vec![(model, a), (m, b)]; }
    let clip = |m: &Loaded, name: &str| m.scene.clips.iter().position(|c| c.name == name);
    let mut names: Vec<&str> = o.clips.to_vec();
    if names.is_empty() {
        // two exporters list the clips of one creature in different orders
        names = models.iter().flat_map(|m| &m.0.scene.clips).map(|c| c.name.as_str()).collect();
        names.sort_unstable();
        names.dedup();
    }
    if names.is_empty() { bail!("the scene has no clips"); }
    if let Some(n) = names.iter().find(|n| models.iter().all(|m| clip(m.0, n).is_none())) { bail!("no clip {n:?} is here; there is: {}", models.iter().flat_map(|m| &m.0.scene.clips).map(|c| &c.name[..]).collect::<Vec<_>>().join(", ")); }
    if !(2..=64).contains(&o.frames) || o.w / o.frames < 48 { bail!("a film strip needs 2 to 64 frames of at least 48 pixels: {} frames on {} pixels", o.frames, o.w); }
    let side = o.w / o.frames;
    let views: Vec<(&str, (f32, f32))> = if o.views.is_empty() { vec![("", o.angle)] } else { o.views.iter().map(|v| (v.0, v.1.angles())).collect() };
    let rows = names.iter().map(|n| models.iter().filter(|m| clip(m.0, n).is_some()).count()).sum::<usize>() * views.len();
    if side * rows > MAX_SIDE { bail!("{rows} film strips make a sheet higher than {MAX_SIDE} pixels; name fewer clips or views, or ask for more frames"); }
    let still = models.iter().map(|m| Ok(k.with_ground(Some(Stage::new(&[Item::new(m.0)])?.lo.y), 0.0))).collect::<Res<Vec<_>>>()?;
    check_size(o.w, side * rows)?;
    let mut out = Image::new(o.w, side * rows, 3);
    let mut at = 0;
    for name in names {
        let mut acts = vec![];
        for (i, &(m, file)) in models.iter().enumerate() {
            let Some(c) = clip(m, name) else { continue };
            let len = m.scene.clips[c].channels.iter().filter_map(|h| h.times.last()).fold(0.0, |a: f32, &t| a.max(t));
            let times: Vec<f32> = (0..o.frames).map(|i| len * i as f32 / (o.frames - 1) as f32).collect();
            let poses: Vec<Stage> = par::map(times.len(), |i| Stage::new(&[Item { clip: Some((name, times[i])), ..Item::new(m) }])).into_iter().collect::<Res<_>>()?;
            acts.push((file, &still[i], times, poses));
        }
        let points: Vec<V3> = acts.iter().flat_map(|a| &a.3).flat_map(|p| p.points()).copied().collect();
        for &(view, angle) in &views {
            let cam = Cam::fit(&points, angle.0 + o.front_deg, angle.1, 28.0, side as f32 / (side - 16) as f32);
            for (file, still, times, poses) in &acts {
                let cells: Vec<Cell> = poses.iter().zip(times).enumerate().map(|(i, (stage, t))| {
                    let label = if i == 0 && !file.is_empty() { format!("{file} {name} {view}") } else { format!("{name} {t:.2}s {view}") };
                    Cell::new(What::Shot { stage, aim: Aim::Free(cam), scenery: still, mode: Mode::Lit }, label)
                }).collect();
                let strip = sheet(&cells, &Grid { w: o.w, h: side, cols: o.frames, rows: 1, spp: o.spp, front_deg: 0.0 })?;
                out.px[at..][..strip.px.len()].copy_from_slice(&strip.px);
                at += strip.px.len();
            }
        }
    }
    Ok(out)
}

/// One of the two files a comparison shows.
pub struct Side<'a> { pub model: &'a Loaded<'a>, pub name: &'a str, /** size of the file */ pub bytes: usize }
/// How they are shown; `views` empty = three-quarter, front, side, back; `scale` = units of the files to a metre, 0 = 1.
#[derive(Default)]
pub struct Compare<'a> { pub views: &'a [(&'a str, Aim)], /** two more rows for each of these */ pub modes: &'a [Mode], pub scale: f32, pub front_deg: f32, /** both posed by this clip at this second */ pub clip: Option<(&'a str, f32)> }

/// Close-ups: every file under the same cameras, framed on the cube `size` across around `at`; a row for each file and mode.
pub fn close_sheet(sides: &[(&str, &Loaded)], k: &Scenery, at: V3, size: f32, o: &Compare) -> Res<Image> {
    let usual = [("three-quarter", Aim::View(View::Hero)), ("front", Aim::View(View::Front)), ("side", Aim::View(View::Side)), ("back", Aim::View(View::Back))];
    let views = if o.views.is_empty() { &usual[..] } else { o.views };
    let modes: Vec<Mode> = std::iter::once(Mode::Lit).chain(o.modes.iter().copied().filter(|m| *m != Mode::Lit)).collect();
    let rows = sides.len() * modes.len();
    let side = (1600 / views.len()).min(MAX_SIDE / rows).min(600);
    if side < 96 { bail!("{} views by {rows} rows do not fit on a sheet; name fewer", views.len()); }
    let stages = sides.iter().map(|s| Stage::new(&[Item { clip: o.clip, ..Item::new(s.1) }])).collect::<Res<Vec<_>>>()?;
    let corners: Vec<V3> = (0..8).map(|i| at + v3((i & 1) as f32 - 0.5, (i >> 1 & 1) as f32 - 0.5, (i >> 2 & 1) as f32 - 0.5) * size).collect();
    let ground = k.with_ground(Some(stages.iter().fold(f32::INFINITY, |y, s| y.min(s.lo.y))), 0.0);
    let mut cells = vec![];
    for &mode in &modes {
        for (s, stage) in sides.iter().zip(&stages) {
            for v in views {
                let a = v.1.angles();
                let aim = Aim::Free(Cam::fit(&corners, a.0 + o.front_deg, a.1, 28.0, side as f32 / (side - 16) as f32));
                let label = [s.0, v.0, if mode == Mode::Lit { "" } else { mode.name() }].join(" ");
                cells.push(Cell::new(What::Shot { stage, aim, scenery: &ground, mode }, label.trim()));
            }
        }
    }
    sheet(&cells, &Grid { w: side * views.len(), h: side * rows, cols: views.len(), rows, spp: 8, front_deg: 0.0 })
}

/// Two files under one camera a column, one light, one ground and one scale: a row each, its facts under it.
pub fn compare_sheet(sides: &[Side; 2], k: &Scenery, o: &Compare) -> Res<Image> {
    const W: usize = 1600;
    const CAPTION: usize = 40;
    let usual = [("three-quarter", Aim::View(View::Hero)), ("front", Aim::View(View::Front)), ("side", Aim::View(View::Side)), ("back", Aim::View(View::Back))];
    let views = if o.views.is_empty() { &usual[..] } else { o.views };
    let cell = W / views.len();
    if cell < 96 { bail!("{} views do not fit side by side; name 16 at most", views.len()); }
    let h = cell.min(600);
    let scale = if o.scale > 0.0 { o.scale } else { 1.0 };
    let posed = |i: usize| Stage::new(&[Item { clip: o.clip, ..Item::new(sides[i].model) }]);
    let stages = [posed(0)?, posed(1)?];
    let points: Vec<V3> = stages.iter().flat_map(|s| s.points()).copied().collect();
    let ground = k.with_ground(Some(stages[0].lo.y.min(stages[1].lo.y)), 0.0);
    let cams: Vec<Cam> = views.iter().map(|v| { let a = v.1.angles(); Cam::fit(&points, a.0 + o.front_deg, a.1, 28.0, cell as f32 / (h - 16) as f32) }).collect();
    let row = h + CAPTION;
    let modes: Vec<Mode> = std::iter::once(Mode::Lit).chain(o.modes.iter().copied().filter(|m| *m != Mode::Lit)).collect();
    check_size(W, row * 2 * modes.len())?;
    let mut out = Image::new(W, row * 2 * modes.len(), 3);
    out.px.chunks_mut(3).for_each(|p| p.copy_from_slice(&PAPER));
    for (i, (mode, (side, stage))) in modes.iter().flat_map(|&m| sides.iter().zip(&stages).map(move |s| (m, s))).enumerate() {
        let cells: Vec<Cell> = views.iter().zip(&cams).map(|(v, &cam)| Cell::new(What::Shot { stage, aim: Aim::Free(cam), scenery: &ground, mode }, if mode == Mode::Lit { v.0.to_string() } else { format!("{} {}", v.0, mode.name()) })).collect();
        let strip = sheet(&cells, &Grid { w: W, h, cols: views.len(), rows: 1, spp: 8, front_deg: 0.0 })?;
        out.px[i * row * W * 3..][..strip.px.len()].copy_from_slice(&strip.px);
        let m = (stage.hi - stage.lo) * (1.0 / scale);
        let maps: Vec<String> = side.model.thumbs(1).into_iter().map(|t| t.0).collect();
        let facts = format!("{}: {} tris  {} bytes  {:.2} x {:.2} x {:.2} m", side.name, count(stage.tris()), count(side.bytes), m.x, m.z, m.y);
        draw_text(&mut out, 6, i * row + h + 4, 2, INK, &facts);
        draw_text(&mut out, 6, i * row + h + 22, 2, INK, &if maps.is_empty() { "no textures".into() } else { maps.join(", ") });
    }
    Ok(out)
}

/// One hero view per part of a kit: every node without a parent that shows something, or its children when there is only one such node.
pub fn kit_sheet(model: &Loaded, k: &Scenery, w: usize, cols: usize, front_deg: f32, spp: u32) -> Res<Image> {
    let nodes = &model.scene.nodes;
    let mut shows = vec![false; nodes.len()];
    for &i in model.scene.order()?.iter().rev() { shows[i] |= nodes[i].mesh.is_some(); if let (true, Some(p)) = (shows[i], nodes[i].parent) { shows[p] = true; } }
    let below = |p: Option<usize>| -> Vec<usize> { (0..nodes.len()).filter(|&i| nodes[i].parent == p && shows[i]).collect() };
    let mut parts = below(None);
    while let [one] = parts[..] { let kids = below(Some(one)); if kids.is_empty() || nodes[one].mesh.is_some() { break; } parts = kids; }
    if parts.is_empty() { bail!("the scene shows nothing"); }
    if cols == 0 || w / cols < 48 { bail!("a kit sheet {w} pixels wide cannot have {cols} columns"); }
    let (cell, rows) = (w / cols, parts.len().div_ceil(cols));
    check_size(w, cell * rows)?;
    let mut out = Image::new(w, cell * rows, 3);
    for (r, row) in parts.chunks(cols).enumerate() {
        let stages: Vec<Stage> = row.iter().map(|i| Stage::new(&[Item { nodes: Some(std::slice::from_ref(i)), ..Item::new(model) }])).collect::<Res<_>>()?;
        let cells: Vec<Cell> = row.iter().zip(&stages).map(|(&i, s)| shot(s, View::Hero, k, Mode::Lit, format!("{} {}", nodes[i].name, count(s.tris())))).collect();
        let strip = sheet(&cells, &Grid { w, h: cell, cols, rows: 1, spp, front_deg })?;
        out.px[r * cell * w * 3..][..strip.px.len()].copy_from_slice(&strip.px);
    }
    Ok(out)
}
