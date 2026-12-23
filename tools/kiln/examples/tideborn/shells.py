"""Sea-floor shells and the conch stone.   kiln run shells.py:giant-clam --sheet
giant-clam, pearl-oyster: nodes 'base' and 'lid', front = glTF +Z, the lid's pivot on its hinge; the game swings it about a radian
(lid.rotation.x negative). conch-stone: one node 'base', the spirals glow.
The shells' -lod files are assets of their own with hand-placed low polys: one reduction over a whole node
eats the pearl, the pebbles and the thin valve walls."""
import math

import numpy as np
import kiln as k
import sea as s
from sea import Piece, fbm, mat, noise, smooth

TAU = 2 * math.pi


# ---------- materials of our own ----------

def shell_kind(outer, valley, lip, inner, inner_lip, bands, rough_in=0.24, blotch=None):
    """tip = growth distance 0..1 outside, 2 inside; cav = flute valley outside, lip closeness inside."""
    def kind(n):
        big, mid = n.fbm(6, 4), n.fbm(30, 4, 0.6)
        out = n.ramp(big, (0.34, outer[0]), (0.5, outer[1]), (0.68, outer[2]))
        band = k.sin(n.tip * 62.0 + mid * 5.0)
        out = n.mix(out, bands, n.ss(band, 0.25, 0.9, 0, 0.8))
        if blotch:
            out = n.mix(out, blotch, n.ss(n.fbm(19, 3, 0.6, 1.0), 0.5, 0.64, 0, 0.65))
        out = n.mix(out, lip, n.ss(n.tip + big * 0.3, 1.14, 1.3))
        out = n.mix(out, valley, n.cav * 0.92)
        inn = n.ramp(n.fbm(11, 3, 0.55, 1.2), (0.36, inner[0]), (0.5, inner[1]), (0.64, inner[2]))
        inn = n.mix(inn, inner_lip, n.ss(n.cav, 0.5, 0.95))
        inside = n.ss(n.tip, 1.4, 1.6)
        return dict(base=n.mix(out, inn, inside), rough=n.lerp(n.lerp(0.62, 0.85, mid), rough_in, inside), metal=0.0,
                    h=mid * (1.0 - inside * 0.85), bump=0.003, worn='#fff3dc', edge=0.01, wornrough=0.55, shade=0.6)
    return kind


def mantle_kind(n):  # cav = bright spot, tip = dark halo round it
    a, b = n.fbm(9, 4, 0.6, 0.8), n.fbm(4, 3)
    c = n.ramp(a, (0.34, '#0a249c'), (0.5, '#0d62f0'), (0.68, '#10b8ff'))
    c = n.mix(c, '#6a22c8', n.ss(b, 0.52, 0.66, 0, 0.75))
    c = n.mix(c, '#04103c', n.tip * 0.85)
    c = n.mix(c, '#8dfcff', n.ss(n.cav, 0.3, 0.6))
    return dict(base=c, rough=n.lerp(0.34, 0.55, a), metal=0.0, h=n.fbm(75, 3), bump=0.0022, worn='#62d4ff', edge=0.008, wornrough=0.4, shade=0.45)


s.KINDS['clam'] = shell_kind(('#7e5238', '#cd9e68', '#fbe6bc'), '#48281f', '#f26a32', ('#f4e3da', '#fff6ea', '#e6eef2'), '#ffb070', '#8a5236')
s.KINDS['oyster'] = shell_kind(('#6c4834', '#b4845a', '#e4bc84'), '#482a3a', '#f2bc52', ('#f7c9d8', '#fff4ee', '#bfeee6'), '#d8c0f0', '#66305a', 0.14, blotch='#80586a')
s.KINDS['mantle'] = mantle_kind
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


def skin(rows, m, first=None, last=None):
    """Hand-laid low poly: rings of n points each, joined in order, with an optional fan to a point at either end."""
    n = len(rows[0])
    v = list(np.concatenate(rows))
    f = [(i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j) for i in range(len(rows) - 1) for j in range(n)]
    if first is not None:
        f += [(len(v), (j + 1) % n, j, -1) for j in range(n)]
        v.append(first)
    if last is not None:
        at = (len(rows) - 1) * n
        f += [(at + j, at + (j + 1) % n, len(v), -1) for j in range(n)]
        v.append(last)
    return s.Geo(np.array(v), f, m)


