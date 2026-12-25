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
  mould: Mould | null // a rock: top and sides come from this form, `size` times as large, its zero height at `base`
  base: number
  size: number
}
/** A rock's form at size 1, taken from its drawn model: `top` is the height of the stone on n by n points over [-half, half], row by row
 *  along z (`lo` where there is no stone). `sides` is worked out from it: at LEVELS heights from lo to hi, how far each point is from the stone */
export type Mould = { n: number; half: number; lo: number; hi: number; top: number[]; sides: number[] }
export type Girth = { r: number; tall: number }
/** Whoever adds, takes out or reshapes a solid of a list in use counts here: lists kept by place are then looked up again */
export const changes = { n: 0 }
export const HERO: Girth = { r: 0.34, tall: 1.7 }
export const STEP = 0.42 // a knee-high edge is walked up, a higher one stops the body
const SKIN = 0.002
const LEVELS = 10
const SLICE = 0.15 // the longest way between two looks, shorter than the thinnest wall and half a body

export function part(x: number, z: number, w: number, d: number, round: number, turn: number, lo: number, hi: number, deck = false): Part {
  return { x, z, w, d, round, c: Math.cos(turn), s: Math.sin(turn), lo, hi, tilt: 0, dome: 0, deck, mould: null, base: 0, size: 1 }
}
export function mould(n: number, half: number, lo: number, top: number[]): Mould {
  let hi = lo
  for (const h of top) hi = Math.max(hi, h)
  const sides: number[] = [], cell = (2 * half) / (n - 1)
  for (let l = 0; l < LEVELS; l++) {
    const level = lo + ((hi - lo) * (l + 0.5)) / LEVELS, ex: number[] = [], ez: number[] = [] // where the stone's side crosses the lines of the grid at this height
    for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) {
      const h = top[k * n + i] - level, a = i + 1 < n ? top[k * n + i + 1] - level : h, b = k + 1 < n ? top[k * n + n + i] - level : h
      if (h > 0 !== a > 0) { ex.push(i + h / (h - a)); ez.push(k) }
      if (h > 0 !== b > 0) { ex.push(i); ez.push(k + h / (h - b)) }
    }
    for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) {
      let near = 16 * n * n
      for (let e = 0; e < ex.length; e++) { const x = ex[e] - i, z = ez[e] - k; near = Math.min(near, x * x + z * z) }
      near = Math.sqrt(near)
      sides.push((top[k * n + i] > level ? -near : near) * cell)
    }
  }
  return { n, half, lo, hi, top, sides }
}
/** A rock as it is drawn: the model's own origin at (x, y, z), turned by `turn`, `size` times as large */
export function rock(form: Mould, x: number, y: number, z: number, turn: number, size: number): Part {
  return { x, z, w: form.half * size, d: form.half * size, round: 0, c: Math.cos(turn), s: Math.sin(turn), lo: y + (form.lo - 2) * size, hi: y + form.hi * size, tilt: 0, dome: 0, deck: true, mould: form, base: y, size }
}
// Between the four points round (u, v), in the form's own size; `at` is where the wanted grid starts
function read(m: Mould, grid: number[], at: number, u: number, v: number) {
  const n = m.n, a = Math.max(0, Math.min(n - 1.001, ((u + m.half) * (n - 1)) / (2 * m.half))), b = Math.max(0, Math.min(n - 1.001, ((v + m.half) * (n - 1)) / (2 * m.half)))
  const i = Math.floor(a), k = Math.floor(b), f = a - i, g = b - k, o = at + k * n + i
  return (grid[o] * (1 - f) + grid[o + 1] * f) * (1 - g) + (grid[o + n] * (1 - f) + grid[o + n + 1] * f) * g
}
/** The part's reach from its middle, for a first quick look */
export function reach(o: Part) {
  return Math.hypot(o.w, o.d) + o.round
}
// three.js turns by yaw as x' = x cos + z sin, z' = z cos - x sin; these undo it
const ownX = (o: Part, x: number, z: number) => (x - o.x) * o.c - (z - o.z) * o.s
const ownZ = (o: Part, x: number, z: number) => (x - o.x) * o.s + (z - o.z) * o.c

