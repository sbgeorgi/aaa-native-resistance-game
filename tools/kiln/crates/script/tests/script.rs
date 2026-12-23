//! Scripts against CPython's output, error texts, limits, garbage input and the native interface.
use script::*;
use std::{cell::RefCell, path::{Path, PathBuf}, rc::Rc, time::{Duration, Instant}};

#[global_allocator]
static A: Pool = Pool;

fn vm(l: Limits) -> (Vm, Rc<RefCell<String>>) {
    let out = Rc::new(RefCell::new(String::new()));
    let mut vm = Vm::new(l);
    let o = out.clone();
    vm.stdout = Box::new(move |s| o.borrow_mut().push_str(s));
    (vm, out)
}
fn run_with(l: Limits, src: &str) -> (String, String) {
    let (mut vm, out) = vm(l);
    let e = vm.run_source("__main__", "t.py", src).err().map(|e| e.to_string()).unwrap_or_default();
    let o = out.borrow().clone();
    (o, e)
}
fn run(src: &str) -> (String, String) { run_with(Limits::default(), src) }
/// the programs in tests/py, sorted by name
fn programs() -> Vec<PathBuf> {
    let mut v: Vec<_> = std::fs::read_dir(Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/py")).unwrap().map(|f| f.unwrap().path()).collect();
    v.sort();
    v
}
fn small() -> Limits { Limits { steps: 3_000_000, memory: 200 << 20, ..Default::default() } }

#[test]
fn same_output_as_cpython() {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/cases");
    for c in ["lang", "data", "std"] {
        let (mut vm, out) = vm(Limits::default());
        std::env::set_current_dir(&dir).unwrap();
        if let Err(e) = vm.run_file(format!("{c}.py")) { panic!("{c}: {e}"); }
        let want = std::fs::read_to_string(dir.join(format!("{c}.out"))).unwrap().replace("\r\n", "\n");
        for (i, (a, b)) in out.borrow().lines().zip(want.lines()).enumerate() { assert_eq!(a, b, "{c}.out line {}", i + 1); }
        assert_eq!(out.borrow().lines().count(), want.lines().count(), "{c}");
    }
}

/// Every program in tests/py must print what CPython 3.13 prints, byte for byte. Needs `python` on the PATH; tests/cases covers the basics without it.
#[test]
fn live_comparison_with_cpython() {
    const ALL: &str = "import sys, io
for f in list(sys.argv[1:]):
    o = sys.stdout = io.StringIO(); sys.argv = [f]
    try: exec(compile(open(f, encoding='utf-8').read(), f, 'exec'), {'__name__': '__main__', '__file__': f})
    except BaseException as e: print('died:', type(e).__name__, e)
    sys.__stdout__.buffer.write(o.getvalue().encode() + b'\\x1e')";
    let files = programs();
    let py = std::process::Command::new("python").args(["-I", "-X", "utf8", "-W", "ignore", "-c", ALL]).args(&files).output();
    let Ok(py) = py.map_err(|e| println!("skipped: python does not start: {e}")) else { return };
    let want = String::from_utf8(py.stdout).unwrap();
    let want: Vec<&str> = want.split_terminator('\x1e').collect();
    if want.len() != files.len() { println!("skipped: python failed: {}", String::from_utf8_lossy(&py.stderr)); return; }
    let mut bad = String::new();
    for (f, want) in files.iter().zip(want) {
        let got = with_stack(|l| {
            let (mut vm, out) = vm(l);
            vm.argv = vec![f.display().to_string()];
            if let Err(e) = vm.run_file(f) { out.borrow_mut().push_str(&e.to_string()); }
            let o = out.borrow().clone();
            o
        });
        if got == want { continue; }
        let i = got.bytes().zip(want.bytes()).take_while(|(a, b)| a == b).count();
        let near = |t: &str| String::from_utf8_lossy(&t.as_bytes()[i.saturating_sub(30)..(i + 80).min(t.len())]).into_owned();
        bad += &format!("{} at byte {i}\n  python {:?}\n  script {:?}\n", f.display(), near(want), near(&got));
    }
    assert!(bad.is_empty(), "{bad}");
}

#[test]
fn errors_name_the_place_and_the_way_out() {
    for (src, want) in [
        ("lenght = 1\nprint(lengt)", "t.py:2 in <module>\n    print(lengt)\nNameError: name 'lengt' is not defined; did you mean 'lenght'?"),
        ("def f(a, b=1, *, size): pass\nf(1, siz=2)", "f(a, b=1, *, size)"),
        ("def f(a, b): pass\nf(1)", "missing"),
        ("def f(a, b): pass\nf(1, 2, 3)", "f(a, b)"),
        ("import math\nmath.sqr(2)", "did you mean 'sqrt'?"),
        ("import maths", "did you mean 'math'?"),
        ("from math import cosine", "math"),
        ("x = [1, 2]\nx[5]", "IndexError: list index 5 out of range"),
        ("d = {'width': 1}\nd['widht']", "did you mean 'width'?"),
        ("'a'.uper()", "did you mean 'upper'?"),
        ("if True\n  pass", "t.py:1"),
        ("x = (1,\ny = 2", "SyntaxError"),
        ("x = 9223372036854775807 + 1", "OverflowError"),
        ("def f():\n  return 1 +\nf()", "t.py:2"),
        ("async def f(): pass", "SyntaxError"),
        ("a, b = 1, 2, 3", "expected 2, got 3"),
        ("def g():\n    h()\ndef h():\n    raise ValueError('bad size')\ng()", "t.py:5 in <module>\n    g()\nt.py:2 in g\n    h()\nt.py:4 in h\n    raise ValueError('bad size')\nValueError: bad size"),
        ("round(1, digits=2)", "round(number, ndigits=None)"),
        ("sorted([1], reversed=True)", "did you mean 'reverse'?"),
        ("(1.5).hexx()", "AttributeError"),
        ("while 1:\n  def f():\n    x ==\n", "SyntaxError"),
        ("while 1:\n  class C:\n    break\n", "outside loop"),
        ("import math\nmath.lcm(-2 ** 62 * 2, 1)", "OverflowError"),
        ("round(9223372036854775807, -1)", "OverflowError"),
        ("def f(a):\n  class K:\n    a = 1\n    b = [a for _ in 'x']\nf(1)", "rename one"),
        ("'\\N{BULLET}'", "\\uXXXX"),
    ] {
        let e = run(src).1;
        assert!(e.contains(want), "--- for\n{src}\n--- got\n{e}\n--- want\n{want}");
    }
}

#[test]
fn runaway_scripts_stop() {
    for src in [
        "while True: pass", "for i in range(10 ** 18): pass", "sum(range(10 ** 18))", "x = [i for i in iter(int, 1)]", "import itertools\nlist(itertools.count())",
        "try:\n  while True: pass\nexcept BaseException: print('caught')", "def f():\n  try: f()\n  finally: f()\nf()", "import re\nre.match('(a*)*b', 'a' * 40)", "max(iter(int, 1))",
        "class A:\n  def __iter__(s): return s\n  def __next__(s): return 1\nlist(A())", "a = [1]\nfor x in a: a.append(x)", "'x'.join(iter(str, 1))", "sorted(range(10 ** 12))", "import itertools\nfor p in itertools.product(range(100), repeat=9): pass", "import re\nre.match('(a|a)*b', 'a' * 60)", "5 in iter(int, 1)", "d = {}\ni = 0\nwhile True:\n  d[i] = [i]\n  i += 1",
    ] {
        let t = Instant::now();
        let (o, e) = run_with(small(), src);
        assert!(e.contains("Error"), "{src}: {e}");
        assert!(o.is_empty(), "{src}: {o}");
        assert!(t.elapsed() < Duration::from_secs(8), "{src} took {:?}", t.elapsed());
    }
    let t = Instant::now();
    let e = run_with(Limits { deadline: Some(Instant::now() + Duration::from_millis(150)), ..Default::default() }, "while True: pass").1;
    assert!(e.contains("TimeoutError") && t.elapsed() < Duration::from_secs(2), "{e}");
}

#[test]
fn deadline_and_cancel_stop_every_kind_of_loop() {
    let unlimited = || Limits { steps: u64::MAX, ..Default::default() };
    for src in ["while True: pass", "while True:\n    try:\n        while True: pass\n    finally:\n        continue", "def f(): pass\nwhile True: f()",
        "[0 for a in range(10**9) for b in range(10**9)]", "import itertools\nfor x in itertools.count(): pass", "next(filter(None, iter(int, 1)))", "import time\ntime.sleep(60)"] {
        // the margin over the 50 ms promised is for a loaded test machine
        let end = Instant::now() + Duration::from_millis(100);
        let e = run_with(Limits { deadline: Some(end), ..unlimited() }, src).1;
        assert!(e.contains("TimeoutError: stopped at the deadline") && end.elapsed() < Duration::from_millis(250), "{src}: {:?} late: {e}", end.elapsed());
    }
    let l = unlimited();
    let cancel = l.cancel.clone();
    let (mut vm, _) = vm(l);
    let stop = vm.stopper();
    assert!(!stop.now() && vm.poll().is_ok());
    let t = std::thread::spawn(move || { std::thread::sleep(Duration::from_millis(50)); cancel.store(true, std::sync::atomic::Ordering::Relaxed); Instant::now() });
    let e = vm.run_source("__main__", "t.py", "while True:\n    try:\n        while True: pass\n    except BaseException:\n        pass").err().map(|e| e.to_string()).unwrap_or_default();
    let set = t.join().unwrap();
    assert!(e.contains("TimeoutError: stopped: the job was cancelled") && set.elapsed() < Duration::from_millis(250), "{e}");
    assert!(stop.now() && vm.poll().is_err());
}

#[test]
fn a_generator_driven_by_next_keeps_its_guards() {
    let src = "def g():\n    next(it)\n    yield 1\nit = g()\ntry:\n    for x in it: pass\nexcept ValueError as e:\n    print(e)\nprint(list(it))\ndef h():\n    yield 1\n    raise StopIteration\ntry:\n    sum(h())\nexcept RuntimeError as e:\n    print(e)";
    let (out, e) = run(src);
    assert_eq!((out.as_str(), e.as_str()), ("generator already executing\n[]\ngenerator raised StopIteration: use return\n", ""));
}

#[test]
fn huge_sizes_are_errors_not_allocations() {
    for src in ["[0] * 10 ** 12", "'ab' * 10 ** 12", "bytes(10 ** 12)", "(1,) * 10 ** 15", "x = 'a'\nwhile True: x += x", "x = [1]\nwhile True: x = x + x", "f'{1:1000000000000}'", "'a'.ljust(10 ** 13)", "'%0999999999999d' % 1", "10 ** 40", "1 << 80", "-2 ** 63 // -1", "abs(-2 ** 63)", "list(range(10 ** 13))",
        "x = []\nfor _ in range(200): x = [x, x]\nrepr(x)", "f'{1.5:.999999999f}'", "'a'.zfill(10 ** 12)", "round(1.5, 10 ** 15) + []", "import random\nrandom.choices([1], k=10 ** 13)"] {
        let e = run_with(small(), src).1;
        assert!(e.contains("Error"), "{src}: {e:?}");
    }
    assert!(base::sys::peak_mem() < 1 << 30, "peak {} MB", base::sys::peak_mem() >> 20);
}

#[test]
fn deep_nesting_is_an_error() {
    for src in [format!("x = {}1{}", "(".repeat(5000), ")".repeat(5000)), format!("x = {}1", "-".repeat(9000)), format!("x = {}", vec!["1"; 9000].join(" + ")), format!("x = 1{}", ".a".repeat(9000)), format!("x = {}1", "not ".repeat(9000)), format!("x = {}1", "lambda: ".repeat(5000)), format!("{}x", "[".repeat(100_000)),
        (0..500).map(|i| " ".repeat(i) + "if 1:\n").collect::<String>() + &" ".repeat(500) + "pass"] { let _ = check("t.py", &src); }
    // dropping, printing, comparing and hashing deep values must not use up the stack either
    for src in ["x = []\nfor _ in range(200000): x = [x]\ndel x", "x = ()\nfor _ in range(200000): x = (x,)\ntry: hash(x)\nexcept RecursionError: pass", "x = []\nfor _ in range(100000): x = [x]\ny = []\nfor _ in range(100000): y = [y]\ntry: x == y\nexcept RecursionError: pass\nrepr(x)", "class N: pass\nn = None\nfor _ in range(100000):\n  m = N(); m.next = n; n = m\ndel n, m",
        "x = iter([])\nfor _ in range(100000): x = map(str, x)\ntry: list(x)\nexcept RecursionError: pass\ndel x", "x = None\ndef w(x): return lambda: x\nfor _ in range(100000): x = w(x)\ndel x",
        "x = ValueError()\nfor _ in range(100000): x = ValueError(x)\ntry: repr(x)\nexcept RecursionError: pass\ndel x", "x = 1\nfor _ in range(100000): x = (x,)\ntry: {x: 1}\nexcept RecursionError: pass\ndel x",
        "def g(n):\n  if n: yield from g(n - 1)\n  yield n\ntry: list(g(100000))\nexcept RecursionError: pass"] {
        let e = run(src).1;
        assert_eq!(e, "", "{src}");
    }
}

#[test]
fn garbage_never_panics() {
    // SCRIPT_FUZZ=n: n mutations of every program, with other random numbers for every n
    let rounds: u64 = std::env::var("SCRIPT_FUZZ").ok().and_then(|n| n.parse().ok()).unwrap_or(15);
    let mut r = rounds;
    let mut next = |n: usize| { r = r.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407); ((r >> 33) as usize) % n };
    let bits = ["(", ")", "[", "]", "{", "}", ":", "\n", "    ", "\"", "'", "\"\"\"", "f'{", "}'", "\\", "0x", "1e", "lambda", "yield", "def f(", "*", "**", "=", "class", "é", "\0", "\t", "@", "for x in", "if", "else", "return", "del", ",", ".", ":=", "import", "with a as", "try:", "except*", "global x", "nonlocal x", "!r", "9999999999999999999"];
    for f in programs() {
        let text: Vec<char> = std::fs::read_to_string(&f).unwrap().chars().collect();
        for _ in 0..rounds {
            let (a, n) = (next(text.len()), next(900));
            let mut t: String = text[a..(a + n).min(text.len())].iter().collect();
            for _ in 0..next(4) + 1 { let mut i = next(t.len() + 1); while !t.is_char_boundary(i) { i -= 1; } if next(2) == 0 { t.insert_str(i, bits[next(bits.len())]); } else { let mut j = (i + next(12)).min(t.len()); while !t.is_char_boundary(j) { j -= 1; } t.replace_range(i..j.max(i), ""); } }
            let start = Instant::now();
            let _ = run_with(Limits { steps: 200_000, ..small() }, &t);
            assert!(start.elapsed() < Duration::from_secs(5), "{:?} for\n{t}", start.elapsed());
        }
    }
}

