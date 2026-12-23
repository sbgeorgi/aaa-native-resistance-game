"""Feral hog (tideborn tools/forge/hog.py): an edit of an existing creature. Darken Z's trimmed boar to a black pig, add
tusks that read at 8 m, put a closed dark hide under the fur shards, hold the root in place, lift the hooves out of the
ground, write hog.glb, hog-lod.glb and hog.meta.json. The Old Tusker is this file at scale 1.15, tint 0.78 in the game.

  cd examples/tideborn && kiln eval - < hog.py                 # eval, not run: the script edits files, it registers no asset
"""
import json
import os

import numpy as np
import kiln as k

CREDIT = 'Z ashback = Grab3D wild boar (CC0 1.0), decimated, darkened to an Antillean feral hog'
SRC = 'source/hog-source.glb'
TOES = ('frontToe.L', 'frontToe.R', 'rearToe.L', 'rearToe.R')
SPINE = ['spine_05', 'spine_06', 'spine2', 'chest']
FPS = 24
LIFT = 0.02                # the source hooves sit 2-4 cm under the ground
LUM = np.array([0.2126, 0.7152, 0.0722])
TUSK_BOX = ((0.05, 0.095), (-0.70, -0.62), (0.43, 0.52))  # |x|, y, z of the source's own small tusks, snout at -y
IVORY = (0.93, 0.89, 0.78)

s = k.load(SRC)
rig = s.rig()
names = rig.bones
n = len(names)
B = {b: i for i, b in enumerate(names)}
par = [B[rig.parent(b)] if rig.parent(b) else -1 for b in names]
H = np.array([rig.head(b) for b in names])
node = s['wild-boar']
shards = node.mesh

# positions in the file are quantized: world = a * stored + b
world = rig.skin(shards).v
fit = [np.linalg.lstsq(np.stack([shards.v[:, i], np.ones(len(world))], 1), world[:, i], rcond=None)[0] for i in range(3)]
a, b = np.array([f[0] for f in fit]), np.array([f[1] for f in fit])
k.check(np.abs(shards.v * a + b - world).max() < 1e-4, 'the rest pose is not a scale and offset of the stored mesh')


# ---------- coat: pixel rows bottom up like uv ----------

px = s.image('rig_basecolor')[::-1, :, :3] / 255.0
SIZE = px.shape[0]
k.check(px.shape[1] == SIZE, 'base colour image is not square')


def window(at, r=4):
    x, y = at
    return slice(max(0, y - r), y + r + 1), slice(max(0, x - r), x + r + 1)


def uv_of(at):
    return (np.array(at) + 0.5) / SIZE


c = world[shards.f].mean(1)
box = np.all([(q > lo) & (q < hi) for q, (lo, hi) in zip((np.abs(c[:, 0]), c[:, 1], c[:, 2]), TUSK_BOX)], axis=0)
tex = np.minimum(SIZE - 1, (shards['uv'][shards.f[box]].mean(1) * SIZE).astype(np.int64))
lum = px @ LUM
keep = [(int(x), int(y)) for x, y in tex if lum[y, x] > 0.55]
k.check(len(keep) >= 6, f'found {len(keep)} tusk texels; the source tusks moved or the box is wrong')
at = max(keep, key=lambda p: float(lum[window(p)].mean()))


def darken(rgb, k_=0.5, desat=0.5, knee=0.24, slope=0.22):
    """Eurasian-brown boar -> Antillean black pig: desaturate, compress the pale bristle tips above `knee`, darken."""
    l = rgb @ LUM
    f = np.where(l > knee, (knee + (l - knee) * slope) / np.maximum(l, 1e-4), 1.0)[..., None]
    out = (rgb * (1 - desat) + l[..., None] * desat) * f * k_
    mask = np.zeros(l.shape, bool)
    for p in keep:
        mask[window(p, 3)] = True
    out[mask] = rgb[mask]
    return out


px = darken(px)
px[window(at)] = IVORY

# the darkest 9x9 patch carries the hide under the coat
r = 4
w_ = 2 * r + 1
total = np.zeros((SIZE + 1, SIZE + 1))
total[1:, 1:] = (px @ LUM).cumsum(0).cumsum(1)
mean = total[w_:, w_:] - total[:-w_, w_:] - total[w_:, :-w_] + total[:-w_, :-w_]
y, x = divmod(int(mean.argmin()), mean.shape[1])
spot = (x + r, y + r)
hide = np.median(px.reshape(-1, 3), axis=0) * 0.7
px[window(spot)] = hide


