"""Small reef fish, drawn instanced in schools: reef-fish (nodes tang, parrot, sergeant, snapper, angel).
TIDE_OUT=deep bash .scratch/blend.sh tools/forge/deep-fish.py            (add -- --sheet: sheet only)
Contract: head glTF -Z (Blender +y), up +Y, each 1.0 long mouth to tail tip, mesh centred on its node origin, one material.
No high-to-low ray bake: at 500 triangles it smears fins onto flanks. Every texel knows its 3D spot on the smooth fish, so
albedo / normal / ORM are painted there directly, and the LOD is the same surface resampled (same UVs, clean silhouette).
Both flanks share one chart (double density); three.js builds tangents per fragment, so the mirrored side lights right."""
import json
import math
import os
import struct
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import sea_lib as s  # noqa: E402

bpy = s.bpy
SIZE, PAD, SS = 1024, 4, 2
ID = 'reef-fish'


def pchip(pts):
    """Monotone cubic through (u, value) points: profiles without overshoot."""
    x, y = np.array(pts, float).T
    h, d = np.diff(x), np.diff(y) / np.diff(x)
    m = np.zeros_like(y)
    m[0], m[-1] = d[0], d[-1]
    for i in range(1, len(x) - 1):
        if d[i - 1] * d[i] > 0:
            a, b = 2 * h[i] + h[i - 1], h[i] + 2 * h[i - 1]
            m[i] = (a + b) / (a / d[i - 1] + b / d[i])

    def f(u):
        u = np.clip(u, x[0], x[-1])
        i = np.clip(np.searchsorted(x, u, 'right') - 1, 0, len(x) - 2)
        t = (u - x[i]) / h[i]
        return ((2 * t ** 3 - 3 * t ** 2 + 1) * y[i] + (t ** 3 - 2 * t ** 2 + t) * h[i] * m[i]
                + (3 * t ** 2 - 2 * t ** 3) * y[i + 1] + (t ** 3 - t ** 2) * h[i] * m[i + 1])
    return f


def spline(P, t):
    """Catmull-Rom through the rows of P at parameter t in 0..len(P)-1."""
    n = len(P)
    i = np.clip(np.floor(t).astype(int), 0, n - 2)
    f = (t - i)[..., None]
    p0, p1, p2, p3 = P[np.maximum(i - 1, 0)], P[i], P[i + 1], P[np.minimum(i + 2, n - 1)]
    return 0.5 * (2 * p1 + (p2 - p0) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f ** 2 + (3 * p1 - p0 - 3 * p2 + p3) * f ** 3)


# ---------- paint helpers (colours are sRGB 0..1) ----------

def col(h):
    return np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)])


def mix(a, b, f):
    a = col(a) if isinstance(a, str) else a
    b = col(b) if isinstance(b, str) else b
    f = np.clip(f, 0, 1)[..., None]
    return a * (1 - f) + b * f


def step(x, a, b):
    return s.smooth(x, a, b)


def band(x, c, half, soft):
    return 1 - s.smooth(np.abs(x - c), half - soft, half + soft)


def noise(u, z, freq, seed):
    return s.fbm(np.stack([u * freq, z * freq, 0 * u + seed], -1).reshape(-1, 3), seed, 3).reshape(u.shape)


def scales(a, b, size):
    """Overlapping round scales on a staggered lattice (a along the body, b around it): radius 0..1, front..rear -1..1."""
    R = 0.74 * size
    rad, ax = np.ones_like(a), np.zeros_like(a)
    free = np.ones(a.shape, bool)
    c0 = np.floor(a / size)
    for dc in (-1, 0, 1):  # front columns first: they lie on top
        c = c0 + dc
        off = np.mod(c, 2) * 0.5
        cx = (c + 0.5) * size
        row = np.floor(b / size - off)
        cy = (row + off + np.where(b / size - off - row > 0.5, 1, 0)) * size
        d = np.hypot(a - cx, b - cy) / R
        hit = free & (d < 1)
        rad[hit], ax[hit] = d[hit], ((a - cx) / R)[hit]
        free &= ~hit
    return rad, ax


def eye(c, rgb, h, rough, spec, iris, ring='#0a1030'):
    eu, ez, er = spec['eye']
    du, dz = c['u'] - eu, c['z'] - ez
    d = np.hypot(du, dz) / er
    rgb = mix(rgb, ring, 1 - step(d, 1.2, 1.36))
    rgb = mix(rgb, iris, 1 - step(d, 0.96, 1.04))
    rgb = mix(rgb, '#02040c', 1 - step(d, 0.6, 0.68))
    glint = np.hypot(du + 0.24 * er, dz - 0.28 * er) / er
    rgb = mix(rgb, '#ffffff', 1 - step(glint, 0.13, 0.22))
    inside = 1 - step(d, 1.0, 1.3)
    return rgb, h * (1 - inside) + inside * 0.012 * np.sqrt(np.clip(1 - (d / 1.3) ** 2, 0, 1)), rough * (1 - inside) + 0.12 * inside


def face(c, rgb, h, spec, lip='#10183c'):
    """Mouth slit and the gill-cover crease."""
    u, z = c['u'], c['z']
    mu, mz = spec['mouth']
    m = band(z - (mz - 0.25 * u), 0, 0.006, 0.004) * (1 - step(u, mu - 0.012, mu))
    rgb = mix(rgb, lip, m * 0.85)
    gu = spec['gill']
    bow = gu - 1.3 * (z - c['mid']) ** 2 / max(spec['deep'], 0.1)
    g = band(u, bow, 0.005, 0.004) * step(c['v'], 0.12, 0.3) * (1 - step(c['v'], 0.72, 0.9))
    rgb = mix(rgb, rgb * 0.55, g)
    return rgb, h - 0.004 * g - 0.003 * m


def scaled(c, size, fade):
    """Scale lattice that starts behind the head."""
    rad, ax = scales(c['u'], c['s'], size)
    k = step(c['u'], fade - 0.05, fade + 0.04)
    rim = step(rad, 0.55, 0.98) * step(ax, -0.35, 0.35) * k
    return rim, (0.6 * ax + 0.4) * (rad < 1) * k * size * 0.11, k


