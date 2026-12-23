"""Two wrecks for the sea floor, set together from baked modules (sea.assemble): the 12 m dugout and the broken nao. From this folder:
    kiln run wrecks.py               bakes the modules
    kiln eval - < wrecks.py          sets the copies: <id>.glb and its LOD
Long side on y, front (prow, stern castle) at -y = +z in the game, sea bed at z = 0."""
import math

import kiln as k
import numpy as np
import sea as s
from sea import Piece, mat, moved, put

RED = '#c4452c'


def skin(L, H, T, m, seed, cuts=8, zs=7, end=None, top=None, adze=0.003, cracks=4, relief=None, res=0.015, taper=0.16, shut=False, slots=False):
    """Slab of hull along x, H tall from z=0 (open below, where the other side joins), outside at y=-T/2.
    end(k): metres the +x end falls short at height level k (0..zs); top(i): height factor at length station i (0..cuts). Both are read
    between the low's own points, so high and low break along the same line. shut: a board, closed at z=0 and at the -x end too.
    slots: mortises along the top edge, where the gunwale took its stakes and lashings."""
    lev, sta = np.linspace(0, 1, zs + 1), np.linspace(0, 1, cuts + 1)
    E = np.array([end(k) for k in range(zs + 1)]) if end else np.zeros(zs + 1)
    P = np.array([top(i) for i in range(cuts + 1)]) if top else np.ones(cuts + 1)
    rng = np.random.default_rng(seed)
    crack = [(rng.uniform(0.1, 0.92) * H, rng.uniform(-0.5, 0.5) * L, rng.uniform(0.25, 0.6) * L, k) for k in range(cracks)]

    def shape(nx, nz, hi):
        a = np.linspace(0, 1, nx + 1) if hi else sta
        b = np.linspace(0, 1, nz + 1) if hi else lev
        sec = np.concatenate([np.stack([b, b * 0 + 1], 1), [(1.0, 0.0)], np.stack([b[::-1], b * 0 - 1], 1)])  # up the inside, over, down the outside
        A, K = np.meshgrid(a, np.arange(len(sec)), indexing='ij')
        zz, side = sec[K, 0], sec[K, 1]
        x = -L / 2 + A * (L - np.interp(zz, lev, E))
        h = H * np.interp(A, sta, P)
        t = np.where(end is not None, 0.42 + 0.58 * s.smooth((L / 2 - np.interp(zz, lev, E)) - x, 0, taper), 1.0)
        edge = np.maximum(zz * h - (h - T / 2), T / 2 - zz * h if shut else -1)
        rim = np.sqrt(np.clip(1 - np.clip(edge / (T / 2), 0, 1) ** 2, 0.0, 1)) if hi else np.where((zz > 0.999) | (shut & (zz < 0.001)), 0.75, 1.0)
        y = side * T / 2 * t * np.maximum(rim, 0.02)
        V = np.stack([x, y, zz * h - (0 if hi else 0.004) * (zz > 0.999)], 2)
        if end:  # close the torn end with a ragged edge
            V = np.concatenate([V, V[-1:] * (1, 0.04, 1) + (0.012, 0, 0)])
        if shut:
            V = np.concatenate([V[:1] * (1, 0.04, 1) - (0.003, 0, 0), V])
        g = s._loft(V, m, caps=False, loop=shut)
        g.pid = 0.4  # one log: every panel the same tone
        return g
    hi, lo = shape(int(L / res), int(H / res), True), shape(0, 0, False)
    lo.uv[..., 0] += 20.0 * (np.tile(np.arange(2 * zs + 2 + shut), cuts + bool(end) + shut) >= zs)[:, None]  # inside and outside pack as two islands
    v, out = hi.v, hi.v[:, 1] < 0
    x, z = v[:, 0], v[:, 2]
    row = np.floor(z / 0.085 + 0.25 * s.noise(np.stack([x * 2, z * 0, z * 0], 1), seed))
    u = (x / 0.17 + row * 0.37 + 0.5 * s.noise(np.stack([row * 3.1, x * 1.5, x * 0], 1), seed + 1)) % 1  # adze cuts, row by row
    f = ((z / 0.085 + 0.25 * s.noise(np.stack([x * 2, z * 0, z * 0], 1), seed)) % 1)
    d = -adze * np.where(out, 1.0, 1.7) * (1 - (2 * u - 1) ** 2) * (1 - (2 * f - 1) ** 4)
    d += 0.004 * s.fbm(v * (2.0, 7, 7), seed, 3) + 0.0018 * (np.abs(s.noise(np.stack([x * 2.2, v[:, 1] * 24, z * 55], 1), seed + 2)) - 0.35)
    for z0, x0, ln, k in crack:  # drying cracks along the grain
        w = np.clip(1 - np.abs(x - x0) / ln, 0, 1)
        d -= 0.016 * np.sqrt(w) * np.exp(-((z - z0 - 0.03 * s.noise(np.stack([x * 2.2, x * 0 + k, x * 0], 1), seed + 3)) / (0.002 + 0.005 * w)) ** 2)
    if relief:
        cav = np.clip(relief(x, z), 0, 1) * out * s.smooth(H - z, 0.0, 0.03)
        hi.cav = cav
        d = d * (1 - 0.6 * cav) - relief.depth * cav
    hi.loc = v + 9.0 * hi.pid
    hi.push(d)
    marks = []
    if slots:  # dark mortises laid into the top, unevenly spaced; a recess alone bakes pale (sand settles on its floor)
        tar, x = mat('wood_dark', pigment='#140b06', wear=0.0), -L / 2 + 0.14
        while x < L / 2 - 0.14:
            g = s.block((rng.uniform(0.09, 0.15), 0.036, 0.012), tar, seed, r=0.004, wear=0, chips=0, res=0.008).at(x, 0, H * np.interp(x / L + 0.5, sta, P) - 0.002).hi[0]
            g.cav = np.ones(len(g.v))
            marks.append(g)
            x += rng.uniform(0.16, 0.40)
    return Piece([hi, *marks], [lo])


