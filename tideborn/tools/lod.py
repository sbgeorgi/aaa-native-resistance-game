"""Generate smaller secondary meshes for software rendering and distant objects."""
import os
for name, ratio in [('amana',.46),('villager',.36),('expedition',.365),('bohio',.48),('caravel',.382),('stall',.447),('fire',.32)]:
    clear()
    bpy.ops.import_scene.gltf(filepath=os.path.abspath('public/models/'+name+'.glb'))
    for obj in list(bpy.context.scene.objects):
        if obj.type!='MESH':continue
        if name=='amana' and obj.name not in ('Head','Torso','Braid'):continue
        bpy.context.view_layer.objects.active=obj
        mod=obj.modifiers.new('Light','DECIMATE')
        mod.ratio=ratio if len(obj.data.polygons)>520 else max(ratio,.5)
        mod.use_collapse_triangulate=True
        bpy.ops.object.modifier_apply(modifier=mod.name)
    export(name+'-lod')