# ---------- tusks: lower canines of an old boar, weighted to the lower jaw ----------

def skinned_part(v, f, uv, joints, weights):
    """Geometry in world metres -> a mesh in the stored space of the body."""
    m = k.mesh((v - b) / a, f, uv=uv, joints=joints, weights=weights)
    m['normal'] = m.n  # per point, as the body has them: meshes with per-corner normals do not join it
    return m


def tusks(length=0.105, r0=0.014, sides=6, rings=6):
    parts = []
    ang = 2 * np.pi * np.arange(sides) / sides
    for side in (-1.0, 1.0):
        P0, P1, P2 = (np.array(p) * (side, 1, 1) for p in ((0.072, -0.641, 0.462), (0.097, -0.652, 0.512),
                                                           (0.101, -0.626, 0.462 + length * 0.95)))
        V = []
        for i in range(rings + 1):
            t = i / rings
            p = (1 - t) ** 2 * P0 + 2 * (1 - t) * t * P1 + t * t * P2
            d = 2 * (1 - t) * (P1 - P0) + 2 * t * (P2 - P1)
            d = d / np.linalg.norm(d)
            u = np.cross(d, [1.0, 0, 0])
            u = u / np.linalg.norm(u)
            rad = r0 * (1 - t) + 0.0015 * t
            V.extend(p + rad * (np.cos(ang)[:, None] * u + np.sin(ang)[:, None] * np.cross(d, u)))
        V.append(P2 + (P2 - P1) / np.linalg.norm(P2 - P1) * 0.006)
        F = []
        for i in range(rings):
            for j in range(sides):
                q = [i * sides + j, i * sides + (j + 1) % sides, (i + 1) * sides + (j + 1) % sides, (i + 1) * sides + j]
                F += [q[:3], [q[0], q[2], q[3]]]
        F += [[rings * sides + j, rings * sides + (j + 1) % sides, len(V) - 1] for j in range(sides)]
        nv = len(V)
        uv = uv_of(at) + 0.0004 * np.stack([np.arange(nv) % 2, np.arange(nv) // 2 % 2], 1)
        parts.append(skinned_part(np.array(V), np.array(F), uv, np.tile([B['jaw_01'], 0, 0, 0], (nv, 1)),
                                  np.tile([1.0, 0, 0, 0], (nv, 1))))
    return parts[0] + parts[1]


# ---------- hide: the boar is 10 000 loose fur shards and the ground shows through ----------

def grow(m):
    out = m.copy()
    out[1:] |= m[:-1]
    out[:-1] |= m[1:]
    out[:, 1:] |= m[:, :-1]
    out[:, :-1] |= m[:, 1:]
    out[:, :, 1:] |= m[:, :, :-1]
    out[:, :, :-1] |= m[:, :, 1:]
    return out


def cells_of(points, lo, dim, h):
    occ = np.zeros(dim, bool)
    i = ((points - lo) / h).astype(np.int64)
    occ[i[:, 0], i[:, 1], i[:, 2]] = True
    return occ


def solid_cells(points, h):
    """Cells of side h the points enclose: fill those holding one, close gaps one cell wide, flood the outside."""
    lo = points.min(0) - 3 * h
    dim = ((points.max(0) - lo) / h).astype(np.int64) + 4
    wall = grow(cells_of(points, lo, tuple(dim), h))
    outside = np.zeros_like(wall)
    outside[0, 0, 0] = True
    count = 0
    while outside.sum() != count:
        count = outside.sum()
        outside = grow(outside) & ~wall
    return ~grow(outside), lo


def cell_surface(solid, lo, h):
    """The quads between filled and empty cells, outward."""
    quads = []
    for axis in range(3):
        u, v = (axis + 1) % 3, (axis + 2) % 3
        for sign in (1, -1):
            ahead = np.roll(solid, -sign, axis)  # the border is empty, so wrapping is harmless
            i = np.stack(np.nonzero(solid & ~ahead), 1)
            corner = np.zeros((4, 3), np.int64)
            corner[:, axis] = sign > 0
            ring = [(0, 0), (1, 0), (1, 1), (0, 1)] if sign > 0 else [(0, 0), (0, 1), (1, 1), (1, 0)]
            for c_, (du, dv) in enumerate(ring):
                corner[c_, u], corner[c_, v] = du, dv
            quads.append(i[:, None] + corner[None])
    q = np.concatenate(quads)
    return k.mesh(lo + q.reshape(-1, 3) * h, np.arange(len(q) * 4).reshape(-1, 4)).weld(h * 0.01)


def hull(cell=0.022, inset=0.029, leg_inset=0.033, target=1400):
    tri = world[shards.f]
    bary = np.array([[i, j, 4 - i - j] for i in range(5) for j in range(5 - i)]) / 4
    points = np.einsum('sc,fcx->fsx', bary, tri)
    solid, lo = solid_cells(points.reshape(-1, 3), cell)
    # the tail is bare skin and too thin to line: a shell around it shows as a flange
    J, W = shards['joints'].astype(np.int64), shards['weights']
    tail = ((np.array([b.startswith('tail') for b in names])[J] * W).sum(1) > 0.5)[shards.f].any(1)
    of_tail, of_body = (grow(cells_of(points[q].reshape(-1, 3), lo, solid.shape, cell)) for q in (tail, ~tail))
    solid &= of_body | ~of_tail
    skin = max(cell_surface(solid, lo, cell).split(), key=lambda m: len(m.f))
    k.check(skin.volume > 0.1, 'the coat no longer closes: the largest shell of the hide is not the outer one')
    skin = skin.smooth(8, 0.5, keep_volume=True)
    pull = leg_inset + (inset - leg_inset) * np.clip((skin.v[:, 2:] - 0.25) / 0.15, 0, 1)  # legs are thin
    skin = k.mesh(skin.v - skin.n * pull, skin.f).decimate(target)
    # weights of the nearest shard, blended across its corners
    q = k.query(k.mesh(world, shards.f))
    _, face, hit = q.nearest(skin.v)
    t = tri[face]
    e0, e1, e2 = t[:, 1] - t[:, 0], t[:, 2] - t[:, 0], hit - t[:, 0]
    d00, d01, d11 = (e0 * e0).sum(1), (e0 * e1).sum(1), (e1 * e1).sum(1)
    d20, d21 = (e2 * e0).sum(1), (e2 * e1).sum(1)
    den = np.maximum(d00 * d11 - d01 * d01, 1e-30)
    v_, w2 = (d11 * d20 - d01 * d21) / den, (d00 * d21 - d01 * d20) / den
    share = np.clip(np.stack([1 - v_ - w2, v_, w2], 1), 0, 1)
    dense = np.zeros((len(world), n))
    for i in range(4):
        dense[np.arange(len(world)), J[:, i]] += W[:, i]
    mix = np.einsum('vc,vcb->vb', share, dense[shards.f[face]])
    top = np.argsort(-mix, 1, kind='stable')[:, :4]
    W4 = np.take_along_axis(mix, top, 1)
    return skinned_part(skin.v, skin.f, np.tile(uv_of(spot), (len(skin.v), 1)), top, W4 / W4.sum(1)[:, None])


lining = hull()
extras = tusks() + lining


# ---------- shards: the smallest go whole before the decimator runs ----------

def pieces(mesh):
    """The loose piece each face belongs to, numbered from 0."""
    at_ = np.unique(mesh.v, axis=0, return_inverse=True)[1].ravel()[mesh.f]
    piece = np.arange(at_.max() + 1)
    while True:
        low = piece.copy()
        np.minimum.at(low, at_.ravel(), np.repeat(piece[at_].min(1), 3))
        low = low[low]
        if np.array_equal(low, piece):
            return np.unique(piece[at_[:, 0]], return_inverse=True)[1].ravel()
        piece = low


def ruffle(mesh, grow=1.14, hang=1.7):
    """The far coat: every loose shard grown about its own middle, giving back the cover the decimator took, then what
    stands out of the hide at belly and chin hung further down and sideways, where the fringe makes the outline."""
    of_face = pieces(mesh)
    of_point = np.empty(len(mesh.v), np.int64)
    of_point[mesh.f] = of_face[:, None]
    count = np.bincount(of_point)
    middle = np.stack([np.bincount(of_point, mesh.v[:, i]) / count for i in range(3)], 1)
    out = mesh.displace((mesh.v - middle[of_point]) * (grow - 1))
    skin = lining.v * a + b
    t = skin[lining.f]
    up = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])
    up /= np.linalg.norm(up, axis=1)[:, None] + 1e-12
    at_ = out.v * a + b
    _, face, hit = k.query(k.mesh(skin, lining.f)).nearest(at_)
    off = np.maximum(((at_ - hit) * up[face]).sum(1), 0) * ((at_[:, 2] > 0.25) & (at_[:, 2] < 0.55))
    off[off > 0.04] = 0  # that far out is not over this patch of hide (the bare tail has none)
    out = out.displace(up[face] * (1, 0, 1) * (off * (hang - 1))[:, None] / a)  # not along y: the length stays
    out['normal'] = out.n  # of the thinned shards, per point: each catches its own light and the coat reads ragged
    return out


