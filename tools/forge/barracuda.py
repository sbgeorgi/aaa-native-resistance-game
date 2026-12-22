"""The great barracuda (Picúa): 1.3 m chrome needle, dark bars over the back, a lower jaw that juts past the snout, fangs that show shut.

  TIDE_OUT=deep bash .scratch/blend.sh tools/forge/barracuda.py --only barracuda [--sheet]
Attack: it hangs still in a tensed S, pectorals flared, until 0.45 (0.6 s); it darts straight and the jaws shut at 0.70.
"""
import math
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sea_lib as s  # noqa: E402
import swim_lib as w  # noqa: E402
from swim_lib import fbm, noise, over, pair, ramp, smooth  # noqa: E402

TELL, BITE = 0.45, 0.70
U0 = 0.60
# u, top, bottom, half width, height of the widest point, roundness above, below
KEYS = [
    (0.000, -0.012, -0.012, 0.000, -0.012, 2.0, 2.0),
    (0.022, 0.002, -0.031, 0.013, -0.012, 2.0, 2.0),
    (0.060, 0.015, -0.044, 0.023, -0.010, 2.0, 2.0),
    (0.120, 0.031, -0.053, 0.032, -0.008, 2.0, 2.0),
    (0.200, 0.053, -0.065, 0.043, -0.004, 2.0, 2.1),
    (0.300, 0.072, -0.076, 0.052, -0.002, 2.0, 2.1),
    (0.450, 0.083, -0.086, 0.057, 0.000, 2.0, 2.1),
    (0.620, 0.084, -0.085, 0.056, 0.000, 2.0, 2.0),
    (0.800, 0.072, -0.071, 0.047, 0.000, 2.0, 2.0),
    (0.950, 0.049, -0.048, 0.030, 0.002, 2.0, 2.0),
    (1.070, 0.032, -0.029, 0.017, 0.002, 2.0, 2.0),
    (1.140, 0.031, -0.027, 0.012, 0.002, 2.0, 2.0),
    (1.185, 0.022, -0.018, 0.004, 0.002, 2.0, 2.0),
]
MOUTH = dict(front=-1, corner=0.175, curve=0, z0=-0.0095, z1=-0.024, up=0.022, down=0.018, hinge=(0.215, -0.022), throat=0.09)
EYE = (0.188, 0.021)
OPERCLE = w.gills([0.318], -0.068, 0.062, lean=0.12, bow=-6.0, lift=0.003, deep=0.004, w=0.005)
CHEEK = w.gills([0.262], -0.055, 0.030, lean=0.2, bow=-9.0, lift=0.0015, deep=0.002, w=0.004)
JAWLINE = w.strokes([(1, 0.07, 0.000, 0.225, -0.008), (-1, 0.07, 0.000, 0.225, -0.008)], 0.0028)
BACK = ((0.0, '#e6e8e4'), (0.30, '#d6dde2'), (0.55, '#b0bfcb'), (0.74, '#758c9e'), (0.88, '#455c6c'), (1.0, '#2e3f46'))

FINS = {
    'Dorsal': dict(rows=[(0, 0, .105), (.025, .020, .096), (.052, .047, .086), (.078, .076, .086)], at=(0, 0.555, 0.072), thick=(0.011, 0.002), low=(5, 6)),
    'Dorsal2': dict(rows=[(0, 0, .100), (.02, .014, .088), (.045, .034, .074), (.072, .060, .084)], at=(0, 0.875, 0.052), thick=(0.011, 0.002), low=(5, 6)),
    'Anal': dict(rows=[(0, 0, .095), (.02, .016, .084), (.042, .036, .072), (.064, .058, .082)], at=(0, 0.905, -0.052), span=(0, 0, -1), thick=(0.011, 0.002), low=(5, 6)),
    'PecL': dict(rows=[(0, 0, .050), (.025, .020, .068), (.055, .055, .085), (.080, .095, .100)], at=(0.043, 0.365, -0.028), chord=(0, 1, -0.05), span=(0.62, 0.15, -0.66),
                 thick=(0.010, 0.0016), low=(5, 6)),
    'PelL': dict(rows=[(0, 0, .050), (.025, .020, .056), (.055, .055, .064)], at=(0.026, 0.55, -0.074), chord=(0, 1, 0.05), span=(0.45, 0.2, -0.87), thick=(0.008, 0.0016), low=(3, 5)),
    'Caudal': dict(rows=[(-.158, .168, .176), (-.135, .130, .172), (-.095, .082, .150), (-.050, .030, .118), (-.018, .004, .082), (0, 0, .074),
                         (.018, .004, .082), (.050, .030, .118), (.095, .082, .150), (.135, .130, .172), (.158, .168, .176)],
                   at=(0, 1.125, 0.002), thick=(0.014, 0.002), low=(18, 6), root='open'),
}


