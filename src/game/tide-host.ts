import * as T from 'three'
import { SharedWorld } from './shared-world'
import { Simulation, type Overlay } from './simulation'
import { Input, type Control } from './input'
import { createCast } from './actors'
import { makeFX } from './particles'
import { makeWake } from './sea'
import { createLootBeams } from './loot-beam'
import { buildCourt, type Court } from './sanctum'
import { buildChamber } from './temple'
import { creatureGate, modelsOf, SPECIES } from './bestiary'
import { CreatureActor, requestCreature } from './creatures'
import { fieldJourney } from './field'
import { fresh, maxHp, maxSpirit, maxStamina, target } from './journey'
import { cutGrass, touch } from './foliage'
import { clamp, dist, ground, step, type Point } from './world'
import { isScenario, type LabQuality, type ScenarioId } from '@/lib/trials'
import type { Frame, ScreenMarker } from './engine'
import { rollItem, SLOTS, type Rarity } from './items'
import { uiRendererStats } from './ui-renderer'
import { rand } from './world'

export type SlotView = {
  slot: number
  mode: string
  quality: LabQuality
  width: number
  height: number
  frame: Frame
  hp: number
  maxHp: number
  stamina: number
  maxStamina: number
  spirit: number
  maxSpirit: number
  region: string
  notice: string
  objective: string
  distance: number | null
  inBattle: boolean
  panel: Overlay | null
  frameSeq: number
  lastRenderMs: number
  pos: { x: number; y: number; z: number }
}

type VirtualInput = Input & { x: number; z: number; spin: number; pitch: number; wheel: number }
/** Headless programmatic Input — zero global window listeners so N slots never fight over keyboard/mouse. */
function makeVirtualInput(): VirtualInput {
  const keys = new Set<Control>()
  const press = new Set<Control>()
  const release = new Set<Control>()
  const input = {
    x: 0,
    z: 0,
    spin: 0,
    pitch: 0,
    wheel: 0,
    equip: -1,
    zone: 'top' as const,
    flick: { x: 0, z: 0 },
    keys,
    press,
    release,
    enabled: () => true,
    holding: (k: Control) => keys.has(k),
    hit: (k: Control) => press.delete(k),
    lifted: (k: Control) => release.delete(k),
    down: (k: Control) => {
      if (!keys.has(k)) press.add(k)
      keys.add(k)
    },
    up: (k: Control) => {
      keys.delete(k)
      release.add(k)
    },
    thumb: (dx: number, dz: number) => {
      input.flick.x = dx
      input.flick.z = dz
    },
    tick: () => {},
    reset: () => {
      keys.clear()
      press.clear()
      release.clear()
      input.x = input.z = input.spin = input.pitch = input.wheel = 0
    },
    clean: () => {
      press.clear()
      release.clear()
    },
    dispose: () => {},
  }
  return input as unknown as VirtualInput
}

export class SlotRuntime {
  readonly slot: number
  readonly world: SharedWorld
  readonly slotGroup = new T.Group()
  readonly eye = new T.PerspectiveCamera(55, 16 / 9, 0.046, 1300)
  mode: string = 'duel'
  quality: LabQuality = 'Balanced'
  width = 1280
  height = 720
  sim!: Simulation
  input!: VirtualInput
  panel: Overlay | null = null
  frameSeq = 0
  lastRenderMs = 0
  errors: string[] = []
  displayCanvas: HTMLCanvasElement | null = null
  rootEl: HTMLElement | null = null
  private ctx2d: CanvasRenderingContext2D | null = null
  private cast: ReturnType<typeof createCast> | null = null
  private effects: ReturnType<typeof makeFX> | null = null
  private beams: ReturnType<typeof createLootBeams> | null = null
  private courtFx: Court | null = null
  private cave: ReturnType<typeof buildChamber> | null = null
  // Each slot owns its water state (keels, wake trail, impact rings); renderSlot copies it into the one shared ocean shader.
  private keels = Array.from({ length: 4 }, () => new T.Vector4(3000, 3000, 0, 0))
  private wake: ReturnType<typeof makeWake>
  private wakeBoats: { x: number; z: number }[] = []
  private foeBoats = () => {
    this.wakeBoats.length = 0
    for (const m of this.sim.combat.live) if (m.boat) this.wakeBoats.push(m)
    return this.wakeBoats
  }
  private anchor = new T.Vector3()
  private lookAhead = new T.Vector3()
  private _tmpV1 = new T.Vector3()
  private _tmpV2 = new T.Vector3()
  private _ray = new T.Vector3()
  private camRoll = 0
  private camTrauma = 0
  private locked = false
  private underwaterBlend = 0
  private impactBlend = 0
  private onChange?: (view: SlotView) => void
  private lastFrame: Frame = { labels: [], fps: 0 }
  private active = false

