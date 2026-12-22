"""The sunken stone ball court, assembled from baked modules (sea_lib.assemble).
From the worktree root: TIDE_OUT=deep bash .scratch/blend.sh tools/forge/deep-ballcourt.py --only ballcourt   (add --sheet: sheet only)
Blender space: long side on y (26 m), banks at +-x (16 m), sea bed at z = 0. The middle |x| < 4.5, |y| < 7 holds only flush floor."""
import math
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sea_lib as s  # noqa: E402
from sea_lib import mat, put  # noqa: E402

RED = '#a8260f'


def spiral(cx, cz, pitch, R, turn=1):
    def f(x, z):
        r, th = np.hypot(x - cx, z - cz), np.arctan2(z - cz, x - cx)
        m = (r / pitch - turn * th / (2 * math.pi)) % 1
        return s.smooth(0.24 - np.abs(m - 0.5), 0, 0.08) * (r < R) * (r > 0.035)
    return f


def lattice(p, w, x1, z0, z1):
    def f(x, z):
        out = 0
        for q in (x + z, x - z):
            d = (q / p) % 1
            out = np.maximum(out, 1 - s.smooth(np.minimum(d, 1 - d) * p, w * 0.5, w))
        return out * ((np.abs(x) < x1) & (z > z0) & (z < z1))
    return f


def frame(x1, z0, z1, w=0.032):
    return [s.within(s.lines(-x1, x1, w=w, axis=0), -x1 - w, x1 + w, z0, z1), s.within(s.lines(z0, z1, w=w), -x1, x1, z0 - w, z1 + w)]


def slab(kind, m, seed):
    """2.4 m carved stela, centred for carving, then stood on z = 0. Each kind has its own broken top."""
    def band(z, h=0.3, pitch=0.42):
        return s.within(s.waves(pitch, h, z0=z), -0.54, 0.54, z - h * 0.62, z + h * 0.62)
    if kind == 'wave':
        art = [band(0.52, 0.34), band(0.04, 0.34), band(-0.44, 0.34), s.within(s.lines(0.28, -0.2, -0.7, w=0.022), -0.6, 0.6, -0.8, 0.4)]
    elif kind == 'spiral':
        art = [spiral(0, 0.2, 0.17, 0.40), s.rays(0.45, 0.64, 16, c=(0, 0.2)), band(-0.66)]
    else:
        art = [lattice(0.36, 0.034, 0.52, -0.42, 0.78), s.within(s.lines(-0.47, w=0.028), -0.6, 0.6, -0.6, 0), band(-0.72)]
    g = s.block((1.4, 0.3, 2.4), m, seed, r=0.035, wear=0.016, chips=0.028, relief=s.carve(*art, *frame(0.6, -0.98, 0.9), depth=0.042), side='-y', cuts=(6, 1, 9), res=0.021)

    def shape(v):
        v = v.copy()
        x, z = v[:, 0], v[:, 2]
        top = s.smooth(z, 0.55, 1.2)
        if kind == 'wave':
            drop = 0.34 * (x / 0.7) ** 2
        elif kind == 'spiral':
            drop = 0.24 * s.smooth(np.abs(x), 0.22, 0.34) - 0.04
        else:
            drop = 0.2 + 0.2 * x / 0.7 + 0.07 * np.sin(x * 11 + 1)
        v[:, 2] = z - drop * top
        v[:, 0] = x * (1.04 - 0.11 * (z + 1.2) / 2.4)  # tapers upward
        return v
    return g.warp(shape).at(z=1.2)


