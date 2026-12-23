//! cargo run --release --example uv_stress -p uv [only cases containing this] [largest size factor]
//! Nasty meshes at growing sizes, checked from first principles, with times: a time that grows faster than the triangles is a defect.
#[path = "shapes/check.rs"]
mod check;
mod shapes;
use base::*;
use shapes::*;
use uv::*;

fn main() {
    let only = std::env::args().nth(1).unwrap_or_default();
    let top: usize = std::env::args().nth(2).map_or(1, |a| a.parse().expect("a whole number"));
    let mut failed = 0;
    for (name, make) in nasty() { let mut k = 1; while k <= top && name.contains(&only) {
        let m = make(k);
        k *= 4;
        let t = std::time::Instant::now();
        let (src, id) = unwrap(&m, &Unwrap::default()).unwrap();
        let tu = t.elapsed().as_secs_f32() * 1e3;
        let (mut bad, (n, worst, needle)) = check::unwrapped(&m, &src, &id, 1.25);
        let one = |o: Pack, what: &str, bad: &mut Vec<String>| {
            let density: Vec<f32> = (0..n).map(|c| if c % 5 == 0 { 1.5 } else { 1.0 }).collect();
            let t = std::time::Instant::now();
            let mut uv = src.clone();
            match pack(&mut uv, &id, &density, &o) {
                Err(e) => { bad.push(format!("{what}: {e}")); format!("{what}: none") }
                Ok(p) => {
                    let ms = t.elapsed().as_secs_f32() * 1e3;
                    bad.extend(check::packed(&src, &uv, &id, &density, o.size_px, o.margin_px, p.px_per_m, p.fill).into_iter().map(|b| format!("{what}: {b}")));
                    if p.overlaps > 0 { bad.push(format!("{what}: reports {} overlaps", p.overlaps)); }
                    format!("{what}: {ms:6.0} ms fill {:.3}", p.fill)
                }
            }
        };
        let size = if n > 2000 { 4096 } else { 1024 };
        let a = one(Pack { size_px: size, fill_target: 0.7, ..Pack::default() }, "quick", &mut bad);
        let b = one(Pack { size_px: size, margin_px: 2, ..Pack::default() }, "full", &mut bad);
        println!("{name:10} {:7} tris {n:5} charts  unwrap {tu:7.0} ms  stretch {worst:.3} needle {needle:.3e}  {a}  {b}", m.tri.len());
        for b in &bad { println!("    BAD {b}"); }
        failed += bad.len();
    } }
    println!("{failed} failures, peak memory {} MB", sys::peak_mem() >> 20);
    if failed > 0 { std::process::exit(1); }
}
