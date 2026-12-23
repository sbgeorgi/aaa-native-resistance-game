// Fishing: cast, read the float, strike, and fight a fish that has its own strength, breath and temper. The line is a real limit:
// it parts under too much load, and a hook falls out of a slack one. From any boat, a pier or a shore. No three.js here.
import { add, xp } from '../journey'
import { sound } from '../sound'
import { angle, clamp, dist, mix, place, step, type Point } from '../world'
import { FISHES, fishById, fishLength, LEGENDS, weigh, type Fish, type Habitat, type Legend } from './species'
import type { Waters } from './waters'

export type Phase = 'idle' | 'ready' | 'aim' | 'fly' | 'wait' | 'take' | 'fight' | 'landed' | 'lost'
export type Mood = 'run' | 'dive' | 'leap' | 'circle' | 'spent'
export type Hooked = {
  fish: Fish; legend?: Legend; kg: number; long: number
  /** Metres of line out, bearing off the angler's facing, metres down, breath left 0..1 */
  out: number; off: number; deep: number; breath: number
  mood: Mood; moodT: number; side: -1 | 1
  /** Load on the line, 1 parts it; seconds over the red; seconds slack */
  load: number; strain: number; slack: number
  /** Height over the water while it leaps */
  high: number
  known: boolean
}
export type Shoal = Point & { r: number; habitat: Habitat; site: number; seed: number }
export type Catch = { fish: Fish; legend?: Legend; kg: number; long: number; record: boolean; first: boolean; t: number }

const WAIT_AT = [4, 11] as const
export class Angling {
  phase: Phase = 'idle'
  /** 0..1 while the cast is held */
  power = 0
  float: Point & { y: number } = { x: 0, z: 0, y: 0 }
  from: Point = { x: 0, z: 0 }
  /** Seconds in this phase */
  t = 0
  /** How far the float is pulled under, 0..1 */
  dip = 0
  hooked: Hooked | null = null
  last: Catch | null = null
  shoal: Shoal | null = null
  yaw = 0
  lean = 0
  reeling = false
  why = ''
  private bite = 0
  private nibble = 0
  private swing = 0
  private near: Shoal[] = []
  private nearAt = -9
  constructor(private readonly w: Waters) {}

