"""Offhands, amulets and rings.
Offhands: a disc or slab in XY with its outside toward +Z (the forged targe's space, so they share its mount).
Amulets: the space of the chest bone, front -Z, the cord round the neck and the pendant on the breastbone.
Rings: standing in XY with the stone at +Y, radius 0.07 (worn they are armlets, see gear-visual.ts)."""

GREY, CORAL_L = '#8d9499', '#ffb7a4'


# ---------- offhands ----------
class Shield:
    """A round shield body: prof = (radius, z), centre first."""

    def __init__(self, m, prof, col, cls='metal', seg=30, back='#4a3524'):
        self.m, self.p, self.R = m, prof, prof[-1][0]
        with m.at(r=(PI / 2, 0, 0)):
            m.lathe([(r, z) for r, z in prof][::-1], col, cls, seg)
            m.lathe([(0, prof[0][1] - 0.022), (self.R * 0.97, prof[-1][1] - 0.012)], back, 'soft', seg)
        m.box(0.03, self.R * 0.9, 0.02, back, 'soft', (0, 0, prof[0][1] - 0.05))  # the grip

    def z(self, r):
        for (r0, z0), (r1, z1) in zip(self.p, self.p[1:]):
            if r <= r1:
                return z0 + (z1 - z0) * (r - r0) / max(1e-6, r1 - r0)
        return self.p[-1][1]

    def rim(self, t, col, cls='metal', r=None, seg=30):
        r = self.R if r is None else r
        self.m.ring(r, t, col, cls, (0, 0, self.z(r)), 'z', seg, 6)
        return self

    def at(self, a, r, out=0.0, turn=True):
        """a from the top, clockwise; local +Y points outward along the radius, +Z off the face."""
        s = (self.z(min(self.R, r + 0.01)) - self.z(max(0, r - 0.01))) / 0.02
        d = Vector((math.sin(a), math.cos(a), s))
        n = Vector((-math.sin(a) * s, -math.cos(a) * s, 1))
        f = along((r * math.sin(a), r * math.cos(a), self.z(r) + out), d, n)
        return f if turn else M(f.translation)

    def round(self, n, r, out=0.0, a0=0.0):
        for k in range(n):
            with self.m.at(self.at(a0 + TAU * k / n, r, out)):
                yield k

    def studs(self, n, r, s, col=BRASS, cls='metal', a0=0.0):
        for _ in self.round(n, r, 0.002, a0):
            self.m.ball(s, col, cls, seg=6, rings=4)
        return self


def dome_shield(R, h, k=6):
    return [(R * math.sin(1.0 * i / k) / math.sin(1.0), h * (math.cos(1.0 * i / k) - math.cos(1.0)) / (1 - math.cos(1.0))) for i in range(k + 1)]


def by_r(*stops):
    """Colour rings of a face: (radius, colour) from the centre out."""

    def c(v):
        q = math.hypot(v[0], v[2])
        for r, col in stops:
            if q <= r + 1e-5:
                return col
        return stops[-1][1]

    return c


def leaf(m, p, d, L, w, col='#3f7a34', z=(0, 0, 1)):
    with m.at(along(p, d, z)):
        m.sheet(lambda u, v: ((u - 0.5) * 2 * w * math.sin(PI * min(1, v * 0.96 + 0.04)) ** 0.8, L * v, -0.35 * w * (1 - abs(u - 0.5) * 2) - 0.25 * L * v * v * 0.4), 4, 5, lambda u, v: mix(col, '#9cc65a', 0.55 * (1 - abs(u - 0.5) * 2)), 'soft')


@item('o_tideshield')
def _(i):
    m = Model(gem='#3fa9d8', acc=BRASS)
    s = Shield(m, dome_shield(0.3, 0.075), lambda v: mix('#e9f2ee', '#1f6f86', (math.hypot(v[0], v[2]) - 0.05) / 0.2), 'metal')
    s.rim(0.017, BRASS).rim(0.007, '#fff', 'acc', 0.235)
    for k in s.round(10, 0.185, 0.004):
        m.spiral((0, 0, 0), 0.032, 0.0065, PEARL, 'gloss', 1.5, (0, 0, 0.6))
    s.studs(20, 0.27, 0.009)
    m.shellfan(0.1, (0, 0.012, s.z(0) + 0.004), (0, 0, 0), '#f4ead6', '#e0a08c', 7, 0.35)
    with m.at((0, -0.045, s.z(0) + 0.028)):
        m.set_gem(0.022)
    return m


@item('off_shield_3')
def _(i):
    m = Model(gem='#e0a030', acc=GOLD)
    s = Shield(m, [(0, 0.075), (0.07, 0.07), (0.075, 0.055), (0.16, 0.043), (0.165, 0.036), (0.235, 0.018), (0.24, 0.012), (0.3, -0.012)], STEEL, 'metal', 32)
    s.rim(0.014, IRON).rim(0.006, '#fff', 'acc', 0.24)
    for k in s.round(12, 0.085, 0.004):  # etched sun rays
        m.plate([(-0.009, 0), (0.009, 0), (0, 0.075 if k % 2 else 0.055)], 0.005, GOLD, 'metal')
    s.studs(16, 0.27, 0.0095)
    m.ring(0.062, 0.008, GOLD, 'metal', (0, 0, 0.072), 'z', 20, 5)
    m.cone(0.036, 0.1, STEEL, 'metal', (0, 0, 0.07), (PI / 2, 0, 0), 8)
    for k in s.round(4, 0.2, 0.004, PI / 4):
        m.gem(0.014)
    return m


@item('off_shield_4')
def _(i):
    m = Model(gem='#e0573a', acc=GOLD, glow='#a8f07a')
    ring = lambda v: mix('#c99a62', '#8a5a34', 0.5 + 0.5 * math.sin(math.hypot(v[0], v[2]) * 150))
    prof = [(0.3 * k / 13, 0.03 - 0.02 * (k / 13) ** 2) for k in range(14)]
    s = Shield(m, prof, ring, 'soft', 28)
    rng = random.Random(4)
    for k in s.round(26, 0.3, -0.012):  # the bark
        m.box(0.082, 0.032 + rng.uniform(0, 0.012), 0.06 + rng.uniform(0, 0.02), mix('#5a4230', '#7d6a52', rng.random()), 'soft', rot=(0, 0, rng.uniform(-0.08, 0.08)))
    for a in (0.5, 0.5 + PI / 2):  # copper straps cross behind the heart
        with m.at(r=(0, 0, a)):
            m.box(0.55, 0.034, 0.012, COPPER, 'metal', (0, 0, 0.035))
            for x in (-0.24, -0.13, 0.13, 0.24):
                m.ball(0.01, GOLD, 'metal', (x, 0, 0.042), seg=6, rings=4)
    m.ring(0.075, 0.012, GOLD, 'metal', (0, 0, 0.045), 'z', 18, 6)
    m.ball(0.066, '#fff', 'glow', (0, 0, 0.04), (1, 1, 0.5), 10, 6)
    for k in range(6):  # roots hold the heart
        a = TAU * k / 6
        m.tube([(0.11 * math.sin(a), 0.11 * math.cos(a), 0.035), (0.06 * math.sin(a + 0.25), 0.06 * math.cos(a + 0.25), 0.07), (0.015 * math.sin(a + 0.6), 0.015 * math.cos(a + 0.6), 0.078)], [0.012, 0.009, 0.004], '#6b4a2e', 'soft', 5)
    for a, L in ((0.35, 0.13), (0.62, 0.16), (0.9, 0.12), (-2.6, 0.12), (-2.3, 0.14)):
        leaf(m, (0.27 * math.sin(a), 0.27 * math.cos(a), 0.03), (math.sin(a), math.cos(a), 0.25), L, 0.034)
    return m


@item('off_shield_5')
def _(i):
    m = Model(gem='#ffd24c', acc=GOLD, gem_glow=0.9)
    s = Shield(m, dome_shield(0.25, 0.06, 7), by_r((0.1, GOLD), (0.15, '#e2b04a'), (0.19, '#2fb58c'), (0.23, '#1f8f74'), (0.3, GOLD)), 'metal', 32)
    for k in range(16):  # the sun's rays
        a = TAU * k / 16
        with m.at(along((0.245 * math.sin(a), 0.245 * math.cos(a), 0.0), (math.sin(a), math.cos(a), 0))):
            m.plate([(-0.03, 0), (0.03, 0), (0.0, 0.085 if k % 2 == 0 else 0.055)], 0.016, GOLD, 'metal')
    s.rim(0.012, '#c08a2c').rim(0.007, '#fff', 'acc', 0.19).rim(0.007, '#fff', 'acc', 0.12)
    s.studs(12, 0.215, 0.011, '#c8402f', 'gloss')
    m.face(0.15, 0.17, 0.07, GOLD, 'gem', (0, 0, s.z(0) + 0.005), cls='metal', teeth=PEARL)
    for k in range(9):
        a = PI + (k - 4) * 0.2
        m.feather((0.24 * math.sin(a), 0.24 * math.cos(a), -0.02), (math.sin(a) * 0.7, math.cos(a), 0), 0.21 - 0.012 * abs(k - 4), 0.024, ('#c8402f', PEARL, '#1f8f74')[k % 3], GOLD, curl=0.05)
    return m


@item('ironclad_bulwark')
def _(i):
    m = Model(gem='#e0a030', acc=BRASS)
    out = [(-0.2, 0.3), (0.0, 0.335), (0.2, 0.3), (0.215, 0.05), (0.17, -0.2), (0, -0.36), (-0.17, -0.2), (-0.215, 0.05)]
    m.plate(out, 0.04, IRON, 'metal', dome=0.03)
    m.plate([(x * 0.98, y * 0.98) for x, y in out], 0.02, '#3a2a1e', 'soft', (0, 0, -0.03))
    edge = [(x, y, 0.004) for x, y in out]
    m.tube(edge, 0.014, STEEL, 'metal', 6, closed=True)
    m.box(0.06, 0.62, 0.03, '#79828d', 'metal', (0, -0.012, 0.035))
    m.box(0.4, 0.06, 0.03, '#79828d', 'metal', (0, 0.09, 0.035))
    m.box(0.38, 0.045, 0.02, '#79828d', 'metal', (0, -0.1, 0.026))
    for x in (-0.17, -0.1, 0.1, 0.17):
        m.ball(0.013, BRASS, 'metal', (x, 0.09, 0.052), seg=6, rings=4)
        m.ball(0.011, BRASS, 'metal', (x, -0.1, 0.037), seg=6, rings=4)
    for y in (0.27, 0.2, -0.17, -0.25):
        m.ball(0.013, BRASS, 'metal', (0, y, 0.052), seg=6, rings=4)
    with m.at((0, 0.09, 0.045), (PI / 2, 0, 0)):
        m.lathe([(0.075, 0), (0.07, 0.02), (0.045, 0.045), (0, 0.055)][::-1], STEEL, 'metal', 14)
    m.ring(0.075, 0.009, '#fff', 'acc', (0, 0.09, 0.048), 'z', 16, 5)
    m.gem(0.022, (0, 0.09, 0.1))
    for x, y in ((-0.15, 0.22), (0.15, 0.22), (-0.13, -0.17), (0.13, -0.17)):
        m.cone(0.02, 0.055, STEEL, 'metal', (x, y, 0.022), (PI / 2, 0, 0), 6)
    return m


@item('thornback_aegis')
def _(i):
    m = Model(gem='#e0a030', acc='#c9a86a', glow='#b8f06a')
    s = Shield(m, dome_shield(0.29, 0.09), lambda v: mix('#6f8a3c', '#33462a', math.hypot(v[0], v[2]) / 0.3), 'gloss', 24)
    s.rim(0.017, '#4a3524', 'soft')
    for n, r, L in ((14, 0.265, 0.085), (9, 0.18, 0.1), (5, 0.09, 0.11)):  # thorns lean outward in three rings
        for k in range(n):
            a = TAU * (k + (0.5 if n == 9 else 0)) / n
            p = s.at(a, r).translation
            with m.at(along(p, (math.sin(a) * (0.5 + r * 2), math.cos(a) * (0.5 + r * 2), 0.8))):
                m.cone(0.021, L, lambda v, L=L: mix('#6b4a2e', '#f1e6cf', v[1] / L), 'soft', seg=6)
                m.ring(0.02, 0.006, '#2a3a1e', 'gloss', seg=8, tseg=4)
    m.ring(0.045, 0.009, '#fff', 'acc', (0, 0, s.z(0.045)), 'z', 14, 5)
    m.gem(0.038, (0, 0, s.z(0)), s=(1, 1, 1.3))
    for a in (0.8, 2.9, 5.0):  # vines over the face
        m.tube([s.at(a + t * 1.3, 0.12 + 0.17 * t, 0.006).translation for t in arc(8, 0, 1)], 0.007, '#8a9c4a', 'soft', 5)
    return m


@item('bulwark_cemi')
def _(i):
    m = Model(gem='#ffb24c', acc=GOLD, glow='#ffb85a', glow_power=1.6)
    out = [(-0.23, 0.2), (-0.12, 0.3), (0.12, 0.3), (0.23, 0.2), (0.235, -0.12), (0.12, -0.3), (-0.12, -0.3), (-0.235, -0.12)]
    m.plate(out, 0.07, '#8f8577', 'soft', dome=0.015)
    m.tube([(x * 1.01, y * 1.01, 0) for x, y in out], 0.018, GOLD, 'metal', 6, closed=True)
    m.face(0.3, 0.33, 0.13, '#a89c8a', 'glow', (0, 0.04, 0.045), teeth='#e9dfc8')
    for pts in ([(-0.02, 0.3), (0.02, 0.24), (-0.01, 0.2), (0.03, 0.17)], [(0.23, -0.05), (0.18, -0.08), (0.16, -0.14), (0.1, -0.17), (0.08, -0.24)], [(-0.23, -0.02), (-0.19, -0.05), (-0.17, -0.12), (-0.18, -0.18)]):  # the cracks still burn
        m.tube([(x, y, 0.052) for x, y in pts], [0.008, 0.009, 0.007, 0.006, 0.003][: len(pts)], '#fff', 'glow', 5)
    for x in (-1, 1):
        m.spiral((x * 0.17, 0.2, 0.045), 0.032, 0.007, '#5d554a', 'soft', 1.8, hand=x)
        m.spiral((x * 0.1, -0.21, 0.045), 0.032, 0.007, '#5d554a', 'soft', 1.8, hand=-x)
        m.tube([(x * 0.23, 0.14, 0.0), (x * 0.25, 0.03, 0.01), (x * 0.235, -0.08, 0)], 0.016, '#7a2f22', 'soft', 6)
    with m.at((0, -0.22, 0.05)):
        m.set_gem(0.024, bezel=GOLD)
    return m


