"""The reef shark (Tiburón, Carcharhinus perezi made a little heavier): 2.6 m, slate back, white belly, tall dorsal. Worked example of swim_lib.

  TIDE_OUT=deep bash .scratch/blend.sh tools/forge/shark.py --only shark [--sheet]
Attack: the back arches, the snout lifts and the pectorals drop (a real reef shark's threat display) until 0.42; the jaws shut at 0.70.
"""
import math
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sea_lib as s  # noqa: E402
import swim_lib as w  # noqa: E402
from swim_lib import fbm, noise, over, pair, ramp, smooth  # noqa: E402

TELL, BITE = 0.42, 0.70
U0 = 1.15
# u, top, bottom, half width, height of the widest point, roundness above, below
KEYS = [
    (0.00, -0.012, -0.012, 0.000, -0.012, 2.0, 2.0),
    (0.03, 0.027, -0.045, 0.057, -0.014, 2.0, 2.2),
    (0.10, 0.063, -0.065, 0.098, -0.012, 2.0, 2.4),
    (0.21, 0.104, -0.101, 0.131, -0.004, 2.0, 2.3),
    (0.35, 0.155, -0.138, 0.163, 0.000, 2.0, 2.1),
    (0.55, 0.208, -0.192, 0.190, 0.000, 1.95, 2.0),
    (0.78, 0.248, -0.232, 0.210, -0.005, 1.9, 2.0),
    (0.98, 0.262, -0.246, 0.212, -0.008, 1.85, 2.0),
    (1.25, 0.238, -0.228, 0.190, -0.004, 1.85, 2.0),
    (1.50, 0.186, -0.178, 0.146, 0.000, 1.9, 2.0),
    (1.75, 0.128, -0.118, 0.096, 0.004, 2.0, 2.0),
    (1.95, 0.084, -0.070, 0.056, 0.007, 2.1, 2.1),
    (2.10, 0.064, -0.046, 0.034, 0.010, 2.1, 2.1),
    (2.20, 0.060, -0.030, 0.018, 0.014, 2.0, 2.0),
    (2.268, 0.050, -0.008, 0.004, 0.020, 2.0, 2.0),
]
MOUTH = dict(front=0.150, corner=0.335, curve=11.0, z0=-0.043, z1=-0.064, up=0.075, down=0.05, hinge=(0.36, -0.06))
GILLS = w.gills([0.475, 0.520, 0.565, 0.608, 0.648], -0.115, 0.075, lean=-0.12, bow=3.0, w=0.009)
SCARS = w.strokes([(1, 1.20, 0.115, 1.40, 0.055), (1, 1.215, 0.090, 1.42, 0.022), (1, 1.24, 0.062, 1.41, -0.004), (1, 1.275, 0.036, 1.385, -0.018), (1, 0.31, 0.088, 0.41, 0.062),
                   (-1, 0.82, 0.12, 1.10, 0.05), (-1, 0.86, 0.085, 1.12, 0.012), (-1, 1.58, 0.06, 1.70, 0.02)], 0.0045)
EYE = (0.205, 0.026)
BACK = ((0.0, '#f6f0e2'), (0.22, '#e6e2d6'), (0.42, '#9ba7a8'), (0.62, '#5f707b'), (0.85, '#455560'), (1.0, '#2f3c47'))


def nick(rows, spots):
    """Torn trailing edge: (b, half width, depth) bites, as extra outline rows."""
    R = np.array(rows, float)
    b = np.unique(np.concatenate([R[:, 0], *[c + np.array([-1.2, -0.6, 0, 0.6, 1.2]) * h for c, h, _ in spots]]))
    o = w.pchip(R[:, 0], R[:, 1:], b)
    for c, h, d in spots:
        o[:, 1] -= d * np.exp(-((b - c) / h / 0.7) ** 2)
    return np.column_stack([b, o])


