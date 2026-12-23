"""Shore crab: shell, two arms with pincers and one walking leg. Rigid named parts, each node's origin at its joint, so the game
instances one mesh per part and scuttles and waves by turning them (public/fauna/crab.glb; src/game/ecology.ts).

  cd examples/tideborn && kiln run crab.py

Kiln space: z up, faces +y (the game's -z), the crab's left is +x. The joints are the game's: shoulders and hips as in ecology.ts.
"""
import numpy as np
import kiln as k

from birds import blob, joined, mix, part, plumage, rgb, spots, step, with_col

RUST, DEEP, ORANGE, CREAM = rgb('#a63f24'), rgb('#5e2216'), rgb('#e07a30'), rgb('#ecd0a4')
TIP, EYE = rgb('#2e1a14'), rgb('#100c0c')


def crab_body():
    """A broad domed shell, widest in front, toothed along the brow, with two eyes on stalks."""
    shapes = [('e', (0, .004, .104), (.150, .100, .062), .02), ('e', (0, .040, .100), (.168, .066, .048), .03),
              ('e', (0, -.050, .092), (.098, .062, .044), .03), ('e', (0, .010, .072), (.112, .084, .034), .015)]
    for s in (-1, 1):
        for x, y in ((.070, .100), (.115, .088), (.152, .062)):                      # teeth
            shapes.append(('c', (s * x * .9, y * .85, .106), (s * x * 1.06, y * 1.08, .112), .016, .003, .008))
        shapes.append(('c', (s * .040, .085, .125), (s * .058, .108, .178), .011, .009, .006))
        shapes.append(('e', (s * .060, .112, .186), (.019, .019, .019), .004))
    high = blob(shapes, .004)
    p = high.v
    col = mix(np.tile(RUST, (len(p), 1)), DEEP, spots(p, .030, 3))
    col = mix(col, ORANGE, step(.108, .160, np.abs(p[:, 0]) + p[:, 1] * .6) * (1 - step(.130, .150, p[:, 2])))
    col = mix(col, CREAM, 1 - step(.066, .092, p[:, 2]))
    col = mix(col, EYE, step(.170, .178, p[:, 2]))
    return with_col(high, col), k.decimate(high, 420)


def crab_claw(s):
    """An arm from the shoulder to a heavy hand with two pale pincers, held open."""
    shoulder = np.array((s * .100, .060, .095))
    at = lambda x, y, z: tuple(shoulder + (s * x, y, z))
    high = blob([('c', at(0, 0, 0), at(.078, .036, .008), .022, .027, .012), ('c', at(.078, .036, .008), at(.064, .078, .016), .027, .030, .012),
                 ('e', at(.054, .104, .018), (.046, .056, .037), .014),
                 ('c', at(.052, .135, .036), at(.024, .190, .040), .019, .004, .008),
                 ('c', at(.052, .135, -.002), at(.022, .186, .000), .017, .004, .008)], .0032)
    p = high.v - shoulder
    col = mix(np.tile(RUST, (len(p), 1)), ORANGE, step(.020, .105, p[:, 1]))
    col = mix(col, DEEP, spots(high.v, .022, 5) * (1 - step(.10, .13, p[:, 1])))
    col = mix(col, CREAM, step(.130, .158, p[:, 1]))
    col = mix(col, CREAM, (1 - step(-.018, .004, p[:, 2])) * .7)
    return with_col(high, col), k.decimate(high, 240)


def crab_leg():
    """Well out from the hip to a high knee clear of the shell, then down to a dark point. The game sinks the crab by .022
    (ecology.ts), so the tip ends that much above the model's ground."""
    hip = np.array((.085, 0, .084))
    at = lambda x, z: tuple(hip + (x, 0, z))
    high = blob([('c', at(0, 0), at(.130, .050), .018, .022, .006), ('c', at(.130, .050), at(.178, .012), .021, .014, .006),
                 ('c', at(.178, .012), at(.205, -.055), .013, .005, .005)], .003)
    p = high.v - hip
    col = mix(np.tile(RUST, (len(p), 1)), ORANGE, step(.105, .135, p[:, 0]) * (1 - step(.165, .185, p[:, 0])))
    col = mix(col, TIP, 1 - step(-.040, -.012, p[:, 2]))
    return with_col(high, col), k.decimate(high, 90)


@k.asset('crab', cls='prop', tris=1100, lod=[], ground=None, shade_deg=75, size=256, maps={'normal': 256, 'orm': 256},
         cap_kb=150, bake=dict(samples=6, ao_rays=0, mat_ao_rays=16, cage=.005, depth=.02, sharpen=.3, smooth_deg=75))
def crab():
    mat = plumage(grain=.006, rough=.55)
    return {'body': part(*crab_body(), (0, 0, 0), mat=mat),
            'clawL': part(*crab_claw(1), (.100, .060, .095), mat=mat),
            'clawR': part(*crab_claw(-1), (-.100, .060, .095), mat=mat),
            'leg': part(*crab_leg(), (.085, 0, .084), mat=mat)}
