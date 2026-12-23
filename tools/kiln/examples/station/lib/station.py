"""Shared palette of the space station: flat colours with a little baked shade."""
import kiln as k


@k.material
def paint(colour, rough=.65, metal=0.0, shade=.45):
    ao = k.ao(.12)
    return k.Mat(base=k.mix(k.hex(colour) * (1 - shade), k.hex(colour), ao),
                 rough=rough, metal=metal)


@k.material
def glow(colour, strength=2.0):
    return k.Mat(base=k.hex(colour), emissive=k.hex(colour), glow=strength, rough=.4, to='constant')


def flat(mesh, mat, **kw):
    """A flat-shaded part that keeps its own triangles."""
    return k.Part(k.flat(mesh), mat=mat, low='same', uv='new', **kw)
