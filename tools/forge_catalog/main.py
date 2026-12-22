"""Tideborn item catalogue forge: one GLB per base and unique item (public/items/models/<id>.glb) and one PNG of each (art/items/<id>.png).

Runs inside Blender (5.x), either way:
  blender -b --factory-startup --python tools/forge_catalog/main.py -- export [id ...]     (CPU only; several at once is fine)
  blendmcp exec:  exec(open('.../tools/forge_catalog/main.py').read()); export(ids); sheet(ids, 'out.jpg'); png(ids)
Stackables (stack.py) go to art/items/models instead: the game shows them as pictures, public/items/icons/<id>.webp (also from png()).
The builders live in weapons.py, armor.py, trinkets.py and stack.py: ITEMS[id] = (builder, id). lib.py explains the space and the material classes.
Renders (sheet, png) need the GPU: one process at a time."""
import sys, os

HERE = 'C:/HELLOWORLD/tideborn-wt-items/tools/forge_catalog' if '__file__' not in globals() or not os.path.exists(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'lib.py')) else os.path.dirname(os.path.abspath(__file__)).replace('\\', '/')
ROOT = os.path.dirname(os.path.dirname(HERE))
ITEMS = {}
for _f in ('lib', 'weapons', 'armor', 'trinkets', 'stack'):
    if os.path.exists(f'{HERE}/{_f}.py'):
        exec(compile(open(f'{HERE}/{_f}.py', encoding='utf8').read(), _f, 'exec'))


def clear():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for c in (bpy.data.meshes, bpy.data.materials, bpy.data.cameras, bpy.data.lights):
        for x in list(c):
            c.remove(x)


def make(i, ao=True):
    f, k = ITEMS[i]
    return f(k).build(i, ao)


def model_path(i):
    return f'{ROOT}/art/items/models/{i}.glb' if i in STACK and i not in MODEL_FILE else f'{ROOT}/public/items/models/{MODEL_FILE.get(i, i)}.glb'


def export(ids):
    out = {}
    os.makedirs(f'{ROOT}/art/items/models', exist_ok=True)
    for i in ids:
        clear()
        r = make(i)
        path = model_path(i)
        kids = list(r.children)
        for o in kids:
            o.parent = None
        bpy.data.objects.remove(r)
        bpy.ops.object.select_all(action='DESELECT')
        for o in kids:
            o.select_set(True)
        bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_texcoords=False, export_vertex_color='ACTIVE', export_all_vertex_colors=False, export_animations=False, export_yup=True, export_skins=False, export_morph=False, export_meshopt_compression_enable=True, export_meshopt_extension='EXT_meshopt_compression')
        out[i] = (sum(len(p.vertices) - 2 for m in {o.data for o in kids} for p in m.polygons), os.path.getsize(path))
    return out


# ---------- review ----------
def stage(ortho=None, bg='#5d666f', strength=0.8):
    sc = bpy.context.scene
    w = bpy.data.worlds.get('forge') or bpy.data.worlds.new('forge')
    sc.world = w
    w.use_nodes = True
    b = w.node_tree.nodes['Background']
    b.inputs[0].default_value, b.inputs[1].default_value = (*lin(bg), 1), strength
    for r, e, c in (((48, 0, -38), 4.0, '#fff1d8'), ((62, 0, 130), 2.2, '#bcd6ff'), ((80, 0, 35), 0.9, '#ffffff')):
        l = bpy.data.lights.new('sun', 'SUN')
        l.energy, l.color, l.angle = e, lin(c), 0.1
        o = bpy.data.objects.new('sun', l)
        o.rotation_euler = [math.radians(x) for x in r]
        sc.collection.objects.link(o)
    cam = bpy.data.cameras.new('cam')
    cam.type = 'ORTHO'
    o = bpy.data.objects.new('cam', cam)
    sc.collection.objects.link(o)
    sc.camera = o
    sc.view_settings.view_transform = 'AgX'
    sc.view_settings.look = 'AgX - Medium High Contrast'
    return o


