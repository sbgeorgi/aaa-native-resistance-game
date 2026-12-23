"""Mesoamerican vegetation, a port of tools/forge-flora.py: the 60 species of lib/flora_species.py.
kiln run flora.py -o ../../out/tideborn/flora builds specimens/<species>__01..05 (full detail), pack-<habitat> (all
variants, thinner), catalog.json and the four lab plates <species>.png (the game keeps those in plates/; pack-coast
writes the catalog and the plates).
Same seeds and draw order as the original, so the plants are the same plants. Vertex colours, no textures; vertex
normals, polygon splits and both faces of every tube end as the original ships them."""
import json
import math
import os

import numpy as np
import kiln as k
from flora_plate import plate
from flora_species import SPECIES

TAU = math.tau
Z = np.array((0.0, 0.0, 1.0))
VARIANTS = 5
HABITATS = ('coast', 'rainforest', 'cloud', 'dry')
PLATES = ('red-mangrove', 'orange-heliconia', 'white-nun-orchid', 'red-frangipani')
FLOWERING = ('geiger-tree', 'red-frangipani', 'pink-trumpet-tree', 'buttercup-tree', 'holywood', 'poas-magnolia', 'mountain-almond')


def sha256(data):
    """First two words of SHA-256 of one short block: the original seeds each plant with them."""
    def rot(x, n):
        return (x >> n | x << 32 - n) & 0xffffffff
    primes = [n for n in range(2, 312) if all(n % d for d in range(2, int(n ** .5) + 1))]
    frac = lambda x: int((x % 1) * 4294967296)
    block = data + b'\x80' + bytes(55 - len(data)) + (len(data) * 8).to_bytes(8, 'big')
    w = [int.from_bytes(block[i:i + 4], 'big') for i in range(0, 64, 4)]
    for i in range(16, 64):
        a, b = w[i - 15], w[i - 2]
        w.append((w[i - 16] + (rot(a, 7) ^ rot(a, 18) ^ a >> 3) + w[i - 7] + (rot(b, 17) ^ rot(b, 19) ^ b >> 10)) & 0xffffffff)
    h0 = [frac(p ** .5) for p in primes[:8]]
    a, b, c, d, e, f, g, h = h0
    for i, p in enumerate(primes[:64]):
        t1 = h + (rot(e, 6) ^ rot(e, 11) ^ rot(e, 25)) + (e & f ^ (0xffffffff ^ e) & g) + frac(p ** (1 / 3)) + w[i]
        t2 = (rot(a, 2) ^ rot(a, 13) ^ rot(a, 22)) + (a & b ^ a & c ^ b & c)
        a, b, c, d, e, f, g, h = (t1 + t2) & 0xffffffff, a, b, c, (d + t1) & 0xffffffff, e, f, g
    return (h0[0] + a) & 0xffffffff, (h0[1] + b) & 0xffffffff


class Random:
    """CPython's random.Random for a 64-bit seed (MT19937): kiln's integers are signed, so half the seeds do not fit."""

    def __init__(self, hi, lo):
        key = (lo, hi) if hi else (lo,)
        s = [19650218]
        for i in range(1, 624):
            s.append((1812433253 * (s[i - 1] ^ s[i - 1] >> 30) + i) & 0xffffffff)
        i, j = 1, 0
        for n in range(624 + 623):
            x = s[i - 1] ^ s[i - 1] >> 30
            if n < 624:
                s[i] = ((s[i] ^ x * 1664525) + key[j] + j) & 0xffffffff
                j = (j + 1) % len(key)
            else:
                s[i] = ((s[i] ^ x * 1566083941) - i) & 0xffffffff
            i += 1
            if i >= 624:
                s[0], i = s[623], 1
        s[0] = 0x80000000
        self.s, self.i = s, 624

    def word(self):
        s = self.s
        if self.i == 624:
            for n in range(624):
                y = s[n] & 0x80000000 | s[(n + 1) % 624] & 0x7fffffff
                s[n] = s[(n + 397) % 624] ^ y >> 1 ^ (y & 1) * 0x9908b0df
            self.i = 0
        y = s[self.i]
        self.i += 1
        y ^= y >> 11
        y ^= y << 7 & 0x9d2c5680
        y ^= y << 15 & 0xefc60000
        return y ^ y >> 18

    def random(self):
        a, b = self.word() >> 5, self.word() >> 6
        return (a * 67108864 + b) * (1.0 / 9007199254740992)

    def uniform(self, a, b):
        return a + (b - a) * self.random()


