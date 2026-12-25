// Where the lens may stand: never in or behind a wall, thatch, rock or ground, and it gets there without a jump. Rules only: no drawing,
// no three.js, so the native game takes this file as it is.
import { changes, gap, part, ray, reach, topAt, type Part } from './solids'
import type { Point } from './world'

export type Spot = { x: number; y: number; z: number }
/** What stands near the boom: `solid` stops it; a `thin` post may stand between her and the lens, but the lens does not stand in it */
export type Things = { solid: Part[]; thin: Part[]; rocks: Part[]; x: number; z: number; span: number; count: number; turn: number } // from where it was gathered, how far, out of how many, and at which count of changes
/** Her head, the point the lens looks past, where it looks, how far back and how far to the side it wants to be, and no lower than `low`: over the water; under `want` metres it looks for another way */
export type View = { head: Spot; past: Spot; yaw: number; pitch: number; far: number; side: number; low: number; want: number }
export type Lens = {
  x: number; y: number; z: number
  side: number; climb: number; swing: number // turned up and round from where she looks, to see past what stands behind her
  room: number; whole: number // metres from her head to the lens, and to where it would like to be
  up: number; round: number; turn: number; free: number[] // the way it is turning to, and how far each other way was open when last looked at
  head: Spot; past: Spot; yaw: number; go: Spot; run: Spot; spin: number // where these were, and how fast they move (go: her head, run: the point looked past), to see a corner before the lens is round it
}
type Solid = { x: number; z: number; r: number; h: number; tree?: boolean; parts?: Part[]; post?: Part }
type Floor = (p: Point) => number

const WIDE = 0.2 // the room it keeps round it: the near plane's corners, and what a drawn wall stands out of its shape
const BARE = 0.12 // less than this it never has; between the two it is on its way in
const PULL = 25 // metres a second towards her, less her own speed
const EASE = 5 // and back out
const SLIP = 20 // metres a second sideways, with a corner that comes round
const THIN = 0.5
const TURN = 2.5 // radians a second it goes up or round at most
// the other ways to look: up, round
const WAYS: number[][] = [[0.4, 0], [0.8, 0], [1.2, 0], [0, 0.4], [0, -0.4], [0, 0.8], [0, -0.8], [0, 1.2], [0, -1.2], [0.5, 0.8], [0.5, -0.8], [1, 0.8], [1, -0.8]]
const SOON: number[] = [0.04, 0.08, 0.13, 0.18] // seconds ahead
const AHEAD = 0.25 // a way round is chosen for where she will be: turning takes about as long
const one: Part[] = []

export function lens(): Lens {
  return { x: 0, y: 0, z: 0, side: 0, climb: 0, swing: 0, room: 0, whole: 0, up: 0, round: 0, turn: 0, free: [], head: { x: 0, y: 0, z: 0 }, past: { x: 0, y: 0, z: 0 }, yaw: 0, go: { x: 0, y: 0, z: 0 }, run: { x: 0, y: 0, z: 0 }, spin: 0 }
}
export function things(): Things {
  return { solid: [], thin: [], rocks: [], x: 0, z: 0, span: 0, count: -1, turn: 0 }
}
/** Sorts one shape in. Low or high, a slim post never fills the picture */
function add(to: Things, o: Part) {
  if (reach(o) < THIN) to.thin.push(o)
  else {
    to.solid.push(o)
    if (o.mould) to.rocks.push(o)
  }
}
/** What stands within `span` of the point. An island holds thousands: they are gone through again when she has moved a metre or one of
 *  them has changed. Forest trunks stay out (`kept` says which do not): the boom passes them */
export function gather(to: Things, all: Solid[], p: Point, span: number, kept: (w: Point) => boolean) {
  if (to.turn === changes.n && to.count === all.length && span <= to.span && Math.hypot(p.x - to.x, p.z - to.z) < 1) return
  to.x = p.x
  to.z = p.z
  to.span = span + 0.5 // a boom on its way out
  to.count = all.length
  to.turn = changes.n
  span += 1.5
  to.solid.length = to.thin.length = to.rocks.length = 0
  for (const w of all) {
    if (Math.abs(p.x - w.x) > w.r + span || Math.abs(p.z - w.z) > w.r + span || (w.tree && !kept(w))) continue
    if (w.parts) { for (const o of w.parts) if (Math.abs(p.x - o.x) + Math.abs(p.z - o.z) < (reach(o) + span) * 1.4143) add(to, o); continue }
    const o = (w.post ??= part(w.x, w.z, 0, 0, w.r, 0, -99, w.h))
    o.x = w.x
    o.z = w.z
    o.round = w.r
    o.hi = w.h
    add(to, o)
  }
}