  constructor(slot: number, world: SharedWorld, onChange?: (view: SlotView) => void) {
    this.slot = slot
    this.world = world
    this.onChange = onChange
    this.wake = makeWake(world.compact)
    this.slotGroup.visible = false
    this.slotGroup.name = `tide-slot-${slot}`
    this.world.scene.add(this.slotGroup)
  }

  attachDom(canvas: HTMLCanvasElement | null, root: HTMLElement | null) {
    this.displayCanvas = canvas
    this.rootEl = root
    this.ctx2d = canvas ? canvas.getContext('2d') : null
  }

  open(opts: {
    mode?: string
    quality?: LabQuality
    width?: number
    height?: number
    pos?: [number, number]
    hour?: number
    weather?: string
    seedArmory?: boolean
  }) {
    this.clearGroup()
    this.wake = makeWake(this.world.compact)
    this.mode = opts.mode || 'duel'
    this.quality = opts.quality || 'Balanced'
    this.width = opts.width || 1280
    this.height = opts.height || 720
    this.panel = null
    this.locked = false
    this.underwaterBlend = 0
    this.impactBlend = 0
    this.camRoll = 0
    this.camTrauma = 0
    this.errors = []

    const j = isScenario(this.mode) ? fieldJourney(this.mode as ScenarioId, this.quality) : fresh()
    j.settings.quality = this.quality
    if (opts.seedArmory) {
      j.level = Math.max(j.level, 25)
      const rng = rand(4060 + this.slot * 97)
      const rarities: Rarity[] = ['legendary', 'rare', 'unique', 'set', 'magic']
      SLOTS.forEach((sl, idx) => {
        const it = rollItem({ ilvl: 25, slot: sl, kind: 'boss', magicFind: 1, rng, forceRarity: rarities[idx % rarities.length] })
        if (it) j.equipped[sl] = it
      })
      for (let k = 0; k < 10; k++) {
        const sl = SLOTS[k % SLOTS.length]
        const it = rollItem({ ilvl: 25, slot: sl, kind: 'elite', magicFind: 1, rng, forceRarity: rarities[(k + 1) % rarities.length] })
        if (it) j.stash.push(it)
      }
      j.inventory.tide_stone = (j.inventory.tide_stone || 0) + 50
      j.inventory.coral_shard = (j.inventory.coral_shard || 0) + 25
    }
    if (opts.pos) {
      j.x = opts.pos[0]
      j.z = opts.pos[1]
    }
    if (typeof opts.hour === 'number') j.hour = opts.hour

    this.input = makeVirtualInput()
    this.sim = new Simulation(
      j,
      this.input,
      (overlay) => {
        this.panel = overlay
        this.emitView()
      },
      isScenario(this.mode) ? (this.mode as ScenarioId) : undefined,
    )
    if (opts.weather) this.sim.weather = opts.weather as typeof this.sim.weather
    this.sim.paused = false
    this.sim.time = Math.max(0, j.playtimeMs / 1000)
    // Keep parallel slots 100% isolated from shared browser localStorage
    this.sim.store = () => true

    this.effects = makeFX(this.slotGroup as unknown as T.Scene, this.world.compact)
    this.beams = createLootBeams(this.slotGroup as unknown as T.Scene)
    this.cast = createCast(this.slotGroup as unknown as T.Scene, this.world.assets, this.world.compact)
    if (this.sim.field?.clearing) {
      const fast = this.world.compact || this.quality === 'Performance'
      this.courtFx = buildCourt(
        this.slotGroup as unknown as T.Scene,
        this.sim.field.clearing,
        this.world.assets.textures as unknown as Record<string, T.Texture>,
        this.world.assets.court,
        fast,
      )
    }

    this.sim.emit = (e) => {
      this.effects?.pulse(e)
      if ((e.kind === 'wave' || e.kind === 'spray') && e.color !== 0xcbebec && (ground(e.p) < -0.4 || this.sim.swimming)) {
        this.wake.ripple(e.p.x, e.p.z, this.sim.time, 0.35 + e.radius * 0.04)
      }
    }
    this.sim.cut = (p) => cutGrass(p.x, p.z, this.sim.time)

    // Wire creature gate to shared renderer compileAsync
    const warm = new Map<string, 'loading' | 'ready'>()
    creatureGate.check = (names) => {
      let state: 'ready' | 'loading' = 'ready'
      for (const id of modelsOf(names)) {
        const m = requestCreature(id, this.world.assets.compact)
        if (m === 'failed') return 'failed'
        if (m === 'loading') state = 'loading'
        else if (warm.get(id) !== 'ready') {
          state = 'loading'
          if (!warm.has(id)) {
            warm.set(id, 'loading')
            const probe = new CreatureActor(m)
            this.world.gl.compileAsync(probe.root, this.eye, this.world.scene).catch(() => undefined).finally(() => warm.set(id, 'ready'))
          }
        }
      }
      return state
    }

    if (this.displayCanvas) {
      this.displayCanvas.width = this.width
      this.displayCanvas.height = this.height
    }
    this.eye.aspect = this.width / Math.max(1, this.height)
    this.eye.updateProjectionMatrix()

    this.active = true
    this.world.ensureBiomes(this.sim, this.eye, this.quality)
    this.step(2, 1 / 60, true)
    return this.snapshot()
  }

