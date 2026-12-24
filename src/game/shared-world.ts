import * as T from 'three'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { loadAssets, type Assets } from './assets'
import { isCompactDevice } from './compact'
import { createTerrain } from './terrain'
import { watercourses } from './biomes'
import { createEcology } from './ecology'
import { createLook, lookOf } from './look'
import { campaign } from './missions'
import { createFlock } from './flock'
import { createReef } from './reef'
import { landscape } from './village'
import { wildSites } from './wilds'
import { maskKey } from './scars'
import { campfire } from './places'
import { clamp, daylight, dist, ground, islands, mix, nearSite, type Point } from './world'
import { deepFog } from './deep-look'
import type { Simulation } from './simulation'
import type { LabQuality } from '@/lib/trials'

const SanitizeShader = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; varying vec2 vUv;
    float clean(float x){ if((floatBitsToInt(x) & 0x7fffffff) > 0x7f800000) return 0.0; return clamp(x, 0.0, 1024.0); }
    void main(){ vec4 c = texture2D(tDiffuse, vUv); gl_FragColor = vec4(clean(c.r), clean(c.g), clean(c.b), clean(c.a)); }`,
}

const AtmosphereShader = {
  uniforms: {
    tDiffuse: { value: null as T.Texture | null },
    uSunScreen: { value: new T.Vector2(0.5, 0.7) },
    uSunStrength: { value: 0.0 },
    uSunColor: { value: new T.Color(0xffdfa8) },
    uUnderwater: { value: 0.0 },
    uImpact: { value: 0.0 },
    uTime: { value: 0.0 },
    uVignette: { value: 0.24 },
  },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform vec2 uSunScreen; uniform float uSunStrength; uniform vec3 uSunColor;
    uniform float uUnderwater; uniform float uImpact; uniform float uTime; uniform float uVignette; varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec2 uv = vUv;
      if (uUnderwater > 0.001){ uv.x += sin(uv.y * 22.0 + uTime * 2.4) * 0.0028 * uUnderwater; uv.y += cos(uv.x * 19.0 + uTime * 2.0) * 0.0022 * uUnderwater; }
      vec2 centered = uv - 0.5; float r2 = dot(centered, centered);
      float ca = (uImpact * 0.0085 + uUnderwater * 0.0022) * (0.35 + r2 * 2.2);
      vec3 col = ca > 0.0001
        ? vec3(texture2D(tDiffuse, uv + centered * ca).r, texture2D(tDiffuse, uv).g, texture2D(tDiffuse, uv - centered * ca).b)
        : texture2D(tDiffuse, uv).rgb;
      if (uSunStrength > 0.005){
        vec2 delta = (uSunScreen - uv) * 0.065; vec2 sUv = uv; float rays = 0.0; float decay = 1.0;
        for (int i = 0; i < 8; i++){ sUv += delta; vec3 sp = texture2D(tDiffuse, clamp(sUv, vec2(0.0), vec2(1.0))).rgb; rays += max(0.0, dot(sp, vec3(0.2126, 0.7152, 0.0722)) - 0.78) * decay; decay *= 0.84; }
        col += uSunColor * rays * uSunStrength * (1.0 - smoothstep(0.0, 1.15, length(uv - uSunScreen))) * 0.085;
      }
      if (uUnderwater > 0.001){
        float shaft = pow(0.5 + 0.5 * sin(uv.x * 14.0 + uTime * 0.9 + sin(uv.x * 5.0 - uTime * 0.5)), 4.0) * uv.y;
        col = mix(col, col * vec3(0.68, 0.96, 1.06) + vec3(0.03, 0.14, 0.16) * shaft, uUnderwater * 0.55);
      }
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col *= mix(vec3(0.96, 0.99, 1.05), vec3(1.04, 1.01, 0.96), smoothstep(0.08, 0.82, luma));
      col = mix(vec3(luma), col, 1.06);
      col *= 1.0 - smoothstep(0.42, 1.08, length(centered) * 1.38) * uVignette;
      col += (hash(uv * vec2(1920.0, 1080.0) + fract(uTime) * 137.0) - 0.5) * 0.009;
      gl_FragColor = vec4(max(vec3(0.0), col), 1.0);
    }`,
}

