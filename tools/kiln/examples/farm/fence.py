"""Fence kit on a 2 m grid. Each piece has its post at its own origin and none at its far end: the next piece
(or fence-post) closes the run. Socket 'snap_b' is where and how the next piece goes (turned about up)."""
import kiln as k
import numpy as np
from toy import soft, block, coloured

GRID = 2.0
RAILS = (.3, .66)


def post(x=0, y=0):
    cap = k.flat(k.cone(.135, .11, 4)).at((x, y, .985), (0, 0, 45))
    return k.join([block((.19, .19, .93), (x, y, .465), bevel=.03, colour='wood'),
                   coloured(cap, 'wood_dark')])


def span(length=GRID, pickets=4):
    """Rails and pickets from the post at x = 0 to the next post at x = length."""
    parts = [block((length - .1, .06, .11), (length / 2, 0, z), bevel=.018, colour='wood_light') for z in RAILS]
    head = [(-.08, -.36), (.08, -.36), (.08, .26), (0, .36), (-.08, .26)]
    step = length / (pickets + 1)
    for i in range(pickets):
        tall = 1 + .04 * (i % 2)
        p = soft(k.prism(head, .045), .014).at((0, 0, 0), (90, 0, 0), (1, 1, 1))
        parts.append(coloured(p.at(((i + 1) * step, -.052, .46 * tall), (0, 0, 0), (1, 1, tall)), 'wood_light'))
    return k.join(parts)


def piece(meshes, **sockets):
    nodes = {'fence': k.Part(k.join(meshes), low='same', uv='new')}
    for name, (at, turn) in sockets.items():
        nodes[name] = k.Part(None, at=at, rot=(0, 0, turn))
    return nodes


@k.asset('fence-straight', cls='prop')
def straight():
    return piece([post(), span()], snap_b=((GRID, 0, 0), 0))


@k.asset('fence-corner', cls='prop')
def corner():
    # along +x for one cell, a post, then one cell to the back
    second = span().at((GRID, 0, 0), (0, 0, 90))
    return piece([post(), span(), post(GRID), second], snap_b=((GRID, GRID, 0), 90))


@k.asset('fence-gate', cls='prop')
def gate():
    hinge = (.12, 0, 0)
    w = GRID - .24
    leaf = [block((w, .07, .12), (w / 2, 0, z), bevel=.02, colour='red') for z in RAILS]
    leaf += [block((.13, .09, .68), (x, 0, .48), bevel=.02, colour='red') for x in (.065, w - .065)]
    head = [(-.075, -.33), (.075, -.33), (.075, .25), (0, .33), (-.075, .25)]
    leaf += [coloured(soft(k.prism(head, .04), .012).at((i * w / 5, 0, .46), (90, 0, 0)), 'white') for i in range(1, 5)]
    run, rise = w - .26, RAILS[1] - RAILS[0] - .1
    leaf.append(block((np.hypot(run, rise), .04, .09), (w / 2, -.045, sum(RAILS) / 2),
                      (0, -np.degrees(np.arctan2(rise, run)), 0), bevel=.015, colour='red'))
    leaf += [block((.05, .03, .1), (w - .1, -.055, RAILS[1]), bevel=.008, colour='yellow')]
    nodes = piece([post()], snap_b=((GRID, 0, 0), 0))
    nodes['door'] = k.Part(k.join(leaf), at=hinge, low='same', uv='new')
    return nodes


@k.asset('fence-post', cls='prop')
def end():
    return piece([post()])
