// 0.26 Draws Simulation.props (three.js side). At most 14 instanced draws: six breakables, three chest tiers (base and lid), one
// mesh of little blocks (shards, the stone X, springs) and one of soft lights
import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { rock } from './deep-view'
import { BREAKABLES, type Prop, type PropKind } from './props'
import type { Simulation } from './simulation'
import { ground } from './world'

/** The files that exist in public/props: a name here is loaded and replaces the built shape, so nothing ever asks for a 404 */
const LISTED: readonly ('chest-drift' | 'chest-carved' | 'chest-sungold' | 'breakables')[] = ['chest-drift', 'chest-carved', 'chest-sungold', 'breakables']

// ---- Shapes: merged primitives with vertex colours ----
const M = new T.Matrix4(), Q = new T.Quaternion(), E = new T.Euler(0, 0, 0, 'YXZ'), P = new T.Vector3(), S = new T.Vector3(), C = new T.Color()
function part(g: T.BufferGeometry, color: number, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  if (g.index) g = g.toNonIndexed()
  g.deleteAttribute('uv')
  g.applyMatrix4(M.compose(P.set(x, y, z), Q.setFromEuler(E.set(rx, ry, rz)), S.set(1, 1, 1)))
  const colors = new Float32Array(g.attributes.position.count * 3)
  C.set(color)
  for (let i = 0; i < colors.length; i += 3) C.toArray(colors, i)
  g.setAttribute('color', new T.BufferAttribute(colors, 3))
  return g
}
const box = (w: number, h: number, d: number) => new T.BoxGeometry(w, h, d)
const rod = (r: number, len: number) => new T.CylinderGeometry(r, r, len, 5)
const hoop = (r: number, thick: number) => new T.TorusGeometry(r, thick, 4, 12)
const lathe = (points: [number, number][]) => new T.LatheGeometry(points.map(([x, y]) => new T.Vector2(x, y)), 10)
const flat = Math.PI / 2

function shape(kind: PropKind): T.BufferGeometry[] {
  if (kind === 'urn') return [
    part(lathe([[0, 0], [0.18, 0], [0.3, 0.2], [0.32, 0.38], [0.2, 0.58], [0.13, 0.66], [0.19, 0.74], [0.13, 0.74]]), 0xb5643c),
    part(hoop(0.315, 0.025), 0xe9d3a0, 0, 0.36, 0, flat),
    part(hoop(0.25, 0.018), 0x3f2a1f, 0, 0.51, 0, flat),
  ]
  if (kind === 'crate') {
    const out = [part(box(0.62, 0.62, 0.62), 0x9a6b3f, 0, 0.31)]
    for (const a of [-0.3, 0.3]) {
      for (const b of [-0.3, 0.3]) out.push(part(box(0.09, 0.66, 0.09), 0x5f3f24, a, 0.32, b))
      for (const y of [0.04, 0.6]) out.push(part(box(0.66, 0.08, 0.08), 0x5f3f24, 0, y, a), part(box(0.08, 0.08, 0.66), 0x5f3f24, a, y))
      out.push(part(box(0.72, 0.07, 0.03), 0x74502e, 0, 0.32, a * 1.05, 0, 0, 0.75))
    }
    return out
  }
  if (kind === 'barrel') return [
    part(lathe([[0, 0], [0.25, 0], [0.33, 0.2], [0.35, 0.4], [0.33, 0.6], [0.25, 0.8], [0, 0.8]]), 0x8a5a33),
    part(hoop(0.32, 0.025), 0x3c3c44, 0, 0.17, 0, flat),
    part(hoop(0.32, 0.025), 0x3c3c44, 0, 0.63, 0, flat),
  ]
  if (kind === 'basket') return [
    part(lathe([[0, 0], [0.22, 0], [0.33, 0.22], [0.36, 0.42], [0.3, 0.42]]), 0xc9a35c),
    ...[[0.28, 0.12], [0.345, 0.27], [0.36, 0.43]].map(([r, y]) => part(hoop(r, 0.025), 0x9c7a3c, 0, y, 0, flat)),
    ...[[0.1, 0.05, 0x7ea83c], [-0.12, 0.08, 0xd98a32], [0, -0.13, 0x9cbf4a]].map(([x, z, c]) => part(new T.IcosahedronGeometry(0.12, 0), c, x, 0.4, z)),
  ]
  if (kind === 'bones') {
    const out = [part(new T.IcosahedronGeometry(0.17, 1), 0xe6dcc0, 0.05, 0.28, 0.02), part(box(0.12, 0.1, 0.22), 0xd8ccae, 0.05, 0.23, 0.2)]
    for (const [x, z, y, a] of [[-0.14, 0.1, 0.06, 0.4], [0.16, -0.12, 0.07, 1.9], [-0.05, -0.16, 0.1, 2.7], [0.12, 0.12, 0.13, 1.1], [-0.2, -0.04, 0.15, 0.1]]) {
      out.push(part(rod(0.035, 0.52), 0xe6dcc0, x, y, z, flat, a))
      for (const e of [-0.26, 0.26]) out.push(part(new T.IcosahedronGeometry(0.06, 0), 0xf0e8d2, x + Math.sin(a) * e, y, z + Math.cos(a) * e))
    }
    for (const x of [-0.04, 0.14]) out.push(part(box(0.05, 0.05, 0.03), 0x2e261c, x, 0.31, 0.17))
    return out
  }
  // a fishing trap: a cane cone
  const out = [[0.34, 0.04], [0.25, 0.28], [0.14, 0.55]].map(([r, y]) => part(hoop(r, 0.022), 0x8a7040, 0, y, 0, flat))
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * Math.PI * 2, lean = Math.atan2(0.3, 0.78)
    out.push(part(rod(0.016, 0.84), 0xb89a5e, Math.sin(a) * 0.19, 0.39, Math.cos(a) * 0.19, -lean, a))
  }
  out.push(part(new T.IcosahedronGeometry(0.07, 0), 0x6d5530, 0, 0.8))
  return out
}