const at: Spot = { x: 0, y: 0, z: 0 }, spot: Point = { x: 0, z: 0 }
/** Where the lens would like to stand, `t` seconds from now, when it looks `climb` further down and `swing` round */
function wish(v: View, l: Lens, climb: number, swing: number, t: number) {
  const yaw = v.yaw + swing + l.spin * t, back = v.far * Math.cos(v.pitch + climb)
  at.x = v.past.x + l.run.x * t - Math.sin(yaw) * back + l.side * Math.cos(yaw)
  at.y = Math.max(v.low, v.past.y + l.run.y * t + Math.sin(v.pitch + climb) * v.far)
  at.z = v.past.z + l.run.z * t + Math.cos(yaw) * back + l.side * Math.sin(yaw)
}
function under(floor: Floor, x: number, z: number) {
  spot.x = x
  spot.z = z
  return floor(spot)
}
/** How much of the way from a to b is open past one shape, with `r` metres round it; where a is closer to it than that there is less, and the rest
 *  comes on the way: a ceiling just over her head still holds the lens. Only what a is in does not count */
function past(o: Part, ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number) {
  one[0] = o
  if (Math.abs(ax - o.x) + Math.abs(az - o.z) > (reach(o) + r + 0.3) * 1.5) return ray(one, ax, ay, az, bx, by, bz, r)
  const all = Math.max(0.01, Math.hypot(bx - ax, by - ay, bz - az)), step = Math.max(0.1, 0.4 / all)
  let wide = -1
  for (let from = 0; from < 1; from += step) {
    const x = ax + (bx - ax) * from, y = ay + (by - ay) * from, z = az + (bz - az) * from
    const side = gap(o, x, z, y), over = Math.max(o.lo - y, y - (o.mould ? o.hi : topAt(o, x, z))), c = Math.max(side, over)
    if (from ? c < wide : c <= 0) return from || 1
    wide = Math.max(wide, Math.min(r, c * Math.min(0.6, r * 2), Math.max(side - 0.011, over - 0.001))) // ray() stops 1 cm before a side
    const hit = ray(one, x, y, z, bx, by, bz, wide), k = hit < 1 ? Math.max(from, from + (1 - from) * hit - 0.02 / all) : 1 // it looks every 2 cm
    if (k < from + step || c > r + 0.3) return k
  }
  return 1
}
/** The same past all that is solid. A rock's form has no room above its top, so the way over it is looked at once more from lower down */
function clear(s: Things, ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number) {
  let k = 1
  for (const o of s.solid) k = Math.min(k, past(o, ax, ay, az, bx, by, bz, r))
  for (const o of s.rocks) k = Math.min(k, past(o, ax, ay - r, az, bx, by - r, bz, r))
  // ray() may step over the edge of a rock and end in it: from there back to where it is free
  const back = 0.05 / Math.max(0.05, Math.hypot(bx - ax, by - ay, bz - az))
  for (const o of s.rocks) {
    const bare = Math.min(r, gap(o, ax, az, ay) * 0.6) - 0.02
    while (k > 0 && bare > 0 && ay + (by - ay) * k > o.lo - bare && gap(o, ax + (bx - ax) * k, az + (bz - az) * k, ay + (by - ay) * k) < bare) k = Math.max(0, k - back)
  }
  return k
}
/** How much of the first `k` of the way from a on by d is `wide` metres over the ground */
function dry(floor: Floor, ax: number, ay: number, az: number, dx: number, dy: number, dz: number, k: number, wide: number) {
  const all = Math.hypot(dx, dy, dz)
  let was = 1, from = 0
  while (from < k) {
    const q = Math.min(k, from + Math.max(0.7, Math.min(was * 0.5, 1.5)) / all), over = ay + dy * q - under(floor, ax + dx * q, az + dz * q) - wide // high over the ground: longer steps
    if (over < 0) return from + ((q - from) * was) / (was - over)
    was = over
    from = q
  }
  return k
}
/** Metres from her head towards `at` that are open to a lens with `wide` metres round it */
function open(s: Things, floor: Floor, v: View, l: Lens, t: number, wide: number) {
  const x = v.head.x + l.go.x * t, y = v.head.y + l.go.y * t, z = v.head.z + l.go.z * t, dx = at.x - x, dy = at.y - y, dz = at.z - z, all = Math.hypot(dx, dy, dz)
  return all * dry(floor, x, y, z, dx, dy, dz, clear(s, x, y, z, at.x, at.y, at.z, wide), wide)
}
/** Keeps up the speed `v` of a point that was at `was` and is at `now` */
function pace(v: Spot, was: Spot, now: Spot, still: boolean, k: number, dt: number) {
  v.x = still ? 0 : v.x + ((now.x - was.x) / dt - v.x) * k
  v.y = still ? 0 : v.y + ((now.y - was.y) / dt - v.y) * k
  v.z = still ? 0 : v.z + ((now.z - was.z) / dt - v.z) * k
  was.x = now.x
  was.y = now.y
  was.z = now.z
}
/** How far of `rest` it has turned after `t` seconds: at full speed first, then easing in */
function turns(rest: number, t: number) {
  const all = Math.abs(rest), full = Math.min(t, Math.max(0, all / TURN - 0.2)), far = TURN * full + (all - TURN * full) * (1 - Math.exp((full - t) * 5))
  return rest < 0 ? -far : far
}
const score = (free: number, want: number, up: number, round: number) => Math.min(free, want) + 1.5 * Math.min(free, 1.2) - 0.9 * up - 1.2 * Math.abs(round)