def horn(P, W, H, m, seed, k_lo, carve_=None, seg_lo=8, res=0.017, hue=2.6, dome=0.0):
    """Bent timber through points P (y, z) in the x=0 plane: W wide in x, H thick in the plane, one value per point.
    carve_(d, c, side): recess from metres along, -1..1 across, and how flat the face looks sideways.
    dome: radius that rounds the first end off, where a flat cap would show one hard edge."""
    P, geos = np.asarray(P, float), []
    path3 = np.c_[P[:, 0] * 0, P]
    n_hi = int(np.linalg.norm(np.diff(P, axis=0), axis=1).sum() / res)
    for n, k in ((n_hi, 84), (k_lo, seg_lo)):
        q = s.curve(path3, n + 1)
        t = np.gradient(q, axis=0)
        t /= np.linalg.norm(t, axis=1, keepdims=True)
        N = np.stack([t[:, 0] * 0, t[:, 2], -t[:, 1]], 1)  # the outer side of the bend
        u = np.linspace(0, 1, n + 1)
        w, h = (np.interp(u, np.linspace(0, 1, len(a)), a) for a in (W, H))
        if dome:  # three rings of a quarter round, 30 degrees each: under shade_deg, so it stays smooth
            phi = np.radians((90, 60, 30))
            q = np.r_[q[0] - dome * np.sin(phi)[:, None] * t[0], q]
            t = np.r_[np.tile(t[0], (3, 1)), t]
            N = np.r_[np.tile(N[0], (3, 1)), N]
            w, h = (np.r_[x[0] - 2 * dome * (1 - np.cos(phi)), x] for x in (w, h))
        a = (np.arange(k) + 0.5) * 2 * math.pi / k
        e = hue if k > 20 else 4.0
        c, d = (np.sign(f(a)) * np.abs(f(a)) ** (2 / e) for f in (np.cos, np.sin))
        ring = q[:, None] + (c * w[:, None] / 2)[..., None] * (1, 0, 0) + N[:, None] * (d * h[:, None] / 2)[..., None]
        g = s._loft(ring, m, chart=1.2)
        g.pid = s._pid(seed)
        if k > 20:
            L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(q, axis=0), axis=1))])
            A, Cc, Dd = np.repeat(L - (L[3] if dome else 0), k), np.tile(c, len(q)), np.tile(d, len(q))
            g.loc = np.stack([A, Cc * np.repeat(w, k) / 2, Dd * np.repeat(h, k) / 2], 1) + 5.0 * g.pid
            dd = 0.004 * s.fbm(g.v * 6, seed, 3) + 0.0018 * (np.abs(s.noise(g.loc * (2.2, 40, 40), seed + 2)) - 0.35)
            if carve_:
                g.cav = np.clip(carve_(A, Dd, s.smooth(np.abs(Cc), 0.80, 0.97)), 0, 1)
                dd = dd - 0.014 * g.cav
            g.push(dd)
        geos.append(g)
    return Piece(geos[:1], geos[1:])


def pot(r, m, seed, lo=16):
    """Round-bellied jar, r = widest radius, painted shoulder and a carved wave belt."""
    k = r / 0.19
    pr = np.array([(0, 0), (0.085, 0), (0.10, 0.02), (0.165, 0.12), (0.19, 0.22), (0.165, 0.32), (0.105, 0.38), (0.092, 0.405), (0.112, 0.44), (0.124, 0.462), (0.104, 0.468), (0.080, 0.43), (0.070, 0.39), (0, 0.30)]) * k
    belt = s.waves(0.149 * k, 0.075 * k, 0.235 * k)
    on = lambda v: (v[:, 2] < 0.29 * k) * (np.hypot(v[:, 0], v[:, 1]) > 0.13 * k)
    p = s.lathe(pr, m, seed, hi_seg=150, lo_seg=lo, soften=2, res=0.008, disp=lambda th, a, v: 0.003 * s.noise(v * 9, 1) - 0.0055 * belt(th * r, v[:, 2]) * on(v))
    g = p.hi[0]
    z, th = g.v[:, 2] / k, np.arctan2(g.v[:, 1], g.v[:, 0]) % (2 * math.pi)
    g.tip = np.maximum(s.smooth(z, 0.292, 0.297) * s.smooth(0.33 - z, 0, 0.004), s.smooth(z, 0.165, 0.168) * s.smooth(0.18 - z, 0, 0.004)) * (np.hypot(g.v[:, 0], g.v[:, 1]) > 0.12 * k)
    g.cav = belt(th * r, g.v[:, 2]) * on(g.v)
    return p


def growth():
    """The living modules both wrecks share."""
    return {
        'sponge': s.sponge_tubes(0.46, mat('sponge'), 3, n=5, r=0.055, lo_seg=7, hi_seg=28, res=0.012),
        'coral': s.coral_branch(0.5, mat('coral_red'), 5, levels=4, r=0.034, lo_tris=330, stems=3, voxel=0.010),
        'brain': s.coral_brain((0.56, 0.5, 0.26), mat('coral_gold'), 6, ridge=0.012, pitch=0.05, lo=(12, 5), hi=(140, 70)),
    }


def sand(size, seed, lo=(15, 4)):
    d = s.drift(size, mat('sand', tint='#cfae8c'), seed, lo=lo, lumps=0.35, power=1.4).dens(0.45)
    g = d.hi[0]
    g.push(0.012 * s.noise(np.stack([g.v[:, 0] * 2.0 + 0.6 * s.noise(g.v * 1.6, 3), g.v[:, 1] * 11, g.v[:, 0] * 0], 1), 7))  # ripples
    return d


