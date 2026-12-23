# Shape library: z up, metres, centred on the origin unless said otherwise. Every public def is k.<name> and shows in `kiln docs`,
# so give each a one-line docstring. Every shape has:
#   uv     in metres on strips and flat charts (card: 0..1); left out where the surface does not unroll, the pipeline unwraps those
#   loc    the point before the shape was bent along its path or placed: x, y across, z along; mat_*(local=True) reads it, so grain follows the piece
#   piece  .5; k.pieces and k.copies give each piece its own number 0..1 for a tone and pattern of its own
import numpy as np
import kiln as k


# ---------- checks ----------

def _num(what, x, low=0, high=1e6):
    x = float(x)
    if not low < x <= high: raise ValueError(f'{what} must be above {low}, got {x:g}')
    return x


def _count(what, n, low, high=4096):
    if int(n) != n or not low <= n <= high: raise ValueError(f'{what} must be a whole number from {low} to {high}, got {n}')
    return int(n)


def _points(what, p, dims, least):
    p = np.asarray(p, float)
    if p.ndim != 2 or p.shape[1] != dims or len(p) < least: raise ValueError(f'{what} must be {least} or more points of {dims} numbers, got shape {p.shape}')
    if len(p) > 100000: raise ValueError(f'{what} has {len(p)} points; 100000 is the most')
    if not np.isfinite(p).all(): raise ValueError(f'{what} has a point that is not finite')
    return p


def _path(path, closed=False):
    p = _points('path', path, 3, 2)
    keep = np.concatenate([[True], np.linalg.norm(np.diff(p, axis=0), axis=1) > 1e-7])
    p = p[keep]
    if closed and len(p) > 2 and np.linalg.norm(p[0] - p[-1]) < 1e-7: p = p[:-1]
    if len(p) < (3 if closed else 2): raise ValueError('path has no length: its points coincide')
    return p


def _outline(o):
    """counter-clockwise, without a repeated last point"""
    o = _points('outline', o, 2, 3)
    if np.linalg.norm(o[0] - o[-1]) < 1e-9: o = o[:-1]
    a = _area(o)
    if len(o) < 3 or abs(a) < 1e-14: raise ValueError('outline encloses no area')
    return o if a > 0 else o[::-1]


def _area(o):
    q = np.roll(o, -1, 0)
    return float((o[:, 0] * q[:, 1] - q[:, 0] * o[:, 1]).sum() / 2)


def _unit(v): return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


def _per(what, x, n):
    x = np.asarray(x, float)
    if x.ndim > 1 or (x.ndim == 1 and len(x) != n): raise ValueError(f'{what} must be one number or one for each of the {n} points, got shape {x.shape}')
    if not np.isfinite(x).all() or (x < 0).any(): raise ValueError(f'{what} must be 0 or more')
    return np.broadcast_to(x, (n,)).copy()


# ---------- meshing ----------

def _ears(o):
    """triangles of a counter-clockwise outline that may have hollows"""
    left, out = list(range(len(o))), []
    while len(left) > 3:
        p = o[left]
        a, c = np.roll(p, 1, 0), np.roll(p, -1, 0)
        turn = (p[:, 0] - a[:, 0]) * (c[:, 1] - p[:, 1]) - (p[:, 1] - a[:, 1]) * (c[:, 0] - p[:, 0])
        best, size = None, -1
        hollow = p[turn <= 1e-14]
        for i in np.flatnonzero(turn > 1e-14).tolist():
            if len(hollow):
                e = [(v - u, u) for u, v in ((a[i], p[i]), (p[i], c[i]), (c[i], a[i]))]
                s = np.stack([d[0] * (hollow[:, 1] - u[1]) - d[1] * (hollow[:, 0] - u[0]) for d, u in e])
                corner = (np.abs(hollow[:, None] - np.stack([a[i], p[i], c[i]])[None]).max(2) < 1e-12).any(1)
                if ((s >= 0).all(0) & ~corner).any(): continue
            # the ear with the shortest cut gives the best triangles
            d = -float(np.linalg.norm(a[i] - c[i]))
            if best is None or d > size: best, size = i, d
        if best is None: break
        out.append((left[best - 1], left[best], left[(best + 1) % len(left)]))
        del left[best]
    return out + [tuple(left)]


def _clip(o, eps):
    """triangles of a convex outline with points in a straight line, none of them empty"""
    p, left, out, i, tries = o.tolist(), list(range(len(o))), [], 0, 0
    turn = lambda a, b, c: (p[b][0] - p[a][0]) * (p[c][1] - p[b][1]) - (p[b][1] - p[a][1]) * (p[c][0] - p[b][0])
    rest = sum(a[0] * b[1] - a[1] * b[0] for a, b in zip(p, p[1:] + p[:1]))
    while len(left) > 3 and tries < len(left):
        i %= len(left)
        t = (left[i - 1], left[i], left[(i + 1) % len(left)])
        area = turn(*t)
        if eps < area < rest - eps:
            out.append(t)
            del left[i]
            rest, tries = rest - area, 0
        else: tries += 1
        i += 1
    return out + [tuple(left)]


def _lid(p, ids, normal):
    """polygons that close a flat ring of points p, counter-clockwise around normal, with their uv"""
    x = _unit(np.cross(normal, (0, 0, 1) if abs(normal[2]) < .9 else (0, 1, 0)))
    y = np.cross(normal, x)
    o = np.stack([(p - p.mean(0)) @ x, (p - p.mean(0)) @ y], 1)
    a, c = np.roll(o, 1, 0), np.roll(o, -1, 0)
    turn = (o[:, 0] - a[:, 0]) * (c[:, 1] - o[:, 1]) - (o[:, 1] - a[:, 1]) * (c[:, 0] - o[:, 0])
    eps = 1e-9 * np.ptp(o, axis=0).max() ** 2
    # one polygon is cut as a fan, which leaves slivers of no area where points stand in a straight line
    flat = [tuple(range(len(o)))] if (turn > eps).all() else _clip(o, eps) if (turn >= -eps).all() else _ears(o)
    return [tuple(ids[i] for i in t) for t in flat], o[[i for t in flat for i in t]]