def teeth_at(W, L, N, widest=0.3):
    """Outline angles of every rib crest and furrow as seen from the hinge, with long stretches filled in."""
    th = np.linspace(0, TAU, 4001)
    cuts = th[1:][np.diff(np.floor(flutes(*outline(th, W, L), L, N)[2] * N * 2 / math.pi)) != 0]
    out = [cuts[0]]
    for a in np.r_[cuts[1:], cuts[0] + TAU]:
        gap = a - out[-1]
        if gap > 0.08:
            k_ = math.ceil(gap / widest)
            out += list(out[-1] + gap * np.arange(1, k_ + 1) / k_)
    return np.array(out[:-1])


def valve(m, W, L, upper, zl, apex, floor, N=5.0, amp=0.13, fr=0.13, wall=0.05, scale_h=0.026, gap=0.034, rows=9.0, seed=0, tris=2000, zig=False,
          frill=0.0, teeth=0, ribz=0.0, lo=None):
    """One half of a shell. Lower: bowl from z=apex up to the lip at zl, inner floor at `floor`. Upper: the same seen from above.
    frill: the lip runs out into `teeth` points, this share of the width. ribz: metres the whole wall folds up over each rib and
    down between (the same way on both halves, so the lips mesh), in rows out from the hinge, so the silhouette is corrugated.
    lo = (angles, outer rings, inner rings) lays the low poly
    by hand (0 = centre, 1 = lip; outer rings listed towards the lip, inner ones away from it), else it is the high reduced to `tris`."""
    n_th, n_o, n_i = 256 if zig else 288, 96, 50
    th = np.arange(n_th) * TAU / n_th
    ri = 1 - wall / W

    def ring(th, a, inner):
        x, y = outline(th, W, L)
        f, e, _ = flutes(x, y, L, N)
        lipz = zl + amp * f * e + (gap if upper else 0)
        if zig:  # the teeth, and a gap that closes toward the hinge
            lipz = zigzag(x, y, L, N, zl, amp) + ((gap * e + 0.008) if upper else 0)
        A = a * math.pi / 2
        r = max(math.sin(A) ** (1.0 if inner else 0.82), 2e-3)
        q = r * (ri if inner else 1)
        back = 0.2 * L * (1 - r * r)  # the high point sits toward the hinge
        fa, ea, _ = flutes(x * q, y * q + back, L, N)  # ribs radiate from the hinge, not from the middle
        q = q * (1 + fr * fa * ea * min(1.0, r * 1.6) * (0.85 if inner else 1))
        point = (np.abs(2 * ((teeth * th / TAU) % 1) - 1) * 2 - 1) * frill * e * smooth(r, 0.55, 1.0) if teeth else 0.0
        q = q * (1 + point)
        z0 = floor if inner else apex
        z = z0 + (lipz - z0) * (1 - math.cos(A)) ** (1.0 if inner else 0.85) + point * W * 0.45
        if not inner:  # the ribs stand out of the bowl as well
            z = z + (1 if upper else -1) * fr * fa * ea * math.sin(A) * (math.cos(A) + 0.15) * abs(lipz - apex) * 0.6
        z = z + ribz * ea * (fa * math.sin(A) + np.interp(a, (0.2, 0.42, 0.6, 0.78, 1.0), (0, 0.5, -0.4, 0.6, 0)))
        return np.stack([x * q, y * q + back, z + 0 * th], 1)

    o = [ring(th, a, False) for a in np.linspace(0, 1, n_o)]
    i = [ring(th, a, True) for a in np.linspace(0, 1, n_i)]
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
    if lo is None:
        return Piece([g], [s.lowpoly(g, tris)])
    at, outer, inner = lo
    ends = [ring(at, 0.0, False).mean(0), ring(at, 0.0, True).mean(0)]
    out_, in_ = [ring(at, a, False) for a in outer], [ring(at, a, True) for a in inner]
    if upper:
        return Piece([g], [skin(in_[::-1] + out_[::-1], m, ends[1], ends[0])])
    return Piece([g], [skin(out_ + in_, m, *ends)])