def hoop(m, seed):
    """Stone ring, axis z, 0.78 m outer radius: sun rays cut into both faces."""
    c = np.array([(0.42, -0.1), (0.48, -0.17), (0.72, -0.17), (0.78, -0.1), (0.78, 0.1), (0.72, 0.17), (0.48, 0.17), (0.42, 0.1), (0.42, -0.1)])
    dense = s.resample(np.c_[c, c[:, 0] * 0], 100)[:, :2]
    seen = {}

    def cut(th, sv, v):
        rr, flat = np.hypot(v[:, 0], v[:, 1]), np.abs(v[:, 2]) > 0.145
        rays = s.smooth(np.sin(th * 18), 0.1, 0.55) * s.smooth(rr, 0.54, 0.57) * (rr < 0.70)
        ring = 1 - s.smooth(np.abs(rr - 0.505), 0.012, 0.028)
        rim = s.smooth(np.sin(th * 12 + v[:, 2] * 34), 0.55, 0.85) * (rr > 0.765)
        seen['cav'] = np.maximum(np.maximum(rays, ring) * flat, rim)
        return -0.028 * seen['cav']
    p = s.lathe(dense, m, seed, lo_seg=18, hi_seg=150, soften=0, disp=cut, lo_profile=c, lo_push=False)
    p.hi[0].cav = seen['cav']
    return p


def marker(m, seed):
    """Flush floor disc (0.8 m radius, 9 cm): spiral inside a sun ring."""
    c = np.array([(0.84, -0.02), (0.82, 0.07), (0.76, 0.09), (0.0, 0.09)])
    dense = np.concatenate([s.resample(np.c_[c[:3], np.zeros(3)], 8)[:, :2], s.resample(np.c_[c[2:], np.zeros(2)], 80)[1:, :2]])
    seen = {}
    art = s.carve(spiral(0, 0, 0.14, 0.38), s.rays(0.45, 0.68, 14))

    def cut(th, sv, v):
        rr, up = np.hypot(v[:, 0], v[:, 1]), v[:, 2] > 0.085
        ring = 1 - s.smooth(np.abs(rr - 0.71), 0.01, 0.025)
        seen['cav'] = np.maximum(art(v[:, 0], v[:, 1]), ring) * up
        return -0.022 * seen['cav']
    p = s.lathe(dense, m, seed, lo_seg=20, hi_seg=160, soften=0, disp=cut, lo_profile=c, lo_push=False)
    p.hi[0].cav = seen['cav']
    return p


