"""The villagers' things (game: src/game/village-props.ts).   kiln run village_props.py --sheet
One node each, laid out in a row (the game sets every position itself). Pivots, glTF y up: Mortar, Loom, Drum, Basket, Jar, Stool stand
on their origin; Pestle and Bundle pivot at the middle; Broom at the brush tip, handle up; Rod and DrumStick at the grip, reaching up;
Fibre hangs below its grip; Fish hangs below its mouth; Whetstone stands on its origin, its worn top 0.38 up."""
import math

import numpy as np
import kiln as k

TAU = 2 * math.pi


# ---------- paint ----------
def angle(cx, cy):
    return np.arctan2(k.P.y - cy, k.P.x - cx) / TAU


def band(z, z0, z1):
    return (z > z0) * (z < z1)


def zig(u, z, z0, h, n, w=.22):
    """A zigzag line round a turned body: n teeth, from z0 to z0 + h."""
    tri = np.abs((u * n) % 1 - .5) * 2
    return np.abs((z - z0) / h - (.15 + .7 * tri)) < w


def steps(u, z, z0, h, n):
    """Taino stepped fret: square stairs that turn back on themselves."""
    s = (u * n) % 1
    v = (z - z0) / h
    stair = np.floor(np.abs(s - .5) * 6) / 3
    return (np.abs(v - stair * .72 - .16) < .14) * (v > 0) * (v < 1)


def grain(sx=60, sz=5):
    return k.fbm(k.P * (sx, sx, sz), detail=4, rough=.6, warp=.5)


def wood_base(dark='#4a2a16', light='#8a5a30'):
    return k.mix(k.hex(dark), k.hex(light), k.smoothstep(.3, .75, grain()))


@k.material
def wood(dark='#4a2a16', light='#8a5a30'):
    g = grain()
    return k.Mat(base=wood_base(dark, light), rough=.62 - .1 * g, height=.0012 * g)


@k.material
def carved(cx=0.0, z0=0.1, z1=0.3, teeth=8, kind=0):
    """Hard wood with a carved and painted band: incised ochre figures on black, red fillets."""
    g = grain()
    u = angle(cx, 0.0)
    z = k.P.z
    h = z1 - z0
    field = band(z, z0, z1)
    line = (zig(u, z, z0, h, teeth) if kind == 0 else steps(u, z, z0, h, teeth)) * field
    rim = band(z, z0 - .022, z0) + band(z, z1, z1 + .022)
    col = wood_base()
    col = k.mix(col, k.hex('#1c1411'), field)
    col = k.mix(col, k.hex('#d9a441'), line)
    col = k.mix(col, k.hex('#a8321c'), rim)
    return k.Mat(base=col, rough=.55 + .1 * g, height=.0012 * g - .004 * field + .003 * line + .002 * rim)


@k.material
def face(cx=0.0, cz=0.3, size=0.05):
    """A cemi face on the front (-y) of a turned body: two ringed eyes and a square-toothed mouth."""
    x = (k.P.x - cx) / size
    z = (k.P.z - cz) / size
    front = k.P.y < 0
    e = np.sqrt((np.abs(x) - .7) ** 2 + (z - .35) ** 2)
    eye = ((np.abs(e - .42) < .15) + (e < .17)) * front
    mouth = (np.abs(x) < .95) * (np.abs(z + .6) < .3) * front
    teeth = mouth * (((x * 2.2) % 1) > .28) * (np.abs(z + .6) < .15)
    col = wood_base()
    col = k.mix(col, k.hex('#1c1411'), mouth)
    col = k.mix(col, k.hex('#e8dcc0'), eye + teeth)
    return k.Mat(base=col, rough=.55, height=-.003 * mouth + .003 * (eye + teeth))


@k.material
def clay(cx=0.0, z0=0.14, z1=0.22):
    n = k.fbm(k.P * 28, detail=4)
    u = angle(cx, 0.0)
    z = k.P.z
    col = k.mix(k.hex('#9c4a26'), k.hex('#c4713d'), k.smoothstep(.3, .7, n))
    field = band(z, z0, z1)
    col = k.mix(col, k.hex('#e3c79a'), field)
    col = k.mix(col, k.hex('#8f2414'), zig(u, z, z0, z1 - z0, 9) * field)
    col = k.mix(col, k.hex('#1c1411'), band(z, z0 - .012, z0) + band(z, z1, z1 + .012))
    return k.Mat(base=col, rough=.82, height=.0015 * n)


