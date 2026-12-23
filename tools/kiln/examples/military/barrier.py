"""Damaged concrete road barrier. One script, three variants: seed, damage, a broken end, warning paint."""
import kiln as k
import numpy as np

H = .81


def whole(length):
    """Signed distance of the barrier as cast; the material reads it to know where concrete broke away."""
    y, x, z = k.abs(k.P.y), k.P.x, k.P.z
    foot = k.both(k.both(y - .305, .822 * (y - .305) + .571 * (z - .075), .012), k.both(-z, z - .262), .006)
    wall = k.both(.99 * (y - .18) + .1427 * (z - .255), k.both(.2 - z, z - H, .006), .02)
    d = k.both(k.union(foot, wall, .02), k.abs(x) - length / 2, .012)
    for sx in (-.55, .55):                                                       # forklift and drain slots
        d = k.cut(d, k.sd_box(k.P - (sx * length / 2, 0, 0), (.14, .5, .055), .025), .008)
    return d


@k.material
def concrete(length=2.0, seed=0, stripe=True):
    p = k.P
    n1 = k.fbm(p * 3, detail=5, rough=.62, warp=.5, seed=seed)
    n2 = k.fbm(p * 14, detail=4, rough=.65, seed=seed + 1)
    n3 = k.fbm(p * 70, detail=2, seed=seed + 2)
    depth = -whole(length) + (n3 - .5) * .006
    broken = k.smoothstep(.004, .012, depth)

    base = k.mix(k.hex('#726f67'), k.hex('#9d998e'), k.smoothstep(.3, .7, n1))
    base = k.mix(base, k.hex('#7d776a'), k.smoothstep(.45, .7, n2) * .5)
    pit = k.smoothstep(.3, .14, k.cells(p * 90, 'f1', seed=seed)) * k.smoothstep(.45, .6, n2)
    base = k.mix(base, k.hex('#4b473f'), pit * .8)
    height = .0016 * (n2 - .5) + .0006 * n3 - .0022 * pit

    warp = k.vec(k.noise(p * 9, seed + 3), k.noise(p * 9, seed + 4), k.noise(p * 9, seed + 5)) * .05
    crack = k.smoothstep(.016, .003, k.cells((p + warp) * 2.6, 'edge', seed=seed + 1)) \
        * k.smoothstep(.45, .62, k.fbm(p * 2.2, detail=2, seed=seed + 6))

    paint = 0
    if stripe:                                                                   # black and yellow chevrons at both ends
        end = k.smoothstep(length / 2 - .34, length / 2 - .335, k.abs(p.x))
        band = k.smoothstep(.40, .405, p.z) * k.smoothstep(.70, .695, p.z)
        flake = k.smoothstep(.58, .52, k.fbm(p * 22, detail=5, rough=.7, seed=seed + 7) + (n3 - .5) * .2)
        paint = end * band * flake * (1 - broken)
        tri = k.smoothstep(.47, .53, k.wave((p.x * k.sign(p.x) + p.z) * 7, 'saw'))
        colour = k.mix(k.hex('#c9971f'), k.hex('#1d1c1a'), tri)
        base = k.mix(base, k.mix(colour * .7, colour, n1), paint)
        height = height + .0005 * paint

    stone = k.cells(p * 55, 'id', seed=seed + 2)
    core = k.mix(k.hex('#6f6a60'), k.hex('#c2bcae'), stone)
    core = k.mix(core, k.hex('#8a6a4c'), k.smoothstep(.82, .86, stone))
    core = k.mix(k.hex('#908b80'), core, k.smoothstep(.02, .14, k.cells(p * 55, 'edge', seed=seed + 2)))
    base = k.mix(base, core, broken)
    height = height + broken * (.005 * k.cells(p * 55, 'edge', seed=seed + 2) + .003 * (n3 - .5))

    base = k.mix(base, k.hex('#35312a'), crack * (1 - broken) * .9)
    height = height - .003 * crack * (1 - broken)
    edge = k.smoothstep(.56, .72, k.curvature(.015) + (n3 - .5) * .3)
    base = k.mix(base, k.hex('#b9b4a7'), edge * .55 * (1 - paint * .5))

    streak = k.smoothstep(.5, .75, k.fbm(p * (17, 17, 1.6), detail=4, seed=seed + 8)) * k.smoothstep(.1, H, p.z)
    base = k.mix(base, k.hex('#565046'), streak * .5)
    hollow = k.smoothstep(.1, .55, 1 - k.ao(.07) + (n2 - .5) * .35)
    base = k.mix(base, k.hex('#453d2e'), hollow * .7)
    mud = k.smoothstep(.42, .62, (1 - k.height(0, .2)) * .6 + (n2 - .5) * .8 + (n3 - .5) * .3 + .2) * (1 - k.height(.12, .3))
    base = k.mix(base, k.mix(k.hex('#5b4a32'), k.hex('#8d7a58'), n3), mud * (.55 + .4 * n2))
    moss = k.smoothstep(.56, .68, n1 + (n3 - .5) * .35) * (1 - k.height(.05, .35)) * (1 - mud * .5)
    base = k.mix(base, k.hex('#4d5327'), moss * .6)
    return k.Mat(base=base, rough=.86 - .14 * paint + .05 * mud, height=height)


