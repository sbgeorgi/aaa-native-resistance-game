import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js'
import type { Simulation } from './simulation'
import { createDolphins } from './dolphins'
import { moving } from './look'
import { animateQuadruped, bindQuadruped, type Gesture, type Quad, type Species } from './quadruped'
import { makeAnimal, makeCrab, perIsland, thinkAnimal, thinkCrab, type Animal, type Crab } from './wildlife'
import { bare, dist, ground, islands, nearSite, place, rand, smooth, step, tau, type Point } from './world'

const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
const files = new Map<Species, Promise<T.Group>>()
const HERE = { x: 0, z: 0 }
let sim: Simulation | null = null, feet = 0 // whose world the paws ask, and at what height, while one animal is posed
const floor = (x: number, z: number) => { HERE.x = x; HERE.z = z; return sim ? sim.footing(HERE, feet) : ground(HERE) }

// One wild animal: an empty group at once, its skin and rig when the file arrives (public/fauna). Nothing is drawn before that.
export function fauna(species: Species, seed: number) {
  const root = new T.Group(), skins: T.SkinnedMesh[] = []
  root.name = species
  let quad: Quad | null = null, owed = 0, odd = seed % 2 === 0, shade = false
  if (!files.has(species)) files.set(species, loader.loadAsync(`/fauna/${species}.glb`).then((f) => f.scene))
  files.get(species)!.then((scene) => {
    root.add(cloneSkinned(scene))
    root.traverse((o) => {
      const m = o as T.SkinnedMesh
      if (!m.isSkinnedMesh) return
      skins.push(m)
      m.receiveShadow = true
      m.computeBoundingSphere()
      m.boundingSphere!.radius *= 1.6 // it moves past its bind pose
    })
    quad = bindQuadruped(root, species, floor, seed + 1)
  }).catch((e) => { files.delete(species); console.warn(`fauna ${species}`, e) }) // the next one to ask tries again
  // Full rate near by, every other frame further out, frozen beyond 45 m; shadows only close
  function pose(dt: number, t: number, g: Gesture, d: number, shadows: boolean) {
    if (!quad) return
    const cast = shadows && d < 25
    if (cast !== shade) { shade = cast; for (const m of skins) m.castShadow = cast }
    owed += dt
    odd = !odd
    const frozen = d > 45 && g.speed <= .1
    if (frozen || (d > 25 && odd)) { if (frozen) owed = 0; return }
    animateQuadruped(quad, owed, t, g)
    owed = 0
  }
  root.userData.pose = pose // filming and the console drive an animal by hand with this
  return { root, pose }
}

