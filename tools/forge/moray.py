"""The moray (Morena): a 2.2 m olive-gold ribbon with one long low fin, coiled out of its den; the origin is the ANCHORED TAIL.

  TIDE_OUT=deep bash .scratch/blend.sh tools/forge/moray.py --only moray [--sheet]
Its own clips (idle, attack, hit, death; no walk or run: it never leaves the den). Idle: S coil, head raised, breathing through a
half-open mouth. Attack: coils tighter and gapes pale until 0.525 (0.7 s), lunges to SNOUT metres from the tail, jaws shut at 0.75.
"""
import math
import os
import sys

import numpy as np
from mathutils import Matrix

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sea_lib as s  # noqa: E402
import swim_lib as w  # noqa: E402
from swim_lib import Geo, fbm, knots, noise, over, ramp, smooth  # noqa: E402

TELL, BITE = 0.525, 0.75
L = U0 = 2.17                                   # the turning point is the tail tip
SNOUT, REST, COIL = 1.75, 1.10, 0.92            # snout distance in front of the tail: at the bite, idling, at the telegraph
# u, top, bottom, half width, height of the widest point, roundness above, below
KEYS = [
    (0.000, 0.004, 0.004, 0.000, 0.004, 2.0, 2.0),
    (0.016, 0.029, -0.025, 0.027, 0.000, 2.0, 2.0),
    (0.050, 0.047, -0.044, 0.041, -0.002, 2.0, 2.1),
    (0.100, 0.063, -0.058, 0.051, -0.004, 2.0, 2.1),
    (0.170, 0.093, -0.072, 0.063, -0.006, 2.0, 2.1),
    (0.270, 0.116, -0.090, 0.077, -0.010, 2.0, 2.0),
    (0.420, 0.112, -0.097, 0.069, -0.006, 2.0, 2.0),
    (0.700, 0.108, -0.098, 0.058, 0.000, 2.0, 2.0),
    (1.100, 0.101, -0.093, 0.047, 0.000, 2.0, 2.0),
    (1.500, 0.079, -0.074, 0.033, 0.000, 2.0, 2.0),
    (1.850, 0.050, -0.047, 0.019, 0.000, 2.0, 2.0),
    (2.080, 0.024, -0.022, 0.009, 0.000, 2.0, 2.0),
    (2.170, 0.005, -0.005, 0.002, 0.000, 2.0, 2.0),
]
MOUTH = dict(front=-1, corner=0.175, curve=0, z0=-0.006, z1=-0.022, up=0.048, down=0.038, hinge=(0.21, -0.020), throat=0.2)
EYE = (0.082, 0.031)
SPINE = [('Root', 2.02)] + [(f'Body{i + 1}', 2.02 - (i + 1) * (2.02 - 0.37) / 12) for i in range(12)] + [('Neck', 0.215), ('Head', 0.02)]


def gill_hole(P, u):
    a, b = (u - 0.385) / 0.020 + 0.5 * (P[:, 2] + 0.012) / 0.012, (P[:, 2] + 0.012) / 0.012
    d = np.sqrt(a * a + b * b)
    return np.exp(-d ** 4), np.exp(-((d - 1.35) / 0.35) ** 2)


def throat_folds(P, u):
    """Lengthwise creases under the jaw and throat."""
    a = np.arctan2(np.abs(P[:, 0]), -(P[:, 2] + 0.01))
    on = smooth(u, 0.07, 0.17) * smooth(u, 0.52, 0.34) * smooth(P[:, 2], 0.01, -0.03)
    return np.maximum(0, np.cos(a * 17 + 1.6 * noise(P * (14, 9, 14), 61))) ** 6 * on


def neck_folds(P, u):
    on = smooth(u, 0.19, 0.25) * smooth(u, 0.50, 0.33)
    return np.maximum(0, np.cos((u + 0.25 * P[:, 2] ** 2 + 0.008 * noise(P * 30, 62)) * 2 * math.pi / 0.036)) ** 8 * on


def relief(P, N, u):
    hole, rim = gill_hole(P, u)
    r = -0.010 * hole + 0.0028 * rim - 0.0030 * throat_folds(P, u) - 0.0022 * neck_folds(P, u)
    p, _ = BODY.side(*EYE)
    d = np.linalg.norm((np.abs(P[:, 0:1]) * (1, 0, 0) + P * (0, 1, 1)) - p, axis=1)
    r += 0.0045 * np.exp(-((d - 0.019) / 0.006) ** 2) * (1 + 0.5 * np.sign(P[:, 2] - p[2])) - 0.004 * np.exp(-(d / 0.013) ** 2)
    r += 0.0022 * fbm(P * (18, 14, 18), 2, 4) * smooth(u, 0.05, 0.25)          # loose leathery skin
    return r