@item('u2_firstbatey')
def _(i):
    m = Model(gem='#4fd8b4', acc='#c9a86a', glow='#6ff0c8', glow_power=1.2)
    out = [(-0.2, 0.31), (-0.05, 0.345), (0.13, 0.32), (0.215, 0.25), (0.2, -0.05), (0.22, -0.24), (0.1, -0.33), (-0.12, -0.31), (-0.22, -0.22), (-0.2, 0.06)]
    m.plate(out, 0.085, '#9c9484', 'soft', bevel=0.22)
    front = 0.044
    # the petroglyph: a rayed sun face over the plaza's rings, cut and lit
    m.ring(0.085, 0.009, '#fff', 'glow', (0, 0.13, front), 'z', 18, 5)
    for k in range(9):
        a = TAU * k / 9
        m.tube([(0.1 * math.sin(a), 0.13 + 0.1 * math.cos(a), front), (0.135 * math.sin(a), 0.13 + 0.135 * math.cos(a), front)], [0.008, 0.003], '#fff', 'glow', 4)
    for x in (-1, 1):
        m.ring(0.018, 0.006, '#fff', 'glow', (x * 0.032, 0.145, front), 'z', 8, 4)
        m.spiral((x * 0.11, -0.2, front), 0.05, 0.009, '#5f584c', 'soft', 2.0, hand=x)
    m.tube([(-0.035, 0.095, front), (0, 0.085, front), (0.035, 0.095, front)], 0.006, '#fff', 'glow', 4)
    for y in (-0.055, -0.085):  # rope lashing
        m.tube([(-0.225, y, 0), (-0.21, y, 0.05), (0.0, y - 0.006, 0.054), (0.21, y, 0.05), (0.225, y, 0), (0.2, y, -0.05), (-0.2, y, -0.05)], 0.013, '#c9b083', 'soft', 6, closed=True)
    with m.at((0, -0.07, 0.066)):
        m.set_gem(0.028, bezel='#c9a86a')
    rng = random.Random(3)
    for k in range(22):  # moss in the corners
        x, y = rng.choice(((-0.17, 0.29), (0.17, 0.26), (-0.18, -0.24), (0.18, -0.25), (0.02, 0.33)))
        m.ball(rng.uniform(0.014, 0.026), mix('#4f7a34', '#8fae4e', rng.random()), 'soft', (x + rng.uniform(-0.045, 0.045), y + rng.uniform(-0.02, 0.02), rng.uniform(-0.02, 0.04)), (1, 1, 0.6), 6, 4)
    return m


def buckler(m, col, rim, cls='soft', R=0.2, h=0.045, rcls='soft', t=0.013, seg=24):
    s = Shield(m, dome_shield(R, h), col, cls, seg)
    s.rim(t, rim, rcls)
    return s


def boss(m, s, r, h, col, cls='metal', seg=12):
    with m.at((0, 0, s.z(r) - 0.004), (PI / 2, 0, 0)):
        m.lathe([(r * 1.35, 0), (r * 1.3, 0.008), (r, 0.01), (r * 0.8, h * 0.7), (r * 0.35, h * 0.97), (0, h)][::-1], col, cls, seg)
    return s.z(r) - 0.004 + h


@item('o_buckler', 'off_buckler_2', 'off_buckler_3', 'off_buckler_4', 'off_buckler_5', 'waspsting_buckler')
def _(i):
    if i == 'o_buckler':
        m = Model(gem='#2fb5a3', acc='#c08a3c')
        s = buckler(m, '#a0703f', '#5e3d24')
        for k in s.round(8, 0.06, 0.003):  # wedges of stitched hide
            m.tube([(0, 0, 0), (0, 0.125, 0)], 0.005, '#4a2f1b', 'soft', 4)
        s.studs(16, 0.172, 0.009, COPPER)
        z = boss(m, s, 0.045, 0.04, COPPER)
        m.gem(0.014, (0, 0, z))
        return m
    if i == 'off_buckler_2':
        m = Model(gem='#3fa9d8', acc='#c08a3c')
        s = buckler(m, lambda v: mix('#a97e52', '#6f4c2e', math.hypot(v[0], v[2]) / 0.2), '#3f2616')
        for n, r, L in ((30, 0.185, 0.06), (24, 0.15, 0.055), (17, 0.112, 0.05)):  # hutia fur lies outward
            for k in s.round(n, r, 0.002, 0.1 * r * 50):
                m.tube([(0, -0.01, 0), (0, L * 0.55, 0.012), (0, L, 0.004)], [0.013, 0.011, 0.001], ('#8a6238', '#a97e52', '#6f4c2e')[(k * 7) % 3], 'soft', 4, flat=0.5)
        s.rim(0.008, '#3f2616', 'soft', 0.1)
        z = boss(m, s, 0.05, 0.035, BRASS)
        m.gem(0.018, (0, 0, z - 0.002))
        for x in (-1, 1):
            m.feather((x * 0.06, -0.17, 0.0), (x * 0.25, -1, 0), 0.13, 0.018, '#e9dfc8', '#7c4728', curl=0)
        return m
    if i == 'off_buckler_3':
        m = Model(gem='#e0a030', acc='#c8402f')
        s = buckler(m, '#a98c4e', '#6e5a2c', h=0.05)
        for j in range(7):  # coils of reed, bound by darker strands
            r = 0.036 + j * 0.0235
            m.ring(r, 0.0135, ('#d3b56a', '#b9984c', '#1c8a78')[2 if j == 4 else j % 2], 'soft', (0, 0, s.z(r)), 'z', 26, 5)
        for j in range(6):
            r = 0.048 + j * 0.0235
            for k in s.round(8 + 3 * j, r, 0.009, j * 0.21):
                m.box(0.006, 0.02, 0.008, '#c8402f' if j == 3 else '#7a5f2c', 'soft')
        z = boss(m, s, 0.026, 0.034, '#7c4728', 'gloss')
        m.gem(0.016, (0, 0, z))
        for k in range(7):  # loose reed ends hang below
            x = (k - 3) * 0.022
            m.tube([(x, -0.18, 0), (x * 1.15, -0.225, 0.004), (x * 1.3, -0.27 + 0.006 * abs(k - 3), 0)], [0.0065, 0.0075, 0.0015], ('#d3b56a', '#b9984c')[k % 2], 'soft', 5)
        return m
    if i == 'off_buckler_4':
        m = Model(gem='#e0573a', acc=GOLD)
        s = buckler(m, '#3c2c1c', '#c9b27a', 'gloss', h=0.075, t=0.012)

        def scute(r, a, R, col):
            f = s.at(a, r, 0.004)
            with m.at(f):
                hexa = [(R * math.sin(TAU * q / 6 + 0.52), R * math.cos(TAU * q / 6 + 0.52)) for q in range(6)]
                m.plate(hexa, 0.014, col, 'gloss', dome=0.006)
                m.plate([(x * 0.55, y * 0.55) for x, y in hexa], 0.005, mix(col, '#e8c878', 0.4), 'gloss', (0, 0, 0.0115))

        scute(0.001, 0, 0.05, '#8a6a34')
        for k in range(6):
            scute(0.087, TAU * k / 6, 0.047, ('#7a5a2c', '#94703a')[k % 2])
        for k in range(12):
            scute(0.158, TAU * (k + 0.5) / 12, 0.036, ('#6a5a30', '#8a7440')[k % 2])
        s.studs(12, 0.195, 0.009, PEARL, 'gloss')
        with m.at((0, 0, s.z(0) + 0.022)):
            m.set_gem(0.02)
        return m
    if i == 'off_buckler_5':
        m = Model(gem='#ffd24c', acc='#cfe2f0', glow='#8fd8ff', glow_power=2)
        s = buckler(m, lambda v: mix('#6d8493', '#1f2a36', math.hypot(v[0], v[2]) / 0.19), '#9fb2c2', 'gloss', h=0.055, rcls='metal')
        for k in s.round(6, 0.05, 0.005):  # lightning runs out from the boss
            m.tube([(0, 0, 0), (0.014, 0.045, 0), (-0.012, 0.062, 0), (0.008, 0.125, 0)], [0.008, 0.006, 0.006, 0.002], '#fff', 'glow', 4)
        for k in s.round(12, 0.195, 0.0):
            m.cone(0.012, 0.05 if k % 2 == 0 else 0.03, '#e3ebe8', 'gloss', seg=5)
        s.studs(18, 0.165, 0.007, '#cfe2f0')
        z = boss(m, s, 0.045, 0.05, '#cfe2f0')
        m.spiral((0, 0, z - 0.012), 0.03, 0.006, '#1f2a36', 'soft', 1.7)
        m.gem(0.015, (0, 0, z))
        return m
    m = Model(gem='#ff9a2c', acc=GOLD, glow='#ffd23a')
    s = buckler(m, lambda v: ('#1c1712', '#eeb62c')[int(math.hypot(v[0], v[2]) / 0.2 * 5.99) % 2], '#1c1712', 'gloss', h=0.07, rcls='gloss')
    for r in (0.066, 0.133):
        s.rim(0.006, GOLD, 'metal', r)
    for x in (-1, 1):  # folded wings
        for q, L in ((0.9, 0.2), (1.35, 0.15)):
            with m.at(along((x * 0.13, 0.12, -0.012), (x * math.sin(q), math.cos(q), 0.0))):
                m.plate([(0.004, 0), (0.04, L * 0.45), (0.03, L * 0.9), (0, L), (-0.03, L * 0.8), (-0.022, L * 0.35)], 0.006, '#dfe9e4', 'gloss')
                m.tube([(0, 0, 0.004), (0, L * 0.9, 0.004)], [0.005, 0.002], '#6b5a34', 'soft', 4)
    z = boss(m, s, 0.05, 0.045, '#1c1712', 'gloss')
    m.tube([(0, 0, z - 0.02), (0, -0.004, z + 0.05), (0, -0.014, z + 0.1), (0, -0.034, z + 0.15)], [0.026, 0.019, 0.01, 0.0008], lambda v: mix('#eeb62c', '#1c1712', (v[2] - z) / 0.08), 'gloss', 7)
    for x in (-1, 1):
        m.gem(0.02, (x * 0.038, 0.04, s.z(0.05) + 0.022), (-0.5, x * 0.5, 0), s=(0.8, 1.3, 1))
        m.tube([(x * 0.02, 0.06, s.z(0.06) + 0.01), (x * 0.05, 0.12, 0.09), (x * 0.09, 0.15, 0.1)], [0.006, 0.005, 0.003], '#1c1712', 'soft', 5)
    s.studs(8, 0.178, 0.009, GOLD, a0=0.2)
    return m


