import * as T from 'three'
import type { Zone } from './zones'
import { gap, reach as extent, topAt, type Part } from './solids'

// Shared body physics: springs, limb IK, hanging chains (hair, braids, capes, tails) and a position-based ragdoll.
export const G = 9.81
export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x))
export const mix = (a: number, b: number, t: number) => a + (b - a) * t
export const ease = (x: number) => { const t = clamp(x); return t * t * (3 - 2 * t) }
export const span = (a: number, b: number, x: number) => ease((x - a) / (b - a))
export const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
// A repeatable number in 0..1 for variety: the same id and count always give the same motion, two blows never look alike
export const noise = (n: number) => { const v = Math.sin(n * 12.9898 + 4.1414) * 43758.5453; return v - Math.floor(v) }
// Frame-rate independent approach: covers half the distance every `half` seconds
export const damp = (x: number, to: number, half: number, dt: number) => mix(to, x, Math.pow(0.5, dt / Math.max(1e-5, half)))

// A mass on a spring. `z` is the damping ratio: 1 settles without overshoot, under 1 it rings (recoil, jiggle, follow-through)
export class Spring {
  x: number
  v = 0
  constructor(x = 0) { this.x = x }
  step(to: number, hz: number, z: number, dt: number) {
    const w = hz * Math.PI * 2, n = Math.max(1, Math.ceil(dt * w * 0.7)), h = dt / n
    for (let i = 0; i < n; i++) {
      this.v += ((to - this.x) * w * w - 2 * z * w * this.v) * h
      this.x += this.v * h
    }
    return this.x
  }
  kick(dv: number) { this.v += dv }
  set(x: number) { this.x = x; this.v = 0 }
}

// Channel-wise inertialisation: when the source of a motion changes, the difference to what was on screen is kept as an offset
// that dies away on a critically damped spring. Any move can cut to any other move and the body never pops.
export class Inertia {
  readonly off: Float32Array
  readonly vel: Float32Array
  readonly out: Float32Array
  private readonly last: Float32Array
  private fresh = true
  constructor(readonly n: number) {
    this.off = new Float32Array(n)
    this.vel = new Float32Array(n)
    this.out = new Float32Array(n)
    this.last = new Float32Array(n)
  }
  // Take whole turns out of an angle without it counting as movement
  shift(i: number, by: number) { this.out[i] -= by; this.last[i] -= by }
  solve(target: Float32Array, cut: boolean, half: number, dt: number) {
    const y = (4 * Math.LN2) / Math.max(0.01, half) / 2, e = Math.exp(-y * dt)
    if (this.fresh) { this.fresh = false; this.out.set(target); this.last.set(target); return this.out }
    for (let i = 0; i < this.n; i++) {
      if (cut) {
        const v = clamp((this.out[i] - this.last[i]) / Math.max(1e-3, dt), -14, 14)
        this.off[i] = this.out[i] - target[i]
        this.vel[i] = v * 0.5
      }
      const j = this.vel[i] + this.off[i] * y
      this.off[i] = e * (this.off[i] + j * dt)
      this.vel[i] = e * (this.vel[i] - j * y * dt)
      this.last[i] = this.out[i]
      this.out[i] = target[i] + this.off[i]
    }
    return this.out
  }
}

const A = new T.Vector3(), B = new T.Vector3(), C = new T.Vector3(), M = new T.Matrix4()
// World frame of a limb bone from the way it points and the way its front faces (rest: points down -Y, faces -Z)
export function frame(dir: T.Vector3, front: T.Vector3, out: T.Quaternion) {
  B.copy(dir).negate().normalize()
  C.copy(front).addScaledVector(B, -front.dot(B)).negate()
  if (C.lengthSq() < 1e-8) C.set(Math.abs(B.z) < 0.9 ? 0 : 1, 0, Math.abs(B.z) < 0.9 ? 1 : 0).addScaledVector(B, -(Math.abs(B.z) < 0.9 ? B.z : B.x))
  C.normalize()
  A.crossVectors(B, C)
  return out.setFromRotationMatrix(M.makeBasis(A, B, C))
}
const D = new T.Vector3(), P = new T.Vector3()
// Analytic two-bone reach. `pole` is the way the middle joint bulges. Writes the middle joint and the reached end.
export function reach(root: T.Vector3, goal: T.Vector3, pole: T.Vector3, a: number, b: number, mid: T.Vector3, end: T.Vector3) {
  D.copy(goal).sub(root)
  const d = clamp(D.length(), Math.abs(a - b) + 0.015, (a + b) * 0.9985)
  if (D.lengthSq() < 1e-9) D.set(0, -1, 0)
  D.normalize()
  const cos = clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1), sin = Math.sqrt(1 - cos * cos)
  P.copy(pole).addScaledVector(D, -pole.dot(D))
  if (P.lengthSq() < 1e-8) P.set(D.y, -D.x, 0.01)
  P.normalize()
  mid.copy(root).addScaledVector(D, a * cos).addScaledVector(P, a * sin)
  end.copy(root).addScaledVector(D, d)
}

