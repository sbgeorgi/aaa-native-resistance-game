//! Materials compiled for one job: which columns their programs read and how those are filled at points of the high mesh.
use crate::{sample::Probe, Job, Material};
use base::{bail, simd::each, v2, Attr, Dom, Mesh, Res, V2, V3};
use field::{In, Program};

/// Output channels: base 0..3, alpha 3, rough 4, metal 5, ao 6, emissive 7..10, height 10.
pub const CH: usize = 11;
const HEIGHT: usize = 10;
const NEUTRAL: [f32; CH] = [0.8, 0.8, 0.8, 1.0, 0.5, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0];

/// A point on the high mesh: triangle, barycentrics, position and shading normal on the visible side.
#[derive(Clone, Copy)]
pub struct Pt {
    pub tri: u32, pub u: f32, pub v: f32,
    pub p: V3, pub n: V3,
    /// texel in the tile
    pub texel: u32,
    /// low triangle (index in the tile's list), its barycentrics
    pub set: u32, pub lu: f32, pub lv: f32,
}

enum Src<'a> { P(usize), N(usize), Attr(&'a Attr, usize), Ao(usize), Time }
struct Prog<'a> { prog: Program, src: Vec<Src<'a>> }
#[derive(Default)]
pub struct Shader<'a> {
    main: Option<Prog<'a>>,
    /// output of `main` for every channel; None = neutral
    at: [Option<usize>; CH],
    bump: Option<Prog<'a>>,
}

fn bind<'a>(prog: Program, high: &'a Mesh, probes: &mut Vec<Probe>) -> Res<Prog<'a>> {
    let mut src = vec![];
    for i in prog.inputs() {
        let attr = |name: &str, c: u8| -> Res<Src<'a>> {
            match high.attr(name) {
                Some(a) if (c as usize) < a.n => Ok(Src::Attr(a, c as usize)),
                Some(a) => bail!("reads component {c} of attribute {name}, which has {}", a.n),
                None => bail!("reads attribute {name}, which the high mesh lacks; it has {:?}", high.attrs.iter().map(|a| &a.name).collect::<Vec<_>>()),
            }
        };
        src.push(match i {
            In::P(k) => Src::P(*k as usize),
            In::N(k) => Src::N(*k as usize),
            In::Uv(k) => attr("uv", *k)?,
            In::Attr(name, k) => attr(name, *k)?,
            In::Time => Src::Time,
            In::Ao { radius, inside, local } => {
                if !(*radius > 0.0 && radius.is_finite()) { bail!("asks for ambient occlusion with radius {radius}; it must be above 0 metres"); }
                let p = Probe { radius: *radius, falloff: 0.0, inside: *inside, local: *local };
                Src::Ao(probes.iter().position(|q| *q == p).unwrap_or_else(|| { probes.push(p); probes.len() - 1 }))
            }
        });
    }
    Ok(Prog { prog, src })
}
/// One shader per material, holding only what the wanted maps need, and the occlusion they read. Materials no face uses stay empty.
pub fn compile<'a>(job: &Job<'a>) -> Res<(Vec<Shader<'a>>, Vec<Probe>)> {
    let mut probes = vec![];
    let mut used = vec![false; job.materials.len()];
    match job.high.attr("mat") { Some(a) => for &m in &a.data { used[m as usize] = true; }, None => used[0] = true }
    let shaders = job.materials.iter().zip(used).enumerate().map(|(i, (m, used))| {
        if used { one(job, m, &mut probes).map_err(|e| base::Error(format!("material {i} {e}"))) } else { Ok(Shader::default()) }
    }).collect::<Res<_>>()?;
    Ok((shaders, probes))
}
fn one<'a>(job: &Job<'a>, m: &Material, probes: &mut Vec<Probe>) -> Res<Shader<'a>> {
    let mut s = Shader::default();
    let mut outs = vec![];
    let z = &job.sizes;
    let mut want = |ch: usize, on: bool, id: Option<field::Id>| if let (true, Some(id)) = (on, id) { s.at[ch] = Some(outs.len()); outs.push(id); };
    for k in 0..3 {
        want(k, z.base.is_some(), m.base.map(|b| b[k]));
        want(7 + k, z.emissive.is_some(), m.emissive.map(|b| b[k]));
    }
    want(3, job.alpha, m.alpha);
    want(4, z.orm.is_some(), m.rough);
    want(5, z.orm.is_some(), m.metal);
    want(6, z.orm.is_some(), m.ao);
    if let (Some(h), true) = (m.height, z.normal.is_some()) {
        let b = bind(Program::new(m.graph, &[h]), job.high, probes)?;
        // flat unless something it reads changes along the surface
        if b.src.iter().any(|s| matches!(s, Src::P(_) | Src::Attr(..))) { s.bump = Some(b); want(HEIGHT, true, Some(h)); }
    }
    if !outs.is_empty() { s.main = Some(bind(Program::new(m.graph, &outs), job.high, probes)?); }
    Ok(s)
}

/// moves of each point for a height difference: metres, and barycentrics for the attributes
type Shift<'s> = Option<&'s [(V3, V2)]>;

/// Reusable buffers of one tile.
#[derive(Default)]
pub struct Buf { cols: Vec<f32>, out: Vec<f32>, shift: Vec<(V3, V2)>, slope: [Vec<f32>; 2] }

