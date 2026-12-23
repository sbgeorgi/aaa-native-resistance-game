//! One tile of the atlas: which low triangle owns a sample, where its ray meets the high mesh, shading, and averaging into u8 texels.
use crate::{fill::srgb8, light::{Light, Query, RIM}, sample::{morton, net, Probe, Scene, Seed, Spot}, shade::{value, Buf, Pt, Shader}, Job, Report};
use base::{bail, image::to_u8, simd::F8, v2, Attr, Dom, Res, V2, V3};
use bvh::{Crossing, Hit as Met, Ray};

pub const BASE: usize = 0;
const NORMAL: usize = 1;
const ORM: usize = 2;
/// samples given to faces at once
const BLOCK: usize = 2048;
const BATCH: usize = 512;
/// the sample pattern repeats after this many texels
const PAT: usize = 16;
const NONE: u32 = u32::MAX;

/// texels of one map in a tile, texels per pixel of the sample grid, and that the other way round if it is whole
struct Map { kind: usize, w: usize, h: usize, sx: f32, sy: f32, whole: Option<(usize, usize)> }

/// A low triangle ready to be sampled; barycentrics are linear in the pixel position.
struct Setup { tri: u32, a: V2, du: V2, dv: V2, lo: V2, hi: V2, pos: [V3; 3], n: [V3; 3], t: [V3; 3], sign: f32, step: f32 }
impl Setup {
    /// direction rays come from
    fn up(&self, u: f32, v: f32) -> V3 {
        let n = lerp3(&self.n, u, v).norm();
        if n.len2() < 0.5 { (self.pos[1] - self.pos[0]).cross(self.pos[2] - self.pos[0]).norm() } else { n }
    }
    fn uv(&self, x: f32, y: f32) -> (f32, f32) { let d = v2(x, y) - self.a; (d.dot(self.du), d.dot(self.dv)) }
    /// closest point of the triangle in pixels, as barycentrics, and its squared distance
    fn closest(&self, x: f32, y: f32, px: &[V2; 3]) -> (f32, f32, f32) {
        let q = v2(x, y);
        let mut best = (f32::INFINITY, 0.0, 0.0);
        for (i, (u0, v0), (u1, v1)) in [(0, (0., 0.), (1., 0.)), (1, (1., 0.), (0., 1.)), (2, (0., 1.), (0., 0.))] {
            let (a, e) = (px[i], px[(i + 1) % 3] - px[i]);
            let t = ((q - a).dot(e) / e.len2().max(1e-20)).clamp(0.0, 1.0);
            let d = (a + e * t - q).len2();
            if d < best.0 { best = (d, u0 + (u1 - u0) * t, v0 + (v1 - v0) * t); }
        }
        best
    }
}
fn lerp3(v: &[V3; 3], a: f32, b: f32) -> V3 { v[0] + (v[1] - v[0]) * a + (v[2] - v[0]) * b }

pub struct Plan<'a> {
    job: &'a Job<'a>,
    scene: Scene<'a>,
    shaders: Vec<Shader<'a>>,
    maps: Vec<Map>,
    /// size of the sample grid and of a tile in it
    w: usize, h: usize, tw: usize, th: usize,
    nx: usize,
    uv: &'a Attr, normal: &'a Attr, tangent: Option<&'a Attr>, high_n: Option<&'a Attr>, mats: Option<&'a Attr>,
    /// low faces of tile i, ascending: list[start[i]..start[i + 1]]
    start: Vec<u32>, list: Vec<u32>,
    /// sample offsets inside a texel, x then y, padded with NaN to a multiple of 8 lanes
    pat: Vec<f32>, lanes: usize,
    /// occlusion the materials read, by number, then that of the ORM map if it is wanted
    queries: Vec<Query>, main: Option<usize>,
    pub flat_uv: usize,
}

