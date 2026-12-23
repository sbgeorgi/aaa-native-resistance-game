//! cargo run --release --example error -p bake DIR [runs]
//! Error of the default job against a reference with far more samples and rays, and the time it took, on two scenes. The reference is baked
//! once and kept in DIR, so that every later version is compared with the same one: run this before a change, then after.
mod scene;
use bake::*;
use base::{Dom, Image, Mesh, Res};
use field::Graph;
use scene::*;

#[global_allocator]
static HEAP: Count = Count;
const N: usize = 1024;

fn main() -> Res<()> {
    let mut args = std::env::args().skip(1);
    let dir = args.next().expect("folder for the references");
    let runs: usize = args.next().map_or(5, |a| a.parse().expect("number of runs"));
    {
        let (mut low, high) = (torus(5000, 0.0, 4), torus(500_000, 0.004, 4));
        tangents(&mut low);
        let mut g = Graph::default();
        let wood = wood(&mut g, true);
        compare("torus", &Job { cage: 0.012, depth: 0.02, ..Job::new(&low, &high, &wood) }, &dir, runs)?;
    }
    let (low, high) = boards();
    let mut g = Graph::default();
    let rust = rust(&mut g);
    compare("boards", &Job { cage: 0.04, depth: 0.03, ..Job::new(&low, &high, &rust) }, &dir, runs)
}

fn compare(name: &str, job: &Job, dir: &str, runs: usize) -> Res<()> {
    let k = Some((N, N));
    let job = Job { sizes: Sizes { base: k, normal: k, orm: k, emissive: k }, ..job.clone() };
    let file = format!("{dir}/{name}.raw");
    if !std::path::Path::new(&file).exists() {
        let m = list(bake(&Job { samples: 64, ao: Ao { rays: 2048, ..job.ao }, mat_ao_rays: 1024, ..job.clone() })?);
        std::fs::write(&file, m.iter().flat_map(|i| &i.px).copied().collect::<Vec<u8>>())?;
    }
    let px = std::fs::read(&file)?;
    let truth: Vec<&[u8]> = px.chunks(px.len() / 4).collect();
    let (mb, _) = heap(|| bake(&job).unwrap());
    let mut work = u64::MAX;
    let (ms, m) = best(runs, || { let c = cycles(); let m = bake(&job).unwrap(); work = work.min(cycles() - c); m });
    println!("{name}: {ms:.0} ms, {:.1} G cycles, heap peak {mb:.1} MB beyond the meshes, hit {:.4} near {:.4} coverage {:.3}", work as f64 * 1e-9, m.report.hit, m.report.near, m.report.coverage);
    let maps = list(m);
    let inside = cover(job.low);
    // contacts: where the reference occlusion changes by a tenth within two texels
    let near = |i: usize| {
        let (x, y) = (i % N, i / N);
        if !(2..N - 2).contains(&x) || !(2..N - 2).contains(&y) { return false; }
        let (lo, hi) = (0..25).map(|q| truth[2][((y + q / 5 - 2) * N + x + q % 5 - 2) * 3]).fold((255, 0), |a, v| (a.0.min(v), a.1.max(v)));
        hi - lo > 25
    };
    let texels: Vec<(usize, bool)> = (0..N * N).filter(|&i| inside[i]).map(|i| (i, near(i))).collect();
    println!("  rms of 255: all texels, the {:.0}% near contacts, the worst in a thousand", 100.0 * texels.iter().filter(|t| t.1).count() as f32 / texels.len() as f32);
    for (what, map, ch) in [("base", 0, 0..3), ("normal", 1, 0..3), ("ao", 2, 0..1), ("rough", 2, 1..2), ("metal", 2, 2..3), ("emissive", 3, 0..3)] {
        let e: Vec<(f64, bool)> = texels.iter().map(|&(i, near)| (ch.clone().map(|c| (maps[map].px[i * 3 + c] as f64 - truth[map][i * 3 + c] as f64).powi(2)).sum::<f64>() / ch.len() as f64, near)).collect();
        let rms = |near: bool| { let v = e.iter().filter(|e| e.1 || !near).fold((0.0, 0), |a, e| (a.0 + e.0, a.1 + 1)); (v.0 / v.1.max(1) as f64).sqrt() };
        let mut all: Vec<f64> = e.iter().map(|e| e.0).collect();
        all.sort_by(f64::total_cmp);
        println!("  {what:9} {:6.2} {:6.2} {:6.1}", rms(false), rms(true), all[all.len() - all.len() / 1000 - 1].sqrt());
    }
    Ok(())
}
fn list(m: Maps) -> [Image; 4] { [m.base, m.normal, m.orm, m.emissive].map(Option::unwrap) }

/// texels whose centre a low triangle covers
fn cover(m: &Mesh) -> Vec<bool> {
    let a = m.attr("uv").unwrap();
    let mut own = vec![false; N * N];
    for f in 0..m.tri.len() {
        let p: [[f32; 2]; 3] = std::array::from_fn(|k| { let i = if a.dom == Dom::Corner { f * 3 + k } else { m.tri[f][k] as usize }; [a.data[i * 2] * N as f32, (1.0 - a.data[i * 2 + 1]) * N as f32] });
        let span = |k: usize| { let v = p.map(|p| p[k]); v[0].min(v[1]).min(v[2]) as usize..(v[0].max(v[1]).max(v[2]).ceil() as usize).min(N) };
        for y in span(1) { for x in span(0) {
            let q = [x as f32 + 0.5, y as f32 + 0.5];
            let s = [0, 1, 2].map(|k| { let (a, b) = (p[k], p[(k + 1) % 3]); (b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) });
            if s.iter().all(|s| *s >= 0.0) || s.iter().all(|s| *s <= 0.0) { own[y * N + x] = true; }
        } }
    }
    own
}
