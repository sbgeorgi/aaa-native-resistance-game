"""The reef: the five small school fish (reef-fish: nodes tang, parrot, sergeant, snapper, angel) and the whale fall. From this folder:
    kiln run reef.py              bakes whale-fall-kit and a small carrier for the fish material
    kiln eval - < reef.py         paints and writes reef-fish(-lod).glb, sets the whale's copies: whale-fall(-lod).glb

Fish contract: head glTF -Z (+y here), up +Y, each 1.0 long mouth to tail tip, mesh centred on its node origin, one material.
No high-to-low bake for them: at 500 triangles it smears fins onto flanks. Every texel knows its 3D spot on the smooth fish, so
albedo / normal / ORM are painted there directly, and the LOD is the same surface resampled (same UVs, clean silhouette).
Both flanks share one chart (double density).
Whale: long side on y, skull at -y = +z in the game, sea bed at z = 0."""
import math

import kiln as k
import numpy as np
import sea as s
from sea import Piece, mat, put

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


step = s.smooth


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
    bow = spec['gill'] - 1.3 * (z - c['mid']) ** 2 / max(spec['deep'], 0.1)
    g = band(u, bow, 0.005, 0.004) * step(c['v'], 0.12, 0.3) * (1 - step(c['v'], 0.72, 0.9))
    rgb = mix(rgb, rgb * 0.55, g)
    return rgb, h - 0.004 * g - 0.003 * m


def scaled(c, size, fade):
    """Scale lattice that starts behind the head."""
    rad, ax = scales(c['u'], c['s'], size)
    f = step(c['u'], fade - 0.05, fade + 0.04)
    rim = step(rad, 0.55, 0.98) * step(ax, -0.35, 0.35) * f
    return rim, (0.6 * ax + 0.4) * (rad < 1) * f * size * 0.11, f


def rays(c, n):
    """0..1 ridge along each fin ray."""
    return np.abs(np.cos(c['t'] * n * math.pi)) ** 5 * step(c['r'], 0.04, 0.25)


# ---------- the five ----------

def tang_body(c, spec):
    u, z, v = c['u'], c['z'], c['v']
    rgb = mix('#2a62ff', '#4a2ee6', step(u + 0.5 * noise(u, z, 5, 1), 0.2, 0.75))
    rgb = mix(rgb, '#1b25b4', step(v, 0.66, 0.97))
    rgb = mix(rgb, '#67a8ff', 1 - step(v, 0.04, 0.36))
    rim, h, _ = scaled(c, 0.022, 0.24)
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
    _, h, f = scaled(c, 0.052, 0.27)
    rad, ax = scales(u, c['s'], 0.052)
    rgb = mix(rgb, mix('#ff4f9a', '#ff8d5c', step(noise(u, z, 9, 5), -0.1, 0.25)), step(rad, 0.62, 0.92) * step(ax, -0.5, 0.1) * f)
    rgb = mix(rgb, '#37e8c8', (1 - step(rad, 0.1, 0.55)) * f * 0.45)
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
    rim, h, _ = scaled(c, 0.03, 0.23)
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


