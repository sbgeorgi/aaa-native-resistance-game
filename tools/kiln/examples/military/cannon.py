"""Tracked self-propelled gun. Rig: turret_yaw (traverse), gun_pitch (elevation), recoil. Front = -y."""
import kiln as k
import numpy as np
from mats import painted, paint, steel, rubber

PIVOT_T, PIVOT_G = (0, .55, 1.56), (0, -.52, 1.99)
rig = k.Rig({'root': ((0, 0, 0), (0, 0, .4)),
             'turret_yaw': (PIVOT_T, (0, .55, 2.1), 'root'),
             'gun_pitch': (PIVOT_G, (0, -1.4, 1.99), 'turret_yaw'),
             'recoil': ((0, -1.5, 1.99), (0, -2.4, 1.99), 'gun_pitch')})

# rig angles: yaw + swings the muzzle towards +x, pitch + drops it
rig.clip('traverse', 6, lambda u: {'turret_yaw': (90 * np.sin(2 * np.pi * u), 0, 0)})
rig.clip('elevate', 4, lambda u: {'gun_pitch': (0, -12.5 * (1 - np.cos(2 * np.pi * u)) + 5 * np.sin(np.pi * u) ** 8, 0)})


def kick(u):
    return u / .07 if u < .07 else (1 - (u - .07) / .93) ** 2


rig.clip('fire', 1.4, lambda u: {'recoil': {'at': (0, .5 * kick(u), 0)}, 'gun_pitch': (0, -1.2 * kick(u), 0)}, loop=False)


@k.material
def armour(col='#47502a'):
    """Vehicle paint: the field paint at a coarser grain, plus what a 6 m hull needs to read: broad fading, worn edges, runs."""
    base, rough, metal, height = painted(col, seed=2, chips=.3, dirt=.55, dust=.2, foot=.7, rust=.5, scale=.45)
    p = k.P
    base = base * k.mix(.8, 1.18, k.smoothstep(.35, .65, k.fbm(p * 1.3, detail=3, seed=21)))
    near = k.smoothstep(.55, .75, k.curvature(.048))                              # towards 1 on edges
    bare = near * k.smoothstep(.5, .62, k.fbm(p * 11, detail=4, rough=.7, seed=22))
    base = k.mix(base, k.hex('#9a9a70'), near * .35)
    base = k.mix(base, k.mix(k.hex('#2e2b27'), k.hex('#7a4422'), k.smoothstep(.45, .6, k.fbm(p * 5, seed=23))), bare)
    run = k.smoothstep(.6, .75, k.fbm(p * (11, 11, .9), detail=4, seed=24)) * k.smoothstep(.6, .2, k.abs(k.N.z))
    base = k.mix(base, k.hex('#4a2f1a'), run * .55)
    return k.Mat(base=base, rough=k.mix(rough, .38, bare), metal=k.maximum(metal, bare * .7), height=height - .0006 * bare)


def box(size, at, bevel=.02, rot=None, seg=1):
    m = k.box(size)
    if bevel:
        m = k.bevel(m, bevel, seg)
    return m.at(at, rot or (0, 0, 0)).smooth_shaded(50, weight='side')


def cyl(r, length, at, sides=12, axis='z', bevel=0, r2=None):
    m = k.cyl(r, length, sides=sides, r2=r2)
    if bevel:
        m = k.bevel(m, bevel, 1, angle=45)
    rot = {'z': (0, 0, 0), 'x': (0, 90, 0), 'y': (90, 0, 0)}[axis]
    return m.at(at, rot).smooth_shaded(45)


def side_prism(profile, width, x=0, bevel=.025):
    """A (y, z) side outline pulled across x."""
    m = k.prism(profile, width)
    m = k.mesh(m.v[:, [2, 0, 1]] + (x, 0, 0), m.f)
    return k.bevel(m, bevel, 1).smooth_shaded(50, weight='side')


def resample(points, pitch):
    p = np.array(points + points[:1], float)
    s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]
    n = int(round(s[-1] / pitch))
    t = np.arange(n) * s[-1] / n
    at = lambda t: np.c_[np.interp(t % s[-1], s, p[:, 0]), np.interp(t % s[-1], s, p[:, 1])]
    d = at(t + .02) - at(t - .02)
    return at(t), np.degrees(np.arctan2(d[:, 1], d[:, 0])), s[-1] / n


