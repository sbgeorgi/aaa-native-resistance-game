"""Mesh kit for tools/forge_catalog (Blender 5.x Python). Everything is modelled in the game's own space, so a piece needs no fitting later:
Y up, the figure's front is -Z, metres, origin at the bone the piece rides (weapons: the grip at the origin, the tip along +Y).
Colour lives in the vertices; a model has at most six materials, one draw call each (see CLASSES)."""
import math, random
import bpy
from mathutils import Matrix, Vector, noise
from mathutils.bvhtree import BVHTree

PI, TAU = math.pi, math.tau

# Material classes: (metalness, roughness, wear = how strongly the vertex noise mottles the colour).
# acc and gem carry their colour in the material itself: gear-visual.ts swaps those two for the item's rarity colour.
CLASSES = {
    'soft': (0.0, 0.86, 0.22),  # cloth, hide, wood, bone, feather
    'gloss': (0.06, 0.32, 0.12),  # obsidian, shell, jade, lacquer
    'metal': (0.82, 0.36, 0.16),
    'acc': (0.55, 0.4, 0.0),
    'gem': (0.1, 0.18, 0.0),
    'glow': (0.0, 0.4, 0.0),
}


def lin(h):
    if not isinstance(h, str):
        return h
    h = h.lstrip('#')
    h = ''.join(c * 2 for c in h) if len(h) == 3 else h
    f = lambda c: c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return tuple(f(int(h[i : i + 2], 16) / 255) for i in (0, 2, 4))


def mix(a, b, t):
    a, b, t = lin(a), lin(b), max(0.0, min(1.0, t))
    return tuple(x + (y - x) * t for x, y in zip(a, b))


def shade(c, k):
    return tuple(min(1.0, x * k) for x in lin(c))


# Placement, in three.js order (rotation X then Y then Z in the local frame)
def M(p=(0, 0, 0), r=(0, 0, 0), s=1):
    s = (s, s, s) if isinstance(s, (int, float)) else s
    return (
        Matrix.Translation(Vector(p))
        @ Matrix.Rotation(r[0], 4, 'X')
        @ Matrix.Rotation(r[1], 4, 'Y')
        @ Matrix.Rotation(r[2], 4, 'Z')
        @ Matrix.Diagonal((*s, 1))
    )


# A frame at p whose +Y runs along d (and whose +Z leans to `z`)
def along(p, d, z=(0, 0, 1)):
    y = Vector(d).normalized()
    x = y.cross(Vector(z))
    if x.length < 1e-4:
        x = y.cross(Vector((1, 0, 0)))
    x.normalize()
    zz = x.cross(y)
    m = Matrix((x, y, zz)).transposed().to_4x4()
    m.translation = Vector(p)
    return m


