//! What surrounds the asset: sky, lights, fog, ground, tone map. All of it is JSON data; `studio`, `day`, `overcast`, `dark` are built in.
use crate::env::equirect;
use base::{bail, image::srgb_to_linear, v3, ImageF, Json, Res, V3};
use std::sync::Arc;

/// Names of the built-in looks.
pub const LOOKS: [&str; 4] = ["studio", "day", "overcast", "dark"];

/// The key light turns with the camera, no tone map: colours read as authored.
const STUDIO: &str = r##"{"background":["#9a9da1","#74777b"],"sky":{"top":"#c9ccd0","horizon":"#a6a8ab","ground":"#6d6a66","lobes":[
 {"from":[-0.75,0.7,0.45],"size_deg":32,"color":"#fffaf2","intensity":2.6},{"from":[0.95,0.35,0.15],"size_deg":20,"color":"#eef4ff","intensity":1.8},{"from":[0.1,0.35,-1],"size_deg":26,"color":"#ffffff","intensity":1.6}]},
 "env":0.72,"lights":[{"type":"sun","from":[-0.55,0.85,0.6],"color":"#fff6ea","intensity":1.7}],"tone":"none","ground":{},"follow_camera":true}"##;
const DAY: &str = r##"{"background":"sky","sky":{"top":"#7fa3cc","horizon":"#d3dee8","ground":"#857b6a"},"env":1.0,
 "lights":[{"type":"sun","from":[-0.5,0.8,0.55],"color":"#fff1dc","intensity":3.0}],"tone":"aces","ground":{"color":"#8d8572"}}"##;
const OVERCAST: &str = r##"{"background":"sky","sky":{"top":"#b4bcc6","horizon":"#c9ced3","ground":"#6a6862"},"env":1.5,
 "lights":[{"type":"sun","from":[-0.3,0.95,0.3],"color":"#eef2f6","intensity":0.5}],"tone":"aces","ground":{"color":"#7c7a74"}}"##;
const DARK: &str = r##"{"background":"sky","exposure":1.5,"sky":{"top":"#0c1220","horizon":"#1a2230","ground":"#0b0b0d"},"env":2,
 "lights":[{"type":"sun","from":[0.6,0.7,-0.5],"color":"#8fb0e0","intensity":1.4},
 {"type":"hemisphere","sky":"#6478a8","ground":"#4a3c30","intensity":1.3},
 {"type":"point","at":[-1.4,1.1,1.6],"relative":true,"color":"#ffb066","intensity":14}],"tone":"aces","ground":{"color":"#4a4844"}}"##;

/// Everything around the asset. Colours are linear, directions are in glTF space (y up, metres).
#[derive(Clone, Debug)]
pub struct Look {
    pub name: String,
    pub background: Background,
    /// lights the scene; also seen when the background is `Sky`
    pub sky: Sky,
    /// multiplies the light from the sky (three.js environmentIntensity)
    pub env: f32,
    pub lights: Vec<Light>,
    pub fog: Option<Fog>,
    /// loss per metre and channel on the way to the camera: `exp(-absorb * distance)`
    pub absorb: V3,
    pub exposure: f32,
    pub tone: Tone,
    pub ground: Option<Ground>,
    pub caustics: Option<Caustics>,
    /// lights and sky turn with the camera's heading, so that every side is lit alike
    pub follow_camera: bool,
}
/// What a ray that misses everything shows. Colours pass through fog-free exposure and tone map, as a scene background does.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Background { Sky, /** top and bottom of the picture */ Gradient(V3, V3), /** RGBA output, no ground */ None }
/// Light from all around: a gradient with soft lamps, or a panorama.
#[derive(Clone, Debug)]
pub struct Sky { pub top: V3, pub horizon: V3, pub ground: V3, pub lobes: Vec<Lobe>, /** equirectangular, linear */ pub image: Option<Arc<ImageF>>, pub turn: f32 }
/// A round soft lamp in the sky: unit direction to it, radius in radians, linear colour.
#[derive(Clone, Copy, Debug)]
pub struct Lobe { pub from: V3, pub size: f32, pub color: V3 }
/// Lights with three.js meaning and units; `color` already holds the intensity.
#[derive(Clone, Copy, Debug)]
pub enum Light {
    /// directional; `from` is the unit direction to the light
    Sun { from: V3, color: V3, shadow: bool },
    Hemisphere { sky: V3, ground: V3 },
    /// `relative`: `at` counts in radii from the asset's centre, and the light is as bright on any size of asset. `range` 0 = no cut-off
    Point { at: V3, color: V3, range: f32, decay: f32, shadow: bool, relative: bool },
}
/// Exponential squared fog.
#[derive(Clone, Copy, Debug)]
pub struct Fog { pub color: V3, pub density: f32 }
/// Tone curves of three.js. `None` is exposure and a clamp.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Tone { None, Aces, Agx }
/// A horizontal plane that fades into the background. Without a colour it only shows shadows.
#[derive(Clone, Copy, Debug)]
pub struct Ground { pub color: Option<V3>, /** None = the asset's lowest point */ pub y: Option<f32>, /** strength of the soft ambient shadow */ pub contact: f32, /** line distance in metres, 0 = none */ pub grid: f32 }
/// A moving-water pattern on the sun light: line width follows `scale` (metres), `time` moves it.
#[derive(Clone, Copy, Debug)]
pub struct Caustics { pub strength: f32, pub scale: f32, pub time: f32 }

