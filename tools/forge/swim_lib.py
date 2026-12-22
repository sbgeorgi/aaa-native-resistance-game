"""Swim kit: sea animals from numbers -> high poly -> one baked atlas -> spine rig -> six clips -> game GLB + LOD + sheet, headless.

RECIPE (tools/forge/shark.py is the worked example: copy it, change the tables)
  1. body = Body(keys)          one row per station: u (metres back from the snout), top, bottom, half width, height of the widest
                                point, roundness above, roundness below (2 = ellipse, 2.6 = boxy, 1.6 = keeled). 10-15 rows.
  2. skin(body, n, m, relief=)  the hull at any resolution: once low (n rings, m columns), once high (n 560, m 300) with relief(P, N, u)
                                in metres (gills(), strokes(), your own). Then mouth(hull, body, MOUTH) cuts the lips into BOTH.
  3. fin(body, name, rows, ...) rows = (b, le, te): b metres out along `span`, le/te the leading and trailing edge back along `chord`.
                                root='blend' grows out of the hull with a fillet (no seam), root='open' is a caudal fin: a tip at both ends.
                                follow=lambda a: lifts the root line, for a crest that runs along a curved back (moray).
  4. eye(), teeth(), and any sea_lib Piece: wrap(piece, 'Bone') hangs a bell, a chain or barnacles on one bone.
  5. paint every high geo: g.col (n,3) linear, g.rgh (n,) roughness, g.bmp (n,) skin grain 0..1. shade(), ramp(), countershade() help.
  6. bones: chain() for the spine, then fins as {'Name': (head, tail, parent)}; Rig weights the hull by u, fins by g.bones, jaw by g.jaw.
  7. swim_clips(rig, ...) makes idle, walk, run, attack, hit, death. forge(id, ...) bakes, rigs, exports, packs, writes the sidecar.
  Run: TIDE_OUT=deep bash .scratch/blend.sh tools/forge/<yours>.py --only <id>   (--sheet = picture only)
  Ships public/creatures/<id>.glb, <id>-lod.glb, assets/creature-source/<id>.meta.json; sheet assets/deep-source/<id>-sheet.jpg.

SPACE  Model space here: x = the animal's left, y = back, z = up, metres; u = y + body.u0 is the distance from the snout. Front is -y = glTF +Z.
  The origin is the turning point on the BODY'S CENTRE LINE, not the sea bed: deep.ts keeps a swimmer 0.4 m or more over the floor.
ANGLES in clips are (yaw, pitch, roll) in the model's axes, relative to the parent: yaw + turns the snout left, pitch + dips it (a jaw
  OPENS with +), roll + drops the left side. pair('Pec', yaw, pitch, roll) mirrors for the L/R fins: roll + drops both, yaw + sweeps both back.
COST  shark: 13k triangles, 50 s, 1.22 GB peak (the high poly is 556k triangles; n and m of the high skin() are the lever), sheet 4 s.
  Self-check of the geometry without a bake: bash .scratch/blend.sh tools/forge/swim_lib.py
ATTACK  the telegraph holds until fraction `tell`, the bite lands at `bite`; the game scrubs 0..tell with the wind-up and tell..bite
  with the lunge, and adds its own jaw opening of up to 0.42 rad, so keep the clip's gape at 0.45-0.6.
  attack * 30 * bite must be a whole frame (4/3 s * 30 * 0.7 = 28), or the jaws are still open at the bite.
MISTAKES ALREADY MADE
  - The hull must END inside the caudal fin (last key u < its trailing edge at that height), or a blunt stump sticks out behind it.
  - Pale wet streaks and white flecks over about 1 cm read as camouflage paint; keep streaks fine and colour changes broad.
  - Fin rays at more than 0.3 mm look like a comb. nick() bites deeper than 2 cm need 3 low rings each, or the edge turns to steps.
  - Paint a fin's root with the same countershade() as the hull and fade to its own colour by g.h, or the root shows.
  - A saturated navy back turns to toy plastic at noon; slate (#2f3c47 to #5f707b) still reads blue in the sea.
OWN ANIMAL (octopus, ray)  skip Body: any Geo works if g.bones covers it ({bone: weight array}); rig.key(name, seconds, fn) takes any pose.
"""
import json
import math
import os
import sys
import time

import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lib  # noqa: E402
import sea_lib as s  # noqa: E402
from sea_lib import Geo, fbm, log, noise, smooth  # noqa: E402,F401

FPS = 30


# ---------- numbers ----------

def pchip(x, y, q):
    """Monotone cubic through rows y (k, d) at x (k,), read at q: no overshoot, so a profile never bulges between two rows."""
    x, y = np.asarray(x, float), np.asarray(y, float).reshape(len(x), -1)
    h, d = np.diff(x)[:, None], np.diff(y, axis=0) / np.diff(x)[:, None]
    m = np.zeros_like(y)
    m[0], m[-1] = d[0], d[-1]
    a, b = d[:-1], d[1:]
    w1, w2 = 2 * h[1:] + h[:-1], h[1:] + 2 * h[:-1]
    ok = a * b > 0
    m[1:-1] = np.where(ok, (w1 + w2) / np.where(ok, w1 / np.where(ok, a, 1) + w2 / np.where(ok, b, 1), 1), 0)
    q = np.clip(np.asarray(q, float), x[0], x[-1])
    i = np.clip(np.searchsorted(x, q, side='right') - 1, 0, len(x) - 2)
    t, H = ((q - x[i]) / (x[i + 1] - x[i]))[:, None], (x[i + 1] - x[i])[:, None]
    return (1 + 2 * t) * (1 - t) ** 2 * y[i] + t * (1 - t) ** 2 * H * m[i] + t * t * (3 - 2 * t) * y[i + 1] + t * t * (t - 1) * H * m[i + 1]


def hexes(*c):
    return np.array([s.lin(h)[:3] for h in c])


def ramp(t, *stops):
    """Linear colour (n, 3) at t from (position, '#hex') stops."""
    c, p = hexes(*[h for _, h in stops]), [k for k, _ in stops]
    return np.stack([np.interp(t, p, c[:, k]) for k in range(3)], 1)


def over(col, hexcol, f):
    """Lay one colour over col with strength f (n,)."""
    return col + (hexes(hexcol)[0] - col) * np.clip(f, 0, 1)[:, None]


def knots(t, pts):
    """Eased interpolation through [(t, value), ...]."""
    for (a, x), (b, y) in zip(pts, pts[1:]):
        if t <= b:
            k = 0.5 - 0.5 * math.cos(math.pi * min(max((t - a) / max(b - a, 1e-9), 0), 1))
            return x + (y - x) * k
    return pts[-1][1]


# ---------- hull ----------

def _solid(g):
    """Faces turned outward (signed volume); a face that points in is a hole in the game."""
    a, b, c = (g.v[g.f[:, k]] for k in range(3))
    d = np.where((g.f[:, 3] >= 0)[:, None], g.v[g.f[:, 3]], c)
    o = g.v.mean(0)
    vol = (np.cross(b - o, c - o) * (a - o)).sum() + (np.cross(c - o, d - o) * (a - o)).sum()
    return flip(g) if vol < 0 else g


def flip(g):
    q = g.f[:, 3] >= 0
    o = np.where(q[:, None], [3, 2, 1, 0], [2, 1, 0, 3])
    g.f = np.take_along_axis(g.f, o, 1)
    if g.uv is not None:
        g.uv = np.take_along_axis(g.uv, o[..., None], 1)
    return g


def mirror(g):
    """The right-hand twin of a left-hand geo (its own atlas space, so scars need not repeat)."""
    m = g.copy()
    for k, x in vars(g).items():  # h, a, b, c, ang, pl, jaw: what the painters read
        if not hasattr(m, k):
            setattr(m, k, x)
    m.bones = {k[:-1] + 'R' if k.endswith('L') else k: w for k, w in getattr(g, 'bones', {}).items()}
    m.v, m.rest = m.v * (-1, 1, 1), g.rest * (-1, 1, 1)
    return flip(m)


