# Stackables: gems, rite and invocation glyphs, manuals and crafting materials. About 0.2 m tall, centred, the face toward +Z.
# Nothing in the game draws these in 3D: their GLBs stay in art/items/models, the game shows the render (public/items/icons).

# ---------- carved marks: strokes in a -1..1 box; a stroke of one point is a dot ----------
def _arc(x, y, r, a0=0, a1=360, n=14, ry=None):
    return [(x + r * math.cos(math.radians(a)), y + (ry or r) * math.sin(math.radians(a))) for a in arc(n, a0, a1)]


def _spiral(x, y, r0, r1, turns, a0=0, n=30):
    return [(x + (r0 + (r1 - r0) * t) * math.cos(a0 + turns * TAU * t), y + (r0 + (r1 - r0) * t) * math.sin(a0 + turns * TAU * t)) for t in arc(n, 0, 1)]


def _wave(y, a=0.16, x0=-0.8, x1=0.8, k=2):
    return [(x, y + a * math.sin((x - x0) / (x1 - x0) * TAU * k)) for x in arc(17, x0, x1)]


_DROP = [(0, 0.85), (0.22, 0.4), (0.46, 0.0), (0.5, -0.3), (0.32, -0.62), (0, -0.75), (-0.32, -0.62), (-0.5, -0.3), (-0.46, 0.0), (-0.22, 0.4), (0, 0.85)]
_FOOT = [[(0, -0.8), (0, 0.1)], [(0, -0.05), (0, 0.85)], [(0, -0.05), (-0.55, 0.6)], [(0, -0.05), (0.55, 0.6)]]
_TREE = [[(0, -0.7), (0, 0.15)], _arc(0, 0.15, 0.62, 0, 180), [(-0.62, 0.15), (0.62, 0.15)], [(0, -0.35), (-0.5, -0.75)], [(0, -0.35), (0.5, -0.75)], [(0, 0.45)]]
_GOURD = [_arc(0, -0.32, 0.45), _arc(0, 0.32, 0.26, -50, 230), [(0, 0.58), (0.12, 0.85)], [(-0.42, -0.32), (0.42, -0.32)]]
_EYE = [_arc(0, -0.62, 1.0, 38, 142), _arc(0, 0.62, 1.0, 218, 322), _arc(0, 0, 0.2)]
_BOLT = [[(0.2, 0.85), (-0.45, -0.05), (-0.05, -0.05), (-0.25, -0.85), (0.45, 0.2), (0.05, 0.2), (0.2, 0.85)]]
_SHIELD = [[(-0.6, 0.6), (0, 0.8), (0.6, 0.6), (0.55, -0.1), (0, -0.8), (-0.55, -0.1), (-0.6, 0.6)]]
_CORAL = [[(0, -0.7), (0, 0.6)], [(0, -0.3), (-0.5, 0.05), (-0.55, 0.5)], [(0, -0.05), (0.45, 0.2), (0.5, 0.65)], [(-0.36, -0.05), (-0.8, 0.05)]]
_BACK = [_arc(0, 0, 0.55, -60, 200), [(0.6, -0.12), (0.25, -0.5), (0.62, -0.8)]]
MARKS = {
    # rites
    'glyph_r_areito': [_arc(0, 0.45, 0.55, 0, 360, 18, 0.2), [(-0.55, 0.45), (-0.2, -0.1), (-0.5, -0.7)], [(0.55, 0.45), (0.2, -0.1), (0.5, -0.7)], [(-0.5, -0.7), (0.5, -0.7)]],
    'glyph_r_cohoba': [*_EYE, [(0, 0.55), (0, 0.9)], [(-0.4, 0.5), (-0.6, 0.8)], [(0.4, 0.5), (0.6, 0.8)]],
    'glyph_r_batey': [_arc(0, 0.35, 0.36), [(-0.36, 0.35), (0.36, 0.35)], *[[(x, -0.2), (x, -0.75)] for x in (-0.45, -0.15, 0.15, 0.45)], [(-0.65, -0.65), (0.65, -0.3)]],
    'glyph_r_cacique': [[(-0.65, -0.5), (-0.75, 0.4), (-0.35, 0.0), (0, 0.7), (0.35, 0.0), (0.75, 0.4), (0.65, -0.5), (-0.65, -0.5)], [(0, -0.2)]],
    'glyph_r_reed_wall': [*[[(x, -0.75), (x, 0.75 - abs(x) * 0.3)] for x in (-0.6, -0.3, 0, 0.3, 0.6)], [(-0.75, 0.2), (0.75, 0.2)], [(-0.75, -0.35), (0.75, -0.35)]],
    'glyph_r_return_blow': _BACK,
    'glyph_r_heron': _FOOT,
    'glyph_r_ceiba': _TREE,
    'glyph_r_scar': [[(-0.6, 0.55), (-0.25, -0.65)], [(-0.15, 0.7), (0.2, -0.5)], [(0.3, 0.7), (0.65, -0.35)], [(0.35, -0.75)]],
    'glyph_r_fallen_stance': [_arc(-0.1, 0.55, 0.2), [(-0.1, 0.35), (-0.25, -0.2), (0.25, -0.2), (0.25, -0.7)], [(-0.25, -0.2), (-0.35, -0.7), (-0.7, -0.7)], [(-0.12, 0.15), (0.45, 0.2)]],
    'glyph_r_takedown': [_arc(0, 0, 0.5), *[[(0.3 * x, 0.3 * y), (0.85 * x, 0.85 * y)] for x, y in ((1, 0), (-1, 0), (0, 1), (0, -1))]],
    'glyph_r_tidecaller': [_wave(0.45), _wave(0.0), _wave(-0.45)],
    'glyph_r_huracan': [_arc(0, 0, 0.3), _arc(0.4, 0.02, 0.7, 90, 185), _arc(-0.4, -0.02, 0.7, -90, 5), [(0, 0)]],
    'glyph_r_heavy_hand': [[(-0.45, 0.0), (-0.45, -0.7), (0.4, -0.7), (0.45, 0.0), (-0.45, 0.0)], *[[(x, 0.0), (x, 0.65 - abs(x + 0.02) * 0.4)] for x in (-0.42, -0.14, 0.14, 0.42)], [(0.45, -0.45), (0.8, -0.05)]],
    'glyph_r_last_ember': [[(0, 0.85), (0.15, 0.4), (0.5, 0.0), (0.45, -0.5), (0, -0.75), (-0.45, -0.5), (-0.45, -0.05), (-0.2, 0.25), (0, 0.85)], [(0, 0.05), (0.18, -0.3), (0, -0.5), (-0.18, -0.3), (0, 0.05)]],
    'glyph_r_vigil': [_arc(-0.05, 0, 0.7, 50, 310), _arc(0.3, 0, 0.55, 78, 282), [(0.45, 0.1)], [(0.7, 0.45)], [(0.7, -0.3)]],
    # invocations
    'glyph_i_atabey_balm': [_DROP, _arc(0, -0.25, 0.22, 180, 360)],
    'glyph_i_zemi_breath': [[(-0.75, -0.6), (-0.15, 0.6), (0.2, -0.6), (-0.75, -0.6)], [(0.25, 0.3), (0.5, 0.45), (0.8, 0.3)], [(0.35, -0.05), (0.6, 0.1), (0.9, -0.05)], [(-0.2, -0.15)]],
    'glyph_i_cassava_gourd': _GOURD,
    'glyph_i_batey_tribute': [[(-0.7, -0.7), (-0.7, 0.7), (0.7, 0.7), (0.7, -0.7), (-0.7, -0.7)], _arc(0, 0, 0.34), [(0, 0)]],
    'glyph_i_surf_burst': [_spiral(0.1, 0.1, 0.08, 0.6, 1.2, 0.5), [(-0.8, -0.65), (0.8, -0.65)], [(0.65, 0.65)], [(0.85, 0.3)]],
    'glyph_i_eel_lash': [[(-0.8, -0.5), (-0.4, 0.3), (-0.05, -0.35), (0.3, 0.35), (0.62, 0.0)], _arc(0.72, 0.12, 0.16), [(-0.75, 0.6), (0.1, 0.75)], [(-0.1, -0.75), (0.75, -0.6)]],
    'glyph_i_wind_areito': [[(-0.8, 0.35), (0.3, 0.35), *_arc(0.3, 0.57, 0.22, -90, 150, 8)], [(-0.8, 0.0), (0.7, 0.0)], [(-0.8, -0.35), (0.1, -0.35), *_arc(0.1, -0.57, 0.22, 90, -150, 8)]],
    'glyph_i_owl_eye': [_arc(-0.38, 0.2, 0.34), _arc(0.38, 0.2, 0.34), [(-0.38, 0.2)], [(0.38, 0.2)], [(-0.18, -0.25), (0, -0.65), (0.18, -0.25)]],
    'glyph_i_jaguar_spirit': [_arc(0, -0.32, 0.4, 0, 360, 14, 0.32), *[_arc(x, y, 0.13) for x, y in ((-0.6, 0.15), (-0.22, 0.5), (0.22, 0.5), (0.6, 0.15))]],
    'glyph_i_ceiba_bark': [*_SHIELD, [(0, 0.5), (0, -0.5)], [(-0.28, 0.45), (-0.28, -0.2)], [(0.28, 0.45), (0.28, -0.2)]],
    'glyph_i_coral_aegis': _CORAL,
    'glyph_i_huracan_breath': [_spiral(0, 0, 0.05, 0.8, 2.2)],
    'glyph_i_cemi_gaze': [_arc(0, 0, 0.75), _arc(-0.3, 0.18, 0.15), _arc(0.3, 0.18, 0.15), [(-0.4, -0.35), (0.4, -0.35)], [(0, 0.05), (0, -0.12)]],
    'glyph_i_mother_mercy': [[(0, -0.75), (-0.65, 0.0), (-0.62, 0.45), (-0.3, 0.6), (0, 0.3), (0.3, 0.6), (0.62, 0.45), (0.65, 0.0), (0, -0.75)], [(0, -0.1)]],
    'glyph_i_yocahu_wrath': [[(-0.8, -0.65), (-0.25, 0.15), (0.25, 0.15), (0.8, -0.65), (-0.8, -0.65)], [(0, 0.35), (0, 0.85)], [(-0.3, 0.4), (-0.55, 0.75)], [(0.3, 0.4), (0.55, 0.75)]],
    'glyph_i_cacique_hunt': [_arc(-0.55, 0, 0.8, -65, 65), [(-0.21, 0.72), (-0.21, -0.72)], [(-0.7, 0), (0.85, 0)], [(0.6, 0.22), (0.85, 0), (0.6, -0.22)]],
    # manuals
    'manual_edge_binding': [[(0, 0.85), (-0.22, 0.4), (-0.18, -0.2), (0.18, -0.2), (0.22, 0.4), (0, 0.85)], *[[(-0.28, y - 0.08), (0.28, y + 0.08)] for y in (-0.35, -0.55, -0.75)]],
    'manual_hunters_balance': [[(-0.75, 0.3), (0.75, 0.3)], [(0, 0.7), (0, -0.7)], [(-0.35, -0.7), (0.35, -0.7)], _arc(-0.7, -0.05, 0.25, 180, 360), _arc(0.7, -0.05, 0.25, 180, 360)],
    'manual_flint_knapping': [[(0, 0.85), (-0.42, 0.1), (-0.3, -0.4), (0, -0.25), (0.3, -0.4), (0.42, 0.1), (0, 0.85)], [(-0.5, -0.75)], [(0, -0.7)], [(0.5, -0.75)]],
    'manual_jaguar_fury': [[(x + 0.12, 0.7 - abs(x) * 0.3), (x, 0.0), (x - 0.12, -0.7 + abs(x) * 0.3)] for x in (-0.6, -0.2, 0.2, 0.6)],
    'manual_war_cry': [_spiral(-0.35, 0, 0.05, 0.42, 1.5, PI), _arc(-0.35, 0, 0.75, -48, 48), _arc(-0.35, 0, 1.08, -48, 48)],
    'manual_stormcaller': _BOLT,
    'manual_coral_bulwark': [*_SHIELD, [(0, -0.45), (0, 0.4)], [(0, -0.1), (-0.28, 0.25)], [(0, -0.1), (0.28, 0.25)]],
    'manual_ceiba_bark': _TREE,
    'manual_reprisal': _BACK,
    'manual_trader_eye': _EYE,
    'manual_cemi_whisper': [[(-0.7, -0.55), (0, 0.65), (0.7, -0.55), (-0.7, -0.55)], [(-0.2, -0.1)], [(0.2, -0.1)]],
    'manual_behique_lore': [[(0, -0.8), (0, 0.8)], [(0, 0.8), (-0.42, 0.25), (-0.38, -0.25), (0, -0.55), (0.38, -0.25), (0.42, 0.25), (0, 0.8)], [(0, -0.1), (-0.3, 0.15)], [(0, -0.1), (0.3, 0.15)]],
    'manual_surf_treading': [_wave(0.3, 0.2), _wave(-0.15, 0.2), _wave(-0.6, 0.12)],
    'manual_heron_step': _FOOT,
    'manual_reef_runner': [[(-0.55, 0.6), (0.0, 0), (-0.55, -0.6)], [(0.05, 0.6), (0.6, 0), (0.05, -0.6)]],
    'manual_spirit_well': [_arc(0, 0, 0.75), _arc(0, 0, 0.42), [(0, 0)]],
    'manual_cassava_gourd': _GOURD,
    'manual_life_draught': [_DROP],
}


