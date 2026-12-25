// 0.26 The sea floor (Simulation.deep): reefs, wrecks, sunken ruins, sea caves, their chests, pearls and beasts. No three.js here
// Everything works on y, the hero's depth, but distances stay horizontal like every other rule: a diver hovers over the sea bed
import { creatureGate, SPECIES, SQUADS } from './bestiary'
import { items } from './catalog'
import type { Mob } from './combat'
import { courtStones, deepSites, deepStep, deepThings, holeFloor, LUNGS, PLAIN, validDeep, type DeepKind, type DeepSave, type DeepSite, type Squad, type Thing, type ThingKind } from './deep-sites'
import type { Kind } from './items'
import { add } from './journey'
import type { Pin, PinKind } from './living'
import { killXp } from './progression'
import type { Coffer, Prompt, Simulation } from './simulation'
import { sound } from './sound'
import { gap, slide, STEP, type Girth, type Part } from './solids'
import { sunken } from './water/deep-shapes'
import { angle, clamp, dist, ground, nearSite, step, tau, type Point } from './world'

/** Depth is metres under the surface */
export type DeepPin = Pin & { depth: number }
/** A foe that swims carries its depth */
type Swimmer = Mob & { y?: number }
/** The Old Tooth: a bull shark that a chained Spanish bell drives mad. It is freed, never killed. deep-view.ts draws the bell, the scars
 *  and the way out; the shark itself is `mob`, an ordinary foe, until `act` is 'freed'. t: seconds in this act. scars, silt: 0..1 */
export type OldTooth = Point & {
  y: number; yaw: number; phase: 1 | 2 | 3; act: 'circle' | 'toll' | 'charge' | 'stunned' | 'sweep' | 'freed' | 'gone'
  t: number; scars: number; silt: number; mob: Mob; bell: Thing
}
/** An octopus's ink: a 4 m cloud that costs breath and hides its maker */
export type Ink = Point & { y: number; r: number; left: number; total: number }

export const OLD_TOOTH = 'The Old Tooth'
const COURT = '4:ruin:0', FREED = 'oldtooth' // Guaní's ball court
const RANGE = 90, REACH = 2.5, HEIGHT = 2.2, UNDER = -1.2
const DIVER: Girth = { r: 0.4, tall: 0.8 } // she lies along the water
const MID: Point = { x: 0, z: 0 }
const GRIP: Partial<Record<ThingKind, number>> = { oyster: 0.6, clam: 0.8, chest: 1.2, carved: 1.2, sungold: 1.2, strongbox: 2, conch: 0.5 }
// Seconds until it is back; a sun-gold chest opens once. All but a ray's count on over a reload
const BACK: Partial<Record<ThingKind, number>> = { oyster: 300, clam: 600, chest: 600, carved: 1800, strongbox: 1800, ray: 60 }
const CLAM_OPEN = 2.5, CLAM_SHUT = 2, CONCH_TIME = 20
const CHESTS = new Set<ThingKind>(['chest', 'carved', 'sungold', 'strongbox'])
const BURIED = 1.3 // how deep an unearned chest lies in the sand
type Loot = { gold: number; rolls: Kind[]; charm: number; charms: number; xp: number; find?: number; give?: Record<string, number>; tier: number }
const LOOT: Partial<Record<ThingKind, Loot>> = {
  chest: { gold: 15, rolls: ['foot'], charm: 0.5, charms: 1, xp: 0.4, tier: 1 },
  carved: { gold: 40, rolls: ['elite', 'foot'], charm: 0.7, charms: 2, xp: 0.8, tier: 2 },
  strongbox: { gold: 40, rolls: ['elite', 'elite'], charm: 0.5, charms: 1, xp: 1, give: { part: 2 }, tier: 2 },
  sungold: { gold: 120, rolls: ['boss', 'elite', 'elite'], charm: 1, charms: 3, xp: 2.5, find: 60, tier: 3 },
}
const CHARMS = Object.keys(items).filter((id) => items[id].kind === 'Charm')
const NAME: Record<ThingKind, string> = {
  oyster: 'Pearl oyster', clam: 'Giant clam', vent: 'Bubble vent', airbell: 'Air bell', chest: 'Driftwood chest', carved: 'Carved chest',
  sungold: 'Sun-gold chest', strongbox: 'Strongbox', conch: 'Conch stone', ray: 'Stingray',
}
const ASK: Partial<Record<ThingKind, string>> = {
  oyster: 'Hold to open the oyster', clam: 'Hold to reach for the pearl', chest: 'Hold to open the chest', carved: 'Hold to open the carved chest',
  sungold: 'Hold to open the sun-gold chest', strongbox: 'Hold to force the strongbox', conch: 'Hold to sound the conch',
}
const PLACE: Record<DeepKind, [string, string]> = {
  reef: ['Reef garden', 'Reef garden'], maze: ['Seagrass maze', 'Seagrass maze'], clam: ['Clam bed', 'Clam bed'], grotto: ['Grotto', 'Grotto'],
  wreck: ['Wreck of a nao', 'Sunken canoa'], ruin: ['Drowned ball court', 'Sunken plaza'], hole: ['Blue hole', 'Blue hole'], whalefall: ['Whale fall', 'Whale fall'],
}
export const deepName = (s: DeepSite) => (s.kind === 'wreck' && s.site >= 8 ? 'Sunken canoa' : PLACE[s.kind][s.n ? 1 : 0])
const PIN: Record<DeepKind, PinKind> = { reef: 'reef', maze: 'reef', clam: 'pearl', grotto: 'seacave', wreck: 'wreck', ruin: 'ruin', hole: 'seacave', whalefall: 'reef' }
const CHEST: ThingKind[] = ['chest', 'carved', 'sungold', 'strongbox']
const SQUAD: Record<Squad, string> = { pair: 'Barracuda pair', run: 'Barracuda run', den: 'Moray den', watch: 'Wreck watch', hoard: 'Hoard keepers' }
const ease = (a: number, b: number, d: number) => (a < b ? Math.min(b, a + d) : Math.max(b, a - d))
const NONE: DeepSave = { lungs: 0, open: {}, found: [] }
const siteOf = (id: string) => +id.slice(0, id.search(/[:/]/))