FINS = {
    'Dorsal': dict(rows=nick([(0, 0, .385), (.03, .024, .368), (.09, .068, .322), (.17, .122, .308), (.25, .178, .316), (.32, .236, .336), (.365, .286, .352), (.39, .330, .360)], [(.20, .018, .016)]),
                   at=(0, 0.87, 0.25), thick=(0.046, 0.007), low=(17, 7), fillet=0.045),
    'PecL': dict(rows=nick([(0, 0, .235), (.05, .030, .222), (.13, .086, .232), (.24, .176, .290), (.35, .278, .362), (.42, .352, .412), (.455, .404, .432)], [(.29, .020, .012)]),
                 at=(0.145, 0.665, -0.115), chord=(0.02, 1, -0.10), span=(0.90, 0, -0.42), thick=(0.042, 0.006), low=(17, 7), fillet=0.036, bend=0.03),
    'PelL': dict(rows=[(0, 0, .135), (.04, .030, .140), (.08, .068, .148), (.115, .110, .152), (.125, .128, .154)],
                 at=(0.062, 1.50, -0.135), chord=(0, 1, 0.13), span=(0.62, 0, -0.78), thick=(0.02, 0.004), low=(5, 5), fillet=0.018),
    'Dorsal2': dict(rows=[(0, 0, .150), (.02, .020, .148), (.045, .046, .112), (.075, .080, .112), (.09, .104, .118)],
                    at=(0, 1.75, 0.115), thick=(0.018, 0.004), low=(5, 5), fillet=0.018),
    'Anal': dict(rows=[(0, 0, .140), (.02, .022, .138), (.05, .052, .112), (.085, .090, .118), (.10, .112, .124)],
                 at=(0, 1.77, -0.10), chord=(0, 1, 0.16), span=(0, 0, -1), thick=(0.018, 0.004), low=(5, 5), fillet=0.018),
    'Caudal': dict(rows=nick([(-.275, .206, .230), (-.24, .160, .242), (-.17, .092, .236), (-.09, .034, .214), (-.03, .004, .192), (.03, .004, .188), (.09, .036, .214), (.18, .104, .270), (.28, .186, .338),
                              (.37, .264, .398), (.41, .300, .418), (.435, .324, .446), (.475, .364, .474), (.51, .404, .488), (.528, .432, .482)], [(-.13, .016, .010)]),
                   at=(0, 2.10, 0.02), thick=(0.034, 0.005), low=(30, 7), root='open'),
}


def caudal_bones(h, a, b):
    k = smooth(np.abs(b), 0.05, 0.22)
    return {'CaudalUp': k * (b > 0), 'CaudalLow': k * (b <= 0)}


def relief(P, N, u):
    r, _ = GILLS(P, u)
    r = r - 0.0028 * SCARS(P, u)
    p, _ = BODY.side(*EYE)
    d = np.linalg.norm((np.abs(P[:, 0:1]) * (1, 0, 0) + P * (0, 1, 1)) - p, axis=1)
    r += 0.006 * np.exp(-((d - 0.027) / 0.009) ** 2) * (1 + 0.6 * np.sign(P[:, 2] - p[2])) - 0.006 * np.exp(-(d / 0.018) ** 2)  # lid ridge, socket
    r -= 0.007 * nostril(P)
    a = BODY.at(u)
    mid = np.exp(-((P[:, 2] - a[:, 3] - 0.01) / 0.02) ** 2)
    r += (0.0022 * mid * smooth(u, 0.7, 0.9) * (1 - smooth(u, 1.9, 2.1)))   # the long muscle along the lateral line
    r += 0.0016 * fbm(P * (9, 5, 9), 2, 3)
    return r


def nostril(P):
    q = np.stack([np.abs(P[:, 0]) - 0.050, P[:, 1] + U0 - 0.082], 1)
    e = np.array([0.86, -0.5])
    t = q @ e
    return np.exp(-(t / 0.014) ** 4 - ((q @ np.array([0.5, 0.86]) + 6 * t ** 2) / 0.0045) ** 2) * (P[:, 2] < 0)


def skin_colour(g, t):
    """Shared by hull and fins, so a fin's root takes the hull's colour. t: 0 belly .. 1 back."""
    P, u = g.rest, g.rest[:, 1] + U0
    c = ramp(t, *BACK)
    big, spot = fbm(P * (6, 4, 6), 11, 4), noise(P * 46, 12)
    c *= (1 + 0.16 * big * t)[:, None]
    c = over(c, '#1f3244', smooth(spot, 0.42, 0.8) * 0.4 * smooth(t, 0.5, 0.9))                         # dark flecks on the back
    c = over(c, '#8a7a5e', smooth(big, 0.1, 0.7) * 0.20 * smooth(t, 0.3, 0.6))                          # the bronze sheen of a reef shark
    return c


