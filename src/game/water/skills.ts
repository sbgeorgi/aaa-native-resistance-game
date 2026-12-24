// Seamanship: five crafts of the sea that grow by being used. Every level is a small gain, every fifth or so a perk that changes how
// the craft is played. Three-free and sim-free, so the HUD, the journal and the checks can read it alone.
import { clamp } from '../world'

export const CRAFTS = ['helm', 'angling', 'swim', 'dive', 'gunnery'] as const
export type Craft = (typeof CRAFTS)[number]
export const CRAFT_CAP = 25
export type Perk = { id: string; level: number; name: string; text: string }
export type CraftInfo = { name: string; by: string; per: string; color: string; perks: Perk[] }

export const CRAFT_INFO: Record<Craft, CraftInfo> = {
  helm: {
    name: 'Helm', by: 'Sail anywhere, win regattas', per: '+1% speed and +1.2% helm response a level', color: '#7fd6e6',
    perks: [
      { id: 'clean_start', level: 3, name: 'Clean start', text: 'The start window is twice as wide and the jump off the line lasts longer.' },
      { id: 'draft', level: 6, name: 'In her wash', text: 'Sitting in a rival’s wake pulls you along half again as hard.' },
      { id: 'surf', level: 10, name: 'Wave rider', text: 'A following swell drives the hull 45% harder down its face.' },
      { id: 'carve', level: 15, name: 'Carving turns', text: 'Turning no longer bleeds speed.' },
      { id: 'groove', level: 20, name: 'One breath, one blade', text: 'Rhythm never drops below a third while you keep paddling.' },
    ],
  },
  angling: {
    name: 'Angling', by: 'Land fish; big and rare ones teach most', per: '+0.9 kg of line and +1.2% reel speed a level', color: '#f2c879',
    perks: [
      { id: 'soft_hands', level: 3, name: 'Soft hands', text: 'The strike window lasts 45% longer.' },
      { id: 'long_cast', level: 6, name: 'Long cast', text: 'Casts reach a third farther.' },
      { id: 'bow', level: 10, name: 'Bow to the king', text: 'A leaping fish can no longer throw the hook on a tight line.' },
      { id: 'side_strain', level: 15, name: 'Side strain', text: 'Leaning against a run tires the fish twice as fast.' },
      { id: 'old_waters', level: 20, name: 'Old waters', text: 'Rare fish bite half again as often, and legends show themselves sooner.' },
    ],
  },
  swim: {
    name: 'Swimming', by: 'Swim, and win the channel swims', per: '+1.2% speed and 1.5% less effort a level', color: '#8fe3c2',
    perks: [
      { id: 'long_stroke', level: 3, name: 'Long stroke', text: 'The stroke window is 40% wider, on the surface and under it.' },
      { id: 'second_wind', level: 6, name: 'Second wind', text: 'Stamina returns while you swim easy.' },
      { id: 'body_surf', level: 10, name: 'Body surfing', text: 'Waves are easier to catch and hold, and carry you farther. Even a swell you miss pushes you along.' },
      { id: 'porpoise', level: 15, name: 'Porpoising', text: 'Diving under or breaking the surface at speed keeps your rhythm and throws you forward.' },
      { id: 'seal', level: 20, name: 'Skin of the seal', text: 'Swimming in rhythm costs no stamina at all.' },
    ],
  },
  dive: {
    name: 'Freediving', by: 'Go deep, open what lies there, win descents', per: '+1.4 s of breath a level', color: '#6db4ff',
    perks: [
      { id: 'breathe_up', level: 3, name: 'Breathe-up', text: 'Resting at the surface before a dive stores twice the extra air.' },
      { id: 'equalise', level: 6, name: 'Equalise', text: 'Depth no longer squeezes: no extra air below ten metres, and your ears clear sooner.' },
      { id: 'reflex', level: 10, name: 'Dive reflex', text: 'Your heart slows with depth: a quarter less air spent below six metres.' },
      { id: 'monofin', level: 15, name: 'Dolphin kick', text: 'Rhythm under water drives you half again as hard.' },
      { id: 'blood_shift', level: 20, name: 'Blood shift', text: 'Once a dive, an empty chest finds eight more seconds.' },
    ],
  },
  gunnery: {
    name: 'Gunnery', by: 'Land shot, sink and board corsairs', per: '1.2% faster reload and tighter grouping a level', color: '#f08a5d',
    perks: [
      { id: 'chain', level: 2, name: 'Chain shot', text: 'New shot: tears sails and leaves a ship slow and hard to turn.' },
      { id: 'grape', level: 5, name: 'Grapeshot', text: 'New shot: at close range it clears the deck, so a crew stops firing and can be boarded.' },
      { id: 'uproll', level: 9, name: 'Fire on the up-roll', text: 'Shot fired as your deck rises hits 25% harder.' },
      { id: 'hotshot', level: 14, name: 'Red-hot shot', text: 'Round shot can set a hull burning.' },
      { id: 'double', level: 20, name: 'Double-shotted', text: 'The first broadside of a fight throws twice the iron.' },
    ],
  },
}
const PERKS = new Map(CRAFTS.flatMap((c) => CRAFT_INFO[c].perks.map((p) => [p.id, { craft: c, ...p }] as const)))
export const perkById = (id: string) => PERKS.get(id)

