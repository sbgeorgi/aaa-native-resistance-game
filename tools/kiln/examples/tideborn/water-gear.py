"""The gear of the water games, finished files for public/water/.   kiln run water-gear.py --sheet
race-buoy (red, port) and race-buoy-blue (starboard): origin on the waterline. swim-hoop: a flower garland, 3.4 m inside, origin in the
middle, opening along glTF z. dive-plate: the tag plate on its line. pearl-basket: a glowing marker on the sea bed. fishing-rod (+ -lod):
origin at the grip, tip along glTF -z, 20 vertex rings along the length for bending. line-float: origin on the waterline.
harbour-board: carved notice board, origin on the ground. One node each, 'base'."""
import math

import numpy as np
import kiln as k
import sea as s
from sea import Piece, mat

TAU = 2 * math.pi
GEAR = dict(cls='prop', ground=None, size=768, maps={'normal': 512, 'orm': 256}, cap_kb=200, lod_cap_kb=90, cage=.014, depth=.05)


def circle(r, z, n=24, c=(0, 0)):
    a = np.linspace(0, TAU, n, endpoint=False)
    return np.stack([np.cos(a) * r + c[0], np.sin(a) * r + c[1], a * 0 + z], 1)


def grid(fn, nu, nv, m, lo=(4, 1), flip=False):
    """A sheet: fn(u, v) -> (points (n,3), texture coords (n,3)) for u, v in 0..1."""
    def one(a, b):
        u, v = (g.ravel() for g in np.meshgrid(np.linspace(0, 1, a + 1), np.linspace(0, 1, b + 1), indexing='ij'))
        p, loc = fn(u, v)
        q = np.arange((a + 1) * (b + 1)).reshape(a + 1, b + 1)
        f = np.stack([q[:-1, :-1], q[1:, :-1], q[1:, 1:], q[:-1, 1:]], -1).reshape(-1, 4)
        if flip:
            f = f[:, ::-1]
        uv = np.stack([u * np.ptp(loc[:, 0]), v * np.ptp(loc[:, 1])], 1)[f]
        return s.Geo(p, f, m, uv=uv, loc=loc)
    return Piece([one(nu, nv)], [one(*lo)])


def stack(*c):
    return np.stack(np.broadcast_arrays(*c), 1)


# ---------- materials ----------

def atan2(y, x):
    """kiln has no arc tangent: a polynomial that is good to 0.001 rad."""
    ax, ay = k.abs(x), k.abs(y)
    a = k.minimum(ax, ay) / k.maximum(k.maximum(ax, ay), 1e-6)
    q = a * a
    r = ((-.0464964749 * q + .15931422) * q - .327622764) * q * a + a
    r = k.mix(r, math.pi / 2 - r, k.smoothstep(-1e-6, 1e-6, ay - ax))
    r = k.mix(math.pi - r, r, k.smoothstep(-1e-6, 1e-6, x))
    return k.mix(-r, r, k.smoothstep(-1e-6, 1e-6, y))


@k.material
def cloth(field, cream='#f6e6bc', length=1.55, half=.47):
    """Handwoven cotton: broad cream hems and a sun, so that the colour and the figure both read far off. loc = (along, across)."""
    p = k.attr('loc', 3)
    u, v = p.x, p.y
    x = u - length * .40
    r = k.length(k.vec(x, v, 0))
    rays = k.smoothstep(.2, .8, k.wave(atan2(v, x) * 12 / TAU))
    sun = k.smoothstep(.175, .160, r) + k.smoothstep(.205, .220, r) * k.smoothstep(.315, .29, r + (1 - rays) * .09)
    sun = sun - k.smoothstep(.075, .065, r)
    hem = k.smoothstep(half * .66, half * .70, k.abs(v))
    stripe = k.smoothstep(.028, .018, k.abs(u - length * .73))
    ink = k.clip(sun + hem + stripe, 0, 1)
    weave = (k.wave(u / .024) + k.wave(v / .024)) * .5
    fade = k.fbm(p * 4.0, detail=5)
    base = k.mix(k.hex(field), k.hex(cream), ink) * (.82 + .28 * weave) * k.mix(.86, 1.10, fade)
    base = k.mix(base, base * k.hex('#8a7a68'), k.smoothstep(.55, .8, k.fbm(p * (3, 14, 3), detail=4)) * .35)
    return k.Mat(base=base, rough=.88, height=weave * .0012 + fade * .006, sided=True)


@k.material
def floatwood(paint):
    """A carved and coopered float: grain, stave seams, painted bands rubbed off along the grain, weed under water."""
    p = k.P
    th = atan2(p.y, p.x)
    stave = th * 16 / TAU
    seam = k.smoothstep(.07, .02, k.abs(stave - k.floor(stave) - .5) * -1 + .5)
    tone = k.fbm(k.vec(k.floor(stave) * 3.1, 0, 0), detail=1)
    grain = k.fbm(k.vec(p.x * 30, p.y * 30, p.z * 3.0), detail=5)
    fine = k.fbm(k.vec(p.x * 140, p.y * 140, p.z * 9), detail=3)
    wood = k.ramp(grain + (tone - .5) * .5, [(.30, k.hex('#4d2e17')), (.50, k.hex('#8d5a30')), (.70, k.hex('#c38d52'))]) * (.8 + .4 * fine)
    def band(a, b):
        return k.smoothstep(a - .008, a + .008, p.z) * k.smoothstep(b + .008, b - .008, p.z)
    worn = k.smoothstep(.34, .50, k.fbm(k.vec(p.x * 18, p.y * 18, p.z * 6), detail=5) + (grain - .5) * .35)
    team = band(.0, .235) + band(.375, .455)
    white = band(.248, .362)
    base = k.mix(wood, k.hex(paint) * (.78 + .44 * fine), team * worn * .97)
    base = k.mix(base, k.hex('#f4e6c2') * (.78 + .36 * fine), white * worn * .95)
    low = k.smoothstep(.04, -.07, p.z + (k.fbm(p * 9, detail=3) - .5) * .12)
    weed = k.ramp(k.fbm(p * 26, detail=4), [(.35, k.hex('#1d2a18')), (.65, k.hex('#56662c'))])
    base = k.mix(base, weed, low * .88)
    ao = k.ao(.10)
    base = base * k.mix(.5, 1, ao) * k.mix(1, .45, seam)
    return k.Mat(base=base, rough=k.mix(k.mix(.55, .8, grain), .22, low), height=grain * .006 + fine * .002 - seam * .010, ao=ao)


