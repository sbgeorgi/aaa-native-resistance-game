"""Helms, chests, gloves, boots and legs, in the space of the bone each one rides (front is -Z; sizes follow gear-visual.ts).
Gloves and boots build the right piece (R) and mirror it (L); legs are thigh, shin and waist."""
FR = PI  # the lathe angle that faces the viewer

# per tier: main, second, accent
CLOTH = [None, ('#e6dabd', '#a8743c', '#8a5a34'), ('#2d5c98', '#f0e6cc', '#e0a83c'), ('#efe4ca', '#1c8a78', '#c8402f'), ('#a5303a', '#f3e8d2', GOLD), ('#5d3c8e', '#f6e8dc', GOLD)]
HIDE = [None, ('#a0703f', '#5e3d24', '#dcc8a4'), ('#7c4728', '#3f2616', '#d2a45c'), ('#8a6d4a', '#4a3524', '#e6d7b6'), ('#dba43e', '#2a1a10', '#f1e6cf'), ('#5f7480', '#28323a', '#e3ebe8')]
COP = ('#c47a44', '#5a2f1c', '#e8bd82', '#8a4a2a')  # main, under-layer, trim, cloth
STL = ('#a3aeb9', '#33383f', '#8b6a3c', '#54606c')
CON = ('#8f9aa6', '#3a1c1c', GOLD, '#a02a2a')
TOL = ('#d3dee9', '#23304a', GOLD, '#2d4c86')
CAC = ('#e2b04a', '#143c38', '#2fb58c', '#1f7f76')


def ring_pts(n, r, y, sz=1.0, z0=0.0, a0=0.0, a1=TAU):
    s = (a1 - a0) / (n if a1 - a0 > TAU - 0.01 else n - 1)
    return [((r * math.sin(a0 + s * i), y, z0 + r * sz * math.cos(a0 + s * i)), a0 + s * i) for i in range(n)]


def on(a, r, y, sz=0.8, z0=0.02, out=0.0, lean=0.0):
    """A frame on an oval wall: local +Z looks outward, +Y up; lean tips the top outward."""
    n = math.atan2(math.sin(a), math.cos(a) / sz)
    return M((r * math.sin(a) + out * math.sin(n), y, z0 + r * sz * math.cos(a) + out * math.cos(n)), (0, n, 0)) @ Matrix.Rotation(lean, 4, 'X')


class Wall:
    """A lathe profile that can also answer where its surface is."""

    def __init__(self, prof, sz=1.0, z0=0.0, x0=0.0):
        self.p, self.sz, self.z0, self.x0 = prof, sz, z0, x0

    def r(self, y):
        q = sorted(self.p, key=lambda e: e[1])
        for (r0, y0), (r1, y1) in zip(q, q[1:]):
            if y <= y1:
                return r0 + (r1 - r0) * max(0, (y - y0) / max(1e-6, y1 - y0))
        return q[-1][0]

    def draw(self, m, col, cls='soft', seg=20, a0=0.0, a1=TAU, grow=0.0, y0=-9, y1=9):
        p = [(r + grow, y) for r, y in self.p if y0 <= y <= y1]
        if y0 > -9:
            p.append((self.r(y0) + grow, y0))
        if y1 < 9:
            p.append((self.r(y1) + grow, y1))
        with m.at((self.x0, 0, self.z0)):
            m.lathe(sorted(set(p), key=lambda e: e[1]), col, cls, seg, self.sz, a0, a1)
        return self

    def band(self, m, y, h, col, cls='soft', t=0.006, a0=0.0, a1=TAU, seg=20):
        a, b = self.r(y - h / 2), self.r(y + h / 2)
        with m.at((self.x0, 0, self.z0)):
            m.lathe([(a - 0.002, y - h / 2), (a + t, y - h * 0.36), (b + t, y + h * 0.36), (b - 0.002, y + h / 2)], col, cls, seg, self.sz, a0, a1)
        return self

    def at(self, a, y, out=0.0, lean=0.0):
        return M((self.x0, 0, 0)) @ on(a, self.r(y), y, self.sz, self.z0, out, lean)

    def fringe(self, m, y, L, n, cols, a0=0.0, a1=TAU, w=0.011, out=0.004, cls='soft'):
        for k, (_, a) in enumerate(ring_pts(n, 1, 0, a0=a0, a1=a1)):
            with m.at(self.at(a, y, out)):
                m.plate([(-w, 0), (w, 0), (w * 0.8, -L * 0.7), (0, -L), (-w * 0.8, -L * 0.7)], 0.005, cols[k % len(cols)], cls)

    def feathers(self, m, y, L, w, n, cols, tips, a0=0.0, a1=TAU, out=0.004, splay=0.25, band=None):
        for k, (_, a) in enumerate(ring_pts(n, 1, 0, a0=a0, a1=a1)):
            with m.at(self.at(a, y, out)):
                m.feather((0, 0, 0), (0, -1, splay), L * (1 if k % 2 else 0.9), w, cols[k % len(cols)], tips[k % len(tips)], band=band, curl=0)

    def fur(self, m, y, L, n, cols, rows=2, a0=0.0, a1=TAU, r=0.012, out=0.0, down=0.7, step=0.02):
        for j in range(rows):
            for k, (_, a) in enumerate(ring_pts(n, 1, 0, a0=a0 + j * 0.11, a1=a1 + j * 0.11)):
                with m.at(self.at(a, y - j * step, out)):
                    with m.at(along((0, 0, 0), (0.25 * math.sin(k * 2.3), -down, 1 - down * 0.5), (0, 1, 0))):
                        m.tube([(0, 0, 0), (0, L * 0.55, 0), (0, L, 0)], [r, r * 0.75, 0.001], cols[(k + j) % len(cols)], 'soft', 3)

    def spots(self, m, y0, y1, n, r, col='#2a1a10', a0=0.0, a1=TAU, seed=1):
        rng, pts = random.Random(seed), []
        for _ in range(n * 30):
            a, y = rng.uniform(a0, a1), rng.uniform(y0, y1)
            f = self.at(a, y, 0.003)
            p = f.translation
            if len(pts) < n and all((p - q).length > r * 2.7 for q, _ in pts):
                pts.append((p.copy(), f.to_3x3() @ Vector((0, 0, 1))))
        m.rosettes(pts, r, col)

    def studs(self, m, y, n, r, col=BRASS, cls='metal', a0=0.0, a1=TAU, out=0.003):
        for _, a in ring_pts(n, 1, 0, a0=a0, a1=a1):
            m.ball(r, col, cls, self.at(a, y, out).translation, seg=6, rings=4)


def dome_prof(R, end, top=1.0, y=0.135, n=7):
    return [(max(0, R * math.sin(end * i / n)), y + R * top * math.cos(end * i / n)) for i in range(n + 1)]


def head(R=0.131, end=1.4, top=1.05, sz=1.06, z0=0.01, tail=()):
    return Wall([*dome_prof(R, end, top), *tail], sz, z0)


def hood(m, col, inner, R=0.137, gap=0.85, drape=-0.1, cls='soft', edge=None):
    """A cowl open at the face, falling to the shoulders."""
    w = head(R, 1.62, 1.04, tail=((R * 0.98, 0.06), (R * 0.93, 0.0), (R * 1.0, -0.05), (R * 1.22, drape)))
    w.draw(m, col, cls, 20, -(PI - gap), PI - gap, y1=0.21)
    cap = Wall([e for e in w.p if e[1] >= 0.19], w.sz, w.z0)
    cap.draw(m, col, cls)
    P = [w.at(PI - gap, y, 0.002).translation for y in (-0.06, 0.0, 0.07, 0.14, 0.19)]
    Q = [Vector((-p.x, p.y, p.z)) for p in reversed(P)]
    top = [w.at(PI - gap + t * 2 * gap, 0.2 + 0.012 * math.sin(PI * t), 0.002).translation for t in (0.12, 0.3, 0.5, 0.7, 0.88)]
    m.tube(P + top + Q, 0.0095, edge or inner, 'soft', 6)
    return w


def ears(m, col, inner, x=0.085, y=0.255, s=1.0, z=0.0):
    for k in (-1, 1):
        with m.at((k * x, y, z), (0, 0, -k * 0.4), s):
            m.plate([(-0.032, -0.01), (-0.03, 0.026), (0, 0.048), (0.03, 0.026), (0.032, -0.01)], 0.02, col, 'soft', bevel=0.5)
            m.plate([(-0.018, 0.0), (-0.017, 0.02), (0, 0.033), (0.017, 0.02), (0.018, 0.0)], 0.006, inner, 'soft', (0, 0, -0.01))


# ---------- helms ----------
@item('h_cap', 'helm_cloth_2', 'helm_cloth_4', 'helm_cloth_5', 'rite_keepers_crown', 'm_stormcrown', 'sunfire_crown', 'u2_gildedvisor')
def _(i):
    if i == 'h_cap':
        a, b, c = CLOTH[1]
        m = Model(gem='#2fb5a3', acc='#c08a3c')
        w = head(0.132, 1.3).draw(m, a)
        for k in range(10):
            q = k * TAU / 10
            m.tube([w.at(q, y, 0.001).translation for y in (0.15, 0.19, 0.23, 0.26)], 0.004, shade(a, 0.86), 'soft', 4)
        w.band(m, 0.155, 0.034, b)
        for k in range(16):
            with m.at(w.at(k * TAU / 16, 0.155, 0.007)):
                m.plate([(-0.012, -0.009), (0, 0.011), (0.012, -0.009)], 0.004, '#2f7f86' if k % 2 else '#f3ead2', 'soft')
        w.band(m, 0.136, 0.008, '#fff', 'acc')
        m.ball(0.014, b, 'soft', (0, 0.276, 0.01))
        return m
    if i == 'helm_cloth_2':
        a, b, c = CLOTH[2]
        m = Model(gem='#3fa9d8', acc=GOLD)
        w = Wall([(0.133, 0.115), (0.137, 0.15), (0.13, 0.185)], 1.06, 0.01).draw(m, a)
        w.band(m, 0.118, 0.01, b).band(m, 0.182, 0.01, b)
        for k in range(14):
            with m.at(w.at(k * TAU / 14, 0.15, 0.003)):
                m.plate([(-0.02, 0), (0, 0.02), (0.02, 0), (0, -0.02)], 0.005, c if k % 2 else b, 'soft')
        with m.at(w.at(FR, 0.15, 0.007)):
            m.set_gem(0.016)
        for k in (-1, 1):  # the knot and its tails at the back
            m.tube([(k * 0.01, 0.15, 0.155), (k * 0.03, 0.09, 0.17), (k * 0.035, 0.0, 0.165), (k * 0.05, -0.08, 0.15)], [0.012, 0.016, 0.02, 0.014], a, 'soft', 6, flat=0.25)
            m.box(0.03, 0.012, 0.012, b, 'soft', (k * 0.045, -0.06, 0.153))
        m.ball(0.02, a, 'soft', (0, 0.15, 0.158))
        m.feather((0.13, 0.15, 0.03), (0.35, 1, 0.3), 0.17, 0.02, b, a, z=(0.6, 0, -1))
        m.feather((0.132, 0.15, 0.045), (0.5, 0.8, 0.5), 0.14, 0.017, c, a, z=(0.6, 0, -1))
        w.band(m, 0.17, 0.006, '#fff', 'acc')
        return m
    if i == 'helm_cloth_4':
        a, b, c = CLOTH[4]
        m = Model(gem='#e0573a', acc=GOLD)
        w = head(0.128, 1.35).draw(m, b)
        for k, y in enumerate((0.135, 0.162, 0.189, 0.215, 0.238)):  # wound cloth
            r = w.r(y) + 0.006
            P = [(r * math.sin(q), y + 0.012 * math.cos(q + k * 1.3), 0.01 + r * 1.06 * math.cos(q)) for q in arc(19, 0, TAU)[:-1]]
            m.tube(P, 0.0165 - 0.0012 * k, (b, a)[k % 2], 'soft', 6, closed=True, flat=0.8, up=(0, 1, 0))
        with m.at(w.at(FR, 0.185, 0.026)):
            m.shellfan(0.045, (0, 0.004, 0), col='#fdf3e0', col2='#e6a08c')
            m.gem(0.012, (0, -0.014, 0.014))
        for k in (-1, 1):
            for j in range(3):
                m.blade([(0, 0, 0.003), (0.03, 0, 0.015), (0.07, 0, 0)], 0.003, ('#4f8f4a', '#79ab55')[j % 2], 'soft', w.at(FR + k * 0.33, 0.2, 0.024).translation, (0.2, 0, -k * (0.5 + 0.45 * j)))
            m.tube([w.at(FR + k * 1.5, 0.14, 0.012).translation, w.at(FR + k * 1.55, 0.06, 0.014).translation, w.at(FR + k * 1.6, -0.03, 0.018).translation], 0.004, c, 'metal', 5)
            m.beads([w.at(FR + k * 1.6, -0.04 - 0.017 * j, 0.018).translation for j in range(3)], 0.009, [PEARL, '#3f9a6d'])
        m.sheet(lambda u, v: (0.1 * (u - 0.5) * 2 * (1 + 0.15 * v), 0.13 - 0.22 * v, 0.132 + 0.02 * math.sin(v * 3) - 0.05 * (2 * u - 1) ** 2), 8, 4, lambda u, v: b if v > 0.74 else a)
        w.band(m, 0.119, 0.01, '#fff', 'acc')
        return m
    if i == 'helm_cloth_5':
        a, b, c = CLOTH[5]
        m = Model(gem='#ffd24c', acc=GOLD)
        w = head(0.13, 1.35).draw(m, a)
        w.band(m, 0.155, 0.044, GOLD, 'metal', 0.008)
        for k, q in enumerate(arc(13, -1.35, 1.35)):
            L = 0.27 - 0.075 * abs(q)
            m.feather((0.1 * math.sin(q), 0.2 + 0.03 * math.cos(q), -0.045 + 0.05 * abs(q)), (math.sin(q), math.cos(q) * 1.1, 0.12), L, 0.025, ('#1f8f7a', '#c8402f', '#5d3c8e')[k % 3], (GOLD, PEARL)[k % 2], z=(0, 0, -1), band=PEARL)
        for k, q in enumerate(arc(9, -1.1, 1.1)):
            m.feather((0.1 * math.sin(q), 0.185 + 0.03 * math.cos(q), -0.085 + 0.04 * abs(q)), (math.sin(q), math.cos(q), 0.05), 0.12, 0.02, ('#e0a030', PEARL)[k % 2], '#c8402f', z=(0, 0, -1))
        with m.at(w.at(FR, 0.17, 0.014)):
            m.plate(star(0.05, 0.036, 12), 0.01, GOLD, 'metal')
            m.set_gem(0.02, (0, 0, 0.006))
        w.studs(m, 0.155, 14, 0.007, '#fff', 'acc', FR + 0.5, FR + TAU - 0.5, 0.009)
        for k in (-1, 1):
            with m.at(w.at(FR + k * 1.5, 0.11, 0.012)):
                m.ring(0.022, 0.005, GOLD, 'metal', axis='z', seg=12)
                m.gem(0.01)
        return m
    if i == 'rite_keepers_crown':
        m = Model(gem='#46d6b0', acc='#c9a86a', glow='#5ff0c8')
        w = head(0.131, 1.35).draw(m, '#3a2c4a')
        w.band(m, 0.15, 0.05, '#8c6b43', 'soft', 0.009)
        for k, q in enumerate(arc(7, -1.8, 1.8)):  # seven carved tablets, one lit
            h = (0.17, 0.12, 0.13)[0 if k == 3 else 1 + k % 2]
            with m.at(w.at(FR + q, 0.165, 0.012, 0.1)):
                m.plate([(-0.026, 0), (-0.028, h * 0.7), (-0.014, h), (0.014, h), (0.028, h * 0.7), (0.026, 0)], 0.014, '#e8dcc0', 'soft')
                m.spiral((0, h * 0.62, 0.009), 0.016, 0.0032, '#7a2f22', 'soft', 1.6)
                m.box(0.026, 0.004, 0.004, '#7a2f22', 'soft', (0, h * 0.28, 0.008))
                m.ball(0.0065, '#fff', 'glow' if k == 3 else 'acc', (0, h * 0.4, 0.008), seg=6, rings=4)
        with m.at(w.at(FR, 0.15, 0.012)):
            m.set_gem(0.017, bezel='#c9a86a')
        w.fringe(m, 0.128, 0.05, 16, ('#7a2f22', '#c9a86a'), FR + 0.95, FR + TAU - 0.95, 0.008)
        for k in range(11):
            m.ball(0.008, PEARL, 'gloss', w.at(FR + (k - 5) * 0.21, 0.128, 0.008).translation, seg=6, rings=4)
        return m
    if i == 'm_stormcrown':
        m = Model(gem='#9fdcff', acc='#dfe9f4', glow='#8fd0ff', glow_power=2)
        w = Wall([(0.134, 0.12), (0.139, 0.15), (0.134, 0.18)], 1.06, 0.01).draw(m, '#b8c6d8', 'metal')
        w.band(m, 0.123, 0.01, '#fff', 'acc').band(m, 0.178, 0.01, '#fff', 'acc')
        for k, q in enumerate(arc(11, -2.6, 2.6)):  # silent lightning stands on the rim
            h = 0.2 - 0.04 * abs(q)
            p = w.at(FR + q, 0.18, 0.0, 0.0)
            with m.at(p):
                z = 0.013 * (1 if k % 2 else -1)
                m.tube([(0, 0, 0), (z, h * 0.35, 0.012), (-z * 0.6, h * 0.45, 0.016), (z * 0.4, h, 0.03)], [0.012, 0.009, 0.008, 0.001], '#fff' if k % 2 else '#dbe6f2', 'glow' if k % 2 else 'metal', 5)
        for s in (-1, 1):  # two storm arms spiral from the brow stone
            with m.at(w.at(FR + s * 0.42, 0.155, 0.012)):
                m.spiral((0, 0, 0), 0.032, 0.0065, '#eef5fc', 'metal', 1.6, hand=s)
        with m.at(w.at(FR, 0.16, 0.014)):
            m.set_gem(0.028, bezel='#eef5fc', cls='glow')
        for k in range(8):  # a ring of storm cloud drifts over it
            q = k * TAU / 8
            m.ball(0.03 + 0.008 * (k % 2), '#6f819c', 'soft', (0.12 * math.sin(q), 0.24 + 0.012 * math.sin(k * 2), 0.03 + 0.115 * math.cos(q)), (1.3, 0.62, 1.1), 8, 5)
        return m
    if i == 'sunfire_crown':
        m = Model(gem='#ffb340', acc=GOLD, glow='#ff8420', glow_power=1.8)
        w = Wall([(0.133, 0.115), (0.139, 0.15), (0.134, 0.185)], 1.06, 0.01).draw(m, GOLD, 'metal')
        w.band(m, 0.15, 0.022, '#7a2016', 'gloss', 0.005)
        for k in range(13):
            q = FR + k * TAU / 13
            with m.at(w.at(q, 0.18, -0.002, 0.16)):
                h = 0.12 if k % 2 else 0.17
                h *= 1.25 if k == 0 else 1
                m.blade([(0, 0, 0.022), (h * 0.4, 0, 0.016), (h, 0, 0)], 0.009, GOLD, 'metal')
                m.tube([(0, 0.01, 0.008), (0.01, h * 0.45, 0.013), (-0.004, h * 0.75, 0.01), (0.004, h * 1.2, 0)], [0.007, 0.009, 0.006, 0.001], '#fff', 'glow', 5)
        with m.at(w.at(FR, 0.155, 0.012)):
            m.plate(star(0.052, 0.034, 10), 0.012, GOLD, 'metal')
            m.ball(0.024, '#fff', 'glow', (0, 0, 0.007), (1, 1, 0.5))
        w.studs(m, 0.15, 12, 0.008, '#fff', 'acc', FR + 0.5, FR + TAU - 0.5, 0.007)
        return m
    m = Model(gem='#ffd24c', acc=GOLD, glow='#ffe49a')  # Gilded Visor
    w = head(0.134, 1.5, tail=((0.134, 0.08), (0.128, 0.02)))
    w.draw(m, '#23304a', 'soft', y0=0.12)
    V = Wall([(0.112, -0.03), (0.134, 0.03), (0.142, 0.09), (0.142, 0.14), (0.137, 0.185)], 1.08, 0.004)
    V.draw(m, GOLD, 'metal', 16, FR - 1.35, FR + 1.35)
    for k in (-1, 1):
        with m.at(V.at(FR + k * 0.36, 0.085, 0.003)):  # calm half-shut eyes
            m.plate(oval(0.03, 0.009, 12), 0.006, '#0e0c10', 'gloss')
            m.tube([(-0.034, 0.012, 0.002), (0, 0.022, 0.004), (0.034, 0.012, 0.002)], 0.004, '#c9912c', 'metal', 5)
        for j in range(3):
            with m.at(V.at(FR + k * (0.72 + 0.2 * j), 0.05, 0.003)):
                m.box(0.006, 0.09 - 0.016 * j, 0.004, '#7a2016', 'gloss')
    with m.at(V.at(FR, 0.055, 0.004)):
        m.plate([(-0.012, -0.02), (0, 0.05), (0.012, -0.02)], 0.022, GOLD, 'metal')
        m.box(0.045, 0.006, 0.006, '#0e0c10', 'gloss', (0, -0.05, 0.0))
    for k, q in enumerate(arc(11, -1.35, 1.35)):
        with m.at(V.at(FR + q, 0.18, 0, -0.1)):
            h = 0.13 if k % 2 else 0.09
            m.blade([(0, 0, 0.016), (h * 0.5, 0, 0.01), (h, 0, 0)], 0.007, GOLD, 'metal')
    with m.at(V.at(FR, 0.16, 0.006)):
        m.set_gem(0.02)
    w.band(m, 0.125, 0.012, '#fff', 'acc', a0=-1.75, a1=1.75)
    return m


