"""Tideborn's sea kit: stone, wood, metal, coral and shell pieces with growth, sand and contact shade baked in.

A Piece is high geos plus the low geos they bake onto. Compose with +, place with at(), bend with warp(). Metres, z up, front = -y.

    @k.asset('chest', tris=5000, lod=[1150])
    def chest():
        box = s.block((1, .6, .4), s.mat('coral_stone', sand=.3), 1).at(z=.2)
        return s.nodes(base=box, lid=(lid, (0, .3, .4)))        # (piece, pivot)

Big places take two steps (see ballcourt.py): the asset '<id>-kit' returns s.kit(modules), each module baked once; then
s.assemble(id, puts, ..) sets the copies and writes <id>.glb and its LOD. Budgets, maps and export: kiln.json."""
import math

import numpy as np
import kiln as k


# ---------- numbers ----------

def noise(p, seed=0):
    """Gradient noise at points p (n,3), about -1..1."""
    return k.noise(k.P, seed=seed).at(p) * 1.15


def fbm(p, seed=0, octaves=4, gain=0.5):
    a = gain ** np.arange(octaves)
    return sum(a[o] * noise(p * 2.03 ** o, seed + o) for o in range(octaves)) / a.sum()


def smooth(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def _pid(seed):
    return float(np.random.default_rng(seed + 31).random())


def _unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


def turn(rx=0, ry=0, rz=0):
    """3 x 3 matrix: degrees about x, then y, then z."""
    (a, b, c), (d, e, f) = np.cos(np.radians((rx, ry, rz))), np.sin(np.radians((rx, ry, rz)))
    return np.array([[b * c, d * e * c - a * f, a * e * c + d * f], [b * f, d * e * f + a * c, a * e * f - d * c], [-e, d * b, a * b]])


# ---------- geometry ----------

class Geo:
    """v (n,3), f (m,4; -1 as 4th = triangle), uv (m,4,2) metres or None (= unwrapped at build), loc (n,3) texture space that follows
    the piece, cav (n,) 0..1 carved recess, tip (n,) 0..1 growth tip, sway (n,), dens = texel density, pid = pattern offset."""

    def __init__(self, v, f, mat, uv=None, loc=None, cav=None, tip=None, sway=None, pid=0.0, dens=1.0, full=False):
        self.v, self.f, self.mat, self.uv = np.asarray(v, float), np.asarray(f, np.int64), mat, uv
        n = len(self.v)
        self.loc = self.v.copy() if loc is None else loc
        self.cav, self.tip, self.sway = (np.zeros(n) if a is None else a for a in (cav, tip, sway))
        self.pid, self.dens, self.full = pid, dens, full

    def copy(self):
        return Geo(self.v.copy(), self.f, self.mat, self.uv, self.loc, self.cav, self.tip, self.sway, self.pid, self.dens, self.full)

    def normals(self):
        return k.mesh(self.v, self.f).n

    def push(self, d):
        """Displace along vertex normals by d (n,) metres."""
        self.v = self.v + self.normals() * np.asarray(d)[:, None]
        return self


def geo(mesh, mat, seed=0):
    """A kiln mesh as a Geo; its uv is left to the unwrapper."""
    f = np.asarray(mesh.f)
    return Geo(mesh.v, np.c_[f, np.full(len(f), -1)], mat, pid=_pid(seed))


class Piece:
    """High geos and the low geos they bake onto."""

    options = {}

    def __init__(self, hi=(), lo=()):
        self.hi, self.lo = list(hi), list(lo)

    def __add__(self, o):
        return Piece(self.hi + o.hi, self.lo + o.lo)

    def __radd__(self, o):  # so sum([...]) works
        return self if o == 0 else o + self

    def _map(self, fn):
        out = Piece([g.copy() for g in self.hi], [g.copy() for g in self.lo])
        for g in out.hi + out.lo:
            fn(g)
        return out

    def warp(self, fn):
        """Copy with v = fn(v) on every vertex; the texture space follows."""
        def f(g):
            g.v = fn(g.v)
        return self._map(f)

    def at(self, x=0, y=0, z=0, rx=0, ry=0, rz=0, s=1):
        """Copy scaled by s (number or 3-tuple, no mirroring), rotated (degrees, x then y then z), then moved."""
        m = turn(rx, ry, rz)
        return self.warp(lambda v: (v * s) @ m.T + (x, y, z))

    def dens(self, q):
        """Copy with texel density q (0.4 for insides and backs)."""
        def f(g):
            g.dens = q
        return self._map(f)

    def part(self, **options):
        """The same piece with k.Part options for the node or module it becomes, e.g. .part(cage=0.1, depth=0.25, cull=False). Say it last:
        + and at() drop them."""
        p = Piece(self.hi, self.lo)
        p.options = options
        return p

    def full_only(self):
        """Copy that the LODs leave out: turns of a cord, small trim."""
        p = self._map(lambda g: None)
        for g in p.lo:
            g.full = True
        return p

    def hi_only(self):
        """Detail that only exists in the bake (rivets, tiny barnacles)."""
        return Piece(self.hi, [])

    def bounds(self):
        v = np.concatenate([g.v for g in self.hi + self.lo])
        return v.min(0), v.max(0)


def _box(xs, ys, zs):
    """Surface grid of a box from three coordinate lists: unique lattice points, outward quads, one UV chart per side."""
    ax = [np.asarray(a, float) for a in (xs, ys, zs)]
    n = [len(a) for a in ax]
    keys, uvs = [], []
    for a in range(3):
        b, c = (a + 1) % 3, (a + 2) % 3
        for side in (0, 1):
            B, C = (q.ravel() for q in np.meshgrid(np.arange(n[b] - 1), np.arange(n[c] - 1), indexing='ij'))
            q, u = [], []
            for db, dc in [(0, 0), (1, 0), (1, 1), (0, 1)][::1 if side else -1]:
                i = [None] * 3
                i[a], i[b], i[c] = np.full(len(B), (n[a] - 1) * side), B + db, C + dc
                q.append((i[0] * n[1] + i[1]) * n[2] + i[2])
                u.append(np.stack([ax[b][B + db] * (1 if side else -1) + 20 * (2 * a + side), ax[c][C + dc]], 1))
            keys.append(np.stack(q, 1))
            uvs.append(np.stack(u, 1))
    f = np.concatenate(keys)
    un, inv = np.unique(f, return_inverse=True)
    v = np.stack([ax[0][un // (n[1] * n[2])], ax[1][un // n[2] % n[1]], ax[2][un % n[2]]], 1)
    return v, inv.reshape(f.shape), np.concatenate(uvs)


def _round(p, h, r):
    q = np.clip(p, -(h - r), h - r)
    d = p - q
    L = np.linalg.norm(d, axis=1, keepdims=True)
    n = d / np.maximum(L, 1e-9)
    return np.where(L > 1e-9, q + n * r, p), n


SIDES = {'+x': (0, 1), '-x': (0, -1), '+y': (1, 1), '-y': (1, -1), '+z': (2, 1), '-z': (2, -1)}


def block(size, mat, seed=0, r=0.012, wear=0.004, chips=0.012, relief=None, side='-y', cuts=(1, 1, 1), res=0.0075, long=False, stretch=1.0):
    """Rounded block with soft wobble (`wear` m) and chipped edges (`chips` m), centred on the origin.
    relief(a, b) -> depth 0..1 times `relief.depth` m (default 0.008) is carved on `side`; a, b are the in-plane metres.
    low: rounded box, `cuts` inner segments per axis (108 tris at 1,1,1), or the places of the cuts: where a wall stands on it,
    so that the visible rim stays and the covered middle goes; long=True: 8-sided prism along x (28 + 16*cuts[0] tris)."""
    h = np.asarray(size, float) / 2
    r = min(r, h.min() * 0.95)
    off = np.random.default_rng(seed).uniform(-40, 40, 3)

    def wob(p):
        return wear * fbm((p + off) * 5.0, seed, 3)
    p, f, _ = _box(*[np.linspace(-a, a, int(np.clip(math.ceil(2 * a / (res * (stretch if i == 0 else 1))), 4, 420)) + 1) for i, a in enumerate(h)])
    v, n = _round(p, h, r)
    d = wob(p)
    if chips:
        e = 1 - smooth(np.sort(h - np.abs(p), axis=1)[:, 1], 0, chips * 2.2)
        d = d - chips * e * np.clip(fbm((p + off) * 22, seed + 5, 3) * 1.8 - 0.15, 0, 1) - chips * 0.12 * e
    cav = np.zeros(len(p))
    if relief:
        a, sg = SIDES[side]
        i, j = [q for q in range(3) if q != a]
        cav = np.clip(relief(p[:, i], p[:, j]), 0, 1) * smooth(n[:, a] * sg, 0.75, 0.98)
        d = d - cav * getattr(relief, 'depth', 0.008)
    g = Geo(v + n * d[:, None], f, mat, loc=p + off, cav=cav, pid=_pid(seed))
    if long:
        c, (hx, hy, hz) = r * 0.8, h
        sec = [(-hy + c, -hz), (hy - c, -hz), (hy, -hz + c), (hy, hz - c), (hy - c, hz), (-hy + c, hz), (-hy, hz - c), (-hy, -hz + c)]
        lo = _loft(np.array([[(x, y, z) for y, z in sec] for x in np.linspace(-hx, hx, cuts[0] + 2)]), mat)
    else:
        c = r * 0.9
        q, f, uv = _box(*[np.concatenate([[-a], np.linspace(-a + c, a - c, i + 1) if np.ndim(i) == 0 else [-a + c, *i, a - c], [a]]) for a, i in zip(h, cuts)])
        lo = Geo(_round(q, h, c)[0], f, mat, uv=uv)
    q = np.clip(lo.v, -h, h)
    lo.v = lo.v + _round(q, h, r)[1] * wob(q)[:, None]
    return Piece([g], [lo])


def plank(L, W, T, mat, seed=0, cuts=2, splits=2, wear=0.004, chips=0.008, r=0.006, res=0.005, grain=0.0016, relief=None, side='-y'):
    """Board along x (L long, W wide in z, T thick in y): raised grain, end splits, wavy worn edges."""
    P = block((L, T, W), mat, seed, r=r, wear=wear * 0.4, chips=chips, relief=relief, side=side, cuts=(cuts, 1, 1), res=res, long=True, stretch=1.0 if relief else 2.6)
    rng = np.random.default_rng(seed + 11)
    g = P.hi[0]
    x, z = g.v[:, 0], g.v[:, 2]
    d = grain * (np.abs(noise(np.stack([x * 2.2, g.v[:, 1] * 24, z * 60], 1) + rng.uniform(-30, 30, 3), seed)) - 0.35) * 1.8 * (1 - 0.6 * g.cav)
    for _ in range(splits):
        end, z0, ln = rng.choice([-1, 1]), rng.uniform(-0.36, 0.36) * W, rng.uniform(0.08, 0.26) * L
        near = np.clip(1 - (L / 2 - x * end) / ln, 0, 1)
        d = d - np.sqrt(near) * min(0.009, T * 0.4) * np.exp(-((z - z0 - 0.008 * noise(np.stack([x * 9, x * 0, x * 0 + z0 * 50], 1), seed + 3)) / (0.0012 + 0.0035 * near)) ** 2)
    g.push(d)
    o = rng.uniform(-20, 20)

    def wavy(v):
        x, y, z = v.T
        return np.stack([x, y + noise(np.stack([x * 1.6 + o, x * 0, x * 0], 1), seed + 9) * wear * 1.2,
                         z + np.abs(z) / (W / 2) * noise(np.stack([x * 2.6 + o, np.sign(z) * 3.1, z * 0], 1), seed + 4) * wear * 1.6], 1)
    return P.warp(wavy)


def _loft(rings, mat, closed=False, caps=True, chart=None, arc=None, loop=True):
    """Skin (n, m, 3) rings (counter-clockwise seen from the end). chart: metres of length per UV island. loop=False: open strip.
    arc: measure v along the skin, not along the centre line (discs, domes)."""
    n, m = rings.shape[:2]
    I, J = (a.ravel() for a in np.meshgrid(np.arange(n if closed else n - 1), np.arange(m if loop else m - 1), indexing='ij'))
    J1, I1 = (J + 1) % m, (I + 1) % n
    fs = [np.stack([I * m + J, I * m + J1, I1 * m + J1, I1 * m + J], 1)]
    step = np.linalg.norm(np.roll(rings, -1, 0) - rings, axis=2).mean(1) if arc else np.linalg.norm(np.roll(rings.mean(1), -1, 0) - rings.mean(1), axis=1)
    U = np.concatenate([[0], np.cumsum(np.linalg.norm(np.roll(rings, -1, 1) - rings, axis=2).mean(0))])
    V = np.concatenate([[0], np.cumsum(step)])
    off = np.floor(V[I] / chart) * 20 if chart else np.zeros(len(I))
    us = [np.stack([np.stack([U[J + a] + off, V[I + b]], 1) for a, b in ((0, 0), (1, 0), (1, 1), (0, 1))], 1)]
    if caps and loop and not closed:
        for e, ring_, to in ((0, rings[0], rings[1]), (1, rings[-1], rings[-2])):
            c = ring_ - ring_.mean(0)
            a = _unit(c[0])
            b = np.cross(_unit(ring_.mean(0) - to.mean(0)), a)
            w = np.stack([c @ a, c @ b], 1) - (30 + 20 * e, 7)
            t = np.array([(0, i, i + 1) if e else (i + 1, i, 0) for i in range(1, m - 1)])
            fs.append(np.c_[t + (n - 1) * m * e, np.full(len(t), -1)])
            us.append(np.concatenate([w[t], np.zeros((len(t), 1, 2))], 1))
    return Geo(rings.reshape(-1, 3), np.concatenate(fs), mat, uv=np.concatenate(us))


def slab(poly, t, m, seed):
    """Board cut to a (y, z) outline, thickness t along x."""
    hi = resample(np.c_[np.concatenate([poly, poly[:1]]), np.zeros(len(poly) + 1)], 140)[:-1, :2]
    c = poly.mean(0)
    out = []
    for pr, ins in ((hi, (0.0, 0.004, 0.006)), (poly, (0.0,))):
        rings = []
        for x in np.linspace(-t / 2, t / 2, 9 if len(ins) > 1 else 2):
            e = min(abs(x + t / 2), abs(x - t / 2))
            q = pr if len(ins) < 2 else c + (pr - c) * (1 - 0.018 * (1 - smooth(e, 0, 0.006)))
            rings.append(np.stack([np.full(len(q), x), q[:, 0], q[:, 1]], 1))
        g = _loft(np.array(rings), m)
        g.loc = g.v[:, [1, 0, 2]] + seed
        g.pid = 0.37
        out.append(g)
    return Piece(out[:1], out[1:])


def curve(pts, n):
    """Smooth path through control points, n samples evenly spaced along the length."""
    return k.curve(pts, n)


def resample(p, n):
    return k.resample(p, n)


def sweep(path, section, mat, radius=1.0, up=None, closed=False, caps=True, chart=0.7, twist=0.0):
    """Sweep a counter-clockwise 2D section (k,2) along path (n,3). radius: number or (n,). up: fixes the section's +y side
    (straps, bands); without it the frame turns as little as possible (rope, branches). Section x axis = tangent-left. twist: radians."""
    p, q = np.asarray(path, float), np.asarray(section, float)
    _, right, top = k.frames(p, up, closed)
    a = np.linspace(0, twist, len(p))[:, None]
    x, y = q[:, 0] * np.cos(a) - q[:, 1] * np.sin(a), q[:, 0] * np.sin(a) + q[:, 1] * np.cos(a)
    R = np.broadcast_to(np.asarray(radius, float), (len(p),))[:, None, None]
    return _loft(p[:, None] + (y[..., None] * top[:, None] - x[..., None] * right[:, None]) * R, mat, closed, caps, chart)


def ring(n, r=1.0):
    return k.circle(r, n)


def tube(path, radius, mat, seed=0, lo_seg=6, lo_steps=6, hi_seg=20, bumps=0.0, freq=20.0, res=0.006, tip=False, chart=0.7, closed=False, caps=True):
    """Round branch or pole through control points; radius a number or one value per control point. bumps: noise height in m."""
    path = np.asarray(path, float)
    L = np.linalg.norm(np.diff(path, axis=0), axis=1).sum()
    rad = np.broadcast_to(np.asarray(radius, float), (len(path),))
    out = []
    for n, m, grow in ((int(np.clip(L / res, 6, 500)), hi_seg, 1.0), (lo_steps + 1, lo_seg, 1.04)):
        P = resample(np.concatenate([path, path[:1]]), n + 1)[:-1] if closed else curve(path, n)
        r = np.interp(np.linspace(0, 1, n), np.linspace(0, 1, len(rad)), rad)
        g = sweep(P, ring(m), mat, r * grow, closed=closed, chart=chart, caps=caps)
        u, c = np.repeat(np.linspace(0, 1, n), m), np.tile(ring(m) * r.mean(), (n, 1))
        g.loc = np.c_[u * L, c] + _pid(seed) * 37
        if tip:
            g.tip = u
        if bumps:
            g.push(bumps * fbm(g.v * freq, seed, 3))
        g.pid = _pid(seed)
        out.append(g)
    return Piece(out[:1], out[1:])


def rope(path, r, mat, seed=0, lo_seg=5, lo_steps=8, strands=3, lay=7.0, closed=False, hi_seg=9):
    """Laid cord along a dense or control path: high = twisted strands, low = one tube. lay: strand pitch in radii."""
    path = np.asarray(path, float)
    m = k.rope(path, r, strands, lay, hi_seg, closed)
    g = geo(m, mat, seed)
    g.loc = np.asarray(m['loc'])[:, [2, 0, 1]]  # the fibre material runs along x
    P = resample(np.concatenate([path, path[:1]]) if closed else path, lo_steps + 1)
    return Piece([g], [sweep(P[:-1] if closed else P, ring(lo_seg), mat, r, closed=closed)])


def rrect(w, t, r=None, n=3):
    """Rounded-rectangle section w wide (x), t thick (y), its underside at y=0; starts at the lower right corner."""
    r = min(w, t) * 0.45 if r is None else r
    a = np.radians(np.linspace(-90, 0, n))
    return np.concatenate([np.stack([x + r * np.cos(a + q), y + r * np.sin(a + q)], 1) for x, y, q in
                           ((w / 2 - r, r, 0), (w / 2 - r, t - r, np.pi / 2), (-w / 2 + r, t - r, np.pi), (-w / 2 + r, r, np.pi * 1.5))])


def rivet(mat, r=0.011, h=0.006):
    """Domed rivet on the z=0 plane, bake detail only."""
    a = np.linspace(0, np.pi / 2, 6)
    return lathe(np.stack([r * np.cos(a), h * np.sin(a)], 1), mat, hi_seg=14, soften=0).hi_only()


def band(path, w, t, mat, up, seed=0, rivets=0.0, rivet_r=0.011, dents=0.0015):
    """Metal strap lying on a surface: path = centre line on that surface, up = its outward normal (3,) or (n,3) per point.
    rivets: spacing in m (0 = none). The low follows the given path points, so give rounded corners 3 points."""
    path = np.asarray(path, float)
    U = np.broadcast_to(np.asarray(up, float), path.shape)
    L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])

    def on_path(x, q):
        return np.stack([np.interp(x, L, q[:, i]) for i in range(3)], 1)
    x = np.linspace(0, L[-1], int(np.clip(L[-1] / 0.005, 8, 700)))
    sec = rrect(w, t)
    top = np.stack([np.linspace(sec[5, 0], sec[6, 0], 12), np.full(12, t)], 1)[1:-1]
    g = sweep(on_path(x, path), np.concatenate([sec[:6], top, sec[6:]]), mat, up=on_path(x, U), chart=None)
    g.loc, g.pid = g.v + _pid(seed) * 30, _pid(seed)
    g.push(dents * fbm(g.v * 14, seed, 3) - dents * 1.5 * np.clip(fbm(g.v * 45, seed + 2, 2) - 0.25, 0, 1))
    c = min(w, t) * 0.3
    out = Piece([g], [sweep(path, [(w / 2, 0), (w / 2, t - c), (w / 2 - c, t), (-w / 2 + c, t), (-w / 2, t - c), (-w / 2, 0)], mat, up=U)])
    if rivets:
        s = np.linspace(w / 2, L[-1] - w / 2, max(2, round((L[-1] - w) / rivets) + 1))
        for c0, n in zip(on_path(s, path), on_path(s, U)):
            out += on(rivet(mat, rivet_r, rivet_r * 0.55), c0 + n * t * 0.9, n)
    return out


def _frame(n):
    """3 x 3 matrix whose z column is n."""
    z = _unit(np.asarray(n, float))
    x = _unit(np.cross((0, 0, 1.0), z)) if abs(z[2]) < 0.9999 else np.array((1.0, 0, 0))
    return np.stack([x, np.cross(z, x), z], 1)


def on(piece, p, n, spin=0.0, s=1.0):
    """Stand a z-up piece on point p with its z along normal n, spun (degrees) about it."""
    m = _frame(n) @ turn(rz=spin)
    return piece.warp(lambda v: (v * s) @ m.T + p)


def lathe(profile, mat, seed=0, lo_seg=12, hi_seg=96, disp=None, soften=2, res=0.004, lo_profile=None, lo_push=True):
    """Turn (r, z) points about z; listed bottom to top on the outside (outward normals), then down the inside for hollow forms.
    disp(theta, s, v) -> metres, s = metres along the profile. low uses lo_profile or the same points."""
    pr = np.asarray(profile, float)

    def build(q, m, disp):
        q = np.maximum(q, (1e-5, -np.inf))
        a = np.arange(m + 1) * 2 * math.pi / m
        R = np.stack([np.outer(q[:, 0], np.cos(a[:-1])), np.outer(q[:, 0], np.sin(a[:-1])), np.repeat(q[:, 1:], m, 1)], 2)
        g = _loft(R, mat, caps=False, arc=True)
        # flat, disc-like runs get planar UVs, walls unrolled ones; a new island at each hard profile corner
        d = np.diff(q, axis=0)
        s = np.concatenate([[0], np.cumsum(np.linalg.norm(d, axis=1))])
        ch = np.concatenate([[0], np.cumsum(np.abs(np.diff(np.unwrap(np.arctan2(d[:, 1], d[:, 0])))) > math.radians(48))]).astype(int)
        runs = [ch == c for c in range(ch[-1] + 1)]
        flat = np.array([np.abs(d[c, 1]).sum() < 0.6 * np.abs(d[c, 0]).sum() for c in runs])[ch]
        rm = np.array([(q[:-1, 0][c].mean() + q[1:, 0][c].mean()) / 2 for c in runs])[ch]
        I, J = np.repeat(np.arange(len(d)), m), np.tile(np.arange(m), len(d))
        uv = []
        for dj, di in ((0, 0), (1, 0), (1, 1), (0, 1)):
            th, rr = a[J + dj], q[I + di, 0]
            uv.append(np.where(flat[I][:, None], np.stack([np.cos(th) * rr, np.sin(th) * rr * -np.sign(d[I, 0])], 1), np.stack([th * rm[I], s[I + di]], 1)) + np.stack([ch[I] * 20.0, ch[I] * 0], 1))
        g.uv, g.loc, g.pid = np.stack(uv, 1), g.v + _pid(seed) * 23, _pid(seed)
        if disp:
            g.push(disp(np.tile(a[:-1], len(q)), np.repeat(s * total / max(s[-1], 1e-9), m), g.v))
        return g
    hp = pr
    for _ in range(soften):  # Chaikin
        a, b = hp[:-1], hp[1:]
        hp = np.concatenate([hp[:1], np.stack([a * 0.75 + b * 0.25, a * 0.25 + b * 0.75], 1).reshape(-1, 2), hp[-1:]])
    total = np.linalg.norm(np.diff(hp, axis=0), axis=1).sum()
    if soften:
        hp = resample(hp, int(np.clip(total / res, len(pr), 400)))
    return Piece([build(hp, hi_seg, disp)], [build(pr if lo_profile is None else np.asarray(lo_profile, float), lo_seg, disp if lo_push else None)])


def plug(mat, r, depth, top=0.0):
    """Bake-only disc of matter under a loose coin: kiln bakes the surface nearest the low one, so a tilted coin with air under it
    shows the dark bed through. A solid of its own, so that the coin stays thin to the wear, which looks through it."""
    return lathe([(0, -depth), (r * 0.99, -depth), (r * 0.99, top), (0, top)], mat, hi_seg=20, soften=0).hi_only()


def _tris(geos):
    return k.join([k.mesh(g.v, g.f, tip=g.tip, cav=g.cav) for g in geos])


def fuse(geos, voxel, mat):
    """Voxel union of overlapping geos into one skin (branching corals); tip is carried over from the nearest source face."""
    src = _tris(geos)
    g = geo(src.remesh(voxel), mat)
    g.tip = np.asarray(src['tip'])[np.asarray(src.f)[k.query(src).nearest(g.v)[1]]].mean(1)
    return g


def lowpoly(g, tris, voxel=None):
    """Reduced copy of one high geo, or of a list of them as one skin (no UVs: they are unwrapped at build)."""
    if isinstance(g, Geo):
        g = [g]
    m = _tris(g)
    return geo((m.remesh(voxel) if voxel else m).decimate(tris), g[0].mat)


# ---------- organic builders ----------

def drift(size, mat, seed=0, lo=(14, 6), lumps=0.25, power=2.0):
    """Low heap (sand drift, silt, treasure bed) on z=0: size = (x, y, height); power 4 = flat top, steep rim."""
    out = []
    for a, b in ((90, 60), lo):
        r, th = np.maximum(np.linspace(1, 0, b + 1), 1e-4)[:, None], np.arange(a) * 2 * math.pi / a
        w = r * (1 + 0.18 * noise(np.stack([np.cos(th) * 1.4, np.sin(th) * 1.4, th * 0 + seed], 1), seed))
        V = np.stack([np.cos(th) * w * size[0] / 2, np.sin(th) * w * size[1] / 2, np.repeat(size[2] * (1 - r ** power) ** 1.3, a, 1)], 2)
        V[..., 2] *= 1 + lumps * noise(V.reshape(-1, 3) * (3 / max(size[0], 0.1)) + seed, seed + 1).reshape(V.shape[:2])
        g = _loft(V, mat, caps=False, arc=True)
        g.uv, g.pid = g.v[g.f][..., :2], _pid(seed)
        out.append(g)
    return Piece(out[:1], out[1:])


def coral_branch(h, mat, seed=0, levels=4, r=0.028, spread=34, lo_tris=700, stems=3, flat=1.0, voxel=None):
    """Staghorn-like colony, h tall, on z=0. flat < 1 squeezes it into a fan plane (y)."""
    rng, segs = np.random.default_rng(seed), []

    def grow(p, d, L, rad, lev):
        q = p + d * L
        g = sweep(curve([p, (p + q) / 2 + rng.normal(size=3) * L * 0.07, q], 9), ring(10), mat, np.linspace(rad, rad * 0.72, 9))
        g.tip = np.repeat(np.linspace(1 - (lev + 1) / (levels + 1), 1 - lev / (levels + 1), 9), 10)
        segs.append(g)
        if not lev:
            c = lathe([(rad * 0.72, 0), (rad * 0.62, rad * 0.5), (0, rad * 0.8)], mat, hi_seg=10, soften=1).hi[0]
            c.v, c.tip = c.v @ _frame(d).T + q, np.ones(len(c.v))
            segs.append(c)
            return
        for i in range(2 if rng.random() < 0.72 else 3):
            ax = rng.normal(size=3)
            ax = _unit(ax - d * (ax @ d))
            a = math.radians(rng.uniform(0.55, 1.2) * spread)
            grow(q, _unit(d * math.cos(a) + ax * math.sin(a) + (0, 0, 0.18)), L * rng.uniform(0.7, 0.92), rad * 0.74, lev - 1)
    for i in range(stems):
        a = i * 2 * math.pi / stems + rng.uniform(0, 1)
        grow(np.array([math.cos(a), math.sin(a), 0]) * r * 0.8, _unit(np.array([math.cos(a) * 0.55, math.sin(a) * 0.55, 1.0])), h * 0.33, r, levels - 1)
    foot = geo(k.sphere((r * 3, r * 3, r * 1.6)), mat)  # a closed heap: the voxel union needs an inside
    foot.v = foot.v * (1 + 0.18 * noise(foot.v / r * 0.5 + seed, seed))[:, None]
    foot.v[:, 2] = np.maximum(foot.v[:, 2], 0)
    segs.append(foot)
    top = max(g.v[:, 2].max() for g in segs)
    for g in segs:
        g.v = g.v * (h / top, h / top * flat, h / top)
    g = fuse(segs, voxel or max(0.0035, h / 110), mat)
    low = lowpoly(g, lo_tris)
    low.tip = np.clip(low.v[:, 2] / h, 0, 1)
    g.push(0.0016 * noise(g.v * 160, seed) + 0.002 * noise(g.v * 40, seed + 1))
    return Piece([g], [low])


def coral_brain(size, mat, seed=0, ridge=0.007, pitch=0.022, lo=(14, 7), hi=(420, 210)):
    """Meandering brain-coral dome on z=0; size = (x, y, height)."""
    out, off = [], np.random.default_rng(seed).uniform(-9, 9, 3)
    s = np.asarray(size, float) * (0.5, 0.5, 1)
    for a, b in (hi, lo):
        e, th = np.linspace(-0.12, 1, b + 1)[:, None] * math.pi / 2, np.arange(a) * 2 * math.pi / a
        c = np.maximum(np.cos(e), 1e-4)
        g = _loft(np.stack([np.cos(th) * c * s[0], np.sin(th) * c * s[1], np.repeat(np.maximum(np.sin(e), 0) * s[2] - 0.02 * (e < 0), a, 1)], 2), mat, caps=False, arc=True)
        g.push(0.10 * s.min() * noise(g.v * 0.9 / s.min() + off, seed))
        if not out:
            q = g.v + 0.35 * pitch * np.stack([noise(g.v * 1.1 / pitch / 3 + o, seed + o) for o in (3, 5, 8)], 1)
            g.cav = smooth(-np.sin(fbm(q / pitch / 2.6, seed + 2, 2) * 13), -0.35, 0.75)  # folded contour lines read as meanders
            g.tip = 1 - g.cav
            g.push(-ridge * g.cav)
        else:
            g.uv = None
        g.pid = _pid(seed)
        out.append(g)
    return Piece(out[:1], out[1:])


def sponge_tubes(h, mat, seed=0, n=5, r=0.05, lo_seg=8, hi_seg=72, res=0.004):
    """Cluster of open tube sponges on z=0, tallest h."""
    rng, out = np.random.default_rng(seed), Piece()
    for i in range(n):
        H, R = h * (1 if i == 0 else rng.uniform(0.4, 0.85)), r * rng.uniform(0.8, 1.15)
        pr = np.array([(0.62, 0), (0.8, 0.3), (0.95, 0.75), (1.04, 0.95), (0.95, 1), (0.76, 0.97), (0.66, 0.8), (0.45, 0.5), (0, 0.45)]) * (R, H)
        p = lathe(pr, mat, seed + i, lo_seg=lo_seg, hi_seg=hi_seg, res=res,
                  disp=lambda th, s, v: 0.10 * R * noise(v * 1.6 / R, seed + i) + 0.025 * R * np.sin(th * 9 + 2 * noise(v * 12, seed)))
        for g in p.hi + p.lo:
            g.tip = np.clip(g.v[:, 2] / H, 0, 1)
        a, lean, d = rng.uniform(0, 6.28), rng.uniform(0.1, 0.34) if i else 0.05, r * 1.5 * (i > 0)
        out += p.warp(lambda v: v + np.stack([math.cos(a) * (d + v[:, 2] * lean + v[:, 2] ** 2 * 0.3), math.sin(a) * (d + v[:, 2] * lean), v[:, 2] * 0], 1))
    return out


def sea_fan(w, h, mat, seed=0, r=0.009, card=(6, 8), bend=0.08):
    """Lacy gorgonian fan in the xz plane. Low = curved cards: give it a mat(.., cut=True, sided=True) and the asset cage=0.04."""
    rng, hi, n = np.random.default_rng(seed), [], 46
    for i, a in enumerate(np.radians(np.linspace(-62, 62, n) + rng.uniform(-1, 1, n))):  # radial veins with wobble, merging toward the stem
        t = np.linspace(0.06, rng.uniform(0.86, 1.0) * (1 - 0.12 * abs(a)), 26)
        aa = a * np.clip(t * 1.7, 0, 1) ** 0.6 + 0.035 * noise(np.stack([t * 9, t * 0 + i, t * 0], 1), seed)
        g = sweep(np.stack([np.sin(aa) * t * w * 0.62, 0 * t, np.cos(aa) * t * h * 0.98], 1), ring(6), mat, r * (0.34 + 0.75 * (1 - t) ** 2))
        g.tip = np.repeat(t, 6)
        hi.append(g)
    for q in np.linspace(0.16, 0.93, 30):  # cross links
        m = np.linspace(-1, 1, 150)
        aa = np.radians(62) * m * min(q * 1.7, 1) ** 0.6
        kk = q + 0.022 * noise(np.stack([m * 24, m * 0 + q * 40, m * 0], 1), seed + 2)
        run = np.flatnonzero(kk < 0.9 * (1 - 0.12 * np.abs(np.radians(62) * m)))
        if len(run) > 6:
            g = sweep(np.stack([np.sin(aa) * kk * w * 0.62, 0 * m, np.cos(aa) * kk * h * 0.98], 1)[run], ring(5), mat, r * 0.3)
            g.tip = np.full(len(g.v), q)
            hi.append(g)
    lo = _loft(np.array([[(x, 0, z) for x in np.linspace(-w * 0.58, w * 0.58, card[0] + 1)] for z in np.linspace(0, h, card[1] + 1)]), mat, caps=False, loop=False)
    fan = Piece(hi, [lo]) + tube([(0, 0, -0.01), (0.004, 0, h * 0.08), (0, 0, h * 0.2)], [r * 2.6, r * 1.7, r * 1.1], mat, seed, lo_seg=5, lo_steps=2)
    return sway(fan.warp(lambda v: v + np.stack([v[:, 0] * 0, bend * ((v[:, 0] / w) ** 2 * 4 + 0.6 * noise(np.stack([v[:, 0] * 3, v[:, 2] * 3, v[:, 0] * 0], 1), seed)), v[:, 0] * 0], 1)), h)


def kelp(h, mat, seed=0, blades=None, w=0.11, blade=0.5, r=0.009, lo_steps=7):
    """One kelp stipe with ruffled blades (default 9 per metre) on z=0; sway weight grows with height. Give it a mat(.., sided=True)."""
    rng, blades = np.random.default_rng(seed), blades or max(4, round(9 * h))
    ctl = np.array([(0.05 * h * math.sin(q * 2.2 + seed) * q, 0.05 * h * math.cos(q * 1.7 + seed) * q, h * q) for q in np.linspace(0, 1, 6)])
    out, C = tube(ctl, np.linspace(r, r * 0.45, 6), mat, seed, lo_seg=4, lo_steps=lo_steps, tip=True), curve(ctl, 200)
    for i in range(blades):
        q = 0.12 + 0.88 * (i + 0.5 * rng.random()) / blades
        p, az, L = C[min(int(q * 199), 199)], i * 137.5 + rng.uniform(-20, 20), blade * rng.uniform(0.75, 1.15) * (1.1 - 0.35 * q)
        geos = []
        for a, b in ((90, 15), (5, 2)):
            U, M = np.meshgrid(np.linspace(0, 1, a + 1), np.linspace(-1, 1, b + 1), indexing='ij')
            wd = w / 2 * np.sin(np.pi * np.clip(U * 0.93 + 0.05, 0, 1)) ** 0.7
            ruff = w * 0.16 * M ** 2 * np.sin(U * 26 + M * 2 + i) if a > 9 else 0
            V = np.stack([U * L * 0.72, M * wd, L * (0.45 * U - 0.62 * U ** 2) + ruff], 2)
            g = _loft(V, mat, caps=False, loop=False)
            g.tip, g.loc, g.pid = np.clip(q * 0.6 + U.ravel() * 0.4, 0, 1), V.reshape(-1, 3) + i * 3.0, _pid(seed + i)
            geos.append(g)
        out += Piece(geos[:1], geos[1:]).at(*p, rz=az)
    return sway(out, h)


def sway(piece, h, power=1.5):
    """Sway weight 0 at the root (z=0) to 1 at height h, shipped as the float attribute _SWAY (three.js: `_sway`)."""
    def f(g):
        g.sway = np.clip(g.v[:, 2] / h, 0, 1) ** power
    return piece._map(f)


def barnacles(mat, seed=0, n=7, r=0.014, area=0.05, hi_seg=30, rows=9):
    """Cluster of acorn barnacles on z=0. Bake detail when small; keep .lo (6-sided cones) above r=0.02."""
    rng, out = np.random.default_rng(seed), Piece()
    for i in range(n):
        R, a, d = r * rng.uniform(0.5, 1.2), rng.uniform(0, 6.28), area * math.sqrt(rng.random())
        p = lathe(np.array([(1, 0), (0.78, 0.6), (0.5, 0.95), (0.36, 0.9), (0.2, 0.45), (0, 0.4)]) * R, mat, seed + i, lo_seg=6, hi_seg=hi_seg, soften=1, res=R / rows,
                  lo_profile=np.array([(1, 0), (0.5, 0.95), (0, 0.5)]) * R, disp=lambda th, s, v: R * 0.07 * np.sin(th * 6 + i) * np.clip(1 - s / (R * 1.5), 0, 1))
        out += p.at(math.cos(a) * d, math.sin(a) * d, -R * 0.08, rx=rng.uniform(-12, 12), ry=rng.uniform(-12, 12), rz=rng.uniform(0, 360))
    return out


def shell(kind, size, mat, seed=0):
    """'scallop' (lying, ribs up), 'conch' (spired, lying along x) or 'cowrie', about `size` m across, on z=0."""
    if kind == 'scallop':
        geos = []
        for a, b in ((120, 40), (10, 4)):
            t = np.linspace(0.04, 1, b + 1)
            A, K = np.meshgrid(np.radians(np.linspace(-68, 68, a + 1)), t)
            rr = K * (1 - 0.10 * A ** 2) * size * 0.9
            V = np.stack([np.sin(A) * rr, np.cos(A) * rr - size * 0.45, size * 0.26 * np.sin(np.pi * K ** 0.8) ** 0.8 * np.cos(A * 0.9) + size * 0.012], 2)
            if a > 20:
                V = V + np.stack([A * 0, np.cos(A * 24) * size * 0.012 * (K > 0.97), np.cos(A * 24) * size * 0.022 * K], 2)
            g = _loft(V, mat, caps=False, loop=False)
            g.tip = np.repeat(t, a + 1)
            geos.append(g)
        return Piece(geos[:1], geos[1:])
    if kind == 'conch':
        def R(x):
            return np.interp(x, [0, 0.10, 0.22, 0.34, 0.42, 0.55, 0.75, 0.92, 1.0], [0.004, 0.055, 0.12, 0.20, 0.27, 0.25, 0.15, 0.06, 0.03])

        def past(th):  # angle past the lip, -pi..pi
            return (th - 4.2 + math.pi) % (2 * math.pi) - math.pi

        def spiral(th, a, v):  # whorls and shoulder knobs on the spire, one flared lip along the body
            x, d = v[:, 2], past(th)
            whorl = np.where(x < 0.44, 0.13 * ((x / 0.115 - th / (2 * math.pi)) % 1 - 0.6) * R(x), 0) + 0.05 * np.maximum(np.sin(th * 8), 0) ** 3 * np.exp(-((x - 0.41) / 0.035) ** 2)
            return whorl + 0.20 * np.where(d > 0, np.exp(-(d / 0.95) ** 2), np.exp(-(d / 0.16) ** 2)) * smooth(x, 0.32, 0.5) * smooth(0.98 - x, 0, 0.25)
        xs = np.linspace(0, 1, 60)
        few = xs[[0, 9, 19, 25, 34, 45, 59]]
        p = lathe(np.c_[R(xs), xs], mat, seed, hi_seg=160, lo_seg=14, soften=0, disp=spiral, lo_profile=np.c_[R(few), few])
        for g in p.hi:
            d = past(np.arctan2(g.v[:, 1], g.v[:, 0]) % (2 * math.pi))
            g.tip = smooth(-d, 0.02, 0.2) * smooth(1.1 + d, 0, 0.3) * smooth(g.v[:, 2], 0.38, 0.5) * 1.2
        for g in p.hi + p.lo:
            g.loc = g.loc * size
        return p.at(z=-0.5).at(ry=90, s=size).at(z=size * 0.24)
    p = lathe([(0, -0.5), (0.2, -0.42), (0.33, -0.15), (0.34, 0.12), (0.2, 0.42), (0, 0.5)], mat, seed, lo_seg=8, hi_seg=40, res=0.02)
    return p.at(rx=90, s=size).at(z=size * 0.22, s=(1, 1, 0.8))


def scatter(piece, make, n, seed=0, mask=None, scale=(0.7, 1.2), sink=0.0, upright=0.0, gap=0.0):
    """Encrusting growth: n copies of make(i) (a z-up Piece) stood on the high surface of `piece`, chosen by area x mask.
    mask(p, normal) -> weight; see up_mask / shelter_mask. upright 0..1 leans copies from the surface normal toward up."""
    m, rng, out = k.join([k.mesh(g.v, g.f) for g in piece.hi]), np.random.default_rng(seed), []
    w = None
    if mask:
        t = np.asarray(m.v)[np.asarray(m.f)]
        w = mask(t.mean(1), _unit(np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]))) * 1.0
        if not w.max() > 0:
            raise ValueError('scatter: the mask left no surface')
        w = np.clip(w / w.max(), 0, 1)
    P, N, _ = k.scatter(m, n=n, mask=w, gap=gap, seed=seed)
    for i, (p, d) in enumerate(zip(np.asarray(P), np.asarray(N))):
        s = rng.uniform(*scale)
        out.append(on(make(i), p - d * sink * s, d * (1 - upright) + np.array((0, 0, upright)), rng.uniform(0, 360), s))
    return Piece([g for q in out for g in q.hi], [g for q in out for g in q.lo])


