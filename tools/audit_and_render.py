"""Audit GLB models and render Cycles CPU inspection sheets using Blender 4.2 bpy."""
import bpy, json, math, os, sys
from pathlib import Path
from mathutils import Vector

MODELS_DIR = Path(sys.argv[1] if len(sys.argv) > 1 else "public/models").resolve()
OUT_DIR = Path(sys.argv[2] if len(sys.argv) > 2 else "public/forge-renders").resolve()
TAG = sys.argv[3] if len(sys.argv) > 3 else "before"
ONLY = set(sys.argv[4].split(",")) if len(sys.argv) > 4 and sys.argv[4] else None
OUT_DIR.mkdir(parents=True, exist_ok=True)

HERO = [
    "amana", "villager", "expedition",
    "caravel", "canoe", "launch",
    "bohio", "temple", "stall", "column", "fire", "pier",
    "sovereign", "palm-house", "island-craft",
]

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)

def setup_world_and_lights(scene, center, radius):
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 20
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.04
    scene.cycles.max_bounces = 3
    scene.cycles.diffuse_bounces = 2
    scene.cycles.glossy_bounces = 2
    scene.cycles.transmission_bounces = 2
    scene.cycles.use_denoising = False
    scene.render.resolution_x = 384
    scene.render.resolution_y = 384
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    try:
        scene.view_settings.view_transform = "AgX"
        scene.view_settings.look = "AgX - Medium High Contrast"
    except Exception:
        scene.view_settings.view_transform = "Filmic"
    scene.view_settings.exposure = 0.15

    world = bpy.data.worlds.new("Studio")
    world.use_nodes = True
    nt = world.node_tree
    bg = nt.nodes.get("Background")
    sky = nt.nodes.new("ShaderNodeTexSky")
    sky.sky_type = "NISHITA"
    sky.sun_disc = False
    sky.sun_elevation = math.radians(28)
    sky.sun_rotation = math.radians(135)
    sky.air_density = 1.2
    sky.dust_density = 1.4
    bg.inputs["Strength"].default_value = 0.35
    nt.links.new(sky.outputs["Color"], bg.inputs["Color"])
    scene.world = world

    # Ground shadow catcher plane
    bpy.ops.mesh.primitive_plane_add(size=max(20.0, radius * 16), location=(center.x, center.y, 0.0))
    plane = bpy.context.active_object
    pmat = bpy.data.materials.new("Ground")
    pmat.use_nodes = True
    bsdf = pmat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.36, 0.33, 0.27, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.88
    plane.data.materials.append(pmat)

    # Key sun (warm golden Caribbean light)
    sun_data = bpy.data.lights.new("KeySun", type="SUN")
    sun_data.energy = 3.8
    sun_data.color = (1.0, 0.90, 0.76)
    sun_data.angle = math.radians(1.6)
    sun = bpy.data.objects.new("KeySun", sun_data)
    sun.rotation_euler = (math.radians(52), math.radians(12), math.radians(38))
    scene.collection.objects.link(sun)

    # Cool turquoise rim / sea bounce
    rim_data = bpy.data.lights.new("Rim", type="SUN")
    rim_data.energy = 1.05
    rim_data.color = (0.58, 0.86, 0.96)
    rim_data.angle = math.radians(14)
    rim = bpy.data.objects.new("Rim", rim_data)
    rim.rotation_euler = (math.radians(68), 0, math.radians(-145))
    scene.collection.objects.link(rim)

TEX_DIR = Path("public/textures").resolve()
ATLAS_MODELS = {"amana","villager","expedition","caravel","canoe","launch","bohio","temple","stall","column","fire","pier"}

def load_img(fname, colorspace="sRGB"):
    p = TEX_DIR / fname
    if not p.exists():
        return None
    img = bpy.data.images.load(str(p), check_existing=True)
    img.colorspace_settings.name = colorspace
    return img

def ensure_preview_material(obj, model_name=""):
    if obj.type != "MESH":
        return
    me = obj.data
    has_vcol = len(me.color_attributes) > 0
    vcol_name = me.color_attributes[0].name if has_vcol else None
    has_uv = len(me.uv_layers) > 0
    if not me.materials:
        mat = bpy.data.materials.new(f"Prev_{obj.name}")
        mat.use_nodes = True
        me.materials.append(mat)
    for mat in me.materials:
        if not mat:
            continue
        mat.use_nodes = True
        nt = mat.node_tree
        bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if not bsdf:
            continue
        if model_name in ATLAS_MODELS and has_uv and not bsdf.inputs["Base Color"].is_linked:
            albedo = load_img("woven.jpg", "sRGB")
            t_col = nt.nodes.new("ShaderNodeTexImage"); t_col.image = albedo
            if has_vcol:
                vc = nt.nodes.new("ShaderNodeVertexColor"); vc.layer_name = vcol_name
                mix = nt.nodes.new("ShaderNodeMix"); mix.data_type = "RGBA"; mix.blend_type = "MULTIPLY"
                mix.inputs["Factor"].default_value = 1.0
                nt.links.new(t_col.outputs["Color"], mix.inputs[6])
                nt.links.new(vc.outputs["Color"], mix.inputs[7])
                nt.links.new(mix.outputs[2], bsdf.inputs["Base Color"])
            else:
                nt.links.new(t_col.outputs["Color"], bsdf.inputs["Base Color"])
            if TAG != "before":
                nrm = load_img("woven-normal.jpg", "Non-Color")
                rgh = load_img("woven-rough.jpg", "Non-Color")
                mtl = load_img("woven-metal.jpg", "Non-Color")
                if nrm:
                    tn = nt.nodes.new("ShaderNodeTexImage"); tn.image = nrm
                    nm = nt.nodes.new("ShaderNodeNormalMap"); nm.inputs["Strength"].default_value = 0.85
                    nt.links.new(tn.outputs["Color"], nm.inputs["Color"])
                    nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
                if rgh:
                    tr = nt.nodes.new("ShaderNodeTexImage"); tr.image = rgh
                    nt.links.new(tr.outputs["Color"], bsdf.inputs["Roughness"])
                if mtl:
                    tm = nt.nodes.new("ShaderNodeTexImage"); tm.image = mtl
                    nt.links.new(tm.outputs["Color"], bsdf.inputs["Metallic"])
            else:
                bsdf.inputs["Roughness"].default_value = 0.85
        elif has_vcol and not bsdf.inputs["Base Color"].is_linked:
            vc = nt.nodes.new("ShaderNodeVertexColor")
            vc.layer_name = vcol_name
            nt.links.new(vc.outputs["Color"], bsdf.inputs["Base Color"])

