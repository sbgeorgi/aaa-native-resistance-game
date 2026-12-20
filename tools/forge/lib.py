"""Shared Blender helpers for the 0.18 creature forge (tools/forge-creatures.py and the per-model agents).

Run inside headless Blender only:  blender -b --factory-startup -P tools/forge-creatures.py -- --only hog
then  import sys; sys.path.insert(0, 'tools/forge'); import lib
Forge rules (SPEC 4): fail loudly (no catch-all except), never overwrite a shipped file unless overwrite=True (the caller passes
it only under --only <id>), every clip except `death` is exported in place (SPEC-AMEND 2).
"""
import json
import math
import os
import re
import subprocess
import tempfile

import bpy
import numpy as np
from mathutils import Vector

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..')).replace('\\', '/')
PUBLIC = ROOT + '/public/creatures'
SOURCE = ROOT + '/assets/creature-source'
SOLDIER = ROOT + '/public/models/expedition.glb'
PITCH = 28.0  # game camera looks down 28 deg
META_KEYS = ('file', 'lod', 'height', 'stride', 'attack', 'bones', 'tris', 'source')


# ---------- scene ----------

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def import_glb(path):
    """Import a GLB; return (armature or None, [mesh objects]) of the objects it added."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=path)
    new = [o for o in bpy.data.objects if o not in before]
    for c in bpy.data.collections:
        if c.name == 'glTF_not_exported':
            c.hide_render = True
    arms = [o for o in new if o.type == 'ARMATURE']
    if len(arms) > 1:
        raise RuntimeError(f'{path}: {len(arms)} armatures, the forge expects one')
    return (arms[0] if arms else None), [o for o in new if o.type == 'MESH']


def skinned_mesh(arm):
    """The single mesh deformed by `arm`; raises unless there is exactly one."""
    ms = [o for o in bpy.data.objects if o.type == 'MESH' and any(m.type == 'ARMATURE' and m.object == arm for m in o.modifiers)]
    if len(ms) != 1:
        raise RuntimeError(f'{arm.name}: {len(ms)} skinned meshes, want 1: {[o.name for o in ms]}')
    return ms[0]


def delete_meshes(pattern):
    """Delete mesh objects whose name matches the regex (e.g. the jaguar's brow horns); returns the names removed."""
    gone = [o.name for o in bpy.data.objects if o.type == 'MESH' and re.search(pattern, o.name, re.I)]
    for n in gone:
        bpy.data.objects.remove(bpy.data.objects[n], do_unlink=True)
    return gone


def tris(obj, evaluated=False):
    """Triangle count of the mesh data, or of the modifier result when evaluated=True."""
    ev = obj.evaluated_get(bpy.context.evaluated_depsgraph_get()) if evaluated else None
    me = ev.to_mesh() if ev else obj.data
    n = np.empty(len(me.polygons), dtype=np.int32)
    me.polygons.foreach_get('loop_total', n)
    if ev:
        ev.to_mesh_clear()
    return int((n - 2).sum())


def _first(obj, mod, apply=False):
    with bpy.context.temp_override(object=obj, active_object=obj, selected_objects=[obj]):
        bpy.ops.object.modifier_move_to_index(modifier=mod.name, index=0)
        if apply:
            bpy.ops.object.modifier_apply(modifier=mod.name)


def decimate(obj, target):
    """Collapse-decimate to at most `target` triangles (UVs, vertex groups and weights are interpolated); returns the count."""
    have = tris(obj)
    if have <= target:
        return have
    mod = obj.modifiers.new('forge_decimate', 'DECIMATE')
    mod.decimate_type = 'COLLAPSE'
    mod.use_collapse_triangulate = True
    _first(obj, mod)  # before the armature (disabling the armature instead stalls evaluation in Blender 5.3)
    lo, hi = 0.0, min(1.0, target / have * 1.02)
    mod.ratio = hi
    for _ in range(14):  # bisection on the evaluated count, then apply once
        bpy.context.view_layer.update()
        n = tris(obj, evaluated=True)
        if n <= target and target - n < target * 0.004:
            break
        if n > target:
            hi = mod.ratio
        else:
            lo = mod.ratio
        mod.ratio = (lo + hi) / 2
    bpy.context.view_layer.update()
    if tris(obj, evaluated=True) > target:
        mod.ratio = lo
    _first(obj, mod, apply=True)
    n = tris(obj)
    if n > target:
        raise RuntimeError(f'{obj.name}: decimate left {n} tris, target {target}')
    return n


# ---------- textures ----------

def _role(node):
    """base / normal / orm for an image texture node, from what its colour output feeds."""
    seen, todo = set(), [node]
    while todo:
        n = todo.pop()
        for out in n.outputs:
            for link in out.links:
                t, s = link.to_node, link.to_socket.name
                if t.type == 'BSDF_PRINCIPLED' and s in ('Base Color', 'Alpha'):
                    return 'base'
                if t.type == 'NORMAL_MAP' or (t.type == 'BSDF_PRINCIPLED' and s == 'Normal'):
                    return 'normal'
                if t.type == 'BSDF_PRINCIPLED':
                    return 'orm'
                if t.name not in seen:
                    seen.add(t.name)
                    todo.append(t)
    return 'orm'


def cap_textures(obj, caps):
    """Downscale every image on obj's materials to its role cap, e.g. {'base': 1024, 'normal': 1024, 'orm': 512}. Returns {image: (role, w, h)}."""
    done = {}
    for slot in obj.material_slots:
        if not slot.material or not slot.material.node_tree:
            continue
        for n in slot.material.node_tree.nodes:
            if n.type != 'TEX_IMAGE' or not n.image:
                continue
            img, role = n.image, _role(n)
            w, h = img.size
            cap = caps[role]
            if max(w, h) > cap:
                k = cap / max(w, h)
                img.scale(max(1, round(w * k)), max(1, round(h * k)))
            done[img.name] = (role, *img.size)
    return done


# ---------- clips ----------

def fcurves(action):
    """F-curves of a (slotted, Blender 4.4+) action."""
    return [fc for layer in action.layers for strip in layer.strips for bag in strip.channelbags for fc in bag.fcurves]


def assign(arm, action):
    arm.animation_data_create()
    arm.animation_data.action = action
    if action.slots:
        arm.animation_data.action_slot = action.slots[0]


def keep_clips(arm, mapping):
    """Keep only the clips in {new_name: old_name}, renamed; delete every other action. Raises on a missing source clip."""
    acts = {a.name: a for a in bpy.data.actions}
    missing = [o for o in mapping.values() if o not in acts]
    if missing:
        raise KeyError(f'clips {missing} not found; have {sorted(acts)}')
    keep = {acts[o] for o in mapping.values()}
    for a in list(bpy.data.actions):
        if a not in keep:
            bpy.data.actions.remove(a)
    for new, old in mapping.items():
        acts[old].name = '__tmp_' + new
    for new in mapping:
        bpy.data.actions['__tmp_' + new].name = new
    if arm.animation_data:
        for tr in list(arm.animation_data.nla_tracks):
            arm.animation_data.nla_tracks.remove(tr)
        arm.animation_data.action = None
    for a in bpy.data.actions:
        a.use_fake_user = True
    return sorted(mapping)


def trim_clip(action, f0, f1):
    """Keep keys in [f0, f1] and shift them to start at the action's first frame (jaguar pounce: crouch..land + <= 0.2 s)."""
    start = action.frame_range[0]
    for fc in fcurves(action):
        for kp in [k for k in fc.keyframe_points if k.co.x < f0 - 1e-4 or k.co.x > f1 + 1e-4][::-1]:
            fc.keyframe_points.remove(kp)
        for kp in fc.keyframe_points:
            for p in (kp.co, kp.handle_left, kp.handle_right):
                p.x -= f0 - start
        fc.update()
    action.frame_range = (start, start + f1 - f0)
    action.use_frame_range = True


def _loc_curves(action, bone):
    path = f'pose.bones["{bone}"].location'
    return {fc.array_index: fc for fc in fcurves(action) if fc.data_path == path}


def in_place(arm, bones, skip=('death',)):
    """Key the world-horizontal translation of `bones` to its frame-0 value on every clip except `skip` (vertical bob kept).
    Returns {clip: {'travel': horizontal metres at the end, 'peak': max rise in metres}} measured before the fix."""
    out = {}
    s = arm.matrix_world.to_3x3()
    for act in bpy.data.actions:
        if act.name in skip:
            continue
        travel = peak = 0.0
        for bone in bones:
            curves = _loc_curves(act, bone)
            if not curves:
                continue
            m = s @ arm.data.bones[bone].matrix_local.to_3x3()
            mi = m.inverted()
            t0 = act.frame_range[0]
            loc = lambda t: Vector([curves[i].evaluate(t) if i in curves else 0.0 for i in range(3)])
            v0 = loc(t0)
            new = {}
            for i, fc in curves.items():
                for k, kp in enumerate(fc.keyframe_points):
                    d = m @ (loc(kp.co.x) - v0)
                    peak = max(peak, d.z)
                    flat = v0 + mi @ Vector((0.0, 0.0, d.z))
                    new[(i, k)] = flat[i] - kp.co.y
            dend = m @ (loc(act.frame_range[1]) - v0)
            travel = max(travel, math.hypot(dend.x, dend.y))
            for (i, k), dy in new.items():
                kp = curves[i].keyframe_points[k]
                kp.co.y += dy
                kp.handle_left.y += dy
                kp.handle_right.y += dy
            for fc in curves.values():
                fc.update()
        out[act.name] = {'travel': round(travel, 3), 'peak': round(peak, 3)}
    return out


def pose_at(arm, action_name, frac):
    """Pose `arm` at `frac` (0..1) of a clip; returns the frame."""
    act = bpy.data.actions[action_name]
    assign(arm, act)
    s, e = act.frame_range
    f = s + (e - s) * frac
    bpy.context.scene.frame_set(int(f), subframe=f - int(f))
    return f


def stride_speed(arm, action_name, foot_bone, samples=48):
    """Metres per second at clip speed 1: planted-foot sweep along the forward axis (largest horizontal range) / clip duration."""
    act = bpy.data.actions[action_name]
    assign(arm, act)
    s, e = act.frame_range
    pts = []
    for k in range(samples + 1):
        f = s + (e - s) * k / samples
        bpy.context.scene.frame_set(int(f), subframe=f - int(f))
        pts.append(tuple(arm.matrix_world @ arm.pose.bones[foot_bone].head))
    p = np.array(pts)
    sweep = max(np.ptp(p[:, 0]), np.ptp(p[:, 1]))
    return round(float(sweep / ((e - s) / bpy.context.scene.render.fps)), 3)


# ---------- measure ----------

def bbox(objs):
    dg = bpy.context.evaluated_depsgraph_get()
    lo, hi = np.full(3, 1e9), np.full(3, -1e9)
    for o in objs:
        if o.type != 'MESH':
            continue
        ev = o.evaluated_get(dg)
        me = ev.to_mesh()
        if len(me.vertices):
            co = np.empty(len(me.vertices) * 3, dtype=np.float32)
            me.vertices.foreach_get('co', co)
            M = np.array(ev.matrix_world)
            w = co.reshape(-1, 3) @ M[:3, :3].T + M[:3, 3]
            lo, hi = np.minimum(lo, w.min(0)), np.maximum(hi, w.max(0))
        ev.to_mesh_clear()
    return Vector(lo.tolist()), Vector(hi.tolist())


def height(arm, mesh, clip='idle'):
    """Standing height in metres at frame 0 of `clip`."""
    pose_at(arm, clip, 0.0)
    lo, hi = bbox([mesh])
    return round(hi.z - lo.z, 3)


# ---------- export ----------

def _guard(path, overwrite):
    if os.path.exists(path) and not overwrite:
        raise FileExistsError(f'{path} exists; rerun with --only <id> to replace it')


def export_glb(path, arm, mesh, overwrite=False, image_quality=80):
    """Export arm + mesh with every action as a clip, images as WebP, no tangents, Y up."""
    _guard(path, overwrite)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    if arm.animation_data:
        arm.animation_data.action = None
    bpy.ops.object.select_all(action='DESELECT')
    for o in (arm, mesh):
        o.select_set(True)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', use_selection=True, export_yup=True, export_apply=False,
        export_image_format='WEBP', export_image_quality=image_quality, export_tangents=False,
        export_skins=True, export_morph=False, export_animations=True, export_animation_mode='ACTIONS',
        export_force_sampling=True, export_optimize_animation_size=True, export_anim_slide_to_zero=True,
        export_def_bones=False, export_reset_pose_bones=True, export_extras=False, export_cameras=False, export_lights=False)
    return os.path.getsize(path)


