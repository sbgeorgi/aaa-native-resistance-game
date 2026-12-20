"""Troop kit forge (0.18): the Spanish 1490s-1520s kit the bestiary troops carry. Not a creature: no skin, vertex colour, one material.

  blender -b --factory-startup --python-exit-code 1 --python tools/forge/troop-kit.py -- [--only troop-kit] [--sheet <png>] [--no-pack]
(without --python-exit-code Blender exits 0 after a Python error: the guard's FileExistsError only shows in the log)

Writes public/models/troop-kit.glb and troop-kit-lod.glb (Meshopt via tools/pack-creatures.mjs) and
assets/creature-source/troop-kit.meta.json. Refuses to overwrite them without --only troop-kit (SPEC 4 forge rules).
Shapes ported by hand from pass X tools/forge-invader-kit.py (read, never run), the pavise from pass Y's idea.

Authoring frame = the game's (glTF): metres, +Y up, the soldier faces -Z. Every piece is one top-level node named after its
KitPiece with one child mesh (Meshopt quantization puts its transform on the child, so the game may set the node's own TRS).
Grip or hook at the origin, the long axis away from it along -Z, as foe-arms.glb. `mount` in the meta is the pose the review
sheet uses on the 0.17 expedition soldier (node, position, three.js XYZ Euler in radians), a starting point for actors.ts.
"""
import json
import math
import os
import random
import sys
import tempfile

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lib  # noqa: E402  (tools/forge/lib.py, T1-base)

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
ONLY = ARGS[ARGS.index('--only') + 1] if '--only' in ARGS else None
SHEET = ARGS[ARGS.index('--sheet') + 1] if '--sheet' in ARGS else None
if ONLY not in (None, 'troop-kit'):
    raise SystemExit(f'--only takes troop-kit, got {ONLY}')
OUT = [lib.ROOT + '/public/models/troop-kit.glb', lib.ROOT + '/public/models/troop-kit-lod.glb']
META = lib.SOURCE + '/troop-kit.meta.json'
CAP_EACH, CAP_PAVISE, CAP_TOTAL = 1500, 600, (8000, 3000)


def hexc(h):  # sRGB hex -> linear
    h = h.lstrip('#')
    return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]) ** 2.2


STEEL, DARK, IRON, BRASS = hexc('#c4c8cc'), hexc('#8d9299'), hexc('#55595f'), hexc('#c79b45')
LEATHER, TAN, WOOD, WOODL = hexc('#3f2716'), hexc('#8a5c34'), hexc('#5e3d22'), hexc('#8c6a44')
RED, CREAM, HORN, ROPE = hexc('#8c1d18'), hexc('#d9cfb6'), hexc('#d8ceb4'), hexc('#a89268')
MATCH, EMBER, SMOKE, BLACK = hexc('#9a8a66'), hexc('#ff5a14'), hexc('#b9b2a6'), hexc('#141414')
GOURD, OCHRE, HIDE, HEAD = hexc('#b08a4e'), hexc('#c99a3a'), hexc('#6b4a2e'), hexc('#e3d8bd')


# ---------- primitives (game space; each returns verts, faces) ----------

def V(*a):
    return np.array(a, dtype=float)


def rx(deg):
    a = math.radians(deg)
    return np.array([[1, 0, 0], [0, math.cos(a), -math.sin(a)], [0, math.sin(a), math.cos(a)]])


def ry(deg):
    a = math.radians(deg)
    return np.array([[math.cos(a), 0, math.sin(a)], [0, 1, 0], [-math.sin(a), 0, math.cos(a)]])


def rz(deg):
    a = math.radians(deg)
    return np.array([[math.cos(a), -math.sin(a), 0], [math.sin(a), math.cos(a), 0], [0, 0, 1]])


def xf(vf, R=None, t=(0, 0, 0)):
    v, f = vf
    v = np.asarray(v, float)
    if R is not None:
        v = v @ np.asarray(R).T
    return v + V(*t), f


def tube(pts, rad, seg=8, caps=True, flat=1.0, start=None):
    pts = np.array(pts, float)
    n = len(pts)
    rad = np.full(n, rad, float) if np.isscalar(rad) else np.array(rad, float)
    t0 = pts[1] - pts[0]
    t0 /= np.linalg.norm(t0)
    up = np.array(start, float) if start is not None else (V(0, 1, 0) if abs(t0[1]) < .9 else V(1, 0, 0))
    nrm = np.cross(t0, up)
    nrm /= np.linalg.norm(nrm)
    vs, fs = [], []
    for i in range(n):
        t = pts[min(i + 1, n - 1)] - pts[max(i - 1, 0)]
        t /= np.linalg.norm(t) + 1e-12
        nrm = nrm - t * (nrm @ t)
        nrm /= np.linalg.norm(nrm) + 1e-12
        b = np.cross(t, nrm)
        for k in range(seg):
            a = 2 * math.pi * k / seg
            vs.append(pts[i] + (math.cos(a) * nrm * flat + math.sin(a) * b) * rad[i])
    for i in range(n - 1):
        for k in range(seg):
            a, b_ = i * seg + k, i * seg + (k + 1) % seg
            fs.append([a, b_, b_ + seg, a + seg])
    if caps:
        for i in (0, n - 1):
            if rad[i] > 1e-4:
                fs.append([i * seg + k for k in range(seg)][::(-1 if i == 0 else 1)])
    return np.array(vs), fs