def snapper_body(c, spec):
    u, z, v = c['u'], c['z'], c['v']
    rgb = mix('#a8dcff', '#c8c8ff', step(noise(u, z, 6, 7), -0.1, 0.3))
    rgb = mix(rgb, '#2f7fd8', step(v, 0.55, 0.82))
    rgb = mix(rgb, '#1d55ac', step(v, 0.84, 1.0))
    rgb = mix(rgb, '#fff0f6', 1 - step(v, 0.1, 0.38))
    rim, h, _ = scaled(c, 0.022, 0.22)
    rgb = mix(rgb, rgb * col('#a8c4ea'), rim * 0.55)
    for su, sz in ((0.22, 0.09), (0.3, 0.075), (0.33, 0.112), (0.4, 0.088), (0.47, 0.07), (0.52, 0.095), (0.6, 0.062), (0.26, 0.052), (0.43, 0.05)):
        rgb = mix(rgb, '#ffe21a', 1 - step(np.hypot(u - su, z - sz), 0.008, 0.016))
    for zz in (-0.035, -0.062):
        rgb = mix(rgb, '#ff9ec0', band(z, zz, 0.004, 0.004) * step(u, 0.24, 0.32) * (1 - step(u, 0.58, 0.68)) * 0.6)
    stripe = np.interp(u, (0.0, 0.13, 0.3, 0.5, 0.77, 1.0), (-0.004, 0.028, 0.022, 0.012, 0.002, 0.0))
    half = np.interp(u, (0.0, 0.13, 0.35, 0.55, 0.68, 0.77), (0.006, 0.014, 0.022, 0.027, 0.036, 0.07))
    rgb = mix(rgb, '#ffd800', band(z, stripe, half, 0.005))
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
    rim, h, f = scaled(c, 0.033, 0.26)
    rad, ax = scales(u, c['s'], 0.033)
    gold = (1 - step(np.abs(ax - 0.3), 0.2, 0.55)) * (1 - step(rad, 0.5, 0.85)) * f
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
        rows = np.array(spec[name], float)
        ur = rows[:, 0]
        out[name] = (np.stack([0 * ur, ur, edge(ur) + sink], 1), np.stack([0 * ur, rows[:, 1], rows[:, 2]], 1), (1,))
    t = np.array(spec['tail'], float)
    out['tail'] = (np.stack([0 * t[:, 0], t[:, 0], t[:, 1]], 1), np.stack([0 * t[:, 0], t[:, 2], t[:, 3]], 1), (1,))
    u0, z0, tips = spec['pec']
    zz = np.array((z0 + 0.032, z0, z0 - 0.032))
    skin = float(body.wid(u0))
    root = np.stack([np.full(3, skin - 0.004), u0 + np.array((0.004, 0, 0.004)), zz], 1)
    tip = np.array([(skin + 0.05, a, b) for a, b in tips])
    out['pec'] = (root, tip, (1, -1))
    a, b, ut, zt = spec['pelvic']
    root = np.array([(0.012, a, float(body.bot(a)) + 0.02), (0.012, b, float(body.bot(b)) + 0.02)])
    tip = np.array([(0.04, ut - 0.035, zt), (0.035, ut + 0.015, zt + 0.045)])
    out['pelvic'] = (root, tip, (1, -1))
    return out


# ---------- atlas (rows run with v: row 0 is v = 0 until the images are flipped) ----------

