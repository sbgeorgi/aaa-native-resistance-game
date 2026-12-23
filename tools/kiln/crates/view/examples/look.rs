//! Pictures of GLB files: `look OUT.png SHEET LOOK FILE.glb [LOD.glb ...]`, SHEET = prop | six | kit | clips | a mode name.
use base::{Json, Res};
use std::time::Instant;
use view::*;

fn main() -> Res<()> {
    let a: Vec<String> = std::env::args().skip(1).collect();
    let [out, kind, look, files @ ..] = &a[..] else { base::bail!("look OUT.png prop|six|kit|clips|MODE LOOK FILE.glb [LOD.glb ...]") };
    let t = Instant::now();
    let bytes: Vec<Vec<u8>> = files.iter().map(std::fs::read).collect::<Result<_, _>>()?;
    let scenes: Vec<gltf::Scene> = bytes.iter().map(|b| gltf::read(b)).collect::<Res<_>>()?;
    let read = t.elapsed();
    let models: Vec<Loaded> = scenes.iter().map(Loaded::new).collect::<Res<_>>()?;
    let decode = t.elapsed() - read;
    let j = if look.starts_with('{') { Json::parse(look)? } else { Json::Str(look.clone()) };
    let k = Scenery::new(Look::from_json(&j, &mut |f| Ok(std::fs::read(f)?))?);
    let sky = t.elapsed() - read - decode;
    let lods: Vec<_> = models[1..].iter().map(|m| (m, 0)).collect();
    let im = match kind.as_str() {
        "prop" => prop_sheet(&models[0], &k, &PropSheet { kb: bytes[0].len() as f32 / 1024.0, lods: &lods, ..Default::default() })?,
        "six" => {
            let s = Stage::new(&[Item::new(&models[0])])?;
            let cells: Vec<Cell> = View::ALL.iter().map(|(n, v)| Cell::new(What::Shot { stage: &s, aim: Aim::View(*v), scenery: &k, mode: Mode::Lit }, *n)).collect();
            sheet(&cells, &Grid { w: 1600, h: 1200, cols: 3, rows: 2, spp: 8, front_deg: 0.0 })?
        }
        "kit" => kit_sheet(&models[0], &k, 1600, 5, 0.0, 8)?,
        "clips" => clip_sheet(&models[0], &k, &ClipSheet::default())?,
        m => { let s = Stage::new(&[Item::new(&models[0])])?; s.render(&Cam::view(&s, View::Hero, 0.0, 4.0 / 3.0), &k, Mode::parse(m)?, 1200, 900, 8)? }
    };
    let drawn = t.elapsed() - read - decode - sky;
    let file = encode(&im, Format::parse(out)?, 90.0)?;
    let all = t.elapsed();
    std::fs::write(out, &file)?;
    println!("{out}: {}x{} read {read:.1?} textures {decode:.1?} sky {sky:.1?} draw {drawn:.1?} encode {:.1?} total {all:.1?}, peak {} MB, file {} KB", im.w, im.h, all - read - decode - sky - drawn, base::sys::peak_mem() >> 20, file.len() >> 10);
    for n in models.iter().flat_map(|m| &m.notes) { println!("note: {n}"); }
    Ok(())
}
