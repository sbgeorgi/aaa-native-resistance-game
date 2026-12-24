import * as T from 'three'
import { beat, drawGate, settle } from './draw-gate'
import { isCompactDevice, softwareGPU } from './compact'
import { loadGrids } from './grid-load'
import { walkShown } from './scene-walk'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js'
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js'
import { loadAssets, type Assets } from './assets'
import { Simulation, type Barrier, type Overlay, type Panel } from './simulation'
import { idlePlates, plate, plateY, type Plate } from './packs'
import { Input } from './input'
import { sound } from './sound'
import { createCast } from './actors'
import { CritterActor } from './critters'
import { creatureGate, modelsOf, SPECIES } from './bestiary'
import { CreatureActor, requestCreature } from './creatures'
import { makeFX } from './particles'
import { createLootBeams } from './loot-beam'
import { PropView } from './prop-view'
import { DeepView } from './deep-view'
import { deepFog } from './deep-look'
import { SpellView } from './spell-view'
import { WaterView } from './water/view'
import { maskKey } from './scars'
import { landscape } from './village'
import { weatheredStone } from './materials'
import { wildSites } from './wilds'
import { RiftView } from './rift-view'
import { buildChamber, type Chamber } from './temple'
import { MistPass } from './depths/mist'
import { flameClock } from './flame'
import { AirPass, CrispShader, FilmShader } from './air-pass'
import { Governor, STEPS, plan, screenRatio, sizeFor, stepFor, uiZoom } from './governor'
import { UpscalePass, drawnNow, fitted, gpuTimer, uFit, uSmoke, uSprite } from './upscale'
import { softShadows } from './soft-shadow'
import { SKY_GLSL } from './sky-photo'
import { glow, setFeet, setLamps, bindField, type Foot } from './depths/light'
import { omenFx } from './delve/rules'
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js'
import { buildCourt, type Court } from './sanctum'
import { createTerrain } from './terrain'
import { loadLandScans, type LandScans } from './land-scans'
import { watercourses } from './biomes'
import { createEcology } from './ecology'
import { createLook, lookOf, moving } from './look'
import { campaign } from './missions'
import { createFlock } from './flock'
import { cutGrass, touch } from './foliage'
import { createReef } from './reef'
import { target, type Journey } from './journey'
import * as PLACES from './places'
import * as WORLD from './world'
import { angle, clamp, daylight, delta, digSite, dist, ground, islands, mix, nearSite, step, type Point } from './world'
import { approachCuts } from './temple-approach'
import { campfire } from './places'
import type { ScenarioId } from '@/lib/trials'
import { combatRings } from './combat-rings'
import type { CombatTell } from './combat-flow'

// gear, chests, animals and the rest are fetched by whoever needs them, all through three's one loading manager. Hooked at
// import: it calls onStart only when it was idle, and the engine's constructor already asks for files
let fetching = false
T.DefaultLoadingManager.onStart = () => { fetching = true }
T.DefaultLoadingManager.onLoad = () => { fetching = false }

export type ScreenMarker = { x: number; y: number; d: number; visible: boolean }
export type Frame = {
  marker?: ScreenMarker
  labels: (ScreenMarker & Plate & { danger: boolean; health?: number; warning?: boolean; heavy?: boolean; poise?: number; stunned?: boolean; color?: string; tell?: CombatTell; focused?: boolean; boat?: boolean })[]
  fps: number
}
export type Callbacks = {
  open: (panel: Overlay) => void
  progress: (n: number) => void
  frame: (frame: Frame) => void
  lost: () => void
}

// Runs before UnrealBloom: one NaN pixel would blur across the whole bloom chain and black the frame.
// NaN is detected from its bits (fast-math-proof); finite values are clamped to a safe HDR range.
const SanitizeShader = {
  uniforms: { tDiffuse: { value: null } },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    varying vec2 vUv;
    float clean(float x) {
      if ((floatBitsToInt(x) & 0x7fffffff) > 0x7f800000) return 0.0;
      return clamp(x, 0.0, 1024.0);
    }
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      gl_FragColor = vec4(clean(c.r), clean(c.g), clean(c.b), clean(c.a));
    }`,
}

// Cinematic atmospheric pass: subtle screen-space sun-shafts, underwater refraction,
// impact chromatic aberration, warm/cool filmic split-toning, vignette & micro-grain.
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
    uDeep: { value: 0 },
    uNight: { value: 0 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform vec2 uSunScreen;
    uniform float uSunStrength;
    uniform vec3 uSunColor;
    uniform float uUnderwater;
    uniform float uImpact;
    uniform float uTime;
    uniform float uVignette;
    uniform float uDeep;
    uniform float uNight;
    varying vec2 vUv;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
    }

    void main() {
      vec2 uv = vUv;
      // Subtle underwater refractive shimmer
      if (uUnderwater > 0.001) {
        uv.x += sin(uv.y * 22.0 + uTime * 2.4) * 0.0028 * uUnderwater;
        uv.y += cos(uv.x * 19.0 + uTime * 2.0) * 0.0022 * uUnderwater;
      }

      // Dynamic impact / parry radial chromatic aberration
      vec2 centered = uv - 0.5;
      float r2 = dot(centered, centered);
      float ca = (uImpact * 0.0085 + uUnderwater * 0.0022) * (0.35 + r2 * 2.2);
      vec3 col;
      if (ca > 0.0001) {
        col.r = texture2D(tDiffuse, uv + centered * ca).r;
        col.g = texture2D(tDiffuse, uv).g;
        col.b = texture2D(tDiffuse, uv - centered * ca).b;
      } else {
        col = texture2D(tDiffuse, uv).rgb;
      }

      // Subtle crepuscular sun-shafts (8-tap radial scattering toward projected sun)
      if (uSunStrength > 0.005) {
        vec2 delta = (uSunScreen - uv) * 0.065;
        vec2 sUv = uv;
        float rays = 0.0;
        float decay = 1.0;
        for (int i = 0; i < 8; i++) {
          sUv += delta;
          vec2 clamped = clamp(sUv, vec2(0.0), vec2(1.0));
          vec3 sp = texture2D(tDiffuse, clamped).rgb;
          float lum = max(0.0, dot(sp, vec3(0.2126, 0.7152, 0.0722)) - 0.78);
          rays += lum * decay;
          decay *= 0.84;
        }
        float sunProx = 1.0 - smoothstep(0.0, 1.15, length(uv - uSunScreen));
        col += uSunColor * rays * uSunStrength * sunProx * 0.05;
      }

      // Underwater cyan-teal absorption & shimmering top light rays
      if (uUnderwater > 0.001) {
        float shaft = pow(0.5 + 0.5 * sin(uv.x * 14.0 + uTime * 0.9 + sin(uv.x * 5.0 - uTime * 0.5)), 4.0) * uv.y;
        col = mix(col, col * vec3(0.68, 0.96, 1.06) + vec3(0.03, 0.14, 0.16) * shaft, uUnderwater * 0.55);
      }

      // Subtle warm-highlight / cool-shadow filmic split-toning & micro-contrast
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      vec3 shadowTint = vec3(0.96, 0.99, 1.05);
      vec3 hiTint = vec3(1.04, 1.01, 0.96);
      col *= mix(shadowTint, hiTint, smoothstep(0.08, 0.82, luma));
      col = mix(vec3(luma), col, uDeep > 0.5 ? 0.90 : 1.02); // gentle natural saturation lift, richer below ground
      // below ground: a curve on luminance (hue kept) opens the darks so stone and foes read, and lifts the pools
      if (uDeep > 0.5) col *= luma < 0.16 ? min(1.5, pow(max(luma, 1e-4) / 0.16, -0.17)) : min(1.14, pow(luma / 0.16, 0.11));

      // open air after dusk: lift only the darks, toward a moonlit blue
      if (uNight > 0.001 && luma < 0.2) col *= mix(vec3(1.0), vec3(0.94, 1.0, 1.12) * min(1.5, pow(max(luma, 1e-4) / 0.2, -0.18)), uNight);

      // Soft optical vignette
      float vig = 1.0 - smoothstep(0.42, 1.08, length(centered) * 1.38) * uVignette;
      col *= vig;

      // Very fine film grain to eliminate 8-bit sky banding
      float g = (hash(uv * vec2(1920.0, 1080.0) + fract(uTime) * 137.0) - 0.5) * 0.009;
      col += g;

      gl_FragColor = vec4(max(vec3(0.0), col), 1.0);
    }`,
}

// Build a lightweight HDR procedural sky dome for PMREMGenerator IBL reflections
function createEnvScene() {
  const envScene = new T.Scene()
  const uniforms = {
    uTop: { value: new T.Color(0x2d74c4) },
    uHorizon: { value: new T.Color(0xdbeaf2) },
    uGround: { value: new T.Color(0x2a6668) },
    uSunDir: { value: new T.Vector3(0.4, 0.5, -0.7).normalize() },
    uSunCol: { value: new T.Color(0xffe0b0) },
    uSunPow: { value: 4.5 },
    // the photographed sky as the light probe (0.30); 0 below ground and under water, which keep the plain gradient
    uPhoto: { value: 0 }, uSunset: { value: 0 }, uStorm: { value: 0 }, uDay: { value: 1 }, uClock: { value: 0 },
    skyDay: { value: null as T.Texture | null }, skyGold: { value: null as T.Texture | null }, skyStorm: { value: null as T.Texture | null },
  }
  const dome = new T.Mesh(
    new T.SphereGeometry(20, 24, 16),
    new T.ShaderMaterial({
      side: T.BackSide,
      uniforms,
      vertexShader: `varying vec3 vD; void main(){ vD = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        ${SKY_GLSL}
        uniform vec3 uTop, uHorizon, uGround, uSunDir, uSunCol;
        uniform float uSunPow, uPhoto, uSunset, uStorm, uDay, uClock;
        varying vec3 vD;
        void main() {
          vec3 d = normalize(vD);
          vec3 sky = d.y >= 0.0
            ? mix(uHorizon, uTop, pow(d.y, 0.55))
            : mix(uHorizon * 0.65, uGround, pow(-d.y, 0.45));
          if (uPhoto > 0.5) {
            vec3 photo = skyPhoto(vec3(d.x, max(0.0, d.y), d.z), uSunDir, uSunset, uStorm, uClock) * mix(0.03, 1.0, uDay) + vec3(0.010, 0.022, 0.046) * (1.0 - uDay);
            // below the horizon: ground lit by that sky
            sky = mix(photo, uGround * dot(photo, vec3(0.333)) * 2.6, smoothstep(0.02, -0.16, d.y));
          }
          float s = max(0.0, dot(d, uSunDir));
          sky += uSunCol * (pow(s, 14.0) * 0.45 + pow(s, 180.0) * uSunPow);
          gl_FragColor = vec4(sky, 1.0);
        }`,
    }),
  )
  envScene.add(dome)
  return { envScene, uniforms }
}