assert sha256(b'abc') == (0xba7816bf, 0x8f01cfea)
_check = Random(0xf1234567, 0x89abcdef)
assert (_check.random(), _check.random()) == (0.26891886813836285, 0.879747361945983)


def unit(v):
    n = math.sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2])
    return v / n if n else v


def cross(a, b):
    return np.array((a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]))


def radial(theta):
    return np.array((math.cos(theta), math.sin(theta), 0.0))


def ears(xy):
    """Triangles of a counter-clockwise polygon, cut ear by ear evenly around it as the original's exporter cuts a tube end
    (a fan from one corner shades differently)."""
    def turn(a, b, c):
        return (xy[b][0] - xy[a][0]) * (xy[c][1] - xy[a][1]) - (xy[b][1] - xy[a][1]) * (xy[c][0] - xy[a][0])

    left, tris, at, back = list(range(len(xy))), [], 0, False
    while len(left) > 3:
        m = len(left)
        for step in range(m):
            i = (at - step if back else at + step) % m
            a, b, c = left[i - 1], left[i], left[(i + 1) % m]
            if turn(a, b, c) > 0 and not any(turn(a, b, q) >= 0 and turn(b, c, q) >= 0 and turn(c, a, q) >= 0 for q in left if q not in (a, b, c)):
                break
        tris.append((a, b, c))
        del left[i]
        m -= 1
        # go on two corners further, turning round at a reflex one
        j = (i - 2) % m if back else (i + 1) % m
        if turn(left[j - 1], left[j], left[(j + 1) % m]) <= 0:
            j, back = (i % m if back else (i - 1) % m), not back
        at = j
    return tris + [tuple(left)]


def split(p, quads):
    """Two triangles per quad, across the first and third corner unless that folds (the exporter's rule)."""
    q = p[quads]
    d = q[:, 2] - q[:, 0]
    fold = (np.cross(q[:, 1] - q[:, 0], d) * np.cross(q[:, 3] - q[:, 0], d)).sum(1) > 0
    return np.concatenate((quads[~fold][:, (0, 1, 2)], quads[~fold][:, (0, 2, 3)], quads[fold][:, (0, 1, 3)], quads[fold][:, (1, 2, 3)]))


def vertex_normals(p, polys):
    """Smooth normals weighted by each corner's angle alone, taken on the polygons before they are cut (the original's rule;
    kiln's own also weights by area, which darkens long thin tubes). polys: one (faces x corners) array per corner count."""
    total = np.zeros((len(p), 3))
    for f in polys:
        q = p[f]
        ahead, behind = np.roll(q, -1, 1), np.roll(q, 1, 1)
        normal = np.cross(q, ahead).sum(1)
        normal /= np.maximum(np.linalg.norm(normal, axis=1), 1e-20)[:, None]
        a, b = ahead - q, behind - q
        cos = (a * b).sum(2) / np.maximum(np.linalg.norm(a, axis=2) * np.linalg.norm(b, axis=2), 1e-20)
        np.add.at(total, f, normal[:, None, :] * np.arccos(cos.clip(-1, 1))[:, :, None])
    length = np.linalg.norm(total, axis=1)
    total[length == 0] = Z  # points around the leaf holes that no face uses
    return total / np.where(length == 0, 1.0, length)[:, None]