function createEnvScene() {
  const envScene = new T.Scene()
  const uniforms = {
    uTop: { value: new T.Color(0x2d74c4) },
    uHorizon: { value: new T.Color(0xdbeaf2) },
    uGround: { value: new T.Color(0x2a6668) },
    uSunDir: { value: new T.Vector3(0.4, 0.5, -0.7).normalize() },
    uSunCol: { value: new T.Color(0xffe0b0) },
    uSunPow: { value: 4.5 },
  }
  const dome = new T.Mesh(
    new T.SphereGeometry(20, 24, 16),
    new T.ShaderMaterial({
      side: T.BackSide,
      uniforms,
      vertexShader: `varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        uniform vec3 uTop, uHorizon, uGround, uSunDir, uSunCol; uniform float uSunPow; varying vec3 vD;
        void main(){
          vec3 d = normalize(vD);
          vec3 sky = d.y >= 0.0 ? mix(uHorizon, uTop, pow(d.y, 0.55)) : mix(uHorizon * 0.65, uGround, pow(-d.y, 0.45));
          float s = max(0.0, dot(d, uSunDir));
          sky += uSunCol * (pow(s, 14.0) * 0.45 + pow(s, 180.0) * uSunPow);
          gl_FragColor = vec4(sky, 1.0);
        }`,
    }),
  )
  envScene.add(dome)
  return { envScene, uniforms }
}

type ComposerEntry = {
  composer: EffectComposer
  renderPass: RenderPass
  bloomPass: UnrealBloomPass
  atmoPass: ShaderPass
  fxaaPass: ShaderPass
  look: ReturnType<typeof createLook>
  w: number
  h: number
  samples: number
}

/**
 * Single shared WebGL2 RTX 4060 world instance shared across all parallel test slots.
 * Loads assets, terrain, ocean, sky, flora, ecology, and island biomes ONCE.
 */
export class SharedWorld {
  readonly gl: T.WebGLRenderer
  readonly canvas: HTMLCanvasElement
  readonly assets: Assets
  readonly scene = new T.Scene()
  readonly sea = new T.Scene()
  readonly sun = new T.DirectionalLight(0xffd696, 2.85)
  readonly rim = new T.DirectionalLight(0x8fd6ef, 0.65)
  readonly ambient = new T.HemisphereLight(0xfff6ef, 0x4b7470, 1.25)
  readonly fire = new T.PointLight(0xff7228, 7.2, 14, 1.55)
  readonly clock = { value: 0 }
  readonly sunDir = { value: new T.Vector4(0.42, 0.35, -0.71, 1) }
  readonly tint = { value: new T.Color(0xc9dccd) }
  readonly wind = { value: 1 }
  readonly terrain: ReturnType<typeof createTerrain>
  readonly channels: ReturnType<typeof watercourses>
  readonly ecology: ReturnType<typeof createEcology>
  readonly birds: ReturnType<typeof createFlock>
  readonly reef: ReturnType<typeof createReef>
  readonly gpuRenderer: string
  readonly gpuVendor: string
  readonly assetsLoadMs: number
  readonly compact: boolean

  private pmrem: T.PMREMGenerator
  private envRig = createEnvScene()
  private envCache = new Map<string, T.WebGLRenderTarget>()
  private composers = new Map<string, ComposerEntry>()
  private biomes = new Map<number, ReturnType<typeof landscape>>()
  private _tmpCol = new T.Color()
  private _ray = new T.Vector3()
  private _noPlants = new Set<number>()
  private _curW = 0
  private _curH = 0
  private _lightOrigin = new T.Vector3(1e9, 0, 1e9)
  private _disposed = false

  private static instance: Promise<SharedWorld> | null = null

  static get(onProgress?: (n: number) => void): Promise<SharedWorld> {
    if (!SharedWorld.instance) {
      SharedWorld.instance = SharedWorld.create(onProgress).catch((err) => {
        SharedWorld.instance = null
        throw err
      })
    }
    return SharedWorld.instance
  }

