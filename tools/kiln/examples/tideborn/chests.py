"""Pilot of the sea kit: three chests and the breakables.   kiln run chests.py:chest-carved --sheet
Chests: nodes 'base' and 'lid', front = glTF +Z, lid pivot on the back top edge; open with lid.rotation.x = -1.85."""
import math

import numpy as np
import kiln as k
import sea as s
from sea import Piece, mat

GROW = dict(sand=0.3, algae=0.25)
# The lids' overlapping boards and slabs: their wear must see only its own piece, or the neighbour poking in bakes as a worn edge
# (bright dashes along the seams, pale blotches in the carving). Elsewhere the joints' wear is wanted. Traced here, where no other asset is running.
_ao = s.Net.ao
s.Net.ao = lambda self, dist, inside=False: k.ao(dist, inside=inside, local=inside)
LID_PLAIN, LID_CARVED = mat('wood_dark', **GROW), mat('wood_dark', sand=0.2, algae=0.12, pigment='#c4452c')
UNDER = mat('coral_stone', sand=0.2, algae=0.08, pink=0.12, pigment='#9c8664')  # likewise the slab sunk into the sungold lid
s.Net.ao = _ao


def coin(m, r=0.021, t=0.004):
    """A plain hammered guanin disc with a raised rim."""
    return s.lathe([(0, 0), (r, 0), (r, t), (r * 0.8, t), (r * 0.74, t * 0.6), (r * 0.2, t * 0.6), (0, t * 1.1)], m, hi_seg=14, lo_seg=7, soften=0,
                   lo_profile=[(r, 0), (r, t), (0, t)])