def mark(m, i, size, z, w, col, cls):
    for s in MARKS[i]:
        p = [(x * size, y * size, z) for x, y in s]
        if len(p) == 1:
            m.ball(w * 1.7, col, cls, p[0], seg=8, rings=4)
            continue
        cut = [0]  # a tube pinches flat at a sharp corner: start a new one there
        for k in range(1, len(p) - 1):
            if (Vector(p[k]) - Vector(p[k - 1])).angle(Vector(p[k + 1]) - Vector(p[k]), 0) > 1.2:
                cut.append(k)
        if len(cut) == 1 and math.dist(s[0], s[-1]) < 1e-6:
            m.tube(p[:-1], w, col, cls, 5, closed=True, up=(0, 0, 1))
            continue
        for a, b in zip(cut, cut[1:] + [len(p) - 1]):
            m.tube(p[a:b + 1], w, col, cls, 5, up=(0, 0, 1))


def _rnd(i):
    import random
    return random.Random(i)


def pebble(i, rx, ry, n=22, wob=0.04):
    a, b = _rnd(i).random() * TAU, _rnd(i + 'b').random() * TAU
    return [((1 + wob * math.sin(2 * t + a) + wob * 0.7 * math.sin(3 * t + b)) * rx * math.cos(t), (1 + wob * math.sin(2 * t + a) + wob * 0.7 * math.sin(3 * t + b)) * ry * math.sin(t)) for t in arc(n + 1, 0, TAU)[:-1]]