impl Prog<'_> {
    fn run(&self, high: &Mesh, pts: &[Pt], ao: &[Vec<f32>], shift: Shift, cols: &mut Vec<f32>, out: &mut [f32]) {
        let n = pts.len();
        cols.clear();
        cols.resize(self.src.len() * n, 0.0);
        for (src, c) in self.src.iter().zip(cols.chunks_exact_mut(n)) {
            match *src {
                Src::P(k) => for (i, (c, q)) in c.iter_mut().zip(pts).enumerate() { *c = q.p[k] + shift.map_or(0.0, |s| s[i].0[k]); },
                Src::N(k) => for (c, q) in c.iter_mut().zip(pts) { *c = q.n[k]; },
                Src::Ao(k) => for (c, q) in c.iter_mut().zip(pts) { *c = ao[k][q.texel as usize]; },
                Src::Time => {}
                Src::Attr(a, k) => for (i, (c, q)) in c.iter_mut().zip(pts).enumerate() {
                    let d = shift.map_or(v2(0.0, 0.0), |s| s[i].1);
                    *c = value(a, high, q.tri, k, q.u + d.x, q.v + d.y);
                },
            }
        }
        let cols: Vec<&[f32]> = cols.chunks_exact(n).collect();
        let mut out: Vec<&mut [f32]> = out.chunks_exact_mut(n).collect();
        self.prog.eval(&cols, n, &mut out);
    }
}
/// component k of an attribute at barycentrics (u, v), which may lie outside the triangle
#[inline]
pub fn value(a: &Attr, m: &Mesh, f: u32, k: usize, u: f32, v: f32) -> f32 {
    let f = f as usize;
    let [x, y, z] = each(match a.dom { Dom::Face => return a.data[f * a.n + k], Dom::Corner => [f * 3, f * 3 + 1, f * 3 + 2], Dom::Vert => each(m.tri[f], |i| i as usize) }, |i| a.data[i * a.n + k]);
    x + (y - x) * u + (z - x) * v
}

impl Shader<'_> {
    /// whether it reads occlusion `k`
    pub fn reads(&self, k: usize) -> bool { self.main.iter().chain(&self.bump).any(|p| p.src.iter().any(|s| matches!(s, Src::Ao(i) if *i == k))) }

    /// Channel values for the points of one material (`CH` runs of `pts.len()` in `vals`) and their normals bent by the height. `ao` holds
    /// one value per probe and texel, because materials put sharp curves over it, which would turn the noise of a few rays into a wrong mean;
    /// `step` gives the distance of the height differences.
    /// Returns how many points had a value that is not finite.
    pub fn run(&self, high: &Mesh, pts: &mut [Pt], ao: &[Vec<f32>], step: impl Fn(&Pt) -> f32, vals: &mut Vec<f32>, b: &mut Buf) -> usize {
        let n = pts.len();
        vals.clear();
        for v in NEUTRAL { vals.resize(vals.len() + n, v); }
        if let Some(m) = &self.main {
            b.out.clear();
            b.out.resize(m.prog_outs(&self.at) * n, 0.0);
            m.run(high, pts, ao, None, &mut b.cols, &mut b.out);
            for (ch, o) in self.at.iter().enumerate().filter_map(|(c, o)| Some((c, (*o)?))) { vals[ch * n..(ch + 1) * n].copy_from_slice(&b.out[o * n..(o + 1) * n]); }
        }
        if let Some(m) = &self.bump {
            for axis in 0..2 {
                b.shift.clear();
                b.shift.extend(pts.iter().map(|q| {
                    let (t, s) = q.n.frame();
                    let d = [t, s][axis] * step(q);
                    // the same move in barycentrics, by least squares in the triangle's plane
                    let [a, e1, e2] = high.corners(q.tri as usize);
                    let (e1, e2) = (e1 - a, e2 - a);
                    let (aa, ab, bb, x, y) = (e1.dot(e1), e1.dot(e2), e2.dot(e2), d.dot(e1), d.dot(e2));
                    let det = aa * bb - ab * ab;
                    (d, if det > 1e-12 * aa * bb { v2((x * bb - y * ab) / det, (y * aa - x * ab) / det) } else { v2(0.0, 0.0) })
                }));
                b.slope[axis].clear();
                b.slope[axis].resize(n, 0.0);
                m.run(high, pts, ao, Some(&b.shift), &mut b.cols, &mut b.slope[axis]);
            }
        }
        let mut bad = 0;
        for (i, q) in pts.iter_mut().enumerate() {
            let mut ok = (0..CH).all(|c| vals[c * n + i].is_finite());
            if self.bump.is_some() {
                let (t, s) = q.n.frame();
                let h = 1.0 / step(q);
                let h0 = vals[HEIGHT * n + i];
                let m = (q.n - t * ((b.slope[0][i] - h0) * h) - s * ((b.slope[1][i] - h0) * h)).norm();
                if m.finite() && m.len2() > 0.5 { q.n = m; } else { ok = false; }
            }
            if !ok {
                bad += 1;
                for c in 0..CH { let v = &mut vals[c * n + i]; if !v.is_finite() { *v = 0.0; } }
            }
        }
        bad
    }
}
impl Prog<'_> {
    fn prog_outs(&self, at: &[Option<usize>; CH]) -> usize { at.iter().flatten().count() }
}
