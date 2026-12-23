# Creature library: bodies, fins, limbs, eyes, teeth, bones and clip functions. A creature looks along -y with z up; its left is +x.
# Shapes return meshes to place with .at() and to weld with k.join, k.remesh or the sd_* solids. Clip functions return fn(t) for rig.clip:
# t runs 0..1 over the clip and fn gives a pose {bone: (yaw, pitch, roll) in degrees}; add them up with k.poses.
import numpy as np
import kiln as k


def _hyp(a): return np.sqrt((a * a).sum(-1))


# ---------- shapes ----------

def body(rows, rings=64, sides=32, blunt=(True, False)):
    """trunk, head or whole fish from cross-sections along y, nose first: rows of (y, bottom z, top z, half width[, shape 2 = oval, 4 = boxy, 1.4 = keeled[, height of the widest line 0..1]]); blunt = round off the (front, back) where it closes. m['skin'] = metres (round from the back, -from the nose) for mat_scales(on=k.attr('skin', 2)), m['along'] = 0 nose .. 1 tail"""
    R = [tuple(float(x) for x in r) for r in rows]
    if len(R) < 2 or any(not 4 <= len(r) <= 6 for r in R): raise ValueError('body: rows must be 2 or more of (y, bottom, top, half width[, shape[, widest]])')
    R = np.array([r + (2., .5)[len(r) - 4:] for r in R])
    if not np.isfinite(R).all(): raise ValueError('body: a number of the rows is not finite')
    if (np.diff(R[:, 0]) <= 0).any(): raise ValueError('body: the y of the rows must rise, from the nose (front is -y) to the tail')
    if (R[:, 2] < R[:, 1]).any() or (R[:, 3] < 0).any(): raise ValueError('body: each row needs bottom <= top and half width >= 0')
    if (R[:, 4] < .5).any() or (R[:, 5] <= 0).any() or (R[:, 5] >= 1).any(): raise ValueError('body: shape must be .5 or more and widest between 0 and 1')
    if not 8 <= rings <= 2048 or not 8 <= sides <= 1024: raise ValueError('body: rings must be 8 to 2048 and sides 8 to 1024')
    n, m = int(rings), int(sides) // 2 * 2
    y0, y1 = R[0, 0], R[-1, 0]
    t = np.linspace(0, 1, n)
    # rings crowd towards an end that is rounded, where the outline turns fastest
    a, b = (1 - np.cos(t * np.pi / 2), np.sin(t * np.pi / 2))
    t = t if not any(blunt) else (1 - np.cos(t * np.pi)) / 2 if all(blunt) else a if blunt[0] else b
    y = y0 + (y1 - y0) * t
    half = np.stack([(R[:, 2] - R[:, 1]) / 2, R[:, 3]], 1)
    size = k.spline(R[:, 0], half, y)
    near = np.sqrt(np.maximum(k.spline(R[:, 0], half ** 2, y), 0))
    w = np.zeros(n)
    if blunt[0]: w = np.maximum(w, 1 - np.clip((y - y0) / (R[1, 0] - y0), 0, 1))
    if blunt[1]: w = np.maximum(w, 1 - np.clip((y1 - y) / (y1 - R[-2, 0]), 0, 1))
    w = (w * w * (3 - 2 * w))[:, None]
    size = size * (1 - w) + near * w
    mid, p, wide = (k.spline(R[:, 0], v, y)[:, None] for v in ((R[:, 1] + R[:, 2]) / 2, R[:, 4], R[:, 5]))
    # even steps along the outline of each ring, starting on the belly
    q = np.linspace(0, 2 * np.pi, 8 * m, endpoint=False)
    s, c = np.sin(q)[None], -np.cos(q)[None]
    X, Z = np.sign(s) * np.abs(s) ** (2 / p), np.sign(c) * np.abs(c) ** (2 / p)
    lift = (2 * wide - 1) * (1 - Z * Z)
    P = np.stack([X * size[:, 1:], (Z + lift) * size[:, :1]], 2)
    closed = np.concatenate([P, P[:, :1]], 1)
    L = np.concatenate([np.zeros((n, 1)), np.cumsum(_hyp(np.diff(closed, axis=1)), 1)], 1)
    S, arc = [], []
    for i in range(n):
        at = np.linspace(0, L[i, -1], m, endpoint=False)
        S.append(np.stack([np.interp(at, L[i], closed[i, :, 0]), np.full(m, y[i]), np.interp(at, L[i], closed[i, :, 1]) + mid[i]], 1))
        arc.append(np.abs(at - L[i, -1] / 2))
    S = np.array(S)
    for i, first in ((0, 0), (n - 1, 1)):
        if size[i].min() < 1e-9: S[i] = S[i].mean(0)
    run = np.concatenate([[0], np.cumsum(np.hypot(np.diff(y), np.abs(np.diff(size.mean(1)))))])
    g = k.loft(S[:, ::-1])
    # read the painting coordinates off the ring each vertex came from
    v = g.v
    i = np.clip(np.searchsorted(y, v[:, 1] - 1e-7), 0, n - 1)
    d = _hyp(S[i] - v[:, None])
    j = np.argmin(d, 1)
    g['skin'] = np.stack([np.array(arc)[i, j], -run[i]], 1)
    g['along'] = (v[:, 1] - y0) / (y1 - y0)
    return g


