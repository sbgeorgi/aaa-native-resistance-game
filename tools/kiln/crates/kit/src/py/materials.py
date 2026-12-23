# Material library: functions decorated with @k.material that return a k.Mat. Every public def is k.<name> and shows in `kiln docs`.
# Shared arguments: worn 0..1 = rubbed edges, dirt 0..1 = grime in crevices, scale = size of the pattern and of the wear (1 suits a prop of
# about half a metre, .2 something held in a hand, 4 a building), seed = another piece of the same stuff, local = pattern in the
# coordinates the shape was made in (m['loc'], m['piece'] of the shape library), so grain follows boards and tubes and every piece differs.
import numpy as np
import kiln as k


def _c(x): return k.hex(x) if isinstance(x, str) else x


def _m(a, b, t): return _c(a) + (_c(b) - _c(a)) * t  # stays numbers, as the stops of k.ramp must be


def _at(local, scale, seed=0, axis='x'):
    """(pattern position with the grain along x, number of the piece)"""
    if not scale > 0: raise ValueError(f'scale must be above 0, got {scale}')
    if axis not in ('x', 'y', 'z'): raise ValueError(f"axis must be 'x', 'y' or 'z', got {axis!r}")
    p = (k.attr('loc', 3) if local else k.P) / scale
    p = p if axis == 'x' else p.yzx if axis == 'y' else p.zxy
    return p + (seed * 3.17, seed * 5.31, seed * 1.73), k.attr('piece') if local else .5


def wrap_uv(radius=1, axis='z', every=0, ball=False, local=True):
    """(u, v) in metres that follows a cylinder or ball around axis, for on= of mat_brick, mat_planks, mat_cloth, mat_scales; u=0 in front (-y), the one seam at the back, gone when every= is the pattern's width (the circumference is rounded to a whole number of them); ball=True: v runs along the meridian; local: coordinates of the shape, not of the asset; flat ends of a cylinder turn into spokes, so give them their own material"""
    p = k.attr('loc', 3) if local else k.P
    x, y, z = (p.x, p.y, p.z) if axis == 'z' else (p.y, p.z, p.x) if axis == 'x' else (p.z, p.x, p.y)
    turn = 2 * np.pi * radius
    if every: turn = max(1, round(turn / every)) * every
    v = np.arctan2(z, np.sqrt(x * x + y * y)) * radius if ball else z
    return k.vec(np.arctan2(x, -y) * (turn / (2 * np.pi)), v)


def _plane(on, scale, seed=0):
    """(u, v) of flat patterns: across and up on walls, x and y on floors; or the vec2 field `on` in metres, such as k.UV"""
    if on is not None: return on.x / scale + seed * 3.17, on.y / scale + seed * 5.31
    p, n = k.P / scale, k.abs(k.N)
    top = n.z > .72
    return k.where(top, p.x, k.where(n.x > n.y, p.y, p.x)) + seed * 3.17, k.where(top, p.y, p.z) + seed * 5.31


def _ss(x, lo, hi, a=0, b=1): return a + (b - a) * k.smoothstep(lo, hi, x)


def _edges(width):
    """0 on flats .. 1 along convex edges: sharp ones by looking into the solid, rounded ones by curvature"""
    return k.maximum(_ss(k.ao(width, inside=True, local=True), .88, .45), _ss(k.curvature(width * 5), .55, .64))


def _finish(base, rough, metal, h, worn, dirt, edge, edge_rough, edge_metal=None, width=.009, scale=1, seed=0, grime='#2b2520', name=''):
    """what every surface gets: a slow drift of tone, rubbed edges broken up by noise, grime in crevices, a trace of light from above"""
    q = k.P / scale + (seed * 1.37 + .31, .17, .53)
    patch, mottle = k.fbm(q * 6.5, detail=4, rough=.6), k.fbm(q * 34, detail=3)
    base = base * (.88 + .24 * _ss(patch, .3, .7)) * k.mix(k.vec(1.03, 1, .96), k.vec(.97, 1, 1.04), _ss(k.fbm(q * 2.3, detail=2, seed=5), .3, .7))
    if worn:
        e = k.clip(_edges(width * scale) * _ss(mottle * .6 + patch * .4, .40, .56, .10, 1) * 1.5 * worn, 0, 1)
        base, rough = k.mix(base, edge, e * .85), k.mix(rough, edge_rough, e)
        h = h - .0006 * scale * e
        if edge_metal is not None: metal = k.mix(metal, edge_metal, e)
    if dirt:
        near = 1 - k.ao(.05 * scale)
        g = _ss(near + .35 * (patch - .5) + .25 * (mottle - .5), .12, .62) * min(dirt, 1)
        base, rough, metal = k.mix(base, base * (.35, .33, .32) + _c(grime) * .25, g), k.mix(rough, .92, g * .8), k.mix(metal, 0, g * .7)
    base = k.mix(base, k.minimum(base * 1.25, 1), _ss(k.N.z, .2, 1, 0, .35))
    return k.Mat(base=k.clip(base, 0, 1), rough=k.clip(rough, .03, 1), metal=k.clip(metal, 0, 1), height=h, name=name)


# ---------- wood ----------