def skin_colour(g, t):
    P = g.rest
    wob = P + 0.02 * np.stack([noise(P * 17, 71), noise(P * 17, 72), noise(P * 17, 73)], 1)
    c = ramp(t, (0.0, '#f2d58e'), (0.3, '#dfa634'), (0.6, '#ae7a19'), (0.85, '#705312'), (1.0, '#4d3d10'))
    c = over(c, '#4a3a0c', smooth(fbm(wob * (13, 9, 13), 11, 4), 0.02, 0.45) * 0.72 * smooth(t, 0.12, 0.5))     # dark saddles
    c = over(c, '#2e2708', smooth(1 - np.abs(noise(wob * (44, 34, 44), 12)) * 2.4, 0.45, 0.95) * 0.50 * smooth(t, 0.2, 0.6))   # net
    c = over(c, '#f6d75c', smooth(noise(wob * 85, 13), 0.42, 0.72) * 0.55 * smooth(t, 0.15, 0.45))              # gold freckles
    return c * (1 + 0.08 * fbm(P * 40, 14, 3))[:, None]


def paint_hull(g):
    P, N, u = g.rest, g.normals(), g.rest[:, 1] + U0
    z = P[:, 2]
    t = w.countershade(P, N, BODY, -0.38, 0.55, 0.22)
    c = skin_colour(g, t)
    hole, rim = gill_hole(P, u)
    c = over(c, '#120c06', smooth(hole, 0.15, 0.6))
    c = over(c, '#e0bc55', rim * 0.45)
    c = over(c, '#5a4410', throat_folds(P, u) * 0.6 + neck_folds(P, u) * 0.45)
    p, _ = BODY.side(*EYE)
    d = np.linalg.norm((np.abs(P[:, 0:1]) * (1, 0, 0) + P * (0, 1, 1)) - p, axis=1)
    c = over(c, '#2a2208', smooth(-d, -0.022, -0.016) * 0.85)
    loop = MOUTH['loop']
    near = np.flatnonzero((u < MOUTH['corner'] + 0.03) & (z < 0.04))
    dl = np.full(len(P), 1.0)
    dl[near] = np.min(np.linalg.norm(g.v[near][:, None] - loop[None, ::2], axis=2), 1)
    c = over(c, '#f0dfae', np.exp(-((dl - 0.009) / 0.006) ** 2) * 0.6)                  # pale lips
    pore = smooth(np.cos(u * 2 * math.pi / 0.017), 0.6, 0.95) * np.exp(-((dl - 0.014) / 0.0028) ** 2) * (u < 0.15)
    c = over(c, '#241a06', pore)                                                        # the row of pores along the jaws
    c = over(c, '#4a2c14', np.exp(-(dl / 0.0032) ** 2) * 0.8)
    return w.paint(g, c, 0.26 + 0.10 * t + 0.2 * hole, 1.0)


def paint_fin(g, name):
    P, N = g.rest, g.normals()
    hull = w.countershade(P, N, BODY, -0.38, 0.55, 0.22)
    c = skin_colour(g, hull)
    own = skin_colour(g, np.full(len(P), 0.82 if name == 'Dorsal' else 0.55))
    c = c + (own - c) * smooth(g.h, 0.05, 0.4)[:, None]
    edge = g.h + 0.08 * noise(P * 45, 8)
    c = over(c, '#1f1c06', smooth(edge, 0.50, 0.72) * 0.7)
    c = over(c, '#dcb845', smooth(edge, 0.84, 0.95) * 0.75)                               # the thin lime-gold hem that draws the ribbon
    ray = 0.5 + 0.5 * np.sin((g.a - 0.6 * g.b) * 150)
    c = c * (1 - 0.14 * ray * smooth(g.h, 0.1, 0.4))[:, None]
    return w.paint(g, c, 0.32, 0.5)


def paint_mouth(g):
    u = g.rest[:, 1] + U0
    k = smooth(u, 0.02, MOUTH['corner'] + 0.04)
    c = ramp(k + 0.10 * noise(g.rest * 60, 5), (0.0, '#f4e3c4'), (0.45, '#efd2ae'), (0.72, '#c58a6c'), (1.0, '#3a170f'))
    fold = 0.5 + 0.5 * np.sin(g.rest[:, 0] * 520)
    return w.paint(g, c * (1 - 0.10 * fold * smooth(k, 0.3, 0.8))[:, None], 0.30, 0.3)