/// Counts that end up in the `Report`.
pub struct Tally { faces: Vec<[u64; 2]>, hit: u64, near: u64, overlap: u64, texels: u64, above: f32, below: f32, not_finite: usize }
impl Tally {
    pub fn new(low_faces: usize) -> Tally { Tally { faces: vec![[0; 2]; low_faces], hit: 0, near: 0, overlap: 0, texels: 0, above: 0.0, below: 0.0, not_finite: 0 } }
    pub fn add(&mut self, t: &TileTally) {
        for &(f, n, miss) in &t.faces { let s = &mut self.faces[f as usize]; s[0] += n as u64; s[1] += miss as u64; }
        self.hit += t.hit;
        self.near += t.near;
        self.overlap += t.overlap;
        self.texels += t.texels;
        self.above = self.above.max(t.above);
        self.below = self.below.max(t.below);
        self.not_finite += t.not_finite;
    }
    pub fn report(&self, job: &Job, flat_uv: usize, texels: usize) -> Res<Report> {
        let n: u64 = self.faces.iter().map(|f| f[0]).sum();
        if n == 0 { bail!("no low face covers a texel: its uv must lie in 0..1{}", if job.only.is_some() { ", and `only` must name a material the low mesh has" } else { "" }); }
        if self.hit + self.near == 0 {
            let ((a, b), (c, d)) = (job.low.bounds(), job.high.bounds());
            bail!("no ray reached the high mesh (cage {} m, depth {} m): low spans {a:?} to {b:?}, high spans {c:?} to {d:?}. Move them together or raise cage and depth", job.cage, job.depth);
        }
        let share = |v: u64| (v as f64 / n as f64) as f32;
        let mut worst: Vec<(u32, f32)> = self.faces.iter().enumerate().filter(|(_, f)| f[1] > 0).map(|(i, f)| (i as u32, f[1] as f32 / f[0] as f32)).collect();
        // by number of missed samples, not by share: a big hole matters more than a sliver
        worst.sort_by_key(|w| (std::cmp::Reverse(self.faces[w.0 as usize][1]), w.0));
        worst.truncate(8);
        Ok(Report {
            coverage: self.texels as f32 / texels as f32, hit: share(self.hit), near: share(self.near), miss: share(n - self.hit - self.near), worst,
            overlap: share(self.overlap), flat_uv, above: self.above, below: self.below, not_finite: self.not_finite,
        })
    }
}
#[derive(Default)]
pub struct TileTally { faces: Vec<(u32, u32, u32)>, hit: u64, near: u64, overlap: u64, texels: u64, above: f32, below: f32, not_finite: usize }
/// Texels of one map in a tile; mask bit 0 = has a value, bit 1 = lies in a chart.
pub struct Piece { pub px: Vec<u8>, pub mask: Vec<u8> }
pub struct Tile { pub maps: Vec<Piece>, pub tally: TileTally }