export class Deep {
  /** Places and finds within 90 m of the hero; deep-view.ts draws them. A thing's y is where it is now: an unearned chest lies under the sand */
  near: DeepSite[] = []
  things: Thing[] = []
  /** Breathing at a vent or an air bell */
  air = false
  /** What a held key is opening, 0..1 */
  hold: { id: string; k: number } | null = null
  boss: OldTooth | null = null
  ink: Ink[] = []
  /** Seconds a gulp of air adds to maxBreath until you surface (the satchel's breath pearl goes through here) */
  bonus = 0
  private dived = false
  private readonly lists = new Map<number, Thing[]>()
  private readonly beds = new Map<Thing, number>() // the sea bed under each thing
  private readonly until = new Map<Thing, number>() // flown rays and the sim time they are back
  private clock = -1
  private readonly haunts = new Map<string, Squad>() // foes a quest put at a place that has none of its own
  private readonly cleared = new Set<string>() // places whose foes are beaten, or cannot come
  private grip: { o: Thing; t: number; held: boolean } | null = null
  private pinned: (Point & { y: number; left: number }) | null = null // a clam has your hand
  private calls: { place: string; n: number; t: number } | null = null // the conches sounded so far
  private fight: { site: DeepSite; foes: Swimmer[]; home: Point[] } | null = null
  private calm = 0 // no new fight before this
  private high = 0 // seconds near the surface in a fight
  private hidden = 0 // seconds in the seagrass in a fight
  private sweep = 0
  private inked = new WeakSet<Mob>()
  private hole: DeepSite | undefined
  private next = 0
  private last: Point = { x: 0, z: 0 }
  private seen: DeepSave | undefined
  private record = NONE
  private waking: { court: DeepSite; bell: Thing } | null = null // the shark's model is still loading
  constructor(protected readonly sim: Simulation) {}