@k.material
def cane(cx=0.0, around=28, row=0.022, stripe=0.11):
    """Woven cane: over and under, with one dyed stripe."""
    u = angle(cx, 0.0) * around
    v = (k.P.z + np.sqrt((k.P.x - cx) ** 2 + k.P.y ** 2) * .9) / row
    over = (np.floor(u) + np.floor(v)) % 2
    edge = np.abs((u % 1) - .5) * 2
    lip = np.abs((v % 1) - .5) * 2
    col = k.mix(k.hex('#a87c3c'), k.hex('#d8b06a'), over)
    col = k.mix(col, k.hex('#7a2c18'), band(k.P.z, stripe - row, stripe + row) * (over + .35))
    col = col * (1 - .35 * k.smoothstep(.6, 1, np.maximum(edge * (1 - over), lip * over)))
    return k.Mat(base=col, rough=.75, height=.003 * over * (1 - edge))


@k.material
def flat(colour='#888888', rough=.75, speck=.16):
    n = k.fbm(k.P * 45, detail=3)
    return k.Mat(base=k.hex(colour) * (1 - speck + 2 * speck * n), rough=rough, height=.001 * n)


@k.material
def weave(cx=0.0, z0=0.3):
    """The cloth on the loom: stripes with a stepped band."""
    x = k.P.x - cx
    z = k.P.z - z0
    stripe = (np.floor(z / .035) % 4)
    col = k.mix(k.hex('#e6d3a8'), k.hex('#a8321c'), stripe == 1)
    col = k.mix(col, k.hex('#1f6b63'), stripe == 3)
    motif = steps(x * 4.0, z, .07, .11, 1) * band(z, .07, .18)
    col = k.mix(col, k.hex('#1c1411'), motif)
    thread = k.abs((k.P.z / .006) % 1 - .5)
    return k.Mat(base=col * (.82 + .36 * thread), rough=.85, height=.0015 * thread)


@k.material
def stone():
    """Sandstone: banded grain on the sides; the worked top is worn pale at the rim and dark and wet where the blade runs."""
    n = k.fbm(k.P * 38, detail=4)
    z = k.P.z
    band_ = k.fbm(k.P * (5, 5, 42), detail=3, warp=.6)
    col = k.mix(k.hex('#6b5a48'), k.hex('#b09a78'), k.smoothstep(.35, .68, band_))
    col = col * (.8 + .4 * n)
    top = k.smoothstep(.368, .382, z)
    col = k.mix(col, k.hex('#c9b793') * (.85 + .3 * n), top)
    d = np.sqrt((k.P.x / .2) ** 2 + (k.P.y / .11) ** 2) + (n - .5) * .5
    wet = top * (1 - k.smoothstep(.8, 1.1, d))
    streak = k.smoothstep(.55, .72, k.fbm(k.P * (6, 120, 6), detail=2)) * wet
    col = k.mix(col, k.hex('#3a3d3c'), wet)
    col = k.mix(col, k.hex('#8f9a9a'), streak)
    return k.Mat(base=col, rough=.88 - .66 * wet, height=.0025 * n - .001 * wet)


@k.material
def fishskin(cx=0.0):
    z = k.P.z
    x = k.P.x - cx
    back = k.smoothstep(-.01, .035, x)
    col = k.mix(k.hex('#d9dccf'), k.hex('#2f6f78'), back)
    col = k.mix(col, k.hex('#d9a441'), band(x, -.004, .01))
    return k.Mat(base=col, rough=.35, metal=.15, height=.001 * k.fbm(k.P * 90))


def put(mesh, m):
    mesh.mat = m
    return mesh


def paint(mesh, mats, pick):
    """mats[i] on the faces where pick == i."""
    out = None
    for i, m in enumerate(mats):
        if (pick == i).any():
            part = put(mesh.pick(pick == i), m)
            out = part if out is None else out + part
    return out


def rod_between(a, b, r, m, sides=6):
    return put(k.tube(np.array([a, b], float), r, sides=sides), m)