def pack(charts):
    """charts: {key: (w, h) in metres} -> texels per metre and {key: (x, y, w, h)} pixels. First-fit shelves."""
    order = sorted(charts, key=lambda c: -charts[c][1])

    def fit(d):
        shelves, y, out = [], 0, {}
        for c in order:
            w, h = (max(12, int(charts[c][i] * d)) for i in (0, 1))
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
            out[c] = (sh[2] + PAD, sh[0] + PAD, w, h)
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
    return a.reshape(h // SS, SS, w // SS, SS, a.shape[2]).mean((1, 3))


def stamp(maps, rect, rgb, height, rough, occ, du, dv):
    """du, dv: metres per supersampled texel (scalar or (1, W))."""
    x, y, w, h = rect
    gx = np.gradient(height, axis=1) / du
    gy = np.gradient(height, axis=0) / dv
    nor = np.stack([-gx, -gy, np.ones_like(gx)], -1)
    nor /= np.linalg.norm(nor, axis=2, keepdims=True)
    rows, cols = slice(y - PAD, y + h + PAD), slice(x - PAD, x + w + PAD)
    maps['base'][rows, cols] = down(rgb)
    n = down(nor)
    maps['normal'][rows, cols] = n / np.linalg.norm(n, axis=2, keepdims=True) * 0.5 + 0.5
    maps['orm'][rows, cols] = down(np.stack([occ, rough, 0 * occ], -1))


def paint_body(maps, rect, spec, body):
    U, V = grid(rect)
    u = U * body.up
    th = np.stack([body.theta(float(u[0, j]), V[:, j]) for j in range(u.shape[1])], 1)
    lat, z = body.at(u, th)
    girth = np.interp(u[0], body.u, body.girth)
    c = dict(u=u, z=z, v=V, s=V * float(body.girth.max()), mid=(body.top(u) + body.bot(u)) / 2)
    rgb, height, rough = spec['paint'][0](c, spec)
    rgb = np.clip(rgb * (1 + 0.07 * noise(u, z, 38, 9))[..., None], 0, 1)
    occ = 1 - 0.18 * (1 - step(V, 0.0, 0.3))
    stamp(maps, rect, rgb, height, rough, occ, body.up / (rect[2] * SS), girth[None, :] / (rect[3] * SS))


def fin_point(fin, t, r):
    root, tip, _ = fin
    a, b = spline(root, t), spline(tip, t)
    return a + (b - a) * r[..., None]


def width(fin, r):
    return float(np.linalg.norm(np.diff(fin_point(fin, np.linspace(0, len(fin[0]) - 1, 40), np.full(40, r)), axis=0), axis=1).sum())


def paint_fin(maps, rect, name, fin, spec):
    U, V = grid(rect)
    p = fin_point(fin, U * (len(fin[0]) - 1), V)
    c = dict(t=U, r=V, u=p[..., 1], z=p[..., 2])
    rgb = np.clip(spec['paint'][1](c, name, spec) * (1 + 0.05 * noise(p[..., 1], p[..., 2], 45, 11))[..., None], 0, 1)
    ray = rays(c, spec['rays'][name])
    du = width(fin, 0.6) / (rect[2] * SS)
    dv = float(np.linalg.norm(fin[1] - fin[0], axis=1).mean()) / (rect[3] * SS)
    stamp(maps, rect, rgb, ray * 0.0022, 0.46 + 0 * U, 1 - 0.22 * (1 - step(V, 0.0, 0.3)), du, max(dv, 1e-5))


# ---------- meshes (made in (lateral, u, z), turned to (x, y, z) at the end) ----------

def uv_of(rect, U, V):
    return (float((rect[0] + U * rect[2]) / SIZE), float((rect[1] + V * rect[3]) / SIZE))


def mesh_fish(name, spec, body, fin_set, rects, lod):
    """(points (n,3), faces, uv per corner, number of body faces), head at +y."""
    verts, faces, corner = [], [], []

    def add(vs, fs, uvs, flip=False):
        n = len(verts)
        verts.extend(tuple(float(q) for q in p) for p in vs)
        for f, t in zip(fs, uvs):
            faces.append([n + i for i in (f[::-1] if flip else f)])
            corner.extend(t[::-1] if flip else t)

    stations = (0, .07, .22, .42, .65, .85, 1.0) if lod else (0, .018, .055, .11, .18, .27, .37, .48, .59, .69, .78, .86, .93, 1.0)
    half = 4 if lod else 8
    rect = rects[name, 'body']
    rings, uvs = [], []
    for f in stations:
        u = f * body.up
        ring, ruv = [], []
        for i in range(2 * half):  # belly (0) up the +lateral flank to the back (half), down the other
            vv = (i if i <= half else 2 * half - i) / half
            lat, z = body.at(u, body.theta(u, vv))
            ring.append((lat if i <= half else -lat, u, z))
            ruv.append(uv_of(rect, u / body.up, vv))
        rings.append(ring)
        uvs.append(ruv)
    n = 2 * half
    pts = [rings[0][0]] + [p for r in rings[1:] for p in r]  # one snout vertex
    idx = lambda i, j: 0 if i == 0 else 1 + (i - 1) * n + j % n
    fs, fuv = [], []
    for i in range(len(stations) - 1):
        for j in range(n):
            j1 = (j + 1) % n
            q = [idx(i, j), idx(i, j1), idx(i + 1, j1), idx(i + 1, j)]
            t = [uvs[i][j], uvs[i][j1], uvs[i + 1][j1], uvs[i + 1][j]]
            if i == 0:
                q, t = q[1:], t[1:]
                q[0] = 0
            fs.append(q)
            fuv.append(t)
    add(pts, fs, fuv)
    skin = len(faces)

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
            m = len(t)
            fs = [[i, i + 1, m + i + 1, m + i] for i in range(m - 1)]
            fuv = []
            for i in range(m - 1):
                u0, u1 = t[i] / (count - 1), t[i + 1] / (count - 1)
                fuv.append([uv_of(rect, u0, 0), uv_of(rect, u1, 0), uv_of(rect, u1, 1), uv_of(rect, u0, 1)])
            add(vs, fs, fuv, flip=side < 0)

    if not lod:  # the eyes: low domes over the painted eye, so they catch light and stand out head-on
        eu, ez, er = spec['eye']
        rect = rects[name, 'body']
        dome = []
        for j in range(9):
            a = j * math.pi / 4
            r = er * 1.22 if j < 8 else 0.0
            u, z = eu + r * math.cos(a), ez + r * math.sin(a)
            top, bot = float(body.top(u)), float(body.bot(u))
            th = math.asin(max(-0.97, min(0.97, (2 * z - top - bot) / (top - bot))))
            lat = float(body.at(u, th)[0])
            dome.append(((lat + (0.0015 if j < 8 else er * 0.45), u, z), uv_of(rect, u / body.up, float(body.vof(u, th)))))
        for side in (1, -1):
            vs = [(side * p[0], p[1], p[2]) for p, _ in dome]
            fs = [[(j + 1) % 8, j, 8] for j in range(8)]
            add(vs, fs, [[dome[i][1] for i in f] for f in fs], flip=side < 0)

    v = np.array(verts)
    return np.stack([v[:, 0], 0.5 - v[:, 1], v[:, 2]], 1), faces, np.array(corner), skin


# node origins in the shipped file (glTF x, y up, z), only so the sheet can show the five apart
LAYOUT = dict(tang=(.32, 1.75, -1.2), parrot=(.32, 1.75, 0), sergeant=(.32, 1.75, 1.2), snapper=(-.32, .75, -.6), angel=(-.32, .75, .6))


@k.asset('reef-fish-kit', cls='kit', size=64, maps={'normal': 64, 'orm': 64})
def carrier():
    """Only the material slots of the fish (base, normal, ORM with occlusion, two-sided); the painted images replace its own."""
    n = k.noise(k.P * 9)
    return {'card': k.Part(k.box((.1, .1, .1)), mat=k.Mat(base=k.mix(k.hex('#2060c0'), k.hex('#c0a020'), n), rough=.4 + .2 * n, height=.002 * n,
                                                         ao=.8 + .2 * n, sided=True, name=ID))}


def fish():
    bodies = {f: Body(v) for f, v in FISH.items()}
    sets = {f: fins(v, bodies[f]) for f, v in FISH.items()}
    charts = {}
    for f in FISH:
        charts[f, 'body'] = (bodies[f].up, float(bodies[f].girth.max()))
        for name, fin in sets[f].items():
            charts[f, name] = (width(fin, 0.7), float(np.linalg.norm(fin[1] - fin[0], axis=1).mean()))
    dens, rects = pack(charts)
    fill = sum(w * h for _, _, w, h in rects.values()) / SIZE ** 2
    k.log(f'atlas {dens:.0f} texels/m, fill {fill:.0%}')
    maps = {m: np.zeros((SIZE, SIZE, 3), np.float32) + np.array(v, np.float32) for m, v in (('base', (0.2, 0.4, 0.7)), ('normal', (0.5, 0.5, 1)), ('orm', (1, 0.5, 0)))}
    for f, spec in FISH.items():
        paint_body(maps, rects[f, 'body'], spec, bodies[f])
        for name, fin in sets[f].items():
            paint_fin(maps, rects[f, name], name, fin, spec)
    c = maps['base']  # unsharp mask on the albedo: keeps scales and stripes readable once mip-mapped
    blur = sum(np.roll(c, d, a) for d in (1, -1) for a in (0, 1)) / 4
    maps['base'] = np.clip(c + (c - blur) * 0.3, 0, 1)
    images = {m: (np.clip(v[::-1], 0, 1) * 255 + 0.5).astype(np.uint8) for m, v in maps.items()}  # row 0 on top
    images['orm'] = k.resize(images['orm'], SIZE // 2, SIZE // 2)

    scene = k.load(f"{k.profile['out']}/{ID}-kit.glb")
    for node in list(scene.nodes):
        scene.remove(node)
    scene.materials[0].name = ID
    roles = {}
    for i in range(len(scene.images)):
        h = scene.image(i).astype(float)[..., :3].mean((0, 1))
        roles[i] = 'normal' if h[2] > 200 and abs(h[0] - 128) < 30 else 'orm' if h[2] < 30 else 'base'
    k.check(sorted(roles.values()) == ['base', 'normal', 'orm'], f'carrier images not told apart: {roles}')

    centre = {}
    for lod, sfx, cap, lo, hi in ((False, '', 500, 350, 600), (True, '-lod', 180, 90, 150)):
        for i, role in roles.items():
            x = images[role]
            scene.set_image(i, k.resize(x, x.shape[1] // 2, x.shape[0] // 2) if lod else x)
        out = scene.copy()
        for f, spec in sorted(FISH.items()):  # the shipped node order
            v, faces, uv, skin = mesh_fish(f, spec, bodies[f], sets[f], rects, lod)
            if not lod:
                centre[f] = (float(v[:, 2].min()) + float(v[:, 2].max())) / 2
            v[:, 2] -= centre[f]
            quads = np.array([q + [-1] * (4 - len(q)) for q in faces])
            m = k.mesh(v, quads, uv=uv).smooth_shaded(180)
            # the skin comes first and must face away from the spine
            p = v[quads[:skin]]
            normal = np.cross(p[:, 2] - p[:, 0], p[:, 1] - p[:, 0])
            k.check(float((normal[:, 0] * p[:, :3, 0].mean(1)).sum()) < 0, f'{f}: body normals point inward')
            m.mat = 0
            X, Y, Z = LAYOUT[f]
            out.add(f, m, at=(X, -Z, Y))
        path = f"{k.profile['out']}/{ID}{sfx}.glb"
        info = k.save(out, path, meshopt=True, webp=True, quantize='attrs', quality=90, cap_kb=cap)
        k.log(f'{ID}{sfx}: {info["tris"]} tris, {info["bytes"] / 1000:.0f} KB')
        # the game's contract, read back from the written file
        back = k.load(path)
        k.check(sorted(node.name for node in back.nodes) == sorted(FISH), 'node names')
        for node in back.nodes:
            a, b = node.mesh.bounds
            size, mid = [b[i] - a[i] for i in range(3)], [(a[i] + b[i]) / 2 for i in range(3)]
            tris = len(node.mesh.f)
            k.log(f'  {node.name}: {tris} tris, w {size[0]:.3f} len {size[1]:.4f} h {size[2]:.3f}, mid {[round(float(q), 3) for q in mid]}')
            k.check(lo <= tris <= hi and abs(size[1] - 1) < 2e-3 and abs(mid[0]) < 0.003 and abs(mid[2]) < (0.02 if lod else 0.003) and abs(mid[1]) < 0.003,
                    f'{node.name}{sfx} breaks the contract: {tris} tris, size {size}, centre {mid}')


# ---------- whale fall ----------

SPINE = [(0, -3.85, 0.85), (0, -3.35, 1.75), (0, -2.6, 2.55), (0, -1.0, 2.8), (0, 1.0, 2.85), (0, 2.5, 2.6), (0, 3.4, 1.75), (0, 4.15, 0.65), (0.2, 5.0, 0.24), (0.55, 6.0, 0.2), (0.4, 7.0, 0.14)]
RIB_H = 2.8


def bone_tube(path, rad, m, seed, flat=1.0, lo_seg=8, lo_steps=10, res=0.02, hi_seg=24):
    p = s.tube(path, rad, m, seed, lo_seg=lo_seg, lo_steps=lo_steps, hi_seg=hi_seg, bumps=0.008, freq=9, res=res, chart=1.4)
    return p.warp(lambda v: v * (1, flat, 1)) if flat != 1 else p


def solid(geos, voxel, m, tris, bumps=0.007, seed=1, groove=None):
    g = s.fuse(geos, voxel, m)
    g.push(bumps * s.fbm(g.v * 11, seed, 3))
    if groove:
        g.push(-groove(g.v))
    return Piece([g], [s.lowpoly(g, tris)])


def age(p, seed):
    """Pores, pits and long cracks in the high, marked in `cav` so the dirt pigment sits in them."""
    for g in p.hi:
        v = g.v
        pore = s.smooth(s.noise(v * 24 + seed, seed), 0.42, 0.64)
        crack = (1 - s.smooth(np.abs(s.noise(v * (8, 2.6, 8) + seed, seed + 1)), 0.012, 0.045)) * s.smooth(s.noise(v * 1.9, seed + 2), 0.0, 0.25)
        g.cav = np.clip(np.maximum(pore * 0.55, crack * 0.85), 0, 1)
        g.push(0.006 * s.fbm(v * 9 + seed, seed, 3) - 0.008 * pore - 0.006 * crack)
    return p


def film(size, m, seed):
    """A bacterial mat: ragged outline, knobbly skin, glow in patches."""
    p = s.drift(size, m, seed, lo=(15, 2), lumps=0.15, power=4.0)

    def ragged(v):
        th = np.arctan2(v[:, 1], v[:, 0])
        r = 1 + 0.3 * s.noise(np.stack([np.cos(th) * 2.3, np.sin(th) * 2.3, th * 0 + seed], 1), seed)
        return v * np.stack([r, r, r * 0 + 1], 1)
    p = p.warp(ragged)
    for g in p.hi:
        g.cav = s.smooth(s.noise(g.v * 8 + seed, seed + 1), -0.22, 0.12)
        g.push(0.004 * s.smooth(s.noise(g.v * 19, seed + 2), 0.05, 0.45))
    return p


@k.asset('whale-fall-kit', cls='kit', maps={'normal': 1024, 'orm': 512, 'emissive': 512})  # a soft glow needs no more
def whale_modules():
    bone = mat('bone', algae=0.26, sand=0.2, pink=0.12, pigment='#96703c', tint='#f4d8a4')
    old = mat('bone', algae=0.42, sand=0.25, pigment='#76582e', tint='#dcbc84')
    # strength 1: the shipped file glows at 1 (Blender's export clamped the original's 1.8 and 1.4); more would brighten it in the game
    mat_a = mat('pearl', sand=0.4, pigment='#0e8a70', glow=('#48ffbc', 1.0), glow_from='cav', tint='#6aa890')
    mat_b = mat('pearl', sand=0.4, pigment='#b8640c', glow=('#ffae28', 1.0), glow_from='cav', tint='#c89850')
    tube_m = mat('barnacle', tint='#f2d4b4')
    plume = mat('coral_red', glow=('#ff4a10', 0.45))
    m = {}

    def blade(path, rad, sx, sz, n=28):
        return s.sweep(s.curve(path, 60), s.ring(n) * (sx, sz), bone, np.interp(np.linspace(0, 1, 60), np.linspace(0, 1, len(rad)), rad), up=(0, 0, 1))
    skull = [blade([(0, -6.95, 0.22), (0, -6.0, 0.40), (0, -5.0, 0.62), (0, -4.35, 0.70)], [0.10, 0.34, 0.58, 0.74], 1.0, 0.34),
             blade([(0, -4.75, 0.66), (0, -4.3, 0.80), (0, -3.85, 0.80), (0, -3.6, 0.72)], [0.55, 0.80, 0.66, 0.30], 1.0, 0.68),
             blade([(0, -6.6, 0.36), (0, -5.4, 0.68), (0, -4.5, 1.08), (0, -4.0, 1.22)], [0.05, 0.11, 0.17, 0.12], 1.0, 0.9, 16)]
    for side in (-1, 1):
        skull += bone_tube([(side * 0.45, -4.5, 0.85), (side * 1.02, -4.4, 0.82), (side * 1.25, -4.1, 0.55), (side * 0.95, -3.8, 0.45)], [0.2, 0.15, 0.13, 0.16], bone, 2).hi
        skull += bone_tube([(side * 0.3, -4.9, 0.75), (side * 0.2, -6.2, 0.42), (side * 0.08, -6.9, 0.24)], [0.11, 0.07, 0.035], bone, 3).hi
        skull += bone_tube([(side * 0.22, -3.7, 0.55), (side * 0.3, -3.5, 0.55)], [0.17, 0.14], bone, 4).hi
    seam = lambda v: (0.035 * np.exp(-(v[:, 0] / 0.035) ** 2) + 0.02 * np.exp(-((np.abs(v[:, 0]) - 0.42 - 0.04 * np.sin(v[:, 1] * 11)) / 0.022) ** 2)
                      + 0.10 * np.exp(-((np.abs(v[:, 0]) - 0.24) / 0.11) ** 2 - ((v[:, 1] + 4.62) / 0.16) ** 2)) * (v[:, 2] > 0.55)
    m['skull'] = age(solid(skull, 0.024, bone, 1500, groove=seam), 1).dens(0.85)
    m['jaw'] = bone_tube([(0.95, -3.7, 0.48), (1.48, -4.45, 0.62), (1.55, -5.4, 0.66), (1.05, -6.4, 0.45), (0.14, -7.05, 0.17)], [0.17, 0.19, 0.17, 0.125, 0.07], bone, 5, lo_steps=16, res=0.022)
    age(m['jaw'], 2)

    cent = s.lathe([(0, -0.17), (0.17, -0.19), (0.235, -0.16), (0.185, -0.07), (0.18, 0.07), (0.235, 0.16), (0.17, 0.19), (0, 0.17)], bone, 6, hi_seg=48, lo_seg=8, soften=1, res=0.015)
    v = cent.at(rx=90).hi
    v += bone_tube([(0, 0, 0.1), (0, 0.04, 0.42), (0, 0.17, 0.72)], [0.12, 0.085, 0.07], bone, 7, flat=1.5).hi
    for side in (-1, 1):
        wing = bone_tube([(side * 0.1, 0, 0), (side * 0.34, 0.01, 0.0), (side * 0.56, 0.05, 0.03)], [0.10, 0.07, 0.065], bone, 8).hi
        for g in wing:
            g.v[:, 2] *= 0.6
        v += wing
    m['vert'] = age(solid(v, 0.017, bone, 196, 0.006, 6), 3)
    # a rib from the backbone (z = 0) out and down into the sand
    rib = [(0.14, 0, 0.0), (0.85, 0, 0.2), (1.7, 0, -0.08), (2.22, 0, -0.85), (2.38, 0, -1.8), (2.2, 0, -3.0)]
    m['rib'] = bone_tube(rib, [0.14, 0.12, 0.105, 0.095, 0.09, 0.07], bone, 9, flat=1.35, lo_seg=7, lo_steps=16)
    snap = bone_tube([(0.14, 0, 0.0), (0.85, 0, 0.2), (1.62, 0, -0.04), (1.98, 0, -0.45)], [0.14, 0.12, 0.10, 0.045], old, 10, flat=1.35, lo_seg=7, lo_steps=7)
    m['stub'] = age(snap, 5)
    age(m['rib'], 4)
    m['knob'] = solid(bone_tube([(-0.24, 0, 0), (-0.12, 0, 0), (0.12, 0, 0), (0.24, 0, 0)], [0.115, 0.07, 0.065, 0.10], old, 11, res=0.015).hi, 0.016, old, 70)
    scap = s.block((1.25, 0.11, 1.0), old, 12, r=0.05, wear=0.016, chips=0.03, res=0.02, cuts=(5, 1, 4))
    m['scap'] = age(scap, 6).warp(lambda p: np.stack([p[:, 0] * (0.3 + 0.7 * np.clip(p[:, 2] + 0.5, 0, 1)), p[:, 1] + 0.10 * p[:, 0] ** 2, p[:, 2] - 0.14 * p[:, 0] ** 2], 1))
    m['mat'] = film((1.35, 1.0, 0.05), mat_a, 13)
    m['mat2'] = film((1.0, 0.8, 0.045), mat_b, 14)
    U = np.random.default_rng(5).uniform
    worms = Piece()
    for i in range(4):
        a, d = i * 2.09 + U(-0.4, 0.4), U(0.11, 0.24) if i else 0
        H = U(0.24, 0.55) if i else 0.62
        p0 = np.array((math.cos(a) * d, math.sin(a) * d, -0.1))  # feet well under the sand
        lean = np.array((math.cos(a), math.sin(a), 0)) * U(0.04, 0.16)
        top = p0 + lean + (0, 0, H)
        worms += s.tube([p0, p0 + lean * 0.25 + (0, 0, H * 0.55), top], [0.046, 0.035, 0.042], tube_m, 20 + i, lo_seg=8, lo_steps=3, hi_seg=16, res=0.02)
        for j in range(9):  # feathery crown: thin curling filaments, three upright inside six that droop
            inner = j % 3 == 0
            b = j * 0.698 + U(-0.2, 0.2)
            out_ = np.array((math.cos(b), math.sin(b), 0))
            r_, z_ = (U(0.05, 0.08), U(0.17, 0.23)) if inner else (U(0.15, 0.2), U(0.02, 0.09))
            h_ = 0.13 if inner else 0.16  # the arch of the filament: the outer ones rise past it and hang
            worms += s.tube([top - (0, 0, 0.02), top + out_ * r_ * 0.2 + (0, 0, h_ * 0.7), top + out_ * r_ * 0.6 + (0, 0, h_), top + out_ * r_ + (0, 0, z_)],
                            [0.015, 0.012, 0.009, 0.005], plume, 40 + i * 9 + j, lo_seg=3, lo_steps=3, hi_seg=10, res=0.008)
    m['worms'] = worms
    rock = s.block((0.36, 0.3, 0.2), mat('limestone', algae=0.3, pink=0.2, tint='#d8c6a2'), 15, r=0.084, wear=0.05, chips=0.01, res=0.02)
    m['rock'] = Piece(rock.hi, [s.lowpoly(rock.hi[0], 56)])
    m['sand'] = s.drift((2.6, 1.6, 0.30), mat('sand', tint='#d8bc92'), 16, lo=(14, 4), lumps=0.4, power=1.25).dens(0.45)
    return s.kit(m)


def whale_puts():
    rng = np.random.default_rng(5)
    rng.random(122)  # one stream as in the original: the worm module takes the first 122 draws, the placing follows
    U = rng.uniform
    out = []
    sp = s.curve(SPINE, 400)
    arc = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(sp, axis=0), axis=1))])
    at = 0.12
    while at < float(arc[-1]):
        i = min(int(np.searchsorted(arc, at)), len(sp) - 2)
        d = sp[i + 1] - sp[i]
        x, y, z = (float(q) for q in sp[i])
        f = float(np.interp(y, [-3.8, -2.5, 2.5, 4.2, 7.0], [0.92, 1.08, 1.05, 0.9, 0.55]))
        out.append(put('vert', x, y, z, rx=math.degrees(math.atan2(d[2], d[1])) + U(-4, 4), rz=-math.degrees(math.atan2(d[0], d[1])), ry=U(-6, 6) + (55 if y > 5.2 else 0), s=f))
        at += 0.43 * f
    spine_z = lambda y: float(np.interp(y, sp[:, 1], sp[:, 2]))
    # the tunnel of ribs; a gap at y = 0 on the right, where the chest sits at x 1.8
    for y, w in ((-2.75, 0.94), (-2.0, 1.05), (-1.25, 1.12), (-0.58, 1.15), (0.66, 1.15), (1.38, 1.10), (2.08, 1.02), (2.75, 0.92), (3.35, 0.78)):
        for side in (-1, 1):
            h = spine_z(y)
            broke = (side == -1 and y == 1.38) or (side == 1 and y == 3.35)
            f = h / RIB_H
            out.append(put('stub' if broke else 'rib', 0, y + U(-.04, .04), h, mirror=side < 0, rz=side * U(-3, 7), rx=U(-6, 6), bend=lambda v, f=f, w=w * U(.95, 1.07): v * (w, 1, max(f, 0.55))))
    out += [put('rib', 1.0, 5.0, 0.07, rx=92, rz=-25, s=0.85), put('stub', -3.4, 1.7, 0.08, rx=88, rz=195), put('stub', 2.7, 3.4, 0.08, rx=93, rz=40, s=0.85)]
    out += [put('skull', 0, 0, -0.14), put('jaw', 0, 0, -0.04), put('jaw', 0, 0, -0.1, mirror=True, bend=lambda v: v * (1.05, 1, 0.9))]
    # shoulder blades and the long humpback flippers
    out += [put('scap', -2.75, -2.55, 0.30, rx=-24, ry=12, rz=-62), put('scap', 2.95, -2.7, 0.14, rx=-68, ry=-8, rz=48, mirror=True)]
    for side in (-1, 1):
        for x, y, a, f in ((2.75, -3.05, -25, 1.25), (3.2, -3.35, -38, 1.1), (3.2, -3.0, -18, 1.1), (3.6, -3.7, -48, 0.95), (3.65, -3.2, -26, 0.95), (3.95, -4.1, -55, 0.85), (4.05, -3.45, -34, 0.85),
                           (4.25, -4.5, -62, 0.8), (4.4, -3.75, -42, 0.8)):
            out.append(put('knob', side * x, y, 0.045 * f, rz=side * a + (180 if side < 0 else 0) + U(-6, 6), s=f, lod=f > 0.9))
    # sand: long drifts over the rib feet, heaps at skull and tail
    for x, y, rz, sx, sy, sz in ((-2.35, -1.45, 92, 1.25, .95, 1.9), (-2.3, 1.55, 88, 1.25, 1.0, 1.7), (2.5, -1.95, 90, 1.1, .9, 1.6), (2.6, 1.95, 94, 1.15, .95, 1.8), (0.0, -4.15, 8, 1.25, 1.25, 1.7), (-1.15, -5.7, 60, 1.0, 1.0, 1.4),
                                 (1.0, -6.3, -50, .8, .9, 1.1), (0.3, 4.6, 80, 1.2, 1.0, 1.4), (0.5, 6.3, 100, 1.0, .9, 1.0), (-0.3, 0.9, 80, 1.25, 1.0, .8)):
        out.append(put('sand', x, y, -0.05, rz=rz, s=(sx, sy, sz)))
    for x, y, z, f in ((-1.5, -2.4, 0, 1.25), (-1.9, 0.3, 0, 1.0), (1.0, 2.4, 0, 1.2), (-0.8, 3.0, 0, .9), (0.55, -3.0, 0, 1.0), (-2.6, -0.9, .12, .8), (2.75, 1.0, .1, .9), (-0.9, -6.3, .08, .8), (1.2, 4.3, .08, 1.0),
                       (-0.6, 5.7, .03, .9)):
        out.append(put('mat', x, y, z - 0.01, rz=U(0, 360), s=f))
    for x, y, z, f in ((-0.6, -1.0, 0, 1.0), (0.8, 1.1, 0, .9), (0.2, -4.35, 1.04, .8), (-0.45, -5.3, .55, .7), (2.0, -3.6, 0, .9), (-2.1, 2.5, 0, 1.0), (1.55, -1.5, 0, .8)):
        out.append(put('mat2', x, y, z - 0.01, rz=U(0, 360), s=f))
    for x, y, z, f in ((-2.55, -1.7, .08, 1.15), (-2.65, -1.25, .05, .85), (2.62, 1.55, .08, 1.1), (-2.5, 2.3, .05, 1.0), (2.7, -1.6, .05, .9), (-0.85, -3.4, .1, 1.0), (0.95, -5.0, .05, .85), (1.5, 3.1, 0, 1.0),
                       (-1.3, 4.4, 0, 1.2)):
        out.append(put('worms', x, y, z, rz=U(0, 360), s=f * 1.2, lod=f >= 1.0))
    for x, y in ((-3.0, 0.2), (-2.9, 3.2), (3.1, 2.7), (1.6, -6.3), (-1.9, -5.4), (-0.2, 6.6), (3.0, -0.9), (-1.2, -1.6), (0.9, 0.9), (1.8, 5.7)):
        out.append(put('rock', x, y, U(.01, .06), rz=U(0, 360), rx=U(-20, 20), s=U(.8, 1.25), lod=False))
    return out


if __file__ == 'eval':  # 'kiln run' only bakes
    fish()
    # the skull gets more of the LOD's triangles than its share: with fewer, a sliver across the rostrum samples the red plumes
    s.assemble('whale-fall', whale_puts(), tris=20000, lod=5000, cap_kb=1200, lod_kb=400, lods={'skull': 600})