def _wood(p, tone, light, dark):
    """(colour, roughness, height) of sawn wood, grain along x"""
    light, dark = _c(light), _c(dark)
    mid = _m(light, dark, .45)
    bend = k.fbm(p * (1.1, 4, 4), detail=2) - .5
    # knots: sparse cells, stretched along the grain, that push the rings aside
    c = k.cells(p * (1.3, 4.2, 4.2), 'f1')
    knot = _ss(c, .34, .02) * (k.cells(p * (1.3, 4.2, 4.2), 'id') > .72)
    y, z = p.y - k.round(p.y), p.z - k.round(p.z)
    ring = k.length(k.vec(y + .09 + .16 * (tone - .5), z + .16)) + .05 * bend + .022 * knot + .0035 * k.noise(p * (3, 30, 30))
    w = k.wave(ring * 62, 'saw')
    late = _ss(w, .35, .93) * _ss(w, 1, .95)
    streak = k.fbm(p * (1.6, 26, 26), detail=5, rough=.6, warp=.35)
    fibre = k.fbm(p * (7, 210, 210), detail=3)
    split = _ss(k.abs(k.noise(p * (1.1, 34, 34))), .07, .01) * _ss(k.fbm(p * (1.3, 7, 7), detail=2, seed=3), .52, .64)
    col = k.ramp(streak + .30 * (tone - .5), [(.28, dark), (.46, mid), (.66, light)])
    col = k.mix(col, dark, .55 * late)
    col = k.mix(col, dark * .7, .55 * _ss(fibre, .52, .7))
    col = k.mix(col, light * 1.12, .35 * _ss(k.fbm(p * (3, 95, 95), detail=3, seed=2), .56, .72))
    col = k.mix(col, dark * .45, k.maximum(.75 * _ss(c, .13, .03) * (knot > 0), .9 * split))
    return col, .62 + .22 * streak + .08 * late, .0011 * fibre + .0007 * streak - .0006 * late - .0028 * split


@k.material
def mat_wood(light='#a87c4c', dark='#5b3b22', axis='x', worn=.5, dirt=.5, scale=1, seed=0, local=False):
    """sawn wood with year rings, knots and splits; axis = direction of the grain ('z' for tubes with local=True)"""
    p, tone = _at(local, scale, seed, axis)
    c, r, h = _wood(p, tone, light, dark)
    return _finish(c, r, 0, h * scale, worn, dirt, k.minimum(_c(light) * 1.35, 1), .7, scale=scale, seed=seed)


@k.material
def mat_planks(width=.14, length=1.6, gap=.005, upright=False, light='#a07548', dark='#553721', worn=.5, dirt=.5, scale=1, seed=0, on=None):
    """wall or floor of boards on a flat surface: width, length and gap in metres; upright = they stand; on = other (u, v) field in metres"""
    u, v = _plane(on, 1, seed)
    if upright: u, v = v, u
    row = k.floor(v / width)
    shift = k.white(k.vec(row, 3, seed)) * length
    col = k.floor((u + shift) / length)
    n = k.white(k.vec(row, col, seed + 7))
    dv, du = width * (.5 - k.abs(v / width - row - .5)), length * (.5 - k.abs((u + shift) / length - col - .5))
    wob = .0016 * k.noise(k.vec(u * 9, v * 9, n * 9))
    d = k.minimum(dv, du) + wob
    p = k.vec(u / scale + 11 * n, (v - row * width - width / 2) / scale + k.floor(n * 90), .1 * n)
    c, r, h = _wood(p, n, light, dark)
    seam = _ss(d, gap * .9, gap * .3)
    rim = _ss(d, gap * 2.6, gap * .7) * (1 - seam) * _ss(k.fbm(k.vec(u * 22, v * 22, n), detail=3), .38, .6)
    # two nails at each end of a board
    nail = k.length(k.vec(du - .035, k.abs(v / width - row - .5) * width - width * .27))
    head = _ss(nail, .0055, .0045)
    c = k.mix(k.mix(k.mix(c, _c(light) * 1.2, rim * worn), _c('#120d0a'), seam * .92), _c('#3b3734'), head)
    h = h * scale - .006 * seam - .002 * rim + .0012 * head - .0012 * _ss(nail, .009, .006) * (1 - head)
    return _finish(c, k.mix(r, .95, seam), .5 * head, h + .0025 * (n - .5), worn * .6, dirt, k.minimum(_c(light) * 1.35, 1), .7, scale=scale, seed=seed)


@k.material
def mat_bark(light='#8d7a66', dark='#2f241c', axis='z', scale=1, seed=0, moss=0, local=False):
    """tree bark: plates between deep fissures that run along axis"""
    p, tone = _at(local, scale, seed, axis)
    q = p + (0, .022, 0) * k.noise(p * (6, 7, 7)) + .009 * k.noise(p * (16, 30, 30), seed=1)
    d = k.cells(q * (4.6, 24, 24), 'edge')
    n = k.cells(q * (4.6, 24, 24), 'id')
    plate = _ss(d + .10 * (k.fbm(q * (30, 70, 70), detail=2, seed=6) - .5), .01, .17)
    fine = k.fbm(q * (14, 90, 90), detail=4, rough=.6)
    crack = _ss(k.fbm(q * (9, 95, 95), detail=3, seed=4), .54, .66) * plate
    c = k.ramp(plate * (.62 + .3 * n) + .5 * (fine - .5) + .2 * (tone - .5), [(.05, _c(dark) * .8), (.38, _m(dark, light, .22)), (.62, _m(dark, light, .65)), (.95, _c(light))])
    c = k.mix(c, _c(dark) * .6, .6 * crack)
    h = scale * (.009 * plate + .0035 * plate * n + .0035 * fine - .002 * crack)
    m = _finish(c, .9, 0, h, .25, .5, _c(light) * 1.15, .9, scale=scale, seed=seed)
    return weather(m, worn=0, dirt=0, moss=min(moss * 1.25, 1), scale=scale, seed=seed) if moss else m


