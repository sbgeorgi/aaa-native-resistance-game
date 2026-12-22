"""The seven weapon schools: grip at the origin, tip along +Y, the flat side facing Z (same frame as the seven shipped tier-1 models)."""
ITEMS = globals().get('ITEMS', {})


def item(*ids):
    def reg(f):
        for i in ids:
            ITEMS[i] = (f, i)
        return f

    return reg


GOLD, BRASS, BONE, IRON, STEEL, COPPER = '#e6b64c', '#b98a3a', '#e9dfc8', '#59616b', '#c3cdd8', '#b06a3c'
OBS, JADE, CORAL, PEARL, TEAL, CRIM = '#161a22', '#25a878', '#e2604f', '#f3efe6', '#1f7f86', '#9c2c2c'
WOOD = {'guayacan': '#6a3a20', 'drift': '#b7a58a', 'iron': '#3b2519', 'ceiba': '#9a7149', 'ebony': '#2b1c15', 'red': '#7c3423', 'pale': '#c9a777'}
CORD, LEATHER, COTTON = '#cdb486', '#5b3822', '#e8dfc6'


def shaft(m, y0, y1, r, col, gnarl=0.0, taper=0.8, seed=1, n=14, cls='soft'):
    rng = random.Random(seed)
    P, R = [], []
    for i in range(n + 1):
        t = i / n
        P.append((rng.uniform(-gnarl, gnarl), y0 + (y1 - y0) * t, rng.uniform(-gnarl, gnarl)))
        R.append(r * (1 + (taper - 1) * t) * (1 + rng.uniform(-1, 1) * min(0.22, gnarl * 9)))
    m.tube(P, R, col, cls, 8)
    return P


def butt(m, y, r, col=BRASS, spike=0.05, cls='metal'):
    m.lathe([(0, y - spike), (r * 0.5, y - spike * 0.55), (r * 1.25, y), (r * 1.25, y + 0.03), (r, y + 0.035)], col, cls, 10)


def plumes(m, p, n, L, w, cols, tips=None, spread=1.6, down=True, z=0.0, band=None):
    for i in range(n):
        a = (i - (n - 1) / 2) / max(1, n - 1) * spread
        d = (math.sin(a), -math.cos(a) if down else math.cos(a), z)
        m.feather((p[0] + math.sin(a) * w * 0.6, p[1], p[2] + (i % 2) * 0.004), d, L * (1 - 0.18 * abs(a)), w, cols[i % len(cols)], (tips or cols)[(i + 1) % len(tips or cols)], band=band)


# ---------- tidecall staffs ----------
def staff_body(m, wood, r=0.019, gnarl=0.0, wrap=CORD, metal=BRASS, top=0.78, bot=-0.9):
    shaft(m, bot, top, r, wood, gnarl, 0.92, seed=len(wood) + int(top * 100))
    butt(m, bot, r, metal)
    m.wrap(-0.1, 0.1, r * 1.02, wrap, 0.0045)
    for y in (0.3, 0.34):
        m.ring(r * 1.1, 0.004, metal, 'metal', (0, y, 0), seg=10, tseg=4)


def coral_branch(m, p, d, L, r, col, depth, rng, tip='#ffc7b4'):
    p, d = Vector(p), Vector(d).normalized()
    q = p + d * L * 0.5 + Vector((rng.uniform(-1, 1), 0, rng.uniform(-1, 1))) * L * 0.1
    e = p + d * L
    m.tube([p, q, e], [r, r * 0.86, r * 0.72], lambda v: mix(col, tip, 0.0 if depth else 0.7 * max(0, 1 - (Vector(v) - e).length / (L * 0.6))), 'soft', 6)
    m.ball(r * 0.78, tip if not depth else col, 'soft', e, seg=6, rings=4)
    if depth:
        for s in (-1, 1):
            nd = d + Vector((s * rng.uniform(0.5, 0.95), rng.uniform(0, 0.3), rng.uniform(-0.55, 0.55)))
            coral_branch(m, e, nd, L * rng.uniform(0.62, 0.82), r * 0.74, col, depth - 1, rng, tip)


@item('w_tidecall_2')
def _(i):
    m = Model(gem='#3fa9d8', acc=BRASS)
    staff_body(m, WOOD['drift'], 0.021, 0.006, CORD, COPPER, top=0.7)
    pts = [(0.17 * math.sin(a) * (1 - a / 9), 0.82 - 0.14 * math.cos(a) * (1 - a / 9), 0) for a in arc(20, 0.0, 5.3)]
    m.tube([(0, 0.66, 0)] + pts, lambda t: 0.021 * (1 - 0.6 * t), WOOD['drift'], 'soft', 8)
    m.wrap(0.6, 0.68, 0.022, '#6d8f8b', 0.005)
    m.shellfan(0.055, (0.0, 0.83, 0.0), (0, 0, 0), col2='#c98f7a')
    m.cord((0, 0.95, 0), (0, 0.87, 0), 0.0035, CORD)
    for k, x in enumerate((-0.03, 0.02)):
        m.cord((x, 0.62, 0.02), (x * 1.6, 0.5, 0.03), 0.003, CORD)
        m.ball(0.011, ('#2f8f86', PEARL)[k], 'gloss', (x * 1.6, 0.495, 0.03), seg=6, rings=4)
    m.gem(0.012, (0.0, 0.64, 0.03))
    m.ring(0.024, 0.005, '#fff', 'acc', (0, 0.72, 0), seg=10)
    return m


@item('w_tidecall_3', 'reefcaller_staff')
def _(i):
    u = i == 'reefcaller_staff'
    m = Model(gem='#e0a030', acc=GOLD, glow='#4fe6dc')
    staff_body(m, '#4c6b6a' if u else WOOD['guayacan'], 0.02, 0.003 if u else 0.0, '#2c8a86' if u else CORD, GOLD if u else BRASS, top=0.72)
    rng = random.Random(5 if u else 3)
    m.lathe([(0.02, 0.68), (0.036, 0.72), (0.03, 0.76), (0.02, 0.77)], GOLD, 'metal', 10)
    cols = ('#c8402f', '#d94f7a', '#e27a3c') if u else ('#e2604f',)
    for k, a in enumerate(arc(5 if u else 3, -0.75, 0.75)):
        coral_branch(m, (0.01 * a, 0.73, 0), (math.sin(a), math.cos(a), 0.3 * (-1) ** k), 0.13 if u else 0.14, 0.017, cols[k % len(cols)], 2, rng)
    m.ring(0.03, 0.006, '#fff', 'acc', (0, 0.715, 0), seg=12)
    if u:
        m.ball(0.052, '#fff', 'glow', (0, 0.9, 0.03), seg=10, rings=7)
        for a in range(4):
            m.ring(0.058, 0.004, GOLD, 'metal', (0, 0.9, 0.03), 'z' if a % 2 else 'y', 14, 4)
        for k in range(6):
            m.ball(0.012, PEARL, 'gloss', (0.03 * math.sin(k), 0.55 - 0.035 * k, 0.022 * math.cos(k)), seg=6, rings=4)
    else:
        m.gem(0.02, (0, 0.78, 0.035))
    return m


@item('w_tidecall_4')
def _(i):
    m = Model(gem='#e0573a', acc=GOLD)
    staff_body(m, WOOD['ebony'], 0.02, 0.0, '#2f8f86', GOLD, top=0.7)
    m.conch(0.34, (0, 0.84, 0), (0, 0.3, 0))
    m.wrap(0.62, 0.74, 0.024, (CORD, '#2f8f86'), 0.005)
    for k, x in enumerate((-1, 1)):
        m.shellfan(0.045, (x * 0.05, 0.66, 0.02), (0.2, x * 0.5, x * 2.5), col2='#7ab8b2')
    m.beads([(0.03 * math.sin(a), 0.585, 0.03 * math.cos(a)) for a in arc(9, 0, TAU * 8 / 9)], 0.009, [PEARL, '#2f8f86'])
    m.ring(0.024, 0.006, '#fff', 'acc', (0, 0.61, 0), seg=12)
    m.gem(0.015, (0, 0.68, 0.034))
    return m


@item('w_tidecall_5')
def _(i):
    m = Model(gem='#2fc48c', acc=GOLD, gem_glow=0.8)
    staff_body(m, WOOD['red'], 0.02, 0.0, COTTON, GOLD, top=0.74)
    m.tube([(0.16 * math.sin(a), 0.9 - 0.16 * math.cos(a), 0) for a in arc(18, 0.35, TAU - 0.35)][::-1], lambda t: 0.007 + 0.013 * math.sin(PI * t), GOLD, 'metal', 8)
    m.lathe([(0.02, 0.68), (0.034, 0.71), (0.024, 0.745)], GOLD, 'metal', 10)
    m.ball(0.068, '#fff', 'gem', (0, 0.9, 0), seg=12, rings=8)
    for a in (0, 1, 2, 3):
        t = a * PI / 2 + PI / 4
        m.tube([(0.066 * math.sin(t), 0.9 + 0.066 * math.cos(t), 0), (0.11 * math.sin(t), 0.9 + 0.11 * math.cos(t), 0), (0.15 * math.sin(t), 0.9 + 0.15 * math.cos(t), 0)], 0.006, GOLD, 'metal', 5)
    for x in (-1, 1):
        for k in range(4):
            m.blade([(0, 0, 0.004), (0.03, 0, 0.018), (0.07, 0, 0.012), (0.1, 0, 0)], 0.004, '#3f9a4d', 'soft', (x * 0.02, 0.42 + 0.06 * k, 0.012), (0.2, 0, -x * 0.9))
    m.tube([(0.024 * math.sin(a), 0.38 + a * 0.021, 0.024 * math.cos(a)) for a in arc(26, 0, 14)], 0.004, '#4f7d3a', 'soft', 5)
    plumes(m, (0, 0.73, 0.0), 4, 0.2, 0.02, (PEARL, '#2fa57f'), (CRIM, GOLD), 1.5)
    m.ring(0.028, 0.006, '#fff', 'acc', (0, 0.7, 0), seg=12)
    return m


@item('hurakan_spindle')
def _(i):
    m = Model(gem='#8fd8ff', acc='#c7d7e6', glow='#7fd4ff')
    staff_body(m, '#2c3a52', 0.019, 0.0, '#8fa6bd', '#aab6c3', top=0.8)
    c = (0, 0.94, 0)
    for h in (0, PI):  # the two S arms of the storm sign
        P = [(c[0] + (0.02 + 0.055 * a) * math.cos(a + h), c[1] + (0.02 + 0.055 * a) * math.sin(a + h), 0) for a in arc(18, 0.6, 3.9)]
        m.tube(P, lambda t: 0.021 * (1 - 0.86 * t) + 0.002, '#aab9cc', 'metal', 7)
        m.tube([(x, y, 0.016) for x, y, _ in P[2:-3]], 0.004, '#fff', 'glow', 4)
    m.ball(0.046, '#fff', 'glow', c, seg=10, rings=7)
    m.ring(0.056, 0.008, '#dfe8f2', 'metal', c, 'z', 16)
    for k in range(3):
        m.tube([(0.034 * math.sin(a * 2 + k * TAU / 3), 0.46 + a * 0.09, 0.034 * math.cos(a * 2 + k * TAU / 3)) for a in arc(14, 0, 3.4)], 0.005, ('#aab9cc', '#5f7ba0', '#dfe8f2')[k], 'metal', 5)
    m.ring(0.026, 0.006, '#fff', 'acc', (0, 0.44, 0), seg=12)
    return m


@item('u2_drownedchoir')
def _(i):
    m = Model(gem='#6fd0b0', acc='#7d8f86', glow='#6ff0c4', glow_power=1.6)
    staff_body(m, '#2b332f', 0.021, 0.005, '#465c4c', '#6d7f78', top=0.74)
    for k, a in enumerate((0, 2.1, -2.1)):
        with m.at((0.062 * math.sin(a), 0.83 + 0.05 * (k == 0), 0.062 * math.cos(a)), (0, a, 0)):
            m.face(0.12, 0.17, 0.09, '#cdd3c4', 'glow', mouth='#141a17', cls='soft')
    for k in range(9):
        a = k * 0.7
        m.tube([(0.05 * math.sin(a), 0.76, 0.05 * math.cos(a)), (0.075 * math.sin(a + 0.3), 0.66, 0.075 * math.cos(a + 0.3)), (0.05 * math.sin(a), 0.54 - 0.02 * (k % 3), 0.05 * math.cos(a))], [0.012, 0.01, 0.002], ('#3f5a3a', '#2e4a3c', '#58703f')[k % 3], 'soft', 5, flat=0.35)
    m.lathe([(0.02, 0.7), (0.05, 0.75), (0.055, 0.78), (0.03, 0.8)], '#7d8f86', 'metal', 12)
    m.cone(0.045, 0.12, '#6d7f78', 'metal', (0, 0.9, 0), seg=8)
    m.ring(0.026, 0.006, '#fff', 'acc', (0, 0.68, 0), seg=12)
    return m


# ---------- macanas (mounted upright; y -0.54..0.81) ----------
def paddle(m, wood, w=0.062, y0=0.12, y1=0.74, d=0.034, grip=LEATHER, cap=BRASS, cls='soft'):
    m.tube([(0, y, 0) for y in (-0.46, -0.3, 0, 0.16)], [0.02, 0.018, 0.019, 0.024], wood, cls, 8)
    o = [(-0.024, y0), (-w * 0.9, y0 + 0.12), (-w, (y0 + y1) / 2), (-w * 1.06, y1 - 0.08), (-w * 0.6, y1), (w * 0.6, y1), (w * 1.06, y1 - 0.08), (w, (y0 + y1) / 2), (w * 0.9, y0 + 0.12), (0.024, y0)]
    m.plate(o, d, wood, cls, bevel=0.45)
    m.wrap(-0.34, -0.08, 0.019, grip, 0.0055)
    m.lathe([(0, -0.52), (0.026, -0.5), (0.032, -0.475), (0.02, -0.45)], cap, 'metal', 10)


def teeth(m, w, y0, y1, n, col=OBS, L=0.04, h=None, cls='gloss', jag=0.0):
    h = h or (y1 - y0) / n * 0.94
    for k in range(n):
        y = y0 + (y1 - y0) * (k + 0.5) / n
        for s in (-1, 1):
            q = L * (1 + jag * ((k * 7 + (s > 0) * 3) % 5 - 2) / 4)
            m.plate([(0, -h / 2), (q * 0.75, -h * 0.42), (q, 0), (q * 0.7, h * 0.44), (0, h / 2)], 0.013, col, cls, (s * w, y, 0), (0, 0 if s > 0 else PI, 0), bevel=0.8)


@item('w_macana_2')
def _(i):
    m = Model(gem='#3fa9d8', acc=COPPER)
    paddle(m, WOOD['iron'], 0.058, d=0.05)
    for s in (-1, 1):
        m.plate([(-0.03, 0), (0, 0.07), (0.03, 0), (0, -0.07)], 0.012, '#5a3a26', 'soft', (0, 0.46, s * 0.026), bevel=0.3)
        for y in (0.3, 0.6):
            m.spiral((0, y, s * 0.028), 0.035, 0.005, '#7a5437', 'soft', 1.7)
    m.plate([(-0.08, 0), (0, 0.1), (0.08, 0), (0.05, -0.05), (-0.05, -0.05)], 0.055, WOOD['iron'], 'soft', (0, 0.76, 0), bevel=0.4)
    for y in (0.17, 0.69):
        m.ring(0.05 if y > 0.5 else 0.034, 0.007, '#fff', 'acc', (0, y, 0), seg=14, sz=0.62)
    m.gem(0.016, (0, 0.46, 0.036))
    return m