# ---------- things ----------
def mortar():
    body = k.lathe([(0, 0), (.165, 0), (.175, .05), (.13, .1), (.118, .16), (.165, .3), (.2, .47), (.205, .52), (.185, .545), (.145, .535),
                    (.12, .46), (.07, .4), (0, .39)], sides=18)
    z = body.centers[:, 2]
    r = np.hypot(body.centers[:, 0], body.centers[:, 1])
    mats = [wood(), carved(0.0, .375, .465, 6, 1), face(0.0, .235, .075), flat('#d8b877', .9, .25)]
    pick = np.zeros(len(z), int)
    pick[(z > .33) & (z < .5) & (r > .165)] = 1
    pick[(z > .15) & (z < .33) & (r > .11)] = 2
    pick[(z > .38) & (r < .12)] = 3  # the meal in the bowl
    return paint(body, mats, pick)


def pestle():
    return put(k.lathe([(0, -.5), (.05, -.49), (.066, -.43), (.05, -.34), (.026, -.27), (.024, .27), (.042, .36), (.054, .43), (.04, .49), (0, .5)], sides=10),
               carved(.5, .3, .38, 4, 0))


def broom():
    g = rod_between((0, 0, .26), (0, 0, 1.2), .019, wood('#5b3a1c', '#a2763f'), 7)
    g += put(k.lathe([(.03, .235), (.052, .25), (.052, .29), (.03, .31)], sides=9), flat('#a8321c'))
    rng = np.random.default_rng(3)
    straw = [flat('#c9a24a'), flat('#a98434')]
    for i in range(24):
        a = TAU * i / 24 * 5
        r = math.sqrt((i + .5) / 24)
        top = (math.cos(a) * r * .03, math.sin(a) * r * .02, .29)
        tip = (math.cos(a) * r * .14 + rng.uniform(-.012, .012), math.sin(a) * r * .055, rng.uniform(0, .035))
        mid = ((top[0] + tip[0]) / 2 * 1.12, (top[1] + tip[1]) / 2 * 1.12, .15)
        g += put(k.tube(np.array([top, mid, tip]), [.012, .011, .003], sides=3, caps=False), straw[i % 2])
    return g


def rod():
    g = put(k.tube(np.array([(0, 0, -.22), (0, 0, .5), (0, -.03, 1.2), (0, -.13, 1.75)]), [.019, .016, .01, .005], sides=6), wood('#6b4a22', '#b18a4e'))
    for z in (-.08, -.045, -.01, .025):
        g += put(k.torus(.019, .006, sides=8, tube=4).at((0, 0, z)), flat('#e6d3a8'))
    g += put(k.torus(.011, .004, sides=6, tube=4).at((0, -.128, 1.74)), flat('#a8321c'))
    return g


def loom():
    wd, pole = wood(), carved(2.9, .02, .1, 4, 0)
    parts = []
    for x in (-.42, .42):
        parts.append(rod_between((x, .02, 0), (x, .02, 1.06), .028, wd, 7))
        parts.append(put(k.sphere(.042, rings=5, sides=8).at((x, .02, 1.07)), flat('#d9a441', .5)))
        parts.append(rod_between((x, -.22, .012), (x, .24, .012), .022, wd, 5))
    parts.append(rod_between((-.48, -.02, .94), (.48, -.02, .94), .024, wd, 7))
    parts.append(rod_between((-.48, -.02, .22), (.48, -.02, .22), .028, wd, 7))
    cloth = k.box((.66, .012, .34)).at((0, -.04, .39))
    parts.append(put(cloth, weave(2.9, .22)))
    for i in range(16):  # warp threads above the woven part
        x = -.31 + i * .0413
        parts.append(rod_between((x, -.04, .555), (x, -.042, .94), .0045, flat('#e6d3a8'), 3))
    parts.append(rod_between((-.38, -.055, .575), (.38, -.055, .575), .014, flat('#1f6b63'), 5))  # the batten
    g = parts[0]
    for p in parts[1:]:
        g += p
    return g