def _skin(S, wrap=True, loop=False, caps=True, uv=True, loc=None):
    """Quads over a net of points S[ring, column]. Outside is column direction x ring direction. wrap closes the columns, loop the rings;
    a ring that is one point becomes a pole."""
    n, m, _ = S.shape
    if n * m > 4000000: raise ValueError(f'{n} x {m} points are too many for one shape')
    ids = np.arange(n * m).reshape(n, m)
    pole = np.abs(S - S[:, :1]).max((1, 2)) < 1e-9
    ids[pole] = ids[pole][:, :1]
    I, J = [a.ravel() for a in np.meshgrid(np.arange(n if loop else n - 1), np.arange(m if wrap else m - 1), indexing='ij')]
    I1, J1 = (I + 1) % n, (J + 1) % m
    f = np.stack([ids[I, J], ids[I, J1], ids[I1, J1], ids[I1, J]], 1)
    t = None
    if uv is True or uv is not False and uv is not None:
        if uv is True:
            side = np.linalg.norm((np.roll(S, -1, 1) if wrap else S[:, 1:]) - (S if wrap else S[:, :-1]), axis=2)
            U = np.concatenate([np.zeros((n, 1)), np.cumsum(side, 1)], 1)
            U = U - U[:, -1:] / 2
            R = np.concatenate([S, S[:1]]) if loop else S
            V = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(R, axis=0), axis=2).mean(1))])
            half = np.concatenate([U[:, -1], U[:1, -1]]) if loop else U[:, -1]
            flat = (np.abs(np.diff(half)) < .5 * np.diff(V) + 1e-9).all()
            U = np.concatenate([U, U[:1]]) if loop else U
            t = np.stack([U, np.broadcast_to(V[:, None], U.shape)], 2) if flat else None
        else: t = uv
    if t is not None: t = np.stack([t[I, J], t[I, J + 1], t[I + 1, J + 1], t[I + 1, J]], 1)
    lo, hi = pole[I], pole[I1]
    if lo.any() or hi.any():
        on = ~(lo & hi)
        order = np.where(lo[:, None], np.array([[0, 2, 3, 0]]), np.array([[0, 1, 2, 3]]))
        f = np.take_along_axis(f, order, 1)
        f[lo | hi, 3] = -1
        if t is not None: t = np.take_along_axis(t, order[:, :, None], 1)[on]
        f = f[on]
    rest = []
    if caps and wrap and not loop:
        for r, far in ((0, False), (n - 1, True)):
            if pole[r]: continue
            j = np.arange(m) if far else np.arange(m)[::-1]
            p = S[r, j]
            q = np.roll(p, -1, 0)
            nrm = _unit(np.cross(p - p.mean(0), q - p.mean(0)).sum(0))
            poly, o = _lid(p, ids[r, j].tolist(), nrm)
            rest.append((poly, o))
    if t is not None:
        flatuv = t.reshape(-1, 2)[(f >= 0).ravel()]
        parts, at = [flatuv], flatuv[:, 0].max()
        for _, o in rest:
            parts.append(o + (at - o[:, 0].min() + .01, 0))
            at = parts[-1][:, 0].max()
        t = np.concatenate(parts)
    v, used = S.reshape(-1, 3), None
    loc = v if loc is None else loc.reshape(-1, 3)
    if pole.any():
        used = np.zeros(n * m, bool)
        used[ids.ravel()] = True
        new = np.cumsum(used) - 1
        f = np.where(f >= 0, new[np.maximum(f, 0)], -1)
        rest = [([tuple(int(new[i]) for i in p) for p in poly], o) for poly, o in rest]
        v, loc = v[used], loc[used]
    if rest: f = [tuple(q) if q[3] >= 0 else tuple(q[:3]) for q in f.tolist()] + [p for poly, _ in rest for p in poly]
    return k.mesh(v, f, uv=t, loc=loc, piece=.5)


def _bend(P, F, o, scale, closed, caps, twist=0, uv=True):
    """outlines o (rings x points x 2, x to the right and y up, counter-clockwise) carried along the points P with frames F"""
    T, R, N = F
    n = len(P)
    q = np.radians(np.broadcast_to(twist, ()) * np.linspace(0, 1, n))
    c, s = np.cos(q)[:, None], np.sin(q)[:, None]
    x, y = o[..., 0] * scale[:, :1], o[..., 1] * scale[:, 1:]
    x, y = (x * c - y * s)[:, ::-1], (x * s + y * c)[:, ::-1]
    S = P[:, None] + x[..., None] * R[:, None] + y[..., None] * N[:, None]
    along = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
    flat = np.stack([(o[..., 0] * scale[:, :1])[:, ::-1], (o[..., 1] * scale[:, 1:])[:, ::-1], np.broadcast_to(along[:, None], x.shape)], 2)
    return _skin(S, loop=closed, caps=caps, uv=uv, loc=flat)


# ---------- curves, outlines, frames ----------

def circle(r=1, n=32):
    """outline: n points on a circle; n=6 is a hexagon"""
    a = np.arange(_count('n', n, 3)) * 2 * np.pi / n
    return np.stack([np.cos(a), np.sin(a)], 1) * _num('r', r)


def rect(w, h, r=0, n=4):
    """outline: rectangle w x h with corners rounded by r in n steps"""
    w, h, r = _num('w', w) / 2, _num('h', h) / 2, float(r)
    if not 0 <= r <= min(w, h) + 1e-9: raise ValueError(f'r must be from 0 to half the shorter side ({min(w, h):g}), got {r:g}')
    if r == 0: return np.array([(-w, -h), (w, -h), (w, h), (-w, h)])
    a = np.linspace(0, np.pi / 2, _count('n', n, 1) + 1)
    p = np.concatenate([np.stack([np.cos(a + q) * r + x * (w - r), np.sin(a + q) * r + y * (h - r)], 1) for q, x, y in ((0, 1, 1), (np.pi / 2, -1, 1), (np.pi, -1, -1), (np.pi * 1.5, 1, -1))])
    return p[np.linalg.norm(p - np.roll(p, 1, 0), axis=1) > 1e-9]