def up_mask(p, n):
    return np.clip(n[:, 2], 0, 1) ** 2


def shelter_mask(z=0.25):
    """Sheltered: low down and side or under facing."""
    return lambda p, n: smooth(z - p[:, 2], 0, z) * (1 - 0.6 * np.clip(n[:, 2], 0, 1)) + 1e-6


# ---------- carving patterns: fn(a, b) -> recess 0..1 (metres in) ----------

class pattern:
    """A pattern with the depth its recess gets, ready for relief=."""

    def __init__(self, fn, depth=0.008):
        self.fn, self.depth = fn, depth

    def __call__(self, x, z):
        return self.fn(x, z)


def stamp(rows, cell, soft=0.28, offset=(0, 0)):
    """Repeat a bitmap ('.' = high, '#' = carved, listed top row first) with `cell` metre pixels: stepped frets, keys, chevrons."""
    n = 8
    b = np.kron(np.array([[c == '#' for c in r] for r in rows[::-1]], float), np.ones((n, n)))
    for _ in range(max(1, round(soft * n))):
        b = (b * 2 + np.roll(b, 1, 0) + np.roll(b, -1, 0) + np.roll(b, 1, 1) + np.roll(b, -1, 1)) / 6
    return lambda x, z: b[np.floor((z - offset[1]) / cell * n).astype(int) % b.shape[0], np.floor((x - offset[0]) / cell * n).astype(int) % b.shape[1]]


