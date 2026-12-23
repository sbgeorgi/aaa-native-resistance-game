"""bubble-vent: three crooked chimneys with sulphur lips on a rock mound, on a drift of sand."""
import math

import numpy as np
import kiln as k
import sea as s
from sea import fbm, mat, noise, smooth

TAU = 2 * math.pi


def vent_kind(n):  # tip = height under the lip (yellow runs), cav = throat
    big, mid = n.fbm(5, 4), n.fbm(28, 4, 0.62)
    c = n.ramp(big * 0.6 + mid * 0.4, (0.36, '#96665c'), (0.5, '#cf9a76'), (0.66, '#f2d2a2'))
    c = n.mix(c, '#8a4a52', n.ss(n.cells(30), 0.36, 0.1, 0, 0.6))
    c = n.mix(c, '#e88a72', n.ss(n.fbm(9, 3), 0.55, 0.66, 0, 0.6))
    run = n.ss(n.fbm((24, 24, 3.2), 3), 0.42, 0.62)
    c = n.mix(c, '#f5b81c', k.clip(n.tip * k.clip(run * 0.9 + n.tip * 0.35, 0, 1), 0, 1))
    c = n.mix(c, '#1c0d0a', n.cav)
    return dict(base=c, rough=n.lerp(0.75, 0.95, mid), metal=0.0, h=mid, bump=0.0035, worn='#f3dcb4', edge=0.014, wornrough=0.8, shade=0.55)


def vent_sand(n):  # shell flecks: the drift's own grain is too fine to read
    d = s.KINDS['sand'](n)
    d['base'] = n.mix(d['base'], '#ffffff', n.ss(n.cells(34), 0.3, 0.16, 0, 0.95))
    return d


s.KINDS['ventsand'] = vent_sand
s.KINDS['ventrock'] = vent_kind
s.KINDS['sulphur'] = lambda n: s._plain(n, '#e8920e', '#ffe23c', 0.62, 38, 0.0028)
s.KINDS['reefrock'] = lambda n: s._stone(n, '#8a6458', '#d6b088', '#5c3e3c', 0.6, '#a8708a')


def chimney(h, r, seed, tris, lean=(0.0, 0.0), at=(0.0, 0.0), coarse=False):
    """Crooked knobbly tube with a flared yellow lip."""
    pr = [(1.75, 0), (1.3, 0.13), (0.98, 0.36), (0.86, 0.6), (0.92, 0.82), (1.22, 0.95), (1.2, 0.985), (0.82, 0.985), (0.56, 0.91), (0.3, 0.83), (0, 0.8)]
    pr = [(a * r, b * h) for a, b in pr]

    def knobs(th, sl, v):
        out = np.hypot(v[:, 0], v[:, 1]) > r * 0.75
        ridge = np.abs(np.sin(th * 4 + 3 * noise(v * 7, seed))) ** 0.5 - 0.65
        d = r * (0.3 * fbm(v * (1.5 / r), seed, 3) + 0.2 * np.clip(noise(v * (3.6 / r), seed + 1), 0, 1) + 0.13 * ridge)
        return d * np.where(out, smooth(0.99 * h - v[:, 2], 0, 0.16 * h) * 0.9 + 0.1, 0.15)

    def bend(v):
        q = v[..., 2:3] / h
        return v + np.concatenate([lean[0] * h * np.sin(q * 2.4), lean[1] * h * q * q, 0 * q], -1) + (at[0], at[1], 0)

    # the LOD is its own few-sided lathes: collapse decimation made spikes of the lips and tubes
    body = s.lathe(pr, mat('ventrock', algae=0.22, pink=0.22), seed, hi_seg=150, disp=knobs, soften=1, res=h / 150,
                   lo_seg=6, lo_profile=[pr[i] for i in (0, 2, 3, 5, 10)])
    g, low = body.hi[0], body.lo[0]
    low.v = bend(low.v)
    rad = np.hypot(g.v[:, 0], g.v[:, 1])
    g.cav = ((rad < r * 0.68) & (g.v[:, 2] > h * 0.75)) * (1 - smooth(g.v[:, 2], h * 0.86, h * 0.99))
    g.tip = smooth(g.v[:, 2], h * 0.58, h * 0.98)
    g.v = bend(g.v)
    # low lip is its own 16-sided lathe: collapse decimation made spikes of it
    ring = [(0.84, 0.955), (1.22, 0.938), (1.39, 0.956), (1.43, 0.987), (1.33, 1.014), (1.08, 1.026), (0.84, 0.998), (0.84, 0.955)]

    def wavy(th, sl, v):
        return r * (0.05 * np.sin(th * 2.5 + seed) ** 2 + 0.045 * noise(v * (1.5 / r), seed + 5))

    lip = s.lathe([(a * r, b * h) for a, b in ring], mat('sulphur', wear=0.7), seed + 9, lo_seg=7 if coarse else 16, lo_profile=[(ring[i][0] * r, ring[i][1] * h) for i in (0, 2, 4, 7)] if coarse else None, hi_seg=112, disp=wavy, soften=1, res=r / 22).warp(bend)
    lip.hi[0].push(-0.005 * smooth(noise(lip.hi[0].v * 85, seed + 11), 0.15, 0.55))  # crust pores, bake only
    return s.Piece([g], [low if coarse else s.lowpoly(g, tris)]) + lip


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