  private clearGroup() {
    const mats = new Set<T.Material>()
    this.slotGroup.traverse((o) => {
      if (o instanceof T.Mesh || o instanceof T.Points || o instanceof T.Sprite || o instanceof T.Line) {
        if (o.geometry && !o.geometry.userData?.sharedAsset) o.geometry.dispose()
        if (Array.isArray(o.material)) o.material.forEach((m) => { if (!m.userData?.sharedAsset) mats.add(m) })
        else if (o.material && !o.material.userData?.sharedAsset) mats.add(o.material)
        if (o instanceof T.InstancedMesh && !o.userData?.sharedAsset) o.dispose()
      }
    })
    mats.forEach((m) => m.dispose())
    while (this.slotGroup.children.length > 0) {
      this.slotGroup.remove(this.slotGroup.children[0])
    }
    this.cast = null
    this.effects = null
    this.beams = null
    this.courtFx = null
    this.cave = null
    this.active = false
  }

  release() {
    this.clearGroup()
    this.panel = null
    this.emitView()
  }

  private updateCamera(dt: number) {
    const s = this.sim
    const j = s.j
    const eye = this.eye
    const rad = j.yaw - (s.sailing && j.aboard >= 4 && !s.first ? 0.28 : 0)
    const pitch = s.diving ? clamp(s.pitch, -0.5, 0.24) : s.pitch
    const aboard = s.sailing
    const swim = s.swimming
    const big = aboard && j.aboard >= 4
    const person = s.first
    const viewHeight = person ? 1.6 : big ? 6.8 : aboard ? 1.94 : swim ? (s.diving ? 0.62 : 1.16) : s.crouch ? 1.02 : 1.32

    const aheadAmt = person || aboard ? 0 : clamp(s.speed * 0.085, 0, 0.65)
    const targetAhead = this._tmpV1.set(Math.sin(s.facing) * aheadAmt, 0, -Math.cos(s.facing) * aheadAmt)
    if (s.inBattle && !aboard && !person) {
      const foe = s.combat.nearest
      if (foe && dist(j, foe) < 12) {
        targetAhead.x += (foe.x - j.x) * 0.14
        targetAhead.z += (foe.z - j.z) * 0.14
      }
    }
    this.lookAhead.lerp(targetAhead, clamp(1 - Math.exp(-dt * 5.5)))

    const aim = this._tmpV2.set(j.x + this.lookAhead.x, s.y + viewHeight, j.z + this.lookAhead.z)
    if (!this.locked || this.anchor.distanceTo(aim) > 7) {
      this.anchor.copy(aim)
      this.locked = true
    }
    this.anchor.lerp(aim, person ? 1 : clamp(1 - Math.exp(-dt * 18)))

    let d = person ? 0.036 : big ? 43 : aboard ? 8.6 : swim ? 4.65 : s.inBattle ? 5.35 : 4.05
    if (!person) {
      for (let k = 0.61; k < d; k += 0.31) {
        const p = step(j, rad + Math.PI, k * Math.cos(pitch))
        const y = this.anchor.y + Math.sin(pitch) * k
        if (s.below ? Math.abs(p.x) > 7.39 || p.z < -56 || p.z > 7 : ground(p) > y - 0.29) {
          d = Math.max(0.76, k - 0.48)
          break
        }
      }
    }
    const pan = person ? 0 : big ? 2.1 : aboard ? 0 : s.inBattle && !swim ? 0.78 : 0.34
    this.camTrauma = Math.max(this.camTrauma * Math.exp(-dt * 7.5), s.shake)
    eye.position.set(
      this.anchor.x - Math.sin(rad) * d * Math.cos(pitch) + pan * Math.cos(rad),
      this.anchor.y + Math.sin(pitch) * d,
      this.anchor.z + Math.cos(rad) * d * Math.cos(pitch) + pan * Math.sin(rad),
    )
    if (!s.below && !s.diving) eye.position.y = Math.max(s.surface(j) + 0.24, eye.position.y)
    eye.rotation.set(-pitch, -rad, this.camRoll, 'YXZ')
    const fov = person ? 69 : this.width < this.height ? 68 : 53
    if (Math.abs(eye.fov - fov) > 1e-4) {
      eye.fov = fov
      eye.updateProjectionMatrix()
    }
    eye.updateMatrixWorld()
  }