@item('h_hood', 'helm_hide_2', 'helm_hide_3', 'helm_hide_4', 'helm_hide_5', 'fray_toribio_mask', 'jaguar_skull_mask')
def _(i):
    if i in ('h_hood', 'helm_hide_2'):
        t = 1 if i == 'h_hood' else 2
        a, b, c = HIDE[t]
        m = Model(gem=('#2fb5a3', '#3fa9d8')[t - 1], acc=BRASS)
        w = hood(m, a, b)
        m.tube([(0, y, z) for y, z in ((0.272, -0.03), (0.281, 0.02), (0.262, 0.08), (0.2, 0.135), (0.1, 0.15), (0.0, 0.142))], 0.0045, b, 'soft', 5)
        for k in range(9):  # stitches over the crown seam
            y, z = [(0.275, -0.03), (0.281, 0.0), (0.28, 0.03), (0.27, 0.06), (0.25, 0.092), (0.215, 0.127), (0.165, 0.146), (0.11, 0.15), (0.05, 0.146)][k]
            m.tube([(-0.013, y - 0.001, z), (0, y + 0.006, z + (0.004 if k > 4 else 0)), (0.013, y - 0.001, z)], 0.0028, c, 'soft', 4)
        if t == 1:
            m.tube([w.at(FR - 0.75, -0.04, 0.004).translation, (0.03, -0.075, -0.135), (-0.03, -0.075, -0.135), w.at(FR + 0.75, -0.04, 0.004).translation], 0.005, b, 'soft', 5)
            m.ball(0.013, BONE, 'gloss', (0, -0.078, -0.137), (1.7, 0.7, 0.7))
        else:
            w.band(m, 0.165, 0.028, b, 'soft', 0.005)
            w.studs(m, 0.165, 13, 0.0075, BRASS, 'metal', FR + 0.1, FR + TAU - 0.1, 0.006)
            with m.at(w.at(FR, 0.172, 0.01)):
                m.plate(oval(0.026, 0.02, 10), 0.008, BRASS, 'metal')
                m.gem(0.012, (0, 0, 0.004))
            for k in (-1, 1):
                with m.at(w.at(FR + k * 1.02, 0.02, 0.006)):
                    m.plate([(-0.03, 0.06), (0.03, 0.06), (0.034, -0.03), (0, -0.075), (-0.034, -0.03)], 0.01, b, 'soft')
                    m.spiral((0, 0.0, 0.006), 0.02, 0.003, c, 'soft', 1.5)
            w.fringe(m, -0.085, 0.05, 18, (a, b), -1.9, 1.9)
        w.band(m, -0.02, 0.008, '#fff', 'acc', a0=-(PI - 0.9), a1=PI - 0.9)
        return m
    if i == 'helm_hide_3':
        a, b, c = HIDE[3]
        m = Model(gem='#e0a030', acc=BRASS)
        w = hood(m, a, b, 0.134)
        cols = ('#8f7049', '#6b4f32', '#a98a5e')
        for y, n in ((0.262, 7), (0.235, 12), (0.2, 15), (0.16, 13), (0.12, 12), (0.08, 12), (0.04, 12), (0.0, 12), (-0.04, 13), (-0.08, 14)):
            g = 0.95 if y < 0.19 else 0.0
            w.fur(m, y, 0.062, n, cols, 1, FR + g, FR + TAU - g, 0.017)
        ears(m, a, '#d8b08c', 0.082, 0.262, 1.05)
        for k in (-1, 1):
            m.ball(0.011, '#17110c', 'gloss', w.at(FR + k * 0.3, 0.222, 0.01).translation)
        m.ball(0.014, '#3a261a', 'soft', w.at(FR, 0.198, 0.016).translation, (1.2, 0.8, 1))
        for k in (-1, 1):
            m.cone(0.008, 0.032, '#f2ddb0', 'gloss', tuple(w.at(FR + k * 0.06, 0.188, 0.016).translation), (PI, 0, 0), 5)
        w.band(m, -0.03, 0.008, '#fff', 'acc', 0.02, a0=-(PI - 0.95), a1=PI - 0.95)
        with m.at(w.at(FR, 0.235, 0.012)):
            m.gem(0.012)
        return m
    if i == 'helm_hide_4':
        a, b, c = HIDE[4]
        m = Model(gem='#7bd65a', acc=GOLD)
        w = hood(m, a, '#f1dfb4', 0.137, edge='#f1dfb4')
        w.spots(m, 0.02, 0.25, 26, 0.017, b, FR + 1.0, FR + TAU - 1.0)
        w.spots(m, 0.215, 0.268, 7, 0.013, b, 0, TAU, 5)
        ears(m, a, '#3a2418', 0.09, 0.262, 1.15)
        with m.at((0, 0.215, -0.135), (0.25, 0, 0)):  # the jaguar's upper jaw rides the brow
            m.ball(0.05, a, 'soft', s=(1.15, 0.62, 0.9))
            m.ball(0.017, '#2a1712', 'gloss', (0, 0.012, -0.044), (1.3, 0.8, 0.7))
            for k in (-1, 1):
                m.ball(0.025, '#f1dfb4', 'soft', (k * 0.022, -0.012, -0.03), (1, 0.75, 0.9))
                m.cone(0.0085, 0.05, '#fff6e0', 'gloss', (k * 0.027, -0.018, -0.03), (PI, 0, 0), 6)
                m.gem(0.0125, (k * 0.042, 0.032, -0.012), (0, PI - k * 0.5, 0))
        w.fur(m, -0.07, 0.05, 18, ('#f1dfb4', a), 1, -(PI - 0.95), PI - 0.95)
        w.band(m, -0.04, 0.008, '#fff', 'acc', a0=-(PI - 0.9), a1=PI - 0.9)
        return m
    if i == 'helm_hide_5':
        a, b, c = HIDE[5]
        m = Model(gem='#59d0f0', acc='#cfe0e6')
        w = hood(m, a, b, 0.139, cls='gloss')
        for y in (0.235, 0.2, 0.0, -0.03, -0.06, -0.09):  # heavy folds of sea-cow hide
            g = 0.92 if y < 0.19 else 0
            w.band(m, y, 0.026, shade(a, 0.86 if y > 0.1 else 0.95), 'gloss', 0.007, -(PI - g), PI - g)
        for k, q in enumerate(arc(5, -0.75, 0.75)):
            with m.at(w.at(FR + q, 0.178, 0.004, 0.2)):
                h = 0.075 - 0.02 * abs(q)
                m.plate([(-0.017, -0.012), (-0.015, h * 0.7), (0, h), (0.015, h * 0.7), (0.017, -0.012)], 0.012, c, 'gloss')
        with m.at(w.at(FR, 0.185, 0.013)):
            m.set_gem(0.015, bezel='#cfe0e6')
        for k in (-1, 1):
            m.tube([w.at(FR + k * 1.05, 0.12, 0.004).translation, w.at(FR + k * 1.05, 0.12, 0.05).translation + Vector((0, 0.02, 0)), w.at(FR + k * 0.95, 0.06, 0.075).translation], [0.016, 0.012, 0.001], c, 'gloss', 6)
            m.ring(0.018, 0.005, '#fff', 'acc', tuple(w.at(FR + k * 1.05, 0.12, 0.004).translation), 'x', 10)
        return m
    if i == 'fray_toribio_mask':
        m = Model(gem='#d8b35a', acc='#a88a4a')
        w = hood(m, '#4a3524', '#2c1e14', 0.143, 0.95, -0.12)
        with m.at((0, 0.09, -0.095)):  # a friar's pale carved mask, one tear cut in it
            m.sheet(lambda u, v: ((u - 0.5) * 0.2 * (1 - 0.35 * max(0, v - 0.45) * 1.8) * 1.0, 0.105 - 0.2 * v, -0.058 * math.cos((u - 0.5) * 2.5) * (0.75 + 0.35 * math.sin(PI * v)) - 0.004), 12, 10, '#e4d3ae', 'soft')
            for k in (-1, 1):
                m.plate(oval(0.023, 0.0125, 10), 0.012, '#17110c', 'gloss', (k * 0.039, 0.028, -0.057), (0, k * 0.35, -k * 0.12))
                m.tube([(k * 0.012, 0.045, -0.071), (k * 0.04, 0.058, -0.063), (k * 0.068, 0.044, -0.046)], 0.0055, '#a98f63', 'soft', 5)
            m.plate([(-0.012, -0.03), (0, 0.045), (0.012, -0.03)], 0.03, '#d9c69c', 'soft', (0, 0.008, -0.068))
            m.tube([(-0.028, -0.052, -0.066), (0, -0.045, -0.076), (0.028, -0.052, -0.066)], 0.005, '#7a3a2a', 'soft', 5)
            m.box(0.006, 0.045, 0.006, '#8a2b22', 'soft', (0.04, -0.012, -0.066))
        m.cord((0.09, 0.0, -0.1), (0.0, -0.09, -0.13), 0.005, '#c9b48a', 0.01)
        m.cord((-0.09, 0.0, -0.1), (0.0, -0.09, -0.13), 0.005, '#c9b48a', 0.01)
        m.box(0.012, 0.066, 0.01, '#fff', 'acc', (0, -0.125, -0.134))
        m.box(0.042, 0.012, 0.01, '#fff', 'acc', (0, -0.112, -0.134))
        m.gem(0.0085, (0, -0.112, -0.14), (0, PI, 0))
        return m
    m = Model(gem='#ffb52e', acc='#b98a3a', glow='#ffc23a', glow_power=1.4)  # Jaguar-Skull Mask
    w = hood(m, HIDE[4][0], '#2a1a10', 0.135, 0.95)
    w.spots(m, 0.02, 0.22, 20, 0.017, '#2a1a10', FR + 1.1, FR + TAU - 1.1)
    with m.at((0, 0.15, -0.045)):
        m.lathe([(0.0, 0.145), (0.07, 0.125), (0.108, 0.07), (0.118, 0.02), (0.11, -0.012)], BONE, 'soft', 14, 1.05, FR - 1.7, FR + 1.7)
        m.ball(0.062, BONE, 'soft', (0, -0.008, -0.1), (0.95, 0.72, 1.05))
        m.plate([(-0.016, -0.014), (0, 0.022), (0.016, -0.014)], 0.02, '#1b130e', 'soft', (0, 0.006, -0.16))
        for k in (-1, 1):
            m.ball(0.029, '#1b130e', 'soft', (k * 0.054, 0.035, -0.094), (1.05, 0.85, 0.7))
            m.ball(0.011, '#fff', 'glow', (k * 0.054, 0.034, -0.112), seg=8, rings=5)
            m.tube([(k * 0.03, 0.062, -0.118), (k * 0.062, 0.072, -0.1), (k * 0.096, 0.05, -0.066)], 0.012, BONE, 'soft', 6)
            m.tube([(k * 0.05, -0.005, -0.11), (k * 0.096, -0.012, -0.075), (k * 0.118, 0.0, -0.01)], [0.014, 0.012, 0.014], BONE, 'soft', 6)
            m.cone(0.0125, 0.075, '#fff8e6', 'gloss', (k * 0.036, -0.035, -0.135), (PI - 0.12, 0, 0), 7)
            for j in range(3):
                m.cone(0.007, 0.022, '#fff8e6', 'gloss', (k * (0.012 + 0.0), -0.04, -0.152) if j == 0 else (k * (0.045 + 0.007 * j), -0.03, -0.12 + 0.02 * j), (PI, 0, 0), 5)
    with m.at(w.at(FR, 0.25, 0.03, -0.9)):
        m.set_gem(0.015)
    for k in (-1, 1):
        for j in range(3):
            m.feather(tuple(w.at(FR + k * 1.25, 0.16, 0.01).translation), (k * (0.7 + 0.25 * j), 1 - 0.35 * j, 0.5), 0.17, 0.019, ('#c8402f', '#1f8f7a', '#e0a030')[j], '#2a1a10', z=(0, 0, -1))
    w.band(m, -0.03, 0.008, '#fff', 'acc', a0=-(PI - 1), a1=PI - 1)
    return m


def morion(m, col, trim, comb=0.09, plume=None, tr='metal'):
    w = head(0.135, 1.45, 1.12, tail=()).draw(m, col, 'metal')
    m.plate([(-0.15, -0.01), (-0.11, comb * 0.75), (0, comb), (0.11, comb * 0.75), (0.15, -0.01), (0.1, -0.03), (0, -0.0), (-0.1, -0.03)], 0.014, col, 'metal', (0, 0.262, 0.01), (0, PI / 2, 0), bevel=0.4)
    m.tube([(0, 0.262 + b, 0.01 + a) for a, b in ((-0.15, -0.01), (-0.11, comb * 0.75), (0, comb), (0.11, comb * 0.75), (0.15, -0.01))], 0.0055, trim, tr, 5)

    def brim(u, v):  # the boat-shaped brim peaks fore and aft
        a = u * TAU
        q = 0.134 + v * (0.052 + 0.045 * abs(math.cos(a)) ** 3)
        return (q * math.sin(a), 0.138 + v * (0.055 * abs(math.cos(a)) ** 4 - 0.028 * abs(math.sin(a))), 0.01 + 1.08 * q * math.cos(a))

    m.sheet(brim, 24, 2, col, 'metal', wrap=True)
    m.tube([brim(k / 24, 1) for k in range(24)], 0.0055, trim, tr, 5, closed=True)
    w.band(m, 0.152, 0.016, trim, tr, 0.005)
    return w


