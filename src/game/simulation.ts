import {
  angle,
  bare,
  clamp,
  daylight,
  delta,
  dist,
  ground,
  islands,
  LIMIT,
  mix,
  nearSite,
  place,
  step,
  tide,
  village,
  zone,
  type Point,
} from './world'
import { changes, deckAt, deepest, gap, HERO, part, PASSES, push, reach, roofAt, slide, STEP, topAt, type Girth, type Part } from './solids'
import {
  add,
  advance,
  areaLevel,
  consume,
  count,
  current,
  flag,
  has,
  maxHp,
  maxStamina,
  restore,
  returnPoint,
  saveOrWarn,
  selectSchool,
  siteName,
  unity,
  claimCharts,
  earn,
  waypoint,
  xp,
  type Journey,
  landFloor,
} from './journey'
import { FOODS, elders, items, keeperChoices, keyLabel, vessels, weapons, wildlife, type Action } from './catalog'
import {
  echoes,
  header,
  inscriptions,
  markers,
  populateMap,
  type POI,
} from './places'
import { campaign, chapters, gate, type Beat, type Choice } from './missions'
import { storyLook } from './look'
import type { Input } from './input'
import { sound } from './sound'
import { World, blocker, type Kind } from './scars'
import { Combat, fallOf, type Body } from './combat'
import { applyHook, BASE_BY_ID, itemName, RARITIES_ORDER, RARITY_COLORS, salvageItem, type ItemInstance } from './items'
import { STASH_MAX, WEAPON_BASE_BY_INDEX } from './items/migrate'
import { TIDE_TIERS } from './progression'
import { Traffic, festivalResult, type Sail } from './fleet'
import { Marine, buoyancy } from './marine'
import { FieldTrial } from './field'
import { creatureGate } from './bestiary'
import { levelAt, patrolsOf } from './patrols'
import { Wilds, wildSites } from './wilds'
import { Packs } from './packs'
import { Props } from './props'
import { Events } from './events'
import { Contracts } from './contracts'
import { Errands } from './errands'
import { Deep } from './deep'
import { Satchel } from './satchel'
import { Waters } from './water/waters'
import { FENDER, HIT, berth, overlap, sailTo } from './water/hull'
import { Life } from './living'
import { bank, Director } from './delve/director'
import { discoverLandmarks, readStele, touchShrine } from './temple-lore'
import { LORE } from './delve/lore'
import { hoardCaches, newDelve, newRun } from './delve/rules'
import { dungeonFor, type Dungeon } from './dungeon'
import type { ScenarioId } from '@/lib/trials'
import { logFind } from './items/collection'

// An item dropped by a kill (SPEC2 C4), lying on the ground until picked up. Session only, never saved; loot-beam.ts draws it
// born: sim.time of its first frame, from: where the foe stood (both only move the picture, born also holds off the walk-over pickup)
export type GroundItem = Point & { item: ItemInstance; age: number; born?: number; from?: Point }
/** Small loot that flies from where it fell to the hero. A picture only: the pack already has it */
export type Mote = Point & { from: Point; color: number; born: number }
// The flag each Tide tier's trial sets when won (SPEC2 §3.4, §8.5)
const TRIAL_FLAGS = ['', 'tide_trial_rising', 'tide_trial_storm', 'tide_trial_abyss']
// SPEC2 §9.1: a drop's beam fades after 60 s unpicked (out of battle); the item expires with it. At most 16 lie on the ground.
export const GROUND_TTL_S = 60
const GROUND_MAX = 40
const HOLD_S = [0.9, 1.1, 1.6, 2.4] // seconds a new drop lies before walking takes it, by rarity: long enough to see it land
const REACH = 4.3, SEA_REACH = 16, CLICK_REACH = 9, LEFT_BEHIND = 90 // metres
// Where the i-th drop that comes along with the hero lies
const STEEP = 1.19 // rise per metre of about 50 degrees: from here on a slope is climbed, not walked
const NOTHING: Part[] = []
const SWIMMER: Girth = { r: HERO.r, tall: 1.2 } // she lies in the water: under the planks of a pier there is room for her at every tide
const SPOT: Point = { x: 0, z: 0 }, LIE: Point = { x: 0, z: 0 }, LIE2: Point = { x: 0, z: 0 }, EDGE: Point = { x: 0, z: 0 } // scratch, never kept
const gentler = (a: number, b: number) => (a * b <= 0 ? 0 : Math.abs(a) < Math.abs(b) ? a : b)
const beside = (p: Point, i: number) => ({ x: p.x + 1.5 + (i % 8) * 0.6, z: p.z + 1.5 + Math.floor(i / 8) * 0.8 })
/** Where a swimmer beside the pier, or off its end, comes up onto it: the water is too deep and the planks too high to step */
function pierSide(p: Point): Point | null {
  const a = nearSite(p), dx = p.x - a.x, z = p.z - a.z + a.rz
  if (a.id >= 8 || Math.abs(dx) > 3 || z < -15 || z > 2.5 || (Math.abs(dx) < 1.3 && z > -13.4)) return null
  return { x: a.x + clamp(dx, -1.1, 1.1), z: a.z - a.rz + clamp(z, -13.2, 2) }
}
const MOTES = 40
const PEACE_SECS = 20, PEACE_REACH = 30 // after surfacing: how long nothing roaming notices you, and how far from the temple mouth that holds
const LEGENDARY = RARITIES_ORDER.indexOf('legendary')
const rankOf = (g: GroundItem) => RARITIES_ORDER.indexOf(g.item.rarity)
const DROP_CUES = ['drop-normal', 'drop-magic', 'drop-rare', 'drop-legend'] as const // by rarity, legendary and better share the chord
export type Panel =
  | 'dialogue'
  | 'rest'
  | 'sail'
  | 'market'
  | 'storage'
  | 'puzzle'
  | 'shipName'
  | 'defeat'
  | 'pause'
  | 'atlas'
  | 'inventory'
  | 'journal'
  | 'settings'
  | 'codex'
  | 'controls'
  | 'credits'
  | 'backup'
  | 'confirm'
  | 'delve' // the temple door: depth and omens; title 'deeper' after a warden falls
  | 'boon'
  | 'tally'
  | 'result' // a practice trial's result card
  | 'harbour' // the harbour board: races, dives, asks and hunts of island `value`
export type Overlay = {
  type: Panel
  lines?: string[]
  choice?: Choice
  finish?: (answer?: string) => void
  title?: string
  value?: number
}
export type Pulse = {
  p: Point
  y: number
  kind: 'spray' | 'burst' | 'spark' | 'shot' | 'wave' | 'slash' | 'vision' | 'storm' | 'step' | 'hurt' | 'stain' | 'print'
    | 'scuff' // dust thrown by a foot or a body along `angle`: dodge, slide, skid, a heavy landing
    | 'gun' // a ship's gun firing: flash and powder smoke, scaled by radius
    | 'strike' // its ball striking a hull: dust and splinters
    | 'splash' // a ball in the sea: a column of water and a ring
  radius: number
  dest?: Point
  color: number
  angle: number
  entry?: boolean // a dolphin going back in
  far?: boolean // its splash is watched from a great ship's stern
  // Melee zone of a slash, in the swinger's own frame; shapes the smear ribbon
  zone?: import('./zones').Zone
  // Seconds a shot takes to arrive (the ball is drawn for exactly that long)
  span?: number
}
// A pickup that is playing its 0.35 s vanish (actors.ts draws it; pruned after 0.5 s)
export type Collected = { o: Point & { y?: number; kind: string; name?: string }; t0: number }
// k, id and s (0 intact, 1 hit, 2 broken) name scenery a swing can mark; plain circles carry none
// tree: a forest trunk. It stops feet and shots, and the camera boom passes it
export type Barrier = Point & { r: number; h: number; k?: Kind; id?: number; s?: number; b?: boolean; tree?: boolean; top?: number; yaw?: number; parts?: Part[]; post?: Part } // top, yaw: a stall's roof ridge (birds perch there). parts: its exact shape, r is then the circle around it; post: the plain circle as a shape
// hold: the action needs a held key (dive, reel), so a tap on the prompt cannot do it
/** A shut chest as a click sees it; near = she can open it from where she stands */
export type Coffer = Point & { y: number; deep?: boolean; near: () => boolean; open: () => void }
export type Prompt = { label: string; key: string; use: () => void; hold?: boolean }
export const blue = 0x56f4f3,
  gold = 0xffcf62
