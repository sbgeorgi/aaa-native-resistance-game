import * as T from 'three'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { requestCreature } from './creatures'
import { createPod, type Hull, type PodEnv } from './dolphin-pod'
import { fieldLit } from './depths/light'
import { campaign } from './missions'
import type { Simulation } from './simulation'
import { sound } from './sound'
import { clamp, dist, type Point } from './world'

// The pod's bodies (public/creatures/dolphin.glb, tools/kiln/examples/tideborn/dolphin.py). One pod per simulation, so the shared test
// host's journeys do not move each other's.
type Body = { root: T.Object3D; mixer: T.AnimationMixer; beat: T.AnimationAction }

export function createDolphins(scene: T.Scene, compact: boolean) {
  const pods = new WeakMap<Simulation, { pod: ReturnType<typeof createPod>; time: number }>()
  let bodies: Body[] | undefined, sim: Simulation
  const hulls: Hull[] = [], spare: Hull[] = []
  const hull = (p: Point & { yaw: number; type: number }) => {
    const h = (spare[hulls.length] ??= { x: 0, z: 0, yaw: 0, half: 0, beam: 0, draft: 0 })
    const big = p.type >= 4, mid = p.type >= 2
    h.x = p.x; h.z = p.z; h.yaw = p.yaw
    h.half = big ? 11 : mid ? 5.5 : 3.6
    h.beam = big ? 3.8 : mid ? 1.8 : 1.1
    h.draft = big ? 2.4 : mid ? 1 : .6
    hulls.push(h)
  }
  const env: PodEnv = {
    hero: { x: 0, z: 0 }, yaw: 0, mode: null, quiet: false, gone: false, size: 3, hulls,
    floor: (p) => sim.floor(p),
    surface: (p) => sim.surface(p),
    splash(p, y, size, yaw) {
      sim.emit({ kind: 'spray', radius: size, p: { x: p.x, z: p.z }, y: y + .1, color: 0xdff6ff, angle: yaw })
      const near = 1 - dist(p, sim.j) / 24
      if (near > 0) sound.footfall('surf', near * size * .45)
    },
  }

  function load(low: boolean) {
    const model = requestCreature('dolphin', low)
    if (typeof model === 'string') return
    bodies = [0, 1, 2, 3].map(() => {
      const root = clone(model.scene), turned = new T.Group()
      root.rotation.y = Math.PI // the forge exports face +Z
      turned.add(root)
      turned.rotation.order = 'YXZ'
      turned.name = 'dolphin'
      root.traverse((o) => { if (o instanceof T.SkinnedMesh) fieldLit(o.material as T.MeshStandardMaterial) })
      const mixer = new T.AnimationMixer(root), beat = mixer.clipAction(model.clips[0])
      beat.play()
      scene.add(turned)
      return { root: turned, mixer, beat }
    })
  }

  return (s: Simulation) => {
    sim = s
    let own = pods.get(s)
    if (!own) pods.set(s, (own = { pod: createPod(7411), time: s.time }))
    const j = s.j, dt = clamp(s.time - own.time, 0, .2), low = compact || s.settings.quality === 'Performance', { pod } = own
    own.time = s.time
    env.hero = j
    env.mode = s.sailing ? 'sail' : s.swimming ? 'swim' : null
    env.yaw = s.sailing ? s.boatYaw : s.facing
    env.quiet = s.inBattle
    // the prologue's raid on the harbour, the memory of the drowning and the drowning itself
    env.gone = s.below || s.flashback || s.drowning || (!s.field && campaign[j.mission]?.id === 'P-3')
    env.size = low ? 2 : 3 + (Math.floor(s.time / 90) & 1)
    hulls.length = 0
    if (env.mode) {
      if (s.sailing) hull({ x: j.x, z: j.z, yaw: s.boatYaw, type: j.aboard })
      if (j.moored) hull(j.moored)
      for (const v of s.traffic.vessels) hull(v)
    }
    pod.update(env, dt)
    if (!bodies) {
      if (pod.dolphins.some((d) => d.shown)) load(low)
      if (!bodies) return
    }
    for (let i = 0; i < bodies.length; i++) {
      const d = pod.dolphins[i], b = bodies[i]
      b.root.visible = d.shown
      if (!d.shown) continue
      b.root.position.set(d.x, d.y, d.z)
      b.root.rotation.set(d.pitch, -d.yaw, d.roll)
      // the clip is one stroke: the pod says where in it, and how much of it shows (the rest is the straight body)
      b.beat.time = ((d.phase / (Math.PI * 2)) % 1) * b.beat.getClip().duration
      b.beat.weight = d.beat
      b.mixer.update(0)
    }
  }
}