def relief(P, N, u):
    r, _ = OPERCLE(P, u)
    r = r + CHEEK(P, u)[0] - 0.0009 * JAWLINE(P, u)
    p, _ = BODY.side(*EYE)
    d = np.linalg.norm((np.abs(P[:, 0:1]) * (1, 0, 0) + P * (0, 1, 1)) - p, axis=1)
    r += 0.0030 * np.exp(-((d - 0.028) / 0.006) ** 2) - 0.003 * np.exp(-(d / 0.020) ** 2)        # bony ring round the eye
    r -= 0.0009 * lateral(P, u)
    r += 0.0007 * fbm(P * (30, 14, 30), 2, 3)
    return r


def lateral(P, u):
    return np.exp(-((P[:, 2] - 0.004 - 0.016 * smooth(u, 0.62, 0.30)) / 0.0033) ** 2) * smooth(u, 0.32, 0.40) * smooth(u, 1.12, 1.02)


def skin_colour(g, t):
    P, u = g.rest, g.rest[:, 1] + U0
    c = ramp(t, *BACK)
    c = c * (1 + 0.05 * noise(P * (170, 130, 170), 31) + 0.07 * fbm(P * (16, 9, 16), 11, 3))[:, None]   # scale sparkle, broad mottle
    c = over(c, '#8d7f4a', smooth(fbm(P * (10, 6, 10), 17, 3), 0.05, 0.6) * 0.22 * smooth(t, 0.55, 0.9))   # warm olive on the back
    return c


def paint_hull(g):
    P, N, u = g.rest, g.normals(), g.rest[:, 1] + U0
    z = P[:, 2]
    t = w.countershade(P, N, BODY, 0.24 + 0.1 * smooth(u, 0.35, 0.1), 0.52, 0.10)
    c = skin_colour(g, t)
    ph = (u - 0.55 * z + 0.010 * fbm(P * (20, 20, 20), 41, 3) + 0.006 * np.sin(z * 90)) / 0.062
    bar = smooth(np.cos(2 * math.pi * ph), 0.25, 0.85) * smooth(z + 0.012 * noise(P * 40, 42), -0.008, 0.035) * smooth(u, 0.30, 0.40) * smooth(u, 1.16, 1.04)
    c = over(c, '#14262e', bar * 0.9)
    blot = smooth(noise(P * (34, 26, 34), 43), 0.45, 0.68) * smooth(u, 0.66, 0.82) * smooth(u, 1.14, 1.0) * smooth(z, -0.062, -0.04) * smooth(z, -0.004, -0.02)
    c = over(c, '#10171c', blot * 0.95)                                                  # the black thumbprints of a great barracuda
    c = over(c, '#3d5560', lateral(P, u) * 0.75)
    _, sl = OPERCLE(P, u)
    c = over(c, '#4c4650', sl * 0.6)
    c = over(c, '#66808a', CHEEK(P, u)[1] * 0.6)
    c = over(c, '#4a5c66', JAWLINE(P, u) * 0.45)
    c = over(c, '#31454a', smooth(u, 0.075, 0.0) * 0.7)                                  # dark chin and snout tip
    p, _ = BODY.side(*EYE)
    d = np.linalg.norm((np.abs(P[:, 0:1]) * (1, 0, 0) + P * (0, 1, 1)) - p, axis=1)
    c = over(c, '#1b262c', smooth(-d, -0.031, -0.023) * 0.8)
    L = MOUTH['loop']
    near = np.flatnonzero((u < MOUTH['corner'] + 0.02) & (z < 0.01))
    lip = np.zeros(len(P))
    lip[near] = np.exp(-(np.min(np.linalg.norm(g.v[near][:, None] - L[None, ::2], axis=2), 1) / 0.0035) ** 2)
    c = over(c, '#3a3c40', lip * 0.85)
    rough = 0.19 + 0.17 * smooth(t, 0.55, 0.95) + 0.12 * bar + 0.15 * blot + 0.2 * np.maximum(lip, sl)
    return w.paint(g, c, rough, 1.0 - 0.6 * sl)