def drum():
    """Mayohabao: a hollow log on its side, two tongues cut in an H, carved ends."""
    body = k.lathe([(0, -.36), (.1, -.36), (.14, -.345), (.158, -.27), (.165, 0), (.158, .27), (.14, .345), (.1, .36), (0, .36)], sides=16)
    z = body.centers[:, 2]
    r = np.hypot(body.centers[:, 0], body.centers[:, 1])
    mats = [wood('#3c2010', '#7e4c26'), flat('#a8321c'), flat('#1c1411'), flat('#d9a441')]
    pick = np.zeros(len(z), int)
    pick[(np.abs(z) > .2) & (np.abs(z) < .3)] = 2
    pick[(np.abs(z) > .3) & (np.abs(z) < .35)] = 1
    pick[(np.abs(z) > .355) & (r < .09)] = 3
    g = paint(body, mats, pick).at((0, 0, .2), (0, 90, 0))
    for side in (-1, 1):  # the carved ends: a face of gold eyes and a red mouth
        for y in (-.05, .05):
            g += put(k.torus(.028, .01, sides=7, tube=3).at((side * .365, y, .235), (0, 90, 0)), flat('#d9a441', .4))
        g += put(k.box((.014, .12, .035)).at((side * .362, 0, .155)), flat('#a8321c'))
    black = flat('#0d0806', .9, .05)
    g += put(k.box((.34, .018, .004)).at((0, 0, .365)), black)
    for x in (-.17, .17):
        g += put(k.box((.022, .13, .004)).at((x, 0, .362)), black)
    for i in range(9):  # painted zigzag along the flanks
        x = -.16 + i * .04
        for side in (-1, 1):
            g += rod_between((x, side * .162, .17 if i % 2 else .24), (x + .04, side * .162, .24 if i % 2 else .17), .009, flat('#d9a441'), 3)
    for x in (-.24, .24):
        g += put(k.box((.09, .26, .07)).at((x, 0, .035)), wood())
    return g


def drumstick():
    g = put(k.tube(np.array([(0, 0, -.07), (0, 0, .24)]), [.014, .011], sides=6), wood('#6b4a22', '#b18a4e'))
    g += put(k.sphere(.032, rings=6, sides=8).at((0, 0, .26)), flat('#d8c39a', .9))
    g += put(k.torus(.014, .005, sides=8, tube=4).at((0, 0, -.03)), flat('#a8321c'))
    return g


def fibre():
    """Cotton twisted from the hand."""
    rng = np.random.default_rng(7)
    g = put(k.sphere((.022, .022, .03), rings=4, sides=7).at((0, 0, -.015)), flat('#efe6cf', .95, .12))
    for i in range(16):
        a = TAU * i / 16
        end = (math.cos(a) * rng.uniform(.02, .055), math.sin(a) * rng.uniform(.02, .055), -rng.uniform(.17, .3))
        g += put(k.tube(np.array([(0, 0, -.04), (end[0] * .9, end[1] * .9, end[2] * .55), end]), [.006, .005, .002], sides=3, caps=False),
                 flat('#efe6cf' if i % 3 else '#c9a66a', .95))
    return g


def basket():
    body = k.lathe([(0, 0), (.15, 0), (.19, .045), (.225, .13), (.24, .19), (.222, .2), (.2, .165), (.17, .07), (0, .05)], sides=16)
    body.mat = cane(4.05, 26, .025, .11)
    g = body + put(k.torus(.231, .016, sides=16, tube=4).at((0, 0, .195)), cane(4.05, 60, .012, -1))
    for i, (x, y, rz) in enumerate([(-.06, -.04, 20), (.07, .02, -35), (-.01, .08, 75)]):  # cassava roots
        g += put(k.lathe([(0, -.11), (.035, -.08), (.048, .01), (.026, .09), (0, .11)], sides=7).at((x, y, .14 + .012 * i), (90, 0, rz)),
                 flat('#8a5a36', .9, .3))
    for x, y, c in [(.08, -.09, '#d9a441'), (-.1, .03, '#b5421f'), (.02, -.02, '#d9a441')]:  # fruit
        g += put(k.sphere(.047, rings=4, sides=8).at((x, y, .17)), flat(c, .55))
    return g


