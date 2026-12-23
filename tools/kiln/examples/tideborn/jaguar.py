"""Jaguar (tideborn tools/forge/jaguar.py): an edit of an existing creature, not a new build. Load Z's trimmed sunfang,
weld it, drop the hair strands, weight a lower jaw, trim the pounce into `attack`, close the run loop, build a flank-roll
`death`, take the travel out of the clips, write jaguar.glb, jaguar-lod.glb and jaguar.meta.json.

  source/jaguar-source-raw.glb comes from lib/jaguar_undraco.py: the original is Draco, which kiln cannot read
  cd examples/tideborn && kiln eval - < jaguar.py                 # eval, not run: the script edits files, it registers no asset
"""
import json
import os

import numpy as np
import kiln as k

CREDIT = 'Z sunfang (Grab3D jaguar, CC0 1.0), brow horns and hair strands removed, Jaw bone added'
TOES = ('frontToe.L', 'frontToe.R', 'rearToe.L', 'rearToe.R')
SPINE = ['spine_02', 'spine2', 'spine_04', 'spine_05', 'spine_06', 'chest']
FPS = 24
WELD = 1e-3          # the body is stitched patches with sub-mm cracks: closing them lets collapse reach 4.8k
HAIR_ISLAND = 200    # welded islands under this many verts are whisker / ear-tuft strands
UP = np.array([0.0, 0.0, 1.0])

s = k.load('source/jaguar-source-raw.glb')
rig = s.rig()
names = rig.bones
n = len(names)
B = {b: i for i, b in enumerate(names)}
par = [B[rig.parent(b)] if rig.parent(b) else -1 for b in names]
H = np.array([rig.head(b) for b in names])


# ---------- poses: (Q, d) per bone, local rotation and offset in armature axes, what a clip function takes ----------

def fk(pose):
    """World rotation from rest D and posed head p of every bone."""
    Q, d = pose
    D, p = np.empty((n, 3, 3)), np.empty((n, 3))
    for b, a in enumerate(par):
        if a < 0:
            D[b], p[b] = Q[b], H[b] + d[b]
        else:
            D[b], p[b] = D[a] @ Q[b], p[a] + D[a] @ (H[b] + d[b] - H[a])
    return D, p


# four points rigidly on each bone: skinning them is how a script reads a clip back
probe = k.mesh((H[:, None] + np.vstack([np.zeros(3), np.eye(3)])[None]).reshape(-1, 3),
               np.arange(n)[:, None] * 4 + np.array([0, 1, 2]),
               joints=np.repeat(np.arange(n), 4)[:, None] * np.array([1, 0, 0, 0]),
               weights=np.tile([1.0, 0, 0, 0], (n * 4, 1)))


def sample(clip):
    """The clip's poses at every frame."""
    out = []
    for f in range(round(rig.duration(clip) * FPS) + 1):
        v = rig.skin(probe, clip, f / FPS).v.reshape(n, 4, 3)
        p, D = v[:, 0], (v[:, 1:] - v[:, :1]).transpose(0, 2, 1)
        Q, d = D.copy(), p - H
        for b, a in enumerate(par):
            if a >= 0:
                Q[b], d[b] = D[a].T @ D[b], D[a].T @ (p[b] - p[a]) - (H[b] - H[a])
        out.append((Q, d))
    return out


def ypr(m):
    """(yaw, pitch, roll) in degrees of Rz(yaw) Rx(pitch) Ry(roll), the form of rotation a clip function may return."""
    p = np.arcsin(min(1.0, max(-1.0, m[2, 1])))
    if abs(m[2, 1]) > 0.99999:
        return tuple(np.degrees([np.arctan2(m[1, 0], m[0, 0]), p, 0.0]))
    return tuple(np.degrees([np.arctan2(-m[0, 1], m[1, 1]), p, np.arctan2(-m[2, 0], m[2, 2])]))


def rot(axis, angle):
    x, y, z = axis / np.linalg.norm(axis)
    K = np.array([[0, -z, y], [z, 0, -x], [-y, x, 0]])
    return np.eye(3) + np.sin(angle) * K + (1 - np.cos(angle)) * K @ K


def mix(a, b, t):
    """Pose between two: offsets straight, rotations along the short arc."""
    Q = a[0].copy()
    for i in range(n):
        R = a[0][i].T @ b[0][i]
        axis = np.array([R[2, 1] - R[1, 2], R[0, 2] - R[2, 0], R[1, 0] - R[0, 1]])  # 2 sin(angle) long
        long = float(np.linalg.norm(axis))
        if long > 1e-6:  # no two poses here are half a turn apart
            Q[i] = a[0][i] @ rot(axis, np.arctan2(long / 2, (np.trace(R) - 1) / 2) * t)
    return Q, a[1] * (1 - t) + b[1] * t