@item('w_macana_3')
def _(i):
    m = Model(gem='#e0a030', acc=BRASS)
    paddle(m, WOOD['guayacan'], 0.05)
    teeth(m, 0.05, 0.22, 0.72, 5, OBS, 0.052)
    for s in (-1, 1):
        for k in range(4):
            m.plate([(-0.028, -0.02), (0, 0.012), (0.028, -0.02), (0, 0.03)], 0.006, '#d8b98a', 'soft', (0, 0.3 + 0.09 * k, s * 0.018))
        m.gem(0.018, (0, 0.67, s * 0.019), (0, 0 if s > 0 else PI, 0))
    m.wrap(0.12, 0.18, 0.027, '#a03a2c', 0.006)
    m.ring(0.03, 0.006, '#fff', 'acc', (0, 0.1, 0), seg=12)
    m.blade([(0, 0, 0.05), (0.05, 0, 0.032), (0.11, 0, 0)], 0.014, OBS, 'gloss', (0, 0.73, 0))
    return m


@item('w_macana_4')
def _(i):
    m = Model(gem='#e0573a', acc=GOLD)
    paddle(m, WOOD['ebony'], 0.056)
    teeth(m, 0.056, 0.24, 0.7, 4, '#20283a', 0.05)
    for y, w in ((0.2, 0.05), (0.36, 0.06), (0.52, 0.062), (0.68, 0.064)):
        m.box(w * 2.1, 0.026, 0.046, GOLD, 'metal', (0, y, 0))
        for x in (-1, 1):
            m.ball(0.007, '#fff', 'acc', (x * w * 0.6, y, 0.024), seg=6, rings=4)
            m.ball(0.007, '#fff', 'acc', (x * w * 0.6, y, -0.024), seg=6, rings=4)
    for s in (0, PI):
        with m.at(r=(0, s, 0)):
            m.set_gem(0.02, (0, 0.44, 0.02))
            m.spiral((0, 0.6, 0.019), 0.024, 0.004, GOLD)
            m.spiral((0, 0.28, 0.019), 0.024, 0.004, GOLD)
    m.plate(oval(0.05, 0.035, 12), 0.04, GOLD, 'metal', (0, 0.755, 0))
    return m


@item('w_macana_5', 'm_sunbreaker')
def _(i):
    u = i == 'm_sunbreaker'
    m = Model(gem='#ffd24c', acc=GOLD, glow='#ffb02e', glow_power=3)
    if u:
        m.tube([(0, y, 0) for y in (-0.46, -0.2, 0.1, 0.4)], [0.021, 0.02, 0.022, 0.03], '#3a1a12', 'soft', 8)
        m.wrap(-0.34, -0.08, 0.021, (GOLD, '#7a2016'), 0.0055)
        m.lathe([(0, -0.54), (0.03, -0.51), (0.034, -0.48), (0.02, -0.45)], GOLD, 'metal', 10)
        m.plate(star(0.2, 0.135, 12), 0.03, GOLD, 'metal', (0, 0.58, 0), bevel=0.5)
        for s in (0, PI):
            with m.at((0, 0.58, 0), (0, s, 0)):
                m.ring(0.105, 0.012, '#c9852c', 'metal', (0, 0, 0.018), 'z', 24)
                m.ball(0.075, '#fff', 'glow', (0, 0, 0.008), (1, 1, 0.45), 14, 7)
                for k in range(3):  # the disc is cracked and burns inside
                    a = 0.9 + k * 2.2
                    m.tube([(0.08 * math.cos(a), 0.08 * math.sin(a), 0.018), (0.12 * math.cos(a + 0.12), 0.12 * math.sin(a + 0.12), 0.019), (0.165 * math.cos(a - 0.05), 0.165 * math.sin(a - 0.05), 0.012)], [0.007, 0.005, 0.002], '#fff', 'glow', 4)
        for k in range(12):
            a = TAU * k / 12
            if abs(math.sin(a / 2)) > 0.99:
                continue
            m.blade([(0, 0, 0.022), (0.05, 0, 0.016), (0.09 if k % 2 else 0.13, 0, 0)], 0.01, OBS, 'gloss', (0.15 * math.sin(a), 0.58 + 0.15 * math.cos(a), 0), (0, 0, -a))
        for y in (0.2, 0.3):
            m.ring(0.028, 0.008, '#fff', 'acc', (0, y, 0), seg=12)
        plumes(m, (0, 0.2, 0), 3, 0.16, 0.017, ('#c8402f', '#ef9a2d'), (GOLD, '#c8402f'), 0.9)
        return m
    paddle(m, '#5a2417', 0.056, y1=0.66)
    teeth(m, 0.056, 0.22, 0.62, 4, OBS, 0.056, jag=0.4)
    for s in (0, PI):
        with m.at((0, 0.72, 0), (0, s, 0)):
            m.face(0.15, 0.17, 0.08, GOLD, 'gem', (0, 0, 0.004), cls='metal', mouth='#3a1a12', teeth=PEARL)
        with m.at(r=(0, s, 0)):
            m.set_gem(0.02, (0, 0.44, 0.019))
            for y in (0.32, 0.54):
                m.spiral((0, y, 0.019), 0.03, 0.005, GOLD)
    for k, a in enumerate(arc(7, -0.95, 0.95)):
        m.feather((0.07 * math.sin(a), 0.77 + 0.03 * math.cos(a), 0), (math.sin(a), math.cos(a), 0), 0.17 - 0.03 * abs(a), 0.02, ('#c8402f', '#1f8f7a', '#e0a030')[k % 3], GOLD)
    m.ring(0.032, 0.007, '#fff', 'acc', (0, 0.12, 0), seg=12)
    return m


@item('undertow_blade')
def _(i):
    m = Model(gem='#36d6d0', acc='#8fd4cf', glow='#36e0d6', glow_power=1.8)
    m.tube([(0, y, 0) for y in (-0.44, -0.2, 0.08)], [0.019, 0.018, 0.022], '#22353a', 'soft', 8)
    m.wrap(-0.34, -0.06, 0.019, '#2c7f86', 0.0055)
    o = [(-0.03, 0.05), (0.03, 0.05), (0.075, 0.2), (0.1, 0.4), (0.085, 0.58), (0.03, 0.74), (-0.06, 0.82), (-0.02, 0.7), (0.0, 0.56), (-0.005, 0.4), (-0.03, 0.22)]
    m.plate(o, 0.034, '#1d3f48', 'gloss', bevel=0.35)
    P = [(0.036, 0.06), (0.082, 0.2), (0.108, 0.4), (0.093, 0.58), (0.036, 0.745), (-0.056, 0.825)]
    m.tube([(x, y, 0) for x, y in P], 0.009, '#fff', 'glow', 5)
    for k in range(5):  # wave crests down the edge
        x, y = [(0.09, 0.2), (0.112, 0.31), (0.115, 0.42), (0.102, 0.54), (0.07, 0.65)][k]
        m.plate([(0, -0.045), (0.04, -0.01), (0.05, 0.035), (0.02, 0.015), (0, 0.04)], 0.014, '#7fd8d4', 'gloss', (x - 0.008, y, 0), (0, 0, 0.1 * k), bevel=0.7)
    for s in (0.019, -0.019):
        for y, q in ((0.2, 0.03), (0.38, 0.036), (0.56, 0.028)):
            m.spiral((0.035, y, s), q, 0.004, '#bfeae6', 'gloss', 1.6)
    m.lathe([(0, -0.5), (0.03, -0.47), (0.02, -0.43)], '#9fb7ba', 'metal', 10)
    m.ring(0.03, 0.008, '#fff', 'acc', (0, 0.05, 0), seg=12)
    m.gem(0.018, (0, 0.05, 0.03))
    return m


@item('jawbreaker_macana')
def _(i):
    m = Model(gem='#d43c30', acc=IRON)
    m.tube([(0, y, 0) for y in (-0.46, -0.2, 0.1, 0.3)], [0.02, 0.019, 0.022, 0.03], WOOD['iron'], 'soft', 8)
    m.wrap(-0.34, -0.08, 0.02, '#7a2a20', 0.0055)
    m.lathe([(0, -0.51), (0.028, -0.48), (0.02, -0.44)], IRON, 'metal', 10)
    for s in (-1, 1):  # a great jawbone, hinge up, lashed to the shaft
        m.tube([(0, 0.2, 0), (s * 0.07, 0.28, 0), (s * 0.1, 0.44, 0), (s * 0.095, 0.6, 0), (s * 0.13, 0.74, 0)], [0.03, 0.032, 0.03, 0.028, 0.02], BONE, 'soft', 7, flat=0.7)
        for k in range(6):
            y = 0.32 + 0.062 * k
            m.cone(0.014, 0.05 + 0.012 * (k % 2), '#fbf5e4', 'gloss', (s * (0.115 - 0.002 * k), y, 0), (0, 0, -s * 1.45), 6)
        m.ball(0.026, BONE, 'soft', (s * 0.135, 0.75, 0), seg=8, rings=5)
    m.plate([(-0.055, 0), (-0.03, 0.3), (0, 0.36), (0.03, 0.3), (0.055, 0)], 0.045, WOOD['iron'], 'soft', (0, 0.3, 0))
    for y in (0.24, 0.42, 0.58):
        m.box(0.2 if y > 0.3 else 0.12, 0.018, 0.06, LEATHER, 'soft', (0, y, 0), (0, 0, 0.12 * (1 if y > 0.5 else -1)))
    m.gem(0.02, (0, 0.5, 0.026))
    for s in (-1, 1):
        m.cone(0.02, 0.09, IRON, 'metal', (s * 0.03, 0.66, 0), (0, 0, -s * 0.35), 6)
    m.ring(0.034, 0.007, '#fff', 'acc', (0, 0.16, 0), seg=12)
    return m


@item('ceiba_heartmaul')
def _(i):
    m = Model(gem='#7bd65a', acc='#a98a4a', glow='#a6f06a', glow_power=1.4)
    shaft(m, -0.46, 0.3, 0.022, WOOD['ceiba'], 0.003, 1.2, 4)
    m.wrap(-0.34, -0.08, 0.023, '#4f6b34', 0.0055)
    m.lathe([(0.03, 0.26), (0.085, 0.33), (0.105, 0.45), (0.1, 0.6), (0.115, 0.72), (0.09, 0.76), (0, 0.765)], lambda v: mix('#7c6a4e', '#a08a66', 0.5 + 0.5 * math.sin(v[1] * 60 + math.atan2(v[0], v[2]) * 3)), 'soft', 12)
    rng = random.Random(2)
    for k in range(22):  # ceiba thorns
        a, y = k * 2.4, 0.36 + 0.34 * ((k * 0.618) % 1)
        with m.at(along((0.1 * math.sin(a), y, 0.1 * math.cos(a)), (math.sin(a), 0.15, math.cos(a)))):
            m.cone(0.017, 0.05, '#5d4c38', seg=5)
    m.ball(0.05, '#fff', 'glow', (0, 0.54, 0.075), (1, 1.4, 0.6), 10, 6)
    for a in (-0.7, 0.7, 2.4, 3.9):
        m.tube([(0.045 * math.sin(a), 0.54 + 0.06 * math.cos(a), 0.095), (0.07 * math.sin(a), 0.54 + 0.12 * math.cos(a), 0.09), (0.09 * math.sin(a * 1.1), 0.54 + 0.17 * math.cos(a), 0.06)], [0.006, 0.004, 0.002], '#fff', 'glow', 4)
    for k in range(6):
        a = k * TAU / 6
        m.blade([(0, 0, 0.004), (0.05, 0, 0.024), (0.1, 0, 0.012), (0.13, 0, 0)], 0.004, '#4f8f3c', 'soft', (0.05 * math.sin(a), 0.75, 0.05 * math.cos(a)), (0.9 * math.cos(a), 0, -0.9 * math.sin(a)))
    m.ring(0.034, 0.008, '#fff', 'acc', (0, 0.25, 0), seg=12)
    m.lathe([(0, -0.51), (0.03, -0.48), (0.02, -0.44)], '#5d4c38', 'soft', 10)
    return m


@item('u2_heartwood')
def _(i):
    m = Model(gem='#ff9a2e', acc=COPPER, glow='#ffa23a', glow_power=1.8)
    paddle(m, '#7d3f22', 0.062, d=0.044)
    for s in (0, PI):
        with m.at(r=(0, s, 0)):
            for k, (w, h, c) in enumerate(((0.05, 0.24, '#a8602f'), (0.036, 0.19, '#d08a45'), (0.022, 0.13, '#f0b768'))):
                m.plate(oval(w, h / 1.05, 14), 0.008, c, 'soft', (0, 0.45, 0.022 + 0.004 * k))
            m.ball(0.02, '#fff', 'glow', (0, 0.45, 0.034), (0.8, 3.4, 0.5), 8, 6)
    teeth(m, 0.058, 0.24, 0.68, 6, '#40211a', 0.03, jag=0.5)
    for k in range(7):  # roots grip the shaft, leaves crown the head
        a = k * TAU / 7
        m.tube([(0.05 * math.sin(a), 0.2, 0.03 * math.cos(a)), (0.03 * math.sin(a), 0.1, 0.03 * math.cos(a)), (0.024 * math.sin(a + 0.5), 0.0, 0.024 * math.cos(a + 0.5))], [0.01, 0.008, 0.003], '#5a2f1c', 'soft', 5)
    for x, r in ((-0.05, 0.6), (0, 0), (0.05, -0.6)):
        m.blade([(0, 0, 0.004), (0.04, 0, 0.022), (0.09, 0, 0)], 0.004, '#5f8f3a', 'soft', (x, 0.73, 0), (0, 0, r))
    m.ring(0.03, 0.007, '#fff', 'acc', (0, 0.13, 0), seg=12)
    return m


# ---------- azagayas (spears, y -1.04..1.08) ----------
def spear(m, wood, r=0.0135, wrap=CORD, metal=BRASS, top=0.86, gnarl=0.0):
    shaft(m, -1.0, top, r, wood, gnarl, 0.9, 3, 16)
    butt(m, -1.0, r, metal, 0.06)
    m.wrap(-0.1, 0.12, r * 1.02, wrap, 0.004)
    m.wrap(top - 0.09, top, r * 1.05, wrap, 0.0045)


@item('w_azagaya_2')
def _(i):
    m = Model(gem='#3fa9d8', acc=COPPER)
    spear(m, WOOD['guayacan'])
    m.blade([(0, 0, 0.012), (0.06, 0, 0.022), (0.16, 0, 0.014), (0.24, 0, 0)], 0.01, BONE, 'soft', (0, 0.84, 0))
    for k in range(4):
        for s in (-1, 1):
            m.cone(0.009, 0.06 - 0.007 * k, BONE, 'soft', (s * 0.012, 0.87 + 0.04 * k, 0), (0, 0, s * 2.45), 5)
    m.ring(0.018, 0.005, '#fff', 'acc', (0, 0.755, 0), seg=10)
    plumes(m, (0, 0.74, 0.0), 2, 0.12, 0.014, ('#a8774a', COTTON), spread=0.5)
    m.gem(0.012, (0, 0.8, 0.018))
    return m