  // ---- What others ask ----
  /** The sea bed, blue holes included; Simulation.floor() reads it */
  floorAt(p: Point, feet = 9) {
    const y = ground(p, nearSite(p), feet)
    return this.hole ? holeFloor(p, this.hole, y) : y
  }
  /** A sheer face under water (a blue hole's shaft, the end of a shelf) is a wall: a step that would pop a swimmer at depth y up it */
  walled(p: Point, y: number, from: Point = this.sim.j) {
    if (y >= UNDER) return false
    const margin = y < PLAIN - .1 ? .1 : .6, mx = p.x - from.x, mz = p.z - from.z
    // wrecks, walls and arches: swept, so she slides along them; a dodge or a knock jumps none, and whoever is in one is led out, not thrown
    MID.x = (p.x + from.x) / 2; MID.z = (p.z + from.z) / 2
    slide(this.solids(MID), from, p, y, DIVER)
    const far = Math.hypot(p.x - from.x, p.z - from.z), most = .25 + Math.hypot(mx, mz)
    if (far > most) { p.x = from.x + ((p.x - from.x) * most) / far; p.z = from.z + ((p.z - from.z) * most) / far }
    if (this.floorAt(p, y) <= y + margin) return false
    // a slope or a lip: back down it, so she slides along; run at steeply it stops her (and lifts a diver)
    for (let n = 0; n < 6 && this.floorAt(p, y) > y + margin; n++) {
      const x = p.x, z = p.z
      p.x = x + .2; let gx = this.floorAt(p, y)
      p.x = x - .2; gx -= this.floorAt(p, y)
      p.x = x; p.z = z + .2; let gz = this.floorAt(p, y)
      p.z = z - .2; gz -= this.floorAt(p, y)
      p.z = z
      const len = Math.hypot(gx, gz)
      if (!len) return true
      p.x -= (gx / len) * .04
      p.z -= (gz / len) * .04
    }
    return this.floorAt(p, y) > y + margin || (p.x - from.x) * mx + (p.z - from.z) * mz < (mx * mx + mz * mz) * .7
  }
  private works = new Map<string, Part[]>()
  private round: Part[] = []
  /** The solid boxes of the sunken works round a point */
  solids(p: Point) {
    const out = this.round
    out.length = 0
    for (const a of this.near) {
      if (dist(p, a) > a.r + 8) continue
      let list = this.works.get(a.id)
      if (!list) this.works.set(a.id, (list = sunken(a, (q) => this.floorAt(q))))
      for (const o of list) if (Math.abs(o.x - p.x) < 5 && Math.abs(o.z - p.z) < 5) out.push(o)
    }
    return out
  }
  /** A diver comes to rest on top of them and stops under them */
  private rest() {
    const s = this.sim, j = s.j
    for (const o of this.solids(j)) {
      if (gap(o, j.x, j.z) > 0) continue
      if (s.y < o.hi && o.hi - s.y <= STEP) (s.y = o.hi), (s.vy = Math.max(0, s.vy))
      else if (s.y < o.lo && s.y + DIVER.tall > o.lo && s.y + DIVER.tall - o.lo <= STEP) (s.y = o.lo - DIVER.tall), (s.vy = Math.min(0, s.vy))
    }
  }
  gulp(seconds: number) {
    this.bonus = seconds
    this.dived = false
    this.sim.breath = this.sim.maxBreath
  }
  /** What the journey keeps; a damaged record counts as none */
  private get kept(): DeepSave {
    const d = (this.sim.j as { deep?: DeepSave }).deep
    if (d !== this.seen) (this.seen = d), (this.record = d && validDeep(d) ? d : NONE)
    return this.record
  }
  /** The same, to write to */
  private get save(): DeepSave {
    if (this.kept === NONE) (this.sim.j as { deep?: DeepSave }).deep = { lungs: 0, open: {}, found: [] }
    return this.kept
  }
  get lungs() {
    return this.kept.lungs
  }
  /** No breath meter: all eight Great Pearls, or the calm sea setting */
  get endless() {
    return this.lungs >= LUNGS || !!(this.sim.settings as { calmSea?: boolean }).calmSea
  }
  /** Seconds of breath over the plain lungs */
  get extra() {
    return this.lungs * 15 + this.bonus
  }
  /** One Great Pearl, once per id (a clam bed, or a quest that gives one): 15 s more breath */
  greatPearl(id: string) {
    const d = this.save, s = this.sim
    if (d.open[id] !== undefined) return false
    d.open[id] = Math.round(s.time)
    d.lungs = Math.min(LUNGS, d.lungs + 1)
    s.breath = s.maxBreath
    s.life.herald('Great Pearl', d.lungs < LUNGS ? `Breath +15 s · ${d.lungs} of ${LUNGS}` : 'The sea no longer counts your breath', 'secret', 4)
    s.pulse('burst', 4, s.j, 0xf4ecff)
    s.persist()
    return true
  }
  /** Under water, not only wading */
  private get submerged() {
    const s = this.sim
    return s.swimming && s.y < UNDER
  }
  private bed(o: Thing) {
    return this.beds.get(o) ?? o.y
  }
  private list(id: number) {
    let list = this.lists.get(id)
    if (!list) {
      const { open, found } = this.kept
      list = deepThings(id).map((o) => ({ ...o }))
      for (const o of list) {
        this.beds.set(o, o.y)
        if (this.kept.back?.[o.id]) Object.assign(o, { state: 'spent', open: 1 })
        if (o.kind !== 'sungold') continue
        const mine = list.filter((c) => c.kind === 'conch' && c.place === o.place), done = open[o.id] !== undefined, up = done || (o.place === COURT && found.includes(FREED))
        if (up) for (const c of mine) Object.assign(c, { state: 'spent', open: 1 })
        else o.y -= BURIED
        o.state = done ? 'spent' : up ? 'ready' : 'busy'
        o.open = done ? 1 : 0
      }
      this.lists.set(id, list)
    }
    return list
  }
  private placeOf(o: Thing) {
    return o.place ? deepSites(siteOf(o.id)).find((s) => s.id === o.place) : undefined
  }
  /** Foes still keep this place */
  guarded(s: DeepSite) {
    const squad = this.squadAt(s)
    return !!squad && !this.cleared.has(s.id) && !!SQUADS[SQUAD[squad]]
  }
  private squadAt(s: DeepSite) {
    return s.squad ?? this.haunts.get(s.id)
  }
  haunt(place: string, squad: Squad) {
    this.haunts.set(place, squad)
  }

