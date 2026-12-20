"""Hog forge (Feral hog; the Old Tusker reuses the same file at scale 1.15, tint 0.78). SPEC 4 + SPEC-AMEND 2, 22, 27.

Headless Blender only, one process per step (sheets run in parallel):
  blender -b --factory-startup --python tools/forge/hog.py -- --trim <ashback.glb>      # once: writes assets/creature-source/hog-source.glb
  blender -b --factory-startup --python tools/forge/hog.py -- --only hog                 # forge: public/creatures/hog.glb, hog-lod.glb, hog.meta.json
  blender -b --factory-startup --python tools/forge/hog.py -- --sheet <round> --view main|8m|20m|tusker --out <dir>
Without --only hog the forge refuses to overwrite (lib guards). No catch-all except: any failure stops the run.
"""
import argparse
import math
import os
import re
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lib  # noqa: E402

ID = 'hog'
SRC = f'{lib.SOURCE}/hog-source.glb'
CLIPS = {'idle': 'idle', 'walk': 'walk', 'run': 'run', 'death': 'death'}  # sniff dropped
TOES = ('frontToe.L', 'frontToe.R', 'rearToe.L', 'rearToe.R')
# Overlay bones: the skull and snout are weighted to neck2 (its child `head` holds 570 of 50k weight), the lower jaw to jaw_01.
BONES = {'root': 'root', 'head': 'neck2', 'neck': 'neck1', 'spine': ['spine_05', 'spine_06', 'spine2', 'chest'], 'jaw': 'jaw_01'}
SOURCE_NOTE = 'Z ashback = Grab3D wild boar (CC0 1.0), decimated, darkened to an Antillean feral hog'
TUSKER = (1.15, 0.78)  # bestiary.ts Old Tusker scale, tint


def args():
    p = argparse.ArgumentParser(prog='hog.py')
    p.add_argument('--trim', help='ashback.glb to trim into assets/creature-source/hog-source.glb')
    p.add_argument('--only', choices=[ID], help='allow overwriting the shipped hog files')
    p.add_argument('--sheet', type=int, help='review round number')
    p.add_argument('--view', choices=['main', '8m', '20m', 'tusker'], default='main')
    p.add_argument('--out', help='sheet folder')
    p.add_argument('--glb', default=f'{lib.PUBLIC}/{ID}.glb', help='model the sheet renders')
    return p.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [])


def base_image(mesh):
    imgs = {n.image for s in mesh.material_slots for n in s.material.node_tree.nodes
            if n.type == 'TEX_IMAGE' and n.image and lib._role(n) == 'base'}
    if len(imgs) != 1:
        raise RuntimeError(f'want one base colour image, got {[i.name for i in imgs]}')
    return imgs.pop()


def pixels(img):
    px = np.empty(img.size[0] * img.size[1] * 4, dtype=np.float32)
    img.pixels.foreach_get(px)
    return px.reshape(-1, 4)


def put(img, px):
    img.pixels.foreach_set(px.ravel())
    img.update()


LUM = np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
TUSK_BOX = ((0.05, 0.095), (-0.70, -0.62), (0.43, 0.52))  # |x|, y, z in metres (rest pose, Blender world, snout at -Y)


def tusk_texels(mesh, img):
    """UV pixel centres of the source's own (small) tusk faces: inside TUSK_BOX and ivory-bright in the base texture."""
    W, H = img.size
    lum = (pixels(img)[:, :3] @ LUM).reshape(H, W)
    M, uv, out = mesh.matrix_world, mesh.data.uv_layers.active.data, []
    for f in mesh.data.polygons:
        c = M @ f.center
        if not (TUSK_BOX[0][0] < abs(c.x) < TUSK_BOX[0][1] and TUSK_BOX[1][0] < c.y < TUSK_BOX[1][1] and TUSK_BOX[2][0] < c.z < TUSK_BOX[2][1]):
            continue
        u = sum(uv[i].uv[0] for i in f.loop_indices) / f.loop_total
        v = sum(uv[i].uv[1] for i in f.loop_indices) / f.loop_total
        x, y = min(W - 1, int(u * W)), min(H - 1, int(v * H))
        if lum[y, x] > 0.55:
            out.append((x, y))
    if len(out) < 6:
        raise RuntimeError(f'found {len(out)} tusk texels; the source tusks moved or the box is wrong')
    return out