# ---------- metals ----------

def _metal(p, base, dark, crust, crust2, cover, rough, dents):
    """(colour, roughness, metalness, height): bare metal with a crust that starts in crevices"""
    a, b = k.fbm(p * 8, detail=5, rough=.62), k.fbm(p * 42, detail=4, rough=.65, seed=2)
    dent, rub = k.noise(p * 17, seed=3), k.fbm(p * (7, 7, 130), detail=2, seed=4)
    near = 1 - k.ao(.03)
    lo = .86 - cover * .46
    cr = _ss(a * .75 + b * .45 + near * .45 - .08, lo, lo + .10) if cover else 0
    c = k.mix(_c(base), _c(dark), _ss(b * .4 + a * .6, .36, .72) * .75)
    c = c * (1 + .16 * dent * dents)
    oxide = k.ramp(b * .6 + k.fbm(p * 130, detail=2, seed=6) * .5, [(.34, _c(crust) * .6), (.50, _c(crust)), (.66, _c(crust2))])
    r = rough + .16 * _ss(b, .4, .65) + .10 * (rub - .5)
    h = .0016 * dents * dent + .0002 * b + cr * (.0007 + .0012 * (b - .5) + .0006 * k.fbm(p * 130, detail=2, seed=6))
    return k.mix(c, oxide, cr), k.mix(r, .93, cr), 1 - cr * .97, h


@k.material
def mat_iron(colour='#716d6a', rust=.25, rough=.45, dents=1, worn=.6, dirt=.4, scale=1, seed=0, local=False):
    """hammered iron, dark in the hollows, bright on the edges; rust 0..1"""
    p, _ = _at(local, scale, seed)
    c, r, m, h = _metal(p, colour, _c(colour) * .62, '#8a4320', '#b8703a', rust, rough, dents)
    return _finish(c, r, m, h * scale, worn, dirt, _c('#b5b1ab'), rough * .75, 1, scale=scale, seed=seed)


@k.material
def mat_steel(colour='#b9bbbd', rough=.24, scratches=.5, worn=.4, dirt=.2, axis='x', scale=1, seed=0, local=False):
    """smooth steel, ground along axis, with fine scratches: blades, tools, machines"""
    p, _ = _at(local, scale, seed, axis)
    brush, spot = k.fbm(p * (4, 420, 420), detail=2), k.fbm(p * 7, detail=4)
    cut = _ss(k.abs(k.noise(p * (4, 60, 30) + k.noise(p * 3))), .025, .004) * _ss(k.fbm(p * 13, detail=2, seed=3), .5, .62) * scratches
    c = _c(colour) * (.92 + .10 * spot + .08 * brush)
    return _finish(k.mix(c, _c('#e6e6e4'), .4 * cut), rough + .14 * _ss(spot, .4, .75) + .10 * (brush - .5) + .15 * cut, 1, scale * (.00012 * brush - .0004 * cut), worn, dirt, _c('#e4e4e2'), rough * .8, 1, scale=scale, seed=seed)


@k.material
def mat_rust(colour='#79452a', light='#b27a48', dark='#38231b', scale=1, seed=0, local=False):
    """iron rusted through: scale, pits and streaks that run down"""
    p, _ = _at(local, scale, seed)
    a, b, f = k.fbm(p * 7, detail=5, rough=.62), k.fbm(p * 36, detail=4, rough=.62, seed=2), k.fbm(p * 150, detail=2, seed=3)
    run = k.fbm(k.P / scale * (26, 26, 2.2), detail=4, seed=4)
    pit = _ss(k.cells(p * 34, 'f1'), .30, .08) * _ss(a, .46, .6)
    flake = _ss(a * .7 + b * .3, .47, .52)
    c = k.ramp(a * .4 + b * .45 + run * .25 + .12 * (f - .5), [(.36, _c(dark)), (.52, _c(colour)), (.66, _m(colour, light, .6)), (.80, _c(light))])
    c = k.mix(k.mix(c, c * .62, flake), _c(dark) * .7, pit * .8)
    return _finish(c, .9 - .12 * flake, .12 * flake, scale * (.0016 * b + .0009 * f + .0012 * flake - .003 * pit), .35, .6, _c('#6d5a50'), .6, .5, scale=scale, seed=seed)