def waves(pitch, h, z0=0.0, line=0.2):
    """A running row of curling waves, `h` tall around z0, one crest per `pitch` m."""
    def f(x, z):
        u, w = ((x / pitch) % 1 - 0.5) * pitch, z - z0
        r, th = np.hypot(u, w) / (h * 0.5), np.arctan2(w, u)
        curl = (0.5 + 0.5 * np.cos(th - r * 7.5)) * smooth(1.02 - r, 0, 0.12)
        sea = 1 - smooth(np.abs(w + h * 0.30 - 0.16 * h * np.cos(2 * math.pi * x / pitch)) / h, line * 0.35, line * 0.6)
        return np.maximum(smooth(curl, 0.52, 0.8), sea * (r > 0.95))
    return f


def rays(r0, r1, n, c=(0, 0)):
    """Ring of tapering rays (an abstract radiance, never a face)."""
    def f(x, z):
        r, th = np.hypot(x - c[0], z - c[1]), np.arctan2(z - c[1], x - c[0])
        saw = np.abs(((th * n / (2 * math.pi)) % 1) - 0.5) * 2
        return smooth(1 - np.clip((r - r0) / (r1 - r0), 0, 1) - saw, 0, 0.18) * (r > r0) * (r < r1)
    return f


def lines(*zs, w=0.006, axis=1):
    """Incised straight lines at the given coordinates."""
    return lambda x, z: np.max([1 - smooth(np.abs((x if axis == 0 else z) - q), w * 0.4, w) for q in zs], 0)


