import kiln as k
import numpy as np
from toy import paint, PALETTE, coloured

SIDES = 12
STEP = 2 * np.pi / SIDES


@k.material
def staves():
    # every facet of the barrel is one board: two browns in turn, the lid lighter
    board = k.floor(k.mod(k.arctan2(k.P.y, k.P.x), 2 * np.pi) / STEP)
    wood = k.where(k.mod(board, 2) < .5, k.hex(PALETTE['wood']), k.hex(PALETTE['wood_light']))
    return k.Mat(base=wood, rough=.75, name='staves')


@k.material
def lid():
    strip = k.floor(k.P.x / .12 + .5)
    wood = k.where(k.mod(strip, 2) < .5, k.hex(PALETTE['wood_light']), k.hex(PALETTE['wood']))
    return k.Mat(base=wood, rough=.75, name='lid')


def radius(z):
    return float(k.spline([0, .22, .45, .68, .9], [.3, .365, .39, .365, .3], z))


def hoop(z, h=.075, t=.022):
    lo, hi = radius(z - h / 2), radius(z + h / 2)
    ring = [(lo - .01, z - h / 2), (lo + t, z - h / 2), (hi + t, z + h / 2), (hi - .01, z + h / 2), (lo - .01, z - h / 2)]
    return coloured(k.flat(k.lathe(ring, SIDES)), 'metal')


@k.asset('barrel', cls='prop')
def barrel():
    side = k.flat(k.lathe([(.3, 0), (.365, .22), (.39, .45), (.365, .68), (.3, .9), (.255, .9), (.245, .85)], SIDES, caps=False))
    side.mat = staves()
    top = k.flat(k.lathe([(.25, .85), (0, .85)], SIDES, caps=False))
    top.mat = lid()
    foot = k.flat(k.lathe([(0, .002), (.3, 0)], SIDES, caps=False))
    foot.mat = paint('wood_dark')
    bung = coloured(k.smooth_shaded(k.cyl(.045, .03, 8), 40).at((.09, -.06, .86)), 'wood_dark')
    return {'barrel': k.Part(k.join([side, top, foot, bung] + [hoop(z) for z in (.11, .29, .63, .81)]), low='same', uv='new')}
