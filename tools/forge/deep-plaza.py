"""The sunken plaza and the whale fall, assembled from baked modules (sea_lib.assemble).
From the worktree root: TIDE_OUT=deep bash .scratch/blend.sh tools/forge/deep-plaza.py --only sunken-plaza   (add --sheet: sheet only)
Blender space: long side on y, front at -y = +z in the game, sea bed at z = 0. Game (x, z) = Blender (x, -y)."""
import math
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sea_lib as s  # noqa: E402
from sea_lib import Piece, mat, put  # noqa: E402


def sand(size, seed, lo=(14, 4)):
    return s.drift(size, mat('sand', tint='#d8bc92'), seed, lo=lo, lumps=0.4, power=1.25).dens(0.45)


def rock(size, m, seed, tris=56):
    p = s.block(size, m, seed, r=min(size) * 0.42, wear=0.05, chips=0.01, res=0.02)
    return Piece(p.hi, [s.lowpoly(p.hi[0], tris)])


def crust(p, n, seed, lim=-0.3):
    """Barnacles on the lower sides, bake only."""
    return s.scatter(Piece(p.hi[:1]), lambda i: s.barnacles(mat('barnacle'), i, 6, 0.016, 0.07, hi_seg=14, rows=5), n, seed,
                     lambda q, m: (m[:, 2] < 0.3) * (m[:, 1] < -lim) + 1e-9, (0.6, 1.2), sink=0.004).hi_only()


def weather(p, seed, deep=0.011):
    """Lumps and solution pits in the high only: the middle scale that keeps limestone from reading as plaster."""
    for g in p.hi:
        g.push(0.006 * s.fbm(g.v * 6 + seed, seed, 3) - deep * s.smooth(s.noise(g.v * 19 + seed, seed + 1), 0.28, 0.55))
    return p


# ---------- sunken plaza ----------

def spiral(pitch, R, w=0.13):
    def f(x, y):
        r, th = np.hypot(x, y), np.arctan2(y, x)
        return (1 - s.smooth(np.abs(((r / pitch - th / (2 * math.pi)) % 1) - 0.5), w, w + 0.08)) * (r < R) * (r > 0.03)
    return f


DR = 0.95


def rnd(x, z):
    """Square grid -> disc."""
    u, w = np.clip(x / DR, -1, 1), np.clip(z / DR, -1, 1)
    return x * np.sqrt(1 - w * w / 2), z * np.sqrt(1 - u * u / 2)


def disc_relief():
    ring, ray, run = s.rays(0.32, 0.60, 14), None, s.waves(4.65 / 12, 0.17)

    def f(a, b):
        x, z = rnd(a, b)
        r, th = np.hypot(x, z), np.arctan2(z, x)
        d = np.maximum.reduce([1 - s.smooth(np.abs(r - q), 0.008, 0.020) for q in (0.30, 0.62, 0.86)])
        d = np.maximum(d, ring(x, z))
        d = np.maximum(d, run(th * 0.74, r - 0.74) * (np.abs(r - 0.74) < 0.10)) * 0.55
        zig = 0.10 + 0.38 * z + 0.07 * np.sin(z * 9) + 0.035 * np.sin(z * 23)
        return np.maximum(d, 1 - s.smooth(np.abs(x - zig), 0.012, 0.034))
    f.depth = 0.04
    return f