def jar():
    body = k.lathe([(0, 0), (.075, 0), (.135, .05), (.16, .13), (.148, .21), (.09, .265), (.066, .29), (.092, .33), (.076, .335), (.055, .29), (0, .27)], sides=16)
    body.mat = clay(4.55, .135, .215)
    for side in (-1, 1):
        body += put(k.torus(.035, .012, sides=7, tube=4).at((side * .14, 0, .215), (90, 0, 0)), clay(4.55, 9, 9.1))
    return body


def bundle():
    rng = np.random.default_rng(11)
    cols = [wood('#5b3a1c', '#9a7040'), wood('#6b4a2a', '#b08a58'), flat('#8d7a3a')]
    g = None
    for i in range(11):
        a, r = i * 2.4, .075 * math.sqrt((i + .3) / 11)
        y, z = math.cos(a) * r, math.sin(a) * r
        stick = rod_between((-.42 + rng.uniform(-.05, .05), y * 1.15, z * 1.15), (.42 + rng.uniform(-.05, .05), y, z), rng.uniform(.018, .027), cols[i % 3], 5)
        g = stick if g is None else g + stick
    for x in (-.22, .22):
        g += put(k.torus(.1, .012, sides=12, tube=4).at((x, 0, 0), (0, 90, 0)), flat('#d8b877', .9))
    return g


def fish():
    skin = fishskin(1.6)
    body = put(k.lathe([(0, -.29), (.012, -.245), (.045, -.19), (.062, -.11), (.05, -.04), (0, 0)], sides=10).at(scale=(.95, .5, 1)), skin)
    tail = put(k.mesh([(-.01, 0, -.27), (.065, 0, -.35), (0, 0, -.315), (-.065, 0, -.35), (.01, 0, -.27)], [[0, 1, 2], [0, 2, 4], [4, 2, 3]]).shell(.006), flat('#d9a441', .5))
    fin = put(k.mesh([(.05, 0, -.08), (.11, 0, -.17), (.045, 0, -.19)], [[0, 1, 2]]).shell(.005), flat('#2f6f78', .5))
    g = body + tail + fin
    for y in (-.027, .027):
        g += put(k.sphere(.012, rings=4, sides=7).at((.012, y, -.06)), flat('#101010', .2))
    return g


def stool():
    """A duho: the chief's low carved seat, a beast's head in front, the tail rising behind."""
    def lerp(a, b, t):
        return a + (b - a) * t
    # the seat: a dished slab swept from the head end (-y) to the high back (+y)
    ys = [-.24, -.15, -.05, .06, .15, .24, .31]
    zs = [.215, .19, .18, .188, .23, .31, .4]
    ws = [.15, .17, .18, .18, .17, .14, .08]
    v, f = [], []
    for y, z, w in zip(ys, zs, ws):
        for x, dz in ((-w, .022), (-w * .5, -.004), (0, -.012), (w * .5, -.004), (w, .022)):
            v.append((x, y, z + dz))
        for x, dz in ((w, -.012), (0, -.045), (-w, -.012)):
            v.append((x, y, z + dz))
    n = 8
    for i in range(len(ys) - 1):
        for j in range(n):
            a, b = i * n + j, i * n + (j + 1) % n
            f.append([a, a + n, b + n, b])
    f.append([0, 1, 2, 3, 4, 5, 6, 7][::1])
    f.append([(len(ys) - 1) * n + j for j in range(n)][::-1])
    seat = k.mesh(v, f).orient()
    c = seat.centers
    pick = np.zeros(len(c), int)
    pick[np.abs(c[:, 0]) > .105] = 1
    g = paint(seat, [wood('#3c2010', '#7e4c26'), wood('#241208', '#4a2a16')], pick)
    for side in (-1, 1):  # gold and red lines inlaid along the seat
        for x, col, r in ((.11, '#d9a441', .007), (.055, '#a8321c', .006)):
            path = [(side * x * w / .18, y, z + (.026 if x > .1 else .006)) for y, z, w in zip(ys, zs, ws)]
            g += put(k.tube(np.array(path), r, sides=3, caps=False), flat(col, .5))
    for i, y in enumerate((-.14, -.06, .02, .1)):  # a chevron row down the middle
        z = float(np.interp(y, ys, zs)) - .006
        for side in (-1, 1):
            g += rod_between((side * .035, y + .03, z + .002), (0, y, z - .004), .006, flat('#d9a441', .45), 3)
    for x in (-.12, .12):
        for y, top in ((-.17, .18), (.13, .18)):
            g += put(k.tube(np.array([(x * 1.18, y * 1.12, 0), (x, y, top)]), [.038, .046], sides=6), wood('#3c2010', '#7e4c26'))
            g += put(k.torus(.042, .008, sides=7, tube=3).at((x * 1.12, y * 1.08, .05)), flat('#d9a441', .45))
    head = k.bevel(k.box((.15, .09, .13)), .025, 1).at((0, -.27, .22))
    g += put(head, wood('#3c2010', '#7e4c26'))
    for x in (-.04, .04):
        g += put(k.torus(.024, .009, sides=8, tube=4).at((x, -.317, .245), (90, 0, 0)), flat('#e2b447', .3))
        g += put(k.sphere(.01, rings=4, sides=6).at((x, -.318, .245)), flat('#101010', .3))
    g += put(k.box((.1, .012, .03)).at((0, -.316, .188)), flat('#e8dcc0'))
    for x in (-.025, 0, .025):
        g += put(k.box((.006, .016, .032)).at((x, -.317, .188)), flat('#1c1411'))
    return g