  step(frames: number, dt = 1 / 60, doRender = true) {
    if (!this.active) return this.snapshot()
    const n = Math.max(1, Math.min(600, Math.round(frames)))
    for (let i = 0; i < n; i++) {
      this.sim.update(dt)
      this.sim.input.clean()
      this.effects?.tick(this.sim, dt)
      this.wake.sample(this.sim.time, this.sim.j.x, this.sim.j.z, this.sim.sailing ? this.sim.speed : 0, this.foeBoats)
    }
    this.updateCamera(dt * n)
    if (!this.sim.below) {
      touch.hero.set(this.sim.j.x, this.sim.y, this.sim.j.z, this.sim.sailing || this.sim.swimming ? 0 : 1.2)
    } else if (!this.cave) {
      this.cave = buildChamber(this.slotGroup as unknown as T.Scene, this.world.assets, this.world.compact)
    }
    if (this.cave) {
      this.cave.hall.visible = this.sim.below
      if (this.sim.below) this.cave.update(this.sim)
    }
    this.cast?.(this.sim, dt * n, this.keels)
    this.courtFx?.update(this.sim.time)
    this.beams?.sync(this.sim.groundItems)
    if (doRender) this.render()
    return this.snapshot()
  }

  render() {
    if (!this.active) return 0
    // Skip re-rendering the 3D world behind opaque full-screen panels (e.g., Inventory/Atlas/Journal).
    if (this.panel && ['inventory', 'atlas', 'journal', 'settings', 'codex', 'controls', 'credits', 'backup'].includes(this.panel.type)) {
      this.emitView()
      return 0
    }
    this.world.ensureBiomes(this.sim, this.eye, this.quality)
    const water = !this.sim.below && this.sim.diving && this.eye.position.y < this.sim.surface({ x: this.eye.position.x, z: this.eye.position.z }) - 0.051
    this.underwaterBlend = water ? 1 : 0
    this.impactBlend = clamp(this.sim.combat.flash * 2.2 + this.sim.combat.impact * 8.0, 0, 1)
    const ms = this.world.renderSlot(
      this.sim,
      this.eye,
      this.slotGroup,
      this.width,
      this.height,
      this.quality,
      this.underwaterBlend,
      this.impactBlend,
      this.keels,
      this.wake,
    )
    this.lastRenderMs = +ms.toFixed(2)
    if (this.displayCanvas && this.ctx2d) {
      if (this.displayCanvas.width !== this.width || this.displayCanvas.height !== this.height) {
        this.displayCanvas.width = this.width
        this.displayCanvas.height = this.height
      }
      this.ctx2d.drawImage(this.world.canvas, 0, 0, this.width, this.height)
    }
    this.frameSeq++
    this.computeFrame()
    this.emitView()
    return ms
  }

