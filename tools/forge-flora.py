#!/usr/bin/env python3
"""Tideborn: deterministic Mesoamerican vegetation. Blender 4.2+.

blender -b --factory-startup -t 4 --python-exit-code 1 --python tools/forge-flora.py
or: python tools/forge-flora.py (with Blender's bpy wheel installed).
"""
import csv
import hashlib
import json
import math
import random
import sys
from pathlib import Path

import bpy
from mathutils import Vector

TAU = math.tau
ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'public' / 'flora'
VARIANTS = 5
HABITATS = ('coast', 'rainforest', 'cloud', 'dry')
Z = Vector((0, 0, 1))


def channel(x):
    return x / 12.92 if x <= 0.04045 else ((x + .055) / 1.055) ** 2.4


def color(hex_string):
    s = hex_string.lstrip('#')
    return tuple(channel(int(s[i:i+2], 16) / 255) for i in (0, 2, 4))


def material(name, shade):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    mat.node_tree.links.new(nodes.new('ShaderNodeVertexColor').outputs['Color'], nodes['Principled BSDF'].inputs['Base Color'])
    node = next(n for n in nodes if n.type == 'VERTEX_COLOR')
    node.layer_name = 'Pigment'
    nodes['Principled BSDF'].inputs['Roughness'].default_value = shade
    mat.use_backface_culling = name == 'Fiber / Bark'
    return mat


def radial(theta):
    return Vector((math.cos(theta), math.sin(theta), 0))


