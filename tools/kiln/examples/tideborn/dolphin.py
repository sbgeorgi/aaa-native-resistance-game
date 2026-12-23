"""The dolphin (tonina, a bottlenose): 2.2 m, slate cape, pale belly, short beak under a round melon, hooked dorsal, HORIZONTAL flukes.
One clip, `idle`: one beat of the body wave, up and down. The game (src/game/dolphins.ts) sets its phase and how much of it shows.

  kiln run dolphin.py
  kiln eval - < dolphin.py
"""
import math

import numpy as np

import swim as w
from swim import fbm, noise, over, ramp, smooth

U0 = 1.0
# u, top, bottom, half width, height of the widest point, roundness above, below
KEYS = [
    (0.000, -0.022, -0.022, 0.000, -0.022, 2.0, 2.0),
    (0.012, -0.006, -0.043, 0.019, -0.024, 2.0, 2.0),
    (0.06, 0.004, -0.054, 0.031, -0.022, 2.0, 2.1),
    (0.14, 0.012, -0.062, 0.042, -0.022, 2.0, 2.2),
    (0.185, 0.024, -0.069, 0.052, -0.022, 2.0, 2.2),   # the crease where the melon starts
    (0.23, 0.076, -0.080, 0.071, -0.020, 2.0, 2.2),
    (0.31, 0.124, -0.100, 0.100, -0.016, 2.0, 2.2),
    (0.43, 0.152, -0.130, 0.132, -0.012, 2.0, 2.1),
    (0.62, 0.184, -0.172, 0.166, -0.010, 1.95, 2.0),
    (0.85, 0.208, -0.200, 0.182, -0.008, 1.9, 2.0),
    (1.07, 0.202, -0.196, 0.174, -0.006, 1.9, 2.0),
    (1.32, 0.166, -0.162, 0.134, 0.000, 1.9, 1.9),
    (1.56, 0.118, -0.116, 0.080, 0.000, 1.9, 1.9),
    (1.76, 0.082, -0.078, 0.044, 0.000, 1.85, 1.85),    # the tail stock: tall and thin
    (1.92, 0.056, -0.052, 0.027, 0.000, 1.85, 1.85),
    (2.04, 0.034, -0.030, 0.022, 0.000, 2.0, 2.0),
    (2.12, 0.008, -0.008, 0.006, 0.000, 2.0, 2.0),
]
EYE = (0.385, -0.004)
BACK = ((0.0, '#ece8de'), (0.24, '#dcdbd4'), (0.44, '#a3b0b6'), (0.66, '#71818d'), (0.86, '#4b5a69'), (1.0, '#35424f'))

FINS = {
    # hooked dorsal at mid back: swept leading edge, hollow trailing edge
    'Dorsal': dict(rows=[(0, 0, .36), (.04, .045, .335), (.09, .10, .312), (.14, .165, .315), (.19, .24, .345), (.23, .315, .385), (.25, .372, .398)],
                   at=(0, 0.93, 0.17), thick=(0.040, 0.006), low=(9, 6), fillet=0.045),
    # flippers: low on the chest, swept back
    'PecL': dict(rows=[(0, 0, .165), (.07, .018, .172), (.15, .062, .192), (.23, .130, .222), (.29, .200, .240), (.315, .238, .250)],
                 at=(0.12, 0.53, -0.085), chord=(0, 1, -0.05), span=(0.74, 0.28, -0.61), thick=(0.038, 0.006), low=(9, 6), fillet=0.025),
    # the flukes: one flat blade across the end of the stock, notched in the middle, 0.56 m from tip to tip
    'Fluke': dict(rows=[(-.28, .250, .262), (-.24, .192, .256), (-.17, .122, .236), (-.10, .062, .214), (-.035, .014, .194), (0, .002, .166),
                        (.035, .014, .194), (.10, .062, .214), (.17, .122, .236), (.24, .192, .256), (.28, .250, .262)],
                  at=(0, 1.99, 0.0), span=(1, 0, 0), thick=(0.040, 0.005), low=(20, 6), root='open'),
}


