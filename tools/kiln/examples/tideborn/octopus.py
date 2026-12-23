"""The reef octopus (Pulpo, a Caribbean reef octopus grown to a 3 m span): brick red, pale suckers, papillae, gold eyes, eight arms.

  kiln run examples/tideborn/octopus.py
Origin = body centre; the arms rest on FLOOR below it (the game holds a swimmer 0.4 m or more over the bed). walk = crawl, run = jet
(the root turns about, mantle first, arms trailing), attack = the four front arms coil up until 0.42, then sweep and slap at 0.70.
"""
import math
import os

import numpy as np

import kiln
import swim as w
from sea import Geo, fbm, noise, smooth

FLOOR, TELL, BITE, TAU = -0.42, 0.42, 0.7, 2 * math.pi
X, Z = np.array([1.0, 0, 0]), np.array([0, 0, 1.0])
# per arm: angle from the front (deg, + = left), length, side wave (rad), phase, flat tip curl, upward tip curl (rad)
ARMS = [('L1', 22, 1.74, 0.34, 0.4, -0.6, 4.4), ('L2', 66, 1.86, 0.46, 2.2, 3.9, 0.7), ('L3', 113, 1.84, 0.38, 4.1, -2.0, 3.0), ('L4', 157, 1.76, 0.30, 1.1, 4.2, 0.2),
        ('R4', 203, 1.72, 0.36, 5.0, -3.6, 1.0), ('R3', 247, 1.88, 0.42, 0.9, 2.4, 2.6), ('R2', 294, 1.80, 0.50, 3.3, -4.1, 0.5), ('R1', 338, 1.70, 0.30, 2.7, 0.9, 4.1)]
BREAK = [0.0, 0.13, 0.29, 0.47, 0.68, 1.0]  # where the five bones of an arm begin, share of its length
BONES = lambda name: [f'Arm{name}_{j}' for j in range(1, 6)]


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


def radius(t):
    return 0.0065 + 0.092 * np.clip(1 - t, 0, 1) ** 1.2


class Arm:
    """The centre line of one arm with a carried frame: dn starts downward and travels with the curl, so it is where the suckers are."""

    def __init__(self, name, deg, L, wave, ph, ch, cv):
        self.name, self.L, th = name, L, math.radians(deg)
        self.theta = math.atan2(math.sin(th), math.cos(th))
        self.side = 1.0 if self.theta > 0 else -1.0
        n = 1400
        t = np.linspace(0, 1, n)
        az = th + 1.2 * wave * np.sin(TAU * t * L / 1.15 + ph) * smooth(t, 0.12, 0.45) + ch * np.clip((t - 0.56) / 0.44, 0, 1) ** 2.1
        el = w.pchip([0, 0.1, 0.25, 0.42, 0.55, 1], [-0.2, -0.7, -0.5, -0.12, 0.02, 0.02], t)[:, 0] + cv * np.clip((t - 0.62) / 0.38, 0, 1) ** 1.7
        d = np.stack([np.cos(el) * np.sin(az), -np.cos(el) * np.cos(az), np.sin(el)], 1)
        p = np.array([0.075 * math.sin(th), -0.075 * math.cos(th), -0.075]) + np.concatenate([np.zeros((1, 3)), np.cumsum(d[:-1] * (L / (n - 1)), 0)])
        low = FLOOR + radius(t) * 0.85
        p[:, 2] = low + 0.025 * np.logaddexp(0, (p[:, 2] - low) / 0.025)
        self.t, self.p, self.T = t, p, unit(np.gradient(p, axis=0))
        N = np.zeros((n, 3))
        cur = -Z
        for i in range(n):
            cur = unit(cur - self.T[i] * (cur @ self.T[i]))
            N[i] = cur
        tw = -self.side * (0.75 + 0.9 * t)  # twist the underside outward, so the suckers show from the side
        B = np.cross(self.T, N)
        self.dn = N * np.cos(tw)[:, None] + B * np.sin(tw)[:, None]

    def at(self, t):
        f = lambda a: np.stack([np.interp(t, self.t, a[:, k]) for k in range(3)], -1)
        T = unit(f(self.T))
        dn = f(self.dn)
        dn = unit(dn - T * (dn * T).sum(-1, keepdims=True))
        return f(self.p), T, dn

    def weights(self, t):
        """{bone: weight} along the arm (t array)."""
        names = ['Root', *BONES(self.name)]
        c = [0.02] + [(a + b) / 2 for a, b in zip(BREAK, BREAK[1:])]
        t = np.atleast_1d(t)
        return {n: np.interp(t, c, np.eye(6)[i]) for i, n in enumerate(names)}


def grid(P, U, caps=None, loop=False, dens=1.0):
    """Closed tube or (loop) torus from rings P (k,m,3) with uv U (k,m+1,2) in metres; caps = (first point, last point)."""
    k, m = P.shape[:2]
    I, J = [a.ravel() for a in np.meshgrid(np.arange(k if loop else k - 1), np.arange(m), indexing='ij')]
    I1, J1 = (I + 1) % k, (J + 1) % m
    f = np.stack([I * m + J, I * m + J1, I1 * m + J1, I1 * m + J], 1)
    if loop:
        U = np.concatenate([U, U[:1] + (U[-1:] - U[-2:-1])])
    uv = np.stack([U[I, J], U[I, J + 1], U[I + 1, J + 1], U[I + 1, J]], 1)
    v = P.reshape(-1, 3)
    fs, us = [f], [uv]
    if caps:
        v = np.concatenate([v, np.asarray(caps, float)])
        for c, row, step in ((k * m, 0, -1), (k * m + 1, k - 1, 1)):
            j = np.arange(m)
            a, b = (row * m + (j + 1) % m, row * m + j) if step < 0 else (row * m + j, row * m + (j + 1) % m)
            fs.append(np.stack([np.full(m, c), a, b, np.full(m, -1)], 1))
            ua, ub = (U[row, j + 1], U[row, j]) if step < 0 else (U[row, j], U[row, j + 1])
            h = np.linalg.norm(v[c] - P[row].mean(0)) + np.linalg.norm(P[row] - P[row].mean(0), axis=1).mean()
            us.append(np.stack([(ua + ub) / 2 + (0, step * h), ua, ub, ua], 1))
    g = Geo(v, np.concatenate(fs), None, uv=np.concatenate(us), dens=dens)
    return w._solid(g)


