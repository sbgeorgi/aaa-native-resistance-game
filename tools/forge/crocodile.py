"""Forge the American crocodile (Crocodylus acutus) for Tideborn 0.18 (track T1-crocodile; SPEC 4, SPEC-AMEND 2, 7, 22).

Source: Mint "Crocodile" (CC0 1.0, https://mint.gg/free-3d-models/crocodile), reached us as Z originals/crocodile.glb
(19,434 tris, JPEG 2048 textures, no rig). `--trim` copies it once, textures cut to 1024/1024/512, into
assets/creature-source/crocodile-source.glb, the only file the build reads.

The build: weld the UV-split mesh, straighten and lengthen the curled tail, lengthen and narrow the snout toward the
C. acutus head, flatten the cartoon belly, scale to 3.4 m with the shoulders at the origin and the feet on the ground,
olive-grey back to pale belly as a vertex colour over the cream texture (mouth and teeth stay white), a 23-bone rig
with heat weights and the lower jaw masked to Jaw, then idle, walk, run, attack, hit and death keyed from analytic
two-bone IK (feet planted while in stance), every clip but death in place. Front is Blender -Y (glTF +Z), like the
hog and jaguar sources.

Usage (headless Blender, factory startup; one process per job):
  blender -b --factory-startup --python tools/forge/crocodile.py -- --trim <Z crocodile.glb> [--only crocodile]
  blender -b --factory-startup --python tools/forge/crocodile.py -- [--only crocodile]
      exports public/creatures/crocodile.glb, crocodile-lod.glb (Meshopt) and assets/creature-source/crocodile.meta.json
  blender -b --factory-startup --python tools/forge/crocodile.py -- --sheet <out.png> --part main|8m|20m|gait|run|rig
      review render only, writes nothing in the repo
"""
import json
import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector, kdtree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lib  # noqa: E402

ID = 'crocodile'
SRC = lib.SOURCE + '/crocodile-source.glb'
FPS = 30
LENGTH = 3.4          # snout to tail tip, metres (a large adult; elite)
TAIL_K = 1.32         # tail lengthening: the source tail is about a third of the body, a real one about half
SNOUT_K, SNOUT_TAPER = 1.32, 0.2
BELLY_K = 0.78        # belly bulge below the body midline kept at this fraction
LEGS = ('FrontL', 'FrontR', 'HindL', 'HindR')
BODY = ('Hips', 'Spine', 'Chest', 'Neck', 'Head', 'Jaw', 'Tail1', 'Tail2', 'Tail3', 'Tail4', 'Tail5')
U = 1.0  # metres per source unit, scales the analysis thresholds; set in build()
SOURCE_NOTE = 'Mint "Crocodile" (mint.gg/free-3d-models/crocodile), CC0 1.0; re-rigged and animated for Tideborn 0.18'


def argv():
    a = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    out = {'trim': None, 'only': None, 'sheet': None, 'part': 'main'}
    i = 0
    while i < len(a):
        k = a[i].lstrip('-')
        if k not in out:
            raise SystemExit(f'unknown argument {a[i]}')
        out[k] = a[i + 1]
        i += 2
    if out['only'] not in (None, ID):
        raise SystemExit(f'--only takes {ID}')
    return out


# ---------------------------------------------------------------- source trim

def trim(src, overwrite):
    if os.path.exists(SRC) and not overwrite:
        raise FileExistsError(f'{SRC} exists; rerun with --only {ID} to replace it')
    lib.reset()
    arm, meshes = lib.import_glb(src)
    if arm is not None or len(meshes) != 1:
        raise RuntimeError(f'{src}: want one unrigged mesh, got armature={arm} meshes={len(meshes)}')
    print('trim textures', lib.cap_textures(meshes[0], {'base': 1024, 'normal': 1024, 'orm': 512}))
    bpy.ops.object.select_all(action='DESELECT')
    meshes[0].select_set(True)
    os.makedirs(lib.SOURCE, exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=SRC, export_format='GLB', use_selection=True, export_yup=True,
                              export_image_format='JPEG', export_image_quality=90, export_tangents=False,
                              export_animations=False, export_skins=False, export_cameras=False, export_lights=False)
    print('TRIM', SRC, os.path.getsize(SRC), 'bytes')


# ---------------------------------------------------------------- mesh

def vget(me):
    a = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get('co', a)
    return a.reshape(-1, 3).astype(np.float64)


def vset(me, p):
    me.vertices.foreach_set('co', p.astype(np.float32).ravel())
    me.update()


def smooth(x, a, b):
    t = np.clip((np.asarray(x, dtype=np.float64) - a) / (b - a), 0.0, 1.0)
    return t * t * (3 - 2 * t)


def load():
    lib.reset()
    arm, meshes = lib.import_glb(SRC)
    if arm is not None or len(meshes) != 1:
        raise RuntimeError(f'{SRC}: want one unrigged mesh')
    ob = meshes[0]
    ob.name = ob.data.name = 'Crocodile'
    if ob.matrix_world != Matrix.Identity(4):
        raise RuntimeError('source mesh has an object transform; the forge expects identity')
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)  # the importer splits vertices at UV seams
    bm.to_mesh(ob.data)
    bm.free()
    with bpy.context.temp_override(object=ob, active_object=ob, selected_objects=[ob]):
        bpy.ops.mesh.customdata_custom_splitnormals_clear()
    ob.data.shade_smooth()
    return ob


def centerline(P, start, d, step=0.035, r=0.24):
    pts, c = [start], start
    for _ in range(90):
        p = c + d * step
        rel = P - p
        along = rel @ d
        lat = np.linalg.norm(rel - np.outer(along, d), axis=1)
        sel = (np.abs(along) < step * 0.6) & (lat < r)
        if sel.sum() < 12:
            break
        cn = P[sel].mean(0)
        nd = cn - c
        d = 0.5 * d + 0.5 * nd / np.linalg.norm(nd)
        d /= np.linalg.norm(d)
        c = cn
        pts.append(c)
    pts = np.array(pts)
    if len(pts) < 8:
        raise RuntimeError(f'tail centreline has {len(pts)} points; the source changed')
    sm = pts.copy()
    sm[1:-1] = (pts[:-2] + 2 * pts[1:-1] + pts[2:]) / 4
    return sm


