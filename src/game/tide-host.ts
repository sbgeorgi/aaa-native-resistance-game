import * as T from 'three'
import { SharedWorld } from './shared-world'
import { Simulation, type Overlay } from './simulation'
import { idlePlates, plate, plateY } from './packs'
import { Input, type Control } from './input'
import { createCast } from './actors'
import { makeFX } from './particles'
import { makeWake } from './sea'
import { createLootBeams } from './loot-beam'
import { PropView } from './prop-view'
import { DeepView } from './deep-view'
import { SpellView } from './spell-view'
import { RiftView } from './rift-view'
import { buildCourt, type Court } from './sanctum'
import { buildChamber } from './temple'
import { creatureGate, modelsOf, SPECIES } from './bestiary'
import { CreatureActor, requestCreature } from './creatures'
import { fieldJourney } from './field'
import { expedition, fresh, maxHp, maxSpirit, maxStamina, target, type Journey } from './journey'
import { cutGrass, touch } from './foliage'
import { clamp, dist, ground, rand, step, type Point } from './world'
import { follow, gather, lens, settle as clearLens, things, type View } from './lens'
import { isScenario, type LabQuality, type ScenarioId } from '@/lib/trials'
import type { Frame, ScreenMarker } from './engine'
import { ASPECTS, GEMS, INVOCATIONS, MATERIALS, ORBS, RITES, rollItem, SLOTS, TEMPER_MANUALS, type Rarity } from './items'
import { BASE_BY_ID } from './items/data'
import { uiRendererStats } from './ui-renderer'

export type SlotSurface = 'landing' | 'title' | 'campaign' | 'play'

