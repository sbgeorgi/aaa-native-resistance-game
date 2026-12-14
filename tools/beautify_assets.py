"""Tideborn: Sovereign Isles — Blender 4.2 Iterative Asset Beautification Pipeline.

Rebuilds & enriches all hero GLB assets in public/models/ using real Blender 4.2 (bpy/bmesh):
- Preserves exact node names, pivots, orientations, and world-space dimensions.
- Maps all newly sculpted geometry to the exact 4x4 `woven.jpg` PBR atlas tiles (with inset padding).
- Applies angle-aware bevels, Catmull-Clark organic subdivision with edge creases, weighted normals,
  sculptural weathering/erosion, and baked vertex-color AO + cavity + moss/soot/waterline patina.
- Exports upgraded .glb and matching -lod.glb files.
"""
import bpy, bmesh, math, os, random, sys
from pathlib import Path
from mathutils import Vector, Matrix, Euler
from math import sin, cos, pi

SRC = Path("/tmp/models_orig").resolve()
DST = Path("public/models").resolve()
ITER = int(os.getenv("TIDEBORN_ITER", "2"))
ONLY = set(sys.argv[1].split(",")) if len(sys.argv) > 1 and sys.argv[1] else None

# 4x4 woven.jpg atlas tiles: (row_from_top, col_from_left)
T_LINEN   = (0, 0)
T_TEXTILE = (0, 1)
T_SAIL    = (0, 2)
T_CROSS   = (0, 3)
T_WOOD_H  = (1, 0)
T_THATCH  = (1, 1)
T_ASHLAR  = (1, 2)
T_ROCK    = (1, 3)
T_GOLD    = (2, 0)
T_LEATHER = (2, 1)
T_RELIEF  = (2, 2)
T_TRIM    = (2, 3)
T_REED    = (3, 0)
T_WOOD_V  = (3, 1)
T_STEEL   = (3, 2)
T_TURQ    = (3, 3)

PAD = 0.008

def tile_uv(tile, fu, fv):
    r, c = tile
    fu = max(0.0, min(1.0, fu))
    fv = max(0.0, min(1.0, fv))
    u = c * 0.25 + PAD + fu * (0.25 - 2 * PAD)
    v = (3 - r) * 0.25 + PAD + fv * (0.25 - 2 * PAD)
    return (u, v)

def srgb_to_lin(c):
    return tuple(x ** 2.2 for x in c)

def hex_lin(h):
    h = h.lstrip("#")
    return tuple((int(h[i:i+2], 16) / 255.0) ** 2.2 for i in (0, 2, 4))

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)

def ensure_layers(bm):
    uv = bm.loops.layers.uv.active or bm.loops.layers.uv.new("UVMap")
    col = bm.loops.layers.color.get("Color")
    if col is None:
        col = bm.loops.layers.color.new("Color")
    return uv, col

def set_face_tile_and_color(face, uv_layer, col_layer, tile, rgb=(1, 1, 1), scale=1.0, box_axis=None):
    n = face.normal
    if box_axis is None:
        ax = (abs(n.x), abs(n.y), abs(n.z))
        box_axis = ax.index(max(ax))
    coords = []
    for lp in face.loops:
        co = lp.vert.co
        if box_axis == 0:
            coords.append((co.y * scale, co.z * scale))
        elif box_axis == 1:
            coords.append((co.x * scale, co.z * scale))
        else:
            coords.append((co.x * scale, co.y * scale))
    mnu = min(p[0] for p in coords); mxu = max(p[0] for p in coords)
    mnv = min(p[1] for p in coords); mxv = max(p[1] for p in coords)
    du = max(1e-5, mxu - mnu); dv = max(1e-5, mxv - mnv)
    for lp, (pu, pv) in zip(face.loops, coords):
        fu = (pu - mnu) / du if du > 1e-4 else 0.5
        fv = (pv - mnv) / dv if dv > 1e-4 else 0.5
        lp[uv_layer].uv = tile_uv(tile, fu, fv)
        lp[col_layer] = (rgb[0], rgb[1], rgb[2], 1.0)

def add_box(bm, center, size, tile, rgb=(1, 1, 1), rot=(0, 0, 0), bevel=0.0, segs=1, smooth=False):
    before_faces = set(bm.faces)
    mat = Matrix.Translation(center) @ Euler(rot, "XYZ").to_matrix().to_4x4() @ Matrix.Diagonal((size[0], size[1], size[2], 1.0))
    ret = bmesh.ops.create_cube(bm, size=1.0, matrix=mat)
    verts = ret["verts"]
    if bevel > 0:
        edges = list({e for v in verts for e in v.link_edges})
        bmesh.ops.bevel(bm, geom=edges, offset=bevel, segments=segs, affect="EDGES", clamp_overlap=True)
    bm.normal_update()
    new_faces = [f for f in bm.faces if f.is_valid and f not in before_faces]
    uv, col = ensure_layers(bm)
    for f in new_faces:
        f.smooth = smooth
        set_face_tile_and_color(f, uv, col, tile, rgb)
    return [v for v in verts if v.is_valid]

def add_cyl(bm, p0, p1, r0, r1, segs, tile, rgb=(1, 1, 1), cap=True, smooth=True, rings=1):
    p0 = Vector(p0); p1 = Vector(p1)
    d = p1 - p0
    length = d.length
    if length < 1e-5:
        return []
    z = d.normalized()
    up = Vector((0, 0, 1)) if abs(z.z) < 0.92 else Vector((1, 0, 0))
    x = up.cross(z).normalized()
    y = z.cross(x).normalized()
    uv, col = ensure_layers(bm)
    ring_verts = []
    for ri in range(rings + 1):
        t = ri / rings
        c = p0.lerp(p1, t)
        r = r0 + (r1 - r0) * t
        rv = []
        for s in range(segs):
            a = 2 * pi * s / segs
            rv.append(bm.verts.new(c + (x * cos(a) + y * sin(a)) * r))
        ring_verts.append(rv)
    for ri in range(rings):
        for s in range(segs):
            sn = (s + 1) % segs
            f = bm.faces.new((ring_verts[ri][s], ring_verts[ri][sn], ring_verts[ri+1][sn], ring_verts[ri+1][s]))
            f.smooth = smooth
            for k, lp in enumerate(f.loops):
                fu = (s + (1 if k in (1, 2) else 0)) / segs
                fv = (ri + (1 if k in (2, 3) else 0)) / rings
                lp[uv].uv = tile_uv(tile, fu, fv)
                lp[col] = (rgb[0], rgb[1], rgb[2], 1.0)
    if cap:
        for rv, flip in ((ring_verts[0], True), (ring_verts[-1], False)):
            try:
                f = bm.faces.new(list(reversed(rv)) if flip else rv)
                f.smooth = False
                set_face_tile_and_color(f, uv, col, tile, rgb)
            except ValueError:
                pass
    return [v for rv in ring_verts for v in rv]

def add_tube_path(bm, pts, r, segs, tile, rgb=(1, 1, 1), smooth=True):
    for i in range(len(pts) - 1):
        r0 = r(i / max(1, len(pts) - 1)) if callable(r) else r
        r1 = r((i + 1) / max(1, len(pts) - 1)) if callable(r) else r
        add_cyl(bm, pts[i], pts[i + 1], r0, r1, segs, tile, rgb, cap=(i == 0 or i == len(pts) - 2), smooth=smooth)

def add_rock(bm, center, radii, tile, rgb=(1, 1, 1), seed=1, subdiv=2, flatten_z=0.65, rot=(0,0,0)):
    rng = random.Random(seed)
    mat = Matrix.Translation(center) @ Euler(rot, "XYZ").to_matrix().to_4x4()
    ret = bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=1.0)
    verts = ret["verts"]
    px, py, pz = rng.uniform(0, 10), rng.uniform(0, 10), rng.uniform(0, 10)
    for v in verts:
        c = v.co
        n = 1.0 + 0.19 * sin(c.x * 3.7 + px) * cos(c.y * 3.3 + py) + 0.11 * sin(c.z * 5.2 + pz + c.x * 2.1)
        # subtle stratified rock facet
        n += 0.06 * cos(c.z * 7.5 + px)
        c.x *= radii[0] * n
        c.y *= radii[1] * n
        c.z *= radii[2] * n * flatten_z
        if c.z < -radii[2] * 0.35:
            c.z = -radii[2] * 0.35 + (c.z + radii[2] * 0.35) * 0.3
        v.co = mat @ c
    uv, col = ensure_layers(bm)
    faces = list({f for v in verts for f in v.link_faces})
    for f in faces:
        f.smooth = True
        set_face_tile_and_color(f, uv, col, tile, rgb)
    return verts