def pack(*paths):
    """Meshopt-pack exported GLBs in place (tools/pack-creatures.mjs); raises on a changed skin/clip or an over-cap file."""
    r = subprocess.run(['node', ROOT + '/tools/pack-creatures.mjs', *paths], cwd=ROOT, capture_output=True, text=True, timeout=600)
    print(r.stdout + r.stderr)
    if r.returncode:
        raise RuntimeError(f'pack-creatures exit {r.returncode}: {r.stderr.strip()}')
    return r.stdout


def export_lods(id, arm, mesh, tris_=(19000, 4800), caps=({'base': 1024, 'normal': 1024, 'orm': 512}, {'base': 512, 'normal': 512, 'orm': 512}), overwrite=False, do_pack=True):
    """Decimate to LOD0, export public/creatures/<id>.glb, decimate further, export <id>-lod.glb, then Meshopt both.
    Destructive on `mesh`: call it last. Returns [lod0_tris, lod1_tris]."""
    out = []
    paths = [f'{PUBLIC}/{id}.glb', f'{PUBLIC}/{id}-lod.glb']
    for p in paths:
        _guard(p, overwrite)
    for p, t, c in zip(paths, tris_, caps):
        out.append(decimate(mesh, t))
        cap_textures(mesh, c)
        export_glb(p, arm, mesh, overwrite=overwrite)
    if do_pack:
        pack(*paths)
    return out