// A chest faces +z. The lid's origin is its hinge, at the back top edge
const CW = 1.05, CD = 0.66, CH = 0.46
const TIERS = [
  { wood: 0x8d7b66, band: 0x5f5b50, trim: 0xb7a58a },
  { wood: 0x7a3f24, band: 0xb08a4a, trim: 0xe0ba6e },
  { wood: 0xe0a21f, band: 0x9c2f1f, trim: 0xfff0a8 },
]
function chest(tier: number): [T.BufferGeometry, T.BufferGeometry] {
  const { wood, band, trim } = TIERS[tier]
  const base = [part(box(CW, CH, CD), wood, 0, CH / 2), part(box(CW - 0.12, 0.02, CD - 0.12), 0xffcf4a, 0, CH + 0.001)]
  const dome = (r: number, w: number, color: number, x: number) => {
    const g = new T.CylinderGeometry(r, r, w, 10, 1, false, 0, Math.PI)
    g.rotateZ(flat)
    g.scale(1, 0.72, 1)
    return part(g, color, x, 0.02, CD / 2)
  }
  const lid = [dome(CD / 2, CW, wood, 0), part(box(CW, 0.04, CD), band, 0, 0.02, CD / 2), part(box(0.16, 0.16, 0.06), trim, 0, 0.04, CD + 0.01)]
  for (const x of [-CW * 0.34, CW * 0.34]) {
    base.push(part(box(0.1, CH + 0.02, CD + 0.04), band, x, CH / 2))
    lid.push(dome(CD / 2 + 0.02, 0.1, band, x))
  }
  base.push(part(box(CW + 0.04, 0.07, CD + 0.04), band, 0, 0.035), part(box(0.14, 0.14, 0.05), trim, 0, CH - 0.1, CD / 2 + 0.02))
  if (tier) for (const x of [-0.2, 0.2]) base.push(part(box(0.11, 0.11, 0.03), trim, x, CH / 2 - 0.03, CD / 2 + 0.01, 0, 0, Math.PI / 4))
  if (tier === 2) lid.push(part(new T.OctahedronGeometry(0.09), 0x58e8d8, 0, CD * 0.38, CD / 2))
  return [merge(base), merge(lid)]
}
const merge = (parts: T.BufferGeometry[]) => {
  const g = mergeGeometries(parts)!
  for (const p of parts) p.dispose()
  return g
}
/** A round soft light, bright in the middle and gone before the rim: rings, since a plain disc fades in a straight line and shows its edge */
export function halo(n = 16) {
  const g = new T.RingGeometry(0, 1, n, 5), at = g.attributes.position, colors = new Float32Array(at.count * 3)
  for (let i = 0; i < at.count; i++) colors.fill((1 - Math.min(1, Math.hypot(at.getX(i), at.getY(i)))) ** 2.4, i * 3, i * 3 + 3)
  return g.setAttribute('color', new T.BufferAttribute(colors, 3))
}

