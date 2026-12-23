"""Sovereign kit (tideborn tools/forge.py with tools/guardian.py): watch stones, lintel, the guardians of the reef, birds,
banner, hair, mantle and shawl. Vertex colour, one node per piece at the origin, game metres; the game brings its own materials. The full model also gets
the later bake of tools/beautify_assets.py (lib/sovereign_weather.py).

kiln run sovereign.py
"""
import math
import random
from math import cos, pi, sin

import numpy as np

import kiln as k
from sovereign_weather import unit, weather

JADE, VERDIGRIS, GOLD, SAND, BRONZE = '408F80', '68AD94', 'DEA759', 'BDAC86', '99572D'
CHALK, BASALT, RED = '9F9880', '393932', '984B31'
MAT = k.Mat(base=k.attr('col', 3), rough=.8, to='vertex', sided=True, name='Sovereign')


class Forge:
    """The two scripts' geometry buffer. Points come in game axes (y up) and are held in kiln's (z up, front -y)."""

    def __init__(self, lite):
        self.lite = lite
        self.random = random.Random(354)  # the scripts' seed and call order: the same stones, braids and fringe
        self.parts = {}
        self.verts, self.polys, self.palette, self.back = [], [], [], []

    def vertex(self, p):
        self.verts.append((p[0], -p[2], p[1]))
        return len(self.verts) - 1

    def face(self, indices, colour, m=1, back=False):
        self.back.append(back)  # an open sheet that Blender turned the other way from k.orient
        self.polys.append([int(i) for i in indices])
        self.palette.append([(int(colour[n:n + 2], 16) / 255) ** 2.2 * m for n in (0, 2, 4)])

    def stone(self):
        return self.random.choice(['9B9581', '87806D', '6A6956', '646457', '8A826C', '979077'])

    def finish(self, label, bevel=0, smooth=False):
        mesh = k.orient(k.mesh(np.array(self.verts, float), self.polys, col=np.array(self.palette),
                               back=np.array(self.back, float), block=np.arange(len(self.polys)) // 6))
        if any(self.back):
            faces = mesh.f.copy()
            turn = mesh['back'] > .5
            faces[turn] = faces[turn][:, ::-1]  # the marked sheets are all quads
            mesh = k.mesh(mesh.v, faces, col=mesh['col'])
        island = None if smooth else np.arange(len(mesh.f))
        if bevel and not self.lite:
            mesh = k.bevel(mesh, bevel, 2, angle=41.25)
            island, source = chamfers(mesh)
            mesh['col'] = np.array(self.palette)[source]
            x, y, z = mesh.v.T  # the stones are not true: a slow wobble over the whole piece
            dx = .019 * np.sin(y * 5 + z * 3) + .013 * np.cos(x * 9 - y)
            dz = .017 * np.sin((x + dx) * 5) * np.sin(y * 5)
            mesh = k.displace(mesh, np.stack([dx, 0 * dx, dz], 1))
        if self.lite:  # the shipped LOD never had the second bake
            if smooth:
                mesh['normal'] = normals(mesh, self.polys)
            else:
                mesh = mesh.flat()
        else:
            mesh = weather(mesh, island, label)
        flat = self.lite and not smooth
        self.parts[label] = k.Part(mesh, mat=MAT, low='same', cull=False, shade=1 if flat else None)
        self.verts, self.polys, self.palette, self.back = [], [], [], []

    def block(self, x, y, z, w, h, d, c):
        i = len(self.verts)
        for dz in (-.5, .5):
            for dy in (-.5, .5):
                for dx in (-.5, .5):
                    self.vertex((x + w * dx, y + h * dy, z + d * dz))
        for n, a in enumerate([(4, 5, 7, 6), (0, 2, 3, 1), (0, 1, 5, 4), (2, 6, 7, 3), (0, 4, 6, 2), (1, 3, 7, 5)]):
            self.face([i + b for b in a], c, [1, .96, .53, 1, .88, .94][n])

    def tube(self, a, b, r1, r2, c, n=9):
        if self.lite:
            n = max(3, int(n * .56))
        a, b = np.array(a, float), np.array(b, float)
        delta = a.astype(np.float32) - b.astype(np.float32)  # mathutils is single precision: it decides near-ties
        delta /= np.linalg.norm(delta)
        axis = orthogonal(delta)
        side = np.cross(delta, axis)
        i = len(self.verts)
        for v, r in ((a, r1), (b, r2)):
            for s in range(n):
                t = 2 * pi * s / n
                self.vertex(v + r * (axis * cos(t) + side * sin(t)))
        for s in range(n):
            j = (s + 1) % n
            self.face([i + s, i + j, i + n + j, i + n + s], c)
        for ring in (list(range(i, i + n)), [i + n + -s % n for s in range(n)]):
            if n < 5:
                self.face(ring, c)
                continue
            ring = ring[-1:] + ring[:-1]  # Blender's ear clipping: every second corner, round and round
            while len(ring) > 2:
                self.face(ring[:3], c)
                ring = ring[2:] + ring[:1]

    def path(self, points, r, c, n=6):
        for a, b in zip(points, points[1:]):
            self.tube(a, b, r, r, c, n)

    def orb(self, x, y, z, w, h, d, c, n=12):
        if self.lite:
            n = max(5, int(n * .72))
        i = len(self.verts)
        m = n // 2 + 1
        for j in range(m + 1):
            s = (j / m - .5) * pi
            for q in range(n):
                a = 2 * pi * q / n
                self.vertex((x + w * cos(a) * cos(s), y + h * sin(s), z + d * sin(a) * cos(s)))
        for j in range(m):
            for q in range(n):
                p, u = i + j * n, (q + 1) % n
                self.face([p + q, p + u, p + n + u, p + n + q], c, .65 + .43 * j / m)


def orthogonal(v):
    """mathutils' Vector.orthogonal: the tube rings start where Blender started them."""
    x, y, z = v
    a, b, c = np.abs(v)
    axis = (0 if a > c else 2) if a > b else (1 if b > c else 2)  # Blender's tie order
    o = np.array([(-y - z, x, x), (y, -x - z, y), (z, z, -x - y)][axis])
    return o / np.linalg.norm(o)


def chamfers(mesh):
    """Blender's polygons in a mesh of bevelled blocks: an island per triangle, and the block face it takes its colour from:
    the nearest one, where k.bevel gives both strips of an edge the same. A block corner is three quads, one per face."""
    v, f = mesh.v, mesh.f
    n = unit(np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]]))
    block, rows = np.round(mesh['block']).astype(int), np.arange(len(f))
    axis = np.abs(n).argmax(1)
    source = block * 6 + np.array([(4, 5), (0, 1), (2, 3)])[axis, (n[rows, axis] > 0).astype(int)]  # the order in block()
    corner = (np.abs(n) > .2).all(1)
    octant = (n > 0).astype(int) @ np.array([1, 2, 4])
    return np.where(corner, len(f) + block * 24 + octant * 3 + axis, rows // 2), source  # k.bevel writes a quad as two triangles


def normals(mesh, polys):
    """Blender's point normals of a smooth mesh: weighted by corner angle, a quad (which mesh holds as two triangles) as one
    face."""
    v = mesh.v
    size = np.array([len(p) for p in polys])
    f = np.array([(p + [-1])[:4] for p in polys])
    cross = np.cross(v[mesh.f[:, 1]] - v[mesh.f[:, 0]], v[mesh.f[:, 2]] - v[mesh.f[:, 0]])
    way = np.zeros((len(f), 3))  # k.orient may have turned the polygon
    np.add.at(way, np.repeat(np.arange(len(f)), size - 2), cross)
    rows = np.arange(len(f))
    n = np.cross(v[f[:, 2]] - v[f[:, 0]], v[f[rows, size - 1]] - v[f[:, 1]])  # diagonals: right for triangles too
    n = unit(n) * np.where((n * way).sum(1) < 0, -1, 1)[:, None]
    out = np.zeros_like(v)
    for c in range(4):
        used = c < size
        at = f[used, c]
        a, b = (v[f[rows, (c + step) % size][used]] - v[at] for step in (-1, 1))
        la, lb = np.linalg.norm(a, axis=1), np.linalg.norm(b, axis=1)
        cosine = np.where((la > 1e-7) & (lb > 1e-7), (a * b).sum(1) / np.maximum(la * lb, 1e-20), 0)
        np.add.at(out, at, n[used] * np.arccos(np.clip(cosine, -1, 1))[:, None])
    return unit(np.where(np.linalg.norm(out, axis=1)[:, None] > 1e-20, out, v))  # Blender: the position where all faces collapse


def shrine(f):
    """Obelisk, sun relief, lintel and vessel."""
    block, tube, finish = f.block, f.tube, f.finish
    for b in range(4):
        for dx in (-1, 1):
            for dz in (-1, 1):
                block(.347 * dx, b + .52, .347 * dz, .689, .958, .689, f.stone())
        for dx in (-1, 1):
            for s in (-1, 1):
                block(.59 * dx, b + .5, s * .72, .09, .92, .09, SAND)
    for y, w, h, c in [(.04, 2, .4, BASALT), (.31, 1.8, .15, CHALK), (.47, 1.69, .16, f.stone()), (.66, 1.58, .193, BASALT),
                       (.78, 1.61, .07, GOLD), (1, 1.46, .13, f.stone()), (2.01, 1.48, .095, '785B35'), (3, 1.48, .089, f.stone()),
                       (3.59, 1.52, .18, BASALT), (3.73, 1.67, .14, BRONZE), (3.88, 1.8, .154, f.stone()),
                       (4.02, 1.88, .13, BASALT), (4.19, 2, .24, f.stone())]:
        block(0, y, 0, w, h, w, c)
    for s in (-1, 1):
        for q in range(3):
            x = (q - 1) * .281
            for i in range(5):
                block(x, 1.17 + i * .165, .727 * s, .254 if (q + i) % 2 else .103, .14, .09, BRONZE if q == 1 else BASALT)
            for i in range(4):
                block(x, 3.12 + i * .12, .725 * s, .149 if i % 2 else .242, .096, .11, JADE if i == 0 else BASALT)
    finish('WatchStone', .016)
    # sun carving: stacked discs, petals and a double spiral
    for r, z, d, c in [(.78, 0, .11, BASALT), (.73, .091, .08, GOLD), (.682, .117, .07, BRONZE), (.59, .151, .06, BASALT),
                       (.47, .187, .03, JADE), (.435, .23, .035, BASALT)]:
        tube((0, 0, z), (0, 0, z + d), r, r, c, 40)
    for n in range(24):
        a = pi * n / 12
        tube((.53 * cos(a), .53 * sin(a), .236), (.65 * cos(a), .65 * sin(a), .228), .029, .066 if n % 2 else .049,
             GOLD if n % 2 == 0 else SAND, 5)
    f.path([(.037 * i * .167 * cos(.198 * i), .037 * i * .167 * sin(.198 * i), .28) for i in range(1, 66)], .038, GOLD, 7)
    finish('SunRelief')
    for s in (-1, 1):
        for i in range(7):
            block(s * (2.5 - max(i - 3, 0) * .13), .39 + i * .751, 0, 1.29, .74, 1.26, f.stone())
        for y, w in [(.12, 1.86), (.39, 1.54), (.63, 1.37), (3.52, 1.45), (3.73, 1.7), (3.92, 1.58)]:
            block(2.5 * s, y, 0, w, .19 if y > .15 else .36, w, f.stone() if y != .63 else BRONZE)
        for z in (-.714, .714):
            for j in range(6):
                y = .94 + j * .414
                block(2.5 * s, y, z, .88, .35, .105, BASALT)
                for i in (-1, 0, 1):
                    block(2.5 * s + .29 * i, y + (1 if (i + j) % 2 == 0 else -1) * .051, z * 1.072, .17, .19, .13,
                          SAND if i else JADE)
    for j in range(3):
        for i in range(-3, 4):
            block(i * (1.015 - .098 * j), 5.52 + .53 * j, 0, 1 - .098 * j, .51, 1.61 - .18 * j, f.stone())
    for h in [5.28, 5.91, 6.86]:
        block(0, h, 0, 7.37 if h < 6 else 6.12, .2, 1.75, BASALT)
    for j in range(-8, 9):
        block(.373 * j, 5.55, .84, .289, .32, .085, GOLD if j % 3 == 0 else RED)
    finish('Lintel', .029)
    # banded urn
    for y, r, y2, r2, c in [(0, .165, .27, .35, BRONZE), (.27, .35, .46, .368, RED), (.46, .37, .507, .36, GOLD),
                            (.507, .36, .61, .296, BASALT), (.61, .296, .677, .187, RED), (.677, .187, .827, .168, BRONZE),
                            (.82, .19, .88, .201, SAND), (.88, .157, .886, .15, '2A1914')]:
        tube((0, y, 0), (0, y2, 0), r, r2, c, 20)
    for s in (-1, 1):
        f.path([(s * .3, .56, 0), (s * .425, .64, 0), (s * .419, .74, 0), (s * .32, .794, 0), (s * .184, .757, 0)], .032, SAND)
    finish('Vessel', smooth=True)


def creatures(f):
    """Rays, birds, iguana and storm spirit."""
    vertex, tube, orb, finish = f.vertex, f.tube, f.orb, f.finish
    for body, accent, name in [('306888', '75FFF1', 'Dreamray'), ('112938', '53CFC6', 'LaughingRay')]:
        for s in (-1, 1):
            i = len(f.verts)
            for q in range(25):
                u = q / 24
                for j in range(9):
                    v = j / 8
                    p = .65 + 1.7 * sin(u * pi * .55)
                    z = (v - .52) * 2.03 * (1 - u) ** 1.37 + .89 * u ** 1.24
                    vertex((s * (.04 + u * 1.96), .13 * sin(v * pi) + .241 * sin(u * pi * 2 - .3) * u + .46 * u * u, z))
                    if j > 0 and q > 0:
                        n = i + q * 9 + j
                        f.face([n - 10, n - 9, n, n - 1], accent if j == 1 or j == 8 or q > 22 else body)
            for j in range(3):
                orb(.17 * s, .16, -.686 + j * .056, .077, .068, .076, accent)
            tube((.21 * s, .089, -.68), (.32 * s, .19, -1.37), .13, .042, body)
            for j in range(24):
                t = j / 24
                orb(s * (.28 + t * 1.1), .14 + .31 * t * t, .21 * sin(t * 12) + t * .45, .021, .022, .02, accent, 6)
        for j in range(12):
            u = j / 12
            tube((.31 * u * u, .094 + .22 * u, .51 + 2.4 * u),
                 (.31 * (u + .084) ** 2, .094 + .22 * (u + .084), .51 + 2.4 * (u + .084)),
                 .089 * (1 - u) + .009, .089 * (1 - u - .084) + .009, body)
            for sign in (-1, 1):
                orb(sign * (.28 + u * .578), .261 - .095 * u, -.431 + .68 * u, .018, .023, .033, accent, 7)
        for sign in (-1, 1):
            orb(sign * .21, .206, -.55, .055, .036, .084, 'D5FFDB')
            orb(sign * .21, .229, -.564, .028, .023, .042, '11232A')
        orb(0, .116, -.021, .41, .2, .95, body, 24)
        finish(name, smooth=True)
    for long, body, accent, beak, name in [(True, 'A0C8CD', 'E0F8F3', 'C49453', 'MistHeron'),
                                           (False, 'C63319', 'FFB436', '171E1A', 'Macaw'),
                                           (False, 'FA980B', 'FFF3A0', '813237', 'Sunbird')]:
        orb(0, .21, 0, .145, .173, .41, body, 16)
        if long:
            for q in range(16):
                u = q / 16
                orb(0, .235 + .48 * u, -.21 - .09 * u - .113 * sin(u * 7.51), .068, .104, .081, accent, 12)
            for dx in (-1, 1):
                tube((.062 * dx, .711, -.48), (.12 * dx, .718, -.118), .048, .001, body)
            for s in (-1, 1):
                tube((s * .073, .13, .11), (s * .087, .02, .61), .032, .014, beak)
        y, z = (.732, -.518) if long else (.32, -.32)
        orb(0, y, z, .13, .142, .162, body)
        for s in (-1, 1):
            orb(s * .112, y + .022, z - .065, .031, .032, .037, '191B21')
            orb(s * .136, y + .033, z - .075, .007, .008, .009, 'F0FCB6', 8)
            for j in range(4):
                tube((s * .043, .21, .228), (s * (.022 + .03 * j), .154 - j * .048, .62 + j * .116), .068, .008,
                     accent if j % 2 else body)
        tube((0, y - .022, z - .119), (0, y - (.075 if long else .123), z - (.5 if long else .246)), .085, .007, beak)
        finish(name, smooth=True)
        for j in range(12):
            u = j / 11
            tube((.04, 0, -.183 + .308 * u), (.99 - u * u * .49, .117 * cos(pi * u), -.207 + .95 * u), .118, .018,
                 accent if j < 3 else '245682' if name == 'Macaw' else body)
        finish(name + 'Wing', smooth=True)
    orb(0, .164, .021, .134, .126, .334, '65744A', 18)
    orb(0, .193, -.356, .116, .119, .163, '738351')
    for s in (-1, 1):
        orb(.09 * s, .228, -.398, .031, .028, .032, '271C13')
        for u in (-.171, .164):
            f.path([(.078 * s, .123, u), (.195 * s, .085, u + .065), (.28 * s, .019, u - .076)], .026, '708752')
    for i in range(20):
        tube((0, .24, .024 * i - .25), (0, .36 - i * .006, i * .024 - .195), .03, .001, '9A873E')
    tube((0, .13, .234), (0, .047, .942), .09, .007, '5D6948')
    finish('Iguana', smooth=True)
    for s in (-1, 1):
        orb(s * .296, .16, -.441, .15, .081, .167, 'FFFBC6')
        tube((.21 * s, .21, -.27), (1.03 * s, .53, 1.08), .127, .014, VERDIGRIS)
        for i in range(9):
            tube((.21 * s, .14, .038 * i), ((.768 + .094 * sin(i * .32)) * s, .043 + .13 * i, .89 + .032 * i), .17, .017,
                 JADE if i % 2 else GOLD)
    orb(0, 0, 0, .48, .428, .745, '0C7275', 24)
    orb(0, -.11, -.61, .339, .283, .437, '30978D', 22)
    finish('StormHerald', smooth=True)


def regalia(f):
    """Crest, mantle, flowers and banner."""
    vertex, tube, orb, finish, rnd = f.vertex, f.tube, f.orb, f.finish, f.random
    for i in range(5):
        n, u = len(f.verts), (i - 2) * .051
        for q in range(14):
            t = q / 13
            h = .17 - t * .39 + .058 * sin(pi + 4 * t) - i * .017
            for j in range(3):
                vertex((.062 + t * .27 + u, h + (j - 1) * sin(pi * t) ** .64 * .042, .097 + .195 * t + u * .35 + (j == 1) * .009))
                if q > 0 and j > 0:
                    a = n + q * 3 + j
                    f.face([a - 4, a - 3, a, a - 1], ['B32718', 'ED5724', 'C44516', '1A969B', 'D4A669'][i] if q < 11 else 'EEA74F',
                           back=True)
        tube((.062 + u, .173, .104 + u * .35), (.321 + u, -.24 - i * .017, .29 + u * .35), .003, .001, '772719')
        orb(.065 + u, .123, .153, .025, .022, .022, JADE if i % 2 else GOLD)
    finish('Crest', smooth=True)
    first = len(f.verts)
    for j in range(20):
        v = j / 19
        for i in range(25):
            u = i / 24
            ang = (u - .5) * pi * 1.12
            x = (.31 - .078 * v) * sin(ang)
            y = .45 + .079 * v - .16 * abs(x) + .056 * cos(pi * u) - .56 * v * (1 - .26 * abs(ang))
            z = .024 + (.23 + .137 * v) * cos(ang) + .016 * sin(u * 29 + v * 5)
            n = vertex((x, y, z))
            if j > 0 and i > 0:
                c = ['822518', '982C14', 'B43319', 'A52C17'][(i + j) % 4]
                if j in (3, 13, 17, 19) or i in (2, 23):
                    c = GOLD
                if j in (4, 12, 18) or i in (3, 22):
                    c = '572117'
                if j in (14, 15, 16) and (i + j) % 3:
                    c = SAND if (i + j) % 3 == 1 else JADE
                f.face([n - 26, n - 25, n, n - 1], c)
    for i in range(23):
        px, py, pz = f.verts[first + 19 * 25 + i]
        tube((px, pz, -py), (px, pz - .096 - rnd.random() * .07, -py + .043), .009, .007, BRONZE if i % 2 else SAND, 6)
    finish('Mantle', smooth=True)
    for m in range(4):
        x = (m - 1.5) * .09
        y, z = .6 * (1 + .27 * sin(m * 2)), .2 * cos(m)
        tube((0, 0, 0), (x, y, z), .012, .007, '375022', 5)
        for j in range(7):
            a, u = j * 2.399, j / 7
            xx, zz, dy = .174 * cos(a), .174 * sin(a), .19 if j > 2 else .09
            tube((x, y * u + .06, z), (x + xx, y * u + dy, z + zz), .046, .002, 'CB3519' if j > 3 else '387030', 5)
            if j > 3:
                tube((x + xx, y * u + dy, z + zz), (x + xx * 1.19, y * u + dy + .058, z + zz * 1.19), .019, .001, 'FFAD15')
    finish('Flowers', smooth=True)
    for q in range(3):
        for x in range(-2, 3):
            f.block(x * .215, .92 + q * .204, 0, .186, .172, .125, JADE if (x + q) % 2 else GOLD)
    tube((0, 0, 0), (0, 2.8, 0), .09, .057, '5F3920')
    for j in range(22):
        v = j / 21
        for i in range(11):
            u = i / 10
            n = vertex(((u - .5) * .79 * (1 - .067 * v), 2.7 - v * (1.23 + abs(u - .5) * .52),
                        .11 + (.26 * sin(5 * v) + .088 * sin(11 * u)) * v))
            if i > 0 and j > 0:
                c = '9D291E'
                if j in (2, 6, 18, 20) or i in (1, 10) or abs(i - 5) + abs(j - 12) in (2, 4):
                    c = 'FBBC4D'
                f.face([n - 12, n - 11, n, n - 1], c)
    finish('Banner', smooth=True)


def figure(f):
    """guardian.py: wind-blown hair and braids in head coordinates, and the second cloth rest mesh."""
    vertex, tube, rnd = f.vertex, f.tube, f.random
    for i in range(0, 63, 3 if f.lite else 1):
        u = (i - 31) / 31
        t = rnd.uniform(-.093, .075)
        seed = rnd.uniform(0, 6.28)
        back = .12 + rnd.uniform(.004, .027)
        start = len(f.verts)
        dye = rnd.choice(['241614', '291B16', '190F0C', '281D17', '120F0D', '27191B'])
        for j in range(14):
            v = j / 13
            x = .128 * u + sin(v * 6 + seed) * .019 + .011 * v + v * v * (.218 + .086 * u)
            y = .158 - (.733 + t) * v - .018 * abs(u)
            z = .087 + .136 * sin(v * 1.79) + .013 * cos(seed + v * 9) + back * .349 - .086 * u * u + .12 * v + .07 * v * v
            r = (.011 + rnd.uniform(0, .004)) * (1 - .93 * v * v * v)
            for q in range(4):
                vertex((x + cos(q * pi * .5) * r, y, z + sin(q * pi * .5) * r))
        for j in range(13):
            for q in range(4):
                p, o = start + j * 4 + q, start + j * 4 + (q + 1) % 4
                f.face([p, o, o + 4, p + 4], dye)
    for s in (-1, 1):
        for q in range(19):
            v = q / 19
            f.orb(.125 * s + v * .078 * sin(v * 3.4) + v * v * .2 + .009 * cos(q * pi), .139 - v * .638,
                  .079 + .23 * sin(v * 1.6) + .11 * v, .022, .027, .019,
                  '341F17' if q < 15 else ['FFD373', '2C9386', 'C74924', 'F2EABE'][q - 15], 6)
    f.finish('Hairfall', smooth=True)
    start = len(f.verts)
    for j in range(35):
        t = j / 34
        for i in range(49):
            u = i / 48
            a = (u - .5) * 3.64
            y = .472 + .044 * cos(pi * u) + .056 * sin(u * 7.8) - t * (.52 - .16 * abs(a)) - .081 * abs(a)
            x = (.35 - .062 * t) * sin(a)
            z = (.021 + (.256 + .09 * t) * cos(a) + .012 * sin(u * 43 + t * 4) + .022 * cos(t * 22 + u * 7)
                 + .013 * sin(t * 53 + u * 22))
            n = vertex((x, y, z))
            if i > 0 and j > 0:
                c = ['A7321A', 'A6311A', 'AC351C', 'AE3A20'][(i + j) % 4]
                if j in (1, 6, 22, 23, 32) or i in (2, 47):
                    c = 'C67D36'
                if j in (8, 19, 21, 24, 31, 34) or i in (3, 46):
                    c = '741E13'
                if 24 < j < 31:
                    line = min((i + 1) % 8, 8 - (i + 1) % 8) + abs(j - 27)
                    c = {3: SAND, 1: 'DD9537', 0: JADE}.get(line, c)
                if 12 < i < 34 and j in (11, 12, 13, 14) and (i + j) % 4 < 2:
                    c = '6C281D'
                f.face([n - 50, n - 49, n, n - 1], c, back=True)
    for q in range(1, 48, 2):
        x, z, y = f.verts[start + 34 * 49 + q]
        length = rnd.uniform(.037, .084)
        tube((x, y, -z), (x + .016, y - length, -z + .026), .006, .004, BRONZE if q % 4 == 1 else '823C1E', 5)
    f.finish('Shawl', smooth=True)


def build(lite):
    f = Forge(lite)
    for piece in (shrine, creatures, regalia, figure):
        piece(f)
    return f.parts


# float positions and colours at the nodes' own origin, as shipped: the game derives its stone UVs from the raw positions
PLAIN = {'meshopt': True, 'quantize': 'none', 'attrs': False}  # lossless; the game's loader has the meshopt decoder
# budgets: the shipped files have 73952 and 28414 triangles, 5095 and 1173 KB
for _name, _lite, _tris, _cap in (('sovereign', False, 73952, 5095), ('sovereign-lod', True, 28414, 1173)):
    k.asset(_name, tris=_tris, lod=[], ground=None, cap_kb=_cap, export=PLAIN)(lambda lite=_lite: build(lite))
