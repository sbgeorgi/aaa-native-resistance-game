"""Geometry library in metres. Positive Y up, hero and vessel face -Z.
Blender is used for smooth normals, the node hierarchy, attributes and glTF bake.
"""

import bpy, random
from math import pi, sin, cos, sqrt, atan2
from mathutils import Vector as V
from pathlib import Path

bpy.ops.wm.read_factory_settings(use_empty=True)
random.seed(54)
rnd = random.uniform
T = 2 * pi
wood, bark, straw, stone, cane, linen, red, blue, gold, paint, skin, hair, rope, hide, plume, flat = (
    range(16)
)
white = 0xFFFFFF


def vec(p):
    return V((p[0], -p[2], p[1]))


def tint(c):
    return tuple((((c >> i) & 255) / 255) ** 2.2 for i in [16, 8, 0]) + (1,)


def shade(c, f):
    return sum(max(0, min(255, round(((c >> i) & 255) * f))) << i for i in [16, 8, 0])


def uvmap(t, u, v):
    return ((t % 4 + 0.014 + 0.972 * u) / 4, (3 - t // 4 + 0.014 + 0.972 * v) / 4)


def group(name, at=(0, 0, 0), parent=None, data=None):
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    if parent:
        obj.parent = parent
    obj.location = vec(at) - (parent["pivot"] and V(parent["pivot"]) if parent else V())
    obj["pivot"] = vec(at)[:]
    return obj


class Form:
    def __init__(self):
        self.verts = []
        self.faces = []
        self.uv = []
        self.colors = []
        self.soft = []

    def grid(self, rows, mat=flat, col=white, soft=True, uv=(0, 0, 1, 1), reverse=False):
        h = len(rows) - 1
        w = len(rows[0]) - 1
        start = len(self.verts)
        for j, row in enumerate(rows):
            v = j / h
            for i, p in enumerate(row):
                u = i / w
                self.verts.append(vec(p))
                self.uv.append(uvmap(mat, uv[0] + (uv[2] - uv[0]) * u, uv[1] + (uv[3] - uv[1]) * v))
                self.colors.append(tint(col(u, v) if callable(col) else col))
                if i < w and j < h:
                    k = start + i + j * (w + 1)
                    face = (k, k + 1, k + w + 2, k + w + 1)
                    self.faces.append(face[::-1] if reverse else face)
                    self.soft.append(soft)

    def lathe(self, rows, mat=flat, col=white, n=16, start=-pi, end=pi, uv=(0, 0, 1, 1), soft=True):
        # (height,radiusX[,radiusZ,centerX,centerZ])
        mesh = []
        for r in rows:
            y, x = r[:2]
            z = r[2] if len(r) > 2 else x
            cx = r[3] if len(r) > 3 else 0
            cz = r[4] if len(r) > 4 else 0
            mesh.append(
                [
                    (
                        cx + x * sin(start + (end - start) * i / n),
                        y,
                        cz + z * cos(start + (end - start) * i / n),
                    )
                    for i in range(n + 1)
                ]
            )
        self.grid(mesh, mat, col, soft, uv)

    def tube(self, pts, r, mat=flat, col=white, n=8, uv=(0, 0, 1, 1), soft=True):
        p = [V(a) for a in pts]
        axis = (p[-1] - p[0]).normalized()
        ref = V((0, 0, 1)) if abs(axis.z) < 0.9 else V((0, 1, 0))
        path = []
        for j, c in enumerate(p):
            tangent = (p[min(j + 1, len(p) - 1)] - p[max(j - 1, 0)]).normalized()
            u = tangent.cross(ref).normalized()
            w = u.cross(tangent)
            radius = r[j] if type(r) in [list, tuple] else r
            path.append([c + radius * (sin(i * T / n) * u + cos(i * T / n) * w) for i in range(n + 1)])
        self.grid(path, mat, col, soft, uv)

    def ball(self, c, r, mat=flat, col=white, n=12, k=8, uv=(0, 0, 1, 1)):
        x, y, z = c
        rx, ry, rz = r if type(r) in [list, tuple] else [r] * 3
        rows = []
        for j in range(k + 1):
            a = (j / k - 0.5) * (pi - 0.008)
            rows.append((y + ry * sin(a), rx * cos(a), rz * cos(a), x, z))
        self.lathe(rows, mat, col, n, uv=uv)

    def panel(self, center, dx, dy, mat=flat, col=white, uv=(0, 0, 1, 1)):
        x = V(dx) * 0.5
        y = V(dy) * 0.5
        c = V(center)
        self.grid([[c - x - y, c + x - y], [c - x + y, c + x + y]], mat, col, False, uv)

    def box(self, c, d, mat=flat, col=white, turn=0):
        u = V((cos(turn), 0, -sin(turn))) * d[0]
        v = V((0, d[1], 0))
        w = V((sin(turn), 0, cos(turn))) * d[2]
        for a, b, l in [(u, v, w), (w, u, v), (v, w, u)]:
            self.panel(V(c) + l * 0.5, a, b, mat, col)
            self.panel(V(c) - l * 0.5, -a, b, mat, col)

    def ring(self, c, r, width, mat=flat, col=white, n=18, ratio=1):
        x, y, z = c
        self.lathe(
            [
                (
                    y + width * sin(i * pi / 3),
                    r + width * cos(i * pi / 3),
                    (r + width * cos(i * pi / 3)) * ratio,
                    x,
                    z,
                )
                for i in range(-2, 5)
            ],
            mat,
            col,
            n,
        )

    def finish(self, name, at=(0, 0, 0), parent=None):
        mesh = bpy.data.meshes.new(name + "_surface")
        p = vec(at)
        mesh.from_pydata([x - p for x in self.verts], [], self.faces)
        mesh.update()
        layer = mesh.uv_layers.new(name="Weave")
        layer.data.foreach_set("uv", [f for l in mesh.loops for f in self.uv[l.vertex_index]])
        color = mesh.color_attributes.new(name="Pigment", type="FLOAT_COLOR", domain="POINT")
        color.data.foreach_set("color", [f for c in self.colors for f in c])
        mesh.color_attributes.active_color = color
        mesh.color_attributes.render_color_index = 0
        mesh.polygons.foreach_set("use_smooth", self.soft)
        mesh.update()
        return group(name, at, parent, mesh)


def export(key):
    root = Path.cwd() / "public" / "models"
    root.mkdir(parents=True, exist_ok=True)
    bpy.context.view_layer.update()
    print(
        "Baking",
        key,
        [
            (o.name, len(o.data.polygons) if o.data else len(o.children))
            for o in bpy.context.scene.objects
            if not o.parent
        ],
    )
    print(sum(len(a.polygons) * 2 for a in bpy.data.meshes), "triangles")
    bpy.ops.export_scene.gltf(
        filepath=str(root / (key + ".glb")),
        export_format="GLB",
        export_materials="NONE",
        export_vertex_color="ACTIVE",
        export_active_vertex_color_when_no_material=True,
        export_yup=True,
        export_animations=False,
        export_cameras=False,
        export_lights=False,
        export_normals=True,
    )
