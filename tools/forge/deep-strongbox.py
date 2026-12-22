"""Sea floor set: the Spanish strongbox and the conch stone.
TIDE_OUT=deep bash .scratch/blend.sh tools/forge/deep-strongbox.py --only strongbox   (or conch-stone; add --sheet: sheet only)
strongbox: nodes 'base' and 'lid', front = glTF +Z, hinge along x on the back top edge like the chests (lid.rotation.x negative).
conch-stone: one node 'base', the spirals are emissive."""
import math
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sea_lib as s  # noqa: E402
from sea_lib import Piece, mat  # noqa: E402
from chests import _slab  # noqa: E402


def strap(m, pts, up, w=0.066, seed=0, rivets=0.085):
    return s.band(pts, w, 0.01, m, up, seed, rivets=rivets, rivet_r=0.012)


def ring(m, c, r, t, seed=0, lo_steps=12):
    a = np.linspace(0, 2 * math.pi, 25)[:-1]
    pts = np.stack([np.cos(a) * r, np.sin(a) * r, a * 0], 1) + c
    return s.tube(pts, t, m, seed, lo_seg=5, lo_steps=lo_steps, closed=True, caps=False)


def coin(m, r):
    """A struck coin: raised rim, sunk field, boss; eight sides in the game mesh."""
    t = r * 0.22
    return s.lathe([(0, 0), (r, 0), (r, t), (r * 0.82, t), (r * 0.76, t * 0.5), (r * 0.34, t * 0.5), (r * 0.26, t * 1.1), (0, t * 1.2)], m,
                   hi_seg=20, lo_seg=8, soften=0, lo_profile=[(r, 0), (r, t), (0, t)])


def hoard(w, d, h):
    """Dark gold bed, whole discs baked on it (they overlap only a little), fourteen real coins on top."""
    rng = np.random.default_rng(21)
    gold = mat('gold', wear=1.0, tint='#ffb428')
    bed = s.drift((w * 1.35, d * 1.35, h), mat('gold', wear=0.0, tint='#2a1400', pigment='#4a2a05'), 21, lo=(18, 6), lumps=0.3, power=3.2)
    bed = bed.warp(lambda v: np.clip(v, (-w / 2, -d / 2, -1), (w / 2, d / 2, 1))).dens(1.6)
    for g in bed.hi:
        g.cav = np.ones(len(g.v))  # all of the bed takes the dark pigment
    box = lambda p, n: ((np.abs(p[:, 0]) < w * 0.46) & (np.abs(p[:, 1]) < d * 0.43)) * 1.0

    def laid(r, tilt):
        return coin(gold, r).at(rx=rng.uniform(-tilt, tilt), ry=rng.uniform(-tilt, tilt))
    flat = s.scatter(bed, lambda i: laid(rng.uniform(0.026, 0.032), 14), 95, 21, box, (0.9, 1.1), upright=0.35, gap=0.05)
    real = s.scatter(bed, lambda i: coin(gold, 0.037).at(rx=rng.uniform(14, 34)), 14, 24, box, (0.9, 1.12), sink=-0.008, upright=0.55, gap=0.11)
    return bed + flat.hi_only() + real