def add_lathe(bm, center, profile, segs, tile, rgb=(1, 1, 1), smooth=True, cap_bottom=True, cap_top=False):
    """profile: list of (radius, z_offset)"""
    c = Vector(center)
    uv, col = ensure_layers(bm)
    rings = []
    for r, z in profile:
        rv = []
        for s in range(segs):
            a = 2 * pi * s / segs
            rv.append(bm.verts.new((c.x + r * cos(a), c.y + r * sin(a), c.z + z)))
        rings.append(rv)
    n = len(rings) - 1
    for i in range(n):
        for s in range(segs):
            sn = (s + 1) % segs
            f = bm.faces.new((rings[i][s], rings[i][sn], rings[i+1][sn], rings[i+1][s]))
            f.smooth = smooth
            for k, lp in enumerate(f.loops):
                fu = (s + (1 if k in (1, 2) else 0)) / segs
                fv = (i + (1 if k in (2, 3) else 0)) / max(1, n)
                lp[uv].uv = tile_uv(tile, fu, fv)
                lp[col] = (rgb[0], rgb[1], rgb[2], 1.0)
    if cap_bottom and profile[0][0] > 1e-4:
        f = bm.faces.new(list(reversed(rings[0]))); set_face_tile_and_color(f, uv, col, tile, rgb)
    if cap_top and profile[-1][0] > 1e-4:
        f = bm.faces.new(rings[-1]); set_face_tile_and_color(f, uv, col, tile, rgb)
    return [v for rv in rings for v in rv]

def add_barrel(bm, center, r=0.28, h=0.72, segs=12):
    prof = [(r*0.80, 0), (r*0.95, h*0.22), (r*1.02, h*0.5), (r*0.95, h*0.78), (r*0.80, h)]
    add_lathe(bm, center, prof, segs, T_WOOD_V, hex_lin("C89D72"), smooth=True, cap_bottom=True, cap_top=True)
    # Iron hoops
    for hz, hr in ((h*0.18, r*0.95), (h*0.82, r*0.95)):
        add_lathe(bm, center, [(hr*1.02, hz-0.025), (hr*1.02, hz+0.025)], segs, T_STEEL, hex_lin("55585C"), smooth=True, cap_bottom=False, cap_top=False)

def add_rope_coil(bm, center, r=0.26, turns=3, tube_r=0.028):
    pts = []
    steps = turns * 12
    for i in range(steps):
        t = i / (steps - 1)
        a = t * turns * 2 * pi
        rr = r * (0.35 + 0.65 * t)
        zz = tube_r * (1.0 + 0.9 * (1.0 - t) + 0.25 * sin(a * 2))
        pts.append((center[0] + rr * cos(a), center[1] + rr * sin(a), center[2] + zz))
    add_tube_path(bm, pts, tube_r, 6, T_LEATHER, hex_lin("D8B886"), smooth=True)

def bake_vertex_ao_and_weather(obj, ground_ao=0.32, cavity=0.26, moss=0.0, wet_z=None, wet_strength=0.45, warm_top=0.08, soot_center=None):
    """Fast deterministic curvature + height + directional bounce AO baked into COLOR_0."""
    me = obj.data
    if not me.color_attributes:
        me.color_attributes.new(name="Color", type="FLOAT_COLOR", domain="CORNER")
    # Convert to CORNER FLOAT_COLOR if needed for clean loop editing
    bm = bmesh.new()
    bm.from_mesh(me)
    bm.verts.ensure_lookup_table()
    bm.faces.ensure_lookup_table()
    bm.normal_update()
    col = bm.loops.layers.color.get("Color") or bm.loops.layers.color.active or bm.loops.layers.color.new("Color")

    zs = [v.co.z for v in bm.verts]
    zmin, zmax = (min(zs), max(zs)) if zs else (0, 1)
    zh = max(0.05, zmax - zmin)

    # Approximate vertex curvature (convex > 0, concave < 0)
    curv = {}
    for v in bm.verts:
        if not v.link_edges:
            curv[v.index] = 0.0
            continue
        acc = 0.0
        cnt = 0
        vn = v.normal
        for e in v.link_edges:
            ov = e.other_vert(v)
            dv = ov.co - v.co
            ln = dv.length
            if ln > 1e-5:
                acc += -vn.dot(dv / ln)
                cnt += 1
        curv[v.index] = (acc / cnt) if cnt else 0.0

    for f in bm.faces:
        fn = f.normal
        for lp in f.loops:
            v = lp.vert
            c = list(lp[col])
            # If original was unset (0,0,0,0), initialize to white
            if c[3] == 0.0 and c[0] == 0 and c[1] == 0 and c[2] == 0:
                c = [1.0, 1.0, 1.0, 1.0]
            h = (v.co.z - zmin) / zh
            # Ground-contact AO (darkens near base)
            g_ao = 1.0 - ground_ao * ((1.0 - min(1.0, h * 3.2)) ** 2)
            # Cavity darkening / edge highlight
            cv = max(-0.8, min(0.8, curv[v.index]))
            c_ao = 1.0 + cv * cavity
            # Sky-vs-underside bounce
            up = max(-1.0, min(1.0, fn.z * 0.6 + v.normal.z * 0.4))
            hemi = 0.86 + 0.16 * (up * 0.5 + 0.5)
            # Subtle organic spatial variation
            n = 0.96 + 0.06 * sin(v.co.x * 4.3 + v.co.y * 3.7) * cos(v.co.z * 3.1)
            mult = max(0.32, min(1.18, g_ao * c_ao * hemi * n))
            r, g, b = c[0] * mult, c[1] * mult, c[2] * mult
            # Warm sunlit top tint
            if warm_top > 0 and up > 0.25:
                wt = (up - 0.25) * warm_top * (0.4 + 0.6 * h)
                r *= (1.0 + wt * 1.1); g *= (1.0 + wt * 0.6); b *= (1.0 - wt * 0.3)
            # Tropical moss in upward-facing crevices and near ground
            if moss > 0:
                m_noise = 0.5 + 0.5 * sin(v.co.x * 2.9 + 1.1) * cos(v.co.y * 3.3 - 0.7) * sin(v.co.z * 2.1 + 0.4)
                m_mask = max(0.0, (up - 0.15) * 1.2) * (0.45 + 0.55 * max(0.0, -cv * 2.2) + 0.5 * max(0.0, 1.0 - h * 2.8)) * m_noise
                m_amt = min(0.55, m_mask * moss)
                mr, mg, mb = hex_lin("4A6638")
                r = r * (1 - m_amt) + mr * m_amt
                g = g * (1 - m_amt) + mg * m_amt
                b = b * (1 - m_amt) + mb * m_amt
            # Wet waterline darkening + faint algae
            if wet_z is not None and v.co.z < wet_z + 0.45:
                wt = max(0.0, min(1.0, (wet_z + 0.45 - v.co.z) / 0.85))
                dark = 1.0 - wet_strength * wt
                r *= dark * 0.90; g *= dark * 0.98; b *= dark * 0.88
            # Soot / warm ember bounce around fire center (keep glowing embers vivid!)
            if soot_center is not None:
                sc = Vector(soot_center)
                d = (v.co - sc).length
                is_ember = c[0] > 0.55 and c[0] > c[2] * 3.0
                if not is_ember and d < 0.68:
                    s_amt = (1.0 - d / 0.68) ** 1.6
                    r = r * (1 - 0.32 * s_amt) + 0.42 * s_amt * max(0.0, 1.0 - d / 0.52)
                    g = g * (1 - 0.46 * s_amt) + 0.14 * s_amt * max(0.0, 1.0 - d / 0.46)
                    b = b * (1 - 0.58 * s_amt)
                elif is_ember:
                    r, g, b = min(1.0, c[0] * 1.15), min(1.0, c[1] * 1.10), c[2] * 0.85
            lp[col] = (max(0.0, min(1.0, r)), max(0.0, min(1.0, g)), max(0.0, min(1.0, b)), 1.0)
    bm.to_mesh(me)
    bm.free()
    me.update()

def normalize_color_attr(obj):
    me = obj.data
    if me.color_attributes:
        # Ensure active color attribute is named "Color" for clean glTF COLOR_0 export
        ca = me.color_attributes.get("Color") or me.color_attributes[0]
        ca.name = "Color"
        me.color_attributes.active_color = ca

def apply_weighted_normals(obj, angle_deg=38):
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    # In Blender 4.2, smooth by angle via edge sharp + smooth shading
    me = obj.data
    bm = bmesh.new(); bm.from_mesh(me)
    bm.edges.ensure_lookup_table()
    lim = math.radians(angle_deg)
    for f in bm.faces:
        f.smooth = True
    for e in bm.edges:
        if len(e.link_faces) == 2:
            ang = e.calc_face_angle(0.0)
            e.smooth = ang < lim
        else:
            e.smooth = False
    bm.to_mesh(me); bm.free(); me.update()
    try:
        mod = obj.modifiers.new("WN", "WEIGHTED_NORMAL")
        mod.keep_sharp = True
        bpy.ops.object.modifier_apply(modifier=mod.name)
    except Exception:
        pass
    obj.select_set(False)

