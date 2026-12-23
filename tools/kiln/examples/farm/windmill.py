import kiln as k
import numpy as np
from toy import paint, soft, block, coloured

HUB = (0, -.9, 2.55)   # front is -y
SIDES = 8


def turned(mesh, colour):
    # an 8-sided lathe starts with a corner on +x; half a step puts a flat face to the front
    return coloured(k.flat(mesh.at((0, 0, 0), (0, 0, 22.5))), colour)


def tower():
    parts = [turned(k.lathe([(1.0, 0), (.95, .3)], SIDES), 'stone'),
             turned(k.lathe([(.82, .3), (.58, 2.25)], SIDES), 'cream'),
             turned(k.lathe([(.68, 2.2), (.68, 2.34)], SIDES), 'wood_dark'),
             turned(k.lathe([(.86, 2.32), (.82, 2.44), (.55, 2.95), (0, 3.5)], SIDES), 'red'),
             coloured(k.ico(.09, 1).at((0, 0, 3.53)), 'yellow')]
    # door with an arched head, a step, and two windows; the wall leans back, so they do too
    lean = -np.degrees(np.arctan(.24 / 1.95))
    arch = [(-.22, -.33), (.22, -.33), (.22, .13), (.16, .27), (0, .34), (-.16, .27), (-.22, .13)]
    frame = [(x * 1.28, y * 1.14) for x, y in arch]
    y = -.74
    parts += [coloured(soft(k.prism(frame, .1), .02).at((0, y, .66), (90 + lean, 0, 0)), 'white'),
              coloured(soft(k.prism(arch, .1), .02).at((0, y - .035, .64), (90 + lean, 0, 0)), 'wood_dark'),
              coloured(k.ico(.035, 1).at((.11, y - .095, .6)), 'yellow'),
              block((.62, .26, .1), (0, -.94, .05), colour='stone_dark')]
    for z, x in ((1.62, 0),):
        r = .82 - (z - .3) / 1.95 * .24
        front = -r * np.cos(np.pi / 8)
        parts += [block((.34, .1, .36), (x, front, z), (lean, 0, 0), colour='white'),
                  block((.24, .06, .26), (x, front - .045, z), (lean, 0, 0), bevel=.008, colour='blue'),
                  block((.03, .04, .26), (x, front - .075, z), (lean, 0, 0), bevel=.006, colour='white'),
                  block((.24, .04, .03), (x, front - .075, z), (lean, 0, 0), bevel=.006, colour='white'),
                  block((.42, .16, .06), (x, front - .02, z - .2), colour='wood')]
    for side in (-1, 1):
        r = .82 - (1.25 - .3) / 1.95 * .24
        x = side * r * np.cos(np.pi / 8)
        parts += [block((.1, .3, .32), (x, 0, 1.25), (0, -side * lean, 0), colour='white'),
                  block((.06, .2, .22), (x + side * .045, 0, 1.25), (0, -side * lean, 0), bevel=.008, colour='blue')]
    # the axle that comes out of the cap
    parts.append(coloured(soft(k.cyl(.11, .46, 8), .02).at((0, -.64, HUB[2]), (90, 0, 0)), 'wood_dark'))
    return k.join(parts)


def sails():
    """Built around the hub, in the xz plane, facing -y."""
    parts = [coloured(soft(k.cyl(.2, .2, 8), .04).at((0, -.02, 0), (90, 0, 0)), 'red'),
             coloured(k.flat(k.cone(.1, .14, 8)).at((0, -.18, 0), (90, 0, 0)), 'yellow')]
    for i in range(4):
        a = [block((.09, .07, 1.62), (0, 0, .85), bevel=.015, colour='wood'),
             block((.4, .025, 1.12), (.23, .02, 1.02), bevel=.008, colour='white'),
             block((.045, .045, 1.14), (.43, -.005, 1.02), bevel=.01, colour='wood')]
        a += [block((.42, .045, .045), (.24, -.005, z), bevel=.01, colour='wood') for z in (.47, .84, 1.21, 1.57)]
        parts.append(k.join(a).at((0, 0, 0), (0, i * 90 + 45, 0)))
    return k.join(parts)


rig = k.Rig({'base': ((0, 0, 0), (0, 0, .3), None),
             'hub': (HUB, (HUB[0], HUB[1] - .3, HUB[2]), 'base')})
rig.clip('spin', 6, lambda u: {'hub': (0, 0, 360 * u)})


@k.asset('windmill', cls='prop', rig=rig)
def windmill():
    return {'tower': k.Part(tower(), parent='base', low='same', uv='new'),
            'sails': k.Part(sails(), at=HUB, parent='hub', low='same', uv='new')}
