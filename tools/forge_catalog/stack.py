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


# ---------- supplies ----------
# Real objects for the pack's supplies (public/items/models, loadable by id). The UI keeps the painted icons of PAINTED;
# tonic and bone_key have no painting, so their renders are their icons.
PAINTED = 'reef_fish guava bread leaf salve yuca cord wood shard jade conch shell pearl part sail charm knot sunbird'.split()
ROPE = ('#d2b47c', '#a8874f')


def rock(m, r, s, col, cls, seed, seg=9, rings=6, jit=0.24, p=(0, 0, 0), rot=(0, 0, 0)):
    """A faceted stone: a low ball with its corners knocked about, every face flat."""
    g = _rnd(seed)
    V = [(0, -r, 0)]
    for j in range(1, rings):
        a = PI * j / rings
        for i in range(seg):
            b, q = TAU * (i + 0.5 * (j % 2)) / seg, r * (1 + g.uniform(-jit, jit))
            V.append((q * math.sin(a) * math.sin(b), -q * math.cos(a), q * math.sin(a) * math.cos(b)))
    V.append((0, r, 0))
    ring_ = lambda j, i: 1 + (j - 1) * seg + i % seg
    F = []
    for i in range(seg):
        F += [[0, ring_(1, i + 1), ring_(1, i)], [len(V) - 1, ring_(rings - 1, i), ring_(rings - 1, i + 1)]]
        for j in range(1, rings - 1):
            a, b, c, d = ring_(j, i), ring_(j, i + 1), ring_(j + 1, i + 1), ring_(j + 1, i)
            F += [[a, b, d], [b, c, d]] if j % 2 == 0 else [[a, b, c], [a, c, d]]
    with m.at(p, rot, s):
        for f in F:
            m.add([V[i] for i in f], [[0, 1, 2]], col(g.random()) if callable(col) else col, cls)


def rope(m, pts, r, closed=False, turns=40, cols=ROPE):
    """Three strands laid together along a polyline."""
    P = [Vector(p) for p in pts] + ([Vector(pts[0])] if closed else [])
    L = [0.0]
    for a, b in zip(P, P[1:]):
        L.append(L[-1] + (b - a).length)
    n = max(30, int(turns * 6))
    S = [[], [], []]
    for k in range(n + (0 if closed else 1)):
        d = L[-1] * k / n
        j = next((j for j in range(len(P) - 1) if L[j + 1] >= d), len(P) - 2)
        p = P[j].lerp(P[j + 1], (d - L[j]) / max(1e-9, L[j + 1] - L[j]))
        ax = (P[j + 1] - P[j]).normalized()
        u = ax.cross(Vector((0, 0, 1))) if abs(ax.z) < 0.9 else ax.cross(Vector((1, 0, 0)))
        u.normalize()
        w = ax.cross(u)
        for s in range(3):
            a = TAU * (turns * k / n + s / 3)
            S[s].append(p + (u * math.cos(a) + w * math.sin(a)) * r * 0.62)
    for s in range(3):
        m.tube(S[s], r * 0.66, cols[s % len(cols)], 'soft', 8, closed=closed, up=(0, 0, 1))


def _smooth(pts, k=5, closed=False):
    P = [Vector(p) for p in pts]
    n = len(P)
    at = lambda i: P[i % n] if closed else P[max(0, min(n - 1, i))]
    out = []
    for i in range(n if closed else n - 1):
        a, b, c, d = at(i - 1), at(i), at(i + 1), at(i + 2)
        for q in range(k):
            t = q / k
            out.append(((2 * b) + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3) / 2)
    return out if closed else out + [P[-1]]