def ring_uv(P, v):
    """uv for rings: arc length round each ring, centred; v (k,) along."""
    e = np.linalg.norm(np.roll(P, -1, 1) - P, axis=2)
    a = np.concatenate([np.zeros((len(P), 1)), np.cumsum(e, 1)], 1)
    return np.stack([a - a[:, -1:] / 2, np.repeat(np.asarray(v)[:, None], a.shape[1], 1)], -1)


def tube(path, rad, m, bone, dens=1.0, tip=True):
    path, rad = np.asarray(path, float), np.asarray(rad, float)
    T = unit(np.gradient(path, axis=0))
    a = unit(np.cross(T, [0.31, 0.52, 0.8]))
    b = np.cross(T, a)
    ph = np.arange(m) * TAU / m
    P = path[:, None] + rad[:, None, None] * (np.cos(ph)[None, :, None] * a[:, None] + np.sin(ph)[None, :, None] * b[:, None])
    v = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])
    end = path[-1] + T[-1] * rad[-1] * (0.8 if tip else -1.6)  # tip=False: the end is pushed in, a dark mouth
    g = grid(P, ring_uv(P, v), (path[0] - T[0] * rad[0] * 0.5, end), dens=dens)
    g.bones = {bone: np.ones(len(g.v))}
    return g


def bezier(a, b, c, k):
    t = np.linspace(0, 1, k)[:, None]
    return (1 - t) ** 2 * np.array(a) + 2 * t * (1 - t) * np.array(b) + t * t * np.array(c)


# ---------- skin ----------

def warts(P, size, seed, keep=0.6):
    """Papillae: round bumps on a jittered lattice; 0..1, only `keep` of the cells grow one."""
    rng = np.random.default_rng(seed)
    jit, sz = rng.random((4096, 3)), rng.random(4096)
    q = P / size
    i = np.floor(q).astype(np.int64)
    out = np.zeros(len(P))
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for dz in (-1, 0, 1):
                c = i + (dx, dy, dz)
                h = ((c[:, 0] * 73856093) ^ (c[:, 1] * 19349663) ^ (c[:, 2] * 83492791)) & 4095
                d = np.linalg.norm(q - c - jit[h], axis=1)
                k = np.clip((sz[h] - (1 - keep)) / keep, 0, 1)
                out = np.maximum(out, k * np.clip(1 - (d / (0.3 + 0.35 * k)) ** 2, 0, 1) ** 1.5)
    return out


def colour(P, N, bump, pale):
    """Brick-red hide. pale (n,) 0..1 = the soft underside."""
    big, mid = fbm(P * 4.2, 31, 4), fbm(P * 11, 32, 3)
    c = w.ramp(big + 0.45 * mid, (-0.5, '#58170f'), (-0.12, '#8c2616'), (0.14, '#b43a1f'), (0.5, '#da6230'))
    c = w.over(c, '#3d0f10', smooth(noise(P * 19, 33), 0.3, 0.75) * 0.55)
    c = w.over(c, '#ec9258', smooth(bump, 0.15, 0.85) * 0.75)
    c = w.over(c, '#f8c090', smooth(noise(P * 34, 34), 0.5, 0.85) * 0.4 + smooth(noise(P * 7.5, 35), 0.48, 0.75) * 0.3)
    under = np.maximum(pale, smooth(-N[:, 2], 0.35, 0.95) * 0.7)
    return w.over(c, '#dda088', under)


def skin_paint(g, pale, bump):
    P, N = g.v, g.normals()
    return w.paint(g, colour(P, N, bump, pale), 0.42 + 0.14 * bump + 0.06 * pale, 1.0 - 0.45 * pale)


# ---------- arms, suckers ----------

def arm_geo(A, fine, far=False):
    """far: the -lod file's arm, here and in the functions below."""
    k, m = (250, 48) if fine else (26, 6) if far else (35, 10)
    t = 1 - (1 - np.linspace(0, 0.995, k)) ** 1.15
    t = t * 0.995 / t[-1]
    if far:  # so few rings have to go where the arm curls
        turned = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(A.T, axis=0), axis=1))])
        along = A.t * A.L + 0.14 * turned
        t = np.interp(np.linspace(0, np.interp(0.995, A.t, along), k), along, A.t)
    p, T, dn = A.at(t)
    B = np.cross(T, dn)
    ph = np.arange(m) * TAU / m + math.pi  # column 0 = the back of the arm: the seam is opposite the suckers
    cs, sn = np.cos(ph), np.sin(ph)
    r = radius(t)[:, None] * (1 - 0.2 * np.clip(cs, 0, 1) ** 2)[None]
    if far:
        r = r * 1.085  # a hexagon of the same cross-section as the round arm
    P = p[:, None] + r[..., None] * (cs[None, :, None] * dn[:, None] + sn[None, :, None] * B[:, None])
    U = ring_uv(P, t * A.L)
    g = grid(P, U, (p[0] - T[0] * 0.02, p[-1] + T[-1] * 0.012))
    T_all = np.concatenate([np.repeat(t, m), [0, 1]])
    g.bones = A.weights(T_all)
    if fine:
        under = np.concatenate([np.tile(cs, k), [0, 0]])
        n = g.normals()
        fade = np.clip(radius(T_all) / 0.06, 0.15, 1)
        back = 1 - smooth(under, 0.1, 0.55)
        bump = (warts(g.v, 0.034, 41, 0.55) + 0.45 * warts(g.v, 0.015, 42, 0.8)) * back
        g.push((0.011 * bump + 0.0022 * fbm(g.v * 30, 43, 3) - 0.0035 * np.exp(-((under - 0.45) / 0.07) ** 2)) * fade)
        pale = smooth(under + 0.16 * fbm(g.v * 14, 44, 3), 0.32, 0.72)
        skin_paint(g, pale, np.clip(bump, 0, 1))
        g.col = w.over(g.col, '#4a1410', np.exp(-((under - 0.34) / 0.1) ** 2) * 0.55)  # the dark hem beside the sucker field
    return g


