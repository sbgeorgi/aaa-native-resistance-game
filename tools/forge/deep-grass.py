"""Sea-floor flora and small life, one atlas: seagrass-kit (nodes grass_a/b/c, whip_a, whip_b, starfish, urchin, shells).
TIDE_OUT=deep bash .scratch/blend.sh tools/forge/deep-grass.py --only seagrass-kit   (add --sheet: sheets only)
Every node's origin is its foot. Grass, whips and ribbons carry _SWAY (0 foot .. 1 tip). Two-sided."""
import math
import os
import subprocess
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sea_lib as s  # noqa: E402
from sea_lib import Geo, Piece, mat  # noqa: E402

CUR = np.array((1.0, 0.25, 0.0))  # the one current every blade leans with
# The kit culls faces whose FRONT sees nothing; these blades are two-sided, so that punched holes in the ribbons.
s._cull = lambda objs, ground: 0
_collapse = s.lib.decimate


def _decimate(ob, tris):
    """The urchin's LOD: every second spine as a 3-sided needle plus the two bodies. Collapse decimation holed the body."""
    if ob.name != 'urchin':
        return _collapse(ob, tris)
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    seen, isles = set(), []
    for f in bm.faces:
        if f.index in seen:
            continue
        seen.add(f.index)
        isle, todo = [f], [f]
        while todo:
            for e in todo.pop().edges:
                for g in e.link_faces:
                    if g.index not in seen:
                        seen.add(g.index)
                        isle.append(g)
                        todo.append(g)
        isles.append(isle)
    drop, tips, n = [], [], 0
    for isle in isles:
        verts = list({v for f in isle for v in f.verts})
        if len(isle) == 3 and len(verts) == 6:  # a spine: two rings of three
            n += 1
            if n % 2:
                drop += isle
            else:  # the tip ring is the tight one
                size = lambda v: sum(sorted((v.co - w.co).length for w in verts if w is not v)[:2])
                tips.append(sorted(verts, key=size)[:3])
        elif len(isle) == 36 or max(v.co.z for v in verts) < 0.05:  # the orange ring and the sand: invisible at LOD range
            drop += isle
    bmesh.ops.delete(bm, geom=drop, context='FACES')
    for t in tips:
        bmesh.ops.pointmerge(bm, verts=t, merge_co=sum((v.co for v in t), t[0].co * 0) / 3)
    bm.to_mesh(ob.data)
    bm.free()


s.lib.decimate = _decimate


# ---------- materials ----------

def _grass(n, lo, mid, hi, end):
    t = n.m('ADD', n.tip, n.m('MULTIPLY', n.m('SUBTRACT', n.fbm((9, 9, 9), 3), 0.5), 0.28))
    c = n.ramp(t, (0.04, '#d9c57c'), (0.17, lo), (0.5, mid), (0.82, hi), (1.02, end))
    vein = n.fbm((330, 5, 7), 2)
    c = n.mix(c, '#2c4a0c', n.ss(vein, 0.46, 0.34, 0.0, 0.55))
    c = n.mix(c, '#e6f08a', n.ss(vein, 0.58, 0.70, 0.0, 0.35))
    crust = n.m('MULTIPLY', n.ss(n.cells(85), 0.34, 0.16), n.ss(t, 0.52, 0.82))
    c = n.mix(c, '#f1dfae', crust)
    return dict(base=c, rough=0.6, metal=0.0, h=n.m('ADD', vein, crust), bump=0.0016, shade=0.3)