  project(p: Point, h: number): ScreenMarker {
    const q = this._ray.set(p.x, h, p.z).project(this.eye)
    return {
      x: (q.x + 1) * 0.5,
      y: (1 - q.y) * 0.5,
      visible: q.z > -1 && q.z < 1 && Math.abs(q.x) < 0.97 && Math.abs(q.y) < 0.95,
      d: Math.round(dist(p, this.sim.j)),
    }
  }

  private computeFrame() {
    const s = this.sim
    const j = s.j
    const c = s.combat
    const t = target(j)
    const frame: Frame = { fps: this.lastRenderMs > 0 ? Math.round(1000 / this.lastRenderMs) : 0, labels: [] }
    if (t) {
      frame.marker = this.project(t, Math.max(0.01, s.floor(t)) + 2.06)
    }
    for (const m of c.live) {
      const sp = SPECIES[m.name]
      const q = this.project(m, Math.max(-0.14, s.floor(m)) + (m.boat ? 7 : m.boss ? 2.62 : sp?.creature ? (sp.tellY ?? 0.7) + 0.55 : 2.02))
      if (q.visible) {
        frame.labels.push({
          ...q,
          name: m.name,
          danger: true,
          health: m.hp / m.max,
          warning: m.wind > 0,
          heavy: m.heavy,
          poise: clamp(m.poise / (m.boss ? 100 : 60)),
          stunned: m.staggered > 0,
        })
      }
    }
    this.lastFrame = frame
  }

  private emitView() {
    if (!this.onChange || !this.active) return
    const s = this.sim
    const j = s.j
    const prospect = s.field?.goal
    this.onChange({
      slot: this.slot,
      mode: this.mode,
      quality: this.quality,
      width: this.width,
      height: this.height,
      frame: this.lastFrame,
      hp: clamp(j.hp / maxHp(j)),
      maxHp: maxHp(j),
      stamina: clamp(j.stamina / maxStamina(j)),
      maxStamina: maxStamina(j),
      spirit: clamp(j.spirit / maxSpirit(j)),
      maxSpirit: maxSpirit(j),
      region: s.landName,
      notice: s.notice.time > 0 ? s.notice.title : '',
      objective: prospect?.label ?? '',
      distance: prospect ? Math.round(dist(j, prospect)) : null,
      inBattle: s.inBattle,
      panel: this.panel,
      frameSeq: this.frameSeq,
      lastRenderMs: this.lastRenderMs,
      pos: { x: +j.x.toFixed(2), y: +s.y.toFixed(2), z: +j.z.toFixed(2) },
    })
  }

