// Draws what Simulation.water holds: gates and hoops, the harbour board, rod, line and fish, shot in the air and where the guns are laid.
// The files in /water are kiln's (tools/kiln/examples/tideborn: fish.py, water-gear.py).
import { LineView } from './view-line'
import { flame } from '../flame'
import * as T from 'three'
import { Line2 } from 'three/addons/lines/Line2.js'
import { LineGeometry } from 'three/addons/lines/LineGeometry.js'
import { LineMaterial } from 'three/addons/lines/LineMaterial.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import type { Simulation } from '../simulation'
import { clamp, delta, dist, ground, mix, step, tau, type Point } from '../world'
import type { Catch, Hooked } from './angling'
import { elevate } from './gunnery'
import type { Mark } from './regatta'

const MAX_BALLS = 72, LINE = 40, RINGS = 20, DROPS = 260
// the rod model runs from the grip to -ROD along z; the game draws it this much larger
const ROD = 2.4, RODS = 1.15
// half width of a fish seen from above, nose to tail, as a share of its length
const SHAPE = [0.004, 0.055, 0.095, 0.118, 0.128, 0.124, 0.11, 0.092, 0.072, 0.05, 0.032, 0.022, 0.03, 0.068, 0.12, 0.028]
// where the fires stand along a deck, in the order they catch
const DECK = [-3.5, 0, 3.5, 1.6]
/** A round glow, white at the heart and orange at the rim */
function glowMap() {
  const px = new Uint8Array(32 * 32 * 4)
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) {
    const a = Math.max(0, 1 - Math.hypot(x - 15.5, y - 15.5) / 15.5)
    px.set([255, 110 + 145 * a * a, 40 + 200 * a * a * a, 255 * a * Math.min(1, a * 2)], (y * 32 + x) * 4)
  }
  const t = new T.DataTexture(px, 32, 32)
  t.colorSpace = T.SRGBColorSpace
  t.magFilter = t.minFilter = T.LinearFilter
  t.needsUpdate = true
  return t
}
const G = new T.Vector3(), B = new T.Vector3(), END = new T.Vector3(), QI = new T.Quaternion(), C = new T.Color()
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
  private readonly line: Line2
  private readonly linePos = new Float32Array(LINE * 3)
  private readonly rodPull = { value: new T.Vector2() }
  private readonly rings: T.InstancedMesh
  private readonly ringAt = new Float32Array(RINGS * 4).fill(-9)
  private ringNext = 0
  private ringWait = 0
  private readonly shadow: T.Mesh
  private readonly fin: T.Mesh
  private readonly drops: T.InstancedMesh
  /** x, y, z, vx, vy, vz, born, size */
  private readonly drop = new Float32Array(DROPS * 8).fill(-9)
  private dropNext = 0
  private palm?: T.Object3D
  private palmL?: T.Object3D
  private dripAt = 0
  private sought = -9
  private load = 0
  private heading = 0
  private wag = 0
  private high = false
  private readonly arc: Line2
  private readonly arcPos = new Float32Array(LINE * 3)
  private readonly mark: T.Mesh
  private readonly beams: T.InstancedMesh
  private readonly halo: T.Mesh<T.PlaneGeometry, T.ShaderMaterial>
  private readonly minnows: T.InstancedMesh
  private readonly bend = { value: 0 }
  private readonly swim = { value: 0.05 }
  private yaw = 0
  private roll = 0
  private readonly deep: LineView
  constructor(private readonly scene: T.Scene, private readonly low: boolean, private readonly warm?: Ready) {
    scene.add(this.root)
    const iron = new T.MeshStandardMaterial({ color: 0x15171a, roughness: 0.42, metalness: 0.85 })
    this.balls = new T.InstancedMesh(new T.SphereGeometry(0.17, 12, 8), iron, MAX_BALLS)
    this.balls.count = 0
    this.balls.frustumCulled = false
    const tg = new T.BufferGeometry().setAttribute('position', new T.BufferAttribute(this.trail, 3).setUsage(T.DynamicDrawUsage))
    this.trails = new T.LineSegments(tg, new T.LineBasicMaterial({ color: 0xd9dcd6, transparent: true, opacity: 0.34, depthWrite: false }))
    this.trails.frustumCulled = false
    // a line wide in pixels: one that is one pixel wide is lost against bright water
    this.line = new Line2(new LineGeometry().setPositions(new Float32Array(LINE * 3)), new LineMaterial({ color: 0xfff6dc, linewidth: 1.8, transparent: true, opacity: 0.95 }))
    this.line.frustumCulled = false
    this.rings = new T.InstancedMesh(new T.RingGeometry(0.93, 1, 40).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: 0xffffff, blending: T.AdditiveBlending, transparent: true, depthWrite: false, side: T.DoubleSide }), RINGS)
    for (let i = 0; i < RINGS; i++) this.rings.setColorAt(i, C.setScalar(0))
    this.rings.frustumCulled = false
    this.rings.count = 0
    this.shadow = this.silhouette()
    // a back fin cutting the surface: the thing the eye finds first at forty metres
    const blade = new T.Shape().moveTo(-0.5, 0).quadraticCurveTo(-0.05, 0.3, -0.32, 1).quadraticCurveTo(0.22, 0.7, 0.5, 0)
    this.fin = new T.Mesh(new T.ShapeGeometry(blade, 8).rotateY(-Math.PI / 2), new T.MeshStandardMaterial({ color: 0x1c2b33, roughness: 0.35, metalness: 0.2, side: T.DoubleSide }))
    this.fin.visible = false
    this.arc = new Line2(new LineGeometry().setPositions(this.arcPos), new LineMaterial({ color: 0xffd98a, linewidth: 4, transparent: true, opacity: 0.85, depthWrite: false }))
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
    // under water the next hoop itself glows: a soft ring of light round the garland
    this.halo = new T.Mesh(new T.PlaneGeometry(6, 6), new T.ShaderMaterial({
      transparent: true, depthWrite: false, blending: T.AdditiveBlending, side: T.DoubleSide, uniforms: { uK: { value: 1 } },
      vertexShader: 'varying vec2 v; void main(){ v=(uv-.5)*6.; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: 'uniform float uK; varying vec2 v; void main(){ float d=length(v)-1.95; float a=(exp(-d*d*16.)*.5+exp(-d*d*3.6)*.24)*uK; gl_FragColor=vec4(vec3(1.,.8,.42)*a,1.); }',
    }))
    this.halo.visible = false
    const small = new T.SphereGeometry(1, 8, 6).scale(0.035, 0.05, 0.17)
    this.minnows = new T.InstancedMesh(small, new T.MeshStandardMaterial({ color: 0xcfdde0, roughness: 0.2, metalness: 0.55 }), low ? 24 : 72)
    this.minnows.count = 0
    this.minnows.frustumCulled = false
    this.drops = new T.InstancedMesh(new T.OctahedronGeometry(1), new T.MeshBasicMaterial({ color: 0xf1fbff, transparent: true, opacity: 0.9, depthWrite: false }), DROPS)
    this.drops.count = 0
    this.drops.frustumCulled = false
    this.root.add(this.balls, this.trails, this.line, this.arc, this.mark, this.beams, this.halo, this.minnows, this.rings, this.shadow, this.fin, this.drops)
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
          if (id.startsWith('fishing-rod')) this.flex(m)
          if (id.startsWith('fish-')) {
            m.envMapIntensity = 1.35
            m.alphaToCoverage = false
            this.wriggle(m)
          }
        })
        // how far the belly hangs below the middle, per unit of length: where a hand goes under it
        if (id.startsWith('fish-')) g.scene.userData.belly = -new T.Box3().setFromObject(g.scene).min.y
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
  /** The rod bows toward what pulls it: most at the tip */
  private flex(m: T.MeshStandardMaterial) {
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uPull = this.rodPull
      if (!sh.vertexShader.includes('#include <begin_vertex>')) console.error('tideborn-rod: chunk missing')
      sh.vertexShader = 'uniform vec2 uPull;\n' + sh.vertexShader.replace('#include <begin_vertex>', `
        #include <begin_vertex>
        float q = clamp(-position.z / ${ROD.toFixed(2)}, 0.0, 1.2);
        transformed.xy += uPull * q * q;
        transformed.z += dot(uPull, uPull) / ${(ROD * 2).toFixed(2)} * q * q * q;`)
    }
    m.customProgramCacheKey = () => 'tideborn-rod-1'
  }
  /** The dark shape of a fish under the surface: three points across, soft at the edges, laid on the waves */
  private silhouette() {
    const n = SHAPE.length, rgba = new Float32Array(n * 3 * 4), index: number[] = []
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) rgba.set([0.004, 0.03, 0.05, k === 1 ? 1 : 0.08], (i * 3 + k) * 4)
    for (let i = 0; i < n - 1; i++) for (let k = 0; k < 2; k++) {
      const a = i * 3 + k
      index.push(a, a + 3, a + 1, a + 1, a + 3, a + 4)
    }
    const geo = new T.BufferGeometry().setAttribute('position', new T.BufferAttribute(new Float32Array(n * 9), 3).setUsage(T.DynamicDrawUsage)).setAttribute('color', new T.BufferAttribute(rgba, 4))
    geo.setIndex(index)
    const mesh = new T.Mesh(geo, new T.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: T.DoubleSide }))
    mesh.frustumCulled = false
    mesh.renderOrder = 3
    mesh.visible = false
    return mesh
  }
  private shape(s: Simulation, at: Point, yaw: number, long: number, fade: number) {
    const pos = this.shadow.geometry.attributes.position as T.BufferAttribute, n = SHAPE.length, fx = Math.sin(yaw), fz = -Math.cos(yaw)
    for (let i = 0; i < n; i++) {
      const u = i / (n - 1), along = (0.45 - u) * long, side = Math.sin(this.wag - u * 5) * u * u * long * 0.13
      for (let k = 0; k < 3; k++) {
        const across = side + (k - 1) * SHAPE[i] * long * 1.35
        P.set(at.x + fx * along - fz * across, 0, at.z + fz * along + fx * across)
        pos.setXYZ(i * 3 + k, P.x, s.surface(P) + 0.05, P.z)
      }
    }
    pos.needsUpdate = true
    ;(this.shadow.material as T.MeshBasicMaterial).opacity = fade
    this.shadow.visible = true
  }
  private ring(x: number, z: number, size: number, t: number) {
    this.ringAt.set([t, x, z, size], this.ringNext * 4)
    this.ringNext = (this.ringNext + 1) % RINGS
  }
  private ripples(s: Simulation) {
    let n = 0
    for (let i = 0; i < RINGS; i++) {
      const x = this.ringAt[i * 4 + 1], z = this.ringAt[i * 4 + 2], age = (s.time - this.ringAt[i * 4]) / 1.5
      if (age < 0 || age >= 1) continue
      const r = this.ringAt[i * 4 + 3] * (0.25 + age * 1.6)
      this.rings.setMatrixAt(n, M.compose(P.set(x, s.surface(P.set(x, 0, z)) + 0.06, z), Q.identity(), S.set(r, 1, r)))
      this.rings.setColorAt(n++, C.setScalar(0.5 * (1 - age) ** 2))
    }
    S.set(1, 1, 1)
    this.rings.count = n
    if ((this.rings.visible = n > 0)) this.rings.instanceMatrix.needsUpdate = this.rings.instanceColor!.needsUpdate = true
  }
  /** A crown of water thrown up where a body breaks the surface */
  private splash(x: number, y: number, z: number, long: number, t: number) {
    for (let n = 0; n < (this.low ? 28 : 96); n++) {
      const a = Math.random() * tau, out = (0.4 + Math.random() * 1.6) * Math.sqrt(long)
      this.drop.set([x + Math.sin(a) * long * 0.2, y, z + Math.cos(a) * long * 0.2, Math.sin(a) * out, (2 + Math.random() * 3.6) * Math.sqrt(long), Math.cos(a) * out, t, 0.018 + Math.random() * 0.03 * long], this.dropNext * 8)
      this.dropNext = (this.dropNext + 1) % DROPS
    }
  }
  /** One drop off a wet body lying along `yaw` */
  private drip(x: number, y: number, z: number, long: number, yaw: number, t: number) {
    const k = (Math.random() - 0.5) * long * 0.75
    this.drop.set([x + Math.sin(yaw) * k, y, z - Math.cos(yaw) * k, 0, -0.2, 0, t, 0.006 + Math.random() * 0.006], this.dropNext * 8)
    this.dropNext = (this.dropNext + 1) % DROPS
  }
  private fall(s: Simulation) {
    let n = 0
    for (let i = 0; i < DROPS; i++) {
      const d = this.drop, k = i * 8, age = s.time - d[k + 6]
      if (age < 0 || age > 1.3) continue
      const y = d[k + 1] + d[k + 4] * age - 4.9 * age * age
      if (y < d[k + 1] - (d[k + 4] < 0 ? 0.55 : 0.2)) continue
      const size = d[k + 7] * (1 - age / 1.5)
      this.drops.setMatrixAt(n++, M.compose(P.set(d[k] + d[k + 3] * age, y, d[k + 2] + d[k + 5] * age), Q.identity(), S.set(size, size * 1.8, size)))
    }
    S.set(1, 1, 1)
    this.drops.count = n
    if ((this.drops.visible = n > 0)) this.drops.instanceMatrix.needsUpdate = true
  }
  /** The hero's right hand in the world, so the rod sits in it */
  private hand(s: Simulation, out: T.Vector3) {
    const held = (o: T.Object3D) => (o.getWorldPosition(out), Math.hypot(out.x - s.j.x, out.z - s.j.z) < 1.3 && Math.abs(out.y - s.y - 0.9) < 1.3)
    if (this.palm && held(this.palm)) return true
    if (s.time - this.sought < 0.5) return false
    this.sought = s.time
    this.palm = this.palmL = undefined
    this.scene.traverse((o) => { if (!this.palm && o.name === 'PalmR' && held(o)) this.palm = o })
    return !!this.palm && held(this.palm)
  }
  /** The middle of her two palms, at the height of the higher one */
  private palms(s: Simulation, out: T.Vector3) {
    if (!this.hand(s, out)) return false
    let root: T.Object3D = this.palm!
    while (!this.palmL && root.parent) root = root.parent, this.palmL = root.getObjectByName('PalmL')
    if (!this.palmL) return false
    this.palmL.getWorldPosition(P)
    out.set((out.x + P.x) / 2, Math.max(out.y, P.y), (out.z + P.z) / 2)
    return true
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
    this.lit = 0
    this.root.visible = !s.below
    if (!s.below) {
      this.harbour(s)
      this.course(s)
      this.fishing(s, dt)
      this.shot(s)
      this.burning(s)
      this.deep.sync(s, dt)
    }
    for (let k = this.lit; k < this.fires.length; k++) this.fires[k].visible = false
    for (const [id, list] of this.pool) for (let k = this.used.get(id) ?? 0; k < list.length; k++) list[k].visible = false
  }
  private readonly fires: T.Mesh[] = []
  private lit = 0
  private readonly bursts: T.Sprite[] = []
  private readonly burst = new T.SpriteMaterial({ map: glowMap(), color: new T.Color(2.4, 2, 1.6), blending: T.AdditiveBlending, transparent: true, depthWrite: false })
  private light(x: number, y: number, z: number, k: number) {
    let f = this.fires[this.lit]
    if (!f) {
      f = this.fires[this.lit] = this.fires[0]?.clone() ?? flame(new T.Vector3(), 1, 1.5)
      f.name = 'SeaFire'
      this.root.add(f)
    }
    this.lit++
    f.visible = true
    f.position.set(x, y, z)
    f.scale.setScalar(k)
  }
  private deck(s: Simulation, p: Point, yaw: number, big: boolean, blaze: number, size: number) {
    // on the deck as the hull rides the swell, amidships where the planking is
    const fx = Math.sin(yaw), fz = -Math.cos(yaw), y = s.hull(p, yaw, big).level + (big ? 2.55 * size : 0.55)
    for (let k = 0; k <= blaze; k++) {
      const a = DECK[k] * (big ? size : 0.33), b = (k & 1 ? 0.9 : -0.9) * (big ? 1 : 0.3)
      this.light(p.x + fx * a - fz * b, y, p.z + fz * a + fx * b, (big ? 1.05 + 0.12 * blaze : 0.7) * size)
    }
  }
  /** Fire on the decks, slow match at the open ports, and the cargo a beaten ship leaves afloat */
  private burning(s: Simulation) {
    const g = s.water.guns
    for (const m of s.combat.mobs) {
      if (!m.boat || m.hp <= 0) continue
      const v = g.ship(m)
      this.model('flotsam') // ready before the first mast falls
      if (v.blaze) this.deck(s, m, m.yaw, v.big, v.blaze, v.big ? 1.26 : 1)
      if (m.wind <= 0) continue
      const fx = Math.sin(m.yaw), fz = -Math.cos(m.yaw), beam = m.yaw + (v.aim * Math.PI) / 2, out = v.big ? 4.4 : 1.6, y = s.surface(m) + (v.big ? 1.4 : 0.5)
      for (let k = 0; k < (v.big ? 4 : 2); k++) {
        const a = v.big ? k * 3 - 4.5 : k * 1.8 - 0.9
        this.light(m.x + fx * a + Math.sin(beam) * out, y, m.z + fz * a - Math.cos(beam) * out, v.big ? 1.1 : 0.7)
      }
    }
    if (g.mine.blaze) this.deck(s, s.j, s.boatYaw, true, g.mine.blaze, 1)
    // muzzle and strike flashes: a hot burst for a tenth of a second, swelling as it dies
    let n = 0
    for (const f of g.flashes) {
      const u = (s.time - f.born) / 0.14
      if (u >= 1) continue
      let o = this.bursts[n]
      if (!o) this.root.add((o = this.bursts[n] = new T.Sprite(this.burst)))
      n++
      o.visible = true
      o.position.set(f.x, f.y, f.z)
      o.scale.set(f.size * 3.6 * (0.6 + u), f.size * 2.4 * (0.6 + u), 1)
    }
    for (let k = n; k < this.bursts.length; k++) this.bursts[k].visible = false
    for (const f of g.falling) {
      const t = s.time - f.born
      if (t < 0) continue
      const p = P.set(f.x, 0, f.z), sea = s.surface(p), y = Math.max(sea, f.y - 4.9 * t * t)
      this.put('flotsam', f.x, y - Math.max(0, t - 2.6) * 0.8, f.z, f.born * 9, y > sea ? t * 4 : 0.15, y > sea ? t * 3 : 0.1, f.size)
    }
    for (const c of g.cargo) this.put('flotsam', c.x, s.surface(c) + Math.sin(s.time * 1.7 + c.yaw) * 0.06, c.z, c.yaw, Math.sin(s.time * 1.3 + c.yaw) * 0.09, Math.sin(s.time * 1.1 + c.yaw * 2) * 0.12, 1.5)
  }
  private harbour(s: Simulation) {
    if (s.location >= 8) return
    const b = s.water.board(s.location)
    if (dist(b, s.j) < 130) this.put('harbour-board', b.x, ground(b) - 0.05, b.z, Math.PI / 2 + 0.25)
  }
  private course(s: Simulation) {
    const r = s.water.regatta.run, t = s.time
    this.beams.count = 0
    this.halo.visible = false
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
          if (next && !s.diving) this.beam(0, m.x, s.surface(m), m.z, 1.2)
        } else {
          this.put('swim-hoop', m.x, m.y!, m.z, -m.yaw, 0, 0.05 * Math.sin(t + k), next ? 1.2 + 0.05 * Math.sin(t * 4) : 1.05)
          if (!next) continue
          this.halo.visible = true
          this.halo.position.set(m.x, m.y!, m.z)
          this.halo.rotation.y = -m.yaw
          this.halo.scale.setScalar(1.2 + 0.05 * Math.sin(t * 4))
          this.halo.material.uniforms.uK.value = 0.8 + 0.2 * Math.sin(t * 4)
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
    if (a.phase === 'take' && a.t < dt * 1.5) this.splash(a.float.x, s.surface(a.float), a.float.z, 0.5, t)
    this.line.visible = false
    this.shadow.visible = this.fin.visible = false
    this.minnows.count = 0
    this.ripples(s)
    this.fall(s)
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
    const boat = s.sailing, load = h?.load ?? 0, face = a.phase === 'fight' ? a.yaw + (h?.off ?? 0) * 0.8 : a.yaw
    this.yaw += delta(this.yaw, face) * clamp(dt * 7)
    this.load = mix(this.load, a.phase === 'fight' ? clamp(load, 0, 1.15) : a.phase === 'take' ? 0.35 : 0.06, clamp(dt * 10))
    if (a.phase === 'landed' && a.last) return this.held(s, a.last)
    // the rod: back over the shoulder for the cast, bowed under load, leaned against the run
    const wind = a.phase === 'aim' ? 1.15 + a.power * 0.95 : a.phase === 'fly' ? mix(1.9, 0.4, clamp(a.t * 4)) : a.phase === 'ready' ? 0.75 : 0.5 + (a.reeling ? 0.07 * Math.sin(t * 9) : 0) + this.load * 0.34
    if (!this.hand(s, G)) {
      const p = step(step(s.j, this.yaw + Math.PI / 2, 0.24), this.yaw, 0.36)
      G.set(p.x, s.y + (boat && s.j.aboard < 4 ? 0.82 : 1.08), p.z)
    }
    const turn = -this.yaw - a.lean * 0.55
    Q.setFromEuler(E.set(wind, turn, 0))
    const straight = B.set(0, 0, -ROD * RODS).applyQuaternion(Q).add(G)
    // where the line goes: the float, or the water over the fish
    const sea = s.surface(a.float), fly = a.phase === 'fly' ? clamp(a.t / 0.85) : 1, fighting = !!h && a.phase === 'fight'
    const slackHang = a.phase === 'ready' || a.phase === 'aim' || a.phase === 'lost'
    if (slackHang) END.set(straight.x, straight.y - 0.9, straight.z)
    else if (a.phase === 'fly') END.set(mix(straight.x, a.float.x, fly), mix(straight.y, sea, fly) + Math.sin(fly * Math.PI) * 3.2, mix(straight.z, a.float.z, fly))
    else END.set(a.float.x, sea + 0.05 - (fighting ? 0 : a.dip * 0.5), a.float.z)
    // the pull on the tip, across the rod
    A.copy(END).sub(straight).normalize().applyQuaternion(QI.copy(Q).invert())
    this.rodPull.value.set(A.x, A.y).multiplyScalar(slackHang ? 0 : this.load * 1.05)
    const bx = this.rodPull.value.x, by = this.rodPull.value.y
    const tip = B.set(bx, by, -ROD + (bx * bx + by * by) / (ROD * 2)).multiplyScalar(RODS).applyQuaternion(Q).add(G)
    this.put('fishing-rod', G.x, G.y, G.z, turn, wind, 0, RODS)
    if (slackHang) END.set(tip.x, tip.y - 0.9, tip.z)
    if (fighting) this.fighting(s, h, sea, dt)
    else {
      this.high = false
      if (a.phase !== 'lost') {
        // the float grows with the camera's distance so it stays readable at the end of a long cast
        const away = Math.hypot(a.shot.x - END.x, a.shot.z - END.z), size = slackHang ? 1.2 : clamp((a.shot.k * away) / 4.5, 2.2, 5)
        const tilt = a.phase === 'fly' ? t * 9 : 0.12 * Math.sin(t * 2.1) + a.dip * 0.6
        this.put('line-float', END.x, END.y, END.z, 0, tilt, 0.1 * Math.cos(t * 1.7), size)
        if (a.phase === 'wait' || a.phase === 'take') {
          if (t > this.ringWait) {
            const hard = a.phase === 'take' ? 1 : a.dip > 0.08 ? 0.6 : 0.2
            this.ring(END.x, END.z, 0.35 + hard * 1.1, t)
            this.ringWait = t + (hard > 0.8 ? 0.16 : hard > 0.4 ? 0.22 : 1.1)
          }
          END.y += 0.1 * size / 2.2
        }
      }
    }
    // the line hangs in its own weight, straightens as it loads and hums when it is near to parting
    const sag = fighting ? Math.max(0, 0.75 - this.load * 1.35) : a.phase === 'fly' ? 0.2 : a.phase === 'wait' || a.phase === 'take' ? 0.55 - a.dip * 0.45 : 0.1
    const len = tip.distanceTo(END), hum = Math.max(0, this.load - 0.62) * 0.11
    for (let n = 0; n < LINE; n++) {
      const u = n / (LINE - 1), arch = Math.sin(Math.PI * u), x = mix(tip.x, END.x, u), z = mix(tip.z, END.z, u)
      const y = mix(tip.y, END.y, u) - arch * sag * len * 0.11 + arch * hum * Math.sin(t * 47 + u * 17)
      this.linePos.set([x, u < 0.97 ? Math.max(y, s.surface(P.set(x, 0, z)) + 0.03) : y, z], n * 3)
    }
    const data = (this.line.geometry.attributes.instanceStart as T.InterleavedBufferAttribute).data, at = data.array as Float32Array
    for (let n = 0; n < LINE - 1; n++) for (let k = 0; k < 6; k++) at[n * 6 + k] = this.linePos[n * 3 + k]
    data.needsUpdate = true
    const mat = this.line.material as LineMaterial
    mat.color.setHex(this.load > 0.9 ? 0xff4a2e : this.load > 0.7 ? 0xffc766 : 0xfff6dc)
    mat.linewidth = this.load > 0.7 ? 2.4 : 1.8
    this.line.visible = true
  }
  /** The fish on the line: a shadow that runs and turns, rings where it cuts the surface, and the whole body when it leaps */
  private fighting(s: Simulation, h: Hooked, sea: number, dt: number) {
    const a = s.water.angling, t = s.time, leap = h.high > 0, spent = h.mood === 'spent'
    const run = h.mood === 'run' ? 1.6 : h.mood === 'circle' ? 1 : 0.7
    this.bend.value += dt * (7 + run * 8 + (leap ? 14 : 0))
    this.wag += dt * (spent ? 3 : 6 + run * 7)
    this.swim.value = mix(this.swim.value, leap ? 0.42 : spent ? 0.05 : 0.2, clamp(dt * 6))
    this.roll = mix(this.roll, spent ? 1.35 : leap ? Math.sin(t * 9) * 0.6 : 0, clamp(dt * 4))
    const toward = a.yaw + h.off + h.side * (leap || h.mood === 'run' ? 0.95 : h.mood === 'circle' ? 1.6 : 0.5)
    this.heading += delta(this.heading, toward) * clamp(dt * (leap ? 20 : 4))
    const k = clamp(1 - h.moodT / 1.15), long = Math.max(0.4, h.long)
    // a leap carries it forward as well as up, shaking its head
    const at = leap ? step(a.float, this.heading, (k - 0.5) * long * 1.6) : a.float
    // in the air a far fish is drawn larger than life, or the leap is a white speck
    const seen = leap ? clamp(Math.hypot(a.shot.x - at.x, a.shot.z - at.z) / 12, 1, 2.6) : 1
    const y = leap ? sea + h.high * (0.6 + seen * 0.4) : spent ? sea - 0.02 : sea - 0.12 - h.deep
    this.put('fish-' + h.fish.id, at.x, y, at.z, Math.PI - this.heading + (leap ? Math.sin(t * 23) * 0.28 : 0), leap ? -mix(1.05, -1.05, k) : 0, this.roll, long * seen)
    if (!leap) this.shape(s, a.float, this.heading, long * 1.4 + 0.45, clamp(0.94 - h.deep * 0.05, 0.45, 0.9))
    // running shallow, its fin breaks the water
    if (!leap && !spent && h.deep < 2 && long > 0.55) {
      this.fin.visible = true
      this.fin.position.set(a.float.x, s.surface(a.float) - 0.04, a.float.z)
      this.fin.rotation.set(0, Math.PI - this.heading + Math.sin(this.wag) * 0.12, 0)
      this.fin.scale.setScalar(0.2 + long * 0.2)
    }
    if (leap !== this.high) {
      this.splash(at.x, sea, at.z, Math.max(1, long * seen * 1.3), t)
      for (let n = 0; n < 4; n++) this.ring(at.x, at.z, long * seen * (0.4 + n * 0.25), t + n * 0.14)
    }
    // water streams off it in the air
    if (leap) for (let n = 0; n < 2; n++) this.drip(at.x, y, at.z, long * seen, this.heading, t)
    this.high = leap
    if (!leap && h.deep < 2.5 && t > this.ringWait) {
      const tail = step(a.float, this.heading, -long * 0.5)
      this.ring(tail.x, tail.z, 0.3 + long * (h.mood === 'run' ? 0.6 : 0.35), t)
      this.ringWait = t + (h.mood === 'run' ? 0.16 : 0.5)
    }
    // the line enters the water at its nose, or holds its jaw in the air
    const nose = step(at, this.heading, long * seen * 0.45)
    END.set(nose.x, leap ? y : s.surface(nose) + 0.02, nose.z)
  }
  /** The catch: swung up out of the sea into her hands; a big one rests on her knees or the gunwale */
  private held(s: Simulation, c: Catch) {
    const a = s.water.angling, t = s.time, u = clamp(a.t / 0.75), e = u * u * (3 - 2 * u), size = Math.min(3.4, c.long)
    const id = 'fish-' + c.fish.id, belly = (this.models.get(id) as T.Object3D | undefined)?.userData?.belly ?? 0.14
    // a gentle wriggle now and then, a hard one as it leaves the water
    this.swim.value = 0.025 + 0.11 * Math.max(0, Math.sin(t * 2.3)) ** 6 + 0.16 * Math.max(0, 1 - a.t * 0.5)
    this.bend.value = t * 11
    this.high = false
    const sea = s.surface(a.float), big = c.kg > 25, long = size > 2, F = a.hold.face
    let hx = a.hold.x, hz = a.hold.z, hy = a.hold.y + belly * size
    if (this.palms(s, G)) hx = G.x, hz = G.z, hy = G.y + belly * size
    if (s.sailing && big) {
      // across the knees; a very long one out at the gunwale
      const p = step(s.j, F, long ? 0.78 : 0.45)
      hx = p.x, hz = p.z, hy = s.y + (long ? 0.24 : 0.34) + belly * size
    } else if (long) {
      const p = step(s.j, F, 0.75)
      hx = p.x, hz = p.z, hy = s.y + 0.1 + belly * size
    } else if (big) hy -= belly * size * 0.6
    const x = mix(a.float.x, hx, e), z = mix(a.float.z, hz, e), y = mix(sea, hy, e) + Math.sin(u * Math.PI) * 1.4
    const heading = F + Math.PI / 2 + Math.sin(t * 0.8) * 0.06 * e
    this.put(id, x, y, z, Math.PI - heading, -0.13 - (1 - e) * 0.8, Math.sin(t * 1.7) * 0.05 + (1 - e) * 0.9, size)
    if (t > this.dripAt) {
      this.drip(x, y - belly * size * 0.6, z, size, heading, t)
      this.dripAt = t + 0.03 + a.t * 0.015
    }
    if (u < 0.15 && t > this.ringWait) {
      this.ring(a.float.x, a.float.z, size * 0.45, t)
      this.ringWait = t + 0.1
    }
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
    this.trails.geometry.setDrawRange(0, n * 2)
    if ((this.balls.visible = this.trails.visible = n > 0)) this.balls.instanceMatrix.needsUpdate = this.trails.geometry.attributes.position.needsUpdate = true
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
    // the fat line keeps its own buffer: six numbers a segment, written in place
    const seg = (this.arc.geometry.attributes.instanceStart as T.InterleavedBufferAttribute).data
    for (let k = 0; k < LINE - 1; k++) (seg.array as Float32Array).set(this.arcPos.subarray(k * 3, k * 3 + 6), k * 6)
    seg.needsUpdate = true
    const near = foe && Math.abs(dist(from, foe) - g.range) < 7
    this.mark.position.set(to.x, s.surface(to) + 0.12, to.z)
    this.mark.scale.set(5.6, 1, 5.6)
    ;(this.mark.material as T.MeshBasicMaterial).color.setHex(near ? 0x8dff9e : 0xffd98a)
    this.arc.material.color.setHex(near ? 0x8dff9e : 0xffd98a)
  }
  dispose() {
    this.deep.dispose()
    this.root.removeFromParent()
    for (const o of [this.balls, this.beams, this.minnows, this.rings, this.drops]) o.dispose()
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