@k.material
def wicker(tone='#c99a55', dye=None, stakes=28, row=.036):
    """Plaited reed: horizontal weavers passing over and under upright stakes, round the z axis."""
    p = k.P
    a = atan2(p.y, p.x) * stakes / TAU
    b = p.z / row
    ca, cb = k.floor(a), k.floor(b)
    fa, fb = a - ca, b - cb
    over = k.abs((ca + cb) - 2 * k.floor((ca + cb) / 2))
    round_h = k.sin(fb * math.pi)
    round_v = k.sin(fa * math.pi)
    weft = over * k.sin(fa * math.pi) ** .3 * round_h
    warp = (1 - over) * k.clip(round_v * 1.5 - .25, 0, 1)
    h = k.maximum(weft, warp * .8)
    grain = k.fbm(k.vec(p.x * 90, p.y * 90, p.z * 90), detail=3)
    base = k.hex(tone) * (.55 + .75 * grain) * k.mix(.30, 1.12, k.smoothstep(.05, .7, h))
    if dye:
        stripe = k.smoothstep(.2, .8, k.abs(cb - 4 * k.floor(cb / 4) - 1.5) - .2)
        base = k.mix(base, k.hex(dye) * (.55 + .7 * grain) * k.mix(.4, 1.1, h), stripe * .9)
    ao = k.ao(.08)
    return k.Mat(base=base * k.mix(.55, 1, ao), rough=k.mix(.8, .55, h), height=h * .009, ao=ao)


@k.material
def petal(throat, body, edge):
    """loc = (distance from the heart 0..1, across -1..1, flower number)."""
    p = k.attr('loc', 3)
    t, a, n = p.x, p.y, p.z
    vein = k.smoothstep(.55, .95, k.wave(a * 3.5 + k.fbm(k.vec(t * 3, a * 3, n), detail=3) * .9))
    c = k.ramp(t + (k.fbm(k.vec(t * 5, a * 4, n * 7), detail=4) - .5) * .25, [(.08, k.hex(throat)), (.46, k.hex(body)), (.98, k.hex(edge))])
    c = k.mix(c, c * k.hex('#b06a66'), vein * (1 - t) * .7)
    c = c * k.mix(.9, 1.1, k.smoothstep(.0, 1.0, k.abs(a)))
    return k.Mat(base=c, rough=.55, height=vein * .0015 + k.abs(a) * .004, sided=True)


@k.material
def leaf():
    """loc = (along 0..1, across -1..1, leaf number)."""
    p = k.attr('loc', 3)
    t, a, n = p.x, p.y, p.z
    mid = k.smoothstep(.13, .03, k.abs(a))
    side = k.smoothstep(.86, .98, k.wave(t * 6 - k.abs(a) * 1.6))
    patch = k.fbm(k.vec(t * 3 + n * 5.3, a * 2, n), detail=4)
    c = k.ramp(patch + (k.fbm(k.vec(n * 2.7, 0, 0), detail=1) - .5) * .7, [(.28, k.hex('#173f14')), (.5, k.hex('#2f7423')), (.72, k.hex('#7aa832'))])
    c = k.mix(c, k.hex('#b9d46a'), k.clip(mid + side * .55, 0, 1) * .75)
    c = c * k.mix(.72, 1.08, k.smoothstep(.0, .45, t))
    return k.Mat(base=c, rough=.42, height=(mid + side * .5) * .002 - k.abs(a) * .004, sided=True)


@k.material
def thatch():
    """loc = (along the eave, down the slope) in metres."""
    p = k.attr('loc', 3)
    wob = k.fbm(k.vec(p.x * 14, p.y * 3, 0), detail=3)
    straw = k.fbm(k.vec(p.x * 120 + wob * 6, p.y * 6, 1), detail=4)
    course = p.y / .11 + (k.fbm(k.vec(p.x * 26, 0, 2), detail=3) - .5) * .9
    f = course - k.floor(course)
    c = k.ramp(straw, [(.30, k.hex('#5d4320')), (.50, k.hex('#a8843f')), (.72, k.hex('#e0c17a'))])
    c = c * k.mix(.45, 1.1, k.smoothstep(.0, .35, f))
    return k.Mat(base=c, rough=.9, height=straw * .008 + f * .018, sided=True)


@k.material
def chipped(paint):
    """Old lacquer on cork: brush streaks, chips down to the wood, a darker foot."""
    p = k.P
    grain = k.fbm(k.vec(p.x * 90, p.y * 90, p.z * 16), detail=5)
    chip = k.smoothstep(.56, .64, k.fbm(p * 38, detail=5))
    fine = k.fbm(p * 210, detail=3)
    base = k.hex(paint) * (.62 + .55 * grain + .25 * fine)
    base = k.mix(base, k.hex('#8a5a2e') * (.6 + .9 * fine), chip)
    ao = k.ao(.05)
    return k.Mat(base=base * k.mix(.5, 1, ao), rough=k.mix(.45, .82, chip), height=grain * .0025 + fine * .001 - chip * .0018, ao=ao)


@k.material
def lustre(glow=.2, scale=9.0):
    """Pearl skin: slow swirls of rose, cream and sea green, lit a little from within."""
    p = k.P
    swirl = k.fbm(p * scale, detail=4, warp=1.4)
    c = k.ramp(swirl, [(.30, k.hex('#d99fb4')), (.45, k.hex('#f6e3c8')), (.56, k.hex('#fffaf2')), (.70, k.hex('#8fd6c4'))])
    ao = k.ao(.08)
    return k.Mat(base=c * k.mix(.45, 1, ao), rough=.14, metal=.12, emissive=c * glow, ao=ao)