def curve(points, n=0, closed=False):
    """smooth path through points (2 or 3 numbers each), as n evenly spaced points (0 = 8 a span)"""
    p = np.asarray(points, float)
    p = _points('points', p, 2 if p.ndim == 2 and p.shape[1] == 2 else 3, 2)
    if closed and np.linalg.norm(p[0] - p[-1]) < 1e-9: p = p[:-1]
    spans = len(p) - (0 if closed else 1)
    n = _count('n', n or min(spans * 8 + 1, 4096), 2)
    if len(p) == 2 and not closed: return p[0] + (p[1] - p[0]) * np.linspace(0, 1, n)[:, None]
    q = np.concatenate([p[-1:], p, p[:2]]) if closed else np.concatenate([2 * p[:1] - p[1:2], p, 2 * p[-1:] - p[-2:-1]])
    # centripetal Catmull-Rom: no loops at uneven spacing
    d = np.maximum(np.linalg.norm(np.diff(q, axis=0), axis=1), 1e-9) ** .5
    i = np.repeat(np.arange(spans), 24)
    t = np.tile(np.arange(24) / 24, spans)[:, None]
    a, b, c, e = q[i], q[i + 1], q[i + 2], q[i + 3]
    d0, d1, d2 = d[i][:, None], d[i + 1][:, None], d[i + 2][:, None]
    m1 = ((b - a) / d0 - (c - a) / (d0 + d1) + (c - b) / d1) * d1
    m2 = ((c - b) / d1 - (e - b) / (d1 + d2) + (e - c) / d2) * d1
    s = b + t * m1 + t * t * (3 * (c - b) - 2 * m1 - m2) + t ** 3 * (2 * (b - c) + m1 + m2)
    return resample(np.concatenate([s, p[:1] if closed else p[-1:]]), n + 1)[:-1] if closed else resample(np.concatenate([s, p[-1:]]), n)


def resample(path, n):
    """n evenly spaced points along a path"""
    p = np.asarray(path, float)
    p = _points('path', p, 2 if p.ndim == 2 and p.shape[1] == 2 else 3, 2)
    L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
    t = np.linspace(0, L[-1], _count('n', n, 2, 100000))
    return np.stack([np.interp(t, L, p[:, i]) for i in range(p.shape[1])], 1)


def helix(r, pitch, turns, n=0):
    """path: spiral up z from 0; r one number or (start, end); pitch = rise of a turn"""
    n = _count('n', n or min(int(abs(float(turns)) * 24) + 2, 4096), 2)
    t = np.linspace(0, float(turns), n)
    a = np.linspace(*r, n) if np.ndim(r) else float(r)
    return np.stack([a * np.cos(t * 2 * np.pi), a * np.sin(t * 2 * np.pi), t * float(pitch)], 1)


def spline(x, y, at):
    """values y (one or more per x, x rising) read at `at`, smooth and never overshooting: body sections, vase profiles, tapers"""
    x, y, at = np.asarray(x, float), np.asarray(y, float), np.asarray(at, float)
    if x.ndim != 1 or len(x) < 2 or len(y) != len(x) or not (np.diff(x) > 0).all(): raise ValueError('spline needs 2 or more rising x and as many y')
    Y, q = y.reshape(len(x), -1), np.clip(at.ravel(), x[0], x[-1])
    h = np.diff(x)[:, None]
    d = np.diff(Y, axis=0) / h
    m = np.concatenate([d[:1], np.zeros_like(Y[1:-1]), d[-1:]])
    a, b = d[:-1], d[1:]
    ok = a * b > 0
    w1, w2 = 2 * h[1:] + h[:-1], h[1:] + 2 * h[:-1]
    m[1:-1] = np.where(ok, (w1 + w2) / np.where(ok, w1 / np.where(ok, a, 1) + w2 / np.where(ok, b, 1), 1), 0)
    i = np.clip(np.searchsorted(x, q, side='right') - 1, 0, len(x) - 2)
    H = h[i]
    t = (q - x[i])[:, None] / H
    r = (1 + 2 * t) * (1 - t) ** 2 * Y[i] + t * (1 - t) ** 2 * H * m[i] + t * t * (3 - 2 * t) * Y[i + 1] + t * t * (t - 1) * H * m[i + 1]
    return r.reshape(at.shape + y.shape[1:])


def frames(path, up=None, closed=False):
    """(forward, right, up) unit vectors at every point of a path; up = direction to lean to, None = as little turning as possible"""
    p = _points('path', path, 3, 2)
    d = np.roll(p, -1, 0) - np.roll(p, 1, 0) if closed else np.concatenate([p[1:2] - p[:1], p[2:] - p[:-2], p[-1:] - p[-2:-1]])
    T = _unit(d)
    if up is not None:
        U = np.broadcast_to(np.asarray(up, float), T.shape)
        U = U - T * (U * T).sum(1, keepdims=True)
        if (np.linalg.norm(U, axis=1) < 1e-4).any(): raise ValueError('the path runs along up somewhere; choose another up, or None')
        U = _unit(U)
        return T, np.cross(T, U), U
    # double reflection (Wang et al. 2008)
    a = np.array([0, 0, 1.]) if abs(T[0, 2]) < .9 else np.array([0, 1., 0])
    r = _unit(a - T[0] * (a @ T[0]))
    U = [r]
    for i in range(len(p) - 1):
        v = p[i + 1] - p[i]
        c = max(float(v @ v), 1e-20)
        rl, tl = r - 2 / c * (v @ r) * v, T[i] - 2 / c * (v @ T[i]) * v
        w = T[i + 1] - tl
        c = float(w @ w)
        r = rl - 2 / c * (w @ rl) * w if c > 1e-20 else rl
        r = _unit(r - T[i + 1] * (r @ T[i + 1]))
        U.append(r)
    U = np.array(U)
    R = np.cross(T, U)
    if closed:
        # what is left over after one round is spread along the way
        v = p[0] - p[-1]
        c = max(float(v @ v), 1e-20)
        e, t = U[-1] - 2 / c * (v @ U[-1]) * v, T[-1] - 2 / c * (v @ T[-1]) * v
        w = T[0] - t
        c = float(w @ w)
        if c > 1e-20: e = e - 2 / c * (w @ e) * w
        q = -np.arctan2(e @ R[0], e @ U[0]) * np.arange(len(p)) / len(p)
        c, s = np.cos(q)[:, None], np.sin(q)[:, None]
        U, R = U * c + R * s, R * c - U * s
    return T, R, U


