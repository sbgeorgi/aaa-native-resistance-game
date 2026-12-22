import { angle, clamp, delta, dist, step, type Point } from '../world'

// Telegraphed shapes on the floor. `t` is always seconds since the shape was marked: it warns for `arm` seconds,
// then bites. Directions are world yaws (angle()/step()). Pure: the Director hurts, the renderer draws outline().

export type ShapeKind = 'circle' | 'ring' | 'cone' | 'line' | 'beam' | 'pool'
export type Shape = Point & {
  kind: ShapeKind
  r: number // circle, pool: radius; ring: where the front dies; cone, line, beam: length
  w?: number // line, beam: full width; ring: band
  yaw?: number // cone, line, beam
  spread?: number // cone: full angle
  spin?: number // beam: rad/s once armed
  arm: number
  hold?: number // beam, pool: seconds it stays after arming
  share: number // of the hero's max health per hit (pool: per TICK)
  foe?: true // bites foes too
}

export const RING_SPEED = 9.5 // m/s of a ring's front
export const STRIKE = 0.12 // how long an instant shape stays dangerous
export const TICK = 0.62 // pool damage cadence
export const JUMPED = 0.15 // feet this far off the floor clear a ring, as they clear spikes

/** Seconds it stays dangerous after arming */
export const lasts = (s: Shape) => (s.kind === 'ring' ? s.r / RING_SPEED : s.kind === 'beam' || s.kind === 'pool' ? (s.hold ?? STRIKE) : STRIKE)
export const spent = (s: Shape, t: number) => t > s.arm + lasts(s)
const yawAt = (s: Shape, t: number) => (s.yaw ?? 0) + (s.spin ?? 0) * Math.max(0, t - s.arm)

/** `lift` = height of the body's feet above the floor */
export function inHazard(s: Shape, p: Point, t: number, lift = 0): boolean {
  if (t < s.arm || spent(s, t)) return false
  const d = dist(s, p)
  if (s.kind === 'circle' || s.kind === 'pool') return d <= s.r
  if (s.kind === 'ring') return lift <= JUMPED && Math.abs(d - (t - s.arm) * RING_SPEED) <= (s.w ?? 1.6) / 2
  if (s.kind === 'cone') return d <= s.r && (d < 0.3 || Math.abs(delta(s.yaw ?? 0, angle(s, p))) <= (s.spread ?? 1) / 2)
  const a = delta(yawAt(s, t), angle(s, p)),
    along = Math.cos(a) * d
  return along >= 0 && along <= s.r && Math.abs(Math.sin(a) * d) <= (s.w ?? 1) / 2
}

export type Outline = {
  rim: Point[] // closed polygon of the ground that bites
  hole?: Point[] // ring: the safe inside
  fill: number // 0..1 toward the deadline
  live: boolean
}
const arc = (c: Point, r: number, from: number, sweep: number, n: number) => Array.from({ length: n }, (_, i) => step(c, from + (sweep * i) / n, r))
export function outline(s: Shape, t: number): Outline {
  const fill = s.arm > 0 ? clamp(t / s.arm) : 1,
    live = t >= s.arm && !spent(s, t),
    w = (s.w ?? (s.kind === 'ring' ? 1.6 : 1)) / 2
  if (s.kind === 'circle' || s.kind === 'pool') return { rim: arc(s, s.r, 0, Math.PI * 2, 32), fill, live }
  if (s.kind === 'ring') {
    const front = t < s.arm ? 1.2 : Math.min(s.r, (t - s.arm) * RING_SPEED)
    return { rim: arc(s, front + w, 0, Math.PI * 2, 40), hole: arc(s, Math.max(0, front - w), 0, Math.PI * 2, 40), fill, live }
  }
  const yaw = yawAt(s, t)
  if (s.kind === 'cone') {
    const spread = s.spread ?? 1
    return { rim: [{ x: s.x, z: s.z }, ...arc(s, s.r, yaw - spread / 2, (spread * 13) / 12, 13)], fill, live }
  }
  const side = step({ x: 0, z: 0 }, yaw + Math.PI / 2, w),
    end = step(s, yaw, s.r)
  return {
    rim: [
      { x: s.x - side.x, z: s.z - side.z },
      { x: s.x + side.x, z: s.z + side.z },
      { x: end.x + side.x, z: end.z + side.z },
      { x: end.x - side.x, z: end.z - side.z },
    ],
    fill,
    live,
  }
}