def canoa_modules():
    wood = dict(sand=0.22, algae=0.22)
    hull_m, dark = mat('wood_dark', pigment=RED, **wood), mat('wood_dark', **wood)
    loose, clay = mat('wood_dark', sand=0.15, algae=0.3), mat('clay', sand=0.25, algae=0.2)  # thwarts, paddles: pale driftwood glows in the sea
    L, H, T = 2.4, 1.1, 0.075
    zig = lambda x, z: np.maximum(1 - s.smooth(np.abs(np.abs(((x / 0.24) % 1) - 0.5) * 0.21 - 0.0525 - (z - 0.985)), 0.012, 0.020),
                                  1 - s.smooth(np.hypot(((x / 0.24) % 1 - 0.5) * 0.24, z - 1.022), 0.012, 0.019))
    band = s.carve(s.within(zig, -9, 9, 0.915, 1.05), s.lines(0.905, 1.062, w=0.009), depth=0.011)
    jag = [0.10, 0.34, 0.12, 0.42, 0.20, 0.52, 0.28, 0.46, 0.60]
    # 7.5 mm: at the default 15 the slanting strokes of the painted band step like a saw
    mods = {'skin': skin(L, H, T, hull_m, 1, cuts=10, zs=8, relief=band, slots=True, res=0.0075),
            'split': skin(L, H, T, hull_m, 2, cuts=10, zs=8, relief=band, slots=True, res=0.0075, end=lambda k: jag[k], top=lambda i: (1, 1, 1, 1, 0.97, 0.99, 0.9, 0.93, 0.8, 0.82, 0.62)[i], cracks=7)}
    for k in ('skin', 'split'):  # what grew on the outside, low down
        p = Piece(mods[k].hi)
        mods[k] += s.scatter(p, lambda i: s.barnacles(mat('barnacle'), i, 6, 0.017, 0.08, hi_seg=14, rows=5), 10, 7, lambda q, n: (n[:, 1] < -0.6) * (q[:, 2] > 0.2) * (q[:, 2] < 0.7) * (np.abs(q[:, 0]) < 1.05) + 1e-9, (0.7, 1.35), sink=0.002).hi_only()
    # prow: the log's end swept up into a breaking wave
    a = np.linspace(0, 1, 13)
    r, th = 0.44 - 0.33 * a ** 0.85, a * 2 * math.pi * 1.28
    P = [(0.42, 0.42), (0.05, 0.42), (-0.42, 0.50), (-0.80, 0.84), (-0.93, 1.22)] + [(-1.40 + q * math.cos(t), 1.60 + q * math.sin(t)) for q, t in zip(r, th)]
    n = len(P)
    W = [0.60, 0.60, 0.52, 0.36, 0.27] + list(np.linspace(0.25, 0.17, n - 5))
    G = [0.80, 0.80, 0.66, 0.40, 0.25] + list(np.linspace(0.20, 0.10, n - 5))
    stripes = lambda d, c, f: f * np.maximum(1 - s.smooth(np.abs(np.abs(c) - 0.55), 0.09, 0.15), (d < 1.3) * (d > 0.5) * (1 - s.smooth(np.abs(((c * 0.42 + d * 0.9) / 0.13) % 1 - 0.5) * 0.13, 0.014, 0.022)) * (np.abs(c) < 0.42))
    notch = lambda d, c, f: np.maximum(stripes(d, c, f), (c > 0.8) * (d > 1.0) * (1 - s.smooth(np.abs((d / 0.12) % 1 - 0.5) * 0.12, 0.012, 0.022)))
    prow = horn(P, W, G, hull_m, 4, 50, notch, seg_lo=10, dome=0.09)
    eye = P[-1]
    for sx in (-1, 1):  # guanin disc at the heart of the wave
        disc = s.lathe([(0, 0), (0.125, 0), (0.125, 0.012), (0.105, 0.022), (0.07, 0.014), (0.05, 0.028), (0, 0.036)], mat('gold', sand=0.1), 3, hi_seg=96, lo_seg=14, soften=1, res=0.003,
                       disp=lambda t_, a_, v: 0.003 * np.cos(t_ * 16) * (np.hypot(v[:, 0], v[:, 1]) > 0.07))
        prow += disc.at(ry=90 * sx).at(sx * 0.078, eye[0], eye[1])
    prow += s.scatter(prow, lambda i: s.barnacles(mat('barnacle'), i, 8, 0.016, 0.07, hi_seg=14, rows=5), 10, 5, lambda p, q: (p[:, 1] < -0.1) * (p[:, 2] > 0.12) * (p[:, 2] < 0.48) * (np.abs(q[:, 0]) > 0.5) + 1e-9, (0.8, 1.5), sink=0.002).hi_only()
    mods['prow'] = prow.dens(1.1).part(cage=0.03)  # barnacles stand past the default cage and baked black
    mods['stern'] = horn([(0.42, 0.42), (0.0, 0.42), (-0.45, 0.50), (-0.85, 0.72), (-1.12, 0.96)], [0.60, 0.60, 0.56, 0.50, 0.44], [0.80, 0.80, 0.56, 0.26, 0.15], hull_m, 6, 9, lambda d, c, f: stripes(d, c, f) * (d > 0.4), seg_lo=10, dome=0.09)
    mods['thwart'] = s.plank(1.35, 0.26, 0.055, loose, 8, cuts=2, splits=3)
    mods['jar'] = pot(0.27, clay, 1, lo=20)
    mods['bowl'] = s.lathe([(0, 0), (0.09, 0), (0.17, 0.06), (0.225, 0.15), (0.235, 0.16), (0.215, 0.165), (0.155, 0.075), (0, 0.03)], clay, 3, hi_seg=140, lo_seg=14, soften=2, res=0.008, disp=lambda t_, a_, v: 0.004 * np.cos(t_ * 28) * (v[:, 2] > 0.11))
    curl = lambda v: np.stack([np.sin(v[:, 0] / 0.27) * (0.27 - v[:, 1]), 0.27 - np.cos(v[:, 0] / 0.27) * (0.27 - v[:, 1]), v[:, 2]], 1)
    mods['shard'] = skin(0.40, 0.30, 0.022, clay, 9, cuts=4, zs=4, end=lambda k: (0.02, 0.10, 0.05, 0.14, 0.07)[k], top=lambda i: (0.7, 1, 0.8, 0.95, 0.6)[i], adze=0, cracks=0, res=0.004, taper=0.01).warp(curl)
    blade = [(-0.95, 0.018), (-0.35, 0.02), (0.05, 0.02), (0.22, 0.05), (0.42, 0.10), (0.62, 0.105), (0.80, 0.06), (0.88, 0.012)]
    mods['paddle'] = horn([(x, 0) for x, _ in blade], [2 * w for _, w in blade], [0.04, 0.04, 0.042, 0.034, 0.026, 0.024, 0.02, 0.012], loose, 12, 12, seg_lo=6, res=0.008)
    mods['sand'] = sand((2.6, 1.5, 0.30), 4)
    mods.update(growth())
    return mods


def canoa_places():
    L, H, half = 2.4, 1.1, 4.7

    def wrap(y0, side, k=0.98, dy=0.0, spread=0.0):
        """Module slab -> hull surface; `spread` opens the side outwards (a split hull sags apart)."""
        def f(v):
            y, q = y0 + v[:, 0] * k, np.clip(v[:, 2] / H, 0, 1.05)
            e = np.clip(np.abs(y) / half, 0, 1.1)
            w = 0.27 + 0.47 * (1 - e ** 2.6)
            d = 0.64 + 0.14 * (1 - e ** 2)
            p = q * 1.72
            nx, nz = d * np.sin(p), -w * np.cos(p)
            ln, o = np.hypot(nx, nz) + 1e-9, -v[:, 1]
            sag = spread * np.exp(-(y / 1.3) ** 2) * q ** 2
            return np.stack([side * (w * np.sin(p) + nx / ln * o + sag), y + dy, d * (1 - np.cos(p)) + nz / ln * o + 0.05 * e ** 4 + 0.14 * (e * q) ** 3 - 0.3 * sag], 1)
        return f
    ship = []
    for i in range(4):  # every other panel is mirrored end to end, so the grain runs on across each joint
        y0 = (i - 1.5) * L * 0.98
        for side in (-1, 1):
            broken = side > 0 and i in (1, 2)  # both torn ends point at y = 0
            f = wrap(y0, side, spread=0.16 if side > 0 else 0)
            bend = (lambda v, f=f: f(v * (-1, 1, 1))) if (i == 2 if broken else i % 2) else f
            ship.append(put('split' if broken else 'skin', bend=bend))  # one log: no tint, or the joints show
    ship += [put('prow', 0, -half + 0.02, 0.05), put('stern', 0, half - 0.02, 0.05, rz=180)]
    ship += [put('thwart', 0, -2.55, 0.60, rx=90, rz=2, s=(0.98, 1, 1)), put('thwart', 0.02, 1.9, 0.60, rx=90, rz=-3, tint='#e8dcc8'), put('thwart', -0.22, 0.05, 0.27, rx=80, ry=31, rz=12, s=0.9)]  # fallen: low end under the sand, high end on the side
    ship += [put('jar', -0.08, 2.6, 0.12, rx=8, ry=-6), put('jar', 0.05, 3.25, 0.13, s=0.82, rz=80, tint='#f2d6c4'), put('bowl', -0.1, -1.7, 0.09, rx=12), put('sand', 0.0, -3.2, 0.05, rz=90, s=(1.0, 0.8, 0.85)), put('sand', -0.05, 1.0, 0.02, rz=92, s=(1.1, 0.8, 0.8))]
    out = moved(ship, 0.0, 0.5, -0.07, rx=-1.0, ry=-9, rz=0)
    out += [put('split', 2.0, 0.9, 0.05, rx=80, rz=112, s=(0.8, 0.8, 0.8), bend=lambda v: v + np.c_[v[:, 0] * 0, 0.22 * (v[:, 2] - 0.5) ** 2, v[:, 0] * 0])]
    out += [put('jar', 1.05, -0.75, 0.20, rx=78, rz=35), put('jar', 2.05, -1.55, 0.13, rx=104, rz=-60, s=0.9, tint='#f0d8c6'), put('bowl', 1.75, 1.75, 0.0, rx=8, ry=-9), put('bowl', 1.25, -1.75, 0.10, rx=158, tint='#eed2c0')]
    rng = np.random.default_rng(6)
    for i in range(6):
        out.append(put('shard', 1.7 + rng.uniform(-0.6, 0.75), -1.5 + rng.uniform(-0.8, 0.7), 0.02, rx=rng.uniform(70, 100), ry=rng.uniform(-8, 8), rz=rng.uniform(0, 360), s=rng.uniform(0.8, 1.2), lod=i < 3))
    out += [put('paddle', -1.45, -1.2, 0.05, rz=14, ry=1), put('paddle', 0.62, 3.6, 0.52, rx=52, rz=8, ry=0, s=1.05)]
    for x, y, rz, k in ((-0.95, -2.2, 88, 1.1), (-0.95, 1.4, 94, 1.2), (0.92, 3.0, 84, 1.0), (0.95, -3.1, 95, 1.05), (0.0, -4.9, 10, 0.8), (-0.1, 5.7, -8, 0.85), (1.75, 0.4, 70, 0.8)):
        out.append(put('sand', x, y, -0.015, rz=rz, s=(k, min(k, 0.95), 0.9)))
    out += [put('sponge', -0.98, 3.35, 0.0, rx=0, ry=-8), put('sponge', 0.72, -4.35, 0.02, rz=140, s=0.85), put('coral', 0.98, 4.35, 0.0, rz=20, s=1.05), put('coral', -1.15, -3.7, 0.02, rz=200, s=0.85, tint='#ffe6d8'),
            put('brain', -1.12, 0.1, 0.0), put('brain', 1.0, 2.2, 0.02, rz=70, s=0.8), put('brain', -1.35, 0.62, -0.02, rz=30, s=0.8, tint='#ffe9c0', lod=False)]
    return out