  // ---- The tick ----
  update(dt: number) {
    const s = this.sim, j = s.j
    this.air = false
    if (this.submerged) (this.dived = true), this.rest()
    else if (this.dived && this.bonus) {
      this.bonus = 0
      s.breath = Math.min(s.breath, s.maxBreath)
    }
    if (!s.living) return this.clear()
    const site = nearSite(j).id
    if (!deepStep(site)) return
    if (s.time >= this.next || dist(j, this.last) > 4) {
      this.next = s.time + 0.25
      this.last = { x: j.x, z: j.z }
      this.near = deepSites(site).filter((p) => dist(j, p) < RANGE)
      this.things = this.list(site).filter((o) => dist(j, o) < RANGE)
      this.hole = this.near.find((p) => p.kind === 'hole')
      const back = this.kept.back, past = s.time - (this.clock < 0 ? s.time : this.clock)
      this.clock = s.time
      if (back)
        for (const id of Object.keys(back))
          if ((back[id] -= past) <= 0) {
            delete back[id]
            const o = this.list(site).find((c) => c.id === id)
            if (o) Object.assign(o, { state: 'ready', open: 0 })
          }
      for (const [o, t] of this.until)
        if (s.time >= t) {
          o.state = 'ready'
          o.open = 0
          this.until.delete(o)
        }
    }
    for (const o of this.things) this.stir(o, dt)
    if (this.air) s.breath = Math.min(s.maxBreath, s.breath + 25 * dt)
    if (this.calls && (this.calls.t -= dt) <= 0) this.hush('The call fades')
    for (const c of this.ink) {
      c.left -= dt
      if (this.submerged && dist(j, c) < c.r && Math.abs(s.y - c.y) < 3) s.breath = Math.max(0.1, s.breath - dt * 2)
    }
    if (this.ink.length) this.ink = this.ink.filter((c) => c.left > 0)
    if (this.submerged && s.dying <= 0) for (const p of this.near) if (dist(j, p) < p.r) this.discover(p)
    if (this.waking) this.wake(this.waking)
    this.battle(dt)
    if (this.boss) this.tooth(this.boss, dt)
    this.work(dt)
  }
  private clear() {
    if (!this.near.length && !this.things.length && !this.boss && !this.grip && !this.pinned) return
    this.near = []
    this.things = []
    this.ink = []
    this.hole = undefined
    this.hold = this.grip = this.pinned = this.boss = this.fight = this.waking = null
    this.hush()
    this.next = 0
  }
  private discover(p: DeepSite) {
    const s = this.sim
    if (this.save.found.includes(p.id)) return
    this.save.found.push(p.id)
    s.life.herald(deepName(p), `Found · ${Math.round(-p.y)} m down`, 'secret')
    s.life.did('dive', p, { name: deepName(p), undersea: true })
    s.life.spill(p, { xp: 20 * s.j.level })
    if (p.kind === 'reef' && p.n === 5) s.brief('Bubbles are air. Breathe at a vent before you go deeper', 5)
  }
  // Lids, shells, stones and the ray, each tick
  private stir(o: Thing, dt: number) {
    const s = this.sim, d = dist(s.j, o), spent = o.state === 'spent'
    switch (o.kind) {
      case 'vent': case 'airbell':
        if (this.submerged && d < 2.2 && s.y - o.y < 5 && !s.water.line.under) this.air = true
        return
      case 'clam': {
        const up = !spent && this.agape(o)
        o.open = ease(o.open, up || spent ? 1 : 0, dt / 0.25)
        if (!spent) o.state = up ? 'ready' : 'busy'
        return
      }
      case 'conch': {
        if (spent || this.calls?.place === o.place && o.state === 'busy') return void (o.open = 1)
        // The stones glow one after another, then rest: that is the order to sound them in
        const beat = (s.time / 0.9) % 5, k = this.order(o.place).indexOf(o)
        o.open = beat >= k && beat < k + 1 ? Math.sin((beat - k) * Math.PI) : 0
        return
      }
      case 'ray':
        if (o.state === 'busy') {
          o.open = Math.min(1, o.open + dt / 0.7)
          if (o.open < 1) return
          o.state = 'spent'
          this.until.set(o, s.time + BACK.ray!)
          s.pulse('burst', 2.2, o, 0xd9c89a)
          if (this.submerged && d < 2.2 && s.y - o.y < HEIGHT) {
            s.combat.damage(14)
            s.brief('A stingray · watch for puffs of sand', 2)
          }
        } else if (o.state === 'ready' && this.submerged && d < 2.2 && s.y - o.y < HEIGHT) {
          o.state = 'busy'
          sound.play('hiss')
        }
        return
      case 'sungold':
        o.y = ease(o.y, this.bed(o) - (o.state === 'busy' ? BURIED : 0), dt * 1.6)
    }
    if (spent) o.open = Math.min(1, o.open + dt / 0.35)
  }
  private agape(o: Thing) {
    return (this.sim.time + Math.abs(o.x) * 0.37) % (CLAM_OPEN + CLAM_SHUT) < CLAM_OPEN
  }