@k.material
def bark_paper(seed=0):
    """A notice on beaten bark cloth: a red heading mark and rows of strokes. loc = (x, z) in metres round the sheet's middle."""
    p = k.attr('loc', 3)
    x, z = p.x, p.y
    fib = k.fbm(k.vec(x * 60 + seed, z * 60, 0), detail=5)
    c = k.ramp(fib, [(.32, k.hex('#c3a574')), (.66, k.hex('#efdcae'))])
    row = z / .045
    inrow = k.smoothstep(.20, .10, k.abs(row - k.floor(row) - .5)) * k.smoothstep(.052, .03, z) * k.smoothstep(-.125, -.10, z)
    dash = k.smoothstep(.42, .5, k.fbm(k.vec(x * 55 + seed * 3, k.floor(row) * 7.7, 0), detail=2)) * k.smoothstep(.105, .09, k.abs(x))
    r = k.length(k.vec(x, z - .10, 0))
    mark = k.smoothstep(.022, .018, r) + k.smoothstep(.006, .002, k.abs(r - .038))
    c = k.mix(c, k.hex('#3a2416'), inrow * dash * .9)
    c = k.mix(c, k.hex('#a5331f'), k.clip(mark, 0, 1))
    edge = k.smoothstep(.09, .13, k.abs(x)) + k.smoothstep(.12, .16, k.abs(z))
    c = k.mix(c, c * k.hex('#9c7a52'), k.clip(edge, 0, 1) * .7)
    return k.Mat(base=c, rough=.92, height=fib * .002, sided=True)


@k.material
def matting():
    """The woven palm panel: a twill of split fronds with a stepped diamond dyed into it."""
    p = k.P
    x, z = p.x / .045, (p.z - 1.17) / .045
    cx, cz = k.floor(x), k.floor(z)
    fx, fz = x - cx, z - cz
    d = cx + cz
    over = k.smoothstep(1.5, 1.6, d - 4 * k.floor(d / 4))
    h = over * k.sin(fz * math.pi) + (1 - over) * k.sin(fx * math.pi)
    grain = k.fbm(k.vec(p.x * (60 - 40 * over), 0, p.z * (20 + 40 * over)), detail=4)
    c = k.mix(k.hex('#9c7c3e'), k.hex('#d9bb78'), over) * (.7 + .6 * grain)
    m = k.abs(cx + .5) * .55 + k.abs(cz + .5)
    dye = k.smoothstep(9.6, 9.4, m) * k.smoothstep(7.4, 7.6, m) + k.smoothstep(14.8, 14.6, m) * k.smoothstep(13.4, 13.6, m)
    c = k.mix(c, k.hex('#8c2f1c') * (.7 + .6 * grain), k.clip(dye, 0, 1) * .9)
    c = c * k.mix(.5, 1, k.smoothstep(.0, .75, h))
    ao = k.ao(.12)
    return k.Mat(base=c * k.mix(.45, 1, ao), rough=.75, height=h * .006 + grain * .001, ao=ao)


@k.material
def rodcane():
    """The whole rod on one tube: butt, wound grip, cane with its knots, red lashings under the guides. loc = the unbent position."""
    p = k.attr('loc', 3)
    y = p.y
    th = atan2(p.z, p.x)
    g = k.fbm(k.vec(p.x * 420, y * 9, p.z * 420), detail=4)
    c = k.ramp(g, [(.30, k.hex('#8d5f24')), (.52, k.hex('#cf9b45')), (.72, k.hex('#f1cf80'))])
    node = y / .262
    ridge = k.smoothstep(.035, .0, k.abs(node - k.floor(node) - .5))
    c = k.mix(c, k.hex('#4e2f10'), ridge * .85)

    def span(a, b):
        return k.smoothstep(a - .002, a + .002, y) * k.smoothstep(b + .002, b - .002, y)
    silk = sum(span(g_ - .032, g_ + .032) for g_ in GUIDES)
    trim = sum(span(g_ - .045, g_ - .033) + span(g_ + .033, g_ + .045) for g_ in GUIDES)
    turns = k.wave(y / .0075 + th / TAU)
    c = k.mix(c, k.hex('#b0271c') * (.65 + .5 * turns), silk)
    c = k.mix(c, k.hex('#f0c054'), trim)
    grip = span(-.135, .175)
    wrap = k.wave(y / .019 + th / TAU)
    c = k.mix(c, k.mix(k.hex('#3c1a10'), k.hex('#8e4a26'), wrap) * (.75 + .5 * g), grip)
    butt = span(-.4, -.255)
    c = k.mix(c, k.hex('#4a2a17') * (.7 + .6 * g), butt)
    return k.Mat(base=c, rough=k.mix(.34, .8, grip), height=ridge * .002 + silk * turns * .0006 + grip * wrap * .0035 + g * .0004)


GUIDES = (.52, .90, 1.30, 1.70, 2.08, 2.38)


# ---------- race buoy ----------

def buoy(paint, field, top):
    float_ = floatwood(paint)
    cord, pole, crust, gold = mat('rope', algae=.12), mat('driftwood', wear=1.0), mat('barnacle'), mat('gold', wear=.8)
    prof = [(0, -.48), (.20, -.455), (.39, -.32), (.485, -.12), (.51, .08), (.47, .27), (.35, .43), (.20, .52), (.085, .56), (0, .565)]
    p = s.lathe(prof, float_, 3, lo_seg=18, hi_seg=160, soften=2, lo_push=False, disp=lambda th, a, v: -.008 * (1 - s.smooth(np.abs(np.sin(th * 8)), 0, .12)))
    hull = Piece(p.hi[:1])
    zs, rs = np.array([q[1] for q in prof]), np.array([q[0] for q in prof])
    for i, (z, w) in enumerate(((-.012, .030), (.478, .024))):
        p += s.rope(circle(np.interp(z, zs, rs) + w * .7, z, 48), w, cord, 5 + i, lo_seg=4, lo_steps=18, closed=True)
    for i in range(6):  # a diamond net over the shoulder
        for way in (-1, 1):
            t = np.linspace(0, 1, 14)
            z = -.01 + t * .48
            a = i * TAU / 6 + way * t * 1.05
            r = np.interp(z, zs, rs) + .012
            p += s.rope(np.stack([r * np.cos(a), r * np.sin(a), z], 1), .013, cord, 20 + i * 2 + way, lo_seg=3, lo_steps=4)
    p += s.tube([(0, 0, .5), (.014, 0, 1.5), (-.008, .006, 2.4), (0, 0, 3.08)], [.052, .045, .038, .030], pole, 9, lo_seg=6, lo_steps=4, bumps=.003, freq=16)
    for i, z in enumerate((.60, 2.10, 2.93)):
        rr = np.interp(z, [.5, 3.08], [.058, .040])
        for j in range(4):
            q = s.rope(circle(rr, z + j * .022, 20), .012, cord, 40 + j, lo_seg=3, lo_steps=8, closed=True)
            p += q if j in (0, 3) else q.hi_only()
    for i in range(3):  # stays
        a = i * TAU / 3 + .5
        p += s.rope([(.03 * math.cos(a), .03 * math.sin(a), 2.05), (.21 * math.cos(a), .21 * math.sin(a), 1.2), (.38 * math.cos(a), .38 * math.sin(a), .43)], .010, cord, 60 + i, lo_seg=3, lo_steps=3)
    # the topmark: a plaited ball in the gate's colour, seen from every side
    th = np.linspace(-math.pi / 2, math.pi / 2, 9)
    p += s.lathe([(max(0, .19 * math.cos(t)), 3.22 + .17 * math.sin(t)) for t in th], wicker(top, stakes=16, row=.042), 61, lo_seg=12, hi_seg=96, soften=0)
    p += s.lathe([(0, 3.385), (.035, 3.40), (.058, 3.445), (.04, 3.49), (.014, 3.52), (0, 3.53)], gold, 7, lo_seg=8, hi_seg=48, soften=1)
    rng = np.random.default_rng(5)
    p += s.scatter(hull, lambda i: s.barnacles(crust, i, 8, .02, .06), 22, 5, lambda q, n: (q[:, 2] < -.08) * 1.0, (.7, 1.3), sink=.002, gap=.07).hi_only()
    flag = cloth(field)

    def pennant(u, v):
        half = .47 * (1 - .22 * u)
        w = v * 2 - 1
        x = 1.62 * (u - .20 * (1 - np.abs(w)) * u ** 4)
        y = .12 * np.sin(u * 6.6 + w * .8) * np.minimum(1, u * 2.2)
        z = 2.50 + w * half - .10 * u * u
        return stack(.035 + x, y, z), stack(1.55 * u - .0, w * .47, 0)
    p += grid(pennant, 70, 30, flag, lo=(14, 4))
    return p


