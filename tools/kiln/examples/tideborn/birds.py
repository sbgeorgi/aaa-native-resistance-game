"""Birds: scarlet macaw (flocks overhead) and sandpiper (the shore). Rigid named parts, each node's origin at its joint,
so the game can instance one mesh per part and flap, fold and peck by turning them (public/fauna/*.glb).

  cd examples/tideborn && kiln run birds.py

Kiln space: z up, faces -y, the bird's left is +x. Wings are modelled spread and flat: folding is the game's turn.
"""
import numpy as np
import kiln as k


# ---------- shapes ----------

def rgb(h):
    c = np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)]) / 255
    return ((c + .055) / 1.055) ** 2.4          # attributes are linear light


def mix(col, other, m):
    return col + (np.asarray(other) - col) * np.clip(m, 0, 1)[:, None]


def near(p, c, r, soft=.002):
    """1 inside the ellipsoid at c with radii r."""
    r = np.ones(3) * r
    d = (np.linalg.norm((p - c) / r, axis=1) - 1) * r.min()
    return np.clip(.5 - d / (2 * soft), 0, 1)


def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def outward(v, f):
    m = k.mesh(v, f)
    tri = v[f[:, :3]]
    signed = np.einsum('ij,ij->i', tri[:, 0], np.cross(tri[:, 1], tri[:, 2])).sum()
    return m if signed > 0 else k.mesh(v, f[:, ::-1])


def blade(rows, chord, along='x', sub=1):
    """A thin closed feather or wing. rows: (span, edge0, edge1, height, thickness) at each station; chord: fractions
    from edge0 to edge1; sub: stations per row interval. Span runs along x (wings, edges in y) or y (tails, edges in x).
    Returns (mesh, chord fraction per point, span per point, top per point)."""
    rows = np.array(rows, float)
    t = np.linspace(0, len(rows) - 1, (len(rows) - 1) * sub + 1)
    st = np.stack([np.interp(t, np.arange(len(rows)), rows[:, i]) for i in range(5)], 1)
    c = np.array(chord, float)
    inner = c[1:-1]
    ring = np.concatenate([[c[0]], inner, [c[-1]], inner[::-1]])        # leading edge, top, trailing edge, bottom
    side = np.concatenate([[0], np.ones(len(inner)), [0], -np.ones(len(inner))])
    n = len(ring)
    v, cf, sp = [], [], []
    for s, e0, e1, z, th in st:
        for u, sd in zip(ring, side):
            a, h = e0 + (e1 - e0) * u, z + sd * th * np.sqrt(max(u * (1 - u), 0)) * 2
            v.append((s, a, h) if along == 'x' else (a, s, h))
            cf.append(u), sp.append(s)
    f = []
    for i in range(len(st) - 1):
        for j in range(n):
            a, b, cc, d = i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j
            f += [(a, b, cc), (a, cc, d)]
    for i, flip in ((0, True), (len(st) - 1, False)):
        for j in range(1, n - 1):
            tri = (i * n, i * n + j, i * n + j + 1)
            f.append(tri[::-1] if flip else tri)
    top = np.tile(side >= 0, len(st)).astype(float)
    return outward(np.array(v, float), np.array(f)), np.array(cf), np.array(sp), top


def blob(shapes, voxel):
    """Smooth union of ('e', centre, radii, blend) and ('c', a, b, r0, r1, blend)."""
    f, lo, hi = None, np.full(3, 9.0), np.full(3, -9.0)
    for s in shapes:
        if s[0] == 'e':
            _, c, r, blend = s
            q = k.P - tuple(c)
            d = (k.length(k.vec(q.x / r[0], q.y / r[1], q.z / r[2])) - 1) * min(r)
            ends = ((np.array(c), max(r)),)
        else:
            _, a, b, r0, r1, blend = s
            a, b = np.array(a, float), np.array(b, float)
            ab, q = b - a, k.P - tuple(a)
            t = k.clip(k.dot(q, tuple(ab)) / float(ab @ ab), 0, 1)
            d = k.length(q - k.vec(t * ab[0], t * ab[1], t * ab[2])) - (r0 + (r1 - r0) * t)
            ends = ((a, r0), (b, r1))
        for c, r in ends:
            lo, hi = np.minimum(lo, c - r), np.maximum(hi, c + r)
        f = d if f is None else k.union(f, d, blend)
    return k.solid(f, (tuple(lo - .02), tuple(hi + .02)), voxel)