def fin(rows, thick=(.02, .004), bend=0, rays=0, cuts=16, chords=14):
    """fin, wing, ear or blade that stands up along z with its front towards -y: rows of (height z, front y, back y) from the root; thick = at (root, tip); bend = metres the tip leans to +x; rays = number of ribs. m['fin'] = 0..1 (front to back, root to tip) for mat_fin"""
    R = np.asarray(rows, float)
    if R.ndim != 2 or R.shape[1] != 3 or len(R) < 2 or not np.isfinite(R).all(): raise ValueError('fin: rows must be 2 or more of (height, front y, back y)')
    if (np.diff(R[:, 0]) <= 0).any(): raise ValueError('fin: the heights must rise from the root')
    if (R[:, 2] < R[:, 1]).any() or R[0, 2] <= R[0, 1]: raise ValueError('fin: front y must lie before back y (the front is -y)')
    if not (min(thick) >= 0 and thick[0] > 0): raise ValueError('fin: thick must be above 0 at the root')
    if not 2 <= cuts <= 1024 or not 3 <= chords <= 1024 or not 0 <= rays <= 200: raise ValueError('fin: cuts 2..1024, chords 3..1024, rays 0..200')
    s = np.sin(np.linspace(0, np.pi / 2, int(cuts) + 1))
    z = R[0, 0] + (R[-1, 0] - R[0, 0]) * s
    e = k.spline(R[:, 0], R[:, 1:], z)
    n = int(max(chords, 4 * rays))
    c = (1 - np.cos(np.linspace(0, np.pi, n + 1))) / 2 if not rays else np.linspace(0, 1, n + 1) ** 1.15
    # thickness of a rounded front and a fine back edge
    t = 2.6 * (np.sqrt(c) - c) * (1 - .35 * c) + .10 * np.sqrt(np.clip(1 - c, 0, 1)) * np.sqrt(c)
    rib = 1 + .45 * np.cos(2 * np.pi * rays * c) * np.minimum(1, 6 * c * (1 - c)) if rays else 1
    c2 = np.concatenate([c, c[-2:0:-1]])
    side = np.concatenate([np.ones(n + 1), -np.ones(n - 1)])
    t2 = np.concatenate([t * rib, (t * rib)[-2:0:-1]]) * side
    wide = (e[:, 1] - e[:, 0])[:, None]
    h = (thick[0] + (thick[1] - thick[0]) * s)[:, None] / 2
    h = np.minimum(h, .35 * wide)
    round_ = np.sqrt(np.clip((1 - s) / .06, 0, 1))[:, None]
    X = t2[None] * h * (.25 + .75 * round_) + bend * (s * s)[:, None]
    Y = e[:, :1] + c2[None] * wide
    S = np.stack([X, Y, np.broadcast_to(z[:, None], X.shape)], 2)
    g = k.loft(S)
    v = g.v
    i = np.clip(np.searchsorted(z, v[:, 2] - 1e-7), 0, len(z) - 1)
    g['fin'] = np.stack([np.clip((v[:, 1] - e[i, 0]) / np.maximum(wide[i, 0], 1e-9), 0, 1), s[i]], 1)
    g['loc'] = v - np.stack([bend * s[i] ** 2, 0 * s[i], 0 * s[i]], 1)
    return g