def within(fn, x0, x1, z0, z1):
    """Limit a pattern to a rectangle."""
    return lambda x, z: fn(x, z) * ((x > x0) & (x < x1) & (z > z0) & (z < z1))


def carve(*fns, depth=0.008):
    """Union of patterns, ready for relief=."""
    return pattern(lambda x, z: np.max([f(x, z) for f in fns], 0), depth)


# ---------- materials ----------

def _col(c):
    return k.hex(c) if isinstance(c, str) else c


class Net:
    """The words the materials are written in; fields, numbers and '#hex' colours mix freely."""

    def __init__(self):
        self.loc, self.pid, self.cav, self.tip, self.n = k.attr('loc', 3), k.attr('pid'), k.attr('cav'), k.attr('tip'), 0

    def m(self, op, a, b=None, clamp=False):
        r = {'ADD': lambda: a + b, 'SUBTRACT': lambda: a - b, 'MULTIPLY': lambda: a * b, 'DIVIDE': lambda: a / b, 'SINE': lambda: k.sin(a), 'ABSOLUTE': lambda: k.abs(a),
             'POWER': lambda: a ** b, 'MINIMUM': lambda: k.minimum(a, b), 'MAXIMUM': lambda: k.maximum(a, b), 'FRACT': lambda: a - k.floor(a), 'FLOOR': lambda: k.floor(a)}[op]()
        return k.clip(r, 0, 1) if clamp else r

    def ss(self, x, a, b, lo=0.0, hi=1.0):
        return lo + (hi - lo) * k.smoothstep(a, b, x)

    def mix(self, a, b, f, mode='MIX'):
        a, b = _col(a), _col(b)
        return k.mix(a, a * b if mode == 'MULTIPLY' else b, f)

    def lerp(self, a, b, f):
        return k.mix(a, b, f)

    def vec(self, scale):
        """Texture space scaled per axis, shifted per piece so no two planks share a pattern."""
        self.n += 1
        return self.loc * scale + k.vec(self.pid * (97.0 + self.n), self.pid * 61.0, self.n * 7.3)

    def fbm(self, scale, detail=4, rough=0.55, warp=0.0):
        """0..1 noise; scale in cycles per metre, a number or (x, y, z)."""
        return k.fbm(self.vec(scale), detail=int(detail), rough=rough, warp=warp)

    def cells(self, scale):
        return k.cells(self.vec(scale))

    def ramp(self, f, *stops):
        return k.ramp(f, [(p, _col(c)) for p, c in stops])

    def ao(self, dist, inside=False):
        return k.ao(dist, inside=inside)


