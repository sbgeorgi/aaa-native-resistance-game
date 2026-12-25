// 0.26 Things to smash, open and find (Simulation.props): urns and crates, chests, hidden stashes, springs, keepsakes. No three.js here
import { SPECIES, SQUADS } from './bestiary'
import { items } from './catalog'
import { landmarks } from './flora-trails'
import type { Kind } from './items'
import { add, flag, has, restore } from './journey'
import type { Pin, PinKind } from './living'
import { campaign } from './missions'
import { markers, populateMap } from './places'
import { killXp } from './progression'
import type { Barrier, Coffer, Prompt, Simulation } from './simulation'
import { changes, part, reach as radius } from './solids'
import { sound } from './sound'
import { wildSites } from './wilds'
import { clamp, dist, ground, islands, mouth, nearSite, outpost, place, rand, road, smooth, step, tau, temple, village, type Point, type Site } from './world'

export type PropKind =
  | 'urn' | 'crate' | 'barrel' | 'basket' | 'bones' | 'trap' // break with any swing, dodge or sprint
  | 'chest' | 'carved' | 'sungold' // driftwood, carved, sun-gold
  | 'locked' | 'cursed' | 'stash' | 'hoard' | 'spring' | 'keepsake'
/** y: metres above ground(p). open: 0 closed .. 1 open or broken, eased by update(). hint: 0..1 how much of a hidden thing shows */
export type Prop = Point & { id: string; site: number; kind: PropKind; yaw: number; size: number; y: number; open: number; hint: number; state: 'ready' | 'spent' }

export const BREAKABLES: readonly PropKind[] = ['urn', 'crate', 'barrel', 'basket', 'bones', 'trap']
const breakable = (o: Prop) => BREAKABLES.includes(o.kind)
// What stands in the way: half width, half depth, corner and height of the drawn model (public/props) at size 1
type Box = readonly [number, number, number, number]
const CARVED: Box = [0.54, 0.31, 0, 0.59]
// One box a prop and island list, however many read the list (the test host's slots share it): each moves it only when its own view changes
const BOXES = new WeakMap<Barrier[], Map<string, Barrier>>()
const BOX: Partial<Record<PropKind, Box>> = {
  urn: [0, 0, 0.19, 0.47], crate: [0.23, 0.23, 0, 0.52], barrel: [0, 0, 0.22, 0.54], basket: [0, 0, 0.21, 0.34], bones: [0.37, 0.17, 0, 0.14], trap: [0.32, 0.2, 0, 0.4],
  chest: [0.49, 0.33, 0, 0.44], carved: CARVED, locked: CARVED, cursed: CARVED, sungold: [0.69, 0.37, 0, 0.77],
  hoard: [0.42, 0.28, 0, 0.27], // the dug-up chest, drawn at one size and sunk a little
}
// Seconds until it is back
const BREAK_BACK = 360, CHEST_BACK = 720, SPRING_BACK = 240
const KEPT = 300 // emptied chests the journey remembers; a damaged record counts as none
const RANGE = 90, REACH = 2.6
const FOOD = ['guava', 'bread', 'reef_fish', 'leaf'], STUFF = ['wood', 'cord', 'shell', 'yuca', 'conch']
const CHARMS = Object.keys(items).filter((id) => items[id].kind === 'Charm')
// Everyday things people kept: never anything sacred
export const KEEPSAKES = ['Painted water jar', 'Toy canoe', 'Shell comb', 'Carved spoon', 'Net float', 'Bone needle case', 'Woven fan', 'Clay whistle', 'Ship’s button', 'Brass thimble', 'Spinning top', 'Pilot’s knotted cord']
const KEEP_SITES = [0, 1, 2, 3, 4, 5, 6, 7, 9, 13, 16, 24] // one keepsake each
const keepFlag = (o: Prop) =>
  o.kind === 'keepsake' ? `legend_${100 + KEEP_SITES.indexOf(o.site)}` : o.kind === 'hoard' ? `legend_${1000 + o.site * 10 + +o.id.slice(o.id.lastIndexOf('_') + 1)}` : ''