const SHARD: Partial<Record<PropKind, number>> = { urn: 0xb5643c, crate: 0x9a6b3f, barrel: 0x8a5a33, basket: 0xc9a35c, bones: 0xe6dcc0, trap: 0xb89a5e }
type Fleck = { x: number; y: number; z: number; vx: number; vy: number; vz: number; floor: number; age: number; size: number; color: number }
type Chest = { base: T.InstancedMesh; lid: T.InstancedMesh; hinge: T.Vector3; sign: number }
const pulseAt = (t: number, still: boolean, phase = 0) => (still ? 1 : 1 + 0.22 * Math.sin(t * 3 + phase))
const back = (k: number) => 1 + 2.7 * (k - 1) ** 3 + 1.7 * (k - 1) ** 2 // ease out with a little overshoot

export class PropView {
  private readonly group = new T.Group()
  private readonly heaps = new Map<PropKind, T.InstancedMesh>()
  private readonly chests: Chest[]
  private readonly blocks: T.InstancedMesh
  private readonly lights: T.InstancedMesh
  private readonly was = new WeakMap<Prop, Prop['state']>()
  private readonly opened = new WeakMap<Prop, number>()
  private shards: Fleck[] = []
  private motes: Fleck[] = []
  private clock = 0
  private gone = false
  private readonly stones: T.InstancedMesh
  private readonly pools: T.InstancedMesh
  constructor(protected readonly scene: T.Object3D, protected readonly low: boolean, stony: T.Material = new T.MeshStandardMaterial({ roughness: 0.95 }), private readonly ready?: (o: T.Object3D) => unknown) {
    const solid = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, flatShading: true, side: T.DoubleSide })
    const gilt = new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.35, emissive: 0x4a2c00, flatShading: true })
    for (const kind of BREAKABLES) this.heaps.set(kind, this.mesh(merge(shape(kind)), solid, 160))
    this.chests = TIERS.map((_, tier) => {
      const [base, lid] = chest(tier), material = tier === 2 ? gilt : solid
      return { base: this.mesh(base, material, 48), lid: this.mesh(lid, material, 48), hinge: new T.Vector3(0, CH, -CD / 2), sign: -1 }
    })
    this.blocks = this.mesh(box(1, 1, 1), new T.MeshStandardMaterial({ roughness: 0.95, flatShading: true }), 512)
    this.stones = this.mesh(rock(0.5), stony, 160)
    this.pools = this.mesh(new T.CircleGeometry(0.5, 24).rotateX(-flat), new T.MeshStandardMaterial({ roughness: 0.12 }), 8)
    this.lights = this.mesh(halo(), new T.MeshBasicMaterial({ vertexColors: true, blending: T.AdditiveBlending, transparent: true, depthWrite: false, fog: false }), 256)
    this.lights.receiveShadow = false
    scene.add(this.group)
    this.load()
  }
  private mesh(g: T.BufferGeometry, m: T.Material, n: number) {
    const mesh = new T.InstancedMesh(g, m, n)
    // the colour buffer exists from the first frame, so the shader is built once
    for (let i = 0; i < n; i++) mesh.setColorAt(i, C.set(0xffffff))
    mesh.count = 0
    mesh.frustumCulled = false
    mesh.receiveShadow = true
    this.group.add(mesh)
    return mesh
  }
  private load() {
    if (!LISTED.length) return
    const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)
    for (const name of LISTED)
      loader.loadAsync(`/props/${name}${this.low ? '-lod' : ''}.glb`).then(({ scene }) => {
        if (this.gone) return
        scene.updateMatrixWorld(true)
        if (name === 'breakables') return this.heaps.forEach((mesh, kind) => this.dress(mesh, scene.getObjectByName(kind)))
        const c = this.chests[['chest-drift', 'chest-carved', 'chest-sungold'].indexOf(name)], base = scene.getObjectByName('base'), lid = scene.getObjectByName('lid')
        if (!base || !lid) return
        this.dress(c.base, base)
        this.dress(c.lid, lid)
        c.hinge.setFromMatrixPosition(lid.matrixWorld).sub(P.setFromMatrixPosition(base.matrixWorld))
        c.lid.geometry.computeBoundingBox()
        c.sign = c.lid.geometry.boundingBox!.getCenter(P).z > 0 ? -1 : 1
      }).then(() => { if (!this.gone) void this.ready?.(this.group) }).catch(() => {}) // the built shape stays
  }
  // Puts a loaded node's meshes, relative to the node's own origin, into an instanced mesh
  private dress(mesh: T.InstancedMesh, node?: T.Object3D) {
    if (!node) return
    const inverse = node.matrixWorld.clone().invert(), parts: T.BufferGeometry[] = []
    let material: T.Material | undefined
    node.traverse((o) => {
      if (!(o as T.Mesh).isMesh) return
      const mesh = o as T.Mesh, g = mesh.geometry.clone()
      // quantized positions would clip under the node's transform
      for (const key of ['position', 'normal']) {
        const a = g.getAttribute(key)
        if (a) g.setAttribute(key, new T.BufferAttribute(Float32Array.from({ length: a.count * 3 }, (_, i) => a.getComponent((i / 3) | 0, i % 3)), 3))
      }
      parts.push(g.applyMatrix4(inverse.clone().multiply(o.matrixWorld)))
      material ??= mesh.material as T.Material
    })
    const g = parts.length > 1 ? mergeGeometries(parts) : parts[0]
    if (!g || !material) return
    mesh.geometry.dispose()
    mesh.geometry = g
    mesh.material = material
  }

  private put(mesh: T.InstancedMesh, x: number, y: number, z: number, yaw: number, sx: number, sy = sx, sz = sx, color = 0xffffff) {
    const i = mesh.count
    if (i >= mesh.instanceMatrix.count) return
    mesh.setMatrixAt(i, M.compose(P.set(x, y, z), Q.setFromEuler(E.set(0, yaw, 0)), S.set(sx, sy, sz)))
    mesh.setColorAt(i, C.set(color))
    mesh.count = i + 1
  }
  private light(camera: T.Camera, x: number, y: number, z: number, w: number, color: number, power: number, h = w) {
    const i = this.lights.count
    if (i >= this.lights.instanceMatrix.count || power <= 0.01) return
    this.lights.setMatrixAt(i, M.compose(P.set(x, y, z), camera.quaternion, S.set(w, h, 1)))
    this.lights.setColorAt(i, C.set(color).multiplyScalar(power))
    this.lights.count = i + 1
  }
  private coffer(p: Prop, y: number, open: number, tier: number, scale: number, color: number) {
    const c = this.chests[tier], i = c.base.count
    this.put(c.base, p.x, y, p.z, p.yaw, scale, scale, scale, color)
    if (c.base.count === i) return
    M.compose(P.set(p.x, y, p.z), Q.setFromEuler(E.set(0, p.yaw, 0)), S.set(scale, scale, scale))
    M.multiply(HINGE.makeTranslation(c.hinge.x, c.hinge.y, c.hinge.z)).multiply(TILT.makeRotationX(c.sign * 1.9 * open))
    c.lid.setMatrixAt(i, M)
    c.lid.setColorAt(i, C.set(color))
    c.lid.count = i + 1
  }
  private burst(p: Prop, y: number) {
    for (let n = 6 + Math.floor(Math.random() * 5); n > 0 && this.shards.length < 96; n--) {
      const a = Math.random() * Math.PI * 2, v = 1 + Math.random() * 2.2
      this.shards.push({ x: p.x, y: y + 0.35, z: p.z, vx: Math.sin(a) * v, vy: 1.8 + Math.random() * 2.4, vz: Math.cos(a) * v, floor: y + 0.04, age: 0, size: 0.09 + Math.random() * 0.13, color: SHARD[p.kind]! })
    }
  }

  // What an event leaves standing: the captives, the crates, the cairn. It goes when the event's pin does
  private event(sim: Simulation, far: number, camera: T.Camera, pulse: number) {
    for (const e of sim.events.pins(far)) {
      const type = e.id.split('_')[1]
      if (type === 'captives') {
        const stake = ground(e)
        this.put(this.blocks, e.x, stake + 0.6, e.z, 0, 0.16, 1.2, 0.16, 0x5f3f24)
      } else if (type === 'cargo') {
        const v = sim.events.view!
        for (let k = 0; k < v.of - v.n; k++) {
          const a = (k / v.of) * Math.PI * 2 + 0.5, x = e.x + Math.sin(a) * 1.1, z = e.z + Math.cos(a) * 1.1
          this.put(this.heaps.get('crate')!, x, ground({ x, z }), z, a * 2.7, 1.3)
        }
      } else if (type === 'cairn') {
        const y = ground(e)
        let top = 0
        for (let k = 0; k < 5; k++) {
          const w = 1.3 - k * 0.22, h = 0.42 - k * 0.04
          this.put(this.stones, e.x, y + top + h / 2, e.z, k * 0.9, w, h * 1.25, w * 0.85, k % 2 ? 0xb5b0a8 : 0x8f8a83)
          top += h
        }
        this.light(camera, e.x, y + top + 0.3, e.z, 1.6 * pulse, 0x8a35d0, 0.8)
      }
    }
  }

  sync(sim: Simulation, dt: number, camera: T.Camera) {
    this.clock += dt
    const j = sim.j, far = this.low ? 45 : 90, still = !j.settings.motion, t = this.clock
    for (const mesh of this.group.children as T.InstancedMesh[]) mesh.count = 0
    for (const p of sim.props.nearby) {
      if (Math.hypot(p.x - j.x, p.z - j.z) > far) continue
      const y = ground(p) + p.y, ready = p.state === 'ready', heap = this.heaps.get(p.kind)
      if (!ready && this.was.get(p) === 'ready') {
        if (heap) { if (!still) this.burst(p, y) }
        else if (p.kind !== 'spring') {
          this.opened.set(p, t)
          if (!still)
            for (let n = 0; n < 12; n++)
              this.motes.push({ x: p.x + (Math.random() - 0.5) * 0.8, y: y + 0.5, z: p.z + (Math.random() - 0.5) * 0.6, vx: 0, vy: 0.5 + Math.random(), vz: 0, floor: y, age: -Math.random() * 0.35, size: 0.08 + Math.random() * 0.09, color: 0xffd45e })
        }
      }
      this.was.set(p, p.state)
      const pulse = pulseAt(t, still, p.yaw * 5)
      const twinkle = still ? 0.6 : Math.max(0.15, Math.sin(t * 2.3 + p.yaw * 7)) // a glint that comes and goes
      if (heap) {
        if (ready) this.put(heap, p.x, y, p.z, p.yaw, p.size)
        continue
      }
      const open = still ? p.open : back(p.open), since = this.opened.get(p)
      if (since !== undefined) this.light(camera, p.x, y + 0.8, p.z, 1.6, 0xffc848, 1 - (t - since) / 2)
      switch (p.kind) {
        case 'chest':
        case 'carved':
        case 'sungold':
        case 'locked':
        case 'cursed': {
          const tier = p.kind === 'chest' ? 0 : p.kind === 'sungold' ? 2 : 1
          this.coffer(p, y, open, tier, p.size * (tier === 2 ? 1.15 : 1), p.kind === 'locked' ? 0x8fa6d8 : p.kind === 'cursed' ? 0xb778e0 : 0xffffff)
          if (!ready) break
          if (p.kind === 'sungold') {
            this.light(camera, p.x, y + 0.7, p.z, 1.9 * pulse, 0xffb428, 0.7 * pulse)
            this.light(camera, p.x, y + 2.8, p.z, 0.4, 0xffc850, 0.5 * pulse, 3.4)
          } else if (p.kind === 'cursed') this.light(camera, p.x, y + 0.6, p.z, 1.4 * pulse, 0x8a35d0, 0.6)
          else this.light(camera, p.x, y + 0.85, p.z, 0.3, 0xffd880, twinkle)
          break
        }
        case 'stash':
          if (p.hint > 0.3) this.coffer(p, y - 0.45 * (1 - p.hint), open, 0, 0.55, 0xd8d0b0)
          if (ready) this.light(camera, p.x, y + 0.4, p.z, 0.2 + 0.25 * p.hint, 0xfff0b0, Math.max(twinkle, p.hint))
          break
        case 'hoard':
          if (ready) {
            for (const turn of [-0.79, 0.79]) this.put(this.blocks, p.x, y + 0.07, p.z, p.yaw + turn, 1.4, 0.11, 0.26, 0x9a958a)
          } else {
            this.put(this.blocks, p.x, y + 0.02, p.z, p.yaw, 1.3, 0.05, 1.1, 0x3a2a1a)
            this.coffer(p, y - 0.1, open, 0, 0.85, 0xc8b898)
          }
          for (let k = 0; k < 4; k++) this.put(this.blocks, p.x + Math.sin(p.yaw + k * 1.7) * 0.85, y + 0.07, p.z + Math.cos(p.yaw + k * 1.7) * 0.85, k, 0.2, 0.14, 0.17, 0x87826f)
          break
        case 'spring':
          for (let k = 0; k < 11; k++) {
            const a = p.yaw + (k / 11) * Math.PI * 2, w = 0.42 + ((k * 7) % 5) * 0.07
            this.put(this.stones, p.x + Math.sin(a) * 0.92, y + 0.08, p.z + Math.cos(a) * 0.92, a + k, w, w * 0.75, w * 0.9, k % 2 ? 0xffffff : 0xd8d2c6)
          }
          this.put(this.pools, p.x, y + 0.13, p.z, 0, 1.7, 1, 1.7, ready ? 0x1d9fb4 : 0x24454c)
          if (ready) {
            this.light(camera, p.x, y + 0.35, p.z, 1.1, 0x3ae0ff, 0.28 * pulse)
            this.light(camera, p.x, y + 1.6, p.z, 0.22, 0x7ff0ff, 0.3 * pulse, 2)
          }
          break
        case 'keepsake': {
          this.put(this.blocks, p.x, y + 0.06, p.z, p.yaw, 0.6, 0.14, 0.5, 0x87826f)
          if (!ready) break
          this.put(this.heaps.get('urn')!, p.x, y + 0.12, p.z, p.yaw, 0.6, 0.6, 0.6, 0x7fe0ff)
          this.light(camera, p.x, y + 0.6, p.z, 0.4, 0xbff4ff, twinkle)
        }
      }
    }
    this.event(sim, far, camera, pulseAt(t, still))
    this.shards = this.shards.filter((f) => (f.age += dt) < 2)
    for (const f of this.shards) {
      f.vy -= 11 * dt
      f.x += f.vx * dt
      f.y += f.vy * dt
      f.z += f.vz * dt
      if (f.y < f.floor) (f.y = f.floor), (f.vx = f.vy = f.vz = 0)
      const size = f.size * Math.min(1, (2 - f.age) / 0.6)
      this.put(this.blocks, f.x, f.y, f.z, f.size * 40 + (f.vy ? f.age * 9 : 0), size, size * 0.45, size * 0.8, f.color)
    }
    this.motes = this.motes.filter((f) => (f.age += dt) < 1.4)
    for (const f of this.motes) if (f.age > 0) this.light(camera, f.x, f.y + f.vy * f.age, f.z, f.size, f.color, 1 - f.age / 1.4)
    for (const mesh of this.group.children as T.InstancedMesh[]) {
      mesh.visible = mesh.count > 0
      mesh.instanceMatrix.needsUpdate = mesh.instanceColor!.needsUpdate = true
    }
  }
  dispose() {
    this.gone = true
    this.scene.remove(this.group)
    for (const mesh of this.group.children as T.InstancedMesh[]) {
      mesh.geometry.dispose()
      ;(mesh.material as T.Material).dispose()
      mesh.dispose()
    }
  }
}
const HINGE = new T.Matrix4(), TILT = new T.Matrix4()
