import { clamp, rand, type Point } from './world'
import type { TrapKind } from './delve/view'
import { HERO, deckAt, deepest, free, gap, part, reach, slide, type Part } from './solids'

// Pure data: a drowned temple as rooms on a 1 m grid. No rendering, no simulation, fully seeded.
// The way in is always at the origin, the way down is toward -z. Heights fall room by room.
// Prop and Urn: `model` is an asset id, `s` the height in metres to draw it at, `y` its base
// (when y is above floor() the renderer draws a plinth under it). yaw is three.js rotation.y.

export const W = 170,
  D = 210,
  OX = -W / 2,
  OZ = -D + 14
export const SOLID = 0,
  FLOOR = 1,
  GATE = 2, // a closed door: solid until it opens
  PIT = 3 // open air over a drop: you see across it, you cannot stand on it
export type RoomKind = 'entry' | 'hall' | 'gauntlet' | 'arena' | 'crossing' | 'font' | 'boss' | 'vault' | 'shrine' | 'sigil' | 'secret' | 'flood' | 'rite' | 'sluice' | 'cells'
export type Room = {
  id: number
  kind: RoomKind
  x: number // centre
  z: number
  w: number
  d: number
  h: number // floor height
  round: boolean
  path: number // order on the critical path, -1 for a side room
  from: number // the room it hangs from
  dir: number // 0 north (-z), 1 east, 2 west
}
export type Link = { a: number; b: number; x0: number; z0: number; x1: number; z1: number; dir: number; h0: number; h1: number; width: number }
/** sealed: the warden door (needs both seals). ambush: stands open, falls during a fight. cracked: a secret's wall. */
export type Gate = { id: number; x: number; z: number; across: boolean; width: number; h: number; kind: 'sealed' | 'ambush' | 'cracked'; room: number; cells: number[]; open: boolean }
/** h: height over the floor. o: the shape a body meets, made when it is filed. */
export type Solid = Point & { r: number; h: number; o?: Part }
export type Torch = Point & { y: number; kind: 'wall' | 'brazier' | 'candles'; nx: number; nz: number; lit: boolean }
export type Urn = Point & { id: number; y: number; model: string; yaw: number; s: number }
export type Prop = Point & { y: number; model: string; yaw: number; s: number; node?: number }
/** tier: 0 gallery cache, 1 vault, 2 secret, 3 the warden's (shown from the start, opened once he falls) */
export type Chest = Point & { id: number; y: number; yaw: number; tier: number; cursed: boolean }
/** phase is a fraction of the period (0..1). yaw points along (sin yaw, cos yaw). across: the blade swings along x. */
export type Trap = Point & { y: number; period: number; phase: number } & (
    | { type: 'spikes'; w: number; d: number } // w along x, d along z
    | { type: 'pendulum'; across: boolean; reach: number }
    | { type: 'flame' | 'jet'; yaw: number; reach: number }
    | { type: 'boulder'; x2: number; z2: number; r: number }
  )
export type Mark = Point & { y: number; n: number }
/** A place round the warden's floor where depths/stage.ts builds the temple's signature set; main is behind the altar. yaw faces the middle. */
export type Station = Point & { y: number; yaw: number; main: boolean }

// Each spine holds one rite room ('rite', 'sluice' or the first 'cells'), one champion 'arena' and one 'gauntlet'
const S = (spine: string, sides: string) => ({
  spine: spine.split(' ') as RoomKind[],
  sides: sides.split(' ').map((s) => [s.split('@')[0], +s.split('@')[1]] as [RoomKind, number]),
})
export const RECIPES = [
  S('hall gauntlet rite hall arena font boss', 'vault@0.1 shrine@0.5 vault@0.8 secret@0.9'), // Chamber of Dawn
  S('hall flood gauntlet sluice arena font boss', 'vault@0.4 shrine@0.7 vault@0.2 secret@0.9'), // Hall of Rain
  S('hall arena crossing rite gauntlet font boss', 'vault@0.8 shrine@0.2 vault@0.5 secret@0.9'), // Root Sanctuary
  S('hall gauntlet crossing arena rite font boss', 'vault@0.6 shrine@0.3 vault@0.15 secret@0.85'), // Sunken Choir
  S('hall gauntlet hall arena rite font boss', 'vault@0.15 vault@0.45 vault@0.75 shrine@0.6 secret@0.9'), // Salt Archive
  S('hall gauntlet arena crossing rite font boss', 'vault@0.1 shrine@0.5 vault@0.8 secret@0.9'), // Star Temple
  S('crossing gauntlet arena crossing rite font boss', 'vault@0.4 shrine@0.7 vault@0.2 secret@0.9'), // Heart of Ash
  S('hall cells gauntlet cells arena font boss', 'vault@0.2 vault@0.6 shrine@0.4 secret@0.9'), // Captive Zemi
]

const MIX: TrapKind[][] = [['spikes'], ['jet', 'pendulum'], ['spikes', 'boulder'], ['pendulum', 'jet'], ['spikes', 'boulder'], ['pendulum'], ['flame', 'boulder'], ['spikes', 'jet', 'pendulum', 'flame', 'boulder']]
const PERIOD: Record<TrapKind, number> = { spikes: 3.2, flame: 3.2, jet: 3.6, pendulum: 3, boulder: 7 }
const IDOL = ['idol-manta', 'idol-manta', 'idol-whale', 'idol-manta', 'idol-shark', 'idol-whale', 'idol-shark', 'loot-saint-statue']
const RUBBLE = [['rock-boulder'], ['rock-reef-set'], ['root-mass', 'root-single', 'rock-moss-set'], ['rock-reef-set'], ['rock-boulder'], ['rock-boulder'], ['rock-basalt'], ['rock-boulder']]
const INVADED = 7 // the one temple the invaders hold: their cargo, their statues
const AROUND = [-1, 1, -W, W]
// for pinch() and parts(): cells and edges looked at, each with the number of the look that met it
const MET = new Int32Array(W * D), TRIED = new Int32Array(W * D * 2), looks = { n: 0 }, FROM: Point = { x: 0, z: 0 }, TO: Point = { x: 0, z: 0 }, CLOSE: Part[] = []
export const STEPS = 4 // drawn treads to the metre: within 5 cm of the floor that is walked
// The drawn footprint of each model a body meets, per metre of its height `s`: half width, half depth, height. Measured from public/depths/props.
const BULK: Record<string, number[][]> = {
  'rock-boulder': [[0.9, 0.44, 0.63]],
  'rock-reef-set': [[0.9, 0.73, 0.78], [0.9, 0.56, 0.66], [0.9, 0.82, 0.84], [0.83, 0.45, 1], [0.9, 0.64, 0.63], [0.75, 0.58, 1], [0.9, 0.64, 0.79]],
  'rock-moss-set': [[0.6, 0.9, 0.79], [0.73, 0.9, 0.69], [0.9, 0.89, 0.93], [0.6, 0.56, 1], [0.54, 0.9, 0.72], [0.69, 0.9, 0.82]],
  'rock-basalt': [[0.46, 0.9, 0.41]],
  'root-mass': [[0.9, 0.59, 0.66]],
  'root-single': [[0.27, 0.9, 0.17]],
  'offering-gold-vase': [[0.16, 0.16, 1]],
  'offering-copper-urn': [[0.21, 0.21, 1]],
  'offering-conch': [[0.9, 0.48, 0.6]],
  'loot-goblets': [[0.28, 0.28, 1]],
  'loot-candelabra': [[0.25, 0.23, 1]],
  'loot-saint-statue': [[0.42, 0.45, 1]],
  'flame-lion': [[0.37, 0.24, 1]],
  'pot-clay': [[0.6, 0.59, 1]],
  'pot-lidded': [[0.88, 0.68, 1]],
  'inv-barrel': [[0.42, 0.43, 1]],
  'inv-crate': [[0.9, 0.44, 0.76]],
  'inv-crate-long': [[0.41, 0.9, 0.69]],
}
// The warden's set by temple: [behind the altar, round the edge on even pairs, on odd pairs], each [across, toward the middle, half width, half depth]
// in the station's own frame (depths/stage.ts draws them). An across other than 0 behind the altar is mirrored.
const SETS: number[][][][] = [
  [[[5.6, -0.9, 0.45, 0.45]], [[0, 0, 0.95, 0.95]], [[0, 0, 0.95, 0.95]]],
  [[[5.2, -1.25, 1.9, 0.92]], [[0, -1, 1.15, 0.35], [-1.35, 0.5, 0.15, 0.15], [1.35, 0.5, 0.15, 0.15], [0, 0.3, 0.6, 0.6]], [[0, 0, 0.9, 0.9]]],
  [[[3.2, -0.2, 0.9, 0.9]], [], [[0, 0.1, 0.6, 0.6]]],
  [[[0, 0.1, 2, 0.8], [3.1, -1.63, 0.35, 0.35], [4.5, -1.83, 0.45, 0.45], [5.9, -2.03, 0.55, 0.55]], [[0, 0.1, 1.5, 0.55]], [[0, 0, 0.85, 0.85]]],
  [[[0, -1.7, 4.9, 0.55]], [[0, -0.3, 1.6, 0.55]], []],
  [[[4.1, -1.5, 0.4, 0.4]], [[0, 0, 1, 0.8]], [[0, 0, 1, 0.8]]],
  [[[5.2, -1.25, 1.9, 0.92]], [], []],
  [[[2.9, 0.1, 0.8, 0.8]], [[0, 0, 1.15, 1.15]], [[0, 0, 1.2, 1]]],
]
/** temple 6: the screen of basalt columns behind the altar (depths/stage.ts draws it), column c of -5..5 in the altar's frame */
export function column(c: number) {
  return { across: c * 0.55, to: -1.7 - (c & 1) * 0.35 }
}