def unbend_tail(P, y0):
    """Straighten the curled tail along +Y from y0 and lengthen it by TAIL_K (ramped in over the first 0.12 units)."""
    tor = P[(np.abs(P[:, 0]) < 0.12) & (np.abs(P[:, 1] - y0) < 0.03)]
    c0 = np.array([0.0, y0, (tor[:, 2].min() + tor[:, 2].max()) / 2])
    C = centerline(P, c0, np.array([0.0, 1.0, 0.0]))
    A, B = C[:-1], C[1:]
    seg = B - A
    L = np.linalg.norm(seg, axis=1)
    T = seg / L[:, None]
    cum = np.concatenate([[0], np.cumsum(L)])[:-1]
    rel = P[:, None, :] - A[None]
    t = np.einsum('nmk,mk->nm', rel, seg) / (L * L)
    t[:, :-1] = np.clip(t[:, :-1], 0, 1)
    t[:, -1] = np.maximum(t[:, -1], 0)
    t[:, 0] = np.clip(t[:, 0], -1, 1)
    near = A[None] + t[..., None] * seg[None]
    dist = np.linalg.norm(P[:, None, :] - near, axis=2)
    m = dist.argmin(1)
    idx = np.arange(len(P))
    tt, dd = t[idx, m], dist[idx, m]
    s = cum[m] + tt * L[m]
    tail = (s > 0) & (dd < 0.25)
    prv, nxt = T[np.maximum(m - 1, 0)], T[np.minimum(m + 1, len(T) - 1)]
    lo = tt < 0.5
    w = np.where(lo, 0.5 + tt, tt - 0.5)[:, None]
    tan = np.where(lo[:, None], (1 - w) * prv + w * T[m], (1 - w) * T[m] + w * nxt)
    tan /= np.linalg.norm(tan, axis=1)[:, None]
    z = np.array([0.0, 0.0, 1.0])
    nrm = np.cross(z, tan)
    nrm /= np.linalg.norm(nrm, axis=1)[:, None]
    bin_ = np.cross(tan, nrm)
    r = P - (A[m] + tt[:, None] * seg[m])
    a, h, e = (r * nrm).sum(1), (r * bin_).sum(1), (r * tan).sum(1)
    k, ramp = TAIL_K, 0.12
    s2 = np.where(s < ramp, s + (k - 1) * s * s / (2 * ramp), s * k - (k - 1) * ramp / 2)
    out = P.copy()
    q = np.stack([-a, s2 + e, h], 1) + c0  # straight frame: tangent +Y, lateral -X, up +Z
    out[tail] = q[tail]
    print(f'tail: {len(C)} centreline points, arc {cum[-1] + L[-1]:.3f} -> x{k}, {tail.sum()} verts moved')
    return out


def reshape(P):
    """Source units in, source units out: centred on x, tail straight, snout longer and narrower, belly flatter."""
    torso = P[np.abs(P[:, 1]) < 0.1]
    P[:, 0] -= (torso[:, 0].min() + torso[:, 0].max()) / 2
    P = unbend_tail(P, 0.42)
    ytip = P[:, 1].min()
    ys = -0.74
    sn = P[:, 1] < ys
    t = np.clip((ys - P[:, 1]) / (ys - ytip), 0, 1)
    P[sn, 0] *= 1 - SNOUT_TAPER * t[sn]
    P[sn, 1] = ys + (P[sn, 1] - ys) * SNOUT_K
    mid = (P[:, 1] > -0.62) & (P[:, 1] < 0.45)
    zc = np.median(P[mid & (np.abs(P[:, 0]) < 0.1), 2])
    w = (1 - smooth(np.abs(P[:, 0]), 0.2, 0.34)) * smooth(P[:, 1], -0.68, -0.55) * (1 - smooth(P[:, 1], 0.35, 0.5))
    below = P[:, 2] < zc
    P[below, 2] -= w[below] * (P[below, 2] - zc) * (1 - BELLY_K)
    return P


# ---------------------------------------------------------------- landmarks (metres, final frame)

def mouth_gap(P, N, head):
    """Fit the mouth's gap line z(y) from centre slices of the head: the gap is the widest z interval with an up-facing
    surface (tongue) below and a down-facing one (palate) above. Returns (a, b, y_hinge, gap at the tip)."""
    ytip = P[:, 1].min()
    ys, zs, gs = [], [], []
    for y in np.linspace(ytip + 0.03 * U, ytip + 0.5 * U, 40):
        sel = head & (np.abs(P[:, 1] - y) < 0.012 * U) & (np.abs(P[:, 0]) < 0.06 * U)
        if sel.sum() < 6:
            continue
        o = np.argsort(P[sel, 2])
        z, nz = P[sel, 2][o], N[sel, 2][o]
        best = (0.0, np.nan)
        for i in range(len(z) - 1):
            if nz[i] > 0.2 and nz[i + 1] < -0.2 and z[i + 1] - z[i] > best[0]:
                best = (z[i + 1] - z[i], (z[i] + z[i + 1]) / 2)
        ys.append(y)
        gs.append(best[0] if best[0] > 0.02 * U else 0.0)
        zs.append(best[1])
    ys, zs, gs = np.array(ys), np.array(zs), np.array(gs)
    ok = gs > 0
    if ok.sum() < 6:
        raise RuntimeError(f'mouth gap found in {ok.sum()} slices; want an open mouth in the source')
    b, a = np.polyfit(ys[ok], zs[ok], 1)
    closed = ys[(~ok) & (ys > ys[ok].min())]
    yh = closed.min() if len(closed) else ys[ok].max()
    gtip = np.median(gs[ok][:4])
    return a, b, yh, gtip


def legs_of(P, ysh, yhip):
    out = {}
    for name, side, lo, hi in (('FrontL', 1, ysh - 0.28 * U, ysh + 0.3 * U), ('FrontR', -1, ysh - 0.28 * U, ysh + 0.3 * U),
                               ('HindL', 1, yhip - 0.3 * U, yhip + 0.3 * U), ('HindR', -1, yhip - 0.3 * U, yhip + 0.3 * U)):
        lat = side * P[:, 0]
        leg = P[(P[:, 1] > lo) & (P[:, 1] < hi) & (lat > 0.34 * U)]
        ll = side * leg[:, 0]
        zmin = leg[:, 2].min()
        foot = leg[leg[:, 2] < zmin + 0.09 * U]
        fl = side * foot[:, 0]
        wl = np.percentile(fl, 8)
        wrist_pts = foot[np.abs(fl - wl) < 0.04 * U]
        W = np.array([side * wl, wrist_pts[:, 1].mean(), zmin + 0.07 * U])
        dist = np.linalg.norm(foot - W, axis=1)
        toe = foot[dist > np.percentile(dist, 70)].mean(0)
        toe[2] = zmin + 0.035 * U
        band = P[(P[:, 1] > lo) & (P[:, 1] < hi) & (np.abs(side * P[:, 0] - 0.4 * U) < 0.03 * U)]
        S = np.array([side * 0.24 * U, band[:, 1].mean(), band[:, 2].mean()])
        em = 0.42 * U + 0.6 * (wl - 0.42 * U)
        eb = leg[np.abs(ll - em) < 0.035 * U]
        E = eb.mean(0)
        E[2] = 0.5 * (E[2] + eb[:, 2].max() - 0.06 * U)
        out[name] = (S, E, W, toe)
    return out