def lathe(prof, seg=24):
    """Surface of revolution about +Y from (radius, y) pairs."""
    vs, fs = [], []
    for r, y in prof:
        for k in range(seg):
            a = 2 * math.pi * k / seg
            vs.append([math.cos(a) * r, y, math.sin(a) * r])
    for i in range(len(prof) - 1):
        for k in range(seg):
            a, b = i * seg + k, i * seg + (k + 1) % seg
            fs.append([a, b, b + seg, a + seg])
    return np.array(vs), fs


def ball(c, r, nu=8, nv=5):
    r = V(*r) if hasattr(r, '__len__') else V(r, r, r)
    v, f = lathe([(max(math.sin(math.pi * i / nv), 1e-4), -math.cos(math.pi * i / nv)) for i in range(nv + 1)], nu)
    return v * r + V(*c), f


def loft(rings, caps=True):
    rings = [np.asarray(r, float) for r in rings]
    seg = len(rings[0])
    v = np.concatenate(rings)
    f = [[i * seg + k, i * seg + (k + 1) % seg, (i + 1) * seg + (k + 1) % seg, (i + 1) * seg + k] for i in range(len(rings) - 1) for k in range(seg)]
    if caps:
        f.append(list(range(seg))[::-1])
        f.append([(len(rings) - 1) * seg + k for k in range(seg)])
    return v, f


def box(c, s, R=None):
    v = np.array([[x, y, z] for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)], float) * V(*s) / 2
    if R is not None:
        v = v @ np.asarray(R).T
    quads = [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]
    return np.concatenate([v[q] for q in quads]) + V(*c), [[i * 4 + k for k in range(4)] for i in range(6)]


def bez(a, c, b, n=6):
    a, c, b = V(*a), V(*c), V(*b)
    return [a * (1 - t) ** 2 + c * 2 * t * (1 - t) + b * t * t for t in np.linspace(0, 1, n)]


def fang(base, tip, r, bend=(0, 0, 0), seg=6, n=4):
    base, tip = V(*base), V(*tip)
    return tube(bez(base, (base + tip) / 2 + V(*bend), tip, n), [r * (1 - i / (n - 1)) ** .8 + 2e-4 for i in range(n)], seg, caps=False)


def ring(c, r, axis, n=10, tr=.004, seg=4):
    """Closed torus-like ring of n points about `axis` ('x' | 'y' | 'z')."""
    pts = []
    for k in range(n + 1):
        a = 2 * math.pi * k / n
        u, w = math.cos(a) * r, math.sin(a) * r
        pts.append(V(*c) + ({'x': V(0, u, w), 'y': V(u, 0, w), 'z': V(u, w, 0)}[axis]))
    return tube(pts, tr, seg, caps=False)


class Geo:
    def __init__(s):
        s.v, s.f, s.c, s.fc = [], [], [], []

    def add(s, vf, col, face_col=None):
        """col: one colour or one per vertex; face_col: optional one per face (crisp paint borders)."""
        v, f = vf
        v = np.asarray(v, float)
        col = np.asarray(col, float)
        if col.ndim == 1:
            col = np.tile(col, (len(v), 1))
        o = len(s.v)
        s.v += v.tolist()
        s.c += col.tolist()
        s.f += [[int(i) + o for i in fa] for fa in f]
        s.fc += list(face_col) if face_col is not None else [None] * len(f)

    def tris(s):
        return sum(len(f) - 2 for f in s.f)


# ---------- pieces (L = 0 full, 1 LOD) ----------

def crossbow(L):
    """Spanish ballesta de acero c. 1500: steel prod, stirrup, horn nut, long tickler, bolt in the groove, goat's-foot lever (gafa) on the right."""
    g, q = Geo(), (lambda a, b: a if L == 0 else b)
    rings = [[(-w, h, z), (w, h, z), (w, -h - d, z), (-w, -h - d, z)]
             for z, h, w, d in ((.34, .022, .016, .022), (.2, .024, .018, .01), (0, .022, .019, 0), (-.3, .024, .02, 0), (-.42, .022, .019, 0))]
    g.add(loft(rings), WOOD, [WOOD] * 18)
    xs = np.linspace(-.37, .37, q(13, 7))
    prod = [(x, .012, -.4 + .13 * (abs(x) / .37) ** 1.7) for x in xs]
    g.add(tube(prod, [.006 + .009 * (1 - abs(p[0]) / .37) for p in prod], q(8, 5), flat=.45), DARK)
    g.add(tube([prod[0], (0, .03, -.05), prod[-1]], .0022, q(4, 3), caps=False), CREAM * .8)  # spanned string
    g.add(tube([(0, .034, -.05), (0, .034, -.4)], .0045, q(5, 4)), WOODL)  # bolt
    g.add(fang((0, .034, -.4), (0, .034, -.47), .009, seg=4, n=3), IRON)
    g.add(tube([(-.021, .022, -.05), (.021, .022, -.05)], .013, q(8, 5)), HORN)  # nut
    g.add(tube([(.055 * math.cos(a), 0, -.42 - .09 * math.sin(a)) for a in np.linspace(0, math.pi, q(9, 5))], .0055, q(6, 4), caps=False), IRON)  # stirrup
    g.add(tube([(0, -.022, -.02), (0, -.05, .1), (0, -.045, .24)], .004, q(5, 4)), IRON)  # tickler (trigger bar)
    # goat's-foot lever (gafa) clipped along the right of the tiller: bar, pivot lugs, the forked claws that catch the string
    gx = .034
    g.add(tube([(gx, -.004, .27), (gx, -.004, -.07)], .0075, q(6, 4)), IRON)
    g.add(ball((gx, -.004, .275), .013, q(6, 4), q(4, 3)), IRON)
    for sy in (-1, 1):
        claw = bez((gx, -.004, -.07), (gx + .006, -.004 + sy * .03, -.11), (gx, -.004 + sy * .035, -.155), q(5, 3))
        g.add(tube(claw, .0055, q(5, 4), caps=False), IRON)
        g.add(fang(claw[-1], (gx, -.004 + sy * .02, -.17), .0055, seg=q(5, 4), n=3), IRON)
    if L == 0:
        for sx in (-1, 1):  # bridle lashing the prod
            g.add(tube([(sx * .022, -.02, -.4), (sx * .022, .03, -.4)], .005, 5), TAN)
        for a in (40, -40):  # bolt fletching
            g.add(box((0, .038, -.085), (.002, .022, .05), rz(a)), RED)
    return g