# ---------- glyphs ----------
def rite(i):
    """A river stone with the rite inlaid in guanin, bound with cotton cord."""
    m = Model()
    r = _rnd(i)
    stone = r.choice(['#a5673c', '#8f5a3a', '#b07a45', '#9a6a50'])
    out = pebble(i, 0.1, 0.1)
    m.plate(out, 0.036, lambda v: shade(stone, 0.86 + 0.2 * ((v[0] * 37 + v[1] * 53) % 1)), 'soft', bevel=0.42, dome=0.004)
    m.tube([(x * 0.985, y * 0.985, 0) for x, y in out], 0.0065, GOLD, 'metal', 6, closed=True, up=(0, 0, 1))
    for k in range(4):
        a = PI / 4 + k * PI / 2
        m.ball(0.0095, '#2fb5a3', 'gloss', (0.099 * math.cos(a), 0.099 * math.sin(a), 0.006), seg=8, rings=5)
    mark(m, i, 0.064, 0.021, 0.0058, '#f0c050', 'metal')
    return m


def invocation(i):
    """A tall slate tablet, its mark alight, feathers and beads hanging below."""
    r = _rnd(i)
    glow = r.choice(['#59e0ff', '#7dffc2', '#8fb4ff', '#ffc46a'])
    m = Model(glow=glow, glow_power=2.0)
    slate = '#46586a'
    out = [(-0.062, -0.08), (0.062, -0.08), (0.078, -0.03), (0.076, 0.045), (0.05, 0.088), (0.0, 0.104), (-0.05, 0.088), (-0.076, 0.045), (-0.078, -0.03)]
    m.plate(out, 0.034, lambda v: shade(slate, 0.85 + 0.25 * ((v[0] * 41 + v[1] * 29) % 1)), 'soft', bevel=0.35)
    m.tube([(x, y, 0.004) for x, y in out], 0.005, '#c9b48a', 'soft', 5, closed=True, up=(0, 0, 1))
    mark(m, i, 0.056, 0.019, 0.005, '#ffffff', 'glow')
    c = r.choice([('#1f8f7f', '#f2e6c8'), ('#c8402f', '#f0b040'), ('#2f6fb5', '#f2e6c8')])
    for x in (-0.04, 0, 0.04):
        m.ball(0.0075, GOLD, 'metal', (x, -0.086, 0.004), seg=8, rings=5)
        m.feather((x, -0.09, 0.004), (x * 0.9, -1, 0), 0.062 - abs(x) * 0.3, 0.02, c[0], c[1])
    return m


