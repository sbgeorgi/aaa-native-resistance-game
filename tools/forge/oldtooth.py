"""The Old Tooth: the boss, a 6.5 m bull shark with a Spanish bell chained round him. Built on swim_lib (see shark.py).

  TIDE_OUT=deep bash .scratch/blend.sh tools/forge/oldtooth.py --only oldtooth [--sheet]
Nodes 'oldtooth' (the shark) and 'bell' (bell + chain, hide it once he is free); one material, one atlas.
Clips idle, walk, run, attack, hit, death (the chain breaks and he swims on), charge (loop), stun (loop).
Bones of their own: Bell (swings), ChainL / ChainR (the two halves of the loop, open when it breaks).
"""
import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lib  # noqa: E402
import sea_lib as s  # noqa: E402
import swim_lib as w  # noqa: E402
from swim_lib import fbm, knots, noise, over, pair, ramp, smooth  # noqa: E402

TELL, BITE = 0.42, 0.70
U0 = 2.7
CHAIN_U = 3.22  # the middle of Tail1, so the loop rides one bone
# u, top, bottom, half width, height of the widest point, roundness above, below
KEYS = [
    (0.00, -0.035, -0.035, 0.000, -0.035, 2.0, 2.0),
    (0.06, 0.095, -0.150, 0.215, -0.050, 2.2, 2.5),
    (0.20, 0.195, -0.225, 0.345, -0.045, 2.2, 2.5),
    (0.45, 0.305, -0.310, 0.445, -0.030, 2.1, 2.4),
    (0.80, 0.440, -0.420, 0.525, -0.010, 2.0, 2.2),
    (1.25, 0.610, -0.555, 0.610, -0.010, 1.9, 2.1),
    (1.80, 0.840, -0.710, 0.735, -0.020, 1.8, 2.1),
    (2.30, 0.920, -0.775, 0.765, -0.030, 1.75, 2.1),
    (2.90, 0.800, -0.695, 0.645, -0.015, 1.8, 2.0),
    (3.60, 0.600, -0.535, 0.465, 0.000, 1.85, 2.0),
    (4.20, 0.425, -0.375, 0.320, 0.010, 1.95, 2.0),
    (4.75, 0.280, -0.230, 0.195, 0.020, 2.1, 2.1),
    (5.15, 0.215, -0.150, 0.115, 0.030, 2.1, 2.1),
    (5.40, 0.190, -0.100, 0.058, 0.040, 2.0, 2.0),
    (5.58, 0.150, -0.030, 0.012, 0.060, 2.0, 2.0),
]
MOUTH = dict(front=0.33, corner=0.93, curve=3.4, z0=-0.125, z1=-0.185, up=0.21, down=0.14, hinge=(1.02, -0.17), throat=0.4)
GILLS = w.gills([1.22, 1.35, 1.475, 1.59, 1.70], -0.38, 0.22, lean=-0.12, bow=1.0, lift=0.014, deep=0.026, w=0.024)
EYE, EYE_R = (0.55, 0.075), 0.054
# old white scars: the big ones, then the fine ones; (side, u0, z0, u1, z1)
SCARS = w.strokes([(1, 0.36, 0.27, 0.72, -0.07), (1, 2.05, 0.55, 2.85, 0.16), (1, 2.12, 0.43, 2.93, 0.03), (1, 2.22, 0.30, 2.80, -0.03),
                   (1, 0.95, 0.36, 1.18, 0.30), (-1, 1.90, 0.20, 2.35, 0.62), (-1, 2.75, 0.45, 3.55, 0.18), (-1, 0.70, 0.30, 1.05, 0.10),
                   (1, 3.55, 0.40, 4.05, 0.05), (1, 3.75, 0.36, 4.0, -0.02)], 0.017, seed=4)
FINE = w.strokes([(1, 0.14, 0.14, 0.34, 0.18), (1, 0.75, 0.33, 0.98, 0.20), (1, 1.05, -0.02, 1.16, 0.20), (1, 1.90, -0.05, 2.20, 0.12), (1, 1.96, -0.12, 2.28, 0.06),
                  (1, 2.45, 0.62, 2.60, 0.42), (1, 2.56, 0.64, 2.70, 0.45), (1, 2.67, 0.63, 2.80, 0.47), (1, 2.78, 0.59, 2.89, 0.45),
                  (1, 2.50, -0.12, 2.64, -0.26), (1, 2.62, -0.09, 2.77, -0.24), (1, 2.75, -0.08, 2.88, -0.21),
                  (-1, 1.0, 0.45, 1.5, 0.52), (-1, 2.1, -0.1, 2.5, -0.2), (-1, 4.3, 0.2, 4.6, 0.0)], 0.0095, seed=12)


def healed(P, lines, seed):
    """0..1 scar mask with torn, wandering edges and a broken weight, so it reads as old skin and not as paint."""
    Q = P + np.stack([0 * P[:, 0], fbm(P * 11, seed, 3), fbm(P * 11, seed + 1, 3)], 1) * 0.045 + np.stack([0 * P[:, 0], noise(P * 55, seed + 2), noise(P * 55, seed + 3)], 1) * 0.007
    return lines(Q, Q[:, 1] + U0) * np.clip(0.8 + 0.55 * fbm(P * 9, seed + 4, 3), 0.25, 1.0)


BACK = ((0.0, '#f3ecdc'), (0.22, '#ddd5c2'), (0.42, '#a7a090'), (0.62, '#6e6c63'), (0.85, '#4d504d'), (1.0, '#383d3e'))
BELL_BONES = ('Bell', 'ChainL', 'ChainR')
BODY = None


