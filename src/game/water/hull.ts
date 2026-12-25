// The waterline of every hull as drawn (measured off the models) and how it meets rock, pier and shore. Rules only
import type { Simulation } from '../simulation'
import { gap } from '../solids'
import { berth as slip } from '../places'
import { bare, nearSite, place, type Point } from '../world'

// stations from bow to stern: metres ahead of the keel point, half width there
const CANOE = [4, 0.1, 3, 0.55, 2, 1.98, -2, 1.98, -3, 0.6, -4, 0.1] // with her outrigger
const LAUNCH = [4.4, 0.8, 3, 1.15, 1, 1.29, -2, 1.26, -4.4, 1]
const CARAVEL = [12, 0.3, 10, 1.6, 8, 2.7, 6, 3.2, 2, 3.55, 0, 3.6, -4, 3.5, -7, 3.3, -9, 2.65, -10, 2.15, -11, 0.2]
const RIM = 0.5, APART = 1.2 // between two points of the rim, where a corner of rock may poke in, and of the rows inside her
const WL = -0.25 // a rock whose top is lower passes under the keel
export const FENDER = 0.12 // kept off stone: a narrow corner fits between two points further than the 0.15 she may be in

/** `at`: [ahead, across] pairs round both sides, the two ends (RIM from one to the next) and inside along her (APART) */
export type Hull = { ahead: number; astern: number; beam: number; at: number[] }
function line(at: number[], a: number, b: number, c: number, d: number, step: number) {
  const n = Math.max(1, Math.ceil(Math.hypot(c - a, d - b) / step))
  for (let i = 0; i < n; i++) at.push(a + ((c - a) * i) / n, b + ((d - b) * i) / n)
}
function outline(form: number[], size: number): Hull {
  const at: number[] = [], last = form.length - 2
  let beam = 0
  for (let i = 1; i < form.length; i += 2) beam = Math.max(beam, form[i] * size)
  for (const side of [-1, -0.5, 0.5, 1]) for (let i = 0; i < last; i += 2) line(at, form[i] * size, form[i + 1] * size * side, form[i + 2] * size, form[i + 3] * size * side, Math.abs(side) === 1 ? RIM : APART)
  for (const i of [0, last]) line(at, form[i] * size, -form[i + 1] * size, form[i] * size, form[i + 1] * size, RIM), at.push(form[i] * size, form[i + 1] * size)
  line(at, form[0] * size, 0, form[last] * size, 0, APART) // whatever got inside her still counts
  return { ahead: form[0] * size, astern: -form[last] * size, beam, at }
}
/** By vessel type; the sizes actors.ts draws them at */
export const HULLS: Hull[] = [outline(CANOE, 1), outline(CANOE, 1.09), outline(CANOE, 1.35), outline(LAUNCH, 1), outline(CARAVEL, 1), outline(CARAVEL, 1.26)]

/** What the last overlap() met: the way out of it, which way it swings her, and whether a rock was part of it */
export const HIT = { x: 0, z: 0, turn: 0, rock: false, deep: 0 }
const Q = { x: 0, z: 0 }, R = { x: 0, z: 0 }
function away(x: number, z: number, deep: number, rx: number, rz: number) {
  const len = Math.hypot(x, z)
  if (len > 1e-6) (HIT.x += (x / len) * deep), (HIT.z += (z / len) * deep), (HIT.turn += ((rx * z - rz * x) / len) * deep)
}
/** How far into land, pier and rock the hull is in this pose, summed over its points; 0 is free water */
export function overlap(s: Simulation, type: number, x: number, z: number, yaw: number) {
  const at = HULLS[type].at, fx = Math.sin(yaw), fz = -Math.cos(yaw), a = nearSite({ x, z })
  let sum = 0
  HIT.x = HIT.z = HIT.turn = HIT.deep = 0
  HIT.rock = false
  for (let i = 0; i < at.length; i += 2) {
    Q.x = x + fx * at[i] - fz * at[i + 1]
    Q.z = z + fz * at[i] + fx * at[i + 1]
    let worst = 0
    // the deck of onPier(), a fender's width wider: its corners must not slip in between two points
    const dx = Q.x - a.x, w = Q.z - a.z + a.rz, side = 2.2 - Math.abs(dx), end = Math.min(w + 14.7, 3.3 - w)
    if (a.id < 8 && side > 0 && end > 0) {
      worst = Math.min(side, end) + 0.05
      if (side < end) away(dx < 0 ? -1 : 1, 0, worst, Q.x - x, Q.z - z)
      else away(0, w + 14.7 < 3.3 - w ? -1 : 1, worst, Q.x - x, Q.z - z)
    }
    const h = bare(Q, a) + 0.12
    if (h >= 0) {
      R.x = Q.x + 0.5; R.z = Q.z; let gx = bare(R, a)
      R.x = Q.x - 0.5; gx -= bare(R, a)
      R.x = Q.x; R.z = Q.z + 0.5; let gz = bare(R, a)
      R.z = Q.z - 0.5; gz -= bare(R, a)
      away(-gx, -gz, h + 0.05, Q.x - x, Q.z - z)
      worst = Math.max(worst, h + 0.05)
    }
    for (const o of s.near(Q)) {
      if (o.hi <= WL || o.lo >= 0.4) continue
      const g = gap(o, Q.x, Q.z, WL) - FENDER
      if (g >= 0) continue
      HIT.rock = true
      away(gap(o, Q.x + 0.1, Q.z, WL) - gap(o, Q.x - 0.1, Q.z, WL), gap(o, Q.x, Q.z + 0.1, WL) - gap(o, Q.x, Q.z - 0.1, WL), -g, Q.x - x, Q.z - z)
      worst = Math.max(worst, -g)
    }
    sum += worst
    HIT.deep = Math.max(HIT.deep, worst)
  }
  return sum
}