def head_mask(P, ysh):
    return (P[:, 1] < ysh - 0.15 * U) & (np.abs(P[:, 0]) < 0.2 * U)


def landmarks(P, N, ysh, yhip):
    """Joint positions from the reshaped mesh (metres; thresholds scale with U)."""
    mid = np.abs(P[:, 0]) < 0.1 * U

    def zc(y, w=0.04):
        s = P[mid & (np.abs(P[:, 1] - y) < w * U)][:, 2]
        return (s.min() + s.max()) / 2
    ytip, ytail = P[:, 1].min(), P[:, 1].max()
    head = head_mask(P, ysh)
    a, b, yh, gtip = mouth_gap(P, N, head)
    J = {'ytip': ytip, 'ytail': ytail, 'ysh': ysh, 'yhip': yhip, 'gap': (a, b), 'yhinge': yh, 'gtip': gtip}
    J['zc'] = {y: zc(y) for y in (ysh, yhip)}
    J['legs'] = legs_of(P, ysh, yhip)
    torso = P[mid & (P[:, 1] > ysh) & (P[:, 1] < yhip)]
    J['belly'] = torso[:, 2].min()
    J['back'] = torso[:, 2].max()
    J['zcf'] = zc
    yg = np.linspace(ytip, ytail, 160)
    zg = np.array([zc(y, 0.03) if (mid & (np.abs(P[:, 1] - y) < 0.03 * U)).sum() > 3 else np.nan for y in yg])
    ok = ~np.isnan(zg)
    J['zline'] = (yg, np.interp(yg, yg[ok], zg[ok]))
    J['head'] = head
    return J


# ---------------------------------------------------------------- colour and material

def paint(ob, P, J):
    """Olive-grey back to pale belly (C. acutus), dark tail bands, mouth and teeth white: a vertex colour over the texture."""
    me = ob.data
    nrm = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get('normal', nrm)
    N = nrm.reshape(-1, 3)
    zc = np.interp(P[:, 1], *J['zline'])
    up = np.clip(0.55 * N[:, 2] + 0.45 * np.tanh((P[:, 2] - zc) / (0.08 * U)), -1, 1)
    dorsal = np.array([0.23, 0.235, 0.165])
    flank = np.array([0.50, 0.49, 0.36])
    belly = np.array([0.98, 0.95, 0.80])
    t1 = smooth(up, -0.45, 0.05)[:, None]
    t2 = smooth(up, 0.05, 0.55)[:, None]
    col = belly * (1 - t1) + flank * t1
    col = col * (1 - t2) + dorsal * t2
    tail = P[:, 1] > J['yhip'] + 0.25 * U
    band = 0.5 + 0.5 * np.sin((P[:, 1] - J['yhip']) / 0.3 * 2 * np.pi)
    dark = np.where(tail, 1 - 0.45 * smooth(band, 0.55, 0.8) * t2[:, 0], 1.0)
    mott = 1 - 0.12 * (0.5 + 0.5 * np.sin(P[:, 0] * 28 + np.sin(P[:, 1] * 16) * 2.3) * np.sin(P[:, 1] * 25)) * t2[:, 0]
    col *= (dark * mott)[:, None]
    # mouth interior (palate faces down above the gap line, tongue faces up below it) and every tooth stay white
    a, b = J['gap']
    zg = a + b * P[:, 1]
    inside = J['head'] & (P[:, 1] < J['yhinge'] + 0.02 * U) & (np.abs(P[:, 2] - zg) < 0.11 * U)
    mouth = inside & (((N[:, 2] < -0.25) & (P[:, 2] > zg - 0.01 * U)) | ((N[:, 2] > 0.25) & (P[:, 2] < zg + 0.01 * U)))
    mouth &= np.abs(P[:, 0]) < 0.17 * U
    lips = J['head'] & (P[:, 1] < J['yhinge']) & (np.abs(P[:, 2] - zg) < 0.92 * halfgap(P, J))
    col[mouth | lips] = 1.0
    attr = me.color_attributes.new('Col', 'FLOAT_COLOR', 'POINT')
    rgba = np.concatenate([col, np.ones((len(col), 1))], 1).astype(np.float32)
    attr.data.foreach_set('color', rgba.ravel())
    me.color_attributes.active_color = attr
    me.color_attributes.render_color_index = me.color_attributes.find('Col')
    print(f'paint: mouth {mouth.sum()} verts, between the lips {lips.sum()} verts')


def tint_material(ob):
    """Base colour = texture x vertex colour (the glTF exporter writes COLOR_0; three multiplies it in)."""
    if len(ob.data.materials) != 1:
        raise RuntimeError(f'{len(ob.data.materials)} materials; want 1')
    nt = ob.data.materials[0].node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    link = bsdf.inputs['Base Color'].links[0]
    src = link.from_socket
    vc = nt.nodes.new('ShaderNodeVertexColor')
    vc.layer_name = 'Col'
    mix = nt.nodes.new('ShaderNodeMix')
    mix.data_type = 'RGBA'
    mix.blend_type = 'MULTIPLY'
    mix.inputs['Factor'].default_value = 1.0
    nt.links.remove(link)
    rgba = [s for s in mix.inputs if s.type == 'RGBA']
    nt.links.new(src, rgba[0])
    nt.links.new(vc.outputs['Color'], rgba[1])
    nt.links.new([s for s in mix.outputs if s.type == 'RGBA'][0], bsdf.inputs['Base Color'])


# ---------------------------------------------------------------- rig

