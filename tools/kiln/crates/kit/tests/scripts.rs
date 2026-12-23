//! Small scripts through list, check, build and eval, as an agent would run them.
use base::Json;
use kit::{Env, Repl};
use pipe::Profile;
use std::path::PathBuf;
use std::sync::atomic::Ordering;
use std::sync::{Arc, Mutex};

/// a project folder of its own for each test
struct Proj { dir: PathBuf, env: Env, log: Arc<Mutex<Vec<String>>> }
fn proj(name: &str, files: &[(&str, &str)]) -> Proj {
    let dir = std::env::temp_dir().join(format!("kiln-kit-{}-{name}", std::process::id()));
    std::fs::remove_dir_all(&dir).ok();
    for (f, t) in files { let p = dir.join(f); std::fs::create_dir_all(p.parent().unwrap()).unwrap(); std::fs::write(p, t).unwrap(); }
    std::fs::create_dir_all(&dir).unwrap();
    let json = Json::parse(r#"{"import": ["lib"], "classes": {"prop": {"tris": 600, "size": 64, "lod": []}}, "bake": {"samples": 1, "ao_rays": 4}}"#).unwrap();
    let log = Arc::new(Mutex::new(vec![]));
    let l = log.clone();
    let env = Env { log: Arc::new(move |s| l.lock().unwrap().push(s.into())), ..Env::new(Profile::from_json(&json, &dir).unwrap()) };
    Proj { dir, env, log }
}
impl Drop for Proj { fn drop(&mut self) { std::fs::remove_dir_all(&self.dir).ok(); } }
impl Proj {
    fn at(&self, f: &str) -> PathBuf { self.dir.join(f) }
    fn eval(&self, code: &str) -> String { kit::eval(code, &self.env).unwrap_or_else(|e| format!("error: {e}")) }
    /// the error of a script body, without the folder
    fn fails(&self, body: &str) -> String {
        std::fs::write(self.at("bad.py"), format!("import numpy as np\nimport kiln as k\n{body}")).unwrap();
        let e = kit::check(&self.at("bad.py"), None, &self.env);
        let t = match e { Err(e) => e.0, Ok(j) => j.get("assets").unwrap().arr()[0].get("error").and_then(|e| e.str()).expect("must fail").to_string() };
        t.replace('\\', "/").replace(&format!("{}/", self.dir.display().to_string().replace('\\', "/")), "")
    }
}

const CRATE: &str = "import numpy as np
import kiln as k

@k.asset('crate', cls='prop', variants={'big': {'w': 1}})
def crate(seed=1, w=.6):
    body = k.bevel(k.box((w, w, w)), .012, 2)
    lid = k.box((w, w, .05))
    return {'body': k.Part(body, mat=oak(worn=.6)), 'lid': k.Part(lid, mat=iron(), at=(0, .3, .6)), 'grip': None}

@k.material
def oak(worn=.5):
    k.log('tracing oak', worn)
    p = k.P * (2, 30, 2)
    grain = k.fbm(p, detail=5, rough=.6, warp=.4)
    base = k.mix(k.hex('#6b4a2b'), k.hex('#a57c4d'), grain)
    edge = k.smoothstep(.85, .5, k.ao(.02, inside=True))
    return k.Mat(base=k.mix(base, k.hex('#c9ab7d'), edge * worn), rough=.7 - .2 * grain, height=.0008 * grain)

@k.material
def iron(): return k.Mat(base='#444', metal=1, rough=.4)
";

#[test]
fn the_example_of_the_contract_lists_checks_and_builds() {
    let p = proj("crate", &[("crates.py", CRATE)]);
    let f = p.at("crates.py");
    let l = kit::list(&f, &p.env).unwrap().0;
    assert_eq!((l.len(), &l[0].name[..], &l[0].class[..], l[0].line), (1, "crate", "prop", 5));
    assert_eq!(l[0].params, [("seed".to_string(), Json::Num(1.0)), ("w".into(), Json::Num(0.6))]);
    assert_eq!(l[0].variants, [("crate-big".to_string(), Json::obj([("w", 1.0.into())]))]);

    let j = kit::check(&f, None, &p.env).unwrap();
    assert_eq!(j.get("ok"), Some(&Json::Bool(true)), "{}", j.pretty());
    let a = j.get("assets").unwrap().arr();
    assert_eq!(a.len(), 2);
    let body = a[1].get("nodes").unwrap().get("body").unwrap();
    assert_eq!(body.get("size").unwrap().dump(), "[1,1,1]");
    assert_eq!(body.get("health").unwrap().get("ok"), Some(&Json::Bool(true)), "{}", body.pretty());

    p.log.lock().unwrap().clear();
    let d = kit::build(&f, "crate", &[("w".into(), 0.5.into())], &p.env).unwrap();
    assert_eq!(d.built.files.iter().map(|f| &f.0[..]).collect::<Vec<_>>(), ["crate.glb"]);
    assert_eq!(&d.built.files[0].1[..4], b"glTF");
    assert!(d.read.len() == 1 && d.read[0].0.ends_with("crates.py"), "{:?}", d.read);
    assert_eq!(p.log.lock().unwrap().iter().filter(|l| l.contains("tracing oak 0.6")).count(), 1);
    let again = kit::build(&f, "crate", &[("w".into(), 0.5.into())], &p.env).unwrap();
    assert!(again.built.files == d.built.files, "the same input must give the same bytes");
    assert_eq!(kit::build(&f, "crate-big", &[], &p.env).unwrap().built.files[0].0, "crate-big.glb");
}

#[test]
fn errors_name_the_line_of_the_user() {
    let p = proj("errors", &[("lib/parts.py", "import kiln as k\ndef leg(r):\n    return k.box((r, r)) if r else k.bevel(3, 1)\n")]);
    let asset = |body: &str| format!("@k.asset('a')\ndef a(n=1):\n    {body}\n");
    let mut bad = String::new();
    for (body, want) in [
        ("x = 1 +".to_string(), "bad.py:3: SyntaxError"),
        (asset("return k.bevl(1)"), "bad.py:5: AttributeError: module 'kiln' has no attribute 'bevl'"),
        (asset("return k.bevel(k.box(1), -1)"), "bad.py:5: "),
        (asset("return k.box((1, 2, 3, 4))"), "bad.py:5: "),
        (asset("return k.sphere(0)"), "bad.py:5: "),
        (asset("return k.load('x.glb')"), "bad.py:5: FileNotFoundError: cannot read "),
        (asset("return k.mesh([(0,0,0)], [(0, 1, 2)])"), "bad.py:5: face 0 uses point 1, but there are 1"),
        (asset("return k.mesh([(0,0,float('nan'))], [])"), "bad.py:5: point 0 is not finite"),
        (asset("return k.Part(k.box(1), mat=k.fbm(k.P))"), "bad.py:5: mat must be a k.Mat"),
        (asset("return k.Part(k.box(1), mat=k.Mat(rough=k.attr('wer')))"), "bad.py:5: material  reads k.attr('wer')"),
        (asset("return k.Mat(rough=k.P)"), "bad.py:5: rough must be a single value, got a vec3"),
        (asset("return k.P if k.P.x > 0 else None"), "bad.py:5: a field has a value per point"),
        (asset("return k.UV + k.P"), "bad.py:5: cannot combine a vec2 with a vec3"),
        (asset("return np.linalg.svd(k.P)"), "bad.py:5: np.svd does not work on fields"),
        (asset("return k.solid(k.P.x - 9, ((0,0,0),(1,1,1)), 0)"), "bad.py:5: voxel must be above 0"),
        (asset("return k.solid(k.sd_sphere(k.P, 1), ((-2,-2,-2),(2,2,2)), 1e-7)"), "bad.py:5: "),
        (asset("return k.image('no.png')"), "bad.py:5: FileNotFoundError: cannot read "),
        (asset("return k.hex('#12')"), "bad.py:5: '#12' is not a colour"),
        (asset("return 3"), "bad.py:4: 'a' is int; an asset returns a k.Part"),
        (asset("return {'b': None}"), "bad.py:4: asset 'a' has no geometry"),
        (asset("return {'b': k.Part(k.box(1), parent='bodi'), 'body': None}"), "bad.py:4: node 'b' has the parent 'bodi'"),
        (asset("k.check(n > 1, 'n is small')"), "bad.py:5: check failed: n is small"),
        (asset("open('x.txt', 'w')"), "bad.py:5: "),
        ("@k.asset('a', trs=3)\ndef a(): pass".into(), "bad.py:3: "),
        ("@k.asset('a', cls='hero')\ndef a(): pass".into(), "bad.py:3: "),
        ("@k.asset('a')\ndef a(): pass\n@k.asset('a')\ndef b(): pass".into(), "bad.py:5: two assets are called 'a'"),
    ] {
        let e = p.fails(&body);
        if !e.starts_with(want) { bad += &format!("{body}\nwant {want}\ngot  {e}\n"); }
    }
    assert!(bad.is_empty(), "\n{bad}");
    // an own library: its line first, then the call
    let e = p.fails("import parts\n@k.asset('a')\ndef a():\n    return parts.leg(0)\n");
    assert!(e.starts_with("lib/parts.py:3: expected a Mesh, not int") && e.contains("called from bad.py:6 in a"), "{e}");
    let e = kit::build(&p.at("bad.py"), "b", &[], &p.env).err().unwrap().0;
    assert!(e.contains("no asset 'b'"), "{e}");
    let e = kit::build(&p.at("bad.py"), "a", &[("q".into(), 1.0.into())], &p.env).err().unwrap().0;
    assert!(e.contains("bad.py:5: asset 'a' has no parameter 'q'"), "{e}");
}

#[test]
fn reads_are_recorded_and_writes_stay_in_the_output_folder() {
    let p = proj("files", &[("data/n.json", "{\"w\": 0.5}"), ("lib/deep/tool.py", "import kiln as k\nW = 2\n"), ("lib/deep/__init__.py", ""), ("a/near.py", "X = 1"), ("a/s.py",
        "import json, kiln as k\nfrom deep import tool\nimport near\nw = json.load(open('data/n.json'))['w']\nwith open('build/note.txt', 'w') as f: f.write('hi')\n@k.asset\ndef thing(): return k.box(w)\n")]);
    let d = kit::build(&p.at("a/s.py"), "thing", &[], &p.env).unwrap();
    let mut got: Vec<String> = d.read.iter().map(|f| f.0.strip_prefix(&p.dir).unwrap().display().to_string().replace('\\', "/")).collect();
    got.sort();
    // with the places that were looked at first: a file appearing there changes the result
    assert_eq!(got, ["a/data/n.json", "a/deep.py", "a/deep/__init__.py", "a/near.py", "a/s.py", "data/n.json", "lib/deep/__init__.py", "lib/deep/tool.py"]);
    assert_eq!(std::fs::read_to_string(p.at("build/note.txt")).unwrap(), "hi");
    assert!(d.built.report.get("warnings").unwrap().dump().contains("no material"), "{}", d.built.report.dump());
    for bad in ["open('x.txt', 'w')", "open('build/../x.txt', 'w')", "open('C:/kiln-kit-x.txt', 'w')"] { let e = p.eval(bad); assert!(e.contains("eval:1: "), "{bad}: {e}"); }
    assert!(!p.at("x.txt").exists());
}

#[test]
fn fields_follow_numpy() {
    let p = proj("fields", &[]);
    // the same formula on a field and on arrays
    let mut bad = String::new();
    for f in ["np.cbrt(P) + np.trunc(P * 3) + np.fmod(P * 5, .7)", "np.log1p(P * .5) + np.expm1(P)", "np.sinh(P * .001) * 1000 + np.cosh(P)", "np.sin(P.x) * 2 + P.y ** 2 - P.z / 3", "np.clip(P[:, 0], -.2, .3) % .25", "np.where((P[:, 0] > 0) & ~(P[:, 1] > .1), P[:, 2], -1)", "np.maximum.reduce([P[:, 0], P[:, 1], P[:, 2]])", "np.linalg.norm(P, axis=-1)", "(P @ np.array([[1, 2, 0], [0, 1, 0], [3, 0, 1.]]))[:, 1]",
        "np.interp(P[:, 0], [-1, 0, 1], [3, 0, 5])", "np.arccos(np.clip(P[:, 0], -1, 1)) + np.arcsin(np.clip(P[:, 1], -1, 1)) + np.tan(P[:, 2])", "np.hypot(P[:, 0], P[:, 1]) // .3", "np.cross(P, (0, 1, 2))", "np.tanh(P) + abs(P[:, 1:2])", "np.stack([P[:, 1], P[:, 0]], axis=-1) * [1, 2]", "1 / (2 + P[:, 0]) - np.exp(-P[:, 1])", "np.sum(P * P, axis=1)"] {
        let f = f.replace("P.x", "P[:, 0]").replace("P.y", "P[:, 1]").replace("P.z", "P[:, 2]");
        let code = format!("Q = np.random.default_rng(1).uniform(-1, 1, (500, 3))\nh = lambda P: {f}\nfloat(np.abs(h(k.P).at(Q) - h(Q)).max())");
        let r = p.eval(&code);
        if !r.parse::<f64>().is_ok_and(|d| d < 2e-5) { bad += &format!("{f}: {r}\n"); }
    }
    assert!(bad.is_empty(), "\n{bad}");
    assert_eq!(p.eval("k.P.at((1, 2, 3)).tolist(), k.P.zyx.at((1, 2, 3)).tolist(), float((k.P.xy).at([(1, 2, 3)])[0, 1])"), "([1.0, 2.0, 3.0], [3.0, 2.0, 1.0], 2.0)");
    assert_eq!(p.eval("(k.N.z * k.attr('w')).at(np.zeros((2, 3)), N=np.ones((2, 3)), w=[3, 4]).tolist()"), "[3.0, 4.0]");
    assert_eq!(p.eval("[round(float(x), 4) for x in k.ramp(k.P.x, [(0, '#000'), (1, '#fff')]).at((.25, 0, 0))]"), "[0.25, 0.25, 0.25]");
    assert_eq!(p.eval("im = np.zeros((2, 2)); im[0, 1] = 1\nk.image(im, k.P.xy).at([(.75, .75, 0), (.25, .25, 0)]).tolist()"), "[1.0, 0.0]");
    assert_eq!(p.eval("x, y, z = k.P; n = k.noise(k.P * 3, seed=4, period=3); a = n.at(np.full((1, 3), .3)); b = n.at(np.full((1, 3), 1.3)); bool(abs(a - b).max() < 1e-5)"), "True");
    assert!(p.eval("k.ao(.1).at((0, 0, 0))").starts_with("error: eval:1: the field reads k.ao"));
    assert!(p.eval("k.attr('w').at((0, 0, 0))").contains("pass it as w=values"));
    // every name of the table exists in the module
    assert_eq!(p.eval(&format!("[n for n in '''{}'''.split() if not hasattr(k, n)]", kit::docs("").lines().filter_map(|l| l.strip_prefix("k.")).flat_map(|l| if l.contains("the same as np") { l.replace("k.", "").split("  ").next().unwrap().to_string() } else { l.split(['(', ' ']).next().unwrap().to_string() }.split(' ').map(String::from).collect::<Vec<_>>()).collect::<Vec<_>>().join(" "))), "[]");
}

#[test]
fn meshes() {
    let p = proj("meshes", &[]);
    let mut bad = String::new();
    for (code, want) in [
        ("m = k.box((1, 2, 3)); m.volume, m.area, m.bounds.tolist(), m.f.shape", "(6.0, 22.0, [[-0.5, -1.0, -1.5], [0.5, 1.0, 1.5]], (12, 3))"),
        // arrays are live
        ("m = k.box(1); m.v[:, 2] += 1; m.bounds[:, 2].tolist()", "[0.5, 1.5]"),
        ("m = k.box(1); m['w'] = np.zeros(8); m['w'][3] = 5; float(m.copy()['w'].max())", "5.0"),
        ("m = k.box(1); m['h'] = k.P.z; sorted(set(m['h'].tolist()))", "[-0.5, 0.5]"),
        ("m = k.box(1) + k.box(1).at((3, 0, 0)); len(m.split()), m.health()['components'], round(m.volume, 5)", "(2, 2, 2.0)"),
        ("sum([k.box(1).at((i * 2, 0, 0)) for i in range(3)]).f.shape", "(36, 3)"),
        ("m = k.box(1).at((1, 0, 0), rot=(0, 0, 90), scale=(2, 1, 1)); np.round(m.bounds, 5).tolist()", "[[0.5, -1.0, -0.5], [1.5, 1.0, 0.5]]"),
        ("round(k.box(1).at((1, 0, 0)).mirror('x').volume, 5), k.box(1).xform(np.diag([1, 1, -2.])).volume", "(1.0, 2.0)"),
        // a cube subdivided on its quads: 6 * 4^2 quads, symmetric
        ("m = k.box(1).subdivide(2); m.f.shape[0], m.health()['ok'], bool(np.allclose(m.v.mean(0), 0, atol=1e-6))", "(192, True, True)"),
        ("m = k.box(1).subdivide(2, crease=30); round(m.volume, 4)", "1.0"),
        ("m = k.box(1); m['mat'] = np.arange(12) // 2; s = m.subdivide(2); c = s.centers; t = s['mat'] == 4; bool((c[t, 0] < -.2).all()), int(t.sum())", "(True, 32)"),
        ("m = k.box(1).cut(((0, 0, .25), (0, 0, 1))); round(m.volume, 5), m.health()['ok']", "(0.75, True)"),
        ("m = k.box(1).cut(((0, 0, 0), (1, 1, 1))); round(m.volume, 5), m.health()['ok']", "(0.5, True)"),
        ("m = k.box(1).cut(((0, 0, .5), (0, 0, 1))); m.volume", "1.0"),
        ("m = k.box(1).cut(((0, 0, -.5), (0, 0, 1))); len(m.f)", "0"),
        ("m = k.box(2) + k.box(1).at((0, 0, 1.5)); c = m.cut(((0, 0, 1), (0, 0, 1))); round(c.volume, 4), len(k.box(1).cut(((0, 0, 0), (0, 0, 1)), cap=False).f)", "(8.0, 14)"),
        ("m = (k.box(4) + k.box(2).xform(np.diag([1, 1, 1.])).at(scale=(1, 1, -1))); m = k.mesh(m.v[8:], m.f[12:, ::-1] - 8) + k.box(4); c = m.cut(((0, 0, 0), (0, 0, 1))); round(c.volume, 4), c.health()['open_edges']", "(28.0, 0)"),
        ("m = k.box(1); s = m.pick(m.fn[:, 2] < .5).shell(.1); s.health()['open_edges'], round(m.delete([0, 1]).area, 4)", "(0, 5.0)"),
        ("m = k.box(1).bevel(.1, 2); m.health()['ok'], m.volume < 1", "(True, True)"),
        ("m = (k.box(1) + k.box(1).at((.5, .5, .5))).remesh(.05, sharp=True); m.health()['ok'], abs(m.volume - 1.875) < .02", "(True, True)"),
        ("m = k.box(1).subdivide(3); d = m.decimate(100); len(d.f) <= 100, len(k.hull(m).v) <= len(m.v)", "(True, True)"),
        ("m = k.box(1).unwrap(); u = m['uv']; u.shape, bool((u >= 0).all() and (u <= 1).all())", "((36, 2), True)"),
        ("m = k.box(2).displace(k.P.x * 0 + .1); round(float(np.abs(m.v).max()), 4), k.box(1).flat()['normal'].shape", "(1.0577, (36, 3))"),
        ("m = k.mesh([(0,0,0),(1,0,0),(1,1,0),(0,1,0),(2,0,0)], [(0,1,2,3), (1,4,2)], uv=[(0,0),(1,0),(1,1),(0,1),(0,0),(1,0),(0,1)], tag=[7, 8]); m['uv'].shape, m['tag'].tolist()", "((9, 2), [7.0, 7.0, 8.0])"),
        ("m = k.mesh([(0,0,0),(1,0,0),(0,1,0)], np.array([[0, 1, 2, -1]])); m.f.tolist(), m.n.tolist()[0]", "([[0, 1, 2]], [0.0, 0.0, 1.0])"),
        ("a = k.box(1); b = k.box(1); a.mat = k.Mat(name='x'); b.mat = k.Mat(name='y'); (a + b + a).mat", "[<Mat x>, <Mat y>]"),
        ("k.box(1).twist", "error: eval:1: AttributeError: 'Mesh' object has no attribute 'twist'"),
        ("k.box(1).f[0, 0] = 3", "error: eval:1: "),
        ("k.box(1).v.nope", "error: eval:1: "),
        ("m = k.box(1); len(m.pick(k.N.z > .9).f), len(m.delete((k.P.x > .4) | (k.P.z < -.4)).f)", "(2, 8)"),
        ("k.box((1, 0, 1))", "error: eval:1: box: every side must be above 0, got (1, 0, 1)"),
        ("k.box(1).pick([99])", "error: eval:1: IndexError: face 99 of a mesh with 12 triangles"),
        ("k.ico(1)['uv']", "error: eval:1: KeyError: "),
        ("m = k.box(1)\nm.v = np.zeros((3, 3))", "error: eval:2: the mesh has 8 points, got 3"),
    ] { let r = p.eval(code); if !(if want.starts_with("error") { r.starts_with(want) } else { r == want }) { bad += &format!("{code}\nwant {want}\ngot  {r}\n"); } }
    assert!(bad.is_empty(), "\n{bad}");
}

#[test]
fn queries_and_solids() {
    let p = proj("solids", &[]);
    let mut bad = String::new();
    for (code, want) in [
        ("q = k.query(k.box(2)); t, f, x = q.hit([(0, 0, 5), (9, 9, 9)], (0, 0, -1)); t.tolist(), int(f[1]), x[0].tolist()", "([4.0, inf], -1, [0.0, 0.0, 1.0])"),
        ("q = k.query(k.box(2)); q.inside([(0, 0, 0), (2, 0, 0)]).tolist(), bool(q.blocked((0, 0, 5), (0, 0, -1), 3)), float(q.nearest((0, 0, 3))[0])", "([True, False], False, 2.0)"),
        ("p, n, f = k.scatter(k.box(2), 200, seed=3); p2 = k.scatter(k.box(2), 200, seed=3)[0]; p.shape, bool((p == p2).all()), bool(np.allclose(np.abs(p).max(1), 1))", "((200, 3), True, True)"),
        ("p = k.scatter(k.box(2), 100, mask=k.P.z > 0, gap=.1)[0]; d = np.linalg.norm(p[:, None] - p[None], axis=-1) + np.eye(100); len(p), bool(p[:, 2].min() > 0), bool(d.min() >= .0999)", "(100, True, True)"),
        ("p, n, f = k.scatter(k.box(2), 300, mask=k.N.z > .5); round(float(p[:, 2].min()), 5), n.min(0).tolist()", "(1.0, [0.0, 0.0, 1.0])"),
        ("len(k.scatter(k.box(2), density=10)[0])", "240"),
        ("m = k.solid(k.sd_sphere(k.P, 1), ((-1.5,) * 3, (1.5,) * 3), .1); m.health()['ok'], abs(m.volume - 4.18879) < .05", "(True, True)"),
        ("m = k.solid(k.cut(k.sd_box(k.P, (1, 1, 1)), k.sd_cyl(k.P, .5, 2)), ((-1.2,) * 3, (1.2,) * 3), .08); m.health()['ok'], abs(m.volume - (8 - 1.5708)) < .05", "(True, True)"),
        ("float(k.sd_path(k.P, [(0, 0, 0), (1, 0, 0), (1, 1, 0)], [.1, .1, .3]).at((1, 2, 0)))", "0.699999988079071"),
        ("k.bend(k.P, 90).at((0, 0, 0)).tolist(), np.round(k.bend(k.P, 90).at((2 / np.pi, 0, 2 / np.pi)), 4).tolist()", "([0.0, 0.0, 0.0], [1.0, 0.0, 0.0])"),
        ("np.allclose(k.repeat(k.P, (1, 0, 2)).at((3.2, 5, 1.9)), (.2, 5, -.1)), k.mirror(k.P).at((-1, 2, 3)).tolist(), k.twist(k.P, 10).at((1, 0, 0)).tolist()", "(True, [1.0, 2.0, 3.0], [1.0, 0.0, 0.0])"),
        ("float(k.union(k.P.x, k.P.y, .1).at((0, 0, 0))) < 0, float(k.both(k.P.x, k.P.y).at((1, 2, 0)))", "(True, 2.0)"),
        ("k.union(k.box(1), k.P.x)", "error: eval:1: a is a Mesh; solids are fields"),
        ("k.solid(k.N.x, ((0, 0, 0), (1, 1, 1)), .1)", "error: eval:1: a solid can only depend on k.P, this one reads k.N"),
        ("k.solid(k.P.x + 9, ((0, 0, 0), (1, 1, 1)), .1)", "error: eval:1: mesh_field: no surface"),
        ("k.query(k.box(1)).hit((0, 0, 0), (0, 0, np.nan))", "error: eval:1: d is not finite in row 0"),
        ("k.scatter(k.box(1))", "error: eval:1: k.scatter needs either n or density"),
    ] { let r = p.eval(code); if !(if want.starts_with("error") { r.starts_with(want) } else { r == want }) { bad += &format!("{code}\nwant {want}\ngot  {r}\n"); } }
    assert!(bad.is_empty(), "\n{bad}");
}

/// Every function of the table with arguments that make no sense: an exception is fine, a panic fails the test.
#[test]
fn no_call_panics() {
    let p = proj("garbage", &[]);
    let of = |how: &str| kit::docs("").lines().filter_map(|l| l.strip_prefix(how)).filter(|l| !l.contains("the same as np")).map(|l| l.split(['(', ' ']).next().unwrap().to_string()).collect::<Vec<_>>().join(" ");
    let code = format!("import random
R = random.Random(5)
none = k.mesh(np.zeros((0, 3)), [])
odd = k.mesh([(0,0,0),(1,0,0),(1,0,0),(0,0,0)], [(0,1,2),(0,0,1),(0,1,3),(0,2,1),(3,3,3)], uv=np.zeros((4, 2)), mat=[0,1,2,3,4])
ico = k.box(1).subdivide(1)
pool = [None, True, 0, -1, 1, 2, .3, -.5, 1e-30, 1e30, float('nan'), float('inf'), 'x', '', '#fff', 'mesh', [], (0, 0, 0), (0, 0, 1), [1, 2], (1, 2, 3, 4), [[0, 0, 0]], [(0, 0, 0), (1, 1, 1)], [(0, '#000'), (1, '#fff')], {{}}, {{'a': 1}},
    np.zeros((0, 3)), np.zeros((5, 3)), np.full((2, 3), np.nan), np.eye(4), np.arange(12), np.ones((2, 2), np.uint8), k.P, k.P.x, k.UV, k.ao(.1), k.attr('w'), none, odd, ico, k.box(1), k.Mat(), k.Part(None), k.query(none), k.query(ico), abs]
ran = failed = 0
def go(f):
    global ran, failed
    for _ in range(150):
        a = [R.choice(pool) for _ in range(R.randint(0, 5))]
        ran += 1
        try: f(*a)
        except Exception: failed += 1
for n in '{}'.split():
    if n not in ('P', 'N', 'UV', 'profile', 'log', 'warn'): go(getattr(k, n))
for m in (none, odd, ico):
    for n in '{} v f n fn centers area volume bounds mat'.split():
        if n in ('mesh', 'join'): continue
        try: f = getattr(m, n)
        except Exception: continue
        if callable(f): go(f)
for q in (k.query(none), k.query(odd)):
    for n in '{}'.split(): go(getattr(q, n))
for f in (k.P, k.P.x, k.attr('w')): go(f.at)
for n in '{}'.split():
    for f in (k.P, k.P.x): go(lambda *a: getattr(np, n)(f, *a))
ran, failed > ran / 3, ran > failed", of("k."), of("k."), of("q."), kit::docs("").lines().find(|l| l.contains("the same as np")).unwrap().split("  ").next().unwrap().replace("k.", "").replace(" pi", ""));
    let r = p.eval(&code);
    assert!(r.ends_with(", True, True)"), "{r}");
}

#[test]
fn snippets_docs_and_cancel() {
    let p = proj("repl", &[]);
    let mut r = Repl::new(&p.env);
    assert_eq!(r.eval("import math\nw = 3\ndef f(x):\n    return x * w\n").unwrap(), "");
    assert_eq!(r.eval("print('hi'); f(math.floor(2.5))").unwrap(), "hi\n6");
    assert_eq!(r.eval("[1,\n 2,\n]  # done").unwrap(), "[1, 2]");
    assert_eq!(r.eval("'a;b'").unwrap(), "'a;b'");
    assert!(r.eval("x = 1\ny = f(2) + z").unwrap_err().0.starts_with("eval:2: NameError"), "the line of the snippet");
    assert!(r.eval("f(").unwrap_err().0.contains("SyntaxError"));
    assert_eq!(r.eval("w").unwrap(), "3");
    assert_eq!(p.eval("type(k.profile).__name__, k.profile['classes']['prop']['tris']"), "('dict', 600)");

    let all = kit::docs("");
    assert!(all.contains("k.bevel(mesh, width, segments=2, angle=30)  rounds") && all.contains("k.box(size=(1, 1, 1))  box of the given side lengths"), "{all}");
    let some = kit::docs("bevel");
    assert!(some.lines().count() < 6 && some.contains("k.bevel("), "{some}");
    assert!(kit::docs("bevvel").contains("bevel"), "{}", kit::docs("bevvel"));

    p.env.cancel.store(true, Ordering::Relaxed);
    assert!(p.eval("k.box(1)").ends_with("cancelled"), "{}", p.eval("k.box(1)"));
}

#[test]
fn answers_that_differed_from_cpython_and_numpy() {
    let p = proj("cpython", &[]);
    for (code, want) in [
        ("import numpy as np\nacc = [0., 0.]\nfor i in range(2): acc += np.array([1., 2.])\nacc.tolist()", "[2.0, 4.0]"),
        ("class K:\n    def __hash__(s): return 1\n    def __eq__(s, o): d.clear(); return False\nd = {}\nd[K()] = 1\nd[K()] = 2\nlen(d)", "1"),
        ("l = [1, 2, 3]\ndef g():\n    l.clear()\n    yield 6\nl[1:2] = g()\nl", "[6]"),
        ("import json, numpy as np\njson.dumps({'h': np.linspace(0, 1, 3).max()})", "'{\"h\": 1.0}'"),
        ("'%.2d|%-6.3d|%.3d' % (100000.0, 7, -5)", "'100000|007   |-005'"),
        ("import numpy as np\nrepr(np.array([123456789.5, 0.001]))", "'array([1.2345679e+08, 1.0000000e-03])'"),
    ] { assert_eq!(p.eval(code), want, "{code}"); }
    for (code, want) in [
        ("class A:\n    def __bool__(s): return 3\nif A(): pass", "__bool__ should return bool"),
        ("class I:\n    def __index__(s): l.clear(); return 1\nl = [1, 2]\nl[I()]", "IndexError"),
        ("import numpy as np\nnp.array([[1, 2], [3, 4]]).ravel('F')", "order='C' only"),
    ] { let got = p.eval(code); assert!(got.contains(want), "{code}: {got}"); }
    for word in ["color", "vertex_ao", "node_tris", "lod_cap_kb"] { assert!(!kit::docs(word).starts_with("nothing"), "{word}"); }
    // an ik clip is sampled at its own keys and has to close like any other
    let e = p.fails("r = k.Rig({'a': ((0,0,1),(0,0,.5),None), 'sh': ((0,0,.5),(0,0,0),'a')})\nr.clip('b', 1, lambda u: {'ik': {'sh': ((.1, -.5*u, .2), (.1, -5, .5))}})\n@k.asset('x')\ndef x(): return k.box(1)\n");
    assert!(e.contains("does not loop"), "{e}");
}

#[test]
fn normals_follow_a_displaced_mesh_and_can_be_hardened() {
    let p = proj("normals", &[]);
    for (code, want) in [
        // one normal a point stays one a point, and turns with the surface
        ("m = k.sphere(1); m['normal'] = m.n; d = m.displace(k.P * (0, 0, 2)); d['normal'].shape == d.v.shape, bool(np.abs(d['normal'] - d.n).max() < 1e-3)", "(True, True)"),
        ("m = k.sphere(1); m['normal'] = m.n; m.smooth(2)['normal'].shape == m.v.shape", "True"),
        ("'normal' in k.box(1).flat().displace(.1).attrs", "False"),
        ("m = k.box(1).bevel(.05, 2); s = m.smooth_shaded(180, 'side'); f = np.abs(m.fn); big = (f.max(1) > .9999); n = np.abs(s['normal'].reshape(-1, 3, 3)[big]).max(2); int(big.sum()), bool(n.min() > .9999)", "(12, True)"),
        ("k.box(1).smooth_shaded(180, weight='area')", "error"),
    ] { let got = p.eval(code); assert!(if want == "error" { got.contains("'both', 'angle' or 'side'") } else { got == want }, "{code}: {got}"); }
}
