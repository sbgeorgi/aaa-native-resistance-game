"""American crocodile (tideborn tools/forge/crocodile.py): an edit of an existing model, not a new build. Weld the trimmed
Mint crocodile (CC0 1.0), reshape it toward C. acutus, paint the olive-to-belly vertex colour, weight a 23-bone rig, key
idle, walk, run, attack, hit and death, write crocodile.glb, crocodile-lod.glb and crocodile.meta.json.

  cd examples/tideborn
  kiln run lib/crocodile_rig.py      # first: the skin, which only the asset pipeline can make
  kiln eval - < crocodile.py         # eval, not run: the script edits files, it registers no asset
"""
import json
import os

import numpy as np
import kiln as k
import crocodile_model as cm
import crocodile_anim as ca

CREDIT = 'Mint "Crocodile" (mint.gg/free-3d-models/crocodile), CC0 1.0; re-rigged and animated for Tideborn 0.18'
OUT = k.profile['out']
RIG = f'{OUT}/crocodile-rig.glb'
if not os.path.exists(RIG):
    raise FileNotFoundError(f'{RIG} is missing: run  kiln run lib/crocodile_rig.py')

src, P, F, uv, J = cm.load()
N = cm.normals(P, F)
bones = cm.bones_of(J)
names = list(bones)
full = k.mesh(P, F, uv=uv)
Wt = cm.skin(P, F, N, J, bones)
C = ca.make_clips(bones, J)

s = k.load(RIG)
rig = s.rig()
joint = np.array([rig.bones.index(n) for n in names])
order = np.argsort(-Wt, axis=1, kind='stable')[:, :4]
full['joints'] = joint[order]
full['weights'] = np.take_along_axis(Wt, order, 1)
full['color'] = cm.paint(P, N, J)
full['normal'] = N

# height: the skinned mesh at the first idle frame
D, p = C.clips['idle'][0]
posed = sum(Wt[:, i:i + 1] * ((P - bones[n][0]) @ D[n].T + p[n]) for i, n in enumerate(names))
height = round(float(np.ptp(posed[:, 2])), 3)

for name, frames in sorted(C.clips.items()):  # the shipped order
    keys = [C.pose(D, p) for D, p in frames]
    rig.clip(name, (len(keys) - 1) / ca.PLAY, lambda u, keys=keys: keys[round(u * (len(keys) - 1))],
             loop=name in ('idle', 'walk', 'run'), fps=ca.PLAY)
    rig.reduce(name, angle=0.1, dist=0.0005)
s.set_rig(rig)

s.node('crocodile-rig-rig').name = 'CrocodileRig'
s.add_material('Material_0', base_image=src.image('diffuse'), normal_image=src.image('normal'), mr_image=src.image('orm'))
mat = len(s.materials) - 1


def save(mesh, file, cap_kb):
    mesh['mat'] = np.full(len(mesh.f), mat)
    mesh['color'] = np.clip(mesh['color'], 0, 1)  # decimation reaches 1.0000001, which the writer keeps as float32
    s['Crocodile'].mesh = mesh
    return k.save(s, f'{OUT}/{file}', meshopt=True, quantize='all', webp=True, quality=80, cap_kb=cap_kb)


lod0 = full.decimate(19000)
done = [save(lod0, 'crocodile.glb', 745)]
small = []
for image in s.images:
    if image.startswith('Material_0') and not image.endswith('_mr'):
        path = f'{OUT}/_crocodile-{image}.png'
        k.image_save(path, k.resize(s.image(image), 512, 512, filter='box'), lossless=True)
        s.set_image(image, path)
        small.append(path)
done.append(save(lod0.decimate(4800), 'crocodile-lod.glb', 315))
for path in small:
    os.remove(path)

meta = {'file': 'crocodile.glb', 'lod': 'crocodile-lod.glb', 'height': height,
        'stride': {'walk': C.stats['walk'], 'run': C.stats['run']}, 'attack': C.stats['attack'],
        'bones': {'root': 'Hips', 'head': 'Head', 'neck': 'Neck', 'spine': ['Spine', 'Chest'], 'jaw': 'Jaw'},
        'tris': [d['tris'] for d in done], 'source': CREDIT}
with open(f'{OUT}/crocodile.meta.json', 'w', encoding='utf-8') as f:
    json.dump(meta, f, indent=2)
    f.write('\n')
print(json.dumps({'meta': meta, 'bytes': [d['bytes'] for d in done],
                  'jaw_verts': int((Wt[:, names.index('Jaw')] > 0.5).sum())}))