def rays(c, n):
    """0..1 ridge along each fin ray."""
    return np.abs(np.cos(c['t'] * n * math.pi)) ** 5 * step(c['r'], 0.04, 0.25)


# ---------- the five ----------

def tang_body(c, spec):
    u, z, v = c['u'], c['z'], c['v']
    rgb = mix('#2a62ff', '#4a2ee6', step(u + 0.5 * noise(u, z, 5, 1), 0.2, 0.75))
    rgb = mix(rgb, '#1b25b4', step(v, 0.66, 0.97))
    rgb = mix(rgb, '#67a8ff', 1 - step(v, 0.04, 0.36))
    rim, h, k = scaled(c, 0.022, 0.24)
    rgb = mix(rgb, '#1c2fc0', rim * 0.4)
    wav = np.cos((z + 0.008 * np.sin(u * 40) - c['mid'] * 0.4) * 2 * math.pi / 0.036)
    lines = step(wav, 0.55, 0.95) * step(u, 0.17, 0.3) * (1 - step(u, 0.66, 0.74))
    rgb = mix(rgb, '#3fb0ff', lines * 0.55)
    rgb = mix(rgb, '#8f4cff', band(u, 0.19, 0.06, 0.05) * band(z, -0.02, 0.09, 0.08) * 0.7)
    # the scalpel: a yellow blade with a pale sheath on the tail root
    d = np.hypot((u - 0.742) / 0.047, (z - 0.001) / 0.019)
    rgb = mix(rgb, '#0e1666', 1 - step(d, 1.25, 1.6))
    rgb = mix(rgb, '#ffe600', 1 - step(d, 0.9, 1.15))
    rgb = mix(rgb, '#fffbc0', 1 - step(np.hypot((u - 0.742) / 0.035, (z - 0.001) / 0.006), 0.7, 1.0))
    rgb, h = face(c, rgb, h, spec)
    return eye(c, rgb, h, 0.4 + 0 * u, spec, '#3fd0ff')


def tang_fin(c, fin, spec):
    r = c['r']
    rgb = mix('#2a3fe0', '#3a2ac8', r)
    if fin == 'tail':
        rgb = mix('#2450f0', '#3b36d8', r)
        rgb = mix(rgb, '#ffe21a', (1 - step(r, 0.04, 0.3)) * 0.8)
    if fin in ('pec', 'pelvic'):
        rgb = mix('#2c4ae8', '#6fc0ff', r)
    rgb = mix(rgb, '#66b4ff', rays(c, spec['rays'][fin]) * 0.55)
    return mix(rgb, '#2fd4ff', step(r, 0.82, 0.95))


def parrot_body(c, spec):
    u, z, v = c['u'], c['z'], c['v']
    rgb = mix('#10c7a0', '#0fb4cc', step(noise(u, z, 6, 2), -0.2, 0.3))
    rgb = mix(rgb, '#0c8f8a', step(v, 0.68, 0.98))
    rgb = mix(rgb, '#63ecc4', 1 - step(v, 0.05, 0.35))
    rim, h, k = scaled(c, 0.052, 0.27)
    rad, ax = scales(u, c['s'], 0.052)
    rgb = mix(rgb, mix('#ff4f9a', '#ff8d5c', step(noise(u, z, 9, 5), -0.1, 0.25)), step(rad, 0.62, 0.92) * step(ax, -0.5, 0.1) * k)
    rgb = mix(rgb, '#37e8c8', (1 - step(rad, 0.1, 0.55)) * k * 0.45)
    head = 1 - step(u, 0.2, 0.3)
    rgb = mix(rgb, '#17d0a8', head * 0.6)
    for zz, w, tone in ((0.045, 0.011, '#ff5c9c'), (0.012, 0.009, '#ff9a48'), (-0.055, 0.014, '#ff6fae')):
        line = band(z - zz + 0.28 * (u - 0.14), 0, w, 0.005) * step(u, 0.045, 0.07) * (1 - step(u, 0.24, 0.31))
        rgb = mix(rgb, tone, line)
    rgb = mix(rgb, '#fff000', 1 - step(np.hypot((u - 0.262) / 0.022, (z - 0.075) / 0.026), 0.8, 1.15))  # stoplight spot
    rgb = mix(rgb, '#ffd91a', band(u, 0.755, 0.03, 0.035) * 0.75)
    beak = 1 - step(u + 0.25 * np.abs(z + 0.022), 0.05, 0.058)
    rgb = mix(rgb, mix('#dffff0', '#7fe8d0', step(u, 0.02, 0.055)), beak)
    split = band(z, -0.022 - 0.1 * u, 0.004, 0.003) * (1 - step(u, 0.062, 0.072))
    rgb = mix(rgb, '#123a48', split)
    rgb = mix(rgb, '#ff5c9c', band(u + 0.25 * np.abs(z + 0.022), 0.061, 0.004, 0.003))
    h = h * (1 - beak) + beak * 0.006 - 0.005 * split
    rgb, h = face(c, rgb, h, spec, '#123a48')
    return eye(c, rgb, h, 0.38 + 0 * u, spec, '#ff9c2a', '#ff5c9c')


def parrot_fin(c, fin, spec):
    r, t = c['r'], c['t']
    if fin == 'tail':
        rgb = mix('#13c4a8', '#22d8c0', r)
        moon = band(r + 0.55 * (2 * t - 1) ** 2, 0.62, 0.17, 0.05)
        rgb = mix(rgb, '#ffe400', moon)
        rgb = mix(rgb, '#ff6a9a', step(np.abs(2 * t - 1), 0.82, 0.92))
    else:
        rgb = mix('#ff5f98', '#ff8c5a', step(r, 0.25, 0.7))
    rgb = mix(rgb, rgb * 0.66, rays(c, spec['rays'][fin]) * (0.35 if fin == 'tail' else 0.55))
    return mix(rgb, '#10d8d0', step(r, 0.76, 0.9))