@k.material
def rebar(seed=0):
    n = k.fbm(k.P * 60, detail=3, seed=seed)
    return k.Mat(base=k.mix(k.hex('#40251a'), k.hex('#8d5330'), n), rough=.7, metal=.35 * (1 - n))


def chunk(c, r, seed):
    """A bite out of the concrete: a lumpy ball with flat fracture faces."""
    q = k.P - c
    cell = k.cells(k.P * (.55 / r), 'f1', seed=seed)
    return k.sd_sphere(q, r) + (cell - .5) * r * .75 + k.noise(k.P * 38, seed) * .008


@k.asset('barrier', cls='prop', variants={'b': {'seed': 7, 'damage': 7, 'broken': 1, 'stripe': False},
                                          'c': {'seed': 23, 'damage': 11, 'broken': -1, 'length': 1.8}})
def barrier(seed=1, damage=5, broken=0, stripe=True, length=2.0):
    rng = np.random.default_rng(seed)
    d = whole(length)
    rods = []
    for i in range(damage):                                                      # bites sit on the edges
        x = rng.uniform(-.47, .47) * length
        side = rng.choice((-1, 1))
        y, z = ((.1, H), (.1, H), (.305, .06))[rng.integers(3)]
        big = i == 0
        r = .17 if big else rng.uniform(.035, .09)
        if big:
            y, z = .11, H - .03
        d = k.cut(d, chunk((float(x), float(y * side), float(z)), float(r), seed + i), .004)
        if big:
            for ry, rz in ((.045, H - .075), (-.005, H - .12)):
                rods.append(k.tube([(x - .24, ry * side, rz), (x - .05, (ry + .012) * side, rz + .012),
                                    (x + .06, (ry + .006) * side, rz - .006), (x + .24, ry * side, rz)], .008, sides=6))
    if broken:
        e = broken * length / 2
        face = broken * (k.P.x - e) + .2 + .16 * (k.P.z / H - .5) - .1 * k.abs(k.P.y)
        face = face + (k.cells(k.P * 7, 'f1', seed=seed) - .5) * .11 + k.noise(k.P * 30, seed) * .012
        d = k.cut(d, -face, .004)
        for y, z, up in ((.05, .6, .04), (-.05, .42, -.02), (.02, .2, .01)):
            x0 = e - broken * .36
            rods.append(k.tube([(x0, y, z), (x0 + broken * .24, y, z), (x0 + broken * .34, y * 1.3, z + up),
                                (x0 + broken * .39, y * 1.8, z + up * 3)], .009, sides=6))
    for sx in (-1, 1):                                                           # lifting and coupling loops
        if sx == broken:
            continue
        e = sx * (length / 2 - .03)
        rods.append(k.tube([(e, -.035, .56), (e + sx * .085, -.03, .56), (e + sx * .1, 0, .56),
                            (e + sx * .085, .03, .56), (e, .035, .56)], .011, sides=6))
    body = k.solid(d, ((-length / 2 - .03, -.33, -.02), (length / 2 + .03, .33, H + .03)), .0055)
    body = k.split(body)[0]                                                      # no floating crumbs
    return {'concrete': k.Part(body, mat=concrete(length=length, seed=seed, stripe=stripe)),
            'rebar': k.Part(k.join(rods).smooth_shaded(60), mat=rebar(), low='same', density=.8, weight=4)}