type Loot = { gold: number; rolls: Kind[]; charm: number; charms: number; food: number; key: number; xp: number; find?: number }
// gold before the level's scale, item rolls, chance of charms and how many, food, chance of a bone key, XP in boss kills
const LOOT: Partial<Record<PropKind, Loot>> = {
  chest: { gold: 12, rolls: ['foot'], charm: 0.5, charms: 1, food: 1, key: 0.15, xp: 0.2 },
  carved: { gold: 28, rolls: ['elite', 'foot'], charm: 0.55, charms: 2, food: 1, key: 0.2, xp: 0.4 },
  sungold: { gold: 90, rolls: ['boss', 'elite', 'elite'], charm: 1, charms: 3, food: 2, key: 0.3, xp: 1.25, find: 60 },
  locked: { gold: 55, rolls: ['elite', 'elite', 'foot'], charm: 0.8, charms: 2, food: 1, key: 0, xp: 0.6, find: 30 },
  cursed: { gold: 30, rolls: ['elite', 'foot'], charm: 0.5, charms: 1, food: 1, key: 0.2, xp: 0.5 },
  stash: { gold: 16, rolls: ['foot'], charm: 0.5, charms: 1, food: 1, key: 0.25, xp: 0.25 },
  hoard: { gold: 110, rolls: ['boss', 'elite', 'elite', 'foot'], charm: 1, charms: 2, food: 1, key: 0.3, xp: 1, find: 50 },
}
const NAME: Record<PropKind, string> = {
  urn: 'Urn', crate: 'Crate', barrel: 'Barrel', basket: 'Basket', bones: 'Bone pile', trap: 'Fishing trap',
  chest: 'Driftwood chest', carved: 'Carved chest', sungold: 'Sun-gold chest', locked: 'Locked chest', cursed: 'Cursed chest',
  stash: 'Hidden stash', hoard: 'Buried hoard', spring: 'Healing spring', keepsake: 'Keepsake',
}
const ASK: Partial<Record<PropKind, string>> = {
  chest: 'Open the chest', carved: 'Open the carved chest', sungold: 'Open the sun-gold chest', cursed: 'Open the cursed chest',
  stash: 'Search the glint', hoard: 'Dig under the stone X', spring: 'Drink from the spring', keepsake: 'Take the keepsake',
}
const PIN: Partial<Record<PropKind, PinKind>> = { chest: 'chest', carved: 'chest', sungold: 'chest', locked: 'chest', cursed: 'chest', hoard: 'hoard', spring: 'spring' }
const TIER: Partial<Record<PropKind, number>> = { chest: 1, carved: 2, sungold: 3, locked: 2, cursed: 2 }

// ---- Placement: a pure function of the island ----
// Walkable level ground off the path's centre, with no cliff round it
function fits(a: Site, p: Point) {
  const h = ground(p, a)
  if (h < 0.6 || h > a.peak * 0.84 || road(a, p.x - a.x, p.z - a.z) < 2.8) return false
  for (let k = 0; k < 4; k++)
    if (Math.abs(ground(step(p, (k / 4) * tau, 1.5), a) - h) > 0.7 || Math.abs(ground(step(p, (k / 4) * tau + 0.8, 5), a) - h) > 3.2) return false
  return true
}
type From = 'camp' | 'path' | 'shore' | 'ruin' | 'land' | 'home' | 'far'
const FLAVOUR: Record<From, PropKind[]> = {
  camp: ['crate', 'barrel', 'bones'], path: ['basket', 'crate', 'urn'], shore: ['trap', 'barrel', 'crate'],
  ruin: ['urn', 'bones'], land: ['urn', 'basket', 'bones', 'crate'], home: ['basket', 'crate', 'urn'], far: ['urn', 'bones'],
}
// count and where each kind is looked for, in turn
type Plan = [kind: PropKind, n: number, from: From[]]
const MAIN: Plan[] = [
  ['chest', 1, ['home']], ['sungold', 3, ['far']], ['hoard', 3, ['far', 'shore']], ['spring', 3, ['land']], ['keepsake', 1, ['far']],
  ['cursed', 4, ['camp', 'land']], ['locked', 4, ['ruin', 'camp']], ['carved', 13, ['camp', 'ruin', 'land']],
  ['stash', 12, ['land', 'shore']], ['chest', 42, ['path', 'shore', 'camp', 'land']],
]
const ISLET: Plan[] = [['sungold', 0, []], ['hoard', 1, ['far', 'shore']], ['spring', 1, ['land']], ['keepsake', 1, ['far']], ['carved', 1, ['ruin', 'land']], ['stash', 1, ['land', 'shore']], ['chest', 7, ['shore', 'land', 'ruin']]]
// Clusters: [from, how many]
const CLUSTERS: [From, number][] = [['home', 3], ['camp', 18], ['path', 22], ['shore', 18], ['ruin', 7], ['land', 20]]
const ISLET_CLUSTERS: [From, number][] = [['shore', 12], ['ruin', 6], ['land', 12]]