@k.material
def mat_bronze(colour='#b67c42', patina=.4, rough=.36, worn=.7, dirt=.4, dents=.5, scale=1, seed=0, local=False):
    """cast bronze or brass; patina 0..1 = green crust that spreads out of the crevices"""
    p, _ = _at(local, scale, seed)
    c, r, m, h = _metal(p, colour, _c(colour) * (.45, .38, .34), '#3c8a76', '#7fc4a8', patina, rough, dents)
    return _finish(c, r, m, h * scale, worn, dirt, k.minimum(_c(colour) * 1.5 + .04, 1), rough * .7, 1, scale=scale, seed=seed)


@k.material
def mat_gold(colour='#e6a43c', rough=.24, worn=.5, dirt=.6, dents=.4, scale=1, seed=0, local=False):
    """old gold with brown grime in the recesses"""
    p, _ = _at(local, scale, seed)
    c, r, m, h = _metal(p, colour, _c(colour) * (.72, .58, .42), '#6b451f', '#8a6231', .08, rough, dents)
    # a little diffuse keeps it golden where there is nothing bright to mirror
    return _finish(c, r, m * .78, h * scale, worn, dirt, k.minimum(_c(colour) * 1.25 + .05, 1), rough * .7, .82, scale=scale, seed=seed, grime='#3a2410')


@k.material
def mat_paint(colour='#3f6b78', under=None, chips=.4, rough=.45, dirt=.4, scale=1, seed=0):
    """paint that has flaked off along edges and in patches; under = the k.Mat below it (default rusty iron)"""
    under = under if under is not None else mat_iron(rust=.7, worn=0, dirt=0, scale=scale, seed=seed)
    p = k.P / scale + seed * 3.17
    a, b = k.fbm(p * 5, detail=5, rough=.62), k.fbm(p * 30, detail=4, rough=.6, seed=2)
    edge = _edges(.010 * scale)
    off = a * .55 + b * .45 + edge * .22
    lim = .76 - .30 * min(max(chips, 0), 1)
    gone, lip = _ss(off, lim, lim + .012), _ss(off, lim - .05, lim)
    c = _c(colour) * (.86 + .28 * k.fbm(p * 3, detail=3, seed=4))
    c = k.mix(c, k.minimum(c * 1.35 + .03, 1), lip * .6)
    c = k.mix(c, c * .7, _ss(k.fbm(p * (18, 18, 2), detail=3, seed=5), .55, .75) * dirt)
    h = scale * (.0009 * (1 - gone) + .0002 * k.fbm(p * 90, detail=2))
    low = under.height if under.height is not None else 0
    return _finish(k.mix(c, under.base, gone), k.mix(rough + .2 * (b - .5), under.rough, gone), under.metal * gone, h + low * gone, 0, dirt, (1, 1, 1), .5, scale=scale, seed=seed)


# ---------- mineral ----------

@k.material
def mat_stone(light='#a39c8e', dark='#5f5a52', pits=.5, cracks=.4, worn=.6, dirt=.6, scale=1, seed=0, local=False):
    """natural or cut stone with broad tones, pores and hairline cracks"""
    p, tone = _at(local, scale, seed)
    big, mid, fine = k.fbm(p * 3, detail=4), k.fbm(p * 15, detail=5, rough=.62, seed=1), k.fbm(p * 110, detail=3, seed=2)
    pore = _ss(k.cells(p * 46, 'f1'), .32, .08) * _ss(mid, .46, .62) * pits
    d = k.cells(p * 3.1 + .28 * k.noise(p * 5) + .11 * k.noise(p * 17, seed=2) + .03 * k.noise(p * 70, seed=4), 'edge')
    crack = _ss(d, .016, .002) * _ss(k.fbm(p * 2.3, detail=2, seed=5), .47, .6) * cracks
    v = big * .55 + mid * .45 + .25 * (tone - .5)
    c = k.ramp(v, [(.36, _c(dark)), (.5, _m(dark, light, .62)), (.63, _c(light))])
    c = k.mix(c, c * (1.10, 1, .86), _ss(k.fbm(p * (4, 4, 1.4), detail=4, seed=3), .5, .68, 0, .7))
    c = c * (1 + .5 * (fine - .5))
    c = k.mix(c, _c(dark) * .42, k.maximum(pore * .8, crack * .9))
    h = scale * (.0050 * mid + .0011 * fine + .004 * big - .0035 * pore - .005 * crack)
    return _finish(c, .82 + .12 * mid, 0, h, worn, dirt, k.minimum(_c(light) * 1.3, 1), .8, width=.014, scale=scale, seed=seed)