// A hanging chain in world space (Verlet): inertia, gravity, air drag against the wind, and spheres it cannot pass through.
export class Strand {
  readonly p: T.Vector3[]
  private readonly q: T.Vector3[]
  private live = false
  constructor(readonly rest: number[], private o: { stiff?: number; drag?: number; weight?: number } = {}) {
    this.p = Array.from({ length: rest.length + 1 }, () => new T.Vector3())
    this.q = this.p.map(() => new T.Vector3())
  }
  // guide[i]: where node i would sit if the chain were rigid
  step(dt: number, guide: T.Vector3[], wind: T.Vector3, solids: { c: T.Vector3; r: number }[], floor = -1e9) {
    const { stiff = 0.05, drag = 2.2, weight = 1 } = this.o
    if (!this.live || this.p[0].distanceToSquared(guide[0]) > 4) { this.p.forEach((n, i) => { n.copy(guide[i]); this.q[i].copy(guide[i]) }); this.live = true }
    const steps = Math.max(1, Math.min(4, Math.ceil(dt / 0.0085))), h = dt / steps
    for (let s = 0; s < steps; s++) {
      this.p[0].lerp(guide[0], (s + 1) / steps)
      this.q[0].copy(this.p[0])
      for (let i = 1; i < this.p.length; i++) {
        const n = this.p[i], o = this.q[i], k = Math.exp(-drag * h)
        const vx = (n.x - o.x) * k + wind.x * drag * h * h, vy = (n.y - o.y) * k + (wind.y * drag - G * weight) * h * h, vz = (n.z - o.z) * k + wind.z * drag * h * h
        o.copy(n)
        n.x += vx; n.y += vy; n.z += vz
        n.lerp(guide[i], 1 - Math.pow(1 - stiff, h * 120))
      }
      for (let pass = 0; pass < 3; pass++) for (let i = 1; i < this.p.length; i++) {
        const n = this.p[i], up = this.p[i - 1]
        A.copy(n).sub(up)
        const l = A.length() || 1e-6
        n.copy(up).addScaledVector(A, this.rest[i - 1] / l)
        for (const b of solids) { A.copy(n).sub(b.c); const d = A.length(); if (d < b.r && d > 1e-6) n.addScaledVector(A, (b.r - d) / d) }
        if (n.y < floor + 0.015) n.y = floor + 0.015
      }
    }
  }
}

