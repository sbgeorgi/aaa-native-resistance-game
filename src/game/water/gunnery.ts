// Fights between boats: every ball is a real shot with a muzzle, an arc and somewhere to land. Hulls hole and flood, sails tear, crews fall,
// and captains sail for the broadside instead of drifting at you. No three.js here.
import type { Input } from '../input'
import type { Mob } from '../combat'
import { add } from '../journey'
import { sound } from '../sound'
import { vessels } from '../catalog'
import { angle, clamp, delta, dist, mix, step, type Point } from '../world'
import type { Waters } from './waters'

export type Shot = 'round' | 'chain' | 'grape'
export const SHOTS: Record<Shot, { name: string; hint: string; range: number }> = {
  round: { name: 'Round shot', hint: 'Holes the hull', range: 105 },
  chain: { name: 'Chain shot', hint: 'Tears the sails', range: 72 },
  grape: { name: 'Grapeshot', hint: 'Clears the deck', range: 42 },
}
export type Ball = Point & { y: number; vx: number; vy: number; vz: number; shot: Shot; by: Mob | null; dmg: number; age: number; hot: boolean; big: boolean }
/** What a fight does to a ship: 1 whole, 0 gone. holes flood her, fire burns her */
export type Ship = { /** 1 steers well, 0 shot away */ rudder: number; /** A named captain commands her */ captain?: string; sails: number; crew: number; holes: number; fire: number; reload: [number, number]; v: number; turn: number; tack: -1 | 1; aim: -1 | 0 | 1; big: boolean; ram: number; struck: boolean }