@k.material
def mat_brick(colour='#8f543f', mortar='#a39a8a', width=.22, height=.07, gap=.011, vary=.5, worn=.6, dirt=.5, seed=0, on=None):
    """brick or block wall: width, height and joint in metres (stone blocks: .5, .25, .015 and a grey colour); on = other (u, v) field in metres"""
    u, v = _plane(on, 1, seed)
    s = height / .07
    q = k.vec(u, v, k.P.z * 0)
    u, v = u + .0022 * s * k.noise(q * 21 / s), v + .0022 * s * k.noise(q * 21 / s, seed=1)
    row = k.floor(v / height)
    x = u / width + .5 * k.mod(row, 2) + .06 * (k.white(k.vec(row, 5, seed)) - .5)
    col = k.floor(x)
    n, n2 = k.white(k.vec(col, row, seed + 1)), k.white(k.vec(col, row, seed + 2))
    # distance to the joint, with round corners
    a, b = width * (.5 - k.abs(x - col - .5)), height * (.5 - k.abs(v / height - row - .5))
    r = .012 * s
    d = r - k.length(k.vec(k.maximum(r - a, 0), k.maximum(r - b, 0))) + k.minimum(k.maximum(a, r), k.maximum(b, r)) - r
    p = k.vec(u + 7 * n, v + 5 * n2, n) / s
    mid, fine, grit = k.fbm(p * 26, detail=4, rough=.6), k.fbm(p * 170, detail=2, seed=2), k.fbm(q * 230 / s, detail=2, seed=3)
    d = d - .006 * s * _ss(k.fbm(p * 34, detail=3, seed=6), .53, .72) * worn
    on_ = _ss(d, gap * .38, gap * .62)
    base = _c(colour)
    c = base * (1 + vary * 1.1 * (n - .5)) * k.mix(k.vec(1, 1, 1), k.vec(.82, .92, 1.12), n2 * vary)
    c = k.mix(c, base * .38, _ss(n2, .86, .9) * vary)
    c = c * (.72 + .56 * mid) * (.86 + .28 * fine)
    c = k.mix(c, k.minimum(base * 1.5 + .05, 1), _ss(d, gap * 1.5, gap * .6) * worn * .5)
    m = _c(mortar) * (.70 + .5 * grit) * (.85 + .3 * k.fbm(q * 9, detail=3))
    m = k.mix(m * .55, m, _ss(d, gap * .5, -gap * .1, .25, 1))
    h = s * (on_ * (.0052 + .0025 * (n - .5) + .0022 * mid + .0006 * fine) + (1 - on_) * .0012 * grit)
    return _finish(k.mix(m, c, on_), .88 + .08 * grit, 0, h, worn * .5, dirt, k.minimum(base * 1.6 + .06, 1), .85, scale=s, seed=seed)


@k.material
def mat_plaster(colour='#d8cdb8', under='#8b7b69', damage=.3, dirt=.5, scale=1, seed=0):
    """trowelled plaster or adobe with stains and hairline cracks; damage 0..1 = fallen patches that show `under`"""
    p = k.P / scale + seed * 3.17
    big, mid, fine = k.fbm(p * 1.7, detail=4), k.fbm(p * 9, detail=4, seed=1), k.fbm(p * 120, detail=3, seed=2)
    trowel = k.fbm(p * (5, 5, 11) + .6 * k.noise(p * 3), detail=2, seed=3)
    d = k.cells(p * 2.3 + .22 * k.noise(p * 6) + .05 * k.noise(p * 40, seed=8), 'edge')
    crack = _ss(d, .007, .001) * _ss(big, .44, .58)
    off = k.fbm(p * 3.2, detail=6, rough=.58, seed=6) + .10 * _edges(.012 * scale)
    lim = .72 - .28 * min(max(damage, 0), 1)
    gone, lip = _ss(off, lim, lim + .008), _ss(off, lim - .05, lim)
    c = _c(colour) * (.84 + .32 * mid) * (.93 + .14 * fine)
    c = k.mix(c, c * (.80, .72, .60), _ss(k.fbm(p * (6, 6, 1.2), detail=4, seed=4), .5, .72, 0, .6))
    c = k.mix(k.mix(c, k.minimum(c * 1.2, 1), lip * .5), _c(under) * .3, crack * .75)
    u = _c(under) * (.6 + .8 * k.fbm(p * 45, detail=4, rough=.65, seed=7))
    h = scale * ((1 - gone) * (.006 + .0022 * trowel + .0004 * fine - .0015 * crack) + gone * .0035 * k.fbm(p * 45, detail=4, rough=.65, seed=7))
    return _finish(k.mix(c, u, gone), .9, 0, h, 0, dirt, (1, 1, 1), .9, scale=scale, seed=seed)


@k.material
def mat_glass(tint='#cfe6dc', opacity=.04, rough=.03):
    """clear glass: light passes through, tinted; opacity 0..1 = how much it looks like solid paint instead (frosted: raise rough)"""
    ext = {'KHR_materials_transmission': {'transmissionFactor': 1 - min(max(float(opacity), 0), 1)}, 'KHR_materials_ior': {'ior': 1.5}}
    return k.Mat(base=_c(tint), rough=rough, sided=True, to='constant', ext=ext)


# ---------- woven, animal, grown ----------

