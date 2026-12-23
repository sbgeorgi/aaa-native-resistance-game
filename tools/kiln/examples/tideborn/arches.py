"""Coral-limestone places: 'grotto-arch' (three legs, air-bell dome) and 'bluehole-rim' (overhanging lip and shaft).
From this folder:
    kiln run arches.py               bakes the modules (:grotto-arch-kit, :bluehole-rim-kit)
    kiln eval - < arches.py          sets the copies: <id>.glb and its LOD
Blender-style axes: (x, y) = game site (right, along), front -y."""
import itertools
import math

import kiln as k
import numpy as np
import sea as s
from sea import mat

TAU = 2 * math.pi

# ---------- the original's rock ----------
# These rocks are mostly noise, so another noise is another rock (lumps and spikes where the shipped one has ledges):
# the shipped files' gradient noise and area-weighted push normals give back their exact shapes.
_PERM = {}


def noise(p, seed=0):
    if seed not in _PERM:
        r = np.random.default_rng(seed + 7001)
        g = r.normal(size=(256, 3))
        _PERM[seed] = (np.tile(r.permutation(256), 3), g / np.linalg.norm(g, axis=1, keepdims=True))
    perm, grad = _PERM[seed]
    i = np.floor(p).astype(np.int64)
    f = p - i
    i &= 255
    w = f * f * f * (f * (f * 6 - 15) + 10)
    out = np.zeros(len(p))
    for c in itertools.product((0, 1), repeat=3):
        h = perm[perm[perm[i[:, 0] + c[0]] + i[:, 1] + c[1]] + i[:, 2] + c[2]]
        out += np.where(c, w, 1 - w).prod(1) * ((f - c) * grad[h]).sum(1)
    return out * 1.6


def normals(g):
    if g.f.shape[1] == 3:  # the assembled places: the host's own
        return k.mesh(g.v, g.f).n
    a, b, c = (g.v[g.f[:, j]] for j in range(3))
    tri = g.f[:, 3] < 0
    n = np.where(tri[:, None], np.cross(b - a, c - a), np.cross(c - a, g.v[g.f[:, 3]] - b))
    out = np.zeros_like(g.v)
    for j in range(4):
        ok = g.f[:, j] >= 0
        np.add.at(out, g.f[ok, j], n[ok])
    return out / np.maximum(np.linalg.norm(out, axis=1, keepdims=True), 1e-12)


s.noise, s.Geo.normals = noise, normals


# ---------- modules ----------

def rock():
    return mat('coral_stone', algae=0.22, pink=0.3, sand=0.3)


def pits(piece, seed, deep=0.026):
    """Solution holes and grain: bake only."""
    for g in piece.hi:
        g.push(-deep * s.smooth(s.noise(g.v * 11, seed + 3), 0.3, 0.6) + 0.008 * s.noise(g.v * 28, seed + 4))
    return piece


def lump(size, seed, cuts=(4, 3, 5)):
    """Knobbly ledged boulder of old reef rock."""
    p = s.block(size, rock(), seed, r=min(size) * 0.42, wear=0.012, chips=0, cuts=cuts, res=0.024)

    def f(v):
        u = v / np.maximum(np.linalg.norm(v, axis=1, keepdims=True), 1e-9)
        out = v + u * (0.17 * s.fbm(v * 2.1 + seed, seed, 2))[:, None]
        out[:, :2] *= (1 + 0.11 * np.sin(v[:, 2] * 12 + 2.0 * s.noise(v * 1.4, seed + 1)))[:, None]
        return out
    return pits(p.warp(f), seed)


def sponges(seed=3, sides=8):
    return s.sponge_tubes(0.72, mat('sponge'), seed, n=5, r=0.078, lo_seg=sides, hi_seg=28, res=0.014)


