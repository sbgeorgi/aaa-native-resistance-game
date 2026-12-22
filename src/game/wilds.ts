// 0.20 wild sites (free roam): deterministic, terrain-validated things to find on every main island, and the director that runs
// them. No three: the renderer reads wildSites() for scenery and forest clearings, the simulation owns the state (Simulation.wilds).
import { creatureGate, SQUADS } from './bestiary'
import type { Combat, Mob } from './combat'
import type { StatMod } from './items'
import { items } from './catalog'
import { add, landFloor, restore, xp } from './journey'
import { clear, inlandSpot, levelAt, shoreSpot } from './patrols'
import { killXp } from './progression'
import type { Simulation } from './simulation'
import { sound } from './sound'
import { dist, ground, islands, place, rand, road, step, tau, temple, type Point, type Site } from './world'

export type WildKind = 'patrol' | 'hunt' | 'grove' | 'cache' | 'camp' | 'stronghold' | 'hamlet'
// n: the site's index among its kind on its island. r: the forest clearing the renderer cuts, in metres
export type WildSite = Point & { id: string; site: number; kind: WildKind; name: string; n: number; y: number; r: number }
export type WildState = 'ready' | 'active' | 'spent'

// Placed in this order, so the flattest ground goes to the hamlets: kind, sites per island, clearing radius, steepest rise over 4 m
const PLAN: readonly [WildKind, number, number, number][] = [
  ['hamlet', 4, 15, 2],
  ['stronghold', 2, 13, 2.5],
  ['camp', 3, 11, 2.5],
  ['cache', 3, 7, 3.2],
  ['grove', 5, 6, 3.2],
  ['hunt', 5, 0, 3.5],
  ['patrol', 6, 0, 3.5],
]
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
const NAMES: Record<Exclude<WildKind, 'hamlet'>, string[]> = {
  patrol: ['Raiders’ trail', 'Crown picket', 'Watch road', 'Scout line', 'Signal path', 'Toll track'],
  hunt: ['Boar wallow', 'Tusker run', 'Hog thicket', 'Rootling ground', 'Mud hollow'],
  grove: ['Fern glade', 'Quiet grove', 'Herb bank', 'Old orchard', 'Dew hollow'],
  cache: ['Drowned crate', 'Smugglers’ stash', 'Hidden cache'],
  camp: ['Raiders’ camp', 'Poachers’ camp', 'Deserters’ camp'],
  stronghold: ['Ironwood stronghold', 'Red Banner stronghold'],
}

const rise = (a: Site, p: Point, h: number, d: number, k: number) =>
  Array.from({ length: k }, (_, i) => ground(step(p, (i / k) * tau, d), a)).map((y) => [Math.abs(y - h), y])

// One placement: the flattest of up to 12 candidates on land above 2.3 m and under 84% of the peak, with a slope under the kind's
// limit and a clearing that stays on land, spaced from the sites placed (a clearing never touches another), off the 0.18 patrol
// spots and the story. These islands are steep (a median 2-3 m rise over 4 m on the highlands), so the limits are loose and
// the pick does the work.
// How far a site's props reach from its centre: its clearing, or the den of a hunt
export const reach = (kind: WildKind, r: number) => r || (kind === 'hunt' ? 11 : 0)
// Nothing of a site stands on what the islands already hold: the village block (its huts stand up to 60 m either side of the
// landing road, 15 to 84 m in from the shore), the roads, the temple, and what patrols keep off (outposts, camps, markers)
export function unbuilt(a: Site, p: Point, off: number) {
  const u = p.x - a.x, v = p.z - a.z + a.rz
  if (Math.abs(u) < 63 + off && v > 11 - off && v < 87 + off) return false
  if (road(a, u, p.z - a.z) < off + 4 || dist(p, temple(a.id)) < off + 30) return false
  return clear(a.id, p, 4) && (!off || [0, 1, 2, 3, 4, 5, 6, 7].every((k) => clear(a.id, step(p, (k * tau) / 8, off), 4)))
}
function find(a: Site, r: number, off: number, slope: number, gap: number, rng: () => number, taken: WildSite[], spots: Point[]) {
  let best: { p: Point; h: number; score: number } | undefined
  for (let t = 0, found = 0; t < 3000 && found < 12; t++) {
    const p = place(a.id, (rng() - 0.5) * a.rx * 1.48, (rng() * 1.36 + 0.12) * a.rz),
      h = ground(p, a)
    if (h < 2.3 || h > a.peak * 0.84) continue
    const tilt = Math.max(...rise(a, p, h, 4, 4).map((q) => q[0]))
    if (tilt > slope) continue
    const ring = r ? rise(a, p, h, r, 8) : [],
      bump = Math.max(0, ...ring.map((q) => q[0]))
    if (bump > r * 0.45 || ring.some((q) => q[1] < 0.5)) continue
    if (taken.some((q) => dist(p, q) < Math.max(gap, r + q.r + 2)) || spots.some((q) => dist(p, q) < 30)) continue
    if (!unbuilt(a, p, off)) continue
    found++
    const score = tilt + (r ? (bump * 4) / r : 0)
    if (!best || score < best.score) best = { p, h, score }
  }
  return best
}
const sites = new Map<number, WildSite[]>()
function build(id: number) {
  if (!sites.has(id)) {
    const a = islands[id],
      rng = rand(4200 + id * 131),
      out: WildSite[] = [],
      spots = [inlandSpot(id), shoreSpot(id)].filter((q): q is Point => !!q)
    for (const [kind, count, r, slope] of PLAN)
      for (let n = 0; n < count; n++) {
        // 28 m apart; 20 m only for a site that cannot be placed otherwise
        const off = reach(kind, r), at = find(a, r, off, slope, 28, rng, out, spots) ?? find(a, r, off, slope, 20, rng, out, spots)
        if (!at) throw new Error(`No wild site fits: ${a.name} ${kind} ${n}`)
        out.push({
          x: at.p.x, z: at.p.z, id: `wild_${id}_${kind}_${n}`, site: id, kind, n, r, y: at.h,
          name: kind === 'hamlet' ? HAMLETS[id][n] : NAMES[kind][n],
        })
      }
    sites.set(id, out)
  }
  return sites.get(id)!
}
/** Deterministic and memoized. All main islands, or one island; an islet has none (the renderer asks for every land it builds). */
let every: WildSite[] | undefined
export function wildSites(site?: number): readonly WildSite[] {
  return site === undefined ? (every ??= [0, 1, 2, 3, 4, 5, 6, 7].flatMap(build)) : site < 8 ? build(site) : []
}