def whetstone():
    """A river slab propped on two stones: uneven outline, a top hollowed by years of strokes and still wet."""
    ring = [(1.0, .0), (.86, .55), (.3, .92), (-.45, .86), (-.98, .35), (-.9, -.45), (-.3, -.95), (.5, -.82)]
    levels = [(.285, .2), (.3, .265), (.355, .275), (.392, .235), (.381, .12)]
    rng = np.random.default_rng(7)
    n = len(ring)
    v, f = [], []
    for i, (z, r) in enumerate(levels):
        for x, y in ring:
            j = 1 + rng.uniform(-.09, .09)
            v.append((x * r * 1.15 * j, y * r * .8 * j, z + (rng.uniform(-.007, .007) if 0 < i < 3 else 0)))
    for i in range(len(levels) - 1):
        for a in range(n):
            p, q = i * n + a, i * n + (a + 1) % n
            f += [(p, q, q + n), (p, q + n, p + n)]
    top = (len(levels) - 1) * n
    f += [(0, a + 1, a) for a in range(1, n - 1)] + [(top, top + a, top + a + 1) for a in range(1, n - 1)]
    g = put(k.mesh(np.array(v, float), np.array(f)), stone())
    for x, y, z, r in ((-.15, .02, .14, .15), (.16, -.02, .15, .14), (.3, .13, .02, .045), (-.29, -.1, .015, .032)):
        g += put(k.sphere(r, rings=5, sides=7).at((x, y, z)), flat('#6d6354', .95, .35))
    return g


MAKE = [('Mortar', mortar, 0.0), ('Pestle', pestle, .5), ('Broom', broom, 0), ('Rod', rod, 0), ('Loom', loom, 0), ('Drum', drum, 0),
        ('DrumStick', drumstick, 0), ('Fibre', fibre, .35), ('Basket', basket, 0), ('Jar', jar, 0), ('Bundle', bundle, .12), ('Fish', fish, .36),
        ('Stool', stool, 0), ('Whetstone', whetstone, 0)]
# where each stands in the file (x, z): two rows, so the sheet shows them all
SPOT = {'Mortar': (0, 0), 'Pestle': (.5, 0), 'Broom': (.9, 0), 'Rod': (1.25, 0), 'Loom': (2.9, 0), 'Drum': (2.0, 0),
        'DrumStick': (1.5, .0), 'Fibre': (3.55, 0), 'Basket': (4.05, 0), 'Jar': (4.55, 0), 'Bundle': (.6, -.75), 'Fish': (1.6, -.75),
        'Stool': (5.2, 0), 'Whetstone': (5.7, 0)}


@k.asset('village-props', cls='prop', tris=5000, lod=[], size=1024, ground=None, cap_kb=450)
def village_props():
    out = {}
    for name, make, lift in MAKE:
        m = make()
        x, z = SPOT[name]
        out[name] = k.Part(m, at=(x, 0, z + lift), low='same', cull=False)
    return out