  private static async create(onProgress?: (n: number) => void): Promise<SharedWorld> {
    const t0 = performance.now()
    const canvas = document.createElement('canvas')
    canvas.width = 1280
    canvas.height = 720
    canvas.style.cssText = 'position:fixed;left:-9999px;top:0;width:1280px;height:720px;pointer-events:none;'
    document.body.appendChild(canvas)

    const gl = new T.WebGLRenderer({
      canvas,
      antialias: false,
      powerPreference: 'high-performance',
      alpha: false,
      preserveDrawingBuffer: true,
    })
    const ctx = gl.getContext()
    const dbg = ctx.getExtension('WEBGL_debug_renderer_info')
    const gpuRenderer = String(dbg ? ctx.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : ctx.getParameter(ctx.RENDERER))
    const gpuVendor = String(dbg ? ctx.getParameter(dbg.UNMASKED_VENDOR_WEBGL) : ctx.getParameter(ctx.VENDOR))
    const compact = isCompactDevice()

    onProgress?.(0.05)
    const assets = await loadAssets((n) => onProgress?.(0.05 + 0.85 * n), compact)
    const assetsLoadMs = Math.round(performance.now() - t0)
    onProgress?.(0.95)
    return new SharedWorld(canvas, gl, assets, gpuRenderer, gpuVendor, assetsLoadMs, compact)
  }

  private constructor(
    canvas: HTMLCanvasElement,
    gl: T.WebGLRenderer,
    assets: Assets,
    gpuRenderer: string,
    gpuVendor: string,
    assetsLoadMs: number,
    compact: boolean,
  ) {
    this.canvas = canvas
    this.gl = gl
    this.assets = assets
    this.gpuRenderer = gpuRenderer
    this.gpuVendor = gpuVendor
    this.assetsLoadMs = assetsLoadMs
    this.compact = compact

    this.gl.outputColorSpace = T.SRGBColorSpace
    this.gl.toneMapping = T.ACESFilmicToneMapping
    this.gl.toneMappingExposure = 1.04
    this.gl.shadowMap.type = T.PCFSoftShadowMap
    this.gl.shadowMap.enabled = true
    this.gl.shadowMap.autoUpdate = true

    this.pmrem = new T.PMREMGenerator(this.gl)
    this.pmrem.compileEquirectangularShader()

    this.scene.background = new T.Color(0x98c7cd)
    this.scene.fog = new T.FogExp2(0xbdd7d6, 0.0028)
    this.scene.add(this.ambient, this.sun, this.sun.target, this.rim, this.sea, this.fire)

    this.sun.castShadow = true
    this.sun.shadow.bias = -0.00022
    this.sun.shadow.normalBias = 0.052
    this.sun.shadow.radius = 2.2
    this.sun.shadow.mapSize.setScalar(compact ? 1024 : 1024)
    Object.assign(this.sun.shadow.camera, { left: -34, right: 34, bottom: -34, top: 34, near: 1, far: 260 })
    this.sun.shadow.camera.updateProjectionMatrix()

    this.terrain = createTerrain(this.sea, assets.textures, this.clock, this.sunDir, this.tint, this.wind, compact)
    this.channels = watercourses(this.sea, assets, this.clock, compact)
    this.ecology = createEcology(this.sea, compact)
    this.birds = createFlock(this.sea, compact)
    this.reef = createReef(this.sea, compact)
  }