@k.material
def mat_cloth(colour='#8a4a3c', thread=.003, second=None, worn=.4, dirt=.4, scale=1, seed=0, on=None):
    """woven cloth, thread in metres; second = colour of the threads that cross; for sails, sacks, banners, clothes"""
    if not thread > 0: raise ValueError(f'thread must be above 0, got {thread}')
    u, v = _plane(on, 1, seed)
    p = k.P / scale + seed * 3.17
    w = .35 * thread
    a, b = (u + w * k.noise(p * 40)) / thread, (v + w * k.noise(p * 40, seed=1)) / thread
    over = k.mod(k.floor(a) + k.floor(b), 2)
    fa, fb = k.abs(k.sin(a * np.pi)), k.abs(k.sin(b * np.pi))
    # each thread bulges where it lies on top
    warp, weft = fa * (.45 + .55 * fb), fb * (.45 + .55 * fa)
    h = k.where(over > .5, k.maximum(warp, .55 * weft), k.maximum(weft, .55 * warp))
    slub = k.white(k.vec(k.floor(a), 1, seed)) * over + k.white(k.vec(k.floor(b), 2, seed)) * (1 - over)
    c = _c(colour) if second is None else k.mix(_c(colour), _c(second), over)
    fade, stain = k.fbm(p * 3.4, detail=4), k.fbm(p * 11, detail=4, seed=2)
    c = c * (.62 + .5 * h) * (.88 + .24 * slub)
    c = k.mix(c, k.minimum(c * 1.25 + .035, 1), _ss(fade, .45, .7) * .6)
    c = k.mix(c, c * (.62, .56, .50), _ss(stain, .54, .74) * dirt)
    return _finish(c, .92, 0, thread * .28 * h + .0012 * scale * fade, worn, dirt * .7, k.minimum(_c(colour) * 1.5 + .06, 1), .95, width=.006, scale=scale, seed=seed)


@k.material
def mat_leather(colour='#6e4327', worn=.6, dirt=.5, scale=1, seed=0, local=False):
    """tanned leather: pebbled grain, creases, pale rubbed edges"""
    p, _ = _at(local, scale, seed)
    q = p + .004 * k.noise(p * 60)
    d, n = k.cells(q * 150, 'edge'), k.cells(q * 150, 'id')
    grain = _ss(d, .0, .32)
    fold = k.ridged(p * 11 + .5 * k.noise(p * 8), detail=3, rough=.5)
    crease = _ss(fold, .80, .98)
    tone = k.fbm(p * 5, detail=4)
    c = _c(colour) * (.70 + .5 * tone) * (.80 + .26 * grain)
    c = k.mix(c, _c(colour) * .35, crease * .35)
    r = .56 + .22 * tone - .10 * grain + .12 * crease
    return _finish(c, r, 0, scale * (.00055 * grain + .0002 * n - .0011 * crease + .001 * tone), worn, dirt, k.minimum(_c(colour) * 1.7 + .05, 1), .62, width=.008, scale=scale, seed=seed)


@k.material
def mat_rope(light='#c2a06a', dark='#6d4f2c', dirt=.6, scale=1, seed=0, local=True):
    """hemp or straw fibre along k.rope and k.tube (it reads the coordinates of the shape; local=False: along z)"""
    p, tone = _at(local, scale, seed, 'z')
    a, b = k.fbm(p * (22, 420, 420), detail=3), k.fbm(p * 9, detail=3, seed=1)
    lay = k.wave(p.x * 160 + p.y * 330 + .3 * k.noise(p * 90))
    c = k.ramp(a * .75 + b * .25 + .15 * (tone - .5), [(.33, _c(dark)), (.48, _m(dark, light, .6)), (.64, _c(light))])
    c = c * (.80 + .28 * lay)
    return _finish(c, .92, 0, scale * (.0007 * a + .0006 * lay), .25, dirt, k.minimum(_c(light) * 1.25, 1), .95, width=.004, scale=scale, seed=seed)


@k.material
def mat_coral(colour='#d8593f', tip='#ffd9b8', deep='#7e2430', scale=1, seed=0):
    """polyp-studded coral or sponge, pale where it sticks out, deep in the hollows"""
    p = k.P / scale + seed * 3.17
    d, n = k.cells(p * 95, 'f1'), k.cells(p * 95, 'id')
    cup, hole = _ss(d, .50, .22), _ss(d, .17, .09)
    out = .42 - .7 * (1 - k.ao(.05 * scale)) + 1.3 * k.maximum(k.curvature(.02 * scale) - .5, -.2) + .8 * (k.fbm(p * 9, detail=3) - .5)
    c = k.ramp(out, [(.15, _c(deep)), (.55, _c(colour)), (.95, _m(colour, tip, .75))])
    c = k.mix(k.mix(c, _c(tip), .30 * cup * (.4 + .9 * n)), _c(deep) * .6, hole * .75)
    return _finish(c, .78 - .1 * cup, 0, scale * (.0016 * cup - .0018 * hole + .0012 * k.fbm(p * 40, detail=3)), 0, .15, (1, 1, 1), .7, scale=scale, seed=seed, grime='#5a2a3a')