@k.asset('race-buoy', tris=1800, lod=[700], **GEAR)
def race_buoy():
    return s.nodes(base=buoy('#c92c1c', '#c22a1a', '#e8402a').part(cull=False))


@k.asset('race-buoy-blue', tris=1800, lod=[700], **GEAR)
def race_buoy_blue():
    return s.nodes(base=buoy('#1173c9', '#0d63c4', '#2b9bea').part(cull=False))


# ---------- swim hoop ----------

def petals(m, size, num, n=5, cup=.35):
    """One blossom facing -y round the origin."""
    out = Piece()
    for i in range(n):
        a0 = i * TAU / n + num

        def f(u, v, a0=a0):
            w = v * 2 - 1
            r = size * (.10 + .90 * u)
            half = size * .46 * np.sin(math.pi * (.10 + .80 * u)) ** .8
            r = r - size * .14 * np.abs(w) ** 2.2 * u
            x, z = r * math.cos(a0) - w * half * math.sin(a0), r * math.sin(a0) + w * half * math.cos(a0)
            y = -cup * size * (u ** 1.7) - .05 * size * np.abs(w) - .012 * math.sin(a0 * 3) * u - .004 * i
            return stack(x, y, z), stack(u, w, num)
        out += grid(f, 8, 6, m, lo=(2, 1), flip=True)
    return out


def blade(m, at, way, up, size, num):
    """A pointed leaf from `at` towards `way`, its face towards `up`."""
    way = way / np.linalg.norm(way)
    across = np.cross(way, up)
    across /= np.linalg.norm(across)
    face = np.cross(across, way)

    def f(u, v):
        w = v * 2 - 1
        half = size * .30 * np.sin(math.pi * np.clip(u * .94 + .03, 0, 1) ** .8) ** .9
        bend = face * (size * .16 * np.sin(math.pi * u))[:, None] + face * (size * .07 * np.abs(w))[:, None]
        return at + way * (u * size)[:, None] + across * (w * half)[:, None] + bend, stack(u, w, num)
    return grid(f, 9, 4, m, lo=(2, 1))


@k.asset('swim-hoop', tris=1800, lod=[1200], **{**GEAR, 'maps': {'normal': 256, 'orm': 128}})
def swim_hoop():
    R = 1.87
    cane, vine, cord = mat('cane', tint='#a8743c'), mat('kelp', tint='#8fae5a'), mat('rope')
    a = np.linspace(0, TAU, 64, endpoint=False)

    def polar(t, r=R, y=0.0):
        return np.array([r * math.cos(t), y, r * math.sin(t)])
    p = s.tube(np.stack([R * np.cos(a), a * 0, R * np.sin(a)], 1), .046, cane, 3, lo_seg=5, lo_steps=26, closed=True, bumps=.004, freq=18)
    w = a * 6
    rr = R + .064 * np.cos(w)
    p += s.tube(np.stack([rr * np.cos(a), .064 * np.sin(w), rr * np.sin(a)], 1), .022, vine, 5, lo_seg=3, lo_steps=36, closed=True)
    rng = np.random.default_rng(7)
    green = leaf()
    for i in range(92):  # a thick wreath, every leaf trailing the same way round
        t = i * TAU / 92 + rng.uniform(-.03, .03)
        side = -1 if i % 2 else 1
        tan = np.array([-math.sin(t), 0, math.cos(t)])
        out = polar(t, 1.0)
        way = tan * 1.0 + out * rng.uniform(-.4, .9) + np.array([0, side * rng.uniform(.05, .45), 0])
        big = 1.0 + .2 * math.cos(t * 8 - .9)
        p += blade(green, polar(t, R + rng.uniform(-.02, .06), side * .04), way, np.array([0, -side, 0]) + out * rng.uniform(-.25, .25), rng.uniform(.26, .36) * big, i)
    kinds = [petal('#5c0614', '#e5262a', '#ff7a4a'), petal('#f2a200', '#ffe58a', '#fff8ee'), petal('#8d0f55', '#f4559a', '#ffc4d8')]
    gold = mat('gold', wear=.6)
    for i in range(16):  # eight posies, a large blossom and a small one in each
        g, big = i // 2, i % 2 == 0
        t = g * TAU / 8 + .11 + (0 if big else .13)
        side = (-1 if g % 2 else 1) * (1 if big else -1)
        size = (.25 if big else .17) * rng.uniform(.93, 1.08)
        f = petals(kinds[(g + (0 if big else 1)) % 3], size, i)
        f += s.lathe([(.034, 0), (.022, .03), (0, .10)], gold, i, lo_seg=4, hi_seg=20, soften=0).at(rx=90)
        c = polar(t, R + .09, side * .125)
        p += f.at(rz=0 if side < 0 else 180).at(rx=rng.uniform(-10, 10), rz=rng.uniform(-10, 10)).at(*c)
    for i in range(5):  # shells on cords under the hoop's foot
        t = -math.pi / 2 + (i - 2) * .17
        c = polar(t, R + .03)
        drop = .16 + .07 * (2 - abs(i - 2))
        p += s.rope([tuple(c), (c[0] + .008, 0, c[2] - drop * .5), (c[0], 0, c[2] - drop)], .007, cord, 60 + i, lo_seg=3, lo_steps=2)

        def fan(u, v, c=c, drop=drop):
            ang = (v * 2 - 1) * 1.0
            r = .17 * u * (1 + .06 * np.cos(v * 8 * TAU) * u)
            return stack(c[0] + r * np.sin(ang), -.028 * np.sin(math.pi * np.clip(u, 0, 1) * .8), c[2] - drop + .012 - r * np.cos(ang)), stack(u, ang, i)
        p += grid(fan, 8, 36, petal('#d9a070', '#f7dcc0', '#fff2e4'), lo=(1, 4), flip=True)
    for i in range(5):  # lashings
        t = i * TAU / 5 + .5
        e1 = polar(t, 1.0)
        ang = np.linspace(0, TAU, 12, endpoint=False)
        pts = polar(t)[None] + .075 * (np.cos(ang)[:, None] * e1 + np.sin(ang)[:, None] * np.array([0, 1.0, 0]))
        p += s.rope(pts, .024, cord, 80 + i, lo_seg=3, lo_steps=7, closed=True)
    return s.nodes(base=p.part(cull=False))