  private get s() {
    return this.w.sim
  }
  get active() {
    return this.phase !== 'idle'
  }
  /** Feet stay put and the boat drifts */
  get rooted() {
    return this.phase !== 'idle' && this.phase !== 'ready' && this.phase !== 'landed'
  }
  /** Kilograms the line holds */
  get line() {
    return 8 + 0.9 * this.w.level('angling') + (this.s.j.ship.tiers[2] ?? 0) * 1.5
  }
  /** Fish gather here: slow drifting shoals a boat can see by the birds over them */
  shoals(): Shoal[] {
    const s = this.s, site = s.location
    if (s.time - this.nearAt < 2) return this.near
    this.nearAt = s.time
    this.near = []
    if (site >= 8 || s.below) return this.near
    const day = Math.floor(s.time / 420)
    for (let k = 0; k < 6; k++) {
      const seed = site * 31 + k * 7 + day * 13, a = (Math.sin(seed * 12.9898) * 43758.5453) % 1, b = (Math.sin(seed * 78.233) * 12543.123) % 1
      const u = (k - 2.5) * 46 + a * 22 + Math.sin(s.time * 0.021 + k) * 9, v = -24 - 26 * (k % 3) - Math.abs(b) * 46 + Math.cos(s.time * 0.017 + k * 2) * 7
      const p = place(site, u, v), depth = -s.floor(p)
      if (depth < 1.4) continue
      this.near.push({ ...p, r: 9 + Math.abs(b) * 5, site, seed, habitat: depth < 4.5 ? 'flat' : depth < 12.5 ? 'reef' : 'open' })
    }
    return this.near
  }
  private water(p: Point) {
    return -this.s.floor(p)
  }
  /** Where a line could go from here, or why not */
  ready(): { ok: boolean; why?: string } {
    const s = this.s
    if (s.below || s.drowning || s.swimming || s.inBattle || s.dying > 0 || this.w.regatta.run || s.task?.kind === 'race' || s.task?.kind === 'cast') return { ok: false }
    if (s.sailing) {
      const d = this.water(s.j)
      return d < 1.2 ? { ok: false } : Math.abs(s.sailSpeed) > 1.75 ? { ok: false, why: 'Ease off before casting' } : { ok: true }
    }
    return { ok: s.air < 0.1 && [8, 13, 18].some((d) => this.water(step(s.j, s.j.yaw, d)) > 1.2) && s.y < 6 }
  }
  start() {
    this.phase = 'ready'
    this.t = 0
    this.last = null
    this.why = ''
    this.yaw = this.s.sailing ? this.s.boatYaw + 0.75 : this.s.j.yaw
  }
  stop() {
    this.phase = 'idle'
    this.hooked = null
    this.power = this.dip = 0
    this.s.marine.hook = null
  }
  private end(why: string) {
    const s = this.s
    this.phase = 'lost'
    this.t = 0
    this.why = why
    s.marine.hook = null
    s.brief(why, 2.4)
    sound.play('water')
    s.pulse('spray', 1.4, this.float, 0xb7eedd)
  }
  /** What the water here can give, weighted by hour, depth, shoal and skill */
  private pick(at: Point): { fish: Fish; kg: number; legend?: Legend } {
    const s = this.s, depth = this.water(at), h = s.j.hour, low = h < 7.5 || (h > 16.5 && h < 19.5), dark = h >= 19.5 || h < 5.5, site = s.location
    const habitat: Habitat = this.shoal?.habitat ?? (depth < 4.5 ? 'flat' : depth < 12.5 ? 'reef' : 'open'), lvl = this.w.level('angling')
    const save = this.w.save, legend = LEGENDS.find((l) => l.site === site && !save.legends.includes(l.id) && lvl >= l.level)
    if (legend && this.shoal && Math.random() < (this.w.perk('old_waters') ? 0.22 : 0.12)) return { fish: fishById(legend.fish)!, kg: legend.kg, legend }
    const pool = FISHES.map((f) => {
      let n = [10, 6, 2.6, 0.7][f.rarity] * (f.rarity > 1 ? 1 + lvl * 0.05 : 1) * (f.rarity > 1 && this.w.perk('old_waters') ? 1.5 : 1)
      if (depth < f.depth[0] * 0.8 || depth > f.depth[1] * 1.25) n *= 0.04
      n *= f.where.includes(habitat) ? 1.6 : 0.25
      if (f.hours === 'dusk') n *= low ? 2.4 : 0.45
      if (f.hours === 'day' && dark) n *= 0.2
      if (this.shoal && f.rarity > 0) n *= 1.7
      if (f.rarity === 3 && lvl < 8) n *= 0.15
      return { f, n }
    })
    let r = Math.random() * pool.reduce((a, b) => a + b.n, 0), f = pool[0].f
    for (const o of pool) if ((r -= o.n) <= 0) { f = o.f; break }
    // most are ordinary, a few are not: a long tail toward the record
    const u = Math.random(), big = (Math.random() ** 3.2) * (this.shoal ? 1 : 0.7)
    const kg = u < 0.55 ? mix(f.kg[0], f.kg[1], Math.sqrt(Math.random())) : mix(f.kg[1], f.kg[2], big)
    return { fish: f, kg }
  }