let stories: Point[] | undefined
export function propSites(id: number): Prop[] {
  populateMap()
  stories ??= campaign.flatMap((m) => m.steps.flatMap((b) => b.points ?? []))
  const a = islands[id], rng = rand(7700 + id * 97), out: Prop[] = []
  const main = id < 8, rock = id >= 26
  const marks = markers.filter((m) => m.site === id), wild = main ? wildSites(id) : []
  // Story spots and buildings, with the room each needs
  const keep: [Point, number][] = [...marks, ...stories.filter((p) => dist(p, a) < a.rx + a.rz)].map((p) => [p, 6])
  if (main) {
    keep.push([village(id), 27], [temple(id), 18], [mouth(id), 10], [place(id, 4.5, -11), 14])
    if (id < 6) keep.push([outpost(id, 0), 14], [outpost(id, 1), 14])
    for (const w of wild) keep.push([w, w.kind === 'hamlet' ? 13 : 4.5])
    for (const l of landmarks(a)) keep.push([l, 5])
  }
  const dens = wild.filter((w) => w.kind === 'camp' || w.kind === 'stronghold' || w.kind === 'hamlet' || w.kind === 'cache')
  const pick = <V>(list: readonly V[]) => list[Math.floor(rng() * list.length)]
  const ring = (c: Point, lo: number, hi: number) => step(c, rng() * tau, lo + rng() * (hi - lo))
  const land = (): Point => ({ x: a.x + (rng() * 2 - 1) * a.rx, z: a.z + (rng() * 2 - 1) * a.rz })
  const coast = (): Point => {
    const t = rng() * tau, at = (k: number) => ({ x: a.x + Math.sin(t) * a.rx * k, z: a.z + Math.cos(t) * a.rz * k })
    let lo = 0, hi = 1.6
    for (let n = 0; n < 9; n++) {
      const mid = (lo + hi) / 2
      if (ground(at(mid), a) > 1.3) lo = mid
      else hi = mid
    }
    return at(lo - 0.004)
  }
  // Beside the path (world.ts road): the lane from the landing to the temple, and the village street
  const lane = (): Point => {
    const side = (rng() < 0.5 ? -1 : 1) * (3.4 + rng() * 3)
    if (rng() < 0.25) {
      const x = (rng() * 2 - 1) * 66
      return place(id, x, 25 + Math.sin(x * 0.095) * 2 + side)
    }
    const t = temple(id), d = t.z - a.z + a.rz, v = 40 + rng() * (d - 40)
    return place(id, smooth(42, d - 16, v) * (t.x - a.x) + (v > 48 ? Math.sin((v - 48) * 0.09) * 3 : 0) + side, v)
  }
  const source: Record<From, () => Point> = {
    land,
    shore: coast,
    path: main ? lane : land,
    home: () => ring(village(id), 28, 50),
    far: () => {
      let p = land()
      for (let n = 0; n < 6 && main && dist(p, village(id)) < a.rz * 0.7; n++) p = land()
      return p
    },
    camp: () => {
      const w = dens.length && pick(dens)
      return !w ? land() : w.kind === 'hamlet' ? ring(w, 14, 21) : ring(w, w.r * 0.6, w.r + 5)
    },
    ruin: () => (main && rng() < 0.6 ? ring(temple(id), 19, 34) : marks.length ? ring(pick(marks), 7, 14) : land()),
  }
  const clear = (p: Point) => keep.every(([q, r]) => dist(p, q) >= r) && fits(a, p)
  const find = (from: From, others: Point[], gap: number) => {
    for (let n = 0; n < 90; n++) {
      const p = source[n < 45 ? from : 'land']()
      if (others.every((q) => dist(p, q) >= gap) && clear(p)) return p
    }
    return null
  }
  const make = (p: Point, kind: PropKind, tag: string): Prop =>
    ({ x: p.x, z: p.z, id: `prop_${id}_${tag}`, site: id, kind, yaw: rng() * tau, size: 0.88 + rng() * 0.24, y: 0, open: 0, hint: kind === 'stash' ? 0 : 1, state: 'ready' })

  const chests: Point[] = [], count: Partial<Record<PropKind, number>> = {}
  const plan: Plan[] = rock ? [[rng() < 0.5 ? 'chest' : 'stash', 1, ['land', 'shore']]] : main ? MAIN : ISLET
  for (const [kind, n, from] of plan) {
    if (kind === 'keepsake' && !KEEP_SITES.includes(id)) continue
    for (let k = 0; k < n; k++) {
      const p = find(from[k % from.length], chests, main ? 28 : rock ? 0 : 14)
      if (!p) continue
      chests.push(p)
      const i = (count[kind] = (count[kind] ?? -1) + 1)
      out.push(make(p, kind, `${kind}_${i}`))
    }
  }
  if (!main && !rock) {
    // an islet has one of the two dangerous chests
    const kind: PropKind = id % 2 ? 'locked' : 'cursed', p = find('land', chests, 12)
    if (p) {
      chests.push(p)
      out.push(make(p, kind, `${kind}_0`))
    }
  }
  const heaps: Point[] = []
  let c = 0
  for (const [from, n] of rock ? ([['land', 2]] as [From, number][]) : main ? CLUSTERS : ISLET_CLUSTERS)
    for (let k = 0; k < n; k++) {
      const at = find(from, heaps, main ? 15 : rock ? 7 : 11)
      if (!at || chests.some((q) => dist(at, q) < 3.5)) continue
      heaps.push(at)
      const size = 3 + Math.floor(rng() * 5), h = ground(at, a), mine: Point[] = [at], kinds = [pick(FLAVOUR[from]), pick(FLAVOUR[from])]
      for (let tries = 0; tries < 40 && mine.length < size; tries++) {
        const p = ring(at, 0.9, 2.6)
        if (mine.every((q) => dist(p, q) >= 0.85) && Math.abs(ground(p, a) - h) < 0.6 && ground(p, a) > 0.5 &&
          road(a, p.x - a.x, p.z - a.z) > 2.4 && keep.every(([q, r]) => dist(p, q) >= r - 0.5) && chests.every((q) => dist(p, q) > 1.6)) mine.push(p)
      }
      mine.forEach((p, m) => out.push(make(p, pick(kinds), `b${c}_${m}`)))
      c++
    }
  return out
}