/** The pose sailTo() reached; into: 0 clear way or glancing, 1 straight into it */
export const HELM = { x: 0, z: 0, yaw: 0, into: 0, rock: false }
let held = 0
// The way she came: the poses behind her (x, z, yaw), the latest last. Each was free when she was in it, so wedged among rocks she can always go back through them
const CRUMB = 0.05, CRUMBS = 900, LEAD = 6
const trail: number[] = []
const lost = [0, 0] // way asked for and not made, astern and ahead
let kind = -1, back = 0 // whose trail; way left to go back by it
/** From here to a pose of the trail: the way of her keel point and of her bow */
function apart(i: number, x: number, z: number, yaw: number) {
  return Math.hypot(trail[i] - x, trail[i + 1] - z) + Math.abs(trail[i + 2] - yaw) * HULLS[kind].ahead
}
function mark() {
  const n = trail.length
  if (n && apart(n - 3, HELM.x, HELM.z, HELM.yaw) < CRUMB) return
  for (let i = 0; i < trail.length; i += 3) if (apart(i, HELM.x, HELM.z, HELM.yaw) < 0.1) trail.length = i + 3 // been here: the round trip is no part of the way out
  trail.push(HELM.x, HELM.z, HELM.yaw)
  if (trail.length > CRUMBS * 3) trail.splice(0, CRUMBS)
}
/** Goes `way` back along the trail, if that is roughly where the helm sends her: ahead must point there, astern will do for a way in from the side */
function retreat(s: Simulation, dx: number, dz: number, way: number, ahead: boolean) {
  let i = trail.length - 3
  while (i > 0 && Math.hypot(trail[i] - HELM.x, trail[i + 1] - HELM.z) < 3) i -= 3
  const gx = trail[i] - HELM.x, gz = trail[i + 1] - HELM.z
  if (gx * dx + gz * dz <= (ahead ? 0.3 : -0.3) * Math.hypot(gx, gz) * Math.hypot(dx, dz)) return false
  let x = HELM.x, z = HELM.z, yaw = HELM.yaw, left = way
  while (left > 0 && trail.length) {
    const n = trail.length - 3, far = apart(n, x, z, yaw), k = far > left ? left / far : 1
    x += (trail[n] - x) * k
    z += (trail[n + 1] - z) * k
    yaw += (trail[n + 2] - yaw) * k
    left -= far
    if (k === 1) trail.length = n
  }
  // between two of her poses she may graze the stone: her sidesteps were that long, and FENDER takes it up
  if (overlap(s, kind, x, z, yaw) > held && HIT.deep > FENDER + 0.03) {
    trail.length = 0 // rocks that came later: her next tick starts afresh
    return false
  }
  HELM.x = x
  HELM.z = z
  HELM.yaw = yaw
  return true
}
function take(s: Simulation, type: number, x: number, z: number, yaw: number) {
  const now = overlap(s, type, x, z, yaw)
  if (now > held + 1e-9) return false
  held = now
  HELM.x = x
  HELM.z = z
  HELM.yaw = yaw
  return true
}
/** Sails and turns her from one pose towards another: the whole way, or along what she meets. A hull that already touches may move out, never further in */
export function sailTo(s: Simulation, type: number, from: Point, yaw0: number, to: Point, yaw1: number) {
  const n = Math.max(1, Math.ceil(Math.max(Math.hypot(to.x - from.x, to.z - from.z), Math.abs(yaw1 - yaw0) * HULLS[type].ahead) / 0.4))
  const dx = (to.x - from.x) / n, dz = (to.z - from.z) / n, turn = (yaw1 - yaw0) / n, run = Math.hypot(dx, dz)
  const put = kind !== type || !trail.length || Math.hypot(HELM.x - from.x, HELM.z - from.z) + Math.abs(HELM.yaw - yaw0) * HULLS[type].ahead > 0.5
  HELM.x = from.x; HELM.z = from.z; HELM.yaw = yaw0; HELM.into = 0; HELM.rock = false
  if (put) {
    // put here by a save, a landing or a call, not sailed here: where no way leads out she comes to lie in the nearest water with one
    kind = type
    trail.length = 0
    lost[0] = lost[1] = 0
    if (!leaves(s, type, from.x, from.z, yaw0, BENDS)) {
      const at = berth(s, type, from, yaw0)
      HELM.x = at.x; HELM.z = at.z; HELM.yaw = at.yaw
      mark()
      return HELM
    }
    mark()
  }
  held = overlap(s, type, from.x, from.z, yaw0)
  const way = run * n, asked = way + Math.abs(yaw1 - yaw0) * HULLS[type].ahead
  const ahead = dx * Math.sin(yaw0) - dz * Math.cos(yaw0) > 0, side = ahead ? 1 : 0
  if (lost[side] > 0.005 && way > 1e-6 && retreat(s, dx, dz, way, ahead)) {
    back -= way
    if (back <= 0) lost[side] = 0
    return HELM
  }
  for (let k = 0; k < n; k++) {
    if (k && trail.length) mark()
    const x = HELM.x, z = HELM.z, yaw = HELM.yaw
    if (take(s, type, x + dx, z + dz, yaw + turn)) continue
    const len = Math.hypot(HIT.x, HIT.z) || 1, nx = HIT.x / len, nz = HIT.z / len, swing = (HIT.turn > 0 ? run : HIT.turn < 0 ? -run : 0) / HULLS[type].ahead
    const head = run > 1e-6 ? Math.max(0, -(dx * nx + dz * nz) / run) : 0, ax = x + dx + nx * run * head, az = z + dz + nz * run * head
    HELM.into = Math.max(HELM.into, head)
    HELM.rock = HELM.rock || HIT.rock
    // along it and on with the turn, giving way a little so a swinging bow or stern slides off; then the way without the turn, the turn without the way.
    // She gives no more than she moves: a hull barely under way is not hopped aside
    const give = Math.min(1, (run + Math.abs(turn) * HULLS[type].ahead) * 4)
    if (take(s, type, ax + nx * 0.03 * give, az + nz * 0.03 * give, yaw + turn) || take(s, type, ax + nx * 0.12 * give, az + nz * 0.12 * give, yaw + turn) || take(s, type, ax + nx * 0.25 * give, az + nz * 0.25 * give, yaw + turn)) continue
    // met off her middle it swings her: bow or stern comes round it and she goes on
    if (take(s, type, ax + nx * 0.03 * give, az + nz * 0.03 * give, yaw + turn + swing) || take(s, type, ax, az, yaw + swing) || take(s, type, x, z, yaw + swing)) {
      HELM.into = Math.min(HELM.into, 0.8)
      continue
    }
    if (take(s, type, ax, az, yaw) || take(s, type, x, z, yaw + turn)) continue
    break
  }
  if (trail.length) mark()
  const made = Math.hypot(HELM.x - from.x, HELM.z - from.z) + Math.abs(HELM.yaw - yaw0) * HULLS[type].ahead
  if (made < asked * 0.25) (lost[side] += asked - made), (back = LEAD)
  else lost[side] = Math.max(0, lost[side] - made)
  lost[1 - side] = Math.max(0, lost[1 - side] - made / 2) // half: thrown back off a rock is not under way
  return HELM
}