  update(dt: number) {
    const s = this.s, i = s.input
    if (this.phase === 'idle') return
    this.t += dt
    this.swing += dt
    const boat = s.sailing
    if (s.inBattle || s.swimming || s.below || s.dying > 0 || (boat && Math.abs(s.sailSpeed) > 4.4) || (!boat && s.speed > 2.2 && !this.rooted)) {
      if (this.hooked || this.phase === 'wait') s.brief('The line is cut loose', 1.6)
      return this.stop()
    }
    const key = i.holding('tidecall'), hit = i.hit('tidecall')
    i.lifted('tidecall')
    if (i.hit('interact') && this.phase !== 'fight') {
      this.stop()
      s.brief('Line stowed', 1.2)
      return
    }
    const hand = boat ? step(s.j, s.boatYaw + Math.PI / 2, 0.7) : s.j
    this.from = { x: hand.x, z: hand.z }
    if (this.phase === 'ready') {
      if (!boat) this.yaw = s.facing = s.j.yaw
      else this.yaw = s.j.yaw
      if (hit) (this.phase = 'aim'), (this.t = 0), (this.power = 0)
    } else if (this.phase === 'aim') {
      if (!boat) s.facing = s.j.yaw
      this.yaw = s.j.yaw
      // the held cast swells and ebbs: letting go at the top reaches farthest
      this.power = 0.5 - 0.5 * Math.cos(Math.min(this.t, 60) * 2.5)
      if (!key) {
        const reach = (9 + 22 * this.power) * (this.w.perk('long_cast') ? 1.33 : 1)
        const to = step(hand, this.yaw + (Math.random() - 0.5) * 0.05, reach)
        if (this.water(to) < 0.7) {
          this.phase = 'ready'
          s.brief('No water there · turn toward the sea', 1.6)
          return
        }
        this.float = { ...to, y: 0 }
        this.phase = 'fly'
        this.t = 0
        sound.play('swing')
      }
    } else if (this.phase === 'fly') {
      if (this.t > 0.85) {
        this.phase = 'wait'
        this.t = 0
        this.shoal = this.shoals().find((o) => dist(o, this.float) < o.r + 2) ?? null
        const lvl = this.w.level('angling'), low = s.j.hour < 7.5 || (s.j.hour > 16.5 && s.j.hour < 19.5)
        this.bite = mix(WAIT_AT[0], WAIT_AT[1], Math.random()) * (this.shoal ? 0.45 : 1) * (low ? 0.75 : 1) * (1 - 0.012 * lvl)
        this.nibble = this.bite * (0.35 + Math.random() * 0.25)
        s.pulse('spray', 0.9, this.float, 0xcff6ee)
        sound.play('water')
        s.brief(this.shoal ? 'Over the shoal · watch the float' : 'Line out · watch the float, strike when it goes under', 2.2)
      }
    } else if (this.phase === 'wait') {
      // nibbles tremble the float; only the take pulls it under
      const n = this.t - this.nibble
      this.dip = n > 0 && n < 0.5 ? 0.3 * Math.sin((n / 0.5) * Math.PI) : 0.04 * Math.sin(this.t * 2.2)
      if (n > 1.5 && this.t < this.bite - 0.8 && Math.random() < dt * 0.9) this.nibble = this.t
      if (hit) {
        this.bite = this.t + 2.6 + Math.random() * 3.4
        this.nibble = this.t + 1
        s.brief('Too soon · it shies away', 1.4)
      } else if (this.t >= this.bite) {
        this.phase = 'take'
        this.t = 0
        sound.play('bell')
        s.pulse('spray', 1.1, this.float, 0xeafff8)
      }
    } else if (this.phase === 'take') {
      const open = (0.95 + 0.012 * this.w.level('angling')) * (this.w.perk('soft_hands') ? 1.45 : 1)
      this.dip = Math.min(1, this.t * 7)
      if (hit) this.hook()
      else if (this.t > open) {
        this.phase = 'wait'
        this.t = 0
        this.bite = 3 + Math.random() * 6
        this.nibble = 1.2
        s.brief('Missed the take · leave the line in', 1.8)
      }
    } else if (this.phase === 'fight') this.fight(dt, key)
    else if (this.t > (this.phase === 'landed' ? 5.5 : 1.1)) {
      this.phase = 'ready'
      this.t = 0
      this.power = this.dip = 0
      this.hooked = null
    }
    // the hero's pose and the lab's counter still read the old hook
    const h = this.hooked
    if (this.phase === 'fight' && h) s.marine.hook = { phase: 'hooked', float: this.float, age: this.t, tension: clamp(h.load), progress: clamp(1 - h.out / 34) }
    else if (this.phase === 'fly' || this.phase === 'wait' || this.phase === 'take') s.marine.hook = { phase: 'waiting', float: this.float, age: this.phase === 'fly' ? this.t : 1, tension: 0.2, progress: 0 }
    else s.marine.hook = null
  }
  private hook() {
    const s = this.s, { fish, kg, legend } = this.pick(this.float), out = dist(this.from, this.float)
    this.hooked = {
      fish, legend, kg, long: fishLength(fish, kg), out, off: 0, deep: Math.min(1.4, this.water(this.float) * 0.4), breath: 1, mood: 'run', moodT: 1.6 + fish.run,
      side: Math.random() < 0.5 ? -1 : 1, load: 0.35, strain: 0, slack: 0, high: 0, known: false,
    }
    this.yaw = angle(this.from, this.float)
    this.phase = 'fight'
    this.t = 0
    this.dip = 0
    s.shake = Math.max(s.shake, 0.14)
    s.pulse('spray', 1.8, this.float, 0xeafff8)
    sound.play('hit')
    s.brief(legend ? 'Something old has the line' : 'Fish on!', 1.8, !!legend)
  }
  private mood(h: Hooked) {
    const f = h.fish, tired = 1 - h.breath
    h.side = Math.random() < 0.62 ? (-h.side as -1 | 1) : h.side
    if (h.breath <= 0.04) return (h.mood = 'spent'), (h.moodT = 2.2), undefined
    const w = { run: f.run * (1.2 - tired * 0.8), dive: f.dive * (1.1 - tired * 0.5), leap: f.leap * (0.9 - tired * 0.3) * (this.water(this.float) > 1.2 ? 1 : 0.4), circle: 0.35 + tired * 0.8 }
    let r = Math.random() * (w.run + w.dive + w.leap + w.circle)
    const pick = (Object.keys(w) as (keyof typeof w)[]).find((k) => (r -= w[k]) <= 0) ?? 'circle'
    h.mood = pick
    h.moodT = pick === 'leap' ? 1.15 : pick === 'run' ? 1.5 + Math.random() * 1.8 : 1.2 + Math.random() * 1.6
    if (pick === 'leap') {
      h.known = true
      sound.play('burst')
    }
  }
  private fight(dt: number, reel: boolean) {
    const s = this.s, h = this.hooked!, f = h.fish, i = s.input, lvl = this.w.level('angling')
    const give = i.z < -0.3, lean = clamp(i.x, -1, 1)
    this.lean = mix(this.lean, lean, clamp(dt * 9))
    this.reeling = reel && !give
    if ((h.moodT -= dt) <= 0) this.mood(h)
    // how hard it can pull against this line, and how hard it tries now
    const heft = 0.27 + 0.5 * Math.min(4, h.kg / this.line) ** 0.52
    const effort = { run: 1, dive: 1.08, leap: 0.62, circle: 0.6, spent: 0.2 }[h.mood] * (0.4 + 0.6 * h.breath), pull = heft * (0.7 + 0.3 * f.pull) * effort
    // rod against the run bleeds it; rod with the run lets it get its head round
    const against = h.mood === 'spent' ? 0 : -lean * h.side, side = against > 0 ? against : 0
    let want = pull * (reel && !give ? 1.02 : give ? 0.28 : 0.7) + (this.reeling ? 0.21 : 0) - 0.1 * against
    want += 0.05 * Math.sin(this.t * 13) * effort
    h.load = mix(h.load, Math.max(0.02, want), clamp(dt * (h.mood === 'leap' ? 9 : 5)))
    const drag = 0.42 + 0.02 * lvl // above this the line slips out by itself
    const pay = Math.max(0, h.load - drag) * 7.5 * effort + (give ? 2.6 * effort + 0.6 : 0), take = this.reeling ? (2.3 + 0.03 * lvl) * (1.12 - h.load * 0.62) * (h.mood === 'spent' ? 1.7 : h.mood === 'circle' ? 1.2 : 0.85) : 0
    h.out = Math.min(62, h.out + (pay - take) * dt)
    const drain = (0.012 + 0.085 * h.load * h.load + side * 0.045 * (this.w.perk('side_strain') ? 2 : 1)) / (0.7 + f.stamina * 1.05 + Math.min(2.4, h.kg / 45))
    h.breath = clamp(h.breath - drain * dt + (h.load < 0.16 ? 0.03 * dt : 0))
    h.off = clamp(h.off + h.side * dt * (h.mood === 'run' ? 0.34 : h.mood === 'circle' ? 0.2 : 0.06) - side * dt * 0.16, -1.15, 1.15)
    h.deep = mix(h.deep, h.mood === 'dive' ? Math.min(this.water(this.float) * 0.85, 7) : h.mood === 'spent' ? 0.15 : 0.9, clamp(dt * 1.6))
    h.high = h.mood === 'leap' ? Math.max(0, Math.sin(clamp(1 - h.moodT / 1.15) * Math.PI)) * (0.7 + h.long * 0.75) : 0
    const at = step(this.from, this.yaw + h.off, h.out)
    if (this.water(at) < 0.5) h.off *= 0.98
    if (h.mood === 'leap' && h.moodT + dt >= 1.08 && h.moodT < 1.08) s.pulse('spray', 2 + h.long, at, 0xf2fffb)
    if (h.mood === 'leap' && h.moodT < 0.07) s.pulse('spray', 2.4 + h.long, at, 0xf2fffb)
    this.float = { ...at, y: h.high - h.deep * (h.high > 0 ? 0 : 1) }
    if (Math.floor(this.t * 5) !== Math.floor((this.t - dt) * 5) && this.reeling) sound.play('reel')
    // what loses a fish
    h.strain = h.load > 0.9 ? h.strain + dt * (h.load > 1.05 ? 2.6 : 1) : Math.max(0, h.strain - dt * 0.7)
    h.slack = h.load < 0.09 && h.mood !== 'leap' ? h.slack + dt : Math.max(0, h.slack - dt)
    if (h.strain > 1.05) return this.end('The line parts · too much strain')
    if (h.slack > 1.7) return this.end('Slack line · the hook falls out')
    if (h.mood === 'leap' && h.load > 0.62 && !this.w.perk('bow') && Math.random() < dt * 1.7) return this.end(`It throws the hook · give line (${s.key('back')}) when it leaps`)
    if (h.out >= 61.5) return this.end('It strips the last of the line')
    if (h.out < 2.6) this.land(h)
  }
  private land(h: Hooked) {
    const s = this.s, j = s.j, save = this.w.saveNow, g = Math.round(h.kg * 1000), had = save.fish[h.fish.id]
    const first = !had, record = !had || g > had.best
    save.fish[h.fish.id] = { n: (had?.n ?? 0) + 1, best: Math.max(g, had?.best ?? 0) }
    this.last = { fish: h.fish, legend: h.legend, kg: h.kg, long: h.long, record, first, t: s.time }
    this.phase = 'landed'
    this.t = 0
    s.marine.catchCount++
    s.marine.hook = null
    const meat = Math.min(6, 1 + Math.floor(h.kg / 5))
    add(j.inventory, 'reef_fish', meat)
    s.life.say('Reef fish', meat, undefined, 'reef_fish')
    const worth = Math.round((3 + h.kg * 0.9) ** 0.92 * (1 + h.fish.rarity * 0.6))
    s.life.spill(j, { gold: worth, xp: 8 + h.fish.rarity * 14 + Math.min(80, h.kg) * 0.7 })
    this.w.gain('angling', 14 + h.fish.rarity * 16 + 9 * Math.sqrt(h.kg) + (first ? 25 : 0))
    if (h.legend) {
      save.legends.push(h.legend.id)
      s.life.herald(h.legend.name, `${h.fish.name} · ${weigh(h.kg)}`, 'secret', 5)
      s.life.spill(j, { rolls: ['boss', 'elite'], gold: 90 + h.legend.level * 14, xp: 160 + h.legend.level * 20, magicFind: 60 })
      j.stones++
      s.pulse('burst', 6, j, 0xffe39a)
    } else if (first) s.life.herald(h.fish.name, `${h.fish.taino} · ${weigh(h.kg)} · first landed`, 'secret', 3.4)
    else if (record) s.life.herald('New best', `${h.fish.name} · ${weigh(h.kg)}`, 'contract', 3)
    s.pulse('spray', 2, this.float, 0xeafff8)
    sound.play('clear')
    this.w.caught(h.fish, h.kg)
    s.persist()
  }
}