class Plant:
    def __init__(self, spec, variant, lod):
        digest = hashlib.sha256(f"{spec['id']}|{variant}|Mesoamerica-2".encode()).digest()
        self.r = random.Random(int.from_bytes(digest[:8], 'big'))
        self.lod = lod
        self.spec = spec
        self.height = float(spec['height']) * self.r.uniform(.83, 1.18)
        self.width_scale = self.r.uniform(.83, 1.16)
        self.phase = self.r.random() * TAU
        self.green = color(spec['leaf'])
        self.bloom = color(spec['accent'])
        bark = ('#524131', '#594434', '#75503c', '#695c47', '#493e34')[variant - 1]
        self.bark = color(bark)
        self.verts, self.faces, self.colors, self.mats = [], [], [], []
        self.variant = variant

    def v(self, p, hue, tone=1):
        n = len(self.verts)
        self.verts.append(tuple(p))
        self.colors.append(tuple(min(1., c * tone) for c in hue) + (1.,))
        return n

    def f(self, points, mat=0):
        self.faces.append(points)
        self.mats.append(mat)

    def tube(self, points, radii, hue=None, sides=None, wood=True):
        hue = hue or self.bark
        sides = sides or (5 if self.lod else 9)
        anchor = len(self.verts)
        for i, p in enumerate(points):
            tangent = (points[min(i+1, len(points)-1)] - points[max(0, i-1)]).normalized()
            u = tangent.cross(Z if abs(tangent.z) < .84 else Vector((1, 0, 0))).normalized()
            v = tangent.cross(u).normalized()
            for j in range(sides):
                a = TAU*j/sides
                rr = radii[i] * (1 + .1 * math.sin(a * 5 + self.phase))
                self.v(p + (u*math.cos(a) + v*math.sin(a))*rr, hue, .77 + .25*(j%3)/2 + .17*((i+j)%2))
                if i:
                    l = anchor+(i-1)*sides+j
                    m = anchor+(i-1)*sides+(j+1)%sides
                    self.f((l, m, m+sides, l+sides), int(wood))
        self.f(tuple(reversed(range(anchor, anchor+sides))), int(wood))
        self.f(tuple(range(len(self.verts)-sides, len(self.verts))), int(wood))

    def blade(self, start, direction, length, width, lift=.28, curl=.29, hue=None, hole=False, stiff=False):
        hue = hue or self.green
        n = 4 if self.lod else 9
        sides = 3 if self.lod or not hole else 5
        axis = direction.normalized()
        side = axis.cross(Z).normalized()
        if side.length_squared < .001:
            side = Vector((0, 1, 0))
        crest = side.cross(axis).normalized()
        offset = len(self.verts)
        tint = self.r.uniform(.73, 1.32)
        for i in range(n+1):
            t = i/n
            p = start + axis*(length*t) + Z*(lift*t-curl*t*t)*length
            belly = max(.012, math.sin(math.pi*t)**(.62 if stiff else 1.04))
            serration = (1.04 if i%2 == 0 else .94) if not self.lod else 1
            for j in range(sides):
                x = j/(sides-1)*2-1
                midrib = 1-abs(x)
                q = p + side*(x*width*belly*serration) + crest*(midrib-.3*abs(x))*width*.35*belly
                self.v(q, hue, tint*(.65+.26*midrib+.19*t+.11*math.sin(t*15+x)))
                if i and j and not (hole and not self.lod and 3 <= i <= 7 and (i+j)%4 == 2 and j in (1, 4)):
                    k = offset+i*sides+j
                    self.f((k-sides-1,k-sides,k,k-1))

    def corolla(self, center, size, angle=0, petals=5):
        for j in range(petals):
            a = angle + TAU*j/petals
            self.blade(center, radial(a)+Z*.10, size, size*.36, .34, .06, self.bloom, stiff=True)
        self.tube([center, center+Z*size*.36], [size*.16, size*.10], color('#edbd59'), 5, False)

    def model(self):
        r, h, form = self.r, self.height, self.spec['form']
        span = self.width_scale
        root = Vector((0, 0, -.025))
        az = self.phase
        if form in ('canopy','kapok','mangrove','conifer'):
            spread = {'canopy': .37, 'kapok': .50, 'mangrove': .42, 'conifer': .19}[form] * span
            top = Z * (h*.89) + radial(az)*h*.065
            self.tube([root,Z*h*.17,Z*h*.43 + radial(az)*h*.038,top], [h*.045,h*.032,h*.023,h*.004])
            if form in ('mangrove','kapok'):
                for k in range((5 if self.lod else 9) if form == 'mangrove' else 5):
                    d = radial(az+k*2.399)
                    self.tube([Z*h*(.28 if form == 'mangrove' else .18),d*h*.12+Z*h*.08,d*h*r.uniform(.18,.31)-Z*.02], [h*.021,h*.014,h*.004])
            limbs = (7 if self.lod else 13) + self.variant%3
            for k in range(limbs):
                v = k/max(1,limbs-1)
                d = radial(az + k*2.399)
                a = Z*h*(.41 + v*.38)
                reach = spread*h*(.99-v*.64)*r.uniform(.88,1.18)
                b = a + d*reach*.52 + Z*h*r.uniform(.07,.16)
                c = b + d*reach*.48 + Z*h*r.uniform(.025,.115)
                self.tube([a,b,c],[h*.014,h*.008,h*.002])
                for j in range((10 if self.lod else 23) + int(v*3)):
                    d2 = radial(az + k*.97+j*2.399)
                    p = b.lerp(c, r.uniform(.02,1.16)) + d2*reach*r.uniform(0,.5) + Z*h*r.uniform(-.06,.07)
                    scale = h*r.uniform(.060,.108)*(1.25 if self.lod else .92)*(1-v*.27)
                    if form == 'conifer':
                        self.blade(p,d2+Z*.12,scale*1.2,scale*.18,.27,.21,stiff=True)
                    else:
                        self.blade(p,d2+Z*r.uniform(-.47,.56),scale,scale*(.46 if form == 'mangrove' else .36),.16,.24)
                    if j % (5 if self.lod else 9) == 0 and self.spec['id'] in ('geiger-tree','red-frangipani','pink-trumpet-tree','buttercup-tree','holywood','poas-magnolia','mountain-almond'):
                        self.corolla(p + Z*h*.018, h*.014, az+j)
        elif form in ('palm','fan','treefern','fern','cycad'):
            tree = form in ('palm','fan','treefern')
            head = Z*(h*(.86 if form == 'palm' else .77) if tree else .12*h) + radial(az)*(h*.09 if tree else 0)
            if tree:
                segments = 7 if self.lod else 17
                self.tube([Z*head.z*i/segments + radial(az)*head.xy.length*(i/segments)**1.7 for i in range(segments+1)], [h*(.021-.009*i/segments)*(1.09 if i%2 else .99) for i in range(segments+1)])
            count = (7 if self.lod else 12) + self.variant%3
            for k in range(count):
                d = radial(az+k*2.399)
                perp = d.cross(Z)
                length = h*(r.uniform(.29,.46) if tree else r.uniform(.7,1.05))*span
                rise = r.uniform(.56,.96) if not tree else r.uniform(.31,.76)
                droop = r.uniform(.42,.77)
                edge = lambda t: head + d*(length*t) + Z*(length*(rise*t - droop*t*t))
                self.tube([edge(i/6) for i in range(7)],[length*(.019-.017*i/6) for i in range(7)],self.green,5,False)
                if form == 'fan':
                    for f in range(7 if self.lod else 13):
                        angle = az+k*2.399+(f/(6 if self.lod else 12)-.5)*2.37
                        self.blade(edge(.47),radial(angle)+Z*.13,length*(.46+.16*math.sin(f*.31)),length*.06,.21,.15,stiff=True)
                else:
                    pairs = (7 if self.lod else 17) + (0 if form in ('palm','cycad') else 2)
                    for j in range(pairs):
                        t = .13 + .84*j/pairs
                        f = length*math.sin(t*math.pi)**.79*(.33 if form in ('palm','treefern') else .27)
                        for kside in (-1, 1):
                            self.blade(edge(t),d*.36+perp*kside+Z*(-.3 if tree else .08),f,f*(.19 if form=='palm' else .28),.05,.27)
        elif form in ('cactus','pad'):
            for k in range(4+self.variant):
                d = radial(az+k*2.399)
                segment = h*r.uniform(.45,1.)
                a = root+d*h*.045
                b = d*h*r.uniform(.08,.25)+Z*segment*.46
                c = b+d*h*.045+Z*segment*.55
                if form == 'cactus':
                    self.tube([a,b,c,c+Z*h*.014],[h*.025,h*.039,h*.035,h*.013],self.green, 8 if self.lod else 16,False)
                    if not self.lod:
                        for j in range(9):
                            n = radial(az+j*2.399)
                            base = b.lerp(c,(j+1)/11)+n*h*.036
                            self.tube([base,base+n*h*.02+Z*h*.008],[h*.003,h*.0005],self.bloom,3,False)
                else:
                    self.blade(a,d+Z*.9,segment*.6,h*.12,.06,.08,self.green,stiff=True)
                    self.blade(b,d*.42+Z*.82,segment*.61,h*.12,.15,.08,self.green,stiff=True)
                    self.blade(b,d.cross(Z)*.65+Z*.85,segment*.52,h*.093,.15,.08,self.green,stiff=True)
                if k%3==0: self.corolla(c, h*.074, az+k*1.2)
        else:
            count = (8 if self.lod else 16)+self.variant%3
            for k in range(count):
                d = radial(az+k*2.399)
                length = h*r.uniform(.51,.96)*span
                a = d*h*r.uniform(.01,.17) + Z*h*.035
                if form in ('heliconia','orchid','flower','aroid'):
                    b = d*h*.20 + Z*h*(.36 + .03*k + r.uniform(0,.1))
                    self.tube([a, b],[h*.010,h*.004],self.green,5,False)
                    self.blade(b,d+Z*.44,length*.63,length*(.26 if form=='aroid' else .16),.43,.14,hole=form=='aroid')
                elif form == 'creeper':
                    b = a + d*length*1.65 + Z*h*.28
                    self.tube([a,b], [h*.018,h*.006], self.green,4,False)
                    for node in range(1,5):
                        self.blade(a.lerp(b,node/4),d.cross(Z)*((-1)**node)+Z*.24,length*.42,length*.18,.21,.1)
                    if k%3==0:self.corolla(b,h*.19,az+k)
                else:
                    grass = form == 'grass'
                    self.blade(a,d*.48 + Z*(.9 if grass else .58), length, length*(.023 if grass else .10 if form=='agave' else .16), .56, .37,stiff=form=='agave')
                    if grass and k%3==0:
                        seed = a+d*.16*h+Z*length
                        self.tube([a,seed],[h*.013,h*.004],self.green,4,False)
                        for j in range(5):
                            self.blade(seed+Z*h*.036*j,d+Z*.22,h*.12,h*.025,.1,.15,self.bloom)
            if form in ('rosette','orchid','heliconia','flower'):
                for k in range(1+(self.variant%3)):
                    d = radial(az+k*2.399)
                    at = d*h*.24 + Z*h*r.uniform(.68,.99)
                    self.tube([root,at*.52,at],[h*.018,h*.009,h*.004],self.green,5,False)
                    if form == 'heliconia':
                        for j in range(5+self.variant%2):
                            self.blade(at-Z*h*.072*j,d*((-1)**j)+Z*.14,h*(.26+.03*j),h*.068,.31,.17,self.bloom,stiff=True)
                    else:
                        for j in range(3 if self.lod else 6):
                            self.corolla(at-Z*h*.068*j+d*h*.04*j,h*(.085 if form=='orchid' else .095),az+j)

    def object(self, name, mats):
        self.model()
        mesh=bpy.data.meshes.new(name)
        mesh.from_pydata(self.verts,[],self.faces)
        mesh.update()
        for m in mats: mesh.materials.append(m)
        pigment = mesh.color_attributes.new(name='Pigment',type='BYTE_COLOR',domain='POINT')
        pigment.data.foreach_set('color', [f for rgba in self.colors for f in rgba])
        mesh.color_attributes.active_color = pigment
        for p, m in zip(mesh.polygons,self.mats):
            p.material_index=m
            p.use_smooth=True
        obj=bpy.data.objects.new(name,mesh)
        bpy.context.collection.objects.link(obj)
        obj.select_set(True)
        return obj


