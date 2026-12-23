"""coral-kit: eight living corals on one atlas, one node each, origin at its foot.
bubble-vent: the chimneys of lib/corals_vent.py."""
import math

import numpy as np
import kiln as k
import sea as s
import corals_vent

TAU = 2 * math.pi

# deep (base, grooves) -> body -> tip. Warm and saturated: blue water eats red first.
COLOURS = {
    'k_stag': ('#b0234a', '#ff6458', '#7ff7e2'),
    'k_elk': ('#d2993c', '#fcd27e', '#fffdf2'),
    'k_brain': ('#3d6a1e', '#e8bc14', '#fff650'),
    'k_fan': ('#4b168c', '#a238e6', '#ff86d6'),
    'k_tube': ('#40188a', '#8a46ea', '#48f5e4'),
    'k_table': ('#54207e', '#b84ccc', '#4cf5da'),
    'k_pillar': ('#a84a10', '#f29a14', '#ffe858'),
    'k_sponge': ('#86142a', '#f2442e', '#ffac62'),
}
# dark mottle over the colour: (colour, cycles per metre, how much). Soft noise: cell dots this small bake as square pixels
FLECKS = {'k_sponge': ('#4c140c', 22, 0.75), 'k_fan': ('#3a0c5c', 30, 0.9), 'k_elk': ('#c08f34', 20, 0.6), 'k_pillar': ('#8a4408', 19, 0.7)}


def coral(net, name):
    d = s._coral(net, *COLOURS[name])
    if name in FLECKS:
        colour, freq, much = FLECKS[name]
        d['base'] = net.mix(d['base'], colour, net.ss(net.fbm(freq, 3, 0.6), 0.54, 0.7, 0, much))
    if name == 'k_sponge':  # and broader, soft bruises
        d['base'] = net.mix(d['base'], '#5a2010', net.ss(net.fbm(13, 4, 0.65), 0.58, 0.7, 0, 0.6))
    return d


def sand(net):
    grain = net.cells(38)
    c = net.ramp(net.fbm(9, 4, 0.6), (0.35, '#cbaa72'), (0.65, '#e9d09c'))
    c = net.mix(c, '#a98a5c', net.ss(net.cells(55), 0.35, 0.12, 0, 0.55))
    c = net.mix(c, '#fff4d6', net.ss(grain, 0.3, 0.08, 0, 0.5))
    return dict(base=c, rough=0.92, metal=0.0, h=net.ss(grain, 0.55, 0.1), bump=0.006, worn='#f8eac2', edge=0.008, wornrough=0.9)


s.KINDS.update({n: lambda net, n=n: coral(net, n) for n in COLOURS})
s.KINDS['k_sand'] = sand


CUT = False  # building the fan


def mat(kind, **kw):
    # two-sided: cups and fronds are seen from inside. The game draws a node with its first material only, so a node
    # is all cut-out or all opaque; only the fan is cut: elsewhere a missed ray opens a dark slit along a rim
    return s.mat(kind, sided=True, cut=CUT, **kw)


def tint(piece, fn):
    """Set the colour ramp position (0 deep .. 1 tip) from the vertex positions."""
    for g in piece.hi + piece.lo:
        g.tip = np.clip(fn(g.v), 0, 1)
    return piece


def knobs(piece, amp, freq, seed):
    for g in piece.hi:
        g.push(amp * s.smooth(s.noise(g.v * freq, seed), 0.0, 0.5))
    return piece


def pushed(piece, fn):
    """Relief for the bake only. A low mesh that samples it strays past the cage and the missed faces ship as alpha holes."""
    for g in piece.hi:
        g.push(fn(g.v, np.arctan2(g.v[:, 1], g.v[:, 0])))
    return piece