def weld_and_bevel(obj, weld=0.001, bevel=0.02, segs=2, angle_deg=42, erode=0.0):
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    if weld > 0:
        bm = bmesh.new(); bm.from_mesh(obj.data)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=weld)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(obj.data); bm.free(); obj.data.update()
    if bevel > 0:
        mod = obj.modifiers.new("Bev", "BEVEL")
        mod.width = bevel
        mod.segments = segs
        mod.limit_method = "ANGLE"
        mod.angle_limit = math.radians(angle_deg)
        mod.use_clamp_overlap = True
        bpy.ops.object.modifier_apply(modifier=mod.name)
    if erode > 0:
        me = obj.data
        for v in me.vertices:
            c = v.co
            c.x += erode * (sin(c.y * 4.7 + c.z * 3.1) * 0.6 + cos(c.x * 8.3 - c.z * 5.2) * 0.4)
            c.y += erode * (cos(c.x * 4.3 + c.z * 3.7) * 0.6 + sin(c.y * 7.9 + c.x * 4.1) * 0.4)
            c.z += erode * 0.6 * sin(c.x * 5.1) * cos(c.y * 5.3)
        me.update()
    obj.select_set(False)

def export_glb(path, export_mats=False):
    for o in bpy.context.scene.objects:
        if o.type == "MESH":
            normalize_color_attr(o)
    bpy.ops.export_scene.gltf(
        filepath=str(path),
        export_format="GLB",
        export_yup=True,
        export_normals=True,
        export_texcoords=True,
        export_vertex_color="ACTIVE",
        export_all_vertex_colors=True,
        export_materials="EXPORT" if export_mats else "NONE",
        export_animations=False,
        export_apply=False,
    )

def make_lod(src_path, dst_path, ratio=0.45):
    reset()
    bpy.ops.import_scene.gltf(filepath=str(src_path))
    for o in list(bpy.context.scene.objects):
        if o.type != "MESH":
            continue
        if len(o.data.polygons) < 180:
            continue
        bpy.context.view_layer.objects.active = o
        mod = o.modifiers.new("Dec", "DECIMATE")
        mod.ratio = ratio
        mod.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier=mod.name)
    export_glb(dst_path)

def get_single_mesh():
    return [o for o in bpy.context.scene.objects if o.type == "MESH"][0]

def get_bbox(obj):
    xs = [v.co.x for v in obj.data.vertices]
    ys = [v.co.y for v in obj.data.vertices]
    zs = [v.co.z for v in obj.data.vertices]
    return Vector((min(xs), min(ys), min(zs))), Vector((max(xs), max(ys), max(zs)))

# ---------------------------------------------------------------------------
# 1. COLUMN — Carved weathered limestone temple column with gold & relief
# ---------------------------------------------------------------------------
def build_column():
    reset()
    bpy.ops.import_scene.gltf(filepath=str(SRC / "column.glb"))
    obj = get_single_mesh()
    mn, mx = get_bbox(obj)
    cx, cy = (mn.x + mx.x) * 0.5, (mn.y + mx.y) * 0.5
    z0, z1 = mn.z, mx.z
    H = z1 - z0
    bm = bmesh.new()
    # Stepped beveled plinth
    add_box(bm, (cx, cy, z0 + 0.14), (1.32, 1.32, 0.28), T_ASHLAR, hex_lin("DDD4BE"), bevel=0.032, segs=2)
    add_box(bm, (cx, cy, z0 + 0.36), (1.12, 1.12, 0.20), T_ROCK,   hex_lin("CFC5AE"), bevel=0.028, segs=2)
    add_box(bm, (cx, cy, z0 + 0.52), (0.98, 0.98, 0.12), T_TRIM,   hex_lin("E6D8C0"), bevel=0.018, segs=2)
    # Lower carved shaft
    add_box(bm, (cx, cy, z0 + 1.18), (0.86, 0.86, 1.22), T_ASHLAR, hex_lin("E2D9C5"), bevel=0.026, segs=2)
    # Corner engaged colonnettes (8-sided) for rich silhouette
    for sx in (-1, 1):
        for sy in (-1, 1):
            add_cyl(bm, (cx + sx*0.41, cy + sy*0.41, z0 + 0.58), (cx + sx*0.41, cy + sy*0.41, z0 + 1.78), 0.085, 0.082, 10, T_ROCK, hex_lin("C8BFA9"))
    # Mid gold & painted collar
    add_box(bm, (cx, cy, z0 + 1.84), (0.96, 0.96, 0.10), T_GOLD,   hex_lin("F5D28A"), bevel=0.016, segs=2)
    add_box(bm, (cx, cy, z0 + 2.22), (0.92, 0.92, 0.68), T_TRIM,   hex_lin("EFE2CA"), bevel=0.022, segs=2)
    # Recessed sun-relief medallions on all 4 faces
    for a in range(4):
        ang = a * pi * 0.5
        dx, dy = cos(ang) * 0.46, sin(ang) * 0.46
        add_box(bm, (cx + dx, cy + dy, z0 + 2.22), (0.06, 0.56, 0.54), T_RELIEF, hex_lin("F0E4CC"), rot=(0, 0, ang), bevel=0.012, segs=1)
    add_box(bm, (cx, cy, z0 + 2.60), (0.96, 0.96, 0.09), T_GOLD,   hex_lin("F5D28A"), bevel=0.015, segs=2)
    # Upper fluted shaft
    add_box(bm, (cx, cy, z0 + 3.02), (0.84, 0.84, 0.78), T_ASHLAR, hex_lin("E0D7C2"), bevel=0.024, segs=2)
    for a in range(4):
        ang = a * pi * 0.5
        for off in (-0.20, 0.0, 0.20):
            px = cx + cos(ang)*0.43 - sin(ang)*off
            py = cy + sin(ang)*0.43 + cos(ang)*off
            add_cyl(bm, (px, py, z0 + 2.66), (px, py, z0 + 3.36), 0.048, 0.048, 8, T_ROCK, hex_lin("CFC5AE"))
    # Stepped flaring capital
    add_box(bm, (cx, cy, z0 + 3.46), (1.02, 1.02, 0.14), T_TRIM,   hex_lin("E7DAC2"), bevel=0.020, segs=2)
    add_box(bm, (cx, cy, z0 + 3.62), (1.18, 1.18, 0.18), T_ASHLAR, hex_lin("DCD3BC"), bevel=0.026, segs=2)
    add_box(bm, (cx, cy, z0 + H - 0.10), (1.32, 1.32, 0.20), T_ROCK, hex_lin("D2C8B0"), bevel=0.030, segs=2)
    # Subtle erosion
    for v in bm.verts:
        c = v.co
        c.x += 0.011 * sin(c.y * 6.1 + c.z * 4.3)
        c.y += 0.011 * cos(c.x * 5.7 + c.z * 3.9)
        c.z += 0.006 * sin(c.x * 7.2) * cos(c.y * 6.8)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data); bm.free(); obj.data.update()
    bake_vertex_ao_and_weather(obj, ground_ao=0.38, cavity=0.34, moss=0.62, warm_top=0.10)
    apply_weighted_normals(obj, 40)
    export_glb(DST / "column.glb")
    print("  -> column.glb", len(obj.data.polygons), "faces")