@item('helm_plate_1', 'helm_plate_3', 'helm_plate_4', 'helm_plate_5', 'conquistador_morion')
def _(i):
    if i == 'helm_plate_1':
        m = Model(gem='#2fb5a3', acc='#e8bd82')
        rng = random.Random(3)
        w = head(0.134, 1.42, 1.02)
        with m.at((0, 0, w.z0)):  # hammered: every ring is a little uneven
            m.sheet(lambda u, v: (lambda e, q: (e[0] * q * math.sin(u * TAU), e[1], 1.06 * e[0] * q * math.cos(u * TAU)))(w.p[round(v * 7)], 1 + 0.028 * math.sin(u * TAU * 5 + v * 9) * v), 20, 7, lambda u, v: mix(COP[0], '#e09a62', 0.5 + 0.5 * math.sin(u * 31 + v * 17)), 'metal', wrap=True)
        w.band(m, 0.128, 0.022, COP[3], 'metal', 0.007)
        w.studs(m, 0.128, 16, 0.007, '#fff', 'acc', out=0.009)
        m.ball(0.017, COP[2], 'metal', (0, 0.275, 0.01), (1, 0.7, 1))
        for k in (-1, 1):
            with m.at(w.at(FR + k * 1.35, 0.115, 0.002)):
                m.plate([(-0.03, 0.02), (0.03, 0.02), (0.026, -0.06), (0, -0.09), (-0.026, -0.06)], 0.01, COP[0], 'metal')
                m.ball(0.007, COP[2], 'metal', (0, -0.05, 0.006), seg=6, rings=4)
        with m.at(w.at(FR, 0.165, 0.004)):
            m.plate(oval(0.024, 0.024, 12), 0.008, COP[2], 'metal')
            m.gem(0.012, (0, 0, 0.004))
        return m
    if i == 'helm_plate_3':
        m = Model(gem='#e0a030', acc=BRASS)
        w = morion(m, STL[0], BRASS, 0.075)
        for s in (0.009, -0.009):
            m.spiral((s, 0.295, 0.01), 0.026, 0.0035, BRASS, 'metal', 1.8, rot=(0, PI / 2 if s > 0 else -PI / 2, 0))
        w.studs(m, 0.152, 14, 0.0065, '#fff', 'acc', out=0.007)
        for k in (-1, 1):
            with m.at(w.at(FR + k * 1.45, 0.1, 0.002)):
                m.plate([(-0.024, 0.03), (0.024, 0.03), (0.022, -0.05), (0, -0.075), (-0.022, -0.05)], 0.009, STL[0], 'metal')
        with m.at(w.at(FR, 0.185, 0.003, -0.25)):
            m.set_gem(0.013, bezel=BRASS)
        return m
    if i == 'conquistador_morion':
        m = Model(gem='#d8302a', acc=GOLD)
        w = morion(m, '#3b434d', GOLD, 0.115)
        for k, q in enumerate(arc(9, -0.25, 1.5)):
            m.feather((0.0, 0.26 + 0.09 * math.cos(q), 0.02 + 0.1 * math.sin(q)), (0.05 * (-1) ** k, math.cos(q * 0.8), 0.6 + math.sin(q)), 0.2, 0.028, ('#b3242a', '#d9423a')[k % 2], '#f3d9a8' if k % 3 == 0 else '#7a1418', z=(1, 0, 0), curl=0.3)
        for k in (-1, 1):
            with m.at(w.at(FR + k * 0.75, 0.2, 0.002, -0.35)):
                m.spiral((0, 0, 0), 0.03, 0.0045, GOLD, 'metal', 1.9, hand=k)
            with m.at(w.at(FR + k * 1.3, 0.09, 0.002)):
                m.plate([(-0.032, 0.05), (0.032, 0.05), (0.03, -0.05), (0, -0.09), (-0.03, -0.05)], 0.011, '#3b434d', 'metal')
                m.plate(star(0.02, 0.009, 8), 0.007, GOLD, 'metal', (0, -0.01, 0.007))
        with m.at(w.at(FR, 0.19, 0.004, -0.3)):
            m.set_gem(0.02)
        w.studs(m, 0.152, 14, 0.007, '#fff', 'acc', out=0.007)
        return m
    if i == 'helm_plate_4':
        a, d, tr, c = CON
        m = Model(gem='#e0573a', acc=GOLD)
        w = head(0.136, 1.55, 1.08, tail=((0.136, 0.08), (0.13, 0.03), (0.138, -0.03), (0.155, -0.055)))
        w.draw(m, a, 'metal', 20, -(PI - 0.9), PI - 0.9, y1=0.15)
        Wall([e for e in w.p if e[1] > 0.13], w.sz, w.z0).draw(m, a, 'metal')
        for k in (-1, 0, 1):  # three combs
            m.tube([w.at(FR, 0.17, 0.004).translation + Vector((k * 0.045, 0, 0.004 * abs(k))), (k * 0.042, 0.25, -0.07), (k * 0.036, 0.288 - 0.012 * abs(k), 0.01), (k * 0.042, 0.245, 0.095), (k * 0.045, 0.16, 0.148)], 0.008 if k else 0.0125, GOLD if not k else a, 'metal', 6, flat=0.8)
        with m.at((0, 0, 0)):  # a pointed peak shades the eyes
            m.sheet(lambda u, v: ((0.137 + 0.075 * v * math.cos((u - 0.5) * 2.2)) * math.sin(FR + (u - 0.5) * 2.2), 0.152 + 0.006 * v, 0.01 + (0.145 + 0.085 * v * math.cos((u - 0.5) * 2.2)) * math.cos(FR + (u - 0.5) * 2.2)), 10, 2, a, 'metal')
            m.tube([((0.212 - 0.075 * (1 - math.cos(q))) * math.sin(FR + q), 0.158, 0.01 + (0.23 - 0.085 * (1 - math.cos(q))) * math.cos(FR + q)) for q in arc(9, -1.1, 1.1)], 0.0055, GOLD, 'metal', 5)
        for k in (-1, 1):
            with m.at(w.at(FR + k * 0.98, 0.06, 0.006)):
                m.plate([(-0.034, 0.08), (0.034, 0.08), (0.036, -0.02), (0.004, -0.085), (-0.034, -0.05)], 0.012, a, 'metal')
                m.set_gem(0.011, (0, 0.03, 0.006))
        w.band(m, 0.15, 0.016, '#fff', 'acc', a0=-2.0, a1=2.0)
        w.band(m, -0.045, 0.01, GOLD, 'metal', a0=-(PI - 0.95), a1=PI - 0.95)
        for k in range(7):
            m.feather((0.004 * (k - 3), 0.24 - 0.008 * k, 0.1 + 0.008 * k), (0.06 * (k - 3), 0.8 - 0.2 * k, 1), 0.2 + 0.01 * k, 0.025, (c, '#c9453a')[k % 2], '#f0d8a0', z=(1 if k % 2 else -1, 0.3, 0), curl=0.25)
        return m
    a, d, tr, c = TOL  # Toledo Great Helm
    m = Model(gem='#ffd24c', acc=GOLD)
    w = head(0.139, 1.5, 0.95, 1.1, tail=((0.143, 0.09), (0.139, 0.03), (0.126, -0.03), (0.135, -0.07)))
    w.draw(m, a, 'metal', 24)
    w.band(m, 0.135, 0.018, GOLD, 'metal', 0.006).band(m, -0.055, 0.016, GOLD, 'metal', 0.005)
    for k in (-1, 1):
        with m.at(w.at(FR + k * 0.42, 0.092, 0.004)):
            m.box(0.085, 0.013, 0.01, '#0b0d12', 'gloss')
            m.tube([(-0.045, 0.011, 0.003), (0.045, 0.011, 0.003)], 0.0035, GOLD, 'metal', 5)
            m.tube([(-0.045, -0.011, 0.003), (0.045, -0.011, 0.003)], 0.0035, GOLD, 'metal', 5)
        for j in range(8):
            with m.at(w.at(FR + k * (0.28 + 0.16 * (j % 4)), 0.045 - 0.026 * (j // 4), 0.003)):
                m.ball(0.005, '#0b0d12', 'gloss', seg=6, rings=4)
    with m.at(w.at(FR, 0.03, 0.008)):  # a gold keel down the face
        m.plate([(-0.014, 0.1), (0.014, 0.1), (0.018, 0.05), (0.01, -0.085), (-0.01, -0.085), (-0.018, 0.05)], 0.022, GOLD, 'metal')
    for k in range(8):
        q = FR + k * TAU / 8
        with m.at(w.at(q, 0.142, 0.004)):
            h = 0.075 if k % 2 == 0 else 0.05
            m.plate([(-0.02, 0), (-0.024, h * 0.6), (0, h), (0.024, h * 0.6), (0.02, 0)], 0.01, GOLD, 'metal')
            m.ball(0.008, '#fff', 'acc' if k else 'gem', (0, h * 0.5, 0.008), seg=6, rings=4)
    with m.at(w.at(FR, 0.137, 0.012)):
        m.set_gem(0.017)
    m.lathe([(0.02, 0.262), (0.013, 0.285), (0.02, 0.3), (0, 0.312)], GOLD, 'metal', 10)
    for k, q in enumerate(arc(5, -0.7, 0.7)):
        m.feather((0, 0.3, 0.012), (math.sin(q), math.cos(q), 0.5), 0.18, 0.022, (c, PEARL)[k % 2], GOLD, z=(0, 0.4, -1), curl=-0.25)
    return m


# ---------- chests ----------
def torso(rt=0.25, rr=0.262, rw=0.232, sz=0.86, hem=None, low=-0.23):
    p = [(rw * 1.02, low), (rw, -0.19), (rw * 1.03, -0.11), (rr * 0.985, -0.03), (rr, 0.045), (rt, 0.125), (rt * 0.88, 0.185), (rt * 0.68, 0.22), (rt * 0.5, 0.243)]
    if hem:
        p = [(hem[0], hem[1]), ((hem[0] + rw) / 2 + 0.008, (hem[1] + low) / 2)] + p
    return Wall(p, sz, 0.02)


def shoulder(m, s, r, x, y, col, cls='metal', rim=None, rcls='metal', tilt=0.32, sy=0.62):
    with m.at((x * s, y, 0.02), (0, 0, -s * tilt), (1.05, sy, 1)):
        m.lathe(dome_prof(r, PI / 2, 1, 0, 5), col, cls, 14)
        if rim:
            m.ring(r, 0.008, rim, rcls, seg=16, tseg=5)


def folds(m, w, y0, y1, n, col, r=0.007):
    """Soft vertical creases on hanging cloth."""
    for k in range(n):
        q = (k + 0.5) * TAU / n
        m.tube([w.at(q + 0.03 * math.sin(k * 3), y, 0.0).translation for y in arc(4, y0, y1)], [r, r * 0.9, r * 0.6, 0.001], col, 'soft', 5)


def belt(m, w, y, col, buckle=None, h=0.036, cls='soft', t=0.012):
    w.band(m, y, h, col, cls, t)
    if buckle:
        with m.at(w.at(FR, y, t)):
            m.box(0.062, h * 1.35, 0.014, buckle, 'metal')
            m.box(0.03, h * 0.55, 0.018, shade(buckle, 0.45), 'metal')


def neckline(m, w, col, depth=0.09, r=0.009, cls='soft'):
    P = [w.at(FR + q, 0.225 - depth * max(0, 1 - abs(q) / 0.75) ** 0.9, 0.004).translation for q in arc(9, -1.0, 1.0)]
    m.tube([w.at(q, 0.235, 0.002).translation for q in arc(10, FR + 1.0, FR + TAU - 1.0)][::-1] + P[1:-1] if False else P, r, col, cls, 6)
    m.tube([w.at(q, 0.232, 0.002).translation for q in arc(12, -2.2, 2.2)], r, col, cls, 6)


@item('chest_cloth_1', 'chest_cloth_2', 'chest_cloth_3', 'chest_cloth_4', 'chest_cloth_5', 'behique_mending_robe', 'u2_eldermantle')
def _(i):
    t = {'behique_mending_robe': 6, 'u2_eldermantle': 7}.get(i) or int(i[-1])
    a, b, c = (CLOTH + [('#f3efe2', '#3f8f6a', '#c9a86a'), ('#7a4a2b', '#1f8f7a', GOLD)])[t]
    m = Model(gem=['', '#2fb5a3', '#3fa9d8', '#e0a030', '#e0573a', '#ffd24c', '#6fe0a0', '#e0a030'][t], acc=GOLD if t > 2 else '#c08a3c', glow='#7af0a8', glow_power=1.0)
    w = torso(0.25, 0.262, 0.232, 0.86, (0.272 + 0.006 * min(t, 5), -0.33 - (0.05 if t in (4, 6) else 0)))
    w.draw(m, a, 'soft', 24)
    folds(m, w, -0.23, w.p[0][1], 16, shade(a, 0.86))
    for s in (-1, 1):  # short sleeves
        with m.at((s * 0.25, 0.115, 0.02), (0, 0, s * 0.62)):
            m.lathe([(0.05, 0.05), (0.082, 0.02), (0.094, -0.035), (0.102, -0.1)], a, 'soft', 14)
            m.ring(0.102, 0.008, b, 'soft', (0, -0.1, 0), seg=16, tseg=5)
    neckline(m, w, b)
    if t == 1:
        belt(m, w, -0.2, b, None, 0.022)
        w.band(m, -0.3, 0.012, b, t=0.004)
        for k in (-1, 1):
            m.tube([w.at(FR, -0.2, 0.02).translation, w.at(FR + k * 0.08, -0.25, 0.024).translation, w.at(FR + k * 0.12, -0.32, 0.02).translation], 0.007, b, 'soft', 5)
        m.ball(0.017, b, 'soft', w.at(FR, -0.2, 0.018).translation)
        for k in range(4):  # laced throat
            with m.at(w.at(FR, 0.15 - 0.022 * k, 0.004)):
                m.box(0.034, 0.005, 0.005, b, 'soft', rot=(0, 0, 0.5 * (-1) ** k))
        w.band(m, 0.075, 0.01, '#fff', 'acc', 0.003)
    if t == 2:
        belt(m, w, -0.2, c, None, 0.034)
        for y, n in ((-0.29, 22), (0.09, 22)):
            for k in range(n):
                with m.at(w.at(k * TAU / n, y, 0.002)):
                    m.plate([(-0.021, 0), (0, 0.021), (0.021, 0), (0, -0.021)], 0.005, b if k % 2 else c, 'soft')
        w.band(m, 0.12, 0.007, b, t=0.004).band(m, 0.06, 0.007, b, t=0.004).band(m, -0.322, 0.012, b, t=0.004)
        with m.at(w.at(FR, -0.05, 0.002)):  # a resist-dyed sun
            m.ring(0.035, 0.005, b, 'soft', axis='z', seg=16)
            m.spiral((0, 0, 0), 0.026, 0.004, b, 'soft', 1.8)
            for k in range(8):
                m.box(0.007, 0.022, 0.005, b, 'soft', (0.053 * math.sin(k * PI / 4), 0.053 * math.cos(k * PI / 4), 0), (0, 0, -k * PI / 4))
        with m.at(w.at(FR + 0.5, -0.2, 0.014)):
            m.set_gem(0.014)
        w.band(m, -0.2, 0.008, '#fff', 'acc', 0.016)
    if t == 3:
        w.feathers(m, -0.27, 0.12, 0.02, 26, (b, c, '#e0a030'), (PEARL, '#24405a'), splay=0.18)
        w.band(m, -0.265, 0.02, b, t=0.007)
        w.feathers(m, 0.16, 0.095, 0.02, 20, (b, '#24405a', c), (GOLD, PEARL), splay=0.55, out=0.0)
        w.band(m, 0.165, 0.018, c, t=0.006)
        belt(m, w, -0.2, c, GOLD, 0.03)
        for k in range(12):
            with m.at(w.at(k * TAU / 12, -0.04, 0.002)):
                m.plate([(-0.018, -0.012), (0, 0.016), (0.018, -0.012), (0, 0.0)], 0.005, b if k % 2 else c, 'soft')
        w.band(m, 0.18, 0.008, '#fff', 'acc', 0.006)
        with m.at(w.at(FR, 0.1, 0.012)):
            m.set_gem(0.017)
    if t in (4, 6):
        mant = Wall([(0.33, 0.02), (0.3, 0.09), (0.25, 0.155), (0.175, 0.215), (0.13, 0.243)], 0.84, 0.02)  # mantle over the shoulders
        mant.draw(m, b if t == 4 else b, 'soft', 24)
        mant.band(m, 0.03, 0.014, c, 'metal' if t == 4 else 'soft', 0.004)
        mant.fringe(m, 0.022, 0.045, 34, (c, a) if t == 4 else ('#c9a86a', '#f3efe2'), w=0.012)
        Q = Wall([(w.r(y) + 0.008, y) for y in (-0.35, -0.29, -0.23, -0.19, -0.11, -0.03, 0.045, 0.1)], 0.86, 0.02)
        Q.draw(m, b, 'soft', 6, FR - 0.32, FR + 0.32)
        for y in (-0.34, -0.3):
            Q.band(m, y, 0.01, c, 'metal' if t == 4 else 'soft', 0.004, FR - 0.32, FR + 0.32, 6)
        belt(m, w, -0.195, '#6a3a20', None, 0.034, t=0.016)
        with m.at(mant.at(FR, 0.075, 0.008, -0.5)):
            m.plate(oval(0.05, 0.05, 18), 0.012, GOLD if t == 4 else '#c9a86a', 'metal')
            if t == 4:
                m.ring(0.036, 0.004, '#a0561c', 'metal', (0, 0, 0.007), 'z', 16)
                m.gem(0.018, (0, 0, 0.006))
            else:
                m.face(0.06, 0.07, 0.03, '#f3efe2', 'glow', (0, 0, 0.008))
        for k in (-1, 1):  # remedy pouch and gourd at the belt
            p = w.at(FR + k * 0.72, -0.235, 0.032).translation
            m.ball(0.028, ('#a8743c', '#8f5a34')[k > 0], 'soft', p, (1, 1.2, 0.8))
            m.ring(0.013, 0.004, c, 'metal', (p.x, p.y + 0.032, p.z), seg=8)
        w.band(m, -0.36, 0.012, '#fff', 'acc', 0.004)
        for k in (-1, 1):
            if t == 6:  # living green threads run down the white robe
                m.tube([w.at(FR + k * (0.42 + 0.07 * math.sin(y * 24)), y, 0.004).translation for y in arc(12, -0.34, 0.03)], 0.0045, '#fff', 'glow', 4)
                m.tube([w.at(FR + k * (1.0 + 0.07 * math.sin(y * 21)), y, 0.004).translation for y in arc(12, -0.34, 0.03)], 0.0045, '#fff', 'glow', 4)
                for j in range(4):
                    with m.at(w.at(FR + k * (0.5 + 0.08 * (j % 2)), -0.3 + 0.08 * j, 0.006)):
                        m.blade([(0, 0, 0.002), (0.016, 0, 0.01), (0.036, 0, 0)], 0.003, '#4f9a5a', 'soft', rot=(0, 0, -k * 0.9))
    if t == 5:
        for y, n, r in ((-0.31, 22, 0.05), (-0.255, 21, 0.05), (-0.14, 19, 0.048), (-0.085, 20, 0.048), (-0.03, 21, 0.048)):
            for k in range(n):
                with m.at(w.at((k + 0.5 * (int(y * 1000) % 2)) * TAU / n, y, 0.003, 0.12)):
                    m.shellfan(r * 0.8, (0, 0, 0), (0, 0, PI), '#fdeee0', ('#e8a0a8', '#b58ad0')[k % 2], 3, 0.2)
        belt(m, w, -0.2, GOLD, GOLD, 0.034, 'metal')
        col = Wall([(0.29, 0.085), (0.262, 0.125), (0.215, 0.18), (0.14, 0.236)], 0.85, 0.02)
        col.draw(m, GOLD, 'metal', 24)
        for y, n in ((0.105, 22), (0.15, 18), (0.2, 14)):
            col.studs(m, y, n, 0.0085, PEARL if y != 0.15 else '#1f9f8a', 'gloss')
        col.band(m, 0.087, 0.01, '#fff', 'acc', 0.004)
        with m.at(col.at(FR, 0.12, 0.004, -0.5)):
            m.set_gem(0.026)
    if t == 7:  # Elder's Mantle: a great feather cape over a carved bone breast
        cape = Wall([(0.35, -0.02), (0.325, 0.06), (0.27, 0.14), (0.185, 0.21), (0.14, 0.243)], 0.88, 0.03)
        cape.draw(m, '#4a2c1c', 'soft', 24)
        for y, L, n, cs in ((0.02, 0.21, 26, ('#1f8f7a', '#24406a')), (0.075, 0.15, 24, ('#c8402f', '#e0a030')), (0.13, 0.11, 20, (PEARL, '#1f8f7a')), (0.175, 0.08, 16, ('#c8402f', '#7a1f28'))):
            cape.feathers(m, y, L, 0.026, n, cs, (GOLD, '#1a2a3a') if n != 20 else ('#c8402f',), FR + 0.35, FR + TAU - 0.35, splay=0.22)
        for k in range(5):
            for s in (-1, 1):
                m.tube([w.at(FR + s * 0.06, 0.06 - 0.036 * k, 0.012).translation, w.at(FR + s * 0.35, 0.052 - 0.036 * k, 0.012).translation], 0.0125, BONE, 'soft', 6)
        m.tube([w.at(FR, y, 0.014).translation for y in (0.09, 0.0, -0.12)], 0.009, GOLD, 'metal', 6)
        with m.at(w.at(FR, 0.12, 0.022)):
            m.face(0.08, 0.09, 0.04, '#c9973a', 'gem', cls='metal')
        belt(m, w, -0.2, '#1f8f7a', GOLD, 0.034)
        w.band(m, -0.3, 0.012, '#fff', 'acc', 0.004)
        cape.studs(m, 0.215, 12, 0.012, '#c8402f', 'gloss')
    return m


@item('c_jerkin', 'c_coat', 'chest_hide_3', 'chest_hide_4', 'chest_hide_5', 'ceiba_shade_coat')
def _(i):
    t = {'c_jerkin': 1, 'c_coat': 2, 'ceiba_shade_coat': 6}.get(i) or int(i[-1])
    a, b, c = (HIDE + [('#4d6138', '#5d4630', '#a9c47a')])[t]
    m = Model(gem=['', '#2fb5a3', '#3fa9d8', '#e0a030', '#7bd65a', '#59d0f0', '#9be86a'][t], acc=[0, BRASS, BRASS, BRASS, GOLD, '#cfe0e6', '#a9c47a'][t], glow='#b8f07a')
    cls = 'gloss' if t == 5 else 'soft'
    long = t in (2, 6)
    w = torso(0.255, 0.267, 0.236, 0.86, (0.29, -0.42) if long else (0.262, -0.29))
    if long:  # a coat: closed on the breast, open below the belt, its tails apart
        w.draw(m, a, cls, 24, y0=-0.2)
        w.draw(m, a, cls, 20, -(PI - 0.38), PI - 0.38, y1=-0.19)
        for s in (-1, 1):
            m.tube([w.at(FR + s * 0.38, y, 0.002).translation for y in (-0.2, -0.27, -0.34, -0.42)], 0.008, b, 'soft', 5)
        folds(m, w, -0.23, -0.42, 12, shade(a, 0.82))
        w.band(m, -0.412, 0.02, b, 'soft', 0.004, -(PI - 0.38), PI - 0.38)
    else:
        w.draw(m, a, cls, 24)
    m.tube([w.at(FR, y, 0.003).translation for y in (0.19, 0.1, 0.0, -0.1, -0.2)], 0.0065, b, 'soft', 5)
    if t < 6:
        w.band(m, 0.222, 0.02, b, 'soft', 0.007)
    belt(m, w, -0.195, b if t != 4 else '#5e2f1c', [0, BRASS, BRASS, BONE, GOLD, '#cfe0e6', None][t], 0.038)
    w.band(m, -0.174, 0.007, '#fff', 'acc', 0.013)
    if t == 1:
        for k in range(6):  # cross-lacing
            for s in (-1, 1):
                m.tube([w.at(FR + s * 0.13, 0.13 - 0.045 * k, 0.005).translation, w.at(FR, 0.108 - 0.045 * k, 0.012).translation, w.at(FR - s * 0.13, 0.086 - 0.045 * k, 0.005).translation], 0.0042, c, 'soft', 4)
        for s in (-1, 1):
            m.tube([w.at(FR + s * 0.75, y, 0.002).translation for y in (0.17, 0.05, -0.08, -0.17)], 0.004, b, 'soft', 4)
            shoulder(m, s, 0.1, 0.25, 0.09, a, 'soft', b, 'soft', 0.5)
        w.fringe(m, -0.27, 0.05, 26, (a, b), w=0.016)
    if t == 2:
        for s in (-1, 1):
            for y in (0.12, 0.05, -0.02, -0.09, -0.15):
                m.ball(0.009, BRASS, 'metal', w.at(FR + s * 0.16, y, 0.004).translation, seg=7, rings=5)
            shoulder(m, s, 0.112, 0.255, 0.095, b, 'soft', c, 'soft', 0.42)
            with m.at(w.at(FR + s * 0.62, 0.17, 0.012, -0.9)):  # wide lapels
                m.plate([(-0.055, 0.045), (0.05, 0.05), (0.04, -0.05), (-0.02, -0.09)], 0.012, b, 'soft')
            with m.at(w.at(FR + s * 0.75, -0.28, 0.004)):
                m.box(0.075, 0.075, 0.018, shade(a, 1.15), 'soft')
                m.plate([(-0.042, 0.04), (0.042, 0.04), (0.03, 0.008), (0, -0.004), (-0.03, 0.008)], 0.024, b, 'soft')
                m.gem(0.008, (0, 0.012, 0.014))
    if t == 3:
        for s in (-1, 1):  # quilted panels, bone toggles
            for y in (0.1, 0.03, -0.04, -0.11):
                with m.at(w.at(FR + s * 0.55, y, 0.0)):
                    m.box(0.13, 0.058, 0.012, shade(a, 1.1 - 0.08 * (y < 0)), 'soft', bevel=0.4)
                with m.at(w.at(FR, y, 0.008)):
                    m.ball(0.008, BONE, 'gloss', (0, 0, 0), (3.2, 1, 1))
            shoulder(m, s, 0.11, 0.258, 0.09, a, 'soft', b, 'soft', 0.42)
            m.beads([w.at(FR + s * 0.95, 0.12 - 0.035 * k, 0.006).translation for k in range(7)], 0.0075, ['#c8402f', PEARL, '#1f7f86'])
        w.fur(m, 0.225, 0.05, 22, ('#e6d7b6', '#c9b48a'), 2, r=0.014, step=0.018)
        w.fringe(m, -0.27, 0.06, 28, (b, a), w=0.015)
        with m.at(w.at(FR, 0.15, 0.02)):
            m.set_gem(0.013, bezel=BONE)
    if t == 4:
        w.spots(m, -0.27, 0.17, 46, 0.021, b, FR + 0.16, FR + TAU - 0.16)
        w.fur(m, 0.23, 0.06, 24, ('#f1dfb4', '#dba43e'), 2, r=0.016, step=0.02)
        for s in (-1, 1):
            shoulder(m, s, 0.112, 0.258, 0.09, a, 'soft', '#f1dfb4', 'soft', 0.42)
            for j in range(4):
                m.cone(0.01, 0.05, '#fff6e0', 'gloss', tuple(w.at(FR + s * (0.12 + 0.17 * j), 0.132 + 0.012 * j, 0.016).translation), (PI, 0, 0), 6)
        m.tube([w.at(FR + q, 0.13 + 0.03 * abs(q), 0.013).translation for q in arc(11, -0.8, 0.8)], 0.005, '#5e2f1c', 'soft', 5)
        with m.at(w.at(FR, 0.12, 0.02)):
            m.set_gem(0.016)
        w.fringe(m, -0.27, 0.05, 26, ('#5e2f1c', '#f1dfb4'), w=0.014)
    if t == 5:
        for y in (0.115, 0.055, -0.005, -0.065, -0.125, -0.245):  # overlapping sea-cow lames, bone-riveted
            w.band(m, y, 0.062, mix(a, '#8fa6b0', 0.3 if int(abs(y) * 1000) % 2 else 0.05), 'gloss', 0.013)
            w.studs(m, y - 0.012, 14, 0.0065, c, 'gloss', out=0.013)
        for s in (-1, 1):
            shoulder(m, s, 0.12, 0.262, 0.1, a, 'gloss', c, 'gloss', 0.36)
            shoulder(m, s, 0.105, 0.285, 0.05, shade(a, 0.85), 'gloss', None, tilt=0.4)
            for j in range(3):
                m.cone(0.014, 0.05 - 0.008 * j, c, 'gloss', (s * (0.24 + 0.05 * j), 0.17 - 0.028 * j, 0.02), (0, 0, -s * (0.3 + 0.3 * j)), 6)
        with m.at(w.at(FR, 0.08, 0.018)):
            m.plate([(-0.05, 0.035), (0, 0.055), (0.05, 0.035), (0.036, -0.03), (0, -0.065), (-0.036, -0.03)], 0.014, c, 'gloss')
            m.set_gem(0.018, (0, 0, 0.007), bezel='#8fb8c8')
    if t == 6:  # bark and leaves
        rng = random.Random(8)
        for y, n in ((-0.38, 24), (-0.32, 23), (-0.26, 21), (-0.12, 19), (-0.06, 19), (0.0, 20), (0.06, 20), (0.12, 20), (0.17, 16)):
            for k in range(n):
                q = (k + 0.5 * (int(abs(y) * 100) % 2)) * TAU / n
                if y < -0.2 and abs((q % TAU) - FR) < 0.42 or abs((q % TAU) - FR) < 0.1:
                    continue
                with m.at(w.at(q, y + 0.02, 0.004, 0.2)):
                    m.blade([(0, 0, 0.004), (-0.03, 0, 0.022), (-0.06, 0, 0.014), (-0.085, 0, 0)], 0.003, ('#5f7f3c', '#4a6a34', '#7f9a48', '#3d5530')[rng.randrange(4)], 'soft', rot=(0, 0, rng.uniform(-0.25, 0.25)))
        for s in (-1, 1):
            shoulder(m, s, 0.115, 0.256, 0.1, '#6b5238', 'soft', '#4a3826', 'soft', 0.4)
            for j in range(4):
                m.cone(0.012, 0.045, '#4a3826', 'soft', (s * (0.2 + 0.045 * j), 0.178 - 0.022 * j, 0.0 + 0.03 * (j % 2)), (0, 0, -s * (0.1 + 0.3 * j)), 5)
        m.tube([w.at(FR - 0.6 + 1.2 * q, 0.16 - 0.3 * q + 0.02 * math.sin(q * 14), 0.014).translation for q in arc(12, 0, 1)], 0.008, '#6b5238', 'soft', 5)
        with m.at(w.at(FR, 0.05, 0.014)):
            m.ball(0.024, '#fff', 'glow', s=(0.8, 1.3, 0.5))
            m.ring(0.03, 0.007, '#6b5238', 'soft', axis='z', seg=12)
        w.band(m, 0.225, 0.024, '#6b5238', 'soft', 0.01)
    return m


def cuirass(m, met, tier, edge=None, cls='metal', fauld=3, lames=2, ridge=True, wear=None):
    a, d, tr, c = met
    e = edge or tr
    u = Wall([(0.214, -0.4), (0.2, -0.22), (0.212, 0.0), (0.225, 0.12), (0.15, 0.225)], 0.8, 0.02).draw(m, d, 'soft', 16)
    w = Wall([(0.2, -0.205), (0.203, -0.175), (0.225, -0.09), (0.247, 0.0), (0.254, 0.055), (0.243, 0.12), (0.212, 0.172), (0.172, 0.205)], 0.82, 0.02)
    w.draw(m, wear or a, cls, 24)
    # breastplate stands proud of the back plate
    b = Wall([(r + 0.012 * math.sin(max(0, min(1, (y + 0.2) / 0.37)) * PI) + 0.004, y) for r, y in w.p[1:-1]], 0.86, 0.016)
    b.draw(m, wear or a, cls, 14, FR - 1.12, FR + 1.12)
    for s in (-1, 1):
        m.tube([b.at(FR + s * 1.12, y, 0.001).translation for y in (-0.175, -0.09, 0.0, 0.055, 0.12, 0.17)], 0.0055, e, 'metal', 5)
    if ridge:
        m.tube([b.at(FR, y, 0.002).translation for y in (-0.18, -0.09, 0.0, 0.055, 0.12, 0.165)], [0.006, 0.009, 0.012, 0.011, 0.008, 0.005], a, cls, 6)
    g = Wall([(0.215, 0.162), (0.178, 0.195), (0.15, 0.225), (0.15, 0.255)], 0.84, 0.02).draw(m, a, cls, 18)
    m.ring(0.151, 0.0065, '#fff', 'acc', (0, 0.255, 0.02), seg=20, tseg=5, sz=0.84)
    for s in (-1, 1):
        shoulder(m, s, 0.12, 0.262, 0.105, a, cls, e)
        shoulder(m, s, 0.109, 0.28, 0.056, a, cls, e if tier > 2 else None)
        if lames > 2:
            shoulder(m, s, 0.098, 0.294, 0.01, a, cls, e)
        m.ball(0.0095, tr, 'metal', (s * 0.262, 0.182, 0.02), seg=7, rings=5)
    for k in range(fauld):
        F = Wall([(0.226 + 0.013 * k, -0.292 - 0.052 * k), (0.206 + 0.012 * k, -0.222 - 0.052 * k)], 0.88, 0.02).draw(m, a, cls, 20)
        F.band(m, -0.287 - 0.052 * k, 0.008, e if tier > 2 or k == fauld - 1 else shade(a, 0.7), 'metal', 0.004)
    w.band(m, -0.205, 0.032, c, 'soft', 0.012)
    with m.at(w.at(FR, -0.205, 0.016)):
        m.box(0.066, 0.046, 0.014, e, 'metal')
        m.box(0.032, 0.02, 0.018, shade(e, 0.45), 'metal')
    return w, b


def cloak(m, col, hem, x=0.27, y0=0.2, y1=-0.42, stripes=None, cls='soft'):
    """A cape down the back, in folds."""

    def f(u, v):
        q = (u - 0.5) * 2
        z = 0.2 + 0.12 * v + (0.012 + 0.022 * v) * math.sin(q * 11) - 0.11 * q * q * (1 - 0.4 * v)
        return (q * x * (0.78 + 0.36 * v), y0 + (y1 - y0) * v - 0.02 * (1 - q * q) * v, z)

    m.sheet(f, 18, 9, stripes or (lambda u, v: hem if v > 0.92 else col), cls)
    m.tube([f(k / 18, 1) for k in range(19)], 0.006, hem, 'soft', 4)
    return f


@item('chest_plate_2', 'chest_plate_4', 'chest_plate_5', 'last_breath_cuirass', 'm_unbroken', 'stormwake_cloak')
def _(i):
    if i == 'chest_plate_2':
        m = Model(gem='#3fa9d8', acc='#e8bd82')
        w, b = cuirass(m, COP, 2, lames=2)
        for s in (-1, 1):
            with m.at(b.at(FR + s * 0.42, 0.075, 0.003)):
                m.spiral((0, 0, 0), 0.04, 0.005, COP[2], 'metal', 2, hand=s)
        b.studs(m, -0.13, 9, 0.007, COP[2], 'metal', FR - 0.9, FR + 0.9)
        with m.at(b.at(FR, 0.06, 0.012)):
            m.set_gem(0.016, bezel=COP[2])
        return m
    if i == 'chest_plate_4':
        m = Model(gem='#e0573a', acc=GOLD)
        w, b = cuirass(m, CON, 4, lames=3)
        with m.at(b.at(FR, 0.03, 0.01)):  # gilt cross and sunburst
            m.plate(star(0.062, 0.034, 8), 0.008, GOLD, 'metal')
            m.plate(oval(0.026, 0.026, 12), 0.014, '#7a1f1f', 'gloss')
            m.gem(0.018, (0, 0, 0.006))
        for s in (-1, 1):
            m.tube([b.at(FR + s * (0.25 + 0.55 * q), 0.13 - 0.24 * q, 0.003).translation for q in arc(7, 0, 1)], 0.005, GOLD, 'metal', 5)
            m.tube([b.at(FR + s * (0.4 + 0.55 * q), 0.13 - 0.2 * q, 0.003).translation for q in arc(7, 0, 1)], 0.0035, GOLD, 'metal', 5)
            for k in range(5):  # slashed crimson sleeves
                m.ball(0.026, ('#a02a2a', '#e8c070')[k % 2], 'soft', (s * (0.3 + 0.008 * k), -0.035, -0.045 + 0.033 * k), (0.9, 1.5, 0.8), 7, 5)
        for k in range(20):  # white ruff
            q = k * TAU / 20
            m.ball(0.019, '#f4eee0', 'soft', (0.15 * math.sin(q), 0.266, 0.02 + 0.125 * math.cos(q)), (0.75, 0.8, 1.2) if abs(math.sin(q)) < 0.7 else (1.2, 0.8, 0.75), 6, 4)
        return m
    if i == 'chest_plate_5':
        m = Model(gem='#ffd24c', acc=GOLD)
        w, b = cuirass(m, TOL, 5, lames=3)
        for s in (-1, 1):
            with m.at(b.at(FR + s * 0.45, 0.085, 0.003)):
                m.spiral((0, 0, 0), 0.042, 0.005, GOLD, 'metal', 2.2, hand=s)
            m.tube([b.at(FR + s * (0.12 + 0.1 * math.sin(q * 9)), 0.02 - 0.18 * q, 0.004).translation for q in arc(14, 0, 1)], 0.0042, GOLD, 'metal', 5)
            m.tube([b.at(FR + s * (0.62 + 0.06 * math.sin(q * 9)), 0.02 - 0.18 * q, 0.004).translation for q in arc(14, 0, 1)], 0.0042, GOLD, 'metal', 5)
            with m.at((s * 0.292, 0.172, -0.045), (0.3, PI - s * 0.7, 0)):  # lion bosses on the shoulders
                m.ball(0.032, GOLD, 'metal', s=(1, 1, 0.7))
                for k in range(9):
                    m.ball(0.0115, GOLD, 'metal', (0.032 * math.cos(k * TAU / 9), 0.032 * math.sin(k * TAU / 9), 0), seg=6, rings=4)
                m.ball(0.014, '#c9912c', 'metal', (0, -0.01, 0.02), (1.2, 0.8, 1), 6, 4)
        with m.at(b.at(FR, 0.075, 0.012)):
            m.plate([(-0.044, 0.034), (0.044, 0.034), (0.038, -0.02), (0, -0.056), (-0.038, -0.02)], 0.012, GOLD, 'metal')
            m.set_gem(0.024, (0, -0.002, 0.007))
        cloak(m, '#2d4c86', GOLD, 0.24, 0.18, -0.38)
        return m
    if i == 'last_breath_cuirass':
        m = Model(gem='#8ff0ff', acc='#6f7f8c', glow='#8fe8ff', glow_power=1.6)
        w, b = cuirass(m, ('#4a525c', '#15181d', '#6f7f8c', '#22272e'), 4, lames=3, ridge=False)
        with m.at(b.at(FR, 0.045, 0.002)):  # the breast is broken open; the last breath glows inside
            m.plate([(-0.03, 0.05), (0.01, 0.062), (0.036, 0.02), (0.02, -0.045), (-0.012, -0.062), (-0.036, -0.012)], 0.012, '#fff', 'glow')
            for k in range(8):
                q = k * TAU / 8 + 0.3
                m.plate([(0, -0.02), (0.046, -0.004), (0.02, 0.026)], 0.012, '#5d6874', 'metal', (0.04 * math.cos(q), 0.05 * math.sin(q), 0.008), (0.0, 0.35, q))
        rng = random.Random(6)
        for k in range(7):
            q, y = k * TAU / 7, 0.045
            P = [(0.045 * math.cos(q), 0.06 * math.sin(q))]
            for j in range(3):
                P.append((P[-1][0] + 0.034 * math.cos(q + rng.uniform(-0.8, 0.8)), P[-1][1] + 0.034 * math.sin(q + rng.uniform(-0.8, 0.8))))
            m.tube([b.at(FR + x / 0.24, max(-0.17, min(0.16, y + v)), 0.003).translation for x, v in P], [0.006, 0.005, 0.0035, 0.001], '#fff', 'glow', 4)
        for s in (-1, 1):
            for k in range(3):
                m.cone(0.015, 0.075 - 0.014 * k, '#6f7f8c', 'metal', (s * (0.245 + 0.045 * k), 0.178 - 0.03 * k, 0.02), (0, 0, -s * (0.2 + 0.35 * k)), 6)
        return m
    if i == 'm_unbroken':
        m = Model(gem='#5ff0e0', acc=GOLD, glow='#66f0e6', glow_power=1.4)
        w, b = cuirass(m, ('#f2ead9', '#174a52', GOLD, '#1f7f86'), 5, cls='gloss', lames=3, ridge=False, wear=lambda v: mix('#2f9a9a', '#f6efe0', (v[1] + 0.16) / 0.2))
        for j, y in enumerate((-0.115, -0.045)):  # waves break on the breast and never pass
            for k, q in enumerate(arc(7, -0.9, 0.9)):
                with m.at(b.at(FR + q, y, 0.004)):
                    m.spiral((0, 0, 0), 0.031, 0.007, (GOLD, '#dff8f4')[j], ('metal', 'gloss')[j], 1.5, rot=(0, 0, 0.6), hand=1 if q >= 0 else -1)
        with m.at(b.at(FR, 0.07, 0.01)):
            m.shellfan(0.085, (0, 0.012, 0), col='#fff6ea', col2='#f0b89a', ribs=9)
            m.ball(0.021, '#fff', 'glow', (0, -0.018, 0.022))
        for s in (-1, 1):
            m.shellfan(0.13, (s * 0.268, 0.148, 0.015), (-PI / 2 + 0.2, s * 0.5, -s * PI / 2), '#fff6ea', '#7fd0c8', 9, 0.3)
            for k in range(4):
                coral_branch(m, (s * (0.2 + 0.03 * k), 0.175 - 0.012 * k, 0.07), (s * (0.2 + 0.22 * k), 1, 0.25), 0.05, 0.009, '#e2604f', 1, random.Random(k))
        w.studs(m, 0.15, 14, 0.009, PEARL, 'gloss', -1.6, 1.6)
        cloak(m, '#1f7f86', '#dff8f4', 0.24, 0.18, -0.4, lambda u, v: mix('#174a52', '#5fc8c4', v) if v < 0.88 else '#f2fbf8')
        return m
    m = Model(gem='#7fd0ff', acc='#aac4d6', glow='#9fdcff', glow_power=1.4)  # Stormwake Cloak
    w, b = cuirass(m, ('#4f6f86', '#1b2733', '#aac4d6', '#22364a'), 4, lames=2)
    f = cloak(m, '#22405e', '#dcecf6', 0.33, 0.215, -0.46, lambda u, v: mix('#1b2f48', '#3f7f9e', v ** 2) if v < 0.86 else '#e6f3fa')
    for x, y, r in ((-0.12, -0.1, 0.075), (0.13, -0.2, 0.06), (0.0, -0.3, 0.05)):  # storm coils on the back
        m.spiral((x, y, 0.315 + 0.12 * (-y) * 0.4 - 0.5 * x * x), r, 0.007, '#fff', 'glow', 2.1)
    for s in (-1, 1):
        for y, r in ((0.09, 0.03), (0.0, 0.026)):
            with m.at(b.at(FR + s * 0.5, y, 0.003)):
                m.spiral((0, 0, 0), r, 0.0045, '#dcecf6', 'metal', 1.8, hand=s)
        with m.at((s * 0.15, 0.215, -0.085), (0.5, PI - s * 0.4, 0)):
            m.set_gem(0.02, bezel='#dcecf6')
        m.tube([(s * 0.15, 0.215, -0.085), (s * 0.23, 0.2, 0.02), (s * 0.2, 0.2, 0.15)], 0.017, '#3f7f9e', 'soft', 6)
    m.tube([b.at(FR + q, 0.13 - 0.03 * math.cos(q * 1.8), 0.012).translation for q in arc(9, -0.72, 0.72)], 0.0055, '#dcecf6', 'metal', 5)
    return m


# ---------- gloves ----------
def hand(m, col, cls='soft', fingers=True, bare=False):
    """A half-closed fist where the hand bone carries it."""
    m.ball(0.052, col, cls, (0.02, -0.342, -0.052), (0.95, 1.12, 0.95), 10, 7)
    if fingers:
        for k in range(4):
            x = 0.02 + (k - 1.5) * 0.0215
            m.tube([(x, -0.375, -0.082), (x, -0.392, -0.105), (x, -0.375, -0.123), (x, -0.35, -0.115)], [0.0125, 0.0135, 0.0125, 0.01], ('#a8694a' if bare else col), 'soft' if bare else cls, 6)
        m.tube([(-0.022, -0.325, -0.068), (-0.03, -0.35, -0.09), (-0.012, -0.366, -0.112)], [0.0135, 0.014, 0.009], ('#a8694a' if bare else col), 'soft' if bare else cls, 6)


def arm(rt=0.074, rm=0.069, rb=0.059, y0=-0.29, y1=-0.1):
    return Wall([(rb, y0), (rm * 0.97, (y0 + y1) / 2 - 0.02), (rt, y1)], 1.0, 0.0, 0.012)


def gauntlet(m, met, t, cls='metal'):
    a, d, tr, c = met
    arm(0.068, 0.064, 0.056).draw(m, d, 'soft', 12)
    hand(m, d, 'soft')
    w = Wall([(0.066, -0.285), (0.064, -0.24), (0.072, -0.16), (0.083, -0.095)], 1.0, 0.0, 0.012).draw(m, a, cls, 18)
    w.band(m, -0.1, 0.012, tr, 'metal', 0.005).band(m, -0.278, 0.01, tr, 'metal', 0.004)
    for k in range(3 if t > 1 else 2):  # lames over the back of the hand
        with m.at((0.02, -0.308 - 0.026 * k, -0.052 - 0.008 * k), (0.12 + 0.1 * k, 0, 0)):
            m.lathe([(0.058 - 0.002 * k, 0.016), (0.061 - 0.002 * k, -0.016)], a, cls, 10, 0.95, FR - 1.7, FR + 1.7)
    for k in range(4):
        x = 0.02 + (k - 1.5) * 0.0215
        m.box(0.02, 0.026, 0.022, a if t < 4 else tr, cls if t < 4 else 'metal', (x, -0.392, -0.113), (0.5, 0, 0), 0.3)
        m.box(0.018, 0.022, 0.012, a, cls, (x, -0.362, -0.134), (0.1, 0, 0), 0.3)
    return w


@item('g_hand_wrap', 'gloves_cloth_2', 'g_lodestone', 'gloves_cloth_4', 'gloves_cloth_5', 'pedernal_stealth_gloves', 'tide_scribe_gloves', 'u2_stormhands')
def _(i):
    t = {'g_hand_wrap': 1, 'g_lodestone': 3, 'pedernal_stealth_gloves': 6, 'tide_scribe_gloves': 7, 'u2_stormhands': 8}.get(i) or int(i[-1])
    a, b, c = (CLOTH + [('#26242e', '#4a4660', '#8b8f9a'), ('#e9e2cc', '#24507a', '#c9a86a'), ('#33455c', '#c9d8e6', '#8fa9c0')])[t]
    if t == 3:
        a, b, c = '#3a4450', '#c9b48a', '#9aa4ae'
    m = Model(gem=['', '#2fb5a3', '#3fa9d8', '#e0a030', '#e0573a', '#ffd24c', '#8f7bff', '#3fa9d8', '#9fdcff'][t], acc=['', '#c08a3c', BRASS, BRASS, GOLD, GOLD, '#8b8f9a', '#c9a86a', '#c9d8e6'][t], glow='#9fdcff', glow_power=1.8)
    m.part('R')
    hand(m, a if t != 1 else b if False else a, bare=t in (1, 6))
    w = arm()
    if t in (1, 6):
        rng = random.Random(t)
        for k in range(11):  # wound strips
            y = -0.105 - 0.0185 * k
            r = w.r(y) + 0.001 + 0.0016 * (k % 2)
            tilt = 0.2 * (-1) ** (k // 3)
            m.tube([(0.012 + r * math.sin(q), y + r * tilt * math.sin(q), r * math.cos(q)) for q in arc(13, 0, TAU)[:-1]], 0.0115, mix(a, shade(a, 0.78), rng.random()), 'soft', 5, closed=True, flat=0.42, up=(0, 1, 0))
        for k in range(3):
            m.tube([(0.02 + 0.053 * math.sin(q), -0.335 - 0.016 * k + 0.01 * math.sin(q), -0.052 + 0.053 * math.cos(q)) for q in arc(13, 0, TAU)[:-1]], 0.01, a, 'soft', 5, closed=True, flat=0.42, up=(0, 1, 0))
        m.tube([(0.08, -0.13, 0.01), (0.095, -0.17, 0.02), (0.085, -0.215, 0.015)], [0.007, 0.01, 0.002], b, 'soft', 5, flat=0.3)
        m.ring(0.0665, 0.0045, '#fff', 'acc', (0.012, -0.2, 0), seg=14, tseg=5)
        if t == 6:
            for k in range(3):  # flint slivers sheathed along the forearm
                with m.at(w.at(FR + 0.5 * (k - 1), -0.14, 0.016)):
                    m.blade([(0.03, 0, 0.007), (0, 0, 0.012), (-0.05, 0, 0.011), (-0.105, 0, 0)], 0.007, '#6a6f7c', 'gloss')
                    m.box(0.032, 0.014, 0.018, b, 'soft', (0, 0.002, 0))
            with m.at((0.02, -0.33, -0.105), (0, PI, 0)):
                m.gem(0.011)
        else:
            m.gem(0.009, (0.02, -0.33, -0.108), (0, PI, 0))
    else:
        w = arm(0.08 if t > 2 else 0.076, 0.07, 0.06).draw(m, a, 'soft', 16)
        w.band(m, -0.105, 0.018, b, 'soft', 0.006).band(m, -0.28, 0.014, b, 'soft', 0.005)
    if t == 2:
        for k in range(9):
            with m.at(w.at(k * TAU / 9, -0.165, 0.002)):
                m.plate([(-0.018, 0), (0, 0.022), (0.018, 0), (0, -0.022)], 0.005, b if k % 2 else c, 'soft')
        w.band(m, -0.215, 0.007, b, 'soft', 0.004)
        w.band(m, -0.125, 0.006, '#fff', 'acc', 0.004)
        m.gem(0.011, (0.02, -0.325, -0.106), (0, PI, 0))
    if t == 3:  # lodestones cling to the palm and wrist
        for y in (-0.15, -0.2, -0.245):
            w.band(m, y, 0.012, b, 'soft', 0.005)
        for k in range(8):
            m.box(0.018, 0.018, 0.018, '#1e2329', 'metal', w.at(k * TAU / 8, -0.175, 0.006).translation, (k, k * 2, k), 0.12)
        with m.at((0.02, -0.33, -0.103), (0, PI, 0)):
            m.plate(oval(0.032, 0.032, 6), 0.014, c, 'metal')
            m.gem(0.018, (0, 0, 0.006))
        w.band(m, -0.125, 0.007, '#fff', 'acc', 0.005)
        for k in range(6):  # iron filings stand on end
            q = k * TAU / 6
            m.cone(0.0045, 0.022, '#1e2329', 'metal', (0.02 + 0.03 * math.cos(q), -0.33 + 0.03 * math.sin(q), -0.104), (-PI / 2, 0, 0), 4)
    if t == 4:
        cuff = Wall([(0.076, -0.17), (0.098, -0.085)], 1, 0, 0.012).draw(m, b, 'soft', 16)
        cuff.band(m, -0.09, 0.01, GOLD, 'metal', 0.004)
        for k in range(7):
            with m.at(cuff.at(k * TAU / 7, -0.125, 0.003)):
                m.blade([(-0.02, 0, 0.002), (0, 0, 0.011), (0.024, 0, 0)], 0.003, '#4f8f4a', 'soft', rot=(0, 0, 0.5))
        w.band(m, -0.225, 0.01, GOLD, 'metal', 0.004)
        with m.at((0.02, -0.328, -0.104), (0, PI, 0)):
            m.set_gem(0.016)
        w.band(m, -0.2, 0.006, '#fff', 'acc', 0.004)
    if t == 5:
        for y, n in ((-0.125, 10), (-0.175, 9), (-0.225, 8)):
            for k in range(n):
                with m.at(w.at((k + 0.5 * (n % 2)) * TAU / n, y, 0.003, 0.15)):
                    m.shellfan(0.036, (0, 0, 0), (0, 0, PI), '#fdeee0', '#b58ad0', 3, 0.2)
        for k in range(4):
            m.ball(0.0085, PEARL, 'gloss', (0.02 + (k - 1.5) * 0.0215, -0.383, -0.108), seg=7, rings=5)
        with m.at((0.02, -0.325, -0.104), (0, PI, 0)):
            m.set_gem(0.016)
        w.band(m, -0.105, 0.008, '#fff', 'acc', 0.011)
    if t == 7:  # an ink-stained page of a glove: lines of script, a quill at the cuff
        for j, y in enumerate((-0.135, -0.158, -0.181, -0.204, -0.227)):
            for k in range(13):
                if (k * 7 + j * 3) % 5:
                    with m.at(w.at(k * TAU / 13, y, 0.002)):
                        m.box(0.012 + 0.006 * ((k + j) % 3), 0.0045, 0.004, b, 'soft', rot=(0, 0, 0.3 * ((k + j) % 3 - 1)))
        for k in range(4):
            m.ball(0.0125, b, 'soft', (0.02 + (k - 1.5) * 0.0215, -0.354, -0.119), seg=6, rings=4)
        m.feather((0.085, -0.14, 0.01), (0.35, 1, 0.15), 0.17, 0.018, PEARL, b, z=(0.5, 0, -1))
        with m.at((0.02, -0.325, -0.104), (0, PI, 0)):
            m.spiral((0, 0, 0), 0.028, 0.004, b, 'soft', 1.8)
            m.gem(0.011, (0, 0, 0.004))
        w.band(m, -0.12, 0.006, '#fff', 'acc', 0.007)
    if t == 8:  # storm held between the fingers
        for k in range(3):
            Q = [w.at(k * TAU / 3 + 0.45 * (-1) ** j, -0.12 - 0.032 * j, 0.007).translation for j in range(6)]
            m.tube(Q, [0.006, 0.006, 0.005, 0.005, 0.004, 0.001], '#fff', 'glow', 4)
        for y in (-0.13, -0.255):
            w.band(m, y, 0.016, b, 'metal', 0.007)
        with m.at((0.02, -0.328, -0.104), (0, PI, 0)):
            m.plate(oval(0.034, 0.034, 14), 0.01, b, 'metal')
            for s in (0, PI):
                m.tube([((0.004 + 0.0075 * q) * math.cos(q + s), (0.004 + 0.0075 * q) * math.sin(q + s), 0.008) for q in arc(9, 0, 3.6)], 0.0045, '#fff', 'glow', 4)
        for k in range(4):
            m.tube([(0.02 + (k - 1.5) * 0.0215, -0.393, -0.112), (0.026 + (k - 1.5) * 0.03, -0.42, -0.12), (0.016 + (k - 1.5) * 0.036, -0.435, -0.118), (0.024 + (k - 1.5) * 0.045, -0.465, -0.13)], [0.005, 0.004, 0.0035, 0.001], '#fff', 'glow', 4)
        w.band(m, -0.105, 0.006, '#fff', 'acc', 0.009)
    return m.pair('R', 'L', 0.13)


@item('g_grip', 'gloves_hide_2', 'gloves_hide_3', 'gloves_hide_4', 'gloves_hide_5', 'snakehandler_grips')
def _(i):
    t = {'g_grip': 1, 'snakehandler_grips': 6}.get(i) or int(i[-1])
    a, b, c = (HIDE + [('#5b6b34', '#2f3a1e', '#e3d9a0')])[t]
    m = Model(gem=['', '#2fb5a3', '#3fa9d8', '#e0a030', '#7bd65a', '#59d0f0', '#d8d02e'][t], acc=[0, BRASS, BRASS, BRASS, GOLD, '#cfe0e6', '#b9a24a'][t], glow='#e8f04a')
    cls = 'gloss' if t == 5 else 'soft'
    m.part('R')
    hand(m, a if t != 1 else b, cls, bare=t in (1,))
    w = Wall([(0.06, -0.29), (0.064, -0.24), (0.071, -0.17), (0.08, -0.1)], 1, 0, 0.012).draw(m, a, cls, 16)
    w.band(m, -0.105, 0.018, b, 'soft', 0.006).band(m, -0.28, 0.014, b, 'soft', 0.005)
    if t in (1, 2):
        for k in range(5 if t == 1 else 6):
            for s in (-1, 1):
                m.tube([w.at(FR + s * 0.3, -0.125 - 0.026 * k, 0.003).translation, w.at(FR - s * 0.3, -0.142 - 0.026 * k, 0.005).translation], 0.0035, c, 'soft', 4)
        w.band(m, -0.12, 0.006, '#fff', 'acc', 0.006)
        if t == 2:
            for k in range(3):
                with m.at((0.02 + 0.026 * (k - 1), -0.335, -0.1), (0, PI, 0)):
                    m.box(0.02, 0.05, 0.01, b, 'soft', bevel=0.4)
            w.studs(m, -0.2, 6, 0.0075, BRASS, 'metal', FR + 0.7, FR + TAU - 0.7)
        m.gem(0.0095, (0.02, -0.322, -0.108), (0, PI, 0))
    if t == 3:
        w.fur(m, -0.1, 0.05, 15, ('#8f7049', '#6b4f32', '#a98a5e'), 4, r=0.013, down=0.85, step=0.026)
        for k in range(3):
            m.ball(0.009, BONE, 'gloss', (0.02 + 0.024 * (k - 1), -0.325, -0.102), (0.8, 2.4, 0.8), 6, 4)
        w.band(m, -0.265, 0.007, '#fff', 'acc', 0.005)
        m.gem(0.01, (0.02, -0.298, -0.1), (0, PI, 0))
    if t == 4:
        w.spots(m, -0.26, -0.125, 13, 0.0125, b, 0, TAU, 2)
        w.fur(m, -0.1, 0.035, 14, ('#f1dfb4', a), 1, r=0.012)
        for k in range(4):
            m.cone(0.0075, 0.045, '#fff6e0', 'gloss', (0.02 + (k - 1.5) * 0.0215, -0.39, -0.115), (-PI / 2 - 0.7, 0, 0), 6, bend=-0.25)
        w.band(m, -0.265, 0.008, '#fff', 'acc', 0.006)
        with m.at((0.02, -0.325, -0.104), (0, PI, 0)):
            m.set_gem(0.014)
    if t == 5:
        for k, y in enumerate((-0.13, -0.165, -0.2, -0.235)):
            w.band(m, y, 0.034, mix(a, '#8fa6b0', 0.35 * (k % 2)), 'gloss', 0.008)
        for k in range(3):
            m.cone(0.011, 0.045, c, 'gloss', tuple(w.at(PI / 2, -0.13 - 0.045 * k, 0.004).translation), (0, 0, -1.1), 6)
        for k in range(4):
            m.ball(0.0105, c, 'gloss', (0.02 + (k - 1.5) * 0.0215, -0.39, -0.112), seg=7, rings=5)
        with m.at((0.02, -0.325, -0.102), (0, PI, 0)):
            m.set_gem(0.015, bezel='#cfe0e6')
        w.band(m, -0.262, 0.007, '#fff', 'acc', 0.009)
    if t == 6:  # a live-looking snake coils down the forearm, its head over the knuckles
        P = [(0.012 + (w.r(y) + 0.009) * math.sin(q), y, (w.r(y) + 0.009) * math.cos(q)) for q, y in ((FR + 7.2 * (1 - u), -0.115 - 0.155 * u) for u in arc(26, 0, 1))]
        P += [(0.02, -0.31, -0.108), (0.024, -0.345, -0.122)]
        m.tube(P, lambda u: 0.004 + 0.0085 * min(1, u * 3), lambda v: '#e3d23a' if int(abs(v[1]) * 130) % 2 else '#2f7a3a', 'gloss', 7)
        with m.at((0.024, -0.37, -0.134), (0.5, 0, 0)):
            m.ball(0.018, '#2f7a3a', 'gloss', s=(1.1, 1.5, 0.75))
            for s in (-1, 1):
                m.ball(0.005, '#fff', 'glow', (s * 0.013, 0.0, -0.01), seg=6, rings=4)
                m.tube([(0, -0.026, -0.004), (s * 0.004, -0.044, -0.006), (s * 0.011, -0.052, -0.006)], 0.0018, '#d0342c', 'soft', 4)
        for k in range(12):
            with m.at(w.at(k * TAU / 12, -0.2 + 0.03 * (k % 2), 0.001)):
                m.plate([(-0.011, 0), (0, 0.014), (0.011, 0), (0, -0.014)], 0.004, '#7f8f48', 'gloss')
        w.band(m, -0.105, 0.007, '#fff', 'acc', 0.008)
    return m.pair('R', 'L', 0.13)


@item('gloves_plate_1', 'gloves_plate_3', 'gloves_plate_4', 'gloves_plate_5', 'tidewarden_gauntlets', 'tidebreaker_fists')
def _(i):
    t, met = {'gloves_plate_1': (1, COP), 'gloves_plate_3': (3, STL), 'gloves_plate_4': (4, CON), 'gloves_plate_5': (5, TOL), 'tidewarden_gauntlets': (4, ('#2f7f86', '#17323a', '#e8d9b0', '#1f5a60')), 'tidebreaker_fists': (5, ('#5f7f92', '#16242e', '#d8ecf2', '#22485a'))}[i]
    m = Model(gem={'gloves_plate_1': '#2fb5a3', 'gloves_plate_3': '#e0a030', 'gloves_plate_4': '#e0573a', 'gloves_plate_5': '#ffd24c'}.get(i, '#4fe0ea'), acc=met[2], glow='#6ff0f0', glow_power=1.3)
    m.part('R')
    w = gauntlet(m, met, t, 'gloss' if i == 'tidewarden_gauntlets' else 'metal')
    w.band(m, -0.12, 0.007, '#fff', 'acc', 0.004)
    if i == 'gloves_plate_1':
        w.studs(m, -0.19, 8, 0.0075, COP[2])
        with m.at(w.at(FR, -0.16, 0.002)):
            m.spiral((0, -0.02, 0), 0.026, 0.004, COP[2], 'metal', 1.8)
        m.gem(0.0095, (0.02, -0.31, -0.112), (0, PI, 0))
    if i == 'gloves_plate_3':
        m.tube([w.at(FR, y, 0.002).translation for y in (-0.12, -0.19, -0.27)], 0.006, STL[0], 'metal', 5)
        w.studs(m, -0.255, 10, 0.006, BRASS)
        for s in (-1, 1):
            with m.at(w.at(FR + s * 0.75, -0.17, 0.002)):
                m.plate([(-0.014, 0), (0, 0.03), (0.014, 0), (0, -0.03)], 0.006, BRASS, 'metal')
        with m.at(w.at(FR, -0.15, 0.008)):
            m.set_gem(0.012, bezel=BRASS)
    if i == 'gloves_plate_4':
        F = Wall([(0.08, -0.13), (0.1, -0.075)], 1, 0, 0.012).draw(m, CON[0], 'metal', 18)
        F.band(m, -0.08, 0.01, GOLD, 'metal', 0.005)
        for k in range(12):
            q = k * TAU / 12
            m.ball(0.019, ('#a02a2a', '#c9453a')[k % 2], 'soft', (0.012 + 0.082 * math.sin(q), -0.07, 0.082 * math.cos(q)), (1, 0.8, 1), 6, 4)
        with m.at(w.at(FR, -0.18, 0.003)):
            m.plate(star(0.036, 0.018, 8), 0.008, GOLD, 'metal')
            m.gem(0.012, (0, 0, 0.004))
        for k in range(4):
            m.cone(0.007, 0.022, GOLD, 'metal', (0.02 + (k - 1.5) * 0.0215, -0.4, -0.12), (-PI / 2 - 0.4, 0, 0), 5)
    if i == 'gloves_plate_5':
        for s in (-1, 1):
            m.tube([w.at(FR + s * (0.35 + 0.16 * math.sin(q * 9)), -0.12 - 0.15 * q, 0.003).translation for q in arc(14, 0, 1)], 0.0036, GOLD, 'metal', 5)
        with m.at((0.09, -0.12, 0.0), (0, PI / 2, 0)):  # winged cuff
            for k in range(3):
                m.plate([(-0.012, 0), (0.016, 0.0), (0.03 + 0.02 * k, 0.075 - 0.016 * k), (0.004, 0.05 - 0.012 * k)], 0.008, GOLD, 'metal', (0.006 * k, 0.0, 0), (0, 0, -0.35 * k))
        with m.at(w.at(FR, -0.16, 0.006)):
            m.set_gem(0.018)
        with m.at((0.02, -0.32, -0.11), (0.1, PI, 0)):
            m.plate(star(0.022, 0.012, 8), 0.007, GOLD, 'metal')
    if i == 'tidewarden_gauntlets':
        for k in range(3):  # wave crests ride the forearm; a scallop guards the hand
            for q in (0, 0.9, -0.9):
                with m.at(w.at(FR + q, -0.13 - 0.045 * k, 0.003)):
                    m.spiral((0, 0, 0), 0.018, 0.0045, '#e8d9b0', 'gloss', 1.4, rot=(0, 0, 0.6))
        m.shellfan(0.075, (0.02, -0.325, -0.108), (0.1, PI, PI), '#f4ecd8', '#5fb7b4', 7, 0.3)
        m.gem(0.013, (0.02, -0.3, -0.128), (0, PI, 0))
        for k in range(3):
            coral_branch(m, (0.082, -0.12 - 0.045 * k, 0.0), (1, 0.7, 0.2), 0.035, 0.008, '#e2604f', 1, random.Random(k))
    if i == 'tidebreaker_fists':
        m.box(0.105, 0.075, 0.052, '#8fb0c0', 'metal', (0.02, -0.372, -0.122), (0.15, 0, 0), 0.25)  # a breakwater for a knuckle
        for k in range(3):
            m.box(0.007, 0.05, 0.006, '#fff', 'glow', (0.02 + (k - 1) * 0.03, -0.374, -0.15), (0.15, 0, 0))
            with m.at((0.02 + (k - 1) * 0.032, -0.41, -0.128), (-PI / 2 - 0.6, 0, 0)):
                m.cone(0.012, 0.035, '#d8ecf2', 'metal', seg=6)
        for k in range(4):
            q = FR + (k - 1.5) * 0.6
            with m.at(w.at(q, -0.21, 0.004)):
                m.plate([(-0.018, -0.05), (0.018, -0.05), (0.022, 0.035), (0, 0.075), (-0.022, 0.035)], 0.012, '#7f9fb0', 'metal')
        with m.at(w.at(FR, -0.15, 0.014)):
            m.set_gem(0.016, bezel='#d8ecf2', cls='glow')
    return m.pair('R', 'L', 0.13)


# ---------- boots ----------
def sole(m, col='#2a1c14', w=0.066, toe=-0.185, heel=0.105, h=0.018, up=0.0):
    o = [(w * 0.62, -heel), (w * 0.78, -0.03), (w * 0.86, 0.06), (w, 0.12), (w * 0.8, 0.165), (0, -toe + 0.002), (-w * 0.8, 0.165), (-w, 0.12), (-w * 0.86, 0.06), (-w * 0.78, -0.03), (-w * 0.62, -heel)]
    m.plate(o, h, col, 'soft', (0, -0.466, 0), (-PI / 2, 0, 0), bevel=0.2)


def foot(m, col, cls='soft', bare=False, toe=1.0):
    m.tube([(0, -0.425, 0.085), (0, -0.412, 0.04), (0, -0.418, -0.03), (0, -0.432, -0.1), (0, -0.442, -0.15 - 0.02 * toe)], [0.03, 0.053, 0.06, 0.054, 0.02], col, cls, 12, flat=0.78, up=(0, 1, 0))
    if bare:
        for k in range(4):
            m.ball(0.0135, col, cls, (-0.034 + 0.021 * k, -0.446, -0.168 + 0.006 * abs(k - 1)), seg=6, rings=4)


def shaft_wall(top=-0.16, rt=0.08, rm=0.074, rb=0.07):
    return Wall([(rb, -0.42), (rb * 0.98, -0.38), (rm, -0.3), (rt, top)], 1.12, 0.03)


SKIN = '#a8694a'


@item('boots_cloth_2', 'boots_cloth_3', 'boots_cloth_4', 'boots_cloth_5', 'chain_runner_sandals')
def _(i):
    t = 6 if i == 'chain_runner_sandals' else int(i[-1])
    a, b, c = (CLOTH + [('#6a4a2c', '#c3cdd8', '#e8a030')])[t]
    m = Model(gem=['', '', '#3fa9d8', '#e0a030', '#e0573a', '#ffd24c', '#ffb340'][t], acc=[0, 0, BRASS, GOLD, GOLD, GOLD, '#c3cdd8'][t], glow='#ffd070')
    m.part('R')
    sole(m, '#7a5230' if t != 3 else '#c9a777')
    w = shaft_wall()
    if t in (2, 3):
        foot(m, a)
        w = Wall([(0.066, -0.42), (0.07, -0.37), (0.08, -0.325)], 1.12, 0.03).draw(m, a, 'soft', 16)
        w.band(m, -0.332, 0.02, b, 'soft', 0.005)
        m.tube([(0, -0.38, -0.055), (0, -0.392, -0.1), (0, -0.425, -0.155)], 0.005, b, 'soft', 5)
        for k in range(4):
            m.tube([(-0.032, -0.4 - 0.007 * k, -0.06 - 0.022 * k), (0, -0.374 - 0.01 * k, -0.066 - 0.022 * k), (0.032, -0.4 - 0.007 * k, -0.06 - 0.022 * k)], 0.004, c, 'soft', 4)
        w.band(m, -0.35, 0.007, '#fff', 'acc', 0.004)
        if t == 2:
            for k in range(9):
                with m.at(w.at(k * TAU / 9, -0.375, 0.002)):
                    m.plate([(-0.014, 0), (0, 0.014), (0.014, 0), (0, -0.014)], 0.004, b, 'soft')
            m.ball(0.013, c, 'soft', (0, -0.425, -0.175))
        else:
            for s in (-1, 1):
                for k in range(4):
                    m.feather((s * 0.055, -0.44, 0.06 - 0.028 * k), (s * 0.55, 0.25 + 0.12 * k, 1), 0.105, 0.016, (b, c, '#e0a030', PEARL)[k], PEARL if k < 3 else b, z=(s, 0.4, 0))
            w.feathers(m, -0.325, 0.045, 0.012, 14, (b, c), (GOLD,), splay=0.5)
        m.gem(0.011, (0, -0.368, -0.064), (-0.6, PI, 0))
        return m.pair('R', 'L', 0.12)
    foot(m, SKIN, bare=True)
    strap = lambda y, h=0.014, col=a, cls='soft', t_=0.005: w.band(m, y, h, col, cls, t_)
    for z, h in ((-0.12, 0.052), (-0.06, 0.066), (0.0, 0.072)):  # straps across the foot
        m.tube([(-0.062, -0.462, z), (-0.052, -0.462 + h * 0.8, z), (0, -0.462 + h * 1.22, z - 0.004), (0.052, -0.462 + h * 0.8, z), (0.062, -0.462, z)], 0.009, a, 'soft', 5, flat=0.5, up=(0, 0, 1))
    m.tube([(0, -0.383, 0.0), (0, -0.392, -0.06), (0, -0.408, -0.12)], 0.007, b if t != 6 else '#6a4a2c', 'soft', 5)
    if t == 4:
        for y in (-0.39, -0.33, -0.27, -0.21):
            strap(y)
        for s in (-1, 1):
            m.tube([w.at(FR + s * 0.5 * math.cos(q * 9), -0.38 + 0.18 * q, 0.004).translation for q in arc(14, 0, 1)], 0.005, b, 'soft', 4)
            for k in range(2):
                with m.at(w.at(s * PI / 2, -0.33 + 0.06 * k, 0.006)):
                    m.blade([(-0.02, 0, 0.002), (0.005, 0, 0.012), (0.035, 0, 0)], 0.003, '#4f8f4a', 'soft', rot=(0, 0, 0.5 - k))
        strap(-0.2, 0.02, GOLD, 'metal')
        strap(-0.222, 0.006, '#fff', 'acc')
        with m.at((0, -0.375, -0.012), (-0.9, PI, 0)):
            m.set_gem(0.015)
    if t == 5:
        for y in (-0.385, -0.335, -0.285, -0.235):
            strap(y, 0.016, b)
            w.studs(m, y, 9, 0.0075, PEARL, 'gloss', out=0.006)
        for k in range(9):
            with m.at(w.at(k * TAU / 9, -0.19, 0.003, 0.15)):
                m.shellfan(0.044, (0, 0, 0), (0, 0, 0), '#fdeee0', '#b58ad0', 3, 0.22)
        strap(-0.213, 0.012, GOLD, 'metal')
        strap(-0.36, 0.006, '#fff', 'acc')
        m.shellfan(0.042, (0, -0.378, -0.06), (-0.9, PI, 0), '#fdeee0', '#e8a0a8', 5, 0.3)
        m.gem(0.0125, (0, -0.372, -0.082), (-0.9, PI, 0))
    if t == 6:  # broken shackles worn as anklets
        strap(-0.385, 0.03, '#59616b', 'metal', 0.008)
        strap(-0.3, 0.012)
        strap(-0.24, 0.012)
        for s in (-1, 1):
            m.tube([w.at(FR + s * 0.55 * math.cos(q * 7), -0.37 + 0.15 * q, 0.004).translation for q in arc(12, 0, 1)], 0.005, a, 'soft', 4)
        for k in range(4):
            with m.at((0.09 + 0.007 * k, -0.385 - 0.021 * k, 0.035 + 0.006 * k), (0, 0.8 * (k % 2) * 2, 0.15)):
                m.ring(0.0135, 0.0042, '#c3cdd8', 'metal', axis='z', seg=10, tseg=5)
        for s in (-1, 1):
            for k in range(3):
                m.plate([(0, 0), (0.05, 0.012), (0.075, 0.034), (0.02, 0.022)], 0.006, '#c3cdd8', 'metal', (s * 0.08, -0.39 + 0.02 * k, 0.05), (0, -PI / 2 + s * 0.35 if s > 0 else -PI / 2 - 0.35, 0.1))
        with m.at(w.at(FR, -0.385, 0.01)):
            m.set_gem(0.013, bezel='#c3cdd8')
        strap(-0.225, 0.006, '#fff', 'acc')
    return m.pair('R', 'L', 0.12)


@item('b_hide', 'b_sea_leather', 'b_surf', 'boots_hide_4', 'boots_hide_5', 'wavewalker_boots', 'stalker_quietstep', 'u2_longcrossing')
def _(i):
    t = {'b_hide': 1, 'b_sea_leather': 2, 'b_surf': 3, 'wavewalker_boots': 6, 'stalker_quietstep': 7, 'u2_longcrossing': 8}.get(i) or int(i[-1])
    a, b, c = (HIDE + [('#2f8f9c', '#174a56', '#e6f6f4'), ('#35313c', '#1d1a22', '#6f6788'), ('#8f6238', '#4a2f1c', '#e8d9b0')])[t]
    if t == 2:
        a, b, c = '#3f6468', '#22393c', '#c9b48a'
    if t == 3:
        a, b, c = '#4f8f9a', '#e8dcc0', '#e6d7b6'
    m = Model(gem=[0, '#2fb5a3', '#3fa9d8', '#e0a030', '#7bd65a', '#59d0f0', '#6ff0f0', '#8f7bff', '#e0a030'][t], acc=[0, BRASS, BRASS, BRASS, GOLD, '#cfe0e6', '#e6f6f4', '#6f6788', BRASS][t], glow='#7ff4f0', glow_power=1.3)
    cls = 'gloss' if t in (2, 5, 6) else 'soft'
    m.part('R')
    sole(m, '#2a1c14' if t != 6 else '#e6f6f4', h=0.022 if t in (5, 8) else 0.018)
    foot(m, a, cls)
    w = shaft_wall(-0.16 if t != 1 else -0.21, 0.086, 0.077, 0.072).draw(m, a, cls, 18)
    m.tube([(0.056, -0.45, 0.075), (0.062, -0.447, -0.02), (0.06, -0.449, -0.1), (0, -0.451, -0.178), (-0.06, -0.449, -0.1), (-0.062, -0.447, -0.02), (-0.056, -0.45, 0.075)], 0.006, b, 'soft', 5)  # welt
    top = w.p[-1][1]
    if t in (1, 2, 8):
        for k in range(5):
            y = -0.375 + 0.034 * k
            if y > top - 0.01:
                break
            for s in (-1, 1):
                m.tube([w.at(FR + s * 0.35, y, 0.003).translation, w.at(FR - s * 0.35, y + 0.03, 0.005).translation], 0.004, c, 'soft', 4)
        w.band(m, top - 0.012, 0.028, b, 'soft', 0.007)
        w.band(m, top - 0.034, 0.006, '#fff', 'acc', 0.005)
        m.box(0.13, 0.03, 0.05, b, 'soft', (0, -0.44, 0.08), bevel=0.4)
    if t == 1:
        w.fringe(m, top - 0.02, 0.045, 14, (b, a), w=0.012, out=0.007)
        m.gem(0.0095, tuple(w.at(FR, top - 0.012, 0.009).translation), (0, PI, 0))
    if t == 2:
        cuff = Wall([(0.085, -0.225), (0.096, -0.185), (0.09, -0.155)], 1.12, 0.03).draw(m, b, 'gloss', 18)
        cuff.studs(m, -0.19, 10, 0.0065, BRASS)
        w.band(m, -0.385, 0.018, b, 'soft', 0.006)
        with m.at(w.at(PI / 2, -0.385, 0.008)):
            m.ring(0.013, 0.004, BRASS, 'metal', axis='z', seg=10)
        with m.at(cuff.at(FR, -0.19, 0.004)):
            m.set_gem(0.011, bezel=BRASS)
    if t == 3:
        for k in range(3):  # painted surf lines
            w.band(m, -0.35 + 0.045 * k, 0.01, b, 'soft', 0.004)
            for j in range(7):
                with m.at(w.at(j * TAU / 7 + 0.4 * k, -0.332 + 0.045 * k, 0.003)):
                    m.spiral((0, 0, 0), 0.0125, 0.0032, b, 'soft', 1.2, step=7)
        w.fur(m, -0.165, 0.045, 18, (c, '#c9b48a'), 2, r=0.013, step=0.016)
        w.band(m, -0.215, 0.006, '#fff', 'acc', 0.004)
        m.shellfan(0.034, (0, -0.385, -0.06), (-0.8, PI, 0), col2='#5fb7b4', ribs=5)
        m.gem(0.009, (0, -0.383, -0.075), (-0.8, PI, 0))
    if t == 4:
        w.spots(m, -0.39, -0.2, 16, 0.0145, b, 0, TAU, 3)
        w.fur(m, -0.165, 0.045, 17, ('#f1dfb4', a), 2, r=0.013, step=0.018)
        m.rosettes([((x, y, z), (x * 4, 1, 0)) for x, y, z in ((0.03, -0.375, -0.05), (-0.032, -0.378, -0.075), (0.02, -0.39, -0.11), (-0.02, -0.4, -0.135))], 0.0125, b)
        for k in range(3):
            m.cone(0.0085, 0.036, '#fff6e0', 'gloss', ((k - 1) * 0.024, -0.45, -0.165), (-PI / 2, 0, 0), 6, bend=-0.2)
        w.band(m, -0.37, 0.012, '#5e2f1c', 'soft', 0.006).band(m, -0.225, 0.006, '#fff', 'acc', 0.005)
        with m.at(w.at(FR, -0.37, 0.008)):
            m.set_gem(0.013)
    if t == 5:
        for k in range(5):
            w.band(m, -0.375 + 0.043 * k, 0.042, mix(a, '#8fa6b0', 0.35 * (k % 2)), 'gloss', 0.008)
        for z in (-0.02, -0.06, -0.1):
            m.tube([(-0.055, -0.445, z), (-0.044, -0.405 - 0.1 * abs(z), z), (0, -0.378 + 0.22 * z, z), (0.044, -0.405 - 0.1 * abs(z), z), (0.055, -0.445, z)], 0.013, mix(a, '#8fa6b0', 0.3), 'gloss', 6, flat=0.5, up=(0, 0, 1))
        for k in range(3):
            m.cone(0.012, 0.045, c, 'gloss', (0, -0.36 + 0.06 * k, 0.108 + 0.004 * k), (PI / 2 - 0.5, 0, 0), 6)
        w.band(m, -0.172, 0.022, c, 'gloss', 0.01).band(m, -0.196, 0.006, '#fff', 'acc', 0.01)
        with m.at(w.at(FR, -0.2, 0.012)):
            m.set_gem(0.015, bezel='#cfe0e6')
    if t == 6:  # Wavewalkers: a breaking wave curls off each heel
        for s in (-1, 1):
            m.tube([(s * 0.06, -0.445, -0.1), (s * 0.075, -0.43, 0.0), (s * 0.078, -0.4, 0.09), (s * 0.07, -0.33, 0.145), (s * 0.06, -0.29, 0.125), (s * 0.058, -0.305, 0.1)], [0.004, 0.012, 0.017, 0.014, 0.009, 0.002], '#dff6f4', 'gloss', 7)
            m.tube([(s * 0.066, -0.452, -0.1), (s * 0.08, -0.447, 0.0), (s * 0.075, -0.44, 0.1)], 0.0045, '#fff', 'glow', 4)
        for k in range(6):
            with m.at(w.at(FR + (k - 2.5) * 0.5, -0.29 + 0.03 * (k % 2), 0.003)):
                m.spiral((0, 0, 0), 0.02, 0.0042, '#e6f6f4', 'gloss', 1.5)
        for k in range(13):
            with m.at(w.at(k * TAU / 13, -0.165, 0.0, 0.25)):
                m.plate([(-0.018, -0.02), (0.018, -0.02), (0.016, 0.014), (0, 0.032), (-0.016, 0.014)], 0.009, ('#e6f6f4', '#5fc8cc')[k % 2], 'gloss')
        w.band(m, -0.2, 0.007, '#fff', 'acc', 0.004)
        with m.at(w.at(FR, -0.36, 0.006)):
            m.set_gem(0.015, bezel='#e6f6f4')
    if t == 7:  # Quietstep: padded, wrapped, no buckle to ring
        for k in range(8):
            y = -0.385 + 0.028 * k
            r = w.r(y) + 0.003
            m.tube([(r * math.sin(q), y + 0.14 * r * math.sin(q) * (-1) ** k, 0.03 + 1.12 * r * math.cos(q)) for q in arc(13, 0, TAU)[:-1]], 0.012, (c if k == 7 else mix(a, b, (k % 3) / 2)), 'soft', 5, closed=True, flat=0.4, up=(0, 1, 0))
        for z in (-0.02, -0.065, -0.11):
            m.tube([(-0.058, -0.45, z), (-0.046, -0.405 - 0.1 * abs(z), z + 0.01), (0, -0.378 + 0.22 * z, z), (0.046, -0.405 - 0.1 * abs(z), z - 0.01), (0.058, -0.45, z)], 0.012, mix(a, b, 0.5), 'soft', 5, flat=0.4, up=(0, 0, 1))
        m.plate(oval(0.07, 0.15, 16), 0.014, '#4a4456', 'soft', (0, -0.468, -0.035), (-PI / 2, 0, 0))
        m.tube([(0.085, -0.2, 0.05), (0.105, -0.25, 0.075), (0.095, -0.31, 0.07)], [0.008, 0.013, 0.002], c, 'soft', 5, flat=0.25)
        w.band(m, -0.188, 0.006, '#fff', 'acc', 0.012)
        with m.at(w.at(FR, -0.345, 0.014)):
            m.gem(0.011)
    if t == 8:  # Long Crossing: patched, re-soled, hung with tokens of each island
        for k, (q, y, col) in enumerate(((2.2, -0.3, '#6d8f8b'), (4.2, -0.25, '#a03a2c'), (0.6, -0.33, '#c9a14a'), (5.4, -0.36, '#5f7f4a'))):
            with m.at(w.at(q, y, 0.002)):
                m.box(0.048, 0.042, 0.007, col, 'soft', rot=(0, 0, 0.25 * (-1) ** k))
                for s in (-1, 1):
                    m.box(0.004, 0.012, 0.01, c, 'soft', (s * 0.022, 0.0, 0))
        m.tube([w.at(q, -0.205 - 0.012 * math.cos(q), 0.008).translation for q in arc(17, 0, TAU)[:-1]], 0.005, CORD, 'soft', 5, closed=True, up=(0, 1, 0))
        for k, q in enumerate((FR - 0.9, FR - 0.45, FR + 0.45, FR + 0.9)):
            p = w.at(q, -0.235, 0.016).translation
            if k % 2:
                m.ball(0.012, (PEARL, '#c8402f')[k // 2], 'gloss', p)
            else:
                m.shellfan(0.026, tuple(p), (0, PI, 0), ribs=5)
        m.plate([(-0.012, 0.02), (0.012, 0.02), (0.014, -0.02), (-0.014, -0.02)], 0.008, WOOD['drift'], 'soft', (0.093, -0.25, 0.02), (0, PI / 2, 0))
        with m.at(w.at(FR, -0.172, 0.01)):
            m.set_gem(0.013, bezel=BRASS)
    return m.pair('R', 'L', 0.12)


def sabaton(m, met, t, cls='metal'):
    a, d, tr, c = met
    sole(m, '#22252a')
    foot(m, d)
    shaft_wall(-0.16, 0.078, 0.071, 0.066).draw(m, d, 'soft', 14)
    for k in range(5):  # lames from instep to toe
        z = 0.0 - 0.034 * k
        h, wd = 0.088 - 0.011 * k, 0.064 - 0.002 * k * (k > 2) * 2
        P = [(-wd, -0.456, z), (-wd * 0.92, -0.456 + h * 0.55, z), (-wd * 0.45, -0.456 + h * 0.95, z), (0, -0.456 + h * 1.06, z), (wd * 0.45, -0.456 + h * 0.95, z), (wd * 0.92, -0.456 + h * 0.55, z), (wd, -0.456, z)]
        m.sheet(lambda u, v, P=P, z=z: (lambda e: (P[e][0] * (1 - 0.07 * v), P[e][1] - 0.012 * v, z + 0.004 - 0.044 * v))(round(u * 6)), 6, 1, a, cls)
        m.tube([(x * 0.94, y - 0.011, z - 0.039) for x, y, _ in P], 0.0038, tr if t > 2 or k == 4 else shade(a, 0.7), 'metal', 4)
    m.ball(0.052, a, cls, (0, -0.452, -0.148), (1.05, 0.62, 0.72), 12, 6)
    m.ball(0.056, a, cls, (0, -0.436, 0.052), (1.02, 0.78, 0.86), 12, 6)
    w = Wall([(0.077, -0.405), (0.074, -0.36), (0.081, -0.27), (0.089, -0.165)], 1.12, 0.03).draw(m, a, cls, 18)
    w.band(m, -0.172, 0.014, tr, 'metal', 0.006).band(m, -0.392, 0.012, tr, 'metal', 0.005)
    return w


@item('boots_plate_1', 'boots_plate_2', 'boots_plate_3', 'boots_plate_4', 'boots_plate_5', 'ironfoot_stompers', 'm_tidemaker')
def _(i):
    t, met, g = {'boots_plate_1': (1, COP, '#2fb5a3'), 'boots_plate_2': (2, STL, '#3fa9d8'), 'boots_plate_3': (3, CON, '#e0a030'), 'boots_plate_4': (4, TOL, '#e0573a'), 'boots_plate_5': (5, CAC, '#ffd24c'), 'ironfoot_stompers': (4, ('#4d545d', '#1b1d21', '#8a7a5a', '#33383f'), '#ff7a3a'), 'm_tidemaker': (5, ('#e9f4f2', '#14444c', GOLD, '#1f7f86'), '#5ff0e6')}[i]
    m = Model(gem=g, acc=met[2] if t != 5 else GOLD, glow='#5ff0e6', glow_power=1.5)
    m.part('R')
    w = sabaton(m, met, t, 'gloss' if i == 'm_tidemaker' else 'metal')
    w.band(m, -0.193, 0.006, '#fff', 'acc', 0.004)
    if i == 'boots_plate_1':
        w.studs(m, -0.3, 9, 0.0075, COP[2])
        with m.at(w.at(FR, -0.25, 0.003)):
            m.spiral((0, 0, 0), 0.026, 0.004, COP[2], 'metal', 1.8)
        m.gem(0.0095, tuple(w.at(FR, -0.335, 0.004).translation), (0, PI, 0))
    if i == 'boots_plate_2':
        m.tube([w.at(FR, y, 0.002).translation for y in (-0.2, -0.29, -0.38)], [0.005, 0.009, 0.005], STL[0], 'metal', 5)
        for y in (-0.24, -0.33):
            w.band(m, y, 0.012, '#6a4a2c', 'soft', 0.005)
            m.box(0.012, 0.02, 0.014, BRASS, 'metal', w.at(PI / 2, y, 0.008).translation)
        m.gem(0.011, tuple(w.at(FR, -0.285, 0.011).translation), (0, PI, 0))
    if i == 'boots_plate_3':
        F = Wall([(0.09, -0.21), (0.112, -0.14)], 1.12, 0.03).draw(m, '#6a2a1c', 'soft', 18)  # turned leather top
        F.band(m, -0.145, 0.012, GOLD, 'metal', 0.004)
        with m.at(w.at(FR, -0.29, 0.003)):
            m.plate(star(0.034, 0.017, 8), 0.008, GOLD, 'metal')
            m.gem(0.0115, (0, 0, 0.004))
        m.tube([(-0.05, -0.41, 0.085), (0, -0.408, 0.13), (0.05, -0.41, 0.085)], 0.006, GOLD, 'metal', 5)  # rowel spur
        m.plate(star(0.024, 0.01, 7), 0.006, GOLD, 'metal', (0, -0.4, 0.152), (0, PI / 2, 0))
    if i == 'boots_plate_4':
        for s in (-1, 1):
            m.tube([w.at(FR + s * (0.32 + 0.16 * math.sin(q * 10)), -0.2 - 0.18 * q, 0.003).translation for q in arc(14, 0, 1)], 0.0036, GOLD, 'metal', 5)
            with m.at(w.at(s * PI / 2, -0.24, 0.004)):
                m.plate([(-0.02, -0.03), (0.02, -0.03), (0.026, 0.02), (0, 0.055), (-0.026, 0.02)], 0.008, GOLD, 'metal')
        with m.at(w.at(FR, -0.23, 0.006)):
            m.set_gem(0.015)
        m.cone(0.02, 0.05, GOLD, 'metal', (0, -0.452, -0.172), (-PI / 2, 0, 0), 8)
    if i == 'boots_plate_5':
        with m.at(w.at(FR, -0.26, 0.004)):
            m.face(0.085, 0.1, 0.045, '#2fb58c', 'gem', cls='gloss', teeth='#fff6e0')
        for k, q in enumerate(arc(7, -1.0, 1.0)):
            with m.at(w.at(FR + q, -0.178, 0.004, 0.25)):
                m.feather((0, 0, 0), (0, 1, 0.1), 0.085 - 0.02 * abs(q), 0.014, ('#1f8f7a', '#c8402f')[k % 2], GOLD, curl=0)
        w.studs(m, -0.35, 9, 0.0085, '#2fb58c', 'gloss')
        m.gem(0.014, (0, -0.42, -0.165), (-0.7, PI, 0))
    if i == 'ironfoot_stompers':
        m.box(0.165, 0.05, 0.31, '#33383f', 'metal', (0, -0.462, -0.035), bevel=0.25)  # anvil soles
        for s in (-1, 1):
            for k in range(4):
                m.ball(0.0115, '#a08a5a', 'metal', (s * 0.082, -0.46, 0.08 - 0.075 * k), seg=7, rings=5)
        w.band(m, -0.3, 0.05, '#59616b', 'metal', 0.012).band(m, -0.225, 0.02, '#59616b', 'metal', 0.01)
        w.studs(m, -0.3, 9, 0.011, '#a08a5a', out=0.013)
        for k in range(3):
            m.cone(0.017, 0.045, '#8b939c', 'metal', ((k - 1) * 0.042, -0.45, -0.185), (-PI / 2, 0, 0), 6)
        with m.at(w.at(FR, -0.3, 0.014)):
            m.set_gem(0.015, bezel='#a08a5a')
    if i == 'm_tidemaker':
        for s in (-1, 1):  # each stride throws a wave
            m.tube([(s * 0.065, -0.44, -0.12), (s * 0.085, -0.42, -0.02), (s * 0.095, -0.37, 0.08), (s * 0.09, -0.27, 0.15), (s * 0.075, -0.19, 0.15), (s * 0.07, -0.18, 0.115), (s * 0.072, -0.205, 0.1)], [0.004, 0.012, 0.019, 0.02, 0.015, 0.009, 0.002], '#5fc8cc', 'gloss', 7)
            m.tube([(s * 0.078, -0.442, -0.1), (s * 0.1, -0.425, 0.0), (s * 0.112, -0.37, 0.09), (s * 0.105, -0.26, 0.17), (s * 0.085, -0.17, 0.165)], [0.002, 0.005, 0.006, 0.006, 0.001], '#fff', 'glow', 4)
        for k in range(3):
            with m.at(w.at(FR + (k - 1) * 0.62, -0.32 + 0.025 * abs(k - 1), 0.004)):
                m.spiral((0, 0, 0), 0.026, 0.0055, GOLD, 'metal', 1.7, hand=1 if k else -1)
        m.shellfan(0.075, tuple(w.at(FR, -0.215, 0.006).translation), (0, PI, 0), '#fff6ea', '#f0b89a', 7, 0.28)
        with m.at(w.at(FR, -0.24, 0.026)):
            m.ball(0.0125, '#fff', 'glow')
        w.studs(m, -0.182, 14, 0.007, PEARL, 'gloss', 0, TAU, 0.008)
        m.gem(0.015, (0, -0.418, -0.165), (-0.7, PI, 0))
    return m.pair('R', 'L', 0.12)


# ---------- legs ----------
def legs_model(**k):
    m = Model(**k)
    m.part('waist', (0, 0.06, 0)).part('thighR').part('shinR', (0, -0.409, -0.017))
    return m


def legs_done(m):
    return m.pair('thighR', 'thighL', 0.095).pair('shinR', 'shinL', 0.095)


HIP = lambda low=-0.28, r=0.256: Wall([(r, low), (0.247, -0.18), (0.236, -0.1), (0.232, -0.07)], 0.95, 0.01)


def flap(m, w, col, L, half, back=True, hem=None, cls='soft', y=-0.1, out=0.01):
    """The hanging front (and back) cloth of a nagua."""
    for f0 in ([FR, 0] if back else [FR]):

        def f(u, v, f0=f0):
            q = (u - 0.5) * 2 * half
            e = w.at(f0 + q, max(w.p[0][1], y - L * v), out + 0.006 * math.sin(u * 14) * v).translation
            return (e.x, y - L * v, e.z)

        m.sheet(f, 8, 6, (lambda u, v: hem if hem and v > 0.8 else col), cls)


@item('legs_cloth_1', 'legs_cloth_2', 'legs_cloth_3', 'legs_cloth_4', 'legs_cloth_5', 'rising_tide_wraps')
def _(i):
    t = 6 if i == 'rising_tide_wraps' else int(i[-1])
    a, b, c = (CLOTH + [('#2f7f94', '#e6f6f4', '#7fd8d4')])[t]
    m = legs_model(gem=['', '#2fb5a3', '#3fa9d8', '#e0a030', '#e0573a', '#ffd24c', '#6ff0f0'][t], acc=GOLD if t > 2 else '#c08a3c', glow='#7ff4f0')
    m.part('waist', (0, 0.06, 0))
    w = HIP().draw(m, a, 'soft', 24)
    w.band(m, -0.09, 0.04, b, 'soft', 0.01)
    L = 0.25 + 0.02 * min(t, 5)
    flap(m, w, a if t != 4 else b, L, 0.36, hem=b if t != 4 else a)
    w.band(m, -0.112, 0.007, '#fff', 'acc', 0.011)
    tide = lambda v: mix('#174a66', '#dff6f2', (v[1] + 0.42) / 0.45)
    if t == 1:
        for s in (-1, 1):
            m.tube([w.at(FR + 0.75, -0.09, 0.014).translation, w.at(FR + 0.75 + s * 0.08, -0.15, 0.016).translation, w.at(FR + 0.75 + s * 0.12, -0.23, 0.014).translation], 0.008, b, 'soft', 5)
        m.ball(0.017, b, 'soft', w.at(FR + 0.75, -0.09, 0.016).translation)
        w.fringe(m, -0.27, 0.035, 30, (a, b), w=0.012)
        with m.at(w.at(FR, -0.09, 0.014)):
            m.gem(0.012)
    if t == 2:
        for k in range(22):
            with m.at(w.at(k * TAU / 22, -0.225, 0.003)):
                m.plate([(-0.022, 0), (0, 0.024), (0.022, 0), (0, -0.024)], 0.005, b if k % 2 else c, 'soft')
        w.band(m, -0.268, 0.012, b, 'soft', 0.004)
        for k in range(3):
            with m.at((0, -0.18 - 0.06 * k, -0.252)):
                m.plate([(-0.03, 0), (0, 0.022), (0.03, 0), (0, -0.022)], 0.006, (b, c)[k % 2], 'soft')
        with m.at(w.at(FR, -0.09, 0.014)):
            m.set_gem(0.014)
    if t == 3:
        w.feathers(m, -0.24, 0.12, 0.022, 28, (b, c, '#e0a030'), (PEARL, '#24405a'), splay=0.16)
        w.band(m, -0.24, 0.016, c, 'soft', 0.007)
        for k in range(5):
            m.feather((0.03 * (k - 2), -0.33 - 0.004 * (2 - abs(k - 2)), -0.25), (0.06 * (k - 2), -1, 0), 0.1, 0.018, (b, c)[k % 2], GOLD, z=(0, 0, -1))
        with m.at(w.at(FR, -0.09, 0.014)):
            m.set_gem(0.017)
    if t == 4:
        for s in (-1, 1):
            p = w.at(FR + s * 0.8, -0.15, 0.03).translation
            m.ball(0.03, ('#a8743c', '#8f5a34')[s > 0], 'soft', p, (1, 1.2, 0.75))
            m.box(0.045, 0.012, 0.02, GOLD, 'metal', (p.x, p.y + 0.03, p.z))
            for j in range(3):
                m.blade([(0, 0, 0.002), (0.02, 0, 0.01), (0.05, 0, 0)], 0.003, '#4f8f4a', 'soft', (p.x, p.y + 0.03, p.z), (0, 0, (j - 1) * 0.5))
        with m.at((0, -0.24, -0.256), (0, PI, 0)):
            m.spiral((0, 0, 0), 0.036, 0.005, GOLD, 'metal', 2)
        with m.at(w.at(FR, -0.09, 0.014)):
            m.plate(oval(0.034, 0.034, 14), 0.01, GOLD, 'metal')
            m.gem(0.018, (0, 0, 0.005))
    if t == 5:
        for y, n in ((-0.255, 21), (-0.205, 20), (-0.155, 19)):
            for k in range(n):
                with m.at(w.at((k + 0.5 * (n % 2)) * TAU / n, y, 0.003, 0.12)):
                    m.shellfan(0.042, (0, 0, 0), (0, 0, PI), '#fdeee0', ('#e8a0a8', '#b58ad0')[k % 2], 3, 0.2)
        w.band(m, -0.09, 0.036, GOLD, 'metal', 0.013)
        w.studs(m, -0.09, 18, 0.0085, PEARL, 'gloss', 0, TAU, 0.014)
        for k in range(4):
            m.shellfan(0.045, (0, -0.16 - 0.055 * k, -0.262), (0, PI, 0), '#fff6ea', '#e8a0a8', 5, 0.24)
        with m.at(w.at(FR, -0.09, 0.02)):
            m.set_gem(0.02)
    if t == 6:
        for k in range(12):
            with m.at(w.at(k * TAU / 12, -0.23, 0.004)):
                m.spiral((0, 0, 0), 0.026, 0.006, '#e6f6f4', 'gloss', 1.5, rot=(0, 0, 0.6))
        w.band(m, -0.268, 0.01, '#fff', 'glow', 0.004)
        with m.at(w.at(FR, -0.09, 0.014)):
            m.shellfan(0.05, (0, 0, 0), col2='#7fd8d4')
            m.gem(0.013, (0, -0.008, 0.014))
    m.part('thighR')
    h = 0.41 if t in (4, 6) else 0.33 if t == 5 else 0.27
    T = Wall([(0.099 if h < 0.4 else 0.09, 0.03 - h), (0.112, -0.1), (0.121, 0.02)], 1.02, 0.005)
    T.draw(m, tide if t == 6 else a, 'soft', 16)
    T.band(m, 0.036 - h, 0.02, b, 'soft', 0.005)
    T.band(m, 0.056 - h, 0.006, '#fff', 'acc', 0.004)
    folds(m, T, -0.02, 0.05 - h, 9, shade(a, 0.86) if t != 6 else '#2f7f94', 0.0045)
    if t == 2:
        for k in range(9):
            with m.at(T.at(k * TAU / 9, 0.09 - h, 0.002)):
                m.plate([(-0.018, 0), (0, 0.018), (0.018, 0), (0, -0.018)], 0.004, c if k % 2 else b, 'soft')
    if t == 3:
        T.feathers(m, 0.045 - h, 0.075, 0.016, 15, (b, c), (PEARL, GOLD), splay=0.15)
    if t == 6:
        for k in range(3):
            T.band(m, -0.12 - 0.09 * k, 0.012, '#e6f6f4', 'soft', 0.004)
    m.part('shinR')
    S = Wall([(0.064, -0.37), (0.068, -0.28), (0.078, -0.12), (0.081, -0.04)], 1.14, 0.03)
    if t in (4, 6):
        S.draw(m, a if t == 4 else (lambda v: mix('#0f3450', '#2f7f94', (v[1] + 0.38) / 0.35)), 'soft', 16)
        for k in range(8):
            q0 = 0.12 * (-1) ** k
            m.tube([S.at(q, -0.06 - 0.042 * k + 0.018 * math.sin(q) * (1 if q0 > 0 else -1), 0.003).translation for q in arc(13, 0, TAU)[:-1]], 0.007, (b if k % 2 else c) if t == 4 else mix('#dff6f2', '#3f9fb0', k / 7), 'soft', 5, closed=True, flat=0.5, up=(0, 1, 0))
        if t == 6:
            S.band(m, -0.05, 0.008, '#fff', 'glow', 0.005)
    else:
        for k in range(4 if t < 5 else 6):  # bare shin, bound with cords
            y = -0.08 - 0.05 * k
            S.band(m, y, 0.02, (a, b)[k % 2], 'soft', 0.004)
        for s in (-1, 1):
            m.tube([S.at(FR + s * 0.5 * math.cos(q * 9.5), -0.07 - 0.2 * q, 0.005).translation for q in arc(14, 0, 1)], 0.0042, b if t != 1 else '#8a5a34', 'soft', 4)
        if t == 3:
            S.feathers(m, -0.085, 0.06, 0.014, 12, (c, b), (GOLD,), splay=0.3)
        if t == 5:
            S.studs(m, -0.08, 10, 0.0085, PEARL, 'gloss', out=0.006)
    S.band(m, -0.05 if t != 6 else -0.36, 0.007, '#fff', 'acc', 0.005)
    with m.at(S.at(FR, -0.08 if t < 4 or t == 5 else -0.07, 0.008)):
        m.gem(0.0115)
    return legs_done(m)


@item('legs_hide_1', 'legs_hide_2', 'legs_hide_3', 'legs_hide_4', 'legs_hide_5', 'reed_dancer_leggings')
def _(i):
    t = 6 if i == 'reed_dancer_leggings' else int(i[-1])
    a, b, c = (HIDE + [('#b59a52', '#5f6b34', '#e8dca8')])[t]
    cls = 'gloss' if t == 5 else 'soft'
    m = legs_model(gem=['', '#2fb5a3', '#3fa9d8', '#e0a030', '#7bd65a', '#59d0f0', '#a6e05a'][t], acc=[0, BRASS, BRASS, BRASS, GOLD, '#cfe0e6', '#d8b45a'][t])
    m.part('waist', (0, 0.06, 0))
    w = HIP(-0.27).draw(m, a, cls, 24)
    belt(m, w, -0.09, b if t != 4 else '#5e2f1c', [0, BRASS, BRASS, BONE, GOLD, '#cfe0e6', '#d8b45a'][t], 0.038)
    w.band(m, -0.115, 0.007, '#fff', 'acc', 0.012)
    if t != 6:
        flap(m, w, b if t in (1, 2) else a, 0.24, 0.3, hem=c if t > 2 else a, cls=cls)
    if t == 1:
        w.fringe(m, -0.255, 0.05, 28, (a, b), w=0.014)
    if t == 2:
        w.studs(m, -0.09, 16, 0.008, BRASS, 'metal', 0, TAU, 0.012)
        for s in (-1, 1):
            with m.at(w.at(FR + s * 0.85, -0.17, 0.012)):
                m.box(0.07, 0.075, 0.026, b, 'soft', bevel=0.3)
                m.gem(0.0095, (0, 0.0, 0.013))
    if t == 3:
        w.fur(m, -0.125, 0.055, 24, ('#8f7049', '#6b4f32', '#a98a5e'), 5, r=0.017, down=0.9, step=0.03)
    if t == 4:
        w.spots(m, -0.25, -0.13, 20, 0.0175, b, FR + 0.4, FR + TAU - 0.4)
        m.rosettes([((x, y, -0.262), (0, 0, -1)) for x, y in ((-0.03, -0.17), (0.034, -0.2), (-0.02, -0.25))], 0.017, b)
        m.tube([(0.02, -0.12, 0.25), (0.05, -0.22, 0.3), (0.02, -0.33, 0.32), (-0.03, -0.42, 0.3)], [0.016, 0.018, 0.016, 0.012], lambda v: b if int(abs(v[1]) * 38) % 2 else a, 'soft', 7)  # the tail
        for k in range(6):
            m.cone(0.0095, 0.045, '#fff6e0', 'gloss', tuple(w.at(FR + (k - 2.5) * 0.24 * (1.25 if abs(k - 2.5) > 1 else 1.6), -0.115, 0.014).translation), (PI, 0, 0), 6)
    if t == 5:
        for k in range(4):
            w.band(m, -0.14 - 0.036 * k, 0.038, mix(a, '#8fa6b0', 0.35 * (k % 2)), 'gloss', 0.009)
        w.studs(m, -0.176, 14, 0.0075, c, 'gloss', out=0.01)
    if t == 6:  # a skirt of reeds that whispers when it moves
        for k in range(44):
            q = k * TAU / 44
            with m.at(w.at(q, -0.105, 0.008 + 0.005 * (k % 2))):
                L = 0.24 + 0.035 * ((k * 7) % 5) / 4
                m.tube([(0, 0, 0), (0.003 * (k % 3 - 1), -L * 0.55, 0.012), (0.01 * (k % 3 - 1), -L, 0.018)], [0.013, 0.011, 0.002], ('#c9ae62', '#a08a42', '#8a9a4a', '#d8c47c')[k % 4], 'soft', 4, flat=0.4)
        w.band(m, -0.14, 0.014, '#a03a2c', 'soft', 0.02)
        w.studs(m, -0.14, 20, 0.0085, PEARL, 'gloss', 0, TAU, 0.024)
    m.part('thighR')
    T = Wall([(0.089, -0.43), (0.098, -0.28), (0.113, -0.1), (0.121, 0.02)], 1.02, 0.005).draw(m, a, cls, 16)
    m.tube([T.at(PI / 2, y, 0.003).translation for y in (0.0, -0.14, -0.28, -0.42)], 0.006, b, 'soft', 5)
    if t in (1, 2, 6):
        for k in range(12):
            with m.at(T.at(PI / 2, -0.02 - 0.034 * k, 0.004)):
                if t == 1:
                    m.plate([(-0.012, 0), (0.012, 0), (0.007, -0.05), (-0.004, -0.06)], 0.005, (a, b)[k % 2], 'soft', (0, 0, 0.004), (0.35, 0, 0))
                elif k % 2:
                    m.ball(0.0085, c if t == 6 else BRASS, 'gloss' if t == 6 else 'metal', seg=6, rings=4)
        for k in range(6):
            for s in (-1, 1):
                m.tube([T.at(FR + s * 0.22, -0.06 - 0.055 * k, 0.003).translation, T.at(FR - s * 0.22, -0.1 - 0.055 * k, 0.005).translation], 0.0037, c, 'soft', 4)
    if t == 3:
        T.fur(m, -0.05, 0.055, 14, ('#8f7049', '#6b4f32', '#a98a5e'), 9, r=0.016, down=0.92, step=0.04)
    if t == 4:
        T.spots(m, -0.4, -0.02, 24, 0.0165, b)
    if t == 5:
        for k in range(6):
            T.band(m, -0.05 - 0.062 * k, 0.062, mix(a, '#8fa6b0', 0.35 * (k % 2)), 'gloss', 0.008, seg=16)
        for k in range(3):
            m.cone(0.012, 0.04, c, 'gloss', tuple(T.at(PI / 2, -0.08 - 0.1 * k, 0.006).translation), (0, 0, -1.2), 6)
    T.band(m, -0.412, 0.016, b, 'soft', 0.007).band(m, -0.392, 0.006, '#fff', 'acc', 0.006)
    m.part('shinR')
    S = Wall([(0.063, -0.38), (0.068, -0.28), (0.08, -0.12), (0.087, -0.02)], 1.15, 0.03).draw(m, a, cls, 16)
    m.ball(0.062, b if t != 5 else c, cls, (0, -0.005, -0.038), (1.05, 1.0, 0.55), 10, 6)
    m.tube([S.at(FR, y, 0.003).translation for y in (-0.08, -0.2, -0.36)], 0.0065, b, 'soft', 5)
    S.band(m, -0.075, 0.012, b, 'soft', 0.006).band(m, -0.36, 0.016, b, 'soft', 0.006).band(m, -0.09, 0.006, '#fff', 'acc', 0.005)
    if t == 2:
        S.studs(m, -0.22, 8, 0.007, BRASS)
    if t == 3:
        S.fur(m, -0.1, 0.05, 12, ('#8f7049', '#6b4f32', '#a98a5e'), 6, r=0.014, down=0.92, step=0.042)
    if t == 4:
        S.spots(m, -0.34, -0.11, 15, 0.0145, b, 0, TAU, 4)
        S.fur(m, -0.35, 0.035, 13, ('#f1dfb4', a), 1, r=0.012)
    if t == 5:
        for k in range(4):
            S.band(m, -0.12 - 0.062 * k, 0.06, mix(a, '#8fa6b0', 0.35 * (k % 2)), 'gloss', 0.008, seg=16)
    if t == 6:
        S.fringe(m, -0.08, 0.13, 20, ('#c9ae62', '#a08a42', '#8a9a4a'), w=0.009, out=0.007)
        S.studs(m, -0.36, 9, 0.008, PEARL, 'gloss', out=0.007)
    if t == 1:
        S.fringe(m, -0.08, 0.05, 12, (a, b), w=0.012, out=0.006)
    with m.at((0, -0.005, -0.071), (0, PI, 0)):
        m.gem(0.0125)
    return legs_done(m)


@item('legs_plate_1', 'legs_plate_2', 'legs_plate_3', 'legs_plate_4', 'legs_plate_5', 'immovable_greaves', 'last_stand_chausses')
def _(i):
    t, met, g = {'legs_plate_1': (1, COP, '#2fb5a3'), 'legs_plate_2': (2, STL, '#3fa9d8'), 'legs_plate_3': (3, CON, '#e0a030'), 'legs_plate_4': (4, TOL, '#e0573a'), 'legs_plate_5': (5, CAC, '#ffd24c'), 'immovable_greaves': (6, ('#7d8288', '#25282c', '#b9a06a', '#4a4f55'), '#e0a030'), 'last_stand_chausses': (7, ('#5b3f3f', '#1a1214', '#c9b48a', '#8a2020'), '#ff4a3a')}[i]
    a, d, tr, c = met
    stone = t == 6
    cls = 'soft' if stone else 'metal'
    m = legs_model(gem=g, acc=tr if t != 5 else GOLD, glow='#ff5a3a', glow_power=1.4)
    m.part('waist', (0, 0.06, 0))
    HIP(-0.36, 0.234).draw(m, d, 'soft', 16)
    w = Wall([(0.27, -0.29), (0.256, -0.2), (0.24, -0.1), (0.234, -0.07)], 0.95, 0.01)
    for k in range(3):
        F = Wall([(0.262 + 0.004 * k, -0.18 - 0.05 * k), (0.243 + 0.005 * k, -0.112 - 0.05 * k)], 0.95, 0.01).draw(m, a, cls, 20)
        F.band(m, -0.176 - 0.05 * k, 0.009, tr if t > 2 or k == 2 else shade(a, 0.7), 'metal', 0.004)
    belt(m, w, -0.09, c, tr if t != 5 else GOLD, 0.038)
    w.band(m, -0.115, 0.007, '#fff', 'acc', 0.012)
    for f0 in (FR, 0):
        for s in (-1, 1):  # tassets
            with m.at(w.at(f0 + s * 0.4, -0.27, 0.004, 0.12)):
                m.plate([(-0.055, 0.03), (0.055, 0.03), (0.05, -0.08), (0, -0.115), (-0.05, -0.08)], 0.014, a, cls)
                m.tube([(-0.053, 0.0, 0.007), (-0.048, -0.078, 0.007), (0, -0.112, 0.007), (0.048, -0.078, 0.007), (0.053, 0.0, 0.007)], 0.0045, tr, 'metal', 5)
                if t in (3, 4):
                    m.plate(star(0.024, 0.011, 8), 0.007, GOLD, 'metal', (0, -0.035, 0.008))
                if t == 5:
                    m.face(0.05, 0.058, 0.024, '#2fb58c', 'acc', (0, -0.035, 0.008), cls='gloss')
                if t == 1:
                    m.spiral((0, -0.03, 0.008), 0.022, 0.0036, COP[2], 'metal', 1.7)
    with m.at(w.at(FR, -0.09, 0.024)):
        m.set_gem(0.013 + 0.001 * min(t, 5), bezel=tr if t != 5 else GOLD)
    m.part('thighR')
    Wall([(0.087, -0.43), (0.1, -0.2), (0.112, 0.02)], 1.02, 0.005).draw(m, d, 'soft', 14)
    T = Wall([(0.099, -0.36), (0.107, -0.24), (0.121, -0.1), (0.13, -0.05)], 1.05, 0.0).draw(m, a, cls, 18, FR - 2.3, FR + 2.3)
    T.band(m, -0.056, 0.012, tr, 'metal', 0.005, FR - 2.3, FR + 2.3).band(m, -0.352, 0.012, tr, 'metal', 0.005, FR - 2.3, FR + 2.3)
    m.tube([T.at(FR, y, 0.002).translation for y in (-0.07, -0.16, -0.25, -0.35)], [0.006, 0.011, 0.01, 0.006], a, cls, 6)
    for k, y in enumerate((0.0, -0.03)):  # hip lames
        L = Wall([(0.133 - 0.002 * k, y - 0.036), (0.126, y + 0.01)], 1.05, 0.0).draw(m, a, cls, 16, FR - 2.0, FR + 2.0)
    T.band(m, -0.335, 0.006, '#fff', 'acc', 0.004, FR - 2.3, FR + 2.3)
    m.part('shinR')
    m.ball(0.064, d, 'soft', (0, 0, 0.028), (1, 1, 1.05), 10, 6)
    Wall([(0.058, -0.38), (0.07, -0.06)], 1.12, 0.03).draw(m, d, 'soft', 12)
    with m.at((0, 0.0, -0.04)):  # knee cop with its side fan
        m.ball(0.069, a, cls, s=(1.04, 0.92, 0.72), seg=12, rings=7)
        for s in (-1, 1):
            m.plate(oval(0.036, 0.046, 12), 0.01, a if t < 3 else tr, 'metal' if not stone else cls, (s * 0.074, 0, 0.03), (0, PI / 2, 0), dome=0.0)
        for y in (-0.05, 0.05):
            m.tube([(0.066 * math.sin(q), y * (1 + 0.2 * abs(math.sin(q))), 0.004 - 0.05 * math.cos(q)) for q in arc(9, -1.3, 1.3)], 0.006, tr, 'metal', 5)
    S = Wall([(0.065, -0.375), (0.069, -0.3), (0.084, -0.16), (0.09, -0.065)], 1.13, 0.028).draw(m, a, cls, 18)
    S.band(m, -0.07, 0.012, tr, 'metal', 0.005).band(m, -0.368, 0.012, tr, 'metal', 0.005)
    m.tube([S.at(FR, y, 0.002).translation for y in (-0.08, -0.16, -0.26, -0.36)], [0.006, 0.012, 0.01, 0.006], a, cls, 6)
    S.band(m, -0.088, 0.006, '#fff', 'acc', 0.004)
    m.gem(0.0125, (0, 0, -0.09), (0, PI, 0))
    if t in (1, 2):
        S.studs(m, -0.22, 8, 0.0075, tr, 'metal', FR + 0.4, FR + TAU - 0.4)
        m.part('thighR')
        T.studs(m, -0.2, 7, 0.008, tr, 'metal', FR - 1.9, FR + 1.9)
    if t in (3, 4):
        for part, W, y0, L in (('shinR', S, -0.1, 0.24), ('thighR', T, -0.09, 0.23)):
            m.part(part, m.off[part])
            for s in (-1, 1):
                m.tube([W.at(FR + s * (0.45 + (0.18 * math.sin(q * 9) if t == 4 else 0.5 * q)), y0 - L * q, 0.003).translation for q in arc(14, 0, 1)], 0.004, GOLD, 'metal', 5)
        if t == 3:
            m.part('thighR')
            for k in range(8):
                q = k * TAU / 8
                m.ball(0.03, ('#a02a2a', '#e8c070')[k % 2], 'soft', (0.098 * math.sin(q), -0.4, 0.005 + 0.098 * math.cos(q)), (0.8, 0.9, 0.8), 7, 5)
        else:
            m.part('shinR', m.off['shinR'])
            m.cone(0.018, 0.045, GOLD, 'metal', (0, -0.0, -0.085), (-PI / 2, 0, 0), 8)
    if t == 5:
        m.part('shinR', m.off['shinR'])
        with m.at(S.at(FR, -0.19, 0.004)):
            m.face(0.09, 0.11, 0.045, '#2fb58c', 'gem', cls='gloss', teeth='#fff6e0')
        for k, q in enumerate(arc(5, -0.9, 0.9)):
            with m.at(S.at(FR + q, -0.075, 0.004, 0.3)):
                m.feather((0, 0, 0), (0, -1, 0.5), 0.07, 0.013, ('#c8402f', '#1f8f7a')[k % 2], GOLD, curl=0)
        S.studs(m, -0.33, 9, 0.0085, '#2fb58c', 'gloss')
        m.part('thighR')
        for s in (-1, 1):
            with m.at(T.at(FR + s * 0.62, -0.2, 0.003)):
                m.spiral((0, 0, 0), 0.036, 0.0055, '#2fb58c', 'gloss', 2, hand=s)
    if stone:  # hewn blocks of reef stone, roots of brass
        for part, W, ys in (('shinR', S, (-0.13, -0.21, -0.29)), ('thighR', T, (-0.12, -0.21, -0.3))):
            m.part(part, m.off[part])
            for j, y in enumerate(ys):
                for k in range(5):
                    with m.at(W.at(FR + (k - 2 + 0.5 * (j % 2)) * 0.72, y, 0.004)):
                        m.box(0.062, 0.072, 0.03, mix('#8b9096', '#6d6a62', ((k * 3 + j) % 4) / 3), 'soft', rot=(0, 0, 0.04 * (k % 3 - 1)), bevel=0.22)
        m.part('shinR', m.off['shinR'])
        m.box(0.12, 0.1, 0.06, '#8b9096', 'soft', (0, 0.0, -0.075), bevel=0.28)
        m.set_gem(0.02, (0, 0, -0.108), (0, PI, 0), '#b9a06a')
    if t == 7:  # scarred, arrow-struck, still burning
        rng = random.Random(9)
        for part, W, y0, y1 in (('shinR', S, -0.12, -0.34), ('thighR', T, -0.1, -0.33)):
            m.part(part, m.off[part])
            for k in range(4):
                q, y = FR + rng.uniform(-1.1, 1.1), rng.uniform(y0 - 0.03, y1 + 0.03)
                P = [(q, y)]
                for j in range(3):
                    P.append((P[-1][0] + rng.uniform(-0.25, 0.25), max(y1, min(y0, P[-1][1] + rng.uniform(-0.05, 0.02)))))
                m.tube([W.at(e, f, 0.002).translation for e, f in P], [0.002, 0.0055, 0.004, 0.001], '#fff', 'glow', 4)
        m.part('thighR')
        for q, y in ((FR + 0.8, -0.16), (FR + 1.05, -0.25)):
            p = T.at(q, y, 0.0)
            with m.at(p @ Matrix.Rotation(0.4, 4, 'X')):
                m.tube([(0, 0, 0), (0, 0.0, 0.085)], 0.0045, WOOD['pale'], 'soft', 5)
                m.box(0.012, 0.012, 0.012, '#7a5a3a', 'soft', (0, 0, 0.086), (0.5, 0.4, 0), 0.05)
        m.part('waist', m.off['waist'])
        flap(m, w, '#8a2020', 0.3, 0.17, back=False, hem='#5a1414', out=0.03)
        w.fringe(m, -0.27, 0.07, 18, ('#8a2020', '#5a1414'), 0.75, 2.4, 0.013, 0.01)
    return legs_done(m)


# ---------- 0.27: the painted designs of the alternate runs (the cowrie set and five more uniques) ----------
SHELL_IVORY = ('#f1e6cc', '#e4d2aa', '#dcc59c')
LEATHER, STRAP, WORN_SKIN = '#452a1b', '#73472a', '#a8694a'


def cowrie(m, L=0.05, k=0, out=0.0):
    """A cowrie on the local XY plane, long along Y, its toothed mouth toward +Z."""
    r, c = L / 2, SHELL_IVORY[k % 3]
    m.ball(r, lambda v: mix(c, '#8a6038', max(0, abs(v[0]) / r - 0.55) * 1.8 + max(0, abs(v[1]) / r - 0.72) * 2.4), 'gloss', (0, 0, out), (0.72, 1, 0.55), 7, 5)
    ts = (-0.78, -0.42, 0, 0.42, 0.78)
    m.tube([(0.0016 * (-1) ** j * (L / 0.05), r * t, out + r * 0.55 * math.sqrt(1 - t * t) + 0.0004) for j, t in enumerate(ts)], [0.0008, r * 0.11, r * 0.15, r * 0.11, 0.0008], '#3a2212', 'soft', 4)


def thread(m, frame, L, w, col, lean=0.0):
    """One loose end of a frayed hem: a single triangle."""
    with m.at(frame):
        m.add([(-w, 0, 0), (w, 0, 0), (lean, -L, 0.003)], [(0, 1, 2)], col, 'soft')


def twist(m, w, y, cols, r=0.007, turns=14, out=0.006, a0=0.0, a1=TAU):
    """A twisted rope laid round a wall, one strand per colour."""
    full, N = a1 - a0 >= TAU - 0.01, turns * 5
    for j, c in enumerate(cols):
        P = []
        for k in range(N if full else N + 1):
            a = a0 + (a1 - a0) * k / N
            q = turns * TAU * k / N + j * TAU / len(cols)
            P.append(w.at(a, y + r * 0.7 * math.sin(q), out + r * 0.6 * math.cos(q)).translation)
        m.tube(P, r * 0.8, c, 'soft', 4, closed=full, up=(0, 1, 0))


def cord_drop(m, pts, col, bead, shell=0.042, k=0, tuft=None):
    """A hanging cord with beads, ending in a cowrie or a thread tuft."""
    P = [Vector(p) for p in pts]
    m.tube(P, 0.0042, col, 'soft', 4)
    m.beads([P[-1].lerp(P[-2], t) for t in (0.35, 0.6)], 0.0062, [bead, '#2a201c'], 'soft')
    end, out = P[-1], Vector((P[-1].x, 0, P[-1].z)).normalized()
    if tuft:
        for j in range(7):
            q = j * TAU / 7
            m.tube([end, end + Vector((0.008 * math.cos(q), -0.03, 0.008 * math.sin(q))), end + Vector((0.013 * math.cos(q), -0.058 - 0.008 * (j % 2), 0.013 * math.sin(q)))], [0.003, 0.0032, 0.0008], tuft, 'soft', 3)
    else:
        with m.at(along(end - Vector((0, shell * 0.45, 0)), (0, 1, 0), out)):
            cowrie(m, shell, k)


def scale(m, frame, w, h, col, lit, cls='gloss'):
    """An overlapping glass scale: pointed tip low, a lit ridge."""
    with m.at(frame):
        m.add([(-w, h * 0.3, 0), (w, h * 0.3, 0), (w * 0.92, -h * 0.25, 0.006), (0, -h * 0.7, 0.012), (-w * 0.92, -h * 0.25, 0.006), (0, -h * 0.1, 0.014)],
              [(0, 1, 5), (1, 2, 5), (2, 3, 5), (3, 4, 5), (4, 0, 5)], lambda v: lit if v[2] > 0.013 else col, cls)


def narrow(m, y0=0.08, y1=0.3, f=0.74):
    """The hero has no chest bone: her arms hang from 0.42 above the Torso anchor, so a chest piece reaches up there
    and draws its sides in under the shoulders (depth unchanged). Only what is drawn before the call."""
    for V, *_ in m.parts.values():
        for v in V:
            v.x *= 1 - (1 - f) * min(1, max(0, (v.y - y0) / (y1 - y0)))


def loose_hem(m, at, n, cols, L=0.03, w=0.0022):
    """A frayed hem of thin ends of uneven length; `at(u)` is the hem point at u in 0..1."""
    for k in range(n):
        u = (k + 0.5) / n
        p = Vector(at(u))
        t = Vector((p.z, 0, -p.x)).normalized() * w
        low = p + Vector((0.004 * (k % 3 - 1), -L * (0.45 + 0.55 * ((k * 37) % 11) / 10), 0))
        m.add([p - t, p + t, low], [(0, 1, 2)], cols[k % len(cols)], 'soft')


def surf_frame(p, n):
    """A frame at p on a curved surface: +Z along the normal n, +Y as upright as it can be."""
    z = Vector(n).normalized()
    y = Vector((0, 1, 0)) - z * z.y
    y = y.normalized() if y.length > 1e-3 else Vector((0, 0, -1))
    mat_ = Matrix((y.cross(z), y, z)).transposed().to_4x4()
    mat_.translation = Vector(p)
    return mat_


@item('cowrie_band')
def _(i):
    m = Model(gem='#e0a030', acc=BRASS)
    w = Wall([(0.134, 0.112), (0.14, 0.13), (0.141, 0.15), (0.139, 0.17), (0.133, 0.192)], 1.06, 0.01)
    w.draw(m, '#a4916c', 'soft', 32)
    for k, y in enumerate((0.118, 0.128, 0.171)):  # the weave
        w.band(m, y, 0.006, ('#6e5c42', '#c3b391', '#8a7758')[k], 'soft', 0.004, seg=32)
    twist(m, w, 0.183, ('#7e2524', '#b3a07c'), 0.0085, 15, 0.006)
    twist(m, w, 0.197, ('#8c2e28', '#33261f'), 0.0075, 17, 0.0)
    for k in range(13):  # the shells: one upright at the brow, the rest lying round
        a = FR + k * TAU / 13
        with m.at(w.at(a, 0.147, 0.008)):
            with m.at(r=(0, 0, 0.06 * (-1) ** k if k == 0 else PI / 2 + 0.13 * (-1) ** k)):
                cowrie(m, 0.052 if k == 0 else 0.047, k)
        m.ball(0.0055, '#5a1c1a', 'soft', w.at(a + PI / 13, 0.147, 0.009).translation, seg=6, rings=4)
    for k in range(110):
        thread(m, w.at(k * TAU / 110, 0.115, 0.003), 0.01 + 0.007 * ((k * 7) % 5) / 4, 0.0022, ('#b3a383', '#7f6c4e', '#7e2a26')[k % 3], 0.002 * (k % 3 - 1))
    for s in (-1, 1):  # the tassels at the temples
        a = FR + s * 1.3
        for j, (da, drop, tuft) in enumerate(((-0.2, 0.15, None), (0.0, 0.19, '#b8a685'), (0.2, 0.11, None))):
            top = w.at(a + s * da, 0.115, 0.012).translation
            out = Vector((top.x, 0, top.z - 0.01)).normalized()
            cord_drop(m, [top, top + out * 0.014 - Vector((0, drop * 0.45, 0)), top + out * 0.017 - Vector((0, drop, 0))], ('#c3b391', '#7e2524', '#c3b391')[j], '#8c2e28', 0.046, j, tuft)
    return m


@item('cowrie_vest')
def _(i):
    m = Model(gem='#e0a030', acc=BRASS)
    w = Wall([(0.234, -0.29), (0.214, -0.19), (0.215, -0.1), (0.236, 0.02), (0.246, 0.14), (0.24, 0.23), (0.226, 0.3), (0.204, 0.365), (0.174, 0.41)], 0.86, 0.0)
    w.draw(m, LEATHER, 'soft', 32)
    for q in (1.02, 1.3, -1.02, -1.3):  # stitched seams
        for k in range(24):
            with m.at(w.at(FR + q, 0.24 - 0.022 * k, 0.003)):
                m.add([(-0.007, -0.004, 0), (0.007, 0.001, 0), (0.007, 0.004, 0), (-0.007, -0.001, 0)], [(0, 1, 2, 3)], '#a8845c', 'soft')
    w.band(m, -0.276, 0.026, STRAP, 'soft', 0.007).band(m, -0.212, 0.02, STRAP, 'soft', 0.008)
    loose_hem(m, lambda u: w.at(u * TAU, -0.288, 0.005).translation, 150, ('#4a2e1c', '#6b4428', '#5a3822'), 0.022, 0.005)
    w.studs(m, -0.212, 20, 0.006, BRASS, 'metal', 0, TAU, 0.01)
    neck = [w.at(FR + q, 0.408 - 0.075 * max(0, 1 - abs(q) / 0.8), 0.004).translation for q in arc(25, 0, TAU)[:-1] for q in [(q + PI) % TAU - PI]]
    m.tube(neck, 0.014, STRAP, 'soft', 6, closed=True, up=(0, 1, 0))
    for s in (-1, 1):  # armholes bound in leather, buckled shoulder straps
        m.tube([w.at(s * (PI / 2 + 0.42 * math.sin(q)), 0.285 + 0.09 * math.cos(q), 0.004).translation for q in arc(21, 0, TAU)[:-1]], 0.016, '#6a4226', 'soft', 6, closed=True, up=(1, 0, 0))
        front = [w.at(FR + s * 0.72, y, 0.016).translation for y in (0.3, 0.35, 0.39)]
        back = [w.at(s * 0.72, y, 0.012).translation for y in (0.39, 0.35, 0.3)]
        m.tube(front + [Vector((s * 0.13, 0.44, 0.0))] + back, 0.026, STRAP, 'soft', 8, flat=0.35, up=(0, 0, 1))
        with m.at(w.at(FR + s * 0.72, 0.345, 0.027)):
            m.box(0.056, 0.038, 0.008, BRASS, 'metal')
            m.box(0.03, 0.018, 0.012, '#2e1c10', 'soft')
    n = 0
    for row, y in enumerate((0.29, 0.228, 0.166, 0.104, 0.042, -0.02, -0.082, -0.144)):  # the shell scales, each row half a shell over
        cols = (4, 5)[row] if row < 2 else 7 - row % 2
        for c in range(cols):
            a = FR + (c - (cols - 1) / 2) * 0.228 + 0.012 * ((n * 5) % 3 - 1)
            with m.at(w.at(a, y + 0.004 * ((n * 7) % 3 - 1), 0.011 + 0.0012 * row, 0.2)):
                with m.at(r=(0, 0, 0.07 * ((n * 7) % 5 - 2))):
                    cowrie(m, 0.08 - 0.004 * ((n * 3) % 3), n)
            n += 1
    for row, y in enumerate((0.21, 0.135, 0.06, -0.015, -0.09)):
        for c in range(5):  # the back panel
            with m.at(w.at((c - 2) * 0.22, y, 0.01, 0.12)):
                cowrie(m, 0.07, n)
            n += 1
    for s in (-1, 1):
        for k, y in enumerate((0.1, 0.035, -0.03, -0.095)):  # side shells
            with m.at(w.at(FR + s * (1.16 + 0.04 * (k % 2)), y, 0.012)):
                cowrie(m, 0.052, k)
        for y in (-0.165, -0.24):  # side buckles and their tails
            twist(m, w, y, (STRAP,), 0.008, 3, 0.006, FR + s * 0.62, FR + s * 1.5) if s > 0 else twist(m, w, y, (STRAP,), 0.008, 3, 0.006, FR - 1.5, FR - 0.62)
            with m.at(w.at(FR + s * 0.8, y, 0.018)):
                m.box(0.032, 0.03, 0.01, BRASS, 'metal')
        top = w.at(FR + s * 1.02, -0.212, 0.022).translation
        m.ball(0.018, STRAP, 'soft', top)
        for j in (-1, 1):
            m.tube([top, top + Vector((s * 0.012 + j * 0.012, -0.05, -0.012)), top + Vector((s * 0.02 + j * 0.02, -0.11, -0.006))], [0.008, 0.007, 0.004], STRAP, 'soft', 5)
    w.band(m, -0.262, 0.008, '#fff', 'acc', 0.006)
    with m.at(w.at(FR, -0.262, 0.012)):
        m.set_gem(0.014, bezel=BRASS)
    narrow(m)
    return m


@item('cowrie_bracers')
def _(i):
    m = Model(gem='#e0a030', acc=BRASS)
    m.part('R')
    hand(m, WORN_SKIN, bare=True)
    w = Wall([(0.064, -0.296), (0.067, -0.25), (0.08, -0.17), (0.093, -0.082)], 1.0, 0.0, 0.012)
    w.draw(m, LEATHER, 'soft', 24)
    for y, h in ((-0.09, 0.024), (-0.272, 0.014), (-0.291, 0.014)):
        w.band(m, y, h, STRAP, 'soft', 0.008, seg=24)
    w.band(m, -0.105, 0.007, '#7e2524', 'soft', 0.01, seg=24)
    w.studs(m, -0.272, 12, 0.0055, BRASS, 'metal', 0, TAU, 0.01)
    for k in range(70):
        thread(m, w.at(k * TAU / 70, -0.08, 0.006), -0.008 - 0.006 * ((k * 7) % 5) / 4, 0.0028, ('#4a2e1c', '#6b4428')[k % 2])
    n = 0
    for c, q in enumerate((-0.54, 0.0, 0.54, 1.08, 1.62)):  # three columns to the front, two down the outer side
        a = FR - q if c > 2 else FR + q
        for row, y in enumerate((-0.133, -0.171, -0.209, -0.247)):
            if c > 2 and row == 3:
                continue
            with m.at(w.at(a, y - 0.017 * (c % 2) + 0.006, 0.008, 0.06)):
                cowrie(m, 0.044, n)
            n += 1
    for y in (-0.14, -0.235):  # straps behind with their buckles, loose ties
        w.band(m, y, 0.02, STRAP, 'soft', 0.009, FR + 0.85, FR + TAU - 2.0, 12)
        with m.at(w.at(FR + 0.93, y, 0.016)):
            m.box(0.028, 0.03, 0.009, BRASS, 'metal')
            m.box(0.014, 0.016, 0.013, '#2e1c10', 'soft')
    top = w.at(FR + 1.25, -0.2, 0.012).translation
    for j in (-1, 1):
        m.tube([top, top + Vector((0.022, -0.03, j * 0.012)), top + Vector((0.028, -0.075, j * 0.022))], [0.006, 0.005, 0.0015], '#5c3922', 'soft', 4)
    w.band(m, -0.122, 0.005, '#fff', 'acc', 0.006, seg=24)
    return m.pair('R', 'L', 0.13)


@item('cowrie_skirt')
def _(i):
    m = legs_model(gem='#e0a030', acc=BRASS)
    m.part('waist', (0, 0.06, 0))
    linen, red, dark = '#bca98a', '#822a27', '#2c2422'

    def cloth(u, v):
        i, j = int(u * 96), int(v * 24)
        grain = ((i * 7 + j * 3) % 5) / 14
        if j in (2, 3, 11, 12):
            return mix(red, '#4e1716', grain + 0.45 * ((i // 2) % 2))
        if j in (5, 6, 9, 10) or 14 <= j < 20:
            return mix(dark, '#8a7458', 0.65 if i % 4 == 0 else grain * 0.5)
        if j in (7, 21):
            return mix(dark, '#5e1e1d', grain * 2)
        return mix(linen, '#6e5b40', grain + 0.4 * (i % 2))

    def skirt(u, v):
        a = u * TAU
        r = 0.246 + 0.082 * v + 0.006 * math.sin(a * 17 + v * 2) * (0.3 + v) + 0.007 * math.sin(a * 7 + 1) * v
        return (r * math.sin(a), -0.075 - 0.35 * v - (0.018 * math.sin(a * 5) + 0.01 * math.sin(a * 13)) * v ** 6, 0.01 + r * 0.95 * math.cos(a))

    m.sheet(skirt, 96, 24, cloth)
    loose_hem(m, lambda u: skirt(u, 1), 230, (linen, '#8a7758', '#d0bc94', red), 0.052)
    for u in (0.5 - 0.085, 0.5 + 0.11):  # red braids down the front
        for c, du in ((red, -0.004), ('#a8504a', 0.004)):
            m.tube([Vector(skirt(u + du * (-1) ** j, j / 12)) * 1.02 for j in range(13)], 0.0065, c, 'soft', 4)
    w = Wall([(0.252, -0.12), (0.246, -0.09), (0.236, -0.062)], 0.95, 0.01)
    w.draw(m, '#7a6647', 'soft', 32)
    twist(m, w, -0.075, ('#c0a574', '#8d7148', '#d4bd8c'), 0.012, 16, 0.006)
    twist(m, w, -0.102, ('#b09465', '#7a2724'), 0.01, 18, 0.008)
    w.band(m, -0.062, 0.006, '#fff', 'acc', 0.006, seg=32)
    knot = w.at(FR + 0.42, -0.092, 0.03).translation
    m.ball(0.032, '#b09465', 'soft', knot, (1.1, 0.85, 0.8))
    for j, (dx, drop, tuft) in enumerate(((-0.04, 0.23, None), (-0.005, 0.3, '#c0a574'), (0.03, 0.19, None), (0.058, 0.27, '#7a2724'))):
        mid = knot + Vector((dx * 0.7, -drop * 0.45, -0.035))
        low = knot + Vector((dx, -drop, -0.052))
        for o, c in ((-0.004, '#c0a574'), (0.004, '#8d7148')):
            m.tube([knot + Vector((o, 0, 0)), mid + Vector((-o, 0, 0)), low + Vector((o, 0, 0))], 0.005, c, 'soft', 4)
        cord_drop(m, [mid, low + Vector((0, 0.02, -0.006)), low + Vector((0, 0, -0.008))], '#c0a574', red, 0.058, j, tuft)
    for k, q in enumerate((-0.95, -0.55, 1.3, 2.3, -2.0)):  # shells tied round the girdle
        with m.at(w.at(FR + q, -0.125, 0.022)):
            with m.at(r=(0, 0, 0.2 * (-1) ** k)):
                cowrie(m, 0.046, k)
    with m.at(w.at(FR - 0.15, -0.09, 0.025)):
        m.set_gem(0.014, bezel=BRASS)
    m.part('thighR')  # a garter and a knee cord, worn under the skirt
    T = Wall([(0.108, -0.24), (0.114, -0.16)], 1.02, 0.005)
    twist(m, T, -0.2, ('#c0a574', '#7a2724'), 0.007, 9, 0.004)
    m.part('shinR')
    S = Wall([(0.081, -0.08), (0.087, 0.06)], 1.15, 0.03)
    twist(m, S, 0.035, ('#8d7148', '#c0a574'), 0.0065, 8, 0.0)
    return legs_done(m)


@item('farreef_shawl')
def _(i):
    m = Model(gem='#8fd8d0', acc='#c9a86a')
    wool, deep = '#706150', '#2e261d'
    prof = Wall([(0.342, -0.06), (0.35, 0.16), (0.345, 0.26), (0.328, 0.34), (0.29, 0.405), (0.225, 0.448), (0.15, 0.476), (0.11, 0.495)], 0.74, 0.0)

    def hem(a):
        return 0.225 - 0.3 * max(0, math.cos(a - (FR + 0.32))) ** 4 - 0.27 * max(0, math.cos(a)) ** 3 - 0.02 * math.sin(a * 3) ** 2

    def swag(a, v):  # folds that hang from the knot at the shoulder
        return math.sin(v * 19 - 3.2 * abs(math.remainder(a - (FR - 0.62), TAU)))

    def cape(u, v, lift=0.0):
        a = u * TAU
        y = 0.49 + (hem(a) - 0.49) * v
        r = prof.r(y) + lift + 0.012 * swag(a, v) * min(1, v * 3) + (0.009 * math.sin(a * 11 + v * 4) + 0.004 * math.sin(a * 23)) * v
        return (r * math.sin(a), y, r * 0.74 * math.cos(a))

    def weave(u, v, shade):
        return mix(deep, wool, min(1, max(0, shade + 0.2 * ((int(u * 120) + int(v * 40)) % 2))))

    m.sheet(cape, 80, 22, lambda u, v: weave(u, v, 0.4 + 0.34 * swag(u * TAU, v)))
    m.tube([cape(k / 72, 1, 0.004) for k in range(72)], 0.0075, '#a8926a', 'soft', 5, closed=True, up=(0, 1, 0))
    for k in range(46):  # the shell fringe
        p = Vector(cape(k / 46, 1, 0.008))
        out = Vector((p.x, 0, p.z)).normalized()
        drop = 0.012 + 0.014 * (k % 2)
        m.tube([p, p - Vector((0, drop, 0))], 0.0028, '#a8946e', 'soft', 3)
        with m.at(along(p - Vector((0, drop + 0.02, 0)), (0, 1, 0), out)):
            if k % 2:
                cowrie(m, 0.046, k)
            else:
                m.shellfan(0.031, (0, -0.002, 0), col='#f0e4cc', col2='#c9a07a', ribs=5, d=0.3)

    def cowl(u, v):  # one length of cloth twisted round the neck, sagging toward the knot's shoulder
        a, t = u * TAU, v * TAU + u * TAU * 2
        y = 0.447 - 0.085 * max(0, math.cos(a - (FR - 0.3))) ** 2
        r = prof.r(y) + 0.012 + (0.026 + 0.009 * math.sin(3 * t + a * 4)) * math.cos(v * TAU)
        return (r * math.sin(a), y + (0.042 + 0.008 * math.sin(a * 5)) * math.sin(v * TAU), r * 0.78 * math.cos(a))

    m.sheet(cowl, 76, 14, lambda u, v: weave(u, v, 0.45 + 0.4 * math.sin(3 * (v * TAU + u * TAU * 2) + u * TAU * 4)))
    k_a = FR - 0.62
    brooch = Vector(cape(k_a / TAU, 0.34, 0.035))
    with m.at(surf_frame(brooch, (math.sin(k_a), 0.3, math.cos(k_a)))):
        m.shellfan(0.082, (0, 0, 0.01), col='#f3e6c8', col2='#c08f62', ribs=8, d=0.32)
        m.ring(0.018, 0.0055, '#c9a86a', 'metal', (0, -0.035, 0.024), axis='z', seg=12)
        m.gem(0.012, (0, -0.035, 0.03))
    m.tube([cape(k / 48, 0.9, 0.012) for k in range(48)], 0.0035, '#fff', 'acc', 4, closed=True, up=(0, 1, 0))
    return m


GOLDEN, GOLD_LIT, GOLD_DEEP, TURQ = '#c99a3e', '#ecc76c', '#6e4c1c', '#2fc0b4'


@item('noonray_diadem')
def _(i):
    m = Model(gem=TURQ, acc=GOLD, gem_glow=0.55)
    w = Wall([(0.135, 0.124), (0.14, 0.15), (0.137, 0.19)], 1.06, 0.01)
    w.draw(m, GOLDEN, 'metal', 40)
    w.band(m, 0.155, 0.03, '#3b4448', 'gloss', 0.003, seg=40)
    for y, h in ((0.127, 0.013), (0.187, 0.011)):
        w.band(m, y, h, GOLD_LIT, 'metal', 0.008, seg=40)
    for k, q in enumerate(arc(15, -2.75, 2.75)):  # the wavy rays of noon, tallest at the brow
        mid = k == 7
        h = 0.2 if mid else (0.085, 0.145)[k % 2] * (1 - 0.12 * abs(q))
        sway = 1 if k < 7 else -1
        with m.at(w.at(FR + q, 0.185, 0.004, 0.14)):
            P = [(sway * (0.013 if not mid else 0.009) * math.sin(t * 2.4 * PI) * (1 - 0.4 * t), h * t, 0.012 * t * t) for t in arc(10, 0, 1)]
            W = h * 0.1 + 0.006
            m.tube(P, lambda t, W=W: max(0.0009, W * (1 - t) ** 0.8), GOLD_LIT if k % 2 else GOLDEN, 'metal', 6, flat=0.34, up=(0, 0, 1))
    with m.at(w.at(FR, 0.16, 0.008)):  # the brow crest and its great stone
        m.plate([(-0.056, 0.02), (-0.028, 0.05), (0, 0.075), (0.028, 0.05), (0.056, 0.02), (0.024, -0.03), (0, -0.058), (-0.024, -0.03)], 0.012, GOLDEN, 'metal')
        m.tube([(x, y, 0.008) for x, y in ((0, 0.056), (0.028, 0.012), (0, -0.038), (-0.028, 0.012))], 0.0045, GOLD_LIT, 'metal', 5, closed=True, up=(0, 0, 1))
        m.gem(0.026, (0, 0.01, 0.01), s=(0.85, 1.35, 1))
    for s in (-1, 1):
        for k, q in enumerate((0.55, 1.05, 1.55, 2.05)):
            with m.at(w.at(FR + s * q, 0.157, 0.006)):
                r = 0.016 - 0.0022 * k
                m.plate([(-r * 1.3, 0), (0, r * 1.45), (r * 1.3, 0), (0, -r * 1.45)], 0.008, GOLD_LIT, 'metal')
                m.gem(r * 0.72, (0, 0, 0.005), cls='gem')
            with m.at(w.at(FR + s * (q - 0.25), 0.157, 0.008)):
                m.spiral((0, 0, 0), 0.012, 0.0028, GOLD_LIT, 'metal', 1.4, hand=s)
        m.ball(0.009, TURQ, 'gloss', w.at(FR + s * 0.3, 0.187, 0.012).translation, seg=6, rings=4)
    w.band(m, 0.138, 0.005, '#fff', 'acc', 0.009, seg=40)
    return m


@item('blackglass_cuirass')
def _(i):
    m = Model(gem=TURQ, acc=GOLD, gem_glow=0.55)
    black, lit = ('#14151c', '#1d2029', '#10111a'), ('#4a566c', '#5d6b82', '#384258')
    w = Wall([(0.218, -0.265), (0.208, -0.19), (0.217, -0.09), (0.244, 0.02), (0.258, 0.14), (0.252, 0.23), (0.236, 0.3), (0.208, 0.365), (0.174, 0.41)], 0.86, 0.0)
    w.draw(m, '#0d0e13', 'gloss', 32)
    for row in range(16):  # obsidian scales, each row over the one below it
        y = -0.228 + 0.0385 * row
        n = max(18, int(TAU * w.r(y) * 0.92 / 0.047))
        for k in range(n):
            a = (k + 0.5 * (row % 2)) * TAU / n
            j = (k * 5 + row * 3) % 3
            scale(m, w.at(a, y, 0.004 + 0.0004 * row), 0.027, 0.056, black[j], lit[j])

    def edge(q):  # the lower edge of the gold breast collar
        return 0.305 - 0.11 * max(0, 1 - abs(q) / 0.6) + 0.016 * math.sin(abs(q) * 6) * (abs(q) > 0.6)

    for c0, half in ((FR, 1.25), (0.0, 0.9)):
        def plate_(u, v, c0=c0, half=half):
            q = (u - 0.5) * 2 * half
            y = 0.385 + (edge(q) - 0.385) * v
            return w.at(c0 + q, y, 0.022).translation

        m.sheet(plate_, 28, 6, lambda u, v: GOLDEN if 0.16 < v < 0.84 else GOLD_LIT, 'metal')
        m.tube([plate_(k / 28, 1) for k in range(29)], 0.009, GOLD_LIT, 'metal', 6)
        m.tube([plate_(k / 28, 0) for k in range(29)], 0.008, GOLD_LIT, 'metal', 6)
    for q, r in ((0, 0.03), (-0.42, 0.014), (0.42, 0.014), (-0.8, 0.011), (0.8, 0.011)):
        with m.at(w.at(FR + q, 0.315 if q else 0.3, 0.034)):
            m.plate([(-r * 1.4, 0), (0, r * 1.5), (r * 1.4, 0), (0, -r * 1.5)], 0.008, GOLD_LIT, 'metal')
            m.gem(r, (0, 0, 0.005))
        if q:
            with m.at(w.at(FR + q * 0.62, 0.343, 0.031)):
                m.spiral((0, 0, 0), 0.02, 0.0036, GOLD_LIT, 'metal', 1.6, hand=1 if q > 0 else -1)

    def vee(q, y, dip):
        return y - dip * max(0, 1 - abs(q) / 0.75)

    for y, dip, r, span in ((0.12, 0.07, 0.011, 1.3), (0.092, 0.07, 0.005, 1.1), (-0.242, 0.045, 0.012, PI)):
        m.tube([w.at(FR + q, vee(q, y, dip), 0.024).translation for q in arc(33, -span, span)], r, GOLD_LIT, 'metal', 6)
    with m.at(w.at(FR, 0.05, 0.026)):
        m.plate([(-0.04, 0.02), (0, 0.045), (0.04, 0.02), (0, -0.035)], 0.01, GOLDEN, 'metal')
        m.gem(0.014, (0, 0.01, 0.007))
    C = Wall([(0.172, 0.405), (0.16, 0.432), (0.174, 0.466)], 0.86, 0.0)  # the high collar
    C.draw(m, '#15161e', 'gloss', 24, -(PI - 0.5), PI - 0.5)
    m.tube([C.at(a, 0.466, 0.0).translation for a in arc(25, -(PI - 0.5), PI - 0.5)], 0.0075, GOLD_LIT, 'metal', 6)
    narrow(m)
    for s in (-1, 1):  # the shoulder bridge from the collar to the pauldrons
        for z, r, col, cls in ((0.0, 0.034, black[1], 'gloss'), (-0.062, 0.009, GOLD_LIT, 'metal'), (0.062, 0.009, GOLD_LIT, 'metal')):
            m.tube([(s * 0.095, 0.405, z), (s * 0.15, 0.448, z), (s * 0.215, 0.455, z)], r, col, cls, 8, flat=0.35 if r > 0.02 else 1.0, up=(0, 1, 0))
    for s in (-1, 1):  # three lapping pauldron plates, scaled and rimmed in gold
        for k, (r, x, y, tilt) in enumerate(((0.09, 0.286, 0.318, 0.72), (0.1, 0.262, 0.366, 0.54), (0.11, 0.226, 0.414, 0.34))):
            with m.at((x * s, y, 0.02), (0, 0, -s * tilt), (1.05, 0.7, 1.02)):
                m.lathe(dome_prof(r, PI / 2, 1, 0, 5), black[1], 'gloss', 18)
                m.ring(r, 0.0085, GOLD_LIT, 'metal', seg=22, tseg=6)
                for phi, n in ((1.22, 18), (0.82, 13)) if k == 2 else ((1.22, 18),):
                    for j in range(n):
                        az = j * TAU / n
                        p = (r * math.sin(phi) * math.sin(az), r * math.cos(phi), r * math.sin(phi) * math.cos(az))
                        scale(m, surf_frame(Vector(p) * 1.03, p), 0.022, 0.044, black[j % 3], lit[j % 3])
                if k == 2:
                    m.ring(r * 0.42, 0.007, GOLD_LIT, 'metal', (0, r * 0.93, 0), seg=16, tseg=5)
                    with m.at(surf_frame((0, r * 0.6, -r * 0.82), (0, 0.6, -0.8))):
                        m.set_gem(0.02, (0, 0, 0.012), bezel=GOLD_LIT)
        for y in (-0.06, -0.15):  # side buckles
            m.tube([w.at(FR + s * q, y, 0.024).translation for q in arc(5, 1.2, 1.9)], 0.012, STRAP, 'soft', 6, flat=0.4)
            with m.at(w.at(FR + s * 1.3, y, 0.034)):
                m.box(0.028, 0.034, 0.008, GOLDEN, 'metal')
    w.band(m, -0.275, 0.012, '#fff', 'acc', 0.012, seg=32)
    return m


@item('redsurf_warskirt')
def _(i):
    m = legs_model(gem='#e0573a', acc='#c9a86a')
    m.part('waist', (0, 0.06, 0))
    red, pleat, ink, ochre = '#96302a', '#5e1a1a', '#2a1416', '#c48a50'
    gap = lambda v: 0.012 + 0.11 * v ** 1.4
    slit = FR + 0.42

    def skirt(u, v, lift=0.0):
        a = slit + gap(v) + (TAU - 2 * gap(v)) * u
        r = 0.248 + 0.076 * v + 0.012 * math.sin(a * 26) * (0.35 + v) + lift
        return (r * math.sin(a), -0.115 - 0.34 * v, 0.01 + r * 0.95 * math.cos(a))

    def cloth(u, v):
        if 0.74 <= v < 0.93:
            return ink
        a = slit + gap(v) + (TAU - 2 * gap(v)) * u
        return mix(pleat, red, 0.62 + 0.55 * math.sin(a * 26) - 0.12 * (int(u * 208) % 2))

    m.sheet(skirt, 156, 21, cloth)
    under = Wall([(0.29, -0.43), (0.25, -0.27), (0.236, -0.11)], 0.93, 0.01)  # the underskirt the slit shows
    under.draw(m, '#4a1c18', 'soft', 24)
    for k in range(40):  # woven diamonds along the hem band
        u = (k + 0.5) / 40
        c = Vector(skirt(u, 0.835, 0.004))
        du = Vector(skirt(u + 0.009, 0.835, 0.004)) - c
        m.add([c - du, c + Vector((0, 0.022, 0)), c + du, c - Vector((0, 0.022, 0))], [(0, 1, 2, 3)], ochre if k % 2 else red, 'soft')
    for v in (0.74, 0.93):
        m.tube([skirt(k / 80, v, 0.003) for k in range(81)], 0.0045, ochre, 'soft', 4)
    loose_hem(m, lambda u: skirt(u, 1), 240, (red, pleat, ink, '#b0483a'), 0.036)
    for u, du in ((0.0, 0.012), (1.0, -0.012)):  # the woven borders of the slit
        m.tube([skirt(u + du, k / 14, 0.005) for k in range(15)], 0.014, ink, 'soft', 6, flat=0.3, up=(0, 0, 1))
        for k in range(8):
            v = 0.08 + 0.115 * k
            c = Vector(skirt(u + du, v, 0.012))
            out = Vector((c.x, 0, c.z - 0.01)).normalized()
            with m.at(surf_frame(c, out)):
                m.plate([(-0.009, 0), (0, 0.014), (0.009, 0), (0, -0.014)], 0.004, ochre, 'soft')
    w = Wall([(0.258, -0.14), (0.252, -0.1), (0.24, -0.055)], 0.95, 0.01)  # the broad belt
    w.draw(m, '#4c2f1d', 'soft', 32)
    w.band(m, -0.138, 0.014, STRAP, 'soft', 0.01, seg=32).band(m, -0.058, 0.014, STRAP, 'soft', 0.008, seg=32)
    w.band(m, -0.1, 0.034, '#6a4028', 'soft', 0.012, seg=32)
    w.studs(m, -0.1, 18, 0.0095, GOLD, 'metal', FR + 0.75, FR + TAU - 0.4, 0.015)
    with m.at(w.at(FR, -0.098, 0.022)):
        m.tube([(x, y, 0) for x, y in ((-0.044, -0.034), (0.044, -0.034), (0.044, 0.034), (-0.044, 0.034))], 0.0095, '#c6ccd2', 'metal', 6, closed=True, up=(0, 0, 1))
        m.box(0.066, 0.009, 0.012, '#c6ccd2', 'metal', (0.008, 0, 0.008))
    tail = [w.at(FR - 0.26, -0.1, 0.028).translation]
    tail += [Vector(w.at(FR - 0.3, -0.12, 0.03).translation) + Vector((0, -0.055 * k, -0.012 * k)) for k in range(1, 5)]
    m.tube(tail, 0.024, '#6a4028', 'soft', 8, flat=0.28, up=(0, 0, 1))
    for p in tail[1:4]:
        m.ball(0.0055, '#1c100a', 'soft', (p.x, p.y, p.z - 0.009), seg=6, rings=4)
    with m.at((tail[-1].x, tail[-1].y - 0.012, tail[-1].z - 0.002), (-0.2, 0, 0)):
        m.plate([(-0.026, 0.022), (0.026, 0.022), (0.022, -0.012), (0, -0.04), (-0.022, -0.012)], 0.011, '#c6ccd2', 'metal')
        m.gem(0.009, (0, 0.002, -0.008), (0, PI, 0))
    w.band(m, -0.072, 0.005, '#fff', 'acc', 0.012, seg=32)
    m.part('thighR')  # a thong and a knee lacing, worn under the skirt
    T = Wall([(0.108, -0.24), (0.114, -0.16)], 1.02, 0.005)
    T.band(m, -0.2, 0.03, '#4c2f1d', 'soft', 0.008).band(m, -0.2, 0.008, ochre, 'soft', 0.012)
    m.part('shinR')
    S = Wall([(0.081, -0.08), (0.087, 0.06)], 1.15, 0.03)
    S.band(m, 0.035, 0.022, '#6a4028', 'soft', 0.002)
    return legs_done(m)


@item('guanin_breakers')
def _(i):
    m = Model(gem=TURQ, acc=GOLD)
    m.part('R')
    hand(m, WORN_SKIN, bare=True)
    w = Wall([(0.064, -0.298), (0.069, -0.24), (0.083, -0.16), (0.094, -0.09)], 1.0, 0.0, 0.012)

    def top(a):  # the plate runs to a point toward the elbow
        return -0.105 + 0.06 * max(0, math.cos(a - FR)) ** 5 + 0.03 * max(0, math.cos(a - PI / 2)) ** 5

    def shell_at(a, y, out=0.0):
        r = w.r(y) + out
        return Vector((0.012 + r * math.sin(a), y, r * math.cos(a)))

    def face(u, v):
        a = u * TAU
        y = -0.298 + (top(a) + 0.298) * v
        dent = noise.noise(Vector((math.sin(a) * 5, math.cos(a) * 5, y * 45)))
        return shell_at(a, y, 0.005 + 0.0034 * dent)

    m.sheet(face, 44, 20, lambda u, v: mix('#a87c2c', '#dcb054', 0.55 + 0.9 * noise.noise(Vector((math.sin(u * TAU) * 7, math.cos(u * TAU) * 7, v * 9)))), 'metal')
    m.sheet(lambda u, v: shell_at(u * TAU, -0.298 + (top(u * TAU) + 0.298) * v, -0.004), 24, 4, GOLD_DEEP, 'metal')
    m.tube([face(k / 48, 1) for k in range(48)], 0.0075, GOLD_LIT, 'metal', 6, closed=True, up=(0, 1, 0))
    for drop in (0.02, 0.034):  # engraved lines follow the point
        m.tube([shell_at(u * TAU, top(u * TAU) - drop, 0.0085) for u in (k / 48 for k in range(48))], 0.0028, GOLD_DEEP, 'metal', 4, closed=True, up=(0, 1, 0))
    for y in (-0.296, -0.272, -0.244):
        m.tube([shell_at(a, y, 0.008) for a in arc(33, 0, TAU)[:-1]], 0.0062 if y < -0.29 else 0.0036, GOLD_LIT if y < -0.29 else GOLD_DEEP, 'metal', 5, closed=True, up=(0, 1, 0))
    m.tube([shell_at(a, -0.258 + 0.0075 * math.sin(a * 14), 0.0085) for a in arc(97, 0, TAU)[:-1]], 0.0028, GOLD_DEEP, 'metal', 4, closed=True, up=(0, 1, 0))
    for q in (0.0, PI / 2):  # a wave curl engraved under each point
        a = FR - q
        for s in (-1, 1):
            f = surf_frame(shell_at(a + s * 0.24, top(a) - 0.075, 0.0085), (math.sin(a + s * 0.24), 0, math.cos(a + s * 0.24)))
            with m.at(f):
                m.spiral((0, 0, 0), 0.017, 0.0032, GOLD_DEEP, 'metal', 1.7, hand=s)
        with m.at(surf_frame(shell_at(a, top(a) - 0.047, 0.006), (math.sin(a), 0, math.cos(a)))):
            m.gem(0.0085, (0, 0, 0.003))
    for y in (-0.145, -0.228):  # leather straps buckle behind and to the side
        m.tube([shell_at(a, y, 0.008) for a in arc(20, -1.75, 1.75)], 0.0115, '#5a3320', 'soft', 6, flat=0.35, up=(0, 1, 0))
        for a in (-1.75, 1.75):
            p = shell_at(a, y, 0.015)
            with m.at(surf_frame(p, (math.sin(a), 0, math.cos(a)))):
                m.box(0.026, 0.032, 0.008, GOLDEN, 'metal')
                m.box(0.012, 0.016, 0.012, '#2e1c10', 'soft')
    w.band(m, -0.286, 0.005, '#fff', 'acc', 0.012, seg=24)
    return m.pair('R', 'L', 0.13)