class Body:
    """The hull as a function: at(u) -> top, bottom, half width, height of the widest point, roundness above, below."""

    def __init__(self, keys, u0):
        k = np.asarray(keys, float)
        self.q, self.k, self.L, self.u0 = np.sqrt(k[:, 0]), k[:, 1:], k[-1, 0], u0
        self.bvh = None

    def at(self, u):
        return pchip(self.q, self.k, np.sqrt(np.clip(np.atleast_1d(u), 0, self.L)))  # sqrt: the nose comes out round, not a cone

    def rings(self, us, m):
        """(len(us), m, 3) rings, even along the arc; column 0 = back ridge, m/2 = belly line, the left side first."""
        ph = np.linspace(0, math.pi, 161)
        S, C = np.sin(ph), np.cos(ph)
        out = np.empty((len(us), m, 3))
        for i, (top, bot, w, zw, nt, nb) in enumerate(self.at(us)):
            e = np.where(C > 0, 2 / nt, 2 / nb)
            x = w * S ** e
            z = np.where(C > 0, zw + (top - zw) * np.abs(C) ** e, zw - (zw - bot) * np.abs(C) ** e)
            L = np.concatenate([[0], np.cumsum(np.hypot(np.diff(x), np.diff(z)))])
            t = np.linspace(0, L[-1], m // 2 + 1)
            X, Z = np.interp(t, L, x), np.interp(t, L, z)
            out[i, :m // 2 + 1, 0], out[i, :m // 2 + 1, 2] = X, Z
            out[i, m // 2 + 1:, 0], out[i, m // 2 + 1:, 2] = -X[1:-1][::-1], Z[1:-1][::-1]
        out[..., 1] = np.asarray(us)[:, None] - self.u0
        return out

    def stations(self, n, dens=None):
        """n ring positions, even along the outline times dens(u)."""
        u = self.L * np.linspace(0, 1, 6000) ** 2
        a = self.at(u)[:, :3]
        st = np.sqrt(np.diff(u) ** 2 + np.abs(np.diff(a, axis=0)).max(1) ** 2) * (dens((u[1:] + u[:-1]) / 2) if dens else 1)
        L = np.concatenate([[0], np.cumsum(st)])
        return np.interp(np.linspace(0, L[-1], n), L, u)

    def hit(self, p, d):
        """First point of the smooth hull from p along d: (point, normal)."""
        if self.bvh is None:
            g = skin(self, 260, 160)
            f = [tuple(i for i in q if i >= 0) for q in g.f.tolist()]
            self.bvh = BVHTree.FromPolygons([Vector(v) for v in g.v], f)
        r = self.bvh.ray_cast(Vector(p), Vector(d))
        return (np.array(r[0]), np.array(r[1])) if r[0] is not None else None

    def near(self, p):
        if self.bvh is None:
            self.hit((9, 9, 9), (1, 0, 0))
        r = self.bvh.find_nearest(Vector(p))
        return np.array(r[0]), np.array(r[1])

    def side(self, u, z):
        """Point and normal on the left flank at (u, z)."""
        r = self.hit((3, u - self.u0, z), (-1, 0, 0))
        if r is None:
            raise ValueError(f'no flank at u={u}, z={z}')
        return r


def skin(body, n, m, relief=None, dens=None, charts=((0, 1.0),), grid=None):
    """The hull as a Geo: n rings by m columns (even). charts: (from u, texel density) per atlas island, each split left and right."""
    us = body.stations(n, dens)[1:]
    R = body.rings(us, m)
    k, h = len(us), m // 2
    nose = np.array([[0, -body.u0, body.at(0)[0, 3]]])
    v = np.concatenate([nose, R.reshape(-1, 3), R[-1].mean(0, keepdims=True)])
    side = np.linalg.norm(np.diff(R, axis=1, append=R[:, :1]), axis=2)
    arc = np.concatenate([np.zeros((k, 1)), np.cumsum(side, 1)], 1)  # column m = the back ridge again
    V = arc - arc[:, h:h + 1] / 2                                  # height from the side line; the right half starts one half arc lower
    lo = lambda i, j: V[i, j] - (J >= h) * arc[i, h]
    st = np.linalg.norm(np.diff(np.concatenate([np.repeat(nose, m, 0)[None], R]), axis=0), axis=2).mean(1)
    U = np.cumsum(st)
    I, J = [a.ravel() for a in np.meshgrid(np.arange(k - 1), np.arange(m), indexing='ij')]
    J1 = (J + 1) % m
    vid = lambda i, j: 1 + i * m + j
    f = np.stack([vid(I, J), vid(I, J1), vid(I + 1, J1), vid(I + 1, J)], 1)
    uv = np.stack([np.stack([U[I], lo(I, J)], 1), np.stack([U[I], lo(I, J + 1)], 1), np.stack([U[I + 1], lo(I + 1, J + 1)], 1), np.stack([U[I + 1], lo(I + 1, J)], 1)], 1)
    c = np.searchsorted([a for a, _ in charts], us[I], side='right') - 1
    uv[..., 0] += (20 * (J >= h) + 40 * c)[:, None]
    j = np.arange(m)
    fan = np.stack([np.zeros(m, int), vid(0, (j + 1) % m), vid(0, j), np.full(m, -1)], 1)
    fuv = np.stack([np.stack([0 * j, 0 * j], 1), np.stack([0 * j + U[0], V[0, j + 1] - (j >= h) * arc[0, h]], 1), np.stack([0 * j + U[0], V[0, j] - (j >= h) * arc[0, h]], 1), np.zeros((m, 2))], 1)
    fuv[..., 0] += (20 * (j >= h))[:, None]
    end = np.stack([np.full(m, len(v) - 1), vid(k - 1, j), vid(k - 1, (j + 1) % m), np.full(m, -1)], 1)
    euv = np.zeros((m, 4, 2)) + (200, 0)
    euv[:, 1:3] += R[-1][np.stack([j, (j + 1) % m], 1)][..., [0, 2]] - R[-1].mean(0)[[0, 2]]
    dn = np.array([d for _, d in charts])
    g = Geo(v, np.concatenate([fan, f, end]), None, uv=np.concatenate([fuv, uv, euv]), dens=np.concatenate([np.full(m, dn[0]), dn[c], np.full(m, 0.3)]))
    g = _solid(g)
    g.rest = g.v.copy()
    if relief is not None:
        g.push(relief(g.v, g.normals(), g.v[:, 1] + body.u0))
    g.jaw = np.zeros(len(g.v))
    return g


# ---------- mouth ----------

def _lips(g, f, u, uc):
    """Slit g along f = 0 up to u = uc. Returns the lip loop (vertex ids, left corner to right corner) and marks the lower side."""
    neg = f < 0
    N = len(g.v)
    F = g.f
    sg = np.where(F >= 0, neg[F], neg[F[:, :1]])
    hot = sg.any(1) & ~sg.all(1)
    keep_f, keep_uv = [F[~hot]], [g.uv[~hot]]
    dens = np.broadcast_to(np.asarray(g.dens, float), len(F))
    keep_d = [dens[~hot]]
    new, at, tris_ = [], {}, []
    for q, w, d in zip(F[hot], g.uv[hot], dens[hot]):
        for t in ((0, 1, 2), (0, 2, 3)) if q[3] >= 0 else ((0, 1, 2),):
            tris_.append(([int(q[i]) for i in t], [w[i] for i in t], d))

    def cut(a, b):
        if neg[a] == neg[b]:
            return None
        i, j = min(a, b), max(a, b)
        if (i, j) not in at:
            r = f[i] / (f[i] - f[j])
            at[i, j] = None if u[i] + (u[j] - u[i]) * r > uc else (N + len(new), r)
            if at[i, j]:
                new.append((i, j, r))
        c = at[i, j]
        return c and (c[0], c[1] if a == i else 1 - c[1])
    out, seg, shared = [], [], set()
    for t, w, d in tris_:
        c = [cut(t[k], t[(k + 1) % 3]) for k in range(3)]
        n = sum(x is not None for x in c)
        if n == 0:
            out.append((t, w, d, 0))
            continue
        cw = [None if c[k] is None else w[k] + (w[(k + 1) % 3] - w[k]) * c[k][1] for k in range(3)]
        if n == 1:
            k = next(i for i in range(3) if c[i])
            a, b, o = k, (k + 1) % 3, (k + 2) % 3
            out += [([t[a], c[k][0], t[o]], [w[a], cw[k], w[o]], d, 0), ([c[k][0], t[b], t[o]], [cw[k], w[b], w[o]], d, 0)]
            shared.add(c[k][0])
            continue
        k = next(i for i in range(3) if c[i] is None)      # the uncut edge k -> k+1; the lone corner is k+2
        a, b, o = k, (k + 1) % 3, (k + 2) % 3
        p, q = c[b], c[o]                                   # on b -> o and on o -> a
        out += [([p[0], t[o], q[0]], [cw[b], w[o], cw[o]], d, -1 if neg[t[o]] else 1),
                ([t[a], t[b], p[0]], [w[a], w[b], cw[b]], d, -1 if neg[t[a]] else 1), ([t[a], p[0], q[0]], [w[a], cw[b], cw[o]], d, -1 if neg[t[a]] else 1)]
        seg.append((p[0], q[0]))
    i, j, r = (np.array(x) for x in zip(*new))
    mix = lambda a: np.concatenate([a, a[i] + (a[j] - a[i]) * r.reshape(-1, *[1] * (a.ndim - 1))])
    M = len(new)
    free = np.array([k for k in range(N, N + M) if k not in shared])
    dup = {int(k): N + M + n for n, k in enumerate(free)}
    for name in ('v', 'rest', 'loc'):
        a = mix(getattr(g, name))
        setattr(g, name, np.concatenate([a, a[free]]))
    T = np.array([[*(dup.get(x, x) if sd < 0 else x for x in t), -1] for t, _, _, sd in out])
    g.f = np.concatenate([*keep_f, T])
    g.uv = np.concatenate([*keep_uv, np.array([[*w, (0, 0)] for _, w, _, _ in out])])
    g.dens = np.concatenate([*keep_d, np.array([d for *_, d, _ in out])])
    n = len(g.v)
    g.cav, g.tip, g.sway = np.zeros(n), np.zeros(n), np.zeros(n)
    low = np.zeros(n, bool)
    low[:N], low[N + M:] = neg, True
    nb = {}
    for a, b in seg:
        nb.setdefault(a, []).append(b)
        nb.setdefault(b, []).append(a)
    ends = sorted((k for k, x in nb.items() if len(x) == 1), key=lambda k: -g.v[k, 0])
    if len(ends) != 2 or any(len(x) > 2 for x in nb.values()):
        raise RuntimeError(f'the mouth line is not one clean loop ({len(ends)} ends): move front/corner or z0/z1 so the sheet crosses the hull once')
    loop, prev = [ends[0]], None
    while loop[-1] != ends[1]:
        nx = [x for x in nb[loop[-1]] if x != prev]
        prev = loop[-1]
        loop.append(nx[0])
    return np.array(loop), low


def mouth(g, body, M, fine=False):
    """Cut the lips into hull g and return the inside of the mouth as a second Geo (palate, floor, back wall).
    M: front, corner = u of the lip at the middle and at its ends; curve = how fast the front lip sweeps back (1/m, 0 with front < 0
    for a mouth at the tip of the snout); z0, z1 = height of the slit at front and corner; up, down = depth of palate and floor;
    hinge = (u, z). Sets g.jaw (0 skull .. 1 jaw); M['loop'] = the lip points for teeth()."""
    u = g.rest[:, 1] + body.u0
    uf, uc = max(M['front'], 0), M['corner']
    zm = lambda q: M['z0'] + (M['z1'] - M['z0']) * np.clip((q - uf) / (uc - uf), 0, 1.3)
    f = np.maximum(g.rest[:, 2] - zm(u), M['front'] + M['curve'] * g.rest[:, 0] ** 2 - u)
    f = np.where(np.abs(f) < 1e-6, 1e-6, f)
    loop, low = _lips(g, f, u, uc)
    hu, hz = M['hinge']

    def jaw(P, low):
        q = P[:, 1] + body.u0
        behind = smooth(M['z1'] + 0.02 - P[:, 2], 0, 0.05)  # behind the corner the throat follows, more the lower it lies
        return np.where(q < uc, low, behind) * (1 - smooth(q, uc - 0.03, uc + M.get('throat', 0.16)))
    g.jaw = jaw(g.rest, low.astype(float))
    P = g.v[loop]
    M['loop'] = P
    t = np.array([0, .015, .04, .08, .14, .22, .32, .44, .58, .72, .86, 1]) if fine else np.array([0, .05, .2, .55, 1])
    q = P[:, 1] + body.u0
    B = body.at(q)
    grow = np.sqrt(np.clip((q - uf) / (0.4 * (uc - uf)), 0, 1))
    up = np.minimum(M['up'], 0.62 * (B[:, 0] - P[:, 2])) * grow
    down = np.minimum(M['down'], 0.62 * (P[:, 2] - B[:, 1])) * grow
    arch = 1 - (1 - t) ** 3
    n, k = len(P), len(t)

    def sheet(D):
        S = np.repeat(P[:, None], k, 1)
        S[..., 0] *= 1 - t
        S[..., 2] += D[:, None] * arch
        return S
    top, floor = sheet(up), sheet(-down)
    w = np.linspace(0, 1, 9 if fine else 3)
    geos = []

    def patch(S, jw, off):
        a, b = S.shape[:2]
        I, J = [x.ravel() for x in np.meshgrid(np.arange(a - 1), np.arange(b - 1), indexing='ij')]
        F = np.stack([I * b + J, I * b + J + 1, (I + 1) * b + J + 1, (I + 1) * b + J], 1)
        L1 = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(S, axis=0), axis=2).max(1))])
        d2 = np.linalg.norm(np.diff(S, axis=1), axis=2)
        L2 = np.concatenate([np.zeros((a, 1)), np.cumsum(d2, 1)], 1)
        uv = np.stack([L1[:, None] + 0 * L2 + off, L2], -1).reshape(-1, 2)[F]
        geos.append((S.reshape(-1, 3), F, uv, np.asarray(jw, float).ravel()))
    mid = n // 2
    for a, b, o in ((0, mid + 1, 0), (mid, n, 3)):  # left and right halves, so the island is not folded
        patch(top[a:b], jaw(top[a:b].reshape(-1, 3), 0.0), o)
        patch(floor[a:b][::-1], jaw(floor[a:b][::-1].reshape(-1, 3), 1.0), o + 6)
    for e, rev in ((0, True), (n - 1, False)):
        W = top[e][None] * (1 - w[:, None, None]) + floor[e][None] * w[:, None, None]
        W[..., 1] += 0.03 * np.sin(w * math.pi)[:, None] * arch
        patch(W[::-1] if rev else W, np.repeat((w[::-1] if rev else w)[:, None], k, 1) * jaw(floor[e][None, 0], 1.0)[0], 12 + e % 2 * 3)
    off = np.concatenate([[0], np.cumsum([len(x[0]) for x in geos])])
    p = Geo(np.concatenate([x[0] for x in geos]), np.concatenate([x[1] + o for x, o in zip(geos, off)]), None, uv=np.concatenate([x[2] for x in geos]), dens=0.62)
    p.f = np.concatenate([p.f[:, :3], p.f[:, 3:]], 1)
    p.jaw = np.concatenate([x[3] for x in geos])
    p.rest = p.v.copy()
    # the inside faces the cavity: its normals must point at the middle of the mouth
    c = np.array([0, (uf * 0.4 + uc * 0.6) - body.u0, (M['z0'] + M['z1']) / 2])
    a, b, d = (p.v[p.f[:, i]] for i in (0, 1, 2))
    e = p.v[p.f[:, 3]]
    fn, ctr = np.cross(d - a, e - b), (a + b + d + e) / 4
    bad = (fn * (c - ctr)).sum(1) < 0
    p.f[bad], p.uv[bad] = p.f[bad][:, ::-1], p.uv[bad][:, ::-1]
    ok = np.linalg.norm(fn, axis=1) > 1e-10
    p.f, p.uv = p.f[ok], p.uv[ok]
    return p


