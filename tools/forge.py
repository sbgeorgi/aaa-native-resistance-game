"""Sovereign Isles: local Blender MCP modeling pass. Run through blender_mcp_build.py.
All dimensions are in game metres; all decorative reliefs are original, not replicas.
"""
import bpy, bmesh, math, random, os
from mathutils import Vector
from math import sin,cos,pi
from pathlib import Path
bpy.ops.wm.read_factory_settings(use_empty=True)
random.seed(354)
market=Path('public/models').absolute()
lite = bool(os.getenv('TIDEBORN_LOD'))
kit_name = 'sovereign-lod.glb' if lite else 'sovereign.glb'
verts=[]; polys=[]; palette=[]
def pos(x,y,z):return Vector((x,y,z))
def vertex(p):verts.append((p[0],-p[2],p[1]));return len(verts)-1
def face(indices,color,m=1):
    polys.append(tuple(indices))
    rgb=tuple(((int(color[n:n+2],16)/255)**2.2)*m for n in (0,2,4))
    palette.append((*rgb,1))
def finish(label,bevel=0,smooth=False):
    if lite:bevel=0
    me=bpy.data.meshes.new(label);me.from_pydata(verts,[],polys);me.update()
    attr=me.color_attributes.new(name='COLOR_0',type='FLOAT_COLOR',domain='CORNER')
    for f,c in zip(me.polygons,palette):
        f.use_smooth=smooth
        for i in f.loop_indices: attr.data[i].color=c
    obj=bpy.data.objects.new(label,me);bpy.context.collection.objects.link(obj)
    bpy.context.view_layer.objects.active=obj
    bm=bmesh.new();bm.from_mesh(me);bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces));bm.to_mesh(me);bm.free();me.update()
    if bevel:
        mod=obj.modifiers.new('Worn edges','BEVEL');mod.width=bevel;mod.segments=2;mod.use_clamp_overlap=False;mod.limit_method='ANGLE';mod.angle_limit=.72;mod.harden_normals=True
        bpy.ops.object.modifier_apply(modifier=mod.name)
    if bevel:
        for pt in me.vertices:
            v=pt.co;v.x+=.019*sin(v.y*5+v.z*3)+.013*cos(v.x*9-v.y);v.z+=.017*sin(v.x*5)*sin(v.y*5)
        me.update()
    print(label,len(me.polygons),'faces')
    verts.clear();polys.clear();palette.clear();return obj
def block(x,y,z,w,h,d,c):
    i=len(verts)
    for dz in (-.5,.5):
        for dy in (-.5,.5):
            for dx in (-.5,.5):vertex((x+w*dx,y+h*dy,z+d*dz))
    for k,a in enumerate([(4,5,7,6),(0,2,3,1),(0,1,5,4),(2,6,7,3),(0,4,6,2),(1,3,7,5)]):face([i+b for b in a],c,[1,.96,.53,1,.88,.94][k])
def tube(a,b,r1,r2,c,n=9):
    if lite:n=max(3,int(n*.56))
    a,b=Vector(a),Vector(b);delta=(a-b).normalized();axis=delta.orthogonal().normalized();side=delta.cross(axis);i=len(verts)
    for v,r in [(a,r1),(b,r2)]:
        for s in range(n):
            t=2*pi*s/n;vertex(v+r*(axis*cos(t)+side*sin(t)))
    for s in range(n):
        j=(s+1)%n;face([i+s,i+j,i+n+j,i+n+s],c)
    face(range(i,i+n),c);face(range(i+n,i+n*2),c)
def path(points,r,c,n=6):
    for i in range(len(points)-1):tube(points[i],points[i+1],r,r,c,n)
def orb(x,y,z,w,h,d,c,n=12):
    if lite:n=max(5,int(n*.72))
    i=len(verts);m=n//2+1
    for j in range(m+1):
        s=(j/m-.5)*pi
        for l in range(n):
            a=2*pi*l/n;vertex((x+w*cos(a)*cos(s),y+h*sin(s),z+d*sin(a)*cos(s)))
    for j in range(m):
        for l in range(n):
            k=i+j*n;u=(l+1)%n;face([k+l,k+u,k+n+u,k+n+l],c,.65+.43*j/m)
