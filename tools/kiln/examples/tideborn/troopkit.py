"""Troop kit (tideborn tools/forge/troop-kit.py): the Spanish 1490s-1520s kit the bestiary troops carry, vertex colour,
one material. Writes troop-kit.glb, troop-kit-lod.glb (the second built by hand, not reduced) and troop-kit.meta.json.

  cd examples/tideborn && kiln run troopkit.py && kiln eval - < troopkit.py     # the eval step adds the bytes to the meta
  (after `kiln run -o DIR`: kiln eval - -o DIR < troopkit.py)

Authoring frame = the game's (glTF): metres, +Y up, the soldier faces -Z. Every piece is one top-level node named after its
KitPiece with one child mesh (quantization puts its transform on the child, so the game may set the node's own TRS). Grip or
hook at the origin, the long axis away from it along -Z. `mount` in the meta is the pose on the expedition soldier (node,
position, three.js XYZ Euler in radians). Shapes ported by hand from pass X forge-invader-kit.py, the pavise after pass Y.
"""
import json
import math
import os
import random

import numpy as np
import kiln as k

CAP_EACH, CAP_PAVISE, CAP_TOTAL = 1500, 600, (8000, 3000)


def hexc(h):  # sRGB hex -> linear (2.2, as the shipped file)
    h = h.lstrip('#')
    return np.array([int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]) ** 2.2


STEEL, DARK, IRON, BRASS = hexc('#c4c8cc'), hexc('#8d9299'), hexc('#55595f'), hexc('#c79b45')
LEATHER, TAN, WOOD, WOODL = hexc('#3f2716'), hexc('#8a5c34'), hexc('#5e3d22'), hexc('#8c6a44')
RED, CREAM, HORN, ROPE = hexc('#8c1d18'), hexc('#d9cfb6'), hexc('#d8ceb4'), hexc('#a89268')
MATCH, EMBER, SMOKE, BLACK = hexc('#9a8a66'), hexc('#ff5a14'), hexc('#b9b2a6'), hexc('#141414')
GOURD, OCHRE, HIDE, HEAD = hexc('#b08a4e'), hexc('#c99a3a'), hexc('#6b4a2e'), hexc('#e3d8bd')
EDGE = hexc('#3a2616')


# ---------- primitives (game space; each returns verts, faces) ----------

def V(*a):
    return np.array(a, dtype=float)


def rx(deg):
    a = math.radians(deg)
    return np.array([[1, 0, 0], [0, math.cos(a), -math.sin(a)], [0, math.sin(a), math.cos(a)]])


def rz(deg):
    a = math.radians(deg)
    return np.array([[math.cos(a), -math.sin(a), 0], [math.sin(a), math.cos(a), 0], [0, 0, 1]])


def xf(vf, R=None, t=(0, 0, 0)):
    v, f = vf
    v = np.asarray(v, float)
    if R is not None:
        v = v @ np.asarray(R).T
    return v + V(*t), f


def outward(v, f):
    """The faces of a consistently wound solid, turned outwards (tubes are born that way)."""
    c = v.mean(0)
    vol = sum((v[fa[0]] - c) @ np.cross(v[fa[i]] - c, v[fa[i + 1]] - c) for fa in f for i in range(1, len(fa) - 1))
    return f if vol > 0 else [fa[::-1] for fa in f]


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
        for j in range(seg):
            a = 2 * math.pi * j / seg
            vs.append(pts[i] + (math.cos(a) * nrm * flat + math.sin(a) * b) * rad[i])
    for i in range(n - 1):
        for j in range(seg):
            a, c = i * seg + j, i * seg + (j + 1) % seg
            fs.append([a, c, c + seg, a + seg])
    if caps:
        for i in (0, n - 1):
            if rad[i] > 1e-4:
                fs.append([i * seg + j for j in range(seg)][::(-1 if i == 0 else 1)])
    return np.array(vs), fs


def lathe(prof, seg=24):
    """Surface of revolution about +Y from (radius, y) pairs."""
    vs = [[math.cos(2 * math.pi * j / seg) * r, y, math.sin(2 * math.pi * j / seg) * r] for r, y in prof for j in range(seg)]
    fs = []
    for i in range(len(prof) - 1):
        for j in range(seg):
            a, b = i * seg + j, i * seg + (j + 1) % seg
            fs.append([a, b, b + seg, a + seg])
    vs = np.array(vs)
    return vs, outward(vs, fs)


