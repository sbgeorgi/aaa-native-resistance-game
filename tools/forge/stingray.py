"""The stingray that lies in the sand: a 1.1 m speckled disc with a whip tail and its barb. A prop, not a rig (the game ripples it).

  TIDE_OUT=deep bash .scratch/blend.sh tools/forge/stingray.py --only stingray [--sheet]
Node 'base'. Origin on the sea bed under the middle of the DISC; head toward -y here = +z in the game, tail toward -z.
"""
import math
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sea_lib as s  # noqa: E402
from sea_lib import Geo, Piece, mat, noise, smooth  # noqa: E402

EYES = [(sx * 0.082, -0.255) for sx in (-1, 1)]
SPOTS = np.random.default_rng(6).uniform((0.09, -0.24), (0.46, 0.27), (16, 2))  # mirrored blotches, our own pattern


def _ray(n):
    a, b = n.fbm(11, 4), n.fbm(85, 3)
    base = n.ramp(a, (0.3, '#4f391f'), (0.5, '#705428'), (0.72, '#8f7038'))
    base = n.mix(base, '#24190f', n.attr('cav'))
    base = n.mix(base, '#e6cf8e', n.attr('tip'))
    h = n.m('ADD', n.m('MULTIPLY', b, 0.6), n.m('MULTIPLY', n.ss(n.cells(48), 0.5, 0.1), 0.5))
    return dict(base=base, rough=n.lerp(0.34, 0.55, b), metal=0.0, h=h, bump=0.0022, worn='#b59a62', edge=0.002, wornrough=0.4)


s.KINDS.update(
    ray=_ray,
    ray_eye=lambda n: s._plain(n, '#a85f0c', '#e09a24', 0.1),
    ray_pupil=lambda n: s._plain(n, '#060504', '#120d08', 0.06),
    ray_barb=lambda n: s._plain(n, '#d9c79c', '#f4ead0', 0.3, 60),
)


def outline(th):
    """Radius of the disc at bearing th (0 = the snout): a soft rhomboid, rounder behind."""
    x, y = np.sin(th), -np.cos(th)
    p = 1.38
    r = (np.abs(x / 0.56) ** p + np.abs(y / np.where(y < 0, 0.50, 0.43)) ** p) ** (-1 / p)
    d = np.angle(np.exp(1j * th))
    return r + 0.035 * np.exp(-(d / 0.16) ** 2)


def height(x, y, t, th, fine):
    z = 0.006 + 0.052 * np.clip(1 - t ** 2, 0, 1) ** 1.3
    z += 0.058 * np.exp(-(x / 0.115) ** 2 - ((y + 0.01) / 0.25) ** 2) * (1 - t ** 6)       # the body
    z += 0.022 * np.exp(-(x / 0.10) ** 2 - ((y + 0.25) / 0.085) ** 2)                      # the head
    for ex, ey in EYES:
        d = np.hypot(x - ex, y - ey)
        z += 0.030 * np.exp(-(d / 0.033) ** 2)
        z -= 0.018 * np.exp(-(np.hypot((x - ex * 1.12) / 1.0, (y - ey - 0.062) / 1.5) / 0.017) ** 2)  # spiracle
    z += 0.016 * np.sin(np.abs(th) * 11 + 0.6) * t ** 4 * smooth(np.abs(x), 0.12, 0.3)     # the wing edge, rippling
    if fine:
        z += 0.013 * np.exp(-(x / 0.011) ** 2) * np.cos(y * 118) ** 8 * ((y > -0.16) & (y < 0.30))  # thorns down the back
        z -= 0.006 * np.exp(-((np.abs(x) - 0.135 - 0.05 * y) / 0.012) ** 2) * (np.abs(y) < 0.24)    # where wing leaves body
        z += 0.0022 * s.fbm(np.stack([x, y, 0 * x], 1) * 26, 5, 3) * (1 - t)
    return np.maximum(z, 0.004)


def disc(n, m, fine):
    t = np.linspace(0, 1, n + 1)[1:]
    t = 1 - (1 - t) ** 1.25
    th = np.arange(m) * 2 * math.pi / m
    T, TH = [a.ravel() for a in np.meshgrid(t, th, indexing='ij')]
    T, TH = np.concatenate([[0], T]), np.concatenate([[0], TH])
    R = outline(TH) * T
    x, y = R * np.sin(TH), -R * np.cos(TH)
    v = np.stack([x, y, height(x, y, T, TH, fine)], 1)
    v[1 + (n - 1) * m:, 2] = 0.004
    I, J = [a.ravel() for a in np.meshgrid(np.arange(n - 1), np.arange(m), indexing='ij')]
    J1 = (J + 1) % m
    vid = lambda i, j: 1 + i * m + j
    j = np.arange(m)
    f = np.concatenate([np.stack([0 * j, vid(0, j), vid(0, (j + 1) % m), np.full(m, -1)], 1), np.stack([vid(I, J), vid(I + 1, J), vid(I + 1, J1), vid(I, J1)], 1)])
    a, b, c = (v[f[:, k]] for k in range(3))
    if np.cross(b - a, c - a)[:, 2].sum() < 0:
        f = np.where((f[:, 3] >= 0)[:, None], f[:, ::-1], f[:, [2, 1, 0, 3]])
    g = Geo(v, f, mat('ray', wear=0, sand=0.1), uv=v[np.maximum(f, 0), :2])
    g.cav, g.tip = paint(v, T)
    return g