def arquebus(L):
    """Espingarda c. 1500: straight stock, octagonal barrel, serpentine matchlock with a smouldering match."""
    g, q = Geo(), (lambda a, b: a if L == 0 else b)
    secs = [(.36, .044, -.03, .02), (.3, .04, -.024, .02), (.16, .03, -.01, .019), (.05, .026, -.002, .019), (-.1, .024, 0, .019),
            (-.5, .02, 0, .017), (-.62, .016, .002, .015)]
    if L:
        secs = secs[:1] + secs[2:4] + secs[5:]
    rings = [[(-w, yo + h * .6, z), (-w * .6, yo + h, z), (w * .6, yo + h, z), (w, yo + h * .6, z), (w, yo - h * .6, z), (w * .5, yo - h, z),
              (-w * .5, yo - h, z), (-w, yo - h * .6, z)] for z, h, yo, w in secs]
    g.add(loft(rings), WOOD * 1.1)
    g.add(tube([(0, .028, .06), (0, .026, -.4), (0, .024, -.98)], [.02, .017, .0135], 8), IRON)  # octagonal barrel
    g.add(tube([(0, .024, -.94), (0, .024, -.991)], .0085, q(8, 6)), BLACK)  # bore
    if L == 0:
        for z in (-.15, -.38, -.58):  # barrel bands
            g.add(tube([(0, .018, z), (0, .018, z - .02)], .0235, 8, caps=False), IRON * 1.3)
        g.add(tube([(0, -.006, -.12), (0, -.006, -.66)], .0045, 5), hexc('#3a2616'))  # scouring stick
        g.add(box((0, .05, -.93), (.003, .014, .008)), IRON)  # fore sight
    g.add(box((.021, .024, 0), (.006, .034, .11)), IRON * 1.4)  # lock plate
    g.add(box((.03, .042, -.05), (.016, .006, .03)), IRON)  # pan
    serp = bez((.026, .0, .05), (.034, .11, .03), (.03, .066, -.035), q(8, 5))  # S-lever pivoted on the plate, jaws over the pan
    g.add(tube(serp, .0045, q(6, 4)), IRON * 1.5)
    tip = serp[-1] + V(0, .002, -.006)
    match = bez(tip, (.07, -.02, .02), (.025, -.04, .14), q(9, 5)) + bez((.025, -.04, .14), (-.04, -.035, .17), (-.025, .01, .12), q(6, 3))[1:]
    g.add(tube(match, .0035, q(5, 4), caps=False), MATCH)  # slow match looped round the wrist
    g.add(ball(tip, .006, q(6, 4), q(4, 3)), EMBER)  # its coal
    if L == 0:
        wisp = [tip + V(.004 * math.sin(k * 1.7), .012 + k * .022, .006 * math.cos(k * 1.3) + k * .004) for k in range(6)]
        g.add(tube(wisp, [.003, .005, .007, .008, .007, .003], 4, caps=False), SMOKE)
    g.add(tube(bez((0, -.03, .02), (0, -.07, .06), (0, -.035, .13), q(7, 4)), .0035, q(5, 4)), IRON)  # trigger lever
    return g