chalk='9F9880';basalt='393932';jade='408F80';verdigris='68AD94';gold='DEA759';sand='BDAC86';red='984B31';bronze='99572D'
def stone():return random.choice(['9B9581','87806D','6A6956','646457','8A826C','979077'])
# Obelisk with projecting double lintels, panels and stepped courses
for b in range(4):
    for dx in (-1,1):
        for dz in (-1,1):block(.347*dx,b+.52,.347*dz,.689,.958,.689,stone())
    for dx in (-1,1):
        for k in (-1,1):block(.59*dx,b+.5,k*.72,.09,.92,.09,sand)
for y,w,h,c in [(.04,2,.4,basalt),(.31,1.8,.15,chalk),(.47,1.69,.16,stone()),(.66,1.58,.193,basalt),(.78,1.61,.07,gold),(1,1.46,.13,stone()),(2.01,1.48,.095,'785B35'),(3,1.48,.089,stone()),(3.59,1.52,.18,basalt),(3.73,1.67,.14,bronze),(3.88,1.8,.154,stone()),(4.02,1.88,.13,basalt),(4.19,2,.24,stone())]:block(0,y,0,w,h,w,c)
for s in (-1,1):
    for k in range(3):
        x=(k-1)*.281
        for i in range(5):block(x,1.17+i*.165, .727*s, .254 if (k+i)%2 else .103,.14,.09,bronze if k==1 else basalt)
        for i in range(4):block(x,3.12+i*.12, .725*s, .149 if i%2 else .242,.096,.11,jade if i==0 else basalt)
finish('WatchStone',.016)
# Round sun carvings, petal and double-spiral glyphs
for r,z,d,c in [(.78,0,.11,basalt),(.73,.091,.08,gold),(.682,.117,.07,bronze),(.59,.151,.06,basalt),(.47,.187,.03,jade),(.435,.23,.035,basalt)]:tube((0,0,z),(0,0,z+d),r,r,c,40)
for n in range(24):
    a=pi*n/12
    tube((.53*cos(a),.53*sin(a),.236),(.65*cos(a),.65*sin(a),.228),.029,.066 if n%2 else .049,gold if n%2==0 else sand,5)
path([(.037*i*.167*cos(.198*i),.037*i*.167*sin(.198*i),.28) for i in range(1,66)],.038,gold,7)
finish('SunRelief')
for k in (-1,1):
    for i in range(7):block(k*(2.5-max(i-3,0)*.13),.39+i*.751,0,1.29,.74,1.26,stone())
    for y,w in [(.12,1.86),(.39,1.54),(.63,1.37),(3.52,1.45),(3.73,1.7),(3.92,1.58)]:block(2.5*k,y,0,w,.19 if y>.15 else .36,w,stone() if y!=.63 else bronze)
    for z in (-.714,.714):
        for j in range(6):
            y=.94+j*.414
            block(2.5*k,y,z,.88,.35,.105,basalt)
            for i in (-1,0,1):block(2.5*k+.29*i,y+(1 if (i+j)%2==0 else -1)*.051,z*1.072,.17,.19,.13,sand if i else jade)
for j in range(3):
    for i in range(-3,4):block(i*(1.015-.098*j),5.52+.53*j,0,1-.098*j,.51,1.61-.18*j,stone())