def _wood(n, dark, mid, light, worn, stain=None):
    g, fine, big = n.fbm((1.6, 26, 26), 5, 0.6, 0.35), n.fbm((5, 170, 170), 3), n.fbm(2.4, 3)
    c = n.ramp(g * 0.75 + (n.pid - 0.5) * 0.22, (0.24, dark), (0.40, mid), (0.56, light))
    c = n.mix(c, dark, n.ss(fine, 0.50, 0.66, 0, 0.7))
    c = n.mix(c, light, n.ss(n.fbm((3, 95, 95), 3), 0.56, 0.7, 0, 0.5))
    if stain:
        c = n.mix(c, stain, n.ss(big, 0.5, 0.72, 0, 0.5))
    return dict(base=c, rough=n.lerp(0.62, 0.88, g), metal=0.0, h=g * 0.6 + fine * 0.5, bump=0.0022, worn=worn, edge=0.009, wornrough=0.72)


def _metal(n, base, bright, dark, crust, crust2, cover, rough):
    a, b, s = n.fbm(9, 5, 0.6), n.fbm(38, 4, 0.65), n.fbm((9, 9, 160), 2)
    cr = n.ss(a * 0.7 + b * 0.4 + (1 - n.ao(0.03)) * 0.55, 0.86 - cover * 0.6, 1.0 - cover * 0.6)
    c = n.mix(n.mix(base, dark, n.ss(b, 0.42, 0.68)), n.mix(crust, crust2, n.ss(b, 0.4, 0.62)), cr)
    return dict(base=c, rough=n.lerp(rough + 0.22 * s, 0.9, cr), metal=n.lerp(1.0, 0.04, cr), h=b * 0.6 + cr * 0.7, bump=0.0016, worn=bright, edge=0.008, wornrough=rough * 0.85, wornmetal=1.0)