def ball(c, r, nu=8, nv=5):
    r = V(*r) if isinstance(r, tuple) else V(r, r, r)
    v, f = lathe([(max(math.sin(math.pi * i / nv), 1e-4), -math.cos(math.pi * i / nv)) for i in range(nv + 1)], nu)
    return v * r + V(*c), f


def loft(rings, caps=True):
    rings = [np.asarray(r, float) for r in rings]
    seg = len(rings[0])
    v = np.concatenate(rings)
    f = [[i * seg + j, i * seg + (j + 1) % seg, (i + 1) * seg + (j + 1) % seg, (i + 1) * seg + j] for i in range(len(rings) - 1) for j in range(seg)]
    if caps:
        f.append(list(range(seg))[::-1])
        f.append([(len(rings) - 1) * seg + j for j in range(seg)])
    return v, outward(v, f)


def box(c, s, R=None):
    v = np.array([[x, y, z] for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)], float) * V(*s) / 2
    if R is not None:
        v = v @ np.asarray(R).T
    quads = [[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]]
    v = np.concatenate([v[q] for q in quads])
    return v + V(*c), outward(v, [[i * 4 + j for j in range(4)] for i in range(6)])


def bez(a, c, b, n=6):
    a, c, b = V(*a), V(*c), V(*b)
    return [a * (1 - t) ** 2 + c * 2 * t * (1 - t) + b * t * t for t in np.linspace(0, 1, n)]


def fang(base, tip, r, bend=(0, 0, 0), seg=6, n=4):
    base, tip = V(*base), V(*tip)
    return tube(bez(base, (base + tip) / 2 + V(*bend), tip, n), [r * (1 - i / (n - 1)) ** .8 + 2e-4 for i in range(n)], seg, caps=False)


def ring(c, r, axis, n=10, tr=.004, seg=4):
    """Closed torus-like ring of n points about `axis` ('x' | 'y' | 'z')."""
    pts = []
    for j in range(n + 1):
        a = 2 * math.pi * j / n
        u, w = math.cos(a) * r, math.sin(a) * r
        pts.append(V(*c) + ({'x': V(0, u, w), 'y': V(u, 0, w), 'z': V(u, w, 0)}[axis]))
    return tube(pts, tr, seg, caps=False)