def export(path):
    bpy.ops.export_scene.gltf(filepath=str(path),export_format='GLB',use_selection=True,export_yup=True,
        export_normals=True,export_animations=False,export_vertex_color='ACTIVE', export_all_vertex_colors=True)


def clear(obj):
    mesh=obj.data
    bpy.data.objects.remove(obj,do_unlink=True)
    bpy.data.meshes.remove(mesh)


def render(spec, mats):
    obj = Plant(spec, 1, False).object(spec['id'], mats)
    h = max(v.co.z for v in obj.data.vertices)
    target=Vector((0,0,h*.50))
    bpy.ops.object.camera_add(location=(h*1.28,-h*2.0,h*.93)); camera=bpy.context.object
    camera.rotation_euler=(target-camera.location).to_track_quat('-Z','Y').to_euler()
    camera.data.type='ORTHO'; camera.data.ortho_scale=h*1.23
    scene=bpy.context.scene; scene.camera=camera
    for name, location, energy, rgb in [('Key',(-h,-h*1.5,h*2),220*h*h,(1,.87,.70)),('Rim',(h,h,h*1.5),350*h*h,(.55,.85,1))]:
        bpy.ops.object.light_add(type='AREA',location=location)
        light=bpy.context.object;light.name=name;light.data.color=rgb;light.data.energy=energy;light.data.size=h*1.8
        light.rotation_euler=(target-light.location).to_track_quat('-Z','Y').to_euler()
    scene.render.engine='CYCLES';scene.cycles.samples=18;scene.cycles.use_denoising=True
    scene.render.resolution_x=720;scene.render.resolution_y=720;scene.render.resolution_percentage=100
    scene.render.film_transparent=True
    scene.render.image_settings.file_format='PNG';scene.render.image_settings.color_mode='RGBA'
    scene.render.filepath=str(OUT/'plates'/f"{spec['id']}.png")
    bpy.ops.render.render(write_still=True)
    clear(obj)
    for other in list(bpy.context.scene.objects): bpy.data.objects.remove(other,do_unlink=True)