/** Seconds a site stays spent: a hamlet's rest 45, any other site 120 to 300 by its own seed */
export function cooldown(w: WildSite) {
  if (w.kind === 'hamlet') return 45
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
    default: return []
  }
}
type Bonus = Parameters<Combat['drop']>[1]
// Paid when the last fight is won, on top of the kills: boss-kill XP times xp, guanín, and one drop roll per entry
const PAY: Partial<Record<WildKind, { xp: number; gold: number; drops: Bonus[] }>> = {
  camp: { xp: 1.5, gold: 30, drops: ['elite'] },
  stronghold: { xp: 3, gold: 80, drops: ['elite', 'boss'] },
  cache: { xp: 1, gold: 45, drops: ['elite', 'elite'] },
}
const ASK: Partial<Record<WildKind, [label: string, range: number]>> = {
  camp: ['Raid the camp', 6],
  stronghold: ['Storm the stronghold', 6],
  cache: ['Open the cache', 5],
  grove: ['Forage the grove', 5],
  hamlet: ['Rest', 9],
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
  /** Sites of the current island within 90 m of the player (empty outside free roam) */
  nearby: readonly WildSite[] = []
  private run: Run | null = null
  private free = false
  private readonly until = new Map<string, number>() // spent sites: the sim time they are ready again
  private readonly seen = new Set<string>()
  constructor(private readonly sim: Simulation) {}
  get busy() {
    return !!this.run
  }
  state(id: string): WildState {
    if (this.run?.site.id === id) return 'active'
    return (this.until.get(id) ?? 0) > this.sim.time ? 'spent' : 'ready'
  }
  /** free: the 0.18 patrol gate without the fight conditions (expedition land, no lab trial, not at sea or below) */
  update(free: boolean) {
    const s = this.sim, j = s.j, boon = s.combat.boon
    this.free = free
    if (boon && boon.until <= s.time) { s.combat.boon = null; s.brief(`${boon.name} fades`) }
    const near = s.living && s.location < 8 ? wildSites(s.location).filter((w) => dist(j, w) < 90) : []
    if (near.length !== this.nearby.length || near.some((w, k) => w !== this.nearby[k])) this.nearby = near
    const run = this.run
    // The fight is over: won (next wave or the payout), or left or lost (the site is spent)
    if (run?.mobs.length && !s.combat.mobs.length) {
      if (!run.mobs.every((m) => m.hp <= 0)) return this.end(run.site)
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
    if (!free || s.inBattle || s.combat.mobs.length) return
    for (const w of near) {
      const d = dist(j, w)
      if (d < 35 && !this.seen.has(w.id)) this.discover(w)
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
    if (!this.free || this.run || s.inBattle) return null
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
    if (fights(w).length) return this.begin(w)
    if (w.kind === 'hamlet') {
      restore(j)
      s.brief(`${w.name} · Rested · vitality restored`)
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
    s.persist()
  }
  private discover(w: WildSite) {
    const s = this.sim, j = s.j
    this.seen.add(w.id)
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
      c.start(name, n, run.site, 'optional', `${run.site.id}_${run.i}`, this.level(run.site))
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
    const s = this.sim, j = s.j, w = run.site, bonus = PAY[w.kind]
    this.end(w)
    if (!bonus) return s.brief(`${w.name} · Cleared`)
    const al = this.level(w), reward = Math.round(killXp(al, 'boss') * bonus.xp)
    xp(j, reward, undefined, al)
    j.gold += bonus.gold
    for (const kind of bonus.drops) s.combat.drop(run.last!, kind, s.combat.gear().stats.magicFind)
    s.brief(`${w.name} · Cleared · +${reward} XP · +${bonus.gold} guanín`, 4)
    s.persist()
  }
}
