//! cargo run --release --example uv_bench -p uv [folder for .ppm pictures of every atlas, or ""] [only cases containing this] [threads] [1 = no repeats]
//! The number behind each asset is a hash of its uvs: it must not change with the thread count.
mod shapes;
use base::*;
use shapes::*;
use uv::*;

fn best_ms<T>(n: usize, mut f: impl FnMut() -> T) -> (f32, T) {
    let mut best = f32::INFINITY;
    let mut out = None;
    let start = std::time::Instant::now();
    let n = if std::env::args().nth(4).is_some() { 1 } else { n };
    for i in 0..n {
        if i > 1 && start.elapsed().as_secs_f32() > 1.5 { break; }
        let t = std::time::Instant::now(); out = Some(f()); best = best.min(t.elapsed().as_secs_f32() * 1e3); }
    (best, out.unwrap())
}

fn picture(dir: &str, name: &str, uv: &[V2], chart: &[u32]) {
    const N: usize = 1024;
    let mut px = vec![24u8; N * N * 3];
    for (t, c) in uv.chunks_exact(3).zip(chart) {
        let p = [t[0], t[1], t[2]].map(|p| p * N as f32);
        let (lo, hi) = (p[0].min(p[1]).min(p[2]), p[0].max(p[1]).max(p[2]));
        let h = c.wrapping_mul(0x9E37_79B1);
        for y in lo.y as usize..(hi.y as usize + 1).min(N) { for x in lo.x as usize..(hi.x as usize + 1).min(N) {
            let q = v2(x as f32 + 0.5, y as f32 + 0.5);
            let d = [0, 1, 2].map(|i| (p[(i + 1) % 3] - p[i]).cross(q - p[i]) / (p[(i + 1) % 3] - p[i]).len().max(1e-6));
            let m = d[0].min(d[1]).min(d[2]);
            if m >= 0.0 { for k in 0..3 { px[((N - 1 - y) * N + x) * 3 + k] = ((90 + (h >> (8 * k + 4) & 127)) as f32 * if m < 0.7 { 0.7 } else { 1.0 }) as u8; } }
        } }
    }
    std::fs::write(format!("{dir}/{name}.ppm"), [format!("P6 {N} {N} 255\n").as_bytes(), &px].concat()).unwrap();
}

fn main() {
    let dir = std::env::args().nth(1).filter(|d| !d.is_empty());
    // second argument: only the cases whose name contains it
    let only = std::env::args().nth(2).unwrap_or_default();
    if let Some(n) = std::env::args().nth(3) { par::set_threads(n.parse().expect("threads: a number")); }
    println!("{} threads", par::threads());
    let mut whole = lathe(1.2, 40, 24, |t| 0.3 + 0.12 * (t * 6.0).sin());
    cap(&mut whole, 0..24, false);
    for (name, m) in [("kit5k", kit(1)), ("kit20k", kit(4)), ("kit50k", kit(10)), ("blob50k", blob(1.0, 160, 160, 0.12)), ("vase", whole), ("blob5k", blob(1.0, 50, 50, 0.12)), ("ball", blob(1.0, 16, 24, 0.0)),
        ("horn", horn(2.0, 0.2, 0.05, 1.6, 40, 14)), ("plank", cuboid(2.0, 0.2, 0.05)), ("crate", cuboid(1.0, 1.0, 1.0)), ("cylinder", cylinder(2.0, 0.3, 6, 24))] {
        if !name.contains(&only) { continue; }
        let (tu, (mut uv, id)) = best_ms(20, || unwrap(&m, &Unwrap::default()).unwrap());
        let n = *id.iter().max().unwrap() as usize + 1;
        let (mean, max) = stretch(&m, &uv).unwrap();
        let start = uv.clone();
        print!("{name:9} {:6} tris {n:4} charts  stretch mean {mean:.3} max {max:.3}  unwrap {tu:6.1} ms", m.tri.len());
        // 0.7 is what the pipeline asks for, 1.0 searches as long as it helps
        for target in [0.7, 1.0] {
            let (tp, (p, out)) = best_ms(8, || { let mut u = start.clone(); (pack(&mut u, &id, &vec![1.0; n], &Pack { fill_target: target, ..Pack::default() }).unwrap(), u) });
            uv = out;
            print!("  | to {target}: {tp:6.1} ms fill {:.3} overlaps {} {:08x}", p.fill, p.overlaps, uv.iter().flat_map(|p| [p.x, p.y]).fold(0u32, |h, x| (h ^ x.to_bits()).wrapping_mul(0x0100_0193)));
        }
        println!();
        if let Some(d) = &dir { picture(d, name, &uv, &id); }
    }
    for (n, size, margin) in [(200, 1024, 4), (200, 1024, 2), (200, 2048, 4), (50, 1024, 4), (1000, 2048, 4)] {
        if !format!("mixed{n}").contains(&only) { continue; }
        let (uv, id) = mixed(n);
        for target in [0.7, 1.0] {
            let (t, (p, out)) = best_ms(8, || { let mut u = uv.clone(); (pack(&mut u, &id, &vec![1.0; n], &Pack { size_px: size, margin_px: margin, rotate: true, fill_target: target }).unwrap(), u) });
            println!("{n} mixed charts, {size} px, margin {margin}, target {target}: fill {:.3} in {t:.1} ms, overlaps {}", p.fill, p.overlaps);
            if let (Some(d), true) = (&dir, target == 1.0 && margin == 4) { picture(d, &format!("mixed{n}_{size}"), &out, &id); }
        }
    }
    println!("peak memory {} MB", sys::peak_mem() >> 20);
}