export class Props {
  /** Within draw range of the hero: prop-view.ts renders these */
  nearby: Prop[] = []
  opened = 0
  private readonly sites = new Map<number, Prop[]>()
  private readonly until = new Map<Prop, number>() // spent things and the sim time they are back; 0: the journey keeps its clock
  private seenBack: unknown
  private kept: Record<string, number> = {}
  private readonly seen = new Set<Prop>() // chests and springs walked past, for the Atlas
  private readonly charted = new Set<Prop>() // hoards a torn chart marked
  private curse: { prop: Prop; group: number; t: number } | null = null
  private next = 0
  private last: Point = { x: 0, z: 0 }
  private heard = -1
  private barriers: Barrier[] | null = null
  private rocks: Barrier[] = []
  private readonly stood = new WeakMap<Barrier[], Map<Prop, boolean>>() // what this one last saw of each, per island list
  constructor(protected readonly sim: Simulation) {}

  // Played seconds until each emptied chest is full again: a reload or a night's rest must not refill it
  private get back(): Record<string, number> {
    const j = this.sim.j as { chests?: unknown }, v = j.chests
    if (v === undefined || v !== this.seenBack) {
      const ok = !!v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length <= KEPT &&
        Object.values(v).every((t) => Number.isFinite(t) && t >= 0 && t <= CHEST_BACK)
      j.chests = this.seenBack = this.kept = ok ? (v as Record<string, number>) : {}
    }
    return this.kept
  }