export class Plan {
  grid = new Uint8Array(W * D)
  high = new Float32Array(W * D)
  owner = new Int16Array(W * D)
  walk = new Uint8Array(W * D)
  rev = 0 // bumps whenever walk changes, so cached paths know
  rooms: Room[] = []
  links: Link[] = []
  gates: Gate[] = []
  solids: Solid[] = []
  watch: (Point & { y: number; h: number; yaw: number })[] = [] // the carved stones in the corners
  goods: Prop[] = [] // what was left along the walls of the first room
  torches: Torch[] = []
  urns: Urn[] = []
  props: Prop[] = []
  chests: Chest[] = []
  stations: Station[] = []
  traps: Trap[] = []
  pillars: (Point & { y: number; s: number; broken: boolean })[] = []
  steles: Mark[] = [] // 0 and 1 are the inscriptions on the main path, 2 is hidden
  font!: Point & { y: number }
  exit: Point = { x: 0, z: 5 }
  altar: Point = { x: 0, z: 0 }
  boss!: Room
  wardenRoom!: Room
  sealRoom!: Room
  riteRoom!: Room
  shrineRoom: Room | null = null
  curseRoom: Room | null = null
  /** Story points by 'mission:beat', in the order missions.ts lists them. */
  beats: Record<string, Point[]> = {}
  private buckets = new Map<number, Part[]>() // furniture by cell
  private decks = new Map<number, Part[]>() // tops that carry a body, by cell
  private fixtures: Part[] = []
  /** The story's cages, in the order she opens them; depths/stage.ts draws them */
  cages: Point[] = []
  opened = -1 // how many of them stand open
  private bars: Part[] = []
  private extras: Part[] = [] // furniture that is not in `solids`
  private trial: Point = { x: 0, z: 0 }
  /** fallen column drums (two to a column, `q`), and the gold banks of the secret rooms: depths/stage.ts draws both */
  drums: { room: number; c: number; q: number; x: number; z: number; yaw: number; r: number }[] = []
  hoard: { room: number; x: number; y: number; z: number; r: number }[] = []
  private stones = new Map<number, Part>() // wall cells as shapes, made when first met; a list that was handed out keeps them
  private list: Part[] = []
  private start = { x: 0, z: 0 }
  private paved = false

  constructor(
    readonly site: number,
    readonly seed: number,
    readonly story: boolean,
  ) {
    const rng = rand((seed * 7919 + site * 104729 + 17) >>> 0)
    for (let i = 0; i < 6; i++) rng()
    let attempt = 0
    while (!this.lay(rng, attempt)) if (++attempt > 80) throw new Error(`no layout for temple ${site} seed ${seed}`)
    const path = this.rooms.filter((r) => r.path >= 0)
    this.wardenRoom = this.boss
    this.sealRoom = path.find((r) => r.kind === 'arena')!
    this.riteRoom = path.find((r) => r.kind === 'rite' || r.kind === 'sluice' || r.kind === 'cells')!
    this.shrineRoom = this.rooms.find((r) => r.kind === 'shrine') ?? null
    this.curseRoom = this.rooms.filter((r) => r.kind === 'vault')[1] ?? null
    this.script()
    this.furnish(rng)
    this.bar()
    for (const s of this.solids) this.bucket(s)
    this.pave()
    this.light()
    this.furbish()
    if (this.story) this.cages = this.beats['3-2:2'] ?? this.beats['4-4:1'] ?? []
    this.uncage(0)
  }