/** One step of the outdoor lens: from her head to the wanted place, in at once and out slowly; with a wall at her back it looks from higher up or
 *  from the side before it comes close. `cut`: a new picture, nothing is eased. `level`: it may not turn away from where she looks */
export function follow(l: Lens, s: Things, floor: Floor, v: View, dt: number, cut: boolean, level: boolean) {
  const h = v.head
  let turned = v.yaw - l.yaw
  turned -= Math.round(turned / (2 * Math.PI)) * 2 * Math.PI
  const k = Math.min(1, dt * 30), still = cut || dt < 1e-4 || Math.hypot(h.x - l.head.x, h.y - l.head.y, h.z - l.head.z) > 40 * dt
  pace(l.go, l.head, h, still, k, dt)
  pace(l.run, l.past, v.past, still, k, dt)
  l.spin = still ? 0 : l.spin + (turned / dt - l.spin) * k
  l.yaw = v.yaw
  if (cut) l.climb = l.swing = l.up = l.round = 0
  // along a wall: less over that shoulder
  const sx = Math.cos(v.yaw) * v.side, sz = Math.sin(v.yaw) * v.side, side = v.side * clear(s, h.x, h.y, h.z, h.x + sx, h.y, h.z + sz, WIDE + 0.05)
  l.side += (side - l.side) * (cut ? 1 : 1 - Math.exp(-dt * 9))
  // another way to look, when straight behind her there is too little room
  wish(v, l, 0, 0, AHEAD)
  const straight = open(s, floor, v, l, AHEAD, WIDE + 0.05)
  if (level || straight >= v.want) {
    l.up = l.round = 0
    l.free.length = 0
  } else {
    const all = cut || !l.free.length
    for (let i = 0; i < (all ? WAYS.length : 2); i++) {
      l.turn = (l.turn + 1) % WAYS.length
      const w = WAYS[l.turn]
      wish(v, l, Math.max(0, Math.min(w[0], 1.3 - v.pitch)), w[1], AHEAD)
      l.free[l.turn] = open(s, floor, v, l, AHEAD, WIDE + 0.05)
    }
    let best = score(straight, v.want, 0, 0) + (l.up || l.round ? 0 : 0.25), up = 0, round = 0
    for (let i = 0; i < WAYS.length; i++) {
      const w = WAYS[i], a = Math.max(0, Math.min(w[0], 1.3 - v.pitch)), good = score(l.free[i], v.want, a, w[1]) + (a === l.up && w[1] === l.round ? 0.25 : w[1] * l.swing < 0 ? -0.4 : 0)
      if (good > best) { best = good; up = a; round = w[1] }
    }
    l.up = up
    l.round = round
  }
  const up = cut ? l.up : turns(l.up - l.climb, dt), round = cut ? l.round : turns(l.round - l.swing, dt)
  l.climb += up
  l.swing += round
  // how far it may stand off now, and how far it must be in by when a corner comes round
  const long = Math.max(1, v.far / 6), pull = Math.max(12, PULL - Math.hypot(l.go.x, l.go.y, l.go.z)) * long // a ship's boom is seven times as long
  let soft = 99
  if (!cut) for (let i = 0; i < SOON.length; i++) {
    const t = SOON[i]
    wish(v, l, l.climb + turns(l.up - l.climb, t), l.swing + turns(l.round - l.swing, t), t)
    soft = Math.min(soft, open(s, floor, v, l, t, WIDE + Math.min(0.1, t)) + (i ? SOON[i - 1] : 0) * pull)
  }
  wish(v, l, l.climb, l.swing, 0)
  let hard = open(s, floor, v, l, 0, BARE)
  if (!cut && !level && hard < l.room - pull * dt) { // a corner it did not foresee: it stays on this side until it is close enough to pass
    const loose = Math.abs(turned) < dt * 6 ? 9 : Math.max(0.5, Math.abs(l.swing - l.round)) // how far from where it is to look: a quick turn is not held back for long
    const back = l.swing - round - turned, aside = (l.go.x * Math.cos(v.yaw + back) + l.go.z * Math.sin(v.yaw + back)) * dt / Math.max(1, l.room) // she walks on, it stands
    const slip = (SLIP * dt) / Math.max(1, l.room)
    let best = l.swing, tall = l.climb, most = hard
    for (let i = 0; i < 17 && hard < l.room - pull * dt; i++) { // or goes round or over it as the corner comes, further only if it must
      const far = Math.ceil(i / 4), to = i % 4, way = Math.max(l.round - loose, Math.min(back + aside + slip * (to === 1 ? far : to === 2 ? -far : 0), l.round + loose)), high = Math.min(1.3 - v.pitch, l.climb - up + slip * (to === 3 ? far : to ? 0 : -far))
      wish(v, l, high, way, 0)
      const here = open(s, floor, v, l, 0, BARE)
      const worth = here - SLIP * dt * Math.max(0, far - 1)
      if (worth > most) { most = worth; hard = here; best = way; tall = high }
    }
    l.climb = tall
    l.swing = best
    wish(v, l, l.climb, l.swing, 0)
  }
  const whole = Math.hypot(at.x - h.x, at.y - h.y, at.z - h.z)
  if (cut || l.room >= l.whole - 0.001) l.room = whole
  l.whole = whole
  soft = Math.min(soft, hard)
  // a post it stands before holds it; one it is past does not
  for (const o of s.thin) {
    one[0] = o
    const hit = ray(one, h.x, h.y, h.z, at.x, at.y, at.z, WIDE) * whole
    if (hit < whole && l.room < hit + 2 * (reach(o) + WIDE)) soft = Math.min(soft, hit)
  }
  l.room = Math.min(hard, cut ? soft : l.room > soft ? Math.max(soft, l.room - pull * dt) : Math.min(soft, l.room + EASE * long * dt))
  const part = l.room / whole
  l.x = h.x + (at.x - h.x) * part
  l.y = h.y + (at.y - h.y) * part
  l.z = h.z + (at.z - h.z) * part
}
/** The last look, once shake and framing have moved the lens: over the ground, and back towards her head out of anything solid */
export function settle(s: Things, floor: Floor, head: Spot, p: Spot) {
  for (let i = 0; i < 3; i++) { // over the ground it may stand in something else: the wall has the last word
    p.y = Math.max(p.y, under(floor, p.x, p.z) + 0.2)
    const dx = p.x - head.x, dy = p.y - head.y, dz = p.z - head.z
    const k = dry(floor, head.x, head.y, head.z, dx, dy, dz, clear(s, head.x, head.y, head.z, p.x, p.y, p.z, 0.1), 0)
    if (k === 1) return
    p.x = head.x + dx * k
    p.y = head.y + dy * k
    p.z = head.z + dz * k
  }
  for (let i = 0; i < 8 && p.y < under(floor, p.x, p.z) + 0.1; i++) { // in a cleft: closer to her head
    p.x = (p.x + head.x) / 2
    p.y = (p.y + head.y) / 2
    p.z = (p.z + head.z) / 2
  }
}