def track_path():
    """The loop of the shoes' centre line in (y, z): ground run, up round the sprocket, back over the rollers, down round the idler."""
    def arc(c, r, a, b, n):
        t = np.radians(np.linspace(a, b, n))
        return [(c[0] + r * np.cos(v), c[1] + r * np.sin(v)) for v in t]
    return ([(-2.05, .03), (2.0, .03)] + arc((2.55, .68), .37, -62, 90, 9)
            + [(1.5, 1.0), (.5, .985), (-.5, 1.0), (-1.5, .985)] + arc((-2.62, .66), .35, 90, 242, 9))


def running_gear(side):
    x = side * 1.24
    at, ang, step = resample(track_path(), .165)
    shoes = []
    for (y, z), a in zip(at, ang):
        shoe = k.mesh(*SHOE)
        shoes.append(shoe.at((x, float(y), float(z)), (float(a), 0, 0)))
    tyres, discs = [], []
    wheels = [(y, .4, .33) for y in (-1.95, -1.17, -.39, .39, 1.17, 1.93)] + [(-2.62, .66, .29)]
    for y, z, r in wheels:
        tyre = k.lathe([(r - .075, -.09), (r, -.075), (r, .075), (r - .075, .09), (r - .075, -.09)], sides=14)
        dish = k.lathe([(r - .07, -.04), (r - .07, .05), (r - .11, .03), (.11, .035), (.085, .125), (0, .135)], sides=10)
        tyres.append(tyre.at((x, y, z), (0, 90 * side, 0)).smooth_shaded(40))
        discs.append(dish.at((x, y, z), (0, 90 * side, 0)).smooth_shaded(40))
    teeth = k.circle(.36, 20) * np.where(np.arange(20) % 2, .87, 1.0)[:, None]
    for dx in (-.1, .1):
        m = k.prism(teeth, .05)
        discs.append(k.mesh(m.v[:, [2, 0, 1]] + (x + dx, 2.55, .68), m.f).smooth_shaded(30))
    discs.append(cyl(.2, .3, (x, 2.55, .68), axis='x', bevel=.02))
    for y in (-1.2, .1, 1.35):
        discs.append(cyl(.085, .3, (x, y, .9), sides=10, axis='x'))
    return shoes, tyres, discs


def shoe_mesh():
    """One track shoe, 12 triangles: a box whose ground side is narrower, so the links read. Lies along +y."""
    m = k.box((.5, .15, .055))
    v = m.v.copy()
    v[v[:, 2] < 0, 1] *= .55
    return v, m.f


SHOE = shoe_mesh()


def antenna():
    pts = np.array([(-.85, 1.85, 2.44), (-.85, 1.9, 3.0), (-.85, 2.0, 3.55), (-.85, 2.15, 4.05)])
    return k.join([k.tube(pts[i:i + 2], [(.016, .012, .008)[i], (.012, .008, .004)[i]], sides=5) for i in range(3)])