def plaza():
    lime = dict(algae=0.27, pink=0.22, sand=0.14)
    stone = mat('limestone', tint='#f2ddb4', **lime)
    carved = mat('limestone', tint='#f2ddb4', pigment='#a84a2a', **lime)
    pale = mat('limestone', tint='#fff0cc', algae=0.14, pink=0.1)
    bronze = mat('bronze', pigment='#3a2416', algae=0.06)
    gold = mat('gold', algae=0.05)
    m = {}
    m['slab'] = s.block((1.0, 1.0, 0.12), stone, 1, r=0.03, wear=0.008, chips=0.025, res=0.018)
    weather(m['slab'], 6)
    m['slabc'] = s.block((1.0, 1.0, 0.12), carved, 2, r=0.03, wear=0.006, chips=0.02, res=0.013,
                         relief=s.carve(spiral(0.13, 0.40), lambda x, y: 1 - s.smooth(np.abs(np.maximum(np.abs(x), np.abs(y)) - 0.43), 0.008, 0.018), depth=0.012), side='+z')
    m['step'] = s.block((1.6, 0.7, 0.36), carved, 3, r=0.035, wear=0.008, chips=0.025, res=0.017,
                        relief=s.carve(s.within(s.waves(0.32, 0.19), -0.74, 0.74, -0.11, 0.11), s.lines(0.125, -0.125, w=0.012), depth=0.018))
    weather(m['step'], 6)
    m['wall'] = s.block((1.15, 0.5, 0.56), stone, 4, r=0.04, wear=0.012, chips=0.03, res=0.018)
    weather(m['wall'], 6)
    m['wall'] += crust(m['wall'], 4, 4)

    def flutes(th, sl, v):
        side = (np.hypot(v[:, 0], v[:, 1]) > 0.32) * s.smooth(v[:, 2], 0.03, 0.09) * (1 - s.smooth(v[:, 2], 0.71, 0.77))
        return -0.034 * np.abs(np.sin(th * 7)) ** 0.5 * side + 0.007 * s.fbm(v * 9, 3, 3) - 0.010 * s.smooth(s.noise(v * 21, 4), 0.3, 0.55)
    prof = [(0, 0), (0.33, 0), (0.365, 0.025), (0.365, 0.775), (0.33, 0.8), (0, 0.8)]
    drum = lambda seed: s.lathe(prof, pale, seed, lo_seg=14, hi_seg=112, disp=flutes, soften=1, res=0.017, lo_push=False)
    m['drum'] = drum(5)
    m['drum'] += crust(m['drum'], 3, 5)

    def snap(v):  # a slanting break
        r, th = np.hypot(v[:, 0], v[:, 1]), np.arctan2(v[:, 1], v[:, 0])
        k = 0.24 + 0.55 * v[:, 0] + 0.22 * v[:, 1] + 0.035 * np.sin(5 * th + 1) * r / 0.36
        return np.c_[v[:, 0], v[:, 1], v[:, 2] * (1 - np.clip(k, 0, 0.6) / 0.8)]
    m['broken'] = drum(6).warp(snap)
    cap = s.lathe([(0, 0), (0.33, 0), (0.36, 0.03), (0.50, 0.19), (0.50, 0.23), (0, 0.23)], pale, 7, lo_seg=14, hi_seg=96, soften=1, res=0.016)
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
    # the terrace: three steps of 36 cm, carved risers, narrower as they rise
    tint = lambda: ['#ffffff', '#f6e4c4', '#dde2c8', '#d0d4c0'][rng.integers(4)]
    for y, z, xs, k in ((2.55, 0.18, (-3.2, -1.6, 0, 1.6, 3.2), 1.0), (3.25, 0.54, (-2.7, -0.9, 0.9, 2.7), 1.11), (3.95, 0.90, (-2.4, -0.8, 0.8, 2.4), 1.0)):
        for x in xs:
            out.append(put('step', x, y + U(-.03, .03), z, rz=U(-1.5, 1.5), s=(k, 1, 1), tint=tint()))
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
    for k, xs in enumerate(((-2.3, -1.15, 0, 1.15, 2.3), (-2.3, -1.15, 0, 1.15, 2.3), (-2.28, -1.15, 0, 1.15, 2.3), (-1.72, -0.57, 0.58, 1.72), (-1.15, 0, 1.17), (-0.62,))):
        for x in xs:
            last = k >= 3 and x in (xs[0], xs[-1])
            out.append(put('wall', x + U(-.02, .02), 5.14 + U(-.02, .02), 1.33 + 0.555 * k, ry=U(-4, 4) if last else 0, rz=U(-1.5, 1.5) + 180 * rng.integers(2), tint=tint()))
    for side in (-1, 1):
        out += [put('broken', side * 3.05, 5.1, 1.05, rz=90 * side), put('soft2', side * 2.95, 4.5, 1.06, rz=U(0, 360))]
    DZ = 2.56
    out += [put('disc', 0, 4.85, DZ), put('hoop', 0, 4.79, DZ), put('boss', 0, 4.79, DZ, rx=90)]
    for i in range(14):
        a = i * 360 / 14
        k = 1.0 if i % 2 == 0 else 0.8
        r = DR + 0.02 + 0.25 * k
        out.append(put('ray', math.sin(math.radians(a)) * r, 4.87, DZ + math.cos(math.radians(a)) * r, ry=a, s=(1, 1, k)))
    # colonnade: four standing (one whole, two broken), a capital on two
    def column(x, y, drums, top):
        z = 0.34
        out.append(put('slab', x, y, z + 0.09, s=(0.82, 0.82, 1.25)))
        z += 0.165
        for i in range(drums):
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
    for x, k in ((-3.2, 1), (-1.55, 1), (1.9, .9), (3.3, .8)):
        out.append(put('step', x, -5.15 + U(-.1, .1), 0.02 + U(-.03, .03), rz=U(-7, 7), rx=U(-6, 6), s=(k, 1, 1), tint=tint()))
    # growth: soft coral on the steps, sheltered corners
    for w, x, y, z, k in (('soft', -3.55, 2.45, .35, 1.25), ('soft2', -2.9, 3.1, .71, 1.1), ('sponge', -3.05, 2.5, .35, 1.0), ('soft', 2.95, 3.2, .71, 1.1), ('soft2', 3.6, 2.5, .35, 1.2),
                          ('brain', 2.45, 2.48, .34, .9), ('sponge', 1.9, 3.95, 1.06, 1.15), ('soft', -1.75, 3.9, 1.06, 1.0), ('soft2', -0.2, 2.42, .35, .8), ('soft', 1.15, 3.2, .70, .8),
                          ('brain', -1.0, 3.15, .70, .8), ('soft', 3.0, 4.6, 1.06, 1.25), ('sponge', -3.0, 4.7, 1.06, 1.1), ('soft2', 3.55, -0.9, .33, 1.0), ('brain', -3.55, -0.5, .34, 1.0),
                          ('sponge', 3.5, -4.3, 0, 1.0), ('soft', -3.4, -3.6, 0, 1.0), ('brain', 0.9, -4.85, 0, 0.9), ('soft2', -3.7, -5.0, 0, 1.1), ('soft', -1.4, 5.55, 0, 1.2), ('brain', 2.2, 5.6, 0, 1.2)):
        out.append(put(w, x, y, z, rz=U(0, 360), s=k))
    for x, y in ((-2.9, -1.3), (2.7, -4.6), (3.1, -3.1), (-3.1, -4.3), (0.6, -5.3), (-1.0, -5.0), (2.55, 1.75), (-3.1, 1.9), (4.2, 0.2), (-4.25, -1.5), (4.1, 3.6), (-4.15, 4.4), (1.3, 5.75), (-2.6, -2.45), (2.95, -1.4)):
        out.append(put('rock', x, y, U(.02, .07), rz=U(0, 360), rx=U(-20, 20), s=U(.8, 1.25), lod=abs(x) > 3))
    # warm coral heads at the foot of the wall and on the column benches: the accent that survives at 20 m
    for w, x, y, z, k in (('soft2', -2.45, 4.55, 1.06, 1.25), ('soft', 2.35, 4.6, 1.06, 1.25), ('soft2', 3.62, 1.95, .33, 1.25), ('soft2', -3.62, -3.3, .33, 1.15)):
        out.append(put(w, x, y, z, rz=U(0, 360), s=k))
    # sand blown over the floor's edges, and drifted against the base
    for x, y, rz in ((-3.0, -2.9, 35), (2.9, 0.9, -60), (-2.7, 0.5, 80), (1.3, -4.6, 15), (-0.6, 2.0, 0)):
        out.append(put('sand', x, y, -0.06, rz=rz, s=(0.85, 0.85, 0.45)))
    for x, y, rz, sx, sy in ((-4.05, 3.9, 90, 1.25, .9), (4.05, 3.7, 90, 1.25, .9), (-4.05, -0.9, 90, 1.25, .8), (4.05, -0.2, 92, 1.2, .8), (-1.9, 5.55, 0, 1.25, .9), (1.9, 5.55, 4, 1.25, .9),
                             (-3.0, -5.25, 12, .9, 1.0), (2.9, -5.2, -20, 1.0, .9), (3.0, 2.0, 0, .8, .8), (-4.0, -4.1, 70, .9, .8)):
        out.append(put('sand', x, y, -0.035, rz=rz, s=(sx, sy, 1)))
    return dict(modules=m, puts=out, tris=16000, lod=4500, cap_kb=1200, lod_kb=400)