  // ---- Hands ----
  private reach(): Thing | null {
    const s = this.sim, j = s.j
    if (!s.living || !s.diving || s.y > UNDER) return null
    let best: Thing | null = null, d = REACH
    for (const o of this.things) {
      if (o.state === 'spent' || !GRIP[o.kind] || s.y - this.bed(o) >= HEIGHT || (o.kind === 'conch' && o.state === 'busy')) continue
      const n = dist(j, o)
      if (n < d) (best = o), (d = n)
    }
    return best
  }
  prompt(): Pick<Prompt, 'label' | 'use'> | null {
    const o = this.reach()
    return o && this.ask(o)
  }
  /** The shut chests round here, for a click */
  coffers(): Coffer[] {
    const s = this.sim
    if (!s.living) return []
    return this.things
      .filter((o) => CHESTS.has(o.kind) && o.state !== 'spent')
      .map((o) => ({ x: o.x, z: o.z, y: this.bed(o), deep: true, near: () => this.reach() === o && dist(s.j, o) < REACH - 0.9, open: () => this.ask(o).use() }))
  }
  private ask(o: Thing): Pick<Prompt, 'label' | 'use'> {
    const site = this.placeOf(o)
    const no = o.kind === 'clam' && o.state === 'busy' ? 'Shut · wait until it opens'
      : o.kind === 'strongbox' && site && this.guarded(site) ? 'Its keepers still swim here'
        : o.kind === 'sungold' && o.state === 'busy' ? (o.place === COURT ? 'Something stirs · sound the three conches' : 'Buried · sound the three conches')
          : ''
    if (no) return { label: no, use: () => this.sim.brief(no, 1.6) }
    return { label: o.place === COURT && o.kind === 'sungold' ? 'Hold to open the bell' : ASK[o.kind]!, use: () => this.take(o) }
  }
  private take(o: Thing) {
    if (this.grip) return
    const i = this.sim.input
    // A tap on the touch prompt (no key down) or the toggle setting works on by itself; a held key must stay held
    this.grip = { o, t: 0, held: i.holding('interact') && !this.sim.settings.toggle }
    this.sim.reachT0 = this.sim.time
    this.sim.reachAt = o
  }
  private work(dt: number) {
    const s = this.sim, j = s.j, p = this.pinned, g = this.grip
    // a bite that kills: nothing ticks while he falls, so the hand is still "held" when he stands up at home
    if (p && dist(j, p) > 3) this.pinned = null
    else if (p) {
      const back = { x: p.x, z: p.z }
      s.confine(back, j, p.y)
      Object.assign(j, back)
      s.y = p.y
      s.vx = s.vz = s.vy = 0
      if ((p.left -= dt) <= 0 || s.dying > 0) this.pinned = null
    }
    if (!g) return void (this.hold = null)
    const { o } = g
    if (o.kind === 'clam' && o.state === 'busy') {
      this.grip = this.hold = null
      this.pinned = { x: j.x, z: j.z, y: s.y, left: 1.5 }
      s.combat.damage(10)
      sound.play('snap')
      return s.brief('The clam has your hand', 1.5)
    }
    if (this.reach() !== o || s.combat.mobs.length || s.dying > 0 || (g.held && !s.input.holding('interact'))) {
      this.grip = this.hold = null
      return
    }
    g.t += dt
    this.hold = { id: o.id, k: clamp(g.t / GRIP[o.kind]!) }
    if (this.hold.k < 1) return
    this.grip = this.hold = null
    if (o.kind === 'conch') this.sound(o)
    else this.pay(o)
  }
  private pay(o: Thing) {
    const s = this.sim, { life } = s, rng = s.combat.rng, al = life.al(o), info = { name: NAME[o.kind], undersea: true }
    if (o.state !== 'ready') return
    o.state = 'spent'
    if (BACK[o.kind]) (this.save.back ??= {})[o.id] = BACK[o.kind]!
    s.pulse('spark', 1.6, o, 0xf4ecff)
    const loot = LOOT[o.kind]
    if (!loot) {
      // Oysters and clams
      const site = this.placeOf(o), pearls = o.kind === 'clam' ? 2 : rng() < 0.7 ? 1 : 0, give: Record<string, number> = pearls ? { pearl: pearls } : { shell: 1 }
      if (o.kind === 'oyster' && items.breath_pearl && rng() < 0.08) give.breath_pearl = 1
      sound.play('pickup')
      life.spill(o, { give })
      for (let n = 0; n < pearls; n++) life.did('pearl', o, info)
      if (!pearls) life.did('gather', o, info)
      if (site?.kind === 'clam' && !site.n && site.site < 8) this.greatPearl(site.id)
      return
    }
    if (o.kind === 'sungold') this.save.open[o.id] = Math.round(s.time)
    sound.play('clear')
    const give = { ...loot.give }
    if (CHARMS.length && rng() < loot.charm) for (let n = 0; n < loot.charms; n++) add(give, CHARMS[Math.floor(rng() * CHARMS.length)])
    life.did('chest', o, { ...info, tier: loot.tier })
    life.spill(o, { al, give, rolls: loot.rolls, magicFind: loot.find, gold: loot.gold * (1 + al / 12), xp: Math.round(killXp(al, 'boss') * loot.xp) })
  }