# ---------- many of one ----------

def pieces(meshes, seed=0):
    """joins meshes and gives each its own m['piece'] 0..1 and a pattern of its own in mat_*(local=True): boards, bricks, links"""
    rng = np.random.default_rng(seed)
    out = []
    for m in meshes:
        m = m.copy()
        r = rng.random(4)
        m['piece'] = r[0]
        try: m['loc'] = m['loc'] + np.round((r[1:] - .5) * 40)
        except KeyError: m['loc'] = m.v + np.round((r[1:] - .5) * 40)
        out.append(m)
    return k.join(out)


def copies(mesh, points, normals=None, spin=0, scale=1, seed=0):
    """one copy of a mesh (or of each of a list in turn) at every point, its z along the normal; spin degrees and scale: numbers, one per point, or (low, high) for random"""
    p = _points('points', points, 3, 1)
    n = len(p)
    if n > 20000: raise ValueError(f'{n} copies; 20000 is the most')
    rng = np.random.default_rng(seed)
    pick = lambda x: rng.uniform(*x, n) if isinstance(x, tuple) and len(x) == 2 else np.broadcast_to(np.asarray(x, float), (n,))
    a, s = np.radians(pick(spin)), pick(scale)
    Z = _unit(np.broadcast_to(np.asarray((0, 0, 1) if normals is None else normals, float), p.shape))
    X = _unit(np.cross(np.where(np.abs(Z[:, 2:]) < .999, np.array([[0, 0, 1.]]), np.array([[0, 1., 0]])), Z))
    Y = np.cross(Z, X)
    c, q = np.cos(a)[:, None], np.sin(a)[:, None]
    M = np.stack([(X * c + Y * q) * s[:, None], (Y * c - X * q) * s[:, None], Z * s[:, None], p], 2)
    kinds = mesh if isinstance(mesh, (list, tuple)) else [mesh]
    return pieces([kinds[i % len(kinds)].xform(M[i]) for i in range(n)], seed)


def around(mesh, n, r=0):
    """n copies in a circle around z, each moved out along x by r first"""
    m = mesh.at((float(r), 0, 0))
    return pieces([m.at(rot=(0, 0, 360 * i / n)) for i in range(_count('n', n, 1))])


# ---------- shapes ----------

def box(size=(1, 1, 1)):
    """box of the given side lengths; one number = cube"""
    h = np.broadcast_to(np.asarray(size, float), (3,)) / 2
    if not (h > 0).all(): raise ValueError(f'box: every side must be above 0, got {size}')
    v = np.array([(x, y, z) for z in (-1, 1) for y in (-1, 1) for x in (-1, 1)], float) * h
    f = np.array([(0, 2, 3, 1), (4, 5, 7, 6), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5)])
    a, b = np.linalg.norm(v[f[:, 1]] - v[f[:, 0]], axis=1), np.linalg.norm(v[f[:, 2]] - v[f[:, 1]], axis=1)
    x = np.cumsum(a * 1.1) - a * 1.1
    uv = np.stack([np.stack([x, 0 * b], 1), np.stack([x + a, 0 * b], 1), np.stack([x + a, b], 1), np.stack([x, b], 1)], 1)
    return k.mesh(v, f, uv=uv.reshape(-1, 2), loc=v, piece=.5)


def plank(size=(1, .14, .025), seed=0, wear=1, cell=0):
    """board along x with worn, uneven edges, chips and rough-sawn ends; cell = distance of its points (0 = by size): a high-poly source, or use box as low="""
    L, W, T = (_num('size', s) for s in np.broadcast_to(np.asarray(size, float), (3,)))
    wear = min(max(float(wear), 0), 4)
    cell = _num('cell', cell or max(min(T / 2.5, L / 40), L / 240, W / 40))
    r = min(W, T) * .22
    nx, seg = min(int(L / cell) + 2, 1200), max(3, int(r / cell) + 2)
    o = rect(W, T, r, min(seg, 8))
    o = resample(np.concatenate([o, o[:1]]), min(int(2 * (W + T) / cell) + 9, 600))[:-1]
    x = np.linspace(-L / 2, L / 2, nx)
    X, Y, Z = np.broadcast_to(x[:, None], (nx, len(o))), np.broadcast_to(o[:, 0], (nx, len(o))), np.broadcast_to(o[:, 1], (nx, len(o)))
    off = np.random.default_rng(seed).random(3) * 90 - 45
    at = np.stack([X, Y, Z], 2).reshape(-1, 3)
    P = k.P + tuple(off.tolist())
    get = lambda f: f.at(at).reshape(nx, len(o))
    # how close a point is to one of the four long edges, 0..1
    edge = np.clip(1 - np.hypot(W / 2 - np.abs(Y), T / 2 - np.abs(Z)) / (r * 2.2), 0, 1)
    chip = np.clip((get(k.fbm(P * (3 / W, 6 / W, 6 / W) * .5, detail=3)) - .52) * 9, 0, 1) * edge
    soft = get(k.fbm(P * (2.2 / L, 1 / W, 1 / W), detail=2)) - .5
    pull = r * wear * (.9 * chip + .5 * edge * get(k.fbm(P * 40 / max(W, .02) * .14, detail=2)))
    S = np.stack([X, Y * (1 + .10 * wear * soft) - np.sign(Y) * pull, Z * (1 + .16 * wear * soft) - np.sign(Z) * pull * .7], 2)
    # a slight bow and cup, and ends that were sawn by hand and splintered since
    S[..., 2] += T * .25 * wear * ((X / L * 2) ** 2 - .4) * (off[0] / 45) + T * .12 * wear * (Y / W * 2) ** 2 * np.sign(off[1])
    end = np.clip(1 - (L / 2 - np.abs(X)) / (T * 1.5), 0, 1)
    S[..., 0] -= np.sign(X) * end * min(T * wear * .7, L * .3) * np.clip(get(k.fbm(P * (0, 9 / W, 2 / T), detail=3, rough=.6)) - .3, 0, 1)
    ring = lambda a, s: a.mean(0) + (a - a.mean(0)) * s
    # one inner ring rounds the ends
    lip = r * .5 / max(W, T)
    a, b = ring(S[0], 1 - 2.5 * lip), ring(S[-1], 1 - 2.5 * lip)
    S[0, :, 0] += min(r * .35, L * .1)
    S[-1, :, 0] -= min(r * .35, L * .1)
    return _skin(np.concatenate([a[None], S, b[None]]))