# ---------------------------------------------------------------------------
# 2. FIRE — Sculpted basalt hearth stones, ash/ember bed, split charred logs
# ---------------------------------------------------------------------------
def build_fire():
    reset()
    bpy.ops.import_scene.gltf(filepath=str(SRC / "fire.glb"))
    obj = get_single_mesh()
    mn, mx = get_bbox(obj)
    z0 = mn.z
    rng = random.Random(77)
    bm = bmesh.new()
    # Recessed ash & glowing coal mound
    add_lathe(bm, (0, 0, z0 + 0.01), [
        (0.72, 0.0), (0.68, 0.05), (0.50, 0.11), (0.28, 0.15), (0.04, 0.16)
    ], 20, T_ROCK, hex_lin("8A7F76"), smooth=True, cap_bottom=True, cap_top=True)
    # Glowing inner coal disc
    add_lathe(bm, (0, 0, z0 + 0.09), [
        (0.46, 0.0), (0.34, 0.07), (0.18, 0.10), (0.03, 0.11)
    ], 16, T_LINEN, hex_lin("FF6E1A"), smooth=True, cap_bottom=False, cap_top=True)
    # Glowing ember chunks nested inside
    for i in range(22):
        a = rng.uniform(0, 2*pi); rr = rng.uniform(0.04, 0.44)
        col = rng.choice(["FF7A1F", "FFA82E", "FF4D12", "FFD04D", "E65C14"])
        add_rock(bm, (rr*cos(a), rr*sin(a), z0 + 0.13 + rng.uniform(0, 0.07)),
                 (rng.uniform(0.055, 0.105), rng.uniform(0.05, 0.095), rng.uniform(0.045, 0.075)),
                 T_LINEN, hex_lin(col), seed=200+i, subdiv=1, flatten_z=0.78)
    # 13 irregular sculpted river/limestone hearth stones (bright warm stone tint to multiply cleanly with rock tile)
    n_stones = 13
    for i in range(n_stones):
        a = (i / n_stones) * 2 * pi + rng.uniform(-0.08, 0.08)
        rr = 0.72 + rng.uniform(-0.06, 0.07)
        rx = rng.uniform(0.20, 0.27)
        ry = rng.uniform(0.16, 0.22)
        rz = rng.uniform(0.18, 0.26)
        tone = rng.choice(["EAE0D0", "DDD2C0", "F2E8D8", "CFC4B2", "E2D6C4"])
        add_rock(bm, (rr*cos(a), rr*sin(a), z0 + rz*0.36), (rx, ry, rz),
                 T_ROCK, hex_lin(tone), seed=300+i, subdiv=2, flatten_z=0.72,
                 rot=(rng.uniform(-0.2,0.2), rng.uniform(-0.2,0.2), a + rng.uniform(-0.5,0.5)))
    # Outer small pebbles
    for i in range(10):
        a = rng.uniform(0, 2*pi); rr = rng.uniform(0.86, 0.98)
        add_rock(bm, (rr*cos(a), rr*sin(a), z0 + 0.04), (0.08, 0.06, 0.05),
                 T_ROCK, hex_lin("DCD2C2"), seed=400+i, subdiv=1, flatten_z=0.6)
    # 9 split firewood logs in natural teepee + cross base (warm timber multiplying wood tile)
    for i in range(3):
        a = i * (2*pi/3) + 0.3
        p0 = (0.48*cos(a), 0.48*sin(a), z0 + 0.12)
        p1 = (-0.42*cos(a+0.25), -0.42*sin(a+0.25), z0 + 0.17)
        add_cyl(bm, p0, p1, 0.078, 0.064, 10, T_WOOD_H, hex_lin("D2A67D"), rings=4)
    for i in range(6):
        a = (i / 6) * 2 * pi + rng.uniform(-0.18, 0.18)
        p0 = (0.46*cos(a), 0.46*sin(a), z0 + 0.13)
        p1 = (0.08*cos(a+0.4), 0.08*sin(a+0.4), z0 + 0.62 + rng.uniform(-0.08, 0.10))
        add_cyl(bm, p0, p1, 0.070, 0.046, 10, T_WOOD_V, hex_lin("DEB287"), rings=5)
    # Small kindling sticks
    for i in range(7):
        a = rng.uniform(0, 2*pi)
        add_cyl(bm, (0.36*cos(a), 0.36*sin(a), z0+0.14), (0.05*cos(a+0.6), 0.05*sin(a+0.6), z0+0.46), 0.024, 0.015, 6, T_WOOD_V, hex_lin("C4956C"))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data); bm.free(); obj.data.update()
    bake_vertex_ao_and_weather(obj, ground_ao=0.35, cavity=0.28, soot_center=(0, 0, z0 + 0.16), warm_top=0.05)
    apply_weighted_normals(obj, 46)
    print("  -> fire.glb", len(obj.data.polygons), "faces")
    export_glb(DST / "fire.glb")
    make_lod(DST / "fire.glb", DST / "fire-lod.glb", 0.45)

# ---------------------------------------------------------------------------
# 3. PIER — Weathered timber plank jetty with cross-braces, ropes & lantern
# ---------------------------------------------------------------------------
def build_pier():
    reset()
    bpy.ops.import_scene.gltf(filepath=str(SRC / "pier.glb"))
    obj = get_single_mesh()
    mn, mx = get_bbox(obj)
    x0, x1 = mn.x, mx.x
    y0, y1 = mn.y, mx.y
    z0, z1 = mn.z, mx.z
    cy = (y0 + y1) * 0.5
    deck_z = z1 - 1.15  # deck sits ~1.15m below top of bollards in original pier
    # Inspect original deck height from horizontal faces
    hz = [v.co.z for v in obj.data.vertices if v.co.z > z0 + 1.5 and v.co.z < z1 - 0.5]
    if hz:
        deck_z = sorted(hz)[int(len(hz) * 0.72)]
    width = (y1 - y0) * 0.88
    length = x1 - x0
    rng = random.Random(109)
    bm = bmesh.new()

    # Longitudinal stringer beams under deck
    for sy in (-0.42, 0.0, 0.42):
        add_box(bm, ((x0+x1)*0.5, cy + sy*width, deck_z - 0.14), (length * 0.99, 0.20, 0.22),
                T_WOOD_H, hex_lin("D8BE9A"), bevel=0.018, segs=1)

    # Individual weathered chamfered deck planks (sun-bleached warm oak)
    n_planks = 48
    pw = length / n_planks
    for i in range(n_planks):
        px = x0 + (i + 0.5) * pw
        tone = rng.choice(["F5E4C8", "EAD6B6", "FCECD2", "DFC9A6", "F0DEC0"])
        dz = rng.uniform(-0.012, 0.014)
        tilt = (rng.uniform(-0.015, 0.015), rng.uniform(-0.012, 0.012), rng.uniform(-0.018, 0.018))
        plen = width * rng.uniform(0.95, 1.03)
        add_box(bm, (px, cy + rng.uniform(-0.03, 0.03), deck_z + dz), (pw * 0.88, plen, 0.075),
                T_WOOD_V, hex_lin(tone), rot=tilt, bevel=0.010, segs=1)

    # Heavy cylindrical pilings + rope-wrapped bollards + diagonal cross-braces
    n_bents = 7
    post_xs = [x0 + 0.55 + i * (length - 1.1) / (n_bents - 1) for i in range(n_bents)]
    for bi, px in enumerate(post_xs):
        for sy in (-1, 1):
            py = cy + sy * (width * 0.48)
            top_h = deck_z + (1.05 if bi % 2 == 0 else 0.82) + rng.uniform(-0.05, 0.08)
            lean_x = rng.uniform(-0.04, 0.04); lean_y = rng.uniform(-0.04, 0.04)
            add_cyl(bm, (px + lean_x, py + lean_y, z0), (px, py, top_h), 0.17, 0.145, 12, T_WOOD_V, hex_lin("E6CCA6"), rings=4)
            # Beveled wood cap
            add_cyl(bm, (px, py, top_h), (px, py, top_h + 0.05), 0.155, 0.12, 12, T_WOOD_H, hex_lin("D2B48C"))
            # Rope wrap collar on bollard
            for wr in range(3):
                wz = deck_z + 0.42 + wr * 0.055
                add_lathe(bm, (px, py, wz), [(0.165, -0.022), (0.178, 0.0), (0.165, 0.022)], 12, T_LEATHER, hex_lin("F2DCB4"), cap_bottom=False, cap_top=False)
        # Cross-head beam
        add_box(bm, (px, cy, deck_z - 0.30), (0.20, width * 1.06, 0.18), T_WOOD_H, hex_lin("D2B48C"), bevel=0.016, segs=1)
        # Diagonal X-brace under deck
        if bi < n_bents:
            add_cyl(bm, (px, cy - width*0.46, z0 + 0.65), (px, cy + width*0.46, deck_z - 0.30), 0.065, 0.065, 7, T_WOOD_V, hex_lin("C9AA82"))
            add_cyl(bm, (px, cy + width*0.46, z0 + 0.65), (px, cy - width*0.46, deck_z - 0.30), 0.065, 0.065, 7, T_WOOD_V, hex_lin("C9AA82"))

    # Sagging catenary hemp guardrail ropes along both sides
    for sy in (-1, 1):
        py = cy + sy * (width * 0.48)
        for bi in range(n_bents - 1):
            xa, xb = post_xs[bi], post_xs[bi + 1]
            pts = []
            for s in range(9):
                t = s / 8
                sag = 0.24 * 4 * t * (1 - t)
                pts.append((xa + (xb - xa) * t, py, deck_z + 0.68 - sag))
            add_tube_path(bm, pts, 0.032, 6, T_LEATHER, hex_lin("DEC192"))

    # Coiled mooring rope & cargo barrel near jetty end
    add_rope_coil(bm, (x1 - 1.5, cy - width * 0.28, deck_z + 0.04), r=0.30, turns=3, tube_r=0.03)
    add_barrel(bm, (x1 - 2.3, cy + width * 0.24, deck_z + 0.04), r=0.25, h=0.66, segs=12)
    # Lantern post at far end
    lx, ly = x1 - 0.55, cy + width * 0.48
    add_cyl(bm, (lx, ly, deck_z + 0.9), (lx, ly, deck_z + 2.35), 0.085, 0.065, 9, T_WOOD_V, hex_lin("8A6A4A"))
    add_cyl(bm, (lx, ly, deck_z + 2.28), (lx, ly - 0.48, deck_z + 2.22), 0.04, 0.035, 7, T_STEEL, hex_lin("4A4E52"))
    add_lathe(bm, (lx, ly - 0.46, deck_z + 1.88), [(0.08, 0), (0.12, 0.06), (0.12, 0.24), (0.06, 0.32)], 8, T_GOLD, hex_lin("FFC96B"), cap_bottom=True, cap_top=True)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data); bm.free(); obj.data.update()
    bake_vertex_ao_and_weather(obj, ground_ao=0.22, cavity=0.24, wet_z=z0 + 1.15, wet_strength=0.45, warm_top=0.12)
    apply_weighted_normals(obj, 42)
    export_glb(DST / "pier.glb")
    print("  -> pier.glb", len(obj.data.polygons), "faces")

