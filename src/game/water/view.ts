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
import { angle, clamp, delta, dist, ground, mix, step, tau, type Point } from '../world'
import type { Catch, Hooked, Shoal } from './angling'
import { schooling, type Fish } from './species'
import { elevate, reach, type Cargo } from './gunnery'
import { tradeWind } from '../marine'
import { laidOf, GHOST_STEP, LANE, type Mark, type Run } from './regatta'

const MAX_BALLS = 72, LINE = 40, RINGS = 20, DROPS = 600, SAG = 5
// the rod model runs from the grip to -ROD along z; the game draws it this much larger
const ROD = 2.4, RODS = 1.15
// half width of a fish seen from above, nose to tail, as a share of its length
const SHAPE = [0.004, 0.055, 0.095, 0.118, 0.128, 0.124, 0.11, 0.092, 0.072, 0.05, 0.032, 0.022, 0.03, 0.068, 0.12, 0.028]
// where the fires stand along a deck, in the order they catch
const DECK = [-3.5, 0, 3.5, 1.6, -6, 5.6, -1.8]
// one kiln model holds every piece of wreckage, a node each: one piece is one kind, a captain's hold is the heap
const WRECKAGE: Record<Cargo['kind'], number> = { hold: 1.7, barrel: 1.9, crate: 2, spar: 1.95, sack: 2.2, keg: 1.9 }
/** A soft round puff, for powder-black smoke */
function smokeMap() {
  const px = new Uint8Array(32 * 32 * 4)
  for (let y = 0; y < 32; y++) for (let x = 0; x < 32; x++) px.set([255, 255, 255, 255 * Math.max(0, 1 - Math.hypot(x - 15.5, y - 15.5) / 15.5) ** 1.3], (y * 32 + x) * 4)
  const t = new T.DataTexture(px, 32, 32)
  t.magFilter = t.minFilter = T.LinearFilter
  t.needsUpdate = true
  return t
}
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
const N = new T.Matrix4(), AFT = new T.Vector3(0, 0, 1)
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
  /** Dark backs circling under the nearest shoal (one draw), its eased place, its kinds, and which leapers are in the air */
  private readonly school: T.InstancedMesh
  private readonly schoolAt = { x: 0, z: 0, seed: -1 }
  private readonly birds: { mesh: T.InstancedMesh; at: T.Vector3; side: number }[] = []
  private kinds: Fish[] = []
  private kindsFor = ''
  private readonly aloft = [false, false, false]
  private wakeAt = 0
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
  private readonly curtain: T.Mesh<T.BufferGeometry, T.MeshBasicMaterial>
  private readonly streaks: T.InstancedMesh
  /** The canoe of your best run, a pale glass copy of a real one */
  private shade?: T.Object3D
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
    // a fish seen from above, nose along +z, one unit long
    const flat = new Float32Array(SHAPE.length * 6), tri: number[] = []
    SHAPE.forEach((w, i) => flat.set([-w * 1.35, 0, 0.5 - i / (SHAPE.length - 1), w * 1.35, 0, 0.5 - i / (SHAPE.length - 1)], i * 6))
    for (let i = 0; i < SHAPE.length - 1; i++) tri.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3)
    this.school = new T.InstancedMesh(new T.BufferGeometry().setAttribute('position', new T.BufferAttribute(flat, 3)).setIndex(tri), new T.MeshBasicMaterial({ color: 0x010a10, transparent: true, opacity: 0.75, depthWrite: false, side: T.DoubleSide }), low ? 7 : 14)
    this.school.count = 0
    this.school.frustumCulled = false
    this.school.renderOrder = 3
    // frigatebirds over a shoal: the shore's sandpiper, long in the wing and black against the sky
    this.loader.loadAsync('/fauna/sandpiper.glb').then((g) => {
      const paint = new T.MeshBasicMaterial({ side: T.DoubleSide })
      for (const name of ['body', 'head', 'wingL', 'wingR']) {
        const part = g.scene.getObjectByName(name) as T.Mesh, mesh = new T.InstancedMesh(part.geometry, paint, (low ? 4 : 7) * 6)
        // white terns show against the dark shore and the sea, black frigatebirds against the sky
        for (let i = 0; i < mesh.count; i++) mesh.setColorAt(i, new T.Color(i % 3 === 2 ? 0x141c24 : 0xf4f7fa))
        mesh.count = 0
        mesh.frustumCulled = false
        this.root.add(mesh)
        this.birds.push({ mesh, at: name === 'body' ? new T.Vector3() : part.position.clone(), side: name === 'wingL' ? 1 : name === 'wingR' ? -1 : 0 })
      }
    }).catch(() => {}) // no birds is no harm: the leaps and the broken water still show
    this.drops = new T.InstancedMesh(new T.IcosahedronGeometry(1), new T.MeshBasicMaterial({ color: 0xf1fbff, transparent: true, opacity: 0.9, depthWrite: false }), DROPS)
    this.drops.count = 0
    this.drops.frustumCulled = false
    this.root.add(this.balls, this.trails, this.line, this.arc, this.mark, this.beams, this.halo, this.minnows, this.school, this.rings, this.shadow, this.fin, this.drops)
    // a faint curtain of light across the next gate: brightest on the water, gone at the top and the sides
    const sheet = new T.PlaneGeometry(1, 1, 8, 5).translate(0, 0.5, 0), at = sheet.attributes.position, fade = new Float32Array(at.count * 3)
    for (let i = 0; i < at.count; i++) fade.fill((1 - at.getY(i)) ** 1.5 * Math.min(1, (0.5 - Math.abs(at.getX(i))) * 5), i * 3, i * 3 + 3)
    sheet.setAttribute('color', new T.BufferAttribute(fade, 3))
    this.curtain = new T.Mesh(sheet, new T.MeshBasicMaterial({ vertexColors: true, blending: T.AdditiveBlending, transparent: true, depthWrite: false, side: T.DoubleSide, fog: false }))
    // streaks drifting down a swim's tide lane
    this.streaks = new T.InstancedMesh(new T.PlaneGeometry(0.09, 1.3).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ color: 0xbdf3e6, opacity: 0.34, blending: T.AdditiveBlending, transparent: true, depthWrite: false }), low ? 10 : 24)
    this.streaks.frustumCulled = false
    this.curtain.visible = this.streaks.visible = false
    this.root.add(this.curtain, this.streaks)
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
    // near black: these are linear colours, and anything brighter comes out on screen as the sea's own blue
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) rgba.set([0, 0.002, 0.006, k === 1 ? 1 : 0.5], (i * 3 + k) * 4)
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
        const across = side + (k - 1) * SHAPE[i] * long * 1.7
        P.set(at.x + fx * along - fz * across, 0, at.z + fz * along + fx * across)
        // the chop drawn over s.surface swallows a flat shape: each point is brought up its own line of sight toward the
        // lens, so it lands on the same pixel, in front of the wave
        const y = s.surface(P) + Math.min(0.2, 0.06 + 0.07 * s.swell), c = s.water.angling.shot
        const near = c.k > 0.5 ? Math.min(0.3, 1.2 / Math.hypot(c.x - P.x, c.y - y, c.z - P.z)) : 0
        pos.setXYZ(i * 3 + k, mix(P.x, c.x, near), mix(y, c.y, near), mix(P.z, c.z, near))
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
  private splash(x: number, y: number, z: number, long: number, t: number, big = 1, count = this.low ? 28 : 96) {
    const force = Math.sqrt(long * big)
    for (let n = 0; n < count; n++) {
      const a = Math.random() * tau, out = (0.4 + Math.random() * 1.6) * force
      this.drop.set([x + Math.sin(a) * long * 0.2, y, z + Math.cos(a) * long * 0.2, Math.sin(a) * out, (2 + Math.random() * 3.6) * force, Math.cos(a) * out, t, (0.018 + Math.random() * 0.03 * long) * big], this.dropNext * 8)
      this.dropNext = (this.dropNext + 1) % DROPS
    }
  }
  /** One drop off a wet body lying along `yaw` */
  private drip(x: number, y: number, z: number, long: number, yaw: number, t: number) {
    const k = (Math.random() - 0.5) * long * 0.75
    this.drop.set([x + Math.sin(yaw) * k, y, z - Math.cos(yaw) * k, 0, -0.2, 0, t, 0.006 + Math.random() * 0.006], this.dropNext * 8)
    this.dropNext = (this.dropNext + 1) % DROPS
  }
  /** Spray off the bow of a fast canoe, hers and the rivals': more with speed, some of it off the stern */
  private spray(s: Simulation, dt: number, p: Point, yaw: number, v: number, share: number) {
    if (v < 5) return
    const k = clamp((v - 3) / 10), fx = Math.sin(yaw), fz = -Math.cos(yaw), y = s.surface(p)
    for (let n = 70 * k * share * (this.low ? 0.35 : 1) * dt + Math.random(); n >= 1; n--) {
      const side = Math.random() < 0.5 ? -1 : 1, bow = Math.random() > 0.3, along = (bow ? 2.15 : -2.6) + Math.random() * 0.6
      const out = side * 1.9 * (0.5 + Math.random()) * (0.4 + k), up = 2.3 * (0.4 + Math.random()) * (0.35 + k), i = this.dropNext * 8, d = this.drop
      d[i] = p.x + fx * along - fz * side * 0.5
      d[i + 1] = y + 0.05
      d[i + 2] = p.z + fz * along + fx * side * 0.5
      d[i + 3] = fx * v * 0.55 - fz * out
      d[i + 4] = up
      d[i + 5] = fz * v * 0.55 + fx * out
      d[i + 6] = s.time
      d[i + 7] = (0.016 + Math.random() ** 2 * 0.045) * (bow ? 1 : 0.55) // the stern's fly past the lens
      this.dropNext = (this.dropNext + 1) % DROPS
    }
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
      this.starts(s)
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
  private deck(s: Simulation, p: Point, yaw: number, big: boolean, blaze: number, size: number, k = 1, more = 4) {
    // on the deck as the hull rides the swell, fore and aft along the planking; a phone keeps fewer
    const fx = Math.sin(yaw), fz = -Math.cos(yaw), y = s.hull(p, yaw, big).level + (big ? 2.55 * size : 0.55), n = blaze + (big && !this.low ? more : 1)
    for (let i = 0; i < n && this.lit < 32; i++) {
      const a = DECK[i] * (big ? size : 0.33), b = (i & 1 ? 0.9 : -0.9) * (big ? 1 : 0.3)
      this.light(p.x + fx * a - fz * b, y, p.z + fz * a + fx * b, (big ? 1.05 + 0.12 * blaze : 0.7) * size * k * (0.8 + 0.2 * (i % 3)))
    }
  }
  private readonly puffs: T.Sprite[] = []
  private readonly puff = new T.SpriteMaterial({ map: smokeMap(), color: 0x2b2723, transparent: true, depthWrite: false })
  private puffed = 0
  /** A dark column off a hurt hull, leaning downwind: clear of her own masts and read from far across the water */
  private smoke(s: Simulation, p: Point, yaw: number, big: boolean, speed: number, thick: number) {
    const base = s.surface(p) + (big ? 5 : 1.5), n = this.low ? (big ? 7 : 4) : big ? 14 : 7, tall = big ? 36 : 13, wide = big ? 1.6 : 0.6
    const from = tradeWind(p, s.time, s.storm).from, wx = -Math.sin(from), wz = Math.cos(from)
    for (let k = 0; k < n; k++) {
      const u = (s.time / (big ? 7 : 4) + k / n) % 1, back = u * speed * 1.7, lean = u * u * tall * 0.55
      let o = this.puffs[this.puffed]
      if (!o) this.root.add((o = this.puffs[this.puffed] = new T.Sprite(this.puff.clone())))
      this.puffed++
      o.visible = true
      o.position.set(p.x - Math.sin(yaw) * back + wx * lean + Math.sin(k * 2.4) * u * wide, base + u * tall, p.z + Math.cos(yaw) * back + wz * lean + Math.cos(k * 2.4) * u * wide)
      o.scale.setScalar((big ? 1 : 0.55) * (4.5 + u * 9.5))
      o.material.opacity = thick * Math.min(1, u * 8) * (1 - u * u * u)
    }
  }
  private ropes?: T.InstancedMesh
  private irons?: T.InstancedMesh
  private roped = 0
  /** A grapple in plain sight: three hemp lines from her deck to your rail, an iron hook over the rail at the end of each */
  private grapple(s: Simulation, m: Point & { yaw: number }) {
    if (!this.ropes) {
      this.ropes = new T.InstancedMesh(new T.CylinderGeometry(0.065, 0.065, 1, 5, 1, true), new T.MeshLambertMaterial({ color: 0xa8895c, emissive: 0x1a130a }), 6 * SAG)
      this.irons = new T.InstancedMesh(new T.TorusGeometry(0.22, 0.05, 5, 10, Math.PI * 1.35), new T.MeshLambertMaterial({ color: 0x23242a }), 6)
      this.ropes.frustumCulled = this.irons!.frustumCulled = false
      this.root.add(this.ropes, this.irons!)
    }
    const j = s.j, great = j.aboard >= 4, side = delta(s.boatYaw, angle(j, m)) > 0 ? 1 : -1
    const fx = Math.sin(s.boatYaw), fz = -Math.cos(s.boatYaw), rx = -fz * side, rz = fx * side
    const hx = Math.sin(m.yaw), hz = -Math.cos(m.yaw), inward = (j.x - m.x) * -hz + (j.z - m.z) * hx > 0 ? 1 : -1
    const rail = s.hull(j, s.boatYaw, great).level + (great ? 3.4 : 0.9), hers = s.hull(m, m.yaw, false).level + 1.3, beam = great ? 4 : 1.3
    for (let k = -1; k <= 1 && this.roped < 6; k++) {
      A.set(j.x + fx * k * (great ? 4 : 1.2) + rx * beam, rail, j.z + fz * k * (great ? 4 : 1.2) + rz * beam)
      END.set(m.x + hx * k * 2.2 - hz * inward * 1.2, hers, m.z + hz * k * 2.2 + hx * inward * 1.2)
      // hemp hangs: each line is a few straight lengths along its sag
      const sag = Math.min(1.1, A.distanceTo(END) * 0.1)
      P.copy(A)
      for (let n = 1; n <= SAG; n++) {
        const u = n / SAG
        B.lerpVectors(A, END, u).y -= 4 * u * (1 - u) * sag
        const long = G.subVectors(B, P).length()
        QI.setFromUnitVectors(S.set(0, 1, 0), G.divideScalar(long || 1))
        this.ropes.setMatrixAt(this.roped * SAG + n - 1, M.compose(G.addVectors(P, B).multiplyScalar(0.5), QI, S.set(1, long, 1)))
        P.copy(B)
      }
      this.irons!.setMatrixAt(this.roped++, M.compose(A, Q.setFromEuler(E.set(0, -Math.atan2(rx, -rz) + Math.PI / 2, -0.4)), S.set(1, 1, 1)))
    }
  }
  /** Fire on the decks, slow match at the open ports, and the cargo a beaten ship leaves afloat */
  private burning(s: Simulation) {
    const g = s.water.guns
    this.puffed = this.roped = 0
    for (const m of s.combat.mobs) {
      if (!m.boat || m.hp <= 0) continue
      const v = g.ship(m), share = m.hp / m.max, size = v.big ? 1.26 : 1
      this.model('flotsam') // ready before the first mast falls
      if (v.blaze) this.deck(s, m, m.yaw, v.big, v.blaze, size)
      else if (share < 0.3) this.deck(s, m, m.yaw, v.big, 1, size, 0.55)
      if ((share < 0.55 || v.blaze) && this.puffed < 28 && dist(m, s.j) < 230) this.smoke(s, m, m.yaw, v.big, v.v, v.blaze || share < 0.3 ? 0.95 : 0.75)
      if (v.tangle) this.grapple(s, m)
      if (m.wind <= 0) continue
      const fx = Math.sin(m.yaw), fz = -Math.cos(m.yaw), beam = m.yaw + (v.aim * Math.PI) / 2, out = v.big ? 4.4 : 1.6, y = s.surface(m) + (v.big ? 1.4 : 0.5)
      for (let k = 0; k < (v.big ? 4 : 2); k++) {
        const a = v.big ? k * 3 - 4.5 : k * 1.8 - 0.9
        this.light(m.x + fx * a + Math.sin(beam) * out, y, m.z + fz * a - Math.cos(beam) * out, v.big ? 1.1 : 0.7)
      }
    }
    for (let k = this.puffed; k < this.puffs.length; k++) this.puffs[k].visible = false
    if (this.ropes && this.irons) {
      this.irons.count = this.roped
      this.ropes.count = this.roped * SAG
      this.ropes.instanceMatrix.needsUpdate = this.irons.instanceMatrix.needsUpdate = true
    }
    if (g.mine.blaze) this.deck(s, s.j, s.boatYaw, true, g.mine.blaze, 1, 1, 1) // your own keeps to few: the view stays clear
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
      this.wreck(this.put('flotsam', f.x, y - Math.max(0, t - 2.6) * 0.8, f.z, f.born * 9, y > sea ? t * 4 : 0.15, y > sea ? t * 3 : 0.1, f.size), 'hold')
    }
    for (const c of g.cargo) this.wreck(this.put('flotsam', c.x, s.surface(c) + 0.1 + Math.sin(s.time * 1.7 + c.yaw) * 0.06, c.z, c.yaw, Math.sin(s.time * 1.3 + c.yaw) * 0.09, Math.sin(s.time * 1.1 + c.yaw * 2) * 0.12, WRECKAGE[c.kind]), c.kind)
  }
  private wreck(o: T.Object3D | null, kind: Cargo['kind']) {
    if (o) for (const piece of o.children) piece.visible = kind === 'hold' ? piece.name !== 'keg' : piece.name === kind
  }
  private harbour(s: Simulation) {
    if (s.location >= 8) return
    const b = s.water.board(s.location)
    if (dist(b, s.j) < 130) this.put('harbour-board', b.x, ground(b) - 0.05, b.z, Math.PI / 2 + 0.25)
  }
  /** Two tall posts on every start within sight, so the water itself says what can be raced there */
  private starts(s: Simulation) {
    if (s.water.regatta.run || s.inBattle || s.location >= 8 || s.water.storyAfloat) return
    for (const t of laidOf(s.location)) {
      if (dist(s.j, t.start) > 130) continue
      for (const side of [-1, 1]) {
        const p = step(t.start, t.start.yaw + Math.PI / 2, side * (t.marks[0].w / 2))
        this.put(side < 0 ? 'race-buoy' : 'race-buoy-blue', p.x, s.surface(p) - 0.03, p.z, -t.start.yaw + (side < 0 ? Math.PI : 0), 0.03 * Math.sin(s.time * 1.3 + side), 0.04 * Math.sin(s.time * 1.1 + side * 2), 1.7)
      }
    }
  }
  private course(s: Simulation) {
    const r = s.water.regatta.run, t = s.time
    this.beams.count = 0
    this.halo.visible = this.curtain.visible = this.streaks.visible = false
    if (this.shade) this.shade.visible = false
    if (!r) return
    ;(this.beams.material as T.MeshBasicMaterial).opacity = r.trial.kind === 'dive' ? 0.16 : 0.8
    const marks = r.trial.marks, dive = r.trial.kind === 'dive', last = marks.length - 1
    const fleet = r.trial.kind === 'fleet' // the cup's posts and curtain stand to a great ship's scale
    const post = (big: boolean, m: Mark, side: number, k: number) => { // red to port, blue to starboard; the start and finish stand taller
      const p = step(m, m.yaw + Math.PI / 2, side * (m.w / 2)), y = s.surface(p), lean = (s.surface({ x: p.x + 0.8, z: p.z }) - y) * 0.7, pitch = (s.surface({ x: p.x, z: p.z + 0.8 }) - y) * 0.7
      this.put(side < 0 ? 'race-buoy' : 'race-buoy-blue', p.x, y - 0.03, p.z, -m.yaw + (side < 0 ? Math.PI : 0), pitch + 0.03 * Math.sin(t * 1.3 + k), -lean + 0.04 * Math.sin(t * 1.1 + k * 2), (big ? 1.7 : 1.25) * (fleet ? 1.7 : 1))
      return { ...p, y }
    }
    if (dive) {
      for (let k = r.next; k < marks.length; k++) {
        const m = marks[k], next = k === r.next
        if (m.y === 0) {
          post(false, m, 0, k)
          if (next && !s.diving) this.beam(0, m.x, s.surface(m), m.z, 1.2)
        } else this.hoop(m, next, t, k)
      }
      return
    }
    if (r.trial.kind === 'swim') this.lane(s, r)
    else this.ghost(s, r)
    // the curtain across the next gate
    const gate = marks[r.next], far = dist(gate, s.j)
    this.curtain.visible = true
    this.curtain.position.set(gate.x, s.surface(gate), gate.z)
    this.curtain.rotation.y = -gate.yaw
    this.curtain.scale.set(gate.w, r.trial.kind === 'swim' ? 2.2 : fleet ? 7 : 3.6, 1)
    this.curtain.material.color.setHex(r.next === last ? 0x7ff0c8 : 0xffc95a)
    this.curtain.material.opacity = 0.34 * Math.min(1, far / 14) * (0.75 + 0.25 * Math.min(1, far / 120))
    // the start line, then every gate; far ones are left out on small machines
    if (r.next === 0) for (const side of [-1, 1]) post(true, { ...r.trial.start, w: marks[0].w }, side, 90 + side)
    for (let k = r.next; k < marks.length; k++) {
      if (this.low && k > r.next + 2) break
      const m = marks[k]
      if (m.y) this.hoop(m, k === r.next, t, k)
      for (const [n, side] of [-1, 1].entries()) {
        const at = post(k === last && r.trial.kind !== 'swim', m, side, k * 2 + n)
        if (k === r.next) this.beam(n, at.x, at.y, at.z, 1)
      }
    }
  }
  /** A garland under water; the next one glows */
  private hoop(m: Mark, next: boolean, t: number, k: number) {
    this.put('swim-hoop', m.x, m.y!, m.z, -m.yaw, 0, 0.05 * Math.sin(t + k), next ? 1.2 + 0.05 * Math.sin(t * 4) : 1.05)
    if (!next) return
    this.halo.visible = true
    this.halo.position.set(m.x, m.y!, m.z)
    this.halo.rotation.y = -m.yaw
    this.halo.scale.setScalar(1.2 + 0.05 * Math.sin(t * 4))
    this.halo.material.uniforms.uK.value = 0.8 + 0.2 * Math.sin(t * 4)
  }
  /** The tide lane along the leg you are on, shown by what drifts in it at its own metre a second */
  private lane(s: Simulation, r: Run) {
    const from = r.next ? r.trial.marks[r.next - 1] : r.trial.start, to = r.trial.marks[r.next]
    const len = dist(from, to) || 1, yaw = angle(from, to), fx = Math.sin(yaw), fz = -Math.cos(yaw), count = this.streaks.instanceMatrix.count
    Q.setFromEuler(E.set(0, -yaw, 0))
    for (let k = 0; k < count; k++) {
      const u = (k * 0.618034 + s.time / len) % 1, side = Math.sin(k * 12.9898) * LANE * 0.85
      P.set(from.x + fx * u * len - fz * side, 0, from.z + fz * u * len + fx * side)
      P.y = s.surface(P) + 0.05
      this.streaks.setMatrixAt(k, M.compose(P, Q, S.set(1, 1, Math.min(1, (u * len) / 3, ((1 - u) * len) / 3))))
    }
    S.set(1, 1, 1)
    this.streaks.visible = this.streaks.instanceMatrix.needsUpdate = true
  }
  private ghost(s: Simulation, r: Run) {
    const path = r.ghost?.p
    if (!path) return
    const u = Math.max(0, r.t) / GHOST_STEP, a = Math.floor(u) * 3, f = u % 1
    if (a + 5 >= path.length) return
    if (!this.shade) {
      const hull = this.scene.getObjectByName('canoe')
      if (!hull) return
      // (laid over the sea, not added to it: added light all but vanishes on bright water)
      const glass = new T.MeshBasicMaterial({ color: 0xd6f6ff, opacity: 0.45, transparent: true, depthWrite: false })
      this.shade = hull.clone()
      this.shade.traverse((o) => { if (o instanceof T.Mesh) (o.material = glass), (o.castShadow = o.receiveShadow = false) })
      this.shade.scale.setScalar(1)
      this.root.add(this.shade)
    }
    P.set(path[a] + (path[a + 3] - path[a]) * f, 0, path[a + 1] + (path[a + 4] - path[a + 1]) * f)
    // never drawn over you: it would hide your own canoe
    this.shade.visible = Math.hypot(P.x - s.j.x, P.z - s.j.z) >= 3
    const yaw = path[a + 2] + delta(path[a + 2], path[a + 5]) * f, ride = s.hull(P, yaw, false)
    this.shade.position.set(P.x, ride.level, P.z)
    this.shade.rotation.set(-ride.pitch, -yaw, ride.roll, 'YXZ')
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
    this.minnows.count = this.school.count = 0
    for (const g of this.birds) g.mesh.count = 0
    this.ripples(s)
    if (s.sailing && s.j.aboard < 4) this.spray(s, dt, s.j, s.boatYaw, s.sailSpeed, 1)
    if (s.water.regatta.run && !s.swimming) for (const o of s.water.regatta.run.racers) if (o.type < 4 && dist(o, s.j) < 160) this.spray(s, dt, o, o.yaw, o.v, 0.55)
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
          const big = clamp(dist(o, s.j) / 30, 1, 3)
          this.minnows.setMatrixAt(n++, M.compose(P.set(p.x, s.surface(p) + Math.sin(u * Math.PI) * 0.55 * big - 0.05, p.z), Q.setFromEuler(E), S.setScalar(big)))
        }
      }
      S.set(1, 1, 1)
      this.minnows.count = n
      this.minnows.instanceMatrix.needsUpdate = true
      this.shoalLife(s, t, dt)
    }
    if (!on) return
    if (a.shade.on) this.stalking(s, dt)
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
  /** A body in the air against bright water: darker, so it stands out. Every copy of a fish shares its paint, so say each time */
  private tint(o: T.Object3D | null, k: number) {
    o?.traverse((c) => {
      if (!(c instanceof T.Mesh)) return
      const m = c.material as T.MeshStandardMaterial
      m.color.copy((m.userData.base ??= m.color.clone())).multiplyScalar(k)
      m.envMapIntensity = 1.35 * k
    })
  }
  /** Birds working over a shoal: the first thing seen of it from a long way off */
  private wheeling(at: Point, r: number, seen: number, t: number) {
    for (const g of this.birds) {
      const from = g.mesh.count, n = Math.min(g.mesh.instanceMatrix.count, from + (this.low ? 4 : 7))
      g.mesh.count = n
      for (let i = from; i < n; i++) {
        const dir = i % 3 === 0 ? -1 : 1, a = t * (0.32 + 0.05 * (i % 4)) * dir + i * 2.4, out = 3 + r * (0.3 + 0.6 * ((i * 0.618) % 1))
        // mostly gliding, a few beats now and then
        const beat = 0.14 + 0.55 * Math.sin(t * 7 + i) * Math.max(0, Math.sin(t * 0.8 + i * 1.9))
        P.set(at.x + Math.cos(a) * out, 5.5 + 4 * ((i * 0.371) % 1) + Math.sin(t * 0.6 + i) + (seen - 1) * 1.6, at.z + Math.sin(a) * out)
        E.set(0, Math.atan2(-Math.sin(a) * dir, Math.cos(a) * dir), 0.6 * dir) // banked, or a far wing is a line one pixel thin
        M.compose(P, Q.setFromEuler(E), S.setScalar(2.6 + seen * 2))
        g.mesh.setMatrixAt(i, M.multiply(N.compose(g.at, Q.setFromAxisAngle(AFT, g.side * beat), S.set(g.side ? 1.7 : 1, 1, g.side ? 1.5 : 1))))
      }
      g.mesh.instanceMatrix.needsUpdate = true
    }
    S.set(1, 1, 1)
  }
  /** A shoal reads from a long way off: birds wheel over it, the water boils, its fish leap clear and their backs circle under */
  private shoalLife(s: Simulation, t: number, dt: number) {
    const a = s.water.angling
    let near: Shoal | undefined, best = 150
    const round = a.shoals().filter((q) => dist(q, s.j) < 150)
    for (const q of round) {
      const d = dist(q, s.j)
      if (d < best) (best = d), (near = q)
    }
    if (!near) return
    const at = this.schoolAt, seed = near.seed
    // shoals are recounted every other second: ease between counts so nothing jumps
    if (at.seed !== seed || dist(at, near) > 6) (at.x = near.x), (at.z = near.z), (at.seed = seed)
    else (at.x = mix(at.x, near.x, clamp(dt * 1.5))), (at.z = mix(at.z, near.z, clamp(dt * 1.5)))
    const h = s.j.hour, key = `${near.habitat}:${h < 5.5 ? 0 : h < 7.5 ? 1 : h <= 16.5 ? 2 : h < 19.5 ? 3 : 0}`
    // from far off everything is drawn larger than life, or a leap is a white speck
    const large = (p: Point) => clamp(dist(p, s.j) / 22, 1, 3.5), seen = large(at)
    // every shoal in sight has its birds: the next one is found while you fish this one
    if (h > 5.5 && h < 19.8) for (const q of round) this.wheeling(q === near ? at : q, q.r, large(q), t)
    if (a.phase === 'fight') return
    // broken water: white bursts where they feed carry further than any shape lying flat on the sea
    if (Math.floor(t * 7) !== Math.floor((t - dt) * 7)) {
      const q = round[Math.floor(t * 7) % round.length], p = step(q, Math.random() * tau, q.r * 0.7 * Math.random())
      if (dist(q, s.j) > 25) this.splash(p.x, s.surface(p), p.z, 0.5, t, large(q) * 1.3, this.low ? 4 : 9)
    }
    if (key !== this.kindsFor) (this.kindsFor = key), (this.kinds = schooling(near.habitat, h))
    const kinds = this.kinds, n = this.school.instanceMatrix.count
    for (let i = 0; i < n; i++) {
      const lane = (i * 0.618) % 1, dir = i % 5 === 0 ? -1 : 1, ang = t * (0.22 + 0.14 * lane) * dir + i * 2.4, r = near.r * (0.22 + 0.5 * lane)
      const x = at.x + Math.cos(ang) * r, z = at.z + Math.sin(ang) * r, long = Math.max(0.8, kinds[i % kinds.length].long) * (0.8 + 0.5 * ((i * 0.731) % 1))
      E.set(0, Math.atan2(-Math.sin(ang) * dir, Math.cos(ang) * dir), 0)
      this.school.setMatrixAt(i, M.compose(P.set(x, s.surface(P.set(x, 0, z)) + Math.min(0.2, 0.06 + 0.07 * s.swell), z), Q.setFromEuler(E), S.set(long, 1, long)))
    }
    S.set(1, 1, 1)
    this.school.count = n
    this.school.instanceMatrix.needsUpdate = true
    if (a.phase !== 'landed') (this.bend.value = t * 11), (this.swim.value = 0.2)
    for (let k = 0; k < 3; k++) {
      const period = 2.7 + 1.3 * k, clock = t + seed * 0.37 + k * 1.9, age = clock % period, up = age < 1, u = Math.min(1, age)
      const th = Math.floor(clock / period) * 2.4 + seed + k * 2.1, r = near.r * (0.2 + 0.5 * Math.abs(Math.sin(th * 1.7))), dir = th * 1.7, along = (u - 0.5) * 2.4
      const x = at.x + Math.sin(th) * r + Math.sin(dir) * along, z = at.z - Math.cos(th) * r - Math.cos(dir) * along
      const f = kinds[(seed + k) % kinds.length], long = clamp(f.long * 1.1, 0.55, 1.7), sea = s.surface(P.set(x, 0, z))
      if (up) this.tint(this.put('fish-' + f.id, x, sea + Math.sin(u * Math.PI) * 0.7 * (1 + seen) - 0.2, z, Math.PI - dir, -mix(1.05, -1.05, u), 0, long * seen), 0.45)
      if (up !== this.aloft[k]) {
        this.aloft[k] = up
        this.ring(x, z, long * 0.9 * seen, t)
        this.splash(x, sea, z, 0.35, t, seen)
      }
    }
  }
  /** The fish on its way to the float: its shadow, a fin if it is a big one, and a ring where it turns */
  private stalking(s: Simulation, dt: number) {
    const d = s.water.angling.shade, t = s.time
    this.wag += dt * (d.fade > 0.88 ? 15 : 6)
    this.shape(s, d, d.yaw, d.long * 1.3 + 0.35, d.fade)
    if (d.long > 1.1) {
      this.fin.visible = true
      this.fin.position.set(d.x, s.surface(d) - 0.04, d.z)
      this.fin.rotation.set(0, Math.PI - d.yaw, 0)
      this.fin.scale.setScalar(0.12 + d.long * 0.16)
    }
    if (t > this.wakeAt) {
      this.ring(d.x - Math.sin(d.yaw) * d.long * 0.4, d.z + Math.cos(d.yaw) * d.long * 0.4, 0.2 + d.long * 0.35, t)
      this.wakeAt = t + 0.6
    }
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
    const seen = leap ? clamp(Math.hypot(a.shot.x - at.x, a.shot.z - at.z) / 9, 1.25, 2.8) : 1
    const y = leap ? sea + h.high * (0.6 + seen * 0.4) : spent ? sea - 0.02 : sea - 0.12 - h.deep
    this.tint(this.put('fish-' + h.fish.id, at.x, y, at.z, Math.PI - this.heading + (leap ? Math.sin(t * 23) * 0.28 : 0), leap ? -mix(1.05, -1.05, k) : 0, this.roll, long * seen), leap ? 0.45 : 1)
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
    this.tint(this.put(id, x, y, z, Math.PI - heading, -0.13 - (1 - e) * 0.8, Math.sin(t * 1.7) * 0.05 + (1 - e) * 0.9, size), 1)
    if (t > this.dripAt) {
      this.drip(x, y - belly * size * 0.6, z, size, heading, t)
      this.dripAt = t + 0.03 + a.t * 0.015
    }
    if (u < 0.15 && t > this.ringWait) {
      this.ring(a.float.x, a.float.z, size * 0.45, t)
      this.ringWait = t + 0.1
    }
  }
  private readonly falls = [0, 1, 2].map(() => ({ by: null as unknown, x: 0, z: 0, n: 0, hot: false }))
  private readonly rims: T.Mesh<T.RingGeometry, T.MeshBasicMaterial>[] = []
  /** A ring on the water where each corsair volley is coming down, while there is still time to turn or brace */
  private incoming(s: Simulation) {
    for (const f of this.falls) (f.by = null), (f.x = f.z = f.n = 0), (f.hot = false)
    for (const b of s.water.guns.balls) {
      if (!b.by) continue
      let f = this.falls[0]
      for (let k = 1; k < 3 && f.by && f.by !== b.by; k++) f = this.falls[k]
      if (f.by && f.by !== b.by) continue
      f.by = b.by
      const t = (b.vy + Math.sqrt(Math.max(0, b.vy * b.vy + 42 * (b.y - s.surface(b))))) / 21
      f.x += b.x + b.vx * t
      f.z += b.z + b.vz * t
      f.n++
      f.hot ||= b.hot
    }
    for (let k = 0; k < 3; k++) {
      const f = this.falls[k], x = f.x / (f.n || 1), z = f.z / (f.n || 1), near = f.n > 0 && Math.hypot(x - s.j.x, z - s.j.z) < 40
      let o = this.rims[k]
      if (!o && near) {
        o = this.rims[k] = new T.Mesh(new T.RingGeometry(0.84, 1, 40).rotateX(-Math.PI / 2), new T.MeshBasicMaterial({ transparent: true, opacity: 0.8, depthWrite: false }))
        o.renderOrder = 4
        this.root.add(o)
      }
      if (!o || !(o.visible = near)) continue
      o.position.set(x, s.surface(P.set(x, 0, z)) + 0.3, z)
      o.scale.setScalar(5)
      o.material.color.setHex(f.hot ? 0xff9a1f : 0xff3b2f)
    }
  }
  private shot(s: Simulation) {
    this.incoming(s)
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
    const beam = s.boatYaw + (g.aiming * Math.PI) / 2, from = step(s.j, beam, 4.2), deck = s.surface(s.j) + 2.9, e = elevate(g.range, deck) + g.roll * g.aiming * 0.35, c = 74 * Math.cos(e), up = 74 * Math.sin(e)
    const foe = g.target(g.aiming), aim = foe ? Math.atan2(foe.x - from.x, from.z - foe.z) : beam, dir = Math.abs(delta(beam, aim)) < 0.62 ? aim : beam
    let to: Point = from
    const lands = reach(e, deck), over = (lands / c) * 1.02 // the arc follows the deck's roll, as the shot will
    for (let k = 0; k < LINE; k++) {
      const u = (k / (LINE - 1)) * over, p = step(from, dir, c * u)
      this.arcPos.set([p.x, Math.max(deck + up * u - 10.5 * u * u, s.surface(p) + 0.05), p.z], k * 3)
      to = p
    }
    // the fat line keeps its own buffer: six numbers a segment, written in place
    const seg = (this.arc.geometry.attributes.instanceStart as T.InterleavedBufferAttribute).data
    for (let k = 0; k < LINE - 1; k++) (seg.array as Float32Array).set(this.arcPos.subarray(k * 3, k * 3 + 6), k * 6)
    seg.needsUpdate = true
    const near = foe && Math.abs(dist(from, foe) - lands) < 7
    this.mark.position.set(to.x, s.surface(to) + 0.12, to.z)
    this.mark.scale.set(5.6, 1, 5.6)
    ;(this.mark.material as T.MeshBasicMaterial).color.setHex(near ? 0x8dff9e : 0xffd98a)
    this.arc.material.color.setHex(near ? 0x8dff9e : 0xffd98a)
  }
  dispose() {
    this.deep.dispose()
    // sprites are neither Mesh nor Line: the walk below misses them
    for (const o of this.puffs) o.material.dispose()
    for (const m of [this.puff, this.burst]) (m.map?.dispose(), m.dispose())
    this.ropes?.dispose()
    this.irons?.dispose()
    this.root.removeFromParent()
    for (const o of [this.balls, this.beams, this.minnows, this.school, this.rings, this.drops, this.streaks, ...this.birds.map((g) => g.mesh)]) o.dispose()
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
