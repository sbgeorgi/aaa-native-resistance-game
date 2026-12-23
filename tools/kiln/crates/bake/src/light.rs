//! Occlusion of the texels of one tile. A texel traces a quarter of its rays and borrows the rest from neighbours that lie on the same
//! surface, also from those just across the tile's border; one with too few of them, at a contact, an edge or on a thin line, traces the
//! rest itself. Rays make up most of a bake, and neighbours use parts of one even pattern, so this is several times cheaper than separate
//! texels and less noisy.
use crate::sample::{morton, Probe, Scene, Seed, Spot};
use base::{simd::F8, V3};
use bvh::Ray;

/// one ray in this many is a texel's own
const SHARE: u32 = 4;
/// neighbours up to this many texels away
const R: usize = 2;
/// texels of the next tiles that are looked at, too: with fewer than R seams stay visible
pub const RIM: usize = R;
/// empty texels around the rim, so that its neighbours need no test
const PAD: usize = RIM + R;
/// rays tested at once, at most one task of `Bvh::blocked_n`
const BATCH: usize = 512;

/// One kind of occlusion the job needs, and rays per texel of the sample grid.
pub struct Query { pub probe: Probe, pub rays: u32 }
impl Query {
    /// a mean of one or two rays says too little to choose neighbours by, as when the ORM map is half the size of the others
    fn own(&self) -> u32 { self.rays.div_ceil(SHARE).max((self.rays / 2).min(4)) }
}

/// Open rays and rays of every texel, and rays that wait to be traced with the texel and triangle they come from.
struct Field { open: Vec<f32>, rays: Vec<f32>, queue: Vec<Ray>, from: Vec<(u32, u32)> }

/// The occlusion of a tile of `w` x `h` texels at (x0, y0). All arrays have PAD texels more on each side, of which the inner RIM are filled.
pub struct Light<'a> {
    scene: &'a Scene<'a>, queries: &'a [Query], w: usize, h: usize, x0: usize, y0: usize, stride: usize,
    /// mean surface of every texel: position, normal, 1 / texel size
    col: [Vec<f32>; 7],
    fields: Vec<Field>,
    mine: Vec<Spot>,
}