def mantle(m, W, L, zl, N, amp, fr, wall, seed=4, lo=None):
    """lo = (angles, ring radii from 1 at the lip inwards) lays the low poly by hand."""
    def surface(th, q):
        x, y = outline(th, W, L)
        f, e, _ = flutes(x, y, L, N)
        lipz = zigzag(x, y, L, N, zl, amp)
        ri = (1 - wall / W) * (1 + 0.85 * fr * f * e * q ** 2) * 1.012
        ri = ri + (0.954 + 0.012 * np.sin(th * 26) - ri) * smooth(q, 0.84, 0.95)  # up over the lip (its rim still shows): a shut clam's blue band
        X, Y = x * q * ri, y * q * ri
        wob = noise(np.stack([X.ravel() * 6, Y.ravel() * 6, X.ravel() * 0], 1), seed).reshape(X.shape)
        frill = np.sin(th * 24 + 5 * wob + q * 9) * smooth(q, 0.5, 0.78) * smooth(1 - q, 0.0, 0.12)
        Z = zl * (1 - q ** 3) + lipz * q ** 3 - 0.042 + 0.10 * np.sin(math.pi * np.minimum(q, 0.96) ** 1.25) + 0.024 * frill + 0.012 * wob * (1 - q)
        Z = Z + e * np.exp(-((q - 0.95) / 0.055) ** 2) * (0.068 + 0.018 * np.sin(th * 26 + 5 * wob))
        sx = X - 0.028 * np.sin(Y * 22)
        Z = Z - 0.11 * np.exp(-(sx / 0.03) ** 2) * smooth(0.52 - np.abs(Y + 0.08), 0, 0.14) - 0.03 * np.exp(-(sx / 0.1) ** 2)
        d = np.hypot(X, Y - 0.24)
        Z = Z + 0.05 * np.exp(-((d - 0.048) / 0.022) ** 2) - 0.05 * np.exp(-(d / 0.028) ** 2)
        return np.stack([X, Y, Z], 2), d

    n_th, n_k = 320, 100
    th = np.arange(n_th) * TAU / n_th
    q = np.linspace(1, 0.004, n_k)[:, None]
    V, d = surface(th, q)
    g = s._loft(V, m, caps=False, arc=True)
    rng = np.random.default_rng(seed)
    a, r = rng.uniform(0, TAU, 170), np.sqrt(rng.uniform(0.05, 0.8, 170))
    a, r = np.concatenate([a, np.arange(46) * TAU / 46]), np.concatenate([r, np.full(46, 0.95)])  # the row of eyes by the rim
    cx, cy = outline(a, W, L)
    c = np.stack([cx * r * (1 - wall / W), cy * r * (1 - wall / W)], 1)
    rad = np.concatenate([rng.uniform(0.009, 0.026, 170), np.full(46, 0.014)])
    dist = np.min([np.hypot(g.v[:, 0] - p[0], g.v[:, 1] - p[1]) / w for p, w in zip(c, rad)], 0)
    for p in g.v[np.argmin(np.abs(q[:, 0] - 0.972)) * n_th + rng.integers(0, n_th, 90)]:  # spots on the outer frill, in 3D: it stands upright
        dist = np.minimum(dist, np.linalg.norm(g.v - p, axis=1) / 0.017)
    g.cav = 1 - smooth(dist, 0.6, 1.05)
    g.tip = smooth(dist, 0.8, 1.1) * (1 - smooth(dist, 1.45, 2.0))
    g.cav = np.maximum(g.cav, np.exp(-((d.ravel() - 0.048) / 0.013) ** 2) * 0.8)
    g.pid = s._pid(seed)
    if lo is None:
        return Piece([g], [s.lowpoly(g, 1400)])
    centre = surface(lo[0][:1], np.array([[0.004]]))[0][0, 0]
    return Piece([g], [skin(list(surface(lo[0], np.asarray(lo[1])[:, None])[0]), m, last=centre)])


