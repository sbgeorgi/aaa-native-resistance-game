// Fishing: cast, read the float, strike, and fight a fish that has its own strength, breath and temper. The line is a real limit:
// it parts under too much load, and a hook falls out of a slack or an idle one. From any boat, a pier or a shore. No three.js here.
import { add } from '../journey'
import { sound } from '../sound'
import { angle, clamp, delta, dist, ground, mix, onPier, place, step, type Point } from '../world'
import { BAITS, FISHES, fishById, fishLength, LEGENDS, weigh, type Bait, type Fish, type Habitat, type Legend } from './species'
import { allJobs } from './jobs'
import type { Waters } from './waters'
import { gather, things } from '../lens'
import { ray } from '../solids'

export type Phase = 'idle' | 'ready' | 'aim' | 'fly' | 'wait' | 'take' | 'fight' | 'landed' | 'lost'
export type Mood = 'run' | 'dive' | 'leap' | 'circle' | 'spent'
export type Water = Habitat | 'ledge'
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
  /** 0..1 the hook working loose in an idle hand; seconds the line was held tight through this leap; leaps so far */
  wear: number; tight: number; leaps: number
  /** Extra runs made at the boat's side; seconds the line has rubbed on coral, and whether there is coral under it now */
  rush: number; rub: number; rocks: boolean
  /** It has pulled the canoe already */
  towed: boolean
}
export type Shoal = Point & { r: number; habitat: Water; site: number; seed: number }
export type Catch = { fish: Fish; legend?: Legend; kg: number; long: number; record: boolean; first: boolean; t: number }

