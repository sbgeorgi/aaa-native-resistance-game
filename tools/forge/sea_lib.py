"""Sea kit: high poly in numpy -> bake -> game GLB -> judging sheet, all headless. One asset = 1.5 to 2.5 minutes.

RECIPE (tools/forge/chests.py is the worked example; copy its last lines)
  1. New file tools/forge/<yours>.py:
       import os, sys; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
       import sea_lib as s
       from sea_lib import mat
       def marker():
           p = s.block((.4, .3, .6), mat('limestone', algae=.3), 1, relief=s.waves(.13, .09), side='-y').at(z=.3)
           p += s.scatter(p, lambda i: s.barnacles(mat('barnacle'), i), 6, 1, s.shelter_mask(.3)).hi_only()
           return dict(nodes={'marker': (p, (0, 0, 0))}, tris=900, lod=250)
       ASSETS = {'marker': marker}
       if __name__ == '__main__':
           pick, sheet_only = s.only(ASSETS)
           for i in pick:
               if not sheet_only:
                   s.reset(); s.build(i, **ASSETS[i]())
               s.sheet(i)
  2. Run it from the repo root (always give it a time limit, 400 s is plenty):
       "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" -b --factory-startup -t 4 --python-exit-code 1 --python tools/forge/<yours>.py -- --only marker
     add --sheet to redo only the picture. Re-pack by hand: node tools/pack-props.mjs public/props/marker.glb --cap 450 --tris 5000
  3. READ assets/props-source/<id>-sheet.jpg, crop and enlarge what looks odd, fix, repeat. Three rounds is normal.
  Ships public/props/<id>.glb + <id>-lod.glb; the numbers go to assets/props-source/<id>.json.

SPACE  Metres, z up, on z=0. Front = -y here = +z in the game. Each node's origin is its pivot. A lid pivots on its back top edge
  and opens with rotation.x = -1.85 (NEGATIVE) in three.js.

PARTS  Every builder returns a Piece = (high geos, matching low geos). a + b joins, .at(x, y, z, rx, ry, rz, s) places (degrees),
  .warp(f) bends both, .dens(k) texel density, .hi_only() = detail that exists only in the bake (free triangles).
  Hard: block plank tube rope band rivet lathe sweep rrect ring curve resample.  Carving, as relief= on block/plank:
  carve(f1, f2, depth=) or pattern(f, depth) around stamp(rows, cell) waves rays lines, each limited by within().
  Living: coral_branch coral_brain(size=(x, y, z)) sponge_tubes sea_fan kelp barnacles shell drift. Spread: scatter + up_mask / shelter_mask.
  Own shape: fuse(geos, voxel) then lowpoly(geo, tris). Soft growth: sway(piece, h) -> attribute `_sway` in three.js, 0 root to 1 tip.
MATERIALS  mat(kind, sand, algae, pink, wear, pigment, glow, glow_from, tint); kinds are the keys of KINDS. Edge wear, crevice dirt and
  contact shadow are automatic. Warm, saturated base colours survive the water; greys and browns turn to teal mush.
BUILD  build(id, nodes, tris=, lod=, cap_kb=). Heroes size=1024, orm=512; small props size=512, orm=256, cap_kb=150.
  sea_fan needs alpha=True, two_sided=True, cage=0.04 (a card strays further from its high than a solid does); kelp two_sided=True; glow needs emissive=True. Leave gpu=False: the GPU bake
  (under a machine-wide lock) hung twice for over 140 s in its first colour pass on a shared RTX 4060 and has never finished here.

ASSEMBLY  Places over 4 m (wreck, court, arch): one bake cannot cover them, so bake a few MODULES once and place many copies.
    mods = {'drum': s.lathe(...), 'slab': s.block(...), 'crust': s.coral_brain(..., hi=(200, 100))}     # each round its own origin, 0.3 to 3 m
    puts = [s.put('drum', 1, 2, .3, rz=40), s.put('slab', rx=90, s=1.1, tint='#eadfd0'), s.put('slab', bend=fn, mirror=True)]
    puts += s.moved(fallen, x=3, ry=80)                                                     # a group of puts moved as one
    s.assemble('sunken-plaza', mods, puts, tris=16000, lod=4500, cap_kb=1200, lod_kb=400, lods={'drum': 40})
    s.sheet('sunken-plaza', looks=[(x, y, z, azimuth, elevation, metres)] * 6)              # Blender metres; the first two are under water
  put: bend(v) first (wrap a straight plank on a hull, v is n,3), then s, mirror, rx ry rz, x y z. Keep s within 0.8 to 1.25. node='lid' makes
  a second node. lod=False leaves a small thing out of the LOD. Mirrored and inside-out copies get their winding back by themselves.
  What it does for you: joints within 1.2 mm weld and shade smooth, faces under the sand or inside the pile are deleted, the caps hold, and the
  shade BETWEEN copies goes into vertex colours (three.js multiplies them in by itself), so a hull is dark inside and stones sit on the ground.
  Good to know: end-to-end panels run on without a seam when every other one is mirrored. 'tint' must stay light (#d8.. to #ff..). A module's own
  bake must not hold sand or shadow of one fixed place: it is turned. Work out metres: 2048 over 14 m2 of modules = 365 texels a metre (chest quality).
  Memory: keep all highs together under 350k triangles (1.1 MB per thousand in the bake) (res=0.012 on 2 m panels; coral_brain hi=(140, 70), sponge_tubes hi_seg=28,
  res=0.012, barnacles hi_seg=14, rows=5: a cluster of the default ones is 7k).

COST (measured, 4 builds side by side)  chests 90-105 s, 1.15-1.7 GB; six breakables 130 s, 1.5 GB; coral group 82 s, 0.9 GB; kelp 9 s.
  The bake is most of it. Run at most TWO makers at once with 3 GB free, four with 6 GB. Sheets queue on their own lock.

MISTAKES ALREADY MADE
  - Hole in the asset, or the floor shows through: a face points inwards (own _loft order), not a culling fault. Check the winding first.
  - Smears or a neighbour's colour on a surface: the bake catches anything within cage (12 mm) outside and depth (50 mm) inside. Keep loose
    parts more than 12 mm off, or push them properly into the surface; lower depth for thin stacked boards.
  - Black rims on thin walls: two high surfaces closer than the cage. Give the wall thickness or a lo_profile that follows the high.
  - High poly over about 700k triangles: memory passes 1.3 GB. Raise res= (0.0055 is enough for carving at 1024), use stretch= on long blocks.
  - A bed full of coins: real low coins cost 7k tris. Bake them flat with hi_only() and stand 10-15 real ones on top.
  - Chips on pale stone read as black spots: keep chips at 0.02-0.03. White stone clips at noon: use limestone with a tint.
  - A carving finer than 4 texels (about 8 mm on a chest) turns to noise: stamp cell >= 0.009.
  - Gold is 0.62 metal on purpose: a pure metal mirrors sky or water and goes grey-green.
  - Do not write COLOR_0 (three.js tints with it), and do not add lights or shadows to the albedo: the kit bakes contact only.
  - Long thin strips waste the atlas (a 9-blade kelp filled 23 %): cut them into charts (chart=) and use size=512.
  - Sheet error '#p0 not there': the shared browser stalled. It retries six times; then run again with --sheet.
  - Sheet panels: 'sea' is the target look (colour lost by distance). 'engine.ts lights' is today's game, where red goes black.
"""
import contextlib
import ctypes
import http.server
import json
import math
import os
import shutil
import subprocess
import sys
import tempfile
import threading
import time

import bpy
import numpy as np
from mathutils import Euler, Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lib  # noqa: E402  (reset, decimate, tris)

ROOT = lib.ROOT
DIR = os.environ.get('TIDE_OUT', 'props')  # props | deep: which public folder this run ships to
PUBLIC = f'{ROOT}/public/{DIR}'
SOURCE = f'{ROOT}/assets/{DIR}-source'
WEB = 'C:/Users/georg/.claude/bin/web.exe'
T0 = time.time()


def log(*a):
    print(f'[sea {time.time() - T0:6.1f}s]', *a, flush=True)


# ---------- process: reset, lock, memory ----------

def reset(threads=4):
    """Empty scene, Cycles on CPU with `threads` threads."""
    lib.reset()
    bpy.context.preferences.edit.use_global_undo = False  # an undo step would copy every high poly
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.render.threads_mode, sc.render.threads = 'FIXED', threads
    MATS.clear()


def _alive(pid):
    h = ctypes.windll.kernel32.OpenProcess(0x1000, False, pid)
    if not h:
        return False
    code = ctypes.c_ulong()
    ctypes.windll.kernel32.GetExitCodeProcess(h, ctypes.byref(code))
    ctypes.windll.kernel32.CloseHandle(h)
    return code.value == 259


@contextlib.contextmanager
def gpu_lock(name='gpu', wait=900, stale=600):
    """Machine-wide mkdir lock shared by every maker. Taken over when its owner process is dead or it is older than `stale` s."""
    # serial: one 8 GB GPU / one software-GL browser page at a time (parallel EEVEE contexts crash the driver)
    d = os.path.join(tempfile.gettempdir(), f'tideborn-{name}.lock')
    own, end = os.path.join(d, 'pid'), time.time() + wait
    while True:
        try:
            os.mkdir(d)
            break
        except FileExistsError:
            try:
                age = time.time() - os.path.getmtime(d)
                pid = int(open(own).read()) if os.path.exists(own) else 0
                if (pid and not _alive(pid)) or age > stale or (not pid and age > 5):
                    grave = f'{d}.{os.getpid()}'
                    os.rename(d, grave)  # atomic: only one waiter wins the takeover
                    shutil.rmtree(grave, ignore_errors=True)
                    continue
            except (FileNotFoundError, PermissionError, ValueError):
                pass
        if time.time() > end:
            raise TimeoutError(f'{d} held for over {wait} s')
        time.sleep(0.3)
    with open(own, 'w') as f:
        f.write(str(os.getpid()))
    try:
        yield
    finally:
        shutil.rmtree(d, ignore_errors=True)


def peak_mb():
    """Peak private memory of this process in MB."""
    class C(ctypes.Structure):
        _fields_ = [('cb', ctypes.c_ulong), ('faults', ctypes.c_ulong)] + [(f'x{i}', ctypes.c_size_t) for i in range(8)]
    c = C()
    ctypes.windll.kernel32.GetCurrentProcess.restype = ctypes.c_void_p
    ctypes.windll.psapi.GetProcessMemoryInfo(ctypes.c_void_p(ctypes.windll.kernel32.GetCurrentProcess()), ctypes.byref(c), ctypes.sizeof(c))
    return round(c.x7 / 1e6)


# ---------- seeded noise (numpy, metres in, about -1..1 out) ----------

_PERM = {}


def noise(p, seed=0):
    """Gradient noise at points p (n,3)."""
    if seed not in _PERM:
        r = np.random.default_rng(seed + 7001)
        g = r.normal(size=(256, 3))
        _PERM[seed] = (np.tile(r.permutation(256), 3), g / np.linalg.norm(g, axis=1, keepdims=True))
    perm, grad = _PERM[seed]
    i = np.floor(p).astype(np.int64)
    f = p - i
    i &= 255
    w = f * f * f * (f * (f * 6 - 15) + 10)
    out = np.zeros(len(p))
    for cx in (0, 1):
        for cy in (0, 1):
            for cz in (0, 1):
                h = perm[perm[perm[i[:, 0] + cx] + i[:, 1] + cy] + i[:, 2] + cz]
                k = (w[:, 0] if cx else 1 - w[:, 0]) * (w[:, 1] if cy else 1 - w[:, 1]) * (w[:, 2] if cz else 1 - w[:, 2])
                out += k * ((f - (cx, cy, cz)) * grad[h]).sum(1)
    return out * 1.6


def fbm(p, seed=0, octaves=4, gain=0.5):
    out, a, n = np.zeros(len(p)), 1.0, 0.0
    for o in range(octaves):
        out += a * noise(p * 2.03 ** o, seed + o)
        n += a
        a *= gain
    return out / n


