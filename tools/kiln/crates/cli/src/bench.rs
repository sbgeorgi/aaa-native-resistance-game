//! `kiln bench`: what this build does on this machine, measured with the real binary in a project of its own. docs/BENCH.md compares it with Blender.
use crate::{emit, store::build_id};
use base::{bail, Error, Json, Res};
use std::path::Path;
use std::process::{Command, Stdio};
use std::time::Instant;

/// name, preparation, what is timed
const KERNELS: [(&str, &str, &str); 5] = [
    ("fbm detail 5, 2 M points", "p = np.random.default_rng(1).random((2000000, 3), dtype='f4')", "k.fbm(k.P, detail=5).at(p).sum()"),
    ("voxel mesh of a noisy ball", "f = k.sd_sphere(k.P, 1) + .05 * k.fbm(k.P * 4, detail=3)", "m = k.solid(f, ((-1.2, -1.2, -1.2), (1.2, 1.2, 1.2)), .0125)"),
    ("decimate it to 5000 triangles", "", "d = m.decimate(5000)"),
    ("unwrap the 5000 triangles", "", "u = d.unwrap()"),
    ("1 M nearest hits", "q = k.query(m); o = p[:1000000] * 4 - 2; t = -o / np.linalg.norm(o, axis=1)[:, None]", "h = q.hit(o, t)"),
];
const PROP: &str = "import kiln as k
@k.asset('prop', cls='prop')
def prop():
    f = k.sd_box(k.P, (.5, .4, .3), .05) + .012 * k.fbm(k.P * 6, detail=4)
    return k.Part(k.solid(f, ((-.6, -.5, -.4), (.6, .5, .4)), .0045), mat=stone())
@k.material
def stone():
    n = k.fbm(k.P * 12, detail=5)
    return k.Mat(base=k.mix(k.hex('#555048'), k.hex('#9a9284'), n), rough=.9 - .3 * n, height=.002 * n)
";

fn line(name: &str, s: f64, more: Vec<(&str, Json)>) {
    let mut l = Json::obj([("bench", name.into()), ("ms", ((s * 1e4).round() / 10.0).into())]);
    for (k, v) in more { l.set(k, v); }
    emit(l);
}
/// this binary in `dir`: seconds and the lines it printed
fn kiln(dir: &Path, args: &[&str]) -> Res<(f64, Vec<Json>)> {
    let t = Instant::now();
    let o = Command::new(std::env::current_exe()?).args(args).current_dir(dir).stdin(Stdio::null()).output()?;
    let s = t.elapsed().as_secs_f64();
    let text = String::from_utf8_lossy(&o.stdout).into_owned();
    if !o.status.success() { bail!("kiln {} failed: {text}", args.join(" ")); }
    Ok((s, text.lines().filter_map(|l| Json::parse(l).ok()).collect()))
}
fn best(n: usize, mut f: impl FnMut() -> Res<f64>) -> Res<f64> { (0..n).map(|_| f()).try_fold(f64::MAX, |a, b| Ok(a.min(b?))) }

pub fn run() -> Res<i32> {
    struct Folder(std::path::PathBuf);
    impl Drop for Folder { fn drop(&mut self) { std::fs::remove_dir_all(&self.0).ok(); } }
    let dir = Folder(std::env::temp_dir().join(format!("kiln-bench-{}", std::process::id())));
    std::fs::create_dir_all(&dir.0)?;
    let d = &dir.0;
    emit(Json::obj([("build", build_id().into()), ("threads", base::par::threads().into()), ("free_mb", (base::sys::avail_mem() >> 20).into())]));

    line("start a process, print the version", best(20, || Ok(kiln(d, &["--version"])?.0))?, vec![]);
    line("eval '1'", best(10, || Ok(kiln(d, &["eval", "1"])?.0))?, vec![]);

    let mut r = kit::Repl::new(&kit::Env::new(pipe::Profile::load(d)?));
    for (name, before, code) in KERNELS {
        let named = |e: Error| Error(format!("{name}: {e}"));
        r.eval(before).map_err(named)?;
        let s = best(3, || { let t = Instant::now(); r.eval(code).map_err(named)?; Ok(t.elapsed().as_secs_f64()) })?;
        line(name, s, vec![]);
    }

    std::fs::write(d.join("prop.py"), PROP)?;
    let mut last = Json::Null;
    let s = best(3, || { let (s, mut l) = kiln(d, &["run", "--force", "prop.py"])?; last = l.pop().unwrap_or(Json::Null); Ok(s) })?;
    line("whole prop with LOD", s, vec![("tris", last.get("tris").cloned().unwrap_or(Json::Null)), ("peak_mb", last.get("peak_mb").cloned().unwrap_or(Json::Null))]);
    line("contact sheet", best(3, || Ok(kiln(d, &["sheet", "--force", "build/prop.glb"])?.0))?, vec![]);

    let many: String = (0..50).map(|i| format!("\n@k.asset('box{i}')\ndef box{i}(): return k.Part(k.bevel(k.box((1, 1, {})), .02), mat=k.Mat(base='#884422'))\n", 0.5 + i as f64 / 50.0)).collect();
    std::fs::write(d.join("many.py"), format!("import kiln as k\n{many}"))?;
    line("50 small assets", kiln(d, &["run", "many.py"])?.0, vec![]);
    line("50 small assets, cached", best(10, || Ok(kiln(d, &["run", "many.py"])?.0))?, vec![]);
    Ok(0)
}