def sergeant_body(c, spec):
    u, z, v = c['u'], c['z'], c['v']
    rgb = mix('#e8f6ff', '#bfe4ff', step(noise(u, z, 7, 3), -0.1, 0.3))
    rgb = mix(rgb, '#ffe21a', step(v + 0.12 * noise(u, z, 11, 4), 0.52, 0.8) * step(u, 0.14, 0.28) * (1 - step(u, 0.66, 0.77)))
    rgb = mix(rgb, '#3f86b8', step(v, 0.5, 0.95) * (1 - step(u, 0.16, 0.27)))
    rgb = mix(rgb, '#f6fbff', 1 - step(v, 0.08, 0.35))
    rim, h, k = scaled(c, 0.03, 0.23)
    rgb = mix(rgb, rgb * col('#9fb4d0'), rim * 0.55)
    for bu, w in ((0.255, 0.026), (0.355, 0.029), (0.455, 0.028), (0.555, 0.025), (0.65, 0.02)):
        x = u + 0.07 * (z - c['mid']) + 0.006 * noise(u, z, 20, 6)
        bar = band(x, bu, w * (0.55 + 0.6 * step(v, 0.1, 0.75)), 0.007) * step(v, 0.06, 0.24)
        rgb = mix(rgb, '#0c1430', bar * 0.96)
    rgb, h = face(c, rgb, h, spec)
    return eye(c, rgb, h, 0.36 + 0 * u, spec, '#c8e8ff')


def sergeant_fin(c, fin, spec):
    r = c['r']
    rgb = mix('#8cc4e4', '#3c6c9c', r)
    if fin == 'dorsal':
        rgb = mix('#ffd61a', '#4a6c9a', step(r, 0.15, 0.75))
    if fin == 'tail':
        rgb = mix('#b4dcf4', '#33608e', step(r, 0.05, 0.85))
    if fin == 'pec':
        rgb = mix('#cfeaff', '#8fc4e8', r)
    if fin in ('dorsal', 'anal'):  # the bars run on into the fin roots
        for bu in (0.255, 0.355, 0.455, 0.555, 0.65):
            rgb = mix(rgb, '#0c1430', band(c['u'], bu + 0.015, 0.025, 0.008) * (1 - step(r, 0.2, 0.55)))
    rgb = mix(rgb, '#1c3458', rays(c, spec['rays'][fin]) * 0.55)
    return mix(rgb, '#1a2c50', step(r, 0.88, 0.98) * 0.8)


def stripe_z(u):
    return np.interp(u, (0.0, 0.13, 0.3, 0.5, 0.77, 1.0), (-0.004, 0.028, 0.022, 0.012, 0.002, 0.0))


def snapper_body(c, spec):
    u, z, v = c['u'], c['z'], c['v']
    rgb = mix('#a8dcff', '#c8c8ff', step(noise(u, z, 6, 7), -0.1, 0.3))
    rgb = mix(rgb, '#2f7fd8', step(v, 0.55, 0.82))
    rgb = mix(rgb, '#1d55ac', step(v, 0.84, 1.0))
    rgb = mix(rgb, '#fff0f6', 1 - step(v, 0.1, 0.38))
    rim, h, k = scaled(c, 0.022, 0.22)
    rgb = mix(rgb, rgb * col('#a8c4ea'), rim * 0.55)
    for i, (su, sz) in enumerate(((0.22, 0.09), (0.3, 0.075), (0.33, 0.112), (0.4, 0.088), (0.47, 0.07), (0.52, 0.095), (0.6, 0.062), (0.26, 0.052), (0.43, 0.05))):
        rgb = mix(rgb, '#ffe21a', 1 - step(np.hypot(u - su, z - sz), 0.008, 0.016))
    for zz in (-0.035, -0.062):
        rgb = mix(rgb, '#ff9ec0', band(z, zz, 0.004, 0.004) * step(u, 0.24, 0.32) * (1 - step(u, 0.58, 0.68)) * 0.6)
    half = np.interp(u, (0.0, 0.13, 0.35, 0.55, 0.68, 0.77), (0.006, 0.014, 0.022, 0.027, 0.036, 0.07))
    st = band(z, stripe_z(u), half, 0.005)
    rgb = mix(rgb, '#ffd800', st)
    rgb = mix(rgb, '#ffe400', step(u, 0.7, 0.76))
    rgb, h = face(c, rgb, h, spec)
    return eye(c, rgb, h, 0.34 + 0 * u, spec, '#ffc81a', '#2a5a9c')


def snapper_fin(c, fin, spec):
    r = c['r']
    if fin == 'tail':
        rgb = mix('#ffd800', '#ffe81a', r)
        rgb = mix(rgb, '#ffb000', rays(c, spec['rays'][fin]) * 0.6)
        return mix(rgb, '#fff27a', step(r, 0.9, 0.99) * 0.6)
    rgb = mix('#ffd414', '#fff06a', r) if fin == 'dorsal' else mix('#d8ecff', '#fff3a0', r)
    return mix(rgb, '#e0a400' if fin == 'dorsal' else '#8fb4dc', rays(c, spec['rays'][fin]) * 0.6)