# ---------- whale fall ----------

SPINE = [(0, -3.85, 0.85), (0, -3.35, 1.75), (0, -2.6, 2.55), (0, -1.0, 2.8), (0, 1.0, 2.85), (0, 2.5, 2.6), (0, 3.4, 1.75), (0, 4.15, 0.65), (0.2, 5.0, 0.24), (0.55, 6.0, 0.2), (0.4, 7.0, 0.14)]
RIB_H = 2.8


def bone_tube(path, rad, m, seed, flat=1.0, lo_seg=8, lo_steps=10, res=0.02, hi_seg=24):
    p = s.tube(path, rad, m, seed, lo_seg=lo_seg, lo_steps=lo_steps, hi_seg=hi_seg, bumps=0.008, freq=9, res=res, chart=1.4)
    return p.warp(lambda v: v * (1, flat, 1)) if flat != 1 else p


def solid(geos, voxel, m, tris, bumps=0.007, seed=1, groove=None):
    g = s.fuse(geos, voxel, m, keep_tip=False)
    g.push(bumps * s.fbm(g.v * 11, seed, 3))
    if groove:
        g.push(-groove(g.v))
    return Piece([g], [s.lowpoly(g, tris)])


def age(p, seed):
    """Pores, pits and long cracks in the high, marked in `cav` so the dirt pigment sits in them."""
    for g in p.hi:
        v = g.v
        pore = s.smooth(s.noise(v * 24 + seed, seed), 0.42, 0.64)
        crack = (1 - s.smooth(np.abs(s.noise(v * (8, 2.6, 8) + seed, seed + 1)), 0.012, 0.045)) * s.smooth(s.noise(v * 1.9, seed + 2), 0.0, 0.25)
        g.cav = np.clip(np.maximum(pore * 0.55, crack * 0.85), 0, 1)
        g.push(0.006 * s.fbm(v * 9 + seed, seed, 3) - 0.008 * pore - 0.006 * crack)
    return p