def rodela(L):
    """Rodela 0.55 m: round convex steel buckler, centre boss, rivet ring, rolled edge; grip bar at the origin behind it."""
    g, q = Geo(), (lambda a, b: a if L == 0 else b)
    prof = [(.001, .088), (.018, .085), (.034, .077), (.048, .064), (.056, .052), (.062, .048), (.1, .043), (.16, .034), (.22, .023),
            (.255, .013), (.272, .005), (.276, -.003), (.27, -.008), (.24, -.004), (.001, -.004)]
    if L:
        prof = prof[:1] + prof[2::2] + prof[-1:]
    v, f = lathe(prof, q(28, 14))
    r = np.hypot(v[:, 0], v[:, 2])
    col = STEEL * (.62 + .3 * np.cos(r * 70) ** 2)[:, None]
    col[v[:, 1] < -.0035] = STEEL * .45  # the back, darker
    g.add(xf((v, f), rx(-90), (0, 0, -.035)), col)  # lathe +Y -> -Z
    g.add(fang((0, 0, -.123), (0, 0, -.16), .014, seg=q(6, 4), n=3), STEEL)  # short point on the boss
    if L == 0:
        for k in range(12):
            a = 2 * math.pi * k / 12
            g.add(ball((math.cos(a) * .24, math.sin(a) * .24, -.035 - .017), .0075, 5, 3), BRASS)
    g.add(tube([(-.06, 0, -.03), (-.055, 0, -.0), (.055, 0, -.0), (.06, 0, -.03)], .011, q(6, 4)), LEATHER)  # hand grip
    g.add(tube([(-.075, .1, -.03), (-.07, .1, -.012), (.07, .1, -.012), (.075, .1, -.03)], .008, q(5, 4), flat=.4), LEATHER)  # arm strap
    return g


def blade(z0, z1, w0, w1, th, tip=.06, n=6):
    rings = []
    for i in range(n + 1):
        u = i / n
        z, w = z0 + (z1 - z0) * u, w0 + (w1 - w0) * u
        rings.append([(0, w, z), (th, 0, z), (0, -w, z), (-th, 0, z)])
    rings.append([(0, .001, z1 - tip), (.0004, 0, z1 - tip), (0, -.001, z1 - tip), (-.0004, 0, z1 - tip)])
    return loft(rings, caps=False)


def montante(L):
    """Montante 1.7 m: two-hand sword, straight cross with side rings, parrying lugs over a leathered ricasso, long grip."""
    g, q = Geo(), (lambda a, b: a if L == 0 else b)
    v, f = blade(-.1, -1.2, .03, .02, .006, tip=.1, n=q(10, 4))
    col = np.where((np.abs(v[:, 0]) > 1e-4)[:, None], STEEL * .82, STEEL)  # flats darker than the edges: a ground bevel
    g.add((v, f), col)
    g.add(tube([(0, 0, -.1), (0, 0, 0)], [.016, .018], q(8, 5), flat=.6), LEATHER * .8)  # leathered ricasso
    for sy in (-1, 1):
        g.add(fang((0, sy * .02, -.11), (0, sy * .075, -.14), .011, (0, 0, .01), seg=q(6, 4), n=3), DARK)  # parrying lugs
    g.add(tube([(0, -.2, .012), (0, -.1, 0), (0, .1, 0), (0, .2, .012)], [.008, .011, .011, .008], q(8, 5)), DARK)  # cross
    if L == 0:
        for sx in (-1, 1):  # side rings
            g.add(ring((sx * .006, 0, -.03), .032, 'x', 10, .0045, 4), DARK)
        for sy in (-1, 1):
            g.add(ball((0, sy * .205, .014), .013, 6, 4), DARK)
    g.add(tube([(0, 0, .012), (0, 0, .16), (0, 0, .34)], [.017, .019, .014], q(10, 6)), LEATHER)  # grip
    g.add(ball((0, 0, .365), (.026, .026, .034), q(10, 6), q(6, 4)), DARK)  # pommel
    return g


def drum(L):
    """Atambor: rope-tensioned side drum (0.45 m across, 0.41 deep), painted shell, calfskin heads, two sticks; hook at the origin, heads facing +-X."""
    g, q = Geo(), (lambda a, b: a if L == 0 else b)
    c = V(0, 0, -.23)
    prof = [(.001, .205), (.2, .205), (.224, .2), (.224, .165), (.214, .16), (.214, -.16), (.224, -.165), (.224, -.2), (.2, -.205), (.001, -.205)]
    seg = q(20, 12)
    v, f = lathe(prof, seg)
    a = np.arctan2(v[:, 2], v[:, 0])
    head = (np.abs(v[:, 1]) > .2) & (np.hypot(v[:, 0], v[:, 2]) < .21)
    hoop = (np.abs(v[:, 1]) >= .16) & ~head
    fcol = []
    for fa in f:  # per face: heads, hoops, and the shell painted in diagonal red and ochre bands
        if all(head[i] for i in fa):
            fcol.append(HEAD)
        elif any(hoop[i] for i in fa) or any(head[i] for i in fa):
            fcol.append(RED * .55)
        else:
            m = np.mean(v[fa], 0)
            fcol.append(RED if math.sin(math.atan2(m[2], m[0]) * 3 + m[1] * 12) > 0 else OCHRE)
    g.add(xf((v, f), rz(90), c), RED, fcol)  # axis Y -> X
    n = q(16, 10)
    zig = [c + V(.185 if k % 2 else -.185, .227 * math.cos(2 * math.pi * k / n), .227 * math.sin(2 * math.pi * k / n)) for k in range(n + 1)]
    g.add(tube(zig, .0045, q(4, 3), caps=False), ROPE)  # tension rope
    if L == 0:
        for k in range(0, n, 2):  # leather tugs on the rope
            m = (zig[k] + zig[k + 1]) / 2
            g.add(box(m + V(0, 0, 0), (.03, .018, .018), rx(math.degrees(2 * math.pi * (k + .5) / n))), LEATHER)
        for sy in (-1, 1):  # sticks tucked under the rope on the outer face
            g.add(tube([c + V(-.12, sy * .03, -.2), c + V(.16, sy * .03, -.215)], [.007, .005], 5), WOODL)
            g.add(ball(c + V(.165, sy * .03, -.216), .009, 5, 3), WOODL)
    g.add(ring((0, 0, .002), .014, 'x', q(8, 6), .0035, 4), IRON)  # sling hook
    g.add(tube([(0, 0, -.012), (0, 0, .0)], .006, 4), IRON)
    return g