class Geo:
    def __init__(self):
        self.parts = []          # (verts, faces, colour per corner)

    def add(self, vf, col, face_col=None):
        """col: one colour or one per vertex; face_col: one per face instead (crisp paint borders)."""
        v, f = vf
        v = np.asarray(v, float)
        col = np.asarray(col, float)
        if col.ndim == 1:
            col = np.tile(col, (len(v), 1))
        corner = [face_col[i] if face_col is not None else col[j] for i, fa in enumerate(f) for j in fa]
        self.parts.append((v, f, np.clip(np.array(corner), 0, 1)))

    def tris(self):
        return sum(len(fa) - 2 for _, f, _ in self.parts for fa in f)

    def verts(self):
        return np.concatenate([v for v, _, _ in self.parts])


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
        g.add(tube([(0, -.006, -.12), (0, -.006, -.66)], .0045, 5), EDGE)  # scouring stick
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
        wisp = [tip + V(.004 * math.sin(j * 1.7), .012 + j * .022, .006 * math.cos(j * 1.3) + j * .004) for j in range(6)]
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
        for j in range(12):
            a = 2 * math.pi * j / 12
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
    v, f = lathe(prof, q(20, 12))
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
    zig = [c + V(.185 if j % 2 else -.185, .227 * math.cos(2 * math.pi * j / n), .227 * math.sin(2 * math.pi * j / n)) for j in range(n + 1)]
    g.add(tube(zig, .0045, q(4, 3), caps=False), ROPE)  # tension rope
    if L == 0:
        for j in range(0, n, 2):  # leather tugs on the rope
            m = (zig[j] + zig[j + 1]) / 2
            g.add(box(m, (.03, .018, .018), rx(math.degrees(2 * math.pi * (j + .5) / n))), LEATHER)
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
    n = q(10, 6)
    secs = [(.02, .05, .036), (-.12, .054, .04), (-.28, .062, .046), (-.38, .064, .048), (-.41, .045, .034)]
    rings = [[(math.cos(2 * math.pi * i / n) * w, math.sin(2 * math.pi * i / n) * d + .045, z) for i in range(n)] for z, w, d in secs]
    v, f = loft(rings)
    g.add((v, f), np.array([HIDE * rnd.uniform(.8, 1.2) for _ in range(len(v))]))
    g.add(ring((0, .045, .015), .052, 'z', n, .006, 4), IRON * 1.3)  # mouth band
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
    g.add(xf((v, f), rx(90)), np.array([GOURD * rnd.uniform(.85, 1.1) for _ in range(len(v))]))  # +Y -> +Z: body hangs along -Z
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
    xs = np.linspace(-1, 1, nx)
    us = np.linspace(0, 1, nz)
    front, back = [], []
    for u in us:
        for s in xs:
            x = s * (.26 - .03 * u)  # half width, top to foot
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
            fc.append(OCHRE if mid and L == 0 else EDGE if border else RED)
            f.append([o + idx(i, j + 1), o + idx(i + 1, j + 1), o + idx(i + 1, j), o + idx(i, j)])
            fc.append(WOOD)
    for j in range(nz - 1):  # left and right edges
        for i in (0, nx - 1):
            side = [idx(i, j), idx(i, j + 1), o + idx(i, j + 1), o + idx(i, j)]
            f.append(side[::-1] if i else side)
            fc.append(EDGE)
    for i in range(nx - 1):  # top and foot
        for j in (0, nz - 1):
            end = [idx(i, j), o + idx(i, j), o + idx(i + 1, j), idx(i + 1, j)]
            f.append(end[::-1] if j else end)
            fc.append(EDGE)
    g.add((v, outward(v, f)), WOOD, fc)
    g.add(tube([(-.16, .004, -.06), (0, .012, .0), (.16, .004, -.06)], .008, 4, flat=.4), LEATHER)  # carry strap
    if L == 0:
        g.add(tube([(-.18, .004, -.55), (0, .012, -.6), (.18, .004, -.55)], .008, 4, flat=.4), LEATHER)
    return g


# KitPiece order (bestiary.ts), Pavise last (optional in the game)
HAND = {'node': 'HandR', 'p': [0.01, -0.36, -0.07], 'e': [-0.557, -0.051, 0.397]}
PIECES = {
    'Crossbow': (crossbow, 'grip on the tiller at the trigger; tip = stirrup', HAND),
    'Arquebus': (arquebus, 'grip at the wrist of the stock; tip = muzzle', HAND),
    'Rodela': (rodela, 'grip bar behind the boss; face toward -Z', {'node': 'HandL', 'p': [-0.051, -0.19, -0.155], 'e': [-0.66, 0.55, 0.26]}),
    'Montante': (montante, 'grip at the cross; blade along -Z, grip and pommel +Z', {'node': 'HandR', 'p': [0.01, -0.36, -0.07], 'e': [2.0, 0.08, 0.0]}),
    'Drum': (drum, 'sling hook at the origin; drum hangs along -Z, heads face +-X', {'node': 'Torso', 'p': [-0.42, 0.04, -0.04], 'e': [-1.5708, 0.0, 0.0]}),
    'Quiver': (quiver, 'belt hook at the mouth; body along -Z, bolt heads out at +Z', {'node': 'Torso', 'p': [0.23, 0.03, 0.06], 'e': [-1.75, -0.15, 0.0]}),
    'Flask': (flask, 'cord loop at the stopper; gourd along -Z', {'node': 'Torso', 'p': [-0.2, 0.0, -0.11], 'e': [-1.62, 0.1, 0.0]}),
    'Leash': (leash, 'belt ring at the origin; coil along -Z in the Y-Z plane', {'node': 'Torso', 'p': [0.25, 0.0, -0.07], 'e': [-1.5708, -0.12, 0.0]}),
    'Pavise': (pavise, 'top of the carry strap; board along -Z, painted face -Y (back-slung: face out)', {'node': 'Torso', 'p': [0.0, 0.5, 0.27], 'e': [-1.62, 0.0, 0.0]}),
}

