"""Field radio: ribbed steel case, lettered front panel, handset on a coiled cord, whip antenna. Front = -y."""
import kiln as k
import numpy as np
from mats import painted, paint, steel, rubber

W, D, H = .34, .15, .262
FY = -.065                                   # the panel plane
PX = 4000                                    # decal pixels per metre

METER = (-.092, .19)
DIAL = (.03, .196)
TUNE = (.026, .115)
SPK = (-.092, .092)
PLUG = (.112, .056)
SMALL = [(.116, .196), (.116, .128), (-.028, .048), (.026, .048)]


def decals():
    """White lettering and dial marks of the panel as an image: kiln has no 2D text, so k.text is rasterised here."""
    w, h = int(W * PX), int(H * PX)
    img = np.zeros((h, w, 3), np.float32)
    gx, gz = (np.arange(w) + .5) / PX - W / 2, H - (np.arange(h) + .5) / PX
    X, Z = np.meshgrid(gx, gz)

    def fill(mask, c):
        img[mask] = c

    def text(s, x, z, size, c=(.72, .7, .6)):
        m = k.text(s, size=size, depth=.001, weight=.17)
        v = m.v[:, :2] + (x, z) - (m.v[:, :2].max(0) + m.v[:, :2].min(0)) / 2
        for f in m.f:
            q = v[[i for i in f if i >= 0]]
            lo, hi = q.min(0), q.max(0)
            i0, i1 = np.searchsorted(gx, (lo[0], hi[0]))
            j0, j1 = np.searchsorted(-gz, (-hi[1], -lo[1]))
            if i1 <= i0 or j1 <= j0:
                continue
            x_, z_ = X[j0:j1, i0:i1], Z[j0:j1, i0:i1]
            sides = [(b[0] - a[0]) * (z_ - a[1]) - (b[1] - a[1]) * (x_ - a[0]) for a, b in zip(q, np.roll(q, -1, 0))]
            inside = np.all([s_ >= 0 for s_ in sides], 0) | np.all([s_ <= 0 for s_ in sides], 0)
            img[j0:j1, i0:i1][inside] = c

    ink = (.03, .03, .03)
    mx, mz = METER                                                              # meter: cream face, arc, red zone, needle
    fill((abs(X - mx) < .031) & (abs(Z - mz) < .019), (.66, .61, .45))
    r, a = np.hypot(X - mx, Z - mz + .024), np.arctan2(X - mx, Z - mz + .024)
    fill((abs(r - .03) < .0007) & (abs(a) < .8), ink)
    fill((abs(r - .0325) < .0025) & (abs(a) < .8) & (np.mod(a + .8, .2) < .045), ink)
    fill((abs(r - .0315) < .0017) & (a > .4) & (a < .8), (.45, .04, .02))
    fill((abs(a + .25) < .0009 / np.maximum(r, .004)) & (r < .036) & (Z > mz - .019), ink)
    text('SIGNAL', mx, mz - .012, .006, ink)

    dx, dz = DIAL                                                               # frequency window
    fill((abs(X - dx) < .047) & (abs(Z - dz) < .016), (.012, .012, .012))
    fill((abs(X - dx) < .044) & (abs(Z - dz + .006) < .005) & (np.mod(X - dx, .0044) < .0009), (.75, .72, .55))
    for i, n in enumerate((36, 40, 44, 48)):
        text(str(n), dx - .033 + .022 * i, dz + .007, .009, (.8, .76, .55))
    fill((abs(X - dx - .006) < .0008) & (abs(Z - dz) < .015), (.6, .05, .02))

    tx, tz = TUNE
    r, a = np.hypot(X - tx, Z - tz), np.arctan2(X - tx, Z - tz)
    fill((abs(r - .041) < .0025) & (abs(a) < 2.3) & (np.mod(a, .255) < .03), (.72, .7, .6))
    text('TUNING MHZ', tx, tz + .0525, .009)
    text('VOLUME', SMALL[0][0], SMALL[0][1] + .029, .009)
    text('NOISE', SMALL[1][0], SMALL[1][1] + .028, .009)
    text('POWER', SMALL[2][0], .03, .009)
    text('LAMP', SMALL[3][0], .03, .009)
    text('AUDIO', PLUG[0], PLUG[1] + .029, .009)
    text('R-105M', SPK[0], .158 - .004, .0095, (.75, .72, .55))
    fill((abs(X - SPK[0]) < .046) & (abs(Z - SPK[1]) < .046), (.008, .008, .008))  # behind the grille
    return img


DECALS = decals()


@k.material
def panel():
    base, rough, metal, height = painted('#4c534a', seed=11, chips=.3, dirt=.55, dust=.25, foot=.05, rust=.3)
    uv = k.vec((k.P.x + W / 2) / W, k.P.z / H)
    ink = k.image(DECALS, uv, tiled=False, linear=True)
    on = k.smoothstep(.002, .02, ink.x + ink.y + ink.z) * k.smoothstep(.003, .001, k.abs(k.P.y - FY))
    worn = 1 - .45 * k.smoothstep(.58, .68, k.fbm(k.P * 60, detail=4, rough=.7, seed=9))
    base = k.mix(base, ink, on * worn)
    return k.Mat(base=base, rough=k.mix(rough, .38, on), metal=metal * (1 - on), height=height + .00015 * on)