def rock(sx, sy, sz, m, seed, tris=300, amp=0.3, lo=None):
    """Knobbly boulder, flat below z=0. lo = (points round, elevations) lays the low poly by hand, closed by a point on top."""
    def surface(around, el):
        th, el = np.meshgrid(np.arange(around) * TAU / around, el)
        d = np.stack([np.cos(el) * np.cos(th), np.cos(el) * np.sin(th), np.sin(el)], 2)
        flat = d.reshape(-1, 3)
        r = 1 + amp * fbm(flat * 1.9 + seed, seed, 4) + amp * 0.35 * noise(flat * 7, seed + 2)
        V = d * r.reshape(el.shape)[..., None] * (sx / 2, sy / 2, sz / 1.3)
        V[..., 2] += sz * 0.3
        return V

    g = s._loft(surface(140, np.linspace(-0.8, math.pi / 2 - 0.01, 90)), m, caps=False, arc=True)
    g.pid = s._pid(seed)
    if lo is None:
        return Piece([g], [s.lowpoly(g, tris)])
    return Piece([g], [skin(list(surface(lo[0], lo[1])), m, last=surface(1, [math.pi / 2])[0, 0])])


def ragged(amount, freq, seed, lift=0.0):
    """Warp for a drift: a tongued edge instead of a smooth oval, which reads as a plate."""
    def f(v):
        a = np.arctan2(v[:, 1], v[:, 0])
        q = 1 + amount * noise(np.stack([np.cos(a) * freq, np.sin(a) * freq, 0 * a + seed], 1), seed)
        return v * np.stack([q, q, 1 + 0 * q], 1) + (0, 0, lift)
    return f


def pebbles(n, rx, ry, m, seed, size=(0.02, 0.045), z=0.02, lo=None):
    rng, out = np.random.default_rng(seed), Piece()
    for i in range(n):
        a, q, w = rng.uniform(0, TAU), rng.uniform(0.82, 1.06), rng.uniform(*size)
        out += rock(w * 2, w * 1.6, w, m, seed + i, 24, 0.25, lo).at(math.cos(a) * rx * q, math.sin(a) * ry * q, z, rz=math.degrees(a))
    return out


def behind(lid, hinge):
    k.check(sum(b[1] for b in lid.bounds()) / 2 < hinge[1], 'the lid must lie in front of its hinge')


# ---------- assets ----------

def clam(lod):
    W, L, zl = 0.56, 0.69, 0.33
    shell = mat('clam', algae=0.42, pink=0.3, sand=0.2)
    deep = dict(N=8.0, amp=0.2, fr=0.13, scale_h=0.018, rows=7.0, wall=0.038, gap=0.09, zig=True)
    at = teeth_at(W, L, 8.0)
    laid = (at, (0.3, 0.55, 0.8, 1.0), (1.0, 0.6)) if lod else None
    lower = valve(shell, W, L, False, zl, -0.03, 0.13, seed=1, tris=2150, lo=laid, **deep)
    upper = valve(shell, W, L, True, zl, 0.62, 0.55, seed=2, tris=410 if lod else 2050, **deep)
    lid = upper + s.scatter(upper, lambda i: s.barnacles(mat('barnacle'), i, n=8, r=0.019), 7, 11,
                            lambda p, n: (n[:, 2] > 0.2) * (p[:, 1] > -0.1) + 1e-9, sink=0.004, gap=0.16).hi_only()
    base = lower + mantle(mat('mantle', wear=0.0, glow=('#2fd6ff', 0.55), glow_from='cav'), W, L, zl, 8.0, 0.2, 0.13, 0.038,
                          lo=(at, (1.0, 0.95, 0.87, 0.68, 0.45, 0.2)) if lod else None)
    base += s.scatter(lower, lambda i: s.barnacles(mat('barnacle'), i, n=6, r=0.014), 8, 12,
                      lambda p, n: (p[:, 2] < 0.24) * (p[:, 2] > 0.08) * (np.hypot(p[:, 0] / W, p[:, 1] / L) > 0.7) * (n[:, 2] < 0.4) + 1e-9, sink=0.004, gap=0.14).hi_only()
    # lifted 2 mm: under the bake's floor the rim bakes black
    base += s.drift((1.1, 1.36, 0.1), mat('sand', tint='#e6d2ac'), 5, lo=(18, 2) if lod else (30, 3), lumps=0.5, power=1.6).warp(ragged(0.3, 3.2, 5, 0.002))
    base += pebbles(7, 0.62, 0.74, mat('reefrock', algae=0.3, sand=0.35), 20, (0.025, 0.06), lo=(6, (-0.2, 0.5)) if lod else None)
    base += s.shell('scallop', 0.12, mat('shell'), 3).at(0.46, -0.55, 0.045, rz=35)
    # the warm accent: orange tube sponges and a red coral sprig against the hinge shoulders
    base += s.sponge_tubes(0.34, mat('sponge'), 6, n=4, r=0.038, lo_seg=5 if lod else 7).at(-0.56, 0.02, 0.02)
    base += s.coral_branch(0.27, mat('coral_red'), 7, levels=3, r=0.022, lo_tris=90 if lod else 170).at(0.55, 0.22, 0.03)
    hinge = (0, L - 0.015, zl + 0.012)
    behind(lid, hinge)
    return s.nodes(base=base, lid=(lid, hinge))


