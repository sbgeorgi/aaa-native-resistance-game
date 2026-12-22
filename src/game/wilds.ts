// 0.20 wild sites: deterministic, terrain-validated things to find on every main island (a handful on each wild islet, 0.26), and
// the director that runs them. No three: the renderer reads wildSites() for scenery and forest clearings, the simulation owns the state (Simulation.wilds).
import { creatureGate, SQUADS } from './bestiary'
import type { Combat, Mob } from './combat'
import type { StatMod } from './items'
import { items } from './catalog'
import { CHARM_IDS } from './satchel'
import { add, landFloor, restore, xp } from './journey'
import { clear, inlandSpot, levelAt, shoreSpot } from './patrols'
import { killXp } from './progression'
import type { Simulation } from './simulation'
import { sound } from './sound'
import { dist, ground, islands, outpost, place, rand, road, step, tau, temple, village, type Point, type Site } from './world'

export type WildKind = 'patrol' | 'hunt' | 'grove' | 'cache' | 'camp' | 'stronghold' | 'hamlet' | 'rift'
// n: the site's index among its kind on its island. r: the forest clearing the renderer cuts, in metres
export type WildSite = Point & { id: string; site: number; kind: WildKind; name: string; n: number; y: number; r: number }
export type WildState = 'ready' | 'active' | 'spent'

// Placed in this order, so the flattest ground goes to the hamlets: kind, sites per main island, clearing radius, steepest rise over 4 m
const PLAN: readonly [WildKind, number, number, number][] = [
  ['hamlet', 4, 15, 2],
  ['stronghold', 3, 13, 2.5],
  ['camp', 8, 11, 2.5],
  ['cache', 8, 7, 3.2],
  ['grove', 10, 6, 3.2],
  ['hunt', 10, 0, 3.5],
  ['patrol', 6, 0, 3.5],
  // 0.28: stays last and draws no random number, so no older site moves
  ['rift', 1, 12, 2.5],
]
// A wild islet holds one site per 10 000 m2, dealt out in this order: no hamlet or stronghold out there
const ISLET: readonly WildKind[] = ['grove', 'hunt', 'cache', 'camp', 'patrol']
function share(a: Site, kind: WildKind, main: number) {
  if (a.id < 8) return main
  const k = ISLET.indexOf(kind)
  return k < 0 ? 0 : Math.floor((Math.max(3, Math.round((Math.PI * a.rx * a.rz) / 10000)) + 4 - k) / 5)
}
const HAMLETS = [
  ['Amber Landing', 'Palmweave Hamlet', 'Guava Rest', 'Reefwatch'],
  ['Fallsfoot', 'Guayacán Yard', 'Whitewater Rest', 'Cliffhaven'],
  ['Ceiba Hollow', 'Fernwater', 'Dyer’s Crossing', 'Canopy Rest'],
  ['Sunfield', 'Terrace Rest', 'Claywater', 'Golden Reed'],
  ['Pearlstrand', 'Saltglass', 'Tidepool Rest', 'Conch Market'],
  ['Miststone Rest', 'Fernridge', 'Cloudweave', 'Highland Market'],
  ['Basalt Rest', 'Emberwatch', 'Cinder Hollow', 'Blackglass Market'],
  ['Coral Refuge', 'Stonecutters’ Rest', 'Hidden Quay', 'Last Lantern'],
]
// Any other site is named '<a word of its island> <what it is>': one noun per site of a kind, so no island repeats a name
const WORDS = [
  ['Amber', 'Palm', 'Guava', 'Reef', 'Driftwood', 'Pelican', 'Sea-grape', 'Coral', 'Heron', 'Almond'],
  ['Cliff', 'Falls', 'Guayacán', 'Whitewater', 'Ledge', 'Echo', 'Spray', 'Swift', 'Gannet', 'Highrock'],
  ['Ceiba', 'Fern', 'Vine', 'Orchid', 'Canopy', 'Moss', 'Rain', 'Toucan', 'Rootwall', 'Treefrog'],
  ['Terrace', 'Clay', 'Reed', 'Sunfield', 'Cassava', 'Furrow', 'Golden', 'Maize', 'Egret', 'Riverbend'],
  ['Pearl', 'Conch', 'Salt', 'Lagoon', 'Tidepool', 'Sandbar', 'Frigate', 'Shell', 'Foam', 'Turtle'],
  ['Mist', 'Cloud', 'Ridge', 'Highland', 'Coldspring', 'Hawk', 'Windward', 'Bracken', 'Summit', 'Drizzle'],
  ['Ash', 'Basalt', 'Ember', 'Cinder', 'Blackglass', 'Sulphur', 'Smoke', 'Scorch', 'Pumice', 'Char'],
  ['Stonecutter', 'Lantern', 'Quay', 'Iron', 'Broken-chain', 'Bastion', 'Gull', 'Breaker', 'Rampart', 'Last-light'],
]
const NOUNS: Record<Exclude<WildKind, 'hamlet'>, string[]> = {
  patrol: ['raiders’ trail', 'picket', 'watch road', 'scout line', 'signal path', 'toll track'],
  hunt: ['boar wallow', 'tusker run', 'hog thicket', 'rootling ground', 'mud hollow', 'boar track', 'sounder den', 'tusk gully', 'hog run', 'snout bank'],
  grove: ['glade', 'grove', 'herb bank', 'orchard', 'dell', 'garden', 'bower', 'meadow', 'spring bank', 'clearing'],
  cache: ['stash', 'drowned crate', 'hidden cache', 'strongbox', 'buried keg', 'lost bales', 'smugglers’ hoard', 'wreck salvage'],
  camp: ['raiders’ camp', 'poachers’ camp', 'deserters’ camp', 'loggers’ camp', 'wreckers’ camp', 'smugglers’ camp', 'hunters’ camp', 'press camp'],
  stronghold: ['stronghold', 'stockade', 'redoubt'],
  rift: ['storm rift'],
}
function named(a: Site, kind: WildKind, n: number) {
  if (kind === 'hamlet') return HAMLETS[a.id][n]
  const words = WORDS[a.id]
  return `${words ? words[(n + PLAN.findIndex((q) => q[0] === kind) * 3) % words.length] : a.name} ${NOUNS[kind][n]}`
}

