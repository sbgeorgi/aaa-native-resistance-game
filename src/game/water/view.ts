// Draws what Simulation.water holds: gates and hoops, the harbour board, rod, line and fish, shot in the air and where the guns are laid.
// The files in /water are kiln's (tools/kiln/examples/tideborn: fish.py, water-gear.py).
import { LineView } from './view-line'
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import type { Simulation } from '../simulation'
import { clamp, delta, dist, ground, mix, step, tau, type Point } from '../world'
import { elevate } from './gunnery'
import type { Mark } from './regatta'

const MAX_BALLS = 72, LINE = 40
const M = new T.Matrix4(), Q = new T.Quaternion(), E = new T.Euler(0, 0, 0, 'YXZ'), P = new T.Vector3(), S = new T.Vector3(1, 1, 1), A = new T.Vector3()
type Ready = (o: T.Object3D) => Promise<void> | void

export class WaterView {
  private readonly root = new T.Group()
  private readonly loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
  private readonly models = new Map<string, T.Object3D | 'loading' | 'failed'>()
  private readonly pool = new Map<string, T.Object3D[]>()
  private readonly used = new Map<string, number>()
  private readonly balls: T.InstancedMesh
  private readonly trails: T.LineSegments
  private readonly trail = new Float32Array(MAX_BALLS * 6)
  private readonly line: T.Line
  private readonly linePos = new Float32Array(LINE * 3)
  private readonly arc: T.Line
  private readonly arcPos = new Float32Array(LINE * 3)
  private readonly mark: T.Mesh
  private readonly beams: T.InstancedMesh
  private readonly minnows: T.InstancedMesh
  private readonly bend = { value: 0 }
  private readonly swim = { value: 0.05 }
  private yaw = 0
  private roll = 0
  private tip = new T.Vector3()
  private readonly deep: LineView
  constructor(scene: T.Scene, private readonly low: boolean, private readonly warm?: Ready) {
    scene.add(this.root)
    const iron = new T.MeshStandardMaterial({ color: 0x15171a, roughness: 0.42, metalness: 0.85 })
    this.balls = new T.InstancedMesh(new T.SphereGeometry(0.17, 12, 8), iron, MAX_BALLS)
    this.balls.count = 0
    this.balls.frustumCulled = false
    const tg = new T.BufferGeometry().setAttribute('position', new T.BufferAttribute(this.trail, 3).setUsage(T.DynamicDrawUsage))
    this.trails = new T.LineSegments(tg, new T.LineBasicMaterial({ color: 0xd9dcd6, transparent: true, opacity: 0.34, depthWrite: false }))
    this.trails.frustumCulled = false
    const lg = new T.BufferGeometry().setAttribute('position', new T.BufferAttribute(this.linePos, 3).setUsage(T.DynamicDrawUsage))
    this.line = new T.Line(lg, new T.LineBasicMaterial({ color: 0xf2ead0, transparent: true, opacity: 0.85 }))
    this.line.frustumCulled = false
    const ag = new T.BufferGeometry().setAttribute('position', new T.BufferAttribute(this.arcPos, 3).setUsage(T.DynamicDrawUsage))
    this.arc = new T.Line(ag, new T.LineBasicMaterial({ color: 0xffd98a, transparent: true, opacity: 0.8, depthWrite: false }))
    this.arc.frustumCulled = false
    this.mark = new T.Mesh(new T.RingGeometry(0.82, 1, 48).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: 0xffd98a, transparent: true, opacity: 0.75, depthWrite: false, depthTest: false, side: T.DoubleSide }))
    this.mark.renderOrder = 20
    // a soft standing light over the next gate: bright at the water, gone at mast height
    const tall = new T.CylinderGeometry(0.34, 0.5, 9, 14, 1, true).translate(0, 4.5, 0), shade = new Float32Array(tall.attributes.position.count * 3)
    for (let i = 0; i < shade.length / 3; i++) shade.fill(Math.max(0, 1 - tall.attributes.position.getY(i) / 9) ** 1.6 * 0.6, i * 3, i * 3 + 3)
    tall.setAttribute('color', new T.BufferAttribute(shade, 3))
    this.beams = new T.InstancedMesh(tall, new T.MeshBasicMaterial({ color: 0xffd27a, vertexColors: true, blending: T.AdditiveBlending, transparent: true, depthWrite: false, side: T.DoubleSide, fog: false }), 2)
    this.beams.count = 0
    this.beams.frustumCulled = false
    const small = new T.SphereGeometry(1, 8, 6).scale(0.035, 0.05, 0.17)
    this.minnows = new T.InstancedMesh(small, new T.MeshStandardMaterial({ color: 0xcfdde0, roughness: 0.2, metalness: 0.55 }), low ? 24 : 72)
    this.minnows.count = 0
    this.minnows.frustumCulled = false
    this.root.add(this.balls, this.trails, this.line, this.arc, this.mark, this.beams, this.minnows)
    this.deep = new LineView(this.root, (...a) => this.put(...a), low)
  }
  /** The model once it is in; asking starts the download */
  private model(id: string) {
    const held = this.models.get(id)
    if (held === undefined) {
      this.models.set(id, 'loading')
      this.loader.loadAsync(`/water/${id}${this.low ? '-lod' : ''}.glb`).then(async (g) => {
        g.scene.traverse((o) => {
          if (!(o instanceof T.Mesh)) return
          o.castShadow = !this.low
          o.receiveShadow = true
          const m = o.material as T.MeshStandardMaterial
          for (const t of [m.map, m.normalMap, m.roughnessMap]) if (t) t.anisotropy = this.low ? 1 : 8
          if (id.startsWith('fish-')) {
            m.envMapIntensity = 1.35
            m.alphaToCoverage = false
            this.wriggle(m)
          }
        })
        await this.warm?.(g.scene)
        this.models.set(id, g.scene)
      }).catch(() => this.models.set(id, 'failed'))
      return null
    }
    return held instanceof T.Object3D ? held : null
  }
  /** A swimming body: a wave runs down it and grows toward the tail */
  private wriggle(m: T.MeshStandardMaterial) {
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uBend = this.bend
      sh.uniforms.uSwim = this.swim
      sh.vertexShader = 'uniform float uBend; uniform float uSwim;\n' + sh.vertexShader.replace('#include <begin_vertex>', `
        #include <begin_vertex>
        float back = clamp(0.62 - position.z, 0.0, 1.2);
        transformed.x += sin(uBend - back * 5.2) * uSwim * back * back;`)
    }
    m.customProgramCacheKey = () => 'tideborn-fish-1'
  }
  private put(id: string, x: number, y: number, z: number, ry = 0, rx = 0, rz = 0, s = 1) {
    const src = this.model(id)
    if (!src) return null
    const list = this.pool.get(id) ?? this.pool.set(id, []).get(id)!, n = this.used.get(id) ?? 0
    this.used.set(id, n + 1)
    let o = list[n]
    if (!o) {
      o = list[n] = src.clone()
      this.root.add(o)
    }
    o.visible = true
    o.position.set(x, y, z)
    o.rotation.set(rx, ry, rz, 'YXZ')
    o.scale.setScalar(s)
    return o
  }
  sync(s: Simulation, dt: number) {
    this.used.clear()
    this.root.visible = !s.below
    if (!s.below) {
      this.harbour(s)
      this.course(s)
      this.fishing(s, dt)
      this.shot(s)
      this.deep.sync(s, dt)
    }
    for (const [id, list] of this.pool) for (let k = this.used.get(id) ?? 0; k < list.length; k++) list[k].visible = false
  }
  private harbour(s: Simulation) {
    if (s.location >= 8) return
    const b = s.water.board(s.location)
    if (dist(b, s.j) < 130) this.put('harbour-board', b.x, ground(b) - 0.05, b.z, Math.PI / 2 + 0.25)
  }
  private course(s: Simulation) {
    const r = s.water.regatta.run, t = s.time
    this.beams.count = 0
    if (!r) return
    ;(this.beams.material as T.MeshBasicMaterial).opacity = r.trial.kind === 'dive' ? 0.16 : 0.8
    const marks = r.trial.marks, dive = r.trial.kind === 'dive', last = marks.length - 1
    const post = (big: boolean, m: Mark, side: number, k: number) => { // red to port, blue to starboard; the start and finish stand taller
      const p = step(m, m.yaw + Math.PI / 2, side * (m.w / 2)), y = s.surface(p), lean = (s.surface({ x: p.x + 0.8, z: p.z }) - y) * 0.7, pitch = (s.surface({ x: p.x, z: p.z + 0.8 }) - y) * 0.7
      this.put(side < 0 ? 'race-buoy' : 'race-buoy-blue', p.x, y - 0.03, p.z, -m.yaw + (side < 0 ? Math.PI : 0), pitch + 0.03 * Math.sin(t * 1.3 + k), -lean + 0.04 * Math.sin(t * 1.1 + k * 2), big ? 1.7 : 1.25)
      return { ...p, y }
    }
    if (dive) {
      for (let k = r.next; k < marks.length; k++) {
        const m = marks[k], next = k === r.next
        if (m.y === 0) {
          post(false, m, 0, k)
          if (next) this.beam(0, m.x, s.surface(m), m.z, 1.2)
        } else {
          this.put('swim-hoop', m.x, m.y!, m.z, -m.yaw, 0, 0.05 * Math.sin(t + k), next ? 1.2 + 0.05 * Math.sin(t * 4) : 1.05)
          if (next) this.beam(0, m.x, m.y! - 1.5, m.z, 0.8)
        }
      }
      return
    }
    // the start line, then every gate; far ones are left out on small machines
    if (r.next === 0) for (const side of [-1, 1]) post(true, { ...r.trial.start, w: marks[0].w }, side, 90 + side)
    for (let k = r.next; k < marks.length; k++) {
      if (this.low && k > r.next + 2) break
      const m = marks[k]
      for (const [n, side] of [-1, 1].entries()) {
        const at = post(k === last && r.trial.kind !== 'swim', m, side, k * 2 + n)
        if (k === r.next) this.beam(n, at.x, at.y, at.z, 1)
      }
    }
  }
  private beam(n: number, x: number, y: number, z: number, k: number) {
    this.beams.setMatrixAt(n, M.compose(P.set(x, y, z), Q.identity(), S.set(k, k, k)))
    this.beams.count = Math.max(this.beams.count, n + 1)
    this.beams.instanceMatrix.needsUpdate = true
  }
  private fishing(s: Simulation, dt: number) {
    const a = s.water.angling, t = s.time, on = a.active, h = a.hooked
    this.line.visible = false
    this.minnows.count = 0
    // baitfish break the surface over a shoal: this is how you find one
    if (!s.diving) {
      let n = 0
      for (const [i, o] of a.shoals().entries()) {
        if (dist(o, s.j) > 150) continue
        for (let k = 0; k < (this.low ? 6 : 14) && n < this.minnows.instanceMatrix.count; k++) {
          const seed = i * 31 + k * 7.13, beat = (t * 0.55 + seed) % 1.9, u = beat / 0.55
          if (u > 1) continue
          const turn = Math.floor((t * 0.55 + seed) / 1.9) * 2.4 + seed, r = o.r * (0.2 + 0.8 * Math.abs(Math.sin(turn * 3.1))), dir = turn * 1.7
          const p = step(step(o, turn, r), dir, u * 1.3)
          E.set(-(0.5 - u) * 2, -dir + Math.PI, 0)
          this.minnows.setMatrixAt(n++, M.compose(P.set(p.x, s.surface(p) + Math.sin(u * Math.PI) * 0.55 - 0.05, p.z), Q.setFromEuler(E), S.set(1, 1, 1)))
        }
      }
      this.minnows.count = n
      this.minnows.instanceMatrix.needsUpdate = true
    }
    if (!on) return
    const boat = s.sailing, hand = s.j, load = h?.load ?? 0.1, face = a.phase === 'fight' ? a.yaw + (h?.off ?? 0) * 0.6 : a.yaw
    this.yaw += delta(this.yaw, face) * clamp(dt * 7)
    // the rod: back for the cast, bowed under load, leaned against the run
    const wind = a.phase === 'aim' ? 0.5 + a.power * 0.75 : a.phase === 'fly' ? mix(1.1, 0.35, clamp(a.t * 5)) : 0.5 + (a.reeling ? 0.12 * Math.sin(t * 5) : 0) + load * 0.24
    const grip = step(step(hand, this.yaw + Math.PI / 2, 0.24), this.yaw, 0.36), y = s.y + (boat && s.j.aboard < 4 ? 0.82 : 1.08)
    const lean = a.lean * 0.7
    this.put('fishing-rod', grip.x, y, grip.z, -this.yaw - lean, wind, 0, 1.15)
    E.set(wind, -this.yaw - lean, 0)
    this.tip.set(0, 0, -2.76).applyEuler(E).add(A.set(grip.x, y, grip.z))
    if (a.phase === 'ready' || a.phase === 'aim' || a.phase === 'lost') return
    if (a.phase === 'landed' && a.last) {
      // held up to be looked at, turning in the light
      const c = a.last, show = step(hand, this.yaw + 0.5, 1.15 + Math.min(1.1, c.long * 0.35)), up = s.y + (boat ? 1.5 : 1.45) + 0.04 * Math.sin(t * 2), size = Math.min(1.9, c.long)
      this.swim.value = 0.05 + 0.12 * Math.max(0, 1 - a.t * 0.5)
      this.bend.value = t * 13
      this.put('fish-' + c.fish.id, show.x, up + 0.35 * clamp(1 - a.t * 2), show.z, -this.yaw + Math.PI / 2 + Math.sin(t * 0.8) * 0.5, -0.12, 0, size)
      return
    }
    const sea = s.surface(a.float), fly = a.phase === 'fly' ? clamp(a.t / 0.85) : 1
    const end = P.set(mix(this.tip.x, a.float.x, fly), a.phase === 'fly' ? mix(this.tip.y, sea, fly) + Math.sin(fly * Math.PI) * 3.2 : sea + 0.03 - a.dip * 0.3, mix(this.tip.z, a.float.z, fly))
    if (h && a.phase === 'fight') {
      const run = h.mood === 'run' ? 1.6 : h.mood === 'circle' ? 1 : 0.7, leap = h.high > 0
      this.bend.value += dt * (7 + run * 8 + (leap ? 14 : 0))
      this.swim.value = mix(this.swim.value, leap ? 0.42 : h.mood === 'spent' ? 0.05 : 0.2, clamp(dt * 6))
      const spent = h.mood === 'spent'
      this.roll = mix(this.roll, spent ? 1.35 : leap ? Math.sin(t * 9) * 0.6 : 0, clamp(dt * 4))
      const k = 1 - h.moodT / 1.15, y1 = leap ? sea + h.high : spent ? sea - 0.02 : sea - 0.12 - h.deep
      const toward = leap || h.mood === 'run' ? a.yaw + h.off + h.side * 1.15 : a.yaw + h.off + h.side * 1.5
      this.put('fish-' + h.fish.id, a.float.x, y1, a.float.z, -toward + Math.PI, leap ? -mix(0.95, -0.95, clamp(k)) : 0, this.roll, h.long)
      end.y = y1
    } else {
      const tilt = a.phase === 'fly' ? t * 9 : 0.12 * Math.sin(t * 2.1) + a.dip * 0.5
      this.put('line-float', end.x, end.y, end.z, 0, tilt, 0.1 * Math.cos(t * 1.7), 1.9)
    }
    // the line hangs in its own weight and straightens as it loads
    const sag = a.phase === 'fight' ? Math.max(0, 0.9 - load * 1.4) : a.phase === 'fly' ? 0.2 : 0.75, len = this.tip.distanceTo(end)
    for (let n = 0; n < LINE; n++) {
      const u = n / (LINE - 1), g = Math.sin(Math.PI * u) * sag * len * 0.1
      this.linePos[n * 3] = mix(this.tip.x, end.x, u)
      this.linePos[n * 3 + 1] = Math.max(mix(this.tip.y, end.y, u) - g, u < 0.9 ? s.surface({ x: this.linePos[n * 3], z: mix(this.tip.z, end.z, u) }) + 0.02 : -99)
      this.linePos[n * 3 + 2] = mix(this.tip.z, end.z, u)
    }
    ;(this.line.material as T.LineBasicMaterial).color.setHex(load > 0.86 ? 0xff7a55 : 0xf2ead0)
    this.line.geometry.attributes.position.needsUpdate = true
    this.line.visible = true
  }
  private shot(s: Simulation) {
    const g = s.water.guns, n = Math.min(MAX_BALLS, g.balls.length)
    for (let k = 0; k < n; k++) {
      const b = g.balls[k], q = (b.shot === 'grape' ? 0.45 : 1) * (b.big ? 1 : 0.75)
      this.balls.setMatrixAt(k, M.compose(P.set(b.x, b.y, b.z), Q.setFromEuler(E.set(b.age * 9, 0, 0)), S.set(q * (b.shot === 'chain' ? 2.6 : 1), q, q)))
      this.trail.set([b.x, b.y, b.z, b.x - b.vx * 0.07, b.y - b.vy * 0.07, b.z - b.vz * 0.07], k * 6)
    }
    S.set(1, 1, 1)
    this.balls.count = n
    this.balls.instanceMatrix.needsUpdate = true
    this.trails.geometry.setDrawRange(0, n * 2)
    this.trails.geometry.attributes.position.needsUpdate = true
    this.arc.visible = this.mark.visible = g.aiming !== 0
    if (!g.aiming) return
    const beam = s.boatYaw + (g.aiming * Math.PI) / 2, from = step(s.j, beam, 4.2), deck = s.surface(s.j) + 2.9, e = elevate(g.range, deck), c = 74 * Math.cos(e), up = 74 * Math.sin(e)
    const foe = g.target(g.aiming), aim = foe ? Math.atan2(foe.x - from.x, from.z - foe.z) : beam, dir = Math.abs(delta(beam, aim)) < 0.62 ? aim : beam
    let to: Point = from
    const over = (g.range / c) * 1.02
    for (let k = 0; k < LINE; k++) {
      const u = (k / (LINE - 1)) * over, p = step(from, dir, c * u)
      this.arcPos.set([p.x, Math.max(deck + up * u - 10.5 * u * u, s.surface(p) + 0.05), p.z], k * 3)
      to = p
    }
    this.arc.geometry.attributes.position.needsUpdate = true
    const near = foe && Math.abs(dist(from, foe) - g.range) < 7
    this.mark.position.set(to.x, s.surface(to) + 0.12, to.z)
    this.mark.scale.set(5.6, 1, 5.6)
    ;(this.mark.material as T.MeshBasicMaterial).color.setHex(near ? 0x8dff9e : 0xffd98a)
    ;(this.arc.material as T.LineBasicMaterial).color.setHex(near ? 0x8dff9e : 0xffd98a)
  }
  dispose() {
    this.deep.dispose()
    this.root.removeFromParent()
    for (const o of [this.balls, this.beams, this.minnows]) o.dispose()
    this.root.traverse((o) => {
      if (o instanceof T.Mesh || o instanceof T.Line) {
        o.geometry.dispose()
        for (const m of [o.material].flat() as T.MeshStandardMaterial[]) {
          for (const x of [m.map, m.normalMap, m.roughnessMap, m.metalnessMap]) x?.dispose()
          m.dispose()
        }
      }
    })
  }
}