# ---------- assets ----------

MAT = k.Mat(base=k.attr('col', 3), rough=.55, metal=.2, to='vertex', sided=True, name='TroopKit')
TO_KILN = np.array([[1, 0, 0], [0, 0, -1], [0, 1, 0]], float)  # game (y up) -> kiln (z up, front -y)


def checked(L):
    """Every piece of one level, within the caps and held the right way."""
    out = {}
    for name, (fn, _, _) in PIECES.items():
        g = fn(L)
        v, t = g.verts(), g.tris()
        if L == 0:
            k.check(t <= (CAP_PAVISE if name == 'Pavise' else CAP_EACH), f'{name}: {t} tris over the cap')
        lo, hi = v.min(0), v.max(0)
        gap = float(np.linalg.norm(np.maximum(np.maximum(lo, 0), np.maximum(-hi, 0))))
        k.check(gap <= .02 and lo[2] < -.02 and -lo[2] >= hi[2],
                f'{name}: grip gap {gap:.3f} m, z {lo[2]:.3f}..{hi[2]:.3f}: want the grip at the origin and the tip on -Z')
        out[name] = g
    total = sum(g.tris() for g in out.values())
    k.check(total <= CAP_TOTAL[L], f'LOD{L}: {total} tris in all, cap {CAP_TOTAL[L]}')
    return out


def write_meta(meta):
    with open(f"{k.profile['out']}/troop-kit.meta.json", 'w', encoding='utf-8') as f:
        f.write(json.dumps(meta, indent=2) + '\n')


def build(L=0):
    built = checked(L)
    if L == 0:
        levels = (built, checked(1))
        write_meta({'file': 'troop-kit.glb', 'lod': 'troop-kit-lod.glb', 'class': 'troop-kit',
                    'pieces': {name: {'tris': [b[name].tris() for b in levels],
                                      'size': [round(float(x), 3) for x in built[name].verts().max(0) - built[name].verts().min(0)],
                                      'hold': hold, 'mount': mount} for name, (_, hold, mount) in PIECES.items()},
                    'tris': [sum(g.tris() for g in b.values()) for b in levels], 'bytes': [],
                    'convention': 'glTF frame, +Y up, soldier faces -Z; one node per KitPiece with one child mesh; grip or hook at the origin, long axis along -Z',
                    'source': 'Made for Tideborn 0.18 (tools/forge/troop-kit.py, built by kiln): shapes ported by hand from pass X forge-invader-kit.py, pavise after pass Y; no third-party input'})
    parts = {}
    for name, g in built.items():
        # one mesh, not a join: kiln reads colours as per-point where a primitive has as many corners as points (box)
        first = np.cumsum([0] + [len(v) for v, _, _ in g.parts])
        m = k.mesh(g.verts() @ TO_KILN.T, [[int(i) + o for i in fa] for (_, f, _), o in zip(g.parts, first) for fa in f],
                   col=np.concatenate([c for _, _, c in g.parts]))
        parts[name] = None
        parts[name + 'Mesh'] = k.Part(m, mat=MAT, parent=name, low='same', cull=False)
    return parts


# the shipped files are 79.2 and 44.8 KB; positions in 16 bit, as they ship
for _name, _L, _cap in (('troop-kit', 0, 80), ('troop-kit-lod', 1, 45)):
    k.asset(_name, tris=CAP_TOTAL[_L], lod=[], ground=None, cap_kb=_cap, export={'attrs': False, 'quantize': 'all'})(lambda L=_L: build(L))


if __file__ == 'eval':  # second step, after the build (see the top): the bytes that shipped
    out = k.profile['out']
    with open(f'{out}/troop-kit.meta.json', encoding='utf-8') as f:
        meta = json.load(f)
    meta['bytes'] = [os.path.getsize(f"{out}/{meta[key]}") for key in ('file', 'lod')]
    write_meta(meta)
    print(json.dumps({'tris': meta['tris'], 'bytes': meta['bytes']}))
