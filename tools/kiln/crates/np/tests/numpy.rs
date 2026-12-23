//! Scripts against numpy's output, the hook for other types, errors of our own, and garbage.
use script::*;
use std::{cell::RefCell, path::Path, rc::Rc};

fn run(src: &str) -> (String, String) {
    let out = Rc::new(RefCell::new(String::new()));
    let mut vm = Vm::new(Limits { steps: 5_000_000, ..Default::default() });
    let o = out.clone();
    vm.stdout = Box::new(move |s| o.borrow_mut().push_str(s));
    np::install(&mut vm).unwrap();
    let mut m = Module::new("host");
    m.func("field", |_, _| Ok(Value::host(Field("x".into()))));
    vm.add_module("host", std::mem::replace(&mut m, Module::new("")));
    let e = vm.run_source("__main__", "t.py", src).err().map(|e| e.to_string()).unwrap_or_default();
    drop(vm);
    let o = out.borrow().clone();
    (o, e)
}

#[test]
fn same_output_as_numpy() {
    let dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/cases");
    let (got, err) = run(&std::fs::read_to_string(dir.join("all.py")).unwrap());
    let want = std::fs::read_to_string(dir.join("all.out")).unwrap().replace("\r\n", "\n");
    let bad: Vec<String> = got.lines().zip(want.lines()).filter(|(a, b)| a != b).map(|(a, b)| format!("  here {a}\n numpy {b}")).collect();
    assert!(bad.is_empty() && err.is_empty() && got.lines().count() == want.lines().count(), "{} lines differ\n{}\n{err}", bad.len(), bad.join("\n"));
}

/// a value of another crate that records what np does with it
struct Field(String);
impl Host for Field {
    fn type_name(&self) -> &str { "Field" }
    fn repr(&self) -> String { self.0.clone() }
    fn getattr(&self, me: &Value, _: &mut Vm, name: &str) -> Res<Value> {
        if name != "__np__" { return Err(self.no_attr(name)); }
        let _ = me;
        Ok(Value::native("__np__", |vm, a| {
            let t = a.pos[1..].iter().map(|v| vm.repr(v)).collect::<Res<Vec<_>>>()?;
            Ok(Value::host(Field(format!("{}({})", a.pos[0].text("name")?, t.join(", ")))))
        }))
    }
    fn binop(&self, _: &Value, vm: &mut Vm, op: Op, o: &Value, swapped: bool) -> Res<Option<Value>> {
        let o = vm.repr(o)?;
        Ok(Some(Value::host(Field(if swapped { format!("({o} {} {})", op.sign(), self.0) } else { format!("({} {} {o})", self.0, op.sign()) }))))
    }
}
#[test]
fn other_types_take_part() {
    let (o, e) = run("import numpy as np\nfrom host import field\nx = field()\nprint(np.sin(x * 2), np.clip(x, 0, 1), np.where(x, 1, 0))\nprint(np.maximum.reduce([1, x]), np.stack([x, x]), np.c_[x, 1])\nprint(np.arange(2) * x, np.float64(2) - x, x + np.zeros(1))");
    assert_eq!((o.as_str(), e.as_str()), ("sin((x * 2)) clip(x, 0, 1) where(x, 1, 0)\nmaximum.reduce([1, x]) stack([x, x]) c_(x, 1)\n(array([0, 1]) * x) (np.float64(2.0) - x) (x + array([0.]))\n", ""));
    // the spellings a symbolic field meets, with an ndarray or a numpy scalar on either side
    let (o, e) = run("import numpy as np\nfrom host import field\nx = field()\nprint(np.sin(x), np.maximum(1, x), np.clip(x, 0, 1), np.asarray(x), np.array(x), np.float32(x))\nprint(np.stack([x, x, x], axis=-1), np.linalg.norm(x), np.concatenate((np.zeros(1), x)))\nf = np.float64(2)\nprint(2.0 * x, f * x, f ** x, x * f)\na = np.arange(2)\nprint(a * x, a @ x, a < x, a == x, x - a)\na += x\nf += x\nprint(a, f)");
    assert_eq!((o.as_str(), e.as_str()), ("sin(x) maximum(1, x) clip(x, 0, 1) asarray(x) array(x) float32(x)\nstack([x, x, x]) norm(x) concatenate((array([0.]), x))\n(2.0 * x) (np.float64(2.0) * x) (np.float64(2.0) ** x) (x * np.float64(2.0))\n(array([0, 1]) * x) (array([0, 1]) @ x) (x > array([0, 1])) (x == array([0, 1])) (x - array([0, 1]))\n(array([0, 1]) + x) (np.float64(2.0) + x)\n", ""));
}