def toes(pose):
    return fk(pose)[1][[B[t] for t in TOES]]


# ---------- mesh ----------

def clean(mesh):
    welded = mesh.weld(1e-5)  # exact UV-seam splits only: strands still read as islands
    keep = [p for p in welded.split() if len(p.v) >= HAIR_ISLAND]
    body = keep[0]
    for p in keep[1:]:
        body = body + p
    body = body.weld(WELD)
    # the weld folds some patch overlaps onto each other; keep one face of each
    once = np.zeros(len(body.f), bool)
    once[np.unique(np.sort(body.f, axis=1), axis=0, return_index=True)[1]] = True
    return body.delete(~once)


def add_jaw(mesh):
    """Lower-jaw weights cut from the head and neck weights."""
    v = mesh.v
    x, y, z = np.abs(v[:, 0]), v[:, 1], v[:, 2]
    # mouth line: 0.812 at the lip front, 0.800 at the corner (y -0.88); lowered beside the narrower lower jaw
    line = np.interp(y, [-1.0, -0.95, -0.88, -0.84], [0.812, 0.812, 0.800, 0.796]) - 0.4 * np.maximum(0.0, x - 0.045)
    front = np.clip((-0.835 - y) / 0.045, 0.0, 1.0)  # fades into the throat behind the hinge
    w = np.clip((line - z) / 0.010, 0.0, 1.0) * front
    w = np.where(w > 1e-3, w, 0.0)
    J = np.concatenate([mesh['joints'], np.full((len(v), 1), B['Jaw'])], 1)
    W = np.concatenate([mesh['weights'] * (1 - w)[:, None], w[:, None]], 1)
    top = np.argsort(-W, 1, kind='stable')[:, :4]  # glTF takes four
    J, W = np.take_along_axis(J, top, 1), np.take_along_axis(W, top, 1)
    mesh['joints'], mesh['weights'] = J, W / W.sum(1)[:, None]
    return mesh, int((w > 0).sum()), int((w > 0.99).sum())


def skinned(mesh, pose):
    D, p = fk(pose)
    J, W, v = mesh['joints'].astype(np.int64), mesh['weights'], mesh.v
    out = np.zeros_like(v)
    for i in range(4):
        j = J[:, i]
        out += W[:, i:i + 1] * (np.einsum('vab,vb->va', D[j], v - H[j]) + p[j])
    return out


body, jaw_verts, jaw_full = add_jaw(clean(s['jaguar'].mesh))


# ---------- clips ----------

clips = {c: sample(c) for c in ('idle', 'walk', 'run', 'pounce', 'lie-down')}

# attack = the pounce from its standing start to touchdown + 1 frame (later frames twist the body round)
hz = np.array([toes(p)[:, 2] for p in clips['pounce']])
air = next(f for f in range(len(hz)) if hz[f].min() > 0.12)
land = next(f for f in range(air, len(hz)) if hz[f, :2].min() < 0.05)
end = land + 1
clips['attack'] = clips['pounce'][:end + 1]
attack = {'crouch': round((air - 1) / end, 3), 'land': round(land / end, 3)}

# sunfang's run ends one frame short of its start: key the first pose once more so the cycle closes
gap = float(np.linalg.norm(fk(clips['run'][0])[1] - fk(clips['run'][-1])[1], axis=1).max())
clips['run'] = clips['run'] + clips['run'][:1]


def death(fall=24, hold=30, roll=1.45):
    """The idle stance rolls onto its flank over `fall` frames (legs relax into the lie-down legs, the neck lays the head
    on the ground), held to `hold`. The body stays on the idle spot and heading; the runtime clamps the clip at its end."""
    q0, lie = clips['idle'][0], clips['lie-down'][-1]
    legs = [B[b] for b in names if b.startswith(('front', 'rear', 'clavicle'))]
    r = B['root']

    def centre(pose):
        p = fk(pose)[1]
        return (p[B['hips']] + p[B['chest']]) / 2

    def floored(pose, only_up=False):
        lo = skinned(body, pose)[:, 2].min()
        if only_up and lo >= 0:
            return pose
        d = pose[1].copy()
        d[r, 2] -= lo
        return pose[0], d

    def lay(side):
        Q, d = q0[0].copy(), q0[1].copy()
        Q[legs], d[legs] = lie[0][legs], lie[1][legs]
        p = fk((Q, d))[1]
        h = p[B['chest']] - p[B['hips']]
        c, R = centre((Q, d)), rot(np.array([h[0], h[1], 0.0]), roll * side)
        Q[r] = R @ Q[r]
        d[r] = c + R @ (p[r] - c) - H[r]
        return floored((Q, d))

    side = min((1, -1), key=lambda x: centre(lay(x))[2])  # the flank that rests lowest
    base = lay(side)
    # lay the head down: neck_01 and neck_04, 0.4 rad each, about one level axis. The original searched the angle against
    # the head bone tip that Blender's importer invents; axis and angle here are read off what it shipped.
    Q = base[0].copy()
    for bone in ('neck_01', 'neck_04'):
        i = B[bone]
        D = fk((Q, base[1]))[0]
        Q[i] = D[par[i]].T @ rot(np.array([0.66, -0.751, 0.0]), 0.4) @ D[i]
    q1 = floored((Q, base[1]))
    out = []
    for f in range(hold + 1):
        t = min(1.0, f / fall)
        out.append(floored(mix(q0, q1, t * t * (3 - 2 * t)), only_up=True))  # no frame sinks through the floor
    return out, side