# ---------- manuals ----------
BOOK = {'edge_binding': '#8f98a5', 'hunters_balance': '#8f98a5', 'flint_knapping': '#8f98a5', 'jaguar_fury': '#b53a24', 'war_cry': '#b53a24', 'stormcaller': '#b53a24',
        'coral_bulwark': '#2f6fa8', 'ceiba_bark': '#2f6fa8', 'reprisal': '#2f6fa8', 'trader_eye': '#c79a2a', 'cemi_whisper': '#c79a2a', 'behique_lore': '#c79a2a',
        'surf_treading': '#2c9a7a', 'heron_step': '#2c9a7a', 'reef_runner': '#2c9a7a', 'spirit_well': '#7a55b0', 'cassava_gourd': '#7a55b0', 'life_draught': '#7a55b0'}


def manual(i):
    """A bark-paper book: painted hide covers in the colour of its category, thong binding, shell clasp."""
    m = Model()
    c = BOOK[i[7:]]
    n = list(BOOK).index(i[7:]) % 3
    for z in (-0.0205, 0.0205):
        m.box(0.15, 0.2, 0.007, c, 'soft', (0, 0, z), bevel=0.3)
    m.box(0.138, 0.188, 0.034, '#ead9b0', 'soft', (0.002, 0, 0), bevel=0.06)
    for z in arc(5, -0.013, 0.013):
        m.box(0.0015, 0.186, 0.0018, '#b59a68', 'soft', (0.0715, 0, z))
    m.tube([(-0.074, y, 0) for y in arc(5, -0.1, 0.1)], 0.0235, shade(c, 0.62), 'soft', 10)
    for y in (-0.07, -0.025, 0.025, 0.07):
        m.ring(0.0255, 0.0032, '#e8d2a0', 'soft', (-0.074, y, 0), 'y', 12, 5)
    for x, y in ((0.066, 0.091), (0.066, -0.091)):
        m.box(0.026, 0.026, 0.0525, GOLD, 'metal', (x, y, 0), bevel=0.08)
    m.tube([(x + 0.006, y, 0.0245) for x, y in ((-0.05, -0.085), (0.048, -0.085), (0.048, 0.085), (-0.05, 0.085))], 0.0018, GOLD, 'metal', 4, closed=True, up=(0, 0, 1))
    m.plate([(x + 0.004, y) for x, y in (oval(0.05, 0.056, 20), oval(0.048, 0.07, 20), [(0.05, 0), (0.038, 0.062), (-0.038, 0.062), (-0.05, 0), (-0.038, -0.062), (0.038, -0.062)])[n]], 0.006, shade(c, 0.5), 'soft', (0, 0, 0.0255))
    with m.at((0.004, 0, 0)):
        mark(m, i, 0.044, 0.0295, 0.0042, '#f3cf6a', 'metal')
    m.shellfan(0.017, (0.078, -0.008, 0), (0, PI / 2, 0), ribs=5)
    return m


# ---------- gems ----------
GEMC = {'jade': '#3fbf7a', 'pearl': '#f1ece0', 'amber': '#f0902a', 'obsidian': '#2c2440', 'coral': '#ec5b7d', 'larimar': '#5fc8f0', 'guanin': '#f3c94f'}


def chunk(m, i, r, col, cls, p=(0, 0, 0), s=(1, 1, 1)):
    """A broken stone: a coarse ball with its corners pushed in and out."""
    rnd = _rnd(i)
    seg, rings = 7, 4
    V, F = [(0, -r, 0)], []
    for j in range(1, rings):
        for k in range(seg):
            a, b, q = TAU * (k + 0.5 * (j % 2)) / seg, PI * j / rings, r * rnd.uniform(0.8, 1.14)
            V.append((q * math.sin(b) * math.cos(a), -q * math.cos(b), q * math.sin(b) * math.sin(a)))
    V.append((0, r * 1.05, 0))
    for k in range(seg):
        F.append((0, 1 + k, 1 + (k + 1) % seg))
        F.append((len(V) - 1, len(V) - 2 - k, len(V) - 2 - (k + 1) % seg))
    for j in range(rings - 2):
        for k in range(seg):
            a, b = 1 + j * seg + k, 1 + j * seg + (k + 1) % seg
            F += [(a, a + seg, b), (b, a + seg, b + seg)]
    # one colour per corner, so the facets read as different planes
    cols = {tuple(v): mix(shade(col, 0.72), mix(col, '#ffffff', 0.3), rnd.random()) for v in V}
    with m.at(p, (0, 0, 0), s):
        m.add(V, F, lambda v: cols[tuple(v)], cls)