def nick(rows, spots):
    """Torn trailing edge: (b, half width, depth) bites, as extra outline rows."""
    R = np.array(rows, float)
    b = np.unique(np.concatenate([R[:, 0], *[c + np.array([-1.2, -0.6, 0, 0.6, 1.2]) * h for c, h, _ in spots]]))
    o = w.pchip(R[:, 0], R[:, 1:], b)
    for c, h, d in spots:
        o[:, 1] -= d * np.exp(-((b - c) / h / 0.7) ** 2)
    return np.column_stack([b, o])


def big(rows, kb, kc):
    return [(b * kb, a * kc, c * kc) for b, a, c in rows]


FINS = {
    'Dorsal': dict(rows=nick([(0, 0, 1.08), (.08, .06, 1.03), (.24, .17, .93), (.45, .31, .89), (.66, .45, .93), (.85, .61, .99), (.96, .76, 1.03), (1.02, .92, 1.01)],
                             [(.40, .055, .12), (.60, .03, .075), (.82, .025, .04)]), at=(0, 1.98, 0.76), thick=(0.14, 0.016), low=(24, 7), fillet=0.12),
    'PecL': dict(rows=nick(big([(0, 0, .235), (.05, .030, .226), (.13, .082, .240), (.24, .166, .298), (.35, .270, .368), (.42, .348, .418), (.455, .404, .434)], 2.75, 2.85), [(.78, .05, .085), (.50, .025, .04)]),
                 at=(0.50, 1.62, -0.40), chord=(0.02, 1, -0.10), span=(0.90, 0, -0.42), thick=(0.125, 0.014), low=(20, 7), fillet=0.10, bend=0.09),
    'PelL': dict(rows=big([(0, 0, .135), (.04, .030, .140), (.08, .068, .148), (.115, .110, .152), (.125, .128, .154)], 2.6, 2.7),
                 at=(0.18, 3.90, -0.38), chord=(0, 1, 0.13), span=(0.62, 0, -0.78), thick=(0.06, 0.01), low=(5, 5), fillet=0.05),
    'Dorsal2': dict(rows=big([(0, 0, .150), (.02, .020, .148), (.045, .046, .112), (.075, .080, .112), (.09, .104, .118)], 2.9, 2.8),
                    at=(0, 4.35, 0.34), thick=(0.05, 0.01), low=(5, 5), fillet=0.05),
    'Anal': dict(rows=big([(0, 0, .140), (.02, .022, .138), (.05, .052, .112), (.085, .090, .118), (.10, .112, .124)], 2.7, 2.7),
                 at=(0, 4.45, -0.27), chord=(0, 1, 0.16), span=(0, 0, -1), thick=(0.05, 0.01), low=(5, 5), fillet=0.05),
    'Caudal': dict(rows=nick(big([(-.275, .206, .232), (-.24, .158, .246), (-.17, .088, .244), (-.09, .030, .224), (-.03, .002, .200), (.03, .002, .196), (.09, .032, .222), (.18, .100, .278), (.28, .182, .344),
                                  (.37, .260, .402), (.41, .296, .422), (.435, .320, .448), (.475, .360, .476), (.51, .402, .488), (.528, .432, .480)], 2.55, 2.5), [(-.34, .035, .06), (.55, .04, .085), (.93, .025, .05)]),
                   at=(0, 5.30, 0.03), thick=(0.11, 0.013), low=(34, 7), root='open'),
}


def caudal_bones(h, a, b):
    k = smooth(np.abs(b), 0.12, 0.55)
    return {'CaudalUp': k * (b > 0), 'CaudalLow': k * (b <= 0)}


def eye_dist(P):
    p, _ = BODY.side(*EYE)
    return np.linalg.norm((np.abs(P[:, 0:1]) * (1, 0, 0) + P * (0, 1, 1)) - p, axis=1), p


def nostril(P):
    q = np.stack([np.abs(P[:, 0]) - 0.185, P[:, 1] + U0 - 0.19], 1)
    t = q @ np.array([0.86, -0.5])
    return np.exp(-(t / 0.042) ** 4 - ((q @ np.array([0.5, 0.86]) + 2.2 * t ** 2) / 0.012) ** 2) * (P[:, 2] < 0)


def chain_dist(P):
    """Metres from the loop, fore and aft."""
    th = np.arctan2(np.abs(P[:, 0]), P[:, 2])
    return np.abs(P[:, 1] + U0 - CHAIN_U - 0.07 * np.cos(th))


def relief(P, N, u):
    r, _ = GILLS(P, u)
    sc = healed(P, SCARS, 61)
    r = r + 0.008 * sc - 0.007 * smooth(sc, 0.75, 1.0) - 0.004 * healed(P, FINE, 71)          # a raised welt with a seam down it
    d, p = eye_dist(P)
    r += 0.009 * np.exp(-((d - 0.074) / 0.028) ** 2) * (P[:, 2] > p[2])
    r -= 0.02 * nostril(P)
    a = BODY.at(u)
    mid = np.exp(-((P[:, 2] - a[:, 3] - 0.03) / 0.06) ** 2)
    r += 0.008 * mid * smooth(u, 1.9, 2.4) * (1 - smooth(u, 4.6, 5.1))                     # the long muscle of the flank
    r += 0.014 * np.exp(-((P[:, 2] - 0.20) / 0.20) ** 2 - ((u - 2.15) / 0.42) ** 2)          # the shoulder mass
    r -= 0.007 * np.exp(-((chain_dist(P)) / 0.05) ** 2)                                      # the chain has worn him
    r += 0.0045 * fbm(P * (4, 2.2, 4), 2, 3) + 0.0018 * fbm(P * 17, 3, 2)
    return r