def angel_body(c, spec):
    u, z, v = c['u'], c['z'], c['v']
    rgb = mix('#0f9ce8', '#12c4c0', step(noise(u, z, 5, 8), -0.15, 0.25))
    rgb = mix(rgb, '#2340d8', step(v, 0.66, 0.98))
    rgb = mix(rgb, '#d8e81a', (1 - step(v, 0.12, 0.55)) * step(u, 0.16, 0.34))
    rim, h, k = scaled(c, 0.033, 0.26)
    rad, ax = scales(u, c['s'], 0.033)
    gold = (1 - step(np.hypot(ax - 0.3, 0 * ax), 0.2, 0.55)) * (1 - step(rad, 0.5, 0.85)) * k
    rgb = mix(rgb, '#ffe21a', gold * 0.95)
    rgb = mix(rgb, rgb * col('#7890d0'), rim * 0.45)
    face_blue = 1 - step(u + 0.12 * (z - 0.02), 0.2, 0.27)
    rgb = mix(rgb, mix('#1668f0', '#18c8f0', 1 - step(v, 0.2, 0.6)), face_blue)
    rgb = mix(rgb, '#ffcc14', (1 - step(v, 0.1, 0.3)) * step(u, 0.09, 0.2) * (1 - step(u, 0.3, 0.4)))  # golden throat
    rgb = mix(rgb, '#ffd814', step(u, 0.69, 0.735))
    d = np.hypot(u - 0.17, (z - 0.185) / 1.05)  # the crown
    rgb = mix(rgb, '#2ff0ff', 1 - step(d, 0.064, 0.074))
    rgb = mix(rgb, '#0a1470', 1 - step(d, 0.048, 0.056))
    for du, dz in ((-0.018, 0.012), (0.02, 0.016), (0.0, -0.022), (0.012, -0.006)):
        rgb = mix(rgb, '#3fd8ff', 1 - step(np.hypot(u - 0.17 - du, z - 0.185 - dz), 0.005, 0.009))
    bow = spec['gill'] - 1.3 * (z - c['mid']) ** 2 / spec['deep']
    rgb = mix(rgb, '#2ff0ff', band(u, bow - 0.012, 0.006, 0.004) * step(v, 0.14, 0.3) * (1 - step(v, 0.66, 0.8)))
    mu, mz = spec['mouth']
    rgb = mix(rgb, '#7ff4ff', 1 - step(np.hypot(u - 0.012, (z - mz) * 0.9), 0.028, 0.04))
    rgb, h = face(c, rgb, h, spec)
    return eye(c, rgb, h, 0.38 + 0 * u, spec, '#ffd814', '#20e0ff')


def angel_fin(c, fin, spec):
    r, u = c['r'], c['u']
    if fin == 'tail':
        rgb = mix('#ffc800', '#ffe61a', r)
        return mix(rgb, '#ff9e00', rays(c, spec['rays'][fin]) * 0.45)
    if fin == 'pec':
        rgb = mix('#1668f0', '#ffe21a', step(r, 0.1, 0.45))
        return mix(rgb, '#ffb400', rays(c, spec['rays'][fin]) * 0.5)
    if fin == 'pelvic':
        return mix('#ffd814', '#ff9c14', r)
    rgb = mix('#1a86e8', '#2438d0', step(r, 0.05, 0.6))
    rgb = mix(rgb, '#ffc400', step(u, 0.73, 0.84))  # orange-gold trailing filaments
    rgb = mix(rgb, rgb * 0.62, rays(c, spec['rays'][fin]) * 0.6)
    return mix(rgb, '#20f0ff', step(r, 0.84, 0.93))