def strongbox():
    W, D, H, T, F = 1.02, 0.56, 0.44, 0.045, 0.055
    oak = [mat('wood_dark', sand=0.15, algae=0.2, tint=t) for t in (None, '#ffd29a', '#c9a890')]
    iron = mat('iron', sand=0.1, algae=0.12, tint='#7d5540')
    verd = mat('bronze', sand=0.1)
    gold, black = mat('gold', wear=0.5), mat('dark')
    base, lid = Piece(), Piece()
    bh = (H - F - 0.008) / 3
    for i in range(3):  # oak walls: three boards a side
        z = F + i * (bh + 0.004) + bh / 2
        for sy in (-1, 1):
            base += s.plank(W - 0.02, bh, T, oak[(i + (sy > 0)) % 3], 10 * i + sy + 3, cuts=3).at(0, sy * (D / 2 - T / 2), z)
        for sx in (-1, 1):
            base += s.plank(D - 2 * T, bh, T, oak[(i + 1) % 3], 60 + 9 * i + sx, cuts=1).at(rz=90).at(sx * (W / 2 - T / 2), 0, z)
    base += s.plank(W - 0.08, D - 0.08, 0.025, oak[0], 90, cuts=0).at(rx=90).at(0, 0, F + 0.015).dens(0.35)
    for sx in (-1, 1):
        for sy in (-1, 1):  # bun feet and full-height corner irons
            foot = s.lathe([(0, 0), (0.048, 0), (0.066, 0.028), (0.05, 0.06), (0, 0.062)], iron, 5 + sx + 3 * sy, lo_seg=8, hi_seg=48)
            base += foot.at(sx * (W / 2 - 0.05), sy * (D / 2 - 0.05), 0)
            x, y = sx * (W / 2 - 0.03), sy * (D / 2 - 0.03)
            base += strap(iron, [(x, sy * D / 2, F), (x, sy * D / 2, H)], (0, sy, 0), 0.064, 20 + sx + 3 * sy)
            base += strap(iron, [(sx * W / 2, y, F), (sx * W / 2, y, H)], (sx, 0, 0), 0.064, 30 + sx + 3 * sy)
    for sy in (-1, 1):
        for x in (-0.24, 0.24):
            base += strap(iron, [(x, sy * D / 2, F), (x, sy * D / 2, H)], (0, sy, 0), 0.066, 40 + sy + int(x * 9))
        for z, k in ((F + 0.028, 0), (0.175, 1)):  # cross straps lie over the uprights
            y = sy * (D / 2 + 0.006)
            base += strap(iron, [(-W / 2 + 0.012, y, z), (0, y, z), (W / 2 - 0.012, y, z)], (0, sy, 0), 0.046, 50 + sy + k, rivets=0.24)
    for sx in (-1, 1):
        base += strap(iron, [(sx * (W / 2 + 0.006), -D / 2 + 0.012, F + 0.028), (sx * (W / 2 + 0.006), 0, F + 0.028), (sx * (W / 2 + 0.006), D / 2 - 0.012, F + 0.028)], (sx, 0, 0), 0.046, 56 + sx, rivets=0.17)
        x = sx * W / 2  # drop handle on two bosses
        for y in (-0.105, 0.105):
            base += s.lathe([(0.038, 0), (0.038, 0.01), (0.02, 0.028), (0, 0.032)], verd, 7, lo_seg=8, hi_seg=32, soften=1).at(ry=90 * sx).at(x - sx * 0.002, y, 0.33)
        base += s.tube([(x + sx * 0.022, -0.105, 0.33), (x + sx * 0.05, -0.095, 0.27), (x + sx * 0.062, 0, 0.235), (x + sx * 0.05, 0.095, 0.27), (x + sx * 0.022, 0.105, 0.33)], 0.0165, iron, 8 + sx, lo_seg=5, lo_steps=6, bumps=0.002, freq=40)

    # the lock: a lobed verdigris plate, gold escutcheon, keyhole
    cz, fy = 0.308, -D / 2 - 0.006
    carve = s.carve(s.rays(0.055, 0.098, 18), depth=0.004)
    plate = s.lathe([(0.128, 0), (0.128, 0.014), (0.112, 0.022), (0.104, 0.017), (0.058, 0.017), (0.05, 0.028), (0.026, 0.03), (0, 0.03)], verd, 2, lo_seg=24, hi_seg=144, soften=1, res=0.0025,
                    disp=lambda th, a, v: -0.004 * carve(v[:, 0], v[:, 1]) * (v[:, 2] > 0.012))

    def lobes(v):
        k = 1 + 0.11 * np.cos(np.arctan2(v[:, 1], v[:, 0]) * 6) * s.smooth(np.hypot(v[:, 0], v[:, 1]), 0.06, 0.12)
        return v * np.stack([k, k * 1.05, k * 0 + 1], 1)
    base += plate.warp(lobes).at(rx=90).at(0, fy, cz)
    for i in range(6):
        a = i * math.pi / 3
        base += s.rivet(gold, 0.014, 0.011).at(rx=90).at(math.cos(a) * 0.118, fy - 0.017, cz + math.sin(a) * 0.124)
    base += ring(gold, (0, 0, 0), 0.04, 0.009, 3).at(rx=90).at(0, fy - 0.031, cz)
    base += s.lathe([(0.016, 0), (0.014, 0.004), (0, 0.004)], black, 1, lo_seg=8, hi_seg=32, soften=0).at(rx=90).at(0, fy - 0.029, cz + 0.008)
    base += s.block((0.011, 0.008, 0.032), black, 2, r=0.003, wear=0, chips=0, res=0.003, cuts=(0, 0, 0)).at(0, fy - 0.030, cz - 0.014)

    # what it holds: coin and shell, an astrolabe, a ship's bell, dividers, chain
    base += hoard(W - 0.15, D - 2 * T - 0.015, 0.17).at(z=0.21)
    astro = ring(gold, (0, 0, 0), 0.098, 0.013, 4, 10) + ring(gold, (0, 0, 0), 0.05, 0.006, 5, 8).hi_only()
    for a in (0, 90):
        astro += s.tube([(-0.095, 0, 0), (0, 0, 0), (0.095, 0, 0)], 0.008, gold, a, lo_seg=4, lo_steps=2).at(rz=a + 20)
    base += astro.at(rx=52).at(-0.25, 0.03, 0.43, rz=14)
    bell = s.lathe([(0, 0.1), (0.035, 0.115), (0.05, 0.09), (0.056, 0.035), (0.078, 0.0), (0.066, 0.0), (0.045, 0.04), (0, 0.08)], verd, 9, lo_seg=10, hi_seg=64, soften=1)
    base += (bell + ring(verd, (0, 0, 0), 0.02, 0.007, 6, 6).at(rx=90).at(z=0.128).hi_only()).at(ry=-58).at(0.27, 0.0, 0.405, rz=-18)
    for i, x in enumerate((-0.028, 0.028)):
        base += s.tube([(0.06, 0.02, 0.425), (0.06 + x, -0.07, 0.41), (0.06 + x * 0.9, -0.15, 0.375)], [0.011, 0.008, 0.003], gold, 70 + i, lo_seg=4, lo_steps=3)
    for i in range(4):
        c = (0.075 + i * 0.043, 0.13 - 0.006 * i * i, 0.392 - 0.003 * i * i)
        base += ring(iron, (0, 0, 0), 0.028, 0.0085, 80 + i, 6).at(s=1).warp(lambda v: v * (1.25, 0.8, 1)).at(rx=20 + 60 * (i % 2)).at(*c, rz=-12 * i)

    # sand banked against the foot, barnacles on the low faces
    base += bank((1.36, 0.9, 0.068), 5, (0.05, 0.05))
    low = lambda p, n: (np.abs(n[:, 2]) < 0.5) * s.smooth(0.24 - p[:, 2], 0, 0.14) * (p[:, 2] > 0.05)
    walls = Piece(base.hi[:12])
    base += s.scatter(walls, lambda i: s.barnacles(mat('barnacle'), 30 + i, 8, 0.019, 0.055), 11, 5, low, (0.7, 1.3), sink=0.001, gap=0.11).hi_only()

    # lid: cambered oak on shaped end boards, iron lattice over it
    ye = D / 2
    rise = lambda y: 0.055 * (1 - (y / ye) ** 2)
    z0 = H + 0.006
    ztop = lambda y: z0 + 0.1 + rise(y)
    for sy in (-1, 1):
        lid += s.plank(W - 0.02, 0.078, T, oak[0], 100 + sy, cuts=1).at(0, sy * (ye - T / 2), z0 + 0.039)
    for sx in (-1, 1):
        prof = np.array([(y, ztop(y) - 0.028) for y in np.linspace(-ye + 0.004, ye - 0.004, 9)] + [(ye - 0.004, z0 + 0.003), (-ye + 0.004, z0 + 0.003)])[::-1]
        lid += _slab(prof, T, oak[2], 110 + sx).at(sx * (W / 2 - T / 2), 0, 0)
    ys = np.linspace(-ye - 0.012, ye + 0.012, 5)
    for i in range(4):
        a, b = ys[i] + 0.002, ys[i + 1] - 0.002
        za, zb = ztop(max(a, -ye)), ztop(min(b, ye))
        lid += s.plank(W + 0.03, math.hypot(b - a, zb - za), 0.042, oak[i % 3], 120 + i, cuts=1).at(rx=90).at(rx=math.degrees(math.atan2(zb - za, b - a))).at(0, (a + b) / 2, (za + zb) / 2 - 0.021)
    yy = np.linspace(-ye + 0.015, ye - 0.015, 7)
    for i, x in enumerate((-W / 2 + 0.03, -0.24, 0.24, W / 2 - 0.03)):
        q = [(x, -ye - 0.014, z0 + 0.004), (x, -ye - 0.016, ztop(ye) - 0.018)] + [(x, y, ztop(y) + 0.002) for y in yy] + [(x, ye + 0.016, ztop(ye) - 0.018), (x, ye + 0.014, z0 + 0.004)]
        nn = [(0, -1, 0), (0, -0.85, 0.52)] + [(0, 0.11 * y / ye ** 2 / math.hypot(1, 0.11 * y / ye ** 2), 1 / math.hypot(1, 0.11 * y / ye ** 2)) for y in yy] + [(0, 0.85, 0.52), (0, 1, 0)]
        lid += strap(iron, q, nn, 0.066, 130 + i)
    lid += strap(iron, [(-W / 2 + 0.05, 0, ztop(0) + 0.01), (0, 0, ztop(0) + 0.01), (W / 2 - 0.05, 0, ztop(0) + 0.01)], (0, 0, 1), 0.06, 140, rivets=0.16)
    for sx in (-1, 1):
        for sy in (-1, 1):  # corner knobs: the outline from far off
            y = sy * (ye - 0.04)
            lid += s.lathe([(0.055, 0), (0.055, 0.012), (0.036, 0.04), (0, 0.05)], verd, 11, lo_seg=8, hi_seg=40, soften=1).at(sx * (W / 2 - 0.035), y, ztop(y) - 0.002)
    fl = -ye - 0.016
    lid += strap(verd, [(0, fl + 0.008, z0 + 0.075), (0, fl - 0.02, z0 + 0.035), (0, fl - 0.024, H - 0.03), (0, fl - 0.024, H - 0.062)], (0, -1, 0.05), 0.075, 150, rivets=0.0)
    lid += s.lathe([(0.026, 0), (0.026, 0.008), (0.018, 0.016), (0, 0.019)], gold, 13, lo_seg=8, hi_seg=40, soften=1, res=0.002).at(rx=90).at(0, fl - 0.032, H - 0.03)
    lid += s.scatter(Piece(lid.hi[4:6]), lambda i: s.barnacles(mat('barnacle'), 60 + i, 7, 0.014, 0.04), 4, 3, lambda p, n: s.up_mask(p, n) * (np.abs(p[:, 0]) > 0.3), (0.7, 1.2), sink=0.002, gap=0.15).hi_only()
    return dict(nodes={'base': (base, (0, 0, 0)), 'lid': (lid, (0, ye, H + 0.006))}, tris=4500, lod=1300)