@item('w_azagaya_3')
def _(i):
    m = Model(gem='#e0a030', acc=BRASS)
    spear(m, WOOD['red'], wrap='#a03a2c')
    m.blade([(-0.03, 0, 0.012), (0.03, 0, 0.045), (0.1, 0, 0.052), (0.2, 0, 0.034), (0.29, 0, 0)], 0.013, '#5a6472', 'gloss', (0, 0.84, 0))
    for k in range(4):  # knapped notches
        for s in (-1, 1):
            m.plate([(0, -0.02), (0.014, 0), (0, 0.02)], 0.008, '#7e8a99', 'gloss', (s * (0.043 - 0.004 * k), 0.88 + 0.045 * k, 0), (0, 0 if s > 0 else PI, 0))
    m.wrap(0.79, 0.87, 0.016, (CORD, '#a03a2c'), 0.005)
    m.ring(0.018, 0.005, '#fff', 'acc', (0, 0.75, 0), seg=10)
    plumes(m, (0, 0.74, 0.0), 3, 0.15, 0.016, ('#c8402f', '#e0a030', '#1f8f7a'), (OBS, OBS, OBS), 0.9)
    m.gem(0.013, (0, 0.83, 0.02))
    return m


@item('w_azagaya_4')
def _(i):
    m = Model(gem='#e0573a', acc='#8fa9b5')
    spear(m, '#33444c', wrap='#6d8f8b', metal='#8fa9b5')
    m.blade([(-0.02, 0, 0.012), (0.03, 0, 0.026), (0.14, 0, 0.026), (0.3, 0, 0.012), (0.36, 0, 0)], 0.013, '#a9bcc4', 'metal', (0, 0.82, 0))
    for k in range(6):  # stingray-spine serration
        for s in (-1, 1):
            m.cone(0.007, 0.034, '#dfe8ea', 'gloss', (s * 0.022, 0.87 + 0.032 * k, 0), (0, 0, s * 2.3), 5)
    for s in (-1, 1):
        m.tube([(0, 0.8, 0), (s * 0.05, 0.83, 0), (s * 0.075, 0.9, 0), (s * 0.065, 0.96, 0)], [0.01, 0.01, 0.007, 0.001], '#8fa9b5', 'metal', 6)
    m.beads([(0.02 * math.sin(a), 0.72, 0.02 * math.cos(a)) for a in arc(7, 0, TAU * 6 / 7)], 0.007, ['#1f7f86', PEARL])
    m.ring(0.019, 0.005, '#fff', 'acc', (0, 0.76, 0), seg=10)
    m.gem(0.013, (0, 0.81, 0.02))
    return m


@item('w_azagaya_5')
def _(i):
    m = Model(gem='#ffd24c', acc=GOLD)
    spear(m, WOOD['ebony'], wrap='#66408c', metal=GOLD)
    m.blade([(-0.02, 0, 0.012), (0.03, 0, 0.05), (0.09, 0, 0.044), (0.13, 0, 0.034), (0.24, 0, 0.026), (0.34, 0, 0)], 0.014, '#f4e6d6', 'gloss', (0, 0.83, 0))
    m.tube([(0, 0.86, 0.013), (0, 1.0, 0.014), (0, 1.12, 0.006)], [0.005, 0.004, 0.001], GOLD, 'metal', 4)
    m.tube([(0, 0.86, -0.013), (0, 1.0, -0.014), (0, 1.12, -0.006)], [0.005, 0.004, 0.001], GOLD, 'metal', 4)
    for s in (-1, 1):
        m.shellfan(0.045, (s * 0.034, 0.8, 0), (0, 0 if s > 0 else 0, -s * 1.15), col='#f1d9e4', col2='#8a5aa8')
    m.lathe([(0.014, 0.74), (0.022, 0.76), (0.02, 0.8), (0.026, 0.82), (0.014, 0.85)], GOLD, 'metal', 10)
    m.ring(0.024, 0.005, '#fff', 'acc', (0, 0.735, 0), seg=10)
    plumes(m, (0, 0.73, 0.0), 4, 0.17, 0.016, ('#66408c', PEARL, '#1f8f7a'), (GOLD,), 1.1)
    m.gem(0.015, (0, 0.8, 0.024))
    return m


@item('hutia_fang_azagaya')
def _(i):
    m = Model(gem='#d8452f', acc=COPPER)
    spear(m, WOOD['guayacan'], wrap='#7b5a3a', metal=COPPER, gnarl=0.002)
    for s in (-1, 1):  # two long gnawing teeth side by side
        m.tube([(s * 0.012, 0.8, 0), (s * 0.03, 0.9, 0.006), (s * 0.027, 1.02, 0.0), (s * 0.01, 1.13, -0.03)], [0.016, 0.019, 0.015, 0.001], lambda v: mix('#e39a3a', '#f8eccb', (v[1] - 0.82) / 0.2), 'gloss', 7)
    for k in range(18):  # a ruff of hutia fur
        a = k * TAU / 18
        with m.at(along((0.013 * math.sin(a), 0.82, 0.013 * math.cos(a)), (0.6 * math.sin(a), -1, 0.6 * math.cos(a)))):
            m.cone(0.012, 0.075 + 0.02 * (k % 3), ('#6b4a30', '#8c6846', '#4d3423')[k % 3], seg=4)
    m.wrap(0.79, 0.86, 0.02, '#a03a2c', 0.005)
    m.ring(0.02, 0.005, '#fff', 'acc', (0, 0.72, 0), seg=10)
    m.gem(0.014, (0, 0.825, 0.026))
    for x in (-1, 1):
        m.cord((x * 0.01, 0.7, 0.01), (x * 0.04, 0.6, 0.02), 0.0025, CORD)
        m.cone(0.007, 0.03, BONE, 'gloss', (x * 0.04, 0.605, 0.02), (PI, 0, 0), 5)
    return m


@item('wavepiercer_azagaya')
def _(i):
    m = Model(gem='#4fe0ea', acc='#cfe6ea', glow='#5fe8f0', glow_power=1.7)
    spear(m, '#1f4f5a', wrap='#cfe6ea', metal='#cfe6ea', top=0.8)
    m.blade([(0, 0, 0.012), (0.07, 0, 0.022), (0.24, 0, 0.018), (0.36, 0, 0)], 0.013, '#dff4f4', 'gloss', (0, 0.78, 0))
    m.tube([(0, 0.82, 0.014), (0, 1.0, 0.014), (0, 1.1, 0.004)], [0.005, 0.005, 0.001], '#fff', 'glow', 4)
    m.tube([(0, 0.82, -0.014), (0, 1.0, -0.014), (0, 1.1, -0.004)], [0.005, 0.005, 0.001], '#fff', 'glow', 4)
    for s in (-1, 1):  # two breaking waves as the outer tines
        m.tube([(0, 0.76, 0), (s * 0.07, 0.78, 0), (s * 0.1, 0.87, 0), (s * 0.075, 0.95, 0), (s * 0.035, 0.94, 0), (s * 0.04, 0.9, 0)], [0.014, 0.018, 0.016, 0.012, 0.007, 0.001], '#58b7c0', 'gloss', 7, flat=0.7)
        m.tube([(s * 0.108, 0.84, 0), (s * 0.12, 0.92, 0), (s * 0.095, 1.0, 0)], [0.009, 0.008, 0.001], '#dff4f4', 'gloss', 5)
    m.lathe([(0.013, 0.69), (0.024, 0.72), (0.028, 0.77), (0.014, 0.8)], '#cfe6ea', 'metal', 10)
    m.beads([(0.024 * math.sin(a), 0.68, 0.024 * math.cos(a)) for a in arc(8, 0, TAU * 7 / 8)], 0.007, PEARL)
    m.ring(0.02, 0.005, '#fff', 'acc', (0, 0.66, 0), seg=10)
    m.gem(0.016, (0, 0.745, 0.028))
    return m


@item('u2_longshadow')
def _(i):
    m = Model(gem='#9a6bff', acc='#5c5470', glow='#a07bff', glow_power=1.8)
    spear(m, '#1b1822', wrap='#3d3350', metal='#5c5470', top=0.74)
    m.blade([(-0.04, 0, 0.012), (0.04, 0, 0.034), (0.1, 0, 0.02), (0.3, 0, 0.024), (0.5, 0, 0)], 0.013, '#0e0c14', 'gloss', (0, 0.72, 0))
    m.tube([(0, 0.8, 0.013), (0, 1.0, 0.013), (0, 1.16, 0.005)], [0.004, 0.004, 0.001], '#fff', 'glow', 4)
    m.tube([(0, 0.8, -0.013), (0, 1.0, -0.013), (0, 1.16, -0.005)], [0.004, 0.004, 0.001], '#fff', 'glow', 4)
    for s in (-1, 1):
        m.tube([(0, 0.72, 0), (s * 0.06, 0.7, 0), (s * 0.1, 0.62, 0), (s * 0.11, 0.52, 0)], [0.012, 0.012, 0.008, 0.001], '#1b1822', 'gloss', 6)
    for k in range(5):  # torn shadow-cloth pennant
        m.tube([(0.012 * (k - 2), 0.68, 0.012), (0.02 * (k - 2) + 0.01, 0.55, 0.03), (0.016 * (k - 2) - 0.01, 0.4 - 0.03 * (k % 3), 0.02)], [0.012, 0.013, 0.002], ('#2c2340', '#3d3350')[k % 2], 'soft', 5, flat=0.2)
    m.ring(0.02, 0.006, '#fff', 'acc', (0, 0.7, 0), seg=10)
    m.gem(0.016, (0, 0.73, 0.02))
    return m


# ---------- bows (limbs along Y, string at +Z, the arrow to -Z; y -0.75..0.83) ----------
def bow(m, wood, H=0.72, belly=0.16, r=0.017, tip=None, tipcls='soft', recurve=0.0, string='#efe6d2', grip=LEATHER, limb=None, arrow=BONE, flat=1.0, cls='soft', fletch=('#c8402f', PEARL)):
    P = []
    for t in arc(21, -1, 1):
        z = -belly * (1 - abs(t) ** 1.8) - (recurve * max(0, abs(t) - 0.72) / 0.28 if recurve else 0)
        P.append((0, H * t, z + 0.04))
    m.tube(P, lambda t: r * (0.42 + 0.72 * (1 - abs(2 * t - 1) ** 1.6)), limb or wood, cls, 8, flat=flat, up=(0, 0, 1))
    ends = P[0], P[-1]
    if tip:
        for e, s in ((P[0], -1), (P[-1], 1)):
            m.cone(r * 0.62, 0.1, tip, tipcls, (e[0], e[1] - s * 0.03, e[2]), (0.35 * s if s > 0 else PI - 0.35, 0, 0), 7)
    nock = (0, 0.03, 0.2)
    for e in ends:
        m.tube([e, nock], 0.0022, string, 'soft', 4)
    gz = P[10][2]
    m.wrap(-0.07, 0.07, r * 1.12, grip, 0.0052, z=gz)
    m.tube([(0.02, 0.03, 0.2), (0.02, 0.03, -0.42)], 0.0055, WOOD['pale'], 'soft', 5)
    m.blade([(0, 0, 0.012), (0.02, 0, 0.017), (0.08, 0, 0)], 0.006, arrow, 'gloss', (0.02, 0.03, -0.41), (-PI / 2, 0, 0))
    for k in range(3):
        a = k * TAU / 3
        m.plate([(0, 0), (0.03, 0.01), (0.03, 0.08), (0, 0.1)], 0.002, fletch[k % 2], 'soft', (0.02, 0.03, 0.17), (-PI / 2, 0, 0) if k == 0 else (-PI / 2, a, 0))
    return P, gz


@item('w_guayacan_2')
def _(i):
    m = Model(gem='#3fa9d8', acc=COPPER)
    P, gz = bow(m, WOOD['guayacan'])
    for y in (-0.5, -0.32, 0.32, 0.5):
        p = min(P, key=lambda q: abs(q[1] - y))
        m.wrap(p[1] - 0.03, p[1] + 0.03, 0.0135, CORD, 0.0045, z=p[2])
    for y in (-0.09, 0.09):
        m.ring(0.02, 0.0055, '#fff', 'acc', (0, y, gz), seg=10)
    m.gem(0.011, (0.02, 0.1, gz), (0, PI / 2, 0))
    m.cord((0, -0.09, gz), (0.01, -0.22, gz - 0.03), 0.003, CORD)
    m.ball(0.01, TEAL, 'gloss', (0.01, -0.225, gz - 0.03), seg=6, rings=4)
    return m


@item('w_guayacan_3')
def _(i):
    m = Model(gem='#e0a030', acc=BRASS)
    P, gz = bow(m, WOOD['ceiba'], 0.8, 0.13, 0.02, arrow='#5a6472')
    for t in (3, 6, 14, 17):
        p = P[t]
        m.cone(0.007, 0.022, '#6f5436', 'soft', (0, p[1], p[2] - 0.014), (-PI / 2, 0, 0), 5)
        m.cone(0.007, 0.022, '#6f5436', 'soft', (0.013, p[1] + 0.03, p[2]), (0, 0, -PI / 2), 5)
    for s in (-1, 1):
        for k in range(3):
            m.blade([(0, 0, 0.003), (0.03, 0, 0.014), (0.065, 0, 0)], 0.003, '#5f8f3a', 'soft', (0.005 * (k - 1), s * 0.76, P[0][2]), (0.5 * (k - 1), 0, (0 if s > 0 else PI) + 0.6 * (k - 1)))
    m.wrap(0.09, 0.14, 0.023, '#4f6b34', 0.005, z=gz)
    m.wrap(-0.14, -0.09, 0.023, '#4f6b34', 0.005, z=gz)
    for y in (-0.085, 0.085):
        m.ring(0.024, 0.0055, '#fff', 'acc', (0, y, gz), seg=10)
    m.gem(0.014, (0.024, 0.115, gz), (0, PI / 2, 0))
    return m


@item('w_guayacan_4')
def _(i):
    m = Model(gem='#e0573a', acc=GOLD)
    P, gz = bow(m, WOOD['red'], 0.76, 0.17, 0.021, '#efe3c6', 'gloss', recurve=0.07, grip='#2b1c15', arrow=OBS)
    for s in (-1, 1):
        p = P[2] if s < 0 else P[-3]
        m.wrap(p[1] - 0.03, p[1] + 0.03, 0.014, '#2b1c15', 0.005, z=p[2])
        q = P[6] if s < 0 else P[-7]
        m.box(0.012, 0.16, 0.02, '#efe3c6', 'gloss', (0.012, q[1], q[2]), (s * 0.24, 0, 0))
        m.ring(0.025, 0.006, '#fff', 'acc', (0, s * 0.085, gz), seg=10)
        m.gem(0.012, (0.02, q[1], q[2]), (0, PI / 2, 0))
    plumes(m, (0, P[1][1] + 0.05, P[1][2]), 2, 0.13, 0.014, ('#c8402f', PEARL), (OBS, OBS), 0.6)
    return m


@item('w_guayacan_5')
def _(i):
    m = Model(gem='#ffd24c', acc=GOLD)
    P, gz = bow(m, '#2b1c15', 0.8, 0.19, 0.024, GOLD, 'metal', recurve=0.09, grip='#66408c', arrow=GOLD, string='#f6e3a0')
    for s in (-1, 1):
        for k in (3, 5, 7):
            q = P[k] if s < 0 else P[-1 - k]
            m.ring(0.017 + 0.001 * k, 0.006, GOLD, 'metal', (0, q[1], q[2]), seg=10)
        m.plate([(0, 0), (0.05, 0.05), (0.03, 0.15), (0, 0.22), (-0.015, 0.12)], 0.014, GOLD, 'metal', (0, s * 0.1, gz - 0.012), (0, PI / 2, 0) if s > 0 else (PI, PI / 2, 0))
        m.set_gem(0.014, (0.016, s * 0.17, gz - 0.02), (0, PI / 2, 0))
        m.ring(0.029, 0.006, '#fff', 'acc', (0, s * 0.085, gz), seg=10)
    plumes(m, (0, P[1][1] + 0.06, P[1][2]), 3, 0.16, 0.016, ('#66408c', '#1f8f7a', PEARL), (GOLD,), 0.8)
    return m


