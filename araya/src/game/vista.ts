import * as T from 'three'
import { type Assets, model, radial, release } from './assets'
import {
  type Point,
  type Town,
  type Vessel,
  altar,
  angle,
  clamp,
  dist,
  earth,
  elevation,
  ground,
  pierX,
  pierY,
  pierZ,
  rng,
  towns,
  world,
} from './geography'
import { type Blocker, earthMaterial, forest, makeGround, seaStacks, wildMaterials } from './wild'
import { Sea } from './sea'

export type Quality = 'Auto' | 'Cinematic' | 'Balanced' | 'Performance'
const torch = ['#fffadfff', '#ffcf5cdd', '#ff692c77', '#ff742006', '#ff610000']

export class Vista {
  renderer: T.WebGLRenderer
  scene = new T.Scene()
  camera = new T.PerspectiveCamera(62, 1, 0.063, 565)
  sun = new T.DirectionalLight('#ffdf9b', 2.41)
  assets: Assets
  blocks: Blocker[] = []
  sea: Sea
  glow = radial(['#fff', '#ffffff88', '#ffffff2e', '#ffffff0c', '#ffffff00'])
  private time = { value: 0 }
  private fire = new T.SpriteMaterial({
    map: radial(torch),
    blending: T.AdditiveBlending,
    depthWrite: false,
    transparent: true,
  })
  private flames: T.Sprite[] = []
  private islands: { t: Town; near: T.Group; middle: T.Group; far: T.Group; low: T.Mesh; high: T.Mesh }[] = []
  private birds: T.Mesh[] = []
  private fleet: T.Mesh[] = []
  private totems: T.Sprite[] = []
  private shadowSize = 0
  private software = false
  private scale = 1
  private quality: Quality = 'Auto'
  private frames = 0
  private elapsed = 0

  constructor(canvas: HTMLCanvasElement, assets: Assets, boats: Vessel[], quality: Quality) {
    this.renderer = new T.WebGLRenderer({
      canvas,
      antialias: navigator.hardwareConcurrency > 3,
      alpha: false,
      powerPreference: 'high-performance',
    })
    this.assets = assets
    this.renderer.setClearColor('#eed5ac')
    const gl = this.renderer.getContext()
    const info = gl.getExtension('WEBGL_debug_renderer_info')
    this.software = !!info && /swiftshader|llvmpipe/i.test(gl.getParameter(info.UNMASKED_RENDERER_WEBGL))
    this.camera.layers.enable(1)
    this.sun.layers.enable(1)
    this.sun.shadow.camera.layers.enable(1)
    if (this.software) Object.values(assets.textures).forEach((texture) => (texture.anisotropy = 1))
    this.scene.fog = new T.FogExp2('#dbd3bb', 0.0074)
    this.scene.add(new T.HemisphereLight('#fff2e3', '#a2b8bb', 1.64), this.sun, this.sun.target)
    const fill = new T.DirectionalLight('#cfe6ff', 0.68)
    fill.position.set(4, 5, 7)
    this.scene.add(fill)
    this.sun.castShadow = true
    Object.assign(this.sun.shadow.camera, { left: -32, right: 32, top: 32, bottom: -32, near: 1, far: 146 })
    this.sun.shadow.camera.updateProjectionMatrix()
    this.sun.shadow.bias = -0.00038
    this.sun.shadow.normalBias = 0.046
    this.sun.shadow.radius = 1.37
    this.renderer.shadowMap.type = T.PCFSoftShadowMap
    this.sea = new Sea(this.scene, assets, this.software)
    const plants = wildMaterials(assets, this.time),
      terrain = earthMaterial(assets, this.software)
    seaStacks(this.scene, plants, this.software)
    towns.forEach((t, i) => {
      const trees = forest(t, plants, this.blocks, this.software)
      const near = trees.near,
        middle = new T.Group(),
        far = trees.far
      const high = makeGround(t, terrain, true, this.software),
        low = makeGround(t, terrain, false, this.software)
      const props = this.village(t, i)
      middle.add(props)
      this.islands.push({ t, near, middle, far, low, high })
      this.scene.add(near, middle, far, low, high)
    })
    this.addBirds()
    for (const boat of boats) this.addBoat(boat)
    this.setQuality(quality)
  }

