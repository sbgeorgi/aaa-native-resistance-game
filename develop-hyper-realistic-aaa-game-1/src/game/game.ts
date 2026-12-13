import { makeWilderness } from './wilderness'
import { cargoPoint, wildAt, wildSites } from './wild-chart'
import { makeSpirits, spiritEncounters } from './spirits'
import { seaLevel } from './hydrology'
import * as T from 'three'
import { Actor } from './actor'
import type { Assets } from './assets'
import { Campaign, type Announce } from './campaign'
import { avoidCamera, populate } from './coast'
import { Effects } from './effects'
import { Fleet } from './fleet'
import { Controls } from './input'
import { closestIsland, Island, moveOnLand, seaDepth } from './land'
import { makeOcean, seabirds } from './sea'
import { sound } from './sound'
import { addIslandLife } from './wildlife'
import {
  angleDelta,
  bearing,
  clamp,
  captains,
  distance,
  freed,
  isFree,
  maxHp,
  mix,
  pinPosition,
  progressKey,
  raceGates,
  raceIndex,
  store,
  total,
  towns,
  world,
  type Cue,
  type EventKind,
  type Hud,
  type Journey,
  type Pin,
  type Point,
  type Settings,
  type Gear,
} from './world'

export interface Callbacks {
  hud: (state: Hud) => void
  event: (event: EventKind) => void
}

type Prompt = { label: string; act: () => void }
const sunCycle = 9

export class Game {
  readonly journey: Journey
  readonly input: Controls
  private settings: Settings
  private callbacks: Callbacks
  private scene = new T.Scene()
  private camera = new T.PerspectiveCamera(58, 1, 0.053, 1300)
  private renderer: T.WebGLRenderer
  private sun = new T.DirectionalLight(0xffdfb7, 2.98)
  private clock = { value: 0 }
  private lands: Island[]
  private fx: Effects
  private fleet: Fleet
  private player: Actor
  private campaign: Campaign
  private animateBirds: ReturnType<typeof seabirds>
  private animateWorld: ReturnType<typeof populate>
  private animateLife: ReturnType<typeof addIslandLife>
  private fps = 0
  private fpsTime = 0
  private fpsFrames = 0
  private slow = false
  private small = false
  private ratio = 1
  private auto = 1
  private frame = 0
  private lastTime = 0
  private lastSave = 0
  private lastHud = -1
  private measured = 0
  private samples = 0
  private paused = true
  private disposed = false
  private pitch = 0.172
  private facing = 0
  private vertical = 0
  private height = 0
  private air = 0
  private swimming = false
  private stepTimer = 0
  private animateWilds: ReturnType<typeof makeWilderness>
  private animateSpirits: ReturnType<typeof makeSpirits>
  private pendingStrike: { gear: Gear; delay: number } | null = null
  private shadowTime = -1
  private walkSpeed = 0
  private walkHeading = 0
  private evade = 0
  private evadeWait = 0
  private strike = 0
  private surge = 0
  private guard = 0
  private charge = 0
  private hurt = 0
  private safe = 0
  private lastLook = 0
  private shake = 0
  private cue: Cue | null = null
  private cueTime = 0
  private prompt?: Prompt
  private winDelay = 0
  private focus = new T.Vector3()
  private direction = new T.Vector3()
  private activeSite = -1