  private getComposer(w: number, h: number, quality: LabQuality): ComposerEntry | null {
    if (this.compact || quality === 'Performance') return null
    const samples = quality === 'Cinematic' ? 2 : 0
    const key = `${w}x${h}_${samples}`
    const existing = this.composers.get(key)
    if (existing) return existing

    const rt = new T.WebGLRenderTarget(w, h, { type: T.HalfFloatType, samples, depthTexture: new T.DepthTexture(w, h) })
    const composer = new EffectComposer(this.gl, rt)
    const renderPass = new RenderPass(this.scene, new T.PerspectiveCamera(55, w / h, 0.046, 1300))
    composer.addPass(renderPass)
    const look = createLook(renderPass.camera as T.PerspectiveCamera)
    composer.addPass(look.grab)
    composer.addPass(new ShaderPass(SanitizeShader))
    const bloomPass = new UnrealBloomPass(
      new T.Vector2(Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5))),
      quality === 'Cinematic' ? 0.28 : 0.20,
      quality === 'Cinematic' ? 0.56 : 0.45,
      0.95,
    )
    composer.addPass(bloomPass)
    const atmoPass = new ShaderPass(AtmosphereShader)
    composer.addPass(atmoPass)
    look.wave(atmoPass.uniforms as never)
    composer.addPass(new OutputPass())
    composer.addPass(look.paint)
    const fxaaPass = new ShaderPass(FXAAShader)
    fxaaPass.enabled = samples === 0
    fxaaPass.uniforms.resolution.value.set(1 / Math.max(1, w), 1 / Math.max(1, h))
    composer.addPass(fxaaPass)
    composer.setPixelRatio(1)
    composer.setSize(w, h)
    bloomPass.setSize(Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5)))

    const entry: ComposerEntry = { composer, renderPass, bloomPass, atmoPass, fxaaPass, look, w, h, samples }
    this.composers.set(key, entry)
    return entry
  }

  private getIBL(light: number, early: boolean, storm: boolean, inside: boolean, water: boolean): T.Texture {
    const bucket = `${Math.round(light * 5)}_${early ? 1 : 0}_${storm ? 1 : 0}_${inside ? 1 : 0}_${water ? 1 : 0}_${Math.round(this.sunDir.value.x * 3)}`
    const cached = this.envCache.get(bucket)
    if (cached) return cached.texture

    const u = this.envRig.uniforms
    if (inside) {
      u.uTop.value.setHex(0x1f5a5c)
      u.uHorizon.value.setHex(0x2e706e)
      u.uGround.value.setHex(0x3a2d22)
      u.uSunCol.value.setHex(0x7af4e4)
      u.uSunPow.value = 1.6
    } else if (water) {
      u.uTop.value.setHex(0x4bc8c4)
      u.uHorizon.value.setHex(0x186370)
      u.uGround.value.setHex(0x0c343d)
      u.uSunCol.value.setHex(0x98f2ff)
      u.uSunPow.value = 2.2
    } else if (storm) {
      u.uTop.value.setHex(0x3a4954)
      u.uHorizon.value.setHex(0x6e7f89)
      u.uGround.value.setHex(0x22383c)
      u.uSunCol.value.setHex(0xc8d8e4)
      u.uSunPow.value = 0.9
    } else {
      const dim = 1 - light
      u.uTop.value.setHex(early ? 0x3b5f9e : 0x266dc2).lerp(this._tmpCol.setHex(0x09162b), dim)
      u.uHorizon.value.setHex(early ? 0xf5be88 : 0xd3eaf4).lerp(this._tmpCol.setHex(0x1b324a), dim)
      u.uGround.value.setHex(early ? 0x3a5c54 : 0x2c6e6e).lerp(this._tmpCol.setHex(0x0c1e26), dim)
      u.uSunCol.value.setHex(early ? 0xffb366 : 0xffe8c4).lerp(this._tmpCol.setHex(0x7eb6ff), dim)
      u.uSunPow.value = mix(1.4, early ? 6.0 : 4.8, light)
    }
    u.uSunDir.value.set(this.sunDir.value.x, Math.max(0.15, this.sunDir.value.y), this.sunDir.value.z).normalize()
    const rt = this.pmrem.fromScene(this.envRig.envScene, 0.035)
    this.envCache.set(bucket, rt)
    return rt.texture
  }

  ensureBiomes(sim: Simulation, eye: T.PerspectiveCamera, quality: LabQuality) {
    if (sim.below) {
      sim.barriers = []
      return
    }
    const j = sim.j
    const nearest = nearSite(j)
    for (const island of islands) {
      const d = dist(island, j) - Math.max(island.rx, island.rz)
      if (!this.biomes.has(island.id) && d < (island.id < 8 ? 76 : 38)) {
        const land = landscape(
          this.sea,
          island,
          this.assets,
          this.clock,
          this.compact,
          this.wind,
          undefined,
          { list: [], mask: [] },
          !sim.field ? wildSites(island.id) : undefined,
        )
        this.biomes.set(island.id, land)
      }
    }
    const land = this.biomes.get(nearest.id)
    sim.barriers = land?.barriers ?? []
    sim.islandId = nearest.id
    sim.world.plants = land?.plants ?? this._noPlants
    if (sim.world.events.length) {
      // Keep shared island state deterministic across slots (drain events locally)
      sim.world.events.length = 0
    }
    this.terrain.update(j, sim.night, eye)
    this.channels(sim)
    this.ecology(sim)
    this.birds.update(sim)
    this.reef(sim)
    const qMult = quality === 'Cinematic' ? 1.38 : quality === 'Performance' ? 0.78 : 1
    this.biomes.forEach((b, id) => {
      const a = islands[id]
      b.update(eye, j, dist(j, a) - Math.max(a.rx, a.rz), qMult)
    })
  }

  renderSlot(
    sim: Simulation,
    eye: T.PerspectiveCamera,
    slotGroup: T.Group,
    w: number,
    h: number,
    quality: LabQuality,
    underwaterBlend: number,
    impactBlend: number,
    keels: T.Vector4[],
    wake: { trail: T.Vector4[]; ripples: T.Vector4[] },
  ): number {
    const t0 = performance.now()
    if (this._curW !== w || this._curH !== h) {
      this._curW = w
      this._curH = h
      this.gl.setPixelRatio(1)
      this.gl.setSize(w, h, false)
    }

    const hour = sim.j.hour
    const inside = sim.below
    const water = !inside && sim.diving && eye.position.y < sim.surface({ x: eye.position.x, z: eye.position.z }) - 0.051
    const light = daylight(hour)
    const storm = sim.storm
    const dim = 1 - light
    const early = hour < 10 || hour > 16.54
    const sunHeight = clamp(Math.sin(((hour - 6.2) * Math.PI) / 13.87), 0.21, 1)
    const azimuth = hour > 12 ? -1 : 1
    const dir = this.sunDir.value.set(azimuth * 0.62, sunHeight * 0.67 + 0.008, -0.96, light)

    this.clock.value = sim.time
    this.wind.value = sim.swell
    this.tint.value.setHex(early ? 0xfbe0c0 : 0xc0dce9)
    if (storm) this.tint.value.setHex(0x7a8d98)

    const haze = this.scene.fog as T.FogExp2
    haze.color.copy(this.tint.value).lerp(this._tmpCol.setHex(0x21394e), dim)
    haze.density = inside ? 0.018 : water ? 0.058 : sim.weather === 'Mist' ? 0.0076 : storm ? 0.0052 : sim.night ? 0.0042 : 0.00265
    if (inside) haze.color.setHex(0x143136)
    else if (water) haze.density = deepFog(haze.color, eye.position, sim.deep.near, sim.deep.boss?.silt, light)
    const back = this.scene.background as T.Color
    if (water) back.copy(haze.color)
    else back.setHex(inside ? 0x15272a : 0x98c7cd)
    this.terrain.sky.visible = !water && !inside
    this.sea.visible = !inside
    this.terrain.keels.forEach((k, i) => k.copy(keels[i]))
    this.terrain.wake.trail.forEach((v, i) => v.copy(wake.trail[i]))
    this.terrain.wake.ripples.forEach((v, i) => v.copy(wake.ripples[i]))

    this.ambient.color.setHex(inside ? 0x93e1e0 : water ? 0xa4ecea : early ? 0xffe6cc : 0xdcecff).lerp(this._tmpCol.setHex(0x649be6), dim * 0.76)
    this.ambient.intensity = inside ? 1.02 : water ? 1.1 + 1.7 * light : 0.27 * light + 1.2
    this.ambient.groundColor.setHex(inside ? 0x8f6b4e : 0x4f7872)

    this.sun.color.setHex(inside ? 0x94fdea : water ? 0xd2f6ff : early ? 0xffc678 : 0xffeed2).lerp(this._tmpCol.setHex(0x82baff), dim)
    this.sun.intensity = inside ? 1.18 : storm ? 1.08 : (early ? 3 : 2.7) * light + 1
    this.sun.shadow.intensity = inside || water ? 0 : 1 // never castShadow: that rebuilds every lit material
    this.gl.shadowMap.enabled = quality !== 'Performance'

    const wantShadowSize = quality === 'Cinematic' ? 2048 : 1024
    if (this.sun.shadow.mapSize.x !== wantShadowSize) {
      this.sun.shadow.mapSize.setScalar(wantShadowSize)
      this.sun.shadow.map?.dispose()
      this.sun.shadow.map = null
    }

    this.rim.position.set(sim.j.x - dir.x * 55, sim.y + 22, sim.j.z - dir.z * 55)
    this.rim.color.setHex(inside ? 0x38b6b0 : early ? 0x7ecae8 : 0x92dff5).lerp(this._tmpCol.setHex(0x3b6ea5), dim)
    this.rim.intensity = inside ? 0.45 : storm ? 0.25 : 0.62 * light + 0.18

    if (this._lightOrigin.distanceToSquared(this.sun.target.position) > 4 || this.gl.shadowMap.needsUpdate) {
      const snap = (68 / this.sun.shadow.mapSize.x) * 2
      const tx = Math.round(sim.j.x / snap) * snap
      const tz = Math.round(sim.j.z / snap) * snap
      this.sun.target.position.set(tx, sim.y, tz)
      this.sun.position.set(tx + dir.x * 96, sim.y + Math.max(0.54, dir.y) * 105, tz + dir.z * 98)
      this._lightOrigin.set(sim.j.x, sim.y, sim.j.z)
      this.gl.shadowMap.needsUpdate = true
    }

    this.gl.toneMappingExposure = inside ? 1.18 : early ? 1.08 : 1.02 + dim * 0.5
    this.scene.environment = this.getIBL(light, early, storm, inside, water)

    const id = sim.location
    const p = id < 8 ? campfire(id) : sim.j
    this.fire.intensity = 0
    if (!inside && id < 8 && dist(p, sim.j) < 42) {
      this.fire.position.set(p.x, ground(p) + 1.08, p.z)
      this.fire.intensity = (6.2 + dim * 8.5) * (1 + 0.16 * Math.cos(sim.time * 17.3) + 0.09 * Math.sin(sim.time * 29.1))
    }

    // Toggle only this slot's dynamic group visible while rendering
    slotGroup.visible = true
    try {
      const comp = this.getComposer(w, h, quality)
      this.terrain.reflect(this.gl, this.scene, eye, !!comp && this.terrain.sky.visible)
      if (comp) {
        comp.renderPass.camera = eye
        const u = comp.atmoPass.uniforms
        const look = lookOf(sim.settings, campaign[sim.j.mission]?.act)
        comp.look.set(look, 1, underwaterBlend, sim.settings.motion && sim.combat.impact > 0.084, eye)
        comp.look.around({ x: sim.j.x, y: sim.y, z: sim.j.z, swimming: sim.swimming }, sim.combat.mobs, (p) => sim.floor(p))
        comp.fxaaPass.enabled = comp.samples === 0 || look !== 'Natural'
        u.uTime.value = sim.time
        u.uUnderwater.value = underwaterBlend
        u.uImpact.value = sim.settings.motion ? impactBlend : 0
        u.uVignette.value = inside ? 0.34 : sim.inBattle ? 0.28 : 0.20
        const sunWorld = this._ray
          .set(eye.position.x + dir.x * 500, eye.position.y + dir.y * 500, eye.position.z + dir.z * 500)
          .project(eye)
        const inFront = sunWorld.z < 1 && sunWorld.z > -1
        u.uSunScreen.value.set((sunWorld.x + 1) * 0.5, (sunWorld.y + 1) * 0.5)
        u.uSunStrength.value = (inFront && !inside && !water && !storm ? clamp(1 - Math.hypot(sunWorld.x, sunWorld.y) * 0.55, 0, 1) : 0) * light * (early ? 1.15 : 0.65)
        u.uSunColor.value.setHex(early ? 0xffc278 : 0xffe8c6)
        comp.composer.render()
      } else {
        this.gl.render(this.scene, eye)
      }
    } finally {
      slotGroup.visible = false
    }
    return performance.now() - t0
  }

  glInfo() {
    const info = this.gl.info
    return {
      gpu: this.gpuRenderer,
      vendor: this.gpuVendor,
      compact: this.compact,
      assetsLoadMs: this.assetsLoadMs,
      calls: info.render.calls,
      triangles: info.render.triangles,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      programs: info.programs?.length ?? 0,
      biomesLoaded: this.biomes.size,
      iblCached: this.envCache.size,
      composersCached: this.composers.size,
    }
  }

  dispose() {
    if (this._disposed) return
    this._disposed = true
    this.composers.forEach((c) => (c.composer.dispose(), c.look.dispose()))
    this.composers.clear()
    this.envCache.forEach((rt) => rt.dispose())
    this.envCache.clear()
    this.pmrem.dispose()
    this.biomes.forEach((b) => b.dispose())
    this.biomes.clear()
    this.gl.dispose()
    this.canvas.remove()
    SharedWorld.instance = null
  }
}