def bones_of(J):
    """{name: (head, tail, parent, connected)} for the 23-bone rig (SPEC 4)."""
    zc = J['zcf']
    ysh, yhip, ytip, ytail = J['ysh'], J['yhip'], J['ytip'], J['ytail']
    a, b = J['gap']
    V = lambda x, y, z: Vector((x, y, z))  # noqa: E731
    y1, y2 = yhip + (ysh - yhip) / 3, yhip + 2 * (ysh - yhip) / 3
    yskull = J['yhinge'] + 0.1 * U
    zh = zc(yskull + 0.02 * U) + 0.02 * U
    out = {
        'Hips': (V(0, yhip, zc(yhip)), V(0, y1, zc(y1)), None, False),
        'Spine': (V(0, y1, zc(y1)), V(0, y2, zc(y2)), 'Hips', True),
        'Chest': (V(0, y2, zc(y2)), V(0, ysh, zc(ysh)), 'Spine', True),
        'Neck': (V(0, ysh, zc(ysh)), V(0, yskull, zh), 'Chest', True),
        'Head': (V(0, yskull, zh), V(0, ytip + 0.02 * U, a + b * (ytip + 0.02 * U) + J['gtip'] * 0.5), 'Neck', True),
        'Jaw': (V(0, J['yhinge'] + 0.02 * U, a + b * J['yhinge'] - 0.01 * U),
                V(0, ytip + 0.03 * U, a + b * (ytip + 0.03 * U) - J['gtip'] * 0.5 - 0.02 * U), 'Head', False),
    }
    ts = np.linspace(yhip, ytail - 0.03 * U, 6)
    prev = 'Hips'
    for i in range(5):
        out[f'Tail{i + 1}'] = (V(0, ts[i], zc(ts[i], 0.05)), V(0, ts[i + 1], zc(ts[i + 1], 0.05)), prev, i > 0)
        prev = f'Tail{i + 1}'
    for leg, (S, E, W, toe) in J['legs'].items():
        par = 'Chest' if leg.startswith('Front') else 'Hips'
        out[leg + 'Upper'] = (Vector(S), Vector(E), par, False)
        out[leg + 'Lower'] = (Vector(E), Vector(W), leg + 'Upper', True)
        out[leg + 'Foot'] = (Vector(W), Vector(toe), leg + 'Lower', True)
    if len(out) != 23:
        raise RuntimeError(f'{len(out)} bones; SPEC 4 wants 23')
    return out


def build_armature(spec):
    ad = bpy.data.armatures.new('CrocodileRig')
    arm = bpy.data.objects.new('CrocodileRig', ad)
    bpy.context.scene.collection.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    arm.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    for name, (h, t, par, con) in spec.items():
        eb = ad.edit_bones.new(name)
        eb.head, eb.tail, eb.roll = h, t, 0.0
        if par:
            eb.parent = ad.edit_bones[par]
            eb.use_connect = con
    bpy.ops.object.mode_set(mode='OBJECT')
    return arm


def halfgap(P, J):
    """Half the mouth opening at each vertex's y: the tip gap closing linearly to nothing at the hinge."""
    return 0.5 * J['gtip'] * np.clip((J['yhinge'] - P[:, 1]) / (J['yhinge'] - J['ytip']), 0, 1)


def jaw_side(me, P, J):
    """True for the lower jaw. The mesh is one closed surface with the teeth fused to the gums, so a plane cut would
    split a tooth whose tip crosses the gap line: each vertex between the lips instead joins whichever jaw is nearer
    along the surface (Dijkstra over mesh edges from seeds clearly above and below the gap)."""
    import heapq
    a, b = J['gap']
    zg = a + b * P[:, 1]
    hg = halfgap(P, J)
    front = J['head'] & (P[:, 1] < J['yhinge'])
    up = front & (P[:, 2] > zg + hg + 0.02 * U)
    lo = front & (P[:, 2] < zg - hg - 0.02 * U)
    e = np.empty(len(me.edges) * 2, np.int64)
    me.edges.foreach_get('vertices', e)
    e = e.reshape(-1, 2)
    e = e[J['head'][e[:, 0]] & J['head'][e[:, 1]]]
    nb = {}
    for i, j in e:
        w = float(np.linalg.norm(P[i] - P[j]))
        nb.setdefault(i, []).append((j, w))
        nb.setdefault(j, []).append((i, w))
    dist = {}
    heap = [(0.0, int(i), bool(lo[i])) for i in np.nonzero(up | lo)[0]]
    heapq.heapify(heap)
    while heap:
        d, i, side = heapq.heappop(heap)
        if i in dist:
            continue
        dist[i] = (d, side)
        for j, w in nb.get(i, ()):
            if j not in dist:
                heapq.heappush(heap, (d + w, j, side))
    lower = P[:, 2] < zg
    for i in np.nonzero(front)[0]:
        if i in dist:
            lower[i] = dist[i][1]
    return lower


