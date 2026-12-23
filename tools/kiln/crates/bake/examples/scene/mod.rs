//! What the bake examples share: heap counting, timing, and the two test scenes.
use bake::Material;
use base::{v3, Dom, Mesh, V3};
use field::{Cell, Cells, Fractal, Graph, Id, In, Op};
use std::{alloc::{GlobalAlloc, Layout, System}, sync::atomic::{AtomicUsize, Ordering::Relaxed}, time::Instant};

/// counts heap bytes, because the peak working set never goes down between runs
pub struct Count;
static NOW: AtomicUsize = AtomicUsize::new(0);
static TOP: AtomicUsize = AtomicUsize::new(0);
// SAFETY: hands everything to the system allocator unchanged
unsafe impl GlobalAlloc for Count {
    unsafe fn alloc(&self, l: Layout) -> *mut u8 { TOP.fetch_max(NOW.fetch_add(l.size(), Relaxed) + l.size(), Relaxed); System.alloc(l) }
    unsafe fn dealloc(&self, p: *mut u8, l: Layout) { NOW.fetch_sub(l.size(), Relaxed); System.dealloc(p, l) }
}
/// peak heap in MB that `f` needs on top of what is there, and its result
pub fn heap<T>(f: impl FnOnce() -> T) -> (f64, T) {
    let start = NOW.load(Relaxed);
    TOP.store(start, Relaxed);
    let r = f();
    ((TOP.load(Relaxed) - start) as f64 / 1048576.0, r)
}
#[link(name = "kernel32")]
extern "system" { fn QueryProcessCycleTime(process: isize, cycles: *mut u64) -> i32; }
/// cycles all threads have worked so far; on a busy machine this says more than time
pub fn cycles() -> u64 {
    let mut c = 0;
    // SAFETY: -1 is this process, and the pointer is valid
    unsafe { QueryProcessCycleTime(-1, &mut c); }
    c
}
/// shortest of n runs in ms, and its result
pub fn best<T>(n: usize, mut f: impl FnMut() -> T) -> (f64, T) {
    let mut run = || { let t = Instant::now(); let r = f(); (t.elapsed().as_secs_f64() * 1e3, r) };
    (1..n).fold(run(), |a, _| { let b = run(); if b.0 < a.0 { b } else { a } })
}

