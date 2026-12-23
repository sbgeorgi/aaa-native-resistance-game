"""A toy hen: rigid parts on a skeleton (no skin weights needed for round, overlapping shapes)."""
import kiln as k
import numpy as np
from toy import coloured, soft


def ball(r, at, colour, rot=(0, 0, 0), rings=8, sides=12):
    return coloured(k.smooth_shaded(k.sphere(r, rings, sides), 180).at(at, rot), colour)


def rod(a, b, r, colour):
    return coloured(k.smooth_shaded(k.tube([a, b], r, 6), 60), colour)


def body():
    return k.join([ball((.175, .22, .17), (0, .02, .29), 'white', (10, 0, 0), 10, 14)])


def head():
    parts = [ball(.115, (0, -.145, .5), 'white', rings=9),
             coloured(k.flat(k.cone(.05, .11, 4)).at((0, -.29, .49), (90, 0, 0)), 'orange'),
             ball((.024, .022, .045), (0, -.245, .43), 'red', rings=5, sides=8)]
    for y, z, r in ((-.195, .605, .036), (-.145, .627, .046), (-.092, .607, .034)):
        parts.append(ball((r * .6, r, r), (0, y, z), 'red', rings=5, sides=8))
    for s in (-1, 1):
        parts += [ball((.022, .022, .027), (s * .064, -.225, .522), 'black', rings=5, sides=8),
                  coloured(k.flat(k.ico(.0075, 0)).at((s * .073, -.244, .534)), 'white')]
    return k.join(parts)


def wing(s):
    return ball((.045, .14, .095), (s * .172, .045, .3), 'cream', (14, 0, 0), 7, 10)


def tail():
    return k.join([ball((.03, .11, .045), (s * .055, .21 + .01 * (s == 0), .39 + .035 * (s == 0)), 'white' if s == 0 else 'cream',
                        (42, 0, -s * 24), 5, 8) for s in (-1, 0, 1)])


def thigh(s):
    return rod((s * .08, .01, .21), (s * .08, -.012, .1), .026, 'orange')


def shin(s):
    return rod((s * .08, -.012, .11), (s * .08, .012, .018), .019, 'orange')


def foot(s):
    x = s * .08
    parts = []
    for turn in (-32, 0, 32):
        toe = soft(k.box((.028, .1, .022)), .008).at((0, -.04, 0))
        parts.append(coloured(toe.at((x, .02, .012), (0, 0, turn)), 'orange'))
    return k.join(parts)


bones = {'root': ((0, 0, 0), (0, 0, .08), None),
         'body': ((0, 0, .22), (0, 0, .36), 'root'),
         'neck': ((0, -.09, .37), (0, -.15, .5), 'body'),
         'tail': ((0, .18, .35), (0, .27, .45), 'body')}
for side, s in (('l', 1), ('r', -1)):
    bones['wing_' + side] = ((s * .15, -.04, .36), (s * .19, .12, .28), 'body')
    bones['thigh_' + side] = ((s * .08, .01, .21), (s * .08, -.012, .11), 'body')
    bones['shin_' + side] = ((s * .08, -.012, .11), (s * .08, .012, .02), 'thigh_' + side)
    bones['foot_' + side] = ((s * .08, .012, .02), (s * .08, -.05, .015), 'shin_' + side)
rig = k.Rig(bones)


def idle(u):
    breath = np.sin(2 * np.pi * u * 2)
    peck = float(k.spline([0, .5, .58, .66, .72, .78, .86, 1], [0, 0, 62, 38, 62, 62, 0, 0], u))
    look = float(k.spline([0, .1, .18, .32, .4, .48, 1], [0, 0, 28, 28, -20, 0, 0], u))
    dip = peck / 62
    flap = float(k.spline([0, .86, .89, .92, .95, .98, 1], [0, 0, 24, 2, 20, 0, 0], u))
    return {'body': {'rot': (0, 16 * dip, 0), 'at': (0, 0, .006 * breath)},
            'neck': (look, peck + 2 * breath, 0),
            'tail': (6 * np.sin(2 * np.pi * u * 4), -10 * dip, 0),
            # the legs stay planted while the body tips forward
            'thigh_l': (0, -16 * dip, 0), 'thigh_r': (0, -16 * dip, 0),
            'wing_l': (0, 0, -flap), 'wing_r': (0, 0, flap)}


def extras(u):
    a = 2 * np.pi * u
    return {'neck': (0, 9 * np.sin(2 * a), 0), 'tail': (9 * np.sin(a), 0, 0),
            'body': (0, 0, 4 * np.sin(a)),
            'wing_l': (0, 0, -5 - 5 * np.cos(2 * a)), 'wing_r': (0, 0, 5 + 5 * np.cos(2 * a))}


rig.clip('idle', 4, idle)
step = k.gait(rig, {'shin_l': 0, 'shin_r': .5}, stride=.13, lift=.055, duty=.6, bob=.012, crouch=.012)
rig.clip('step', .7, step)


def walk(u):
    """The gait turns the shin; the foot turns back by as much, or its toes dig into the ground."""
    bent = rig.pose('step', .7 * u)
    flat = {}
    for side in 'lr':
        angles = [np.arctan2(p['tail'][2] - p['head'][2], p['tail'][1] - p['head'][1])
                  for p in (rig.pose(None, 0)['shin_' + side], bent['shin_' + side])]
        flat['foot_' + side] = (0, -float(np.degrees(angles[1] - angles[0])), 0)
    return {**step(u), **extras(u), **flat}


rig.clip('walk', .7, walk)
rig.remove('step')


@k.asset('chicken', cls='prop', rig=rig)
def chicken():
    k.log('walk stride m/s', rig.stride('walk', ['shin_l', 'shin_r']))
    part = lambda m, bone: k.Part(m, parent=bone, low='same', uv='new')
    return {'body_mesh': part(body(), 'body'), 'head': part(head(), 'neck'), 'tail_mesh': part(tail(), 'tail'),
            'wing_left': part(wing(1), 'wing_l'), 'wing_right': part(wing(-1), 'wing_r'),
            'thigh_left': part(thigh(1), 'thigh_l'), 'thigh_right': part(thigh(-1), 'thigh_r'),
            'shin_left': part(shin(1), 'shin_l'), 'shin_right': part(shin(-1), 'shin_r'),
            'foot_left': part(foot(1), 'foot_l'), 'foot_right': part(foot(-1), 'foot_r')}