@k.asset('cannon', cls='prop', kind='skinned', rig=rig)
def cannon(number='214'):
    olive = armour()
    iron = steel(col='#4a443a', rust=.55, dirt=.8, seed=3)
    tyre = rubber(dirt=.9)
    white = paint(col='#c9c6b4', chips=.55, dirt=.4, dust=.2, foot=.1, seed=9)

    hull = [side_prism([(-2.55, .5), (2.75, .5), (3.0, .9), (2.98, 1.4), (2.75, 1.56), (-2.1, 1.56), (-3.02, 1.14), (-3.0, .98)], 1.9, bevel=.04)]
    shoes, tyres, discs, fenders = [], [], [], []
    for s in (-1, 1):
        a, b, c = running_gear(s)
        shoes += a
        tyres += b
        discs += c
        x = s * 1.24
        fenders.append(box((.58, 5.5, .045), (x, -.02, 1.135), .012))
        fenders.append(box((.58, .5, .04), (x, -2.93, 1.04), .01, rot=(24, 0, 0)))
        fenders.append(box((.58, .35, .04), (x, 2.87, 1.07), .01, rot=(-22, 0, 0)))
        for y, n in ((-1.45, .8), (-.45, .8), (1.75, 1.3)):                       # stowage bins on the fenders
            fenders.append(box((.46, n, .3), (x + s * .02, y, 1.31), .03))
            fenders.append(box((.02, .07, .09), (x + s * .26, y, 1.38), 0))
        fenders.append(cyl(.075, .16, (s * .62, -2.52, 1.43), axis='y', bevel=.015))   # headlamps
        fenders.append(k.tube([(s * .75, -2.62, 1.32), (s * .75, -2.64, 1.55), (s * .49, -2.64, 1.55), (s * .49, -2.62, 1.32)], .016, sides=6))
        fenders.append(k.torus(.09, .025, sides=10, tube=6).at((s * .6, -3.05, .9), (0, 90, 0)))   # tow eyes
    fenders += [box((1.3, .9, .05), (0, 2.25, 1.585), .015),                       # engine deck, louvres, exhaust
                *[box((1.1, .09, .035), (0, 1.95 + i * .17, 1.625), .01, rot=(18, 0, 0)) for i in range(5)],
                cyl(.11, 1.1, (.55, 3.08, 1.15), sides=10, axis='x', bevel=.02),
                box((.56, .5, .06), (-.45, -1.6, 1.58), .02),                    # driver's hatch
                box((.2, .09, .09), (-.45, -1.92, 1.6), .015),
                cyl(.93, .07, (0, .55, 1.585), sides=24)]                         # turret ring

    def ring(z, w, f, r, c):
        return [(-w + c, f, z), (w - c, f, z), (w, f + c, z), (w, r - c, z), (w - c, r, z), (-w + c, r, z), (-w, r - c, z), (-w, f + c, z)]

    shell = k.loft([ring(1.6, 1.08, -.55, 2.15, .38), ring(1.78, 1.2, -.62, 2.25, .42), ring(2.42, .92, -.32, 2.05, .3)])
    turret = [k.bevel(shell, .035, 1).smooth_shaded(45, weight='side'),
              cyl(.32, .2, (.45, .9, 2.5), sides=16, bevel=.025), cyl(.25, .06, (.45, .9, 2.62), sides=16, bevel=.012),
              cyl(.27, .06, (-.42, .75, 2.44), sides=14, bevel=.012), box((.16, .1, .13), (-.42, .15, 2.48), .02),
              box((1.6, .45, .42), (0, 2.42, 1.98), .05),                         # bustle bin
              cyl(.055, .1, (-.85, 1.85, 2.42), sides=8)]
    for i in range(6):
        a = i / 6 * 2 * np.pi
        turret.append(box((.07, .045, .055), (.45 + .31 * np.cos(a), .9 + .31 * np.sin(a), 2.62), .008, rot=(0, 0, float(np.degrees(a)) + 90)))
    for s in (-1, 1):
        for i in range(3):
            turret.append(cyl(.05, .24, (s * (1.1 + .005 * i), -.02 + i * .14, 2.06 + .0 * i), sides=8, axis='y', bevel=.008)
                          .at((0, 0, 0)))
        turret.append(k.tube([(s * 1.1, .7, 2.05), (s * 1.12, .75, 2.2), (s * 1.04, 1.6, 2.2), (s * 1.02, 1.65, 2.05)], .014, sides=5))
    digits = k.text(number, size=.3, depth=.012, weight=.2)
    digits = k.delete(digits, k.N.z < .9)                                        # painted on: only the faces that show
    marks = [digits.at((s * 1.125, 1.25, 2.0), (90 - 24, 0, 90 * s)) for s in (-1, 1)]

    mantlet = [side_prism([(-.98, 1.86), (-.98, 2.12), (-.68, 2.3), (-.42, 2.3), (-.42, 1.7), (-.68, 1.7)], .92, bevel=.05),
               cyl(.2, .62, (0, -1.22, 1.99), sides=16, axis='y', bevel=.025),
               cyl(.05, .3, (.3, -1.05, 2.05), sides=8, axis='y')]
    barrel = [cyl(.105, 3.0, (0, -2.45, 1.99), sides=16, axis='y'),               # runs back into the sleeve: room to recoil
              cyl(.135, .5, (0, -2.75, 1.99), sides=16, axis='y', bevel=.025),    # fume extractor
              cyl(.15, .09, (0, -3.92, 1.99), sides=16, axis='y', bevel=.012),
              box((.34, .22, .2), (0, -4.08, 1.99), .03),                         # muzzle brake
              cyl(.15, .07, (0, -4.23, 1.99), sides=16, axis='y', bevel=.012),
              cyl(.072, .02, (0, -4.27, 1.99), sides=12, axis='y')]

    def part(meshes, mat, parent, **kw):
        return k.Part(k.join(meshes), mat=mat, parent=parent, low='same', uv='new', **kw)

    return {'hull': part(hull + fenders, olive, 'root', weight=2),
            'tracks': part(shoes, iron, 'root', density=.6),
            'tyres': part(tyres, tyre, 'root', density=.7),
            'wheels': part(discs, olive, 'root'),
            'turret': part(turret, olive, 'turret_yaw', weight=2),
            'numbers': part(marks, white, 'turret_yaw', density=.5),
            'aerial': part([antenna()], iron, 'turret_yaw', density=.3),
            'mantlet': part(mantlet, olive, 'gun_pitch', weight=2),
            'barrel': part(barrel, olive, 'recoil', weight=2)}