def patch_of(low, small):
    """Faces of the shards whose middle lies below `low`, without the slivers under `small` m2."""
    tri = world[shards.f]
    of_face = pieces(shards)
    count = np.bincount(of_face)
    height_ = np.bincount(of_face, tri[:, :, 2].mean(1)) / count
    area = np.bincount(of_face, np.linalg.norm(np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]), axis=1) / 2)
    return ((height_ < low) & (area > small))[of_face]


def shard_ranks(cell=0.08):
    """For every face, the turn of its loose piece to stay, 0 = first: the largest of each patch of coat lead, so a
    lower count thins the coat everywhere alike instead of stripping the patches of fine bristles (the crest)."""
    tri = world[shards.f]
    of_face = pieces(shards)
    area = np.bincount(of_face, np.linalg.norm(np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]), axis=1))
    one = np.empty(len(area), np.int64)
    one[of_face] = np.arange(len(of_face))  # one face of each piece says where it sits
    patch = np.unique(np.floor(tri.mean(1)[one] / cell), axis=0, return_inverse=True)[1].ravel()
    big = np.argsort(-area, kind='stable')
    order = big[np.argsort(patch[big], kind='stable')]  # by patch, largest first inside each
    size = np.bincount(patch)
    share = np.empty(len(area))
    share[order] = (np.arange(len(area)) - np.repeat(np.cumsum(size) - size, size) + 0.5) / np.repeat(size, size)
    rank = np.empty(len(area), np.int64)
    rank[big[np.argsort(share[big], kind='stable')]] = np.arange(len(area))
    return rank[of_face]


