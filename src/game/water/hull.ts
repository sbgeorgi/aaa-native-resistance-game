// The waterline of every hull as drawn (measured off the models) and how it meets rock, pier and shore. Rules only
import type { Simulation } from '../simulation'
import { gap } from '../solids'
import { bare, nearSite, type Point } from '../world'

// stations from bow to stern: metres ahead of the keel point, half width there
const CANOE = [4, 0.1, 3, 0.55, 2, 1.98, -2, 1.98, -3, 0.6, -4, 0.1] // with her outrigger
const LAUNCH = [4.4, 0.8, 3, 1.15, 1, 1.29, -2, 1.26, -4.4, 1]
const CARAVEL = [12, 0.3, 10, 1.6, 8, 2.7, 6, 3.2, 2, 3.55, 0, 3.6, -4, 3.5, -7, 3.3, -9, 2.65, -10, 2.15, -11, 0.2]
const APART = 0.9
const WL = -0.25 // a rock whose top is lower passes under the keel
export const FENDER = 0.12 // kept off stone: a narrow corner fits between two points further than the 0.15 she may be in

/** `at`: [ahead, across] pairs round both sides, the two ends and inside along her, none further than APART from the next */
export type Hull = { ahead: number; astern: number; beam: number; at: number[] }
function line(at: number[], a: number, b: number, c: number, d: number) {
  const n = Math.max(1, Math.ceil(Math.hypot(c - a, d - b) / APART))
  for (let i = 0; i < n; i++) at.push(a + ((c - a) * i) / n, b + ((d - b) * i) / n)
}
function outline(form: number[], size: number): Hull {
  const at: number[] = [], last = form.length - 2
  let beam = 0
  for (let i = 1; i < form.length; i += 2) beam = Math.max(beam, form[i] * size)
  for (const side of [-1, -0.5, 0.5, 1]) for (let i = 0; i < last; i += 2) line(at, form[i] * size, form[i + 1] * size * side, form[i + 2] * size, form[i + 3] * size * side)
  for (const i of [0, last]) line(at, form[i] * size, -form[i + 1] * size, form[i] * size, form[i + 1] * size), at.push(form[i] * size, form[i + 1] * size)
  line(at, form[0] * size, 0, form[last] * size, 0) // whatever got inside her still counts
  return { ahead: form[0] * size, astern: -form[last] * size, beam, at }
}
/** By vessel type; the sizes actors.ts draws them at */
export const HULLS: Hull[] = [outline(CANOE, 1), outline(CANOE, 1.09), outline(CANOE, 1.35), outline(LAUNCH, 1), outline(CARAVEL, 1), outline(CARAVEL, 1.26)]

/** What the last overlap() met: the way out of it, and whether a rock was part of it */
export const HIT = { x: 0, z: 0, rock: false, deep: 0 }
const Q = { x: 0, z: 0 }, R = { x: 0, z: 0 }
function away(x: number, z: number, deep: number) {
  const len = Math.hypot(x, z)
  if (len > 1e-6) (HIT.x += (x / len) * deep), (HIT.z += (z / len) * deep)
}
/** How far into land, pier and rock the hull is in this pose, summed over its points; 0 is free water */
export function overlap(s: Simulation, type: number, x: number, z: number, yaw: number) {
  const at = HULLS[type].at, fx = Math.sin(yaw), fz = -Math.cos(yaw), a = nearSite({ x, z })
  let sum = 0
  HIT.x = HIT.z = HIT.deep = 0
  HIT.rock = false
  for (let i = 0; i < at.length; i += 2) {
    Q.x = x + fx * at[i] - fz * at[i + 1]
    Q.z = z + fz * at[i] + fx * at[i + 1]
    let worst = 0
    // the deck of onPier(), a fender's width wider: its corners must not slip in between two points
    const dx = Q.x - a.x, w = Q.z - a.z + a.rz, side = 2.2 - Math.abs(dx), end = Math.min(w + 14.7, 3.3 - w)
    if (a.id < 8 && side > 0 && end > 0) {
      worst = Math.min(side, end) + 0.05
      if (side < end) away(dx < 0 ? -1 : 1, 0, worst)
      else away(0, w + 14.7 < 3.3 - w ? -1 : 1, worst)
    }
    const h = bare(Q, a) + 0.12
    if (h >= 0) {
      R.x = Q.x + 0.5; R.z = Q.z; let gx = bare(R, a)
      R.x = Q.x - 0.5; gx -= bare(R, a)
      R.x = Q.x; R.z = Q.z + 0.5; let gz = bare(R, a)
      R.z = Q.z - 0.5; gz -= bare(R, a)
      away(-gx, -gz, h + 0.05)
      worst = Math.max(worst, h + 0.05)
    }
    for (const o of s.near(Q)) {
      if (o.hi <= WL || o.lo >= 0.4) continue
      const g = gap(o, Q.x, Q.z, WL) - FENDER
      if (g >= 0) continue
      HIT.rock = true
      away(gap(o, Q.x + 0.1, Q.z, WL) - gap(o, Q.x - 0.1, Q.z, WL), gap(o, Q.x, Q.z + 0.1, WL) - gap(o, Q.x, Q.z - 0.1, WL), -g)
      worst = Math.max(worst, -g)
    }
    sum += worst
    HIT.deep = Math.max(HIT.deep, worst)
  }
  return sum
}

