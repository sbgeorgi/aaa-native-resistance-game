//! What one ray sees. The lit mode follows three.js r180 MeshStandardMaterial / MeshPhysicalMaterial chunk by chunk.
use crate::{cam::Cam, env::{cosine, hammersley}, look::{Background, Ground, Light, Tone}, stage::{Surf, Stage}, Mode, Scenery};
use base::{image::srgb_to_linear, par, v2, v3, V2, V3};
use gltf::Alpha;
use std::{f32::consts::PI, sync::Arc};

const ONE: V3 = v3(1.0, 1.0, 1.0);
const ZERO: V3 = v3(0.0, 0.0, 0.0);
fn sat(v: f32) -> f32 { v.clamp(0.0, 1.0) }
fn mix(a: f32, b: f32, t: f32) -> f32 { a + (b - a) * t }
fn smooth(a: f32, b: f32, v: f32) -> f32 { let t = sat((v - a) / (b - a)); t * t * (3.0 - 2.0 * t) }
fn rgb(c: [f32; 4]) -> V3 { v3(c[0], c[1], c[2]) }
fn each(c: V3, f: impl Fn(f32) -> f32) -> V3 { v3(f(c.x), f(c.y), f(c.z)) }
fn luma(c: V3) -> f32 { c.dot(v3(0.2126, 0.7152, 0.0722)) }

/// Tone curves of three.js, linear in, linear 0..1 out.
pub(crate) fn tone(t: Tone, c: V3) -> V3 {
    let m = |a: [[f32; 3]; 3], c: V3| V3::from(a[0]) * c.x + V3::from(a[1]) * c.y + V3::from(a[2]) * c.z;
    let c = match t {
        Tone::None => c,
        Tone::Aces => {
            let c = m([[0.59719, 0.07600, 0.02840], [0.35458, 0.90834, 0.13383], [0.04823, 0.01566, 0.83777]], c / 0.6);
            let c = each(c, |v| (v * (v + 0.0245786) - 0.000090537) / (v * (0.983729 * v + 0.4329510) + 0.238081));
            m([[1.60475, -0.10208, -0.00327], [-0.53108, 1.10813, -0.07276], [-0.07367, -0.00605, 1.07602]], c)
        }
        Tone::Agx => {
            let c = m([[0.6274, 0.0691, 0.0164], [0.3293, 0.9195, 0.0880], [0.0433, 0.0113, 0.8956]], c);
            let c = m([[0.856627153315983, 0.137318972929847, 0.11189821299995], [0.0951212405381588, 0.761241990602591, 0.0767994186031903], [0.0482516061458583, 0.101439036467562, 0.811302368396859]], c);
            let c = each(c, |v| {
                let x = sat((v.max(1e-10).log2() + 12.47393) / (4.026069 + 12.47393));
                let (x2, x4) = (x * x, x * x * x * x);
                15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232
            });
            let c = m([[1.1271005818144368, -0.1413297634984383, -0.14132976349843826], [-0.11060664309660323, 1.157823702216272, -0.11060664309660294], [-0.016493938717834573, -0.016493938717834257, 1.2519364065950405]], c);
            m([[1.6605, -0.1246, -0.0182], [-0.5876, 1.1329, -0.1006], [-0.0728, -0.0083, 1.1187]], each(c, |v| v.max(0.0).powf(2.2)))
        }
    };
    each(c, sat)
}

