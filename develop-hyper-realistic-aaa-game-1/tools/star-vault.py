"""Two-pass original architectural environment. Run via the repository's local Blender MCP bridge."""
import bpy, math, random, os
from pathlib import Path
from mathutils import Vector
random.seed(1512)
bpy.ops.wm.read_factory_settings(use_empty=True)
finish = os.environ.get('VAULT_PASS', 'finish') == 'finish'
root = Path.cwd()
stone_img=bpy.data.images.load(str(root/'public/textures/vault-limestone.jpg')); stone_img.pack()
def material(name, color, texture=False, metal=0):
    m=bpy.data.materials.new(name);m.use_nodes=True
    b=m.node_tree.nodes.get('Principled BSDF'); b.inputs['Base Color'].default_value=(*color,1);b.inputs['Roughness'].default_value=.86;b.inputs['Metallic'].default_value=metal
    if texture:
        n=m.node_tree.nodes.new('ShaderNodeTexImage');n.image=stone_img;m.node_tree.links.new(n.outputs['Color'],b.inputs['Base Color'])
    return m
stone=material('Water-worn limestone',(.24,.27,.22),True)
edge=material('Mossed relief',(.15,.19,.12)); bronze=material('Weathered amber',(.46,.28,.085),False,.32)
jade=material('Tide-carved greenstone',(.075,.22,.18),False,.12)
obs=material('Obsidian inset',(.045,.055,.04))
def box(name,xyz,dims,mat,bevel=.05):
    bpy.ops.mesh.primitive_cube_add(size=1,location=xyz);o=bpy.context.object;o.name=name;o.dimensions=dims;bpy.ops.object.transform_apply(location=False,rotation=False,scale=True);o.data.materials.append(mat)
    if finish and bevel:
        mod=o.modifiers.new('Soft chipped bevel','BEVEL');mod.width=bevel;mod.segments=1;bpy.ops.object.modifier_apply(modifier=mod.name)
    return o
def disc(name,xyz,r,depth,mat):
    bpy.ops.mesh.primitive_cylinder_add(vertices=48 if finish else 16,radius=r,depth=depth,location=xyz,rotation=(math.pi/2,0,0));o=bpy.context.object;o.name=name;o.data.materials.append(mat);return o
# +Y is the direction of travel, exporting as -Z in glTF.
for row in range(22):
    for col in range(6):
        box('Flagstone',((col-2.5)*1.92,-9+row*1.85,-.17+random.uniform(-.016,.016)),(1.9,1.83,.35),stone,.065)
for side in [-1,1]:
    for row in range(18):
        for layer in range(4):
            box('Ashlar masonry',(side*5.9,-8+row*2.22+(layer%2)*.19,layer*1.35+.66),(.96,2.19,1.33),stone,.073)
    for pos in [-5,1,8,15,22,29]:
        box('Pillar base',(side*4.9,pos,.38),(1.45,1.55,.76),edge)
        box('Carved pillar',(side*4.9,pos,2.6),(1.02,1.08,3.9),stone)
        box('Carved capital',(side*4.9,pos,4.73),(1.7,1.6,.47),edge)
        if finish:
            for k in range(5):box('Pillar band',(side*4.9,pos,1.01+k*.63),(1.1,1.14,.084),bronze,.015)
for pos in [-2,9,20]:
    for side in [-1,1]:
        box('Portal upright',(side*3.5,pos,2.15),(1.53,1.5,4.3),stone)
        for k in range(3):box('Corbel',(side*(3.3-k*.39),pos,4.4+k*.37),(1.95,1.6,.42),edge)
    box('Lintel',(0,pos,5.65),(7.2,1.6,.86),stone)
    if finish:
        for k in range(-6,7):
            q=box('Frieze diamond',(k*.49,pos-.83,5.65),(.28,.09,.28),bronze,.015);q.rotation_euler.y=math.pi/4
