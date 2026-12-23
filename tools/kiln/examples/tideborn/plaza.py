"""The sunken plaza, set together from baked modules (sea.assemble). From this folder:
    kiln run plaza.py              bakes the modules
    kiln eval - < plaza.py         sets the copies: sunken-plaza.glb and its LOD
Long side on y, front at -y = +z in the game, sea bed at z = 0. Game (x, z) = (x, -y)."""
import math

import kiln as k
import numpy as np
import sea as s
from sea import Piece, mat, put

DR = 0.95  # radius of the sun disc


def mottled(n):
    """Limestone with more blotches and rain streaks and shallower grain: kiln's noise spreads less than the one it was tuned on."""
    d = s.KINDS['limestone'](n)
    d['base'] = n.mix(d['base'], '#77704f', n.ss(n.fbm(6, 4, 0.65), 0.50, 0.68, 0, 0.5))
    d['base'] = n.mix(d['base'], '#8a8266', n.ss(n.fbm((8, 8, 1.8), 3, 0.6), 0.50, 0.70, 0, 0.45))
    d['bump'] *= 0.6
    return d


def banded(n):
    """The capital's turned stone with the gilded band round the lip of its cushion."""
    d, g = mottled(n), s.KINDS['gold'](n)
    f = n.ss(n.loc.z - 23 * n.pid, 0.166, 0.174)  # sea.lathe shifts loc by 23 * pid to vary the noise
    g['base'] = k.hex('#ffc24e')  # flat bright gold: the metal's own tarnish settles in the abacus's shade and browns the band
    for key in ('base', 'rough', 'metal'):
        d[key] = n.lerp(d[key], g[key], f)
    return d


s.KINDS['plaza_stone'], s.KINDS['plaza_band'] = mottled, banded


def stone_mat(kind, **kw):
    """sea.mat with deeper occlusion in pits and joints; a Mat cannot be changed after, so it is deepened as it is made."""
    make = k.Mat
    k.Mat = lambda **f: make(**{**f, 'ao': f['ao'] ** 1.6})
    try:
        return mat(kind, **kw)
    finally:
        k.Mat = make


def sand(size, seed):
    return s.drift(size, mat('sand', tint='#d8bc92'), seed, lo=(14, 4), lumps=0.4, power=1.25).dens(0.45)


def rock(size, m, seed, tris=56):
    p = s.block(size, m, seed, r=min(size) * 0.42, wear=0.05, chips=0.01, res=0.02)
    return Piece(p.hi, [s.lowpoly(p.hi[0], tris)])


def crust(p, n, seed, top, sink=0.004, face=lambda m: (np.abs(m[:, 2]) < 0.3) * (m[:, 1] < 0.3)):
    """Barnacles on the lower sides (below `top`; `face` picks them by normal), bake only."""
    return s.scatter(Piece(p.hi[:1]), lambda i: s.barnacles(mat('barnacle'), i, 6, 0.016, 0.07, hi_seg=14, rows=5), n, seed,
                     lambda q, m: face(m) * (q[:, 2] < top) + 1e-9, (0.6, 1.2), sink=sink).hi_only()


def weather(p, seed, deep=0.007):
    """Lumps and solution pits in the high only: the middle scale that keeps limestone from reading as plaster."""
    for g in p.hi:
        g.push(0.006 * s.fbm(g.v * 6 + seed, seed, 3) - deep * s.smooth(s.noise(g.v * 19 + seed, seed + 1), 0.28, 0.55))
    return p


def spiral(pitch, R, w=0.13):
    def f(x, y):
        r, th = np.hypot(x, y), np.arctan2(y, x)
        return (1 - s.smooth(np.abs(((r / pitch - th / (2 * math.pi)) % 1) - 0.5), w, w + 0.08)) * (r < R) * (r > 0.03)
    return f


def rnd(x, z):
    """Square grid -> disc."""
    u, w = np.clip(x / DR, -1, 1), np.clip(z / DR, -1, 1)
    return x * np.sqrt(1 - w * w / 2), z * np.sqrt(1 - u * u / 2)