impl<'a> Light<'a> {
    pub fn new(scene: &'a Scene<'a>, queries: &'a [Query], (w, h): (usize, usize), (x0, y0): (usize, usize)) -> Light<'a> {
        let stride = (w + 2 * RIM).next_multiple_of(8) + 2 * R;
        let size = if queries.is_empty() { 0 } else { stride * (h + 2 * PAD) };
        let fields = queries.iter().map(|_| Field { open: vec![0.0; size], rays: vec![0.0; size], queue: Vec::with_capacity(BATCH), from: Vec::with_capacity(BATCH) }).collect();
        Light { scene, queries, w, h, x0, y0, stride, col: std::array::from_fn(|_| vec![0.0; size]), fields, mine: vec![] }
    }
    fn place(&self, x: usize, y: usize) -> usize { (y + PAD - self.y0) * self.stride + x + PAD - self.x0 }

    /// Takes in texel (x, y) of the atlas: the surface points of its samples and its size in metres. `uses(query, triangle)` says whether
    /// a point counts.
    pub fn add(&mut self, (x, y): (usize, usize), pts: &[Spot], step: f32, uses: impl Fn(usize, u32) -> bool) {
        if self.queries.is_empty() { return; }
        let i = self.place(x, y);
        let (p, n) = pts.iter().fold((V3::default(), V3::default()), |a, s| (a.0 + s.p, a.1 + s.n));
        let (p, n) = (p / pts.len() as f32, n.norm());
        for (c, v) in self.col.iter_mut().zip([p.x, p.y, p.z, n.x, n.y, n.z, 1.0 / step]) { c[i] = v; }
        for (k, q) in self.queries.iter().enumerate() {
            self.mine.clear();
            self.mine.extend(pts.iter().filter(|s| uses(k, s.tri)));
            self.cast(k, (x, y), q.own(), 0);
        }
    }
    /// sends rays of query k from the points `mine` of a texel
    fn cast(&mut self, k: usize, (x, y): (usize, usize), rays: u32, set: u32) {
        let (i, n) = (self.place(x, y), self.mine.len());
        if n == 0 { return; }
        let (q, f, seed) = (&self.queries[k], &mut self.fields[k], Seed::new(100 + 2 * k as u32 + set));
        f.rays[i] += rays as f32;
        let at = morton(x, y).wrapping_mul(rays);
        for r in (0..rays).step_by(8) {
            let spots = std::array::from_fn(|k| &self.mine[(r as usize + k).min(rays as usize - 1) * n / rays as usize]);
            for (ray, s) in self.scene.aim(spots, &q.probe, at.wrapping_add(r), &seed).into_iter().zip(spots).take((rays - r) as usize) {
                f.queue.push(ray);
                f.from.push((i as u32, s.tri));
                if f.queue.len() == BATCH { f.flush(self.scene, &q.probe); }
            }
        }
    }
    /// Openness 0..1 for every query and texel of the tile; `points(query, texel, out)` lists the points of a texel that count once more.
    pub fn finish(mut self, points: impl Fn(usize, usize, &mut Vec<Spot>)) -> Vec<Vec<f32>> {
        (0..self.queries.len()).map(|k| {
            let q = &self.queries[k];
            self.fields[k].flush(self.scene, &q.probe);
            // occlusion changes over a fraction of the radius, which matters where texels are coarse
            let blur = q.probe.radius * 0.2;
            let (mut v, mut sum) = self.gather(k, blur, None);
            // a little more than asked, for what borrowed rays are worth less
            let want = q.rays as f32 * 1.25;
            if q.rays > q.own() {
                let near = self.gather(k, blur, Some((&v, &sum, 2.0))).1;
                for t in 0..self.w * self.h {
                    let (x, y) = (self.x0 + t % self.w, self.y0 + t / self.w);
                    let i = self.place(x, y);
                    if self.fields[k].rays[i] == 0.0 || near[i] >= want { continue; }
                    self.mine.clear();
                    points(k, t, &mut self.mine);
                    self.cast(k, (x, y), q.rays - q.own(), 1);
                }
                self.fields[k].flush(self.scene, &q.probe);
                (v, sum) = self.gather(k, blur, None);
            }
            let v = self.gather(k, blur, Some((&v, &sum, 4.0))).0;
            (0..self.w * self.h).map(|t| v[self.place(self.x0 + t % self.w, self.y0 + t / self.w)]).collect()
        }).collect()
    }

    /// Mean of every texel and its neighbours, each weighted by its rays, distance (in texels, and in units of `blur` metres), turn of the
    /// normal and step off the plane, and the sum of the weights, which is the number of rays the mean rests on. With a guess of both, a
    /// neighbour also counts less the further its guess is off, in units of the noise the two have, times `slack` (the third value).
    fn gather(&self, k: usize, blur: f32, guess: Option<(&[f32], &[f32], f32)>) -> (Vec<f32>, Vec<f32>) {
        let (s, f) = (F8::splat, &self.fields[k]);
        let (mut v, mut total) = (vec![0.0; f.rays.len()], vec![0.0; f.rays.len()]);
        let get = |c: &[f32], i: usize| F8::from_slice(&c[i..]);
        // a guess that looks less far keeps thin lines, which the wider mean then leaves alone
        let (rim, spread) = if guess.is_some() { (0, 7.0) } else { (RIM, 2.5) };
        for y in PAD - rim..self.h + PAD + rim { for x in (PAD - rim..self.w + PAD + rim).step_by(8) {
            let i = y * self.stride + x;
            let rays = get(&f.rays, i);
            let here = rays.gt(F8::zero());
            if !here.any() { continue; }
            let [px, py, pz, nx, ny, nz, size] = [0, 1, 2, 3, 4, 5, 6].map(|k| get(&self.col[k], i));
            // squared size of a texel in blurs
            let wide = s(1.0) / (size * size * s(blur * blur));
            let (mut open, mut sum) = (get(&f.open, i), rays);
            // noise of a mean of n rays, which even patterns make smaller than chance
            let noise = |n: F8| s(0.064) / n;
            for (dy, dx) in (0..2 * R + 1).flat_map(|y| (0..2 * R + 1).map(move |x| (y, x))) {
                let j = i + dy * self.stride + dx - R * self.stride - R;
                let r = get(&f.rays, j);
                let ok = r.gt(F8::zero()) & here;
                if i == j || !ok.any() { continue; }
                let [qx, qy, qz, mx, my, mz] = [0, 1, 2, 3, 4, 5].map(|k| get(&self.col[k], j));
                let (ex, ey, ez) = ((qx - px) * size, (qy - py) * size, (qz - pz) * size);
                let dot = |a: [F8; 3], b: [F8; 3]| a[0].mul_add(b[0], a[1].mul_add(b[1], a[2] * b[2]));
                let off = dot([ex, ey, ez], [nx, ny, nz]).abs().max(dot([ex, ey, ez], [mx, my, mz]).abs());
                let turn = s(1.0) - dot([nx, ny, nz], [mx, my, mz]);
                let far = (dx.abs_diff(R).pow(2) + dy.abs_diff(R).pow(2)) as f32;
                let d2 = dot([ex, ey, ez], [ex, ey, ez]);
                let ok = ok & d2.lt(s(9.0 * far));
                let mut e = turn.mul_add(s(8.0), (off * off).mul_add(s(2.25), s(far / spread))) + d2 * wide;
                if let Some((g, n, slack)) = guess { let d = get(g, j) - get(g, i); e = e + d * d / ((noise(get(n, i)) + noise(get(n, j))) * s(slack)); }
                let w = (F8::zero() - e).exp() & ok;
                open = w.mul_add(get(&f.open, j), open);
                sum = w.mul_add(r, sum);
            }
            (open / sum).sel(here, F8::zero()).store(&mut v[i..]);
            sum.sel(here, F8::zero()).store(&mut total[i..]);
        } }
        (v, total)
    }
}

impl Field {
    fn flush(&mut self, scene: &Scene, q: &Probe) {
        for (shut, &(i, _)) in scene.shut(&self.queue, q, |k| self.from[k].1).into_iter().zip(&self.from) { if !shut { self.open[i as usize] += 1.0; } }
        self.queue.clear();
        self.from.clear();
    }
}