  // ---- The conches ----
  /** The three stones of a place in the order they glow and must be sounded; the same every time */
  order(place: string): Thing[] {
    const stones = this.list(siteOf(place)).filter((o) => o.place === place && o.kind === 'conch'),
      turn = [...place].reduce((n, c) => n + c.charCodeAt(0), 0) % 6
    return stones.map((_, k) => stones[(turn + k * (turn < 3 ? 1 : 2)) % stones.length])
  }
  private sound(o: Thing) {
    const s = this.sim, order = this.order(o.place)
    if (this.calls && this.calls.place !== o.place) this.hush()
    const c = (this.calls ??= { place: o.place, n: 0, t: CONCH_TIME })
    sound.play('bell')
    s.pulse('wave', 4, o, 0x9fe8ff)
    if (order[c.n] !== o) return this.hush('Wrong stone · watch the order they glow in')
    o.state = 'busy'
    if (++c.n < order.length) return
    this.calls = null
    for (const x of order) x.state = 'spent'
    const chest = this.things.find((x) => x.place === o.place && x.kind === 'sungold')
    if (!chest) return
    if (o.place === COURT && SPECIES[OLD_TOOTH]) this.waking = { court: this.placeOf(o)!, bell: chest }
    else this.raise(chest)
  }
  private raise(o: Thing) {
    o.state = 'ready'
    this.sim.life.herald('The sand gives way', 'A sun-gold chest rises', 'secret')
    sound.play('clear')
  }
  private hush(why = '') {
    if (!this.calls) return
    for (const o of this.order(this.calls.place)) o.state = 'ready'
    this.calls = null
    if (why) this.sim.brief(why, 2)
  }

