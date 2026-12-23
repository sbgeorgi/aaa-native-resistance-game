//! cargo run --release --example rig_bench -p rig
use base::{v3, Mesh, V3};
use rig::*;
use std::hint::black_box;
use std::time::Instant;

fn best<T>(what: &str, mut f: impl FnMut() -> T) -> T {
    let mut ms = f64::INFINITY;
    let mut out = None;
    for _ in 0..7 {
        let t = Instant::now();
        out = Some(black_box(f()));
        ms = ms.min(t.elapsed().as_secs_f64() * 1e3);
    }
    println!("{what:<52} {ms:9.3} ms");
    out.unwrap()
}

fn main() {
    // five chains of ten bones
    let defs: Vec<BoneDef> = (0..50)
        .map(|i| {
            let (c, k) = (i / 10, i % 10);
            let at = |k: usize| v3(c as f32 * 0.3, k as f32 * 0.1, 1.0);
            BoneDef::new(&format!("c{c}_{k}"), (k > 0).then(|| format!("c{c}_{}", k - 1)).as_deref(), at(k), at(k + 1))
        })
        .collect();
    let skel = Skeleton::from_defs(&defs).unwrap();
    // a 224x224 sheet: 50k vertices, 100k triangles
    let grid = |n: u32| {
        let pos: Vec<V3> = (0..n * n).map(|i| v3((i % n) as f32 / n as f32 * 1.2, (i / n) as f32 / n as f32, 1.0 + 0.05 * (i as f32).sin())).collect();
        let tri = (0..(n - 1) * (n - 1)).flat_map(|i| { let a = i + i / (n - 1); [[a, a + 1, a + n + 1], [a, a + n + 1, a + n]] }).collect();
        Mesh::new(pos, tri)
    };
    let mut src = grid(224);
    let dst = grid(317).pos;
    println!("{} bones, source {} verts / {} tris, target {} verts, {} threads", skel.len(), src.pos.len(), src.tri.len(), dst.len(), base::par::threads());
    let clip = best("author clip, 50 bones x 61 frames", || {
        Clip::from_frames(&skel, "a", 2.0, 30.0, true, |u| Ok(Frame { rot: defs.iter().map(|d| (d.name.clone(), ypr((u * std::f32::consts::TAU).sin() * 0.1, 0.0, 0.0))).collect(), ..Default::default() })).unwrap()
    });
    let w = best("weights by distance, 100k verts x 50 bones", || Influences::by_distance(&skel, &dst, 4, 4.0).unwrap());
    let sw = Influences::by_distance(&skel, &src.pos, 4, 4.0).unwrap();
    sw.write(&mut src).unwrap();
    best("weight transfer, 100k tris onto 100k verts", || Influences::transfer(&src, &dst).unwrap());
    let mats = best("sample + skinning matrices, x1000", || (0..1000).fold(vec![], |_, i| black_box(skel.matrices(&clip.sample(&skel, i as f32 * 0.002)))));
    best("skin 100k verts", || w.skin(&mats, &dst).unwrap());
    best("skin normals 100k verts", || w.skin_normals(&mats, &dst).unwrap());
    best("two-bone IK x1000", || {
        let mut p = skel.rest_pose();
        (0..1000).map(|i| two_bone_ik(&skel, &mut p, 9, v3(0.0, 0.8 + (i as f32 * 0.01).sin() * 0.05, 1.1), None, 1.0).unwrap()).sum::<f32>()
    });
    let fine = best("resample 50 tracks to 120 fps", || clip.resample(120.0).unwrap());
    best("reduce 50 tracks x 241 keys", || { let mut c = fine.clone(); c.reduce(1e-3, 1e-4); c });
}