# ground under the lowest point: nothing is cut, so the skirt and the rubble keep their edge covered on a slope, and the floor still shades
@k.asset('giant-clam', tris=6000, lod=[], ground=-0.06, cage=0.026, depth=0.045, quality=[86, 78, 70, 60, 52])
def giant_clam():
    return clam(False)


@k.asset('giant-clam-lod', tris=1600, lod=[], ground=-0.06, cage=0.04, depth=0.07, size=512, maps={'normal': 512, 'orm': 256}, cap_kb=160,
         quality=[86, 78, 70, 60, 52])
def giant_clam_lod():
    return clam(True)


def oyster_pair(seed, teeth, lo, **more):
    """A small oyster, hinge at +y, lip at z=0.034: (lower, upper)."""
    W, L = 0.088, 0.096
    kw = dict(zl=0.034, N=7.0, amp=0.012, fr=0.07, wall=0.012, scale_h=0.0065, gap=0.012, rows=7.0, frill=0.07, teeth=teeth, lo=lo) | more
    shell = mat('oyster', algae=0.18, pink=0.2)
    return (valve(shell, W, L, False, apex=-0.004, floor=0.016, seed=seed, **kw),
            valve(shell, W, L, True, apex=0.088, floor=0.07, seed=seed + 1, **kw))


