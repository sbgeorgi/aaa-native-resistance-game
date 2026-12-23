//! cargo run --release --example field_bench -p field        best of several runs, million samples a second
use base::{par, Image};
use field::*;
use std::sync::Arc;
use std::time::Instant;

fn main() {
    let n = 1 << 18;
    let col = |k: usize| -> Vec<f32> { (0..n).map(|i| ((i * (k * 2 + 1) * 7919) % 100_003) as f32 * 1.3e-4).collect() };
    let p = [col(0), col(1), col(2)];
    let mut g = Graph::default();
    let q = g.p();
    let f = |detail| Fractal { detail, rough: 0.55, at: Lattice::default() };
    let (warp, half, r, k) = (g.konst(0.3), g.konst3(base::v3(0.5, 0.4, 0.3)), g.konst(0.1), g.konst(0.2));
    let mut jobs: Vec<(&str, Vec<Id>)> = vec![];
    jobs.push(("add", vec![g.add(q[0], q[1])]));
    jobs.push(("noise", vec![g.op(Op::Noise(Lattice::default()), &q)]));
    jobs.push(("fbm detail 5 (target 60 a core)", vec![g.op(Op::Fbm(f(5.0)), &q)]));
    jobs.push(("fbm detail 5, tiling", vec![g.op(Op::Fbm(Fractal { at: Lattice { seed: 0, period: [4; 3] }, ..f(5.0) }), &q)]));
    jobs.push(("fbm detail 5, warped", vec![g.fbm(q, f(5.0), warp)]));
    jobs.push(("ridged detail 5", vec![g.op(Op::Ridged(f(5.0)), &q)]));
    let mut cell = |out| g.op(Op::Cells(Cells { out, ..Default::default() }), &q);
    jobs.push(("cells F1", vec![cell(Cell::F1)]));
    jobs.push(("cells F1 F2 edge id", vec![cell(Cell::F1), cell(Cell::F2), cell(Cell::Edge), cell(Cell::Id)]));
    let stops = [(0.24, [0.1, 0.05, 0.02]), (0.4, [0.3, 0.2, 0.1]), (0.56, [0.6, 0.4, 0.2])];
    jobs.push(("ramp, 3 stops, rgb", g.ramp(q[0], &stops, Interp::Linear).unwrap().to_vec()));
    let many: Vec<_> = (0..64).map(|i| (i as f32 / 64.0, [i as f32; 3])).collect();
    jobs.push(("ramp, 64 stops, rgb", g.ramp(q[0], &many, Interp::Linear).unwrap().to_vec()));
    let px = (0..512 * 512 * 3).map(|i| (i % 251) as u8).collect();
    let image = g.image(&Arc::new(Tex::U8 { img: Image { w: 512, h: 512, ch: 3, px }, srgb: true })).unwrap();
    jobs.push(("image rgb, random access", [0, 1, 2].map(|ch| g.op(Op::Image { image, ch, repeat: true }, &[q[0], q[1]])).to_vec()));
    let (a, b) = (g.round_box(q, half, r), g.sphere(q, half[0]));
    let solid = g.smin(a, b, k);
    jobs.push(("sdf: rounded box + ball", vec![solid]));
    let d = g.grad(solid, 1e-3);
    jobs.push(("  with gradient", vec![solid, d[0], d[1], d[2]]));
    // a plank: three noises, ramp, stains, roughness, height
    let mut scaled = |v: [f32; 3], d: f32| { let s = g.konst3(base::v3(v[0], v[1], v[2])); let x = g.mul3(q, s); g.op(Op::Fbm(f(d)), &x) };
    let (grain, fine, big) = (scaled([1.6, 26.0, 26.0], 5.0), scaled([5.0, 170.0, 170.0], 3.0), scaled([2.4; 3], 3.0));
    let c = g.ramp(grain, &stops, Interp::Linear).unwrap();
    let (lo, hi, dark) = (g.konst(0.5), g.konst(0.66), g.konst3(base::v3(0.05, 0.03, 0.02)));
    let (s, t) = (g.op(Op::Smoothstep, &[fine, lo, hi]), g.op(Op::Smoothstep, &[big, lo, hi]));
    let c = g.mix3(c, dark, s);
    let c = g.mix3(c, half, t);
    jobs.push(("wood: 14 octaves, 5 outputs", vec![c[0], c[1], c[2], g.mix(lo, hi, grain), g.add(grain, fine)]));

    println!("{:34} {:>9} {:>9}  instructions, registers, lanes", "", "1 core", format!("{} thr", par::threads()));
    for (name, outs) in &jobs {
        let prog = Program::new(&g, outs);
        let cols: Vec<&[f32]> = prog.inputs().iter().map(|i| match i { In::P(k) => &p[*k as usize][..], _ => unreachable!() }).collect();
        let mut out = vec![vec![0.0f32; n]; outs.len()];
        // pieces of one batch never leave this thread; few samples and many tries find a moment without other builds on this core
        let few = 1 << 13;
        let one = best(400, || {
            for at in (0..few).step_by(256) {
                let c: Vec<&[f32]> = cols.iter().map(|c| &c[at..at + 256]).collect();
                prog.eval(&c, 256, &mut out.iter_mut().map(|o| &mut o[at..at + 256]).collect::<Vec<_>>());
            }
        });
        let all = best(25, || prog.eval(&cols, n, &mut out.iter_mut().map(|o| &mut o[..]).collect::<Vec<_>>()));
        println!("{name:34} {:9.1} {:9.1}  {:?}", few as f64 / one / 1e6, n as f64 / all / 1e6, prog.stats());
    }
    let t = best(100, || { Program::new(&g, &jobs.last().unwrap().1); });
    println!("compile the wood program: {:.0} us; peak memory {} MB", t * 1e6, base::sys::peak_mem() >> 20);
}
fn best(tries: usize, mut f: impl FnMut()) -> f64 {
    (0..tries).map(|_| { let t = Instant::now(); f(); t.elapsed().as_secs_f64() }).fold(f64::MAX, f64::min)
}