def joined(pieces):
    m = pieces[0]
    for p in pieces[1:]:
        m = m + p
    return m


def with_col(m, col):
    m = m.copy()
    m['col'] = np.clip(col, 0, 1)
    return m


@k.material
def plumage(grain=.004, rough=.7):
    """The painted finish: strokes along the body and warm light from above over the colours of the mesh."""
    n = k.fbm(k.P * k.vec(1 / grain, 1 / (grain * 5), 1 / grain), detail=3)
    col = k.attr('col', 3) * (1 + (n - .5) * .16) * k.mix(.82, 1.1, k.smoothstep(-.8, .95, k.N.z))
    return k.Mat(base=k.clip(col, 0, 1), rough=rough, height=(n - .5) * grain * .12, ao=k.mix(.55, 1.0, k.ao(grain * 8)))


def part(high, low, pivot, at=None, parent=None, mat=None):
    """high carries 'col'; both are in the bird's space. The node sits at the pivot."""
    shift = tuple(-np.array(pivot, float))
    where = tuple(np.array(pivot, float) - np.array(at if at is not None else (0, 0, 0), float))
    kw = dict(low=low.at(shift), mat=mat, at=where, shade=75)
    if parent:
        kw['parent'] = parent
    return k.Part(high.at(shift), **kw)


# ---------- macaw ----------

SCARLET, DEEP, GOLD, BLUE, NAVY = rgb('#d6261b'), rgb('#8e1612'), rgb('#f6b820'), rgb('#1b63d0'), rgb('#132a6e')
SKY, IVORY, INK, FACE, UNDER = rgb('#4fb0dc'), rgb('#efe0bb'), rgb('#1a1315'), rgb('#f6f0e6'), rgb('#c9531f')

# inner wing: x, leading y, trailing y, z, half thickness. The trailing edge steps once a feather.
INNER = [(.045, -.085, .085, .030, .016), (.095, -.098, .132, .034, .015), (.140, -.104, .112, .036, .013),
         (.185, -.108, .150, .037, .012), (.230, -.110, .122, .037, .011), (.280, -.108, .152, .036, .010),
         (.310, -.104, .122, .036, .009)]
OUTER = [(.300, -.106, .128, .036, .009), (.345, -.100, .155, .036, .008), (.385, -.092, .112, .036, .007),
         (.430, -.082, .132, .036, .006), (.470, -.068, .086, .036, .005), (.505, -.052, .074, .036, .004)]
# primaries splayed at the tip: root (x, y), tip (x, y), width
FINGERS = [((.455, -.062), (.655, -.052), .030), ((.450, -.034), (.650, .012), .032),
           ((.430, -.004), (.610, .072), .032), ((.400, .026), (.548, .130), .032)]


def finger(root, tip, w, sub, chord):
    a, b = np.array(root), np.array(tip)
    mid = a + (b - a) * .7
    ang = np.arctan2(*(b - a)[::-1])
    L = np.linalg.norm(b - a)
    m, cf, sp, top = blade([(0, -w * .5, w * .5, 0, .003), (L * .7, -w * .48, w * .42, 0, .003),
                            (L, -w * .08, w * .06, 0, .001)], chord, sub=sub)
    c, s = np.cos(ang), np.sin(ang)
    v = m.v @ np.array([[c, s, 0], [-s, c, 0], [0, 0, 1]]) + (a[0], a[1], .036)
    return k.mesh(v, m.f), sp / L, top, mid


