"""The crocodile's skeleton as a skinned GLB with a dummy mesh: an edit script cannot make a skin, so crocodile.py loads
this file for its joints and puts the real mesh, maps and clips in.  cd examples/tideborn && kiln run lib/crocodile_rig.py"""
import kiln as k
import crocodile_model as cm


@k.asset('crocodile-rig', cls='prop', tris=100, lod=[], cap_kb=0, ground=None)
def rig():
    _, _, _, _, J = cm.load()
    bones = cm.bones_of(J)
    r = k.Rig({n: (tuple(h), tuple(t), p) for n, (h, t, p) in bones.items()})
    body = k.mesh([[0, 0, 0.3], [0.1, 0, 0.3], [0, 0.1, 0.3], [0, 0, 0.4]], [[0, 2, 1], [0, 1, 3], [0, 3, 2], [1, 2, 3]])
    return {'Crocodile': k.Part(body, mat=k.Mat(base=0.8, to='constant'), low='same'), 'rig': r}