def quiver(L):
    """Bolt quiver for the belt, hide-covered, flared at the foot; bolts carried heads up; belt hook at the origin, body along -Z."""
    g, q = Geo(), (lambda a, b: a if L == 0 else b)
    rnd = random.Random(7)
    k = q(10, 6)
    secs = [(.02, .05, .036), (-.12, .054, .04), (-.28, .062, .046), (-.38, .064, .048), (-.41, .045, .034)]
    rings = [[(math.cos(2 * math.pi * i / k) * w, math.sin(2 * math.pi * i / k) * d + .045, z) for i in range(k)] for z, w, d in secs]
    v, f = loft(rings)
    g.add((v, f), np.array([HIDE * rnd.uniform(.8, 1.2) for _ in v]))
    g.add(ring((0, .045, .015), .052, 'z', k, .006, 4), IRON * 1.3)  # mouth band
    g.add(tube([(0, .004, -.04), (0, -.004, .006), (0, .006, .02)], .006, 4), LEATHER)  # belt hook strap
    for i in range(q(7, 4)):
        a = 2 * math.pi * i / q(7, 4) + .3
        b = V(math.cos(a) * .028, .045 + math.sin(a) * .02, .02)
        g.add(tube([b - V(0, 0, .04), b + V(0, 0, .03)], .005, 4, caps=False), WOODL)
        g.add(fang(b + V(0, 0, .03), b + V(0, 0, .08), .0085, seg=4, n=3), IRON)  # square bodkin heads
    return g


def flask(L):
    """Solid gourd powder flask with wooden stopper and carrying cord; cord loop at the origin, body along -Z."""
    g, q = Geo(), (lambda a, b: a if L == 0 else b)
    prof = [(.001, -.245), (.03, -.242), (.058, -.225), (.075, -.195), (.078, -.16), (.065, -.13), (.04, -.105), (.032, -.09), (.04, -.075),
            (.042, -.055), (.03, -.03), (.016, -.012), (.013, -.005)]
    if L:
        prof = prof[::2] + prof[-1:]
    v, f = lathe(prof, q(14, 8))
    rnd = random.Random(3)
    g.add(xf((v, f), rx(90)), np.array([GOURD * rnd.uniform(.85, 1.1) for _ in v]))  # +Y -> +Z: body hangs along -Z
    g.add(tube([(0, 0, -.012), (0, 0, .012)], [.011, .009], q(8, 5)), WOOD)  # stopper
    g.add(ring((0, 0, -.06), .043, 'z', q(10, 6), .003, 4), ROPE)  # cord collar
    g.add(tube([(.04, 0, -.06), (.03, 0, -.01), (.01, 0, .016), (-.01, 0, .016), (-.03, 0, -.01), (-.04, 0, -.06)], .003, 4, caps=False), ROPE)  # loop
    if L == 0:
        g.add(ring((0, 0, -.15), .079, 'z', 12, .003, 4), ROPE)
    return g


def leash(L):
    """Alano leash: leather lead coiled three times and hung from an iron belt ring at the origin; coil in the Y-Z plane."""
    g, q = Geo(), (lambda a, b: a if L == 0 else b)
    n = q(42, 21)
    pts = []
    for i in range(n + 1):
        t = 3 * 2 * math.pi * i / n
        r = .11 * (1 + .06 * math.sin(t * 1.5))
        pts.append((-.018 + .012 * t / (2 * math.pi), math.sin(t) * r, -.14 + math.cos(t) * r))
    g.add(tube(pts, .0075, q(5, 4), caps=False, flat=.6, start=(1, 0, 0)), TAN * .8)
    g.add(tube(bez(pts[-1], (.02, .07, -.33), (.012, .02, -.36), q(5, 3)), .0075, q(5, 4), flat=.6), TAN * .8)  # trailing end
    g.add(ring((.012, .02, -.375), .015, 'x', q(8, 6), .004, 4), IRON)  # swivel ring at the end
    g.add(tube([(-.02, 0, -.034), (.02, 0, -.034)], .016, q(6, 4)), LEATHER)  # binding at the top of the coil
    g.add(ring((0, 0, -.008), .02, 'x', q(10, 6), .0045, 4), IRON)  # belt ring
    return g