/// SCRIPT_FUZZ=n uses other random arguments
#[test]
fn odd_arguments_never_panic() {
    let seed = std::env::var("SCRIPT_FUZZ").unwrap_or("0".into());
    with_stack(|l| {
        let (mut vm, out) = vm(Limits { memory: 200 << 20, deadline: Some(Instant::now() + Duration::from_secs(60)), ..l });
        vm.argv = vec!["api_fuzz.py".into(), seed];
        if let Err(e) = vm.run_file(Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/api_fuzz.py")) { panic!("{e}"); }
        let calls: usize = out.borrow().split(' ').next().unwrap().parse().unwrap();
        assert!(calls > 90_000, "{calls}");
    });
}

#[test]
fn writes_stay_below_the_given_roots() {
    let root = std::env::temp_dir().join(format!("script-test-{}", std::process::id()));
    std::fs::create_dir_all(root.join("ok")).unwrap();
    let slash = |p: &Path| p.to_string_lossy().replace('\\', "/");
    let (ok, out) = (slash(&root.join("ok")), slash(&root));
    let go = |src: String| run_with(Limits { write_roots: vec![PathBuf::from(&ok)], ..Default::default() }, &src);
    let (o, e) = go(format!("import os, json\nfrom pathlib import Path\nos.makedirs('{ok}/a/b', exist_ok=True)\nwith open('{ok}/a/b/x.json', 'w') as f: json.dump({{'k': [1]}}, f)\nprint(json.load(open('{ok}/a/b/x.json')), os.listdir('{ok}/a'), os.path.getsize('{ok}/a/b/x.json'))\nPath('{ok}/t.txt').write_text('l1\\nl2')\nprint([l.strip() for l in open('{ok}/t.txt')], sorted(p.name for p in Path('{ok}').rglob('*')))\nwith open('{ok}/t.txt', 'a') as f: f.write('!')\nprint(Path('{ok}/t.txt').read_bytes())\nos.remove('{ok}/t.txt')\nprint(os.path.exists('{ok}/t.txt'))"));
    assert_eq!(e, "");
    assert_eq!(o, "{'k': [1]} ['b'] 10\n['l1', 'l2'] ['a', 'b', 't.txt', 'x.json']\nb'l1\\nl2!'\nFalse\n");
    for src in [format!("open('{out}/no.txt', 'w')"), format!("open('{ok}/../no.txt', 'w')"), format!("import os\nos.makedirs('{out}/d')"), format!("import os\nos.rename('{ok}/a', '{out}/a')"), format!("import os\nos.rmdir('{out}')"), format!("open('{ok}x/no.txt', 'w')"), "open('no.txt', 'w')".into()] {
        let e = go(src.clone()).1;
        assert!(e.contains("PermissionError") && e.contains("scripts may write below"), "{src}: {e}");
    }
    assert!(run(&format!("open('{ok}/z', 'w')")).1.contains("PermissionError"));
    assert_eq!(std::fs::read_dir(&root).unwrap().count(), 1);
    std::fs::remove_dir_all(&root).unwrap();
}

struct V2(f64, f64);
impl Host for V2 {
    fn type_name(&self) -> &str { "V2" }
    fn repr(&self) -> String { format!("V2({}, {})", float_repr(self.0), float_repr(self.1)) }
    fn len(&self) -> Res<usize> { Ok(2) }
    fn dir(&self) -> Vec<&str> { vec!["x", "scale"] }
    fn getattr(&self, _: &Value, _: &mut Vm, n: &str) -> Res<Value> { if n == "x" { Ok(Value::Float(self.0)) } else { Err(self.no_attr(n)) } }
    fn method(&self, _: &Value, _: &mut Vm, n: &str, a: Args) -> Res<Value> { if n != "scale" { return Err(self.no_attr(n)); } let [k] = a.bind("scale(k=2)")?; let k = k.num("k")?; Ok(Value::host(V2(self.0 * k, self.1 * k))) }
    fn index(&self, _: &Value, _: &mut Vm, k: &Value) -> Res<Value> { Ok(Value::Float(if k.int("index")? == 0 { self.0 } else { self.1 })) }
    fn binop(&self, _: &Value, _: &mut Vm, op: Op, o: &Value, swapped: bool) -> Res<Option<Value>> {
        let (a, b) = match (o.as_host::<V2>(), o.as_f64()) { (Some(o), _) => (o.0, o.1), (_, Some(k)) => (k, k), _ => return Ok(None) };
        let (p, q) = if swapped { ((a, b), (self.0, self.1)) } else { ((self.0, self.1), (a, b)) };
        Ok(match op { Op::Sub => Some(Value::host(V2(p.0 - q.0, p.1 - q.1))), Op::Lt => Some(Value::Bool(p.0 < q.0)), _ => None })
    }
}
#[test]
fn native_modules_and_values() {
    let (mut vm, out) = vm(Limits::default());
    let m = Module::new("geo");
    m.func("v2", |_, a| { let [x, y] = a.bind("v2(x, y=0.0)")?; Ok(Value::host(V2(x.num("x")?, y.num("y")?))) });
    m.set("BIG", 7i64);
    vm.add_module("geo", m);
    let r = vm.run_source("__main__", "t.py", "from geo import v2, BIG\nimport geo as g\na = v2(1, y=2)\nprint(a, a.x, a[1], len(a), a.scale(k=3), a.scale(), 10 - a, a - 1, a < 5, 5 > a, BIG, *[v[0] for v in (a, a - 1)])\ndef call(x, *, k): return x + k\nfor bad in (lambda: v2(), lambda: v2(1, z=2), lambda: a.scael(), lambda: a + 1, lambda: g.v3, lambda: v2('s')):\n    try: bad()\n    except Exception as e: print(type(e).__name__, e)\n").map_err(|e| e.to_string()).unwrap();
    let o = out.borrow().clone();
    assert!(o.starts_with("V2(1.0, 2.0) 1.0 2.0 2 V2(3.0, 6.0) V2(2.0, 4.0) V2(9.0, 8.0) V2(0.0, 1.0) True True 7 1.0 0.0\n"), "{o}");
    for want in ["v2(x, y=0.0)", "did you mean 'scale'?", "unsupported operand type(s) for +: 'V2' and 'int'", "did you mean 'v2'?"] { assert!(o.contains(want), "{want} in\n{o}"); }
    // and back: a script function called from native code
    let f = r.get("call").unwrap();
    let v = vm.call(&f, Args { pos: vec![Value::Int(2)], kw: vec![("k".into(), Value::Int(5))] }).unwrap();
    assert_eq!(v.as_i64(), Some(7));
}

#[test]
fn modules_from_text_and_folders() {
    let (mut vm, out) = vm(Limits::default());
    vm.add_source("kit", "kit.py", "from __future__ import annotations\n__all__ = ['wall']\ndef wall(n: int) -> int: return n * 2\nhidden = 1\n");
    vm.run_source("__main__", "t.py", "from kit import *\nimport kit\nprint(wall(4), kit.hidden, kit.__name__)\ntry: hidden\nexcept NameError: print('not in __all__')\ntry: import nothing\nexcept ImportError as e: print('no module')\n").map_err(|e| e.to_string()).unwrap_or_else(|e| panic!("{e}"));
    assert_eq!(*out.borrow(), "8 1 kit\nnot in __all__\nno module\n");
}

/// SCRIPT_PARSE_DIRS (separated by ;) names folders whose .py files must all compile.
#[test]
fn existing_scripts_compile() {
    let Ok(dirs) = std::env::var("SCRIPT_PARSE_DIRS") else { return };
    let mut n = 0;
    for d in dirs.split(';') {
        for f in std::fs::read_dir(d).unwrap().flatten().map(|f| f.path()).filter(|p| p.extension().is_some_and(|e| e == "py")) {
            if let Err(e) = check(&f.display().to_string(), &std::fs::read_to_string(&f).unwrap()) { panic!("{e}"); }
            n += 1;
        }
    }
    assert!(n > 0, "no .py files in {dirs}");
}

/// another crate's view: nothing imported from script but what is named
mod elsewhere {
    pub fn bake(name: &str) -> script::Res<script::Value> { script::raise!("BakeError", "no cage for {name}") }
    pub struct Array;
    impl script::Host for Array {
        fn type_name(&self) -> &str { "ndarray" }
        fn repr(&self) -> String { "array".into() }
        fn is_a(&self, class: &str) -> bool { matches!(class, "ndarray" | "Buffer") }
    }
}
#[test]
fn other_crates_add_exceptions_and_types() {
    let (mut vm, out) = vm(Limits::default());
    let m = Module::new("kit");
    m.set("KitError", vm.add_exception("KitError", "ValueError").unwrap());
    m.set("BakeError", vm.add_exception("BakeError", "KitError").unwrap());
    let e = vm.add_exception("X", "KitEror").err().unwrap().to_string();
    assert!(e.contains("'KitEror' is not an exception type"), "{e}");
    assert!(vm.add_exception("X", "int").is_err());
    m.func("bake", |_, a| { let [n] = a.bind("bake(name)")?; elsewhere::bake(n.text("name")?) });
    m.func("array", |_, _| Ok(Value::host(elsewhere::Array)));
    for n in ["ndarray", "Buffer", "Other"] { m.set(n, Class::native(n, |_, _| Ok(Value::None))); }
    vm.add_module("kit", m);
    let src = "import kit
for c in (kit.BakeError, kit.KitError, ValueError, (KeyError, kit.BakeError)):
    try: kit.bake('rock')
    except KeyError: print('wrong')
    except c as e: print(type(e).__name__, e, isinstance(e, kit.KitError))
try: raise kit.KitError('mine')
except kit.BakeError: print('wrong')
except kit.KitError as e: print(e)
a = kit.array()
print(isinstance(a, kit.ndarray), isinstance(a, (int, kit.Buffer)), isinstance(a, kit.Other), isinstance(1, kit.ndarray))
kit.bake('tree')";
    let e = vm.run_source("__main__", "t.py", src).err().unwrap().to_string();
    assert_eq!(*out.borrow(), "BakeError no cage for rock True\n".repeat(4) + "mine\nTrue True False False\n");
    assert!(e.ends_with("BakeError: no cage for tree"), "{e}");
}
/// script calls do not use the native stack, and every way of calling counts against the same limit
#[test]
fn nested_calls() {
    let down = |n: u32| format!("def f(n): return 0 if n == 0 else 1 + f(n - 1)\nprint(f({n}))");
    assert_eq!(run(&down(1000)), ("1000\n".into(), String::new()));
    let e = run(&down(1100)).1;
    assert!(e.contains("RecursionError: maximum recursion depth exceeded (1024 calls deep)"), "{e}");
    assert_eq!(with_stack(|l| run_with(l, &down(90_000))).0, "90000\n");
    for body in ["f(n=n + 1)", "f(*[n + 1])", "A(n)", "max([1], key=f)", "next(g())", "[f(1) for _ in '1']", "sorted([1], key=f)", "A.p.fget(A)"] {
        let (o, e) = run(&format!("class A:\n    def __init__(self, n): f(n)\n    @property\n    def p(self): f(1)\ndef g(): yield f(1)\ndef f(n): return {body}\ntry: f(0)\nexcept RecursionError as e: print('caught')\nf(0)"));
        assert!(o == "caught\n" && e.contains("RecursionError"), "{body}: {o} {e}");
    }
}
/// what a script leaves behind goes with its Vm, reference cycles included
#[test]
fn objects_go_with_the_vm() {
    struct Mark(#[allow(dead_code)] Rc<()>);
    impl Host for Mark { fn type_name(&self) -> &str { "Mark" } fn repr(&self) -> String { String::new() } }
    let live = Rc::new(());
    for _ in 0..3 {
        let (mut vm, _) = vm(Limits::default());
        let (m, l) = (Module::new("t"), live.clone());
        m.func("mark", move |_, _| Ok(Value::host(Mark(l.clone()))));
        vm.add_module("t", m);
        vm.run_source("__main__", "t.py", "from t import mark
class N:
    def __init__(self, o): self.o, self.m, self.me = o, mark(), self
n = None
for i in range(3000): n = N(n if i % 7 else None)
def f():
    x = [mark()]
    y = N(lambda: (x, y))
    return y
z = [f() for _ in range(100)]").unwrap();
        assert!(Rc::strong_count(&live) > 3000);
        drop(vm);
        assert_eq!(Rc::strong_count(&live), 1);
    }
}