def suckers(A, fine, far=False):
    out, d, k = [], 0.085, 0
    while True:
        t = d / A.L
        rad = float(radius(t))
        sr = 0.43 * rad
        if sr < (0.018 if far else 0.0078):  # far: the small ones are only paint
            return out
        p, T, dn = (a[0] for a in A.at(np.array([t])))
        a = 0.40 * (1 if k % 2 else -1)
        u = unit(dn * math.cos(a) + np.cross(T, dn) * math.sin(a))
        e1 = unit(np.cross(u, T))
        e2 = np.cross(u, e1)
        c = p + u * rad * (1 - 0.2 * math.cos(a) ** 2)
        prof = [(1.08, -0.35), (1.04, 0.12), (0.9, 0.42), (0.68, 0.52), (0.46, 0.34), (0.24, 0.1)] if fine else [(1.2, -0.3)] if far else [(1.1, -0.3), (0.72, 0.40)]
        m = 14 if fine else 4 if far else 7
        ph = np.arange(m) * TAU / m
        ring = np.cos(ph)[:, None] * e1 + np.sin(ph)[:, None] * e2
        v = np.concatenate([np.concatenate([c + sr * (r * ring + h * u) for r, h in prof]), [c + u * sr * (0.02 if fine else 0.55 if far else 0.2)]])
        f = [[i * m + j, i * m + (j + 1) % m, (i + 1) * m + (j + 1) % m, (i + 1) * m + j] for i in range(len(prof) - 1) for j in range(m)]
        top = (len(prof) - 1) * m
        f += [[top + j, top + (j + 1) % m, len(v) - 1, -1] for j in range(m)]
        f = np.array(f)
        rel = v - c
        q = np.stack([rel @ e1, rel @ e2], 1)
        rr = np.linalg.norm(q, axis=1, keepdims=True)
        lift = np.concatenate([np.repeat([1.55 - r for r, _ in prof], m), [1.7]])[:, None] * sr  # unrolled: rim out, dish in
        q = q / np.maximum(rr, 1e-9) * (1.75 * sr - lift)
        q[-1] = 0
        g = Geo(v, f, None, uv=q[np.maximum(f, 0)], dens=1.0)
        if (g.normals() @ u).sum() < 0:
            w.flip(g)
        g.bones = A.weights(np.full(len(v), t))
        if fine:
            rn = np.concatenate([np.repeat([r for r, _ in prof], m), [0]])
            col = w.ramp(rn, (0.0, '#8d4038'), (0.3, '#b86a5c'), (0.55, '#e6c2ae'), (0.85, '#edcfbc'), (1.08, '#b56a54'))
            col = w.over(col, '#a8503c', 0.6 * (1 - smooth(np.full(len(g.v), t), 0.1, 0.36)))
            w.paint(g, col, 0.36, 0.15)
        out.append(g)
        d += sr * 2.05
        k += 1


# ---------- head, mantle, web ----------

#       centre y,     z,  half width
HEAD = [(-0.015, -0.135, 0.095), (-0.035, -0.075, 0.18), (-0.04, 0.012, 0.212), (0.015, 0.088, 0.178), (0.10, 0.148, 0.162),
        (0.215, 0.222, 0.238), (0.365, 0.300, 0.285), (0.525, 0.362, 0.262), (0.655, 0.402, 0.180), (0.725, 0.418, 0.075)]
HC = np.array([0, -0.03, 0.02])
EYES = []  # filled by place_eyes(): (side, point on the hull, outward, up)


def head_rings(k, m):
    tau = np.linspace(0, len(HEAD) - 1, k)
    h = w.pchip(np.arange(len(HEAD)), HEAD, tau)
    c = np.stack([np.zeros(k), h[:, 0], h[:, 1]], 1)
    T = unit(np.gradient(c, axis=0))
    U = unit(np.cross(X, T))
    a = np.arange(m) * TAU / m - math.pi / 2  # column 0 = underneath / behind
    P = c[:, None] + h[:, 2, None, None] * (np.cos(a)[None, :, None] * X + (np.sin(a) * 0.92)[None, :, None] * U[:, None])
    return tau, c, P


def place_eyes():
    _, _, P = head_rings(120, 100)
    v = P[:int(120 * 4 / 9)].reshape(-1, 3)
    EYES.clear()
    for sd in (1, -1):
        n = unit(np.array([sd * 0.80, -0.56, 0.36]))
        E = v[np.argmax(unit(v - HC) @ n)]
        up = unit(Z - n * n[2])
        q = v - E
        under = (np.linalg.norm(q - (q @ n)[:, None] * n, axis=1) < 0.06) & (np.linalg.norm(q, axis=1) < 0.16)
        EYES.append((sd, E, n, up, float(max(0.0, (q[under] @ n).max()))))


def turrets(P):
    """The eye mounds and the fleshy rim round each ball, shared by the game mesh and the high poly."""
    d3 = np.zeros_like(P)
    for _, E, n, up, _h in EYES:
        q = P - E
        d = np.linalg.norm(q, axis=1)
        rim = 0.008 * np.exp(-((d - 0.085) / 0.028) ** 2)
        d3 += (0.042 * np.exp(-(d / 0.11) ** 3) + rim)[:, None] * n
    return d3