# ---------------------------------------------------------------------------
# 4. BOHIO — Enrich traditional roundhouse with lush layered palm-thatch tiers
# ---------------------------------------------------------------------------
def build_bohio():
    reset()
    bpy.ops.import_scene.gltf(filepath=str(SRC / "bohio.glb"))
    obj = get_single_mesh()
    mn, mx = get_bbox(obj)
    cx, cy = (mn.x + mx.x) * 0.5, (mn.y + mx.y) * 0.5
    z0, z1 = mn.z, mx.z
    weld_and_bevel(obj, weld=0.002, bevel=0.015, segs=1, angle_deg=48, erode=0.012)
    bm = bmesh.new(); bm.from_mesh(obj.data)
    uv, col = ensure_layers(bm)
    # Warm up existing wall/roof vertex colors slightly and remap washed-out (0,0) vertical wall faces to reed/wood
    for f in bm.faces:
        # check average uv
        au = sum(lp[uv].uv.x for lp in f.loops) / len(f.loops)
        av = sum(lp[uv].uv.y for lp in f.loops) / len(f.loops)
        row = int(min(3, max(0, (1.0 - av) * 4)))
        cl = int(min(3, max(0, au * 4)))
        if (row, cl) == (0, 0):
            fz = sum(lp.vert.co.z for lp in f.loops) / len(f.loops)
            if fz < z0 + 0.45:
                set_face_tile_and_color(f, uv, col, T_ASHLAR, hex_lin("C9BEA6"))
            elif fz < z0 + 3.0:
                set_face_tile_and_color(f, uv, col, T_WOOD_V, hex_lin("B08B62"))
            else:
                set_face_tile_and_color(f, uv, col, T_THATCH, hex_lin("D9BC84"))

    rng = random.Random(313)
    # 5 overlapping scalloped palm-thatch roof skirt tiers
    tiers = [
        (3.98, 2.58, 3.30, 3.72, 40),
        (3.48, 3.45, 2.70, 4.55, 36),
        (2.85, 4.30, 1.95, 5.45, 32),
        (2.08, 5.20, 1.08, 6.42, 26),
        (1.18, 6.20, 0.22, 7.38, 20),
    ]
    for ti, (r_bot, z_bot, r_top, z_top, segs) in enumerate(tiers):
        r_bot_v = []; r_mid_v = []; r_top_v = []
        for s in range(segs):
            a = 2 * pi * s / segs
            jag = 0.14 * sin(s * 3.7 + ti * 1.9) + rng.uniform(-0.09, 0.09)
            droop = -0.16 * (0.5 + 0.5 * cos(s * 5.1 + ti)) + rng.uniform(-0.07, 0.04)
            r_bot_v.append(bm.verts.new((cx + (r_bot + jag) * cos(a), cy + (r_bot + jag) * sin(a), z0 + z_bot + droop)))
            rm = (r_bot + r_top) * 0.5 + 0.08
            zm = (z_bot + z_top) * 0.5 + 0.06
            r_mid_v.append(bm.verts.new((cx + rm * cos(a), cy + rm * sin(a), z0 + zm)))
            r_top_v.append(bm.verts.new((cx + r_top * cos(a), cy + r_top * sin(a), z0 + z_top)))
        tone = hex_lin(["F5E3C2", "EDD8B2", "F9EBD0", "E8D2AA", "F2DFBC"][ti])
        for s in range(segs):
            sn = (s + 1) % segs
            for r0, r1, v0, v1, sh in ((r_bot_v, r_mid_v, 0.0, 0.5, 0.86), (r_mid_v, r_top_v, 0.5, 1.0, 1.04)):
                f = bm.faces.new((r0[s], r0[sn], r1[sn], r1[s]))
                f.smooth = True
                for k, lp in enumerate(f.loops):
                    fu = (s + (1 if k in (1, 2) else 0)) / 4.0
                    fu = fu - math.floor(fu)
                    fv = v0 if k in (0, 1) else v1
                    lp[uv].uv = tile_uv(T_THATCH, fu, fv)
                    lp[col] = (tone[0]*sh, tone[1]*sh, tone[2]*sh, 1.0)
    # Woven conical ridge-cap finial + carved collar
    add_lathe(bm, (cx, cy, z0 + 7.12), [(0.34, 0.0), (0.28, 0.24), (0.14, 0.48), (0.04, 0.62)], 12, T_TRIM, hex_lin("E0C493"), cap_top=True)
    # 12 sturdy hardwood perimeter posts (keeping doorway arc clear)
    for i in range(12):
        a = i * (2 * pi / 12) + 0.13
        px, py = cx + 2.72 * cos(a), cy + 2.72 * sin(a)
        # Keep front-right doorway arc completely clear (around 4.9..6.0 rad and -1.4..-0.2)
        if 4.75 < a < 6.05 or a < 0.08:
            continue
        add_cyl(bm, (px, py, z0), (px, py, z0 + 2.78), 0.115, 0.095, 9, T_WOOD_V, hex_lin("DEC09A"))
        # Rope lashing near top
        add_lathe(bm, (px, py, z0 + 2.48), [(0.115, -0.05), (0.128, 0.0), (0.115, 0.05)], 9, T_LEATHER, hex_lin("F2DCB4"), cap_bottom=False, cap_top=False)
    # Low stone foundation curb stones (leaving doorway wide open)
    for i in range(18):
        a = i * (2 * pi / 18)
        if 4.70 < a < 6.10 or a < 0.10:
            continue
        add_box(bm, (cx + 2.86*cos(a), cy + 2.86*sin(a), z0 + 0.12), (0.34, 0.86, 0.24),
                T_ASHLAR, hex_lin("EAE0CC"), rot=(0, 0, a), bevel=0.025, segs=1)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data); bm.free(); obj.data.update()
    bake_vertex_ao_and_weather(obj, ground_ao=0.24, cavity=0.22, moss=0.14, warm_top=0.16)
    apply_weighted_normals(obj, 48)
    print("  -> bohio.glb", len(obj.data.polygons), "faces")
    export_glb(DST / "bohio.glb")
    make_lod(DST / "bohio.glb", DST / "bohio-lod.glb", 0.48)