for h in [5.28,5.91,6.86]:block(0,h,0,7.37 if h<6 else 6.12,.2,1.75,basalt)
for j in range(-8,9):block(.373*j,5.55,.84,.289,.32,.085,gold if j%3==0 else red)
finish('Lintel',.029)
# Celadon banded urns and neck rings
for y,r,y2,r2,c in [(0,.165,.27,.35,bronze),(.27,.35,.46,.368,red),(.46,.37,.507,.36,gold),(.507,.36,.61,.296,basalt),(.61,.296,.677,.187,red),(.677,.187,.827,.168,bronze),(.82,.19,.88,.201,sand),(.88,.157,.886,.15,'2A1914')]:tube((0,y,0),(0,y2,0),r,r2,c,20)
for s in (-1,1):path([(s*.3,.56,0),(s*.425,.64,0),(s*.419,.74,0),(s*.32,.794,0),(s*.184,.757,0)],.032,sand)
finish('Vessel',0,True)
# Guardians of the reef
for body,accent,key in [('306888','75FFF1','Dreamray'),('112938','53CFC6','LaughingRay')]:
    for s in (-1,1):
        i=len(verts)
        for l in range(25):
            u=l/24
            for j in range(9):
                v=j/8
                p=.65+1.7*sin(u*pi*.55);z=(v-.52)*2.03*(1-u)**1.37+.89*u**1.24
                vertex((s*(.04+u*1.96),.13*sin(v*pi)+.241*sin(u*pi*2-.3)*u+.46*u*u,z))
                if j>0 and l>0:
                    k=i+l*9+j;face([k-10,k-9,k,k-1],accent if j==1 or j==8 or l>22 else body)
        for j in range(3):orb(.17*s,.16,-.686+j*.056,.077,.068,.076,accent)
        tube((.21*s,.089,-.68),(.32*s,.19,-1.37),.13,.042,body)
        for j in range(24):
            t=j/24;orb(s*(.28+t*1.1),.14+.31*t*t,.21*sin(t*12)+t*.45,.021,.022,.02,accent,6)
    for j in range(12):
        u=j/12
        tube((.31*u*u,.094+.22*u,.51+2.4*u),(.31*(u+.084)**2,.094+.22*(u+.084),.51+2.4*(u+.084)),.089*(1-u)+.009,.089*(1-u-.084)+.009,body)
        for sign in [-1,1]:
            v=.28+u*.578
            orb(sign*v,.261-.095*u,-.431+.68*u,.018,.023,.033,accent,7)
    for sign in [-1,1]:
        orb(sign*.21,.206,-.55,.055,.036,.084,'D5FFDB');orb(sign*.21,.229,-.564,.028,.023,.042,'11232A')
    orb(0,.116,-.021,.41,.2,.95,body,24);finish(key,0,True)
for long,body,accent,faceCol,name in [(True,'A0C8CD','E0F8F3','C49453','MistHeron'),(False,'C63319','FFB436','171E1A','Macaw'),(False,'FA980B','FFF3A0','813237','Sunbird')]:
    orb(0,.21,0,.145,.173,.41,body,16)
    if long:
        for l in range(16):
            u=l/16;orb(0,.235+.48*u,-.21-.09*u-.113*sin(u*7.51),.068,.104,.081,accent,12)
        for dx in [-1,1]:tube((.062*dx,.711,-.48),(.12*dx,.718,-.118),.048,.001,body)
        for s in (-1,1):tube((s*.073,.13,.11),(s*.087,.02,.61),.032,.014,faceCol)
    y,z=(.732,-.518) if long else (.32,-.32)
    orb(0,y,z,.13,.142,.162,body)
    for s in (-1,1):
        orb(s*.112,y+.022,z-.065,.031,.032,.037,'191B21');orb(s*.136,y+.033,z-.075,.007,.008,.009,'F0FCB6',8)
        for j in range(4):tube((s*.043,.21,.228),(s*(.022+.03*j),.154-j*.048,.62+j*.116),.068,.008,accent if j%2 else body)
    tube((0,y-.022,z-.119),(0,y-(.075 if long else .123),z-(.5 if long else .246)),.085,.007,faceCol)
    finish(name,0,True)
    for j in range(12):
        u=j/11;tube((.04,0,-.183+.308*u),(.99-u*u*.49,.117*cos(pi*u),-.207+.95*u),.118,.018,accent if j<3 else ('245682' if name=='Macaw' else body))
    finish(name+'Wing',0,True)
# Ridged iguana on the upland trails
orb(0,.164,.021,.134,.126,.334,'65744A',18);orb(0,.193,-.356,.116,.119,.163,'738351')
for s in (-1,1):
    orb(.09*s,.228,-.398,.031,.028,.032,'271C13')
    for u in [-.171,.164]:path([(.078*s,.123,u),(.195*s,.085,u+.065),(.28*s,.019,u-.076)],.026,'708752')
for i in range(20):tube((0,.24,.024*i-.25),(0,.36-i*.006,i*.024-.195),.03,.001,'9A873E')
tube((0,.13,.234),(0,.047,.942),.09,.007,'5D6948');finish('Iguana',0,True)
# Gilded crown of the storm spirit
for s in (-1,1):
    orb(s*.296,.16,-.441,.15,.081,.167,'FFFBC6');tube((.21*s,.21,-.27),(1.03*s,.53,1.08),.127,.014,verdigris)
    for i in range(9):tube((.21*s,.14,.038*i),((.768+.094*sin(i*.32))*s,.043+.13*i,.89+.032*i),.17,.017,jade if i%2 else gold)
