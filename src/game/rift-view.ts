// The storm rift's look (0.28): one rig, moved to the rift of the island you stand on. wilds.ts owns its state.
// Built once and never disposed in play; it holds no light, so nothing recompiles when a rift opens
import * as T from 'three'
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { glowTexture, type Assets } from './assets'
import { flame } from './flame'
import { dressCourtProp } from './sanctum'
import type { Simulation } from './simulation'
import { wildProps } from './wild-scenery'
import { wildSites, type WildSite } from './wilds'
import { dist, ground, tau } from './world'

const TEAL = new T.Color(0x2fe0c8), RED = new T.Color(0xff2a22), GLOOM = new T.Color(0x2a1a2c)
const STONES = 9, TALL = 3.4, WIDE = 1.6, DEEP = 1.15
// Shards: place, half-width, half-height, lean
const SHARDS = [[0, 3.2, 0, 0.5, 1.4, 0], [0.9, 2.7, 0.3, 0.34, 1.1, -0.3], [-0.85, 2.5, -0.4, 0.3, 1, 0.34], [0.15, 2.1, -1, 0.26, 0.8, 0.26]] as const

/** The engine's own sky and lights, dimmed while a rift is open. It sets them afresh every frame, so this only leans on them */
export type Sky = { tint: T.Color; sun: T.Light; ambient: T.Light; rim: T.Light }

export class RiftView {
  private readonly group = new T.Group()
  private readonly pool: T.Mesh<T.RingGeometry, T.ShaderMaterial>
  private readonly beam: T.Mesh<T.CylinderGeometry, T.MeshBasicMaterial>
  private readonly halo: T.Sprite
  private readonly pall: T.Mesh<T.SphereGeometry, T.MeshBasicMaterial>
  private readonly shards = new T.Group()
  private readonly dark: T.MeshStandardMaterial
  private readonly stones: T.InstancedMesh
  private readonly orbit: T.InstancedMesh
  private scan: T.InstancedMesh | null = null // the 3427-triangle boulder, only up close
  private readonly braziers: T.InstancedMesh[]
  private readonly fires: { g: T.Object3D; glow: T.Sprite }[] = []
  private readonly base = new T.Matrix4()
  private readonly dummy = new T.Object3D()
  private at: WildSite | null = null
  private heat = 0
  private env = 1