def nostril(fine):
    """The two tube nostrils at the tip of the snout (the left one; mirror() it)."""
    p, n = BODY.side(0.024, 0.014)
    a = n * 0.55 + (0, -0.75, 0.38)
    a /= np.linalg.norm(a)
    x = np.cross(a, (0, 0, 1))
    x /= np.linalg.norm(x)
    y = np.cross(x, a)
    m = 10 if fine else 4
    ang = np.arange(m) * 2 * math.pi / m
    #       along,  radius  (out, over the rim and down into the tube)
    prof = [(-0.006, 0.0058), (0.004, 0.0040), (0.009, 0.0037), (0.011, 0.0030), (0.009, 0.0017), (0.003, 0.0004)] if fine else [(-0.006, 0.0058), (0.011, 0.0034), (0.007, 0.0003)]
    v = np.concatenate([p + a * t + r * (np.cos(ang)[:, None] * x + np.sin(ang)[:, None] * y) for t, r in prof])
    f = []
    for i in range(len(prof) - 1):
        for j in range(m):
            q = [i * m + j, i * m + (j + 1) % m, (i + 1) * m + (j + 1) % m, (i + 1) * m + j]
            f.append(q)
    f = np.array(f)
    g = Geo(v, f, None, dens=1.5)
    mid = p + a * 0.004
    q = g.v[g.f[:m]]
    if (np.cross(q[:, 1] - q[:, 0], q[:, 3] - q[:, 0]) * (q.mean(1) - mid)).sum() < 0:
        w.flip(g)
    g.rest, g.jaw = g.v.copy(), np.zeros(len(v))
    if fine:
        k = np.repeat(np.arange(len(prof)), m)
        w.paint(g, ramp(k / 5.0, (0.0, '#80601a'), (0.45, '#b89030'), (0.62, '#ecd084'), (0.8, '#3a2208'), (1.0, '#140a02')), 0.3, 0.3)
    return g


# ---------- poses: absolute heading (yaw), elevation (pitch, + dips) and roll of every spine bone, s = metres from the tail ----------

ENDS = [U0] + [e for _, e in SPINE]
MID = np.array([U0 - (a + b) / 2 for a, b in zip(ENDS, ENDS[1:])])
LEN = np.array([a - b for a, b in zip(ENDS, ENDS[1:])])
LAMBDA = 1.30


def clearance(P):
    """Smallest distance between two parts of the centre line that are over 0.45 m apart along the body."""
    d = LEN * np.stack([np.cos(P[1]) * np.cos(P[0]), np.cos(P[1]) * np.sin(P[0]), -np.sin(P[1])])
    q = (np.cumsum(d, 1) - d / 2).T
    far = np.abs(MID[:, None] - MID[None]) > 0.45
    return float(np.linalg.norm(q[:, None] - q[None], axis=2)[far].min())


def posture(amp, phase, rise, head=0.0):
    env = smooth(MID, 0.0, 0.35) * (1 - 0.8 * smooth(MID, 1.62, 2.02))
    yaw = amp * env * np.sin(2 * math.pi * MID / LAMBDA + phase) + head * smooth(MID, 1.7, 2.1)
    pitch = -rise * np.exp(-((MID - 1.55) / 0.27) ** 2) + 0.14 * rise * smooth(MID, 1.9, 2.1)
    return np.stack([yaw, pitch, 0 * MID])


def reach(P):
    """(forward, sideways) of the snout."""
    f = LEN * np.cos(P[1])
    return float((f * np.cos(P[0])).sum()), float((f * np.sin(P[0])).sum())


def coil(target, rise):
    """(amplitude, phase) that put the snout `target` metres ahead of the tail and near the middle line."""
    best = None
    for phase in np.linspace(0, 2 * math.pi, 73):
        lo, hi = 0.0, 2.3
        for _ in range(30):
            a = (lo + hi) / 2
            lo, hi = (a, hi) if reach(posture(a, phase, rise))[0] > target else (lo, a)
        fwd, side = reach(posture(a, phase, rise))
        score = abs(fwd - target) * 4 + abs(side) + a * 0.12 + 12 * max(0.0, 0.24 - clearance(posture(a, phase, rise)))
        if best is None or score < best[0]:
            best = (score, a, phase)
    return best[1], best[2]