# tail rows: (root u, root z, tip u, tip z) bottom to top. dorsal / anal rows: (root u, tip u, tip z) front to back.
# Odd counts: the LOD keeps every second row, so every extreme point sits on an even index.
FISH = {
    'tang': dict(
        up=0.80,
        top=((0, -.04), (.02, .025), (.07, .125), (.15, .215), (.28, .275), (.42, .285), (.56, .235), (.68, .13), (.75, .05), (.80, .042)),
        bot=((0, -.064), (.02, -.1), (.08, -.17), (.18, -.232), (.32, -.268), (.46, -.258), (.58, -.2), (.68, -.1), (.75, -.045), (.80, -.04)),
        wid=((0, 0), (.03, .032), (.1, .06), (.25, .075), (.4, .072), (.58, .05), (.72, .019), (.80, .008)),
        dorsal=((.16, .18, .24), (.25, .28, .34), (.37, .41, .372), (.48, .535, .358), (.58, .65, .305), (.67, .75, .215), (.73, .755, .06)),
        anal=((.35, .37, -.30), (.46, .50, -.345), (.56, .625, -.305), (.66, .74, -.20), (.73, .755, -.055)),
        tail=((.775, -.04, 1.0, -.215), (.775, -.02, .935, -.125), (.775, 0, .912, 0), (.775, .02, .935, .125), (.775, .04, 1.0, .215)),
        pec=(.27, -.035, ((.385, .0), (.405, -.075), (.335, -.115))), pelvic=(.25, .31, .36, -.335),
        eye=(.135, .07, .037), mouth=(.05, -.058), gill=.245, deep=.55, paint=(tang_body, tang_fin),
        rays=dict(dorsal=26, anal=20, tail=14, pec=8, pelvic=5)),
    'parrot': dict(
        up=0.82,
        top=((0, .002), (.015, .058), (.05, .112), (.12, .158), (.25, .182), (.4, .185), (.55, .16), (.7, .095), (.77, .07), (.82, .072)),
        bot=((0, -.046), (.015, -.09), (.05, -.122), (.14, -.158), (.3, -.176), (.45, -.166), (.6, -.125), (.72, -.07), (.78, -.062), (.82, -.068)),
        wid=((0, 0), (.02, .048), (.07, .072), (.2, .092), (.38, .093), (.55, .072), (.7, .038), (.82, .012)),
        dorsal=((.24, .27, .212), (.32, .365, .25), (.42, .475, .255), (.52, .58, .232), (.61, .675, .198), (.69, .76, .155), (.745, .77, .078)),
        anal=((.52, .55, -.195), (.57, .625, -.21), (.63, .69, -.185), (.69, .76, -.135), (.74, .765, -.07)),
        tail=((.80, -.066, 1.0, -.195), (.80, -.033, .95, -.115), (.80, 0, .935, 0), (.80, .033, .95, .115), (.80, .07, 1.0, .195)),
        pec=(.285, -.025, ((.40, .01), (.43, -.06), (.36, -.115))), pelvic=(.30, .37, .42, -.235),
        eye=(.14, .078, .031), mouth=(.06, -.024), gill=.27, deep=.36, paint=(parrot_body, parrot_fin),
        rays=dict(dorsal=18, anal=10, tail=14, pec=9, pelvic=5)),
    'sergeant': dict(
        up=0.79,
        top=((0, -.012), (.025, .038), (.08, .112), (.18, .192), (.32, .236), (.45, .23), (.58, .175), (.68, .095), (.74, .056), (.79, .055)),
        bot=((0, -.04), (.025, -.072), (.09, -.138), (.2, -.197), (.34, -.222), (.48, -.202), (.6, -.14), (.70, -.066), (.74, -.049), (.79, -.05)),
        wid=((0, 0), (.03, .03), (.1, .06), (.25, .078), (.42, .07), (.6, .042), (.72, .019), (.79, .009)),
        dorsal=((.23, .26, .265), (.32, .37, .308), (.41, .48, .295), (.50, .585, .268), (.58, .715, .272), (.65, .765, .165), (.715, .745, .06)),
        anal=((.47, .51, -.25), (.54, .625, -.285), (.60, .735, -.268), (.66, .75, -.145), (.715, .745, -.055)),
        tail=((.765, -.048, 1.0, -.205), (.765, -.022, .925, -.112), (.765, 0, .872, 0), (.765, .022, .925, .112), (.765, .053, 1.0, .205)),
        pec=(.27, -.04, ((.39, .0), (.405, -.07), (.34, -.11))), pelvic=(.28, .34, .40, -.285),
        eye=(.125, .045, .038), mouth=(.045, -.028), gill=.235, deep=.46, paint=(sergeant_body, sergeant_fin),
        rays=dict(dorsal=20, anal=12, tail=14, pec=8, pelvic=5)),
    'snapper': dict(
        up=0.77,
        top=((0, .002), (.03, .034), (.1, .086), (.22, .132), (.36, .143), (.5, .122), (.62, .08), (.71, .045), (.77, .044)),
        bot=((0, -.022), (.03, -.048), (.1, -.086), (.22, -.118), (.38, -.128), (.52, -.107), (.64, -.064), (.72, -.039), (.77, -.04)),
        wid=((0, 0), (.04, .031), (.12, .056), (.28, .072), (.45, .063), (.62, .036), (.72, .017), (.77, .009)),
        dorsal=((.28, .31, .183), (.34, .39, .206), (.42, .48, .188), (.49, .55, .163), (.56, .63, .152), (.63, .71, .115), (.685, .71, .05)),
        anal=((.52, .545, -.155), (.565, .63, -.178), (.61, .675, -.142), (.65, .70, -.096), (.69, .71, -.045)),
        tail=((.752, -.038, 1.0, -.205), (.752, -.02, .915, -.112), (.752, 0, .838, 0), (.752, .02, .915, .112), (.752, .042, 1.0, .205)),
        pec=(.265, -.035, ((.37, -.005), (.40, -.055), (.33, -.085))), pelvic=(.30, .35, .42, -.17),
        eye=(.128, .038, .031), mouth=(.085, -.014), gill=.245, deep=.27, paint=(snapper_body, snapper_fin),
        rays=dict(dorsal=16, anal=10, tail=14, pec=8, pelvic=5)),
    'angel': dict(
        up=0.77,
        top=((0, -.03), (.015, .034), (.05, .122), (.1, .203), (.2, .274), (.34, .308), (.48, .292), (.6, .228), (.69, .112), (.73, .066), (.77, .063)),
        bot=((0, -.074), (.015, -.115), (.06, -.172), (.14, -.236), (.28, -.29), (.44, -.29), (.57, -.234), (.68, -.114), (.73, -.061), (.77, -.06)),
        wid=((0, 0), (.025, .033), (.1, .056), (.25, .067), (.42, .061), (.58, .042), (.70, .02), (.77, .01)),
        dorsal=((.19, .22, .305), (.33, .39, .388), (.45, .545, .408), (.55, .71, .41), (.62, .975, .385), (.68, .80, .20), (.725, .755, .07)),
        anal=((.40, .45, -.38), (.51, .63, -.41), (.595, .972, -.385), (.66, .80, -.20), (.72, .755, -.07)),
        tail=((.745, -.058, .945, -.158), (.745, -.03, .988, -.10), (.745, 0, 1.0, 0), (.745, .03, .988, .10), (.745, .063, .945, .158)),
        pec=(.29, -.035, ((.40, .015), (.435, -.065), (.36, -.12))), pelvic=(.23, .28, .46, -.395),
        eye=(.128, .058, .035), mouth=(.04, -.062), gill=.262, deep=.60, paint=(angel_body, angel_fin),
        rays=dict(dorsal=24, anal=18, tail=14, pec=8, pelvic=4)),
}


# ---------- surface ----------

class Body:
    def __init__(self, spec):
        self.spec, self.up = spec, spec['up']
        self.top, self.bot, self.wid = pchip(spec['top']), pchip(spec['bot']), pchip(spec['wid'])
        th = np.linspace(-math.pi / 2, math.pi / 2, 241)
        self.u = np.linspace(0, self.up, 401)
        lat, z = self.at(np.maximum(self.u, 0.004)[:, None], th[None, :])
        L = np.concatenate([np.zeros((len(self.u), 1)), np.cumsum(np.hypot(np.diff(lat), np.diff(z)), axis=1)], 1)
        self.th, self.girth = th, L[:, -1]
        self.frac = L / L[:, -1:]

    def at(self, u, th):
        top, bot = self.top(u), self.bot(u)
        return self.wid(u) * np.abs(np.cos(th)) ** 0.85, (top + bot) / 2 + (top - bot) / 2 * np.sin(th)

    def theta(self, u, v):  # v = fraction of the way belly -> back along the skin
        return np.interp(v, self.frac[int(round(u / self.up * 400))], self.th)

    def vof(self, u, th):
        return np.interp(th, self.th, self.frac[int(round(u / self.up * 400))])