def stone(m, kind, r):
    """The worked stone of a kind, its table toward +Z."""
    c = GEMC[kind]
    if kind == 'pearl':
        m.ball(r, lambda v: mix('#fbf6ea', '#c9d6e8' if v[1] < 0 else '#f6d9cf', min(1, abs(v[1]) / r * 0.8)), 'gloss', seg=20, rings=14)
    elif kind == 'guanin':  # a hammered sun nugget
        m.ball(r, c, 'metal', s=(1, 1, 0.5), seg=18, rings=8, rot=(0, 0, 0))
        m.plate(star(r * 0.72, r * 0.4, 8), r * 0.12, shade(c, 1.05), 'metal', (0, 0, r * 0.5))
        m.ball(r * 0.24, '#d9822a', 'metal', (0, 0, r * 0.54), seg=10, rings=5)
    elif kind == 'larimar':  # a cabochon with white sea-foam veins
        m.ball(r, c, 'gloss', s=(1, 0.86, 0.55), seg=20, rings=10)
        for q in range(4):
            pts = []
            for t in arc(9, -0.8, 0.8):
                x, y = t, (q - 1.5) * 0.4 + 0.12 * math.sin(t * 5 + q * 2)
                z = 1 - x * x - y * y
                if z > 0.05:
                    pts.append((x * r, y * r * 0.86, math.sqrt(z) * r * 0.55))
            if len(pts) > 2:
                m.tube(pts, r * 0.035, '#f4fbff', 'gloss', 4)
    elif kind == 'coral':  # a cabochon carved with a sea spiral
        m.ball(r, lambda v: mix(c, '#b52e52', 0.5 - v[1] / r * 0.5), 'gloss', s=(1, 1, 0.55), seg=20, rings=10)
        m.tube([(x * r, y * r, r * 0.55 * math.sqrt(max(0, 1 - x * x - y * y)) + r * 0.01) for x, y in _spiral(0, 0, 0.05, 0.78, 2.1)], r * 0.055, '#ffe0e4', 'gloss', 5, up=(0, 0, 1))
    elif kind == 'amber':  # a clear drop with a winged ant inside the light
        m.gem(r, seg=10, s=(0.86, 1.05, 1.1))
        m.ball(r * 0.13, '#3a1c08', 'soft', (0, r * 0.08, r * 0.5), (1, 1.5, 0.4), seg=8, rings=5)
        m.ball(r * 0.1, '#3a1c08', 'soft', (0, -r * 0.16, r * 0.5), (1, 1.6, 0.4), seg=8, rings=5)
        for x in (-1, 1):
            m.tube([(0, r * 0.05, r * 0.52), (x * r * 0.22, r * 0.2, r * 0.52)], r * 0.02, '#3a1c08', 'soft', 4)
            m.tube([(0, 0, r * 0.52), (x * r * 0.24, -r * 0.1, r * 0.52)], r * 0.02, '#3a1c08', 'soft', 4)
    elif kind == 'obsidian':  # a knapped star point
        with m.at((0, 0, 0)):
            m.lathe([(0, -r * 1.15), (r * 0.74, -r * 0.2), (r * 0.82, r * 0.15), (0, r * 1.15)], lambda v: mix('#171221', '#6a55a0', max(0, v[1] / r + 0.3) * 0.5), 'gloss', 5, sz=0.7)
        m.tube([(0, r * 1.0, r * 0.08), (r * 0.1, r * 0.15, r * 0.5), (0, -r * 0.9, r * 0.1)], r * 0.018, '#b69cff', 'gloss', 4)
    else:  # jade: an octagon step cut
        m.gem(r, seg=8, s=(0.9, 1.08, 1))
        m.gem(r * 0.6, (0, 0, r * 0.2), seg=8, s=(0.9, 1.08, 1))


def gemstone(i):
    _, kind, g = i.split('_')
    g, c = int(g), GEMC[kind]
    m = Model(gem=c, acc=GOLD, gem_glow=0.35)
    cls = 'metal' if kind == 'guanin' else 'gloss'
    if g == 1:  # a chip and its crumbs
        chunk(m, i, 0.05, shade(c, 0.8), cls, s=(1.15, 0.8, 0.8))
        chunk(m, i + 'a', 0.02, shade(c, 0.7), cls, (0.066, -0.032, 0.02))
        chunk(m, i + 'b', 0.014, shade(c, 0.75), cls, (-0.062, -0.036, 0.024))
    elif g == 2:  # raw stone still in its matrix
        chunk(m, i, 0.07, '#7d7468', 'soft', (0, -0.035, 0), (1.2, 0.62, 0.9))
        for k, (x, y, r, h) in enumerate(((0, 0.03, 0.045, 1.35), (-0.05, 0.005, 0.03, 1.2), (0.052, 0.008, 0.032, 1.15), (0.02, -0.005, 0.026, 1.0))):
            if kind == 'coral':
                m.tube([(x * 0.6, -0.02, 0.01), (x * 0.9, y + 0.01, 0.015), (x * 1.3, y + 0.05 * h, 0.01)], [0.014, 0.011, 0.007], c, cls, 8)
                m.tube([(x * 0.9, y + 0.01, 0.015), (x * 0.9 + 0.02, y + 0.035, 0.03)], [0.009, 0.006], mix(c, '#ffffff', 0.2), cls, 7)
            elif kind == 'pearl':
                m.ball(r * 0.72, c, cls, (x, y, 0.03 if k == 3 else 0.01), seg=14, rings=9)
            else:
                chunk(m, f'{i}{k}', r, c, cls, (x, y, 0.035 if k == 3 else 0.012), (0.72, h, 0.72))
    else:
        R = {3: 0.085, 4: 0.07, 5: 0.058}[g]
        stone(m, kind, R)
        if g >= 4:  # a claw setting
            m.ring(R * 1.1, 0.007, '#d9dde2' if g == 4 else GOLD, 'metal', (0, 0, -0.004), 'z', 28, 6)
            for k in range(4 if g == 4 else 8):
                a = PI / 4 + k * TAU / (4 if g == 4 else 8)
                x, y = math.cos(a), math.sin(a)
                m.tube([(x * R * 1.16, y * R * 1.16, -0.01), (x * R * 1.12, y * R * 1.12, 0.016), (x * R * 0.92, y * R * 0.92, 0.024)], [0.006, 0.006, 0.004], '#eef1f4' if g == 4 else GOLD, 'metal', 6)
        if g == 5:  # the cacique's sun
            for k in range(16):
                a = k * TAU / 16
                with m.at((0, 0, 0), (0, 0, a)):
                    L = 0.036 if k % 2 == 0 else 0.022
                    m.plate([(-0.0085, R * 1.16), (0.0085, R * 1.16), (0, R * 1.16 + L)], 0.007, GOLD, 'metal', (0, 0, -0.004))
                    if k % 2:
                        m.ball(0.006, c, cls, (0, R * 1.16 + L + 0.004, -0.002), seg=8, rings=5)
    return m


