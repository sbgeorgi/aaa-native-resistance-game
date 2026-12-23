//! The script library (src/py): every shape is a clean solid, every material evaluates, creatures get bones and clips that loop.
use base::Json;
use kit::Env;
use pipe::Profile;

fn run(name: &str, code: &str) {
    let dir = std::env::temp_dir().join(format!("kiln-kit-lib-{}-{name}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let json = Json::parse(r#"{"classes": {"prop": {"tris": 600, "size": 32, "lod": []}}, "bake": {"samples": 1, "ao_rays": 4}}"#).unwrap();
    let env = Env::new(Profile::from_json(&json, &dir).unwrap());
    let out = kit::eval(&format!("import numpy as np\nimport kiln as k\n{code}\n'passed'"), &env);
    std::fs::remove_dir_all(&dir).ok();
    match out { Ok(s) => assert!(s.contains("passed"), "{s}"), Err(e) => panic!("{e}") }
}

#[test]
fn closed_shapes_are_clean_solids() { run("solids", r#"
P = k.curve([(0, 0, 0), (.3, .1, .2), (.5, -.1, .5), (.9, 0, .6)], 24)
star = [(np.cos(i * np.pi / 5) * r, np.sin(i * np.pi / 5) * r) for i in range(10) for r in [.5 if i % 2 else .22]]
ring = k.curve([(.4, 0, 0), (0, .4, .1), (-.4, 0, 0), (0, -.4, .1)], 40, True)
solids = {
  'box': k.box((.8, .6, .4)), 'plank': k.plank((1, .16, .03), 3), 'prism': k.prism(star, .2), 'cyl': k.cyl(.4, .8), 'cyl2': k.cyl(.4, .8, 24, .2, 3), 'cone': k.cone(.4, .9), 'sphere': k.sphere(.45),
  'ico': k.ico(.45, 3), 'torus': k.torus(.35, .1), 'tube': k.tube(P, .06), 'round': k.tube(P, np.linspace(.1, .02, 24), 16, 'round'), 'closed': k.tube(ring, .05, closed=True),
  'loft': k.loft([np.c_[k.rect(.5 * s, .3 * s, .04), np.full(20, z)] for z, s in ((-.4, .6), (0, 1), (.4, .3))]), 'sweep': k.sweep(k.rect(.12, .05, .01), P, twist=180),
  'lathe': k.lathe([(0, -.4), (.2, -.4), (.36, 0), (.14, .3), (.2, .45)]), 'hoop': k.lathe([(.3, -.1), (.45, -.1), (.45, .1), (.3, .1), (.3, -.1)]), 'strap': k.ribbon(P, .1, thick=.02),
  'rope': k.rope(P, .05), 'chain': k.chain(P, .16, .02), 'text': k.text('KILN R2&?', .3, .06), 'rock': k.rock(.45, 1), 'rough': k.rock(.45, 5, .9), 'pebble': k.rock(.45, 2, 0), 'bricks': k.pieces([k.box(.1), k.box(.1).at((.2, 0, 0))]),
  'ringed': k.around(k.box(.1), 5, .4), 'strewn': k.copies(k.cone(.05, .1), [(0, 0, 0), (1, 0, 0), (0, 1, 0)], spin=(0, 360), scale=(.5, 1)),
  'body': k.body([(-1, 0, 0, 0), (0, -.3, .3, .2), (1, -.1, .1, .1)]), 'both': k.body([(-1, 0, 0, 0), (0, -.3, .3, .2, 4, .3), (1, 0, 0, 0)], blunt=(True, True)), 'fin': k.fin([(0, 0, .3), (.2, .02, .3), (.3, .3, .3)], rays=8, bend=.1),
  'limb': k.limb([(0, 0, 1), (0, .1, .5), (0, 0, 0)], [.1, .06, .05]), 'horn': k.horn(.4, .04, 200, 60, 9), 'eye': k.eye(), 'lids': k.lids(), 'shut': k.lids(upper=0, lower=0),
  'teeth': k.teeth([(-1, 0, 0), (0, -1, 0), (1, 0, 0)], .1), 'fused': k.fuse([k.sphere(.3), k.sphere(.2).at((.3, 0, 0))], .03, .06),
}
for n, m in solids.items():
    h = m.health()
    bad = {a: h[a] for a in ('open_edges', 'nonmanifold_edges', 'flipped', 'degenerate', 'duplicate') if h[a]}
    assert not bad, f'{n}: {bad}'
    assert m.volume > 0, f'{n} is inside out: {m.volume}'
    assert np.isfinite(m.v).all(), n
def has(m, a):
    try: return bool(np.isfinite(m[a]).all())
    except KeyError: return False
bare = [n for n in ('box', 'prism', 'cyl', 'tube', 'closed', 'sweep', 'strap', 'rope', 'chain') if not has(solids[n], 'uv')]
assert not bare, f'no uv: {bare}'
for n in ('plank', 'cyl', 'tube', 'sweep', 'rope', 'chain', 'rock'): assert has(solids[n], 'loc') and solids[n]['piece'].max() <= 1, n
assert len({float(x) for x in solids['bricks']['piece']}) == 2
for m in (k.grid((1, .8), (6, 5)), k.card((.3, .9), 70, 40, 6, .3), k.ribbon(P, .1)): assert m.health()['flipped'] == 0 and np.isfinite(m['uv']).all()
assert abs(k.box((1, 2, 3)).volume - 6) < 1e-5 and abs(k.sphere(1, 64, 128).volume / (4 / 3 * np.pi) - 1) < .01
assert (k.rock(.4, 7).v == k.rock(.4, 7).v).all() and not (k.rock(.4, 7).v == k.rock(.4, 8).v).all()
"#) }

#[test]
fn materials_stay_finite_and_in_range() { run("materials", r#"
# occlusion needs a baker; a field that takes every value stands in for it
stand_in = k.clip(.5 + .8 * k.noise(k.P * 9), 0, 1)
k.ao = lambda *a, **b: stand_in
k.curvature = lambda *a, **b: stand_in
rng = np.random.default_rng(1)
n = 4000
P, N = rng.uniform(-1, 1, (n, 3)), rng.normal(size=(n, 3))
N = N / np.linalg.norm(N, axis=1)[:, None]
given = {'N': N, 'UV': rng.random((n, 2)), 'loc': P * .4, 'piece': rng.random(n), 'fin': rng.random((n, 2)), 'skin': P[:, :2]}
names = [x for x in dir(k) if x.startswith('mat_')]
assert len(names) >= 23, names
mats = {x: getattr(k, x)() for x in names}
mats.update(local=k.mat_wood(local=True, seed=3), small=k.mat_iron(scale=.1, rust=1), slate=k.mat_scales(on=k.attr('skin', 2), metal=1), grass=k.mat_foliage(kind='grass'), torn=k.mat_fin(tatter=1, alpha=.5), hide=k.mat_skin(back='#223344', spots=1),
            aged=k.weather(k.mat_stone(), moss=1, dust=1, snow=1), two=k.layered(k.mat_brick(), k.mat_plaster(), k.fbm(k.P * 3)), glow=k.mat_eye(glow=2))
for name, m in mats.items():
    for part in ('base', 'rough', 'metal', 'height', 'alpha'):
        f = getattr(m, part)
        if f is None or not hasattr(f, 'at'): continue
        a = f.at(P, **given)
        assert np.isfinite(a).all(), f'{name}.{part} is not finite'
        if part == 'height': assert np.abs(a).max() < .06, f'{name}: {np.abs(a).max()} m deep'
        else: assert a.min() > -1e-5 and a.max() < 1 + 1e-5, f'{name}.{part} leaves 0..1: {a.min()} {a.max()}'
        if part == 'base' and name != 'mat_glass': assert a.std(0).max() > .004, f'{name} is flat: {a.std(0)}'
"#) }

#[test]
fn creatures_get_bones_and_clips() { run("creatures", r#"
b = {'hips': ((0, .3, .6), (0, 0, .6), None), **k.bones('tail', [(0, .3, .6), (0, .6, .6), (0, .9, .5)], 'hips')}
b.update(k.both_sides({'hind_l': ((.1, .3, .55), (.1, .2, .3), 'hips'), 'foot_l': ((.1, .2, .3), (.1, .3, .05), 'hind_l')}))
assert b['foot_r'] == ((-.1, .2, .3), (-.1, .3, .05), 'hind_r') and b['tail2'][2] == 'tail1'
r = k.Rig(b)
walk = k.gait(r, {'foot_l': 0, 'foot_r': .5}, stride=.2, lift=.08, duty=.6, bob=0, crouch=0)
r.clip('walk', 1, k.poses(walk, k.undulate(['tail1', 'tail2'], 20)))
r.clip('nod', 1, k.keyed({0: {}, .5: {'hips': (0, 20, 0), 'at': (0, 0, -.1)}, 1: {}}), loop=False)
foot = [walk(t)['ik']['foot_l'][0] for t in np.linspace(0, 1, 41)]
assert np.allclose(foot[0], foot[-1], atol=1e-6)
down = np.array([p for p in foot if p[2] < .0501])
assert (np.diff(down[:24, 1]) > 0).all(), 'a foot on the ground moves back, towards +y'
assert abs(max(p[2] for p in foot) - .13) < .01
# the skinned foot follows
leg = r.weights(k.limb([(.1, .3, .55), (.1, .2, .3), (.1, .3, .05)], [.05, .04, .03]))
low = [r.skin(leg, 'walk', t).v[:, 2].min() for t in (0, .3, .8)]
assert abs(low[0] - low[1]) < .02 and low[2] > low[0] + .04, low
s = k.undulate(['a', 'b', 'c'], 30, start=0)
assert s(0)['a'] == (0, 0, 0) and np.allclose(s(0)['c'], s(1)['c'], atol=1e-9)
assert k.keyed({0: {'a': (0, 0, 0)}, .5: {'a': (90, 0, 0)}}, loop=True)(.5)['a'][0] == 90
"#) }

#[test]
fn mistakes_name_the_argument() { run("mistakes", r#"
def says(f, part):
    try: f()
    except Exception as e: assert part in str(e), str(e); return
    assert False, f'no error about {part}'
says(lambda: k.cyl(0, 1), 'radii must be above 0')
says(lambda: k.tube([(0, 0, 0)], .1), 'path must be 2 or more')
says(lambda: k.prism([(0, 0), (1, 0), (2, 0)], 1), 'no area')
says(lambda: k.body([(0, 0, 1, 1), (0, 0, 1, 1)]), 'must rise')
says(lambda: k.fin([(0, .3, 0), (1, .2, 0)]), 'front y')
says(lambda: k.mat_wood(axis='w'), "'x', 'y' or 'z'")
says(lambda: k.mat_scales(size=0), 'size must be above 0')
says(lambda: k.mat_foliage(kind='tree'), "'leaf' or 'grass'")
says(lambda: k.both_sides({'leg': ((0, 0, 0), (0, 0, 1), None)}), '_l or _r')
says(lambda: k.undulate(['a'], axis='x'), "'yaw', 'pitch' or 'roll'")
says(lambda: k.text('~'), 'no letter for ~')
"#) }