const V = 74, G = 21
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
  private readonly ships = new WeakMap<Mob, Ship>()
  private queue: { delay: number; side: -1 | 1; gun: number; range: number; shot: Shot; by: Mob | null; mul: number }[] = []
  private taken = 0
  private takenT = 0
  private takenBy: Mob | undefined
  private fresh = true
  private hole = 0
  private roll = 0
  private rise = 0
  constructor(private readonly w: Waters) {}
  private get s() {
    return this.w.sim
  }
  ship(m: Mob): Ship {
    let v = this.ships.get(m)
    if (!v) this.ships.set(m, (v = { rudder: 1, sails: 1, crew: 1, holes: 0, fire: 0, reload: [2 + Math.random() * 2, 2 + Math.random() * 2], v: 3, turn: 0, tack: m.index % 2 ? 1 : -1, aim: 0, big: m.max > 235, ram: 0, struck: false }))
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
    this.s.brief(`${SHOTS[this.shot].name} · ${SHOTS[this.shot].hint}`, 1.4)
  }
  /** Weak enough to board: few hands left, or she is half sunk */
  boardable(m: Mob) {
    const v = this.ship(m)
    return v.struck || v.crew < 0.5 || m.hp < m.max * 0.42
  }
  /** The guns of a big ship: hold a side to lay them, let go to fire. A tap trusts the gun captain */
  control(i: Input, skip?: string) {
    const s = this.s
    for (const [side, key] of [[-1, 'sunburst'], [1, 'call']] as const) {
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
    return s.combat.live.filter((m) => m.boat && dist(j, m) < 125 && Math.abs(delta(beam, angle(j, m))) < 0.8).sort((a, b) => dist(j, a) - dist(j, b))[0]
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
    for (let gun = 0; gun < 6; gun++) this.queue.push({ delay: gun * 0.06, side, gun, range, shot: this.shot, by: null, mul: double ? 2 : 1 })
    s.brief(`${side < 0 ? 'Port' : 'Starboard'} broadside`, 0.9)
  }
  private gun(q: { side: -1 | 1; gun: number; range: number; shot: Shot; by: Mob | null; mul: number }) {
    const s = this.s, m = q.by, at: Point = m ?? s.j, yaw = m ? m.yaw : s.boatYaw, v = m ? this.ship(m) : null, big = v ? v.big : true
    if (m ? m.hp <= 0 || v!.struck : !s.sailing || s.j.hull <= 0) return
    const beam = yaw + (q.side * Math.PI) / 2, n = q.gun, lvl = this.w.level('gunnery'), spread = m ? 0.05 : 0.034 * (1 - 0.018 * lvl)
    const p = step(step(at, yaw, big ? n * 1.8 - 5 : n * 1.6 - 0.8), beam, big ? 4.05 : 1.4), deck = s.surface(at) + (big ? 2.9 : 1.1)
    // guns lead: they are laid where she will be
    const aimed = m ? step(s.j, s.boatYaw, s.sailSpeed * (dist(at, s.j) / V) * 0.92) : (() => { const o = this.target(q.side); return o ? step(o, o.yaw, this.ship(o).v * (dist(at, o) / V) * 0.95) : null })()
    const lay = aimed && Math.abs(delta(beam, angle(p, aimed))) < 0.62 ? angle(p, aimed) : beam
    const dir = lay + (Math.random() - 0.5) * spread * 2, tilt = elevate(q.range, deck) + (Math.random() - 0.5) * spread * 0.55 + (m ? 0 : this.roll * q.side * 0.35)
    const up = !m && this.rise * q.side > 0.004 && this.w.perk('uproll') ? 1.25 : 1, grape = q.shot === 'grape'
    const each = (m ? m.power * (big ? 0.74 : 0.62) : 19 + 3.6 * s.j.ship.tiers[2] + 0.45 * lvl) * q.mul * up
    for (let k = 0; k < (grape ? 3 : 1); k++) {
      const a = dir + (grape ? (Math.random() - 0.5) * 0.12 : 0), e = tilt + (grape ? (Math.random() - 0.5) * 0.05 : 0), c = V * Math.cos(e)
      this.balls.push({ x: p.x, z: p.z, y: deck, vx: Math.sin(a) * c, vz: -Math.cos(a) * c, vy: V * Math.sin(e), shot: q.shot, by: m, dmg: grape ? each * 0.3 : each, age: 0, big, hot: !m && q.shot === 'round' && this.w.perk('hotshot') })
    }
    if (!m) {
      s.marine.recoil += (q.side * 0.074) / 6
      s.marine.fired[(q.side < 0 ? 0 : 6) + n] = s.time
      s.shake = n ? Math.max(s.shake, 0.16) : 0.3
    }
    s.emit({ kind: 'gun', p, y: deck, angle: beam, color: 0xffb563, radius: big ? 1 : 0.62 })
    if (n % 2 || m) sound.play('report')
  }
  update(dt: number) {
    const s = this.s, j = s.j, big = s.sailing && j.aboard >= 4
    this.reload = [Math.max(0, this.reload[0] - dt), Math.max(0, this.reload[1] - dt)]
    if (big) {
      const roll = s.hull(j, s.boatYaw, true).roll
      this.rise = mix(this.rise, (roll - this.roll) / Math.max(dt, 1e-3), clamp(dt * 8))
      this.roll = roll
    } else this.aiming = 0
    if (this.aiming) {
      this.held += dt
      const far = SHOTS[this.shot].range
      this.range = this.held < 0.22 ? 24 : 24 + (far - 24) * (0.5 - 0.5 * Math.cos((this.held - 0.22) * 1.9))
    }
    if (!s.combat.live.some((m) => m.boat)) this.fresh = true
    if (this.queue.length) this.queue = this.queue.filter((q) => {
      if ((q.delay -= dt) > 0) return true
      this.gun(q)
      return false
    })
    if (this.balls.length) this.fly(dt)
    // a volley lands as one blow: the mercy after a hit would swallow every ball but the first
    if (this.taken > 0 && (this.takenT -= dt) <= 0) {
      const n = this.taken
      this.taken = 0
      s.combat.damage(n, this.takenBy)
    }
    for (const m of s.combat.live) if (m.boat) this.sink(m, dt)
    // spare timber mends her between volleys
    if (big && s.inBattle && s.input.hit('eat')) {
      const top = vessels[j.aboard].hull + 100 * j.ship.tiers[0]
      if ((j.inventory.part ?? 0) > 0 && j.hull < top - 5) {
        add(j.inventory, 'part', -1)
        j.hull = Math.min(top, j.hull + top * 0.16)
        s.brief(`Hull patched · ${j.inventory.part ?? 0} ship parts left`, 1.6)
        sound.play('step')
      } else s.brief(j.hull >= top - 5 ? 'The hull is sound' : 'No ship parts to patch with', 1.4)
    }
  }
  private sink(m: Mob, dt: number) {
    const v = this.ship(m), s = this.s
    this.hole += dt
    v.ram = Math.max(0, v.ram - dt)
    const loss = v.holes * 0.42 + (v.fire > 0 ? 5 : 0)
    if (v.fire > 0) v.fire -= dt
    if (loss && this.hole > 0.5) {
      s.combat.hit(m, loss * 0.5, 0, 0, true, -11)
      if (v.fire > 0) s.emit({ kind: 'spark', p: step(m, Math.random() * 6, 3), y: s.surface(m) + 3, radius: 1.6, color: 0xff7a2c, angle: 0 })
    }
    if (this.hole > 0.5) this.hole = 0
  }
  private fly(dt: number) {
    const s = this.s, j = s.j
    this.balls = this.balls.filter((b) => {
      b.age += dt
      b.vy -= G * dt
      b.x += b.vx * dt
      b.z += b.vz * dt
      b.y += b.vy * dt
      if (b.by) {
        if (s.sailing && this.inside(b, j, s.boatYaw, j.aboard >= 4)) {
          this.taken += b.dmg * this.rake(b, s.boatYaw)
          this.takenBy = b.by
          if (this.takenT <= 0) this.takenT = 0.16
          s.emit({ kind: 'strike', p: b, y: b.y, angle: s.boatYaw, color: 0xffab62, radius: 1.3 })
          return false
        }
        if (!s.sailing && s.swimming && Math.hypot(b.x - j.x, b.z - j.z) < 1.4 && b.y < s.y + 1.2) return this.taken += b.dmg * 0.6, this.takenBy = b.by, (this.takenT = 0.1), false
      } else
        for (const m of s.combat.live) {
          if (!m.boat) continue
          const v = this.ship(m), part = this.inside(b, m, m.yaw, v.big)
          if (!part) continue
          this.strike(b, m, v, part)
          if (part === 'hull' || b.shot !== 'round') return false
          b.dmg *= 0.5 // a round shot goes on through canvas
          b.vx *= 0.8
          b.vz *= 0.8
        }
      const sea = s.surface(b)
      if (b.y < sea) {
        s.emit({ kind: s.floor(b) < -0.4 ? 'splash' : 'spray', p: b, y: sea, angle: 0, color: 0xdff4f6, radius: b.shot === 'grape' ? 0.7 : 1.7 })
        return false
      }
      return b.age < 6
    })
  }
  private inside(b: Ball, p: Point, yaw: number, big: boolean): 'hull' | 'rig' | null {
    const z = big ? SIZE.big : SIZE.small, dx = b.x - p.x, dz = b.z - p.z, a = dx * Math.sin(yaw) - dz * Math.cos(yaw), c = dx * Math.cos(yaw) + dz * Math.sin(yaw), h = b.y - this.s.surface(p)
    // the waterline narrows to bow and stern
    const beam = z.b * Math.sqrt(Math.max(0, 1 - (a / z.l) ** 4))
    if (Math.abs(a) < z.l && Math.abs(c) < beam && h < z.deck && h > -1.4) return 'hull'
    return Math.abs(a) < z.l * 0.62 && Math.abs(c) < 1.1 && h >= z.deck && h < z.rig && Math.random() < 0.5 ? 'rig' : null
  }
  /** End-on through the length of her: the worst place to be hit */
  private rake(b: Ball, yaw: number) {
    return Math.abs(Math.cos(delta(yaw, Math.atan2(b.vx, -b.vz)))) > 0.82 ? 1.6 : 1
  }
  private strike(b: Ball, m: Mob, v: Ship, part: 'hull' | 'rig') {
    const s = this.s, rake = this.rake(b, m.yaw), h = b.y - s.surface(m)
    let n = b.dmg * rake
    if (b.shot === 'chain') {
      v.sails = Math.max(0, v.sails - (part === 'rig' ? 0.17 : 0.06) * rake)
      n *= 0.4
    } else if (b.shot === 'grape') {
      v.crew = Math.max(0, v.crew - 0.036 * rake * (v.big ? 1 : 1.8))
      n *= 0.55
    } else {
      if (part === 'rig') (v.sails = Math.max(0, v.sails - 0.06)), (n *= 0.3)
      else {
        v.crew = Math.max(0, v.crew - 0.012 * rake)
        if (h < 1.5 && v.holes < 6) v.holes++
        if (b.hot && Math.random() < 0.16) v.fire = Math.max(v.fire, 7)
      }
    }
    if (rake > 1 && s.time - this.raked > 2) {
      this.raked = s.time
      s.brief('Raking fire · through her whole length', 1.4)
    }
    this.hits++
    this.w.gain('gunnery', 1.1 * rake, true)
    s.emit({ kind: 'strike', p: b, y: b.y, angle: m.yaw, color: 0xffab62, radius: part === 'rig' ? 0.7 : b.shot === 'grape' ? 0.8 : 1.6 })
    s.combat.hit(m, n, 0, 0, true)
    if (!v.struck && m.hp > 0 && (v.crew <= 0.12 || (m.hp < m.max * 0.16 && Math.random() < 0.1))) {
      v.struck = true
      m.wind = 0
      s.brief('She strikes her colours · board her', 2.6, true)
      sound.play('clear')
    }
  }
  private raked = -9
  /** One tick of an enemy captain: keep the wind gauge, bring the guns to bear, never run aground */
  captain(m: Mob, dt: number) {
    const s = this.s, j = s.j, v = this.ship(m), d = dist(m, j), to = angle(m, j), hard = 1 + this.w.huntTier * 0.1
    m.speed = v.v
    v.reload = [v.reload[0] - dt * (0.3 + 0.7 * v.crew), v.reload[1] - dt * (0.3 + 0.7 * v.crew)]
    if (v.struck) v.v = mix(v.v, 0.4, clamp(dt * 0.6))
    else {
      // beam on at pistol shot or a little more: far off she closes, too near she sheers away
      const near = v.big ? 34 : 24, far = v.big ? 58 : 44
      if (Math.abs(delta(m.yaw, to)) < 0.25 && d < near) v.tack = delta(m.yaw, to) > 0 ? -1 : 1
      const off = d > far * 1.5 ? 0.22 : d > far ? 0.85 : d < near ? 2.05 : 1.45
      let want = to + off * v.tack
      const ahead = step(m, m.yaw, 16 + v.v * 3)
      if (s.floor(ahead) > -2.2) {
        const l = s.floor(step(m, m.yaw - 0.9, 24)), r = s.floor(step(m, m.yaw + 0.9, 24))
        want = m.yaw + (l < r ? -1.4 : 1.4)
        v.tack = l < r ? -1 : 1
      }
      for (const o of s.combat.live) if (o !== m && o.boat && dist(o, m) < 24) want += delta(want, angle(o, m)) * 0.4
      const top = (v.big ? 6.6 : 8.2) * (0.3 + 0.7 * v.sails) * hard * (0.86 + 0.14 * Math.cos(delta(m.yaw, to)))
      v.turn = mix(v.turn, clamp(delta(m.yaw, want) * 1.5, -1, 1) * (v.big ? 0.36 : 0.74) * (0.4 + 0.6 * v.sails), clamp(dt * 2))
      m.yaw += v.turn * dt
      v.v = mix(v.v, top * (1 - Math.abs(v.turn) * 0.3), clamp(dt * 0.5))
    }
    const p = step(m, m.yaw, v.v * dt)
    if (s.floor(p) < -1.4) Object.assign(m, p)
    else {
      v.v *= 0.9
      m.yaw += dt * 0.5 * v.tack
    }
    if (m.stun > 0 || v.struck) return void (m.wind = 0)
    // guns run out for most of a second before they speak: the time to turn away, or to brace
    const side = delta(m.yaw, to) > 0 ? 1 : -1, bank = side < 0 ? 0 : 1, bear = Math.abs(delta(m.yaw + (side * Math.PI) / 2, to))
    if (v.aim) {
      m.wind -= dt
      m.intent = to
      if (m.wind <= 0) {
        const b = v.aim < 0 ? 0 : 1, guns = v.big ? 5 : 2, err = d * (0.2 - Math.min(0.1, this.w.huntTier * 0.03))
        v.reload[b] = (v.big ? 6.2 : 4.6) / hard
        const range = clamp(d + (Math.random() - 0.5) * err, 10, 110), shot: Shot = 'round'
        for (let gun = 0; gun < guns; gun++) this.queue.push({ delay: gun * 0.08, side: v.aim, gun, range, shot, by: m, mul: 1 })
        m.action = 1
        v.aim = 0
      }
    } else if (v.reload[bank] <= 0 && d < (v.big ? 82 : 60) && bear < 0.5) {
      v.aim = side
      m.wind = m.windMax = 0.95
    }
    this.ram(m, v, d)
  }
  /** Bow into plank: speed squared, and the one who shows her side pays most */
  private ram(m: Mob, v: Ship, d: number) {
    const s = this.s, j = s.j
    if (!s.sailing || v.ram > 0) return
    const mine = j.aboard >= 4, reachOf = (mine ? 7 : 2.2) + (v.big ? 6 : 2.2)
    if (d > reachOf) return
    const vx = Math.sin(s.boatYaw) * s.sailSpeed - Math.sin(m.yaw) * v.v, vz = -Math.cos(s.boatYaw) * s.sailSpeed + Math.cos(m.yaw) * v.v, line = angle(j, m)
    const close = vx * Math.sin(line) - vz * Math.cos(line)
    v.ram = 1.6
    if (close < 2.4) return
    const bow = Math.max(0, Math.cos(delta(s.boatYaw, line))), force = close * close * (mine ? 1.5 : 0.5)
    s.combat.hit(m, force * (0.4 + bow), 5, line, true)
    if (bow > 0.8) v.holes = Math.min(6, v.holes + 1)
    s.combat.damage(force * (mine ? 0.45 : 0.3) * (1.25 - bow), m)
    s.sailSpeed *= -0.25
    v.v *= 0.4
    s.shake = 0.4
    s.brief(bow > 0.8 ? 'Rammed!' : 'Hulls grind together', 1.2)
    s.emit({ kind: 'strike', p: { x: (j.x + m.x) / 2, z: (j.z + m.z) / 2 }, y: s.surface(j) + 1, radius: 2.4, color: 0xffc890, angle: line })
    sound.play('burst')
    this.w.gain('gunnery', 6)
  }
}