/// How open the sky is over the ground round the asset, for the soft shadow it stands in.
pub(crate) struct Contact { lo: V2, step: f32, n: usize, px: Vec<f32> }
impl Contact {
    fn new(s: &Stage, y: f32) -> Contact {
        const N: usize = 56;
        let (c, r) = s.ball();
        let size = ((s.hi.x - s.lo.x).max(s.hi.z - s.lo.z) + (s.hi.y - s.lo.y)).max(1e-6) * 1.3;
        let (lo, step) = (v2(c.x - size * 0.5, c.z - size * 0.5), size / N as f32);
        let up = v3(0.0, 1.0, 0.0);
        let open = |i: usize| {
            const RAYS: u32 = 48;
            let o = v3(lo.x + (i % N) as f32 * step + step * 0.5, y + r * 1e-4, lo.y + (i / N) as f32 * step + step * 0.5);
            (0..RAYS).filter(|&k| s.lit(o, cosine(up, hammersley(k, RAYS)), r * 1.5)).count() as f32 / RAYS as f32
        };
        let raw = par::fill(N * N, N, open);
        // a small blur hides the steps of 48 shared directions
        let px = (0..N * N).map(|i| {
            let (x, y) = ((i % N) as i32, (i / N) as i32);
            let (mut sum, mut w) = (0.0, 0.0);
            for dy in -1..=1 { for dx in -1..=1 {
                let (a, b) = (x + dx, y + dy);
                if a < 0 || b < 0 || a >= N as i32 || b >= N as i32 { continue; }
                let k = if dx == 0 { 2.0 } else { 1.0 } * if dy == 0 { 2.0 } else { 1.0 };
                sum += raw[b as usize * N + a as usize] * k;
                w += k;
            } }
            sum / w
        }).collect();
        Contact { lo, step, n: N, px }
    }
    fn get(&self, x: f32, z: f32) -> f32 {
        let (x, y) = ((x - self.lo.x) / self.step - 0.5, (z - self.lo.y) / self.step - 0.5);
        let top = self.n as f32 - 1.001;
        if !(x > 0.0 && y > 0.0 && x < top && y < top) { return 1.0; }
        let (i, j) = (x as usize, y as usize);
        let (fx, fy, k) = (x - i as f32, y - j as f32, j * self.n + i);
        let v = mix(mix(self.px[k], self.px[k + 1], fx), mix(self.px[k + self.n], self.px[k + self.n + 1], fx), fy);
        // open ground at the rim, whatever stands there
        let edge = x.min(y).min(top - x).min(top - y) / (self.n as f32 * 0.15);
        mix(1.0, v, sat(edge))
    }
}

/// a light in world space
enum Lamp { Far { to: V3, color: V3, shadow: bool }, Near { at: V3, color: V3, range: f32, decay: f32, shadow: bool }, Dome { sky: V3, ground: V3 } }

/// Everything one picture needs per ray.
pub(crate) struct Shot<'a> {
    s: &'a Stage<'a>, k: &'a Scenery, mode: Mode,
    eye: V3, r: V3, u: V3, f: V3,
    /// half extents of the picture at distance 1 (perspective) or in metres (parallel)
    half: V2, ortho: bool,
    /// one pixel, as a share of `half`
    px: V2,
    lamps: Vec<Lamp>,
    /// turns world directions into the look's space
    turn: (f32, f32),
    ground: Option<(Ground, f32, Arc<Contact>)>,
    mid: V3, radius: f32,
}
/// colour, share of the light behind that comes through, per channel, and one bit for each light a shadow takes away
struct Layer { c: V3, through: V3, dark: u32 }

/// What a pixel shows, packed for finding edges: surface and shadows 8 bits, normal 2 x 6, distance 12.
fn tag(what: u32, x: f32, y: f32, depth: f32) -> u32 {
    let q = |v: f32, n: u32| (sat(v) * n as f32) as u32;
    (what.wrapping_mul(0x9E37_79B1) >> 24) << 24 | q(x * 0.5 + 0.5, 63) << 18 | q(y * 0.5 + 0.5, 63) << 12 | q(depth, 4095)
}
/// Whether two neighbours lie on different surfaces, across a crease or a step, or on two sides of a shadow line.
pub(crate) fn edge(a: u32, b: u32) -> bool {
    let far = |shift: u32, bits: u32, by: u32| { let m = (1 << bits) - 1; (a >> shift & m).abs_diff(b >> shift & m) > by };
    far(24, 8, 0) || far(18, 6, 6) || far(12, 6, 6) || far(0, 12, 40)
}

