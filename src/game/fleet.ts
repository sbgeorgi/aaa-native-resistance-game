import { angle, clamp, delta, dist, ground, place, step, type Point } from './world'
import { ringPath, gate } from './missions'
import { has, flag, add, earn, type Journey } from './journey'

export type Sail = Point & { yaw: number; type: number; index: number; speed: number; friendly: boolean }
const track = [place(0, 4, -17), ...ringPath, gate]
export const courseLength = track.slice(1).reduce((n, p, i) => n + dist(track[i], p), 0)
export const rivalSpeed = 7.74
export const rivalTime = courseLength / rivalSpeed
export function rival(elapsed: number) {
  let remaining = Math.max(0, elapsed * rivalSpeed)
  for (let k = 0; k < track.length - 1; k++) {
    const a = track[k],
      b = track[k + 1],
      leg = dist(a, b),
      yaw = angle(a, b)
    if (remaining < leg) {
      const p = step(a, yaw, remaining)
      return {
        ...step(p, yaw + Math.PI / 2, 2.95 * Math.sin((Math.PI * remaining) / leg)),
        yaw,
        speed: rivalSpeed,
      }
    }
    remaining -= leg
  }
  return { ...step(gate, 1.4, Math.min(remaining, 7)), yaw: 1.4, speed: remaining > 7 ? 0 : 2 }
}
export function festivalResult(j: Journey, elapsed: number) {
  const victory = elapsed <= rivalTime
  if (!has(j, 'race_0_done')) {
    flag(j, 'race_0_done')
    if (victory) {
      add(j.inventory, 'sail')
      earn(j, 12)
    }
  }
  return {
    victory,
    text: elapsed.toFixed(1) + ' s · ' + (victory ? 'First across! +12 guanín' : 'Sairo wins this time'),
  }
}
// Deterministic sea lanes. The same coordinates drive hull contacts, prompts, sails and wakes.
export class Traffic {
  vessels: Sail[] = []
  chartered = new Set<number>()
  private time = -1
  private island = -1
  /** A trial is on: every harbour hull stays off the water */
  holding = false
  private away = new Set<number>()
  clear() {
    this.holding = true
    for (const v of this.vessels) this.away.add(v.index)
    this.vessels.length = 0
  }
  // afterwards each comes back once it can do so unseen: far out, or well off behind your shoulder
  private keepOff(j: Journey) {
    for (let k = this.vessels.length - 1; k >= 0; k--) {
      const v = this.vessels[k], d = dist(j, v)
      if (this.holding) this.away.add(v.index)
      else if (d > 130 || (d > 45 && Math.abs(delta(j.yaw, angle(j, v))) > 1.8)) this.away.delete(v.index)
      if (this.away.has(v.index)) this.vessels.splice(k, 1)
    }
  }
  // Claimed or defeated ships stay gone across reloads (the flags are saved); `chartered` covers the current session
  private gone = (j: Journey, index: number) => this.chartered.has(index) || has(j, `claimed_${index}`) || has(j, `bounty_${index + 20}`)
  update(j: Journey, site: number, t: number) {
    if (this.island === site && this.time === t) return
    this.island = site
    this.time = t
    this.vessels = []
    if (j.cave >= 0 || site >= 8 || dist(j, place(site, 0, 22)) > 235) return
    const freed = has(
      j,
      [
        'aroa_free',
        'cayama_free',
        'maruva_free',
        'itabo_free',
        'guani_free',
        'itana_free',
        'court_ceniza',
        'sovereign',
      ][site],
    )
    for (let n = 0; n < 3; n++) {
      const index = 10 * site + n
      if (this.gone(j, index)) continue
      const u = [20, -32, 77][n] + Math.sin(t * 0.033 + n) * 8,
        z = [-49, -92, -113][n] + Math.cos(t * 0.04 + n) * 6
      const p = place(site, u, z),
        yaw = [-0.9, 1.3, -2.12][n] + Math.sin(t * 0.062) * 0.049
      this.vessels.push({
        ...p,
        index,
        yaw,
        speed: 0.8,
        type: freed ? (n === 1 ? 3 : 1) : n === 2 ? 3 : 4,
        friendly: freed,
      })
    }
    for (let n = 0; n < 4; n++) {
      const phase = n * 7.08 + t * 0.112,
        index = 10 * site + 3 + n
      if (this.gone(j, index)) continue
      const p = place(site, Math.sin(phase) * 64, -31 - 8 * n - Math.sin(n + t * 0.072) * 13)
      if (ground(p) > -0.3 || dist(j, p) > 115) continue
      this.vessels.push({
        ...p,
        index,
        yaw: Math.PI / 2 + Math.atan2(0.29 * Math.sin(phase), Math.cos(phase)),
        speed: Math.abs(7 * Math.cos(phase)),
        type: 0,
        friendly: true,
      })
    }
    this.keepOff(j)
  }
  nearby(j: Journey) {
    return this.vessels.find((ship) => dist(j, ship) < (ship.type >= 4 ? 11 : 5.2))
  }
  // rad widens the player's hull (a point otherwise) so the caravel's beam cannot sit inside a neighbour
  resolve(p: Point, rad = 0) {
    let collision = false
    for (const ship of this.vessels) {
      const big = ship.type >= 4
      if (dist(p, ship) > (big ? 16 : 7) + rad) continue
      const c = Math.cos(ship.yaw),
        s = Math.sin(ship.yaw),
        x = p.x - ship.x,
        z = p.z - ship.z
      const dz = clamp(-x * s + z * c, big ? -11 : -2.21, big ? 7 : 1.8)
      const qx = ship.x - s * dz,
        qz = ship.z + c * dz,
        d = Math.hypot(p.x - qx, p.z - qz),
        r = (big ? 4.82 : 1.92) + rad
      if (d < r) {
        const nx = d > 0.001 ? (p.x - qx) / d : c,
          nz = d > 0.001 ? (p.z - qz) / d : s
        p.x = qx + nx * r
        p.z = qz + nz * r
        collision = true
      }
    }
    return collision
  }
}