def oyster(lod):
    # the low polys are hand-laid on the frill's points: reduction rounds the outline into a dome
    def laid(n, outer, inner):
        return np.arange(n) * TAU / n, outer, inner

    base = rock(0.33, 0.37, 0.11, mat('reefrock', algae=0.28, pink=0.42, sand=0.45), 3, 450, 0.22,
                (12, (-0.8, -0.42, -0.02, 0.4, 0.9)) if lod else None)
    ribs = np.radians((11, 37, 64, 90, 116, 143, 169, 189, 209, 229, 250, 270, 290, 311, 331, 351))  # its rib crests and furrows, seen from the hinge
    low, up = oyster_pair(30, 9, (ribs, (0.75, 1.0), (1.0,)) if lod else (ribs, (0.42, 0.6, 0.78, 1.0), (1.0, 0.6)), zig=True, N=10.0, amp=0.008, ribz=0.009, fr=0.15, frill=0.0)
    place = dict(x=0.0, y=-0.062, z=0.092, rx=-11)
    base += low.at(**place)
    lid = up.at(**place)
    r = 0.022
    pearl = s.lathe([(0, -r), (r * 0.7, -r * 0.7), (r, 0), (r * 0.7, r * 0.7), (0, r)], mat('pearl', wear=0.0, glow=('#fff0e4', 0.12)),
                    hi_seg=40, lo_seg=6 if lod else 8, soften=1, res=0.002,
                    lo_profile=[(0, -r), (r * 0.9, -r * 0.5), (r * 0.9, r * 0.5), (0, r * 1.05)] if lod else None)
    base += pearl.at(0.004, -0.012, 0.038).at(**place)
    for seed, at, q in ((40, dict(x=-0.092, y=0.075, z=0.08, rx=-6, ry=-24, rz=-38), 0.82),
                        (50, dict(x=0.098, y=0.062, z=0.072, rx=10, ry=28, rz=52), 0.72)):
        a, b = oyster_pair(seed, 6, laid(7, (0.7, 1.0), ()) if lod else laid(12, (0.6, 1.0), (1.0,)))
        base += (a + b.at(z=-0.01)).at(s=q).at(**at)
    base += s.coral_branch(0.11, mat('coral_red'), 8, levels=3, r=0.009, lo_tris=45 if lod else 150).at(-0.012, 0.135, 0.07)
    if not lod:  # off a coarse low they bake as black blots
        base += s.scatter(base, lambda i: s.barnacles(mat('barnacle'), i, n=3, r=0.007, area=0.02), 4, 13, lambda p, n: (p[:, 2] > 0.01) * (p[:, 2] < 0.07) * (p[:, 1] < 0.02) * (np.abs(n[:, 2]) < 0.8) + 1e-9, sink=0.002, gap=0.08).hi_only()  # where the camera sees them
    # no sand skirt: its pale polygon read as a plate; loose rubble breaks the footprint instead
    base += pebbles(3 if lod else 6, 0.17, 0.19, mat('reefrock', algae=0.2, pink=0.3, sand=0.6), 61, (0.012, 0.022), 0.022, (4 if lod else 6, (-0.2, 0.5)))
    hinge = s.turn(rx=place['rx']) @ (0, 0.092, 0.040) + (place['x'], place['y'], place['z'])
    behind(lid, hinge)
    sunk = -0.022
    return s.nodes(base=base.at(z=sunk), lid=(lid.at(z=sunk), hinge + (0, 0, sunk)))


@k.asset('pearl-oyster', tris=1300, lod=[], ground=-0.035, size=512, maps={'normal': 512, 'orm': 256}, cap_kb=150, cage=0.011, depth=0.022, sharpen=0.3,
         quality=[86, 78, 70, 60, 52])
def pearl_oyster():
    return oyster(False)


@k.asset('pearl-oyster-lod', tris=520, lod=[], ground=-0.035, size=256, maps={'normal': 256, 'orm': 128}, cap_kb=80, cage=0.018, depth=0.04, sharpen=0.3,
         quality=[86, 78, 70, 60, 52])
def pearl_oyster_lod():
    return oyster(True)


# ---------- the conch stone ----------