@item('gavel_solar_shockwave')
def _(i):
    m = Model(gem='#ffd24c', acc=GOLD, glow='#ffb02e', glow_power=2.6)
    P, gz = bow(m, '#6a2a16', 0.72, 0.2, 0.024, GOLD, 'metal', recurve=0.08, grip=GOLD, arrow='#ffcf5c', string='#ffe39a', limb='#8a3a1c')
    with m.at((0, 0, gz - 0.03), (0, PI / 2, 0)):  # a sun disc for a riser, its face to the side
        m.plate(star(0.13, 0.085, 14), 0.026, GOLD, 'metal', bevel=0.4)
        for s in (0, PI):
            with m.at(r=(0, s, 0)):
                m.ball(0.05, '#fff', 'glow', (0, 0, 0.012), (1, 1, 0.45), 12, 6)
                m.ring(0.064, 0.006, '#c9852c', 'metal', (0, 0, 0.014), 'z', 18, 5)
    for s in (-1, 1):
        for k in (4, 6):
            q = P[k] if s < 0 else P[-1 - k]
            m.ring(0.02, 0.007, '#fff', 'acc', (0, q[1], q[2]), seg=10)
            for a in (0, PI):
                m.cone(0.008, 0.05, GOLD, 'metal', (0, q[1], q[2]), (PI / 2 * (1 if a else -1), 0, 0), 5)
    return m


@item('windstring_bow')
def _(i):
    m = Model(gem='#bfe8ff', acc='#c9d6e0', glow='#bfefff', glow_power=2)
    P, gz = bow(m, '#cfc3a8', 0.8, 0.16, 0.018, '#f4f0e4', 'gloss', recurve=0.1, grip='#5b8fa8', string='#ffffff', arrow='#dff2ff', fletch=('#8fc7e0', PEARL))
    for s in (-1, 1):
        for k in range(6):  # each limb is feathered like a wing
            q = P[3 + k] if s < 0 else P[-4 - k]
            m.feather((0, q[1], q[2] + 0.004), (0, s * 0.75, -0.65), 0.17 - 0.012 * k, 0.017, (PEARL, '#d7ebf2')[k % 2], '#6fa9c6', z=(1, 0, 0), curl=-0.05)
    m.tube([(0, y, gz + 0.045 + 0.02 * math.sin(y * 26)) for y in arc(18, -0.3, 0.3)], 0.003, '#fff', 'glow', 4)
    for y in (-0.085, 0.085):
        m.ring(0.024, 0.006, '#fff', 'acc', (0, y, gz), seg=10)
    m.set_gem(0.014, (0.02, 0.11, gz), (0, PI / 2, 0), '#c9d6e0')
    return m


@item('u2_stormguaya')
def _(i):
    m = Model(gem='#7fb8ff', acc='#8796b0', glow='#8ab8ff', glow_power=3)
    P, gz = bow(m, '#2a3044', 0.78, 0.18, 0.024, '#aebbd0', 'metal', recurve=0.06, grip='#8796b0', string='#cfe0ff', arrow='#a9c9ff', fletch=('#4a5a86', '#aebbd0'))
    for s in (-1, 1):  # lightning runs up each limb
        Z = []
        for k in range(8):
            q = P[9 - k] if s < 0 else P[11 + k]
            Z.append((0.016 * (1 if k % 2 else -1), q[1], q[2] - 0.022 - 0.004 * (k % 2)))
        m.tube(Z, lambda t: 0.006 * (1 - 0.7 * t), '#fff', 'glow', 4)
        for k in (4, 7):
            q = P[k] if s < 0 else P[-1 - k]
            m.tube([(0, q[1], q[2]), (0, q[1] + s * 0.05, q[2] - 0.05), (0, q[1] + s * 0.02, q[2] - 0.075), (0, q[1] + s * 0.08, q[2] - 0.13)], [0.012, 0.01, 0.007, 0.001], '#aebbd0', 'metal', 5)
        m.ring(0.03, 0.006, '#fff', 'acc', (0, s * 0.085, gz), seg=10)
    m.set_gem(0.016, (0.024, 0.0, gz - 0.004), (0, PI / 2, 0), '#aebbd0')
    return m


# ---------- pedernales (daggers, y -0.21..0.43) ----------
def dagger(m, secs, col, th=0.014, hilt=BONE, wrap=CRIM, guard=GOLD, pommel=GOLD, gw=0.07, cls='gloss', gcls='metal', gdrop=0.02):
    m.blade(secs, th, col, cls)
    m.tube([(0, -0.17, 0), (0, -0.08, 0), (0, 0.02, 0)], [0.015, 0.018, 0.017], hilt, 'soft', 8)
    if wrap:
        for y in (-0.14, -0.1, -0.06, -0.02):
            m.ring(0.018, 0.004, wrap, 'soft', (0, y, 0), seg=10, tseg=4)
    if guard:
        m.tube([(-gw, 0.03 - gdrop, 0), (-gw * 0.5, 0.022, 0), (0, 0.02, 0), (gw * 0.5, 0.022, 0), (gw, 0.03 - gdrop, 0)], [0.006, 0.011, 0.014, 0.011, 0.006], guard, gcls, 7)
        for s in (-1, 1):
            m.ball(0.011, guard, gcls, (s * gw, 0.03 - gdrop, 0), seg=7, rings=5)
    if pommel:
        m.ball(0.021, pommel, 'metal', (0, -0.185, 0), (1, 0.85, 1), 9, 6)


LEAF = [(0.02, 0, 0.022), (0.08, 0, 0.036), (0.17, 0, 0.04), (0.28, 0, 0.028), (0.4, 0, 0)]


def flakes(m, secs, th, col, n=5):
    """Knapping scars: small bright facets along both edges."""
    for k in range(n):
        t = (k + 0.8) / (n + 0.6)
        y = secs[0][0] + (secs[-1][0] - secs[0][0]) * t
        a = next(j for j in range(len(secs) - 1) if secs[j + 1][0] >= y)
        q = (y - secs[a][0]) / (secs[a + 1][0] - secs[a][0])
        w, x = secs[a][2] + (secs[a + 1][2] - secs[a][2]) * q, secs[a][1] + (secs[a + 1][1] - secs[a][1]) * q
        for s in (-1, 1):
            m.plate([(-0.35 * w, 0), (0, -0.018), (0.36 * w, 0.002), (0, 0.02)], th * 0.82, col, 'gloss', (x + s * w * 0.62, y, 0), bevel=1.2)


@item('w_pedernal_2')
def _(i):
    m = Model(gem='#3fa9d8', acc=COPPER)
    dagger(m, LEAF, '#8a8074', hilt='#7a4a2a', wrap=CORD, guard=COPPER, pommel=COPPER)
    flakes(m, LEAF, 0.014, '#a89c8c')
    m.gem(0.012, (0, 0.02, 0.014))
    m.ring(0.02, 0.005, '#fff', 'acc', (0, -0.165, 0), seg=10)
    return m


@item('w_pedernal_3')
def _(i):
    S = [(0.02, 0, 0.02), (0.07, 0, 0.042), (0.13, 0, 0.034), (0.26, 0, 0.032), (0.42, 0, 0)]
    m = Model(gem='#e0a030', acc=BRASS)
    dagger(m, S, '#3f6ea8', hilt=WOOD['ebony'], wrap='#c9a14a', guard=BRASS, pommel=BRASS, gdrop=-0.02)
    flakes(m, S, 0.014, '#6fa0d6', 6)
    m.set_gem(0.013, (0, 0.022, 0.014), bezel=BRASS)
    m.ring(0.02, 0.005, '#fff', 'acc', (0, -0.165, 0), seg=10)
    plumes(m, (0, -0.19, 0), 2, 0.08, 0.011, ('#3f6ea8', PEARL), (GOLD,), 0.6)
    return m


@item('w_pedernal_4')
def _(i):
    S = [(0.02, 0, 0.016), (0.1, 0, 0.022), (0.24, 0.004, 0.02), (0.36, 0.01, 0.012), (0.45, 0.016, 0)]
    m = Model(gem='#e0573a', acc='#8a8f9a')
    dagger(m, S, '#4a4a56', 0.011, hilt='#1d1b22', wrap='#5c5470', guard=None, pommel='#8a8f9a')
    m.lathe([(0.017, 0.0), (0.028, 0.012), (0.03, 0.022), (0.016, 0.03)], '#8a8f9a', 'metal', 10, sz=0.6)
    for k in range(3):
        m.ring(0.0045, 0.0022, '#cfd3dc', 'metal', (0.002 + 0.002 * k, 0.12 + 0.08 * k, 0.009), 'z', 8, 4)
    m.tube([(0, -0.19, 0), (0.02, -0.25, 0.004), (-0.01, -0.31, 0.01), (0.015, -0.37, 0.004)], [0.01, 0.012, 0.01, 0.001], '#5c5470', 'soft', 5, flat=0.25)
    m.tube([(0, -0.19, 0), (-0.03, -0.24, 0.01), (-0.035, -0.3, 0.0)], [0.009, 0.01, 0.001], '#3b3448', 'soft', 5, flat=0.25)
    m.gem(0.012, (0, 0.016, 0.019))
    m.ring(0.02, 0.005, '#fff', 'acc', (0, -0.165, 0), seg=10)
    return m


@item('w_pedernal_5')
def _(i):
    S = [(0.02, 0, 0.026), (0.06, 0, 0.044), (0.13, 0, 0.036), (0.22, 0, 0.042), (0.32, 0, 0.026), (0.45, 0, 0)]
    m = Model(gem='#ffd24c', acc=GOLD)
    dagger(m, S, lambda v: mix('#c65a3a', '#ffe0a0', v[1] / 0.4), hilt=PEARL, wrap=GOLD, guard=None, pommel=GOLD)
    flakes(m, S, 0.014, '#ffd59a', 6)
    for k, a in enumerate(arc(7, -1.35, 1.35)):  # a half sun rises behind the guard
        m.cone(0.009, 0.055 if k % 2 else 0.04, GOLD, 'metal', (0.03 * math.sin(a), 0.012 + 0.03 * math.cos(a) * 0.6, 0), (0, 0, -a), 5)
    m.plate(oval(0.045, 0.026, 14), 0.036, GOLD, 'metal', (0, 0.012, 0))
    m.set_gem(0.015, (0, 0.012, 0.019))
    m.ring(0.021, 0.005, '#fff', 'acc', (0, -0.165, 0), seg=10)
    return m


@item('salt_baron_oar')
def _(i):
    m = Model(gem='#bfe0e6', acc='#9a8c74')
    m.tube([(0, -0.2, 0), (0, -0.05, 0), (0, 0.12, 0)], [0.014, 0.0145, 0.016], WOOD['drift'], 'soft', 8)
    m.box(0.09, 0.022, 0.024, WOOD['drift'], 'soft', (0, -0.205, 0))
    m.plate([(-0.016, 0.1), (-0.044, 0.17), (-0.052, 0.32), (-0.034, 0.43), (0.034, 0.43), (0.052, 0.32), (0.044, 0.17), (0.016, 0.1)], 0.02, '#a8957a', 'soft', bevel=0.5)
    m.tube([(-0.038, 0.435, 0), (0.038, 0.435, 0)], 0.007, IRON, 'metal', 6)
    rng = random.Random(4)
    for k in range(22):  # salt crust grows on the blade
        s = rng.choice((-1, 1))
        x, y = s * rng.uniform(0.028, 0.052), rng.uniform(0.18, 0.42)
        m.box(*(rng.uniform(0.01, 0.022) for _ in range(3)), '#f6f7f4', 'gloss', (x, y, rng.uniform(-0.01, 0.01)), (rng.random(), rng.random(), rng.random()), 0.1)
    m.wrap(-0.12, 0.02, 0.0145, '#7c8f94', 0.0045)
    for z in (0.011, -0.011):
        m.ring(0.018, 0.0035, IRON, 'metal', (0, 0.3, z), 'z', 12, 4)
        m.box(0.004, 0.06, 0.004, IRON, 'metal', (0, 0.3, z))
    m.ring(0.019, 0.005, '#fff', 'acc', (0, 0.09, 0), seg=10)
    m.gem(0.012, (0, 0.14, 0.014))
    return m


@item('obsidian_veilblade')
def _(i):
    S = [(0.02, 0, 0.018), (0.08, -0.008, 0.034), (0.18, -0.012, 0.034), (0.3, 0.008, 0.026), (0.4, 0.04, 0.012), (0.46, 0.07, 0)]
    m = Model(gem='#8f7bff', acc='#4a4660', glow='#9b86ff', glow_power=1.5)
    dagger(m, S, '#0f1018', 0.013, hilt='#241f30', wrap='#4a4660', guard='#4a4660', pommel='#4a4660', gdrop=-0.025)
    m.tube([(-0.024, 0.04, 0), (-0.042, 0.12, 0), (-0.044, 0.2, 0), (-0.016, 0.31, 0), (0.03, 0.41, 0), (0.07, 0.462, 0)], [0.003, 0.004, 0.004, 0.004, 0.003, 0.001], '#fff', 'glow', 4)
    for k in range(4):  # the veil
        m.tube([(0.01 * (k - 1.5), 0.005, 0.012), (0.03 * (k - 1.5), -0.1, 0.03), (0.024 * (k - 1.5) + 0.012, -0.2, 0.022), (0.03 * (k - 1.5), -0.29 + 0.02 * (k % 2), 0.03)], [0.006, 0.014, 0.012, 0.001], ('#2c2740', '#3f3860')[k % 2], 'soft', 5, flat=0.18)
    m.set_gem(0.014, (0, 0.02, 0.014), bezel='#4a4660')
    m.ring(0.02, 0.005, '#fff', 'acc', (0, -0.165, 0), seg=10)
    return m


@item('areito_sting')
def _(i):
    S = [(0.02, 0, 0.017), (0.1, 0, 0.021), (0.26, 0, 0.012), (0.44, 0, 0)]
    m = Model(gem='#ff8a3a', acc=GOLD)
    dagger(m, S, '#e8c06a', 0.017, hilt='#a03a2c', wrap=GOLD, guard=None, pommel=None, cls='gloss')
    for k in range(4):
        for s in (-1, 1):
            m.cone(0.006, 0.026, '#b87a2c', 'gloss', (s * 0.016, 0.1 + 0.06 * k, 0), (0, 0, s * 2.4), 5)
    m.lathe([(0, -0.27), (0.034, -0.25), (0.046, -0.215), (0.034, -0.18), (0.016, -0.165)], '#8a5a2c', 'soft', 12)  # a maraca pommel
    for k in range(6):
        a = k * TAU / 6
        m.ball(0.007, GOLD, 'metal', (0.045 * math.sin(a), -0.215, 0.045 * math.cos(a)), seg=6, rings=4)
    m.plate(star(0.055, 0.03, 8), 0.022, GOLD, 'metal', (0, 0.015, 0), bevel=0.5)
    m.set_gem(0.015, (0, 0.015, 0.012))
    for s in (-1, 1):
        m.feather((s * 0.05, 0.01, 0), (s, -0.8, 0), 0.1, 0.014, ('#1f8f7a', '#c8402f')[s > 0], GOLD)
        m.cord((s * 0.045, 0.0, 0.008), (s * 0.05, -0.05, 0.016), 0.002, CORD)
        m.ball(0.009, GOLD, 'metal', (s * 0.05, -0.056, 0.016), seg=7, rings=5)
    m.ring(0.019, 0.005, '#fff', 'acc', (0, -0.155, 0), seg=10)
    return m