const noPlants = new Set<number>()
export class Engine {
  private canvas: HTMLCanvasElement
  private gl: T.WebGLRenderer
  private composer: EffectComposer | null = null
  private bloomPass: UnrealBloomPass | null = null
  private fxaaPass: ShaderPass | null = null
  private composerSamples = -1
  private composerFor = ''
  private atmoPass: ShaderPass | null = null
  private pmrem: T.PMREMGenerator
  private envRig = createEnvScene()
  private envRT: T.WebGLRenderTarget | null = null
  private lastEnvKey = ''
  private scene = new T.Scene()
  private rings = combatRings(this.scene)
  private sea = new T.Scene()
  private eye = new T.PerspectiveCamera(55, 1, 0.046, 1300)
  private sun = new T.DirectionalLight(0xffd696, 2.85)
  private rim = new T.DirectionalLight(0x8fd6ef, 0.65)
  private ambient = new T.HemisphereLight(0xfff6ef, 0x4b7470, 1.25)
  private fire = new T.PointLight(0xff7228, 7.2, 14, 1.55)
  private clock = { value: 0 }
  private sunDir = { value: new T.Vector4(0.42, 0.35, -0.71, 1) }
  private tint = { value: new T.Color(0xc9dccd) }
  private wind = { value: 1 }
  private channels: ReturnType<typeof watercourses>
  private ecology: ReturnType<typeof createEcology>
  private reef: ReturnType<typeof createReef>
  private birds: ReturnType<typeof createFlock>
  private terrain: ReturnType<typeof createTerrain>
  private cast: ReturnType<typeof createCast>
  private cave: Chamber | null = null
  private vaultLit = false
  private shadowAt = 0 // last shadow pass below ground on a phone
  private leftAt = 0 // last frame spent below ground
  private mist: MistPass | null = null
  private air: AirPass | null = null // above ground (0.30): occlusion, contact shadow and the air's own colour
  private film: ShaderPass | null = null
  private crisp: ShaderPass | null = null
  private frames = 0
  private mistFloor = 0
  private sanitize: ShaderPass | null = null
  private vaultEnv: T.WebGLRenderTarget | null = null
  private courtFx: Court | null = null
  private effects: ReturnType<typeof makeFX>
  private beams!: ReturnType<typeof createLootBeams>
  private props!: PropView
  private deep!: DeepView
  private spells!: SpellView
  private water!: WaterView
  private rifts!: RiftView
  private biomes = new Map<number, ReturnType<typeof landscape>>()
  private data: Assets
  private callback: Callbacks
  private low: boolean
  private governor = new Governor()
  private timer: ReturnType<typeof gpuTimer> | null = null
  private up: UpscalePass | null = null
  private planned = '' // screen size, quality and setting the governor is set up for
  private fixed: number | null = null // the player's own scale; null = the governor picks
  private applied = 0 // step the canvas has, without a composer
  private outH = 0
  private dpr = 1
  private resolution: string | undefined
  private lastFrame = 0
  private w = 0
  private h = 0
  private quality = ''
  private anchor = new T.Vector3()
  private lookAhead = new T.Vector3()
  // the sea-fight view: how far it has come round, how much of a fight there is, and to which side
  private seaYaw = 0
  private seaK = 0
  private seaSide = 1
  private boom = 4.05 // the camera's distance and its shoulder, eased, so a fight's start does not jump the picture
  private reach = 1 // below ground: the share of that distance the stone leaves, how narrow it is
  private tight = 0
  private side = 0.34
  private duel?: Point & { size: number; t: number } // the warden last framed: held 3 s past its death, not dropped into the body
  private hoard?: Point & { t: number } // a chest being opened: the shot stays up and aside while the loot comes out
  private climb = 0 // above ground: pitch added to look over what stands behind her
  private camRoll = 0
  private camTrauma = 0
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
  private underwaterBlend = 0
  private impactBlend = 0
  private look: ReturnType<typeof createLook> | null = null
  private _cw = 0
  private _ch = 0
  private _ro: ResizeObserver | null = null
  private _tmpCol = new T.Color()
  private _tmpV1 = new T.Vector3()
  private _tmpV2 = new T.Vector3()
  private _tmpQ = new T.Quaternion()
  private _wakeBoats: { x: number; z: number }[] = []
  private _autoPause = true
  private _lastFrameMs = 0
  readonly sim: Simulation