def cord_loop(path, r, lo_r, m, seed):
    """A hanging cord whose low mesh is two bent, fat, open-ended tubes: the LOD reducer makes spikes of one thin capped tube."""
    path = np.asarray(path, float)
    low, mid = [], len(path) // 2
    for side in (path[:mid + 1], path[:mid - 1:-1]):  # each from its hanging point down to the bottom
        pts = [side[0] + (0, 0.03, 0), side[0], side[len(side) // 2], side[-1]]
        low += s.tube(pts, lo_r, m, seed, lo_seg=6, lo_steps=5, caps=False).lo
    return Piece(s.rope(path, r, m, seed).hi, low)


def treasure(w, d, h, seed, rich):
    """Mound on z=0: guanin discs, pearls, shell beads, greenstone; rich 0..1 shifts it from shell to gold."""
    rng = np.random.default_rng(seed)
    gold, shell, pearl, green = mat('gold', wear=0.4), mat('shell'), mat('pearl', wear=0), mat('greenstone')
    bed = s.drift((w * 1.35, d * 1.35, h), gold if rich > 0.3 else mat('sand'), seed, lo=(18, 6), lumps=0.3, power=3.2)
    bed = bed.warp(lambda v: np.clip(v, (-w / 2, -d / 2, -1), (w / 2, d / 2, 1)))  # up against the walls, never through them
    out, box = bed, lambda p, n: ((np.abs(p[:, 0]) < w * 0.46) & (np.abs(p[:, 1]) < d * 0.44)) * 1.0
    n = int(90 + 380 * rich)
    up = 0.008 if rich >= 1 else 0.0  # the deepest heap buries its stones under the coins unless they ride higher

    def laid(i):
        r = rng.uniform(0.016, 0.024)
        return (coin(gold, r) + s.plug(gold, r, 0.014)).at(rx=rng.uniform(-24, 24), ry=rng.uniform(-24, 24))
    flat = s.scatter(bed, laid, n, seed, box, (0.9, 1.25), sink=0.0, upright=0.3)
    out += flat.hi_only()
    out += s.scatter(bed, lambda i: coin(gold, 0.026).at(rx=rng.uniform(25, 75)), int(5 + 12 * rich), seed + 1, box, (0.9, 1.2), sink=0.002, upright=0.6)
    bead = lambda m, r: s.lathe([(0, -r), (r * 0.72, -r * 0.7), (r, 0), (r * 0.72, r * 0.7), (0, r)], m, hi_seg=20, lo_seg=6, soften=2, res=0.002)
    out += s.scatter(bed, lambda i: bead(pearl, 0.012), 26, seed + 2, box, (0.7, 1.3), sink=-0.005 - up).hi_only()
    out += s.scatter(bed, lambda i: bead(pearl, 0.02), 4, seed + 3, box, (0.8, 1.2), sink=-0.006 - up, gap=0.08)
    out += s.scatter(bed, lambda i: s.block((0.05, 0.028, 0.02), green, i, r=0.008, wear=0.001, chips=0, res=0.003), 4, seed + 4, box, (0.8, 1.2), sink=-0.006 - up, gap=0.08)
    out += s.scatter(bed, lambda i: s.shell('scallop' if i % 2 else 'cowrie', 0.085 if i % 2 else 0.05, shell, i), 5 if rich < 0.5 else 3, seed + 5, box, (0.85, 1.15), sink=-0.002, upright=0.5, gap=0.09)
    if rich > 0.6:  # start the bake rays above the heaped coins (from inside one they bake black) without widening the walls' cage
        bed.lo[0].v = bed.lo[0].v + (0, 0, 0.01)
    return out


@k.asset('chest-drift', tris=5400, lod=[1300])
def drift_chest():
    W, D, H = 0.86, 0.50, 0.34
    # our own warmer, harder-grained wood: the shared driftwood turns into one teal box under the sea
    s.KINDS['chestwood'] = lambda n: s._wood(n, '#4a2f1c', '#96683f', '#cfa06a', '#f4dcb0', '#8a8a62')
    wood = [mat('chestwood', sand=0.2, algae=0.2), mat('chestwood', sand=0.2, algae=0.1, tint='#ffe6c6'), mat('chestwood', sand=0.2, algae=0.15, tint='#d8c4ac')]
    paint = '#c4452c'
    wave = s.carve(s.within(s.waves(0.125, 0.074, 0.0), -0.33, 0.33, -0.05, 0.05), s.lines(0.043, -0.043, w=0.004), depth=0.009)
    cord, red, T = mat('rope', algae=0.2), mat('rope', algae=0.1, tint='#e2583a'), 0.030
    rng, base = np.random.default_rng(4), Piece()
    for sy in (-1, 1):  # long walls: three uneven boards that overrun the corners
        z = 0.02
        for i, h in enumerate((0.118, 0.096, 0.112)):
            L = W + rng.uniform(-0.05, 0.05)
            carved = dict(relief=wave, side='-y') if (sy, i) == (-1, 1) else {}
            m = mat('chestwood', sand=0.15, algae=0.1, pigment=paint) if carved else wood[(i + (sy > 0)) % 3]
            base += s.plank(L, h, T, m, 10 * i + sy + 3, cuts=3, splits=4, grain=0.0028, **carved).dens(1.6 if sy < 0 else 0.8).at(rng.uniform(-0.012, 0.012), sy * (D / 2 - T / 2) + sy * rng.uniform(-0.004, 0.004), z + h / 2, ry=rng.uniform(-1.1, 1.1))
            z += h + 0.004
    for sx in (-1, 1):
        z = 0.02
        for i, h in enumerate((0.13, 0.092, 0.104)):
            base += s.plank(D - 2 * T - 0.004, h, T, wood[(i + 1) % 3], 70 + 9 * i + sx, cuts=2).at(rz=90).at(sx * (W / 2 - 0.075), 0, z + h / 2)
            z += h + 0.004
    base += s.plank(W - 0.1, D - 2 * T, 0.02, wood[0], 90, cuts=0).at(rx=90).at(0, 0, 0.035).dens(0.4)
    for sx in (-1, 1):  # corner posts: water-worn branches outside the boards, lashed on
        for sy in (-1, 1):
            x, y = sx * (W / 2 - 0.045), sy * (D / 2 + 0.022)
            h = H + rng.uniform(0.005, 0.03)
            pts = [(x + rng.normal() * 0.006, y + rng.normal() * 0.003, k * h) for k in np.linspace(0, 1, 5)]
            base += s.tube(pts, [0.029, 0.027, 0.0235, 0.025, 0.022], wood[1], 40 + sx + 3 * sy, lo_seg=7, lo_steps=4, bumps=0.004, freq=26)
            for z in (0.075, 0.235):  # three turns of cord round post and board
                for t in range(3):
                    a = np.linspace(0, 2 * math.pi, 13)[:-1]
                    q = np.stack([x + np.cos(a) * 0.038, y - sy * 0.014 + np.sin(a) * 0.044, z + (t - 1) * 0.0135 + np.sin(a + t) * 0.004], 1)
                    turn = s.rope(q, 0.0072, cord, 7 * t + sx, lo_seg=4, lo_steps=7, closed=True)
                    base += turn if t == 1 else turn.full_only()
                base += s.rope([(x - 0.012, y + sy * 0.034, z - 0.02), (x + 0.012, y + sy * 0.041, z), (x - 0.004, y + sy * 0.034, z + 0.024)], 0.008, cord, 5, lo_seg=3, lo_steps=2)
    for sx in (-1, 1):  # rope carrying loops on the ends
        q = s.curve([(sx * (W / 2 - 0.06), -0.10, 0.27), (sx * (W / 2 + 0.005), -0.085, 0.235), (sx * (W / 2 + 0.03), 0, 0.185), (sx * (W / 2 + 0.005), 0.085, 0.235), (sx * (W / 2 - 0.06), 0.10, 0.27)], 40)
        base += s.rope(q, 0.013, red, 8, lo_seg=4, lo_steps=6)
    base += treasure(W - 0.2, D - 2 * T - 0.01, 0.17, 3, 0.55).at(z=0.11)
    top = 0.352
    lid, y = Piece(), -D / 2 - 0.02
    for i, w in enumerate((0.145, 0.118, 0.150, 0.125)):  # bowed lid boards of uneven length
        L = W + 0.05 + rng.uniform(-0.045, 0.03)
        yy = y + w / 2
        lift = 0.024 * (1 - (yy / (D / 2)) ** 2)
        dx = rng.uniform(-0.015, 0.015)
        # one sun across the four boards: after rx=90 a board's top is its +y side and its local z runs toward -y
        c = (-dx, yy)
        sun = s.carve(s.rays(0.066, 0.19, 12, c), s.rays(0.0, 0.038, 1000, c), s.rays(0.049, 0.058, 1000, c), depth=0.008)
        lid += s.plank(L, w, 0.027, mat('chestwood', sand=0.15, algae=0.1, pigment=paint), 120 + i, cuts=3, splits=3, grain=0.0026, relief=sun, side='+y').dens(1.6).at(rx=90).at(dx, yy, top + 0.0135 + lift, rx=-yy * 16, rz=rng.uniform(-0.8, 0.8))
        y += w + 0.004
    for sx in (-1, 1):
        lid += s.tube([(sx * 0.27, -D / 2 - 0.035, top + 0.038), (sx * 0.275, 0, top + 0.074), (sx * 0.265, D / 2 + 0.015, top + 0.04)], [0.017, 0.021, 0.016], wood[1], 60 + sx, lo_steps=5, lo_seg=7, bumps=0.004, freq=30)
        for yy in (-0.19, -0.03, 0.14):
            z = top + 0.072 - 0.9 * yy * yy
            for t in (-1, 1):
                a = np.linspace(0, 2 * math.pi, 11)[:-1]
                q = np.stack([sx * 0.272 + np.cos(a) * 0.031, yy + t * 0.007 + np.sin(a) * 0.004, z - 0.014 + np.sin(a) * 0.031], 1)
                turn = s.rope(q, 0.0072, cord, 9 + t, lo_seg=3, lo_steps=6, closed=True)
                lid += turn if t == 1 else turn.full_only()
    q = s.curve([(-0.03, -D / 2 - 0.022, top + 0.028), (-0.045, -D / 2 - 0.045, top - 0.04), (0, -D / 2 - 0.052, top - 0.10), (0.045, -D / 2 - 0.045, top - 0.04), (0.03, -D / 2 - 0.022, top + 0.028)], 40)
    lid += cord_loop(q, 0.0105, 0.018, red, 21)
    base += s.shell('conch', 0.17, mat('shell'), 2).at(z=-0.04, rx=20).at(rx=70).at(0.012, -D / 2 - 0.03, top - 0.105, ry=-12)  # the loop hooks over a shell toggle
    base += s.rope([(-0.03, -D / 2 - 0.004, top - 0.075), (-0.012, -D / 2 - 0.062, top - 0.10), (0.0, -D / 2 - 0.004, top - 0.14)], 0.008, cord, 22, lo_seg=4, lo_steps=4)
    lid += s.scatter(lid, lambda i: s.barnacles(mat('barnacle'), i, 6, 0.011, 0.035), 5, 3, lambda p, n: s.up_mask(p, n) * (p[:, 0] < -0.1), (0.7, 1.1), sink=0.002).hi_only()
    base += s.scatter(Piece(base.hi[:3]), lambda i: s.barnacles(mat('barnacle'), 30 + i, 7, 0.012, 0.04), 7, 5, lambda p, n: (n[:, 1] < -0.6) * s.smooth(0.2 - p[:, 2], 0, 0.15), (0.7, 1.2), sink=0.001).hi_only()
    cx, cy = W / 2 - 0.02, -D / 2 - 0.035  # a coral and barnacle cluster on the front right foot
    base += s.coral_brain((0.15, 0.13, 0.11), mat('coral_gold', algae=0.15, tint='#eaa264'), 6, ridge=0.004, pitch=0.018, lo=(10, 4), hi=(90, 45)).at(cx + 0.015, cy - 0.005, -0.008)
    base += s.sponge_tubes(0.13, mat('coral_violet'), 4, n=4, r=0.019, lo_seg=6).at(cx + 0.04, cy + 0.075, 0)
    base += s.scatter(Piece(base.hi), lambda i: s.barnacles(mat('barnacle'), 50 + i, 8, 0.012, 0.035), 4, 12,  # beside the post, clear of the coral
                      lambda p, n: (p[:, 0] > cx - 0.14) * (p[:, 0] < cx - 0.065) * (n[:, 1] < -0.6) * (p[:, 2] > 0.035) * (p[:, 2] < 0.13) + 1e-9, (0.9, 1.3), sink=0.001, gap=0.035).hi_only()
    return s.nodes(base=base, lid=(lid.part(weight=1.15), (0, D / 2, top)))


FRET = ['##########', '#........#', '#.######.#', '#.#....#.#', '#.#.##.#.#', '#.#.#..#.#', '#.#.####.#', '#.#......#', '#.########', '#.........']


@k.asset('chest-carved', tris=5000, lod=[1150])
def carved_chest():
    W, D, H = 1.04, 0.56, 0.40
    red = '#c4452c'
    plain, carved = mat('wood_dark', **GROW), mat('wood_dark', sand=0.2, algae=0.12, pigment=red)
    br, T = mat('bronze', algae=0.0, sand=0.15), 0.036
    base, lid = Piece(), Piece()
    front = s.carve(s.within(s.waves(0.135, 0.105, 0.0), -0.40, 0.40, -0.085, 0.085),
                    s.lines(0.093, -0.093, w=0.006), s.lines(0.108, -0.108, w=0.004),
                    s.within(s.stamp(FRET, 0.0042, 0.2, (0.0, 0.114)), -0.5, 0.5, 0.115, 0.157), s.within(s.stamp(FRET, 0.0042, 0.2, (0, -0.156)), -0.5, 0.5, -0.157, -0.115), depth=0.009)
    side = s.carve(s.rays(0.045, 0.095, 12), s.rays(0.0, 0.034, 1000), s.lines(0.108, -0.108, w=0.005), s.lines(-0.17, 0.17, w=0.005, axis=0), depth=0.008)
    zc = 0.06 + 0.165
    base += s.block((W - 0.10, T, 0.33), carved, 1, r=0.006, wear=0.003, relief=front, side='-y', res=0.0036, cuts=(1, 1, 1)).at(0, -D / 2 + 0.028, zc)
    base += s.plank(W - 0.10, 0.162, T, plain, 5, cuts=1).at(0, D / 2 - 0.028, 0.06 + 0.081) + s.plank(W - 0.10, 0.162, T, plain, 6, cuts=1).at(0, D / 2 - 0.028, 0.06 + 0.247)
    for sx in (-1, 1):
        base += s.block((D - 0.10, T, 0.33), carved, 3 + sx, r=0.006, wear=0.003, relief=side, side='-y', res=0.0036).at(rz=90 * sx).at(sx * (W / 2 - 0.028), 0, zc)
        for sy in (-1, 1):  # stout corner posts on carved feet
            base += s.block((0.076, 0.076, 0.38), plain, 20 + sx + 4 * sy, r=0.012, chips=0.016, wear=0.004, cuts=(1, 1, 2), relief=s.carve(s.lines(-0.12, -0.105, 0.12, 0.135, w=0.005), depth=0.006)).at(sx * (W / 2 - 0.036), sy * (D / 2 - 0.036), 0.205)
            base += s.block((0.112, 0.112, 0.05), plain, 30 + sx + 4 * sy, r=0.014, chips=0.014, wear=0.004).at(sx * (W / 2 - 0.042), sy * (D / 2 - 0.042), 0.025)
    for sy in (-1, 1):
        base += s.plank(W - 0.16, 0.05, 0.052, plain, 40 + sy, cuts=1, r=0.01).at(0, sy * (D / 2 - 0.022), 0.062)
    for sx in (-1, 1):
        base += s.plank(D - 0.16, 0.05, 0.052, plain, 44 + sx, cuts=1, r=0.01).at(rz=90).at(sx * (W / 2 - 0.022), 0, 0.062)
    base += s.plank(W - 0.12, D - 0.1, 0.02, plain, 50, cuts=0).at(rx=90).at(0, 0, 0.075).dens(0.4)
    y0, yb = -D / 2 + 0.010, D / 2 - 0.010
    for sx in (-1, 1):  # bronze straps up the front and back, corner shoes
        x = sx * 0.30
        base += s.band([(x, y0, 0.05), (x, y0, 0.22), (x, y0, 0.392)], 0.05, 0.008, br, (0, -1, 0), 3 + sx, rivets=0.075)
        base += s.band([(x, yb, 0.392), (x, yb, 0.05)], 0.05, 0.008, br, (0, 1, 0), 6 + sx, rivets=0.11)
        for sy in (-1, 1):
            for z in (0.085, 0.36):
                xe, ye = sx * (W / 2 + 0.002), sy * (D / 2 + 0.002)
                k = 0.012
                pts = [(xe - sx * 0.085, ye, z), (xe - sx * k, ye, z), (xe, ye - sy * k, z), (xe, ye - sy * 0.085, z)]
                nn = [(0, sy, 0), (sx * 0.38, sy * 0.92, 0), (sx * 0.92, sy * 0.38, 0), (sx, 0, 0)]
                base += s.band(pts, 0.042, 0.006, br, nn, 50 + sx + 3 * sy, rivets=0.055, rivet_r=0.009)
    lock = s.carve(s.rays(0.022, 0.05, 14), s.rays(0.0, 0.012, 900), depth=0.004)
    plate = s.lathe([(0.062, 0), (0.062, 0.007), (0.054, 0.010), (0.022, 0.010), (0.018, 0.015), (0, 0.016)], br, hi_seg=80, lo_seg=14, soften=1, res=0.002, lo_profile=[(0.062, 0), (0.062, 0.008), (0, 0.015)],  # a LOD tears a small centre ring open
                    disp=lambda th, a, v: -0.003 * lock(v[:, 0], v[:, 1]) * (v[:, 2] > 0.004))
    base += plate.at(rx=90).at(0, y0 - 0.002, 0.318)
    base += treasure(W - 0.16, D - 0.13, 0.235, 8, 0.7).at(z=0.122)
    top, R = H, 0.40  # gently vaulted lid: five staves on carved end boards
    rise = lambda y: math.sqrt(R * R - y * y) - math.sqrt(R * R - (D / 2) ** 2)
    ys = np.linspace(-D / 2 - 0.012, D / 2 + 0.012, 6)
    wv = s.carve(s.within(s.waves(0.10, 0.062), -0.5, 0.5, -0.036, 0.036), s.lines(-0.042, 0.042, w=0.004), depth=0.007)
    for i in range(5):
        a, b = ys[i] + 0.0015, ys[i + 1] - 0.0015
        za, zb = rise(max(a, -D / 2)), rise(min(b, D / 2))
        ang = math.degrees(math.atan2(zb - za, b - a))
        w = math.hypot(b - a, zb - za)
        lid += s.plank(W + 0.03, w + 0.008, 0.034, LID_CARVED if i in (1, 3) else LID_PLAIN, 60 + i, cuts=1, relief=wv if i in (1, 3) else None, side='-y', res=0.004).at(rx=-90).at(rx=ang).at(0, (a + b) / 2, top + 0.052 + (za + zb) / 2)
    for sx in (-1, 1):
        n = 9
        yy = np.linspace(-D / 2 + 0.004, D / 2 - 0.004, n)
        prof = np.array([(y, top + 0.036 + rise(y)) for y in yy] + [(D / 2 - 0.004, top + 0.004), (-D / 2 + 0.004, top + 0.004)])[::-1]
        end = s.slab(prof, 0.034, plain, 70 + sx).at(sx * (W / 2 - 0.02), 0, 0)
        lid += end
        x = sx * 0.30  # straps over the vault, turning down at the front into hasps
        q = [(x, -D / 2 - 0.012, top + 0.012), (x, -D / 2 - 0.013, top + 0.045)] + [(x, y, top + 0.0705 + rise(y)) for y in np.linspace(-D / 2 + 0.012, D / 2 - 0.012, 7)] + [(x, D / 2 + 0.013, top + 0.045), (x, D / 2 + 0.012, top + 0.012)]
        nn = [(0, -1, 0), (0, -0.92, 0.38)] + [(0, y / R, math.sqrt(1 - (y / R) ** 2)) for y in np.linspace(-D / 2 + 0.012, D / 2 - 0.012, 7)] + [(0, 0.92, 0.38), (0, 1, 0)]
        lid += s.band(q, 0.05, 0.008, br, nn, 80 + sx, rivets=0.08)
    for sy in (-1, 1):
        lid += s.plank(W - 0.05, 0.050, 0.03, LID_PLAIN, 84 + sy, cuts=1, splits=0).at(0, sy * (D / 2 - 0.018), top + 0.017)
    yh = -D / 2 - 0.014
    lid += s.band([(0, -D / 2 - 0.006, top + 0.05), (0, yh, top + 0.03), (0, yh - 0.002, top - 0.05), (0, yh - 0.002, top - 0.105)], 0.058, 0.009, br, (0, -1, 0.05), 90, rivets=0.0)
    lid += s.lathe([(0.030, 0), (0.030, 0.008), (0.020, 0.016), (0, 0.018)], mat('gold'), hi_seg=48, lo_seg=10, soften=1, res=0.002, lo_profile=[(0.034, 0), (0.030, 0.014), (0, 0.022)]).at(rx=90).at(0, yh - 0.011, top - 0.075)
    return s.nodes(base=base, lid=(lid.part(weight=1.1), (0, D / 2, top)))


STEP = ['#...........', '##..#######.', '###.#.....#.', '####..###.#.', '#####.#.#.#.', '######..#.#.', '#######.#.#.', '########..#.', '#########.#.', '###########.']  # stepped fret: stair and hook


@k.asset('chest-sungold', tris=5000, lod=[1150])
def sungold_chest():
    W, D, H = 1.18, 0.62, 0.42
    st = mat('coral_stone', sand=0.35, algae=0.15, pink=0.25)
    cut = mat('coral_stone', sand=0.2, algae=0.08, pink=0.12, pigment='#b98a4a')
    gold, core = mat('gold', sand=0.1), mat('gold', wear=0, glow=('#ff8a2a', 1.0))
    lit = mat('coral_stone', sand=0.2, algae=0.08, pink=0.1, pigment='#ffb14a', glow=('#ff7a1c', 0.9), glow_from='cav')  # light leaks from the sun rays
    rng, base, lid = np.random.default_rng(9), Piece(), Piece()
    base += s.block((W, D, 0.085), st, 1, r=0.016, chips=0.03, wear=0.006, cuts=((-0.5, 0, 0.5), (-0.24, 0.24), 1)).at(z=0.0425)  # cut under the walls
    fret = s.carve(s.stamp(STEP, 0.0105, 0.2, (0, 0.0525)), depth=0.010)
    bw, bh, z0 = W - 0.09, 0.27, 0.085
    for sy in (-1, 1):  # ashlar walls; carved corner blocks flank the sun panel
        xs = [-bw / 2, -0.235, 0.235, bw / 2]
        for i in range(3):
            a, b = xs[i] + 0.002, xs[i + 1] - 0.002
            if i == 1 and sy < 0:
                sun = s.carve(s.rays(0.080, 0.128, 16, (0, 0)), depth=0.012)
                base += s.block((b - a, 0.075, bh), lit, 11, r=0.010, chips=0.02, relief=sun, side='-y', res=0.0055).at((a + b) / 2, sy * (D / 2 - 0.075), z0 + bh / 2)
            elif sy < 0:
                f = s.within(fret, -0.126, 0.126, -0.105, 0.105)
                base += s.block((b - a, 0.075, bh), cut, 12 + i, r=0.012, chips=0.026, relief=s.pattern(f, 0.010), side='-y', res=0.005).at((a + b) / 2, sy * (D / 2 - 0.075), z0 + bh / 2)
            else:
                for j in range(2):
                    base += s.block((b - a, 0.075, bh / 2 - 0.003), st, 20 + i + 5 * j, r=0.012, chips=0.026).at((a + b) / 2 + 0.0, sy * (D / 2 - 0.075), z0 + bh * (j + 0.5) / 2)
    for sx in (-1, 1):
        for j in range(2):
            f = s.within(fret, -0.126, 0.126, -0.0525, 0.0525)
            base += s.block((D - 0.23, 0.075, bh / 2 - 0.003), cut if j else st, 40 + j + 3 * sx, r=0.012, chips=0.024, relief=s.pattern(f, 0.009) if j else None).at(rz=90 * sx).at(sx * (W / 2 - 0.083), 0, z0 + bh * (j + 0.5) / 2)
    disc = s.lathe([(0.080, 0), (0.080, 0.010), (0.070, 0.016), (0.056, 0.012), (0.050, 0.012), (0.036, 0.022), (0, 0.028)], gold, 3, hi_seg=120, lo_seg=12, soften=1, res=0.002, lo_profile=[(0.080, 0), (0.080, 0.013), (0, 0.028)],
                   disp=lambda th, a, v: 0.0022 * np.cos(th * 24) * (np.hypot(v[:, 0], v[:, 1]) > 0.052) * (np.hypot(v[:, 0], v[:, 1]) < 0.072))
    fy = -D / 2 + 0.0375
    base += disc.at(rx=90).at(0, fy, z0 + bh / 2)
    zr = z0 + bh  # rim course with a guanin inlay strip, glowing channel inside it
    for sy in (-1, 1):
        for i, (a, b) in enumerate(((-W / 2 + 0.02, -0.2), (-0.196, 0.23), (0.234, W / 2 - 0.02))):
            base += s.block((b - a, 0.105, 0.062), st, 60 + i + 4 * sy, r=0.012, chips=0.022, wear=0.004).at((a + b) / 2, sy * (D / 2 - 0.068), zr + 0.031)
    for sx in (-1, 1):
        base += s.block((0.105, D - 0.246, 0.062), st, 70 + sx, r=0.012, chips=0.022, wear=0.004).at(sx * (W / 2 - 0.073), 0, zr + 0.031)
    for sy in (-1, 1):
        base += s.band([(-W / 2 + 0.05, sy * (D / 2 - 0.018), zr + 0.031), (0, sy * (D / 2 - 0.018), zr + 0.031), (W / 2 - 0.05, sy * (D / 2 - 0.018), zr + 0.031)], 0.018, 0.0065, gold, (0, sy, 0), 5)
    for sx in (-1, 1):
        base += s.band([(sx * (W / 2 - 0.023), -D / 2 + 0.06, zr + 0.031), (sx * (W / 2 - 0.023), D / 2 - 0.06, zr + 0.031)], 0.018, 0.0065, gold, (sx, 0, 0), 6)
    top = zr + 0.062
    lip = np.array([(-W / 2 + 0.105, -D / 2 + 0.10), (W / 2 - 0.105, -D / 2 + 0.10), (W / 2 - 0.105, D / 2 - 0.10), (-W / 2 + 0.105, D / 2 - 0.10)])
    lip = np.sign(lip) * (np.abs(lip) + 0.055)
    for i in range(4):  # glowing lip that shows through the seam
        a, b = lip[i], lip[(i + 1) % 4]
        d = (b - a) / np.linalg.norm(b - a)
        base += s.band([(*(a - d * 0.012), top + 0.002), (*(b + d * 0.012), top + 0.002)], 0.030, 0.012, core, (d[1], -d[0], 0), 7)
    base += s.block((W - 0.22, D - 0.22, 0.02), st, 80, r=0.004, chips=0, cuts=(0, 0, 0)).at(z=0.098).dens(0.4)
    base += treasure(W - 0.26, D - 0.26, 0.22, 12, 1.0).at(z=0.14)
    top += 0.020  # the seam
    lid += s.block((W + 0.02, D + 0.02, 0.07), st, 90, r=0.016, chips=0.032, wear=0.006, cuts=((0.1 - W / 2, 0, W / 2 - 0.1), (0.1 - D / 2, D / 2 - 0.1), 1)).at(z=top + 0.035)
    under = s.carve(s.within(s.stamp(STEP, 0.0125, 0.2, (0, 0.0)), -0.45, 0.45, -0.125, 0.125), lambda x, y: s.smooth(0.008 - np.abs(np.maximum(np.abs(x) - 0.33, np.abs(y)) - 0.165), 0, 0.004), depth=0.007)
    lid += s.block((W - 0.16, D - 0.16, 0.03), UNDER, 95, r=0.01, chips=0.012, relief=under, side='-z', cuts=(0, 0, 0)).at(z=top + 0.004)  # proud enough that the big block does not fill the glyphs
    fr2 = s.carve(s.within(s.stamp(STEP, 0.0062, 0.2, (0, -0.031)), -0.4836, 0.4836, -0.031, 0.031), depth=0.008)
    lid += s.block((W - 0.12, D - 0.12, 0.075), cut, 91, r=0.012, chips=0.024, relief=fr2, side='-y', cuts=((0.19 - W / 2, 0, W / 2 - 0.19), (0.18 - D / 2, D / 2 - 0.18), 1)).at(z=top + 0.07 + 0.0375)
    lid += s.block((W - 0.30, D - 0.28, 0.05), st, 92, r=0.014, chips=0.026, cuts=(1, 1, 1)).at(z=top + 0.145 + 0.025)
    zt = top + 0.195
    big = s.lathe([(0.115, 0), (0.115, 0.012), (0.100, 0.018), (0.080, 0.012), (0.070, 0.012), (0.050, 0.026), (0, 0.034)], gold, 5, hi_seg=160, lo_seg=12, soften=1, res=0.0025, lo_profile=[(0.115, 0), (0.115, 0.015), (0, 0.034)],
                  disp=lambda th, a, v: 0.0026 * np.cos(th * 28) * (np.hypot(v[:, 0], v[:, 1]) > 0.075) * (np.hypot(v[:, 0], v[:, 1]) < 0.104))
    lid += big.at(z=zt - 0.002)
    for sy in (-1, 1):
        lid += s.band([(-W / 2 + 0.03, sy * (D / 2 + 0.008), top + 0.035), (0, sy * (D / 2 + 0.008), top + 0.035), (W / 2 - 0.03, sy * (D / 2 + 0.008), top + 0.035)], 0.020, 0.0065, gold, (0, sy, 0), 9)
    for sx in (-1, 1):
        lid += s.band([(sx * (W / 2 + 0.008), -D / 2 + 0.03, top + 0.035), (sx * (W / 2 + 0.008), D / 2 - 0.03, top + 0.035)], 0.020, 0.0065, gold, (sx, 0, 0), 8)
        lid += s.band([(sx * 0.17, 0, zt - 0.002), (sx * (W / 2 - 0.17), 0, zt - 0.002)], 0.03, 0.007, gold, (0, 0, 1), 4)
    lid += s.coral_branch(0.13, mat('coral_red'), 5, levels=3, r=0.013, lo_tris=260, stems=3).at(-0.50, 0.20, top + 0.068, rz=30)
    lid += s.coral_brain((0.13, 0.12, 0.06), mat('coral_gold'), 6, lo=(9, 4)).at(-0.40, 0.255, top + 0.066)
    base += s.sponge_tubes(0.13, mat('sponge'), 3, n=4, r=0.02, lo_seg=6).at(W / 2 - 0.05, -D / 2 + 0.035, 0.08)
    base += s.scatter(Piece(base.hi[:1]), lambda i: s.barnacles(mat('barnacle'), i, 8, 0.013, 0.045), 8, 4, s.shelter_mask(0.1), (0.7, 1.2), sink=0.001).hi_only()
    base += s.scatter(Piece(base.hi[:1]), lambda i: s.barnacles(mat('barnacle'), 20 + i, 9, 0.014, 0.04), 2, 7,  # where the back shows them
                      lambda p, n: (n[:, 1] > 0.8) * (np.abs(p[:, 0]) < 0.3) * (p[:, 2] > 0.02) * (p[:, 2] < 0.065) + 1e-9, (0.9, 1.2), sink=0.001, gap=0.09).hi_only()
    return s.nodes(base=base, lid=(lid.part(weight=1.15), (0, D / 2 + 0.01, top)))


@k.asset('breakables', tris=5400, node_tris=900, lod=[1900], cap_kb=500, lod_cap_kb=200, cage=0.016, depth=0.03)
def breakables():
    rng = np.random.default_rng(2)
    clay, cord, cane = mat('clay', sand=0.2, algae=0.15), mat('rope', algae=0.15), mat('cane', algae=0.2)
    wood, iron, bone = mat('wood_dark', wear=1.0, **GROW), mat('iron'), mat('bone', algae=0.2, sand=0.2)
    # urn: burnished clay, incised wave belt, painted bands
    pr = [(0, 0), (0.085, 0), (0.10, 0.02), (0.165, 0.12), (0.19, 0.22), (0.165, 0.32), (0.105, 0.38), (0.092, 0.405), (0.112, 0.44), (0.124, 0.462), (0.104, 0.468), (0.080, 0.43), (0.070, 0.39), (0, 0.36)]
    belt = s.waves(0.149, 0.075, 0.235)
    urn = s.lathe(pr, clay, 1, hi_seg=220, lo_seg=16, soften=2, res=0.003, disp=lambda th, a, v: 0.0015 * s.noise(v * 14, 1) - 0.0045 * belt(th * 0.19, v[:, 2]) * (v[:, 2] < 0.29) * (np.hypot(v[:, 0], v[:, 1]) > 0.13))
    g = urn.hi[0]
    z = g.v[:, 2]
    g.tip = np.maximum(s.smooth(z, 0.292, 0.297) * s.smooth(0.33 - z, 0, 0.004), s.smooth(z, 0.165, 0.168) * s.smooth(0.18 - z, 0, 0.004)) * 1.0
    th = np.arctan2(g.v[:, 1], g.v[:, 0]) % (2 * math.pi)
    g.cav = belt(th * 0.19, z) * (z < 0.29) * (np.hypot(g.v[:, 0], g.v[:, 1]) > 0.13)
    for a in (0, 180):
        urn += s.tube([(0.085, 0, 0.395), (0.14, 0, 0.405), (0.172, 0, 0.365), (0.155, 0, 0.30)], [0.012, 0.014, 0.014, 0.012], clay, 5, lo_seg=5, lo_steps=5).at(rz=a)
    # crate: six slatted sides between battens
    C, crate = 0.46, Piece()
    for k, rz in enumerate((0, 90, 180, 270)):
        for i in range(3):
            crate += s.plank(C - 0.05, 0.126, 0.02, wood, 10 * k + i, cuts=1).at(0, -C / 2 + 0.026, 0.05 + 0.063 + i * 0.131).at(rz=rz)
        for zz in (0.03, C - 0.03):
            crate += s.plank(C - 0.11, 0.058, 0.026, wood, 200 + k + int(zz * 9), cuts=0, r=0.007).at(0, -C / 2 + 0.013, zz).at(rz=rz)
        crate += s.plank(C - 0.12, 0.055, 0.026, wood, 230 + k, cuts=0, r=0.007).at(ry=90).at(-C / 2 + 0.0285, -C / 2 + 0.0135, C / 2).at(rz=rz)
    for i in range(3):
        crate += s.plank(C - 0.02, 0.142, 0.022, wood, 300 + i, cuts=1).at(rx=90).at(0, (i - 1) * 0.147, C + 0.008)
    crate += s.rope([(-0.10, -0.03, C + 0.014), (-0.05, 0.0, C + 0.05), (0.05, 0.005, C + 0.05), (0.1, -0.02, C + 0.014)], 0.011, cord, 3, lo_steps=5, lo_seg=5)
    # barrel: staves, iron hoops
    n = 16
    bar = s.lathe([(0, 0.02), (0.165, 0.02), (0.170, 0), (0.185, 0), (0.212, 0.12), (0.225, 0.27), (0.212, 0.42), (0.185, 0.54), (0.170, 0.54), (0.165, 0.515), (0, 0.515)], wood, 4, hi_seg=320, lo_seg=16, soften=1, res=0.004,
                  disp=lambda th, a, v: (-0.011 * np.exp(-((np.abs(((th * n / 2 / math.pi) % 1) - 0.5) - 0.5) / 0.045) ** 2) + 0.003 * s.noise(np.stack([np.floor(th * n / 2 / math.pi) * 3.7, v[:, 2] * 3, v[:, 2] * 0], 1), 4)) * (np.hypot(v[:, 0], v[:, 1]) > 0.17), lo_push=False)
    g = bar.hi[0]
    side = np.hypot(g.v[:, 0], g.v[:, 1]) > 0.17
    th = np.arctan2(g.v[:, 1], g.v[:, 0])
    g.loc = np.where(side[:, None], np.stack([g.v[:, 2], th * 0.2, np.floor(th * n / 2 / math.pi) * 5.0], 1), np.stack([g.v[:, 0], g.v[:, 1], np.floor(g.v[:, 1] / 0.08) * 5], 1))
    for z, r in ((0.05, 0.196), (0.15, 0.2165), (0.39, 0.2165), (0.49, 0.196)):
        t = 0.012 * (1 if z < 0.27 else -1)
        low = [(r - 0.004, z - 0.019), (r + 0.004, z - 0.019), (r + 0.004 + t * 0.35, z + 0.019), (r - 0.004, z + 0.019)]
        round_ = [low[0], low[1], (r + 0.007, z - 0.012), (r + 0.008 + t * 0.2, z), (r + 0.006 + t * 0.3, z + 0.012), low[2], low[3]]
        bar += s.lathe(round_, iron, int(z * 99), hi_seg=120, lo_seg=16, soften=0, lo_profile=[low[0], (r + 0.007, z - 0.019), (r + 0.007 + t * 0.35, z + 0.019), low[3]], disp=lambda th, a, v: 0.0012 * s.noise(v * 40, 3))
    # basket: woven cane with a rolled rim, lid of palm cloth and a few shells
    weave = lambda th, a, v: 0.0055 * np.sin(th * 24 + math.pi / 2 * np.floor(v[:, 2] / 0.017)) * np.abs(np.sin(math.pi * v[:, 2] / 0.017)) ** 0.6
    bas = s.lathe([(0, 0), (0.13, 0), (0.15, 0.01), (0.185, 0.12), (0.19, 0.2), (0.175, 0.28), (0.165, 0.28), (0.165, 0.2), (0, 0.19)], cane, 7, hi_seg=288, lo_seg=14, soften=1, res=0.0026, disp=weave, lo_push=False)
    g = bas.hi[0]
    th, z = np.arctan2(g.v[:, 1], g.v[:, 0]), g.v[:, 2]
    g.cav = s.smooth(-weave(th % (2 * math.pi), 0, g.v), 0.000, 0.005)
    g.loc = np.stack([th * 0.18, z, z * 0], 1)
    a = np.linspace(0, 2 * math.pi, 25)[:-1]
    bas += s.rope(np.stack([np.cos(a) * 0.173, np.sin(a) * 0.173, a * 0 + 0.283], 1), 0.013, cane, 3, lo_seg=5, lo_steps=14, closed=True)
    for sx in (-1, 1):
        bas += s.rope([(sx * 0.165, -0.05, 0.27), (sx * 0.20, -0.035, 0.335), (sx * 0.20, 0.035, 0.335), (sx * 0.165, 0.05, 0.27)], 0.010, cane, 4, lo_seg=4, lo_steps=5)
    bas += s.drift((0.31, 0.31, 0.06), mat('sand'), 4, lo=(10, 3)).at(z=0.19)
    for i in range(5):
        a = i * 2.4
        bas += s.shell(('scallop', 'cowrie', 'conch')[i % 3], (0.10, 0.06, 0.12)[i % 3], mat('shell'), i).at(rx=18).at(math.cos(a) * 0.075 * (i > 0), math.sin(a) * 0.075 * (i > 0), 0.235, rz=i * 77)
    # bones: a big fish picked clean, half sunk in a small drift
    bones = s.drift((0.62, 0.34, 0.035), mat('sand'), 6, lo=(14, 3))
    spine = s.curve([(-0.22, 0.02, 0.075), (-0.05, -0.015, 0.095), (0.12, 0.0, 0.08), (0.27, 0.05, 0.05)], 60)
    bones += s.tube(spine[::8], [0.017, 0.017, 0.016, 0.015, 0.013, 0.011, 0.009, 0.007], bone, 2, lo_seg=5, lo_steps=8, bumps=0.004, freq=60)
    for i, k in enumerate(np.linspace(3, 44, 9)):
        p, L = spine[int(k)], 0.11 * (1 - 0.6 * i / 9)
        for sy in (-1, 1):
            bones += s.tube([p, p + (0.012, sy * L * 0.55, 0.012), p + (0.035, sy * L * 0.86, -0.035), p + (0.05, sy * L * 0.8, -0.075)], [0.007, 0.0065, 0.005, 0.003], bone, i, lo_seg=3, lo_steps=3)
    skull = s.lathe([(0, 0), (0.05, 0.012), (0.066, 0.05), (0.052, 0.11), (0.026, 0.165), (0, 0.18)], bone, 9, hi_seg=90, lo_seg=9, soften=2, disp=lambda th, a, v: 0.007 * s.noise(v * 24, 3) - 0.022 * np.exp(-(((v[:, 2] - 0.075) / 0.018) ** 2 + ((np.abs(np.sin(th)) - 1) / 0.05) ** 2)))
    bones += skull.at(s=(1.0, 0.62, 1.0)).at(ry=-101).at(-0.20, 0.02, 0.088)
    bones += s.tube([(-0.235, 0.02, 0.045), (-0.30, 0.02, 0.028), (-0.365, 0.02, 0.034)], [0.02, 0.014, 0.005], bone, 14, lo_seg=5, lo_steps=2)
    for a in (-34, -12, 12, 34):  # tail rays
        bones += s.tube([spine[-1], spine[-1] + (0.085, 0.10 * math.sin(math.radians(a)), 0.09 * math.sin(math.radians(a * 1.7)))], [0.006, 0.0035], bone, 60 + a, lo_seg=3, lo_steps=1)
    bones += s.tube([(-0.02, -0.13, 0.03), (0.08, -0.12, 0.034), (0.16, -0.14, 0.03)], [0.017, 0.0095, 0.017], bone, 12, lo_seg=5, lo_steps=5, bumps=0.004, freq=40)
    # fish trap: hooped cane cylinder with an inward funnel, lying on its side
    trap, R, L = Piece(), 0.19, 0.62
    for i in range(16):
        a = i * 2 * math.pi / 16
        c, d = math.cos(a), math.sin(a)
        slat = [(-L / 2, c * R * 0.9, d * R * 0.9), (0, c * R, d * R), (L / 2 - 0.08, c * R * 0.86, d * R * 0.86), (L / 2, c * R * 0.42, d * R * 0.42)]
        trap += Piece(s.tube(slat, 0.0068, cane, i, caps=False).hi, s.tube(slat, 0.0095, cane, i, lo_seg=3, lo_steps=4, caps=False).lo)
    for i in range(8):
        a = (i + 0.5) * 2 * math.pi / 8
        trap += s.tube([(-L / 2, math.cos(a) * R * 0.88, math.sin(a) * R * 0.88), (-L / 2 + 0.2, math.cos(a) * 0.06, math.sin(a) * 0.06)], 0.008, cane, 40 + i, lo_seg=3, lo_steps=1, caps=False)
    for x, r, q in ((-L / 2, 0.91, 0.013), (-0.1, 1.0, 0.010), (0.1, 0.98, 0.010), (L / 2 - 0.075, 0.87, 0.011), (L / 2, 0.42, 0.011)):
        a = np.linspace(0, 2 * math.pi, 41)[:-1]
        trap += s.rope(np.stack([a * 0 + x, np.cos(a) * R * r, np.sin(a) * R * r], 1), q, cord if abs(x) < 0.2 else cane, int(x * 50) + 30, lo_seg=4, lo_steps=10, closed=True)
    trap = trap.at(z=R + 0.008)
    # a barrel LOD needs more than its share of triangles to keep the hoops whole
    return s.nodes(urn=urn, crate=crate, barrel=bar.part(weight=2), basket=bas, bones=bones, trap=trap)