def ballcourt():
    stone = dict(algae=0.5, pink=0.36, pigment=RED)
    bank_m = mat('coral_stone', tint='#fff0c8', **stone)
    slab_m = mat('coral_stone', tint='#ffe6bc', **stone)
    floor_m = mat('coral_stone', algae=0.25, pink=0.12, sand=0.05, tint='#806444')
    grow = [mat('barnacle', algae=0.35, pink=0.5, tint='#e8b890'), mat('coral_red'), mat('sponge')]
    m = {}

    def crust(p, n, seed, z=0.3):  # bake-only barnacles low on sheltered faces
        return p + s.scatter(p, lambda i: s.barnacles(grow[0], seed + i, 6, 0.022, 0.09, hi_seg=12, rows=5), n, seed, lambda q, nr: s.shelter_mask(z)(q, nr) * (nr[:, 1] > -0.5), (0.6, 1.2), sink=0.007).hi_only()

    for k, kind in enumerate(('wave', 'spiral', 'lattice')):
        m[kind] = crust(slab(kind, slab_m, 3 + k), 3, 40 + k, 0.7).dens(1.3)
    m['step'] = crust(s.block((1.8, 1.2, 0.46), bank_m, 7, r=0.035, wear=0.018, chips=0.035, relief=s.carve(s.within(s.waves(0.45, 0.28), -0.9, 0.9, -0.17, 0.17), depth=0.035), cuts=(3, 1, 1), res=0.021), 3, 50)
    m['rubble'] = crust(s.block((0.92, 0.88, 0.48), bank_m, 9, r=0.05, wear=0.03, chips=0.05, res=0.022), 2, 60)
    m['pave'] = s.block((1.42, 1.36, 0.14), floor_m, 11, r=0.035, wear=0.008, chips=0.04, cuts=(2, 2, 0), res=0.022).warp(
        lambda v: v * np.stack([1 + 0.07 * np.sin(v[:, 1] * 3.1 + 1), 1 + 0.07 * np.sin(v[:, 0] * 2.7), v[:, 0] * 0 + 1], 1)).dens(0.8)
    m['hoop'] = hoop(mat('coral_stone', tint='#ffe2b8', **stone), 13)
    m['marker'] = marker(mat('coral_stone', tint='#e8d2b4', algae=0.1, pigment=RED), 15).dens(0.8)
    sand_m = mat('sand', tint='#b8996f')
    m['sand'] = s.drift((3.0, 2.0, 0.34), sand_m, 4, lo=(16, 4), lumps=0.3, power=1.1).dens(0.35)
    g = m['sand'].hi[0]  # ripples, so a drift does not read as a smooth pale pillow
    g.push(0.016 * s.noise(np.stack([g.v[:, 0] * 2 + 0.6 * s.noise(g.v * 1.6, 3), g.v[:, 1] * 11, g.v[:, 0] * 0], 1), 7))
    m['brain'] = s.coral_brain((0.85, 0.8, 0.5), mat('coral_gold'), 5, ridge=0.014, pitch=0.06, lo=(12, 5), hi=(120, 60)).dens(0.7)
    m['branch'] = s.coral_branch(0.95, grow[1], 6, levels=3, r=0.05, lo_tris=420, voxel=0.011).dens(0.6)
    m['sponge'] = s.sponge_tubes(0.85, grow[2], 8, n=5, r=0.085, hi_seg=28, res=0.014).dens(0.6)

    rng = np.random.default_rng(21)
    out = []
    TINTS = ('#ffffff', '#f2eadc', '#fff4e4', '#e6e8da', '#f8e6d4')

    def add(mod, x, y, z, **k):
        k.setdefault('tint', TINTS[rng.integers(len(TINTS))])
        out.append(put(mod, x, y, z, **k))

    def jit(a):
        return float(rng.uniform(-a, a))

    for side in (-1, 1):  # -1: the bank at -x, facing +x
        face = 90 if side < 0 else -90  # turns a module's -y face toward the court
        for i in range(12):
            y = -9.9 + i * 1.8
            end = abs(y) > 8
            if not (end and i in ((0,) if side < 0 else (11,))):  # one stone gone at opposite ends
                add('step', side * (5.6 + jit(0.05)), y + jit(0.03), 0.19 + jit(0.025), rz=face + jit(2.5 if not end else 9), ry=jit(1.2), mirror=bool(i % 2))
            add('step', side * 6.78, y + 0.5 + jit(0.06), 0.18, rz=face + 180 + jit(3), mirror=bool(i % 2))  # lower back course
            if not (end and i in ((11,) if side < 0 else (0, 1))):
                add('step', side * (6.75 + jit(0.06)), y + jit(0.05), 0.63 + jit(0.02), rz=face + jit(2 if not end else 8), mirror=not i % 2)
        for y in (-11.3, 11.3):  # broken bank ends
            for x, z, k in ((5.5, 0.12, 1.1), (6.7, 0.18, 1.2), (6.4, 0.55, 0.85), (7.4, 0.05, 0.9)):
                add('rubble', side * x + jit(0.2), y + jit(0.4), z, rz=jit(60), rx=jit(14), ry=jit(14), s=k)
        for i in range(7):  # fallen stones behind the bank
            add('rubble', side * (7.55 + jit(0.2)), -10 + i * 3.3 + jit(0.8), 0.06 + jit(0.06), rz=jit(90), rx=jit(22), ry=jit(22), s=float(rng.uniform(0.8, 1.05)))

    # six slabs: (kind, side, y, lean back, sideways tilt)
    for i, (kind, side, y, lean, roll) in enumerate((('wave', -1, -7.0, 11, 2), ('spiral', -1, -3.3, 17, -4), ('lattice', -1, 5.4, 9, 6),
                                                     ('lattice', 1, -5.3, 13, -3), ('wave', 1, 3.5, 24, -7), ('spiral', 1, 7.3, 10, 3))):
        add(kind, side * 5.98, y, 0.36, rx=-lean, ry=roll, rz=90 if side < 0 else -90, mirror=i > 2 and kind != 'spiral', tint='#ffffff' if i % 2 else '#f6ecdd')

    # standing hoop on its pier at +x (ring plane across the court's length, hole along y)
    for i in range(6):
        add('rubble', 6.55 + jit(0.04), jit(0.04), 0.9 + i * 0.44, rz=jit(5) + 90 * (i % 2), s=(1.05, 1.0, 0.96))
    add('rubble', 6.5, 0.0, 3.41, rz=4, s=(1.2, 1.2, 0.55))
    add('hoop', 5.38, 0.0, 2.5, rx=90, tint='#ffffff')
    add('rubble', 6.02, 0.0, 2.5, s=(0.9, 0.5, 0.8), tint='#f8e6d4')  # the tenon that holds it
    # -x: snapped pier, ring fallen against the step
    for i in range(3):
        add('rubble', -6.6 + jit(0.08), jit(0.08), 0.9 + i * 0.41, rz=jit(9) + 90 * (i % 2), ry=(i == 2) * 7)
    add('hoop', -5.32, 1.0, 0.37, ry=19, rx=-4, rz=33, tint='#f2eadc')
    add('rubble', -5.25, -1.0, 0.14, rz=38, rx=12, s=0.85)
    add('rubble', -7.3, 0.9, 0.2, rz=12, ry=-28)

    # end posts that frame the court
    for k, (x, y, n) in enumerate(((-5.4, -12.3, 4), (5.4, -12.3, 2), (-5.4, 12.3, 2), (5.4, 12.3, 5))):
        for i in range(n):
            add('rubble', x + jit(0.05), y + jit(0.05), 0.18 + i * 0.41, rz=jit(10) + 90 * (i % 2), s=1.1 - 0.05 * i)
        add('rubble', x + (1.0 if x < 0 else -1.0), y + jit(0.4), 0.08, rz=jit(90), rx=jit(30), s=0.8)

    # broken paving: courses of uneven length, whole down the middle, ragged toward banks and ends
    y = -11.7
    while y < 11.7:
        deep = float(rng.uniform(0.8, 1.15))
        y += 1.36 * deep / 2
        x = -4.95 + jit(0.35)
        while x < 4.6:
            wide = float(rng.uniform(0.8, 1.2))
            cx = x + 1.42 * wide / 2
            x += 1.42 * wide + 0.02
            edge = max(abs(cx) / 5.0, abs(y) / 12.0)
            if abs(cx) > 4.55 or rng.random() < 0.03 + 1.1 * max(edge - 0.55, 0) or any(math.hypot(cx, y - q) < 0.75 for q in (-4.6, 0, 4.6)):
                continue
            far = edge > 0.6
            add('pave', cx + jit(0.03), y + jit(0.04), -0.022 + jit(0.014), rz=180 * int(rng.integers(2)) + jit(7 if far else 2.5), rx=jit(1.6 if far else 0.4), ry=jit(1.6 if far else 0.4),
                s=(wide, deep, 1.0), tint=('#ffffff', '#f2eee2', '#e9e6da', '#fbf0e0')[rng.integers(4)])
        y += 1.36 * deep / 2 + 0.02
    for y in (-4.6, 0.0, 4.6):
        add('marker', 0, y, -0.015, rz=jit(180), tint='#ffffff')

    for x, y, k, rz, h in ((-7.6, -6, 1.2, 90, 1.3), (7.55, -8, 1.1, 85, 1.2), (7.6, 4, 1.25, 95, 1.4), (-7.55, 7, 1.2, 80, 1.1), (-5.1, -8.8, 0.8, 95, 0.55), (5.1, 9.0, 0.85, 82, 0.6),
                           (5.15, -2.2, 0.8, 90, 0.5), (-5.1, 3.0, 0.9, 92, 0.55), (-2.6, -12.1, 1.1, 10, 0.55), (2.2, 12.2, 1.2, -15, 0.6), (3.8, -11.0, 0.8, 40, 0.5), (-3.9, 10.6, 0.85, -35, 0.5)):
        add('sand', x, y, -0.035, rz=rz, s=(k, min(k, 1.0), h), tint='#ffffff')
    for w, x, y, z, k in (('brain', -7.4, -3.2, -0.02, 1.2), ('brain', 7.3, 9.9, -0.02, 1.25), ('brain', 6.9, -5.6, 0.82, 0.9), ('brain', -2.9, 12.2, -0.03, 0.9), ('brain', 4.7, -11.9, -0.02, 1.0),
                          ('branch', -7.45, 3.6, 0.0, 1.25), ('branch', 7.4, -2.6, 0.0, 1.2), ('branch', -6.9, -10.4, 0.1, 1.0), ('branch', 6.95, 6.0, 0.82, 0.85), ('branch', 3.4, 12.3, -0.02, 0.95), ('branch', -6.9, 8.6, 0.82, 0.9),
                          ('sponge', -7.0, -5.0, 0.82, 1.0), ('sponge', 7.35, 1.9, 0.0, 1.25), ('sponge', -5.0, -11.4, -0.02, 0.95), ('sponge', 6.9, -10.0, 0.82, 0.85), ('sponge', -7.4, 10.2, 0.0, 1.2), ('sponge', 6.6, 0.0, 3.5, 0.55)):
        add(w, x, y, z, rz=jit(180), s=k, tint='#ffffff', lod=k >= 0.9)
    for x, y, k in ((-5.55, -6.0, 0.55), (-5.6, 6.4, 0.65), (5.55, -4.2, 0.5), (5.6, 8.2, 0.6), (-5.55, -2.2, 0.45), (5.55, 2.4, 0.5)):
        add('brain', x, y, 0.4, rz=jit(180), s=k, tint='#ffffff', lod=False)
    for x, y in ((-5.15, -6.4), (-5.2, 8.4), (5.15, -9.6), (5.2, 1.8), (5.15, 6.0), (-5.15, -1.6)):
        add('sand', x, y, -0.045, rz=90 + jit(6), s=(float(rng.uniform(0.8, 1.2)), 0.55, 0.65), tint='#dcc4a2')
    for p in out:  # the fight floor stays open: nothing but flush floor in the middle 14 x 9 m
        v = p['fn'](np.concatenate([g.v for g in m[p['mod']].lo]))
        assert not ((np.abs(v[:, 0]) < 4.5) & (np.abs(v[:, 1]) < 7) & (v[:, 2] > 0.13)).any(), (p['mod'], v.mean(0))
    return dict(modules=m, puts=out, tris=26000, lod=7500, cap_kb=1500, lod_kb=480)


# (x, y, z, azimuth, elevation, metres); the first two are under water
LOOKS = {'ballcourt': [(0, -2, 1.2, 0, 13, 21), (0, 0, 0.8, 42, 27, 25), (-6.0, -7.0, 1.6, 74, 6, 2.2), (6.8, 3.0, 1.0, 62, 14, 7), (-6.0, 0.6, 1.0, 58, 20, 5), (5.6, 0.0, 2.0, -28, 8, 5.5)]}

ASSETS = {'ballcourt': ballcourt}
if __name__ == '__main__':
    pick, sheet_only = s.only(ASSETS)
    for i in pick:
        if not sheet_only:
            s.reset()
            s.assemble(i, **ASSETS[i]())
        s.sheet(i, looks=LOOKS[i])
