//! Times bench.py here and in CPython (`python` on the PATH), checks that the results agree, and measures compile speed and start-up.
use script::{check, Limits, Vm};
use std::{cell::RefCell, path::Path, rc::Rc, time::Instant};

#[global_allocator]
static A: script::Pool = script::Pool;
fn best(n: usize, mut f: impl FnMut()) -> f64 { (0..n).map(|_| { let t = Instant::now(); f(); t.elapsed().as_secs_f64() * 1e3 }).fold(1e9, f64::min) }
/// keeps this process, and the CPython it starts, on one core (BENCH_CPU, default 4): unpinned runs on a shared machine swing by half
fn pin() {
    #[cfg(windows)] {
        extern "system" { fn GetCurrentProcess() -> isize; fn SetProcessAffinityMask(process: isize, mask: usize) -> i32; }
        let cpu = std::env::var("BENCH_CPU").ok().and_then(|c| c.parse::<u32>().ok()).unwrap_or(4);
        // SAFETY: the pseudo handle of this process is always valid; a mask naming no core is refused by the call
        unsafe { SetProcessAffinityMask(GetCurrentProcess(), 1usize.checked_shl(cpu).unwrap_or(0)); }
    }
}
fn main() {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR"));
    pin();
    let file = dir.join("examples/bench.py");
    let out = Rc::new(RefCell::new(String::new()));
    let mut vm = Vm::new(Limits::default());
    let o = out.clone();
    vm.stdout = Box::new(move |s| o.borrow_mut().push_str(s));
    if let Err(e) = vm.run_file(&file) { eprintln!("{e}"); std::process::exit(1); }
    let py = std::process::Command::new("python").arg(&file).output().map(|o| String::from_utf8_lossy(&o.stdout).into_owned()).unwrap_or_default();
    let mut sum = (0.0, 0);
    println!("{:<10} {:>9} {:>9} {:>7}", "ms", "here", "CPython", "faster");
    for (i, l) in out.borrow().lines().enumerate() {
        let f: Vec<&str> = l.split(' ').collect();
        let p: Vec<&str> = py.lines().nth(i).unwrap_or("").split(' ').collect();
        let (a, b) = (f[1].parse::<f64>().unwrap(), p.get(1).and_then(|x| x.parse::<f64>().ok()).unwrap_or(f64::NAN));
        println!("{:<10} {a:>9.2} {b:>9.2} {:>6.2}x{}", f[0], b / a, if p.get(2) == Some(&f[2]) || p.len() < 3 { "" } else { "  RESULTS DIFFER" });
        if b > 0.0 { sum = (sum.0 + (b / a).ln(), sum.1 + 1); }
    }
    if sum.1 > 0 { println!("geometric mean {:.2}x", (sum.0 / sum.1 as f64).exp()); }
    let text = ["lang", "data", "std"].map(|c| std::fs::read_to_string(dir.join(format!("tests/cases/{c}.py"))).unwrap()).join("\n");
    let start = best(20, || drop(Vm::new(Limits::default())));
    let t = best(20, || check("cases.py", &text).unwrap()) - start;
    println!("start-up {start:.3} ms; compile {:.0} lines/ms ({:.1} MB/s)", text.lines().count() as f64 / t, text.len() as f64 / t / 1e3);
    println!("peak memory {} MB", base::sys::peak_mem() >> 20);
}