def skin_colour(g, t):
    P = g.rest
    c = ramp(t, *BACK)
    broad, spot = fbm(P * (2.4, 1.6, 2.4), 11, 4), noise(P * 19, 12)
    c *= (1 + 0.20 * broad * t)[:, None]
    c = over(c, '#22282a', smooth(spot, 0.40, 0.8) * 0.45 * smooth(t, 0.5, 0.9))
    c = over(c, '#8d7458', smooth(broad, 0.05, 0.7) * 0.28 * smooth(t, 0.35, 0.7))                      # old bronze-brown hide
    c = over(c, '#b9b6a6', smooth(fbm(P * 7, 23, 3), 0.35, 0.8) * 0.22 * smooth(t, 0.55, 0.9))           # mottled with age
    return c


def paint_hull(g):
    P, N, u = g.rest, g.normals(), g.rest[:, 1] + U0
    line = -0.12 + 0.28 * smooth(u, 1.1, 0.35) - 0.05 * np.sin(u * 2.1)
    t = w.countershade(P, N, BODY, line, 0.30, 0.18)
    c = skin_colour(g, t)
    _, sl = GILLS(P, u)
    c = over(c, '#8a4a44', sl * 0.9)
    c = over(c, '#241114', smooth(sl, 0.55, 1.0) * 0.92)
    d = chain_dist(P)
    c = over(c, '#d5cabb', np.exp(-((d - 0.085) / 0.028) ** 2) * (0.45 + 0.35 * noise(P * 14, 31)))
    c = over(c, '#8c5650', np.exp(-(d / 0.055) ** 2) * (0.6 + 0.35 * noise(P * 22, 32)))
    sc, fine = healed(P, SCARS, 61), healed(P, FINE, 71)
    c = over(c, '#3a3436', smooth(sc, 0.04, 0.2) * (1 - smooth(sc, 0.2, 0.5)) * 0.45)         # the dark hem of old skin
    c = over(c, '#c9beb2', smooth(sc, 0.18, 0.7) * 0.85)
    c = over(c, '#f0ebe2', smooth(sc * (0.7 + 0.5 * noise(P * 30, 66)), 0.55, 0.95) * 0.6)
    c = over(c, '#96675f', smooth(sc, 0.82, 1.0) * 0.55)
    c = over(c, '#bdb4a8', smooth(fine, 0.15, 0.8) * 0.75)
    c = over(c, '#1b2022', nostril(P))
    d, _ = eye_dist(P)
    c = over(c, '#171a1c', smooth(-d, -0.092, -0.060) * 0.85 * (1 - 0.7 * smooth(sc, 0.2, 0.8)))
    pores = smooth(noise(P * 48, 21), 0.62, 0.8) * smooth(u, 0.6, 0.15)
    c = over(c, '#2b3033', pores * 0.75)
    lip = np.zeros(len(P))
    L = MOUTH['loop']
    near = (u > MOUTH['front'] - 0.05) & (u < MOUTH['corner'] + 0.08) & (P[:, 2] < 0.05)
    if near.any():
        i = np.flatnonzero(near)
        dd = np.min(np.linalg.norm(g.v[i][:, None] - L[None, ::4], axis=2), 1)
        lip[i] = np.exp(-(dd / 0.018) ** 2)
    c = over(c, '#4c3236', lip * 0.75)
    return w.paint(g, c, 0.36 + 0.14 * (1 - t) + 0.2 * sl + 0.15 * np.maximum(sc, fine), 1.0 - 0.6 * sl)


def paint_fin(g, name):
    P, N, u = g.rest, g.normals(), g.rest[:, 1] + U0
    hull = w.countershade(P, N, BODY, -0.12, 0.30, 0.18)
    edge = noise(P * 12, 8) * 0.06
    if name.startswith('Pec') or name.startswith('Pel'):
        own = smooth(N[:, 2] + 0.25 * noise(P * 6, 6), -0.5, 0.05) * 0.86
        tip = smooth(g.h + edge, 0.76, 0.97)
    elif name == 'Caudal':
        own = 0.66 + 0.3 * smooth(g.b, -0.25, 0.25) + 0.08 * noise(P * 5, 6)
        tip = np.maximum(smooth(g.c + edge, 0.82, 1.0), smooth(g.h + edge, 0.8, 1.0) * (g.b < 0))
    elif name == 'Anal':
        own, tip = 0.35 + 0.1 * noise(P * 6, 6), smooth(g.h + edge, 0.6, 1.0)
    else:
        own, tip = 0.90 + 0.1 * noise(P * 4, 6), smooth(g.h + edge, 0.74, 0.98)
    t = hull + (own - hull) * smooth(g.h, 0.03, 0.3)
    c = skin_colour(g, np.clip(t, 0, 1))
    c = over(c, '#1c2123', tip * 0.78)
    ray = 0.5 + 0.5 * np.sin((g.a - 0.55 * np.abs(g.b)) * 110)
    c = c * (1 - 0.07 * ray * smooth(g.h, 0.1, 0.4) * smooth(g.c, 0.2, 0.7))[:, None]
    frayed = smooth(g.c + 0.12 * noise(P * 28, 41), 0.93, 1.03) * smooth(g.h, 0.1, 0.3)
    c = over(c, '#cfc6b6', frayed * 0.75)                                                               # torn, healed trailing edge
    marks = smooth(noise(P * (3, 14, 22), 43), 0.62, 0.82) * smooth(g.h, 0.15, 0.4)
    c = over(c, '#d8d2c6', marks * 0.55)
    return w.paint(g, c, 0.40 + 0.1 * tip, 1.0)


def paint_mouth(g):
    u = g.rest[:, 1] + U0
    k = smooth(u, MOUTH['front'] + 0.05, MOUTH['corner'])
    c = ramp(k + 0.12 * noise(g.rest * 16, 5), (0.0, '#d68f83'), (0.45, '#a84844'), (1.0, '#33101a'))
    fold = 0.5 + 0.5 * np.sin(u * 120)
    return w.paint(g, c * (1 - 0.18 * fold)[:, None], 0.26, 0.5)