# ---------- the nao: hull surface in ship metres, keel at z = 0, Y = -11 stern to 11 bow; each half is then turned and sunk as one ----------

SEC = s.curve([(0, 0, 0), (0.34, 0.015, 0), (0.70, 0.085, 0), (0.93, 0.25, 0), (1.0, 0.47, 0), (0.96, 0.70, 0), (0.89, 0.88, 0), (0.86, 1.0, 0), (0.84, 1.13, 0)], 120)[:, :2]
SEC_Q = np.linspace(0, 1.12, 120)


def shell_at(side, Y, q, off=0.0):
    """Hull point at girth q (0 keel, 1 sheer), `off` metres outside the frame line."""
    Y, q = np.broadcast_arrays(np.asarray(Y, float), np.asarray(q, float))
    e = np.abs(Y) / 11.0
    W = np.where(Y < 0, 1.55 + 1.65 * (1 - e ** 2.4), 3.2 * np.clip(1 - np.clip(e, 0, 0.997) ** 2.7, 0, 1) ** 0.75 + 0.06)
    D = 4.5 + np.where(Y < 0, 1.5, 1.0) * e ** 2.2
    k0 = np.where(Y > 0, 1.3, 0.8) * np.clip((e - 0.62) / 0.38, 0, 1) ** 2  # the keel line climbs into stem and stern

    def pt(q):
        a, b = np.interp(q, SEC_Q, SEC[:, 0]), np.interp(q, SEC_Q, SEC[:, 1])
        return W * a ** (1 + 1.5 * e ** 3), k0 + (D - k0) * b
    (x, z), (x1, z1), (x0, z0) = pt(q), pt(q + 0.02), pt(q - 0.02)
    tx, tz = x1 - x0, z1 - z0
    ln = np.hypot(tx, tz) + 1e-9
    return np.stack([side * (x + tz / ln * off), Y, z - tx / ln * off], -1)


def girth(Y):
    p = shell_at(1, np.full(80, float(Y)), np.linspace(0, 1, 80))
    return float(np.linalg.norm(np.diff(p, axis=0), axis=1).sum())


def strake(side, Y0, q0, k=1.0, off=0.13):
    """Bend for a board: its length runs along the ship, its outside (-y) looks out."""
    G = [girth(y) for y in np.linspace(-11, 11, 23)]
    return lambda v: shell_at(side, Y0 + v[:, 0] * k, q0 + v[:, 2] / np.interp(Y0 + v[:, 0] * k, np.linspace(-11, 11, 23), G), off - v[:, 1])


def frame(side, Y0, q0, off=0.0):
    """Bend for a rib: its length runs up the hull."""
    G = girth(Y0)
    return lambda v: shell_at(side, Y0 + v[:, 2], q0 + v[:, 0] / G, off - v[:, 1])


def line(a, b, sag=0.15, **kw):
    """Rope copies from a to b, hanging `sag` m."""
    a, b = np.asarray(a, float), np.asarray(b, float)
    d = b - a
    L = np.linalg.norm(d)
    e1 = np.cross(d / L, (0.3, 0.9, 0.1))
    e1 /= np.linalg.norm(e1)
    e2, n = np.cross(d / L, e1), max(1, round(L / 3.2))

    def f(i):
        def g(v):
            u = (i + v[:, 2] / 3.0 + 0.5) / n
            return a + d * u[:, None] + e1 * v[:, :1] + e2 * v[:, 1:2] - np.c_[u * 0, u * 0, 4 * sag * u * (1 - u)]
        return g
    return [put('rope', bend=f(i), **kw) for i in range(n)]


def cloth(w, h, m, seed, nx=12, nz=8):
    """Torn sail, w wide, hanging h from z=0: thin closed sheet, a faded sun, ragged foot."""
    rng = np.random.default_rng(seed)
    foot = np.array([h * (0.98 - 0.34 * rng.random() - (0.30 if i % 3 == 1 else 0)) for i in range(nx + 1)])
    geos = []
    for a, b in ((110, 90), (nx, nz)):
        u, t = np.linspace(0, 1, a + 1), np.linspace(0, 1, b + 1)
        t = np.r_[t, t[::-1]]
        U, K = np.meshgrid(u, np.arange(len(t)), indexing='ij')
        f = np.interp(U, np.linspace(0, 1, nx + 1), foot)
        x, z = (U - 0.5) * w, -t[K] * f
        y = np.where(K <= b, 0.011, -0.011) * (1 - 0.9 * (t[K] > 0.999))
        V = np.stack([x, y, z], 2)
        g = s._loft(V[:, ::-1], m, caps=False)
        g.uv[..., 0] += 20.0 * (np.tile(np.arange(len(t)), a) >= b + 1)[:, None]
        g.pid = 0.3
        if a > 20:
            v = g.v
            X, Z = v[:, 0], v[:, 2] + h * 0.42
            r, th = np.hypot(X, Z), np.arctan2(Z, X)
            ray = np.abs(((th * 14 / 2 / math.pi) % 1) - 0.5) * 2 * math.pi / 14 * r - 0.11 * (1.02 - r) / 0.52  # < 0 inside a tapering ray
            band = np.minimum(np.maximum(ray, np.maximum(0.50 - r, r - 1.02)), np.minimum(r - 0.27, np.abs(r - 0.385) - 0.035))
            g.cav = np.clip(0.5 - band / 0.05, 0, 1)
            side = np.sign(v[:, 1])
            g.v[:, 1] += side * (0.004 * s.fbm(v * (5, 1, 2.0), seed, 3) - 0.004 * np.exp(-((np.abs((X / 0.62) % 1 - 0.5) - 0.5) / 0.012) ** 2))  # creases and cloth seams
            g.loc = np.stack([Z, X, side], 1)
        geos.append(g)
    return Piece(geos[:1], geos[1:])