def fan(seed=5, sides=4, pts=4):
    """A flat branching gorgonian: every twig starts inside its parent, so nothing floats after the game mesh."""
    rng, m, hi, lo = np.random.default_rng(seed), mat('coral_orange'), [], []

    def grow(p, a, L, rad, lev):
        d = np.array((math.sin(a), 0, math.cos(a)))
        q = p + d * L + (0, rng.uniform(-0.03, 0.03), 0)
        mid = (p + q) / 2 + rng.normal(size=3) * L * (0.09, 0.03, 0.09)
        for out, sec, n, bumps in ((hi, 10, 10, True), (lo, sides, pts, False)):
            g = s.sweep(s.curve([p - d * rad, mid, q], n), s.ring(sec), m, np.linspace(rad, rad * 0.7, n))
            tip = np.repeat(np.linspace(3.2 - lev, 4.2 - lev, n) / 4.2, len(g.v) // n) if len(g.v) % n == 0 else np.full(len(g.v), 1 - lev / 4.2)
            g.tip = tip * 0.62
            if bumps:
                g.push(0.006 * s.noise(g.v * 45, seed))
            out.append(g)
        if lev:
            for side in (-1, 1):
                grow(q, a * 0.75 + side * rng.uniform(0.32, 0.6), L * rng.uniform(0.74, 0.9), rad * 0.72, lev - 1)
    for a in (-0.7, 0.03, 0.68):
        grow(np.array((a * 0.07, 0, 0)), a, 0.33, 0.06, 3)
    return s.Piece(hi, lo)


def brain(seed=2):
    return s.coral_brain((0.85, 0.8, 0.55), mat('coral_gold', algae=0.15, tint='#eaa264'), seed, ridge=0.012, pitch=0.05, lo=(12, 6), hi=(150, 75))


def grid(x, z, y):
    """Sheet from (rows, cols) coordinate arrays, facing -y."""
    v = np.stack([x, y, z], 2).reshape(-1, 3)
    i = np.arange(x.size).reshape(x.shape)
    return v, np.stack([i[:-1, :-1], i[:-1, 1:], i[1:, 1:], i[1:, :-1]], 2).reshape(-1, 4)


# ---------- grotto arch ----------

PERIOD = 0.78
BANDS = (0.0, 0.42, 0.72, 0.9)


def shaft():
    """A 3 m karst pillar of radius 1, stacked in undercut strata; bent along each leg."""
    zs = [-1.5] + [z for i in range(-2, 3) for b in BANDS for z in [(i + b) * PERIOD] if -1.45 < z < 1.45] + [1.5]

    def disp(th, sl, v):
        band = ((v[:, 2] + 0.06 * s.noise(v * 1.3, 11)) / PERIOD) % 1
        ledge = 0.26 * s.smooth(band, 0.0, 0.8) ** 2 * (1 - s.smooth(band, 0.8, 1.0))
        return ledge - 0.09 + 0.24 * s.fbm(v * 1.5, 12, 2)
    p = s.lathe([(1, -1.5), (1, -0.5), (1, 0.5), (1, 1.5)], rock(), 4, lo_seg=20, hi_seg=190, disp=disp, soften=1, res=0.022,
                lo_profile=[(1, z) for z in zs])
    for g in p.hi:
        g.push(-0.065 * s.smooth(s.noise(g.v * 4.6, 45), 0.3, 0.48))
        g.loc = g.loc * (1, 1, 1.8)
    return pits(p, 40, 0.04)


LEG = np.array([(3.95, -0.45), (3.72, 0.9), (3.6, 2.2), (3.15, 3.45), (2.35, 4.35), (1.2, 4.8)])


def along_leg(t):
    path = s.curve(np.c_[LEG[:, 0], LEG[:, 1] * 0, LEG[:, 1]], 200)
    i = np.clip(t * 199, 0, 198.999)
    n, u = i.astype(int), (i % 1)[:, None]
    tan = path[n + 1] - path[n]
    return path[n] * (1 - u) + path[n + 1] * u, tan / np.linalg.norm(tan, axis=1, keepdims=True)


def leg_radius(t):
    return np.interp(t, (0, 0.12, 0.34, 0.55, 0.75, 1.0), (1.2, 0.86, 0.66, 0.72, 0.92, 0.85))


def leg_bend(t0, t1, spin):
    def f(v):
        c, sn = math.cos(spin), math.sin(spin)
        x, y = v[:, 0] * c - v[:, 1] * sn, v[:, 0] * sn + v[:, 1] * c
        t = np.clip(t0 + (v[:, 2] + 1.5) / 3 * (t1 - t0), 0, 1)
        pos, tan = along_leg(t)
        N = np.stack([tan[:, 2], tan[:, 0] * 0, -tan[:, 0]], 1)
        r = leg_radius(t)[:, None]
        return pos + N * x[:, None] * r + np.array((0, 1.0, 0)) * y[:, None] * r
    return f


def hollow(p):
    """Nothing of the rock pokes into the dome: push it out behind the dome's skin."""
    def f(v, g=p['fn']):
        w = g(v).copy()
        r, zz = np.hypot(w[:, 0], w[:, 1]), np.maximum(w[:, 2] - 2.2, 0)
        a = 1 / np.clip(np.hypot(r / 2.42, zz / 1.82), 0.05, 1)
        w[:, 0] *= a
        w[:, 1] *= a
        w[:, 2] = np.where(w[:, 2] > 2.2, 2.2 + zz * a, w[:, 2])
        return w
    return {**p, 'fn': f}


def dome():
    prof = [(0, 3.9), (0.75, 3.83), (1.4, 3.6), (1.88, 3.2), (2.16, 2.74), (2.28, 2.45), (2.36, 2.3)]

    def disp(th, sl, v):
        a = s.smooth(3.9 - v[:, 2], 0.0, 0.3)  # broken strata and solution pockets: even rings read as turned on a lathe
        return (0.01 * np.sin(v[:, 2] * 15 + 5.0 * s.noise(v * 1.6, 22)) + 0.022 * s.fbm(v * 2.6, 23, 3)) * a
    return s.lathe(prof, mat('bone', pink=0.18, tint='#ffe4bc'), 8, lo_seg=30, hi_seg=200, disp=disp, soften=1, res=0.028).dens(0.5)


def slab():
    """A wide flat overhang ledge, curved to follow the crown (module +y points inward)."""
    return lump((2.5, 1.25, 0.46), 9, (6, 2, 2)).warp(lambda v: v + np.stack([0 * v[:, 0], v[:, 0] ** 2 / 5.6, 0 * v[:, 0]], 1))


def arch():
    rng = np.random.default_rng(7)
    mods = dict(shaft=shaft().dens(1.5), crown=crown(), lump=lump((1.35, 1.15, 0.8), 1), knob=lump((0.8, 0.72, 0.58), 2, (2, 2, 3)), dome=dome().dens(1.6),
                slab=slab(), sponge=s.sponge_tubes(0.72, mat('sponge'), 3, n=4, r=0.085, lo_seg=8, hi_seg=28, res=0.014), fan=fan(sides=3, pts=3), brain=brain(),
                drift=s.drift((3.6, 3.6, 0.42), mat('sand', tint='#f2dcae'), 3, lo=(18, 4), lumps=0.5, power=1.4).dens(0.35))
    puts = [s.put('dome')] + [s.put('crown', rz=20 + i * 120) for i in range(3)]
    warm = ('#ffffff', '#fff1dc', '#f4e6d0', '#ffe6d6')
    tint = lambda: warm[rng.integers(4)]
    for i, deg in enumerate((-30, 90, 180)):  # clear of the chest and oysters the game lays here
        a = math.radians(deg)
        leg = [s.put('shaft', bend=leg_bend(0.0, 0.58, i * 2.1), tint=tint()), s.put('shaft', bend=leg_bend(0.46, 1.0, i * 2.1 + 2.6), tint=tint())]
        for t, side, mod, sc, out in ((0.04, 1.0, 'lump', 1.0, 0.75), (0.05, -1.9, 'knob', 1.2, 0.75), (0.08, 2.3, 'knob', 1.1, 0.75),
                                      (0.92, 0.0, 'lump', 1.15, 0.4)):
            pos, tan = along_leg(np.array([t]))
            N = np.array([tan[0, 2], 0, -tan[0, 0]])
            d = N * math.cos(side) + np.array((0, 1.0, 0)) * math.sin(side)
            p = pos[0] + d * leg_radius(t) * out
            leg.append(s.put(mod, p[0], p[1], p[2], rz=rng.uniform(-35, 35) + math.degrees(side), ry=rng.uniform(-18, 18), s=sc, tint=tint()))
        puts += s.moved(leg, rz=deg)
        fx, fy = 4.0 * math.cos(a), 4.0 * math.sin(a)
        puts.append(s.put('drift', fx, fy, -0.02, rz=deg + 40, tint='#f4ecd8'))
        for _ in range(2):  # fallen rubble at each foot
            b, d = a + rng.uniform(-0.45, 0.45), rng.uniform(4.6, 5.6)
            puts.append(s.put('knob', d * math.cos(b), d * math.sin(b), 0.1, rz=rng.uniform(0, 360), rx=rng.uniform(-20, 20), s=rng.uniform(0.8, 1.1), tint=tint()))
        puts.append(s.put('fan', 4.75 * math.cos(a + 0.2), 4.75 * math.sin(a + 0.2), 0.12, rz=deg + 90, s=1.15, lod=True))
        puts.append(s.put('sponge', 4.5 * math.cos(a - 0.3), 4.5 * math.sin(a - 0.3), 0.3, rz=deg * 2, ry=12))
        puts.append(s.put('brain', 4.85 * math.cos(a - 0.05), 4.85 * math.sin(a - 0.05), 0.02, rz=deg, s=0.9))
    # the crown's placed skin, so that what sits on it is sunk into it and never floats
    cv = np.concatenate([mods['crown'].hi[0].v @ s.turn(rz=20 + i * 120).T for i in range(3)])
    cr, ca = np.hypot(cv[:, 0], cv[:, 1]), np.arctan2(cv[:, 1], cv[:, 0])

    def skin_r(a, z):
        near = (np.abs(np.angle(np.exp(1j * (ca - a)))) < 0.16) & (np.abs(cv[:, 2] - z) < 0.18)
        return float(np.median(cr[near]))

    def skin_z(x, y):
        return float(cv[np.hypot(cv[:, 0] - x, cv[:, 1] - y) < 0.25, 2].max())

    def on_side(mod, deg, z, depth, sc, sink, **kw):
        """A module `depth` m deep radially, its centre `sink` of that depth inside the skin (0.1 = 60% buried)."""
        a = math.radians(deg)
        r = skin_r(a, z) - sink * depth * sc
        return s.put(mod, r * math.cos(a), r * math.sin(a), z, rz=deg + 90, s=sc, tint=tint(), **kw)

    for deg, z, sc in ((80, 3.35, 1.1), (200, 3.15, 1.15), (320, 3.55, 1.1), (140, 3.95, 0.95), (262, 4.3, 0.85)):
        puts.append(on_side('slab', deg, z, 1.25, sc, 0.22, rx=rng.uniform(-5, 5), ry=rng.uniform(-6, 6)))
    for deg, z, mod in ((50, 4.2, 'lump'), (170, 3.3, 'knob'), (290, 3.95, 'lump'), (5, 2.7, 'knob'), (110, 2.75, 'knob'), (232, 2.7, 'knob'),
                        (75, 3.5, 'knob'), (190, 4.3, 'knob'), (345, 3.6, 'knob')):
        puts.append(on_side(mod, deg, z, 1.15 if mod == 'lump' else 0.72, rng.uniform(0.85, 1.1), 0.2, rx=rng.uniform(-10, 10)))
    for x, y, sc in ((0.0, 0.0, 1.25), (1.5, 0.7, 0.9), (-1.0, -1.5, 0.8)):
        puts.append(s.put('lump', x, y, skin_z(x, y) - 0.14 * sc, rz=rng.uniform(0, 360), s=sc, tint=tint()))
    for i in range(9):  # sponges and fans hanging from the lip, under the crown
        a = 0.35 + i * TAU / 9
        x, y = math.cos(a), math.sin(a)
        if i % 3 == 2:
            puts.append(s.put('fan', 2.62 * x, 2.62 * y, 2.42, rz=math.degrees(a) + 90, rx=180, s=0.9))
        else:
            puts.append(s.put('sponge', 2.6 * x, 2.6 * y, 2.38 + 0.08 * (i % 2), rx=180, rz=-math.degrees(a), s=0.95 + 0.25 * (i % 2)))
    for x, y, mod, sc, rz in ((0.35, 0.2, 'brain', 1.1, 0), (-1.5, -0.7, 'brain', 0.9, 70), (1.1, -1.5, 'fan', 1.1, 40), (-0.6, 1.5, 'fan', 0.9, -30),
                              (-2.1, -1.4, 'sponge', 1.1, 20), (2.1, 1.3, 'sponge', 1.0, 90), (-2.3, 1.1, 'fan', 1.0, 65), (0.2, -2.3, 'brain', 0.85, 10)):
        z = skin_z(x, y) + (0.28 if (x, y) == (0.35, 0.2) else 0.0)  # that brain sits on the apex boulder
        puts.append(s.put(mod, x, y, z - 0.07, rz=rz, s=sc))
    puts = [hollow(p) if p['mod'] in ('shaft', 'lump', 'knob', 'slab') else p for p in puts]
    return mods, puts, dict(tris=20000, lod=6000, cap_kb=1300, lod_kb=450, lods={'dome': 420})


# ---------- blue hole ----------

W, ROW, R = TAU * 6.25 / 8, 4.0, 6.25


def wall(alt=0):
    """One eighth of the shaft, 4 m tall, strata that run on from copy to copy (edges are even in x, periodic in z).
    alt: another face between the same edges, so either variant welds to either."""
    def make(nx, ts):
        x, t = np.meshgrid(np.linspace(-W / 2, W / 2, nx), ts)
        cx = np.cos(4 * math.pi * x / W)
        jit = 0.14 * s.noise(np.stack([cx * 1.1, cx * 0 + 4.2, cx * 0], 2).reshape(-1, 3), 31).reshape(x.shape)
        a = TAU * t / ROW
        q = np.stack([cx * 0.9, np.cos(a) * 1.3, np.sin(a) * 1.3], 2).reshape(-1, 3)
        band = ((t + ROW / 2) / (ROW / 3)) % 1
        band = np.where(np.isclose(t, ROW / 2), 0.0, band)
        deep = np.array((0.55, 0.16, 0.36))[np.clip(((t + ROW / 2) / (ROW / 3)).astype(int), 0, 2)]
        ledge = deep * s.smooth(band, 0.0, 0.87) ** 2 * (1 - s.smooth(band, 0.87, 1.0))
        edge = 0.2 * s.fbm(q * 1.4, 32, 3).reshape(x.shape)
        inner = s.smooth(np.minimum(W / 2 - np.abs(x), ROW / 2 - np.abs(t)), 0.0, 0.8)
        big = s.fbm(np.stack([x * 1.1, t * 0.45, x * 0], 2).reshape(-1, 3), 33 + 20 * alt, 3).reshape(x.shape)
        return x, t + jit, -(ledge + edge + inner * 0.95 * big - 0.12)
    # quieter than the lip's stone: the wall repeats, so strong speckle reads as a tile
    s.KINDS['shaftstone'] = lambda n: s._stone(n, '#bba478', '#d8c598', '#9c8862', 0.75, '#c6a26c')
    m = mat('shaftstone', algae=0.08, pink=0.25)
    geos, step = [], ROW / 3
    lo_t = [-ROW / 2] + [-ROW / 2 + (i + b) * step for i in range(3) for b in (0.3, 0.6, 0.87, 1.0)]  # a row on the ledge's edge, or rays miss it
    for nx, ts in ((175, np.linspace(-ROW / 2, ROW / 2, 145)), (15, np.array(lo_t))):
        x, z, y = make(nx, ts)
        v, f = grid(x, z, y)
        # v of the UVs is the length down the face, not z: ledge undersides are near flat and would smear
        run = np.r_[0, np.cumsum(np.hypot(np.diff(z, axis=0), np.diff(y, axis=0)).mean(1))]
        geos.append(s.Geo(v, f, m, uv=np.stack([x, np.broadcast_to(run[:, None], x.shape)], 2).reshape(-1, 2)[f], pid=0.37))
    hi, lo = geos
    hi.push(-0.055 * s.smooth(s.noise(hi.v * 6 + 7.3 * alt, 34), 0.2, 0.55) * s.smooth(W / 2 - np.abs(hi.loc[:, 0]), 0, 0.15) + 0.009 * s.noise(hi.v * 24 + 7.3 * alt, 35))

    # round the shaft: angle from +y, radius R plus the sheet's own depth
    def bend(v):
        a, r = v[:, 0] / R, R + v[:, 1]
        return np.stack([r * np.sin(a), r * np.cos(a), v[:, 2]], 1)
    return s.Piece([hi], [lo]).warp(bend)


# lip cross section (radius, z), from the sea bed outside, over the edge, back under into the wall
LIP = [(8.3, -0.1), (7.75, 0.17), (7.0, 0.3), (6.35, 0.5), (5.75, 0.55), (5.32, 0.4), (5.2, 0.12), (5.42, -0.12), (5.85, -0.25), (6.0, -0.55), (6.08, -0.86), (6.95, -1.3)]  # hangs over the wall's top


def sector(prof, n, m, seed, turn_r, nu=(200, 17), nv=110, free=None, strata=0.0, amp=0.34, fr=1.25, lo_rows=0):
    """A 1/n turn of a surface of revolution listed from the top outwards; its two ends share one shape, so copies weld."""
    prof, half, geos = np.asarray(prof, float), math.pi / n, []
    for cols, rows in ((nu[0], nv), (nu[1], lo_rows or len(prof))):
        pr = s.resample(np.c_[prof, prof[:, 0] * 0], rows)[:, :2] if rows > len(prof) else prof
        A, I = np.meshgrid(np.linspace(-half, half, cols), np.arange(len(pr)))
        r, z = pr[I, 0], pr[I, 1]
        v = np.stack([r * np.sin(A), r * np.cos(A), z], 2).reshape(-1, 3)
        i = np.arange(v.shape[0]).reshape(A.shape)
        f = np.stack([i[:-1, :-1], i[1:, :-1], i[1:, 1:], i[:-1, 1:]], 2).reshape(-1, 4)
        g = s.Geo(v, f, m, pid=(seed * 0.137) % 1)
        if g.normals()[i[len(pr) // 40 + 1, cols // 2], 2] < 0:
            g.f = g.f[:, ::-1]
        sl = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(pr, axis=0), axis=1))])
        g.uv = np.stack([A * turn_r, sl[I]], 2).reshape(-1, 2)[g.f]
        rr = np.hypot(v[:, 0], v[:, 1])
        ends = s.smooth(half - np.abs(A.ravel()), 0.0, 0.16)
        push = 0.10 * s.fbm(np.stack([v[:, 2] * 2, rr * 2, v[:, 2] * 0], 1), 41, 3) + ends * amp * s.fbm(v * fr, seed, 3)
        if strata:
            band = ((v[:, 2] + ends * 0.35 * s.noise(v * 1.1, seed + 2)) / 0.78) % 1
            push += strata * (s.smooth(band, 0.0, 0.82) ** 2 * (1 - s.smooth(band, 0.82, 1.0)) - 0.3)
        g.push(push * (free(rr) if free else 1))
        geos.append(g)
    return pits(s.Piece(geos[:1], geos[1:]), seed)