def prism(outline, height):
    """closed outline in xy pulled along z, centred on the origin (z from -height/2 to height/2); hollows in the outline are fine"""
    o, h = _outline(outline), _num('height', height) / 2
    return _skin(np.stack([np.concatenate([o, np.full((len(o), 1), z)], 1) for z in (-h, h)]))


def _tapered(r, r2, h, sides, cuts):
    z = np.linspace(0, 1, _count('cuts', cuts, 1) + 1)
    c = circle(1, sides)
    R = r + (r2 - r) * z
    S = np.stack([np.concatenate([c * q, np.full((sides, 1), (t - .5) * h)], 1) for q, t in zip(R, z)])
    # a cone unrolls into a sector around its tip
    slant = float(np.hypot(h, r - r2))
    if abs(r - r2) < 1e-9 * max(r, r2): return _skin(S)
    a = (np.arange(sides + 1) / sides - .5) * 2 * np.pi * abs(r - r2) / slant
    d = R * slant / abs(r - r2)
    s = 1 if r > r2 else -1
    return _skin(S, uv=np.stack([d[:, None] * np.sin(a), -s * d[:, None] * np.cos(a)], 2))


def cyl(r, height, sides=32, r2=None, cuts=1):
    """cylinder along z, centred on the origin (z from -height/2 to height/2); r2 = radius at the top; cuts = rows of faces along it"""
    r2 = r if r2 is None else r2
    if min(r, r2) < 0 or max(r, r2) <= 0: raise ValueError(f'the radii must be above 0, got {r} and {r2}')
    return _tapered(float(r), float(r2), _num('height', height), _count('sides', sides, 3), cuts)


def cone(r, height, sides=32, cuts=1):
    """cone along z, tip up, centred on the origin (z from -height/2 to height/2)"""
    return _tapered(_num('r', r), 0., _num('height', height), _count('sides', sides, 3), cuts)


def sphere(r=1, rings=16, sides=32):
    """ball of rings and sides with poles on z; r one number or (x, y, z)"""
    a, b = np.linspace(-np.pi / 2, np.pi / 2, _count('rings', rings, 2) + 1), circle(1, sides)
    c = np.cos(a)
    c[[0, -1]] = 0
    S = np.stack([c[:, None] * b[:, 0], c[:, None] * b[:, 1], np.broadcast_to(np.sin(a)[:, None], (rings + 1, sides))], 2)
    return _skin(S * _radii(r), uv=False)


def _radii(r):
    r = np.broadcast_to(np.asarray(r, float), (3,))
    if not (np.isfinite(r) & (r > 0)).all(): raise ValueError(f'r must be above 0, got {r.tolist()}')
    return r