export type TrialMark = { best: number; medal: number; runs: number; /** 1..3: the faster heat this course has been won up to */ heat?: number }
/** What a journey remembers of the water. fish: how many and the heaviest, in grams. asks: fisher's asks done, by island. rank: corsairs beaten */
export type SeaSave = {
  xp: Record<Craft, number>
  trials: Record<string, TrialMark>
  fish: Record<string, { n: number; best: number }>
  legends: string[]
  rank: number
  asks: Record<string, number>
  master: number[]
  /** Side quests taken from the boards: how many so far, -1 once paid (0.30) */
  jobs?: Record<string, number>
  /** Medal and best depth on the deep line, by site (0.30) */
  lines?: Record<string, TrialMark>
  /** Aboard a ship the harbour lent */
  lent?: boolean
}
export const freshSea = (): SeaSave => ({
  xp: { helm: 0, angling: 0, swim: 0, dive: 0, gunnery: 0 }, trials: {}, fish: {}, legends: [], rank: 0, asks: {}, master: [],
})

/** XP to stand at a level, from nothing */
export const craftXpAt = (level: number) => 55 * (level - 1) + 11 * (level - 1) * (level - 2)
export function levelOf(xp: number) {
  let l = 1
  while (l < CRAFT_CAP && xp >= craftXpAt(l + 1)) l++
  return l
}
/** 0..1 on the way to the next level, 1 at the cap */
export function craftShare(xp: number) {
  const l = levelOf(xp)
  return l >= CRAFT_CAP ? 1 : clamp((xp - craftXpAt(l)) / (craftXpAt(l + 1) - craftXpAt(l)))
}

const num = (n: unknown, max: number) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= max
const id = (k: unknown) => typeof k === 'string' && k.length > 0 && k.length < 32
const dict = (o: unknown, max: number, ok: (v: unknown) => boolean) =>
  !!o && typeof o === 'object' && !Array.isArray(o) && Object.keys(o).length <= max && Object.entries(o).every(([k, v]) => id(k) && ok(v))