/** Metres from the point to the side of the part seen from above; negative inside. A rock is narrower the higher `y` is */
export function gap(o: Part, x: number, z: number, y = o.lo) {
  if (o.mould) {
    const m = o.mould, u = ownX(o, x, z) / o.size, v = ownZ(o, x, z) / o.size, l = (((y - o.base) / o.size - m.lo) / (m.hi - m.lo)) * LEVELS - 0.5
    if (l >= LEVELS - 0.5) return 99
    const past = Math.hypot(Math.max(Math.abs(u) - m.half, 0), Math.max(Math.abs(v) - m.half, 0)), k = Math.max(0, Math.min(LEVELS - 2, Math.floor(l))), f = Math.max(0, Math.min(1, l - k)), nn = m.n * m.n
    return (read(m, m.sides, k * nn, u, v) * (1 - f) + read(m, m.sides, (k + 1) * nn, u, v) * f + past) * o.size
  }
  const a = Math.abs(ownX(o, x, z)) - o.w, b = Math.abs(ownZ(o, x, z)) - o.d
  return Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(Math.max(a, b), 0) - o.round
}
/** Height of the top at a point; outside the part, the height of its nearest rim */
export function topAt(o: Part, x: number, z: number) {
  if (o.mould) return o.base + o.size * read(o.mould, o.mould.top, 0, ownX(o, x, z) / o.size, ownZ(o, x, z) / o.size)
  if (!o.tilt && !o.dome) return o.hi
  const far = o.d + o.round, v = Math.max(-far, Math.min(far, ownZ(o, x, z)))
  const u = ownX(o, x, z) / (o.w + o.round), q = Math.min(1, u * u + (v / far) * (v / far))
  return o.hi + o.tilt * v - o.dome * q
}
/** The highest top at or under `y + up` that carries a body here, or -Infinity */
export function deckAt(list: Part[], x: number, z: number, y: number, up = STEP) {
  let best = -Infinity
  for (const o of list) {
    if (!o.deck || (o.mould ? Math.max(Math.abs(ownX(o, x, z)), Math.abs(ownZ(o, x, z))) > o.w : gap(o, x, z) > 0)) continue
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
  if (o.mould) return o.lo < y + tall // its sides are already read at the height of a step
  return o.lo < y + tall && topAt(o, x, z) > y + (o.deck ? STEP : 0.02)
}
/** Takes the point out of everything it stands in, the deepest first. False: there is no room here */
export function free(list: Part[], p: Point, y: number, b: Girth, keep = 0, slack = SKIN) {
  for (let n = 0; n < PASSES; n++) if (!push(list, p, y, b, keep, slack)) return true
  return false
}
export const PASSES = 12
/** One push out of the part it stands deepest in, so that it reaches no more than `keep` into it; false when it stands free */
export function push(list: Part[], p: Point, y: number, b: Girth, keep = 0, slack = SKIN) {
  let worst: Part | null = null, deep = slack
  for (const o of list) {
    if (Math.abs(p.x - o.x) + Math.abs(p.z - o.z) > (reach(o) + b.r) * 1.4143) continue
    const into = b.r - keep - gap(o, p.x, p.z, y + STEP)
    if (into > deep && stops(o, p.x, p.z, y, b.tall)) { deep = into; worst = o }
  }
  if (!worst) return false
  out(worst, p, deep, y + STEP)
  return true
}
/** Moves the point `deep` metres straight away from the nearest side */
function out(o: Part, p: Point, deep: number, y: number) {
  if (o.mould) { // away from the stone: the way in which its side gets further, or from its middle where that is not clear
    const e = 0.05 * o.size, gx = gap(o, p.x + e, p.z, y) - gap(o, p.x - e, p.z, y), gz = gap(o, p.x, p.z + e, y) - gap(o, p.x, p.z - e, y), len = Math.hypot(gx, gz)
    const mx = p.x - o.x, mz = p.z - o.z, far = Math.hypot(mx, mz), clear = len > e * 0.4
    p.x += (clear ? gx / len : far > 1e-6 ? mx / far : 1) * deep
    p.z += (clear ? gz / len : far > 1e-6 ? mz / far : 0) * deep
    return
  }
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
/** How far the body reaches into the part it stands deepest in; 0 when it stands free */
export function deepest(list: Part[], x: number, z: number, y: number, b: Girth) {
  let deep = 0
  for (const o of list) if (stops(o, x, z, y, b.tall)) deep = Math.max(deep, b.r - gap(o, x, z, y + STEP))
  return deep
}
/** Walks from `from` towards `to` in short slices and slides along what is in the way; `to` becomes the place reached.
 *  A slice that finds no room is only taken when it leads further out: a body caught in a gap or a stone can leave it, and is never thrown. True when something was in the way */
export function slide(list: Part[], from: Point, to: Point, y: number, b: Girth) {
  const dx = to.x - from.x, dz = to.z - from.z, n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / SLICE))
  const p = { x: from.x, z: from.z }, q = { x: 0, z: 0 }
  const creep = Math.min(SKIN, (0.02 * Math.hypot(dx, dz)) / n) // how much deeper a caught body may get in a slice: by the way it goes, not by the tick
  let hit = false
  for (let k = 0; k < n; k++) {
    q.x = p.x + dx / n
    q.z = p.z + dz / n
    const x = q.x, z = q.z
    const clear = free(list, q, y, b), far = Math.hypot(q.x - p.x, q.z - p.z)
    if (q.x !== x || q.z !== z) hit = true
    if (!clear || far > 2 * SLICE) {
      hit = true
      const held = deepest(list, p.x, p.z, y, b)
      if (clear) { q.x = p.x + ((q.x - p.x) * 2 * SLICE) / far; q.z = p.z + ((q.z - p.z) * 2 * SLICE) / far }
      else { q.x = x; q.z = z; if (held <= SKIN || !free(list, q, y, b, held, creep)) break }
      if (Math.hypot(q.x - p.x, q.z - p.z) > 2.01 * SLICE || deepest(list, q.x, q.z, y, b) > held + creep + 1e-6) break
    }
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
    // step by the distance to the side: it never jumps over a thin wall. A rock widens downwards, so a falling line looks more often; outside its grid gap() may read 1.41 times too far
    const off = Math.hypot(ax + dx * t0 - o.x, az + dz * t0 - o.z), all = Math.hypot(len, dy)
    if (all < 1e-9) continue
    let t = len > 1e-9 ? Math.max(0, t0 - Math.sqrt(far * far - off * off) / len) : 0
    for (let n = 0; n < 128 && t < best; n++) {
      const x = ax + dx * t, z = az + dz * t, y = ay + dy * t, side = gap(o, x, z, y) - r, top = o.mould ? o.hi : topAt(o, x, z)
      if (side <= 0.01 && y >= o.lo - r && y <= top + r) { best = t; break }
      const above = Math.max(o.lo - r - y, y - top - r, 0)
      const go = side <= 0.01 ? above * 0.5 : o.mould ? Math.min(side * 0.7, dy < 0 ? 0.2 : 99) : side
      t += Math.max(go, 0.02) / all
    }
    if (t >= 1 && best === 1 && inside(o, bx, by, bz, r)) best = 0.999 // the last step went past an end that is in it
  }
  return best
}
function inside(o: Part, x: number, y: number, z: number, r: number) {
  return gap(o, x, z, y) < r && y >= o.lo - r && y <= (o.mould ? o.hi : topAt(o, x, z)) + r
}