def write_meta(id, *, height, stride, attack, bones, tris, source, overwrite=False):
    """assets/creature-source/<id>.meta.json in the creatures.json entry schema (SPEC 4 + SPEC-AMEND 2)."""
    meta = {'file': f'{id}.glb', 'lod': f'{id}-lod.glb', 'height': height, 'stride': stride, 'attack': attack,
            'bones': bones, 'tris': list(tris), 'source': source}
    if set(stride) != {'walk', 'run'} or not 0 < stride['walk'] < stride['run']:
        raise ValueError(f'stride {stride}: want walk < run, both > 0')
    if attack is not None and not (set(attack) == {'crouch', 'land', 'travel', 'peak'} and 0 < attack['crouch'] < attack['land'] < 1):
        raise ValueError(f'attack {attack}: want None or {{crouch, land, travel, peak}} with 0 < crouch < land < 1')
    if set(bones) != {'root', 'head', 'neck', 'spine', 'jaw'} or not bones['spine']:
        raise ValueError(f'bones {bones}: want root, head, neck, spine (list), jaw (name or None)')
    path = f'{SOURCE}/{id}.meta.json'
    _guard(path, overwrite)
    os.makedirs(SOURCE, exist_ok=True)
    with open(path, 'w', encoding='utf-8', newline='\n') as f:
        json.dump(meta, f, indent=2)
        f.write('\n')
    return path


