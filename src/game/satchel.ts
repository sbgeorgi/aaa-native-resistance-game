// 0.26 The action bar on keys 1-4 (Simulation.satchel): castable charms and supplies that run out. A charm is a stack item in
// j.inventory (catalog `items`, kind 'Charm'); j.bar names what each key holds. Tidecall, Sunburst and Storm stay on their own keys
import { items, vessels, type Action } from './catalog'
import type { Mob } from './combat'
import { flight } from './scars'
import { add, consume, maxHp } from './journey'
import type { Simulation } from './simulation'
import { sound } from './sound'
import { angle, clamp, delta, dist, step, type Point } from './world'

export const CHARM_IDS = ['fire_gourd', 'thunder_conch', 'storm_glass', 'glass_ward', 'smoke_bundle', 'snare_vine', 'caiman_whistle', 'breath_pearl'] as const
export type CharmId = (typeof CHARM_IDS)[number]
/** What the bar takes besides charms */
export const SUPPLIES = ['salve', 'tonic', 'bread', 'guava', 'reef_fish', 'leaf', 'pearl'] as const
export const BAR = ['salve', 'fire_gourd', 'thunder_conch', 'glass_ward']
/** cd: seconds until this charm can be used again. sea: it works while swimming, diving or sailing */
export const CHARMS: Record<CharmId, { cd: number; sea: boolean; text: string }> = {
  fire_gourd: { cd: 5, sea: false, text: 'Throw it: a 4 m burst of fire that burns for 4 s.' },
  thunder_conch: { cd: 14, sea: true, text: 'Its note stuns every foe within 7 m.' },
  storm_glass: { cd: 20, sea: true, text: 'Calls five bolts on the nearest foes.' },
  glass_ward: { cd: 18, sea: true, text: 'A shell of sea glass takes the next blows for 8 s.' },
  smoke_bundle: { cd: 20, sea: false, text: 'Foes in the smoke lose you and strike at air.' },
  snare_vine: { cd: 14, sea: false, text: 'Vines hold and wound foes within 5 m.' },
  caiman_whistle: { cd: 30, sea: true, text: 'A caiman answers and hunts beside you for 14 s.' },
  breath_pearl: { cd: 10, sea: true, text: 'Fills your breath and lets you hold it 30 s longer.' },
}
/** One key as the HUD draws it. left/of: cooldown seconds. id is '' for an empty key */
export type SlotView = { id: string; name: string; n: number; left: number; of: number; usable: boolean }

const SHARED = 0.5 // seconds between any two uses
const LAST = 4 // seconds the fire, the smoke and the vines stay
const WARD = 0.35 // of maximum life (of the hull, on a deck)
// key press to effect; the gourd's flight comes on top
const WIND: Record<CharmId, number> = { fire_gourd: 0.16, thunder_conch: 0.2, storm_glass: 0.2, glass_ward: 0.1, smoke_bundle: 0.14, snare_vine: 0.2, caiman_whistle: 0.2, breath_pearl: 0.1 }
// what is still seen after the effect ends
const AFTER: Record<CharmId, number> = { fire_gourd: LAST + 0.8, thunder_conch: 2.2, storm_glass: 2.1, glass_ward: 8, smoke_bundle: LAST + 1.4, snare_vine: LAST + 0.7, caiman_whistle: 0.8, breath_pearl: 1.8 }

/** A cast in the world; spell-view.ts draws it. Seconds since the key press: t, `hit` when it lands, `end` when nothing is left, `broke` when the ward shattered */
export type Spell = Point & { n: number; id: CharmId; t: number; hit: number; end: number; y: number; r: number; from: Point & { y: number }; target?: Mob; step: number; bolts: (Point & { y: number; t: number })[]; broke: number }
/** lunge: seconds until its bite lands (0: not biting) */
export type Caiman = Point & { y: number; yaw: number; speed: number; left: number; age: number; wait: number; lunge: number; prey?: Mob }

