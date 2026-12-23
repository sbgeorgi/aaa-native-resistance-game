//! Rigs, existing GLB files and images, from script to file and back.
use base::Json;
use kit::Env;
use pipe::Profile;
use std::path::PathBuf;

struct Proj { dir: PathBuf, env: Env }
impl Drop for Proj { fn drop(&mut self) { std::fs::remove_dir_all(&self.dir).ok(); } }
fn proj(name: &str) -> Proj {
    let dir = std::env::temp_dir().join(format!("kiln-kit-{}-{name}", std::process::id()));
    std::fs::remove_dir_all(&dir).ok();
    std::fs::create_dir_all(dir.join("build")).unwrap();
    let json = Json::parse(r#"{"classes": {"prop": {"tris": 600, "size": 64, "lod": []}}, "bake": {"samples": 1, "ao_rays": 4}}"#).unwrap();
    Proj { env: Env::new(Profile::from_json(&json, &dir).unwrap()), dir }
}
impl Proj {
    fn eval(&self, code: &str) -> String { kit::eval(code, &self.env).unwrap_or_else(|e| format!("error: {e}")) }
    fn scene(&self, f: &str) -> gltf::Scene { gltf::read(&std::fs::read(self.dir.join(f)).unwrap()).unwrap() }
    /// builds the scripted swimmer into build/fish.glb
    fn fish(&self) {
        let p = self.dir.join("fish.py");
        std::fs::write(&p, FISH).unwrap();
        let done = kit::build(&p, "fish", &[], &self.env).unwrap_or_else(|e| panic!("{e}"));
        let glb = done.built.files.iter().find(|f| f.0.ends_with(".glb")).expect("a glb");
        std::fs::write(self.dir.join("build/fish.glb"), &glb.1).unwrap();
    }
}

const FISH: &str = "import numpy as np
import kiln as k

rig = k.Rig({'spine': ((0, -.3, 0), (0, 0, 0)), 'mid': ((0, 0, 0), (0, .3, 0), 'spine'), 'tail': ((0, .3, 0), (0, .6, 0), 'mid')})
rig.clip('swim', 1.0, lambda t: {'mid': (20 * np.sin(2 * np.pi * t), 0, 0), 'tail': {'rot': (35 * np.sin(2 * np.pi * t - 1), 0, 0)}}, fps=10)
rig.mirror('swim', name='swim_back')
rig.clip('reach', .5, lambda t: {'ik': {'tail': (.1 * t, .55, 0)}, 'look': {'spine': (0, 1, .1)}}, loop=False, fps=10)

@k.asset('fish', kind='skinned', rig=rig)
def fish():
    body = k.at(k.box((.1, .9, .15)), (0, .15, 0))
    body = k.subdivide(body, 2)
    return {'body': k.Part(body, mat=k.Mat(base='#3a7', rough=.6))}
";

#[test]
fn a_scripted_swimmer_is_built_then_loaded_and_saved_without_loss() {
    let p = proj("swim");
    p.fish();
    let first = p.scene("build/fish.glb");
    assert_eq!(first.skins.len(), 1);
    assert_eq!(first.clips.iter().map(|c| &c.name[..]).collect::<Vec<_>>(), ["swim", "swim_back", "reach"]);
    let out = p.eval("s = k.load('build/fish.glb')\nprint(k.save(s, 'build/copy.glb')['tris'] > 0)");
    assert_eq!(out, "True\n");
    assert_eq!(p.scene("build/copy.glb"), first);
}

#[test]
fn an_existing_skinned_file_is_edited() {
    let p = proj("edit");
    p.fish();
    let out = p.eval("s = k.load('build/fish.glb')
r = s.rig()
print(r.bones, r.clips)
print(np.round(r.head('tail'), 3).tolist())
r.clip('nod', .4, lambda t: {'spine': (0, 10 * np.sin(np.pi * t), 0)}, fps=10)
r.retime('swim', seconds=2)
s.set_rig(r)
s.rename_clip('reach', 'grab')
s.add('mouth', parent='spine', at=(0, -.35, 0))
n = [x for x in s.nodes if x.skinned][0]
m = n.mesh
before = len(m.f)
n.mesh = m
print(before == len(n.mesh.f), np.allclose(np.sort(n.mesh.v, axis=0)[[0, -1]], np.sort(m.v, axis=0)[[0, -1]]))
mat = s.materials[0]
mat.rough = .25
mat.base_image = np.full((8, 8, 3), 200, np.uint8)
low = s.lod(.5)
print(len(low[n.name].mesh.f) < before)
k.save(s, 'build/edit.glb')
k.save(low, 'build/low.glb', meshopt=True, webp=True)
w = r.skin(r.weights(k.box((.1, .9, .1))), 'swim', .3)
print(len(w.v) > 0, round(r.duration('swim'), 3), s['mouth'].parent.name)");
    assert_eq!(out, "['spine', 'mid', 'tail'] ['swim', 'swim_back', 'reach']\n[0.0, 0.3, 0.0]\nTrue True\nTrue\nTrue 2.0 spine\n");
    let (old, new) = (p.scene("build/fish.glb"), p.scene("build/edit.glb"));
    assert_eq!(new.clips.iter().map(|c| &c.name[..]).collect::<Vec<_>>(), ["swim", "swim_back", "grab", "nod"]);
    assert_eq!(new.clips[1], old.clips[1], "an untouched clip stays as it was");
    assert_eq!(new.materials[0].rough, 0.25);
    assert!(new.materials[0].base_tex.is_some());
    assert!(new.nodes.iter().any(|n| n.name == "mouth"));
    assert_eq!(p.scene("build/low.glb").skins.len(), 1);
}

#[test]
fn mistakes_in_file_work_are_told() {
    let p = proj("bad");
    p.fish();
    for (code, want) in [
        ("k.load('nope.glb')", "cannot read"),
        ("k.load('fish.py')", "fish.py"),
        ("s = k.load('build/fish.glb')\ns['nobody']", "nobody"),
        ("s = k.load('build/fish.glb')\nk.save(s, '../out.glb')", "scripts write only inside"),
        ("s = k.load('build/fish.glb')\nk.save(s, 'build/a.glb', cap_kb=.5)", "over budget"),
        ("s = k.load('build/fish.glb')\ns.materials[0].colour = 1", "no 'colour'"),
        ("s = k.load('build/fish.glb')\ns.rig(3)", "skins"),
        ("s = k.load('build/fish.glb')\ns['body'].mesh = 3", "expected a Mesh"),
        ("k.Rig({'a': ((0, 0, 0), (0, 0, 0))})", "same point"),
        ("k.Rig({'a': ((0, 0, 0), (0, 0, 1))}).clip('c', 1, lambda t: {'b': (0, 0, 0)})", "b"),
        ("k.Rig({'a': ((0, 0, 0), (0, 0, 1))}).clip('c', 1e9, lambda t: {})", "too long"),
        ("k.resize(np.zeros((2, 2, 9)), 4, 4)", "channels"),
        ("k.image_save('build/x.gif', np.zeros((2, 2, 3)))", ".png"),
        ("k.tile(1)", "k.Mat"),
        ("k.atlas([np.zeros((64, 64, 4))], px=16)", "16"),
    ] {
        let got = p.eval(code);
        assert!(got.starts_with("error:") && got.contains(want), "{code:?} gave {got:?}");
    }
}

#[test]
fn images_tiles_atlases_and_sprites() {
    let p = proj("img");
    let out = p.eval("a = np.zeros((4, 6, 3), np.uint8)
a[0, 0] = (10, 128, 250)
k.image_save('build/a.png', a)
b = k.image_load('build/a.png')
print(b.shape, b.dtype, b[0, 0].tolist())
k.image_save('build/l.png', k.image_load('build/a.png', linear=True), linear=True)
print(k.image_load('build/l.png')[0, 0].tolist())
print(k.resize(a, 12, 8).shape, k.resize(a.astype(np.float32) / 255, 3, 2).dtype)
m = k.Mat(base=k.fbm(k.P * 4) * (1, .5, .2), rough=.7, height=.01 * k.fbm(k.P * 8))
t = k.tile(m, size=.5, px=64)
print(sorted(t), t['base'].shape[:2])
t = k.trim([m, k.Mat(base='#333')], px=64)
print(len(t['rects']), sorted(t['rects'].values())[0])
sheet, info = k.atlas({'x': a, 'y': np.full((8, 8, 4), 255, np.uint8)}, px=64)
print(sheet.shape[2], sorted(info['frames']))
_ = k.image_save('build/base.webp', t['base'])");
    assert_eq!(out, "(4, 6, 3) uint8 [10, 128, 250]\n[10, 128, 250]\n(8, 12, 3) float32\n['base', 'normal', 'orm'] (64, 64)\n2 (0.0, 0.0, 1.0, 0.5)\n4 ['x', 'y']\n");
    p.fish();
    let out = p.eval("x = k.sprite(k.load('build/fish.glb'), px=64, yaw=90)\nprint(x.shape, int(x[..., 3].max()), int(x[0, 0, 3]))");
    assert_eq!(out, "(64, 64, 4) 255 0\n");
}

#[test]
fn solvers_mirroring_scene_surgery_and_a_returned_rig() {
    let p = proj("ops");
    let out = p.eval("r = k.Rig({'a': ((0, 0, 0), (0, 0, 1)), 'b': ((0, 0, 1), (0, .1, 2), 'a'), 'e': ((0, .1, 2), (0, .1, 2.2), 'b')})
r.clip('reach', 1, lambda t: {'ik': {'b': (0, 1, 1)}}, loop=False, fps=4)
print(np.round(r.pose('reach', 1)['b']['tail'], 2).tolist())
r.clip('wag', 1, lambda t: {'a': (0, 0, 30 * np.sin(2 * np.pi * t))}, fps=8)
r.mirror('wag')
print(np.round(r.pose('wag', .25)['a']['tail'], 3).tolist(), np.round(r.pose('wag_mirror', .25)['a']['tail'], 3).tolist())
r.reduce('wag')
print(sorted(r.stride('wag', ['e'])), sorted(r.in_place('wag', ['a'])))");
    assert_eq!(out, "[0.0, 1.0, 1.0]\n[0.5, -0.0, 0.866] [-0.5, -0.0, 0.866]\n['dir', 'length', 'planted', 'speed'] ['peak', 'travel']\n");
    let path = p.dir.join("two.py");
    std::fs::write(&path, "import kiln as k
@k.asset
def two():
    r = k.Rig({'root': ((0, 0, 0), (0, 0, 1))})
    r.clip('idle', 1, lambda t: {'root': (10 * t * (1 - t), 0, 0)}, fps=4)
    m = k.Mat(base='#888')
    return {'a': k.Part(k.box((.2, .2, .2)), mat=m), 'b': k.Part(k.box((.1, .1, .1)), mat=m, at=(1, 0, 0)), 'rig': r}
").unwrap();
    let done = kit::build(&path, "two", &[], &p.env).unwrap_or_else(|e| panic!("{e}"));
    let glb = &done.built.files.iter().find(|f| f.0.ends_with(".glb")).unwrap().1;
    std::fs::write(p.dir.join("build/two.glb"), glb).unwrap();
    assert_eq!(p.scene("build/two.glb").clips.len(), 1);
    let out = p.eval("s = k.load('build/two.glb')
tris = len(s['a'].mesh.f) + len(s['b'].mesh.f)
s.reparent('b', None)
n = s.join(['a', 'b'])
print(len(n.mesh.f) == tris, 'b' in s)
c = s.add('c', mesh=k.box((.3, .3, .3)), at=(0, 0, 2))
c.extras = {'socket': True}
s.add_material('red', base=(1, 0, 0), rough=.3)
m = c.mesh
m.mat = len(s.materials) - 1
c.mesh = m
s.extras = {'v': 2}
s.remove('c') if False else None
_ = k.save(s, 'build/ops.glb', quantize=False, cap_kb=500)
t = k.load('build/ops.glb')
print(np.round(t['c'].at, 3).tolist(), t['c'].extras, t.extras, t.materials[-1].name, np.round(t['c'].mesh.v.max(0), 3).tolist())
t.remove('c')
_ = k.save(t, 'build/ops2.glb')
print('c' in k.load('build/ops2.glb'))");
    assert_eq!(out, "True False\n[0.0, -0.0, 2.0] {'socket': True} {'v': 2} red [0.15, 0.15, 0.15]\nFalse\n");
}

#[test]
fn a_loaded_walk_keeps_its_speed() {
    // the last bone of a leg is longer than its parent and turned off its axis: a guess of its tip is wrong
    let p = proj("walk");
    let path = p.dir.join("leg.py");
    let rig = "import kiln as k
r = k.Rig({'hips': ((0, .3, .6), (0, 0, .6)), 'hind': ((.1, .3, .55), (.1, .25, .45), 'hips'), 'foot': ((.1, .25, .45), (.1, .3, .05), 'hind')})
walk = k.gait(r, {'foot': 0}, stride=.2, lift=.08, duty=.6, bob=0, crouch=0)
r.clip('walk', 1, walk)
";
    std::fs::write(&path, format!("{rig}@k.asset(kind='skinned', rig=r)\ndef leg(): return {{'body': k.Part(k.box((.2, .4, .2)), mat=k.Mat(base='#888'))}}\n")).unwrap();
    let done = kit::build(&path, "leg", &[], &p.env).unwrap_or_else(|e| panic!("{e}"));
    std::fs::write(p.dir.join("build/leg.glb"), &done.built.files.iter().find(|f| f.0.ends_with(".glb")).unwrap().1).unwrap();
    let out = p.eval(&format!("{rig}l = k.load('build/leg.glb').rig()
a, b = r.stride('walk', ['foot'])['speed'], l.stride('walk', ['foot'])['speed']
print(np.round(l.tail('foot'), 3).tolist(), abs(a - .2 / .6) < .02, abs(a - b) < 1e-3)"));
    assert_eq!(out, "[0.1, 0.3, 0.05] True True\n");
}

#[test]
fn a_mesh_of_another_file_brings_its_materials() {
    let p = proj("adopt");
    p.fish();
    let out = p.eval("def file(path, name, colour, n):
    s = k.load('build/fish.glb')
    for x in [x for x in s.nodes if x.parent is None]: s.remove(x)
    for i in range(n): s.add_material(name + str(i), base=colour, base_image=np.full((4, 4, 3), 40 * i + len(name), np.uint8))
    m = k.box(1)
    m.mat = np.arange(12) % n + len(s.materials) - n
    s.add(name, m)
    for c in list(s.clips): s.remove_clip(c)
    k.save(s, path)
file('build/a.glb', 'wood', (1, 0, 0), 1)
file('build/b.glb', 'steel', (0, 0, 1), 2)
a, b = k.load('build/a.glb'), k.load('build/b.glb')
a.add('gate', b['steel'].mesh.at((2, 0, 0)))
a.add('gate2', b['steel'].mesh)
a.add('twin', k.load('build/a.glb')['wood'].mesh)
a.add('plain', k.box(1))
own = b['steel'].mesh
own.mat = np.zeros(12, int)
a.add('mine', own)
k.save(a, 'build/both.glb')");
    assert!(!out.starts_with("error"), "{out}");
    let s = p.scene("build/both.glb");
    let of = |n: &str| s.meshes[s.nodes[s.find(n).unwrap()].mesh.unwrap()].prims.iter().map(|p| p.material.map(|m| s.materials[m].name.clone())).collect::<Vec<_>>();
    let some = |l: &[&str]| l.iter().map(|n| Some(n.to_string())).collect::<Vec<_>>();
    assert_eq!((of("gate"), of("gate2"), of("twin"), of("mine"), of("plain")), (some(&["steel0", "steel1"]), some(&["steel0", "steel1"]), some(&["wood0"]), some(&["wood0"]), vec![None]));
    // copied once each, every material with its own pixels
    assert_eq!((s.materials.len(), s.images.len()), (3, 3));
    for m in &s.materials { assert_eq!(img::png_decode(&s.images[m.base_tex.as_ref().unwrap().image].bytes).unwrap().px[0], match &m.name[..] { "wood0" => 4, "steel0" => 5, _ => 45 }, "{}", m.name); }
    let e = p.eval("k.load('build/a.glb')['wood'].mesh + k.load('build/b.glb')['steel'].mesh");
    assert!(e.contains("s.add(name, mesh)"), "{e}");
    assert_eq!(p.eval("a, b = k.load('build/a.glb'), k.load('build/a.glb')\nm = a['wood'].mesh + b['wood'].mesh\na.add('x', m)\nlen(m.f), len(a.materials)"), "(24, 1)");
    // an asset cannot carry them over and says so
    let f = p.dir.join("part.py");
    std::fs::write(&f, "import kiln as k\n@k.asset('x')\ndef x(): return {'a': k.Part(k.load('build/a.glb')['wood'].mesh, low='same')}\n").unwrap();
    assert!(kit::build(&f, "x", &[], &p.env).unwrap().built.report.get("warnings").unwrap().dump().contains("k.load file"));
}