def disc_relief():
    ring, run = s.rays(0.32, 0.60, 14), s.waves(4.65 / 12, 0.17)

    def f(a, b):
        x, z = rnd(a, b)
        r, th = np.hypot(x, z), np.arctan2(z, x)
        d = np.maximum.reduce([1 - s.smooth(np.abs(r - q), 0.008, 0.020) for q in (0.30, 0.62, 0.86)])
        d = np.maximum(d, ring(x, z))
        d = np.maximum(d, run(th * 0.74, r - 0.74) * (np.abs(r - 0.74) < 0.10)) * 0.55
        zig = 0.10 + 0.38 * z + 0.07 * np.sin(z * 9) + 0.035 * np.sin(z * 23)
        return np.maximum(d, 1 - s.smooth(np.abs(x - zig), 0.012, 0.034))
    return s.pattern(f, 0.04)


@k.asset('sunken-plaza-kit', cls='kit')
def modules():
    lime = dict(algae=0.27, pink=0.22, sand=0.14)
    stone = stone_mat('plaza_stone', tint='#f2ddb4', **lime)
    carved = stone_mat('plaza_stone', tint='#f2ddb4', pigment='#a84a2a', **lime)
    pale = stone_mat('plaza_stone', tint='#fff0cc', algae=0.14, pink=0.1)
    banded = stone_mat('plaza_band', tint='#fff0cc', algae=0.14, pink=0.1)
    bronze = mat('bronze', pigment='#3a2416', algae=0.06, tint='#8e9896')
    gold = mat('gold', algae=0.05)
    m = {}
    m['slab'] = weather(s.block((1.0, 1.0, 0.12), stone, 1, r=0.03, wear=0.008, chips=0.025, res=0.018), 6)
    m['slabc'] = s.block((1.0, 1.0, 0.12), carved, 2, r=0.03, wear=0.006, chips=0.02, res=0.013, side='+z',
                         relief=s.carve(spiral(0.13, 0.40), lambda x, y: 1 - s.smooth(np.abs(np.maximum(np.abs(x), np.abs(y)) - 0.43), 0.008, 0.018), depth=0.012))
    m['step'] = weather(s.block((1.6, 0.7, 0.36), carved, 3, r=0.035, wear=0.008, chips=0.025, res=0.017,
                                relief=s.carve(s.within(s.waves(0.32, 0.19), -0.74, 0.74, -0.11, 0.11), s.lines(0.125, -0.125, w=0.012), depth=0.018)), 6)
    m['wall'] = weather(s.block((1.15, 0.5, 0.56), stone, 4, r=0.04, wear=0.012, chips=0.03, res=0.018), 6)
    m['wall'] += crust(m['wall'], 4, 4, -0.12, 0.004, lambda m: np.abs(m[:, 0]) > 0.7)

    def flutes(th, sl, v):
        side = (np.hypot(v[:, 0], v[:, 1]) > 0.32) * s.smooth(v[:, 2], 0.03, 0.09) * (1 - s.smooth(v[:, 2], 0.71, 0.77))
        return -0.034 * np.abs(np.sin(th * 7)) ** 0.5 * side + 0.007 * s.fbm(v * 9, 3, 3) - 0.010 * s.smooth(s.noise(v * 21, 4), 0.3, 0.55)
    prof = [(0, 0), (0.33, 0), (0.365, 0.025), (0.365, 0.775), (0.33, 0.8), (0, 0.8)]

    def drum(seed):
        return s.lathe(prof, pale, seed, lo_seg=14, hi_seg=112, disp=flutes, soften=1, res=0.017, lo_push=False)
    m['drum'] = drum(5)
    m['drum'] += crust(m['drum'], 3, 5, 0.25)

    def snap(v):  # a slanting break
        r, th = np.hypot(v[:, 0], v[:, 1]), np.arctan2(v[:, 1], v[:, 0])
        h = 0.24 + 0.55 * v[:, 0] + 0.22 * v[:, 1] + 0.035 * np.sin(5 * th + 1) * r / 0.36
        return np.c_[v[:, 0], v[:, 1], v[:, 2] * (1 - np.clip(h, 0, 0.6) / 0.8)]
    m['broken'] = drum(6).warp(snap)
    cap = s.lathe([(0, 0), (0.33, 0), (0.36, 0.03), (0.50, 0.19), (0.50, 0.23), (0, 0.23)], banded, 7, lo_seg=14, hi_seg=96, soften=1, res=0.016)
    abacus = s.block((1.06, 1.06, 0.22), carved, 8, r=0.03, chips=0.025, res=0.016,
                     relief=s.carve(s.within(s.waves(0.25, 0.13), -0.5, 0.5, -0.07, 0.07), depth=0.014))
    m['capital'] = cap + abacus.at(z=0.33)
    disc = s.block((2 * DR, 0.14, 2 * DR), bronze, 9, r=0.025, wear=0.002, chips=0.0, res=0.015, cuts=(8, 1, 8), relief=disc_relief())

    def round_(v):
        x, z = rnd(v[:, 0], v[:, 2])
        return np.c_[x, v[:, 1], z]
    m['disc'] = disc.warp(round_)
    m['boss'] = s.lathe([(0, 0), (0.24, 0), (0.24, 0.03), (0.18, 0.04), (0.15, 0.09), (0.08, 0.13), (0, 0.14)], gold, 10, lo_seg=14, hi_seg=96, soften=1, res=0.012)
    ray = s.block((0.20, 0.09, 0.56), gold, 11, r=0.025, chips=0.006, res=0.012, cuts=(0, 0, 0))
    a = np.linspace(0, 2 * math.pi, 49)[:-1]
    m['hoop'] = s.tube(np.stack([np.cos(a) * 0.93, a * 0, np.sin(a) * 0.93], 1), 0.055, gold, 12, lo_seg=5, lo_steps=32, hi_seg=12, res=0.02, closed=True)
    m['ray'] = ray.warp(lambda v: np.c_[v[:, 0] * (1 - 0.82 * np.clip(v[:, 2] / 0.56 + 0.5, 0, 1)), v[:, 1], v[:, 2]])
    m['soft'] = s.coral_branch(0.55, mat('coral_pink'), 12, levels=3, r=0.050, spread=40, lo_tris=420, stems=4, voxel=0.013)
    m['soft2'] = s.coral_branch(0.42, mat('coral_orange'), 13, levels=3, r=0.048, spread=46, lo_tris=360, stems=4, voxel=0.013)
    m['sponge'] = s.sponge_tubes(0.55, mat('sponge'), 14, n=5, r=0.065, lo_seg=7, hi_seg=24, res=0.017)
    m['brain'] = s.coral_brain((0.6, 0.55, 0.3), mat('coral_gold'), 15, ridge=0.012, pitch=0.05, lo=(12, 5), hi=(140, 70))
    m['rock'] = rock((0.4, 0.32, 0.22), stone, 16)
    m['sand'] = sand((2.4, 1.5, 0.24), 17)
    return s.kit(m)