def pose(i, r, size=1.0, at=(0, 0, 0), yaw=None):
    """Stand a built model up the way the inventory shows it: weapons slanted, worn pieces facing the viewer, scaled into a unit box."""
    for o in [o for o in r.children if o.name.split('.')[0] == 'back']:  # the cord behind the neck shows only when worn
        bpy.data.objects.remove(o)
    bpy.context.view_layer.update()  # matrix_local of a part made this frame is stale until then
    kind = 'weapon' if i in WEAPONS else 'other'
    face = PI if SLOT.get(i, 'offhand') not in ('weapon', 'offhand', 'ring1') else 0
    y = (0.35 if kind == 'weapon' else 0.25 if SLOT.get(i, 'amulet') == 'amulet' else 0.45) if yaw is None else yaw
    tilt = Matrix.Rotation(-0.16, 4, 'X') @ Matrix.Rotation(y, 4, 'Z')
    bows = kind == 'weapon' and i in BOWS
    turn = tilt @ Matrix.Rotation(face, 4, 'Z')
    if kind == 'weapon':
        turn = Matrix.Rotation(PI / 4, 4, 'Y') @ Matrix.Rotation((PI / 2 - 0.3) if bows else y, 4, 'Z')
    pts = [turn @ (o.matrix_local @ v.co) for o in r.children for v in o.data.vertices]
    lo, hi = [min(p[k] for p in pts) for k in range(3)], [max(p[k] for p in pts) for k in range(3)]
    s = size / max(hi[0] - lo[0], hi[2] - lo[2])
    r.matrix_world = Matrix.Translation(Vector(at) - Vector([(a + b) / 2 * s for a, b in zip(lo, hi)])) @ Matrix.Scale(s, 4) @ turn


def sheet(ids, path, cols=6, px=250, yaw=None, ao=True):
    clear()
    rows = (len(ids) + cols - 1) // cols
    for n, i in enumerate(ids):
        pose(i, make(i, ao), 0.92, ((n % cols) * 1.05, 0, -(n // cols) * 1.05), yaw)
    cam = stage()
    cam.location = ((cols - 1) * 0.525, -10, -(rows - 1) * 0.525)
    cam.rotation_euler = (PI / 2, 0, 0)
    cam.data.ortho_scale = max(cols, rows) * 1.05
    shoot(path, cols * px, rows * px, 'JPEG')
    return path


def shoot(path, w, h, fmt):
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_EEVEE'
    sc.eevee.taa_render_samples = 16
    sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = w, h, 100
    sc.render.image_settings.file_format = fmt
    sc.render.image_settings.color_mode = 'RGB' if fmt == 'JPEG' else 'RGBA'
    if fmt != 'PNG':
        sc.render.image_settings.quality = 90
    sc.render.film_transparent = fmt != 'JPEG'
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)


def png(ids, px=384):
    """The final picture of each item, from the exported GLB itself (so it also proves the file loads)."""
    os.makedirs(f'{ROOT}/public/items/icons', exist_ok=True)
    for i in ids:
        clear()
        bpy.ops.import_scene.gltf(filepath=model_path(i))
        r = bpy.data.objects.new(i, None)
        bpy.context.scene.collection.objects.link(r)
        for o in [o for o in bpy.data.objects if o.parent is None and o is not r]:
            o.rotation_mode = 'XYZ'
            o.parent = r
        bpy.context.view_layer.update()
        pose(i, r, 0.94)
        cam = stage()
        cam.location = (0, -10, 0)
        cam.rotation_euler = (PI / 2, 0, 0)
        cam.data.ortho_scale = 1
        shoot(f'{ROOT}/art/items/{i}.png', px, px, 'PNG')
        if i not in SLOT and i not in PAINTED:  # the painted supplies keep their painting
            shoot(f'{ROOT}/public/items/icons/{i}.webp', 128, 128, 'WEBP')
    return len(ids)


import json as _json
_cat = _json.load(open(f'{HERE}/catalog.json', encoding='utf8'))  # slot, name, school and shipped file name of every base and unique
SLOT, NAME, MODEL_FILE = _cat['slot'], _cat['name'], _cat['file']
WEAPONS = {i for i, s in SLOT.items() if s == 'weapon'}
OFFHANDS = {i for i, s in SLOT.items() if s == 'offhand'}
RINGS = {i for i, s in SLOT.items() if s == 'ring1'}
BOWS = {i for i in WEAPONS if _cat['school'].get(i) == 3}

if '--' in sys.argv and bpy.app.background and sys.argv[sys.argv.index('--') + 1 : sys.argv.index('--') + 2] == ['export']:
    _ids = sys.argv[sys.argv.index('--') + 2 :] or list(ITEMS)
    for _k, _v in export(_ids).items():
        print('forged', _k, *_v)