@item('o_coralguard', 'off_totem_1', 'off_totem_3', 'off_totem_4', 'off_totem_5', 'whispering_zemi')
def _(i):
    if i == 'o_coralguard':
        m = Model(gem='#3fa9d8', acc=GOLD)
        rng = random.Random(9)
        m.shellfan(0.2, (0, 0.03, 0.0), (0, 0, 0), '#f4e3cf', '#e58f7c', 9, 0.3)
        m.ball(0.17, '#c9a777', 'soft', (0, 0.02, -0.01), (1, 1.05, 0.22), 14, 6)
        for a, L in ((-1.25, 0.12), (-0.75, 0.14), (-0.28, 0.16), (0.28, 0.16), (0.75, 0.14), (1.25, 0.12)):
            coral_branch(m, (0.15 * math.sin(a), 0.03 + 0.15 * math.cos(a), -0.01), Vector((math.sin(a), math.cos(a), 0)), L * 0.62, 0.015, CORAL, 2, rng)
        for x in (-1, 1):
            coral_branch(m, (x * 0.05, -0.1, 0.0), Vector((x * 0.8, -0.6, 0.1)), 0.08, 0.014, '#d2503f', 2, rng)
        m.lathe([(0.03, -0.3), (0.036, -0.27), (0.028, -0.2), (0.04, -0.09), (0.05, -0.05)], '#7c4728', 'soft', 10)
        m.wrap(-0.24, -0.13, 0.031, COTTON, 0.006)
        m.ring(0.045, 0.008, '#fff', 'acc', (0, -0.075, 0), 'y', 12, 5)
        with m.at((0, -0.045, 0.06)):
            m.set_gem(0.024)
        m.beads([(0.1 * math.sin(a), -0.02 - 0.05 * math.cos(a), 0.058) for a in arc(9, -1.4, 1.4)], 0.009, [PEARL, '#2f8f86'])
        return m
    if i == 'off_totem_1':
        m = Model(gem='#2fb5a3', acc='#c08a3c')
        clay = lambda v: mix('#8f4a2c', '#c9764a', 0.5 + v[1] * 1.6)
        m.lathe([(0, -0.23), (0.075, -0.23), (0.09, -0.19), (0.075, -0.13), (0.1, -0.04), (0.112, 0.05), (0.1, 0.13), (0.075, 0.17), (0.085, 0.2), (0.075, 0.21), (0.06, 0.18), (0, 0.16)], clay, 'soft', 18, 0.8)
        m.face(0.17, 0.17, 0.06, '#c9764a', 'gem', (0, 0.055, 0.07), mouth='#3a1c12')
        for x in (-1, 1):  # little arms on the belly, ear lugs
            m.tube([(x * 0.1, -0.03, 0.02), (x * 0.115, -0.08, 0.05), (x * 0.06, -0.1, 0.085), (x * 0.02, -0.09, 0.09)], [0.018, 0.016, 0.014, 0.011], '#b5653e', 'soft', 6)
            m.ring(0.024, 0.009, '#b5653e', 'soft', (x * 0.12, 0.07, 0), 'z', 10, 5)
        for y in (-0.16, -0.185):
            m.ring(0.083, 0.005, '#f0dcc0', 'soft', (0, y, 0), 'y', 18, 4, 0.8)
        for k in range(8):
            a = TAU * k / 8
            m.ball(0.008, '#f0dcc0', 'soft', (0.08 * math.sin(a), 0.2, 0.064 * math.cos(a)), seg=6, rings=4)
        return m
    if i == 'off_totem_3':
        m = Model(gem='#e0a030', acc='#c8402f')
        for k, (y, w, c) in enumerate(((-0.15, 0.17, '#8a5a34'), (0.0, 0.16, '#a06c3e'), (0.145, 0.15, '#8a5a34'))):  # three elders, one over the other
            m.face(w, 0.155, 0.15, c, 'gem' if k == 1 else '#1d1512', (0, y, 0), teeth=BONE if k != 1 else None)
            m.ring(w * 0.46, 0.009, ('#c8402f', '#1c8a78', '#efe4ca')[k], 'soft', (0, y - 0.072, 0), 'y', 16, 4, 0.92)
        m.lathe([(0, -0.27), (0.085, -0.27), (0.09, -0.25), (0.07, -0.22)], '#5e3d24', 'soft', 14)
        for x in (-1, 1):
            m.plate([(0, 0), (x * 0.09, 0.05), (x * 0.1, 0.09), (x * 0.05, 0.075), (x * 0.075, 0.12), (0, 0.06)], 0.02, '#7c4728', 'soft', (x * 0.055, 0.02, -0.01))
        plumes(m, (0, 0.215, -0.01), 5, 0.15, 0.022, ('#1c8a78', '#efe4ca', '#c8402f'), ('#efe4ca', '#c8402f', '#e0a83c'), 1.3, down=False)
        m.ring(0.045, 0.01, '#fff', 'acc', (0, 0.213, 0), 'y', 12, 5)
        return m
    if i == 'off_totem_4':
        m = Model(gem='#ffc94a', acc=GOLD, gem_glow=1.0)
        m.box(0.17, 0.42, 0.11, WOOD['ebony'], 'soft', bevel=0.3)
        m.face(0.24, 0.27, 0.13, '#46301f', '#1d1512', (0, 0.05, 0.035), teeth=GOLD)
        for x in (-1, 1):  # the guanin eyes
            with m.at((x * 0.053, 0.066, 0.102)):
                m.ring(0.036, 0.008, GOLD, 'metal', axis='z', seg=14, tseg=5)
                m.plate(oval(0.033, 0.033, 12), 0.01, GOLD, 'metal', dome=0.006)
                m.gem(0.017, (0, 0, 0.01))
            m.ring(0.03, 0.007, GOLD, 'metal', (x * 0.13, 0.0, 0.02), 'x', 12, 5)
        for y in (-0.12, -0.19):
            m.box(0.19, 0.022, 0.13, GOLD, 'metal', (0, y, 0))
        for k in range(5):
            m.plate([(-0.013, 0.02), (0.013, 0.02), (0, -0.03)], 0.008, '#c8402f' if k % 2 else GOLD, 'soft' if k % 2 else 'metal', ((k - 2) * 0.033, -0.153, 0.06))
        m.box(0.2, 0.03, 0.14, '#fff', 'acc', (0, 0.215, 0))
        for k in range(5):
            x = (k - 2) * 0.042
            m.plate([(-0.018, 0), (0.018, 0), (0.0, 0.085 - 0.014 * abs(k - 2))], 0.016, GOLD, 'metal', (x, 0.23, 0), (0, 0, -x * 3))
        return m
    if i == 'off_totem_5':
        m = Model(gem='#ffd24c', acc=GOLD, glow='#7ff0d8', glow_power=1.8)
        m.lathe([(0, -0.27), (0.095, -0.27), (0.1, -0.245), (0.06, -0.21), (0.05, -0.1), (0.055, 0)], '#5a3a26', 'soft', 14)
        for k in range(3):
            m.spiral((0, -0.225 + 0.05 * k + 0.02, 0.056), 0.02, 0.005, '#fff', 'glow', 1.6)
        # the ancestor's skull, crowned
        m.ball(0.1, BONE, 'soft', (0, 0.075, 0), (1, 1.05, 1.0), 14, 9)
        m.box(0.105, 0.06, 0.09, BONE, 'soft', (0, -0.03, 0.035), bevel=0.3)
        for x in (-1, 1):
            m.ball(0.031, '#1d1512', 'soft', (x * 0.04, 0.062, 0.082), (1, 1, 0.5), 8, 5)
            m.ball(0.015, '#fff', 'glow', (x * 0.04, 0.062, 0.096), seg=6, rings=4)
            m.box(0.06, 0.016, 0.03, '#d3c6a8', 'soft', (x * 0.042, 0.102, 0.088), (0, 0, x * 0.25))
            m.ring(0.028, 0.007, GOLD, 'metal', (x * 0.107, 0.02, 0.01), 'x', 12, 5)
        m.plate([(-0.012, 0), (0.012, 0), (0, 0.032)], 0.012, '#1d1512', 'soft', (0, 0.012, 0.094))
        for k in range(6):
            m.box(0.013, 0.024, 0.012, '#fbf3e0', 'gloss', ((k - 2.5) * 0.0155, -0.022, 0.081))
        m.ring(0.099, 0.013, GOLD, 'metal', (0, 0.128, 0), 'y', 20, 6)
        with m.at((0, 0.132, 0.105)):
            m.set_gem(0.02)
        for k in range(7):
            a = (k - 3) * 0.33
            m.feather((0.08 * math.sin(a), 0.13 + 0.03 * math.cos(a), -0.02), (math.sin(a), math.cos(a), 0), 0.2 - 0.014 * abs(k - 3), 0.026, ('#1f8f74', '#c8402f', PEARL)[k % 3], GOLD, curl=0.05)
        m.beads([(0.075 * math.sin(a), -0.075 - 0.02 * math.cos(a), 0.07 * math.cos(a)) for a in arc(11, -1.8, 1.8)], 0.011, ['#2f8f86', PEARL, CORAL])
        return m
    m = Model(gem='#b69cff', acc='#c9b8ff', glow='#b8a4ff', glow_power=1.8)  # a three-pointed stone that whispers
    st = lambda v: mix('#5a5566', '#a49cb0', 0.45 + v[1] * 2)
    m.tube([(0, -0.09, 0), (0, 0.0, 0), (0, 0.09, 0.0), (0, 0.17, -0.004), (0.004, 0.235, -0.01)], [0.12, 0.128, 0.1, 0.055, 0.012], st, 'soft', 14, flat=0.62)
    for x in (-1, 1):
        m.tube([(x * 0.05, -0.08, 0), (x * 0.13, -0.1, 0), (x * 0.19, -0.095, 0), (x * 0.235, -0.07, 0)], [0.075, 0.062, 0.04, 0.01], '#7a7488', 'soft', 10, flat=0.85)
        m.spiral((x * 0.13, -0.095, 0.052), 0.03, 0.006, '#fff', 'glow', 1.8, hand=x)
        m.ring(0.03, 0.008, '#453f52', 'soft', (x * 0.043, 0.035, 0.076), 'z', 12, 5)
        m.gem(0.022, (x * 0.043, 0.035, 0.074))
        m.box(0.07, 0.016, 0.03, '#453f52', 'soft', (x * 0.043, 0.08, 0.07), (0, 0, -x * 0.3))
    m.ring(0.03, 0.01, '#453f52', 'soft', (0, -0.045, 0.082), 'z', 12, 5)  # the open mouth
    m.ball(0.026, '#fff', 'glow', (0, -0.045, 0.076), (1, 1, 0.4), 8, 5)
    for k in range(3):  # breath
        m.tube([(0.03 * math.sin(t * 3) + (k - 1) * 0.025, -0.045 + (k - 1) * 0.02 + 0.01 * math.sin(t * 5 + k), 0.09 + 0.11 * t) for t in arc(6, 0, 1)], lambda t: 0.005 * (1 - 0.9 * t), '#fff', 'glow', 4)
    m.lathe([(0, -0.19), (0.12, -0.19), (0.125, -0.17), (0.09, -0.145), (0, -0.14)], WOOD['ebony'], 'soft', 16, 0.7)
    m.ring(0.112, 0.008, '#fff', 'acc', (0, -0.158, 0), 'y', 18, 5, 0.7)
    for x in (-1, 0, 1):
        m.feather((x * 0.03, 0.17, -0.02), (x * 0.5, 1, 0), 0.13, 0.018, '#5d3c8e', '#e6defa', curl=0)
    return m


# ---------- amulets ----------
def necklace(m, col='#5e3d24', cls='soft', r=0.0042, beads=None, bail=GOLD):
    """The cord: over the collar, round the neck and down to the bail; beads = (radius, colours[, class])."""
    half_ = [(0, 0.128, -0.236), (0.028, 0.158, -0.216), (0.062, 0.205, -0.172), (0.094, 0.25, -0.12), (0.116, 0.264, -0.04), (0.1, 0.264, 0.05), (0.05, 0.262, 0.1)]
    m.tube([(-x, y, z) for x, y, z in half_[4:0:-1]] + half_[:5], r, col, cls, 5)
    m.part('back').tube(half_[4:] + [(0, 0.262, 0.112)] + [(-x, y, z) for x, y, z in half_[:3:-1]], r, col, cls, 5)  # behind the neck: worn only
    m.part('body')
    if beads:
        P = [Vector(p) for p in half_]
        line = [P[j].lerp(P[j + 1], t) for j in range(4) for t in (0.2, 0.7)]
        br, cols = beads[:2]
        for x in (-1, 1):
            for k, p in enumerate(line):
                m.ball(br * (1 if k % 2 == 0 else 0.75), cols[k % len(cols)], beads[2] if len(beads) > 2 else 'gloss', (x * p.x, p.y, p.z), seg=6, rings=4)
    m.ring(0.011, 0.0035, bail, 'metal', (0, 0.123, -0.238), 'z', 10, 4)
    m.ball(0.007, '#fff', 'acc', (0, 0.138, -0.238), seg=6, rings=4)
    return m.at((0, 0.056, -0.238), (0, PI, 0))  # the pendant: local +Z to the viewer, its top at y = 0.056


def fang(m, p, L, r, col=PEARL, rot=0.0, bend=0.25, cap=GOLD):
    with m.at(p, (0, 0, PI + rot)):
        m.cone(r, L, lambda v: mix('#cdb98e', col, v[1] / L * 1.6), 'gloss', seg=8, bend=bend)
        m.lathe([(r * 1.12, -r * 0.5), (r * 1.18, r * 0.2), (r * 1.08, r * 0.9)], cap, 'metal', 10)
        m.ball(r * 1.1, cap, 'metal', (0, -r * 0.4, 0), (1, 0.6, 1), 8, 4)


def rays(m, n, r0, L, w, col=GOLD, cls='metal', th=0.007, alt=0.65):
    for k in range(n):
        a = TAU * k / n
        with m.at(along((r0 * math.sin(a), r0 * math.cos(a), 0), (math.sin(a), math.cos(a), 0))):
            m.plate([(-w, 0), (w, 0), (0, L if k % 2 == 0 else L * alt)], th, col, cls)


@item('a_shell', 'a_tooth', 'a_feather', 'a_guanin_disc', 'a_jaguar_fang', 'a_cemi', 'a_sunstone', 'a_storm_eye', 'a_ancestor')
def _(i):
    if i == 'a_shell':
        m = Model(gem='#2fb5a3', acc='#c08a3c')
        with necklace(m, '#8a5a34', beads=(0.007, (PEARL, '#2f8f86'))):
            m.shellfan(0.068, (0, 0.008, 0), (0, 0, 0), '#f4e6d2', '#de947f', 8, 0.35)
            m.ring(0.012, 0.004, BRASS, 'metal', (0, 0.056, 0.006), 'z', 10, 4)
            m.gem(0.009, (0, -0.024, 0.026))
        return m
    if i == 'a_tooth':
        m = Model(gem='#3fa9d8', acc='#c08a3c')
        with necklace(m, '#3f2616', beads=(0.0075, ('#c8402f', BONE))):
            for x, L, r in ((0, 0.1, 0.018), (-1, 0.066, 0.013), (1, 0.066, 0.013)):
                fang(m, (x * 0.036, 0.046 - abs(x) * 0.002, 0), L, r, '#fbf4e2', x * 0.22, 0.2, '#7c4728' if x else COPPER)
            m.tube([(-0.05, 0.05, 0.004), (0, 0.058, 0.012), (0.05, 0.05, 0.004)], 0.006, '#c8402f', 'soft', 5)
        return m
    if i == 'a_feather':
        m = Model(gem='#2fb5a3', acc=BRASS)
        with necklace(m, '#e6dabd', beads=(0.0065, ('#c8402f', '#e0a83c', '#1c8a78'))):
            m.feather((0, 0.05, 0), (0, -1, 0), 0.13, 0.021, '#1f8f86', '#e0a83c', curl=0.03, band=PEARL)
            for x in (-1, 1):
                m.feather((x * 0.012, 0.048, -0.004), (x * 0.42, -1, 0), 0.1, 0.016, '#c8402f', PEARL, curl=0.03)
            m.lathe([(0.006, 0.066), (0.015, 0.058), (0.017, 0.044), (0.01, 0.034)], BRASS, 'metal', 10)
            m.gem(0.009, (0, 0.05, 0.016))
        return m
    if i == 'a_guanin_disc':
        m = Model(gem='#3fa9d8', acc=GOLD)
        with necklace(m, GOLD, 'metal', 0.0045, (0.0065, (GOLD, '#2f8f86'))):
            m.plate(oval(0.056, 0.056, 24), 0.012, GOLD, 'metal', dome=0.006)
            m.ring(0.054, 0.0055, '#c08a2c', 'metal', axis='z', seg=24, tseg=5)
            m.ring(0.037, 0.0028, '#a8741e', 'metal', (0, 0, 0.0085), 'z', 20, 4)
            for k in range(8):
                a = TAU * k / 8
                m.ball(0.0042, '#a8741e', 'metal', (0.046 * math.sin(a), 0.046 * math.cos(a), 0.008), seg=6, rings=4)
            for x in (-1, 1):
                m.spiral((x * 0.019, -0.004, 0.0105), 0.0125, 0.0026, '#8a5a14', 'metal', 1.6, hand=x)
            m.gem(0.012, (0, 0.02, 0.012))
        return m
    if i == 'a_jaguar_fang':
        m = Model(gem='#6fd06a', acc=GOLD)
        with necklace(m, '#2a1a10', beads=(0.0075, ('#dba43e', '#2a1a10'))):
            for x in (-1, 1):
                fang(m, (x * 0.022, 0.04, 0), 0.1, 0.016, '#fbf4e2', -x * 0.12, 0.3)
            m.ball(0.024, '#dba43e', 'soft', (0, 0.046, 0.006), (1.5, 0.8, 0.6), 12, 6)
            for x, y in ((-0.022, 0.05), (0.024, 0.052), (-0.012, 0.036), (0.014, 0.037)):
                m.ball(0.0045, '#2a1a10', 'soft', (x, y, 0.017), (1, 1, 0.5), 6, 3)
            m.gem(0.0095, (0, 0.047, 0.02))
        return m
    if i == 'a_cemi':  # named Shell Amulet in the game: a carved conch face
        m = Model(gem='#e0a030', acc=GOLD)
        with necklace(m, '#7c4728', beads=(0.0075, (PEARL, CORAL))):
            m.face(0.088, 0.105, 0.05, '#f0dfc6', 'gem', mouth='#8a3a2c', cls='gloss')
            for x in (-1, 1):
                m.spiral((x * 0.047, 0.03, 0.002), 0.02, 0.006, '#e58f7c', 'gloss', 1.8, hand=x)
            for k in range(5):
                m.cone(0.008, 0.026, '#e58f7c', 'gloss', ((k - 2) * 0.017, 0.046 - 0.003 * abs(k - 2), 0), (0, 0, -(k - 2) * 0.25), 6)
        return m
    if i == 'a_sunstone':
        m = Model(gem='#ff9a2c', acc=GOLD, gem_glow=1.3, glow='#ffb03a')
        with necklace(m, GOLD, 'metal', 0.0045, (0.0065, (GOLD, '#f08a24'))):
            rays(m, 14, 0.034, 0.032, 0.0085)
            m.plate(oval(0.038, 0.038, 18), 0.012, '#c08a2c', 'metal')
            m.ring(0.032, 0.0055, GOLD, 'metal', (0, 0, 0.007), 'z', 18, 5)
            m.gem(0.03, (0, 0, 0.008), seg=9, h=1.1)
        return m
    if i == 'a_storm_eye':
        m = Model(gem='#4ab6e8', acc='#cfe2f0', glow='#a8e4ff', gem_glow=1.4, glow_power=1.8)
        with necklace(m, '#8fa2b4', 'metal', 0.0045, (0.0065, ('#cfe2f0', '#2a4a6a'))):
            for x in (-1, 1):  # two arms of the storm close into an eye
                m.tube([(x * 0.066 * math.cos(a) * (1 - 0.1 * t), 0.036 * math.sin(a) * x, 0) for t in arc(12, 0, 1) for a in [PI * t]], lambda t: 0.0085 * math.sin(PI * min(1, t * 0.9 + 0.1)) + 0.002, '#9fb2c2', 'metal', 6)
                m.tube([(x * 0.06, 0, 0), (x * 0.082, x * 0.02, 0), (x * 0.075, x * 0.045, 0)], [0.007, 0.005, 0.001], '#9fb2c2', 'metal', 6)
            m.ball(0.032, '#22384e', 'gloss', s=(1.3, 1, 0.4), seg=14, rings=6)
            m.ring(0.0235, 0.0035, '#fff', 'glow', (0, 0, 0.0095), 'z', 18, 4)
            m.gem(0.019, (0, 0, 0.012), seg=10, h=1.2)
            for x in (-0.03, 0, 0.03):
                m.tube([(x, -0.034, 0), (x + 0.007, -0.05, 0), (x - 0.004, -0.055, 0), (x + 0.004, -0.078 + abs(x) * 0.4, 0)], [0.004, 0.0035, 0.003, 0.0006], '#fff', 'glow', 4)
        return m
    m = Model(gem='#ffd24c', acc=GOLD, glow='#8ff0dc', glow_power=1.6)  # a_ancestor
    with necklace(m, '#3a2a1e', beads=(0.008, (BONE, GOLD, '#2f8f86'))):
        m.ball(0.043, BONE, 'soft', (0, 0.008, 0), (1, 1.05, 0.72), 14, 8)
        m.box(0.044, 0.026, 0.034, BONE, 'soft', (0, -0.037, 0.008), bevel=0.3)
        for x in (-1, 1):
            m.ball(0.013, '#1d1512', 'soft', (x * 0.017, 0.004, 0.026), (1, 1, 0.5), 8, 4)
            m.ball(0.0065, '#fff', 'glow', (x * 0.017, 0.004, 0.032), seg=6, rings=4)
            m.feather((x * 0.036, 0.02, -0.006), (x * 1.0, 0.35, 0), 0.06, 0.012, '#1f8f74', GOLD, curl=0)
            m.feather((x * 0.036, 0.004, -0.006), (x * 1.0, -0.15, 0), 0.05, 0.01, '#c8402f', PEARL, curl=0)
        m.plate([(-0.005, 0), (0.005, 0), (0, 0.013)], 0.006, '#1d1512', 'soft', (0, -0.02, 0.031))
        for k in range(5):
            m.box(0.006, 0.011, 0.006, '#fbf3e0', 'gloss', ((k - 2) * 0.0075, -0.034, 0.026))
        m.tube([(0.043 * math.sin(a), 0.03 + 0.004 * math.cos(a), 0.031 * math.cos(a)) for a in arc(14, -1.7, 1.7)], 0.0055, GOLD, 'metal', 6)
        m.gem(0.0105, (0, 0.034, 0.034))
    return m