  private village(t: Town, index: number) {
    const props = new T.Group()
    const place = (name: string, x: number, z: number, y = elevation(t, x, z), yaw = t.yaw) => {
      const obj = model(this.assets, name),
        p = world(t, x, z)
      obj.position.set(p.x, y, p.z)
      obj.rotation.y = -yaw
      props.add(obj)
      return obj
    }
    const lamp = (x: number, z: number, y: number) => {
      const obj = place('brazier', x, z, y)
      const flame = new T.Sprite(this.fire)
      flame.position.y = 1.399
      this.flames.push(flame)
      obj.add(flame)
    }
    const c = t.court
    place('temple', c.x, c.z, 4.44)
    place('altar', c.x, c.z + 0.64, 7.88)
    const stone = altar(index)
    const glow = new T.Sprite(
      new T.SpriteMaterial({
        map: this.glow,
        color: '#ffba47',
        blending: T.AdditiveBlending,
        transparent: true,
        depthWrite: false,
      }),
    )
    glow.position.set(stone.x, 9.62, stone.z)
    this.totems.push(glow)
    props.add(glow)
    this.blocks.push({ ...stone, top: 10.48, r: 0.76 })
    for (const side of [-1, 1]) {
      for (const z of [-1.465, 2.547])
        this.blocks.push({ ...world(t, c.x + side * 3.372, c.z + z), r: 0.817, top: 12.55 })
      for (let k = 0; k < 3; k++) {
        const x = c.x + side * (4.7 + k * 0.38),
          z = c.z - 8.23 - k * 3.23
        const h = elevation(t, x, z)
        const pillar = place('pillar', x, z, h)
        pillar.scale.y = k === 1 ? 0.571 : 1.5
        pillar.rotation.z = side * 0.067
        this.blocks.push({ ...world(t, x, z), r: 0.61, top: h + pillar.scale.y * 3 })
      }
      lamp(c.x + side * 2.478, c.z - 3.113, 7.885)
      lamp(c.x + side * 2.581, c.z - 9.213, 4.44)
    }
    place('pier', pierX, pierZ, pierY - 0.092)
    lamp(pierX + 1.325, pierZ - 0.56, pierY)
    for (const [x, z] of t.homes) {
      const p = world(t, x, z),
        y = elevation(t, x, z) + 0.16
      const door = angle(p, world(t, 0, -25.61))
      const hut = place('bohio', x, z, y, door)
      if (index === 1) hut.scale.y = 1.19
      this.blocks.push({ ...p, r: 2.765, top: y + 4.718, door })
      const front = world({ x, z, yaw: door - t.yaw }, 1.613, -3.163)
      place('pots', front.x, front.z)
      const post = world({ x, z, yaw: door - t.yaw }, -1.414, -3.159)
      if (z < -21) lamp(post.x, post.z, elevation(t, post.x, post.z))
    }
    const stalls = [
      [[8, -21.25]],
      [
        [-15, -32],
        [4, -35.37],
      ],
      [
        [-9.36, -18.9],
        [14.64, -32.6],
        [6, -12.53],
      ],
    ]
    for (const [x, z] of stalls[index]) {
      const h = elevation(t, x, z),
        p = world(t, x, z)
      const yaw = angle(p, world(t, 0, -28))
      place('weaver', x, z, h, yaw + Math.PI)
      this.blocks.push({ ...p, r: 1.19, top: h + 2.8 })
      place('pots', x + 0.949, z + 1.47)
    }
    for (const [x, z] of [
      [-6.46, -33.86],
      [9.33, -44.28],
      [-6.3, -21.73],
      [14.6, -14.5],
    ])
      place('pennant', x, z)
    return props
  }

  private addBirds() {
    const rand = rng(259)
    const mat = new T.MeshBasicMaterial({ color: '#352922', side: T.DoubleSide })
    for (let i = 0; i < 19; i++) {
      const geo = new T.BufferGeometry()
      geo.setAttribute(
        'position',
        new T.Float32BufferAttribute(
          [
            -0.79, 0, 0, -0.29, 0.14, -0.111, -0.179, 0.09, 0.08, 0, 0, -0.2, 0, 0, 0.184, 0.29, 0.14, -0.111,
            0.179, 0.09, 0.08, 0.79, 0, 0,
          ],
          3,
        ),
      )
      geo.setIndex([0, 1, 2, 1, 2, 3, 2, 3, 4, 3, 4, 6, 3, 6, 5, 5, 6, 7])
      const gull = new T.Mesh(geo, mat)
      gull.scale.setScalar(0.49 + rand() * 0.68)
      this.birds.push(gull)
      this.scene.add(gull)
    }
  }

  addBoat(v: Vessel) {
    const boat = model(this.assets, v.kind)
    if (v.kind === 'galleon') {
      boat.material = boat.material.clone()
      boat.material.onBeforeCompile = (shader) => {
        shader.uniforms.wind = this.time
        shader.vertexShader =
          'uniform float wind;\n' +
          shader.vertexShader.replace(
            '#include <begin_vertex>',
            `
          vec3 transformed=position;
          if (position.y>4.0 && ((uv.x<.25 && uv.y>.666) || (uv.x>.5 && uv.x<.75 && uv.y>.333 && uv.y<.667))) {
            transformed.z+=.077*sin(position.x*1.9+wind*2.8+position.y*.9);
          }
        `,
          )
      }
    }
    this.fleet.push(boat)
    this.scene.add(boat)
  }