@item('u2_sevencuts')
def _(i):
    m = Model(gem='#e23b3b', acc='#b9a07a')
    S = [(0.02, 0, 0.028), (0.4, 0, 0.022), (0.46, 0, 0)]
    dagger(m, S, '#6b625c', 0.012, hilt=BONE, wrap='#7a2018', guard='#4b3a2c', pommel='#4b3a2c', gcls='soft', gw=0.06)
    for k in range(7):  # seven edges, one for each cut
        s = 1 if k % 2 else -1
        q = 0.05 - 0.003 * k
        m.plate([(0, -0.03), (q * 0.8, -0.004), (q, 0.034), (0, 0.022)], 0.016, ('#a59a90', '#857a72')[k % 2], 'gloss', (s * 0.012, 0.06 + 0.051 * k, 0), (0, 0 if s > 0 else PI, 0), bevel=0.9)
        m.box(0.018, 0.004, 0.028, '#a3221c', 'soft', (0, 0.055 + 0.051 * k, 0), (0, 0, 0.5 * s))
    m.gem(0.014, (0, 0.02, 0.014))
    m.ring(0.02, 0.005, '#fff', 'acc', (0, -0.165, 0), seg=10)
    return m


# ---------- atlatls (thrower with a nocked dart, y -0.31..0.72) ----------
def atlatl(m, wood, dart=OBS, metal=BRASS, wrap=CORD, shaftc=WOOD['pale'], fl=('#c8402f', '#e0a030'), w=0.021):
    m.plate([(-w * 0.8, -0.29), (-w, -0.1), (-w * 1.15, 0.12), (-w * 0.8, 0.36), (w * 0.8, 0.36), (w * 1.15, 0.12), (w, -0.1), (w * 0.8, -0.29)], 0.026, wood, 'soft', bevel=0.4)
    m.box(0.012, 0.03, 0.045, metal, 'metal', (0, -0.27, 0.018))  # the spur
    m.tube([(0, -0.25, 0.03), (0, 0.2, 0.026), (0, 0.6, 0.024)], 0.0075, shaftc, 'soft', 6)
    m.blade([(0, 0, 0.01), (0.03, 0, 0.022), (0.13, 0, 0)], 0.009, dart, 'gloss', (0, 0.6, 0.024))
    for k in range(3):
        a = k * TAU / 3
        m.plate([(0.004, 0), (0.026, 0.012), (0.026, 0.09), (0.004, 0.12)], 0.002, fl[k % 2], 'soft', (0, -0.22, 0.03), (0, a, 0))
    for s in (-1, 1):
        m.ring(0.024, 0.0065, metal, 'metal', (s * 0.036, 0.06, 0), 'z', 14, 5)  # finger loops
    m.wrap(-0.04, 0.02, w * 1.1, wrap, 0.0045, sz=0.75)


@item('w_atlatl_2')
def _(i):
    m = Model(gem='#3fa9d8', acc=COPPER)
    atlatl(m, '#a8672f', '#b98a5a', COPPER, '#7a4a2a')
    for k in range(4):
        m.box(0.036, 0.008, 0.004, '#f0cf8a', 'soft', (0, 0.16 + 0.04 * k, 0.0135), (0, 0, 0.3 * (-1) ** k))
    m.gem(0.012, (0, 0.33, 0.012))
    m.ring(0.024, 0.005, '#fff', 'acc', (0, 0.12, 0), seg=12, sz=0.7)
    plumes(m, (0, -0.29, 0), 2, 0.09, 0.012, ('#e0a030', COTTON), spread=0.5)
    return m


def sun(m, p, R, r, n, col=GOLD, d=0.016, glow='gem', rays=None):
    with m.at(p):
        m.plate(star(R, r, n), d, col, 'metal', bevel=0.4)
        for s in (0, PI):
            with m.at(r=(0, s, 0)):
                m.ring(r * 0.72, r * 0.09, mix(col, '#a0561c', 0.4), 'metal', (0, 0, d * 0.5), 'z', 16, 5)
                m.ball(r * 0.5, '#fff', glow, (0, 0, d * 0.35), (1, 1, 0.45), 10, 5)


@item('w_atlatl_3')
def _(i):
    m = Model(gem='#e0a030', acc=BRASS, gem_glow=0.9)
    atlatl(m, WOOD['red'], OBS, BRASS, CRIM)
    sun(m, (0, 0.27, -0.004), 0.085, 0.055, 12, BRASS)
    m.ring(0.025, 0.005, '#fff', 'acc', (0, 0.12, 0), seg=12, sz=0.7)
    for k in range(3):
        m.box(0.034, 0.007, 0.004, '#e8c45a', 'soft', (0, -0.1 - 0.045 * k, 0.0135))
    plumes(m, (0, -0.29, 0), 3, 0.11, 0.013, ('#c8402f', '#e0a030'), (OBS,), 0.8)
    return m


@item('w_atlatl_4')
def _(i):
    m = Model(gem='#e0573a', acc=GOLD)
    atlatl(m, WOOD['ebony'], '#a9bcc4', GOLD, GOLD, w=0.024)
    for y in (-0.2, -0.1, 0.13, 0.33):
        m.box(0.056, 0.022, 0.034, GOLD, 'metal', (0, y, 0))
    for s in (-1, 1):
        m.spiral((s * 0.04, 0.23, 0), 0.034, 0.0055, GOLD, 'metal', 1.7, hand=s)
        m.tube([(s * 0.02, 0.33, 0), (s * 0.05, 0.36, 0), (s * 0.056, 0.42, 0)], [0.009, 0.008, 0.001], GOLD, 'metal', 6)
    m.set_gem(0.016, (0, 0.23, 0.016))
    m.ring(0.029, 0.005, '#fff', 'acc', (0, 0.17, 0), seg=12, sz=0.7)
    plumes(m, (0, -0.29, 0), 3, 0.13, 0.014, ('#1f8f7a', '#c8402f'), (GOLD,), 0.8)
    return m


@item('w_atlatl_5')
def _(i):
    m = Model(gem='#ffd24c', acc=GOLD, gem_glow=1)
    atlatl(m, '#7a4a2a', GOLD, GOLD, '#66408c', w=0.024, fl=('#66408c', GOLD))
    m.shellfan(0.13, (0, 0.25, -0.006), col='#fff0d0', col2='#f0a23a', ribs=9)
    m.shellfan(0.13, (0, 0.25, -0.01), (0, PI, 0), col='#fff0d0', col2='#f0a23a', ribs=9)
    m.set_gem(0.02, (0, 0.2, 0.036))
    for a in arc(7, -1.15, 1.15):
        m.cone(0.007, 0.05, GOLD, 'metal', (0.122 * math.sin(a), 0.19 + 0.13 * math.cos(a), -0.006), (0, 0, -a), 5)
    m.ring(0.029, 0.005, '#fff', 'acc', (0, 0.13, 0), seg=12, sz=0.7)
    for y in (-0.2, -0.1):
        m.box(0.056, 0.018, 0.034, GOLD, 'metal', (0, y, 0))
    plumes(m, (0, -0.29, 0), 4, 0.13, 0.014, ('#66408c', PEARL), (GOLD,), 1.0)
    return m


@item('sunthrower_atlatl')
def _(i):
    m = Model(gem='#ffb340', acc=GOLD, glow='#ff8a1e', glow_power=3)
    atlatl(m, '#3a1a12', '#ffcf5c', GOLD, '#c8402f', w=0.024, fl=('#ff8a1e', '#c8402f'))
    sun(m, (0, 0.27, -0.006), 0.12, 0.07, 9, GOLD, 0.02, 'glow')
    for k in range(9):  # flames lick past the rays
        a = TAU * (k + 0.5) / 9
        m.tube([(0.07 * math.sin(a), 0.27 + 0.07 * math.cos(a), 0), (0.11 * math.sin(a + 0.15), 0.27 + 0.11 * math.cos(a + 0.15), 0.006), (0.15 * math.sin(a), 0.27 + 0.15 * math.cos(a), 0)], [0.012, 0.009, 0.001], '#fff', 'glow', 5)
    m.ring(0.029, 0.006, '#fff', 'acc', (0, 0.13, 0), seg=12, sz=0.7)
    m.set_gem(0.014, (0, -0.1, 0.014))
    return m


@item('noonday_serpent')
def _(i):
    m = Model(gem='#ffd24c', acc=GOLD, glow='#ffe14a', glow_power=2)
    atlatl(m, '#5a3a1a', '#ffe08a', GOLD, '#3f7a3a', w=0.02, fl=('#3f9a4d', GOLD))
    P = [(0.04 * math.sin(a), -0.26 + a * 0.049, 0.036 * math.cos(a) - 0.002) for a in arc(46, 0, 12.6)]
    m.tube(P, lambda t: 0.006 + 0.0115 * min(1, t * 2.4), lambda v: mix('#e8b83a', '#4f9a3a', 0.5 + 0.5 * math.sin(v[1] * 120)), 'gloss', 7)
    with m.at((0.0, 0.38, 0.034), (0.3, 0, 0)):  # the head rears beside the dart
        m.ball(0.03, '#e8b83a', 'gloss', (0, 0, 0), (1.15, 1.5, 0.85), 10, 6)
        for s in (-1, 1):
            m.ball(0.0085, '#fff', 'glow', (s * 0.022, 0.012, 0.016), seg=6, rings=4)
            m.cone(0.005, 0.025, PEARL, 'gloss', (s * 0.012, 0.036, 0.008), (0.5, 0, 0), 5)
            m.plate([(0, 0), (0.045, 0.02), (0.05, -0.03), (0.01, -0.03)], 0.006, '#4f9a3a', 'gloss', (s * 0.02, -0.01, -0.004), (0, 0 if s > 0 else PI, 0))
    m.ring(0.026, 0.005, '#fff', 'acc', (0, 0.12, 0), seg=12, sz=0.8)
    m.gem(0.013, (0, 0.32, 0.014))
    return m


@item('u2_noonmaker')
def _(i):
    m = Model(gem='#fff0a0', acc='#f4e2a8', glow='#fff2a8', glow_power=2.6)
    atlatl(m, '#efe3c6', '#fff6cf', GOLD, GOLD, shaftc='#f7e6b0', w=0.022, fl=(PEARL, GOLD))
    for R, y in ((0.1, 0.27), (0.066, 0.27)):
        m.ring(R, 0.0075, GOLD, 'metal', (0, y, 0), 'z', 28, 6)
    for k in range(12):  # a sundial: twelve hours, the gnomon at noon
        a = TAU * k / 12
        m.box(0.007, 0.026, 0.012, '#fff' if k % 3 == 0 else GOLD, 'glow' if k % 3 == 0 else 'metal', (0.083 * math.sin(a), 0.27 + 0.083 * math.cos(a), 0), (0, 0, -a))
    m.blade([(0, 0, 0.012), (0.1, 0, 0.006), (0.15, 0, 0)], 0.007, GOLD, 'metal', (0, 0.27, -0.004))
    m.ball(0.022, '#fff', 'glow', (0, 0.27, 0), seg=10, rings=7)
    m.ring(0.026, 0.006, '#fff', 'acc', (0, 0.13, 0), seg=12, sz=0.7)
    m.set_gem(0.013, (0, -0.1, 0.013))
    return m


# ---------- Toledo sabres (y -0.23..0.92) ----------
def sabre(m, steel=STEEL, hilt=LEATHER, metal=BRASS, wire=GOLD, curve=0.1, w=0.021, L=0.9, basket=1, tip=1.0, edge=None):
    S = []
    for t in arc(14, 0, 1):
        x = -curve * t ** 2.1 + 0.012 * math.sin(PI * t)
        q = w * (1 - 0.12 * t) * (1 if t < 0.8 else max(0, (1 - t) / 0.2) ** 0.6 * tip)
        S.append((0.03 + (L - 0.03) * t, x, q))
    m.blade(S, 0.0075, steel, 'metal')
    for z in (0.0072, -0.0072):  # the fuller
        m.tube([(x + 0.002, y, z * 0.8) for y, x, _ in S[1:9]], 0.0028, shade(steel, 0.55), 'metal', 4)
    m.tube([(0, -0.16, 0.0), (0.004, -0.08, 0), (0, 0.02, 0)], [0.0145, 0.017, 0.015], hilt, 'soft', 8)
    if wire:
        for k in range(6):
            m.ring(0.0165, 0.0022, wire, 'metal', (0.003, -0.14 + 0.027 * k, 0), seg=10, tseg=4)
    m.lathe([(0, -0.215), (0.02, -0.2), (0.024, -0.18), (0.014, -0.155)], metal, 'metal', 10)
    m.tube([(-0.08, 0.035, 0), (-0.045, 0.02, 0), (0, 0.022, 0), (0.05, 0.024, 0), (0.085, 0.01, 0)], [0.01, 0.007, 0.012, 0.007, 0.006], metal, 'metal', 7)
    m.plate(oval(0.034, 0.028, 12), 0.014, metal, 'metal', (0, 0.024, 0), (PI / 2, 0, 0))
    if basket:
        m.tube([(0.082, 0.01, 0), (0.094, -0.05, 0), (0.075, -0.13, 0), (0.02, -0.185, 0)], [0.006, 0.008, 0.007, 0.005], metal, 'metal', 6)
    if basket > 1:
        for s in (-1, 1):
            m.tube([(0.05, 0.02, 0), (0.066, -0.03, s * 0.035), (0.055, -0.1, s * 0.032), (0.02, -0.175, 0)], 0.0045, metal, 'metal', 5)
    return S


@item('w_toledo_2')
def _(i):
    m = Model(gem='#3fa9d8', acc=BRASS)
    sabre(m, '#aab2ba', '#4b2c1a', '#8a7a5a', None)
    m.wrap(-0.14, 0.0, 0.016, '#6b4428', 0.0045)
    m.gem(0.012, (0, 0.024, 0.026))
    m.ring(0.02, 0.0045, '#fff', 'acc', (0, -0.15, 0), seg=10)
    m.cord((0.005, -0.2, 0), (0.03, -0.3, 0.01), 0.003, CRIM)
    m.cone(0.012, 0.05, CRIM, 'soft', (0.03, -0.285, 0.01), (PI, 0, 0), 6)
    return m


@item('w_toledo_3')
def _(i):
    m = Model(gem='#e0a030', acc=BRASS)
    S = sabre(m, STEEL, WOOD['ebony'], BRASS, BRASS, basket=2)
    for z in (0.0066, -0.0066):  # etched vine down the blade
        m.tube([(x + 0.009 * math.sin(k * 1.9), y, z) for k, (y, x, _) in enumerate(S[1:11])], 0.002, '#5a6a7c', 'metal', 4)
        for k, (y, x, _) in enumerate(S[1:9]):
            m.spiral((x - 0.006 * math.sin(k * 1.9), y + 0.02, z), 0.009, 0.0017, '#5a6a7c', 'metal', 1.3, seg=4, step=7)
    m.set_gem(0.013, (0, 0.024, 0.027), bezel=BRASS)
    m.ring(0.02, 0.0045, '#fff', 'acc', (0, -0.15, 0), seg=10)
    return m


@item('w_toledo_4')
def _(i):
    m = Model(gem='#e0573a', acc=GOLD)
    sabre(m, '#cfd9e4', '#7a1f1f', GOLD, GOLD, 0.12, 0.023, basket=2)
    m.sheet(lambda u, v: (0.05 + 0.05 * math.cos((u - 0.5) * 2.6) * math.sin(PI * (0.12 + v * 0.76)), 0.0 - 0.17 * v, 0.048 * math.sin((u - 0.5) * 2.6) * math.sin(PI * (0.12 + v * 0.76))), 6, 5, GOLD, 'metal')
    m.set_gem(0.014, (0.099, -0.085, 0), (0, PI / 2, 0))
    m.ring(0.021, 0.0045, '#fff', 'acc', (0, -0.15, 0), seg=10)
    m.cord((0.0, -0.21, 0), (0.0, -0.27, 0.01), 0.003, GOLD)
    for k in range(5):
        m.cord((0, -0.26, 0.01), (0.012 * (k - 2), -0.34, 0.012), 0.004, GOLD, seg=4, n=3)
    return m