def skin(ob, arm, P, J):
    bpy.ops.object.select_all(action='DESELECT')
    ob.select_set(True)
    arm.select_set(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.parent_set(type='ARMATURE_AUTO')
    names = [b.name for b in arm.data.bones]
    col = {n: i for i, n in enumerate(names)}
    gi = {g.index: col[g.name] for g in ob.vertex_groups if g.name in col}
    Wt = np.zeros((len(P), len(names)))
    for v in ob.data.vertices:
        for g in v.groups:
            if g.group in gi:
                Wt[v.index, gi[g.group]] = g.weight
    empty = Wt.sum(1) < 1e-6
    # any vertex heat leaves unweighted takes the weights of the nearest weighted one
    kd = kdtree.KDTree(int((~empty).sum()))
    for i in np.nonzero(~empty)[0]:
        kd.insert(Vector(P[i]), int(i))
    kd.balance()
    for i in np.nonzero(empty)[0]:
        Wt[i] = Wt[kd.find(Vector(P[i]))[1]]
    # lower jaw masked to Jaw: below the gap line in front of the hinge, faded out over 6 cm behind it
    a, b = J['gap']
    zg = a + b * P[:, 1]
    yh = J['yhinge']
    lower = jaw_side(ob.data, P, J)
    head = J['head']
    m = np.where(head & lower, 1 - smooth(P[:, 1], yh - 0.01 * U, yh + 0.07 * U), 0.0)
    m[head & lower & (P[:, 1] < yh - 0.01 * U)] = 1.0
    front = P[:, 1] < yh - 0.03 * U
    Wt[front & head, :] = 0.0
    Wt[front & head, col['Head']] = 1.0
    Wt[:, col['Jaw']] = 0.0
    Wt *= (1 - m)[:, None] / np.maximum(Wt.sum(1), 1e-9)[:, None]
    Wt[:, col['Jaw']] = m
    # four strongest influences, normalised
    order = np.argsort(-Wt, axis=1)
    keep = np.zeros_like(Wt, bool)
    np.put_along_axis(keep, order[:, :4], True, axis=1)
    Wt = np.where(keep, Wt, 0.0)
    Wt /= Wt.sum(1)[:, None]
    for g in list(ob.vertex_groups):
        ob.vertex_groups.remove(g)
    groups = [ob.vertex_groups.new(name=n) for n in names]
    for i in range(len(P)):
        for j in np.nonzero(Wt[i] > 1e-4)[0]:
            groups[j].add([i], float(Wt[i, j]), 'REPLACE')
    print(f'skin: heat left {int(empty.sum())} verts unweighted (filled from neighbours); jaw {int((m > 0.5).sum())} verts')


# ---------------------------------------------------------------- pose solver (analytic IK, keyed as FK)

def E(yaw=0.0, pitch=0.0, roll=0.0):
    """World-axis rotation: yaw about Z (+ turns the snout to the animal's left, +X), pitch about X (+ dips a forward bone,
    lifts a backward one), roll about Y."""
    return Matrix.Rotation(yaw, 3, 'Z') @ Matrix.Rotation(pitch, 3, 'X') @ Matrix.Rotation(roll, 3, 'Y')


class Rig:
    def __init__(self, arm):
        self.arm = arm
        self.R = {b.name: b.matrix_local.copy() for b in arm.data.bones}
        self.par = {b.name: b.parent.name if b.parent else None for b in arm.data.bones}
        self.len = {b.name: b.length for b in arm.data.bones}
        self.rel = {n: (self.R[p].inverted() @ self.R[n]) if p else self.R[n] for n, p in self.par.items()}
        self.pole, self.W0, self.reach = {}, {}, {}
        for leg in LEGS:
            S, Ej, W = (self.R[leg + k].translation for k in ('Upper', 'Lower', 'Foot'))
            u = (W - S).normalized()
            v = (Ej - S) - u * (Ej - S).dot(u)
            self.pole[leg] = v.normalized()
            self.W0[leg] = W.copy()
            self.reach[leg] = []

    @staticmethod
    def about(M, piv, rot3):
        return Matrix.Translation(piv) @ rot3.to_4x4() @ Matrix.Translation(-piv) @ M

    def delta(self, P, n):
        return (P[n] @ self.R[n].inverted()).to_3x3().normalized()

    def solve(self, pose):
        """pose: {'root': (offset, rot3, pivot), 'rot': {bone: E(...)}, 'feet': {leg: (W, foot rot3)}} -> {bone: armature matrix}."""
        P = {}
        off, rot, piv = pose['root']
        P['Hips'] = Matrix.Translation(off) @ self.about(self.R['Hips'], piv, rot)
        for n in BODY[1:]:
            p = self.par[n]
            ident = P[p] @ self.rel[n]
            D = self.delta(P, p)
            r = D @ pose['rot'].get(n, Matrix.Identity(3)) @ D.inverted()
            P[n] = self.about(ident, ident.translation, r)
        for leg in LEGS:
            U, L, F = leg + 'Upper', leg + 'Lower', leg + 'Foot'
            p = self.par[U]
            iu = P[p] @ self.rel[U]
            S = iu.translation
            W, frot = pose['feet'][leg]
            l1, l2 = self.len[U], self.len[L]
            dv = W - S
            d = dv.length
            self.reach[leg].append(d / (l1 + l2))
            d = min(max(d, abs(l1 - l2) * 1.05), (l1 + l2) * 0.999)
            u = dv.normalized()
            a = (l1 * l1 - l2 * l2 + d * d) / (2 * d)
            h = math.sqrt(max(l1 * l1 - a * a, 0.0))
            v = self.delta(P, p) @ self.pole[leg]
            v = (v - u * v.dot(u)).normalized()
            Ej = S + u * a + v * h
            P[U] = self.aim(iu, Ej - S)
            il = P[U] @ self.rel[L]
            P[L] = self.aim(il, (S + u * d) - il.translation)
            hf = (P[L] @ self.rel[F]).translation
            P[F] = Matrix.Translation(hf) @ (frot @ self.R[F].to_3x3()).to_4x4()
        return P

    def aim(self, M, d):
        y = M.to_3x3().col[1].normalized()
        return self.about(M, M.translation.copy(), y.rotation_difference(d.normalized()).to_matrix())

    def key(self, name, frames):
        """frames: list of pose dicts, one per frame (frame 0..N). Creates the action and keys every bone."""
        act = bpy.data.actions.new(name)
        act.use_fake_user = True
        lib.assign(self.arm, act)
        pbs = self.arm.pose.bones
        for pb in pbs:
            pb.rotation_mode = 'QUATERNION'
        last = {}
        for f, pose in enumerate(frames):
            P = self.solve(pose)
            for pb in pbs:
                n = pb.name
                p = self.par[n]
                B = (self.R[n].inverted() @ P[n]) if p is None else (self.rel[n].inverted() @ P[p].inverted() @ P[n])
                loc, q, _ = B.decompose()
                if n in last and last[n].dot(q) < 0:
                    q.negate()
                last[n] = q
                pb.rotation_quaternion = q
                pb.keyframe_insert('rotation_quaternion', frame=f)
                if p is None:
                    pb.location = loc
                    pb.keyframe_insert('location', frame=f)
        act.frame_range = (0, len(frames) - 1)
        act.use_frame_range = True
        print(f'clip {name}: {len(frames) - 1} frames, reach ' + ', '.join(f'{k} {max(v):.3f}' for k, v in self.reach.items()))
        if name != 'death' and max(max(v) for v in self.reach.values()) > 0.999:
            raise RuntimeError(f'clip {name}: a foot target is out of reach (the foot would slide)')
        for v in self.reach.values():
            v.clear()
        return act


# ---------------------------------------------------------------- clips

def knots(u, pts):
    """Smooth (cosine) interpolation through [(u, value), ...]."""
    for (u0, a), (u1, b) in zip(pts, pts[1:]):
        if u <= u1:
            t = 0.0 if u1 == u0 else (u - u0) / (u1 - u0)
            t = 0.5 - 0.5 * math.cos(math.pi * min(max(t, 0.0), 1.0))
            return a + (b - a) * t
    return pts[-1][1]


class Clips:
    def __init__(self, rig, J):
        self.rig, self.J = rig, J
        R = rig.R
        self.hip_piv = R['Hips'].translation.copy()
        self.lat = {leg: abs(rig.W0[leg].x) for leg in LEGS}
        self.sh = {leg: abs(R[leg + 'Upper'].translation.x) for leg in LEGS}
        self.side = {leg: (1 if leg.endswith('L') else -1) for leg in LEGS}
        self.foot_z = {leg: rig.W0[leg].z for leg in LEGS}
        self.lie = -(J['belly'] - 0.015)        # body lowered onto the belly (basking)
        self.alpha = math.atan2(J['gtip'], J['yhinge'] - J['ytip'])  # rest gape
        self.stats = {}

    def base_foot(self, leg, narrow):
        """Neutral stance foot: rest height, under the girdle fore-aft (the rest pose reaches the front feet forward),
        pulled in toward the body by `narrow`."""
        w = self.rig.W0[leg].copy()
        s = self.side[leg]
        w.x = s * (self.sh[leg] + (self.lat[leg] - self.sh[leg]) * narrow)
        w.y = self.rig.R[leg + 'Upper'].translation.y + (-0.04 if leg.startswith('Front') else 0.03)
        return w

    def pose(self, z=0.0, hyaw=0.0, hpitch=0.0, hroll=0.0, rot=None, feet=None, off=None, piv=None):
        o = Vector((0, 0, z)) if off is None else off
        return {'root': (o, E(hyaw, hpitch, hroll), piv or self.hip_piv), 'rot': rot or {}, 'feet': feet}

    def jaw(self, close):
        """close: 0 = rest gape, 1 = shut. Never fully shut (teeth would cross)."""
        return E(pitch=-min(close, 0.8) * self.alpha)

    def gait(self, name, T, duty, speed, lift, raise_, narrow, amp, tail_amp, head_keep, droop, bob):
        """Diagonal-pair walk/trot: FL with HR, FR with HL (hind leads by 0.04 of a cycle). In place; stance feet move
        back at `speed`, so the clip's stride is exactly `speed` m/s at clip speed 1."""
        n = round(T * FPS)
        S = speed * duty * T
        ph = {'FrontL': 0.0, 'HindR': 0.04, 'FrontR': 0.5, 'HindL': 0.54}
        frames = []
        for f in range(n + 1):
            t = f / n
            c = math.cos(2 * math.pi * (t + 0.5))       # +1 when HindL touches down (left hip forward)
            c2 = math.cos(2 * math.pi * (t + 0.5) - 0.9)
            feet = {}
            for leg in LEGS:
                p = (t + ph[leg]) % 1.0
                b = self.base_foot(leg, narrow)
                if p < duty:
                    y, zz, pit = -S / 2 + S * p / duty, 0.0, 0.0
                else:
                    q = (p - duty) / (1 - duty)
                    y = S / 2 - S * float(smooth(q, 0, 1))
                    zz = lift * math.sin(math.pi * q)
                    pit = 0.35 * math.sin(math.pi * q)
                yawf = -amp * c if leg.startswith('Hind') else amp * 0.8 * c
                feet[leg] = (b + Vector((0, y, zz)), E(yaw=yawf * 0.5, pitch=pit * (1 if leg.startswith('Front') else -1)))
            rot = {'Spine': E(yaw=amp * c), 'Chest': E(yaw=amp * 0.8 * c),
                   'Neck': E(yaw=-amp * 0.8 * c * head_keep, pitch=0.03), 'Head': E(yaw=-amp * 0.3 * c * head_keep),
                   'Jaw': self.jaw(0.55)}
            for k in range(5):
                rot[f'Tail{k + 1}'] = E(yaw=tail_amp * (0.6 + 0.25 * k) * math.cos(2 * math.pi * (t + 0.5) - 0.9 - 0.75 * (k + 1)),
                                        pitch=-droop[k])
            frames.append(self.pose(z=raise_ + bob * math.cos(4 * math.pi * t), hyaw=-amp * c, hroll=0.025 * c2, rot=rot, feet=feet))
        self.stats[name] = {'stride_len': round(S, 3), 'speed': speed}
        return self.rig.key(name, frames)

    def idle(self):
        n = 4 * FPS
        frames = []
        for f in range(n + 1):
            t = f / n
            br = math.sin(2 * math.pi * t)
            rot = {'Spine': E(pitch=0.006 * br), 'Chest': E(pitch=-0.01 * br), 'Neck': E(yaw=0.035 * math.sin(2 * math.pi * t + 1), pitch=-0.03),
                   'Head': E(pitch=0.01 * br), 'Jaw': self.jaw(-0.03 * (1 + math.sin(2 * math.pi * 2 * t)))}
            for k in range(5):
                rot[f'Tail{k + 1}'] = E(yaw=0.02 * (k + 1) * math.sin(2 * math.pi * t - 0.5 * k), pitch=-self.idle_droop[k])
            feet = {leg: (self.rig.W0[leg].copy(), E()) for leg in LEGS}
            frames.append(self.pose(z=self.lie + 0.006 * br, rot=rot, feet=feet))
        return self.rig.key('idle', frames)

    def stance(self, extra=None):
        return {leg: (self.base_foot(leg, self.walk_narrow), E()) for leg in LEGS}

    def attack(self):
        n = round(1.2 * FPS)
        frames, zs, closes, ffz = [], [], [], []
        r = self.walk_raise
        for f in range(n + 1):
            u = f / n
            z = r + knots(u, [(0, 0), (0.4, -0.11), (0.62, 0.06), (0.8, 0.0), (1, 0)])
            hp = knots(u, [(0, 0), (0.4, 0.07), (0.62, -0.12), (0.8, 0.05), (1, 0)])
            coil = knots(u, [(0, 0), (0.4, 1), (0.66, -0.8), (0.85, 0.2), (1, 0)])
            neck = knots(u, [(0, 0), (0.4, -0.06), (0.66, -0.26), (0.8, 0.14), (1, 0)])
            shake = 0.22 * math.sin(2 * math.pi * 2.5 * max(u - 0.8, 0) / 0.2) * (u > 0.8) * (1 - u) / 0.2
            close = knots(u, [(0, 0.55), (0.3, 0.1), (0.4, -0.35), (0.74, -0.5), (0.8, 0.8), (0.9, 0.8), (1, 0.55)])
            rot = {'Spine': E(yaw=-0.12 * coil, pitch=-0.3 * hp), 'Chest': E(yaw=-0.08 * coil, pitch=-0.3 * hp),
                   'Neck': E(pitch=neck, yaw=shake), 'Head': E(pitch=0.4 * neck), 'Jaw': self.jaw(close)}
            for k in range(5):
                rot[f'Tail{k + 1}'] = E(yaw=0.16 * coil * (0.6 + 0.3 * k), pitch=-self.walk_droop[k])
            feet = {}
            for leg in LEGS:
                b = self.base_foot(leg, self.walk_narrow)
                if leg.startswith('Hind'):
                    y = knots(u, [(0, 0), (0.45, 0), (0.66, 0.17), (0.8, 0.17), (1, 0)])
                    zz = knots(u, [(0, 0), (0.55, 0), (0.7, 0.05), (0.8, 0.0), (0.9, 0.06), (1, 0)])
                else:
                    y = knots(u, [(0, 0), (0.45, 0), (0.62, -0.08), (0.8, -0.18), (1, 0)])
                    zz = knots(u, [(0, 0), (0.45, 0), (0.62, 0.11), (0.8, 0.0), (0.9, 0.05), (1, 0)])
                feet[leg] = (b + Vector((0, y, zz)), E())
            frames.append(self.pose(z=z, hpitch=hp, hyaw=0.1 * coil, rot=rot, feet=feet))
            zs.append(z)
            closes.append(close)
            ffz.append(feet['FrontL'][0].z - self.base_foot('FrontL', self.walk_narrow).z)
        act = self.rig.key('attack', frames)
        # measured, not assumed: crouch = lowest body before the lunge, land = first front-foot touchdown after it
        crouch = int(np.argmin(zs[:round(0.6 * n)]))
        peak_f = crouch + int(np.argmax(ffz[crouch:]))
        land = next(f for f in range(peak_f, n + 1) if ffz[f] < 1e-3)
        bite = crouch + int(np.argmax(closes[crouch:]))
        self.stats['attack'] = {'crouch': round(crouch / n, 3), 'land': round(land / n, 3), 'bite': round(bite / n, 3)}
        return act

    def hit(self):
        n = round(0.5 * FPS)
        frames = []
        for f in range(n + 1):
            u = f / n
            i = knots(u, [(0, 0), (0.22, 1), (1, 0)])
            j = knots(u, [(0, 0), (0.35, 1), (1, 0)])
            rot = {'Spine': E(yaw=-0.08 * i), 'Chest': E(yaw=-0.06 * i, pitch=-0.05 * i), 'Neck': E(pitch=-0.24 * i, yaw=0.12 * i),
                   'Head': E(pitch=-0.1 * i, yaw=0.1 * i), 'Jaw': self.jaw(0.55 - 0.9 * i)}
            for k in range(5):
                rot[f'Tail{k + 1}'] = E(yaw=0.12 * j * (1 + 0.4 * k) * math.cos(0.8 * k), pitch=-self.walk_droop[k])
            frames.append(self.pose(z=self.walk_raise - 0.035 * i, hyaw=0.08 * i, hroll=0.1 * i, rot=rot, feet=self.stance()))
        return self.rig.key('hit', frames)

    def death(self):
        n = round(1.7 * FPS)
        J = self.J
        a_half = 0.5 * (self.lat['HindL'] + self.sh['HindL']) * 0.55
        b_half = 0.5 * (J['back'] - J['belly'])
        zc0 = 0.5 * (J['back'] + J['belly'])
        piv = Vector((0, 0.5 * (J['ysh'] + J['yhip']), zc0))
        frames = []
        for f in range(n + 1):
            u = f / n
            th = math.pi * float(smooth(u, 0.18, 0.72))
            g = float(smooth(u, 0.1, 0.4))
            sup = math.sqrt((b_half * math.cos(th)) ** 2 + (a_half * math.sin(th)) ** 2) + 0.01
            zcen = (1 - g) * (zc0 + self.walk_raise) + g * sup
            off = Vector((0.3 * float(smooth(u, 0.2, 0.75)), 0, zcen - zc0 + 0.04 * math.sin(math.pi * min(u / 0.2, 1))))
            body = E(roll=th, yaw=0.12 * g)
            thr = knots(u, [(0, 0), (0.12, 1), (0.3, 0.4), (1, 0)])
            limp = float(smooth(u, 0.25, 0.9))
            rot = {'Spine': E(yaw=0.1 * thr), 'Chest': E(yaw=-0.1 * thr), 'Neck': E(pitch=-0.35 * thr - 0.2 * limp, yaw=0.15 * limp),
                   'Head': E(pitch=-0.12 * limp), 'Jaw': self.jaw(0.55 - 1.0 * thr - 0.2 * limp)}
            for k in range(5):
                rot[f'Tail{k + 1}'] = E(yaw=0.25 * thr * math.cos(k) + 0.08 * limp, pitch=-self.walk_droop[k] * (1 - limp) + 0.07 * limp)
            # legs: from the walk stance to limp, folded toward the belly, carried with the body as it rolls
            pose = self.pose(rot=rot, off=off, piv=piv, feet={})
            pose['root'] = (off, body, piv)
            feet = {}
            M = Matrix.Translation(off) @ Rig.about(Matrix.Identity(4), piv, body)
            for leg in LEGS:
                st = self.base_foot(leg, self.walk_narrow) - Vector((0, 0, self.walk_raise))
                s = self.side[leg]
                fold = self.rig.W0[leg] + Vector((-s * 0.12, 0.05 if leg.startswith('Front') else -0.05, 0.16))
                rel = st.lerp(fold, limp)
                w = M @ rel
                feet[leg] = (w, body)
            pose['feet'] = feet
            frames.append(pose)
        return self.rig.key('death', frames)


def make_clips(rig, J):
    C = Clips(rig, J)
    C.walk_narrow = 0.8
    C.idle_droop = [0.08, 0.07, 0.05, 0.03, 0.0]
    C.walk_droop = [0.06, 0.06, 0.05, 0.04, 0.02]
    # high walk: belly 0.14 m off the ground (the reach line printed below must stay under 1.0)
    C.walk_raise = 0.2 - J['belly']
    C.idle()
    C.gait('walk', T=0.56, duty=0.55, speed=1.68, lift=0.07, raise_=C.walk_raise, narrow=C.walk_narrow, amp=0.11,
           tail_amp=0.13, head_keep=0.8, droop=C.walk_droop, bob=0.008)
    C.gait('run', T=0.4, duty=0.4, speed=3.5, lift=0.1, raise_=C.walk_raise + 0.03, narrow=C.walk_narrow, amp=0.16,
           tail_amp=0.2, head_keep=0.9, droop=C.walk_droop, bob=0.014)
    C.attack()
    C.hit()
    C.death()
    return C


# ---------------------------------------------------------------- main

def build():
    ob = load()
    me = ob.data
    global U
    P = reshape(vget(me))
    ysh0 = np.median(P[(P[:, 0] > 0.4) & (P[:, 1] < 0)][:, 1])
    yhip0 = np.median(P[(P[:, 0] > 0.4) & (P[:, 1] > 0) & (P[:, 1] < 0.7)][:, 1])
    U = s = LENGTH / np.ptp(P[:, 1])
    P = (P - np.array([0.0, ysh0, 0.0])) * s  # shoulders at the origin
    P[:, 2] -= P[:, 2].min()
    vset(me, P)
    print(f'scale {s:.3f}; bounds {np.round(P.min(0), 3)} .. {np.round(P.max(0), 3)}')
    if len(me.vertices) != 9719:
        raise RuntimeError(f'{len(me.vertices)} welded verts; the forge was tuned on 9719 (one closed surface)')
    nrm = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get('normal', nrm)
    J = landmarks(P, nrm.reshape(-1, 3), 0.0, (yhip0 - ysh0) * s)
    print('landmarks', {k: round(float(v), 3) for k, v in J.items() if np.isscalar(v)}, 'gap', np.round(J['gap'], 3),
          'legs', {k: [np.round(x, 2).tolist() for x in v] for k, v in J['legs'].items()})
    paint(ob, P, J)
    tint_material(ob)
    arm = build_armature(bones_of(J))
    skin(ob, arm, P, J)
    rig = Rig(arm)
    C = make_clips(rig, J)
    return ob, arm, C, J


def measure(arm, ob, C):
    out = lib.in_place(arm, ['Hips'])
    h = lib.height(arm, ob, 'idle')
    st = {'walk': C.stats['walk']['speed'], 'run': C.stats['run']['speed']}
    at = C.stats['attack']
    attack = {'crouch': at['crouch'], 'land': at['land'], 'travel': out['attack']['travel'], 'peak': out['attack']['peak']}
    print('MEASURE', json.dumps({'in_place': out, 'height': h, 'stride': st, 'attack': at}))
    return h, st, attack


def detail_sheet(out_png, arm, ob, attack, w=640, h=480):
    """Close review panels lib.contact_sheet cannot frame: the jaw and teeth through the bite, and the legs from the front."""
    cam, lab = lib._studio(w, h)
    panels = [('jaw rest (idle)', 'idle', 0.0, 'head', (1.1, -1.3, 0.5)), ('jaw widest (attack)', 'attack', 0.74, 'head', (1.1, -1.3, 0.5)),
              ('bite (attack land)', 'attack', attack['land'], 'head', (1.1, -1.3, 0.5)), ('hit peak', 'hit', 0.22, 'head', (-1.2, -1.2, 0.6)),
              ('walk front-low', 'walk', 0.0, 'body', (0.0, -3.4, 0.5)), ('run front-low', 'run', 0.5, 'body', (0.0, -3.4, 0.5))]
    files = []
    tmp = os.path.join(os.path.dirname(out_png), '_detail_tmp')
    os.makedirs(tmp, exist_ok=True)
    for name, clip, frac, at, offs in panels:
        lib.pose_at(arm, clip, frac)
        bpy.context.view_layer.update()
        tgt = arm.matrix_world @ (arm.pose.bones['Head'].head if at == 'head' else arm.pose.bones['Chest'].head)
        if at == 'head':
            tgt = tgt + (arm.matrix_world @ arm.pose.bones['Head'].tail - tgt) * 0.5
        cam.location = tgt + Vector(offs)
        cam.rotation_euler = (tgt - cam.location).to_track_quat('-Z', 'Y').to_euler()
        lab.data.body = f'{name}  ({clip} {frac:.2f})'
        f = os.path.join(tmp, f'{len(files)}.png')
        bpy.context.scene.render.filepath = f
        bpy.ops.render.render(write_still=True)
        files.append(f)
    sheet = np.zeros((2 * h, 3 * w, 4), np.float32)
    for i, f in enumerate(files):
        img = bpy.data.images.load(f)
        px = np.empty(w * h * 4, np.float32)
        img.pixels.foreach_get(px)
        r, c = divmod(i, 3)
        sheet[(1 - r) * h:(2 - r) * h, c * w:(c + 1) * w] = px.reshape(h, w, 4)
    img = bpy.data.images.new('_detail', 3 * w, 2 * h, alpha=False)
    img.pixels.foreach_set(sheet.ravel())
    img.filepath_raw = out_png
    img.file_format = 'PNG'
    img.save()


def main():
    a = argv()
    if a['trim']:
        trim(a['trim'], a['only'] == ID)
        return
    bpy.context.scene.render.fps = FPS
    ob, arm, C, J = build()
    h, st, attack = measure(arm, ob, C)
    if a['sheet']:
        part = a['part']
        if part == 'main':
            lib.contact_sheet(a['sheet'], arm, ob, attack_land=attack['land'])
        elif part in ('8m', '20m'):
            d = float(part[:-1])
            lib.contact_sheet(a['sheet'], arm, ob, dist=d, panels=[('3/4 idle', 'idle', 0.0, 35), ('walk', 'walk', 0.25, 70),
                                                                   ('attack at land', 'attack', attack['land'], 50)])
        elif part in ('gait', 'run'):
            clip = 'walk' if part == 'gait' else 'run'
            lib.contact_sheet(a['sheet'], arm, ob, panels=[(f'{clip} {k}/6', clip, k / 6, 90) for k in range(6)])
        elif part == 'clips':
            lib.contact_sheet(a['sheet'], arm, ob, panels=[('attack crouch', 'attack', attack['crouch'], 60), ('attack mid', 'attack', 0.62, 60),
                                                           ('hit peak', 'hit', 0.22, 40), ('death mid', 'death', 0.45, 35),
                                                           ('idle front', 'idle', 0.0, 0), ('walk top-ish', 'walk', 0.5, 150)])
        elif part == 'detail':
            detail_sheet(a['sheet'], arm, ob, attack)
        else:
            raise SystemExit(f'unknown --part {part}')
        print('SHEET', a['sheet'])
        return
    over = a['only'] == ID
    tris = lib.export_lods(ID, arm, ob, overwrite=over)
    for p in (f'{lib.PUBLIC}/{ID}.glb', f'{lib.PUBLIC}/{ID}-lod.glb'):
        g = open(p, 'rb').read()
        jl = int.from_bytes(g[12:16], 'little')
        js = json.loads(g[20:20 + jl])
        if any('COLOR_0' not in pr['attributes'] for m in js['meshes'] for pr in m['primitives']):
            raise RuntimeError(f'{p}: no COLOR_0; the olive-to-belly tint did not export')
    path = lib.write_meta(ID, height=h, stride=st, attack=attack,
                          bones={'root': 'Hips', 'head': 'Head', 'neck': 'Neck', 'spine': ['Spine', 'Chest'], 'jaw': 'Jaw'},
                          tris=tris, source=SOURCE_NOTE, overwrite=over)
    print('EXPORT', tris, path)


main()