# ---------- dive plate ----------

def cut_charts(p, every=.8):
    """A ring's unrolled chart is metres long and would set the scale of the whole atlas: cut it into pieces."""
    for g in p.lo:
        if g.uv is not None:
            g.uv = g.uv.copy()
            g.uv[..., 1] += np.floor(g.uv[..., 0].mean(1) / every)[:, None] * 7.3
    return p


def carved(p, fn):
    """Mark the recesses a lathe's disp cut, so that the material can leave paint in them."""
    g = p.hi[0]
    g.cav = np.clip(fn(g.v), 0, 1)
    return p


@k.asset('dive-plate', tris=1800, lod=[600], **GEAR)
def dive_plate():
    stone = mat('coral_stone', algae=.28, pink=.3, pigment='#1c6a62', wear=1.0)
    cord, bronze, gold, nacre, red = mat('rope', algae=.25), mat('bronze'), mat('gold', wear=.6), mat('nacre'), mat('rope', tint='#e0563a')
    ray = s.rays(.13, .30, 18)

    def motif(x, y):
        r, th = np.hypot(x, y), np.arctan2(y, x)
        ring = np.maximum.reduce([1 - s.smooth(np.abs(r - q), .004, .010) for q in (.075, .11, .325, .44)])
        wave = s.smooth(np.cos(th * 20 + np.sin((r - .385) / .04 * 3.0) * 2.2), .45, .8) * (np.abs(r - .385) < .04)
        return np.maximum.reduce([ray(x, y), ring, wave, (r < .03) * 1.0])

    def top(v):
        return motif(v[:, 0], v[:, 1]) * (v[:, 2] > .035)
    disc = s.lathe([(0, -.055), (.44, -.055), (.50, -.028), (.50, .032), (.465, .058), (.06, .062), (0, .064)], stone, 2, lo_seg=22, hi_seg=260, soften=1, res=.0035,
                   lo_push=False, disp=lambda th, a, v: -.016 * top(v))
    p = cut_charts(carved(disc, top))
    p += s.lathe([(0, -.42), (.075, -.40), (.155, -.29), (.165, -.14), (.10, -.05)], mat('coral_stone', algae=.5, pink=.2), 7, lo_seg=10, hi_seg=64, soften=1,
                 disp=lambda th, a, v: .012 * s.noise(v * 11, 4), lo_push=False)
    for i in range(8):
        a = i * math.pi / 4 + math.pi / 8
        c, d = math.cos(a), math.sin(a)
        deg = math.degrees(a) + 90
        p += s.tube([(c * .44, d * .44, .05), (c * .455, d * .455, .125), (c * .49, d * .49, .16)], .013, bronze, i, lo_seg=4, lo_steps=2)
        tag = s.lathe([(0, -.008), (.072, -.008), (.08, 0), (.072, .008), (.048, .009), (.038, .016), (0, .017)], gold if i % 2 else nacre, i, lo_seg=9, hi_seg=64, soften=0,
                      disp=lambda th, a_, v: -.004 * s.smooth(np.cos(th * 8), .4, .8) * (np.hypot(v[:, 0], v[:, 1]) > .046) * (v[:, 2] > .004), lo_push=False)
        p += tag.at(rx=78, s=(1, 1, 1)).at(rz=deg).at(c * .515, d * .515, .10)
        p += s.tube([(c * .49, d * .49, .163), (c * .53, d * .53, .15), (c * .535, d * .535, .06), (c * .525, d * .525, -.03)], [.008, .008, .007, .013], red, 30 + i, lo_seg=3, lo_steps=3)
    for i in range(4):
        a = i * math.pi / 2
        p += s.rope([(math.cos(a) * .36, math.sin(a) * .36, .055), (math.cos(a) * .18, math.sin(a) * .18, .46), (0, 0, .86)], .017, cord, i, lo_seg=4, lo_steps=3)
        p += s.tube(circle(.035, .065, 12, (math.cos(a) * .36, math.sin(a) * .36)), .012, bronze, 40 + i, lo_seg=3, lo_steps=6, closed=True)
    p += s.rope([(0, 0, .84), (.012, 0, 1.15), (0, .01, 1.55)], .021, cord, 9, lo_seg=4, lo_steps=4)
    for j in range(3):
        p += s.rope(circle(.026, .845 + j * .028, 14), .016, red if j == 1 else cord, 50 + j, lo_seg=3, lo_steps=7, closed=True)
    return s.nodes(base=p)


# ---------- pearl basket ----------