@item('ledger_of_the_drowned', 'tidepath_shell', 'eye_of_hurakan', 'jaguar_fang_talisman', 'far_sky_feather', 'guanin_sun_disc', 'cemi_of_whispers', 'm_conchheart')
def _(i):
    if i == 'ledger_of_the_drowned':
        m = Model(gem='#5fd0c0', acc=BRASS, glow='#7ff0d8', glow_power=1.4)
        with necklace(m, '#6b6a58', 'metal', 0.005, (0.0055, (BRASS, '#5f8f7a'), 'metal')):
            m.box(0.084, 0.108, 0.011, '#2c4a44', 'soft', (0, -0.004, 0.011))  # a small sea-stained book
            m.box(0.084, 0.108, 0.011, '#2c4a44', 'soft', (0, -0.004, -0.013))
            m.box(0.076, 0.1, 0.017, '#d9cda4', 'soft', (0.002, -0.004, -0.001), bevel=0.05)
            m.tube([(-0.042, 0.048, -0.001), (-0.042, -0.056, -0.001)], 0.012, '#223a36', 'soft', 8)
            for x in (-1, 1):
                for y in (-1, 1):
                    m.plate([(0, 0), (-x * 0.022, 0), (0, -y * 0.022)], 0.005, BRASS, 'metal', (x * 0.041, -0.004 + y * 0.053, 0.018))
            m.box(0.012, 0.03, 0.036, BRASS, 'metal', (0.043, -0.004, -0.001))
            m.ring(0.021, 0.0035, BRASS, 'metal', (0, -0.004, 0.0185), 'z', 16, 4)
            m.gem(0.015, (0, -0.004, 0.018), seg=8)
            for k, x in enumerate((-0.028, 0.0, 0.026)):  # it still drips
                m.tube([(x, -0.058, 0.004), (x, -0.07 - 0.005 * k, 0.004), (x, -0.082 - 0.005 * k, 0.004)], [0.003, 0.005, 0.001], '#fff', 'glow', 5)
        return m
    if i == 'tidepath_shell':
        m = Model(gem='#6ff0f0', acc='#cfe2f0', glow='#7ff4f0', glow_power=1.6)
        with necklace(m, '#1f6f86', beads=(0.0075, (PEARL, '#2f7f94'))):
            pts, rad = [], []
            for t in arc(40, 0, 1):  # a nautilus, its path lit
                a, q = 0.9 + t * TAU * 1.75, 0.047 * math.exp(-1.35 * (1 - t) * 1.4)
                pts.append((q * math.sin(a), q * math.cos(a) - 0.004, 0))
                rad.append(max(0.002, q * 0.52))
            m.tube(pts, rad, lambda v: mix('#f4ead6', '#2f7f94', 0.5 + 0.5 * math.sin(math.atan2(v[1], v[0]) * 7)), 'gloss', 9, flat=0.62)
            m.tube([(x * 1.0, y, r_ * 0.62 + 0.0015) for (x, y, _), r_ in zip(pts, rad)][8:], 0.0028, '#fff', 'glow', 4)
            m.gem(0.01, (0, -0.004, 0.008))
        return m
    if i == 'eye_of_hurakan':
        m = Model(gem='#ffe27a', acc=GOLD, glow='#8fd8ff', gem_glow=1.4, glow_power=2.2)
        with necklace(m, '#2a3a4a', 'metal', 0.0048, (0.007, ('#8fb2c8', GOLD), 'metal')):
            for k in range(3):  # the turning arms
                a0 = TAU * k / 3
                P = [(q * math.sin(a), q * math.cos(a), 0) for t in arc(12, 0, 1) for a, q in [(a0 + t * 2.3, 0.024 + 0.05 * t)]]
                m.tube(P, lambda t: 0.012 * (1 - t) + 0.0015, '#3f566a', 'metal', 6)
                m.tube([(x, y, 0.0085 * (1 - n / 12) + 0.002) for n, (x, y, _) in enumerate(P)], 0.0028, '#fff', 'glow', 4)
            m.ball(0.03, '#1d2c3a', 'gloss', s=(1, 1, 0.5), seg=14, rings=6)
            m.ring(0.026, 0.005, GOLD, 'metal', (0, 0, 0.009), 'z', 18, 5)
            m.gem(0.021, (0, 0, 0.011), seg=10, h=1.2)
            m.ball(0.008, '#0d1218', 'gloss', (0, 0, 0.021), (0.45, 1.3, 0.4), 6, 4)
        return m
    if i == 'jaguar_fang_talisman':
        m = Model(gem='#7dff6a', acc=GOLD, gem_glow=1.0)
        with necklace(m, '#7c2f1c', beads=(0.0085, ('#fbf4e2', '#c8402f', '#dba43e'))):
            m.ball(0.036, '#dba43e', 'soft', (0, 0.016, 0), (1.2, 0.95, 0.75), 14, 8)  # the jaguar's head bites down on its fangs
            m.ball(0.02, '#f1e6cf', 'soft', (0, 0.002, 0.024), (1.25, 0.8, 0.8), 10, 6)
            m.ball(0.0075, '#2a1a10', 'gloss', (0, 0.012, 0.039), (1.3, 0.8, 0.7), 6, 4)
            for x in (-1, 1):
                m.ball(0.013, '#dba43e', 'soft', (x * 0.03, 0.046, -0.002), (1, 1, 0.6), 8, 5)
                m.ball(0.0075, '#2a1a10', 'soft', (x * 0.03, 0.046, 0.005), (1, 1, 0.5), 6, 4)
                m.gem(0.0085, (x * 0.017, 0.025, 0.024), (0, x * 0.35, x * 0.3), s=(1.3, 0.8, 1))
                fang(m, (x * 0.019, -0.008, 0.014), 0.076, 0.0105, '#fbf4e2', -x * 0.06, 0.2)
                for a, b in ((0.038, 0.012), (0.034, 0.03), (0.026, 0.0)):
                    m.ball(0.005, '#2a1a10', 'soft', (x * a, b, 0.014), (1, 1, 0.6), 6, 3)
            for k in range(3):
                m.ball(0.0045, '#2a1a10', 'soft', ((k - 1) * 0.013, 0.043, 0.012), (1, 1, 0.6), 6, 3)
        return m
    if i == 'far_sky_feather':
        m = Model(gem='#8fd8ff', acc=PEARL, glow='#bfeaff', glow_power=1.6)
        with necklace(m, '#cfe2f0', 'metal', 0.004, (0.0065, (PEARL, '#6fb4e8'))):
            m.feather((0, 0.052, 0.002), (0.12, -1, 0), 0.155, 0.026, '#f4f8fb', '#4a9ade', curl=0.04, band='#bfe0f4')
            m.tube([(0, 0.05, 0.009), (0.008, -0.03, 0.009), (0.017, -0.095, 0.004)], [0.0032, 0.0028, 0.0008], '#fff', 'glow', 5)
            for x, L in ((-1, 0.06), (1, 0.052)):
                m.feather((x * 0.012, 0.048, -0.003), (x * 0.75, -1, 0), L, 0.012, '#6fb4e8', PEARL, curl=0)
            with m.at((0, 0.05, 0.014)):
                m.set_gem(0.012, bezel='#dfe9f4')
            for x, y in ((-0.04, -0.03), (0.046, -0.045), (-0.03, -0.07)):  # stars that follow it
                m.plate(star(0.0085, 0.003, 4), 0.003, '#fff', 'glow', (x, y, 0.0))
        return m
    if i == 'guanin_sun_disc':
        m = Model(gem='#ff7a2c', acc=GOLD, gem_glow=1.2, glow='#ffc04a', glow_power=1.4)
        with necklace(m, GOLD, 'metal', 0.005, (0.0075, (GOLD, '#c8402f'))):
            rays(m, 18, 0.048, 0.026, 0.009, th=0.008)
            m.plate(oval(0.052, 0.052, 24), 0.012, GOLD, 'metal')
            m.ring(0.05, 0.005, '#fff', 'glow', (0, 0, 0.005), 'z', 24, 4)
            m.face(0.074, 0.08, 0.026, '#f0c25a', 'gem', (0, 0, 0.007), mouth='#7a4a10', cls='metal')
            for k in range(3):
                m.tube([((k - 1) * 0.02, -0.056, 0), ((k - 1) * 0.022, -0.08, 0)], 0.002, GOLD, 'metal', 4)
                m.ball(0.007, '#c8402f' if k != 1 else GOLD, 'gloss' if k != 1 else 'metal', ((k - 1) * 0.022, -0.086, 0), seg=8, rings=5)
        return m
    if i == 'cemi_of_whispers':
        m = Model(gem='#b69cff', acc='#c9b8ff', glow='#c4b0ff', glow_power=1.8)
        with necklace(m, '#4a3a66', beads=(0.0075, ('#e6defa', '#5d3c8e'))):
            m.conch(0.115, (0, 0.012, 0), (0, 0, PI - 0.5), '#e6def0', '#a884d8')
            for k in range(3):  # what it says
                m.tube([(0.02 + 0.034 * t + 0.004 * k, -0.02 - 0.016 * k + 0.008 * math.sin(t * 6 + k), 0.03) for t in arc(7, 0, 1)], lambda t: 0.0028 * (1 - 0.85 * t), '#fff', 'glow', 4)
            m.gem(0.011, (-0.004, 0.0, 0.04))
        return m
    m = Model(gem='#ff9ab0', acc=GOLD, glow='#66e8ff', gem_glow=1.2, glow_power=2.2)  # m_conchheart
    with necklace(m, GOLD, 'metal', 0.0055, (0.009, (PEARL, '#2f7f94', CORAL))):
        m.conch(0.125, (-0.03, 0.002, 0), (0, 0, 0.75), '#fdeede', '#ff8f96')
        m.conch(0.125, (0.03, 0.002, 0), (0, 0, -0.75), '#fdeede', '#ff8f96')
        with m.at((0, 0.008, 0.036)):
            m.set_gem(0.019, bezel=GOLD)
        for k in range(7):
            a = PI + (k - 3) * 0.3
            m.tube([(0.03 * math.sin(a), 0.03 * math.cos(a) - 0.012, 0.022), (0.06 * math.sin(a), 0.062 * math.cos(a) - 0.01, 0.016), (0.072 * math.sin(a + 0.15), 0.078 * math.cos(a) - 0.01, 0.01)], [0.0045, 0.0035, 0.0006], '#fff', 'glow', 5)
        m.ring(0.082, 0.004, '#fff', 'acc', (0, -0.002, -0.012), 'z', 28, 4)
    return m


# ---------- rings ----------
def hoop(m, r, w, col, cls='metal', R=0.07, th=None, seg=32):
    """A band of half width w and thickness r round Z, its outside slightly domed."""
    t = th or r
    with m.at(r=(PI / 2, 0, 0)):
        m.lathe([(R - t, -w * 0.8), (R, -w), (R + t, -w * 0.55), (R + t * 1.2, 0), (R + t, w * 0.55), (R, w), (R - t, w * 0.8)], col, cls, seg, close=True)
    return m


def crown(tilt=0.95, y=0.08, z=0.012):
    """The setting's frame: local +Z up and forward."""
    return M((0, y, z), (-tilt, 0, 0))


