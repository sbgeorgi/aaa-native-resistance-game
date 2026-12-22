import { clamp, dist, type Point } from '../world'
import type { Trap } from '../dungeon-plan'
import type { TrapKind, TrapState } from './view'

// The builders' traps as pure functions of sim.time, so the renderer and the bite can never disagree.
// `phase` is a fraction of the period; `haste` > 1 speeds the cycle up (omen) but never shortens a tell under 0.5 s.

/** Hero damage per bite, before the run's scaling */
export const TRAP_HIT: Record<TrapKind, number> = { spikes: 16, flame: 14, jet: 14, pendulum: 22, boulder: 30 }
export const TRAP_NAME: Record<TrapKind, string> = {
  spikes: 'The builders’ spikes',
  flame: 'The lion’s breath',
  jet: 'The cistern jets',
  pendulum: 'The pendulum',
  boulder: 'The rolling stone',
}
/** Traps do not care who walks: lockouts are per body, stun and foe damage are for foes (a boss is not stunned) */
export const TRAP = { lockout: 0.95, foe: 46, boss: 30, foeLockout: 0.9, stun: 0.5 }
/** Powder kegs, chaining: radius and damage against foes and hero */
export const KEG = { fuse: 0.42, foeR: 4.4, foeDmg: 85, heroR: 3.2, heroDmg: 16, chain: 4 }

const BOULDER_SPEED = 8
const mod = (n: number, m: number) => ((n % m) + m) % m

export function trapState(trap: Trap, t: number, haste = 1): TrapState {
  const period = Math.max(2.2, trap.period / haste),
    u = mod(t / period + trap.phase, 1)
  if (trap.type === 'pendulum') {
    // always in sight and always sharp: the swing itself is the warning
    const off = Math.sin(u * Math.PI * 2) * trap.reach
    return { x: trap.x + (trap.across ? off : 0), z: trap.z + (trap.across ? 0 : off), tell: 1 - Math.abs(off) / trap.reach, live: true, k: u }
  }
  const roll = trap.type === 'boulder' ? Math.min(Math.hypot(trap.x2 - trap.x, trap.z2 - trap.z) / BOULDER_SPEED, period - 1.5) : 0,
    live = trap.type === 'spikes' ? Math.max(0.5, period * 0.26) : trap.type === 'boulder' ? roll : period * 0.39,
    warn = trap.type === 'boulder' ? 1 : Math.max(0.6, period * (trap.type === 'spikes' ? 0.18 : 0.15)),
    c = u * period,
    bite = period - live,
    on = c >= bite,
    k = trap.type === 'boulder' && on ? (c - bite) / live : 0
  return {
    x: trap.type === 'boulder' ? trap.x + (trap.x2 - trap.x) * k : trap.x,
    z: trap.type === 'boulder' ? trap.z + (trap.z2 - trap.z) * k : trap.z,
    tell: on ? 1 : clamp((c - (bite - warn)) / warn),
    live: on,
    k: u,
  }
}

/** Does it bite a body at `p` whose feet are `lift` metres above the floor? The caller owns lockouts and dodges */
export function trapBites(trap: Trap, p: Point, lift: number, t: number, haste = 1): boolean {
  const s = trapState(trap, t, haste)
  if (!s.live) return false
  if (trap.type === 'spikes') return lift <= 0.15 && Math.abs(p.x - trap.x) < trap.w / 2 && Math.abs(p.z - trap.z) < trap.d / 2
  if (lift > 1.7) return false
  if (trap.type === 'pendulum') return Math.abs(trap.across ? p.z - s.z : p.x - s.x) < 0.55 && Math.abs(trap.across ? p.x - s.x : p.z - s.z) < 0.85
  if (trap.type === 'boulder') return dist(p, s) < trap.r + 0.3
  // flame and jet: a cone from the mouth. yaw is the plan's model yaw (direction sin, cos), as the meshes are turned
  const dx = p.x - trap.x,
    dz = p.z - trap.z,
    f = dx * Math.sin(trap.yaw) + dz * Math.cos(trap.yaw),
    side = Math.abs(dx * Math.cos(trap.yaw) - dz * Math.sin(trap.yaw))
  return f > 0 && f < trap.reach && side < 0.45 + f * 0.13
}