# ---------- contact sheet ----------

def _vertex_colour_material():
    m = bpy.data.materials.new('_sheet_vcol')
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    attr = nt.nodes.new('ShaderNodeVertexColor')
    nt.links.new(attr.outputs['Color'], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = 0.7
    return m


def load_soldier():
    """The 0.17 expedition soldier (vertex colour, 10 posed parts) parented to one empty, for scale."""
    before = set(bpy.data.objects)
    bpy.ops.import_scene.gltf(filepath=SOLDIER)
    parts = [o for o in bpy.data.objects if o not in before and o.type == 'MESH']
    root = bpy.data.objects.new('_soldier', None)
    bpy.context.scene.collection.objects.link(root)
    mat = _vertex_colour_material()
    for o in parts:
        o.parent = root
        o.data.materials.clear()
        o.data.materials.append(mat)
    return root, parts


def _facing(arm, centre):
    """Azimuth (deg) of the head bone from the body centre; Blender -Y (glTF +Z) when there is no head."""
    for b in arm.pose.bones:
        if b.name.lower().startswith('head'):
            h = arm.matrix_world @ b.head
            v = Vector((h.x - centre.x, h.y - centre.y))
            if v.length > 0.05:
                return math.degrees(math.atan2(v.x, -v.y))
    return 0.0


def _studio(w, h):
    sc = bpy.context.scene
    if sc.world is None:
        sc.world = bpy.data.worlds.new('W')
    sc.world.use_nodes = True
    bg = sc.world.node_tree.nodes['Background']
    bg.inputs[0].default_value = (0.32, 0.32, 0.33, 1)
    bg.inputs[1].default_value = 0.5
    bpy.ops.mesh.primitive_plane_add(size=200, location=(0, 0, 0))
    fl = bpy.context.object
    fl.name = '_sheet_floor'
    m = bpy.data.materials.new('_sheet_floor')
    m.use_nodes = True
    m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.11, 0.11, 0.1, 1)
    fl.data.materials.append(m)
    sun = bpy.data.objects.new('_sheet_sun', bpy.data.lights.new('_sheet_sun', 'SUN'))
    sun.data.energy = 3.0
    sun.rotation_euler = (math.radians(50), 0, math.radians(30))
    sc.collection.objects.link(sun)
    cam = bpy.data.objects.new('_sheet_cam', bpy.data.cameras.new('_sheet_cam'))
    cam.data.lens = 50
    sc.collection.objects.link(cam)
    sc.camera = cam
    txt = bpy.data.curves.new('_sheet_label', 'FONT')
    txt.size = 0.022
    lab = bpy.data.objects.new('_sheet_label', txt)
    lm = bpy.data.materials.new('_sheet_label')
    lm.use_nodes = True
    nt = lm.node_tree
    nt.nodes.clear()
    e = nt.nodes.new('ShaderNodeEmission')
    e.inputs[0].default_value = (1, 1, 0.85, 1)
    e.inputs[1].default_value = 4
    nt.links.new(e.outputs[0], nt.nodes.new('ShaderNodeOutputMaterial').inputs[0])
    txt.materials.append(lm)
    lab.parent = cam
    lab.location = (-0.34, 0.235, -1.0)
    sc.collection.objects.link(lab)
    r = sc.render
    engines = [i.identifier for i in r.bl_rna.properties['engine'].enum_items]
    r.engine = 'BLENDER_EEVEE' if 'BLENDER_EEVEE' in engines else 'BLENDER_EEVEE_NEXT'
    r.resolution_x, r.resolution_y, r.resolution_percentage = w, h, 100
    r.image_settings.file_format = 'PNG'
    sc.eevee.taa_render_samples = 16
    sc.view_settings.view_transform = 'AgX'
    return cam, lab