@k.material
def mat_skin(colour='#b98367', flush='#a34a3c', back=None, spots=.3, rough=.52, scale=1, seed=0):
    """bare skin or hide: pores, fine creases, blood under thin parts; back = colour of the upper side for a creature, spots 0..1"""
    p = k.P / scale + seed * 3.17
    big, mid = k.fbm(p * 5, detail=4), k.fbm(p * 24, detail=4, seed=1)
    pore = _ss(k.cells(p * 190, 'f1'), .34, .10)
    line = _ss(k.cells(p * (48, 48, 62) + .5 * k.noise(p * 30), 'edge'), .07, .0)
    c = _c(colour)
    if back is not None: c = k.mix(c, _c(back), _ss(.62 * k.N.z + .9 * (big - .5) + .3 * (mid - .5), -.22, .42))
    c = c * (.86 + .28 * mid)
    thin = 1 - k.ao(.02 * scale, inside=True)
    c = k.mix(c, c * .4 + _c(flush) * .6, k.clip(.30 * _ss(big, .45, .68) + .4 * thin, 0, .6))
    c = k.mix(c, c * (.52, .44, .42), _ss(k.cells(p * 19 + .3 * k.noise(p * 25), 'f1'), .26, .14) * (k.cells(p * 19 + .3 * k.noise(p * 25), 'id') < spots))
    c = k.mix(c, c * .68, k.maximum(.6 * pore, .45 * line))
    return _finish(c, rough + .18 * (mid - .5) + .1 * pore, 0, scale * (.0004 * mid - .00035 * pore - .0004 * line), 0, .35, (1, 1, 1), .5, scale=scale, seed=seed, grime='#4a2520')


@k.material
def mat_scales(colour='#4f7d6a', belly='#d9cfa4', size=.02, rim=.5, rough=.36, metal=0, scale=1, seed=0, on=None):
    """overlapping scales that point down (or along -v of `on`; k.UV on k.body), size in metres; for fish, reptiles, roof shingles, scale armour (metal=1)"""
    if not size > 0: raise ValueError(f'size must be above 0, got {size}')
    u, v = _plane(on, 1, seed)
    p = k.P / scale + seed * 3.17
    x, y = u / size, v / size * 2
    # a point lies on the scale of its own row, or below that one's round end on the next row down
    row = k.floor(y)
    dx = k.mod(x + .5 * k.mod(row, 2), 1) - .5
    rise = 1 - k.sqrt(k.maximum(1 - 4 * dx * dx, 0))
    low = y - row < rise
    row = row - low
    s = x + .5 * k.mod(row, 2)
    dx = k.mod(s, 1) - .5
    dy, n = y - row, k.white(k.vec(k.floor(s), row, seed))
    d = dy - (1 - k.sqrt(k.maximum(1 - 4 * dx * dx, 0)))  # height above the free end, in rows
    edge = _ss(d, .22, .04)
    big = k.fbm(p * 5, detail=4)
    c = k.mix(_c(belly), _c(colour), _ss(.7 * k.N.z + .8 * (big - .5), -.42, .12)) if belly is not None else _c(colour)
    c = c * (.74 + .5 * n) * (.86 + .28 * big)
    c = k.mix(c * 1.12, c * .34, _ss(d, .35, 1.7))
    c = k.mix(c, k.minimum(c * 1.6 + .03, 1), edge * rim)
    fan = k.fbm(k.vec(u / size * 9, v / size * 1.2, n * 9), detail=2)
    h = size * (.17 * _ss(d, 0, .10) - .085 * d - .16 * dx * dx + .03 * n + .02 * fan)
    return _finish(c, rough + .25 * edge + .15 * (fan - .5), metal, h, .2, .4, k.minimum(_c(colour) * 1.6 + .05, 1), rough, scale=scale, seed=seed)


@k.material
def mat_bone(colour='#e2d6b8', dark='#8a6e48', axis='z', worn=.3, dirt=.6, scale=1, seed=0, local=False):
    """old bone, horn, antler or ivory: long hairlines, pores, brown in the recesses"""
    p, _ = _at(local, scale, seed, axis)
    a, b = k.fbm(p * 6, detail=4), k.fbm(p * (9, 120, 120), detail=3, seed=1)
    line = _ss(k.abs(k.noise(p * (1.6, 60, 60), seed=2)), .05, .008) * _ss(a, .44, .6)
    pore = _ss(k.cells(p * (90, 150, 150), 'f1'), .28, .08) * _ss(k.fbm(p * 11, detail=3, seed=3), .52, .64)
    c = k.ramp(a * .6 + b * .4, [(.34, _m(colour, dark, .55)), (.5, _c(colour) * .94), (.66, k.minimum(_c(colour) * 1.08, 1))])
    c = k.mix(c, _c(dark) * .55, k.maximum(line * .5, pore * .7))
    return _finish(c, .52 + .2 * a, 0, scale * (.0005 * b + .001 * a - .0012 * line - .0012 * pore), worn, dirt, k.minimum(_c(colour) * 1.15, 1), .4, scale=scale, seed=seed, grime=dark)


