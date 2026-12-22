import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { bare, rand, tau } from './world'
import type { Simulation } from './simulation'
import { deepTint, under } from './deep-look'

// Deterministic reef patches share a few surface meshes and keep the seabed playable.
const WHITE = new T.Color(0xffffff)
export function createReef(scene: T.Scene, compact: boolean) {
  const build = (parts: T.BufferGeometry[]) => { const g = mergeGeometries(parts); for (const p of parts) p.dispose(); return g }
  const skeleton = rand(30551), spines: T.BufferGeometry[] = []
  const up = new T.Vector3(0, 1, 0), scratch = new T.Vector3()
  const branch = (start: T.Vector3, end: T.Vector3, width: number) => {
    const d = end.clone().sub(start), m = new T.Quaternion().setFromUnitVectors(up,d.clone().normalize())
    const shaft = new T.CylinderGeometry(width*.39, width, d.length(), 5, 1, true)
    shaft.applyQuaternion(m).translate(...start.clone().lerp(end,.5).toArray()); spines.push(shaft)
  }
  const center = new T.Vector3()
  for (let i=0;i<(compact?7:12);i++) {
    const a=i*2.39, height=.22+skeleton()*.65, radius=.22+skeleton()*.29
    const mid=new T.Vector3(Math.sin(a)*radius*.36,height*.43,Math.cos(a)*radius*.36)
    const tip=new T.Vector3(Math.sin(a)*radius,height,Math.cos(a)*radius)
    branch(center,mid,.061);branch(mid,tip,.046)
    if(i%3!==0)branch(mid,tip.clone().add(new T.Vector3(Math.sin(a+.7)*.16,-.1,Math.cos(a+.7)*.19)),.031)
  }
  const branches=build(spines)
  const mound=new T.SphereGeometry(1,13,8), mp=mound.attributes.position
  for(let i=0;i<mp.count;i++) {
    scratch.fromBufferAttribute(mp,i)
    const pulse=1+.074*Math.sin(scratch.x*24.4+scratch.y*8.1)*Math.sin(scratch.z*16.3-scratch.y*9.)
    mp.setXYZ(i,scratch.x*.44*pulse,Math.max(-.025,scratch.y*.3*pulse+.14),scratch.z*.44*pulse)
  }
  mound.computeVertexNormals()
  const grassParts:T.BufferGeometry[]=[]
  for(let i=0;i<9;i++) {
    const a=i*2.39, len=.35+.48*skeleton(), w=.028+.035*skeleton(), arr=[]
    const right=new T.Vector3(Math.cos(a),0,-Math.sin(a))
    for(let n=0;n<=9;n++) {
      const t=n/9, end = new T.Vector3(Math.sin(a)*(.065+t*t*.33),len*t,Math.cos(a)*(.065+t*t*.33))
      const edge=w*Math.max(.009,Math.sin(t*Math.PI)**.58)
      arr.push(...end.clone().addScaledVector(right, -edge).toArray(), ...end.clone().addScaledVector(right, edge).toArray())
    }
    const geo=new T.BufferGeometry(), index=[]
    for(let k=0;k<9;k++) index.push(k*2,k*2+1,k*2+2,k*2+1,k*2+3,k*2+2)
    geo.setAttribute('position',new T.Float32BufferAttribute(arr,3));geo.setIndex(index);geo.computeVertexNormals();grassParts.push(geo)
  }
  const grass=build(grassParts), max=compact?192:240
  const mats=[
    new T.MeshStandardMaterial({roughness:.83,color:0xcfc5ac, side:T.DoubleSide}),
    new T.MeshStandardMaterial({roughness:.91,color:0xb3aa93}),
    new T.MeshStandardMaterial({roughness:.62,color:0x9bb39a,side:T.DoubleSide}),
  ]
  mats.forEach(deepTint)
  const geometry=[branches,mound,grass], sites=[[],[],[]] as {x:number; y:number; z:number; s:number; yaw:number; hue:number}[][]
  const groups=geometry.map((g,n)=> { const obj=new T.InstancedMesh(g,mats[n],max); obj.count=0;obj.visible=false; obj.receiveShadow=false;obj.frustumCulled=false;scene.add(obj);return obj })
  const colors=[[0xe29179,0xbf665d,0xf1ac6a,0x958bd8,0xdb805a],[0xbfaa87,0x9a8872,0x8fa58a,0xa6937a],[0x84a45e,0x6f8950,0x59815e,0x64875a]]
  const proxy=new T.Object3D(), color=new T.Color()
  let lastX=Infinity,lastZ=Infinity,known=false
  // the kits' shapes for a kind (0 branches, 1 mounds, 2 grass), several to a kind; the built shape goes
  const kits:T.InstancedMesh[][]=[[],[],[]]
  const dress=(kind:number,shapes:{geometry:T.BufferGeometry;material:T.Material|T.Material[]}[])=>{
    kits[kind]=shapes.map(({geometry:g,material:m})=>{const obj=new T.InstancedMesh(g,m,max);obj.count=0;obj.visible=false;obj.frustumCulled=false;for(let i=0;i<max;i++)obj.setColorAt(i,color.setHex(0xffffff));scene.add(obj);return obj})
    groups[kind].visible=false;groups[kind].count=0;lastX=Infinity
  }
  const sync=(sim:Simulation)=>{
    const show=sim.swimming || sim.diving
    groups.forEach((m,k)=>{m.visible=show&&!kits[k].length;for(const o of kits[k])o.visible=show})
    if(!show)return
    const actor=sim.j, width=21,cx=Math.floor(actor.x/width),cz=Math.floor(actor.z/width)
    // the finds of an island are known a moment after it is reached
    const finds=sim.deep.things,found=finds.length>0
    if(cx===lastX&&cz===lastZ&&(known||!found))return
    lastX=cx;lastZ=cz;known=found
    for(const s of sites)s.length=0
    const spread=compact?1:2
    for(let dx=-spread;dx<=spread;dx++) for(let dz=-spread;dz<=spread;dz++) {
      const u=cx+dx,v=cz+dz,random=rand(((u*77213)^(v*118033))>>>0)
      for (let i=0;i<(compact?29:38);i++) {
        const x=width*(u+random()), z=width*(v+random()),y=bare({x,z})
        if(y>-.98 || y<-11.9)continue
        const warp=bare({x:x+1,z:z+1})
        if(Math.abs(warp-y)>.9)continue
        const key=random()<.27?0:random()<.48?1:2
        const s=Math.min(-y*.75,(.4+random()**2*1.68)*(key===1?1.48:1)),yaw=random()*tau,hue=Math.floor(random()*colors[key].length)
        if(!finds.some(f=>Math.hypot(f.x-x,f.z-z)<1.2+s*.6))sites[key].push({x,y:y-.03,z,s,yaw,hue})
      }
    }
    sites.forEach((patch,k)=>{
      patch.sort((a,b)=> (a.x-actor.x)**2+(a.z-actor.z)**2-((b.x-actor.x)**2+(b.z-actor.z)**2))
      const kit=kits[k],n=Math.min(max,patch.length)
      for(let i=0;i<n;i++){
        const obj=kit.length?kit[i%kit.length]:groups[k],at=kit.length?Math.floor(i/kit.length):i
        // the kits' heads are far bigger than the mound they replace
        const p=patch[i];proxy.rotation.set(0,p.yaw,0);proxy.position.set(p.x,p.y,p.z);proxy.scale.setScalar(kit.length?under(obj.geometry,p.y,k===1?p.s*.6:p.s):p.s);proxy.updateMatrix();obj.setMatrixAt(at,proxy.matrix);color.setHex(colors[k][p.hue]);if(kit.length)color.lerp(WHITE,.75);obj.setColorAt(at,color)
        obj.count=at+1
      }
      for(const obj of kit.length?kit:[groups[k]]){if(!n)obj.count=0;obj.instanceMatrix.needsUpdate=true;if(obj.instanceColor)obj.instanceColor.needsUpdate=true}
    })
  }
  return Object.assign(sync,{dress})
}