const rise = (a: Site, p: Point, h: number, d: number, k: number) =>
  Array.from({ length: k }, (_, i) => ground(step(p, (i / k) * tau, d), a)).map((y) => [Math.abs(y - h), y])

// Placement: a grid of jittered points over the island. Each site takes the point that brings a place to the most land still
// without one within REACH, preferring flat and lonely ground, among those above 2.3 m and under 84% of the peak, with a slope
// under the kind's limit and a clearing that stays on land, spaced from the sites placed (a clearing never touches another), off
// the 0.18 patrol spots and the story. These islands are steep (a median 2-3 m rise over 4 m on the highlands), so the limits are loose.
const CELL = 13, REACH = 70
// How far a site's props reach from its centre: its clearing, or the den of a hunt
export const reach = (kind: WildKind, r: number) => r || (kind === 'hunt' ? 11 : 0)
// Nothing of a site stands on what the islands already hold: the village block (its huts stand up to 60 m either side of the
// landing road, 15 to 84 m in from the shore), the roads, the temple, and what patrols keep off (outposts, camps, markers)
export function unbuilt(a: Site, p: Point, off: number) {
  if (a.id < 8) { // an islet holds no village, road or temple
    const u = p.x - a.x, v = p.z - a.z + a.rz
    if (Math.abs(u) < 63 + off && v > 11 - off && v < 87 + off) return false
    if (road(a, u, p.z - a.z) < off + 4 || dist(p, temple(a.id)) < off + 30) return false
  }
  return clear(a.id, p, 4) && (!off || [0, 1, 2, 3, 4, 5, 6, 7].every((k) => clear(a.id, step(p, (k * tau) / 8, off), 4)))
}
// The island as cells: how high and steep each is, and how much land without a place each one would serve
function survey(a: Site, rng: () => number) {
  const w = Math.ceil((a.rx * 1.2) / CELL), d = Math.ceil((a.rz * 1.2) / CELL), cols = w * 2 + 1, n = cols * (d * 2 + 1)
  const at: Point[] = new Array(n), h = new Float32Array(n), tilt = new Float32Array(n).fill(Infinity), gain = new Int32Array(n),
    open = new Uint8Array(n), near = new Float32Array(n).fill(999), around: [number, number][] = [], span = Math.floor(REACH / CELL)
  for (let j = -span; j <= span; j++) for (let i = -span; i <= span; i++) if (Math.hypot(i, j) * CELL <= REACH) around.push([i, j])
  const each = (k: number, f: (q: number) => void) => {
    const x = k % cols, y = (k - x) / cols
    for (const [i, j] of around) if (x + i >= 0 && x + i < cols && y + j >= 0 && y + j <= d * 2) f(k + j * cols + i)
  }
  for (let k = 0; k < n; k++) {
    const p = at[k] = { x: a.x + ((k % cols) - w + (rng() - 0.5) * 0.7) * CELL, z: a.z + (Math.floor(k / cols) - d + (rng() - 0.5) * 0.7) * CELL }
    h[k] = ground(p, a)
    open[k] = h[k] > 0.6 ? 1 : 0
    if (h[k] >= 2.3 && h[k] <= a.peak * 0.84) tilt[k] = Math.max(...rise(a, p, h[k], 4, 4).map((q) => q[0]))
  }
  for (let k = 0; k < n; k++) if (open[k]) each(k, (q) => gain[q]++)
  /** A place stands at p: the land round it is served */
  const serve = (p: Point) => {
    for (let k = 0; k < n; k++) {
      const dx = at[k].x - p.x, dz = at[k].z - p.z, far = Math.sqrt(dx * dx + dz * dz) // hypot is half the cost of a build
      near[k] = Math.min(near[k], far)
      if (open[k] && far <= REACH) {
        open[k] = 0
        each(k, (q) => gain[q]--)
      }
    }
  }
  return { at, h, tilt, gain, near, serve }
}
function find(a: Site, map: ReturnType<typeof survey>, r: number, off: number, slope: number, gap: number, taken: WildSite[], spots: Point[]) {
  const { at, h, tilt, gain, near } = map, out = new Set<number>()
  for (;;) {
    let best = -1, top = -Infinity
    for (let k = 0; k < at.length; k++) {
      if (tilt[k] > slope || near[k] < gap) continue
      const score = gain[k] + Math.min(near[k], 140) * 0.15 - tilt[k] * 2
      if (score > top && !out.has(k)) [best, top] = [k, score]
    }
    if (best < 0) return undefined
    out.add(best)
    const p = at[best]
    if (taken.some((q) => dist(p, q) < Math.max(gap, r + q.r + 2)) || spots.some((q) => dist(p, q) < 30)) continue
    const ring = r ? rise(a, p, h[best], r, 8) : []
    if (ring.some((q) => q[0] > r * 0.45 || q[1] < 0.5) || !unbuilt(a, p, off)) continue
    return { p, h: ground(p, a) }
  }
}
// The storm rift is met early: the best spot by the landing and its road that holds the whole ring, level ground first
function harbour(a: Site, r: number, slope: number, taken: WildSite[], spots: Point[]) {
  const from = place(a.id, 0, 40), found: [number, Point][] = []
  for (let u = -140; u <= 140; u += 4) for (let v = -140; v <= 140; v += 4) {
    const p = { x: from.x + u, z: from.z + v }, d = Math.hypot(u, v)
    if (d < 140) found.push([d + road(a, p.x - a.x, p.z - a.z) * 2, p])
  }
  found.sort((p, q) => p[0] - q[0])
  for (const level of [r * 0.25, r * 0.45]) for (const [, p] of found) {
    if (taken.some((q) => dist(p, q) < Math.max(20, r + q.r + 2)) || spots.some((q) => dist(p, q) < 30)) continue
    const h = ground(p, a)
    if (h < 2.3 || h > a.peak * 0.84 || rise(a, p, h, 4, 4).some((q) => q[0] > slope)) continue
    if (rise(a, p, h, r, 8).some((q) => q[0] > level || q[1] < 0.5) || !unbuilt(a, p, r)) continue
    return { p, h }
  }
}
const sites = new Map<number, WildSite[]>()
function build(id: number) {
  if (!sites.has(id)) {
    const a = islands[id],
      map = survey(a, rand(4200 + id * 131)),
      out: WildSite[] = [],
      spots = id < 8 ? [inlandSpot(id), shoreSpot(id)].filter((q): q is Point => !!q) : []
    // the village, the temple, the watches and the patrol spots are places already
    if (id < 8) for (const p of [village(id), temple(id), ...(id < 6 ? [outpost(id, 0), outpost(id, 1)] : []), ...spots]) map.serve(p)
    for (const [kind, count, r, slope] of PLAN)
      for (let n = 0; n < share(a, kind, count); n++) {
        // 28 m apart; 20 m only for a site that cannot be placed otherwise
        const off = reach(kind, r), at = kind === 'rift' ? harbour(a, r, slope, out, spots) : find(a, map, r, off, slope, 28, out, spots) ?? find(a, map, r, off, slope, 20, out, spots)
          // a spire of an islet has no gentle ground at all: it takes what there is
          ?? (id >= 8 ? find(a, map, r, off, slope * 2, 20, out, spots) : undefined)
        if (!at) {
          if (id >= 8) break // a rock of an islet may have no room left
          throw new Error(`No wild site fits: ${a.name} ${kind} ${n}`)
        }
        out.push({ x: at.p.x, z: at.p.z, id: `wild_${id}_${kind}_${n}`, site: id, kind, n, r, y: at.h, name: named(a, kind, n) })
        map.serve(at.p)
      }
    sites.set(id, out)
  }
  return sites.get(id)!
}
/** Deterministic and memoized. All main islands, or one island or wild islet; a skerry has none (the renderer asks for every land it builds). */
let every: WildSite[] | undefined
export function wildSites(site?: number): readonly WildSite[] {
  return site === undefined ? (every ??= [0, 1, 2, 3, 4, 5, 6, 7].flatMap(build)) : site < 26 ? build(site) : []
}