def gape(geos, hinge, u0, a):
    """Open the jaw by a radians on raw geos (the bake sees the mouth open, so lips and teeth do not smear into each other)."""
    h = np.array([0, hinge[0] - u0, hinge[1]])
    for g in geos:
        w = getattr(g, 'jaw', None)
        if w is None or not np.any(w):
            continue
        d = g.v - h
        c, k = np.cos(a), np.sin(a)
        r = np.stack([d[:, 0], d[:, 1] * c - d[:, 2] * k, d[:, 1] * k + d[:, 2] * c], 1)
        g.v = g.v + (r - d) * np.asarray(w)[:, None]


def teeth(body, M, n, size, upper=True, fine=False, inset=0.014, lean=0.12, rake=0.75, vary=0.25, seed=3, reach=0.86):
    """A row of flat triangular teeth along the lip loop. size = (width, height) in metres; reach: how far toward the corners.
    inset, rake: how far the root sits inside the lip and the tip leans in (share of the height); too little and closed jaws show teeth through the chin."""
    P = M['loop']
    L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
    c = L[-1] / 2 + np.linspace(-1, 1, n) * L[-1] / 2 * reach
    r = np.random.default_rng(seed)
    vs, fs, tip = [], [], []
    lv = np.linspace(0, 1, 7) if fine else np.array([0.0, 1.0])
    seg = 8 if fine else 4
    ang = np.arange(seg) * 2 * math.pi / seg
    N = 0
    for x in c:
        p = np.array([np.interp(x, L, P[:, k]) for k in range(3)])
        a, b = (np.array([np.interp(x + e, L, P[:, k]) for k in range(3)]) for e in (-0.01, 0.01))
        tan = (b - a) / np.linalg.norm(b - a)
        out = np.cross(tan, (0, 0, 1))
        out = out / np.linalg.norm(out) * (1 if out @ (p - (0, M['corner'] - body.u0, p[2])) > 0 else -1)
        k = abs(x - L[-1] / 2) / (L[-1] / 2)
        z = (size[1] * (1 - 0.45 * k ** 2)) * (1 + vary * r.uniform(-1, 1))
        w = size[0] * (1 - 0.25 * k ** 2)
        dn = np.array([0, 0, -1.0 if upper else 1.0])
        p = p - out * inset - dn * 0.004
        for t in lv:
            wt = w * (1 - t) ** 0.85 + 0.0006
            q = p + dn * z * t + out * (lean * z * (t - t * t) * 1.2 - rake * z * t) + np.array([0, 1, 0]) * 0.18 * w * t
            vs.append(q + tan * (np.cos(ang) * wt / 2)[:, None] + out * (np.sin(ang) * (0.17 * w * (1 - t) + 0.0004))[:, None])
            tip.append(np.full(seg, t))
        for i in range(len(lv) - 1):
            for j in range(seg):
                a0, b0 = N + i * seg + j, N + i * seg + (j + 1) % seg
                f = [a0, b0, b0 + seg, a0 + seg]
                fs.append(f if upper else f[::-1])
        N += len(lv) * seg
    g = Geo(np.concatenate(vs), np.array(fs), None, tip=np.concatenate(tip), dens=0.8)
    # each tooth is closed enough for one volume test on all of them: same winding everywhere
    a, b, d = (g.v[g.f[:, i]] for i in (0, 1, 2))
    cen = np.repeat(g.v.reshape(n, -1, 3).mean(1), len(g.f) // n, 0)
    if (np.cross(b - a, d - a) * (a - cen)).sum() < 0:
        flip(g)
    g.rest = g.v.copy()
    g.jaw = np.zeros(len(g.v)) if upper else np.ones(len(g.v))
    return g


# ---------- fins ----------

def fin(body, name, rows, at, chord=(0, 1, 0), span=(0, 0, 1), thick=(0.03, 0.006), low=(9, 6), fine=False, res=0.0042, root='blend', fillet=0.035,
        bend=0.0, relief=None, follow=None, bones=None, dens=1.0):
    """One fin as a wing: rows (b, le, te) from root to tip. at = (x, u, z) of b = 0, le = 0. thick = root and tip thickness in metres.
    low = (rings, chord cells) of the game mesh. bend: metres the tip leaves the fin's plane. relief(a, b) -> metres on both sides.
    bones: None hangs it on `name`; or fn(h, a, b) -> {bone: weight}. Sets g.h (0 on the hull .. 1 at the tip), g.a, g.b."""
    R = np.asarray(rows, float)
    O = np.array([at[0], at[1] - body.u0, at[2]], float)
    ca, sa = (np.asarray(x, float) / np.linalg.norm(x) for x in (chord, span))
    sa = sa - ca * (ca @ sa)
    sa /= np.linalg.norm(sa)
    na = np.cross(ca, sa)
    b0, b1 = R[0, 0], R[-1, 0]
    ch = (R[:, 2] - R[:, 1]).max()
    nb, nc = (int((b1 - b0) / res), int(np.clip(ch / res, 24, 110))) if fine else low
    q = np.linspace(0, 1, nb + 1)
    q = 1 - (1 - q) ** 1.25 if root == 'blend' else 0.5 - 0.5 * np.cos(math.pi * (0.12 + 0.76 * q))
    q = (q - q[0]) / (q[-1] - q[0])
    c = 0.5 - 0.5 * np.cos(np.linspace(0, math.pi, nc + 1)) if not fine else 0.7 * (0.5 - 0.5 * np.cos(np.linspace(0, math.pi, nc + 1))) + 0.3 * np.linspace(0, 1, nc + 1)
    prof = np.clip((0.2969 * np.sqrt(c) - 0.126 * c - 0.3516 * c ** 2 + 0.2843 * c ** 3 - 0.1036 * c ** 4) / 0.12, 0, 1)
    col = np.concatenate([np.arange(nc + 1), np.arange(nc - 1, 0, -1)])       # +na side from the leading edge back, then the other side forward
    sgn = np.concatenate([np.ones(nc + 1), -np.ones(nc - 1)])
    sgn[[0, nc]] = 0
    m = len(col)

    def pt(b, extra=0.0):
        """Section at span b, one b per column."""
        r = pchip(R[:, 0], R[:, 1:], b)
        a = r[:, 0] + (r[:, 1] - r[:, 0]) * c[col]
        k = np.clip((b - b0) / (b1 - b0), 0, 1) if root == 'blend' else np.abs(b) / max(abs(b0), abs(b1))
        T = np.minimum(thick[0] + (thick[1] - thick[0]) * k ** 0.8, (r[:, 1] - r[:, 0]) * 0.3)
        y = np.maximum(T / 2 * prof[col], 0.0007) * sgn + bend * np.clip(b / b1, 0, 1) ** 2
        if relief is not None and fine:
            y = y + relief(a, b) * sgn
        lift = follow(a) if follow else 0.0
        return O + a[:, None] * ca + (b + lift)[:, None] * sa + y[:, None] * na, a
    rings, A, Bv, H = [], [], [], []
    if root == 'blend':
        p0, a0 = pt(np.zeros(m))
        surf = np.empty(m)
        for i in range(m):
            r = body.hit(p0[i] + sa * 0.5, -sa)
            surf[i] = (r[0] - p0[i]) @ sa if r else np.nan
        if np.isnan(surf).all():
            raise ValueError(f'fin {name}: its root never meets the hull; check at= and span=')
        ok = ~np.isnan(surf)
        surf[~ok] = np.interp(np.flatnonzero(~ok), np.flatnonzero(ok), surf[ok])
        sec = p0 - p0.mean(0)
        t = np.roll(sec, -1, 0) - np.roll(sec, 1, 0)
        out = np.cross(t, sa)
        out /= np.maximum(np.linalg.norm(out, axis=1, keepdims=True), 1e-9)
        out *= np.sign((out * na).sum(1) * sgn + ((out * ca).sum(1) * np.where(np.arange(m) == 0, -1, 1)) * (sgn == 0))[:, None]
        k = fillet * (1 - 0.55 * smooth(c[col], 0.75, 1.0))
        F, _ = pt(surf + k)
        C, aC = pt(surf)
        foot = np.empty_like(C)
        for i in range(m):
            p, nrm = body.near(C[i] + out[i] * k[i])
            foot[i] = p - nrm * 0.0008
        for w in np.linspace(0, 1, 9 if fine else 4)[:-1]:
            rings.append((1 - w) ** 2 * foot + 2 * w * (1 - w) * C + w * w * F)
            A.append(aC)
            Bv.append(surf + k * w * w)
            H.append(np.full(m, 0.06 * w * w))
        start = surf + k
    else:
        start = np.full(m, b0)
    for x in q:
        b = start + (b1 - start) * x
        p, a = pt(b)
        rings.append(p)
        A.append(a)
        Bv.append(b)
        H.append(0.06 + 0.94 * x + 0 * b if root == 'blend' else np.abs(b) / np.where(b < 0, abs(b0), abs(b1)))
    S = np.array(rings)
    n = len(S)
    I, J = [x.ravel() for x in np.meshgrid(np.arange(n - 1), np.arange(m), indexing='ij')]
    J1 = (J + 1) % m
    f = np.stack([I * m + J, I * m + J1, (I + 1) * m + J1, (I + 1) * m + J], 1)
    # atlas: each side is one island, true lengths along the chord and up the fillet
    e = np.linalg.norm(np.roll(S, -1, 1) - S, axis=2)
    lead = (S[:, 0] - O) @ ca
    up = ((S - O) @ sa).mean(1)
    st = np.linalg.norm(np.diff(S, axis=0), axis=2).mean(1)
    kf = n - len(q)
    for i in range(kf - 1, -1, -1):
        up[i] = up[i + 1] - st[i]
        lead[i] = lead[kf]
    left = np.concatenate([np.zeros((n, 1)), np.cumsum(e[:, :nc], 1)], 1)              # columns 0..nc
    right = np.concatenate([np.zeros((n, 1)), np.cumsum(e[:, ::-1][:, :m - nc], 1)], 1)  # columns m (= 0) back to nc
    x = np.where(np.arange(m + 1)[None] <= nc, np.pad(left, ((0, 0), (0, m - nc))), 0.0)
    xr = np.zeros((n, m + 1))
    xr[:, nc:] = right[:, ::-1]
    isl = J >= nc
    uvp = lambda i, j: np.stack([lead[i] + np.where(isl, xr[i, j] + 30, x[i, j]), up[i]], 1)
    uv = np.stack([uvp(I, J), uvp(I, J + 1), uvp(I + 1, J + 1), uvp(I + 1, J)], 1)
    fs, us = [f], [uv]
    for r in ([0] if root == 'open' else []) + [n - 1]:  # zip the tip
        j = np.arange(1, nc)
        A0, B0 = r * m + np.arange(nc + 1), r * m + np.concatenate([[0], np.arange(m - 1, nc, -1), [nc]])
        quad = [[A0[i], A0[i + 1], B0[i + 1], B0[i]] for i in range(1, nc - 1)]
        tri = [[A0[0], A0[1], B0[1], -1], [A0[nc - 1], A0[nc], B0[nc - 1], -1]]
        z = np.array(quad + tri)
        w = np.stack([(S.reshape(-1, 3)[np.maximum(z, 0)] - O) @ ca + 60 + r, (S.reshape(-1, 3)[np.maximum(z, 0)] - O) @ na], -1)
        fs.append(z if r else np.where(z[:, 3:] >= 0, z[:, ::-1], z[:, [2, 1, 0, 3]]))
        us.append(w if r else np.where((z[:, 3] >= 0)[:, None, None], w[:, ::-1], w[:, [2, 1, 0, 3]]))
    g = Geo(S.reshape(-1, 3), np.concatenate(fs), None, uv=np.concatenate(us), dens=dens)
    vol = np.cross(g.v[f[:, 1]] - g.v[f[:, 0]], g.v[f[:, 2]] - g.v[f[:, 0]])
    cen = np.repeat(S.mean(1), m, 0)[f[:, 0]]
    if (vol * (g.v[f[:, 0]] - cen)).sum() < 0:
        flip(g)
    g.rest = g.v.copy()
    g.h, g.a, g.b = (np.concatenate(z) for z in (H, A, Bv))
    r = pchip(R[:, 0], R[:, 1:], g.b)
    g.c = np.clip((g.a - r[:, 0]) / np.maximum(r[:, 1] - r[:, 0], 1e-6), 0, 1)  # 0 leading .. 1 trailing edge
    g.bones = bones(g.h, g.a, g.b) if bones else {name: smooth(g.h, 0.02, 0.5)}
    return g


def rays(n, spread=0.5, depth=0.0006):
    """relief= for fin(): soft fin rays that fan out from the root."""
    return lambda a, b: depth * np.sin((a - spread * b) * n) * smooth(b, 0.02, 0.1)


# ---------- small parts ----------

def eye(body, u, z, r, bulge=0.5, fine=False, look=0.0):
    """A glossy dome in the left flank (mirror() it). Paint it with iris(). bulge: share of the radius that stands proud."""
    p, n = body.side(u, z)
    n = n + np.array([0, -look, 0])
    n /= np.linalg.norm(n)
    up = np.array([0, 0, 1.0]) - n * n[2]
    up /= np.linalg.norm(up)
    sx = np.cross(up, n)
    k, m = (28, 64) if fine else (4, 14)
    th = np.linspace(0, math.radians(97), k + 1)[1:]
    a = np.arange(m) * 2 * math.pi / m
    c = p - n * r * (1 - bulge)
    d = np.stack([np.sin(th)[:, None] * np.cos(a), np.sin(th)[:, None] * np.sin(a), np.repeat(np.cos(th)[:, None], m, 1)], -1).reshape(-1, 3)
    v = np.concatenate([[c + n * r], c + r * (d[:, :1] * sx + d[:, 1:2] * up + d[:, 2:] * n)])
    I, J = [x.ravel() for x in np.meshgrid(np.arange(k - 1), np.arange(m), indexing='ij')]
    J1 = (J + 1) % m
    f = np.concatenate([np.stack([np.zeros(m, int), 1 + np.arange(m), 1 + (np.arange(m) + 1) % m, np.full(m, -1)], 1), np.stack([1 + I * m + J, 1 + (I + 1) * m + J, 1 + (I + 1) * m + J1, 1 + I * m + J1], 1)])
    ang = np.concatenate([[0], np.repeat(th, m)])
    pl = np.concatenate([[(0, 0)], np.stack([np.repeat(th, m) * np.cos(np.tile(a, k)), np.repeat(th, m) * np.sin(np.tile(a, k))], 1)]) * r
    g = Geo(v, f, None, uv=pl[np.maximum(f, 0)], dens=2.0)
    nrm = g.normals()
    if (nrm * (g.v - c)).sum() < 0:
        flip(g)
    g.rest, g.ang, g.pl = g.v.copy(), ang, pl / r
    g.jaw = np.zeros(len(v))
    return g


def iris(g, pupil=(0.16, 0.42), size=0.72, colour=('#ffd05a', '#c4761c'), white='#1b1d20'):
    """Paint an eye: pupil half axes (across, along) in radians, iris out to `size`, then the dark ball."""
    x, y = g.pl.T
    t = g.ang / size
    fibre = 0.12 * noise(np.stack([np.arctan2(y, x) * 9, t * 2, t * 0], 1), 4)
    c = ramp(t + fibre, (0.1, colour[0]), (0.75, colour[1]), (0.95, '#3a2008'), (1.05, white))
    c = over(c, '#050506', smooth(-np.hypot(x / pupil[0], y / pupil[1]), -1.12, -0.95))
    return paint(g, c, 0.08, 0.0)


def paint(g, col, rough=0.4, grain=1.0):
    n = len(g.v)
    g.col = np.broadcast_to(col, (n, 3)).copy()
    g.rgh, g.bmp = np.broadcast_to(rough, n).astype(float), np.broadcast_to(grain, n).astype(float)
    return g


def countershade(P, N, body, line=-0.1, soft=0.35, wave=0.12, seed=5):
    """0 belly .. 1 back: from height on the hull and the way the skin faces, with a ragged border. line: border, -1 belly .. 1 back."""
    a = body.at(P[:, 1] + body.u0)
    k = (P[:, 2] - a[:, 3]) / np.where(P[:, 2] > a[:, 3], a[:, 0] - a[:, 3], a[:, 3] - a[:, 1]).clip(0.01)
    t = 0.75 * k + 0.25 * N[:, 2] + wave * fbm(P * (7, 3.5, 7), seed, 4)
    return smooth(t, line - soft, line + soft)


def gills(us, z0, z1, lean=0.0, bow=0.6, lift=0.005, deep=0.009, w=0.011):
    """relief and mask for gill slits at u = us: fn(P, u) -> (metres, 0..1 slit). Each flap rises to a free edge, then drops."""
    def f(P, u):
        z = P[:, 2]
        zc, zh = (z0 + z1) / 2, (z1 - z0) / 2
        r, sl = np.zeros(len(P)), np.zeros(len(P))
        for i, g in enumerate(us):
            k = (z - zc) / (zh * (1 - 0.07 * i))
            on = 1 - smooth(np.abs(k), 0.8, 1.02)
            d = u - (g + lean * (z - zc) + bow * (z - zc) ** 2)
            r += on * np.where(d < 0, lift * np.exp(d / 0.024), -deep * np.exp(-((d - w * 0.4) / w) ** 2))
            sl = np.maximum(sl, on * np.exp(-((d - w * 0.35) / (w * 0.62)) ** 2))
        return r, sl
    return f


def strokes(lines, w=0.006, seed=9):
    """Scars: lines = [(side +1 left -1 right, u0, z0, u1, z1), ...] seen from the side; fn(P, u) -> 0..1 mask."""
    def f(P, u):
        o = np.zeros(len(P))
        for i, (sd, a, b, c, d) in enumerate(lines):
            q = np.stack([u - a, P[:, 2] - b], 1)
            e = np.array([c - a, d - b])
            L = np.linalg.norm(e)
            t = np.clip(q @ e / L ** 2, 0, 1)
            k = np.abs((q @ np.array([-e[1], e[0]])) / L - 0.02 * L * np.sin(t * 4 + i)) + 1e3 * ((q @ e / L ** 2 < 0) | (q @ e / L ** 2 > 1))
            o = np.maximum(o, np.exp(-(k / (w * (0.35 + 0.65 * np.sin(t * math.pi)))) ** 2) * (P[:, 0] * sd > 0))
        return o
    return f


def wrap(piece, bone):
    """(high geos, low geos) of a sea_lib Piece, all on one bone: a bell, a chain, barnacles. They keep their own materials."""
    for g in piece.hi + piece.lo:
        g.bones = {bone: np.ones(len(g.v))}
    return piece.hi, piece.lo


def hide(name='skin', grain=0.0007, streak=(110, 18, 110)):
    """The one skin material: colour, roughness and grain come from the painted attributes; pores and wet streaks are added here."""
    n = s.Net(name)
    col, rgh, bmp = n.attr('col', 1), n.attr('rgh'), n.attr('bmp')
    a, b, p = n.fbm(streak, 4), n.fbm(170, 3), n.cells(210)
    base = n.mix(col, n.mix(col, '#59606c', 1.0, 'MULTIPLY'), n.m('MULTIPLY', n.m('MULTIPLY', n.ss(b, 0.5, 0.72), 0.45), bmp))
    base = n.mix(base, n.mix(base, '#ffffff', 0.05), n.m('MULTIPLY', n.ss(a, 0.5, 0.75), n.m('MULTIPLY', bmp, 0.6)))
    near, wide = n.ao(0.04), n.ao(0.3, samples=8)
    base = n.mix(base, n.mix(base, '#4b4458', 1.0, 'MULTIPLY'), n.ss(near, 0.9, 0.2, 0, 0.8))
    rough = n.m('ADD', rgh, n.m('MULTIPLY', n.m('MULTIPLY', n.m('SUBTRACT', a, 0.5), 0.35), bmp))
    orm = n.node('CombineColor', {0: n.m('MULTIPLY', n.lerp(0.55, 1.0, wide), n.lerp(0.5, 1.0, near)), 1: rough, 2: 0.0})
    h = n.m('MULTIPLY', n.m('ADD', n.m('MULTIPLY', a, 0.5), n.m('ADD', n.m('MULTIPLY', b, 0.5), n.m('MULTIPLY', n.ss(p, 0.5, 0.1), 0.35))), bmp)
    df = n.node('BsdfDiffuse', {'Normal': n.node('Bump', {'Height': h, 'Distance': grain * 2, 'Strength': 1.0})})
    out, em = n.nt.nodes.new('ShaderNodeOutputMaterial'), n.nt.nodes.new('ShaderNodeEmission')
    s.MATS[name] = n.mat
    s.PASSES[n.mat.name] = dict(base=base, orm=orm, emit=None, normal=df, em=em, out=out, nt=n.nt)
    return n.mat


# ---------- rig ----------

def chain(body, front, back):
    """Spine bones along the hull. front / back: [(name, end u), ...] outward from the first name, the root, whose head is the origin.
    chain(b, [('Root', .95), ('Chest', .7), ('Neck', .5), ('Head', .05)], [('Tail1', 1.3), ...])"""
    mid = lambda u: Vector((0, u - body.u0, float(np.mean(body.at(min(u, body.L))[0, :2]))))
    out, root = {}, front[0][0]
    for part, par in ((front, None), (back, root)):
        u = body.u0
        for name, e in part:
            out[name] = (mid(u), mid(e), par)
            u, par = e, name
    return out


def pair(name, yaw=0.0, pitch=0.0, roll=0.0):
    return {name + 'L': (yaw, pitch, roll), name + 'R': (-yaw, pitch, -roll)}


def add(*poses):
    out = {}
    for p in poses:
        for k, v in p.items():
            out[k] = tuple(a + b for a, b in zip(out.get(k, (0, 0, 0)), v))
    return out


def mul(p, k):
    return {n: tuple(a * k for a in v) for n, v in p.items()}


class Rig:
    """Armature, weights and clips. spine = chain(...); extra = {name: (head, tail, parent)} in model metres."""

    def __init__(self, id, body, spine, extra):
        self.body, self.spine = body, list(spine)
        spec = {**spine, **{k: (Vector(a), Vector(b), p) for k, (a, b, p) in extra.items()}}
        self.names, self.root = list(spec), self.spine[0]
        ad = bpy.data.armatures.new(id.capitalize() + 'Rig')
        self.arm = bpy.data.objects.new(id.capitalize() + 'Rig', ad)
        bpy.context.scene.collection.objects.link(self.arm)
        bpy.context.view_layer.objects.active = self.arm
        self.arm.select_set(True)
        bpy.ops.object.mode_set(mode='EDIT')
        for n, (a, b, p) in spec.items():
            e = ad.edit_bones.new(n)
            e.head, e.tail, e.roll = a, b, 0.0
            if p:
                e.parent = ad.edit_bones[p]
        bpy.ops.object.mode_set(mode='OBJECT')
        self.R = {b.name: b.matrix_local.to_3x3() for b in ad.bones}
        self.span = {n: sorted((spine[n][0].y + body.u0, spine[n][1].y + body.u0)) for n in self.spine} if body else {}
        for pb in self.arm.pose.bones:
            pb.rotation_mode = 'QUATERNION'

    def weights(self, g):
        """(n, bones): spine by u with smooth overlaps, then g.bones and g.jaw on top."""
        W = np.zeros((len(g.v), len(self.names)))
        if self.body:
            o = sorted(self.spine, key=lambda n: self.span[n][0])
            c = np.array([sum(self.span[n]) / 2 for n in o])
            u = np.clip(getattr(g, 'rest', g.v)[:, 1] + self.body.u0, c[0], c[-1])
            i = np.clip(np.searchsorted(c, u, side='right') - 1, 0, len(c) - 2)
            t = smooth((u - c[i]) / (c[i + 1] - c[i]), 0, 1)
            ix = np.array([self.names.index(n) for n in o])
            r = np.arange(len(u))
            W[r, ix[i]], W[r, ix[i + 1]] = 1 - t, t
        for w in [getattr(g, 'bones', {}), {'Jaw': g.jaw} if np.any(getattr(g, 'jaw', 0)) else {}]:
            if w:
                W *= (1 - np.clip(sum(np.asarray(x) for x in w.values()), 0, 1))[:, None]
                for n, x in w.items():
                    W[:, self.names.index(n)] += x
        cut = np.sort(W, 1)[:, -4][:, None] if W.shape[1] > 4 else 0
        W = np.where((W >= cut) & (W > 1e-3), W, 0)
        if (W.sum(1) < 1e-6).any():
            raise RuntimeError('a vertex has no bone: give the geo g.bones')
        return W / W.sum(1, keepdims=True)

    def key(self, name, seconds, fn, loop=False):
        """Clip from fn(t 0..1) -> {bone: (yaw, pitch, roll), 'at': (x, y, z) of the root}. A loop must end where it starts."""
        n = round(seconds * FPS)
        act = bpy.data.actions.new(name)
        act.use_fake_user = True
        lib.assign(self.arm, act)
        last, first = {}, {}
        for f in range(n + 1):
            pose = fn(f / n)
            bad = set(pose) - set(self.names) - {'at'}
            if bad:
                raise KeyError(f'{name}: no bone {sorted(bad)}')
            for pb in self.arm.pose.bones:
                y, p, r = pose.get(pb.name, (0, 0, 0))
                m = Matrix.Rotation(y, 3, 'Z') @ Matrix.Rotation(p, 3, 'X') @ Matrix.Rotation(r, 3, 'Y')
                q = (self.R[pb.name].inverted() @ m @ self.R[pb.name]).to_quaternion()
                if pb.name in last and last[pb.name].dot(q) < 0:
                    q.negate()
                last[pb.name] = q
                pb.rotation_quaternion = q
                pb.keyframe_insert('rotation_quaternion', frame=f)
                if pb.name == self.root:
                    pb.location = self.R[pb.name].inverted() @ Vector(pose.get('at', (0, 0, 0)))
                    pb.keyframe_insert('location', frame=f)
                if f == 0:
                    first[pb.name] = q.copy()
        if loop:
            gap = max(first[k].rotation_difference(q).angle for k, q in last.items())
            if min(gap, 2 * math.pi - gap) > 1e-3:
                raise RuntimeError(f'{name}: the loop jumps by {gap:.3f} rad')
        act.frame_range = (0, n)
        act.use_frame_range = True
        return act

    def wave(self, t, amp, length, head=0.25, still=0.3):
        """Travelling body wave at phase t: the tail swings amp metres to each side, the point `still` (share of the length) hardly moves,
        the snout head * amp. length = wavelength in metres. The root turns but does not move, so the clip stays in place."""
        L = max(b for _, b in self.span.values())

        def x(u):
            k = u / L
            e = 0.06 + (0.94 * ((k - still) / (1 - still)) ** 2 if k > still else (head - 0.06) * ((still - k) / still) ** 2)
            return amp * e * math.sin(2 * math.pi * (t - u / length))
        yaw = {n: -math.atan((x(b) - x(a)) / (b - a)) for n, (a, b) in self.span.items()}
        par = {b.name: b.parent.name if b.parent else None for b in self.arm.data.bones}
        return {n: (yaw[n] - yaw.get(par[n], 0.0), 0.0, 0.0) for n in self.span}


def swim_clips(rig, length, idle, walk, run, tell, strike, attack=4 / 3, crouch=0.42, bite=0.7, gape_=0.5, fins=None, tail=(), lag=0.5, sink=0.2, roll=2.45,
               hit=0.45, death=2.4, shake=0.22):
    """The six clips. idle / walk / run = (seconds per tail beat, tail swing in metres). length = wavelength.
    tell = pose at the telegraph, strike = pose at the bite (both {bone: angles}); fins(t) -> small periodic fin pose laid over every swim clip;
    tail = caudal bones that trail the last spine bone. bite: the fraction at which the jaws shut. Returns the sidecar's attack block."""
    if abs(attack * FPS * bite - round(attack * FPS * bite)) > 1e-3:
        raise ValueError('attack * 30 * bite must be a whole frame')
    last = max(rig.span, key=lambda n: rig.span[n][1])
    fins = fins or (lambda t: {})
    jaw = lambda a: {'Jaw': (0, a, 0)} if 'Jaw' in rig.names else {}

    def body(t, amp):
        p = rig.wave(t, amp, length)
        sum_ = lambda q: sum(v[0] for k, v in q.items() if k.startswith(last[:4]))
        d = sum_(rig.wave(t - 0.14, amp, length)) - sum_(p)
        return add(p, {b: (lag * d, 0, 0) for b in tail})

    def cruise(name, sec, amp, bob, open_=0.0):
        beats = max(1, round((3.2 if name == 'idle' else 0) / sec))  # idle: several beats a loop, so the breath is slower than the tail
        rig.key(name, sec * beats, lambda t: {**add(body(t * beats, amp), fins(t), jaw(open_ * (0.5 - 0.5 * math.cos(2 * math.pi * t)))),
                                              'at': (0, 0, bob * math.sin(2 * math.pi * t))}, loop=True)
    cruise('idle', *idle, 0.02, 0.05)
    cruise('walk', *walk, 0.008, 0.02)
    cruise('run', *run, 0.004)

    def bitefn(t):
        w = knots(t, [(0, 0), (crouch * 0.7, 1), (crouch, 1), (crouch + (bite - crouch) * 0.55, 0), (1, 0)])
        k = knots(t, [(0, 0), (crouch, 0), (crouch + (bite - crouch) * 0.6, 1), (bite + 0.05, 1), (1, 0)])
        j = knots(t, [(0, 0), (crouch * 0.7, 0.1), (crouch, 0.14), (crouch + (bite - crouch) * 0.62, gape_), (bite - 0.02, gape_ * 0.8), (bite, 0.02), (1, 0)])
        sh = shake * math.sin((t - bite) / (1 - bite) * 2 * math.pi * 2) * knots(t, [(0, 0), (bite, 0), (bite + 0.08, 1), (1, 0)])
        amp = knots(t, [(0, 0.5), (crouch * 0.6, 0.12), (crouch, 0.12), (crouch + 0.1, 1.3), (bite, 1.0), (1, 0.5)]) * walk[1]
        o = body(t * 3, amp)
        front = [n for n in ('Neck', 'Head') if n in rig.names]
        return {**add(o, mul(tell, w), mul(strike, k), jaw(j), {n: (sh / len(front), 0, 0.3 * sh) for n in front}), 'at': (0, 0, 0.03 * w)}
    rig.key('attack', attack, bitefn)
    tails = [n for n in rig.span if rig.span[n][0] >= rig.body.u0 - 1e-6]
    fore = [n for n in rig.span if n not in tails]

    def ouch(t):
        i, j = knots(t, [(0, 0), (0.22, 1), (1, 0)]), knots(t, [(0, 0), (0.4, 1), (1, 0)])
        return {**add(body(t, walk[1] * 0.5), {n: (0.16 * i, -0.05 * i, 0.05 * i) for n in fore}, {n: (0.13 * j, 0, 0) for n in tails}, jaw(0.32 * i),
                      {rig.root: (-0.1 * i, 0, 0.22 * i)}, mul(strike, 0.25 * i)), 'at': (0, 0, -0.03 * i)}
    rig.key('hit', hit, ouch)

    def die(t):
        k = knots(t, [(0, 0), (0.12, 1), (0.42, 0.25), (1, 0)])
        limp = float(smooth(np.array(t), 0.2, 0.85))
        r = roll * float(smooth(np.array(t), 0.1, 0.78)) + 0.06 * math.sin(6 * t) * (1 - t)
        return {**add(mul(body(t * 3.0, run[1]), k), {n: (0.05 * limp + 0.12 * k, -0.035 * limp, 0) for n in tails}, {n: (0.06 * limp - 0.08 * k, -0.05 * limp, 0) for n in fore[1:]},
                      {rig.root: (0.12 * limp, -0.1 * limp, r)}, jaw(0.3 * k + 0.26 * limp), mul(tell, 0.25 * limp)),
                'at': (0, 0, 0.05 * math.sin(math.pi * min(t / 0.3, 1)) - sink * float(smooth(np.array(t), 0.25, 1.0)))}
    rig.key('death', death, die)
    return {'crouch': crouch, 'land': bite, 'travel': 0.0, 'peak': 0.0}


# ---------- forge ----------

def forge(id, hi, lo, rig, clips, stride, meta_bones, source, hinge=None, tris=14000, lod=3500, size=1024, orm=512, cage=0.009, depth=0.03, samples=12, cap_kb=1100,
          open_=0.5, margin=0.003, quality=92):
    """hi, lo: lists of Geos in the rest pose. clips(rig) -> the sidecar's attack block. stride = {'walk': m/s, 'run': m/s} at clip speed 1.
    meta_bones: root, head, neck, spine [], jaw. Bakes with the jaw open, exports full and LOD, packs, writes the sidecar row."""
    sk = s.MATS.get('skin') or hide()
    for g in hi + lo:
        g.mat = g.mat or sk
        if not hasattr(g, 'rest'):
            g.rest = g.v.copy()
    W = np.concatenate([rig.weights(g) for g in lo])
    rest = np.concatenate([g.v for g in lo])
    if hinge:
        gape(hi + lo, hinge, rig.body.u0, open_)
    low = s._object(id, lo, low=True)
    high = s._object('hi', hi)
    for k, w, d in (('col', 3, 0.8), ('rgh', 1, 0.5), ('bmp', 1, 0.0)):
        a = np.concatenate([np.asarray(getattr(g, k, np.full((len(g.v), w), d))).reshape(len(g.v), w) for g in hi]).astype(np.float32)
        at = high.data.attributes.new(k, 'FLOAT_VECTOR' if w == 3 else 'FLOAT', 'POINT')
        at.data.foreach_set('vector' if w == 3 else 'value', a.ravel())
    nh = lib.tris(high)
    hi.clear()
    log(f'{id}: high {nh} tris, low {lib.tris(low)} tris ({", ".join(str(int((g.f[:, 3] >= 0).sum() + len(g.f))) for g in lo)})')
    if lib.tris(low) > tris:
        raise RuntimeError(f'{lib.tris(low)} tris, budget {tris}: lower n, m or low=')
    fill = s._unwrap([low], margin)
    im = s.bake([high], low, size, orm, cage, depth, samples)
    bpy.data.objects.remove(high, do_unlink=True)
    me = low.data
    me.vertices.foreach_set('co', rest.astype(np.float32).ravel())
    me.materials.clear()
    me.materials.append(s.game_material(id, im))
    me.polygons.foreach_set('material_index', np.zeros(len(me.polygons), np.int32))
    for a in ('dens', 'nouv'):
        me.attributes.remove(me.attributes[a])
    me.update()
    for j, n in enumerate(rig.names):
        vg = low.vertex_groups.new(name=n)
        for w in np.unique(np.round(W[:, j][W[:, j] > 0], 3)):
            vg.add(np.flatnonzero(np.round(W[:, j], 3) == w).tolist(), float(w), 'REPLACE')
    low.parent = rig.arm
    low.modifiers.new('rig', 'ARMATURE').object = rig.arm
    raw = me.copy()
    s._shade(low)
    bpy.context.scene.render.fps = FPS
    attack = clips(rig)
    height = lib.height(rig.arm, low, 'idle')
    paths, count = [f'{lib.PUBLIC}/{id}.glb', f'{lib.PUBLIC}/{id}-lod.glb'], []
    lib.export_glb(paths[0], rig.arm, low, overwrite=True, image_quality=quality)
    count.append(lib.tris(low))
    low.data = raw
    lib.decimate(low, lod)
    s._shade(low)
    lib.cap_textures(low, {'base': 512, 'normal': 512, 'orm': 256})
    lib.export_glb(paths[1], rig.arm, low, overwrite=True, image_quality=78)
    count.append(lib.tris(low))
    lib.pack(*paths)
    kb = [round(os.path.getsize(p) / 1000) for p in paths]
    if kb[0] > cap_kb:
        raise RuntimeError(f'{paths[0]} is {kb[0]} KB, cap {cap_kb}')
    lib.write_meta(id, height=height, stride=stride, attack=attack, bones=meta_bones, tris=count, source=source, overwrite=True)
    rep = {'id': id, 'kb': kb, 'tris': count, 'joints': len(rig.names), 'atlas_fill': round(float(fill), 2), 'height': height, 'seconds': round(time.time() - s.T0), 'peak_mb': s.peak_mb()}
    log(json.dumps(rep))
    return rep


# ---------- sheet ----------

PAGE = r"""
const bb = new T.Box3().setFromObject(full), S = bb.getSize(new T.Vector3()), CZ = (bb.min.z + bb.max.z) / 2, R = S.length() / 2, LIFT = Math.max(0.75, -bb.min.y + 0.25)
for (const r of [full, lod]) if (r) { r.position.y = LIFT; r.traverse(o => { o.frustumCulled = false }); r.mix = new T.AnimationMixer(r) }
man.position.set(0, man.position.y, bb.max.z + 0.6); man.rotation.y = -Math.PI / 2; man.visible = false
const cam = new T.PerspectiveCamera(30, 1, 0.05, 500), marks = []
const pose = (r, clip, f) => { r.mix.stopAllAction(); const c = r.clips.find(c => c.name === clip); const a = r.mix.clipAction(c); a.setLoop(T.LoopOnce, 1); a.clampWhenFinished = true; a.reset().play(); r.mix.setTime(c.duration * Math.min(f, 0.9999)); r.updateMatrixWorld(true) }
async function shot(x, y, w, h, label, { az = 0, el = 8, k = 1, water = 1, clip = 'idle', f = 0, useLod = false, human = false, d = 0, tz = CZ, ty = LIFT, lens = 30 } = {}) {
  U.uWater.value = water; scene.fog = water ? new T.FogExp2(0x144b5a, 0.058) : null; scene.background = water ? new T.Color(0x144b5a) : null
  box.visible = !water; scene.environment = envs[water]
  sun.color.setHex(water ? 0xcdf6ff : 0xffeed2); hemi.color.setHex(water ? 0x9fe0dc : 0xdcecff); hemi.intensity = water ? 1.7 : 1.47; sun.castShadow = !water; gl.shadowMap.needsUpdate = true
  const r = useLod && lod ? lod : full; full.visible = r === full; if (lod) lod.visible = r === lod; man.visible = human
  pose(r, clip, f)
  cam.fov = lens; cam.aspect = w / h; const v = T.MathUtils.degToRad(lens) / 2, a = T.MathUtils.degToRad(az), e = T.MathUtils.degToRad(el)
  const half = Math.max((Math.abs(Math.sin(a)) * S.z + Math.abs(Math.cos(a)) * S.x) / 2 / cam.aspect, (S.y * Math.cos(e) + Math.sin(e) * (Math.abs(Math.cos(a)) * S.z + Math.abs(Math.sin(a)) * S.x)) / 2)
  const D = d || (half / Math.tan(v) * 1.12 + (Math.abs(Math.cos(a)) * S.z + Math.abs(Math.sin(a)) * S.x) * Math.cos(e) * 0.4) / k, t = new T.Vector3(0, ty, tz)
  cam.position.set(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)).multiplyScalar(D).add(t); cam.position.y = Math.max(cam.position.y, 0.12); cam.lookAt(t); cam.updateProjectionMatrix()
  gl.setViewport(x, H - y - h, w, h); gl.setScissor(x, H - y - h, w, h); gl.render(scene, cam); gl.getContext().finish(); marks.push([x, y, `${label}  ${D.toFixed(1)} m`]); await tick()
}
await tick()
const V = JSON.parse(decodeURIComponent('__V__')), HZ = bb.max.z
await shot(0, 0, 800, 400, 'side, noon', { az: 90, el: 4, water: 0 }); await shot(800, 0, 800, 400, 'three-quarter, noon', { az: 42, el: 16, water: 0, k: 1.6 })
await shot(0, 400, 400, 400, 'front', { az: 0, el: 2, k: 1.15 }); await shot(400, 400, 400, 400, 'top', { az: 90, el: 88, k: 1.08 }); await shot(800, 400, 400, 400, 'head', { az: 58, el: 4, tz: HZ - V.head, d: V.head * 4.6, water: 0 }); await shot(1200, 400, 400, 400, 'sea, 1.7 m figure', { az: 90, el: 6, human: true, d: 8, ty: 0.9, tz: CZ + 0.4 })
for (let i = 0; i < 4; i++) await shot(i * 400, 800, 400, 300, `${V.swim} ${i}/4`, { az: 90, el: 72, clip: V.swim, f: i / 4 })
await shot(0, 1100, 533, 500, `attack ${V.tell}: telegraph`, { az: 48, el: 4, clip: 'attack', f: V.tell, k: 1.4 }); await shot(533, 1100, 533, 500, `attack ${V.open}: widest`, { az: 40, el: -6, clip: 'attack', f: V.open, k: 1.45 })
await shot(1066, 1100, 267, 250, `attack ${V.bite}: bite`, { az: 60, el: 4, clip: 'attack', f: V.bite, k: 1.3 }); await shot(1333, 1100, 267, 250, 'death, end', { az: 60, el: 14, clip: 'death', f: 1, k: 1.3 })
await shot(1066, 1350, 267, 250, 'LOD', { az: 60, el: 10, useLod: true, k: 1.3 }); await shot(1333, 1350, 267, 250, 'sea 20 m, 2.6x lens', { az: 80, el: 4, d: 20, lens: 12 })
"""


def sheet(id, tell=0.42, bite=0.7, swim='walk', head=0.3, out=None, page=PAGE):
    """1600x1600 jpg of the SHIPPED files in view.html's light and water. head: metres from the snout to the middle of the close-up."""
    src = open(f'{s.ROOT}/tools/forge/view.html', encoding='utf-8').read()
    load = 'const r = (await loader.loadAsync(f)).scene,'
    a, b = src.find('const bb = new T.Box3()'), src.find("const c = document.createElement('canvas')")
    if min(a, b, src.find(load), src.find('H = 1200')) < 0:
        raise RuntimeError('view.html changed: swim_lib.sheet() no longer finds its marks')
    from urllib.parse import quote
    v = quote(json.dumps(dict(tell=tell, bite=bite, open=round(tell + (bite - tell) * 0.62, 2), swim=swim, head=head)))
    html = (src[:a] + page.replace('__V__', v) + src[b:]).replace('H = 1200', 'H = 1600').replace(load, 'const G = await loader.loadAsync(f), r = Object.assign(G.scene, { clips: G.animations }),').encode()
    base = s.http.server.SimpleHTTPRequestHandler

    class Page(base):
        def do_GET(self):
            if not self.path.startswith('/tools/forge/view.html'):
                return super().do_GET()
            self.send_response(200)
            self.send_header('Content-Type', 'text/html; charset=utf-8')
            self.send_header('Content-Length', str(len(html)))
            self.end_headers()
            self.wfile.write(html)
    was = s.DIR
    s.http.server.SimpleHTTPRequestHandler, s.DIR = Page, 'creatures'
    try:
        return s.sheet(id, out=out or f'{s.ROOT}/assets/deep-source/{id}-sheet.jpg')
    finally:
        s.http.server.SimpleHTTPRequestHandler, s.DIR = base, was


def check():
    """Geometry self-check without a bake: a mouth at the snout tip (barracuda) and a crest along a curved back (moray)."""
    b = Body([(0, 0, 0, 0, 0, 2, 2), (.05, .02, -.03, .02, 0, 2, 2), (.3, .06, -.06, .045, 0, 2, 2), (.8, .07, -.07, .05, 0, 2, 2), (1.2, .03, -.03, .015, 0, 2, 2)], 0.6)
    M = dict(front=-1, corner=0.17, curve=0, z0=-0.006, z1=-0.012, up=0.03, down=0.02, hinge=(0.19, -0.012))
    for fine, (n, m) in ((False, (50, 28)), (True, (260, 140))):
        h = skin(b, n, m)
        area = lambda g: np.linalg.norm(np.cross(g.v[g.f[:, 1]] - g.v[g.f[:, 0]], g.v[g.f[:, 2]] - g.v[g.f[:, 0]]), axis=1).sum()
        a0 = area(h)
        p = mouth(h, b, M, fine)
        assert abs(area(h) / a0 - 1) < 0.35 and h.f.max() < len(h.v) == len(h.jaw) and len(h.f) == len(h.uv) == len(h.dens)
        assert 0.02 < (h.jaw > 0.9).mean() < 0.4 and p.jaw.max() > 0.9 and p.jaw.min() == 0
        t = teeth(b, M, 20, (0.006, 0.012), fine=fine)
        c = fin(b, 'Crest', [(0, 0, .9), (.02, .03, .88), (.05, .08, .84)], at=(0, 0.25, 0.05), low=(3, 30), fine=fine, fillet=0.01, follow=lambda a: 0.02 * np.sin(a * 3))
        e = eye(b, 0.1, 0.01, 0.012, fine=fine)
        for g in (h, p, t, c, e, mirror(e)):
            assert np.isfinite(g.v).all() and (g.uv is None or np.isfinite(g.uv).all()), 'not finite'
        assert (h.normals()[:, 0] * np.sign(h.v[:, 0]) >= -1e-3)[np.abs(h.v[:, 0]) > 0.02].mean() > 0.98, 'hull faces inward'
    print('swim_lib check ok')


if __name__ == '__main__':
    check()