  async encodeShot(format: 'jpeg' | 'png', quality: number): Promise<Uint8Array> {
    if (this.frameSeq === 0) this.render()
    const mime = format === 'png' ? 'image/png' : 'image/jpeg'
    const q = format === 'jpeg' ? clamp(quality / 100, 0.1, 1) : undefined
    const canvas = this.displayCanvas ?? this.world.canvas
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, q))
    if (!blob) throw new Error('canvas.toBlob returned null')
    return new Uint8Array(await blob.arrayBuffer())
  }

  domRect() {
    const el = this.rootEl ?? this.displayCanvas
    if (!el) return { x: 0, y: 0, width: 0, height: 0 }
    const r = el.getBoundingClientRect()
    return {
      x: Math.max(0, Math.round(r.left + window.scrollX)),
      y: Math.max(0, Math.round(r.top + window.scrollY)),
      width: Math.round(r.width),
      height: Math.round(r.height),
    }
  }

  snapshot() {
    if (!this.active) {
      return { slot: this.slot, active: false, mode: this.mode, quality: this.quality, frameSeq: this.frameSeq }
    }
    const s = this.sim
    const j = s.j
    return {
      slot: this.slot,
      active: true,
      mode: this.mode,
      quality: this.quality,
      width: this.width,
      height: this.height,
      pos: [+j.x.toFixed(2), +s.y.toFixed(2), +j.z.toFixed(2)],
      yaw: +j.yaw.toFixed(3),
      pitch: +s.pitch.toFixed(3),
      hp: Math.round(j.hp),
      maxHp: Math.round(maxHp(j)),
      stamina: Math.round(j.stamina),
      spirit: Math.round(j.spirit),
      inBattle: s.inBattle,
      mobs: s.combat.live.length,
      landName: s.landName,
      sailing: s.sailing,
      swimming: s.swimming,
      panel: this.panel?.type ?? null,
      notice: s.notice.time > 0 ? s.notice.title : '',
      frameSeq: this.frameSeq,
      lastRenderMs: this.lastRenderMs,
      gl: this.world.glInfo(),
      ui: uiRendererStats(),
      errors: this.errors.slice(-10),
    }
  }
}

export class TideHost {
  readonly world: SharedWorld
  readonly slots: SlotRuntime[]
  private ws: WebSocket | null = null
  private disposed = false

  constructor(world: SharedWorld, slotCount: number, onSlotChange: (view: SlotView) => void) {
    this.world = world
    this.slots = Array.from({ length: slotCount }, (_, i) => new SlotRuntime(i, world, onSlotChange))
  }

  connect(wsUrl: string) {
    const ws = new WebSocket(wsUrl)
    ws.binaryType = 'arraybuffer'
    this.ws = ws
    ws.onopen = () => {
      ws.send(
        JSON.stringify({
          type: 'HELLO',
          gpu: this.world.gpuRenderer,
          vendor: this.world.gpuVendor,
          compact: this.world.compact,
          assetsLoadMs: this.world.assetsLoadMs,
          slots: this.slots.length,
        }),
      )
    }
    ws.onmessage = (ev) => {
      if (typeof ev.data !== 'string') return
      void this.handleMessage(ws, ev.data)
    }
    ws.onclose = () => {
      if (!this.disposed) {
        setTimeout(() => {
          if (!this.disposed) this.connect(wsUrl)
        }, 500)
      }
    }
  }

  private sendBinaryShot(ws: WebSocket, reqId: number, seq: number, bytes: Uint8Array) {
    const pkt = new Uint8Array(12 + bytes.length)
    const dv = new DataView(pkt.buffer)
    dv.setUint32(0, reqId, false)
    // Write 64-bit big-endian seq
    const hi = Math.floor(seq / 0x100000000)
    const lo = seq >>> 0
    dv.setUint32(4, hi, false)
    dv.setUint32(8, lo, false)
    if (bytes.length > 0) pkt.set(bytes, 12)
    ws.send(pkt)
  }