# ---------- crafting materials ----------
def tidestone(k):
    m = Model(glow='#6fe6ff', glow_power=1.6)
    m.ball(0.09, lambda v: mix('#1d4f74', '#4fa6c4', 0.5 + 0.5 * math.sin(v[1] * 90 + v[0] * 20)), 'gloss', s=(1.05, 0.82, 0.6), seg=20, rings=12)
    for q in (-0.35, 0.0, 0.35):
        pts = [(x * 0.0945, (q + 0.12 * math.sin(x * 6 + q * 4)) * 0.0738, math.sqrt(max(0.02, 1 - x * x - q * q * 1.3)) * 0.0545) for x in arc(13, -0.8, 0.8)]
        m.tube(pts, 0.0032, '#fff', 'glow', 5)
    return m


def sigil_shard(k):
    m = Model(glow='#ffd27a', glow_power=1.6)
    m.plate([(-0.07, -0.085), (0.03, -0.1), (0.02, -0.05), (0.075, -0.02), (0.045, 0.02), (0.06, 0.08), (-0.01, 0.1), (-0.075, 0.07)], 0.03, lambda v: shade('#77706a', 0.85 + 0.25 * ((v[0] * 31 + v[1] * 47) % 1)), 'soft', bevel=0.3)
    m.tube([(-0.02 + x * 0.05, y * 0.05, 0.0165) for x, y in _spiral(0, 0, 0.08, 1.0, 1.7)], 0.0042, '#fff', 'glow', 5, up=(0, 0, 1))
    m.tube([(-0.066, -0.075, 0.012), (-0.07, 0.062, 0.012), (-0.012, 0.09, 0.012), (0.05, 0.072, 0.012)], 0.004, GOLD, 'metal', 5)
    chunk(m, 'sig', 0.014, '#77706a', 'soft', (0.07, -0.075, 0.01))
    return m


def ember_shard(k):
    m = Model(gem='#e8480c', glow='#ff9a2a', gem_glow=0.6, glow_power=2)
    for x, y, h, r, a in ((0, -0.02, 0.2, 0.03, 0.05), (-0.035, -0.045, 0.12, 0.022, 0.45), (0.036, -0.045, 0.135, 0.023, -0.4), (0.012, -0.055, 0.085, 0.02, -0.1)):
        with m.at((x, y - 0.045, 0.02 if h < 0.1 else 0), (0.05, 0, a)):
            m.lathe([(r * 0.7, 0), (r, h * 0.3), (r * 0.75, h * 0.72), (0, h)], '#fff', 'gem', 6)
    chunk(m, 'emb', 0.045, '#3a2a26', 'soft', (0, -0.085, 0), (1.35, 0.5, 0.9))
    for a in (0.4, 1.6, 2.7):
        m.ball(0.0055, '#fff', 'glow', (0.055 * math.cos(a), -0.072, 0.04 * math.sin(a)), seg=6, rings=4)
    return m


def tideglass(col, glow):
    m = Model(gem=col, glow=glow, gem_glow=0.5, glow_power=1.8)
    m.ball(0.082, '#fff', 'gem', seg=20, rings=14)
    return m


def orb_augment(k):
    """Mended tideglass: gold seams over the cracks, a living leaf-green cross."""
    m = tideglass('#3fae8c', '#c8ffe4')
    for a, b, p in ((0, 0.4, 0), (1.05, -0.35, 1), (2.1, 0.3, 2)):
        with m.at((0, 0, 0), (0, b, a)):
            m.tube([(0.083 * math.cos(t), 0.083 * math.sin(t), 0.006 * math.sin(t * 9 + p)) for t in arc(33, 0, TAU)[:-1]], 0.0032, GOLD, 'metal', 5, closed=True)
    m.box(0.016, 0.07, 0.012, '#fff', 'glow', (0, 0, 0.084))
    m.box(0.07, 0.016, 0.012, '#fff', 'glow', (0, 0, 0.084))
    return m


def orb_alchemy(k):
    m = Model(gem='#ffb02e', gem_glow=0.9)
    m.plate(oval(0.09, 0.09, 28), 0.026, '#c4612f', 'gloss', bevel=0.3)
    m.ring(0.088, 0.007, GOLD, 'metal', (0, 0, 0), 'z', 28, 6)
    m.plate(star(0.07, 0.042, 12), 0.01, GOLD, 'metal', (0, 0, 0.016))
    m.set_gem(0.028, (0, 0, 0.026))
    for q in range(12):
        a = TAU * (q + 0.5) / 12
        m.ball(0.0055, '#ffe2a0', 'metal', (0.073 * math.cos(a), 0.073 * math.sin(a), 0.014), seg=6, rings=4)
    return m


