// Fights between boats: every ball is a real shot with a muzzle, an arc and somewhere to land. Hulls hole and flood, sails tear and masts
// fall, rudders break, crews fall and strike, and captains keep the wind to bring their broadside round. No three.js here.
import type { Input } from '../input'
import type { Mob } from '../combat'
import { add } from '../journey'
import { sound } from '../sound'
import { vessels } from '../catalog'
import { tradeWind } from '../marine'
import { angle, clamp, delta, dist, mix, step, tau, type Point } from '../world'
import { captainFor, type Captain, type Habit } from './captains'
import type { Waters } from './waters'

export type Shot = 'round' | 'chain' | 'grape'
export const SHOTS: Record<Shot, { name: string; hint: string; range: number }> = {
  round: { name: 'Round shot', hint: 'Holes her · stern hits break the rudder', range: 105 },
  chain: { name: 'Chain shot', hint: 'Drops masts · stops a runner', range: 72 },
  grape: { name: 'Grapeshot', hint: 'Close in: she strikes and keeps her hold', range: 42 },
}
export type Ball = Point & { y: number; vx: number; vy: number; vz: number; shot: Shot; by: Mob | null; dmg: number; age: number; hot: boolean; big: boolean; /** Yours only: the gun it left, for the word after a broadside */ tag?: Shell }
type Volley = { x: number; z: number; mark?: Mob; /** Guns whose shot is still in the air */ left: number; hit: number; short: number; over: number; wide: number; rake: boolean }
type Shell = { v: Volley; left: number; hit: boolean }
/** What a fight does to a ship: 1 whole, 0 gone. holes flood her, fire burns her */
export type Ship = {
  /** 1 steers well, 0 shot away */ rudder: number; /** A named captain commands her */ captain?: string; sails: number; crew: number; holes: number; fire: number; reload: [number, number]; v: number; turn: number; tack: -1 | 1; aim: -1 | 0 | 1; big: boolean; /** still in a contact that was already a blow */ rammed: boolean; struck: boolean
  habit: Habit; /** Seconds toward the next bite of flood and flame */ hole: number; struckAt: number; boarded: boolean
  /** How far the fire has spread, 0..3 */ blaze: number; burnT: number; /** Masts standing: 2 all, 1 the main only, 0 none */ mast: 0 | 1 | 2
  /** 0 fights, 1 running, 2 has run once */ flee: 0 | 1 | 2; /** Where the guns were laid when they ran out */ aimX: number; aimZ: number
  /** Seconds until she may run at you again */ charge: number; /** Seconds left of that run */ run: number; /** Seconds she has hung on your side, and toward her next boarding rush */ tangle: number; bite: number
  /** A hit still shaking her, fading to 0 */ jolt: number
}
/** A moment of fire at a muzzle or a struck plank, and timber falling from aloft: only for the eye */
export type Flash = { x: number; y: number; z: number; born: number; size: number }
/** Cargo afloat: sail over it to take it. A captain's `hold`, or what broke loose from a sunk hull */
export type Cargo = Point & { born: number; yaw: number; kind: 'hold' | keyof typeof SPILL; vx: number; vz: number }
/** What each piece off a sunk hull holds, beside a little guanín */
const SPILL = {
  barrel: [['bread', 1, 'casabe'], ['cord', 1, 'cotton cord']], crate: [['part', 1, 'ship part']], spar: [['wood', 2, 'wood']], sack: [['leaf', 2, 'leaf']], keg: [['fire_gourd', 1, 'fire gourd']],
} as const
const KINDS = Object.keys(SPILL) as (keyof typeof SPILL)[]
/** Sail speed that tears a grappling launch off your side: your great ship makes about 11 with the wind */
const SHAKE = 8
/** Water that must open between two hulls before they can ram again */
const PARTED = 6
/** Where two keels come closest: how far apart, and the way from the second to the first */
const K = { gap: 0, x: 0, z: 0 }
function keels(p: Point, pyaw: number, ph: number, q: Point, qyaw: number, qh: number) {
  const ux = Math.sin(pyaw), uz = -Math.cos(pyaw), vx = Math.sin(qyaw), vz = -Math.cos(qyaw)
  let t = 0, u = 0
  // each end of the line in turn moves to the point nearest the other
  for (let k = 0; k < 4; k++) {
    u = clamp((p.x + ux * t - q.x) * vx + (p.z + uz * t - q.z) * vz, -qh, qh)
    t = clamp((q.x + vx * u - p.x) * ux + (q.z + vz * u - p.z) * uz, -ph, ph)
  }
  K.x = p.x + ux * t - q.x - vx * u
  K.z = p.z + uz * t - q.z - vz * u
  K.gap = Math.hypot(K.x, K.z)
}

const V = 74, G = 21
/** Share of her hull at which a corsair hauls down her colours instead of sinking, and what she is left with */
const STRIKE = 0.15, AFLOAT = 0.11
/** Elevation that carries a ball `range` metres over flat water from `h` metres up */
export function elevate(range: number, h = 2.4) {
  let a = 0.5 * Math.asin(clamp((range * G) / (V * V), 0, 1))
  for (let k = 0; k < 3; k++) a -= (reach(a, h) - range) / (reach(a + 0.01, h) - reach(a, h) + 1e-6) * 0.01
  return clamp(a, -0.12, 0.7)
}
export function reach(a: number, h = 2.4) {
  const u = V * Math.sin(a)
  return (V * Math.cos(a) * (u + Math.sqrt(Math.max(0, u * u + 2 * G * h)))) / G
}
const SIZE = { big: { l: 13.2, b: 4.3, deck: 5.2, rig: 17 }, small: { l: 4.4, b: 1.6, deck: 1.9, rig: 5.5 } }
const P = { x: 0, z: 0 }
/** `n` metres from p along a heading, without a new object each frame */
const probe = (p: Point, yaw: number, n: number) => ((P.x = p.x + Math.sin(yaw) * n), (P.z = p.z - Math.cos(yaw) * n), P)