def clips(rig):
    names = [n for n, _ in SPINE]
    rest_a, rest_p = coil(REST, 0.75)
    coil_a, coil_p = coil(COIL, 0.95)
    coil_p = rest_p + (coil_p - rest_p + math.pi) % (2 * math.pi) - math.pi
    bite_a, _ = coil(SNOUT, 0.15)
    rest = posture(rest_a, rest_p, 0.75)
    tense = posture(coil_a, coil_p, 0.95)
    strike = posture(bite_a, rest_p, 0.15)
    w.log(f'moray snout: rest {reach(rest)}, telegraph {reach(tense)}, bite {reach(strike)}; amp {rest_a:.2f} {coil_a:.2f} {bite_a:.2f}; clearance {clearance(rest):.2f} {clearance(tense):.2f}')

    def bones(P, jaw, at=(0, 0, 0)):
        out, prev = {}, Matrix.Identity(3)
        for i, n in enumerate(names):
            y, p, r = P[:, i]
            A = Matrix.Rotation(y, 3, 'Z') @ Matrix.Rotation(p, 3, 'X') @ Matrix.Rotation(r, 3, 'Y')
            e = (prev.inverted() @ A).to_euler('YXZ')
            out[n], prev = (e.z, e.x, e.y), A
        out['Jaw'], out['at'] = (0, jaw, 0), at
        return out

    def idle(t):
        a = 2 * math.pi * t
        P = posture(rest_a * (1 + 0.05 * math.sin(a)), rest_p + 0.34 * math.sin(a), 0.75 + 0.08 * math.sin(a + 1.3), 0.22 * math.sin(a + 0.9))
        P[0] += 0.07 * smooth(MID, 0.2, 1.0) * np.sin(2 * a - MID * 4)
        return bones(P, 0.08 + 0.20 * (0.5 - 0.5 * math.cos(3 * a)))
    rig.key('idle', 5.0, idle, loop=True)

    def attack(t):
        k = knots(t, [(0, 0), (TELL * 0.75, 1), (TELL, 1), (BITE, 1), (BITE + 0.12, 0), (1, 0)])  # ends in the rest pose
        g = knots(t, [(0, 0), (TELL, 0), (TELL + (BITE - TELL) * 0.45, 0.45), (BITE - 0.03, 1), (BITE + 0.07, 1), (1, 0)])
        P = rest + (tense - rest) * k * (1 - min(g * 2.5, 1))
        if g > 0:
            P = P + (strike - P) * g
        P[0] += 0.05 * k * (1 - g) * np.sin(t * 40) * smooth(MID, 1.6, 2.1)             # it trembles while it gapes
        sh = math.sin((t - BITE) * 2 * math.pi * 7) * knots(t, [(0, 0), (BITE, 0), (BITE + 0.05, 1), (BITE + 0.2, 0), (1, 0)])
        P[0] += 0.3 * sh * smooth(MID, 1.6, 2.0)
        P[2] += 0.45 * sh * smooth(MID, 1.6, 2.0)
        jaw = knots(t, [(0, 0.1), (TELL * 0.5, 0.55), (TELL + (BITE - TELL) * 0.6, 0.62), (BITE - 0.03, 0.5), (BITE, 0.02), (0.88, 0.05), (1, 0.1)])
        return bones(P, jaw)
    rig.key('attack', 4 / 3, attack)

    def hit(t):
        i = knots(t, [(0, 0), (0.22, 1), (1, 0)])
        P = rest + (tense - rest) * i * 0.8
        P[0] += 0.5 * i * smooth(MID, 1.2, 2.0)
        P[2] += 0.45 * i * smooth(MID, 1.4, 2.0)
        return bones(P, 0.08 + 0.35 * i)
    rig.key('hit', 0.45, hit)

    def die(t):
        i = knots(t, [(0, 0), (0.12, 1), (0.45, 0.35), (1, 0)])
        limp = float(smooth(np.array(t), 0.25, 0.95))
        slack = posture(0.75, rest_p + 1.1, -0.0)
        P = rest + (slack - rest) * limp
        P[0] += 0.55 * i * np.sin(t * 26 - MID * 4) * smooth(MID, 0.3, 1.2)
        P[1] += 0.20 * limp * smooth(MID, 0.9, 1.3) * smooth(MID, 1.8, 1.5)              # the front sags
        P[2] += 1.55 * limp * smooth(MID, 0.2, 2.1)                                      # and rolls onto its side
        return bones(P, 0.08 + 0.3 * i + 0.3 * limp)
    rig.key('death', 2.4, die)
    return {'crouch': TELL, 'land': BITE, 'travel': 0.0, 'peak': 0.0}