impl<'a> Plan<'a> {
    pub fn new(job: &'a Job<'a>, scene: Scene<'a>, (shaders, probes): (Vec<Shader<'a>>, Vec<Probe>), wanted: &[(usize, (usize, usize))], (nx, ny): (usize, usize)) -> Res<Plan<'a>> {
        let low = job.low;
        let need = |name: &str, n: usize, how: &str| match low.attr(name) {
            Some(a) if a.n == n && a.dom != Dom::Face && a.data.iter().all(|v| v.is_finite()) => Ok(a),
            Some(a) => bail!("attribute {name} of the low mesh must hold {n} finite floats per corner or vertex, it is {:?} x {}", a.dom, a.n),
            None => bail!("the low mesh has no {name}: {how}"),
        };
        let uv = need("uv", 2, "unwrap and pack it first")?;
        let normal = need("normal", 3, "set it with geo::normals")?;
        let tangent = if job.sizes.normal.is_some() { Some(need("tangent", 4, "a normal map needs it, set it with geo::tangents")?) } else { None };
        let mat = low.attr("mat").filter(|a| a.dom == Dom::Face && a.n == 1);
        if job.only.is_some() && mat.is_none() { bail!("`only` picks low faces by material, but the low mesh has no mat attribute (one number per face)"); }
        let high_n = job.high_normal.or(job.high.attr("normal"));
        if let Some(a) = high_n.filter(|a| a.n != 3 || a.dom == Dom::Face || a.data.len() != 3 * if a.dom == Dom::Vert { job.high.pos.len() } else { 3 * job.high.tri.len() }) {
            bail!("the normals of the high mesh must be 3 floats per vertex or corner, they are {:?} x {}, {} floats", a.dom, a.n, a.data.len());
        }
        let (gw, gh) = wanted.iter().fold((0, 0), |a, m| (a.0.max(m.1.0), a.1.max(m.1.1)));
        let (s, lanes) = (job.samples as usize, (job.samples as usize).next_multiple_of(8));
        let mut pat = vec![f32::NAN; PAT * PAT * lanes * 2];
        for (t, p) in pat.chunks_exact_mut(lanes * 2).enumerate() {
            for i in (0..s).step_by(8) {
                let q = net(morton(t % PAT, t / PAT) * s as u32 + i as u32, &Seed::new(11)).map(|q| q.arr());
                for k in 0..(s - i).min(8) { p[i + k] = q[0][k]; p[lanes + i + k] = q[1][k]; }
            }
        }
        let mut queries: Vec<Query> = probes.into_iter().map(|probe| Query { probe, rays: job.mat_ao_rays }).collect();
        let orm = wanted.iter().find(|m| m.0 == ORM && job.ao.rays > 0).map(|m| m.1);
        let main = orm.map(|_| queries.len());
        // texels of a smaller map share the rays of several sample texels, but few rays in each would blur what is one texel wide
        queries.extend(orm.map(|(w, h)| Query { probe: Probe { radius: job.ao.radius, falloff: job.ao.falloff, inside: false, local: false }, rays: ((job.ao.rays as usize * w * h).div_ceil(gw * gh) as u32).max(job.ao.rays.min(32)) }));
        let mut p = Plan {
            job, scene, shaders, maps: wanted.iter().map(|&(kind, (w, h))| Map { kind, w: w / nx, h: h / ny, sx: w as f32 / gw as f32, sy: h as f32 / gh as f32, whole: (gw % w == 0 && gh % h == 0).then(|| (gw / w, gh / h)) }).collect(),
            w: gw, h: gh, tw: gw / nx, th: gh / ny, nx, uv, normal, tangent, high_n, mats: job.high.attr("mat"), start: vec![0; nx * ny + 1], list: vec![], pat, lanes,
            queries, main, flat_uv: 0,
        };
        let rim = p.rim() as f32;
        // tiles a face touches, also with the texels they look at beyond their border: counted, then listed
        let mut boxes: Vec<Option<[u32; 4]>> = Vec::with_capacity(low.tri.len());
        for f in 0..low.tri.len() {
            if job.only.is_some_and(|o| mat.is_some_and(|m| m.data[f] != o as f32)) { boxes.push(None); continue; }
            let px = p.px(f);
            let (lo, hi) = (px[0].min(px[1]).min(px[2]), px[0].max(px[1]).max(px[2]));
            let (w, h) = (gw as f32, gh as f32);
            // a hundredth of a texel is what rounding in a packer may cost
            if lo.x < -0.01 || lo.y < -0.01 || hi.x > w + 0.01 || hi.y > h + 0.01 {
                bail!("low face {f} has uv from ({}, {}) to ({}, {}), outside 0..1: pack the uv first, or leave the face out with `only`", lo.x / w, 1.0 - hi.y / h, hi.x / w, 1.0 - lo.y / h);
            }
            if (px[1] - px[0]).cross(px[2] - px[0]).abs() < 1e-6 { p.flat_uv += 1; boxes.push(None); continue; }
            let tile = |v: f32, side: usize, n: usize| ((v.max(0.0) / side as f32) as usize).min(n - 1) as u32;
            boxes.push(Some([tile(lo.x - rim, p.tw, nx), tile(lo.y - rim, p.th, ny), tile(hi.x + rim, p.tw, nx), tile(hi.y + rim, p.th, ny)]));
        }
        let mut total = 0usize;
        for b in boxes.iter().flatten() {
            total += (b[2] - b[0] + 1) as usize * (b[3] - b[1] + 1) as usize;
            // 16 MB of list; charts that do not overlap stay far below, even at 8192
            if total > 1 << 22 { bail!("the uv of the low mesh overlaps itself too much to bake ({} faces); pack it first", low.tri.len()); }
        }
        let each = |f: &mut dyn FnMut(usize, u32)| for (i, b) in boxes.iter().enumerate() {
            if let Some([x0, y0, x1, y1]) = *b { for y in y0..=y1 { for x in x0..=x1 { f(y as usize * nx + x as usize, i as u32); } } }
        };
        let mut start = vec![0u32; nx * ny + 1];
        each(&mut |t, _| start[t + 1] += 1);
        for t in 0..nx * ny { start[t + 1] += start[t]; }
        let mut at = start.clone();
        p.list = vec![0; total];
        each(&mut |t, f| { p.list[at[t] as usize] = f; at[t] += 1; });
        p.start = start;
        Ok(p)
    }
    /// uv of a low face in pixels of the sample grid, y down
    fn px(&self, f: usize) -> [V2; 3] {
        let g = |k, c| value(self.uv, self.job.low, f as u32, c, [0., 1., 0.][k], [0., 0., 1.][k]);
        [0, 1, 2].map(|k| v2(g(k, 0) * self.w as f32, (1.0 - g(k, 1)) * self.h as f32))
    }
    /// texels around a tile whose occlusion it needs
    fn rim(&self) -> usize { if self.queries.is_empty() { 0 } else { RIM } }
    fn setup(&self, f: u32) -> Setup {
        let low = self.job.low;
        let px = self.px(f as usize);
        let (b, c) = (px[1] - px[0], px[2] - px[0]);
        let det = b.cross(c);
        let corner = |a: &Attr, k: usize| V3::from([0, 1, 2].map(|q| value(a, low, f, q, [0., 1., 0.][k], [0., 0., 1.][k])));
        Setup {
            tri: f, a: px[0], du: v2(c.y, -c.x) / det, dv: v2(-b.y, b.x) / det,
            lo: px[0].min(px[1]).min(px[2]), hi: px[0].max(px[1]).max(px[2]),
            pos: low.corners(f as usize), n: [0, 1, 2].map(|k| corner(self.normal, k)),
            t: self.tangent.map_or([V3::default(); 3], |a| [0, 1, 2].map(|k| corner(a, k))),
            sign: self.tangent.map_or(1.0, |a| value(a, low, f, 3, 0.0, 0.0)),
            // half a texel, so that the height differences of its samples add up to its slope
            step: ((low.cross(f as usize).len() / det.abs()).sqrt() * 0.5).max(1e-7),
        }
    }

    pub fn tile(&self, tx: usize, ty: usize) -> Tile {
        let t = ty * self.nx + tx;
        let sets: Vec<Setup> = self.list[self.start[t] as usize..self.start[t + 1] as usize].iter().map(|&f| self.setup(f)).collect();
        // rgb or xyz, weight (alpha for a cutout base), covered samples
        let mut acc: Vec<Vec<[f32; 5]>> = self.maps.iter().map(|m| vec![[0.0; 5]; m.w * m.h]).collect();
        let mut tally = TileTally { faces: sets.iter().map(|s| (s.tri, 0, 0)).collect(), ..TileTally::default() };
        let (x0, y0) = (tx * self.tw, ty * self.th);
        if !sets.is_empty() {
            let rim = self.rim();
            let (xs, ys) = (x0.saturating_sub(rim)..(x0 + self.tw + rim).min(self.w), y0.saturating_sub(rim)..(y0 + self.th + rim).min(self.h));
            let rows = (BLOCK / (xs.len() * self.job.samples as usize)).clamp(1, self.th);
            let mut b = Block { hits: Vec::with_capacity(self.tw * self.th * self.job.samples as usize), first: vec![0], ..Block::default() };
            let mut light = Light::new(&self.scene, &self.queries, (self.tw, self.th), (x0, y0));
            for y in ys.clone().step_by(rows) {
                let at = Rect { xs: xs.clone(), ys: y..(y + rows).min(ys.end), org: (x0, y0) };
                self.raster(&sets, &at, &mut b, &mut tally);
                self.trace(&sets, &at, &mut b, &mut tally, &mut acc, &mut light);
            }
            let ao = light.finish(|k, i, out| out.extend(b.hits[b.first[i] as usize..b.first[i + 1] as usize].iter().filter(|h| self.uses(k, h.tri)).map(|h| self.surface(&sets, h, (x0, y0)))));
            if self.shaders.len() > 1 { b.hits.sort_by_key(|h| self.mat(h.tri)); }
            self.shade(&sets, &ao, &mut b, &mut tally, &mut acc, (x0, y0));
        }
        let maps = self.maps.iter().zip(&acc).map(|(m, a)| self.quantize(m, a)).collect();
        tally.faces.retain(|f| f.1 > 0);
        Tile { maps, tally }
    }

    /// Gives every sample of the texels to the first low face that covers it.
    fn raster(&self, sets: &[Setup], at: &Rect, b: &mut Block, tally: &mut TileTally) {
        let (s, lanes, rows) = (self.job.samples as usize, self.lanes, &at.ys);
        let n = at.xs.len() * rows.len();
        b.own.clear();
        b.own.resize(n * lanes, NONE);
        b.snap.clear();
        b.snap.resize(n, (f32::INFINITY, NONE));
        // closes the hairline between faces that rounding can leave
        let slack = F8::splat(-1e-6);
        for (k, t) in sets.iter().enumerate() {
            let k = k as u32;
            let clip = |v: f32, lo: usize, hi: usize| (v.max(0.0) as usize).clamp(lo, hi);
            let (ya, yb) = (clip(t.lo.y.floor(), rows.start, rows.end), clip(t.hi.y.floor() + 1.0, rows.start, rows.end));
            let (xa, xb) = (clip(t.lo.x.floor(), at.xs.start, at.xs.end), clip(t.hi.x.floor() + 1.0, at.xs.start, at.xs.end));
            // how much each barycentric can differ from its value at the texel centre
            let (ru, rv, rw) = ((t.du.x.abs() + t.du.y.abs()) * 0.5, (t.dv.x.abs() + t.dv.y.abs()) * 0.5, ((t.du.x + t.dv.x).abs() + (t.du.y + t.dv.y).abs()) * 0.5);
            let px = std::cell::OnceCell::new();
            for y in ya..yb { for x in xa..xb {
                let (cx, cy) = (x as f32 + 0.5, y as f32 + 0.5);
                let (u, v) = t.uv(cx, cy);
                let w = 1.0 - u - v;
                if u < -ru || v < -rv || w < -rw { continue; }
                let i = (y - rows.start) * at.xs.len() + x - at.xs.start;
                let twice = self.inside(x, y, at.org) as u64;
                let own = &mut b.own[i * lanes..(i + 1) * lanes];
                if u > ru && v > rv && w > rw {
                    for o in &mut own[..s] { if *o == NONE { *o = k; } else { tally.overlap += twice; } }
                    continue;
                }
                let pat = &self.pat[(y % PAT * PAT + x % PAT) * lanes * 2..][..lanes * 2];
                let (u, v) = t.uv(x as f32, y as f32);
                let mut some = false;
                for j in (0..lanes).step_by(8) {
                    let (sx, sy) = (F8::from_slice(&pat[j..]), F8::from_slice(&pat[lanes + j..]));
                    let su = sx.mul_add(F8::splat(t.du.x), sy.mul_add(F8::splat(t.du.y), F8::splat(u)));
                    let sv = sx.mul_add(F8::splat(t.dv.x), sy.mul_add(F8::splat(t.dv.y), F8::splat(v)));
                    let mut m = (su.ge(slack) & sv.ge(slack) & (F8::splat(1.0) - su - sv).ge(slack)).bits();
                    some |= m != 0;
                    while m != 0 {
                        let o = &mut own[j + m.trailing_zeros() as usize];
                        if *o == NONE { *o = k; } else { tally.overlap += twice; }
                        m &= m - 1;
                    }
                }
                if !some {
                    let d = t.closest(cx, cy, px.get_or_init(|| self.px(t.tri as usize))).0;
                    if d < b.snap[i].0 { b.snap[i] = (d, k); }
                }
            } }
        }
    }

    /// Finds the high surface for every owned sample of the texels, and starts on their occlusion.
    fn trace(&self, sets: &[Setup], at: &Rect, b: &mut Block, tally: &mut TileTally, acc: &mut [Vec<[f32; 5]>], light: &mut Light) {
        let mut rim_tally = TileTally::default();
        for (i, (y, x)) in at.ys.clone().flat_map(|y| at.xs.clone().map(move |x| (y, x))).enumerate() {
            let inside = self.inside(x, y, at.org);
            // a texel of the next tile is asked for little more than where its surface lies
            let n = if inside { self.job.samples } else { self.job.samples.min(2) } as usize;
            let pat = &self.pat[(y % PAT * PAT + x % PAT) * self.lanes * 2..][..self.lanes * 2];
            b.go.clear();
            for (j, &set) in b.own[i * self.lanes..][..n].iter().enumerate() {
                if set == NONE { continue; }
                let (lu, lv) = sets[set as usize].uv(x as f32 + pat[j], y as f32 + pat[self.lanes + j]);
                b.go.push(Go { tri: NONE, u: 0.0, v: 0.0, back: false, set, lu, lv, j: j as u16 });
            }
            // a chart touches the texel but no sample fell into it: take the chart's closest point, so that rims and thin charts get real colours
            let snap = b.snap[i].1;
            if b.go.is_empty() && snap != NONE && inside {
                let (t, (cx, cy)) = (&sets[snap as usize], (x as f32 + 0.5, y as f32 + 0.5));
                let (_, lu, lv) = t.closest(cx, cy, &self.px(t.tri as usize));
                // a hair inwards: exactly on a hard edge the ray may meet the face next door
                let [lu, lv] = [lu, lv].map(|k| k + (1.0 / 3.0 - k) * 1e-3);
                b.go.push(Go { tri: NONE, u: 0.0, v: 0.0, back: false, set: snap, lu, lv, j: CENTRE });
            }
            let texel = if inside { ((y - at.org.1) * self.tw + x - at.org.0) as u16 } else { 0 };
            if inside && !b.go.is_empty() {
                tally.texels += 1;
                for (m, a) in self.maps.iter().zip(acc.iter_mut()) {
                    if m.whole.is_some() { a[self.texel(m, texel, 0, at.org)][4] += b.go.len() as f32; }
                    else { for h in &b.go { a[self.texel(m, texel, h.j, at.org)][4] += 1.0; } }
                }
            }
            // rays of one low face stay together
            if b.go.windows(2).any(|w| w[0].set != w[1].set) { b.go.sort_by_key(|h| h.set); }
            b.pts.clear();
            for go in b.go.chunk_by_mut(|a, b| a.set == b.set) {
                let set = &sets[go[0].set as usize];
                self.project(set, go, if inside { &mut *tally } else { &mut rim_tally }, &mut b.rays, &mut b.seen);
                if inside {
                    let f = &mut tally.faces[go[0].set as usize];
                    f.1 += go.len() as u32;
                    f.2 += go.iter().filter(|h| h.tri == NONE).count() as u32;
                    b.hits.extend(go.iter().filter(|h| h.tri != NONE).map(|h| Hit { tri: h.tri, u: h.u, v: h.v, set: h.set, texel, j: h.j | (h.back as u16 * BACK) }));
                }
                if !self.queries.is_empty() { b.pts.extend(go.iter().filter(|h| h.tri != NONE).map(|h| self.spot(h.tri, h.u, h.v, h.back, || set.up(h.lu, h.lv)))); }
            }
            if inside { b.first.push(b.hits.len() as u32); }
            if let Some(h) = b.go.iter().find(|h| h.tri != NONE) { light.add((x, y), &b.pts, sets[h.set as usize].step * 2.0, |k, tri| self.uses(k, tri)); }
        }
    }
    fn inside(&self, x: usize, y: usize, org: (usize, usize)) -> bool { x.wrapping_sub(org.0) < self.tw && y.wrapping_sub(org.1) < self.th }
    /// whether a point on this triangle needs occlusion k
    fn uses(&self, k: usize, tri: u32) -> bool { Some(k) == self.main || self.shaders[self.mat(tri)].reads(k) }
    /// pixel position of sample j of a texel of the tile
    fn place(&self, texel: u16, j: u16, org: (usize, usize)) -> (f32, f32) {
        let (x, y) = (org.0 + texel as usize % self.tw, org.1 + texel as usize / self.tw);
        if j == CENTRE { return (x as f32 + 0.5, y as f32 + 0.5); }
        let at = (y % PAT * PAT + x % PAT) * self.lanes * 2 + j as usize;
        (x as f32 + self.pat[at], y as f32 + self.pat[at + self.lanes])
    }
    /// Finds the high surface that belongs to samples of low triangle t. Along the ray from the cage inwards the candidates are the places
    /// where it passes from air into something; the one closest to the low surface wins, so a neighbour that also lies inside the cage does not
    /// get baked, and a detail sunk into a body still covers it. Back faces only end what the ray is inside of.
    fn project(&self, t: &Setup, go: &mut [Go], tally: &mut TileTally, rays: &mut Vec<Ray>, seen: &mut Vec<Crossing>) {
        let (own, high) = (self.scene.own, self.job.high);
        let (cage, eps) = (self.job.cage, self.scene.eps());
        rays.clear();
        rays.extend(go.iter().map(|h| { let n = t.up(h.lu, h.lv); Ray { o: lerp3(&t.pos, h.lu, h.lv) + n * cage, d: -n, tmin: 0.0, tmax: cage + self.job.depth } }));
        own.crossings(rays, seen);
        for of in seen.chunk_by(|a, b| a.ray == b.ray) {
            let (mut inside, mut best) = (0u32, None::<Met>);
            // crossings this close are one: the two faces of a shared edge, the two sides of a card, boxes that touch
            for at in of.chunk_by(|a, b| b.hit.t - a.hit.t <= eps) {
                let front = at.iter().find(|h| h.front);
                if let (Some(h), 0) = (front, inside) {
                    if best.is_none_or(|b| (h.hit.t - cage).abs() < (b.t - cage).abs()) { best = Some(h.hit); }
                }
                match (front.is_some(), at.iter().any(|h| !h.front)) { (true, false) => inside += 1, (false, true) => inside = inside.saturating_sub(1), _ => {} }
            }
            if let Some(b) = best {
                tally.hit += 1;
                tally.above = tally.above.max(cage - b.t);
                tally.below = tally.below.max(b.t - cage);
                let h = &mut go[of[0].ray as usize];
                (h.tri, h.u, h.v) = (b.tri, b.u, b.v);
            }
        }
        if self.job.alpha { return; }
        let reach = cage.max(self.job.depth);
        for (h, r) in go.iter_mut().zip(rays.iter()).filter(|(h, _)| h.tri == NONE) {
            let (p, n) = (lerp3(&t.pos, h.lu, h.lv), -r.d);
            let Some(q) = own.nearest(p, reach) else { continue };
            tally.near += 1;
            (h.tri, h.u, h.v) = (q.tri, q.u, q.v);
            // the nearest point shows its back when p lies under a thin part, above the cage: then take that part's outer side
            if high.cross(q.tri as usize).dot(n) < 0.0 {
                h.back = true;
                if let Some(q) = own.hit_if(p, n, 0.0, reach, &|f| high.cross(f as usize).dot(n) > 0.0) { (h.tri, h.u, h.v, h.back) = (q.tri, q.u, q.v, false); }
            }
        }
    }

    fn mat(&self, tri: u32) -> usize { self.mats.map_or(0, |a| a.data[tri as usize] as usize) }
    /// The point of the high surface a sample met; a sheet seen from behind (`back`) is turned to face the ray, which came from `up`.
    #[inline]
    fn spot(&self, tri: u32, u: f32, v: f32, back: bool, up: impl Fn() -> V3) -> Spot {
        let t = self.job.high.tri[tri as usize];
        let c = t.map(|i| self.job.high.pos[i as usize]);
        let ng = (c[1] - c[0]).cross(c[2] - c[0]).norm();
        let mut n = self.high_n.map_or(ng, |a| {
            let at = |k: usize| { let i = if a.dom == Dom::Vert { t[k] as usize } else { tri as usize * 3 + k } * 3; V3::from([a.data[i], a.data[i + 1], a.data[i + 2]]) };
            lerp3(&[at(0), at(1), at(2)], u, v).norm()
        });
        if !n.finite() || n.len2() < 0.5 { n = if ng.len2() > 0.5 { ng } else { up() }; }
        let (n, ng) = if back { (-n, -ng) } else { (n, ng) };
        Spot { p: lerp3(&c, u, v), n, ng, tri }
    }
    fn surface(&self, sets: &[Setup], h: &Hit, org: (usize, usize)) -> Spot {
        self.spot(h.tri, h.u, h.v, h.j & BACK != 0, || { let (u, v) = self.low(sets, h, org); sets[h.set as usize].up(u, v) })
    }
    /// barycentrics on the low triangle a sample was sent from
    fn low(&self, sets: &[Setup], h: &Hit, org: (usize, usize)) -> (f32, f32) {
        let (t, j) = (&sets[h.set as usize], h.j & !BACK);
        let (x, y) = self.place(h.texel, j, org);
        if j != CENTRE { return t.uv(x, y); }
        let (_, u, v) = t.closest(x, y, &self.px(t.tri as usize));
        (u, v)
    }

    /// texel of a map of this tile that sample j of a texel falls into
    #[inline]
    fn texel(&self, m: &Map, texel: u16, j: u16, org: (usize, usize)) -> usize {
        if let Some((rx, ry)) = m.whole { return texel as usize / self.tw / ry * m.w + texel as usize % self.tw / rx; }
        let (x, y) = self.place(texel, j, org);
        (((y - org.1 as f32) * m.sy) as usize).min(m.h - 1) * m.w + (((x - org.0 as f32) * m.sx) as usize).min(m.w - 1)
    }

    fn shade(&self, sets: &[Setup], ao: &[Vec<f32>], b: &mut Block, tally: &mut TileTally, acc: &mut [Vec<[f32; 5]>], org: (usize, usize)) {
        for group in b.hits.chunk_by(|a, b| self.mat(a.tri) == self.mat(b.tri)) {
            for hits in group.chunks(BATCH) {
                let n = hits.len();
                b.full.clear();
                b.full.extend(hits.iter().map(|h| {
                    let (s, (lu, lv)) = (self.surface(sets, h, org), self.low(sets, h, org));
                    Pt { tri: h.tri, u: h.u, v: h.v, p: s.p, n: s.n, texel: h.texel as u32, set: h.set, lu, lv }
                }));
                let pts = &mut b.full;
                tally.not_finite += self.shaders[self.mat(hits[0].tri)].run(self.job.high, pts, ao, |q| sets[q.set as usize].step, &mut b.vals, &mut b.buf);
                for (m, acc) in self.maps.iter().zip(acc.iter_mut()) {
                    for (i, (q, h)) in pts.iter().zip(hits).enumerate() {
                        let v = |c: usize| b.vals[c * n + i];
                        let a = &mut acc[self.texel(m, h.texel, h.j & !BACK, org)];
                        let (c, w) = match m.kind {
                            BASE => ([v(0), v(1), v(2)], if self.job.alpha { v(3).clamp(0.0, 1.0) } else { 1.0 }),
                            NORMAL => (self.to_tangent(&sets[q.set as usize], q), 1.0),
                            ORM => ([self.main.map_or(1.0, |k| ao[k][q.texel as usize]) * v(6), v(4), v(5)], 1.0),
                            _ => ([v(7), v(8), v(9)], 1.0),
                        };
                        for k in 0..3 { a[k] += c[k] * w; }
                        a[3] += w;
                    }
                }
            }
        }
    }

    /// The coordinates a renderer needs to rebuild the normal from interpolated normal, tangent and sign.
    fn to_tangent(&self, s: &Setup, q: &Pt) -> [f32; 3] {
        let n = lerp3(&s.n, q.lu, q.lv).norm();
        let t = lerp3(&s.t, q.lu, q.lv).norm();
        let b = n.cross(t).norm() * s.sign;
        let det = t.dot(b.cross(n));
        if det.abs() < 1e-4 { return [0.0, 0.0, 1.0]; }
        // t and n need not be perpendicular, so this is the inverse of [t b n], not its transpose
        [q.n.dot(b.cross(n)) / det, q.n.dot(n.cross(t)) / det, q.n.dot(t.cross(b)) / det]
    }

    fn quantize(&self, m: &Map, acc: &[[f32; 5]]) -> Piece {
        let mut p = Piece { px: Vec::with_capacity(acc.len() * 4), mask: Vec::with_capacity(acc.len()) };
        for a in acc {
            let w = a[3];
            let c = [a[0], a[1], a[2]].map(|v| if w > 0.0 { v / w } else { 0.0 });
            let c = match m.kind {
                NORMAL => {
                    let n = V3::from(c).norm();
                    if w > 0.0 && n.len2() < 0.5 { [128, 128, 255] } else { <[f32; 3]>::from(n * 0.5 + V3::splat(0.5)).map(to_u8) }
                }
                ORM => c.map(to_u8),
                _ => c.map(srgb8),
            };
            p.px.extend(c);
            if m.kind == BASE && self.job.alpha { p.px.push(to_u8(w / a[4].max(1.0))); }
            p.mask.push((w > 0.0) as u8 | ((a[4] > 0.0) as u8) << 1);
        }
        p
    }
}