  constructor(
    canvas: HTMLCanvasElement,
    assets: Assets,
    journey: Journey,
    settings: Settings,
    callbacks: Callbacks,
  ) {
    this.journey = journey
    this.settings = settings
    this.callbacks = callbacks
    this.renderer = new T.WebGLRenderer({
      canvas,
      antialias: settings.quality === 'High' && navigator.hardwareConcurrency > 2,
      powerPreference: 'high-performance',
      alpha: false,
    })
    const gl = this.renderer.getContext(),
      info = gl.getExtension('WEBGL_debug_renderer_info')
    this.slow = !!info && /swiftshader|llvmpipe|software/i.test(gl.getParameter(info.UNMASKED_RENDERER_WEBGL))
    this.small = matchMedia('(pointer: coarse)').matches || this.slow
    this.auto = this.slow ? 0.76 : 1
    if (this.slow) for (const texture of Object.values(assets.textures)) texture.anisotropy = 1
    this.scene.background = new T.Color(0xaed2e6)
    this.scene.fog = new T.FogExp2(0xc4c8b0, 0.0028)
    this.renderer.toneMapping = T.ACESFilmicToneMapping
    this.renderer.toneMappingExposure = 1.04
    const environment = assets.textures.sky.clone()
    environment.mapping = T.EquirectangularReflectionMapping
    environment.needsUpdate = true
    this.scene.environment = environment
    this.scene.environmentIntensity = .46
    this.scene.add(new T.HemisphereLight(0xdfeefa, 0x718274, 1.53), this.sun, this.sun.target)
    this.sun.color.setHex(0xffcf97)
    this.sun.castShadow = true
    this.sun.shadow.mapSize.setScalar(this.small ? 1024 : 2048)
    Object.assign(this.sun.shadow.camera, { left: -38, right: 38, bottom: -38, top: 38, near: 1, far: 219 })
    this.sun.shadow.camera.updateProjectionMatrix()
    this.sun.shadow.normalBias = 0.034
    this.sun.shadow.bias = -0.00034
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = T.PCFSoftShadowMap
    this.renderer.shadowMap.autoUpdate = false
    this.input = new Controls(canvas)
    this.lands = towns.map((_, i) => new Island(i))
    this.animateWorld = populate(this.scene, this.lands, assets, this.clock)
    this.animateWilds = makeWilderness(this.scene, assets, this.lands)
    this.animateSpirits = makeSpirits(this.scene, this.lands)
    this.animateBirds = seabirds(this.scene)
    this.fx = new Effects(this.scene, this.lands)
    this.fleet = new Fleet(this.scene, assets, journey, this.fx, this.lands)
    this.scene.add(
      ...makeOcean(
        assets.textures,
        seaDepth(this.lands),
        this.clock,
        this.fleet.keels,
        this.slow || assets.compact,
      ),
    )
    this.player = new Actor(assets.models.amana, this.scene, this.fx.blob)
    this.animateLife = addIslandLife(this.scene, assets, this.player.figure)
    this.campaign = new Campaign(
      this.scene,
      assets,
      this.lands,
      journey,
      this.fx,
      this.fleet,
      this.say,
      this.secure,
      this.takeDamage,
    )
    this.height = closestIsland(this.lands, journey).floor(journey)
    this.facing = journey.yaw
    this.activeSite = closestIsland(this.lands, journey).site
    if (this.fleet.large) this.pitch = 0.407
    if (journey.hp <= 0) this.revive()
    this.change(settings)
    window.addEventListener('resize', this.resize)
    window.addEventListener('pagehide', this.save)
    this.tick(0)
    this.draw()
    this.save()
  }