  // ---- Fights ----
  private battle(dt: number) {
    const s = this.sim, c = s.combat, j = s.j, f = this.fight
    if (!f) {
      if (!s.diving || s.y > UNDER || c.mobs.length || s.time < this.calm || s.dying > 0 || s.water.line.under) return
      for (const p of this.near) {
        if (dist(j, p) > 12 || !this.guarded(p)) continue
        const squad = SQUAD[this.squadAt(p)!], gate = creatureGate.check([squad])
        if (gate === 'failed') this.cleared.add(p.id)
        if (gate !== 'ready') continue
        this.begin(p, squad, SQUADS[squad].length)
        break
      }
      return
    }
    if (!f.foes.some((m) => c.mobs.includes(m))) {
      this.fight = null
      this.high = this.hidden = 0
      this.calm = s.time + 6
      if (f.site.id === COURT) return // tooth() closes that one
      if (f.foes.every((m) => m.hp <= 0)) {
        this.cleared.add(f.site.id)
        if (this.things.some((o) => o.place === f.site.id && o.kind === 'strongbox' && o.state === 'ready')) s.brief('The keepers are gone · the strongbox is yours', 2.6)
      }
      return
    }
    for (const [k, m] of f.foes.entries()) this.swim(m, f.home[k], dt)
    // The way out: up for air, or into the long grass. Measured from the swell, so a storm cannot keep resetting it
    this.high = !s.diving && s.y > s.surface(j) - 1.8 ? this.high + dt : 0
    const grass = this.near.some((p) => p.kind === 'maze' && dist(j, p) < p.r) && !c.live.some((m) => dist(m, j) < 4)
    this.hidden = grass ? this.hidden + dt : 0
    if (this.high > 5 || this.hidden > 2) (c as { disband?: () => void }).disband?.()
  }
  private begin(p: DeepSite, name: string, n: number) {
    const s = this.sim, c = s.combat
    c.start(name, n, p, 'optional', 'deep:' + p.id, s.landLevel(p))
    if (!c.mobs.length) return false
    const foes = [...c.mobs] as Swimmer[]
    for (const m of foes) m.y = this.floorAt(m) + 0.6
    this.fight = { site: p, foes, home: foes.map((m) => ({ x: m.x, z: m.z })) }
    return true
  }
  // Depth eases after yours at the species' own pace, so rising is a dodge; a moray goes back to its den after each strike
  private swim(m: Swimmer, home: Point, dt: number) {
    if (m.hp <= 0) return
    const s = this.sim, sp = SPECIES[m.name] as { swim?: number; speed?: number } | undefined, bed = this.floorAt(m)
    const top = sp?.speed === 0 ? bed + 2.2 : -1.5 // one that keeps to its den does not float up out of it
    m.y = Math.max(bed + 0.4, ease(m.y ?? bed + 0.6, clamp(s.y, bed + 0.5, Math.max(bed + 0.5, top)), dt * (sp?.swim ?? 2)))
    if (sp?.speed === 0 && !m.dash && m.wind <= 0) {
      const d = dist(m, home)
      if (d > 0.05) Object.assign(m, step(m, angle(m, home), Math.min(d, dt * 3)))
    }
    // The big ones have a body: it comes to rest beside you, not through you
    const room = m.boss ? 2.6 : m.name === 'Tiburón' ? 1.9 : 0, near = dist(m, s.j)
    if (near < room && !m.dash) {
      const to = step(m, near > 0.05 ? angle(s.j, m) : m.yaw + Math.PI, Math.min(room - near, dt * 5))
      if (s.shove(m, to)) Object.assign(m, to)
    }
    if (m.name === 'Pulpo' && m.hp < m.max / 2 && !this.inked.has(m)) {
      this.inked.add(m)
      this.ink.push({ x: m.x, z: m.z, y: m.y, r: 4, left: 5, total: 5 })
      s.brief('Ink · swim clear of it', 1.8)
      sound.play('hiss')
      const to = step(m, angle(s.j, m), 5)
      if (s.shove(m, to)) Object.assign(m, to)
      m.timer = Math.max(m.timer, 2)
      m.wind = 0
    }
  }