def fins(spec, body):
    """name -> (root (n,3), tip (n,3), sides) in (lateral, u, z)."""
    out = {}
    for name, edge, sink in (('dorsal', body.top, -0.014), ('anal', body.bot, 0.014)):
        rows = np.array(spec[name])
        ur = rows[:, 0]
        out[name] = (np.stack([0 * ur, ur, edge(ur) + sink], 1), np.stack([0 * ur, rows[:, 1], rows[:, 2]], 1), (1,))
    t = np.array(spec['tail'])
    out['tail'] = (np.stack([0 * t[:, 0], t[:, 0], t[:, 1]], 1), np.stack([0 * t[:, 0], t[:, 2], t[:, 3]], 1), (1,))
    u0, z0, tips = spec['pec']
    zz = np.array((z0 + 0.032, z0, z0 - 0.032))
    skin = body.wid(u0)
    root = np.stack([np.full(3, skin - 0.004), u0 + np.array((0.004, 0, 0.004)), zz], 1)
    tip = np.array([(skin + 0.05, a, b) for a, b in tips])
    out['pec'] = (root, tip, (1, -1))
    a, b, ut, zt = spec['pelvic']
    root = np.array([(0.012, a, body.bot(a) + 0.02), (0.012, b, body.bot(b) + 0.02)])
    tip = np.array([(0.04, ut - 0.035, zt), (0.035, ut + 0.015, zt + 0.045)])
    out['pelvic'] = (root, tip, (1, -1))
    return out


# ---------- atlas ----------

def pack(charts):
    """charts: {key: (w, h) in metres} -> texels per metre and {key: (x, y, w, h)} pixels. First-fit shelves."""
    order = sorted(charts, key=lambda k: -charts[k][1])

    def fit(d):
        shelves, y, out = [], 0, {}
        for k in order:
            w, h = (max(12, int(charts[k][i] * d)) for i in (0, 1))
            W, H = w + 2 * PAD, h + 2 * PAD
            for sh in shelves:
                if H <= sh[1] and sh[2] + W <= SIZE:
                    break
            else:
                sh = [y, H, 0]
                y += H
                shelves.append(sh)
                if y > SIZE or W > SIZE:
                    return None
            out[k] = (sh[2] + PAD, sh[0] + PAD, w, h)
            sh[2] += W
        return out
    lo, hi = 50.0, 3000.0
    for _ in range(30):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if fit(mid) else (lo, mid)
    return lo, fit(lo)


def grid(rect):
    """Supersampled chart coordinates 0..1 including the padding (clamped, so the gutter repeats the edge)."""
    x, y, w, h = rect
    U = (np.arange((w + 2 * PAD) * SS) + 0.5) / SS - PAD
    V = (np.arange((h + 2 * PAD) * SS) + 0.5) / SS - PAD
    return np.meshgrid(np.clip(U / w, 0, 1), np.clip(V / h, 0, 1))