# ---------------------------------------------------------------------------
# 5. TEMPLE — Beveled eroded stepped pyramid with reliefs, gold trim & braziers
# ---------------------------------------------------------------------------
def build_temple():
    reset()
    bpy.ops.import_scene.gltf(filepath=str(SRC / "temple.glb"))
    obj = get_single_mesh()
    mn, mx = get_bbox(obj)
    cx, cy = (mn.x + mx.x) * 0.5, (mn.y + mx.y) * 0.5
    z0, z1 = mn.z, mx.z
    weld_and_bevel(obj, weld=0.003, bevel=0.055, segs=2, angle_deg=44, erode=0.028)
    bm = bmesh.new(); bm.from_mesh(obj.data)
    uv, col = ensure_layers(bm)
    # Remap any plain (0,0) stone faces to rich ashlar/rock and preserve trim/relief
    for f in bm.faces:
        au = sum(lp[uv].uv.x for lp in f.loops) / len(f.loops)
        av = sum(lp[uv].uv.y for lp in f.loops) / len(f.loops)
        row = int(min(3, max(0, (1.0 - av) * 4)))
        cl = int(min(3, max(0, au * 4)))
        if (row, cl) == (0, 0):
            fz = sum(lp.vert.co.z for lp in f.loops) / len(f.loops)
            set_face_tile_and_color(f, uv, col, T_ASHLAR if fz < z1 * 0.72 else T_ROCK, hex_lin("DED3BC"))
    # Compute true sanctuary center from upper roof vertices (excludes protruding front staircase!)
    top_vs = [v.co for v in bm.verts if v.co.z > z0 + (z1 - z0) * 0.72]
    scx = sum(v.x for v in top_vs) / len(top_vs) if top_vs else cx
    scy = sum(v.y for v in top_vs) / len(top_vs) if top_vs else cy
    # Compute top terrace height from horizontal band around 48-60% height
    mid_vs = [v.co.z for v in bm.verts if z0 + (z1-z0)*0.48 < v.co.z < z0 + (z1-z0)*0.60 and abs(v.co.x - scx) > 3.0]
    terrace_z = max(mid_vs) if mid_vs else z0 + (z1 - z0) * 0.52
    # Add 4 stepped stone brazier pedestals flush on the upper terrace corners
    for sx in (-1, 1):
        for sy in (-1, 1):
            bx, by = scx + sx * 3.55, scy + sy * 3.55
            add_box(bm, (bx, by, terrace_z + 0.28), (0.86, 0.86, 0.56), T_ASHLAR, hex_lin("E8DEC8"), bevel=0.035, segs=2)
            add_lathe(bm, (bx, by, terrace_z + 0.56), [(0.34, 0), (0.48, 0.20), (0.54, 0.36), (0.42, 0.40)], 12, T_GOLD, hex_lin("F0C978"), cap_bottom=True)
            add_lathe(bm, (bx, by, terrace_z + 0.86), [(0.36, 0), (0.20, 0.08), (0.04, 0.10)], 10, T_LINEN, hex_lin("FF7A22"), cap_top=True)
    # Two grand guardian braziers flanking the base of the staircase
    stair_y = mn.y + 1.15
    for sx in (-1, 1):
        bx = scx + sx * 2.55
        add_box(bm, (bx, stair_y, z0 + 0.42), (1.05, 1.05, 0.84), T_ASHLAR, hex_lin("E5DBC4"), bevel=0.04, segs=2)
        add_box(bm, (bx, stair_y, z0 + 0.90), (0.88, 0.88, 0.14), T_TRIM, hex_lin("F0DFC0"), bevel=0.02, segs=1)
        add_lathe(bm, (bx, stair_y, z0 + 0.97), [(0.36, 0), (0.52, 0.22), (0.58, 0.38), (0.44, 0.42)], 12, T_GOLD, hex_lin("F0C978"), cap_bottom=True)
        add_lathe(bm, (bx, stair_y, z0 + 1.28), [(0.38, 0), (0.20, 0.08), (0.04, 0.10)], 10, T_LINEN, hex_lin("FF7A22"), cap_top=True)
    # Gold cornice & carved trim centered squarely on the sanctuary roof comb
    roof_vs = [v.co for v in bm.verts if v.co.z > z1 - 1.6]
    rcx = sum(v.x for v in roof_vs) / len(roof_vs) if roof_vs else scx
    rcy = sum(v.y for v in roof_vs) / len(roof_vs) if roof_vs else scy
    add_box(bm, (rcx, rcy, z1 - 1.15), (2.55, 2.55, 0.22), T_TRIM, hex_lin("F2E2C2"), bevel=0.028, segs=2)
    add_box(bm, (rcx, rcy, z1 - 0.12), (2.15, 2.15, 0.18), T_GOLD, hex_lin("F5D07E"), bevel=0.024, segs=2)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data); bm.free(); obj.data.update()
    bake_vertex_ao_and_weather(obj, ground_ao=0.40, cavity=0.35, moss=0.68, warm_top=0.14)
    apply_weighted_normals(obj, 42)
    export_glb(DST / "temple.glb")
    print("  -> temple.glb", len(obj.data.polygons), "faces")

# ---------------------------------------------------------------------------
# 6. STALL — Rich tropical market stall with woven awning, baskets, jars, fruit
# ---------------------------------------------------------------------------
def build_stall():
    reset()
    bpy.ops.import_scene.gltf(filepath=str(SRC / "stall.glb"))
    obj = get_single_mesh()
    mn, mx = get_bbox(obj)
    cx, cy = (mn.x + mx.x) * 0.5, (mn.y + mx.y) * 0.5
    z0, z1 = mn.z, mx.z
    weld_and_bevel(obj, weld=0.002, bevel=0.012, segs=1, angle_deg=45)
    bm = bmesh.new(); bm.from_mesh(obj.data)
    uv, col = ensure_layers(bm)
    # Only remap NEUTRAL white (0,0) faces — preserve vibrant colored tropical fruit & pennant flags!
    for f in bm.faces:
        au = sum(lp[uv].uv.x for lp in f.loops) / len(f.loops)
        av = sum(lp[uv].uv.y for lp in f.loops) / len(f.loops)
        row = int(min(3, max(0, (1.0 - av) * 4)))
        cl = int(min(3, max(0, au * 4)))
        c0 = f.loops[0][col]
        is_neutral = (c0[0] > 0.70 and abs(c0[0]-c0[1]) < 0.06 and abs(c0[0]-c0[2]) < 0.06)
        if (row, cl) == (0, 0) and is_neutral:
            fz = sum(lp.vert.co.z for lp in f.loops) / len(f.loops)
            if fz > z0 + 2.25:
                set_face_tile_and_color(f, uv, col, T_TEXTILE, hex_lin("F8EAD4"))
            elif fz > z0 + 0.05:
                set_face_tile_and_color(f, uv, col, T_WOOD_H, hex_lin("EAD0AC"))
    # Warm terracotta amphora jars beside stall
    for jx, jy, sc in ((cx - 1.82, cy + 0.58, 1.0), (cx - 1.44, cy + 0.88, 0.76), (cx + 1.82, cy + 0.58, 0.88)):
        prof = [(0.14*sc, 0), (0.28*sc, 0.22*sc), (0.30*sc, 0.44*sc), (0.14*sc, 0.68*sc), (0.18*sc, 0.78*sc), (0.15*sc, 0.80*sc)]
        add_lathe(bm, (jx, jy, z0), prof, 14, T_LINEN, hex_lin("C96B42"), smooth=True, cap_bottom=True)
        # Painted turquoise/gold neck band
        add_lathe(bm, (jx, jy, z0), [(0.24*sc, 0.50*sc), (0.20*sc, 0.58*sc)], 14, T_TRIM, hex_lin("F0DFC0"), cap_bottom=False, cap_top=False)
    # Woven baskets with sculpted tropical fruit clearly in front of the counter
    rng = random.Random(515)
    for bx, by, fcols in [
        (cx - 0.88, cy - 1.42, ["FFA82E", "F26D24", "FFD03B"]),
        (cx + 0.08, cy - 1.48, ["7DC436", "9AE044", "62A328"]),
        (cx + 1.02, cy - 1.38, ["E8522A", "FFA838", "D93C24"]),
    ]:
        add_lathe(bm, (bx, by, z0), [(0.22, 0), (0.32, 0.22), (0.34, 0.34), (0.30, 0.35)], 14, T_REED, hex_lin("F2DCBA"), cap_bottom=True)
        for fi in range(7):
            a = fi * 2.1 + rng.uniform(-0.3, 0.3)
            rr = rng.uniform(0.0, 0.19)
            add_rock(bm, (bx + rr*cos(a), by + rr*sin(a), z0 + 0.33 + rng.uniform(0, 0.09)),
                     (0.085, 0.075, 0.075), T_LINEN, hex_lin(rng.choice(fcols)), seed=600+fi, subdiv=1, flatten_z=0.92)
    # Wooden supply crate
    add_box(bm, (cx + 1.65, cy - 0.65, z0 + 0.28), (0.64, 0.52, 0.56), T_WOOD_H, hex_lin("B99266"), rot=(0, 0, 0.28), bevel=0.018, segs=1)
    # Decorative hanging woven runner draped over counter front
    add_box(bm, (cx, cy - 0.55, z0 + 0.66), (1.35, 0.04, 0.68), T_TEXTILE, hex_lin("F5E2C6"), bevel=0.008, segs=1)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data); bm.free(); obj.data.update()
    bake_vertex_ao_and_weather(obj, ground_ao=0.34, cavity=0.26, warm_top=0.12)
    apply_weighted_normals(obj, 44)
    print("  -> stall.glb", len(obj.data.polygons), "faces")
    export_glb(DST / "stall.glb")
    make_lod(DST / "stall.glb", DST / "stall-lod.glb", 0.48)