def cup(m, r, col, cls='metal', claws=4):
    with m.at(p=(0, 0, -r * 0.55), r=(PI / 2, 0, 0)):
        m.lathe([(r * 0.5, -r * 0.25), (r * 0.95, r * 0.2), (r * 1.18, r * 0.62), (r * 0.98, r * 0.66)], col, cls, 14)
    for k in range(claws):
        a = TAU * (k + 0.5) / claws
        m.tube([(r * 1.12 * math.sin(a), r * 1.12 * math.cos(a), -r * 0.2), (r * 1.1 * math.sin(a), r * 1.1 * math.cos(a), r * 0.2), (r * 0.8 * math.sin(a), r * 0.8 * math.cos(a), r * 0.45)], [r * 0.16, r * 0.14, r * 0.08], col, cls, 5)


def flank(m, r=0.0095, q=0.42, z=0.0, R=0.083, cls='acc', col='#fff'):
    for x in (-1, 1):
        m.ball(r, col, cls, (x * R * math.sin(q), R * math.cos(q), z), seg=8, rings=5)


@item('r_brass', 'r_coral', 'r_ember', 'r_shell', 'r_bone', 'r_obsidian', 'r_pearl', 'r_guanin', 'r_serpent', 'r_sun', 'r_ancestor')
def _(i):
    if i == 'r_brass':
        m = hoop(Model(gem='#2fb5a3', acc='#e0b455'), 0.009, 0.017, '#c79a44')
        for z in (-0.013, 0.013):
            m.ring(0.079, 0.0035, '#8a6428', 'metal', (0, 0, z), 'z', 32, 4)
        for k in range(12):  # punched dots
            a = TAU * k / 12 + 0.26
            m.ball(0.0045, '#8a6428', 'metal', (0.081 * math.sin(a), 0.081 * math.cos(a), 0), seg=6, rings=4)
        with m.at(crown(y=0.084)):
            m.plate(oval(0.026, 0.02, 16), 0.012, '#c79a44', 'metal')
            m.gem(0.012, (0, 0, 0.006))
        return m
    if i == 'r_coral':
        m = hoop(Model(gem='#ff6f6a', acc=GOLD), 0.008, 0.012, '#c99b4e')
        rng = random.Random(5)
        with m.at(crown(0.7, 0.078)):
            cup(m, 0.02, '#c99b4e', claws=0)
            m.gem(0.02, seg=8, h=1.2)
        for x in (-1, 1):
            coral_branch(m, (x * 0.026, 0.074, 0.006), Vector((x * 0.7, 0.75, 0.2)), 0.034, 0.0075, CORAL, 2, rng)
        flank(m, 0.008, 0.75, cls='gloss', col=PEARL)
        return m
    if i == 'r_ember':
        m = hoop(Model(gem='#ff6a2c', acc='#e0893c', gem_glow=1.8, glow='#ff7a2c', glow_power=2), 0.01, 0.014, '#3a2f2c', 'soft')
        for k in range(7):  # cracks with fire under them
            a = 0.9 + k * 0.75
            m.tube([(0.0815 * math.sin(a + q), 0.0815 * math.cos(a + q), z) for q, z in ((0, -0.011), (0.1, -0.003), (0.04, 0.004), (0.16, 0.011))], 0.0025, '#fff', 'glow', 4)
        with m.at(crown(0.8, 0.084)):
            for k in range(6):
                a = TAU * k / 6
                m.cone(0.0085, 0.034, '#4a3a34', 'soft', (0.021 * math.sin(a), 0.021 * math.cos(a), -0.008), (PI / 2 - 0.35 * math.cos(a), 0, 0), 5)
            m.gem(0.022, (0, 0, 0.004), seg=7, h=1.8)
        return m
    if i == 'r_shell':
        m = hoop(Model(gem='#2fb5a3', acc='#c08a3c'), 0.008, 0.012, lambda v: mix('#f4e6d2', '#d9b79a', 0.5 + 0.5 * math.sin(math.atan2(v[0], v[2]) * 9)), 'gloss')
        with m.at(crown(0.6, 0.092, 0.01)):
            m.shellfan(0.04, (0, 0, 0), (0, 0, 0), '#fbf0e0', '#e58f7c', 7, 0.35)
            m.gem(0.0085, (0, -0.012, 0.014))
        flank(m, 0.0075, 0.55, cls='gloss', col=PEARL)
        return m
    if i == 'r_bone':
        m = hoop(Model(gem='#2fb5a3', acc='#9a8c74'), 0.01, 0.014, BONE, 'soft')
        for k in range(16):  # notches
            a = 0.62 + k * (TAU - 1.24) / 15
            m.box(0.004, 0.005, 0.024, '#7a6a4e', 'soft', (0.0815 * math.sin(a), 0.0815 * math.cos(a), 0), (0, 0, -a))
        with m.at(crown(0.7, 0.088)):
            for x in (-1, 1):
                m.tube([(x * 0.034, -0.01, 0), (x * 0.012, 0.0, 0.004), (0, 0.003, 0.005)], [0.0085, 0.0065, 0.0065], BONE, 'soft', 7)
                m.ball(0.0115, BONE, 'soft', (x * 0.038, -0.004, 0), seg=8, rings=5)
                m.ball(0.0115, BONE, 'soft', (x * 0.036, -0.018, 0), seg=8, rings=5)
            m.wrap(-0.013, 0.013, 0.009, '#a5303a', 0.0035)
            m.gem(0.0095, (0, 0, 0.013))
        return m
    if i == 'r_obsidian':
        m = hoop(Model(gem='#8f7ad8', acc='#aab6c3', gem_glow=0.7), 0.007, 0.013, '#9aa3ae')
        m.ring(0.078, 0.004, '#4a4f58', 'metal', seg=32, tseg=4, axis='z')
        with m.at(crown(0.8, 0.086)):
            cup(m, 0.024, '#9aa3ae', claws=0)
            m.plate([(-0.02, -0.022), (0.022, -0.017), (0.026, 0.008), (0.006, 0.032), (-0.018, 0.02), (-0.026, 0)], 0.022, OBS, 'gloss', (0, 0, 0.006), bevel=0.45, dome=0.008)
            m.gem(0.0085, (0.003, 0.002, 0.024))
        flank(m, 0.0075, 0.5)
        return m
    if i == 'r_pearl':
        m = hoop(Model(gem='#e9f4ff', acc=GOLD), 0.0065, 0.009, '#d9c27a')
        for x in (-1, 1):  # gold strands cradle the pearl
            m.tube([(x * 0.05, 0.062, x * 0.008), (x * 0.034, 0.084, 0), (x * 0.03, 0.104, 0.006), (x * 0.012, 0.118, 0.018)], [0.007, 0.006, 0.005, 0.002], GOLD, 'metal', 6)
        m.ball(0.028, '#fbf6ec', 'gloss', (0, 0.099, 0.006), seg=16, rings=10)
        for x in (-1, 1):
            m.gem(0.0095, (x * 0.045, 0.074, 0.01), (-0.5, x * 0.6, 0))
            m.ball(0.007, PEARL, 'gloss', (x * 0.061, 0.055, 0.004), seg=8, rings=5)
        return m
    if i == 'r_guanin':
        m = hoop(Model(gem='#e0a030', acc=GOLD), 0.009, 0.019, GOLD)
        for z in (-0.016, 0.016):
            m.ring(0.0785, 0.0035, '#a8741e', 'metal', (0, 0, z), 'z', 32, 4)
        for k in range(9):
            a = 0.72 + k * (TAU - 1.44) / 8
            with m.at(M((0.0815 * math.sin(a), 0.0815 * math.cos(a), 0), (0, 0, -a)) @ Matrix.Rotation(-PI / 2, 4, 'X')):
                m.spiral((0, 0, 0), 0.011, 0.0028, '#8a5a14', 'metal', 1.6)
        with m.at(crown(0.85, 0.09)):
            m.plate(oval(0.033, 0.033, 20), 0.01, GOLD, 'metal')
            m.ring(0.031, 0.0045, '#a8741e', 'metal', (0, 0, 0.003), 'z', 20, 5)
            m.face(0.046, 0.05, 0.02, '#f0c25a', 'gem', (0, 0, 0.006), mouth='#7a4a10', cls='metal')
        return m
    if i == 'r_serpent':
        m = Model(gem='#ffd24c', acc=GOLD, gem_glow=0.9)
        P = [(0.07 * math.sin(a), 0.07 * math.cos(a), 0.016 * (t - 0.5) * 2) for t in arc(40, 0, 1) for a in [0.32 + t * TAU * 1.18]]
        stripe = lambda v: mix('#1f7a5a', '#5fe0b0', 0.5 + 0.5 * math.sin(math.atan2(v[0], v[1]) * 16))
        m.tube(P, lambda t: 0.003 + 0.0105 * math.sin(PI * min(1, 0.12 + t * 0.62)) , stripe, 'gloss', 8)
        e, d = Vector(P[-1]), (Vector(P[-1]) - Vector(P[-2])).normalized()
        with m.at(along(e, d, (e.x, e.y, 0.03))):
            m.ball(0.02, '#2fa57f', 'gloss', (0, 0.014, 0.003), (0.95, 1.35, 0.7), 10, 7)
            m.ball(0.011, '#5fe0b0', 'gloss', (0, 0.034, 0.002), (1.05, 0.9, 0.7), 8, 5)
            for x in (-1, 1):
                m.gem(0.0062, (x * 0.012, 0.02, 0.012), (-0.2, x * 0.6, 0))
                m.tube([(x * 0.001, 0.042, 0), (x * 0.003, 0.054, 0), (x * 0.008, 0.062, 0.001)], [0.0018, 0.0016, 0.0005], '#c8402f', 'soft', 4)
        m.ring(0.0125, 0.0035, '#fff', 'acc', P[6], 'x', 10, 4)
        return m
    if i == 'r_sun':
        m = hoop(Model(gem='#ffa930', acc=GOLD, gem_glow=1.6), 0.009, 0.014, GOLD)
        for k in range(11):
            a = 0.85 + k * (TAU - 1.7) / 10
            with m.at(along((0.077 * math.sin(a), 0.077 * math.cos(a), 0), (math.sin(a), math.cos(a), 0))):
                m.plate([(-0.008, 0), (0.008, 0), (0, 0.014)], 0.012, '#c8402f' if k % 2 else GOLD, 'metal')
        with m.at(crown(0.65, 0.094, 0.012)):
            rays(m, 12, 0.023, 0.024, 0.0075, th=0.007)
            m.ring(0.023, 0.0055, GOLD, 'metal', (0, 0, 0.002), 'z', 18, 5)
            m.gem(0.0215, (0, 0, 0.004), seg=10, h=1.4)
        return m
    m = hoop(Model(gem='#ffd24c', acc='#dfe9f4', glow='#c9b8ff', glow_power=2), 0.009, 0.016, '#d6dde6')  # r_ancestor
    m.ring(0.08, 0.0032, '#fff', 'glow', seg=32, tseg=4, axis='z')
    for z in (-0.0135, 0.0135):
        m.ring(0.079, 0.003, GOLD, 'metal', (0, 0, z), 'z', 32, 4)
    with m.at(crown(0.45, 0.098, 0.006)):
        m.ball(0.026, BONE, 'soft', (0, 0.004, 0), (1, 1.05, 0.85), 12, 8)
        m.box(0.026, 0.016, 0.022, BONE, 'soft', (0, -0.023, 0.006), bevel=0.3)
        for x in (-1, 1):
            m.ball(0.008, '#1d1512', 'soft', (x * 0.0105, 0.002, 0.0185), (1, 1, 0.5), 8, 4)
            m.ball(0.0045, '#fff', 'glow', (x * 0.0105, 0.002, 0.022), seg=6, rings=4)
        for k in range(4):
            m.box(0.0048, 0.008, 0.004, '#fbf3e0', 'gloss', ((k - 1.5) * 0.006, -0.021, 0.0175))
        for k in range(5):
            m.cone(0.0055, 0.022 - 0.003 * abs(k - 2), GOLD, 'metal', ((k - 2) * 0.0105, 0.025 - 0.003 * abs(k - 2), 0.004), (0, 0, -(k - 2) * 0.22), 5)
        m.gem(0.0075, (0, 0.021, 0.021))
    flank(m, 0.009, 0.6, cls='gem')
    return m