def limb(points, r, sides=16, flat=1, n=0):
    """leg, arm, neck, tentacle or tail: a smooth round tube through points with one radius per point (add points for muscles and joints), round ends"""
    p = np.asarray(points, float)
    if p.ndim != 2 or p.shape[1] != 3 or len(p) < 2: raise ValueError('limb: points must be 2 or more of (x, y, z)')
    r = np.broadcast_to(np.asarray(r, float), (len(p),))
    path = k.curve(p, n or min(12 * (len(p) - 1) + 1, 2048))
    L = np.concatenate([[0], np.cumsum(_hyp(np.diff(path, axis=0)))])
    at = np.array([L[np.argmin(_hyp(path - q))] for q in p])
    at[0], at[-1] = 0, L[-1]
    if (np.diff(at) <= 0).any(): raise ValueError('limb: the points double back on each other; use fewer or spread them')
    return k.tube(path, k.spline(at, r, L), sides=sides, caps='round', flat=flat)


def horn(length=.2, r=.03, curl=60, twist=0, rings=0, flat=1, sides=12, n=0):
    """horn, tusk, claw, spike or beak from the origin up z to a point, bent by curl degrees towards -y; twist degrees out of that plane, rings = number of growth ridges"""
    if not (length > 0 and r > 0): raise ValueError('horn: length and r must be above 0')
    if not (0 <= rings <= 200 and 0 <= n <= 4096): raise ValueError('horn: rings must be 0 to 200 and n from 0 to 4096')
    if not (abs(curl) <= 3600 and abs(twist) <= 3600): raise ValueError('horn: curl and twist must be within 3600 degrees')
    n = int(n or max(12, 8 * rings, abs(curl) / 8, abs(twist) / 8))
    t = np.linspace(0, 1, n + 1)
    a, b = np.radians(curl) * t, np.radians(twist) * t
    d = np.stack([np.sin(a) * np.sin(b), -np.sin(a) * np.cos(b), np.cos(a)], 1)
    d = (d[1:] + d[:-1]) / 2
    path = np.concatenate([np.zeros((1, 3)), np.cumsum(d, 0)]) * length / n
    size = r * (1 - t ** 1.6) ** .9
    if rings: size = size * (1 + .10 * np.cos(2 * np.pi * rings * t) * (1 - t))
    size[-1] = 0
    return k.tube(path, size, sides=sides, flat=flat)


