//! Judging renders: pictures of an asset as a three.js game would show it, and sheets of them for an agent to look at.
//!
//! `Loaded` (decoded textures) -> `Stage` (posed triangles) -> `Stage::render(cam, scenery, ..)`, or `sheet` for many labelled cells,
//! `prop_sheet` and `clip_sheet` for the ready-made layouts. Scenes are in glTF space: metres, y up; "front" is +z unless told otherwise.
//!
//! The lit mode follows MeshStandardMaterial and the clearcoat, sheen, specular, ior and transmission parts of MeshPhysicalMaterial
//! (r180), in the order of a composer pipeline: absorption and fog in linear light, then exposure, tone map, sRGB. Shadows are traced,
//! so they have no map resolution, bias or blur. Culled faces stay invisible and missing normals stay flat, as in the engine.
//! Colours average in display-linear light. Same input, same bytes, on any number of threads.
mod cam;
mod env;
mod font;
mod look;
mod shade;
mod sheet;
mod stage;
mod tex;
#[cfg(test)]
mod tests;

pub use cam::{Cam, View};
pub use font::{draw_text, text_width};
pub use look::{Background, Caustics, Fog, Ground, Light, Lobe, Look, Sky, Tone, LOOKS};
pub use sheet::{clip_sheet, close_sheet, compare_sheet, kit_sheet, mean_difference, prop_sheet, scale_staff, sheet, tiled, Aim, Cell, ClipSheet, Compare, Grid, PropSheet, Side, What};
pub use stage::{Item, Loaded, Stage};

use base::{bail, par, Image, Res, V3};
use gltf::Scene;
use std::sync::Arc;

