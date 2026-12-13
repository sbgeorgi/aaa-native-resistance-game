import * as T from 'three'
import { loadAssets, type Assets } from './assets'
import { Simulation, type Overlay, type Panel } from './simulation'
import { Input } from './input'
import { sound } from './sound'
import { createCast } from './actors'
import { makeFX } from './particles'
import { landscape } from './village'
import { buildChamber } from './temple'
import { createTerrain } from './terrain'
import { watercourses } from './biomes'
import { createEcology } from './ecology'
import { createReef } from './reef'
import { target, type Journey } from './journey'
import { clamp, daylight, dist, ground, islands, mix, nearSite, step, type Point } from './world'
import { campfire } from './places'
import type { ScenarioId } from '@/lib/trials'

export type ScreenMarker = { x: number; y: number; d: number; visible: boolean }
export type Frame = {
  marker?: ScreenMarker
  labels: (ScreenMarker & { name: string; danger: boolean; health?: number; warning?: boolean; heavy?: boolean })[]
  fps: number
}
export type Callbacks = {
  open: (panel: Overlay) => void
  progress: (n: number) => void
  frame: (frame: Frame) => void
  lost: () => void
}
export class Engine {
  private canvas: HTMLCanvasElement
  private gl: T.WebGLRenderer
  private scene = new T.Scene()
  private sea = new T.Scene()
  private eye = new T.PerspectiveCamera(55, 1, 0.046, 1200)
  private sun = new T.DirectionalLight(0xffd696, 2.67)
  private ambient = new T.HemisphereLight(0xfff6ef, 0x6e7260, 1.48)
  private fire = new T.PointLight(0xff6b23, 6.4, 12, 1.61)
  private clock = { value: 0 }
  private sunDir = { value: new T.Vector4(0.42, 0.35, -0.71, 1) }
  private tint = { value: new T.Color(0xc9dccd) }
  private wind = { value: 1 }
  private channels: ReturnType<typeof watercourses>
  private ecology: ReturnType<typeof createEcology>
  private reef: ReturnType<typeof createReef>
  private terrain: ReturnType<typeof createTerrain>
  private cast: ReturnType<typeof createCast>
  private cave: ReturnType<typeof buildChamber> | null = null
  private effects: ReturnType<typeof makeFX>
  private biomes = new Map<number, ReturnType<typeof landscape>>()
  private data: Assets
  private callback: Callbacks
  private low: boolean
  private adaptive = 1
  private w = 0
  private h = 0
  private quality = ''
  private anchor = new T.Vector3()
  private locked = false
  private ray = new T.Vector3()
  private id = 0
  private previous = 0
  private ticks = 0
  private windowAt = 0
  private fps = 0
  private lastUI = -1
  private destroyed = false
  private cancel = new AbortController()
  private t = 0
  private lastLight = -8
  private lightOrigin = new T.Vector3()
  private idle = true
  readonly sim: Simulation
  static async make(canvas: HTMLCanvasElement, j: Journey, fn: Callbacks, signal: AbortSignal, scenario?: ScenarioId) {
    const test = document.createElement('canvas').getContext('webgl2'),
      info = test?.getExtension('WEBGL_debug_renderer_info')
    const slow =
      !!info && /swiftshader|llvmpipe|software/i.test(test!.getParameter(info.UNMASKED_RENDERER_WEBGL))
    test?.getExtension('WEBGL_lose_context')?.loseContext()
    const gl = new T.WebGLRenderer({
      canvas,
      antialias: !slow && j.settings.quality !== 'Performance',
      powerPreference: 'high-performance',
      alpha: false,
    })
    fn.progress(0.04)
    try {
      const a = await loadAssets(
        (n) => {
          if (!signal.aborted) fn.progress(0.055 + 0.68 * n)
        },
        slow || navigator.hardwareConcurrency <= 2 || matchMedia('(max-width:720px)').matches,
      )
      if (signal.aborted) {
        gl.dispose()
        return
      }
      await new Promise<void>((r) => requestAnimationFrame(() => r()))
      const engine = new Engine(gl, canvas, a, j, fn, slow, scenario)
      if (signal.aborted) {
        engine.dispose()
        return
      }
      fn.progress(1)
      return engine
    } catch (e) {
      gl.dispose()
      throw e
    }
  }
  private constructor(
    gl: T.WebGLRenderer,
    canvas: HTMLCanvasElement,
    a: Assets,
    j: Journey,
    cb: Callbacks,
    slow: boolean,
    scenario?: ScenarioId,
  ) {
    this.canvas = canvas
    this.data = a
    this.callback = cb
    this.gl = gl
    this.low = slow
    if (slow) for (const tx of Object.values(a.textures)) tx.anisotropy = 1
    this.gl.outputColorSpace = T.SRGBColorSpace
    this.gl.toneMapping = T.ACESFilmicToneMapping
    this.gl.toneMappingExposure = 1.09
    this.scene.background = new T.Color(0x98c7cd)
    this.scene.fog = new T.FogExp2(0xbdd7d6, 0.0031)
    this.scene.add(this.ambient, this.sun, this.sun.target, this.sea, this.fire)
    this.sun.castShadow = true
    this.sun.shadow.bias = -0.00019
    this.sun.shadow.normalBias = 0.064
    this.sun.shadow.radius = 2
    this.sun.shadow.mapSize.setScalar(slow ? 1024 : j.settings.quality === 'Cinematic' ? 4096 : 2048)
    Object.assign(this.sun.shadow.camera, { left: -32, right: 32, bottom: -32, top: 32, near: 1, far: 258 })
    this.sun.shadow.camera.updateProjectionMatrix()
    this.gl.shadowMap.type = T.PCFSoftShadowMap
    const input = new Input(
      canvas,
      () => j.settings,
      (action) => this.pause(action as Panel),
    )
    this.sim = new Simulation(j, input, cb.open, scenario)
    input.enabled = () => !this.sim.paused
    this.sim.time = Math.max(0, j.playtimeMs / 1000)
    this.clock.value = this.sim.time
    cb.progress(0.81)
    this.terrain = createTerrain(this.sea, a.textures, this.clock, this.sunDir, this.tint, this.wind, slow)
    this.effects = makeFX(this.scene, slow)
    this.sim.emit = this.effects.pulse
    this.channels = watercourses(this.sea, a, this.clock, this.low)
    this.ecology = createEcology(this.sea, this.low)
    this.reef = createReef(this.sea, this.low)
    if (this.sim.field?.clearing) this.buildTrialCourt(this.sim.field.clearing)
    this.cast = createCast(this.scene, a, slow)
    this.t = this.sim.time
    this.resize()
    this.updateScene(0)
    cb.progress(0.93)
    this.gl.render(this.scene, this.eye)
    this.display()
    const opts = { signal: this.cancel.signal }
    window.addEventListener(
      'blur',
      () => {
        if (!this.sim.paused) this.pause('pause')
      },
      opts,
    )
    document.addEventListener(
      'visibilitychange',
      () => {
        sound.focus(document.hidden)
        if (document.hidden && !this.sim.paused) this.pause('pause')
      },
      opts,
    )
    window.addEventListener('pagehide', () => this.sim.store(), opts)
    canvas.addEventListener(
      'webglcontextlost',
      (e) => {
        e.preventDefault()
        if (!this.destroyed) {
          this.sim.paused = true
          this.sim.store()
          cb.lost()
        }
      },
      opts,
    )
    this.id = requestAnimationFrame(this.tick)
  }
  pause(panel: Panel) {
    if (this.sim.paused) return
    this.sim.store()
    this.sim.menu({ type: panel })
  }
  resume() {
    this.sim.paused = false
    this.sim.input.reset()
    this.sim.refresh()
    this.sim.persist()
    this.previous = 0
    this.lastUI = -1
    this.windowAt = performance.now()
    this.ticks = 0
    this.locked = false
    sound.situation(true)
  }
  resize() {
    this.w = this.canvas.clientWidth || innerWidth
    this.h = this.canvas.clientHeight || innerHeight
    this.quality = this.sim.settings.quality
    this.eye.aspect = this.w / this.h
    this.eye.updateProjectionMatrix()
    const high = this.quality === 'Cinematic',
      fast = this.quality === 'Performance'
    const ratio = this.low
      ? Math.min(
          1.15,
          Math.sqrt((high ? 1460000 : fast ? 235000 : this.idle ? 760000 : 302500) / (this.w * this.h)),
        )
      : Math.min(
          devicePixelRatio,
          high ? 2.3 : fast ? 1 : 1.6,
          Math.sqrt((high ? 8300000 : fast ? 940000 : 2460000) / (this.w * this.h)),
        )
    this.gl.setPixelRatio(ratio * (this.low && this.idle ? 1 : this.adaptive))
    this.gl.setSize(this.w, this.h, false)
    this.gl.shadowMap.enabled = !fast
    this.gl.shadowMap.autoUpdate = !this.low
    this.gl.shadowMap.needsUpdate = true
  }
  private buildTrialCourt(center: Point) {
    // Interior grid follows the shared heightfield so the floor does not hover or eat feet.
    const tile = new T.PlaneGeometry(23.5, 23.5, 24, 24).rotateX(-Math.PI / 2)
    const pos = tile.attributes.position, uv = tile.attributes.uv
    for (let i=0;i<pos.count;i++) {
      const x=pos.getX(i), z=pos.getZ(i)
      const edge=Math.max(1, Math.hypot(x,z)/11.75), px=center.x+x/edge, pz=center.z+z/edge
      pos.setXYZ(i,px,ground({x:px,z:pz})+.087,pz)
      uv.setXY(i,uv.getX(i)*5,uv.getY(i)*5)
    }
    tile.computeVertexNormals()
    const stone = new T.MeshStandardMaterial({ map:this.data.textures.limestone, normalMap:this.data.textures['limestone-normal'], color:0xa59973, roughness:.91, normalScale:new T.Vector2(.34,.34) })
    const stage = new T.Mesh(tile,stone);stage.receiveShadow=true;this.sea.add(stage)
    const stones = new T.InstancedMesh(new T.DodecahedronGeometry(1,0),stone,42), proxy=new T.Object3D()
    for(let i=0;i<stones.count;i++) {
      const a=i/stones.count*Math.PI*2, p=step(center,a,11.7+.16*Math.sin(i*2.2))
      proxy.position.set(p.x, ground(p)+.23,p.z);proxy.rotation.y=a+.4;proxy.scale.set(.48+.11*Math.sin(i),.29+.05*Math.cos(i*2.9),.47);proxy.updateMatrix();stones.setMatrixAt(i,proxy.matrix)
    }
    stones.castShadow=true;stones.receiveShadow=true;this.sea.add(stones)
  }
  private illumination() {
    const s = this.sim,
      h = s.j.hour,
      inside = s.below,
      water = !inside && s.diving && this.eye.position.y < s.surface({x:this.eye.position.x,z:this.eye.position.z}) - .051,
      light = daylight(h),
      storm = s.storm,
      dim = 1 - light,
      early = h < 10 || h > 16.54
    const sunHeight = clamp(Math.sin(((h - 6.2) * Math.PI) / 13.87), 0.21, 1),
      azimuth = h > 12 ? -1 : 1
    const dir = this.sunDir.value.set(
      azimuth * (0.102 + sunHeight * 0.157),
      sunHeight * 0.67 + 0.008,
      -0.96,
      light,
    )
    const flicker = storm && Math.sin(s.time * 5.21 + Math.sin(s.time * 2.7)) > 0.987
    this.wind.value = s.swell
    this.tint.value.setHex(early ? 0xfbe2c8 : 0xbed9e6)
    if (storm) this.tint.value.setHex(0x7f919b)
    const haze = this.scene.fog as T.FogExp2
    haze.color.copy(this.tint.value).lerp(new T.Color(0x284157), dim)
    haze.density = inside
      ? 0.019
      : water
        ? 0.061
        : s.weather === 'Mist'
          ? 0.0082
          : storm
            ? 0.0054
            : s.night
              ? 0.0045
              : 0.00292
    if (inside) haze.color.setHex(0x143136)
    else if (water) haze.color.setHex(0x164d5b)
    ;(this.scene.background as T.Color).setHex(water ? 0x164d5b : inside ? 0x15272a : 0x98c7cd)
    this.terrain.sky.visible = !water && !inside
    this.sea.visible = !inside
    this.terrain.keels.forEach((b) => (b.w = 0))
    this.ambient.color
      .setHex(inside ? 0x93e1e0 : water ? 0x3cd5d1 : 0xddeaff)
      .lerp(new T.Color(0x6ca4ed), dim * 0.74)
    this.ambient.intensity = inside ? 1.08 : water ? 2.6 : 1.15 * light + 0.59
    this.ambient.groundColor.setHex(inside ? 0x997354 : 0x788379)
    this.sun.color
      .setHex(inside ? 0x94fdea : water ? 0x88e9ff : early ? 0xffce87 : 0xffebce)
      .lerp(new T.Color(0x85bdff), dim)
    this.sun.intensity = inside ? 1.14 : flicker ? 4.69 : storm ? 1.12 : 3.19 * light + 0.48
    if (
      !this.low ||
      s.time - this.lastLight > 12 ||
      this.lightOrigin.distanceToSquared(this.sun.target.position) > 90 ||
      this.gl.shadowMap.needsUpdate
    ) {
      this.sun.target.position.set(s.j.x, s.y, s.j.z)
      this.sun.position.set(s.j.x + dir.x * 96, s.y + Math.max(0.54, dir.y) * 105, s.j.z + dir.z * 98)
      this.lastLight = s.time
      this.gl.shadowMap.needsUpdate = true
    }
    this.lightOrigin.set(s.j.x, s.y, s.j.z)
    this.gl.toneMappingExposure = inside ? 1.21 : 1.05 + dim * 0.2
    this.sun.castShadow = !inside && !water
    const id = s.location,
      p = id < 8 ? campfire(id) : s.j
    this.fire.visible = !inside && id < 8 && dist(p, s.j) < 38
    if (this.fire.visible) {
      this.fire.position.set(p.x, ground(p) + 1.11, p.z)
      this.fire.intensity = (5.1 + dim * 6) * (1 + 0.18 * Math.cos(s.time * 19))
    }
  }
  private camera(dt: number) {
    const s = this.sim,
      j = s.j,
      eye = this.eye,
      rad = j.yaw - (s.sailing && j.aboard >= 4 && !s.first ? .28 : 0),
      pitch = s.diving ? clamp(s.pitch, -.5, .24) : s.pitch
    const aboard = s.sailing,
      swim = s.swimming,
      big = aboard && j.aboard >= 4,
      person = s.first
    const viewHeight = person ? 1.6 : big ? 6.8 : aboard ? 1.94 : swim ? s.diving ? .62 : 1.16 : s.crouch ? 1.04 : 1.28
    const aim = new T.Vector3(j.x, s.y + viewHeight, j.z)
    if (!this.locked || this.anchor.distanceTo(aim) > 7) {
      this.anchor.copy(aim)
      this.locked = true
    }
    this.anchor.lerp(aim, person ? 1 : clamp(1 - Math.exp(-dt * (this.low ? 15 : 20))))
    let d = person ? 0.036 : big ? 43 : aboard ? 8.6 : swim ? 4.65 : s.inBattle ? 5.7 : 4.11
    if (!person) {
      for (let k = 0.61; k < d; k += 0.31) {
        const p = step(j, rad + Math.PI, k * Math.cos(pitch)),
          y = this.anchor.y + Math.sin(pitch) * k
        if (
          (s.below ? Math.abs(p.x) > 7.39 || p.z < -56 || p.z > 7 : ground(p) > y - 0.29) ||
          (!s.below &&
            !aboard &&
            s.barriers.some(
              (w) =>
                w.h > y &&
                Math.abs(p.x - w.x) < w.r + 0.07 &&
                Math.abs(p.z - w.z) < w.r + 0.07 &&
                dist(p, w) < w.r + 0.07,
            ))
        ) {
          d = Math.max(0.76, k - 0.48)
          break
        }
      }
    }
    const pan = person ? 0 : big ? 2.1 : aboard ? 0 : s.inBattle && !swim ? .91 : .28
    const shake = s.settings.motion ? s.shake * 0.109 : 0
    eye.position.set(
      this.anchor.x - Math.sin(rad) * d * Math.cos(pitch) + pan * Math.cos(rad),
      this.anchor.y + Math.sin(pitch) * d + Math.sin(this.t * 94) * shake,
      this.anchor.z + Math.cos(rad) * d * Math.cos(pitch) + pan * Math.sin(rad),
    )
    if (!s.below && !s.diving) eye.position.y = Math.max(s.surface(j) + .24, eye.position.y)
    eye.rotation.set(-pitch + shake * Math.sin(this.t * 24) * 0.25, -rad, s.settings.motion ? -s.glideBank *.16 : 0, 'YXZ')
    const fov =
      (person ? 69 : this.w < this.h ? 68 : 54) +
      (s.settings.motion && !person ? clamp((s.speed - 5) * 0.83, 0, 5) : 0) -
      (s.combat.guard ? 6 : 0)
    eye.fov = mix(eye.fov, fov, this.lastUI < 0 ? 1 : clamp(dt * 7))
    eye.updateProjectionMatrix()
    eye.updateMatrixWorld()
  }
  private updateScene(dt: number) {
    const s = this.sim,
      j = s.j
    this.t = this.clock.value = s.time
    if (this.cave) this.cave.hall.visible = s.below
    if (s.below) {
      if (!this.cave) this.cave = buildChamber(this.scene, this.data, this.low)
      this.cave.hall.visible = true
      this.cave.update(s)
      s.barriers = []
    } else {
      const nearest = nearSite(j)
      for (const island of islands) {
        const d = dist(island, j) - Math.max(island.rx, island.rz)
        if (!this.biomes.has(island.id) && d < (island.id < 8 ? 76 : 38))
          this.biomes.set(island.id, landscape(this.sea, island, this.data, this.clock, this.low, this.wind, this.sim.field?.clearing))
      }
      s.barriers = this.biomes.get(nearest.id)?.barriers ?? []
    }
    this.camera(dt)
    this.illumination()
    if (!s.below) {
      this.terrain.update(j, s.night, this.eye)
      this.channels(s)
      this.ecology(s)
      this.reef(s)
    }
    if (!s.below)
      this.biomes.forEach((land, id) => {
        const a = islands[id]
        land.update(
          this.eye,
          j,
          dist(j, a) - Math.max(a.rx, a.rz),
          this.quality === 'Cinematic' ? 1.34 : this.quality === 'Performance' ? 0.78 : 1,
        )
      })
    this.cast(s, dt, this.terrain.keels)
    this.effects.tick(s, dt)
  }
  project(p: Point, h: number): ScreenMarker {
    const q = this.ray.set(p.x, h, p.z).project(this.eye)
    return {
      x: (q.x + 1) * 0.5,
      y: (1 - q.y) * 0.5,
      visible: q.z > -1 && q.z < 1 && Math.abs(q.x) < 0.97 && Math.abs(q.y) < 0.95,
      d: Math.round(dist(p, this.sim.j)),
    }
  }
  private display() {
    const s = this.sim,
      j = s.j,
      c = s.combat,
      t = target(j)
    const frame: Frame = { fps: this.fps, labels: [] }
    if (t) {
      const type = s.task?.kind
      frame.marker = this.project(
        t,
        s.drowning
          ? -2.44
          : s.field?.goal?.depth && s.field.goal.depth < 0
            ? s.field.goal.depth
            : type === 'dive' && s.diving
            ? -2.14
            : Math.max(0.01, s.floor(t)) + (type === 'talk' ? 2.34 : type === 'collect' ? 1.51 : 2.06),
      )
    }
    for (const m of c.live) {
      const q = this.project(m, Math.max(-0.14, s.floor(m)) + (m.boat ? 7 : m.boss ? 2.62 : 2.02))
      if (q.visible)
        frame.labels.push({ ...q, name: m.name, danger: true, health: m.hp / m.max, warning: m.wind > 0, heavy: m.heavy })
    }
    if (c.vision > 0)
      for (const o of s.nearby) {
        const q = this.project(o, o.y + 1.51)
        if (q.visible && q.d > 3) frame.labels.push({ ...q, name: o.name, danger: false })
      }
    this.callback.frame(frame)
    this.lastUI = performance.now()
  }
  private tick = (at: number) => {
    if (this.destroyed) return
    this.id = requestAnimationFrame(this.tick)
    if (
      this.w !== this.canvas.clientWidth ||
      this.h !== this.canvas.clientHeight ||
      this.sim.settings.quality !== this.quality
    ) {
      this.adaptive = 1
      this.resize()
      if (this.sim.paused) this.gl.render(this.scene, this.eye)
    }
    if (this.sim.paused) return
    const dt = this.previous ? clamp((at - this.previous) / 1000, 0.001, this.low ? 0.29 : 0.097) : 0.016
    this.previous = at
    this.ticks++
    if (at - this.windowAt > 2400) {
      this.fps = Math.floor((this.ticks * 1000) / (at - this.windowAt))
      this.ticks = 0
      this.windowAt = at
      if (
        !this.low &&
        this.quality !== 'Cinematic' &&
        this.fps < 20 &&
        this.adaptive > (this.low ? 0.716 : 0.73)
      ) {
        this.adaptive *= 0.9
        this.resize()
      }
    }
    if (this.low && this.quality === 'Balanced') {
      const active =
        this.sim.speed > 0.04 ||
        this.sim.inBattle ||
        this.sim.input.x ||
        this.sim.input.z ||
        this.sim.input.spin ||
        this.sim.input.pitch ||
        this.sim.input.keys.size
      if (!!active === this.idle && (!this.idle ? this.sim.time - this.sim.recentMove > 0.85 : true)) {
        this.idle = !this.idle
        this.resize()
      }
    }
    this.sim.input.tick()
    const stop = this.sim.settings.motion ? Math.min(dt, this.sim.combat.impact) : 0
    this.sim.combat.impact = Math.max(0, this.sim.combat.impact - dt)
    let left = dt - 0.72 * stop
    while (left > 0.00001 && !this.sim.paused) {
      const sub = Math.min(0.01667, left)
      this.sim.update(sub)
      this.sim.input.clean()
      left -= sub
    }
    const s = this.sim
    sound.environment(
      s.diving
        ? 'submerged'
        : s.below
          ? 'underground'
          : s.atSea
            ? 'crossing'
            : s.j.mission === 0 && s.location === 0
              ? 'festival'
              : 'grove',
      s.weather,
    )
    sound.situation(true, this.sim.inBattle)
    this.updateScene(dt)
    this.gl.render(this.scene, this.eye)
    if (at - this.lastUI > 45 || this.sim.paused) this.display()
  }
  dispose() {
    if (this.destroyed) return
    this.destroyed = true
    this.cancel.abort()
    cancelAnimationFrame(this.id)
    this.sim.input.dispose()
    for (const biome of this.biomes.values()) biome.dispose()
    this.terrain.depth.dispose()
    sound.situation(false)
    const baked = new Set<T.Material>()
    this.scene.traverse((o) => {
      if (o instanceof T.Mesh || o instanceof T.Points || o instanceof T.Sprite || o instanceof T.Line) {
        o.geometry?.dispose()
        if (Array.isArray(o.material)) o.material.forEach((m) => baked.add(m))
        else baked.add(o.material)
        if (o instanceof T.InstancedMesh) o.dispose()
        if (o instanceof T.SkinnedMesh) o.skeleton.dispose()
      }
    })
    baked.forEach((m) => m.dispose())
    this.sun.shadow.dispose()
    this.gl.dispose()
  }
}