def ledge():
    m = mat('coral_stone', algae=0.2, pink=0.4, sand=0.25)
    return sector(LIP, 8, m, 42, 6.3, nu=(200, 24), amp=0.62, fr=1.05, lo_rows=17, free=lambda r: s.smooth(r, 8.2, 7.2) * (0.3 + 0.7 * s.smooth(r, 5.3, 6.4)))


# the outer rock of the crown, apex first, ending under the dome's lip
CROWN = [(0.08, 5.3), (0.9, 5.28), (1.85, 5.0), (2.6, 4.45), (3.0, 3.75), (2.9, 3.2), (3.12, 2.75), (2.9, 2.36), (2.55, 2.2), (2.3, 2.32)]


def crown():
    return sector(CROWN, 3, rock(), 47, 2.7, nu=(190, 30), nv=120, amp=0.55, fr=1.0, lo_rows=15, free=lambda r: s.smooth(r, 2.3, 2.9) * s.smooth(r, 0.0, 0.8), strata=0.24)


def rim():
    rng = np.random.default_rng(11)
    mods = dict(wall=wall(), wall2=wall(1), ledge=ledge(), shelf=lump((2.1, 1.25, 0.46), 9, (3, 1, 1)), lump=lump((1.35, 1.15, 0.8), 1, (2, 2, 2)),
                knob=lump((0.8, 0.72, 0.58), 2, (1, 1, 1)), sponge=sponges(sides=4), fan=fan(sides=3, pts=3), brain=brain())
    puts = []
    warm = ('#ffffff', '#fff1dc', '#f0e4d0', '#ffe6d6')
    tint = lambda: warm[rng.integers(4)]
    for row in range(3):
        for i in range(8):
            # A B A' B' round the shaft (' = mirrored): no eighth sits beside itself or its own reflection
            puts.append(s.put(('wall', 'wall2')[(i + row) % 2], z=-ROW * (row + 0.5), rz=i * 45 + row * 22.5, mirror=(i + row) % 4 > 1))
    for i in range(8):
        puts.append(s.put('ledge', rz=i * 45, mirror=i % 2 == 1, tint=('#ffffff', '#fff0da')[i % 2]))

    def ring(mod, deg, r, z, sc=1.0, lean=0.0, roll=0.0, turn=0.0, **kw):
        """At compass angle deg (0 = +x), radius r; lean tips the top towards the middle of the hole."""
        a = math.radians(deg)
        puts.append(s.put(mod, r * math.cos(a), r * math.sin(a), z, rz=deg + 90 + turn, rx=lean, ry=roll, s=sc, **kw))
    # overhanging shelves down the wall, staggered
    for i, (deg, z, sc) in enumerate(((15, -1.5, 1.2), (70, -3.4, 1.0), (128, -1.9, 1.1), (185, -4.6, 1.25), (238, -2.6, 1.0), (300, -3.9, 1.2), (345, -6.4, 1.1),
                                      (48, -7.2, 1.2), (105, -5.6, 0.9), (162, -8.4, 1.1), (215, -7.0, 0.95), (268, -9.6, 1.2), (325, -10.2, 1.0), (85, -10.6, 1.1))):
        ring('shelf', deg, 5.95, z, sc, roll=rng.uniform(-8, 8), tint=tint())
        ring('knob', deg + 11, 6.0, z - 0.3, 1.2, roll=rng.uniform(-30, 30), tint=tint(), lod=False)
        if i % 3 == 0:
            ring('sponge', deg - 4, 5.55, z + 0.15, 1.15, lean=28, turn=rng.uniform(-40, 40))
        elif i % 4 == 2:
            ring('fan', deg + 3, 5.55, z + 0.1, 1.2, lean=50)
        elif i % 4 == 1:
            ring('brain', deg, 5.7, z + 0.25, 0.9)
    # rock heaped on the lip
    for deg, r, sc, mod in ((8, 7.0, 1.2, 'lump'), (37, 6.5, 0.9, 'lump'), (58, 7.4, 1.0, 'knob'), (118, 6.8, 1.15, 'lump'), (140, 6.3, 1.2, 'knob'),
                            (158, 7.2, 0.85, 'lump'), (207, 6.6, 1.1, 'lump'), (222, 7.5, 1.25, 'knob'), (262, 6.9, 0.95, 'lump'), (315, 6.7, 1.25, 'lump'),
                            (330, 7.6, 1.0, 'knob'), (355, 6.2, 1.1, 'knob'), (98, 6.3, 0.9, 'knob'), (275, 6.2, 1.0, 'knob')):
        ring(mod, deg, r, 0.45, sc, roll=rng.uniform(-10, 10), turn=rng.uniform(-30, 30), tint=tint())
        if deg % 2:
            ring('knob', deg + 8, r + 0.6, 0.2, 0.9, turn=rng.uniform(0, 360), tint=tint(), lod=False)
    for deg, r, z, mod, sc in ((4, 7.0, 0.95, 'brain', 1.2), (125, 6.8, 0.9, 'brain', 1.0), (212, 6.5, 0.9, 'brain', 0.85), (320, 6.7, 0.9, 'brain', 1.1),
                               (30, 6.3, 0.55, 'fan', 1.25), (165, 6.4, 0.55, 'fan', 1.0), (245, 6.2, 0.5, 'fan', 1.2),
                               (50, 6.0, 0.45, 'sponge', 1.2), (146, 6.1, 0.6, 'sponge', 1.0), (305, 6.0, 0.45, 'sponge', 1.25)):
        ring(mod, deg, r, z, sc, turn=rng.uniform(-30, 30))
    for i in range(6):  # hanging under the overhang
        ring('sponge', 22 + i * 60 + rng.uniform(-6, 6), 5.75, -0.2, 1.1, lean=160)
    # low rubble out to 12 m, clear of what the game lays on the bed there
    taken = [(-8.5, 0), (0, 9.2), (3, -8.6), (-4.5, -7.6)]
    n = 0
    while n < 20:
        a, r = rng.uniform(0, TAU), rng.uniform(8.0, 11.6)
        x, y = r * math.cos(a), r * math.sin(a)
        if min(math.hypot(x - tx, y - ty) for tx, ty in taken) < 1.7:
            continue
        mod = ('knob', 'knob', 'knob', 'lump', 'brain')[n % 5]
        puts.append(s.put(mod, x, y, {'lump': -0.1, 'brain': 0.0}.get(mod, 0.02), rz=rng.uniform(0, 360), s=rng.uniform(0.8, 1.1), tint=tint(), lod=mod == 'lump'))
        n += 1
    return mods, puts, dict(tris=27000, lod=6500, cap_kb=1500, lod_kb=450, lods={'wall': 110, 'wall2': 110, 'ledge': 180})