def paint_clouded(g):
    """The blind eye: milk over a ghost of a pupil."""
    x, y = g.pl.T
    t = g.ang / 0.9
    c = ramp(t + 0.16 * noise(np.stack([x * 5, y * 5, t], 1), 4), (0.1, '#d4e0dc'), (0.42, '#a9bfc0'), (0.68, '#718b90'), (0.82, '#c7b98e'), (1.02, '#20272a'))
    c = over(c, '#4a5e66', smooth(-np.hypot(x / 0.17, y / 0.46), -1.2, -0.75) * 0.75)
    return w.paint(g, c, 0.14, 0.0)


def paint_teeth(t):
    c = ramp(t.tip + 0.1 * noise(t.v * 30, 17), (0, '#9a6a52'), (0.18, '#cfb27c'), (0.55, '#e9dcb6'), (1.0, '#f6eed6'))
    return w.paint(t, c, 0.22, 0.0)


def break_teeth(t, n, broken):
    """broken = {tooth index: share of its height left}; 0.04 = gone, a gap in the row. The stump ends blunt and ragged."""
    k = len(t.v) // n
    seg = 8 if k > 16 else 4
    for i, keep in broken.items():
        v = t.v[i * k:(i + 1) * k]
        root = v[:seg].copy()
        z0 = root[:, 2].mean()
        v[:, 2] = z0 + (v[:, 2] - z0) * keep
        tip = v[-seg:]
        tip[:, :2] = tip[:, :2] * 0.45 + root[:, :2] * 0.55
        tip[:, 2] += (tip[:, 2] - z0) * np.array([0.45, -0.3, 0.1, -0.45, 0.3, -0.1, 0.4, -0.35])[:seg]
        t.v[i * k:(i + 1) * k] = v
    t.rest = t.v.copy()


def tuck(t, n, height):
    """The mouth is under the snout: an upper tooth there must point back, not down through the chin."""
    per = len(t.v) // n
    for i in range(n):
        v, tip = t.v[i * per:(i + 1) * per], t.tip[i * per:(i + 1) * per][:, None]
        k = float(smooth(-BODY.near(v[0])[1][2], 0.35, 0.85))
        t.v[i * per:(i + 1) * per] = v + tip * k * height * np.array([0, 0.3, 0.72])
    t.rest = t.v.copy()


# ---------- bell and chain ----------

def link(c, t, n, mat, seed):
    """One forged link: a stadium in the plane of t and n."""
    t, n = t / np.linalg.norm(t), n - t * (n @ t) / (t @ t)
    n = n / np.linalg.norm(n)
    a = np.arange(20) * 2 * math.pi / 20
    p = c + t * (0.056 * np.cos(a) + 0.048 * np.sign(np.round(np.cos(a), 6)))[:, None] + n * (0.056 * np.sin(a))[:, None]
    return s.tube(p, 0.028, mat, seed, lo_seg=4, lo_steps=10, hi_seg=10, res=0.012, closed=True, caps=False, bumps=0.0035, freq=38)


def chain_loop():
    """(piece, bone) per link round the body, and the point under the belly where the bell hangs."""
    iron = s.mat('iron', algae=0.3, wear=1.0)
    m = 360
    th = np.arange(m) * 2 * math.pi / m
    P = np.array([BODY.rings([CHAIN_U + 0.07 * math.cos(a)], m)[0, j] for j, a in enumerate(th)])
    a = BODY.at(CHAIN_U)[0]
    out = P - (0, 0, (a[0] + a[1]) / 2)
    out[:, 1] = 0
    out /= np.linalg.norm(out, axis=1, keepdims=True)
    P = np.concatenate([P + out * 0.05, (P + out * 0.05)[:1]])
    L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
    count = int(L[-1] / 0.150) // 2 * 2
    out_links = []
    for i in range(count):
        x = (i + 0.5) / count * L[-1]
        at = lambda q: np.array([np.interp(q % L[-1], L, P[:, k]) for k in range(3)])
        c, t = at(x), at(x + 0.05) - at(x - 0.05)
        nrm = out[int(x / L[-1] * m) % m]
        flat = np.cross(t, nrm)
        out_links.append((link(c, t, nrm if i % 2 else flat, iron, i), 'ChainL' if c[0] >= 0 else 'ChainR'))
    return out_links, np.array([0, CHAIN_U - 0.07 - U0, a[1] - 0.05])