def wing_colour(p, cf, top, outer):
    n = len(p)
    col = np.tile(SCARLET, (n, 1))
    wave = .035 * np.sin(p[:, 0] * 190)                      # scalloped edge between the colour rows
    if not outer:
        col = mix(col, GOLD, step(.36, .40, cf + wave))
        col = mix(col, BLUE, step(.66, .70, cf + wave))
        col = mix(col, NAVY, step(.90, .97, cf))
    else:
        col = mix(col, GOLD, step(.34, .40, cf + wave) * (1 - step(.34, .40, p[:, 0])))
        col = mix(col, BLUE, step(.30, .36, cf + wave + step(.33, .42, p[:, 0]) * .45))
        col = mix(col, NAVY, step(.82, .95, cf))
    seam = (1 - step(.06, .2, np.abs(((p[:, 0] - .05) / .046) % 1 - .5) * 2)) * step(.62, .72, cf)
    col = mix(col, NAVY, seam * .7)
    under = mix(np.tile(SCARLET, (n, 1)), UNDER, step(.30, .38, cf + wave))      # what a flock overhead shows
    under = mix(under, GOLD, step(.58, .66, cf + wave))
    return np.where(top[:, None] > .5, col, under)


def macaw_wing(sign, outer):
    rows = OUTER if outer else INNER
    pieces = []
    for sub, chord, keep in ((8, np.linspace(0, 1, 17), True), (1, (0, .3, .68, 1), False)):
        m, cf, _, top = blade(rows, chord, sub=sub)
        ms = [with_col(m, wing_colour(m.v, cf, top, outer)) if keep else m]
        if outer:
            for root, tip, w in FINGERS:
                fm, along, ftop, _ = finger(root, tip, w, sub, np.linspace(0, 1, 7) if keep else (0, .5, 1))
                if keep:
                    col = mix(np.tile(BLUE, (len(fm.v), 1)), NAVY, step(.35, .9, along))
                    col = np.where(ftop[:, None] > .5, col, mix(np.tile(GOLD, (len(fm.v), 1)), UNDER * .5, step(.35, .9, along)))
                    fm = with_col(fm, col)
                ms.append(fm)
        whole = joined(ms)
        if sign < 0:
            whole = whole.mirror('x')
        pieces.append(whole)
    return pieces


def macaw_body():
    high = blob([('e', (0, .005, .000), (.074, .140, .076), .03), ('e', (0, -.075, -.004), (.068, .085, .074), .03),
                 ('c', (0, -.085, .014), (0, -.170, .056), .064, .050, .045),          # a thick neck that runs into the head
                 ('c', (0, .08, .004), (0, .200, .010), .058, .038, .03)], .006)
    p = high.v
    col = np.tile(SCARLET, (len(p), 1))
    col = mix(col, DEEP, step(-.02, -.07, p[:, 2]))
    col = mix(col, SKY, step(.075, .12, p[:, 1]) * step(-.01, .02, p[:, 2]))       # pale blue rump
    col = mix(col, GOLD, near(p, (0, .0, .072), (.052, .075, .03), .012))           # mantle
    return with_col(high, col), k.decimate(high, 190)


def macaw_leg(x):
    """A stout grey leg straight under the body, two toes forward and two back."""
    foot = (x, -.004, -.128)
    shapes = [('c', (x * .9, .004, -.055), foot, .019, .011, .012)]
    for dx, dy in ((.016, -.046), (-.012, -.044), (.015, .034), (-.012, .036)):
        shapes.append(('c', foot, (x + dx, dy, -.134), .0095, .0055, .006))
    high = blob(shapes, .003)
    col = np.tile(rgb('#57545c'), (len(high.v), 1))
    col = mix(col, rgb('#2e2b31'), step(-.122, -.130, high.v[:, 2]))
    return with_col(high, col), k.decimate(high, 90)