  private async handleMessage(ws: WebSocket, raw: string) {
    let msg: { id: number; slot: number; cmd: string; args?: Record<string, unknown> }
    try {
      msg = JSON.parse(raw)
    } catch {
      return
    }
    const id = msg.id
    const slotIdx = Math.max(0, Math.min(this.slots.length - 1, msg.slot ?? 0))
    const sr = this.slots[slotIdx]
    const args = msg.args ?? {}

    try {
      if (msg.cmd === 'shot') {
        const format = args.format === 'png' ? 'png' : 'jpeg'
        const quality = typeof args.quality === 'number' ? args.quality : 85
        const lastSeq = typeof args.lastSeq === 'number' ? args.lastSeq : 0
        const fresh = Boolean(args.fresh)
        if (!sr.activeOrInit()) {
          sr.open({ mode: 'duel' })
        }
        if (!fresh && lastSeq > 0 && lastSeq === sr.frameSeq) {
          this.sendBinaryShot(ws, id, sr.frameSeq, new Uint8Array(0))
          return
        }
        if (fresh) sr.render()
        const bytes = await sr.encodeShot(format, quality)
        this.sendBinaryShot(ws, id, sr.frameSeq, bytes)
        return
      }

      let data: unknown
      switch (msg.cmd) {
        case 'open':
          data = sr.open({
            mode: typeof args.mode === 'string' ? args.mode : 'duel',
            quality: (typeof args.quality === 'string' ? args.quality : 'Balanced') as LabQuality,
            width: typeof args.width === 'number' ? args.width : 1280,
            height: typeof args.height === 'number' ? args.height : 720,
            pos: Array.isArray(args.pos) && args.pos.length === 2 ? [Number(args.pos[0]), Number(args.pos[1])] : undefined,
            hour: typeof args.hour === 'number' ? args.hour : undefined,
            weather: typeof args.weather === 'string' ? args.weather : undefined,
            seedArmory: Boolean(args.seedArmory),
          })
          break
        case 'step':
          data = sr.step(
            typeof args.frames === 'number' ? args.frames : 1,
            typeof args.dt === 'number' ? args.dt : 1 / 60,
            args.render !== false,
          )
          break
        case 'key': {
          const action = String(args.action || 'tap')
          const ctrl = String(args.control || 'attack') as Control
          if (!sr.activeOrInit()) sr.open({ mode: 'duel' })
          if (action === 'down') sr.input.down(ctrl)
          else if (action === 'up') sr.input.up(ctrl)
          else {
            sr.input.down(ctrl)
            sr.step(2, 1 / 60, false)
            sr.input.up(ctrl)
            sr.step(1, 1 / 60, true)
          }
          data = sr.snapshot()
          break
        }
        case 'move': {
          if (!sr.activeOrInit()) sr.open({ mode: 'duel' })
          sr.input.x = Number(args.x ?? 0)
          sr.input.z = Number(args.z ?? 0)
          const frames = Number(args.frames ?? 10)
          data = sr.step(frames, 1 / 60, true)
          sr.input.x = sr.input.z = 0
          break
        }
        case 'look': {
          if (!sr.activeOrInit()) sr.open({ mode: 'duel' })
          sr.sim.j.yaw = Number(args.yaw ?? sr.sim.j.yaw)
          sr.sim.pitch = Number(args.pitch ?? sr.sim.pitch)
          sr.step(1, 1 / 60, true)
          data = sr.snapshot()
          break
        }
        case 'click': {
          const sel = String(args.selector || '')
          const el = (sr.rootEl ?? document).querySelector(sel) as HTMLElement | null
          if (!el) throw new Error(`selector not found: ${sel}`)
          el.click()
          data = { clicked: sel }
          break
        }
        case 'panel': {
          if (!sr.activeOrInit()) sr.open({ mode: 'duel' })
          const action = String(args.action || 'open')
          const name = String(args.name || 'pause')
          if (action === 'close') {
            sr.panel = null
            sr.sim.paused = false
            sr.render()
          } else {
            sr.panel = { type: name as Overlay['type'] }
            sr.sim.paused = true
            sr.emitViewPublic()
          }
          data = sr.snapshot()
          break
        }
        case 'state':
          data = sr.snapshot()
          break
        case 'rect':
          if (!sr.activeOrInit()) sr.open({ mode: 'duel' })
          sr.render()
          // Wait one compositor frame so 2D canvas blit + React HUD are committed before CDP clip
          await new Promise<void>((res) => requestAnimationFrame(() => requestAnimationFrame(() => res())))
          data = sr.domRect()
          break
        case 'errors':
          data = { errors: sr.errors }
          break
        case 'release':
          sr.release()
          data = { released: slotIdx }
          break
        case 'eval': {
          const expr = String(args.expr || 'null')
          const fn = new Function('slot', 'sim', 'world', 'rootEl', `return (${expr})`)
          data = await fn(sr, sr.sim, this.world, sr.rootEl)
          break
        }
        case 'bench': {
          const frames = Math.max(10, Math.min(600, Number(args.frames ?? 120)))
          const nSlots = Math.max(1, Math.min(this.slots.length, Number(args.slots ?? 1)))
          const activeList: SlotRuntime[] = []
          for (let i = 0; i < nSlots; i++) {
            const s = this.slots[i]
            if (!s.activeOrInit()) s.open({ mode: ['duel', 'sail', 'wilds', 'volcano', 'falls', 'pack', 'muster', 'gauntlet'][i % 8] })
            activeList.push(s)
          }
          // Warmup 5 frames
          for (let i = 0; i < 5; i++) activeList[i % activeList.length].render()
          const glCtx = this.world.gl.getContext()
          glCtx.finish()
          const times: number[] = []
          const tAll = performance.now()
          for (let i = 0; i < frames; i++) {
            const target = activeList[i % activeList.length]
            const t0 = performance.now()
            target.sim.update(1 / 60)
            target.render()
            glCtx.finish()
            times.push(performance.now() - t0)
          }
          const totalMs = performance.now() - tAll
          times.sort((a, b) => a - b)
          const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory
          data = {
            frames,
            slots: activeList.length,
            totalMs: Math.round(totalMs),
            fps: +((frames * 1000) / Math.max(1, totalMs)).toFixed(1),
            p50Ms: +times[Math.floor(times.length * 0.5)].toFixed(2),
            p95Ms: +times[Math.floor(times.length * 0.95)].toFixed(2),
            p99Ms: +times[Math.floor(times.length * 0.99)].toFixed(2),
            jsHeapMB: mem ? Math.round(mem.usedJSHeapSize / 1048576) : -1,
            gl: this.world.glInfo(),
            ui: uiRendererStats(),
          }
          break
        }
        default:
          throw new Error(`unknown command: ${msg.cmd}`)
      }
      ws.send(JSON.stringify({ id, ok: true, data }))
    } catch (e) {
      const errMsg = e instanceof Error ? e.message : String(e)
      sr.errors.push(errMsg)
      ws.send(JSON.stringify({ id, ok: false, error: errMsg }))
    }
  }

  dispose() {
    this.disposed = true
    this.ws?.close()
    this.slots.forEach((s) => s.release())
    this.world.dispose()
  }
}

// Helper method via declaration merging keeps checks crisp
declare module './tide-host' {
  interface SlotRuntime {
    activeOrInit(): boolean
    emitViewPublic(): void
    closePanel(): void
  }
}
SlotRuntime.prototype.activeOrInit = function (this: SlotRuntime) {
  return Boolean(this.sim && this.slotGroup && (this as unknown as { active: boolean }).active)
}
SlotRuntime.prototype.emitViewPublic = function (this: SlotRuntime) {
  ;(this as unknown as { emitView: () => void }).emitView()
}
SlotRuntime.prototype.closePanel = function (this: SlotRuntime) {
  this.panel = null
  if (this.sim) this.sim.paused = false
  this.emitViewPublic()
}