/// The allowed word closest to `word` by edit distance.
pub(crate) fn closest<'a>(word: &str, allowed: &[&'a str]) -> &'a str {
    let dist = |b: &str| {
        let mut row: Vec<usize> = (0..=b.len()).collect();
        for (i, x) in word.bytes().take(64).enumerate() {
            let mut diag = i;
            row[0] = i + 1;
            for (j, y) in b.bytes().enumerate() {
                let sub = diag + (x != y) as usize;
                diag = row[j + 1];
                row[j + 1] = sub.min(diag + 1).min(row[j] + 1);
            }
        }
        row[b.len()]
    };
    allowed.iter().copied().min_by_key(|a| dist(a)).unwrap_or("")
}
fn keys(j: &Json, at: &str, allowed: &[&str]) -> Res<()> {
    let Json::Obj(o) = j else { bail!("{at} must be an object with some of: {}", allowed.join(", ")) };
    for (k, _) in o {
        if !allowed.contains(&k.as_str()) { bail!("{at}: unknown key {k:?}, did you mean {:?}? Allowed: {}", closest(k, allowed), allowed.join(", ")); }
    }
    Ok(())
}
fn one_of(j: &Json, at: &str, allowed: &[&str]) -> Res<usize> {
    let Some(s) = j.str() else { bail!("{at} must be one of: {}", allowed.join(", ")) };
    match allowed.iter().position(|a| *a == s) { Some(i) => Ok(i), None => bail!("{at}: unknown value {s:?}, did you mean {:?}? Allowed: {}", closest(s, allowed), allowed.join(", ")) }
}
fn num(j: &Json, key: &str, at: &str, or: f32, lo: f32, hi: f32) -> Res<f32> {
    let Some(v) = j.get(key) else { return Ok(or) };
    match v.num() { Some(n) if n >= lo as f64 && n <= hi as f64 => Ok(n as f32), _ => bail!("{at}.{key} must be a number from {lo} to {hi}, not {}", v.dump()) }
}
fn flag(j: &Json, key: &str, at: &str, or: bool) -> Res<bool> {
    match j.get(key) { None => Ok(or), Some(Json::Bool(b)) => Ok(*b), Some(v) => bail!("{at}.{key} must be true or false, not {}", v.dump()) }
}
fn vec3(j: &Json, at: &str) -> Res<V3> {
    let v: Vec<f32> = j.arr().iter().filter_map(|n| n.num()).map(|n| n as f32).collect();
    match v[..] { [x, y, z] if j.arr().len() == 3 && v3(x, y, z).abs().max_el() < 1e9 => Ok(v3(x, y, z)), _ => bail!("{at} must be three numbers [x, y, z], not {}", j.dump()) }
}
/// "#rrggbb" (sRGB) or [r, g, b] (linear, may exceed 1)
fn color(j: &Json, at: &str) -> Res<V3> {
    if let Some(s) = j.str() {
        let h = s.strip_prefix('#').filter(|h| h.len() == 6).and_then(|h| u32::from_str_radix(h, 16).ok());
        let Some(h) = h else { bail!("{at}: {s:?} is not a colour; write \"#rrggbb\" or [r, g, b] in linear light") };
        return Ok(v3((h >> 16 & 255) as f32, (h >> 8 & 255) as f32, (h & 255) as f32).map(|c| srgb_to_linear(c / 255.0)));
    }
    let c = vec3(j, at)?;
    if c.min_el() < 0.0 { bail!("{at}: a colour cannot be negative"); }
    Ok(c)
}
fn color_or(j: &Json, key: &str, at: &str, or: V3) -> Res<V3> { j.get(key).map_or(Ok(or), |c| color(c, &format!("{at}.{key}"))) }
fn unit(j: &Json, key: &str, at: &str) -> Res<V3> {
    let Some(v) = j.get(key) else { bail!("{at} needs {key:?}: [x, y, z] pointing to the light, y up") };
    let v = vec3(v, &format!("{at}.{key}"))?.norm();
    if v.len2() == 0.0 { bail!("{at}.{key} must not be zero"); }
    Ok(v)
}
trait Map { fn map(self, f: impl Fn(f32) -> f32) -> V3; }
impl Map for V3 { fn map(self, f: impl Fn(f32) -> f32) -> V3 { v3(f(self.x), f(self.y), f(self.z)) } }