def head_geo(fine, far=False):
    k, m = (230, 170) if fine else (22, 20) if far else (44, 34)
    tau, c, P = head_rings(k, m)
    v = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=2).mean(1))])
    g = grid(P, ring_uv(P, v), (c[0] - (0, 0, 0.025), c[-1] + unit(c[-1] - c[-2]) * 0.03), dens=1.2)
    T = np.concatenate([np.repeat(tau, m), [0, tau[-1]]])
    man, tip = smooth(T, 3.0, 5.0), smooth(T, 6.0, 7.8)
    g.bones = {'Mantle': man * (1 - tip), 'MantleTip': man * tip, 'Root': 1 - man}
    g.v = g.v + turrets(g.v)
    if fine:
        near = np.min([np.linalg.norm(g.v - (E + n * 0.05), axis=1) for _, E, n, _u, _h in EYES], axis=0)
        calm = smooth(near, 0.085, 0.14)
        bump = (warts(g.v, 0.062, 51, 0.5) + 0.5 * warts(g.v, 0.026, 52, 0.7)) * calm
        fold = np.sin(np.arctan2(g.v[:, 0], g.v[:, 2] - 0.25) * 11 + 2.5 * fbm(g.v * 5, 53, 3))
        crease = np.exp(-((near - 0.098) / 0.008) ** 2) + 0.7 * np.exp(-((near - 0.122) / 0.009) ** 2)  # skin folds round the eyes
        g.push(0.017 * bump + 0.0035 * fbm(g.v * 24, 54, 3) + 0.0045 * fold * smooth(T, 4.0, 6.0) - 0.006 * crease)
        skin_paint(g, np.zeros(len(g.v)), np.clip(bump, 0, 1))
        g.col = w.over(g.col, '#43120f', crease * 0.35 + np.exp(-(near / 0.085) ** 4) * 0.45)
        spine = np.exp(-(g.v[:, 0] / 0.07) ** 2) * smooth(T, 3.5, 5.5)
        g.col = w.over(g.col, '#5a1a14', spine * smooth(fbm(g.v * 16, 55, 3), -0.1, 0.35) * 0.65)
    return g


def eye_parts(fine, far=False):
    out = []
    for sd, E, n, up, h in EYES:
        sx = np.cross(up, n)
        r = 0.072
        c = E + n * (h + 0.042 + 0.022 - r)  # the apex clears the mound by 2 cm and more
        k, m = (26, 56) if fine else (3, 8) if far else (6, 16)
        th = np.linspace(0, math.radians(128), k + 1)[1:]
        a = np.arange(m) * TAU / m
        d = lambda t: np.sin(t)[:, None, None] * (np.cos(a)[None, :, None] * sx + np.sin(a)[None, :, None] * up) + np.cos(t)[:, None, None] * n
        P = c + r * d(th)
        U = np.stack([np.stack([th * r * np.cos(q), th * r * np.sin(q)], 1) for q in np.append(a, 0)], 1)
        v = np.concatenate([P.reshape(-1, 3), [c + n * r]])
        I, J = [x.ravel() for x in np.meshgrid(np.arange(k - 1), np.arange(m), indexing='ij')]
        J1 = (J + 1) % m
        f = np.concatenate([np.stack([I * m + J, I * m + J1, (I + 1) * m + J1, (I + 1) * m + J], 1), np.stack([np.full(m, k * m), (np.arange(m) + 1) % m, np.arange(m), np.full(m, -1)], 1)])
        uq = np.stack([U[I, J], U[I, J + 1], U[I + 1, J + 1], U[I + 1, J]], 1)
        ut = np.stack([np.zeros((m, 2)), U[0, 1:], U[0, :m], np.zeros((m, 2))], 1)
        g = Geo(v, f, None, uv=np.concatenate([uq, ut]), dens=2.6)
        if (g.normals() * (g.v - c)).sum() < 0:
            w.flip(g)
        g.bones = {'Root': np.ones(len(v))}
        if fine:
            q = g.v - c
            x, y, z = q @ sx / r, q @ up / r, q @ n / r
            ang = np.arccos(np.clip(z, -1, 1))
            fib = 0.09 * noise(np.stack([np.arctan2(y, x) * 8, ang * 3, ang * 0], 1), 61)
            col = w.ramp(ang + fib, (0.12, '#fff0a0'), (0.38, '#ffc21e'), (0.7, '#e07a10'), (0.86, '#4a1c08'), (1.02, '#1c0a08'), (1.2, '#6a2418'))
            bar = ((np.abs(x) / 0.62) ** 4 + (np.abs(y - 0.03 * np.cos(x * 5)) / 0.23) ** 4)  # the bar pupil of an octopus
            col = w.over(col, '#050304', smooth(-bar, -1.25, -0.8) * (z > 0))
            glint = np.exp(-(((x + 0.22 * sd) / 0.11) ** 2 + ((y - 0.30) / 0.10) ** 2) ** 2)
            col = w.over(col, '#ffffff', glint * (z > 0))
            w.paint(g, col, 0.06, 0.0)
        out.append(g)
        # heavy upper lid and a thin lower one: the look
        for lo_, hi_, rr, rad, lean in ((8, 172, 1.00, 0.020, 0.16), (205, 335, 1.02, 0.011, 0.0)):
            b = np.radians(np.linspace(lo_, hi_, 26 if fine else 5 if far else 8))
            ring = np.cos(b)[:, None] * sx * sd + np.sin(b)[:, None] * up  # sd: cos + = outer corner on both eyes
            fw = 0.60 if rad > 0.015 else 0.52
            path = c + r * rr * (math.sin(math.radians(60)) * ring + fw * n) + (lean * r * np.cos(b))[:, None] * up
            g = tube(path, rad * (0.35 + 0.65 * np.sin(np.linspace(0.12, math.pi - 0.12, len(b)))), 14 if fine else 4 if far else 6, 'Root', 1.5)
            if fine:
                g.push(0.003 * warts(g.v, 0.016, 62, 0.7))
                skin_paint(g, np.zeros(len(g.v)), warts(g.v, 0.016, 62, 0.7))
            out.append(g)
        for off, size in (((0.090, 0.010), 0.062), ((0.078, -0.060), 0.040)):  # cirri: the little horns over the eyes
            base = E + up * off[0] + sx * sd * off[1] + n * 0.006
            path = bezier(base, base + (n * 0.4 + up * 0.7) * size * 0.7, base + (up * 1.0 + n * 0.25 + sx * sd * 0.3) * size, 12 if fine else 3 if far else 4)
            g = tube(path, np.linspace(0.023, 0.009, len(path)) * (size / 0.062) ** 0.5, 14 if fine else 4 if far else 6, 'Root')
            if fine:
                g.push(0.004 * warts(g.v, 0.017, 63, 0.8))
                skin_paint(g, np.zeros(len(g.v)), smooth(np.linalg.norm(g.v - base, axis=1) / size, 0.2, 1.0))
            out.append(g)
    return out