def paint_fin(g, name):
    P, N = g.rest, g.normals()
    hull = w.countershade(P, N, BODY, 0.24, 0.52, 0.10)
    edge = noise(P * 60, 8) * 0.07
    c = skin_colour(g, hull)
    root = c
    if name.startswith('Pec') or name.startswith('Pel'):
        c = ramp(g.h + edge, (0.0, '#4b5a63'), (0.45, '#263740'), (1.0, '#101a20'))
    else:
        c = ramp(g.h + edge, (0.0, '#4f6a6a'), (0.5, '#243640'), (1.0, '#162229'))
        if name != 'Dorsal':
            tip = smooth(g.h + edge, 0.80, 0.95) if name != 'Caudal' else smooth(g.h + edge, 0.82, 0.96)
            c = over(c, '#e8ece2', tip * 0.95)                                           # white tips: what the eye follows in blue water
        if name == 'Caudal':
            c = over(c, '#b08a3c', smooth(g.h, 0.0, 0.12) * smooth(g.h, 0.45, 0.2) * 0.35)
    paired = name.startswith('Pe')                                                       # a small paired fin is nearly all root: blend it short
    c = root + (c - root) * smooth(g.h, 0.0 if paired else 0.03, 0.09 if paired else 0.28)[:, None]
    ray = 0.5 + 0.5 * np.sin((g.a - 0.5 * np.abs(g.b)) * 620)
    c = c * (1 - 0.16 * ray * smooth(g.h, 0.1, 0.4))[:, None]
    return w.paint(g, c, 0.55, 0.3)


def paint_mouth(g):
    u = g.rest[:, 1] + U0
    k = smooth(u, 0.03, MOUTH['corner'])
    c = ramp(k + 0.12 * noise(g.rest * 70, 5), (0.0, '#c9807a'), (0.45, '#8e3f40'), (1.0, '#2c1014'))
    return w.paint(g, c, 0.34, 0.4)


def chrome():
    """swim_lib.hide() with scale rows of 1 cm, and metal where the paint is glossy (roughness under 0.3)."""
    n = s.Net('skin')
    col, rgh, bmp = n.attr('col', 1), n.attr('rgh'), n.attr('bmp')
    a, p = n.fbm((60, 14, 150), 4), n.cells(170)
    base = n.mix(col, n.mix(col, '#a3b0bd', 1.0, 'MULTIPLY'), n.m('MULTIPLY', n.ss(p, 0.35, 0.8, 0.0, 0.6), bmp))
    near, wide = n.ao(0.02), n.ao(0.15, samples=8)
    base = n.mix(base, n.mix(base, '#4b4458', 1.0, 'MULTIPLY'), n.ss(near, 0.9, 0.2, 0, 0.8))
    rough = n.m('ADD', rgh, n.m('MULTIPLY', n.m('MULTIPLY', n.m('SUBTRACT', a, 0.5), 0.2), bmp))
    metal = n.ss(rgh, 0.31, 0.20, 0.0, 0.5)
    orm = n.node('CombineColor', {0: n.m('MULTIPLY', n.lerp(0.6, 1.0, wide), n.lerp(0.55, 1.0, near)), 1: rough, 2: metal})
    h = n.m('MULTIPLY', n.m('ADD', n.m('MULTIPLY', n.ss(p, 0.75, 0.2), 0.7), n.m('MULTIPLY', a, 0.3)), bmp)
    df = n.node('BsdfDiffuse', {'Normal': n.node('Bump', {'Height': h, 'Distance': 0.0007, 'Strength': 1.0})})
    out, em = n.nt.nodes.new('ShaderNodeOutputMaterial'), n.nt.nodes.new('ShaderNodeEmission')
    s.MATS['skin'] = n.mat
    s.PASSES[n.mat.name] = dict(base=base, orm=orm, emit=None, normal=df, em=em, out=out, nt=n.nt)


def underbite(geos):
    """Set the upper jaw back 2 cm, so the lower one juts."""
    for g in geos:
        up = np.asarray(getattr(g, 'jaw', np.zeros(len(g.v)))) < 0.5
        d = 0.022 * smooth(g.v[:, 1] + U0, 0.12, 0.0) * up
        g.v = g.v + d[:, None] * (0, 1, 0)
        g.rest = g.v.copy()