// Small-scale ambient fauna use the same terrain surface as Amana: coati troops and tapirs inland, crabs on the shore.
export function createEcology(scene: T.Scene, compact: boolean, compile?: (o: T.Object3D) => Promise<unknown>) {
  // every third one a tapir; the coatis go about in threes
  let coatis = 0
  const mammals = Array.from({ length: compact ? 6 : 14 }, (_, i) => {
    const species: Species = i % 3 === 0 ? 'tapir' : 'coati', troop = species === 'coati' ? Math.floor(coatis++ / 3) : 100 + i
    const view = fauna(species, i)
    view.root.visible = false
    scene.add(view.root)
    // coatis read small from the game camera, and no two of a troop are one size
    return { species, troop, view, size: species === 'coati' ? 1.1 + (i * .37 % 1) * .24 : 1, a: null as Animal | null }
  })

  // Crabs: the kiln parts (tools/kiln/examples/tideborn/crab.py), one InstancedMesh per part, posed by these empty nodes
  function crabBody() {
    const obj = new T.Group(), legs: T.Group[] = []
    const joint = (parent: T.Object3D) => { const o = new T.Object3D(); parent.add(o); return o }
    const claws = [-1, 1].map((a) => { const claw = joint(obj); claw.position.set(a * .1, .095, -.06); return claw })
    const parts = [{ node: obj as T.Object3D, part: 0 }, { node: claws[0], part: 1 }, { node: claws[1], part: 2 }]
    for (const a of [-1, 1]) for (let i = 0; i < 4; i++) {
      const leg = new T.Group(); leg.position.set(a * .085, .084, .074 - i * .048); obj.add(leg); legs.push(leg)
      const node = joint(leg); node.rotation.y = (a < 0 ? Math.PI : 0) + a * (i - 1.5) * .25 // one leg model serves both sides, fanned fore and aft
      parts.push({ node, part: 3 })
    }
    return { obj, legs, claws, parts }
  }
  const crabs = Array.from({ length: compact ? 8 : 20 }, () => ({ ...crabBody(), c: null as Crab | null, face: 0, gait: 0, scare: 0 }))
  const CRAB = ['body', 'clawR', 'clawL', 'leg'] // the model's +x is the crab's left as it faces -z
  const batches: { mesh: T.InstancedMesh; offset: T.Matrix4; n: number }[] = []
  const posed = new T.Matrix4()
  loader.loadAsync('/fauna/crab.glb').then(({ scene: model }) => {
    model.updateMatrixWorld(true)
    CRAB.forEach((name, part) => {
      const src = model.getObjectByName(name)!.getObjectByProperty('isMesh', true) as T.Mesh
      const mesh = new T.InstancedMesh(src.geometry, moving(src.material as T.Material), crabs.length * (part === 3 ? 8 : 1))
      mesh.name = 'crab-parts'
      mesh.count = 0
      mesh.castShadow = !compact
      mesh.receiveShadow = true
      mesh.frustumCulled = false
      mesh.instanceMatrix.setUsage(T.DynamicDrawUsage)
      scene.add(mesh)
      // the node's own place is the joint; what is left (the quantised mesh's scale) stays on the part
      batches[part] = { mesh, offset: src.matrixWorld.clone().setPosition(0, 0, 0), n: 0 }
    })
  }).catch((e) => console.warn('crab', e))

  // Each island keeps its own animals, so they are where you left them when you return
  function settle(site: number) {
    const random = rand(site * 9227 + 127), a = islands[site], anchors = new Map<number, Point | null>()
    const spot = (coast: boolean) => {
      for (let n = 0; n < 35; n++) {
        const p = coast ? step(a, random() * tau, (a.rz * .72) + (a.rx * .39) * random()) : site < 8 ? place(site, (random() < .5 ? -1 : 1) * (21 + random() * 58), 71 + random() * 78) : step(a, random() * tau, a.rz * .21 + random() * a.rz * .55)
        const h = bare(p, a)
        if (coast ? h > -.1 && h < 3.1 : h > 5 && h < 85) return p
      }
      return null
    }
    const animals = mammals.map((m, i) => {
      if (a.peak < 40 || site === 6) return null
      if (!anchors.has(m.troop)) anchors.set(m.troop, spot(false))
      const home = anchors.get(m.troop)
      if (!home) return null
      const animal = makeAnimal(m.species, home, site * 31 + i, m.troop)
      const near = step(home, random() * tau, .8 + random() * 2.2)
      Object.assign(animal.p, bare(near, a) > 3 ? near : home)
      return animal
    })
    const shore = crabs.map((_, i) => { const p = spot(true); return p && makeCrab(p, site * 31 + i) })
    return { animals, shore, herd: animals.filter((x): x is Animal => !!x) }
  }

  const isle = perIsland(settle)
  let shownIsle: ReturnType<typeof settle> | null = null

  const dolphins = createDolphins(scene, compact, compile)
  return (s: Simulation) => {
    dolphins(s)
    const j = s.j, t = s.time
    const { v: here, dt, seen } = isle(nearSite(j).id, s)
    // the slot nearest an animal is the one it is wary of
    const wary = (p: typeof j) => { let who = s; seen.forEach((_, o) => { if (dist(p, o.j) < dist(p, who.j)) who = o }); return who }
    if (here !== shownIsle) {
      shownIsle = here
      mammals.forEach((m, i) => { m.a = here.animals[i] })
      crabs.forEach((v, i) => { v.c = here.shore[i]; if (v.c) v.face = v.c.yaw; v.scare = 0 })
    }
    const herd = here.herd
    const shown = !s.below && !s.diving

    for (const m of mammals) {
      const a = m.a, root = m.view.root
      const reach = m.species === 'tapir' ? 75 : 55, d = a ? dist(a.p, j) : reach
      // smoothstep over the last 12 m of range: they grow in and out of view instead of popping
      const fade = 1 - smooth(reach - 12, reach, d)
      root.visible = shown && !!a && fade > 0
      // only a standing animal is left frozen far out: a running one is still drawn, and would hang in mid-stride
      if (a && dt > 0) { const who = wary(a.p as typeof j), far = dist(a.p, who.j); if (far <= 45 || (a.speed > .1 && far <= reach)) thinkAnimal(a, who, herd, t, dt) }
      if (!a || !root.visible) continue
      root.position.set(a.p.x, a.y, a.p.z)
      root.rotation.y = -a.yaw
      root.scale.setScalar(fade * m.size)
      sim = s; feet = a.y
      m.view.pose(dt, t, a.g, d, !compact)
      sim = null
    }

    for (const b of batches) b.n = 0
    for (const v of crabs) {
      const c = v.c
      if (!c) continue
      const d = dist(c.p, j), fade = 1 - smooth(31, 43, d)
      if (!shown || fade <= 0) continue
      // a swing or a tidecall within 4 m sends them off for 1.6 s
      if (s.combat.strike > .8 && d < 4) v.scare = 1.6
      v.scare = Math.max(0, v.scare - dt)
      thinkCrab(c, s, t, dt, v.scare > 0)
      v.face += Math.atan2(Math.sin(c.yaw - v.face), Math.cos(c.yaw - v.face)) * Math.min(1, dt * 10)
      v.gait += c.speed * dt * 22
      // each crab keeps its own time; calm, it rocks and picks at the sand with one claw and then the other
      const own = c.home.x * 3 + c.home.z, up = c.threat, calm = 1 - up
      // sunk a little: the belly sits low and the leg tips rest on the sand
      v.obj.position.set(c.p.x, c.y - .035 * fade + (c.speed ? Math.abs(Math.sin(v.gait)) * .02 : calm * Math.sin(t * 1.7 + own) * .008), c.p.z)
      v.obj.rotation.set(0, -v.face, c.speed ? Math.sin(v.gait) * .05 : Math.sin(t * (1.1 + up * 4) + own) * (.035 + up * .05))
      v.obj.scale.setScalar(fade * 1.6) // smaller and the game camera does not find it
      v.legs.forEach((leg, i) => { leg.rotation.y = c.speed ? Math.sin(v.gait + i * 1.7) * .45 : 0; leg.rotation.z = c.speed ? Math.cos(v.gait + i * 1.7) * .16 : 0 })
      // claws up, spread and waving when you come near
      v.claws.forEach((claw, i) => {
        const side = i ? 1 : -1, pick = calm * Math.max(0, Math.sin(t * 2.6 + i * Math.PI + own))
        claw.rotation.set(up * (1 + Math.sin(t * 9 + i * 2.4) * .2) + pick * .55, side * (pick * .35 - up * .3), side * up * Math.sin(t * 13 + i * 2) * .18)
        claw.scale.setScalar(1 + up * .15) // a threat has to read from the game camera
      })
      v.obj.updateMatrixWorld(true)
      if (batches.length) for (const { node, part } of v.parts) { const b = batches[part]; b.mesh.setMatrixAt(b.n++, posed.multiplyMatrices(node.matrixWorld, b.offset)) }
    }
    for (const { mesh, n } of batches) {
      mesh.count = n
      mesh.visible = n > 0
      if (!n) continue
      mesh.instanceMatrix.clearUpdateRanges()
      mesh.instanceMatrix.addUpdateRange(0, n * 16)
      mesh.instanceMatrix.needsUpdate = true
    }
  }
}