def macaw_folded():
    """Both wings shut on the flanks: a shoulder that sits in the body, long points crossing over the tail."""
    pieces = []
    for low in (False, True):
        sides = []
        for s in (1, -1):
            high = blob([('c', (s * .058, -.062, .026), (s * .062, .030, .018), .040, .046, .03),
                         ('c', (s * .062, .030, .018), (s * .040, .170, .002), .046, .024, .03),
                         ('c', (s * .040, .170, .002), (s * .010, .320, -.012), .022, .004, .015)], .0035)
            v = high.v.copy()
            v[:, 0] = s * .060 + (v[:, 0] - s * .060) * np.where(v[:, 1] < .17, .55, 1.0)      # flat against the side
            p = v
            wave = .012 * np.sin(p[:, 2] * 210)                                               # feather rows
            col = np.tile(SCARLET, (len(p), 1))
            col = mix(col, GOLD, step(-.012, .004, p[:, 1] + wave - p[:, 2] * .4))
            col = mix(col, BLUE, step(.052, .066, p[:, 1] + wave - p[:, 2] * .4))
            col = mix(col, NAVY, step(.19, .24, p[:, 1]))
            col = mix(col, NAVY, (1 - step(.001, .004, np.abs(p[:, 2] + .004 - p[:, 1] * .02))) * step(.06, .09, p[:, 1]))
            m = with_col(k.mesh(v, high.f), col)
            sides.append(k.decimate(k.mesh(v, high.f), 130) if low else m)
        pieces.append(joined(sides))
    return pieces


def macaw_head():
    shapes = [('e', (0, -.180, .062), (.056, .066, .057), .02), ('c', (0, -.130, .030), (0, -.172, .055), .046, .050, .025),
              ('c', (0, -.222, .078), (0, -.262, .074), .034, .026, .008),      # upper mandible: deep, hooked
              ('c', (0, -.262, .074), (0, -.286, .048), .026, .014, .004),
              ('c', (0, -.286, .048), (0, -.282, .018), .014, .003, .003),
              ('c', (0, -.215, .030), (0, -.252, .024), .024, .012, .005)]
    high = blob(shapes, .0035)
    p = high.v
    ap = np.abs(p * (1, 0, 0)) + p * (0, 1, 1)
    col = np.tile(SCARLET, (len(p), 1))
    face = near(ap, (.046, -.200, .060), (.030, .040, .032), .002)
    col = mix(col, FACE, face)
    for i in range(3):                                                      # the fine red feather lines of the cheek
        col = mix(col, SCARLET, face * (np.abs(p[:, 2] - (.045 + i * .009) - (p[:, 1] + .2) * .2) < .0016)
                  * (p[:, 1] > -.215))
    beak = np.maximum(step(-.228, -.234, p[:, 1]), near(p, (0, -.222, .026), (.026, .022, .016), .002))
    col = mix(col, IVORY, beak * step(.040, .046, p[:, 2]))
    col = mix(col, INK, beak * step(.046, .040, p[:, 2]))
    col = mix(col, INK, beak * step(-.272, -.282, p[:, 1]))
    col = mix(col, INK, step(-.226, -.230, p[:, 1]) * step(.098, .090, p[:, 2]) * step(-.240, -.234, p[:, 1]) * .7)
    col = mix(col, INK, near(ap, (.052, -.200, .075), .0145, .001))
    col = mix(col, rgb('#ffd738'), near(ap, (.053, -.201, .075), .0118, .001))
    col = mix(col, INK, near(ap, (.055, -.203, .075), .0072, .001))
    col = mix(col, FACE, near(ap, (.057, -.207, .079), .0028, .001))
    return with_col(high, col), k.decimate(high, 220)


def macaw_tail():
    """Long central feathers and a shorter blue fan."""
    specs = [([(.130, -.062, .062, .008, .040), (.330, -.062, .062, .002, .032), (.500, -.050, .050, -.004, .022),
               (.640, -.020, .020, -.008, .008)], 0.0, 'mid'),
             ([(.130, -.006, .082, -.012, .034), (.290, .014, .108, -.022, .026), (.430, .044, .090, -.032, .009)],
              1, 's'),
             ([(.130, -.082, .006, -.012, .034), (.290, -.108, -.014, -.022, .026), (.430, -.090, -.044, -.032, .009)],
              -1, 's')]
    high, low = [], []
    for rows, side, kind in specs:
        m, cf, sp, top = blade(rows, np.linspace(0, 1, 11), along='y', sub=12)
        n = len(m.v)
        if kind == 'mid':
            col = mix(np.tile(SCARLET, (n, 1)), BLUE, step(.45, .49, sp + .012 * np.abs(m.v[:, 0]) / .02))
            col = mix(col, NAVY, step(.59, .66, sp))
            col = mix(col, DEEP, (1 - step(.0015, .004, np.abs(m.v[:, 0]))) * (1 - step(.43, .47, sp)))
        else:
            col = mix(np.tile(BLUE, (n, 1)), SKY, step(.26, .17, sp))
            col = mix(col, NAVY, step(.35, .43, sp))
        col = np.where(top[:, None] > .5, col, mix(col, UNDER, np.full(n, .6)))
        high.append(with_col(m, col))
        low.append(blade(rows, (0, .5, 1), along='y')[0])
    return joined(high), joined(low)