/// Texels of the sample grid to work on, and where their tile starts.
struct Rect { xs: std::ops::Range<usize>, ys: std::ops::Range<usize>, org: (usize, usize) }
/// A sample on its way from (lu, lv) of low triangle `set` of the tile to (u, v) of triangle `tri` of the high mesh; `back`: seen from behind.
struct Go { tri: u32, u: f32, v: f32, back: bool, set: u32, lu: f32, lv: f32, j: u16 }
/// The same when it has arrived. A tile keeps all of its own, so what follows from these few numbers is worked out again when needed.
#[derive(Clone, Copy)]
struct Hit { tri: u32, u: f32, v: f32, set: u32, texel: u16, j: u16 }
/// Number of the sample that stands for a texel no real sample of a chart fell into.
const CENTRE: u16 = 0x7fff;
/// set in `Hit::j`: seen from behind
const BACK: u16 = 0x8000;
/// Buffers of a tile. `first[i]..first[i + 1]` are the hits of texel i; `snap` is how near a face that misses all samples comes, and its number
#[derive(Default)]
struct Block { own: Vec<u32>, snap: Vec<(f32, u32)>, go: Vec<Go>, rays: Vec<Ray>, seen: Vec<Crossing>, pts: Vec<Spot>, hits: Vec<Hit>, first: Vec<u32>, full: Vec<Pt>, vals: Vec<f32>, buf: Buf }