def bank(size, seed, at=(0, 0)):
    """Sand drifted against the foot: warm like the floor, a ragged edge rather than a disc."""
    def ragged(v):
        k = 1 + 0.22 * s.noise(np.stack([v[:, 0] * 5, v[:, 1] * 5, v[:, 0] * 0 + seed], 1), seed)
        return v * np.stack([k, k, k * 0 + 1], 1)
    return s.drift(size, mat('sand', tint='#e3cba6'), seed, lo=(30, 3), lumps=0.45).warp(ragged).dens(0.4).at(*at, 0)


def conch(m, rose, size):
    """Queen conch lying along x, spire to -x: stepped whorls, a crown of knobs, pink mouth to the front, lip winged up."""
    U = [0, 0.08, 0.1, 0.17, 0.19, 0.27, 0.29, 0.38, 0.48, 0.58, 0.72, 0.86, 0.94, 1.0]
    R = lambda u: np.interp(u, U, [0.004, 0.06, 0.045, 0.11, 0.09, 0.175, 0.15, 0.235, 0.265, 0.235, 0.16, 0.085, 0.052, 0.034])
    us = np.linspace(0, 1, 101)
    few = np.array(U[:9] + [0.43, 0.53, 0.58, 0.65, 0.72, 0.79, 0.86, 0.93, 1.0])
    few.sort()  # small faces round the belly: the cull drops a big quad that sits half inside the cradle
    front = lambda th: np.maximum(np.cos(th + math.pi / 2), 0)

    def knobs(th, a, v):
        u = v[:, 2] + 0.5
        d = sum(h * np.exp(-((u - c) / w) ** 2) * np.maximum(np.cos(th * 8 + c * 9), 0) ** 4 for c, h, w in ((0.48, 0.13, 0.045), (0.375, 0.07, 0.03), (0.27, 0.048, 0.022), (0.17, 0.03, 0.018)))
        return d * (1 - front(th)) ** 0.3
    body = s.lathe(np.c_[R(us), us - 0.5], m, 3, hi_seg=160, lo_seg=32, soften=0, disp=knobs, lo_profile=np.c_[R(few), few - 0.5])
    for g in body.hi:  # the mouth: a long pink oval on the front
        th, u = np.arctan2(g.v[:, 1], g.v[:, 0]), g.v[:, 2] + 0.5
        g.tip = s.smooth(front(th) * np.exp(-((u - 0.68) / 0.26) ** 4), 0.55, 0.92) * 1.25

    def lip(nu, nt):
        rings = []
        for u in np.linspace(0.4, 0.93, nu):
            k = max(math.sin(math.pi * (u - 0.4) / 0.53), 0.0) ** 0.55
            t = np.linspace(0, 1, nt)
            th = math.radians(-156) - t * 0.4 * k
            r = R(u) * 0.9 + 0.27 * k * t * (1 + 0.09 * np.cos(u * 40) * t)
            th2 = th + 0.25 * k * s.smooth(t, 0.6, 1.0)  # the rim rolls forward
            d = 0.024 / r  # thickness goes across the blade: closer than the cage bakes black
            ring = [np.stack([np.cos(a) * r, np.sin(a) * r, np.full(nt, u - 0.5)], 1) for a in (th2 - d, th2 + d)]
            rings.append(np.concatenate([ring[0], ring[1][::-1]]))
        g = s._loft(np.array(rings), rose)
        g.loc = g.v.copy()
        return g
    p = body + Piece([lip(40, 30)], [lip(10, 6)])
    for g in p.lo:  # triangles: the cull counts a quad bent round a knob as hidden by itself
        q, none = g.f, -np.ones((len(g.f), 1), int)
        g.f = np.concatenate([np.c_[q[:, [0, 1, 2]], none], np.c_[q[:, [0, 2, 3]], none]])
        g.uv = np.concatenate([g.uv[:, [0, 1, 2, 2]], g.uv[:, [0, 2, 3, 3]]])
    for g in p.hi + p.lo:
        g.loc = g.loc * size * 0.22 + 0.012 * s.noise(g.v * 9, 2)[:, None]  # a few wandering bands, not corrugation
    return p.at(ry=90, s=size)