def limb(ctl, rad, t0, t1, m, seed, lo_seg=5, lo_steps=4, hi_seg=14, knob=0.008, freq=38, res=0.012):
    lo_seg, lo_steps = far(lo_seg, max(3, lo_seg * 3 // 5)), far(lo_steps, (lo_steps + 1) // 2)
    p = s.tube(ctl, rad, m, seed, lo_seg=lo_seg, lo_steps=lo_steps, hi_seg=hi_seg, res=res)
    for g, n in [(g, hi_seg) for g in p.hi] + [(g, lo_seg) for g in p.lo]:
        g.tip = t0 + (t1 - t0) * np.repeat(np.linspace(0, 1, len(g.v) // n), n)
    return knobs(p, knob, freq, seed)


FAR = False  # building the LOD: fewer sides and rings in the low meshes, the same high


def far(near, lod):
    return lod if FAR else near


def lathe(profile, m, seed, lo_seg, pick, **kw):
    """sea.lathe; the LOD takes lo_seg[1] sides through the profile points `pick`."""
    return s.lathe(profile, m, seed, lo_seg=far(*lo_seg), lo_profile=far(None, [profile[i] for i in pick]), **kw)


def unit(v):
    return v / max(np.linalg.norm(v), 1e-9)


def cone(piece, m):
    """A stub in the LOD: three sides to a point, from the foot ring of its three-sided low tube (one bake-only limb stays the high)."""
    g = piece.lo[0]
    v = np.r_[g.v[:3], g.v[-3:].mean(0)[None]]
    w = 0.046
    uv = np.tile([(0, 0), (w, 0), (w / 2, 2 * w), (0, 0)], (3, 1, 1)) + np.arange(3)[:, None, None] * (w, 0)
    return s.Piece(piece.hi, [s.Geo(v, [(0, 1, 3, -1), (1, 2, 3, -1), (2, 0, 3, -1)], m, uv=uv, tip=np.r_[g.tip[:3], 1.0])])


def foot(r, seed, stones=4, spread=(1, 1), core=True):
    """Rubble the colony grew on, with sand drifted against it: the same base under all eight."""
    rng = np.random.default_rng(seed + 500)
    rock = mat('coral_stone', algae=0.35, pink=0.3)
    R = r * 1.5

    def rim(v):
        a = np.arctan2(v[:, 1], v[:, 0])
        return 1 + 0.26 * s.noise(np.stack([np.cos(a) * 2.2, np.sin(a) * 2.2, v[:, 0] * 0 + seed], 1), seed)

    # ragged edge: the LOD keeps the even knots only, so the odd ones are notches inside them and both reach the same bounds
    R0, knot, jag = R, np.arange(30) * TAU / 30, np.random.default_rng(seed + 900)
    edge = 1.1 + 0.24 * s.noise(np.stack([np.cos(knot) * 2.2, np.sin(knot) * 2.2, knot * 0 + seed], 1), seed)
    edge[1::2] = (edge[::2] + np.r_[edge[2::2], edge[0]]) / 2 * jag.uniform(0.91, 0.98, 15)

    def rim(a):
        return np.interp(a % TAU, np.r_[knot, TAU], np.r_[edge, edge[0]])

    out = lathe([(R, 0), (R * 0.72, 0.018), (R * 0.4, 0.05), (0, 0.06)], mat('k_sand'), seed, (30, 15), (0, 1, 3), hi_seg=180, res=R / 8)
    out = out.warp(lambda v: v * np.stack([rim(np.arctan2(v[:, 1], v[:, 0])) * spread[0], rim(np.arctan2(v[:, 1], v[:, 0])) * spread[1], v[:, 0] * 0 + 1], 1)).dens(0.7)
    for i in range(6):  # pebbles lying on the sand
        a, q = i * TAU / 6 + jag.uniform(-0.4, 0.4), jag.uniform(0.022, 0.048)
        d = R0 * rim(a) * jag.uniform(0.62, 0.8)
        p = lathe([(q, 0), (q * 0.75, q * 0.55), (0, q * 0.75)], rock, seed + 40 + i, (5, 5), (0, 1, 2), hi_seg=20, res=q / 5,
                  disp=lambda th, sl, v: q * 0.2 * s.noise(v * (1.2 / q), seed + i))
        p = p.at(math.cos(a) * d * spread[0], math.sin(a) * d * spread[1], 0.012)
        out += p.hi_only() if FAR else p
    for i in range(stones):
        a, d = i * TAU / stones + rng.uniform(-0.5, 0.5), r * rng.uniform(0.45, 0.85) * (i > 0)
        R = r * (0.75 if i == 0 else rng.uniform(0.25, 0.45))
        p = lathe([(R, 0), (R * 0.95, R * 0.28), (R * 0.66, R * 0.5), (0, R * 0.58)], rock, seed + i, (7, 5), (0, 2, 3), hi_seg=32, res=R / 9,
                  disp=lambda th, sl, v: R * 0.2 * s.fbm(v * (3.5 / R), seed + i, 3))
        p = p.at(math.cos(a) * d, math.sin(a) * d, -0.01, rz=rng.uniform(0, 360)).dens(0.6)
        if i or core:
            out += p if i < far(stones, 2) else p.hi_only()
        if i:
            out += s.barnacles(mat('barnacle'), seed + i, n=3, r=0.022, area=R * 0.5).at(math.cos(a) * d, math.sin(a) * d, R * 0.5).hi_only()
    return out


def staghorn(seed=3):
    rng, m = np.random.default_rng(seed), mat('k_stag')
    out = foot(0.3, seed)
    for i in range(9):
        a = i * TAU / 9 * 2 + rng.uniform(-0.3, 0.3)  # twice round, so the two tiers alternate
        el = math.radians(rng.uniform(62, 80) if i % 3 == 0 else rng.uniform(28, 52))
        L = rng.uniform(0.82, 1.02)
        p0 = np.array([math.cos(a) * 0.08, math.sin(a) * 0.08, 0.08])
        d = np.array([math.cos(a) * math.cos(el), math.sin(a) * math.cos(el), math.sin(el)])
        p2 = p0 + d * L + (0, 0, 0.16)
        p1 = p0 + d * L * 0.5 + rng.normal(size=3) * 0.05
        out += limb([p0, p1, p2 - d * 0.04, p2], [0.074, 0.056, 0.044, 0.022], 0.02, 1.0, m, seed + i, lo_steps=4)
        C = s.curve([p0, p1, p2 - d * 0.04, p2], 50)
        for j, u in enumerate((0.3, 0.48, 0.66, 0.8)):
            q = C[int(u * 49)]
            tan = unit(C[int(u * 49) + 1] - q)
            side = unit(np.cross(tan, (0, 0, 1))) * (1 if (i + j) % 2 else -1)
            e = unit(tan * 0.5 + side * rng.uniform(0.5, 0.9) + (0, 0, rng.uniform(0.35, 0.8)))
            ln = rng.uniform(0.18, 0.34) * (1.15 - u * 0.4)
            twig = limb([q, q + e * ln * 0.55, q + e * ln + (0, 0, ln * 0.2)], [0.044 * (1.2 - u * 0.4), 0.033, 0.016], u * 0.7, 1.0, m, seed + 20 + i * 5 + j, lo_steps=2, knob=0.007)
            out += cone(twig, m) if FAR else twig
    return out


def blade(ctl, w, th, u, m, seed, n=26, segs=20):
    """One flat piece of antler: rounded-slab rings, thicker at the two edges. w: half widths, u: 0 trunk .. 1 tip, per control point."""
    C = s.curve(ctl, n)
    t = np.linspace(0, 1, n)

    def at(v):
        return np.interp(t, np.linspace(0, 1, len(v)), v)

    W, U = at(w), at(u)
    T = np.gradient(C, axis=0)
    T /= np.linalg.norm(T, axis=1, keepdims=True)
    L = np.cross((0, 0, 1), T)
    L /= np.linalg.norm(L, axis=1, keepdims=True)
    N = np.cross(T, L)
    a = np.arange(segs) * TAU / segs
    ca, sa = np.cos(a), np.sin(a)
    H = np.minimum(th, W * 0.85)[:, None] * np.sign(sa) * np.abs(sa) ** 0.6 * (0.7 + 0.4 * ca ** 4)
    R = C[:, None] + L[:, None] * (W[:, None] * np.sign(ca) * np.abs(ca) ** 0.8)[..., None] + N[:, None] * H[..., None]
    g = s._loft(R, m)
    g.tip = np.clip(np.repeat(U ** 1.6, segs) * 0.9 + np.tile(np.abs(ca) ** 8, n) * 0.4 * np.repeat(s.smooth(U, 0.15, 0.6), segs), 0, 1)
    g.pid = s._pid(seed)
    return g


def elkhorn(seed=5):
    rng, m = np.random.default_rng(seed), mat('k_elk')
    out = foot(0.34, seed, core=not FAR)  # the far trunk would bake the dark cracks between itself and the middle stone
    out += limb([(0, 0, 0), (0.03, 0.02, 0.3), (0, 0, 0.55)], [0.22, 0.14, 0.15], 0.0, 0.3, m, seed, lo_seg=8, lo_steps=3, hi_seg=40, knob=0.016)

    geos = []

    def antler(p, e, w, ln, level, u0):
        """A blade that forks: two or three children start inside its end; the last level tapers to a flat point."""
        side = unit(np.cross(e, (0, 0, 1)))
        q = p + e * ln + (0, 0, ln * 0.08)
        u1 = u0 + (1 - u0) / (level + 1)
        if not level:
            geos.append(blade([p, p + e * ln * 0.36, q - e * ln * 0.25 + (0, 0, ln * 0.08)], [w, w * 0.9, 0.034], 0.03, [u0, (u0 + 1) / 2, 1.0], m, seed + len(geos)))
            return
        geos.append(blade([p, p + e * ln * 0.5, q], [w, w * 0.92, w * 1.12], 0.03 + 0.006 * level, [u0, (u0 + u1) / 2, u1], m, seed + len(geos)))
        for way in (-1, 1) if rng.random() < 0.6 or level < 2 else (-1.25, 0, 1.25):
            a = way * rng.uniform(0.38, 0.55)
            d = unit(e * math.cos(a) + side * math.sin(a) + (0, 0, rng.uniform(-0.05, 0.3)))
            antler(q + side * way * w * 0.5 - e * w * 0.35, d, w * 0.72, ln * rng.uniform(0.68, 0.9), level - 1, u1)

    for az, ln, up, z0 in ((10, 0.42, 0.55, 0.42), (82, 0.33, 1.25, 0.5), (158, 0.42, 0.3, 0.36), (232, 0.34, 1.0, 0.52), (305, 0.4, 0.5, 0.45)):
        a = math.radians(az)
        e = unit(np.array([math.cos(a), math.sin(a), up]))
        antler(np.array([math.cos(a) * 0.04, math.sin(a) * 0.04, z0]), e, 0.17, ln, 2, 0.35)
    g = s.fuse(geos, 0.011, m)
    g.pid = s._pid(seed)
    out += knobs(s.Piece([g], [s.lowpoly(g, far(1700, 520))]), 0.007, 34, seed)
    return out


def meander(piece, ridge, pitch, seed):
    """Re-groove a brain dome: contour lines of one octave of noise run on as loops; coral_brain's two break into blobs."""
    g = piece.hi[0]
    q = g.v + 0.35 * pitch * np.stack([s.noise(g.v * 1.1 / pitch / 3 + o, seed + o) for o in (3, 5, 8)], 1)
    g.cav = s.smooth(-np.sin(s.noise(q / pitch / 1.7, seed + 2) * 11), -0.2, 0.8)
    g.tip = 1 - g.cav
    g.push(-ridge * g.cav)
    return piece


def brain(seed=2):
    m = mat('k_brain')
    out = foot(0.52, seed, 5, (0.93, 0.91))
    for i, (size, at, lo) in enumerate((((1.2, 1.05, 0.71), (0, 0, 0.08), far((32, 12), (15, 6))), ((0.45, 0.45, 0.3), (0.55, -0.36, 0.04), far((14, 6), (8, 3))))):
        p = s.coral_brain(size, m, seed + i, ridge=0, pitch=0.085, lo=lo, hi=(300, 150) if i == 0 else (130, 64))
        out += meander(p, 0.03, far(0.085, 0.11), seed + i).at(*at)  # the LOD's texels cannot hold the fine maze
    return out


def fan(seed=4):
    global CUT
    CUT = True
    m = mat('k_fan', wear=0.35)  # worn edges are tip-pink, and a lace vein is all edge
    out = foot(0.3, seed)
    out += s.sea_fan(1.55, 1.68, m, seed, r=0.019, card=far((12, 16), (6, 8)), bend=0.11).at(0, 0, 0.12)
    second = s.sea_fan(0.95, 1.0, m, seed + 1, r=0.015, card=far((8, 10), (4, 5)), bend=0.08).at(0.3, -0.17, 0.08, ry=24, rz=-22)
    # its card's low corner dips under the bed, deeper in the LOD's big cells
    out += second.warp(lambda v: np.c_[v[:, :2], np.maximum(v[:, 2], -0.03)])
    CUT = False
    return out


def tubes(seed=6):
    m = mat('k_tube')
    out = foot(0.3, seed)
    # sea.sponge_tubes() meshes at 4 mm: half a million triangles for this one node
    rng = np.random.default_rng(seed)
    for i in range(7):
        H, R = 1.15 * (1 if i == 0 else rng.uniform(0.42, 0.86)), 0.095 * rng.uniform(0.85, 1.2)
        pr = [(R * 0.62, 0), (R * 0.82, H * 0.3), (R * 0.95, H * 0.72), (R * 1.16, H * 0.96), (R * 0.92, H), (R * 0.66, H * 0.94), (R * 0.56, H * 0.8), (R * 0.42, H * 0.55), (0, H * 0.5)]
        p = lathe(pr, m, seed + i, (10, 5), (0, 2, 3, 4, 5, 6, 8), hi_seg=40, res=0.006)
        pushed(p, lambda v, th: R * (0.09 * s.noise(v * 1.6 / R, seed + i) + 0.07 * np.sin(th * 8 + 3 * s.noise(v * 9, seed))) * s.smooth(H - v[:, 2], 0.07 * H, 0.2 * H))
        tint(p, lambda v: np.where((np.hypot(v[:, 0], v[:, 1]) < R * 0.7) & (v[:, 2] > H * 0.3), 0.04, 0.05 + 0.5 * v[:, 2] / H + 0.5 * s.smooth(v[:, 2] / H, 0.82, 0.97)))
        a, lean = i * 2.39996, rng.uniform(0.13, 0.36) if i else 0.04
        d = 0.15 * math.sqrt(i)
        out += p.warp(lambda v: v + np.stack([math.cos(a) * (d + v[:, 2] * lean + v[:, 2] ** 2 * 0.1), math.sin(a) * (d + v[:, 2] * lean), v[:, 2] * 0], 1)).at(0, 0, 0.04)
    return out


def table(seed=8):
    rng, m = np.random.default_rng(seed), mat('k_table')
    out = foot(0.36, seed)
    out += limb([(0, 0, 0), (0.05, 0, 0.3), (0.02, 0, 0.6)], [0.19, 0.11, 0.2], 0.0, 0.25, m, seed, lo_seg=8, lo_steps=3, hi_seg=40, knob=0.012)
    for n, (R, cx, cy, z) in enumerate(((0.82, 0.02, 0.0, 0.62), (0.4, 0.5, -0.35, 0.34))):
        def rim(v):
            # round the circle, not along the angle: the angle's jump at -x would fold the disc
            a = np.arctan2(v[:, 1], v[:, 0])
            return 1 + 0.2 * s.noise(np.stack([np.cos(a) * 3, np.sin(a) * 3, a * 0 + n], 1), seed)

        p = lathe([(0, -0.08), (R * 0.3, -0.05), (R * 0.75, 0.01), (R, 0.06), (R * 0.97, 0.11), (R * 0.6, 0.11), (0, 0.09)], m, seed + n, (30, 9), (0, 2, 3, 4, 6), hi_seg=90, res=0.016)
        tint(p, lambda v: 0.1 + 0.6 * s.smooth(np.hypot(v[:, 0], v[:, 1]) / R, 0.45, 1.0) * s.smooth(v[:, 2], 0.0, 0.08) + 0.18 * (v[:, 2] > 0.085))
        out += knobs(p, 0.012, 34, seed).warp(lambda v: v * np.stack([rim(v), rim(v), v[:, 0] * 0 + 1], 1)).at(cx, cy, z)
        count = 112 if n == 0 else 28
        for i in range(count):
            a, q = i * 2.39996, math.sqrt((i + 0.5) / count)
            d = np.array([math.cos(a), math.sin(a), 0])
            p0 = d * R * q * 0.98 + (cx, cy, z + 0.08)
            lean = d * q * q * 0.09
            h = rng.uniform(0.035, 0.125)
            stub = limb([p0, p0 + lean * 0.5 + (0, 0, h * 0.6), p0 + lean + (0, 0, h)], [0.046, 0.036, 0.018], 0.3 + 0.2 * q, 1.0, m, seed + i, lo_seg=4, lo_steps=1, hi_seg=12, knob=0.008, freq=55)
            if not FAR:
                out += stub
            elif i % 6 < 5:
                out += cone(stub, m)
    return out


def pillar(seed=9):
    rng, m = np.random.default_rng(seed), mat('k_pillar')
    out = foot(0.45, seed, 5, (0.8, 0.94))
    for i, (x, y, H, r) in enumerate(((0, 0.02, 2.15, 0.165), (0.29, -0.05, 1.62, 0.14), (-0.27, -0.1, 1.3, 0.135), (-0.14, 0.24, 1.78, 0.13), (0.14, -0.3, 0.8, 0.12), (-0.42, 0.14, 0.62, 0.11))):
        p = lathe([(r * 1.2, 0), (r * 0.92, H * 0.2), (r * 1.06, H * 0.45), (r * 0.9, H * 0.66), (r, H * 0.86), (r * 0.82, H - r * 0.55), (r * 0.45, H - r * 0.12), (0, H)], m, seed + i,
                  (12, 6), (0, 2, 3, 4, 5, 7), hi_seg=44, res=0.018)
        pushed(p, lambda v, th: 0.022 * s.fbm(v * 6.5, seed + i, 3) - 0.016 * np.abs(np.sin(th * 5 + 3 * s.noise(v * 4, seed))) + 0.014 * s.smooth(s.noise(v * 30, seed), 0.0, 0.5))
        tint(p, lambda v: 0.06 + 0.94 * np.clip(v[:, 2] / H, 0, 1) ** 1.4 + 0.24 * s.noise(v * 6.5, seed + i))
        ax, ay = x * 0.22 + rng.uniform(-0.03, 0.03), y * 0.22 + rng.uniform(-0.03, 0.03)
        out += p.warp(lambda v: v + np.stack([x + ax * v[:, 2] + 0.025 * np.sin(v[:, 2] * 4 + i), y + ay * v[:, 2], v[:, 2] * 0], 1))
    return out


def sponge(seed=11):
    m = mat('k_sponge')
    out = foot(0.42, seed, spread=(0.97, 0.83))
    for n, (H, R, x, y, seg) in enumerate(((0.95, 0.42, 0, 0, 36), (0.55, 0.2, 0.46, -0.2, 14), (0.4, 0.16, -0.4, -0.28, 14))):
        pr = [(R * 0.55, 0), (R * 0.82, H * 0.18), (R, H * 0.48), (R * 0.97, H * 0.76), (R * 0.84, H * 0.94), (R * 0.7, H), (R * 0.58, H * 0.92), (R * 0.46, H * 0.62), (R * 0.28, H * 0.42), (0, H * 0.38)]
        p = lathe(pr, m, seed + n, (seg, far(seg, 11 if n == 0 else 7)), (0, 1, 3, 4, 5, 6, 7, 9), hi_seg=110 if n == 0 else 56, res=0.015)
        # the relief dies out under the lip: where the high strays from the low there, the rim is cut to tatters
        pushed(p, lambda v, th: R * (0.05 * (np.abs(np.sin(th * 6 + 2.5 * s.noise(v * 3.5, seed))) - 0.6) - 0.045 * s.smooth(s.noise(v * 22, seed + n), 0.15, 0.5)) * s.smooth(H - v[:, 2], 0.01, 0.11 * H))
        tint(p, lambda v: np.where(np.hypot(v[:, 0], v[:, 1]) < R * 0.62, 0.05, 0.1 + 0.9 * (v[:, 2] / H) ** 2))
        out += p.at(x, y, 0.05, rx=y * 25, ry=x * 25)
    return out


# +y is away from the camera: the two rows stand apart on the sheet (the game reads each node in its own space)
MAKERS = {'brain': (brain, 1), 'elkhorn': (elkhorn, 1), 'fan': (fan, 1), 'pillar': (pillar, 1),
          'sponge': (sponge, -1), 'staghorn': (staghorn, -1), 'table': (table, -1), 'tubes': (tubes, -1)}


BAKE = dict(tris=16000, lod=[], samples=8)


def coral_kit(coarse):
    global FAR
    FAR = coarse
    nodes = {}
    for name, (make, side) in MAKERS.items():
        at = np.array((0, side * 1.1, 0))
        p = make().at(*at)
        # these two lose low faces to the hidden-face cull (under the table's knobs, at the sponge's rim): holes
        nodes[name] = k.Part(s._mesh(p.hi, at, False), low=s._mesh(p.lo, at, True), at=at, cull=False if name in ('sponge', 'table') else None)
    return nodes


@k.asset('coral-kit', size=1024, maps={'normal': 1024, 'orm': 512}, cap_kb=900, cage=0.045, **BAKE)
def full():
    return coral_kit(False)


# its own build, not lod=[n]: reducing the full low keeps the uv seams and tears the cups and pillars apart
@k.asset('coral-kit-lod', size=512, maps={'normal': 512, 'orm': 256}, cap_kb=300, cage=0.05, **BAKE)
def lod():
    return coral_kit(True)


# the game's vent; its parts live with the other coral-reef pieces in lib/corals_vent.py
# ground=None: the bake's floor blackens the buried sand rim, which then shows as dark shards
VENT = dict(lod=[], depth=0.035, quality=[86, 78, 70, 60, 52], ground=None)


@k.asset('bubble-vent', tris=1700, size=512, maps={'normal': 512, 'orm': 256}, cap_kb=150, cage=0.018, **VENT)
def bubble_vent():
    return corals_vent.vent()


@k.asset('bubble-vent-lod', tris=450, size=256, maps={'normal': 256, 'orm': 128}, cap_kb=80, cage=0.03, **VENT)
def bubble_vent_lod():
    return corals_vent.vent(True)
