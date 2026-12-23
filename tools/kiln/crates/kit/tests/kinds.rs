//! Asset kinds, the checks `check` shares with `run`, and what a new user got wrong.

use base::Json;
use std::path::PathBuf;

fn project(name: &str, script: &str) -> (kit::Env, PathBuf) {
    let dir = std::env::temp_dir().join(format!("kiln-kit-kinds-{}-{name}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let file = dir.join("a.py");
    std::fs::write(&file, format!("import kiln as k\nimport numpy as np\n{script}")).unwrap();
    (kit::Env::new(pipe::Profile::from_json(&Json::obj([]), &dir).unwrap()), file)
}
fn truth(code: &str) {
    let (env, _) = project("eval", "");
    assert_eq!(kit::eval(&format!("import kiln as k\nimport numpy as np\n{code}"), &env).map_err(|e| e.0), Ok("True".into()), "{code}");
}

#[test]
fn sprite_writes_one_png_and_collision_writes_hulls() {
    let (env, file) = project("kinds", "def body():\n    return {'a': k.Part(k.torus(.4, .1), mat=k.Mat(base=(.8, .2, .1), to='constant'))}\n@k.asset('icon', kind='sprite', px=64)\ndef icon():\n    return body()\n@k.asset('col', kind='collision', collision=16)\ndef col():\n    return body()\n");
    let icon = kit::build(&file, "icon", &[], &env).unwrap().built;
    assert_eq!(icon.files.iter().map(|f| &f.0[..]).collect::<Vec<_>>(), ["icon.png"]);
    let p = img::png_decode(&icon.files[0].1).unwrap();
    assert_eq!((p.w, p.h), (64, 64));
    let col = kit::build(&file, "col", &[], &env).unwrap().built;
    assert_eq!(col.files.iter().map(|f| &f.0[..]).collect::<Vec<_>>(), ["col.glb"]);
    let s = gltf::read(&col.files[0].1).unwrap();
    assert!(s.images.is_empty() && s.meshes.len() == 1);
    let m = &s.meshes[0].prims[0].mesh;
    assert!(m.pos.len() <= 64 && m.tri.len() <= 28, "{} points, {} triangles", m.pos.len(), m.tri.len());
}

#[test]
fn check_refuses_what_run_refuses() {
    let (env, file) = project("clash", "rig = k.Rig({'arm': ((0,0,0), (0,0,1))})\n@k.asset('r', rig=rig)\ndef r():\n    return {'arm': k.Part(k.box(1), mat=k.Mat())}\n");
    let run = kit::build(&file, "r", &[], &env).err().unwrap().0;
    let check = kit::check(&file, None, &env).unwrap();
    let said = check.get("assets").unwrap().arr()[0].get("error").and_then(Json::str).unwrap_or("").to_string();
    assert!(run.contains("has the name of a bone") && said.contains("has the name of a bone"), "{run} / {said}");
}

#[test]
fn a_loop_that_calls_nothing_hears_cancel() {
    let (env, _) = project("spin", "");
    let stop = env.cancel.clone();
    let t = std::thread::spawn(move || { std::thread::sleep(std::time::Duration::from_millis(100)); stop.store(true, std::sync::atomic::Ordering::Relaxed); std::time::Instant::now() });
    let e = kit::eval("while True: x = np.zeros(10) + 1", &env).err().unwrap().0;
    assert!(e.contains("cancelled") && t.join().unwrap().elapsed().as_secs() < 2, "{e}");
}

#[test]
fn unhealthy_says_why_and_polygons_have_no_slivers() {
    truth("'open edges' in k.mesh([(0,0,0), (1,0,0), (0,1,0)], [(0, 1, 2)]).health()['why']");
    // a square with a point in the middle of two sides, and an L: a fan from the first corner leaves empty or turned triangles
    for o in ["[(0,0),(1,0),(2,0),(2,1),(2,2),(0,2)]", "[(0,0),(2,0),(2,1),(1,1),(1,2),(0,2)]", "[(1,1),(1,2),(0,2),(0,0),(2,0),(2,1)]"] {
        truth(&format!("o = {o}\nm = k.mesh([(x, y, 0) for x, y in o], [list(range(len(o)))])\nc = np.cross(m.v[m.f[:, 1]] - m.v[m.f[:, 0]], m.v[m.f[:, 2]] - m.v[m.f[:, 0]])[:, 2]\nx, y = np.array(o, float).T\nbool(len(m.f) == len(o) - 2 and np.all(c > 1e-3) and abs(c.sum() - abs(np.sum(x * np.roll(y, -1) - y * np.roll(x, -1)))) < 1e-5)"));
    }
}

#[test]
fn layered_names_the_wrong_argument() {
    let (env, _) = project("layered", "");
    let e = kit::eval("import kiln as k\nk.layered(1, 1, k.P.x)", &env).err().unwrap().0;
    assert!(e.contains("low must be a material"), "{e}");
}

#[test]
fn wrap_uv_follows_a_cylinder_with_one_seam_at_the_back() {
    truth("a = np.radians(np.arange(-170, 171, 10.))\np = np.stack([np.sin(a), -np.cos(a), 0 * a], 1) * .5\nu = k.wrap_uv(.5, local=False).x.at(p)\nbool(np.allclose(u, a * .5, atol=1e-3))");
}

#[test]
fn documentation_is_found() {
    let d = |w: &str| kit::docs(w);
    for (word, say) in [("Part", "bone"), ("Part", "LODs leave the part out"), ("Part", "rest pose"), ("clip", "pitch about +x"), ("clip", "(target, pole)"), ("mesh", "m.n a normal per point"), ("asset", "atlas side"), ("asset", "next to the base"), ("load", "units of the file"), ("image_save", "starts at the project folder"), ("icon", "sprite"), ("wrap_uv", "seam")] {
        assert!(d(word).contains(say), "kiln docs {word} does not say {say:?}:\n{}", d(word));
    }
}

#[test]
fn smeared_uv_of_a_kept_low_are_unwrapped_anew_and_named() {
    let (mut env, file) = project("uv", "@k.asset('b')\ndef b():\n    return {'shell': k.Part(k.bevel(k.box(1), .05, 1), mat=k.Mat(), low='same'), 'plain': k.Part(k.box(1), mat=k.Mat(), low='same', at=(2,0,0))}\n");
    let log = std::sync::Arc::new(std::sync::Mutex::new(vec![]));
    let l = log.clone();
    env.log = std::sync::Arc::new(move |s| l.lock().unwrap().push(s.to_string()));
    let built = kit::build(&file, "b", &[], &env).unwrap().built;
    // the uv are the library's own: a line of the log, no warning on every ordinary prop
    let said: Vec<String> = log.lock().unwrap().iter().filter(|s| s.contains("own uv")).cloned().collect();
    assert!(said.len() == 1 && said[0].starts_with("shell: ") && said[0].contains("uv='fixed'"), "{said:?}");
    assert!(built.report.get("warnings").is_none_or(|w| w.arr().is_empty()), "{}", built.report.dump());
    assert_eq!(built.report.get("atlas").unwrap().get("overlaps").and_then(Json::num), Some(0.0));
}

#[test]
fn a_sprite_takes_a_look_of_the_project_and_a_clip_a_quaternion() {
    let (mut env, file) = project("look", "@k.asset('icon', kind='sprite', px=32, look='mine')\ndef icon():\n    return k.Part(k.box(1), mat=k.Mat(base=.5, to='constant'))\n");
    let dir = file.parent().unwrap();
    assert!(kit::build(&file, "icon", &[], &env).err().unwrap().0.contains("no look 'mine'"));
    env.profile = pipe::Profile::from_json(&Json::parse(r#"{"looks": {"mine": {"base": "studio", "exposure": 0.5}}}"#).unwrap(), dir).unwrap().into();
    assert_eq!(kit::build(&file, "icon", &[], &env).unwrap().built.files[0].0, "icon.png");
    truth("r = k.Rig({'a': ((0, 0, 0), (0, 0, 1))})\nr.clip('c', 1, lambda t: {'a': (0, 0, np.sin(.5), np.cos(.5))})\nr.clip('d', 1, lambda t: {'a': {'rot': (0, 0, 0, 1)}})\nTrue");
}

#[test]
fn a_colour_read_as_one_number_is_named() {
    let make = |read: &str| {
        let (env, file) = project("vec3", &format!("@k.asset('a')\ndef a():\n    m = k.box(1)\n    m['col'] = np.ones((len(m.v), 3))\n    return k.Part(m, mat=k.Mat(base={read}, to='vertex'), low='same')\n"));
        kit::build(&file, "a", &[], &env).unwrap().built.report.dump()
    };
    assert!(make("k.attr('col')").contains("k.attr('col', 3) reads them all"));
    assert!(!make("k.attr('col', 3)").contains("reads only"));
}

#[test]
fn an_output_folder_beside_the_project_is_made_and_written_to() {
    let (mut env, file) = project("beside", "");
    let dir = file.parent().unwrap().join("in");
    std::fs::create_dir_all(&dir).unwrap();
    std::fs::remove_dir_all(dir.join("../made")).ok();
    env.profile = pipe::Profile::from_json(&Json::parse(r#"{"out": "../made"}"#).unwrap(), &dir).unwrap().into();
    let run = |c: &str| kit::eval(&format!("import kiln as k\nimport numpy as np\n{c}"), &env).map_err(|e| e.0);
    run(&format!("with open('{}/../made/a.txt', 'w') as f: f.write('x')", dir.to_string_lossy().replace('\\', "/"))).unwrap();
    run("k.image_save('../made/b.png', np.zeros((2, 2, 3)))").unwrap();
    assert!(dir.join("../made/a.txt").is_file() && dir.join("../made/b.png").is_file());
    assert!(run("k.image_save('../made/../c.png', np.zeros((2, 2, 3)))").unwrap_err().contains("scripts write only inside"));
}