def barracuda():
    global BODY
    BODY = w.Body(KEYS, U0)
    ch = ((0, 1.5), (0.34, 1.0))
    lo = [w.skin(BODY, 48, 26, dens=lambda u: 1 + 1.2 * smooth(u, 0.34, 0.2), charts=ch)]
    lo.append(w.mouth(lo[0], BODY, dict(MOUTH)))
    hi = [w.skin(BODY, 500, 220, relief, dens=lambda u: 1 + 1.6 * smooth(u, 0.40, 0.30))]
    hi.append(w.mouth(hi[0], BODY, MOUTH, fine=True))
    paint_hull(hi[0])
    paint_mouth(hi[1])
    for fine, out in ((False, lo), (True, hi)):
        rows = [(True, 20, (0.0050, 0.0100), 0.0015, 0.20, 0.92, 3), (False, 18, (0.0050, 0.0095), 0.0030, 0.30, 0.86, 4),
                (True, 4, (0.0070, 0.0210), 0.0005, 0.12, 0.34, 5), (False, 2, (0.0060, 0.0125), 0.0020, 0.30, 0.09, 6)]
        for up, n, size, inset, rake, reach, seed in rows:
            t = w.teeth(BODY, MOUTH, n, size, up, fine, inset=inset, rake=rake, reach=reach, seed=seed)
            if fine:
                w.paint(t, ramp(t.tip, (0, '#b98a72'), (0.2, '#e8dcbc'), (0.7, '#fbf6e6')), 0.33, 0.0)
            out.append(t)
        e = w.eye(BODY, *EYE, 0.0208, 0.30, fine, look=0.20)
        for g in (e, w.mirror(e)):
            if fine:
                w.iris(g, pupil=(0.34, 0.36), size=1.0, colour=('#ffe680', '#d49a22'))
            out.append(g)
        for name, spec in FINS.items():
            f = w.fin(BODY, name, fine=fine, relief=w.rays(620, 0.5, 0.00018), fillet=0.010, res=0.0040,
                      bones=None if name.startswith('Pec') else (lambda h, a, b: {}), **spec)
            for g in [f, w.mirror(f)] if name.endswith('L') else [f]:
                if fine:
                    paint_fin(g, name)
                out.append(g)
    underbite(lo)
    underbite(hi)
    chrome()
    spine = w.chain(BODY, [('Root', 0.40), ('Head', 0.03)], [('Tail1', 0.76), ('Tail2', 0.92), ('Tail3', 1.07), ('Tail4', 1.20)])
    y = lambda u: u - U0
    fins = {'Jaw': ((0, y(0.215), -0.022), (0, y(0.03), -0.022), 'Head')}
    for k, sd in (('L', 1), ('R', -1)):
        fins['Pec' + k] = ((sd * 0.047, y(0.39), -0.03), (sd * 0.10, y(0.46), -0.085), 'Root')
    rig = w.Rig('barracuda', BODY, spine, fins)
    tell = w.add(pair('Pec', -0.15, 0, 0.45), {'Head': (-0.07, 0.06, 0), 'Tail1': (0.13, 0, 0), 'Tail2': (0.08, 0, 0), 'Tail3': (-0.20, 0, 0), 'Tail4': (-0.22, 0, 0)})
    strike = w.add(pair('Pec', 0.75, 0, -0.1), {'Head': (0, -0.10, 0)})

    def idle_fins(t):
        a = 2 * math.pi * t
        return pair('Pec', 0.12 * math.sin(2 * a), 0.0, 0.14 * math.sin(2 * a + 0.8))
    w.forge('barracuda', hi, lo, rig,
            lambda r: w.swim_clips(r, 1.5, idle=(1.2, 0.022), walk=(0.6, 0.055), run=(0.3333333, 0.075), tell=tell, strike=strike, crouch=TELL, bite=BITE, gape_=0.55,
                                   fins=idle_fins, sink=0.15),
            stride={'walk': 1.8, 'run': 5.4}, meta_bones={'root': 'Root', 'head': 'Head', 'neck': 'Head', 'spine': ['Root'], 'jaw': 'Jaw'}, hinge=MOUTH['hinge'],
            tris=6000, lod=1500, cage=0.005, depth=0.012, cap_kb=700, open_=0.55,
            source='Modelled, painted, rigged and animated in code for Tideborn (tools/forge/barracuda.py)')


BODY = None
ASSETS = {'barracuda': barracuda}
if __name__ == '__main__':
    pick, sheet_only = s.only(ASSETS)
    for i in pick:
        if not sheet_only:
            s.reset()
            ASSETS[i]()
        w.sheet(i, TELL, BITE, head=0.17)