def bell_piece(hang):
    """The ship's bell, hung under `hang`: two links, a shackle, crown, bell and clapper."""
    iron = s.mat('iron', algae=0.3, wear=1.0)
    bronze = s.mat('bronze', algae=0.18, wear=1.3)
    lip = s.mat('gold', wear=0.6, tint='#d59a62')
    H = 0.72
    top = hang[2] - 0.34
    out = s.Piece()
    for i in range(3):
        out += link(hang + (0, 0, -0.02 - 0.15 * i), np.array([0, 0, -1.0]), np.array([0, 1.0, 0]) if i % 2 else np.array([1.0, 0, 0]), iron, 60 + i)
    prof = [(0, .62), (.13, .60), (.19, .50), (.215, .30), (.255, .14), (.325, .03), (.362, 0), (.402, .018), (.405, .048), (.372, .095), (.318, .150), (.302, .175),
            (.282, .182), (.262, .26), (.247, .38), (.243, .50), (.262, .515), (.262, .545), (.240, .56), (.228, .62), (.180, .685), (.095, .72), (0, .725)]
    low = [(0, .62), (.19, .50), (.255, .14), (.362, 0), (.405, .035), (.362, .095), (.305, .17), (.247, .38), (.262, .53), (.228, .62), (.13, .71), (0, .725)]

    def rays_and_waves(th, sm, v):
        r, z = np.hypot(v[:, 0], v[:, 1]), v[:, 2]
        outer = r > 0.232
        rays = smooth(np.abs(np.cos(th * 9)), 0.72, 0.92) * smooth(z, .27, .30) * (1 - smooth(z, .44, .47))
        rays = np.maximum(rays, smooth(np.abs(np.cos(th * 9 + math.pi / 2)), 0.9, 0.98) * smooth(z, .34, .36) * (1 - smooth(z, .44, .47)))
        wave = np.exp(-((z - 0.125 - 0.022 * np.sin(th * 14)) / 0.013) ** 2)
        dents = 0.006 * np.minimum(fbm(v * 11, 51, 3), 0)
        return np.where(outer, 0.019 * rays + 0.016 * wave + dents, 0)
    body = s.lathe(prof, bronze, 5, lo_seg=28, hi_seg=128, disp=rays_and_waves, soften=1, res=0.011, lo_profile=low, lo_push=False)
    a = np.arange(24) * 2 * math.pi / 24
    body += s.tube(np.stack([0.397 * np.cos(a), 0.397 * np.sin(a), 0 * a + 0.036], 1), 0.022, lip, 6, lo_seg=4, lo_steps=22, hi_seg=12, res=0.012, closed=True, caps=False)
    crown = s.tube(np.stack([0.085 * np.cos(a), 0 * a, H + 0.065 + 0.085 * np.sin(a)], 1), 0.034, bronze, 7, lo_seg=5, lo_steps=14, hi_seg=14, res=0.01, closed=True, caps=False)
    for sx in (-1, 1):
        crown += s.tube([(sx * 0.04, 0, H - 0.01), (sx * 0.14, 0, H + 0.03), (sx * 0.15, 0, H - 0.05)], 0.028, bronze, 8 + sx, lo_seg=4, lo_steps=5, hi_seg=12, res=0.01)
    clap = s.tube([(0, 0, .60), (0.015, 0.02, .28), (0.02, 0.03, .03)], 0.020, iron, 11, lo_seg=4, lo_steps=3, hi_seg=10, res=0.012)
    clap += s.lathe([(0, -.07), (.05, -.05), (.07, 0), (.05, .05), (0, .07)], iron, 12, lo_seg=9, hi_seg=40, soften=2, res=0.008).at(0.02, 0.03, 0.0)
    growth = s.mat('barnacle')
    crust = s.scatter(body, lambda i: s.barnacles(growth, i, 6, 0.017, 0.045), 9, 13, lambda p, n: ((n[:, 2] > 0.25) & (np.hypot(p[:, 0], p[:, 1]) > 0.2) & (p[:, 2] > 0.4)) * 1.0)
    sun = s.Piece()
    for i in range(18):
        th, z0 = i * 2 * math.pi / 18, 0.285 if i % 2 else 0.345
        sun += s.tube([(r * math.cos(th), r * math.sin(th), z) for z, r in ((z0, 0.262), (0.38, 0.256), (0.462, 0.250))], [0.017, 0.012, 0.004], lip, 30 + i, lo_seg=3, lo_steps=1, hi_seg=10, res=0.01)
    bell = (body + crown + clap + crust.hi_only() + sun.hi_only()).dens(1.8).at(hang[0], hang[1], top - H - 0.02)
    return out + bell, top - H - 0.02


# ---------- clips ----------

def bell_pose(name, t):
    """The pendulum: (yaw, pitch, roll); pitch + trails it aft."""
    a = 2 * math.pi * t
    if name == 'idle':
        return (0, 0.05 * math.sin(a), 0.10 * math.sin(a + 1))
    if name == 'walk':
        return (0, 0.22 + 0.07 * math.sin(2 * a), 0.13 * math.sin(a))
    if name == 'run':
        return (0, 0.55 + 0.08 * math.sin(2 * a), 0.10 * math.sin(a))
    if name == 'charge':
        return (0, 0.85 + 0.10 * math.sin(3 * a), 0.16 * math.sin(2 * a))
    if name == 'stun':
        return (0.3 * math.sin(a), 0.22 * math.sin(2 * a), 0.55 * math.sin(a + 0.9))
    if name == 'attack':
        return (0, knots(t, [(0, 0.1), (TELL, -0.18), (BITE, 0.75), (0.86, -0.3), (1, 0.1)]), 0.25 * math.sin(a * 2) * (1 - t) * t * 4)
    return (0, 0.1 + 0.55 * math.sin(t * 9) * (1 - t), 0.3 * math.sin(t * 7) * (1 - t))


