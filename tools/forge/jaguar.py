"""Forge the jaguar (0.18 T1-jaguar): Z sunfang.glb (Grab3D jaguar, CC0) -> public/creatures/jaguar.glb + jaguar-lod.glb
and assets/creature-source/jaguar.meta.json.

Headless Blender only (one process per model):
  B="C:/Program Files/Blender Foundation/Blender 5.3/blender.exe"
  # 1. once: trim Z's file into the repo source (brow horns out, WebP textures, Draco mesh)
  "$B" -b --factory-startup --python tools/forge/jaguar.py -- --trim-from <sunfang.glb> [--only jaguar]
  # 2. build: weld, drop hair strands, Jaw bone, clips (idle walk run attack death), LOD0/LOD1, Meshopt, meta
  "$B" -b --factory-startup --python tools/forge/jaguar.py -- [--only jaguar] [--sheet <out-prefix>]

Rules (SPEC 4, SPEC-AMEND 2/13/22): fail loudly, never overwrite without --only jaguar, every clip but `death` in place,
attack = pounce trimmed to stand..land + <= 0.2 s with crouch/land/travel/peak measured, death = lie-down pose reached
from the idle stance (head laid down, body kept on the mob's spot and heading) and clamped at its end.
"""
import argparse
import json
import math
import os
import shutil
import struct
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lib  # noqa: E402

ID = 'jaguar'
SRC = f'{lib.SOURCE}/jaguar-source.glb'
CREDIT = 'Z sunfang (Grab3D jaguar, CC0 1.0), brow horns and hair strands removed, Jaw bone added'
TOES = ('frontToe.L', 'frontToe.R', 'rearToe.L', 'rearToe.R')
NECK = ('neck_01', 'neck1', 'neck_03', 'neck_04', 'neck2')
SPINE = ['spine_02', 'spine2', 'spine_04', 'spine_05', 'spine_06', 'chest']
WELD = 1e-3  # the Grab3D body is stitched patches with sub-mm cracks (median 0.56 mm): closing them lets collapse reach 4.8k
HAIR_ISLAND = 200    # welded islands under this many verts are whisker / ear-tuft strands: invisible at game range, decimate to spikes
# Jaw, rest pose, metres (Blender Z up, the head looks down -Y): hinge under the eye, tail at the chin
HINGE, CHIN = Vector((0.0, -0.845, 0.826)), Vector((0.0, -0.968, 0.776))
ATTACK_RECOVER = 1  # frames kept after touchdown (<= 0.2 s = 4.8 frames at 24 fps); later frames twist the body round


def args():
    p = argparse.ArgumentParser()
    p.add_argument('--only', choices=[ID])
    p.add_argument('--trim-from')
    p.add_argument('--sheet', help='contact-sheet prefix, e.g. .../sheets/jaguar-r1')
    return p.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [])


# ---------- source ----------

def trim_source(z_path, overwrite):
    """Copy Z's sunfang once into the repo as the forge's only input: horns out, textures WebP at the LOD0 caps, Draco mesh."""
    if os.path.exists(SRC) and not overwrite:
        raise FileExistsError(f'{SRC} exists; rerun with --only {ID} to replace it')
    lib.reset()
    arm, _ = lib.import_glb(z_path)
    gone = lib.delete_meshes(r'horn|icosphere')
    if sorted(g.lower().startswith('brow horn') for g in gone).count(True) != 2:
        raise RuntimeError(f'expected the 2 brow horns in {z_path}, removed {gone}')
    mesh = lib.skinned_mesh(arm)
    lib.cap_textures(mesh, {'base': 1024, 'normal': 1024, 'orm': 512})
    bpy.ops.object.select_all(action='DESELECT')
    for o in (arm, mesh):
        o.select_set(True)
    arm.animation_data.action = None
    bpy.ops.export_scene.gltf(
        filepath=SRC, export_format='GLB', use_selection=True, export_yup=True, export_image_format='WEBP', export_image_quality=90,
        export_skins=True, export_animations=True, export_animation_mode='ACTIONS', export_force_sampling=False,
        export_def_bones=False, export_reset_pose_bones=True, export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6, export_draco_position_quantization=14, export_draco_normal_quantization=10,
        export_draco_texcoord_quantization=12, export_draco_generic_quantization=12, export_cameras=False, export_lights=False)
    print(f'TRIM {SRC} {os.path.getsize(SRC)} bytes, removed {gone}')


# ---------- mesh ----------