def ico(r=1, levels=2):
    """ball of even triangles, 20 * 4 ** levels of them; r one number or (x, y, z)"""
    g = (1 + 5 ** .5) / 2
    v = _unit(np.array([(-1, g, 0), (1, g, 0), (-1, -g, 0), (1, -g, 0), (0, -1, g), (0, 1, g), (0, -1, -g), (0, 1, -g), (g, 0, -1), (g, 0, 1), (-g, 0, -1), (-g, 0, 1)], float))
    f = np.array([(0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11), (1, 5, 9), (5, 11, 4), (11, 10, 2), (10, 7, 6), (7, 1, 8), (3, 9, 4), (3, 4, 2), (3, 2, 6), (3, 6, 8), (3, 8, 9), (4, 9, 5), (2, 4, 11), (6, 2, 10), (8, 6, 7), (9, 8, 1)])
    for _ in range(_count('levels', levels, 0, 7)):
        e = np.sort(np.concatenate([f[:, [0, 1]], f[:, [1, 2]], f[:, [2, 0]]]), 1)
        key, back = np.unique(e[:, 0] * len(v) + e[:, 1], return_inverse=True)
        mid = _unit(v[key // len(v)] + v[key % len(v)])
        a, b, c = (back.reshape(3, -1) + len(v))
        v = np.concatenate([v, mid])
        f = np.concatenate([np.stack([f[:, 0], a, c], 1), np.stack([f[:, 1], b, a], 1), np.stack([f[:, 2], c, b], 1), np.stack([a, b, c], 1)])
    v = v * _radii(r)
    return k.mesh(v, f, loc=v, piece=.5)


def torus(ring, r, sides=48, tube=16):
    """ring around z: radius of its centre line, radius of the tube"""
    ring, r = _num('ring', ring), _num('r', r)
    a = np.arange(_count('sides', sides, 3)) * 2 * np.pi / sides
    P = np.stack([np.cos(a), np.sin(a), 0 * a], 1) * ring
    # starting inside hides the seam
    o = np.broadcast_to(circle(r, tube), (sides, tube, 2))
    F = np.stack([-np.sin(a), np.cos(a), 0 * a], 1), P / ring, np.broadcast_to(np.array([0, 0, 1.]), P.shape)
    return _bend(P, F, o * (-1, -1), np.ones((sides, 2)), True, False)


def _dome(P, r, n, start, end):
    """path and radii with rounded ends added"""
    a = np.linspace(0, np.pi / 2, n + 1)[1:]
    for on, last in ((start, False), (end, True)):
        if not on or r[-1 if last else 0] <= 1e-9: continue
        e, d = (P[-1], _unit(P[-1] - P[-2])) if last else (P[0], _unit(P[0] - P[1]))
        q = r[-1 if last else 0]
        p, s = e + d * (np.sin(a) * q)[:, None], np.cos(a) * q
        s[-1] = 0
        P, r = (np.concatenate([P, p]), np.concatenate([r, s])) if last else (np.concatenate([p[::-1], P]), np.concatenate([s[::-1], r]))
    return P, r


def tube(path, r, sides=12, caps=True, closed=False, flat=1):
    """round tube along points; r one number or one per point (0 = pointed end); caps: True, False or 'round'; flat = height as a share of the width"""
    P = _path(path, closed)
    if np.ndim(r) and len(P) != len(path): raise ValueError('the path repeats a point; one radius per point needs distinct ones')
    r = _per('r', r, len(P))
    if (r <= 0).all(): raise ValueError('r must be above 0 somewhere')
    if caps == 'round' and not closed: P, r = _dome(P, r, max(2, sides // 4), True, True)
    o = np.broadcast_to(circle(1, sides) * (1, _num('flat', flat)), (len(P), sides, 2))
    return _bend(P, frames(P, None, closed), o, np.stack([r, r], 1), closed, bool(caps))


def loft(rings, caps=True, closed=False):
    """skin over a list of outlines (points in space) with equal point counts, counter-clockwise around the direction they follow each other; a ring of equal points is a tip"""
    S = np.asarray(rings, float)
    if S.ndim != 3 or S.shape[2] != 3 or len(S) < 2 or S.shape[1] < 3: raise ValueError(f'rings must be 2 or more outlines with the same count (3 or more) of (x, y, z) points, got shape {S.shape}')
    if not np.isfinite(S).all(): raise ValueError('a point of the rings is not finite')
    m = _skin(S, caps=caps, loop=closed)
    # rings handed over in the other direction would come out inside out
    return m.orient() if (caps or closed) and m.volume < 0 else m


def sweep(outline, path, scale=1, twist=0, up=None, caps=True, closed=False):
    """outline (x to the right, y up) moved along a path; scale: number, one per point, or (x, y) per point; twist in degrees over the whole way; up as in frames"""
    P, o = _path(path, closed), _outline(outline)
    s = np.asarray(scale, float)
    if s.ndim == 2 and s.shape == (len(P), 2): pass
    else: s = np.repeat(_per('scale', s, len(P))[:, None], 2, 1)
    return _bend(P, frames(P, up, closed), np.broadcast_to(o, (len(P),) + o.shape), s, closed, caps, twist)


def lathe(profile, sides=48, caps=True):
    """(radius, z) points turned around z; a profile that ends where it starts gives a ring, open ends are closed flat"""
    p = _points('profile', profile, 2, 2)
    if (p[:, 0] < -1e-9).any(): raise ValueError('a radius of the profile is below 0')
    p = np.maximum(p, (0, -np.inf))
    p = p[np.concatenate([[True], np.abs(np.diff(p, axis=0)).max(1) > 1e-9])]
    if len(p) < 2: raise ValueError('lathe: the profile needs 2 different points')
    loop = len(p) > 3 and np.linalg.norm(p[0] - p[-1]) < 1e-9
    if loop: p = p[:-1]
    q = np.roll(p, -1, 0)
    if ((p[:, 0] + q[:, 0]) * (q[:, 1] - p[:, 1]))[:None if loop or caps else -1].sum() < 0: p = p[::-1]
    c = circle(1, sides)
    S = np.stack([np.concatenate([c * a, np.full((sides, 1), z)], 1) for a, z in p])
    return _skin(S, loop=loop, caps=caps)


def ribbon(path, width, up=(0, 0, 1), cuts=1, thick=0):
    """strip along points, facing up; width one number or one per point; thick = 0 is a single sheet"""
    P = _path(path)
    w = _per('width', width, len(P))
    if thick: return sweep(rect(1, 1), P, np.stack([w, np.full(len(P), _num('thick', thick))], 1), up=up)
    T, R, U = frames(P, up)
    x = np.linspace(-.5, .5, _count('cuts', cuts, 1) + 1) * w[:, None]
    L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
    y = np.broadcast_to(L[:, None], x.shape)
    return _skin(P[:, None] + x[..., None] * R[:, None], wrap=False, caps=False, uv=np.stack([x, y], 2), loc=np.stack([x, 0 * x, y], 2))


def rope(path, r, strands=3, lay=7, sides=10, closed=False):
    """twisted strands along a path; r = outer radius, lay = length of one turn in radii"""
    r, lay, strands = _num('r', r), _num('lay', lay), _count('strands', strands, 2, 12)
    P = _path(path, closed)
    line = np.concatenate([P, P[:1]]) if closed else P
    L = float(np.linalg.norm(np.diff(line, axis=0), axis=1).sum())
    turns = L / (r * lay)
    if closed: turns = max(1, round(turns))
    n = min(max(int(turns * 14), len(P), 3), 20000)
    P = resample(line, n + 1)[:-1] if closed else resample(line, n)
    T, R, U = frames(P, None, closed)
    q = r / (1 + 1 / np.sin(np.pi / strands))  # strands that touch each other inside r
    out = []
    for i in range(strands):
        a = (np.arange(n) / n if closed else np.linspace(0, 1, n)) * turns * 2 * np.pi + i * 2 * np.pi / strands
        # a little too thick: yarn is soft, neighbours press into each other
        out.append(tube(P + (R * np.cos(a)[:, None] + U * np.sin(a)[:, None]) * (r - q), q * 1.08, sides, closed=closed))
    return pieces(out)


def chain(path, link=.06, r=.007, width=0, sides=10):
    """round-wire links along a path: outer length of a link, radius of the wire, outer width (0 = .66 of the length)"""
    link, r = _num('link', link), _num('r', r)
    w = _num('width', width or link * .66) / 2 - r
    if link < 6 * r or w < 1.5 * r: raise ValueError(f'the links leave no hole: with r={r:g} a link needs length {6 * r:g} and width {5 * r:g} or more')
    P = _path(path)
    pitch = link - 3.7 * r  # a little play between the links
    L = float(np.linalg.norm(np.diff(P, axis=0), axis=1).sum())
    n = _count('number of links', max(1, int(L / pitch + 1.0001)), 1, 5000)
    s = max(link / 2 - r - w, 0)
    a = np.linspace(0, np.pi, 9)
    o = np.concatenate([np.stack([np.cos(a) * w, np.sin(a) * w + s], 1), np.stack([-np.cos(a) * w, -np.sin(a) * w - s], 1)])
    one = tube(np.stack([o[:, 0], 0 * o[:, 0], o[:, 1]], 1), r, sides, closed=True)
    if n == 1: return one.at(P.mean(0))
    Q = resample(P, max(n * 4, 2))
    T, R, U = frames(Q)
    out = []
    for i in range(n):
        j = min(int(round((i * pitch) / L * (len(Q) - 1))), len(Q) - 1) if L > 0 else 0
        x, y = (R[j], U[j]) if i % 2 else (U[j], -R[j])
        p = np.array([np.interp(i * pitch, np.linspace(0, L, len(Q)), Q[:, c]) for c in range(3)])
        out.append(one.xform(np.stack([x, np.cross(T[j], x), T[j], p], 1)))
    return pieces(out)


def grid(size=(1, 1), n=(1, 1)):
    """flat rectangle in xy, facing up, cut into n cells"""
    s, n = np.broadcast_to(np.asarray(size, float), (2,)), np.broadcast_to(np.asarray(n), (2,))
    x, y = (np.linspace(-.5, .5, _count('n', c, 1) + 1) * _num('size', q) for c, q in zip(n.tolist(), s))
    X, Y = np.meshgrid(x, y)
    return _skin(np.stack([X, Y, 0 * X], 2), wrap=False, caps=False, uv=np.stack([X, Y], 2))


def rock(r=.5, seed=0, rough=.3, stretch=(1, .85, .7), flat=.25, levels=5):
    """boulder with broken faces and worn ridges; rough 0 = pebble .. 1 = jagged; flat = how much of the foot is cut off; levels as in ico"""
    R, rough, rng = _num('r', r), min(max(float(rough), 0), 1), np.random.default_rng(seed)
    m = ico(1, levels)
    d = np.asarray(m.v).copy()
    # the stone is what random cuts leave of a ball; a soft minimum rounds the ridges between them
    n = _unit(rng.normal(size=(int(9 + 14 * rough), 3)))
    h = 1 - .5 * min(rough * 2.2, 1) * rng.uniform(.1, 1, len(n))
    c = d @ n.T
    reach = np.where(c > .05, h / np.maximum(c, .05), 9)
    sharp = 12 + 110 * rough
    out = -np.log(np.exp(-sharp * np.minimum(reach, 3)).sum(1) + np.exp(-sharp)) / sharp
    p = k.P + tuple((rng.random(3) * 60 + 3).tolist())
    layer = k.fbm(p * 1.3, detail=4, rough=.55) - .5 + .5 * rough * (k.ridged(p * 2.1, detail=4, rough=.6) - .5) + .10 * rough * (k.fbm(p * 9, detail=3) - .5)
    v = d * (out * (1 + (.10 + .24 * rough) * layer.at(d * out[:, None])))[:, None] * _radii(stretch)
    if flat > 0:
        low = float(v[:, 2].min()) * (1 - min(float(flat), .9))
        v[:, 2] = np.where(v[:, 2] < low, low + (v[:, 2] - low) * .06, v[:, 2])
    v = (v - (v.max(0) + v.min(0)) / 2) * R
    return k.mesh(v, m.f, loc=v, piece=.5)


def card(size=(1, 1), bend=0, fold=0, cuts=4, taper=1):
    """leaf or grass card with uv 0..1, standing on the origin and facing -y; bend = degrees it curls towards the front, fold = V along the middle in degrees, taper = width at the top"""
    w, h = (_num('size', s) for s in np.broadcast_to(np.asarray(size, float), (2,)))
    n = _count('cuts', cuts, 1)
    t = np.linspace(0, 1, n + 1)
    a = np.radians(float(bend)) * (t[1:] + t[:-1]) / 2
    y, z = np.concatenate([[0], np.cumsum(-np.sin(a))]) * h / n, np.concatenate([[0], np.cumsum(np.cos(a))]) * h / n
    u = np.linspace(0, 1, 3 if fold else 2)
    q, b = np.radians(float(fold)) / 2, np.radians(float(bend)) * t
    x = (u - .5) * w * (1 + (float(taper) - 1) * t)[:, None]
    lift = np.abs(x) * np.sin(q)
    S = np.stack([x * np.cos(q), y[:, None] - lift * np.cos(b)[:, None], z[:, None] - lift * np.sin(b)[:, None]], 2)
    return _skin(S, wrap=False, caps=False, uv=np.stack([np.broadcast_to(u, x.shape), np.broadcast_to(t[:, None], x.shape)], 2))


# ---------- letters ----------

# strokes on a cell 4 wide and 6 high: points 'xy', a stroke per word; '~' stands for the next curve of _ROUND, '.' is a dot
_FONT = {
    'A': '002640 1232', 'B': '0006 ~ ~', 'C': '~', 'D': '0006 ~', 'E': '40000646 0333', 'F': '000646 0333', 'G': '~ 414323',
    'H': '0006 4046 0343', 'I': '2026 1030 1636', 'J': '4641 ~', 'K': '0006 4603 1340', 'L': '060040', 'M': '0006224640', 'N': '00064046', 'O': '~', 'P': '0006 ~',
    'Q': '~ 2240', 'R': '0006 ~ 2340', 'S': '~', 'T': '2026 0646', 'U': '0602 ~', 'V': '062046', 'W': '0610233046', 'X': '0046 0640',
    'Y': '062346 2320', 'Z': '06460040', '0': '~', '1': '152620 1030', '2': '~ 0040', '3': '~', '4': '30360242', '5': '46060413 ~',
    '6': '~', '7': '064610', '8': '~', '9': '~', '-': '1333', '+': '1333 2224', '.': '.20', ',': '2110', ':': '.21 .24', '!': '2622 .20',
    '?': '~ .20', "'": '2624', '"': '1614 3634', '/': '0046', '(': '~', ')': '~', '=': '1232 1434', '_': '0040', '*': '1234 1432 2125', '#': '1016 3036 0242 0444', '&': '~',
}
_ROUND = {
    'C': [(4, 4.9), (3, 5.9), (1.6, 6), (.4, 5), (0, 3), (.4, 1), (1.6, 0), (3, .1), (4, 1.1)], 'G': [(4, 4.9), (3, 5.9), (1.6, 6), (.4, 5), (0, 3), (.4, 1), (1.6, 0), (3, .1), (4, 1.1)],
    'O': [(2, 0), (.6, .7), (0, 3), (.6, 5.3), (2, 6), (3.4, 5.3), (4, 3), (3.4, .7), (2, 0)], '0': [(2, 0), (.7, .8), (.3, 3), (.7, 5.2), (2, 6), (3.3, 5.2), (3.7, 3), (3.3, .8), (2, 0)],
    'S': [(3.8, 5), (3, 5.9), (1.6, 6), (.4, 5.2), (.4, 4), (1.4, 3.2), (2.7, 2.8), (3.8, 2), (3.7, .8), (2.6, 0), (1.1, .05), (0, 1)], 'D': [(0, 6), (1.8, 6), (3.4, 5.1), (4, 3), (3.4, .9), (1.8, 0), (0, 0)],
    'B': [[(0, 6), (2.3, 6), (3.5, 5.5), (3.5, 3.8), (2.3, 3.2), (0, 3.2)], [(0, 3.2), (2.5, 3.2), (3.9, 2.5), (3.9, .7), (2.5, 0), (0, 0)]], 'P': [(0, 6), (2.4, 6), (3.8, 5.4), (3.8, 3.5), (2.4, 2.8), (0, 2.8)],
    'R': [(0, 6), (2.4, 6), (3.8, 5.4), (3.8, 3.5), (2.4, 2.8), (0, 2.8)], 'J': [(4, 1.6), (3.4, .4), (2, 0), (.6, .4), (0, 1.6)], 'U': [(0, 2), (.5, .5), (2, 0), (3.5, .5), (4, 2)],
    '2': [(.2, 4.6), (.8, 5.7), (2, 6), (3.3, 5.6), (3.7, 4.4), (3, 3), (.1, 0)], '3': [(.3, 5.3), (1.4, 6), (3, 5.8), (3.5, 4.6), (2.9, 3.5), (1.6, 3.2), (3, 2.9), (3.8, 1.7), (3.1, .3), (1.6, 0), (.1, .7)],
    '5': [(.4, 3.3), (2, 3.8), (3.5, 3.2), (3.8, 1.8), (3.1, .4), (1.6, 0), (.1, .6)], '6': [(3.3, 5.8), (1.4, 5), (.3, 3), (.3, 1.2), (1.2, .1), (2.8, .1), (3.8, 1.2), (3.6, 2.9), (2.2, 3.6), (.8, 3), (.3, 1.8)],
    '8': [(2, 3.2), (.7, 3.8), (.6, 5.2), (2, 6), (3.4, 5.2), (3.3, 3.8), (2, 3.2), (.4, 2.4), (.3, .8), (2, 0), (3.7, .8), (3.6, 2.4), (2, 3.2)], '9': [(.7, .2), (2.6, 1), (3.7, 3), (3.7, 4.8), (2.8, 5.9), (1.2, 5.9), (.2, 4.8), (.4, 3.1), (1.8, 2.4), (3.2, 3), (3.7, 4.2)],
    '?': [(.4, 4.8), (1, 5.8), (2.2, 6), (3.5, 5.4), (3.5, 4.1), (2.3, 3.1), (2, 1.9)], '(': [(3, 6.3), (1.8, 4.6), (1.8, 1.4), (3, -.3)], ')': [(1, 6.3), (2.2, 4.6), (2.2, 1.4), (1, -.3)],
    '&': [(4, 0), (1.2, 4), (1.2, 5.5), (2.1, 6), (2.9, 5.4), (2.6, 4.1), (.6, 2.4), (.2, 1), (1.4, 0), (2.8, .4), (3.8, 2.4)],
}


_ROUND['Q'] = _ROUND['O']


def _strokes(c):
    out, curves = [], _ROUND.get(c, [])
    curves = list(curves) if curves and isinstance(curves[0], list) else [curves]
    for w in _FONT[c].split():
        if w[0] == '~':
            out.append(curve(curves.pop(0)))
            continue
        w = w.lstrip('.')
        p = [(int(w[i]), int(w[i + 1])) for i in range(0, len(w), 2)]
        out.append(np.array(p if len(p) > 1 else p * 2, float) + (np.zeros((max(len(p), 2), 2)) if len(p) > 1 else [(0, 0), (0, .01)]))
    return out


def text(s, size=.1, depth=.01, weight=.15, gap=.3):
    """raised letters A-Z 0-9 and marks, readable from +z, rot=(90, 0, 0) turns them to the front; size = height, weight = stroke as a share of it; edges are chamfered, so a filter for faces that look straight up leaves gaps"""
    size, depth, w = _num('size', size), _num('depth', depth), min(_num('weight', weight), .4) * 3
    s = str(s).upper()
    bad = sorted(set(s) - set(_FONT) - set(' \n'))
    if bad: raise ValueError(f'no letter for {" ".join(bad)}; there are A-Z 0-9 {"".join(c for c in _FONT if not c.isalnum())}')
    if not s.strip() or len(s) > 400: raise ValueError('text needs 1 to 400 letters')
    e, made, out = size / 6, {}, []
    lines = s.split('\n')
    step = 4 + 2 * w + max(float(gap), 0) * 4 - w
    for row, line in enumerate(lines):
        for i, c in enumerate(line):
            if c == ' ': continue
            if c not in made:
                q = k.vec(k.P.x, k.P.y, 0)
                d = None
                for p in _strokes(c):
                    p3 = np.concatenate([p, np.zeros((len(p), 1))], 1) * e
                    one = k.sd_path(q, p3.tolist(), w * e)
                    d = one if d is None else k.minimum(d, one)
                h = depth / 2
                pad = (w + .5) * e
                m = k.solid(k.maximum(d, k.abs(k.P.z) - h), ((-pad, -pad - .3 * e, -h * 1.3), (4 * e + pad, 6.3 * e + pad, h * 1.3)), min(w * e / 3, depth / 1.6))
                m = m.decimate(max_err=e * .012)
                m['loc'], m['piece'] = m.v, .5
                made[c] = m
            out.append(made[c].at(((i - (len(line) - 1) / 2) * step * e - 2 * e, ((len(lines) - 1) / 2 - row) * size * 1.5 - 3 * e, 0)))
    return pieces(out)