class Plant:
    def __init__(self, spec, variant, lod):
        sid, _, _, _, self.form, height, leaf, accent = spec
        self.flowering = sid in FLOWERING
        self.r = Random(*sha256(f'{sid}|{variant}|Mesoamerica-2'.encode()))
        self.lod, self.variant = lod, variant
        self.height = height * self.r.uniform(.83, 1.18)
        self.width_scale = self.r.uniform(.83, 1.16)
        self.phase = self.r.random() * TAU
        self.green, self.bloom = k.hex(leaf), k.hex(accent)
        self.bark = k.hex(('#524131', '#594434', '#75503c', '#695c47', '#493e34')[variant - 1])
        # foliage, bark: points, colours, polygons by corner count, cut tube ends, point count
        self.parts = [[[], [], {}, [], 0], [[], [], {}, [], 0]]
        self.ends = {}

    def add(self, mat, p, hue, tone, polys, ends=()):
        """polys: (faces x corners) arrays of point numbers; ends: the triangles of those with five corners or more."""
        part = self.parts[mat]
        n = part[4]
        part[0].append(p)
        part[1].append(np.minimum(1.0, hue * tone[:, None]))
        for f in polys:
            part[2].setdefault(f.shape[1], []).append(f + n)
        part[3].extend([f + n for f in ends])
        part[4] = n + len(p)

    def end_cuts(self, sides):
        """The triangles of a tube's two ends (first ring turned over, last ring): one ring shape per plant and side count."""
        if sides not in self.ends:
            a = np.arange(sides) * (TAU / sides)
            r = 1 + .1 * np.sin(a * 5 + self.phase)
            x, y = (r * np.cos(a)).tolist(), (r * np.sin(a)).tolist()
            turned = np.arange(sides)[::-1]
            first = turned[np.array(ears([(x[j], -y[j]) for j in range(sides - 1, -1, -1)]))]
            self.ends[sides] = first, np.array(ears([(x[j], y[j]) for j in range(sides)]))
        return self.ends[sides]

    def tube(self, points, radii, hue=None, sides=None, wood=True):
        hue = self.bark if hue is None else hue
        sides = sides or (5 if self.lod else 9)
        a = np.arange(sides) * (TAU / sides)
        j = np.arange(sides)
        flute = 1 + .1 * np.sin(a * 5 + self.phase)
        rings, tones = [], []
        for i, p in enumerate(points):
            tangent = unit(points[min(i + 1, len(points) - 1)] - points[max(0, i - 1)])
            u = unit(cross(tangent, Z if abs(tangent[2]) < .84 else np.array((1.0, 0.0, 0.0))))
            v = unit(cross(tangent, u))
            ring = u * np.cos(a)[:, None] + v * np.sin(a)[:, None]
            rings.append(p + ring * (radii[i] * flute)[:, None])
            tones.append(.77 + .25 * (j % 3) / 2 + .17 * ((i + j) % 2))
        low = np.arange(len(points) - 1)[:, None] * sides
        quads = np.stack((low + j, low + (j + 1) % sides, low + (j + 1) % sides + sides, low + j + sides), 2).reshape(-1, 4)
        last = (len(points) - 1) * sides
        first, final = self.end_cuts(sides) if sides > 4 else (None, None)
        self.add(int(wood), np.concatenate(rings), hue, np.concatenate(tones),
                 (quads, np.arange(sides)[None, ::-1], np.arange(last, last + sides)[None]), (first, final + last) if sides > 4 else ())

    def blade(self, start, direction, length, width, lift=.28, curl=.29, hue=None, hole=False, stiff=False):
        hue = self.green if hue is None else hue
        n = 4 if self.lod else 9
        sides = 3 if self.lod or not hole else 5
        axis = unit(direction)
        side = unit(cross(axis, Z))
        if side.dot(side) < .001:
            side = np.array((0.0, 1.0, 0.0))
        crest = unit(cross(side, axis))
        tint = self.r.uniform(.73, 1.32)
        t = np.repeat(np.arange(n + 1) / n, sides)
        i = np.repeat(np.arange(n + 1), sides)
        x = np.tile(np.arange(sides) / (sides - 1) * 2 - 1, n + 1)
        belly = np.maximum(.012, np.sin(math.pi * t).clip(0, 1) ** (.62 if stiff else 1.04))
        saw = 1.0 if self.lod else np.where(i % 2 == 0, 1.04, .94)
        midrib = 1 - np.abs(x)
        p = (start + axis * (length * t)[:, None] + Z * ((lift * t - curl * t * t) * length)[:, None]
             + side * (x * width * belly * saw)[:, None] + crest * ((midrib - .3 * np.abs(x)) * width * .35 * belly)[:, None])
        tone = tint * (.65 + .26 * midrib + .19 * t + .11 * np.sin(t * 15 + x))
        faces = []
        for row in range(1, n + 1):
            for j in range(1, sides):
                if not (hole and not self.lod and 3 <= row <= 7 and (row + j) % 4 == 2 and j in (1, 4)):
                    q = row * sides + j
                    faces.append((q - sides - 1, q - sides, q, q - 1))
        self.add(0, p, hue, tone, (np.array(faces),))

    def corolla(self, center, size, angle=0, petals=5):
        for j in range(petals):
            a = angle + TAU * j / petals
            self.blade(center, radial(a) + Z * .10, size, size * .36, .34, .06, self.bloom, stiff=True)
        self.tube([center, center + Z * size * .36], [size * .16, size * .10], k.hex('#edbd59'), 5, False)

    def model(self):
        r, h, form, lod = self.r, self.height, self.form, self.lod
        span = self.width_scale
        root = np.array((0.0, 0.0, -.025))
        az = self.phase
        if form in ('canopy', 'kapok', 'mangrove', 'conifer'):
            spread = {'canopy': .37, 'kapok': .50, 'mangrove': .42, 'conifer': .19}[form] * span
            top = Z * (h * .89) + radial(az) * h * .065
            self.tube([root, Z * h * .17, Z * h * .43 + radial(az) * h * .038, top], [h * .045, h * .032, h * .023, h * .004])
            if form in ('mangrove', 'kapok'):
                for n in range((5 if lod else 9) if form == 'mangrove' else 5):
                    d = radial(az + n * 2.399)
                    self.tube([Z * h * (.28 if form == 'mangrove' else .18), d * h * .12 + Z * h * .08, d * h * r.uniform(.18, .31) - Z * .02], [h * .021, h * .014, h * .004])
            limbs = (7 if lod else 13) + self.variant % 3
            for n in range(limbs):
                v = n / max(1, limbs - 1)
                d = radial(az + n * 2.399)
                a = Z * h * (.41 + v * .38)
                reach = spread * h * (.99 - v * .64) * r.uniform(.88, 1.18)
                b = a + d * reach * .52 + Z * h * r.uniform(.07, .16)
                c = b + d * reach * .48 + Z * h * r.uniform(.025, .115)
                self.tube([a, b, c], [h * .014, h * .008, h * .002])
                for j in range((10 if lod else 23) + int(v * 3)):
                    d2 = radial(az + n * .97 + j * 2.399)
                    p = b + (c - b) * r.uniform(.02, 1.16) + d2 * reach * r.uniform(0, .5) + Z * h * r.uniform(-.06, .07)
                    scale = h * r.uniform(.060, .108) * (1.25 if lod else .92) * (1 - v * .27)
                    if form == 'conifer':
                        self.blade(p, d2 + Z * .12, scale * 1.2, scale * .18, .27, .21, stiff=True)
                    else:
                        self.blade(p, d2 + Z * r.uniform(-.47, .56), scale, scale * (.46 if form == 'mangrove' else .36), .16, .24)
                    if j % (5 if lod else 9) == 0 and self.flowering:
                        self.corolla(p + Z * h * .018, h * .014, az + j)
        elif form in ('palm', 'fan', 'treefern', 'fern', 'cycad'):
            tree = form in ('palm', 'fan', 'treefern')
            head = Z * (h * (.86 if form == 'palm' else .77) if tree else .12 * h) + radial(az) * (h * .09 if tree else 0)
            if tree:
                segments = 7 if lod else 17
                lean = math.hypot(head[0], head[1])
                self.tube([Z * head[2] * i / segments + radial(az) * lean * (i / segments) ** 1.7 for i in range(segments + 1)],
                          [h * (.021 - .009 * i / segments) * (1.09 if i % 2 else .99) for i in range(segments + 1)])
            count = (7 if lod else 12) + self.variant % 3
            for n in range(count):
                d = radial(az + n * 2.399)
                perp = cross(d, Z)
                length = h * (r.uniform(.29, .46) if tree else r.uniform(.7, 1.05)) * span
                rise = r.uniform(.56, .96) if not tree else r.uniform(.31, .76)
                droop = r.uniform(.42, .77)
                edge = lambda t: head + d * (length * t) + Z * (length * (rise * t - droop * t * t))
                self.tube([edge(i / 6) for i in range(7)], [length * (.019 - .017 * i / 6) for i in range(7)], self.green, 5, False)
                if form == 'fan':
                    for f in range(7 if lod else 13):
                        angle = az + n * 2.399 + (f / (6 if lod else 12) - .5) * 2.37
                        self.blade(edge(.47), radial(angle) + Z * .13, length * (.46 + .16 * math.sin(f * .31)), length * .06, .21, .15, stiff=True)
                else:
                    pairs = (7 if lod else 17) + (0 if form in ('palm', 'cycad') else 2)
                    for j in range(pairs):
                        t = .13 + .84 * j / pairs
                        f = length * math.sin(t * math.pi) ** .79 * (.33 if form in ('palm', 'treefern') else .27)
                        for kside in (-1, 1):
                            self.blade(edge(t), d * .36 + perp * kside + Z * (-.3 if tree else .08), f, f * (.19 if form == 'palm' else .28), .05, .27)
        elif form in ('cactus', 'pad'):
            for n in range(4 + self.variant):
                d = radial(az + n * 2.399)
                segment = h * r.uniform(.45, 1.)
                a = root + d * h * .045
                b = d * h * r.uniform(.08, .25) + Z * segment * .46
                c = b + d * h * .045 + Z * segment * .55
                if form == 'cactus':
                    self.tube([a, b, c, c + Z * h * .014], [h * .025, h * .039, h * .035, h * .013], self.green, 8 if lod else 16, False)
                    if not lod:
                        for j in range(9):
                            out = radial(az + j * 2.399)
                            base = b + (c - b) * ((j + 1) / 11) + out * h * .036
                            self.tube([base, base + out * h * .02 + Z * h * .008], [h * .003, h * .0005], self.bloom, 3, False)
                else:
                    self.blade(a, d + Z * .9, segment * .6, h * .12, .06, .08, self.green, stiff=True)
                    self.blade(b, d * .42 + Z * .82, segment * .61, h * .12, .15, .08, self.green, stiff=True)
                    self.blade(b, cross(d, Z) * .65 + Z * .85, segment * .52, h * .093, .15, .08, self.green, stiff=True)
                if n % 3 == 0:
                    self.corolla(c, h * .074, az + n * 1.2)
        else:
            count = (8 if lod else 16) + self.variant % 3
            for n in range(count):
                d = radial(az + n * 2.399)
                length = h * r.uniform(.51, .96) * span
                a = d * h * r.uniform(.01, .17) + Z * h * .035
                if form in ('heliconia', 'orchid', 'flower', 'aroid'):
                    b = d * h * .20 + Z * h * (.36 + .03 * n + r.uniform(0, .1))
                    self.tube([a, b], [h * .010, h * .004], self.green, 5, False)
                    self.blade(b, d + Z * .44, length * .63, length * (.26 if form == 'aroid' else .16), .43, .14, hole=form == 'aroid')
                elif form == 'creeper':
                    b = a + d * length * 1.65 + Z * h * .28
                    self.tube([a, b], [h * .018, h * .006], self.green, 4, False)
                    for node in range(1, 5):
                        self.blade(a + (b - a) * (node / 4), cross(d, Z) * ((-1) ** node) + Z * .24, length * .42, length * .18, .21, .1)
                    if n % 3 == 0:
                        self.corolla(b, h * .19, az + n)
                else:
                    grass = form == 'grass'
                    self.blade(a, d * .48 + Z * (.9 if grass else .58), length, length * (.023 if grass else .10 if form == 'agave' else .16), .56, .37, stiff=form == 'agave')
                    if grass and n % 3 == 0:
                        seed = a + d * .16 * h + Z * length
                        self.tube([a, seed], [h * .013, h * .004], self.green, 4, False)
                        for j in range(5):
                            self.blade(seed + Z * h * .036 * j, d + Z * .22, h * .12, h * .025, .1, .15, self.bloom)
            if form in ('rosette', 'orchid', 'heliconia', 'flower'):
                for n in range(1 + (self.variant % 3)):
                    d = radial(az + n * 2.399)
                    at = d * h * .24 + Z * h * r.uniform(.68, .99)
                    self.tube([root, at * .52, at], [h * .018, h * .009, h * .004], self.green, 5, False)
                    if form == 'heliconia':
                        for j in range(5 + self.variant % 2):
                            self.blade(at - Z * h * .072 * j, d * ((-1) ** j) + Z * .14, h * (.26 + .03 * j), h * .068, .31, .17, self.bloom, stiff=True)
                    else:
                        for j in range(3 if lod else 6):
                            self.corolla(at - Z * h * .068 * j + d * h * .04 * j, h * (.085 if form == 'orchid' else .095), az + j)

    def surfaces(self):
        """The finished plant: (wood, points, triangles, normals, colours) for the leaves and for the bark."""
        self.model()
        out = []
        for wood, (p, col, polys, ends, n) in enumerate(self.parts):
            if not n:
                continue
            p = np.concatenate(p)
            polys = {size: np.concatenate(f) for size, f in polys.items()}
            tris = ends + [polys[3]] if 3 in polys else ends
            tris = np.concatenate(tris + [split(p, polys[4])] if 4 in polys else tris)
            out.append((wood, p, tris, vertex_normals(p, polys.values()), np.concatenate(col)))
        return out