class Model:
    """parts: name -> display offset and geometry. mirror: a left part drawn as the mirrored right one (shares its mesh)."""

    def __init__(self, gem='#2fb5a3', acc='#d8a94a', glow='#59e0ff', gem_glow=0.45, glow_power=1.0):
        self.parts, self.off, self.mirror = {}, {}, {}
        self.stack = [Matrix.Identity(4)]
        self.colors = {'gem': gem, 'acc': acc, 'glow': glow}
        self.power = {'gem': gem_glow * 0.6, 'glow': 0.5 + glow_power * 0.3}
        self.part('body')

    def part(self, name, off=None):
        self.cur = self.parts.setdefault(name, ([], [], [], []))  # verts, faces, colours, classes
        if off is not None or name not in self.off:  # coming back to a part keeps its place
            self.off[name] = off or (0, 0, 0)
        return self

    def at(self, *a, **k):
        m = a[0] if a and isinstance(a[0], Matrix) else M(*a, **k)
        return _Push(self, m)

    def add(self, verts, faces, col, cls='soft'):
        V, F, C, K = self.cur
        n, m = len(V), self.stack[-1]
        if isinstance(col, str):
            col = lin(col)
        flip = m.determinant() < 0
        for v in verts:
            V.append(m @ Vector(v))
            C.append(lin(col(v)) if callable(col) else col)
        for f in faces:
            f = [i + n for i in f]
            F.append(f[::-1] if flip else f)
            K.append(cls)

    # ---------- shapes ----------
    def lathe(self, prof, col, cls='soft', seg=16, sz=1.0, a0=0.0, a1=TAU, close=False):
        """Rings of (radius, y) round Y; angle 0 is +Z, PI the front. close joins the last ring to the first (a hollow wall)."""
        full = a1 - a0 >= TAU - 1e-6
        n = seg if full else seg + 1
        V, F = [], []
        for r, y in prof:
            for i in range(n):
                a = a0 + (a1 - a0) * i / seg
                V.append((r * math.sin(a), y, r * math.cos(a) * sz))
        rows = len(prof)
        for j in range(rows if close else rows - 1):
            for i in range(seg):
                a, b = j * n + i, j * n + (i + 1) % n
                c, d = ((j + 1) % rows) * n + (i + 1) % n, ((j + 1) % rows) * n + i
                F.append((a, b, c, d))
        # a point ring (radius 0) makes degenerate quads: drop the doubled corner
        out = []
        for f in F:
            g = []
            for i in f:
                if not any((Vector(V[i]) - Vector(V[k])).length < 1e-7 for k in g):
                    g.append(i)
            if len(g) > 2:
                out.append(g)
        self.add(V, out, col, cls)
        return self

    def tube(self, pts, r, col, cls='soft', seg=8, closed=False, flat=1.0, up=None):
        """A tube along a path; r is a number, a list per point or f(t). flat squashes the section along its second axis."""
        P = [Vector(p) for p in pts]
        n = len(P)
        rad = (lambda i: r(i / max(1, n - 1))) if callable(r) else ((lambda i: r[i]) if isinstance(r, (list, tuple)) else (lambda i: r))
        T = []
        for i in range(n):
            a, b = (P[i - 1], P[(i + 1) % n]) if closed else (P[max(0, i - 1)], P[min(n - 1, i + 1)])
            T.append((b - a).normalized())
        u = Vector(up) if up else (Vector((0, 0, 1)) if abs(T[0].z) < 0.9 else Vector((1, 0, 0)))
        V, F = [], []
        for i in range(n):
            u = (u - T[i] * u.dot(T[i])).normalized()
            w = T[i].cross(u)
            for k in range(seg):
                a = TAU * k / seg
                V.append(P[i] + (u * math.cos(a) * flat + w * math.sin(a)) * rad(i))
        for i in range(n if closed else n - 1):
            for k in range(seg):
                a, b = i * seg + k, i * seg + (k + 1) % seg
                c, d = ((i + 1) % n) * seg + (k + 1) % seg, ((i + 1) % n) * seg + k
                F.append((a, b, c, d))
        if not closed:
            F.append(tuple(range(seg))[::-1])
            F.append(tuple((n - 1) * seg + k for k in range(seg)))
        self.add(V, F, col, cls)
        return self

    def ring(self, R, r, col, cls='metal', p=(0, 0, 0), axis='y', seg=20, tseg=6, sz=1.0, flat=1.0):
        """A torus: axis y lies flat, axis z stands up facing the viewer."""
        q = []
        for i in range(seg):
            a = TAU * i / seg
            x, y = R * math.sin(a), R * math.cos(a) * sz
            q.append((p[0] + x, p[1], p[2] + y) if axis == 'y' else (p[0] + x, p[1] + y, p[2]) if axis == 'z' else (p[0], p[1] + x, p[2] + y))
        return self.tube(q, r, col, cls, tseg, closed=True, flat=flat, up=(0, 1, 0) if axis == 'y' else (0, 0, 1) if axis == 'z' else (1, 0, 0))

    def ball(self, r, col, cls='soft', p=(0, 0, 0), s=(1, 1, 1), seg=10, rings=6, rot=(0, 0, 0), half=False):
        end = PI / 2 if half else PI
        prof = [(r * math.sin(end * i / rings), r * math.cos(end * i / rings)) for i in range(rings + 1)]
        with self.at(p, rot, s):
            self.lathe([(max(0, a), b) for a, b in prof][::-1], col, cls, seg)
        return self

    def cone(self, r, h, col, cls='soft', p=(0, 0, 0), rot=(0, 0, 0), seg=7, bend=0.0, s=1):
        """Base at p, pointing up the local +Y; bend curls the tip toward -Z."""
        pts = [(0, h * t, -bend * h * t * t) for t in (0, 0.35, 0.7, 1)]
        with self.at(p, rot, s):
            self.tube(pts, [r, r * 0.74, r * 0.4, r * 0.03], col, cls, seg)
        return self

    def box(self, w, h, d, col, cls='soft', p=(0, 0, 0), rot=(0, 0, 0), bevel=0.18):
        b = min(w, h, d) * bevel
        x, y, z = w / 2, h / 2, d / 2
        V = {}
        L = []
        for sx in (-1, 1):
            for sy in (-1, 1):
                for sz in (-1, 1):
                    for ax in range(3):
                        c = [sx * (x - b), sy * (y - b), sz * (z - b)]
                        c[ax] = (sx * x, sy * y, sz * z)[ax]
                        V[sx, sy, sz, ax] = len(L)
                        L.append(tuple(c))
        F = []
        S = (-1, 1)
        for ax in range(3):
            o = [k for k in range(3) if k != ax]
            for s in S:
                q = []
                for a, c in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                    k = [0, 0, 0]
                    k[ax], k[o[0]], k[o[1]] = s, a, c
                    q.append(V[(*k, ax)])
                F.append(q)
            for a in S:  # the bevel strips along this axis
                for c in S:
                    q = []
                    for s, face in ((-1, 0), (1, 0), (1, 1), (-1, 1)):
                        k = [0, 0, 0]
                        k[ax], k[o[0]], k[o[1]] = s, a, c
                        q.append(V[(*k, o[face])])
                    F.append(q)
        for sx in S:
            for sy in S:
                for sz in S:
                    F.append([V[sx, sy, sz, a] for a in range(3)])
        # wind every face outward (the box is convex round its centre)
        out = []
        for f in F:
            a, b_, c = (Vector(L[i]) for i in f[:3])
            out.append(f if (b_ - a).cross(c - a).dot(a + b_ + c) > 0 else f[::-1])
        with self.at(p, rot):
            self.add(L, out, col, cls)
        return self

    def plate(self, outline, d, col, cls='soft', p=(0, 0, 0), rot=(0, 0, 0), s=1, bevel=0.3, dome=0.0):
        """An outline in XY pushed out along Z with bevelled rims; dome bulges the front (+Z)."""
        n = len(outline)
        cx, cy = sum(a for a, _ in outline) / n, sum(b for _, b in outline) / n
        if sum(outline[i][0] * outline[(i + 1) % n][1] - outline[(i + 1) % n][0] * outline[i][1] for i in range(n)) < 0:
            outline = outline[::-1]
        k = 1 - bevel * d / max(1e-4, max(math.hypot(a - cx, b - cy) for a, b in outline)) * 2
        ins = [(cx + (a - cx) * k, cy + (b - cy) * k) for a, b in outline]
        V = [(a, b, -d / 2) for a, b in ins] + [(a, b, -d / 4) for a, b in outline] + [(a, b, d / 4) for a, b in outline] + [(a, b, d / 2) for a, b in ins]
        F = [tuple(range(n))[::-1]]
        for j in range(3):
            F += [(j * n + i, j * n + (i + 1) % n, (j + 1) * n + (i + 1) % n, (j + 1) * n + i) for i in range(n)]
        if dome:
            V.append((cx, cy, d / 2 + dome))
            F += [(3 * n + i, 3 * n + (i + 1) % n, 4 * n) for i in range(n)]
        else:
            F.append(tuple(3 * n + i for i in range(n)))
        with self.at(p, rot, s):
            self.add(V, F, col, cls)
        return self

    def blade(self, secs, th, col, cls='gloss', p=(0, 0, 0), rot=(0, 0, 0), s=1):
        """A diamond-section blade: secs = (y, centre x, half width[, thickness scale]); th = half thickness. Flat side faces Z."""
        V, F = [], []
        for sec in secs:
            y, x, w = sec[:3]
            t = th * (sec[3] if len(sec) > 3 else 1)
            w = max(w, 1e-4)
            V += [(x - w, y, 0), (x, y, t if w > 1e-3 else 1e-4), (x + w, y, 0), (x, y, -t if w > 1e-3 else -1e-4)]
        for j in range(len(secs) - 1):
            for k in range(4):
                a, b = j * 4 + k, j * 4 + (k + 1) % 4
                F.append((a, b, b + 4, a + 4))
        F.append((3, 2, 1, 0))
        e = (len(secs) - 1) * 4
        F.append((e, e + 1, e + 2, e + 3))
        with self.at(p, rot, s):
            self.add(V, F, col, cls)
        return self

    def sheet(self, f, nu, nv, col, cls='soft', wrap=False):
        """An open surface f(u, v) -> point, u and v in 0..1 (drawn from both sides)."""
        n = nu if wrap else nu + 1
        V, F, uv = [], [], []
        for j in range(nv + 1):
            for i in range(n):
                u, v = i / nu, j / nv
                V.append(f(u, v))
                uv.append((u, v))
        for j in range(nv):
            for i in range(nu):
                a, b = j * n + i, j * n + (i + 1) % n
                F.append((a, b, b + n, a + n))
        if callable(col):
            C, it = [lin(col(u, v)) for u, v in uv], iter(range(len(uv)))
            self.add(V, F, lambda _: C[next(it)], cls)
        else:
            self.add(V, F, col, cls)
        return self

    # ---------- ornaments ----------
    def gem(self, r, p=(0, 0, 0), rot=(0, 0, 0), cls='gem', col='#ffffff', seg=6, s=(1, 1, 1), h=1.0):
        """A cut stone, its table toward local +Z."""
        if cls not in ('gem', 'glow', 'acc'):
            prof_cls = cls
        else:
            prof_cls, col = cls, '#ffffff'
        with self.at(p, rot, s):
            with self.at(r=(PI / 2, 0, 0)):
                self.lathe([(0, -0.5 * r * h), (r, 0), (r * 0.62, 0.42 * r * h), (0, 0.46 * r * h)], col, prof_cls, seg)
        return self

    def set_gem(self, r, p=(0, 0, 0), rot=(0, 0, 0), bezel='#e0b455', cls='gem', col='#ffffff', s=(1, 1, 1)):
        with self.at(p, rot, s):
            self.ring(r * 1.05, r * 0.26, bezel, 'metal', axis='z', seg=10, tseg=5)
            self.gem(r, cls=cls, col=col, seg=8)
        return self

    def feather(self, p, d, L, w, col, tip=None, z=(0, 0, 1), curl=0.12, band=None, quill='#efe6d2'):
        """A flat plume from p along d, its face toward z; the last third takes the tip colour, an optional band sits below it."""
        tip = tip or col
        secs = [(0, 0, w * 0.18), (0.14, 0, w * 0.62), (0.34, 0, w * 0.95), (0.55, 0, w), (0.68, 0, w * 0.94), (0.74, 0, w * 0.9), (0.9, 0, w * 0.55), (1, 0, 0)]

        def c(v):
            t = v[1] / L
            if band and 0.5 < t < 0.7:
                return band
            return tip if t > 0.7 else col

        V, F = [], []
        for t, x, hw in secs:
            y, z_ = t * L, -curl * L * t * t
            V += [(x - hw, y, z_ - hw * 0.16), (x, y, z_ + w * 0.12), (x + hw, y, z_ - hw * 0.16)]
        for j in range(len(secs) - 1):
            a = j * 3
            F += [(a, a + 1, a + 4, a + 3), (a + 1, a + 2, a + 5, a + 4)]
        with self.at(along(p, d, z)):
            self.add(V, F, c, 'soft')
            self.tube([(0, -0.05 * L, 0), (0, 0.45 * L, w * 0.14 - curl * L * 0.2), (0, 0.8 * L, w * 0.1 - curl * L * 0.64)], [w * 0.09, w * 0.08, w * 0.02], quill, 'soft', 4)
        return self

    def beads(self, pts, r, col, cls='gloss', seg=6, rings=4):
        cols = col if isinstance(col, (list, tuple)) and isinstance(col[0], str) else [col]
        for i, p in enumerate(pts):
            self.ball(r, cols[i % len(cols)], cls, p, seg=seg, rings=rings)
        return self

    def spiral(self, p, R, r, col, cls='metal', turns=2.0, rot=(0, 0, 0), seg=5, step=9, hand=1, lift=0.0):
        n = int(turns * step)
        pts = []
        for i in range(n + 1):
            t = i / n
            a = hand * turns * TAU * t
            q = R * (1 - t * 0.92)
            pts.append((q * math.cos(a), q * math.sin(a), lift * t))
        with self.at(p, rot):
            self.tube(pts, lambda t: r * (1 - 0.35 * t), col, cls, seg)
        return self

    def cord(self, a, b, r, col, sag=0.0, cls='soft', seg=5, n=6):
        a, b = Vector(a), Vector(b)
        return self.tube([a.lerp(b, i / n) + Vector((0, -sag * 4 * (i / n) * (1 - i / n), 0)) for i in range(n + 1)], r, col, cls, seg)

    def wrap(self, y0, y1, r, col, th=0.004, turns=None, sz=1.0, cls='soft', x=0.0, z=0.0, seg=10):
        """Cord wound round a shaft on Y between y0 and y1; r a number or f(y)."""
        n = turns or max(2, int(abs(y1 - y0) / (th * 2.1)))
        for i in range(n):
            y = y0 + (y1 - y0) * (i + 0.5) / n
            self.ring((r(y) if callable(r) else r) + th * 0.35, th, col if isinstance(col, str) else col[i % len(col)], cls, (x, y, z), seg=seg, tseg=4, sz=sz)
        return self

    def shellfan(self, r, p, rot=(0, 0, 0), col='#f1e4d0', col2='#d99a86', ribs=7, d=0.25, s=1):
        """A scallop, hinge down, its outside toward local +Z."""
        n = ribs * 2

        def f(u, v):
            a = (u - 0.5) * 2.5
            q = r * v * (1 + 0.05 * math.cos(u * ribs * TAU))
            bump = r * 0.05 * v * math.cos(u * ribs * TAU)
            return (math.sin(a) * q, math.cos(a) * q - r * 0.45, d * r * math.sin(PI * min(1, v * 0.55 + 0.1)) * (1 - 1.6 * (u - 0.5) ** 2) + bump)

        with self.at(p, rot, s):
            small = ribs <= 5  # a scale among many: no hinge block
            self.sheet(f, n, 3 if small else 4, lambda u, v: mix(col, col2, abs(math.sin(v * 7)) * 0.6 + 0.2 * v), 'gloss')
            if not small:
                self.box(r * 0.42, r * 0.16, r * 0.12, col, 'gloss', (0, -r * 0.44, 0.04 * r))
        return self

    def conch(self, L, p, rot=(0, 0, 0), col='#f1e0c8', inner='#e79a86', s=1):
        """A spiral conch, spire up the local +Y, mouth toward +Z."""
        with self.at(p, rot, s):
            turns, n = 3.4, 34
            pts, rad = [], []
            for i in range(n + 1):
                t = i / n
                a = turns * TAU * t
                R = 0.23 * L * (1 - t) ** 1.25
                pts.append((R * math.cos(a), L * (0.05 + 0.62 * t ** 0.85), R * math.sin(a)))
                rad.append(max(0.004 * L, 0.2 * L * (1 - t) ** 1.15))
            self.tube(pts, rad, lambda v: mix(col, inner, 0.45 * abs(math.sin(v[1] / L * 24))), 'gloss', 8)
            for i in range(7):  # knobs on the widest whorl
                a = i / 7 * TAU
                self.cone(0.035 * L, 0.11 * L, col, 'gloss', (0.36 * L * math.cos(a), 0.17 * L, 0.36 * L * math.sin(a)), (0, -a, -PI / 2.6), 5)
            self.lathe([(0.02 * L, -0.38 * L), (0.1 * L, -0.14 * L), (0.24 * L, 0.08 * L), (0.2 * L, 0.2 * L)], col, 'gloss', 10)
            with self.at((0.06 * L, -0.02 * L, 0.2 * L), (0, 0.2, 0.25), (0.62, 1.6, 0.4)):
                self.ball(0.15 * L, inner, 'gloss', seg=8, rings=5)
        return self

    def face(self, w, h, d, col, eye='gem', p=(0, 0, 0), rot=(0, 0, 0), mouth='#1d1512', cls='soft', teeth=None):
        """A carved boss toward local +Z: a dome in a raised rim, a shell spiral cut round one stone, beads when teeth is set. No likeness: loot shows no sacred figure."""
        with self.at(p, rot):
            self.ball(0.5, col, cls, s=(w, h, d), seg=14, rings=8)
            with self.at(s=(w, h, w)):
                self.ring(0.47, 0.045, shade(col, 0.78), cls, (0, 0, d / w * 0.12), 'z', 22, 5)
                for k, c in ((0, shade(col, 0.62)), (PI, mouth)):  # two arms of one spiral, lying on the dome
                    pts = []
                    for n in range(19):
                        t = n / 18
                        q, a = 0.37 - 0.2 * t, k + 1.35 * TAU * t
                        pts.append((q * math.cos(a), q * math.sin(a), d / w * math.sqrt(0.25 - q * q)))
                    self.tube(pts, lambda t: 0.026 * (1 - 0.4 * t), c, cls, 5)
                if teeth:
                    for n in range(12):
                        a = TAU * n / 12
                        self.ball(0.032, teeth, 'gloss', (0.43 * math.cos(a), 0.43 * math.sin(a), d / w * 0.27), seg=6, rings=4)
            if eye in ('gem', 'glow', 'acc'):
                self.gem(w * 0.13, (0, 0, d * 0.5), cls=eye, seg=8)
            else:
                self.ball(w * 0.11, eye, 'gloss', (0, 0, d * 0.46), seg=8, rings=5)
        return self

    def rosettes(self, pts, r, col='#2a1a10', seg=6):
        """Jaguar spots: small dark open rings lying on a surface; pts = (point, normal)."""
        for i, (p, n) in enumerate(pts):
            q = r * (0.8 + 0.45 * ((i * 37) % 10) / 10)
            with self.at(along(p, Vector((0.01, 1, 0.02)) if abs(Vector(n).normalized().y) < 0.9 else (1, 0, 0), n)):
                gap = (i * 0.9) % TAU
                P = [(q * math.cos(gap + a * 0.86 * TAU / seg), q * 0.85 * math.sin(gap + a * 0.86 * TAU / seg), 0) for a in range(seg + 1)]
                self.tube(P, q * 0.34, col, 'soft', 4, flat=0.35)
        return self

    # ---------- finish ----------
    def build(self, name, ao=True):
        """Objects of the finished model under one empty, in Blender space (game x, y, z -> x, -z, y)."""
        to = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
        mats, objs = {}, {}
        root = bpy.data.objects.new(name, None)
        bpy.context.scene.collection.objects.link(root)
        allv, allf = [], []
        placed = [(n, Matrix.Translation(Vector(self.off[n]))) for n in self.parts if self.parts[n][0]]
        placed += [(src, Matrix.Translation(Vector(self.off[n])) @ Matrix.Diagonal((-1, 1, 1, 1))) for n, src in self.mirror.items()]
        for n, m in placed:
            base = len(allv)
            allv += [m @ v for v in self.parts[n][0]]
            allf += [[i + base for i in f] for f in self.parts[n][1]]
        tree = BVHTree.FromPolygons(allv, allf) if ao else None
        size = max(max(v[k] for v in allv) - min(v[k] for v in allv) for k in range(3))
        rng = random.Random(7)
        dirs = []
        while len(dirs) < 14:
            d = Vector([rng.uniform(-1, 1) for _ in range(3)])
            if 0.2 < d.length < 1:
                dirs.append(d.normalized())

        def mat(cls):
            if cls in mats:
                return mats[cls]
            me, ro, _ = CLASSES[cls]
            m = bpy.data.materials.new(cls)
            m.use_backface_culling = False
            m.use_nodes = True
            b = m.node_tree.nodes['Principled BSDF']
            b.inputs['Metallic'].default_value, b.inputs['Roughness'].default_value = me, ro
            if cls in self.colors:
                c = (*lin(self.colors[cls]), 1)
                b.inputs['Base Color'].default_value = c
                if cls in self.power:
                    b.inputs['Emission Color'].default_value = c
                    b.inputs['Emission Strength'].default_value = self.power[cls]
            else:
                a = m.node_tree.nodes.new('ShaderNodeVertexColor')
                a.layer_name = 'Color'
                m.node_tree.links.new(a.outputs[0], b.inputs['Base Color'])
            mats[cls] = m
            return m

        for n, (V, F, C, K) in self.parts.items():
            if not V:
                continue
            me = bpy.data.meshes.new(f'{name}_{n}' if n != 'body' else name)
            me.from_pydata([to @ v for v in V], [], F)
            used = [c for c in CLASSES if c in K]
            for c in used:
                me.materials.append(mat(c))
            me.polygons.foreach_set('material_index', [used.index(k) for k in K])
            me.polygons.foreach_set('use_smooth', [True] * len(F))
            me.set_sharp_from_angle(angle=math.radians(40))
            cls_of = ['soft'] * len(V)
            for f, k in zip(F, K):
                for i in f:
                    cls_of[i] = k
            off = Vector(self.off[n])
            normals = [Vector((v.normal.x, v.normal.z, -v.normal.y)) for v in me.vertices]
            col = []
            for v, c, k, nn in zip(V, C, cls_of, normals):
                p = v + off
                g = 1.0
                if tree and k not in ('gem', 'glow', 'acc'):
                    hit = tot = 0
                    for d in dirs:
                        dd = d if d.dot(nn) > 0 else -d
                        tot += 1
                        h = tree.ray_cast(p + nn * size * 0.004 + dd * size * 0.004, dd, size * 0.16)
                        if h[0]:
                            hit += 1
                    g = 1 - 0.62 * hit / tot
                w = CLASSES[k][2]
                g *= 1 - w * (0.5 + 0.5 * noise.noise(p / size * 9)) - w * 0.6 * (0.5 + 0.5 * noise.noise(p / size * 31))
                col += [*(max(0, min(1, x * g)) for x in (c if k not in ('gem', 'glow', 'acc') else (1, 1, 1))), 1]
            a = me.color_attributes.new('Color', 'FLOAT_COLOR', 'POINT')
            a.data.foreach_set('color', col)
            me.color_attributes.active_color = a
            me.validate()
            objs[n] = me
        for n in list(objs):
            o = bpy.data.objects.new(n if n != 'body' else name + '_mesh', objs[n])
            o.location = to @ Vector(self.off[n])
            o.parent = root
            bpy.context.scene.collection.objects.link(o)
        for n, src in self.mirror.items():
            o = bpy.data.objects.new(n, objs[src])
            o.location = to @ Vector(self.off[n])
            o.scale = (-1, 1, 1)
            o.parent = root
            bpy.context.scene.collection.objects.link(o)
        return root

    def pair(self, right, left, x):
        """right was built round x = 0: show it at +x and its mirror at -x."""
        self.off[right] = (x, *self.off[right][1:])
        self.mirror[left] = right
        self.off[left] = (-x, *self.off[right][1:])
        return self


class _Push:
    def __init__(self, model, m):
        self.model, self.m = model, m

    def __enter__(self):
        self.model.stack.append(self.model.stack[-1] @ self.m)
        return self.model

    def __exit__(self, *_):
        self.model.stack.pop()


def arc(n, a0, a1):
    return [a0 + (a1 - a0) * i / (n - 1) for i in range(n)] if n > 1 else [(a0 + a1) / 2]


def oval(rx, ry, n=20, x=0, y=0):
    return [(x + rx * math.cos(TAU * i / n), y + ry * math.sin(TAU * i / n)) for i in range(n)]


def star(R, r, n):
    return [((R if i % 2 == 0 else r) * math.sin(PI * i / n), (R if i % 2 == 0 else r) * math.cos(PI * i / n)) for i in range(2 * n)]