impl Look {
    /// A built-in look by name.
    pub fn preset(name: &str) -> Res<Look> {
        let i = one_of(&Json::Str(name.into()), "look", &LOOKS)?;
        let mut l = Look::blank();
        l.apply(&Json::parse([STUDIO, DAY, OVERCAST, DARK][i])?, &mut |_| unreachable!("built-in looks have no files"))?;
        l.name = name.into();
        Ok(l)
    }
    fn blank() -> Look {
        let k = V3::splat(0.0);
        Look {
            name: "custom".into(), background: Background::Sky, sky: Sky { top: k, horizon: k, ground: k, lobes: vec![], image: None, turn: 0.0 }, env: 1.0, lights: vec![],
            fog: None, absorb: k, exposure: 1.0, tone: Tone::Aces, ground: None, caustics: None, follow_camera: false,
        }
    }
    /// The name of a built-in look, or an object: `base` names the look it starts from (default `studio`), every other key replaces that part.
    /// `load` fetches the file named by `sky.image` (.hdr, PNG, JPEG or WebP).
    pub fn from_json(j: &Json, load: &mut dyn FnMut(&str) -> Res<Vec<u8>>) -> Res<Look> {
        if let Some(name) = j.str() { return Look::preset(name); }
        let mut l = Look::preset(match j.get("base") { None => "studio", Some(b) => b.str().ok_or_else(|| base::Error("look.base must be the name of a built-in look".into()))? })?;
        l.name = "custom".into();
        l.apply(j, load)?;
        Ok(l)
    }
    fn apply(&mut self, j: &Json, load: &mut dyn FnMut(&str) -> Res<Vec<u8>>) -> Res<()> {
        keys(j, "look", &["name", "base", "background", "sky", "env", "lights", "fog", "absorb", "exposure", "tone", "ground", "caustics", "follow_camera"])?;
        if let Some(n) = j.get("name") { self.name = n.str().ok_or_else(|| base::Error("look.name must be text".into()))?.into(); }
        match j.get("background") {
            None => {}
            Some(Json::Str(s)) if !s.starts_with('#') => self.background = [Background::Sky, Background::None][one_of(&Json::Str(s.clone()), "look.background", &["sky", "none"])?],
            Some(Json::Arr(a)) if a.len() == 2 => self.background = Background::Gradient(color(&a[0], "look.background[0]")?, color(&a[1], "look.background[1]")?),
            Some(c) => { let c = color(c, "look.background")?; self.background = Background::Gradient(c, c); }
        }
        if let Some(s) = j.get("sky") {
            keys(s, "look.sky", &["top", "horizon", "ground", "lobes", "image", "turn_deg"])?;
            let k = &mut self.sky;
            for (key, c) in [("top", &mut k.top), ("horizon", &mut k.horizon), ("ground", &mut k.ground)] { *c = color_or(s, key, "look.sky", *c)?; }
            k.turn = num(s, "turn_deg", "look.sky", k.turn.to_degrees(), -360.0, 360.0)?.to_radians();
            if let Some(l) = s.get("lobes") {
                if l.arr().len() > 64 { bail!("look.sky.lobes has {} lamps, the limit is 64", l.arr().len()); }
                k.lobes = l.arr().iter().enumerate().map(|(i, l)| {
                    let at = format!("look.sky.lobes[{i}]");
                    keys(l, &at, &["from", "size_deg", "color", "intensity"])?;
                    Ok(Lobe { from: unit(l, "from", &at)?, size: num(l, "size_deg", &at, 20.0, 1.0, 180.0)?.to_radians(), color: color_or(l, "color", &at, V3::splat(1.0))? * num(l, "intensity", &at, 1.0, 0.0, 1e5)? })
                }).collect::<Res<_>>()?;
            }
            if let Some(f) = s.get("image") {
                let Some(f) = f.str() else { bail!("look.sky.image must be a file name") };
                k.image = Some(Arc::new(equirect(&load(f)?).map_err(|e| base::Error(format!("look.sky.image {f:?}: {e}")))?));
            }
        }
        self.env = num(j, "env", "look", self.env, 0.0, 1e4)?;
        self.exposure = num(j, "exposure", "look", self.exposure, 0.0, 1e4)?;
        self.follow_camera = flag(j, "follow_camera", "look", self.follow_camera)?;
        if let Some(t) = j.get("tone") { self.tone = [Tone::None, Tone::Aces, Tone::Agx][one_of(t, "look.tone", &["none", "aces", "agx"])?]; }
        if let Some(a) = j.get("absorb") { self.absorb = color(a, "look.absorb")?; }
        if let Some(l) = j.get("lights") {
            let Json::Arr(l) = l else { bail!("look.lights must be a list") };
            if l.len() > 16 { bail!("look.lights has {} lights, the limit is 16", l.len()); }
            self.lights = l.iter().enumerate().map(|(i, l)| light(l, &format!("look.lights[{i}]"))).collect::<Res<_>>()?;
        }
        if let Some(f) = j.get("fog") {
            self.fog = if *f == Json::Null { None } else {
                keys(f, "look.fog", &["color", "density"])?;
                Some(Fog { color: color_or(f, "color", "look.fog", V3::splat(0.5))?, density: num(f, "density", "look.fog", 0.0, 0.0, 1e3)? })
            };
        }
        if let Some(g) = j.get("ground") {
            self.ground = if *g == Json::Null { None } else {
                keys(g, "look.ground", &["color", "y", "contact", "grid"])?;
                let color = match g.get("color") { None | Some(Json::Null) => None, Some(c) => Some(color(c, "look.ground.color")?) };
                let y = match g.get("y") { None | Some(Json::Null) => None, Some(_) => Some(num(g, "y", "look.ground", 0.0, -1e6, 1e6)?) };
                Some(Ground { color, y, contact: num(g, "contact", "look.ground", 1.0, 0.0, 1.0)?, grid: num(g, "grid", "look.ground", 0.0, 0.0, 1e6)? })
            };
        }
        if let Some(c) = j.get("caustics") {
            self.caustics = if *c == Json::Null { None } else {
                keys(c, "look.caustics", &["strength", "scale", "time"])?;
                Some(Caustics { strength: num(c, "strength", "look.caustics", 0.5, 0.0, 10.0)?, scale: num(c, "scale", "look.caustics", 0.5, 1e-4, 1e4)?, time: num(c, "time", "look.caustics", 0.0, 0.0, 1e6)? })
            };
        }
        Ok(())
    }
}
fn light(l: &Json, at: &str) -> Res<Light> {
    let Some(kind) = l.get("type") else { bail!("{at} needs \"type\": sun, hemisphere or point") };
    let kind = one_of(kind, &format!("{at}.type"), &["sun", "hemisphere", "point"])?;
    keys(l, at, [&["type", "from", "color", "intensity", "shadow"][..], &["type", "sky", "ground", "intensity"], &["type", "at", "color", "intensity", "range", "decay", "shadow", "relative"]][kind])?;
    let (white, power) = (V3::splat(1.0), num(l, "intensity", at, 1.0, 0.0, 1e7)?);
    let shadow = flag(l, "shadow", at, true)?;
    Ok(match kind {
        0 => Light::Sun { from: unit(l, "from", at)?, color: color_or(l, "color", at, white)? * power, shadow },
        1 => Light::Hemisphere { sky: color_or(l, "sky", at, white)? * power, ground: color_or(l, "ground", at, V3::splat(0.2))? * power },
        _ => {
            let Some(p) = l.get("at") else { bail!("{at} needs \"at\": [x, y, z]") };
            Light::Point {
                at: vec3(p, &format!("{at}.at"))?, color: color_or(l, "color", at, white)? * power, range: num(l, "range", at, 0.0, 0.0, 1e6)?,
                decay: num(l, "decay", at, 2.0, 0.0, 8.0)?, shadow, relative: flag(l, "relative", at, false)?,
            }
        }
    })
}
