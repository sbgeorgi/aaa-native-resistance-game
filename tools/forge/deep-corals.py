"""coral-kit: eight living corals on one atlas, one node each, origin at its foot.
TIDE_OUT=deep bash .scratch/blend.sh tools/forge/deep-corals.py --only coral-kit [--sheet]"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
import sea_lib as s
from sea_lib import mat

TAU = 2 * math.pi

# deep (base, grooves) -> body -> tip. Warm and saturated: blue water eats red first.
COLOURS = {
    'k_stag': ('#b0234a', '#ff6458', '#7ff7e2'),
    'k_elk': ('#8e2c10', '#ff761c', '#ffd2a0'),
    'k_brain': ('#3d6a1e', '#e8bc14', '#fff650'),
    'k_fan': ('#4b168c', '#a238e6', '#ff86d6'),
    'k_tube': ('#40188a', '#8a46ea', '#48f5e4'),
    'k_table': ('#54207e', '#b84ccc', '#4cf5da'),
    'k_pillar': ('#a84a10', '#f29a14', '#ffe858'),
    'k_sponge': ('#86142a', '#f2442e', '#ffac62'),
}


def colour(k, **kw):
    s.KINDS[k] = lambda n, c=COLOURS[k]: s._coral(n, *c)
    return mat(k, **kw)


def tint(piece, fn):
    """Set the colour ramp position (0 deep .. 1 tip) from the vertex positions."""
    for g in piece.hi + piece.lo:
        g.tip = np.clip(fn(g.v), 0, 1)
    return piece


def knobs(piece, amp, freq, seed):
    for g in piece.hi:
        g.push(amp * s.smooth(s.noise(g.v * freq, seed), 0.0, 0.5))
    return piece


def pushed(piece, fn):
    """Relief for the bake only. A low mesh that samples it strays past the cage and the missed faces ship as alpha holes."""
    for g in piece.hi:
        g.push(fn(g.v, np.arctan2(g.v[:, 1], g.v[:, 0])))
    return piece


def limb(ctl, rad, t0, t1, m, seed, lo_seg=5, lo_steps=4, hi_seg=14, knob=0.008, freq=38, res=0.012):
    p = s.tube(ctl, rad, m, seed, lo_seg=lo_seg, lo_steps=lo_steps, hi_seg=hi_seg, res=res)
    for g, k in [(g, hi_seg) for g in p.hi] + [(g, lo_seg) for g in p.lo]:
        g.tip = t0 + (t1 - t0) * np.repeat(np.linspace(0, 1, len(g.v) // k), k)
    return knobs(p, knob, freq, seed)


def unit(v):
    return v / max(np.linalg.norm(v), 1e-9)


def foot(r, seed, stones=4):
    """Rubble the colony grew on, with sand drifted against it: the same base under all eight."""
    rng = np.random.default_rng(seed + 500)
    rock = mat('coral_stone', algae=0.35, pink=0.6)
    R = r * 1.5
    rim = lambda v: 1 + 0.26 * s.noise(np.stack([np.cos(np.arctan2(v[:, 1], v[:, 0])) * 2.2, np.sin(np.arctan2(v[:, 1], v[:, 0])) * 2.2, v[:, 0] * 0 + seed], 1), seed)
    out = s.lathe([(R, 0), (R * 0.72, 0.018), (R * 0.4, 0.05), (0, 0.06)], mat('sand', tint='#efdcb4'), seed, lo_seg=22, hi_seg=72, res=R / 8)
    out = out.warp(lambda v: v * np.stack([rim(v), rim(v), v[:, 0] * 0 + 1], 1)).dens(0.45)
    for i in range(stones):
        a, d = i * TAU / stones + rng.uniform(-0.5, 0.5), r * rng.uniform(0.45, 0.85) * (i > 0)
        R = r * (0.75 if i == 0 else rng.uniform(0.25, 0.45))
        p = s.lathe([(R, 0), (R * 0.95, R * 0.28), (R * 0.66, R * 0.5), (0, R * 0.58)], rock, seed + i, lo_seg=7, hi_seg=32, res=R / 9,
                    disp=lambda th, sl, v: R * 0.2 * s.fbm(v * (3.5 / R), seed + i, 3))
        p = p.at(math.cos(a) * d, math.sin(a) * d, -0.01, rz=rng.uniform(0, 360)).dens(0.6)
        out += p
        if i:
            out += s.barnacles(mat('barnacle'), seed + i, n=3, r=0.022, area=R * 0.5).at(math.cos(a) * d, math.sin(a) * d, R * 0.5).hi_only()
    return out


def staghorn(seed=3):
    rng, m = np.random.default_rng(seed), colour('k_stag')
    out = foot(0.3, seed)
    for i in range(9):
        a = i * TAU / 9 * 2 + rng.uniform(-0.3, 0.3)  # twice round, so the two tiers alternate
        el = math.radians(rng.uniform(62, 80) if i % 3 == 0 else rng.uniform(28, 52))
        L = rng.uniform(0.82, 1.02)
        p0 = np.array([math.cos(a) * 0.08, math.sin(a) * 0.08, 0.08])
        d = np.array([math.cos(a) * math.cos(el), math.sin(a) * math.cos(el), math.sin(el)])
        p2 = p0 + d * L + (0, 0, 0.16)
        p1 = p0 + d * L * 0.5 + rng.normal(size=3) * 0.05
        out += limb([p0, p1, p2 - d * 0.04, p2], [0.074, 0.056, 0.044, 0.022], 0.02, 1.0, m, seed + i, lo_steps=4)
        C = s.curve([p0, p1, p2 - d * 0.04, p2], 50)
        for j, u in enumerate((0.3, 0.48, 0.66, 0.8)):
            q = C[int(u * 49)]
            tan = unit(C[int(u * 49) + 1] - q)
            side = unit(np.cross(tan, (0, 0, 1))) * (1 if (i + j) % 2 else -1)
            e = unit(tan * 0.5 + side * rng.uniform(0.5, 0.9) + (0, 0, rng.uniform(0.35, 0.8)))
            ln = rng.uniform(0.18, 0.34) * (1.15 - u * 0.4)
            out += limb([q, q + e * ln * 0.55, q + e * ln + (0, 0, ln * 0.2)], [0.044 * (1.2 - u * 0.4), 0.033, 0.016], u * 0.7, 1.0, m, seed + 20 + i * 5 + j, lo_steps=2, knob=0.007)
    return out


def blade(ctl, w0, w1, th, m, seed, lobes):
    """One flattened elkhorn antler: elliptical rings along a path, the far end cut into lobes."""
    pieces = []
    for n, k in ((70, 44), (7, 10)):
        C = s.curve(ctl, n)
        u = np.linspace(0, 1, n)
        T = np.gradient(C, axis=0)
        T /= np.linalg.norm(T, axis=1, keepdims=True)
        L = np.cross((0, 0, 1), T)
        L /= np.linalg.norm(L, axis=1, keepdims=True)
        N = np.cross(T, L)
        a = np.arange(k) * TAU / k
        ca, sa = np.cos(a), np.sin(a)
        W = (w0 + (w1 - w0) * s.smooth(u, 0.0, 0.75)) * (1 - 0.3 * s.smooth(u, 0.88, 1.0))
        H = th * (1 - 0.55 * u) * (1 - 0.6 * s.smooth(u, 0.9, 1.0))
        reach = s.smooth(u, 0.55, 1.0) ** 2 * np.linalg.norm(ctl[-1] - ctl[0]) * 0.11
        tooth = np.abs(np.sin(ca * lobes * 1.45 + seed)) - 0.4
        R = C[:, None] + L[:, None] * (W[:, None] * ca)[..., None] + N[:, None] * (H[:, None] * sa)[..., None] + T[:, None] * (reach[:, None] * tooth)[..., None]
        g = s._loft(R, m, chart=0.4)
        g.tip = np.clip(np.maximum(np.repeat(u, k) * 0.62, np.abs(np.tile(ca, n)) ** 6 * 0.9 * np.repeat(s.smooth(u, 0.2, 0.7), k) + s.smooth(np.repeat(u, k), 0.82, 1.0)), 0, 1)
        g.pid = s._pid(seed)
        pieces.append(g)
    return knobs(s.Piece(pieces[:1], pieces[1:]), 0.011, 30, seed)


def elkhorn(seed=5):
    rng, m = np.random.default_rng(seed), colour('k_elk')
    out = foot(0.34, seed)
    out += limb([(0, 0, 0), (0.03, 0.02, 0.3), (0, 0, 0.55)], [0.22, 0.14, 0.15], 0.0, 0.3, m, seed, lo_seg=8, lo_steps=3, hi_seg=40, knob=0.016)

    def fingers(end, along, n, base, size):
        p = s.Piece()
        side = unit(np.cross(along, (0, 0, 1)))
        for j in range(n):
            k = j / (n - 1) * 2 - 1
            e = unit(along + side * k * 0.9 + (0, 0, rng.uniform(0.1, 0.55)))
            q = end + side * k * base - along * 0.07 * (1 + abs(k))
            ln = size * rng.uniform(0.55, 0.9)
            p += limb([q, q + e * ln * 0.55, q + e * ln + (0, 0, ln * 0.2)], [0.064, 0.05, 0.022], 0.45, 0.82, m, seed + 60 + j, lo_seg=5, lo_steps=2, knob=0.009)
        return p

    for i, (az, reach, z) in enumerate(((10, 0.92, 0.9), (82, 0.66, 1.32), (158, 0.86, 0.74), (232, 0.68, 1.2), (305, 0.82, 0.88))):
        a = math.radians(az)
        d = np.array([math.cos(a), math.sin(a), 0])
        z0 = 0.36 + 0.05 * (i % 3)
        ctl = np.array([d * 0.03 + (0, 0, z0), d * reach * 0.4 + (0, 0, z0 + (z - z0) * 0.68), d * reach * 0.82 + (0, 0, z)])
        out += blade(ctl, 0.085, rng.uniform(0.21, 0.27), 0.06, m, seed + i, 3)
        out += fingers(ctl[2], unit(ctl[2] - ctl[1]), 4, 0.15, 0.2)
        a2 = a + math.radians(48 if i % 2 else -48)
        d2 = np.array([math.cos(a2), math.sin(a2), 0])
        q = s.curve(ctl, 40)[17]
        fork = np.array([q, q + d2 * reach * 0.22 + (0, 0, 0.1), q + d2 * reach * 0.42 + (0, 0, 0.16)])
        out += blade(fork, 0.08, 0.15, 0.045, m, seed + 10 + i, 3)
        out += fingers(fork[2], unit(fork[2] - fork[1]), 3, 0.08, 0.14)
    return out


def brain(seed=2):
    m = colour('k_brain')
    out = foot(0.52, seed, 5)
    for k, (size, at, lo) in enumerate((((1.2, 1.05, 0.68), (0, 0, 0.08), (32, 12)), ((0.45, 0.45, 0.3), (0.55, -0.36, 0.04), (14, 6)))):
        p = s.coral_brain(size, m, seed + k, ridge=0.03, pitch=0.085, lo=lo, hi=(200, 100) if k == 0 else (90, 44))
        out += p.at(*at)
    return out


def fan(seed=4):
    m = colour('k_fan')
    out = foot(0.3, seed)
    out += s.sea_fan(1.55, 1.6, m, seed, r=0.019, card=(12, 16), bend=0.11).at(0, 0, 0.12)
    out += s.sea_fan(0.95, 1.0, m, seed + 1, r=0.015, card=(8, 10), bend=0.08).at(0.3, -0.17, 0.08, ry=24, rz=-22)
    return out


def tubes(seed=6):
    m = colour('k_tube')
    out = foot(0.3, seed)
    # sponge_tubes() in the kit meshes at 4 mm: half a million triangles for this one node
    rng = np.random.default_rng(seed)
    for i in range(7):
        H, R = 1.15 * (1 if i == 0 else rng.uniform(0.42, 0.86)), 0.095 * rng.uniform(0.85, 1.2)
        pr = [(R * 0.62, 0), (R * 0.82, H * 0.3), (R * 0.95, H * 0.72), (R * 1.16, H * 0.95), (R * 1.02, H), (R * 0.76, H * 0.97), (R * 0.62, H * 0.8), (R * 0.42, H * 0.55), (0, H * 0.5)]
        p = s.lathe(pr, m, seed + i, lo_seg=10, hi_seg=32, res=0.016)
        pushed(p, lambda v, th: R * (0.09 * s.noise(v * 1.6 / R, seed + i) + 0.07 * np.sin(th * 8 + 3 * s.noise(v * 9, seed))))
        tint(p, lambda v: np.where((np.hypot(v[:, 0], v[:, 1]) < R * 0.7) & (v[:, 2] > H * 0.3), 0.04, 0.05 + 0.5 * v[:, 2] / H + 0.5 * s.smooth(v[:, 2] / H, 0.82, 0.97)))
        a, lean = i * 2.39996, rng.uniform(0.13, 0.36) if i else 0.04
        d = 0.15 * math.sqrt(i)
        out += p.warp(lambda v: v + np.stack([math.cos(a) * (d + v[:, 2] * lean + v[:, 2] ** 2 * 0.1), math.sin(a) * (d + v[:, 2] * lean), v[:, 2] * 0], 1)).at(0, 0, 0.04)
    return out


def table(seed=8):
    rng, m = np.random.default_rng(seed), colour('k_table')
    out = foot(0.36, seed)
    out += limb([(0, 0, 0), (0.05, 0, 0.3), (0.02, 0, 0.6)], [0.19, 0.11, 0.2], 0.0, 0.25, m, seed, lo_seg=8, lo_steps=3, hi_seg=40, knob=0.012)
    for k, (R, cx, cy, z) in enumerate(((0.82, 0.02, 0.0, 0.62), (0.4, 0.5, -0.35, 0.34))):
        rim = lambda v: 1 + 0.2 * s.noise(np.stack([np.arctan2(v[:, 1], v[:, 0]) * 3.0, v[:, 0] * 0 + k, v[:, 0] * 0], 1), seed)
        p = s.lathe([(0, -0.08), (R * 0.3, -0.05), (R * 0.75, 0.01), (R, 0.06), (R * 0.97, 0.11), (R * 0.6, 0.11), (0, 0.09)], m, seed + k, lo_seg=30, hi_seg=90, res=0.016)
        tint(p, lambda v: 0.1 + 0.6 * s.smooth(np.hypot(v[:, 0], v[:, 1]) / R, 0.45, 1.0) * s.smooth(v[:, 2], 0.0, 0.08) + 0.18 * (v[:, 2] > 0.085))
        out += knobs(p, 0.012, 34, seed).warp(lambda v: v * np.stack([rim(v), rim(v), v[:, 0] * 0 + 1], 1)).at(cx, cy, z)
        n = 112 if k == 0 else 28
        for i in range(n):
            a, q = i * 2.39996, math.sqrt((i + 0.5) / n)
            d = np.array([math.cos(a), math.sin(a), 0])
            p0 = d * R * q * 0.98 + (cx, cy, z + 0.08)
            lean = d * q * q * 0.09
            h = rng.uniform(0.035, 0.125)
            out += limb([p0, p0 + lean * 0.5 + (0, 0, h * 0.6), p0 + lean + (0, 0, h)], [0.046, 0.036, 0.018], 0.3 + 0.2 * q, 1.0, m, seed + i, lo_seg=4, lo_steps=1, hi_seg=12, knob=0.008, freq=55)
    return out


def pillar(seed=9):
    rng, m = np.random.default_rng(seed), colour('k_pillar')
    out = foot(0.45, seed, 5)
    for i, (x, y, H, r) in enumerate(((0, 0.02, 2.15, 0.165), (0.29, -0.05, 1.62, 0.14), (-0.27, -0.1, 1.3, 0.135), (-0.14, 0.24, 1.78, 0.13), (0.14, -0.3, 0.8, 0.12), (-0.42, 0.14, 0.62, 0.11))):
        p = s.lathe([(r * 1.2, 0), (r * 0.92, H * 0.2), (r * 1.06, H * 0.45), (r * 0.9, H * 0.66), (r, H * 0.86), (r * 0.82, H - r * 0.55), (r * 0.45, H - r * 0.12), (0, H)], m, seed + i,
                    lo_seg=12, hi_seg=44, res=0.018)
        pushed(p, lambda v, th: 0.022 * s.fbm(v * 6.5, seed + i, 3) - 0.016 * np.abs(np.sin(th * 5 + 3 * s.noise(v * 4, seed))) + 0.014 * s.smooth(s.noise(v * 30, seed), 0.0, 0.5))
        tint(p, lambda v: 0.06 + 0.94 * np.clip(v[:, 2] / H, 0, 1) ** 1.4 + 0.24 * s.noise(v * 6.5, seed + i))
        ax, ay = x * 0.22 + rng.uniform(-0.03, 0.03), y * 0.22 + rng.uniform(-0.03, 0.03)
        out += p.warp(lambda v: v + np.stack([x + ax * v[:, 2] + 0.025 * np.sin(v[:, 2] * 4 + i), y + ay * v[:, 2], v[:, 2] * 0], 1))
    return out


def sponge(seed=11):
    m = colour('k_sponge')
    out = foot(0.42, seed)
    for k, (H, R, x, y, seg) in enumerate(((0.95, 0.42, 0, 0, 36), (0.55, 0.2, 0.46, -0.2, 14), (0.4, 0.16, -0.4, -0.28, 14))):
        pr = [(R * 0.55, 0), (R * 0.82, H * 0.18), (R, H * 0.48), (R * 0.97, H * 0.76), (R * 0.84, H * 0.94), (R * 0.7, H), (R * 0.58, H * 0.92), (R * 0.46, H * 0.62), (R * 0.28, H * 0.42), (0, H * 0.38)]
        p = s.lathe(pr, m, seed + k, lo_seg=seg, hi_seg=110 if k == 0 else 56, res=0.015)
        pushed(p, lambda v, th: R * (0.065 * (np.abs(np.sin(th * 6 + 2.5 * s.noise(v * 3.5, seed))) - 0.6) - 0.06 * s.smooth(s.noise(v * 17, seed + k), 0.15, 0.5)))
        tint(p, lambda v: np.where(np.hypot(v[:, 0], v[:, 1]) < R * 0.62, 0.05, 0.1 + 0.9 * (v[:, 2] / H) ** 2))
        out += p.at(x, y, 0.05, rx=y * 25, ry=x * 25)
    return out


# +y is away from the camera: the sheet's spread() keeps the two rows apart this way (the game reads each node in its own space)
MAKERS = {'brain': (brain, 1), 'elkhorn': (elkhorn, 1), 'fan': (fan, 1), 'pillar': (pillar, 1),
          'sponge': (sponge, -1), 'staghorn': (staghorn, -1), 'table': (table, -1), 'tubes': (tubes, -1)}


STATS = []


def coral_kit():
    nodes = {}
    STATS.clear()
    for k, (make, side) in MAKERS.items():
        p = make()
        lo, hi = p.bounds()
        high = sum(len(g.f) + int((g.f[:, 3] >= 0).sum()) for g in p.hi)
        STATS.append(f'{k} {hi[0] - lo[0]:.2f}x{hi[1] - lo[1]:.2f}x{hi[2]:.2f} m, high {high // 1000}k')
        nodes[k] = (p.at(0, side * 1.1, 0), (0, side * 1.1, 0))
    return dict(nodes=nodes, size=1024, orm=512, tris=16000, lod=3000, cap_kb=900, lod_kb=300, alpha=True, two_sided=True, cage=0.045, samples=8)


ASSETS = {'coral-kit': coral_kit}
if __name__ == '__main__':
    pick, sheet_only = s.only(ASSETS)
    for i in pick:
        if not sheet_only:
            s.reset()
            s.build(i, **ASSETS[i]())
            s.log('; '.join(STATS))
        s.sheet(i, spread=True)