def paint(v, T):
    """Disc colour at points v: (dark, pale). T = 0 centre .. 1 rim. The tail root wears it too."""
    x, y = v[:, 0], v[:, 1]
    q = np.stack([np.abs(x), y], 1)
    wob = q + 0.012 * np.stack([noise(v * 30, 7), noise(v * 30, 8)], 1)
    d = np.min(np.linalg.norm(wob[:, None] - SPOTS[None] * (1, 1), axis=2) / np.linspace(0.7, 1.35, len(SPOTS)), axis=1)
    dark = np.maximum(np.exp(-((d - 0.026) / 0.009) ** 2) * 0.85, smooth(noise(v * 34, 3), 0.42, 0.72) * 0.6)
    dark = np.maximum(dark, 0.45 * np.exp(-((T - 0.86) / 0.07) ** 2))                       # a shaded band inside the rim
    dark = np.maximum(dark, 0.55 * np.exp(-(x / 0.02) ** 2) * smooth(T, 0.8, 0.3))           # the dark line of the spine
    pale = np.maximum(smooth(noise(v * 62, 4), 0.5, 0.75) * 0.8, np.exp(-(d / 0.011) ** 2) * 0.7)
    pale = np.maximum(pale, smooth(T, 0.95, 1.0) * 0.45)                                       # a pale rim draws the outline
    return dark, pale


def tail(n, m, skin):
    """The whip grows out of the back: flat and sunk under the skin at its first ring, round only past the disc."""
    #     y      x      half-width  half-height  top (None: rides on the disc)
    K = [(-0.02, 0.000, 0.030, 0.012, None), (0.07, 0.000, 0.064, 0.022, None), (0.16, 0.000, 0.070, 0.030, None), (0.26, 0.000, 0.060, 0.034, None),
         (0.36, 0.001, 0.045, 0.032, None), (0.48, 0.005, 0.031, 0.028, 0.063), (0.72, 0.030, 0.021, 0.021, 0.043), (0.95, 0.085, 0.014, 0.014, 0.030),
         (1.15, 0.100, 0.009, 0.009, 0.019), (1.33, 0.065, 0.004, 0.004, 0.010)]
    lift = (-0.022, -0.007, 0.003, 0.011, 0.022)  # first rings: the tail's top above (+) or below the disc's skin
    ky = np.array([k[0] for k in K])
    y0 = ky[:len(lift)]
    th = np.where(y0 < 0, 0.0, math.pi)
    top = np.array([k[4] or 0 for k in K])
    top[:len(lift)] = height(0 * y0, y0, np.abs(y0) / outline(th), th, False) + lift
    P = s.curve(np.stack([[k[1] for k in K], ky, top], 1), n)
    w, h = (np.interp(P[:, 1], ky, [k[i] for k in K]) for i in (2, 3))
    a = np.arange(m) * 2 * math.pi / m
    R = np.stack([P[:, 0, None] - w[:, None] * np.cos(a), np.repeat(P[:, 1, None], m, 1), (P[:, 2] - h)[:, None] + h[:, None] * np.sin(a)], 2)
    g = s._loft(R, skin, chart=0.7)
    v = g.v
    dark, pale = paint(v, np.clip(np.abs(v[:, 1]) / 0.43, 0, 0.86))
    k = smooth(v[:, 1], 0.34, 0.62)
    band = np.maximum(smooth(v[:, 1], 0.6, 1.2) * 0.8, smooth(noise(v * 40, 9), 0.4, 0.7) * 0.6)
    g.cav, g.tip = dark * (1 - k) + band * k, pale * (1 - k)
    return g


def ray_body():
    out = Piece([disc(150, 320, True)], [disc(9, 52, False)])
    skin = mat('ray', wear=0, sand=0.1)
    out += Piece([tail(150, 24, skin)], [tail(17, 8, skin)])
    barb = mat('ray_barb', wear=0)
    out += s.tube([(0.012, 0.55, 0.050), (0.030, 0.68, 0.054), (0.058, 0.82, 0.056)], [0.012, 0.008, 0.001], barb, 3, lo_seg=4, lo_steps=4, hi_seg=12)
    for i in range(7):  # the barb's saw edge, bake only
        k = i / 7
        p = np.array((0.015 + 0.038 * k, 0.575 + 0.22 * k, 0.051 + 0.005 * k))
        for sx in (-1, 1):
            out += s.tube([p, p + (sx * 0.015, -0.016, 0.0)], [0.004, 0.0006], barb, 10 + i, lo_seg=3, lo_steps=1, hi_seg=8).hi_only()
    for ex, ey in EYES:
        z = float(height(np.array([ex]), np.array([ey]), np.array([0.5]), np.array([0.0]), False)[0])
        side = math.copysign(1, ex)
        ball = lambda r, m, hs: s.lathe([(r, -r * 0.3), (r * 0.92, r * 0.35), (r * 0.62, r * 0.78), (0, r)], m, lo_seg=hs, hi_seg=40, soften=2, res=0.002)
        out += ball(0.022, mat('ray_eye', wear=0), 8).at(ex + side * 0.006, ey, z - 0.012, ry=side * 34)
        out += ball(0.013, mat('ray_pupil', wear=0), 6).at(ex + side * 0.015, ey - 0.001, z - 0.002, ry=side * 45)
        hood = [(ex - side * 0.016, ey + 0.014, z + 0.002), (ex, ey + 0.001, z + 0.006), (ex + side * 0.012, ey - 0.016, z + 0.000)]
        out += s.tube(hood, [0.004, 0.009, 0.004], skin, 40, lo_seg=4, lo_steps=3, hi_seg=12)
    return dict(nodes={'base': (out, (0, 0, 0))}, tris=2500, lod=800, size=512, orm=256, cap_kb=150, lod_kb=80, cage=0.012, depth=0.03)


ASSETS = {'stingray': ray_body}
if __name__ == '__main__':
    pick, sheet_only = s.only(ASSETS)
    for i in pick:
        if not sheet_only:
            s.reset()
            s.build(i, **ASSETS[i]())
        s.sheet(i)