export type SlotView = {
  slot: number
  surface: SlotSurface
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

function surfaceForMode(mode: string): SlotSurface {
  const m = mode.toLowerCase()
  if (m === 'landing' || m === 'home' || m === '/') return 'landing'
  if (m === 'title' || m === 'menu') return 'title'
  if (m === 'campaign' || m.startsWith('roam')) return 'campaign'
  return 'play'
}

function waitFrames(win: Window, n = 2): Promise<void> {
  return new Promise<void>((resolve) => {
    const raf = win.requestAnimationFrame?.bind(win) ?? window.requestAnimationFrame.bind(window)
    const tick = (left: number) => {
      if (left <= 0) resolve()
      else raf(() => tick(left - 1))
    }
    tick(n)
  })
}

async function waitSettle(win: Window, doc: Document, frames = 2): Promise<void> {
  try {
    await Promise.race([
      doc.fonts?.ready ?? Promise.resolve(),
      new Promise<void>((r) => setTimeout(r, 400)),
    ])
  } catch {}
  await waitFrames(win, frames)
}

function queryByTarget(doc: Document, targetStr: string): HTMLElement | null {
  const t = targetStr.trim()
  if (!t) return null
  if (t.startsWith('text=')) {
    const needle = t.slice(5).trim().replace(/^["']|["']$/g, '').toLowerCase()
    if (!needle) return null
    const cands = Array.from(
      doc.querySelectorAll<HTMLElement>('button, a, [role="button"], [role="tab"], summary, label, h1, h2, h3, li'),
    ).filter((el) => {
      const r = el.getBoundingClientRect()
      return r.width > 0 && r.height > 0
    })
    const exact = cands.find((el) => (el.textContent || '').trim().toLowerCase() === needle)
    if (exact) return exact
    return cands.find((el) => (el.textContent || '').trim().toLowerCase().includes(needle)) ?? null
  }
  return doc.querySelector<HTMLElement>(t)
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
    steer: (dx: number, dz: number) => {
      input.x = dx
      input.z = dz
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

function seedJourneyArmory(j: Journey, slot: number) {
  j.level = Math.max(j.level, 25)
  const rng = rand(4060 + slot * 97)
  const rarities: Rarity[] = ['legendary', 'rare', 'unique', 'set', 'magic']
  SLOTS.forEach((sl, idx) => {
    const it = rollItem({ ilvl: 25, slot: sl, kind: 'boss', magicFind: 1, rng, forceRarity: rarities[idx % rarities.length] })
    if (it) j.equipped[sl] = it
    if (it && sl === 'weapon') j.weapon = BASE_BY_ID[it.baseId].weaponSchool ?? j.weapon // equipping draws it, as in the armory
  })
  for (let k = 0; k < 30; k++) {
    const it = rollItem({ ilvl: 25, slot: SLOTS[(k * 5) % SLOTS.length], kind: 'elite', magicFind: 1, rng, sure: true, forceRarity: rarities[(k + 1) % rarities.length] })
    if (it) j.stash.push(it)
  }
  // ids that exist: an unknown one crashes the market list
  for (const id of [...MATERIALS, ...ORBS, ...GEMS.slice(0, 18), ...RITES.slice(0, 5), ...INVOCATIONS.slice(0, 5)].map((x) => x.id)) j.inventory[id] = 12
  ASPECTS.forEach((a, i) => { if (i % 2) j.codex[a.id] = rng() })
  j.manuals = TEMPER_MANUALS.slice(0, 9).map((m) => m.id)
  j.gold = Math.max(j.gold, 5000)
}

const AUDIT_MEDIA_QUERIES = [
  '(max-width: 1120px)',
  '(max-width: 1020px)',
  '(max-width: 899px)',
  '(max-width: 760px)',
  '(max-width: 680px)',
  '(max-width: 560px)',
  '(max-width: 400px)',
  '(max-height: 630px) and (orientation: landscape)',
  '(max-height: 475px)',
  '(orientation: landscape)',
  '(pointer: coarse)',
  '(prefers-reduced-motion: reduce)',
]

export class SlotRuntime {
  readonly slot: number
  readonly world: SharedWorld
  readonly slotGroup = new T.Group()
  readonly eye = new T.PerspectiveCamera(55, 16 / 9, 0.046, 1300)
  surface: SlotSurface = 'play'
  mode: string = 'duel'
  quality: LabQuality = 'Balanced'
  width = 1280
  height = 720
  sim: Simulation | null = null
  journey: Journey | null = null
  input!: VirtualInput
  panel: Overlay | null = null
  frameSeq = 0
  lastRenderMs = 0
  errors: string[] = []
  displayCanvas: HTMLCanvasElement | null = null
  rootEl: HTMLElement | null = null
  iframeEl: HTMLIFrameElement | null = null
  private ctx2d: CanvasRenderingContext2D | null = null
  private cast: ReturnType<typeof createCast> | null = null
  private effects: ReturnType<typeof makeFX> | null = null
  private beams: ReturnType<typeof createLootBeams> | null = null
  private props: PropView | null = null
  private deep: DeepView | null = null
  private spells: SpellView | null = null
  private rifts: RiftView | null = null
  private courtFx: Court | null = null
  private cave: ReturnType<typeof buildChamber> | null = null
  // Each slot owns its water state (keels, wake trail, impact rings); renderSlot copies it into the one shared ocean shader.
  private keels = Array.from({ length: 4 }, () => new T.Vector4(3000, 3000, 0, 0))
  private wake: ReturnType<typeof makeWake>
  private wakeBoats: { x: number; z: number }[] = []
  private foeBoats = () => {
    this.wakeBoats.length = 0
    if (this.sim) for (const m of this.sim.combat.live) if (m.boat) this.wakeBoats.push(m)
    return this.wakeBoats
  }
  private anchor = new T.Vector3()
  private lookAhead = new T.Vector3()
  private lens = lens()
  private things = things()
  private view: View = { head: { x: 0, y: 0, z: 0 }, past: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, far: 0, side: 0, low: 0, want: 0 }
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
  private savedRectH: { iframeH: string; iframeAttr: string; rootH: string; rootMinH: string } | null = null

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

  attachIframe(iframe: HTMLIFrameElement | null) {
    this.iframeEl = iframe
  }

  doc(): Document {
    return this.iframeEl?.contentDocument ?? document
  }

  win(): Window {
    return this.iframeEl?.contentWindow ?? window
  }

  is3D(): boolean {
    return this.surface === 'campaign' || this.surface === 'play'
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
    panel?: string
  }) {
    this.clearGroup()
    this.wake = makeWake(this.world.compact)
    this.keels.forEach((k) => k.set(3000, 3000, 0, 0))
    this.mode = opts.mode || 'duel'
    this.surface = surfaceForMode(this.mode)
    this.quality = opts.quality || 'Balanced'
    this.width = opts.width || 1280
    this.height = opts.height || 720
    this.panel = opts.panel ? ({ type: opts.panel as Overlay['type'] } as Overlay) : null
    this.locked = false
    this.underwaterBlend = 0
    this.impactBlend = 0
    this.camRoll = 0
    this.camTrauma = 0
    this.errors = []
    this.lastFrame = { labels: [], fps: 0 }
    this.lastRenderMs = 0

    if (!this.is3D()) {
      // UI-only surfaces (landing, title): skip building 3D meshes/effects/simulation for instant open.
      this.sim = null
      const j = this.surface === 'title' ? fresh() : null
      if (j) {
        j.settings.quality = this.quality
        if (opts.seedArmory) seedJourneyArmory(j, this.slot)
      }
      this.journey = j
      this.active = true
      this.frameSeq++
      this.emitView()
      return this.snapshot()
    }

    // roam[:island[:level]]: an expedition's free roam, where the 0.25 packs live
    const [kind, site, level] = this.mode.split(':'),
      base = fresh()
    const j = isScenario(this.mode)
      ? fieldJourney(this.mode as ScenarioId, this.quality)
      : kind === 'roam'
        ? expedition(base.settings, Number(site) || 0, false, { ...base, level: Number(level) || 1 })
        : base
    j.settings.quality = this.quality
    if (opts.seedArmory) seedJourneyArmory(j, this.slot)
    if (opts.pos) {
      j.x = opts.pos[0]
      j.z = opts.pos[1]
    }
    if (typeof opts.hour === 'number') j.hour = opts.hour
    this.journey = j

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
    this.sim.packs.light = this.world.compact || this.quality === 'Performance'
    this.sim.paused = Boolean(this.panel)
    this.sim.time = Math.max(0, j.playtimeMs / 1000)
    // Keep parallel slots 100% isolated from shared browser localStorage
    this.sim.store = () => true

    this.effects = makeFX(this.slotGroup as unknown as T.Scene, this.world.compact)
    this.beams = createLootBeams(this.slotGroup as unknown as T.Scene)
    this.props = new PropView(this.slotGroup, this.world.compact)
    this.deep = new DeepView(this.slotGroup, this.world.compact || this.quality === 'Performance')
    this.spells = new SpellView(this.slotGroup, this.world.compact)
    this.rifts = new RiftView(this.slotGroup, this.world.assets, this.world.compact)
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
      this.world.birds.pulse(e)
      this.wake.onPulse(e, this.sim?.time ?? 0, !!this.sim?.swimming)
    }
    this.sim.cut = (p) => cutGrass(p.x, p.z, this.sim?.time ?? 0)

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
    this.step(2, 1 / 60, !this.panel)
    if (this.panel) this.emitView()
    return this.snapshot()
  }

  async setViewport(width: number, height: number) {
    this.width = Math.max(320, Math.min(2560, Math.round(width)))
    this.height = Math.max(240, Math.min(1440, Math.round(height)))
    if (this.rootEl) {
      this.rootEl.style.width = `${this.width}px`
      this.rootEl.style.height = `${this.height}px`
      this.rootEl.style.minWidth = `${this.width}px`
      this.rootEl.style.minHeight = `${this.height}px`
    }
    if (this.iframeEl) {
      this.iframeEl.width = String(this.width)
      this.iframeEl.height = String(this.height)
      this.iframeEl.style.width = `${this.width}px`
      this.iframeEl.style.height = `${this.height}px`
    }
    if (this.is3D() && this.active) {
      this.eye.aspect = this.width / Math.max(1, this.height)
      this.eye.updateProjectionMatrix()
      if (this.displayCanvas) {
        this.displayCanvas.width = this.width
        this.displayCanvas.height = this.height
      }
      this.render()
    } else {
      this.emitView()
    }
    await waitSettle(this.win(), this.doc(), 2)
    const w = this.win()
    return {
      slot: this.slot,
      surface: this.surface,
      width: this.width,
      height: this.height,
      innerWidth: w.innerWidth,
      innerHeight: w.innerHeight,
    }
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
    this.props?.dispose()
    this.deep?.dispose()
    this.spells?.dispose()
    this.props = this.deep = this.spells = this.rifts = null
    this.courtFx = null
    this.cave?.dispose()
    this.cave = null
    this.sim = null
    this.active = false
  }

  release() {
    this.restoreRect()
    this.clearGroup()
    this.journey = null
    this.panel = null
    this.surface = 'play'
    this.emitView()
  }

  private updateCamera(dt: number) {
    const s = this.sim
    if (!s) return
    const j = s.j
    const eye = this.eye
    let rad = j.yaw - (s.sailing && j.aboard >= 4 && !s.first ? 0.28 : 0)
    let pitch = s.diving ? clamp(s.pitch, -0.5, 0.24) : s.pitch
    const aboard = s.sailing
    const swim = s.swimming
    const big = aboard && j.aboard >= 4
    const person = s.first
    const viewHeight = person ? 1.6 : big ? 6.8 : aboard ? 1.94 : swim ? (s.diving ? 0.62 : 1.16) : s.crouch ? 1.02 : 1.32

    const aheadAmt = person || aboard ? 0 : clamp(s.speed * 0.085, 0, 0.65)
    const targetAhead = this._tmpV1.set(Math.sin(s.facing) * aheadAmt, 0, -Math.cos(s.facing) * aheadAmt)
    if (s.inBattle && !aboard && !person) {
      const foe = s.combat.focus ?? s.combat.nearest
      if (foe && dist(j, foe) < 12) {
        targetAhead.x += (foe.x - j.x) * 0.14
        targetAhead.z += (foe.z - j.z) * 0.14
      }
    }
    this.lookAhead.lerp(targetAhead, clamp(1 - Math.exp(-dt * 5.5)))

    const aim = this._tmpV2.set(j.x + this.lookAhead.x, s.y + viewHeight, j.z + this.lookAhead.z)
    const cut = !this.locked || this.anchor.distanceTo(aim) > 7
    if (cut) {
      this.anchor.copy(aim)
      this.locked = true
    }
    this.anchor.lerp(aim, person ? 1 : clamp(1 - Math.exp(-dt * 18)))

    let d = person ? 0.036 : big ? 43 : aboard ? 8.6 : swim ? 4.65 : s.inBattle ? 5.35 : 4.05
    if (s.diving && !person) d *= 0.8
    if (!person && s.below) {
      for (let k = 0.61; k < d; k += 0.31) {
        const p = step(j, rad + Math.PI, k * Math.cos(pitch))
        const y = this.anchor.y + Math.sin(pitch) * k
        if (s.temple.solid(p, y) || y > s.temple.floor(p) + 7) {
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
    const outside = !person && !s.below, l = this.lens, v = this.view, floor = (p: Point) => s.floor(p, s.y)
    if (outside) { // the campaign's own rules (lens.ts)
      gather(this.things, s.barriers, j, d + pan + 1.5, () => false)
      Object.assign(v.head, { x: j.x, y: s.y + viewHeight, z: j.z })
      Object.assign(v.past, { x: this.anchor.x, y: this.anchor.y, z: this.anchor.z })
      Object.assign(v, { yaw: rad, pitch, far: d, side: pan, low: s.diving ? -999 : s.surface(j) + 0.24, want: d * 0.6 })
      follow(l, this.things, floor, v, dt, cut, s.diving)
      rad += l.swing
      pitch += l.climb
      eye.position.set(l.x, l.y, l.z)
    } else l.climb = l.swing = l.room = l.whole = 0
    if (!s.below && !s.diving) eye.position.y = Math.max(s.surface(eye.position) + 0.24, eye.position.y)
    else if (s.diving && s.y < -2.5) eye.position.y = Math.min(s.surface(j) - 0.3, eye.position.y)
    if (outside) clearLens(this.things, floor, v.head, eye.position)
    eye.rotation.set(-pitch, -rad, this.camRoll, 'YXZ')
    const fov = person ? 69 : this.width < this.height ? 68 : 53
    if (Math.abs(eye.fov - fov) > 1e-4) {
      eye.fov = fov
      eye.updateProjectionMatrix()
    }
    eye.updateMatrixWorld()
  }

  step(frames: number, dt = 1 / 60, doRender = true) {
    if (!this.active || !this.sim) return this.snapshot()
    const n = Math.max(1, Math.min(600, Math.round(frames)))
    for (let i = 0; i < n; i++) {
      this.sim.update(dt)
      this.sim.input.clean()
      this.effects?.tick(this.sim, dt)
      this.wake.sample(this.sim.time, this.sim.j.x, this.sim.j.z, this.sim.sailing ? this.sim.speed : 0, this.foeBoats, this.sim.traffic.vessels)
    }
    this.updateCamera(dt * n)
    if (!this.sim.below) {
      touch.hero.set(this.sim.j.x, this.sim.y, this.sim.j.z, this.sim.sailing || this.sim.swimming ? 0 : 1.2)
    } else {
      if (this.cave && this.cave.dungeon !== this.sim.temple) {
        this.cave.dispose()
        this.cave = null
      }
      this.cave ??= buildChamber(this.slotGroup as unknown as T.Scene, this.world.assets, this.world.compact, this.sim.temple)
    }
    this.cave?.update(this.sim)
    this.cast?.(this.sim, dt * n, this.keels)
    this.courtFx?.update(this.sim.time)
    this.beams?.sync(this.sim.groundItems, this.sim)
    this.props?.sync(this.sim, dt * n, this.eye)
    this.deep?.sync(this.sim, dt * n, this.eye)
    this.spells?.sync(this.sim, dt * n, this.eye)
    this.rifts?.update(this.sim, dt * n)
    if (doRender) this.render()
    return this.snapshot()
  }

  render() {
    if (!this.active || !this.sim || !this.is3D()) return 0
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
    const d = this.sim ? Math.round(dist(p, this.sim.j)) : 0
    const q = this._ray.set(p.x, h, p.z).project(this.eye)
    return {
      x: (q.x + 1) * 0.5,
      y: (1 - q.y) * 0.5,
      visible: q.z > -1 && q.z < 1 && Math.abs(q.x) < 0.97 && Math.abs(q.y) < 0.95,
      d,
    }
  }

  private computeFrame() {
    const s = this.sim
    if (!s) return
    const j = s.j
    const c = s.combat
    const t = target(j)
    const frame: Frame = { fps: this.lastRenderMs > 0 ? Math.round(1000 / this.lastRenderMs) : 0, labels: [] }
    if (t) frame.marker = this.project(t, Math.max(0.01, s.floor(t)) + 2.06)
    for (const m of c.live) {
      const q = this.project(m, Math.max(-0.14, s.floor(m)) + plateY(m))
      if (q.visible) {
        frame.labels.push({
          ...q,
          ...plate(s, m),
          danger: true,
          health: m.hp / m.max,
          warning: m.wind > 0,
          heavy: m.heavy,
          poise: clamp(m.poise / (m.boss || m.unique ? 100 : 60)),
          stunned: m.staggered > 0,
        })
      }
    }
    for (const { m, plate: v } of idlePlates(s)) {
      const q = this.project(m, Math.max(-0.14, s.floor(m)) + plateY(m))
      if (q.visible) frame.labels.push({ ...q, ...v, danger: false })
    }
    this.lastFrame = frame
  }

  private emitView() {
    if (!this.onChange) return
    const s = this.sim
    const j = s?.j ?? this.journey
    const prospect = s?.field?.goal
    this.onChange({
      slot: this.slot,
      surface: this.surface,
      mode: this.mode,
      quality: this.quality,
      width: this.width,
      height: this.height,
      frame: this.lastFrame,
      hp: j ? clamp(j.hp / maxHp(j)) : 1,
      maxHp: j ? maxHp(j) : 100,
      stamina: j ? clamp(j.stamina / maxStamina(j)) : 1,
      maxStamina: j ? maxStamina(j) : 100,
      spirit: j ? clamp(j.spirit / maxSpirit(j)) : 1,
      maxSpirit: j ? maxSpirit(j) : 100,
      region: s?.landName ?? (this.surface === 'landing' ? 'Playtest Lab' : 'Title'),
      notice: s && s.notice.time > 0 ? s.notice.title : '',
      objective: prospect?.label ?? '',
      distance: prospect && j ? Math.round(dist(j, prospect)) : null,
      inBattle: s?.inBattle ?? false,
      panel: this.panel,
      frameSeq: this.frameSeq,
      lastRenderMs: this.lastRenderMs,
      pos: s ? { x: +s.j.x.toFixed(2), y: +s.y.toFixed(2), z: +s.j.z.toFixed(2) } : { x: 0, y: 0, z: 0 },
    })
  }

  async encodeShot(format: 'jpeg' | 'png', quality: number): Promise<Uint8Array> {
    if (!this.is3D()) {
      throw new Error(`canvas shot unavailable for surface '${this.surface}'; use --dom`)
    }
    if (this.frameSeq === 0) this.render()
    const mime = format === 'png' ? 'image/png' : 'image/jpeg'
    const q = format === 'jpeg' ? clamp(quality / 100, 0.1, 1) : undefined
    const canvas = this.displayCanvas ?? this.world.canvas
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, q))
    if (!blob) throw new Error('canvas.toBlob returned null')
    return new Uint8Array(await blob.arrayBuffer())
  }

  domRect(expandFullPage = false) {
    const el = this.rootEl ?? this.iframeEl ?? this.displayCanvas
    if (!el) return { x: 0, y: 0, width: 0, height: 0, fullPage: false }
    let fullH = 0
    if (expandFullPage && this.iframeEl && this.rootEl) {
      const d = this.doc()
      fullH = Math.min(12000, Math.max(this.height, d.documentElement.scrollHeight, d.body?.scrollHeight ?? 0))
      if (fullH > this.height) {
        this.savedRectH = {
          iframeH: this.iframeEl.style.height,
          iframeAttr: this.iframeEl.height,
          rootH: this.rootEl.style.height,
          rootMinH: this.rootEl.style.minHeight,
        }
        this.iframeEl.height = String(fullH)
        this.iframeEl.style.height = `${fullH}px`
        this.rootEl.style.height = `${fullH}px`
        this.rootEl.style.minHeight = `${fullH}px`
      }
    }
    const r = el.getBoundingClientRect()
    return {
      x: Math.max(0, Math.round(r.left + window.scrollX)),
      y: Math.max(0, Math.round(r.top + window.scrollY)),
      width: Math.round(r.width),
      height: fullH > this.height ? fullH : Math.round(r.height),
      fullPage: fullH > this.height,
    }
  }

  restoreRect() {
    if (!this.savedRectH) return
    const prev = this.savedRectH
    this.savedRectH = null
    if (this.iframeEl) {
      this.iframeEl.height = prev.iframeAttr
      this.iframeEl.style.height = prev.iframeH
    }
    if (this.rootEl) {
      this.rootEl.style.height = prev.rootH
      this.rootEl.style.minHeight = prev.rootMinH
    }
  }

  scroll(args: { y?: number; dy?: number; to?: string; selector?: string }) {
    const w = this.win()
    const d = this.doc()
    if (args.selector) {
      const el = queryByTarget(d, args.selector)
      if (!el) throw new Error(`scroll target not found: ${args.selector}`)
      el.scrollIntoView({ behavior: 'instant' as ScrollBehavior, block: 'start' })
    } else if (args.to === 'top') {
      w.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior })
    } else if (args.to === 'bottom') {
      w.scrollTo({ top: Math.max(0, d.documentElement.scrollHeight - w.innerHeight), left: 0, behavior: 'instant' as ScrollBehavior })
    } else if (typeof args.dy === 'number') {
      w.scrollBy({ top: args.dy, left: 0, behavior: 'instant' as ScrollBehavior })
    } else if (typeof args.y === 'number') {
      w.scrollTo({ top: args.y, left: 0, behavior: 'instant' as ScrollBehavior })
    }
    return {
      scrollX: Math.round(w.scrollX),
      scrollY: Math.round(w.scrollY),
      scrollWidth: d.documentElement.scrollWidth,
      scrollHeight: d.documentElement.scrollHeight,
      innerHeight: w.innerHeight,
    }
  }

  domSummary(selector?: string) {
    const d = this.doc()
    const root = selector ? queryByTarget(d, selector) : (d.getElementById('tide-slot-root') ?? d.body)
    if (!root) throw new Error(`dom selector not found: ${selector}`)
    const els = Array.from(
      root.querySelectorAll<HTMLElement>('header, nav, main, section, article, aside, footer, h1, h2, h3, button, a, input, select, dialog, canvas, img, .av-doll'),
    )
    const nodes = els
      .map((el) => {
        const r = el.getBoundingClientRect()
        if (r.width === 0 && r.height === 0) return null
        return {
          tag: el.tagName.toLowerCase(),
          role: el.getAttribute('role') || undefined,
          ariaLabel: el.getAttribute('aria-label') || undefined,
          cls: typeof el.className === 'string' && el.className.trim() ? el.className.trim().slice(0, 60) : undefined,
          text: (el.innerText || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 64) || undefined,
          rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)],
        }
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
    return {
      slot: this.slot,
      surface: this.surface,
      rootTag: root.tagName.toLowerCase(),
      count: nodes.length,
      nodes: nodes.slice(0, 120),
    }
  }

  audit(full = false) {
    const w = this.win()
    const d = this.doc()
    const iw = w.innerWidth
    const ih = w.innerHeight
    const sw = d.documentElement.scrollWidth
    const sh = d.documentElement.scrollHeight
    const cap = full ? 50 : 12

    const desc = (el: Element) => {
      const tag = el.tagName.toLowerCase()
      const id = el.id ? `#${el.id}` : ''
      const cls = typeof (el as HTMLElement).className === 'string'
        ? (el as HTMLElement).className.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((c) => `.${c}`).join('')
        : ''
      const txt = ((el as HTMLElement).innerText || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 40)
      return `${tag}${id}${cls}${txt ? ` "${txt}"` : ''}`
    }

    const media: Record<string, boolean> = {}
    for (const q of AUDIT_MEDIA_QUERIES) {
      try {
        media[q] = w.matchMedia(q).matches
      } catch {
        media[q] = false
      }
    }

    const overflowElements: Array<{ el: string; left: number; right: number; overflowPx: number }> = []
    const smallTapTargets: Array<{ el: string; w: number; h: number }> = []
    const wrappedHeadings: Array<{ el: string; lines: number; h: number }> = []
    const clippedElements: Array<{ el: string; sw: number; cw: number; sh: number; ch: number }> = []
    const collapsedWidgets: Array<{ el: string; reason: string; w: number; h: number }> = []
    const boxCandidates: Array<{ el: HTMLElement; r: DOMRect }> = []

    const all = Array.from(d.querySelectorAll<HTMLElement>('body *'))
    for (const el of all) {
      const tag = el.tagName
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'LINK' || tag === 'META' || tag === 'TITLE' || tag === 'PATH' || tag === 'G' || tag === 'CIRCLE' || tag === 'RECT' || tag === 'LINE' || tag === 'ELLIPSE') {
        continue
      }
      if (el.getAttribute('aria-hidden') === 'true') continue
      const cs = w.getComputedStyle(el)
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue
      const r = el.getBoundingClientRect()
      if (r.width === 0 || r.height === 0) {
        if (tag === 'IMG' || tag === 'CANVAS' || el.classList.contains('av-doll')) {
          collapsedWidgets.push({ el: desc(el), reason: 'zero-size', w: Math.round(r.width), h: Math.round(r.height) })
        }
        continue
      }

      // Skip off-screen vertical elements inside non-landing fixed frames only? Check horizontal overflow always for on-screen-or-document elements
      if (r.right > iw + 1.5 || r.left < -1.5) {
        let clippedByAncestor = false
        let p = el.parentElement
        while (p && p !== d.body) {
          const pcs = w.getComputedStyle(p)
          if (pcs.overflowX === 'hidden' || pcs.overflowX === 'clip' || pcs.overflowX === 'auto' || pcs.overflowX === 'scroll') {
            const pr = p.getBoundingClientRect()
            if (pr.right <= iw + 1.5 && pr.left >= -1.5) {
              clippedByAncestor = true
              break
            }
          }
          p = p.parentElement
        }
        if (!clippedByAncestor) {
          overflowElements.push({
            el: desc(el),
            left: Math.round(r.left),
            right: Math.round(r.right),
            overflowPx: Math.round(Math.max(r.right - iw, -r.left)),
          })
        }
      }

      // Tap targets
      const isInteractive =
        tag === 'BUTTON' ||
        (tag === 'A' && el.hasAttribute('href')) ||
        tag === 'INPUT' ||
        tag === 'SELECT' ||
        tag === 'TEXTAREA' ||
        el.getAttribute('role') === 'button'
      if (isInteractive && !(el as HTMLButtonElement).disabled && (r.width < 44 || r.height < 44)) {
        smallTapTargets.push({ el: desc(el), w: Math.round(r.width), h: Math.round(r.height) })
      }

      // Headings > 2 lines
      if (tag === 'H1' || tag === 'H2' || tag === 'H3') {
        const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.2 || 20
        const lines = Math.round(r.height / lh)
        if (lines > 2) wrappedHeadings.push({ el: desc(el), lines, h: Math.round(r.height) })
      }

      // Clipped text containers
      if (
        (cs.overflowX === 'hidden' || cs.overflowX === 'clip' || cs.overflowY === 'hidden' || cs.overflowY === 'clip') &&
        tag !== 'INPUT' &&
        tag !== 'SELECT' &&
        tag !== 'TEXTAREA' &&
        el.children.length === 0 &&
        (el.textContent || '').trim().length > 0
      ) {
        if (el.scrollWidth > el.clientWidth + 2 || el.scrollHeight > el.clientHeight + 2) {
          clippedElements.push({ el: desc(el), sw: el.scrollWidth, cw: el.clientWidth, sh: el.scrollHeight, ch: el.clientHeight })
        }
      }

      // Collapsed widgets / broken images
      if (tag === 'IMG') {
        const img = el as HTMLImageElement
        if (!img.complete || img.naturalWidth === 0) {
          if (img.loading === 'lazy' && !img.complete) continue
          collapsedWidgets.push({ el: desc(el), reason: 'broken-img', w: Math.round(r.width), h: Math.round(r.height) })
        }
      } else if (tag === 'CANVAS' || el.classList.contains('av-doll')) {
        if (r.width < 40 || r.height < 40) {
          collapsedWidgets.push({ el: desc(el), reason: 'collapsed', w: Math.round(r.width), h: Math.round(r.height) })
        }
      }

      // Candidates for collision detection (interactive controls + headings visible inside viewport & scroll parents)
      let clippedOut = false
      if (isInteractive || tag === 'H1' || tag === 'H2' || tag === 'H3') {
        let p = el.parentElement
        while (p && p !== d.body) {
          const pcs = w.getComputedStyle(p)
          if (pcs.overflowY === 'auto' || pcs.overflowY === 'scroll' || pcs.overflowY === 'hidden' || pcs.overflowY === 'clip') {
            const pr = p.getBoundingClientRect()
            if (r.bottom <= pr.top + 1 || r.top >= pr.bottom - 1) {
              clippedOut = true
              break
            }
          }
          p = p.parentElement
        }
      }
      if (
        !clippedOut &&
        (isInteractive || tag === 'H1' || tag === 'H2' || tag === 'H3') &&
        cs.pointerEvents !== 'none' &&
        r.bottom > 0 &&
        r.top < ih &&
        r.right > 0 &&
        r.left < iw
      ) {
        boxCandidates.push({ el, r })
      }
    }

    const collisions: Array<{ a: string; b: string; overlapW: number; overlapH: number }> = []
    for (let i = 0; i < boxCandidates.length; i++) {
      const ca = boxCandidates[i]
      for (let j = i + 1; j < boxCandidates.length; j++) {
        const cb = boxCandidates[j]
        if (ca.el.contains(cb.el) || cb.el.contains(ca.el)) continue
        const ox = Math.min(ca.r.right, cb.r.right) - Math.max(ca.r.left, cb.r.left)
        const oy = Math.min(ca.r.bottom, cb.r.bottom) - Math.max(ca.r.top, cb.r.top)
        if (ox > 4 && oy > 4) {
          collisions.push({
            a: desc(ca.el),
            b: desc(cb.el),
            overlapW: Math.round(ox),
            overlapH: Math.round(oy),
          })
        }
      }
    }

    return {
      slot: this.slot,
      surface: this.surface,
      mode: this.mode,
      panel: this.panel?.type ?? null,
      viewport: { width: this.width, height: this.height, innerWidth: iw, innerHeight: ih },
      scroll: { scrollWidth: sw, scrollHeight: sh, scrollY: Math.round(w.scrollY), overflowX: Math.max(0, sw - iw) },
      media,
      counts: {
        overflowElements: overflowElements.length,
        smallTapTargets: smallTapTargets.length,
        wrappedHeadings: wrappedHeadings.length,
        clippedElements: clippedElements.length,
        collisions: collisions.length,
        collapsedWidgets: collapsedWidgets.length,
        errors: this.errors.length,
      },
      overflowElements: overflowElements.slice(0, cap),
      smallTapTargets: smallTapTargets.slice(0, cap),
      wrappedHeadings: wrappedHeadings.slice(0, cap),
      clippedElements: clippedElements.slice(0, cap),
      collisions: collisions.slice(0, cap),
      collapsedWidgets: collapsedWidgets.slice(0, cap),
      errors: this.errors.slice(-20),
    }
  }

  snapshot() {
    if (!this.active) {
      return { slot: this.slot, active: false, surface: this.surface, mode: this.mode, quality: this.quality, frameSeq: this.frameSeq }
    }
    if (!this.sim || !this.is3D()) {
      return {
        slot: this.slot,
        active: true,
        surface: this.surface,
        mode: this.mode,
        quality: this.quality,
        width: this.width,
        height: this.height,
        panel: this.panel?.type ?? null,
        frameSeq: this.frameSeq,
        lastRenderMs: 0,
        gl: this.world.glInfo(),
        ui: uiRendererStats(),
        errors: this.errors.slice(-10),
      }
    }
    const s = this.sim
    const j = s.j
    return {
      slot: this.slot,
      active: true,
      surface: this.surface,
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
        const freshShot = Boolean(args.fresh)
        if (!sr.activeOrInit()) sr.open({ mode: 'duel' })
        if (!freshShot && lastSeq > 0 && lastSeq === sr.frameSeq) {
          this.sendBinaryShot(ws, id, sr.frameSeq, new Uint8Array(0))
          return
        }
        if (freshShot) sr.render()
        const bytes = await sr.encodeShot(format, quality)
        this.sendBinaryShot(ws, id, sr.frameSeq, bytes)
        return
      }

      let data: unknown
      switch (msg.cmd) {
        case 'open': {
          data = sr.open({
            mode: typeof args.mode === 'string' ? args.mode : 'duel',
            quality: (typeof args.quality === 'string' ? args.quality : 'Balanced') as LabQuality,
            width: typeof args.width === 'number' ? args.width : 1280,
            height: typeof args.height === 'number' ? args.height : 720,
            pos: Array.isArray(args.pos) && args.pos.length === 2 ? [Number(args.pos[0]), Number(args.pos[1])] : undefined,
            hour: typeof args.hour === 'number' ? args.hour : undefined,
            weather: typeof args.weather === 'string' ? args.weather : undefined,
            seedArmory: Boolean(args.seedArmory),
            panel: typeof args.panel === 'string' ? args.panel : undefined,
          })
          await waitSettle(sr.win(), sr.doc(), 2)
          data = sr.snapshot()
          break
        }
        case 'viewport': {
          const w = typeof args.width === 'number' ? args.width : sr.width
          const h = typeof args.height === 'number' ? args.height : sr.height
          data = await sr.setViewport(w, h)
          break
        }
        case 'scroll': {
          data = sr.scroll({
            y: typeof args.y === 'number' ? args.y : undefined,
            dy: typeof args.dy === 'number' ? args.dy : undefined,
            to: typeof args.to === 'string' ? args.to : undefined,
            selector: typeof args.selector === 'string' ? args.selector : undefined,
          })
          await waitFrames(sr.win(), 1)
          break
        }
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
          if (!sr.sim) throw new Error(`key requires 3D surface (current: ${sr.surface})`)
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
          if (!sr.sim) throw new Error(`move requires 3D surface (current: ${sr.surface})`)
          sr.input.x = Number(args.x ?? 0)
          sr.input.z = Number(args.z ?? 0)
          const frames = Number(args.frames ?? 10)
          data = sr.step(frames, 1 / 60, true)
          sr.input.x = sr.input.z = 0
          break
        }
        case 'look': {
          if (!sr.activeOrInit()) sr.open({ mode: 'duel' })
          if (!sr.sim) throw new Error(`look requires 3D surface (current: ${sr.surface})`)
          sr.sim.j.yaw = Number(args.yaw ?? sr.sim.j.yaw)
          sr.sim.pitch = Number(args.pitch ?? sr.sim.pitch)
          sr.step(1, 1 / 60, true)
          data = sr.snapshot()
          break
        }
        case 'click': {
          const sel = String(args.selector || '')
          const el = queryByTarget(sr.doc(), sel)
          if (!el) throw new Error(`click target not found: ${sel}`)
          el.click()
          await waitFrames(sr.win(), 2)
          data = { clicked: sel, tag: el.tagName.toLowerCase(), text: (el.textContent || '').trim().slice(0, 60) }
          break
        }
        case 'hover': {
          const sel = String(args.selector || '')
          const el = queryByTarget(sr.doc(), sel)
          if (!el) throw new Error(`hover target not found: ${sel}`)
          const w = sr.win()
          const r = el.getBoundingClientRect()
          const init = { bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, view: w }
          el.dispatchEvent(new PointerEvent('pointerenter', { ...init, bubbles: false }))
          el.dispatchEvent(new PointerEvent('pointerover', init))
          el.dispatchEvent(new MouseEvent('mouseenter', { ...init, bubbles: false }))
          el.dispatchEvent(new MouseEvent('mouseover', init))
          el.dispatchEvent(new PointerEvent('pointermove', init))
          await waitFrames(w, 1)
          data = { hovered: sel, tag: el.tagName.toLowerCase() }
          break
        }
        case 'fill': {
          const sel = String(args.selector || '')
          const val = String(args.value ?? '')
          const el = queryByTarget(sr.doc(), sel) as HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement | null
          if (!el) throw new Error(`fill target not found: ${sel}`)
          const w = sr.win() as unknown as typeof window
          const proto = el.tagName === 'TEXTAREA'
            ? w.HTMLTextAreaElement.prototype
            : el.tagName === 'SELECT'
              ? w.HTMLSelectElement.prototype
              : w.HTMLInputElement.prototype
          const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set
          if (setter) setter.call(el, val)
          else el.value = val
          el.dispatchEvent(new Event('input', { bubbles: true }))
          el.dispatchEvent(new Event('change', { bubbles: true }))
          await waitFrames(sr.win(), 1)
          data = { filled: sel, value: el.value }
          break
        }
        case 'dom': {
          data = sr.domSummary(typeof args.selector === 'string' && args.selector ? args.selector : undefined)
          break
        }
        case 'audit': {
          await waitSettle(sr.win(), sr.doc(), 2)
          data = sr.audit(Boolean(args.full))
          break
        }
        case 'panel': {
          if (!sr.activeOrInit()) sr.open({ mode: 'duel' })
          const action = String(args.action || 'open')
          const name = String(args.name || 'pause')
          if (action === 'close') {
            sr.panel = null
            if (sr.sim) sr.sim.paused = false
            if (sr.is3D()) sr.render()
            else sr.emitViewPublic()
          } else {
            sr.panel = { type: name as Overlay['type'] }
            if (sr.sim) sr.sim.paused = true
            sr.emitViewPublic()
          }
          await waitSettle(sr.win(), sr.doc(), 2)
          data = sr.snapshot()
          break
        }
        case 'state':
          data = sr.snapshot()
          break
        case 'rect': {
          if (!sr.activeOrInit()) sr.open({ mode: 'duel' })
          if (sr.is3D()) sr.render()
          const fullPage = Boolean(args.fullPage)
          const rect = sr.domRect(fullPage)
          await waitSettle(sr.win(), sr.doc(), 2)
          // Re-measure after expansion/layout settles
          const d = fullPage ? sr.domRect(false) : rect
          data = { ...d, fullPage: rect.fullPage, height: fullPage ? rect.height : d.height }
          break
        }
        case 'rect_restore':
          sr.restoreRect()
          await waitFrames(sr.win(), 1)
          data = { restored: true }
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
          const fn = new Function('slot', 'sim', 'world', 'rootEl', 'doc', 'win', `return (${expr})`)
          data = await fn(sr, sr.sim, this.world, sr.rootEl, sr.doc(), sr.win())
          break
        }
        case 'bench': {
          const frames = Math.max(10, Math.min(600, Number(args.frames ?? 120)))
          const nSlots = Math.max(1, Math.min(this.slots.length, Number(args.slots ?? 1)))
          const activeList: SlotRuntime[] = []
          for (let i = 0; i < nSlots; i++) {
            const s = this.slots[i]
            if (!s.activeOrInit() || !s.is3D()) s.open({ mode: ['duel', 'sail', 'wilds', 'volcano', 'falls', 'pack', 'muster', 'gauntlet'][i % 8] })
            activeList.push(s)
          }
          for (let i = 0; i < 5; i++) activeList[i % activeList.length].render()
          const glCtx = this.world.gl.getContext()
          glCtx.finish()
          const times: number[] = []
          const tAll = performance.now()
          for (let i = 0; i < frames; i++) {
            const targetSlot = activeList[i % activeList.length]
            const t0 = performance.now()
            targetSlot.sim?.update(1 / 60)
            targetSlot.render()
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

declare module './tide-host' {
  interface SlotRuntime {
    activeOrInit(): boolean
    emitViewPublic(): void
    closePanel(): void
  }
}
SlotRuntime.prototype.activeOrInit = function (this: SlotRuntime) {
  return Boolean((this as unknown as { active: boolean }).active)
}
SlotRuntime.prototype.emitViewPublic = function (this: SlotRuntime) {
  ;(this as unknown as { emitView: () => void }).emitView()
}
SlotRuntime.prototype.closePanel = function (this: SlotRuntime) {
  this.panel = null
  if (this.sim) this.sim.paused = false
  this.emitViewPublic()
}