def _gold(n, d):
    """Part diffuse on purpose: a pure metal only mirrors blue sky or teal water and goes grey-green."""
    return {**d, 'metal': d['metal'] * 0.62, 'wornmetal': 0.62}


def _stone(n, a, b, pit, pits=1.0, stain='#b98d55'):
    big, mid, fine = n.fbm(3.2, 4), n.fbm(16, 5, 0.62), n.fbm(110, 3)
    v = n.ss(n.cells(52), 0.34, 0.08) * n.ss(mid, 0.45, 0.62) * pits * 0.7
    c = n.mix(n.ramp(big * 0.6 + mid * 0.4, (0.36, a), (0.62, b)), pit, v * 0.8)
    c = n.mix(c, stain, n.ss(n.fbm((5, 5, 1.6), 4, 0.6), 0.5, 0.7, 0, 0.6))
    c = n.mix(c, pit, n.ss(fine, 0.56, 0.76, 0, 0.35))
    return dict(base=c, rough=n.lerp(0.78, 0.95, mid), metal=0.0, h=mid * 0.7 + fine * 0.35 - v, bump=0.0045, worn=b, edge=0.014, wornrough=0.8, shade=0.5)


def _coral(n, deep, body, tip):
    p = n.cells(150)
    c = n.ramp(n.tip + (n.fbm(14, 3) - 0.5) * 0.35, (0.08, deep), (0.5, body), (0.96, tip))
    return dict(base=n.mix(c, tip, n.ss(p, 0.42, 0.12, 0, 0.45)), rough=0.72, metal=0.0, h=n.ss(p, 0.5, 0.1), bump=0.0028, worn=tip, edge=0.008, wornrough=0.7)


def _shell(n, outer, bands, inner):
    p = n.vec(30)
    w = k.wave(p.x * 10 / math.pi + (k.fbm(p, detail=2) - 0.5) * 3 / math.pi)  # growth bands
    c = n.mix(n.mix(outer, bands, n.ss(w, 0.45, 0.8, 0, 0.75)), inner, n.ss(n.tip + n.fbm(20, 3) * 0.3, 0.75, 1.15))
    return dict(base=c, rough=n.lerp(0.28, 0.5, w), metal=0.0, h=w, bump=0.0012, worn='#fff2df', edge=0.006, wornrough=0.4)


def _fibre(n, dark, mid, light, scale=(14, 240, 240)):
    a, b = n.fbm(scale, 3), n.fbm(7, 3)
    c = n.mix(n.ramp(a, (0.3, dark), (0.48, mid), (0.66, light)), dark, n.ss(b, 0.52, 0.75, 0, 0.55))
    return dict(base=c, rough=0.9, metal=0.0, h=a, bump=0.0014, worn=light, edge=0.004, wornrough=0.88)


def _linen(n):
    """Old sailcloth; what the high poly's `cav` marks is painted, faded in broad patches."""
    a, b, c = n.fbm(90, 2), n.fbm(3.2, 5, 0.6), n.fbm(11, 4)
    base = n.mix(n.ramp(b, (0.34, '#8f7d5c'), (0.50, '#cdbb93'), (0.66, '#e9dbb8')), '#a58e66', n.ss(a, 0.45, 0.62, 0, 0.35))
    base = n.mix(base, n.mix('#8e2a1c', '#c2523a', a), n.ss(n.cav, 0.42, 0.58) * n.ss(c, 0.66, 0.44, 0.35, 0.95))
    return dict(base=base, rough=0.93, metal=0.0, h=a, bump=0.0008, worn='#e9dbb8', edge=0.004, wornrough=0.93)


def _clay(n, body, dark, paint):
    a, b, th = n.fbm(7, 4), n.fbm(60, 3), n.fbm((3, 3, 90), 2)
    c = n.mix(n.mix(body, dark, n.ss(a, 0.42, 0.68)), paint, n.tip * n.ss(b, 0.72, 0.5))
    return dict(base=c, rough=0.82, metal=0.0, h=b * 0.4 + th, bump=0.0016, worn=paint, edge=0.007, wornrough=0.85)


def _plain(n, dark, light, rough=0.5, freq=30, bump=0.001, metal=0.0):
    a = n.fbm(freq, 4)
    return dict(base=n.ramp(a, (0.32, dark), (0.66, light)), rough=rough + 0.18 * a, metal=metal, h=a, bump=bump, worn=light, edge=0.004, wornrough=rough)


KINDS = {
    'wood_dark': lambda n: _wood(n, '#432818', '#7a4a2a', '#a36c3e', '#d3a066', '#5d3a2a'),
    'driftwood': lambda n: _wood(n, '#83715c', '#b7a689', '#dccfb4', '#f3ead6', '#9fa593'),
    'bronze': lambda n: _metal(n, '#c98a45', '#f0bd72', '#8a5526', '#3fa58c', '#86d6bb', 0.60, 0.34),
    'iron': lambda n: _metal(n, '#77777a', '#b9b7b2', '#4a4a4e', '#a4552a', '#c97a3c', 0.5, 0.42),
    'gold': lambda n: _gold(n, _metal(n, '#eeb04c', '#ffe08c', '#c27a30', '#8f5a2c', '#5f8f74', 0.1, 0.26)),
    'coral_stone': lambda n: _stone(n, '#b39a6e', '#dcc99e', '#86704e'),
    'limestone': lambda n: _stone(n, '#a39c84', '#cdc7b0', '#7d7560', 0.35, '#8d9a7c'),
    'coral_red': lambda n: _coral(n, '#a32a2c', '#f04e3a', '#ffd0a8'),
    'coral_orange': lambda n: _coral(n, '#b34a1c', '#ff8a34', '#ffe6b0'),
    'coral_pink': lambda n: _coral(n, '#a33a6a', '#f573a4', '#ffe0ea'),
    'coral_violet': lambda n: _coral(n, '#5a2f8c', '#a566d8', '#ecd2ff'),
    'coral_gold': lambda n: _coral(n, '#8a6a1c', '#e3b83c', '#fff2b8'),
    'sponge': lambda n: _coral(n, '#a8481c', '#ffa62e', '#ffe27a'),
    'fan': lambda n: _coral(n, '#6d1f5e', '#c9429c', '#f7a4dc'),
    'kelp': lambda n: _plain(n, '#6b7420', '#c8b23e', 0.42, (6, 40, 40), 0.0012),
    'shell': lambda n: _shell(n, '#f0d3ad', '#b8653f', '#ffb9ae'),
    'nacre': lambda n: _shell(n, '#f6e9e4', '#cfe3e6', '#ffd9e6'),
    'barnacle': lambda n: _stone(n, '#d8cfbd', '#fff8ea', '#9d8f80', 0.0, '#e8c9c0'),
    'sand': lambda n: _plain(n, '#d4ba84', '#f3e2b6', 0.92, 60, 0.002),
    'rope': lambda n: _fibre(n, '#80603a', '#c2995c', '#ebcf96'),
    'cane': lambda n: _fibre(n, '#8f6630', '#d1a052', '#f2d592', (8, 90, 90)),
    'linen': _linen,
    'clay': lambda n: _clay(n, '#c76a3c', '#8d4327', '#fbe6c0'),
    'bone': lambda n: _plain(n, '#cdb98f', '#fbf2da', 0.62, 22, 0.0015),
    'pearl': lambda n: _plain(n, '#f0e6e4', '#fffaf4', 0.16, 20, 0.0),
    'greenstone': lambda n: _plain(n, '#1f6e52', '#5fc795', 0.22, 45, 0.0003),
    'dark': lambda n: _plain(n, '#2a1d16', '#4a3426', 0.95, 20, 0.0),
}