for i in range(4):box('Sanctuary step',(0,25+i*.95,i*.23),(8-i*.7,4-i*.4,.48),stone)
box('Terminal back wall',(0,31,3.1),(12,1.2,6.2),stone)
disc('Ancestral tide seal',(0,29.9,3.3),2.42,.65,edge);disc('Jade medallion',(0,29.44,3.3),1.98,.4,jade)
if finish:
    for rad,minor in [(2.19,.085),(1.7,.062),(.51,.08)]:
        bpy.ops.mesh.primitive_torus_add(major_radius=rad,minor_radius=minor,major_segments=64,minor_segments=6,location=(0,29.16,3.3),rotation=(math.pi/2,0,0));bpy.context.object.data.materials.append(bronze)
    for n in range(16):
        a=n*math.tau/16;q=box('Radiating seal mark',(1.33*math.sin(a),29.1,3.3+1.33*math.cos(a)),(.13,.13,.44),bronze,.025);q.rotation_euler.y=a
    # Segmented, naturally curving roots hanging between the corbels.
    for n in range(28):
        x=random.choice([-1,1])*random.uniform(3.4,5.2);y=random.uniform(-7,28);h=random.uniform(.9,3.2)
        c=bpy.data.curves.new('Stone root','CURVE');c.dimensions='3D';c.bevel_depth=random.uniform(.023,.065);c.bevel_resolution=1
        sp=c.splines.new('POLY');sp.points.add(6)
        for i,pt in enumerate(sp.points):pt.co=(x+math.sin(i*.7+n)*.22,y+math.cos(i+n)*.2,5.6-h*i/6,1)
        o=bpy.data.objects.new('Cenote root',c);bpy.context.collection.objects.link(o);c.materials.append(edge)
# Third pass: broken karst ceiling, varied boulders, and mineral stalactites.
if finish:
    for y in [-7,-2,4,10,16,22,28]:
        for x in [-5,-1,3,6]:
            bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2,radius=1,location=(x+random.uniform(-.7,.7),y,6.7+random.uniform(-.3,.5)))
            o=bpy.context.object;o.scale=(random.uniform(2.5,4.2),3.8,random.uniform(.65,1.22));o.data.materials.append(stone)
    for side in [-1,1]:
        for n in range(27):
            y=random.uniform(-7,29);x=side*random.uniform(3.85,5.7)
            bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1,radius=1,location=(x,y,.17));o=bpy.context.object;o.scale=(random.uniform(.2,.84),random.uniform(.4,1.1),random.uniform(.27,1.05));o.rotation_euler.z=random.uniform(-2,2);o.data.materials.append(stone)
        for n in range(35):
            x=side*random.uniform(2.7,5.5);y=random.uniform(-8,30);h=random.uniform(.3,1.4)
            bpy.ops.mesh.primitive_cone_add(vertices=7,radius1=.018,radius2=h*.18,depth=h,location=(x,y,6-h*.5));bpy.context.object.data.materials.append(stone)
# Batching by surface greatly reduces draw calls.
bpy.ops.object.select_all(action='SELECT');bpy.ops.object.convert(target='MESH');bpy.ops.object.join()
obj=bpy.context.object;obj.name='StarVault_Architecture'
# Meter-scale box projection keeps the limestone grain consistent across large and small stones.
uv=obj.data.uv_layers.active or obj.data.uv_layers.new(name='LimestoneUV')
for poly in obj.data.polygons:
    n=poly.normal;axis=max(range(3),key=lambda k:abs(n[k]))
    for li in poly.loop_indices:
        v=obj.matrix_world @ obj.data.vertices[obj.data.loops[li].vertex_index].co
        uv.data[li].uv=((v.y if axis==0 else v.x)/2.3,(v.y if axis==2 else v.z)/2.3)

path=root/'public/models'/('star-vault.glb' if finish else 'star-vault-lod.glb')
bpy.ops.export_scene.gltf(filepath=str(path),export_format='GLB',export_yup=True,export_animations=False)
print('VAULT PASS', 'finish' if finish else 'silhouette', len(obj.data.vertices),'vertices;',path.stat().st_size,'bytes')