def main():
    args = sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else sys.argv[1:]
    OUT.mkdir(exist_ok=True,parents=True)
    (OUT/'specimens').mkdir(exist_ok=True)
    with (ROOT/'tools'/'flora-species.tsv').open(encoding='utf-8') as read:
        specs=list(csv.DictReader(read, delimiter='\t'))
    bpy.ops.wm.read_factory_settings(use_empty=True)
    mats=[material('Foliage pigment',.49),material('Fiber / Bark',.86)]
    for s in specs:
        s['height'] = float(s['height'])
    if '--render-only' not in args:
        for biome in HABITATS:
            low_models=[]
            for s in [s for s in specs if s['biome']==biome]:
                s['models']=[]
                for index in range(1, VARIANTS+1):
                    name=f"{s['id']}__{index:02}"
                    path=f"specimens/{name}.glb"
                    specimen=Plant(s,index,False).object(name,mats)
                    export(OUT/path)
                    clear(specimen)
                    s['models'].append(path)
                    low=Plant(s,index,True).object(name,mats)
                    low.select_set(False)
                    low_models.append(low)
            for low in low_models: low.select_set(True)
            export(OUT/f'pack-{biome}.glb')
            for low in low_models: clear(low)
        (OUT/'catalog.json').write_text(json.dumps({'generator': f'Blender {bpy.app.version_string}', 'variants': VARIANTS, 'habitats': HABITATS, 'species': specs},indent=2)+'\n',encoding='utf-8')
    if '--render' in args or '--render-only' in args:
        (OUT/'plates').mkdir(exist_ok=True)
        bpy.context.scene.render.threads_mode='FIXED'
        bpy.context.scene.render.threads=4
        for slug in ('red-mangrove','orange-heliconia','white-nun-orchid','red-frangipani'):
            render(next(s for s in specs if s['id']==slug),mats)
    print(f"Tideborn: {len(specs)} species × {VARIANTS} unique variants, {len(HABITATS)} streaming biome packs")


if __name__ == '__main__':
    main()