def conch(m, rose, size):
    """Queen conch lying along x, spire to -x: stepped whorls, a crown of knobs, pink mouth to the front, lip winged up."""
    U = [0, 0.08, 0.1, 0.17, 0.19, 0.27, 0.29, 0.38, 0.48, 0.58, 0.72, 0.86, 0.94, 1.0]
    R = lambda u: np.interp(u, U, [0.004, 0.06, 0.045, 0.11, 0.09, 0.175, 0.15, 0.235, 0.265, 0.235, 0.16, 0.085, 0.052, 0.034])
    us = np.linspace(0, 1, 101)
    few = np.sort(U[:9] + [0.43, 0.53, 0.58, 0.65, 0.72, 0.79, 0.86, 0.93, 1.0])  # small faces round the belly
    front = lambda th: np.maximum(np.cos(th + math.pi / 2), 0)

    def knobs(th, a, v):
        u = v[:, 2] + 0.5
        d = sum(h * np.exp(-((u - c) / w) ** 2) * np.maximum(np.cos(th * 8 + c * 9), 0) ** 4 for c, h, w in ((0.48, 0.13, 0.045), (0.375, 0.07, 0.03), (0.27, 0.048, 0.022), (0.17, 0.03, 0.018)))
        return d * (1 - front(th)) ** 0.3
    body = s.lathe(np.c_[R(us), us - 0.5], m, 3, hi_seg=160, lo_seg=32, soften=0, disp=knobs, lo_profile=np.c_[R(few), few - 0.5])
    for g in body.hi:  # the mouth: a long pink oval on the front
        th, u = np.arctan2(g.v[:, 1], g.v[:, 0]), g.v[:, 2] + 0.5
        g.tip = smooth(front(th) * np.exp(-((u - 0.68) / 0.26) ** 4), 0.55, 0.92) * 1.25

    def lip(nu, nt):
        rings = []
        for u in np.linspace(0.4, 0.93, nu):
            q = max(math.sin(math.pi * (u - 0.4) / 0.53), 0.0) ** 0.55
            t = np.linspace(0, 1, nt)
            th = math.radians(-156) - t * 0.4 * q
            r = R(u) * (0.9 - 0.25 * np.maximum(1 - 4 * t, 0)) + 0.27 * q * t * (1 + 0.09 * np.cos(u * 40) * t)
            th2 = th + 0.25 * q * smooth(t, 0.6, 1.0)  # the rim rolls forward
            d = 0.024 / r  # thickness goes across the blade: closer than the cage bakes black
            ring = [np.stack([np.cos(a) * r, np.sin(a) * r, np.full(nt, u - 0.5)], 1) for a in (th2 - d, th2 + d)]
            rings.append(np.concatenate([ring[0], ring[1][::-1]]))
        return s._loft(np.array(rings), rose)
    p = body + Piece([lip(40, 30)], [lip(10, 6)])
    for g in p.hi + p.lo:
        g.loc = g.loc * size * 0.18 + 0.012 * noise(g.v * 9, 2)[:, None]  # a few wandering bands, not corrugation
    return p.at(ry=90, s=size)


def spiral(x, z, cx, cz, R, pitch, w, turn=1):
    """Our own wound line: an Archimedean groove with a round eye."""
    r, th = np.hypot(x - cx, z - cz), np.arctan2(z - cz, (x - cx) * turn)
    d = np.abs(((r / pitch - th / TAU) % 1) - 0.5) * pitch
    return np.maximum(smooth(w - d, 0, w * 0.55) * smooth(R - r, 0, 0.012), smooth(w * 1.4 - r, 0, w * 0.6))


