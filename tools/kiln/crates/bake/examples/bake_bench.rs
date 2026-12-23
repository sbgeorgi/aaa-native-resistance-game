//! cargo run --release --example bake_bench -p bake [high triangles, default 500000] [folder for the maps as .ppm]
//! A lumpy torus of 500k triangles in eight pieces onto a 5k one, four maps, the way a prop is baked. Best of several runs.
#[allow(dead_code)] // the other scene
mod scene;
use bake::*;
use base::{par, sys::peak_mem, Image};
use field::Graph;
use scene::*;

#[global_allocator]
static HEAP: Count = Count;
fn bytes(m: &Maps) -> usize { [&m.base, &m.normal, &m.orm, &m.emissive].into_iter().flatten().map(|i| i.px.len()).sum() }

fn main() {
    let mut args = std::env::args().skip(1);
    let n: usize = args.next().map_or(500_000, |a| a.parse().expect("triangle count"));
    let dir = args.next();
    let (mut low, high) = (torus(5000, 0.0, 4), torus(n, 0.004, 4));
    tangents(&mut low);
    let (mut g, mut worn) = (Graph::default(), Graph::default());
    let (mats, edged) = (wood(&mut g, false), wood(&mut worn, true));

    let before = peak_mem();
    let (ms, b) = best(5, || bvh::Bvh::new(&high.pos, &high.tri));
    println!("high {} triangles, low {}, {} threads; bvh alone {ms:.0} ms, {:.1} MB", high.tri.len(), low.tri.len(), par::threads(), b.bytes() as f64 / 1048576.0);
    drop(b);
    println!("heap peak of building it: {:.1} MB", heap(|| bvh::Bvh::new(&high.pos, &high.tri)).0);
    println!("peak memory: {:.1} MB with the meshes, {:.1} after building the bvh", before as f64 / 1048576.0, peak_mem() as f64 / 1048576.0);

    let k = |s: usize| Some((s, s));
    let mut job = Job::new(&low, &high, &mats);
    (job.cage, job.depth) = (0.012, 0.02);
    let none = Sizes::default();
    let runs = [
        ("base 1024 only", Sizes { base: k(1024), ..none }, false),
        ("normal 1024 only", Sizes { normal: k(1024), ..none }, false),
        ("orm 1024 only", Sizes { orm: k(1024), ..none }, false),
        ("prop: base 1024 normal 1024 orm 512 emissive 512", Sizes { base: k(1024), normal: k(1024), orm: k(512), emissive: k(512) }, false),
        ("four 1024 maps", Sizes { base: k(1024), normal: k(1024), orm: k(1024), emissive: k(1024) }, false),
        ("four 1024 maps, one material with inside ao", Sizes { base: k(1024), normal: k(1024), orm: k(1024), emissive: k(1024) }, true),
    ];
    for (name, sizes, ao) in runs {
        job.sizes = sizes;
        job.materials = if ao { &edged } else { &mats };
        let (ms, m) = best(7, || bake(&job).unwrap());
        let r = &m.report;
        let (own, one) = heap(|| bake(&job).unwrap());
        // the low mesh as its own high mesh leaves out the big bvh: what the baker itself needs
        let (small, _) = heap(|| bake(&Job { high: &low, ..job.clone() }).unwrap());
        let out = bytes(&one) as f64 / 1048576.0;
        drop(one);
        println!("{name}: {ms:.0} ms; coverage {:.2} hit {:.3} near {:.3} miss {:.3} above {:.4} below {:.4}; heap peak beyond meshes and maps {:.1} MB, {:.1} without the big bvh; process peak {:.1} MB", r.coverage, r.hit, r.near, r.miss, r.above, r.below, own - out, small - out, peak_mem() as f64 / 1048576.0);
        if let (Some(d), true) = (&dir, ao) {
            for (n, i) in [("base", m.base), ("normal", m.normal), ("orm", m.orm), ("emissive", m.emissive)] { save(&format!("{d}/{n}.ppm"), &i.unwrap()); }
        }
    }
    let (ms, _) = best(5, || occlude_verts(&high, &[], 32, 0.25).unwrap());
    println!("occlude_verts: {} vertices x 32 rays {ms:.0} ms, {:.1} M rays/s", high.pos.len(), high.pos.len() as f64 * 32.0 / ms * 1e-3);
}
fn save(path: &str, m: &Image) {
    let mut d = format!("P6 {} {} 255\n", m.w, m.h).into_bytes();
    d.extend(m.px.chunks(m.ch).flat_map(|p| [p[0], p[1], p[2]]));
    std::fs::write(path, d).expect("cannot write the map");
}
