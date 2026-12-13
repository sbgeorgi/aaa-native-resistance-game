"""Two Blender MCP passes: silhouette/LOD, then inlaid shell, straps and fine geometry."""
import bpy
import math
import os
from pathlib import Path
from mathutils import Vector

detail = os.environ.get('TIDEBORN_ART_PASS', 'finish') == 'finish'
bpy.ops.wm.read_factory_settings(use_empty=True)

def material(name, color, roughness=.7, metal=0):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*color, 1)
    m.use_nodes = True
    p = m.node_tree.nodes.get('Principled BSDF')
    p.inputs['Base Color'].default_value = (*color, 1)
    p.inputs['Roughness'].default_value = roughness
    p.inputs['Metallic'].default_value = metal
    return m

def root(name):
    o = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(o)
    return o

def ellipsoid(name, at, dims, mat, parent):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=20 if detail else 10, ring_count=10 if detail else 6, location=at)
    o = bpy.context.object
    o.name, o.scale, o.parent = name, dims, parent
    o.data.materials.append(mat)
    for face in o.data.polygons: face.use_smooth = True
    return o

def tube(name, points, radius, mat, parent):
    curve = bpy.data.curves.new(name, 'CURVE')
    curve.dimensions = '3D'
    curve.resolution_u, curve.bevel_depth, curve.bevel_resolution = 4, radius, 2 if detail else 0
    spline = curve.splines.new('BEZIER')
    spline.bezier_points.add(len(points)-1)
    for p, v in zip(spline.bezier_points, points):
        p.co = v
        p.handle_left_type = p.handle_right_type = 'AUTO'
    o = bpy.data.objects.new(name, curve)
    bpy.context.collection.objects.link(o)
    o.parent = parent
    curve.materials.append(mat)
    return o

def box(name, xyz, dims, mat, parent):
    bpy.ops.mesh.primitive_cube_add(size=1, location=xyz)
    o = bpy.context.object
    o.name, o.dimensions, o.parent = name, dims, parent
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    o.data.materials.append(mat)
    bevel = o.modifiers.new('Weathered edges','BEVEL')
    bevel.width, bevel.segments = .018, 2 if detail else 1
    return o

shell = material('Olive shell', (.095,.13,.055), .36)
skin = material('Sea green skin', (.22,.26,.12), .68)
inlay = material('Ochre scutes', (.39,.25,.085), .4)
eye = material('Wet eye', (.015,.021,.013), .14)
wood = material('Polished island hardwood', (.22,.087,.033), .37)
cord = material('Spun cotton', (.56,.41,.21), .91)
copper = material('Warm inlay', (.42,.19,.062), .45)

turtle = root('ReefTurtle')
ellipsoid('Carapace', (0,0,.19), (.48,.69,.225), shell, turtle)
ellipsoid('Plastron',(0,0,.105),(.45,.64,.12),skin,turtle)
ellipsoid('Head',(0,-.714,.18),(.135,.215,.13),skin,turtle)
for side in (-1,1):
    ellipsoid('Eye',(side*.104,-.817,.215),(.034,.038,.033),eye,turtle)
    fin = ellipsoid('Fore flipper',(side*.49,-.25,.12),(.34,.12,.035),skin,turtle)
    fin.rotation_euler[2] = side*.48
    fin = ellipsoid('Hind flipper',(side*.31,.5,.082),(.17,.182,.039),skin,turtle)
    fin.rotation_euler[2] = side*.51
if detail:
    for row in range(-2,3):
        for col in range(-1,2):
            x,y = col*.233, row*.22 + abs(col)*.049
            height = .19 + .225*math.sqrt(max(.02,1-(x/.49)**2-(y/.70)**2))
            scale = 1 - abs(row)*.1
            o = ellipsoid('Amber scute',(x,y,height-.016),(.12*scale,.137*scale,.026),inlay,turtle)
            o.rotation_euler[1] = x*1.16
            o.rotation_euler[0] = -y*.75
    for k in range(20):
        a=k*math.pi/10
        o=ellipsoid('Marginal scute',(.436*math.cos(a),.627*math.sin(a),.275),(.056,.074,.025),inlay,turtle)
        o.rotation_euler[2] = a-math.pi/2

chest = root('CampCache')
box('Cache body',(0,0,.32),(1.34,.77,.6),wood,chest)
box('Lid',(0,0,.652),(1.40,.82,.1),wood,chest)
for x in (-.48,.48):
    box('Woven strap',(x,0,.359),(.083,.795,.649),cord,chest)
if detail:
    for z in (.15,.29,.43,.57):
        box('Plank seam',(0,-.388,z),(1.31,.011,.012),copper,chest)
    for x in (-.5,.5):
        for z in (.15,.54): ellipsoid('Peg',(x,-.406,z),(.026,.009,.026),copper,chest)

bow=root('IslandBow')
tube('Curved stave',[(0,0,-.75),(.12,0,-.43),(.16,0,0),(.12,0,.43),(0,0,.75)],.021,wood,bow)
tube('Bowstring',[(0,0,-.75),(0,0,.75)],.0028,cord,bow)
for i in range(8 if detail else 3):
    ellipsoid('Grip binding',(.158,0,-.065+i*.017),(.027,.025,.014),cord,bow)
club=root('CarvedClub')
ellipsoid('Hardwood head',(0,0,.25),(.105,.042,.28),wood,club)
tube('Handle',[(0,0,-.32),(0,0,.18)],.031,wood,club)
for i in range(8 if detail else 3):
    ellipsoid('Cotton wrap',(0,0,-.29+i*.017),(.036,.036,.014),cord,club)

# Join static surface pieces by material; keep only the four runtime attachment roots.
for parent in [turtle,chest,bow,club]:
    bpy.ops.object.select_all(action='DESELECT')
    children=list(parent.children)
    for child in children: child.select_set(True)
    bpy.context.view_layer.objects.active=children[0]
    bpy.ops.object.convert(target='MESH')
    bpy.ops.object.join()
    bpy.context.object.name=parent.name+'Surface'

path=Path.cwd()/'public/models'/('island-craft.glb' if detail else 'island-craft-lod.glb')
bpy.ops.export_scene.gltf(filepath=str(path),export_format='GLB',export_yup=True,export_apply=True)
print('CRAFT PASS:', 'finish' if detail else 'silhouette', 'bytes:',path.stat().st_size, 'vertices:',sum(len(m.vertices) for m in bpy.data.meshes if m.users))