@k.asset('conch-stone', tris=3500, lod=[1000])
def conch_stone():
    warm = '#ffdca8'
    face = mat('limestone', sand=0.25, algae=0.32, pink=0.2, tint=warm, pigment='#c4741f', glow=('#ffa526', 1.7), glow_from='cav')
    foot = mat('limestone', sand=0.45, algae=0.3, pink=0.3, tint=warm)
    W, T, H, z0 = 0.66, 0.23, 1.30, 0.11
    st = s.block((W, T, H), face, 1, r=0.05, wear=0.012, chips=0.028, res=0.0052, cuts=(5, 2, 13))
    g = st.hi[0]
    x, y, z = g.v.T.copy()
    front, back = smooth(-y, T / 2 - 0.045, T / 2 - 0.02), smooth(y, T / 2 - 0.045, T / 2 - 0.02)
    lat = lambda a, b: np.maximum(*[smooth(0.009 - np.abs(((a * q + b) % 0.11) - 0.055), 0, 0.005) for q in (-1, 1)])
    box = lambda x0, z1, z2: (np.abs(x) < x0) & (z > z1) & (z < z2)
    glow = spiral(x, z, 0, 0.23, 0.228, 0.078, 0.019)
    trim = np.maximum.reduce([s.rays(0.245, 0.292, 26, (0, 0.23))(x, z), s.lines(-0.09, -0.27, w=0.01)(x, z) * (np.abs(x) < 0.27),
                              s.waves(0.165, 0.11, -0.18)(x, z) * box(0.25, -0.25, -0.11), lat(x, z) * box(0.23, -0.54, -0.31)])
    glow_b = spiral(-x, z, 0, 0.25, 0.17, 0.07, 0.017)
    trim_b = np.maximum.reduce([s.waves(0.165, 0.11, -0.08)(x, z) * box(0.25, -0.15, 0.0), s.waves(0.165, 0.11, -0.26)(x, z) * box(0.25, -0.33, -0.18)])
    g.v[:, 1] += front * np.maximum(glow * 0.022, trim * 0.013) - back * np.maximum(glow_b * 0.02, trim_b * 0.012)
    g.cav = np.maximum(front * np.maximum(glow, trim * 0.27), back * np.maximum(glow_b, trim_b * 0.27))

    def shape(v):
        t = np.clip(v[:, 2] / H + 0.5, 0, 1)
        out = v * np.stack([1 - 0.2 * t, 1 - 0.22 * t, t * 0 + 1], 1)
        out[:, 0] += 0.022 * noise(np.stack([v[:, 2] * 7, v[:, 0] * 2, v[:, 0] * 0], 1), 7) * np.abs(v[:, 0]) / (W / 2)  # a weathered outline
        out[:, 2] -= 0.09 * smooth(v[:, 0], 0.13, 0.33) * smooth(v[:, 2], 0.38, 0.62)  # one shoulder broken away
        out[:, 2] += smooth(v[:, 2], H / 2 - 0.22, H / 2) * (0.13 * (v[:, 0] / (W / 2)) ** 2 - 0.045)  # two shoulders cradle the shell
        return out
    base = st.warp(shape).at(z=z0 + H / 2)
    top = z0 + H - 0.045
    base += conch(mat('shell', algae=0.05, tint='#ffbd86'), mat('bone', tint='#ff6a6e', wear=0.4), 0.72).at(0.0, 0.0, top + 0.11, ry=-13)
    base += s.block((0.94, 0.54, 0.15), foot, 5, r=0.03, chips=0.04, wear=0.012, cuts=(6, 3, 1), relief=s.carve(s.within(s.waves(0.14, 0.07, 0.0), -0.4, 0.4, -0.05, 0.05), depth=0.012)).at(z=0.07)
    base += s.block((0.34, 0.24, 0.14), foot, 8, r=0.03, chips=0.02, cuts=(2, 1, 1)).at(z=top)  # a wedge stone: no daylight under the shell
    for i, (bx, by, bz, size, rz, ry) in enumerate(((-0.53, -0.17, 0.05, (0.22, 0.17, 0.13), 34, 14), (0.55, 0.06, 0.04, (0.17, 0.2, 0.11), -22, -18), (0.36, -0.36, 0.02, (0.13, 0.11, 0.08), 61, 9))):
        base += s.block(size, foot, 40 + i, r=0.03, chips=0.035, wear=0.012, cuts=(2, 2, 1), res=0.007).at(ry=ry).at(bx, by, bz, rz=rz)
    # sand drifted against the foot: warm like the floor
    bank = s.drift((1.46, 0.95, 0.075), mat('sand', tint='#e3cba6'), 9, lo=(30, 3), lumps=0.45)
    bank = bank.warp(lambda v: v * (1 + (1, 1, 0) * (0.22 * noise(v * (5, 5, 0) + (0, 0, 9), 9))[:, None]))
    base += bank.dens(0.4).at(-0.02, 0.07)
    base += s.sponge_tubes(0.2, mat('sponge'), 3, n=4, r=0.028, lo_seg=6).at(0.37, -0.17, 0.13)
    base += s.coral_brain((0.17, 0.15, 0.1), mat('coral_violet'), 6, lo=(9, 4)).at(-0.34, 0.15, 0.13)
    base += s.scatter(Piece(base.hi[:1]), lambda i: s.barnacles(mat('barnacle'), i, 8, 0.015, 0.05), 9, 4,
                      lambda p, n: s.shelter_mask(0.6)(p, n) * (p[:, 2] > 0.16) * ((np.abs(n[:, 1]) < 0.5) | (p[:, 2] < 0.3)), (0.7, 1.25), sink=0.001, gap=0.11).hi_only()
    base += s.scatter(Piece(base.hi[3:4]), lambda i: s.barnacles(mat('barnacle'), 70 + i, 7, 0.014, 0.045), 5, 8, s.shelter_mask(0.2), (0.7, 1.2), sink=0.001, gap=0.12).hi_only()
    return s.nodes(base=base)