class Tooth(w.Rig):
    """The swim rig plus the bell: every clip swings it, 'death' is his release, and bell and chain may move off their joints."""

    def key(self, name, seconds, fn, loop=False):
        if name == 'death':
            seconds, fn = 3.2, self.free
        drops = []

        def full(t):
            pose = {'Bell': bell_pose(name, t), **fn(t)}
            drops.append(pose.pop('drop', {}))
            return pose
        act = super().key(name, seconds, full, loop)
        for bone in BELL_BONES:
            pb = self.arm.pose.bones[bone]
            for f, d in enumerate(drops):
                pb.location = self.R[bone].inverted() @ Vector(d.get(bone, (0, 0, 0)))
                pb.keyframe_insert('location', frame=f)
            pb.location = (0, 0, 0)
        return act

    def swim(self, t, amp, lag=0.5):
        p = self.wave(t, amp, 5.8)
        yaw = lambda q: sum(v[0] for k, v in q.items() if k.startswith('Tail'))
        d = yaw(self.wave(t - 0.14, amp, 5.8)) - yaw(p)
        return w.add(p, {'CaudalUp': (lag * d, 0, 0), 'CaudalLow': (lag * d, 0, 0)})

    def free(self, t):
        """He thrashes, the chain parts and falls away with the bell, he sags, steadies and swims on."""
        k = knots(t, [(0, 0), (0.09, 1), (0.18, -0.8), (0.27, 0.6), (0.42, -0.15), (0.55, 0), (1, 0)])
        amp = knots(t, [(0, 0.5), (0.2, 0.7), (0.38, 0.12), (0.6, 0.2), (1, 0.5)])
        nose = knots(t, [(0, 0), (0.3, 0.02), (0.48, 0.17), (0.74, -0.12), (1, 0)])
        roll = knots(t, [(0, 0), (0.3, 0.1), (0.48, 0.45), (0.75, -0.06), (1, 0)])
        jaw = knots(t, [(0, 0), (0.1, 0.5), (0.3, 0.36), (0.6, 0.08), (1, 0)])
        c = float(smooth(np.array(t), 0.22, 0.40))
        d = min(max((t - 0.27) / 0.50, 0), 1) ** 2
        droop = knots(t, [(0, 0), (0.45, 0.35), (0.75, -0.1), (1, 0)])
        pose = w.add(self.swim(3 * t, amp), pair('Pec', 0, 0, droop),
                     {'Root': (0.10 * k, nose * 0.6, roll + 0.35 * k), 'Neck': (0.14 * k, nose * 0.4 - 0.08 * k, 0), 'Head': (0.20 * k, nose * 0.4 - 0.12 * k, 0), 'Jaw': (0, jaw, 0)})
        pose.update({'ChainL': (0, 0, -2.1 * c), 'ChainR': (0, 0, 2.1 * c), 'Bell': (0.8 * d, 0.3 + 1.4 * d if t > 0.25 else 0.3 * t * 4, 0.9 * d),
                     'at': (0, 0, -0.16 * math.sin(math.pi * min(t / 0.7, 1))),
                     'drop': {'ChainL': (0.6 * d, 0.7 * d, -3.6 * d), 'ChainR': (-0.6 * d, 0.7 * d, -3.6 * d), 'Bell': (0.15 * d, 1.3 * d, -4.6 * d)}})
        return pose


def charge(rig):
    def fn(t):
        a = 2 * math.pi * t
        return {**w.add(rig.swim(2 * t, 0.42), pair('Pec', 0.22, 0.06, 0.48), {'Root': (0, 0.02, 0.05 * math.sin(a)), 'Neck': (0, 0.07, 0), 'Head': (0, 0.10, 0), 'Jaw': (0, 0.30 + 0.05 * math.sin(2 * a), 0)}),
                'at': (0, 0, 0.03 * math.sin(2 * a))}
    return fn


def stun(rig):
    def fn(t):
        a = 2 * math.pi * t
        return {**w.add(rig.swim(t, 0.16), {'PecL': (0, 0, 0.45 + 0.15 * math.sin(a)), 'PecR': (0, 0, -0.2 + 0.15 * math.sin(a + 1.5))},
                        {'Root': (0.08 * math.sin(a), 0.14 + 0.04 * math.sin(2 * a), 0.44 * math.sin(a)), 'Neck': (0.16 * math.sin(a + 0.8), 0.03, 0),
                         'Head': (0.15 * math.sin(a + 1.4), 0.12, 0), 'Jaw': (0, 0.24 + 0.09 * math.sin(2 * a), 0)}),
                'at': (0, 0, 0.12 * math.sin(a))}
    return fn


# ---------- two mesh nodes, one atlas ----------

def split(mesh):
    """Copies of the baked mesh: [the bell and chain as 'bell', the shark as 'oldtooth']."""
    ids = {mesh.vertex_groups[n].index for n in BELL_BONES}
    parts = []
    for name, bell in (('bell', True), ('oldtooth', False)):
        o = mesh.copy()
        o.data = mesh.data.copy()
        o.name = o.data.name = name
        bpy.context.scene.collection.objects.link(o)
        bm = bmesh.new()
        bm.from_mesh(o.data)
        dl = bm.verts.layers.deform.active
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if any(i in v[dl] for i in ids) != bell], context='VERTS')
        bm.to_mesh(o.data)
        bm.free()
        assert len(o.data.polygons), f'{name}: empty'
        parts.append(o)
    return parts


def lod_each(decimate, mesh, target):
    """Decimated as one, the chain links refused to collapse and the shark paid for them (2.6k of 5k): share it out."""
    was, mesh.name = mesh.name, '_whole'
    parts = split(mesh)
    bm = bmesh.new()
    for o, share in zip(parts, (0.3, 0.7)):
        decimate(o, int(target * share))
        bm.from_mesh(o.data)
        bpy.data.objects.remove(o, do_unlink=True)
    bm.to_mesh(mesh.data)
    bm.free()
    mesh.name = was
    return lib.tris(mesh)


def export_two(path, arm, mesh, overwrite=False, image_quality=80):
    """lib.export_glb, with the bell and chain split off the baked mesh into their own node 'bell'."""
    was, mesh.name = mesh.name, '_whole'
    parts = split(mesh)
    if arm.animation_data:
        arm.animation_data.action = None
    bpy.ops.object.select_all(action='DESELECT')
    for o in (arm, *parts):
        o.select_set(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', use_selection=True, export_yup=True, export_apply=False,
        export_image_format='WEBP', export_image_quality=image_quality, export_tangents=False,
        export_skins=True, export_morph=False, export_animations=True, export_animation_mode='ACTIONS',
        export_force_sampling=True, export_optimize_animation_size=True, export_anim_slide_to_zero=True,
        export_def_bones=False, export_reset_pose_bones=True, export_extras=False, export_cameras=False, export_lights=False)
    for o in parts:
        bpy.data.objects.remove(o, do_unlink=True)
    mesh.name = was
    return os.path.getsize(path)