@k.asset('macaw', cls='prop', tris=1500, lod=[], ground=None, shade_deg=75, size=512, maps={'normal': 256, 'orm': 256},
         cap_kb=200, bake=dict(samples=6, ao_rays=0, mat_ao_rays=16, cage=.005, depth=.02, sharpen=.3, smooth_deg=75))
def macaw():
    mat = plumage()
    body, head, tail = macaw_body(), macaw_head(), macaw_tail()
    neck = (0, -.130, .030)
    out = {'body': part(*body, (0, 0, 0), mat=mat), 'head': part(*head, neck, parent='body', mat=mat),
           'tail': part(*tail, (0, .165, .006), parent='body', mat=mat),
           'wingF': part(*macaw_folded(), (0, 0, 0), parent='body', mat=mat),
           'legL': part(*macaw_leg(.034), (.031, .004, -.055), mat=mat),
           'legR': part(*macaw_leg(-.034), (-.031, .004, -.055), mat=mat)}
    for side, x in (('L', 1), ('R', -1)):
        shoulder, wrist = (x * .055, -.01, .032), (x * .305, -.01, .036)
        out[f'wing{side}1'] = part(*macaw_wing(x, False), shoulder, parent='body', mat=mat)
        out[f'wing{side}2'] = part(*macaw_wing(x, True), wrist, at=shoulder, parent=f'wing{side}1', mat=mat)
    return out


# ---------- sandpiper ----------

BROWN, DARK, CREAM, WHITE = rgb('#6b4a2e'), rgb('#33221a'), rgb('#e8d3a8'), rgb('#fffdf6')
BILL, LEG, BLACK = rgb('#2a2222'), rgb('#e07c1c'), rgb('#141012')
HIP = .082


def spots(p, size, seed):
    """Round flecks: 1 in the middle of some cells of a jittered grid."""
    cell = np.floor(p / size)
    h = lambda o: np.modf(np.abs(np.sin(cell @ (12.99, 78.23, 37.72) + o) * 43758.5))[0]
    centre = (cell + .5 + (np.stack([h(seed + 1), h(seed + 2), h(seed + 3)], 1) - .5) * .5) * size
    return (np.linalg.norm(p - centre, axis=1) < size * .42).astype(float) * (h(seed) > .45)


def piper_body():
    high = blob([('e', (0, .006, .112), (.040, .060, .040), .015), ('e', (0, -.024, .110), (.035, .036, .037), .012),
                 ('c', (0, .030, .118), (0, .092, .128), .026, .007, .012),
                 ('c', (0, .060, .122), (0, .112, .130), .012, .003, .006)], .0028)
    p = high.v
    col = np.tile(BROWN, (len(p), 1))
    col = mix(col, DARK, spots(p, .016, 3) * step(.108, .125, p[:, 2]))
    col = mix(col, CREAM, spots(p, .012, 11) * step(.112, .130, p[:, 2]) * .8)
    belly = step(.122, .110, p[:, 2] + (p[:, 1] - .0) * .10)
    col = mix(col, WHITE, belly)
    col = mix(col, DARK, spots(p, .011, 7) * belly * step(-.02, -.045, p[:, 1]) * step(.082, .095, p[:, 2]) * .85)
    col = mix(col, DARK, step(.085, .100, p[:, 1]))
    return with_col(high, col), k.decimate(high, 190)