/** Seconds a site stays spent: a hamlet's rest 45, any other site 120 to 300 by its own seed */
export function cooldown(w: WildSite) {
  if (w.kind === 'hamlet') return 45
  if (w.kind === 'rift') return 720
  const rng = rand(w.site * 1009 + PLAN.findIndex((q) => q[0] === w.kind) * 101 + w.n * 7 + 5)
  rng()
  return 120 + rng() * 180
}

// The fights of a site in order: the squad and its head count (a squad row removed by a bestiary cut falls back to the Escuadra)
const squad = (name: string): [string, number] => (SQUADS[name] ? [name, SQUADS[name].length] : ['Escuadra', SQUADS.Escuadra.length])
function fights(w: WildSite): [string, number][] {
  switch (w.kind) {
    case 'patrol': return [squad(w.n % 3 === 2 ? 'Dog pack' : 'Escuadra')]
    case 'hunt': return [squad('Sounder')]
    case 'camp': return [squad('Escuadra'), squad('Dog pack')] // the hounds come when the first wave falls
    case 'stronghold': return [squad('Escuadra mayor')]
    case 'cache': return [['Feral hog', 2]]
    case 'rift': return [squad('Dog pack'), squad('Escuadra'), squad('Escuadra mayor')] // a champion leads the last
    default: return []
  }
}
type Bonus = Parameters<Combat['drop']>[1]
// Paid when the last fight is won, on top of the kills: boss-kill XP times xp, guanín, one item on the ground per drop and charms
// for keys 1-4
const PAY: Partial<Record<WildKind, { xp: number; gold: number; drops: Bonus[]; charms: number }>> = {
  camp: { xp: 1.5, gold: 30, drops: ['elite', 'foot'], charms: 1 },
  stronghold: { xp: 3, gold: 80, drops: ['boss', 'elite', 'foot', 'foot'], charms: 2 },
  cache: { xp: 1, gold: 45, drops: ['elite', 'elite'], charms: 0 },
  rift: { xp: 4, gold: 120, drops: ['boss', 'boss', 'elite', 'elite', 'foot'], charms: 2 },
}
const ASK: Partial<Record<WildKind, [label: string, range: number]>> = {
  camp: ['Raid the camp', 6],
  stronghold: ['Storm the stronghold', 6],
  cache: ['Open the cache', 5],
  grove: ['Forage the grove', 5],
  hamlet: ['Rest', 9],
  rift: ['Tear open the rift', 6],
}
type Run = { site: WildSite; fights: [string, number][]; i: number; mobs: Mob[]; last?: Mob }