# ---------------------------------------------------------------------------
# 7. CANOE — Sleek carved cedar dugout with ribs, paddles, woven mat & rope
# ---------------------------------------------------------------------------
def build_canoe():
    reset()
    bpy.ops.import_scene.gltf(filepath=str(SRC / "canoe.glb"))
    obj = get_single_mesh()
    mn, mx = get_bbox(obj)
    cx, cy = (mn.x + mx.x) * 0.5, (mn.y + mx.y) * 0.5
    z0, z1 = mn.z, mx.z
    # Weld + crease sharp edges + 1-level subsurf for sleek organic hull curves
    bm = bmesh.new(); bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.001)
    crease = bm.edges.layers.float.new("crease_edge")
    for e in bm.edges:
        if len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(52):
            e[crease] = 0.85
    bm.to_mesh(obj.data); bm.free(); obj.data.update()
    bpy.context.view_layer.objects.active = obj
    sub = obj.modifiers.new("Sub", "SUBSURF"); sub.levels = 1; sub.render_levels = 1
    bpy.ops.object.modifier_apply(modifier=sub.name)

    bm = bmesh.new(); bm.from_mesh(obj.data)
    uv, col = ensure_layers(bm)
    # Remap washed-out (0,0) hull to warm carved cedar wood & trim
    for f in bm.faces:
        au = sum(lp[uv].uv.x for lp in f.loops) / len(f.loops)
        av = sum(lp[uv].uv.y for lp in f.loops) / len(f.loops)
        row = int(min(3, max(0, (1.0 - av) * 4)))
        cl = int(min(3, max(0, au * 4)))
        if (row, cl) == (0, 0):
            c0 = f.loops[0][col]
            if c0[0] > 0.65 and abs(c0[0]-c0[2]) < 0.08:
                fz = sum(lp.vert.co.z for lp in f.loops) / len(f.loops)
                if fz > z0 + (z1 - z0) * 0.62:
                    set_face_tile_and_color(f, uv, col, T_TRIM, hex_lin("F4E2C2"))
                else:
                    set_face_tile_and_color(f, uv, col, T_WOOD_H, hex_lin("F0D5B2"))
    # Two carved wooden paddles resting inside
    for side, yaw in ((-0.32, 0.22), (0.28, -0.18)):
        py = cy + (0.6 if side < 0 else -0.6)
        p0 = (cx + side - 0.15*sin(yaw), py - 0.95, z0 + 0.56)
        p1 = (cx + side + 0.15*sin(yaw), py + 0.95, z0 + 0.60)
        add_cyl(bm, p0, p1, 0.024, 0.022, 8, T_WOOD_V, hex_lin("B98454"))
        add_box(bm, (p1[0], p1[1] + 0.26, p1[2]), (0.16, 0.56, 0.028), T_WOOD_H, hex_lin("9F6B3E"), rot=(0, 0.1, yaw), bevel=0.008, segs=1)
    # Coiled mooring rope at bow & woven mat in center
    add_rope_coil(bm, (cx, cy + (mx.y - cy) * 0.55, z0 + 0.34), r=0.20, turns=3, tube_r=0.022)
    add_box(bm, (cx, cy, z0 + 0.24), (0.72, 1.35, 0.03), T_TEXTILE, hex_lin("E8CFA8"), bevel=0.006, segs=1)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data); bm.free(); obj.data.update()
    bake_vertex_ao_and_weather(obj, ground_ao=0.18, cavity=0.22, wet_z=z0 + 0.20, wet_strength=0.26, warm_top=0.14)
    apply_weighted_normals(obj, 48)
    export_glb(DST / "canoe.glb")
    print("  -> canoe.glb", len(obj.data.polygons), "faces")

# ---------------------------------------------------------------------------
# 8. LAUNCH — Smooth clinker boat with barrel, rope, brass prow, tiller & flag
# ---------------------------------------------------------------------------
def build_launch():
    reset()
    bpy.ops.import_scene.gltf(filepath=str(SRC / "launch.glb"))
    obj = get_single_mesh()
    mn, mx = get_bbox(obj)
    cx, cy = (mn.x + mx.x) * 0.5, (mn.y + mx.y) * 0.5
    z0, z1 = mn.z, mx.z
    bm = bmesh.new(); bm.from_mesh(obj.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.001)
    crease = bm.edges.layers.float.new("crease_edge")
    for e in bm.edges:
        if len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(50):
            e[crease] = 0.88
    bm.to_mesh(obj.data); bm.free(); obj.data.update()
    bpy.context.view_layer.objects.active = obj
    sub = obj.modifiers.new("Sub", "SUBSURF"); sub.levels = 1; sub.render_levels = 1
    bpy.ops.object.modifier_apply(modifier=sub.name)

    bm = bmesh.new(); bm.from_mesh(obj.data)
    uv, col = ensure_layers(bm)
    for f in bm.faces:
        au = sum(lp[uv].uv.x for lp in f.loops) / len(f.loops)
        av = sum(lp[uv].uv.y for lp in f.loops) / len(f.loops)
        row = int(min(3, max(0, (1.0 - av) * 4)))
        cl = int(min(3, max(0, au * 4)))
        if (row, cl) == (0, 0):
            c0 = f.loops[0][col]
            if c0[0] > 0.65 and abs(c0[0]-c0[2]) < 0.08:
                fz = sum(lp.vert.co.z for lp in f.loops) / len(f.loops)
                if fz <= z0 + 2.2:
                    set_face_tile_and_color(f, uv, col, T_WOOD_H, hex_lin("F0D8B8"))
    # Supply barrel & coiled rope & wooden rudder/tiller
    add_barrel(bm, (cx - 0.35, cy + 1.35, z0 + 0.38), r=0.22, h=0.56, segs=12)
    add_rope_coil(bm, (cx + 0.32, cy + 1.85, z0 + 0.38), r=0.22, turns=3, tube_r=0.024)
    add_box(bm, (cx, mn.y - 0.12, z0 + 0.55), (0.09, 0.42, 0.95), T_WOOD_V, hex_lin("E6C9A2"), bevel=0.015, segs=1)
    add_cyl(bm, (cx, mn.y - 0.05, z0 + 1.02), (cx, mn.y + 0.95, z0 + 1.12), 0.036, 0.028, 8, T_WOOD_H, hex_lin("EBD0AC"))
    # Brass prow cap
    add_box(bm, (cx, mx.y - 0.06, z0 + 1.30), (0.14, 0.22, 0.36), T_GOLD, hex_lin("EFC878"), bevel=0.02, segs=1)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data); bm.free(); obj.data.update()
    bake_vertex_ao_and_weather(obj, ground_ao=0.18, cavity=0.22, wet_z=z0 + 0.24, wet_strength=0.28, warm_top=0.14)
    apply_weighted_normals(obj, 46)
    export_glb(DST / "launch.glb")
    print("  -> launch.glb", len(obj.data.polygons), "faces")

# ---------------------------------------------------------------------------
# 9. CARAVEL — Rich timber hull, deck barrels, stern lantern, gold trim, AO
# ---------------------------------------------------------------------------
def build_caravel():
    reset()
    bpy.ops.import_scene.gltf(filepath=str(SRC / "caravel.glb"))
    obj = get_single_mesh()
    mn, mx = get_bbox(obj)
    cx, cy = (mn.x + mx.x) * 0.5, (mn.y + mx.y) * 0.5
    z0, z1 = mn.z, mx.z
    # Weld carefully & subtle bevel on timber edges
    weld_and_bevel(obj, weld=0.002, bevel=0.022, segs=1, angle_deg=55)
    bm = bmesh.new(); bm.from_mesh(obj.data)
    uv, col = ensure_layers(bm)
    # Remap plain white (0,0) hull/deck/mast regions (keep sails crisp cream/cross!)
    for f in bm.faces:
        au = sum(lp[uv].uv.x for lp in f.loops) / len(f.loops)
        av = sum(lp[uv].uv.y for lp in f.loops) / len(f.loops)
        row = int(min(3, max(0, (1.0 - av) * 4)))
        cl = int(min(3, max(0, au * 4)))
        fz = sum(lp.vert.co.z for lp in f.loops) / len(f.loops)
        # Check existing vertex color brightness — preserve colored flags/trim
        c0 = f.loops[0][col]
        is_neutral_white = (c0[0] > 0.72 and c0[1] > 0.72 and c0[2] > 0.72 and abs(c0[0]-c0[2]) < 0.08)
        if (row, cl) == (0, 0) and is_neutral_white:
            if fz < z0 + 6.4:
                # Hull & deck planks
                set_face_tile_and_color(f, uv, col, T_WOOD_H, hex_lin("A6784E") if fz > z0 + 1.8 else hex_lin("5A3E28"))
            elif fz > z0 + 6.4 and abs(f.normal.z) < 0.45:
                # Masts/yards/sails
                area = f.calc_area()
                if area > 0.35:
                    set_face_tile_and_color(f, uv, col, T_SAIL, hex_lin("F4E9D2"))
                else:
                    set_face_tile_and_color(f, uv, col, T_WOOD_V, hex_lin("9B7048"))
    # Add deck cargo barrels & rope coils on main deck
    deck_z = z0 + 3.45
    for bx, by in ((cx - 1.45, cy - 2.2), (cx - 1.0, cy - 2.65), (cx + 1.35, cy + 1.4), (cx + 1.1, cy + 1.95)):
        add_barrel(bm, (bx, by, deck_z), r=0.34, h=0.88, segs=12)
    add_rope_coil(bm, (cx + 1.35, cy - 1.6, deck_z), r=0.44, turns=4, tube_r=0.042)
    add_rope_coil(bm, (cx - 1.25, cy + 2.8, deck_z), r=0.38, turns=3, tube_r=0.038)
    # Ornate brass stern lantern on poop deck
    stern_y = mn.y + 1.1
    stern_z = z0 + 6.9
    add_cyl(bm, (cx, stern_y, stern_z - 0.5), (cx, stern_y, stern_z + 0.55), 0.10, 0.08, 8, T_STEEL, hex_lin("4C5055"))
    add_lathe(bm, (cx, stern_y, stern_z + 0.52), [(0.18, 0), (0.34, 0.18), (0.36, 0.62), (0.18, 0.88), (0.05, 1.05)], 8, T_GOLD, hex_lin("FFD074"), cap_bottom=True, cap_top=True)
    # Carved gold stern gallery rails
    for sz_off in (5.2, 6.2):
        add_box(bm, (cx, mn.y + 0.55, z0 + sz_off), (3.6, 0.18, 0.22), T_GOLD, hex_lin("E8BE68"), bevel=0.025, segs=1)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(obj.data); bm.free(); obj.data.update()
    bake_vertex_ao_and_weather(obj, ground_ao=0.22, cavity=0.28, wet_z=z0 + 1.65, wet_strength=0.48, warm_top=0.10)
    apply_weighted_normals(obj, 44)
    print("  -> caravel.glb", len(obj.data.polygons), "faces")
    export_glb(DST / "caravel.glb")
    make_lod(DST / "caravel.glb", DST / "caravel-lod.glb", 0.42)