@k.material
def mat_foliage(colour='#4f7d2c', young='#a4b84a', kind='leaf', teeth=.0, seed=0):
    """leaf ('leaf') or grass tuft ('grass') cut out of k.card by its uv; teeth 0..1 = toothed rim"""
    u, v = k.UV.x, k.UV.y
    if kind == 'grass':
        # blades side by side, each with its own height and lean
        best, tone = None, None
        for i in range(7):
            r = np.random.default_rng(seed * 100 + i).random(4)
            x = u - (.10 + .8 * (i + .3 * r[0]) / 6.3) - (r[1] - .5) * .42 * v * v
            top = .62 + .36 * r[2]
            wide = .055 * k.sqrt(k.clip(1 - v / top, 0, 1)) * (1.1 - .3 * r[3])
            d = wide - k.abs(x)
            tone = k.where(d > 0, r[3] + .8 * k.abs(x) / .05, tone) if best is not None else r[3] + .8 * k.abs(x) / .05
            best = d if best is None else k.maximum(best, d)
        c = k.mix(_c(colour) * .5, _c(colour), _ss(v, 0, .45))
        c = k.mix(c, _c(young), _ss(v, .45, 1) * .6) * (.8 + .35 * k.clip(tone, 0, 1))
        a, h = _ss(best, -.004, .004), 0 * u
    elif kind == 'leaf':
        x = k.abs(u - .5)
        wide = .47 * k.sin(np.pi * k.clip(v, 0, 1) ** .72) ** .85
        wide = wide * (1 - .16 * teeth * k.wave(v * 15 - x * 4, 'saw')) + .012
        a = _ss(wide - x, 0, .012)
        s = (v - x * .75) * 9
        side = _ss(k.abs(s - k.round(s)) + .10 * x, .10, .02) * _ss(x, .0, .03)
        rib = _ss(x, .018, .008)
        net = _ss(k.cells(k.vec(u * 26, v * 34, seed), 'edge'), .10, .02)
        n = k.fbm(k.vec(u * 5, v * 7, seed + .5), detail=4)
        c = _c(colour) * (.72 + .56 * n)
        c = k.mix(c, _c(young), .5 * _ss(v + .5 * (n - .5), .62, 1.05) + .25 * _ss(wide - x, .06, .0))
        c = k.mix(k.mix(c, c * .78, net * .5), _c(young), k.maximum(rib * .8, side * .55))
        h = .0012 * (k.maximum(rib, .6 * side) * -1 + .5 * n) - .0004 * net
    else: raise ValueError(f"kind must be 'leaf' or 'grass', got {kind!r}")
    return k.Mat(base=k.clip(c, 0, 1), rough=.62, height=h, alpha=a, sided=True)


# ---------- layers ----------

@k.material
def weather(mat, worn=.5, dirt=.5, moss=0, dust=0, snow=0, edge=None, scale=1, seed=0):
    """lays wear over any opaque k.Mat: rubbed edges, grime, moss (green in shelter and on top), dust and snow on what faces up, all 0..1"""
    b, r, m = mat.base, mat.rough, mat.metal
    h = mat.height if mat.height is not None else 0 * k.P.x
    q = k.P / scale + (seed * 1.37 + .7, .2, .9)
    patch, mottle, up = k.fbm(q * 6.5, detail=5, rough=.6), k.fbm(q * 38, detail=4, seed=1), k.N.z
    near = 1 - k.ao(.06 * scale)
    if worn or dirt:
        w = _finish(b, r, m, h, worn, dirt, _c(edge) if edge is not None else k.minimum(b * 1.6 + .04, 1), r * .85, m, scale=scale, seed=seed)
        b, r, m, h = w.base, w.rough, w.metal, w.height
    if moss:
        f = _ss(patch * .9 + near * .28 + up * .13 + .35 * (mottle - .5), .90 - moss * .62, .99 - moss * .62)
        tuft = k.fbm(q * 150, detail=2, seed=2)
        g = k.ramp(mottle * .6 + tuft * .5, [(.36, k.hex('#27330f')), (.54, k.hex('#4d5c22')), (.72, k.hex('#7f8a44'))])
        b, r, m, h = k.mix(b, g, f), k.mix(r, .97, f), m * (1 - f), h + f * scale * (.0035 + .003 * tuft + .002 * mottle)
    if dust:
        f = _ss(up + .5 * (patch - .5) + .5 * near, 1.15 - dust * .9, 1.7 - dust * .9) * .85
        b, r, m = k.mix(b, k.hex('#b09c7c') * (.85 + .3 * mottle), f), k.mix(r, .96, f), m * (1 - f)
    if snow:
        f = _ss(up + .55 * (patch - .5) + .2 * (mottle - .5), 1.02 - snow * .85, 1.12 - snow * .85)
        b, r, m, h = k.mix(b, k.hex('#eef3f8') * (.92 + .1 * mottle), f), k.mix(r, .72, f), m * (1 - f), h + f * scale * .006
    return k.Mat(base=k.clip(b, 0, 1), rough=k.clip(r, .03, 1), metal=k.clip(m, 0, 1), height=h, emissive=mat.emissive, name=mat.name)


@k.material
def layered(low, top, mask):
    """two opaque materials in one: top where the field mask is 1, low where it is 0"""
    for n, m in (('low', low), ('top', top)):
        if type(m).__name__ != 'Mat': raise TypeError(f'layered(low, top, mask): {n} must be a material (k.Mat or a mat_ function called), got {type(m).__name__}')
    f = k.clip(mask, 0, 1)
    zero = 0 * k.P.x
    a, b = (m.height if m.height is not None else zero for m in (low, top))
    glow = None if low.emissive is None and top.emissive is None else k.mix(*(m.emissive if m.emissive is not None else k.vec(zero, zero, zero) for m in (low, top)), f)
    return k.Mat(base=k.mix(low.base, top.base, f), rough=k.mix(low.rough, top.rough, f), metal=k.mix(low.metal, top.metal, f), height=k.mix(a, b, f), emissive=glow, name=f'{low.name}+{top.name}')
