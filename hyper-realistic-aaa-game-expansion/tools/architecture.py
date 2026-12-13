"""Final environment pass: a textured, open-sided palm house, with distinct surface LODs."""
import bpy
import math
import os
import random
from pathlib import Path
from mathutils import Vector

bpy.ops.wm.read_factory_settings(use_empty=True)
random.seed(1512)
detail = os.environ.get('TIDEBORN_ART_PASS','finish') == 'finish'
base = Path.cwd()/'public'

def surface(name, roughness):
    mat=bpy.data.materials.new(name)
    mat.use_nodes=True
    tree=mat.node_tree
    shader=tree.nodes.get('Principled BSDF')
    shader.inputs['Roughness'].default_value=roughness
    texture=tree.nodes.new('ShaderNodeTexImage')
    texture.image=bpy.data.images.load(str(base/'textures'/(name+'.jpg')))
    tree.links.new(texture.outputs['Color'],shader.inputs['Base Color'])
    if detail:
        texture=tree.nodes.new('ShaderNodeTexImage')
        texture.image=bpy.data.images.load(str(base/'textures'/(name+'-normal.jpg')))
        texture.image.colorspace_settings.name='Non-Color'
        bump=tree.nodes.new('ShaderNodeNormalMap')
        bump.inputs['Strength'].default_value=.55
        tree.links.new(texture.outputs['Color'],bump.inputs['Color'])
        tree.links.new(bump.outputs['Normal'],shader.inputs['Normal'])
    return mat

roof=surface('thatch',.94)
wall=surface('cane',.89)
timber=surface('boards',.8)
parts=[]
def mesh(name, vertices, faces, mat, coords):
    data=bpy.data.meshes.new(name)
    data.from_pydata(vertices,[],faces)
    data.materials.append(mat)
    layer=data.uv_layers.new()
    for polygon,uv in zip(data.polygons,coords):
        for handle,value in zip(polygon.loop_indices,uv): layer.data[handle].uv=value
    obj=bpy.data.objects.new(name,data)
    bpy.context.collection.objects.link(obj)
    parts.append(obj)
    return obj

def ring_surface(name,rings,n,mat,repeat,door=False):
    verts=[];faces=[];uvs=[]
    for j,(r,z) in enumerate(rings):
        for i in range(n+1):
            a=2*math.pi*i/n
            irregular=.035*math.sin(a*7)+.019*math.cos(a*13)
            verts.append(((r+irregular)*math.sin(a),-(r+irregular)*math.cos(a),z+irregular*.67))
    for j in range(len(rings)-1):
        for i in range(n):
            if door and (i<n//16 or i>=n-n//16):continue
            k=j*(n+1)+i
            faces.append((k,k+1,k+n+2,k+n+1))
            u=i/n*repeat; v=j/(len(rings)-1)
            uvs.append(((u,v),(u+repeat/n,v),(u+repeat/n,(j+1)/(len(rings)-1)),(u,(j+1)/(len(rings)-1))))
    return mesh(name,verts,faces,mat,uvs)

def pole(name,a,b,r,mat):
    start,end=Vector(a),Vector(b)
    bpy.ops.mesh.primitive_cylinder_add(vertices=8 if detail else 6,radius=r,depth=(end-start).length,location=(start+end)/2)
    o=bpy.context.object;o.name=name;o.rotation_euler=(end-start).to_track_quat('Z','Y').to_euler();o.data.materials.append(mat);parts.append(o)

n=80 if detail else 32
ring_surface('Woven cane walls',[(2.9,-.45),(2.92,.24),(2.9,2.38)],32,wall,12,True)
ring_surface('Palm leaf mantle',[(3.56,2.19),(3.52,2.27),(3.05,2.56),(2.47,2.91),(1.71,3.46),(.96,4.07),(.29,4.73),(.06,4.91)],n,roof,8)
ring_surface('Roof lining',[(.08,4.85),(1.72,3.35),(3.49,2.17)],32,roof,8)
for i in range(16):
    a=i*2*math.pi/16
    if i==0:continue
    x,y=2.89*math.sin(a),-2.89*math.cos(a)
    pole('House post',(x,y,-.36),(x,y,2.43),.095,timber)
    pole('Rafter',(x,y,2.38),(.06*math.sin(a),-.06*math.cos(a),4.84),.049,timber)
for h in [.19,2.33]:
    ring_surface('Split cane binding',[(2.935,h),(2.94,h+.071)],32,timber,9,True)

# A modeled irregular eave breaks the clean silhouette without alpha-blended vegetation.
v=[];f=[];uv=[]
for i in range(830 if detail else 170):
    a=random.random()*math.tau
    wide=random.uniform(.009,.024)
    length=random.uniform(.09,.36)
    ix=len(v);r=random.uniform(3.46,3.54)
    for rad,angle,z in [(r-.09,a-wide,2.36),(r-.09,a+wide,2.36),(r+.05,a+wide*.2,2.24-length),(r+.06,a-wide*.33,2.21-length)]:
        v.append((math.sin(angle)*rad,-math.cos(angle)*rad,z))
    f.append((ix,ix+1,ix+2,ix+3));u=random.random();uv.append(((u,.22),(u+.035,.22),(u+.035,0),(u,0)))
mesh('Individual eave leaves',v,f,roof,uv)
for i in range(7 if detail else 3):
    a=math.tau*i/7
    pole('Bound ridge tips',(.13*math.sin(a),-.13*math.cos(a),4.68),(.27*math.sin(a+.2),-.27*math.cos(a+.2),5.06+random.random()*.18),.025,roof)
bpy.ops.object.select_all(action='SELECT');bpy.context.view_layer.objects.active=parts[0];bpy.ops.object.join();bpy.context.object.name='PalmHouse'
path=base/'models'/('palm-house.glb' if detail else 'palm-house-lod.glb')
bpy.ops.export_scene.gltf(filepath=str(path),export_format='GLB',export_yup=True,export_apply=True)
print('ARCHITECTURE PASS:', 'textured finish' if detail else 'silhouette', 'faces:',len(bpy.context.object.data.polygons),'bytes:',path.stat().st_size)