@item('tide_pilot_compass', 'slipknot_ring', 'unbroken_ring', 'tidepool_pearl_ring', 'ancestor_bones_ring', 'm_firstcanoe')
def _(i):
    if i == 'tide_pilot_compass':
        m = hoop(Model(gem='#ff5a4a', acc=BRASS, glow='#7ff4f0', glow_power=1.4), 0.008, 0.013, BRASS)
        with m.at(crown(0.8, 0.094, 0.012)):
            with m.at(r=(PI / 2, 0, 0)):
                m.lathe([(0.03, -0.014), (0.042, -0.006), (0.044, 0.006), (0.038, 0.008), (0.036, 0.002), (0, 0.002)], BRASS, 'metal', 22)
            m.plate(oval(0.035, 0.035, 20), 0.004, '#f3ead2', 'gloss', (0, 0, 0.003))
            m.plate(star(0.03, 0.0075, 4), 0.003, '#1f6f86', 'gloss', (0, 0, 0.006))
            for k in range(8):
                a = TAU * k / 8
                m.ball(0.0024, '#7c4728', 'soft', (0.031 * math.sin(a), 0.031 * math.cos(a), 0.0055), seg=6, rings=3)
            with m.at(p=(0, 0, 0.0105), r=(0, 0, 0.6)):
                m.plate([(-0.0055, 0), (0.0055, 0), (0, 0.028)], 0.003, '#fff', 'glow')
                m.plate([(-0.0055, 0), (0.0055, 0), (0, -0.024)], 0.003, '#c8402f', 'gloss')
            m.gem(0.0062, (0, 0, 0.0135))
        flank(m, 0.0085, 0.68, cls='gloss', col='#2f7f94')
        return m
    if i == 'slipknot_ring':
        m = Model(gem='#5fe0b0', acc=GOLD)
        rope = ('#d8c193', '#a8875a')
        for j in range(3):  # three strands laid together
            P = [((0.07 + 0.0068 * math.cos(9 * a + TAU * j / 3)) * math.sin(a), (0.07 + 0.0068 * math.cos(9 * a + TAU * j / 3)) * math.cos(a), 0.0068 * math.sin(9 * a + TAU * j / 3)) for a in [TAU * q / 72 for q in range(72)]]
            m.tube(P, 0.0062, rope[j % 2] if j < 2 else '#c8a870', 'soft', 5, closed=True)
        for r, z, t in ((0.024, 0.008, 0.6), (0.024, 0.014, -0.6), (0.02, 0.018, 1.57)):  # the slipped knot
            with m.at((0, 0.082, z), (0, 0, t)):
                m.tube([(r * math.sin(a), 0.6 * r * math.cos(a), 0.004 * math.cos(2 * a)) for a in [TAU * q / 16 for q in range(16)]], 0.0078, rope[0], 'soft', 6, closed=True)
        for x in (-1, 1):
            m.tube([(x * 0.012, 0.075, 0.014), (x * 0.035, 0.104, 0.016), (x * 0.052, 0.112, 0.01)], [0.0075, 0.0068, 0.006], rope[0], 'soft', 6)
            m.ball(0.0085, GOLD, 'metal', (x * 0.054, 0.113, 0.009), seg=8, rings=5)
        with m.at((0, 0.083, 0.026), (-0.3, 0, 0)):
            m.set_gem(0.012)
        return m
    if i == 'unbroken_ring':
        m = hoop(Model(gem='#ff5a3a', acc='#c9b48a', glow='#ff6a3a', glow_power=1.6), 0.013, 0.02, '#4a4f58')
        for z in (-0.017, 0.017):
            m.ring(0.081, 0.005, '#7d8288', 'metal', (0, 0, z), 'z', 32, 5)
        m.tube([(0.0855 * math.sin(a), 0.0855 * math.cos(a), z) for a, z in ((0.55, -0.014), (0.66, -0.006), (0.6, 0.001), (0.74, 0.008), (0.7, 0.014))], 0.003, '#fff', 'glow', 4)  # the crack that did not go through
        for a in (0.45, 0.85):  # staples
            m.box(0.008, 0.007, 0.03, GOLD, 'metal', (0.0865 * math.sin(a), 0.0865 * math.cos(a), 0), (0, 0, -a))
        with m.at(crown(0.8, 0.094)):
            m.plate([(-0.028, -0.02), (0.028, -0.02), (0.032, 0), (0.028, 0.02), (-0.028, 0.02), (-0.032, 0)], 0.018, '#7d8288', 'metal')
            m.gem(0.018, (0, 0, 0.01), seg=8, s=(1.2, 0.85, 1))
            for x in (-1, 1):
                for y in (-1, 1):
                    m.ball(0.004, '#fff', 'acc', (x * 0.022, y * 0.014, 0.01), seg=6, rings=4)
        return m
    if i == 'tidepool_pearl_ring':
        m = hoop(Model(gem='#ff8fa0', acc='#cfe2f0', glow='#6fe8f0', glow_power=1.2), 0.008, 0.013, '#2f7f94', 'gloss')
        for z in (-0.011, 0.011):
            m.ring(0.0765, 0.003, '#cfe2f0', 'metal', (0, 0, z), 'z', 32, 4)
        with m.at(crown(0.75, 0.092, 0.012)):  # a rock pool with a pearl in it
            rng = random.Random(2)
            for k in range(11):
                a = TAU * k / 11
                m.ball(rng.uniform(0.0085, 0.012), mix('#6a6258', '#a89c8a', rng.random()), 'soft', (0.032 * math.sin(a), 0.032 * math.cos(a), 0), (1, 1, 0.9), 6, 4)
            m.plate(oval(0.031, 0.031, 16), 0.004, '#fff', 'glow', (0, 0, -0.001))
            m.ball(0.017, '#fbf6ec', 'gloss', (0.003, -0.002, 0.008), seg=14, rings=9)
            coral_branch(m, (-0.026, 0.02, 0.004), Vector((-0.3, 0.5, 1)), 0.022, 0.005, CORAL, 1, rng)
            m.plate(star(0.0125, 0.005, 5), 0.005, '#fff', 'gem', (0.024, 0.021, 0.0115), (0, 0.2, 0.3))
        return m
    if i == 'ancestor_bones_ring':
        m = Model(gem='#ffcf6a', acc=GOLD, glow='#8ff0dc', glow_power=1.6)
        m.ring(0.066, 0.005, '#7a2f22', 'soft', axis='z', seg=30, tseg=5)
        for k in range(9):  # finger bones on a red cord
            a = 0.62 + (k + 0.0) * (TAU - 1.24) / 8
            with m.at(along((0.072 * math.sin(a), 0.072 * math.cos(a), 0), (math.cos(a), -math.sin(a), 0))):
                m.tube([(0, -0.019, 0), (0, -0.012, 0), (0, 0, 0), (0, 0.012, 0), (0, 0.019, 0)], [0.009, 0.0068, 0.0052, 0.0068, 0.009], BONE, 'soft', 7)
        with m.at(crown(0.35, 0.09, 0.006)):
            m.ball(0.03, BONE, 'soft', (0, 0.004, 0), (1, 1.0, 0.85), 12, 8)
            m.box(0.03, 0.018, 0.024, BONE, 'soft', (0, -0.026, 0.006), bevel=0.3)
            for x in (-1, 1):
                m.ball(0.0095, '#1d1512', 'soft', (x * 0.012, 0.002, 0.021), (1, 1, 0.5), 8, 4)
                m.ball(0.005, '#fff', 'glow', (x * 0.012, 0.002, 0.025), seg=6, rings=4)
            m.plate([(-0.0035, 0), (0.0035, 0), (0, 0.009)], 0.004, '#1d1512', 'soft', (0, -0.016, 0.024))
            m.gem(0.0085, (0, 0.021, 0.023))
        return m
    m = Model(gem='#ffd24c', acc=GOLD, glow='#66e8ff', gem_glow=1.2, glow_power=2.2)  # m_firstcanoe
    hoop(m, 0.01, 0.014, lambda v: mix('#6a3a20', '#a86a3c', 0.5 + 0.5 * math.sin(math.atan2(v[0], v[2]) * 5)), 'soft')
    for z in (-0.013, 0.013):
        m.ring(0.0785, 0.0034, GOLD, 'metal', (0, 0, z), 'z', 32, 4)
    for k in range(7):
        a = 0.95 + k * (TAU - 1.9) / 6
        with m.at(M((0.083 * math.sin(a), 0.083 * math.cos(a), 0), (0, 0, -a)) @ Matrix.Rotation(-PI / 2, 4, 'X')):
            m.spiral((0, 0, 0), 0.0095, 0.0026, '#fff', 'glow', 1.5)

    def hull(u, v):  # the canoe rides on top, bow to the right
        s, a = (u - 0.5) * 2, (v - 0.5) * PI
        w = 0.021 * (1 - abs(s) ** 2.4) + 0.001
        return (0.074 * s, 0.112 + 0.03 * abs(s) ** 2.6 - 0.024 * (1 - 0.35 * s * s) * math.cos(a), w * math.sin(a) + 0.004)

    m.sheet(hull, 14, 7, lambda u, v: mix('#7c4426', '#c07a44', abs(v - 0.5) * 1.8), 'soft')
    for v in (0, 1):
        m.tube([hull(u, v) for u in arc(13, 0, 1)], 0.0034, GOLD, 'metal', 5)
    for x in (-1, 1):
        m.tube([(x * 0.07, 0.136, 0.004), (x * 0.082, 0.152, 0.004), (x * 0.077, 0.168, 0.004)], [0.0062, 0.0055, 0.002], GOLD, 'metal', 6)
    for x in (-0.03, 0.0, 0.03):
        m.box(0.007, 0.004, 0.034, '#e9d3a4', 'soft', (x, 0.106, 0.004))
    m.gem(0.0135, (0, 0.116, 0.006), (-1.0, 0, 0), seg=8, h=1.5)
    m.tube([(x, 0.086 + 0.006 * math.sin(x * 130), 0.02) for x in arc(15, -0.07, 0.07)], lambda t: 0.0042 * math.sin(PI * min(1, t * 0.98 + 0.01)) + 0.0006, '#fff', 'glow', 5)  # the first wave
    return m


# ---------- 0.27 painted jewellery and the war conch ----------
def facets(m, pts, faces, col, cls='gloss'):
    """Flat faces with their own corners, so each one catches the light by itself. col: a colour or f(face index)."""
    for n, f in enumerate(faces):
        m.add([pts[i] for i in f], [list(range(len(f)))], col(n) if callable(col) else col, cls)


def twine(m, pts, r, col, turns=14, cls='soft', col2=None):
    """A two-strand rope along a smooth open path."""
    P = [Vector(p) for p in pts]
    L = [0.0]
    for a, b in zip(P, P[1:]):
        L.append(L[-1] + (b - a).length)
    n = max(18, int(turns * 6))
    out = [[], []]
    for k in range(n + 1):
        d = L[-1] * k / n
        j = next((j for j in range(len(P) - 1) if L[j + 1] >= d), len(P) - 2)
        t = (d - L[j]) / max(1e-9, L[j + 1] - L[j])
        p, ax = P[j].lerp(P[j + 1], t), (P[j + 1] - P[j]).normalized()
        u = ax.orthogonal().normalized() if abs(ax.z) > 0.9 else ax.cross(Vector((0, 0, 1))).normalized()
        w = ax.cross(u)
        for s in (0, 1):
            a = TAU * turns * k / n + PI * s
            out[s].append(p + (u * math.cos(a) + w * math.sin(a)) * r * 0.75)
    for s in (0, 1):
        m.tube(out[s], r, col if not (s and col2) else col2, cls, 4)


def turbo(m, p, L, rot, col='#e9dcc0', dark='#6b4a34'):
    """A little spiral shell, spire up the local +Y."""
    with m.at(p, rot):
        prof = [(0.001, -0.5), (0.16, -0.3), (0.3, -0.08), (0.27, 0.06), (0.2, 0.1), (0.22, 0.18), (0.12, 0.26), (0.14, 0.33), (0.06, 0.4), (0.001, 0.5)]
        m.lathe([(r * L, -y * L) for r, y in prof][::-1], lambda v: mix(col, dark, 0.85 if math.sin(v[1] / L * 30 + math.atan2(v[0], v[2]) * 3) > 0.45 else 0.0), 'gloss', 10)


