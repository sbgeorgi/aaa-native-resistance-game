import kiln as k
from station import paint, glow, flat

# faces -y, z up, metres
rig = k.Rig({
    'root': ((0, 0, 0), (0, 0, .1), None),
    'body': ((0, 0, .34), (0, 0, .62), 'root'),
    'head': ((0, 0, .62), (0, 0, .88), 'body'),
    'thigh_l': ((.11, 0, .34), (.11, -.035, .19), 'body'),
    'shin_l': ((.11, -.035, .19), (.11, 0, .04), 'thigh_l'),
    'thigh_r': ((-.11, 0, .34), (-.11, -.035, .19), 'body'),
    'shin_r': ((-.11, -.035, .19), (-.11, 0, .04), 'thigh_r'),
    'arm_l': ((.21, 0, .54), (.27, 0, .32), 'body'),
    'arm_r': ((-.21, 0, .54), (-.27, 0, .32), 'body'),
})


def idle(t):
    s = k.sin(2 * k.pi * t)
    return {'at': (0, 0, .008 * s), 'head': (14 * k.sin(2 * k.pi * t), 3 * s, 0),
            'arm_l': (0, 0, 4 + 3 * s), 'arm_r': (0, 0, -4 - 3 * s)}


rig.clip('idle', 2.4, idle)
walk = k.gait(rig, {'shin_l': 0, 'shin_r': .5}, stride=.24, lift=.08, duty=.6, bob=.012, sway=.015, crouch=.015)
rig.clip('walk', .9, k.poses(walk, lambda t: {'arm_l': (0, 22 * k.sin(2 * k.pi * t), 0),
                                              'arm_r': (0, -22 * k.sin(2 * k.pi * t), 0)}))


@k.asset('robot', cls='prop', rig=rig)
def robot():
    """A small round-shouldered helper robot."""
    def bone(mesh, mat, name):
        return flat(mesh, mat, parent=name)

    shell, dark, accent = paint('#e8e2d0'), paint('#4a4f63', metal=.5), paint('#e07a3f')
    parts = {
        'torso': bone(k.at(k.bevel(k.box((.34, .26, .27)), .07, 2), (0, 0, .48)), shell, 'body'),
        'hips': bone(k.at(k.bevel(k.box((.24, .18, .08)), .025, 1), (0, 0, .34)), dark, 'body'),
        'belly': bone(k.at(k.box((.17, .02, .09)), (0, -.133, .46)), accent, 'body'),
        'pack': bone(k.at(k.bevel(k.box((.22, .09, .18)), .03, 1), (0, .16, .50)), accent, 'body'),
        'collar': bone(k.at(k.cyl(.05, .06, 8), (0, 0, .635)), dark, 'head'),
        'skull': bone(k.at(k.bevel(k.box((.36, .27, .23)), .085, 2), (0, 0, .77)), shell, 'head'),
        'visor': bone(k.at(k.bevel(k.box((.27, .03, .12)), .014, 1), (0, -.135, .775)), paint('#232838', rough=.2), 'head'),
        'eyes': bone(k.join([k.at(k.cyl(.026, .012, 8), (s * .065, -.153, .78), rot=(90, 0, 0)) for s in (-1, 1)]),
                     glow('#5ff2ff', 2.5), 'head'),
        'ears': bone(k.join([k.at(k.cyl(.05, .04, 8), (s * .19, 0, .77), rot=(0, 90, 0)) for s in (-1, 1)]), accent, 'head'),
        'antenna': bone(k.at(k.cyl(.009, .11, 6), (.09, .02, .93)), dark, 'head'),
        'bulb': bone(k.at(k.ico(.028, 1), (.09, .02, .99)), glow('#ff5040', 1.0), 'head'),
    }
    for side, s in (('l', 1), ('r', -1)):
        x = s * .11
        parts['upleg_' + side] = bone(k.tube([(x, 0, .34), (x, -.035, .19)], .038, 8), dark, 'thigh_' + side)
        parts['knee_' + side] = bone(k.at(k.ico(.046, 1), (x, -.035, .19)), accent, 'shin_' + side)
        parts['calf_' + side] = bone(k.tube([(x, -.035, .19), (x, 0, .06)], .033, 8), dark, 'shin_' + side)
        parts['foot_' + side] = bone(k.at(k.bevel(k.box((.12, .18, .065)), .025, 1), (x, -.025, .033)), shell, 'shin_' + side)
        parts['shoulder_' + side] = bone(k.at(k.ico(.052, 1), (s * .2, 0, .54)), accent, 'arm_' + side)
        parts['forearm_' + side] = bone(k.tube([(s * .21, 0, .54), (s * .27, 0, .34)], .028, 8), dark, 'arm_' + side)
        parts['hand_' + side] = bone(k.at(k.ico(.048, 1), (s * .275, 0, .32)), shell, 'arm_' + side)
    return parts