def _ribbon(n):
    across = n.cav  # 1 on the midrib, 0 on the edges
    t = n.m('ADD', n.tip, n.m('MULTIPLY', n.m('SUBTRACT', n.fbm(5, 4), 0.5), 0.5))
    c = n.ramp(t, (0.02, '#5a3408'), (0.3, '#8f5c0c'), (0.65, '#bb8614'), (1.0, '#e8b935'))
    c = n.mix(c, '#6a5208', n.ss(n.fbm((28, 4, 7), 4), 0.52, 0.36, 0.0, 0.55))
    c = n.mix(c, '#ffd65a', n.ss(across, 0.82, 0.98))
    c = n.mix(c, '#f5a623', n.ss(across, 0.3, 0.0, 0.0, 0.8))
    c = n.mix(c, '#7a3a08', n.ss(n.cells(22), 0.30, 0.10, 0.0, 0.6))
    return dict(base=c, rough=0.45, metal=0.0, h=n.m('ADD', n.fbm((38, 5, 7), 3), n.m('MULTIPLY', across, 1.4)), bump=0.004, shade=0.3)


def _searod(n):
    t = n.m('ADD', n.tip, n.m('MULTIPLY', n.m('SUBTRACT', n.fbm(6, 3), 0.5), 0.3))
    c = n.ramp(t, (0.04, '#8a3a86'), (0.32, '#d8478e'), (0.62, '#ff7a55'), (0.84, '#ffb23a'), (1.0, '#ffe66a'))
    p = n.cells(38)
    dot = n.ss(p, 0.36, 0.2)
    c = n.mix(c, '#ffd9a8', n.m('MULTIPLY', dot, 0.8))
    c = n.mix(c, '#7a1e5a', n.ss(p, 0.5, 0.75, 0.0, 0.45))
    return dict(base=c, rough=0.7, metal=0.0, h=n.ss(p, 0.55, 0.1), bump=0.007, shade=0.4)


def _star(n):
    knob = n.tip
    c = n.ramp(n.fbm(22, 4), (0.3, '#c93f14'), (0.55, '#f26a1c'), (0.75, '#ff9a2e'))
    edge = n.cells(48, 'DISTANCE_TO_EDGE')
    c = n.mix(c, '#ffc766', n.ss(edge, 0.12, 0.03, 0.0, 0.85))
    c = n.mix(c, '#a12a10', n.m('MULTIPLY', n.ss(knob, 0.08, 0.3), n.ss(knob, 0.6, 0.35)))
    c = n.mix(c, '#fff0c4', n.ss(knob, 0.45, 0.85))
    grain = n.ss(n.cells(210), 0.45, 0.15)
    return dict(base=c, rough=0.7, metal=0.0, h=n.m('ADD', n.ss(edge, 0.12, 0.02), n.m('MULTIPLY', grain, 0.5)), bump=0.004, shade=0.5)


def _urchin(n):
    c = n.ramp(n.tip, (0.0, '#2b0d3e'), (0.3, '#54167a'), (0.62, '#8a37b0'), (0.82, '#4a1668'), (1.0, '#f0c4ff'))
    c = n.mix(c, '#c2466e', n.ss(n.cells(75), 0.26, 0.12, 0.0, 0.7))
    return dict(base=c, rough=0.32, metal=0.0, h=n.ss(n.cells(160), 0.5, 0.1), bump=0.0022, shade=0.35)


def _conch(n):
    c = n.ramp(n.fbm((26, 40, 40), 4), (0.34, '#a85a24'), (0.5, '#e2a35c'), (0.66, '#ffe3b4'))
    c = n.mix(c, '#fff0d4', n.ss(n.cells(60), 0.35, 0.15, 0.0, 0.5))
    lip = n.ss(n.tip, 0.25, 0.8)
    c = n.mix(c, n.ramp(n.tip, (0.3, '#ffd2ac'), (0.6, '#ffa08a'), (0.95, '#ee6c7c')), lip)
    c = n.mix(c, '#8c2438', n.ss(n.cav, 0.35, 0.8, 0.0, 0.9))
    ridge = n.ss(n.cells((12, 120, 120)), 0.2, 0.55)
    return dict(base=c, rough=n.lerp(0.55, 0.24, lip), metal=0.0, h=n.m('MULTIPLY', ridge, n.m('SUBTRACT', 1.0, lip)), bump=0.0025, shade=0.5)