orb(0,0,0,.48,.428,.745,'0C7275',24);orb(0,-.11,-.61,.339,.283,.437,'30978D',22)
finish('StormHerald',0,True)

# Wind swept red and jade feathers and a braided diadem
for i in range(5):
    n=len(verts);u=(i-2)*.051
    for k in range(14):
        f=k/13;h=.17-f*.39+.058*sin(pi+4*f)-i*.017
        for j in range(3):
            vertex((.062+f*.27+u, h+(j-1)*sin(pi*f)**.64*.042,.097+.195*f+u*.35+(j==1)*.009))
            if k>0 and j>0:
                a=n+k*3+j;face([a-4,a-3,a,a-1],['B32718','ED5724','C44516','1A969B','D4A669'][i] if k<11 else 'EEA74F')
    tube((.062+u,.173,.104+u*.35),(.321+u,-.24-i*.017,.29+u*.35),.003,.001,'772719')
    orb(.065+u,.123,.153,.025,.022,.022,jade if i%2 else gold)
finish('Crest',0,True)
# A woven shoulder mantle that can move independently of the spine
n=len(verts)
for j in range(20):
    v=j/19
    for i in range(25):
        u=i/24;ang=(u-.5)*pi*1.12
        x=(.31-.078*v)*sin(ang)
        y=.45+.079*v-.16*abs(x)+.056*cos(pi*u)-.56*v*(1-.26*abs(ang))
        z=.024+(.23+.137*v)*cos(ang)+.016*sin(u*29+v*5)
        vertex((x,y,z));n=len(verts)-1
        if j>0 and i>0:
            c= ['822518','982C14','B43319','A52C17'][(i+j)%4]
            if j in [3,13,17,19] or i in [2,23]:c=gold
            if j in [4,12,18] or i in [3,22]:c='572117'
            if j in [14,15,16] and (i+j)%3:c=sand if (i+j)%3==1 else jade
            face([n-26,n-25,n,n-1],c)
for i in range(23):
    p=verts[19*25+i];tube((p[0],p[2],-p[1]),(p[0],p[2]-.096-random.random()*.07,-p[1]+.043),.009,.007,bronze if i%2 else sand,6)
finish('Mantle',0,True)
for m in range(4):
    x=(m-1.5)*.09;y=.6*(1+.27*sin(m*2));z=.2*cos(m)
    tube((0,0,0),(x,y,z),.012,.007,'375022',5)
    for j in range(7):
        a=j*2.399;u=j/7;xx=.174*cos(a);zz=.174*sin(a);dy=.19 if j>2 else .09
        tube((x,y*u+.06,z),(x+xx,y*u+dy,z+zz),.046,.002,'CB3519' if j>3 else '387030',5)
        if j>3:tube((x+xx,y*u+dy,z+zz),(x+xx*1.19,y*u+dy+.058,z+zz*1.19),.019,.001,'FFAD15')
finish('Flowers',0,True)
for k in range(3):
    y=.92+k*.204
    for x in range(-2,3):block(x*.215,y,0,.186,.172,.125,jade if (x+k)%2 else gold)
tube((0,0,0),(0,2.8,0),.09,.057,'5F3920')
for j in range(22):
    v=j/21
    for i in range(11):
        u=i/10;vertex(((u-.5)*.79*(1-.067*v),2.7-v*(1.23+abs(u-.5)*.52),.11+(.26*sin(5*v)+.088*sin(11*u))*v));n=len(verts)-1
        if i>0 and j>0:
            c='9D291E'
            if j in [2,6,18,20] or i in [1,10] or abs(i-5)+abs(j-12) in [2,4]:c='FBBC4D'
            face([n-12,n-11,n,n-1],c)
finish('Banner',0,True)
os.makedirs(market,exist_ok=True)
bpy.ops.export_scene.gltf(filepath=str(market/kit_name),export_format='GLB',export_yup=True,export_normals=True,export_vertex_color='ACTIVE',export_materials='EXPORT',export_animations=False,export_all_vertex_colors=True)