def places():
    rng, out = np.random.default_rng(3), []
    U = rng.uniform
    # the floor: flush flagstones (top 3 cm), flat and open in the middle for the chest
    carved_at = {(-1, -1), (2, -1), (-1, 2), (2, 2)}
    for i in range(-2, 4):
        for j in range(-4, 3):
            x, y = (i - 0.5) * 1.03, (j - 0.5) * 1.03 + 0.02
            far = math.hypot(x, y)
            if far > 2.1 and U() < 0.14 + 0.07 * (far - 2.1):
                continue
            tilt = 0 if far < 2.2 else 4
            out.append(put('slabc' if (i, j) in carved_at else 'slab', x + U(-.04, .04), y + U(-.04, .04), -0.036 + U(-.008, .008), rx=U(-tilt, tilt), ry=U(-tilt, tilt),
                           rz=90 * rng.integers(4) + U(-4, 4), s=(U(.9, 1.02), U(.9, 1.02), 1), tint=['#ffffff', '#ecdcc0', '#d6dcc4', '#c9cdbb'][rng.integers(4)]))

    def tint():
        return ['#ffffff', '#f6e4c4', '#dde2c8', '#d0d4c0'][rng.integers(4)]
    # the terrace: three steps of 36 cm, carved risers, narrower as they rise
    for y, z, xs, w in ((2.55, 0.18, (-3.2, -1.6, 0, 1.6, 3.2), 1.0), (3.25, 0.54, (-2.7, -0.9, 0.9, 2.7), 1.11), (3.95, 0.90, (-2.4, -0.8, 0.8, 2.4), 1.0)):
        for x in xs:
            out.append(put('step', x, y + U(-.03, .03), z, rz=U(-1.5, 1.5), s=(w, 1, 1), tint=tint()))
    for y, z, w in ((5.12, 0.28, 4.0), (5.12, 0.80, 3.2)):  # back face
        for x in np.arange(-w + 0.57, w, 1.14):
            out.append(put('wall', x, y, z, rz=180 + U(-2, 2), tint=tint()))
    for side in (-1, 1):
        for y in (3.3, 4.45, 5.0):
            out.append(put('wall', side * 3.68, y, 0.20, rz=90 * side + U(-3, 3), tint=tint()))
            out.append(put('wall', side * 2.95, y, 0.72, rz=90 * side + U(-3, 3), tint=tint()))
        for y in (-2.45, -0.85, 0.75, 1.75):  # side benches under the columns
            out.append(put('step', side * 3.65, y, 0.17, rz=-90 * side + U(-2, 2), s=(1.0 if y < 1.5 else 0.8, 1, 1), tint=tint()))
    for x in (-2.0, -0.65, 0.65, 2.0):
        out.append(put('slab', x, 4.62, 1.025, rz=U(-3, 3), s=(1.25, 0.8, 1)))
    # back wall, stepped to a broken gable
    for row, xs in enumerate(((-2.3, -1.15, 0, 1.15, 2.3), (-2.3, -1.15, 0, 1.15, 2.3), (-2.28, -1.15, 0, 1.15, 2.3), (-1.72, -0.57, 0.58, 1.72), (-1.15, 0, 1.17), (-0.62,))):
        for x in xs:
            last = row >= 3 and x in (xs[0], xs[-1])
            out.append(put('wall', x + U(-.02, .02), 5.14 + U(-.02, .02), 1.33 + 0.555 * row, ry=U(-4, 4) if last else 0, rz=U(-1.5, 1.5) + 180 * rng.integers(2), tint=tint()))
    for side in (-1, 1):
        out += [put('broken', side * 3.05, 5.1, 1.05, rz=90 * side), put('soft2', side * 2.95, 4.5, 1.06, rz=U(0, 360))]
    DZ = 2.56
    out += [put('disc', 0, 4.85, DZ), put('hoop', 0, 4.79, DZ), put('boss', 0, 4.79, DZ, rx=90)]
    for i in range(14):
        a = i * 360 / 14
        w = 1.0 if i % 2 == 0 else 0.8
        r = DR + 0.02 + 0.25 * w
        out.append(put('ray', math.sin(math.radians(a)) * r, 4.87, DZ + math.cos(math.radians(a)) * r, ry=a, s=(1, 1, w)))

    # colonnade: four standing (one whole, two broken), a capital on two
    def column(x, y, drums, top):
        z = 0.34
        out.append(put('slab', x, y, z + 0.09, s=(0.82, 0.82, 1.25)))
        z += 0.165
        for _ in range(drums):
            out.append(put('drum', x + U(-.025, .025), y + U(-.025, .025), z, rz=U(0, 360), tint=tint()))
            z += 0.795
        out.append(put(top, x, y, z, rz=0 if top == 'capital' else U(0, 360)))
    column(-3.64, 1.15, 4, 'capital')
    column(3.64, 1.15, 3, 'broken')
    column(-3.64, -2.35, 1, 'broken')
    column(3.64, -2.35, 3, 'capital')
    # three fallen columns, drums rolled apart
    for x, y, z, rz in ((1.95, -1.95, .33, 12), (2.2, -2.8, .32, 18), (2.6, -3.75, .29, 30)):
        out.append(put('drum', x, y, z, rx=90, rz=rz, tint=tint()))
    for x, y, z, rz in ((-2.3, -3.55, .33, 82), (-1.35, -3.75, .31, 74), (-0.2, -4.15, .28, 88)):
        out.append(put('drum' if x < -0.5 else 'broken', x, y, z, rx=90, rz=rz, tint=tint()))
    out += [put('drum', -2.35, 1.35, .34, rx=90, rz=6), put('drum', -2.45, 2.25, .66, rx=114, rz=8), put('broken', -2.55, 3.15, .98, rx=108, rz=12),
            put('capital', -2.7, -4.7, -0.02, rx=24, ry=-14, rz=28), put('capital', 2.9, 0.1, 0.02, rx=168, ry=8, rz=12, s=0.82)]
    # front sill, mostly gone
    for x, w in ((-3.2, 1), (-1.55, 1), (1.9, .9), (3.3, .8)):
        out.append(put('step', x, -5.15 + U(-.1, .1), 0.02 + U(-.03, .03), rz=U(-7, 7), rx=U(-6, 6), s=(w, 1, 1), tint=tint()))
    # growth: soft coral on the steps, sheltered corners
    for mod, x, y, z, w in (('soft', -3.55, 2.45, .35, 1.25), ('soft2', -2.9, 3.1, .71, 1.1), ('sponge', -3.05, 2.5, .35, 1.0), ('soft', 2.95, 3.2, .71, 1.1), ('soft2', 3.6, 2.5, .35, 1.2),
                            ('brain', 2.45, 2.48, .34, .9), ('sponge', 1.9, 3.95, 1.06, 1.15), ('soft', -1.75, 3.9, 1.06, 1.0), ('soft2', -0.2, 2.42, .35, .8), ('soft', 1.15, 3.2, .70, .8),
                            ('brain', -1.0, 3.15, .70, .8), ('soft', 3.0, 4.6, 1.06, 1.25), ('sponge', -3.0, 4.7, 1.06, 1.1), ('soft2', 3.55, -0.9, .33, 1.0), ('brain', -3.55, -0.5, .34, 1.0),
                            ('sponge', 3.5, -4.3, 0, 1.0), ('soft', -3.4, -3.6, 0, 1.0), ('brain', 0.9, -4.85, 0, 0.9), ('soft2', -3.7, -5.0, 0, 1.1), ('soft', -1.4, 5.55, 0, 1.2), ('brain', 2.2, 5.6, 0, 1.2)):
        out.append(put(mod, x, y, z, rz=U(0, 360), s=w))
    for x, y in ((-2.9, -1.3), (2.7, -4.6), (3.1, -3.1), (-3.1, -4.3), (0.6, -5.3), (-1.0, -5.0), (2.55, 1.75), (-3.1, 1.9), (4.2, 0.2), (-4.25, -1.5), (4.1, 3.6), (-4.15, 4.4), (1.3, 5.75), (-2.6, -2.45), (2.95, -1.4)):
        out.append(put('rock', x, y, U(.02, .07), rz=U(0, 360), rx=U(-20, 20), s=U(.8, 1.25), lod=abs(x) > 3))
    # warm coral heads at the foot of the wall and on the column benches: the accent that survives at 20 m
    for mod, x, y, z, w in (('soft2', -2.45, 4.55, 1.06, 1.25), ('soft', 2.35, 4.6, 1.06, 1.25), ('soft2', 3.62, 1.95, .33, 1.25), ('soft2', -3.62, -3.3, .33, 1.15)):
        out.append(put(mod, x, y, z, rz=U(0, 360), s=w))
    # sand blown over the floor's edges, and drifted against the base
    for x, y, rz in ((-3.0, -2.9, 35), (2.9, 0.9, -60), (-2.7, 0.5, 80), (1.3, -4.6, 15), (-0.6, 2.0, 0)):
        out.append(put('sand', x, y, -0.06, rz=rz, s=(0.85, 0.85, 0.45)))
    for x, y, rz, sx, sy in ((-4.05, 3.9, 90, 1.25, .9), (4.05, 3.7, 90, 1.25, .9), (-4.05, -0.9, 90, 1.25, .8), (4.05, -0.2, 92, 1.2, .8), (-1.9, 5.55, 0, 1.25, .9), (1.9, 5.55, 4, 1.25, .9),
                             (-3.0, -5.25, 12, .9, 1.0), (2.9, -5.2, -20, 1.0, .9), (3.0, 2.0, 0, .8, .8), (-4.0, -4.1, 70, .9, .8)):
        out.append(put('sand', x, y, -0.035, rz=rz, s=(sx, sy, 1)))
    return out


if __file__ == 'eval':  # 'kiln run' only bakes
    # lods: drums, capital, hoop and boss crumple, and sand drifts flatten into shards, at the shared LOD ratio, so they get their own counts. The corals are named to
    # stay small: left to grow until their outline holds they took half the LOD and everything else was decimated a second time
    v = s.assemble('sunken-plaza', places(), tris=16000, lod=4500, cap_kb=1200, lod_kb=400, lods={'drum': 64, 'broken': 64, 'hoop': 120, 'boss': 64, 'capital': 90, 'sand': 48, 'soft': 64, 'soft2': 56, 'step': 24})['base'].v
    assert not ((np.hypot(v[:, 0], v[:, 1]) < 1.2) & (v[:, 2] > 0.13)).any()  # open in the middle for the chest