@item('halfmoon_guanin', 'squall_glass', 'reefhunters_bib', 'little_canoa')
def _(i):
    if i == 'halfmoon_guanin':
        m = Model(gem='#ffb24c', acc=GOLD)
        with necklace(m, '#3a2417', 'soft', 0.0048, bail='#6a4226'):
            def moon(u, v, z):  # u along the arc from the left horn to the right, v from the outer to the inner edge
                a = PI * 0.5 + 0.36 + u * (TAU - 0.72)
                o = Vector((0.092 * math.cos(a), -0.035 + 0.092 * math.sin(a), 0))
                q = Vector((0.062 * math.cos(a), -0.014 + 0.062 * math.sin(a) * 0.96, 0))
                k = math.sin(PI * min(1, max(0, u * 0.9 + 0.05)))
                inner = o.lerp(q, 0.25 + 0.75 * k)
                p = o.lerp(inner, v)
                return (p.x, p.y, z)

            rng = random.Random(11)
            nu, nv = 30, 5
            grid = {}
            for side in (1, -1):
                for j in range(nv + 1):
                    for k in range(nu + 1):
                        v = j / nv
                        dome = 0.0075 * math.sin(PI * v)
                        dent = rng.uniform(-0.0032, 0.0032) if 0 < j < nv and 0 < k < nu else 0
                        x, y, z = moon(k / nu, v, side * (0.0035 + dome + dent))
                        if 0 < j < nv and 0 < k < nu:
                            x, y = x + rng.uniform(-0.002, 0.002), y + rng.uniform(-0.002, 0.002)
                        grid[side, j, k] = (x, y, z)
            pts = list(grid.values())
            ix = {key: n for n, key in enumerate(grid)}
            F = []
            for side in (1, -1):
                for j in range(nv):
                    for k in range(nu):
                        q = [ix[side, j, k], ix[side, j, k + 1], ix[side, j + 1, k + 1], ix[side, j + 1, k]]
                        F += [q[:3], [q[0], q[2], q[3]]] if side > 0 else [q[2::-1], [q[3], q[2], q[0]]]
            tone = [rng.random() for _ in F]
            facets(m, pts, F, lambda n: mix('#b07a24', '#ffd66e', tone[n]), 'metal')
            for j in (0, nv):
                m.tube([grid[1, j, k] for k in range(nu + 1)], 0.0046, '#d9a63c', 'metal', 6, up=(0, 0, 1))
            for x in (-1, 1):  # the cord is tied through a ring at each horn
                h = Vector(moon(0.0 if x < 0 else 1.0, 0.5, 0))
                h = Vector((x * abs(h.x), h.y, 0))
                m.ring(0.0115, 0.004, GOLD, 'metal', h + Vector((0, 0.006, 0)), 'z', 12, 5)
                top = Vector((x * 0.006, 0.07, 0))
                twine(m, [h + Vector((0, 0.014, 0)), h.lerp(top, 0.55) + Vector((x * 0.008, 0.004, 0)), top], 0.0042, '#4a2e1c', 8)
                with m.at(along(h + Vector((0, 0.016, 0)), top - h)):
                    m.wrap(0, 0.02, 0.0046, '#8a5a32', 0.0026)
            m.gem(0.0085, (0, -0.108, 0.012))
        return m
    if i == 'squall_glass':
        m = Model(gem='#8fd8ff', acc='#dfe9f4', glow='#bfe8ff', gem_glow=0.8, glow_power=2.4)
        with necklace(m, '#6a5a40', 'soft', 0.0045, bail='#9aa6b4'):
            prof = [(0.001, -0.128), (0.026, -0.121), (0.044, -0.104), (0.052, -0.082), (0.05, -0.058), (0.04, -0.032), (0.025, -0.006), (0.012, 0.014), (0.004, 0.024)]
            depth = 0.55

            def front(x, y, out=0.0022):  # the glass surface over (x, y)
                for (r0, y0), (r1, y1) in zip(prof, prof[1:]):
                    if y0 <= y <= y1:
                        r = r0 + (r1 - r0) * (y - y0) / (y1 - y0)
                        return (x, y, depth * math.sqrt(max(0, r * r - x * x)) + out)
                return (x, y, out)

            def sea(v):
                d = math.hypot(v[0], (v[1] + 0.078) * 0.8)
                swirl = 0.18 * math.sin(v[0] * 170 + v[1] * 90) * math.sin(v[1] * 140)
                return mix('#4f9ae0', '#081a48', min(1, max(0, d / 0.052 + swirl)))

            dense = []
            for (r0, y0), (r1, y1) in zip(prof, prof[1:]):
                dense += [(r0 + (r1 - r0) * t / 3, y0 + (y1 - y0) * t / 3) for t in range(3)]
            m.lathe(dense + [prof[-1]], sea, 'gloss', 28, depth)
            jag = random.Random(17)
            for path, w in (([(-0.006, -0.004), (0.006, -0.026), (-0.012, -0.047), (0.004, -0.064), (-0.008, -0.083), (0.007, -0.098), (-0.002, -0.114)], 0.0017),
                            ([(-0.012, -0.047), (-0.028, -0.056), (-0.027, -0.074), (-0.038, -0.088)], 0.0011),
                            ([(0.004, -0.064), (0.023, -0.07), (0.021, -0.089), (0.034, -0.102)], 0.0011),
                            ([(0.006, -0.026), (0.022, -0.038), (0.033, -0.052)], 0.0009),
                            ([(-0.012, -0.047), (-0.024, -0.036), (-0.022, -0.022)], 0.0008),
                            ([(0.004, -0.064), (0.016, -0.054), (0.032, -0.074)], 0.0007),
                            ([(-0.008, -0.083), (-0.022, -0.1), (-0.016, -0.112)], 0.0008)):
                fine = [path[0]]
                for a, b in zip(path, path[1:]):
                    fine += [(a[0] + (b[0] - a[0]) * t / 3 + jag.uniform(-0.0035, 0.0035), a[1] + (b[1] - a[1]) * t / 3 + jag.uniform(-0.002, 0.002)) for t in (1, 2)] + [b]
                m.tube([front(x, y, 0.0014) for x, y in fine], lambda t, w=w: w * (1 - 0.65 * t), '#fff', 'glow', 3)
            silver = '#aab4c2'
            for s in (-1, 1):  # the silver cage: the rim, then scrolls climbing from the foot
                m.tube([(s * r * 1.05, y - (0.004 if y < -0.11 else 0), 0) for r, y in prof], 0.0052, silver, 'metal', 6)
                for x0, y0, R, hand in ((0.021, -0.106, 0.017, 1), (0.037, -0.083, 0.012, -1), (0.012, -0.122, 0.009, -1)):
                    turns = [(x0 + R * (1 - 0.8 * t) * math.cos(-PI / 2 + hand * t * TAU * 1.35), y0 + R * (1 - 0.8 * t) * math.sin(-PI / 2 + hand * t * TAU * 1.35)) for t in arc(20, 0, 1)]
                    m.tube([front(s * x, y, 0.003) for x, y in turns], lambda t: 0.0034 * (1 - 0.5 * t), silver, 'metal', 5)
                m.tube([front(s * x, y, 0.003) for x, y in ((0.004, 0.012), (0.017, -0.004), (0.022, -0.022), (0.031, -0.026), (0.034, -0.018))], [0.004, 0.0036, 0.0032, 0.0028, 0.0018], silver, 'metal', 5)
            m.lathe([(0.015, 0.008), (0.012, 0.02), (0.006, 0.03), (0.008, 0.035), (0.004, 0.042)], silver, 'metal', 12)
            m.ring(0.012, 0.0036, silver, 'metal', (0, 0.05, 0), 'x', 14, 5)
            m.gem(0.0085, front(0, 0.002, 0.008))
        return m
    if i == 'reefhunters_bib':
        m = Model(gem='#2fb5a3', acc='#c08a3c')
        rng = random.Random(21)
        cord_ = [Vector(p) for p in ((0, 0.096, -0.245), (0.04, 0.112, -0.236), (0.074, 0.15, -0.218), (0.096, 0.196, -0.186), (0.11, 0.236, -0.14), (0.118, 0.262, -0.07), (0.1, 0.266, 0.04), (0.05, 0.264, 0.1), (0, 0.264, 0.112))]
        front_ = [Vector((-p.x, p.y, p.z)) for p in cord_[5:0:-1]] + cord_[:6]
        m.tube(front_, 0.004, '#3a2417', 'soft', 5)
        m.part('back').tube(cord_[5:] + [Vector((-p.x, p.y, p.z)) for p in cord_[-2:4:-1]], 0.004, '#3a2417', 'soft', 5)
        m.part('body')
        dense = [a.lerp(b, t / 5) for a, b in zip(front_, front_[1:]) for t in range(5)]
        L = [0.0]
        for a, b in zip(dense, dense[1:]):
            L.append(L[-1] + (b - a).length)
        d, k = 0.004, 0
        while d < L[-1]:  # the beads: wood discs, dark sea beads and brass
            j = next(j for j in range(len(dense) - 1) if L[j + 1] >= d)
            col, cls, br = (('#5a3a24', 'soft', 0.0085), ('#2c5a50', 'gloss', 0.0095), ('#c9a878', 'soft', 0.0085), ('#8a6a30', 'metal', 0.008), ('#3a2a2a', 'gloss', 0.0095))[k % 5]
            m.ball(br, col, cls, dense[j], seg=8, rings=5)
            d += br * 1.75
            k += 1

        def hang(s):  # the point of the cord s metres from the middle, and the way out of the necklace there
            d = L[-1] / 2 + s
            j = next(j for j in range(len(dense) - 1) if L[j + 1] >= d)
            p, t = dense[j], (dense[j + 1] - dense[j]).normalized()
            out = Vector((p.x * 1.5, p.y - 0.25, 0)).normalized()
            return p, out

        for s in (-1, 1):
            for off, kind, size in ((0.046, 'fang', 0.085), (0.026, 'shell', 0.052), (0.068, 'shell', 0.05), (0.09, 'fang', 0.074), (0.114, 'shell', 0.047), (0.138, 'fang', 0.052), (0.16, 'shell', 0.042), (0.185, 'shell', 0.032)):
                p, out = hang(s * off)
                z = Vector((0, 0, -0.014 - (0.004 if kind == 'shell' else 0)))
                if kind == 'fang':  # an ivory tooth: thick at the cord, curving to its point
                    side = Vector((-out.y, out.x, 0)) * s
                    path = [p + z + out * size * t + side * size * 0.28 * t * t for t in (0.06, 0.3, 0.55, 0.8, 1.0)]
                    m.tube(path, [size * 0.17, size * 0.165, size * 0.13, size * 0.075, 0.001], lambda v, p=p, size=size: mix('#b08a58', '#fff6e0', math.hypot(v[0] - p.x, v[1] - p.y) / size * 1.7), 'gloss', 9, flat=0.75)
                    with m.at(along(p + z + out * size * 0.12, out)):
                        m.wrap(-0.006, 0.006, size * 0.165, '#5a3418', 0.003, seg=9)
                else:
                    spire = (0, 0, math.atan2(out.x, -out.y) + PI + rng.uniform(-0.25, 0.25))
                    dark = int(off * 1000) in (26, 114)
                    turbo(m, p + out * size * 0.48 + z, size, spire, '#b9aa96' if dark else '#f1e4c8', '#27222c' if dark else '#7a4a2c')
        with m.at((0, 0.092, -0.265), (0, PI, 0)):  # the great spotted shell, point down
            m.ring(0.012, 0.0042, '#8a6a30', 'metal', (0, 0.002, -0.004), 'z', 12, 5)
            prof = [(0.001, -0.172), (0.011, -0.156), (0.028, -0.134), (0.049, -0.104), (0.064, -0.074), (0.066, -0.052), (0.056, -0.036), (0.042, -0.028), (0.044, -0.021), (0.029, -0.012), (0.03, -0.006), (0.016, 0.002), (0.001, 0.01)]
            fine = [(r0 + (r1 - r0) * t / 4, y0 + (y1 - y0) * t / 4) for (r0, y0), (r1, y1) in zip(prof, prof[1:]) for t in range(4)] + [prof[-1]]
            g = random.Random(5)
            dots = [((k * 2.4) % TAU - PI, -0.152 + 0.114 * (k + 0.5) / 40, g.uniform(0.0082, 0.0115)) for k in range(40)]

            def spots(v):
                a = math.atan2(v[0], v[2] / 0.62)
                q = math.hypot(v[0], v[2] / 0.62)
                for b, y, r in dots:
                    d = (a - b + PI) % TAU - PI
                    if math.hypot(d * q, (v[1] - y) * 1.25) < r:
                        return mix('#4a2210', '#94522a', math.hypot(d * q, v[1] - y) / r)
                return mix('#fbf2de', '#dfc096', 0.5 + 0.5 * math.sin(v[1] * 300 + a * 2))

            m.lathe(fine, spots, 'gloss', 48, 0.66)
            for y, r in ((-0.033, 0.053), (-0.018, 0.037)):  # the whorl seams
                m.ring(r, 0.002, '#b98a5c', 'soft', (0, y, 0), 'y', 26, 4, 0.66)
            m.gem(0.009, (0, 0.012, 0.008))
        return m
    m = Model(gem='#2fb5a3', acc='#c08a3c')  # little_canoa
    with necklace(m, '#8a7048', 'soft', 0.0042, bail='#8a6a30'):
        tilt = M((0, -0.04, 0.006), (0, 0, 0.2)) @ Matrix.Rotation(0.72, 4, 'X') @ Matrix.Rotation(0.18, 4, 'Y')

        def hull(u, v, k=1.0):
            s, a = (u - 0.5) * 2, (v - 0.5) * PI
            w = 0.04 * (1 - abs(s) ** 2.6) * k + 0.0015
            return (0.108 * s * (k * 0.06 + 0.94), 0.024 * abs(s) ** 3 - 0.04 * k * (1 - 0.5 * s * s) * math.cos(a), w * math.sin(a))

        with m.at(tilt):
            plank = lambda u, v: mix('#7a4a26', '#b98350', 0.5 + 0.5 * math.sin(v * 38 + math.sin(u * 17) * 0.8))
            m.sheet(hull, 22, 12, plank, 'soft')
            m.sheet(lambda u, v: hull(u, v, 0.8), 22, 10, lambda u, v: mix('#3e2414', '#6a4226', abs(v - 0.5) * 2), 'soft')
            for v in (0, 1):
                m.tube([hull(u, v) for u in arc(25, 0, 1)], 0.0046, '#c99460', 'soft', 6, up=(0, 0, 1))
                m.sheet(lambda u, q, v=v: tuple(a + (b - a) * q for a, b in zip(hull(u, v), hull(u, v, 0.8))), 22, 1, '#a8743f', 'soft')
                m.tube([hull(u, 0.22 if v == 0 else 0.78, 1.03) for u in arc(21, 0.05, 0.95)], 0.0014, '#4a2c18', 'soft', 4)
            for u in (0.3, 0.52, 0.73):
                x = hull(u, 0.5)[0]
                w = abs(hull(u, 1, 0.9)[2]) * 2
                m.box(0.013, 0.005, w, '#c99460', 'soft', (x, -0.006, 0))
            m.gem(0.0075, (-0.1, 0.02, 0.006))
        g = lambda x, y, z: tilt @ Vector((x, y, z))
        twine(m, [(0, 0.064, 0), g(0.008, 0.02, -0.02), g(0.012, 0.004, -0.04)], 0.0038, '#b59a68', 7)
        for x in (0.006, 0.02):  # two turns round the belly
            u = 0.5 + x / 0.216
            twine(m, [g(*hull(u, v, 1.1)) for v in arc(14, 0, 1)] + [g(x, 0.004, 0.04), g(x, 0.0, -0.042)], 0.004, '#c8ae7a', 16)
        k = g(0.016, -0.034, 0.03)
        twine(m, [g(0.014, -0.02, 0.04), k, k + Vector((0.03, -0.022, 0.012)), k + Vector((0.068, -0.03, 0.008)), k + Vector((0.074, -0.052, 0.008)), k + Vector((0.044, -0.06, 0.012)), k + Vector((0.008, -0.052, 0.014)), k + Vector((-0.014, -0.074, 0.012))], 0.004, '#c8ae7a', 24)
        e = k + Vector((-0.014, -0.074, 0.012))
        m.ball(0.009, '#b59a68', 'soft', e, seg=8, rings=5)
        for x in (-1, 0, 1):
            m.tube([e, e + Vector((-0.006 + x * 0.008, -0.022, x * 0.003))], [0.0036, 0.0008], '#c8ae7a', 'soft', 4)
    return m


