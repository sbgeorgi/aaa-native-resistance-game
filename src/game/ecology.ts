import * as T from 'three'
import type { Simulation } from './simulation'
import { angle, bare, dist, ground, islands, nearSite, place, rand, smooth, step, tau, type Point } from './world'

// Small-scale ambient fauna use the same terrain surface as Amana. Animation runs only nearby.
// Moonshot: all ~800 body parts across 14 mammals + 20 crabs are batched into 6 InstancedMeshes (1 per material).
export function createEcology(scene: T.Scene, compact: boolean) {
  const sphere = new T.SphereGeometry(1, compact ? 10 : 18, compact ? 7 : 12)
  const shade = (color: number) => new T.MeshStandardMaterial({ color, roughness: .82 })
  const mats = [shade(0x6b5037), shade(0x9e805e), shade(0xa9987f), shade(0x251e1c), shade(0x94634f), shade(0x4f453c)]
  const [umber, chip, cream, shadow, ochre, slate] = [0, 1, 2, 3, 4, 5]
  const matCounts = [0, 0, 0, 0, 0, 0]
  type Part = { node: T.Object3D; mat: number }
  let activeParts: Part[] = []
  const egg = (parent: T.Group, mat: number, x: number, y: number, z: number, sx: number, sy: number, sz: number) => {
    const node = new T.Object3D()
    node.position.set(x, y, z)
    node.scale.set(sx, sy, sz)
    parent.add(node)
    matCounts[mat]++
    activeParts.push({ node, mat })
    return node
  }
  function mammal(tapir: boolean) {
    activeParts = []
    const obj = new T.Group(), coat = tapir ? slate : umber, legs: T.Group[] = []
    egg(obj, coat,0,.60,.01,.27,.28,.63)
    egg(obj, tapir?coat:chip,0,.65,-.34,.224,.25,.30)
    const neck = new T.Group(); neck.position.set(0,.69,-.43); obj.add(neck)
    egg(neck,coat,0,-.01,-.105,.16,.17,.21)
    egg(neck,cream,0,-.075,-.273,.106,.088,.142).rotation.x = tapir ? -.38 : -.2
    egg(neck,shadow,0,-.107,-.369,.076,.061,.06)
    for (const x of [-1,1]) {
      egg(neck,shadow,x*.109,.02,-.212,.023,.025,.021)
      egg(neck,coat,x*.106,.135,-.035,.047,.089,.047).rotation.z = -x*.34
      egg(neck,cream,x*.111,.143,-.059,.028,.05,.013).rotation.z = -x*.32
    }
    for (const z of [-.34,.39]) for (const x of [-.16,.16]) {
      const leg=new T.Group(); leg.position.set(x,.47,z); obj.add(leg); legs.push(leg)
      egg(leg,coat,0,-.13,0,.084,.17,.093)
      egg(leg,shadow,0,-.37,-.023,.056,.129,.064)
      egg(leg,shadow,0,-.45,-.048,.064,.04,.087)
    }
    const tail = new T.Group(); tail.position.set(0,.65,.53); obj.add(tail)
    if (tapir) egg(tail,coat,0,-.045,.08,.068,.054,.11)
    else for (let n=0;n<10;n++) egg(tail,n%2 ? chip : umber,0,n*.067,.09+n*.064,.075-n*.003,.102,.095).rotation.x = -.62
    if (tapir) obj.scale.setScalar(1.54)
    else obj.scale.setScalar(.58)
    return { obj, legs, head: neck, tail, parts: activeParts }
  }
  function crab() {
    activeParts = []
    const obj=new T.Group(), legs: T.Group[]=[]
    egg(obj,ochre,0,.10,0,.16,.075,.115)
    for(const a of [-1,1]) {
      egg(obj,shadow,a*.067,.17,-.065,.015,.02,.015)
      const claw=egg(obj,ochre,a*.17,.107,-.123,.062,.052,.071);claw.rotation.y=a*.45
      for(let i=0;i<4;i++) {
        const leg=new T.Group(); leg.position.set(a*.085,.084,.074-i*.048);obj.add(leg);legs.push(leg)
        egg(leg,ochre,a*.063,0,0,.085,.015,.017).rotation.z=a*.22
        egg(leg,slate,a*.135,-.028,0,.06,.012,.014).rotation.z=-a*.52
      }
    }
    return { obj, legs, head: undefined, tail: undefined, parts: activeParts }
  }
  const critters = [...Array.from({length:compact?6:14},(_,i)=>({ ...mammal(i%3===0), type:'forest' as const })), ...Array.from({length:compact?8:20},()=>({ ...crab(),type:'shore' as const }))]
    .map((c,i)=>({ ...c, anchor:{x:0,z:0}, p:{x:0,z:0}, seed:i*2.399, lastYaw:0, live:false, scare:0, base:c.obj.scale.x }))
  for (const c of critters) c.obj.visible = false
  // 6 InstancedMeshes replace ~800 individual Mesh draw calls (6 draw calls total, identical silhouette & animation)
  const batches = mats.map((m, idx) => {
    const im = new T.InstancedMesh(sphere, m, Math.max(1, matCounts[idx]))
    im.count = 0
    im.castShadow = !compact
    im.receiveShadow = true
    im.frustumCulled = false
    im.instanceMatrix.setUsage(T.DynamicDrawUsage)
    scene.add(im)
    return im
  })
  const writeIdx = [0, 0, 0, 0, 0, 0]
  const fishGeo=new T.SphereGeometry(1,compact?8:12,7), fishMat=new T.MeshStandardMaterial({color:0x96c9c6,roughness:.32,metalness:.18}), finGeo=new T.ConeGeometry(.07,.19,4).rotateX(-Math.PI/2)
  const count = compact ? 28 : 80
  const school = new T.InstancedMesh(fishGeo,fishMat,count), fins = new T.InstancedMesh(finGeo,fishMat,count)
  for (const m of [school,fins]) { m.frustumCulled=false; m.instanceMatrix.setUsage(T.DynamicDrawUsage); scene.add(m) }
  const o = new T.Object3D(), tint = new T.Color(), rng=rand(7243)
  const offsets=Array.from({length:count},(_,n)=>({u:rng()*14-7,v:rng()*5.5-2.75,h:rng()*2.2,phase:rng()*tau, scale:.57+rng()*1.2,color:[0xd8b963,0x83d8da,0xe89b67,0xa7cbb8][n%4]}))
  offsets.forEach((p,i)=>{tint.setHex(p.color);school.setColorAt(i,tint);fins.setColorAt(i,tint)})
  let island=-1,last=0, fishAnchor:Point|null=null, seen=0, taken=0
  // Where each island's animals were when you left it, so they are there when you return (the anchors are deterministic, so a saved spot stays valid)
  const wandered=new Map<number,Point[]>()
  function reset(site: number) {
    if(island>=0)wandered.set(island,critters.map(c=>({...c.p})))
    island=site; const random=rand(site*9227+127), a=islands[site]
    for(const c of critters) {
      c.live=false
      const coast = c.type==='shore'
      if(!coast&&(a.peak<40||site===6)) continue
      for(let n=0;n<35;n++) {
        const p=coast ? step(a, random()*tau, (a.rz*.72)+(a.rx*.39)*random()) : site<8 ? place(site,(random()<.5?-1:1)*(21+random()*58),71+random()*78) : step(a,random()*tau,a.rz*.21+random()*a.rz*.55)
        const h=bare(p,a)
        if(coast?h > -.1 && h < 3.1:h>5&&h<85) { c.anchor=c.p=p;c.live=true; break }
      }
    }
    const back=wandered.get(site)
    if(back)critters.forEach((c,i)=>{ if(c.live&&dist(back[i],c.anchor)<20)c.p=back[i] })
  }
  return (s:Simulation)=>{
    const j=s.j,t=s.time,dt=Math.min(.05,Math.max(0,t-last));last=t
    const now=nearSite(j).id
    if(now!==island)reset(now)
    writeIdx[0] = writeIdx[1] = writeIdx[2] = writeIdx[3] = writeIdx[4] = writeIdx[5] = 0
    for(const c of critters) {
      const proximity=dist(c.p,j), coast=c.type==='shore'
      // smoothstep over the last 12 m of range: they grow in and out of view instead of popping
      const reach=coast?43:106, fade=1-smooth(reach-12,reach,proximity)
      c.obj.visible=!s.below&&c.live&&fade>0&&!s.diving
      if (!c.obj.visible) continue
      c.obj.scale.setScalar(c.base*fade)
      // a swing or a tidecall within 4 m sends them off for 1.6 s (they stay unkillable: the fauna list is a collection quest)
      if (s.combat.strike>.8&&proximity<4) c.scare=1.6
      c.scare=Math.max(0,c.scare-dt)
      const circle=step(c.anchor,t*(coast?.36:.16)+c.seed,coast?1.55:4.7)
      const flee=(proximity < (coast?2.3:9) || c.scare>0) && !s.sailing
      const yaw=flee ? angle(j,c.p) : angle(c.p,circle)
      const gait=flee ? coast?1.58:4.2 : (.64+.29*Math.sin(c.seed+t*.4)) * (coast?.65:1.48)
      const next=step(c.p,yaw,gait*dt)
      if (dist(next,c.anchor)<20 && ground(next) > -.22) c.p=next
      c.lastYaw += Math.atan2(Math.sin(yaw-c.lastYaw),Math.cos(yaw-c.lastYaw))*Math.min(1,dt*5.8)
      const beat=t*(flee?14:7.2)+c.seed
      c.obj.position.set(c.p.x,ground(c.p)+.026*Math.sin(beat*2)*(coast?.37:1),c.p.z)
      c.obj.rotation.set(coast?0:Math.sin(beat)*.034,-c.lastYaw-(coast?Math.PI*.5:0),0)
      c.legs.forEach((leg,i)=> { const phase=beat+(i%2)*Math.PI+(i>1?1.4:0); if(coast) leg.rotation.y=Math.sin(phase+i*.67)*.42;else leg.rotation.x=Math.sin(phase)*(.29+(flee?.32:0)) })
      if(c.head)c.head.rotation.x=.13*Math.sin(t*1.3+c.seed)
      if(c.tail)c.tail.rotation.y=Math.sin(beat*.44)*.23
      c.obj.updateMatrixWorld(true)
      for (let pi = 0; pi < c.parts.length; pi++) {
        const part = c.parts[pi]
        batches[part.mat].setMatrixAt(writeIdx[part.mat]++, part.node.matrixWorld)
      }
    }
    for (let bi = 0; bi < 6; bi++) {
      const im = batches[bi], n = writeIdx[bi]
      im.count = n
      im.visible = n > 0
      if (n > 0) {
        im.instanceMatrix.clearUpdateRanges()
        im.instanceMatrix.addUpdateRange(0, n * 16)
        im.instanceMatrix.needsUpdate = true
      }
    }
    // one fish leaves the school per catch, until the school is gone from view and re-forms
    taken+=Math.max(0,s.marine.catchCount-seen); seen=s.marine.catchCount
    school.visible=fins.visible=s.diving || s.field?.mode==='fishing'&&s.sailing
    if (!school.visible) { fishAnchor=null;taken=0;return }
    if(!fishAnchor||dist(fishAnchor,j)>38)fishAnchor=step(j,s.facing,9)
    const anchor=fishAnchor, f=t*.33
    for(let i=0;i<count;i++) {
      const p=offsets[i],k=i<taken?0:1,a=f+p.phase*.17, fx=anchor.x+Math.cos(a)*8+p.u,fz=anchor.z+Math.sin(a)*6+p.v
      const y=Math.max(ground({x:fx,z:fz})+.32,-1.35-p.h*1.64+Math.sin(t*.92+p.phase)*.28)
      o.position.set(fx,Math.min(-.34,y),fz);const yaw=Math.atan2(-Math.sin(a)*8,-Math.cos(a)*6);o.rotation.set(0,-yaw,0)
      o.scale.set(.08*p.scale*k,.11*p.scale*k,.26*p.scale*k);o.updateMatrix();school.setMatrixAt(i,o.matrix)
      o.position.x-=Math.sin(yaw)*.22*p.scale;o.position.z+=Math.cos(yaw)*.22*p.scale
      o.rotation.y += Math.sin(t*8+p.phase)*.31;o.scale.setScalar(.9*p.scale*k);o.updateMatrix();fins.setMatrixAt(i,o.matrix)
    }
    school.instanceMatrix.needsUpdate=fins.instanceMatrix.needsUpdate=true
  }
}