def eye(r=.02, bulge=.12, sides=32):
    """eyeball that looks along -y, with a raised cornea; paint it with mat_eye"""
    g = k.sphere(1, max(int(sides) // 2, 6), sides).at(rot=(90, 0, 0))
    v = np.array(g.v)
    d = np.sqrt(v[:, 0] ** 2 + v[:, 2] ** 2)
    g['loc'] = v
    lift = np.where(v[:, 1] < 0, np.clip(1 - (d / .62) ** 2, 0, 1), 0)
    g.v[:] = (v + np.stack([0 * d, -bulge * lift, 0 * d], 1)) * r
    return g


def lids(r=.02, upper=50, lower=35, thick=.12, tilt=0, n=20):
    """upper and lower eyelid around k.eye(r): degrees each is open above and below the middle (0 = shut), thick as a share of r, tilt = degrees the outer corner is raised"""
    if not r > 0 or not .02 <= thick <= 1: raise ValueError('lids: r must be above 0 and thick from .02 to 1')
    if not (0 <= upper < 110 and 0 <= lower < 110): raise ValueError('lids: upper and lower must be from 0 to below 110 degrees')
    if not 2 <= n <= 1024: raise ValueError('lids: n must be 2 to 1024')
    a = np.linspace(0, np.pi, int(n) + 1)
    out = []
    for open_, up in ((upper, 1), (lower, -1)):
        # sections of a shell that hinges on the x axis: an outer arc, back along an inner one, a round rim in front
        f, back = np.radians(max(open_, .3)), np.radians(130)
        arc = np.linspace(f, back, 14)
        o, i = 1.03 + thick, 1.03
        m, h = (o + i) / 2, (o - i) / 2
        rim = np.linspace(-np.pi / 2, np.pi / 2, 5)[1:-1]
        rad = np.concatenate([np.full(14, o), np.full(14, i), m + h * np.sin(rim)])
        ang = np.concatenate([arc, arc[::-1], f - h * np.cos(rim)])
        s = np.sin(a)[:, None]
        S = np.stack([np.cos(a)[:, None] * np.broadcast_to(rad, (len(a), len(rad))), -np.cos(ang) * rad * s, up * np.sin(ang) * rad * s], 2) * r
        # the corners of the lids narrow to a point on the axis
        S[0], S[-1] = (m * r, 0, 0), (-m * r, 0, 0)
        out.append(k.loft(S if up > 0 else S[:, ::-1]))
    return k.join(out).at(rot=(0, -tilt, 0))


def teeth(path, size=.02, n=12, up=(0, 0, 1), lean=0, curl=25, vary=.2, slim=.26, ends=.6, seed=0):
    """row of n teeth or spikes along a path (a jaw line), pointing along up; lean = degrees outwards, ends = size of the first and last, slim = radius as a share of the length"""
    if not 1 <= n <= 1000: raise ValueError('teeth: n must be 1 to 1000')
    if not size > 0: raise ValueError('teeth: size must be above 0')
    p = k.resample(path, 2 * int(n) + 1)[1::2]
    T = np.gradient(p, axis=0) if n > 1 else np.asarray(path, float)[-1:] - np.asarray(path, float)[:1]
    U = np.asarray(up, float) / max(_hyp(np.asarray(up, float)), 1e-12)
    out = p - np.asarray(path, float).mean(0)
    side = np.cross(T, U)
    side = side / np.maximum(_hyp(side)[:, None], 1e-12)
    side = side * np.where((side * out).sum(1, keepdims=True) < 0, -1, 1)
    rng = np.random.default_rng(seed)
    x = np.linspace(-1, 1, int(n)) if n > 1 else np.zeros(1)
    s = size * (1 - (1 - ends) * x * x) * (1 + vary * (rng.random(int(n)) - .5) * 2)
    a = np.radians(lean)
    one = horn(1, slim, curl, sides=10, n=8)
    parts = []
    for i in range(int(n)):
        z = U * np.cos(a) + side[i] * np.sin(a)
        # a tooth curls inwards, so its -y looks to the inside of the jaw
        y = side[i] * np.cos(a) - U * np.sin(a)
        M = np.stack([np.cross(y, z), y, z, p[i]], 1)
        v = np.concatenate([one.v * s[i], np.ones((len(one.v), 1))], 1) @ M.T
        m = one.copy()
        m.v[:] = v
        parts.append(m)
    return k.pieces(parts, seed)


def fuse(meshes, voxel=.01, melt=.04):
    """melts closed meshes that overlap (trunk, neck, limbs) into one skin of about voxel-sized faces and rounds the creases between them over melt metres"""
    if not (voxel > 0 and melt >= 0): raise ValueError('fuse: voxel must be above 0 and melt 0 or more')
    g = k.remesh(k.join(meshes), voxel)
    turns = min(int((melt / voxel) ** 2) + 1, 200)
    if melt:
        # creases are where relaxing the surface moves it outwards; keep only that, so nothing gets thinner
        way = k.smooth(g, turns, .5).v - g.v
        out = np.clip((way * g.n).sum(1) / (.25 * voxel), 0, 1)
        g.v[:] = g.v + way * (out * out * (3 - 2 * out))[:, None]
    return k.smooth(g, 3, .5)


# ---------- materials of parts ----------

@k.material
def mat_eye(iris='#c98a2b', pupil=.42, slit=1, white='#d9d2c0', size=.60, glow=0):
    """for k.eye: iris colour, pupil as a share of the iris, slit below 1 = narrow upright pupil (.25 cat), size of the iris; glow lights the iris"""
    p, c = k.attr('loc', 3), k.hex(iris) if isinstance(iris, str) else iris
    d = k.length(k.vec(p.x, p.z)) + (p.y > 0) * 2
    a = k.arctan2(p.z, p.x)
    q = d / size
    hole = k.length(k.vec(p.x / slit, p.z * (.6 + .4 * slit))) / size + (p.y > 0) * 2
    fibre = k.fbm(k.vec(k.cos(a) * 7, k.sin(a) * 7, q * 1.3 + .5), detail=4, rough=.6)
    ring = c * k.smoothstep(1.08, .72, q) * (.45 + 1.1 * fibre) * (.75 + .5 * k.smoothstep(1, .45, q))
    ring = k.mix(ring, k.minimum(c * 1.9 + .05, 1), .5 * k.smoothstep(pupil + .28, pupil + .04, hole))
    vein = k.smoothstep(.06, .01, k.abs(k.noise(p * 5 + .4 * k.noise(p * 13)))) * k.smoothstep(.75, 1.1, d)
    ball = (k.hex(white) if isinstance(white, str) else white) * (.72 + .3 * k.fbm(p * 3 + .4, detail=3)) * k.smoothstep(1.9, .8, d + .3)
    ball = k.mix(ball, ball * (1, .45, .38), .55 * vein)
    in_ = k.smoothstep(1.03, .97, q)
    open_ = k.smoothstep(pupil + .02, pupil - .02, hole)
    col = k.mix(ball * (1 - .5 * k.smoothstep(1.25, 1, q)), k.mix(ring, .004, open_), in_)
    return k.Mat(base=k.clip(col, 0, 1), rough=.07 + .15 * (1 - in_), emissive=col * glow * in_ if glow else None)


@k.material
def mat_fin(colour='#5a7f86', edge='#1f3138', ray='#c9c39a', rays=12, alpha=1, tatter=0, seed=0):
    """for k.fin and wings: membrane with ribs that fan out from the root, darker towards the rim; alpha below 1 = see-through, tatter 0..1 = torn rim"""
    c, e, r = (k.hex(x) if isinstance(x, str) else x for x in (colour, edge, ray))
    f = k.attr('fin', 2)
    u, s = f.x, f.y
    n = k.fbm(k.vec(u * 5, s * 4, seed + .4), detail=4)
    w = u * rays + .25 * k.noise(k.vec(u * 3, s * 3, seed))
    rib = k.smoothstep(.24, .03, k.abs(w - k.round(w)))
    joint = k.smoothstep(.18, .02, k.abs(k.mod(s * 14 + .3 * n + k.floor(w) * .37, 1) - .5)) * rib
    rim = k.smoothstep(.55, 1.05, k.maximum(s, u ** 2 * 1.02) + .5 * (n - .5))
    base = k.mix(c * (.72 + .56 * n), e, rim * .85)
    base = k.mix(base, k.mix(r, e, .55 * rim), .42 * rib)
    base = k.mix(base, base * .7, joint * .45)
    a = None
    if tatter: a = k.smoothstep(.03, -.01, k.maximum(s, u) - 1 + tatter * .5 * k.smoothstep(.42, .75, k.fbm(k.vec(u * 9, s * 3, seed + 3.4), detail=3)))
    if alpha < 1: a = k.maximum(alpha, .8 * rib) * (a if a is not None else 1)
    return k.Mat(base=k.clip(base, 0, 1), rough=.42 + .2 * n, height=.0014 * rib + .0005 * n, alpha=a, blend=alpha < 1, sided=a is not None)


# ---------- bones ----------

def bones(name, points, parent=None):
    """chain of bones along points for k.Rig: name + '1', '2', .. or a list with one name per bone; join dicts with {**a, **b}"""
    p = np.asarray(points, float)
    if p.ndim != 2 or p.shape[1] != 3 or len(p) < 2: raise ValueError('bones: points must be 2 or more of (x, y, z)')
    names = [f'{name}{i + 1}' for i in range(len(p) - 1)] if isinstance(name, str) else list(name)
    if len(names) != len(p) - 1: raise ValueError(f'bones: {len(p)} points make {len(p) - 1} bones, got {len(names)} names')
    return {b: (tuple(p[i]), tuple(p[i + 1]), names[i - 1] if i else parent) for i, b in enumerate(names)}


def both_sides(chain):
    """bones of one side (names that end in _l or _r) with their mirror image across x"""
    def other(b): return b[:-2] + {'_l': '_r', '_r': '_l'}[b[-2:]] if isinstance(b, str) and b[-2:] in ('_l', '_r') else b
    out = dict(chain)
    for b, (h, t, p) in chain.items():
        if other(b) == b: raise ValueError(f"both_sides: the bone name '{b}' must end in _l or _r")
        out[other(b)] = ((-h[0], h[1], h[2]), (-t[0], t[1], t[2]), other(p))
    return out


# ---------- clips ----------

def undulate(names, sway=18, waves=.6, beats=1, axis='yaw', start=.25, lag=0, hold=0):
    """clip function: a wave that runs down a chain of bones, listed from the body to the tip: fish and snake bodies, tails, tentacles, ears. sway = degrees at the tip, start = share of it at the first bone, waves = how many fit in the chain, beats per clip (whole numbers loop), lag 0..1 shifts it in time, hold = constant degrees each"""
    names = [names] if isinstance(names, str) else list(names)
    if axis not in ('yaw', 'pitch', 'roll'): raise ValueError(f"undulate: axis must be 'yaw', 'pitch' or 'roll', got {axis!r}")
    i, n = ('yaw', 'pitch', 'roll').index(axis), len(names)
    def fn(t):
        out = {}
        for j, b in enumerate(names):
            u = j / max(n - 1, 1)
            a = [0, 0, 0]
            a[i] = hold + sway * (start + (1 - start) * u) * np.sin(2 * np.pi * (beats * t - waves * u - lag))
            out[b] = tuple(a)
        return out
    return fn


def gait(rig, feet, stride=.5, lift=.1, duty=.6, bob=.015, sway=0, crouch=.02):
    """clip function: walk or run on the spot for a creature that faces -y. feet = {lowest leg bone: phase 0..1}: its tip steps, it and its parent bend. Walk {l: 0, r: .5} duty .6; run duty .35; trot = diagonal pairs in phase. Ground speed = stride / (duty * seconds of the clip)"""
    if not feet: raise ValueError('gait: feet is empty; give {bone: phase}')
    if not .05 <= duty <= .95: raise ValueError(f'gait: duty (share of the time a foot is down) must be .05 to .95, got {duty}')
    rest = {b: np.array(rig.tail(b), float) for b in feet}
    knee = {b: np.array(rig.head(b), float) for b in feet}
    hip = {b: np.array(rig.head(rig.parent(b)), float) for b in feet if rig.parent(b)}
    if len(hip) < len(rest): raise ValueError('gait: every foot bone needs a parent bone to bend with')
    beats = len({round(p % 1, 3) for p in feet.values()})
    def fn(t):
        ik = {}
        for b, phase in feet.items():
            u = (t + phase) % 1
            if u < duty: y, z = stride * (u / duty - .5), 0
            else:
                w = (u - duty) / (1 - duty)
                y, z = stride * (.5 - w * w * (3 - 2 * w)), lift * np.sin(np.pi * w) ** 1.5 * (1.15 - .3 * w)
            # the knee keeps to the side it bends to at rest
            line = rest[b] - hip[b]
            out = knee[b] - hip[b] - line * ((knee[b] - hip[b]) @ line) / max(line @ line, 1e-12)
            out = out / max(_hyp(out), 1e-9) if _hyp(out) > 1e-5 else np.array([0, -1., 0])
            size = _hyp(line)
            ik[b] = (tuple(rest[b] + (0, y, z)), tuple(knee[b] + out * size))
        return {'at': (sway * np.sin(2 * np.pi * t), 0, -crouch - bob * np.cos(2 * np.pi * beats * t)), 'ik': ik}
    return fn


def keyed(poses, loop=False):
    """clip function from key poses {time 0..1: {bone: (yaw, pitch, roll), 'at': (x, y, z)}} with smooth motion between; a bone missing from a key rests there"""
    if len(poses) < 2: raise ValueError('keyed: give 2 or more key poses {time: pose}')
    T = sorted(poses)
    names = sorted({b for p in poses.values() for b in p})
    keys = {b: np.array([np.asarray(poses[t].get(b, (0, 0, 0)), float) for t in T]) for b in names}
    if any(v.shape != (len(T), 3) for v in keys.values()): raise ValueError('keyed: every value must be 3 numbers')
    if loop and T[-1] < 1: T, keys = T + [T[0] + 1], {b: np.concatenate([v, v[:1]]) for b, v in keys.items()}
    def fn(t):
        if loop and t < T[0]: t = t + 1
        return {b: tuple(k.spline(T, v, t)) for b, v in keys.items()}
    return fn


def poses(*fns):
    """clip function that adds up several: turns of the same bone and 'at' are summed, 'ik' and 'look' merged"""
    def fn(t):
        out = {}
        for f in fns:
            for b, v in f(t).items():
                if b in ('ik', 'look'): out[b] = {**out.get(b, {}), **v}
                elif isinstance(v, dict) or len(v) != 3: raise ValueError(f"poses: bone '{b}' must be (yaw, pitch, roll) to be added")
                else: out[b] = tuple(np.add(out.get(b, (0, 0, 0)), v))
        return out
    return fn