/// torus with waves of the given strength; the grid is cut into `parts` x `parts` charts, or loose pieces when `loose`
pub fn torus(tris: usize, fine: f32, parts: usize) -> Mesh {
    let h = ((tris as f64 / 4.0).sqrt() as usize).next_multiple_of(parts);
    let w = h * 2;
    let at = |i: usize, j: usize| {
        let (a, b) = (i as f32 / w as f32 * std::f32::consts::TAU, j as f32 / h as f32 * std::f32::consts::TAU);
        let r = 0.2 + 0.02 * (a * 9.0).sin() * (b * 5.0).cos() + fine * (a * 61.0).sin() * (b * 47.0).sin();
        v3(a.cos() * (0.5 + r * b.cos()), a.sin() * (0.5 + r * b.cos()), r * b.sin())
    };
    let mut m = Mesh::default();
    m.pos = (0..w * h).map(|k| at(k % w, k / w)).collect();
    let quad = |k: usize| { let (i, j) = (k % w, k / w); let (i1, j1) = ((i + 1) % w, (j + 1) % h); [j * w + i, j * w + i1, j1 * w + i1, j1 * w + i].map(|v| v as u32) };
    m.tri = (0..w * h).flat_map(|k| { let [a, b, c, d] = quad(k); [[a, b, c], [a, c, d]] }).collect();
    let mut n = vec![V3::default(); m.pos.len()];
    for f in 0..m.tri.len() { for i in m.tri[f] { n[i as usize] += m.cross(f); } }
    m.set("normal", Dom::Vert, 3, n.iter().flat_map(|n| <[f32; 3]>::from(n.norm())).collect());
    let (cw, ch) = (w / parts, h / parts);
    let uv = |k: usize, q: usize| {
        let (i, j) = (k % w, k / w);
        let (x, y) = ((i % cw + [0, 1, 1, 0][q]) as f32 / cw as f32, (j % ch + [0, 0, 1, 1][q]) as f32 / ch as f32);
        [((i / cw) as f32 + 0.02 + x * 0.96) / parts as f32, ((j / ch) as f32 + 0.02 + y * 0.96) / parts as f32]
    };
    m.set("uv", Dom::Corner, 2, (0..w * h).flat_map(|k| [0, 1, 2, 0, 2, 3].map(|q| uv(k, q))).flatten().collect());
    m.set("mat", Dom::Face, 1, (0..w * h * 2).map(|f| (f / 2 % w * 8 / w % 2) as f32).collect());
    m
}
pub fn tangents(m: &mut Mesh) {
    let uv = &m.attr("uv").unwrap().data;
    let t = (0..m.tri.len()).flat_map(|f| {
        let [a, b, c] = m.corners(f);
        let q = |k: usize| [uv[f * 6 + k * 2] - uv[f * 6], uv[f * 6 + k * 2 + 1] - uv[f * 6 + 1]];
        let ([u1, v1], [u2, v2]) = (q(1), q(2));
        let det = u1 * v2 - u2 * v1;
        let t = (((b - a) * v2 - (c - a) * v1) / det).norm();
        [[t.x, t.y, t.z, det.signum()]; 3]
    }).flatten().collect();
    m.set("tangent", Dom::Corner, 4, t);
}
fn noise(g: &mut Graph, s: [f32; 3], detail: f32) -> Id {
    let p = g.p();
    let q = [0, 1, 2].map(|k| { let c = g.konst(s[k]); g.op(Op::Mul, &[p[k], c]) });
    g.op(Op::Fbm(Fractal { detail, ..Default::default() }), &q)
}
/// Two woods; the second glows in spots, the first has worn edges when `edges`.
pub fn wood(g: &mut Graph, edges: bool) -> [Material<'_>; 2] {
    let (grain, spots) = (noise(g, [8.0, 90.0, 90.0], 5.0), noise(g, [12.0; 3], 3.0));
    let (tall, zero) = (g.konst(0.0015), g.konst(0.0));
    let height = g.op(Op::Mul, &[grain, tall]);
    let edge = g.input(In::Ao { radius: 0.02, inside: true, local: false });
    let (dark, light) = (g.konst3(v3(0.1, 0.05, 0.02)), g.konst3(v3(0.5, 0.3, 0.15)));
    let wood = g.mix3(dark, light, grain);
    let worn = g.mix3(light, wood, edge);
    let plain = Material { base: Some(wood), rough: Some(spots), height: Some(height), ..Material::new(g) };
    [if edges { Material { base: Some(worn), ..plain } } else { plain }, Material { emissive: Some([spots, zero, zero]), ..plain }]
}
/// Paint with cells, crevice dirt and hard-edged glowing spots.
pub fn rust(g: &mut Graph) -> [Material<'_>; 1] {
    let (n, no) = (noise(g, [14.0; 3], 5.0), g.konst(0.0));
    let (p, k) = (g.p(), g.konst(14.0));
    let q = p.map(|c| g.op(Op::Mul, &[c, k]));
    let c = g.op(Op::Cells(Cells { out: Cell::F1, ..Default::default() }), &q);
    let (red, blue) = (g.konst3(v3(0.35, 0.1, 0.03)), g.konst3(v3(0.1, 0.25, 0.4)));
    let mix = g.mix3(blue, red, n);
    let ao = g.input(In::Ao { radius: 0.05, inside: false, local: false });
    let base = mix.map(|c| g.op(Op::Mul, &[c, ao]));
    let (rough, metal, d, far) = (g.clamp(c, 0.3, 0.9), g.clamp(n, 0.0, 1.0), g.konst(0.002), g.konst(0.1));
    let (height, lit) = (g.op(Op::Mul, &[c, d]), g.op(Op::Lt, &[c, far]));
    [Material { base: Some(base), rough: Some(rough), metal: Some(metal), height: Some(height), emissive: Some([lit, lit, no]), ..Material::new(g) }]
}

