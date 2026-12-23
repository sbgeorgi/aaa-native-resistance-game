"""Cargo afloat after a sea fight, for public/water/flotsam.glb (+ -lod).   kiln run flotsam.py --sheet
A barrel lying in the water, a corded crate, a snapped spar with a strip of red-striped canvas. Origin on the waterline, one node, 'base'."""
import numpy as np
import kiln as k
import sea as s
from sea import Piece, mat


@k.material
def sailcloth():
    """Old ship's canvas, sun bleached, one broad red stripe."""
    p = k.attr('loc', 3)
    weave = (k.wave(p.x / .03) + k.wave(p.y / .03)) * .5
    fade = k.fbm(p * 5.0, detail=5)
    red = k.smoothstep(.10, .085, k.abs(p.y - .02))
    base = k.mix(k.hex('#eadcb4'), k.hex('#a5352a'), red) * (.8 + .3 * weave) * k.mix(.78, 1.1, fade)
    return k.Mat(base=base, rough=.9, height=weave * .0015 + fade * .006, sided=True)


def barrel():
    wood, iron = mat('wood_dark', tint='#ffb870'), mat('iron')
    prof = [(0, -.42), (.27, -.42), (.31, -.30), (.345, 0), (.31, .30), (.27, .42), (0, .42)]
    body = s.lathe(prof, wood, 3, lo_seg=14, hi_seg=112, soften=1, lo_push=False, disp=lambda th, a, v: -.010 * (1 - s.smooth(np.abs(np.sin(th * 9)), 0, .16)))
    hoops = [s.lathe([(r, z - .032), (r + .016, z), (r, z + .032)], iron, 5 + i, lo_seg=14, hi_seg=64, soften=0) for i, (r, z) in enumerate(((.296, -.34), (.337, -.13), (.337, .13), (.296, .34)))]
    return sum([body, *hoops])


def crate():
    wood, dark, cord = mat('driftwood', wear=1.0, tint='#b08048'), mat('driftwood', wear=1.0, tint='#6b4526'), mat('rope', algae=.1)
    out = [s.block((.60, .60, .46), wood, 11, r=.02, chips=.014)]
    for i, x in enumerate((-.29, .29)):
        for j, y in enumerate((-.29, .29)):
            out.append(s.block((.09, .09, .52), dark, 20 + i * 2 + j, r=.012).at(x, y, 0))
    for i, z in enumerate((-.235, .235)):
        out.append(s.block((.66, .07, .06), dark, 30 + i, r=.01).at(0, -.30, z))
        out.append(s.block((.66, .07, .06), dark, 32 + i, r=.01).at(0, .30, z))
    out.append(s.rope([(-.33, 0, -.24), (-.33, 0, .25), (0, 0, .27), (.33, 0, .25), (.33, 0, -.24)], .018, cord, 40))
    return sum(out)


def spar():
    wood, cord = mat('driftwood', wear=1.0, tint='#9a6c42'), mat('rope', algae=.2)
    pole = s.tube([(-1.2, 0, 0), (-.3, .02, .01), (.6, -.02, 0), (1.15, 0, .01)], .075, wood, 50, lo_seg=7, lo_steps=8, bumps=.004)
    lash = [s.rope([(x, .095, 0), (x, 0, .095), (x, -.095, 0), (x, 0, -.095)], .016, cord, 51 + i, closed=True) for i, x in enumerate((-.75, .55))]

    def sheet(u, v):
        x, y = -.7 + u * 1.25, v * .62 * (1 - .28 * u * np.abs(np.sin(u * 9)))
        z = .03 - .05 * v + .028 * np.sin(u * 11 + v * 4) * v
        return np.stack([x, y, z], 1), np.stack([x, y - .3, z * 0], 1)

    def cut(a, b):
        u, v = (g.ravel() for g in np.meshgrid(np.linspace(0, 1, a + 1), np.linspace(0, 1, b + 1), indexing='ij'))
        p, loc = sheet(u, v)
        q = np.arange((a + 1) * (b + 1)).reshape(a + 1, b + 1)
        f = np.stack([q[:-1, :-1], q[1:, :-1], q[1:, 1:], q[:-1, 1:]], -1).reshape(-1, 4)
        uv = np.stack([u * 1.25, v * .62], 1)[f]
        return s.Geo(p, f, sailcloth(), uv=uv, loc=loc)
    return sum([pole, *lash, Piece([cut(36, 18)], [cut(8, 4)])])


@k.asset('flotsam', tris=2400, lod=[900], cls='prop', ground=None, size=768, maps={'normal': 512, 'orm': 256}, cap_kb=220, lod_cap_kb=100, cage=.014, depth=.05)
def flotsam():
    b = barrel().at(-.45, .18, .03, rx=0, ry=90, rz=28)
    c = crate().at(.42, -.22, .02, rx=9, ry=-7, rz=-18)
    sp = spar().at(.05, .42, .02, rz=8)
    return s.nodes(base=(b + c + sp).part(cull=False))