def pavise(L):
    """Pavesina: back-slung wooden pavise for a crossbowman, 1.0 x 0.52 m, central ridge, painted face toward -Y,
    carry strap on the back; the origin at the top of the strap, the board hanging along -Z."""
    g = Geo()
    nx, nz = (8, 8) if L == 0 else (4, 4)
    hw = lambda u: .26 - .03 * u  # noqa: E731  half width, top to foot
    xs = np.linspace(-1, 1, nx)
    us = np.linspace(0, 1, nz)
    front, back = [], []
    for u in us:
        for s in xs:
            x = s * hw(u)
            z = .01 + .03 * (1 - s * s) * (u == 0) - u * 1.02
            ridge = .035 if abs(s) < 1.0 / (nx - 1) + 1e-6 else 0
            front.append((x, -.03 - .02 * (1 - s * s) - ridge, z))
            back.append((x, -.006, z))
    v = np.array(front + back)
    o = nx * nz
    idx = lambda i, j: j * nx + i  # noqa: E731
    f, fc = [], []
    for j in range(nz - 1):
        for i in range(nx - 1):
            f.append([idx(i, j), idx(i + 1, j), idx(i + 1, j + 1), idx(i, j + 1)])
            border = i in (0, nx - 2) or j in (0, nz - 2)
            mid = abs((i + .5) / (nx - 1) - .5) < .5 / (nx - 1) + 1e-6
            fc.append(OCHRE if mid and L == 0 else hexc('#3a2616') if border else RED)
            f.append([o + idx(i, j + 1), o + idx(i + 1, j + 1), o + idx(i + 1, j), o + idx(i, j)])
            fc.append(WOOD)
    for j in range(nz - 1):  # left and right edges
        for i in (0, nx - 1):
            f.append([idx(i, j), idx(i, j + 1), o + idx(i, j + 1), o + idx(i, j)])
            fc.append(hexc('#3a2616'))
    for i in range(nx - 1):  # top and foot
        for j in (0, nz - 1):
            f.append([idx(i, j), o + idx(i, j), o + idx(i + 1, j), idx(i + 1, j)])
            fc.append(hexc('#3a2616'))
    g.add((v, f), WOOD, fc)
    g.add(tube([(-.16, .004, -.06), (0, .012, .0), (.16, .004, -.06)], .008, 4, flat=.4), LEATHER)  # carry strap
    if L == 0:
        g.add(tube([(-.18, .004, -.55), (0, .012, -.6), (.18, .004, -.55)], .008, 4, flat=.4), LEATHER)
    return g


# KitPiece order (bestiary.ts), Pavise added (SPEC-AMEND: optional, <= 600 tris)
PIECES = {
    'Crossbow': (crossbow, 'grip on the tiller at the trigger; tip = stirrup', {'node': 'HandR', 'p': [0.01, -0.36, -0.07], 'e': [-0.557, -0.051, 0.397]}),
    'Arquebus': (arquebus, 'grip at the wrist of the stock; tip = muzzle', {'node': 'HandR', 'p': [0.01, -0.36, -0.07], 'e': [-0.557, -0.051, 0.397]}),
    'Rodela': (rodela, 'grip bar behind the boss; face toward -Z', {'node': 'HandL', 'p': [-0.051, -0.19, -0.155], 'e': [-0.66, 0.55, 0.26]}),
    'Montante': (montante, 'grip at the cross; blade along -Z, grip and pommel +Z', {'node': 'HandR', 'p': [0.01, -0.36, -0.07], 'e': [2.0, 0.08, 0.0]}),
    'Drum': (drum, 'sling hook at the origin; drum hangs along -Z, heads face +-X', {'node': 'Torso', 'p': [-0.42, 0.04, -0.04], 'e': [-1.5708, 0.0, 0.0]}),
    'Quiver': (quiver, 'belt hook at the mouth; body along -Z, bolt heads out at +Z', {'node': 'Torso', 'p': [0.23, 0.03, 0.06], 'e': [-1.75, -0.15, 0.0]}),
    'Flask': (flask, 'cord loop at the stopper; gourd along -Z', {'node': 'Torso', 'p': [-0.2, 0.0, -0.11], 'e': [-1.62, 0.1, 0.0]}),
    'Leash': (leash, 'belt ring at the origin; coil along -Z in the Y-Z plane', {'node': 'Torso', 'p': [0.25, 0.0, -0.07], 'e': [-1.5708, -0.12, 0.0]}),
    'Pavise': (pavise, 'top of the carry strap; board along -Z, painted face -Y (back-slung: face out)', {'node': 'Torso', 'p': [0.0, 0.5, 0.27], 'e': [-1.62, 0.0, 0.0]}),
}


# ---------- Blender side ----------

C = np.array([[1, 0, 0], [0, 0, -1], [0, 1, 0]], float)  # glTF -> Blender axes


def material():
    if 'TroopKit' in bpy.data.materials:
        return bpy.data.materials['TroopKit']
    m = bpy.data.materials.new('TroopKit')
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes['Principled BSDF']
    vc = nt.nodes.new('ShaderNodeVertexColor')
    vc.layer_name = 'Color'
    nt.links.new(vc.outputs['Color'], bsdf.inputs['Base Color'])
    bsdf.inputs['Metallic'].default_value = 0.2
    bsdf.inputs['Roughness'].default_value = 0.55
    m.use_backface_culling = False
    return m


