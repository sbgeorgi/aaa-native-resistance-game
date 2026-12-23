//! Times bench.py here and in CPython with numpy (`python` on the PATH) and checks that the results agree.
//! With a path it runs that script instead: `cargo run --release --example np_bench -p np -- my.py`.
use script::{Limits, Vm};
use std::{cell::RefCell, path::Path, rc::Rc, time::Instant};

#[global_allocator]
static A: script::Pool = script::Pool;

fn main() {
    // the interpreter wants a stack well above its 480 KB default
    std::thread::Builder::new().stack_size(16 << 20).spawn(run).unwrap().join().unwrap();
}
fn vm() -> Vm {
    let mut vm = Vm::new(Limits::default());
    np::install(&mut vm).unwrap();
    vm
}
fn run() {
    if let Some(p) = std::env::args().nth(1) {
        let mut vm = vm();
        if let Err(e) = vm.run_file(p) { eprintln!("{e}"); std::process::exit(1); }
        return;
    }
    let file = Path::new(env!("CARGO_MANIFEST_DIR")).join("examples/bench.py");
    let out = Rc::new(RefCell::new(String::new()));
    let mut m = vm();
    let o = out.clone();
    m.stdout = Box::new(move |s| o.borrow_mut().push_str(s));
    if let Err(e) = m.run_file(&file) { eprintln!("{e}"); std::process::exit(1); }
    let py = std::process::Command::new("python").arg(&file).output().map(|o| String::from_utf8_lossy(&o.stdout).into_owned()).unwrap_or_default();
    let mut sum = (0.0, 0);
    println!("{:<10} {:>9} {:>9} {:>7}", "ms", "here", "numpy", "faster");
    for (i, l) in out.borrow().lines().enumerate() {
        let f: Vec<&str> = l.split(' ').collect();
        let p: Vec<&str> = py.lines().nth(i).unwrap_or("").split(' ').collect();
        let (a, b) = (f[1].parse::<f64>().unwrap(), p.get(1).and_then(|x| x.parse::<f64>().ok()).unwrap_or(f64::NAN));
        println!("{:<10} {a:>9.3} {b:>9.3} {:>6.2}x{}", f[0], b / a, if p.get(2) == Some(&f[2]) || p.len() < 3 { "" } else { "  RESULTS DIFFER" });
        if b > 0.0 { sum = (sum.0 + (b / a).ln(), sum.1 + 1); }
    }
    if sum.1 > 0 { println!("geometric mean {:.2}x", (sum.0 / sum.1 as f64).exp()); }
    let start = (0..20).map(|_| { let t = Instant::now(); drop(vm()); t.elapsed().as_secs_f64() * 1e3 }).fold(1e9, f64::min);
    println!("start-up with numpy {start:.3} ms; peak memory {} MB", base::sys::peak_mem() >> 20);
}