def stone(size, m, seed, tris=64):
    p = s.block(size, m, seed, r=min(size) * 0.42, wear=0.05, chips=0.01, res=0.013)
    return Piece(p.hi, [s.lowpoly(p.hi[0], tris)])


def nao_modules():
    grow = dict(sand=0.2, algae=0.3)
    oak, pale = mat('wood_dark', **grow), mat('wood_dark', sand=0.15, algae=0.12, tint='#e8c79c')
    red, bronze, iron = mat('wood_dark', pigment=RED, sand=0.15, algae=0.15), mat('bronze', sand=0.1), mat('iron', algae=0.1)
    linen, rock, clay = mat('linen', algae=0.12), mat('limestone', algae=0.25, pink=0.15, tint='#e6cfae'), mat('clay', algae=0.25, sand=0.2)
    PL, PW, PT = 2.8, 0.36, 0.07
    crust = lambda p, n, k, lim: s.scatter(Piece(p.hi[:1]), lambda i: s.barnacles(mat('barnacle'), i, 6, 0.016, 0.07, hi_seg=14, rows=5), n, k, lambda q, m_: (m_[:, 1] < -0.5) * (np.abs(q[:, 0]) < lim) + 1e-9, (0.6, 1.3), sink=0.002).hi_only()
    nail = mat('iron', algae=0.1, tint='#4a3a30')
    nails = lambda xs, zs: sum((s.rivet(nail, 0.016, 0.008).at(rx=90).at(x, -PT / 2, z) for x in xs for z in zs), Piece())
    m = {}
    m['plank'] = s.plank(PL, PW, PT, oak, 1, cuts=3, splits=3, res=0.010, wear=0.006)
    m['plank'] += nails((-1.33, -0.45, 0.45, 1.33), (-0.09, 0.09))
    m['old'] = s.plank(PL, PW, PT, mat('driftwood', sand=0.15, algae=0.32, tint='#a97e5a'), 21, cuts=3, splits=4, res=0.012, wear=0.010, chips=0.012)
    m['old'] += crust(m['old'], 5, 3, 1.2) + nails((-1.31, 0.47, 1.33), (-0.10, 0.08))
    jag = (0.05, 0.42, 0.16, 0.60, 0.30)
    m['torn'] = skin(PL, PW, PT, oak, 5, cuts=3, zs=4, end=lambda k: jag[k], adze=0.0015, cracks=6, res=0.013, taper=0.10, shut=True).at(z=-PW / 2)
    # past x = 0.65 the board thins to its break, inside the low: barnacles there bake black
    m['torn'] += crust(m['torn'], 4, 5, 0.65) + nails((-1.33, -0.45, 0.4), (-0.09, 0.09))
    m['beam'] = s.plank(2.6, 0.24, 0.22, oak, 9, cuts=5, splits=4, res=0.011, wear=0.012, chips=0.018, r=0.02)
    m['beam'] += crust(m['beam'], 4, 6, 1.1)
    m['deck'] = s.plank(2.5, 0.34, 0.055, pale, 12, cuts=2, splits=3, res=0.011, wear=0.005)
    zig = lambda x, z: 1 - s.smooth(np.abs(np.abs(((x / 0.26) % 1) - 0.5) * 0.30 - 0.075 - z), 0.014, 0.022)
    m['rail'] = s.plank(2.6, 0.30, 0.08, red, 14, cuts=2, splits=1, res=0.011, relief=s.carve(s.within(zig, -9, 9, -0.085, 0.085), s.lines(0.115, -0.115, w=0.009), depth=0.012))
    mast = s.tube([(0, 0, -1.6), (0.01, 0, 0), (0, 0, 1.6)], 0.25, pale, 3, lo_seg=11, lo_steps=2, hi_seg=64, bumps=0.006, freq=5, res=0.03, chart=9)
    for z in (-1.15, 0.0, 1.15):  # rope wooldings
        a = np.linspace(0, 2 * math.pi, 25)[:-1]
        for k in range(2):
            mast += s.rope(np.stack([np.cos(a) * 0.262, np.sin(a) * 0.262, a * 0 + z + k * 0.042], 1), 0.022, mat('rope', algae=0.2), k, closed=True, hi_seg=5).hi_only()
    m['mast'] = mast.dens(0.8)
    stub = s.tube([(0, 0, 0), (0, 0, 0.5), (0.02, 0, 1.0), (0.05, 0.01, 1.35)], [0.17, 0.165, 0.13, 0.02], pale, 7, lo_seg=8, lo_steps=4, hi_seg=48, bumps=0.02, freq=9, res=0.02)
    m['stub'] = stub
    staves = lambda v, at=0.545: (np.hypot(v[:, 0], v[:, 1]) > at + 0.43 * v[:, 2]) * s.smooth(v[:, 2], 0.07, 0.10) * s.smooth(0.52 - v[:, 2], 0, 0.03)  # the outer wall only
    slot = lambda th, v: s.smooth(0.31 - np.abs((th * 20 / 2 / math.pi + 0.5) % 1 - 0.5), 0, 0.05)
    m['nest'] = s.lathe([(0, 0), (0.56, 0), (0.80, 0.56), (0.86, 0.58), (0.86, 0.66), (0.78, 0.66), (0.55, 0.08), (0, 0.08)], mat('wood_dark', pigment='#8c6450', **grow), 5, hi_seg=280, lo_seg=14, soften=1, res=0.012,
                        disp=lambda th, a, v: (0.008 - 0.030 * slot(th, v)) * staves(v), lo_push=False).dens(0.8).part(cage=0.03, depth=0.09)  # the posts stand 25 mm off the low's flats
    g = m['nest'].hi[0]  # pale panels painted as well: relief alone is lost on the 14-sided low
    g.cav = slot(np.arctan2(g.v[:, 1], g.v[:, 0]), g.v) * staves(g.v, 0.528)  # g.v is already recessed
    m['sail'] = cloth(3.6, 3.0, linen, 4).dens(0.5)
    prof = [(0, 0), (0.05, 0.01), (0.065, 0.05), (0.04, 0.10), (0.10, 0.13), (0.175, 0.15), (0.185, 0.20), (0.165, 0.24), (0.16, 0.70), (0.175, 0.72), (0.175, 0.78), (0.145, 0.80), (0.13, 1.25), (0.145, 1.27), (0.145, 1.32), (0.12, 1.34),
            (0.10, 1.98), (0.135, 2.04), (0.14, 2.10), (0.12, 2.14), (0.062, 2.14), (0.055, 2.05), (0, 2.0)]
    gun = s.lathe(prof, bronze, 3, hi_seg=96, lo_seg=12, soften=0, res=0.01, disp=lambda th, a, v: 0.002 * s.noise(v * 14, 4), lo_push=False)
    gun = Piece([gun.hi[0]], gun.lo)
    for sx in (-1, 1):
        gun += s.tube([(sx * 0.11, 0, 0.98), (sx * 0.25, 0, 0.98)], 0.055, bronze, 5, lo_seg=7, lo_steps=1)
    m['cannon'] = gun.at(z=-1.0)
    m['wheel'] = s.lathe([(0, -0.045), (0.20, -0.045), (0.215, -0.03), (0.215, 0.03), (0.20, 0.045), (0.07, 0.045), (0.06, 0.07), (0, 0.07)], oak, 6, hi_seg=90, lo_seg=11, soften=1, res=0.01)
    f = s.lathe([(0, 0), (0.03, 0.01), (0.03, 0.05), (0.075, 0.08), (0.08, 0.30), (0.062, 0.32), (0.055, 0.70), (0.066, 0.72), (0.05, 0.75), (0.043, 1.12), (0.062, 1.17), (0.058, 1.20), (0.028, 1.20), (0, 1.12)], bronze, 8, hi_seg=60, lo_seg=9, soften=0, res=0.01, lo_push=False)
    f += s.tube([(0, 0, 0.03), (0, 0.01, -0.22), (0, 0.05, -0.48)], [0.016, 0.018, 0.024], iron, 3, lo_seg=5, lo_steps=3)
    for sx in (-1, 1):
        f += s.tube([(0, -0.32, 0.52), (sx * 0.06, -0.24, 0.52), (sx * 0.095, -0.13, 0.52), (sx * 0.088, 0.01, 0.52)], [0.022, 0.02, 0.018, 0.02], iron, 4, lo_seg=5, lo_steps=3)
    f += s.tube([(0, -0.30, 0.52), (0, -0.62, 0.52)], 0.022, iron, 6, lo_seg=5, lo_steps=1)
    m['falconet'] = f.at(rx=90).at(z=0.62)  # barrel along -y, spike down to z = 0
    an = s.tube([(0, 0, 0), (0, 0, 2.4)], [0.075, 0.05], iron, 2, lo_seg=6, lo_steps=1, hi_seg=24, bumps=0.008, freq=16, res=0.012)
    arm = [(-0.86, 0, 0.62), (-0.60, 0, 0.22), (0, 0, -0.02), (0.60, 0, 0.22), (0.86, 0, 0.62)]
    an += s.tube(arm, [0.035, 0.06, 0.08, 0.06, 0.035], iron, 3, lo_seg=6, lo_steps=8, hi_seg=24, bumps=0.008, freq=16, res=0.012)
    for sx in (-1, 1):
        an += s.block((0.05, 0.34, 0.36), iron, 5, r=0.018, chips=0.01, res=0.014, cuts=(0, 0, 0)).at(ry=-sx * 32).at(sx * 0.77, 0, 0.55)
        an += s.plank(0.95, 0.17, 0.16, oak, 6 + sx, cuts=0, res=0.012, r=0.02).at(rz=90).at(0, sx * 0.47, 2.22)
    a = np.linspace(0, 2 * math.pi, 13)[:-1]
    an += s.tube(np.stack([np.cos(a) * 0.17, a * 0, 2.55 + np.sin(a) * 0.17], 1), 0.022, iron, 8, lo_seg=5, lo_steps=9, closed=True)
    m['anchor'] = an
    m['stone'], m['stone2'] = stone((0.46, 0.34, 0.27), rock, 3), stone((0.33, 0.30, 0.25), rock, 8, 52)
    m['jar'] = s.lathe([(0, 0), (0.05, 0.02), (0.15, 0.13), (0.205, 0.30), (0.195, 0.44), (0.12, 0.55), (0.06, 0.585), (0.072, 0.60), (0.075, 0.645), (0.045, 0.645), (0.04, 0.60), (0, 0.55)], clay, 4, hi_seg=100, lo_seg=12, soften=1, res=0.013,
                       disp=lambda th, a_, v: 0.0035 * np.sin(v[:, 2] * 210) * (v[:, 2] < 0.5) + 0.004 * s.noise(v * 8, 2), lo_push=False)
    la = s.lathe([(0, 0), (0.05, 0), (0.05, 0.08), (0.15, 0.13), (0.17, 0.16), (0.15, 0.18), (0, 0.18)], bronze, 3, hi_seg=60, lo_seg=8, soften=0, res=0.01, lo_push=False)
    la += s.lathe([(0.125, 0.17), (0.155, 0.36), (0.14, 0.50), (0, 0.50)], mat('gold', sand=0.05), 4, hi_seg=80, lo_seg=8, soften=0, res=0.01, disp=lambda th, a_, v: -0.012 * (np.abs(np.sin(th * 4)) > 0.35) * (v[:, 2] < 0.47) * (v[:, 2] > 0.20), lo_push=False)
    la += s.lathe([(0.19, 0.49), (0.20, 0.52), (0.11, 0.62), (0.05, 0.70), (0.045, 0.76), (0, 0.80)], bronze, 5, hi_seg=60, lo_seg=8, soften=0, res=0.01, lo_push=False)
    m['lantern'] = la
    m['rope'] = s.rope([(0, 0, -1.5), (0, 0, 1.5)], 0.026, mat('rope', algae=0.35, tint='#cdb48a'), 3, lo_seg=4, lo_steps=5, hi_seg=6)
    m['sand'] = sand((3.4, 2.0, 0.42), 4)
    m.update(growth())
    return m