def down(a):
    h, w = a.shape[:2]
    return a.reshape(h // SS, SS, w // SS, SS, *a.shape[2:]).mean((1, 3))


def put(maps, rect, rgb, height, rough, occ, du, dv):
    """du, dv: metres per supersampled texel (scalar or (1, W))."""
    x, y, w, h = rect
    gx = np.gradient(height, axis=1) / du
    gy = np.gradient(height, axis=0) / dv
    nor = np.stack([-gx, -gy, np.ones_like(gx)], -1)
    nor /= np.linalg.norm(nor, axis=2, keepdims=True)
    at = np.s_[y - PAD:y + h + PAD, x - PAD:x + w + PAD]
    maps['base'][at] = down(rgb)
    n = down(nor)
    maps['normal'][at] = n / np.linalg.norm(n, axis=2, keepdims=True) * 0.5 + 0.5
    maps['orm'][at] = down(np.stack([occ, rough, 0 * occ], -1))


def paint_body(maps, rect, spec, body):
    U, V = grid(rect)
    u = U * body.up
    th = np.empty_like(u)
    for j in range(u.shape[1]):
        th[:, j] = body.theta(u[0, j], V[:, j])
    lat, z = body.at(u, th)
    girth = np.interp(u[0], body.u, body.girth)
    c = dict(u=u, z=z, v=V, s=V * body.girth.max(), mid=(body.top(u) + body.bot(u)) / 2)
    rgb, height, rough = spec['paint'][0](c, spec)
    rgb = np.clip(rgb * (1 + 0.07 * noise(u, z, 38, 9))[..., None], 0, 1)
    occ = 1 - 0.18 * (1 - step(V, 0.0, 0.3))
    put(maps, rect, rgb, height, rough, occ, body.up / (rect[2] * SS), girth[None, :] / (rect[3] * SS))


def fin_point(fin, t, r):
    root, tip, _ = fin
    a, b = spline(root, t), spline(tip, t)
    return a + (b - a) * r[..., None]


def paint_fin(maps, rect, name, fin, spec):
    U, V = grid(rect)
    p = fin_point(fin, U * (len(fin[0]) - 1), V)
    c = dict(t=U, r=V, u=p[..., 1], z=p[..., 2])
    rgb = np.clip(spec['paint'][1](c, name, spec) * (1 + 0.05 * noise(p[..., 1], p[..., 2], 45, 11))[..., None], 0, 1)
    ray = rays(c, spec['rays'][name])
    du = np.linalg.norm(np.diff(fin_point(fin, np.linspace(0, len(fin[0]) - 1, 40), np.full(40, 0.6)), axis=0), axis=1).sum() / (rect[2] * SS)
    dv = np.linalg.norm(fin[1] - fin[0], axis=1).mean() / (rect[3] * SS)
    put(maps, rect, rgb, ray * 0.0022, 0.46 + 0 * U, 1 - 0.22 * (1 - step(V, 0.0, 0.3)), du, max(dv, 1e-5))


# ---------- meshes ----------

class Mesh:
    def __init__(self):
        self.v, self.f, self.uv = [], [], []

    def add(self, verts, faces, uvs, flip=False):
        n = len(self.v)
        self.v += [tuple(p) for p in verts]
        for f, t in zip(faces, uvs):
            self.f.append([n + i for i in (f[::-1] if flip else f)])
            self.uv.append(t[::-1] if flip else t)


def uv_of(rect, U, V):
    return ((rect[0] + U * rect[2]) / SIZE, (rect[1] + V * rect[3]) / SIZE)


def mesh_fish(name, spec, body, fin_set, rects, lod):
    """Vertices in (lateral, u, z); turned into Blender space by make_object."""
    m = Mesh()
    stations = (0, .07, .22, .42, .65, .85, 1.0) if lod else (0, .018, .055, .11, .18, .27, .37, .48, .59, .69, .78, .86, .93, 1.0)
    half = 4 if lod else 8
    rect = rects[name, 'body']
    rings, uvs = [], []
    for f in stations:
        u = f * body.up
        ring, ruv = [], []
        for k in range(2 * half):  # belly (0) up the +lateral flank to the back (half), down the other
            vv = (k if k <= half else 2 * half - k) / half
            lat, z = body.at(u, body.theta(u, vv))
            ring.append((lat if k <= half else -lat, u, z))
            ruv.append(uv_of(rect, u / body.up, vv))
        rings.append(ring)
        uvs.append(ruv)
    n = 2 * half
    verts = [rings[0][0]] + [p for r in rings[1:] for p in r]  # one snout vertex
    idx = lambda i, k: 0 if i == 0 else 1 + (i - 1) * n + k % n
    faces, fuv = [], []
    for i in range(len(stations) - 1):
        for k in range(n):
            k1 = (k + 1) % n
            q = [idx(i, k), idx(i, k1), idx(i + 1, k1), idx(i + 1, k)]
            t = [uvs[i][k], uvs[i][k1], uvs[i + 1][k1], uvs[i + 1][k]]
            if i == 0:
                q, t = q[1:], t[1:]
                q[0] = 0
            faces.append(q)
            fuv.append(t)
    m.add(verts, faces, fuv)

    for fname, fin in fin_set.items():
        if lod and fname == 'pelvic':
            continue
        count = len(fin[0])
        t = np.arange(0, count, 2.0) if lod else np.linspace(0, count - 1, 2 * count - 1)
        rect = rects[name, fname]
        a = fin_point(fin, t, np.zeros_like(t))
        b = fin_point(fin, t, np.ones_like(t))
        a[:, 1], b[:, 1] = np.minimum(a[:, 1], 1.0), np.minimum(b[:, 1], 1.0)
        for side in fin[2]:
            vs = np.concatenate([a, b])
            vs[:, 0] *= side
            k = len(t)
            faces = [[i, i + 1, k + i + 1, k + i] for i in range(k - 1)]
            fuv = []
            for i in range(k - 1):
                u0, u1 = t[i] / (count - 1), t[i + 1] / (count - 1)
                fuv.append([uv_of(rect, u0, 0), uv_of(rect, u1, 0), uv_of(rect, u1, 1), uv_of(rect, u0, 1)])
            m.add(vs, faces, fuv, flip=side < 0)

    if not lod:  # the eyes: low domes over the painted eye, so they catch light and stand out head-on
        eu, ez, er = spec['eye']
        rect = rects[name, 'body']
        pts = []
        for j in range(9):
            a = j * math.pi / 4
            r = er * 1.22 if j < 8 else 0.0
            u, z = eu + r * math.cos(a), ez + r * math.sin(a)
            top, bot = float(body.top(u)), float(body.bot(u))
            th = math.asin(max(-0.97, min(0.97, (2 * z - top - bot) / (top - bot))))
            lat = float(body.at(u, th)[0])
            pts.append(((lat + (0.0015 if j < 8 else er * 0.45), u, z), uv_of(rect, u / body.up, float(body.vof(u, th)))))
        for side in (1, -1):
            vs = [(side * p[0], p[1], p[2]) for p, _ in pts]
            faces = [[(j + 1) % 8, j, 8] for j in range(8)]
            m.add(vs, faces, [[pts[i][1] for i in f] for f in faces], flip=side < 0)
    return m


def make_object(name, m, zc, mat, origin):
    v = np.array(m.v)
    v = np.stack([v[:, 0], 0.5 - v[:, 1], v[:, 2] - zc], 1)  # head +y (glTF -Z), up z
    me = bpy.data.meshes.new(name)
    me.from_pydata(v.tolist(), [], m.f)
    me.uv_layers.new(name='UVMap').data.foreach_set('uv', np.array([c for t in m.uv for c in t], np.float32).ravel())
    me.polygons.foreach_set('use_smooth', np.ones(len(me.polygons), bool))
    me.materials.append(mat)
    me.update()
    ob = bpy.data.objects.new(name, me)
    ob.location = origin
    bpy.context.scene.collection.objects.link(ob)
    return ob


def outward(ob, body_faces):
    """The first faces are the body skin: they must face away from the spine."""
    me = ob.data
    score = sum(p.normal.x * p.center.x * p.area for p in list(me.polygons)[:body_faces])
    assert score > 0, f'{ob.name}: body normals point inward'


# node origins in the shipped file (glTF x, y up, z), only so the sheet can show the five apart
LAYOUT = dict(tang=(.32, 1.75, -1.2), parrot=(.32, 1.75, 0), sergeant=(.32, 1.75, 1.2), snapper=(-.32, .75, -.6), angel=(-.32, .75, .6))


def build():
    bodies = {k: Body(v) for k, v in FISH.items()}
    sets = {k: fins(v, bodies[k]) for k, v in FISH.items()}
    charts = {}
    for k in FISH:
        b = bodies[k]
        charts[k, 'body'] = (b.up, float(b.girth.max()))
        for fname, fin in sets[k].items():
            t = np.linspace(0, len(fin[0]) - 1, 40)
            wide = np.linalg.norm(np.diff(fin_point(fin, t, np.full(40, 0.7)), axis=0), axis=1).sum()
            tall = np.linalg.norm(fin[1] - fin[0], axis=1).mean()
            charts[k, fname] = (float(wide), float(tall))
    dens, rects = pack(charts)
    fill = sum(w * h for _, _, w, h in rects.values()) / SIZE ** 2
    s.log(f'atlas {dens:.0f} texels/m, fill {fill:.0%}')
    maps = {k: np.zeros((SIZE, SIZE, 3), np.float32) + np.array(v, np.float32) for k, v in (('base', (0.2, 0.4, 0.7)), ('normal', (0.5, 0.5, 1)), ('orm', (1, 0.5, 0)))}
    for k, spec in FISH.items():
        paint_body(maps, rects[k, 'body'], spec, bodies[k])
        for fname, fin in sets[k].items():
            paint_fin(maps, rects[k, fname], fname, fin, spec)
        s.log('painted', k)
    s._sharpen(maps['base'], 0.3)
    im = {}
    for key, px in maps.items():
        x = s._image(key, SIZE, key == 'base')
        x.pixels.foreach_set(np.concatenate([px, np.ones((SIZE, SIZE, 1), np.float32)], 2).astype(np.float32).ravel())
        x.update()
        x.pack()
        im[key] = x
    im['orm'].scale(SIZE // 2, SIZE // 2)
    im['orm'].pack()
    mat = s.game_material(ID, im, two_sided=True)
    meshes = {lod: {k: mesh_fish(k, v, bodies[k], sets[k], rects, lod) for k, v in FISH.items()} for lod in (False, True)}
    centre = {k: (min(p[2] for p in m.v) + max(p[2] for p in m.v)) / 2 for k, m in meshes[False].items()}
    rep = {'id': ID, 'atlas_fill': round(fill, 2)}
    for lod, sfx, cap, most in ((False, '', 500, 3000), (True, '-lod', 180, 750)):
        if lod:
            for x in im.values():
                x.scale(x.size[0] // 2, x.size[1] // 2)
                x.pack()
        obs = []
        for k, m in meshes[lod].items():
            X, Y, Z = LAYOUT[k]
            obs.append(make_object(k, m, centre[k], mat, (X, -Z, Y)))
            outward(obs[-1], 8 * 11 if lod else 16 * 13)
        path = f'{s.PUBLIC}/{ID}{sfx}.glb'
        for q in (90, 86, 78, 70, 60):
            s._export(path, obs, q)
            code, info = s._pack(path, cap, most)
            if not code:
                break
        assert not code, f'{path} over {cap} KB: {info}'
        rep['lod' if lod else 'full'] = {**info, 'webp': q}
        for o in obs:
            me = o.data
            bpy.data.objects.remove(o)
            bpy.data.meshes.remove(me)
    check()
    rep['seconds'], rep['peak_mb'] = round(s.time.time() - s.T0), s.peak_mb()
    with open(f'{s.SOURCE}/{ID}.json', 'w', encoding='utf-8', newline='\n') as f:
        json.dump(rep, f, indent=1)
    s.log(json.dumps(rep))


def check():
    """The game's contract, read back from the shipped GLB JSON."""
    for sfx, lo, hi, cap in (('', 350, 600, 500), ('-lod', 90, 150, 180)):
        with open(f'{s.PUBLIC}/{ID}{sfx}.glb', 'rb') as f:
            raw = f.read()
        g = json.loads(raw[20:20 + struct.unpack_from('<I', raw, 12)[0]])
        assert sorted(n['name'] for n in g['nodes']) == sorted(FISH), g['nodes']
        assert len(g['materials']) == 1 and len(raw) < cap * 1000, (len(g['materials']), len(raw))
        for n in g['nodes']:
            p, = g['meshes'][n['mesh']]['primitives']
            a = g['accessors'][p['attributes']['POSITION']]
            tris = g['accessors'][p['indices']]['count'] // 3
            size = [b - c for b, c in zip(a['max'], a['min'])]
            mid = [(b + c) / 2 for b, c in zip(a['max'], a['min'])]
            s.log(f'{sfx or "full"} {n["name"]}: {tris} tris, w {size[0]:.3f} h {size[1]:.3f} len {size[2]:.4f}, mid {[round(v, 3) for v in mid]}')
            assert lo <= tris <= hi and abs(size[2] - 1) < 1e-3 and abs(mid[0]) < 0.003 and abs(mid[1]) < (0.02 if sfx else 0.003) and abs(mid[2]) < 0.003
        s.log(f'{sfx or "full"}: {len(raw) / 1000:.0f} KB, images {[i.get("mimeType") for i in g["images"]]}, ext {g.get("extensionsUsed")}')


# ---------- sheet ----------

def view(_):
    """view.html with this kit's cameras: each fish from the side and front three-quarter, above, LOD, and in the water."""
    with open(f'{s.ROOT}/tools/forge/view.html', encoding='utf-8') as f:
        t = f.read()
    a, b = t.index('await shot(0, 0, 400'), t.index("const c = document.createElement('canvas')")
    js = """
const only = n => { for (const r of [full, lod]) r?.children.forEach(o => (o.visible = !n || o.name === n)) }
const names = ['tang', 'parrot', 'sergeant', 'snapper', 'angel']
for (const [row, az, el] of [[0, 90, 2], [1, 142, 10]]) for (const [i, n] of names.entries()) {
  only(n); const p = full.getObjectByName(n).position
  await shot(i * 320, row * 300, 320, 300, row ? n + ' 3/4' : n + ' side', { az, el, d: 1.48, at: [p.x, p.y, p.z] })
}
only()
await shot(0, 600, 800, 300, 'above', { az: 90, el: 80, d: 2.15, at: [0, 1.25, 0] })
await shot(800, 600, 800, 300, 'LOD', { az: 90, el: 6, d: 2.75, at: [0, 1.25, 0], useLod: !!lod })
await shot(0, 900, 533, 300, 'sea', { az: 112, el: 10, d: 3.6, at: [0, 1.25, 0], water: 1 })
await shot(533, 900, 533, 300, 'sea, engine.ts lights', { az: 68, el: 10, d: 3.6, at: [0, 1.25, 0], water: 1, engine: true })
await shot(1066, 900, 534, 300, 'sea + diver', { az: 80, el: 8, d: 8, at: [0, 1.1, 0], water: 1, human: true })
"""
    t = t[:a] + js + '\n' + t[b:]
    for x, y in (('engine = false }', 'engine = false, at = null }'), ('t = new T.Vector3(human && d ? manX / 2 : C.x, aim, C.z)', 't = at ? new T.Vector3(...at) : new T.Vector3(C.x, aim, C.z)')):
        if t.count(x) != 1:
            raise RuntimeError(f'view.html changed: {x!r}')
        t = t.replace(x, y)
    return t


if __name__ == '__main__':
    pick, sheet_only = s.only({ID: build})
    if not sheet_only:
        s.reset()
        build()
    s._big_view = view
    s.sheet(ID, looks=[0])