@item('w_toledo_5')
def _(i):
    m = Model(gem='#ffd24c', acc=GOLD)
    S = sabre(m, '#dfe8f2', '#3a2358', GOLD, GOLD, 0.11, 0.024, basket=2)
    for z in (0.007, -0.007):
        m.tube([(x, y, z) for y, x, _ in S[0:7]], 0.0045, GOLD, 'metal', 4)
        for k in (1, 3, 5):
            m.plate(star(0.013, 0.006, 4), 0.004, GOLD, 'metal', (S[k][1], S[k][0] + 0.03, z))
    for s in (-1, 1):  # lions' paws on the quillons, a crown for a pommel
        m.ball(0.015, GOLD, 'metal', (s * 0.085, 0.034 if s < 0 else 0.01, 0), seg=8, rings=6)
    for k in range(6):
        a = k * TAU / 6
        m.cone(0.006, 0.03, GOLD, 'metal', (0.021 * math.sin(a), -0.205, 0.021 * math.cos(a)), (PI + 0.3 * math.cos(a), 0, -0.3 * math.sin(a)), 5)
    m.gem(0.014, (0, -0.215, 0), (PI / 2, 0, 0))
    m.set_gem(0.016, (0, 0.024, 0.027))
    m.ring(0.021, 0.0045, '#fff', 'acc', (0, -0.15, 0), seg=10)
    return m


@item('feintmaster_sabre')
def _(i):
    m = Model(gem='#39d6c0', acc='#c9d3dc', glow='#6ff0e0', glow_power=1.2)
    S = sabre(m, '#e4ecf2', '#20343c', '#c9d3dc', '#c9d3dc', 0.15, 0.015, 0.94, basket=1)
    for off, k in ((0.03, 0.8), (0.055, 0.62)):  # two false edges trail the true one
        m.blade([(y, x + off * (y / 0.9), q * 0.55) for y, x, q in S[2:11]] + [(0.03 + 0.87 * k + 0.12, S[10][1] + off, 0)], 0.003, '#7fcfc8', 'gloss')
    m.plate([(0, 0), (0.06, 0.02), (0.08, 0.07), (0.03, 0.05)], 0.008, '#c9d3dc', 'metal', (0.02, 0.02, 0))
    m.plate([(0, 0), (0.06, 0.02), (0.08, 0.07), (0.03, 0.05)], 0.008, '#c9d3dc', 'metal', (-0.02, 0.02, 0), (0, PI, 0))
    m.tube([(0.0, 0.05, 0.009), (S[8][1], S[8][0], 0.007)], 0.002, '#fff', 'glow', 4)
    m.set_gem(0.014, (0, 0.024, 0.027), bezel='#c9d3dc')
    m.ring(0.02, 0.0045, '#fff', 'acc', (0, -0.15, 0), seg=10)
    return m


@item('hidalgos_bane')
def _(i):
    m = Model(gem='#d43030', acc='#7d6a4a')
    S = sabre(m, '#7f868c', '#1f1512', '#4a4038', None, 0.13, 0.03, 0.86, basket=1)
    for k in range(7):  # a notched, sawn edge
        y, x, q = S[2 + k]
        m.cone(0.011, 0.034, '#aab2b8', 'metal', (x - q * 0.85, y, 0), (0, 0, 1.9), 5, s=(1, 1, 0.45))
    m.wrap(-0.14, 0.0, 0.016, '#8a2b22', 0.0045)
    m.ring(0.03, 0.006, GOLD, 'metal', (0.0, -0.235, 0), 'z', 12, 5)  # a hidalgo's ring for a trophy
    m.ring(0.03, 0.006, GOLD, 'metal', (0.012, -0.275, 0), 'x', 12, 5)
    m.plate([(-0.03, 0.03), (0.03, 0.03), (0.026, -0.02), (0, -0.045), (-0.026, -0.02)], 0.016, '#8a2b22', 'metal', (0, 0.03, 0.022))
    m.gem(0.013, (0, 0.03, 0.033))
    m.ring(0.02, 0.0045, '#fff', 'acc', (0, -0.15, 0), seg=10)
    return m


@item('last_word_sabre')
def _(i):
    m = Model(gem='#ffffff', acc='#d9d2c0', glow='#ffd9a0', glow_power=1.4)
    S = sabre(m, '#f1ede2', '#12100e', '#d9d2c0', '#d9d2c0', 0.07, 0.025, 0.9, basket=0)
    for z in (0.0072, -0.0072):  # a line of script runs the whole blade
        for k in range(14):
            t = k / 13
            y = 0.1 + 0.62 * t
            x = -0.07 * ((y - 0.03) / 0.87) ** 2.1 + 0.012 * math.sin(PI * (y - 0.03) / 0.87)
            m.box(0.012 if k % 3 else 0.018, 0.005, 0.003, '#fff', 'glow', (x, y, z), (0, 0, (0.9, -0.6, 0)[k % 3]), 0.1)
            m.box(0.004, 0.016, 0.003, '#fff', 'glow', (x + 0.005 * (-1) ** k, y + 0.012, z), bevel=0.1)
    m.tube([(-0.1, 0.05, 0), (-0.05, 0.018, 0), (0, 0.024, 0), (0.05, 0.018, 0), (0.1, 0.05, 0)], [0.003, 0.01, 0.013, 0.01, 0.003], '#d9d2c0', 'metal', 7)
    m.feather((0.0, -0.2, 0), (0.35, -1, 0), 0.16, 0.018, '#f3efe6', '#12100e')
    m.set_gem(0.014, (0, 0.026, 0.026), bezel='#d9d2c0')
    m.ring(0.02, 0.0045, '#fff', 'acc', (0, -0.15, 0), seg=10)
    return m


@item('u2_tidecutter')
def _(i):
    m = Model(gem='#2fb8d8', acc='#b9d6da', glow='#4fd8ea', glow_power=1.8)
    S = sabre(m, '#9fd0d6', '#16323c', '#b9d6da', PEARL, 0.17, 0.027, 0.92, basket=0)
    m.tube([(x - q * 0.96, y, 0) for y, x, q in S[:-1]], 0.0035, '#fff', 'glow', 4)
    m.conch(0.13, (0.02, -0.01, 0.0), (0, 0, -1.9), '#e8f2f0', '#5fb7c0')
    m.tube([(0.06, 0.02, 0), (0.1, -0.03, 0), (0.09, -0.12, 0), (0.03, -0.19, 0)], [0.012, 0.011, 0.009, 0.004], '#5fb7c0', 'gloss', 6)
    for k in range(5):
        a = 0.3 + 0.3 * k
        m.ball(0.008, PEARL, 'gloss', (0.102 - 0.006 * k, 0.0 - 0.034 * k, 0.01), seg=6, rings=4)
    m.set_gem(0.015, (0, 0.024, 0.028), bezel='#b9d6da')
    m.ring(0.02, 0.0045, '#fff', 'acc', (0, -0.15, 0), seg=10)
    return m


# ---------- 0.27: uniques from the painted designs ----------
def shard_faces(m, V, F, cols, cls='gloss', c=None, seed=3):
    """Hard-edged faces, one tone each (no shared corners, so nothing smooths over); wound outward from c."""
    rng = random.Random(seed)
    c = Vector(c) if c else sum((Vector(v) for v in V), Vector()) / len(V)
    for f in F:
        P = [Vector(V[k]) for k in f]
        if (P[1] - P[0]).cross(P[2] - P[0]).dot(sum(P, Vector()) / len(P) - c) < 0:
            P = P[::-1]
        m.add(P, [list(range(len(P)))], rng.choice(cols), cls)


def crack_forks(paths, seed, amp=0.011):
    """Each segment broken at its middle so a crack never runs straight."""
    rng = random.Random(seed)
    out = []
    for pts, r in paths:
        q = [pts[0]]
        for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
            q += [((x0 + x1) / 2 + rng.uniform(-amp, amp), (y0 + y1) / 2 + rng.uniform(-amp, amp) * 0.6), (x1, y1)]
        out.append((q, r))
    return out


def crack_lines(m, paths, col='#ffffff', cls='glow', faces=(1, -1)):
    """Cracks lying on what the part already holds: paths = ([(x, y), ...], radius), dropped onto both flat faces."""
    tree = BVHTree.FromPolygons(m.cur[0][:], m.cur[1][:])
    for pts, r in paths:
        for side in faces:
            run = []
            for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
                for i in range(7):
                    x, y = x0 + (x1 - x0) * i / 6, y0 + (y1 - y0) * i / 6
                    hit = tree.ray_cast(Vector((x, y, side)), Vector((0, 0, -side)))[0]
                    if hit:
                        run.append(hit + Vector((0, 0, side * r * 0.4)))
                    elif len(run) > 1:
                        m.tube(run, r, col, cls, 4)
                        run = []
                    else:
                        run = []
            if len(run) > 1:
                m.tube(run, lambda t, r=r: r * (1 - 0.5 * t), col, cls, 4)


def cross_bind(m, y0, y1, r, col, cord):
    """A flat leather winding with two cords crossed over it."""
    m.tube([(0, y, 0) for y in (y0, (y0 + y1) / 2, y1)], r + 0.0024, col, 'soft', 12)
    m.wrap(y0, y1, r, col, 0.0036)
    n = max(8, int((y1 - y0) / 0.008))
    for h in (1, -1):
        m.tube([((r + 0.0055) * math.sin(h * TAU * k * 0.008 / 0.095), y0 + (y1 - y0) * k / n, (r + 0.0055) * math.cos(h * TAU * k * 0.008 / 0.095)) for k in range(n + 1)], 0.0048, cord, 'soft', 5)
    for y in (y0, y1):
        m.ring(r + 0.004, 0.0062, cord, 'soft', (0, y, 0), seg=14, tseg=5)


@item('moonwake_crescent')
def _(i):
    m = Model(gem='#3fd0bc', acc=BRASS)
    wood, dark = '#6e3b28', '#4a2519'
    spine = [(0.018 * math.sin(y * 7.5) * (1 if y < 0.6 else max(0, (0.78 - y) / 0.18)), y, 0) for y in arc(40, -0.5, 0.78)]
    m.tube(spine, lambda t: 0.022 + 0.01 * t, wood, 'soft', 9)
    m.tube([(x + 0.025 * math.cos(y * 22), y, 0.025 * math.sin(y * 22)) for x, y, _z in spine[10:]], 0.012, dark, 'soft', 6)
    m.tube([(0.04 * math.cos(a), 0.3 + a * 0.024, 0.04 * math.sin(a)) for a in arc(64, 0, 19)], lambda t: 0.005 + 0.007 * math.sin(PI * t), '#4f9c84', 'gloss', 6)
    for y in (-0.42, -0.37, -0.32):
        m.ring(0.028, 0.009, CORD, 'soft', (0.018 * math.sin(y * 7.5), y, 0), seg=12, tseg=5)
    m.ring(0.04, 0.019, dark, 'soft', (0.018 * math.sin(-0.5 * 7.5), -0.55, 0), 'z', 16, 7)
    head = M((0, 0.76 * (1 - 1.4), 0), s=1.4)
    m.stack.append(head)
    # the moon: a faceted band of mother-of-pearl, horns up and to the right
    cx, cy, R, N = 0.02, 0.96, 0.2, 14
    V, F = [], []
    for k in range(N + 1):
        t = k / N
        a = math.radians(70 + 282 * t)
        w = 0.004 + 0.1 * math.sin(PI * min(1, max(0, t * 0.96 + 0.02))) ** 0.9
        zig = 1 + 0.035 * (k % 2)
        for r, z in ((R * zig, 0), (R - w * 0.45, 0.026 * math.sin(PI * t) + 0.004), (R - w, 0), (R - w * 0.45, -0.026 * math.sin(PI * t) - 0.004)):
            V.append((cx + r * math.cos(a), cy + r * math.sin(a), z))
    nacre = ['#ffffff', '#fdf3da', '#9fe0d4', '#f2bfd2', '#b9c8f4', '#fff6e6', '#c6f0d0']
    for k in range(N):
        mid = [sum(V[k * 4 + j][q] + V[(k + 1) * 4 + j][q] for j in (1, 3)) / 4 for q in range(3)]
        Q = []
        for j in range(4):
            a, b = k * 4 + j, k * 4 + (j + 1) % 4
            Q += [(a, b, b + 4), (a, b + 4, a + 4)]
        shard_faces(m, V, Q, nacre, 'gloss', mid, seed=k + 5)
    m.tube([(cx + (R + 0.004) * math.cos(a), cy + (R + 0.004) * math.sin(a), 0) for a in arc(24, math.radians(150), math.radians(318))], 0.008, BRASS, 'metal', 6)
    # red coral standing in the hollow, carved wood curling round the moon's foot
    rng = random.Random(11)
    for d, L, rr in (((0.55, 0.8, 0), 0.13, 0.019), ((1, 0.22, 0.1), 0.14, 0.018), ((0.15, 1, -0.1), 0.09, 0.013)):
        coral_branch(m, (0.0, 0.9, 0.008), d, L * 0.8, rr * 1.3, '#d8453c', 2, rng, '#ffab96')
    foot = Vector((0.005, 0.76, 0))
    for sx, sy, R1, R0, z in ((-1, 0.0, 0.1, 0.014, 0.012), (1, 0.01, 0.085, 0.012, 0.014), (-1, -0.07, 0.062, 0.01, -0.012), (1, -0.05, 0.05, 0.009, -0.014)):
        pts = [(foot.x, foot.y + sy - 0.05, z)]
        for k in range(20):
            a = k / 19 * 4.3
            q = R1 * (1 - 0.62 * k / 19)
            pts.append((foot.x + sx * (R1 * 0.95 - q * math.cos(a)), foot.y + sy + 0.03 + q * math.sin(a), z))
        m.tube(pts, lambda t, R0=R0: R0 * 1.35 * (1 - 0.65 * t), '#8a5436', 'soft', 7)
    for p, r in (((0.004, 0.79, 0.032), 0.028), ((0.052, 0.9, 0.022), 0.02), ((-0.022, 0.6, 0.028), 0.016)):
        m.ball(r, '#3fd0bc', 'gloss', p, seg=12, rings=8)
        m.ring(r * 1.02, 0.0045, BRASS, 'metal', p, 'z', 14, 5)
    m.stack.pop()
    m.gem(0.02, (0.004, 0.71, 0.05))
    m.ring(0.036, 0.008, '#fff', 'acc', (0.0, 0.66, 0), seg=14)
    return m