/** The pose sailTo() reached; into: 0 clear way or glancing, 1 straight into it */
export const HELM = { x: 0, z: 0, yaw: 0, into: 0, rock: false }
let held = 0, slack = -1
function take(s: Simulation, type: number, x: number, z: number, yaw: number) {
  const now = overlap(s, type, x, z, yaw)
  if (now > held + 1e-9 && !(HIT.deep <= slack)) return false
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
  held = overlap(s, type, from.x, from.z, yaw0)
  HELM.x = from.x; HELM.z = from.z; HELM.yaw = yaw0; HELM.into = 0; HELM.rock = false
  for (let k = 0; k < n; k++) {
    const x = HELM.x, z = HELM.z, yaw = HELM.yaw
    if (take(s, type, x + dx, z + dz, yaw + turn)) continue
    const len = Math.hypot(HIT.x, HIT.z) || 1, nx = HIT.x / len, nz = HIT.z / len
    const head = run > 1e-6 ? Math.max(0, -(dx * nx + dz * nz) / run) : 0, ax = x + dx + nx * run * head, az = z + dz + nz * run * head
    HELM.into = Math.max(HELM.into, head)
    HELM.rock = HELM.rock || HIT.rock
    // along it and on with the turn, giving way a little so a swinging bow or stern slides off; then the way without the turn, the turn without the way.
    // She gives no more than she moves: a hull barely under way is not hopped aside
    const give = Math.min(1, (run + Math.abs(turn) * HULLS[type].ahead) * 4)
    if (take(s, type, ax + nx * 0.03 * give, az + nz * 0.03 * give, yaw + turn) || take(s, type, ax + nx * 0.12 * give, az + nz * 0.12 * give, yaw + turn) || take(s, type, ax + nx * 0.25 * give, az + nz * 0.25 * give, yaw + turn)) continue
    const moved = take(s, type, ax, az, yaw) || take(s, type, x, z, yaw + turn)
    if (moved && Math.hypot(HELM.x - x, HELM.z - z) + Math.abs(HELM.yaw - yaw) * HULLS[type].ahead > (run + Math.abs(turn) * HULLS[type].ahead) * 0.25) continue
    slack = Number((globalThis as any).SL ?? 0.06)
    const w = Number((globalThis as any).W ?? 1)
    const out = take(s, type, x + dx + nx * 0.03 * w, z + dz + nz * 0.03 * w, yaw + turn) || take(s, type, x + dx + nx * 0.12 * w, z + dz + nz * 0.12 * w, yaw + turn) || take(s, type, x + dx + nx * 0.25 * w, z + dz + nz * 0.25 * w, yaw + turn)
    slack = -1
    if (!out && !moved) break
  }
  return HELM
}

/** Free here, with 4 m of way ahead or astern: not a pocket among the rocks she could never leave */
function roomy(s: Simulation, type: number, x: number, z: number, yaw: number) {
  if (overlap(s, type, x, z, yaw)) return false
  const dx = Math.sin(yaw) * 4, dz = -Math.cos(yaw) * 4
  return !overlap(s, type, x + dx, z + dz, yaw) || !overlap(s, type, x - dx, z - dz, yaw)
}

/** Where a called or claimed hull comes to lie: at p, or the nearest free water round it */
export function berth(s: Simulation, type: number, p: Point, yaw: number) {
  if (!overlap(s, type, p.x, p.z, yaw)) return { x: p.x, z: p.z, yaw }
  for (let r = 1; r <= 40; r++)
    for (let k = 0; k < 16; k++) {
      const a = yaw + (k * Math.PI) / 8, x = p.x + Math.sin(a) * r, z = p.z - Math.cos(a) * r
      if (roomy(s, type, x, z, yaw)) return { x, z, yaw }
      if (roomy(s, type, x, z, a)) return { x, z, yaw: a } // bow to the open side
    }
  return { x: p.x, z: p.z, yaw }
}