def orb_regal(k):
    m = Model(gem='#9a5be0', gem_glow=0.6)
    m.plate([(-0.085, -0.055), (0.085, -0.055), (0.098, 0.05), (0.05, 0.005), (0, 0.09), (-0.05, 0.005), (-0.098, 0.05)], 0.02, '#e2ae3c', 'metal', bevel=0.35)
    m.tube([(-0.084, -0.046, 0.012), (0.084, -0.046, 0.012)], 0.0062, '#ffe08a', 'metal', 6)
    m.set_gem(0.022, (0, 0.0, 0.014))
    for x in (-0.055, 0.055):
        m.set_gem(0.012, (x, -0.018, 0.012))
    for x, y in ((-0.098, 0.052), (0, 0.093), (0.098, 0.052)):
        m.ball(0.0095, '#f5efe0', 'gloss', (x, y, 0), seg=10, rings=6)
    return m


def orb_annul(k):
    m = Model(glow='#c9b2ff', glow_power=1.2)
    with m.at((0, 0, 0), (0, 0, -0.25)):
        m.lathe([(0, -0.105), (0.036, -0.07), (0.05, -0.005), (0.034, 0.06), (0, 0.112)], lambda v: mix('#120f1a', '#5a4c80', abs(math.sin(v[1] * 70 + v[0] * 40)) * 0.55), 'gloss', 6, sz=0.5)
    m.tube([(-0.026, -0.026, 0.026), (0.026, 0.026, 0.026)], 0.0038, '#fff', 'glow', 5)
    m.tube([(-0.026, 0.026, 0.026), (0.026, -0.026, 0.026)], 0.0038, '#fff', 'glow', 5)
    chunk(m, 'ann', 0.017, '#2a2338', 'gloss', (0.06, -0.07, 0.01))
    chunk(m, 'ann2', 0.012, '#2a2338', 'gloss', (-0.058, 0.055, 0.01))
    return m


def orb_scour(k):
    m = Model()
    r = _rnd('salt')
    for x, y, z, s, a in ((0, 0.0, 0, 0.082, 0.5), (-0.055, -0.03, 0.02, 0.055, 0.2), (0.056, -0.035, 0.018, 0.058, 0.9), (0.02, -0.052, 0.045, 0.042, 0.3), (-0.02, 0.056, 0.01, 0.04, 1.0), (0.05, 0.03, 0.0, 0.036, 0.1)):
        m.box(s, s, s, lambda v, q=r.random(): mix('#ffffff', '#b9d3e2', 0.25 * q + (0.5 if v[1] < 0 else 0.0)), 'gloss', (x, y, z), (0.45, a, a * 0.4), bevel=0.07)
    return m


def orb_divine(k):
    """The pearl in its open shell."""
    m = Model(glow='#fff2d0', glow_power=0.6)
    m.shellfan(0.17, (0, -0.085, -0.02), (-0.15, 0, 0), ribs=9)
    m.ball(0.042, lambda v: mix('#ffffff', '#f3d6e2', 0.5 - v[1] * 10), 'gloss', (0, -0.026, 0.03), seg=20, rings=14)
    m.ring(0.049, 0.0032, GOLD, 'metal', (0, -0.05, 0.03), 'y', 20, 5)
    return m


def prism(k):
    m = Model(gem='#8fe3f2', gem_glow=0.5, glow_power=1.4)
    m.plate([(-0.095, -0.075), (0.095, -0.075), (0, 0.092)], 0.05, '#fff', 'gem', bevel=0.12)
    out = [(-0.099, -0.079), (0.099, -0.079), (0, 0.097)]
    for z in (-0.024, 0.024):
        m.tube([(x, y, z) for x, y in out], 0.0042, GOLD, 'metal', 5, closed=True, up=(0, 0, 1))
    for n, c in enumerate(('#ff5a5a', '#ffb53d', '#5fe08a', '#4aa8ff', '#a06bff')):
        m.tube([(-0.01, 0.02 - n * 0.006, 0.027), (0.05 - n * 0.002, -0.012 - n * 0.0105, 0.027)], 0.0032, c, 'gloss', 5)
    return m


def essence(k):
    m = Model(gem='#d9335c', gem_glow=0.45)
    m.lathe([(0, -0.09), (0.046, -0.088), (0.068, -0.055), (0.066, -0.015), (0.03, 0.035), (0.021, 0.05), (0.021, 0.066)], '#fff', 'gem', 18)
    m.lathe([(0.0, 0.06), (0.026, 0.06), (0.027, 0.072), (0.02, 0.08), (0.019, 0.1), (0, 0.103)], '#a8713f', 'soft', 12)
    m.ring(0.0235, 0.005, '#e8d2a0', 'soft', (0, 0.05, 0), 'y', 14, 6)
    m.ring(0.069, 0.0045, GOLD, 'metal', (0, -0.048, 0), 'y', 24, 5)
    m.tube([(0, -0.06, 0.069), (0, -0.02, 0.07), (0, 0.004, 0.056)], [0.006, 0.0045, 0.003], '#fff4f0', 'gloss', 6)
    m.tube([(0, -0.045, 0.071), (-0.022, -0.022, 0.066), (-0.026, 0.0, 0.054)], [0.0045, 0.0038, 0.0025], '#fff4f0', 'gloss', 6)
    m.tube([(0, -0.036, 0.071), (0.02, -0.018, 0.067), (0.026, 0.002, 0.052)], [0.0045, 0.0038, 0.0025], '#fff4f0', 'gloss', 6)
    return m