  private resize = () => {
    const canvas = this.renderer.domElement
    const w = canvas.clientWidth || innerWidth,
      h = canvas.clientHeight || innerHeight
    const setting = this.settings.quality
    const cap = setting === 'Performance' ? 0.77 : setting === 'High' ? 1.74 : this.small ? 1.04 : 1.27
    this.ratio = Math.min(devicePixelRatio, cap) * (setting === 'Auto' ? this.auto : 1)
    this.renderer.setSize(Math.floor(w * this.ratio), Math.floor(h * this.ratio), false)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    if (this.paused && this.lastHud >= 0) this.renderer.render(this.scene, this.camera)
  }
  change(settings: Settings) {
    if (this.lastHud >= 0 && settings.quality === this.settings.quality) {
      this.settings = settings
      return
    }
    this.settings = settings
    this.renderer.shadowMap.enabled =
      settings.quality !== 'Performance' && !(this.slow && settings.quality === 'Auto')
    this.renderer.shadowMap.needsUpdate = true
    this.resize()
  }
  save = () => {
    this.journey.savedAt = Date.now()
    if (this.journey.hp > 0) store(progressKey, this.journey)
    this.lastSave = this.clock.value
  }
  setPin(pin: Pin | null) {
    this.journey.pin = pin
    this.lastHud = -1
    this.save()
  }
  equip(gear: Gear) {
    if (this.journey.pack[gear] < 1) return
    this.journey.gear = gear
    this.save()
  }
  travel(site: number) {
    if (!this.journey.visited.includes(site) && !isFree(this.journey, site)) return
    Object.assign(this.journey, world(site, 54, 24), {
      home: site,
      aboard: -1,
      yaw: towns[site].angle + 0.112,
    })
    this.facing = this.journey.yaw
    this.vertical = this.air = this.strike = 0
    this.height = this.lands[site].floor(this.journey)
    this.guard = 4
    this.say(towns[site].name, towns[site].title, 'chapter', 3.2)
    this.tick(0)
    this.draw()
    this.save()
  }
  pause(on: boolean) {
    if (this.disposed) return
    this.paused = on
    this.input.reset(!on)
    sound.situation(!on)
    cancelAnimationFrame(this.frame)
    if (on) this.save()
    else {
      this.lastTime = performance.now()
      this.frame = requestAnimationFrame(this.loop)
    }
  }
  dispose() {
    this.pause(true)
    this.disposed = true
    this.input.dispose()
    window.removeEventListener('resize', this.resize)
    window.removeEventListener('pagehide', this.save)
    const disposable = new Set<T.BufferGeometry | T.Material | T.Texture>()
    this.scene.traverse((o) => {
      if (o instanceof T.SkinnedMesh) o.skeleton.dispose()
      if (o instanceof T.Mesh || o instanceof T.Points || o instanceof T.Sprite) {
        disposable.add(o.geometry)
        const materials: T.Material[] = Array.isArray(o.material) ? o.material : [o.material]
        materials.forEach((m) => {
          disposable.add(m)
          for (const value of Object.values(m)) if (value instanceof T.Texture) disposable.add(value)
          if (m instanceof T.ShaderMaterial)
            for (const { value } of Object.values(m.uniforms))
              if (value instanceof T.Texture) disposable.add(value)
        })
      }
    })
    disposable.forEach((d) => d.dispose())
    this.scene.environment?.dispose()
    this.sun.shadow.dispose()
    this.scene.clear()
    this.renderer.resetState()
    const gl = this.renderer.getContext()
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    this.renderer.dispose()
  }
  revive() {
    const site = this.journey.home
    Object.assign(this.journey, world(site, 54, site === 0 ? 24 : 17), {
      aboard: -1,
      hp: maxHp(this.journey),
      yaw: towns[site].angle + 0.12,
    })
    this.activeSite = site
    this.height = this.lands[site].floor(this.journey)
    this.vertical = this.hurt = this.charge = this.safe = 0
    this.facing = this.journey.yaw
    this.pitch = 0.142
    this.guard = 3
    this.say('Back on your feet', 'Your people are still fighting. Your progress is safe.')
    this.save()
  }
  private say: Announce = (name, text, type = 'notice', ttl = 3.9) => {
    this.cue = { name, text, type }
    this.cueTime = ttl
  }
  private secure = (site: number) => {
    const journey = this.journey
    journey.hp = maxHp(journey)
    if (journey.pin?.site === site && journey.pin.kind === 'town') journey.pin = null
    journey.pack.cord += 2
    this.say(
      `${towns[site].name} stands free`,
      `${freed(journey)} of ${towns.length} villages defended. Two cotton cords received.`,
      'chapter',
      4.52,
    )
    sound.play('clear')
    this.fx.ring(this.player.root.position, 24, 1.6, 0xffe689)
    if (site===6 && !journey.flags.some(f=>f.startsWith('ibarra-'))) this.callbacks.event('parley')
    if (freed(journey) === towns.length && !journey.finished && journey.shrines[6] && journey.flags.some(f=>f.startsWith('ibarra-')) && journey.flags.includes('vault-freed')) {
      journey.finished = true
      this.winDelay = 3.72
    }
    this.save()
  }
  private takeDamage = (amount: number) => {
    if (this.guard > 0 || this.hurt > 0.33 || this.journey.hp <= 0) return
    this.journey.hp = Math.max(0, this.journey.hp - amount*(this.journey.home===7 && this.journey.flags.includes('ibarra-spared') ? .8 : 1))
    this.hurt = 0.79
    this.safe = 0
    this.shake = 0.079
    sound.play('hurt')
    if (this.journey.hp <= 0) this.callbacks.event('lost')
  }
  private loop = (now: number) => {
    if (this.paused || this.disposed) return
    this.frame = requestAnimationFrame(this.loop)
    const elapsed = (now - this.lastTime) * 0.001
    if (elapsed < 1 / this.settings.targetFps - 0.0005) return
    this.lastTime = now
    this.fpsTime += elapsed
    this.fpsFrames++
    if (this.fpsTime >= 0.65) {
      this.fps = Math.round(this.fpsFrames / this.fpsTime)
      this.fpsTime = this.fpsFrames = 0
    }
    // Keep step sizes small even when a browser needs several frames to compile shaders.
    const dt = clamp(elapsed, 0.001, 0.315)
    const steps = Math.ceil(dt / (1 / 45))
    for (let i = 0; i < steps && !this.paused; i++) this.tick(dt / steps, i === steps - 1)
    this.draw()
    if (this.clock.value - this.lastSave > 4) this.save()
    if (this.settings.quality === 'Auto' && elapsed < 1.02) {
      this.measured += elapsed
      this.samples++
      if (this.samples >= (this.slow ? 6 : 22)) {
        const average = this.measured / this.samples
        const floor = this.slow ? (this.input.engaged ? 0.584 : 0.76) : 0.68
        const next = clamp(
          this.auto *
            (average > Math.max(0.019, 1.5 / this.settings.targetFps)
              ? 0.91
              : average < 1.03 / this.settings.targetFps
                ? 1.04
                : 1),
          floor,
          1,
        )
        if (Math.abs(next - this.auto) > 0.025) {
          this.auto = next
          this.resize()
        }
        this.measured = 0
        this.samples = 0
      }
    }
  }
  private draw() {
    if (!this.slow && this.renderer.shadowMap.enabled && this.clock.value-this.shadowTime>.15) {
      this.renderer.shadowMap.needsUpdate=true;this.shadowTime=this.clock.value
    }
    const target = this.sun.target.position
    const p = this.journey
    if (distance(target, p) > 14 || this.renderer.shadowMap.needsUpdate) {
      target.set(p.x, 1, p.z)
      this.sun.position.copy(target).add(new T.Vector3(84, 55, -42))
      this.renderer.shadowMap.needsUpdate = true
    }
    this.renderer.render(this.scene, this.camera)
  }
  private tick(dt: number, redraw = true) {
    const t = (this.clock.value += dt)
    const p = this.journey
    p.playtime += dt
    const land = closestIsland(this.lands, p),
      { site } = land
    const input = this.input.read(dt)
    const sensitivity = 0.43 + this.settings.sensitivity * 0.0114
    if (input.spin || input.tilt) this.lastLook = t
    p.yaw += input.spin * sensitivity
    this.pitch = clamp(this.pitch + input.tilt * sensitivity * (this.settings.invert ? -1 : 1), -0.88, 1.16)
    if (input.spin) p.yaw = Math.atan2(Math.sin(p.yaw), Math.cos(p.yaw))
    this.charge = Math.max(0, this.charge - dt)
    this.guard = Math.max(0, this.guard - dt)
    this.hurt = Math.max(0, this.hurt - dt)
    this.strike = Math.max(0, this.strike - dt)
    this.surge = Math.max(0, this.surge - dt)
    this.safe += dt
    if ((this.cueTime -= dt) <= 0) this.cue = null
    if (this.winDelay > 0 && (this.winDelay -= dt) <= 0) this.callbacks.event('victory')
    if (this.safe > 8 && !this.campaign.target(15, true) && p.hp > 0) p.hp = Math.min(maxHp(p), p.hp + 6 * dt)
    const actor = this.player.root
    let speed = 0
    if (p.aboard >= 0) {
      this.fleet.drive(dt, input.x, input.z, input.sprint, t - this.lastLook > 1.54 && !!input.z)
      this.facing = this.fleet.current.yaw
      this.swimming = false
      this.vertical = this.air = 0
    } else {
      const norm = Math.hypot(input.x, input.z)
      const travel = p.yaw + Math.atan2(input.x, input.z)
      const wasSwimming = this.swimming
      let floor = land.floor(p)
      if (this.input.take('jump') && !wasSwimming && this.height <= floor + 0.046) this.vertical = 5.1
      this.evadeWait = Math.max(0, this.evadeWait - dt)
      this.evade = Math.max(0, this.evade - dt)
      if (this.input.take('dodge') && this.evadeWait <= 0 && !this.swimming && this.air < .1) {
        this.evade = .38; this.evadeWait = 1.5; this.guard = .34; this.walkHeading = travel
        this.strike = 0; this.pendingStrike = null; sound.play('step')
      }
      if (norm > .014 && this.evade === 0) this.walkHeading = travel
      const targetSpeed = Math.min(1, norm) * (this.swimming ? (input.sprint ? 5.72 : 3.64)*(p.flags.includes('path-deep-breath')?1.2:1) : input.sprint ? 8.83 : 5.16)
      this.walkSpeed += (targetSpeed - this.walkSpeed) * (1 - Math.exp(-dt * (this.swimming ? 3.8 : 10)))
      if (this.walkSpeed > .03 || this.evade > 0) {
        speed = this.evade > 0 ? 11.4 : this.walkSpeed
        const step = Math.ceil((dt * speed) / 0.29) || 1
        for (let j = 0; j < step; j++)
          moveOnLand(
            land,
            p,
            (Math.sin(this.walkHeading) * dt * speed) / step,
            (-Math.cos(this.walkHeading) * dt * speed) / step,
            0.264,
            this.height,
          )
        if (this.strike <= 0.08) this.facing += angleDelta(this.facing, travel) * clamp(14 * dt)
        floor = land.floor(p)
      }
      this.vertical -= 9.81 * dt
      this.height += this.vertical * dt
      const minHeight = Math.max(floor, -1.147 + seaLevel(p.x,p.z,t))
      if (this.height < minHeight) {
        this.height = minHeight
        this.vertical = 0
      }
      this.swimming = floor < -0.91 && this.height < -0.87
      this.air = clamp(this.height - minHeight)
      this.stepTimer -= dt
      if (this.swimming !== wasSwimming && dt > 0) {
        sound.play('water')
        this.fx.scatter(new T.Vector3(p.x, 0.143, p.z), 26, 1.92, 0xeaffff)
      }
      if (this.stepTimer <= 0 && speed > 0 && this.air < 0.13) {
        this.stepTimer = Math.max(0.18, 1.36 / speed)
        if (floor < 0.15) {
          this.fx.ring(new T.Vector3(p.x, 0.119, p.z), 1.17, 0.707)
          sound.play('water')
        } else {
          sound.play('step')
          if (input.sprint)
            this.fx.scatter(new T.Vector3(p.x, this.height + 0.04, p.z), 4, 0.582, 0xb7986d, 0.102, 0.46)
        }
      }
      if ((site !== this.activeSite || site !== p.home) && floor > 0 && distance(p,towns[site])<104) {
        this.activeSite = site
        p.home = site
        if (!p.visited.includes(site)) p.visited.push(site)
        this.say(towns[site].name, towns[site].title, 'chapter', 2.8)
        sound.play('bell')
      }
      actor.position.set(p.x, this.height, p.z)
    }
    if(p.flags.includes('race-accepted') && !p.flags.includes('first-catch-finished') && this.fleet.current?.kind==='canoe'){
      const i=raceIndex(p)
      if(i<raceGates.length && distance(p,raceGates[i])<8){p.flags.push(`reef-gate:${i}`);sound.play('bell');if(i===raceGates.length-1){p.flags.push('first-catch-finished');this.say('First Catch','Sairo laughs across the water. Then Liani points to the horizon: red sails.','chapter',7)}else this.say('Reef marker',`${i+1} of 4 gates passed. Follow the next bearing.`);this.save()}
    }
    if(!p.finished && p.flags.includes('vault-freed') && p.flags.some(f=>f.startsWith('ibarra-')) && p.shrines[6] && freed(p)===towns.length){p.finished=true;this.winDelay=2.1;this.save()}
    const boatPos = this.fleet.animate(t)
    if (this.fleet.current) actor.position.copy(boatPos)
    this.prompt = this.interaction(land)
    if (this.input.take('interact')) {
      if (this.prompt) {
        this.prompt.act()
        this.prompt = undefined
        this.save()
      } else
        this.say(
          'Explore the shore',
          'Approach a villager, fruit stall, sun stone or boat to interact.',
          'notice',
          2.89,
        )
    }
    if (this.input.take('cast') && this.strike === 0 && !this.surge && !this.evade) {
      this.strike = p.gear === 'bow' ? 0.85 : p.gear === 'club' ? 0.72 : 0.468
      this.pendingStrike={gear:p.gear,delay:p.gear==='bow'?.39:p.gear==='club'?.25:.13}
    }
    if(this.pendingStrike && this.pendingStrike.gear!==p.gear)this.pendingStrike=null
    if(this.pendingStrike && (this.pendingStrike.delay-=dt)<=0){
      this.pendingStrike=null
      const start = actor.position.clone()
      start.y += this.swimming ? 1.56 : 1.252
      const aim = this.campaign.cast(start)
      if (!this.fleet.current) this.facing = aim
      this.shake = 0.029
      sound.play('cast')
    }
    if (this.input.take('sun') && this.charge <= 0) {
      this.charge = sunCycle
      this.guard = 2.46
      this.surge = 0.65
      this.campaign.sunburst(actor.position)
      this.shake = 0.077
      sound.play('burst')
    }
    if (p.pin && distance(p, pinPosition(p.pin)) < 4.36) p.pin = null
    actor.rotation.y = -this.facing
    actor.rotation.z = this.evade > 0 ? -Math.sin((1-this.evade/.38)*Math.PI)*.38 : 0
    this.player.pose(dt, t, speed, Math.max(this.strike / (p.gear==='bow'?.85:p.gear==='club'?.72:.468), this.surge / 0.65), {
      weapon: p.gear,
      boat: this.fleet.current?.kind === 'canoe',
      rowing: this.fleet.stroke,
      swim: this.swimming,
      jump: this.air,
      flash: this.hurt * 0.78,
      shield: this.guard > 0,
      toSea: this.height,
    })
    if (!this.swimming && !this.fleet.current)
      this.player.slope(
        land.floor({ x: p.x + 0.5, z: p.z }) - land.floor({ x: p.x - 0.5, z: p.z }),
        land.floor({ x: p.x, z: p.z + 0.5 }) - land.floor({ x: p.x, z: p.z - 0.5 }),
      )
    this.campaign.tick(dt, t, this.input.engaged)
    this.animateWilds(t,p)
    this.animateSpirits(t,p)
    this.animateBirds(t, p.x, p.z)
    this.animateLife(t, p, p.gear)
    this.fx.tick(dt, t, actor.position, p.shrines)
    if (!redraw) return
    this.frameCamera(land, dt)
    this.animateWorld(
      p,
      this.settings.quality === 'Performance' || (this.small && this.settings.quality === 'Auto'),
      this.camera,
    )
    if (t - this.lastHud > 0.12 || !dt) {
      this.lastHud = t
      this.emitHud(site)
    }
  }
  private interaction(land: Island): Prompt | undefined {
    const p = this.journey,
      site = land.site
    const town = towns[site]
    if (this.fleet.current)
      return {
        label: this.fleet.ashore ? 'Go ashore' : 'Disembark',
        act: () => {
          this.fleet.disembark()
          this.height = Math.max(land.floor(p), -0.82)
          this.facing = p.yaw
          this.pitch = 0.153
          this.player.root.position.set(p.x, this.height, p.z)
          this.cue = null
        },
      }
    const isle=wildAt(p.x,p.z)
    if(isle && !isle.skerry && this.height>.05){
      if(!p.flags.includes(`landfall:${isle.id}`)){p.flags.push(`landfall:${isle.id}`);this.say(isle.name,'Wild island discovered. Search the eastern slope for lost flotilla cargo.','chapter');this.save()}
      if(!p.flags.includes(`cargo:${isle.id}`)&&distance(p,cargoPoint(isle.id))<3.4)return {label:'Recover lost flotilla cargo',act:()=>{p.flags.push(`cargo:${isle.id}`);p.pack.cord+=2;p.pack.guava++;p.pack.sunstone++;if(p.wildPin===isle.id)p.wildPin=null;sound.play('clear');this.say(isle.name,isle.note+' Cargo recovered: 2 cord, 1 guava, 1 sunstone.','chapter',7)}}
    }
    for(const spirit of spiritEncounters)if(site===spirit.site&&!p.flags.includes(spirit.id)&&distance(p,spirit.point)<6.5)return {label:`Listen to ${spirit.name}`,act:()=>{p.flags.push(spirit.id);this.fx.ring(this.player.root.position,8,1.3,0x89ccb6);this.say(spirit.name,spirit.text,'chapter',8);sound.play('clear')}}
    if (site === 2 && !p.spirit && distance(p, world(2, 71, town.dock + 5)) < 8.4) {
      return {
        label: 'Commune with reef guardian',
        act: () => {
          p.spirit = true
          this.fx.ring(this.player.root.position, 12, 1.7, 0x73e8ca)
          sound.play('clear')
          this.say(
            'The reef guardian',
            'The keeper answers. Your encounter is recorded in the journal.',
            'chapter',
          )
        },
      }
    }
    if (distance(p, world(site, town.fire[0] - 2.5, town.fire[1] + 1.8)) < 2.6)
      return { label: 'Open camp cache', act: () => this.callbacks.event('cache') }
    const i = this.fleet.nearby(p)
    if (i >= 0) {
      const boat = p.boats[i],
        big = boat.kind === 'caravel'
      return {
        label: big
          ? boat.taken
            ? 'Pilot caravel'
            : 'Seize caravel'
          : boat.kind === 'launch'
            ? 'Take landing boat'
            : 'Board canoe',
        act: () => {
          this.fleet.board(i)
          this.player.root.position.copy(this.fleet.animate(this.clock.value))
          this.pitch = big ? 0.43 : 0.265
          this.say(
            big ? 'Caravel under command' : 'At the helm',
            'Steer toward a village. Follow the compass or open the map.',
          )
        },
      }
    }
    if (site === 5 && distance(p, pinPosition({ site, kind: 'shrine' })) < 12 && !p.flags.includes('vault-freed')) return { label: 'Descend into the Star Vault', act: () => this.callbacks.event('temple') }
    if (distance(p, pinPosition({ site, kind: 'shrine' })) < 3.13 && this.height > 6)
      return {
        label: p.shrines[site] ? 'Rest at sun stone' : 'Awaken sun stone',
        act: () => {
          const fresh = !p.shrines[site]
          p.shrines[site] = true
          if (fresh) p.pack.sunstone++
          p.hp = maxHp(p)
          this.charge = 0
          sound.play('clear')
          this.fx.scatter(this.player.root.position, 98, 4, 0xffbf4f, 0.174, 1.66, 1.55)
          this.say(
            fresh ? 'Sun stone awakened' : 'Strength restored',
            fresh ? 'Maximum health increased by 20. Sunburst restored.' : 'Health and Sunburst restored.',
            'chapter',
          )
        },
      }
    if (distance(p, world(site, town.stall[0], town.stall[1])) < 3.6)
      return {
        label: 'Gather fresh guava',
        act: () => {
          p.hp = Math.min(maxHp(p), p.hp + 30)
          p.pack.guava++
          p.gathered++
          this.say('Fresh guava', 'One guava added to your pack. Vitality refreshed.')
          sound.play('bell')
        },
      }
    const friend = this.campaign.neighbor()
    if (friend) {
      const name = friend.elder ? town.elder : (friend.trade ?? 'Coast defender')
      return {
        label: `Talk to ${name}`,
        act: () => {
          if(name==='Sairo'){ this.callbacks.event('race'); return }
          if (friend.elder) { this.callbacks.event('dialogue'); return }
          sound.play('select')
          const stories: Record<string, string> = {
            Boatbuilder:
              'From one trunk, a canoe. A little care with the grain, and it will carry a whole family between islands.',
            'Cotton weaver':
              'The harbor always needs cord. Keep three coils in your camp cache, and the next crossing will be easier.',
            'Harbor keeper':
              'Once you have walked a shore, its harbor is marked on your atlas. You can return without making the crossing again.',
            Fisher: 'Watch the shallows off Itabo. The reef keeper glimmers just beyond the pier.',
          }
          this.say(name, stories[name] ?? (isFree(p, site) ? town.after : town.advice), 'talk', 6.1)
        },
      }
    }
    return undefined
  }
  private frameCamera(land: Island, dt: number) {
    const p = this.journey,
      cam = this.camera,
      onBoat = !!this.fleet.current
    const big = this.fleet.large,
      first = this.input.firstPerson && !onBoat
    const pitch = onBoat ? clamp(this.pitch, big ? 0.222 : 0.097, 1.12) : this.pitch
    this.focus.set(
      p.x,
      onBoat ? (big ? 6.24 : 1.39) : this.height + (first ? 1.63 : this.swimming ? 1.64 : 1.38),
      p.z,
    )
    const shoulder = first || onBoat ? 0 : 0.614 * clamp(cam.aspect, 0.54, 1)
    this.focus.x += Math.cos(p.yaw) * shoulder
    this.focus.z += Math.sin(p.yaw) * shoulder
    this.direction.set(
      Math.sin(p.yaw) * Math.cos(pitch),
      -Math.sin(pitch),
      -Math.cos(p.yaw) * Math.cos(pitch),
    )
    const zoom = onBoat ? (big ? 37.1 : 9.86) : 3.275
    cam.position
      .copy(this.focus)
      .addScaledVector(this.direction, first ? 0.084 : -zoom * (cam.aspect < 1 ? 1.29 : 1))
    const cameraClear = first || onBoat ? 1 : avoidCamera(land, this.focus, cam.position)
    if (cameraClear <= 0.12) {
      cam.position.set(p.x, this.height + 1.598, p.z)
      this.player.root.visible = false
    } else this.player.root.visible = !first
    if (this.shake > 0.001) {
      cam.position.x += Math.sin(this.clock.value * 57) * this.shake
      cam.position.y += Math.cos(this.clock.value * 74) * this.shake
      this.shake *= Math.exp(-dt * 12)
    }
    cam.rotation.order = 'YXZ'
    cam.rotation.set(-pitch, -p.yaw, 0)
    cam.fov = mix(cam.fov, first ? 73 : onBoat ? 63 : cam.aspect < 1 ? 67 : 58, dt ? clamp(dt * 7) : 1)
    cam.updateProjectionMatrix()
    cam.updateMatrixWorld()
  }
  private emitHud(site: number) {
    const p = this.journey,
      isOcean = distance(p, towns[site]) > 84
    const danger = this.campaign.target(24, true)
    const closest = this.campaign.target(68, true)
    const secured = freed(p)
    let target: Point, label: string
    if(p.flags.includes('race-accepted') && !p.flags.includes('first-catch-finished') && p.tracked==='first-catch'){const n=Math.min(3,raceIndex(p)); target=this.fleet.current?raceGates[n]:world(0,74,towns[0].dock+4.61);label=this.fleet.current?`Reef gate ${n+1} / 4`:'Board your festival canoe'} else if(p.wildPin!=null && wildSites[p.wildPin]){target=cargoPoint(p.wildPin);label=wildSites[p.wildPin].name+' cargo'} else if (p.pin) {
      target = pinPosition(p.pin)
      label =
        towns[p.pin.site].name +
        (p.pin.kind === 'shrine' ? ' sun court' : p.pin.kind === 'pier' ? ' pier' : '')
    } else if (['rising-tide','first-catch'].includes(p.tracked) && !p.elders.includes(0)) {
      const [x, z] = towns[0].fire
      target = world(0, x + 2.42, z - 1.3)
      label = 'Speak with Iri'
    } else if(['rising-tide','first-catch'].includes(p.tracked) && p.gathered<3){target=world(0,towns[0].stall[0],towns[0].stall[1]);label='Gather festival guavas'
    } else if(p.tracked==='first-catch' && !p.flags.includes('race-accepted')){target=world(0,62,towns[0].dock-3);label='Meet Sairo at the pier'
    } else if(p.tracked==='lost-flotilla' && wildSites.some(w=>!p.flags.includes(`cargo:${w.id}`))){const w=wildSites.filter(w=>!p.flags.includes(`cargo:${w.id}`)).sort((a,b)=>distance(p,a)-distance(p,b))[0];target=cargoPoint(w.id);label=w.name+' cargo'
    } else if (p.tracked === 'harbor-stores' && !p.claimed.includes('harbor-stores')) {
      const camp = towns[p.home]
      target = world(p.home, camp.fire[0] - 2.5, camp.fire[1] + 1.8)
      label = 'Camp cache'
    } else if (p.tracked === 'reef-keeper' && !p.spirit) {
      target = world(2, 71, towns[2].dock + 5)
      label = 'Reef guardian'
    } else if (p.tracked === 'sun-keepers' && p.shrines.includes(false)) {
      const next = p.shrines.indexOf(false)
      target = pinPosition({ site: next, kind: 'shrine' })
      label = `${towns[next].name} sun court`
    } else if (p.tracked === 'blue-water' && p.visited.length < towns.length) {
      const next = towns.findIndex((_, i) => !p.visited.includes(i))
      target = pinPosition({ site: next, kind: 'pier' })
      label = `${towns[next].name} pier`
    } else if (closest) {
      target = closest.pos
      label = closest.captain ? captains[closest.site] : 'Landing party'
    } else if (
      isFree(p, site) &&
      !isOcean &&
      !this.fleet.current &&
      secured < towns.length &&
      !this.swimming
    ) {
      target = p.boats.reduce((a, b) => (distance(a, p) < distance(b, p) ? a : b))
      label = 'Board a vessel'
    } else {
      let next = 0,
        best = Infinity
      towns.forEach((_, i) => {
        const d = distance(p, pinPosition({ site: i, kind: 'town' }))
        if (d < best && (!isFree(p, i) || secured === towns.length)) {
          next = i
          best = d
        }
      })
      target = pinPosition({ site: next, kind: 'town' })
      label = towns[next].name
    }
    const count = p.defeated[site]
    const wave = count < towns[site].waves[0] ? 1 : 2
    sound.situation(true, !!danger)
    this.callbacks.hud({
      fps: this.fps,
      site,
      ocean: isOcean,
      health: p.hp,
      max: maxHp(p),
      ready: 1 - this.charge / sunCycle,
      wave,
      remaining: total(site) - count,
      secured,
      prompt: this.prompt?.label ?? '',
      cue: this.cue,
      yaw: p.yaw,
      boat: this.fleet.current?.kind,
      swim: this.swimming,
      target: label,
      range: Math.round(distance(target, p)),
      angle: angleDelta(p.yaw, bearing(p, target)),
      danger: this.hurt,
      inRange: !!this.campaign.target(26),
      threats: this.campaign.markers(this.camera),
    })
  }
}
