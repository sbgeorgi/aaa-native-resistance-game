import kiln as k
from station import paint, flat


@k.asset('floor_panel', cls='prop', kind='texture', size=1, tile=True)
def floor_panel():
    """1 x 1 m deck plate: four bevelled plates, bolts, a drain grille; repeats without seams."""
    base = k.at(k.box((1.2, 1.2, .02)), (0, 0, -.02))
    plates = k.join([k.at(k.bevel(k.box((.47, .47, .03)), .016, 1), (sx * .25, sy * .25, 0))
                     for sx in (-1, 1) for sy in (-1, 1)])
    bolts = k.join([k.at(k.cyl(.018, .012, 8), (sx * .25 + ix * .18, sy * .25 + iy * .18, .018))
                    for sx in (-1, 1) for sy in (-1, 1) for ix in (-1, 1) for iy in (-1, 1)])
    grille = k.join([k.at(k.bevel(k.box((.22, .025, .012)), .005, 1), (.25, -.25 + i * .05, .018))
                     for i in range(-2, 3)])
    dots = k.join([k.at(k.box((.12, .022, .006)), (-.25 + i * .045, .25 - i * .0, .016), rot=(0, 0, 45))
                   for i in (-2, 0, 2)])
    return {
        'base': flat(base, paint('#2f3447')),
        'plates': flat(plates, paint('#7d879c', rough=.55, metal=.35, shade=.5)),
        'bolts': flat(bolts, paint('#b8bfce', rough=.35, metal=.7)),
        'grille': flat(grille, paint('#4a4f63', metal=.6)),
        'marks': flat(dots, paint('#e0a13f')),
    }