clips['death'], side = death()

# the body moves in the game, not in the clip: hold the root's horizontal position (the bob stays)
moved = {}
for c in ('idle', 'walk', 'run', 'attack'):
    r = B['root']
    d0 = clips[c][0][1][r]
    path = np.array([p[1][r] - d0 for p in clips[c]])
    moved[c] = {'travel': round(float(np.hypot(path[-1, 0], path[-1, 1])), 3), 'peak': round(float(max(0.0, path[:, 2].max())), 3)}
    for i, (Q, d) in enumerate(clips[c]):
        d = d.copy()
        d[r, :2] = d0[:2]
        clips[c][i] = (Q, d)
attack.update(moved['attack'])


def planted_speed(clip, samples=96):
    """Metres per second at clip speed 1: how fast a planted paw slides back under the in-place body (median of the four)."""
    poses = clips[clip]
    last = len(poses) - 1
    P = []
    for i in range(samples + 1):
        f = last * i / samples
        a = min(int(f), last - 1)
        P.append(toes(mix(poses[a], poses[a + 1], f - a)))
    P = np.array(P)  # samples x 4 x 3
    dt = last / samples / FPS
    per = []
    for j in range(4):
        planted = P[:, j, 2] < P[:, j, 2].min() + 0.02
        per.append(float(np.median(np.abs(np.gradient(P[:, j, 1], dt)[planted]))))
    return round(float(np.median(per)), 3)


stride = {c: planted_speed(c) for c in ('walk', 'run')}
idle = skinned(body, clips['idle'][0])[:, 2]
height = round(float(idle.max() - idle.min()), 3)

for c in ('idle', 'walk', 'run', 'attack', 'death'):
    poses = clips[c]
    keys = [{names[b]: {'rot': ypr(Q[b]), 'at': d[b]} for b in range(n)} for Q, d in poses]
    rig.clip(c, (len(poses) - 1) / FPS, lambda u, keys=keys: keys[round(u * (len(keys) - 1))],
             loop=c in ('idle', 'walk', 'run'), fps=FPS)
    rig.reduce(c, angle=0.02, dist=0.0001)
for c in ('pounce', 'lie-down'):
    rig.remove(c)
    s.remove_clip(c)
s.set_rig(rig)


# ---------- files ----------

def save(mesh, file, cap_kb):
    s['jaguar'].mesh = mesh.smooth_shaded(180)
    return k.save(s, f"{k.profile['out']}/{file}", meshopt=True, quantize='all', webp=True, quality=80, cap_kb=cap_kb)


lod0 = body.decimate(19000)
done = [save(lod0, 'jaguar.glb', 2000)]
# set_image with an array encodes at quality 90 whatever save() says, so the halved maps go through files at 80
small = []
for image in ('rig_normal', 'rig_basecolor'):
    path = k.image_save(f"{k.profile['out']}/jaguar-{image}.webp", k.resize(s.image(image), 512, 512, filter='box'), quality=80)
    s.set_image(image, path)
    small.append(path)
done.append(save(lod0.decimate(4800), 'jaguar-lod.glb', 600))
for path in small:
    os.remove(path)
meta = {'file': 'jaguar.glb', 'lod': 'jaguar-lod.glb', 'height': height, 'stride': stride, 'attack': attack,
        'bones': {'root': 'root', 'head': 'head', 'neck': 'neck_01', 'spine': SPINE, 'jaw': 'Jaw'},
        'tris': [d['tris'] for d in done], 'source': CREDIT}
if not (0 < stride['walk'] < stride['run'] and 0 < attack['crouch'] < attack['land'] < 1):
    raise ValueError(f'bad stride {stride} or attack {attack}')
with open(f"{k.profile['out']}/jaguar.meta.json", 'w', encoding='utf-8') as f:
    json.dump(meta, f, indent=2)
    f.write('\n')
print(json.dumps({'meta': meta, 'bytes': [d['bytes'] for d in done], 'run_gap_before': round(gap, 3), 'pounce_frames': [air, land, end],
                  'jaw_verts': [jaw_verts, jaw_full], 'death_side': side}))