def oldtooth():
    global BODY
    BODY = w.Body(KEYS, U0)
    s.MATS['skin'] = w.hide(grain=0.0017, streak=(48, 8, 48))
    ch = ((0, 1.5), (1.8, 1.0))
    lo = [w.skin(BODY, 90, 52, dens=lambda u: 1 + 1.2 * smooth(-u, -1.5, -0.6), charts=ch)]
    lo.append(w.mouth(lo[0], BODY, dict(MOUTH)))
    hi = [w.skin(BODY, 430, 232, relief, dens=lambda u: 1 + 1.4 * smooth(-u, -2.0, -1.6))]
    hi.append(w.mouth(hi[0], BODY, MOUTH, fine=True))
    paint_hull(hi[0])
    paint_mouth(hi[1])
    # the broken row: the loop runs from the left corner to the right, so low indices are the side with the blind eye
    rows = ((True, 24, (0.066, 0.078), {4: 0.4, 6: 0.04, 7: 0.04, 9: 0.3, 17: 0.5}), (False, 22, (0.052, 0.062), {5: 0.04, 6: 0.04, 8: 0.4, 16: 0.04}))
    eyes = []
    for fine, out in ((False, lo), (True, hi)):
        for up, n, size, broken in rows:
            t = w.teeth(BODY, MOUTH, n, size, up, fine, inset=0.058, rake=1.15, vary=0.2, seed=5 if up else 8)
            break_teeth(t, n, broken)
            if up:
                tuck(t, n, size[1])
            if fine:
                paint_teeth(t)
                per = len(t.v) // n
                for i, keep in broken.items():
                    t.col[i * per:(i + 1) * per] *= (0.55, 0.42, 0.30)
            out.append(t)
        blind = w.eye(BODY, *EYE, EYE_R, 0.32, fine, look=0.08)
        good = w.mirror(w.eye(BODY, *EYE, EYE_R, 0.30, fine, look=0.08))
        if fine:
            paint_clouded(blind)
            w.iris(good, pupil=(0.17, 0.50), size=0.82, colour=('#e8a63a', '#8a4a14'))
        for name, spec in FINS.items():
            f = w.fin(BODY, name, fine=fine, res=0.017, relief=w.rays(115, 0.55, 0.0008), bones=caudal_bones if name == 'Caudal' else None, **spec)
            for g in [f, w.mirror(f)] if name.endswith('L') else [f]:
                if fine:
                    paint_fin(g, name)
                out.append(g)
        eyes.append((blind, good))
    links, hang = chain_loop()
    bell, mouth_z = bell_piece(hang)
    lo += eyes[0]  # eyes, bell and chain go last: they are baked apart
    hi += eyes[1]
    n_hi, n_lo = sum(len(g.v) for g in eyes[1]), sum(len(g.v) for g in eyes[0])
    for piece, bone in links + [(bell, 'Bell')]:
        h, l = w.wrap(piece, bone)
        hi += h
        lo += l
        n_hi, n_lo = n_hi + sum(len(g.v) for g in h), n_lo + sum(len(g.v) for g in l)

    spine = w.chain(BODY, [('Root', 2.25), ('Chest', 1.75), ('Neck', 1.15), ('Head', 0.07)],
                    [(f'Tail{i + 1}', u) for i, u in enumerate((3.75, 4.12, 4.47, 4.78, 5.07, 5.34, 5.56))])
    y = lambda u: u - U0
    a = BODY.at(CHAIN_U)[0]
    fins = {'Jaw': ((0, y(1.02), -0.17), (0, y(0.45), -0.18), 'Head'),
            'Dorsal': ((0, y(2.40), 0.82), (0, y(2.75), 1.70), 'Root'),
            'Dorsal2': ((0, y(4.45), 0.33), (0, y(4.62), 0.58), 'Tail3'),
            'Anal': ((0, y(4.55), -0.27), (0, y(4.72), -0.52), 'Tail3'),
            'CaudalUp': ((0, y(5.47), 0.10), (0, y(6.42), 1.30), 'Tail7'),
            'CaudalLow': ((0, y(5.47), -0.02), (0, y(5.85), -0.62), 'Tail7'),
            'ChainL': ((0, y(CHAIN_U), a[0]), (0, y(CHAIN_U), a[1]), 'Tail1'),
            'ChainR': ((0, y(CHAIN_U), a[0] + 0.001), (0, y(CHAIN_U), a[1]), 'Tail1'),
            'Bell': ((0, hang[1], hang[2]), (0, hang[1], mouth_z), 'Tail1')}
    for k, sd in (('L', 1), ('R', -1)):
        fins['Pec' + k] = ((sd * 0.56, y(1.90), -0.43), (sd * 1.55, y(2.70), -0.90), 'Chest')
        fins['Pel' + k] = ((sd * 0.18, y(4.05), -0.37), (sd * 0.38, y(4.23), -0.63), 'Tail2')
    rig = Tooth('oldtooth', BODY, spine, fins)
    tell = w.add(pair('Pec', 0.10, 0.12, 0.62), pair('Pel', 0, 0, 0.3), {'Root': (0, 0.07, 0), 'Chest': (0.04, -0.08, 0), 'Neck': (0.08, -0.19, 0), 'Head': (0.10, -0.22, 0)},
                 {f'Tail{i}': (0.08 if i < 4 else -0.08, 0.055, 0) for i in range(1, 8)})
    strike = w.add(pair('Pec', 0.30, -0.1, -0.12), {'Root': (0, -0.05, 0), 'Chest': (0, 0.02, 0), 'Neck': (0, -0.08, 0), 'Head': (0, -0.19, 0)})

    def idle_fins(t):
        q = 2 * math.pi * t
        return w.add(pair('Pec', 0.02 * math.sin(q), 0.04 * math.sin(q + 0.6), 0.045 * math.sin(q)), pair('Pel', 0, 0, 0.04 * math.sin(q + 1)), {'Dorsal': (0, 0, 0.025 * math.sin(q + 0.8))})

    def clips(r):
        attack = w.swim_clips(r, 5.8, idle=(2.4, 0.26), walk=(1.8, 0.50), run=(0.8, 0.64), tell=tell, strike=strike, attack=5 / 3, crouch=TELL, bite=BITE, fins=idle_fins,
                              tail=('CaudalUp', 'CaudalLow'), hit=0.55)
        r.key('charge', 1.0, charge(r), loop=True)
        r.key('stun', 2.6, stun(r), loop=True)
        return attack

    # eyes and bell are baked far off to one side, so it leaves no paint or shadow on the skin it must be able to leave
    def apart(highs, low, *args):
        for ob, n in ((highs[0], n_hi), (low, n_lo)):
            v = np.empty(len(ob.data.vertices) * 3, np.float32)
            ob.data.vertices.foreach_get('co', v)
            v = v.reshape(-1, 3)
            v[-n:, 0] += 20
            ob.data.vertices.foreach_set('co', v.ravel())
            ob.data.update()
        _, _, cage, depth, samples = args
        # 1024: creature-assets-check's cap for a creature's maps
        return s._bake_tiles(highs, low, {'base': 1024, 'normal': 1024, 'orm': 512}, cage, depth, samples)
    unwrap = s._unwrap

    def tight(objs, margin):
        """Always the exact packer: the box packer stops at 0.55 of the atlas for these ragged islands, this gets 0.72."""
        unwrap(objs, margin)
        s._select(objs)
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.uv.pack_islands(rotate=True, rotate_method='CARDINAL', scale=True, margin_method='FRACTION', margin=margin, shape_method='CONCAVE')
        bpy.ops.object.mode_set(mode='OBJECT')
        return s._uv_area(objs)
    s.bake, s._unwrap, lib.export_glb = apart, tight, export_two
    decimate = lib.decimate
    lib.decimate = lambda obj, target: lod_each(decimate, obj, target) if obj.name == 'oldtooth' else decimate(obj, target)
    w.forge('oldtooth', hi, lo, rig, clips, stride={'walk': 3.2, 'run': 8.5}, meta_bones={'root': 'Root', 'head': 'Head', 'neck': 'Neck', 'spine': ['Root', 'Chest'], 'jaw': 'Jaw'},
            hinge=MOUTH['hinge'], tris=20000, lod=5000, size=2048, orm=512, cage=0.022, depth=0.055, cap_kb=1800, quality=86,
            source='Modelled, painted, rigged and animated in code for Tideborn (tools/forge/oldtooth.py)')