def weld_copies():
    """sea.assemble welds inside a module only: join the copies where they meet, or the seams crease and tear in decimation."""
    placed = s._placed

    def f(sets, puts):
        v, f, u, c = placed(sets, puts)
        m = k.mesh(v, f, uv=u.reshape(-1, 2), color=c).weld(0.0012)
        tint = m['color']
        if len(tint) != len(m.v):  # weld hands attributes back per corner; assemble wants one per point
            tint = np.ones((len(m.v), 3))
            tint[m.f.ravel()] = m['color']
        return m.v, m.f, m['uv'].reshape(-1, 3, 2), tint
    s._placed = f


def shading(v, f, u, deg=38):
    """Normals per corner as the shipped files have them: area-weighted, hard only where a uv seam meets a corner sharper than deg.
    (sea._normals weights by angle as well and soft-edges differently, which creases rock.)"""
    n = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    w = n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
    a, b, nxt = f.ravel(), f[:, [1, 2, 0]].ravel(), np.arange(f.size).reshape(-1, 3)[:, [1, 2, 0]].ravel()
    key, back, u = a * len(v) + b, b * len(v) + a, u.reshape(-1, 2)
    o = np.argsort(key, kind='stable')
    j = o[np.minimum(np.searchsorted(key[o], back), f.size - 1)]
    i = np.flatnonzero(key[j] == back)
    j = j[i]
    seam = (np.abs(u[i] - u[nxt[j]]).max(1) > 1e-5) | (np.abs(u[nxt[i]] - u[j]).max(1) > 1e-5)
    soft = ~(seam & ((w[i // 3] * w[j // 3]).sum(1) < math.cos(math.radians(deg))))
    x, y, fan = i[soft], nxt[j[soft]], np.arange(f.size)
    while True:  # corners round a point that share a normal take the lowest number among them
        old, low = fan.copy(), np.minimum(fan[x], fan[y])
        np.minimum.at(fan, x, low)
        np.minimum.at(fan, y, low)
        if (fan == old).all():
            break
    t = np.stack([np.bincount(fan, weights=np.repeat(n[:, d], 3), minlength=f.size) for d in range(3)], 1)[fan]
    return t / np.maximum(np.linalg.norm(t, axis=1, keepdims=True), 1e-12)


def soften():
    """Reshade what sea.assemble built, before it is saved."""
    save = k.save

    def f(scene, path, **kw):
        for node in scene.nodes:
            if node.mesh is not None:
                m = node.mesh.weld(1e-5)
                uv = m['uv']
                m['normal'] = shading(m.v, m.f, uv if len(uv) == m.f.size else uv[m.f])
                node.mesh = m
        return save(scene, path, **kw)
    k.save = f


def lod_shares(id, puts, lod, fixed):
    """The LOD's triangles per module, one common ratio as the shipped files were cut (sea.assemble would add to some)."""
    count = {n.name: len(n.mesh.f) for n in k.load(f"{k.profile['out']}/{id}-kit.glb").nodes if n.mesh is not None}
    few = [p['mod'] for p in puts if p and p['lod']]
    ratio = np.clip(1.15 * (lod - sum(fixed.get(m, 0) for m in few)) / max(1, sum(count[m] for m in few if m not in fixed)), 0.05, 1)
    return {m: fixed.get(m) or max(8, int(c * ratio)) for m, c in count.items()}


def open_hole():
    """sea.assemble assumes a sea bed at z = 0 under everything and a hole has none: cull and shade 13 m up, then darken with depth."""
    seen, shaded, lift = s._seen, s._shaded, np.array((0, 0, 13.0))
    s._seen = lambda v, f: seen(v + lift, f)

    def shade(v, f):
        d = s.smooth(-v[:, 2], 0.5, 11.5)[:, None]
        # softer than the kit's: per-vertex blotches read as noise
        return shaded(v + lift, f, dark=(0.48, 0.54, 0.64)) * (1 - d * (1 - np.array((0.34, 0.52, 0.74))))
    s._shaded = shade


@k.asset('grotto-arch-kit', cls='kit', cage=0.035, depth=0.11)
def grotto_kit():
    mods = arch()[0]
    c = mods.pop('crown')
    parts = s.kit({'crown': c, **mods})
    # the crown's ledges leave its low by more than the rest do: with the kit's cage the bake misses them (black patches).
    # First in the row, so it stands where sea.kit put it without knowing what stands before it.
    parts['crown'] = k.Part(s._mesh(c.hi, np.zeros(3), False), low=s._mesh(c.lo, np.zeros(3), True), at=(-c.bounds()[0][0], 0, 0), cage=0.1, depth=0.25)
    return parts


@k.asset('bluehole-rim-kit', cls='kit', cage=0.18, depth=0.36, margin_px=8)
def rim_kit():
    return s.kit(rim()[0])


if __file__ == 'eval':  # 'kiln run' only bakes
    weld_copies()
    soften()
    for i, make in (('grotto-arch', arch), ('bluehole-rim', rim)):  # the hole last: open_hole stays on
        if make is rim:
            open_hole()
        _, puts, opt = make()
        opt['lods'] = lod_shares(i, puts, opt['lod'], opt['lods'])
        s.assemble(i, puts, **opt)