export class Gunnery {
  balls: Ball[] = []
  shot: Shot = 'round'
  /** The side being laid, how long, and the range the guns are laid for */
  aiming: -1 | 0 | 1 = 0
  held = 0
  range = 40
  /** Seconds until each bank can fire: port, starboard; and what a full reload takes now */
  reload: [number, number] = [0, 0]
  full = 5
  hits = 0
  /** Your own ship in a hunt: what has been done to her */
  readonly mine = { rudder: 1, sails: 1, holes: 0, fire: 0, blaze: 0, burnT: 0 }
  readonly cargo: Cargo[] = []
  readonly flashes: Flash[] = []
  readonly falling: Flash[] = []
  private flash(x: number, y: number, z: number, size: number) {
    if (this.flashes.length > 23) this.flashes.shift()
    this.flashes.push({ x, y, z, born: this.s.time, size })
  }
  private readonly ships = new WeakMap<Mob, Ship>()
  private queue: { delay: number; side: -1 | 1; gun: number; range: number; shot: Shot; by: Mob | null; mul: number; ax: number; az: number; volley?: Volley }[] = []
  /** Where your last broadside went, in a word, and how many of its six guns told */
  verdict: { text: string; n: number; at: number } | null = null
  private pumpT = 0
  private taken = 0
  private takenT = 0
  private takenBy: Mob | undefined
  private fresh = true
  /** Your deck's roll under the guns, and how fast it is coming up: a roll toward a side throws that side's shot long */
  roll = 0
  rise = 0
  private lastYaw = 0
  private braceSaid = false
  private lost = false
  private foe: { m: Mob; c: Captain; t: number } | null = null
  private wind = 0
  private windT = -9
  private smokeT = 0
  private raked = -9
  /** The gunner's camera, like the angler's (engine.ts): out over the rail that is laid, and on through the volley */
  readonly cam = { k: 0, x: 0, y: 0, z: 0, ax: 0, ay: 0, az: 0 }
  private camSide: -1 | 1 = 1
  private camYaw = 0
  private after = 0
  private kick = 0
  private lookYaw = 0
  private lookPitch = 0
  private sea = 0
  constructor(private readonly w: Waters) {}
  private get s() {
    return this.w.sim
  }
  /** A corsair hunt is on: the harder rules apply to these ships and to yours; story fights keep their own */
  private get hunting() {
    return this.s.combat.reward.startsWith('hunt_')
  }
  ship(m: Mob): Ship {
    let v = this.ships.get(m)
    if (!v) this.ships.set(m, (v = { rudder: 1, sails: 1, crew: 1, holes: 0, fire: 0, reload: [2 + Math.random() * 2, 2 + Math.random() * 2], v: 3, turn: 0, tack: m.index % 2 ? 1 : -1, aim: 0, charge: 6, run: 0, tangle: 0, bite: 0, jolt: 0, big: m.max > 235, rammed: false, struck: false, habit: 'line', hole: 0, struckAt: 0, boarded: false, blaze: 0, burnT: 0, mast: 2, flee: 0, aimX: 0, aimZ: 0 }))
    return v
  }
  shots(): Shot[] {
    return ['round', ...(this.w.perk('chain') ? ['chain' as const] : []), ...(this.w.perk('grape') ? ['grape' as const] : [])]
  }
  cycle(d = 1) {
    const all = this.shots(), n = (all.indexOf(this.shot) + d + all.length) % all.length
    if (all.length < 2) return this.s.brief('Gunnery teaches other shot', 1.4)
    this.shot = all[n]
    sound.play('select')
    this.s.brief(`${SHOTS[this.shot].name} · ${SHOTS[this.shot].hint}`, 1.8)
  }
  /** Weak enough to board: few hands left, or she is half sunk */
  boardable(m: Mob) {
    const v = this.ship(m)
    return v.struck || v.crew < 0.5 || m.hp < m.max * 0.42
  }
  /** A hit still shaking a hull, for the eye */
  shudder(p: Point) {
    return this.ships.get(p as Mob)?.jolt ?? 0
  }
  /** Water between your planks and hers, less than none where the hulls overlap. Leaves the way apart in K */
  private clear(m: Mob, v: Ship) {
    const s = this.s, a = s.j.aboard >= 4 ? SIZE.big : SIZE.small, b = v.big ? SIZE.big : SIZE.small
    keels(s.j, s.boatYaw, a.l * 0.7, m, m.yaw, b.l * 0.7)
    return K.gap - a.b - b.b - 0.4
  }
  /** The nearest ship close enough to take. A struck one lies still, so a wider berth will do */
  alongside(): Mob | undefined {
    const s = this.s, near = s.j.tidePath.includes(15) ? 17 : 11.5
    let best: Mob | undefined, bd = 1e9
    for (const m of s.combat.mobs) {
      if (!m.boat || m.hp <= 0) continue
      const d = dist(s.j, m), v = this.ship(m)
      // hulls are solid, so plank against plank is alongside however long the two ships lie
      if (d < bd && (d < (v.struck ? Math.max(near, v.big ? 21 : 15.5) : near) || (s.sailing && this.clear(m, v) < 2.5)) && this.boardable(m)) (best = m), (bd = d)
    }
    return best
  }
  /** Boarded whole: the richer prize. Sinking her leaves only what floats up */
  prize(m: Mob) {
    const s = this.s, big = this.ship(m).big
    s.life.spill(s.j, { gold: big ? 90 : 45, xp: big ? 70 : 35, rolls: big ? ['elite', 'foot'] : ['foot'], give: { part: big ? 2 : 1 } })
    s.brief('Taken whole · her hold is yours', 2.4, true)
  }
  /** The guns of a big ship: hold a side to lay them, let go to fire. A tap trusts the gun captain */
  control(i: Input, skip?: string) {
    const s = this.s
    for (const side of [-1, 1] as const) {
      const key = side < 0 ? 'sunburst' : 'call'
      if (skip === key) continue
      if (i.hit(key)) {
        const bank = side < 0 ? 0 : 1
        if (this.reload[bank] > 0) s.brief(`${side < 0 ? 'Port' : 'Starboard'} reloading · ${this.reload[bank].toFixed(1)} s`, 1.1)
        else (this.aiming = side), (this.held = 0)
      }
      if (this.aiming === side && !i.holding(key)) {
        i.lifted(key)
        this.fire(side, this.held < 0.22 ? undefined : this.range)
        this.aiming = 0
      }
    }
  }
  target(side: -1 | 1) {
    const s = this.s, j = s.j, beam = s.boatYaw + (side * Math.PI) / 2
    let best: Mob | undefined, bd = 125
    for (const m of s.combat.mobs) {
      if (!m.boat || m.hp <= 0 || this.ship(m).struck) continue
      const d = dist(j, m)
      if (d < bd && Math.abs(delta(beam, angle(j, m))) < 0.8) (best = m), (bd = d)
    }
    return best
  }
  /** Metres to what this side would hit with the shot that is loaded, or 0 with nothing in its arc and reach */
  reach(side: -1 | 1) {
    const m = this.target(side), d = m ? dist(this.s.j, m) : 0
    return d <= SHOTS[this.shot].range ? d : 0
  }
  /** Theirs: guns being laid can still be turned away from; shot on its way can only be braced for */
  get incoming(): '' | 'aiming' | 'firing' {
    const s = this.s, j = s.j
    if (this.balls.some((b) => b.by && dist(b, j) < 36) || this.queue.some((q) => q.by && dist(q.by, j) < 118)) return 'firing'
    return s.combat.live.some((m) => m.boat && m.wind > 0 && dist(m, j) < 115) ? 'aiming' : ''
  }
  /** Behind the rail: combat.ts takes the sting out of what lands */
  get braced() {
    return this.s.sailing && this.s.input.holding('jump')
  }
  fire(side: -1 | 1, laid?: number) {
    const s = this.s, j = s.j, bank = side < 0 ? 0 : 1
    if (!s.sailing || j.aboard < 4 || this.reload[bank] > 0) return
    const lvl = this.w.level('gunnery'), m = this.target(side), d = m ? dist(j, m) : 60
    this.full = Math.max(2.4, (5.4 - j.ship.tiers[2] * 0.4) * (1 - 0.012 * lvl))
    this.reload[bank] = this.full
    // the gun captain's guess: right on average, and closer with practice
    const range = laid ?? clamp(d + (Math.random() - 0.5) * d * (0.34 - 0.011 * lvl), 14, SHOTS[this.shot].range)
    const double = this.fresh && this.w.perk('double')
    this.fresh = false
    if (s.field) s.field.shots++
    sound.play('burst')
    this.camSide = side
    this.after = 1.7
    const volley: Volley = { x: j.x, z: j.z, mark: m, left: 6, hit: 0, short: 0, over: 0, wide: 0, rake: false }
    for (let gun = 0; gun < 6; gun++) this.queue.push({ delay: gun * 0.06, side, gun, range, shot: this.shot, by: null, mul: double ? 2 : 1, ax: 0, az: 0, volley })
  }
  private gun(q: (typeof this.queue)[number]) {
    const s = this.s, m = q.by, at: Point = m ?? s.j, yaw = m ? m.yaw : s.boatYaw, v = m ? this.ship(m) : null, big = v ? v.big : true
    if (m ? m.hp <= 0 || v!.struck : !s.sailing || s.j.hull <= 0) return
    const beam = yaw + (q.side * Math.PI) / 2, n = q.gun, lvl = this.w.level('gunnery'), spread = m ? 0.05 : 0.034 * (1 - 0.018 * lvl)
    const p = step(step(at, yaw, big ? n * 1.8 - 5 : n * 1.3 - 1.3), beam, big ? 4.05 : 1.4), deck = s.surface(at) + (big ? 2.9 : 1.1)
    // guns lead: they are laid where she will be. A corsair laid hers when the ports opened, so a turn since then throws her off
    let aimed: Point | null = m ? { x: q.ax, z: q.az } : null
    const o = m ? undefined : this.target(q.side)
    if (o) aimed = step(o, o.yaw, this.ship(o).v * (dist(at, o) / V) * 0.95)
    const lay = aimed && Math.abs(delta(beam, angle(p, aimed))) < 0.62 ? angle(p, aimed) : beam
    const dir = lay + (Math.random() - 0.5) * spread * 2, tilt = elevate(q.range, deck) + (Math.random() - 0.5) * spread * 0.55 + (m ? 0 : this.roll * q.side * 0.35)
    const up = !m && this.rise * q.side > 0.004 && this.w.perk('uproll') ? 1.25 : 1, grape = q.shot === 'grape'
    const each = (m ? m.power * (this.hunting ? (this.w.huntTier < 2 ? 1 : this.w.huntTier < 3 ? 0.56 : big ? 0.38 : 0.44) : big ? 0.74 : 0.62) : 19 + 3.6 * s.j.ship.tiers[2] + 0.45 * lvl) * q.mul * up
    const hot = v ? v.habit === 'fire' : q.shot === 'round' && this.w.perk('hotshot')
    const tag = q.volley && { v: q.volley, left: grape ? 3 : 1, hit: false }
    for (let k = 0; k < (grape ? 3 : 1); k++) {
      const a = dir + (grape ? (Math.random() - 0.5) * 0.12 : 0), e = tilt + (grape ? (Math.random() - 0.5) * 0.05 : 0), c = V * Math.cos(e)
      this.balls.push({ x: p.x, z: p.z, y: deck, vx: Math.sin(a) * c, vz: -Math.cos(a) * c, vy: V * Math.sin(e), shot: q.shot, by: m, dmg: grape ? each * 0.3 : each, age: 0, big, hot, tag })
    }
    if (!m) {
      s.marine.recoil += (q.side * 0.074) / 6
      s.marine.fired[(q.side < 0 ? 0 : 6) + n] = s.time
      s.shake = n ? Math.max(s.shake, 0.22) : 0.42
      this.kick = Math.min(1, this.kick + 0.45)
    }
    s.emit({ kind: 'gun', p, y: deck, angle: beam, color: 0xffb563, radius: big ? 1 : 0.62 })
    this.flash(p.x + Math.sin(beam) * 1.1, deck + 0.15, p.z - Math.cos(beam) * 1.1, big ? 1.35 : 0.8)
    if (n % 2 || m) sound.play('report')
  }
  update(dt: number) {
    const s = this.s, j = s.j, big = s.sailing && j.aboard >= 4
    let boats = false
    for (const m of s.combat.mobs) if (m.boat && m.hp > 0) (boats = true), this.wear(m, this.ship(m), dt)
    // braced, the crew takes cover: half the hurt, and nobody at the guns
    const braced = boats && big && this.hunting && s.input.holding('jump')
    if (braced && !this.braceSaid) (this.braceSaid = true), s.brief('Braced · heads down, the guns wait', 1.8)
    if (!braced) {
      this.reload[0] = Math.max(0, this.reload[0] - dt)
      this.reload[1] = Math.max(0, this.reload[1] - dt)
    }
    if (big) {
      const { roll, level } = s.hull(j, s.boatYaw, true)
      this.sea = level
      this.rise = mix(this.rise, (roll - this.roll) / Math.max(dt, 1e-3), clamp(dt * 8))
      this.roll = roll
    } else this.aiming = 0
    if (this.aiming) {
      this.held += dt
      const far = SHOTS[this.shot].range
      this.range = this.held < 0.22 ? 14 : 14 + (far - 14) * (0.5 - 0.5 * Math.cos((this.held - 0.22) * 1.9))
    }
    this.frame(dt)
    if (!boats) (this.fresh = true), (this.braceSaid = false)
    if (this.queue.length) {
      let n = 0
      for (const q of this.queue) {
        if ((q.delay -= dt) > 0) this.queue[n++] = q
        else this.gun(q)
      }
      this.queue.length = n
    }
    if (this.balls.length) this.fly(dt)
    // a volley lands as one blow: the mercy after a hit would swallow every ball but the first
    if (this.taken > 0 && (this.takenT -= dt) <= 0 && s.combat.safe <= 0) {
      const n = this.taken
      this.taken = 0
      s.combat.damage(n, this.takenBy)
    }
    this.damaged(dt, boats, braced)
    const f = this.foe
    if (f && f.m.hp <= 0) this.beat(f)
    else if (f && !s.combat.mobs.includes(f.m)) this.foe = null
    if (this.cargo.length) this.salvage(dt)
    while (this.flashes.length && s.time - this.flashes[0].born > 0.14) this.flashes.shift()
    while (this.falling.length && s.time - this.falling[0].born > 3.5) this.falling.shift()
    if (this.lost) this.rescue()
    // spare timber mends her between volleys
    if (big && s.inBattle && s.input.hit('eat')) {
      const top = vessels[j.aboard].hull + 100 * j.ship.tiers[0], o = this.mine, hurt = j.hull < top - 5 || o.holes > 0 || o.fire > 0 || o.rudder < 1 || o.sails < 1
      if ((j.inventory.part ?? 0) > 0 && hurt) {
        add(j.inventory, 'part', -1)
        j.hull = Math.min(top, j.hull + top * 0.16)
        o.holes = o.fire = o.blaze = 0
        o.rudder = 1
        o.sails = Math.min(1, o.sails + 0.5)
        s.brief(`Patched and doused · ${j.inventory.part ?? 0} ship parts left`, 1.6)
        sound.play('step')
      } else s.brief(!hurt ? 'The hull is sound' : 'No ship parts to patch with', 1.4)
    }
  }
  private frame(dt: number) {
    const s = this.s, j = s.j, c = this.cam, i = s.input, on = s.sailing && j.aboard >= 4 && (this.aiming !== 0 || this.after > 0)
    this.after = Math.max(0, this.after - dt)
    this.kick *= Math.exp(-dt * 7)
    c.k = mix(c.k, on ? 1 : 0, clamp(dt * (on ? 4.5 : 2.6)))
    if (!on && (c.k < 0.004 || !s.sailing)) return void (c.k = this.lookYaw = this.lookPitch = 0)
    if (!on) return
    const side = this.aiming || this.camSide, beam = s.boatYaw + (side * Math.PI) / 2, foe = this.target(side)
    const bear = foe ? delta(beam, angle(probe(j, beam, 4.2), foe)) : 0
    // the player's own look turns the view from here on; nothing pulls it back
    this.lookYaw = clamp(this.lookYaw + i.spin + dt * 2.14 * (+i.holding('lookRight') - +i.holding('lookLeft')), -0.9, 0.9)
    this.lookPitch = clamp(this.lookPitch + i.pitch + dt * 1.3 * (+i.holding('lookDown') - +i.holding('lookUp')), -0.25, 0.4)
    const want = beam + clamp(bear, -0.6, 0.6)
    this.camYaw = c.k < 0.12 ? want : this.camYaw + delta(this.camYaw, want) * clamp(dt * 7)
    const shove = s.settings.motion ? this.kick : 0, back = 6.2 + shove * 1.4, fx = Math.sin(this.camYaw), fz = -Math.cos(this.camYaw)
    // inboard of the far rail and aft of the mainmast, looking over the firing rail at her (or where the shot will fall)
    c.x = j.x - fx * back - Math.sin(s.boatYaw) * 4.5
    c.z = j.z - fz * back + Math.cos(s.boatYaw) * 4.5
    c.y = this.sea + 9 + this.lookPitch * 8
    const far = foe ? dist(j, foe) : 45, yaw = Math.atan2(j.x + fx * far - c.x, c.z - j.z - fz * far) + this.lookYaw
    c.ax = c.x + Math.sin(yaw) * 40
    c.az = c.z - Math.cos(yaw) * 40
    c.ay = c.y - 40 * Math.tan(0.23 + this.lookPitch - shove * 0.035)
  }
  /** Flood, flame, and the patience of a struck ship */
  private wear(m: Mob, v: Ship, dt: number) {
    const s = this.s
    v.jolt = Math.max(0, v.jolt - dt * 2.4)
    if (v.struck) {
      // she lies hove to until you take her; ignored for long enough, she founders
      if (s.time - v.struckAt > 45 && dist(s.j, m) > 30) {
        v.boarded = true
        s.brief('She founders', 2)
        s.combat.hit(m, m.max, 0, 0, true)
      }
      return
    }
    if (v.fire > 0) {
      v.blaze ||= 1
      if ((v.burnT += dt) > 3) (v.burnT = 0), (v.blaze = Math.min(3, v.blaze + 1))
      // hands put it out: a thinned crew cannot
      if ((v.fire -= dt * (0.4 + 0.6 * v.crew)) <= 0) v.fire = v.blaze = v.burnT = 0
    }
    if ((v.hole += dt) < 0.5) return
    v.hole -= 0.5
    const loss = v.holes * 0.42 + v.blaze * 3
    if (!loss) return
    if (v.blaze) {
      v.sails = Math.max(0, v.sails - 0.008 * v.blaze)
      this.masts(m, v)
      s.emit({ kind: 'strike', p: step(m, m.yaw, (Math.random() - 0.5) * (v.big ? 12 : 4)), y: s.surface(m) + (v.big ? 3 : 1), radius: 0.25 + 0.2 * v.blaze, color: 0xff7a2c, angle: 0 })
    } else if (v.holes > 2) s.emit({ kind: 'spray', p: step(m, m.yaw + Math.PI / 2, v.big ? 4.3 : 1.6), y: s.surface(m) + 0.2, radius: 0.8, color: 0xdff4f6, angle: m.yaw })
    s.combat.hit(m, loss * 0.5, 0, 0, true, -11)
  }
  private masts(m: Mob, v: Ship) {
    const s = this.s, mast = v.sails <= 0.05 ? 0 : v.sails <= 0.45 ? 1 : 2
    if (mast >= v.mast) return
    v.mast = mast
    s.brief(mast ? 'Her foremast goes over the side' : 'Her masts are down · she cannot run', 2.2, true)
    s.emit({ kind: 'splash', p: step(m, m.yaw + Math.PI / 2, v.big ? 7 : 3), y: s.surface(m), radius: 2.4, color: 0xdff4f6, angle: 0 })
    s.emit({ kind: 'spark', span: 0, p: { x: m.x, z: m.z }, y: s.surface(m) + (v.big ? 7 : 3), radius: 2, color: 0x8a6136, angle: 0 })
    // spars and canvas come down around the foot of the mast
    for (let k = 0; k < 5; k++) {
      const p = probe(m, m.yaw, (k - 2) * (v.big ? 2.2 : 0.7)), side = k & 1 ? 1 : -1
      this.falling.push({ x: p.x + Math.cos(m.yaw) * side * (v.big ? 3 : 1), z: p.z + Math.sin(m.yaw) * side * (v.big ? 3 : 1), y: s.surface(m) + (v.big ? 11 + k : 4), born: s.time + k * 0.12, size: v.big ? 1.6 : 0.7 })
    }
    sound.play('chop')
  }
  private fly(dt: number) {
    const s = this.s
    let n = 0
    for (const b of this.balls) {
      b.age += dt
      b.vy -= G * dt
      b.x += b.vx * dt
      b.z += b.vz * dt
      b.y += b.vy * dt
      if (b.by ? this.struckYou(b) : this.struckThem(b)) {
        this.landed(b)
        continue
      }
      const sea = s.surface(b)
      if (b.y < sea) {
        const deep = s.floor(b) < -0.4
        s.emit({ kind: deep ? 'splash' : 'spray', p: b, y: sea, angle: 0, color: 0xdff4f6, radius: b.shot === 'grape' ? 0.7 : 1.7 })
        if (deep && b.shot !== 'grape') s.emit({ kind: 'splash', p: b, y: sea + 2.2, angle: 0, color: 0xffffff, radius: 1.2 })
      } else if (b.age < 6) {
        this.balls[n++] = b
        continue
      }
      this.landed(b)
    }
    this.balls.length = n
  }
  /** One ball is done. With the last of a broadside comes the word on where it went, so the next can be laid better */
  private landed(b: Ball) {
    const t = b.tag
    if (!t || --t.left > 0) return
    const v = t.v, o = v.mark
    if (!t.hit && o) {
      const past = dist(v, b) - dist(v, o)
      if (past < -5) v.short++
      else if (past > 5) v.over++
      else v.wide++
    }
    if (--v.left > 0) return
    const n = v.hit
    const text = n === 6 ? 'Perfect broadside' : n && v.rake ? 'Raked her' : n >= 4 ? 'Well laid' : n ? 'Some strike' : !o ? 'No one in the arc' : v.short >= v.over && v.short >= v.wide ? 'Short' : v.over >= v.wide ? 'Over' : 'Wide'
    this.verdict = { text, n, at: this.s.time }
    if (n && this.s.field) this.s.field.volleysLanded++
    if (n === 6) this.w.gain('gunnery', 8, true)
    else if (n && v.rake) this.w.gain('gunnery', 6, true)
  }
  /** A corsair's ball against you: true when it stops here */
  private struckYou(b: Ball) {
    const s = this.s, j = s.j
    if (!s.sailing) {
      if (!s.swimming || Math.hypot(b.x - j.x, b.z - j.z) >= 1.4 || b.y >= s.y + 1.2) return false
      this.taken += b.dmg * 0.6
      this.takenBy = b.by!
      this.takenT = 0.1
      return true
    }
    if (!this.inside(b, j, s.boatYaw, j.aboard >= 4)) return false
    const end = this.rake(b, s.boatYaw), o = this.mine
    this.taken += b.dmg * (end ? 1.35 : 1) * (b.shot === 'chain' ? 0.45 : 1)
    this.takenBy = b.by!
    if (this.takenT <= 0) this.takenT = 0.16
    if (this.hunting && j.aboard >= 4) {
      const stern = (b.x - j.x) * Math.sin(s.boatYaw) - (b.z - j.z) * Math.cos(s.boatYaw) < -6
      if (b.shot === 'chain') o.sails = Math.max(0.2, o.sails - 0.09)
      else if (b.y - s.surface(j) < 1.6 && o.holes < 4 && Math.random() < 0.1) (o.holes++), s.brief(`Holed below the waterline · ${s.key('eat')} to patch`, 2)
      if (b.hot && Math.random() < 0.12) {
        if (!o.fire) s.brief(`Fire on deck · hold ${s.key('jump')} to smother it`, 2.4, true)
        o.fire = 10
      }
      if (stern && o.rudder > 0.45 && Math.random() < 0.2) (o.rudder -= 0.2), s.brief('Your rudder is hit · she answers slowly', 2, true)
    }
    this.splinters(b, s.boatYaw, 1.3)
    return true
  }
  private struckThem(b: Ball) {
    for (const m of this.s.combat.mobs) {
      if (!m.boat || m.hp <= 0) continue
      const v = this.ship(m), part = this.inside(b, m, m.yaw, v.big)
      if (!part) continue
      if (b.tag) {
        if (!b.tag.hit) (b.tag.hit = true), b.tag.v.hit++
        if (this.rake(b, m.yaw)) b.tag.v.rake = true
      }
      this.strike(b, m, v, part)
      if (part === 'hull' || b.shot !== 'round') return true
      b.dmg *= 0.5 // a round shot goes on through canvas
      b.vx *= 0.8
      b.vz *= 0.8
    }
    return false
  }
  private splinters(b: Ball, yaw: number, radius: number) {
    const p = { x: b.x, z: b.z }
    this.flash(b.x - b.vx * 0.012, b.y, b.z - b.vz * 0.012, Math.min(1.3, radius * 0.8))
    this.s.emit({ kind: 'strike', p, y: b.y, angle: yaw, color: 0xffab62, radius })
    this.s.emit({ kind: 'spark', span: 0, p, y: b.y, angle: yaw, color: 0x9a6b3f, radius })
  }
  private inside(b: Ball, p: Point, yaw: number, big: boolean): 'hull' | 'rig' | null {
    const z = big ? SIZE.big : SIZE.small, dx = b.x - p.x, dz = b.z - p.z, a = dx * Math.sin(yaw) - dz * Math.cos(yaw), c = dx * Math.cos(yaw) + dz * Math.sin(yaw), h = b.y - this.s.surface(p)
    // the waterline narrows to bow and stern
    const beam = z.b * Math.sqrt(Math.max(0, 1 - (a / z.l) ** 4))
    if (Math.abs(a) < z.l && Math.abs(c) < beam && h < z.deck && h > -1.4) return 'hull'
    return Math.abs(a) < z.l * 0.62 && Math.abs(c) < 1.1 && h >= z.deck && h < z.rig && Math.random() < 0.5 ? 'rig' : null
  }
  /** End-on through the length of her, the worst place to be hit: 1 in at the bow, 2 in at the stern, 0 neither */
  private rake(b: Ball, yaw: number) {
    const c = Math.cos(delta(yaw, Math.atan2(b.vx, -b.vz)))
    return c > 0.82 ? 2 : c < -0.82 ? 1 : 0
  }
  private strike(b: Ball, m: Mob, v: Ship, part: 'hull' | 'rig') {
    const s = this.s, z = v.big ? SIZE.big : SIZE.small
    v.jolt = Math.max(v.jolt, 1)
    this.splinters(b, m.yaw, part === 'rig' ? 0.7 : b.shot === 'grape' ? 0.8 : 1.6)
    // shot already in the air when she struck does her no more harm
    if (v.struck && s.time - b.age <= v.struckAt) return
    const end = this.rake(b, m.yaw), mult = end ? 1.8 : 1, h = b.y - s.surface(m)
    const stern = (b.x - m.x) * Math.sin(m.yaw) - (b.z - m.z) * Math.cos(m.yaw) < -z.l * 0.4
    // a corsair's planking is thick in a hunt: a duel is minutes, not one good volley
    let n = b.dmg * mult * (this.hunting ? (!v.big ? 0.62 : this.w.huntTier < 3 ? 0.4 : 0.48) : 1)
    if (b.shot === 'chain') {
      v.sails = Math.max(0, v.sails - (part === 'rig' ? 0.17 : 0.07) * mult)
      n *= 0.35
      this.masts(m, v)
    } else if (b.shot === 'grape') {
      v.crew = Math.max(0, v.crew - 0.036 * mult * (v.big ? 1 : 1.8))
      n *= 0.45
    } else if (part === 'rig') {
      v.sails = Math.max(0, v.sails - 0.05)
      n *= 0.3
      this.masts(m, v)
    } else {
      v.crew = Math.max(0, v.crew - 0.012 * mult)
      if (h < 1.5 && v.holes < 6) v.holes++
      if (b.hot && Math.random() < 0.16) v.fire = Math.max(v.fire, 9)
      if (stern && Math.random() < (end === 2 ? 0.45 : 0.2) && v.rudder > 0) {
        const was = v.rudder
        v.rudder = Math.max(0, was - 0.25)
        if (was > 0.3 && v.rudder <= 0.3) s.brief('Her rudder is shot away · she circles', 2.4, true)
        else if (was === 1) s.brief('Rudder hit', 1.4)
      }
    }
    if (end && s.time - this.raked > 2.5) {
      this.raked = s.time
      s.brief(end === 2 ? 'Raked through her stern' : 'Raked through her bow', 1.6, true)
    }
    this.hits++
    this.w.gain('gunnery', end ? 2 : 1.1, true)
    s.combat.hit(m, n, 0, 0, true)
    if (!v.struck && m.hp > 0 && (v.crew <= 0.12 || (m.hp < m.max * 0.16 && Math.random() < 0.1))) this.strikes(m, v)
  }
  private strikes(m: Mob, v: Ship) {
    const s = this.s
    v.struck = true
    v.struckAt = s.time
    v.fire = v.blaze = v.holes = v.aim = v.flee = v.run = v.tangle = 0
    m.wind = 0
    s.brief(`She strikes her colours · board her with ${s.key('dive')}`, 3.4, true)
    sound.play('clear')
    if (this.foe?.m === m) s.life.herald(this.foe.c.name, `“${this.foe.c.won}”`, 'contract', 4)
  }
  /** Every blow on a hull passes here (Combat.hit): a hunted corsair strikes before she can sink */
  spare(m: Mob, n: number) {
    const left = this.spared(m, n)
    if (m.hp > 0 && left >= m.hp) this.spill(m)
    return left
  }
  /** A hull that goes down gives up her deck cargo. One you board keeps it, and a captain's comes up as her own */
  private spill(m: Mob) {
    const s = this.s, v = this.ship(m), n = v.big ? 6 : 3
    if (m.claimed || v.captain) return
    for (let k = 0; k < n && this.cargo.length < 18; k++) {
      const a = ((k + Math.random()) / n) * tau, p = step(m, a, 2 + Math.random() * 6)
      if (s.floor(p) < -0.8) this.cargo.push({ x: p.x, z: p.z, born: s.time, yaw: a * 2.3, kind: KINDS[Math.floor(Math.random() * KINDS.length)], vx: Math.sin(a) * 1.4, vz: -Math.cos(a) * 1.4 })
    }
  }
  private spared(m: Mob, n: number) {
    const v = this.ship(m)
    if (v.boarded || n >= m.max) return n
    if (v.struck) return this.s.time - v.struckAt < 1.5 ? 0 : n
    if (!this.hunting || m.hp - n > m.max * STRIKE) return n
    this.strikes(m, v)
    return Math.max(0, m.hp - m.max * AFLOAT)
  }
  /** What has been done to your own ship, in a hunt */
  private damaged(dt: number, fighting: boolean, braced: boolean) {
    const s = this.s, j = s.j, o = this.mine
    if (!fighting || !s.sailing) {
      o.rudder = o.sails = 1
      o.holes = o.fire = o.blaze = o.burnT = 0
      this.lastYaw = s.boatYaw
      return
    }
    if (o.fire > 0) {
      o.blaze ||= 1
      if ((o.burnT += dt) > 4) (o.burnT = 0), (o.blaze = Math.min(3, o.blaze + 1))
      if ((o.fire -= dt * (braced ? 5 : 1)) <= 0) (o.fire = o.blaze = o.burnT = 0), s.brief('The fire is out', 1.4)
      if ((this.smokeT += dt) > 0.4) {
        this.smokeT = 0
        s.emit({ kind: 'strike', p: step(j, s.boatYaw, (Math.random() - 0.5) * 12), y: s.surface(j) + 3, radius: 0.2 + 0.15 * o.blaze, color: 0xff7a2c, angle: 0 })
      }
    }
    // heads down, the hands work the pumps: a hole closed for every four seconds braced
    if (braced && o.holes > 0 && (this.pumpT += dt) > 4) (this.pumpT = 0), o.holes--, s.brief('The pumps close a hole', 1.4)
    // water and flame wear her down but never give the last blow
    const drain = o.holes * 0.3 + o.blaze * 1.2
    if (drain && j.hull > 1) j.hull = Math.max(1, j.hull - drain * dt)
    if (o.sails < 1) {
      const top = 4 + 9 * o.sails
      if (s.sailSpeed > top) s.sailSpeed = mix(s.sailSpeed, top, clamp(dt * 2))
      o.sails = Math.min(1, o.sails + dt * (braced ? 0.035 : 0.012))
    }
    // a hurt rudder gives back part of every turn
    if (o.rudder < 1) s.boatYaw -= delta(this.lastYaw, s.boatYaw) * (1 - o.rudder)
    this.lastYaw = s.boatYaw
  }
  private beat({ m, c, t }: NonNullable<Gunnery['foe']>) {
    const s = this.s, v = this.w.saveNow, id = `captain:${c.id}`, had = v.trials[id]
    this.foe = null
    const time = s.time - t
    v.trials[id] = { best: had?.best ? Math.min(had.best, time) : time, medal: 1, runs: (had?.runs ?? 0) + 1 }
    for (let k = 0; k < 6; k++) {
      const a = k * 1.15 + Math.random(), p = step(m, a, 4 + Math.random() * 11)
      if (s.floor(p) < -0.8 && this.cargo.length < 18) this.cargo.push({ x: p.x, z: p.z, born: s.time, yaw: a * 2.3, kind: 'hold', vx: 0, vz: 0 })
    }
    s.life.herald(`${c.ship} is beaten`, had ? 'Her cargo is on the water · sail over it' : `Trophy · ${c.trophy}. Her cargo is on the water`, 'contract', 4.6)
    if (!had) {
      s.j.stones++
      s.life.spill(s.j, { gold: 120, xp: 140, rolls: ['boss'], magicFind: 150 })
    }
  }
  private salvage(dt: number) {
    const s = this.s, j = s.j, grab = s.sailing ? (j.aboard >= 4 ? 10 : 4.5) : 2.4
    let n = 0
    for (const o of this.cargo) {
      const age = s.time - o.born
      if (o.kind !== 'hold') {
        // flung clear of the wreck, then adrift; never up the beach
        const push = Math.exp(-0.5 * age)
        P.x = o.x + (o.vx * push + 0.12) * dt
        P.z = o.z + (o.vz * push + 0.07) * dt
        if (s.floor(P) < -0.8) (o.x = P.x), (o.z = P.z)
        o.yaw += 0.06 * dt
      }
      if (age > 1.2 && dist(j, o) < grab) {
        const gold = o.kind === 'hold' ? 14 + Math.floor(Math.random() * 18) : Math.round((7 + Math.floor(Math.random() * 10)) * (1 + this.w.huntTier / 10))
        j.gold = Math.min(1e6, j.gold + gold)
        s.life.say('guanín', gold, '#ffd76a')
        if (o.kind !== 'hold') for (const [id, k, name] of SPILL[o.kind]) add(j.inventory, id, k), s.life.say(name, k)
        else if (Math.random() < 0.45) add(j.inventory, 'part'), s.life.say('ship part', 1)
        s.emit({ kind: 'spray', p: { x: o.x, z: o.z }, y: s.surface(o) + 0.2, radius: 1.4, color: 0xfff0c0, angle: 0 })
        sound.play('pickup')
      } else if (age < (o.kind === 'hold' ? 180 : 150)) {
        // a glint now and then, so it is found from the deck
        if (Math.floor((s.time + o.yaw) / 0.9) !== Math.floor((s.time + o.yaw - dt) / 0.9)) s.emit({ kind: 'spark', span: 0, p: { x: o.x, z: o.z }, y: s.surface(o) + 1, radius: 1.3, color: 0xffd76a, angle: 0 })
        this.cargo[n++] = o
      }
    }
    this.cargo.length = n
  }
  /** Your ship went down in a hunt: the corsairs sheer off and the harbour hauls you in. A loss costs little */
  beaten() {
    // with every corsair struck the hunt is won, ship or no ship
    if (this.hunting && this.s.combat.live.some((m) => !this.ship(m).struck)) this.lost = true
  }
  private rescue() {
    const s = this.s, site = +s.combat.reward.split('_')[1], c = this.foe?.c
    this.lost = false
    this.foe = null
    const mark = this.w.saveNow.trials[`hunt:${site}`]
    if (mark?.heat && s.j.settings.difficulty !== 'Story') mark.heat-- // a loss takes the corsairs here down a step
    this.queue.length = this.balls.length = this.taken = 0
    s.combat.reset()
    const at = this.w.board(site), b = { x: at.x, z: at.z }
    s.confine(b, undefined, Math.max(-0.7, s.floor(b)))
    s.j.x = b.x
    s.j.z = b.z
    s.y = Math.max(-0.7, s.floor(b))
    s.swimming = false
    s.slideDur = 0
    s.life.herald(c ? c.name : 'Beaten off', c ? `“${c.lost}”` : 'The harbour boat hauls you ashore. Only your pride is lost', 'danger', 4.6)
  }
  /** A named captain takes command of the big ship of a higher hunt, once */
  private commission(m: Mob, v: Ship) {
    const s = this.s, [, site, tier] = s.combat.reward.split('_'), c = captainFor(+site, +tier)
    if (!c) return
    v.captain = c.name
    v.habit = c.habit
    m.name = c.ship
    // a captain's ship is built to last out a duel
    m.hp = m.max = Math.round(m.max * (+tier < 3 ? 1.8 : c.habit === 'close' ? 1 : 1.2)) // the last rammer never runs: a lighter hull keeps the duel a fair length
    this.foe = { m, c, t: s.time }
    s.life.herald(c.name, `${c.ship} · “${c.before}”`, 'danger', 4.6)
  }
  /** The guns run out: a glow at each port, seen across the water */
  private ports(m: Mob, v: Ship) {
    const s = this.s, beam = m.yaw + (v.aim * Math.PI) / 2, y = s.surface(m) + (v.big ? 1.6 : 0)
    for (let k = 0; k < (v.big ? 4 : 2); k++) s.emit({ kind: 'spark', p: step(step(m, m.yaw, v.big ? k * 3 - 4.5 : k * 1.8 - 0.9), beam, v.big ? 4.3 : 1.6), y, radius: v.big ? 1.6 : 1.1, color: 0xff9a2a, angle: beam })
  }
  /** One tick of an enemy captain: keep the wind gauge, bring the guns to bear, never run aground */
  captain(m: Mob, dt: number) {
    const s = this.s, j = s.j, v = this.ship(m), d = dist(m, j), to = angle(m, j), hard = 1 + this.w.huntTier * 0.1, hunt = this.hunting
    if (hunt && !this.foe && v.big && !v.captain) this.commission(m, v)
    // a first hunt's second launch drives at you from the third harbour on; the last hunt's launch carries hooks
    // set once; the first hunt of all, before any is won, never rams
    if (hunt && !v.big && v.habit === 'line') v.habit = this.w.huntTier > 1 ? 'grapple' : s.combat.mobs[1] === m && +s.combat.reward.split('_')[1] >= 2 && Object.entries(this.w.save.trials).some(([k, t]) => k.startsWith('hunt:') && t.medal > 0) ? 'close' : 'astern'
    if (s.time - this.windT > 1) (this.windT = s.time), (this.wind = tradeWind(m, s.time, s.storm).from)
    m.speed = v.v
    const hands = dt * (0.3 + 0.7 * v.crew)
    v.reload[0] -= hands
    v.reload[1] -= hands
    if (v.tangle) return this.hooked(m, v, dt)
    if (v.struck) v.v = mix(v.v, 0, clamp(dt * 0.8))
    else {
      // beam on at pistol shot or a little more: far off she closes from upwind, too near she sheers away
      // the last hunt's rammer has a consort: she stands off like any other and comes in only on her runs
      const tight = v.habit === 'close' && this.w.huntTier < 3, near = tight ? 17 : v.habit === 'far' ? 54 : v.big ? 34 : 24, far = tight ? 30 : v.habit === 'far' ? 74 : v.big ? 58 : 44
      const off = delta(m.yaw, to)
      if (Math.abs(off) < 0.25 && d < near) v.tack = off > 0 ? -1 : 1
      else if (d > far) v.tack = Math.cos(delta(to + 0.85, this.wind)) > Math.cos(delta(to - 0.85, this.wind)) ? 1 : -1
      let want = to + (d > far * 1.5 ? 0.22 : d > far ? 0.85 : d < near ? 2.05 : 1.45) * v.tack
      // between volleys she works round to your stern, where your guns cannot answer
      if ((v.habit === 'astern' || v.habit === 'grapple') && !v.aim && Math.min(v.reload[0], v.reload[1]) > 1) {
        const q = probe(j, s.boatYaw, v.big ? -36 : -24)
        want = dist(m, q) > 10 ? angle(m, q) : s.boatYaw
      }
      // the run: a rammer drives at where you will be, a grappler makes for your side there
      if (hunt && s.sailing && !v.flee && (v.habit === 'close' || v.habit === 'grapple')) {
        const hooks = v.habit === 'grapple'
        if (v.run > 0) {
          if ((v.run -= dt) <= 0 || (!hooks && d < 16 && Math.abs(off) > 1.6)) (v.run = 0), (v.charge = 8)
        } else if ((v.charge -= dt) <= 0 && !v.aim && d < 60 && (hooks || (d > 16 && Math.abs(off) < 1.7)) && v.crew >= 0.3 && v.sails > 0.3 && v.rudder > 0.3) {
          v.run = 12
          s.brief(hooks ? 'Hooks out · she makes for your side' : `She comes about to ram · turn, or hold ${s.key('jump')}`, 2.4, true)
          sound.play('tell')
        }
        if (v.run > 0) {
          let q: Point = probe(j, s.boatYaw, s.sailSpeed * clamp(d / 11, 0, 2.6))
          if (hooks) q = step(q, s.boatYaw + (delta(s.boatYaw, angle(j, m)) > 0 ? 1 : -1) * (Math.PI / 2), 5)
          want = angle(m, q)
        }
      }
      if (hunt && !v.flee && m.hp < m.max * 0.34 && v.habit !== 'close') {
        v.flee = 1
        v.run = 0
        s.brief(this.w.perk('chain') ? 'She runs · chain shot will stop her' : 'She runs · stay on her', 2.4)
      }
      if (v.flee === 1) {
        want = to + Math.PI
        if (d > 90) v.flee = 2 // cornered or clear, she turns to fight
      }
      if (v.rudder <= 0.3) want = m.yaw + 2
      if (s.floor(probe(m, m.yaw, 16 + v.v * 3)) > -2.2) {
        const l = s.floor(probe(m, m.yaw - 0.9, 24)), r = s.floor(probe(m, m.yaw + 0.9, 24))
        want = m.yaw + (l < r ? -1.4 : 1.4)
        v.tack = l < r ? -1 : 1
      }
      for (const o of s.combat.mobs) if (o !== m && o.boat && o.hp > 0 && dist(o, m) < 24) want += delta(want, angle(o, m)) * 0.4
      // no ship sails into the eye of the wind at full speed
      const eye = Math.abs(delta(m.yaw, this.wind)), point = eye < 0.65 ? 0.62 : eye < 1.5 ? 0.88 : 1
      const top = (v.big ? 6.6 : 8.2) * (0.12 + 0.88 * v.sails) * hard * point * (v.flee === 1 ? 0.85 : v.run > 0 ? (v.big ? 1.5 : 1.35) : 1)
      v.turn = mix(v.turn, clamp(delta(m.yaw, want) * 1.5, -1, 1) * (v.big ? 0.36 : 0.74) * (0.4 + 0.6 * v.sails) * (0.3 + 0.7 * v.rudder) * (v.run > 0 ? 1.3 : 1), clamp(dt * 2))
      m.yaw += v.turn * dt
      v.v = mix(v.v, top * (1 - Math.abs(v.turn) * 0.3), clamp(dt * 0.5))
    }
    const p = probe(m, m.yaw, v.v * dt)
    if (s.floor(p) < -1.4) (m.x = p.x), (m.z = p.z)
    else {
      v.v *= 0.9
      m.yaw += dt * 0.5 * v.tack
    }
    this.solid(m, v)
    if (v.habit === 'grapple' && v.run > 0 && s.sailing && s.sailSpeed <= SHAKE && this.clear(m, v) < 2.5) {
      v.run = 0
      v.tangle = dt
      v.bite = v.aim = m.wind = 0
      s.brief('Grappled · sail hard to shake her off', 2.6, true)
      sound.play('chop')
    }
    if (v.struck) return void ((m.wind = 0), (v.aim = 0))
    // every ball that lands flinches her; only a heavy blow holds the gunners up, and none of them cuts the warning short
    if (m.stun > 0.3) return
    // guns run out for most of a second before they speak: the time to turn away, or to brace
    const side = delta(m.yaw, to) > 0 ? 1 : -1, bank = side < 0 ? 0 : 1, bear = Math.abs(delta(m.yaw + (side * Math.PI) / 2, to))
    if (v.aim) {
      const was = m.wind
      m.wind -= dt
      m.intent = to
      if ((was > 0.55 && m.wind <= 0.55) || (was > 0.2 && m.wind <= 0.2)) this.ports(m, v)
      if (m.wind <= 0) {
        const b = v.aim < 0 ? 0 : 1, guns = v.big ? 5 : hunt ? 3 : 2, lay = Math.hypot(v.aimX - m.x, v.aimZ - m.z), err = lay * (0.2 - Math.min(0.1, this.w.huntTier * 0.03))
        v.reload[b] = (v.big ? (v.habit === 'close' ? (this.w.huntTier < 3 ? 5.4 : 8) : 6.2) : 4.6) / hard
        const range = clamp(lay + (Math.random() - 0.5) * err, 10, 110), shot: Shot = v.habit === 'far' && this.mine.sails > 0.55 ? 'chain' : 'round'
        for (let gun = 0; gun < guns; gun++) this.queue.push({ delay: gun * 0.08, side: v.aim, gun, range, shot, by: m, mul: 1, ax: v.aimX, az: v.aimZ })
        m.action = 1
        v.aim = 0
      }
    } else if (v.reload[bank] <= 0 && d < (v.habit === 'far' ? 92 : v.big ? 82 : 60) && bear < 0.5 && v.flee !== 1 && !v.run) {
      v.aim = side
      m.wind = m.windMax = 0.95
      const lead = s.sailing ? s.sailSpeed * (0.95 + d / V) * 0.85 : 0
      v.aimX = j.x + Math.sin(s.boatYaw) * lead
      v.aimZ = j.z - Math.cos(s.boatYaw) * lead
      this.ports(m, v)
      sound.play('tell')
    }
    this.ram(m, v)
  }
  /** Hulls are solid: where two overlap each gives way, the lighter one more */
  private solid(m: Mob, v: Ship) {
    const s = this.s, j = s.j
    if (!s.sailing || v.tangle) return
    const over = -this.clear(m, v)
    if (over <= 0) return
    // keels that cross have no way apart of their own: take it from the middles
    if (K.gap < 0.1) (K.x = j.x - m.x), (K.z = j.z - m.z), (K.gap = Math.hypot(K.x, K.z) || 1)
    const mine = j.aboard >= 4, share = mine ? (v.big ? 0.5 : 0.2) : v.big ? 0.85 : 0.5, nx = (K.x / K.gap) * over, nz = (K.z / K.gap) * over
    P.x = j.x + nx * share
    P.z = j.z + nz * share
    if (s.floor(P) < -1.4 && s.hullClear(P)) (j.x = P.x), (j.z = P.z)
    P.x = m.x - nx * (1 - share)
    P.z = m.z - nz * (1 - share)
    if (s.floor(P) < -1.4) (m.x = P.x), (m.z = P.z)
  }
  /** Hooked on: she rides your side and her men come at the rail until you outrun her, thin them out or she tires */
  private hooked(m: Mob, v: Ship, dt: number) {
    const s = this.s, j = s.j
    v.tangle += dt
    if (!s.sailing || s.sailSpeed > SHAKE || v.tangle > 9 || v.crew < 0.3) {
      v.tangle = 0
      v.charge = 12
      // only speed is your doing; off the deck there is nobody to tell
      if (v.crew < 0.3) s.brief('Her hooks hang empty', 1.8)
      else if (s.sailing) s.brief(s.sailSpeed > SHAKE ? 'You shake her off' : 'She lets go', 1.8)
      return
    }
    const side = delta(s.boatYaw, angle(j, m)) > 0 ? 1 : -1, out = (j.aboard >= 4 ? SIZE.big.b : SIZE.small.b) + SIZE.small.b + 0.5
    const q = step(j, s.boatYaw + (side * Math.PI) / 2, out), k = clamp(dt * 4)
    if (s.floor(q) < -1.4) (m.x = mix(m.x, q.x, k)), (m.z = mix(m.z, q.z, k))
    m.yaw += delta(m.yaw, s.boatYaw) * k
    v.v = m.speed = Math.max(0, s.sailSpeed)
    if ((v.bite += dt) < 1.4) return
    v.bite = 0
    this.taken += m.power * 0.55 * (0.4 + 0.6 * v.crew)
    this.takenBy = m
    if (this.takenT <= 0) this.takenT = 0.1
    s.emit({ kind: 'strike', p: step(j, s.boatYaw + (side * Math.PI) / 2, out - 2), y: s.surface(j) + 2, radius: 0.6, color: 0xffc890, angle: s.boatYaw })
    sound.play('chop')
  }
  /** Bow into plank: speed squared, and the one who shows her side pays most */
  private ram(m: Mob, v: Ship) {
    const s = this.s, j = s.j
    // coming alongside a ship that has struck is boarding, not ramming
    const gap = this.clear(m, v)
    // one contact, one ram: the hulls must part before another blow lands
    if (gap > PARTED) v.rammed = false
    if (!s.sailing || v.rammed || v.struck || v.tangle || gap > 1.2) return
    const mine = j.aboard >= 4, line = K.gap > 0.5 ? Math.atan2(-K.x, K.z) : angle(j, m)
    const vx = Math.sin(s.boatYaw) * s.sailSpeed - Math.sin(m.yaw) * v.v, vz = -Math.cos(s.boatYaw) * s.sailSpeed + Math.cos(m.yaw) * v.v
    const close = vx * Math.sin(line) - vz * Math.cos(line)
    if (close < 2.4) return
    v.rammed = true
    // hers, when she ran at you: her beak takes it well and your planking does not
    const hers = v.run > 0, bow = Math.max(0, Math.cos(delta(s.boatYaw, line))), force = close * close * (mine ? 1.5 : 0.5)
    if (hers) (v.run = 0), (v.charge = 16)
    v.jolt = 1.4
    s.combat.hit(m, force * (hers ? 0.15 : 0.4 + bow), 5, line, true)
    if (!hers && bow > 0.8) v.holes = Math.min(6, v.holes + 1)
    s.combat.damage(hers ? clamp(force * 0.6, m.power * 1.8, 24 + 8 * this.w.huntTier) : force * (mine ? 0.45 : 0.3) * (1.25 - bow), m)
    if (hers && mine && this.hunting && this.mine.holes < 4) this.mine.holes++
    s.sailSpeed *= -0.25
    v.v *= 0.4
    s.shake = 0.4
    s.brief(hers ? 'She rams you!' : bow > 0.8 ? 'Rammed!' : 'Hulls grind together', 1.4)
    s.emit({ kind: 'strike', p: { x: (j.x + m.x) / 2, z: (j.z + m.z) / 2 }, y: s.surface(j) + 1, radius: 2.4, color: 0xffc890, angle: line })
    sound.play('burst')
    if (!hers) this.w.gain('gunnery', 6)
  }
}