@item('banked_ember', 'red_reef_crown', 'deepwater_claw')
def _(i):
    if i == 'banked_ember':
        m = Model(gem='#ff7a2c', acc='#e0893c', gem_glow=1.6, glow='#ff6600', glow_power=0.85)
        rng = random.Random(9)
        n, J = 30, 14
        q = lambda c, e: math.copysign(abs(c) ** e, c)

        def rim(k, j, jit):
            a, t = TAU * k / n, TAU * j / J
            grow = 1 + 0.07 * max(0, math.cos(a))
            r = (0.074 + 0.019 * q(math.cos(t), 0.65) + jit) * grow
            return Vector((r * math.sin(a), r * math.cos(a), 0.043 * q(math.sin(t), 0.6) * grow))

        V = [rim(k, j, rng.uniform(-0.0022, 0.0022)) for k in range(n) for j in range(J)]
        F = []
        for k in range(n):
            for j in range(J):
                a, b = k * J + j, k * J + (j + 1) % J
                c, d = ((k + 1) % n) * J + j, ((k + 1) % n) * J + (j + 1) % J
                F += [[a, c, d], [a, d, b]]
        # a few planes are left polished, so the black stone still reads as a shape
        facets(m, V, F, lambda f: mix('#030304', '#17171d', rng.random() ** 2) if rng.random() > 0.07 else mix('#383a48', '#6a6e82', rng.random()), 'gloss')

        def on(u, v):  # the band's own surface at (u round, v across), a hair proud of it
            k, j = int(u * n // 1), int(v * J // 1)
            fu, fv = u * n - k, v * J - j
            g = lambda k, j: V[(k % n) * J + j % J]
            p = g(k, j).lerp(g(k + 1, j), fu).lerp(g(k, j + 1).lerp(g(k + 1, j + 1), fu), fv)
            core = Vector((p.x, p.y, 0)).normalized() * 0.074
            return p + (p - core).normalized() * 0.0005

        W, H, nu, nv = 0.5, 0.21, 11, 5  # cell network in the unrolled band (metres), wrapping both ways
        seeds = [((x + 0.5 * (y % 2) + rng.uniform(-0.48, 0.48)) * W / nu, (y + rng.uniform(-0.48, 0.48)) * H / nv) for x in range(nu) for y in range(nv)]
        near = [(x + dx * W, y + dy * H) for x, y in seeds for dx in (-1, 0, 1) for dy in (-1, 0, 1)]
        done = set()
        for sx, sy in seeds:
            cell = [(sx - 0.09, sy - 0.09), (sx + 0.09, sy - 0.09), (sx + 0.09, sy + 0.09), (sx - 0.09, sy + 0.09)]
            for ox, oy in near:  # clip by the bisector with every close seed
                dx, dy = ox - sx, oy - sy
                if not 0 < math.hypot(dx, dy) < 0.16:
                    continue
                side = lambda p: (p[0] - (sx + ox) / 2) * dx + (p[1] - (sy + oy) / 2) * dy
                out = []
                for a, b in zip(cell, cell[1:] + cell[:1]):
                    fa, fb = side(a), side(b)
                    if fa <= 0:
                        out.append(a)
                    if (fa < 0 < fb) or (fb < 0 < fa):
                        t = fa / (fa - fb)
                        out.append((a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t))
                cell = out
            for a, b in zip(cell, cell[1:] + cell[:1]):
                key = (round((a[0] + b[0]) / 2 % W, 3), round((a[1] + b[1]) / 2 % H, 3))
                length = math.hypot(b[0] - a[0], b[1] - a[1])
                if key in done or length < 0.006:
                    continue
                done.add(key)
                steps = max(2, int(length / 0.009))
                path = []
                for t in range(steps + 1):
                    j = 0.0035 if 0 < t < steps else 0
                    path.append(on((a[0] + (b[0] - a[0]) * t / steps + rng.uniform(-j, j)) / W, (a[1] + (b[1] - a[1]) * t / steps + rng.uniform(-j, j)) / H))
                w = rng.choice((0.0006, 0.0008, 0.0011, 0.0016, 0.0022))
                if rng.random() < 0.18:  # some fissures die out in the stone
                    path = path[: len(path) // 2 + 1]
                m.tube(path, lambda t, w=w: w * (1 - 0.55 * math.sin(PI * t)), '#fff', 'glow', 3)
        with m.at(crown(0.3, 0.092, 0.022)):
            m.gem(0.0085, (0, 0, 0.004), seg=6)
        return m
    if i == 'red_reef_crown':
        m = Model(gem='#ff5a4a', acc=GOLD)
        old = '#b98a34'
        P = [(0.072 * math.sin(a), 0.072 * math.cos(a), 0) for a in [TAU * q / 40 for q in range(40)]]
        m.tube(P, [0.0085 + 0.0085 * max(0, math.cos(TAU * q / 40)) ** 1.5 for q in range(40)], old, 'metal', 12, closed=True, flat=1.55, up=(0, 0, 1))
        for k in range(30):  # filigree: scrolls on both faces, thicker toward the shoulders
            a = TAU * k / 30
            if abs(math.sin(a / 2)) < 0.12:
                continue
            w = 0.0085 + 0.0085 * max(0, math.cos(a)) ** 1.5
            for z in (-1, 1):
                with m.at((0.072 * math.sin(a), 0.072 * math.cos(a), z * w * 1.5), (0, 0, -a)):
                    m.spiral((0, 0, 0), w * 0.7, 0.0021, '#e8bc58' if k % 2 else '#8a601e', 'metal', 1.3, hand=1 if k % 2 else -1, step=7, seg=4)
        for z in (-1, 1):
            m.tube([((0.072 + r) * math.sin(a), (0.072 + r) * math.cos(a), z * r * 1.35) for a in [TAU * q / 40 for q in range(40)] for r in [(0.0085 + 0.0085 * max(0, math.cos(a)) ** 1.5) * 0.72]], 0.0026, '#e8bc58', 'metal', 5, closed=True, up=(0, 0, 1))
        rng = random.Random(8)
        with m.at((0, 0.087, 0.008), (0.62, 0, 0)):  # the setting: local +Y up, tipped so the coral head faces the viewer
            m.lathe([(0.026, -0.022), (0.043, -0.01), (0.053, 0.004), (0.052, 0.012), (0.044, 0.012), (0.02, 0.006)], old, 'metal', 24)
            for k in range(18):
                a = TAU * k / 18
                m.ball(0.0052, '#e8bc58', 'metal', (0.052 * math.sin(a), 0.011, 0.052 * math.cos(a)), seg=6, rings=4)
            for k in range(9):  # filigree round the collar
                a = TAU * k / 9
                with m.at((0.047 * math.sin(a), -0.004, 0.047 * math.cos(a)), (0, a, 0)):
                    m.spiral((0, 0, 0), 0.009, 0.0022, '#e8bc58', 'metal', 1.4, hand=1 if k % 2 else -1, step=8, seg=4)
            red = lambda y: mix('#6a0604', '#dc3a20', (y - 0.004) * 16)  # by the height in the setting

            def bud(p, d, L, r, depth):  # a thick knobbed arm that forks once
                end = p + d * L
                mid = p.lerp(end, 0.5) + d.orthogonal().normalized() * r * 0.45
                m.tube([p, mid, end], [r * 1.15, r * 0.96, r * 0.9], red(end.y), 'gloss', 7)
                m.ball(r * 0.9, red(end.y), 'gloss', end, seg=6, rings=4)
                if not depth:
                    return
                nub = d.orthogonal().normalized()  # a bud on the thick arms only: the triangle budget is 12,000
                nub.rotate(Matrix.Rotation(rng.uniform(0, TAU), 3, d))
                m.ball(r * 0.62, red(end.y), 'gloss', mid + nub * r * 0.8, seg=6, rings=4)
                side = d.orthogonal().normalized()
                side.rotate(Matrix.Rotation(rng.uniform(0, TAU), 3, d))
                for s in (-1, 1):
                    bud(end, (d + side * s * 0.95 + Vector((0, 0.1, 0))).normalized(), L * 0.75, r * 0.82, depth - 1)

            m.ball(0.034, red(0.014), 'gloss', (0, 0.01, 0), s=(1.15, 0.7, 1.15), seg=14, rings=8)
            for k in range(12):  # arms spread evenly over a low, wide head
                h = 1 - 0.9 * (k + 0.5) / 12
                a = k * 2.39996
                d = Vector((math.sin(a) * math.sqrt(1 - h * h), h, math.cos(a) * math.sqrt(1 - h * h)))
                bud(Vector((0, 0.01, 0)) + Vector((d.x * 1.2, d.y * 0.8, d.z * 1.2)) * 0.024, d, rng.uniform(0.02, 0.028), 0.0083, 1)
            m.gem(0.0065, (0, -0.002, 0.054))
        return m
    m = Model(gem='#8fc0ff', acc='#dfe9f4')  # deepwater_claw
    silver, dark = '#c3ccd6', '#6a7480'
    for z in (-1, 1):  # two rails, splitting wide at the shoulders
        P = [(0.072 * math.sin(a), 0.072 * math.cos(a), z * (0.009 + 0.02 * max(0, math.cos(a)) ** 2)) for a in [TAU * q / 48 for q in range(48)]]
        m.tube(P, 0.0055, silver, 'metal', 8, closed=True, up=(0, 0, 1))
    m.tube([(0.066 * math.sin(a), 0.066 * math.cos(a), 0) for a in [TAU * q / 36 for q in range(36)]], 0.0038, dark, 'metal', 6, closed=True, flat=3.0, up=(0, 0, 1))
    for phase in (0, PI):  # the woven sea grass between them
        P = []
        for q in range(97):
            a = 0.3 + (TAU - 0.6) * q / 96
            w = 0.008 + 0.018 * max(0, math.cos(a)) ** 2
            P.append((0.075 * math.sin(a), 0.075 * math.cos(a), w * math.sin(a * 6.5 + phase)))
        m.tube(P, 0.0032, silver, 'metal', 5, up=(0, 0, 1))
    with m.at((0, 0.092, 0.02), (-0.42, 0, 0)):  # the stone faces the viewer, long side up
        W, H = 0.035, 0.05
        rings_ = [(1.0, 0.0, 16, 0.0), (0.78, 0.012, 16, 0.5), (0.45, 0.019, 8, 0.0), (0.001, 0.021, 1, 0.0)]
        V, start = [], []
        for k, z, n, o in rings_:
            start.append(len(V))
            V += [Vector((W * k * math.sin(TAU * (q + o) / n), H * k * math.cos(TAU * (q + o) / n), z)) for q in range(n)]
        F = []
        for q in range(16):
            a, b, c, d = q, (q + 1) % 16, start[1] + q, start[1] + (q - 1) % 16
            F += [[a, b, c], [a, c, d]]
        for q in range(8):
            t, o0, o1, o2 = start[2] + q, start[1] + (2 * q - 1) % 16, start[1] + 2 * q, start[1] + 2 * q + 1
            nxt = start[2] + (q + 1) % 8
            F += [[t, o0, o1], [t, o1, o2], [t, o2, nxt], [t, nxt, start[3]]]
        tone = random.Random(4)
        facets(m, V, F, lambda q: mix('#04103f', '#2f6ae0', tone.random() ** 1.6), 'gloss')
        m.tube([(W * 1.04 * math.sin(a), H * 1.04 * math.cos(a), -0.001) for a in [TAU * q / 32 for q in range(32)]], 0.0056, silver, 'metal', 8, closed=True, up=(0, 0, 1))
        m.tube([(W * 1.22 * math.sin(a), H * 1.18 * math.cos(a), -0.008) for a in [TAU * q / 32 for q in range(32)]], 0.0042, dark, 'metal', 6, closed=True, up=(0, 0, 1))
        for a in (0.0, 0.85, 2.29, PI, TAU - 2.29, TAU - 0.85):
            x, y = math.sin(a), math.cos(a)
            m.tube([(W * 1.3 * x, H * 1.24 * y, -0.006), (W * 1.16 * x, H * 1.12 * y, 0.009), (W * 0.84 * x, H * 0.85 * y, 0.016)], [0.0075, 0.0055, 0.0012], silver, 'metal', 6)
        for x in (-1, 1):  # shoulder fronds reach down to the band
            for dy, q in ((-0.012, 1.0), (-0.032, 0.6)):
                m.tube([(x * W * 1.14, dy + 0.026, -0.008), (x * (W * 1.2 + 0.006 * q), dy + 0.008, -0.01), (x * (W * 1.1), dy - 0.01, -0.012), (x * (W * 0.72), dy - 0.02, -0.014), (x * (W * 0.55), dy - 0.01, -0.012)], [0.0058, 0.0055, 0.0045, 0.0032, 0.0012], silver, 'metal', 6)
        m.gem(0.006, (0, -H * 1.34, 0.0))
    return m


@item('war_fotuto')
def _(i):
    m = Model(gem='#ffd27a', acc=GOLD, glow='#ffb34c', gem_glow=0.9, glow_power=0.6)
    a, b = Vector((-0.2, -0.17, 0)), Vector((0.21, 0.23, 0))
    L = (b - a).length
    prof = [(0.0, 0.017), (0.07, 0.028), (0.14, 0.06), (0.24, 0.096), (0.34, 0.112), (0.46, 0.106), (0.54, 0.09), (0.58, 0.094), (0.66, 0.064), (0.69, 0.072), (0.76, 0.046), (0.79, 0.052), (0.86, 0.029), (0.885, 0.034), (0.94, 0.016), (0.96, 0.019), (1.0, 0.002)]

    def R(t):
        for (t0, r0), (t1, r1) in zip(prof, prof[1:]):
            if t <= t1:
                return r0 + (r1 - r0) * (t - t0) / (t1 - t0)
        return prof[-1][1]

    def nacre(v):
        t = v[1] / L
        w = 0.5 + 0.5 * math.sin(math.atan2(v[0], v[2]) * 2 + t * 55)
        c = mix('#f3e3c6', '#d9b9a8', w)
        return mix(c, '#b98a62', 0.75) if math.sin(t * 150) > 0.86 else c

    def window(q, t):  # 1 deep inside the mouth, 0 outside it
        d = math.hypot(math.atan2(math.sin(q + 0.12), math.cos(q + 0.12)) / 1.05, (t - 0.2) / 0.19)
        return max(0.0, 1 - d * d), d

    def shell(q, t, out=0.0):
        k, d = window(q, t)
        flare = math.exp(-((d - 1.08) / 0.2) ** 2) * (0.022 if math.sin(q) < 0.3 else 0.008) if t < 0.42 else 0.0
        r = R(t) * (1 - 0.72 * k ** 0.6) + flare + out
        return (r * math.sin(q), L * t, r * math.cos(q))

    def skin(u, v):
        q, t = u * TAU, v
        d = window(q, t)[1]
        if d < 1:
            return mix(mix('#7a2408', '#ff9a24', d * 1.7), '#fff0d4', max(0, d - 0.55) * 2.4)
        c = mix('#f6e8cc', '#d8b4a4', 0.5 + 0.5 * math.sin(q * 2 + t * 55))
        return mix(c, '#a87850', 0.7) if math.sin(t * 150) > 0.86 else c

    with m.at(along(a, b - a)):
        m.sheet(lambda u, v: shell(u * TAU, v), 36, 56, skin, 'gloss', wrap=True)
        lip = []
        for k in range(36):  # the thick pale lip round the hollow
            w = TAU * k / 36
            q, t = -0.12 + 1.05 * 1.04 * math.sin(w), 0.2 + 0.19 * 1.04 * math.cos(w)
            lip.append(shell(q, max(0.012, t), 0.003))
        m.tube(lip, lambda t: 0.0085 - 0.003 * math.cos(t * TAU), lambda v: mix('#fdf0dc', '#eeb48c', 0.5 + 0.5 * math.sin(v[1] * 190)), 'gloss', 8, closed=True, up=(0, 0, 1))
        m.tube([shell(-0.3 + 0.12 * math.sin(t * 4), 0.13 + 0.14 * t, 0.001) for t in arc(8, 0, 1)], lambda t: 0.0006 + 0.0034 * math.sin(PI * t), '#fff', 'glow', 5)
        m.tube([(0, 0.012 * L, 0), (0.004, -0.03 * L, 0.006), (0.012, -0.075 * L, 0.01)], [0.018, 0.012, 0.004], '#f0d8b8', 'gloss', 9)  # the siphon canal
        for t0 in (0.66, 0.76, 0.86):  # whorl seams and their knobs
            m.ring(R(t0) * 0.99, 0.0036, '#a87a54', 'soft', (0, t0 * L, 0), 'y', 28, 5)
        for t0, n in ((0.55, 11), (0.665, 9), (0.77, 8)):
            for k in range(n):
                q = TAU * k / n + t0 * 9
                m.ball(R(t0) * 0.2, '#f0ddc0', 'gloss', (R(t0) * math.sin(q), t0 * L, R(t0) * math.cos(q)), seg=6, rings=4)
        for t0, w, col in ((0.405, 0.008, GOLD), (0.435, 0.028, '#8a641c'), (0.492, 0.008, GOLD)):  # the carved band
            y0 = t0 * L
            m.lathe([(R(t0) + 0.001, y0 - w / 2), (R(t0) + 0.011, y0 - w / 4), (R(t0 + w / L / 2) + 0.011, y0 + w / 4), (R(t0 + w / L / 2) + 0.001, y0 + w / 2)], col, 'metal', 28)
        for k in range(18):
            q = TAU * k / 18
            rr = R(0.44) + 0.012
            with m.at((rr * math.sin(q), 0.435 * L, rr * math.cos(q)), (0, q, 0)):
                m.ring(0.008, 0.0026, GOLD, 'metal', (0, 0, 0), 'z', 10, 4)
                if k % 3 == 0:
                    m.gem(0.0058, (0, 0, 0.002))
                else:
                    m.ball(0.0034, '#e8bc58', 'metal', (0, 0, 0.002), seg=6, rings=4)
    d = (b - a).normalized()
    m.ring(0.018, 0.0055, GOLD, 'metal', a + d * 0.012, 'y', 14, 6)
    cord_ = [a + d * L * 0.53 + Vector((-0.07, 0.066, 0.05)), Vector((-0.17, 0.06, 0.04)), Vector((-0.2, -0.04, 0.03)), a + d * 0.014 + Vector((-0.012, 0.016, 0.012))]
    twine(m, cord_, 0.0055, '#8a5a32', 14, col2='#b02f22')
    for k, col in enumerate(('#c8402f', '#efe4ca', '#1c8a78')):
        m.feather((-0.19, -0.02 - 0.012 * k, 0.03 + 0.004 * k), (-0.35 + 0.22 * k, -1, 0), 0.12 - 0.014 * k, 0.017, col, curl=0.03)
    return m