def mouth_z(u):
    """The line between the jaws: straight along the beak, curling up at the corner (the dolphin's smile)."""
    return -0.028 + 0.022 * smooth(u, 0.23, 0.33) - 0.006 * smooth(u, 0.14, 0.24)


def lips(P, u):
    return np.exp(-((P[:, 2] - mouth_z(u)) / 0.0048) ** 2) * (1 - smooth(u, 0.32, 0.335))


def relief(P, N, u):
    p, _ = BODY.side(*EYE)
    d = np.linalg.norm((np.abs(P[:, 0:1]) * (1, 0, 0) + P * (0, 1, 1)) - p, axis=1)
    r = 0.004 * np.exp(-((d - 0.021) / 0.007) ** 2) - 0.004 * np.exp(-(d / 0.014) ** 2)
    r -= 0.004 * lips(P, u)
    r -= 0.006 * np.exp(-((u - 0.19) / 0.012) ** 2) * smooth(P[:, 2], -0.015, 0.02)       # the crease under the melon
    r -= 0.008 * blowhole(P, u)
    return r + 0.0008 * fbm(P * (9, 5, 9), 2, 3)


def blowhole(P, u):
    return np.exp(-((P[:, 0] / 0.026) ** 2 + ((u - 0.43 - 6 * P[:, 0] ** 2) / 0.008) ** 2) ** 2) * (P[:, 2] > 0.05)


def skin_colour(g, t):
    """Shared by hull and fins, so a fin's root takes the hull's colour. t: 0 belly .. 1 back."""
    P = g.rest
    c = ramp(t, *BACK)
    big, spot = fbm(P * (5, 3, 5), 41, 4), noise(P * 40, 12)
    c *= (1 + 0.09 * big * t)[:, None]
    return over(c, '#2a3642', smooth(spot, 0.55, 0.9) * 0.18 * smooth(t, 0.55, 0.9))


def paint_hull(g):
    P, N, u = g.rest, g.normals(), g.rest[:, 1] + U0
    line = -0.12 + 0.20 * smooth(u, 0.6, 0.2) + 0.18 * smooth(u, 1.3, 1.85)
    t = w.countershade(P, N, BODY, line, 0.26, 0.07)
    cape = smooth(u, 0.3, 0.55) * (1 - smooth(u, 1.3, 1.75)) * smooth(P[:, 2], 0.05, 0.14)     # the dark cape, deepest under the dorsal
    t = np.clip(t + 0.22 * cape, 0, 1)
    c = skin_colour(g, t)
    upper = smooth(P[:, 2], mouth_z(u) - 0.004, mouth_z(u) + 0.006) * smooth(u, 0.30, 0.12)    # the beak: dark above the mouth, white under
    c = over(c, '#4e5d6b', upper * 0.85)
    c = over(c, '#1d2630', lips(P, u) * 0.85)
    p, _ = BODY.side(*EYE)
    d = np.linalg.norm((np.abs(P[:, 0:1]) * (1, 0, 0) + P * (0, 1, 1)) - p, axis=1)
    c = over(c, '#1c2530', smooth(-d, -0.034, -0.018) * 0.75)
    stripe = np.exp(-((P[:, 2] - (EYE[1] + 0.02 * smooth(u, 0.38, 0.2))) / 0.009) ** 2) * smooth(u, 0.19, 0.25) * (1 - smooth(u, 0.37, 0.39))
    c = over(c, '#3b4856', stripe * 0.6)
    c = over(c, '#141a22', blowhole(P, u) * 0.9)
    return w.paint(g, c, 0.24 + 0.10 * (1 - t), 0.35)