/// What a picture shows. Everything but `Lit` ignores the look.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Mode {
    /// as the engine draws it
    Lit,
    /// final normals in camera space: right = red, up = green, towards the camera = blue
    Normal,
    /// a 16 x 16 checker in uv space, coloured by u and v: shows stretch, density, seams, mirrored parts. Magenta = no uv
    Uv,
    /// triangle edges on grey facets
    Wire,
    /// grey facets, no normal map
    Flat,
    /// grey body with smooth normals and the normal map
    Matcap,
    /// base colour without light
    Base,
    /// red = occlusion, green = roughness, blue = metal, as numbers
    Orm,
    /// occlusion alone, as grey
    Ao,
}
impl Mode {
    /// All modes with their names.
    pub const ALL: [(&'static str, Mode); 9] =
        [("lit", Mode::Lit), ("normal", Mode::Normal), ("uv", Mode::Uv), ("wire", Mode::Wire), ("flat", Mode::Flat), ("matcap", Mode::Matcap), ("base", Mode::Base), ("orm", Mode::Orm), ("ao", Mode::Ao)];
    /// By name.
    pub fn parse(s: &str) -> Res<Mode> { cam::pick(s, "mode", &Self::ALL) }
    /// Its name.
    pub fn name(self) -> &'static str { Self::ALL[self as usize].0 }
}

/// A look with its sky light worked out; make it once for many pictures.
pub struct Scenery { look: Look, env: Arc<env::Env> }
impl Scenery {
    /// Prefilters the sky (a few ms).
    pub fn new(look: Look) -> Scenery { let env = Arc::new(env::Env::new(&look.sky)); Scenery { look, env } }
    /// The look it was made from.
    pub fn look(&self) -> &Look { &self.look }
    /// The same with the ground, if there is one, at height `y` (None = as it was) and lines every `grid` metres (0 = as it was).
    pub fn with_ground(&self, y: Option<f32>, grid: f32) -> Scenery {
        let mut look = self.look.clone();
        if let Some(g) = &mut look.ground { g.y = y.or(g.y); if grid > 0.0 { g.grid = grid; } }
        Scenery { look, env: self.env.clone() }
    }
}

/// Largest side of a picture or sheet.
pub const MAX_SIDE: usize = 8192;
fn check_size(w: usize, h: usize) -> Res<()> {
    if w == 0 || h == 0 || w > MAX_SIDE || h > MAX_SIDE { bail!("a picture of {w}x{h} pixels: each side must be 1 to {MAX_SIDE}"); }
    Ok(())
}

impl Stage<'_> {
    /// Draws a picture: RGB, or RGBA with straight alpha when the look's background is `none`. `spp` samples are spent on each pixel that
    /// differs from a neighbour (edges, shadow lines, fine detail), one on all others, where texture filtering does the work.
    pub fn render(&self, cam: &Cam, k: &Scenery, mode: Mode, w: usize, h: usize, spp: u32) -> Res<Image> {
        check_size(w, h)?;
        cam.check()?;
        if !(1..=256).contains(&spp) { bail!("spp must be 1 to 256, not {spp}"); }
        let shot = shade::Shot::new(self, cam, k, mode, w, h);
        let at = |x: f32, y: f32| shot.see(x / w as f32 * 2.0 - 1.0, 1.0 - y / h as f32 * 2.0);
        let store = |(c, a, _): (V3, f32, u32)| [tex::srgb8(c.x), tex::srgb8(c.y), tex::srgb8(c.z), base::image::to_u8(a)];
        const ROWS: usize = 4;
        let mut first = vec![([0u8; 4], 0u32); w * h];
        par::chunks(&mut first, w * ROWS, |c, px| for (i, p) in px.iter_mut().enumerate() { let v = at((i % w) as f32 + 0.5, (c * ROWS + i / w) as f32 + 0.5); *p = (store(v), v.2); });
        let ch = if k.look.background == Background::None && mode == Mode::Lit { 4 } else { 3 };
        let mut out = Image::new(w, h, ch);
        par::chunks(&mut out.px, w * ROWS * ch, |c, px| for (i, p) in px.chunks_mut(ch).enumerate() {
            let (x, y) = (i % w, c * ROWS + i / w);
            let (me, tag) = first[y * w + x];
            // a step of 10 in 255 is where a jagged edge starts to show; within one surface it is texture, which is filtered already
            let differs = |&(q, t): &([u8; 4], u32)| { let by = (0..4).map(|k| me[k].abs_diff(q[k])).max(); by > Some(10) && (by > Some(48) || shade::edge(tag, t)) };
            let rough = spp > 1 && (y.saturating_sub(1)..(y + 2).min(h)).any(|v| first[v * w + x.saturating_sub(1)..v * w + (x + 2).min(w)].iter().any(differs));
            let v = if !rough { me } else {
                let (mut sum, mut cover) = (V3::splat(0.0), 0.0);
                let (mut lo, mut hi, mut n) = ([255u8; 4], [0u8; 4], 0);
                while n < spp {
                    // the R2 sequence: spreads any number of points evenly over the pixel; its first one is the centre
                    let (a, b) = ((0.5 + n as f32 * 0.754_877_7).fract(), (0.5 + n as f32 * 0.569_840_3).fract());
                    let (c, a, _) = at(x as f32 + a, y as f32 + b);
                    sum += c * a;
                    cover += a;
                    n += 1;
                    let q = store((c, a, 0));
                    for k in 0..4 { (lo[k], hi[k]) = (lo[k].min(q[k]), hi[k].max(q[k])); }
                    // no edge in this pixel after all: a smooth change between neighbours, mostly filtered texture
                    if n == 4 && (0..4).all(|k| hi[k] - lo[k] <= 16) { break; }
                }
                store((if cover > 0.0 { sum / cover } else { sum }, cover / n as f32, 0))
            };
            p.copy_from_slice(&v[..ch]);
        });
        Ok(out)
    }

    /// `n` pictures from equally spaced headings around the asset, starting at the hero view.
    pub fn turntable(&self, k: &Scenery, n: usize, w: usize, h: usize, spp: u32) -> Res<Vec<Image>> {
        check_size(w, h)?;
        let (c, r) = self.ball();
        // framed by the whole ball, so that the size stays the same while it turns
        let ball: Vec<V3> = (0..512).map(|i| c + env::sphere(i, 512) * r).collect();
        let cam = Cam { target: c, ..Cam::fit(&ball, 35.0, 20.0, 28.0, w as f32 / h as f32) };
        (0..n).map(|i| self.render(&cam.orbit(360.0 * i as f32 / n as f32), k, Mode::Lit, w, h, spp)).collect()
    }
}

/// One picture of a scene at rest. For more than one, keep the `Loaded`, `Stage` and `Scenery`.
pub fn render(scene: &Scene, cam: &Cam, look: &Look, w: usize, h: usize, spp: u32) -> Res<Image> {
    let l = Loaded::new(scene)?;
    Stage::new(&[Item::new(&l)])?.render(cam, &Scenery::new(look.clone()), Mode::Lit, w, h, spp)
}

/// Image file formats a picture can be written in.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Format { Png, Jpeg, WebP }
impl Format {
    /// From a name or the ending of a file name: png, jpg, jpeg, webp.
    pub fn parse(s: &str) -> Res<Format> {
        cam::pick(&s.rsplit('.').next().unwrap_or(s).to_ascii_lowercase(), "picture format", &[("png", Format::Png), ("jpg", Format::Jpeg), ("jpeg", Format::Jpeg), ("webp", Format::WebP)])
    }
}
/// The bytes of an image file; `quality` 1 to 100 is for JPEG and WebP. JPEG has no alpha.
pub fn encode(im: &Image, f: Format, quality: f32) -> Res<Vec<u8>> {
    if !(1.0..=100.0).contains(&quality) { bail!("picture quality must be 1 to 100, not {quality}"); }
    Ok(match f {
        // text and flat areas pack well even at a fast level
        Format::Png => img::png_encode_level(im, 3),
        Format::Jpeg => img::jpeg_encode_opts(im, &img::JpegOpts { quality, chroma420: false, restart: 0 }),
        Format::WebP => webp::encode(im, &webp::Opts { quality, effort: 2, sharp: false, ..Default::default() })?,
    })
}