const mark = (t: unknown) => { const m = t as TrialMark; return !!m && num(m.best, 1e5) && num(m.medal, 3) && num(m.runs, 1e6) }
export function validSea(v: unknown): v is SeaSave | undefined {
  if (v === undefined) return true
  if (!v || typeof v !== 'object') return false
  const s = v as SeaSave
  return dict(s.xp, 8, (n) => num(n, 1e7)) && CRAFTS.every((c) => num(s.xp[c], 1e7)) &&
    dict(s.trials, 128, mark) &&
    dict(s.fish, 64, (t) => { const f = t as { n: number; best: number }; return !!f && num(f.n, 1e6) && num(f.best, 1e7) }) &&
    Array.isArray(s.legends) && s.legends.length <= 32 && s.legends.every(id) && num(s.rank, 999) &&
    dict(s.asks, 32, (n) => num(n, 1e6)) && Array.isArray(s.master) && s.master.length <= 8 && s.master.every((n) => num(n, 7)) &&
    (s.jobs === undefined || dict(s.jobs, 64, (n) => n === -1 || num(n, 999))) && (s.lines === undefined || dict(s.lines, 16, mark)) &&
    (s.lent === undefined || typeof s.lent === 'boolean')
}
/** Keeps every part of a damaged record that still reads, so one bad number does not cost the medals */
export function mendSea(v: unknown): SeaSave | undefined {
  // an odd heat is dropped by itself: validSea would cost the whole course its medal over it
  for (const t of Object.values((v as SeaSave | undefined)?.trials ?? {})) if (t?.heat !== undefined && ![1, 2, 3].includes(t.heat)) delete t.heat
  if (validSea(v)) return v
  if (!v || typeof v !== 'object') return undefined
  const out = freshSea() as unknown as Record<string, unknown>, from = v as Record<string, unknown>
  const take = (box: Record<string, unknown>, k: string, x: unknown) => {
    const had = Object.hasOwn(box, k), was = box[k]
    box[k] = x
    if (validSea(out)) return
    if (had) box[k] = was
    else delete box[k]
  }
  for (const k of ['xp', 'trials', 'fish', 'legends', 'rank', 'asks', 'master', 'jobs', 'lines', 'lent']) {
    const part = from[k]
    if (part === undefined) continue
    take(out, k, part)
    // a list where a table belongs (or the reverse) holds nothing to read
    if (out[k] === part || !part || typeof part !== 'object' || (k in out && Array.isArray(part) !== Array.isArray(out[k])) || (!(k in out) && Array.isArray(part))) continue
    if (Array.isArray(part)) for (const e of part) take(out, k, [...(out[k] as unknown[]), e])
    else {
      out[k] ??= {}
      for (const [n, x] of Object.entries(part)) take(out[k] as Record<string, unknown>, n, x)
    }
  }
  return out as unknown as SeaSave
}

/** The rhythm shared by paddle, arm stroke and dolphin kick. `phase` runs 0..1 a stroke and the catch, when the blade bites, is at 0.
 *  A tap on the catch adds to `rhythm`; a mistimed one is a caught crab. */
export class Stroke {
  phase = 0
  rhythm = 0
  /** Quality of the last tap (-1 a crab, 0..1), and seconds since */
  last = 0
  since = 9
  /** What is left of the last stroke's drive, 0..1 */
  drive = 0
  period = 0.95
  private tapped = false
  reset() {
    this.phase = this.rhythm = this.drive = this.last = 0
    this.since = 9
  }
  /** Distance from the catch in strokes, -0.5 (early) to 0.5 (late) */
  get off() {
    return this.phase > 0.5 ? this.phase - 1 : this.phase
  }
  tap(window: number) {
    this.since = 0
    const off = Math.abs(this.off)
    if (this.tapped || off > window) {
      this.last = -1
      this.rhythm = Math.max(0, this.rhythm - 0.2)
      this.drive *= 0.4
      return -1
    }
    this.tapped = true
    this.last = 1 - 0.55 * (off / window) ** 2
    this.rhythm = clamp(this.rhythm + 0.15 * this.last)
    this.drive = this.last
    return this.last
  }
  update(dt: number, period: number, floor = 0) {
    this.period = period
    this.since += dt
    const was = this.off
    this.phase = (this.phase + dt / period) % 1
    if (was < 0.35 && this.off >= 0.35 - 1e-6) this.phaseOut()
    if (was > 0 && this.off < 0) this.phaseOut()
    this.drive = Math.max(0, this.drive - dt / period * 1.25)
    this.rhythm = Math.max(floor, this.rhythm - dt * 0.035)
  }
  private phaseOut() {
    if (!this.tapped) this.rhythm = Math.max(0, this.rhythm - 0.012)
    this.tapped = false
  }
}