// Fifteen point masses joined by bone lengths. It starts from the pose and speed the body had, so a run ends in a tumble and a
// heavy blow throws the body; muscles hold for a moment and then let go.
export const RAG = { hips: 0, chest: 1, head: 2, shL: 3, elL: 4, haL: 5, shR: 6, elR: 7, haR: 8, hiL: 9, knL: 10, foL: 11, hiR: 12, knR: 13, foR: 14 } as const
const LINKS: [number, number, number][] = [
  [0, 1, 1], [0, 3, 1], [0, 6, 1], [1, 3, 1], [1, 6, 1], [3, 6, 1], [9, 12, 1], [0, 9, 1], [0, 12, 1], [1, 9, 1], [1, 12, 1], [3, 9, 0.7], [6, 12, 0.7], [3, 12, 0.7], [6, 9, 0.7],
  [1, 2, 1], [2, 3, 0.35], [2, 6, 0.35], [3, 4, 1], [4, 5, 1], [6, 7, 1], [7, 8, 1], [9, 10, 1], [10, 11, 1], [12, 13, 1], [13, 14, 1],
]
// hands and feet ride a little high, so fingers and toes past the joint do not dip into the ground
const RADIUS = [0.12, 0.13, 0.12, 0.08, 0.06, 0.065, 0.08, 0.06, 0.065, 0.095, 0.075, 0.07, 0.095, 0.075, 0.07]
const MASS = [16, 14, 5, 3, 2, 1.2, 3, 2, 1.2, 7, 4, 2, 7, 4, 2]
// The share of a felling blow each joint takes (RAG order). The difference between joints is what turns the body over; one speed for
// all only slides it. A sweep sends the legs back toward the striker, so the body lands on its back
const SHARE = {
  mid: [0.7, 0.9, 1.05, 1.1, 0.7, 0.5, 1.1, 0.7, 0.5, 0.55, 0.2, 0.05, 0.55, 0.2, 0.05],
  top: [0.35, 0.9, 1.3, 0.8, 0.4, 0.2, 0.8, 0.4, 0.2, 0.25, 0.1, 0, 0.25, 0.1, 0],
  low: [0.1, 0.55, 0.8, 0.45, 0.3, 0.2, 0.45, 0.3, 0.2, -0.35, -0.9, -1.25, -0.35, -0.9, -1.25],
}
// wx,wz: unit direction the body is sent; inherit: its own velocity (capped); seed: 0 for the plain fall, anything else varies it
export function fallVelocity(wx: number, wz: number, zone: Zone | undefined, speed: number, lift: number, inherit: T.Vector3, seed = 0) {
  const share = zone === 'top' ? SHARE.top : zone === 'low' ? SHARE.low : SHARE.mid, side = zone === 'left' ? 1 : zone === 'right' ? -1 : 0
  const vary = (k: number) => (seed ? noise(seed * 7.13 + k) - 0.5 : 0)
  const turn = vary(1) * 0.45, c = Math.cos(turn), s = Math.sin(turn), x = wx * c + wz * s, z = wz * c - wx * s
  const v = speed * (1 + vary(2) * 0.16), slow = Math.min(1, 1.5 / Math.max(1e-6, Math.hypot(inherit.x, inherit.z)))
  const sweep = zone === 'low' && seed ? (vary(3) < 0 ? -0.35 : 0.35) : 0 // a sweep comes across as well
  const tip = zone === 'top' ? (vary(3) < 0 ? -0.5 : 0.5) * v : 0 // a crushed body rolls off its knees, or it stays bowed
  const up = zone === 'low' ? 0 : zone === 'thrust' ? 0.35 : 1
  return share.map((k, i) => {
    const arm = i < 3 || i > 8 ? 0 : i < 6 ? 1 : -1, leg = i < 9 ? 0 : i < 12 ? 1 : -1
    const along = k * v + side * arm * v * 0.35 + (leg ? vary(4) * leg * Math.abs(k) * v * 0.45 : 0)
    // across the blow: the hit side carries it round, each arm and leg goes its own way
    const across = side * Math.abs(k) * v * 0.3 + (i === 1 || i === 2 ? tip : 0) + (leg ? sweep * v * Math.abs(k) + vary(8 + leg) * 0.5 : 0) + (arm ? vary(5 + arm) * 1.6 * (i % 3) : 0)
    return new T.Vector3(
      inherit.x * slow + x * along + z * across,
      // feet are never thrown up and the seat goes down, so the hips land first
      leg ? 0 : i === 0 ? -0.8 : up * (lift * 0.5 * (0.7 + 0.3 * Math.abs(k)) + (zone === 'top' ? -0.6 : 0.35) * v * 0.2 + (arm ? Math.max(0, vary(11 + arm)) * (i % 3) : 0)),
      inherit.z * slow + z * along - x * across,
    )
  })
}
export class Ragdoll {
  readonly p = Array.from({ length: 15 }, () => new T.Vector3())
  private readonly q = Array.from({ length: 15 }, () => new T.Vector3())
  private rest: number[] = []
  private legs: [number, number] = [1, 1]
  private hold: [number, number] = [0.1, 0.001] // seconds each leg still pushes
  age = 0
  still = 0
  size = 1
  begin(points: T.Vector3[], velocity: T.Vector3[], size: number, seed = 0, slack = false) {
    this.age = this.still = 0
    this.size = size
    // one leg stands a moment, the other has already gone: two braced legs tip the body over like a plank
    this.hold = slack ? [0.001, 0.001] : noise(seed * 3.7) < 0.5 ? [0.001, 0.07] : [0.07, 0.001] // swept or crushed: no leg holds
    points.forEach((v, i) => { this.p[i].copy(v); this.q[i].copy(v).addScaledVector(velocity[i], -1 / 120) })
    this.rest = LINKS.map(([a, b]) => points[a].distanceTo(points[b]))
    this.legs = [points[0].distanceTo(points[11]), points[0].distanceTo(points[14])]
    // the knees give way forward and the seat drops, so it folds before it tips
    this.facing(B)
    this.q[10].addScaledVector(B, -1.4 / 120); this.q[13].addScaledVector(B, -1.4 / 120); this.q[0].y += 1 / 120
  }
  // An impulse at a point (kg m/s): near masses take most of it, so a head blow snaps the head and a leg sweep takes the legs
  punch(at: T.Vector3, j: T.Vector3) {
    this.still = 0
    for (let i = 0; i < 15; i++) {
      const w = Math.exp(-this.p[i].distanceToSquared(at) / (0.16 * this.size * this.size))
      this.q[i].addScaledVector(j, -(w * 0.8 + 0.2) / (MASS[i] + 9) / 120)
    }
  }
  get speed() { return this.p[0].distanceTo(this.q[0]) * 120 }
  // Keep the body by its place in the game: move all of it, speed unchanged, when the hips stray further than max
  tether(x: number, z: number, max: number) {
    const dx = this.p[0].x - x, dz = this.p[0].z - z, d = Math.hypot(dx, dz)
    if (d <= max) return
    const ax = dx * (max / d - 1), az = dz * (max / d - 1)
    for (let i = 0; i < 15; i++) { this.p[i].x += ax; this.p[i].z += az; this.q[i].x += ax; this.q[i].z += az }
    if (Math.hypot(ax, az) > 0.004) this.still = 0 // dragged along: let it find the ground again
  }
  step(dt: number, floor: (x: number, z: number) => number, parts: Part[], wall?: (p: { x: number; z: number }, from?: { x: number; z: number }) => void) {
    this.age += dt
    if (this.still > 0.4) return
    const n = Math.min(10, Math.max(1, Math.round(dt * 120))), h = 1 / 120
    // the caller hands over every tree and wall of the island: keep the few in reach, or 15 points times 10 steps go through them all
    const { x: hx, z: hz } = this.p[0], near = parts.filter((o) => { const far = extent(o) + 4 * this.size; return Math.abs(o.x - hx) < far && Math.abs(o.z - hz) < far })
    const drag = this.age > 1.3 ? 0.97 : 0.9965 // what still twitches after the fall dies away
    for (let s = 0; s < n; s++) {
      for (let i = 0; i < 15; i++) {
        const p = this.p[i], q = this.q[i]
        let vx = (p.x - q.x) * drag, vy = (p.y - q.y) * drag - G * h * h, vz = (p.z - q.z) * drag
        // a leg left standing in the air is dead weight: pull it down and off the vertical, where it would hang for a second
        if (this.age > 0.2 && i > 9 && i !== 12 && p.y > this.p[0].y + 0.15 * this.size) {
          const dx = p.x - this.p[0].x, dz = p.z - this.p[0].z, f = (G * h * h) / (Math.hypot(dx, dz) || 1)
          vx += dx * f; vz += dz * f; vy -= 2 * G * h * h
        }
        const k = Math.min(1, 0.08 / Math.max(1e-6, Math.hypot(vx, vy, vz))) // no blast throws a limb across the room
        q.copy(p)
        p.x += vx * k; p.y += vy * k; p.z += vz * k
      }
      const toneL = clamp(1 - this.age / this.hold[0]) * 0.15, toneR = clamp(1 - this.age / this.hold[1]) * 0.15 // the legs still push a moment
      for (let pass = 0; pass < 7; pass++) {
        LINKS.forEach(([a, b, k], l) => this.link(a, b, this.rest[l], k, false))
        // joints that cannot fold flat, and a head that stays off the shoulders
        this.link(3, 5, 0.17 * this.size, 0.8, true); this.link(6, 8, 0.17 * this.size, 0.8, true)
        this.link(9, 11, 0.3 * this.size, 0.8, true); this.link(12, 14, 0.3 * this.size, 0.8, true)
        this.link(2, 0, 0.5 * this.size, 0.5, true); this.link(10, 13, 0.13 * this.size, 0.5, true); this.link(11, 14, 0.12 * this.size, 0.4, true)
        this.link(5, 0, 0.17 * this.size, 0.4, true); this.link(8, 0, 0.17 * this.size, 0.4, true)
        this.link(10, 1, 0.34 * this.size, 0.5, true); this.link(13, 1, 0.34 * this.size, 0.5, true)
        if (toneL > 0) this.link(0, 11, this.legs[0], toneL, true)
        if (toneR > 0) this.link(0, 14, this.legs[1], toneR, true)
        this.hinge(9, 10, 11, 1); this.hinge(12, 13, 14, 1); this.hinge(3, 4, 5, -1); this.hinge(6, 7, 8, -1)
        for (let i = 0; i < 15; i++) {
          const p = this.p[i], r = RADIUS[i] * this.size
          let y = floor(p.x, p.z) + r
          for (const o of near) { // on the top it came down on, or out of the side it came in by, whichever is the shorter way
            const seen = o.mould ? Math.min(p.y, o.hi - 0.01) : p.y, side = gap(o, p.x, p.z, seen)
            if (side >= r) continue
            const up = topAt(o, p.x, p.z) + r
            if (p.y >= up || p.y <= o.lo - r) continue
            if (up - p.y <= r - side || this.q[i].y >= up - r) { y = Math.max(y, up); continue }
            const gx = gap(o, p.x + 0.02, p.z, seen) - gap(o, p.x - 0.02, p.z, seen), gz = gap(o, p.x, p.z + 0.02, seen) - gap(o, p.x, p.z - 0.02, seen), len = Math.hypot(gx, gz)
            if (len > 1e-6) { p.x += (gx / len) * (r - side); p.z += (gz / len) * (r - side) }
          }
          if (p.y < y) {
            const q = this.q[i], deep = y - p.y
            p.y = y
            const grip = clamp(0.34 + deep * 9, 0, 0.8) / 2.2 // Coulomb-like: the harder it presses, the less it slides
            q.x = mix(q.x, p.x, grip); q.z = mix(q.z, p.z, grip)
            if (Math.abs(p.x - q.x) + Math.abs(p.z - q.z) < 0.0018) { q.x = p.x; q.z = p.z } // friction holds what barely creeps
            if (q.y < p.y) q.y = mix(q.y, p.y, 0.82)
          }
        }
      }
      // after the joints have pulled: out of the temple's stone, taking the speed along, or a limb far inside would be thrown
      if (wall) for (let i = 0; i < 15; i++) {
        const p = this.p[i], x = p.x, z = p.z
        wall(p)
        // thrown this far, the point alone was led to some other free spot: walk the limb out from the hips instead
        if (i && Math.abs(p.x - x) + Math.abs(p.z - z) > 0.3) { p.x = x; p.z = z; wall(p, this.p[0]) }
        this.q[i].x += p.x - x; this.q[i].z += p.z - z
      }
    }
    // at rest only when the last hand has stopped too, so limbs settle one after another
    let fast = 0
    for (let i = 0; i < 15; i++) fast = Math.max(fast, this.p[i].distanceToSquared(this.q[i]))
    this.still = this.age > 0.7 && (fast < (0.3 / 120) ** 2 || this.age > 3) ? this.still + dt : 0
  }
  private link(a: number, b: number, rest: number, k: number, min: boolean) {
    const p = this.p[a], q = this.p[b]
    A.copy(q).sub(p)
    const d = A.length()
    if (d < 1e-6 || (min && d >= rest)) return
    const wa = 1 / MASS[a], wb = 1 / MASS[b], c = ((d - rest) / d / (wa + wb)) * k
    p.addScaledVector(A, wa * c)
    q.addScaledVector(A, -wb * c)
  }
  // Knees bend back and elbows bend forward, never the other way: the middle joint is pushed to its own side of the limb
  private hinge(a: number, m: number, e: number, side: number) {
    this.facing(C)
    A.copy(this.p[a]).add(this.p[e]).multiplyScalar(0.5)
    B.copy(this.p[m]).sub(A)
    const off = B.dot(C) * side
    if (off < 0) { this.p[m].addScaledVector(C, -off * side * 0.35); this.p[a].addScaledVector(C, off * side * 0.1); this.p[e].addScaledVector(C, off * side * 0.1) }
  }
  // The way the chest faces, from the shoulder line and the spine
  facing(out: T.Vector3) {
    A.copy(this.p[6]).sub(this.p[3])
    B.copy(this.p[1]).sub(this.p[0])
    return out.crossVectors(B, A).normalize()
  }
}