rank = shard_ranks()
shin = patch_of(0.2, 1e-4)
low_ = patch_of(0.5, 0) & ~shin  # upper legs, belly and chin


# ---------- clips: root held over its spot (not in death) and lifted ----------

# four points rigidly on each bone: skinning them is how a script reads a clip back (rig.skin takes stored positions)
probe = k.mesh(((H[:, None] + np.vstack([np.zeros(3), np.eye(3)])[None]).reshape(-1, 3) - b) / a,
               np.arange(n)[:, None] * 4 + np.array([0, 1, 2]),
               joints=np.repeat(np.arange(n), 4)[:, None] * np.array([1, 0, 0, 0]),
               weights=np.tile([1.0, 0, 0, 0], (n * 4, 1)))


def ypr(m):
    """(yaw, pitch, roll) in degrees of Rz(yaw) Rx(pitch) Ry(roll), the form of rotation a clip function may return."""
    p = np.arcsin(min(1.0, max(-1.0, m[2, 1])))
    if abs(m[2, 1]) > 0.99999:
        return tuple(np.degrees([np.arctan2(m[1, 0], m[0, 0]), p, 0.0]))
    return tuple(np.degrees([np.arctan2(-m[0, 1], m[1, 1]), p, np.arctan2(-m[2, 0], m[2, 2])]))


def keys_of(clip):
    """The clip's pose at every frame, as clip function values."""
    keys = []
    for f in range(round(rig.duration(clip) * FPS) + 1):
        v = rig.skin(probe, clip, f / FPS).v.reshape(n, 4, 3)
        p, D = v[:, 0], (v[:, 1:] - v[:, :1]).transpose(0, 2, 1)
        pose = {}
        for i, up in enumerate(par):
            Q, d = D[i], p[i] - H[i]
            if up >= 0:
                Q, d = D[up].T @ D[i], D[up].T @ (p[i] - p[up]) - (H[i] - H[up])
            pose[names[i]] = {'rot': ypr(Q), 'at': d}
        keys.append(pose)
    root = keys[0]['root']['at']
    for pose in keys:
        d = pose['root']['at']
        xy = d[:2] if clip == 'death' else root[:2]
        pose['root']['at'] = np.array([xy[0], xy[1], d[2] + LIFT])
    return keys