def contact_sheet(out_png, arm, mesh, attack_land=0.8, panels=None, w=640, h=480, dist=None):
    """Render the SPEC 4 review sheet beside the 0.17 soldier, camera pitched down 28 deg: 3/4, side, run mid-stride,
    attack at land, death end (panels whose clip is missing are listed as such). `dist` pins the camera distance in metres
    (8 or 20 for the game-distance sheets); default frames both figures. Returns out_png."""
    acts = {a.name for a in bpy.data.actions}
    panels = panels or [('3/4 idle', 'idle', 0.0, 35), ('side idle', 'idle', 0.0, 90), ('run mid-stride', 'run', 0.5, 90),
                        ('attack at land', 'attack', attack_land, 60), ('death end', 'death', 1.0, 35)]
    soldier, parts = load_soldier()
    cam, lab = _studio(w, h)
    tmp = tempfile.mkdtemp(prefix='forge_sheet_')
    files = []
    for name, clip, frac, az_off in panels:
        if clip not in acts:
            print(f'contact_sheet: no "{clip}" clip, panel "{name}" left out')
            continue
        pose_at(arm, clip, frac)
        lo, hi = bbox([mesh])
        c = (lo + hi) / 2
        az = math.radians(_facing(arm, c) + az_off)
        right = Vector((math.cos(az), math.sin(az), 0))  # camera right, horizontal
        soldier.location = (c.x + right.x * ((hi - lo).length / 2 + 0.5), c.y + right.y * ((hi - lo).length / 2 + 0.5), lo.z)
        soldier.rotation_euler = (0, 0, az + math.pi)  # its front is glTF -Z: face the camera
        bpy.context.view_layer.update()
        blo, bhi = bbox([mesh, *parts])
        bc = (blo + bhi) / 2
        el = math.radians(PITCH)
        d = Vector((math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el)))
        fov = 2 * math.atan(18 / 50 * h / w)
        r = (bhi - blo).length / 2
        cam.location = bc + d * (dist or r / math.sin(fov / 2) * 0.9)
        cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
        lab.data.body = f'{name}  ({clip} {frac:.2f})'
        f = os.path.join(tmp, f'{len(files)}.png')
        bpy.context.scene.render.filepath = f
        bpy.ops.render.render(write_still=True)
        files.append(f)
    if not files:
        raise RuntimeError('contact_sheet: no panel rendered')
    cols = 3
    rows = math.ceil(len(files) / cols)
    sheet = np.full((rows * h, cols * w, 4), 0.25, dtype=np.float32)
    sheet[..., 3] = 1
    for i, f in enumerate(files):
        img = bpy.data.images.load(f)
        px = np.empty(w * h * 4, dtype=np.float32)
        img.pixels.foreach_get(px)
        r_, c_ = divmod(i, cols)
        y0 = (rows - 1 - r_) * h  # Blender pixel rows start at the bottom
        sheet[y0:y0 + h, c_ * w:(c_ + 1) * w] = px.reshape(h, w, 4)
        bpy.data.images.remove(img)
    out = bpy.data.images.new('_sheet', cols * w, rows * h, alpha=False)
    out.pixels.foreach_set(sheet.ravel())
    out.filepath_raw = out_png
    out.file_format = 'PNG'
    os.makedirs(os.path.dirname(out_png), exist_ok=True)
    out.save()
    for o in [soldier, *parts]:
        bpy.data.objects.remove(o, do_unlink=True)
    return out_png