def moray():
    global BODY
    BODY = w.Body(KEYS, U0)
    ch = ((0, 1.7), (0.40, 1.0))
    lo = [w.skin(BODY, 84, 28, dens=lambda u: 1 + 1.4 * smooth(u, 0.45, 0.25), charts=ch)]
    lo.append(w.mouth(lo[0], BODY, dict(MOUTH)))
    hi = [w.skin(BODY, 560, 220, relief, dens=lambda u: 1 + 2.0 * smooth(u, 0.55, 0.35), charts=ch)]
    hi.append(w.mouth(hi[0], BODY, MOUTH, fine=True))
    paint_hull(hi[0])
    paint_mouth(hi[1])
    top, bottom = float(BODY.at(0.34)[0, 0]), float(BODY.at(1.12)[0, 1])
    fins = {
        'Dorsal': dict(rows=[(0, 0, 1.835), (.022, .17, 1.850), (.032, .34, 1.852), (.060, .66, 1.835)], at=(0, 0.34, top),  # low over the neck bend, or it pinches
                       follow=lambda a: BODY.at(0.34 + a)[:, 0] - top - 0.006, low=(2, 74)),
        'Anal': dict(rows=[(0, 0, 1.055), (.018, .030, 1.068), (.034, .10, 1.068), (.046, .24, 1.052)], at=(0, 1.12, bottom), span=(0, 0, -1),
                     follow=lambda a: bottom - BODY.at(1.12 + a)[:, 1] - 0.006, low=(2, 40)),
    }
    for fine, out in ((False, lo), (True, hi)):
        rows = [(True, 12, (0.0060, 0.0140), 0.007, 0.6, 0.80, 3), (False, 11, (0.0055, 0.0125), 0.008, 0.6, 0.76, 4),
                (True, 4, (0.0065, 0.0250), 0.006, 0.45, 0.30, 5), (False, 4, (0.0060, 0.0200), 0.008, 0.55, 0.34, 6)]
        for up, n, size, inset, rake, reach_, seed in rows:
            t = w.teeth(BODY, MOUTH, n, size, up, fine, inset=inset, rake=rake, reach=reach_, seed=seed)
            if fine:
                w.paint(t, ramp(t.tip, (0, '#b9885a'), (0.25, '#ecdcae'), (0.8, '#fdf7e2')), 0.3, 0.0)
            out.append(t)
        e = w.eye(BODY, *EYE, 0.0150, 0.40, fine, look=0.45)
        nz = nostril(fine)
        for g in (e, w.mirror(e)):
            if fine:
                w.iris(g, pupil=(0.24, 0.26), size=1.15, colour=('#ffc53c', '#e0781a'))
            out.append(g)
        out += [nz, w.mirror(nz)]
        for name, spec in fins.items():
            f = w.fin(BODY, name, fine=fine, relief=w.rays(150, 0.6, 0.0004), thick=(0.013, 0.0025), fillet=0.012, res=0.0042, bones=lambda h, a, b: {}, **spec)
            if fine:
                paint_fin(f, name)
            out.append(f)
    w.hide(grain=0.0008, streak=(55, 16, 55))
    spine = w.chain(BODY, SPINE, [])
    y = lambda u: u - U0
    rig = w.Rig('moray', BODY, spine, {'Jaw': ((0, y(0.21), -0.020), (0, y(0.02), -0.012), 'Head')})
    w.forge('moray', hi, lo, rig, clips, stride={'walk': 0.5, 'run': 1.0}, meta_bones={'root': 'Root', 'head': 'Head', 'neck': 'Neck', 'spine': ['Root', 'Body1'], 'jaw': 'Jaw'},
            hinge=MOUTH['hinge'], tris=9000, lod=2400, cage=0.006, depth=0.014, cap_kb=1100, open_=0.6,
            source='Modelled, painted, rigged and animated in code for Tideborn (tools/forge/moray.py)')


# The sheet frames the straight bind pose; a coiled eel needs its own box.
PAGE = (w.PAGE.replace('S = bb.getSize(new T.Vector3()), CZ = (bb.min.z + bb.max.z) / 2', 'S = new T.Vector3(0.9, 0.75, 1.6), CZ = 0.66')
        .replace('HZ = bb.max.z', f'HZ = {REST}').replace('f: V.bite, k: 1.3', 'f: V.bite, k: 0.85, tz: 0.95').replace("clip: 'death', f: 1, k: 1.3", "clip: 'death', f: 1, k: 0.85, tz: 0.95").replace('tz: HZ - V.head, d:', 'ty: LIFT + 0.34, tz: HZ - V.head, d:'))
assert PAGE.count('CZ = 0.66') == 1 and f'HZ = {REST}' in PAGE

BODY = None
ASSETS = {'moray': moray}
if __name__ == '__main__':
    pick, sheet_only = s.only(ASSETS)
    for i in pick:
        if not sheet_only:
            s.reset()
            ASSETS[i]()
        w.sheet(i, TELL, BITE, swim='idle', head=0.14, page=PAGE)
