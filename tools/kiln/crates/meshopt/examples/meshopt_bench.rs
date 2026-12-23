//! `cargo run --release --example meshopt_bench -p meshopt`: times and sizes on a 500k triangle terrain in shuffled order.
use meshopt::*;
use std::time::Instant;

/// best of five, in seconds, with the last result
fn best<T>(mut f: impl FnMut() -> T) -> (f64, T) {
    let mut top = f64::MAX;
    let mut out = None;
    for _ in 0..5 {
        let t = Instant::now();
        out = Some(f());
        top = top.min(t.elapsed().as_secs_f64());
    }
    (top, out.unwrap())
}

fn main() {
    let n = 500u32;
    let row = n + 1;
    let mut tri: Vec<[u32; 3]> = (0..n * n)
        .flat_map(|q| {
            let a = q % n + q / n * row;
            [[a, a + 1, a + row + 1], [a, a + row + 1, a + row]]
        })
        .collect();
    let mut seed = 1u64;
    for i in (1..tri.len()).rev() {
        seed = seed.wrapping_mul(0x5851f42d4c957f2d).wrapping_add(1);
        tri.swap(i, (seed >> 33) as usize % (i + 1));
    }
    // 16 bytes a vertex, as a quantising writer emits: i16 position, i8 normal, u16 uv
    let vertices: Vec<u8> = (0..row * row)
        .flat_map(|v| {
            let (x, y) = ((v % row) as f32 / n as f32, (v / row) as f32 / n as f32);
            let z = 0.04 * (x * 40.0).sin() * (y * 31.0).cos();
            let (dx, dy) = (1.6 * (x * 40.0).cos() * (y * 31.0).cos(), -1.24 * (x * 40.0).sin() * (y * 31.0).sin());
            let len = (dx * dx + dy * dy + 1.0).sqrt();
            let p = [snorm16(x), snorm16(y), snorm16(z), 0].map(i16::to_le_bytes);
            let nrm = [-dx / len, -dy / len, 1.0 / len, 0.0].map(|c| snorm8(c) as u8);
            let uv = [unorm16(x), unorm16(y)].map(u16::to_le_bytes);
            p.into_iter().flatten().chain(nrm).chain(uv.into_iter().flatten())
        })
        .collect();
    let (flat, count, stride) = (tri.as_flattened(), (row * row) as usize, 16);
    let tris = tri.len() as f64;

    let (tc, ordered) = best(|| optimize_cache(flat, count).unwrap());
    let (tf, (idx, remap)) = best(|| {
        let mut i = ordered.clone();
        let r = optimize_fetch(&mut i, count).unwrap();
        (i, r)
    });
    let data = remap_vertices(&vertices, stride, &remap);
    let (tev, ev) = best(|| encode_vertex(&data, stride));
    let (tdv, dv) = best(|| decode_vertex(&ev, count, stride).unwrap());
    let (tei, ei) = best(|| encode_index(&idx));
    let (tdi, di) = best(|| decode_index(&ei, idx.len()).unwrap());
    assert!(dv == data && di.len() == idx.len());
    let mb = data.len() as f64 / 1e6;
    println!("{} triangles, {count} vertices of {stride} bytes, {} threads", tri.len(), base::par::threads());
    println!("optimize_cache  {:7.1} ms  {:6.1} Mtri/s", tc * 1e3, tris / tc / 1e6);
    println!("optimize_fetch  {:7.1} ms", tf * 1e3);
    println!("encode_vertex   {:7.1} ms  {:6.0} MB/s", tev * 1e3, mb / tev);
    println!("decode_vertex   {:7.1} ms  {:6.0} MB/s", tdv * 1e3, mb / tdv);
    println!("encode_index    {:7.1} ms  {:6.1} Mtri/s", tei * 1e3, tris / tei / 1e6);
    println!("decode_index    {:7.1} ms  {:6.1} Mtri/s", tdi * 1e3, tris / tdi / 1e6);
    let (bv, bi) = (ev.len(), ei.len());
    println!("vertex {} -> {bv} bytes ({:.2} a vertex)", data.len(), bv as f64 / count as f64);
    println!("index  {} -> {bi} bytes ({:.2} a triangle)", idx.len() * 4, bi as f64 / tris);
    println!("unordered index stream: {} bytes", encode_index(flat).len());

    let mut floats: Vec<u8> = (0..1u32 << 20).flat_map(|i| (((-10i32 << 24) | (i & 0xffff) as i32)).to_le_bytes()).collect();
    let (te, _) = best(|| decode_filter_exp(&mut floats).unwrap());
    println!("decode_filter_exp {:5.1} ms for {} MB", te * 1e3, floats.len() >> 20);
}