@item('squallglass_macana')
def _(i):
    m = Model(gem='#8fe6ff', acc='#9fb6c8', glow='#63e4ff', glow_power=1.6)
    rng = random.Random(19)
    glass = ['#1c2a40', '#2a4262', '#3d5f86', '#557ea6', '#31496a', '#7da2c2']
    for prof, n, sz, jit in ((((-0.02, 0.012), (0.03, 0.04), (0.16, 0.062), (0.3, 0.09), (0.46, 0.118), (0.62, 0.134), (0.73, 0.102), (0.8, 0.04)), 7, 0.62, 0.16),
                             (((-0.55, 0.01), (-0.52, 0.037), (-0.46, 0.046), (-0.41, 0.024)), 7, 0.85, 0.08)):
        V = []
        for j, (y, r) in enumerate(prof):
            for k in range(n):
                a = TAU * (k + 0.5 * (j % 2)) / n + rng.uniform(-0.15, 0.15)
                q = r * (1 + rng.uniform(-jit, jit))
                V.append((q * math.sin(a), y + rng.uniform(-0.022, 0.022), q * math.cos(a) * sz))
        F = []
        for j in range(len(prof) - 1):
            for k in range(n):
                a, b, c, d = j * n + k, j * n + (k + 1) % n, (j + 1) * n + k, (j + 1) * n + (k + 1) % n
                F += [(a, b, c), (b, d, c)] if j % 2 == 0 else [(a, b, d), (a, d, c)]
        top = len(prof) - 1
        V.append((0.02 if top > 4 else 0, prof[-1][0] + (0.035 if top > 4 else 0.01), 0))
        F += [(top * n + k, top * n + (k + 1) % n, len(V) - 1) for k in range(n)]
        for f in F:  # the axis, not the centroid, says which way is out
            shard_faces(m, V, [f], glass, 'gloss', (0, sum(V[x][1] for x in f) / 3, 0), seed=rng.randrange(999))
    # lightning under the glass
    crack_lines(m, crack_forks([([(0.0, 0.03), (-0.016, 0.14), (0.018, 0.23), (-0.012, 0.33), (0.022, 0.42), (-0.01, 0.53), (0.03, 0.62), (0.008, 0.72), (0.03, 0.79)], 0.0075),
              ([(-0.012, 0.33), (-0.05, 0.4), (-0.062, 0.5), (-0.1, 0.55)], 0.0048),
              ([(0.022, 0.42), (0.062, 0.47), (0.07, 0.56), (0.11, 0.62)], 0.0048),
              ([(-0.01, 0.53), (-0.04, 0.63), (-0.028, 0.7), (-0.062, 0.74)], 0.0042),
              ([(0.018, 0.23), (0.05, 0.28), (0.052, 0.34)], 0.0036),
              ([(0.03, 0.62), (0.072, 0.69)], 0.0032),
                     ([(-0.016, 0.14), (-0.042, 0.22), (-0.066, 0.3)], 0.0032), ([(-0.05, 0.4), (-0.09, 0.43)], 0.0026), ([(0.062, 0.47), (0.104, 0.49)], 0.0026), ([(0.008, 0.72), (-0.02, 0.77)], 0.003)], 7))
    m.tube([(0, y, 0) for y in (-0.42, -0.2, 0.0, 0.05)], [0.021, 0.021, 0.025, 0.028], '#2a2018', 'soft', 9)
    cross_bind(m, -0.38, -0.02, 0.026, '#5a4430', '#a5865a')
    m.ring(0.031, 0.008, '#fff', 'acc', (0, -0.41, 0), seg=14)
    return m


@item('canoebreaker_macana')
def _(i):
    m = Model(gem='#3fa9d8', acc=COPPER)
    wood, grain = '#8c5531', '#5a3019'
    half = [(0.04, 0.026), (0.13, 0.062), (0.3, 0.074), (0.5, 0.082), (0.68, 0.092), (0.75, 0.086), (0.79, 0.052)]
    m.plate([(x, y) for y, x in half] + [(-x, y) for y, x in reversed(half)], 0.036, wood, 'soft', bevel=0.22)
    rng = random.Random(5)
    for x in (-0.046, -0.018, 0.018, 0.048):
        for z in (-0.0185, 0.0185):
            y0, y1 = 0.12 + rng.uniform(0, 0.08), 0.68 + rng.uniform(0, 0.09)
            m.tube([(x + 0.006 * math.sin(y * 17 + x * 90), y, z) for y in arc(14, y0, y1)], lambda t: 0.0008 + 0.0022 * math.sin(PI * t), grain, 'soft', 4, flat=0.5, up=(0, 0, 1))
    stone = ['#2a3038', '#3d4550', '#58626e', '#79848f', '#98a2ac', '#1c2027']
    for k in range(6):
        y = 0.2 + 0.103 * k
        w = 0.068 + 0.024 * min(1, (y - 0.14) / 0.5)
        for s in (-1, 1):
            h, L, up = 0.09, 0.068 * (1 + rng.uniform(-0.14, 0.2)), 0.022 + rng.uniform(-0.012, 0.012)
            x0 = s * (w - 0.008)
            V = [(x0, y - h / 2, 0), (x0 + s * L * 0.62, y - h * 0.36, 0), (x0 + s * L, y + up, 0), (x0 + s * L * 0.34, y + h * 0.5, 0), (x0, y + h / 2, 0),
                 (x0 + s * L * 0.34, y + rng.uniform(-0.012, 0.012), 0.024), (x0 + s * L * 0.3, y + rng.uniform(-0.012, 0.012), -0.024)]
            F = [(a, a + 1, z) for z in (5, 6) for a in range(4)] + [(4, 0, 5), (4, 0, 6)]
            shard_faces(m, V, F, stone, 'gloss', (x0 + s * L * 0.3, y, 0), seed=k * 2 + (s > 0))
    m.tube([(0, y, 0) for y in (-0.33, -0.2, -0.05, 0.08)], [0.028, 0.026, 0.027, 0.032], wood, 'soft', 9)
    cross_bind(m, -0.27, 0.03, 0.028, '#8a6c44', '#cfae74')
    m.ring(0.046, 0.022, wood, 'soft', (0, -0.39, 0), 'z', 22, 8)
    m.ring(0.046, 0.0045, grain, 'soft', (0, -0.39, 0.021), 'z', 22, 4)
    m.ring(0.033, 0.0085, '#fff', 'acc', (0, -0.312, 0), seg=14)
    m.gem(0.018, (0, 0.105, 0.022))
    return m


@item('boneshoal_club')
def _(i):
    m = Model(gem='#d9603f', acc=COPPER)
    pale, warm, pit = '#d9bd86', '#8a6234', '#2a1a0a'

    def bone(v):
        v = Vector(v)
        a, b = noise.noise(v * 13), noise.noise(v * 41 + Vector((3, 1, 2)))
        c = mix(pale, warm, 0.45 + 1.6 * a)
        vein = abs(noise.noise(Vector((v.x * 30, v.y * 17, v.z * 30))))  # thin dry cracks, a few small pores
        if vein < 0.07:
            return mix(c, pit, 0.85 * (1 - vein / 0.07))
        return mix(c, pit, min(1, (b - 0.22) * 5)) if b > 0.22 else c

    prof = [(-0.34, 0.036), (-0.2, 0.033), (-0.02, 0.037), (0.12, 0.05), (0.24, 0.068), (0.36, 0.09), (0.48, 0.122), (0.58, 0.142), (0.68, 0.134), (0.74, 0.1), (0.775, 0.055), (0.785, 0.0)]
    n, rows, V, F = 34, 56, [], []

    def rad(y):
        a = next(j for j in range(len(prof) - 1) if prof[j + 1][0] >= y - 1e-9)
        t = (y - prof[a][0]) / (prof[a + 1][0] - prof[a][0])
        return prof[a][1] + (prof[a + 1][1] - prof[a][1]) * t

    for j in range(rows + 1):
        y = -0.34 + (0.785 + 0.34) * j / rows
        for k in range(n):
            a = TAU * k / n
            p = Vector((math.sin(a), 0, math.cos(a)))
            q = rad(y) * (1 + (0.16 * noise.noise(Vector((p.x, y * 9, p.z)) * 2.1) + 0.11 * noise.noise(Vector((p.x * 3, y * 30, p.z * 3)))))
            dent = max(0, noise.noise(Vector((p.x * q, y, p.z * q)) * 41 + Vector((3, 1, 2))) - 0.2)  # the pores bone() darkens
            q *= 1 - min(0.16, dent * 0.55)
            V.append((p.x * q, y, p.z * q))
    for j in range(rows):
        for k in range(n):
            a, b = j * n + k, j * n + (k + 1) % n
            F.append((a, b, b + n, a + n))
    m.add(V, F, bone, 'soft')
    crack_lines(m, crack_forks([([(-0.02, 0.12), (0.03, 0.24), (-0.01, 0.33), (-0.05, 0.42)], 0.0034), ([(0.03, 0.24), (0.07, 0.36), (0.05, 0.47), (0.09, 0.56)], 0.0034),
        ([(-0.08, 0.52), (-0.04, 0.6), (0.01, 0.63)], 0.003), ([(0.02, 0.52), (0.05, 0.62), (0.03, 0.71)], 0.003), ([(-0.05, 0.42), (-0.09, 0.47)], 0.0026)], 41, 0.016), pit, 'soft')
    for y, a, L in ((0.43, 1.5, 0.08), (0.45, -1.45, 0.075), (0.57, 1.75, 0.105), (0.59, -1.65, 0.11), (0.71, 1.3, 0.09), (0.72, -1.25, 0.085), (0.5, 0.15, 0.085), (0.65, -0.5, 0.09),
                    (0.38, -0.3, 0.06), (0.67, 0.75, 0.085), (0.55, 2.8, 0.09), (0.66, 3.6, 0.085), (0.45, 3.9, 0.07), (0.76, 0.2, 0.075)):
        out = Vector((math.sin(a), 0.34 if y < 0.7 else 0.9, math.cos(a))).normalized()
        base = Vector((math.sin(a), 0, math.cos(a))) * rad(y) * 0.86 + Vector((0, y, 0))
        with m.at(along(base, out)):
            m.lathe([(0.046, -0.012), (0.037, 0.012), (0.025, 0.028), (0.013, L * 0.72), (0, L + 0.022)], lambda v, L=L, base=base: mix(mix(warm, pale, v[1] / 0.03), '#fbf2d8', (v[1] - L * 0.4) / L), 'soft', 8)
    cross_bind(m, -0.27, 0.01, 0.039, '#3c2918', '#7d5a34')
    m.lathe([(0, -0.42), (0.04, -0.41), (0.052, -0.375), (0.034, -0.34), (0.038, -0.32)], bone, 'soft', 14)
    m.ring(0.041, 0.009, '#fff', 'acc', (0, -0.31, 0), seg=14)
    m.gem(0.02, (0, 0.085, 0.052))
    return m

@item('redreef_fork')
def _(i):
    m = Model(gem='#3fd0bc', acc=BRASS)
    rng = random.Random(23)
    bronze, teal = '#a27b3c', '#2c9d8e'

    def coral(v):
        v = Vector(v)
        t = noise.noise(v * 24)
        return mix(mix('#a8301f', '#e2623a', 0.5 + 1.5 * t), '#ffc09a', max(0, noise.noise(v * 70) - 0.25) * 2.4)

    def limb(pts, r0, r1, nubs):
        P = []
        for a, b in zip(pts, pts[1:]):
            for k in range(5):
                q = Vector(a).lerp(Vector(b), k / 5)
                P.append(q + Vector((rng.uniform(-1, 1), 0, rng.uniform(-1, 1))) * 0.005)
        P.append(Vector(pts[-1]))
        R = [(r0 + (r1 - r0) * k / (len(P) - 1)) * (1 + rng.uniform(-0.14, 0.34)) for k in range(len(P))]
        m.tube(P, R, coral, 'gloss', 9)
        for p, r in zip(P[1:-1:2], R[1:-1:2]):
            m.ball(r * 0.55, coral, 'gloss', p + Vector((rng.uniform(-1, 1), rng.uniform(-1, 1), rng.uniform(-1, 1))).normalized() * r * 0.85, seg=6, rings=4)
        for t, d, L in nubs:
            p, r = P[int(t * (len(P) - 1))], R[int(t * (len(P) - 1))]
            d = Vector(d).normalized()
            e = p + d * L
            m.tube([p, p + d * L * 0.55 + Vector((0, 0.012, 0)), e + Vector((0, 0.022, 0))], [r * 0.8, r * 0.55, r * 0.22], coral, 'gloss', 7)
        end, d = P[-1], (P[-1] - P[-4]).normalized()
        with m.at(along(end - d * 0.02, d)):  # a barbed point
            m.lathe([(r1 * 0.8, 0), (r1 * 1.75, 0.035), (r1 * 0.95, 0.06), (0, 0.13)], coral, 'gloss', 8)

    m.stack.append(M((0, 0.62 * (1 - 1.3), 0), s=1.3))
    limb([(0, 0.62, 0), (0.008, 0.78, 0), (-0.006, 0.94, 0), (0.0, 1.07, 0)], 0.034, 0.017, [(0.35, (-0.7, 0.6, 0.2), 0.055), (0.6, (0.75, 0.55, -0.2), 0.05)])
    for s in (-1, 1):
        limb([(s * 0.02, 0.64, 0), (s * 0.11, 0.69, 0), (s * 0.158, 0.8, 0), (s * 0.15, 0.91, 0), (s * 0.178, 0.99, 0)], 0.031, 0.014,
             [(0.25, (s * 0.9, -0.2, 0.2), 0.065), (0.55, (s * 0.8, 0.5, -0.1), 0.06), (0.75, (-s * 0.7, 0.6, 0.1), 0.045)])
    for s in (-1, 1):
        limb([(s * 0.03, 0.645, 0), (s * 0.085, 0.63, 0), (s * 0.115, 0.665, 0)], 0.022, 0.009, [(0.6, (s * 0.3, -1, 0.1), 0.04)])
    m.stack.pop()
    m.tube([(0, y, 0) for y in (-0.36, -0.1, 0.2, 0.55)], [0.024, 0.026, 0.028, 0.032], '#7a5530', 'soft', 10)
    for y in (-0.27, 0.27, 0.36):
        m.ring(0.031, 0.008, bronze, 'metal', (0, y, 0), seg=14, tseg=5)
    cross_bind(m, -0.2, 0.2, 0.029, '#3c2a1c', '#8a6a40')
    m.lathe([(0, -0.48), (0.018, -0.44), (0.04, -0.39), (0.031, -0.36), (0.026, -0.345)], bronze, 'metal', 12)
    m.stack.append(M((0, 0.645 * (1 - 1.35), 0), s=1.35))
    m.lathe([(0.02, 0.45), (0.032, 0.47), (0.026, 0.5), (0.03, 0.54), (0.046, 0.6), (0.05, 0.645), (0.026, 0.67)], bronze, 'metal', 14)
    for y, r in ((0.475, 0.032), (0.645, 0.05)):
        m.ring(r, 0.008, '#c79c4d', 'metal', (0, y, 0), seg=18, tseg=5)
    for s in (-1, 1):
        m.plate([(0, -0.045), (0.024, 0), (0, 0.045), (-0.024, 0)], 0.012, teal, 'gloss', (0, 0.575, s * 0.048), bevel=0.9)
        for x in (-1, 1):
            m.spiral((x * 0.034, 0.6, s * 0.036), 0.018, 0.0045, '#c79c4d', 'metal', 1.6, hand=x)
    m.gem(0.018, (0, 0.575, 0.056))
    m.stack.pop()
    m.ring(0.035, 0.009, '#fff', 'acc', (0, 0.34, 0), seg=14)
    return m


def voronoi_cells(outline, seeds, gap):
    # each seed's share of the outline, shrunk so the glow under it shows as a crack
    cells = []
    for sx, sy in seeds:
        P = outline
        for tx, ty in seeds:
            d = math.hypot(tx - sx, ty - sy)
            if not d or not P:
                continue
            nx, ny = (tx - sx) / d, (ty - sy) / d
            cut = (sx + tx) / 2 * nx + (sy + ty) / 2 * ny - gap / 2
            Q = []
            for a, b in zip(P, P[1:] + P[:1]):
                u, v = a[0] * nx + a[1] * ny - cut, b[0] * nx + b[1] * ny - cut
                if u <= 0:
                    Q.append(a)
                if u * v < 0:
                    Q.append((a[0] + (b[0] - a[0]) * u / (u - v), a[1] + (b[1] - a[1]) * u / (u - v)))
            P = Q
        if len(P) > 2:
            cells.append(((sx, sy), P))
    return cells