def darken(img, keep, k=0.5, desat=0.5, knee=0.24, slope=0.22, r=3):
    """Eurasian-brown boar -> dark Antillean feral hog (Iberian black-pig stock): desaturate, compress the pale
    bristle tips above `knee` and darken by `k`; texels within `r` px of a tusk texel in `keep` stay as they are."""
    W, H = img.size
    px = pixels(img)
    rgb = px[:, :3]
    lum = rgb @ LUM
    f = np.where(lum > knee, (knee + (lum - knee) * slope) / np.maximum(lum, 1e-4), 1.0)[:, None]
    dark = (rgb * (1 - desat) + lum[:, None] * desat) * f * k
    mask = np.zeros((H, W), bool)
    for x, y in keep:
        mask[max(0, y - r):y + r + 1, max(0, x - r):x + r + 1] = True
    m = mask.ravel()
    px[~m, :3] = dark[~m]
    put(img, px)
    return round(float(lum.mean()), 3), round(float((px[:, :3] @ LUM).mean()), 3), int(m.sum())


IVORY = (0.93, 0.89, 0.78)


def ivory_patch(img, keep, r=4):
    """Pick the tusk texel whose (2r+1)^2 window is brightest (so the patch stays on the tusk island) and fill that
    window with ivory; the new tusks map there. Returns its UV centre."""
    W, H = img.size
    px = pixels(img).reshape(H, W, 4)
    lum = px[..., :3] @ LUM
    win = lambda x, y: (slice(max(0, y - r), y + r + 1), slice(max(0, x - r), x + r + 1))
    at = max(keep, key=lambda p: lum[win(*p)].mean())
    print('IVORY at', at, 'window lum', round(float(lum[win(*at)].mean()), 3))
    return patch(img, at, IVORY, r)


def part(mesh, name):
    """An empty mesh object in `mesh`'s space with its material and UV layer name, for geometry joined in later."""
    me = bpy.data.meshes.new(name)
    me.uv_layers.new(name=mesh.data.uv_layers.active.name)
    me.materials.append(mesh.material_slots[0].material)
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    o.parent = mesh.parent
    o.matrix_world = mesh.matrix_world.copy()
    return o


