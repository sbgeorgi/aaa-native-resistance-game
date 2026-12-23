import kiln as k
from station import paint, glow, flat


@k.asset('planter', cls='prop')
def planter(w=1.0, d=.45, h=.4):
    """Hydroponics planter: tray on feet, soil, leafy plants and a grow-light arch."""
    tray = k.bevel(k.box((w, d, h * .62)), .045, 1)
    tray = k.at(tray, (0, 0, .08 + h * .31))
    rim = k.join([k.at(k.box((w + .04, .05, .06)), (0, s * (d / 2 - .01), .08 + h * .62)) for s in (-1, 1)] +
                 [k.at(k.box((.05, d - .06, .06)), (s * (w / 2 - .005), 0, .08 + h * .62)) for s in (-1, 1)])
    feet = k.join([k.at(k.cyl(.045, .09, 8, r2=.035), (sx * (w / 2 - .09), sy * (d / 2 - .08), .045))
                   for sx in (-1, 1) for sy in (-1, 1)])
    soil = k.at(k.box((w - .08, d - .08, .04)), (0, 0, .08 + h * .6))
    window = k.at(k.box((w * .55, .02, .11)), (0, -d / 2 - .004, .2))
    water = k.at(k.box((w * .55 - .04, .02, .045)), (0, -d / 2 - .012, .175))
    top = .08 + h * .6
    leaves, buds = [], []
    for i, x in enumerate((-.3, 0, .3)):
        for j in range(7):
            a = j * 51.4 + i * 23
            leaf = k.ico((.045, .11, .012), 1)
            leaf = k.at(leaf, (0, .085, 0))
            leaf = k.at(leaf, rot=(38 + 14 * (j % 2), 0, a))
            leaves.append(k.at(leaf, (x, 0, top + .06 + .03 * (j % 2))))
        buds.append(k.at(k.ico(.038 + .008 * (i % 2), 1), (x, 0, top + .19 + .03 * (i % 2))))
    arch = k.tube([(-w / 2 + .03, .12, top), (-w / 2 + .03, .12, .86), (w / 2 - .03, .12, .86), (w / 2 - .03, .12, top)], .022, 6)
    hood = k.at(k.bevel(k.box((w - .06, .17, .055)), .018, 1), (0, .06, .87))
    lamp = k.at(k.box((w - .16, .09, .012)), (0, .05, .838))
    return {
        'tray': flat(tray, paint('#e8e2d0')),
        'rim': flat(rim, paint('#e07a3f')),
        'feet': flat(feet, paint('#4a4f63', metal=.6)),
        'soil': flat(soil, paint('#4a3328', rough=.95)),
        'window': flat(window, paint('#2f3447', rough=.2)),
        'water': flat(water, glow('#4fd6e8', 1.0)),
        'stems': flat(k.join([k.at(k.cyl(.012, .19, 6), (x, 0, top + .09)) for x in (-.3, 0, .3)]), paint('#3f7a35')),
        'leaves': flat(k.join(leaves), paint('#6fbf4a', shade=.55)),
        'buds': flat(k.join(buds), paint('#ff6f61')),
        'arch': flat(arch, paint('#8a93a8', metal=.7, rough=.4)),
        'hood': flat(hood, paint('#e8e2d0')),
        'lamp': flat(lamp, glow('#ff6fd8', 1.0)),
    }