def sup_tonic(i):
    m = Model()
    skin = lambda v: mix(mix('#7a4312', '#d99a3c', 0.5 + 0.35 * math.sin(math.atan2(v[0], v[2]) * 2 + v[1] * 34) + 0.15 * math.sin(v[0] * 120 - v[1] * 75)), '#4a260a', max(0, math.sin(v[0] * 310 + v[1] * 130) * math.sin(v[2] * 270 - v[1] * 230) - 0.45))
    prof = [(0, -0.11), (0.035, -0.108), (0.062, -0.09), (0.074, -0.06), (0.068, -0.028), (0.045, -0.006), (0.03, 0.01), (0.034, 0.026), (0.044, 0.044), (0.04, 0.064), (0.024, 0.078), (0.017, 0.092), (0.019, 0.102)]
    fine = [(r0 + (r1 - r0) * t / 3, y0 + (y1 - y0) * t / 3) for (r0, y0), (r1, y1) in zip(prof, prof[1:]) for t in range(3)] + [prof[-1]]
    m.lathe(fine, skin, 'gloss', 44)
    m.lathe([(0.019, 0.098), (0.022, 0.108), (0.02, 0.112), (0.012, 0.11)], '#4a2c14', 'soft', 14)
    # the stopper is a turned hardwood knob tied down to the neck, so it never reads as a cork
    m.lathe([(0.015, 0.108), (0.01, 0.114), (0.007, 0.119), (0.014, 0.126), (0.017, 0.135), (0.012, 0.143), (0, 0.146)], lambda v: mix('#2a150a', '#7a4a26', 0.5 + 0.5 * math.sin(v[1] * 700 + v[0] * 300)), 'gloss', 18)
    m.ring(0.0085, 0.0022, ROPE[0], 'soft', (0, 0.119, 0), 'y', 14, 4)
    for x in (-1, 1):
        m.tube([(x * 0.009, 0.119, 0.004), (x * 0.023, 0.108, 0.006), (x * 0.021, 0.088, 0.012)], 0.0018, ROPE[0], 'soft', 4)
    m.wrap(-0.004, 0.018, lambda y: 0.0325, '#7a2f22', 0.0042, sz=1.0, seg=18)
    rope(m, _smooth([(0.022, 0.008, 0.028), (0.05, -0.004, 0.05), (0.066, -0.036, 0.062), (0.058, -0.054, 0.074)]), 0.0036, turns=12)
    m.ring(0.006, 0.0022, GOLD, 'metal', (0.058, -0.058, 0.074), 'z', 10, 4)
    m.ball(0.0165, '#f6f1ea', 'gloss', (0.058, -0.078, 0.074), seg=16, rings=10)
    rope(m, _smooth([(-0.022, 0.008, 0.028), (-0.038, -0.014, 0.05), (-0.034, -0.038, 0.066)]), 0.0032, turns=8)
    for x in (-1, 0, 1):
        m.tube([(-0.034, -0.038, 0.066), (-0.034 + x * 0.007, -0.056, 0.07)], [0.003, 0.0008], ROPE[0], 'soft', 4)
    return m


def sup_bone_key(i):
    m = Model()
    bone = lambda v: mix('#e9dcb8', '#9a8258', 0.5 + 0.5 * math.sin(v[1] * 190 + v[0] * 75) * math.sin(v[0] * 140))
    with m.at((0, 0, 0), (0, 0, -0.62)):
        bow = [(0.036 * math.sin(a), 0.062 + 0.038 * math.cos(a), 0) for a in [TAU * q / 24 for q in range(24)]]
        m.tube(bow, [0.0125 + 0.003 * math.cos(3 * TAU * q / 24) for q in range(24)], bone, 'soft', 9, closed=True, up=(0, 0, 1))
        for x in (-1, 1):
            m.ball(0.017, bone, 'soft', (x * 0.03, 0.093, 0), seg=10, rings=7)
        m.tube([(0, 0.024, 0), (0, 0.008, 0), (0.001, -0.03, 0), (0, -0.07, 0), (0, -0.1, 0)], [0.0185, 0.0115, 0.0098, 0.0105, 0.0125], bone, 'soft', 10)
        for x in (-1, 1):
            m.ball(0.0135, bone, 'soft', (x * 0.0065, -0.106, 0), seg=10, rings=6)
        for y, L in ((-0.062, 0.036), (-0.089, 0.046)):  # the ward teeth
            m.box(L, 0.016, 0.014, '#d8c79c', 'soft', (L / 2 + 0.004, y, 0), bevel=0.25)
        m.box(0.012, 0.018, 0.014, '#d8c79c', 'soft', (0.047, -0.077, 0), bevel=0.25)
        m.wrap(0.004, 0.022, lambda y: 0.0122, '#7a2f22', 0.0034, seg=14)
        for y in (-0.012, -0.02):
            m.ring(0.011, 0.0015, '#5a4426', 'gloss', (0, y, 0), 'y', 14, 4)
    return m


