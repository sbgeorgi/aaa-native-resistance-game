# Append to forge.py with the Blender MCP bridge. Hair is authored in local head coordinates.
# Wind-driven loose strands, woven mantle and braids are separate joints at runtime.
from random import uniform
for i in range(0,63,3 if lite else 1):
    u=(i-31)/31
    t=uniform(-.093,.075)
    seed=uniform(0,6.28)
    back=.12+uniform(.004,.027)
    start=len(verts)
    dye=random.choice(['241614','291B16','190F0C','281D17','120F0D','27191B'])
    for j in range(14):
        v=j/13
        x=.128*u+sin(v*6+seed)*.019+.011*v+v*v*(.218+.086*u)
        y=.158-(.733+t)*v-.018*abs(u)
        z=.087+.136*sin(v*1.79)+.013*cos(seed+v*9)+back*.349-.086*u*u+.12*v+.07*v*v
        r=(.011+uniform(0,.004))*(1-.93*v*v*v)
        for k in range(4):
            vertex((x+cos(k*pi*.5)*r,y,z+sin(k*pi*.5)*r))
    for j in range(13):
        for k in range(4):
            p=start+j*4+k;q=start+j*4+(k+1)%4
            face([p,q,q+4,p+4],dye)
for s in [-1,1]:
    for k in range(19):
        v=k/19;x=.125*s+v*.078*sin(v*3.4)+v*v*.2+.009*cos(k*pi);y=.139-v*.638;z=.079+.23*sin(v*1.6)+.11*v
        orb(x,y,z,.022,.027,.019,'341F17' if k<15 else ['FFD373','2C9386','C74924','F2EABE'][k-15],6)
finish('Hairfall',0,True)
# Second cloth simulation rest mesh with woven borders and shell fringe
start=len(verts)
for j in range(35):
    t=j/34
    for i in range(49):
        u=i/48;a=(u-.5)*3.64
        y=.472+.044*cos(pi*u)+.056*sin(u*7.8)-t*(.52-.16*abs(a))-.081*abs(a)
        x=(.35-.062*t)*sin(a)
        z=.021+(.256+.09*t)*cos(a)+.012*sin(u*43+t*4)+.022*cos(t*22+u*7)+.013*sin(t*53+u*22)
        vertex((x,y,z));n=len(verts)-1
        if i>0 and j>0:
            c=['A7321A','A6311A','AC351C','AE3A20'][(i+j)%4]
            if j in [1,6,22,23,32] or i in [2,47]:c='C67D36'
            if j in [8,19,21,24,31,34] or i in [3,46]:c='741E13'
            if j>24 and j<31:
                line=min((i+1)%8,8-(i+1)%8)+abs(j-27)
                if line==3:c=sand
                elif line==1:c='DD9537'
                elif line==0:c=jade
            if i>12 and i<34 and j in (11,12,13,14) and (i+j)%4<2:c='6C281D'
            face([n-50,n-49,n,n-1],c)
for k in range(1,48,2):
    x,z,y=verts[start+34*49+k];length=uniform(.037,.084);tube((x,y,-z),(x+.016,y-length,-z+.026),.006,.004,bronze if k%4==1 else '823C1E',5)
finish('Shawl',0,True)
# Mark the local 3D previews separately; keep them out of glTF.
bpy.ops.export_scene.gltf(filepath=str(market/kit_name),export_format='GLB',export_yup=True,export_normals=True,export_vertex_color='ACTIVE',export_materials='EXPORT',export_animations=False,export_all_vertex_colors=True)
for o in bpy.data.objects:
    o.hide_render=True
bpy.ops.import_scene.gltf(filepath=str(market/'amana.glb'))
mat=bpy.data.materials.new('Fabric');mat.use_nodes=True;nodes=mat.node_tree.nodes;links=mat.node_tree.links
color=nodes.new('ShaderNodeVertexColor');color.layer_name='Color';image=nodes.new('ShaderNodeTexImage');image.image=bpy.data.images.load(str(Path('public/textures/woven.jpg').absolute()));mul=nodes.new('ShaderNodeMixRGB');mul.blend_type='MULTIPLY';mul.inputs[0].default_value=1;links.new(image.outputs[0],mul.inputs[1]);links.new(color.outputs[0],mul.inputs[2]);links.new(mul.outputs[0],nodes.get('Principled BSDF').inputs['Base Color'])
for name in ['Head','Braid','Torso','LegR','LegL','ArmL','ArmR','HandL','HandR','FootL','FootR']:
    ob=bpy.data.objects.get(name)
    if ob and ob.type=='MESH':
        ob.data.materials.clear();ob.data.materials.append(mat)
        if ob.data.color_attributes:color.layer_name=ob.data.color_attributes[0].name
        print(name,ob.location,ob.dimensions)
mat=bpy.data.materials.new('Fibers');mat.use_nodes=True;vcol=mat.node_tree.nodes.new('ShaderNodeVertexColor');vcol.layer_name='COLOR_0';mat.node_tree.links.new(vcol.outputs[0],mat.node_tree.nodes.get('Principled BSDF').inputs['Base Color'])
for name,h in [('Hairfall',1.48),('Crest',1.48),('Shawl',.94)]:
    ob=bpy.data.objects.get(name);ob.hide_render=False;ob.location.z=h;ob.data.materials.append(mat)
scene=bpy.context.scene;scene.render.engine='CYCLES';scene.cycles.samples=3;scene.cycles.max_bounces=2
scene.world=bpy.data.worlds.new('Backdrop');scene.world.color=(.14,.2,.23);scene.render.resolution_x=430;scene.render.resolution_y=660;scene.render.resolution_percentage=100
scene.view_settings.view_transform='AgX';scene.view_settings.look='AgX - Medium High Contrast'
bpy.ops.object.camera_add(location=(0,-3,1.27));cam=bpy.context.object;target=Vector((0,0,.91));cam.rotation_euler=(target-cam.location).to_track_quat('-Z','Y').to_euler();cam.data.type='ORTHO';cam.data.ortho_scale=2.03;scene.camera=cam
for loc,energy in [((-1.2,-3.8,4.6),350),((1.8,3.1,3),290),((2,-4.1,3),85)]:
 bpy.ops.object.light_add(type='AREA',location=loc);l=bpy.context.object;l.rotation_euler=(target-l.location).to_track_quat('-Z','Y').to_euler();l.data.energy=energy;l.data.size=2
scene.render.image_settings.file_format='JPEG';scene.render.filepath=str(Path('figure.jpg').absolute());bpy.ops.render.render(write_still=True)