  // ---- The Old Tooth ----
  private wake({ court, bell }: { court: DeepSite; bell: Thing }) {
    const s = this.sim, gate = creatureGate.check([OLD_TOOTH])
    if (gate === 'loading' || s.combat.mobs.length) return
    this.waking = null
    if (gate === 'failed') return this.raise(bell)
    // The picúa it called lengthen its record, which would then be read back as nobody's: keep the shark's own wounds
    const rec = s.j.fights?.['deep:' + court.id]
    if (rec) rec.length = 1
    if (!this.begin(court, OLD_TOOTH, 1)) return
    const mob = this.fight!.foes[0]
    mob.claimed = true // it leaves no body
    mob.phase = 3 // its stages are here; combat's own second wind is a swordsman's
    this.sweep = 5
    this.boss = { x: mob.x, z: mob.z, y: mob.y!, yaw: mob.yaw, phase: 1, act: 'circle', t: 0, scars: 0, silt: 0, mob, bell }
    s.life.herald(OLD_TOOTH, 'It was a shark before they hung a bell on it', 'danger', 4.5)
    sound.play('bell')
  }
  private tooth(b: OldTooth, dt: number) {
    const s = this.sim, c = s.combat, m = b.mob as Swimmer, act = b.act
    b.t += dt
    if (act === 'freed') {
      // The chain is off: it turns for the open sea and the dark takes it; the bell sinks where it broke
      const out = this.fight?.site ?? this.near.find((p) => p.id === COURT)
      if (out) b.yaw += Math.atan2(Math.sin(out.yaw + tau / 4 - b.yaw), Math.cos(out.yaw + tau / 4 - b.yaw)) * clamp(dt * 1.5)
      if (b.t > 1.9) Object.assign(b, step(b, b.yaw, dt * Math.min(9, 1 + (b.t - 1.9) * 3))) // it thrashes where it is until the chain gives
      b.y = ease(b.y, PLAIN + 2.5, dt)
      b.silt = Math.max(0, b.silt - dt * 0.5)
      if (b.t > 8) (b.act = 'gone'), (b.t = 0)
      return
    }
    if (act === 'gone') return
    if (m.hp <= 0) return this.free(b)
    if (!c.mobs.includes(m)) {
      // You left it, or fell: the court is as it was, and the shark keeps its wounds (journey.fights)
      this.boss = null
      for (const o of this.order(COURT)) (o.state = 'ready'), (o.open = 0)
      return
    }
    Object.assign(b, { x: m.x, z: m.z, y: m.y ?? b.y, yaw: m.yaw })
    const share = m.hp / m.max
    if (b.phase === 1 && share < 0.6) {
      b.phase = 2
      this.sweep = 0
      s.brief('The bell tolls for company', 2.4)
      if (SPECIES['Picúa'])
        for (const k of [-1, 1]) {
          const at = step(m, m.yaw + k * 2, 4), add = c.foe('Picúa', k + 2, at, c.al) as Swimmer
          add.y = b.y
          c.mobs.push(add)
          this.fight?.foes.push(add)
          this.fight?.home.push(at)
        }
    }
    if (b.phase === 2 && share < 0.3) {
      b.phase = 3
      s.brief('Silt rises · watch the scars', 2.4)
    }
    b.silt = ease(b.silt, b.phase === 3 ? 1 : 0, dt * 0.6)
    b.scars = b.phase === 3 && m.wind > 0 && m.windMax ? clamp(1 - m.wind / m.windMax) : Math.max(0, b.scars - dt * 2)
    // The chain sweep: it hangs still and swings the bell round, a ring to swim out of
    this.sweep -= dt
    if (b.phase > 1 && this.sweep <= 0 && m.wind <= 0 && !m.dash && m.stun <= 0) {
      this.sweep = 9
      c.mark(m, 6, 1.4, m, 0xb08d57, 1)
      c.held.push({ m, x: m.x, z: m.z, left: 1.4 })
      m.timer = Math.max(m.timer, 1.9)
      sound.play('bell')
    }
    if (m.dash) {
      if (act !== 'charge') m.dash = { dir: m.dash.dir, left: 1, total: 1, v: 16 } // past you and on, into whatever stands behind
      else {
        const stone = courtStones(this.fight!.site).find((q) => dist(q, m) < 1.7)
        if (stone) {
          m.dash = undefined
          m.stun = m.staggered = 3
          s.pulse('burst', 4, stone, 0xd9c89a)
          s.shake = Math.max(s.shake, 0.3)
          sound.play('burst')
          s.brief('It struck the stone · now!', 1.8)
        }
      }
    }
    const now: OldTooth['act'] = m.stun > 0.65 ? 'stunned' : m.dash ? 'charge' : m.wind > 0 ? 'toll' : this.sweep > 9 - 1.4 ? 'sweep' : 'circle'
    if (now === act) return
    b.act = now
    b.t = 0
    if (now === 'toll') sound.play('bell')
  }
  private free(b: OldTooth) {
    const s = this.sim, court = this.fight?.site ?? deepSites(4).find((p) => p.id === COURT)!
    b.act = 'freed'
    b.t = b.scars = 0
    if (!this.save.found.includes(FREED)) this.save.found.push(FREED)
    this.cleared.add(COURT)
    // The bell comes down where the chain broke, inside the court and clear of its stones
    const at = dist(b, court) < 4 ? b : step(court, angle(court, b), 3.5)
    Object.assign(b.bell, { x: at.x, z: at.z, y: Math.max(b.y, this.floorAt(at)), state: 'ready' })
    this.beds.set(b.bell, this.floorAt(at))
    s.life.herald('The chain breaks', 'The Old Tooth swims free, and the bell is yours', 'secret', 4.5)
    s.pulse('burst', 6, b, 0xb08d57)
    sound.play('clear')
    s.persist()
  }

  // ---- Markers ----
  pins(r: number, site?: number): DeepPin[] {
    const s = this.sim, j = s.j, out: DeepPin[] = []
    if (!s.living) return out
    const near = site === undefined, id = site ?? nearSite(j).id
    if (near && !deepStep(id)) return out // never stall a tick for the search
    const { found } = this.kept, list = this.list(id)
    const pin = (o: Point & { id: string }, y: number, kind: PinKind, name: string, state: Pin['state'], color?: string) =>
      out.push({ x: o.x, z: o.z, id: 'deep:' + o.id, kind, label: `${name} · ${Math.round(-y)} m`, state, color, site: id, depth: -y })
    for (const p of deepSites(id)) {
      if (near ? dist(j, p) > r : !found.includes(p.id)) continue
      const left = list.some((o) => o.place === p.id && o.state !== 'spent' && (CHEST.includes(o.kind) || o.kind === 'clam'))
      pin(p, p.y, PIN[p.kind], deepName(p), this.fight?.site === p ? 'live' : left || !found.includes(p.id) ? 'ready' : 'spent')
    }
    if (near)
      for (const o of this.things)
        if (o.state !== 'spent' && GRIP[o.kind] && o.kind !== 'conch' && (o.kind !== 'sungold' || o.state === 'ready') && dist(j, o) < Math.min(45, r))
          pin(o, this.bed(o), CHEST.includes(o.kind) ? 'chest' : 'pearl', NAME[o.kind], 'ready', o.kind === 'sungold' ? '#ffd45e' : undefined)
    return out
  }
}