def sup_reef_fish(i):
    m = Model()
    skin = lambda v: mix(mix('#e8eef0', '#6f8fa8', max(0, min(1, v[1] * 26 + 0.45))), '#31485e', 0.5 if math.sin(v[0] * 420) * math.sin(v[1] * 420) > 0.5 else 0)
    with m.at((0, 0, 0), (0, 0, -0.3)):
        xs = [-0.105, -0.097, -0.082, -0.06, -0.035, -0.008, 0.02, 0.046, 0.066, 0.082]
        rs = [0.004, 0.018, 0.033, 0.046, 0.053, 0.05, 0.04, 0.026, 0.014, 0.011]
        P = _smooth([(x, 0, 0) for x in xs], 3)
        R = [rs[min(len(rs) - 2, k // 3)] + (rs[min(len(rs) - 1, k // 3 + 1)] - rs[min(len(rs) - 2, k // 3)]) * (k % 3) / 3 for k in range(len(P))]
        m.tube(P, R, skin, 'gloss', 24, flat=0.42, up=(0, 0, 1))
        m.plate([(0.076, 0.008), (0.135, 0.052), (0.12, 0.012), (0.114, 0), (0.12, -0.012), (0.135, -0.05), (0.076, -0.008)], 0.005, '#5d7488', 'soft')
        m.plate([(-0.055, 0.04), (-0.034, 0.078), (-0.022, 0.062), (-0.008, 0.074), (0.004, 0.058), (0.018, 0.064), (0.05, 0.022)], 0.004, '#5d7488', 'soft')
        m.plate([(-0.005, -0.04), (0.024, -0.066), (0.048, -0.02)], 0.004, '#7a93a6', 'soft')
        for z in (-1, 1):
            m.plate([(-0.048, -0.004), (-0.012, -0.03), (-0.024, -0.006)], 0.003, '#8aa2b4', 'soft', (0, 0, z * 0.024), (0, -z * 0.18, 0))
            m.ball(0.0105, '#e8c24c', 'gloss', (-0.075, 0.009, z * 0.0145), (1, 1, 0.45), 12, 8)
            m.ball(0.0062, '#10141a', 'gloss', (-0.076, 0.009, z * 0.019), (1, 1, 0.5), 10, 6)
            m.tube([(-0.055, 0.032, z * 0.016), (-0.045, 0.008, z * 0.022), (-0.052, -0.026, z * 0.016)], 0.0018, '#4a6276', 'soft', 4)
        m.tube([(-0.104, -0.004, 0), (-0.092, -0.011, 0.009), (-0.083, -0.014, 0.011)], 0.0022, '#4a3038', 'soft', 4)
    return m


def sup_guava(i):
    m = Model()
    with m.at((0, -0.006, 0), (0.1, 0.55, 0.22)):
        rind = lambda v: mix('#c9c23c', '#6f8a24', max(0, min(1, -v[1] * 9 + 0.35 + 0.2 * math.sin(v[0] * 190) * math.sin(v[2] * 170))))
        with m.at((0, 0, 0), (-PI / 2, 0, 0), (1, 0.8, 1.18)):
            m.ball(0.082, rind, 'gloss', seg=24, rings=10, half=True)
        egg = lambda k, z: [(x, y, z) for x, y in oval(0.082 * k, 0.097 * k, 26)]
        for k0, k1, z0, z1, col in ((1.0, 0.91, 0.0, 0.002, '#e8d96a'), (0.91, 0.84, 0.002, 0.003, '#f7b9a0'), (0.84, 0.5, 0.003, 0.009, '#f0646a'), (0.5, 0.001, 0.009, 0.005, '#f7878a')):
            a, b = egg(k0, z0), egg(k1, z1)
            m.add(a + b, [[j, (j + 1) % 26, 26 + (j + 1) % 26, 26 + j] for j in range(26)], col, 'soft')
        g = _rnd(i)
        for k in range(26):
            a, q = TAU * k / 26 + g.uniform(-0.1, 0.1), g.uniform(0.58, 0.74)
            m.ball(0.0046, '#f2dfae', 'gloss', (0.082 * q * math.sin(a), 0.097 * q * math.cos(a), 0.01), (0.8, 1.2, 0.8), 7, 4)
        m.tube([(0, 0.094, -0.008), (0.004, 0.108, -0.006), (0.016, 0.118, -0.004)], [0.007, 0.0045, 0.0035], '#5e4a22', 'soft', 6)
        for k in range(5):
            a = TAU * k / 5
            m.cone(0.004, 0.014, '#4a3418', 'soft', (0.006 * math.sin(a), -0.094, 0.006 * math.cos(a) - 0.008), (PI - 0.6 * math.cos(a), 0, 0.6 * math.sin(a)), 5)
    return m


def sup_bread(i):
    m = Model()
    g = _rnd(i)
    spots = [(g.uniform(-0.08, 0.08), g.uniform(-0.08, 0.08), g.uniform(0.008, 0.022)) for _ in range(34)]

    def crust(v):
        burn = max([max(0, 1 - math.hypot(v[0] - x, v[2] - z) / r) for x, z, r in spots])
        c = mix('#e9cc92', '#c99452', 0.5 + 0.5 * math.sin(v[0] * 160) * math.sin(v[2] * 140))
        return mix(c, '#5e3414', min(1, burn * 1.5))

    with m.at((0, 0, 0), (PI / 2 - 0.5, 0, 0)):
        top = [(0.0, 0.017), *[(0.1 * k / 12, 0.017 - 0.005 * (k / 12) ** 2) for k in range(1, 12)], (0.104, 0.006), (0.101, -0.006), (0.085, -0.011), (0, -0.012)]
        n = 40
        V, F = [], []
        for r, y in top:
            for q in range(n):
                a = TAU * q / n
                w = 1 + 0.045 * math.sin(3 * a + 1) + 0.028 * math.sin(7 * a)
                V.append((r * w * math.sin(a), y + (g.uniform(-0.0022, 0.0022) if r else 0), r * w * math.cos(a) * 0.93))
        for j in range(len(top) - 1):
            F += [(j * n + q, (j + 1) * n + q, (j + 1) * n + (q + 1) % n, j * n + (q + 1) % n) for q in range(n)]
        m.add(V, F, crust, 'soft')
        for _ in range(16):  # blisters
            x, z = g.uniform(-0.065, 0.065), g.uniform(-0.06, 0.06)
            m.ball(g.uniform(0.005, 0.01), mix('#d9ac66', '#8a5422', g.random()), 'gloss', (x, 0.014, z), (1, 0.45, 1), 7, 4)
    return m


def sup_leaf(i):
    m = Model()
    knot = Vector((-0.038, -0.045, 0))
    g = _rnd(i)
    for k, (a, L) in enumerate(((-0.25, 0.1), (0.12, 0.12), (0.45, 0.14), (0.75, 0.15), (1.05, 0.13), (1.35, 0.11), (1.7, 0.09), (0.62, 0.1), (0.95, 0.09))):
        d = Vector((math.sin(a), math.cos(a), g.uniform(-0.15, 0.2))).normalized()
        base = knot + d * g.uniform(0.045, 0.075)
        leaf(m, base, d, L, 0.027, ('#3f7a34', '#527f2c', '#2f6a30')[k % 3])
        m.tube([base, base + d * L * 0.82 + Vector((0, 0, -0.008))], [0.0024, 0.0006], '#9cc65a', 'soft', 4)
        m.tube([knot, base + d * 0.012], 0.0034, '#6f8a34', 'soft', 5)
        m.tube([knot, knot - d * g.uniform(0.045, 0.072)], [0.0038, 0.0032], '#7c9a3a', 'soft', 6)
    with m.at(along(knot - Vector((0.006, 0.007, 0)), (0.6, 0.72, 0))):
        m.wrap(-0.002, 0.026, 0.011, ROPE[0], 0.0036, sz=0.8)
    rope(m, _smooth([knot + Vector((0, 0, 0.014)), knot + Vector((0.02, -0.028, 0.016)), knot + Vector((0.046, -0.042, 0.012))]), 0.0034, turns=9)
    m.ball(0.0058, '#6a4a2a', 'gloss', knot + Vector((0.048, -0.043, 0.012)), seg=8, rings=5)
    return m


def sup_salve(i):
    m = Model()
    clay = lambda v: mix('#8a4324', '#c4784a', 0.5 + 0.5 * math.sin(v[1] * 70 + math.sin(v[0] * 90) * 1.5) * math.sin(v[2] * 55 + v[0] * 40))
    with m.at((0, -0.008, 0), (0.42, 0, 0)):
        prof = [(0, -0.085), (0.054, -0.085), (0.078, -0.062), (0.092, -0.022), (0.086, 0.016), (0.064, 0.042), (0.066, 0.052), (0.079, 0.064), (0.08, 0.074), (0.072, 0.079), (0.063, 0.072), (0.06, 0.05)]
        fine = [(r0 + (r1 - r0) * t / 2, y0 + (y1 - y0) * t / 2) for (r0, y0), (r1, y1) in zip(prof, prof[1:]) for t in range(2)] + [prof[-1]]
        m.lathe(fine, clay, 'soft', 28)
        m.lathe([(0.062, 0.06), (0.046, 0.065), (0.03, 0.063), (0.014, 0.069), (0, 0.072)], lambda v: mix('#4e0a10', '#b0222c', (v[1] - 0.06) * 70), 'gloss', 24)
        m.spiral((0, 0.07, 0), 0.034, 0.0045, '#c8343c', 'gloss', 1.6, (PI / 2, 0, 0))
        m.tube([(-0.03, 0.07, 0.052), (-0.036, 0.077, 0.064), (-0.042, 0.072, 0.077), (-0.042, 0.052, 0.074), (-0.04, 0.032, 0.07)], [0.006, 0.0062, 0.005, 0.004, 0.0052], '#8a141e', 'gloss', 8)
        m.ring(0.066, 0.0035, '#6a3018', 'soft', (0, 0.042, 0), 'y', 28, 5)
    return m


def sup_yuca(i):
    m = Model()
    bark = lambda v: mix(mix('#5a3820', '#96663e', 0.5 + 0.5 * math.sin(v[1] * 330 + math.sin(v[0] * 120) * 2)), '#c9a070', 0.55 if math.sin(v[0] * 260 + v[2] * 180) * math.sin(v[1] * 210 - v[2] * 90) > 0.7 else 0)
    P = _smooth([(-0.078, -0.05, 0.012), (-0.04, -0.028, 0), (0.0, 0.0, -0.004), (0.045, 0.03, 0), (0.085, 0.056, 0), (0.112, 0.08, 0)], 6)
    n = len(P)
    m.tube(P, lambda t: 0.047 * (1 - t) ** 0.3 * (1 + 0.04 * math.sin(t * 47)) + 0.006 if t > 0.5 else 0.047 + 0.003 * math.sin(t * 31), bark, 'soft', 16)
    d = (P[0] - P[1]).normalized()
    with m.at(along(P[0], d)):  # the cut end: pale flesh, a woody heart, the bark's rim
        m.lathe([(0.047, -0.001), (0.043, 0.004), (0, 0.005)], '#f2e6c4', 'soft', 24)
        m.ring(0.045, 0.0038, '#a8764a', 'soft', (0, 0.002, 0), 'y', 24, 5)
        m.lathe([(0.009, 0.004), (0.006, 0.02), (0.002, 0.024)], '#d9c493', 'soft', 8)
        for k in range(14):
            a = TAU * k / 14
            m.tube([(0.011 * math.sin(a), 0.0055, 0.011 * math.cos(a)), (0.035 * math.sin(a + 0.1), 0.0055, 0.035 * math.cos(a + 0.1))], [0.0012, 0.0004], '#d9c493', 'gloss', 3)
    g = _rnd(i)
    for _ in range(9):
        k = g.randrange(4, n - 3)
        a = g.uniform(0, TAU)
        base = P[k] + Vector((0.035 * math.sin(a), -0.02 * math.sin(a), 0.04 * math.cos(a)))
        m.tube([base, base + Vector((g.uniform(-0.02, 0.02), -0.025, g.uniform(-0.01, 0.02)))], [0.0022, 0.0004], '#6a4a2c', 'soft', 4)
    return m


def sup_cord(i):
    m = Model()
    with m.at((0, 0, 0), (-0.75, 0, 0)):
        coil = []
        for q in range(5 * 22 + 1):
            a, t = TAU * q / 22, q / (5 * 22)
            r = 0.078 + 0.008 * math.sin(t * 23)
            coil.append((r * math.sin(a), -0.028 + 0.056 * t + 0.004 * math.sin(a * 2), r * math.cos(a)))
        rope(m, coil, 0.0105, turns=34)
        end = coil[-1]
        tail = _smooth([end, (0.05, 0.024, 0.085), (0.085, -0.02, 0.085), (0.075, -0.045, 0.1), (0.04, -0.048, 0.112)], 5)
        rope(m, tail, 0.0095, turns=7)
        with m.at(along((0.044, -0.048, 0.111), (-1, -0.02, 0.3))):
            m.wrap(-0.006, 0.01, 0.0105, '#7a2f22', 0.003)
            for k in range(7):
                a = TAU * k / 7
                m.tube([(0, 0.008, 0), (0.008 * math.sin(a), 0.038, 0.008 * math.cos(a))], [0.0034, 0.0008], ROPE[k % 2], 'gloss', 4)
    return m


def sup_wood(i):
    m = Model()
    g = _rnd(i)
    bark = lambda v: mix('#3a2414', '#8a5c34', 0.5 + 0.5 * math.sin(math.atan2(v[0], v[2]) * 17 + math.sin(v[1] * 90) * 1.4))

    def log(c, L, r):
        with m.at(c, (PI / 2, 0, 0)):
            n = 22
            ys = [-L / 2, -L / 2 + 0.008, -L * 0.25, 0, L * 0.25, L / 2 - 0.008, L / 2]
            V = [(q * math.sin(TAU * k / n), y, q * math.cos(TAU * k / n)) for j, y in enumerate(ys) for k in range(n) for q in [r * (0.94 if j in (0, 6) else 1.0 + (0.09 if k % 2 else -0.04) + g.uniform(-0.04, 0.04))]]
            m.add(V, [(j * n + k, j * n + (k + 1) % n, (j + 1) * n + (k + 1) % n, (j + 1) * n + k) for j in range(6) for k in range(n)], bark, 'soft')
            for s in (-1, 1):
                y = s * L / 2
                face = [(r * 0.94, y), (r * 0.8, y + s * 0.002), (0, y + s * 0.0025)]
                m.lathe(face if s > 0 else face[::-1], '#d8a868', 'soft', 18)
                for q in (0.62, 0.38, 0.16):
                    m.ring(r * q, 0.0015, '#8a5a2c', 'gloss', (0, y + s * 0.0022, 0), 'y', 18, 4)
                m.tube([(0, y + s * 0.003, 0), (r * 0.82, y + s * 0.003, r * g.uniform(-0.3, 0.3))], [0.0022, 0.0004], '#5a3416', 'soft', 3)

    with m.at((0, 0, 0), (0.42, 0.66, 0)):
        for k, (x, y) in enumerate(((-0.062, -0.035), (0, -0.04), (0.063, -0.034), (-0.03, 0.017), (0.032, 0.015), (0.001, 0.068))):
            log((x, y, g.uniform(-0.016, 0.016)), 0.17 + g.uniform(-0.01, 0.012), 0.031)
        m.cone(0.012, 0.028, bark, 'soft', (-0.008, 0.094, 0.03), (0, 0, 0.5), 7)
    return m


def sup_shard(i):
    m = Model()
    g = _rnd(i)
    obs = lambda q: mix('#07080c', '#3a4256', q ** 3)
    for x, y, z, L, r, tz, tx in ((0.0, -0.06, 0, 0.17, 0.042, -0.1, 0), (-0.05, -0.062, 0.02, 0.1, 0.028, 0.5, 0.2), (0.052, -0.062, 0.015, 0.11, 0.03, -0.55, 0.15), (0.028, -0.066, 0.05, 0.062, 0.021, -0.2, 0.55),
                                 (-0.085, -0.07, -0.01, 0.06, 0.02, 0.85, 0), (0.082, -0.07, -0.02, 0.066, 0.02, -0.9, -0.2), (-0.02, -0.05, -0.04, 0.12, 0.03, 0.28, -0.3)):
        n = 5
        V = [(r * (1.12 if h == 0.32 else 1) * (1 + g.uniform(-0.3, 0.3)) * math.sin(TAU * k / n), h * L + g.uniform(-0.008, 0.008), r * (1 + g.uniform(-0.3, 0.3)) * math.cos(TAU * k / n)) for h in (0.02, 0.32, 0.64) for k in range(n)] + [(r * g.uniform(-0.3, 0.3), L, r * g.uniform(-0.3, 0.3)), (0, 0, 0)]
        with m.at((x, y, z), (tx, 0, tz)):
            for k in range(n):
                a, b = k, (k + 1) % n
                for f in ((a, b, b + n), (a, b + n, a + n), (a + n, b + n, b + 2 * n), (a + n, b + 2 * n, a + 2 * n), (a + 2 * n, b + 2 * n, 3 * n), (b, a, 3 * n + 1)):
                    m.add([V[q] for q in f], [[0, 1, 2]], obs(g.random()), 'gloss')
    rock(m, 0.05, (1.9, 0.35, 1.2), lambda q: mix('#2c2824', '#57504a', q), 'soft', i, 16, 8, 0.25, (0, -0.066, 0))
    return m


def sup_jade(i):
    m = Model()
    green = lambda q: mix('#8a7a52', '#4a5a30', (q - 0.86) * 7) if q > 0.86 else mix('#0d4222', '#58b46c', q ** 1.6)
    rock(m, 0.088, (1.05, 1.0, 0.82), green, 'gloss', i, 12, 10, 0.24)
    rock(m, 0.036, (1.1, 0.8, 1.0), green, 'gloss', i + 'a', 9, 7, 0.3, (0.07, -0.058, 0.042), (0.3, 0.5, 0.2))
    rock(m, 0.028, (1.0, 0.85, 1.0), green, 'gloss', i + 'b', 9, 7, 0.3, (-0.072, -0.064, 0.038), (0.1, 1.2, -0.3))
    rock(m, 0.05, (1.7, 0.3, 1.2), lambda q: mix('#4a4436', '#7a6c50', q), 'soft', i + 'c', 9, 4, 0.2, (0, -0.082, 0))
    return m


def snail(m, a, b, prof, col, inner, lipcol, mouth, flare=0.014, nu=34, nv=50):
    """A sea snail from the siphon (a) to the spire (b): prof = (t, radius); mouth = (t centre, t half, angle half, angle) pressed into the front."""
    a, b = Vector(a), Vector(b)
    L = (b - a).length
    t0, th, qh, q0 = mouth

    def R(t):
        for (y0, r0), (y1, r1) in zip(prof, prof[1:]):
            if t <= y1:
                return r0 + (r1 - r0) * (t - y0) / (y1 - y0)
        return prof[-1][1]

    def depth(q, t):
        return math.hypot(math.atan2(math.sin(q - q0), math.cos(q - q0)) / qh, (t - t0) / th)

    def at(q, t, out=0.0):
        d = depth(q, t)
        r = R(t) * (1 - 0.7 * max(0, 1 - d * d) ** 0.6) + (flare * math.exp(-((d - 1.1) / 0.22) ** 2) if math.sin(q - q0) < 0.4 else 0) + out
        return (r * math.sin(q), L * t, r * math.cos(q))

    def skin(u, v):
        d = depth(u * TAU, v)
        return mix(inner, lipcol, d ** 2.2) if d < 1.05 else col(u * TAU, v)

    with m.at(along(a, b - a)):
        m.sheet(lambda u, v: at(u * TAU, v), nu, nv, skin, 'gloss', wrap=True)
        lip = [at(q0 + qh * 1.06 * math.sin(TAU * k / 30), max(0.01, t0 + th * 1.06 * math.cos(TAU * k / 30)), 0.002) for k in range(30)]
        m.tube(lip, 0.0052, lipcol, 'soft', 7, closed=True, up=(0, 0, 1))
    return L, R


def sup_conch(i):
    m = Model()
    skin = lambda q, t: mix(mix('#f4d0ae', '#d98a68', 0.5 + 0.5 * math.sin(q * 3 + t * 46)), '#fbeede', 0.8 if math.sin(t * 120) > 0.7 else 0)
    prof = [(0, 0.012), (0.1, 0.03), (0.24, 0.062), (0.4, 0.078), (0.52, 0.064), (0.58, 0.05), (0.62, 0.056), (0.72, 0.034), (0.76, 0.04), (0.85, 0.02), (0.88, 0.025), (1.0, 0.002)]
    a, b = Vector((-0.082, -0.084, 0)), Vector((0.078, 0.09, 0))
    L, R = snail(m, a, b, prof, skin, '#b82c50', '#f8b0a8', (0.29, 0.25, 1.15, -0.35), 0.026)
    with m.at(along(a, b - a)):
        for t, n, size in ((0.44, 8, 0.03), (0.62, 7, 0.02), (0.76, 6, 0.014), (0.88, 5, 0.009)):  # the crown of spines
            for k in range(n):
                q = TAU * k / n + t * 7
                if t < 0.5 and abs(math.atan2(math.sin(q + 0.35), math.cos(q + 0.35))) < 1.3:
                    continue
                r = R(t) * 0.92
                m.cone(size * 0.5, size, lambda v, size=size: mix('#e8b492', '#fbeede', v[1] / size), 'gloss', (r * math.sin(q), t * L, r * math.cos(q)), (math.cos(q) * 1.25, 0, -math.sin(q) * 1.25), 7)
    return m


def sup_shell(i):
    m = Model()
    prof = [(0, 0.014), (0.12, 0.048), (0.28, 0.072), (0.44, 0.068), (0.55, 0.045), (0.58, 0.053), (0.7, 0.031), (0.73, 0.038), (0.83, 0.02), (0.86, 0.025), (0.93, 0.011), (1.0, 0.001)]
    band = lambda q, t: mix(mix('#f4e2c0', '#a0522a', 0.9 if math.sin(q * 9 + t * 14) > 0.3 else 0), '#fbf0da', 0.85 if math.sin(t * 44) > 0.75 else 0)
    a, b = Vector((-0.09, -0.062, 0)), Vector((0.1, 0.072, 0))
    L, R = snail(m, a, b, prof, band, '#7a3a24', '#f7dcc4', (0.25, 0.21, 0.95, -0.3), 0.01, 36, 60)
    with m.at(along(a, b - a)):
        for t, r in ((0.565, 0.05), (0.715, 0.035), (0.845, 0.023)):
            m.ring(r, 0.0022, '#7a4420', 'soft', (0, t * L, 0), 'y', 24, 4)
    return m


def sup_pearl(i):
    m = Model()
    m.ball(0.082, lambda v: mix(mix('#f7f3ec', '#f0d8dc', 0.5 + 0.5 * math.sin(v[0] * 34 + v[1] * 21)), '#d3e4ea', 0.5 + 0.5 * math.sin(v[1] * 29 - v[2] * 24)), 'gloss', (0, 0.01, 0), seg=28, rings=18)
    m.shellfan(0.13, (0, -0.052, -0.072), (-0.55, 0, 0), '#d9c4ac', '#8a6a58', 9, 0.34)
    m.ring(0.043, 0.009, '#a98a72', 'soft', (0, -0.062, 0), 'y', 22, 6)  # the cushion of flesh it grew in
    return m


def sup_part(i):
    m = Model()
    g = _rnd(i)
    with m.at((0, 0, 0), (0.75, 0.35, 0.3)):
        for x, y, rot, w, L in ((-0.042, -0.026, 0.05, 0.045, 0.2), (0.046, -0.024, -0.08, 0.045, 0.19), (0.006, 0.0, PI / 2 + 0.05, 0.046, 0.21), (-0.012, 0.028, -0.6, 0.05, 0.22)):
            with m.at((x, y, 0), (0, rot, 0)):
                m.box(w, 0.022, L, lambda v: mix('#3e2614', '#8a5c34', 0.5 + 0.5 * math.sin(v[0] * 520 + math.sin(v[2] * 30) * 2)), 'soft')
                for k in range(5):  # grain
                    u = -w * 0.38 + w * 0.19 * k
                    m.tube([(u, 0.0114, -L * 0.46), (u + g.uniform(-0.004, 0.004), 0.0117, 0), (u, 0.0114, L * 0.46 * g.uniform(0.5, 1))], 0.0011, '#4a2e18' if k % 2 else '#a87644', 'soft', 3)
                for z in (-L * 0.36, L * 0.36):
                    m.ball(0.0075, '#5a5f66', 'metal', (g.uniform(-0.008, 0.008), 0.012, z), (1, 0.55, 1), 9, 5)
    return m


def sup_sail(i):
    m = Model()
    cloth = lambda v: mix('#e4d6b6', '#a8987a', 0.5 + 0.5 * math.sin(v[0] * 44 + math.sin(v[1] * 70) * 1.6) * math.sin(v[1] * 38 + v[0] * 20))
    with m.at((0, 0, 0), (0.62, 0.4, 0.06)):
        for k, (w, d, dx) in enumerate(((0.19, 0.15, 0.0), (0.185, 0.145, 0.006), (0.178, 0.14, -0.004))):
            y = -0.032 + 0.028 * k
            m.box(w, 0.024, d, cloth, 'soft', (dx, y, 0), bevel=0.42)
            m.tube([(-w / 2 + dx, y + 0.004, d / 2), (dx, y + 0.008, d / 2 + 0.002), (w / 2 + dx, y + 0.002, d / 2)], 0.0022, '#8a7a5c', 'soft', 4)
        m.sheet(lambda u, v: (-0.09 + 0.155 * u * (1 - 0.35 * v), 0.038 + 0.004 * math.sin(u * 9 + v * 4), -0.07 + 0.14 * v), 8, 6, lambda u, v: mix('#eadfc2', '#b9a988', v * 0.7 + 0.3 * math.sin(u * 11) ** 2), 'soft')
        for x in (0.04, 0.055):
            rope(m, _smooth([(x, 0.044, -0.072), (x, 0.044, 0.072), (x, 0.012, 0.086), (x, -0.038, 0.078), (x, -0.049, 0), (x, -0.038, -0.078), (x, 0.012, -0.086)], 4, True), 0.0034, True, 14)
        m.ball(0.008, '#e9dcc0', 'gloss', (0.048, 0.049, 0.05), (1.6, 0.8, 0.8), 9, 6)
    return m


def sup_charm(i):
    m = Model()
    a = Vector((-0.085, -0.095, 0))
    d = Vector((0.63, 0.78, 0)).normalized()
    with m.at(along(a, d)):
        def vane(side):
            def f(u, v):
                y = 0.05 + 0.2 * v
                w = 0.04 * math.sin(PI * min(1, v * 0.9 + 0.06)) ** 0.7 * (1 if side < 0 else 0.75)
                notch = 0.72 if side < 0 and 0.28 < v < 0.34 or side > 0 and 0.55 < v < 0.6 else 1
                return (side * w * u * notch, y + 0.028 * u - 0.012, -0.016 * v * v - 0.006 * u * u)

            return f

        for side in (-1, 1):
            m.sheet(vane(side), 6, 26, lambda u, v: mix(mix('#f4f0e6', '#c4bcae', 0.6 if math.sin(v * 80 + u * 3) > 0.4 else 0), '#8f887c', max(0, 0.25 - v) * 3), 'soft')
        m.tube([(0, 0, 0), (0, 0.08, 0.001), (0.001, 0.17, -0.006), (0, 0.246, -0.018)], [0.0045, 0.0036, 0.0022, 0.0005], '#fbf6e8', 'gloss', 6)
        m.wrap(0.026, 0.042, 0.0052, '#b98a34', 0.0028, cls='metal')
    return m


def sup_knot(i):
    m = Model()
    P = [(0.0, 0.0, 0.0)] * 0
    for q in range(120):  # a mat knot: three turns round with four bights, over and under
        t = TAU * 3 * q / 120
        r = 0.064 + 0.03 * math.cos(4 * t / 3)
        P.append((r * math.cos(t), r * math.sin(t), 0.011 * math.sin(8 * t / 3)))
    rope(m, P, 0.0105, True, 30, ('#e0b452', '#a87a28', '#c99a3c'))
    m.ring(0.019, 0.0052, '#8a5a22', 'gloss', (0, 0, -0.004), 'z', 20, 6)
    return m


def sup_sunbird(i):
    m = Model()
    top = Vector((0.062, 0.062, 0))
    for k, (dx, dy, L, w) in enumerate(((-1.0, -0.42, 0.14, 0.026), (-0.8, -0.75, 0.17, 0.03), (-0.45, -1.0, 0.13, 0.024))):
        d = Vector((dx, dy, 0)).normalized()
        base = top + Vector((-0.012, -0.012, 0.004 * k))
        m.feather(base, d, L, w, '#e8a31e', '#8a5212', curl=0.05, band='#f7c948')
        for s in (-1, 1):
            for j in range(5):  # barbs
                t = 0.3 + 0.11 * j
                p = base + d * L * t
                side = Vector((-d.y, d.x, 0)) * s
                m.tube([p + Vector((0, 0, 0.004)), p + d * L * 0.1 + side * w * 0.9 * (1 - t * 0.6)], [0.0016, 0.0004], '#f9d766' if j % 2 else '#b9741a', 'soft', 3)
    with m.at(along(top + Vector((-0.02, -0.02, 0.004)), (0.68, 0.73, 0))):
        m.wrap(0.0, 0.042, 0.0105, '#6a3a1c', 0.0036)
    rope(m, _smooth([top + Vector((0.006, 0.008, 0)), (0.092, 0.078, 0), (0.108, 0.108, 0), (0.084, 0.11, 0), (0.078, 0.084, 0)], 5), 0.0038, turns=16, cols=('#6a4224', '#4a2c16'))
    for x1, y1, col in ((0.09, -0.035, '#c8402f'), (0.052, -0.07, '#1c8a78')):
        m.tube(_smooth([top, (x1 - 0.004, y1 + 0.05, 0.012), (x1, y1, 0.012)]), 0.0022, '#6a4224', 'soft', 4)
        m.ball(0.0085, col, 'gloss', (x1, y1, 0.012), seg=10, rings=6)
        m.ball(0.006, '#e0b455', 'metal', (x1 - 0.001, y1 + 0.014, 0.012), seg=8, rings=5)
    return m


SUPPLY = PAINTED + ['tonic', 'bone_key']
STACK += SUPPLY
for _i in SUPPLY:
    ITEMS[_i] = (globals()['sup_' + _i], _i)
