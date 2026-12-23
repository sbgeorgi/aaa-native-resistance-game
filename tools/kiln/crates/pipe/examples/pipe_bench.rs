//! The whole way of one prop: 500k high, 5k low, four 1024 maps, one LOD. `bench [webp|png] [dir or -] [class JSON]` prints time and peak MB per step.
use base::{v3, Json, Mesh};
use field::{Cell, Cells, Fractal, Graph, Op};
use pipe::{build, Asset, Class, Ctx, Mat, Node, Part};
use std::cell::RefCell;
use std::rc::Rc;

/// a knobbly ring of 2 * n * m triangles
fn ring(n: usize, m: usize) -> Mesh {
    let t = std::f32::consts::TAU;
    let pos = (0..n * m).map(|i| {
        let (u, v) = ((i / m) as f32 / n as f32 * t, (i % m) as f32 / m as f32 * t);
        let r = 0.12 + 0.012 * (u * 9.0).sin() * (v * 3.0).cos() + 0.003 * (u * 71.0).sin() * (v * 17.0).sin();
        let k = 0.4 + r * v.cos();
        v3(k * u.cos(), k * u.sin(), r * v.sin())
    }).collect();
    let at = |i: usize, j: usize| ((i % n) * m + j % m) as u32;
    Mesh::new(pos, (0..n * m).flat_map(|q| { let (i, j) = (q / m, q % m); [[at(i, j), at(i + 1, j), at(i + 1, j + 1)], [at(i, j), at(i + 1, j + 1), at(i, j + 1)]] }).collect())
}

/// rusty paint: two noises, cells, crevice dirt and glowing spots
fn rust() -> Mat {
    let g = Rc::new(RefCell::new(Graph::default()));
    let mut m = Mat::new("rust", &g);
    let mut b = g.borrow_mut();
    let (p, no) = (b.p(), b.konst(0.0));
    let k = b.konst(14.0);
    let q = p.map(|c| b.op(Op::Mul, &[c, k]));
    let n = b.fbm(q, Fractal { detail: 5.0, ..Default::default() }, no);
    let c = b.op(Op::Cells(Cells { out: Cell::F1, ..Default::default() }), &q);
    let (red, blue) = (b.konst3(v3(0.35, 0.1, 0.03)), b.konst3(v3(0.1, 0.25, 0.4)));
    let base = b.mix3(blue, red, n);
    let ao = b.input(field::In::Ao { radius: 0.05, inside: false, local: false });
    m.base = Some(base.map(|c| b.op(Op::Mul, &[c, ao])));
    m.rough = Some(b.clamp(c, 0.3, 0.9));
    m.metal = Some(b.clamp(n, 0.0, 1.0));
    let d = b.konst(0.002);
    m.height = Some(b.op(Op::Mul, &[c, d]));
    let far = b.konst(0.1);
    let lit = b.op(Op::Lt, &[c, far]);
    m.emissive = Some([lit, lit, no]);
    drop(b);
    m
}

fn main() -> base::Res<()> {
    let mut arg = std::env::args().skip(1);
    let webp = arg.next().is_none_or(|a| a == "webp");
    let c = Class::default().merge(&Json::parse(r#"{"tris": 5000, "size": 1024, "maps": {"orm": 1024, "emissive": 1024}, "lod": [0.25], "sharpen": 0.5, "smooth_deg": 180}"#)?)?;
    let c = if webp { c.merge(&Json::parse(r#"{"webp": true, "meshopt": true, "quantize": "attrs", "cap_kb": 2000}"#)?)? } else { c };
    let dir = arg.next().filter(|d| d != "-");
    let c = if let Some(j) = arg.next() { c.merge(&Json::parse(&j)?)? } else { c };
    let mut a = Asset::new("ring");
    a.nodes.push(Node::new("ring", Part::new(ring(1000, 250), vec![rust()])));
    println!("start: peak {} MB", base::sys::peak_mem() >> 20);
    let out = build(&a, &c, &Ctx { log: Some(&|s| println!("{s}")), ..Default::default() })?;
    println!("{}", out.report.pretty());
    if let Some(dir) = dir { for (n, b) in &out.files { std::fs::write(format!("{dir}/{n}"), b)?; } }
    Ok(())
}