@k.asset('pearl-basket', tris=1800, lod=[650], **{**GEAR, 'maps': {'normal': 512, 'orm': 256, 'emissive': 256}, 'ground': None})
def pearl_basket():
    reed = wicker('#c08a45', '#7c2e1c', stakes=30, row=.038)
    cord, cane = mat('rope', algae=.2), mat('cane')
    pearl, core = lustre(.10, 16.0), lustre(.34, 11.0)
    p = s.lathe([(0, .0), (.19, .0), (.285, .07), (.32, .17), (.285, .29), (.285, .345), (.25, .35), (.255, .28), (.27, .17), (.0, .20)], reed, 1, lo_seg=18, hi_seg=180, soften=1,
                disp=lambda th, a, v: .006 * np.abs(np.sin(th * 15)) * np.abs(np.sin(v[:, 2] * math.pi / .038)), lo_push=False)
    p += s.rope(circle(.272, .352, 48), .030, cord, 2, lo_seg=5, lo_steps=20, closed=True)
    p += s.rope(circle(.205, .022, 40), .024, cord, 3, lo_seg=4, lo_steps=13, closed=True)
    arch = [(-.275, 0, .33), (-.25, 0, .55), (-.13, 0, .70), (0, 0, .745), (.13, 0, .70), (.25, 0, .55), (.275, 0, .33)]
    p += s.tube(arch, .022, cane, 4, lo_seg=5, lo_steps=10, bumps=.002)
    for j in range(7):
        p += s.rope(circle(.026, 0, 12), .009, cord, 10 + j, lo_seg=3, lo_steps=6, closed=True).at(ry=90).at((j - 3) * .019, 0, .744 - abs(j - 3) ** 2 * .0009).hi_only()
    p += s.tube([(-.07, 0, .744), (0, 0, .746), (.07, 0, .744)], .033, mat('rope', tint='#d8503a'), 8, lo_seg=5, lo_steps=2)

    def ball(at, r, m, seed, seg, rows):
        t = np.linspace(-math.pi / 2, math.pi / 2, rows)
        return s.lathe([(max(0, r * math.cos(q)), r * math.sin(q)) for q in t], m, seed, lo_seg=seg, hi_seg=32, soften=0).at(*at)
    p += ball((0, 0, .38), .10, core, 1, 14, 9)
    rng = np.random.default_rng(3)
    for i in range(7):
        a = i * TAU / 7 + .2
        p += ball((math.cos(a) * .165, math.sin(a) * .165, .315 + rng.uniform(-.012, .012)), rng.uniform(.052, .062), pearl, 20 + i, 8, 5)
    for i in range(4):
        a = i * TAU / 4 + .7
        p += ball((math.cos(a) * .085, math.sin(a) * .085, .322), .046, pearl, 40 + i, 7, 4)
    for i, (x, y, rz) in enumerate(((-.33, -.17, -35), (.30, -.24, 50), (.12, .36, 160))):
        def shell(u, v, i=i):
            ang = (v * 2 - 1) * 1.15
            r = .14 * u * (1 - .16 * (v * 2 - 1) ** 2) * (1 + .03 * np.cos(v * 9 * TAU) * u)
            return stack(r * np.sin(ang), r * np.cos(ang) - .06, .012 + .09 * np.sin(math.pi * u * .75) * (1 - .4 * (v * 2 - 1) ** 2)), stack(u, ang, i)
        p += grid(shell, 8, 36, petal('#c98a62', '#f1d2b4', '#fff1e0'), lo=(2, 6), flip=True).at(rz=rz).at(x, y, 0)
        p += ball((x, y, .045), .03, pearl, 50 + i, 6, 4)
    return s.nodes(base=p.part(cull=False))


# ---------- fishing rod and float ----------

ROD_Y = np.r_[-.30, -.265, -.14, -.12, .16, .185, np.linspace(.35, 2.40, 14)]


def rod_radius(y):
    return np.interp(y, [-.30, -.265, -.245, -.14, -.12, .16, .185, .35, 1.0, 1.7, 2.40], [.022, .034, .020, .020, .027, .025, .0185, .017, .0125, .0082, .0048])


def rod(sides):
    m = rodcane()
    cord, wood, gold, silk = mat('rope'), mat('wood_dark'), mat('gold', wear=.8), mat('rope', tint='#c8402c')

    def tube_(ys, n):
        a = np.linspace(0, TAU, n + 1)
        r = rod_radius(ys)[:, None]
        v = np.stack([r * np.cos(a)[None], np.repeat(ys[:, None], n + 1, 1), r * np.sin(a)[None]], -1).reshape(-1, 3)
        q = np.arange(len(ys) * (n + 1)).reshape(len(ys), n + 1)
        f = np.stack([q[:-1, :-1], q[1:, :-1], q[1:, 1:], q[:-1, 1:]], -1).reshape(-1, 4)
        caps = np.array([q[0, :n][::1], q[-1, :n][::-1]])
        uv = np.stack([np.repeat((a * .016)[None], len(ys), 0), np.repeat(ys[:, None], n + 1, 1)], -1).reshape(-1, 2)
        fan = np.array([[c[0], c[i], c[i + 1], -1] for c in caps for i in range(1, n - 1)])
        cap_uv = np.where((fan >= 0)[..., None], v[fan][..., [0, 2]] + (.3, 0), 0)
        side = uv[f]
        seg = np.floor(side[..., 1].mean(1) / .3)[:, None]
        side = side + np.stack([seg * .16, -seg * .3], -1)
        return s.Geo(v, np.vstack([f, fan]), m, uv=np.vstack([side, cap_uv + (0, .5)]))
    p = Piece([tube_(np.unique(np.r_[ROD_Y, np.linspace(-.3, 2.4, 240)]), 24)], [tube_(ROD_Y, sides)])
    for i, y in enumerate(GUIDES + (2.40,)):  # guide eyes under the rod
        r, rr = float(rod_radius(y)), .023 - .014 * y / 2.4
        ang = np.linspace(0, TAU, 14, endpoint=False)
        ring = np.stack([rr * np.cos(ang), ang * 0 + y, -r - rr * .8 + rr * np.sin(ang)], 1)
        p += s.tube(ring, .0042, gold, i, lo_seg=3, lo_steps=7, closed=True, caps=False)
    spool = s.lathe([(0, -.042), (.062, -.042), (.068, -.033), (.062, -.025), (.030, -.02), (.030, .02), (.062, .025), (.068, .033), (.062, .042), (0, .042)], wood, 6, lo_seg=10, hi_seg=64, soften=0)
    for j in range(6):
        spool += s.rope(circle(.037, -.016 + j * .0064, 24), .0045, silk, 60 + j, lo_seg=3, lo_steps=8, closed=True).hi_only()
    spool += s.tube([(0, 0, -.022), (0, 0, .022)], .040, silk, 66, lo_seg=8, lo_steps=1, caps=False)
    spool += s.tube([(0, .038, .046), (0, -.038, .046)], .007, gold, 67, lo_seg=4, lo_steps=1)
    spool += s.lathe([(0, .044), (.011, .05), (.012, .078), (0, .09)], wood, 68, lo_seg=5, hi_seg=24, soften=1).at(0, .036, 0)
    p += spool.at(ry=90).at(0, .25, -.096)
    p += s.tube([(0, .25, -.018), (0, .25, -.062)], .012, gold, 70, lo_seg=4, lo_steps=1)
    return p