s.KINDS.update({
    'grass': lambda n: _grass(n, '#2f5e10', '#56981a', '#8fc028', '#d8c23c'),
    'grass_old': lambda n: _grass(n, '#4a5410', '#8a8a1c', '#c9a526', '#a8662a'),
    'ribbon': _ribbon, 'searod': _searod, 'star': _star, 'urchin': _urchin,
    'bladder': lambda n: s._plain(n, '#b57408', '#ffd040', 0.3, 40, 0.001),
    'conch': _conch,
})


# ---------- parts ----------

def strip(fn, res, mat_, ph, chart=None):
    """High and low strip from fn(U, M, hi) -> (k, m, 3) rings; res = ((a, b) high, (a, b) low)."""
    geos = []
    for hi, (a, b) in zip((True, False), res):
        U, M = np.meshgrid(np.linspace(0, 1, a + 1), np.linspace(-1, 1, b + 1), indexing='ij')
        V = fn(U, M, hi)
        if b % 2:  # no centre column in a one-quad strip
            V_mid = (V[:, b // 2] + V[:, b // 2 + 1]) / 2
        else:
            V_mid = V[:, b // 2]
        g = s._loft(V, mat_, caps=False, loop=False, chart=chart)
        g.tip = U.ravel().copy()
        g.cav = 1 - np.abs(M.ravel())
        L = np.linalg.norm(np.diff(V_mid, axis=0), axis=1).sum()
        g.loc = np.stack([(np.sign(M) * np.linalg.norm(V - V_mid[:, None], axis=2)).ravel(), (U * L).ravel(), np.full(U.size, ph)], 1)  # true metres: veins and spots keep their shape
        g.pid = s._pid(int(ph * 10))
        geos.append(g)
    return Piece(geos[:1], geos[1:])


def blade(rng, root, az, h, w, bend, i, m, segs=6):
    d = np.array((math.cos(az), math.sin(az), 0))
    out, tw, lean = rng.uniform(0.04, 0.2), rng.uniform(-1.1, 1.1), rng.uniform(0.12, 0.3)
    side = np.array((-d[1], d[0], 0))

    def fn(U, M, hi):
        def centre(u):
            return root + h * (d * (out * u + bend * u ** 2)[..., None] + CUR * (lean * u ** 2)[..., None]) + \
                np.array((0, 0, 1.0)) * (h * (u - 0.55 * bend * u ** 2.4))[..., None]
        u = U[:, 0]
        C = centre(u)
        t = np.gradient(C, axis=0)
        t /= np.linalg.norm(t, axis=1, keepdims=True)
        a = side * np.cos(tw * u)[:, None] + d * np.sin(tw * u)[:, None]
        a = a - t * (a * t).sum(1, keepdims=True)
        a /= np.linalg.norm(a, axis=1, keepdims=True)
        nn = np.cross(a, t)
        wd = w * (0.62 + 0.38 * s.smooth(u, 0.0, 0.3)) * np.clip(np.sqrt(np.clip(1 - (np.clip(u - 0.74, 0, 1) / 0.26) ** 2, 0, 1)), 0.22, 1)
        V = C[:, None] + a[:, None] * (M * wd[:, None] / 2)[..., None]
        if hi:
            V = V + nn[:, None] * (0.0035 * (M ** 2 - 0.4))[..., None]
        return V
    return strip(fn, ((36, 4), (segs, 1)), m, i * 1.7 + 0.3)


def mound(w, d, h, seed, m, lo=(10, 2), lumps=0.35, power=2.0):
    return s.drift((w, d, h), m, seed, lo=lo, lumps=lumps, power=power)


def silt(w, d, h, seed, lo=(14, 2)):
    """Drifted sand at a foot: the rim dips under the floor so only a ragged heap shows."""
    m, geos = mat('sand', tint='#cdb79a'), []
    for a, b in ((56, 10), lo):
        r = np.maximum(np.linspace(0, 1, b + 1)[::-1], 1e-3)
        th = np.arange(a) * 2 * math.pi / a
        k = 1 + 0.22 * s.noise(np.stack([np.cos(th) * 1.7, np.sin(th) * 1.7, th * 0 + seed], 1), seed)
        V = np.stack([np.outer(r, np.cos(th) * k * w / 2), np.outer(r, np.sin(th) * k * d / 2),
                      np.outer(h * (1 - r ** 2) ** 1.3 - 0.35 * h * r ** 2, np.ones(a))], 2)
        g = s._loft(V, m, caps=False, arc=True)
        g.uv = g.v[g.f][..., :2]
        g.pid = s._pid(seed)
        g.dens = 0.6
        geos.append(g)
    return Piece(geos[:1], geos[1:])


def clump(seed, n, h, radius, w, old, segs=6):
    rng = np.random.default_rng(seed)
    p = silt(radius * 2.5, radius * 2.2, 0.035, seed)
    for i in range(n):
        a, r = rng.uniform(0, 6.283), radius * math.sqrt(rng.random())
        root = np.array((math.cos(a) * r, math.sin(a) * r, 0.008))
        dead = rng.random() < old
        L = h * rng.uniform(0.55, 1.08) * (0.6 if dead else 1)
        p += blade(rng, root, a + rng.uniform(-0.8, 0.8), L, w * rng.uniform(0.8, 1.15), rng.uniform(0.15, 0.6) + (0.35 if dead else 0),
                   seed * 50 + i, mat('grass_old' if dead else 'grass', wear=0), segs)
    return s.sway(p, h)


def holdfast(seed, r, h):
    p = silt(r * 3.6, r * 3.2, 0.05, seed + 1)
    rock = mound(r * 2.3, r * 2.0, h, seed, mat('coral_stone', pink=0.6, algae=0.35), lo=(10, 3), lumps=0.55, power=2.4)
    p += rock
    p += s.scatter(rock, lambda i: s.barnacles(mat('barnacle'), seed + i, n=5, r=0.016, area=0.04), 7, seed, lambda q, nn: (q[:, 2] > 0.04) * 1.0).hi_only()
    return p


def whips():
    rng = np.random.default_rng(21)
    p, m = holdfast(3, 0.24, 0.2), mat('searod', wear=0, algae=0.0)
    for i, H in enumerate((5.3, 4.5, 3.9, 3.1, 2.4, 1.7, 1.1)):
        a = i * 2.39996 + 0.4
        d, q = np.array((math.cos(a), math.sin(a), 0)), 0.14 * math.sqrt(i / 7)
        side = np.array((-d[1], d[0], 0))
        out, wig = rng.uniform(0.07, 0.17), rng.uniform(0.05, 0.1)
        pts = [d * q + d * (out * H * u ** 1.3) + CUR * (0.13 * H * u ** 2) + side * (wig * math.sin(u * 7 + i) * u) + (0, 0, 0.08 + H * u * (1 - 0.07 * u))
               for u in np.linspace(0, 1, 7)]
        r = 0.034 + 0.0052 * H
        p += s.tube(pts, np.linspace(r, r * 0.34, 7), m, 30 + i, lo_seg=4, lo_steps=int(4 + H * 1.25), hi_seg=14, res=0.018, tip=True, bumps=0.005, freq=40.0, chart=0.6).dens(0.7)
        if i < 4:  # a forked arm
            C = s.curve(pts, 100)
            o = C[int(rng.uniform(24, 46))]
            sg = 1 if i % 2 else -1
            arm = [o, o + side * sg * 0.22 + (0, 0, 0.18), o + side * sg * 0.34 + CUR * 0.08 + (0, 0, 0.62), o + side * sg * 0.38 + CUR * 0.2 + (0, 0, 0.3 + H * 0.24)]
            g = s.tube(arm, [r * 0.68, r * 0.55, r * 0.42, r * 0.22], m, 60 + i, lo_seg=4, lo_steps=6, hi_seg=12, res=0.018, tip=True, bumps=0.005, freq=40.0, chart=0.6)
            for x in g.hi + g.lo:
                x.tip = 0.35 + 0.65 * x.tip
            p += g.dens(0.7)
    return s.sway(p, 5.4)


def ribbons():
    rng = np.random.default_rng(8)
    p, m, gold = holdfast(11, 0.23, 0.17), mat('ribbon', wear=0), mat('bladder', wear=0)
    for i, H in enumerate((5.8, 5.1, 4.6, 4.0, 3.2, 2.2, 1.4)):
        a = i * 2.39996
        d = np.array((math.cos(a), math.sin(a), 0))
        wide = rng.uniform(0.2, 0.26) * (1 if H > 2 else 0.8)

        def path(u, H=H, i=i, d=d):
            return d * (0.08 + 0.07 * H * u)[..., None] + CUR * (0.17 * H * u ** 2)[..., None] + \
                np.stack([0.15 * np.sin(u * 5.5 + i) * u, 0.15 * np.cos(u * 4.3 + i * 2) * u, 0.07 + H * u * (1 - 0.08 * u)], -1)

        def fn(U, M, hi, H=H, i=i, path=path, wide=wide):
            u = U[:, 0]
            t = np.gradient(path(u), axis=0)
            t /= np.linalg.norm(t, axis=1, keepdims=True)
            phi = i * 1.3 + u * 3.6
            ac = np.stack([np.cos(phi), np.sin(phi), 0 * u], 1)
            ac -= t * (ac * t).sum(1, keepdims=True)
            ac /= np.linalg.norm(ac, axis=1, keepdims=True)
            nn = np.cross(ac, t)
            wd = wide * (0.16 + 0.84 * s.smooth(u, 0.03, 0.2)) * np.sqrt(np.clip(1 - (np.clip(u - 0.7, 0, 1) / 0.3) ** 2, 0.02, 1)) * (1 + 0.22 * np.sin(u * H * 5.3 + i * 2))
            ph = u * H * 8.5 + i
            ruff = np.sin(ph)[:, None] * (0.036 * M + 0.022 * (0.6 + 0.4 * M ** 2)) * s.smooth(u, 0.05, 0.2)[:, None]
            V = path(u)[:, None] + ac[:, None] * (M * wd[:, None] / 2)[..., None] + nn[:, None] * ruff[..., None]
            if hi:
                V = V + nn[:, None] * (0.008 * np.exp(-(M / 0.16) ** 2) - 0.002)[..., None]
            return V
        p += strip(fn, ((190, 6), (int(8 + H * 4.6), 1)), m, i * 2.1 + 0.5, chart=0.7).dens(0.8)
        if i < 4:  # gas bladders along the lower ribbon
            for j, u in enumerate((0.16, 0.27, 0.41)[:2 if i < 2 else 1]):
                c = path(np.float64(u)) + d * 0.045
                R = 0.066 - 0.007 * j
                ball = s.lathe([(0, -R * 1.3), (R * 0.75, -R * 0.9), (R, 0), (R * 0.75, R * 0.9), (0, R * 1.3)], gold, i * 5 + j, lo_seg=6, hi_seg=28, soften=2, res=0.008,
                               lo_profile=[(0, -R * 1.3), (R * 0.9, -R * 0.72), (R * 1.06, R * 0.08), (R * 0.7, R * 0.95), (0, R * 1.3)])
                for x in ball.hi + ball.lo:
                    x.tip = np.full(len(x.v), 0.6)
                p += ball.at(*c, rx=12 * math.sin(a), ry=-12 * math.cos(a))
    return s.sway(p, 5.8)


def star(R, rin, H, spin, a_lo, seed):
    """Cushion sea star: knobs sit on lattice points of the low mesh so they make its silhouette too."""
    m, geos = mat('star', wear=0), []
    for a, b in ((200, 70), (a_lo, 5)):
        r = np.maximum(np.linspace(0, 1, b + 1)[::-1], 1e-3)
        th = np.arange(a) * 2 * math.pi / a
        ph = (th * 5 / (2 * math.pi)) % 1
        dist = np.minimum(ph, 1 - ph)  # 0 on an arm axis, 0.5 between arms
        arm = (1 - 2 * dist) ** 1.9
        rr = np.outer(r, rin + (R - rin) * arm)
        rk, TH = np.meshgrid(r, th, indexing='ij')
        z = 0.8 * H * (1 - rk ** 2.4) ** 0.55 * (0.5 + 0.5 * arm ** 0.6 + 0.3 * (1 - rk)) + 0.006 + 0.012 * rk ** 4 * arm ** 2
        x, y = rr * np.cos(TH), rr * np.sin(TH)
        knob = np.zeros_like(z)
        for k in range(5):
            ax = k * 2 * math.pi / 5
            for q in (0.2, 0.4, 0.6, 0.8):
                c = q * (rin + (R - rin))
                knob = np.maximum(knob, np.exp(-(((x - c * math.cos(ax)) ** 2 + (y - c * math.sin(ax)) ** 2) / (R * 0.043) ** 2)))
        z = z + knob * R * 0.04 + np.exp(-(rk / 0.08) ** 2) * R * 0.04
        V = np.stack([x, y, z], 2)
        g = s._loft(V, m, caps=False, arc=True)
        g.uv = g.v[g.f][..., :2]
        g.tip = knob.ravel()
        g.pid = s._pid(seed)
        geos.append(g)
    return Piece(geos[:1], geos[1:]).at(rz=spin)


def starfish():
    p = silt(0.5, 0.46, 0.022, 31)
    p += star(0.25, 0.1, 0.075, 12, 40, 1).at(z=0.014)
    p += star(0.12, 0.052, 0.04, 47, 20, 2).at(0.24, -0.2, 0.012, ry=-6)
    return p


def spine(base, d, L, r, m, seed):
    d = d / np.linalg.norm(d)
    a = np.cross(d, (0.3, 0.2, 0.93) if abs(d[2]) < 0.9 else (1, 0, 0))
    a /= np.linalg.norm(a)
    b = np.cross(d, a)
    geos = []
    for k, steps, fat in ((10, 14, 1.0), (3, 1, 1.25)):
        u = np.linspace(0, 1, steps + 1)
        th = np.arange(k) * 2 * math.pi / k
        rad = r * fat * (1 - u) + 0.0008
        V = base + d * (u * L)[:, None, None] + (a * np.cos(th)[None, :, None] + b * np.sin(th)[None, :, None]) * rad[:, None, None]
        g = s._loft(V, m, caps=False, chart=None)
        g.tip = np.repeat(u, k)
        g.pid = s._pid(seed)
        geos.append(g)
    return Piece(geos[:1], geos[1:])


def one_urchin(R, n, L, seed):
    rng, m = np.random.default_rng(seed), mat('urchin', wear=0)
    body = s.lathe([(0, 0), (R * 0.75, R * 0.08), (R, R * 0.5), (R * 0.82, R * 1.05), (R * 0.42, R * 1.34), (0, R * 1.4)], m, seed, lo_seg=10, hi_seg=64, soften=2,
                   lo_profile=[(R * 0.75, R * 0.08), (R, R * 0.55), (R * 0.75, R * 1.12), (0, R * 1.4)])
    for g in body.hi + body.lo:
        g.tip = np.full(len(g.v), 0.12)
    p = body
    for i in range(n):
        z = 1 - 1.12 * (i + 0.5) / n
        q, a = math.sqrt(max(0, 1 - z * z)), i * 2.39996
        d = np.array((q * math.cos(a), q * math.sin(a), z)) + rng.normal(0, 0.11, 3)
        d /= np.linalg.norm(d)
        base = np.array((0, 0, R * 0.68)) + d * R * 0.8
        ln = L * rng.uniform(0.6, 1.15)
        if d[2] < 0:
            ln = min(ln, (base[2] - 0.006) / -d[2])
        p += spine(base, d, ln, R * 0.115, m, seed + i)
    p += s.tube([(math.cos(a) * R * 0.3, math.sin(a) * R * 0.3, R * 1.39) for a in np.linspace(0, 6.283, 9)[:-1]], R * 0.085, mat('coral_orange', wear=0), seed,
                lo_seg=4, lo_steps=8, hi_seg=12, closed=True, caps=False, res=0.003)
    return p


def urchin():
    p = silt(0.4, 0.34, 0.03, 41)
    p += one_urchin(0.085, 56, 0.2, 2).at(-0.02, 0.01, 0.018)
    p += one_urchin(0.045, 21, 0.11, 7).at(0.17, -0.11, 0.008)
    return p


def conch(L):
    """Queen conch lying along x: stepped spire with shoulder knobs, flared pink lip turned up and to the front."""
    m, geos = mat('conch', wear=0), []
    few = np.array((0.0, 0.1, 0.2, 0.34, 0.45, 0.58, 0.72, 0.86, 1.0))
    for t, k, fat in ((np.linspace(0, 1, 101), 128, 1.0), (few, 16, 1.02)):
        R = L * np.interp(t, (0, 0.1, 0.2, 0.34, 0.46, 0.58, 0.72, 0.86, 1.0), (0.004, 0.075, 0.13, 0.25, 0.265, 0.235, 0.17, 0.08, 0.02))
        th = np.arange(k) * 2 * math.pi / k
        T, TH = np.meshgrid(t, th, indexing='ij')
        knob = np.clip(np.cos(8 * TH), 0, 1) ** 2 * (0.5 * np.exp(-((T - 0.34) / 0.065) ** 2) + 0.35 * np.exp(-((T - 0.2) / 0.045) ** 2))
        off = np.angle(np.exp(1j * (TH - math.radians(157.5))))
        lip = np.exp(-(off / 0.7) ** 2) * np.exp(-((T - 0.62) / 0.27) ** 2)
        rr = R[:, None] * (1 + knob + 0.55 * lip) * fat
        V = np.stack([(T - 0.5) * L, rr * np.cos(TH), rr * np.sin(TH) * 0.86], 2)
        g = s._loft(V, m, caps=False, arc=True)
        g.tip = lip.ravel()
        g.cav = (np.exp(-(off / 0.2) ** 2) * np.exp(-((T - 0.66) / 0.2) ** 2)).ravel()  # the mouth, painted
        g.pid = 0.37
        geos.append(g)
    z = -geos[1].v[:, 2].min()
    return Piece(geos[:1], geos[1:]).at(z=z - 0.012)


def shells():
    rng = np.random.default_rng(12)
    sh, na, pink = mat('shell', sand=0.25), mat('nacre', sand=0.2), mat('coral_pink', sand=0.2)
    p = silt(0.66, 0.52, 0.032, 51)
    p += conch(0.33).at(-0.1, 0.05, 0.008, rz=-24).dens(1.4)
    p += s.shell('scallop', 0.17, mat('shell', tint='#ff9a5c'), 4).at(0.2, -0.11, 0.016, rz=25, rx=3)
    p += s.shell('scallop', 0.11, na, 5).at(-0.26, -0.17, 0.02, rz=150, ry=-12)
    p += s.shell('cowrie', 0.09, mat('shell', tint='#c9854a'), 6).at(0.0, -0.21, 0.016, rz=70)
    p += s.shell('cowrie', 0.065, na, 7).at(0.27, 0.13, 0.018, rz=-40)
    for i, (x, y, a) in enumerate(((0.22, 0.04, 20), (0.16, 0.19, 130), (-0.3, 0.09, 75))):  # broken coral fingers
        d = np.array((math.cos(math.radians(a)), math.sin(math.radians(a)), 0))
        c = np.array((x, y, 0.035))
        side = np.array((-d[1], d[0], 0))
        m = pink if i != 1 else mat('bone')
        for j, (pts, r0) in enumerate((([c - d * 0.08, c + (0, 0, 0.012), c + d * 0.075], 0.014), ([c, c + d * 0.035 + side * 0.035, c + d * 0.05 + side * 0.07], 0.01))):
            p += s.tube(pts, [r0, r0 * 0.8, r0 * 0.4], m, 70 + i * 2 + j, lo_seg=4, lo_steps=2, hi_seg=14, bumps=0.003, freq=60, res=0.005)
    for i in range(9):
        a, r = rng.uniform(0, 6.283), rng.uniform(0.12, 0.27)
        x, y = math.cos(a) * r, math.sin(a) * r * 0.8
        k = s.shell('scallop' if i % 3 else 'cowrie', rng.uniform(0.025, 0.05), sh if i % 2 else na, 20 + i)
        p += k.at(x, y, 0.024 * (1 - (r / 0.33) ** 2) + 0.004, rz=rng.uniform(0, 360)).hi_only()
    return p


def kit():
    parts = dict(
        grass_a=clump(1, 40, 0.55, 0.13, 0.026, 0.06),
        grass_b=clump(2, 32, 0.45, 0.17, 0.03, 0.14),
        grass_c=clump(3, 30, 0.32, 0.12, 0.022, 0.22, segs=5),
        whip_a=whips(), whip_b=ribbons(),
        starfish=starfish().dens(1.5), urchin=urchin().dens(1.3), shells=shells().dens(1.4))
    return dict(nodes={k: (p, (0, 0, 0)) for k, p in parts.items()}, size=1024, orm=512, tris=6200, lod=1520, cap_kb=700, lod_kb=220,
                two_sided=True, cage=0.008, depth=0.022, margin=0.0025, samples=8)


def close_sheet(i):
    """A second picture of the three ground nodes only, so they can be judged close."""
    js = """
import { pathToFileURL } from 'node:url'
const mod = p => import(pathToFileURL(`${process.env.TIDEBORN_ASSET_TOOLS || 'C:/HELLOWORLD/.tideborn-asset-tools'}/node_modules/${p}`).href)
const { NodeIO } = await mod('@gltf-transform/core/dist/index.js'); const { ALL_EXTENSIONS } = await mod('@gltf-transform/extensions/dist/index.js'); const { MeshoptDecoder, MeshoptEncoder } = await mod('meshoptimizer/index.module.js')
await MeshoptDecoder.ready; await MeshoptEncoder.ready
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder })
for (const sfx of ['', '-lod']) { const d = await io.read(process.argv[1] + sfx + '.glb'); d.getRoot().listNodes().filter(n => /^(whip|grass)/.test(n.getName())).forEach(n => n.dispose()); await io.write(process.argv[1] + '-close' + sfx + '.glb', d) }
"""
    base = f'{s.PUBLIC}/{i}'
    subprocess.run(['node', '--input-type=module', '-e', js, base], cwd=s.ROOT, check=True, timeout=120)
    try:
        s.sheet(i + '-close', out=f'{s.SOURCE}/{i}-close-sheet.jpg', spread=True)
    finally:
        for sfx in ('', '-lod'):
            os.remove(f'{base}-close{sfx}.glb')


ASSETS = {'seagrass-kit': kit}

if __name__ == '__main__':
    pick, sheet_only = s.only(ASSETS)
    for i in pick:
        if not sheet_only:
            s.reset()
            s.build(i, **ASSETS[i]())
        s.sheet(i, spread=True)
        close_sheet(i)