def paint_hull(g):
    P, N, u = g.rest, g.normals(), g.rest[:, 1] + U0
    line = -0.10 + 0.25 * smooth(u, 0.45, 0.15) - 0.05 * np.sin(u * 5.2)
    t = w.countershade(P, N, BODY, line, 0.34, 0.16)
    band = np.exp(-((P[:, 2] - (-0.035 + 0.05 * (u - 1.2))) / 0.022) ** 2) * smooth(u, 1.0, 1.55) * (1 - smooth(u, 1.6, 1.9))
    t = t * (1 - 0.55 * band)                                                                          # the pale flank stripe
    c = skin_colour(g, t)
    _, sl = GILLS(P, u)
    c = over(c, '#8a4a44', sl * 0.9)
    c = over(c, '#2a1518', smooth(sl, 0.6, 1.0) * 0.9)
    sc = SCARS(P, u)
    c = over(c, '#c9b7ac', sc * 0.7)
    c = over(c, '#8e6058', smooth(sc, 0.8, 1.0) * 0.4)
    c = over(c, '#20262e', nostril(P))
    p, _ = BODY.side(*EYE)
    d = np.linalg.norm((np.abs(P[:, 0:1]) * (1, 0, 0) + P * (0, 1, 1)) - p, axis=1)
    c = over(c, '#141a22', smooth(-d, -0.032, -0.020) * 0.85)
    pores = smooth(noise(P * 120, 21), 0.62, 0.8) * smooth(u, 0.17, 0.05)
    c = over(c, '#26323e', pores * 0.7)
    q = P[:, 1] + U0
    lip = np.zeros(len(P))                                                                              # a thin dark line along both lips
    L = MOUTH['loop']
    near = (q > MOUTH['front'] - 0.02) & (q < MOUTH['corner'] + 0.03) & (P[:, 2] < 0.0)
    if near.any():
        i = np.flatnonzero(near)
        dd = np.min(np.linalg.norm(g.v[i][:, None] - L[None, ::4], axis=2), 1)
        lip[i] = np.exp(-(dd / 0.006) ** 2)
    c = over(c, '#4a2f34', lip * 0.75)
    return w.paint(g, c, 0.30 + 0.12 * (1 - t) + 0.2 * sl + 0.15 * sc, 1.0 - 0.6 * sl)


def paint_fin(g, name):
    P, N = g.rest, g.normals()
    hull = w.countershade(P, N, BODY, -0.10, 0.34, 0.16)
    edge = noise(P * 30, 8) * 0.06
    if name.startswith('Pec') or name.startswith('Pel'):
        own = smooth(N[:, 2] + 0.25 * noise(P * 14, 6), -0.5, 0.05) * 0.86
        tip = smooth(g.h + edge, 0.78, 0.97)
    elif name == 'Caudal':
        own = 0.66 + 0.3 * smooth(g.b, -0.1, 0.1) + 0.08 * noise(P * 12, 6)
        tip = np.maximum(smooth(g.c + edge, 0.80, 1.0), smooth(g.h + edge, 0.8, 1.0) * (g.b < 0))
    elif name == 'Anal':
        own, tip = 0.35 + 0.1 * noise(P * 14, 6), smooth(g.h + edge, 0.6, 1.0)
    else:
        own, tip = 0.93 + 0.1 * noise(P * 10, 6), smooth(g.h + edge, 0.74, 0.98)
    t = hull + (own - hull) * smooth(g.h, 0.03, 0.3)
    c = skin_colour(g, np.clip(t, 0, 1))
    c = over(c, '#141f2b', tip * 0.8)
    c = over(c, '#1c2a38', smooth(g.c, 0.86, 1.0) * 0.55 * smooth(g.h, 0.05, 0.3))
    ray = 0.5 + 0.5 * np.sin((g.a - 0.55 * np.abs(g.b)) * 300)
    c = c * (1 - 0.05 * ray * smooth(g.h, 0.1, 0.4) * smooth(g.c, 0.2, 0.7))[:, None]
    return w.paint(g, c, 0.34 + 0.1 * tip, 1.0)


def paint_mouth(g):
    u = g.rest[:, 1] + U0
    k = smooth(u, MOUTH['front'] + 0.02, MOUTH['corner'])
    c = ramp(k + 0.12 * noise(g.rest * 40, 5), (0.0, '#e79a8f'), (0.45, '#b9514c'), (1.0, '#3c1418'))
    fold = 0.5 + 0.5 * np.sin(u * 330)
    return w.paint(g, c * (1 - 0.18 * fold)[:, None], 0.24, 0.5)