def world_bbox(objs):
    mn = Vector((1e9, 1e9, 1e9))
    mx = Vector((-1e9, -1e9, -1e9))
    for o in objs:
        if o.type != "MESH":
            continue
        for c in o.bound_box:
            w = o.matrix_world @ Vector(c)
            mn.x = min(mn.x, w.x); mn.y = min(mn.y, w.y); mn.z = min(mn.z, w.z)
            mx.x = max(mx.x, w.x); mx.y = max(mx.y, w.y); mx.z = max(mx.z, w.z)
    return mn, mx

report = {}
for name in HERO:
    if ONLY and name not in ONLY:
        continue
    path = MODELS_DIR / f"{name}.glb"
    if not path.exists():
        continue
    reset()
    bpy.ops.import_scene.gltf(filepath=str(path))
    objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    total_v = sum(len(o.data.vertices) for o in objs)
    total_f = sum(len(o.data.polygons) for o in objs)
    total_t = sum(sum(max(1, len(p.vertices) - 2) for p in o.data.polygons) for o in objs)
    nodes = [
        {
            "name": o.name,
            "verts": len(o.data.vertices),
            "faces": len(o.data.polygons),
            "uv": len(o.data.uv_layers) > 0,
            "vcol": [a.name for a in o.data.color_attributes],
            "mats": [m.name for m in o.data.materials if m],
            "parent": o.parent.name if o.parent else None,
        }
        for o in objs
    ]
    bpy.context.view_layer.update()
    # For sovereign kit, focus on WatchStone + SunRelief + Lintel + Shawl + Hairfall laid out for readability
    if name == "sovereign":
        keep = [o for o in objs if o.name in ("WatchStone", "SunRelief", "Lintel", "Shawl", "Hairfall", "Crest")]
        if keep:
            for o in objs:
                if o not in keep:
                    o.hide_render = True
            # spread them for preview only
            offsets = {"Lintel": (0, 1.5, 0), "WatchStone": (-3.6, 0, 0), "SunRelief": (0, -0.4, 2.2), "Shawl": (3.2, -0.4, 1.2), "Hairfall": (3.2, -0.4, 1.8), "Crest": (3.2, -0.4, 1.8)}
            for o in keep:
                if o.name in offsets:
                    o.location = offsets[o.name]
            bpy.context.view_layer.update()
            mn, mx = world_bbox(keep)
        else:
            mn, mx = world_bbox(objs)
    else:
        mn, mx = world_bbox(objs)

    dims = mx - mn
    report[name] = {
        "file_bytes": path.stat().st_size,
        "meshes": len(objs),
        "verts": total_v,
        "faces": total_f,
        "tris": total_t,
        "dims": [round(dims.x, 3), round(dims.y, 3), round(dims.z, 3)],
        "nodes": nodes[:24],
    }
    print(f"[{TAG}] {name:13s} meshes={len(objs):2d} verts={total_v:6d} tris={total_t:6d} size={path.stat().st_size//1024:4d}KB dims=({dims.x:.2f},{dims.y:.2f},{dims.z:.2f})")

    # Skip rendering very large non-hero kits unless explicitly asked
    if name in ("island-craft",):
        continue

    for o in objs:
        ensure_preview_material(o, name)

    center = (mn + mx) * 0.5
    radius = max(0.35, dims.length * 0.5)
    # Shift ground to bottom of bbox
    scene = bpy.context.scene
    setup_world_and_lights(scene, center, radius)
    ground = bpy.data.objects.get("Plane")
    if ground:
        ground.location.z = mn.z - 0.005

    cam_data = bpy.data.cameras.new("Cam")
    cam_data.lens = 45
    cam = bpy.data.objects.new("Cam", cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam

    # 3/4 hero angle (characters face +Y in Blender, so swing around to show front 3/4)
    is_char = name in ("amana", "villager", "expedition")
    az = math.radians(152 if is_char else -38)
    el = math.radians(10 if is_char else 22)
    dist = radius * (2.65 if is_char else 2.55)
    cam.location = (
        center.x + dist * math.sin(az) * math.cos(el),
        center.y - dist * math.cos(az) * math.cos(el),
        center.z + dist * math.sin(el) + (0.06 * radius if is_char else 0),
    )
    direction = center - cam.location
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()

    scene.render.filepath = str(OUT_DIR / f"{name}_{TAG}.png")
    bpy.ops.render.render(write_still=True)

with open(OUT_DIR / f"report_{TAG}.json", "w") as f:
    json.dump(report, f, indent=2)
print(f"Saved report to {OUT_DIR / f'report_{TAG}.json'}")
sys.stdout.flush()
os._exit(0)