/** The free-roam director (Simulation.wilds): triggers, waves, cooldowns and rewards. State lives in memory for the run. */
// What the cairn at a grove's heart lends for BOON_SECONDS: one of these, drawn when the grove is foraged
export const BOON_SECONDS = 150
export const BOONS: readonly (readonly [name: string, text: string, mods: readonly StatMod[]])[] = [
  ['Rising Tide', '+25% damage', [{ stat: 'dmgInc', value: 25 }]],
  ['Reef Skin', '+15% damage reduction', [{ stat: 'dmgRed', value: 15 }]],
  ['Keen Eye', '+60% magic find', [{ stat: 'magicFind', value: 60 }]],
  ['Swift Current', '+10% move and attack speed', [{ stat: 'moveSpeed', value: 10 }, { stat: 'attackSpeed', value: 10 }]],
]
export class Wilds {
  /** Sites of the current island within 90 m of the player (empty where the world is not living) */
  nearby: readonly WildSite[] = []
  private run: Run | null = null
  private free = false
  private readonly until = new Map<string, number>() // spent sites: the sim time they are ready again
  constructor(private readonly sim: Simulation) {}
  get busy() {
    return !!this.run
  }
  /** The HUD's event line while a rift is open (events.ts holds back meanwhile) */
  get view() {
    const r = this.run
    return r?.site.kind === 'rift' ? { id: r.site.id, name: r.site.name, goal: 'Wave', n: r.i + 1, of: r.fights.length, left: undefined } : undefined
  }
  state(id: string): WildState {
    if (this.run?.site.id === id) return 'active'
    return (this.until.get(id) ?? 0) > this.sim.time ? 'spent' : 'ready'
  }
  /** free: the 0.18 patrol gate without the fight conditions (expedition land, no lab trial, not at sea or below) */
  update(free: boolean) {
    const s = this.sim, j = s.j, boon = s.combat.boon
    // `free` covers the main islands; a wild islet's sites open on the same terms
    this.free = free ||= s.living && !s.sailing && !s.swimming && s.location >= 8 && s.location < 26
    if (boon && boon.until <= s.time) { s.combat.boon = null; s.brief(`${boon.name} fades`) }
    const near = s.living && s.location < 26 ? wildSites(s.location).filter((w) => dist(j, w) < 90) : []
    if (near.length !== this.nearby.length || near.some((w, k) => w !== this.nearby[k])) this.nearby = near
    const run = this.run
    // The fight is over: won (next wave or the payout), or left or lost (the site is spent)
    if (run?.mobs.length && !s.combat.mobs.length) {
      if (!run.mobs.every((m) => m.hp <= 0)) {
        if (run.site.kind !== 'rift') return this.end(run.site)
        this.run = null // a rift lost or left closes again, ready for another try
        return
      }
      run.last = run.mobs[0] // where the bonus drops land
      run.mobs = []
      if (++run.i >= run.fights.length) return this.pay(run)
    }
    if (run) {
      if (run.mobs.length) return
      if (free && dist(j, run.site) < 60) this.launch(run)
      else this.run = null // the player walked off before the models were ready
      return
    }
    if (!free || s.inBattle || s.combat.mobs.length || s.events.busy) return
    for (const w of near) {
      const d = dist(j, w)
      if (d < 35 && !j.found.includes(w.id)) this.discover(w)
    }
    if (near.some((w) => w.kind === 'hamlet' && dist(j, w) < 18)) return // safe ground
    for (const w of near) {
      const squads = fights(w)
      if (!squads.length || this.state(w.id) !== 'ready') continue
      const d = dist(j, w)
      // the renderer loads and warms the models once the site is within 60 m
      const gate = d < 60 ? creatureGate.check(squads.map((q) => q[0])) : 'loading'
      if (gate === 'failed') this.drop(w)
      else if (gate === 'ready' && d < 16 && (w.kind === 'patrol' || w.kind === 'hunt')) return this.begin(w)
    }
  }
  /** The interaction prompt of the nearest ready site in reach */
  prompt() {
    const s = this.sim
    if (!this.free || this.run || s.inBattle || s.events.busy) return null
    let best: WildSite | undefined, far = Infinity
    for (const w of this.nearby) {
      const d = dist(s.j, w)
      if (d < (ASK[w.kind]?.[1] ?? 0) && d < far && this.state(w.id) === 'ready') [best, far] = [w, d]
    }
    const w = best
    if (!w) return null
    return { label: w.kind === 'hamlet' ? `Rest in ${w.name}` : ASK[w.kind]![0], use: () => this.use(w) }
  }
  private use(w: WildSite) {
    const s = this.sim, j = s.j
    if (w.kind === 'rift') {
      sound.play('bell')
      s.life.herald(w.name, 'Torn open · three waves come through', 'danger')
    }
    if (fights(w).length) return this.begin(w)
    if (w.kind === 'hamlet') {
      restore(j)
      s.brief(`${w.name} · The folk share their fire · vitality restored`)
    } else {
      // The materials the 0.19 crafting uses: whetstones always, essence and prisms by chance
      const rng = s.combat.rng, got: Record<string, number> = { whetstone: 1 + Math.floor(rng() * 2), leaf: 2 }
      if (rng() < 0.35) got.essence = 1
      if (rng() < 0.12) got.prism = 1
      for (const [id, n] of Object.entries(got)) add(j.inventory, id, n)
      xp(j, 8)
      const [name, text, mods] = w.kind === 'grove' ? BOONS[Math.floor(rng() * BOONS.length)] : []
      if (name && mods) s.combat.boon = { name, mods, until: s.time + BOON_SECONDS }
      s.brief(`${w.name} · ` + Object.entries(got).map(([id, n]) => `+${n} ${items[id].name}`).join(' · ') + (name ? ` · ${name}: ${text} for ${BOON_SECONDS} s` : ''))
    }
    sound.play('bell')
    this.spend(w)
    s.life.did(w.kind, w, { name: w.name })
    s.persist()
  }
  private discover(w: WildSite) {
    const s = this.sim, j = s.j
    j.found.push(w.id)
    if (w.kind === 'hamlet') {
      add(j.inventory, 'guava', 2)
      add(j.inventory, 'bread')
    }
    xp(j, w.kind === 'hamlet' ? 25 : 10)
    s.brief(`Found · ${w.name}` + (w.kind === 'hamlet' ? ' · safe ground · +2 ' + items.guava.name + ' · +1 ' + items.bread.name : ''))
  }
  private begin(w: WildSite) {
    this.run = { site: w, fights: fights(w), i: 0, mobs: [] }
    this.launch(this.run)
  }
  // The land's own level where the site stands (0.25), the same the packs round it have
  private level(w: WildSite) {
    if (w.site >= 8) return this.sim.landLevel(w)
    const { tier, depth } = this.sim.j.tide
    return levelAt(tier, w.site, depth, w, landFloor(this.sim.j))
  }
  // Starts fight run.i once the renderer has the models; a failed load drops the site
  private launch(run: Run) {
    const [name, n] = run.fights[run.i], gate = creatureGate.check([name]), c = this.sim.combat
    if (gate === 'failed') {
      if (run.i) this.pay(run) // a later wave whose models failed: the first was won
      else this.drop(run.site)
    } else if (gate === 'ready') {
      const level = this.level(run.site)
      c.start(name, n, run.site, 'optional', `${run.site.id}_${run.i}`, level)
      if (run.site.kind === 'rift' && run.i === run.fights.length - 1) c.promote(c.mobs[0], level, 'champion', ['volatile'])
      run.mobs = c.mobs.slice()
    }
  }
  private drop(w: WildSite) {
    this.until.set(w.id, Infinity) // quiet: the renderer reports a failed load, and a patrol's own warning is pinned at one
    this.run = null
  }
  private spend(w: WildSite) {
    this.until.set(w.id, this.sim.time + cooldown(w))
  }
  private end(w: WildSite) {
    this.spend(w)
    this.run = null
  }
  private pay(run: Run) {
    const s = this.sim, w = run.site, bonus = PAY[w.kind]
    this.end(w)
    s.life.did(w.kind, w, { name: w.name })
    if (!bonus) return s.brief(`${w.name} · Cleared`)
    const al = this.level(w), reward = Math.round(killXp(al, 'boss') * bonus.xp), give: Record<string, number> = {}
    for (let k = 0; k < bonus.charms; k++) {
      const id = CHARM_IDS[Math.floor(s.combat.rng() * CHARM_IDS.length)]
      give[id] = (give[id] ?? 0) + 1
    }
    s.brief(`${w.name} · Cleared · +${reward} XP · +${bonus.gold} guanín`, 4)
    s.life.spill(run.last!, { al, rolls: bonus.drops, gold: bonus.gold, xp: reward, give, magicFind: s.combat.gear().stats.magicFind })
  }
}