const BEND = 0.05, STRAIGHT = [0], BENDS = [0, 0.5, -0.5, 1, -1, 1.5, -1.5] // radians in half a metre (round 10 m, as a great ship turns), and how far round
/** A way out of here, ahead or astern, longer than she is: a stone standing inside her would have to come out through her side, and a pocket among the rocks shuts her in.
 *  With `bends` she may turn up to a right angle on the way. Out of what she touches, never further in */
function leaves(s: Simulation, type: number, x: number, z: number, yaw: number, bends: number[]) {
  const here = overlap(s, type, x, z, yaw), far = (HULLS[type].ahead + HULLS[type].astern + 10) * 2
  for (const bend of bends) for (const way of [0.5, -0.5]) {
    let k = 0, was = here, px = x, pz = z, a = yaw
    for (; k < far; k++) {
      if (k * BEND < Math.abs(bend)) a += bend < 0 ? -BEND : BEND
      px += Math.sin(a) * way
      pz -= Math.cos(a) * way
      const now = overlap(s, type, px, pz, a)
      if (now > was + 1e-9) break
      was = now
    }
    if (k >= far) return true
  }
  return false
}

const roomy = (s: Simulation, type: number, x: number, z: number, yaw: number) => !overlap(s, type, x, z, yaw) && leaves(s, type, x, z, yaw, STRAIGHT)

/** Where a called or claimed hull comes to lie: at p, or the nearest free water round it; from a lake too small for her, at the pier */
export function berth(s: Simulation, type: number, p: Point, yaw: number) {
  if (!overlap(s, type, p.x, p.z, yaw) && leaves(s, type, p.x, p.z, yaw, BENDS)) return { x: p.x, z: p.z, yaw }
  const pier = place(nearSite(p).id, slip(type), -11)
  for (const c of [p, pier])
    for (let r = 1; r <= 40; r++)
      for (let k = 0; k < 16; k++) {
        const a = yaw + (k * Math.PI) / 8, x = c.x + Math.sin(a) * r, z = c.z - Math.cos(a) * r
        if (roomy(s, type, x, z, yaw)) return { x, z, yaw }
        if (roomy(s, type, x, z, a)) return { x, z, yaw: a } // bow to the open side
      }
  return { x: p.x, z: p.z, yaw }
}