@k.material
def bakelite():
    n = k.fbm(k.P * 90, detail=3)
    edge = k.smoothstep(.6, .8, k.curvature(.005) + (n - .5) * .4)
    dust = k.smoothstep(.15, .6, 1 - k.ao(.015))
    base = k.mix(k.mix(k.hex('#121211'), k.hex('#4a4740'), edge * .7), k.hex('#4e4330'), dust * .5)
    return k.Mat(base=base, rough=.34 + .2 * n + .3 * dust - .1 * edge, height=.00006 * n)


def box(size, at, bevel=.003, seg=2):
    return k.bevel(k.box(size), bevel, seg).at(at).smooth_shaded(60, weight='side')


def rod(r, length, at, sides=20, bevel=.002, rot=(90, 0, 0), r2=None):
    m = k.cyl(r, length, sides=sides, r2=r2)
    if bevel:
        m = k.bevel(m, bevel, 1, angle=45)
    return m.at(at, rot).smooth_shaded(50)


def knob(x, z, r, h, sides):
    """Skirt, fluted grip and a white index line."""
    grip = k.circle(r, sides)
    grip = grip * np.where(np.arange(sides) % 2, .86, 1.0)[:, None]
    grip = k.bevel(k.prism(grip, h), .0015, 1, angle=50).at((x, FY - .006 - h / 2, z), (90, 0, 0)).smooth_shaded(35)
    return [rod(r * 1.22, .006, (x, FY - .003, z), sides=20, bevel=.0012), grip]


def bezier(p, t):
    p = np.array(p, float)
    u = 1 - t
    return (u ** 3)[:, None] * p[0] + (3 * u * u * t)[:, None] * p[1] + (3 * u * t * t)[:, None] * p[2] + (t ** 3)[:, None] * p[3]


def coil(ctrl, turns=27, per=8, r=.0095, lead=.09):
    """A sprung cord: a helix around a curve, straight at both ends."""
    n = turns * per
    t = np.linspace(lead, 1 - lead, n)
    c, ahead = bezier(ctrl, t), bezier(ctrl, t + 1e-4)
    d = ahead - c
    d /= np.linalg.norm(d, axis=1)[:, None]
    a = np.cross(d, (.0, .0, 1.0))
    a /= np.linalg.norm(a, axis=1)[:, None]
    b = np.cross(d, a)
    ang = 2 * np.pi * turns * np.linspace(0, 1, n)
    grow = np.minimum(1, np.minimum(np.arange(n), np.arange(n)[::-1]) / per)
    pts = c + (np.cos(ang)[:, None] * a + np.sin(ang)[:, None] * b) * (r * grow)[:, None]
    head, tail = bezier(ctrl, np.linspace(0, lead, 4))[:-1], bezier(ctrl, np.linspace(1 - lead, 1, 4))[1:]
    return np.vstack([head, pts, tail])


