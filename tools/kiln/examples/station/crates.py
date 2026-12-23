import kiln as k
from station import paint, glow, flat


@k.asset('crate', cls='prop', variants={
    'medical': {'w': .7, 'd': .5, 'h': .4, 'body': '#e8e2d0', 'mark': 'MED', 'trim': '#d8473f'},
    'tech': {'w': .9, 'd': .55, 'h': .45, 'body': '#3f7f8c', 'mark': 'TECH'},
})
def crate(w=.6, d=.6, h=.5, body='#d9a441', trim='#4a4f63', mark='FOOD'):
    """Three crates: crate (rations), crate-medical, crate-tech. Cargo crate with chunky corner posts, a lid, a stencil and a status light."""
    shell = k.at(k.bevel(k.box((w - .05, d - .05, h - .05)), .03, 1), (0, 0, h / 2))
    posts = k.join([k.at(k.bevel(k.box((.085, .085, h)), .025, 1), (sx * (w / 2 - .0425), sy * (d / 2 - .0425), h / 2))
                    for sx in (-1, 1) for sy in (-1, 1)])
    rails = [k.at(k.box((w - .12, .045, .06)), (0, sy * (d / 2 - .03), z)) for sy in (-1, 1) for z in (.045, h - .045)]
    rails += [k.at(k.box((.045, d - .12, .06)), (sx * (w / 2 - .03), 0, z)) for sx in (-1, 1) for z in (.045, h - .045)]
    lid = k.at(k.bevel(k.box((w * .62, d * .62, .05)), .02, 1), (0, 0, h - .012))
    plate = k.at(k.box((w * .56, .016, h * .38)), (0, -d / 2 + .022, h * .5))
    text = k.at(k.text(mark, size=h * .17, depth=.012, weight=.2), (0, -d / 2 + .012, h * .5), rot=(90, 0, 0))
    handles = k.join([k.tube([(s * (w / 2 - .03), -.09, h * .62), (s * (w / 2 + .02), -.09, h * .62),
                              (s * (w / 2 + .02), .09, h * .62), (s * (w / 2 - .03), .09, h * .62)], .016, 6)
                      for s in (-1, 1)])
    led = k.at(k.box((.04, .014, .025)), (w / 2 - .14, -d / 2 + .02, h * .78))
    return {
        'shell': flat(shell, paint(body)),
        'posts': flat(posts, paint(trim, metal=.3)),
        'rails': flat(k.join(rails), paint(trim, metal=.3)),
        'lid': flat(lid, paint(body, shade=.3)),
        'plate': flat(plate, paint('#2f3447')),
        'mark': flat(text, paint('#f4efe0')),
        'handles': flat(handles, paint('#8a93a8', metal=.8, rough=.35)),
        'led': flat(led, glow('#3fdc6a', 1.0)),
    }
