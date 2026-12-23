//! `time <script.py> [asset] [out folder]`: how long list, check and build of a script take, three rounds, and the peak memory.
use std::{path::Path, time::Instant};

#[cfg(windows)]
fn peak_mb() -> f64 {
    #[repr(C)]
    #[derive(Default)]
    struct Mem { cb: u32, faults: u32, peak: usize, rest: [usize; 7] }
    #[link(name = "kernel32")]
    unsafe extern "system" { fn GetCurrentProcess() -> isize; fn K32GetProcessMemoryInfo(p: isize, m: *mut Mem, cb: u32) -> i32; }
    let mut m = Mem { cb: size_of::<Mem>() as u32, ..Default::default() };
    // SAFETY: the struct has the layout of PROCESS_MEMORY_COUNTERS and cb gives its size
    unsafe { K32GetProcessMemoryInfo(GetCurrentProcess(), &mut m, m.cb); }
    m.peak as f64 / 1048576.0
}
#[cfg(not(windows))]
fn peak_mb() -> f64 { f64::NAN }

fn main() -> base::Res<()> {
    let a: Vec<String> = std::env::args().collect();
    let f = Path::new(a.get(1).ok_or(base::Error("usage: time <script.py> [asset]".into()))?);
    let dir = f.parent().filter(|d| !d.as_os_str().is_empty()).unwrap_or(Path::new("."));
    let env = kit::Env::new(pipe::Profile::from_json(&base::Json::obj([]), dir)?);
    for _ in 0..3 {
        let t = Instant::now();
        let all = kit::list(f, &env)?.0;
        let l = t.elapsed();
        let t = Instant::now();
        let j = kit::check(f, a.get(2).map(|s| &s[..]), &env)?;
        println!("list {l:.1?}, check {:.1?}, ok {:?}, peak {:.0} MB", t.elapsed(), j.get("ok"), peak_mb());
        if j.get("ok") != Some(&base::Json::Bool(true)) { println!("{}", j.pretty()); }
        for x in all.iter().filter(|x| a.get(2).is_none_or(|n| *n == x.name)) {
            let t = Instant::now();
            match kit::build(f, &x.name, &[], &env) {
                Ok(d) => { if let Some(o) = a.get(3) { for (n, b) in &d.built.files { std::fs::write(Path::new(o).join(n), b)?; } } println!("  build {} {:.1?}, {} files, {} bytes, warnings {}, peak {:.0} MB", x.name, t.elapsed(), d.built.files.len(), d.built.files.iter().map(|f| f.1.len()).sum::<usize>(), d.built.report.get("warnings").map_or(String::new(), |w| w.dump()), peak_mb()) }
                Err(e) => println!("  build {} fails: {e}", x.name),
            }
        }
    }
    Ok(())
}