def paint_fin(g, name):
    P, N = g.rest, g.normals()
    hull = w.countershade(P, N, BODY, -0.12, 0.3, 0.07)
    own = {'Dorsal': 0.93, 'PecL': 0.80, 'Fluke': 0.86}[name] + 0.07 * noise(P * 10, 6)
    t = hull + (own - hull) * smooth(g.h, 0.03, 0.3) if name != 'Fluke' else own + (hull - own) * (1 - smooth(np.abs(g.b), 0.015, 0.07))
    c = skin_colour(g, np.clip(t, 0, 1))
    c = over(c, '#26313d', smooth(g.c, 0.82, 1.0) * 0.45)
    return w.paint(g, c, 0.28, 0.35)


BODY = w.Body(KEYS, U0)


@w.asset('dolphin', tris=7000, lod=[2000], size=512, maps={'orm': 256})
def dolphin():
    ch = ((0, 1.35), (0.6, 1.0))
    dens = lambda u: 1 + 1.6 * smooth(-u, -0.55, -0.2)   # the face needs rings
    lo = [w.skin(BODY, 62, 30, dens=dens, charts=ch)]
    hi = [w.skin(BODY, 520, 260, relief, dens=dens, charts=ch)]
    paint_hull(hi[0])
    for fine, out in ((False, lo), (True, hi)):
        e = w.eye(BODY, *EYE, 0.0145, 0.42, fine)
        for g in (e, w.mirror(e)):
            if fine:
                w.iris(g, pupil=(0.62, 0.62), size=0.9, colour=('#3a2a1c', '#1c140e'))
            out.append(g)
        for name, spec in FINS.items():
            f = w.fin(BODY, name, fine=fine, bones=flukes if name == 'Fluke' else None, **spec)
            for g in [f, w.mirror(f)] if name.endswith('L') else [f]:
                if fine:
                    paint_fin(g, name)
                out.append(g)
    spine = w.chain(BODY, [('Root', 0.82), ('Chest', 0.52), ('Head', 0.02)],
                    [(f'Tail{i + 1}', u) for i, u in enumerate((1.28, 1.52, 1.74, 1.96))] + [('Fluke', 2.12)])
    y = lambda u: u - U0
    fins = {'Dorsal': ((0, y(1.05), 0.19), (0, y(1.24), 0.38), 'Root'),
            'PecL': ((0.12, y(0.60), -0.085), (0.34, y(0.74), -0.26), 'Chest'),
            'PecR': ((-0.12, y(0.60), -0.085), (-0.34, y(0.74), -0.26), 'Chest')}
    rig = w.Rig('dolphin', BODY, spine, fins)

    def clips(r):
        def beat(t):
            a = 2 * math.pi * t
            wave = lambda s: r.wave(s, 0.2, 2.6, head=0.2, still=0.32)
            p = {n: (0.0, v[0], 0.0) for n, v in wave(t).items()}           # the fish wave, turned to beat up and down
            lead = wave(t + 0.2)['Tail4'][0] - wave(t)['Tail4'][0]          # the blade tips into each stroke
            p['Fluke'] = (0.0, p['Fluke'][1] + 0.55 * lead, 0.0)
            return w.add(p, w.pair('Pec', 0.03 * math.sin(a), 0.05 * math.sin(a + 0.8), 0.0))
        r.key('idle', 0.6, beat, loop=True)
        return None

    return w.forge(
        'dolphin', hi, lo, rig, clips, stride={'walk': 3.0, 'run': 8.0},
        meta_bones={'root': 'Root', 'head': 'Head', 'neck': 'Chest', 'spine': ['Root', 'Chest'], 'jaw': None}, skin=w.hide(name='dolphin'),
        source='Modelled, painted, rigged and animated in code for Tideborn (examples/tideborn/dolphin.py)')


def flukes(h, a, b):
    return {'Fluke': np.ones(len(a))}


if __file__ == 'eval':  # second step, after the build: kiln eval - < dolphin.py
    w.tally('dolphin')