def whetstone(k):
    m = Model()
    m.box(0.2, 0.062, 0.05, lambda v: shade('#7f8d90' if v[1] > 0 else '#5b686c', 0.9 + 0.2 * ((v[0] * 43) % 1)), 'soft', (0, 0, 0), (0.35, 0, 0.3), bevel=0.14)
    with m.at((0, 0, 0), (0.35, 0, 0.3)):
        for x in (-0.05, -0.02, 0.012, 0.045):
            m.tube([(x - 0.012, 0.0315, -0.02), (x + 0.012, 0.0315, 0.02)], 0.0016, '#d5dee0', 'soft', 4)
        for x in (-0.08, 0.08):
            for d in (-0.006, 0.004):
                m.tube([(x + d, 0.033, -0.027), (x + d, 0.033, 0.027), (x + d, -0.033, 0.027), (x + d, -0.033, -0.027)], 0.0045, '#a8713f', 'soft', 6, closed=True, up=(1, 0, 0))
        m.shellfan(0.022, (0.0, -0.014, 0.027), ribs=5)
    return m


def mw_coral(k):
    m = Model()
    V = [(-0.1, -0.03, -0.045), (0.1, -0.03, -0.045), (0.1, -0.03, 0.045), (-0.1, -0.03, 0.045), (-0.082, 0.03, -0.028), (0.082, 0.03, -0.028), (0.082, 0.03, 0.028), (-0.082, 0.03, 0.028)]
    F = [(0, 1, 2, 3), (7, 6, 5, 4), (3, 2, 6, 7), (1, 0, 4, 5), (2, 1, 5, 6), (0, 3, 7, 4)]
    with m.at((0, 0, 0), (0.55, -0.45, 0)):
        m.add(V, F, lambda v: '#ff8ea4' if v[1] > 0 else '#c23f60', 'gloss')
        m.tube([(x, 0.031, z) for x, z in ((-0.07, -0.018), (0.07, -0.018), (0.07, 0.018), (-0.07, 0.018))], 0.0025, '#ffd9df', 'gloss', 5, closed=True, up=(0, 1, 0))
        with m.at((0, 0.031, 0), (-PI / 2, 0, 0)):
            for s in _CORAL:
                m.tube([(x * 0.016 * 1.6, y * 0.016, 0) for x, y in s], 0.0024, '#fff0f0', 'gloss', 5, up=(0, 0, 1))
        for x in (-0.05, 0.05):
            m.ball(0.007, '#fff0f0', 'gloss', (x, 0.031, 0), seg=8, rings=5)
    return m


def mw_guanin(k):
    """A leaf beaten from guanin."""
    m = Model()
    W = lambda t: 0.052 * math.sin(PI * min(1, t ** 0.75)) + 0.001
    P = lambda u, v: ((u - 0.5) * 2 * W(v), -0.095 + 0.2 * v, 0.022 * (1 - ((u - 0.5) * 2) ** 2) * math.sin(PI * v) + 0.02 * math.sin(v * 4))
    m.sheet(P, 10, 16, lambda u, v: mix('#ffd968', '#c98a24', abs(u - 0.5) * 1.5), 'metal')
    m.tube([tuple(a + b for a, b in zip(P(0.5, v), (0, 0, 0.002))) for v in arc(12, 0, 0.98)], lambda t: 0.0045 - 0.003 * t, '#fff0b0', 'metal', 6)
    for v in (0.2, 0.34, 0.48, 0.62, 0.76):
        for s in (-1, 1):
            m.tube([tuple(a + b for a, b in zip(P(0.5 + s * q, v + q * 0.22), (0, 0, 0.002))) for q in (0.0, 0.2, 0.42)], 0.0018, '#fff0b0', 'metal', 4)
    m.tube([(0, -0.095, 0), (0.004, -0.112, -0.004), (0.012, -0.124, -0.006)], [0.0045, 0.004, 0.005], '#d99a2e', 'metal', 6)
    return m


def mw_sunstone(k):
    m = Model(gem='#f0780c', gem_glow=0.7)
    m.ball(0.062, '#fff', 'gem', seg=18, rings=12)
    for a in arc(5, 0, PI)[:-1]:
        with m.at((0, 0, 0), (0, a, 0)):
            m.ring(0.07, 0.005, GOLD, 'metal', (0, 0, 0), 'z', 28, 6)
    m.ring(0.072, 0.0065, GOLD, 'metal', (0, 0, 0), 'y', 28, 6)
    for y, h in ((0.07, 1), (-0.07, -1)):
        m.ball(0.013, GOLD, 'metal', (0, y, 0), seg=10, rings=6)
        m.cone(0.009, 0.03, GOLD, 'metal', (0, y + h * 0.008, 0), (0 if h > 0 else PI, 0, 0), 8)
    return m


STACK = [f'gem_{k}_{g}' for k in GEMC for g in range(1, 6)] + list(MARKS) + ['tidestone', 'sigil_shard', 'ember_shard', 'orb_augment', 'orb_alchemy', 'orb_regal', 'orb_annul', 'orb_scour',
         'orb_divine', 'prism', 'essence', 'whetstone', 'mw_coral', 'mw_guanin', 'mw_sunstone']
for _i in STACK:
    ITEMS[_i] = (gemstone if _i.startswith('gem_') else rite if _i.startswith('glyph_r_') else invocation if _i.startswith('glyph_i_') else manual if _i.startswith('manual_') else globals()[_i], _i)
