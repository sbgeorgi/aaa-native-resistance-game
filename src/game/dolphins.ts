import * as T from 'three'
import { clone } from 'three/addons/utils/SkeletonUtils.js'
import { requestCreature } from './creatures'
import { createPod, DOLPHIN_SPRAY, type Hull, type PodEnv } from './dolphin-pod'
import { fieldLit } from './depths/light'
import { rival } from './fleet'
import { campaign } from './missions'
import type { Simulation } from './simulation'
import { sound } from './sound'
import { clamp, dist, type Point } from './world'

// The pod's bodies (public/creatures/dolphin.glb, tools/kiln/examples/tideborn/dolphin.py). One pod per simulation, so the shared test
// host's journeys do not move each other's.
type Body = { root: T.Object3D; lines: T.Object3D[]; mixer: T.AnimationMixer; beat: T.AnimationAction; spine: Joint[]; arch: number }
type Joint = { bone: T.Object3D; axis: T.Vector3; bend: number; put: T.Quaternion }
// in the air the back arches, nose along the arc and tail trailing: about 19 degrees over the spine
const ARCH = [['Head', -.05], ['Chest', -.04], ['Tail1', .05], ['Tail2', .06], ['Tail3', .07], ['Tail4', .07]] as const

// compile: builds shaders off the frame, so the first pod does not freeze the helm
export function createDolphins(scene: T.Scene, compact: boolean, compile?: (o: T.Object3D) => Promise<unknown>) {
  const pods = new WeakMap<Simulation, { pod: ReturnType<typeof createPod>; time: number; size: number[] }>()
  let bodies: Body[] | undefined, loading = false, sim: Simulation
  const hulls: Hull[] = [], spare: Hull[] = []
  const body = (x: number, z: number, yaw: number, half: number, beam: number, draft: number, ama = 0) => {
    const h = (spare[hulls.length] ??= { x: 0, z: 0, yaw: 0, half: 0, beam: 0, draft: 0 })
    h.x = x; h.z = z; h.yaw = yaw; h.half = half; h.beam = beam; h.draft = draft; h.ama = ama
    hulls.push(h)
  }
  // the canoe designs (below type 3) carry an outrigger to starboard
  const hull = (p: Point & { yaw: number }, type: number) => {
    const big = type >= 4, mid = type >= 2
    body(p.x, p.z, p.yaw, big ? 11 : mid ? 5.5 : 3.6, big ? 3.8 : mid ? 1.8 : 1.1, big ? 2.4 : mid ? 1 : .6, type < 3 ? 1.1 : 0)
  }
  const great = () => env.mode === 'sail' && hulls[0].half > 8
  const env: PodEnv = {
    hero: { x: 0, z: 0 }, yaw: 0, mode: null, quiet: false, gone: false, size: 3, hulls,
    floor: (p) => sim.floor(p),
    surface: (p) => sim.surface(p),
    splash(p, y, size, yaw) {
      if (!bodies || (!size && great())) return // no dolphin, no splash; and from 40 m a fin's foam is a row of white dashes
      sim.emit({ kind: 'spray', radius: size * (great() ? 1.8 : 1), p: { x: p.x, z: p.z }, y: y + .1, color: DOLPHIN_SPRAY, angle: yaw, entry: size > .7, far: great() })
      const near = 1 - dist(p, sim.j) / 24
      if (near > 0 && size) sound.footfall('surf', near * size * .45)
    },
  }

  // the look's ink fades out by 30 m and she watches a great ship's pod from 40: there they carry their own, a hull turned inside out
  const rim = new T.MeshBasicMaterial({ color: 0x1c2a4a, side: T.BackSide })
  rim.onBeforeCompile = (shader) => { shader.vertexShader = shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n\ttransformed += normal * .025;') }

  function load(low: boolean) {
    const model = requestCreature('dolphin', low)
    if (typeof model === 'string') return
    loading = true
    const made = [0, 1, 2, 3].map(() => {
      const root = clone(model.scene), turned = new T.Group()
      root.rotation.y = Math.PI // the forge exports face +Z
      turned.add(root)
      turned.rotation.order = 'YXZ'
      turned.name = 'dolphin'
      const skins: T.SkinnedMesh[] = []
      root.traverse((o) => { if (o instanceof T.SkinnedMesh) skins.push(o) })
      const lines = skins.map((o) => {
        fieldLit(o.material as T.MeshStandardMaterial)
        const line = new T.SkinnedMesh(o.geometry, rim)
        line.bind(o.skeleton, o.bindMatrix)
        line.position.copy(o.position); line.quaternion.copy(o.quaternion); line.scale.copy(o.scale)
        line.frustumCulled = o.frustumCulled
        o.parent!.add(line)
        return line
      })
      const mixer = new T.AnimationMixer(root), beat = mixer.clipAction(model.clips[0])
      beat.play()
      // the axis across its back, in each joint's parent frame (turned is still unrotated here)
      turned.updateMatrixWorld(true)
      const spine = ARCH.flatMap(([name, bend]) => {
        const bone = root.getObjectByName(name)
        if (!bone?.parent) return []
        const axis = new T.Vector3(1, 0, 0).applyQuaternion(bone.parent.getWorldQuaternion(new T.Quaternion()).invert())
        return [{ bone, axis, bend, put: new T.Quaternion() }]
      })
      turned.visible = false
      scene.add(turned)
      return { root: turned, lines, mixer, beat, spine, arch: 0 }
    })
    if (compile) void Promise.all(made.map((b) => compile(b.root))).then(() => { bodies = made })
    else bodies = made
  }

  return (s: Simulation) => {
    sim = s
    let own = pods.get(s)
    if (!own) pods.set(s, (own = { pod: createPod(7411), time: s.time, size: [] }))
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
      // hers first: her boat, or in the water her own body
      if (s.sailing) hull({ x: j.x, z: j.z, yaw: s.boatYaw }, j.aboard)
      else body(j.x, j.z, s.facing, 1.2, .7, 1.2)
      if (j.moored) hull(j.moored, j.moored.type)
      for (const v of s.traffic.vessels) hull(v, v.type)
      if (s.task?.kind === 'race') hull(rival(s.time - s.raceTime), 0)
    }
    pod.update(env, dt)
    if (!bodies) {
      if (!loading && pod.dolphins.some((d) => d.shown)) load(low)
      if (!bodies) return
    }
    rim.visible = great()
    for (let i = 0; i < bodies.length; i++) {
      const d = pod.dolphins[i], b = bodies[i]
      // an outsize bottlenose beside a great ship: she is watched from 40 m off, mostly end-on
      const size = great() ? 2 : 1
      // stepping off her: they change size only out of sight, under the water. Kept per pod: the bodies are shared
      if (!own.size[i] || !d.shown || (!d.air && d.y < -.9)) own.size[i] = size
      if (!b.root.visible) b.arch = 0
      b.root.visible = d.shown
      if (!d.shown) continue
      b.root.scale.setScalar(own.size[i])
      // under the water the outline turns a body into a black blot
      const up = d.y > env.surface(d) - .3
      for (const line of b.lines) line.visible = up
      b.root.position.set(d.x, d.y, d.z)
      b.root.rotation.set(d.pitch, -d.yaw, d.roll)
      // the clip is one stroke: the pod says where in it, and how much of it shows (the rest is the straight body)
      b.beat.time = ((d.phase / (Math.PI * 2)) % 1) * b.beat.getClip().duration
      b.beat.weight = d.beat
      // the mixer only writes a joint whose value changed, so the last arch comes off first
      for (const q of b.spine) q.bone.quaternion.premultiply(q.put.invert())
      b.mixer.update(0)
      b.arch += ((d.air ? 1 : 0) - b.arch) * Math.min(1, dt * 7)
      for (const q of b.spine) q.bone.quaternion.premultiply(q.put.setFromAxisAngle(q.axis, q.bend * b.arch))
    }
  }
}