def shark():
    global BODY
    BODY = w.Body(KEYS, U0)
    ch = ((0, 1.35), (0.72, 1.0))
    lo = [w.skin(BODY, 84, 48, dens=lambda u: 1 + 1.3 * smooth(-u, -0.6, -0.25), charts=ch)]
    lo.append(w.mouth(lo[0], BODY, dict(MOUTH)))
    hi = [w.skin(BODY, 640, 300, relief, dens=lambda u: 1 + 1.6 * smooth(-u, -0.8, -0.66))]
    hi.append(w.mouth(hi[0], BODY, MOUTH, fine=True))
    paint_hull(hi[0])
    paint_mouth(hi[1])
    for fine, out in ((False, lo), (True, hi)):
        for up, n, size in ((True, 24, (0.0150, 0.0175)), (False, 22, (0.0115, 0.0165))):
            t = w.teeth(BODY, MOUTH, n, size, up, fine)
            if fine:
                w.paint(t, ramp(t.tip, (0, '#c98d78'), (0.16, '#efe2c4'), (0.6, '#fffaf0')), 0.18, 0.0)
            out.append(t)
        e = w.eye(BODY, *EYE, 0.0205, 0.42, fine, look=0.12)
        for g in (e, w.mirror(e)):
            if fine:
                w.iris(g, pupil=(0.17, 0.50), size=0.86, colour=('#f0be4e', '#a5641c'))
            out.append(g)
        for name, spec in FINS.items():
            f = w.fin(BODY, name, fine=fine, relief=w.rays(300, 0.55, 0.00025), bones=caudal_bones if name == 'Caudal' else None, **spec)
            for g in [f, w.mirror(f)] if name.endswith('L') else [f]:
                if fine:
                    paint_fin(g, name)
                out.append(g)
    spine = w.chain(BODY, [('Root', 0.95), ('Chest', 0.72), ('Neck', 0.48), ('Head', 0.03)],
                    [(f'Tail{i + 1}', u) for i, u in enumerate((1.32, 1.49, 1.65, 1.80, 1.94, 2.07, 2.20))])
    y = lambda u: u - U0
    fins = {'Jaw': ((0, y(0.36), -0.06), (0, y(0.16), -0.062), 'Head'),
            'Dorsal': ((0, y(1.03), 0.24), (0, y(1.18), 0.60), 'Root'),
            'Dorsal2': ((0, y(1.80), 0.11), (0, y(1.86), 0.20), 'Tail4'),
            'Anal': ((0, y(1.82), -0.10), (0, y(1.88), -0.20), 'Tail4'),
            'CaudalUp': ((0, y(2.17), 0.05), (0, y(2.55), 0.52), 'Tail7'),
            'CaudalLow': ((0, y(2.17), -0.02), (0, y(2.32), -0.25), 'Tail7')}
    for k, sd in (('L', 1), ('R', -1)):
        fins['Pec' + k] = ((sd * 0.16, y(0.76), -0.125), (sd * 0.54, y(1.06), -0.30), 'Chest')
        fins['Pel' + k] = ((sd * 0.06, y(1.56), -0.13), (sd * 0.14, y(1.63), -0.23), 'Tail2')
    rig = w.Rig('shark', BODY, spine, fins)
    tell = w.add(pair('Pec', 0.10, 0.12, 0.72), pair('Pel', 0, 0, 0.3), {'Root': (0, 0.10, 0), 'Chest': (0.05, -0.10, 0), 'Neck': (0.10, -0.24, 0), 'Head': (0.12, -0.26, 0)},
                 {f'Tail{i}': (0.10 if i < 4 else -0.10, 0.075, 0) for i in range(1, 8)})
    strike = w.add(pair('Pec', 0.35, -0.1, -0.12), {'Root': (0, -0.06, 0), 'Chest': (0, 0.02, 0), 'Neck': (0, -0.10, 0), 'Head': (0, -0.20, 0)})

    def idle_fins(t):
        a = 2 * math.pi * t
        return w.add(pair('Pec', 0.02 * math.sin(a), 0.05 * math.sin(a + 0.6), 0.05 * math.sin(a)), pair('Pel', 0, 0, 0.04 * math.sin(a + 1)), {'Dorsal': (0, 0, 0.03 * math.sin(a + 0.8))})
    w.forge('shark', hi, lo, rig,
            lambda r: w.swim_clips(r, 2.7, idle=(1.6, 0.11), walk=(1.1, 0.21), run=(0.4666667, 0.25), tell=tell, strike=strike, crouch=TELL, bite=BITE, fins=idle_fins, tail=('CaudalUp', 'CaudalLow')),
            stride={'walk': 1.7, 'run': 4.6}, meta_bones={'root': 'Root', 'head': 'Head', 'neck': 'Neck', 'spine': ['Root', 'Chest'], 'jaw': 'Jaw'}, hinge=MOUTH['hinge'],
            source='Modelled, painted, rigged and animated in code for Tideborn (tools/forge/shark.py)')


BODY = None
ASSETS = {'shark': shark}
if __name__ == '__main__':
    pick, sheet_only = s.only(ASSETS)
    for i in pick:
        if not sheet_only:
            s.reset()
            ASSETS[i]()
        w.sheet(i, TELL, BITE)
