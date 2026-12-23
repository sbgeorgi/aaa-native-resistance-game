//! Cases that were wrong once.

fn env() -> kit::Env {
    let dir = std::env::temp_dir().join(format!("kiln-kit-defects-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    kit::Env::new(pipe::Profile::from_json(&base::Json::obj([]), &dir).unwrap())
}
fn holds(env: &kit::Env, code: &str) {
    let code = format!("import kiln as k\nimport numpy as np\n{code}");
    assert_eq!(kit::eval(&code, env).map_err(|e| e.0), Ok("True".into()), "{code}");
}
fn fails(env: &kit::Env, code: &str, with: &str) {
    let e = kit::eval(&format!("import kiln as k\n{code}"), env).expect_err(code).0;
    assert!(e.contains(":2: ") && e.contains(with), "{code}: {e}");
}

#[test]
fn bad_numbers_and_sizes_are_errors_at_the_users_line() {
    let e = env();
    fails(&e, "k.Mat(rough=float('nan'))", "rough must be finite");
    fails(&e, "k.noise(float('inf'))", "p must be finite");
    fails(&e, "k.box(1).at(scale=(1, float('nan'), 1)) + k.mat_stone(worn=float('nan'))", "finite");
    fails(&e, "k.horn(curl=10**12)", "curl and twist");
    fails(&e, "k.horn(n=10**12)", "n from 0 to 4096");
    fails(&e, "k.lids(n=10**12)", "n must be 2 to 1024");
}

#[test]
fn field_floor_division_is_numpys() {
    holds(&env(), "x = np.array([.5, 3.5, -.5], np.float32)\nbool(np.all((k.P.x // .1).at(np.stack([x, x, x], 1)) == x // np.float32(.1)))");
}

#[test]
fn a_held_array_stays_live_after_the_property_is_assigned() {
    let e = env();
    holds(&e, "m = k.box(1)\nv = m.v\nm.v = v * 2\nv *= 2\nabs(m.volume - 64) < 1e-3");
    holds(&e, "m = k.box(1)\nm['w'] = np.zeros(len(m.v))\nw = m['w']\nm['w'] = np.ones(len(m.v))\nw[0] = 5\nbool(m['w'][0] == 5 and m['w'][1] == 1 and 'w' in m.attrs)");
}

#[test]
fn library_shapes_have_no_slivers_and_face_outwards() {
    let e = env();
    let z = "def z(m):\n    c = np.cross(m.v[m.f[:, 1]] - m.v[m.f[:, 0]], m.v[m.f[:, 2]] - m.v[m.f[:, 0]])\n    return int(np.sum(np.sqrt(np.sum(c * c, 1)) <= 1e-9 * np.ptp(m.v, 0).max() ** 2))\n";
    let outline = "O = [(-1,-1),(0,-1),(1,-1),(1,0),(1,1),(0,1),(-1,1),(-1,0)]\n";
    for shape in ["k.prism(O, 1)", "k.sweep(O, [(0,0,0),(0,0,1)])", "k.plank(.01, wear=0)", "k.plank((.02, 3, .5))", "k.lathe([(0,0),(.3,0),(.3,0),(.3,.5),(0,.5),(0,.5)])",
        "k.loft([[(x, y, h) for x, y in O] for h in (1, 0)])"] {
        holds(&e, &format!("{z}{outline}m = {shape}\nbool(z(m) == 0 and m.volume > 0)"));
    }
}

#[test]
fn every_documented_method_signature_is_the_bound_one() {
    let e = env();
    let rig = "k.Rig({'a': ((0,0,0), (0,0,1))})";
    let mut n = 0;
    for line in kit::docs("").lines() {
        let Some(rest) = line.strip_prefix("r.") else { continue };
        let sig = rest.split("  ").next().unwrap();
        let name = sig.split('(').next().unwrap();
        fails(&e, &format!("{rig}.{name}(nonsense=1)"), &format!("signature: {sig}"));
        n += 1;
    }
    assert!(n > 10, "{n}");
    assert!(kit::docs("").contains("q.hit(o, d, far=1e30)"));
    holds(&e, "abs(k.cut(mesh=k.box(1), plane=((0,0,.5), (0,0,1))).volume - .5) < 1e-5 or abs(k.mirror(mesh=k.box(1)).volume - 1) < 1e-5");
}

#[test]
fn text_has_every_letter_it_promises() {
    let e = env();
    for l in ["ABCDEFGHIJKLM", "NOPQRSTUVWXYZ", "0123456789", "-+.,:!?'\\\"/()=_*#&"] { holds(&e, &format!("k.text(\"{l}\").health()['tris'] > 0")); }
    holds(&e, "len(k.text('Q').f) > len(k.text('O').f)");
}

#[test]
fn pieces_pushed_into_each_other_are_healthy() {
    holds(&env(), "h = (k.box(1) + k.box(1).at((.5, .3, .2))).health()\nh['ok'] and h['overlaps'] > 4 and h['self_intersections'] == 0");
}

#[test]
fn rig_angles_turn_about_the_axes_the_docs_name() {
    // yaw +z, pitch +x (the front dips), roll +y (the top goes to +x), 'at' in the turned frame of the parent, ik brings the tip to the target
    holds(&env(), "r = k.Rig({'root': ((0,0,0), (0,0,.5)), 'gun': ((0,0,.5), (0,-1,.5), 'root'), 'mast': ((0,0,.5), (0,0,1.5), 'root'), 'up': ((1,0,0), (1.1,0,.5), 'root'), 'low': ((1.1,0,.5), (1,0,1), 'up')})
def tip(bone, f):
    r.clip('c', 1, lambda u: f)
    return np.array(r.pose('c', 0)[bone]['tail'])
near = lambda a, b: bool(np.abs(a - np.array(b)).max() < 1e-3)
near(tip('gun', {'gun': (90, 0, 0)}), (1, 0, .5)) and near(tip('gun', {'gun': (0, 90, 0)}), (0, 0, -.5)) and near(tip('mast', {'mast': (0, 0, 90)}), (1, 0, .5)) and near(tip('gun', {'root': (90, 0, 0), 'gun': {'at': (0, -.2, 0)}}), (1.2, 0, .5)) and near(tip('low', {'ik': {'low': ((1.3, 0, .8), (3, 0, .5))}}), (1.3, 0, .8)) and near(tip('gun', {'look': {'gun': (0, 5, .5)}}), (0, 1, .5))");
}
