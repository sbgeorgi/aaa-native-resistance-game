# kiln run props.py --sheet     builds every asset of this file and draws contact sheets
# kiln docs bevel               looks up a function; kiln docs prints them all
import kiln as k


@k.asset('crate', cls='prop', variants={'long': {'w': 1.1}})
def crate(w=.6, h=.5):
    """A wooden crate with an iron band. The defaults can be changed with -p w=.8 or in a variant."""
    body = k.bevel(k.box((w, .6, h)), .012, 2)
    band = k.bevel(k.box((w + .02, .62, .05)), .006, 2)
    return {'body': k.Part(body, mat=oak()), 'band': k.Part(band, mat=iron())}


# a material is a function of position: k.P is the point in metres, z up
@k.material
def oak(worn=.6):
    grain = k.fbm(k.P * (3, 30, 30), detail=5, rough=.6, warp=.4)
    base = k.mix(k.hex('#5d3f25'), k.hex('#a07a4d'), grain)
    edge = k.smoothstep(.55, .8, k.fbm(k.P * 9, detail=3))
    return k.Mat(base=k.mix(base, k.hex('#c9ab7d'), edge * worn), rough=.75 - .2 * grain, height=.0008 * grain)


@k.material
def iron():
    spots = k.smoothstep(.45, .7, k.fbm(k.P * 25, detail=4))
    return k.Mat(base=k.mix(k.hex('#4a4c50'), k.hex('#6b4530'), spots), metal=1 - spots, rough=.4 + .4 * spots)