def node(surfaces):
    """One node: a primitive for the two-sided leaves and one for the bark."""
    out = None
    for wood, p, tris, normal, col in surfaces:
        m = k.mesh(p, tris)
        m['normal'] = normal
        m['col'] = col
        m.mat = BARK if wood else LEAF
        out = m if out is None else out + m
    # as given: a reduced mesh would lose the normals; no culling, since faces inside a junction show at a distance
    return k.Part(out, low='same', cull=False)


def lab_plate(spec):
    wood, p, tris, normal, col = zip(*Plant(spec, 1, False).surfaces())
    first = np.cumsum([0] + [len(x) for x in p])
    picture = plate(np.concatenate(p), np.concatenate([t + first[i] for i, t in enumerate(tris)]), np.concatenate(normal),
                    np.concatenate(col), np.concatenate([np.full(len(x), .86 if w else .49) for w, x in zip(wood, p)]))
    # where the game loads them from
    k.image_save(f"{k.profile['out']}/plates/{spec[0]}.png", picture)


LEAF = k.Mat(base=k.attr('col', 3), rough=.49, to='vertex', sided=True, name='Foliage pigment')
BARK = k.Mat(base=k.attr('col', 3), rough=.86, to='vertex', name='Fiber / Bark')
# positions in 16 bit, as they ship
BUILD = dict(lod=[], ground=None, export={'quantize': 'all'})