# ---------------------------------------------------------------------------
# 10. CHARACTERS — amana, villager, expedition (preserve ALL nodes & pivots!)
# ---------------------------------------------------------------------------
def build_character(name):
    reset()
    bpy.ops.import_scene.gltf(filepath=str(SRC / f"{name}.glb"))
    objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    for o in objs:
        n = o.name
        is_limb = n.startswith(("Arm", "Leg", "Hand", "Foot"))
        is_low = len(o.data.polygons) < 900
        # Weld duplicate seam verts gently and crease crisp garment/armor borders
        bm = bmesh.new(); bm.from_mesh(o.data)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.0004)
        crease = bm.edges.layers.float.new("crease_edge")
        ang_lim = math.radians(58 if name == "expedition" else 64)
        for e in bm.edges:
            if len(e.link_faces) == 2 and e.calc_face_angle(0) > ang_lim:
                e[crease] = 0.82
        bm.to_mesh(o.data); bm.free(); o.data.update()

        # Subdivide low-poly parts for smooth anatomical silhouettes & silky elbow/knee bends
        do_sub = False
        if name in ("villager", "expedition"):
            do_sub = True
        elif name == "amana" and n in ("ArmL", "ArmR", "LegL", "LegR"):
            do_sub = True
        if do_sub:
            bpy.context.view_layer.objects.active = o
            sub = o.modifiers.new("Sub", "SUBSURF")
            sub.levels = 1
            sub.render_levels = 1
            bpy.ops.object.modifier_apply(modifier=sub.name)

        # Gentle organic cloth fold sculpt on torso/cape (very subtle to preserve rig shape)
        if n == "Torso":
            me = o.data
            for v in me.vertices:
                c = v.co
                # Soft drape on lower tunic/apron/cape
                if c.z < -0.05:
                    fold = 0.008 * sin(c.x * 28.0 + c.z * 8.0) * min(1.0, abs(c.z) * 2.5)
                    c.y += fold
            me.update()

        # Remap expedition's neutral metallic helmet/pauldron/cuirass faces to hammered steel tile
        if name == "expedition" and n in ("Head", "ArmL", "ArmR", "Torso"):
            bm = bmesh.new(); bm.from_mesh(o.data)
            uv, col = ensure_layers(bm)
            for f in bm.faces:
                c0 = f.loops[0][col]
                au = sum(lp[uv].uv.x for lp in f.loops) / len(f.loops)
                av = sum(lp[uv].uv.y for lp in f.loops) / len(f.loops)
                row = int(min(3, max(0, (1.0 - av) * 4)))
                cl = int(min(3, max(0, au * 4)))
                if (row, cl) == (0, 0) and c0[0] > 0.45 and abs(c0[0] - c0[2]) < 0.06 and abs(c0[0] - c0[1]) < 0.06:
                    # Cool grey/silver -> hammered steel
                    set_face_tile_and_color(f, uv, col, T_STEEL, (c0[0]*1.05, c0[1]*1.06, c0[2]*1.09))
            bm.to_mesh(o.data); bm.free(); o.data.update()

        # Subtle baked curvature AO + warm sunlit top-down shading (gentle on characters!)
        bake_vertex_ao_and_weather(o, ground_ao=0.14 if n.startswith("Foot") else 0.08, cavity=0.22, warm_top=0.07)
        apply_weighted_normals(o, 56 if name != "expedition" else 48)

    total_f = sum(len(o.data.polygons) for o in objs)
    print(f"  -> {name}.glb {total_f} faces ({len(objs)} parts)")
    export_glb(DST / f"{name}.glb")
    make_lod(DST / f"{name}.glb", DST / f"{name}-lod.glb", 0.46)

# ---------------------------------------------------------------------------
# 11. SOVEREIGN — Refine stone weathering, moss, gold luster & organic creatures
# ---------------------------------------------------------------------------
def build_sovereign():
    reset()
    bpy.ops.import_scene.gltf(filepath=str(SRC / "sovereign.glb"))
    objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
    for o in objs:
        n = o.name
        if n in ("WatchStone", "Lintel"):
            bake_vertex_ao_and_weather(o, ground_ao=0.38, cavity=0.34, moss=0.65, warm_top=0.12)
            apply_weighted_normals(o, 42)
        elif n == "SunRelief":
            bake_vertex_ao_and_weather(o, ground_ao=0.15, cavity=0.38, moss=0.12, warm_top=0.18)
            apply_weighted_normals(o, 44)
        elif n in ("Shawl", "Mantle"):
            bpy.context.view_layer.objects.active = o
            # Keep face count reasonable; add silkier fold shading
            bake_vertex_ao_and_weather(o, ground_ao=0.18, cavity=0.30, warm_top=0.10)
            apply_weighted_normals(o, 68)
        elif n in ("Hairfall", "Crest"):
            bake_vertex_ao_and_weather(o, ground_ao=0.22, cavity=0.25, warm_top=0.14)
            apply_weighted_normals(o, 68)
        else:
            # Spirit creatures & vessels
            bake_vertex_ao_and_weather(o, ground_ao=0.14, cavity=0.24, warm_top=0.12)
            apply_weighted_normals(o, 58)
    print("  -> sovereign.glb", sum(len(o.data.polygons) for o in objs), "faces")
    export_glb(DST / "sovereign.glb")
    make_lod(DST / "sovereign.glb", DST / "sovereign-lod.glb", 0.36)

# ---------------------------------------------------------------------------
# 12. PALM-HOUSE — Preserve embedded PBR textures, add weighted normals & AO
# ---------------------------------------------------------------------------
def build_palm_house():
    reset()
    bpy.ops.import_scene.gltf(filepath=str(SRC / "palm-house.glb"))
    for o in bpy.context.scene.objects:
        if o.type == "MESH":
            apply_weighted_normals(o, 52)
    export_glb(DST / "palm-house.glb", export_mats=True)
    print("  -> palm-house.glb polished")

TASKS = [
    ("column", build_column),
    ("fire", build_fire),
    ("pier", build_pier),
    ("bohio", build_bohio),
    ("temple", build_temple),
    ("stall", build_stall),
    ("canoe", build_canoe),
    ("launch", build_launch),
    ("caravel", build_caravel),
    ("amana", lambda: build_character("amana")),
    ("villager", lambda: build_character("villager")),
    ("expedition", lambda: build_character("expedition")),
    ("sovereign", build_sovereign),
    ("palm-house", build_palm_house),
]

if __name__ == "__main__":
    print(f"=== Tideborn Blender 4.2 Beautification Pass (iter={ITER}) ===")
    for name, fn in TASKS:
        if ONLY and name not in ONLY:
            continue
        print(f"Processing {name}...")
        fn()
    print("=== Done! ===")
    sys.stdout.flush()
    os._exit(0)