@item('emberglass_tooth')
def _(i):
    m = Model(gem='#ffa41c', acc='#c96a3a', glow='#ff4400', glow_power=-0.4, gem_glow=1.2)
    iron, leather, rust = '#75686c', '#3a2422', '#b8441c'
    #       y, spine x, belly x
    edge = [(0.03, -0.028, 0.028), (0.08, -0.03, 0.036), (0.14, -0.026, 0.05), (0.21, -0.024, 0.076), (0.28, -0.031, 0.092), (0.35, -0.047, 0.09), (0.41, -0.066, 0.07), (0.46, -0.084, 0.032), (0.515, -0.106, -0.104)]

    def side(y, k):
        for a, b in zip(edge, edge[1:]):
            if y <= b[0]:
                return a[k] + (b[k] - a[k]) * (y - a[0]) / (b[0] - a[0])
        return edge[-1][k]

    saw = [(0.042, 0), (0.07, 0.026), (0.074, 0), (0.102, 0.026), (0.106, 0), (0.134, 0.025), (0.138, 0), (0.166, 0.023), (0.17, 0), (0.198, 0.021), (0.204, 0)]
    spine = [(side(y, 1) - out, y) for y, out in saw]  # the sawn teeth are part of the blade's own outline
    belly = [(r, y) for y, _l, r in edge[:-1]]
    outline = belly + [(edge[-1][1], edge[-1][0])] + [(l, y) for y, l, _r in edge[-2:0:-1] if y > 0.21] + spine[::-1] + [(edge[0][1], edge[0][0])]
    m.plate(outline, 0.012, '#ffffff', 'glow', bevel=0.06)
    rng = random.Random(31)
    seeds = []
    for k in range(7):
        y = 0.06 + 0.066 * k
        l, r = side(y, 1), side(y, 2)
        for f, dy in ((0.18, 0.0), (0.74, 0.033)):
            seeds.append((l + (r - l) * f + rng.uniform(-0.012, 0.012), min(0.49, y + dy + rng.uniform(-0.022, 0.022))))
    stone, hot = ['#4a4245', '#5c5154', '#6b5f60', '#544749'], ['#e8600e', '#c2420a', '#ff8414', '#a83408']
    for (sx, sy), cell in voronoi_cells(outline, seeds, 0.0045):
        f = (sx - side(sy, 1)) / max(0.01, side(sy, 2) - side(sy, 1))
        col = rng.choice(stone if f < 0.45 else hot)
        for z in (-0.0085, 0.0085):
            m.plate(cell, 0.0075, col, 'gloss', (0, 0, z), bevel=0.55)
    vein = [(0.0, 0.03), (-0.008, 0.075), (0.012, 0.11), (0.0, 0.15), (0.022, 0.19), (0.008, 0.235), (0.028, 0.28), (0.004, 0.32), (0.01, 0.355), (-0.026, 0.39), (-0.032, 0.43), (-0.075, 0.475)]
    for z in (-0.0122, 0.0122):
        m.tube([(x, y, z) for x, y in vein], [0.004, 0.0075, 0.006, 0.0095, 0.007, 0.0105, 0.0075, 0.009, 0.0065, 0.0075, 0.005, 0.0015], '#ffffff', 'glow', 6, flat=0.45, up=(0, 0, 1))
    m.tube([(x + 0.002, y, 0) for x, y in [(edge[0][1], edge[0][0])] + spine + [(l, y) for y, l, _r in edge if y > 0.21]], 0.0065, iron, 'metal', 6)
    # the whetted belly, white-hot
    lip = belly[1:] + [(edge[-1][1], edge[-1][0])]
    m.tube([(x - 0.004, y, 0) for x, y in lip], [0.004, 0.0065, 0.008, 0.009, 0.0095, 0.009, 0.0065, 0.0015], '#ffffff', 'gem', 6, flat=1.8, up=(0, 0, 1))
    for k, (x, y) in enumerate(((0.1, 0.17), (0.125, 0.3), (0.105, 0.43), (0.05, 0.51), (0.085, 0.09))):  # embers lifting off
        m.gem(0.006 if k % 2 else 0.0045, (x, y, 0.004), (0, 0, k), 'gem')
    m.tube([(0.004, -0.185, 0), (-0.004, -0.11, 0), (0, -0.04, 0), (0, 0.02, 0)], [0.022, 0.025, 0.021, 0.022], leather, 'soft', 10)
    for y in (-0.15, -0.1, -0.05):
        m.tube([(0.0255 * math.sin(a), y + 0.02 * math.sin(a * 0.5) * 1.6, 0.0255 * math.cos(a)) for a in arc(14, -1.9, 1.9)], 0.0045, '#ffffff', 'glow', 5)
        m.tube([(0.026 * math.sin(a), y - 0.014 + 0.02 * math.sin(a * 0.5) * 1.6, 0.026 * math.cos(a)) for a in arc(14, -2.2, 2.2)], 0.006, rust, 'soft', 5)
    m.tube([(-0.078, 0.068, 0), (-0.062, 0.028, 0), (-0.03, 0.018, 0), (0, 0.024, 0), (0.034, 0.016, 0), (0.06, -0.004, 0), (0.066, -0.032, 0)], [0.003, 0.012, 0.016, 0.02, 0.016, 0.012, 0.003], iron, 'metal', 8, flat=1.3)
    m.lathe([(0, -0.232), (0.022, -0.222), (0.031, -0.2), (0.02, -0.18), (0.022, -0.17)], iron, 'metal', 10)
    m.tube([(0.012, -0.21, 0), (0.038, -0.222, 0), (0.05, -0.25, 0)], [0.015, 0.009, 0.002], iron, 'metal', 6)
    for y, r, z in ((0.022, 0.013, 0.02), (-0.203, 0.011, 0.03)):
        m.ball(r, '#ffffff', 'glow', (0, y, z), seg=10, rings=6)
        m.ring(r * 1.1, 0.0036, iron, 'metal', (0, y, z), 'z', 12, 5)
    m.ring(0.024, 0.0055, '#fff', 'acc', (0, -0.008, 0), seg=14)
    return m


@item('redplume_warbow')
def _(i):
    m = Model(gem='#d8432f', acc=BRASS)
    dark, red = '#3a2016', '#a82a1a'
    H = 0.72

    def at_t(t, x=0.0, dz=0.0):
        # a recurve: the grip swells away from the string, the tips curl back over it
        z = -0.2 * math.cos(min(1, abs(t) / 0.86) * PI / 2) - 0.1 * (max(0, abs(t) - 0.8) / 0.2) ** 1.6
        return Vector((x, H * t, z + 0.05 + dz))

    def rad(t):
        return 0.033 - 0.018 * min(1, abs(t)) ** 2

    def limb(v):
        k = noise.noise(Vector(v) * 22)
        return mix(dark, '#6a3a22', max(0, k) * 1.2)

    ts = arc(48, -1, 1)
    m.tube([at_t(t) for t in ts], [rad(t) for t in ts], limb, 'gloss', 12)
    for s in (-1, 1):
        nock = at_t(s * 0.86)
        d = (at_t(s) - at_t(s * 0.96)).normalized()
        with m.at(along(at_t(s) - d * 0.01, d)):  # horn tip
            m.lathe([(rad(1), 0), (0.014, 0.035), (0.008, 0.07), (0, 0.1)], '#181012', 'gloss', 8)
        m.tube([nock + Vector((0, 0, rad(0.86))), Vector((0, 0, nock.z + rad(0.86)))], 0.0046, '#d8bc84', 'soft', 5)

        def band(t, th, col, cls, t_=None):
            d = (at_t(t + 0.01) - at_t(t - 0.01)).normalized()
            with m.at(along(at_t(t), d)):
                m.ring(rad(t) + th * 0.35, th, col, cls, seg=14, tseg=5)

        for t in (0.72, 0.75, 0.78, 0.88, 0.91):
            band(s * t, 0.0072, red, 'soft')
        for t in (0.19, 0.64, 0.68):
            band(s * t, 0.0085, GOLD, 'metal')
        for x in (-1, 1):  # gilt chevrons and a rail let into each face of the limb
            zz = [at_t(s * t, x * (rad(t) + 0.0012), (0.62 if k % 2 else -0.62) * rad(t)) for k, t in enumerate(arc(10, 0.23, 0.6))]
            m.tube(zz, 0.0058, '#ffc85a', 'metal', 5)
            m.tube([at_t(s * t, x * (rad(t) + 0.001), 0) for t in arc(8, 0.23, 0.6)], 0.0026, '#c89028', 'metal', 4)
        # plumes tied under the grip collar, streaming along the limb on the string side
        base = at_t(s * 0.2, 0, rad(0.2))
        for k, (t, out, L, w) in enumerate(((0.56, 0.11, 0.3, 0.042), (0.48, 0.17, 0.23, 0.034), (0.62, 0.05, 0.25, 0.03))):
            d = (at_t(s * t, 0, rad(t) + out) - base).normalized()
            m.feather(((k - 1) * 0.01, base.y, base.z), d, L, w, red if k != 1 else '#d9502a', '#5e120e' if k != 1 else '#7a1c12', z=(-1, 0, 0), curl=0.06, quill='#e8dcc4')
        m.feather((-0.02, base.y, base.z), (at_t(s * 0.4, 0, 0.13) - base).normalized(), 0.13, 0.022, '#b9ada0', '#7d7068', z=(-1, 0, 0), curl=0.05)
    gz = at_t(0).z
    m.tube([at_t(t) for t in arc(8, -0.16, 0.16)], 0.038, '#5a2a18', 'soft', 12)
    for h in (1, -1):
        m.tube([at_t(t, 0.041 * math.sin(h * t * 46), 0.041 * math.cos(h * t * 46)) for t in arc(40, -0.15, 0.15)], 0.0048, '#8a4a28', 'soft', 5)
    for y in (-0.115, 0.115):
        m.ring(0.04, 0.01, GOLD, 'metal', (0, y, at_t(y / H).z), seg=16)
    m.gem(0.019, (-0.044, 0.0, gz), (0, -PI / 2, 0))
    m.ring(0.04, 0.0075, '#fff', 'acc', (0, -0.14, at_t(-0.14 / H).z), seg=14)
    return m


@item('dawnfire_atlatl')
def _(i):
    m = Model(gem='#ffb020', acc='#e0b455', glow='#f04400', glow_power=-0.5)
    gold, deep, hide = '#ffc95a', '#7a3f10', '#4d2a17'
    body = [(-0.02, 0.018), (0.08, 0.029), (0.18, 0.052), (0.26, 0.06), (0.33, 0.048), (0.41, 0.023), (0.45, 0.027)]
    outline = [(x, y) for y, x in body] + [(-x, y) for y, x in reversed(body)]
    m.plate(outline, 0.024, gold, 'metal', bevel=0.35)
    m.ring(0.033, 0.0135, gold, 'metal', (0, 0.475, 0), 'z', 22, 7)
    m.plate([(-0.03, 0.51), (-0.055, 0.545), (-0.036, 0.6), (0, 0.69), (0.036, 0.6), (0.055, 0.545), (0.03, 0.51), (0, 0.5)], 0.022, gold, 'metal', bevel=0.5)
    for s in (-1, 1):
        z = s * 0.0135
        m.tube([(x * 0.76, y, z) for y, x in body], 0.0032, deep, 'metal', 4)
        m.tube([(-x * 0.76, y, z) for y, x in body], 0.0032, deep, 'metal', 4)
        m.tube([(0, 0.52, z), (0, 0.66, z)], 0.0032, deep, 'metal', 4)
        for x, y, h in ((-0.014, 0.12, 1), (0.014, 0.12, -1), (-0.012, 0.37, -1), (0.012, 0.37, 1), (-0.018, 0.555, 1), (0.018, 0.555, -1)):
            m.spiral((x, y, z), 0.014, 0.003, deep, 'metal', 1.6, hand=h)
        # a plain sun: a domed boss inside a ring of rays
        m.ring(0.036, 0.0055, deep, 'metal', (0, 0.25, z), 'z', 24, 5)
        m.ball(0.028, '#ffc75a', 'metal', (0, 0.25, z), (1, 1, 0.42), 16, 8)
        for k in range(12):
            a = TAU * k / 12
            m.cone(0.0085, 0.034 if k % 2 == 0 else 0.024, '#ffc75a', 'metal', (0.038 * math.sin(a), 0.25 + 0.038 * math.cos(a), z), (0, 0, -a), 4)
    m.gem(0.013, (0, 0.25, 0.028))
    m.box(0.016, 0.05, 0.05, gold, 'metal', (0, 0.66, -0.022), (-0.5, 0, 0))  # the spur
    m.tube([(0, y, 0) for y in (-0.27, -0.15, -0.01)], [0.018, 0.021, 0.02], hide, 'soft', 10)
    for h in (1, -1):
        m.tube([(0.0235 * math.sin(h * a), -0.235 + a * 0.0115, 0.0235 * math.cos(h * a)) for a in arc(48, 0, 17)], 0.0042, '#86502a', 'soft', 5)
    for y in (-0.265, -0.245, -0.012, 0.008):
        m.ring(0.024, 0.0075, gold, 'metal', (0, y, 0), seg=16, tseg=6)
    m.ring(0.029, 0.0125, gold, 'metal', (0, -0.312, 0), 'z', 22, 7)
    m.ring(0.029, 0.003, deep, 'metal', (0, -0.312, 0.012), 'z', 22, 4)
    # the burning dart, pinched in the finger loop beside the thrower
    x = 0.108
    m.ring(0.043, 0.0068, gold, 'metal', (0.06, 0.03, 0), 'z', 20, 6)
    m.tube([(x, y, 0) for y in (-0.3, 0.1, 0.5)], 0.0085, '#5c3520', 'soft', 8)
    for k in range(3):
        m.feather((x, -0.13, 0), (math.sin(TAU * k / 3 + 1.57) * 0.22, -1, math.cos(TAU * k / 3 + 1.57) * 0.22), 0.19, 0.027, '#b0391f', '#6a2a14', z=(math.sin(TAU * k / 3), 0, math.cos(TAU * k / 3)), curl=0.0, band='#e39b35')
    m.wrap(-0.14, -0.1, 0.009, CRIM, 0.004, x=x)
    m.wrap(0.45, 0.51, 0.01, '#b8402a', 0.0045, x=x)
    for y in (0.445, 0.52):
        m.ring(0.0135, 0.0045, gold, 'metal', (x, y, 0), seg=12)
    with m.at((x, 0, 0)):
        m.lathe([(0.011, 0.52), (0.024, 0.545), (0.02, 0.575), (0, 0.6)], '#2a1a14', 'gloss', 8)  # the charred head
        m.lathe([(0.012, 0.55), (0.034, 0.59), (0.031, 0.625), (0.018, 0.665), (0.007, 0.7), (0, 0.73)], '#ffffff', 'glow', 10)
    for dx, dz, r, h, b in ((-0.026, 0.008, 0.014, 0.1, 0.45), (0.028, -0.008, 0.013, 0.12, -0.5), (0.008, 0.024, 0.01, 0.085, -0.3)):
        m.cone(r, h, '#ffffff', 'glow', (x + dx, 0.595, dz), (0, 0, -dx * 6), 7, bend=b)
    for dz in (0.03, -0.03):  # the yellow heart of the flame
        with m.at((x, 0, dz)):
            m.lathe([(0, 0.562), (0.015, 0.59), (0.009, 0.625), (0, 0.665)], '#ffffff', 'gem', 8)
    for k in range(5):  # sparks leaving the point
        m.gem(0.006, (x + 0.03 * math.sin(k * 2.4), 0.68 + 0.022 * k, 0.012 * math.cos(k * 1.7)), (0, 0, k), 'glow')
    return m