def specimen(spec, variant):
    def build():
        return {f'{spec[0]}__{variant:02d}': node(Plant(spec, variant, False).surfaces())}
    return build


def pack(habitat):
    def build():
        if habitat == HABITATS[0]:
            catalog()
            # one after the other: rendering a plate takes about 200 MB
            for spec in SPECIES:
                if spec[0] in PLATES:
                    lab_plate(spec)
        return {f'{s[0]}__{v:02d}': node(Plant(s, v, True).surfaces()) for s in SPECIES if s[3] == habitat for v in range(1, VARIANTS + 1)}
    return build


def catalog():
    """The list the game's plant explorer reads, beside the packs."""
    species = [dict(id=i, name=name, scientific=latin, biome=biome, form=form, height=float(height), leaf=leaf, accent=accent,
                    models=[f'specimens/{i}__{v:02d}.glb' for v in range(1, VARIANTS + 1)])
               for i, name, latin, biome, form, height, leaf, accent in SPECIES]
    # a fresh copy has no out folder yet
    with open(f"{k.profile['out']}/catalog.json", 'w', encoding='utf-8') as f:
        f.write(json.dumps({'generator': 'kiln', 'variants': VARIANTS, 'habitats': list(HABITATS), 'species': species}, indent=2) + '\n')


for _spec in SPECIES:
    for _v in range(1, VARIANTS + 1):
        k.asset(f'{_spec[0]}__{_v:02d}', tris=40000, cap_kb=700, names={'file': 'specimens/{id}.glb'}, **BUILD)(specimen(_spec, _v))
for _habitat in HABITATS:
    k.asset(f'pack-{_habitat}', tris=200000, cap_kb=3500, **BUILD)(pack(_habitat))
