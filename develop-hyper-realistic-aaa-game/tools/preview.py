# Optional turntable-quality contact sheet of the last forge pass, for art review only
from mathutils import Vector
scene=bpy.context.scene
scene.render.engine='CYCLES';scene.cycles.samples=3;scene.cycles.max_bounces=2
scene.world=bpy.data.worlds.new('Backdrop');scene.world.color=(.11,.13,.15)
scene.render.resolution_x=1080;scene.render.resolution_y=520;scene.render.resolution_percentage=100
scene.view_settings.view_transform='AgX';scene.view_settings.look='AgX - Medium High Contrast'
mat=bpy.data.materials.new('Check pigments');mat.use_nodes=True
vcol=mat.node_tree.nodes.new('ShaderNodeVertexColor');vcol.layer_name='COLOR_0';mat.node_tree.links.new(vcol.outputs[0],mat.node_tree.nodes.get('Principled BSDF').inputs['Base Color'])
for ob in list(bpy.data.objects):
 ob.hide_render=True
for title,x,z,w in [('Banner',-7.56,-2.2,.76),('WatchStone',-6.32,-1.67,.93),('Lintel',-1.72,-1.18,.687),('SunRelief',-1.73,2.44,.94),('Vessel',-4,-3.27,2.35),('Iguana',-1.76,-2.98,2.63),('MistHeron',.55,-2.91,1.84),('Dreamray',4.74,.77,1.57),('StormHerald',4.5,-2.4,.93)]:
 ob=bpy.data.objects.get(title);ob.hide_render=False;ob.data.materials.append(mat);ob.location=(x,-1.4 if title=='SunRelief' else 0,z);ob.scale=(w,w,w)
 if title in ('Dreamray','Iguana','StormHerald'):ob.rotation_euler.x=.63;ob.rotation_euler.z=-.54
 if title=='MistHeron':ob.rotation_euler.z=-1.18
bpy.ops.object.camera_add(location=(0,-24,4));cam=bpy.context.object;cam.rotation_euler=(Vector((0,0,0))-cam.location).to_track_quat('-Z','Y').to_euler();cam.data.type='ORTHO';cam.data.ortho_scale=16.4;scene.camera=cam
for posi,power in [((-4,-10,11),2800),((7,1,7),1400)]:
 bpy.ops.object.light_add(type='AREA',location=posi);light=bpy.context.object;light.rotation_euler=(Vector()-light.location).to_track_quat('-Z','Y').to_euler();light.data.energy=power;light.data.size=5.2
scene.render.image_settings.file_format='JPEG';scene.render.filepath=str(Path('forge.jpg').absolute());bpy.ops.render.render(write_still=True)
