// What stands in a body's way and what it can stand on. Rules only: no drawing, no three.js, so the native game takes this file as it is.
// Every shape is one upright box with rounded corners, turned about its middle: a post has no box and all corner, a wall has no corner.
import type { Point } from './world'

export type Part = {
  x: number
  z: number
  w: number // half width along its own x, without the corner
  d: number // half depth along its own z, without the corner
  round: number // corner radius
  c: number // cosine and sine of its turn
  s: number
  lo: number // underside, world height; a body lower than this walks beneath
  hi: number // top over the middle, world height
  tilt: number // rise of the top per metre along its own z: a stair or a ramp
  dome: number // how far the top has fallen at the rim: a boulder
  deck: boolean // the top carries a body
}
export type Body = { r: number; tall: number }
export const HERO: Body = { r: 0.34, tall: 1.7 }
export const STEP = 0.42 // a knee-high edge is walked up, a higher one stops the body
const SKIN = 0.002
const SLICE = 0.15 // the longest way between two looks, shorter than the thinnest wall and half a body

export function part(x: number, z: number, w: number, d: number, round: number, turn: number, lo: number, hi: number, deck = false): Part {
  return { x, z, w, d, round, c: Math.cos(turn), s: Math.sin(turn), lo, hi, tilt: 0, dome: 0, deck }
}
/** The part's reach from its middle, for a first quick look */
export function reach(o: Part) {
  return Math.hypot(o.w, o.d) + o.round
}
// three.js turns by yaw as x' = x cos + z sin, z' = z cos - x sin; these undo it
const ownX = (o: Part, x: number, z: number) => (x - o.x) * o.c - (z - o.z) * o.s
const ownZ = (o: Part, x: number, z: number) => (x - o.x) * o.s + (z - o.z) * o.c

/** Metres from the point to the side of the part seen from above; negative inside */
export function gap(o: Part, x: number, z: number) {
  const a = Math.abs(ownX(o, x, z)) - o.w, b = Math.abs(ownZ(o, x, z)) - o.d
  return Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(Math.max(a, b), 0) - o.round
}
/** Height of the top at a point; outside the part, the height of its nearest rim */
export function topAt(o: Part, x: number, z: number) {
  if (!o.tilt && !o.dome) return o.hi
  const far = o.d + o.round, v = Math.max(-far, Math.min(far, ownZ(o, x, z)))
  const u = ownX(o, x, z) / (o.w + o.round), q = Math.min(1, u * u + (v / far) * (v / far))
  return o.hi + o.tilt * v - o.dome * q
}
/** The highest top at or under `y + up` that carries a body here, or -Infinity */
export function deckAt(list: Part[], x: number, z: number, y: number, up = STEP) {
  let best = -Infinity
  for (const o of list) {
    if (!o.deck || gap(o, x, z) > 0) continue
    const top = topAt(o, x, z)
    if (top <= y + up && top > best) best = top
  }
  return best
}
/** The lowest underside over a head at `y`, or Infinity */
export function roofAt(list: Part[], x: number, z: number, y: number, r: number) {
  let best = Infinity
  for (const o of list) if (o.lo >= y && o.lo < best && gap(o, x, z) < r) best = o.lo
  return best
}
/** Does this part stop a body of this height with its feet at `y`? A top within a step of the feet is walked on instead */
function stops(o: Part, x: number, z: number, y: number, tall: number) {
  return o.lo < y + tall && topAt(o, x, z) > y + (o.deck ? STEP : 0.02)
}
/** Takes the point out of everything it stands in, the deepest first. False: there is no room here */
export function free(list: Part[], p: Point, y: number, b: Body) {
  for (let n = 0; n < 12; n++) {
    let worst: Part | null = null, deep = SKIN
    for (const o of list) {
      if (Math.abs(p.x - o.x) + Math.abs(p.z - o.z) > (reach(o) + b.r) * 1.4143) continue
      const into = b.r - gap(o, p.x, p.z)
      if (into > deep && stops(o, p.x, p.z, y, b.tall)) { deep = into; worst = o }
    }
    if (!worst) return true
    out(worst, p, deep)
  }
  return false
}
/** Moves the point `deep` metres straight away from the nearest side */
function out(o: Part, p: Point, deep: number) {
  const u = ownX(o, p.x, p.z), v = ownZ(o, p.x, p.z), su = u < 0 ? -1 : 1, sv = v < 0 ? -1 : 1
  const a = Math.abs(u) - o.w, b = Math.abs(v) - o.d
  let nu = 0, nv = 0
  if (a > 0 && b > 0) { const len = Math.hypot(a, b); nu = (su * a) / len; nv = (sv * b) / len }
  else if (a > b) nu = su
  else nv = sv
  if (o.w === 0 && o.d === 0) { // a post: straight out from its middle
    const len = Math.hypot(u, v)
    nu = len > 1e-6 ? u / len : 1
    nv = len > 1e-6 ? v / len : 0
  }
  p.x += (nu * o.c + nv * o.s) * deep
  p.z += (nv * o.c - nu * o.s) * deep
}
/** Walks from `from` towards `to` in short slices and slides along what is in the way; `to` becomes the place reached.
 *  A slice that finds no room is not taken. True when something was in the way */
export function slide(list: Part[], from: Point, to: Point, y: number, b: Body) {
  const dx = to.x - from.x, dz = to.z - from.z, n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / SLICE))
  const p = { x: from.x, z: from.z }, q = { x: 0, z: 0 }
  let hit = false
  for (let k = 0; k < n; k++) {
    q.x = p.x + dx / n
    q.z = p.z + dz / n
    const x = q.x, z = q.z
    if (!free(list, q, y, b)) { hit = true; break }
    if (q.x !== x || q.z !== z) hit = true
    p.x = q.x
    p.z = q.z
  }
  to.x = p.x
  to.z = p.z
  return hit
}
/** How much of the line from a to b (0 to 1) is open to something of radius `r`; 1 when nothing is in the way. A line that starts inside a part leaves it freely */
export function ray(list: Part[], ax: number, ay: number, az: number, bx: number, by: number, bz: number, r = 0) {
  const dx = bx - ax, dy = by - ay, dz = bz - az, len = Math.hypot(dx, dz)
  let best = 1
  for (const o of list) {
    const far = reach(o) + r, t0 = len > 1e-9 ? Math.max(0, Math.min(1, ((o.x - ax) * dx + (o.z - az) * dz) / (len * len))) : 0
    if (Math.hypot(ax + dx * t0 - o.x, az + dz * t0 - o.z) >= far) continue
    if (inside(o, ax, ay, az, r)) continue
    // step by the distance to the side: it never jumps over a thin wall
    let t = 0
    for (let n = 0; n < 48 && t < best; n++) {
      const x = ax + dx * t, z = az + dz * t, y = ay + dy * t, side = gap(o, x, z) - r
      if (side <= 0.01 && y >= o.lo - r && y <= topAt(o, x, z) + r) { best = t; break }
      const above = Math.max(o.lo - r - y, y - topAt(o, x, z) - r, 0)
      const go = side > 0.01 ? side : above * 0.5, all = Math.hypot(len, dy)
      if (all < 1e-9) break
      t += Math.max(go, 0.02) / all
    }
  }
  return best
}
function inside(o: Part, x: number, y: number, z: number, r: number) {
  return gap(o, x, z) < r && y >= o.lo - r && y <= topAt(o, x, z) + r
}
