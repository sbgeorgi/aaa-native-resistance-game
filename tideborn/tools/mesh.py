"""Mesh helpers for the Blender MCP production pass. Inputs are in Y-up meters."""
from math import pi, sin, cos, sqrt, atan2
from mathutils import Vector as V
import random
import os

random.seed(111)
tau=2*pi
white='ffffff'
def clear():
    for ob in list(bpy.data.objects):
        bpy.data.objects.remove(ob, do_unlink=True)
    for mesh in list(bpy.data.meshes):
        if mesh.users == 0:
            bpy.data.meshes.remove(mesh)

def export(name):
    path=os.path.abspath('public/models/'+name+'.glb')
    bpy.ops.export_scene.gltf(filepath=path,export_format='GLB',export_materials='NONE',
        export_animations=False,export_cameras=False,export_lights=False,
        export_vertex_color='ACTIVE', export_texcoords=True,export_yup=True)
    print(name, os.path.getsize(path),'bytes',sum(len(m.polygons) for m in bpy.data.meshes),'faces')

def vec(a):
    return V((a[0],-a[2],a[1]))

def color(c):
    if type(c)!=str:
        return c
    return tuple(int(c[j:j+2],16)/255 for j in [0,2,4])+(1,)

def shade(c,f):
    return tuple(min(1,max(0,v*f)) for v in color(c)[:3])+(1,)

def local(center,p,angle):
    x,y,z=p
    return V(center)+V((cos(angle)*x+sin(angle)*z,y,-sin(angle)*x+cos(angle)*z))

class Part:
    def __init__(self, name, pivot=(0,0,0)):
        self.name=name
        self.pivot=vec(pivot)
        self.v=[]
        self.f=[]
        self.smooth=[]
        self.uv=[]
        self.color=[]

    def finish(self):
        mesh=bpy.data.meshes.new(self.name)
        mesh.from_pydata(self.v, [], self.f)
        mesh.update()
        mesh.polygons.foreach_set('use_smooth',self.smooth)
        uv=mesh.uv_layers.new(name='UVMap')
        uv.data.foreach_set('uv',[n for lp in mesh.loops for n in self.uv[lp.vertex_index]])
        col=mesh.color_attributes.new(name='Color',type='BYTE_COLOR',domain='POINT')
        for i,c in enumerate(self.color):
            col.data[i].color_srgb=c
        mesh.color_attributes.active_color=col
        ob=bpy.data.objects.new(self.name,mesh)
        bpy.context.scene.collection.objects.link(ob)
        ob.location=self.pivot
        return ob

    def grid(self,rows,c=white,t=0,smooth=True,flip=False,uv=(0,0,1,1),tint=None):
        k=len(self.v)
        h=len(rows)-1
        w=len(rows[0])-1
        rgb=color(c)
        for j,row in enumerate(rows):
            for i,p in enumerate(row):
                self.v.append(vec(p)-self.pivot)
                s=i/w
                r=j/h
                u=uv[0]+s*(uv[2]-uv[0])
                v=uv[1]+r*(uv[3]-uv[1])
                self.uv.append(((t%4+.017+u*.966)*.25,1-(t//4+.983-v*.966)*.25))
                self.color.append(tint(s,r) if tint else rgb)
                if j and i:
                    a=k+j*(w+1)+i
                    face=(a-w-2,a-w-1,a,a-1)
                    self.f.append(face[::-1] if flip else face)
                    self.smooth.append(smooth)

    def box(self,center,size,c=white,t=0,a=0,uv=(0,0,1,1),tint=None):
        x,y,z=[d*.5 for d in size]
        p=[local(center,(i,j,k),a) for j in [-y,y] for k in [-z,z] for i in [-x,x]]
        for b,d,e,f in [(2,3,6,7),(1,0,5,4),(3,1,7,5),(0,2,4,6),(6,7,4,5),(0,1,2,3)]:
            self.grid([[p[b],p[d]],[p[e],p[f]]],c,t,False,uv=uv,tint=tint)

    def loft(self,rings,c=white,t=0,n=16,a=0,span=tau,start=-pi,tint=None,uv=(0,0,1,1),flat=False):
        # Ring format: (y, x radius, z radius, [z offset, x offset])
        rows=[]
        for params in rings:
            y,rx,rz,z,x=(list(params)+[0,0])[:5]
            rows.append([local((x,y,z),(sin(start+i/n*span)*rx,0,cos(start+i/n*span)*rz),a) for i in range(n+1)])
        self.grid(rows,c,t,not flat,tint=tint,uv=uv)

    def ball(self,p,radii,c=white,t=0,n=10,m=7,a=0,tint=None):
        x,y,z=p
        rx,ry,rz=radii if type(radii) in (list,tuple) else [radii]*3
        profile=[]
        for i in range(m+1):
            phi=(i/m-.5)*(pi-.002)
            profile.append((y+ry*sin(phi),rx*cos(phi),rz*cos(phi),z,x))
        self.loft(profile,c,t,n,a,tint=tint)

    def line(self,path,r,c=white,t=0,n=7,tint=None,uv=(0,0,1,1),flat=False):
        rr=r if type(r) in (list,tuple) else [r]*len(path)
        path=list(map(V,path))
        direction=(path[1]-path[0]).normalized()
        p=V((0,0,1)) if abs(direction.z)<.93 else V((1,0,0))
        rows=[]
        for j,pt in enumerate(path):
            k=(path[min(len(path)-1,j+1)]-path[max(0,j-1)]).normalized()
            u=k.cross(p).normalized()
            p=u.cross(k).normalized()
            rows.append([pt+(u*sin(i*tau/n)+p*cos(i*tau/n))*rr[j] for i in range(n+1)])
        self.grid(rows,c,t,not flat,tint=tint,uv=uv)

    def torus(self,center,r,w,c=white,t=0,n=20,m=6,a=0):
        rows=[]
        for j in range(m+1):
            phi=tau*j/m
            rad=r+w*cos(phi)
            rows.append([local(center,(cos(i*tau/n)*rad,sin(i*tau/n)*rad,sin(phi)*w),a) for i in range(n+1)])
        self.grid(rows,c,t)

clear()