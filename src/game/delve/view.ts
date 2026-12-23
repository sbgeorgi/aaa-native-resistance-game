import type { Point } from '../world'
import type { Dungeon } from '../dungeon'

// What the renderer and the UI may read of a temple run. The Director (director.ts) is the only writer.

/** One temple floor in play. Saved as `journey.delve.run`; bounds in rules.ts validDelve */
export type Run = {
  site: number // temple 0..7
  depth: number // 1..9
  seed: number // rebuilds the same floor on reload
  omens: string[] // <= 5 ids of OMENS
  boons: string[] // <= 12 ids of BOONS, repeats stack
  offer?: string[] // the open boon choice, stored so a reload cannot reroll
  done: string[] // <= 40 finished things of this floor: 'r3' room, 'g2' gate, 'c1' chest, 'rite', 'warden', 't1' tablet, 'f' font, 'u7' paid pot, 'boon0' card dealt
  seals: number // 0..2
  gold: number // the unpaid hoard
  shares: number
  slain: number
  secs: number
  paid?: number // guanín the floors have paid as they went; shown on the tally, never paid twice
}
export type DelveSave = { best: number[]; lore: number[]; runs: number; run?: Run }

export type RiteKind = 'mirrors' | 'sluice' | 'loom' | 'echo' | 'stars' | 'arcs' | 'hearths' | 'link'
export type RitePart = Point & {
  id: number
  kind: 'source' | 'mirror' | 'target' | 'wheel' | 'lever' | 'stone' | 'plate' | 'circle' | 'brazier' | 'anchor'
  y: number
  yaw: number
  on: boolean // solved, lit, pulled, turned
  glow: number // 0..1 for the picture: singing stone, plate under foot, circle being held, brazier about to gutter
  mark?: number // what is carved on it: a note, a star order, a pair
}
export type RiteView = {
  kind: RiteKind
  room: number
  parts: RitePart[]
  solved: boolean
  progress: number // of `goal`
  goal: number
  prompt: string // one line for the objective: 'Turn the mirrors to the altar'
  hint: string // shown once both inscriptions are read
  beam: Point[] // mirrors: the path of the light, empty otherwise
  water: number // sluice: 0..1 of the room's flood depth
}
export type TrapKind = 'spikes' | 'flame' | 'pendulum' | 'boulder' | 'jet'
/** tell: 0..1 warning before it bites, live: it bites now, k: 0..1 through its cycle, x/z: where the moving part is */
export type TrapState = Point & { tell: number; live: boolean; k: number }
export type Keg = Point & { id: number; y: number; fuse: number; gone: boolean }
export type RoomState = 'unseen' | 'seen' | 'live' | 'clear'
export type Tally = { site: number; depth: number; secs: number; slain: number; gold: number; caches: number; fell: boolean }

export interface DelveView {
  readonly dungeon: Dungeon
  readonly run: Run | null // null on a story visit or in an old save: every gate stands open
  readonly story: boolean
  readonly rooms: RoomState[] // by room id
  readonly gates: number[] // by gate id, 0 shut .. 1 open, eased by the Director
  readonly rite: RiteView | null
  readonly kegs: Keg[]
  readonly chests: number[] // by chest id, 0 shut .. 1 open
  readonly tablets: boolean[] // by stele index, read
  readonly warden: { name: string; title: string; phase: number; alive: boolean } | null
  readonly objective: { text: string; at: Point | null } // the HUD line and the waypoint
  readonly summary: Tally | null // set when a run ends, read by the tally panel
  trap(n: number, t: number): TrapState // dungeon.plan.traps[n] at sim.time t
}