def tubes(seg, picks, h=0.2, r=0.023, n=4, seed=15):
    """sea.sponge_tubes, with the low's sides and profile points chosen here."""
    rng, out, m = np.random.default_rng(seed), s.Piece(), mat('coral_violet')
    for i in range(n):
        H, R = h * (1 if i == 0 else rng.uniform(0.4, 0.85)), r * rng.uniform(0.8, 1.15)
        pr = np.array([(0.62, 0), (0.8, 0.3), (0.95, 0.75), (1.04, 0.95), (0.95, 1), (0.76, 0.97), (0.66, 0.8), (0.45, 0.5), (0, 0.45)]) * (R, H)
        p = s.lathe(pr, m, seed + i, lo_seg=seg, lo_profile=pr[list(picks)], hi_seg=72, res=0.004,
                    disp=lambda th, sl, v: 0.10 * R * noise(v * 1.6 / R, seed + i) + 0.025 * R * np.sin(th * 9 + 2 * noise(v * 12, seed)))
        for g in p.hi + p.lo:
            g.tip = np.clip(g.v[:, 2] / H, 0, 1)
        a, lean, d = rng.uniform(0, 6.28), rng.uniform(0.1, 0.34) if i else 0.05, r * 1.5 * (i > 0)
        out += p.warp(lambda v: v + np.stack([math.cos(a) * (d + v[:, 2] * lean + v[:, 2] ** 2 * 0.3), math.sin(a) * (d + v[:, 2] * lean), v[:, 2] * 0], 1))
    return out


def skirt(sx, sy, h, seed, lo):
    """Drift with a ragged, tongued edge; its rim sits below the bed, so no plate edge shows."""
    # the LOD keeps the even knots only, so the odd ones are notches inside them and both reach the same bounds
    knot = np.arange(18) * TAU / 18
    edge = 1 + 0.13 * noise(np.stack([np.cos(knot) * 2.2, np.sin(knot) * 2.2, 0 * knot + seed], 1), seed)
    edge[1::2] = (edge[::2] + np.r_[edge[2::2], edge[0]]) / 2 * np.random.default_rng(seed).uniform(0.9, 0.97, 9)

    def shape(v):
        q = np.interp(np.arctan2(v[:, 1], v[:, 0]) % TAU, np.r_[knot, TAU], np.r_[edge, edge[0]])
        v = v * np.stack([q, q, 1 + 0 * q], 1) + (0, 0, 0.002)
        return v - (0, 0, 1) * (0.016 * (1 - smooth(v[:, 2:3], 0.002, 0.03)))
    return s.drift((sx, sy, h), mat('ventsand', tint='#e6d2ac'), seed, lo=lo, lumps=0.5, power=1.6).warp(shape)


def vent(coarse=False):
    base = chimney(0.80, 0.105, 2, 350, lean=(0.035, 0.03), coarse=coarse)
    base += chimney(0.43, 0.064, 4, 150, lean=(-0.09, -0.02), at=(-0.21, -0.02), coarse=coarse)
    base += chimney(0.27, 0.052, 6, 100, lean=(0.08, -0.04), at=(0.17, -0.15), coarse=coarse)
    stone = mat('reefrock', algae=0.3, pink=0.3, sand=0.3)
    base += rock(0.46, 0.50, 0.15, stone, 9, 50 if coarse else 118) + rock(0.2, 0.24, 0.13, stone, 12, 24 if coarse else 46).at(0.2, 0.13, -0.01)
    base += s.scatter(base, lambda i: s.barnacles(mat('barnacle'), i, n=5, r=0.011, area=0.035), 8, 14, s.shelter_mask(0.45), sink=0.003, gap=0.09).hi_only()
    base += tubes(4 if coarse else 5, (0, 2, 4, 6) if coarse else range(9)).at(0.12, 0.2, 0.05)
    base += skirt(0.68, 0.74, 0.075, 7, (9, 1) if coarse else (18, 2))
    for i, (x, y, q) in enumerate(((-0.12, -0.3, 0.022), (0.04, -0.29, 0.014), (0.27, -0.02, 0.02), (-0.29, 0.12, 0.017), (-0.06, 0.29, 0.013), (0.26, -0.13, 0.012))):
        p = s.lathe([(q, 0), (q * 0.75, q * 0.55), (0, q * 0.75)], mat('barnacle'), 40 + i, lo_seg=5, hi_seg=20, res=q / 5,
                    disp=lambda th, sl, v: q * 0.2 * noise(v * (1.2 / q), i)).at(x, y, 0.016)
        base += p.hi_only() if coarse or i > 3 else p
    return s.nodes(base=base)