  // ---------------------------------------------------------------- grid helpers
  at(x: number, z: number) {
    const i = Math.floor(x - OX),
      k = Math.floor(z - OZ)
    return i < 0 || k < 0 || i >= W || k >= D ? -1 : k * W + i
  }
  tile(x: number, z: number) {
    const n = this.at(x, z)
    return n < 0 ? SOLID : this.grid[n]
  }
  open(x: number, z: number) {
    return this.tile(x, z) === FLOOR
  }
  /** Room id, 1000 + link index in a corridor, -1 in stone. */
  roomAt(p: Point) {
    const n = this.at(p.x, p.z)
    return n < 0 ? -1 : this.owner[n]
  }
  /** Floor height: bilinear over the cells you could stand on, so rooms are flat and stairs are smooth underfoot. */
  floor(p: Point) {
    const u = p.x - OX - 0.5,
      v = p.z - OZ - 0.5,
      i = Math.floor(u),
      k = Math.floor(v),
      fx = u - i,
      fz = v - k
    let sum = 0,
      weight = 0
    for (let a = 0; a < 2; a++)
      for (let b = 0; b < 2; b++) {
        const x = i + a,
          z = k + b
        if (x < 0 || z < 0 || x >= W || z >= D) continue
        const n = z * W + x
        if (this.grid[n] === SOLID || this.grid[n] === PIT) continue
        const w = (a ? fx : 1 - fx) * (b ? fz : 1 - fz) + 1e-5
        sum += this.high[n] * w
        weight += w
      }
    return weight > 0 ? sum / weight : this.high[clamp(k, 0, D - 1) * W + clamp(i, 0, W - 1)]
  }
  /** The stair a point is on: a passage cell between its two landings */
  stair(x: number, z: number): Link | undefined {
    const n = this.at(x, z), l = n < 0 ? undefined : this.links[this.owner[n] - 1000]
    return l && Math.abs(l.h1 - l.h0) > 0.05 && Math.abs(this.high[n] - l.h0) > 0.01 && Math.abs(this.high[n] - l.h1) > 0.01 ? l : undefined
  }
  /** On a stair the drawn tread under (x, z), STEPS to the metre and flat across its cell; elsewhere the floor */
  tread(x: number, z: number) {
    const l = this.stair(x, z)
    if (!l) return this.floor({ x, z })
    const cz = l.dir === 0 ? (Math.floor((z - OZ) * STEPS) + 0.5) / STEPS + OZ : Math.floor(z - OZ) + 0.5 + OZ
    const cx = l.dir !== 0 ? (Math.floor((x - OX) * STEPS) + 0.5) / STEPS + OX : Math.floor(x - OX) + 0.5 + OX
    return this.floor({ x: cx, z: cz })
  }
  /** What carries a walking body: the floor, or the top of a dais tier or a plinth's footing on it */
  walked(p: Point) {
    const list = this.decks.get(this.at(p.x, p.z))
    let y = this.floor(p)
    // on a stair never more than 5 cm off the tread that is drawn there
    if (this.stair(p.x, p.z)) {
      const drawn = this.tread(p.x, p.z)
      y = clamp(y, drawn - 0.05, drawn + 0.05)
    }
    return list ? Math.max(y, deckAt(list, p.x, p.z, 99)) : y
  }
  /** Is furniture there at world height y? (walls and floor are the caller's) */
  furnished(p: Point, y: number) {
    const list = this.buckets.get(this.at(p.x, p.z))
    if (list) for (const o of list) if (y >= o.lo && y < o.hi && gap(o, p.x, p.z) < 0) return true
    return false
  }
  // every cell that its reach and a body's can touch gets it
  private file(map: Map<number, Part[]>, o: Part) {
    const r = Math.ceil(reach(o) + 0.7)
    for (let i = -r; i <= r; i++)
      for (let k = -r; k <= r; k++) {
        const n = this.at(o.x + i, o.z + k)
        if (n < 0) continue
        const list = map.get(n)
        if (list) {
          if (!list.includes(o)) list.push(o)
        } else map.set(n, [o])
      }
  }
  private bucket(s: Solid) {
    const y = this.floor(s)
    s.o ??= part(s.x, s.z, 0, 0, s.r, 0, y - 1, y + s.h)
    this.file(this.buckets, s.o)
  }
  /** A box `h` high standing on the floor, or from `lo`: w and d are its half widths, `round` of them is corner */
  private box(x: number, z: number, w: number, d: number, h: number, yaw = 0, round = 0, lo?: number) {
    const y = lo ?? this.floor({ x, z }), o = part(x, z, w - round, d - round, round, yaw, lo ?? y - 1, y + h)
    this.extras.push(o)
    this.file(this.buckets, o)
  }
  /** The fixtures of the rite in play replace those of the one before (the plan outlives a run) */
  fix(parts: Part[]) {
    this.swap(this.fixtures, parts)
    this.fixtures = parts
    this.pave()
  }
  /** The first `open` cages are gone, the others stand shut */
  uncage(open: number) {
    if (open === this.opened) return
    this.opened = open
    const bars = this.cages.slice(open).map((p) => part(p.x, p.z, 0, 0, 0.89, 0, this.floor(p) - 1, this.floor(p) + 2))
    this.swap(this.bars, bars)
    this.bars = bars
    this.pave()
  }
  private swap(old: Part[], now: Part[]) {
    if (old.length) for (const list of this.buckets.values()) for (let i = list.length - 1; i >= 0; i--) if (old.includes(list[i])) list.splice(i, 1)
    for (const o of now) this.file(this.buckets, o)
  }
  /** What is drawn on the floor beyond `solids`: it stops bodies and the lens, but neither the rooms nor the walk grid know of it */
  private furbish() {
    const first = this.rooms[0], left = this.site === 7 ? ['inv-barrel', 'inv-crate', 'inv-crate-long'] : ['offering-gold-vase', 'pot-lidded', 'offering-copper-urn']
    for (const s of [-1, 1])
      for (let i = 0; i < 3; i++)
        this.goods.push({ x: first.x + s * (first.w / 2 - 0.65), z: first.z - 0.5 + (i - 1) * 0.75, y: first.h, model: left[i], yaw: i * 2.1 + s, s: i === 1 ? 1 : 0.7 })
    for (const p of [...this.props, ...this.urns, ...this.goods]) {
      const rows = BULK[p.model]
      if (!rows) continue
      const [w, d, h] = rows[((p as Prop).node ?? 0) % rows.length], y = this.floor(p),
        // a jar stays near enough to break by running into it (delve strike reaches 0.9 m)
        most = this.urns.includes(p as Urn) ? 0.55 : 99,
        a = Math.min(most, w * p.s), b = Math.min(most, d * p.s)
      this.box(p.x, p.z, a, b, h * p.s, p.yaw, Math.min(a, b) * 0.6, p.y - y > 0.15 ? p.y : undefined)
    }
    // the footing slab under everything raised on a plinth
    for (const p of this.props) {
      const y = this.floor(p)
      if (p.y - y <= 0.15 || p.model === 'flame-lion') continue
      const half = (Math.max(0.6, p.s * 0.55) + 0.35) / 2
      this.file(this.decks, part(p.x, p.z, half, half, 0, p.yaw, y - 1, y + 0.2, true))
    }
    // door jambs: the shaft, and the wider foot
    for (const l of this.links)
      for (const s of [-1, 1])
        for (const end of [0, 1]) {
          const o = (l.width / 2 + 0.12) * s,
            x = l.dir === 0 ? (l.x0 + l.x1) / 2 + o : end ? l.x1 : l.x0,
            z = l.dir === 0 ? (end ? l.z1 : l.z0) : (l.z0 + l.z1) / 2 + o,
            yaw = l.dir === 0 ? 0 : Math.PI / 2
          this.box(x, z, 0.31, 0.475, 5, yaw)
          this.box(x, z, 0.4, 0.55, 0.5, yaw)
        }
    // watch stones in the inner corners of the square rooms
    const taken: Point[] = [...this.torches, ...this.props, ...this.urns, ...this.goods, ...this.chests, ...this.steles]
    for (const r of this.rooms) {
      if (r.round) continue
      for (const sx of [-1, 1])
        for (const sz of [-1, 1]) {
          const x = r.x + sx * (r.w / 2 - 0.55), z = r.z + sz * (r.d / 2 - 0.55)
          if (this.tile(x, z) !== FLOOR || this.tile(x + sx, z) !== SOLID || this.tile(x, z + sz) !== SOLID || taken.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < 1.21)) continue
          const h = r.kind === 'boss' || r.kind === 'arena' ? 3.4 : 2.3
          this.watch.push({ x, z, y: this.floor({ x, z }), h, yaw: Math.atan2(-sx, -sz) })
          this.box(x, z, 0.22 * h, 0.22 * h, h, 0, 0.15 * h)
        }
    }
    // the warden's set (depths/stage.ts draws it): the dais, and what of each great piece a body would walk into
    for (let i = 0; i < this.stations.length; i++) {
      const st = this.stations[i], fx = Math.sin(st.yaw), fz = Math.cos(st.yaw), y = this.floor(st)
      if (st.main)
        for (let t = 0; t < 3; t++)
          this.file(this.decks, part(st.x - fx * 0.5, st.z - fz * 0.5, (6.6 - t * 1.1) / 2, (3.6 - t * 0.5) / 2, 0, st.yaw, y - 1, y + 0.22 * t + 0.22, true))
      for (const [across, to, w, d] of SETS[this.site][st.main ? 0 : 1 + ((i >> 1) & 1)])
        for (const s of st.main && across ? [-1, 1] : [1]) this.box(st.x + fz * across * s + fx * to, st.z - fx * across * s + fz * to, w, d, 2.5, st.yaw)
      if (st.main && this.site === 6)
        for (let c = -5; c <= 5; c++) {
          const o = column(c)
          this.box(st.x + fz * o.across + fx * o.to, st.z - fx * o.across + fz * o.to, 0.34, 0.34, 2.6, st.yaw, 0.34)
        }
    }
    for (const r of this.rooms) {
      if (r.kind === 'secret')
        for (const e of [-1, 1]) {
          let x = r.x + e * 2.4, z = r.z - 1.2 + e * 0.8
          // a bank before the door goes across the room, near the other side wall
          if (this.before(x, z, 2.5)) (x = r.x - e * 2.4), (z = r.z + 2.2)
          this.hoard.push({ room: r.id, x, y: r.h, z, r: 0.85 })
          this.box(x, z, 0.85, 0.72, 0.47, 0, 0.6)
        }
      if (r.kind !== 'arena' && r !== this.sealRoom) continue
      const R = Math.min(r.w, r.d) / 2
      for (let c = 0; c < 6; c++) {
        const t = c * 1.047 + 0.3, x = r.x + Math.sin(t) * (R - 1.6), z = r.z + Math.cos(t) * (R - 1.6)
        if (this.tile(x, z) !== FLOOR || Math.abs(this.floor({ x, z }) - r.h) > 0.05) continue
        for (let q = 0; q < 2; q++) {
          const o = { room: r.id, c, q, x: x + Math.cos(t) * q * 0.9, z: z - Math.sin(t) * q * 0.9, yaw: t + Math.PI / 2 + q * 0.5, r: 0.42 - q * 0.06 }
          // drawn 0.75 long from (x, z) along its yaw
          const mx = o.x + Math.sin(o.yaw) * 0.375, mz = o.z + Math.cos(o.yaw) * 0.375
          if (this.before(mx, mz, 2)) continue
          this.drums.push(o)
          this.box(mx, mz, o.r, 0.375, 0.3 + o.r, o.yaw, 0.1)
        }
      }
    }
  }
  /** Is this spot before a doorway? Nothing lies there: with the jambs it would shut a room off the walk grid */
  private before(x: number, z: number, far: number) {
    return this.links.some((l) => Math.hypot(Math.max(l.x0 - x, 0, x - l.x1), Math.max(l.z0 - z, 0, z - l.z1)) < far)
  }
  /** Recomputes where a body fits: after a gate moves, a pot breaks or something is set down. */
  private pave() {
    for (let n = 0; n < W * D; n++) this.walk[n] = this.grid[n] === FLOOR ? 1 : 0
    for (const s of this.solids) {
      const want = s.r + 0.36,
        r = Math.ceil(want)
      for (let i = -r; i <= r; i++)
        for (let k = -r; k <= r; k++) {
          const x = Math.floor(s.x + i - OX),
            z = Math.floor(s.z + k - OZ)
          if (Math.hypot(s.x - OX - x - 0.5, s.z - OZ - z - 0.5) < want) this.walk[z * W + x] = 0
        }
    }
    // the same for what is drawn beyond them; a rite fixture and a cage leave their own cell, that is where one walks to
    for (const list of [this.extras, this.fixtures, this.bars])
      for (const o of list) {
        const r = Math.ceil(reach(o) + 0.36)
        for (let i = -r; i <= r; i++)
          for (let k = -r; k <= r; k++) {
            if (i === 0 && k === 0 && list !== this.extras) continue
            const x = Math.floor(o.x + i - OX),
              z = Math.floor(o.z + k - OZ)
            if (o.lo < this.high[z * W + x] + HERO.tall && gap(o, OX + x + 0.5, OZ + z + 0.5) < 0.36) this.walk[z * W + x] = 0
          }
      }
    this.pinch()
    this.paved = true
    this.rev++
  }
  /** The cells of the rite fixtures and cages: a way may end on one, none leads through */
  own = new Set<number>()
  /** Two cells may each have room while a piece and a wall leave none between them: the one nearer the piece is shut */
  private pinch() {
    const own = this.own
    own.clear()
    for (const o of this.fixtures) own.add(this.at(o.x, o.z))
    for (const o of this.bars) own.add(this.at(o.x, o.z))
    const now = ++looks.n, a = FROM, b = TO, walk = this.walk
    const pieces: { x: number; z: number; far: number }[] = []
    for (const o of this.solids) pieces.push({ x: o.x, z: o.z, far: o.r + 0.9 })
    for (const o of this.extras) pieces.push({ x: o.x, z: o.z, far: reach(o) + 0.9 })
    for (const o of pieces) {
      const far = o.far, r = Math.ceil(far)
      for (let i = -r; i <= r; i++)
        for (let k = -r; k <= r; k++) {
          const x = Math.floor(o.x + i - OX), z = Math.floor(o.z + k - OZ), n = z * W + x
          if (!walk[n]) continue
          a.x = OX + x + 0.5
          a.z = OZ + z + 0.5
          const near = Math.hypot(a.x - o.x, a.z - o.z)
          if (near > far || own.has(n)) continue
          for (let q = 0; q < 4; q++) {
            const way = q % 2 ? -1 : 1, step = q < 2 ? way : way * W, edge = Math.min(n, n + step) * 2 + (q < 2 ? 0 : 1)
            if (!walk[n] || !walk[n + step] || TRIED[edge] === now || own.has(n + step)) continue
            TRIED[edge] = now
            b.x = a.x + (q < 2 ? way : 0)
            b.z = a.z + (q < 2 ? 0 : way)
            if (this.straight(a, b, n, n + step) || this.walks(a, b)) continue
            const other = Math.hypot(b.x - o.x, b.z - o.z) < near, shut = other ? n + step : n
            if (!this.parts(shut, other ? n : n + step)) walk[shut] = 0
          }
        }
      }
  }
  /** Would shutting cell m cut its neighbours off from each other (`past`, the one it is shut for, aside)? Then it stays: a far way round counts as none */
  private parts(m: number, past: number) {
    const ends = [m - 1, m + 1, m - W, m + W].filter((v) => v !== past && this.walk[v])
    if (ends.length < 2) return false
    const now = ++looks.n, q = [ends[0]]
    MET[ends[0]] = now
    let left = ends.length - 1
    for (let a = 0; a < q.length && q.length < 200 && left > 0; a++)
      for (const step of AROUND) {
        const v = q[a] + step
        if (v === m || !this.walk[v] || MET[v] === now) continue
        MET[v] = now
        q.push(v)
        if (ends.includes(v)) left--
      }
    return left > 0
  }
  /** Has the straight line from one cell to the next room all the way? Cheap, so that few lines must be walked */
  private straight(a: Point, b: Point, from: number, to: number) {
    // the stone is not asked: from the middle of a cell to the middle of the next no body reaches it
    const x = (a.x + b.x) / 2, z = (a.z + b.z) / 2
    CLOSE.length = 0
    for (const n of [from, to]) {
      const list = this.buckets.get(n)
      if (list) for (const o of list) if ((o.x - x) ** 2 + (o.z - z) ** 2 < (o.w + o.d + o.round + 0.7) ** 2 && gap(o, x, z) < 0.7) CLOSE.push(o)
    }
    if (!CLOSE.length) return true
    const y = this.floor(a)
    for (let t = 1; t < 6; t++) if (deepest(CLOSE, a.x + ((b.x - a.x) * t) / 6, a.z + ((b.z - a.z) * t) / 6, y, HERO) > 0) return false
    return true
  }
  /** How far a body standing at p would reach into a piece (not the stone) */
  crowded(p: Point) {
    const list = this.buckets.get(this.at(p.x, p.z))
    return list ? deepest(list, p.x, p.z, this.floor(p), HERO) : 0
  }
  addSolid(s: Solid) {
    this.solids.push(s)
    this.bucket(s)
    this.pave()
  }
  dropSolid(p: Point) {
    const s = this.solids.find((v) => Math.abs(v.x - p.x) < 0.02 && Math.abs(v.z - p.z) < 0.02)
    if (!s) return
    this.solids.splice(this.solids.indexOf(s), 1)
    // and with a jar its drawn shape, which stands on the same spot
    for (const list of this.buckets.values()) for (let i = list.length - 1; i >= 0; i--) if (list[i].x === s.x && list[i].z === s.z) list.splice(i, 1)
    this.extras = this.extras.filter((o) => o.x !== s.x || o.z !== s.z)
    this.pave()
  }
  /** Walls, shut gates, drops and furniture round the way from a to b, as shapes */
  private around(a: Point, b: Point) {
    const list = this.list,
      // two cells to spare: a body pushed off furniture leaves the straight way
      i1 = Math.floor(Math.max(a.x, b.x) - OX) + 2,
      k1 = Math.floor(Math.max(a.z, b.z) - OZ) + 2
    list.length = 0
    for (let k = Math.floor(Math.min(a.z, b.z) - OZ) - 2; k <= k1; k++)
      for (let i = Math.floor(Math.min(a.x, b.x) - OX) - 2; i <= i1; i++) {
        if (i >= 0 && k >= 0 && i < W && k < D) {
          const near = this.buckets.get(k * W + i)
          if (near) for (const o of near) if (!list.includes(o)) list.push(o)
          if (this.grid[k * W + i] === FLOOR) continue
        }
        // a stone cell, its corners rounded so that a body keeps 0.42 m from it
        let o = this.stones.get(k * 1000 + i)
        if (!o) this.stones.set(k * 1000 + i, (o = part(OX + i + 0.5, OZ + k + 0.5, 0.5, 0.5, 0.42 - HERO.r, 0, -99, 99)))
        list.push(o)
      }
    return list
  }
  /** The parts round p, for what only reads them (limp bodies): stone, furniture, fixtures, and the tops that carry. The list is reused by the next look, the parts stay as they are */
  near(p: Point) {
    const list = this.around(p, p), i0 = Math.floor(p.x - OX), k0 = Math.floor(p.z - OZ)
    for (let k = k0 - 2; k <= k0 + 2; k++)
      for (let i = i0 - 2; i <= i0 + 2; i++) {
        const tops = i >= 0 && k >= 0 && i < W && k < D ? this.decks.get(k * W + i) : undefined
        if (tops) for (const o of tops) if (!list.includes(o)) list.push(o)
      }
    return list
  }
  /** A point inside stone leaves it first: under a fallen ambush gate into the room it shuts (where the fight and the hero are), else by the nearest open face */
  private unstick(p: Point) {
    const n = this.at(p.x, p.z)
    if (n >= 0 && this.grid[n] === FLOOR) return false
    const g = n >= 0 && this.grid[n] === GATE ? this.gates.find((v) => v.cells.includes(n)) : undefined
    if (g) {
      const to = g.kind === 'ambush' ? this.rooms[g.room] : p, side = g.width / 2 - 0.42
      if (g.across) (p.z = g.z + (to.z < g.z ? -0.925 : 0.925)), (p.x = clamp(p.x, g.x - side, g.x + side))
      else (p.x = g.x + (to.x < g.x ? -0.925 : 0.925)), (p.z = clamp(p.z, g.z - side, g.z + side))
      return true
    }
    const x0 = Math.floor(p.x - OX) + OX, z0 = Math.floor(p.z - OZ) + OZ
    let best = 9, bx = 0, bz = 0
    for (let side = 0; side < 4; side++) {
      const dx = side === 0 ? -1 : side === 1 ? 1 : 0, dz = side === 2 ? -1 : side === 3 ? 1 : 0
      const far = dx < 0 ? p.x - x0 : dx > 0 ? x0 + 1 - p.x : dz < 0 ? p.z - z0 : z0 + 1 - p.z
      if (far < best && this.open(x0 + 0.5 + dx, z0 + 0.5 + dz)) (best = far), (bx = dx), (bz = dz)
    }
    if (best === 9) Object.assign(p, this.nearest(p))
    else (p.x += bx * (best + 0.42)), (p.z += bz * (best + 0.42))
    return true
  }
  /** Keeps a body out of walls, shut gates, drops and furniture. With `from` the whole way there is walked, so no step of any
   *  length passes stone: it stops or slides along. Without it only the end is freed (a placement, not a step) */
  confine(p: Point, from?: Point) {
    const a = this.start
    a.x = from ? from.x : p.x
    a.z = from ? from.z : p.z
    const out = this.unstick(a)
    if (out) free(this.around(a, a), a, this.floor(a), HERO) // a jamb or a jar may stand where it comes out
    if (from) {
      // a long way goes in stretches, each with the walls round where the body really is by then
      const n = Math.max(1, Math.ceil(Math.hypot(p.x - a.x, p.z - a.z) / 0.6)), dx = (p.x - a.x) / n, dz = (p.z - a.z) / n
      for (let s = 0; s < n; s++) {
        p.x = a.x + dx
        p.z = a.z + dz
        slide(this.around(a, p), a, p, this.floor(a), HERO)
        a.x = p.x
        a.z = p.z
      }
    } else {
      p.x = a.x
      p.z = a.z
      // wedged between a wall and a pot: the nearest place with room
      if (!free(this.around(p, p), p, this.floor(p), HERO)) {
        Object.assign(p, this.nearest(p))
        free(this.around(p, p), p, this.floor(p), HERO)
      }
      // a save or a drop may fall into a nook that jars, roots and a wall have closed: the nearest place that leads out
      if (this.paved && !this.leads(p)) {
        Object.assign(p, this.nearest(p, true))
        free(this.around(p, p), p, this.floor(p), HERO)
      }
    }
    return p
  }
  /** Does a straight walk from a end on b? It slides round what it brushes */
  walks(a: Point, b: Point) {
    const q = this.trial
    q.x = b.x
    q.z = b.z
    this.confine(q, a)
    return Math.hypot(q.x - b.x, q.z - b.z) < 0.1
  }
  /** The walk cell a body at p really gets to: where it stands, else the nearest one it can walk straight to (never one behind a body) */
  reach(p: Point): Point | undefined {
    const n = this.at(p.x, p.z)
    if (n >= 0 && this.walk[n]) return p
    const near: Point[] = [], x0 = Math.floor(p.x - OX) + OX + 0.5, z0 = Math.floor(p.z - OZ) + OZ + 0.5
    for (let i = -2; i <= 2; i++)
      for (let k = -2; k <= 2; k++) {
        const c = { x: x0 + i, z: z0 + k }, m = this.at(c.x, c.z)
        if (m >= 0 && this.walk[m]) near.push(c)
      }
    near.sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))
    for (const c of near) if (this.walks(p, c)) return c
    return undefined
  }
  /** Is this walk cell part of more than a nook? */
  private roomy(n: number) {
    const q = [n]
    for (let a = 0; a < q.length && q.length < 20; a++)
      for (const m of [q[a] - 1, q[a] + 1, q[a] - W, q[a] + W]) if (this.walk[m] && !q.includes(m)) q.push(m)
    return q.length >= 20
  }
  private leads(p: Point) {
    const q = this.reach(p)
    return q !== undefined && this.roomy(this.at(q.x, q.z))
  }
  /** Straight line over open floor or open air (shots cross a pit, blades do not cross a wall): every cell it crosses counts, corners too */
  sees(a: Point, b: Point): boolean {
    if (a.x > b.x || (a.x === b.x && a.z > b.z)) [a, b] = [b, a] // same walk both ways
    const u = a.x - OX, v = a.z - OZ, dx = b.x - a.x, dz = b.z - a.z, sx = dx < 0 ? -1 : 1, sz = dz < 0 ? -1 : 1
    let i = Math.floor(u), k = Math.floor(v),
      // shares of the line to the next cell edge each way
      nx = dx ? (dx > 0 ? i + 1 - u : u - i) / Math.abs(dx) : Infinity,
      nz = dz ? (dz > 0 ? k + 1 - v : v - k) / Math.abs(dz) : Infinity
    const stepX = dx ? 1 / Math.abs(dx) : 0, stepZ = dz ? 1 / Math.abs(dz) : 0
    for (;;) {
      if (this.stone(i, k)) return false
      if (Math.min(nx, nz) > 1) return true
      const across = nx <= nz, down = nz <= nx
      if (across && down && this.stone(i + sx, k) && this.stone(i, k + sz)) return false // through the corner between two
      if (across) (i += sx), (nx += stepX)
      if (down) (k += sz), (nz += stepZ)
    }
  }
  private stone(i: number, k: number) {
    const t = i < 0 || k < 0 || i >= W || k >= D ? SOLID : this.grid[k * W + i]
    return t === SOLID || t === GATE
  }
  /** The closest place a body fits (plain open floor while the temple is still being built). `out`: one in sight that leads somewhere */
  nearest(p: Point, out = false): Point {
    const ok = (x: number, z: number) => {
      const n = this.at(x, z)
      if (n < 0 || (this.paved ? this.walk[n] !== 1 : this.grid[n] !== FLOOR)) return false
      return !out || (this.roomy(n) && this.sees(p, { x, z }))
    }
    if (ok(p.x, p.z)) return { x: p.x, z: p.z }
    for (let r = 1; r < 60; r++)
      for (let a = 0; a < r * 8; a++) {
        const t = (a / (r * 8)) * Math.PI * 2,
          q = { x: p.x + Math.cos(t) * r, z: p.z + Math.sin(t) * r }
        if (ok(q.x, q.z)) return { x: Math.floor(q.x) + 0.5, z: Math.floor(q.z) + 0.5 }
      }
    return { x: 0, z: 2.5 }
  }
  openGate(g: Gate) {
    this.set(g, true)
    this.pave()
  }
  shutGate(g: Gate) {
    this.set(g, false)
    this.pave()
  }
  private set(g: Gate, open: boolean) {
    for (const n of g.cells) this.grid[n] = open ? FLOOR : GATE
    g.open = open
  }

  // ---------------------------------------------------------------- layout
  private lay(rng: () => number, attempt: number) {
    this.grid.fill(SOLID)
    this.high.fill(0)
    this.owner.fill(-1)
    this.rooms = []
    this.links = []
    const taken: [number, number, number, number][] = []
    const size: Record<RoomKind, () => [number, number, boolean]> = {
      entry: () => [13, 15, false],
      hall: () => [17 + Math.floor(rng() * 6), 17 + Math.floor(rng() * 5), rng() < 0.2],
      gauntlet: () => [9, 25, false],
      arena: () => [25, 25, true],
      crossing: () => [25, 23, false],
      font: () => [11, 11, true],
      boss: () => [33, 33, true],
      vault: () => [11, 11, false],
      shrine: () => [11, 11, true],
      sigil: () => [21, 21, true],
      secret: () => [9, 9, false],
      flood: () => [21, 19, false],
      rite: () => [21, 21, true],
      sluice: () => [19, 17, false],
      cells: () => [23, 19, false],
    }
    const free = (x0: number, z0: number, x1: number, z1: number) =>
      x0 > OX + 3 && x1 < OX + W - 3 && z0 > OZ + 3 && z1 < OZ + D - 1 && !taken.some(([a, b, c, d]) => x0 < c && x1 > a && z0 < d && z1 > b)
    const attach = (from: Room, kind: RoomKind, dirs: number[], path: number): Room | null => {
      for (let t = 0; t < 26; t++) {
        const dir = dirs[Math.floor(rng() * dirs.length)]
        let [w, d, round] = size[kind]()
        if (kind === 'gauntlet' && dir) [w, d] = [d, w]
        const len = 5 + Math.floor(rng() * 4) + (path >= 0 ? 1 : 0),
          sx = dir === 1 ? 1 : dir === 2 ? -1 : 0,
          sz = dir === 0 ? -1 : 0,
          slide = Math.round((rng() - 0.5) * 5) * (from.kind === 'entry' ? 0 : 1) // the hero walks straight through his first door
        const x = Math.round(from.x + sx * (from.w / 2 + len + w / 2) + (dir === 0 ? slide : 0)),
          z = Math.round(from.z + sz * (from.d / 2 + len + d / 2) + (dir === 0 ? 0 : slide))
        const x0 = x - Math.floor(w / 2),
          z0 = z - Math.floor(d / 2)
        if (!free(x0 - 3, z0 - 3, x0 + w + 3, z0 + d + 3)) continue
        const drop = path >= 0 ? 1.1 + rng() * 0.9 : (rng() - 0.35) * 1.1
        const room: Room = { id: this.rooms.length, kind, x: x0 + w / 2, z: z0 + d / 2, w, d, h: clamp(from.h - drop, 0.5, 17), round, path, from: from.id, dir }
        // the corridor runs along the line both rooms share
        const cx = dir === 0 ? clamp(room.x, from.x - from.w * 0.25, from.x + from.w * 0.25) : 0,
          cz = dir === 0 ? 0 : clamp(room.z, from.z - from.d * 0.25, from.z + from.d * 0.25),
          width = path >= 0 ? 6 : 4
        if (dir === 0 && Math.abs(cx - room.x) > w * 0.3) continue
        if (dir !== 0 && Math.abs(cz - room.z) > d * 0.3) continue
        const link: Link =
          dir === 0
            ? { a: from.id, b: room.id, x0: Math.round(cx - width / 2), x1: Math.round(cx - width / 2) + width, z0: Math.round(room.z + d / 2), z1: Math.round(from.z - from.d / 2), dir, h0: from.h, h1: room.h, width }
            : dir === 1
              ? { a: from.id, b: room.id, x0: Math.round(from.x + from.w / 2), x1: Math.round(room.x - w / 2), z0: Math.round(cz - width / 2), z1: Math.round(cz - width / 2) + width, dir, h0: from.h, h1: room.h, width }
              : { a: from.id, b: room.id, x0: Math.round(room.x + w / 2), x1: Math.round(from.x - from.w / 2), z0: Math.round(cz - width / 2), z1: Math.round(cz - width / 2) + width, dir, h0: from.h, h1: room.h, width }
        this.rooms.push(room)
        this.links.push(link)
        taken.push([x0 - 1, z0 - 1, x0 + w + 1, z0 + d + 1])
        taken.push([link.x0 - 1, link.z0 - 1, link.x1 + 1, link.z1 + 1])
        return room
      }
      return null
    }
    const entry: Room = { id: 0, kind: 'entry', x: 0.5, z: -0.5, w: 13, d: 15, h: 17, round: false, path: 0, from: -1, dir: 0 }
    this.rooms.push(entry)
    taken.push([-8, -10, 9, 9])
    // The critical path bends, so no temple reads as a corridor
    const recipe = RECIPES[this.site]
    const spine = recipe.spine
    let last: Room | null = entry
    for (let i = 0; i < spine.length; i++) {
      const bend = i === 0 ? [0] : spine[i] === 'boss' ? [0, 0, 1, 2] : last!.dir === 0 ? [0, 1, 2, 1, 2] : [0, 0, last!.dir]
      last = attach(last!, spine[i], bend, i + 1)
      if (!last) return false
    }
    this.boss = last!
    // hosts: path rooms, nearest the wanted position first (0 = first hall, 1 = last room before the boss)
    const path = this.rooms.filter((r) => r.path >= 0 && r.kind !== 'boss').sort((p, q) => p.path - q.path)
    const side = (from: Room, kind: RoomKind) => {
      const next = this.rooms.find((r) => r.path === from.path + 1)
      const free = [0, 1, 2].filter((d) => d !== next?.dir && !(from.dir === 1 && d === 2) && !(from.dir === 2 && d === 1))
      return attach(from, kind, free, -1)
    }
    for (const [kind, at] of recipe.sides) {
      const want = at * (path.length - 1)
      const hosts = [...path].sort((p, q) => Math.abs(p.path - want) - Math.abs(q.path - want))
      if (!hosts.some((h) => side(h, kind)) && attempt < 40) return false
    }

    // carve
    for (const r of this.rooms) {
      const x0 = Math.round(r.x - r.w / 2),
        z0 = Math.round(r.z - r.d / 2)
      for (let k = 0; k < r.d; k++)
        for (let i = 0; i < r.w; i++) {
          const u = (i + 0.5) / r.w - 0.5,
            v = (k + 0.5) / r.d - 0.5
          if (r.round && u * u + v * v > 0.252) continue
          const n = this.at(x0 + i + 0.5, z0 + k + 0.5)
          if (n < 0) return false
          this.grid[n] = FLOOR
          // a flooded hall: knee-deep corners, a dry cross of causeways between the doors
          this.high[n] = r.kind === 'flood' && Math.abs(u * r.w) > 3.5 && Math.abs(v * r.d) > 3.5 ? r.h - 0.45 : r.h
          this.owner[n] = r.id
        }
    }
    for (let index = 0; index < this.links.length; index++) {
      const l = this.links[index]
      const along = l.dir === 0 ? l.z1 - l.z0 : l.x1 - l.x0
      // reach into round rooms, whose edge falls short of the bounding box
      const pad = 5
      for (let k = l.z0 - (l.dir === 0 ? pad : 0); k < l.z1 + (l.dir === 0 ? pad : 0); k++)
        for (let i = l.x0 - (l.dir ? pad : 0); i < l.x1 + (l.dir ? pad : 0); i++) {
          const n = this.at(i + 0.5, k + 0.5)
          if (n < 0 || this.grid[n] === FLOOR) continue
          const t = l.dir === 0 ? (l.z1 - k - 0.5) / along : l.dir === 1 ? (i + 0.5 - l.x0) / along : (l.x1 - i - 0.5) / along
          this.grid[n] = FLOOR
          this.high[n] = l.h0 + (l.h1 - l.h0) * clamp(t * 1.16 - 0.08)
          this.owner[n] = 1000 + index
        }
    }
    // the crossing: stone bridges over a drop
    for (const c of this.rooms.filter((r) => r.kind === 'crossing')) {
      const doors = this.links.filter((l) => l.a === c.id || l.b === c.id)
      const x0 = Math.round(c.x - c.w / 2),
        z0 = Math.round(c.z - c.d / 2)
      for (let k = 2; k < c.d - 2; k++)
        for (let i = 2; i < c.w - 2; i++) {
          const x = x0 + i + 0.5,
            z = z0 + k + 0.5
          const hub = Math.hypot(x - c.x, z - c.z) < 5.3
          const bridge = doors.some((l) =>
            l.dir === 0 ? x > l.x0 - 0.2 && x < l.x1 + 0.2 && (l.a === c.id ? z < c.z + 1 : z > c.z - 1) : z > l.z0 - 0.2 && z < l.z1 + 0.2 && ((l.a === c.id) === (l.dir === 1) ? x > c.x - 1 : x < c.x + 1),
          )
          // a corridor may meet the room off centre: join its lane to the hub
          const joint = doors.some((l) => (l.dir === 0 ? Math.abs(z - c.z) < 2 && x > Math.min(c.x, l.x0) && x < Math.max(c.x, l.x1) : Math.abs(x - c.x) < 2 && z > Math.min(c.z, l.z0) && z < Math.max(c.z, l.z1)))
          if (!hub && !bridge && !joint) this.grid[this.at(x, z)] = PIT
        }
    }
    const b = this.boss,
      out = b.d / 2 - 4.6
    this.altar = { x: b.x + (b.dir === 1 ? out : b.dir === 2 ? -out : 0), z: b.z - (b.dir === 0 ? out : 0) }
    return true
  }

  /** A room's own frame: `across` to the right of the way in, `along` deeper. */
  private rel(r: Room, across: number, along: number): Point {
    return r.dir === 0 ? { x: r.x + across, z: r.z - along } : r.dir === 1 ? { x: r.x + along, z: r.z + across } : { x: r.x - along, z: r.z - across }
  }
  /** Where the campaign's underground beats stand. Laid down before the furniture, which keeps off them. */
  private script() {
    const path = this.rooms.filter((r) => r.path >= 0).sort((a, b) => a.path - b.path),
      boss = this.boss,
      rite = this.riteRoom
    if (this.site === 5) {
      const [, hall, gallery, arena] = path,
        crossing = path.find((r) => r.kind === 'crossing')!,
        font = path.find((r) => r.kind === 'font')!
      const lane = (next: boolean): Point => {
        const l = this.links.find((v) => (next ? v.a === crossing.id && this.rooms[v.b].path >= 0 : v.b === crossing.id))!,
          s = (l.a === crossing.id) === (l.dir === 1) ? 1 : -1
        return l.dir === 0 ? { x: (l.x0 + l.x1) / 2, z: crossing.z + (l.a === crossing.id ? -8 : 8) } : { x: crossing.x + s * 8, z: (l.z0 + l.z1) / 2 }
      }
      const long = gallery.dir === 0 ? gallery.d : gallery.w
      this.beats['3-2:2'] = [this.rel(hall, -2, 0), this.rel(gallery, -2, long / 2 - 2.5), this.rel(arena, 3, 0)]
      this.beats['3-2:3'] = [lane(false), { x: crossing.x, z: crossing.z }, lane(true)]
      this.beats['3-2:4'] = [this.rel(rite, -5.5, 0), this.rel(rite, 0, 2.5), this.rel(rite, 5.5, 0)]
      this.beats['3-2:5'] = [this.rel(font, -2.8, 0)]
      this.beats['3-3:0'] = [this.rel(boss, -7, -6), this.rel(boss, -7, 6), this.rel(boss, 7, 6), this.rel(boss, 7, -6)]
      this.beats['3-3:1'] = [this.rel(boss, 0, 2)]
      this.beats['3-3:2'] = [this.exit]
    }
    if (this.site === 7) {
      const wings = path.filter((r) => r.kind === 'cells')
      this.beats['4-4:1'] = Array.from({ length: 12 }, (_, i) => this.rel(wings[Math.floor(i / 6)], i % 2 ? 7 : -7, ((Math.floor(i / 2) % 3) - 1) * 5.5))
      this.beats['4-4:2'] = [{ x: boss.x, z: boss.z }]
      const dx = boss.x - this.altar.x,
        dz = boss.z - this.altar.z,
        d = Math.hypot(dx, dz)
      this.beats['4-4:3'] = [{ x: this.altar.x + (dx / d) * 2.2, z: this.altar.z + (dz / d) * 2.2 }]
      this.beats['4-4:4'] = [this.exit]
    }
  }

  // ---------------------------------------------------------------- furnishing
  private furnish(rng: () => number) {
    const site = this.site,
      invaded = site === INVADED
    const used: Solid[] = []
    const y = (p: Point) => this.floor(p)
    const pick = <T>(list: T[]) => list[Math.floor(rng() * list.length)]
    const clear = (p: Point, r: number) => {
      for (let a = 0; a < 8; a++) if (!this.open(p.x + Math.cos((a * Math.PI) / 4) * r, p.z + Math.sin((a * Math.PI) / 4) * r)) return false
      return !used.some((s) => Math.hypot(s.x - p.x, s.z - p.z) < s.r + r)
    }
    const keep = (p: Point, r: number) => used.push({ x: p.x, z: p.z, r, h: 0 })
    // lanes into every room stay clear, and so do the story's spots
    for (const l of this.links) {
      const mx = (l.x0 + l.x1) / 2,
        mz = (l.z0 + l.z1) / 2
      for (const s of [-1, 1]) keep(l.dir === 0 ? { x: mx, z: s < 0 ? l.z0 - 1.5 : l.z1 + 1.5 } : { x: s < 0 ? l.x0 - 1.5 : l.x1 + 1.5, z: mz }, 2.4)
    }
    keep({ x: 0, z: 3 }, 3.2)
    keep(this.altar, 3)
    for (const list of Object.values(this.beats)) for (const p of list) keep(p, 1.2)
    const solid = (p: Point, r: number, h: number) => {
      this.solids.push({ x: p.x, z: p.z, r, h })
      keep(p, r)
    }
    const spot = (r: Room, edge: number, size: number): Point | null => {
      for (let t = 0; t < 30; t++) {
        const a = rng() * Math.PI * 2,
          p = r.round
            ? { x: r.x + Math.cos(a) * (r.w / 2) * edge, z: r.z + Math.sin(a) * (r.d / 2) * edge }
            : rng() < 0.5
              ? { x: r.x + (rng() < 0.5 ? -1 : 1) * (r.w / 2 - 1.3), z: r.z + (rng() - 0.5) * (r.d - 3) }
              : { x: r.x + (rng() - 0.5) * (r.w - 3), z: r.z + (rng() < 0.5 ? -1 : 1) * (r.d / 2 - 1.3) }
        if (clear(p, size)) return p
      }
      return null
    }

    const urn = (p: Point, model: string) => {
      const big = model.startsWith('inv-')
      this.urns.push({ id: this.urns.length, ...p, y: y(p), model, yaw: rng() * 6.28, s: model === 'inv-barrel' ? 1.1 : model === 'inv-crate' ? 0.9 : model === 'pot-clay' ? 0.48 + rng() * 0.2 : 0.65 + rng() * 0.3 })
      this.solids.push({ x: p.x, z: p.z, r: big ? 0.45 : 0.28, h: 1 })
      keep(p, 0.5)
    }
    const pots = invaded ? ['inv-barrel', 'inv-crate', 'pot-clay'] : ['pot-clay', 'pot-clay', 'pot-lidded']
    const cluster = (r: Room, n: number) => {
      for (let c = 0; c < n; c++) {
        const base = spot(r, 0.84, 1.1)
        if (!base) continue
        const count = 2 + Math.floor(rng() * 4),
          main = pick(pots)
        for (let i = 0; i < count; i++) {
          const a = rng() * 6.28,
            p = { x: base.x + Math.cos(a) * i * 0.42, z: base.z + Math.sin(a) * i * 0.42 }
          if (clear(p, 0.34)) urn(p, rng() < 0.6 ? main : pick(pots))
        }
      }
    }
    const rubble = (r: Room, n: number) => {
      for (let c = 0; c < n; c++) {
        const p = spot(r, 0.9, 0.8)
        if (!p) continue
        const model = pick(RUBBLE[site]),
          s = 0.8 + rng() * 0.8
        this.props.push({ ...p, y: y(p) - 0.06, model, yaw: rng() * 6.28, s, node: Math.floor(rng() * 6) })
        solid(p, 0.45 * s, 0.6)
      }
    }
    const statue = (p: Point, face: Point, model = IDOL[site], s = 2.2, r = 0.75, plinth = 0.8) => {
      if (!clear(p, r)) return
      this.props.push({ ...p, y: y(p) + plinth, model, yaw: Math.atan2(face.x - p.x, face.z - p.z), s })
      solid(p, r, plinth + s)
    }
    const offering = (p: Point) => {
      const q = this.nearest(p)
      const model = invaded ? pick(['loot-goblets', 'loot-candelabra']) : pick(['offering-gold-vase', 'offering-copper-urn', 'offering-conch'])
      this.props.push({ ...q, y: y(q), model, yaw: rng() * 6.28, s: model === 'offering-conch' ? 0.35 : model === 'loot-candelabra' ? 1.2 : 0.55 })
    }
    const candles = (p: Point) => {
      const q = this.nearest(p)
      this.torches.push({ ...q, y: y(q) + 0.42, kind: 'candles', nx: 0, nz: 1, lit: true })
    }
    const brazier = (p: Point) => {
      if (!clear(p, 0.7)) return
      this.torches.push({ ...p, y: y(p) + 0.95, kind: 'brazier', nx: 0, nz: 1, lit: true })
      solid(p, 0.62, 0.9)
    }
    const pillar = (p: Point, h: number, s: number, r: number, broken: boolean) => {
      if (!clear(p, r + 0.2)) return
      this.pillars.push({ ...p, y: h, s, broken })
      solid(p, r, broken ? 2.4 : 6)
    }
    const chest = (p: Point, tier: number, face: Point, cursed = false) => {
      const q = this.nearest(p)
      this.chests.push({ id: this.chests.length, ...q, y: y(q), yaw: Math.atan2(face.x - q.x, face.z - q.z), tier, cursed })
      solid(q, 0.72, 0.6)
    }
    const stele = (p: Point) => {
      const q = this.nearest(p)
      this.steles.push({ ...q, y: y(q), n: this.steles.length })
      solid(q, 0.5, 2)
    }
    const period = (kind: TrapKind) => (kind === 'spikes' && site === 0 ? 3.5 : kind === 'spikes' && site === 4 ? 2.9 : kind === 'pendulum' && site === 3 ? 2.8 : PERIOD[kind])
    const spikes = (p: Point, w: number, d: number, phase: number) => this.traps.push({ type: 'spikes', ...p, y: y(p), w, d, period: period('spikes'), phase })
    const pendulum = (p: Point, across: boolean, reach: number, phase: number) => this.traps.push({ type: 'pendulum', ...p, y: y(p), across, reach, period: period('pendulum'), phase })
    const vent = (type: 'flame' | 'jet', p: Point, to: Point, reach: number, phase: number) => {
      const yaw = Math.atan2(to.x - p.x, to.z - p.z)
      this.traps.push({ type, ...p, y: y(p) + 1.05, yaw, reach, period: period(type), phase })
      if (invaded && type === 'flame') this.props.push({ ...p, y: y(p) + 0.6, model: 'flame-lion', yaw, s: 0.9 })
    }

    // small stories instead of even scatter; `face` is where the group looks
    const IDOLS = invaded ? ['loot-saint-statue'] : ['idol-manta', 'idol-whale', 'idol-shark']
    const guardian = () => (rng() < 0.5 ? IDOL[site] : pick(IDOLS))
    const toward = (p: Point, face: Point, d: number, turn: number) => {
      const a = Math.atan2(face.x - p.x, face.z - p.z) + turn
      return { x: p.x + Math.sin(a) * d, z: p.z + Math.cos(a) * d }
    }
    const loose = (p: Point, model: string, s: number, r: number) => {
      if (!clear(p, r)) return
      this.props.push({ ...p, y: y(p) - 0.04, model, yaw: rng() * 6.28, s, node: Math.floor(rng() * 6) })
      solid(p, r, 1)
    }
    const story = (kind: number, p: Point, face: Point) => {
      if (kind === 0) {
        // an idol and what was left before it
        statue(p, face, guardian(), 2.4)
        for (const turn of [-0.7, 0, 0.7]) offering(toward(p, face, 1.35, turn))
        for (const turn of [-1.3, 1.3]) candles(toward(p, face, 1.3, turn))
      } else if (kind === 1) {
        // a looted camp: cargo pulled open, a candle left burning
        const goods = ['inv-crate', 'inv-barrel', 'inv-crate-long', 'pot-lidded', 'pot-clay']
        goods.forEach((model, i) => {
          const q = i ? toward(p, face, 0.95 + (i % 2) * 0.3, i * 1.45) : p
          if (clear(q, 0.45)) urn(q, model)
        })
        candles(toward(p, face, 1.5, 0.25))
      } else if (kind === 2) {
        // a collapsed bay: the stump of a pillar in its own rubble
        pillar(p, y(p), 0.9, 0.7, true)
        for (let i = 0; i < 4; i++) loose(toward(p, face, 1.25 + rng() * 0.7, i * 1.6 + rng()), pick(RUBBLE[site]), 0.45 + rng() * 0.9, 0.35)
      } else {
        // a sentinel raised high on its own column
        statue(p, face, guardian(), 1.7, 0.75, 2.3)
        for (const turn of [-0.9, 0.9]) candles(toward(p, face, 1.2, turn))
      }
    }

    // the two inscriptions first, so nothing takes their wall
    const entry = this.rooms[0],
      before = this.rooms.find((r) => r.path === this.riteRoom.path - 1)!
    stele({ x: entry.x - 4.7, z: entry.z + 4.8 })
    stele(spot(before, 0.8, 0.9) ?? this.rel(before, 3, 0))

    for (const r of this.rooms) {
      const c = { x: r.x, z: r.z },
        door = r.from >= 0 ? this.rooms[r.from] : c,
        along = r.dir === 0 ? r.d : r.w, // length and breadth as seen from the way in
        wide = r.dir === 0 ? r.w : r.d
      const at = (across: number, deep: number) => this.rel(r, across, deep)
      switch (r.kind) {
        case 'entry': {
          // which two stories greet her differs by temple and by seed, and so does the side
          const scene = (site * 3 + this.seed) % 4,
            flip = (this.seed + site) % 2 ? -1 : 1
          story([0, 3, 0, 3][scene], { x: r.x - flip * 4.4, z: r.z - 5 }, { x: 0, z: 3 })
          story([1, 3, 2, 1][scene], { x: r.x + flip * 4.4, z: r.z - 5 }, { x: 0, z: 3 })
          for (const s of [-1, 1]) for (const deep of [1.4, -2.4]) brazier({ x: r.x + s * 4.6, z: r.z + deep }) // an avenue of fire to the door
          candles({ x: r.x - flip * 3.4, z: r.z + 5.6 })
          break
        }
        case 'hall':
          // Root Sanctuary and Salt Archive: beds heave up between the pillar rows
          // both beds past the middle: the pack wakes at the centre and fights toward the way in
          if (site === 2 || site === 4) for (const s of [-1, 1]) spikes(at(s * 1.7, along * (s < 0 ? 0.24 : 0.36)), 3, 3, s > 0 ? 0.5 : 0)
          for (const sx of [-1, 1]) for (const sz of [-1.5, -0.5, 0.5, 1.5]) pillar({ x: r.x + sx * r.w * 0.26, z: r.z + (sz * r.d) / 4.6 }, r.h, 1, 0.72, rng() < 0.24)
          rubble(r, 1)
          cluster(r, 2)
          for (const s of [-1, 1]) story((site + this.seed + r.id + (s > 0 ? 2 : 0)) % 4, { x: r.x + s * (r.w / 2 - 2.2), z: r.z }, c)
          break
        case 'gauntlet': {
          const mix = MIX[site],
            rolls = mix.includes('boulder'),
            kinds = mix.filter((k) => k !== 'boulder'),
            start = Math.floor(rng() * 2)
          // five kinds in one temple need a fifth bay
          const bays = kinds.length > 3 ? [-7.5, -3.75, 0, 3.75, 7.5] : [-7, -2.4, 2.4, 7]
          bays.forEach((deep, i) => {
            const kind = kinds[i % kinds.length],
              // beside a rolling stone everything sits on one side, so the other stays the way past
              side = ((rolls ? 0 : i) + start) % 2 ? 1 : -1,
              phase = (i * 0.23) % 1
            // every bed and jet covers one side only: the other side is the way past
            if (kind === 'spikes') {
              const p = at(side * (rolls ? 3 : 1.5), deep),
                w = rolls ? 3 : 6
              spikes(p, r.dir === 0 ? w : 2, r.dir === 0 ? 2 : w, phase)
            } else if (kind === 'pendulum') {
              pendulum(at(0, deep), r.dir === 0, 3.7, phase)
              if (site === 3) pendulum(at(0, deep + 1.8), r.dir === 0, 3.7, (phase + 0.5) % 1)
            } else if (kind === 'flame' || kind === 'jet') vent(kind, at(side * 4.3, deep), at(0, deep), 6, phase)
          })
          if (rolls) {
            const a = at(0, along / 2 - 1.8),
              b = at(0, -along / 2 + 1.8)
            this.traps.push({ type: 'boulder', ...a, y: y(a), x2: b.x, z2: b.z, r: 1.1, period: 7, phase: 0 })
          }
          // the cache sits on the beds' side, clear of any door in that wall
          const nook = start ? 3.6 : -3.6
          chest(at(nook, [0, 4.75, -4.75, 9.8, -9.8].find((t) => clear(at(nook, t), 0.85)) ?? 0), 0, c)
          for (const s of [-1, 1]) candles(at(s * 3.8, along / 2 - 1.5))
          break
        }
        case 'arena':
          for (let i = 0; i < 6; i++) {
            const a = (i / 6) * Math.PI * 2 + 0.52,
              p = { x: r.x + Math.cos(a) * 8.6, z: r.z + Math.sin(a) * 8.6 }
            if (i % 2) brazier(p)
            else pillar(p, r.h, 1.1, 0.78, i === 2)
          }
          rubble(r, 3)
          cluster(r, 2)
          break
        case 'crossing':
          for (const [sx, sz] of [[-1, -1], [1, 1], [-1, 1], [1, -1]]) brazier({ x: r.x + sx * 3.3, z: r.z + sz * 3.3 })
          if (MIX[site].includes('pendulum'))
            for (const l of this.links.filter((v) => (v.a === r.id || v.b === r.id) && v.width === 6)) {
              const out = l.a === r.id,
                p = l.dir === 0 ? { x: (l.x0 + l.x1) / 2, z: r.z + (out ? -8 : 8) } : { x: r.x + (out === (l.dir === 1) ? 8 : -8), z: (l.z0 + l.z1) / 2 }
              // off the story's stepping points
              const q = site === 5 ? (l.dir === 0 ? { x: p.x, z: p.z + Math.sign(r.z - p.z) * 2.6 } : { x: p.x + Math.sign(r.x - p.x) * 2.6, z: p.z }) : p
              pendulum(q, l.dir === 0, 3.2, out ? 0.5 : 0)
            }
          break
        case 'sigil':
        case 'rite':
        case 'sluice':
          // the middle belongs to the rite: everything stands outside it
          for (let i = 0; i < 4; i++) {
            const a = (i / 4) * Math.PI * 2 + 0.785,
              k = r.round ? r.w / 2 - 1.8 : Math.hypot(r.w, r.d) / 2 - 2.6,
              p = { x: r.x + Math.cos(a) * k, z: r.z + Math.sin(a) * k }
            if (i < 2 === (r.kind === 'sluice')) statue(p, c, IDOL[site], 2.2)
            else brazier(p)
          }
          if (r.kind === 'sluice') cluster(r, 2)
          rubble(r, 2)
          break
        case 'flood':
          for (let i = 0; i < 4; i++) {
            const sx = i % 2 ? 1 : -1,
              sz = i < 2 ? 1 : -1
            pillar({ x: r.x + sx * 4.6, z: r.z + sz * 4.6 }, r.h - 0.45, 0.9, 0.65, rng() < 0.5)
          }
          if (MIX[site].includes('jet')) for (const s of [-1, 1]) vent('jet', at(s * (wide / 2 - 0.7), s * 2.2), at(0, s * 2.2), 6, s > 0 ? 0.5 : 0)
          rubble(r, 5)
          cluster(r, 2)
          break
        case 'cells':
          // six cages stand two by three (the story's points); the invaders' racks and cargo between
          for (const s of [-1, 1]) {
            brazier(at(s * 3.5, along / 2 - 2.5))
            const p = at(s * (wide / 2 - 1.2), 2.75)
            if (clear(p, 0.6)) {
              this.props.push({ ...p, y: y(p), model: s > 0 ? 'rack-estoc' : 'rack-shield', yaw: Math.atan2(c.x - p.x, c.z - p.z), s: 1.6 })
              solid(p, 0.6, 1.6)
            }
          }
          cluster(r, 4)
          break
        case 'vault': {
          chest(c, 1, door, r === this.curseRoom)
          for (const s of [-1, 1]) {
            candles({ x: r.x + s * 1.9, z: r.z - 1.2 })
            statue({ x: r.x + s * 3.4, z: r.z - 3.4 }, c, invaded ? 'loot-candelabra' : IDOL[site], 1.3, 0.5, 0.9)
            offering({ x: r.x + s * 1.4, z: r.z + 1 })
          }
          cluster(r, 3)
          break
        }
        case 'secret':
          chest(c, 2, door)
          stele({ x: r.x + 2.6, z: r.z - 2.6 })
          for (const s of [-1, 1]) candles({ x: r.x + s * 1.7, z: r.z + 1.4 })
          offering({ x: r.x - 2, z: r.z - 1.5 })
          break
        case 'shrine':
          statue(c, door, IDOL[site], 2.4, 0.8)
          for (let i = 0; i < 4; i++) {
            candles({ x: r.x + Math.cos(i * 1.57 + 0.6) * 1.9, z: r.z + Math.sin(i * 1.57 + 0.6) * 1.9 })
            if (i < 2) offering({ x: r.x + Math.cos(i * 1.57 + 1.4) * 1.5, z: r.z + Math.sin(i * 1.57 + 1.4) * 1.5 })
          }
          cluster(r, 1)
          break
        case 'font':
          this.font = { ...c, y: r.h }
          solid(c, 1.15, 1)
          for (let i = 0; i < 3; i++) candles({ x: r.x + Math.cos(i * 2.1) * 2.4, z: r.z + Math.sin(i * 2.1) * 2.4 })
          break
        case 'boss': {
          // the temple's own set stands outside the fighting ring: a great piece behind the altar, eight round the edge
          const ring = (deg: number, radius: number) => this.rel(r, Math.sin((deg * Math.PI) / 180) * radius, Math.cos((deg * Math.PI) / 180) * radius)
          const station = (deg: number, radius: number, size: number) => {
            const p = ring(deg, radius)
            this.stations.push({ ...p, y: y(p), yaw: Math.atan2(r.x - p.x, r.z - p.z), main: deg === 0 })
            solid(p, size, 6)
          }
          for (const deg of [38, 70, 104, 138]) for (const s of [-1, 1]) station(s * deg, 14.3, 1.15)
          for (const s of [-1, 1]) for (const deg of [54, 121]) brazier(ring(s * deg, 13))
          // the middle stays bare for the fight; low candles light it
          for (let i = 0; i < 4; i++) candles({ x: r.x + Math.cos(i * 1.57) * 6, z: r.z + Math.sin(i * 1.57) * 6 })
          const behind = (d: number, across: number) => this.rel(r, across, r.d / 2 - 4.6 + d)
          const great = invaded ? 'loot-saint-statue' : site === 3 || site === 0 ? 'idol-whale' : IDOL[site]
          // placed outright: the altar's own clearance used to refuse him, and the warden stood before a bare wall
          const throne = behind(2.4, 0),
            facing = Math.atan2(r.x - throne.x, r.z - throne.z),
            broadside = great === 'idol-whale' || great === 'idol-shark' // the long beasts stand side on
          this.props.push({ ...throne, y: y(throne) + 2.2, model: great, yaw: facing + (broadside ? Math.PI / 2 : 0), s: invaded ? 5 : broadside ? 3.5 : 4.2 })
          solid(throne, 1.7, 6)
          for (const s of [-1, 1]) solid(behind(2.6, s * 2.4), 1, 1)
          this.stations.push({ ...behind(2.4, 0), y: r.h, yaw: Math.atan2(r.x - behind(2.4, 0).x, r.z - behind(2.4, 0).z), main: true })
          for (const s of [-1, 1]) brazier(behind(1.6, s * 3.4))
          for (const s of [-1, 1]) {
            candles(behind(0.2, s * 2.6))
            offering(behind(1.2, s * 2))
          }
          chest(behind(0.2, 4.4), 3, c)
          break
        }
      }
    }
    // the hidden tablet, when the secret room found no place
    if (this.steles.length < 3) {
      const font = this.rooms.find((r) => r.kind === 'font')!
      stele(this.rel(font, 3, 0))
    }
  }

  private bar() {
    for (const l of this.links) {
      const kind: Gate['kind'] | null = this.rooms[l.b].kind === 'secret' ? 'cracked' : l.b === this.boss.id ? 'sealed' : l.a === this.sealRoom.id || l.b === this.sealRoom.id ? 'ambush' : null
      if (!kind) continue
      const across = l.dir === 0,
        mid = across ? Math.round((l.z0 + l.z1) / 2) : Math.round((l.x0 + l.x1) / 2)
      const cells = Array.from({ length: l.width }, (_, i) => (across ? this.at(l.x0 + i + 0.5, mid + 0.5) : this.at(mid + 0.5, l.z0 + i + 0.5)))
      const g: Gate = {
        id: this.gates.length,
        x: across ? (l.x0 + l.x1) / 2 : mid + 0.5,
        z: across ? mid + 0.5 : (l.z0 + l.z1) / 2,
        across,
        width: l.width,
        h: this.high[cells[cells.length >> 1]],
        kind,
        room: kind === 'cracked' ? l.b : kind === 'sealed' ? this.boss.id : this.sealRoom.id,
        cells,
        open: true,
      }
      this.set(g, this.story || kind === 'ambush')
      this.gates.push(g)
    }
  }

  /** Is there a flame nearer than the square root of `far`? The one that lit the last spot is asked first */
  private lit(x: number, z: number, far: number) {
    const list = this.torches, last = this.flame
    if (last < list.length && (list[last].x - x) ** 2 + (list[last].z - z) ** 2 < far) return true
    for (let i = 0; i < list.length; i++) if ((list[i].x - x) ** 2 + (list[i].z - z) ** 2 < far) { this.flame = i; return true }
    return false
  }
  private flame = 0
  /** Sconces along the walls, then low candles wherever the floor is still far from any flame. */
  private light() {
    for (let k = 1; k < D - 1; k++)
      for (let i = 1; i < W - 1; i++) {
        const n = k * W + i
        if (this.grid[n] !== FLOOR) continue
        for (let q = 0; q < 4; q++) {
          const way = q % 2 ? -1 : 1, dx = q < 2 ? way : 0, dz = q < 2 ? 0 : way
          if (this.grid[n + dz * W + dx] !== SOLID) continue
          const x = OX + i + 0.5 + dx * 0.42,
            z = OZ + k + 0.5 + dz * 0.42
          if (!this.lit(x, z, 72)) this.torches.push({ x, z, y: this.high[n] + 2.35, kind: 'wall', nx: -dx, nz: -dz, lit: true })
        }
      }
    for (let k = 1; k < D - 1; k++)
      for (let i = 1; i < W - 1; i++) {
        if (!this.walk[k * W + i]) continue
        const x = OX + i + 0.5,
          z = OZ + k + 0.5
        if (!this.lit(x, z, 81 + 1e-9)) this.torches.push({ x, z, y: this.high[k * W + i] + 0.42, kind: 'candles', nx: 0, nz: 1, lit: true })
      }
  }
}