  resize() {
    const { clientWidth: w, clientHeight: h } = this.renderer.domElement
    if (!w || !h) return
    this.camera.aspect = w / h
    this.camera.fov = this.camera.aspect < 1 ? 75 : 60
    this.camera.updateProjectionMatrix()
    const budget =
      this.quality === 'Cinematic'
        ? 3.6e6
        : this.quality === 'Performance'
          ? 5e5
          : this.software && this.quality === 'Auto'
            ? 1.1e6
            : 1.9e6
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, Math.sqrt(budget / w / h)) * this.scale)
    this.renderer.setSize(w, h, false)
  }

  setQuality(quality: Quality) {
    this.quality = quality
    const full =
      quality === 'Cinematic' ||
      (quality === 'Auto' && !this.software && !matchMedia('(pointer:coarse)').matches)
    this.sea.reflection(full)
    this.renderer.shadowMap.enabled = quality !== 'Performance' && !(this.software && quality === 'Auto')
    const size = full ? 2048 : 1024
    if (size !== this.shadowSize) {
      this.sun.shadow.mapSize.set(size, size)
      this.sun.shadow.map?.dispose()
      this.sun.shadow.map = null
      this.shadowSize = size
    }
    this.scale = this.software && quality === 'Auto' ? 0.73 : 1
    this.frames = 0
    this.elapsed = 0
    this.resize()
  }

  render(p: Point, boats: Vessel[], shrines: boolean[], time: number, dt: number, helm = -1, velocity = 0) {
    const isSlow = this.software || this.quality === 'Performance'
    this.time.value = time
    this.sea.update(time, boats, helm, velocity)
    for (const [i, boat] of boats.entries()) {
      const mesh = this.fleet[i]
      mesh.visible = dist(p, boat) < (boat.kind === 'canoe' ? 78 : isSlow ? 108 : 238)
      mesh.position.set(boat.x, 0.067 * Math.sin(time * 1.221 + i), boat.z)
      mesh.rotation.set(
        0.019 * Math.sin(time * 1.044 + i),
        -boat.yaw,
        0.024 * Math.sin(time * 1.832 + i),
        'YXZ',
      )
    }
    for (const { t, near, middle, far, low, high } of this.islands) {
      const d = dist(t, p)
      near.visible = d < 82
      middle.visible = d < (isSlow ? 106 : 154)
      high.visible = d < 94
      low.visible = !high.visible
      far.visible = d < (isSlow ? 126 : 195)
    }
    this.totems.forEach((sprite, i) => {
      sprite.scale.setScalar(3.7 + 0.48 * Math.sin(3 * time))
      sprite.material.color.set(shrines[i] ? '#2affeb' : '#ffc535')
    })
    this.flames.forEach((s, i) => s.scale.set(0.46, 0.881 + 0.231 * Math.sin(i + time * 12), 1))
    this.birds.forEach((b, i) => {
      const a = i * 1.914 + time * (0.093 + (i % 8) * 0.007),
        t = towns[i % 3]
      const pos = world(t, Math.sin(a) * 35, -58 + Math.cos(a) * 22)
      b.position.set(pos.x, 10 + ((i * 53) % 9) + Math.sin(i + time * 0.56) * 1.7, pos.z)
      b.rotation.set(0, a - t.yaw, Math.cos(time * 0.92 + i) * 0.43)
      const v = b.geometry.attributes.position
      v.setY(0, Math.cos(time * 6 + i) * 0.285 + 0.118)
      v.setY(7, v.getY(0))
      v.needsUpdate = true
    })
    const y = Math.max(1, earth(p))
    const x = Math.round(p.x * 4) / 4,
      z = Math.round(p.z * 4) / 4
    this.sun.position.set(x - 31, y + 47, z - 48)
    this.sun.target.position.set(x, y, z)
    this.renderer.render(this.scene, this.camera)
    if (this.quality === 'Auto' && ++this.frames > 6) {
      this.elapsed += dt
      if (this.frames === (this.software ? 16 : 36)) {
        const fps = (this.frames - 6) / this.elapsed
        this.frames = 6
        this.elapsed = 0
        const s = clamp(this.scale + (fps < 24 ? -0.1 : fps > 52 ? 0.06 : 0), this.software ? 0.53 : 0.63, 1)
        if (s !== this.scale) {
          this.scale = s
          this.resize()
        }
      }
    }
  }

  // Camera sweeps are clipped by architecture and terrain, but not by leaves.
  cameraRange(center: T.Vector3, backward: T.Vector3, distance: number) {
    for (const b of this.blocks) {
      const dx = b.x - center.x,
        dz = b.z - center.z
      const s = dx * backward.x + dz * backward.z
      if (s < 0 || s > distance + 4 || b.top < center.y + s * backward.y) continue
      const cross = Math.abs(dx * backward.z - dz * backward.x)
      const r = b.door !== undefined ? b.r + 0.54 : Math.min(0.95, b.r)
      if (cross < r && dx * dx + dz * dz >= r * r * 0.8)
        distance = Math.min(distance, Math.max(0.17, s - Math.sqrt(r * r - cross * cross) - 0.23))
    }
    for (let i = 0.5; i < distance; i += 0.36) {
      const p = { x: center.x + backward.x * i, z: center.z + backward.z * i }
      if (Math.max(0, ground(p)) + 0.23 > center.y + backward.y * i) return i - 0.3
    }
    return distance
  }

  dispose() {
    this.sun.shadow.dispose()
    this.sea.dispose()
    this.glow.dispose()
    release(this.scene, this.assets.models)
    Object.values(this.assets.textures).forEach((t) => t.dispose())
    this.renderer.dispose()
  }
}
