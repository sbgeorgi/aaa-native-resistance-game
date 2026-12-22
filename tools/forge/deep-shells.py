"""Sea-floor shells and the bubble vent: giant-clam, pearl-oyster, bubble-vent.
TIDE_OUT=deep bash .scratch/blend.sh tools/forge/deep-shells.py --only <id> [--sheet]"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
import sea_lib as s
from sea_lib import mat, smooth, noise, fbm

TAU = 2 * math.pi


# ---------- materials of our own ----------

def shell_kind(outer, valley, lip, inner, inner_lip, bands, rough_in=0.24):
    """tip = growth distance 0..1 outside, 2 inside; cav = flute valley outside, lip closeness inside."""
    def kind(n):
        big, mid = n.fbm(6, 4), n.fbm(30, 4, 0.6)
        out = n.ramp(big, (0.34, outer[0]), (0.5, outer[1]), (0.68, outer[2]))
        band = n.m('SINE', n.m('ADD', n.m('MULTIPLY', n.tip, 62.0), n.m('MULTIPLY', mid, 5.0)))
        out = n.mix(out, bands, n.ss(band, 0.25, 0.9, 0, 0.8))
        out = n.mix(out, lip, n.ss(n.m('ADD', n.tip, n.m('MULTIPLY', big, 0.3)), 1.14, 1.3))
        out = n.mix(out, valley, n.m('MULTIPLY', n.cav, 0.92))
        inn = n.ramp(n.fbm(11, 3, 0.55, 1.2), (0.36, inner[0]), (0.5, inner[1]), (0.64, inner[2]))
        inn = n.mix(inn, inner_lip, n.ss(n.cav, 0.5, 0.95))
        inside = n.ss(n.tip, 1.4, 1.6)
        return dict(base=n.mix(out, inn, inside), rough=n.lerp(n.lerp(0.62, 0.85, mid), rough_in, inside), metal=0.0,
                    h=n.m('MULTIPLY', mid, n.m('SUBTRACT', 1.0, n.m('MULTIPLY', inside, 0.85))), bump=0.003, worn='#fff3dc', edge=0.01, wornrough=0.55, shade=0.6)
    return kind


s.KINDS['clam'] = shell_kind(('#7e5238', '#cd9e68', '#fbe6bc'), '#48281f', '#f26a32', ('#f4e3da', '#fff6ea', '#e6eef2'), '#ffb070', '#8a5236')
s.KINDS['oyster'] = shell_kind(('#6e4630', '#bd8650', '#f2c67e'), '#4a2838', '#ffc75a', ('#f7c9d8', '#fff4ee', '#bfeee6'), '#d8c0f0', '#6a2f5c', 0.14)


def mantle_kind(n):  # cav = bright spot, tip = dark halo round it
    a, b = n.fbm(9, 4, 0.6, 0.8), n.fbm(4, 3)
    c = n.ramp(a, (0.34, '#0a249c'), (0.5, '#0d62f0'), (0.68, '#10b8ff'))
    c = n.mix(c, '#6a22c8', n.ss(b, 0.52, 0.66, 0, 0.75))
    c = n.mix(c, '#04103c', n.m('MULTIPLY', n.tip, 0.85))
    c = n.mix(c, '#8dfcff', n.ss(n.cav, 0.3, 0.6))
    return dict(base=c, rough=n.lerp(0.34, 0.55, a), metal=0.0, h=n.fbm(75, 3), bump=0.0022, worn='#62d4ff', edge=0.008, wornrough=0.4, shade=0.45)


s.KINDS['mantle'] = mantle_kind


def vent_kind(n):  # tip = height under the lip (yellow runs), cav = throat
    big, mid = n.fbm(5, 4), n.fbm(28, 4, 0.62)
    c = n.ramp(n.m('ADD', n.m('MULTIPLY', big, 0.6), n.m('MULTIPLY', mid, 0.4)), (0.36, '#96665c'), (0.5, '#cf9a76'), (0.66, '#f2d2a2'))
    c = n.mix(c, '#8a4a52', n.ss(n.cells(30), 0.36, 0.1, 0, 0.6))
    c = n.mix(c, '#e88a72', n.ss(n.fbm(9, 3), 0.55, 0.66, 0, 0.6))
    run = n.ss(n.fbm((24, 24, 3.2), 3), 0.42, 0.62)
    c = n.mix(c, '#f5b81c', n.m('MULTIPLY', n.tip, n.m('ADD', n.m('MULTIPLY', run, 0.9), n.m('MULTIPLY', n.tip, 0.35), True), True))
    c = n.mix(c, '#1c0d0a', n.cav)
    return dict(base=c, rough=n.lerp(0.75, 0.95, mid), metal=0.0, h=mid, bump=0.005, worn='#f3dcb4', edge=0.014, wornrough=0.8, shade=0.55)


s.KINDS['ventrock'] = vent_kind
s.KINDS['sulphur'] = lambda n: s._plain(n, '#e8920e', '#ffe23c', 0.62, 38, 0.004)
s.KINDS['reefrock'] = lambda n: s._stone(n, '#8a6458', '#d6b088', '#5c3e3c', 0.6, '#a8708a')


# ---------- the valve ----------

def outline(th, W, L):
    return W * np.cos(th) * (1 - 0.28 * np.clip(np.sin(th), 0, 1) ** 2), L * np.sin(th)


def flutes(x, y, L, N):
    """f: ridge (+0.4) .. valley (-0.6) by the angle seen from the hinge; e fades it out at the hinge."""
    phi = np.arctan2(x, L * 1.08 - y)
    return np.abs(np.cos(N * phi)) ** 0.6 - 0.6, smooth(L - y, 0, 0.55 * L), phi


def zigzag(x, y, L, N, zl, amp):
    """Sharp-toothed lip, its peaks on the ribs."""
    _, e, phi = flutes(x, y, L, N)
    return zl + amp * (np.abs(2 * ((N * phi / math.pi) % 1) - 1) - 0.5) * e


def valve(m, W, L, upper, zl, apex, floor, N=5.0, amp=0.13, fr=0.13, wall=0.05, scale_h=0.026, gap=0.034, rows=9.0, seed=0, tris=2000, zig=False):
    """One half of a shell. Lower: bowl from z=apex up to the lip at zl, inner floor at `floor`. Upper: the same seen from above."""
    n_th, n_o, n_i = 256 if zig else 288, 96, 50
    th = np.arange(n_th) * TAU / n_th
    x, y = outline(th, W, L)
    f, e, _ = flutes(x, y, L, N)
    lipz = zl + amp * f * e + (gap if upper else 0)
    if zig:  # the teeth, and a gap that closes toward the hinge
        lipz = zigzag(x, y, L, N, zl, amp) + ((gap * e + 0.008) if upper else 0)
    ri = 1 - wall / W

    def ring(a, inner):
        A = a * math.pi / 2
        r = max(math.sin(A) ** (1.0 if inner else 0.82), 2e-3)
        k = r * (ri if inner else 1)
        back = 0.2 * L * (1 - r * r)  # the high point sits toward the hinge
        fa, ea, _ = flutes(x * k, y * k + back, L, N)  # ribs radiate from the hinge, not from the middle
        k = k * (1 + fr * fa * ea * min(1.0, r * 1.6) * (0.85 if inner else 1))
        z0 = floor if inner else apex
        z = z0 + (lipz - z0) * (1 - math.cos(A)) ** (1.0 if inner else 0.85)
        if not inner:  # the ribs stand out of the bowl as well
            z = z + (1 if upper else -1) * fr * fa * ea * math.sin(A) * (math.cos(A) + 0.15) * abs(lipz - apex) * 0.6
        return np.stack([x * k, y * k + back, z + 0 * th], 1)

    o = [ring(a, False) for a in np.linspace(0, 1, n_o)]
    i = [ring(a, True) for a in np.linspace(0, 1, n_i)]
    round_ = -0.012 if upper else 0.016
    mid = []
    for t in (0.25, 0.5, 0.75):
        p = o[-1] * (1 - t) + i[-1] * t
        p[:, 2] += round_ * (math.sin(math.pi * t) ** 0.6) * (wall / 0.05)
        mid.append(p)
    rings = i + mid[::-1] + o[::-1] if upper else o + mid + i[::-1]
    g = s._loft(np.stack(rings), m, caps=False, arc=True)
    kind = np.concatenate([np.full(len(i), 1), np.full(3, 2), np.zeros(len(o))]) if upper else np.concatenate([np.zeros(len(o)), np.full(3, 2), np.ones(len(i))])
    part = np.repeat(kind, n_th)
    rr = np.hypot(g.v[:, 0] / W, g.v[:, 1] / L)
    grow = np.clip(np.hypot(g.v[:, 0] / (W * 1.4), (g.v[:, 1] - L) / (2 * L)), 0, 1)
    fa, ea, pv = flutes(g.v[:, 0], g.v[:, 1], L, N)
    fv = fa * ea
    out = part == 0
    g.tip = np.where(part == 1, 2.0, np.where(part == 2, 1.34, grow))
    g.cav = np.where(part == 1, np.clip(rr / ri, 0, 1) ** 3, np.where(out, np.clip(-fv * 2.2, 0, 1) * smooth(grow, 0.12, 0.4), 0))
    ph = grow * rows + 0.55 * noise(g.v * (2.4 / W), seed + 3)
    saw = ph - np.floor(ph)
    lam = smooth(saw, 0.0, 0.82) ** 2.2 * (1 - smooth(saw, 0.88, 1.0))  # overlapping scales, lifted at their front edge
    d = scale_h * lam * (0.25 + np.clip(fv + 0.6, 0, 1) ** 2) * smooth(grow, 0.18, 0.55)
    d += scale_h * 0.09 * np.cos(pv * 90) + scale_h * 0.45 * fbm(g.v * (16 / W), seed, 3)
    g.push(np.where(out, d, np.where(part == 1, 0.0015 * noise(g.v * 40, seed), 0)))
    g.pid = s._pid(seed)
    return s.Piece([g], [s.lowpoly(g, tris)])


def mantle(m, W, L, zl, N, amp, fr, wall, seed=4):
    n_th, n_k = 320, 100
    th = np.arange(n_th) * TAU / n_th
    x, y = outline(th, W, L)
    f, e, _ = flutes(x, y, L, N)
    lipz = zigzag(x, y, L, N, zl, amp)
    k = np.linspace(1, 0.004, n_k)[:, None]
    ri = (1 - wall / W) * (1 + 0.85 * fr * f * e * k ** 2) * 1.012
    ri = ri + (0.954 + 0.012 * np.sin(th * 26) - ri) * smooth(k, 0.84, 0.95)  # up over the lip (its rim still shows): a shut clam's blue band
    X, Y = x * k * ri, y * k * ri
    wob = noise(np.stack([X.ravel() * 6, Y.ravel() * 6, X.ravel() * 0], 1), seed).reshape(X.shape)
    frill = np.sin(th * 24 + 5 * wob + k * 9) * smooth(k, 0.5, 0.78) * smooth(1 - k, 0.0, 0.12)
    Z = zl * (1 - k ** 3) + lipz * k ** 3 - 0.042 + 0.10 * np.sin(math.pi * np.minimum(k, 0.96) ** 1.25) + 0.024 * frill + 0.012 * wob * (1 - k)
    Z = Z + e * np.exp(-((k - 0.95) / 0.055) ** 2) * (0.068 + 0.018 * np.sin(th * 26 + 5 * wob))
    sx = X - 0.028 * np.sin(Y * 22)
    Z = Z - 0.11 * np.exp(-(sx / 0.03) ** 2) * smooth(0.52 - np.abs(Y + 0.08), 0, 0.14) - 0.03 * np.exp(-(sx / 0.1) ** 2)
    d = np.hypot(X, Y - 0.24)
    Z = Z + 0.05 * np.exp(-((d - 0.048) / 0.022) ** 2) - 0.05 * np.exp(-(d / 0.028) ** 2)
    g = s._loft(np.stack([X, Y, Z], 2), m, caps=False, arc=True)
    rng = np.random.default_rng(seed)
    a, q = rng.uniform(0, TAU, 170), np.sqrt(rng.uniform(0.05, 0.8, 170))
    a, q = np.concatenate([a, np.arange(46) * TAU / 46]), np.concatenate([q, np.full(46, 0.95)])  # the row of eyes by the rim
    cx, cy = outline(a, W, L)
    c = np.stack([cx * q * (1 - wall / W), cy * q * (1 - wall / W)], 1)
    rad = np.concatenate([rng.uniform(0.009, 0.026, 170), np.full(46, 0.014)])
    dist = np.min([np.hypot(g.v[:, 0] - p[0], g.v[:, 1] - p[1]) / r for p, r in zip(c, rad)], 0)
    for p in g.v[np.argmin(np.abs(k[:, 0] - 0.972)) * n_th + rng.integers(0, n_th, 90)]:  # spots on the outer frill, in 3D: it stands upright
        dist = np.minimum(dist, np.linalg.norm(g.v - p, axis=1) / 0.017)
    g.cav = 1 - smooth(dist, 0.6, 1.05)
    g.tip = smooth(dist, 0.8, 1.1) * (1 - smooth(dist, 1.45, 2.0))
    g.cav = np.maximum(g.cav, np.exp(-((d.ravel() - 0.048) / 0.013) ** 2) * 0.8)
    g.pid = s._pid(seed)
    return s.Piece([g], [s.lowpoly(g, 1400)])


def rock(sx, sy, sz, m, seed, tris=300, amp=0.3):
    """Knobbly boulder, flat below z=0."""
    a, b = 140, 90
    th, el = np.meshgrid(np.arange(a) * TAU / a, np.linspace(-0.8, math.pi / 2 - 0.01, b))
    d = np.stack([np.cos(el) * np.cos(th), np.cos(el) * np.sin(th), np.sin(el)], 2)
    r = 1 + amp * fbm(d.reshape(-1, 3) * 1.9 + seed, seed, 4).reshape(b, a) + amp * 0.35 * noise(d.reshape(-1, 3) * 7, seed + 2).reshape(b, a)
    V = d * r[..., None] * (sx / 2, sy / 2, sz / 1.3)
    V[..., 2] += sz * 0.3
    g = s._loft(V, m, caps=False, arc=True)
    g.pid = s._pid(seed)
    return s.Piece([g], [s.lowpoly(g, tris)])


def sand(sx, sy, h, seed, lo=(30, 3)):
    """Drift with a ragged, tongued edge: a smooth oval reads as a plate."""
    def ragged(v):
        a = np.arctan2(v[:, 1], v[:, 0])
        k = 1 + 0.3 * noise(np.stack([np.cos(a) * 3.2, np.sin(a) * 3.2, 0 * a + seed], 1), seed)
        return v * np.stack([k, k, 1 + 0 * k], 1) + (0, 0, 0.002)  # under the bake's floor the rim bakes black
    return s.drift((sx, sy, h), mat('sand', tint='#e6d2ac'), seed, lo=lo, lumps=0.5, power=1.6).warp(ragged)


def pebbles(n, rx, ry, m, seed, size=(0.02, 0.045), z=0.02):
    rng, out = np.random.default_rng(seed), s.Piece()
    for i in range(n):
        a, k, w = rng.uniform(0, TAU), rng.uniform(0.82, 1.06), rng.uniform(*size)
        out += rock(w * 2, w * 1.6, w, m, seed + i, 24, 0.25).at(math.cos(a) * rx * k, math.sin(a) * ry * k, z, rz=math.degrees(a))
    return out


# ---------- assets ----------

def giant_clam():
    W, L, zl = 0.56, 0.69, 0.33
    skin = mat('clam', algae=0.42, pink=0.3, sand=0.2)
    deep = dict(N=8.0, amp=0.2, fr=0.13, scale_h=0.018, rows=7.0, wall=0.038, gap=0.09, zig=True)
    lower = valve(skin, W, L, False, zl, -0.03, 0.13, seed=1, tris=2150, **deep)
    upper = valve(skin, W, L, True, zl, 0.62, 0.55, seed=2, tris=2050, **deep)
    lid = upper + s.scatter(upper, lambda i: s.barnacles(mat('barnacle'), i, n=6, r=0.015), 7, 11,
                            lambda p, n: (n[:, 2] > 0.2) * (p[:, 1] > -0.1) + 1e-9, sink=0.004, gap=0.16).hi_only()
    base = lower + mantle(mat('mantle', wear=0.0, glow=('#2fd6ff', 0.55), glow_from='cav'), W, L, zl, 8.0, 0.2, 0.13, 0.038)
    base += s.scatter(lower, lambda i: s.barnacles(mat('barnacle'), i, n=6, r=0.014), 8, 12,
                      lambda p, n: (p[:, 2] < 0.24) * (p[:, 2] > 0.08) * (np.hypot(p[:, 0] / W, p[:, 1] / L) > 0.7) * (n[:, 2] < 0.4) + 1e-9, sink=0.004, gap=0.14).hi_only()
    base += sand(1.1, 1.36, 0.1, 5)
    base += pebbles(7, 0.62, 0.74, mat('reefrock', algae=0.3, sand=0.35), 20, (0.025, 0.06))
    base += s.shell('scallop', 0.12, mat('shell'), 3).at(0.46, -0.55, 0.045, rz=35)
    # the warm accent: orange tube sponges and a red coral sprig against the hinge shoulders
    base += s.sponge_tubes(0.34, mat('sponge'), 6, n=4, r=0.038, lo_seg=7).at(-0.56, 0.02, 0.02)
    base += s.coral_branch(0.27, mat('coral_red'), 7, levels=3, r=0.022, lo_tris=170).at(0.55, 0.22, 0.03)
    hinge = (0, L - 0.015, zl + 0.012)
    assert sum(b[1] for b in lid.bounds()) / 2 < hinge[1], 'the lid must lie in front of its hinge'
    return dict(nodes={'base': (base, (0, 0, 0)), 'lid': (lid, hinge)}, size=1024, orm=512, tris=6000, lod=1600, emissive=True, cage=0.026, depth=0.045)


def oyster_pair(seed, tris):
    """A small oyster, hinge at +y, lip at z=0.034: (lower, upper)."""
    W, L = 0.088, 0.096
    kw = dict(zl=0.034, N=7.0, amp=0.012, fr=0.07, wall=0.012, scale_h=0.0065, gap=0.012, rows=7.0)
    skin = mat('oyster', algae=0.18, pink=0.2)
    return (valve(skin, W, L, False, apex=-0.004, floor=0.016, seed=seed, tris=tris, **kw),
            valve(skin, W, L, True, apex=0.088, floor=0.07, seed=seed + 1, tris=tris, **kw))


def pearl_oyster():
    base = rock(0.33, 0.37, 0.11, mat('reefrock', algae=0.28, pink=0.55, sand=0.45), 3, 360, 0.22)
    low, up = oyster_pair(30, 210)
    place = dict(x=0.0, y=-0.062, z=0.092, rx=-11)
    base += low.at(**place)
    lid = up.at(**place)
    r = 0.022
    pearl = s.lathe([(0, -r), (r * 0.7, -r * 0.7), (r, 0), (r * 0.7, r * 0.7), (0, r)], mat('pearl', wear=0.0, glow=('#fff0e4', 0.12)),
                    hi_seg=40, lo_seg=8, soften=1, res=0.002)
    base += pearl.at(0.004, -0.012, 0.038).at(**place)
    for seed, at, k, tris in ((40, dict(x=-0.092, y=0.075, z=0.08, rx=-6, ry=-24, rz=-38), 0.82, 110),
                              (50, dict(x=0.098, y=0.062, z=0.072, rx=10, ry=28, rz=52), 0.72, 100)):
        a, b = oyster_pair(seed, tris)
        base += (a + b.at(z=-0.01)).at(s=k).at(**at)
    base += s.coral_branch(0.11, mat('coral_red'), 8, levels=3, r=0.009, lo_tris=90).at(-0.012, 0.135, 0.07)
    base += s.scatter(base, lambda i: s.barnacles(mat('barnacle'), i, n=4, r=0.007, area=0.02), 5, 13, s.shelter_mask(0.09), sink=0.002, gap=0.05).hi_only()
    # no sand skirt: its pale polygon read as a plate; loose rubble breaks the footprint instead
    base += pebbles(6, 0.17, 0.19, mat('reefrock', algae=0.2, pink=0.3, sand=0.6), 61, (0.012, 0.022), 0.022)
    m = np.array(s.Euler((math.radians(place['rx']), 0, 0)).to_matrix())
    hinge = tuple(m @ (0, 0.092, 0.040) + (place['x'], place['y'], place['z']))
    assert sum(b[1] for b in lid.bounds()) / 2 < hinge[1], 'the lid must lie in front of its hinge'
    sunk = -0.022
    base, lid, hinge = base.at(z=sunk), lid.at(z=sunk), (hinge[0], hinge[1], hinge[2] + sunk)
    return dict(nodes={'base': (base, (0, 0, 0)), 'lid': (lid, hinge)}, size=512, orm=256, tris=1200, lod=400, cap_kb=150, lod_kb=80,
                emissive=True, cage=0.011, depth=0.022)


def chimney(h, r, seed, tris, lean=(0.0, 0.0), at=(0.0, 0.0)):
    """Crooked knobbly tube with a flared yellow lip."""
    pr = [(1.75, 0), (1.3, 0.13), (0.98, 0.36), (0.86, 0.6), (0.92, 0.82), (1.22, 0.95), (1.2, 0.985), (0.82, 0.985), (0.56, 0.91), (0.3, 0.83), (0, 0.8)]
    pr = [(a * r, b * h) for a, b in pr]

    def knobs(th, sl, v):
        out = np.hypot(v[:, 0], v[:, 1]) > r * 0.75
        ridge = np.abs(np.sin(th * 4 + 3 * noise(v * 7, seed))) ** 0.5 - 0.65
        d = r * (0.3 * fbm(v * (1.5 / r), seed, 3) + 0.2 * np.clip(noise(v * (3.6 / r), seed + 1), 0, 1) + 0.13 * ridge)
        return d * np.where(out, smooth(0.99 * h - v[:, 2], 0, 0.16 * h) * 0.9 + 0.1, 0.15)

    def bend(v):
        k = v[..., 2:3] / h
        return v + np.concatenate([lean[0] * h * np.sin(k * 2.4), lean[1] * h * k * k, 0 * k], -1) + (at[0], at[1], 0)

    g = s.lathe(pr, mat('ventrock', algae=0.22, pink=0.22), seed, hi_seg=150, disp=knobs, soften=1, res=h / 150).hi[0]
    rad = np.hypot(g.v[:, 0], g.v[:, 1])
    g.cav = ((rad < r * 0.68) & (g.v[:, 2] > h * 0.75)) * (1 - smooth(g.v[:, 2], h * 0.86, h * 0.99))
    g.tip = smooth(g.v[:, 2], h * 0.58, h * 0.98)
    g.v = bend(g.v)
    # low lip is its own 16-sided lathe: collapse decimation made spikes of it
    ring = [(0.84, 0.955), (1.22, 0.938), (1.39, 0.956), (1.43, 0.987), (1.33, 1.014), (1.08, 1.026), (0.84, 0.998), (0.84, 0.955)]

    def wavy(th, sl, v):
        return r * (0.05 * np.sin(th * 2.5 + seed) ** 2 + 0.045 * noise(v * (1.5 / r), seed + 5))

    lip = s.lathe([(a * r, b * h) for a, b in ring], mat('sulphur', wear=0.7), seed + 9, lo_seg=16, hi_seg=112, disp=wavy, soften=1, res=r / 22).warp(bend)
    lip.hi[0].push(-0.005 * smooth(noise(lip.hi[0].v * 85, seed + 11), 0.15, 0.55))  # crust pores, bake only
    return s.Piece([g], [s.lowpoly(g, tris)]) + lip


def bubble_vent():
    base = chimney(0.80, 0.105, 2, 460, lean=(0.035, 0.03))
    base += chimney(0.43, 0.064, 4, 150, lean=(-0.09, -0.02), at=(-0.21, -0.02))
    base += chimney(0.27, 0.052, 6, 100, lean=(0.08, -0.04), at=(0.17, -0.15))
    stone = mat('reefrock', algae=0.3, pink=0.3, sand=0.3)
    base += rock(0.46, 0.50, 0.15, stone, 9, 180) + rock(0.2, 0.24, 0.13, stone, 12, 60).at(0.2, 0.13, -0.01)
    base += s.scatter(base, lambda i: s.barnacles(mat('barnacle'), i, n=5, r=0.011, area=0.035), 8, 14, s.shelter_mask(0.45), sink=0.003, gap=0.09).hi_only()
    base += s.sponge_tubes(0.2, mat('coral_violet'), 15, n=4, r=0.023, lo_seg=5).at(0.12, 0.2, 0.05)
    # skirt rim under the bed, so no plate edge shows
    base += sand(0.72, 0.76, 0.075, 7, lo=(18, 2)).warp(lambda v: v - (0, 0, 1) * (0.016 * (1 - smooth(v[:, 2:3], 0.002, 0.03))))
    return dict(nodes={'base': (base, (0, 0, 0))}, size=512, orm=256, tris=1700, lod=400, cap_kb=150, lod_kb=80, cage=0.018, depth=0.035,
                ground=False)  # the bake's floor blackens the buried sand rim, which then shows as dark shards


ASSETS = {'giant-clam': giant_clam, 'pearl-oyster': pearl_oyster, 'bubble-vent': bubble_vent}
LID = {'giant-clam': -1.0, 'pearl-oyster': -1.05}  # the game swings these about a radian
if __name__ == '__main__':
    pick, sheet_only = s.only(ASSETS)
    for i in pick:
        if not sheet_only:
            s.reset()
            s.build(i, **ASSETS[i]())
        s.sheet(i, lid=LID.get(i))
