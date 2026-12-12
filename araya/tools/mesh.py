"""Shared authoring tools for a z-up, +Y forward Blender scene. Units are meters."""
import os
import random
from math import sin, cos, pi, tau, sqrt, atan2
from mathutils import Vector, Euler

bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
random.seed(257)
rand = random.uniform
pick = random.choice
JAGUAR, RELIEF, ROCK, WOOD, STRAW, TEXTILE, SAIL, STONE, CROSS, HIDE, JADE, PLAIN = range(12)
catalog = {}
current = None


class Part:
    def __init__(self, name, origin, parent):
        self.origin = Vector(origin)
        self.name = name
        self.parent = parent
        self.verts, self.uv, self.tint, self.faces, self.smooth = [], [], [], [], []

    def finish(self):
        mesh = bpy.data.meshes.new(self.name)
        mesh.from_pydata(self.verts, [], self.faces)
        mesh.update()
        uv = mesh.uv_layers.new(name='UVMap')
        col = mesh.color_attributes.new(name='Color', type='BYTE_COLOR', domain='POINT')
        for i, c in enumerate(self.tint):
            col.data[i].color_srgb = (*c, 1)
        for loop in mesh.loops:
            uv.data[loop.index].uv = self.uv[loop.vertex_index]
        for i, f in enumerate(mesh.polygons):
            f.use_smooth = self.smooth[i]
        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.collection.objects.link(obj)
        obj.location = self.origin
        if self.parent:
            parent = catalog[self.parent]
            obj.parent = bpy.data.objects[self.parent]
            obj.location -= parent.origin


def part(name, origin=(0, 0, 0), parent=None):
    global current
    current = catalog[name] = Part(name, origin, parent)


def color(c, strength=1):
    if type(c) is str:
        c = tuple(int(c[i:i+2], 16)/255 for i in (0, 2, 4))
    return tuple(min(1, max(0, a*strength)) for a in c)


def point(p, c, u, v, mat):
    i = len(current.verts)
    current.verts.append(Vector(p) - current.origin)
    current.tint.append(color(c))
    current.uv.append(((mat % 4 + .018 + u*.964)/4, 1 - (mat//4 + .982 - v*.964)/3))
    return i


def quad(a, b, c, d, smooth=False):
    current.faces.append((a, b, c, d))
    current.smooth.append(smooth)


def grid(fn, w, h, tint='ffffff', mat=PLAIN, smooth=True, flip=False):
    start = len(current.verts)
    for y in range(h+1):
        for x in range(w+1):
            u, v = x/w, y/h
            col = tint(u, v) if callable(tint) else tint
            k = point(fn(u, v), col, u, v, mat)
            if y*x:
                if flip:
                    quad(k, k-w-1, k-w-2, k-1, smooth)
                else:
                    quad(k-w-2, k-w-1, k, k-1, smooth)
    return start


def lathe(rows, c, mat=PLAIN, n=14, arc=tau, offset=0, smooth=True, caps=True):
    # Ring profiles: (height, width radius, depth radius, [depth offset, horizontal offset, tint multiplier]).
    def profile(v):
        return rows[round(v*(len(rows)-1))]

    def ring(u, v):
        r = profile(v)
        t = offset + arc*u
        return ((r[4] if len(r) > 4 else 0)+r[1]*cos(t), (r[3] if len(r) > 3 else 0)+r[2]*sin(t), r[0])

    def tone(u, v):
        r = profile(v)
        return color(c, r[5] if len(r) > 5 else 1)

    a = grid(ring, n, len(rows)-1, tone, mat, smooth)
    if arc == tau and caps:
        b = a+(len(rows)-1)*(n+1)
        current.faces.extend([tuple(range(a+n-1, a-1, -1)), tuple(range(b, b+n))])
        current.smooth.extend([False, False])


def ball(p, size, c, mat=PLAIN, n=10, h=6, rot=None):
    m = Euler(rot).to_matrix() if rot else None
    def oval(u, v):
        r, a = (v-.5)*3.118, tau*u
        d = Vector((size[0]*cos(a)*cos(r), size[1]*sin(a)*cos(r), size[2]*sin(r)))
        return Vector(p)+(m@d if m else d)
    grid(oval, n, h, lambda u, v: color(c, .77+v*.28), mat)


def line(p, q, r, s, c, mat=PLAIN, n=8, caps=True, smooth=True):
    a, b = Vector(p), Vector(q)
    v = (b-a).normalized()
    x = v.cross(Vector((0, 1, 0) if abs(v.y)<.91 else (1, 0, 0))).normalized()
    y = v.cross(x)
    start = grid(lambda u, t: a.lerp(b, t)+(x*cos(u*tau)+y*sin(u*tau))*(r+t*(s-r)), n, 1, c, mat, smooth)
    if caps:
        current.faces.extend([tuple(range(start+n-1, start-1, -1)), tuple(range(start+n+1, start+n*2+1))])
        current.smooth.extend([False, False])


def cord(path, r, c, mat=PLAIN, n=6, taper=1):
    path = list(map(Vector, path))
    def curve(u, v):
        i = round(v*(len(path)-1))
        axis = (path[min(i+1, len(path)-1)]-path[max(i-1, 0)]).normalized()
        x = axis.cross(Vector((1, .133, .23))).normalized()
        y = axis.cross(x)
        return path[i]+(x*cos(u*tau)+y*sin(u*tau))*r*(1+v*(taper-1))
    grid(curve, n, len(path)-1, c, mat)


def box(p, size, c, mat=PLAIN, rot=None, bevel=0):
    center = Vector(p)
    m = Euler(rot or (0, 0, 0)).to_matrix()
    a, b, d = [k*.5 for k in size]
    ring = [(-a, -b), (a, -b), (a, b), (-a, b)]
    if bevel:
        f = min(bevel, a*.8, b*.8, d*.8)
        ring = [(-a+f, -b), (a-f, -b), (a, -b+f), (a, b-f), (a-f, b), (-a+f, b), (-a, b-f), (-a, -b+f)]
    start = len(current.verts)
    for i in range(len(ring)):
        x0, y0 = ring[i]
        x1, y1 = ring[(i+1) % len(ring)]
        grid(lambda u, v: center+m@Vector((x0+u*(x1-x0), y0+u*(y1-y0), d*(v*2-1))), 1, 1, c, mat, False)
    for up in [1, -1]:
        ids = [point(center+m@Vector((x, y, up*d)), c, x/a*.5+.5, y/b*.5+.5, mat) for x, y in ring]
        current.faces.append(tuple(ids if up>0 else reversed(ids)))
        current.smooth.append(False)
    return start


def bake_scene():
    for node in catalog.values():
        node.finish()
    os.makedirs('public/models', exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=os.path.abspath('public/models/araya.glb'),
        export_format='GLB', export_vertex_color='ACTIVE', export_active_vertex_color_when_no_material=True,
        export_materials='NONE', export_animations=False, export_yup=True, export_normals=True, export_texcoords=True)
    print('Araya:', len(catalog), 'meshes,', sum(len(p.faces) for p in catalog.values()), 'polygons')