def nao_places():
    PL = 2.8
    rng = np.random.default_rng(11)
    tint = lambda: ('#ffffff', '#fbeedd', '#eadcc8', '#f3e6d6', '#ded2c4')[rng.integers(5)]
    out = []
    for end in (-1, 1):  # -1 stern, 1 bow
        half = []
        crest = {}
        for side in (-1, 1):
            hole = 0.10 if side * end < 0 else 0.0  # the lee side of each half lost more
            for j in range(13):
                q0 = 0.335 + j * 0.0535
                Yb = 2.55 + rng.uniform(0, 1.0)
                k = (11.0 - Yb) / (3 * PL)
                for i in range(3):
                    Y0 = Yb + (i + 0.5) * PL * k
                    e = (Y0 - 2.5) / 8.5
                    top = 0.50 - hole + 0.62 * e ** 0.62 + rng.uniform(-0.05, 0.05)
                    crest[side, i] = max(crest.get((side, i), 0), min(top, 1.0))
                    if q0 > top + 0.055 or q0 > 1.0 or (rng.random() < 0.05 and q0 > 0.5):
                        continue
                    torn = i == 0 or q0 > top - 0.02
                    b = strake(side, end * Y0, q0, k)
                    # the torn end (+x) points at the break
                    half.append(put('torn' if torn else 'old' if rng.random() < 0.2 else 'plank', bend=(lambda v, b=b: b(v * (-1, 1, 1))) if end > 0 else b, tint=tint()))
            for q0 in (0.60, 0.87):  # wales
                for i in range(3):
                    Y0 = 3.9 + i * 2.55
                    if q0 > crest[side, i] - 0.04:
                        continue
                    half.append(put('beam', bend=strake(side, end * Y0, q0, 1.0, off=0.24), tint='#e6d8c6'))
            for i in range(9):  # frames: two futtocks each, side by side where they lap
                Y0 = 2.75 + i * 0.98 + rng.uniform(-0.08, 0.08)
                G = girth(end * Y0)
                e = (Y0 - 2.5) / 8.5
                top = min(1.09, 0.50 - hole + 0.62 * e ** 0.62 + rng.uniform(0.10, 0.34))
                L = 2.6 / G
                half.append(put('beam', bend=frame(side, end * Y0, 0.30 + L / 2, 0.0), tint=tint()))
                if top - 0.30 - L * 0.8 > 0.12:
                    half.append(put('beam', bend=frame(side, end * (Y0 + 0.2), top - L / 2, 0.0), tint=tint()))
        for i in range(2):  # keel and stem
            half.append(put('beam', 0, end * (3.4 + 2.5 * i), 0.0, rz=90))
        if end < 0:
            zs = [z for z in np.arange(1.64, 5.9, 0.355)]
            for n, z in enumerate(zs):  # flat transom
                q = np.interp(z, shell_at(1, np.full(60, -10.95), np.linspace(0, 1.1, 60))[:, 2], np.linspace(0, 1.1, 60))
                w = 2 * shell_at(1, -10.95, q)[0] + 0.16
                half.append(put('rail' if n in (8, 11) else 'plank', 0, -11.02 - 0.05 * (n in (8, 11)), z, s=(w / (2.6 if n in (8, 11) else PL), 1, 1.0), mirror=n % 2 == 1, tint=tint()))
            for x in (-1.0, 0, 1.0):
                half.append(put('beam', x, -10.90, 3.9, ry=90, s=(1.1, 0.8, 0.8)))
            for n in range(2):  # rudder
                half.append(put('plank', 0, -11.36 - 0.35 * n, 1.75 - 0.1 * n, ry=90, rz=90, s=(1.05, 1.3, 1)))
            half.append(put('beam', 0, -11.16, 2.2, ry=90, s=(1.2, 0.8, 0.8)))
            half.append(put('lantern', 0.0, -11.08, 6.02, s=1.25))
            Zd, ends = 3.75, (-10.4, -9.4, -8.4, -7.4)
        else:
            for z0, y0, tilt in ((2.0, 10.93, 80), (4.5, 11.17, 89)):  # stem post, closing the planks' ends
                half.append(put('beam', bend=lambda v, y0=y0, z0=z0, t=math.radians(tilt): np.stack([v[:, 2] * 1.25, y0 + v[:, 0] * math.cos(t) - v[:, 1] * 1.25 * math.sin(t), z0 + v[:, 0] * math.sin(t) + v[:, 1] * 1.25 * math.cos(t)], 1)))
            Zd, ends = 3.55, (9.8, 8.8, 7.8)
        qd = lambda Y: np.interp(Zd - 0.15, shell_at(1, np.full(60, float(Y)), np.linspace(0, 1.1, 60))[:, 2], np.linspace(0, 1.1, 60))
        for Y in ends:  # castle deck: beams across, boards along
            w = shell_at(1, Y, qd(Y))[0] + 0.11  # into the planks
            for sx in (-1, 1):
                half.append(put('beam', sx * w / 2, Y, Zd - 0.095, s=(w / 2.6, 0.85, 0.85)))
        for n in range(13):
            x = (n - 6) * 0.355
            for i in range(2):
                Y = ends[0] + (0.95 + i * 2.35 + rng.uniform(-0.1, 0.1)) * (1 if end < 0 else -1)
                if abs(x) > min(shell_at(1, Y + d, qd(Y))[0] for d in (-1.2, 1.2)) - 0.1 or (i == 1 and rng.random() < 0.45) or rng.random() < 0.06:
                    continue
                sagz = -0.5 * rng.random() * i
                half.append(put('deck', x, Y + 0.0, Zd + 0.03 + sagz / 2, rx=90, rz=90 + rng.uniform(-1.5, 1.5) * (1 + 3 * i), ry=0, tint=tint()) if not i else
                            put('deck', bend=lambda v, x=x, Y=Y, d=sagz, z0=Zd, e=end: np.stack([x + v[:, 2], Y + v[:, 0], z0 + 0.03 - v[:, 1] + d * np.clip(0.5 + v[:, 0] * (-e if e > 0 else 1) / 2.5, 0, 1) ** 1.5], 1), tint=tint()))
        for side in (-1, 1):  # carved rails on the castle sides
            half.append(put('rail', bend=strake(side, end * (9.55 if end < 0 else 9.0), 1.03, 1.0, off=0.17), tint=tint()))
        for side, Y, q0, dz in ((1, 3.6, 0.72, 1.6), (-1, 4.6, 0.78, 1.7), (1, 6.67, 0.86, 1.5), (-1, 3.2, 0.64, 1.3)):  # boards hanging by one nail
            p = shell_at(side, end * Y, q0, 0.25 if dz > 1.55 else -0.14)
            half.append(put('torn', p[0], p[1], p[2] - 0.9 * dz / 1.6, ry=90, rx=rng.uniform(-16, 16), rz=90 + rng.uniform(-25, 25), s=(0.8, 1, 1), tint=tint()))
        for w, side, Y, q0, k, rz in (('sponge', 1, 6.4, 0.66, 1.0, 0), ('sponge', -1, 8.6, 0.63, 1.15, 90), ('coral', 1, 5.2, 0.63, 1.2, 0), ('coral', -1, 6.9, 0.90, 1.0, 40), ('coral', 1, 9.0, 0.90, 1.1, 90), ('coral', -1, 4.4, 0.64, 1.1, 200),
                                      ('brain', 1, 7.7, 0.55, 1.1, 0), ('brain', 1, 4.3, 0.52, 0.8, 60), ('brain', -1, 7.6, 0.50, 1.2, 10), ('brain', -1, 5.4, 0.55, 0.85, 30), ('brain', 1, 9.4, 0.62, 0.8, 80), ('brain', -1, 9.6, 0.74, 0.9, 0)):  # on the planks
            p = shell_at(side, end * Y, q0, 0.15)
            half.append(put(w, bend=lambda v, f=put('', p[0], p[1], p[2], ry=side * (88 if w == 'brain' else 52), s=k)['fn'], g=put('', rz=rz)['fn']: f(g(v))))
        if end < 0:
            p = shell_at(1, -9.1, 1.03, 0.17)  # its spike stands in the carved rail
            half.append(put('falconet', p[0] - 0.51, p[1] + 0.11, p[2] - 0.12, rz=78, rx=6))
            out += moved(half, 0.05, 0, -0.95, rx=1.5, ry=6)
        else:
            out += moved(half, -0.15, 0.1, -0.85, rx=-2.0, ry=-11, rz=-4)
    # mast, stepped at the break of the bow half, leaning over the gap
    taper = lambda a, b: lambda v: v * np.c_[np.interp(v[:, 2], (-1.6, 1.6), (a, b)), np.interp(v[:, 2], (-1.6, 1.6), (a, b)), np.ones(len(v))]
    spar = [put('mast', z=1.3, bend=taper(1.0, 0.92)), put('mast', z=4.45, bend=taper(0.92, 0.82)), put('nest', z=6.0), put('stub', z=6.0, s=1.2)]
    yard = [put('mast', 1.55, 0, 0, ry=90, bend=taper(0.62, 0.36)), put('mast', -1.55, 0, 0, ry=-90, bend=taper(0.62, 0.40))]

    def belly(amp, ph, twist=0.0):
        return lambda v: v + np.stack([0.10 * np.sin(v[:, 2] * 2.2 + ph), amp * np.sin(np.clip(-v[:, 2] / 3.0, 0, 1) * 2.6) * np.cos(v[:, 0] * 0.8) + 0.13 * np.sin(v[:, 0] * 4.4 + ph + v[:, 2]) * np.clip(-v[:, 2] / 2.0, 0, 1) + twist * v[:, 0] * v[:, 2] * 0.12, v[:, 0] * 0], 1)
    yard += [put('sail', 0.95, 0.12, -0.02, bend=belly(-0.55, 0.0, 0.5)), put('sail', -1.95, 0.12, -0.02, bend=belly(-0.35, 2.0), s=(0.62, 1, 0.8), mirror=True, tint='#efe6d2')]
    hang = dict(y=-0.30, z=5.05, ry=-13, rx=4)
    spar += moved(yard, **hang)
    lean = dict(x=0.25, y=3.5, z=-0.1, rx=13, ry=15)
    out += moved(spar, **lean)
    head = lambda *p: put('', **lean)['fn'](np.array([p], float))[0]
    tip = lambda x: head(*put('', **hang)['fn'](np.array([(x, 0, 0)], float))[0])
    bow = put('', -0.15, 0.1, -0.85, rx=-2.0, ry=-11, rz=-4)['fn']
    foot = lambda Y, side, q: bow(shell_at(side, np.array([Y]), np.array([q]), 0.17))[0]
    for Y, side, q in ((4.4, -1, 0.58), (5.4, -1, 0.67), (6.4, -1, 0.74), (5.0, 1, 0.74), (6.2, 1, 0.82)):
        out += line(foot(Y, side, q), head(0.1 * side, 0.1, 5.9), 0.22 if side > 0 else 0.1)
    out += line(tip(-3.0), (-3.6, 0.4, 0.0), 0.5) + line(tip(3.0), (3.9, -1.0, 0.0), 0.35) + line(head(0, 0, 5.8), bow(np.array([(0, 11.1, 5.6)]))[0], 0.5)
    # what spilled
    for i in range(46):
        t = rng.normal(0, 1.0)
        out.append(put('stone' if i % 2 else 'stone2', 0.2 + rng.normal(0, 0.85), np.clip(t * 1.75, -4.2, 4.2), 0.05 + 0.14 * (i % 4 == 0) * math.exp(-t * t), rx=rng.uniform(0, 360), ry=rng.uniform(-40, 40), rz=rng.uniform(0, 360), s=rng.uniform(0.8, 1.25), lod=i % 3 != 0, tint=('#ffffff', '#efe4d2', '#e2d8ca')[i % 3]))
    out += [put('cannon', -1.9, -0.6, 0.16, rx=84, rz=52), put('cannon', 3.6, 3.2, 0.10, rx=97, rz=-28, tint='#f0e8dc')]
    bed = [put('cannon', 0, 0, 0.52, rx=93), put('beam', 0.16, 0.1, 0.32, rz=90, s=(0.62, 0.7, 0.9)), put('beam', -0.16, 0.1, 0.32, rz=90, s=(0.62, 0.7, 0.9))] + [put('wheel', sx * 0.31, y, 0.20, ry=90 * sx, s=0.95) for sx in (-1, 1) for y in (-0.42, 0.62)]
    out += moved(bed, 1.5, -8.7, 0.05, rz=74, ry=5)
    out += [put('falconet', -2.6, 1.6, 0.14, ry=80, rz=30), put('anchor', 3.1, 8.6, 0.5, ry=99, rz=-24), put('wheel', -2.7, -1.6, 0.05, rx=8, lod=False)]
    for x, y, rx, rz, k in ((1.25, 5.2, 82, 20, 1.1), (1.7, 5.9, 95, 100, 1.0), (1.2, 6.5, 0, 0, 1.15), (-2.3, 0.9, 88, 200, 1.0), (1.9, -1.9, 96, 60, 1.1), (-1.6, -9.6, 0, 0, 1.2), (-1.1, -9.9, 0, 40, 1.05)):
        out.append(put('jar', x, y, 0.17 if rx else -0.09, rx=rx, rz=rz, s=k, tint=tint()))
    for x, y, rz, k in ((2.6, -1.6, 20, 1.0), (-3.4, 1.9, -35, 1.0), (1.4, 1.5, 75, 0.9)):
        out.append(put('torn', x, y, 0.07, rx=88, rz=rz, ry=3, s=(k, 1, 1), tint=tint()))
    out += [put('beam', -0.9, 1.0, 0.12, rz=70, ry=6), put('deck', -3.1, -3.0, 0.05, rx=92, rz=40), put('deck', 3.5, 0.3, 0.06, rx=86, rz=115)]
    for x, y, rz, k, h in ((0, -6.2, 88, 1.15, 0.3), (0.9, -8.9, 80, 1.1, 0.7), (-1.0, -3.6, 70, 1.0, 0.5), (0.2, 5.6, 92, 1.2, 0.3), (0.0, 8.2, 85, 1.0, 0.9), (-0.9, 3.4, 110, 0.9, 0.6), (3.2, -5.6, 86, 1.25, 1.3), (-3.1, -6.8, 95, 1.25, 1.2), (2.6, -9.3, 70, 1.1, 1.2),
                          (-2.5, -10.0, 112, 1.1, 1.1), (3.0, 6.0, 98, 1.25, 1.2), (-3.2, 5.2, 88, 1.25, 1.3), (-1.8, 8.9, 66, 1.1, 1.2), (0.2, 11.2, 8, 0.9, 1.1), (0.1, -11.6, 4, 1.1, 1.1), (1.6, 0.6, 20, 0.95, 0.6)):
        out.append(put('sand', x, y, -0.02, rz=rz, s=(k, min(k, 1.0), h)))
    for w, x, y, z, k, rz in (('sponge', 3.35, -4.0, 0.0, 1.25, 0), ('sponge', -2.95, 8.0, 0.02, 1.2, 80), ('sponge', -0.8, 0.6, 0.0, 0.85, 200), ('coral', 3.2, 5.0, 0.0, 1.25, 30), ('coral', -3.5, -4.4, 0.0, 1.25, 120), ('coral', 1.7, 11.0, 0.0, 1.1, 10), ('coral', -1.7, -11.3, 0.0, 1.2, 60),
                          ('brain', -3.45, 3.4, 0.0, 1.25, 0), ('brain', 3.0, -7.4, 0.05, 1.2, 50), ('brain', -2.2, -1.9, 0.0, 1.0, 20), ('brain', 1.1, 2.6, 0.0, 0.8, 70)):
        out.append(put(w, x, y, z, rz=rz, s=k))
    return out


@k.asset('wreck-canoa-kit', cls='kit')
def canoa_kit():
    return s.kit(canoa_modules())


@k.asset('wreck-nao-kit', cls='kit')
def nao_kit():
    return s.kit(nao_modules())


if __file__ == 'eval':  # 'kiln run' only bakes
    s.assemble('wreck-canoa', canoa_places(), cap_kb=760)
    s.assemble('wreck-nao', nao_places(), tris=40000, lod=10000, cap_kb=1400, lod_kb=600, lods={'nest': 110})  # the common ratio tears its rim open