def piper_head():
    high = blob([('e', (0, -.060, .160), (.027, .030, .027), .01), ('c', (0, -.036, .128), (0, -.055, .152), .022, .022, .012),
                 ('c', (0, -.078, .160), (0, -.150, .148), .0085, .0026, .006)], .002)
    p = high.v
    ap = np.abs(p * (1, 0, 0)) + p * (0, 1, 1)
    col = np.tile(BROWN, (len(p), 1))
    col = mix(col, DARK, step(.172, .180, p[:, 2]))                            # cap
    col = mix(col, WHITE, step(.152, .146, p[:, 2] + (p[:, 1] + .06) * .15))   # throat
    col = mix(col, WHITE, near(ap, (.022, -.063, .172), (.012, .024, .0045), .001))   # brow stripe
    col = mix(col, DARK, near(ap, (.024, -.062, .161), (.014, .032, .0050), .001))    # eye line
    col = mix(col, BILL, step(-.082, -.087, p[:, 1]))
    col = mix(col, LEG, step(-.083, -.087, p[:, 1]) * step(-.100, -.092, p[:, 1]) * step(.160, .155, p[:, 2]))
    col = mix(col, BLACK, near(ap, (.0255, -.067, .163), .0062, .0006))
    col = mix(col, WHITE, near(ap, (.028, -.070, .166), .0021, .0005))
    return with_col(high, col), k.decimate(high, 190)


def piper_leg(x):
    """Thigh, shin and three toes; thin but not hair-thin, so they read on the sand."""
    pieces = []
    for high in (True, False):
        sides = 10 if high else 4
        ms = [k.limb([(x * .017, .008, HIP), (x * .018, .018, .046), (x * .019, .002, .005)], [.0068, .0042, .0036],
                     sides=sides, n=8 if high else 3)]
        for dx, dy in ((-.014, -.022), (0, -.030), (.014, -.022)):
            ms.append(k.limb([(x * .019, .002, .005), (x * .019 + dx * x, .002 + dy, .0028)], [.0036, .0022],
                             sides=sides if high else 3, n=4 if high else 2))
        m = joined(ms)
        pieces.append(with_col(m, np.tile(LEG, (len(m.v), 1))) if high else m)
    return pieces


WING = [(.022, -.030, .030, .124, .006), (.070, -.034, .026, .126, .004), (.115, -.022, .024, .126, .003),
        (.175, .006, .020, .126, .001)]


def piper_wing(sign):
    """Both faces wear the back's pattern: a folded wing shows its lower one."""
    m, cf, sp, _ = blade(WING, np.linspace(0, 1, 13), sub=10)
    col = mix(np.tile(BROWN, (len(m.v), 1)), WHITE, step(.52, .58, cf) * (1 - step(.64, .70, cf)) * step(.03, .05, sp))
    col = mix(col, DARK, step(.66, .74, cf))
    col = mix(col, DARK, step(.11, .14, sp))
    col = mix(col, CREAM, spots(m.v, .013, 5) * (1 - step(.45, .55, cf)))
    high, low = with_col(m, col), blade(WING, (0, .35, .7, 1))[0]
    return (high, low) if sign > 0 else (high.mirror('x'), low.mirror('x'))


@k.asset('sandpiper', cls='prop', tris=900, lod=[], ground=None, shade_deg=75, size=512, maps={'normal': 256, 'orm': 256},
         cap_kb=200, bake=dict(samples=6, ao_rays=0, mat_ao_rays=16, cage=.0015, depth=.006, sharpen=.3, smooth_deg=75))
def sandpiper():
    mat = plumage(.0016)
    pivot = (0, 0, .110)
    out = {'body': part(*piper_body(), pivot, mat=mat),
           'head': part(*piper_head(), (0, -.040, .132), at=pivot, parent='body', mat=mat)}
    for side, x in (('L', 1), ('R', -1)):
        out['leg' + side] = part(*piper_leg(x), (x * .017, .008, HIP), at=pivot, parent='body', mat=mat)
        out['wing' + side] = part(*piper_wing(x), (x * .024, -.012, .124), at=pivot, parent='body', mat=mat)
    return out