fn fresnel(f0: V3, f90: f32, vh: f32) -> V3 { let k = (((-5.55473 * vh) - 6.98316) * vh).exp2(); f0 * (1.0 - k) + ONE * (f90 * k) }
/// GGX distribution times height-correlated Smith visibility
fn ggx(rough: f32, nl: f32, nv: f32, nh: f32) -> f32 {
    let a2 = rough.powi(4);
    let v = 0.5 / (nl * (a2 + (1.0 - a2) * nv * nv).sqrt() + nv * (a2 + (1.0 - a2) * nl * nl).sqrt()).max(1e-6);
    let d = nh * nh * (a2 - 1.0) + 1.0;
    v * a2 / (PI * d * d)
}
/// the fitted split-sum table: scale and bias of f0
fn dfg(rough: f32, nv: f32) -> (f32, f32) {
    let (x, y, z, w) = (1.0 - rough, 0.0425 - 0.0275 * rough, 1.04 - 0.572 * rough, 0.022 * rough - 0.04);
    let a = (x * x).min((-9.28 * nv).exp2()) * x + y;
    (z - 1.04 * a, w + 1.04 * a)
}

impl<'a> Shot<'a> {
    pub fn new(s: &'a Stage<'a>, cam: &Cam, k: &'a Scenery, mode: Mode, w: usize, h: usize) -> Shot<'a> {
        let (r, u, f) = cam.axes();
        let (mid, radius) = s.ball();
        let yaw = if k.look.follow_camera { cam.yaw() } else { 0.0 };
        let turn = yaw.sin_cos();
        let world = |d: V3| v3(d.x * turn.1 + d.z * turn.0, d.y, d.z * turn.1 - d.x * turn.0);
        let lamps = k.look.lights.iter().map(|l| match *l {
            Light::Sun { from, color, shadow } => Lamp::Far { to: world(from), color, shadow },
            Light::Hemisphere { sky, ground } => Lamp::Dome { sky, ground },
            Light::Point { at, color, range, decay, shadow, relative } => {
                if relative { Lamp::Near { at: mid + world(at) * radius, color: color * radius.powf(decay), range: range * radius, decay, shadow } }
                else { Lamp::Near { at: world(at), color, range, decay, shadow } }
            }
        }).collect();
        let hy = cam.ortho.map_or((cam.fov_deg.to_radians() * 0.5).tan(), |h| h * 0.5);
        let ground = k.look.ground.filter(|_| mode == Mode::Lit && k.look.background != Background::None).map(|g| {
            let y = g.y.unwrap_or(s.lo.y);
            let mut c = s.contact.lock().unwrap_or_else(|e| e.into_inner());
            let map = match &*c { Some((b, m)) if *b == y.to_bits() => m.clone(), _ => { let m = Arc::new(Contact::new(s, y)); *c = Some((y.to_bits(), m.clone())); m } };
            (g, y, map)
        });
        Shot { s, k, mode, eye: cam.eye, r, u, f, half: v2(hy * w as f32 / h as f32, hy), ortho: cam.ortho.is_some(), px: v2(2.0 / w as f32, 2.0 / h as f32), lamps, turn, ground, mid, radius }
    }

    fn sky_dir(&self, d: V3) -> V3 { let (s, c) = self.turn; v3(d.x * c - d.z * s, d.y, d.z * c + d.x * s) }

    /// Display-linear colour, coverage and tag (see `edge`) at a point of the picture, -1..1 with y up.
    pub fn see(&self, x: f32, y: f32) -> (V3, f32, u32) {
        let (right, down) = (self.r * (self.half.x * self.px.x), self.u * (-self.half.y * self.px.y));
        let side = self.r * (x * self.half.x) + self.u * (y * self.half.y);
        // t counts along the view axis either way
        let (o, d) = if self.ortho { (self.eye - self.f * (self.radius * 4.0) + side, self.f) } else { (self.eye, self.f + side) };
        let step = |t: f32| if self.ortho { [right, down] } else { [right * t, down * t] };
        let far = d.len();
        let (mut out, mut thr) = (ZERO, ONE);
        let mut floor = self.ground.as_ref().and_then(|(g, y, c)| { let t = (y - o.y) / d.y; (d.y < 0.0 && t > 0.0).then_some((t, g, c)) });
        // everything on the way in one number; normal and distance of the first thing
        let (mut what, mut first) = (0u32, None);
        let depth = |t: f32| { let t = t * far; ((t - (self.mid - o).len()) / self.radius + 1.0) * 0.5 };
        let (mut from, mut done) = (0.0, [u32::MAX; 24]);
        for layer in 0..done.len() {
            let seen = &done[..layer];
            let hit = if layer == 0 { self.s.bvh.hit(o, d, 0.0, f32::INFINITY) } else { self.s.bvh.hit_if(o, d, from, f32::INFINITY, &|t| !seen.contains(&t)) };
            if let Some((t, g, c)) = floor.filter(|f| hit.is_none_or(|h| f.0 < h.t)) {
                let l = self.floor(g, c, o + d * t, step(t), d);
                let l = self.air(l, t, far);
                what = what.wrapping_mul(31).wrapping_add(l.dark + 1);
                first.get_or_insert((0.0, 0.0, 0.0));
                out += l.c * thr;
                thr = thr * l.through;
                floor = None;
            }
            let Some(h) = hit else { break };
            (from, done[layer]) = (h.t, h.tri);
            let s = self.s.surf(&h, d, step(h.t));
            let Some(l) = self.layer(&s, d / -far) else { continue };
            let l = if self.mode == Mode::Lit { self.air(l, h.t, far) } else { l };
            what = what.wrapping_mul(31).wrapping_add((l.dark + 2) ^ s.inst.t0.wrapping_mul(64));
            first.get_or_insert((s.n.dot(self.r), s.n.dot(self.u), depth(h.t)));
            out += l.c * thr;
            thr = thr * l.through;
            if thr.max_el() < 1.0 / 512.0 { break; }
        }
        let (nx, ny, z) = first.unwrap_or_default();
        let tag = tag(what, nx, ny, z);
        let cover = 1.0 - sat(thr.dot(ONE) / 3.0);
        if self.mode != Mode::Lit { return (out + thr * srgb_to_linear(0.17), 1.0, tag); }
        let look = &self.k.look;
        if look.background != Background::None { out += thr * self.back(d / far, y); }
        let c = tone(look.tone, out * look.exposure);
        // straight alpha: the colour of what is there, not mixed with black
        if look.background == Background::None { (if cover > 0.0 { tone(look.tone, out * (look.exposure / cover)) } else { ZERO }, cover, tag) } else { (c, 1.0, tag) }
    }

    fn back(&self, d: V3, y: f32) -> V3 {
        match self.k.look.background {
            Background::Sky => self.k.look.sky.radiance(self.sky_dir(d)),
            Background::Gradient(a, b) => b.lerp(a, y * 0.5 + 0.5),
            Background::None => ZERO,
        }
    }
    /// absorption, then fog, over the way to the camera
    fn air(&self, l: Layer, depth: f32, far: f32) -> Layer {
        let (look, cover) = (&self.k.look, ONE - l.through);
        let mut c = l.c;
        if look.absorb != ZERO { let a = look.absorb * (-depth * far); c = v3(c.x * a.x.exp(), c.y * a.y.exp(), c.z * a.z.exp()); }
        if let Some(f) = look.fog { let k = 1.0 - (-(f.density * depth).powi(2)).exp(); c = c * (1.0 - k) + f.color * cover * k; }
        Layer { c, ..l }
    }

    /// calls f(direction to the light, its colour here) for every light that reaches `p`; returns a bit for each one in shadow
    fn lights(&self, p: V3, n: V3, start: V3, mut f: impl FnMut(V3, V3)) -> u32 {
        let mut dark = 0;
        for (i, l) in self.lamps.iter().enumerate() {
            let (to, mut c, far, shadow) = match *l {
                Lamp::Far { to, color, shadow } => (to, color, f32::INFINITY, shadow),
                Lamp::Near { at, color, range, decay, shadow } => {
                    let v = at - p;
                    let d = v.len().max(1e-9);
                    let mut k = 1.0 / d.powf(decay).max(0.01);
                    if range > 0.0 { k *= sat(1.0 - (d / range).powi(4)).powi(2); }
                    (v / d, color * k, d, shadow)
                }
                Lamp::Dome { .. } => continue,
            };
            if n.dot(to) <= 0.0 || c.max_el() <= 0.0 { continue; }
            if shadow && !self.s.lit(start, to, far) { dark |= 1 << (i % 24); continue; }
            if let (Some(w), Lamp::Far { .. }) = (&self.k.look.caustics, l) { c = c * (1.0 + w.strength * (ripples(p, to, w.scale, w.time) - 1.0)).max(0.0); }
            f(to, c);
        }
        dark
    }
    fn dome(&self, n: V3) -> V3 {
        self.lamps.iter().fold(ZERO, |a, l| if let Lamp::Dome { sky, ground } = l { a + ground.lerp(*sky, 0.5 * n.y + 0.5) } else { a })
    }

    fn floor(&self, g: &Ground, open: &Contact, p: V3, dp: [V3; 2], d: V3) -> Layer {
        let n = v3(0.0, 1.0, 0.0);
        let ambient = self.k.env.diffuse(n) * self.k.look.env + self.dome(n) / PI;
        let (mut sun, mut all) = (ZERO, ZERO);
        let start = p + n * (self.radius * 1e-4);
        let dark = self.lights(p, n, start, |to, c| sun += c * (n.dot(to) / PI));
        let ao = mix(1.0, open.get(p.x, p.z), g.contact);
        let away = (p - self.mid).dot(v3(1.0, 0.0, 0.0)).hypot(p.z - self.mid.z) / self.radius;
        let fade = 1.0 - smooth(1.8, 5.0, away);
        let mut l = match g.color {
            Some(c) => Layer { c: c * (ambient * ao + sun) * fade, through: ONE * (1.0 - fade), dark },
            None => {
                for l in &self.lamps { if let Lamp::Far { to, color, .. } = l { all += *color * (to.y.max(0.0) / PI); } }
                // point lights fall off, so they only count where they arrive
                let share = luma(ambient * ao + sun) / luma(ambient + all).max(1e-6);
                Layer { c: ZERO, through: ONE * mix(1.0, sat(share), fade), dark }
            }
        };
        if g.grid > 0.0 {
            // lines one pixel wide, dropped where they would run together
            let line = |x: f32, dx: f32| { let w = (dx / g.grid).max(1e-9); let e = (x / g.grid - (x / g.grid).round()).abs() / w; sat(1.2 - e) * sat(0.4 / w - 1.0) };
            let slide = |q: V3| q - d * (q.y / d.y);
            let (a, b) = (slide(dp[0]), slide(dp[1]));
            let k = line(p.x, a.x.hypot(b.x)).max(line(p.z, a.z.hypot(b.z))) * 0.45 * fade;
            l = Layer { c: l.c * (1.0 - k), through: l.through * (1.0 - k), dark };
        }
        l
    }

    /// None = nothing there (culled or cut out)
    fn layer(&self, s: &Surf, v: V3) -> Option<Layer> {
        let m = s.inst.mat;
        if !s.front && !m.double { return None; }
        let base = self.s.base(s);
        let alpha = match m.alpha { Alpha::Opaque => 1.0, Alpha::Mask(c) => if base[3] < c { return None } else { 1.0 }, Alpha::Blend => sat(base[3]) };
        if alpha <= 0.0 { return None; }
        if self.mode != Mode::Lit { return Some(Layer { c: self.study(s, rgb(base)), through: ZERO, dark: 0 }); }
        if m.unlit { return Some(Layer { c: rgb(base) * alpha, through: ONE * (1.0 - alpha), dark: 0 }); }
        let (c, through, dark) = self.shade(s, v, rgb(base));
        Some(Layer { c: c * alpha, through: ONE * (1.0 - alpha) + through * alpha, dark })
    }

    fn normal(&self, s: &Surf) -> V3 {
        let m = s.inst.mat;
        let Some(t) = &m.normal_tex else { return s.n };
        let c = self.s.read(s, t);
        let (tx, ty) = self.s.frame(s, &t.tex);
        let k = 2.0 * m.normal_scale;
        let n = (tx * ((c[0] - 0.5) * k) + ty * ((c[1] - 0.5) * k) + s.n * (c[2] * 2.0 - 1.0)).norm();
        if n.len2() > 0.0 { n } else { s.n }
    }
    /// occlusion, roughness, metal
    fn orm(&self, s: &Surf) -> V3 {
        let m = s.inst.mat;
        let mr = m.mr_tex.as_ref().map_or([1.0; 4], |t| self.s.read(s, t));
        let ao = if m.ao_in_mr { mr[0] } else { m.ao_tex.as_ref().map_or(1.0, |t| self.s.read(s, t)[0]) };
        v3((ao - 1.0) * m.ao + 1.0, m.rough * mr[1], m.metal * mr[2])
    }

    /// light towards `v`, and how much of what lies behind shows through (transmission)
    fn shade(&self, s: &Surf, v: V3, base: V3) -> (V3, V3, u32) {
        let (m, st, env, power) = (s.inst.mat, self.s, &self.k.env, self.k.look.env);
        let n = self.normal(s);
        let orm = self.orm(s);
        let (ao, metal) = (orm.x, orm.z);
        let rough = (orm.y.max(0.0525) + s.bend).min(1.0);
        let diffuse = base * (1.0 - metal);
        let (mut f0, mut f90) = (V3::splat(0.04).lerp(base, metal), 1.0);
        let phys = m.phys.as_deref();
        if let Some(p) = phys {
            let k = p.specular * p.specular_tex.as_ref().map_or(1.0, |t| st.read(s, t)[3]);
            let c = p.specular_color * p.specular_color_tex.as_ref().map_or(ONE, |t| rgb(st.read(s, t)));
            f90 = mix(k, 1.0, metal);
            f0 = ((c * ((p.ior - 1.0) / (p.ior + 1.0)).powi(2)).min(ONE) * k).lerp(base, metal);
        }
        let nv = sat(n.dot(v));
        let (mut spec, mut diff) = (ZERO, ZERO);

        let coat = phys.filter(|p| p.coat > 0.0).map(|p| {
            let k = sat(p.coat * p.coat_tex.as_ref().map_or(1.0, |t| st.read(s, t)[0]));
            let r = (p.coat_rough * p.coat_rough_tex.as_ref().map_or(1.0, |t| st.read(s, t)[1])).max(0.0525) + s.bend;
            (k, r.min(1.0), sat(s.n.dot(v)))
        });
        let sheen = phys.filter(|p| p.sheen != ZERO).map(|p| {
            let c = p.sheen * p.sheen_tex.as_ref().map_or(ONE, |t| rgb(st.read(s, t)));
            (c, (p.sheen_rough * p.sheen_rough_tex.as_ref().map_or(1.0, |t| st.read(s, t)[3])).clamp(0.07, 1.0))
        });
        let (mut coat_light, mut sheen_light) = (ZERO, ZERO);
        let start = st.lifted(s) + s.ng * (self.radius * 2e-5 + s.p.abs().max_el() * 1e-6);
        // the coat has no normal map, so there the surface itself decides which lights count
        let dark = self.lights(s.p, if coat.is_some() { s.n } else { n }, start, |l: V3, c: V3| {
            let h = (l + v).norm();
            let (nl, nh, vh) = (sat(n.dot(l)), sat(n.dot(h)), sat(v.dot(h)));
            let e = c * nl;
            spec += e * fresnel(f0, f90, vh) * ggx(rough, nl, nv, nh);
            diff += e * diffuse / PI;
            if let Some((_, r, cv)) = coat { let cl = sat(s.n.dot(l)); coat_light += c * cl * fresnel(V3::splat(0.04), 1.0, vh) * ggx(r, cl, cv, sat(s.n.dot(h))); }
            if let Some((c, r)) = sheen {
                let ia = 1.0 / (r * r);
                let d = (2.0 + ia) * (1.0 - nh * nh).max(0.0078125).powf(ia * 0.5) / (2.0 * PI);
                sheen_light += e * c * (d * sat(1.0 / (4.0 * (nl + nv - nl * nv)).max(1e-6)));
            }
        });

        // light from all around
        let look_dir = |n: V3, r: f32| self.sky_dir((n * (2.0 * n.dot(v)) - v).lerp(n, r * r).norm());
        let around = env.diffuse(self.sky_dir(n)) * power;
        let (a, b) = dfg(rough, nv);
        let single = f0 * a + ONE * (f90 * b);
        let ems = 1.0 - (a + b);
        let avg = f0 + (ONE - f0) * 0.047619;
        let multi = each3(single * avg, ONE - avg * ems, |x, y| x / y) * ems;
        let mut idiff = self.dome(n) * diffuse / PI + diffuse * (1.0 - (single + multi).max_el()) * around;
        let mut ispec = env.specular(look_dir(n, rough), rough) * power * single + multi * around;
        idiff = idiff * ao;
        ispec = ispec * sat((nv + ao).powf((-16.0 * rough - 1.0).exp2()) - 1.0 + ao);

        let mut through = ZERO;
        let mut body = diff + idiff;
        if let Some(p) = phys.filter(|p| p.transmission > 0.0) {
            let t = sat(p.transmission * p.transmission_tex.as_ref().map_or(1.0, |t| st.read(s, t)[0]));
            body = body * (1.0 - t);
            through = diffuse * p.tint * (ONE - single) * t;
        }
        let glow = m.emissive * m.emissive_tex.as_ref().map_or(ONE, |t| rgb(st.read(s, t)));
        let mut out = body + spec + ispec + glow;
        if let Some((c, r)) = sheen {
            let r2 = r * r;
            let (a, b) = if r < 0.25 { (-339.2 * r2 + 161.4 * r - 25.9, 44.0 * r2 - 23.7 * r + 3.26) } else { (-8.48 * r2 + 14.3 * r - 9.95, 1.97 * r2 - 3.27 * r + 0.72) };
            let dg = (a * nv + b).exp() + if r < 0.25 { 0.0 } else { 0.1 * (r - 0.25) };
            // three.js hands the irradiance itself to this term, hence no 1 / pi beyond the fit's own
            sheen_light += c * around * (PI * sat(dg / PI) * ao);
            out = out * (1.0 - 0.157 * c.max_el()) + sheen_light;
        }
        if let Some((k, r, cv)) = coat {
            let (a, b) = dfg(r, cv);
            coat_light += env.specular(look_dir(s.n, r), r) * (power * (0.04 * a + b) * ao);
            out = each3(out, ONE - fresnel(V3::splat(0.04), 1.0, cv) * k, |x, y| x * y) + coat_light * k;
        }
        (out, through, dark)
    }

    /// the modes that show data instead of light; the result is display-linear
    fn study(&self, s: &Surf, base: V3) -> V3 {
        let eye = |n: V3| v3(n.dot(self.r), n.dot(self.u), -n.dot(self.f));
        let bytes = |c: V3| each(c, |c| srgb_to_linear(sat(c)));
        // light from over the left shoulder on a grey body
        let clay = |n: V3, c: V3| {
            let n = eye(n);
            let k = sat(n.dot(v3(-0.45, 0.6, 0.66)));
            let gloss = sat(n.dot(v3(-0.25, 0.33, 0.91))).powi(40);
            c * (0.16 + 0.12 * n.y + 0.72 * k) + ONE * (0.12 * gloss)
        };
        match self.mode {
            Mode::Normal => bytes(eye(self.normal(s)) * 0.5 + V3::splat(0.5)),
            Mode::Base => each(base, sat),
            Mode::Orm => bytes(self.orm(s)),
            Mode::Ao => bytes(V3::splat(self.orm(s).x)),
            Mode::Matcap => clay(self.normal(s), V3::splat(0.62)),
            Mode::Flat => clay(s.ng, V3::splat(0.62)),
            Mode::Wire => {
                // distance in pixels to each edge, from how fast its barycentric coordinate changes
                let slope = [(s.dx.x + s.dx.y).hypot(s.dy.x + s.dy.y), s.dx.x.hypot(s.dy.x), s.dx.y.hypot(s.dy.y)];
                let ink = (0..3).map(|k| sat(1.1 - s.bary[k] / slope[k].max(1e-12))).fold(0.0, f32::max);
                clay(s.ng, V3::splat(0.55)).lerp(v3(0.004, 0.012, 0.03), ink * 0.9)
            }
            Mode::Uv => {
                let set = s.inst.mat.base_tex.as_ref().map_or(0, |t| t.tex.uv);
                if !s.inst.has_uv(set) { return clay(s.n, v3(0.6, 0.0, 0.45)); }
                let (uv, dx, dy) = self.s.uv(s, set);
                let (u, w) = (uv.x - uv.x.floor(), uv.y - uv.y.floor());
                // 16 squares to the atlas; the size of a square on the model is the texel density
                let q = |x: f32, d: f32| { let p = (x * 8.0).fract(); let e = (0.5 - (p - 0.5).abs()).min((p - 0.5).abs()) / (d * 8.0).max(1e-9); (if p < 0.5 { 1.0 } else { -1.0 }) * sat(e) };
                let check = q(u, dx.x.hypot(dy.x)) * q(w, dx.y.hypot(dy.y));
                clay(s.n, v3(0.1 + 0.8 * u, 0.1 + 0.8 * w, 0.55 - 0.4 * u) * (1.0 + 0.35 * check))
            }
            Mode::Lit => ZERO,
        }
    }
}
fn each3(a: V3, b: V3, f: impl Fn(f32, f32) -> f32) -> V3 { v3(f(a.x, b.x), f(a.y, b.y), f(a.z, b.z)) }

/// Light net under water, mean about 1: two layers of cell borders that slide over each other, seen along the light on the plane y = 0.
fn ripples(p: V3, to: V3, scale: f32, time: f32) -> f32 {
    let k = p.y / to.y.max(0.05);
    let (x, y) = ((p.x - to.x * k) / scale, (p.z - to.z * k) / scale);
    let layer = |x: f32, y: f32, seed: u32| {
        let (cx, cy) = (x.floor(), y.floor());
        let (mut a, mut b) = (9.0f32, 9.0f32);
        for j in -1..=1 { for i in -1..=1 {
            let (gx, gy) = (cx + i as f32, cy + j as f32);
            let mut h = (gx as i32 as u32).wrapping_mul(0x9E37_79B1) ^ (gy as i32 as u32).wrapping_mul(0x85EB_CA77) ^ seed;
            h = (h ^ h >> 15).wrapping_mul(0x2C1B_3C6D);
            h ^= h >> 13;
            let (u, v) = ((h & 0xffff) as f32 / 65536.0, (h >> 16) as f32 / 65536.0);
            // the points circle, so the net moves without a seam in time
            let d = (gx + 0.5 + 0.35 * (time + u * 6.283).sin() - x).hypot(gy + 0.5 + 0.35 * (time * 1.13 + v * 6.283).cos() - y);
            if d < a { (a, b) = (d, a) } else { b = b.min(d) }
        } }
        (1.0 - (b - a) * 1.6).max(0.0)
    };
    let n = layer(x, y, 17).min(layer(x * 0.83 + 3.7 + time * 0.07, y * 0.83 - 1.3, 91) + 0.25);
    0.3 + 3.1 * n * n * n
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn tone_curves_match_reference_values() {
        // three.js chunks run by hand in double precision (tests/tone_oracle.py prints these)
        for (t, x, want) in crate::tests::TONES { let c = tone(t, V3::from(x)); assert!((c - V3::from(want)).abs().max_el() < 2e-3, "{t:?} {x:?}: {c:?} {want:?}"); }
    }
    #[test]
    fn a_white_furnace_loses_little() {
        // f0 = 1 in a uniform world: single + multiple scattering must give the light back
        for r in [0.1, 0.5, 1.0] { for nv in [0.2, 0.6, 1.0] {
            let (a, b) = dfg(r, nv);
            let (single, ems) = (a + b, 1.0 - a - b);
            let all = single + single / (1.0 - ems) * ems;
            assert!((all - 1.0).abs() < 0.02, "{r} {nv} {all}");
        } }
    }
    #[test]
    fn ripples_average_to_one() {
        let n = 200;
        let mean = (0..n * n).map(|i| ripples(v3((i % n) as f32 * 0.11, 0.0, (i / n) as f32 * 0.11), v3(0.0, 1.0, 0.0), 1.0, 2.0)).sum::<f32>() / (n * n) as f32;
        assert!((mean - 1.0).abs() < 0.12, "{mean}");
    }
}