@k.material
def mat(kind, sand=0.0, algae=0.0, pink=0.0, wear=1.0, pigment=None, glow=None, glow_from=None, tint=None, cut=False, sided=False):
    """Layered material. sand / algae / pink (coralline crust): 0..1 growth on upward or sheltered faces; wear: worn edges;
    pigment: '#hex' left in carved recesses; glow: ('#hex', strength) emission, everywhere or only in recesses (glow_from='cav');
    cut: what the low covers and the high does not is cut out (sea_fan); sided: seen from both sides."""
    n = Net()
    d = KINDS[kind](n)
    base, rough, metal, h = d['base'], d['rough'], d['metal'], d['h']

    def lay(colour, f, r):
        nonlocal base, rough, metal
        base, rough, metal = n.mix(base, colour, f), n.lerp(rough, r, f), n.lerp(metal, 0.0, f)
    if tint:
        base = n.mix(base, tint, 0.45, 'MULTIPLY')
    nz = k.N.z
    patch, mottle = n.fbm(6.5, 5, 0.6), n.fbm(34, 3)
    if pigment:
        lay(pigment, n.ss(n.cav, 0.25, 0.7) * n.ss(mottle, 0.68, 0.42, 0.25, 0.95), 0.85)
    if wear:  # occlusion seen from inside is dark along convex edges: worn, lighter, broken up by noise
        e = k.clip(n.ss(n.ao(d['edge'], inside=True), 0.86, 0.45) * n.ss(mottle, 0.36, 0.6, 0.15, 1.0) * 0.85 * wear, 0, 1)
        base, rough = n.mix(base, d['worn'], e), n.lerp(rough, d['wornrough'], e)
        if 'wornmetal' in d:
            metal = n.lerp(metal, d['wornmetal'], e)
    near, wide = n.ao(0.045), n.ao(0.32)
    cr = 1 - near
    if algae:
        f = n.ss(patch + cr * 0.35 + nz * 0.08, 0.86 - algae * 0.4, 1.0 - algae * 0.4, 0, 0.8)
        lay(n.mix('#5f7a34', '#9db04a', n.ss(mottle, 0.4, 0.62)), f, 0.92)
        h = h + mottle * f * 0.8
    if pink:
        f = n.ss(n.fbm(9, 4, 0.6) + cr * 0.15, 0.80 - pink * 0.35, 0.86 - pink * 0.35, 0, 0.85)
        lay(n.mix('#c65f86', '#f3a3b4', n.ss(mottle, 0.4, 0.6)), f, 0.86)
        h = h + f * 0.6
    if sand:
        lay(n.mix('#d9bf88', '#f6e6bd', mottle), n.ss(nz, 0.55, 0.92) * n.ss(patch * 0.8 + cr * 0.5, 0.78 - sand * 0.5, 0.92 - sand * 0.5), 0.96)
    # one hand on every prop: cool, saturated contact shadows, slightly lifted sky-facing planes, broad hue drift
    base = n.mix(base, '#5a4f63', n.ss(near, 0.95, 0.2) * d.get('shade', 0.85), 'MULTIPLY')
    base = n.mix(base, '#8f8aa8', n.ss(wide, 0.9, 0.25, 0, 0.55), 'MULTIPLY')
    base = n.mix(base, '#fff0d8', n.ss(nz, 0.2, 1.0, 0.0, 0.07))
    hsv = k.to_hsv(base)
    base = k.hsv(hsv.x + n.lerp(-0.012, 0.012, patch), k.minimum(hsv.y * 1.08, 1), hsv.z * n.ss(n.fbm(1.7, 2), 0.3, 0.7, 0.9, 1.1))
    lit = k.hex(glow[0]) * min(glow[1], 1) * (n.ss(n.cav, 0.3, 0.8) if glow_from == 'cav' else 1.0) if glow else None
    return k.Mat(base=base, rough=rough, metal=metal, height=h * d['bump'], emissive=lit, ao=wide * n.lerp(0.45, 1.0, near), alpha=1.0 if cut else None, sided=sided, name=kind,
                 glow=max(glow[1], 1) if glow else 1)


# ---------- build ----------

