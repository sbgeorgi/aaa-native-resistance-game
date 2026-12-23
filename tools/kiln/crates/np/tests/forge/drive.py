"""Builds the geometry of an asset script (asset.py on FORGE_PATH) and prints shapes and content sums; the script runs unchanged.
The few functions that need Blender get a plain stand-in here. The same file runs under CPython and in our interpreter."""
import os
import sys
import time

import numpy as np

sys.path[:0] = os.environ['FORGE_PATH'].split(';')
import sea_lib as s
import swim_lib as w


def show(name, x):
    if isinstance(x, np.ndarray):
        f = x.ravel().astype(float)
        print(name, x.shape, x.dtype, '%.17g %.17g %.17g' % (np.abs(f).sum(), f.sum(), (f * np.cos(np.arange(len(f)) * 0.7)).sum()))
    elif isinstance(x, s.Piece):
        show(name + '.hi', x.hi)
        show(name + '.lo', x.lo)
    elif isinstance(x, s.Geo):
        show(name, vars(x))
    elif isinstance(x, dict):
        for k in sorted(x, key=str):
            show(f'{name}.{k}', x[k])
    elif isinstance(x, (list, tuple)):
        if x and all(isinstance(v, (int, float)) for v in x):
            show(name, np.array(x, float))
        else:
            for i, v in enumerate(x):
                show(f'{name}.{i}', v)
    elif isinstance(x, float):
        show(name, np.array([x]))
    elif isinstance(x, (int, str, type(None))):
        print(name, x)
    else:
        print(name, type(x).__name__)


def fuse(geos, voxel, mat, keep_tip=True):
    n = np.cumsum([0] + [len(g.v) for g in geos])
    f = np.concatenate([np.where(g.f >= 0, g.f + k, -1) for g, k in zip(geos, n)])
    return s.Geo(np.concatenate([g.v for g in geos]), f, mat, tip=np.concatenate([g.tip for g in geos]) if keep_tip else None)


class Bone:
    def __init__(self, name, parent): self.name, self.parent = name, parent


class Rig(w.Rig):
    def __init__(self, id, body, spine, extra):
        self.body, self.spine = body, list(spine)
        self.root = self.spine[0]
        self.names = list({**spine, **extra})
        self.span = {n: sorted((spine[n][0].y + body.u0, spine[n][1].y + body.u0)) for n in self.spine} if body else {}
        self.arm = self.data = self
        self.bones = []
        for n, b in {**spine, **extra}.items():
            self.bones.append(Bone(n, next((o for o in self.bones if o.name == b[2]), None)))

    def key(self, name, seconds, fn, loop=False):
        n = round(seconds * w.FPS)
        show('clip.' + name, [fn(f / n) for f in range(0, n + 1, 5)])


def forge(id, hi, lo, rig, clips, *a, **k):
    for part, geos in (('hi', hi), ('lo', lo)):
        for i, g in enumerate(geos):
            show(f'{id}.{part}.{i}', g)
            show(f'{id}.{part}.{i}.normals', g.normals())
            if part == 'lo':
                show(f'{id}.{part}.{i}.weights', rig.weights(g))
    clips(rig)


s.fuse, s.lowpoly, w.Rig, w.forge = fuse, lambda geo, tris, voxel=None: geo, Rig, forge
s.mat, w.hide = lambda kind, *a, **k: kind, lambda *a, **k: None

import asset  # after the stand-ins: `from sea_lib import mat` must find them

for k, fn in asset.ASSETS.items():
    t = time.time()
    show(k, fn())
    if os.environ.get('FORGE_TIME'):
        print('TIME', k, round(time.time() - t, 3))