def siphon(fine, far=False):
    path = bezier((-0.13, 0.03, -0.015), (-0.245, 0.03, -0.01), (-0.285, -0.075, -0.045), 24 if fine else 5 if far else 7)
    g = tube(path, np.linspace(0.062, 0.040, len(path)), 28 if fine else 6 if far else 9, 'Siphon', tip=False)
    if fine:
        d = np.linalg.norm(g.v - path[-1], axis=1)
        lip = np.exp(-((d - 0.040) / 0.008) ** 2)
        g.push(0.006 * lip + 0.003 * warts(g.v, 0.022, 64, 0.6))
        skin_paint(g, smooth(-d, -0.10, -0.03) * 0.5, warts(g.v, 0.022, 64, 0.6))
        g.col = w.over(g.col, '#1a0607', smooth(-d, -0.040, -0.024))
    return g


def web(arms, fine, far=False):
    """The skirt between the arms: one closed shell, scalloped, weighted to the two arms it spans."""
    na, nt = (34, 44) if fine else (4, 4) if far else (8, 8)
    top, bot, al, tt, wts = [], [], [], [], []
    t = np.linspace(0, 1, nt)
    for k, A in enumerate(arms):
        B = arms[(k + 1) % 8]
        for a in np.arange(na) / na:
            reach = 0.54 - 0.17 * math.sin(math.pi * a)  # metres along the arms: long on the arm, short between
            sd = t * reach
            pa, pb = A.at(sd / A.L)[0], B.at(sd / B.L)[0]
            p = pa * (1 - a) + pb * a
            p[:, 2] += 0.028 * math.sin(math.pi * a) * np.sin(math.pi * np.clip(t * 1.1, 0, 1))
            p[:, 2] = np.maximum(p[:, 2], FLOOR + 0.016)
            half = 0.0075 + 0.014 * (1 - t) ** 1.5
            top.append(p + half[:, None] * Z)
            bot.append(p - half[:, None] * Z)
            al.append(a)
            d = {}
            for arm, f in ((A, 1 - a), (B, a)):
                for n, x in arm.weights(sd / arm.L).items():
                    d[n] = d.get(n, 0) + f * x
            wts.append(d)
    P = np.concatenate([np.array(top), np.array(bot)[:, ::-1]], 1)  # profile: out over the top, back underneath
    na_, m = P.shape[:2]
    U = np.zeros((na_, m + 1, 2))
    for j in range(m + 1):
        half_ = j >= nt
        q = P[:, j % m]
        U[:, j] = q[:, :2] + ((0, 0) if not half_ else (2.0, 0))
    I, J = [x.ravel() for x in np.meshgrid(np.arange(na_), np.arange(m), indexing='ij')]
    I1, J1 = (I + 1) % na_, (J + 1) % m
    f = np.stack([I * m + J, I * m + J1, I1 * m + J1, I1 * m + J], 1)
    uv = np.stack([U[I, J], U[I, J + 1], U[I1, J + 1], U[I1, J]], 1)
    for side, j in enumerate((nt - 1, m - 1)):  # the two thin edges get strips of their own: across them the projection jumps 2 m and overlaps itself
        a, b = P[:, j], P[:, (j + 1) % m]
        step = np.linalg.norm(np.roll(a, -1, 0) - a, axis=1)
        h = np.linalg.norm(b - a, axis=1)
        x = np.concatenate([[0], np.cumsum(step)[:-1]])
        x = x - x[::na][np.arange(na_) // na]  # one strip per gap: a single long one would set the atlas scale
        y = 3.0 + side + 0.1 * (np.arange(na_) // na)
        corner = lambda dx, dy: np.stack([x + dx, y + dy], 1)
        uv[j::m] = np.stack([corner(0, 0), corner(0, h), corner(step, np.roll(h, -1)), corner(step, 0)], 1)
    g = w._solid(Geo(P.reshape(-1, 3), f, None, uv=uv, dens=0.75))
    names = sorted({n for d in wts for n in d})
    g.bones = {}
    for n in names:
        rows = []
        for d in wts:
            x = d.get(n, np.zeros(nt))
            rows.append(np.concatenate([x, x[::-1]]))
        g.bones[n] = np.concatenate(rows)
    if fine:
        under = np.tile(np.concatenate([np.zeros(nt), np.ones(nt)]), na_)
        edge = np.tile(np.concatenate([t, t[::-1]]), na_)
        aa = np.repeat(al, m)
        bump = warts(g.v, 0.036, 71, 0.5) * (1 - under)
        vein = np.abs(np.sin((aa * 3 + 0.5 * fbm(g.v * 9, 72, 3)) * math.pi))
        g.push(0.008 * bump + 0.003 * (1 - smooth(vein, 0.0, 0.35)) * (1 - under))
        skin_paint(g, under * 0.3, bump)
        g.col = w.over(g.col, '#4d1512', (1 - smooth(vein, 0.0, 0.3)) * 0.5 * (1 - under))
        g.col *= (0.82 + 0.24 * smooth(fbm(g.v * 14, 73, 3), -0.3, 0.4))[:, None]  # lighter than the original's 0.6: the whole web now has texels
        g.col = w.over(g.col, '#e0875a', smooth(warts(g.v, 0.05, 74, 0.45), 0.2, 0.7) * 0.45 * (1 - under))
        g.rgh += 0.1  # the thin lit hem
    return g


# ---------- rig and clips ----------

def turn(angle, axis):
    """Rotation matrix about axis (Rodrigues)."""
    x, y, z = unit(np.asarray(axis, float))
    K = np.array([[0, -z, y], [z, 0, -x], [-y, x, 0.0]])
    return np.eye(3) + math.sin(angle) * K + (1 - math.cos(angle)) * (K @ K)


def swing(a, b):
    """The shortest turn that takes direction a to direction b."""
    a, b = unit(a), unit(b)
    v = np.cross(a, b)
    n = float(np.linalg.norm(v))
    if n < 1e-9:
        return np.eye(3) if a @ b > 0 else turn(math.pi, np.cross(a, [0.31, 0.52, 0.8]))
    return turn(math.atan2(n, float(a @ b)), v)


def ypr(M):
    """(yaw, pitch, roll) with M = Rz(yaw) Rx(pitch) Ry(roll), the order of a kiln clip."""
    c = math.hypot(M[0, 1], M[1, 1])
    pitch = math.atan2(M[2, 1], c)
    if c < 1e-6:
        return (math.atan2(M[1, 0], M[0, 0]), pitch, 0.0)
    return (math.atan2(-M[0, 1], M[1, 1]), pitch, math.atan2(-M[2, 0], M[2, 2]))


def rot(yaw=0.0, pitch=0.0, roll=0.0):
    return turn(yaw, Z) @ turn(pitch, X) @ turn(roll, (0, 1, 0))


class Poser:
    """Arms are posed by where each of the five segments should point (in the root's frame); the joint angles follow."""

    def __init__(self, arms):
        self.arms = arms
        self.J = [A.at(np.array(BREAK))[0] for A in arms]
        self.D = [unit(np.diff(j, axis=0)) for j in self.J]

    def bend(self, k, lift, yaw):
        """Rest directions with each segment lifted by lift[j] and swung by yaw[j] radians (cumulative angles, not per joint)."""
        out = []
        for j in range(5):
            d = self.D[k][j]
            h = np.array([d[0], d[1], 0])
            h = unit(h) if np.linalg.norm(h) > 0.2 else np.array([math.sin(self.arms[k].theta), -math.cos(self.arms[k].theta), 0])
            out.append(turn(yaw[j], Z) @ turn(lift[j], np.cross(h, Z)) @ d)
        return np.array(out)

    def pose(self, T, root=(0, 0, 0), at=(0, 0, 0), mantle=(0, 0, 0), tip=(0, 0, 0), siphon=(0, 0, 0)):
        """T (8,5,3): segment directions in the root's frame."""
        o = {'Root': root, 'at': tuple(at), 'Mantle': mantle, 'MantleTip': tip, 'Siphon': siphon}
        for k, A in enumerate(self.arms):
            G = np.eye(3)
            for j, name in enumerate(BONES(A.name)):
                Gj = swing(self.D[k][j], T[k][j])
                o[name] = ypr(G.T @ Gj)
                G = Gj
        return o

    def low(self, pose):
        """Lowest and widest joint of a pose: the floor check."""
        lo, wide = 9.0, 0.0
        R0 = rot(*pose['Root'])
        for k, A in enumerate(self.arms):
            G, p = R0, R0 @ self.J[k][0] + pose['at']
            for j, name in enumerate(BONES(A.name)):
                G = G @ rot(*pose[name])
                p = p + G @ (self.J[k][j + 1] - self.J[k][j])
                lo, wide = min(lo, p[2]), max(wide, math.hypot(p[0], p[1]))
        return lo, wide


def clips_for(P):
    arms = P.arms
    phase = [0.0, 0.5, 0.12, 0.62, 0.37, 0.87, 0.25, 0.75]
    zero = [0] * 5

    def key(rig, name, sec, fn, loop=False, puff=lambda t: 1.0):
        poses = {}

        def f(t):
            pose = poses[t] = fn(t)
            out = {n: v if n == 'at' else tuple(math.degrees(a) for a in v) for n, v in pose.items()}
            x = puff(t)  # the mantle breathes: thinner is longer (the bone's y is its length)
            out['Mantle'] = {'rot': out['Mantle'], 'scale': (x, 1.0 + (1.0 - x) * 0.45, x)}
            return out
        rig.k.clip(name, round(sec * w.FPS) / w.FPS, f, loop=loop, fps=w.FPS)
        lows, wides = zip(*[P.low(p) for p in poses.values()])
        kiln.log(f'clip {name}: lowest joint {min(lows):.2f} m (floor {FLOOR}), widest {max(wides):.2f} m')

    def idle(t):
        a = TAU * t
        T = []
        for k, A in enumerate(arms):
            f = phase[k] * TAU
            lift = [0, 0, 0.07 * (0.5 + 0.5 * math.sin(a + f)), 0.20 * (0.5 + 0.5 * math.sin(a + f - 0.9)), 0.75 * (0.5 + 0.5 * math.sin(a + f - 1.9))]
            yaw = [0.025 * j * math.sin(a * (1 + (k % 3 == 0)) + 2 * f - 0.9 * j) for j in range(5)]
            T.append(P.bend(k, lift, yaw))
        return P.pose(T, at=(0, 0, 0.012 * math.sin(a)), mantle=(0.05 * math.sin(a), 0.05 * math.sin(2 * a), 0.03 * math.sin(a + 1)), tip=(0.08 * math.sin(a - 0.8), 0.05 * math.sin(2 * a - 0.7), 0),
                      siphon=(0.12 * math.sin(2 * a), 0, 0))

    def walk(t):
        T = []
        for k, A in enumerate(arms):
            p = TAU * (t + phase[k])
            up = max(0.0, math.sin(p)) ** 1.3
            reach = -0.30 * math.cos(p)
            lift = [0, 0.14 * up, 0.34 * up, 0.55 * up, 0.55 * up + 0.7 * max(0.0, math.sin(p + 0.8))]
            yaw = [-A.side * reach * q for q in (0.55, 0.85, 1.0, 1.0, 1.15)]
            T.append(P.bend(k, lift, yaw))
        a = TAU * t
        return P.pose(T, root=(0.05 * math.sin(a), 0.04 * math.sin(2 * a), 0.05 * math.sin(a)), at=(0, 0, 0.035 * math.sin(2 * a) + 0.02),
                      mantle=(0.10 * math.sin(a - 0.6), 0.07 * math.sin(2 * a - 0.8), 0), tip=(0.13 * math.sin(a - 1.3), 0.08 * math.sin(2 * a - 1.5), 0), siphon=(0.1 * math.sin(a), 0, 0))

    def jet(t):
        a = TAU * t
        T = []
        for k, A in enumerate(arms):
            rad = np.array([math.sin(A.theta), -math.cos(A.theta), 0])
            segs = []
            for j in range(5):
                if j == 0:
                    d = rad * 0.45 + (0, -0.65, -0.55)
                else:
                    spread = [0, 0.20, 0.10, 0.06, 0.10][j] * (1 + 0.5 * math.sin(a))  # arms open for the refill, close on the squirt
                    ripple = 0.05 * j * math.sin(a - j * 1.1 + phase[k] * TAU)
                    d = np.array([rad[0] * spread, -1.0, (-0.34 if j == 1 else -0.04) + ripple + rad[1] * 0.04])
                    d[0] += 0.04 * j * math.cos(a - j * 1.1 + phase[k] * TAU)
                segs.append(unit(d))
            T.append(segs)
        squeeze = math.sin(a)
        return P.pose(T, root=(3.12, 0.04 * squeeze, 0), at=(0, 0, 0.02 * math.sin(a - 0.8)), mantle=(0.02 * math.sin(a), -0.34, 0), tip=(0.04 * math.sin(a - 1), -0.1 - 0.05 * squeeze, 0),
                      siphon=(0.5, 0, 0))

    def raised(k, elev, az):
        return np.array([[math.cos(e) * math.sin(q), -math.cos(e) * math.cos(q), math.sin(e)] for e, q in zip(elev, az)])

    def mix(w_, k_):
        """Arms between rest, the coil (w_) and the slap (k_)."""
        T = []
        for i, A in enumerate(arms):
            th = A.theta
            front, first = abs(th) < math.pi / 2, abs(th) < 0.6
            if front:
                coil = raised(i, [-0.15, 0.45, 1.25, 2.15, 3.3] if first else [-0.2, 0.3, 0.9, 1.6, 2.5], [th * 1.25] * 5)
                slap = raised(i, [0.05, 0.40, 0.14, -0.12, -0.04] if first else [-0.05, 0.28, 0.08, -0.10, -0.06], [th * q for q in ((0.8, 0.55, 0.3, 0.12, -0.3) if first else (0.9, 0.7, 0.45, 0.25, 0.0))])
            else:
                coil = P.bend(i, [0, -0.05, 0, 0.1, 0.5], [A.side * q for q in (0.05, 0.1, 0.12, 0.15, 0.2)])
                slap = P.bend(i, [0, 0.05, 0.05, 0, 0], [-A.side * q for q in (0.1, 0.2, 0.28, 0.3, 0.3)])
            T.append(unit(P.D[i] * (1 - w_ - k_) + coil * w_ + slap * k_))
        return T

    def level(T, root):
        R0 = rot(*root)
        return [np.asarray(x) @ R0 for x in T]  # world directions seen from the root (row vectors: R0^-1)

    def attack(t):
        wv = w.knots(t, [(0, 0), (TELL * 0.75, 1), (TELL, 1), (TELL + (BITE - TELL) * 0.6, 0), (1, 0)])
        kv = w.knots(t, [(0, 0), (TELL, 0), (BITE, 1), (BITE + 0.09, 1), (1, 0)])
        sh = math.sin((t - BITE) * 38) * w.knots(t, [(0, 0), (BITE, 0), (BITE + 0.06, 1), (1, 0)])
        root = (0.0, -0.34 * wv + 0.22 * kv, 0.03 * sh)
        return P.pose(level(mix(wv, kv), root), root=root, at=(0, 0.022 * (wv - kv), 0.13 * wv + 0.07 * kv),
                      mantle=(0, -0.20 * wv + 0.30 * kv + 0.05 * sh, 0), tip=(0, -0.12 * wv + 0.22 * kv + 0.08 * sh, 0), siphon=(-0.2 * kv, 0, 0))

    def hit(t):
        i = w.knots(t, [(0, 0), (0.22, 1), (1, 0)])
        T = [P.bend(k, [0, 0.03 * i, 0.18 * i, 0.45 * i, 1.0 * i], [A.side * 0.18 * i * q for q in (0.2, 0.6, 1, 1, 1)]) for k, A in enumerate(arms)]
        root = (0.1 * i, -0.24 * i, 0.16 * i)
        return P.pose(level(T, root), root=root, at=(0, 0.045 * i, 0.06 * i), mantle=(-0.14 * i, -0.3 * i, 0), tip=(-0.2 * i, -0.25 * i, 0))

    def die(t):
        k = float(smooth(np.array(t), 0.12, 0.85))
        jerk = w.knots(t, [(0, 0), (0.14, 1), (0.4, 0), (1, 0)])
        root = (0.25 * k, -0.12 * jerk, 0.62 * k)
        R0 = rot(*root)
        T = []
        for i, A in enumerate(arms):
            d = P.D[i].copy()
            drift = 0.30 * math.sin(phase[i] * 9 + 1)
            limp = []
            for j in range(5):
                q = turn(drift * j / 4, Z) @ d[j]
                q[2] = q[2] * 0.45 if j < 3 else -0.02
                limp.append(unit(q))
            world = unit(d * (1 - k) + np.array(limp) * k)
            live = P.bend(i, [0, 0.05 * jerk, 0.3 * jerk, 0.6 * jerk, 1.1 * jerk], [0.12 * jerk * math.sin(j * 2 + i) for j in range(5)])
            T.append(unit(world @ R0 + live - d))  # world @ R0 = R0^-1 applied: the arms stay on the floor while the body rolls
        return P.pose(T, root=root, at=(0, 0, 0.05 * jerk - 0.17 * k), mantle=(0.55 * k, -0.80 * k, 0.45 * k), tip=(0.45 * k, -0.30 * k, 0.2 * k))

    def clips(rig):
        key(rig, 'idle', 4.0, idle, True, lambda t: 1 + 0.07 * math.sin(2 * TAU * t))
        key(rig, 'walk', 1.6, walk, True, lambda t: 1 + 0.045 * math.sin(2 * TAU * t))
        key(rig, 'run', 1.0, jet, True, lambda t: 1 - 0.17 * math.sin(TAU * t))
        key(rig, 'attack', 4 / 3, attack, puff=lambda t: w.knots(t, [(0, 1), (TELL, 1.18), (BITE, 0.86), (1, 1)]))
        key(rig, 'hit', 0.45, hit, puff=lambda t: w.knots(t, [(0, 1), (0.22, 0.86), (1, 1)]))
        key(rig, 'death', 2.4, die, puff=lambda t: w.knots(t, [(0, 1), (0.2, 1.12), (1, 0.84)]))
        return {'crouch': TELL, 'land': BITE, 'travel': 0.0, 'peak': 0.0}
    return clips


class Sink:
    def __enter__(self):
        return self

    def __exit__(self, *a):
        pass

    def write(self, s):
        pass


# the LOD is its own low mesh, not a reduction: reducing eight thin tubes made needle triangles and starved the arms
@w.asset('octopus', tris=18000, lod=[], samples=8, quality=[86, 80, 72], cap_kb=1600, names={'rig': 'OctopusRig'})
def octopus():
    return build('octopus')


@w.asset('octopus-lod', tris=4800, lod=[], size=512, maps={'orm': 256}, samples=8, quality=[78, 72], cap_kb=500, names={'rig': 'OctopusRig'})
def octopus_lod():
    # the game reads the one sidecar of 'octopus': forge writes this one nowhere (removing it would miss it under -o)
    w.open = lambda *a, **kw: Sink()
    part = build('octopus-lod', far=True)
    del w.open
    return {'octopus': part.pop('octopus-lod'), **part}


def build(id, far=False):
    arms = [Arm(*a) for a in ARMS]
    place_eyes()
    lo, hi = [], []
    for fine, out in ((False, lo), (True, hi)):
        f = far and not fine
        out.append(head_geo(fine, f))
        out.append(web(arms, fine, f))
        out.append(siphon(fine, f))
        out.extend(eye_parts(fine, f))
        for A in arms:
            out.append(arm_geo(A, fine, f))
            out.extend(suckers(A, fine, f))
        kiln.log('fine' if fine else 'game', 'geometry:', len(out), 'pieces,', sum(len(g.f) + int((g.f[:, 3] >= 0).sum()) for g in out), 'tris')
    v = np.concatenate([g.v for g in lo])
    kiln.log('rest bounds', np.round(v.min(0), 2), np.round(v.max(0), 2), 'tip radius', [round(float(np.hypot(*A.p[-1][:2])), 2) for A in arms])
    P = Poser(arms)
    extra = {'Mantle': ((0, 0.07, 0.12), (0, 0.36, 0.29), 'Root'), 'MantleTip': ((0, 0.36, 0.29), (0, 0.70, 0.41), 'Mantle'),
             'Siphon': ((-0.14, 0.03, -0.015), (-0.285, -0.075, -0.045), 'Root')}
    for A, J in zip(arms, P.J):
        par = 'Root'
        for j, name in enumerate(BONES(A.name)):
            extra[name] = (tuple(J[j]), tuple(J[j + 1]), par)
            par = name
    rig = w.Rig('octopus', None, {'Root': ((0, 0, 0), (0, 0, 0.12), None)}, extra)
    assert len(rig.names) <= 44, len(rig.names)
    # the joint angles must rebuild the asked directions, or every clip is wrong
    T = [P.bend(k, [0, 0.2, 0.5, 0.9, 1.4], [0.1, 0.2, 0.3, 0.4, 0.5]) for k in range(8)]
    p = P.pose(T)
    for k, A in enumerate(arms):
        G = np.eye(3)
        for j, n in enumerate(BONES(A.name)):
            G = G @ rot(*p[n])
            assert np.linalg.norm(G @ P.D[k][j] - T[k][j]) < 1e-3, f'pose maths broke at {n}'
    m = w.hide()
    skin = kiln.Mat(base=m.base, rough=m.rough, ao=m.ao, height=m.height, name='octopus')  # the shipped material's name
    return w.forge(id, hi, lo, rig, clips_for(P), stride={'walk': 0.9, 'run': 3.2},
            meta_bones={'root': 'Root', 'head': 'Root', 'neck': 'Mantle', 'spine': ['Root', 'Mantle'], 'jaw': None},
            source='Modelled, painted, rigged and animated in code for Tideborn (examples/tideborn/octopus.py)',
                   cage=0.022 if far else 0.007, depth=0.055 if far else 0.026, skin=skin)


if __file__ == 'eval':  # second step, after the build: kiln eval - < octopus.py
    w.tally('octopus')