export class Satchel {
  used = 0
  /** What is happening in the world now */
  spells: Spell[] = []
  ally: Caiman | null = null
  /** What the glass ward can still take, 0-1 */
  glass = 0
  /** Seconds a breath pearl adds to maxBreath until you surface */
  get breathBonus() {
    return this.sim.deep.bonus
  }
  set breathBonus(n: number) {
    this.sim.deep.bonus = n
  }
  private cool: Partial<Record<CharmId, number>> = {}
  private shared = 0
  private life = 0 // hp (or hull) at the last look, to see what a blow took
  private deck = -1 // whose life that was: the hero's (-1) or a hull's (j.aboard)
  private blind = new Set<Mob>() // smoked foes whose next strike goes wide
  private was: (Point & { cave: number; time: number }) | null = null
  constructor(protected readonly sim: Simulation) {}
  get view(): SlotView[] {
    const { j } = this.sim
    return j.bar.map((id) => {
      if (!id) return { id, name: '', n: 0, left: 0, of: 0, usable: false }
      const charm = CHARMS[id as CharmId] as (typeof CHARMS)[CharmId] | undefined, own = this.cool[id as CharmId] ?? 0, n = j.inventory[id] ?? 0,
        left = Math.max(own, this.shared)
      return { id, name: items[id]?.name ?? id, n, left, of: own >= this.shared && charm ? charm.cd : SHARED, usable: n > 0 && left <= 0 && (!charm || charm.sea || !this.sim.atSea) }
    })
  }
  private no(why: string) {
    this.sim.brief(why, 1.1)
    return false
  }
  /** Key 1-4 pressed (slot 0-3): spends one of the stack and casts it */
  use(slot: number) {
    const s = this.sim, j = s.j, id = j.bar[slot]
    if (s.paused || s.dying > 0 || s.drowning || this.shared > 0) return false
    if (!id) return this.no(`Key ${s.key(`slot${slot + 1}` as Action)} is empty · put a charm on it`)
    const { name } = items[id], n = j.inventory[id] ?? 0, charm = id as CharmId
    if (!n) return this.no(`${name} · none left`)
    if (!CHARMS[charm]) {
      const hp = j.hp
      if (!consume(j, id)) return this.no((items[id].heal ?? 0) > 0 ? 'Full vitality' : 'Full spirit')
      j.hp = Math.min(maxHp(j), j.hp + ((j.hp - hp) * s.combat.gear().stats.healInc) / 100) // as the Eat key heals
      s.pulse('spark', 1.5)
      sound.play('select')
    } else {
      const left = this.cool[charm] ?? 0
      if (left > 0) return this.no(`${name} · ready in ${Math.ceil(left)} s`)
      if (!CHARMS[charm].sea && s.atSea) return this.no(`${name} · only on dry land`)
      if (!this.cast(charm)) return false
      add(j.inventory, id, -1)
      this.cool[charm] = CHARMS[charm].cd
      this.used++ // charms only: contracts count it
      s.combat.strike = 1 // the casting arm
    }
    this.shared = SHARED
    if (n === 1) s.brief(`${name} · that was the last one`, 1.4)
    s.persist()
    return true
  }
  /** Put an item on a key; the same item leaves its old key */
  assign(slot: number, id: string) {
    const { bar } = this.sim.j, old = bar.indexOf(id)
    if (!(slot in bar) || (id && !(CHARM_IDS as readonly string[]).includes(id) && !(SUPPLIES as readonly string[]).includes(id))) return
    if (id && old >= 0) bar[old] = bar[slot]
    bar[slot] = id
    this.sim.persist()
  }
  // The nearest foe within r, one in the fight before one that idles; cone: only those near where you look
  private foe(r: number, cone = Math.PI, skip?: Mob) {
    const s = this.sim, j = s.j,
      pick = (list: Mob[], arc: number) =>
        list.filter((m) => m !== skip && dist(m, j) < r && Math.abs(delta(j.yaw, angle(j, m))) <= arc && !s.blocked(j, m, false)).sort((a, b) => (dist(a, j) - (a === s.combat.focus ? .5 : 0)) - (dist(b, j) - (b === s.combat.focus ? .5 : 0)))[0] as Mob | undefined
    return pick(s.combat.live, s.combat.lock ? Math.PI : cone) ?? pick(s.packs.idle, cone)
  }
  private reach(id: 'storm_glass' | 'thunder_conch') {
    const deck = this.sim.sailing // hulls fight tens of metres apart
    return id === 'storm_glass' ? (deck ? 60 : 16) : deck ? 34 : 7
  }
  private height(p: Point) {
    const s = this.sim
    return s.sailing ? s.surface(p) : s.swimming ? (s.diving ? Math.max(s.y, s.floor(p)) : s.surface(p)) : Math.max(-0.35, s.footing(p, s.y + 1))
  }
  // The gourd bursts on what is in its way: the same bow spell-view draws, from the hand to where it was meant to land
  private stop(sp: Spell) {
    const s = this.sim, a = sp.from, far = dist(a, sp)
    sp.y = this.height(sp)
    const t = flight(s, a.x, a.y + 1.5, a.z, sp.x, sp.y + 0.3, sp.z, 0.9 + far * 0.11)
    if (t >= 1) return
    const f = Math.max(0, t - 0.15 / far)
    sp.x = a.x + (sp.x - a.x) * f
    sp.z = a.z + (sp.z - a.z) * f
    sp.y = this.height(sp)
  }
  // Starts a charm, or says why not and leaves the stack alone
  private cast(id: CharmId) {
    const s = this.sim, j = s.j, wind = WIND[id], from = { x: j.x, z: j.z, y: s.y }
    const sp: Spell = { x: j.x, z: j.z, y: this.height(j), n: this.used + 1, id, t: 0, hit: wind, end: wind + AFTER[id], r: 5, from, step: 0, bolts: [], broke: -1 }
    if (id === 'fire_gourd') {
      sp.r = 4
      sp.target = this.foe(16, 0.9)
      const to = sp.target ?? step(j, j.yaw, 9)
      Object.assign(sp, { x: to.x, z: to.z })
      if (!sp.target) s.confine(sp, undefined, this.height(sp))
      this.stop(sp)
      s.facing = angle(j, sp)
      sp.hit += clamp(dist(j, sp) / 22, 0.2, 0.6)
      sp.end = sp.hit + AFTER[id]
      sound.play('slash')
    } else if (id === 'storm_glass' || id === 'thunder_conch') {
      sp.r = this.reach(id)
      if (!this.foe(sp.r)) return this.no('No foe near enough')
      sound.play(id === 'storm_glass' ? 'cast' : 'bell')
    } else if (id === 'breath_pearl') {
      if (this.breathBonus && s.breath > s.maxBreath - 1) return this.no('Your lungs are full')
      sound.play('water')
    } else sound.play(id === 'glass_ward' ? 'clink' : id === 'smoke_bundle' ? 'hiss' : id === 'snare_vine' ? 'chop' : 'select')
    this.spells.push(sp)
    return true
  }
  update(dt: number) {
    const s = this.sim, j = s.j, was = this.was
    // A defeat, a cave door or a warp leaves every cast behind
    if (was && (j.cave !== was.cave || s.time - was.time > 0.5 || dist(j, was) > 60)) {
      this.spells = []
      this.ally = null
      this.glass = this.breathBonus = 0
      this.blind.clear()
    }
    this.was = { x: j.x, z: j.z, cave: j.cave, time: s.time }
    this.shared = Math.max(0, this.shared - dt)
    for (const id of CHARM_IDS) if (this.cool[id]) this.cool[id] = Math.max(0, this.cool[id]! - dt)
    s.combat.linger(dt)
    for (const sp of this.spells) {
      sp.t += dt
      this[sp.id](sp, dt)
    }
    if (this.spells.some((sp) => sp.t >= sp.end)) this.spells = this.spells.filter((sp) => sp.t < sp.end)
    if (this.blind.size) this.astray()
    if (this.ally) this.hunt(this.ally, dt)
  }
  // Runs f(k) for each beat k that is due: the first at the hit, then one every `gap` seconds
  private beats(sp: Spell, gap: number, count: number, f: (k: number) => void) {
    while (sp.step < count && sp.t >= sp.hit + sp.step * gap - 1e-6) f(sp.step++)
  }
  private fire_gourd(sp: Spell) {
    const s = this.sim, c = s.combat, q = sp.target
    if (!sp.step && q && q.hp > 0) Object.assign(sp, { x: q.x, z: q.z })
    if (!sp.step) this.stop(sp)
    const wet = !s.below && s.floor(sp) < -0.3
    this.beats(sp, 0.8, wet ? 1 : 6, (k) => {
      if (k) return void c.blast(sp, sp.r, 0.3, { knock: 0 })
      sp.y = this.height(sp)
      if (wet) sp.end = sp.hit + 0.9 // the sea puts it out
      s.pulse('burst', sp.r, sp, 0xff7a26)
      s.shake = Math.max(s.shake, 0.3)
      sound.play('burst')
      sound.play('crash')
      c.blast(sp, sp.r, 2.2, { knock: 5, burn: 2 })
      s.props.strike(sp, sp.r)
      this.told()
    })
  }
  private thunder_conch(sp: Spell) {
    const s = this.sim
    this.beats(sp, 1, 1, () => {
      Object.assign(sp, { x: s.j.x, z: s.j.z, y: this.height(s.j) })
      s.pulse('wave', sp.r, s.j, 0x9fe8ff)
      s.shake = Math.max(s.shake, 0.4)
      sound.play('burst')
      s.combat.blast(sp, sp.r, 0.8, { stun: 2.2, knock: 4 })
      this.told()
    })
  }
  private storm_glass(sp: Spell) {
    const s = this.sim, c = s.combat
    this.beats(sp, 0.35, 5, (k) => {
      if (!k && !c.live.length) s.packs.rouse(sp.r)
      const live = c.live.filter((m) => dist(m, s.j) < sp.r + 4).sort((a, b) => dist(a, s.j) - dist(b, s.j)),
        m = live.find((o) => o !== sp.target) ?? live[0] // it jumps, and comes back when no one else stands
      if (!m) return
      sp.target = m
      sp.bolts.push({ x: m.x, z: m.z, y: this.height(m), t: sp.t })
      s.pulse('spark', 2.2, m, 0x9fc4ff)
      s.shake = Math.max(s.shake, 0.16)
      sound.play(k % 2 ? 'report' : 'burst')
      c.smite(m, 0.95, s.j, { knock: 3, stun: 0.3 })
      if (!k) this.told()
    })
  }
  private pool() {
    const { j, sailing } = this.sim
    return WARD * (sailing ? vessels[j.aboard].hull + 100 * j.ship.tiers[0] : maxHp(j))
  }
  // Combat's shield lets a quarter of a blow through: that quarter is given back here, and the whole blow is taken off the glass
  private glass_ward(sp: Spell, dt: number) {
    const s = this.sim, j = s.j, c = s.combat, at = s.sailing ? 'hull' : 'hp'
    Object.assign(sp, { x: j.x, z: j.z, y: s.y })
    if (sp.t < sp.hit || sp.broke >= 0) return
    if (!sp.step++) {
      this.glass = 1
      s.pulse('spark', 2, j, 0x8ff5e4)
      this.told()
    }
    const deck = s.sailing ? j.aboard : -1
    if (sp.step === 1 || deck !== this.deck) { // stepping on or off a deck is not a blow
      this.deck = deck
      this.life = j[at]
      sp.step = 2
    }
    const lost = this.life - j[at]
    if (lost > 0) {
      j[at] += lost
      this.glass -= (lost * 4) / this.pool()
      s.pulse('spark', 1.3, j, 0x8ff5e4)
      sound.play('clink')
    }
    this.life = j[at]
    const left = sp.hit + AFTER.glass_ward - sp.t
    if (this.glass > 0 && left > dt) {
      c.shield = Math.max(c.shield, left)
      return
    }
    this.glass = 0
    if (c.shield <= left + 0.1) c.shield = 0 // a longer shield of your own stays
    sp.broke = sp.t
    sp.end = sp.t + 0.9
    s.pulse('burst', 1.9, j, 0x8ff5e4)
    sound.play('crash')
    c.blast(j, 4.5, 1.4, { knock: 6 })
  }
  private smoke_bundle(sp: Spell) {
    const s = this.sim, c = s.combat
    if (sp.t < sp.hit || sp.step > 1) return
    if (!sp.step) {
      sp.step = 1
      sound.play('burst')
      s.pulse('step', 3)
      this.told()
    }
    if (sp.t < sp.hit + LAST) {
      for (const m of c.mobs) {
        if (m.hp <= 0 || m.boat || dist(m, sp) > sp.r) continue
        this.blind.add(m)
        m.wind = 0
        m.dash = undefined
        m.timer = Math.max(m.timer, 0.45)
        if (!m.boss) m.stun = Math.max(m.stun, 0.25) // coughing; short of the 0.65 that counts as reeling
      }
      if (c.volleys.some((v) => this.blind.has(v.from))) c.volleys = c.volleys.filter((v) => !this.blind.has(v.from))
      return
    }
    sp.step = 2
    // The way out: a pack that lost you in the smoke gives up, as it does at its leash
    if (c.pack && c.live.length && c.live.every((m) => this.blind.has(m) && dist(m, s.j) > 13)) {
      c.mobs = []
      c.lock = false
      s.packs.released()
      s.brief('They lost you in the smoke', 1.8)
    }
  }
  // A smoked foe's next strike is aimed where you are not
  private astray() {
    const s = this.sim, { mobs } = s.combat
    for (const m of this.blind) {
      if (m.hp <= 0 || !mobs.includes(m)) this.blind.delete(m)
      else if (m.dash) {
        // a beast's lunge: past you, or at nothing when it stands too close to pass
        if (dist(m, s.j) < 3) m.dash = undefined
        else m.dash.dir = angle(m, s.j) + (m.index % 2 ? 1 : -1)
        this.blind.delete(m)
      } else if (m.wind > 0) {
        m.heavy = false // a slam has no direction to miss in
        m.intent = angle(m, s.j) + 2.4
      } else if (m.action > 0.9) this.blind.delete(m) // it has struck
    }
  }
  private snare_vine(sp: Spell) {
    const s = this.sim
    this.beats(sp, 0.8, 5, (k) => {
      s.combat.blast(sp, sp.r, k ? 0.55 : 0.9, { root: sp.hit + LAST - sp.t, knock: k ? 0 : 1 })
      if (k) return
      s.pulse('burst', 1.8, sp, 0x8fd05a)
      sound.play('chop')
      this.told()
    })
  }
  private caiman_whistle(sp: Spell) {
    const s = this.sim
    this.beats(sp, 1, 1, () => {
      const at = step(s.j, s.facing + 2.5, s.sailing ? 9 : 5)
      s.confine(at, undefined, this.height(at))
      this.ally = { ...at, y: this.height(at), yaw: angle(at, s.j), speed: 0, left: 14, age: 0, wait: 0, lunge: 0 }
      s.pulse(s.atSea ? 'spray' : 'step', 2, at)
      sound.play('growl')
      this.told()
    })
  }
  private breath_pearl(sp: Spell) {
    const s = this.sim
    Object.assign(sp, { x: s.j.x, z: s.j.z, y: s.y })
    this.beats(sp, 1, 1, () => {
      s.deep.gulp(30)
      sound.play('clear')
      this.told()
    })
  }
  // A charm counts as a skill for gear that answers one
  private told() {
    const c = this.sim.combat
    c.last.skill = this.sim.time
    c.event('skill')
  }
  // The caiman: heels beside you, runs down the nearest foe in the fight, bites, and slips away when its time is up
  private hunt(a: Caiman, dt: number) {
    const s = this.sim, j = s.j, c = s.combat
    a.age += dt
    if ((a.left -= dt) <= 0) {
      s.pulse(s.atSea ? 'spray' : 'step', 2, a)
      this.ally = null
      return
    }
    if (dist(a, j) > 45) { // you outran it: it comes up beside you
      const at = step(j, s.facing + 2.5, 5)
      a.y = this.height(at)
      s.confine(at, undefined, a.y)
      Object.assign(a, { x: at.x, z: at.z })
    }
    if (!a.prey || a.prey.hp <= 0 || !c.mobs.includes(a.prey) || a.lunge <= 0)
      a.prey = c.live.filter((m) => dist(m, j) < (s.sailing ? 60 : 24)).sort((u, v) => dist(u, a) - dist(v, a))[0]
    const q = a.prey, goal = q ?? step(j, s.facing + 2.3, s.sailing ? 7 : 2.6), d = dist(a, goal), reach = q ? (q.boat ? 3.4 : 1.6) : 0.5, turn = angle(a, goal),
      deep = !s.below && s.floor(a) < -0.6
    a.speed = d > reach ? (q ? 8 : Math.min(9, 1 + d * 1.6)) : 0
    if (d > 0.3) a.yaw += delta(a.yaw, q || a.speed ? turn : s.facing) * clamp(dt * 9)
    if (a.speed) {
      const to = step(a, turn, Math.min(d - reach + 0.05, a.speed * dt))
      s.confine(to, a, a.y) // the whole way, at its own height
      Object.assign(a, { x: to.x, z: to.z })
    }
    a.y = deep ? (s.diving ? Math.max(s.y, s.floor(a)) : s.surface(a) - 0.22) : s.footing(a, a.y)
    a.wait -= dt
    if (a.lunge > 0) {
      if ((a.lunge -= dt) > 0) return
      a.lunge = 0
      if (!q || dist(a, q) > reach + 1.2) return
      sound.play('snap')
      c.smite(q, 0.42, a, { knock: 1, stun: 0.3 })
    } else if (q && a.wait <= 0 && d < reach + 0.4) {
      a.lunge = 0.28
      a.wait = 1.15
    }
  }
}