def spiral(x, z, cx, cz, R, pitch, w, turn=1):
    """Our own wound line: an Archimedean groove with a round eye."""
    r, th = np.hypot(x - cx, z - cz), np.arctan2(z - cz, (x - cx) * turn)
    d = np.abs(((r / pitch - th / (2 * math.pi)) % 1) - 0.5) * pitch
    return np.maximum(s.smooth(w - d, 0, w * 0.55) * s.smooth(R - r, 0, 0.012), s.smooth(w * 1.4 - r, 0, w * 0.6))


def conch_stone():
    warm = '#ffdca8'
    face = mat('limestone', sand=0.25, algae=0.32, pink=0.2, tint=warm, pigment='#c4741f', glow=('#ffa526', 1.0), glow_from='cav')
    foot = mat('limestone', sand=0.45, algae=0.3, pink=0.3, tint=warm)
    W, T, H, z0 = 0.66, 0.23, 1.30, 0.11
    st = s.block((W, T, H), face, 1, r=0.05, wear=0.012, chips=0.028, res=0.0052, cuts=(5, 2, 13))
    g = st.hi[0]
    x, y, z = g.v[:, 0].copy(), g.v[:, 1].copy(), g.v[:, 2].copy()
    front, back = s.smooth(-y, T / 2 - 0.045, T / 2 - 0.02), s.smooth(y, T / 2 - 0.045, T / 2 - 0.02)
    lat = lambda a, b: np.maximum(*[s.smooth(0.009 - np.abs(((a * k + b) % 0.11) - 0.055), 0, 0.005) for k in (-1, 1)])
    box = lambda x0, z1, z2: (np.abs(x) < x0) & (z > z1) & (z < z2)
    glow = spiral(x, z, 0, 0.23, 0.228, 0.078, 0.019)
    trim = np.maximum.reduce([s.rays(0.245, 0.292, 26, (0, 0.23))(x, z), s.lines(-0.09, -0.27, w=0.01)(x, z) * (np.abs(x) < 0.27),
                              s.waves(0.165, 0.11, -0.18)(x, z) * box(0.25, -0.25, -0.11), lat(x, z) * box(0.23, -0.54, -0.31)])
    glow_b = spiral(-x, z, 0, 0.25, 0.17, 0.07, 0.017)
    trim_b = np.maximum.reduce([s.waves(0.165, 0.11, -0.08)(x, z) * box(0.25, -0.15, 0.0), s.waves(0.165, 0.11, -0.26)(x, z) * box(0.25, -0.33, -0.18)])
    d = front * np.maximum(glow * 0.022, trim * 0.013) - back * np.maximum(glow_b * 0.02, trim_b * 0.012)
    g.v[:, 1] += d
    g.cav = np.maximum(front * np.maximum(glow, trim * 0.27), back * np.maximum(glow_b, trim_b * 0.27))

    def shape(v):
        t = np.clip(v[:, 2] / H + 0.5, 0, 1)
        out = v * np.stack([1 - 0.2 * t, 1 - 0.22 * t, t * 0 + 1], 1)
        out[:, 0] += 0.022 * s.noise(np.stack([v[:, 2] * 7, v[:, 0] * 2, v[:, 0] * 0], 1), 7) * np.abs(v[:, 0]) / (W / 2)  # a weathered outline
        out[:, 2] -= 0.09 * s.smooth(v[:, 0], 0.13, 0.33) * s.smooth(v[:, 2], 0.38, 0.62)  # one shoulder broken away
        out[:, 2] += s.smooth(v[:, 2], H / 2 - 0.22, H / 2) * (0.13 * (v[:, 0] / (W / 2)) ** 2 - 0.045)  # two shoulders cradle the shell
        return out
    base = st.warp(shape).at(z=z0 + H / 2)
    top = z0 + H - 0.045
    base += conch(mat('shell', algae=0.05, tint='#ffbd86'), mat('bone', tint='#ff6a6e', wear=0.4), 0.72).at(0.0, 0.0, top + 0.11, ry=-13)
    base += s.block((0.94, 0.54, 0.15), foot, 5, r=0.03, chips=0.04, wear=0.012, cuts=(6, 3, 1), relief=s.carve(s.within(s.waves(0.14, 0.07, 0.0), -0.4, 0.4, -0.05, 0.05), depth=0.012)).at(z=0.07)
    base += s.block((0.34, 0.24, 0.14), foot, 8, r=0.03, chips=0.02, cuts=(2, 1, 1)).at(z=top)  # a wedge stone: no daylight under the shell
    for i, (bx, by, bz, size, rz, ry) in enumerate(((-0.53, -0.17, 0.05, (0.22, 0.17, 0.13), 34, 14), (0.55, 0.06, 0.04, (0.17, 0.2, 0.11), -22, -18), (0.36, -0.36, 0.02, (0.13, 0.11, 0.08), 61, 9))):
        base += s.block(size, foot, 40 + i, r=0.03, chips=0.035, wear=0.012, cuts=(2, 2, 1), res=0.007).at(ry=ry).at(bx, by, bz, rz=rz)
    base += bank((1.35, 0.92, 0.075), 9, (-0.02, 0.07))
    base += s.sponge_tubes(0.2, mat('sponge'), 3, n=4, r=0.028, lo_seg=6).at(0.37, -0.17, 0.13)
    base += s.coral_brain((0.17, 0.15, 0.1), mat('coral_violet'), 6, lo=(9, 4)).at(-0.34, 0.15, 0.13)
    base += s.scatter(Piece(base.hi[:1]), lambda i: s.barnacles(mat('barnacle'), i, 8, 0.015, 0.05), 9, 4, lambda p, n: s.shelter_mask(0.6)(p, n) * (p[:, 2] > 0.16) * ((np.abs(n[:, 1]) < 0.5) | (p[:, 2] < 0.3)), (0.7, 1.25), sink=0.001, gap=0.11).hi_only()
    base += s.scatter(Piece(base.hi[3:4]), lambda i: s.barnacles(mat('barnacle'), 70 + i, 7, 0.014, 0.045), 5, 8, s.shelter_mask(0.2), (0.7, 1.2), sink=0.001, gap=0.12).hi_only()
    return dict(nodes={'base': (base, (0, 0, 0))}, tris=3500, lod=1000, emissive=True, glow=1.7)


ASSETS = {'strongbox': strongbox, 'conch-stone': conch_stone}
if __name__ == '__main__':
    pick, sheet_only = s.only(ASSETS)
    for i in pick:
        if not sheet_only:
            s.reset()
            s.build(i, **ASSETS[i]())
        s.sheet(i)