def clean_mesh(mesh):
    """Weld the UV-split verts (the glTF import leaves 1261 islands), drop hair-strand islands, smooth normals. Returns tris."""
    bm = bmesh.new()
    bm.from_mesh(mesh.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)  # exact UV-seam splits only: strands still read as islands
    bm.verts.ensure_lookup_table()
    seen, drop = set(), []
    for v in bm.verts:
        if v.index in seen:
            continue
        stack, isl = [v], []
        seen.add(v.index)
        while stack:
            u = stack.pop()
            isl.append(u)
            for e in u.link_edges:
                w = e.other_vert(u)
                if w.index not in seen:
                    seen.add(w.index)
                    stack.append(w)
        if len(isl) < HAIR_ISLAND:
            drop += isl
    bmesh.ops.delete(bm, geom=drop, context='VERTS')
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=WELD)
    bm.to_mesh(mesh.data)
    bm.free()
    if mesh.data.has_custom_normals:
        with bpy.context.temp_override(object=mesh, active_object=mesh, selected_objects=[mesh]):
            bpy.ops.mesh.customdata_custom_splitnormals_clear()
    mesh.data.shade_smooth()
    print(f'CLEAN dropped {len(drop)} hair-strand verts, {len(mesh.data.vertices)} verts, {lib.tris(mesh)} tris left')
    return lib.tris(mesh)


def add_jaw(arm, mesh):
    """New deform bone Jaw (parent head) and a lower-jaw vertex group cut from the head/neck weights."""
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = arm
    arm.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    inv = arm.matrix_world.inverted()
    eb = arm.data.edit_bones.new('Jaw')
    eb.head, eb.tail = inv @ HINGE, inv @ CHIN
    eb.align_roll(inv.to_3x3() @ Vector((0, 0, 1)))
    eb.parent = arm.data.edit_bones['head']
    eb.use_deform = True
    bpy.ops.object.mode_set(mode='OBJECT')
    me = mesh.data
    co = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get('co', co)
    M = np.array(mesh.matrix_world)
    co = co.reshape(-1, 3) @ M[:3, :3].T + M[:3, 3]
    x, y, z = np.abs(co[:, 0]), co[:, 1], co[:, 2]
    # mouth line: 0.812 at the lip front, 0.800 at the corner (y -0.88); lowered beside the narrower lower jaw (whisker pads overhang it)
    line = np.interp(y, [-1.0, -0.95, -0.88, -0.84], [0.812, 0.812, 0.800, 0.796]) - 0.4 * np.maximum(0.0, x - 0.045)
    below = np.clip((line - z) / 0.010, 0.0, 1.0)
    front = np.clip((-0.835 - y) / 0.045, 0.0, 1.0)  # fades into the throat behind the hinge
    w = below * front
    vg = mesh.vertex_groups.new(name='Jaw')
    n = 0
    for i in np.nonzero(w > 1e-3)[0]:
        v = me.vertices[int(i)]
        for g in v.groups:
            g.weight *= 1.0 - float(w[i])
        vg.add([int(i)], float(w[i]), 'REPLACE')
        n += 1
    print(f'JAW bone + {n} verts ({int((w > 0.99).sum())} full)')
    return n


# ---------- clips ----------

def toe_heights(arm, f):
    bpy.context.scene.frame_set(int(f), subframe=f - int(f))
    W = arm.matrix_world
    return [(W @ arm.pose.bones[t].head).z for t in TOES]


def trim_pounce(arm):
    """attack = pounce from its standing start to touchdown + ATTACK_RECOVER frames. Returns {crouch, land} as clip fractions:
    crouch = last frame with a hind paw planted before the flight, land = first front-paw contact after it."""
    act = bpy.data.actions['pounce']
    lib.assign(arm, act)
    s, e = (int(v) for v in act.frame_range)
    hz = {f: toe_heights(arm, f) for f in range(s, e + 1)}
    air = next(f for f in range(s, e + 1) if min(hz[f]) > 0.12)
    take = air - 1
    land = next(f for f in range(air, e + 1) if min(hz[f][:2]) < 0.05)
    end = land + ATTACK_RECOVER
    if (end - land) / bpy.context.scene.render.fps > 0.2:
        raise ValueError('recovery after touchdown must stay <= 0.2 s')
    print(f'POUNCE takeoff f{take}, airborne f{air}, land f{land}, keep f{s}..f{end}; toe z at land {[round(v, 3) for v in hz[land]]}')
    lib.trim_clip(act, s, end)
    span = end - s
    return {'crouch': round((take - s) / span, 3), 'land': round((land - s) / span, 3)}