ROD = {**GEAR, 'size': 512, 'maps': {'normal': 512, 'orm': 256}, 'cage': .006, 'depth': .02}


@k.asset('fishing-rod', tris=1800, lod=[], **ROD)
def fishing_rod():
    return s.nodes(base=rod(7))


# its own asset: a reduced LOD would drop the rings the game bends the rod by
@k.asset('fishing-rod-lod', tris=1200, lod=[], **{**ROD, 'size': 256, 'maps': {'normal': 256, 'orm': 256}})
def fishing_rod_lod():
    return s.nodes(base=rod(5))


@k.asset('line-float', tris=900, lod=[400], **{**GEAR, 'size': 512, 'maps': {'normal': 256, 'orm': 256}, 'cage': .006})
def line_float():
    cord, cane, gold = mat('rope', algae=.2), mat('cane'), mat('gold', wear=.6)
    red, pale, gourd = chipped('#d6331c'), chipped('#ecdcb0'), mat('wood_dark', tint='#ffc27a', algae=.3)
    p = s.lathe([(0, -.115), (.042, -.104), (.090, -.055), (.108, -.008)], gourd, 1, lo_seg=14, hi_seg=96, soften=1)
    p += s.lathe([(.108, -.008), (.106, .030)], pale, 2, lo_seg=14, hi_seg=96, soften=0)
    p += s.lathe([(.106, .030), (.085, .070), (.048, .102), (.016, .116), (0, .12)], red, 3, lo_seg=14, hi_seg=96, soften=1,
                 disp=lambda th, a, v: .0025 * s.smooth(np.cos(th * 8), .3, .9), lo_push=False)
    for i in range(4):  # cords over the cap
        a = i * TAU / 4 + .4
        p += s.rope([(math.cos(a) * r, math.sin(a) * r, z) for r, z in ((.106, .030), (.0865, .072), (.0495, .103), (.013, .1185))], .0038, cord, 20 + i, lo_seg=3, lo_steps=3)
    for i, z in enumerate((-.008, .030)):
        p += s.rope(circle(.110 - i * .002, z, 36), .0065, cord, 3 + i, lo_seg=3, lo_steps=14, closed=True)
    p += s.tube([(0, 0, .105), (.004, 0, .19), (0, 0, .285)], [.009, .0075, .005], cane, 4, lo_seg=4, lo_steps=2)
    p += s.tube([(0, 0, -.11), (0, 0, -.16)], [.008, .004], cane, 6, lo_seg=4, lo_steps=1)
    p += s.lathe([(0, .278), (.012, .284), (.013, .296), (0, .308)], gold, 5, lo_seg=7, hi_seg=24, soften=0)

    def tab(u, v):
        w = v * 2 - 1
        x = .105 * (u - .28 * (1 - np.abs(w)) * u ** 3)
        return stack(.007 + x, .012 * np.sin(u * 5) * u, .243 + w * .034 * (1 - .2 * u)), stack(u * .105, w * .034, 0)
    p += grid(tab, 20, 8, cloth('#d9321e', '#fff0c8', .105, .034 * 3), lo=(4, 2))
    return s.nodes(base=cut_charts(p, .25).part(cull=False))


# ---------- harbour board ----------