for clip in ('idle', 'walk', 'run', 'death'):
    keys = keys_of(clip)
    rig.clip(clip, (len(keys) - 1) / FPS, lambda u, keys=keys: keys[round(u * (len(keys) - 1))], loop=False, fps=FPS)
    rig.reduce(clip, angle=0.02, dist=0.0001)
s.set_rig(rig)


def stride_of(clip, samples=96):
    """Metres per second at clip speed 1: how fast a planted toe slides back under the in-place body."""
    T = rig.duration(clip)
    pose0 = rig.pose(clip, 0)
    fw = np.array(pose0['head']['head']) - np.array(pose0['hips']['head'])
    fw[2] = 0
    fw /= np.linalg.norm(fw)
    P = np.array([[rig.pose(clip, T * i / samples)[t]['tail'] for t in TOES] for i in range(samples)])
    per = []
    for j in range(4):
        x, z = P[:, j] @ fw, P[:, j, 2]
        v = -(np.roll(x, -1) - x) / (T / samples)
        planted = z < z.min() + 0.015
        planted[-1] = False
        per.append(float(np.median(v[planted]) if planted.any() else np.median(v)))
    per.sort()
    return round((per[1] + per[2]) / 2, 3)


stride = {c_: stride_of(c_) for c_ in ('walk', 'run')}
k.check(0 < stride['walk'] < stride['run'], f'bad stride {stride}')
height = round(float(np.ptp(rig.skin(shards, 'idle', 0).v[:, 2])), 3)


# ---------- files ----------

node.name = 'wild-boar.001'
out = k.profile['out']
temp = []


def put(image, array, size, quality=80):
    """set_image with an array encodes at quality 90, so the maps go through files. The bristles of the base colour need
    86: at 80 kiln's WebP smooths a quarter of their texel-to-texel detail away."""
    small = k.resize(array, size, size, filter='box') if array.shape[0] != size else array
    path = k.image_save(f'{out}/hog-{image}.webp', small, quality=quality)
    s.set_image(image, path)
    temp.append(path)


def save(tris, file, keep_pieces, cap_kb, far=False):
    # the decimator thins every loose shard to a lone triangle rather than dropping any: the coat turns to confetti
    kept, budget = rank < keep_pieces, tris - len(extras.f)
    if far:  # thinned along with the back, the legs, belly and chin lose their fur: they get triangles of their own
        legs = shards.pick(shin).decimate(300)
        fringe = shards.pick(kept & low_).decimate(1450)
        back = shards.pick(kept & ~low_ & ~shin).decimate(budget - len(legs.f) - len(fringe.f))
        node.mesh = ruffle(back + fringe + legs) + extras
    else:
        node.mesh = shards.pick(kept).decimate(budget) + extras
    return k.save(s, f'{out}/{file}', meshopt=True, quantize='all', webp=True, quality=80, cap_kb=cap_kb)


base = np.round(np.clip(px[::-1], 0, 1) * 255).astype(np.uint8)
normal = s.image('rig_normal')
put('rig_basecolor', base, 1024, 86)
done = [save(19000, 'hog.glb', 6000, 2000)]  # caps: the game's budget table
put('rig_basecolor', base, 512, 86)
put('rig_normal', normal, 512)
done.append(save(4800, 'hog-lod.glb', 900, 600, far=True))
for path in set(temp):
    os.remove(path)
meta = {'file': 'hog.glb', 'lod': 'hog-lod.glb', 'height': height, 'stride': stride, 'attack': None,
        'bones': {'root': 'root', 'head': 'neck2', 'neck': 'neck1', 'spine': SPINE, 'jaw': 'jaw_01'},
        'tris': [d['tris'] for d in done], 'source': CREDIT}
with open(f'{out}/hog.meta.json', 'w', encoding='utf-8') as f:
    json.dump(meta, f, indent=2)
    f.write('\n')
print(json.dumps({'meta': meta, 'bytes': [d['bytes'] for d in done], 'extra_tris': len(extras.f), 'tusk_texels': len(keep),
                  'spot': spot, 'hide': [round(float(q), 3) for q in hide]}))