def close_loop(arm, clip):
    """Sunfang's run ends one frame short of its start (f9 != f0, a frame-sized pop at the wrap): key f0's pose one frame
    after the end so the cycle closes. Quaternions take the sign nearest the last key. Returns the wrap gap in metres before."""
    gap = loop_error(arm, clip)
    act = bpy.data.actions[clip]
    s, e = (int(v) for v in act.frame_range)
    curves = lib.fcurves(act)
    quats = {}
    for fc in curves:
        if fc.data_path.endswith('rotation_quaternion'):
            quats.setdefault(fc.data_path, {})[fc.array_index] = fc
    flip = {p: sum(c[i].evaluate(s) * c[i].evaluate(e) for i in range(4)) < 0 for p, c in quats.items() if len(c) == 4}
    for fc in curves:
        v = fc.evaluate(s)
        fc.keyframe_points.insert(e + 1, -v if flip.get(fc.data_path) else v)
        fc.update()
    act.frame_range = (s, e + 1)
    act.use_frame_range = True
    return round(gap, 3)


def snapshot(arm):
    return {pb.name: (pb.location.copy(), pb.rotation_quaternion.copy()) for pb in arm.pose.bones}


def apply(arm, snap):
    for pb in arm.pose.bones:
        if pb.name in snap:
            pb.location, pb.rotation_quaternion = snap[pb.name][0].copy(), snap[pb.name][1].copy()
    bpy.context.view_layer.update()


def wpos(arm, bone, tail=False):
    b = arm.pose.bones[bone]
    return arm.matrix_world @ (b.tail if tail else b.head)


def build_death(arm, mesh, fall=24, hold=30, roll=1.45):
    """death: the idle stance rolls onto its flank over `fall` frames (legs relax into the lie-down legs, the neck lays the
    head on the ground), held to `hold`. Sunfang's lie-down end pose itself is a live cat resting head-up (round 1 sheet),
    so only its legs are kept. The body stays on the idle spot and heading; the clip is clamped at its end by the runtime."""
    lib.pose_at(arm, 'idle', 0.0)
    q0 = snapshot(arm)
    lib.pose_at(arm, 'lie-down', 1.0)
    lie = snapshot(arm)
    arm.animation_data.action = None
    legs = [b for b in q0 if b.startswith(('front', 'rear', 'clavicle'))]
    root = arm.pose.bones['root']

    def centre():
        return (wpos(arm, 'hips') + wpos(arm, 'chest')) / 2

    def floor():
        lo, _ = lib.bbox([mesh])
        root.matrix = Matrix.Translation(Vector((0, 0, -lo.z))) @ root.matrix
        bpy.context.view_layer.update()

    def lay(side):
        apply(arm, {**q0, **{b: lie[b] for b in legs}})
        h = wpos(arm, 'chest') - wpos(arm, 'hips')
        p = centre()
        R = Matrix.Rotation(roll * side, 4, Vector((h.x, h.y, 0)).normalized())
        root.matrix = Matrix.Translation(p) @ R @ Matrix.Translation(-p) @ root.matrix
        bpy.context.view_layer.update()
        floor()
        return centre().z

    side = min((1, -1), key=lay)  # the flank that rests lowest (legs out to the side, not propping the body up)
    lay(side)
    base = snapshot(arm)
    d = wpos(arm, 'head', True) - wpos(arm, 'neck_01')
    best = None
    for sign in (1, -1):  # lay the head down: bend neck_01 and neck_04 about the horizontal axis across the neck
        k = d.cross(Vector((0, 0, 1))).normalized() * sign
        for a in np.linspace(0.0, 1.2, 13):
            apply(arm, base)
            for nb in ('neck_01', 'neck_04'):
                pb, p = arm.pose.bones[nb], wpos(arm, nb)
                pb.matrix = Matrix.Translation(p) @ Matrix.Rotation(a / 2, 4, k) @ Matrix.Translation(-p) @ pb.matrix
                bpy.context.view_layer.update()
            hz = min(wpos(arm, 'head').z, wpos(arm, 'head', True).z)
            if (wpos(arm, 'head') - wpos(arm, 'chest')).length < 0.3 or hz < 0.03:
                continue  # never tucked into the chest or through the floor
            score = abs(hz - 0.09) + 0.03 * a
            if best is None or score < best[0]:
                best = (score, sign, a, hz, snapshot(arm))
    apply(arm, best[4])
    floor()
    q1 = snapshot(arm)
    print(f'DEATH roll side {side}, neck bend sign {best[1]} {best[2]:.2f} rad, head z {best[3]:.3f}, centre z {centre().z:.3f}')
    frames = sorted({*range(0, fall + 1, 3), fall, hold})
    poses = []
    for f in frames:  # all poses first, with no action bound, so nothing re-evaluates under the edits
        t = min(1.0, f / fall)
        s = t * t * (3 - 2 * t)
        apply(arm, {b: (q0[b][0].lerp(q1[b][0], s), q0[b][1].slerp(q1[b][1], s)) for b in q0})
        lo, _ = lib.bbox([mesh])
        if lo.z < 0.0:  # no frame sinks through the floor on the way down
            root.matrix = Matrix.Translation(Vector((0, 0, -lo.z))) @ root.matrix
            bpy.context.view_layer.update()
        poses.append(snapshot(arm))
    act = bpy.data.actions.new('death')
    act.use_fake_user = True
    lib.assign(arm, act)
    for f, snap in zip(frames, poses):
        for pb in arm.pose.bones:
            pb.location, pb.rotation_quaternion = snap[pb.name]
            pb.keyframe_insert('location', frame=f)
            pb.keyframe_insert('rotation_quaternion', frame=f)
    act.frame_range = (0, hold)
    act.use_frame_range = True
    arm.animation_data.action = None
    bpy.data.actions.remove(bpy.data.actions['lie-down'])