const WAIT_AT = [4, 11] as const
// metres on the reel: short enough that the fish stays in sight
const SPOOL = 50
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
  bait: Bait = 'shrimp'
  /** The fish that has seen the bait: chosen before the bite, so its shadow can be read, and the one that takes */
  private coming: { fish: Fish; kg: number; legend?: Legend } | null = null
  /** Its shadow on the way to the float (or bolting from it): place, heading, length in metres, opacity */
  readonly shade = { on: false, x: 0, z: 0, yaw: 0, long: 0, fade: 0 }
  /** When in this wait a fish may set out; the bearing it starts on and which way it circles; seconds left of a bolt */
  private since = 0
  private a0 = 0
  private turn = 1
  private flee = 0
  /** Metres a second a hooked fish is pulling the canoe */
  tow = 0
  /** Where the camera stands and looks while the line is out; k 0..1 is how much of it to use (engine.ts camera) */
  readonly shot = { k: 0, x: 0, y: 0, z: 0, ax: 0, ay: 0, az: 0 }
  /** Where a landed fish is held up, and the bearing from it to the camera */
  readonly hold = { x: 0, y: 0, z: 0, face: 0 }
  private camSide = 1
  private shifted = false
  private bite = 0
  private nibble = 0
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
      const p = place(site, u, v)
      if (this.water(p) < 1.4) continue
      this.near.push({ ...p, r: 9 + Math.abs(b) * 5, site, seed, habitat: this.habitat(p) })
    }
    return this.near
  }
  private water(p: Point) {
    return -this.s.floor(p)
  }
  /** Sand flats, coral reef, the ledge where the bottom falls away, or blue water */
  habitat(p: Point): Water {
    const d = this.water(p)
    if (d < 4.5) return 'flat'
    if ([[9, 0], [-9, 0], [0, 9], [0, -9]].some(([x, z]) => Math.abs(this.water({ x: p.x + x, z: p.z + z }) - d) > 2.8)) return 'ledge'
    return d < 13.5 ? 'reef' : 'open'
  }
  /** Where a line could go from here, or why not */
  ready(): { ok: boolean; why?: string } {
    const s = this.s
    if (s.below || s.drowning || s.swimming || s.inBattle || s.dying > 0 || this.w.regatta.run || s.task?.kind === 'race' || s.task?.kind === 'cast') return { ok: false }
    if (s.sailing) {
      const d = this.water(s.j)
      return d < 1.2 ? { ok: false } : Math.abs(s.sailSpeed) > 1.75 ? { ok: false, why: 'Ease off before casting' } : { ok: true }
    }
    // on foot: at the water's edge (or on a pier) with sea within casting reach ahead
    const sea = (d: number, deep: number) => this.water(step(s.j, s.j.yaw, d)) > deep
    return { ok: s.air < 0.1 && s.y < 6 && [8, 13, 18].some((d) => sea(d, 1.2)) && (onPier(s.j) || [1.5, 3, 4.5, 6].some((d) => sea(d, 0.25))) }
  }
  start() {
    this.phase = 'ready'
    this.t = 0
    this.last = null
    this.why = ''
    this.lose()
    this.yaw = this.s.sailing ? this.s.boatYaw + 0.75 : this.s.j.yaw
    this.beside(this.s.j.yaw)
    this.s.brief(`Hold ${this.s.key('tidecall')} to cast · bait: ${BAITS[this.bait]} (${this.s.key('sprint')} changes it)`, 2.8)
  }
  stop() {
    this.phase = 'idle'
    this.hooked = null
    this.power = this.dip = 0
    this.lose()
    this.s.marine.hook = null
  }
  private lose() {
    this.coming = null
    this.shade.on = false
    this.flee = this.tow = 0
  }
  private end(why: string) {
    const s = this.s
    this.phase = 'lost'
    this.t = 0
    this.why = why
    this.tow = 0
    s.marine.hook = null
    s.brief(why, 3.6)
    sound.play('water')
    s.pulse('spray', 1.4, this.float, 0xb7eedd)
  }
  /** What the water here can give, weighted by place, hour, bait, shoal and skill */
  private pick(at: Point): { fish: Fish; kg: number; legend?: Legend } {
    const s = this.s, depth = this.water(at), h = s.j.hour, low = h < 7.5 || (h > 16.5 && h < 19.5), dark = h >= 19.5 || h < 5.5, site = s.location
    const habitat = this.shoal?.habitat ?? this.habitat(at), lvl = this.w.level('angling')
    const save = this.w.save, legend = LEGENDS.find((l) => l.site === site && !save.legends.includes(l.id) && lvl >= l.level)
    if (legend && this.shoal && Math.random() < (this.w.perk('old_waters') ? 0.22 : 0.12)) return { fish: fishById(legend.fish)!, kg: legend.kg, legend }
    // what this harbour has asked for bites more: the fisher's ask and any angling job still open
    const ask = site < 8 ? this.w.ask(site).fish.id : '', open = allJobs().filter((j) => j.craft === 'angling' && (save.jobs?.[j.id] ?? -1) >= 0)
    const pool = FISHES.map((f) => {
      let n = [10, 6, 2.6, 0.7][f.rarity] * (f.rarity > 1 ? 1 + lvl * 0.05 : 1) * (f.rarity > 1 && this.w.perk('old_waters') ? 1.5 : 1)
      if (depth < f.depth[0] * 0.8 || depth > f.depth[1] * 1.25) n *= 0.04
      n *= (habitat === 'ledge' ? (f.ledge ? 1.8 : f.where.includes('reef') ? 0.8 : 0.25) : f.where.includes(habitat) ? 1.6 : 0.25)
      n *= f.bait.includes(this.bait) ? 2.2 : 0.4
      if (f.hours === 'dusk') n *= low ? 2.4 : dark ? 1.4 : 0.45
      if (f.hours === 'night') n *= dark ? 2.2 : low ? 1.3 : 0.55
      if (f.hours === 'day' && dark) n *= 0.2
      if (this.shoal && f.rarity > 0) n *= 1.7
      if (f.rarity === 3 && lvl < 8) n *= 0.15
      if (depth >= f.depth[0] * 0.8 && depth <= f.depth[1] * 1.25 && (f.id === ask || open.some((j) => j.count({ kind: 'fish', id: f.id, kg: 999 })))) n *= 2.2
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
    if (this.phase === 'idle') return this.frame(dt)
    this.t += dt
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
    // held, not hit: the paddle has already eaten the press by now
    const shift = i.holding('sprint')
    if (this.phase === 'ready' && shift && !this.shifted) {
      const all = Object.keys(BAITS) as Bait[]
      this.bait = all[(all.indexOf(this.bait) + 1) % all.length]
      s.brief(`Bait · ${BAITS[this.bait]}`, 1.8)
    }
    this.shifted = shift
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
        const reach = (8 + 16 * this.power) * (this.w.perk('long_cast') ? 1.33 : 1)
        const to = step(hand, this.yaw + (Math.random() - 0.5) * 0.05, reach)
        if (this.water(to) < 0.7) {
          this.phase = 'ready'
          s.brief('No water there · turn toward the sea', 1.6)
          return
        }
        this.float = { ...to, y: 0 }
        this.phase = 'fly'
        this.t = 0
        this.beside(angle(s.j, to))
        sound.play('swing')
      }
    } else if (this.phase === 'fly') {
      if (this.t > 0.85) {
        this.phase = 'wait'
        this.t = this.since = 0
        this.shoal = this.shoals().find((o) => dist(o, this.float) < o.r + 2) ?? null
        const lvl = this.w.level('angling'), low = s.j.hour < 7.5 || (s.j.hour > 16.5 && s.j.hour < 19.5)
        this.bite = mix(WAIT_AT[0], WAIT_AT[1], Math.random()) * (this.shoal ? 0.45 : 1) * (low ? 0.75 : 1) * (1 - 0.012 * lvl)
        this.bite = Math.max(3.4, this.bite) // even over a shoal there is time to watch it come in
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
      if (n >= 0 && n - dt < 0) sound.play('reel')
      if (hit) {
        this.bite = this.t + 2.6 + Math.random() * 3.4
        this.nibble = this.t + 1
        this.shy()
        s.brief('Too soon · it shies away', 1.4)
      } else if (this.t >= this.bite) {
        this.phase = 'take'
        this.t = 0
        sound.play('bell')
        sound.play('water')
        s.shake = Math.max(s.shake, 0.08)
        s.pulse('spray', 1.1, this.float, 0xeafff8)
      }
    } else if (this.phase === 'take') {
      const open = (0.95 + 0.012 * this.w.level('angling')) * (this.w.perk('soft_hands') ? 1.45 : 1) + (s.j.settings.difficulty === 'Story' ? 0.5 : 0)
      this.dip = Math.min(1, this.t * 7)
      if (hit) this.hook(this.t < 0.32)
      else if (this.t > open) {
        this.shy()
        this.phase = 'wait'
        this.t = this.since = 0
        this.bite = 3 + Math.random() * 6
        this.nibble = 1.2
        s.brief('Missed the take · leave the line in', 1.8)
      }
    } else if (this.phase === 'fight') this.fight(dt, key)
    else if (this.t > (this.phase === 'landed' ? 6.5 : 1.6)) {
      this.phase = 'ready'
      this.t = 0
      this.power = this.dip = 0
      this.hooked = null
    }
    this.stalk(dt)
    // she turns to show the catch; the boat keeps its heading
    if (this.phase === 'landed' && s.speed < 0.3) s.facing = this.hold.face
    this.frame(dt)
    // the hero's pose reads the old hook: rod back in the aim, out in front while the line or the fish is held
    const h = this.hooked, p = this.phase as Phase
    if (p === 'fight' && h) s.marine.hook = { phase: 'hooked', float: this.float, age: this.t, tension: clamp(h.load), progress: clamp(1 - h.out / 34) }
    else if (p !== 'idle' && p !== 'lost') s.marine.hook = { phase: 'waiting', float: p === 'ready' || p === 'aim' ? this.from : this.float, age: p === 'fly' ? this.t : p === 'aim' ? 0.02 : 1, tension: 0.2, progress: 0 }
    else s.marine.hook = null
  }
  /** The fish that was coming bolts, and another may set out later */
  private shy() {
    const d = this.shade
    if (d.on) {
      this.flee = 0.8
      d.yaw = angle(this.float, d)
    }
    this.coming = null
    this.since = this.t
  }
  /** Through the last part of the wait the fish that will bite circles in from ten metres out: its size can be read, so a
   *  small one can be left (stow the line) or a big one waited for. A nibble is its nose on the bait */
  private stalk(dt: number) {
    const d = this.shade
    if (this.flee > 0) {
      this.flee -= dt
      d.x += Math.sin(d.yaw) * 9 * dt
      d.z -= Math.cos(d.yaw) * 9 * dt
      d.fade = Math.max(0, this.flee) * 1.1
      d.on = this.flee > 0
      return
    }
    const waiting = this.phase === 'wait', from = Math.max(this.since, Math.min(mix(this.since, this.bite, 0.4), this.bite - 3))
    if (this.phase !== 'take' && !(waiting && this.t >= from)) {
      d.on = false
      return
    }
    if (waiting && !this.coming) {
      this.coming = this.pick(this.float)
      this.turn = Math.random() < 0.5 ? -1 : 1
      this.a0 = angle(this.from, this.float) - this.turn * 1.5
      d.long = fishLength(this.coming.fish, this.coming.kg)
      // one sure touch as it arrives
      this.nibble = mix(from, this.bite, 0.75)
    }
    if (!this.coming) return
    const k = waiting ? clamp((this.t - from) / Math.max(0.3, this.bite - from)) : 1, b = this.a0 + this.turn * 2.5 * k
    const n = this.t - this.nibble, dart = waiting && n > 0 && n < 0.5 ? Math.sin((n / 0.5) * Math.PI) : 0
    // the drawn shadow's nose is this far ahead of its middle (view.ts stalking)
    const nose = d.long * 0.6 + 0.16
    let r = waiting ? mix(mix(10, Math.max(0.9, nose), k ** 0.7), nose, dart) : nose
    // it swims in the sea, not up the beach
    for (let i = 0; i < 3 && this.water({ x: this.float.x + Math.sin(b) * r, z: this.float.z - Math.cos(b) * r }) < 0.5; i++) r *= 0.55
    const head = !waiting || dart > 0.2 ? b + Math.PI : b + this.turn * (Math.PI / 2) * (1 + k)
    d.yaw = d.on ? d.yaw + delta(d.yaw, head) * clamp(dt * 9) : head
    d.x = this.float.x + Math.sin(b) * r
    d.z = this.float.z - Math.cos(b) * r
    d.fade = waiting ? 0.85 * Math.min(1, (this.t - from) * 2.5) : 0.92
    d.on = true
  }
  /** The camera takes the side away from the bow (and its mast), or the lower ground on foot */
  private beside(bearing: number) {
    const s = this.s, across = bearing + Math.PI / 2
    this.camSide = s.sailing ? (Math.cos(delta(s.boatYaw, across)) > 0 ? -1 : 1) : ground(step(s.j, across, 3)) <= ground(step(s.j, across, -3)) ? 1 : -1
  }
  private round = things()
  /** On foot a trunk or a hut must not stand between the lens and her */
  private hidden(x: number, y: number, z: number) {
    const s = this.s, j = s.j, near = this.round
    gather(near, s.barriers, j, Math.hypot(x - j.x, z - j.z), () => true)
    return ray(near.solid, j.x, s.y + 1.3, j.z, x, y, z, 0.25) < 1 || ray(near.thin, j.x, s.y + 1.3, j.z, x, y, z, 0.25) < 1
  }
  /** Which way she turns with the catch: toward the sun so the paint is lit, well off the bow so sail and yard stay behind her */
  private show(bearing: number) {
    const s = this.s, sun = s.j.hour > 12 ? -0.574 : 0.574
    if (s.sailing) {
      const off = delta(s.boatYaw, sun)
      return s.boatYaw + (Math.sign(off) || this.camSide) * clamp(Math.abs(off), 1.05, 1.9)
    }
    const open = (F: number) => { const e = step(s.j, F, 2.6); return !this.hidden(e.x, s.y + 1.6, e.z) && ground(e) < s.y + 0.7 }
    return [sun, sun + 0.9, sun - 0.9].find(open) ?? bearing + this.camSide * 0.3
  }
  /** Low behind her shoulder while the rod is out, so rod, line and fish fill the picture; close and lit for the catch */
  private frame(dt: number) {
    const s = this.s, sh = this.shot, on = this.phase !== 'idle', was = sh.k
    sh.k = mix(sh.k, on ? 1 : 0, clamp(dt * (on ? 2.4 : 3.5)))
    if (sh.k < 0.004 && !on) sh.k = 0
    if (!on) return
    // a phone held upright sees a third as wide: stand back, nearly in line with her
    const j = s.j, tall = typeof innerWidth === 'number' && innerWidth < innerHeight
    let ex: number, ey: number, ez: number, ax: number, ay: number, az: number
    if (this.phase === 'landed' && this.last) {
      // her hands are half a metre ahead of her: the fish lies across them, broadside to the lens
      const len = Math.min(3.4, this.last.long), F = this.hold.face, at = step(j, F, s.sailing ? 0.48 : 0.42)
      this.hold.x = at.x
      this.hold.z = at.z
      this.hold.y = s.y + (s.sailing ? 0.68 : 1.05)
      const d = tall ? Math.max(2.4, len * 2.5) : Math.max(1.6, len * 1.3)
      const eye = step(at, F, d), to = step(at, F - Math.PI / 2, tall ? 0 : d * 0.13) // left of centre: the catch card is right
      ex = eye.x, ez = eye.z, ey = this.hold.y + 0.3 + d * 0.13
      if (!s.sailing && this.hidden(ex, ey, ez)) ex = mix(ex, at.x, 0.45), ez = mix(ez, at.z, 0.45), ey += 0.5
      ax = to.x, az = to.z, ay = this.hold.y + 0.08 + (tall ? d * 0.08 : 0)
    } else {
      // before the cast it looks where the player looks, so aiming stays theirs
      const aiming = this.phase === 'ready' || this.phase === 'aim'
      const L = aiming ? j.yaw : angle(j, this.float), d = aiming ? 18 : Math.min(40, dist(j, this.float)), side = L + (this.camSide * Math.PI) / 2
      const over = tall ? 0.6 : 1.25, rear = step(j, L + Math.PI, (tall ? 3.4 : 2.5) + d * 0.012), lift = s.y + (tall ? 2.3 : 1.95) + d * 0.012 + (s.sailing ? 0 : 0.35)
      let eye = step(rear, side, over)
      ey = Math.max(lift, ground(eye) + 1.8)
      // blocked on land: the other shoulder, else close in and higher
      if (!s.sailing && this.hidden(eye.x, ey, eye.z)) {
        eye = step(rear, side + Math.PI, over)
        ey = Math.max(lift, ground(eye) + 1.8)
        if (this.hidden(eye.x, ey, eye.z)) eye = step(step(j, L + Math.PI, 2.4), side, 0.8), ey = Math.max(lift, ground(eye) + 1.8) + 1.2
      }
      ex = eye.x, ez = eye.z
      // a fish on its way: the lens lifts to look down on it, or a shadow at this slant is a line
      if (this.shade.on) ey += 0.8
      // the mark sits a touch left of centre, clear of the fight card
      const mark = aiming ? step(j, L, d) : this.float, far = dist(eye, mark), to = step(eye, angle(eye, mark) + (tall ? 0 : 0.08), far)
      ax = to.x, az = to.z
      // nearly level for a far fish, tipped down to one under the boat; a leap lifts the lens with it
      // but never so level that she drops out of the bottom of the picture while she watches it come
      const her = this.shade.on ? Math.atan2(ey - s.y - 1, dist(eye, j)) - 0.38 : 0
      ay = ey - far * Math.tan(Math.max(0.14, her, Math.atan2(ey, far) - 0.13)) + (this.hooked?.high ?? 0) * 0.3
    }
    const f = was < 0.01 ? 1 : clamp(dt * 3.2)
    sh.x = mix(sh.x, ex, f), sh.y = mix(sh.y, ey, f), sh.z = mix(sh.z, ez, f)
    sh.ax = mix(sh.ax, ax, f), sh.ay = mix(sh.ay, ay, f), sh.az = mix(sh.az, az, f)
  }
  private hook(clean = false) {
    const s = this.s, { fish, kg, legend } = this.coming ?? this.pick(this.float), out = dist(this.from, this.float)
    this.lose()
    this.hooked = {
      fish, legend, kg, long: fishLength(fish, kg), out, off: 0, deep: Math.min(1.4, this.water(this.float) * 0.4), breath: clean ? 0.85 : 1, rush: 0, rub: 0, rocks: false, towed: false, mood: 'run', moodT: 1.6 + fish.run,
      side: Math.random() < 0.5 ? -1 : 1, load: 0.35, strain: 0, slack: 0, high: 0, known: false, wear: 0, tight: 0, leaps: 0,
    }
    this.yaw = angle(this.from, this.float)
    this.phase = 'fight'
    this.t = 0
    this.dip = 0
    s.shake = Math.max(s.shake, 0.14)
    s.pulse('spray', 1.8, this.float, 0xeafff8)
    sound.play('hit')
    if (clean) s.pulse('burst', 2.2, this.float, 0xffd86e)
    s.brief(legend ? 'Something old has the line' : clean ? 'Clean hook-set · it starts tired' : 'Fish on!', 1.8, !!legend)
  }
  private mood(h: Hooked) {
    const f = h.fish, tired = 1 - h.breath
    h.side = Math.random() < 0.62 ? (-h.side as -1 | 1) : h.side
    h.tight = 0
    if (h.breath <= 0.04) return (h.mood = 'spent'), (h.moodT = 2.2), undefined
    const deep = this.water(this.float) > 1.2
    const w = { run: f.run * (1.2 - tired * 0.8), dive: f.dive * (1.1 - tired * 0.5), leap: f.leap * (0.9 - tired * 0.3) * (deep ? 1 : 0.4), circle: 0.35 + tired * 0.8 }
    let r = Math.random() * (w.run + w.dive + w.leap + w.circle)
    let pick = (Object.keys(w) as (keyof typeof w)[]).find((k) => (r -= w[k]) <= 0) ?? 'circle'
    // the silver king and the marlin always show themselves after the first run
    if (!h.leaps && f.leap >= 0.9 && deep) pick = 'leap'
    h.mood = pick
    h.moodT = pick === 'leap' ? 1.15 : pick === 'run' ? 1.5 + Math.random() * 1.8 : 1.2 + Math.random() * 1.6
    if (pick === 'leap') {
      h.known = true
      h.leaps++
      sound.play('burst')
    }
  }
  private fight(dt: number, reel: boolean) {
    const s = this.s, h = this.hooked!, f = h.fish, i = s.input, lvl = this.w.level('angling')
    const give = i.z < -0.3, lean = clamp(i.x, -1, 1)
    this.lean = mix(this.lean, lean, clamp(dt * 9))
    this.reeling = reel && !give
    if ((h.moodT -= dt) <= 0) this.mood(h)
    // its size against the line: 1 is as heavy as the line holds. Small fish forgive, big ones do not
    const heft = Math.min(2, Math.sqrt(h.kg / this.line)), away = h.mood === 'run' || h.mood === 'dive'
    const effort = { run: 1, dive: 1, leap: 0.7, circle: 0.42, spent: 0.15 }[h.mood] * (0.55 + 0.45 * h.breath)
    const pull = f.pull * (0.3 + 0.55 * heft) * effort
    // cranking against a running fish is what parts a line
    const surge = away ? 0.64 * f.pull * Math.min(1, heft) * (0.4 + 0.6 * h.breath) : 0
    // rod against the run bleeds it; rod with the run lets it get its head round
    const against = h.mood === 'spent' ? 0 : -lean * h.side, side = Math.max(0, against)
    let want = pull * (give ? 0.3 : reel ? 1 : 0.75) + (this.reeling ? 0.16 + surge : 0) - 0.1 * against
    want += 0.05 * Math.sin(this.t * 13) * effort
    h.load = mix(h.load, Math.max(0.02, want), clamp(dt * (h.mood === 'leap' ? 9 : 5)))
    const drag = Math.min(0.8, 0.55 + 0.012 * lvl) // above this the line slips out by itself
    const pay = Math.max(0, h.load - drag) * 5 * effort + (give ? 1.9 * effort + 0.5 : this.reeling ? 0 : effort * (away ? 1.2 : 0.4))
    const gain = { run: 0.45, dive: 0.5, leap: 0.6, circle: 1.5, spent: 1.9 }[h.mood]
    const take = this.reeling ? (2.3 + 0.03 * lvl) * Math.max(0.1, 1.12 - h.load * 0.62) * gain : 0
    h.out = Math.min(SPOOL, h.out + (pay - take) * dt)
    const drain = (0.014 + 0.085 * h.load * h.load + side * 0.045 * (this.w.perk('side_strain') ? 2 : 1)) / (0.7 + f.stamina * 1.05 + Math.min(2.4, h.kg / 45))
    h.breath = clamp(h.breath - drain * dt + (h.load < 0.16 ? 0.03 * dt : 0))
    h.off = clamp(h.off + h.side * dt * (h.mood === 'run' ? 0.34 : h.mood === 'circle' ? 0.2 : 0.06) - side * dt * 0.16 + Math.max(0, -against) * h.side * dt * 0.1, -1.15, 1.15)
    h.deep = mix(h.deep, h.mood === 'dive' ? Math.min(this.water(this.float) * 0.85, 7) : h.mood === 'spent' ? 0.15 : 0.9, clamp(dt * 1.6))
    h.high = h.mood === 'leap' ? Math.max(0, Math.sin(clamp(1 - h.moodT / 1.15) * Math.PI)) * (0.9 + h.long * 0.9) : 0
    const at = step(this.from, this.yaw + h.off, h.out)
    if (this.water(at) < 0.5) h.off *= 0.98
    this.offPlanks(at)
    if (h.mood === 'leap' && h.moodT + dt >= 1.08 && h.moodT < 1.08) s.pulse('spray', 2 + h.long, at, 0xf2fffb)
    if (h.mood === 'leap' && h.moodT < 0.07) s.pulse('spray', 2.4 + h.long, at, 0xf2fffb)
    this.float = { ...at, y: h.high - h.deep * (h.high > 0 ? 0 : 1) }
    this.pulled(dt, h)
    // sounding over coral or a ledge it saws the line, unless the rod is leaned against it or she is reeling
    const bed = h.mood === 'dive' && this.water(at) < 15 ? this.habitat(at) : null
    h.rocks = h.kg >= 3 && (bed === 'reef' || bed === 'ledge')
    const sawing = h.rocks && !this.reeling && side < 0.3 && h.deep > Math.min(this.water(at) * 0.85, 7) - 1.5
    h.rub = sawing ? h.rub + dt : Math.max(0, h.rub - dt * 0.7)
    if (Math.floor(this.t * 5) !== Math.floor((this.t - dt) * 5) && this.reeling) sound.play('reel')
    // what loses a fish
    h.strain = h.load > 0.9 ? h.strain + dt * (h.load > 1.05 ? 2.6 : 1) : Math.max(0, h.strain - dt * 0.7)
    h.slack = h.load < 0.09 && h.mood !== 'leap' ? h.slack + dt : Math.max(0, h.slack - dt)
    if (h.mood === 'leap' && !give && h.load > 0.2) h.tight += dt * (reel ? 1.4 : 1)
    const idle = !reel && !give && Math.abs(lean) < 0.3
    h.wear = clamp(h.wear + dt * (idle ? 0.085 : -0.2))
    if (h.rub > 1.1) return this.end(`It cut the line on the coral · reel or lean against it`)
    if (h.strain > (s.j.settings.difficulty === 'Story' ? 1.5 : 1.05)) return this.end(this.reeling && away ? 'The line parts · you reeled against its run' : `The line parts · give line (${s.key('back')}) when it pulls`)
    if (h.slack > 1.7) return this.end('Slack line · the hook falls out')
    // bow to a leaper: a big one gives half a second to drop the rod, a small one hardly minds
    if (h.tight > clamp(1.35 - heft * 0.6, 0.55, 1.2) && !this.w.perk('bow')) return this.end(`It throws the hook · give line (${s.key('back')}) when it leaps`)
    if (h.wear >= 1) return this.end('The hook works loose · keep a hand on the line')
    if (h.out >= SPOOL - 0.5) return this.end('It strips the last of the line')
    if (h.out >= 2.6) return
    // a fish with anything left sees the boat and goes again
    if (h.kg >= 3 && h.breath > 0.42 && h.rush < 2) {
      h.rush++
      h.mood = 'run'
      h.moodT = 1.6
      h.out = 4.5
      h.tight = 0
      s.brief(`It saw ${s.sailing ? 'the boat' : 'you'} · one more run`, 1.8)
      s.pulse('spray', 1.6 + h.long, at, 0xf2fffb)
      sound.play('burst')
    } else this.land(h)
  }
  /** A great ship is solid to a fish too: it slides along her side, the one the angler is on, and the line never ends in her planks */
  private offPlanks(p: Point) {
    const s = this.s
    for (const m of [s.j.moored, ...s.traffic.vessels]) {
      if (!m || m.type < 3) continue
      // a berth round her planks, wider than the drawn hull the rules sail (water/hull.ts)
      const [bow, stern, beam] = m.type >= 4 ? [12, 10, 5] : [4, 3, 1.3], fx = Math.sin(m.yaw), fz = -Math.cos(m.yaw)
      const dx = p.x - m.x, dz = p.z - m.z, along = dx * fx + dz * fz, across = dz * fx - dx * fz
      if (along < -stern || along > bow || Math.abs(across) >= beam) continue
      const side = Math.sign((this.from.z - m.z) * fx - (this.from.x - m.x) * fz) || 1, push = side * beam - across
      p.x -= fz * push
      p.z += fx * push
    }
  }
  /** A big fish on a hand line takes the canoe with it: she is dragged along after its runs, bow swinging to follow */
  private pulled(dt: number, h: Hooked) {
    const s = this.s, j = s.j
    const on = s.sailing && j.aboard < 4 && h.kg > 24 && (h.mood === 'run' || h.mood === 'dive')
    this.tow = mix(this.tow, on ? Math.min(2.2, (0.4 + h.load) * 0.75 * Math.sqrt(h.kg / 20)) : 0, clamp(dt * 1.6))
    if (this.tow < 0.15) return
    const b = angle(j, this.float), p = step(j, b, this.tow * dt)
    if (ground(p) < -1.4 && s.hullClear(p)) j.x = p.x, j.z = p.z
    const yaw = s.boatYaw + Math.sin(b - s.boatYaw) * dt * 0.5
    if (s.hullClear(j, yaw)) s.boatYaw = yaw
    // the hull's wake and spray follow this
    s.speed = Math.max(s.speed, this.tow)
    if (Math.floor(this.t * 3) !== Math.floor((this.t - dt) * 3)) s.pulse('spray', 0.8 + this.tow * 0.4, step(j, s.boatYaw, 1.6), 0xeafff8)
    if (!h.towed && this.tow > 0.5) {
      h.towed = true
      s.brief('It is towing you', 1.8, true)
      s.shake = Math.max(s.shake, 0.12)
      sound.play('water')
    }
  }
  private land(h: Hooked) {
    const s = this.s, j = s.j, save = this.w.saveNow, g = Math.round(h.kg * 1000), had = save.fish[h.fish.id]
    const first = !had, record = !had || g > had.best
    save.fish[h.fish.id] = { n: (had?.n ?? 0) + 1, best: Math.max(g, had?.best ?? 0) }
    this.last = { fish: h.fish, legend: h.legend, kg: h.kg, long: h.long, record, first, t: s.time }
    this.phase = 'landed'
    this.t = this.tow = 0
    this.hold.face = this.show(angle(j, this.float))
    s.marine.catchCount++
    const meat = Math.min(6, 1 + Math.floor(h.kg / 5))
    add(j.inventory, 'reef_fish', meat)
    s.life.say('Reef fish', meat, undefined, 'reef_fish')
    const worth = Math.round((3 + h.kg * 0.9) ** 0.92 * (1 + h.fish.rarity * 0.6))
    s.life.spill(j, { gold: worth, xp: 8 + h.fish.rarity * 14 + Math.min(80, h.kg) * 0.7 })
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
    this.w.gain('angling', 14 + h.fish.rarity * 16 + 9 * Math.sqrt(h.kg) + (first ? 25 : 0))
    s.persist()
  }
}