  static async make(
    canvas: HTMLCanvasElement,
    j: Journey,
    fn: Callbacks,
    signal: AbortSignal,
    scenario?: ScenarioId,
    opts?: { autoPause?: boolean; preserveDrawingBuffer?: boolean },
  ) {
    const slow = softwareGPU(), compact = isCompactDevice()
    const gfx = new URLSearchParams(location.search).get('gfx')
    const gl = new T.WebGLRenderer({
      canvas,
      // Desktop uses the composer (FXAA or MSAA 2x), so canvas MSAA would be wasted there.
      antialias: compact && !slow && j.settings.quality !== 'Performance',
      powerPreference: 'high-performance',
      alpha: false,
      preserveDrawingBuffer: opts?.preserveDrawingBuffer ?? false,
    })
    fn.progress(0.04)
    const grids = loadGrids() // terrain heights, worked out beside the asset loading
    let engine: Engine | undefined
    try {
      // the scanned ground loads beside the rest; without it (or on phones) the older ground material stands in
      const land = compact || j.settings.quality === 'Performance' ? undefined : loadLandScans(gl, j.settings.quality === 'Cinematic').catch((e) => { console.warn('ground scans', e); return undefined })
      const a = await loadAssets(
        (n) => {
          if (!signal.aborted) fn.progress(0.055 + 0.62 * n)
        },
        compact,
      )
      const scans = await land
      await grids
      if (signal.aborted) {
        gl.dispose()
        return
      }
      await beat()
      engine = new Engine(gl, canvas, a, j, fn, compact, scenario, opts?.autoPause ?? true, scans)
      if (signal.aborted) {
        engine.dispose()
        return
      }
      await engine.ready(signal)
      const lost = gl.getContext().isContextLost() // a phone can drop the context in the heavy last part of loading
      if (lost || signal.aborted) {
        engine.dispose()
        if (lost && !signal.aborted) fn.lost()
        return
      }
      fn.progress(1)
      if (gfx) Object.assign(window, { __eng: engine, __pl: { ...PLACES, ...WORLD } }) // for the film script of the visual checks: ?gfx=full
      return engine
    } catch (e) {
      if (engine) engine.dispose()
      else gl.dispose()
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
    autoPause = true,
    scans?: LandScans,
  ) {
    this._autoPause = autoPause
    this.canvas = canvas
    this.data = a
    this.callback = cb
    this.gl = gl
    this.low = slow
    if (slow) for (const tx of Object.values(a.textures)) tx.anisotropy = 1
    this.gl.outputColorSpace = T.SRGBColorSpace
    this.gl.toneMapping = T.ACESFilmicToneMapping
    this.gl.toneMappingExposure = 1.04
    this.pmrem = new T.PMREMGenerator(this.gl)
    this.pmrem.compileEquirectangularShader()

    this.scene.background = new T.Color(0x98c7cd)
    this.scene.fog = new T.FogExp2(0xbdd7d6, 0.0028)
    this.scene.add(this.ambient, this.sun, this.sun.target, this.rim, this.sea, this.fire)
    this.sun.castShadow = true
    this.sun.shadow.bias = -0.00022
    this.sun.shadow.normalBias = 0.052
    this.sun.shadow.radius = 2.2
    this.sun.shadow.mapSize.setScalar(slow || j.settings.quality === 'Performance' ? 1024 : j.settings.quality === 'Cinematic' ? 4096 : 2048)
    Object.assign(this.sun.shadow.camera, { left: -34, right: 34, bottom: -34, top: 34, near: 1, far: 260 })
    this.sun.shadow.camera.updateProjectionMatrix()
    this.gl.shadowMap.type = T.PCFSoftShadowMap
    if (!slow && j.settings.quality !== 'Performance') softShadows(j.settings.quality === 'Cinematic') // before anything compiles

    const input = new Input(
      canvas,
      () => j.settings,
      (action) => this.pause(action as Panel),
    )
    this.sim = new Simulation(j, input, cb.open, scenario)
    input.enabled = () => this.live && !this.sim.paused
    input.pick = (x, y) => {
      const s = this.sim, box = canvas.getBoundingClientRect(), eye = { x: this.eye.position.x, z: this.eye.position.z }
      let best: (() => void) | null = null, near = 1
      for (const o of s.coffers()) {
        const foot = this.project(o, o.y), lid = this.project(o, o.y + 1)
        if (!foot.visible && !lid.visible) continue
        const tall = (foot.y - lid.y) * box.height, r = Math.max(24 * uiZoom(box.width, box.height), tall * 0.8) // a far chest keeps a finger's width
        const off = Math.hypot(x - box.left - lid.x * box.width, y - box.top - lid.y * box.height - tall * 0.55) / r
        if (off >= near || (s.below && s.blocked(eye, o, false))) continue // outdoors she walks round what is in the way
        near = off
        best = () => s.send(o)
      }
      return best
    }
    this.sim.time = Math.max(0, j.playtimeMs / 1000)
    this.clock.value = this.sim.time
    cb.progress(0.81)
    const probe = this.envRig.uniforms
    probe.skyDay.value = a.textures['sky-day']
    probe.skyGold.value = a.textures['sky-gold']
    probe.skyStorm.value = a.textures['sky-storm']
    this.terrain = createTerrain(this.sea, a.textures, this.clock, this.sunDir, this.tint, this.wind, slow, scans, slow || j.settings.quality === 'Performance' ? undefined : { rich: j.settings.quality === 'Cinematic', clearing: this.sim.field?.clearing })
    this.effects = makeFX(this.scene, slow)
    this.beams = createLootBeams(this.scene) // rarity beams over kill drops (sim.groundItems, session only)
    const tx = a.textures, stony = weatheredStone(tx.rock, tx['rock-normal'], tx['rock-rough'], tx['cloud-noise'], 0xffffff, 0.5, this.data.compact)
    stony.vertexColors = true
    const boulder = weatheredStone(tx.rock, tx['rock-normal'], tx['rock-rough'], tx['cloud-noise'], 0xffffff, 0.5, this.data.compact)
    this.props = new PropView(this.scene, this.data.compact, boulder, (o) => this.compile(o))
    this.deep = new DeepView(this.scene, this.data.compact || this.sim.settings.quality === 'Performance', stony, tx.sand)
    this.spells = new SpellView(this.scene, this.data.compact)
    this.water = new WaterView(this.scene, this.data.compact, (o) => this.compile(o))
    this.rifts = new RiftView(this.scene, this.data, this.data.compact || this.sim.settings.quality === 'Performance', { tint: this.tint.value, sun: this.sun, ambient: this.ambient, rim: this.rim })
    // water impacts ring the surface (tidecall, cannon splash, a hull going down); the hull's own spray is the trail's job
    this.sim.emit = (e) => {
      this.effects.pulse(e)
      if (!this.sim.below) this.birds.pulse(e) // underground the birds do not update: a shot down there would lift them on surfacing
      this.terrain.wake.onPulse(e, this.sim.time, this.sim.swimming)
    }
    this.sim.cut = (p) => cutGrass(p.x, p.z, this.sim.time)
    this.sim.douse = (p, r) => {
      if (!this.courtFx?.douse(p, r, this.t)) return
      sound.play('water'); this.sim.brief('The bowl hisses out · it relights in a while', 1.8)
    }
    this.channels = watercourses(this.sea, a, this.clock, this.low)
    this.ecology = createEcology(this.sea, this.low, (o) => this.compile(o))
    this.birds = createFlock(this.sea, this.low)
    this.reef = createReef(this.sea, this.low)
    this.deep.dress = this.reef.dress
    if (this.sim.field?.clearing) this.buildTrialCourt(this.sim.field.clearing)
    this.cast = createCast(this.scene, a, slow)
    // 0.18: the three-free simulation asks through creatureGate whether a fight's creature models are loaded; 'ready' only once a
    // hidden instance has compiled its shaders (compileAsync), so the first spawn does not hitch
    const warm = new Map<string, 'loading' | 'ready'>()
    creatureGate.check = (names) => {
      let state: 'ready' | 'loading' = 'ready'
      for (const id of modelsOf(names)) {
        const m = requestCreature(id, a.compact)
        if (m === 'failed') return 'failed'
        if (m === 'loading') state = 'loading'
        else if (warm.get(id) !== 'ready') {
          state = 'loading'
          if (!warm.has(id)) {
            warm.set(id, 'loading')
            const probe = new CreatureActor(m)
            this.compile(probe.root)
              // The probe is never disposed: its material keeps the compiled program referenced (three r180 destroys a program at 0
              // users), so the first spawn and every fight after an idle dispose reuse it instead of recompiling
              .finally(() => warm.set(id, 'ready'))
          }
        }
      }
      return state
    }
    this._cw = this.canvas.clientWidth || innerWidth
    this._ch = this.canvas.clientHeight || innerHeight
    if (typeof ResizeObserver !== 'undefined') {
      this._ro = new ResizeObserver((entries) => {
        const cr = entries[0]?.contentRect
        if (cr) {
          this._cw = Math.round(cr.width)
          this._ch = Math.round(cr.height)
        }
      })
      this._ro.observe(canvas)
    }
    this.t = this.sim.time
    this.gate = drawGate(this.gl, this.scene, () => this.eye)
    this.resize()
    this.updateScene(0)
    // Everything built so far, seen yet or not, and what the sea and the crabs load later: no first sight may wait for shaders
    void this.compile(this.scene)
    void this.compile(new CritterActor('Giant crab').root)
    for (const g of [a.arms, a.kit]) if (g) void this.compile(g)
    // boats and the turtle join the scene when a shore comes into view, in the copies made for whatever moves
    for (const g of [...Object.values(a.refit), a.models.caravel, a.models.canoe, a.models.launch, a.craft.getObjectByName('ReefTurtle')]) if (g) void this.compile(moving(g.clone()))
    this.deep.warm((o) => this.compile(o))
    cb.progress(0.93)

    const opts = { signal: this.cancel.signal }
    if (this._autoPause) {
      window.addEventListener('blur', () => { if (!this.sim.paused) this.pause('pause') }, opts)
      document.addEventListener('visibilitychange', () => {
        sound.focus(document.hidden)
        if (document.hidden && !this.sim.paused) this.pause('pause')
      }, opts)
    }
    window.addEventListener('pagehide', () => this.sim.store(), opts)
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault()
      if (!this.destroyed) {
        this.sim.paused = true
        this.sim.store()
        cb.lost()
      }
    }, opts)
  }

  /** The loading screen keeps moving while the shaders and the late models arrive. Frames are drawn as in play (nothing waits
   *  for a shader) but whole, shadows and mirror included, until nothing new turns up; then the game starts. */
  private async ready(signal: AbortSignal) {
    const programs = this.gl.info.programs as unknown as { isReady(): boolean }[]
    await settle(() => {
      const before = programs.length
      this.renderFrame(false, true, true)
      return !this.gate!(false) && !fetching && programs.length === before && programs.every((p) => p.isReady())
    }, () => !signal.aborted && !this.gl.getContext().isContextLost())
    if (signal.aborted || this.gl.getContext().isContextLost()) return
    this.renderFrame(false, true)
    this.display()
    this.live = true
    this.id = requestAnimationFrame(this.tick)
  }

  /** Builds an object's shaders off the frame, for the target frames draw into: for the canvas three makes a different variant, of no use here */
  private compile(o: T.Object3D) {
    const was = this.gl.getRenderTarget()
    this.gl.setRenderTarget(this.composer?.readBuffer ?? null)
    const done = this.gl.compileAsync(o, this.eye, this.scene).then(() => {}, () => {})
    this.gl.setRenderTarget(was)
    return done
  }

  private setupComposer(w: number, h: number, pr: number, usePost: boolean) {
    if (!usePost) {
      this.composer?.dispose()
      this.composer = null
      this.look?.dispose()
      this.look = null
      this.bloomPass = null
      this.mist?.dispose()
      this.mist = null
      this.air?.dispose()
      this.up?.dispose()
      this.up = null
      this.air = this.film = this.crisp = null
      this.sanitize = null
      this.atmoPass = null
      this.fxaaPass = null
      return
    }
    // Balanced: no MSAA, FXAA after tone mapping (cheaper than a 2x HalfFloat MSAA target). Cinematic keeps MSAA 2x.
    const samples = this.quality === 'Cinematic' && w * h <= 4.2e6 ? 2 : 0 // above that MSAA costs more than a frame has
    if (this.composer && (this.composerSamples !== samples || this.composerFor !== this.quality)) { // the air and mist passes are built for one quality
      this.composer.dispose()
      this.composer = null
    }
    if (!this.composer) {
      this.composerSamples = samples
      this.composerFor = this.quality
      const rt = new T.WebGLRenderTarget(Math.max(1, Math.floor(w * pr)), Math.max(1, Math.floor(h * pr)), {
        type: T.HalfFloatType,
        samples,
        depthTexture: new T.DepthTexture(Math.max(1, Math.floor(w * pr)), Math.max(1, Math.floor(h * pr))),
      })
      this.composer = new EffectComposer(this.gl, rt)
      this.composer.addPass(new RenderPass(this.scene, this.eye))
      this.look?.dispose()
      this.look = createLook(this.eye)
      this.composer.addPass(this.look.grab) // first: it reads the scene's own depth, which the air pass swaps away
      this.air?.dispose()
      this.air = new AirPass(this.eye, this.sun, this.quality === 'Cinematic')
      this.composer.addPass(this.air)
      this.mist?.dispose()
      this.mist = new MistPass(this.eye, this.quality === 'Cinematic')
      this.mist.enabled = false
      this.composer.addPass(this.mist)
      this.sanitize = new ShaderPass(SanitizeShader)
      this.composer.addPass(this.sanitize)
      this.bloomPass = new UnrealBloomPass(
        new T.Vector2(Math.max(1, Math.floor(w * 0.5)), Math.max(1, Math.floor(h * 0.5))),
        0.24,
        0.52,
        0.96,
      )
      this.composer.addPass(this.bloomPass)
      this.atmoPass = new ShaderPass(AtmosphereShader)
      this.composer.addPass(this.atmoPass)
      this.look.wave(this.atmoPass.uniforms as never)
      this.film = new ShaderPass(FilmShader)
      this.composer.addPass(this.film)
      this.composer.addPass(this.look.paint)
      this.fxaaPass = new ShaderPass(FXAAShader)
      this.fxaaPass.enabled = samples === 0
      this.composer.addPass(this.fxaaPass)
      this.crisp = new ShaderPass(CrispShader)
      this.up?.dispose()
      this.up = new UpscalePass(this.crisp)
      this.composer.addPass(this.up)
      // the bright pass halves a large picture many times over: several taps, or small lights sparkle
      const high = this.bloomPass.materialHighPassFilter
      high.uniforms.uTaps = { value: 1 }
      high.uniforms.uCell = { value: new T.Vector2() }
      high.fragmentShader = 'uniform int uTaps; uniform vec2 uCell;\n' + high.fragmentShader.replace('vec4 texel = texture2D( tDiffuse, vUv );', `vec4 texel = vec4(0.0);
        for (int i = 0; i < uTaps; i++) for (int k = 0; k < uTaps; k++) texel += texture2D(tDiffuse, vUv + ((vec2(i, k) + 0.5) / float(uTaps) - 0.5) * uCell);
        texel /= float(uTaps * uTaps);`)
      const air = this.air as unknown as { a: T.ShaderMaterial; b: T.ShaderMaterial }, shaded = [this.look.grab, this.look.paint, this.sanitize, this.atmoPass, this.film, this.fxaaPass, this.crisp] as unknown as { material: T.ShaderMaterial }[]
      for (const m of [...shaded.map((p) => p.material), air.a, air.b, (this.mist as unknown as { material: T.ShaderMaterial }).material, high]) fitted(m)
    }
    this.composer.setPixelRatio(pr)
    this.composer.setSize(w, h)
    // bloom is a fixed 540 lines, so its spread is the same share of the picture at every size (1080p: as before)
    if (this.bloomPass) {
      const bw = Math.max(2, Math.round((960 * w) / h / (16 / 9))), bh = 540
      this.bloomPass.setSize(bw, bh)
      this.bloomPass.materialHighPassFilter.uniforms.uCell.value.set(2 / bw, 2 / bh)
      this.islandBloom()
      this.bloomPass.threshold = 0.95
    }
    this.crisp!.uniforms.amount.value = this.quality === 'Cinematic' ? 0.25 : 0.34
  }

  /** A size step: only the viewport of the fixed targets moves. Nothing is made anew. */
  private setDrawn() {
    const c = this.composer!, sw = c.renderTarget1.width, sh = c.renderTarget1.height
    const [w, h] = sizeFor(this.fixed ?? STEPS[this.governor.at], sw, sh)
    uFit.value.set(w / sw, h / sh, (w - 0.5) / sw, (h - 0.5) / sh)
    for (const rt of [c.renderTarget1, c.renderTarget2]) {
      rt.viewport.set(0, 0, w, h)
      rt.scissor.set(0, 0, w, h)
      rt.scissorTest = true
    }
    this.look!.paint.setSize!(w, h)
    this.fxaaPass!.uniforms.resolution.value.set(1 / w, 1 / h)
    this.crisp!.uniforms.texel.value.set(1 / w, 1 / h)
    this.bloomPass!.materialHighPassFilter.uniforms.uTaps.value = h <= 1080 ? 1 : Math.ceil(h / 540)
    this.sizes(w, h, sh)
  }

  private sizes(w: number, h: number, canvasHigh: number) {
    this.outH = h
    uSprite.value = h / canvasHigh
    uSmoke.value = h / 1080
    drawnNow.text = `${w} x ${h}`
  }

  private stored(): Record<string, number> {
    try { return JSON.parse(localStorage.getItem('tideborn:res') || '{}') || {} } catch { return {} }
  }

  /** The governor moved: apply the step and remember it for this screen. */
  private step() {
    if (this.composer) this.setDrawn()
    else if (Math.abs(this.governor.at - this.applied) >= 2) this.dpr = 0 // the next frame resizes before it draws: a resize now would show this one black
    try { localStorage.setItem('tideborn:res', JSON.stringify({ ...this.stored(), [this.planned]: this.governor.at })) } catch {}
  }

  private gate?: (on: boolean) => number
  private live = false // play has begun: until then the keys are dead behind the loading screen
  /** ticking: one of the game's own frames, where a late shader may wait a frame; a paused picture has no next
   *  one, so it is drawn whole. fresh: redraw the mirror now, not in its turn. settling: a loading picture, where only a late
   *  shader may wait */
  private renderFrame(ticking = false, fresh = false, settling = false) {
    const t0 = performance.now()
    const s = this.sim, look = lookOf(s.settings, campaign[s.j.mission]?.act)
    this.look?.set(look, this.low ? Math.max(1, this.gl.getPixelRatio()) : clamp(this.outH / 1080, 0.6, 2.2), this.underwaterBlend, s.settings.motion && s.combat.impact > 0.084, undefined, s.settings.look === 'Story')
    this.look?.around({ x: s.j.x, y: s.y, z: s.j.z, swimming: s.swimming }, s.combat.mobs, (p) => s.floor(p))
    if (this.fxaaPass) this.fxaaPass.enabled = this.composerSamples === 0 || look !== 'Natural'
    this.gate?.(ticking || settling)
    if (!this.low) (this.timer ??= gpuTimer(this.gl.getContext() as WebGL2RenderingContext)).begin()
    const info = this.gl.info
    info.autoReset = false; info.reset() // the draw count is the whole frame's, not the last pass's
    // one walk of the scene's matrices serves the mirror, the shadows and the picture
    walkShown(this.scene)
    this.scene.matrixWorldAutoUpdate = false
    const shadows = this.gl.shadowMap, own = shadows.autoUpdate, ours = ticking && own
    if (ours) shadows.autoUpdate = shadows.needsUpdate = false // the mirror pass would draw them a second time
    this.terrain.reflect(this.gl, this.scene, this.eye, !!this.composer && this.terrain.sky.visible, fresh)
    if (ours) shadows.needsUpdate = true // every frame: with an old map the running hero falls into her own shadow
    if (this.composer) {
      this.film!.uniforms.exposure.value = this.gl.toneMappingExposure
      this.crisp!.uniforms.time.value = this.t
      this.composer.render()
    } else this.gl.render(this.scene, this.eye)
    this.timer?.end()
    this.scene.matrixWorldAutoUpdate = true
    shadows.autoUpdate = own
    info.autoReset = true
    this._lastFrameMs = performance.now() - t0
  }

  stats() {
    const info = this.gl.info
    return {
      calls: info.render.calls,
      triangles: info.render.triangles,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
      programs: info.programs?.length ?? 0,
      fps: this.fps,
      frameMs: +this._lastFrameMs.toFixed(2),
    }
  }

  private updateIBL(light: number, early: boolean, storm: boolean, inside: boolean, water: boolean) {
    const bucket = `${Math.round(light * 5)}_${early ? 1 : 0}_${storm ? 1 : 0}_${inside ? 1 : 0}_${water ? 1 : 0}_${Math.round(this.sunDir.value.x * 3)}`
    if (bucket === this.lastEnvKey) return
    this.lastEnvKey = bucket
    const u = this.envRig.uniforms
    u.uPhoto.value = inside || water ? 0 : 1
    u.uSunset.value = clamp(1 - this.sunDir.value.y * 1.65)
    u.uStorm.value = storm ? clamp((this.wind.value - 1) * 0.42, 0.5, 1) : 0
    u.uDay.value = light
    u.uClock.value = this.clock.value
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
      u.uGround.value.setRGB(0.21, 0.215, 0.15).lerp(this._tmpCol.setHex(0x0c1e26), dim)
      u.uSunCol.value.setHex(early ? 0xffb366 : 0xffe8c4).lerp(this._tmpCol.setHex(0x7eb6ff), dim)
      u.uSunPow.value = mix(1.4, early ? 6.0 : 4.8, light)
    }
    u.uSunDir.value.set(this.sunDir.value.x, Math.max(0.15, this.sunDir.value.y), this.sunDir.value.z).normalize()
    const next = this.pmrem.fromScene(this.envRig.envScene, 0.035)
    this.envRT?.dispose()
    this.envRT = next
    this.scene.environment = next.texture
  }

  pause(panel: Panel) {
    if (this.sim.paused) return
    this.sim.store()
    if (this.sim.paused) return // store() ends a fall in progress and opens the defeat card: nothing goes over it
    this.sim.menu({ type: panel })
  }
  /** Stops the world without opening a menu, for something that lies over the game (the turn-your-phone cue) */
  hold() {
    this.sim.store()
    this.sim.input.reset()
    this.sim.paused = true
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
    this.w = this._cw || this.canvas.clientWidth || innerWidth
    this.h = this._ch || this.canvas.clientHeight || innerHeight
    this.quality = this.sim.settings.quality
    this.sim.packs.light = this.data.compact || this.quality === 'Performance'
    this.eye.aspect = this.w / this.h
    this.eye.updateProjectionMatrix()
    const high = this.quality === 'Cinematic',
      fast = this.quality === 'Performance'
    this.resolution = this.sim.settings.resolution
    this.dpr = devicePixelRatio
    this.gl.shadowMap.enabled = !fast
    this.gl.shadowMap.autoUpdate = !this.low
    this.gl.shadowMap.needsUpdate = true
    if (this.low) { // phones and weak CPUs: as before
      this.gl.setPixelRatio(Math.min(1.15, Math.sqrt((high ? 1460000 : fast ? 235000 : this.idle ? 760000 : 302500) / (this.w * this.h))))
      this.gl.setSize(this.w, this.h, false)
      drawnNow.text = `${this.canvas.width} x ${this.canvas.height}`
      this.setupComposer(this.w, this.h, 1, false)
      return
    }
    const ratio = screenRatio(this.w, this.h, devicePixelRatio), sw = Math.floor(this.w * ratio), sh = Math.floor(this.h * ratio), mp = (sw * sh) / 1e6
    const p = plan(this.quality, this.resolution, mp), key = `${sw}x${sh}:${this.quality}${p.fixed ?? ''}`
    this.fixed = p.fixed
    if (key !== this.planned) {
      this.planned = key
      const kept = this.stored()[key]
      this.governor.configure(p.out, p.soft, p.hard, Number.isInteger(kept) && kept >= 0 ? kept : stepFor(p.start, p.out))
    }
    if (fast) {
      this.applied = this.governor.at
      this.gl.setPixelRatio(ratio * Math.sqrt(p.out / mp) * (this.fixed ?? STEPS[this.applied]))
      this.gl.setSize(this.w, this.h, false)
      this.sizes(this.canvas.width, this.canvas.height, this.canvas.height)
      this.setupComposer(this.w, this.h, 1, false)
      return
    }
    this.gl.setPixelRatio(ratio)
    this.gl.setSize(this.w, this.h, false)
    this.setupComposer(this.canvas.width, this.canvas.height, 1, true)
    this.setDrawn()
  }

  private buildTrialCourt(center: Point) {
    // Sanctum Gold (0.13): Blender-forged braziers and steles on a paved flagstone court with a bronze sun-wheel inlay
    const fast = this.low || this.sim.settings.quality === 'Performance'
    this.courtFx = buildCourt(this.sea, center, this.data.textures as unknown as Record<string, T.Texture>, this.data.court, fast)
  }

  private islandBloom() {
    if (!this.bloomPass) return
    this.bloomPass.strength = this.quality === 'Cinematic' ? 0.28 : 0.20
    this.bloomPass.radius = this.quality === 'Cinematic' ? 0.56 : 0.45
  }

  /** Below ground the temple's own theme replaces the sky's light, under the settings themes.ts was tuned with. */
  private vaultLight() {
    const s = this.sim,
      cave = s.below && this.cave?.ready ? this.cave : null,
      mist = this.mist,
      bare = !this.composer // Performance and software GL: no bloom, mist or uDeep pass
    if (mist) mist.enabled = !!cave
    if (this.sanitize) this.sanitize.enabled = !cave || !mist
    if (!cave) {
      if (!this.vaultLit) return
      this.vaultLit = false
      this.scene.environmentIntensity = 1
      this.lastEnvKey = ''
      this.lastLight = -99
      this.islandBloom()
      return
    }
    const theme = cave.theme,
      haze = this.scene.fog as T.FogExp2
    this.vaultLit = true
    haze.color.setHex(theme.fog)
    // the run's omens (Thin Light): the torches burn low and the dark closes in; her own lantern stays
    const run = s.delve ? s.j.delve?.run : undefined,
      omen = run ? omenFx(run) : { light: 1, fog: 1 }
    haze.density = theme.density * 0.85 * omen.fog
    glow.uGain.value = 1.7 * omen.light
    glow.uBody.value.set(bare ? 0.4 : 1, bare ? 0.8 : 1, bare ? 0.5 : 1)
    ;(this.scene.background as T.Color).setHex(theme.fog)
    this.ambient.color.setHex(theme.hemi[0])
    this.ambient.groundColor.setHex(theme.hemi[1])
    this.ambient.intensity = theme.hemi[2] * 2.1 * (0.4 + 0.6 * omen.light)
    // the sun stands in as the moon: high over the hero, so shadows fall under people and props
    this.sun.color.setHex(theme.hemi[0]).lerp(this._tmpCol.setHex(0xffffff), 0.35) // cool fill from above against the warm flames
    this.sun.intensity = 0.5
    this.sun.shadow.intensity = 1
    this.gl.shadowMap.autoUpdate = !this.low
    // phones redraw the shadow map about 15 times a second, not every frame
    if (this.low && Math.abs(s.time - this.shadowAt) >= 0.066) {
      this.shadowAt = s.time
      this.gl.shadowMap.needsUpdate = true
    }
    this.sun.target.position.set(s.j.x, s.y, s.j.z)
    this.sun.position.set(s.j.x + 5, s.y + 22, s.j.z + 8)
    this.rim.intensity = 0
    this.gl.toneMappingExposure = theme.exposure * (bare ? 1.2 : 1.1) * (0.65 + 0.35 * omen.light)
    if (bare) this.ambient.intensity *= 1.65
    // what stands on the floor touches it
    const floor = (p: { x: number; z: number }) => s.temple.floor(p), plan = s.temple.plan
    const feet: Foot[] = [{ x: s.j.x, y: floor(s.j), z: s.j.z, r: 0.75 }]
    for (const m of s.combat.mobs) feet.push({ x: m.x, y: floor(m), z: m.z, r: 0.95 })
    for (const u of plan.urns) feet.push({ x: u.x, y: u.y, z: u.z, r: u.s * 0.7 })
    for (const p of plan.props) feet.push({ x: p.x, y: p.y, z: p.z, r: Math.min(1.7, Math.max(0.35, p.s * 0.65)) })
    for (const c of plan.chests) feet.push({ x: c.x, y: floor(c), z: c.z, r: 1 })
    setFeet(feet, s.j.x, s.j.z)
    if (!this.vaultEnv) {
      const room = new RoomEnvironment()
      this.vaultEnv = this.pmrem.fromScene(room, 0.04)
      room.dispose()
    }
    this.scene.environment = this.vaultEnv.texture
    this.scene.environmentIntensity = 0.22
    if (this.bloomPass) {
      this.bloomPass.strength = 0.2
      this.bloomPass.radius = 0.28
    }
    if (cave.field) setLamps(cave.field.lamps, this.anchor.x, this.anchor.z)
    if (mist && cave.field) {
      mist.theme(theme, omen.fog, omen.light)
      mist.feed(cave.field.lamps, this.anchor, s.time)
    }
  }

  private illumination(dt: number) {
    const s = this.sim,
      h = s.j.hour,
      inside = s.below,
      water = !inside && (s.diving || (s.swimming && s.y < s.surface(s.j) - 1.3)) && this.eye.position.y < s.surface({ x: this.eye.position.x, z: this.eye.position.z }) - 0.051,
      light = daylight(h),
      storm = s.storm,
      dim = 1 - light,
      early = h < 10 || h > 16.54,
      night = inside || water ? 0 : dim, // open air after dusk: a brighter moon, a back light and a lantern fill
      daybreak = inside || water || storm ? 0 : clamp((1.5 - Math.abs(h - 6.25)) / 0.75, 0, 1) // first light, 5:30 to 7:00: gold in the air
    const sunHeight = clamp(Math.sin(((h - 6.2) * Math.PI) / 13.87), 0.21, 1),
      azimuth = h > 12 ? -1 : 1
    const dir = this.sunDir.value.set(
      azimuth * 0.62,
      sunHeight * 0.67 + 0.008,
      -0.96,
      light,
    )
    // lightning: about one beat in three strikes, a blink that fades; the sky shader in sea.ts works out the same one
    const beat = s.time * 0.8292, flash = storm && (Math.floor(beat) * 0.618034) % 1 < 0.32 ? clamp((Math.sin((beat % 1) * Math.PI * 2) - 0.965) * 40, 0, 1) : 0
    this.wind.value = s.swell
    const rich = !!this.composer // the film curve and the photographed fill light carry a harder, truer sun
    this.tint.value.setHex(early ? (rich ? 0xf0cfae : 0xfbe0c0) : rich ? 0xaecbe0 : 0xc0dce9)
    if (storm) this.tint.value.setHex(rich ? 0x55646f : 0x7a8d98)
    this.tint.value.lerp(this._tmpCol.setHex(0xffbe80), daybreak * 0.6)
    const haze = this.scene.fog as T.FogExp2
    haze.color.copy(this.tint.value).lerp(this._tmpCol.setHex(0x2a4670), dim * (1 - 0.75 * daybreak))
    const misty = !inside && !water && s.weather === 'Mist'
    if (rich && misty) haze.color.setHex(early ? 0xe4d2c2 : 0xb9d0d6).lerp(this._tmpCol.setHex(0x2a4266), dim)
    // under a storm the far land stands darker than the sky behind it, and nearer islands darker still
    if (rich && storm && !inside && !water) haze.color.multiplyScalar(0.55).lerp(this._tmpCol.setHex(0xb8cbe8), flash * 0.3)
    haze.density = inside
      ? 0.018
      : water
        ? 0.058
        : s.weather === 'Mist'
          ? (rich ? 0.0042 : 0.0076) // the composer lays ground mist on top
          : storm
            ? (rich ? 0.0024 : 0.0052)
            : s.night
              ? 0.0042
              : rich ? 0.0019 : 0.00265
    haze.density *= 1 + 0.5 * daybreak
    if (inside) haze.color.setHex(0x143136)
    else if (water) haze.density = deepFog(haze.color, this.eye.position, s.deep.near, s.deep.boss?.silt, light)
    const back = this.scene.background as T.Color
    if (water) back.copy(haze.color)
    else back.setHex(inside ? 0x15272a : 0x98c7cd)
    this.terrain.sky.visible = !water && !inside
    this.sea.visible = !inside
    this.terrain.keels.forEach((b) => (b.w = 0))

    this.ambient.color
      .setHex(inside ? 0x93e1e0 : water ? 0xa4ecea : early ? 0xffe6cc : 0xdcecff)
      .lerp(this._tmpCol.setHex(0x649be6), dim * 0.76)
    this.ambient.intensity = inside ? 1.02 : water ? 1.1 + 1.7 * light : rich ? (storm ? 0.75 + flash * 2.2 : 0.42 + 0.12 * light) + night * 0.66 : 0.27 * light + 1.2 + night * 0.35
    this.ambient.groundColor.setHex(inside ? 0x8f6b4e : water ? 0x2f9cc0 : 0x4f7872) // under water the sea throws blue back up
    if (night > 0) this.ambient.groundColor.lerp(this._tmpCol.setHex(0x2c5578), night)

    this.sun.color
      .setHex(inside ? 0x94fdea : water ? 0xd2f6ff : early ? 0xffc678 : 0xffeed2)
      .lerp(this._tmpCol.setHex(0x82baff), dim)
    this.sun.intensity = inside ? 1.18 : (storm ? 1.08 + flash * 4.1 : rich ? (early ? 3.7 : 4.3) * light + 0.9 : (early ? 3 : 2.7) * light + 1) + night * (rich ? 0.75 : 0.3)

    // Subtle cool turquoise sea-bounce / rim light separating hero & architecture silhouettes
    this.rim.position.set(s.j.x - dir.x * 55, s.y + 22, s.j.z - dir.z * 55)
    this.rim.color.setHex(inside ? 0x38b6b0 : early ? 0x7ecae8 : 0x92dff5).lerp(this._tmpCol.setHex(0x3b6ea5), dim)
    this.rim.intensity = inside ? 0.45 : storm ? 0.25 : 0.62 * light + 0.18
    // at night the rim comes from beyond her toward the camera, so hero and foes keep a moonlit edge
    const ahead = this.eye.getWorldDirection(this._tmpV2).setY(0).normalize()
    if (night > 0) {
      this.rim.position.lerp(this._tmpV1.set(ahead.x * 55, 42, ahead.z * 55), night)
      this.rim.color.lerp(this._tmpCol.setHex(0x8fc4ff), night)
      this.rim.intensity += night * (rich ? 1.15 : 0.55)
    }

    // Texel-snapped shadow frustum eliminates shimmering jagged shadow edges while walking!
    if (
      !this.low ||
      s.time - this.lastLight > 12 ||
      this.lightOrigin.distanceToSquared(this.sun.target.position) > 90 ||
      this.gl.shadowMap.needsUpdate
    ) {
      const snap = 68 / this.sun.shadow.mapSize.x * 2
      const tx = Math.round(s.j.x / snap) * snap
      const tz = Math.round(s.j.z / snap) * snap
      this.sun.target.position.set(tx, s.y, tz)
      this.sun.position.set(tx + dir.x * 96, s.y + Math.max(0.54, dir.y) * 105, tz + dir.z * 98)
      this.lastLight = s.time
      this.gl.shadowMap.needsUpdate = true
    }
    this.lightOrigin.set(s.j.x, s.y, s.j.z)
    glow.uNight.value = night
    this.gl.toneMappingExposure = inside ? 1.18 : rich ? (early ? 0.92 : 0.96) + dim * 0.30 : early ? 1.08 : 1.02 + dim * 0.5
    // Lights keep their kind and only dim: switching castShadow or visible rebuilds every lit material at once (3 s on the first dive)
    const shaded = !inside && !water
    this.sun.shadow.intensity = shaded ? 1 : 0
    this.gl.shadowMap.autoUpdate = shaded && !this.low
    if (!shaded) this.gl.shadowMap.needsUpdate = false

    this.updateIBL(light, early, storm, inside, water)

    // Campfire flickering warm point light
    const id = s.location,
      p = id < 8 ? campfire(id) : s.j
    this.fire.intensity = 0
    this.fire.color.setHex(0xff7228)
    this.fire.distance = 14
    let glowing = false
    // away from a campfire the same light is her moon lantern after dusk, and under water the glimmer that models her back
    // (the light count stays constant)
    if (water) {
      this.fire.position.set(s.j.x - ahead.x * 1.5 + ahead.z * 0.8, s.y + 2.1, s.j.z - ahead.z * 1.5 - ahead.x * 0.8)
      this.fire.color.setHex(0x74d6ff)
      this.fire.distance = 7
      this.fire.intensity = 9
    } else if (night > 0 && !(id < 8 && dist(p, s.j) < 9)) {
      this.fire.position.set(s.j.x - ahead.x * 2, s.y + 3.4, s.j.z - ahead.z * 2)
      this.fire.color.setHex(0xb4d0ff)
      this.fire.distance = 20
      this.fire.intensity = 7 * night
    } else if (!inside && id < 8 && dist(p, s.j) < 42) {
      this.fire.position.set(p.x, ground(p) + 1.08, p.z)
      const f = 1 + 0.16 * Math.cos(s.time * 17.3) + 0.09 * Math.sin(s.time * 29.1)
      this.fire.distance = 14 + dim * 6
      this.fire.intensity = (6.2 + dim * 14) * f
      glowing = true
    }

    // Update atmospheric post-processing uniforms
    if (this.atmoPass) {
      const u = this.atmoPass.uniforms
      u.uTime.value = s.time
      this.underwaterBlend = mix(this.underwaterBlend, water ? 1 : 0, clamp(dt * 6, 0, 1))
      this.impactBlend = mix(this.impactBlend, clamp(s.combat.flash * 2.2 + s.combat.impact * 8.0, 0, 1), clamp(dt * 12, 0, 1))
      u.uUnderwater.value = this.underwaterBlend
      u.uImpact.value = s.settings.motion ? this.impactBlend : 0
      u.uVignette.value = inside ? 0.4 : s.inBattle ? 0.3 : 0.24
      u.uDeep.value = inside ? 1 : 0
      u.uNight.value = night

      // Project sun into screen space for subtle volumetric crepuscular rays
      const sunWorld = this.ray.set(
        this.eye.position.x + dir.x * 500,
        this.eye.position.y + dir.y * 500,
        this.eye.position.z + dir.z * 500,
      ).project(this.eye)
      const inFront = sunWorld.z < 1 && sunWorld.z > -1
      u.uSunScreen.value.set((sunWorld.x + 1) * 0.5, (sunWorld.y + 1) * 0.5)
      const sunVis = inFront && !inside && !water && !storm ? clamp(1 - Math.hypot(sunWorld.x, sunWorld.y) * 0.55, 0, 1) : 0
      u.uSunStrength.value = sunVis * light * (early ? 1.15 : 0.65)
      u.uSunColor.value.setHex(early ? 0xffc278 : 0xffe8c6)
      if (this.film) this.film.uniforms.warm.value = inside || water ? 0 : storm ? -1 : early ? light : 0.15
      if (this.air) {
        this.air.enabled = !inside
        // the lamp that casts the shadows stands higher than the disc one sees at dusk: contact shadows follow the lamp
        const lamp = this._tmpV1.copy(this.sun.position).sub(this.sun.target.position).normalize()
        this.air.feed(dir, lamp, u.uSunColor.value, water || storm ? 0 : light * (early ? 0.95 : 0.42) + daybreak * 0.45, haze.color, water ? 0 : storm ? 1.6 : 1 + daybreak * 1.2, water || storm ? 0 : 0.35 + 0.5 * light, this.frames++)
        const air = this.air.u, open = !water && !storm, wood = s.location === 2 ? 1 : 0
        const dawn = clamp(1 - Math.abs(h - 7.2) / 2.4, 0, 1), dusk = clamp(1 - Math.abs(h - 17.8) / 2.2, 0, 1)
        // shafts: strong with a low sun, under the canopy and in mist, a hint at noon and by moonlight
        air.shaft.value.setHex(night > 0.5 ? 0x7fa4ff : early ? 0xffbe74 : 0xfff0d2)
          .multiplyScalar(open ? light * (0.1 + 0.5 * Math.max(dawn, dusk) + 0.35 * wood + (misty ? 0.55 : 0)) + daybreak * 0.3 + night * (misty ? 0.12 : 0.05) : 0)
        // ground mist: Mist weather, and a thin one at daybreak, at dusk and under the wet canopy
        this.mistFloor = Math.abs(this.mistFloor - s.y) <= 12 ? mix(this.mistFloor, s.y, clamp(dt * 0.6, 0, 1)) : s.y // also heals a bad height
        air.mist.value.set(misty ? (wood ? 0.02 : 0.024) : open ? Math.max(dawn * 0.009, daybreak * 0.012, dusk * 0.0016, wood * 0.0022 * light) : 0, this.mistFloor - 0.6, misty ? 4.5 : 3.2)
        air.mistColor.value.copy(haze.color).lerp(this._tmpCol.setHex(early ? 0xffe2c4 : 0xe4f2f4), 0.3 * light)
        if (!misty) air.mistColor.value.lerp(this._tmpCol.setHex(0xe89a58), Math.max(dusk * 0.55, daybreak * 0.7)) // golden hour: amber over the water, not milk
        if (wood) air.mistColor.value.lerp(this._tmpCol.setHex(0x86ad9c), 0.45 * light) // cool and green under the wet canopy
        air.fireAt.value.copy(this.fire.position)
        air.fireGlow.value.copy(this.fire.color).multiplyScalar(glowing ? this.fire.intensity * (misty ? 0.0036 : 0.0002 + 0.0012 * dim) : 0)
        air.rain.value = storm && !water ? 1 : 0
        air.flash.value = s.settings.motion && !water ? flash : 0
        air.time.value = s.time % 1000
        air.hero.value.set(s.j.x, s.y + 0.8, s.j.z, this.underwaterBlend)
      }
    }
  }

  private camera(dt: number) {
    // the camera stays under until she is nearly up: going by the dive key left her out of the picture for the whole rise
    const under = this.sim.diving || (this.sim.swimming && this.sim.y < this.sim.surface(this.sim.j) - 1.3)
    const s = this.sim,
      j = s.j,
      eye = this.eye
    if (!Number.isFinite(s.pitch)) s.pitch = 0.14 // a NaN here blacks the whole picture, and dragging never heals it
    let rad = j.yaw - (s.sailing && j.aboard >= 4 && !s.first ? 0.28 : 0),
      pitch = under ? clamp(s.pitch, -0.5, 0.24) : s.pitch
    // a sea fight: round to the side of the nearest enemy, so your own canvas does not stand before her; your own look holds it
    let foe: Point | undefined, near = 140
    if (s.sailing && j.aboard >= 4 && !s.first) for (const m of s.combat.mobs) if (m.boat && m.hp > 0 && dist(j, m) < near) (foe = m), (near = dist(j, m))
    this.seaK = mix(this.seaK, foe ? 1 : 0, clamp(dt * 1.5))
    if (foe && s.time - s.lastLook > 1.5) {
      const to = angle(j, foe), lean = delta(to, s.boatYaw)
      if (Math.abs(lean) > 0.3) this.seaSide = lean > 0 ? 1 : -1
      this.seaYaw += delta(this.seaYaw, delta(rad, to + this.seaSide * 0.62)) * clamp(dt * 1.4)
    } else if (!foe) this.seaYaw = delta(0, this.seaYaw) * (1 - clamp(dt * 2))
    rad += this.seaYaw
    pitch += this.seaK * 0.08
    const aboard = s.sailing,
      swim = s.swimming,
      big = aboard && j.aboard >= 4,
      person = s.first
    const viewHeight = person ? 1.6 : big ? 6.8 : aboard ? 1.94 : swim ? (under ? 0.62 : 1.16) : s.settings.motion && s.act?.id === 'slide' ? 0.95 : s.crouch ? 1.02 : 1.32
    s.dip *= Math.exp(-9 * dt) // a heavy landing sinks the view, then it comes back up

    // Velocity look-ahead & subtle combat target framing
    const aheadAmt = person || aboard ? 0 : clamp(s.speed * 0.085, 0, 0.65)
    const targetAhead = this._tmpV1.set(Math.sin(s.facing) * aheadAmt, 0, -Math.cos(s.facing) * aheadAmt)
    if (s.inBattle && !aboard && !person) {
      const foe = s.combat.focus ?? s.combat.nearest
      if (foe && dist(j, foe) < 12) {
        targetAhead.x += (foe.x - j.x) * 0.14
        targetAhead.z += (foe.z - j.z) * 0.14
      }
    }
    // a warden she can see: back and up, aimed between them, so all of it stands under the boss bar
    const boss = s.below && !person && s.delve?.warden?.alive
      ? s.combat.live.find((m) => m.boss && dist(j, m) < 24 && s.temple.plan.sees(j, m))
      : undefined
    if (boss) this.duel = { x: boss.x, z: boss.z, size: boss.size ?? 1.8, t: 3 }
    else if (this.duel && ((this.duel.t -= dt) <= 0 || !s.below || person)) this.duel = undefined
    const warden = boss ?? (this.duel && !s.delve?.warden?.alive && dist(j, this.duel) < 24 ? this.duel : undefined)
    // a chest she can open, or one opening: between her and the lid
    const chest = s.below && !person && !warden && s.delve ? s.temple.plan.chests.find((c) => s.delve!.chests[c.id] < 1 && dist(j, c) < 2.8) : undefined
    if (chest) this.hoard = { x: chest.x, z: chest.z, t: 1.6 }
    else if (this.hoard && ((this.hoard.t -= dt) <= 0 || !s.below || dist(j, this.hoard) > 3.5)) this.hoard = undefined
    const hoard = !person && !warden ? this.hoard : undefined
    // the loom stands 3 m tall behind each lever: never inside the boom, and seen from over it while one is in reach
    const levers = s.below && s.delve?.rite?.kind === 'loom' ? s.delve.rite.parts.filter((p) => p.kind === 'lever') : [],
      atLever = levers.some((p) => dist(j, p) < 2.2)
    if (warden) {
      const part = Math.min(0.42, 3.6 / Math.max(0.1, dist(j, warden)))
      targetAhead.set((warden.x - j.x) * part, 0, (warden.z - j.z) * part)
    }
    this.lookAhead.lerp(targetAhead, clamp(1 - Math.exp(-dt * 5.5)))

    // Subtle organic breathing & stride camera micro-bob (when motion enabled)
    const bob = s.settings.motion && !aboard && !swim && !s.glide
      ? Math.sin(this.t * (3.2 + s.speed * 1.45)) * clamp(s.speed / 7, 0, 1) * (person ? 0.032 : 0.014)
        + Math.sin(this.t * 1.8) * 0.006
      : 0

    // a phone on its side: aim lower and stand back, so the warden's head clears his own health bar
    const short = this.h < 500 && this.w > this.h
    const aim = this._tmpV2.set(j.x + this.lookAhead.x, s.y + (warden ? (short ? 0.7 : 1.1) * (warden.size ?? 1.8) : viewHeight - (s.settings.motion ? s.dip : 0)) + bob, j.z + this.lookAhead.z)
    // Under water the body stretches out behind the head: further back and more to the side in a fight, or it hides the foe
    const dive = s.diving && s.inBattle,
      den = s.diving && s.deep.near.some((q) => q.kind === 'grotto' && dist(q, j) < 6.5), // under its roof, or the rock hides you both
      far = person ? 0.036 : big ? 43 : aboard ? 8.6 : den ? 2.7 : dive ? 5.4 : swim ? (under ? 3.72 : 4.65) : warden ? (short ? 11.5 : 10) : s.inBattle ? 5.35 : 4.05,
      pan = person ? 0 : big ? 2.1 : aboard ? 0 : den ? 0.6 : dive ? 1.25 : s.inBattle && !swim ? 0.78 : 0.34
    const cut = person || this.boom < 0.1 || !this.locked || this.anchor.distanceTo(aim) > 7 ? 1 : clamp(1 - Math.exp(-dt * 6))
    this.boom += (far - this.boom) * cut
    this.side += ((hoard ? 1.25 * Math.min(1, eye.aspect * 0.7) : pan) - this.side) * cut // a narrow screen: less, or she leaves it
    if (!this.locked || this.anchor.distanceTo(aim) > 7) {
      this.anchor.copy(aim)
      this.locked = true
    }
    this.anchor.lerp(aim, person ? 1 : clamp(1 - Math.exp(-dt * (this.low ? 14 : 18))))

    let d = this.boom,
      climb = 0
    if (!person && !s.below) {
      // forest trunks let the boom pass; the posts and crests of a temple's approach (no trunk grows there) do not
      const way = s.islandId >= 0 ? approachCuts(s.islandId) : [], door = s.islandId >= 0 ? digSite(s.islandId) : undefined,
        // she stands before the temple's mouth: the camera does not go into it
        mouthed = door && Math.abs(j.x - door.x) < 8 && j.z < door.z && door.z - j.z < 12,
        // the island's trees and walls run to thousands: only those the boom can touch are tested at each step along it
        span = this.boom + Math.abs(this.side) + 1.5,
        near = aboard ? [] : s.barriers.filter((w) => Math.abs(j.x - w.x) < w.r + span && Math.abs(j.z - w.z) < w.r + span),
        // a hut's thatch hangs a third past its wall barrier (EAVE, villagers.ts): no lens in it. A wild camp's huts carry
        // no kind, only the radius. The reach grows as she steps away, so the boom does not snap to her back at the eave
        eave = (w: Barrier, y: number) =>
          w.h === 99 && (w.k === 'hut' ? s.islandId !== 7 && (w.s ?? 0) < 2 : w.r === 3.04) && y < ground(w) + 3.4
            ? Math.min(w.r * 0.32, dist(j, w) - w.r - 1.2)
            : 0
      const clear = (tilt: number) => {
        for (let k = 0.61; k < this.boom; k += 0.31) {
          const p = step(j, rad + Math.PI, k * Math.cos(tilt)),
            y = this.anchor.y + Math.sin(tilt) * k,
            pad = mouthed ? 0.45 : 0.07 // the mouth's columns are broader than their barriers: no lens inside them
          // the lens stands over her shoulder: test where it goes, not the line through her back
          const out = Math.min(1, k / 1.5) * this.side
          p.x += Math.cos(rad) * out
          p.z += Math.sin(rad) * out
          if (
            s.floor(p) > y - 0.29 || // not ground(): down a blue hole the bed is 12 m under it
            (!aboard &&
              ((mouthed && Math.abs(p.x - door.x) < 6 && p.z > door.z - (y > ground(door) + 3.2 ? 1.7 : 0.4)) || // and under its lintel
                near.some((w) => {
                  if (w.h <= y) return false
                  const r = w.r + Math.max(pad, eave(w, y))
                  return Math.abs(p.x - w.x) < r && Math.abs(p.z - w.z) < r && dist(p, w) < r && (!w.tree || way.some((c) => dist(w, c) < c.r))
                })))
          ) return Math.max(0.76, k - 0.48)
        }
        return this.boom
      }
      // rather than come into her back it climbs: the lowest pitch that leaves room, else the roomiest
      if (!aboard && !under) {
        const want = Math.min(this.boom, mouthed ? 1.9 : 3) // by the lintel: rather close and level than overhead
        let best = clear(pitch)
        for (let t = pitch + 0.15; t < 1.25 && best < want; t += 0.15) {
          const free = clear(t)
          if (free > best + 0.1) { best = free; climb = t - pitch }
        }
      }
      this.climb += (climb - this.climb) * (cut === 1 ? 1 : clamp(dt * 5))
      d = clear(pitch + this.climb)
    } else this.climb = 0

    // where the camera stands on the floor plan, how far above the point it follows, and how far down it looks
    // above ground, held close by what stands behind her: less shoulder, or she leaves a narrow screen
    const side = s.below || aboard || person || swim ? this.side : this.side * clamp(d / this.boom)
    glow.uWall.value = 99
    let high = pitch + this.climb,
      camX = this.anchor.x - Math.sin(rad) * d * Math.cos(high) + side * Math.cos(rad),
      camZ = this.anchor.z + Math.cos(rad) * d * Math.cos(high) + side * Math.sin(rad),
      camUp = Math.sin(high) * d
    if (s.below && !person) {
      const rx = Math.cos(rad), rz = Math.sin(rad), eyeLevel = s.temple.floor(j) + 1.3
      // a passage or a doorway: closer and higher, so the jambs stay out of the picture
      let width = 0
      for (const way of [-1, 1])
        for (let k = 0.5; k <= 5 && !s.temple.solid({ x: j.x + rx * way * k, z: j.z + rz * way * k }, eyeLevel); k += 0.5) width += 0.5
      this.tight += (clamp((9 - width) / 5) - this.tight) * (cut === 1 ? 1 : clamp(dt * 3))
      const tilt = Math.max(pitch + 0.16 * this.tight, atLever ? 0.85 : hoard ? 0.72 : warden ? 0.4 : 0.2)
      const loom = (p: Point, y: number) => y < eyeLevel + 2 && levers.some((l) => Math.abs(p.x - l.x) < 0.7 && Math.abs(p.z - l.z + 0.75) < 0.4)
      d *= 1 - 0.14 * this.tight
      const dx = this.anchor.x - Math.sin(rad) * d * Math.cos(tilt) + this.side * rx - j.x,
        dz = this.anchor.z + Math.cos(rad) * d * Math.cos(tilt) + this.side * rz - j.z,
        len = Math.hypot(dx, dz) || 1
      // from her to where the camera wants to be, a shoulder wide: how far before the first stone
      let free = 1
      for (let k = 0.3; k < len + 0.3 && free === 1; k += 0.2)
        for (const o of [0, -0.45, 0.45]) {
          const w = o * Math.min(1, k / 1.5),
            p = { x: j.x + (dx * k - dz * w) / len, z: j.z + (dz * k + dx * w) / len }
          const y = this.anchor.y + Math.sin(tilt) * d * (k / len)
          if (s.temple.solid(p, y) || loom(p, y)) {
            free = clamp((k - 0.3) / len)
            break
          }
        }
      this.reach = free < this.reach || cut === 1 ? free : mix(this.reach, free, clamp(dt * 3))
      // but never closer than this: with her back to stone it backs into the wall, which CUT lowers, instead of
      // climbing overhead until the room is out of the picture. A warden fight keeps the whole boom, or the warden leaves it
      const reach = warden ? 1 : Math.max(this.reach, Math.min(1, 3.2 / len))
      // in stone, CUT drops every wall from there back: the strip alone left a black screen. A warden fight takes the near half
      if (reach > free) glow.uWall.value = warden ? -1.5 : Math.max(0.35, free * len - 1.5)
      camX = j.x + dx * reach
      camZ = j.z + dz * reach
      const flat = Math.hypot(camX - this.anchor.x, camZ - this.anchor.z)
      camUp = flat * Math.tan(tilt)
      high = tilt
    }

    // Multi-frequency trauma-based camera shake (quadratic falloff feels tactile, not buzzy)
    this.camTrauma = Math.max(this.camTrauma * Math.exp(-dt * 7.5), s.shake)
    const shakeAmt = s.settings.motion ? this.camTrauma * this.camTrauma * 0.48 : 0
    const sx = (Math.sin(this.t * 67.3) + 0.5 * Math.cos(this.t * 113.7)) * shakeAmt * 0.22
    const sy = (Math.cos(this.t * 79.1) + 0.5 * Math.sin(this.t * 131.2)) * shakeAmt * 0.22

    eye.position.set(
      camX + sx,
      this.anchor.y + camUp + sy,
      camZ,
    )
    if (s.below) eye.position.y = Math.max(s.temple.floor(eye.position) + 0.35, eye.position.y)
    else if (!under) eye.position.y = Math.max(s.surface(j) + 0.24, eye.position.y)
    else if (s.y < -2.5) eye.position.y = Math.min(s.surface(j) - 0.3, eye.position.y)

    // the warden's ring is long, and at a temple's mouth she stands close: look down until her feet clear the skill bar
    const clearFeet = warden || hoard ? 1 : s.below || person || aboard || swim ? 0 : clamp(3 - d)
    let wide = 0 // the lens a warden needs
    if (clearFeet) {
      const ahead = (j.x - eye.position.x) * Math.sin(rad) - (j.z - eye.position.z) * Math.cos(rad),
        down = Math.atan2(eye.position.y - s.y, Math.max(0.5, ahead)),
        phone = Math.min(innerWidth, innerHeight) < 500,
        most = Math.atan(Math.tan((eye.fov * Math.PI) / 360) * (phone ? 0.28 : 0.56))
      high += Math.max(0, down - high - most) * clearFeet
      // and his crown, about 1.7 × size up, stays under his name bar: a wider lens when both do not fit
      if (warden && !phone) {
        const far = (warden.x - eye.position.x) * Math.sin(rad) - (warden.z - eye.position.z) * Math.cos(rad),
          rise = Math.atan2(s.y + 1.75 * (warden.size ?? 1.8) - eye.position.y, Math.max(0.5, far))
        high = Math.max(down - most, Math.min(high, Math.atan(Math.tan((eye.fov * Math.PI) / 360) * 0.55) - rise))
        wide = Math.min(62, (Math.atan(Math.tan(clamp((down + rise) / 2, 0, 0.6)) / 0.555) * 360) / Math.PI)
      }
    }

    const targetRoll = s.settings.motion ? -s.glideBank * 0.18 - clamp(s.bank * 0.05, -0.05, 0.05) + Math.sin(this.t * 43.0) * shakeAmt * 0.08 : 0
    this.camRoll = mix(this.camRoll, targetRoll, clamp(dt * 8))
    eye.rotation.set(
      -high + Math.sin(this.t * 53.0) * shakeAmt * 0.06,
      -rad + Math.cos(this.t * 47.0) * shakeAmt * 0.05,
      this.camRoll,
      'YXZ',
    )
    // a line out or a gun side laid: the angler's or the gunner's own camera, eased in and out
    const shot = s.water.guns.cam.k > 0.001 ? s.water.guns.cam : s.water.angling.shot
    if (shot.k > 0.001 && !person) {
      eye.position.lerp(this._tmpV1.set(shot.x, shot.y, shot.z), shot.k)
      this._tmpQ.copy(eye.quaternion)
      eye.lookAt(shot.ax, shot.ay, shot.az)
      eye.quaternion.slerp(this._tmpQ, 1 - shot.k)
    }

    // Dynamic FOV: sprint expansion, guard/aim zoom, parry/heavy punch
    const punch = s.settings.motion ? clamp(s.combat.impact * 42, 0, 4.5) : 0
    const fov =
      Math.max(wide, person ? 69 : this.w < this.h ? 68 : 53) -
      (person ? 0 : 5 * s.water.guns.cam.k) +
      (s.settings.motion && !person ? clamp((s.speed - 4.5) * 1.05, 0, 7.5) : 0) +
      (s.settings.motion && s.time < s.flow.until ? Math.min(3, s.flow.n * 0.5) : 0) - // a linked chain opens the view a little
      (s.combat.guard ? 5.5 : 0) -
      (s.combat.charge > 0.1 ? 3.5 * clamp(s.combat.charge * 2) : 0) -
      punch
    const nextFov = mix(eye.fov, fov, this.lastUI < 0 ? 1 : clamp(dt * 8.5))
    if (Math.abs(nextFov - eye.fov) > 1e-4) {
      eye.fov = nextFov
      eye.updateProjectionMatrix()
    }
    eye.updateMatrixWorld()
  }

  private updateScene(dt: number) {
    const s = this.sim,
      j = s.j
    this.t = this.clock.value = flameClock.value = s.time
    if (s.below) {
      // one hall per floor: another temple or another run's seed rebuilds it
      if (this.cave && this.cave.dungeon !== s.temple) {
        this.cave.dispose()
        this.cave = null
      }
      this.cave ??= buildChamber(this.scene, this.data, this.low, s.temple, {
        canvas: this.gl.domElement,
        warm: (hall) => {
          hall.traverse((o) => {
            if (o instanceof T.Mesh) for (const m of [o.material].flat()) for (const v of Object.values(m)) if (v instanceof T.Texture) this.gl.initTexture(v)
          })
          return this.compile(hall) // the composer's variant: the canvas one is of no use
        },
      })
    }
    // the temple's geometry and textures go back once she has left: at once on a phone
    if (s.below) this.leftAt = s.time
    else if (this.cave && (this.low || s.time - this.leftAt > 20)) {
      this.cave.dispose()
      this.cave = null
    }
    this.cave?.update(s)
    if (s.below) {
      s.barriers = []
    } else {
      const nearest = nearSite(j)
      for (const island of islands) {
        const d = dist(island, j) - Math.max(island.rx, island.rz), held = this.biomes.get(island.id)
        // far gone: its memory goes back, and it is built again (saved damage and all) on the way in (0.26)
        if (held && d > (island.id < 8 ? 520 : 360) && island !== nearest) {
          held.unload()
          this.biomes.delete(island.id)
        }
        if (!held && d < (island.id < 8 ? 76 : 38)) {
          const land = landscape(this.sea, island, this.data, this.clock, this.low, this.wind, this.sim.field?.clearing ?? this.sim.field?.glade, { list: j.scars?.[island.id] ?? [], mask: j.scars?.[maskKey(island.id)] ?? [] }, !this.sim.field ? wildSites(island.id) : undefined)
          this.biomes.set(island.id, land)
          if (this.courtFx && this.sim.field?.clearing && dist(island, this.sim.field.clearing) < Math.max(island.rx, island.rz)) land.barriers.push(...this.courtFx.barriers) // the bowls are solid
          for (const scar of land.built) this.effects.debris(scar) // saved damage leaves the same rubble it did
        }
      }
      const land = this.biomes.get(nearest.id)
      s.barriers = land?.barriers ?? []
      s.islandId = nearest.id
      s.world.plants = land?.plants ?? noPlants
      if (s.world.events.length) for (const ev of s.world.events.splice(0)) {
        this.biomes.get(ev.island)?.apply(ev)
        if (ev.k !== 'cut') this.effects.debris(ev)
      }
    }
    this.camera(dt)
    this.illumination(dt)
    this.vaultLight()
    this.rifts.update(s, dt) // after the sky is set: an open rift leans on it
    if (!s.below) {
      this.terrain.update(j, s.night, this.eye, s.barriers, !s.diving && !s.sailing && !this.governor.struggling) // a machine that struggles drops the blades first
      this.channels(s)
      this.ecology(s)
      this.birds.update(s)
      this.reef(s)
      touch.hero.set(j.x, s.y, j.z, s.sailing || s.swimming ? 0 : 1.2) // plants part around a walker
    }
    if (!s.below)
      this.biomes.forEach((land, id) => {
        const a = islands[id]
        land.update(
          this.eye,
          j,
          dist(j, a) - Math.max(a.rx, a.rz),
          this.quality === 'Cinematic' ? 1.38 : this.quality === 'Performance' ? 0.78 : 1,
        )
      })
    this.cast(s, dt, this.terrain.keels, this.eye)
    this.terrain.wake.sample(s.time, j.x, j.z, s.sailing ? s.speed : 0, () => {
      this._wakeBoats.length = 0
      const live = s.combat.live
      for (let i = 0; i < live.length; i++) if (live[i].boat) this._wakeBoats.push(live[i])
      return this._wakeBoats
    }, s.water.regatta.run && !s.swimming ? s.water.regatta.run.racers : s.traffic.vessels)
    this.courtFx?.update(this.t)
    this.effects.tick(s, dt)
    this.beams.sync(s.groundItems, s)
    this.props.sync(s, dt, this.eye)
    this.deep.sync(s, dt, this.eye)
    this.spells.sync(s, dt, this.eye)
    this.water.sync(s, dt)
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
    // only the next blow, the focused foe and staggered ones carry a written cue; the rest keep '!'
    const next = c.incoming?.foe, focus = c.focus
    for (const m of c.live) {
      const q = this.project(m, (m.y ?? Math.max(-0.14, s.floor(m))) + plateY(m))
      if (q.visible)
        frame.labels.push({
          ...q,
          ...plate(s, m),
          danger: true,
          health: m.hp / m.max,
          boat: m.boat,
          warning: m.wind > 0,
          heavy: m.heavy,
          poise: clamp(m.poise / (m.boss || m.unique ? 100 : 60)),
          stunned: m.staggered > 0,
          focused: m === focus,
          tell: m === next || m === focus || m.staggered > 0 || (m.script && m.stun > 1) ? c.tell(m) : undefined,
        })
    }
    for (const { m, plate: v } of idlePlates(s)) {
      const q = this.project(m, Math.max(-0.14, s.floor(m)) + plateY(m))
      if (q.visible) frame.labels.push({ ...q, ...v, danger: false })
    }
    // Chests in reach and whatever is happening close by are named. The runner and the hunter are named by their own plate,
    // and nothing names the hunter before he shows himself
    for (const p of [...s.props.pins(10), ...s.events.pins(40)]) {
      if (p.state === 'spent' || !(p.kind === 'chest' || p.kind === 'event') || p.id.startsWith('event_runner')) continue
      const q = this.project(p, s.floor(p) + (p.kind === 'chest' ? 1.2 : 2.8))
      if (q.visible) frame.labels.push({ ...q, name: p.label, danger: false, color: p.color })
    }
    for (const p of s.errands.people) {
      const q = this.project(p, s.floor(p) + (p.small ? 1.75 : 2.25))
      if (q.visible && q.d < 22 && q.d > 2) frame.labels.push({ ...q, name: p.name, danger: false, color: p.sign ? '#ffe07a' : undefined })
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
    const began = performance.now()
    if (
      this.w !== (this._cw || this.canvas.clientWidth) ||
      this.h !== (this._ch || this.canvas.clientHeight) ||
      this.sim.settings.quality !== this.quality ||
      this.sim.settings.resolution !== this.resolution ||
      devicePixelRatio !== this.dpr
    ) {
      this.resize()
      if (this.sim.paused) this.renderFrame(false, true)
    }
    if (this.sim.paused) return
    const dt = this.previous ? clamp((at - this.previous) / 1000, 0.001, this.low ? 0.29 : 0.097) : 0.016
    this.previous = at
    this.ticks++
    if (at - this.windowAt > 2400) {
      this.fps = Math.floor((this.ticks * 1000) / (at - this.windowAt))
      this.ticks = 0
      this.windowAt = at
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
    // Tactile hitstop + subtle perfect-dodge slow-motion dilation
    const stop = this.sim.settings.motion ? Math.min(dt, this.sim.combat.impact) : 0
    this.sim.combat.impact = Math.max(0, this.sim.combat.impact - dt)
    const timeScale = this.sim.combat.slow > 0 && this.sim.settings.motion ? 0.58 : 1.0
    let left = (dt - 0.82 * stop) * timeScale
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
    this.rings.update(this.sim)
    this.renderFrame(!this.sim.paused)
    if (!this.low) { // a pause or a hidden tab shows as one long gap, which the governor ignores
      const g = this.governor, gap = at - this.lastFrame
      this.lastFrame = at
      g.gpuMs = this.timer?.read() ?? -1
      if (this.fixed === null && g.frame(gap, performance.now() - began, g.gpuMs)) this.step()
    }
    if (at - this.lastUI > 45 || this.sim.paused) this.display()
  }

  dispose() {
    if (this.destroyed) return
    this.destroyed = true
    creatureGate.check = () => 'ready'
    this._ro?.disconnect()
    this._ro = null
    this.cancel.abort()
    this.rings.dispose()
    cancelAnimationFrame(this.id)
    this.sim.input.dispose()
    for (const biome of this.biomes.values()) biome.dispose()
    this.cave?.dispose()
    this.mist?.dispose()
    this.vaultEnv?.dispose()
    this.composer?.dispose()
    this.look?.dispose()
    this.envRT?.dispose()
    this.pmrem.dispose()
    sound.situation(false)
    const baked = new Set<T.Material>()
    this.scene.traverse((o) => {
      if (o instanceof T.Mesh || o instanceof T.Points || o instanceof T.Sprite || o instanceof T.Line) {
        if (o.geometry && !o.geometry.userData?.sharedAsset) o.geometry.dispose()
        if (Array.isArray(o.material)) o.material.forEach((m) => { if (!m.userData?.sharedAsset) baked.add(m) })
        else if (o.material && !o.material.userData?.sharedAsset) baked.add(o.material)
        if (o instanceof T.InstancedMesh && !o.userData?.sharedAsset) o.dispose()
        if (o instanceof T.SkinnedMesh && !o.userData?.sharedAsset) o.skeleton.dispose()
        if (o instanceof T.BatchedMesh) o.dispose()
      }
    })
    baked.forEach((m) => m.dispose())
    if (!this.terrain.depth.userData?.sharedAsset) this.terrain.depth.dispose()
    this.sun.shadow.dispose()
    this.props.dispose()
    this.deep.dispose()
    this.spells.dispose()
    this.water.dispose()
    this.gl.dispose()
  }
}