@k.asset('harbour-board', tris=1800, lod=[800], **{**GEAR, 'cage': .022})
def harbour_board():
    post = mat('wood_dark', wear=1.0, tint='#ffd0a0', pigment='#d8c79a', sand=.15)
    beam = mat('driftwood', wear=1.0, tint='#d9a878', pigment='#8e2c1a')
    cord, shellm = mat('rope'), petal('#c98a62', '#f4d9bd', '#fff4e8')
    p = Piece()
    front = 1.5 * math.pi

    def face(th, z):
        """A carved ancestor head on a post: brow, ringed eyes, nose, a wide mouth with teeth, bands below."""
        x = (np.angle(np.exp(1j * (th - front)))) * .10
        u = np.abs(x)
        brow = (np.abs(z - 1.915 + u * .25) < .012) * (u < .10)
        eye = np.hypot(u - .040, z - 1.862)
        eyes = (np.abs(eye - .026) < .007) | (eye < .009)
        nose = (np.abs(u - .010 - (1.86 - z) * .22) < .005) & (z > 1.795) & (z < 1.86)
        mouth = (np.abs(np.maximum(u - .038, 0) ** 2 + (z - 1.758) ** 2) ** .5 < .030) & ~((np.abs(z - 1.758) < .017) & (np.cos(x * 330) > -.3) & (u < .055))
        frame = (np.abs(u - .098) < .007) & (z > 1.73) & (z < 1.93)
        cut = (brow | eyes | nose | mouth | frame) * 1.0
        zig = (np.abs(((z - 1.62) / .045) - np.abs((th * 8 / TAU) % 1 - .5) - .25) < .14) & (z > 1.60) & (z < 1.69)
        rings = np.maximum.reduce([(np.abs(z - q) < .008) * 1.0 for q in (.30, .345, 1.585, 1.70, 1.955)])
        return np.maximum.reduce([cut, zig * 1.0, rings])
    for sx in (-1, 1):
        def cut(v):
            return face(np.arctan2(v[:, 1], v[:, 0]), v[:, 2])
        prof = [(.085, -.12), (.098, .05), (.088, .34), (.080, 1.0), (.084, 1.55), (.098, 1.60), (.092, 1.69), (.112, 1.74), (.108, 1.93), (.122, 1.96), (.095, 2.0), (.05, 2.035), (0, 2.045)]
        g = s.lathe(prof, post, 3 + sx, lo_seg=10, hi_seg=180, soften=0, res=.004, lo_push=False, disp=lambda th, a, v: -.012 * cut(v))
        # soften=0 keeps the head's corners; the straight runs still need rows for the carving
        dense = np.concatenate([np.linspace(prof[i], prof[i + 1], max(2, int(abs(prof[i + 1][1] - prof[i][1]) / .005) + 2))[:-1] for i in range(len(prof) - 1)] + [np.array(prof[-1:])])
        hi = s.lathe(dense, post, 3 + sx, lo_seg=10, hi_seg=180, soften=0, lo_push=False, disp=lambda th, a, v: -.012 * cut(v)).hi
        hi[0].cav = cut(hi[0].v)
        p += Piece(hi, g.lo).at(sx * .84, 0, 0)
        for z in (.66, 1.55):
            for j in range(3):
                q = s.rope(circle(.095, z + (j - 1) * .024, 24), .0125, cord, 20 + j + int(z * 9) + sx, lo_seg=3, lo_steps=9, closed=True).at(sx * .84, 0, 0)
                p += q if j == 1 else q.hi_only()
        p += s.block((.36, .34, .17), mat('coral_stone', sand=.5, algae=.2), 8 + sx, r=.05, res=.012).at(sx * .84, 0, .035) if sx > 0 else \
            s.block((.34, .37, .15), mat('coral_stone', sand=.5, algae=.2), 8 + sx, r=.05, res=.012).at(sx * .84, 0, .03)
    fret = s.stamp(['......', '####..', '#..#..', '#.##..', '#.....', '######'], .12, offset=(0, -.062))
    p += s.plank(1.92, .15, .075, beam, 30, cuts=2, relief=s.carve(s.within(fret, -.72, .72, -.056, .056), depth=.011)).at(0, -.035, 1.55)
    waves = s.waves(.19, .095, 0.0)
    p += s.plank(1.86, .13, .075, beam, 31, cuts=2, relief=s.carve(s.within(waves, -.74, .74, -.055, .055), depth=.010)).at(0, -.035, .66)

    def slab(y):
        def f(u, v):
            x, z = -.79 + 1.58 * u, .70 + .80 * v
            return stack(x, y, z), stack(x, z, 0)
        return f
    p += grid(slab(-.02), 4, 4, matting(), lo=(1, 1)) + grid(slab(.012), 4, 4, matting(), lo=(1, 1), flip=True)
    # the sun the harbour keeps: an abstract face in rays, on the upper beam
    ray = s.rays(.088, .150, 16)

    def sun(v):
        x, y = v[:, 0], v[:, 1]
        r = np.hypot(x, y)
        eyes = np.hypot(np.abs(x) - .028, y - .014) < .013
        mouth = (np.abs(y + .030) < .009) & (np.abs(x) < .036)
        ring = (np.abs(r - .072) < .006) | (np.abs(r - .160) < .006)
        return np.maximum.reduce([ray(x, y), (eyes | mouth | ring) * 1.0]) * (v[:, 2] > .015)
    disc = s.lathe([(.178, 0), (.178, .022), (.158, .040), (.06, .048), (0, .050)], mat('gold', wear=.7, pigment='#5a2c0a'), 70, lo_seg=18, hi_seg=200, soften=1, res=.0025,
                   lo_push=False, disp=lambda th, a, v: -.009 * sun(v))
    p += carved(disc, sun).at(rx=90).at(0, -.072, 1.55)
    for i, (x, z, t, w, h) in enumerate(((-.47, 1.13, 4, .28, .34), (.03, 1.06, -3, .30, .36), (.50, 1.15, 6, .26, .32))):
        def sheet(u, v, w=w, h=h):
            x_, z_ = (u - .5) * w * (1 - .04 * np.sin(v * 9)), (v - .5) * h
            y = -.010 - .016 * np.cos((u - .5) * 3.0) * (1 - v) * .9 - .012 * (1 - v) ** 2
            return stack(x_, y, z_), stack(x_, z_, 0)
        p += grid(sheet, 12, 12, bark_paper(i), lo=(2, 2)).at(ry=t).at(x, -.028, z)
        p += s.lathe([(.016, 0), (.012, .012), (0, .016)], mat('gold'), i, lo_seg=6, hi_seg=24, soften=0).at(rx=90).at(x, -.050, z + h * .42)
    for i in range(7):
        x = -.60 + i * .20
        drop = .08 + .05 * (i % 2)
        p += s.tube([(x, -.075, .61), (x + .006, -.08, .61 - drop)], .006, cord, 80 + i, lo_seg=3, lo_steps=1)

        def fan(u, v, x=x, drop=drop, i=i):
            ang = (v * 2 - 1) * 1.05
            r = .115 * u * (1 + .07 * np.cos(v * 7 * TAU) * u)
            return stack(x + r * np.sin(ang), -.082 - .016 * np.sin(math.pi * u * .8), .615 - drop - r * np.cos(ang)), stack(u, ang, i)
        p += grid(fan, 8, 28, shellm, lo=(1, 4), flip=True)
    # a hood of thatch with a ragged edge on a ridge pole
    hay = thatch()
    for side in (-1, 1):
        def roof(u, v, side=side):
            x = -1.10 + 2.20 * u
            y = side * (.015 + .36 * v)
            z = 2.235 - .235 * v - .03 * v * v + .006 * np.sin(u * 40) * v - .035 * np.sin(u * 190) ** 2 * (v > .99)
            return stack(x, y, z), stack(x, v * .45 + side, 0)
        p += grid(roof, 88, 10, hay, lo=(22, 2), flip=side > 0)
    p += s.tube([(-1.17, 0, 2.225), (0, 0, 2.245), (1.17, 0, 2.225)], .040, mat('cane'), 90, lo_seg=5, lo_steps=4)
    for sx in (-1, 1):
        p += s.tube([(sx * .84, 0, 1.99), (sx * .84, 0, 2.22)], .030, mat('driftwood'), 91 + sx, lo_seg=4, lo_steps=1)
        for j in range(3):
            p += s.rope(circle(.048, 0, 14), .011, cord, 95 + j, lo_seg=3, lo_steps=6, closed=True).at(ry=90).at(sx * (.80 + j * .03), 0, 2.229)
    return s.nodes(base=p.part(cull=False))