def film(size, m, seed):
    """A bacterial mat: ragged outline, knobbly skin, glow in patches."""
    p = s.drift(size, m, seed, lo=(15, 2), lumps=0.15, power=4.0)

    def ragged(v):
        th = np.arctan2(v[:, 1], v[:, 0])
        k = 1 + 0.3 * s.noise(np.stack([np.cos(th) * 2.3, np.sin(th) * 2.3, th * 0 + seed], 1), seed)
        return v * np.c_[k, k, k * 0 + 1]
    p = p.warp(ragged)
    for g in p.hi:
        g.cav = s.smooth(s.noise(g.v * 8 + seed, seed + 1), -0.22, 0.12)
        g.push(0.004 * s.smooth(s.noise(g.v * 19, seed + 2), 0.05, 0.45))
    return p


def whale():
    bone = mat('bone', algae=0.26, sand=0.2, pink=0.12, pigment='#96703c', tint='#f4d8a4')
    old = mat('bone', algae=0.42, sand=0.25, pigment='#76582e', tint='#dcbc84')
    mat_a = mat('pearl', sand=0.4, pigment='#0e8a70', glow=('#48ffbc', 1.8), glow_from='cav', tint='#6aa890')
    mat_b = mat('pearl', sand=0.4, pigment='#b8640c', glow=('#ffae28', 1.4), glow_from='cav', tint='#c89850')
    tube_m = mat('barnacle', tint='#f2d4b4')
    plume = mat('coral_red', glow=('#ff4a10', 0.45))
    m = {}

    def blade(path, rad, sx, sz, k=28):
        return s.sweep(s.curve(path, 60), s.ring(k) * (sx, sz), bone, np.interp(np.linspace(0, 1, 60), np.linspace(0, 1, len(rad)), rad), up=(0, 0, 1))
    skull = [blade([(0, -6.95, 0.22), (0, -6.0, 0.40), (0, -5.0, 0.62), (0, -4.35, 0.70)], [0.10, 0.34, 0.58, 0.74], 1.0, 0.34),
             blade([(0, -4.75, 0.66), (0, -4.3, 0.80), (0, -3.85, 0.80), (0, -3.6, 0.72)], [0.55, 0.80, 0.66, 0.30], 1.0, 0.68),
             blade([(0, -6.6, 0.36), (0, -5.4, 0.68), (0, -4.5, 1.08), (0, -4.0, 1.22)], [0.05, 0.11, 0.17, 0.12], 1.0, 0.9, 16)]
    for side in (-1, 1):
        skull += bone_tube([(side * 0.45, -4.5, 0.85), (side * 1.02, -4.4, 0.82), (side * 1.25, -4.1, 0.55), (side * 0.95, -3.8, 0.45)], [0.2, 0.15, 0.13, 0.16], bone, 2).hi
        skull += bone_tube([(side * 0.3, -4.9, 0.75), (side * 0.2, -6.2, 0.42), (side * 0.08, -6.9, 0.24)], [0.11, 0.07, 0.035], bone, 3).hi
        skull += bone_tube([(side * 0.22, -3.7, 0.55), (side * 0.3, -3.5, 0.55)], [0.17, 0.14], bone, 4).hi
    seam = lambda v: (0.035 * np.exp(-(v[:, 0] / 0.035) ** 2) + 0.02 * np.exp(-((np.abs(v[:, 0]) - 0.42 - 0.04 * np.sin(v[:, 1] * 11)) / 0.022) ** 2)
                      + 0.10 * np.exp(-((np.abs(v[:, 0]) - 0.24) / 0.11) ** 2 - ((v[:, 1] + 4.62) / 0.16) ** 2)) * (v[:, 2] > 0.55)
    m['skull'] = age(solid(skull, 0.024, bone, 1500, groove=seam), 1).dens(0.85)
    m['jaw'] = bone_tube([(0.95, -3.7, 0.48), (1.48, -4.45, 0.62), (1.55, -5.4, 0.66), (1.05, -6.4, 0.45), (0.14, -7.05, 0.17)], [0.17, 0.19, 0.17, 0.125, 0.07], bone, 5, lo_steps=16, res=0.022)
    age(m['jaw'], 2)

    cent = s.lathe([(0, -0.17), (0.17, -0.19), (0.235, -0.16), (0.185, -0.07), (0.18, 0.07), (0.235, 0.16), (0.17, 0.19), (0, 0.17)], bone, 6, hi_seg=48, lo_seg=8, soften=1, res=0.015)
    v = cent.at(rx=90).hi
    v += bone_tube([(0, 0, 0.1), (0, 0.04, 0.42), (0, 0.17, 0.72)], [0.12, 0.085, 0.07], bone, 7, flat=1.5).hi
    for side in (-1, 1):
        t = bone_tube([(side * 0.1, 0, 0), (side * 0.34, 0.01, 0.0), (side * 0.56, 0.05, 0.03)], [0.10, 0.07, 0.065], bone, 8).hi
        for g in t:
            g.v[:, 2] *= 0.6
        v += t
    m['vert'] = age(solid(v, 0.017, bone, 196, 0.006, 6), 3)
    # a rib from the backbone (z = 0) out and down into the sand
    rib = [(0.14, 0, 0.0), (0.85, 0, 0.2), (1.7, 0, -0.08), (2.22, 0, -0.85), (2.38, 0, -1.8), (2.2, 0, -3.0)]
    m['rib'] = bone_tube(rib, [0.14, 0.12, 0.105, 0.095, 0.09, 0.07], bone, 9, flat=1.35, lo_seg=7, lo_steps=16)
    snap = bone_tube([(0.14, 0, 0.0), (0.85, 0, 0.2), (1.62, 0, -0.04), (1.98, 0, -0.45)], [0.14, 0.12, 0.10, 0.045], old, 10, flat=1.35, lo_seg=7, lo_steps=7)
    m['stub'] = age(snap, 5)
    age(m['rib'], 4)
    m['knob'] = solid(bone_tube([(-0.24, 0, 0), (-0.12, 0, 0), (0.12, 0, 0), (0.24, 0, 0)], [0.115, 0.07, 0.065, 0.10], old, 11, res=0.015).hi, 0.016, old, 70)
    scap = s.block((1.25, 0.11, 1.0), old, 12, r=0.05, wear=0.016, chips=0.03, res=0.02, cuts=(5, 1, 4))
    m['scap'] = age(scap, 6).warp(lambda v: np.c_[v[:, 0] * (0.3 + 0.7 * np.clip(v[:, 2] + 0.5, 0, 1)), v[:, 1] + 0.10 * v[:, 0] ** 2, v[:, 2] - 0.14 * v[:, 0] ** 2])
    m['mat'] = film((1.35, 1.0, 0.05), mat_a, 13)
    m['mat2'] = film((1.0, 0.8, 0.045), mat_b, 14)
    rng = np.random.default_rng(5)
    U = rng.uniform
    worms = Piece()
    for i in range(4):
        a, d = i * 2.09 + U(-0.4, 0.4), U(0.11, 0.24) if i else 0
        H = U(0.24, 0.55) if i else 0.62
        p0 = np.array((math.cos(a) * d, math.sin(a) * d, -0.1))  # feet well under the sand
        lean = np.array((math.cos(a), math.sin(a), 0)) * U(0.04, 0.16)
        top = p0 + lean + (0, 0, H)
        worms += s.tube([p0, p0 + lean * 0.25 + (0, 0, H * 0.55), top], [0.046, 0.035, 0.042], tube_m, 20 + i, lo_seg=8, lo_steps=3, hi_seg=16, res=0.02)
        for j in range(9):  # feathery crown: thin curling filaments, three upright inside six that droop
            inner = j % 3 == 0
            b = j * 0.698 + U(-0.2, 0.2)
            out_ = np.array((math.cos(b), math.sin(b), 0))
            r_, z_ = (U(0.05, 0.08), U(0.17, 0.23)) if inner else (U(0.15, 0.2), U(0.02, 0.09))
            h_ = 0.13 if inner else 0.16  # the arch of the filament: the outer ones rise past it and hang
            worms += s.tube([top - (0, 0, 0.02), top + out_ * r_ * 0.2 + (0, 0, h_ * 0.7), top + out_ * r_ * 0.6 + (0, 0, h_), top + out_ * r_ + (0, 0, z_)],
                            [0.015, 0.012, 0.009, 0.005], plume, 40 + i * 9 + j, lo_seg=3, lo_steps=3, hi_seg=10, res=0.008)
    m['worms'] = worms
    m['rock'] = rock((0.36, 0.3, 0.2), mat('limestone', algae=0.3, pink=0.2, tint='#d8c6a2'), 15)
    m['sand'] = sand((2.6, 1.6, 0.30), 16)

    out = []
    sp = s.curve(SPINE, 400)
    arc = np.r_[0, np.cumsum(np.linalg.norm(np.diff(sp, axis=0), axis=1))]
    at = 0.12
    while at < arc[-1]:
        i = min(int(np.searchsorted(arc, at)), len(sp) - 2)
        d = sp[i + 1] - sp[i]
        x, y, z = sp[i]
        k = float(np.interp(y, [-3.8, -2.5, 2.5, 4.2, 7.0], [0.92, 1.08, 1.05, 0.9, 0.55]))
        out.append(put('vert', x, y, z, rx=math.degrees(math.atan2(d[2], d[1])) + U(-4, 4), rz=-math.degrees(math.atan2(d[0], d[1])), ry=U(-6, 6) + (55 if y > 5.2 else 0), s=k))
        at += 0.43 * k
    spine_z = lambda y: float(np.interp(y, sp[:, 1], sp[:, 2]))
    # the tunnel of ribs; a gap at y = 0 on the right, where the chest sits at x 1.8
    for y, w in ((-2.75, 0.94), (-2.0, 1.05), (-1.25, 1.12), (-0.58, 1.15), (0.66, 1.15), (1.38, 1.10), (2.08, 1.02), (2.75, 0.92), (3.35, 0.78)):
        for side in (-1, 1):
            h = spine_z(y)
            broke = (side == -1 and y == 1.38) or (side == 1 and y == 3.35)
            k = h / RIB_H
            out.append(put('stub' if broke else 'rib', 0, y + U(-.04, .04), h, mirror=side < 0, rz=side * U(-3, 7), rx=U(-6, 6), bend=lambda v, k=k, w=w * U(.95, 1.07): v * (w, 1, max(k, 0.55))))
    out += [put('rib', 1.0, 5.0, 0.07, rx=92, rz=-25, s=0.85), put('stub', -3.4, 1.7, 0.08, rx=88, rz=195), put('stub', 2.7, 3.4, 0.08, rx=93, rz=40, s=0.85)]
    out += [put('skull', 0, 0, -0.14), put('jaw', 0, 0, -0.04), put('jaw', 0, 0, -0.1, mirror=True, bend=lambda v: v * (1.05, 1, 0.9))]
    # shoulder blades and the long humpback flippers
    out += [put('scap', -2.75, -2.55, 0.30, rx=-24, ry=12, rz=-62), put('scap', 2.95, -2.7, 0.14, rx=-68, ry=-8, rz=48, mirror=True)]
    for side in (-1, 1):
        for x, y, a, k in ((2.75, -3.05, -25, 1.25), (3.2, -3.35, -38, 1.1), (3.2, -3.0, -18, 1.1), (3.6, -3.7, -48, 0.95), (3.65, -3.2, -26, 0.95), (3.95, -4.1, -55, 0.85), (4.05, -3.45, -34, 0.85),
                           (4.25, -4.5, -62, 0.8), (4.4, -3.75, -42, 0.8)):
            out.append(put('knob', side * x, y, 0.045 * k, rz=side * a + (180 if side < 0 else 0) + U(-6, 6), s=k, lod=k > 0.9))
    # sand: long drifts over the rib feet, heaps at skull and tail
    for x, y, rz, sx, sy, sz in ((-2.35, -1.45, 92, 1.25, .95, 1.9), (-2.3, 1.55, 88, 1.25, 1.0, 1.7), (2.5, -1.95, 90, 1.1, .9, 1.6), (2.6, 1.95, 94, 1.15, .95, 1.8), (0.0, -4.15, 8, 1.25, 1.25, 1.7), (-1.15, -5.7, 60, 1.0, 1.0, 1.4),
                                 (1.0, -6.3, -50, .8, .9, 1.1), (0.3, 4.6, 80, 1.2, 1.0, 1.4), (0.5, 6.3, 100, 1.0, .9, 1.0), (-0.3, 0.9, 80, 1.25, 1.0, .8)):
        out.append(put('sand', x, y, -0.05, rz=rz, s=(sx, sy, sz)))
    for x, y, z, k in ((-1.5, -2.4, 0, 1.25), (-1.9, 0.3, 0, 1.0), (1.0, 2.4, 0, 1.2), (-0.8, 3.0, 0, .9), (0.55, -3.0, 0, 1.0), (-2.6, -0.9, .12, .8), (2.75, 1.0, .1, .9), (-0.9, -6.3, .08, .8), (1.2, 4.3, .08, 1.0),
                       (-0.6, 5.7, .03, .9)):
        out.append(put('mat', x, y, z - 0.01, rz=U(0, 360), s=k))
    for x, y, z, k in ((-0.6, -1.0, 0, 1.0), (0.8, 1.1, 0, .9), (0.2, -4.35, 1.04, .8), (-0.45, -5.3, .55, .7), (2.0, -3.6, 0, .9), (-2.1, 2.5, 0, 1.0), (1.55, -1.5, 0, .8)):
        out.append(put('mat2', x, y, z - 0.01, rz=U(0, 360), s=k))
    for x, y, z, k in ((-2.55, -1.7, .08, 1.15), (-2.65, -1.25, .05, .85), (2.62, 1.55, .08, 1.1), (-2.5, 2.3, .05, 1.0), (2.7, -1.6, .05, .9), (-0.85, -3.4, .1, 1.0), (0.95, -5.0, .05, .85), (1.5, 3.1, 0, 1.0),
                       (-1.3, 4.4, 0, 1.2)):
        out.append(put('worms', x, y, z, rz=U(0, 360), s=k * 1.2, lod=k >= 1.0))
    for x, y in ((-3.0, 0.2), (-2.9, 3.2), (3.1, 2.7), (1.6, -6.3), (-1.9, -5.4), (-0.2, 6.6), (3.0, -0.9), (-1.2, -1.6), (0.9, 0.9), (1.8, 5.7)):
        out.append(put('rock', x, y, U(.01, .06), rz=U(0, 360), rx=U(-20, 20), s=U(.8, 1.25), lod=False))
    return dict(modules=m, puts=out, tris=20000, lod=5000, cap_kb=1200, lod_kb=400, emissive=True)


# six cameras: (x, y, z, azimuth, elevation, metres); the first two under water
LOOKS = {'sunken-plaza': [(0, 1.0, 1.5, 24, 14, 12.5), (0, 0.5, 1.4, -34, 10, 13), (0, 4.6, 2.5, 8, 4, 4.6), (-2.6, 2.6, 0.6, 32, 22, 3.6), (3.2, 0.2, 1.9, -46, 10, 6.5), (0, -1.2, 0.2, 12, 46, 7)],
         'whale-fall': [(0, -1.5, 1.3, 42, 12, 11.5), (0, -2.0, 1.3, 6, 8, 10.5), (0, -5.0, 0.6, 38, 28, 4.6), (0, 0.4, 1.2, 180, 3, 2.7), (-2.3, -1.4, 0.4, -70, 20, 2.4), (0.5, 3.4, 1.4, 112, 18, 6)]}

ASSETS = {'sunken-plaza': plaza, 'whale-fall': whale}
if __name__ == '__main__':
    pick, sheet_only = s.only(ASSETS)
    for i in pick:
        if not sheet_only:
            s.reset()
            s.assemble(i, **ASSETS[i]())
        s.sheet(i, looks=LOOKS[i])