def mesh_object(name, g):
    me = bpy.data.meshes.new(name)
    me.from_pydata((np.asarray(g.v) @ C.T).tolist(), [], g.f)
    me.validate(clean_customdata=False)
    if len(me.polygons) != len(g.f):
        raise RuntimeError(f'{name}: {len(g.f)} faces in, {len(me.polygons)} after validate (degenerate faces)')
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(material())
    me.shade_smooth()
    me.set_sharp_from_angle(angle=math.radians(38))
    li = np.empty(len(me.loops), dtype=np.int32)
    me.loops.foreach_get('vertex_index', li)
    lp = np.empty(len(me.loops), dtype=np.int32)
    for p in me.polygons:
        lp[p.loop_start:p.loop_start + p.loop_total] = p.index
    vc = np.clip(np.asarray(g.c, float), 0, 1)
    col = vc[li].copy()
    for k in range(len(li)):
        fc = g.fc[lp[k]]
        if fc is not None:
            col[k] = np.clip(fc, 0, 1)
    ca = me.color_attributes.new('Color', 'FLOAT_COLOR', 'CORNER')
    ca.data.foreach_set('color', np.concatenate([col, np.ones((len(col), 1))], 1).ravel())
    me.color_attributes.active_color = ca
    me.update()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def build(L):
    """One empty per piece (the KitPiece node) with its mesh as a child; returns {name: (empty, mesh, tris)}."""
    out = {}
    for name, (fn, _, _) in PIECES.items():
        g = fn(L)
        ob = mesh_object(name + 'Mesh', g)
        e = bpy.data.objects.new(name, None)
        bpy.context.scene.collection.objects.link(e)
        ob.parent = e
        out[name] = (e, ob, g.tris(), np.asarray(g.v))
    return out


def budget(built, L):
    total = sum(t for _, _, t, _ in built.values())
    for name, (_, _, t, v) in built.items():
        cap = CAP_PAVISE if name == 'Pavise' else CAP_EACH
        if L == 0 and t > cap:
            raise RuntimeError(f'{name}: {t} tris, cap {cap}')
        lo, hi = v.min(0), v.max(0)
        gap = float(np.linalg.norm(np.maximum(np.maximum(lo, 0), np.maximum(-hi, 0))))
        if gap > .02 or not (lo[2] < -.02 and -lo[2] >= hi[2]):
            raise RuntimeError(f'{name}: grip gap {gap:.3f} m, z {lo[2]:.3f}..{hi[2]:.3f}: want the grip at the origin and the tip on -Z')
    if total > CAP_TOTAL[L]:
        raise RuntimeError(f'LOD{L}: {total} tris in all, cap {CAP_TOTAL[L]}')
    return total


def export(path, built):
    lib._guard(path, ONLY == 'troop-kit')
    bpy.ops.object.select_all(action='DESELECT')
    for e, ob, _, _ in built.values():
        e.select_set(True)
        ob.select_set(True)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_yup=True, export_apply=True,
                              export_animations=False, export_skins=False, export_morph=False, export_tangents=False,
                              export_texcoords=False, export_materials='EXPORT', export_extras=False, export_cameras=False, export_lights=False)
    buf = open(path, 'rb').read()
    js = json.loads(buf[20:20 + int.from_bytes(buf[12:16], 'little')])
    if any('COLOR_0' not in p['attributes'] for m in js['meshes'] for p in m['primitives']):
        raise RuntimeError(f'{path}: a primitive has no COLOR_0 (vertex colour lost on export)')
    if len(js.get('materials', [])) != 1:
        raise RuntimeError(f'{path}: {len(js.get("materials", []))} materials, want 1')
    return os.path.getsize(path)


def clear():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for me in list(bpy.data.meshes):
        bpy.data.meshes.remove(me)


# ---------- review sheet ----------

def euler3(e):  # three.js Euler XYZ: R = Rx Ry Rz
    return rx(math.degrees(e[0])) @ ry(math.degrees(e[1])) @ rz(math.degrees(e[2]))


def mount(obj, part, m):
    """Parent obj to the soldier part with the glTF-space local pose m."""
    M = np.eye(4)
    M[:3, :3] = C @ euler3(m['e']) @ C.T
    M[:3, 3] = C @ np.array(m['p'])
    obj.parent = part
    obj.matrix_parent_inverse = Matrix.Identity(4)
    obj.matrix_basis = Matrix(M.tolist())


LOADOUTS = [('Ballestero', ['Crossbow', 'Quiver', 'Pavise']), ('Espingardero', ['Arquebus', 'Flask']), ('Rodelero', ['Rodela']),
            ('Montantero', ['Montante']), ('Atambor', ['Drum']), ('Perrero', ['Leash'])]