  private list(id: number) {
    let list = this.sites.get(id)
    if (!list) {
      this.sites.set(id, (list = propSites(id)))
      for (const o of list) {
        const f = keepFlag(o)
        if (f && has(this.sim.j, f)) (o.state = 'spent'), (o.open = 1)
        else if (this.back[o.id] !== undefined) (o.state = 'spent'), (o.open = 1), this.until.set(o, 0)
        this.unbury(o)
      }
    }
    return list
  }
  // The renderer's boulders are not known to placement: a thing under one moves to its edge, so it stays reachable
  private unbury(o: Prop) {
    for (const w of this.rocks) {
      const d = dist(o, w)
      if (d < w.r + 0.4) Object.assign(o, step(w, d > 0.05 ? Math.atan2(o.x - w.x, w.z - o.z) : o.yaw, w.r + 0.7))
    }
  }

  update(_free: boolean, dt: number) {
    const s = this.sim, j = s.j
    if (!s.living) {
      if (this.nearby.length) this.nearby = []
      this.lift()
      this.next = 0
      return
    }
    const back = this.back
    for (const id in back) if ((back[id] -= dt) <= 0) delete back[id]
    if (s.barriers !== this.barriers) {
      this.barriers = s.barriers
      this.rocks = s.barriers.filter((w) => w.k === 'boulder' && w.h > 0)
      for (const list of this.sites.values()) for (const o of list) this.unbury(o)
    }
    if (s.time >= this.next || dist(j, this.last) > 4) {
      this.next = s.time + 0.25
      this.last = { x: j.x, z: j.z }
      for (const [o, t] of this.until)
        if ((t ? s.time >= t : back[o.id] === undefined) && (o.kind === 'spring' || dist(j, o) > 30)) {
          o.state = 'ready'
          o.open = 0
          this.until.delete(o)
        }
      const here = this.list(nearSite(j).id)
      this.nearby = here.filter((o) => dist(j, o) < RANGE)
      if (!s.below) for (const o of here) this.settle(o)
      for (const o of this.nearby) if (PIN[o.kind] && dist(j, o) < 45) this.seen.add(o)
    }
    const vision = s.combat.vision > 0
    for (const o of this.nearby) {
      if (o.state === 'spent') o.open = Math.min(1, o.open + dt / 0.35)
      else if (o.kind === 'stash') o.hint = vision ? 1 : clamp((14 - dist(j, o)) / 9)
    }
    if (!s.sailing && !s.swimming) {
      if (s.combat.dodge > 0.05) this.strike(j, 1.2)
      else if (s.input.holding('sprint') && s.speed > 4) this.strike(j, 0.9)
    }
    const curse = this.curse
    if (!curse) return
    if (s.dying > 0 || dist(j, curse.prop) > 90) this.lift()
    else if (s.time - curse.t > 1 && !s.packs.alive(curse.group)) {
      this.curse = null
      s.life.herald('The curse breaks', 'Double spoils', 'secret')
      this.pay(curse.prop, 2)
    }
  }
  // The pack leaves and the chest waits, still cursed
  private lift() {
    if (this.curse) this.sim.packs.dismiss(this.curse.group)
    this.curse = null
  }

