//! Real asset scripts, unchanged, under CPython + numpy and in our interpreter: shapes and content sums must agree to 1e-9.
//! The scripts are project code and stay outside this repository: FORGE_DIR names their folder, FORGE_ASSETS picks others.
use std::{path::Path, process::Command};

fn close(a: &str, b: &str) -> bool {
    if a == b { return true; }
    let (x, y): (Vec<&str>, Vec<&str>) = (a.split(' ').collect(), b.split(' ').collect());
    let n = x.len();
    if n < 4 || y.len() != n || x[..n - 3] != y[..n - 3] { return false; }
    // the last three words are the absolute sum, the sum and a weighted sum: all relative to the first
    let v = |w: &[&str]| w[n - 3..].iter().map(|s| s.parse::<f64>().unwrap_or(f64::NAN)).collect::<Vec<_>>();
    let (p, q) = (v(&x), v(&y));
    p.iter().zip(&q).all(|(s, t)| (s - t).abs() <= 1e-9 * p[0])
}

#[test]
fn asset_scripts_give_the_same_geometry() {
    let here = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/forge");
    let forge = std::env::var("FORGE_DIR").unwrap_or_else(|_| here.join("../../../../../forge").to_string_lossy().into_owned());
    if !Path::new(&forge).join("sea_lib.py").exists() { println!("skipped: no asset scripts in {forge}"); return; }
    if !Command::new("python").args(["-c", "import numpy"]).output().is_ok_and(|o| o.status.success()) { println!("skipped: needs python with numpy"); return; }
    for name in std::env::var("FORGE_ASSETS").unwrap_or("stingray,deep-grass".into()).split(',') {
        let dir = std::env::temp_dir().join(format!("kiln-np-{}-{name}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::copy(Path::new(&forge).join(format!("{name}.py")), dir.join("asset.py")).unwrap();
        let path = format!("{};{};{forge}", dir.display(), here.join("stubs").display()).replace('\\', "/");
        let py = Command::new("python").args(["-X", "utf8", "-B"]).arg(here.join("drive.py")).env("FORGE_PATH", &path).output().unwrap();
        assert!(py.status.success(), "{name} under CPython: {}", String::from_utf8_lossy(&py.stderr));
        // the scripts read FORGE_PATH; no other test of this binary looks at the environment
        std::env::set_var("FORGE_PATH", format!("{path};{}", here.join("stubs/system").display()).replace('\\', "/"));
        let out = std::rc::Rc::new(std::cell::RefCell::new(String::new()));
        let mut vm = script::Vm::new(script::Limits::default());
        np::install(&mut vm).unwrap();
        let o = out.clone();
        vm.stdout = Box::new(move |s| o.borrow_mut().push_str(s));
        let r = vm.run_file(here.join("drive.py"));
        std::fs::remove_file(dir.join("asset.py")).unwrap();
        std::fs::remove_dir(&dir).unwrap();
        if let Err(e) = r { panic!("{name}: {e}"); }
        let (want, got) = (String::from_utf8_lossy(&py.stdout).replace("\r\n", "\n"), out.borrow());
        let bad: Vec<String> = want.lines().zip(got.lines()).filter(|(a, b)| !close(a, b)).take(8).map(|(a, b)| format!(" numpy {a}\n  here {b}")).collect();
        assert!(bad.is_empty() && want.lines().count() == got.lines().count(), "{name}: {} lines, numpy {}\n{}", got.lines().count(), want.lines().count(), bad.join("\n"));
        assert!(want.lines().count() > 100, "{name} printed almost nothing");
    }
}