#[test]
fn errors_say_what_to_do() {
    for (src, want) in [
        ("np.full(3, np.nan, int)", "NaN to integer"), // numpy fills in the lowest integer
        ("np.random.default_rng()", "needs a seed"), ("np.random.rand(3)", "default_rng(seed)"), ("np.random.seed(1)", "hidden global state"), ("np.arrange(3)", "did you mean 'arange'"),
        ("np.zeros(3).suum()", "did you mean 'sum'"), ("np.sum(np.zeros(3), axs=0)", "did you mean 'axis'"), ("np.array(['a'])", "arrays hold bool, int and float"), ("np.array({1: 2})", "arrays hold"),
        ("np.array(x for x in [1])", "wrap it in list"), ("np.zeros(3, 'complex')", "allowed: bool, uint8"), ("np.linalg.svd(np.zeros((9, 3)))", "full_matrices=False"), ("np.r_['0,2', 1]", "axis="),
        ("np.array([1j * np.zeros(2)])", "complex numbers work with"), ("np.linalg.norm(np.eye(3), 1)", "axis=1"), ("np.zeros(3)[0.5]", "integer or boolean arrays"), ("np.zeros(3)[np.zeros(3)]", "astype(int)"),
        ("np.zeros(3).shape = (1, 3)", "reshape"), ("np.broadcast_to(1, 3)[0] = 1", "read-only"), ("np.sin(1, 2, 3)", "sin() takes from 1 to 2"), ("np.zeros((3, 3))[:, ::2].flat[0] = 1", "read-only"),
        ("np.random.default_rng(1).exponential()", "standard_normal"), ("np.zeros('a')", "cannot be interpreted as an integer"),
    ] {
        let (_, e) = run(&format!("import numpy as np\n{src}"));
        assert!(e.contains(want) && e.contains("t.py:2"), "{src}\n  gave {e}\n  not {want}");
    }
}

#[test]
fn garbage_gives_errors_not_crashes() {
    for src in [
        "l = []; l.append(l); np.array(l)", "np.zeros(10**15)", "np.zeros((2**40, 2**40))", "np.arange(0, 1, 1e-300)", "np.arange(0, 1, 0)", "np.linspace(0, 1, 10**15)", "np.eye(10**9)", "np.tile([1], 10**15)",
        "np.repeat([1], 10**15)", "np.pad([1], 10**15)", "np.random.default_rng(1).random(10**15)", "np.random.default_rng(1).permutation(10**15)", "np.random.default_rng(1).choice(10**15, 5, replace=False, p=[1])",
        "np.bincount([10**15])", "np.mgrid[0:1:1e15j]", "np.array(1).reshape([1] * 40)", "np.frombuffer(b'123')", "np.diff([1], n=-1)", "np.polyfit([1], [1], 10**9)", "np.zeros(1)[(None,) * 40]",
        "np.random.default_rng(1).choice([], 3)", "np.random.default_rng(1).choice(['a'], 3, replace=False)", "np.unravel_index(50, (2, 2))", "np.einsum('ij', 1)", "np.iinfo(float)", "np.add.at(np.zeros(2), 5, 1)", "np.take([1], [])[0]",
        "a = np.zeros(3); a.__len__(1)", "np.meshgrid()[0]", "np.maximum.reduce(3)", "np.array()", "np.gradient([1.0])", "np.float32('x')", "np.dtype('zz')", "np.roll([1], [], axis=0)[5]", "np.int64(2**62) * 'a'",
    ] {
        let t = std::time::Instant::now();
        let (_, e) = run(&format!("import numpy as np\n{src}"));
        assert!(e.contains("Error"), "{src} gave no error");
        assert!(t.elapsed().as_secs() < 5, "{src} took {:?}", t.elapsed());
    }
    let (o, _) = run("import numpy as np\nprint(np.diff(np.zeros(3), n=10**14), np.diff([1, 2, 4], n=2, prepend=0))");
    assert_eq!(o, "[] [0 1]\n");
    // a script class that changes its list while it is read
    let (o, e) = run("import numpy as np\nl = [1, 2]\nclass S:\n    def __len__(self): return 2\n    def __iter__(self):\n        l.clear()\n        return iter([1, 2])\nl += [S()]\ntry: print(np.array([S(), S()]))\nexcept ValueError: pass\nprint(np.array([S(), (3, 4)]).shape)");
    assert_eq!((o.as_str(), e.as_str()), ("[[1 2]\n [1 2]]\n(2, 2)\n", ""));
}

#[test]
fn work_counts_against_the_limit() {
    let (_, e) = run("import numpy as np\na = np.zeros(3_000_000)\nwhile True: a += 1");
    assert!(e.contains("step"), "{e}");
}