export class Simulation {
  j: Journey
  input: Input
  combat: Combat
  traffic = new Traffic()
  readonly marine = new Marine()
  readonly field?: FieldTrial
  readonly patrolled = new Set<string>() // free-roam patrol spots already fired this run (never j.flags)
  readonly wilds = new Wilds(this) // 0.20 wild sites, in memory for the run
  readonly packs = new Packs(this) // 0.25 roaming packs
  readonly props = new Props(this) // 0.26 things to smash, open and find
  readonly events = new Events(this)
  readonly contracts = new Contracts(this)
  readonly errands = new Errands(this) // side quests
  readonly deep = new Deep(this) // the sea floor
  readonly satchel = new Satchel(this) // keys 1-4
  readonly water = new Waters(this) // the five crafts, races, fishing, breath and guns
  readonly life: Life // their shared board; the HUD reads it
  glideBank = 0
  open: (panel: Overlay) => void
  emit: (e: Pulse) => void = () => {}
  cut: (p: Point) => void = () => {} // the engine cuts grass where a melee sweep passes
  douse: (p: Point, r: number) => void = () => {} // the engine puts out court braziers (a crouched Tidecall)
  notice = { title: '', time: 0, id: 0, priority: false }
  private queue: { title: string; n: number }[] = []
  recent: string[] = [] // the last toasts that mattered (3 s or longer, or a quest line), for the Journal
  savedAt = 0
  private saveWarned = { done: false }
  defeat: { source: string; progress: string; place: string } | null = null
  // 0.9 s the hero falls before the defeat card (input locked, damage ignored); the fall direction for the pose
  dying = 0
  dyingFall = 0
  // Render-only glide of the hero from where it was to where the logic now stands (lunge, boarding)
  slideFrom: Point | null = null
  slideT0 = -9
  slideDur = 0.08
  slideArc = 0
  slideDrop = 0 // start height above the landing, shed by the end of the slide
  // Last gather or touch: when and where, so the hero reaches for it
  reachT0 = -9
  reachAt: Point | null = null
  // A dialogue is open: the speaker gestures on the render clock while the sim is paused
  talking = false
  paused = true
  barriers: Barrier[] = []
  islandId = 0
  readonly world = new World(this)
  location = 0
  landName = 'Aroa'
  weather = 'Golden'
  time = 0
  private peace: { x: number; z: number; until: number } | null = null // the court of the temple just left
  y = 0
  facing = 0
  pitch = 0.137
  speed = 0
  air = 0
  vy = 0
  vx = 0
  vz = 0
  breath = 20
  swimming = false
  diving = false
  private dove = false // the dive key is a latch: once down, once up. A held key works too
  private lift = 0 // metres Jump has raised a diver over the sea bed
  private gasped = false // this breath has run out already
  climb = false
  grade = 0 // slope of the ground under a run, smoothed: rise per metre along the way
  private seated: Barrier[] | null = null // the solids she was last set among
  private raised = false // stands on a solid, not on the ground
  private held = -Infinity // keeps her up while the solids of the place are away
  crouch = false
  first = false
  glide = false
  // The manoeuvre the body is playing, and the chain of moves linked without a break
  act: { id: string; t0: number; dur: number; side: number; from?: Point; to?: Point; lift?: number; y0?: number; y1?: number; hand?: { x: number; y: number; z: number } } | null = null
  flow = { n: 0, until: 0, names: [] as string[], best: 0 }
  bank = 0 // sideways push in g, for the camera
  wet = 0
  private wantRoll = -9
  private kicked: Part | null = null
  private flipped = false // one somersault a jump
  private dashed = false // and one dash
  private kicks = 0 // two walls are not a ladder
  private apex = 0 // highest point of this airtime: a plunge is no softer than the fall it cuts short
  private groundT = -9 // when a jump was last possible (coyote time)
  private sent: { o: Coffer; best: number; t: number } | null = null // the clicked chest she is on her way to
  private jumpT = -9 // and last asked for (input buffer)
  private canCut = false // letting go early still shortens the rise
  dip = 0 // metres the camera sinks under a heavy landing
  begin(id: string, dur: number, side = 1, name = '') {
    this.act = { id, t0: this.time, dur, side }
    if (name) this.link(name)
  }
  // Moves that follow each other inside two seconds chain: a different move each time gives back breath and carries a little more speed
  link(name: string) {
    const f = this.flow, live = this.time < f.until, fresh = !live || !f.names.slice(-2).includes(name)
    f.names = live ? [...f.names.slice(-3), name] : [name]
    f.until = this.time + 1.9
    f.n = live ? f.n + +fresh : 1
    if (!fresh || f.n < 2) return
    f.best = Math.max(f.best, f.n)
    this.j.stamina = Math.min(maxStamina(this.j), this.j.stamina + Math.min(9, 2 + f.n * 1.5))
    if (f.n % 5 === 0) { this.combat.stormGain(8); this.pulse('spark', 1.6, this.j, gold) }
  }
  // Your ship that sank this session stays on the surface as a wreck
  wrecks: Body[] = []
  groundItems: GroundItem[] = []
  private readonly rung = new WeakSet<GroundItem>() // drops that already made their sound
  motes: Mote[] = []
  private bagSaid = -99
  sailSpeed = 0
  boatYaw = 0
  dockTimer = 0
  lastLook = 0
  staminaTime = 0
  stepTime = 0
  dodgeAngle = 0
  prompt: Prompt | null = null
  focus?: POI
  points: POI[] = []
  collected: Collected[] = []
  caveSites: POI[] = []
  nearby: POI[] = []
  private room: Dungeon | null = null // whose points are cached
  memory = ''
  raceTime = 0
  trigger = 0
  lastSave = 0
  shake = 0
  scrapeT = -9
  onRock = false // the last hullClear() was stopped by a boulder
  recentMove = 0
  deferSave = 0
  constructor(j: Journey, input: Input, open: (panel: Overlay) => void, scenario?: ScenarioId) {
    this.j = j
    this.input = input
    this.open = open
    this.time = j.playtimeMs / 1000
    this.groundItems = (j.left ?? []).map((item, i) => ({ item, ...beside(j, i), age: 0 }))
    this.raceTime = j.checkpoint || this.time
    populateMap()
    // Loot ids are coordinate-based; an entry that matches no current id (an older save's scheme) is dropped quietly
    const ids = new Set(markers.map((o) => o.id))
    j.spent = j.spent.filter((id) => ids.has(id) || id.startsWith('tomb_')) // a temple's cleared rooms live there too
    j.moored ??= null // saves from before 0.16 have neither field
    j.fights ??= {}
    this.combat = new Combat(this)
    this.life = new Life(this)
    if (j.cave >= 0) this.delve = new Director(this)
    this.position()
    if (scenario) this.field = new FieldTrial(scenario, this)
    this.refresh()
    this.seek(0)
  }
  get settings() {
    return this.j.settings
  }
  configure(options: Journey['settings']) {
    this.j.settings = options
    this.persist()
  }
  followStory(turn = true) {
    this.j.pin = null
    const p = this.goal
    if (p && turn) this.j.yaw = angle(this.j, p)
    this.persist()
  }
  get sailing() {
    return this.j.aboard !== -1
  }
  /** The temple floor being played, null above ground (delve/director.ts) */
  delve: Director | null = null
  descend(site: number, depth: number, omens: string[]) {
    const j = this.j
    if (j.delve?.run) bank(this) // another temple's hoard is paid before this one is opened
    const run = newRun(j, site, depth, omens)
    const d = (j.delve ??= newDelve())
    d.run = run
    d.runs++
    this.enter(site)
  }
  takeBoon(id: string) {
    const run = this.j.delve?.run
    if (!run?.offer) return
    if (run.offer.includes(id)) run.boons.push(id)
    delete run.offer
    this.store()
  }
  /** After a warden: the next floor down, with the boons and the hoard */
  deeper(omens: string[]) {
    const j = this.j,
      from = j.delve?.run
    if (!from?.done.includes('warden')) return
    j.delve!.run = newRun(j, from.site, from.depth + 1, omens, from)
    j.delve!.runs++
    this.enter(from.site)
    this.gather() // same cave, new floor
  }
  /** Leave with the hoard (surface() is the sea's height) */
  ascend() {
    const d = this.delve,
      tally = bank(this)
    this.exit()
    if (!d || !tally) return
    this.delve = d
    d.tally(tally)
  }
  // surfacing here lets a depth or omens picked too hard be chosen again
  private openRun(site: number) {
    const run = this.j.delve!.run!,
      caches = hoardCaches(run),
      hoard = `${run.gold} guanín and ${caches} War ${caches === 1 ? 'Cache' : 'Caches'}`
    this.talk(
      [`${header(site)}|Your run at depth ${run.depth} is still open. The hoard holds ${hoard}.`],
      (answer) => {
        if (answer === 'resume') this.enter(site)
        else if (answer === 'surface' && bank(this)) this.brief(`Surfaced with ${hoard}`, 4, true)
      },
      ['Resume the run', 'Surface with the hoard', 'resume', 'surface'],
    )
  }
  /** The current story beat plays inside this temple */
  storyAt(site: number) {
    return !!this.task?.inside && campaign[this.j.mission].site === site
  }
  get below() {
    return this.j.cave >= 0
  }
  get night() {
    return daylight(this.j.hour) < 0.23
  }
  get flashback() {
    return campaign[this.j.mission]?.id === '1-1' && this.j.beat === 2
  }
  get drowning() {
    return campaign[this.j.mission]?.id === 'P-2' && this.j.beat === 1
  }
  get task() {
    return current(this.j)
  }
  get goal() {
    return this.delve?.run ? (this.delve.objective.at ?? undefined) : waypoint(this.j)
  }
  get storm() {
    return this.weather === 'Storm'
  }
  /** The open world is awake: packs, wild places, events and loot. Lab trials, chambers and the story's set pieces keep it out */
  get living() {
    return !this.field && !this.below && !this.flashback && !this.drowning && this.task?.kind !== 'race' && !this.water.regatta.run
  }
  /** The level of the land (and the sea floor round it) at a point */
  landLevel(p: Point) {
    const { tide } = this.j
    return this.location < 8 ? levelAt(tide.tier, this.location, tide.depth, p, landFloor(this.j)) : areaLevel(this.j)
  }
  get inBattle() {
    return this.combat.live.length > 0
  }
  get maxBreath() {
    return (has(this.j, 'deep_breath') || has(this.j, 'spirit_reef') ? 90 : 45) + this.deep.extra + 1.4 * (this.water.level('dive') - 1)
  }
  get atSea() {
    return this.swimming || this.sailing
  }
  get riding() {
    return this.sailing ? vessels[this.j.aboard].name : ''
  }
  get questPresent() {
    // an inside beat plays in its own temple only
    return !!this.task && !!this.task.inside === this.below && (!this.below || this.j.cave === campaign[this.j.mission].site)
  }
  /** The temple underfoot (meaningful while `below`) */
  get temple() {
    return dungeonFor(this.j)
  }
  floor(p: Point, feet = 9) {
    return this.below ? this.temple.floor(p) : this.deep.floorAt(p, feet)
  }
  /** What carries a body whose feet are at `y`: the ground, or the top of a rock, a step or a deck it can step on */
  footing(p: Point, y: number) {
    const bed = this.floor(p, y)
    return this.below ? bed : Math.max(bed, deckAt(this.near(p), p.x, p.z, y))
  }
  /** The same for the hero, with the parts already looked up */
  private carry(list: Part[], x: number, z: number, y: number, up = STEP) {
    SPOT.x = x
    SPOT.z = z
    return Math.max(this.floor(SPOT, y), deckAt(list, x, z, y, up), this.held)
  }
  /** Rise per metre along x and z under feet at `y`. A step or an edge is no slope: each axis takes the gentler of its two sides. On a crest or in a gully both read flat, so the way she goes (ux, uz) is looked at too */
  private lie(list: Part[], x: number, z: number, y: number, out: Point, ux = 0, uz = 0) {
    const e = 0.3, h = this.carry(list, x, z, y)
    out.x = gentler(this.carry(list, x + e, z, y, 1.2) - h, h - this.carry(list, x - e, z, y, 1.2)) / e
    out.z = gentler(this.carry(list, x, z + e, y, 1.2) - h, h - this.carry(list, x, z - e, y, 1.2)) / e
    const along = ux || uz ? gentler(this.carry(list, x + ux * e, z + uz * e, y, 1.2) - h, h - this.carry(list, x - ux * e, z - uz * e, y, 1.2)) / e : 0
    if (Math.abs(along) > Math.hypot(out.x, out.z)) { out.x = ux * along; out.z = uz * along }
    return Math.hypot(out.x, out.z)
  }
  /** How far the way jumps up in one place between a and b (EDGE): next to nothing on a slope, all of its height at a riser */
  private riser(list: Part[], ax: number, az: number, bx: number, bz: number, y: number) {
    let a = this.carry(list, ax, az, y), b = this.carry(list, bx, bz, y)
    for (let n = 0; n < 8; n++) {
      const x = (ax + bx) / 2, z = (az + bz) / 2, m = this.carry(list, x, z, y)
      if (m - a > b - m) { b = m; bx = x; bz = z }
      else { a = m; ax = x; az = z }
    }
    EDGE.x = bx
    EDGE.z = bz
    return b - a
  }
  /** Shallow enough to stand, with no room to stand up in */
  private low(list: Part[], x: number, z: number) {
    const bed = this.carry(list, x, z, this.y)
    return bed > -0.6 && roofAt(list, x, z, bed + 0.1, 0) < bed + HERO.tall
  }
  /** The land as a wall: a riser higher than a step stops the body, and the way goes on along it */
  private bar(from: Point, next: Point, y: number) {
    for (let n = 0; n < 4; n++) {
      const dx = next.x - from.x, dz = next.z - from.z, far = Math.hypot(dx, dz)
      if (far < 1e-6) return
      const x = next.x + (dx / far) * HERO.r, z = next.z + (dz / far) * HERO.r
      SPOT.x = x; SPOT.z = z
      if (this.floor(SPOT, y) <= y + STEP || this.riser(NOTHING, from.x, from.z, x, z, y) <= STEP) return
      let nx = 0, nz = 0 // up the riser: the high side of a small ring round the place
      for (let k = 0; k < 16; k++) {
        const u = Math.cos(k * 0.3927), v = Math.sin(k * 0.3927)
        SPOT.x = EDGE.x + u * 0.1; SPOT.z = EDGE.z + v * 0.1
        const h = this.floor(SPOT, y)
        nx += u * h; nz += v * h
      }
      const len = Math.hypot(nx, nz), into = len > 1e-6 ? (dx * nx + dz * nz) / len : 0
      if (into <= 0 || n === 3) break
      next.x -= (nx / len) * (into + 0.002 * n)
      next.z -= (nz / len) * (into + 0.002 * n)
    }
    next.x = from.x
    next.z = from.z
  }
  get swell() { return this.storm ? 4 : this.field?.mode === 'broadside' ? 2.85 : this.water.sea }
  surface(p: Point) {
    return tide(p.x, p.z, this.time, this.swell)
  }
  hull(p: Point, yaw: number, large: boolean) {
    return buoyancy(p, yaw, large ? 9.2 : 2.3, large ? 3.4 : .68, (sample) => this.surface(sample))
  }
  /** The Tidecall key belongs to the fishing line: from the first cast to the stowed rod, and on any deck lying still */
  get fishingMode() {
    return this.water.angling.active || !!this.water.line.dive || (this.sailing && this.water.angling.ready().ok)
  }
  fish(dt: number) {
    this.marine.tick(dt)
  }
  // priority: a quest or reward line. Chatter of 1.5 s or less never overwrites one, and a second priority line waits its turn (3 deep)
  brief(title: string, n = 3, priority = false) {
    if ((priority || n >= 2) && this.recent.at(-1) !== title) this.recent = [...this.recent.slice(-5), title]
    const busy = this.notice.time > 0 && this.notice.priority
    if (busy && priority) {
      if (this.queue.length < 3) this.queue.push({ title, n })
      return
    }
    if (busy && n <= 1.5) return
    this.notice = { title, time: n, id: this.notice.id + 1, priority }
  }
  // Counts the toast down; when it ends the next queued priority line takes its place
  tickNotice(dt: number) {
    this.notice.time -= dt
    if (this.notice.time <= 0 && this.queue.length) {
      const q = this.queue.shift()!
      this.notice = { title: q.title, time: q.n, id: this.notice.id + 1, priority: true }
    }
  }
  key(k: Action) {
    return keyLabel(this.settings.binds[k])
  }
  // Standing on dry land with deep water within a few strides ahead (the one-shot dive tip)
  get shoreAhead() {
    if (this.swimming || this.sailing || this.below || this.floor(this.j) < -0.3) return false
    const { x, z, yaw } = this.j
    return [2.5, 4].some((d) => this.floor({ x: x + Math.sin(yaw) * d, z: z - Math.cos(yaw) * d }) < -0.9)
  }
  pulse(kind: Pulse['kind'], radius = 1, p: Point = this.j, color = blue, dest?: Point, angle = this.facing, zone?: Pulse['zone'], span?: number) {
    this.emit({
      kind,
      radius,
      p: { x: p.x, z: p.z },
      y: p === this.j ? this.y : Math.max(-0.35, this.floor(p)),
      color,
      dest: dest && { x: dest.x, z: dest.z },
      angle,
      zone,
      span,
    })
  }
  /** Dust off dry ground, thrown towards `angle`. In the shallows the same foot throws water */
  private scuff(radius: number, angle: number) {
    if (this.y > 0.2) this.pulse('scuff', radius, this.j, blue, undefined, angle)
    else this.pulse('step', radius, this.j, blue)
  }
  menu(panel: Overlay) {
    this.talking = panel.type === 'dialogue'
    this.paused = true
    this.input.reset()
    this.open(panel)
  }
  talk(lines: string[], finish?: Overlay['finish'], choice?: Choice, title?: string) {
    this.menu({ type: 'dialogue', lines, finish, choice, title })
    sound.play('select')
  }
  persist() {
    this.deferSave = this.time + 0.25
  }
  store() {
    if (this.dying > 0) this.finishDie() // a close or reload during the fall saves the same state the defeat card would
    this.lastSave = this.time
    this.deferSave = 0
    // all that still lies on the ground is there again after a reload, best first
    const left = [...this.groundItems].sort((a, b) => rankOf(b) - rankOf(a)).slice(0, GROUND_MAX).map((g) => g.item)
    if (left.length) this.j.left = left
    else delete this.j.left
    const ok = !this.j.roam && saveOrWarn(this.j, this.saveWarned, (m) => this.brief(m, 8, true))
    if (ok) this.savedAt = Date.now()
    return ok
  }
  position() {
    const j = this.j
    this.facing = j.yaw
    this.boatYaw = j.yaw
    this.pitch = 0.14
    this.vx = this.vz = this.vy = this.speed = this.air = this.sailSpeed = 0
    this.breath = this.maxBreath
    if (this.below) this.temple.confine(j) // a save may stand in what is now stone
    this.raised = false
    if (this.drowning || j.aboard >= 0) this.y = this.drowning ? -3.5 : 0
    else this.alight(-0.87)
    this.swimming = !this.sailing && this.y < -0.58
    this.diving = this.drowning
    this.dove = this.gasped = false
    this.lift = 0
    this.combat.reset()
    this.settle()
    this.refresh()
  }
  private refloat() {
    const j = this.j
    overlap(this, j.aboard, j.x, j.z, this.boatYaw)
    if (HIT.deep <= FENDER) return // only touching: she can still be sailed off
    const at = berth(this, j.aboard, j, this.boatYaw)
    j.x = at.x
    j.z = at.z
    j.yaw = this.boatYaw = this.facing = at.yaw
  }
  /** Puts her on what is here: the ground, a deck, or the water, where she floats at `least` */
  private alight(least: number) {
    const low = Math.max(least, this.floor(this.j))
    this.y = Math.max(low, this.footing(this.j, low))
  }
  // The solids of a place come after the hero: a save, a warp or a rebuilt island may find her inside one. Once per list she is put on its top, if it is one she can get up to, or on free ground
  private settle() {
    const j = this.j
    this.held = this.raised && !this.barriers.length && !this.below ? this.y : -Infinity
    this.seated = this.barriers
    if (this.sailing && !this.below) this.refloat() // a save from before hulls met rock may hold one inside it
    if (this.below || this.sailing || this.swimming || this.drowning || this.act?.id === 'vault') return
    let list = this.near(j)
    if (deepest(list, j.x, j.z, this.y, HERO) <= 0.03) return
    const top = deckAt(list, j.x, j.z, this.y, 2.2)
    if (this.air === 0 && top > this.y && deepest(list, j.x, j.z, top, HERO) <= 0.03 && this.lie(list, j.x, j.z, top, LIE) < STEEP) { this.y = top; return }
    const at = { x: j.x, z: j.z }, low = this.floor(j)
    this.confine(at)
    for (let n = 0; n < 96; n++) {
      list = this.near(at)
      const h = this.floor(at)
      if (h > -0.5 && Math.abs(h - low) < 2.5 && deepest(list, at.x, at.z, h, HERO) <= 0.03 && this.lie(list, at.x, at.z, h, LIE) < STEEP) break
      const a = n * 0.5236, d = 0.8 * (1 + Math.floor(n / 12)) // rings round the place she asked for
      at.x = j.x + Math.sin(a) * d
      at.z = j.z - Math.cos(a) * d
    }
    j.x = at.x
    j.z = at.z
    if (this.air === 0) this.alight(-0.87)
  }
  warp(p: Point, yaw: number, cave = -1) {
    this.water.angling.stop() // a line cannot follow you to another island
    if (cave < 0 && this.delve) this.combat.reset()
    const left = cave !== this.j.cave
    Object.assign(this.j, { x: p.x, z: p.z, yaw, cave, aboard: -1, pin: null })
    this.delve = cave >= 0 ? new Director(this) : null
    this.vx = this.vz = this.bank = 0
    this.act = null
    this.grounded()
    this.position()
    if (left) this.gather()
    this.persist()
  }
  /** A full pack cannot stow a legendary (stow), so on another floor it must lie beside the hero, not at its old spot; lesser drops go by the left-behind rule */
  private gather() {
    this.groundItems
      .filter((g) => rankOf(g) >= LEGENDARY)
      .forEach((g, i) => {
        Object.assign(g, beside(this.j, i), { from: undefined })
        if (this.below) this.temple.confine(g)
      })
  }
  travel(site: number) {
    if (this.inBattle || !this.living) return
    if (site < 8) this.j.home = site
    this.warp(site < 8 ? place(site, 0, 40) : place(site, 0, islands[site].rz * 0.4), site < 8 ? 0 : Math.PI)
    this.brief('Arrived · ' + islands[site].name)
    sound.play('water')
  }
  /** A found hamlet is a travel point (Atlas), with the guards of island travel */
  travelTo(id: string) {
    const w = wildSites().find((w) => w.id === id && w.kind === 'hamlet')
    if (!w || !this.j.found.includes(id) || this.inBattle || !this.living) return false
    this.j.home = w.site
    const at = { x: w.x, z: w.z + 3 } // beside the fire, within reach of Rest
    this.warp(at, angle(at, w))
    this.brief('Arrived · ' + w.name)
    sound.play('water')
    return true
  }
  rest(hour: number) {
    // a night's rest moves the sea, traffic and weather on: one game hour is a minute of play time
    const slept = (hour - this.j.hour + 24) % 24
    this.time += slept * 60
    this.j.playtimeMs += slept * 60000
    this.j.hour = hour
    restore(this.j)
    this.j.hull = vessels[this.j.ship.type].hull
    this.brief('Rested until ' + String(hour).padStart(2, '0') + ':00')
    this.persist()
  }
  enter(site: number) {
    const d = dungeonFor({ cave: site, delve: this.j.delve })
    this.warp(d.spawn, d.spawnYaw, site)
    this.brief(header(site))
    sound.play('bell')
  }
  exit() {
    const n = this.j.cave
    if (n < 0) return
    const p = markers.find((o) => o.site === n && o.kind === 'door')!
    this.warp({ x: p.x, z: p.z - 5 }, 0) // clear of the lintel, so the boom has room
    this.peace = { x: p.x, z: p.z, until: this.time + PEACE_SECS }
    sound.play('water')
  }
  /** Just surfaced and still at the temple mouth: nothing roaming or chance-met takes notice. Story fights, patrols and wild camps do not ask */
  get hushed() {
    const p = this.peace
    return !!p && this.time < p.until && dist(this.j, p) < PEACE_REACH
  }
  // A claimed vessel stays claimed: the crew joins once, and a lesser hull never replaces the ship you own
  claimShip(ship: Sail) {
    const j = this.j,
      tag = `claimed_${ship.index}`
    if (has(j, tag)) return
    flag(j, tag)
    this.traffic.chartered.add(ship.index)
    this.board(ship.type, ship, ship.yaw)
    if (vessels[ship.type].hull > vessels[j.ship.type].hull) j.ship.type = ship.type
    j.ship.crew = Math.min(30, j.ship.crew + (ship.type === 0 ? 1 : 4))
    this.brief('Crew joined · ' + vessels[ship.type].name)
  }
  board(type: number, p: Point, yaw = 0, keepHull = false) {
    const j = this.j,
      hull = keepHull ? j.hull : vessels[type].hull + 100 * j.ship.tiers[0],
      at = berth(this, type, p, yaw) // a panel, a story line or an old mooring may ask for rock or pier
    if (!this.sailing && dist(j, at) < 14) this.slideTo(j, 0.6, 0.5) // climbs over the gunwale instead of jumping aboard
    Object.assign(j, {
      x: at.x,
      z: at.z,
      yaw: at.yaw,
      cave: -1,
      aboard: type,
      hull,
      moored: null, // the ship you board is the one that was waiting, never a second copy
    })
    this.boatYaw = this.facing = at.yaw
    this.marine.reset()
    this.sailSpeed = this.vx = this.vz = this.vy = 0
    this.pitch = 0.19
    this.dockTimer = 0.5
    this.diving = this.swimming = this.raised = false
    this.held = -Infinity
    this.y = 0
    this.brief(
      (type === 4 ? j.ship.name : vessels[type].name) + ' · ' + this.key('interact') + ' to disembark',
    )
    sound.play('water')
    this.persist()
  }
  leave() {
    const j = this.j
    if (!this.sailing) return
    const a = nearSite(j),
      dock = place(a.id, 0, -11),
      d = dist(j, dock)
    const hull = { x: j.x, z: j.z, yaw: this.boatYaw, type: j.aboard }
    const deckY = this.y
    const from = { x: j.x, z: j.z }
    j.aboard = -1
    this.marine.hook = this.marine.drop = null
    this.sailSpeed = 0
    this.dockTimer = 0.4
    // Off the pier the ship stays where you left it (saved), riding the swell until you board it again
    j.moored = this.water.lent ? j.moored : a.id < 8 && d <= 24 ? null : hull // a harbour's ship goes home by herself
    if (a.id < 8 && d <= 24) {
      this.confine(dock, undefined, Math.max(-0.7, this.floor(dock)))
      j.x = dock.x
      j.z = dock.z
      j.yaw = Math.PI
      this.facing = j.yaw
    } else {
      // Step off the hull, never out of its middle (the camera would sit inside the planks): abeam, on the shoreward side
      const off = hull.type >= 4 ? 6.4 : hull.type === 3 ? 2.7 : 1.2,
        sides = [hull.yaw + Math.PI / 2, hull.yaw - Math.PI / 2].map((a) => step(hull, a, off))
      // never into a rock: the shoreward side, the other, then the nearest free spot round her
      if (this.floor(sides[1]) > this.floor(sides[0])) sides.reverse()
      for (let r = off; r <= off + 8; r += 1) for (let k = 0; k < 16; k++) sides.push(step(hull, hull.yaw + Math.PI / 2 + (k * Math.PI) / 8, r))
      const free = sides.find((q) => !push(this.near(q), { x: q.x, z: q.z }, Math.max(-0.7, this.floor(q)), HERO))
      Object.assign(j, free ?? sides[0])
    }
    this.alight(-0.7)
    if (dist(from, j) < 14) this.slideTo(from, 0.6, 0.5, Math.max(0, deckY - this.y)) // vaults the rail from deck height
    this.swimming = this.y < -0.5
    this.vy = 0
    sound.play('water')
    this.persist()
  }
  // The render glides from `from` to the logic position over `dur` s; the logic itself never moves slowly
  slideTo(from: Point, dur: number, arc = 0, drop = 0) {
    this.slideDrop = drop
    this.slideFrom = { x: from.x, z: from.z }
    this.slideT0 = this.time
    this.slideDur = dur
    this.slideArc = arc
  }
  die() {
    if (this.dying > 0) return
    const j = this.j,
      m = campaign[j.mission],
      c = this.combat,
      near = c.nearest
    if (m && j.missionTimes[m.id]) j.missionTimes[m.id].deaths++
    // fall away from the blow, shaped by the side it landed on (as a foe's body falls)
    this.dyingFall = fallOf({ yaw: this.facing, knockDir: near ? angle(near, j) : this.facing + Math.PI, hitZone: c.hitZone ?? undefined } as Body)
    this.dying = 0.9
  }
  private finishDie() {
    this.dying = 0
    const j = this.j,
      source = this.combat.lastHitBy,
      reset = this.task?.kind === 'fight' || this.task?.kind === 'fleet' ? this.task.count : 0
    restore(j)
    this.delve?.fall()
    const room = this.below,
      point = room ? this.temple.spawn : returnPoint(j)
    this.warp(point, room ? this.temple.spawnYaw : 0, room ? j.cave : -1)
    if (reset) j.done = 0
    this.defeat = { source, progress: reset ? `0/${reset}` : '', place: room ? header(j.cave) : siteName(j) }
    this.menu({ type: 'defeat' })
    this.store()
  }
  progress(choice = '') {
    const j = this.j,
      prev = campaign[j.mission],
      before = this.task
    if (!before || !prev) return
    const message = advance(j, choice)
    if (prev.id === '3-4' && before.kind === 'talk' && before.label.startsWith('Meet')) this.world.burn(5) // Ibarra: "The village is to burn tonight"
    if (message) {
      this.brief(message, 4, true)
      const act = campaign[j.mission]?.act ?? 5
      if (act !== prev.act && act < 4)
        this.brief(`${chapters[act]} · New art style: ${storyLook(act)}${this.settings.look === 'Story' ? '' : ' (in Settings)'}`, 5, true)
      sound.play('clear')
    } else sound.play('bell')
    const t = this.task
    const p = this.goal
    this.trigger = 0.3
    if (t?.kind === 'race' && !this.sailing) {
      this.board(0, place(0, 0, -17))
      this.raceTime = this.time
      j.checkpoint = this.time
    }
    if (this.drowning) {
      this.warp(gate, angle(gate, p!))
      this.y = -3.6
      this.shake = 0.41
      this.pitch = 0.09
      sound.play('burst')
    }
    if (prev.id === 'P-2' && message) {
      this.warp(place(0, -5, 17), 0)
      this.brief('The Tide Answers · ' + this.key('tidecall') + '  Tidecall', 4)
    }
    if (before.kind === 'door') {
      if (this.j.delve?.run?.site === prev.site) bank(this)
      this.enter(prev.site)
    }
    if (before.kind === 'exit') this.exit()
    if (t?.kind === 'night') this.brief('Rest at the marked site until nightfall')
    if (t?.kind === 'talk' && this.sailing && p && this.floor(p) > 0) this.leave()
    if (t?.kind === 'fight' && this.sailing) this.leave()
    const aim = before.kind === 'exit' ? this.goal : p
    if (
      t &&
      aim &&
      before.kind !== 'door' &&
      !this.sailing &&
      !this.drowning &&
      !this.flashback &&
      this.questPresent &&
      dist(j, aim) > 1.3
    ) {
      j.yaw = angle(j, aim)
      this.pitch = 0.15
    }
    if (choice === 'ibarra_ally') this.brief('Ibarra · The water gate will open.')
    if (choice === 'sairo_ally') this.brief('Sairo has rejoined your journey.')
    if (choice === 'ibarra_dead') this.combat.start('Raider', 3, j, 'optional')
    if (choice === 'ibarra_gone') this.brief('Ibarra · His ship slips out past the reef. No pact.')
    if (message && prev.id === '1-1') this.pulse('burst', 15, j, gold)
    this.claim()
    this.refresh()
    this.persist()
  }
  claim() {
    const got = claimCharts(this.j)
    if (!got.length) return
    this.brief(got.join(' | '), 4)
    sound.play('clear')
    this.persist()
  }
  finish(t = this.task) {
    if (!t || t.label !== this.task?.label) return
    if (t.lines.length) {
      this.talk(t.lines, (choice) => this.progress(choice), t.choice, campaign[this.j.mission]?.name)
    } else this.progress()
  }
  increment(t: Beat) {
    const j = this.j,
      p = t.points[j.done]
    if (p) {
      this.collected.push({ o: { ...p, y: this.below ? this.floor(p) : ground(p), kind: 'task' }, t0: this.time })
      this.reachT0 = this.time
      this.reachAt = p
      this.pulse('spark', 1.4, p, gold)
    }
    j.done++
    this.pulse('wave', 3, j, gold)
    sound.play('bell')
    this.persist()
    if (j.done >= t.count) {
      if (t.kind === 'race' && j.mission === 1) {
        const result = festivalResult(j, this.time - this.raceTime)
        this.finish({
          ...t,
          lines: [
            `First Catch|${result.text}`,
            result.victory
              ? 'Sairo|All right, I’ll clean the fish. You can stop grinning now.'
              : 'Sairo|Don’t worry. Liani says she’ll show you how to clean them.',
            ...t.lines,
          ],
        })
        return
      }
      this.finish(t)
      return
    }
    const q = this.goal
    if (q && !this.sailing && dist(j, q) > 1) j.yaw = angle(j, q)
  }
  activate(t: Beat) {
    const j = this.j,
      p = this.goal
    if (!p) return
    if (t.kind === 'puzzle') {
      this.puzzle(true, 5)
      return
    }
    if (t.kind === 'name') {
      this.menu({
        type: 'shipName',
        finish: (n) => {
          j.ship.name = n?.trim().slice(0, 22) || 'Free Tide'
          this.finish(t)
        },
      })
      return
    }
    if (t.kind === 'night') this.rest(21)
    if (t.kind === 'board') {
      this.board(4, p, angle(p, place(4, -39, -68)))
      j.ship.type = 4
    }
    if (t.kind === 'seal' || t.kind === 'spirit') {
      this.pulse('burst', 9, j, gold)
      if (t.statue) {
        const w = wildlife.findIndex((v) => v[0] === t.statue)
        if (w >= 0 && !j.fauna.includes(w)) j.fauna.push(w)
      }
    }
    if (t.kind === 'collect') {
      add(j.inventory, 'guava')
      this.brief('+1  Wild guava')
    }
    if (t.kind === 'talk' || t.kind === 'ending') {
      this.facing = angle(j, p)
      this.finish(t)
      return
    }
    if (t.kind === 'touch' && t.label.includes('logging')) {
      this.combat.start('Corsair', 2, p, 'camp')
      return
    }
    if (t.kind === 'touch' && t.label.includes('salt pans')) {
      this.combat.start('Raider', 2, p, 'camp')
      return
    }
    if (t.kind === 'touch' && t.label.includes('terraces')) {
      this.combat.start('Ironclad', 2, p, 'camp')
      return
    }
    this.increment(t)
  }
  /** The old ruin reward, once: by the story's dial or by a temple's rite */
  solveRuin(site: number) {
    if (has(this.j, `ruin_${site}`)) return
    flag(this.j, `ruin_${site}`)
    this.j.stones++
    add(this.j.inventory, 'jade', 2)
    xp(this.j, 90)
    this.brief('Disc restored · +1 sunstone · +2 greenstone')
    this.persist()
  }
  puzzle(main: boolean, site: number) {
    this.menu({
      type: 'puzzle',
      title: main ? 'Stars Over Itana' : header(site),
      value: site,
      finish: () => {
        if (main) this.finish()
        else this.solveRuin(site)
        sound.play('clear')
        this.pulse('burst', 12, this.j, gold)
      },
    })
  }
  side(n: number) {
    const j = this.j,
      [name, title, ask, item, num, reply] = elders[n],
      started = `quest_${n}_begun`,
      done = `quest_${n}_done`
    if (has(j, done)) {
      this.talk([
        `${name}|${reply}`,
        `Amana|${unity(j) >= 52 ? 'The shores stand together now.' : 'One more fire for the council.'}`,
      ])
      return
    }
    if (!has(j, started)) {
      this.talk(
        [`${name}|${ask}`, `Amana|I’ll see what I can find.`],
        () => {
          flag(j, started)
          j.tracks.push(n)
          this.brief('New island story · ' + title)
          this.persist()
        },
        undefined,
        title,
      )
      return
    }
    if ((j.inventory[item] || 0) < num) {
      this.talk([
        `${name}|${ask}`,
        `Amana|${j.inventory[item] || 0} of ${num} so far. I’ll check the trails and the market.`,
      ])
      return
    }
    const k = keeperChoices[n]
    this.talk(
      [`${name}|${reply}`, `${name}|${k.prompt}`],
      (answer) => {
        const pick = answer === `keeper_${n}_b` ? 1 : 0
        flag(j, done)
        flag(j, `keeper_${n}_${pick ? 'b' : 'a'}`)
        add(j.inventory, item, -num)
        xp(j, 100)
        earn(j, 20)
        if (n === 0 || n === 3 || n === 5) add(j.inventory, 'knot')
        if (n === 2) add(j.inventory, 'salve', 2)
        if (n === 4) j.ship.tiers[1] = Math.max(2, j.ship.tiers[1])
        if (n === 6) j.stones++
        this.brief(`${title} · +3 unity`, 5, true)
        this.talk([k.replies[pick]])
        this.persist()
        sound.play('clear')
      },
      [k.options[0], k.options[1], `keeper_${n}_a`, `keeper_${n}_b`],
      title,
    )
  }
  use(o: POI) {
    const j = this.j,
      n = o.n
    this.persist()
    if (o.flag && has(j, o.flag)) return
    switch (o.kind) {
      case 'stele':
        readStele(this, o)
        return
      case 'shrine':
        touchShrine(this)
        return
      case 'market':
        this.menu({ type: 'market', value: o.site })
        return
      case 'cache':
        this.menu({ type: 'storage' })
        return
      case 'pier':
        this.menu({ type: 'sail', value: o.site })
        return
      case 'fire':
        j.home = o.site
        this.menu({ type: 'rest' })
        return
      case 'guide':
        this.talk([
          `${o.name}|${n === 1 ? (has(j, 'sairo_ally') ? 'I have a boat to mend and a race to lose.' : 'Save some energy for the race, pilot.') : n === 2 ? 'Do you think they’ll let me race next year?' : has(j, 'iri_returned') ? 'She never missed a race, your mother. She said it was the best way to see every family at once.' : 'When the shallows shine silver, the fish are close. The tide remembers what people forget.'}`,
        ])
        return
      case 'chief':
        this.side(n)
        return
      case 'door':
        // the story walks straight in, an open run asks whether to resume it, else the threshold asks how deep
        // the story walks its own floor: a run left here is paid out first
        if (this.storyAt(o.site) && this.j.delve?.run?.site === o.site) bank(this)
        if (this.storyAt(o.site)) this.enter(o.site)
        else if (this.j.delve?.run?.site === o.site) this.openRun(o.site)
        else this.menu({ type: 'delve', value: o.site })
        return
      case 'exit':
        // a closed card opens again here: it offers both the next floor and the surface
        if (this.delve?.run?.done.includes('warden')) this.menu({ type: 'delve', value: o.site, title: 'deeper' })
        else this.exit()
        return
      case 'ruin':
        // in a run the rite chamber is the puzzle
        if (this.delve?.run) this.brief(this.delve.rite.prompt, 4, true)
        else this.puzzle(false, n)
        return
      case 'inscription':
        const tablet = this.delve?.read(n) ?? LORE[o.site].tablets[n]
        this.talk([`${header(o.site)}|${inscriptions[o.site][n]}`, `${header(o.site)}|${tablet}`], () => {
          const key = `inscription_${o.site * 2 + n}`
          if (!has(j, key)) {
            flag(j, key)
            xp(j, 30)
            this.persist()
          }
        })
        return
      case 'loot':
        add(j.inventory, o.name)
        j.spent.push(o.id)
        this.brief('+1  ' + items[o.name].name)
        break
      case 'relic':
        flag(j, o.flag)
        this.brief('A voice returns to the shrine · +½ unity')
        break
      case 'song':
        flag(j, o.flag)
        if (count(j, 'song_') % 2 === 0) j.stones++
        this.brief('Fisher song · ' + count(j, 'song_') + ' / 10 fragments')
        break
      case 'echo':
        flag(j, o.flag)
        this.talk([`Echo of the sea|${echoes[n]}`])
        break
      case 'courts':
        flag(j, o.flag)
        j.stones++
        restore(j)
        this.brief(o.name + ' awakened · +20 vitality · +2 unity')
        break
      case 'flotilla':
        flag(j, o.flag)
        add(j.inventory, 'part')
        earn(j, 35)
        if (count(j, 'cargo_') % 3 === 0) add(j.inventory, 'knot')
        this.brief('Flotilla cargo · +35 guanín · ship parts')
        break
      case 'animal':
        if (!j.fauna.includes(n)) {
          j.fauna.push(n)
          if (j.fauna.length === 7) add(j.inventory, 'sunbird')
          xp(j, 25)
        }
        this.talk([`${wildlife[n][1]}|${wildlife[n][2]}`])
        return
      case 'outpost':
        this.talk(
          [
            `Officer|A pilot of ${islands[j.home].name}. What is your business here?`,
            `Amana|I’ve come for the people in your camp.`,
          ],
          (answer) => {
            if (answer === 'parley' && unity(j) >= 5 + n * 2) {
              flag(j, o.flag)
              this.brief('Parley accepted · Watch liberated')
              xp(j, 100)
              this.persist()
            } else {
              if (answer === 'parley') this.brief('Not enough unity · Parley refused')
              this.combat.start('Officer', 5, o, 'watch', o.flag)
            }
          },
          ['Parley · ' + (5 + n * 2) + ' unity', 'Challenge', 'parley', 'challenge'],
          o.name,
        )
        return
      case 'bounty':
        this.combat.start(o.name, 1, o, 'bounty', o.flag)
        return
    }
    sound.play('bell')
    this.reachT0 = this.time
    this.reachAt = o
    this.pulse('spark', 2, o, gold)
    if (['loot', 'flotilla', 'relic', 'song', 'echo'].includes(o.kind)) this.collected.push({ o, t0: this.time })
    if (o.kind === 'loot') this.life.did('gather', o)
    xp(j, o.kind === 'loot' ? 4 : 25)
  }
  refresh() {
    const j = this.j,
      s = nearSite(j)
    this.location = s.id
    const temple = this.below ? this.temple : null
    if (this.room !== temple) {
      this.room = temple
      this.caveSites = temple?.pois() ?? []
    }
    const poi = this.below ? this.caveSites : markers
    this.points = poi.filter(
      (o) =>
        Math.abs(j.x - o.x) < 184 &&
        Math.abs(j.z - o.z) < 184 &&
        (!o.flag || !has(j, o.flag)) &&
        (o.kind !== 'ruin' || !this.delve?.run) && // in a run the rite chamber is its own puzzle
        (o.kind !== 'echo' || this.night || this.combat.vision > 0) &&
        (o.kind !== 'loot' || !j.spent.includes(o.id)) &&
        (o.kind !== 'guide' || o.n === 0
          ? !(o.kind === 'guide' && has(j, 'iri_gone') && !has(j, 'iri_returned'))
          : o.n === 1
            ? !has(j, 'council_called') || (has(j, 'sairo_ally') && !has(j, 'sairo_dead'))
            : !has(j, 'p_drowned') || has(j, 'liani_free')),
    )
    this.nearby = this.points.filter((o) => dist(j, o) < 39)
    this.landName = this.below ? header(j.cave) : dist(s, j) > Math.max(s.rx, s.rz) + 45 ? zone(j) : s.name
    if (!this.below && bare(j, s) > 0 && s.id < 26 && !j.discovered.includes(s.id)) {
      j.discovered.push(s.id)
      xp(j, 25)
      this.brief('Discovered · ' + s.name)
      this.persist()
    }
    discoverLandmarks(this)
    this.claim()
    if (!this.below && s.id < 8 && dist(j, village(s.id)) < 43) j.home = s.id
    for (const a of islands)
      if (dist(a, j) < Math.min(a.rx, a.rz) + 230 && !j.seen.includes(a.id)) j.seen.push(a.id)
    const h = j.hour
    this.weather = this.below
      ? 'Underground'
      : this.drowning
        ? 'Beneath the tide'
        : this.flashback ||
            (campaign[j.mission]?.act === 4 && !has(j, 'valderrama_dead')) ||
            (has(j, 'sovereign') && Math.floor(this.time / 158) % 6 === 2)
          ? 'Storm'
          : this.night
            ? 'Night'
            : h < 9 || h > 16
              ? 'Golden'
              : Math.floor(this.time / 127) % 4 === 2
                ? 'Mist'
                : Math.floor(this.time / 127) % 4 === 3
                  ? 'Breeze'
                  : 'Clear'
  }
  seek(dt: number) {
    const j = this.j,
      t = this.task,
      goal = this.goal,
      d = goal ? dist(j, goal) : Infinity
    const offer = (label: string, action: () => void, key: Action = 'interact', hold = false) => {
      this.prompt = { label, key: this.key(key), use: action, hold }
      if (key === 'interact' && this.input.hit(key)) action()
    }
    this.prompt = null
    this.focus = undefined
    if (this.trigger > 0 || (this.paused && dt > 0)) return
    const race = this.water.regatta.run
    if (race) {
      // only a pilot who has stopped is asked: E in mid race must not end it
      if (race.t > 5 && this.speed < 1.2 && dt > 0) offer('Leave the course', () => this.water.regatta.quit())
      return
    }
    if (this.water.angling.active) {
      if (this.water.angling.phase !== 'fight') this.prompt = { label: 'Stow the line', key: this.key('interact'), use: () => this.water.angling.stop() }
      return
    }
    // rite parts and kegs stay usable with foes standing
    const hand = this.delve?.prompt()
    if (hand && (hand.fight || !this.combat.mobs.length)) {
      offer(hand.label, hand.use)
      return
    }
    // a story fight in reach takes over from a pack fight (14 is its range below)
    if (this.combat.mobs.length && !(this.combat.pack && t?.kind === 'fight' && this.questPresent && d < 14)) {
      if (this.sailing && this.combat.canGrapple())
        offer('Board the vessel', () => this.combat.grapple(), 'dive')
      return
    }
    if (t && this.questPresent && goal) {
      const range =
        t.kind === 'fleet'
          ? 75
          : t.kind === 'reach'
            ? 13
            : t.kind === 'race'
              ? 8
              : t.kind === 'trail'
                ? 7
                : t.kind === 'fight'
                  ? 14
                  : t.kind === 'cast'
                    ? 14
                    : t.kind === 'board'
                      ? 14
                      : t.kind === 'dive'
                        ? 6.5
                        : t.kind === 'collect'
                          ? 3.9
                          : t.kind === 'talk'
                            ? j.mission === 0 && j.beat === 0
                              ? 7.68
                              : 5.15
                            : t.kind === 'touch' && this.atSea
                              ? 9
                              : 4.5
      if (d < range) {
        if (t.kind === 'fleet' || t.kind === 'fight') {
          this.combat.start(t.enemy ?? 'Patrol', t.count, goal, t.kind === 'fleet' ? 'naval' : 'quest')
          return
        }
        if (t.kind === 'race' || t.kind === 'reach' || t.kind === 'trail' || t.kind === 'dive') {
          if (t.kind === 'dive' && this.y > -1.5) {
            if (this.sailing) offer('Disembark to dive', () => this.leave())
            else offer('Press to dive', () => {}, 'dive', true)
            return
          }
          this.increment(t)
          return
        }
        if (t.kind === 'cast') {
          offer(
            t.label,
            () => {
              this.combat.power(t.key as Action, true)
            },
            t.key as Action,
          )
          return
        }
        if (this.sailing && t.kind !== 'board' && this.floor(goal) > -0.5) {
          offer('Disembark', () => this.leave())
          return
        }
        const label = t.speaker
          ? 'Speak with ' + t.speaker
          : t.kind === 'collect'
            ? 'Pick up wild guava'
            : t.kind === 'spirit'
              ? t.label
              : t.label
        offer(label, () => this.activate(t))
        return
      }
    }
    const ship = this.traffic.nearby(j)
    if (
      ship &&
      this.atSea &&
      !this.diving &&
      !this.drowning &&
      this.dockTimer <= 0 &&
      t?.kind !== 'race' &&
      t?.kind !== 'dive'
    ) {
      const claim = () => this.claimShip(ship)
      if (ship.friendly || ship.type < 3) {
        offer('Board ' + vessels[ship.type].name, claim)
        return
      }
      if (ship.type >= 3 && has(j, 'p_drowned')) {
        offer('Challenge the patrol', () => {
          this.traffic.chartered.add(ship.index)
          this.combat.start('Patrol', 1, ship, 'bounty', `bounty_${ship.index + 20}`)
        })
        return
      }
    }
    if (this.sailing) {
      const line = this.water.prompt() // the deep line's buoy, or the start posts of a race
      if (line) {
        offer(line.label, line.use)
        return
      }
      const pier = dist(j, place(this.location, 0, -11)) <= 24, again = this.water.again()
      // "again" only out over swimming water: at a pier or a beach the same key still steps ashore
      if (again && !pier && this.floor(j) < -1.5) {
        offer(again.label, again.use)
        return
      }
      if (!pier && this.fishingMode && Math.abs(this.sailSpeed) < 1.5 && !this.input.press.has('interact')) {
        offer('Take up the fishing line', () => {}, 'tidecall', true)
        return
      }
      if (this.dockTimer <= 0 && t?.kind !== 'race')
        offer(pier ? 'Step onto the pier' : 'Disembark', () =>
          this.leave(),
        )
      return
    }
    const m = j.moored
    if (m && !this.below && !this.drowning && !this.diving && this.dockTimer <= 0 && dist(j, m) < 8 && !(this.water.shore() && Math.abs(delta(j.yaw, angle(j, m))) > 0.8)) {
      offer('Board ' + (m.type === 4 ? j.ship.name : vessels[m.type].name), () => this.board(m.type, m, m.yaw, true))
      return
    }
    const ladder = this.swimming && !this.drowning && !this.diving ? pierSide(j) : null // beside the planks: up first, the vessels are called from there
    let best = Infinity
    for (const o of this.nearby) {
      const delta = dist(j, o),
        r =
          o.kind === 'exit'
            ? 1.99
            : o.kind === 'loot'
              ? 2.5
              : o.kind === 'pier'
                ? 8
                : o.kind === 'outpost'
                  ? 13
                  : o.kind === 'bounty'
                    ? 22
                    : 4.3
      if (delta > r || (o.kind === 'pier' && ladder) || (this.diving && /^(pier|outpost|bounty|door)$/.test(o.kind))) continue
      if (t?.speaker === o.name && this.goal && dist(o, this.goal) < 6) continue
      const score = delta + (o.kind === 'loot' ? 0.5 : 0) + (o.kind === 'animal' ? 1 : 0)
      if (score < best) {
        this.focus = o
        best = score
      }
    }
    const dock = this.water.prompt()
    if (dock && dock.d < best) {
      this.focus = undefined
      offer(dock.label, dock.use)
      return
    }
    const quest = this.errands.prompt() // a story spot nearer to you keeps its prompt
    if (quest && quest.d < best) {
      this.focus = undefined
      offer(quest.label, quest.use)
      return
    }
    if (this.focus) {
      const o = this.focus
      offer(
        o.kind === 'loot'
          ? 'Gather ' + items[o.name].name
          : o.kind === 'chief' || o.kind === 'guide'
            ? 'Speak with ' + o.name
            : o.kind === 'door'
              ? 'Enter ' + o.name
              : o.kind === 'animal'
                ? 'Observe ' + wildlife[o.n][1]
                : o.kind === 'bounty'
                  ? 'Challenge ' + o.name
                  : o.name,
        () => {
          this.use(o)
          this.refresh()
        },
      )
      return
    }
    const wild = this.deep.prompt() ?? this.props.prompt() ?? this.events.prompt() ?? this.wilds.prompt()
    if (wild) {
      offer(wild.label, wild.use)
      return
    }
    const again = this.water.again()
    if (again) {
      offer(again.label, again.use)
      return
    }
    if (this.water.shore()) {
      offer('Cast a line', () => this.water.angling.start())
      return
    }
    if (ladder) {
      offer('Climb onto the pier', () => this.climbPier(ladder))
      return
    }
    if (this.swimming && !this.drowning && !this.diving && this.dockTimer <= 0)
      offer('Call your vessel', () => {
        const type = j.moored?.type ?? j.ship.type, at = berth(this, type, j, j.yaw) // never into rock, pier or shore
        this.board(type, at, at.yaw, !!j.moored)
      })
  }
  private climbPier(to: Point) {
    const j = this.j, from = { x: j.x, z: j.z }, low = this.y
    j.x = to.x
    j.z = to.z
    this.y = this.footing(j, 0.8)
    this.vx = this.vz = this.vy = this.speed = this.air = 0
    this.swimming = false
    this.slideTo(from, 0.7, 0.35, low - this.y) // up the side and over the edge
  }
  // The whole waterline of her hull against shore, pier and rock (water/hull.ts). A hull already touching may still move out, never further in
  hullClear(p: Point, yaw = this.boatYaw) {
    const j = this.j, was = overlap(this, j.aboard, j.x, j.z, this.boatYaw), now = overlap(this, j.aboard, p.x, p.z, yaw)
    this.onRock = HIT.rock
    return now <= was + 1e-9
  }
  castProgress(a: Action) {
    const t = this.task
    if (this.questPresent && this.goal && t?.kind === 'cast' && t.key === a && dist(this.j, this.goal) < 15)
      this.finish(t)
  }
  setWeapon(i: number) {
    const j = this.j
    if (!has(j, weapons[i]?.requires)) {
      this.brief(weapons[i].hint)
      return
    }
    const req = BASE_BY_ID[WEAPON_BASE_BY_INDEX[i]]?.reqLevel ?? 1
    if (j.level < req) {
      this.brief(`${weapons[i].name} · Requires level ${req}`, 1.7)
      return
    }
    if (i === 0 && j.weapon === 0 && has(j, 'spirit_ray')) this.combat.chain = !this.combat.chain
    if (!selectSchool(j, i)) {
      this.brief('Bag full · Salvage or drop an item first', 1.7)
      return
    }
    this.brief(i === 0 && this.combat.chain ? 'Stormsong' : weapons[i].name, 1.7)
  }
  /** The shut chests a click can open now: none while a foe, a race, a rod or a helm has your hands */
  coffers(): Coffer[] {
    if (this.paused || this.trigger > 0 || this.dying > 0 || this.sailing || this.combat.mobs.length || this.water.regatta.run || this.water.angling.active || this.water.line.dive) return []
    const all = this.delve ? this.delve.coffers() : [...this.deep.coffers(), ...this.props.coffers()]
    return all.filter((o) => dist(this.j, o) < 16)
  }
  /** A clicked chest: she goes to it and opens it */
  send(o: Coffer) {
    this.sent = { o, best: Infinity, t: this.time }
  }
  // The way to the clicked chest, null when there is none. Your own step, a key or a foe calls it off
  private lead(): number | null {
    const sent = this.sent, i = this.input, j = this.j
    if (!sent) return null
    const { o } = sent, d = dist(j, o)
    if (i.x || i.z || [...i.press].some((k) => k !== 'sprint') || this.sailing || this.combat.mobs.length || d > 24) return (this.sent = null)
    if (o.near()) {
      this.sent = null
      this.facing = angle(j, o)
      o.open()
      return null
    }
    if (d < sent.best - 0.25) {
      sent.best = d
      sent.t = this.time
    } else if (this.time - sent.t > 2.5) {
      this.brief('No way to the chest from here', 1.6)
      return (this.sent = null)
    }
    return d < 0.6 ? null : angle(j, o)
  }
  move(dt: number) {
    const way = this.lead()
    const j = this.j,
      i = this.input,
      t = this.time,
      c = this.combat
    const sprint = i.holding('sprint') && j.stamina > 1
    // a line in the water or a race not yet begun: the keys work the rod, or nothing
    const still = this.water.angling.rooted || this.water.regatta.held
    const norm = still ? 0 : way !== null ? 1 : Math.hypot(i.x, i.z),
      dir = way ?? j.yaw + (still ? 0 : Math.atan2(i.x, i.z)),
      forward = still ? 0 : i.z,
      rudder = still ? 0 : i.x
    if (norm > 0) this.recentMove = t
    if (i.hit('camera')) this.first = !this.first
    if (this.sailing) {
      if (this.barriers !== this.seated) this.settle() // the rocks of a place come after its save
      const sh = vessels[j.aboard],
        cap = applyHook('sail_speed_plus', c.gear(), sh.speed + (this.water.regatta.run ? 0 : j.ship.tiers[1])) * (j.aboard >= 4 ? 1 + 0.01 * this.water.level('helm') : 1) // races are sailed in equal hulls
      const ship = j.aboard >= 4
      const target = this.marine.update(j, dt, t, this.swell > 2, this.boatYaw, this.sailSpeed, ship,
        forward, rudder, Number(i.holding('storm') && this.task?.key !== 'storm') - Number(i.holding('crouch')), sprint, !this.field || this.field.mode === 'fishing', cap)
        * (this.inBattle ? 1 : 1 + 0.12 * this.marine.groove) // the groove of a hand-trimmed sail; ship fights keep their old speeds
      const helm = 1 + 0.012 * this.water.level('helm')
      const turn = (ship ? this.marine.rudder * (.47 + .33 * clamp(Math.abs(this.sailSpeed) / 5)) : this.marine.rudder * 1.6 * (Math.abs(this.sailSpeed) < 3 ? 1.18 : 1)) * helm
      this.sailSpeed = ship ? mix(this.sailSpeed, target, 1 - Math.exp(-dt * .82)) : this.water.paddle(dt, this.sailSpeed, cap, forward, sprint, turn)
      const yaw0 = this.boatYaw
      this.boatYaw += turn * dt
      this.facing = this.boatYaw
      if (t - this.lastLook > 0.65) j.yaw += delta(j.yaw, this.facing) * clamp(dt * (ship ? 2 : 4.5))
      const p = step(step(j, this.boatYaw, dt * this.sailSpeed), this.boatYaw + Math.PI / 2, dt * this.marine.leeway)
      if (this.task?.kind !== 'race' && !this.water.regatta.run && this.traffic.resolve(p, j.aboard >= 4 ? 3 : 0)) {
        if (Math.abs(this.sailSpeed) > 4) {
          this.pulse('spray', 2)
          sound.play('water')
          this.shake = 0.14
        }
        this.sailSpeed *= 0.36
      }
      // she slides along what she meets and only a blow that comes in steeply throws her back
      const way = sailTo(this, j.aboard, j, yaw0, p, this.boatYaw)
      j.x = clamp(way.x, -LIMIT, LIMIT)
      j.z = clamp(way.z, -LIMIT, LIMIT)
      this.boatYaw = this.facing = way.yaw
      this.onRock = way.rock
      if (way.into) {
        // a boulder costs hull by the speed into it, never the whole boat; a beached bow does not (that is how you land); not in a race or while fishing
        const hit = Math.abs(this.sailSpeed) * way.into
        if (way.rock && hit > 3 && t - this.scrapeT > 0.8 && this.task?.kind !== 'race' && this.field?.mode !== 'fishing') {
          this.scrapeT = t
          j.hull = Math.max(1, j.hull - (vessels[j.aboard].hull + 100 * j.ship.tiers[0]) * 0.14 * clamp((hit - 2.5) / 15)) // 14% of the hull at 17.5 kn, the same share for a canoe and a galleon
          this.pulse('spray', 1.6, step(j, this.boatYaw, 8), 0xcbebec)
          sound.play('water')
          this.shake = Math.max(this.shake, 0.18)
        }
        if (way.into > 0.85) {
          this.sailSpeed *= -0.3
          this.brief(this.key('interact') + '  ·  Disembark', 1.2)
        } else this.sailSpeed *= 1 - way.into * way.into * Math.min(1, dt * 3)
      }
      this.speed = Math.abs(this.sailSpeed)
      if (ship && this.speed > 3.6 && t - this.stepTime > .35) {
        this.stepTime = t
        const p = step(j,this.boatYaw,10.4)
        this.emit({ kind: 'spray', radius: 1.3 + this.speed*.09, p, y: this.surface(p) + .13, color: 0xcbebec, angle: this.boatYaw })
      }
      this.y = this.hull(j, this.boatYaw, ship).level + (ship ? 2.8 : .31)
      this.fish(dt)
      this.vy = this.air = this.bank = 0
      this.act = null
      this.grounded()
      if (t - this.staminaTime > 1) j.stamina = Math.min(maxStamina(j), j.stamina + 14 * dt)
      return
    }
    const spend = (cost: number) => {
      j.stamina = Math.max(0, j.stamina - cost)
      this.staminaTime = t
    }
    // 0.19: Combat.gear() is aggregateStats resolved for this tick (conditional modifiers and proc buffs), so moveSpeed and regen follow them
    const gear = c.gear().stats,
      dodgeCost = 18 * (1 - gear.staminaCostRed / 100) // the gate and the charge use the same reduced cost
    this.crouch = i.holding('crouch') && !this.swimming
    if (i.press.has('dodge')) this.wantRoll = t
    const long = 0.36 * (1 + gear.dodgeWindow / 100)
    const aloft = !this.swimming && this.air > 0.2, landing = aloft && this.vy < -6 && this.y - this.footing(j, this.y) < 2.2
    if (landing) { if (i.hit('dodge')) this.wantRoll = t } // a press just above the ground is the break-fall, not a dash
    else if (!(aloft && this.dashed) && this.act?.id !== 'vault' && i.hit('dodge') && (!this.swimming || this.diving) && c.dodge <= 0 && (j.stamina >= dodgeCost || j.settings.difficulty === 'Story')) {
      c.pending = null
      c.dodge = long // dodgeWindow stretches the roll and its safe window together
      c.safe = Math.max(0.3 * (1 + gear.dodgeWindow / 100), c.safe)
      this.dodgeAngle = norm ? dir : j.yaw
      if (this.swimming) this.act = null
      else if (aloft) { this.dashed = true; this.begin('dash', long, 1, 'Tide dash'); if (this.vy > -8) this.vy = Math.max(this.vy, 0.8) } // no rescue from a long fall
      else { // which way you go decides how: a shoulder roll ahead, a hop aside, a spring back
        const rel = delta(this.facing, this.dodgeAngle), linked = t < this.flow.until && this.flow.n > 1
        if (Math.abs(rel) < 0.9 || !(c.guard || this.inBattle)) { this.facing = this.dodgeAngle; this.begin('roll', 0.52, 1, 'Roll') }
        else if (Math.abs(rel) > 2.3) this.begin(linked ? 'spring' : 'back', linked ? 0.62 : 0.4, 1, linked ? 'Handspring' : 'Slip back')
        else this.begin(linked ? 'cartwheel' : 'side', linked ? 0.6 : 0.4, rel > 0 ? 1 : -1, linked ? 'Cartwheel' : 'Sidestep')
      }
      c.stormGain(6)
      c.onDodge()
      if (j.settings.difficulty !== 'Story') spend(dodgeCost)
      if (this.air <= 0.2 && !this.swimming && this.y > 0.2) this.scuff(1.2, this.dodgeAngle + Math.PI)
      else this.pulse('wave', 2)
      sound.play('water')
      if (j.tidePath.includes(13)) c.slow = 3
    }
    if (this.barriers !== this.seated) this.settle()
    const list = this.below ? NOTHING : this.near(j), bed = this.floor(j, this.y), floor = this.carry(list, j.x, j.z, this.y),
      prevWater = this.swimming,
      seaHeight = this.surface(j),
      water = !this.below && floor < (prevWater ? -.59 : -.85) && this.y < seaHeight + (prevWater ? .47 : .18)
    this.swimming = water
    const line = this.water.line
    if (!water || line.dive) this.dove = this.gasped = false
    else if (i.hit('dive') && this.breath > 0) this.dove = !this.dove
    if (water && this.sent?.o.deep && this.breath > 0) this.dove = true // a clicked chest on the sea floor
    // rise held to the top of the dive (capped 1.9 m under) means up and out: she breathes instead of hanging there
    if (this.dove && i.holding('jump') && this.y > seaHeight - 2.1 && !this.water.regatta.run) this.dove = false
    this.diving = water && (line.dive ? line.turn(i.hit('dive')) : this.dove || i.holding('dive') || this.drowning)
    if (!this.diving) this.lift = 0
    if (!prevWater && water) {
      sound.play('water')
      this.pulse('spray', 1.4)
    }
    this.glide =
      !water && this.act?.id !== 'plunge' && i.holding('jump') && this.vy < 0 && this.air > 0.25 && has(j, 'echoes_heard') && j.stamina > 0
    this.glideBank = mix(this.glideBank, this.glide ? i.x * .38 : 0, 1 - Math.exp(-dt * 4.1))
    const max = water
      ? sprint
        ? this.diving ? 6.6 : 5.05
        : this.diving ? 5 : 3.65
      : this.glide
        ? 10.2
        : this.crouch && this.air < 0.1
          ? 2.45
          : c.guard
            ? 3
            : sprint
              ? 8.8
              : 5.05
    const moved = max * (1 + gear.moveSpeed / 100) * (water ? this.water.stride(dt, norm > 0, this.diving) : this.contracts.haste) // SPEC2 §4 moveSpeed; sailing returned above
    this.wet = water ? 1 : Math.max(0, this.wet - dt / 26)
    if (this.act && t - this.act.t0 >= this.act.dur) this.act = null
    if (water || this.glide || this.climb) this.act = null
    if (this.act && /^(leap|cartwheel|stagger|skid|kick|flip)$/.test(this.act.id) && (c.strike > 0 || c.charge > 0 || c.guard)) this.act = null // a swing or a guard is always seen
    const slideCost = j.settings.difficulty === 'Story' ? 0 : 8 * (1 - gear.staminaCostRed / 100)
    if (i.press.has('crouch') && !water && sprint && this.speed > 5.6 && this.air < 0.08 && !this.act && j.stamina >= slideCost) { // a sprint into a crouch becomes a slide
      spend(slideCost)
      c.tripped.clear()
      if (j.settings.toggle) i.up('crouch') // the tap asks for a slide, not for a crouch after it
      this.begin('slide', 9, 1, 'Slide')
      const k = Math.max(this.speed, 9.4) / this.speed
      this.vx *= k; this.vz *= k
      sound.play('step')
    }
    else if (i.press.has('crouch') && j.settings.toggle && this.act?.id === 'slide') { this.act = null; i.up('crouch') } // a second tap ends the slide
    i.press.delete('crouch')
    if (this.traverse(i, water, norm, dir, sprint)) return
    const sliding = this.act?.id === 'slide', plunging = this.act?.id === 'plunge', ground = !water && !this.glide && this.air <= 0.27 && this.vy <= 0, // a take-off is already flight: a held crouch must not brake the long jump
      onFoot = !water && !this.glide && this.air < 0.04 && this.vy <= 0, stand = onFoot && Math.abs(floor - this.y) < STEP + 0.05 ? floor : this.y, vx0 = this.vx, vz0 = this.vz,
      grip = !this.below && floor < 0.35 ? 0.7 : 1 // wet sand: longer slides, wider turns
    // too steep to walk: with breath and a will to go up or along she climbs, else she slips down
    const toward = c.dodge > 0.05 ? this.dodgeAngle : norm > 0.05 ? dir : this.facing
    const steep = onFoot ? this.lie(list, j.x, j.z, stand, LIE, Math.sin(toward), -Math.cos(toward)) : 0, cliff = steep > (this.climb ? 1.1 : STEEP), able = norm > 0.05 && j.stamina > 0.16,
      upward = steep > 0 ? (Math.sin(dir) * LIE.x - Math.cos(dir) * LIE.z) / steep : 0, cling = cliff && able && upward > -0.3, slip = cliff && !cling
    let ahead = 0
    if (ground && norm > 0.05) {
      const near = this.carry(list, j.x + Math.sin(dir) * 0.3, j.z - Math.cos(dir) * 0.3, stand) // the second step of a stair is seen from the first
      ahead = (this.carry(list, j.x + Math.sin(dir) * 0.6, j.z - Math.cos(dir) * 0.6, Math.max(stand, near)) - stand) / 0.6
    }
    this.grade = mix(this.grade, ahead < -1.5 ? 0 : clamp(ahead, -0.9, 1.2), 1 - Math.exp(-dt * 12)) // an edge is no slope
    const hill = this.grade
    const sp = (this.glide ? .61 + .39 * clamp(norm) : Math.min(1, norm)) * moved * (c.pending && !water ? .58 : 1) * (this.act?.id === 'boot' ? .25 : 1) * (ground ? (1 - (hill > 0 ? 0.3 + 0.12 * hill : 0.1) * hill) * (t < this.flow.until ? 1 + Math.min(0.16, this.flow.n * 0.025) : 1) : 1)
    if (slip) {
      const ux = LIE.x / steep, uz = LIE.z / steep, v = (6 + 2.5 * norm * Math.max(0, -upward)) / Math.hypot(1, steep), along = norm > 0.05 ? 1.2 * norm : 0
      const tx = (Math.sin(dir) - upward * ux) * along - ux * v - this.vx, tz = (-Math.cos(dir) - upward * uz) * along - uz * v - this.vz, need = Math.hypot(tx, tz), k = Math.min(1, (24 * dt) / Math.max(need, 1e-6))
      this.vx += tx * k; this.vz += tz * k
    } else if (sliding) { // momentum, gravity along the slope and friction; steering only bends it
      const v = Math.hypot(this.vx, this.vz) || 1e-3, head = Math.atan2(this.vx, -this.vz), a = head + clamp(norm ? delta(head, dir) : 0, -1, 1) * dt * 1.5, fall = (floor - this.carry(list, j.x + Math.sin(a) * 0.5, j.z - Math.cos(a) * 0.5, stand)) / 0.5
      const v1 = Math.min(15, Math.max(0, v + (9.81 * clamp(fall, -0.9, 0.9) * 0.9 - 4.6 * grip) * dt))
      this.vx = Math.sin(a) * v1; this.vz = -Math.cos(a) * v1; this.facing = a
      if (v1 < 3 || this.air > 0.16 || (!j.settings.toggle && !i.holding('crouch') && t - this.act!.t0 > 0.3)) this.act = null
      if (this.inBattle) c.trip()
      if (Math.floor(t * 14) !== Math.floor((t - dt) * 14)) this.scuff(0.5, a + Math.PI)
    } else if (!ground) {
      const loose = !water && !this.glide, keep = loose && norm > 0.05 ? Math.max(sp, this.speed) : sp, // a jump keeps the speed it left the ground with
        amount = plunging || this.act?.id === 'kick' ? 0 : 1 - Math.exp(-dt * (water ? 3.7 : this.glide ? 2.7 : norm > 0.05 ? 5.6 : 1.6))
      this.vx = mix(this.vx, Math.sin(dir) * keep, amount)
      this.vz = mix(this.vz, -Math.cos(dir) * keep, amount)
    } else { // on the ground a body can only push so hard: quick off the mark, wide turns at a sprint, a real stop
      const tx = Math.sin(dir) * sp - this.vx, tz = -Math.cos(dir) * sp - this.vz, need = Math.hypot(tx, tz), pace = clamp(this.speed / 8.8),
        push = (norm > 0 ? mix(58, 27, pace) : mix(46, 30, pace)) * grip * dt, k = need > push ? push / need : 1
      if (this.speed > 7.2 && !this.act && c.dodge <= 0 && (norm < 0.05 || Math.abs(delta(Math.atan2(this.vx, -this.vz), dir)) > 2.2)) {
        this.begin('skid', 0.42)
        this.scuff(1.1, Math.atan2(this.vx, -this.vz)) // the braking foot throws it ahead
      }
      this.vx += tx * k; this.vz += tz * k
    }
    const roll = c.dodge > 0.05, burst = 6.5 + 11.5 * clamp(c.dodge / long) // hard off the push, easing into the landing
    if (roll) { this.vx = Math.sin(this.dodgeAngle) * Math.min(burst, moved); this.vz = -Math.cos(this.dodgeAngle) * Math.min(burst, moved) } // and you run out of it
    else if (this.act?.id === 'roll' && ground && !norm && t - this.act.t0 < 0.34) { this.vx = Math.sin(this.facing) * 3.4; this.vz = -Math.cos(this.facing) * 3.4 } // a break-fall travels, or she lies in a heap
    let dx = dt * (roll ? Math.sin(this.dodgeAngle) * burst : this.vx),
      dz = dt * (roll ? -Math.cos(this.dodgeAngle) * burst : this.vz)
    const side = ((this.vx - vx0) * Math.cos(this.facing) + (this.vz - vz0) * Math.sin(this.facing)) / Math.max(dt, 1e-3) / 9.81
    this.bank = mix(this.bank, roll || water ? 0 : clamp(side, -2, 2), 1 - Math.exp(-dt * 7))
    this.speed = Math.hypot(this.vx, this.vz)
    const wheeling = /^(cartwheel|spring|skid|kick|boot)$/.test(this.act?.id ?? ''), focal = !sprint && ground && !roll && c.focus // a move keeps its own heading; a focused foe is faced
    if ((norm > 0.01 || this.first || c.guard || focal) && !sliding && !plunging && !wheeling && !(roll && this.act?.id !== 'roll'))
      this.facing += delta(this.facing, this.first ? j.yaw : focal ? angle(j, focal) : c.guard ? j.yaw : dir) * clamp(dt * mix(15, 8.5, clamp((this.speed - 5) / 4)))
    const next = { x: j.x + dx, z: j.z + dz }
    const tread = onFoot ? this.carry(list, next.x, next.z, stand) : stand
    this.confine(next, j, tread - stand > STEEP * Math.hypot(dx, dz) + 0.02 && steep < 0.2 ? tread : stand, water ? SWIMMER : HERO) // on stairs the feet are a tread higher at the end of the step
    const shove = Math.hypot(next.x - j.x, next.z - j.z), most = Math.max(4 * dt, Math.hypot(dx, dz)) // led out of a stone while rolling at it: both together are no throw
    if (!this.below && shove > most + 1e-6) { next.x = mix(j.x, next.x, most / shove); next.z = mix(j.z, next.z, most / shove) }
    const deep = water && this.y < -1.2 // down there deep.walled() stops her at a face and she rises along it
    if (!deep) this.bar(j, next, stand)
    if (water && this.low(list, next.x, next.z)) { // a swimmer under a pier turns back where the bed comes up
      if (!this.low(list, next.x, j.z)) next.z = j.z
      else {
        next.x = j.x
        if (this.low(list, j.x, next.z)) next.z = j.z
      }
    }
    this.climb = false
    let pace = 0
    if (onFoot) {
      const far = Math.hypot(next.x - j.x, next.z - j.z), rise = this.carry(list, next.x, next.z, stand) - stand, there = cliff || Math.abs(rise) > 0.5 * far ? this.lie(list, next.x, next.z, stand + rise, LIE2, (next.x - j.x) / Math.max(1e-6, far), (next.z - j.z) / Math.max(1e-6, far)) : 0
      const up = there > STEEP ? LIE2 : LIE, s = there > STEEP ? there : steep
      pace = (s + 0.3) * far
      if (cling || (!cliff && there > STEEP && rise > 0 && able)) {
        this.climb = true
        const f = Math.min(1, (3.8 * dt) / Math.max(1e-6, Math.abs(rise)), (3.2 * dt) / Math.max(1e-6, far))
        dx *= f; dz *= f
        next.x = mix(j.x, next.x, f); next.z = mix(j.z, next.z, f)
        spend(8 * dt * (j.tidePath.includes(7) ? 0.7 : 1))
      } else if (rise > 0 && (cliff || there > STEEP)) { // no walking up it: what is left is the way along
        const into = ((next.x - j.x) * up.x + (next.z - j.z) * up.z) / (s * s)
        next.x -= up.x * into; next.z -= up.z * into
        if (into <= 0 || this.carry(list, next.x, next.z, stand) > stand + 0.05) { next.x = j.x; next.z = j.z }
      }
    }
    let rise = this.carry(list, next.x, next.z, stand) - stand, scaling = false
    if (!onFoot && !water && rise > 0) { // the leap lifts her up a steep hillside, running on in the air does not
      const far = Math.max(1e-6, Math.hypot(next.x - j.x, next.z - j.z)), over = rise - Math.max(0, (this.vy - 15.7 * dt) * dt - 0.002), s = over > 0 ? this.lie(list, next.x, next.z, stand + rise, LIE2, (next.x - j.x) / far, (next.z - j.z) / far) : 0
      scaling = s > STEEP && this.vy > 15.7 * dt // the hillside does not end a leap that still rises: a new one each tick would beat the climb
      if (s > STEEP) { next.x -= (LIE2.x * over) / (s * s); next.z -= (LIE2.z * over) / (s * s); rise = this.carry(list, next.x, next.z, stand) - stand }
    }
    if (rise > STEP && !deep) { // flying or swimming into a hillside: no more of it than a step at a time
      next.x = mix(j.x, next.x, STEP / rise); next.z = mix(j.z, next.z, STEP / rise)
      if (this.carry(list, next.x, next.z, stand) > stand + STEP + 0.01) { next.x = j.x; next.z = j.z }
    }
    if (!roll && !water && !this.climb && Math.hypot(next.x - j.x - dx, next.z - j.z - dz) > 1e-4) { // a wall takes the speed that runs into it
      const len = this.speed * dt, got = Math.hypot(next.x - j.x, next.z - j.z), k = got > len ? len / got : 1, was = this.speed, ox = this.vx, oz = this.vz
      this.vx = ((next.x - j.x) * k) / Math.max(dt, 1e-3); this.vz = ((next.z - j.z) * k) / Math.max(dt, 1e-3)
      this.speed = Math.hypot(this.vx, this.vz)
      if (sliding && this.speed < 3) this.act = null
      else if (ground && !this.act && was > 7.4 && (next.x - j.x - dx) * ox + (next.z - j.z - dz) * oz < -0.85 * was * Math.hypot(next.x - j.x - dx, next.z - j.z - dz)) { // head on at a sprint: the body bounces off
        this.begin('stagger', 0.45)
        this.vx = -0.25 * ox; this.vz = -0.25 * oz
        this.shake = Math.max(this.shake, 0.1)
        sound.play('step')
      }
    }
    if (water && this.deep.walled(next, this.y)) {
      next.x = j.x
      next.z = j.z
      if (this.diving) this.lift += 8.6 * dt
    }
    const slope = (this.floor(next, this.y) - bed) / Math.max(0.003, Math.hypot(dx, dz)), tilt = LIE.x * (next.x - j.x) + LIE.z * (next.z - j.z)
    const ax = j.x, az = j.z
    j.x = next.x
    j.z = next.z
    if ((norm > 0 && sprint && !this.climb) || this.glide) spend(dt * (this.glide ? 10 : water ? 10 * this.water.effort : 12))
    let under = this.carry(list, j.x, j.z, stand)
    if (water) {
      this.raised = false
      const roof = seaHeight - 1.9
      if (this.diving) this.lift = clamp(this.lift + (i.holding('jump') ? 5 : -3.6 * this.water.line.sink) * (1 + (i.holding('jump') ? 0.22 : -0.22) * this.water.buoyancy()) * dt - Math.max(0, under - floor), 0, Math.max(0, roof - under - .9)) // over a lip the height is already gained
      const before = this.y
      const desired = this.drowning ? -3.5 : this.diving ? Math.min(roof, under + .9 + this.lift) : seaHeight - .74
      const ascent = clamp((desired - this.y) * 2.8, this.diving ? -3.6 : -2.9, this.diving ? 5 : 4.3)
      this.vy = mix(this.vy, ascent, 1 - Math.exp(-dt * (this.diving ? 4.2 : 7)))
      this.y = Math.max(under, Math.min(this.y + this.vy * dt, roofAt(list, j.x, j.z, this.y + 0.9, 0.2) - 1.22)) // a wave does not lift her into what hangs over her
      const roped = line.under, kick = norm > 0 || i.holding('jump') // on the deep line the body moves by its own lungs
      if (roped) (this.y = line.swim(dt, before, seaHeight, under, kick)), (this.vy = -line.dive!.vy), (this.vx = this.vz = 0), (this.speed = kick ? 1.6 : 0.55) // finning, or hanging still
      this.air = 0
      if (this.y >= -1.72 || this.drowning) {
        this.breath = this.maxBreath
        this.gasped = false
      } else if (!this.deep.endless && !this.deep.air) this.breath = Math.max(0, this.breath - this.water.breathe(dt, sprint && norm > 0, roped ? (kick ? 1.4 : 0) : undefined))
      if (!this.breath && line.dive) {
        line.blackout() // the line brings you up: no harm on top of it
        this.y = this.surface(j) - 0.74
        this.vy = 0
        this.dove = this.diving = false
        this.breath = this.maxBreath * 0.3
        i.up('dive')
      }
      else if (!this.breath) {
        this.dove = false
        i.up('dive')
        if (!this.gasped) {
          this.gasped = true
          if (j.settings.difficulty !== 'Story' && j.hp > 1) this.combat.damage(Math.min(8, j.hp - 1))
          this.brief('Out of breath · you make for the surface', 2.4)
        }
      }
    } else {
      if ((this.climb || (!slip && this.air < 0.13 && this.y <= floor + 0.13)) && this.vy <= 0) this.groundT = t
      if (i.hit('jump')) this.jumpT = t // a somersault or wall kick took the press before this
      if (t - this.jumpT < 0.13 && t - this.groundT < 0.12) {
        this.jumpT = this.groundT = -9
        this.canCut = true
        this.vy = 6.4
        this.kicked = null
        this.act = null
        if (sliding) { this.vy = 6.9; this.begin('leap', 0.7, 1, 'Long jump') }
        else if (this.speed > 6.5) this.begin('leap', 0.7, 1, 'Leap')
        if (this.climb) { // with less breath than it takes the leap is short and the last of it goes
          if (j.stamina > 20) this.vy = 8
          spend(20)
        }
      } else if (this.canCut && !i.holding('jump') && this.vy > 2.2) { // held, not the release event: a quick tap or a buffered one is as short
        this.vy *= 0.75
        this.canCut = false
      }
      this.vy -= dt * 15.7
      if (this.glide) this.vy = Math.max(-2.55 + .55 * clamp(this.speed / 8) - .4 * Math.abs(this.glideBank), this.vy)
      this.y += this.vy * dt
      if (this.vy > 0 && !this.below) { // a head stops at what hangs over it
        const roof = roofAt(list, j.x, j.z, this.y + HERO.tall - 0.3, 0.2) - HERO.tall
        if (this.y > roof) { this.y = Math.max(under, roof); this.vy = 0; this.canCut = false }
      }
      this.apex = this.air > 0 && !this.glide ? Math.max(this.apex, this.y) : this.y
      const from = this.y - this.vy * dt, perch = this.vy <= 0 && !this.below ? this.slippery(list, from) : null
      if (perch) { // what carries nobody lets her down over its side
        under = Math.max(under, topAt(perch, j.x, j.z))
        const a = this.away(perch, this.y)
        this.vx = Math.sin(a) * 3; this.vz = -Math.cos(a) * 3
      }
      if (scaling && this.vy > 0) this.y = Math.max(this.y, under)
      if ((this.y <= under && !(scaling && this.vy > 0)) || (this.vy <= 0 && this.air < 0.04 && from - under < STEP + 0.02)) {
        const drop = -this.vy, tuck = !plunging && ((drop > 3 && t - this.wantRoll < 0.45) || (drop > 8.5 && (this.crouch || (sprint && norm > 0.2))))
        const hurt = plunging ? Math.sqrt(31.4 * Math.max(0, this.apex - under)) : drop // the speed this height alone would give
        if (this.act?.id === 'leap') this.act = null
        if (plunging) this.slam(drop)
        else if (tuck) { this.begin('roll', 0.55, 1, 'Break-fall'); this.dip = 0.08; if (norm) this.facing = dir }
        else if (drop > 12) { this.begin('smash', 0.72); for (let k = 0; k < 4; k++) this.scuff(1.2, k * 1.571); this.dip = 0.18; this.vx *= 0.15; this.vz *= 0.15 }
        this.grounded()
        if (hurt > 17) this.combat.damage(Math.floor((hurt - 17) * (tuck ? 1 : 2.5))) // rolling out of it takes more than half the fall
        else if (this.vy < -6.2 && this.air > 0.28) {
          this.pulse(this.y < 0.2 ? 'wave' : 'step', this.y < 0.2 ? 2.2 : 0.95, j, this.y < 0.2 ? blue : 0xffdeb4)
          this.shake = Math.max(this.shake, clamp((-this.vy - 6) * 0.015, 0.04, 0.16))
          sound.play(this.y < 0.2 ? 'water' : 'step')
        }
        // a step is taken in a tenth of a second, up or down, not in one picture; along a slope the feet stay on it
        const rise = under - from, late = onFoot ? Math.abs(from - stand) > 0.02 || Math.abs(under - stand - tilt) > 0.05 : rise > 0.05
        pace = Math.max(5 * dt, pace, Math.abs(rise) - 0.25, -0.5 * rise)
        if (late && rise > pace) pace = Math.max(pace, under - stand - this.riser(list, ax, az, j.x, j.z, stand) + 5 * dt)
        this.y = late ? from + clamp(rise, -pace, Math.min(pace, 0.42)) : under
        this.vy = 0
        this.air = 0
      } else this.air += dt
      this.raised = this.air === 0 && under > this.floor(j, this.y) + 0.02
    }
    if (t - this.staminaTime > 1 && (!water || this.speed < 1.5 || this.water.perk('second_wind'))) j.stamina = Math.min(maxStamina(j), j.stamina + 25 * dt * (1 + gear.staminaRegen / 100))
    if (this.speed > 0.8 && this.air < 0.08 && !this.climb && t - this.stepTime > (water ? 0.62 : 1.56 / this.speed)) {
      this.stepTime = t
      if (water) sound.play('water')
      else sound.footfall(under < 0.19 && !this.below ? 'surf' : this.below || Math.abs(slope) > 0.35 ? 'stone' : under < 2.8 ? 'sand' : 'earth', clamp(this.speed / 6.4, 0.28, 1))
      if (!this.diving) this.pulse(water ? 'wave' : 'step', water ? 1.9 : 0.38, j, water ? blue : 0xffdeb4)
      // sand and mud keep the print (dry ground under 2.8 m, not surf, rock or a cave floor)
      if (!water && !this.below && under >= 0.19 && under < 2.8 && Math.abs(slope) <= 0.35) this.pulse('print', 0.3, j, blue, undefined, this.facing)
    }
  }
  // Moves that take over the body's path: clearing a low obstacle, kicking off a tall one, a tuck in the air. True while a vault owns the frame
  private traverse(i: Input, water: boolean, norm: number, dir: number, sprint: boolean) {
    const j = this.j, t = this.time, a = this.act
    if (a?.id === 'vault' && a.from && a.to) {
      const k = clamp((t - a.t0) / a.dur), e = k * (1.25 - 0.25 * k)
      j.x = mix(a.from.x, a.to.x, e); j.z = mix(a.from.z, a.to.z, e)
      this.y = mix(a.y0!, a.y1!, e) + a.lift! * Math.sin(Math.PI * Math.pow(k, 0.86))
      this.speed = Math.hypot(this.vx, this.vz)
      this.vy = this.air = 0
      if (k >= 1) this.act = null
      return true
    }
    if (water || this.climb) return false
    const jump = i.press.has('jump'), head = Math.atan2(this.vx, -this.vz)
    if (!this.below && this.air < 0.13 && this.speed > 2.6 && norm > 0.2 && (jump || sprint) && this.combat.dodge <= 0 && this.hurdle(head)) {
      if (jump) i.hit('jump')
      return true
    }
    if (!jump || this.air <= 0.14 || this.glide || a?.id === 'plunge') return false
    let w: Part | null = null, room = HERO.r + 0.52
    if (!this.below && this.kicks < 2)
      for (const o of this.near(j)) {
        if (o === this.kicked || o.lo > this.y + 0.9 || (o.mould ? o.hi : topAt(o, j.x, j.z)) <= this.y + 0.9) continue
        const d = gap(o, j.x, j.z, this.y + 0.9)
        if (d < room) { room = d; w = o }
      }
    if (w) {
      const out = this.away(w, this.y + 0.9), go = norm > 0.2 && Math.abs(delta(out, dir)) < 1.5 ? out + delta(out, dir) * 0.6 : out
      this.kicked = w
      this.kicks++
      this.vy = 6.7; this.vx = Math.sin(go) * 6.6; this.vz = -Math.cos(go) * 6.6; this.facing = go
      this.canCut = false
      this.begin('kick', 0.46, 1, 'Wall kick')
      this.pulse('step', 0.8, j, 0xffdeb4)
      sound.play('step')
    } else if (!this.flipped && this.speed > 4 && this.vy > -5) { // only a running jump carries the turn
      this.flipped = true
      this.vy = Math.max(this.vy, 3.8)
      this.canCut = false
      this.begin('flip', 0.62, 1, 'Somersault')
    } else return false
    i.hit('jump')
    return false
  }
  // The way straight off the side of a part, as a heading
  private away(o: Part, y: number) {
    const { x, z } = this.j, e = 0.03
    if (!o.mould && !o.w && !o.d) return Math.atan2(x - o.x, o.z - z)
    const u = gap(o, x + e, z, y) - gap(o, x - e, z, y), v = gap(o, x, z + e, y) - gap(o, x, z - e, y)
    return Math.hypot(u, v) > 1e-6 ? Math.atan2(u, -v) : Math.atan2(x - o.x, o.z - z)
  }
  /** The part without a deck whose top the feet have just come down on */
  private slippery(list: Part[], from: number) {
    const { x, z } = this.j
    for (const o of list) if (!o.deck && o.hi <= from + 0.05 && o.hi > this.y - 1 && gap(o, x, z) < 0 && topAt(o, x, z) >= this.y) return o
    return null
  }
  // The top of what stands on the line of a vault at `d` metres, beams over it included
  private hump(list: Part[], head: number, d: number) {
    const x = this.j.x + Math.sin(head) * d, z = this.j.z - Math.cos(head) * d
    let top = -Infinity
    for (const o of list) {
      if (Math.abs(o.x - x) + Math.abs(o.z - z) > (reach(o) + 0.25) * 1.4143 || o.lo > this.y + 2.7 || gap(o, x, z, this.y + 0.3) > 0.25) continue
      const h = topAt(o, x, z)
      if (h > this.y + (o.deck ? STEP : 0.3) && h > top) top = h
    }
    return top
  }
  /** A vault over what stands ahead, if it is low and short enough and there is room to land behind it */
  private hurdle(head: number) {
    const j = this.j, y = this.y, list = this.near(j)
    if (!list.some((o) => o.hi > y + 0.3 && o.lo < y + 0.9 && Math.hypot(o.x - j.x, o.z - j.z) < reach(o) + 1.4)) return false
    let a = -1, b = 0, top = 0
    for (let d = 0; d < 4.6; d += 0.1) {
      const h = this.hump(list, head, d)
      if (h === -Infinity) {
        if (a >= 0) break
        if (d > 0.8) return false
        continue
      }
      if (h > y + 1.5) return false
      if (a < 0) a = d
      b = d
      top = Math.max(top, h - y)
    }
    if (a < 0 || b - a > 3.4) return false
    const all = b + 0.6, to = step(j, head, all), land = this.footing(to, y)
    if (Math.abs(land - y) > 1.1 || land < -0.4 || deepest(list, to.x, to.z, land, { r: 0.48, tall: HERO.tall }) > 0) return false
    let lift = Math.max(0.25, top - 0.42)
    for (let d = a; d < b + 0.01; d += 0.1) { // the feet pass over the whole of it, tucked by a step's height
      const e = d / all, k = (1.25 - Math.sqrt(1.5625 - e)) / 0.5
      lift = Math.max(lift, (this.hump(list, head, d) - STEP + 0.02 - mix(y, land, e)) / Math.sin(Math.PI * Math.pow(k, 0.86)))
    }
    if (lift > 1.7) return false
    this.begin('vault', clamp(all / Math.max(5.2, this.speed), 0.34, 0.62), 1, 'Vault')
    const palm = Math.min((a + b) / 2, a + 0.7) // her left palm goes on the top
    Object.assign(this.act!, { from: { x: j.x, z: j.z }, to, y0: y, y1: land, lift, hand: { x: j.x + Math.sin(head) * palm - Math.cos(head) * 0.3, y: this.hump(list, head, palm), z: j.z - Math.cos(head) * palm - Math.sin(head) * 0.3 } })
    this.facing = head
    return true
  }
  // Strike in the air: the blade turns down and the whole body drops behind it. The hit lands with the ground
  plunge() {
    const j = this.j, c = this.combat
    if (this.air < 0.24 || this.swimming || this.sailing || this.glide || this.y - this.footing(j, this.y) < 0.6 || this.act?.id === 'plunge' || c.strikeDelay > 0 || c.guard) return false
    const cost = j.settings.difficulty === 'Story' ? 0 : 14 * (1 - c.gear().stats.staminaCostRed / 100)
    if (j.stamina < cost) return false // the plain air strike happens instead
    j.stamina -= cost
    this.staminaTime = this.time
    c.strikeDelay = 0.6
    this.begin('plunge', 3, 1, 'Plunge')
    this.vy = Math.min(this.vy, -13.5)
    this.vx *= 0.5; this.vz *= 0.5
    sound.play('slash')
    return true
  }
  private slam(drop: number) {
    const j = this.j, c = this.combat, fell = clamp((drop - 13) / 9)
    this.begin('smash', 0.4)
    this.dip = 0.18
    this.vx = this.vz = 0
    this.pulse('burst', 2.6 + fell, j, gold)
    this.pulse('step', 1.6, j, 0xffdeb4)
    this.shake = Math.max(this.shake, 0.22)
    c.impact = Math.max(c.impact, 0.075)
    sound.play('burst')
    for (const m of [...c.live]) if (!m.boat && dist(m, j) < 2.2 + fell && !c.barred(j, m, true)) c.smite(m, 1.1 + 0.9 * fell, j, { knock: 6 })
  }
  private grounded() {
    this.kicked = null
    this.flipped = this.dashed = false
    this.kicks = 0
    this.apex = this.y
  }
  // An island holds thousands of barriers and every walker asks each tick: each 8 m cell keeps the few in reach (flora widens a few trunks after loading, by less than the margin)
  private cells = new Map<number, Barrier[]>()
  private celled: Barrier[] = []
  private count = 0
  private turn = 0
  private around(p: Point) {
    const all = this.barriers, turn = changes.n
    if (all !== this.celled || turn !== this.turn || all.length !== this.count) { this.cells.clear(); this.celled = all; this.turn = turn; this.count = all.length }
    const x = Math.round(p.x / 8), z = Math.round(p.z / 8), key = x * 65536 + z
    let near = this.cells.get(key)
    // 8: the half cell, a step's reach, and room for being pushed from one circle to the next (further: confine looks again)
    if (!near) this.cells.set(key, (near = all.filter((w) => Math.abs(w.x - x * 8) < w.r + 8 && Math.abs(w.z - z * 8) < w.r + 8)))
    return near
  }
  /** The exact shapes near a point. A barrier without parts is a post; its size may change (damage, late trees), so it is read each time */
  private shapes: Part[] = []
  near(p: Point) {
    const list = this.shapes
    list.length = 0
    for (const w of this.around(p)) {
      if (w.parts) { for (const o of w.parts) list.push(o); continue }
      const o = (w.post ??= part(w.x, w.z, 0, 0, w.r, 0, -99, w.h))
      o.x = w.x
      o.z = w.z
      o.round = w.r
      o.hi = w.h
      list.push(o)
    }
    return list
  }
  // Walking's bounds, cave walls and pillars, and solids; lunges share it. With `from` the whole way is walked, without it only the end is freed
  confine(next: Point, from?: Point, y = this.y, body: Girth = HERO) {
    next.x = clamp(next.x, -LIMIT, LIMIT)
    next.z = clamp(next.z, -LIMIT, LIMIT)
    if (this.below) return this.temple.confine(next, from)
    if (from) slide(this.near(next), from, next, y, body)
    else for (let n = 0; n < PASSES && push(this.near(next), next, y, body); n++); // looked up again after each push: one may lead out of the cell
  }
  // A lunge is a step: same confinement as walking, and it must not end in water or need a climb
  lungeSpot(p: Point): Point | null {
    if (this.below && this.blocked(this.j, p, false)) return null
    const next = { x: p.x, z: p.z }
    this.confine(next, this.j)
    this.bar(this.j, next, this.y)
    const here = this.footing(this.j, this.y), far = dist(this.j, next), n = Math.max(1, Math.ceil(far / 0.15))
    let y = here
    for (let k = 1; k <= n; k++) {
      const to = this.footing({ x: mix(this.j.x, next.x, k / n), z: mix(this.j.z, next.z, k / n) }, y)
      if (to - y > STEP) return null
      y = to
    }
    if (!this.below && y < -0.85) return null
    if (y - here > Math.max(STEP, STEEP * far)) return null
    return next
  }
  // Cover: a solid circle above the strike height between a and b, or (melee) a step of 1.6 m or more between their floors
  blocked(a: Point, b: Point, melee: boolean) {
    if (this.below) return this.temple.sight(a, b)
    if ((a as { y?: number }).y === undefined && (b as { y?: number }).y === undefined) return this.combat.barred(a, b, melee)
    const base = a === this.j ? this.y : this.floor(a), swimmer = (a as { y?: number }).y ?? (b as { y?: number }).y
    const apart = swimmer === undefined ? Math.abs(this.floor(a) - this.floor(b)) >= 1.6 : Math.abs(swimmer - this.y) > 1.8 || this.y > this.surface(this.j) - 1.2 // head up, nothing below bites
    return (melee && apart) || !!blocker(this.barriers, a, b, base + 0.9)
  }
  // A foe's step (chase or knockback) stops at barriers and at the shoreline; never deeper than where it stands
  shove(m: Point, to: Point) {
    if (this.below) {
      const d = this.temple
      d.confine(to, m)
      return !d.sight(m, to) // a long knock must not jump a thin wall
    } else {
      this.confine(to, m, (m as { y?: number }).y ?? (m as { on?: number }).on ?? this.floor(m))
      if ((m as { y?: number }).y !== undefined ? this.floor(to) > -2.4 || this.deep.walled(to, (m as { y?: number }).y!, m) : this.floor(to) < -0.6 && this.floor(to) < this.floor(m)) return false
    }
    return true
  }
  // A Tide trial (SPEC2 §3.4, H7): the tier's trial boss at AL = tier base + 6, once the campaign is won. Winning sets the tier's flag
  startTrial() {
    const j = this.j,
      tier = TIDE_TIERS[j.tide.tier]
    if ((!j.roam && !has(j, 'campaign_complete')) || !tier.trialBoss || this.inBattle || this.sailing || this.swimming) return false // the land boss would spawn on the water
    this.combat.start(tier.trialBoss, 1, j, 'optional', TRIAL_FLAGS[tier.id], tier.base + 6)
    return true
  }
  /** The loot filter (journey.lootFilter): what it hides is never picked up by itself. Uniques and sets outrank every setting */
  wanted(item: ItemInstance) {
    const f = this.j.lootFilter ?? 'all'
    return f === 'all' || RARITIES_ORDER.indexOf(item.rarity) >= RARITIES_ORDER.indexOf(f)
  }
  // Ground items are picked up by walking near (16 m from the deck of a ship), fights included. Nothing on the ground is ever lost: what
  // expires, overflows or is left far behind goes to the pack, or is salvaged when the filter hides it or the pack is full.
  // A full pack stops the clock for wanted drops: they wait where they lie until there is room
  pickUp(dt: number) {
    const j = this.j,
      ground = this.groundItems
    // New drops ring once, only the best of them
    let best = -1
    for (const g of ground)
      if (!this.rung.has(g)) {
        this.rung.add(g)
        g.born ??= this.time
        if (this.wanted(g.item)) best = Math.max(best, rankOf(g))
      }
    if (best >= 0) sound.play(DROP_CUES[Math.min(best, LEGENDARY)])
    let stowed = false
    // Cap: the lowest rarity goes first, the oldest among equals; legendary and better are never pushed out
    while (ground.length > GROUND_MAX) {
      let k = -1
      for (let i = 0; i < ground.length; i++) {
        if (rankOf(ground[i]) >= LEGENDARY) continue
        const d = k < 0 ? -1 : rankOf(ground[i]) - rankOf(ground[k])
        if (d < 0 || (d === 0 && ground[i].age > ground[k].age)) k = i
      }
      if (k < 0 || !this.stow(ground[k])) break
      ground.splice(k, 1)
      stowed = true
    }
    // The clock runs only out of battle, and with a full pack only for what the filter hides; legendary and better never expire, they are only carried along when left far behind
    for (let i = ground.length - 1; i >= 0; i--) {
      const g = ground[i]
      const old = rankOf(g) < LEGENDARY && !this.inBattle && (j.stash.length < STASH_MAX || !this.wanted(g.item)) && (g.age += dt) >= GROUND_TTL_S
      if ((old || dist(j, g) > LEFT_BEHIND) && this.stow(g)) {
        ground.splice(i, 1)
        stowed = true
      }
    }
    if (stowed) this.persist()
    const reach = this.sailing ? SEA_REACH : REACH
    const near = ground.find((g) => dist(j, g) < reach && this.wanted(g.item) && this.time - (g.born ?? 0) >= HOLD_S[Math.min(rankOf(g), LEGENDARY)])
    if (near) this.take(near)
  }
  /** A drop that cannot stay on the ground. False: legendary or better with a full pack, which stays where it is */
  private stow(g: GroundItem) {
    const j = this.j, full = j.stash.length >= STASH_MAX, keeper = rankOf(g) >= LEGENDARY
    if (full && keeper) return false
    const name = itemName(g.item), color = RARITY_COLORS[g.item.rarity].hex
    j.stash.push(g.item)
    logFind(j, g.item)
    if (!full && (keeper || this.wanted(g.item))) this.life.say(`${name} · sent to the pack`, 1, color, g.item)
    else {
      const got = salvageItem(j, g.item.uid)
      if (got) {
        this.life.say(`${name} · salvaged`, 1, color, g.item)
        for (const [id, n] of Object.entries({ tidestone: got.tidestones, ...got.bonus })) if (n) this.life.say(items[id as keyof typeof items]?.name ?? id, n, undefined, id)
      }
    }
    return true
  }
  private take(g: GroundItem) {
    const j = this.j
    if (j.stash.length >= STASH_MAX) {
      if (this.time - this.bagSaid >= 6) {
        this.bagSaid = this.time
        this.brief('Bag full', 2)
      }
      return false
    }
    this.groundItems.splice(this.groundItems.indexOf(g), 1)
    j.stash.push(g.item)
    logFind(j, g.item)
    this.life.picked(g.item) // the loot feed, so a kill's own notice stays up
    sound.play('pickup')
    this.persist()
    return true
  }
  /** A click on a drop's name plate: takes it from a little further than walking does */
  takeLoot(uid: string) {
    const g = this.groundItems.find((o) => o.item.uid === uid)
    if (!g) return false
    if (dist(this.j, g) > Math.max(CLICK_REACH, this.sailing ? SEA_REACH : REACH)) {
      this.brief('Too far to reach', 1.2)
      return false
    }
    return this.take(g)
  }
  /** Small loot (a gem, an orb, coin) pops out of `at` and drifts to the hero */
  mote(at: Point, color: number) {
    if (this.motes.length >= MOTES) this.motes.shift()
    const a = Math.random() * Math.PI * 2, r = 0.6 + Math.random() * 0.8
    this.motes.push({ x: at.x + Math.sin(a) * r, z: at.z + Math.cos(a) * r, from: { x: at.x, z: at.z }, color, born: this.time })
  }
  update(dt: number) {
    if (this.paused) return
    const j = this.j,
      i = this.input
    this.time += dt
    this.talking = false
    if (this.collected.length) this.collected = this.collected.filter((e) => this.time - e.t0 < 0.5)
    j.playtimeMs += dt * 1000
    j.hour = (j.hour + dt / 60) % 24
    this.trigger -= dt
    this.dockTimer -= dt
    this.shake = Math.max(0, this.shake - dt)
    this.tickNotice(dt)
    if (this.dying > 0) {
      this.dying -= dt
      this.combat.flash = Math.max(0, this.combat.flash - dt) // the hit flash fades through the fall (combat.update does not run)
      if (this.dying <= 0) this.finishDie()
      return
    }
    if (i.spin || i.pitch || i.holding('lookLeft') || i.holding('lookRight')) this.lastLook = this.time
    j.yaw += i.spin + dt * 2.14 * (+i.holding('lookRight') - +i.holding('lookLeft'))
    this.pitch = clamp(
      this.pitch + i.pitch + dt * 1.3 * (+i.holding('lookDown') - +i.holding('lookUp')),
      -0.51,
      1.12,
    )
    for (const [n, slot] of (['slot1', 'slot2', 'slot3', 'slot4'] as const).entries()) if (i.hit(slot)) this.satchel.use(n)
    if (i.hit('swap')) i.wheel ||= 1
    if (i.wheel && this.sailing && j.aboard >= 4) {
      this.water.guns.cycle(i.wheel) // on a gun deck the weapon in hand is the shot
      i.wheel = 0
    }
    if (i.wheel) {
      let n = j.weapon
      for (let k = 0; k < 7; k++) {
        n = (n + i.wheel + 7) % 7
        // Same gates as setWeapon, or the wheel sticks on a level-gated school
        if (has(j, weapons[n].requires) && j.level >= (BASE_BY_ID[WEAPON_BASE_BY_INDEX[n]]?.reqLevel ?? 1)) break
      }
      this.setWeapon(n)
    }
    if (!(this.inBattle && this.sailing && j.aboard >= 4) && i.hit('eat')) {
      const id = FOODS.find((k) => j.inventory[k]),
        hp = j.hp
      if (id && consume(j, id)) {
        j.hp = Math.min(maxHp(j), j.hp + ((j.hp - hp) * this.combat.gear().stats.healInc) / 100) // healInc: food heals more
        this.combat.heroFloat('heal', j.hp - hp)
        this.brief('Ate · ' + items[id].name)
        this.pulse('spark', 1.5)
      } else this.brief(j.hp >= maxHp(j) ? 'Full vitality' : 'No food in pack')
    }
    this.traffic.update(j, this.location, this.time)
    this.move(dt)
    if (this.paused) return
    this.memory = ''
    if (this.paused) return
    if (Math.floor(this.time * 6) !== Math.floor((this.time - dt) * 6)) this.refresh()
    if (j.pin && dist(j, j.pin) < 4.5) {
      j.pin = null
      this.brief('Waypoint reached')
    }
    if (
      this.living &&
      this.location === 7 &&
      !this.inBattle && !this.combat.mobs.length &&
      !has(j, 'found_77') &&
      dist(j, place(7, 0, 24)) < 14
    ) {
      flag(j, 'found_77')
      this.combat.start('Sentinel', 4, place(7, 0, 14), 'optional')
    }
    // 0.18 patrols (SPEC section 8): out of any fight; each spot fires once a run. The renderer answers
    // through creatureGate (models loaded and warmed); a 'failed' spot is dropped
    const free = this.living && !this.sailing && !this.swimming && this.location < 8
    this.wilds.update(free)
    const roused = free && !this.hushed
    this.packs.update(this.living, roused, dt)
    this.props.update(free, dt)
    this.events.update(roused, dt)
    this.contracts.update(dt)
    this.errands.update(dt)
    if (this.paused) return // someone spoke
    this.deep.update(dt)
    this.water.update(dt)
    this.satchel.update(dt)
    this.life.update()
    if (free && !this.inBattle && !this.combat.mobs.length && !this.wilds.busy)
      for (const p of patrolsOf(this.location, j.tide.tier)) {
        const d = dist(j, p)
        if (d > 60 || this.patrolled.has(p.key)) continue
        const gate = creatureGate.check([p.squad])
        if (gate === 'failed') {
          this.patrolled.add(p.key)
          console.warn(`Patrol ${p.key} dropped: its creature models failed to load`)
        } else if (gate === 'ready' && d < 14) {
          this.combat.start(p.squad, p.n, p, 'optional', p.key, this.landLevel(p))
          if (this.combat.mobs.length) this.patrolled.add(p.key) // mark it only when the squad is on the field
          break
        }
      }
    this.delve?.tick(dt)
    this.seek(dt)
    if (this.paused) return
    if (this.groundItems.length) this.pickUp(dt)
    this.combat.update(dt)
    if (!this.paused) this.field?.update(this, dt)
    if (this.time - this.lastSave > 30 || (this.deferSave && this.time >= this.deferSave)) this.store()
  }
}