def planted_speed(arm, clip, samples=96):
    """Metres per second at clip speed 1: how fast a planted paw slides back under the in-place body (median over the 4 paws).
    Matching this ground speed is what keeps the feet from sliding."""
    act = bpy.data.actions[clip]
    lib.assign(arm, act)
    s, e = act.frame_range
    dt = (e - s) / samples / bpy.context.scene.render.fps
    P = []
    for k in range(samples + 1):
        f = s + (e - s) * k / samples
        bpy.context.scene.frame_set(int(f), subframe=f - int(f))
        P.append([tuple(arm.matrix_world @ arm.pose.bones[t].head) for t in TOES])
    P = np.array(P)  # samples x 4 x 3
    per = []
    for j in range(4):
        z = P[:, j, 2]
        planted = z < z.min() + 0.02
        per.append(float(np.median(np.abs(np.gradient(P[:, j, 1], dt)[planted]))))
    print(f'PLANTED {clip} per paw {[round(v, 2) for v in per]} m/s ({TOES})')
    return round(float(np.median(per)), 3)  # the median paw: least total slide over the four


def loop_error(arm, clip):
    act = bpy.data.actions[clip]
    lib.assign(arm, act)
    s, e = act.frame_range
    out = []
    for f in (s, e):
        bpy.context.scene.frame_set(int(f))
        out.append(np.array([tuple(arm.matrix_world @ pb.head) for pb in arm.pose.bones]))
    return float(np.abs(out[0] - out[1]).max())


# ---------- sheets ----------

def jaw_closeup(out_png, arm, mesh, angles=(0.0, -0.25, -0.45)):
    """Head close-ups at idle frame 0, side and 3/4 front, with the Jaw rotated about its local X by each angle."""
    sc = bpy.context.scene
    cam = bpy.data.objects.new('_jaw_cam', bpy.data.cameras.new('_jaw_cam'))
    sc.collection.objects.link(cam)
    sc.camera = cam
    cam.data.lens = 50
    jaw = arm.pose.bones['Jaw']
    lib.pose_at(arm, 'idle', 0.0)
    hd = wpos(arm, 'Jaw')
    fwd = wpos(arm, 'Jaw', True) - hd
    fwd = Vector((fwd.x, fwd.y, 0)).normalized()
    side = fwd.cross(Vector((0, 0, 1))).normalized()
    files = []
    for view, off in (('side', side * 0.7), ('front', fwd * 0.5 + side * 0.4)):
        for a in angles:
            lib.pose_at(arm, 'idle', 0.0)
            arm.animation_data.action = None  # the exporter keyed Jaw in every clip
            jaw.rotation_quaternion = Matrix.Rotation(a, 4, 'X').to_quaternion()
            bpy.context.view_layer.update()
            cam.location = hd + fwd * 0.06 + off + Vector((0, 0, 0.05))
            cam.rotation_euler = (hd + fwd * 0.06 - cam.location).to_track_quat('-Z', 'Y').to_euler()
            f = f'{out_png[:-4]}-{view}{a:+.2f}.png'
            sc.render.filepath = f
            bpy.ops.render.render(write_still=True)
            files.append(f)
    jaw.rotation_quaternion = (1, 0, 0, 0)
    bpy.data.objects.remove(cam, do_unlink=True)
    return files