  /** A melee sweep, a dodge or a sprint passes here: breakables within r metres of p burst */
  strike(p: Point, r: number) {
    this.sim.delve?.strike(p, r)
    if (!this.sim.living) return
    let h: number | undefined
    for (const o of this.nearby)
      if (o.state === 'ready' && breakable(o) && dist(o, p) <= r + o.size * 0.35 && Math.abs(ground(o) - (h ??= ground(this.sim.j))) < 2) this.smash(o)
  }
  private one<V>(list: readonly V[]) {
    return list[Math.floor(this.sim.combat.rng() * list.length)]
  }
  // Gives a thing its solid, or takes it out: a smashed pot is gone, an opened chest stays, a hoard lies flat until dug.
  // Pushed and spliced, never changed in place, so that everything that keeps a list by its length sees it
  private settle(o: Prop) {
    const list = this.barriers, box = BOX[o.kind]
    if (!list || !box) return
    let seen = this.stood.get(list), map = BOXES.get(list)
    if (!seen) this.stood.set(list, (seen = new Map()))
    if (!map) BOXES.set(list, (map = new Map()))
    const stands = breakable(o) ? o.state === 'ready' : o.kind !== 'hoard' || o.state === 'spent'
    if (seen.get(o) === stands) return
    seen.set(o, stands)
    changes.n++
    const had = map.get(o.id)
    if (had && !stands) {
      list.splice(list.indexOf(had), 1)
      map.delete(o.id)
    }
    if (had || !stands) return
    const [w, d, round, h] = box, k = o.kind === 'hoard' ? 1 : o.size, y = ground(o) + o.y
    const shape = part(o.x, o.z, w * k, d * k, round * k, o.yaw, y - 0.5, y + h * k, true)
    const b = { x: o.x, z: o.z, r: radius(shape), h: y + h * k, parts: [shape] }
    list.push(b)
    map.set(o.id, b)
  }
  private smash(o: Prop) {
    const s = this.sim, rng = s.combat.rng, al = s.life.al(o), give: Record<string, number> = {}
    o.state = 'spent'
    this.settle(o)
    this.until.set(o, s.time + BREAK_BACK)
    s.life.did('break', o, { name: NAME[o.kind] })
    if (s.time - this.heard > 0.06) {
      this.heard = s.time
      sound.play(o.kind === 'urn' || o.kind === 'bones' ? 'clink' : 'chop')
    }
    if (rng() < 0.18) give[this.one(FOOD)] = 1
    if (rng() < 0.15) give[this.one(STUFF)] = 1
    if (rng() < 0.06 && CHARMS.length) give[this.one(CHARMS)] = 1
    if (items.bone_key && rng() < 0.025) give.bone_key = 1
    s.life.spill(o, { al, gold: rng() < 0.7 ? (2 + rng() * 4) * (1 + al / 12) : 0, rolls: rng() < 0.05 ? ['foot'] : [], give })
    if (SPECIES['Land crab'] && rng() < 0.05) s.packs.summon(o, ['Land crab'], { level: al, r: 1.5 })
  }