def smooth(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


# ---------- geometry ----------

class Geo:
    """One mesh piece in numpy: v (n,3), f (m,4; -1 as 4th = triangle), uv (m,4,2) metres or None (= smart project later),
    loc (n,3) texture space that follows the piece, cav (n,) 0..1 carved recess, tip (n,) 0..1 growth tip, sway (n,)."""

    def __init__(self, v, f, mat, uv=None, loc=None, cav=None, tip=None, sway=None, pid=0.0, dens=1.0):
        self.v, self.f, self.mat, self.uv = np.asarray(v, float), np.asarray(f, np.int64), mat, uv
        n = len(self.v)
        self.loc = self.v.copy() if loc is None else loc
        self.cav = np.zeros(n) if cav is None else cav
        self.tip = np.zeros(n) if tip is None else tip
        self.sway = np.zeros(n) if sway is None else sway
        self.pid, self.dens = pid, dens

    def copy(self):
        g = Geo(self.v.copy(), self.f, self.mat, self.uv, self.loc, self.cav, self.tip, self.sway, self.pid, self.dens)
        return g

    def normals(self):
        a, b, c = self.v[self.f[:, 0]], self.v[self.f[:, 1]], self.v[self.f[:, 2]]
        d = np.where((self.f[:, 3] >= 0)[:, None], self.v[self.f[:, 3]], a)
        fn = np.cross(c - a, d - b)
        t = self.f[:, 3] < 0
        fn[t] = np.cross(b - a, c - a)[t]
        out = np.zeros_like(self.v)
        for k in range(4):
            ok = self.f[:, k] >= 0
            for ax in range(3):
                out[:, ax] += np.bincount(self.f[ok, k], fn[ok, ax], len(self.v))
        return out / np.maximum(np.linalg.norm(out, axis=1, keepdims=True), 1e-12)

    def push(self, d):
        """Displace along vertex normals by d (n,) metres."""
        self.v = self.v + self.normals() * d[:, None]
        return self


class Piece:
    """High geos and the low geos they bake onto. Compose with +, place with at(), bend with warp()."""

    def __init__(self, hi=(), lo=()):
        self.hi, self.lo = list(hi), list(lo)

    def __add__(self, o):
        return Piece(self.hi + o.hi, self.lo + o.lo)

    def __radd__(self, o):  # so sum([...]) works
        return self if o == 0 else o + self

    def _map(self, fn):
        out = Piece([g.copy() for g in self.hi], [g.copy() for g in self.lo])
        for g in out.hi + out.lo:
            fn(g)
        return out

    def at(self, x=0, y=0, z=0, rx=0, ry=0, rz=0, s=1):
        """Copy scaled by s (number or 3-tuple, no mirroring), rotated (degrees, XYZ), then moved."""
        m = np.array(Euler([math.radians(a) for a in (rx, ry, rz)]).to_matrix())

        def fn(g):
            g.v = (g.v * s) @ m.T + (x, y, z)
        return self._map(fn)

    def warp(self, fn):
        """Copy with v = fn(v) on every vertex; the texture space follows."""
        def f(g):
            g.v = fn(g.v)
        return self._map(f)

    def dens(self, k):
        """Copy with texel density k (0.4 for insides and backs)."""
        def f(g):
            g.dens = k
        return self._map(f)

    def hi_only(self):
        """Detail that only exists in the bake (rivets, tiny barnacles)."""
        return Piece(self.hi, [])

    def bounds(self):
        v = np.concatenate([g.v for g in self.hi + self.lo])
        return v.min(0), v.max(0)


def _pid(seed):
    return float(np.random.default_rng(seed + 31).random())


def _box(xs, ys, zs):
    """Surface grid of a box from three coordinate lists: unique lattice points, outward quads, one UV chart per side."""
    ax = [np.asarray(a, float) for a in (xs, ys, zs)]
    n = [len(a) for a in ax]
    key = lambda i, j, k: (i * n[1] + j) * n[2] + k
    keys, uvs = [], []
    for a in range(3):
        b, c = (a + 1) % 3, (a + 2) % 3
        for side in (0, 1):
            B, C = np.meshgrid(np.arange(n[b] - 1), np.arange(n[c] - 1), indexing='ij')
            B, C = B.ravel(), C.ravel()
            cor = [(0, 0), (1, 0), (1, 1), (0, 1)]
            if not side:
                cor = cor[::-1]
            q, u = [], []
            for db, dc in cor:
                ijk = [None] * 3
                ijk[a], ijk[b], ijk[c] = np.full(len(B), (n[a] - 1) * side), B + db, C + dc
                q.append(key(*ijk))
                sgn = 1 if side else -1
                u.append(np.stack([ax[b][B + db] * sgn + 20 * (2 * a + side), ax[c][C + dc]], 1))
            keys.append(np.stack(q, 1))
            uvs.append(np.stack(u, 1))
    f = np.concatenate(keys)
    un, inv = np.unique(f, return_inverse=True)
    v = np.stack([ax[0][un // (n[1] * n[2])], ax[1][un // n[2] % n[1]], ax[2][un % n[2]]], 1)
    return v, inv.reshape(f.shape), np.concatenate(uvs)


def _round(p, h, r):
    q = np.clip(p, -(h - r), h - r)
    d = p - q
    L = np.linalg.norm(d, axis=1, keepdims=True)
    n = d / np.maximum(L, 1e-9)
    return np.where(L > 1e-9, q + n * r, p), n


SIDES = {'+x': (0, 1, 1), '-x': (0, -1, 1), '+y': (1, 1, 0), '-y': (1, -1, 0), '+z': (2, 1, 0), '-z': (2, -1, 0)}


def block(size, mat, seed=0, r=0.012, wear=0.004, chips=0.012, relief=None, side='-y', cuts=(1, 1, 1), res=0.0075, long=False, stretch=1.0):
    """Rounded block with soft wobble (`wear` m) and chipped edges (`chips` m), centred on the origin.
    relief(a, b) -> depth 0..1 plus `relief.depth` m (default 0.008) is carved on `side`; a, b are the in-plane metres.
    low: rounded box, `cuts` inner segments per axis (108 tris at 1,1,1); long=True: 8-sided prism along x (28 + 16*cuts[0] tris)."""
    h = np.asarray(size, float) / 2
    r = min(r, h.min() * 0.95)
    off = np.random.default_rng(seed).uniform(-40, 40, 3)
    wob = lambda p: wear * fbm((p + off) * 5.0, seed, 3)
    ax = [np.linspace(-a, a, int(np.clip(math.ceil(2 * a / (res * (stretch if k == 0 else 1))), 4, 420)) + 1) for k, a in enumerate(h)]
    p, f, _ = _box(*ax)
    v, n = _round(p, h, r)
    d = wob(p)
    s = np.sort(h - np.abs(p), axis=1)
    if chips:
        e = 1 - smooth(s[:, 1], 0, chips * 2.2)
        d -= chips * e * np.clip(fbm((p + off) * 22, seed + 5, 3) * 1.8 - 0.15, 0, 1) + chips * 0.12 * e
    cav = np.zeros(len(p))
    if relief:
        a, sg, _ = SIDES[side]
        i, j = [k for k in range(3) if k != a]
        on = smooth(n[:, a] * sg, 0.75, 0.98)
        cav = np.clip(relief(p[:, i], p[:, j]), 0, 1) * on
        d -= cav * getattr(relief, 'depth', 0.008)
    g = Geo(v + n * d[:, None], f, mat, loc=p + off, cav=cav, pid=_pid(seed))
    if long:
        c = r * 0.8
        hx, hy, hz = h
        sec = np.array([(-hy + c, -hz), (hy - c, -hz), (hy, -hz + c), (hy, hz - c), (hy - c, hz), (-hy + c, hz), (-hy, hz - c), (-hy, -hz + c)])
        xs = np.linspace(-hx, hx, cuts[0] + 2)
        lo = _loft(np.stack([np.stack([np.full(8, x), sec[:, 0], sec[:, 1]], 1) for x in xs]), mat)
    else:
        c = r * 0.9
        lx = [np.concatenate([[-a], np.linspace(-a + c, a - c, k + 1), [a]]) for a, k in zip(h, cuts)]
        lp, lf, uv = _box(*lx)
        lo = Geo(_round(lp, h, c)[0], lf, mat, uv=uv)
    lo.pid = g.pid
    q = np.clip(lo.v, -h, h)
    ln = _round(q, h, r)[1]
    lo.v = lo.v + ln * wob(q)[:, None]
    return Piece([g], [lo])


def plank(L, W, T, mat, seed=0, cuts=2, splits=2, wear=0.004, chips=0.008, r=0.006, res=0.005, grain=0.0016, relief=None, side='-y'):
    """Board along x (L long, W wide in z, T thick in y): raised grain, end splits, wavy worn edges."""
    P = block((L, T, W), mat, seed, r=r, wear=wear * 0.4, chips=chips, relief=relief, side=side, cuts=(cuts, 1, 1), res=res, long=True, stretch=1.0 if relief else 2.6)
    rng = np.random.default_rng(seed + 11)
    g = P.hi[0]
    x, z = g.v[:, 0], g.v[:, 2]
    q = np.stack([x * 2.2, g.v[:, 1] * 24, z * 60], 1) + rng.uniform(-30, 30, 3)
    d = grain * (np.abs(noise(q, seed)) - 0.35) * 1.8 * (1 - 0.6 * g.cav)
    for _ in range(splits):
        end, z0, ln = rng.choice([-1, 1]), rng.uniform(-0.36, 0.36) * W, rng.uniform(0.08, 0.26) * L
        near = np.clip(1 - (L / 2 - x * end) / ln, 0, 1)
        w = 0.0012 + 0.0035 * near
        d -= np.sqrt(near) * min(0.009, T * 0.4) * np.exp(-((z - z0 - 0.008 * noise(np.stack([x * 9, x * 0, x * 0 + z0 * 50], 1), seed + 3)) / w) ** 2)
    g.push(d)
    o = rng.uniform(-20, 20)

    def wavy(v):
        k = np.stack([v[:, 0] * 2.6 + o, np.sign(v[:, 2]) * 3.1, v[:, 2] * 0], 1)
        v = v.copy()
        v[:, 2] += np.abs(v[:, 2]) / (W / 2) * noise(k, seed + 4) * wear * 1.6
        v[:, 1] += noise(np.stack([v[:, 0] * 1.6 + o, v[:, 0] * 0, v[:, 0] * 0], 1), seed + 9) * wear * 1.2
        return v
    return P.warp(wavy)


def _loft(rings, mat, closed=False, caps=True, chart=None, arc=None, loop=True):
    """Skin (k, m, 3) rings (counter-clockwise seen from the end). chart: metres of length per UV island. loop=False: open strip."""
    k, m = rings.shape[:2]
    mm = m if loop else m - 1
    I, J = np.meshgrid(np.arange(k if closed else k - 1), np.arange(mm), indexing='ij')
    I, J = I.ravel(), J.ravel()
    J1, I1 = (J + 1) % m, (I + 1) % k
    f = np.stack([I * m + J, I * m + J1, I1 * m + J1, I1 * m + J], 1)
    per = np.linalg.norm(np.roll(rings, -1, 1) - rings, axis=2).mean(0)
    U = np.concatenate([[0], np.cumsum(per)])
    st = np.linalg.norm(np.roll(rings.mean(1), -1, 0) - rings.mean(1), axis=1)
    if st[:-1].sum() < 1e-6 or arc is not None:
        st = np.linalg.norm(np.roll(rings, -1, 0) - rings, axis=2).mean(1)
    V = np.concatenate([[0], np.cumsum(st)])
    ch = np.floor(V[I] / chart) if chart else np.zeros(len(I))
    uv = np.stack([np.stack([U[J], V[I]], 1), np.stack([U[J + 1], V[I]], 1), np.stack([U[J + 1], V[I + 1]], 1), np.stack([U[J], V[I + 1]], 1)], 1)
    uv[:, :, 0] += (ch * 20)[:, None]
    fs, us = [f], [uv]
    if caps and not closed and loop:
        for e, ring in ((0, rings[0]), (1, rings[-1])):
            c = ring - ring.mean(0)
            a = c[0] / max(np.linalg.norm(c[0]), 1e-9)
            t = rings[-1].mean(0) - rings[-2].mean(0) if e else rings[1].mean(0) - rings[0].mean(0)
            b = np.cross(t / max(np.linalg.norm(t), 1e-9), a) * (1 if e else -1)
            w = np.stack([c @ a, c @ b], 1) - (30 + 20 * e, 7)
            idx = [(0, i, i + 1) for i in range(1, m - 1)]
            if not e:
                idx = [t_[::-1] for t_ in idx]
            fs.append(np.array([(*[(k - 1) * m * e + i for i in t_], -1) for t_ in idx]))
            us.append(np.array([[w[i] for i in t_] + [(0, 0)] for t_ in idx]))
    return Geo(rings.reshape(-1, 3), np.concatenate(fs), mat, uv=np.concatenate(us))


def curve(pts, n):
    """Catmull-Rom through control points, n samples evenly spaced along the length."""
    p = np.asarray(pts, float)
    q = np.concatenate([[2 * p[0] - p[1]], p, [2 * p[-1] - p[-2]]])
    t = np.linspace(0, len(p) - 1, max(n * 4, 40))
    i = np.minimum(t.astype(int), len(p) - 2)
    u = (t - i)[:, None]
    a, b, c, d = q[i], q[i + 1], q[i + 2], q[i + 3]
    s = 0.5 * (2 * b + (c - a) * u + (2 * a - 5 * b + 4 * c - d) * u ** 2 + (3 * b - a - 3 * c + d) * u ** 3)
    return resample(s, n)


def resample(p, n):
    p = np.asarray(p, float)
    L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
    t = np.linspace(0, L[-1], n)
    return np.stack([np.interp(t, L, p[:, k]) for k in range(3)], 1)


def sweep(path, section, mat, radius=1.0, up=None, closed=False, caps=True, chart=0.7, twist=0.0):
    """Sweep a counter-clockwise 2D section (k,2) along path (n,3). radius: number or (n,). up: fixes the section's +y side
    (straps, bands); without it the frame is parallel transported (rope, branches). Section x axis = tangent-left."""
    p, s = np.asarray(path, float), np.asarray(section, float)
    t = np.gradient(p, axis=0) if not closed else np.roll(p, -1, 0) - np.roll(p, 1, 0)
    t /= np.maximum(np.linalg.norm(t, axis=1, keepdims=True), 1e-9)
    if up is not None:
        n = np.broadcast_to(np.asarray(up, float), p.shape)
        n = n - t * (n * t).sum(1, keepdims=True)
    else:
        n = np.empty_like(p)
        a = np.eye(3)[np.argmin(np.abs(t[0]))]
        n[0] = a - t[0] * (a @ t[0])
        for i in range(1, len(p)):
            n[i] = n[i - 1] - t[i] * (n[i - 1] @ t[i])
    n = n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
    b = np.cross(n, t)
    R = np.broadcast_to(np.asarray(radius, float), len(p))[:, None, None]
    if twist:
        a = np.linspace(0, twist, len(p))[:, None]
        sx, sy = s[:, 0] * np.cos(a) - s[:, 1] * np.sin(a), s[:, 0] * np.sin(a) + s[:, 1] * np.cos(a)
    else:
        sx, sy = (np.broadcast_to(s[:, k], (len(p), len(s))) for k in (0, 1))
    return _loft(p[:, None] + (sx[..., None] * b[:, None] + sy[..., None] * n[:, None]) * R, mat, closed, caps, chart)


def ring(k, r=1.0):
    a = np.arange(k) * 2 * math.pi / k
    return np.stack([np.cos(a) * r, np.sin(a) * r], 1)


def tube(path, radius, mat, seed=0, lo_seg=6, lo_steps=6, hi_seg=20, bumps=0.0, freq=20.0, res=0.006, tip=False, chart=0.7, closed=False, caps=True):
    """Round branch or pole through control points; radius a number or one value per control point. bumps: noise height in m."""
    path = np.asarray(path, float)
    L = np.linalg.norm(np.diff(path, axis=0), axis=1).sum()
    rad = np.broadcast_to(np.asarray(radius, float), len(path))
    out = []
    for n, k in ((int(np.clip(L / res, 6, 500)), hi_seg), (lo_steps + 1, lo_seg)):
        P = curve(path, n) if len(path) > 2 else resample(path, n)
        if closed:
            P = resample(np.concatenate([path, path[:1]]), n + 1)[:-1]
        r = np.interp(np.linspace(0, 1, len(P)), np.linspace(0, 1, len(rad)), rad)
        g = sweep(P, ring(k), mat, r * (1.0 if k == hi_seg else 1.04), closed=closed, chart=chart, caps=caps)
        u = np.repeat(np.linspace(0, 1, len(P)), k)
        g.loc = np.stack([u * L, *(ring(k)[np.tile(np.arange(k), len(P))] * r.mean()).T], 1) + _pid(seed) * 37
        if tip:
            g.tip = u
        if bumps:
            g.push(bumps * fbm(g.v * freq, seed, 3))
        g.pid = _pid(seed)
        out.append(g)
    return Piece(out[:1], out[1:])


def rope(path, r, mat, seed=0, lo_seg=5, lo_steps=8, strands=3, lay=7.0, closed=False, hi_seg=9):
    """Laid cord along a dense or control path: high = twisted strands, low = one tube. lay: strand pitch in radii."""
    path = np.asarray(path, float)
    if closed:
        path = np.concatenate([path, path[:1]])
    L = np.linalg.norm(np.diff(path, axis=0), axis=1).sum()
    n = int(np.clip(L / (r * 0.55), 12, 900))
    P = resample(path, n)
    t = np.gradient(P, axis=0)
    t /= np.linalg.norm(t, axis=1, keepdims=True)
    nn = np.empty_like(P)
    a = np.eye(3)[np.argmin(np.abs(t[0]))]
    nn[0] = a - t[0] * (a @ t[0])
    for i in range(1, n):
        nn[i] = nn[i - 1] - t[i] * (nn[i - 1] @ t[i])
    nn /= np.linalg.norm(nn, axis=1, keepdims=True)
    b = np.cross(nn, t)
    ph, hi = np.linspace(0, L / (r * lay) * 2 * math.pi, n), []
    for s in range(strands):
        a = ph + s * 2 * math.pi / strands
        q = P + (np.cos(a)[:, None] * b + np.sin(a)[:, None] * nn) * r * 0.48
        g = sweep(q, ring(hi_seg), mat, r * 0.56 * (1 + 0.07 * noise(q * 60, seed + s)), chart=None)
        g.loc = np.stack([np.repeat(np.linspace(0, L, n), hi_seg), np.tile(np.arange(hi_seg) * r, n), np.full(n * hi_seg, s * 3.0)], 1)
        g.pid = _pid(seed + s)
        hi.append(g)
    lo = sweep(resample(path, lo_steps + 1)[:-1] if closed else resample(path, lo_steps + 1), ring(lo_seg), mat, r * 1.0, closed=closed)
    return Piece(hi, [lo])


def rrect(w, t, r=None, k=3):
    """Rounded-rectangle section w wide (x), t thick (y), its underside at y=0."""
    r = min(w, t) * 0.45 if r is None else r
    out = []
    for cx, cy, a0 in ((w / 2 - r, r, -90), (w / 2 - r, t - r, 0), (-w / 2 + r, t - r, 90), (-w / 2 + r, r, 180)):
        for a in np.radians(np.linspace(a0, a0 + 90, k)):
            out.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return np.array(out)


def rivet(mat, r=0.011, h=0.006):
    """Domed rivet on the z=0 plane, bake detail only."""
    a = np.linspace(0, 1, 6)
    return lathe([(r * math.cos(x * math.pi / 2), h * math.sin(x * math.pi / 2)) for x in a[:-1]] + [(0.0, h)], mat, hi_seg=14, soften=0).hi_only()


def band(path, w, t, mat, up, seed=0, rivets=0.0, rivet_r=0.011, dents=0.0015):
    """Metal strap lying on a surface: path = centre line on that surface, up = its outward normal (3,) or (n,3) per point.
    rivets: spacing in m (0 = none). The low follows the given path points, so give rounded corners 3 points."""
    path = np.asarray(path, float)
    U = np.broadcast_to(np.asarray(up, float), path.shape)
    L = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])
    m = int(np.clip(L[-1] / 0.005, 8, 700))
    x = np.linspace(0, L[-1], m)
    P, N = (np.stack([np.interp(x, L, a[:, k]) for k in range(3)], 1) for a in (path, U))
    sec = rrect(w, t, k=3)
    top = np.stack([np.linspace(sec[5, 0], sec[6, 0], 12), np.full(12, t)], 1)[1:-1]
    g = sweep(P, np.concatenate([sec[:6], top, sec[6:]]), mat, up=N, chart=None)
    g.loc = g.v + _pid(seed) * 30
    g.push(dents * fbm(g.v * 14, seed, 3) - dents * 1.5 * np.clip(fbm(g.v * 45, seed + 2, 2) - 0.25, 0, 1))
    c = min(w, t) * 0.3
    lo = sweep(path, [(w / 2, 0), (w / 2, t - c), (w / 2 - c, t), (-w / 2 + c, t), (-w / 2, t - c), (-w / 2, 0)], mat, up=U)
    out = Piece([g], [lo])
    if rivets:
        k = max(2, round((L[-1] - w) / rivets) + 1)
        for s in np.linspace(w / 2, L[-1] - w / 2, k):
            c0 = np.array([np.interp(s, L, path[:, a]) for a in range(3)])
            nn = np.array([np.interp(s, L, U[:, a]) for a in range(3)])
            out += rivet(mat, rivet_r, rivet_r * 0.55)._map(lambda q: setattr(q, 'v', _align(q.v, nn) + c0 + nn * t * 0.9))
    return out


def _align(v, n):
    q = Vector(np.asarray(n, float).tolist()).normalized()
    return v @ np.array(q.to_track_quat('Z', 'Y').to_matrix()).T


def on(piece, p, n, spin=0.0, s=1.0):
    """Stand a z-up piece on point p with its z along normal n, spun (degrees) about it."""
    a = math.radians(spin)
    m = np.array([[math.cos(a), -math.sin(a), 0], [math.sin(a), math.cos(a), 0], [0, 0, 1]])

    def fn(g):
        g.v = _align((g.v * s) @ m.T, n) + p
    return piece._map(fn)


def lathe(profile, mat, seed=0, lo_seg=12, hi_seg=96, disp=None, soften=2, res=0.004, lo_profile=None, lo_push=True):
    """Turn (r, z) points about z; listed bottom to top on the outside (outward normals), then down the inside for hollow forms.
    disp(theta, s, v) -> metres, s = metres along the profile. low uses lo_profile or the same points."""
    pr = np.asarray(profile, float)

    def build(q, k, disp):
        if len(q) > 1 and q[0][0] == 0:
            q = np.concatenate([[(1e-5, q[0][1])], q[1:]])
        if q[-1][0] == 0:
            q = np.concatenate([q[:-1], [(1e-5, q[-1][1])]])
        a = np.arange(k) * 2 * math.pi / k
        R = np.stack([np.stack([r * np.cos(a), r * np.sin(a), np.full(k, z)], 1) for r, z in q])
        g = _loft(R, mat, caps=False, arc=True)
        # flat, disc-like runs get planar UVs; walls get unrolled ones; a new island at each hard profile corner
        d = np.diff(q, axis=0)
        ang = np.unwrap(np.arctan2(d[:, 1], d[:, 0]))
        I = np.repeat(np.arange(len(q) - 1), k)
        ch = np.concatenate([[0], np.cumsum(np.abs(np.diff(ang)) > math.radians(48))])
        flat = np.array([np.abs(d[ch == c, 1]).sum() < 0.6 * np.abs(d[ch == c, 0]).sum() for c in range(ch[-1] + 1)])[ch]
        rm = np.array([q[:, 0][:-1][ch == c].mean() * 0.5 + q[:, 0][1:][ch == c].mean() * 0.5 for c in range(ch[-1] + 1)])[ch]
        sgn = np.sign(d[:, 0]) if len(d) else 1
        J = np.tile(np.arange(k), len(q) - 1)
        s = np.concatenate([[0], np.cumsum(np.linalg.norm(d, axis=1))])
        uv = np.empty((len(I), 4, 2))
        for c, (dj, di) in enumerate(((0, 0), (1, 0), (1, 1), (0, 1))):
            th, rr = (J + dj) * 2 * math.pi / k, q[I + di, 0]
            wall = np.stack([th * rm[I], s[I + di]], 1)
            disc = np.stack([np.cos(th) * rr, np.sin(th) * rr * -sgn[I]], 1)
            uv[:, c] = np.where(flat[I][:, None], disc, wall) + np.stack([ch[I] * 20.0, ch[I] * 0], 1)
        g.uv = uv
        g.loc = R.reshape(-1, 3) + _pid(seed) * 23
        g.pid = _pid(seed)
        if disp:
            th = np.tile(a, len(q))
            g.push(disp(th, np.repeat(s * total / max(s[-1], 1e-9), k), g.v))
        return g
    hp = pr
    for _ in range(soften):  # Chaikin
        a, b = hp[:-1], hp[1:]
        hp = np.concatenate([hp[:1], np.stack([a * 0.75 + b * 0.25, a * 0.25 + b * 0.75], 1).reshape(-1, 2), hp[-1:]])
    total = np.linalg.norm(np.diff(hp, axis=0), axis=1).sum()
    if soften:
        q = resample(np.c_[hp, hp[:, 0] * 0], int(np.clip(total / res, len(pr), 400)))[:, :2]
    else:
        q = hp
    hi = build(q, hi_seg, disp)
    lo = build(np.asarray(lo_profile if lo_profile is not None else pr, float), lo_seg, disp if lo_push else None)
    return Piece([hi], [lo])


# ---------- blender round trips: fuse, lowpoly ----------

def fuse(geos, voxel, mat, keep_tip=True):
    """Voxel union of overlapping geos into one skin (branching corals); tip is carried over from the nearest source vertex."""
    ob = _object('fuse', [g for g in geos])
    m = ob.modifiers.new('r', 'REMESH')
    m.mode, m.voxel_size = 'VOXEL', voxel
    g = _read(ob, mat)
    if keep_tip:
        from mathutils.kdtree import KDTree
        src, tp = np.concatenate([q.v for q in geos]), np.concatenate([q.tip for q in geos])
        kd = KDTree(len(src))
        for i, v in enumerate(src):
            kd.insert(v, i)
        kd.balance()
        g.tip = np.array([tp[kd.find(v)[1]] for v in g.v])
    return g


def lowpoly(geo, tris, voxel=None):
    """Collapse-decimated copy of one high geo (no UVs: they are smart-projected at build)."""
    ob = _object('low', [geo])
    if voxel:
        m = ob.modifiers.new('r', 'REMESH')
        m.mode, m.voxel_size = 'VOXEL', voxel
        me = bpy.data.meshes.new_from_object(ob.evaluated_get(bpy.context.evaluated_depsgraph_get()))
        ob.modifiers.clear()
        ob.data = me
    lib.decimate(ob, tris)
    g = _read(ob, geo.mat)
    if geo.sway.any():
        raise ValueError('set sway after lowpoly()')
    return g


def _read(ob, mat):
    ev = ob.evaluated_get(bpy.context.evaluated_depsgraph_get())
    me = ev.to_mesh()
    v = np.empty(len(me.vertices) * 3)
    me.vertices.foreach_get('co', v)
    n = np.empty(len(me.polygons), np.int64)
    me.polygons.foreach_get('loop_total', n)
    if n.max(initial=0) > 4:
        raise RuntimeError('n-gons in _read')
    li = np.empty(len(me.loops), np.int64)
    me.loops.foreach_get('vertex_index', li)
    f = np.full((len(n), 4), -1, np.int64)
    s = np.concatenate([[0], np.cumsum(n)[:-1]])
    for k in range(4):
        ok = n > k
        f[ok, k] = li[s[ok] + k]
    ev.to_mesh_clear()
    d = ob.data
    bpy.data.objects.remove(ob, do_unlink=True)
    bpy.data.meshes.remove(d)
    return Geo(v.reshape(-1, 3), f, mat)


def _object(name, geos, low=False, origin=(0, 0, 0)):
    """One Blender object from geos. High: material attributes loc/pid/cav/tip. Low: UVs, density, sway."""
    me = bpy.data.meshes.new(name)
    off = np.concatenate([[0], np.cumsum([len(g.v) for g in geos])])
    f = np.concatenate([np.where(g.f >= 0, g.f + o, -1) for g, o in zip(geos, off)])
    ok = f >= 0
    cnt = ok.sum(1)
    v = np.concatenate([g.v for g in geos]) - origin
    me.vertices.add(len(v))
    me.vertices.foreach_set('co', v.astype(np.float32).ravel())
    me.loops.add(int(cnt.sum()))
    me.loops.foreach_set('vertex_index', f[ok].astype(np.int32))
    me.polygons.add(len(f))
    me.polygons.foreach_set('loop_start', np.concatenate([[0], np.cumsum(cnt)[:-1]]).astype(np.int32))
    mats = []
    for g in geos:
        if g.mat not in mats:
            mats.append(g.mat)
    for m in mats:
        me.materials.append(m)
    me.polygons.foreach_set('material_index', np.concatenate([np.full(len(g.f), mats.index(g.mat), np.int32) for g in geos]))
    me.polygons.foreach_set('use_smooth', np.ones(len(f), bool))

    def attr(n, kind, dom, data, key='value'):
        a = me.attributes.new(n, kind, dom)
        a.data.foreach_set(key, data.astype(np.float32 if kind != 'INT' else np.int32).ravel())
    if low:
        uv = np.concatenate([g.uv if g.uv is not None else np.zeros((len(g.f), 4, 2)) for g in geos])
        # every geo and chart gets its own spot, so touching charts never merge into one island
        uv[..., 0] += np.concatenate([np.full((len(g.f), 1), 500.0 * i) for i, g in enumerate(geos)])
        me.uv_layers.new(name='UVMap').data.foreach_set('uv', uv[ok].astype(np.float32).ravel())
        attr('dens', 'FLOAT', 'FACE', np.concatenate([np.full(len(g.f), g.dens) for g in geos]))
        attr('nouv', 'FLOAT', 'FACE', np.concatenate([np.full(len(g.f), g.uv is None, float) for g in geos]))
        sw = np.concatenate([g.sway for g in geos])
        if sw.any():
            attr('_SWAY', 'FLOAT', 'POINT', sw)
    else:
        attr('loc', 'FLOAT_VECTOR', 'POINT', np.concatenate([g.loc for g in geos]), 'vector')
        for k in ('cav', 'tip'):
            attr(k, 'FLOAT', 'POINT', np.concatenate([getattr(g, k) for g in geos]))
        attr('pid', 'FLOAT', 'POINT', np.concatenate([np.full(len(g.v), g.pid) for g in geos]))
    me.update(calc_edges=True)
    if me.validate(verbose=False):
        log(f'{name}: mesh had invalid faces, repaired')
    ob = bpy.data.objects.new(name, me)
    ob.location = origin
    bpy.context.scene.collection.objects.link(ob)
    return ob


# ---------- organic builders ----------

def drift(size, mat, seed=0, lo=(14, 6), lumps=0.25, power=2.0):
    """Low heap (sand drift, silt, treasure bed) on z=0: size = (x, y, height); power 4 = flat top, steep rim."""
    out = []
    for a, b in ((90, 60), lo):
        r = np.linspace(0, 1, b + 1)[::-1]
        th = np.arange(a) * 2 * math.pi / a
        w = 1 + 0.18 * noise(np.stack([np.cos(th) * 1.4, np.sin(th) * 1.4, th * 0 + seed], 1), seed)
        V = np.stack([np.stack([np.cos(th) * k * w * size[0] / 2, np.sin(th) * k * w * size[1] / 2, np.full(a, size[2] * (1 - k ** power) ** 1.3)], 1) for k in np.maximum(r, 1e-4)])
        V[..., 2] *= 1 + lumps * noise(V.reshape(-1, 3) * (3 / max(size[0], 0.1)) + seed, seed + 1).reshape(V.shape[:2])
        g = _loft(V, mat, caps=False, arc=True)
        g.uv = g.v[g.f][..., :2]
        g.pid = _pid(seed)
        out.append(g)
    return Piece(out[:1], out[1:])


def coral_branch(h, mat, seed=0, levels=4, r=0.028, spread=34, lo_tris=700, stems=3, flat=1.0, voxel=None):
    """Staghorn-like colony, h tall, on z=0. flat < 1 squeezes it into a fan plane (y)."""
    rng, segs = np.random.default_rng(seed), []

    def grow(p, d, L, rad, lev):
        q = p + d * L
        mid = (p + q) / 2 + rng.normal(size=3) * L * 0.07
        g = sweep(curve([p, mid, q], 9), ring(10), mat, np.linspace(rad, rad * 0.72, 9))
        g.tip = np.repeat(np.linspace(1 - (lev + 1) / (levels + 1), 1 - lev / (levels + 1), 9), 10)
        segs.append(g)
        if not lev:
            c = lathe([(rad * 0.72, 0), (rad * 0.62, rad * 0.5), (0, rad * 0.8)], mat, hi_seg=10, soften=1).hi[0]
            c.v, c.tip = _align(c.v, d) + q, np.ones(len(c.v))
            segs.append(c)
            return
        for i in range(2 if rng.random() < 0.72 else 3):
            ax = rng.normal(size=3)
            ax = ax - d * (ax @ d)
            ax /= np.linalg.norm(ax)
            a = math.radians(rng.uniform(0.55, 1.2) * spread)
            e = d * math.cos(a) + ax * math.sin(a) + (0, 0, 0.18)
            grow(q, e / np.linalg.norm(e), L * rng.uniform(0.7, 0.92), rad * 0.74, lev - 1)
    for i in range(stems):
        a = i * 2 * math.pi / stems + rng.uniform(0, 1)
        d = np.array([math.cos(a) * 0.55, math.sin(a) * 0.55, 1.0])
        grow(np.array([math.cos(a), math.sin(a), 0]) * r * 0.8, d / np.linalg.norm(d), h * 0.33, r, levels - 1)
    segs.append(drift((r * 6, r * 6, r * 1.6), mat, seed).hi[0])
    top = max(g.v[:, 2].max() for g in segs)
    for g in segs:
        g.v = g.v * (h / top, h / top * flat, h / top)
    g = fuse(segs, voxel or max(0.0035, h / 110), mat)
    low = lowpoly(g, lo_tris)
    low.tip = np.clip(low.v[:, 2] / h, 0, 1)
    g.push(0.0016 * noise(g.v * 160, seed) + 0.002 * noise(g.v * 40, seed + 1))
    return Piece([g], [low])


def coral_brain(size, mat, seed=0, ridge=0.007, pitch=0.022, lo=(14, 7), hi=(420, 210)):
    """Meandering brain-coral dome on z=0; size = (x, y, height)."""
    out, off = [], np.random.default_rng(seed).uniform(-9, 9, 3)
    s = np.asarray(size, float) * (0.5, 0.5, 1)
    for i, (a, b) in enumerate((hi, lo)):
        k = np.linspace(-0.12, 1, b + 1) * math.pi / 2
        th = np.arange(a) * 2 * math.pi / a
        V = np.stack([np.stack([np.cos(th) * max(math.cos(e), 1e-4) * s[0], np.sin(th) * max(math.cos(e), 1e-4) * s[1], np.full(a, max(math.sin(e), 0) * s[2] - 0.02 * (e < 0))], 1) for e in k])
        g = _loft(V, mat, caps=False, arc=True)
        g.push(0.10 * s.min() * noise(g.v * 0.9 / s.min() + off, seed))
        if i == 0:
            q = g.v + 0.35 * pitch * np.stack([noise(g.v * 1.1 / pitch / 3 + o, seed + o) for o in (3, 5, 8)], 1)
            m = np.sin(fbm(q / pitch / 2.6, seed + 2, 2) * 13)  # folded contour lines read as meanders
            g.cav = smooth(-m, -0.35, 0.75)
            g.tip = 1 - g.cav
            g.push(-ridge * g.cav)
        else:
            g.uv = None
        g.pid = _pid(seed)
        out.append(g)
    return Piece(out[:1], out[1:])


def sponge_tubes(h, mat, seed=0, n=5, r=0.05, lo_seg=8, hi_seg=72, res=0.004):
    """Cluster of open tube sponges on z=0, tallest h."""
    rng, out = np.random.default_rng(seed), Piece()
    for i in range(n):
        H, R = h * (1 if i == 0 else rng.uniform(0.4, 0.85)), r * rng.uniform(0.8, 1.15)
        pr = [(R * 0.62, 0), (R * 0.8, H * 0.3), (R * 0.95, H * 0.75), (R * 1.04, H * 0.95), (R * 0.95, H), (R * 0.76, H * 0.97), (R * 0.66, H * 0.8), (R * 0.45, H * 0.5), (0, H * 0.45)]
        p = lathe(pr, mat, seed + i, lo_seg=lo_seg, hi_seg=hi_seg, soften=2, res=res,
                  disp=lambda th, s, v: 0.10 * R * noise(v * 1.6 / R, seed + i) + 0.05 * R * np.sin(th * 9 + 2 * noise(v * 12, seed)) * 0.5)
        for g in p.hi + p.lo:
            g.tip = np.clip(g.v[:, 2] / H, 0, 1)
        a, lean = rng.uniform(0, 6.28), rng.uniform(0.1, 0.34) if i else 0.05
        d = r * 1.5 * (i > 0)
        out += p.warp(lambda v: v + np.stack([math.cos(a) * (d + v[:, 2] * lean + v[:, 2] ** 2 * 0.3), math.sin(a) * (d + v[:, 2] * lean), v[:, 2] * 0], 1))
    return out


def sea_fan(w, h, mat, seed=0, r=0.009, card=(6, 8), bend=0.08):
    """Lacy gorgonian fan in the xz plane. Low = curved cards: build with alpha=True (cut-out), two_sided=True and cage=0.04."""
    rng, hi = np.random.default_rng(seed), []
    n = 46
    ang = np.radians(np.linspace(-62, 62, n) + rng.uniform(-1, 1, n))
    for i, a in enumerate(ang):  # radial veins with wobble, merging toward the stem
        t = np.linspace(0.06, 1 * rng.uniform(0.86, 1.0) * (1 - 0.12 * abs(a)), 26)
        aa = a * np.clip(t * 1.7, 0, 1) ** 0.6 + 0.035 * noise(np.stack([t * 9, t * 0 + i, t * 0], 1), seed)
        P = np.stack([np.sin(aa) * t * w * 0.62, 0 * t, np.cos(aa) * t * h * 0.98], 1)
        g = sweep(P, ring(6), mat, r * (0.34 + 0.75 * (1 - t) ** 2))
        g.tip = np.repeat(t, 6)
        hi.append(g)
    for k in np.linspace(0.16, 0.93, 30):  # cross links
        m = np.linspace(-1, 1, 150)
        aa = np.radians(62) * m * min(k * 1.7, 1) ** 0.6
        kk = k + 0.022 * noise(np.stack([m * 24, m * 0 + k * 40, m * 0], 1), seed + 2)
        on_ = kk < 0.9 * (1 - 0.12 * np.abs(np.radians(62) * m))
        P = np.stack([np.sin(aa) * kk * w * 0.62, 0 * m, np.cos(aa) * kk * h * 0.98], 1)
        run = np.flatnonzero(on_)
        if len(run) > 6:
            g = sweep(P[run], ring(5), mat, r * 0.3)
            g.tip = np.full(len(g.v), k)
            hi.append(g)
    st = tube([(0, 0, -0.01), (0.004, 0, h * 0.08), (0, 0, h * 0.2)], [r * 2.6, r * 1.7, r * 1.1], mat, seed, lo_seg=5, lo_steps=2)
    xs, zs = np.linspace(-w * 0.58, w * 0.58, card[0] + 1), np.linspace(0, h, card[1] + 1)
    V = np.array([[(x, 0, z) for x in xs] for z in zs])
    lo = _loft(V, mat, caps=False, loop=False)
    fan = Piece(hi, [lo]) + st
    fan = fan.warp(lambda v: np.stack([v[:, 0], v[:, 1] + bend * ((v[:, 0] / w) ** 2 * 4 + 0.6 * noise(np.stack([v[:, 0] * 3, v[:, 2] * 3, v[:, 0] * 0], 1), seed)), v[:, 2]], 1))
    return sway(fan, h)


def kelp(h, mat, seed=0, blades=None, w=0.11, blade=0.5, r=0.009, lo_steps=7):
    """One kelp stipe with ruffled blades (default 9 per metre) on z=0; sway weight grows with height. Build with two_sided=True."""
    rng, blades = np.random.default_rng(seed), blades or max(4, round(9 * h))
    ctl = np.array([(0.05 * h * math.sin(k * 2.2 + seed) * k, 0.05 * h * math.cos(k * 1.7 + seed) * k, h * k) for k in np.linspace(0, 1, 6)])
    out, C = tube(ctl, np.linspace(r, r * 0.45, 6), mat, seed, lo_seg=4, lo_steps=lo_steps, tip=True), curve(ctl, 200)
    for i in range(blades):
        k = 0.12 + 0.88 * (i + 0.5 * rng.random()) / blades
        p, az, L = C[min(int(k * 199), 199)], i * 137.5 + rng.uniform(-20, 20), blade * rng.uniform(0.75, 1.15) * (1.1 - 0.35 * k)
        geos = []
        for a, b in ((90, 15), (5, 2)):
            u, m = np.linspace(0, 1, a + 1), np.linspace(-1, 1, b + 1)
            U, M = np.meshgrid(u, m, indexing='ij')
            wd = w / 2 * np.sin(np.pi * np.clip(U * 0.93 + 0.05, 0, 1)) ** 0.7
            ruff = w * 0.16 * np.abs(M) ** 2 * np.sin(U * 26 + M * 2 + i)
            V = np.stack([U * L * 0.72, M * wd, L * (0.45 * U - 0.62 * U ** 2) + (ruff if a > 9 else 0)], 2)
            g = _loft(V, mat, caps=False, loop=False)
            g.tip = np.clip(k * 0.6 + U.ravel() * 0.4, 0, 1)
            g.loc = V.reshape(-1, 3) + i * 3.0
            g.pid = _pid(seed + i)
            geos.append(g)
        out += Piece(geos[:1], geos[1:]).at(*p, rz=az)
    return sway(out, h)


def sway(piece, h, power=1.5):
    """Sway weight 0 at the root (z=0) to 1 at height h, shipped as the float attribute _SWAY (three.js: `_sway`)."""
    def f(g):
        g.sway = np.clip(g.v[:, 2] / h, 0, 1) ** power
    return piece._map(f)


def barnacles(mat, seed=0, n=7, r=0.014, area=0.05, hi_seg=30, rows=9):
    """Cluster of acorn barnacles on z=0. Bake detail when small; keep .lo (6-sided cones) above r=0.02."""
    rng, out = np.random.default_rng(seed), Piece()
    for i in range(n):
        R, a, d = r * rng.uniform(0.5, 1.2), rng.uniform(0, 6.28), area * math.sqrt(rng.random())
        p = lathe([(R, 0), (R * 0.78, R * 0.6), (R * 0.5, R * 0.95), (R * 0.36, R * 0.9), (R * 0.2, R * 0.45), (0, R * 0.4)], mat, seed + i, lo_seg=6, hi_seg=hi_seg, soften=1, res=R / rows,
                  lo_profile=[(R, 0), (R * 0.5, R * 0.95), (0, R * 0.5)], disp=lambda th, s, v: R * 0.07 * np.sin(th * 6 + i) * np.clip(1 - s / (R * 1.5), 0, 1))
        out += p.at(math.cos(a) * d, math.sin(a) * d, -R * 0.08, rx=rng.uniform(-12, 12), ry=rng.uniform(-12, 12), rz=rng.uniform(0, 360))
    return out


def shell(kind, size, mat, seed=0):
    """'scallop' (lying, ribs up), 'conch' (spired, lying along x) or 'cowrie', about `size` m across, on z=0."""
    if kind == 'scallop':
        geos = []
        for a, b in ((120, 40), (10, 4)):
            u, k = np.linspace(-1, 1, a + 1), np.linspace(0.04, 1, b + 1)
            A, K = np.meshgrid(np.radians(u * 68), k, indexing='xy')
            rr = K * (1 - 0.10 * np.abs(A) ** 2) * size * 0.9
            V = np.stack([np.sin(A) * rr, np.cos(A) * rr - size * 0.45, size * 0.26 * np.sin(np.pi * np.clip(K, 0, 1) ** 0.8) ** 0.8 * np.cos(A * 0.9) + size * 0.012], 2)
            if a > 20:
                rib = np.cos(A * 24)
                V[..., 2] += rib * size * 0.022 * K
                V[..., 1] += rib * size * 0.012 * (K > 0.97)
            g = _loft(V, mat, caps=False, loop=False)
            g.tip = np.repeat(k, a + 1)
            geos.append(g)
        return Piece(geos[:1], geos[1:])
    if kind == 'conch':
        X = [0, 0.10, 0.22, 0.34, 0.42, 0.55, 0.75, 0.92, 1.0]

        def R(x):
            return np.interp(x, X, [0.004, 0.055, 0.12, 0.20, 0.27, 0.25, 0.15, 0.06, 0.03])

        def past(th):  # angle past the lip, -pi..pi
            return (th - 4.2 + math.pi) % (2 * math.pi) - math.pi

        def spiral(th, a, v):  # whorls and shoulder knobs on the spire, one flared lip along the body
            x, d = v[:, 2], past(th)
            whorl = np.where(x < 0.44, 0.13 * ((x / 0.115 - th / (2 * math.pi)) % 1 - 0.6) * R(x), 0) + 0.05 * np.maximum(np.sin(th * 8), 0) ** 3 * np.exp(-((x - 0.41) / 0.035) ** 2)
            lip = np.where(d > 0, np.exp(-(d / 0.95) ** 2), np.exp(-(d / 0.16) ** 2)) * smooth(x, 0.32, 0.5) * smooth(0.98 - x, 0, 0.25)
            return whorl + 0.20 * lip
        xs = np.linspace(0, 1, 60)
        few = xs[[0, 9, 19, 25, 34, 45, 59]]
        p = lathe(np.c_[R(xs), xs], mat, seed, hi_seg=160, lo_seg=14, soften=0, disp=spiral, lo_profile=np.c_[R(few), few])
        for g in p.hi:
            d = past(np.arctan2(g.v[:, 1], g.v[:, 0]) % (2 * math.pi))
            g.tip = smooth(-d, 0.02, 0.2) * smooth(1.1 + d, 0, 0.3) * smooth(g.v[:, 2], 0.38, 0.5) * 1.2
        for g in p.hi + p.lo:
            g.loc = g.loc * size
        return p.at(z=-0.5).at(ry=90, s=size).at(z=size * 0.24)
    p = lathe([(0, -0.5), (0.2, -0.42), (0.33, -0.15), (0.34, 0.12), (0.2, 0.42), (0, 0.5)], mat, seed, lo_seg=8, hi_seg=40, soften=2, res=0.02)
    return p.at(rx=90, s=size).at(z=size * 0.22, s=(1, 1, 0.8))


def scatter(piece, make, n, seed=0, mask=None, scale=(0.7, 1.2), sink=0.0, upright=0.0, gap=0.0):
    """Encrusting growth: n copies of make(i) (a z-up Piece) stood on the high surface of `piece`, chosen by area x mask.
    mask(p, normal) -> weight; see up_mask / shelter_mask. upright 0..1 leans copies from the surface normal toward up."""
    rng, V, F, N0 = np.random.default_rng(seed), [], [], 0
    for g in piece.hi:
        q = g.f[:, 3] >= 0
        F += [g.f[:, :3] + N0, g.f[q][:, [0, 2, 3]] + N0]
        V.append(g.v)
        N0 += len(g.v)
    V, F = np.concatenate(V), np.concatenate(F)
    a, b, c = V[F[:, 0]], V[F[:, 1]], V[F[:, 2]]
    nn = np.cross(b - a, c - a)
    ar = np.linalg.norm(nn, axis=1)
    nn /= np.maximum(ar[:, None], 1e-15)
    ctr = (a + b + c) / 3
    w = ar * (mask(ctr, nn) if mask else 1)
    if w.sum() <= 0:
        raise ValueError('scatter: the mask left no surface')
    out, placed = Piece(), []
    for i in rng.choice(len(F), n * (8 if gap else 1), p=w / w.sum()):
        if len(placed) >= n:
            break
        if gap and any(np.linalg.norm(ctr[i] - q) < gap for q in placed):
            continue
        s = rng.uniform(*scale)
        d = nn[i] * (1 - upright) + np.array((0, 0, 1.0)) * upright
        out += on(make(len(placed)), ctr[i] - nn[i] * sink * s, d, rng.uniform(0, 360), s)
        placed.append(ctr[i])
    return out


def up_mask(p, n):
    return np.clip(n[:, 2], 0, 1) ** 2


def shelter_mask(z=0.25):
    """Sheltered: low down and side or under facing."""
    return lambda p, n: smooth(z - p[:, 2], 0, z) * (1 - 0.6 * np.clip(n[:, 2], 0, 1)) + 1e-6


# ---------- carving patterns: fn(a, b) -> recess 0..1 (metres in) ----------

def pattern(fn, depth=0.008):
    fn.depth = depth
    return fn


def stamp(rows, cell, soft=0.28, offset=(0, 0)):
    """Repeat a bitmap ('.' = high, '#' = carved, listed top row first) with `cell` metre pixels: stepped frets, keys, chevrons."""
    m = np.array([[c == '#' for c in r] for r in rows[::-1]], float)
    k = 8
    b = np.kron(m, np.ones((k, k)))
    for _ in range(max(1, round(soft * k))):
        b = (b * 2 + np.roll(b, 1, 0) + np.roll(b, -1, 0) + np.roll(b, 1, 1) + np.roll(b, -1, 1)) / 6
    return lambda x, z: b[np.floor((z - offset[1]) / cell * k).astype(int) % b.shape[0], np.floor((x - offset[0]) / cell * k).astype(int) % b.shape[1]]


def waves(pitch, h, z0=0.0, line=0.2):
    """A running row of curling waves, `h` tall around z0, one crest per `pitch` m."""
    def f(x, z):
        u, w = ((x / pitch) % 1 - 0.5) * pitch, z - z0
        r, th = np.hypot(u, w) / (h * 0.5), np.arctan2(w, u)
        curl = (0.5 + 0.5 * np.cos(th - r * 7.5)) * smooth(1.02 - r, 0, 0.12)
        sea = 1 - smooth(np.abs(w + h * 0.30 - 0.16 * h * np.cos(2 * math.pi * x / pitch)) / h, line * 0.35, line * 0.6)
        return np.maximum(smooth(curl, 0.52, 0.8), sea * (r > 0.95))
    return f


def rays(r0, r1, n, c=(0, 0)):
    """Ring of tapering rays (an abstract radiance, never a face)."""
    def f(x, z):
        r, th = np.hypot(x - c[0], z - c[1]), np.arctan2(z - c[1], x - c[0])
        k = np.clip((r - r0) / (r1 - r0), 0, 1)
        saw = np.abs(((th * n / (2 * math.pi)) % 1) - 0.5) * 2
        return smooth(1 - k - saw, 0, 0.18) * (r > r0) * (r < r1)
    return f


def lines(*zs, w=0.006, axis=1):
    """Incised straight lines at the given coordinates."""
    return lambda x, z: np.max([1 - smooth(np.abs((z, x)[axis == 0] - q), w * 0.4, w) for q in zs], 0)


def within(fn, x0, x1, z0, z1):
    """Limit a pattern to a rectangle."""
    return lambda x, z: fn(x, z) * ((x > x0) & (x < x1) & (z > z0) & (z < z1))


def carve(*fns, depth=0.008):
    """Union of patterns, ready for relief=."""
    return pattern(lambda x, z: np.max([f(x, z) for f in fns], 0), depth)


# ---------- materials ----------

MATS = {}


def lin(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c) + (1.0,)


class Net:
    """Tiny node-graph writer; sockets, numbers and '#hex' colours mix freely."""

    def __init__(self, name):
        self.mat = bpy.data.materials.new(name)
        self.mat.use_nodes = True
        self.nt = self.mat.node_tree
        self.nt.nodes.clear()
        self.loc, self.pid, self.cav, self.tip = self.attr('loc', 1), self.attr('pid'), self.attr('cav'), self.attr('tip')
        self.n = 0

    def node(self, kind, inputs=(), out=0, **props):
        nd = self.nt.nodes.new('ShaderNode' + kind)
        for k, v in props.items():
            setattr(nd, k, v)
        for k, v in dict(inputs).items():
            if v is None:
                continue
            if isinstance(v, bpy.types.NodeSocket):
                self.nt.links.new(v, nd.inputs[k])
            else:
                nd.inputs[k].default_value = lin(v) if isinstance(v, str) else v
        return nd.outputs[out]

    def attr(self, name, out=2):
        return self.node('Attribute', out=out, attribute_name=name)

    def m(self, op, a, b=None, clamp=False):
        return self.node('Math', {0: a, 1: b}, operation=op, use_clamp=clamp)

    def ss(self, x, a, b, lo=0.0, hi=1.0):
        return self.node('MapRange', {'Value': x, 'From Min': a, 'From Max': b, 'To Min': lo, 'To Max': hi}, interpolation_type='SMOOTHSTEP')

    def mix(self, a, b, f, mode='MIX'):
        return self.node('Mix', {0: f, 6: a, 7: b}, out=2, data_type='RGBA', blend_type=mode)

    def lerp(self, a, b, f):
        return self.node('Mix', {0: f, 2: a, 3: b}, data_type='FLOAT')

    def vec(self, scale):
        """Texture space scaled per axis, shifted per piece so no two planks share a pattern."""
        self.n += 1
        sh = self.node('CombineXYZ', {0: self.m('MULTIPLY', self.pid, 97.0 + self.n), 1: self.m('MULTIPLY', self.pid, 61.0), 2: self.n * 7.3})
        v = self.node('VectorMath', {0: self.loc, 1: scale if isinstance(scale, tuple) else (scale,) * 3}, operation='MULTIPLY')
        return self.node('VectorMath', {0: v, 1: sh}, operation='ADD')

    def fbm(self, scale, detail=4.0, rough=0.55, warp=0.0):
        """0..1 noise; scale in cycles per metre, a number or (x, y, z)."""
        return self.node('TexNoise', {'Vector': self.vec(scale), 'Scale': 1.0, 'Detail': detail, 'Roughness': rough, 'Distortion': warp})

    def cells(self, scale, feature='F1'):
        return self.node('TexVoronoi', {'Vector': self.vec(scale), 'Scale': 1.0}, feature=feature)

    def ramp(self, f, *stops):
        nd = self.nt.nodes.new('ShaderNodeValToRGB')
        el = nd.color_ramp.elements
        while len(el) < len(stops):
            el.new(0.5)
        for e, (p, c) in zip(el, stops):
            e.position, e.color = p, lin(c)
        self.nt.links.new(f, nd.inputs[0])
        return nd.outputs[0]

    def ao(self, dist, inside=False, samples=6, local=False):
        return self.node('AmbientOcclusion', {'Distance': dist}, out=1, samples=samples, inside=inside, only_local=local)


def _wood(n, dark, mid, light, worn, stain=None):
    g = n.fbm((1.6, 26, 26), 5, 0.6, 0.35)
    fine = n.fbm((5, 170, 170), 3)
    big = n.fbm(2.4, 3)
    c = n.ramp(n.m('ADD', n.m('MULTIPLY', g, 0.75), n.m('MULTIPLY', n.m('SUBTRACT', n.pid, 0.5), 0.22)), (0.24, dark), (0.40, mid), (0.56, light))
    c = n.mix(c, dark, n.m('MULTIPLY', n.ss(fine, 0.50, 0.66), 0.7))
    c = n.mix(c, light, n.m('MULTIPLY', n.ss(n.fbm((3, 95, 95), 3), 0.56, 0.7), 0.5))
    if stain:
        c = n.mix(c, stain, n.ss(big, 0.5, 0.72, 0, 0.5))
    return dict(base=c, rough=n.lerp(0.62, 0.88, g), metal=0.0, h=n.m('ADD', n.m('MULTIPLY', g, 0.6), n.m('MULTIPLY', fine, 0.5)), bump=0.0022, worn=worn, edge=0.009, wornrough=0.72)


def _metal(n, base, bright, dark, crust, crust2, cover, rough):
    a, b, s = n.fbm(9, 5, 0.6), n.fbm(38, 4, 0.65), n.fbm((9, 9, 160), 2)
    cr = n.ss(n.m('ADD', n.m('ADD', n.m('MULTIPLY', a, 0.7), n.m('MULTIPLY', b, 0.4)), n.m('MULTIPLY', n.m('SUBTRACT', 1.0, n.ao(0.03)), 0.55)), 0.86 - cover * 0.6, 1.0 - cover * 0.6)
    c = n.mix(n.mix(base, dark, n.ss(b, 0.42, 0.68)), n.mix(crust, crust2, n.ss(b, 0.4, 0.62)), cr)
    return dict(base=c, rough=n.lerp(n.lerp(rough, rough + 0.22, s), 0.9, cr), metal=n.lerp(1.0, 0.04, cr), h=n.m('ADD', n.m('MULTIPLY', b, 0.6), n.m('MULTIPLY', cr, 0.7)), bump=0.0016, worn=bright, edge=0.008, wornrough=rough * 0.85, wornmetal=1.0)


def _gold(n, d):
    """Part diffuse on purpose: a pure metal only mirrors blue sky or teal water and goes grey-green."""
    return {**d, 'metal': n.m('MULTIPLY', d['metal'], 0.62), 'wornmetal': 0.62}


def _stone(n, a, b, pit, pits=1.0, stain='#b98d55'):
    big, mid, fine = n.fbm(3.2, 4), n.fbm(16, 5, 0.62), n.fbm(110, 3)
    v = n.m('MULTIPLY', n.ss(n.cells(52), 0.34, 0.08), n.ss(mid, 0.45, 0.62))
    v = n.m('MULTIPLY', v, pits * 0.7)
    c = n.mix(n.ramp(n.m('ADD', n.m('MULTIPLY', big, 0.6), n.m('MULTIPLY', mid, 0.4)), (0.36, a), (0.62, b)), pit, n.m('MULTIPLY', v, 0.8))
    c = n.mix(c, stain, n.ss(n.fbm((5, 5, 1.6), 4, 0.6), 0.5, 0.7, 0, 0.6))
    c = n.mix(c, pit, n.ss(fine, 0.56, 0.76, 0, 0.35))
    return dict(base=c, rough=n.lerp(0.78, 0.95, mid), metal=0.0, h=n.m('SUBTRACT', n.m('ADD', n.m('MULTIPLY', mid, 0.7), n.m('MULTIPLY', fine, 0.35)), v), bump=0.0045, worn=b, edge=0.014, wornrough=0.8, shade=0.5)


def _coral(n, deep, body, tip):
    p = n.cells(150)
    t = n.m('ADD', n.tip, n.m('MULTIPLY', n.m('SUBTRACT', n.fbm(14, 3), 0.5), 0.35))
    c = n.ramp(t, (0.08, deep), (0.5, body), (0.96, tip))
    c = n.mix(c, tip, n.ss(p, 0.42, 0.12, 0, 0.45))
    return dict(base=c, rough=0.72, metal=0.0, h=n.ss(p, 0.5, 0.1), bump=0.0028, worn=tip, edge=0.008, wornrough=0.7)


def _shell(n, outer, bands, inner):
    w = n.node('TexWave', {'Vector': n.vec((30, 30, 30)), 'Scale': 1.0, 'Distortion': 3.0, 'Detail': 2.0}, out=1)
    c = n.mix(n.mix(outer, bands, n.ss(w, 0.45, 0.8, 0, 0.75)), inner, n.ss(n.m('ADD', n.tip, n.m('MULTIPLY', n.fbm(20, 3), 0.3)), 0.75, 1.15))
    return dict(base=c, rough=n.lerp(0.28, 0.5, w), metal=0.0, h=w, bump=0.0012, worn='#fff2df', edge=0.006, wornrough=0.4)


def _fibre(n, dark, mid, light, scale=(14, 240, 240)):
    a, b = n.fbm(scale, 3), n.fbm(7, 3)
    c = n.mix(n.ramp(a, (0.3, dark), (0.48, mid), (0.66, light)), dark, n.ss(b, 0.52, 0.75, 0, 0.55))
    return dict(base=c, rough=0.9, metal=0.0, h=a, bump=0.0014, worn=light, edge=0.004, wornrough=0.88)


def _linen(n):
    """Old sailcloth; what the high poly's `cav` marks is painted, faded in broad patches."""
    a, b, c = n.fbm(90, 2), n.fbm(3.2, 5, 0.6), n.fbm(11, 4)
    base = n.mix(n.ramp(b, (0.34, '#8f7d5c'), (0.50, '#cdbb93'), (0.66, '#e9dbb8')), '#a58e66', n.ss(a, 0.45, 0.62, 0, 0.35))
    base = n.mix(base, n.mix('#8e2a1c', '#c2523a', a), n.m('MULTIPLY', n.ss(n.cav, 0.42, 0.58), n.ss(c, 0.66, 0.44, 0.35, 0.95)))
    return dict(base=base, rough=0.93, metal=0.0, h=a, bump=0.0008, worn='#e9dbb8', edge=0.004, wornrough=0.93)


def _clay(n, body, dark, paint):
    a, b, th = n.fbm(7, 4), n.fbm(60, 3), n.fbm((3, 3, 90), 2)
    c = n.mix(n.mix(body, dark, n.ss(a, 0.42, 0.68)), paint, n.m('MULTIPLY', n.tip, n.ss(b, 0.72, 0.5)))
    return dict(base=c, rough=0.82, metal=0.0, h=n.m('ADD', n.m('MULTIPLY', b, 0.4), th), bump=0.0016, worn=paint, edge=0.007, wornrough=0.85)


def _plain(n, dark, light, rough=0.5, freq=30, bump=0.001, metal=0.0):
    a = n.fbm(freq, 4)
    return dict(base=n.ramp(a, (0.32, dark), (0.66, light)), rough=n.lerp(rough, rough + 0.18, a), metal=metal, h=a, bump=bump, worn=light, edge=0.004, wornrough=rough)


KINDS = {
    'wood_dark': lambda n: _wood(n, '#432818', '#7a4a2a', '#a36c3e', '#d3a066', '#5d3a2a'),
    'driftwood': lambda n: _wood(n, '#83715c', '#b7a689', '#dccfb4', '#f3ead6', '#9fa593'),
    'bronze': lambda n: _metal(n, '#c98a45', '#f0bd72', '#8a5526', '#3fa58c', '#86d6bb', 0.60, 0.34),
    'iron': lambda n: _metal(n, '#77777a', '#b9b7b2', '#4a4a4e', '#a4552a', '#c97a3c', 0.5, 0.42),
    'gold': lambda n: _gold(n, _metal(n, '#eeb04c', '#ffe08c', '#c27a30', '#8f5a2c', '#5f8f74', 0.1, 0.26)),
    'coral_stone': lambda n: _stone(n, '#b39a6e', '#dcc99e', '#86704e'),
    'limestone': lambda n: _stone(n, '#a39c84', '#cdc7b0', '#7d7560', 0.35, '#8d9a7c'),
    'coral_red': lambda n: _coral(n, '#a32a2c', '#f04e3a', '#ffd0a8'),
    'coral_orange': lambda n: _coral(n, '#b34a1c', '#ff8a34', '#ffe6b0'),
    'coral_pink': lambda n: _coral(n, '#a33a6a', '#f573a4', '#ffe0ea'),
    'coral_violet': lambda n: _coral(n, '#5a2f8c', '#a566d8', '#ecd2ff'),
    'coral_gold': lambda n: _coral(n, '#8a6a1c', '#e3b83c', '#fff2b8'),
    'sponge': lambda n: _coral(n, '#a8481c', '#ffa62e', '#ffe27a'),
    'fan': lambda n: _coral(n, '#6d1f5e', '#c9429c', '#f7a4dc'),
    'kelp': lambda n: _plain(n, '#6b7420', '#c8b23e', 0.42, (6, 40, 40), 0.0012),
    'shell': lambda n: _shell(n, '#f0d3ad', '#b8653f', '#ffb9ae'),
    'nacre': lambda n: _shell(n, '#f6e9e4', '#cfe3e6', '#ffd9e6'),
    'barnacle': lambda n: _stone(n, '#d8cfbd', '#fff8ea', '#9d8f80', 0.0, '#e8c9c0'),
    'sand': lambda n: _plain(n, '#d4ba84', '#f3e2b6', 0.92, 60, 0.002),
    'rope': lambda n: _fibre(n, '#80603a', '#c2995c', '#ebcf96'),
    'cane': lambda n: _fibre(n, '#8f6630', '#d1a052', '#f2d592', (8, 90, 90)),
    'linen': lambda n: _linen(n),
    'clay': lambda n: _clay(n, '#c76a3c', '#8d4327', '#fbe6c0'),
    'bone': lambda n: _plain(n, '#cdb98f', '#fbf2da', 0.62, 22, 0.0015),
    'pearl': lambda n: _plain(n, '#f0e6e4', '#fffaf4', 0.16, 20, 0.0),
    'greenstone': lambda n: _plain(n, '#1f6e52', '#5fc795', 0.22, 45, 0.0003),
    'dark': lambda n: _plain(n, '#2a1d16', '#4a3426', 0.95, 20, 0.0),
}


def mat(kind, sand=0.0, algae=0.0, pink=0.0, wear=1.0, pigment=None, glow=None, glow_from=None, tint=None):
    """Layered material. sand / algae / pink (coralline crust): 0..1 growth on upward or sheltered faces; wear: worn edges;
    pigment: '#hex' left in carved recesses; glow: ('#hex', strength) emission, everywhere or only in recesses (glow_from='cav')."""
    key = (kind, sand, algae, pink, wear, pigment, glow, glow_from, tint)
    if key in MATS:
        return MATS[key]
    n = Net(f'{kind}{len(MATS)}')
    d = KINDS[kind](n)
    base, rough, metal, h = d['base'], d['rough'], d['metal'], d['h']
    if tint:
        base = n.mix(base, tint, 0.45, 'MULTIPLY')
    nz = n.node('SeparateXYZ', {0: n.node('NewGeometry', out=1)}, out=2)
    patch, mottle = n.fbm(6.5, 5, 0.6), n.fbm(34, 3)
    if pigment:
        f = n.m('MULTIPLY', n.ss(n.cav, 0.25, 0.7), n.ss(mottle, 0.68, 0.42, 0.25, 0.95))
        base, rough, metal = n.mix(base, pigment, f), n.lerp(rough, 0.85, f), n.lerp(metal, 0.0, f)
    if wear:  # inside-AO is dark along convex edges: worn, lighter, broken up by noise
        e = n.m('MULTIPLY', n.ss(n.ao(d['edge'], inside=True, local=True), 0.86, 0.45), n.ss(mottle, 0.36, 0.6, 0.15, 1.0))
        e = n.m('MULTIPLY', e, 0.85 * wear, True)
        base, rough = n.mix(base, d['worn'], e), n.lerp(rough, d['wornrough'], e)
        if 'wornmetal' in d:
            metal = n.lerp(metal, d['wornmetal'], e)
    near, wide = n.ao(0.045), n.ao(0.32, samples=10)
    cr = n.m('SUBTRACT', 1.0, near)
    if algae:
        f = n.m('MULTIPLY', n.ss(n.m('ADD', patch, n.m('ADD', n.m('MULTIPLY', cr, 0.35), n.m('MULTIPLY', nz, 0.08))), 0.86 - algae * 0.4, 1.0 - algae * 0.4), 0.8)
        base, rough, metal = n.mix(base, n.mix('#5f7a34', '#9db04a', n.ss(mottle, 0.4, 0.62)), f), n.lerp(rough, 0.92, f), n.lerp(metal, 0.0, f)
        h = n.m('ADD', h, n.m('MULTIPLY', n.m('MULTIPLY', mottle, f), 0.8))
    if pink:
        q = n.fbm(9, 4, 0.6)
        f = n.m('MULTIPLY', n.ss(n.m('ADD', q, n.m('MULTIPLY', cr, 0.15)), 0.80 - pink * 0.35, 0.86 - pink * 0.35), 0.85)
        base, rough, metal = n.mix(base, n.mix('#c65f86', '#f3a3b4', n.ss(mottle, 0.4, 0.6)), f), n.lerp(rough, 0.86, f), n.lerp(metal, 0.0, f)
        h = n.m('ADD', h, n.m('MULTIPLY', f, 0.6))
    if sand:
        f = n.m('MULTIPLY', n.ss(nz, 0.55, 0.92), n.ss(n.m('ADD', n.m('MULTIPLY', patch, 0.8), n.m('MULTIPLY', cr, 0.5)), 0.78 - sand * 0.5, 0.92 - sand * 0.5))
        base, rough, metal = n.mix(base, n.mix('#d9bf88', '#f6e6bd', mottle), f), n.lerp(rough, 0.96, f), n.lerp(metal, 0.0, f)
    # one hand on every prop: cool, saturated contact shadows, slightly lifted sky-facing planes, broad hue drift
    base = n.mix(base, n.mix(base, '#5a4f63', 1.0, 'MULTIPLY'), n.m('MULTIPLY', n.ss(near, 0.95, 0.2), d.get('shade', 0.85)))
    base = n.mix(base, n.mix(base, '#8f8aa8', 1.0, 'MULTIPLY'), n.m('MULTIPLY', n.ss(wide, 0.9, 0.25), 0.55))
    base = n.mix(base, '#fff0d8', n.ss(nz, 0.2, 1.0, 0.0, 0.07))
    base = n.node('HueSaturation', {'Color': base, 'Hue': n.lerp(0.488, 0.512, patch), 'Saturation': 1.08, 'Value': n.ss(n.fbm(1.7, 2), 0.3, 0.7, 0.9, 1.1), 'Fac': 1.0})
    emit = None
    if glow:
        k = n.m('MULTIPLY', n.ss(n.cav, 0.3, 0.8), glow[1]) if glow_from == 'cav' else glow[1]
        emit = n.node('VectorMath', {0: n.node('RGB'), 'Scale': k}, operation='SCALE')
        emit.node.inputs[0].links[0].from_node.outputs[0].default_value = lin(glow[0])
    orm = n.node('CombineColor', {0: n.m('MULTIPLY', wide, n.lerp(0.45, 1.0, near)), 1: rough, 2: metal})
    bump = n.node('Bump', {'Height': h, 'Distance': d['bump'], 'Strength': 1.0})
    out = n.nt.nodes.new('ShaderNodeOutputMaterial')
    em = n.nt.nodes.new('ShaderNodeEmission')
    df = n.node('BsdfDiffuse', {'Normal': bump})
    MATS[key] = n.mat
    PASSES[n.mat.name] = dict(base=base, orm=orm, emit=emit, normal=df, em=em, out=out, nt=n.nt)
    return n.mat


PASSES = {}


def _route(which):
    for m in MATS.values():
        p = PASSES[m.name]
        if which == 'normal':
            p['nt'].links.new(p['normal'], p['out'].inputs[0])
            continue
        inp = p['em'].inputs[0]
        for l in list(inp.links):
            p['nt'].links.remove(l)
        if which == 'mask':
            inp.default_value = (1, 1, 1, 1)
        elif p[which] is None:
            inp.default_value = (0, 0, 0, 1)
        else:
            p['nt'].links.new(p[which], inp)
        p['nt'].links.new(p['em'].outputs[0], p['out'].inputs[0])


# ---------- low poly: cull, UV, normals ----------

def _select(obs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]


def _cull(objs, ground, rays_=40, warp=False):
    """Delete low faces nothing can see (buried plank sides, undersides on the ground); objects are already exploded.
    warp: start the rays above a bent quad's fold; without it a quad bent by centimetres counts as hidden by itself."""
    vs, fs, own, n0 = [], [], [], 0
    for k, o in enumerate(objs):
        me, M = o.data, o.matrix_world
        vs += [M @ v.co for v in me.vertices]
        for p in me.polygons:
            fs.append([i + n0 for i in p.vertices])
            own.append((k, p.index))
        n0 += len(me.vertices)
    bvh = BVHTree.FromPolygons(vs, fs)
    r = np.random.default_rng(1)
    d = r.normal(size=(rays_, 3))
    d = [Vector(x / np.linalg.norm(x)) for x in d]
    dead = {}
    for f, (k, i) in zip(fs, own):
        p = [vs[j] for j in f]
        c = sum(p, Vector()) / len(p)
        n = (p[1] - p[0]).cross(p[2] - p[0]) if len(p) == 3 else (p[2] - p[0]).cross(p[3] - p[1])
        if n.length < 1e-12:
            dead.setdefault(k, []).append(i)
            continue
        n.normalize()
        lift = 0.0015 + (abs((p[0] + p[2] - p[1] - p[3]).dot(n)) / 4 if warp and len(p) == 4 else 0)
        seen = False
        for q in [c] + [c.lerp(x, 0.8) for x in p]:
            if ground and q.z < 0.006 and n.z < -0.6:
                continue
            for e in d:
                e = e if e.dot(n) > 0 else -e
                if ground and e.z < 0 and q.z + e.z * 2 < 0 and q.z < 0.02:
                    continue
                if bvh.ray_cast(q + n * lift, e, 4.0)[0] is None:
                    seen = True
                    break
            if seen:
                break
        if not seen:
            dead.setdefault(k, []).append(i)
    import bmesh
    total = 0
    for k, idx in dead.items():
        bm = bmesh.new()
        bm.from_mesh(objs[k].data)
        bm.faces.ensure_lookup_table()
        bmesh.ops.delete(bm, geom=[bm.faces[i] for i in idx], context='FACES')
        bm.to_mesh(objs[k].data)
        bm.free()
        total += len(idx)
    return total


def _unwrap(objs, margin):
    from bpy_extras.mesh_utils import mesh_linked_uv_islands
    ts = bpy.context.scene.tool_settings
    ts.use_uv_select_sync = True
    for o in objs:
        flag = np.empty(len(o.data.polygons), np.float32)
        o.data.attributes['nouv'].data.foreach_get('value', flag)
        if flag.any():
            _select([o])
            o.data.polygons.foreach_set('select', flag > 0.5)
            ts.mesh_select_mode = (False, False, True)
            bpy.ops.object.mode_set(mode='EDIT')
            bpy.ops.uv.smart_project(angle_limit=math.radians(62), island_margin=0.0, scale_to_bounds=False)
            bpy.ops.object.mode_set(mode='OBJECT')
    _select(objs)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.average_islands_scale()
    bpy.ops.object.mode_set(mode='OBJECT')
    for o in objs:
        me = o.data
        uv = np.empty(len(me.loops) * 2, np.float32)
        me.uv_layers[0].data.foreach_get('uv', uv)
        uv = uv.reshape(-1, 2)
        dens = me.attributes['dens'].data
        for isl in mesh_linked_uv_islands(me):
            k = np.mean([dens[i].value for i in isl])
            li = np.concatenate([np.arange(me.polygons[i].loop_start, me.polygons[i].loop_start + me.polygons[i].loop_total) for i in isl])
            c = uv[li].mean(0)
            uv[li] = (uv[li] - c) * k + c
        me.uv_layers[0].data.foreach_set('uv', uv.ravel())
    _select(objs)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.select_all(action='SELECT')
    # box packing takes 0.3 s and fills planks, blocks and tubes as well as the exact packer does in 20-70 s
    bpy.ops.uv.pack_islands(rotate=True, rotate_method='AXIS_ALIGNED', scale=True, margin_method='FRACTION', margin=margin, shape_method='AABB')
    bpy.ops.object.mode_set(mode='OBJECT')
    area = _uv_area(objs)
    if area < 0.55:  # ragged organic islands: worth the exact packer
        bpy.ops.object.mode_set(mode='EDIT')
        bpy.ops.uv.pack_islands(rotate=True, rotate_method='CARDINAL', scale=True, margin_method='FRACTION', margin=margin, shape_method='CONCAVE')
        bpy.ops.object.mode_set(mode='OBJECT')
        area = _uv_area(objs)
    return area


def _uv_area(objs):
    area = 0.0
    for o in objs:
        me = o.data
        uv = np.empty(len(me.loops) * 2, np.float32)
        me.uv_layers[0].data.foreach_get('uv', uv)
        uv = uv.reshape(-1, 2)
        if uv.min() < -0.001 or uv.max() > 1.001:
            raise RuntimeError(f'{o.name}: UVs outside the atlas')
        for p in me.polygons:
            q = uv[p.loop_start:p.loop_start + p.loop_total]
            area += abs(np.sum(q[:, 0] * np.roll(q[:, 1], -1) - q[:, 1] * np.roll(q[:, 0], -1))) / 2
    return area


def _shade(ob, angle=38):
    """Smooth everywhere, hard only where a UV seam meets a real corner, then area-weighted normals."""
    import bmesh
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    uv = bm.loops.layers.uv.active
    for e in bm.edges:
        e.smooth = True
        if len(e.link_loops) == 2:
            a, b = e.link_loops
            seam = (a[uv].uv - b.link_loop_next[uv].uv).length > 1e-5 or (a.link_loop_next[uv].uv - b[uv].uv).length > 1e-5
            e.smooth = not (seam and e.calc_face_angle(0) > math.radians(angle))
    bm.to_mesh(ob.data)
    bm.free()
    m = ob.modifiers.new('wn', 'WEIGHTED_NORMAL')
    m.keep_sharp = True
    with bpy.context.temp_override(object=ob, active_object=ob, selected_objects=[ob]):
        bpy.ops.object.modifier_apply(modifier=m.name)


# ---------- bake ----------

def _image(name, size, srgb):
    im = bpy.data.images.new(name, size, size, alpha=True, float_buffer=False)
    im.colorspace_settings.name = 'sRGB' if srgb else 'Non-Color'
    return im


def _px(im):
    a = np.empty(im.size[0] * im.size[1] * 4, np.float32)
    im.pixels.foreach_get(a)
    return a.reshape(im.size[1], im.size[0], 4)


def _sharpen(px, k=0.55):
    """Unsharp mask on the albedo: keeps grain and carving readable once mip-mapped at 2-8 m."""
    c = px[..., :3]
    b = sum(np.roll(c, s, a) for s in (1, -1) for a in (0, 1)) / 4
    px[..., :3] = np.clip(c + (c - b) * k, 0, 1)
    return px


def _fill(px, hit):
    """Push-pull: fill every texel no ray reached from its neighbours (clean mips, no black seams)."""
    lv = [(px[..., :3] * hit[..., None], hit.astype(np.float32))]
    while lv[-1][0].shape[0] > 1:
        c, w = lv[-1]
        s = c.shape[0] // 2
        lv.append((c.reshape(s, 2, s, 2, 3).sum((1, 3)), w.reshape(s, 2, s, 2).sum((1, 3))))
    col = lv[-1][0] / max(lv[-1][1].max(), 1e-6)
    for c, w in lv[-2::-1]:
        up = np.repeat(np.repeat(col, 2, 0), 2, 1)
        col = np.where(w[..., None] > 0, c / np.maximum(w[..., None], 1e-6), up)
    px[..., :3] = col
    return px


def bake(high, low, size=1024, orm=None, cage=0.012, depth=0.05, samples=12, emissive=False, alpha=False, gpu=False):
    """Bake high objects (list) onto one low object: {'base', 'normal', 'orm'[, 'emit']} images. cage: how far the high may
    stand proud of the low (m); depth: how far it may lie below. Neighbour pieces within that range also get caught."""
    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    cy = sc.cycles
    cy.use_denoising, cy.use_adaptive_sampling, cy.max_bounces = False, False, 0
    m = bpy.data.materials.new('_target')
    m.use_nodes = True
    tn = m.node_tree.nodes.new('ShaderNodeTexImage')
    m.node_tree.nodes.active = tn
    low.data.materials.clear()
    low.data.materials.append(m)
    low.data.polygons.foreach_set('material_index', np.zeros(len(low.data.polygons), np.int32))
    out = {}
    jobs = [('mask', size, 1), ('base', size, samples), ('normal', size, max(4, samples // 2)), ('orm', orm or size, samples)] + ([('emit', size // 2, 6)] if emissive else [])
    hits = {}
    ctx = gpu_lock() if gpu else contextlib.nullcontext()
    with ctx:
        if gpu:
            pr = bpy.context.preferences.addons['cycles'].preferences
            pr.compute_device_type = 'OPTIX'
            pr.get_devices()
            for d in pr.devices:
                d.use = d.type == 'OPTIX'
            cy.device = 'GPU'
        for name, sz, spp in jobs:
            t = time.time()
            im = _image(name, sz, name in ('base', 'emit'))
            tn.image = im
            _route(name)
            cy.samples = spp
            _select([low] + high)
            bpy.ops.object.bake(type='NORMAL' if name == 'normal' else 'EMIT', use_selected_to_active=True, use_cage=True, cage_extrusion=cage,
                                max_ray_distance=cage + depth, margin=0, use_clear=True, target='IMAGE_TEXTURES', normal_space='TANGENT')
            px = _px(im)
            if name == 'mask':
                hits[size] = px[..., 0] > 0.5
                bpy.data.images.remove(im)
            else:
                while sz not in hits:
                    k = min(hits)
                    hits[k // 2] = hits[k].reshape(k // 2, 2, k // 2, 2).all((1, 3))
                px = _fill(px, hits[sz])
                if name == 'base':
                    _sharpen(px)
                px[..., 3] = hits[sz] if alpha and name == 'base' else 1
                im.pixels.foreach_set(px.ravel())
                im.update()
                im.pack()
                out[name] = im
            log(f'bake {name} {sz} {spp}spp {time.time() - t:.1f}s, peak {peak_mb()} MB')
        cy.device = 'CPU'
    return out


def game_material(name, im, alpha=False, two_sided=False, glow=1.0):
    """Principled material the glTF exporter turns into baseColor / normal / ORM (with occlusion) / emissive."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes['Principled BSDF']

    def tex(k):
        t = nt.nodes.new('ShaderNodeTexImage')
        t.image = im[k]
        return t
    base, orm, nor = tex('base'), tex('orm'), tex('normal')
    nt.links.new(base.outputs[0], b.inputs['Base Color'])
    if alpha:
        t = nt.nodes.new('ShaderNodeMath')
        t.operation = 'GREATER_THAN'
        t.inputs[1].default_value = 0.5
        nt.links.new(base.outputs[1], t.inputs[0])
        nt.links.new(t.outputs[0], b.inputs['Alpha'])
    sep = nt.nodes.new('ShaderNodeSeparateColor')
    nt.links.new(orm.outputs[0], sep.inputs[0])
    nt.links.new(sep.outputs[1], b.inputs['Roughness'])
    nt.links.new(sep.outputs[2], b.inputs['Metallic'])
    nm = nt.nodes.new('ShaderNodeNormalMap')
    nt.links.new(nor.outputs[0], nm.inputs['Color'])
    nt.links.new(nm.outputs[0], b.inputs['Normal'])
    g = bpy.data.node_groups.get('glTF Material Output')
    if not g:
        g = bpy.data.node_groups.new('glTF Material Output', 'ShaderNodeTree')
        g.interface.new_socket('Occlusion', in_out='INPUT', socket_type='NodeSocketFloat')
    gn = nt.nodes.new('ShaderNodeGroup')
    gn.node_tree = g
    nt.links.new(sep.outputs[0], gn.inputs['Occlusion'])
    if 'emit' in im:
        nt.links.new(tex('emit').outputs[0], b.inputs['Emission Color'])
        b.inputs['Emission Strength'].default_value = glow
    m.use_backface_culling = not two_sided
    return m


# ---------- export ----------

def _export(path, objs, quality, colors=False):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    _select(objs)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_yup=True, export_apply=False, export_image_format='WEBP',
                              export_image_quality=quality, export_tangents=False, export_attributes=True, export_vertex_color='ACTIVE' if colors else 'NONE', export_animations=bool(bpy.data.actions),
                              export_extras=False, export_cameras=False, export_lights=False)


def _pack(path, cap, tris):
    for _ in range(4):  # Windows refuses the write (UNKNOWN, EBUSY) while a scanner reads the fresh file
        r = subprocess.run(['node', ROOT + '/tools/pack-props.mjs', path, '--cap', str(cap), '--tris', str(tris)], cwd=ROOT, capture_output=True, text=True, timeout=300)
        if r.returncode in (0, 2) or ', open ' not in r.stderr:
            break
        time.sleep(2)
    if r.returncode not in (0, 2):
        raise RuntimeError(f'pack-props exit {r.returncode}: {r.stdout}{r.stderr}')
    if r.returncode and 'tris' in r.stderr.split('OVER CAP:')[-1]:
        raise RuntimeError(r.stderr)
    return r.returncode, json.loads(r.stdout.strip().splitlines()[-1])


def build(id, nodes, size=1024, orm=512, tris=5000, lod=1000, cap_kb=450, lod_kb=160, node_tris=None, emissive=False, alpha=False, two_sided=False,
          ground=True, cage=0.012, depth=0.05, samples=12, glow=1.0, gpu=False, margin=0.003):
    """nodes = {'base': (Piece, origin), 'lid': (Piece, origin)}: Pieces in world metres (Blender z up, front = -y), origin = the
    node's pivot. Culls, unwraps, bakes, exports public/props/<id>.glb and <id>-lod.glb, packs them, returns the report dict."""
    os.makedirs(SOURCE, exist_ok=True)
    os.makedirs(PUBLIC, exist_ok=True)
    apart = {k: Vector((6.0 * i, 0, 0)) for i, k in enumerate(nodes)}  # nodes bake apart, so a closed lid does not blacken the inside
    lows, highs = [], []
    for k, (p, o) in nodes.items():
        lows.append(_object(k, p.lo, low=True, origin=o))
        highs.append(_object('hi_' + k, p.hi, origin=o))
        for ob in (lows[-1], highs[-1]):
            ob.location += apart[k]
    bpy.context.view_layer.update()
    for p, _ in nodes.values():  # the numpy copies are done with: a few hundred MB back before the bake
        p.hi.clear()
    log(f'{id}: high {sum(lib.tris(o) for o in highs)} tris, low {sum(lib.tris(o) for o in lows)} tris, {len(MATS)} materials')
    dead = _cull(lows, ground)
    log('culled')
    for ob in lows:
        cap = (node_tris or {}).get(ob.name) or (tris if len(lows) == 1 else 0)
        if cap and lib.tris(ob) > cap:
            log(f'{ob.name}: decimating {lib.tris(ob)} -> {cap}')
            lib.decimate(ob, cap)
    total = sum(lib.tris(o) for o in lows)
    if total > tris:
        for ob in lows:
            lib.decimate(ob, int(lib.tris(ob) * tris / total))
    fill = _unwrap(lows, margin)
    raw = [o.data.copy() for o in lows]
    for ob in lows:
        _shade(ob)
    log(f'culled {dead} hidden faces, {sum(lib.tris(o) for o in lows)} tris, atlas fill {fill:.0%}')
    if ground:
        bpy.ops.mesh.primitive_plane_add(size=60, location=(0, 0, -0.001))
        plane = bpy.context.object
    tgt = []
    for ob in lows:
        t = ob.copy()
        t.data = ob.data.copy()
        bpy.context.scene.collection.objects.link(t)
        ob.hide_render = True
        tgt.append(t)
    _select(tgt)
    if len(tgt) > 1:
        bpy.ops.object.join()
    im = bake(highs, tgt[0], size, orm, cage, depth, samples, emissive, alpha, gpu)
    for ob in [tgt[0], *highs] + ([plane] if ground else []):
        bpy.data.objects.remove(ob, do_unlink=True)
    gm = game_material(id, im, alpha, two_sided, glow)
    for ob, k in zip(lows, nodes):
        ob.hide_render = False
        ob.location -= apart[k]
        for me in (ob.data,):
            me.materials.clear()
            me.materials.append(gm)
            me.polygons.foreach_set('material_index', np.zeros(len(me.polygons), np.int32))
            for a in ('dens', 'nouv'):
                me.attributes.remove(me.attributes[a])
    rep = {'id': id, 'atlas_fill': round(float(fill), 2)}

    def ship(path, cap, tr):
        for q in (86, 78, 70, 60):
            _export(path, lows, q)
            code, info = _pack(path, cap, tr)
            if not code:
                return {**info, 'webp': q}
        raise RuntimeError(f'{path} over {cap} KB at WebP 60: {info}')
    rep['full'] = ship(f'{PUBLIC}/{id}.glb', cap_kb, tris)
    have = sum(lib.tris(o) for o in lows)
    for ob, me in zip(lows, raw):
        ob.data = me
        me.materials.clear()
        me.materials.append(gm)
        me.polygons.foreach_set('material_index', np.zeros(len(me.polygons), np.int32))
        for a in ('dens', 'nouv'):
            me.attributes.remove(me.attributes[a])
        lib.decimate(ob, max(24, int(lib.tris(ob) * lod / have)))
        me.validate()
        _shade(ob)
    for x in im.values():
        x.scale(x.size[0] // 2, x.size[1] // 2)
        x.pack()
    rep['lod'] = ship(f'{PUBLIC}/{id}-lod.glb', lod_kb, lod)
    rep['seconds'], rep['peak_mb'] = round(time.time() - T0), peak_mb()
    with open(f'{SOURCE}/{id}.json', 'w', encoding='utf-8', newline='\n') as f:
        json.dump(rep, f, indent=1)
    log(json.dumps(rep))
    return rep


# ---------- assembly: big places from a few baked modules ----------

def put(mod, x=0, y=0, z=0, rx=0, ry=0, rz=0, s=1, bend=None, mirror=False, node='base', lod=True, tint='#ffffff'):
    """One copy of module `mod`: bend(v) -> v first (n,3 in module metres), then scale s (number or 3-tuple, stay within 0.8 to 1.25),
    mirror (x), turn, move. lod=False: small things the LOD leaves out. tint: multiplies the colour, so copies differ."""
    m = np.array(Euler([math.radians(a) for a in (rx, ry, rz)]).to_matrix())
    k = np.broadcast_to(np.asarray(s, float), 3) * ((-1 if mirror else 1), 1, 1)
    return dict(mod=mod, node=node, lod=lod, tint=tint, fn=lambda v: ((bend(v) if bend else v) * k) @ m.T + (x, y, z))


def moved(puts, x=0, y=0, z=0, rx=0, ry=0, rz=0, s=1):
    """A group of puts turned and moved as one (a hull half that lists, a fallen column)."""
    g = put('', x, y, z, rx, ry, rz, s)['fn']
    return [{**p, 'fn': lambda v, f=p['fn']: g(f(v))} for p in puts]


def _arrays(me):
    n, st, li = (np.empty(k, np.int32) for k in (len(me.polygons), len(me.polygons), len(me.loops)))
    me.polygons.foreach_get('loop_total', n)
    me.polygons.foreach_get('loop_start', st)
    me.loops.foreach_get('vertex_index', li)
    v, uv = np.empty(len(me.vertices) * 3, np.float32), np.empty(len(me.loops) * 2, np.float32)
    me.vertices.foreach_get('co', v)
    me.uv_layers[0].data.foreach_get('uv', uv)
    uv, f, u = uv.reshape(-1, 2), np.full((len(n), 4), -1, np.int64), np.zeros((len(n), 4, 2), np.float32)
    for k in range(4):
        ok = n > k
        f[ok, k], u[ok, k] = li[st[ok] + k], uv[st[ok] + k]
    return v.reshape(-1, 3).astype(float), f, u


def _assembled(name, sets, puts):
    """One welded object from module arrays; copies that a put turns inside out get their winding back."""
    import bmesh
    V, F, U, C, n0 = [], [], [], [], 0
    for p in puts:
        v, f, u = sets[p['mod']]
        w = p['fn'](v)
        c = v[np.random.default_rng(3).integers(0, len(v), 5)] * 0.9 + v.mean(0) * 0.1
        J = np.stack([p['fn'](c + e) - p['fn'](c - e) for e in np.eye(3) * 1e-3], 2)
        if np.sign(np.linalg.det(J)).sum() < 0:
            q = np.where(f[:, 3:] < 0, [[0, 2, 1, 3]], [[0, 3, 2, 1]])
            f, u = np.take_along_axis(f, q, 1), np.take_along_axis(u, q[..., None], 1)
        V.append(w)
        F.append(np.where(f >= 0, f + n0, -1))
        U.append(u)
        C.append(np.tile(lin(p['tint']), (len(v), 1)))
        n0 += len(v)
    V, F, U, C = (np.concatenate(a) for a in (V, F, U, C))
    ok = F >= 0
    cnt = ok.sum(1)
    me = bpy.data.meshes.new(name)
    me.vertices.add(len(V))
    me.vertices.foreach_set('co', V.astype(np.float32).ravel())
    me.loops.add(int(cnt.sum()))
    me.loops.foreach_set('vertex_index', F[ok].astype(np.int32))
    me.polygons.add(len(F))
    me.polygons.foreach_set('loop_start', np.concatenate([[0], np.cumsum(cnt)[:-1]]).astype(np.int32))
    me.polygons.foreach_set('use_smooth', np.ones(len(F), bool))
    me.uv_layers.new(name='UVMap').data.foreach_set('uv', U[ok].ravel())
    me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT').data.foreach_set('color', C.astype(np.float32).ravel())
    me.update(calc_edges=True)
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0012)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if max(q.co.z for q in f.verts) < -0.03], context='FACES')  # under the sea bed
    bm.to_mesh(me)
    bm.free()
    me.validate()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def _occlude(obs, reach=1.3, rays_=28, dark=(0.30, 0.36, 0.48)):
    """Multiply vertex colours by the occlusion between placed modules, which their own bakes cannot know. Sea bed included."""
    vs, fs = [Vector((x, y, 0)) for x, y in ((-60, -60), (60, -60), (60, 60), (-60, 60))], [[0, 1, 2, 3]]
    for o in obs:
        k = len(vs)
        vs += [v.co.copy() for v in o.data.vertices]
        fs += [[i + k for i in p.vertices] for p in o.data.polygons]
    bvh = BVHTree.FromPolygons(vs, fs)
    d = np.random.default_rng(5).normal(size=(rays_, 3))
    d = [Vector(x / np.linalg.norm(x)) for x in d]
    for o in obs:
        me, col = o.data, np.empty(len(o.data.vertices) * 4, np.float32)
        me.color_attributes['Col'].data.foreach_get('color', col)
        ao = np.empty(len(me.vertices))
        for i, v in enumerate(me.vertices):
            n, hit = v.normal, 0.0
            p = v.co + n * 0.03
            for e in d:
                e = (n * 1.02 + e).normalized()  # cosine weighted
                t = bvh.ray_cast(p, e, reach)[3]
                hit += 0 if t is None else 1 - t / reach
            ao[i] = 1 - hit / rays_
        k = smooth(ao, 0.05, 0.92)[:, None]
        col = col.reshape(-1, 4)
        col[:, :3] *= np.array(dark) * (1 - k) + k
        me.color_attributes['Col'].data.foreach_set('color', col.ravel())
        me.color_attributes.active_color = me.color_attributes['Col']


def _bake_tiles(high, low, sizes, cage, depth, samples):
    """bake() for a 2048 atlas: Cycles wants 235 MB per megapixel of target, so big images are baked in 1024 tiles. No mask pass:
    nothing the kit bakes is pure black, so a black texel is one no ray reached."""
    sc, uvl, out = bpy.context.scene, low.data.uv_layers[0].data, {}
    cy = sc.cycles
    cy.use_denoising, cy.use_adaptive_sampling, cy.max_bounces = False, False, 0
    m = bpy.data.materials.new('_target')
    m.use_nodes = True
    tn = m.node_tree.nodes.new('ShaderNodeTexImage')
    m.node_tree.nodes.active = tn
    low.data.materials.clear()
    low.data.materials.append(m)
    low.data.polygons.foreach_set('material_index', np.zeros(len(low.data.polygons), np.int32))
    uv0 = np.empty(len(uvl) * 2, np.float32)
    uvl.foreach_get('uv', uv0)
    for name, sz in sizes.items():
        t, k, px = time.time(), max(1, sz // 1024), np.empty((sz, sz, 4), np.float32)
        _route(name)
        cy.samples = samples
        for j, i in [(j, i) for j in range(k) for i in range(k)]:
            uv = uv0.reshape(-1, 2) * k - (i, j)
            uvl.foreach_set('uv', uv.astype(np.float32).ravel())
            im = _image(name, sz, name in ('base', 'emit'))
            im.scale(sz // k, sz // k)
            tn.image = im
            _select([low] + high)
            bpy.ops.object.bake(type='NORMAL' if name == 'normal' else 'EMIT', use_selected_to_active=True, use_cage=True, cage_extrusion=cage,
                                max_ray_distance=cage + depth, margin=0, use_clear=True, target='IMAGE_TEXTURES', normal_space='TANGENT')
            px[j * sz // k:(j + 1) * sz // k, i * sz // k:(i + 1) * sz // k] = _px(im)
            bpy.data.images.remove(im)
        if name != 'emit':
            _fill(px, px[..., :3].max(2) > 0)
        if name == 'base':
            _sharpen(px)
        px[..., 3] = 1
        im = out[name] = _image(name, sz, name in ('base', 'emit'))
        im.pixels.foreach_set(px.ravel())
        im.update()
        im.pack()
        log(f'bake {name} {sz} {samples}spp {time.time() - t:.1f}s, peak {peak_mb()} MB')
    uvl.foreach_set('uv', uv0)
    return out


def assemble(id, modules, puts, size=2048, normal=1024, orm=512, tris=9000, lod=2500, cap_kb=900, lod_kb=300, lods=None, emissive=False, two_sided=False,
             cage=0.012, depth=0.05, samples=4, glow=1.0, margin=0.002):
    """Big place: modules = {'plank': Piece, ...} each round its own origin, baked ONCE to one shared atlas; puts = [put(...)] copies of
    their lows, welded into one mesh per node name. lods = {'plank': triangles} for the LOD's own module set; the rest share out what
    `lod` leaves. Exports, packs and caps like build() and returns the same report."""
    os.makedirs(SOURCE, exist_ok=True)
    os.makedirs(PUBLIC, exist_ok=True)
    puts = [p for p in puts if p]
    used = {p['mod'] for p in puts}
    if used != set(modules):
        raise ValueError(f'modules without a put: {set(modules) - used}; puts without a module: {used - set(modules)}')
    lows, highs, x = [], [], 0.0
    for k, p in modules.items():  # side by side, 0.8 m clear, so no module shades another
        a, b = p.bounds()
        lows.append(_object(k, p.lo, low=True))
        highs.append(_object('hi_' + k, p.hi))
        for ob in (lows[-1], highs[-1]):
            ob.location.x = x - a[0]
        x += b[0] - a[0] + 0.8
        p.hi.clear()
    bpy.context.view_layer.update()
    log(f'{id}: {len(modules)} modules, high {sum(lib.tris(o) for o in highs)} tris, low {sum(lib.tris(o) for o in lows)}, {len(MATS)} materials')
    _cull(lows, False, warp=True)
    fill = _unwrap(lows, margin)
    raw = {o.name: o.data.copy() for o in lows}
    for ob in lows:
        _shade(ob)
    _select(lows)
    if len(lows) > 1:
        bpy.ops.object.join()
    tgt = bpy.context.view_layer.objects.active
    px = size * math.sqrt(fill / sum(p.area for p in tgt.data.polygons))
    log(f'atlas fill {fill:.0%}, about {px:.0f} texels a metre')
    im = _bake_tiles(highs, tgt, {'base': size, 'normal': normal, 'orm': orm, **({'emit': size // 4} if emissive else {})}, cage, depth, samples)
    for ob in [tgt, *highs]:
        me = ob.data
        bpy.data.objects.remove(ob, do_unlink=True)
        bpy.data.meshes.remove(me)
    gm = game_material(id, im, False, two_sided, glow)
    names = list(dict.fromkeys(p['node'] for p in puts))
    rep = {'id': id, 'atlas_fill': round(float(fill), 2), 'texels_per_m': round(px), 'puts': len(puts)}

    def ship(path, sets, chosen, cap, most):
        obs = [_assembled(n, sets, [p for p in chosen if p['node'] == n]) for n in names]
        raw_n = sum(lib.tris(o) for o in obs)
        for i, o in enumerate(obs):  # nodes apart, so a closed lid does not cull what lies under it
            o.location.x = 60.0 * i
        bpy.context.view_layer.update()
        dead = _cull(obs, True, 24, warp=True)
        for o in obs:
            o.location.x = 0
        bpy.context.view_layer.update()
        have = sum(lib.tris(o) for o in obs)
        log(f'{os.path.basename(path)}: {raw_n} tris placed, {dead} hidden faces culled, {have} left, cap {most}')
        if have > most:
            for o in obs:
                lib.decimate(o, int(lib.tris(o) * most / have))
        _occlude(obs)
        for o in obs:
            _shade(o)
            o.data.materials.clear()
            o.data.materials.append(gm)
        for q in (86, 78, 70, 60, 50):
            _export(path, obs, q, colors=True)
            code, info = _pack(path, cap, most)
            if not code:
                break
        else:
            raise RuntimeError(f'{path} over {cap} KB at WebP 50: {info}')
        for o in obs:
            bpy.data.objects.remove(o, do_unlink=True)
        return {**info, 'webp': q, 'before_cap': have}
    sets = {k: _arrays(me) for k, me in raw.items()}
    count = {k: int((f >= 0).sum() - 2 * len(f)) for k, (_, f, _) in sets.items()}
    rep['modules'] = {k: [count[k], sum(p['mod'] == k for p in puts)] for k in sets}
    rep['full'] = ship(f'{PUBLIC}/{id}.glb', sets, puts, cap_kb, tris)
    few = [p for p in puts if p['lod']]
    lods = dict(lods or {})
    fixed = sum(lods.get(p['mod'], 0) for p in few)
    ratio = max(0.05, min(1.0, 1.15 * (lod - fixed) / max(1, sum(count[p['mod']] for p in few if p['mod'] not in lods))))
    for k, me in raw.items():
        ob = bpy.data.objects.new(k, me)
        bpy.context.scene.collection.objects.link(ob)
        lib.decimate(ob, lods.get(k) or max(8, int(count[k] * ratio)))
        sets[k] = _arrays(ob.data)
        bpy.data.objects.remove(ob, do_unlink=True)
    for i in im.values():
        i.scale(i.size[0] // 2, i.size[1] // 2)
        i.pack()
    rep['lod'] = ship(f'{PUBLIC}/{id}-lod.glb', sets, few, lod_kb, lod)
    rep['seconds'], rep['peak_mb'] = round(time.time() - T0), peak_mb()
    with open(f'{SOURCE}/{id}.json', 'w', encoding='utf-8', newline='\n') as f:
        json.dump(rep, f, indent=1)
    log(json.dumps(rep))
    return rep


# ---------- sheet ----------

def _big_view(looks):
    """view.html with the cameras of a 9 to 24 m place: a wider shadow, whole views, and six looks at chosen points."""
    with open(f'{ROOT}/tools/forge/view.html', encoding='utf-8') as f:
        t = f.read()
    a, b = t.index("await shot(0, 0, 400"), t.index("const c = document.createElement('canvas')")
    cells = [(0, 400, 533, 400), (533, 400, 533, 400), (0, 800, 400, 400), (400, 800, 400, 400), (800, 800, 400, 400), (1200, 800, 400, 400)]
    js = "".join(f"await shot({x}, 0, 400, 400, '{n}', {{ az: {az}, el: {el}, zoom: {z} }});" for x, n, az, el, z in ((0, 'side', 90, 10, 0.92), (400, 'three-quarter', 42, 22, 1.0), (800, 'other side', -118, 20, 1.0), (1200, 'top', 90, 80, 0.92)))
    for i, ((x, y, w, h), (px, py, pz, az, el, d)) in enumerate(zip(cells, looks)):
        js += f"await shot({x}, {y}, {w}, {h}, '{'sea' if i < 2 else 'noon'}', {{ at: [{px}, {pz}, {-py}], az: {az}, el: {el}, d: {d}, water: {int(i < 2)}, human: {'true' if i == 1 else 'false'} }});"
    js += "await shot(1066, 400, 534, 400, 'LOD, sea', { az: 42, el: 16, d: 20, water: 1, useLod: !!lod, human: true, lens: 44 });"
    t = t[:a] + js + '\n' + t[b:]
    for x, y in (('left: -4, right: 4, top: 4, bottom: -4, near: 1, far: 60', 'left: -15, right: 15, top: 15, bottom: -15, near: 1, far: 90'), ('multiplyScalar(25)', 'multiplyScalar(45)'),
                 ('engine = false }', 'engine = false, at = null }'), ('t = new T.Vector3(human && d ? manX / 2 : C.x, aim, C.z)', 't = at ? new T.Vector3(...at) : new T.Vector3(C.x, aim, C.z)')):
        if t.count(x) != 1:
            raise RuntimeError(f'view.html changed: {x!r}')
        t = t.replace(x, y)
    return t


def sheet(id, out=None, lid=None, spread=False, glow=None, wait=150, looks=None):
    """One 1600x1200 jpg of the SHIPPED files in the game's look (tools/forge/view.html in the shared headless Chrome).
    Runs under the machine-wide lock 'sheet'. Default path assets/props-source/<id>-sheet.jpg.
    looks (places over 4 m): six cameras [(x, y, z, azimuth, elevation, metres)], target in Blender metres, azimuth 0 = from the front."""
    out = out or f'{SOURCE}/{id}-sheet.jpg'
    got = {}

    class H(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *a):
            super().__init__(*a, directory=ROOT)

        def do_GET(self):
            if not self.path.startswith('/big.html'):
                return super().do_GET()
            page = _big_view(looks).encode()
            self.send_response(200)
            self.send_header('Content-Type', 'text/html')
            self.send_header('Content-Length', str(len(page)))
            self.end_headers()
            self.wfile.write(page)

        def log_message(self, fmt, *a):
            if len(a) > 1 and str(a[1]) not in ('200', '204', '304'):
                log('http', fmt % a)

        def do_POST(self):
            got[self.path] = self.rfile.read(int(self.headers['Content-Length']))
            self.send_response(204)
            self.end_headers()
            done.set()
    H.extensions_map = {**H.extensions_map, '.js': 'text/javascript', '.glb': 'model/gltf-binary'}
    done, srv = threading.Event(), http.server.ThreadingHTTPServer(('127.0.0.1', 0), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    url = f'http://127.0.0.1:{srv.server_port}/{"big.html" if looks else "tools/forge/view.html"}?id={id}&dir=/public/{DIR}' + (f'&open={lid}' if lid else '') + ('&spread=1' if spread else '') + (f'&glow={glow}' if glow else '')
    # 'sleep': a wait sent while the page is still loading never sees #p0 (0 of 3 against 3 of 3)
    for attempt in range(6):  # some of the shared Chrome's windows stall past web.exe's 15 s wait; the next try gets another one
        if done.is_set():
            break
        with gpu_lock('sheet'):
            t = time.time()
            p = subprocess.Popen([WEB, 'act', 'goto', url, 'sleep', '4', *[a for n in (*range(16), 99) for a in ('wait', f'#p{n}')]], env={**os.environ, 'WEB_LOAD_MEDIA': '1'}, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
            while not done.wait(1) and time.time() - t < wait and p.poll() is None:
                pass
            done.wait(5)
            if p.poll() is None:
                subprocess.run(['taskkill', '/T', '/F', '/PID', str(p.pid)], capture_output=True)
            text = p.stdout.read().decode('utf-8', 'replace')[-600:]
    srv.shutdown()
    if '/__sheet' not in got:
        raise RuntimeError(f'sheet failed: {got.get("/__error", b"").decode()} | browser: {text}')
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, 'wb') as f:
        f.write(got['/__sheet'])
    log(f'sheet {out} {time.time() - t:.1f}s')
    return out


def only(ids):
    """The ids named after `-- --only a,b`; every id when absent. `--sheet` alone re-renders sheets without rebuilding."""
    a = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    pick = a[a.index('--only') + 1].split(',') if '--only' in a else list(ids)
    bad = [i for i in pick if i not in ids]
    if bad:
        raise SystemExit(f'unknown id {bad}; have {list(ids)}')
    return pick, '--sheet' in a