/// A one metre box of 12 triangles, and the same box from boards with gaps, a cross beam, bolts, and rods that stand through its walls: about 500k.
pub fn boards() -> (Mesh, Mesh) {
    let sides = [(v3(1., 0., 0.), v3(0., 1., 0.)), (v3(-1., 0., 0.), v3(0., -1., 0.)), (v3(0., 1., 0.), v3(0., 0., 1.)), (v3(0., -1., 0.), v3(0., 0., 1.)), (v3(0., 0., 1.), v3(1., 0., 0.)), (v3(0., 0., -1.), v3(-1., 0., 0.))]
        .map(|(n, u)| (n, u, n.cross(u)));
    let step = |a: f32, b: f32, x: f32| ((x - a) / (b - a)).clamp(0.0, 1.0);
    let tall = |x: f32, y: f32| {
        let gap = ((x * 6.0 + 0.5).fract() - 0.5).abs() / 6.0;
        let board = -0.02 * (1.0 - step(0.004, 0.007, gap));
        let beam = 0.018 * (1.0 - step(0.075, 0.079, (y - 0.5 + (x - 0.5) * 0.4).abs()));
        let (a, b) = ((x * 6.0).fract() - 0.5, (y * 4.0).fract() - 0.5);
        let r = (a / 6.0).hypot(b / 4.0);
        board.max(beam) + if r < 0.02 { (0.02f32 * 0.02 - r * r).sqrt() * 0.6 } else { 0.0 } + 0.0008 * (x * 90.0).sin() * (y * 40.0).cos()
    };
    let (mut low, mut high) = (Mesh::default(), Mesh::default());
    let (mut uv, mut normal) = (vec![], vec![]);
    for (k, (up, u, v)) in sides.into_iter().enumerate() {
        let at = |x: f32, y: f32, h: f32| up * (0.5 + h) + u * (x - 0.5) + v * (y - 0.5);
        let i = low.pos.len() as u32;
        let (ox, oy) = ((k % 3) as f32 / 3.0 + 0.008, (k / 3) as f32 / 2.0 + 0.008);
        for (x, y) in [(0., 0.), (1., 0.), (1., 1.), (0., 1.)] { low.pos.push(at(x, y, 0.0)); uv.extend([ox + x * 0.316, oy + y * 0.316]); normal.extend(<[f32; 3]>::from(up)); }
        low.tri.extend([[i, i + 1, i + 2], [i, i + 2, i + 3]]);
        let mut grid = |w: usize, h: usize, at: &dyn Fn(f32, f32) -> V3| {
            let i = high.pos.len();
            for q in 0..(w + 1) * (h + 1) { high.pos.push(at((q % (w + 1)) as f32 / w as f32, (q / (w + 1)) as f32 / h as f32)); }
            for q in 0..w * h { let a = i + q / w * (w + 1) + q % w; high.tri.extend([[a, a + 1, a + w + 2], [a, a + w + 2, a + w + 1]].map(|t| t.map(|v| v as u32))); }
        };
        grid(200, 200, &|x, y| at(x, y, tall(x, y)));
        grid(64, 24, &|s, t| { let a = s * std::f32::consts::TAU; at(0.75 - 0.012 * a.cos(), t * 1.2 - 0.1, 0.004 + 0.012 * a.sin()) });
    }
    low.set("uv", Dom::Vert, 2, uv);
    low.set("normal", Dom::Vert, 3, normal);
    low.set("tangent", Dom::Vert, 4, sides.iter().flat_map(|s| [s.1.x, s.1.y, s.1.z, 1.0].repeat(4)).collect());
    let mut n = vec![V3::default(); high.pos.len()];
    for f in 0..high.tri.len() { for i in high.tri[f] { n[i as usize] += high.cross(f); } }
    high.set("normal", Dom::Vert, 3, n.iter().flat_map(|n| <[f32; 3]>::from(n.norm())).collect());
    (low, high)
}