PAGE = w.PAGE[:w.PAGE.index('await shot(0, 0, 800, 400')] + r"""
const bell = full.getObjectByName('bell'), BZ = -0.45, BY = LIFT - 1.35
await shot(0, 0, 800, 400, 'side, noon', { az: 90, el: 4, water: 0 }); await shot(800, 0, 800, 400, 'three-quarter, noon', { az: 42, el: 14, water: 0, k: 1.5 })
await shot(0, 400, 400, 400, 'front', { az: 0, el: 2, k: 1.15 }); await shot(400, 400, 400, 400, 'sea 20 m', { az: 75, el: 4, d: 20 }); await shot(800, 400, 400, 400, 'head, blind eye', { az: 58, el: 2, tz: HZ - 0.65, ty: LIFT - 0.05, d: 3.1, water: 0 }); await shot(1200, 400, 400, 400, 'sea, 1.7 m figure', { az: 90, el: 6, human: true, d: 17, ty: 1.3, tz: CZ + 0.6 })
await shot(0, 800, 400, 300, 'teeth', { clip: 'attack', f: V.open, az: 32, el: -4, tz: HZ - 0.55, ty: LIFT - 0.15, d: 2.6, water: 0 }); await shot(400, 800, 400, 300, 'bell', { az: 62, el: -3, tz: BZ, ty: BY, d: 4.2, water: 0 })
bell.visible = false; await shot(800, 800, 400, 300, 'bell hidden', { az: 72, el: 6, tz: BZ, ty: LIFT - 0.3, d: 5.5, water: 0 }); bell.visible = true
await shot(1200, 800, 400, 300, 'LOD', { az: 60, el: 10, useLod: true, k: 1.4 })
await shot(0, 1100, 400, 250, 'walk, from above', { az: 90, el: 72, clip: 'walk', f: 0.25, k: 1.1 }); await shot(400, 1100, 400, 250, 'attack: telegraph', { az: 52, el: 4, clip: 'attack', f: V.tell, k: 1.35 })
await shot(800, 1100, 400, 250, 'attack: widest', { az: 45, el: -5, clip: 'attack', f: V.open, k: 1.35 }); await shot(1200, 1100, 400, 250, 'attack: bite', { az: 70, el: 4, clip: 'attack', f: V.bite, k: 1.3 })
await shot(0, 1350, 400, 250, 'charge', { az: 55, el: 8, clip: 'charge', f: 0.25, k: 1.35 }); await shot(400, 1350, 400, 250, 'stun', { az: 50, el: 16, clip: 'stun', f: 0.25, k: 1.3 })
await shot(800, 1350, 400, 250, 'death 0.42: chain breaks', { az: 62, el: 6, clip: 'death', f: 0.42, k: 1.0 }); await shot(1200, 1350, 400, 250, 'death, end: free', { az: 68, el: 10, clip: 'death', f: 1, k: 1.3 })
"""

ASSETS = {'oldtooth': oldtooth}
if __name__ == '__main__':
    pick, sheet_only = s.only(ASSETS)
    for i in pick:
        if not sheet_only:
            s.reset()
            ASSETS[i]()
        w.sheet(i, TELL, BITE, head=0.65, page=PAGE)