@k.asset('radio', cls='prop')
def radio():
    case = [box((W, D, H - .008), (0, FY + D / 2, H / 2 + .004), .012, 3)]
    for z in (.014, H - .014):                                                   # frame around the panel
        case.append(box((W, .03, .024), (0, FY - .012, z), .006))
    for x in (-W / 2 + .012, W / 2 - .012):
        case.append(box((.024, .03, H - .048), (x, FY - .012, H / 2), .005))
    for x in (-.11, 0, .11):                                                     # ribs on top and back
        case.append(box((.022, D - .03, .008), (x, FY + D / 2 + .004, H + .002), .0028, 1))
        case.append(box((.022, .008, H - .06), (x, FY + D + .002, H / 2), .0028, 1))
    hard = []
    for x in (-W / 2 - .003, W / 2 + .003):                                      # draw latches
        hard += [box((.01, .03, .05), (x, -.025, .15), .002, 1), box((.014, .018, .016), (x, -.025, .118), .002, 1)]
    for x in (-.163, .163):
        for z in (.012, H - .012):
            hard.append(rod(.0055, .006, (x, FY - .029, z), sides=8, bevel=.001))
    mx, mz = METER
    dx, dz = DIAL
    for (cx, cz, bw, bh) in ((mx, mz, .074, .05), (dx, dz, .104, .042)):          # bezels
        hard += [box((bw, .009, .006), (cx, FY - .004, cz + s * (bh / 2 - .003)), .0015, 1) for s in (-1, 1)]
        hard += [box((.006, .009, bh - .012), (cx + s * (bw / 2 - .003), FY - .004, cz), .0015, 1) for s in (-1, 1)]
    sx, sz = SPK
    hard += [box((.094, .008, .0065), (sx, FY - .004, sz - .039 + i * .013), .002, 1) for i in range(7)]
    hard += [box((.007, .012, .096), (sx + s * .048, FY - .005, sz), .002, 1) for s in (-1, 1)]

    knobs = knob(*TUNE, .03, .024, 32)
    for i, (x, z) in enumerate(SMALL[:2]):
        knobs += knob(x, z, .0155, .018, 20)
    px, pz = PLUG
    hard.append(rod(.02, .012, (px, FY - .006, pz), sides=12))
    knobs.append(rod(.0145, .028, (px, FY - .022, pz), sides=14))
    for x, z in SMALL[2:]:                                                       # toggles
        hard.append(rod(.0085, .006, (x, FY - .003, z), sides=8, bevel=.001))
        hard.append(rod(.0033, .026, (x, FY - .015, z + .006), sides=8, bevel=.0008, rot=(65, 0, 0), r2=.0045))

    # carrying handle
    hy = FY + D / 2
    handle = k.tube([(-.085, hy, H), (-.082, hy, H + .034), (-.068, hy, H + .045), (.068, hy, H + .045),
                     (.082, hy, H + .034), (.085, hy, H)], .0065, sides=8).smooth_shaded(60)
    grip = rod(.0115, .11, (0, hy, H + .045), sides=12, bevel=.003, rot=(0, 90, 0))
    hard += [rod(.013, .009, (s * .085, hy, H + .004), sides=10) for s in (-1, 1)]

    # antenna: socket, spring, whip
    ax, ay = -.142, FY + D - .028
    hard += [rod(.018, .022, (ax, ay, H + .011), sides=14, rot=(0, 0, 0)),
             rod(.011, .016, (ax, ay, H + .03), sides=12, rot=(0, 0, 0))]
    t = np.linspace(0, 1, 7 * 8)
    spring = np.c_[ax + .0085 * np.cos(t * 7 * 2 * np.pi), ay + .0085 * np.sin(t * 7 * 2 * np.pi), H + .037 + t * .045]
    spring = k.tube(spring, .0022, sides=5).smooth_shaded(80)
    whip = k.tube([(ax, ay, H + .037), (ax, ay, H + .13), (ax - .004, ay + .004, H + .3), (ax - .016, ay + .016, H + .47)],
                  [.005, .0042, .0028, .0016], sides=7).smooth_shaded(60)
    tip = k.ico(.0045, 1).at((ax - .016, ay + .016, H + .472)).smooth_shaded(80)

    # handset on a hook on the right side
    X, Y = W / 2 + .036, -.02
    body = k.tube([(X, Y, .08), (X + .016, Y, .105), (X + .02, Y, .15), (X + .016, Y, .195), (X, Y, .218)],
                  [.02, .017, .0155, .017, .02], sides=10, flat=.8).smooth_shaded(60)
    cups = [rod(.031, .028, (X, Y, z), sides=18, bevel=.004, rot=(0, 90, 0)) for z in (.075, .222)]
    caps = [rod(.022, .008, (X + .017, Y, z), sides=18, bevel=.002, rot=(0, 90, 0)) for z in (.075, .222)]
    ptt = box((.012, .012, .036), (X + .016, Y - .017, .155), .003, 1)
    gland = rod(.0075, .022, (X, Y, .042), sides=10, bevel=.001, rot=(0, 0, 0))
    hook = [box((.026, .03, .007), (W / 2 + .012, Y, .192), .0015, 1), box((.006, .03, .022), (W / 2 + .025, Y, .201), .0015, 1)]
    hard += hook

    cord = coil([(px, FY - .036, pz), (px - .01, FY - .15, .0), (X + .085, FY - .09, -.004), (X, Y, .033)])
    # one tube would unwrap to a 1.6 m strip and shrink every other chart of the atlas
    cord = k.join([k.tube(cord[i:i + 29], .0028, sides=5, caps=False) for i in range(0, len(cord) - 1, 28)]).smooth_shaded(80)

    olive = paint(col='#47502a', chips=.45, dirt=.55, dust=.4, foot=.05, rust=.4)
    black = bakelite()
    front = k.join(case)
    tri = front.v[np.where(front.f >= 0, front.f, front.f[:, :1])]                # faces that lie on the panel plane
    on_panel = np.all(np.abs(tri[..., 1] - FY) < 1e-4, axis=1)
    front.mat = np.where(on_panel, 1, 0)
    fixed = dict(low='same')
    return {'case': k.Part(front, mat=[olive, panel()], uv='new', weight=4, **fixed),
            'hardware': k.Part(k.join(hard + [handle]), mat=steel(col='#383a2c', rust=.3), uv='new', **fixed),
            'knobs': k.Part(k.join(knobs + [grip, ptt, gland]), mat=black, uv='new', **fixed),
            'index': k.Part(k.join([k.box((.0022, .001, r * .75)).at((x, FY - .006 - h - .0006, z + r * .4))
                                    for (x, z), r, h in ((TUNE, .03, .024), (SMALL[0], .0155, .018), (SMALL[1], .0155, .018))]),
                            mat=paint(col='#cfc8a8', chips=.1, dirt=.2), **fixed),
            'handset': k.Part(k.join([body] + cups + caps), mat=black, uv='new', weight=2, **fixed),
            'antenna': k.Part(k.join([spring, whip, tip]), mat=steel(col='#45443e', rust=.25), weight=3, **fixed),
            'cord': k.Part(cord, mat=rubber(), weight=2.5, **fixed)}