def sheets(prefix, lod0, lod1, attack):
    panels = [('3/4 idle', 'idle', 0.0, 35), ('side idle', 'idle', 0.0, 90), ('run mid-stride', 'run', 0.5, 90),
              ('walk 0', 'walk', 0.0, 90), ('walk 1/4', 'walk', 0.25, 90), ('walk 1/2', 'walk', 0.5, 90),
              ('attack at crouch', 'attack', attack['crouch'], 70), ('attack at land', 'attack', attack['land'], 70),
              ('death end', 'death', 1.0, 35)]
    lib.reset()
    arm, _ = lib.import_glb(lod0)
    mesh = lib.skinned_mesh(arm)
    lib.contact_sheet(prefix + '.png', arm, mesh, panels=panels)
    far = [('3/4 idle', 'idle', 0.0, 35), ('run mid-stride', 'run', 0.5, 90), ('attack at land', 'attack', attack['land'], 70)]
    lib.contact_sheet(prefix + '-8m.png', arm, mesh, panels=far, dist=8)
    seq = [(f'death {k / 5:.1f}', 'death', k / 5, 80) for k in range(6)]
    seq += [(f'attack {f:.2f}', 'attack', f, 90) for f in (0.0, 0.4, attack['crouch'], (attack['crouch'] + attack['land']) / 2, attack['land'], 1.0)]
    lib.contact_sheet(prefix + '-seq.png', arm, mesh, panels=seq)
    jaw_closeup(prefix + '-jaw.png', arm, mesh)
    lib.reset()
    arm, _ = lib.import_glb(lod1)
    lib.contact_sheet(prefix + '-20m-lod.png', arm, lib.skinned_mesh(arm), panels=far, dist=20)


# ---------- build ----------

def glb_tris(path):
    """Triangles in a GLB from its JSON chunk (index accessor counts), as creature-assets-check counts them."""
    with open(path, 'rb') as f:
        head = f.read(20)
        n = struct.unpack_from('<I', head, 12)[0]
        j = json.loads(f.read(n))
    acc = j['accessors']
    return sum(acc[p['indices']]['count'] // 3 for m in j['meshes'] for p in m['primitives'] if p.get('mode', 4) == 4)


def build(overwrite, sheet):
    lib.reset()
    arm, _ = lib.import_glb(SRC)
    gone = lib.delete_meshes(r'horn|icosphere')
    mesh = lib.skinned_mesh(arm)
    if len(mesh.material_slots) != 1:
        raise RuntimeError(f'want one material, have {len(mesh.material_slots)}')
    print('SOURCE', mesh.name, lib.tris(mesh), 'tris; removed', gone)
    clean_mesh(mesh)
    add_jaw(arm, mesh)
    attack = trim_pounce(arm)
    lib.keep_clips(arm, {'idle': 'idle', 'walk': 'walk', 'run': 'run', 'attack': 'pounce', 'lie-down': 'lie-down'})
    print('CLOSE_LOOP run gap before', close_loop(arm, 'run'))
    build_death(arm, mesh)
    moved = lib.in_place(arm, ['root'])
    attack.update(moved['attack'])
    print('IN_PLACE', moved)
    stride = {'walk': planted_speed(arm, 'walk'), 'run': planted_speed(arm, 'run')}
    loops = {c: round(loop_error(arm, c), 3) for c in ('idle', 'walk', 'run')}
    height = lib.height(arm, mesh, 'idle')
    print('STRIDE', stride, 'LOOP max joint gap m', loops, 'HEIGHT', height, 'ATTACK', attack)
    tris = lib.export_lods(ID, arm, mesh, overwrite=overwrite, do_pack=False)
    paths = [f'{lib.PUBLIC}/{ID}.glb', f'{lib.PUBLIC}/{ID}-lod.glb']
    if sheet:
        keep = [f'{sheet}-unpacked.glb', f'{sheet}-unpacked-lod.glb']
        for p, k in zip(paths, keep):
            shutil.copyfile(p, k)
        sheets(sheet, *keep, attack)
    lib.pack(*paths)
    tris = [glb_tris(p) for p in paths]
    meta = lib.write_meta(ID, height=height, stride=stride, attack=attack,
                          bones={'root': 'root', 'head': 'head', 'neck': 'neck_01', 'spine': SPINE, 'jaw': 'Jaw'},
                          tris=tris, source=CREDIT, overwrite=overwrite)
    print('DONE', tris, [os.path.getsize(p) for p in paths], meta)


if __name__ == '__main__':
    a = args()
    if a.trim_from:
        trim_source(a.trim_from, a.only == ID)
    else:
        build(a.only == ID, a.sheet)