def add_tusks(mesh, uv0, length=0.105, r0=0.014, sides=6, rings=6):
    """Lower canines of an old feral boar: a curved cone per side from the lip corner, up and out, weighted to the
    lower jaw (jaw_01), all UVs on the ivory patch. The source tusks are 4 cm and vanish past 4 m; these read at 8 m.
    Returns the tusk part (joined after decimation, so LOD1 keeps them)."""
    obj = part(mesh, 'hog_tusks')
    gi = obj.vertex_groups.new(name='jaw_01').index
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    uvl = bm.loops.layers.uv.active
    dl = bm.verts.layers.deform.verify()
    Mi = obj.matrix_world.inverted()
    for s in (-1, 1):
        B, C, T = Vector((s * 0.072, -0.641, 0.462)), Vector((s * 0.097, -0.652, 0.512)), Vector((s * 0.101, -0.626, 0.462 + length * 0.95))
        ringsv = []
        for i in range(rings + 1):
            t = i / rings
            p = (1 - t) ** 2 * B + 2 * (1 - t) * t * C + t * t * T
            d = (2 * (1 - t) * (C - B) + 2 * t * (T - C)).normalized()
            a = d.cross(Vector((1, 0, 0))).normalized()
            b = d.cross(a)
            rad = r0 * (1 - t) + 0.0015 * t
            ringsv.append([bm.verts.new(Mi @ (p + rad * (math.cos(2 * math.pi * j / sides) * a + math.sin(2 * math.pi * j / sides) * b))) for j in range(sides)])
        tip = bm.verts.new(Mi @ (T + (T - C).normalized() * 0.006))
        faces = []
        for i in range(rings):
            for j in range(sides):
                q = [ringsv[i][j], ringsv[i][(j + 1) % sides], ringsv[i + 1][(j + 1) % sides], ringsv[i + 1][j]]
                faces.append(bm.faces.new(q if s > 0 else q[::-1]))
        for j in range(sides):
            q = [ringsv[rings][j], ringsv[rings][(j + 1) % sides], tip]
            faces.append(bm.faces.new(q if s > 0 else q[::-1]))
        for f in faces:
            f.smooth = True
            for k, lp in enumerate(f.loops):
                lp[uvl].uv = (uv0[0] + 0.0004 * (k % 2), uv0[1] + 0.0004 * (k // 2 % 2))
        for v in [*sum(ringsv, []), tip]:
            v[dl][gi] = 1.0
    bm.normal_update()
    bm.to_mesh(obj.data)
    bm.free()
    return obj


def lift(arm, dz=0.02):
    """Raise the root `dz` metres in every clip: the source hooves sit 2-4 cm under the ground plane."""
    s = arm.matrix_world.to_3x3()
    mi = (s @ arm.data.bones['root'].matrix_local.to_3x3()).inverted()
    d = mi @ Vector((0, 0, dz))
    for act in bpy.data.actions:
        cur = lib._loc_curves(act, 'root')
        for i in range(3):
            if abs(d[i]) < 1e-9:
                continue
            if i not in cur:
                raise KeyError(f'{act.name}: no root location[{i}] curve to lift')
            for kp in cur[i].keyframe_points:
                kp.co.y += d[i]
                kp.handle_left.y += d[i]
                kp.handle_right.y += d[i]
            cur[i].update()


def islands(bm):
    seen, out = set(), []
    for v in bm.verts:
        if v in seen:
            continue
        comp, stack = [], [v]
        seen.add(v)
        while stack:
            a = stack.pop()
            comp.append(a)
            for e in a.link_edges:
                for w in e.verts:
                    if w not in seen:
                        seen.add(w)
                        stack.append(w)
        out.append(comp)
    return out


def patch(img, at, colour, r=4):
    """Fill the (2r+1)^2 texel window at pixel `at` with `colour`; returns its UV centre."""
    W, H = img.size
    x, y = at
    px = pixels(img).reshape(H, W, 4)
    px[max(0, y - r):y + r + 1, max(0, x - r):x + r + 1, :3] = colour
    put(img, px.reshape(-1, 4))
    return (x + 0.5) / W, (y + 0.5) / H


def darkest_window(img, r=4):
    """Pixel centre of the darkest (2r+1)^2 window (box mean of luminance), and the coat's median colour."""
    W, H = img.size
    px = pixels(img).reshape(H, W, 4)
    lum = px[..., :3] @ LUM
    k = 2 * r + 1
    c = np.pad(lum, ((1, 0), (1, 0))).cumsum(0).cumsum(1)
    box = (c[k:, k:] - c[:-k, k:] - c[k:, :-k] + c[:-k, :-k]) / (k * k)
    y, x = np.unravel_index(int(box.argmin()), box.shape)
    return (int(x) + r, int(y) + r), np.median(px[..., :3].reshape(-1, 3), axis=0)


def build_hull(mesh, arm, uv0, voxel=0.022, inset=0.012, target=1400):
    """The Grab3D boar is a soup of 30k fur shards (10k loose parts, 50k of 70k edges open), so the ground shows
    through it, and through big gaps once decimated. Under the coat goes a closed dark hide: a voxel remesh of the
    shards, outer shell only, pulled `inset` m inward, decimated to `target` tris, weights copied from the shards
    (nearest face), every UV on one dark coat texel. Returns the hull part."""
    arm.data.pose_position = 'REST'
    bpy.context.view_layer.update()
    h = part(mesh, 'hog_hull')
    h.data = bpy.data.meshes.new_from_object(mesh.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    rm = h.modifiers.new('forge_remesh', 'REMESH')
    rm.mode, rm.voxel_size, rm.adaptivity = 'VOXEL', voxel, 0.0
    with bpy.context.temp_override(object=h, active_object=h, selected_objects=[h]):
        bpy.ops.object.modifier_apply(modifier=rm.name)
    bm = bmesh.new()
    bm.from_mesh(h.data)
    shells = sorted(islands(bm), key=len)
    print('HULL shells', [len(p) for p in shells[-4:]], 'of', len(shells))
    bmesh.ops.delete(bm, geom=[v for p in shells[:-1] for v in p], context='VERTS')
    bm.normal_update()
    for v in bm.verts:
        v.co -= v.normal * inset
    for f in bm.faces:
        f.smooth = True
    bm.to_mesh(h.data)
    bm.free()
    h.data.materials.clear()
    h.data.materials.append(mesh.material_slots[0].material)
    print('HULL tris', lib.tris(h), '->', lib.decimate(h, target))
    dt = h.modifiers.new('forge_weights', 'DATA_TRANSFER')
    dt.object = mesh
    dt.use_vert_data = True
    dt.data_types_verts = {'VGROUP_WEIGHTS'}
    dt.vert_mapping = 'POLYINTERP_NEAREST'
    dt.layers_vgroup_select_src = 'ALL'
    dt.layers_vgroup_select_dst = 'NAME'
    with bpy.context.temp_override(object=h, active_object=h, selected_objects=[h]):
        bpy.ops.object.datalayout_transfer(modifier=dt.name)
        bpy.ops.object.modifier_apply(modifier=dt.name)
    if len(h.vertex_groups) < 30:
        raise RuntimeError(f'hull got {len(h.vertex_groups)} vertex groups from the shards')
    uv = h.data.uv_layers[0] if h.data.uv_layers else h.data.uv_layers.new()
    uv.name = mesh.data.uv_layers.active.name
    uv.data.foreach_set('uv', np.tile(np.array(uv0, dtype=np.float32), len(uv.data)))
    arm.data.pose_position = 'POSE'
    return h


def join(body, others):
    """Join copies of `others` into `body` (one skinned mesh, one material)."""
    cs = []
    for o in others:
        c = o.copy()
        c.data = o.data.copy()
        bpy.context.scene.collection.objects.link(c)
        cs.append(c)
    objs = [body, *cs]
    with bpy.context.temp_override(active_object=body, object=body, selected_objects=objs, selected_editable_objects=objs):
        bpy.ops.object.join()
    return body


def export_lods(arm, mesh, extras, overwrite, tris_=(19000, 4800),
                caps=({'base': 1024, 'normal': 1024, 'orm': 512}, {'base': 512, 'normal': 512, 'orm': 512})):
    """lib.export_lods, except only the shards are decimated (to the target less the hull and tusks) and the hull and
    tusks are joined after, so LOD1 keeps both. Returns [lod0_tris, lod1_tris]."""
    paths = [f'{lib.PUBLIC}/{ID}.glb', f'{lib.PUBLIC}/{ID}-lod.glb']
    for p in paths:
        lib._guard(p, overwrite)
    extra = sum(lib.tris(o) for o in extras)
    out = []
    for p, t, c in zip(paths, tris_, caps):
        body = mesh.copy()
        body.data = mesh.data.copy()
        bpy.context.scene.collection.objects.link(body)
        lib.decimate(body, t - extra)
        join(body, extras)
        out.append(lib.tris(body))
        lib.cap_textures(body, c)
        lib.export_glb(p, arm, body, overwrite=overwrite)
        bpy.data.objects.remove(body, do_unlink=True)
    lib.pack(*paths)
    return out


def forward(arm):
    h = arm.matrix_world @ arm.pose.bones['head'].head
    t = arm.matrix_world @ arm.pose.bones['hips'].head
    v = Vector((h.x - t.x, h.y - t.y, 0)).normalized()
    return v


def gait(arm, clip, samples=96):
    """Per toe: stance speed (m/s the ground must move for a planted toe not to slide) and phase of its fore-aft swing."""
    act = bpy.data.actions[clip]
    lib.assign(arm, act)
    s, e = act.frame_range
    fps = bpy.context.scene.render.fps
    lib.pose_at(arm, clip, 0.0)
    fw = forward(arm)
    P = {t: [] for t in TOES}
    for k in range(samples):
        f = s + (e - s) * k / samples
        bpy.context.scene.frame_set(int(f), subframe=f - int(f))
        for t in TOES:
            p = arm.matrix_world @ arm.pose.bones[t].tail
            P[t].append((p.dot(fw), p.z))
    dt = (e - s) / fps / samples
    out = {}
    for t, pts in P.items():
        a = np.array(pts)
        x, z = a[:, 0], a[:, 1]
        planted = z < z.min() + 0.015
        v = -(np.roll(x, -1) - x) / dt
        ph = math.degrees(math.atan2(-(x * np.sin(2 * np.pi * np.arange(samples) / samples)).sum(),
                                     (x * np.cos(2 * np.pi * np.arange(samples) / samples)).sum())) % 360
        out[t] = {'stance': round(float(np.median(v[planted[:-1].nonzero()[0]] if planted[:-1].any() else v)), 3),
                  'duty': round(float(planted.mean()), 2), 'phase': round(ph), 'sweep': round(float(np.ptp(x)), 3),
                  'lift': round(float(np.ptp(z)), 3)}
    return out, round((e - s) / fps, 3)


def ground(arm, mesh, clip, n=8):
    """Lowest mesh point over the clip (feet should stay near z = 0: no sinking, no floating)."""
    zs = []
    for k in range(n):
        lib.pose_at(arm, clip, k / n)
        zs.append(lib.bbox([mesh])[0].z)
    return round(min(zs), 3), round(max(zs), 3)


def trim(path):
    if os.path.exists(SRC):
        raise FileExistsError(f'{SRC} exists; the trimmed source is made once')
    lib.reset()
    arm, _ = lib.import_glb(path)
    mesh = lib.skinned_mesh(arm)
    print('BONES', [(b.name, b.parent.name if b.parent else None) for b in arm.data.bones])
    w = {g.index: [g.name, 0] for g in mesh.vertex_groups if re.search('jaw|head|neck', g.name)}
    for v in mesh.data.vertices:
        for ge in v.groups:
            if ge.group in w and ge.weight > 0.5:
                w[ge.group][1] += 1
    print('GROUPS', list(w.values()))
    print('KEPT', lib.keep_clips(arm, CLIPS))
    print('TEX', lib.cap_textures(mesh, {'base': 1024, 'normal': 1024, 'orm': 512}))
    print('TRIS', lib.tris(mesh))
    lib.export_glb(SRC, arm, mesh, image_quality=85)
    lib.pack(SRC)
    print('SOURCE', SRC, os.path.getsize(SRC))


def forge(overwrite):
    lib.reset()
    arm, _ = lib.import_glb(SRC)
    mesh = lib.skinned_mesh(arm)
    names = {b.name for b in arm.data.bones}
    miss = [n for n in [*TOES, BONES['root'], BONES['head'], BONES['neck'], BONES['jaw'], *BONES['spine']] if n not in names]
    if miss:
        raise KeyError(f'bones {miss} not in the source rig')
    print('KEPT', lib.keep_clips(arm, CLIPS))
    print('INPLACE', lib.in_place(arm, ['root', 'hips']))
    img = base_image(mesh)
    keep = tusk_texels(mesh, img)
    print('DARKEN lum before/after, kept px', darken(img, keep))
    tusks = add_tusks(mesh, ivory_patch(img, keep))
    spot, coat = darkest_window(img)
    hull = build_hull(mesh, arm, patch(img, spot, coat * 0.7))
    print('TUSKS', lib.tris(tusks), 'HULL', lib.tris(hull), 'hide colour', (coat * 0.7).round(3), 'at', spot)
    lift(arm)
    stride = {}
    for clip in ('walk', 'run'):
        g, dur = gait(arm, clip)
        st = sorted(v['stance'] for v in g.values())
        stride[clip] = round((st[1] + st[2]) / 2, 3)
        print('GAIT', clip, dur, 's', g)
    print('STRIDE', stride)
    for clip in ('idle', 'walk', 'run', 'death'):
        print('GROUND', clip, ground(arm, mesh, clip))
    h = lib.height(arm, mesh)
    print('HEIGHT', h)
    t = export_lods(arm, mesh, [hull, tusks], overwrite)
    print('TRIS', t)
    print('META', lib.write_meta(ID, height=h, stride=stride, attack=None, bones=BONES, tris=t, source=SOURCE_NOTE, overwrite=overwrite))


def warm_noon(studio):
    """Wrap lib._studio: warm high sun and a pale sky like the game's noon, earth-toned ground."""
    def f(w, h):
        cam, lab = studio(w, h)
        sun = bpy.data.objects['_sheet_sun']
        sun.data.energy = 4.5
        sun.data.color = (1.0, 0.93, 0.8)
        sun.rotation_euler = (math.radians(28), 0, math.radians(35))
        bg = bpy.context.scene.world.node_tree.nodes['Background']
        bg.inputs[0].default_value = (0.62, 0.7, 0.8, 1)
        bg.inputs[1].default_value = 0.9
        bpy.data.materials['_sheet_floor'].node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.24, 0.2, 0.13, 1)
        return cam, lab
    return f


def sheet(rnd, view, out, glb):
    lib.reset()
    arm, _ = lib.import_glb(glb)
    mesh = lib.skinned_mesh(arm)
    lib._studio = warm_noon(lib._studio)
    print('CLIPS', sorted(a.name for a in bpy.data.actions), 'TRIS', lib.tris(mesh))
    panels = [('3/4 idle', 'idle', 0.0, 35), ('side idle', 'idle', 0.0, 90), ('walk mid-stride', 'walk', 0.5, 90),
              ('run mid-stride', 'run', 0.5, 90), ('run quarter', 'run', 0.25, 60), ('death end', 'death', 1.0, 35)]
    dist = None
    if view in ('8m', '20m'):
        dist = float(view[:-1])
        panels = [p for p in panels if p[1] != 'walk' and p[2] != 0.25]
    if view == 'tusker':
        s, tint = TUSKER
        arm.scale = (s, s, s)
        img = base_image(mesh)
        px = pixels(img)
        px[:, :3] *= tint
        put(img, px)
        dist = 8.0
        panels = [('Tusker 3/4 idle 8 m', 'idle', 0.0, 35), ('Tusker side 8 m', 'idle', 0.0, 90), ('Tusker run 8 m', 'run', 0.5, 90)]
    bpy.context.view_layer.update()
    path = f'{out}/hog-r{rnd}' + ('' if view == 'main' else f'-{view}') + '.png'
    print('SHEET', lib.contact_sheet(path, arm, mesh, panels=panels, dist=dist))


if __name__ == '__main__':
    a = args()
    if a.trim:
        trim(a.trim)
    elif a.sheet is not None:
        if not a.out:
            raise SystemExit('--sheet needs --out <folder>')
        sheet(a.sheet, a.view, a.out, a.glb)
    else:
        forge(overwrite=a.only == ID)
