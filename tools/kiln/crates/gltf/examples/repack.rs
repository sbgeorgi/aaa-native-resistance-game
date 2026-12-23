//! Reads GLBs and writes them again in one layout: repack plain|packed|packed_pos OUT_DIR FILE...
//! For checking files from other tools and for comparing sizes; prints one line a file.
use gltf::*;

fn main() {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let o = match a.first().map(String::as_str) {
        Some("plain") => WriteOpts::plain(), Some("packed") => WriteOpts::packed(), Some("packed_pos") => WriteOpts::packed_pos(),
        _ => { eprintln!("usage: repack plain|packed|packed_pos OUT_DIR FILE..."); std::process::exit(2) }
    };
    let mut bad = 0;
    for (i, f) in a[2..].iter().enumerate() {
        let run = || -> base::Res<String> {
            let b = std::fs::read(f)?;
            let s = read(&b)?;
            let w = write(&s, &o)?;
            std::fs::write(format!("{}/{i}.glb", a[1]), &w)?;
            read(&w)?;
            let tris: usize = s.meshes.iter().flat_map(|g| &g.prims).map(|p| p.mesh.tri.len()).sum();
            Ok(format!("{} -> {} bytes, {tris} tris, {} nodes, {} clips {}", b.len(), w.len(), s.nodes.len(), s.clips.len(), s.notes.join("; ")))
        };
        match run() { Ok(l) => println!("{i} {f}: {l}"), Err(e) => { bad += 1; println!("{i} {f}: ERROR {e}") } }
    }
    if bad > 0 { std::process::exit(1); }
}