def _mesh(geos, origin, low):
    """One kiln mesh from geos: material inputs on the high, UVs, texel density and sway on the low."""
    groups = [geos] if low else [[g for g in geos if g.mat is m] for m in {id(g.mat): g.mat for g in geos}.values()]
    out = []
    for gs in groups:
        off = np.concatenate([[0], np.cumsum([len(g.v) for g in gs])])
        v = np.concatenate([g.v for g in gs]) - origin
        f = np.concatenate([np.where(g.f >= 0, g.f + o, -1) for g, o in zip(gs, off)])
        if low:
            # an own shift per geo, so that charts of pieces that touch never merge
            uv = np.concatenate([np.zeros((len(g.f), 4, 2)) if g.uv is None else g.uv + (i % 64 * 1.37, i // 64 * 1.37) for i, g in enumerate(gs)])
            sway_ = np.concatenate([g.sway for g in gs])
            more = {'_SWAY': sway_} if sway_.any() else {}
            m = k.mesh(v, f, uv=uv[f >= 0], **more)
            quad = f[:, 3] >= 0
            m['dens'] = np.repeat(np.concatenate([np.full(len(g.f), g.dens) for g in gs]), np.where(quad, 2, 1))
            if any(g.full for g in gs):
                m['full'] = np.repeat(np.concatenate([np.full(len(g.f), float(g.full)) for g in gs]), np.where(quad, 2, 1))
        else:
            m = k.mesh(v, f, loc=np.concatenate([g.loc for g in gs]), **{a: np.concatenate([getattr(g, a) for g in gs]) for a in ('cav', 'tip')}, pid=np.concatenate([np.full(len(g.v), g.pid) for g in gs]))
            m.mat = gs[0].mat
        out.append(m)
    return k.join(out)


def nodes(parts=None, **more):
    """What an asset returns: {node: Piece or (Piece, pivot)}."""
    out = {}
    for name, p in {**(parts or {}), **more}.items():
        p, at = p if isinstance(p, tuple) else (p, (0, 0, 0))
        at = np.asarray(at, float)
        out[name] = k.Part(_mesh(p.hi, at, False), low=_mesh(p.lo, at, True), at=at, **p.options)
    return out


# ---------- big places: a few baked modules, many copies ----------

def kit(modules):
    """What the asset '<id>-kit' (cls='kit') returns: every module round its own origin, set apart so that none shades another."""
    out, x = {}, 0.0
    for name, p in modules.items():
        a, b = p.bounds()
        out[name] = k.Part(_mesh(p.hi, np.zeros(3), False), low=_mesh(p.lo, np.zeros(3), True), at=(x - a[0], 0, 0), **p.options)
        x += b[0] - a[0] + 0.8
    return out


def put(mod, x=0, y=0, z=0, rx=0, ry=0, rz=0, s=1, bend=None, mirror=False, node='base', lod=True, tint='#ffffff'):
    """One copy of module `mod`: bend(v) -> v first (n,3 in module metres), then scale s (number or 3-tuple, stay within 0.8 to 1.25),
    mirror (x), turn, move. lod=False: small things the LOD leaves out. tint: multiplies the colour, so copies differ."""
    m = turn(rx, ry, rz)
    size = np.broadcast_to(np.asarray(s, float), 3) * np.array([-1 if mirror else 1, 1, 1])
    return dict(mod=mod, node=node, lod=lod, tint=tint, fn=lambda v: ((bend(v) if bend else v) * size) @ m.T + np.array([x, y, z], float))


def moved(puts, x=0, y=0, z=0, rx=0, ry=0, rz=0, s=1):
    """A group of puts turned and moved as one (a hull half that lists, a fallen column)."""
    g = put('', x, y, z, rx, ry, rz, s)['fn']
    return [{**p, 'fn': lambda v, f=p['fn']: g(f(v))} for p in puts]


def _dirs(n):
    return _unit(np.random.default_rng(5).normal(size=(n, 3)))


def _placed(sets, puts):
    """One mesh from copies of the modules: points, triangles, uv per corner, tint per point. Mirrored copies get their winding back."""
    V, F, U, C, n = [], [], [], [], 0
    for p in puts:
        v, f, u = sets[p['mod']]
        w = p['fn'](v)
        c = v[::max(1, len(v) // 5)] * 0.9 + v.mean(0) * 0.1
        J = np.stack([p['fn'](c + e) - p['fn'](c - e) for e in np.eye(3) * 1e-3], 1)
        if np.sign((np.cross(J[:, 0], J[:, 1]) * J[:, 2]).sum(1)).sum() < 0:
            f, u = f[:, ::-1], u[:, ::-1]
        V.append(w)
        F.append(f + n)
        U.append(u)
        C.append(np.tile(np.asarray(k.hex(p['tint']))[:3], (len(v), 1)))
        n += len(v)
    return [np.concatenate(a) for a in (V, F, U, C)]


def _seen(v, f, rays=24):
    """Which triangles anyone above the sea bed can see: buried ones go, and those hidden behind other copies."""
    p = v[f]
    n = np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0])
    size, c, q, d = np.linalg.norm(n, axis=1), p.mean(1)[:, None], k.query(k.mesh(v, f)), _dirs(rays)
    n, spots = _unit(n), np.concatenate([c, c + (p - c) * 0.8], 1)
    out = np.zeros(len(f), bool)
    for i in range(0, len(f), 4000):  # 96 rays a triangle: in blocks, to stay small
        o, m = spots[i:i + 4000], n[i:i + 4000]
        e = d[None] * np.where(m @ d.T < 0, -1.0, 1.0)[..., None]
        a, b = np.repeat(o[:, :, None], rays, 2), np.repeat(e[:, None], 4, 1)
        free = ~np.asarray(q.blocked((a + m[:, None, None] * 0.0015).reshape(-1, 3), b.reshape(-1, 3), 4.0)).reshape(len(o), 4, rays)
        up = ~((a[..., 2] < 0.02) & (b[..., 2] < 0) & (a[..., 2] + b[..., 2] * 2 < 0)) & ~((o[:, :, 2] < 0.006) & (m[:, None, 2] < -0.6))[..., None]
        out[i:i + 4000] = (free & up).any((1, 2))
    return out & (p[:, :, 2].max(1) > -0.03) & (size > 1e-10)


def _shaded(v, f, reach=1.3, rays=28, dark=(0.30, 0.36, 0.48)):
    """Colour per point: the occlusion between placed modules, which their own bakes cannot know. Sea bed included."""
    n = Geo(v, f, None).normals()
    bed = np.array([(-60, -60, 0), (60, -60, 0), (60, 60, 0), (-60, 60, 0)], float)
    q = k.query(k.mesh(np.concatenate([v, bed]), np.concatenate([f, np.array([(0, 1, 2), (0, 2, 3)]) + len(v)])))
    e = _unit(n[:, None] * 1.02 + _dirs(rays)[None])  # cosine weighted
    t = np.asarray(q.hit(np.repeat(v + n * 0.03, rays, 0), e.reshape(-1, 3), reach)[0]).reshape(-1, rays)
    a = smooth(1 - np.clip(1 - t / reach, 0, 1).mean(1), 0.05, 0.92)[:, None]
    return np.asarray(dark) * (1 - a) + a


def _reduced(m, tris):
    """Fewer triangles, the uv just following: keeping every seam of a small bevelled block leaves nothing to collapse.
    shortcut: the texture smears a little across seams, fine at LOD distance."""
    more = {'color': m['color']} if 'color' in m else {}
    m = k.mesh(m.v, m.f, st=m['uv'], **more).decimate(tris)
    more = {'color': m['color']} if more else {}
    return k.mesh(m.v, m.f, uv=m['st'], **more)


def _welded(m):
    """One point per place with the uv per corner: a file keeps points apart along uv seams and hard edges."""
    _, first, at = np.unique(np.round(m.v, 5), axis=0, return_index=True, return_inverse=True)
    return k.mesh(m.v[first], at.reshape(-1)[m.f], uv=m['uv'][m.f].reshape(-1, 2))


def _joined(v, f, u, c):
    """The copies welded where they meet, or joints crease and tear; uv per triangle corner, colour per point."""
    m = k.mesh(v, f, uv=u.reshape(-1, 2), color=c).weld(0.0012)
    c, u = m['color'], m['uv']  # per corner only where welding made points disagree
    if len(c) != len(m.v):
        c = np.ones((len(m.v), 3))
        c[m.f.reshape(-1)] = m['color']
    return m.v, m.f, (u if len(u) == m.f.size else u[m.f]).reshape(-1, 3, 2), c


def _normals(v, f, u, deg=38):
    """Per corner: weighted by area, hard only where a uv seam meets a real corner."""
    n = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    start = np.arange(f.size)
    end, a, b, u = start.reshape(-1, 3)[:, [1, 2, 0]].reshape(-1), f.reshape(-1), f[:, [1, 2, 0]].reshape(-1), u.reshape(-1, 2)
    key = np.minimum(a, b) * len(v) + np.maximum(a, b)
    o = np.argsort(key, kind='stable')
    q = key[o]
    new = np.concatenate([[True], q[1:] != q[:-1], [True]])
    first = np.flatnonzero(new[:-1] & ~new[1:] & np.concatenate([new[2:], [True]]))  # edges with exactly two sides
    i, j = o[first], o[first + 1]
    i, j = i[a[i] == b[j]], j[a[i] == b[j]]
    seam = (np.abs(u[start[i]] - u[end[j]]).max(1) > 1e-5) | (np.abs(u[end[i]] - u[start[j]]).max(1) > 1e-5)
    w = _unit(n)
    soft = ~(seam & ((w[i // 3] * w[j // 3]).sum(1) < math.cos(math.radians(deg))))
    x, y = np.concatenate([start[i][soft], end[i][soft]]), np.concatenate([end[j][soft], start[j][soft]])
    fan = np.arange(f.size)
    while True:  # corners round a point that share a normal take the lowest number among them
        old, low = fan.copy(), np.minimum(fan[x], fan[y])
        np.minimum.at(fan, x, low)
        np.minimum.at(fan, y, low)
        if (fan == old).all():
            break
    g = np.repeat(n, 3, 0)
    return _unit(np.stack([np.bincount(fan, weights=g[:, d], minlength=f.size) for d in range(3)], 1)[fan])


def assemble(id, puts, tris=9000, lod=2500, cap_kb=900, lod_kb=300, lods=None, bed=0.0, shade=None):
    """Sets copies of the baked modules of <id>-kit.glb: one mesh per node name, written as <id>.glb and <id>-lod.glb; returns the full
    meshes. lods = {'plank': triangles} for the LOD's own module set; the rest share out what `lod` leaves
    and get more where their outline would not hold.
    bed: height of the sea bed, which hides what lies under it and shades what stands on it (-13 for a hole 13 m deep).
    shade(v) -> (n, 3): one more colour factor per point, e.g. darker with depth."""
    scene, puts, lods = k.load(f"{k.profile['out']}/{id}-kit.glb"), [p for p in puts if p], dict(lods or {})
    raw = {n.name: _welded(n.mesh) for n in scene.nodes if n.mesh is not None}
    used = {p['mod'] for p in puts}
    if used != set(raw):
        raise ValueError(f'modules without a put: {set(raw) - used}; puts without a module: {used - set(raw)}')
    for n in list(scene.nodes):
        scene.remove(n)
    scene.materials[0].name = id
    names = list(dict.fromkeys(p['node'] for p in puts))

    def ship(path, sets, chosen, cap, most):
        sets = {a: (m.v, m.f, m['uv'].reshape(-1, 3, 2)) for a, m in sets.items()}
        out, built = scene.copy(), {}
        for name in names:
            v, f, u, c = _joined(*_placed(sets, [p for p in chosen if p['node'] == name]))
            see = _seen(v - (0, 0, bed), f)
            f, u = f[see], u[see]
            c = c * _shaded(v - (0, 0, bed), f)
            built[name] = k.mesh(v, f, uv=u.reshape(-1, 2), color=np.minimum(c * shade(v) if shade else c, 1))
        have = sum(len(m.f) for m in built.values())
        for name, m in built.items():
            m = _reduced(m, int(len(m.f) * most / have)) if have > most else m
            m['normal'] = _normals(m.v, m.f, (m['uv'] if len(m['uv']) == m.f.size else m['uv'][m.f]).reshape(-1, 3, 2))
            built[name] = m
            m.mat = 0
            out.add(name, m)
        info = k.save(out, f"{k.profile['out']}/{path}", meshopt=True, webp=True, quantize='attrs', quality=86, cap_kb=cap)
        k.log(f'{path}: {info["tris"]} tris (of {have}), {info["bytes"] / 1000:.0f} KB, {len(chosen)} copies')
        return built

    full = ship(f'{id}.glb', raw, puts, cap_kb, tris)
    few = [p for p in puts if p['lod']]
    free = sum(len(raw[p['mod']].f) for p in few if p['mod'] not in lods)
    ratio = np.clip(1.15 * (lod - sum(lods.get(p['mod'], 0) for p in few)) / max(1, free), 0.05, 1)
    small = {}
    for a, m in raw.items():
        want, size = lods.get(a) or max(8, int(len(m.f) * ratio)), np.ptp(m.v, axis=0)
        small[a] = _reduced(m, want)
        # a drum or a dome that crumples at the common ratio shows in its outline: it gets more until that holds
        while a not in lods and want < len(m.f) and (np.abs(np.ptp(small[a].v, axis=0) - size) > 0.06 * size.max()).any():
            want = int(want * 1.4) + 1
            small[a] = _reduced(m, min(want, len(m.f)))
    for i in range(len(scene.images)):
        x = scene.image(i)
        scene.set_image(i, k.resize(x, x.shape[1] // 2, x.shape[0] // 2))
    ship(f'{id}-lod.glb', small, few, lod_kb, lod)
    return full