  private reach(): Prop | null {
    const s = this.sim, j = s.j
    if (!s.living || s.sailing || s.swimming) return null
    let best: Prop | null = null, d = Infinity
    for (const o of this.nearby) {
      if (o.state !== 'ready' || breakable(o) || (this.curse && o.kind === 'cursed')) continue
      const n = dist(j, o)
      if (n < REACH && n < d && Math.abs(ground(o) - ground(j)) < 2) (best = o), (d = n)
    }
    return best
  }
  prompt(): Pick<Prompt, 'label' | 'use'> | null {
    const o = this.reach()
    if (!o) return null
    const label = o.kind !== 'locked' ? ASK[o.kind]! : !items.bone_key || this.sim.j.inventory.bone_key ? 'Unlock the chest' : 'Locked chest · needs a bone key'
    return { label, use: () => this.use(o) }
  }
  /** The shut chests round here, for a click */
  coffers(): Coffer[] {
    const s = this.sim
    if (!s.living) return []
    return this.nearby
      .filter((o) => o.state === 'ready' && TIER[o.kind] && !(this.curse && o.kind === 'cursed'))
      .map((o) => ({ x: o.x, z: o.z, y: s.floor(o), near: () => !s.swimming && dist(s.j, o) < REACH - 0.4 && Math.abs(ground(o) - ground(s.j)) < 2, open: () => this.use(o) }))
  }
  private use(o: Prop) {
    const s = this.sim, j = s.j
    if (o.state !== 'ready') return
    if (o.kind === 'locked' && items.bone_key) {
      if (!j.inventory.bone_key) return void s.brief('It wants a bone key. Smash bone piles and open chests')
      add(j.inventory, 'bone_key', -1)
    }
    if (o.kind === 'cursed') {
      if (this.curse) return
      const names = [...SQUADS[o.site % 2 ? 'Escuadra' : 'Sounder']]
      const group = s.packs.summon(o, names, { level: s.life.al(o), rank: 'champion', title: 'Cursed pack', r: 7, goal: o }) // it keeps its chest: a pack left behind must not count as beaten
      if (group) {
        this.curse = { prop: o, group, t: s.time }
        s.life.herald('The chest is cursed', 'Beat the pack for double spoils', 'danger')
        sound.play('burst')
        return
      }
    }
    this.pay(o, 1)
  }
  private pay(o: Prop, times: number) {
    const s = this.sim, j = s.j, rng = s.combat.rng, al = s.life.al(o), f = keepFlag(o), loot = LOOT[o.kind]
    o.state = 'spent'
    if (f) flag(j, f)
    else if (o.kind === 'spring') this.until.set(o, s.time + SPRING_BACK)
    else {
      const back = this.back, ids = Object.keys(back)
      if (ids.length >= KEPT) delete back[ids[0]]
      back[o.id] = CHEST_BACK
      this.until.set(o, 0)
    }
    s.life.did(TIER[o.kind] ? 'chest' : 'secret', o, { name: NAME[o.kind], tier: TIER[o.kind] })
    if (o.kind === 'spring') {
      restore(j)
      sound.play('clear')
      s.pulse('wave', 3, o)
      s.life.say('The spring mends you', 1, '#7fe8ff')
      return s.persist()
    }
    this.opened++
    sound.play('clear')
    if (o.kind === 'keepsake') {
      const name = KEEPSAKES[KEEP_SITES.indexOf(o.site)], found = j.flags.filter((x) => /^legend_1\d\d$/.test(x)).length
      j.stones = Math.min(999, j.stones + 1)
      s.life.herald(name, `Keepsake ${found} of ${KEEPSAKES.length} · one sunstone`, 'secret')
      return s.life.spill(o, { al, xp: killXp(al, 'boss') })
    }
    if (!loot) return
    const give: Record<string, number> = {}
    for (let n = 0; n < loot.food * times; n++) add(give, this.one(FOOD))
    if (rng() < loot.charm && CHARMS.length)
      for (let n = 0; n < loot.charms * times; n++) add(give, this.one(CHARMS), 1 + Math.floor(rng() * 2))
    if (items.bone_key && rng() < loot.key) give.bone_key = 1
    s.life.spill(o, {
      al, give, magicFind: loot.find, xp: Math.round(killXp(al, 'boss') * loot.xp * times),
      gold: loot.gold * (1 + al / 12) * (0.8 + rng() * 0.4) * times,
      rolls: Array.from({ length: times }, () => loot.rolls).flat(),
    })
    if (o.kind !== 'hoard' && rng() < 0.2) {
      const h = this.list(o.site).find((x) => x.kind === 'hoard' && x.state === 'ready' && !this.charted.has(x))
      if (h) {
        this.charted.add(h)
        s.life.say('A torn chart: a hoard is marked', 1, '#ffd45e')
      }
    }
  }

  pins(r: number, site?: number): Pin[] {
    const s = this.sim, j = s.j
    if (!s.living) return []
    const near = site === undefined, out: Pin[] = []
    for (const o of this.list(site ?? nearSite(j).id)) {
      const kind = PIN[o.kind]
      if (!kind || (o.state === 'spent' && o.kind !== 'spring')) continue
      const d = dist(j, o)
      const show = o.kind === 'hoard' ? this.charted.has(o) || d < 30 : near ? d <= r : o.kind === 'sungold' || this.seen.has(o)
      if (show) out.push({ x: o.x, z: o.z, id: o.id, kind, label: NAME[o.kind], state: o.state, site: o.site, color: o.kind === 'sungold' ? '#ffd45e' : o.kind === 'cursed' ? '#c58bff' : undefined })
    }
    return out
  }
}