def sheet(png):
    clear()
    W, H = 640, 480
    cam, lab = lib._studio(W, H)
    sun = bpy.data.objects['_sheet_sun']
    sun.data.color = (1.0, 0.93, 0.82)  # warm noon
    sun.rotation_euler = (math.radians(35), 0, math.radians(40))
    troops = []
    for k, (title, kit) in enumerate(LOADOUTS):
        root, parts = lib.load_soldier()
        root.location = ((k - 2.5) * 1.3, 0, 0)
        byname = {p.name.split('.')[0]: p for p in parts}
        objs = list(parts)
        for piece in kit:
            ob = mesh_object(f'_{title}_{piece}', PIECES[piece][0](0))
            mount(ob, byname[PIECES[piece][2]['node']], PIECES[piece][2])
            objs.append(ob)
        troops.append((title, root, objs))
    layout = []
    x = -3.2
    for name in PIECES:  # the rack: every piece stood tip-up on the floor, behind the troops
        ob = mesh_object('_rack_' + name, PIECES[name][0](0))
        ob.rotation_euler = (math.radians(90), 0, 0)  # Blender: game -Z (Blender +Y) -> up
        bpy.context.view_layer.update()
        lo, hi = lib.bbox([ob])
        ob.location = (x - lo.x, 3.0, -lo.z)
        x += (hi.x - lo.x) + .25
        layout.append(ob)
    rack_soldier, rparts = lib.load_soldier()
    rack_soldier.location = (x + .3, 3.0, 0)
    bpy.context.view_layer.update()

    def shoot(name, objs, az, dist=None, pitch=lib.PITCH, fill=.9):
        keep = set(objs)
        for o in bpy.data.objects:  # only this panel's figures and pieces render
            if o.type == 'MESH' and not o.name.startswith('_sheet'):
                o.hide_render = o not in keep
        lo, hi = lib.bbox(objs)
        bc = (lo + hi) / 2
        el = math.radians(pitch)
        az = math.radians(az)
        d = np.array([math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el)])
        fov = 2 * math.atan(18 / 50 * H / W)
        r = (hi - lo).length / 2
        cam.location = bc + Vector(d * (dist or r / math.sin(fov / 2) * fill))
        cam.rotation_euler = (-Vector(d)).to_track_quat('-Z', 'Y').to_euler()
        lab.data.body = name
        f = os.path.join(tmp, f'{len(files)}.png')
        bpy.context.scene.render.filepath = f
        bpy.ops.render.render(write_still=True)
        files.append(f)

    tmp = tempfile.mkdtemp(prefix='troopkit_sheet_')
    files = []
    rack = dict(zip(PIECES, layout))
    every = [o for t in troops for o in t[2]]
    shoot('kit rack, tip up, soldier for scale', layout + rparts, 200, fill=.7)
    shoot('close: Crossbow, Arquebus, Montante', [rack[n] for n in ('Crossbow', 'Arquebus', 'Montante')], 200, fill=.75)
    shoot('close: Pavise, Leash, Flask, Quiver, Drum, Rodela', [rack[n] for n in ('Pavise', 'Leash', 'Flask', 'Quiver', 'Drum', 'Rodela')], 200, fill=.7)
    shoot('Ballestero + Espingardero, 3/4 front', troops[0][2] + troops[1][2], 215, fill=.8)
    shoot('Ballestero + Espingardero, 3/4 back', troops[0][2] + troops[1][2], 35, fill=.8)
    shoot('Rodelero + Montantero, 3/4 front', troops[2][2] + troops[3][2], 145, fill=.8)
    shoot('Atambor + Perrero, 3/4 front', troops[4][2] + troops[5][2], 215, fill=.8)
    shoot('all six at 8 m', every, 200, dist=8)
    shoot('all six at 20 m', every, 200, dist=20)
    cols, rows = 3, 3
    out = np.full((rows * H, cols * W, 4), .25, dtype=np.float32)
    out[..., 3] = 1
    for i, f in enumerate(files):
        img = bpy.data.images.load(f)
        px = np.empty(W * H * 4, dtype=np.float32)
        img.pixels.foreach_get(px)
        r_, c_ = divmod(i, cols)
        out[(rows - 1 - r_) * H:(rows - r_) * H, c_ * W:(c_ + 1) * W] = px.reshape(H, W, 4)
    im = bpy.data.images.new('_troopkit_sheet', cols * W, rows * H, alpha=False)
    im.pixels.foreach_set(out.ravel())
    im.filepath_raw = png
    im.file_format = 'PNG'
    os.makedirs(os.path.dirname(png), exist_ok=True)
    im.save()
    print('sheet', png)


def main():
    lib.reset()
    meta = {'file': 'troop-kit.glb', 'lod': 'troop-kit-lod.glb', 'class': 'troop-kit', 'pieces': {}, 'tris': [], 'bytes': [],
            'convention': 'glTF frame, +Y up, soldier faces -Z; one node per KitPiece with one child mesh; grip or hook at the origin, long axis along -Z',
            'source': 'Made for Tideborn 0.18 (tools/forge/troop-kit.py): shapes ported by hand from pass X forge-invader-kit.py, pavise after pass Y; no third-party input'}
    for L, path in enumerate(OUT):
        clear()
        built = build(L)
        meta['tris'].append(budget(built, L))
        export(path, built)
        for name, (_, _, t, v) in built.items():
            p = meta['pieces'].setdefault(name, {'tris': [], 'size': [round(float(x), 3) for x in v.max(0) - v.min(0)],
                                                 'hold': PIECES[name][1], 'mount': PIECES[name][2]})
            p['tris'].append(t)
    if '--no-pack' not in ARGS:
        lib.pack(*OUT)
    meta['bytes'] = [os.path.getsize(p) for p in OUT]
    lib._guard(META, ONLY == 'troop-kit')
    with open(META, 'w', encoding='utf-8', newline='\n') as f:
        json.dump(meta, f, indent=2)
        f.write('\n')
    print('troop-kit', json.dumps({k: v['tris'] for k, v in meta['pieces'].items()}), 'total', meta['tris'], 'bytes', meta['bytes'])
    if SHEET:
        sheet(SHEET)


main()