  constructor(private readonly scene: T.Object3D, assets: Assets, private readonly low: boolean, private readonly sky?: Sky) {
    // village.ts sets a site's props by name from the frontier kit and lays their collision circles: these are empty
    // stand-ins, the rig draws them itself
    for (const name of ['RiftStone', 'Brazier'])
      if (assets.frontier && !assets.frontier.getObjectByName(name)) assets.frontier.add(Object.assign(new T.Object3D(), { name }))
    const glow = glowTexture()
    const sprite = (color: T.Color | number, size: number) => {
      const s = new T.Sprite(new T.SpriteMaterial({ map: glow, color, transparent: true, blending: T.AdditiveBlending, depthWrite: false, opacity: 0.55 }))
      s.scale.setScalar(size)
      return s
    }
    this.pool = new T.Mesh(new T.RingGeometry(0.01, 6, low ? 32 : 56, low ? 8 : 12).rotateX(-Math.PI / 2), new T.ShaderMaterial({
      uniforms: { t: { value: 0 }, c: { value: TEAL.clone() }, k: { value: 1 } },
      transparent: true, depthWrite: false, blending: T.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8,
      vertexShader: 'varying vec2 u; void main(){ u = uv * 2. - 1.; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
      fragmentShader: 'uniform float t, k; uniform vec3 c; varying vec2 u; void main(){ float r = length(u), a = atan(u.y, u.x), s = .5 + .5 * sin(a * 4. - r * 12. + t * 2.2); gl_FragColor = vec4(c * (s * s * smoothstep(1., .25, r) * .8 + smoothstep(.05, 0., abs(r - .93)) * 1.2) * k, 1.); }',
    }))
    this.pool.frustumCulled = false // its vertices move to the ground of each rift
    this.beam = new T.Mesh(new T.CylinderGeometry(0.2, 0.55, 80, low ? 8 : 16, 1, true),
      new T.MeshBasicMaterial({ color: RED, transparent: true, opacity: 0.2, blending: T.AdditiveBlending, depthWrite: false, side: T.DoubleSide, fog: false }))
    this.beam.position.y = 42
    // the sky dome takes the scene's tint only at its horizon: this darkens the rest of it, behind all the land
    this.pall = new T.Mesh(new T.SphereGeometry(700, 16, 10),
      new T.MeshBasicMaterial({ color: GLOOM, transparent: true, opacity: 0, side: T.BackSide, depthWrite: false, fog: false }))
    this.pall.renderOrder = -1
    this.halo = sprite(TEAL, 7)
    this.halo.position.y = 2.4
    // Glass-black stone split by veins of red light
    this.dark = new T.MeshStandardMaterial({ color: 0x0c0810, roughness: 0.16, metalness: 0.35, emissive: RED, flatShading: true })
    this.dark.onBeforeCompile = (sh) => {
      sh.vertexShader = 'varying vec3 vRock;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vRock = position * vec3(1.6, 4.2, 1.6);')
      sh.fragmentShader = 'varying vec3 vRock;\n' + sh.fragmentShader.replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float vein = abs(sin(vRock.x * 2.7 + sin(vRock.y * 1.9) * 1.6) * sin(vRock.y * 1.7 + sin(vRock.z * 3.1 + vRock.x) * 1.4));
        totalEmissiveRadiance *= smoothstep(.11, .0, vein) * 1.6 + .04;`)
    }
    const shard = new T.OctahedronGeometry(1, 0)
    for (const [x, y, z, w, h, lean] of SHARDS) {
      const m = new T.Mesh(shard, this.dark)
      m.position.set(x, y, z)
      m.scale.set(w, h, w)
      m.rotation.z = lean
      m.castShadow = !low
      this.shards.add(m)
    }
    const rock = new T.MeshStandardMaterial({ map: assets.textures.rock, normalMap: assets.textures['rock-normal'], color: 0x77736c, roughness: 0.92, flatShading: true })
    // Until the scan is in (and always on a phone): a rough block, a unit box standing on the ground
    const rough = new T.IcosahedronGeometry(0.62, 2), p = rough.attributes.position
    for (let k = 0; k < p.count; k++) {
      const x = p.getX(k), y = p.getY(k), z = p.getZ(k), n = 1 + 0.22 * Math.sin(x * 9 + z * 5) * Math.sin(y * 7 + x * 3)
      const taper = 1 - 0.55 * Math.max(0, y) // a broken point, not a ball
      p.setXYZ(k, x * n * taper, y * n * 0.85 + 0.46, z * n * taper)
    }
    rough.computeVertexNormals()
    this.stones = new T.InstancedMesh(rough, rock, STONES)
    this.orbit = new T.InstancedMesh(new T.IcosahedronGeometry(0.6, 0), rock, low ? 4 : 7)
    for (const m of [this.stones, this.orbit]) {
      m.frustumCulled = false
      m.castShadow = m.receiveShadow = !low
    }
    const brazier = dressCourtProp(assets.court.brazier, assets.textures)
    // both braziers in one draw call a material, and only the stone body casts. The fires stand on their own below
    this.braziers = (brazier.children as T.Mesh[]).filter((m) => m.name !== 'CourtFlame').map((m) => {
      if (m.name === 'CourtStone') (m.material as T.MeshStandardMaterial).color.multiplyScalar(0.62)
      const pair = new T.InstancedMesh(m.geometry, m.material, 2)
      pair.castShadow = !low && m.name === 'CourtStone'
      pair.receiveShadow = true
      pair.renderOrder = m.renderOrder
      pair.frustumCulled = false
      this.group.add(pair)
      return pair
    })
    for (let k = 0; k < 2; k++) {
      const g = new T.Group(), glow = sprite(0xff5a1c, 1.6)
      glow.position.y = 1.7
      glow.material.opacity = 0.25
      g.add(flame(new T.Vector3(0, 1.45, 0), 0.8, 1.2), glow)
      this.fires.push({ g, glow })
    }
    this.group.add(this.pall, this.pool, this.beam, this.halo, this.shards, this.stones, this.orbit)
    this.group.visible = false
    for (const f of this.fires) this.group.add(f.g)
    scene.add(this.group)
    if (!low) void new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).loadAsync('/props/scan/namaqualand_boulder_02.glb').then(
      ({ scene: scan }) => {
        scan.updateMatrixWorld(true)
        const mesh = scan.getObjectByProperty('isMesh', true) as T.Mesh | undefined
        if (!mesh) return
        const box = new T.Box3().setFromObject(scan), size = box.getSize(new T.Vector3()), mid = box.getCenter(new T.Vector3())
        // the scan squeezed into a unit box on its base, so a standing stone is only a scale
        this.base.makeScale(1 / size.x, 1 / size.y, 1 / size.z)
          .multiply(new T.Matrix4().makeTranslation(-mid.x, -box.min.y, -mid.z)).multiply(mesh.matrixWorld)
        this.scan = new T.InstancedMesh(mesh.geometry, mesh.material, STONES)
        this.scan.frustumCulled = false
        this.scan.castShadow = this.scan.receiveShadow = true
        this.scan.visible = false
        this.group.add(this.scan)
        ;(mesh.material as T.MeshStandardMaterial).color.setHex(0xb4c4cc) // the scan is brown: cooler, it reads as cut stone
        if (this.at) this.raise(this.at)
      },
      (e) => console.warn('rift stones stay rough: the scan did not load', e),
    )
  }

  // Sets the rig on a site: once an island, never in a fight
  private raise(w: WildSite) {
    this.at = w
    const y = w.y, d = this.dummy
    this.group.position.set(w.x, y, w.z)
    const floor = (x: number, z: number) => ground({ x: w.x + x, z: w.z + z }) - y
    const p = this.pool.geometry.attributes.position
    for (let k = 0; k < p.count; k++) p.setY(k, floor(p.getX(k), p.getZ(k)) + 0.18)
    p.needsUpdate = true
    const props = wildProps(w)
    props.filter((o) => o.name === 'RiftStone').forEach((o, k) => {
      const x = o.x - w.x, z = o.z - w.z
      d.position.set(x, floor(x, z) - 0.3, z)
      // the broad face looks at the centre, every other stone leaning a little
      d.rotation.set((k % 2 ? 1 : -1) * 0.09, o.yaw, (k % 3 - 1) * 0.07)
      d.scale.set(WIDE * o.size, TALL * o.size + (k % 3) * 0.25, DEEP * o.size)
      d.updateMatrix()
      this.stones.setMatrixAt(k, d.matrix)
      this.scan?.setMatrixAt(k, d.matrix.multiply(this.base))
    })
    this.stones.instanceMatrix.needsUpdate = true
    if (this.scan) this.scan.instanceMatrix.needsUpdate = true
    props.filter((o) => o.name === 'Brazier').forEach((o, k) => {
      const p = this.fires[k].g.position.set(o.x - w.x, floor(o.x - w.x, o.z - w.z), o.z - w.z)
      for (const m of this.braziers) m.setMatrixAt(k, new T.Matrix4().makeScale(0.7, 0.7, 0.7).setPosition(p))
    })
    for (const m of this.braziers) m.instanceMatrix.needsUpdate = true
  }

  update(s: Simulation, dt: number) {
    const w = !s.below && !s.field && s.location < 8 ? wildSites(s.location).find((q) => q.kind === 'rift') : undefined
    if (w && w !== this.at) this.raise(w)
    const show = !!w && dist(s.j, w) < 220
    this.group.visible = show
    const state = show ? s.wilds.state(w.id) : 'spent', open = state === 'active', t = s.time
    this.heat += ((open ? 1 : 0) - this.heat) * Math.min(1, dt * 1.6)
    if (!open && this.heat < 0.002) this.heat = 0
    const heat = this.heat, env = s.below ? 1 : 1 - 0.15 * heat
    // only on a change: below ground the engine's other views own it
    if (this.sky && env !== this.env) (this.scene as T.Scene).environmentIntensity = this.env = env
    if (this.sky && heat && !s.below) {
      const scene = this.scene as T.Scene, fog = scene.fog as T.FogExp2, back = scene.background as T.Color
      // a mood, not a filter: foes, the hero and the red warning rings must stay readable
      this.sky.tint.lerp(GLOOM, heat * 0.35)
      fog.color.lerp(GLOOM, heat * 0.35)
      back.lerp(GLOOM, heat * 0.35)
      this.sky.sun.color.lerp(RED, heat * 0.1)
      this.sky.sun.intensity *= 1 - 0.2 * heat
      this.sky.ambient.intensity *= 1 - 0.1 * heat
      this.sky.rim.color.lerp(RED, heat * 0.35)
    }
    if (!show) return
    // from afar a bowl is a few pixels, yet the rig is never frustum culled: its draws and shadows ran from 160 m off
    const near = dist(s.j, w) < 100
    for (const m of this.braziers) m.visible = near
    this.stones.castShadow = !this.low && near
    if (this.scan) this.scan.castShadow = near
    this.stones.visible = !(this.scan && dist(s.j, w) < 45)
    if (this.scan) this.scan.visible = !this.stones.visible
    this.pall.visible = heat > 0
    this.pall.material.opacity = 0.3 * heat
    // idle: the teal swirl alone; open: red, the crystal up, stones in the air and the beam; spent: all of it still and dark
    const u = this.pool.material.uniforms
    u.t.value = t
    u.c.value.copy(TEAL).lerp(RED, heat)
    u.k.value = state === 'spent' ? 0.07 : 0.75 - 0.45 * heat // open: faint, so the foes' ground rings read over it
    this.halo.visible = state !== 'spent'
    this.halo.material.color.copy(u.c.value)
    this.halo.material.opacity = 0.28 // the camera walks into this glow: any more washes the whole screen
    this.halo.position.y = 0.6 + 2.4 * heat
    this.beam.visible = open
    this.beam.material.opacity = 0.14 + 0.04 * Math.sin(t * 5.2)
    this.shards.visible = heat > 0.02
    this.shards.position.y = Math.sin(t * 0.8) * 0.16 - (1 - heat) * 5
    this.shards.rotation.y = t * 0.4
    this.dark.emissiveIntensity = 0.9 + 0.4 * Math.sin(t * 2.3)
    const d = this.dummy
    for (let k = 0; k < this.orbit.count; k++) {
      const a = t * 0.45 * heat + k * 2.4, r = 1.5 + (k % 3) * 0.55
      d.position.set(Math.cos(a) * r, 0.1 + heat * (3.6 + (k % 4) * 0.6 + Math.sin(t + k * 2) * 0.35), Math.sin(a) * r)
      d.rotation.set(a * heat, k, a * 0.7 * heat)
      d.scale.setScalar(0.22 + (k % 3) * 0.12)
      d.updateMatrix()
      this.orbit.setMatrixAt(k, d.matrix)
    }
    this.orbit.instanceMatrix.needsUpdate = true
    this.fires.forEach((f, k) => f.glow.scale.setScalar(1.6 + Math.sin(t * 9 + k * 2) * 0.18 + (this.low ? 0 : Math.sin(t * 23 + k) * 0.08)))
  }
}
