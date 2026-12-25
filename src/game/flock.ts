// Shore and sky birds (0.29): sandpipers on the tideline, macaw flocks on roofs and palm crowns, and the perched catalogue macaw.
// Top half is the simulation (no three.js calls, own rand, stops with the game); bottom half draws it, one batch for every bird.
import * as T from 'three'
import type { Barrier, Pulse, Simulation } from './simulation'
import { moving } from './look'
import { soften } from './materials'
import { berth } from './places'
import { STEP, changes, free, gap, reach, topAt, type Part as Solid } from './solids'
import { perIsland } from './wildlife'
import { clamp, dist, ground, islands, nearSite, rand, step, tau, type Point } from './world'

export type Kind = 'macaw' | 'piper'
type XYZ = { x: number; y: number; z: number }
type Spot = XYZ & { face: number }
export type Crown = (w: Barrier) => XYZ | null | undefined
export type Bird = XYZ & {
  kind: Kind; k: number; state: 'ground' | 'crouch' | 'fly' | 'land'
  yaw: number; yawRate: number; speed: number; vy: number
  // pose, read by the view
  pitch: number; roll: number; flap: number; amp: number; fold: number; tuck: number; crouch: number; lift: number
  headYaw: number; headPitch: number; bodyPitch: number; walk: number; moving: number
  // behaviour
  act: 'idle' | 'look' | 'preen' | 'ruffle' | 'stretch' | 'hop' | 'squabble' | 'peck' | 'run'
  actT: number; actD: number; turn: number; delay: number; boost: number; air: number; glide: number
  spot: Spot; goal: Spot | null; from: (XYZ & { vx: number; vy: number; vz: number; T: number; t: number }) | null
}
type Flock = { kind: Kind; birds: Bird[]; air: boolean; wait: number; centre: Point; alt: number; placed: boolean; tries: number }
export type World = Pick<Simulation, 'j' | 'time' | 'speed' | 'crouch' | 'sailing' | 'barriers'> & { combat: { strike: number; live: readonly Point[] } }
const at = (site: number, u: number, v: number): Point => ({ x: islands[site].x + u, z: islands[site].z - islands[site].rz + v })

const RULES = {
  macaw: { cruise: 6.6, beat: 19, near: 9, mob: 16, shy: 4.2 },
  piper: { cruise: 6, beat: 44, near: 6, mob: 9, shy: 3.4 },
}
const GAP = 0.45 // m between two sandpipers on the sand: drawn at SCALE, closer ones merge into one smeared bird
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))
const ease = (v: number, to: number, rate: number, dt: number) => v + (to - v) * Math.min(1, rate * dt)
const bearing = (a: Point, b: Point) => Math.atan2(b.x - a.x, a.z - b.z)

// ---------------------------------------------------------------- what a bird cannot fly through

// Roof cones measured off palm-house.glb and bohio.glb at size 1 (apex, cone intercept, slope)
const ROOF = { house: [5.16, 4.9, 0.76], bohio: [6.56, 6.65, 1.15] }
const size = (w: Barrier) => (w.k === 'hut' ? w.r / 3.04 : w.r / 0.19)
const lopped = (w: Barrier) => w.h - ground(w) < 3
// a rock or a post with an exact top, high enough to be out of reach and low enough to be seen
const stone = (w: Barrier) => (w.k === 'boulder' || w.k === 'column') && !!w.parts && w.h - ground(w) > 0.8 && w.h - ground(w) < 6
export const perchable = (w: Barrier, island: number) =>
  w.k === 'palm' ? !lopped(w) : !((w.s ?? 0) > 0) && (w.k === 'hut' ? island !== 7 : (w.k === 'stall' && w.top !== undefined) || stone(w))
/** The highest real top over (x, z), or -Infinity */
function topOf(parts: Solid[], x: number, z: number) {
  let top = -Infinity
  for (const o of parts) if (gap(o, x, z) < 0) top = Math.max(top, topAt(o, x, z))
  return top
}
/** Nothing of w comes within `room` of a sandpiper at q. A pebble is a step for her but not for a bird: a side is read at the sand, where it is widest */
function offOf(w: Barrier, q: Point, room: number) {
  if (!w.parts) return dist(w, q) >= w.r + room
  let y = NaN // the ground is dear: only for what is near
  for (const o of w.parts) {
    const far = reach(o) + room
    if (Math.abs(o.x - q.x) >= far || Math.abs(o.z - q.z) >= far) continue
    if (y !== y) y = ground(q)
    if (o.lo < y + 0.3 && (o.mould ? o.hi : topAt(o, q.x, q.z)) > y + 0.02 && gap(o, q.x, q.z, y) < room) return false
  }
  return true
}

/** The roof height of a hut at distance d from its post */
export function roofAt(w: Barrier, d: number) {
  const [apex, c, slope] = w.b ? ROOF.bohio : ROOF.house, s = size(w)
  return ground(w) + Math.min(apex * s, c * s - slope * d)
}

/** How high the solid thing under (x, z) reaches for a bird at height y; -Infinity in open air */
export function solidAt(w: Barrier, x: number, y: number, z: number, crown?: Crown): number {
  let cx = w.x, cz = w.z
  const far = Math.max(6, w.r * 1.8)
  if (Math.abs(x - cx) > far || Math.abs(z - cz) > far) return -Infinity
  // a stall roof, wider than what the hero bumps into; with exact parts under it, it carries only what comes from above
  if (w.top !== undefined && Math.hypot(x - cx, z - cz) < w.r * (w.parts ? 0.72 : 1.8) && (!w.parts || y > w.top - 1.5)) return w.top
  if (w.parts && w.k !== 'palm') {
    // only what reaches down to the bird: thatch and lintels overhead are flown under
    let top = -Infinity
    for (const o of w.parts) if (o.lo <= y + 0.1 && gap(o, x, z, y) < 0.02) top = Math.max(top, topAt(o, x, z))
    return top
  }
  if (w.k === 'palm') {
    // the trunk leans out towards its crown, as the drawn one does (x = 1.25 t²)
    const top = crown?.(w)
    if (top) {
      const u = clamp((y - ground(w)) / (top.y - ground(w)))
      cx += (top.x - w.x) * u * u
      cz += (top.z - w.z) * u * u
    }
  }
  const d = Math.hypot(x - cx, z - cz)
  if (w.k === 'hut') return d < w.r * 1.1 ? roofAt(w, d) : -Infinity
  if (d >= w.r) return -Infinity
  // a forest trunk runs up into its canopy: birds go round it, never over
  return w.tree ? ground(w) + 30 : w.h - ground(w) > 40 ? ground(w) + 4.5 : w.h
}

const BIRD = { r: 0.15, tall: STEP + 0.1 } // for push(): feet a step under the bird, so that every top above it stops it
function collide(b: Bird, walls: Barrier[], crown?: Crown) {
  for (const w of walls) {
    const top = solidAt(w, b.x, b.y, b.z, crown)
    if (b.y >= top) continue
    if (top - b.y < 1.2 || w.k === 'hut') b.y = top // over it
    else if (w.parts) free(w.parts, b, b.y - STEP, BIRD)
    else {
      // round it: out to the bark, and keep only the speed that runs along it
      const a = Math.atan2(b.z - w.z, b.x - w.x)
      let r = Math.hypot(b.x - w.x, b.z - w.z)
      while (b.y < solidAt(w, b.x, b.y, b.z, crown) && r < w.r + 3) {
        r += 0.08
        b.x = w.x + Math.cos(a) * r
        b.z = w.z + Math.sin(a) * r
      }
    }
  }
  b.y = Math.max(b.y, ground(b))
}

// ---------------------------------------------------------------- the simulation

export function createBirds(compact: boolean, crown: Crown = () => null) {
  let random = rand(1), island = -1, fighting = 0, retry = 0
  const flocks: Flock[] = []
  const noises: { p: Point; r: number }[] = []
  // what is solid this tick: the island's barriers and the hull tied up at the pier
  let walls: Barrier[] = [], solid: Barrier[] | null = null, moored = '', counted = 0, turned = 0
  // an island has thousands of trunks: each 8 m square keeps the few within 16 m of its middle
  const bins = new Map<number, { all: Barrier[]; exact: Barrier[]; plain: Barrier[] }>()
  const close = (p: Point) => bin(p).all
  function bin(p: Point) {
    const x = Math.floor(p.x / 8), z = Math.floor(p.z / 8), k = x * 65536 + z
    let list = bins.get(k)
    if (!list) {
      const all = walls.filter((w) => Math.abs(w.x - x * 8 - 4) < 12 + Math.max(4, w.r) && Math.abs(w.z - z * 8 - 4) < 12 + Math.max(4, w.r))
      bins.set(k, (list = { all, exact: all.filter((w) => !!w.parts), plain: all.filter((w) => !w.parts) }))
    }
    return list
  }
  function obstacles(s: World) {
    const j = s.j, m = j.moored, type = j.ship?.type
    const hull = s.sailing ? null : m ? m : type !== undefined && j.hull > 0 && island < 8 ? { ...at(island, berth(type), -11), yaw: 0, type } : null
    const key = hull ? `${hull.x.toFixed(1)},${hull.z.toFixed(1)},${hull.type}` : ''
    if (solid === s.barriers && counted === s.barriers.length && turned === changes.n && moored === key) return
    solid = s.barriers
    counted = solid.length
    turned = changes.n
    bins.clear()
    moored = key
    walls = s.barriers
    if (!hull || hull.type < 3) return // a canoe is lower than a bird flies
    const beam = berth(hull.type) - 2.3
    walls = walls.concat([-1, 0, 1].map((i) => ({ ...step(hull, hull.yaw, i * beam), r: beam, h: 7 })))
  }
  const between = (a: number, b: number) => a + random() * (b - a)

  const bird = (kind: Kind, k: number): Bird => ({
    kind, k, state: 'ground', x: 0, y: 0, z: 0, yaw: between(0, tau), yawRate: 0, speed: 0, vy: 0,
    pitch: 0, roll: 0, flap: between(0, tau), amp: 0, fold: 1, tuck: 0, crouch: 0, lift: 0, headYaw: 0, headPitch: 0, bodyPitch: 0, walk: 0, moving: 0,
    act: 'idle', actT: 0, actD: between(0.2, 2), turn: 0, delay: 0, boost: 0, air: 0, glide: between(0, 2.8),
    spot: { x: 0, y: 0, z: 0, face: 0 }, goal: null, from: null,
  })
  const settle = (b: Bird, spot: Spot) => {
    Object.assign(b, { x: spot.x, y: spot.y, z: spot.z, yaw: spot.face, spot, goal: null, from: null, state: 'ground', fold: 1, amp: 0, tuck: 0, pitch: 0, roll: 0, speed: 0, vy: 0, yawRate: 0, act: 'idle', actT: 0, lift: 0 })
  }

  function reset(site: number) {
    island = site // the rng and the birds below are this island's
    random = rand(site * 6151 + 977)
    const list: Flock[] = []
    const make = (kind: Kind, n: number) => list.push({ kind, birds: Array.from({ length: n }, (_, k) => bird(kind, k)), air: false, wait: between(8, 30), centre: { x: 0, z: 0 }, alt: 14, placed: false, tries: 0 })
    make('piper', compact ? 4 : 6)
    if (islands[site].peak >= 40) for (let f = 0; f < (compact ? 1 : 2); f++) make('macaw', compact ? 3 : 4)
    return { list, random, retry: 0, fighting: -1 }
  }
  const isle = perIsland<ReturnType<typeof reset>, World>(reset)
  let shown: ReturnType<typeof reset> | null = null

  // -------------------------------------------------- where to stand

  function shore(near: Point, lo: number, hi: number, hero: Point, clear: number): Point | null {
    for (let n = 0; n < 90; n++) {
      const p = step(near, random() * tau, between(lo, hi)), h = ground(p)
      if (h > 0.05 && h < 0.6 && dist(p, hero) >= clear && close(p).every((w) => offOf(w, p, 0.8))) return p
    }
    return null
  }
  // dry tideline, clear of every barrier
  const sand = (q: Point) => {
    const h = ground(q)
    return h > 0.03 && h < 0.8 && close(q).every((w) => offOf(w, q, 0.3))
  }
  const beach = (p: Point, face: number, taken: (Point | null)[]): Spot | null => {
    for (let n = 0; n < 40; n++) {
      const q = n ? step(p, random() * tau, between(0.3, 2.2)) : p
      if (sand(q) && !taken.some((o) => o && dist(o, q) < GAP)) return { x: q.x, y: ground(q), z: q.z, face }
    }
    return null
  }
  const nudge = (b: Bird, yaw: number, d: number) => {
    const p = step(b, yaw, d)
    if (!sand(p)) return
    b.x = p.x
    b.z = p.z
    b.y = ground(p)
  }
  // standing birds that have come too close step aside
  function apart(birds: Bird[]) {
    for (let i = 0; i < birds.length; i++)
      for (let k = i + 1; k < birds.length; k++) {
        const a = birds[i], b = birds[k]
        if ((a.state !== 'ground' && a.state !== 'crouch') || (b.state !== 'ground' && b.state !== 'crouch')) continue
        const gap = dist(a, b)
        if (gap >= GAP) continue
        const way = gap > 1e-4 ? bearing(a, b) : i + k
        nudge(a, way + Math.PI, (GAP - gap) / 2)
        nudge(b, way, (GAP - gap) / 2)
      }
  }

  // Places for a whole macaw flock: a stall's ridge, the ridge and slopes of one roof, or the crown of one palm
  function roost(f: Flock, s: World, clear: number): Spot[] | null {
    const taken = flocks.filter((o) => o !== f).map((o) => o.birds[0].goal ?? o.birds[0].spot)
    const all = walls.filter((w) => perchable(w, island) && dist(w, s.j) > clear && dist(w, s.j) < 75 && !taken.some((t) => dist(t, w) < 6) && !s.combat.live.some((m) => dist(m, w) < 18))
    const stalls = all.filter((w) => w.k === 'stall'), high = all.filter((w) => w.k === 'hut' || w.k === 'palm'), huts = high.filter((w) => w.k === 'hut')
    const stones = all.filter(stone)
    // stalls first: the lowest perch, where the game camera still finds a macaw
    const list = stones.length && ((!stalls.length && !high.length) || random() < 0.2) ? stones
      : stalls.length && (!high.length || random() < 0.75) ? stalls : huts.length && (random() < 0.7 || huts.length === high.length) ? huts : high.filter((w) => w.k === 'palm')
    if (!list.length) return null
    // the nearer of a few picks: a flock the hero can see is worth more than one behind the hill
    let w = list[Math.floor(random() * list.length)]
    for (let n = 0; n < 2; n++) {
      const o = list[Math.floor(random() * list.length)]
      if (dist(o, s.j) < dist(w, s.j)) w = o
    }
    const turn = random() * tau, top = w.k === 'palm' ? crown(w) ?? { x: w.x, y: ground(w) + 7.7 * size(w), z: w.z } : null
    // stones and roofs lie over one another: the top at a point is the highest of all of them, or the bird sits inside one
    const stoneTop = (p: Point) => close(p).reduce((y, v) => (v.parts ? Math.max(y, topOf(v.parts, p.x, p.z)) : y), -Infinity)
    const spots = f.birds.map((b) => {
      if (w.k === 'stall') {
        // in a row along the ridge, looking off one side or the other
        const u = (b.k - (f.birds.length - 1) / 2) * 0.8, yaw = w.yaw!
        return { x: w.x + Math.cos(yaw) * u, y: w.top!, z: w.z - Math.sin(yaw) * u, face: (random() < 0.5 ? Math.PI : 0) - yaw }
      }
      const a = turn + (b.k * tau) / f.birds.length
      if (top) {
        // out on one of the four highest fronds (foliage.ts palmGeometry), where the leaves do not bury them
        const j = 23 - b.k, tier = j / 23, u = 0.45, out = u * 2.75 * size(w), leaf = j * 2.39996 + 0.09, yaw = Math.atan2(w.z - top.z, top.x - w.x)
        const lx = Math.sin(leaf) * out, lz = Math.cos(leaf) * out, x = lx * Math.cos(yaw) + lz * Math.sin(yaw), z = lz * Math.cos(yaw) - lx * Math.sin(yaw)
        return { x: top.x + x, y: top.y + size(w) * (0.18 + (1.25 + tier * 3.85) * u - (6.2 - tier * 3.1) * u * u), z: top.z + z, face: Math.atan2(x, -z) }
      }
      // on the real top: a roof, a rock or a post; inwards where it is too narrow
      let d = b.k ? (w.k === 'hut' ? (0.75 + 0.3 * (b.k % 3)) * size(w) : 0.3 + 0.2 * b.k) : 0, p = step(w, a, d), y = w.parts ? topOf(w.parts, p.x, p.z) : roofAt(w, d)
      for (let n = 0; w.parts && y < w.h - (w.k === 'hut' ? 2.5 : 0.5) && n < 4; n++) { d *= 0.6; p = step(w, a, d); y = topOf(w.parts, p.x, p.z) }
      return { x: p.x, y: w.parts ? stoneTop(p) : y, z: p.z, face: a + between(-0.6, 0.6) }
    })
    return spots.every((o) => o.y > ground(o)) ? spots : null
  }

  function place(f: Flock, s: World) {
    if (f.kind === 'piper') {
      const home = shore(s.j, 9, 45, s.j, 9)
      if (!home) return
      for (const b of f.birds) {
        const spot = beach(home, between(0, tau), f.birds.slice(0, b.k).map((o) => o.spot)) ?? { x: home.x, y: ground(home), z: home.z, face: 0 }
        settle(b, spot)
      }
      f.centre = home
    } else {
      const spots = roost(f, s, 10)
      if (spots) f.birds.forEach((b, i) => settle(b, spots[i]))
      else if (++f.tries < 3) return // the village is still going up
      else {
        // no roof and no palm: they stay on the wing
        const c = step(s.j, random() * tau, 28)
        if (s.sailing || ground(c) < 0.3) return // macaws do not appear over open sea: the next retry looks again
        f.centre = c
        f.air = true
        f.alt = 14
        for (const b of f.birds) Object.assign(b, { x: c.x + b.k * 1.3, z: c.z + b.k, y: Math.max(0, ground(c)) + f.alt, state: 'fly', fold: 0, speed: RULES.macaw.cruise, tuck: 1 })
      }
      if (spots) f.centre = spots[0]
    }
    f.placed = true
    f.tries = 0
  }

  // -------------------------------------------------- lifting off and coming down

  const lift = (b: Bird, delay: number, away: number) => {
    if (b.state === 'fly' || b.state === 'crouch') return
    b.state = 'crouch'
    b.delay = delay
    b.turn = away
    b.goal = null
    b.actT = 0
  }
  function flush(f: Flock, s: World, threat: Point) {
    const c = f.birds[0]
    for (const b of f.birds) lift(b, random() * 0.25, bearing(threat, b) + between(-0.7, 0.7))
    f.air = true
    f.wait = f.kind === 'piper' ? 0.5 : between(7, 14)
    f.centre = step(c, bearing(threat, c) + between(-0.8, 0.8), f.kind === 'piper' ? 8 : 14)
    f.alt = f.kind === 'piper' ? 2.5 : between(10, 15)
  }

  function head(f: Flock, s: World) {
    if (f.kind === 'piper') {
      // a long hop down the beach, well clear of the hero
      const to = shore(f.centre, 4, 24, s.j, 14) ?? shore(s.j, 15, 45, s.j, 14)
      if (!to) return (f.wait = 1.5)
      f.centre = to
      f.birds.forEach((b, i) => (b.goal = beach(to, between(0, tau), f.birds.slice(0, i).map((o) => o.goal)) ?? { x: to.x, y: ground(to), z: to.z, face: 0 }))
    } else {
      const spots = roost(f, s, 14)
      if (!spots) return (f.wait = 3)
      f.centre = spots[0]
      f.birds.forEach((b, i) => (b.goal = spots[i]))
    }
  }

  // -------------------------------------------------- flight

  function fly(b: Bird, f: Flock, s: World, t: number, dt: number) {
    const r = RULES[b.kind]
    b.air += dt
    b.boost = Math.max(0, b.boost - dt)
    let tx: number, tz: number, alt: number, cruise = r.cruise
    const g = b.goal
    if (g) {
      const hd = dist(b, g)
      tx = g.x
      tz = g.z
      alt = g.y + (b.kind === 'piper' ? Math.min(2.5, 0.3 + hd * 0.3) : Math.min(7, 0.9 + hd * 0.32))
      if (hd < 7) cruise *= 0.5 + hd / 14
      if (hd < (b.kind === 'piper' ? 2.6 : 4) && b.y > g.y + 0.25 && (Math.abs(wrap(bearing(b, g) - b.yaw)) < 0.9 || hd < 0.8 || b.air > 14)) {
        const T_ = clamp((2 * Math.hypot(hd, b.y - g.y)) / (b.speed + 0.6), 0.4, 1.5)
        b.from = { x: b.x, y: b.y, z: b.z, vx: Math.sin(b.yaw) * b.speed, vy: b.vy, vz: -Math.cos(b.yaw) * b.speed, T: T_, t: 0 }
        b.state = 'land'
        return
      }
    } else {
      // round and round the flock's centre, strung out behind the leader
      const a = t * (b.kind === 'piper' ? 0.9 : 0.42) - b.k * 0.34, radius = (b.kind === 'piper' ? 6 : 13) + (b.k % 3) * 1.4
      tx = f.centre.x + Math.cos(a) * radius
      tz = f.centre.z + Math.sin(a) * radius
      alt = Math.max(0, ground(f.centre)) + f.alt + Math.sin(t * 0.7 + b.k * 2) * (b.kind === 'piper' ? 0.3 : 1.4)
    }
    // look ahead: climb over hills and roofs, swing round trunks
    const fx = Math.sin(b.yaw), fz = -Math.cos(b.yaw)
    let want = bearing(b, { x: tx, z: tz }), floor = ground(b) + 0.4, side = 0
    for (const d of [1.5, 4, 7.5]) {
      const p = { x: b.x + fx * d, z: b.z + fz * d }
      floor = Math.max(floor, ground(p) + (g && dist(p, g) < 3 ? 0.3 : 1.4))
      // exact walls ahead are climbed over (their circle may be mostly air); what it is coming to sit on is not
      if (!g || dist(p, g) > 3) for (const w of bin(p).exact) floor = Math.max(floor, solidAt(w, p.x, b.y, p.z) + 0.7)
    }
    let nearest = 9
    for (const w of bin(b).plain) {
      const dx = w.x - b.x, dz = w.z - b.z
      if (Math.abs(dx) > 11 || Math.abs(dz) > 11) continue
      const along = dx * fx + dz * fz, across = dz * fx - dx * fz, wide = w.k === 'hut' ? w.r * 1.1 : w.r
      if (along < -wide || along > 8 + wide || Math.abs(across) > wide + 0.6) continue
      const top = w.k === 'hut' ? roofAt(w, 0) : solidAt(w, w.x, b.y, w.z)
      if (top < b.y - 0.5) continue
      if (w.k === 'hut' || top - b.y < 2.5) floor = Math.max(floor, top + 0.7)
      else if (along < nearest) {
        nearest = along
        side = across > 0 ? -1 : 1
      }
    }
    if (side) want = b.yaw + side * 1.2
    alt = Math.max(alt, floor)
    const turn = g && dist(b, g) < 8 ? 3.8 : b.kind === 'piper' ? 3.4 : 2.4
    b.yawRate = ease(b.yawRate, clamp(wrap(want - b.yaw) * 2.6, -turn, turn), 6, dt)
    b.yaw += b.yawRate * dt
    b.speed = ease(b.speed, cruise, 2.2, dt)
    b.vy = ease(b.vy, clamp((alt - b.y) * 1.7, -3.2, 4), 4, dt)
    b.x += Math.sin(b.yaw) * b.speed * dt
    b.z -= Math.cos(b.yaw) * b.speed * dt
    b.y += b.vy * dt

    // flap when climbing or slow; otherwise a beat of flapping and a beat of gliding
    const work = b.boost > 0 || b.vy > 0.45 || b.speed < r.cruise * 0.75
    const beatAt = (t + b.glide) % 2.3 // a burst, a short glide with one flick in it, the wings never quite still
    const amp = b.boost > 0 ? 1.15 : work ? 0.9 : beatAt < 1.3 ? 0.75 : beatAt > 1.7 && beatAt < 1.95 ? 0.55 : 0.16
    b.amp = ease(b.amp, amp, 7, dt)
    if (b.amp > 0.05) b.flap += dt * r.beat * (b.boost > 0 ? 1.25 : work ? 1.05 : 0.9)
    b.fold = ease(b.fold, 0, 14, dt)
    b.tuck = ease(b.tuck, b.boost > 0.4 ? 0 : 1, 4, dt)
    b.roll = ease(b.roll, clamp(-b.yawRate * 0.35, -0.85, 0.85), 5, dt)
    b.pitch = ease(b.pitch, clamp(b.vy * 0.13, -0.5, 0.55), 5, dt)
  }

  function land(b: Bird, dt: number) {
    const a = b.from!, g = b.goal!
    a.t += dt
    // lifted over a neighbour's roof it lags its path: it touches down only when the perch is one step away, or after half a second
    const there = Math.hypot(g.x - b.x, g.y - b.y, g.z - b.z) <= 12 * dt || a.t > a.T + 0.5
    const u = Math.min(1, a.t / a.T), u2 = u * u, u3 = u2 * u
    const h0 = 2 * u3 - 3 * u2 + 1, h1 = (u3 - 2 * u2 + u) * a.T, h2 = 3 * u2 - 2 * u3, h3 = (u3 - u2) * a.T
    const fx = Math.sin(b.yaw) * 0.6, fz = -Math.cos(b.yaw) * 0.6
    const x = h0 * a.x + h1 * a.vx + h2 * g.x + h3 * fx, z = h0 * a.z + h1 * a.vz + h2 * g.z + h3 * fz
    b.speed = dt > 0 ? Math.hypot(x - b.x, z - b.z) / dt : b.speed
    b.x = x
    b.z = z
    b.y = h0 * a.y + h1 * a.vy + h2 * g.y + h3 * -1.1
    // the flare: nose up, wings forward and beating hard, feet reaching for the perch
    const flare = clamp((u - 0.45) / 0.4) * clamp((1 - u) / 0.12)
    b.pitch = ease(b.pitch, 0.85 * flare, 12, dt)
    b.roll = ease(b.roll, 0, 6, dt)
    b.amp = ease(b.amp, u > 0.4 ? 1.1 : 0.15, 9, dt)
    b.flap += dt * RULES[b.kind].beat * 1.15
    b.tuck = ease(b.tuck, -0.55 * (u < 0.92 ? 1 : 0), 9, dt)
    b.fold = 0
    if (u >= 1 && there) {
      settle(b, g)
      b.fold = 0 // folds over the next quarter second
      b.crouch = 1
      b.yaw = bearing(a, g)
      b.pitch = 0.2
    }
  }

  // -------------------------------------------------- on the ground or the perch

  function perch(b: Bird, f: Flock, s: World, t: number, dt: number) {
    b.fold = ease(b.fold, 1, 9, dt)
    b.amp = ease(b.amp, 0, 9, dt)
    b.tuck = ease(b.tuck, 0, 12, dt)
    b.pitch = ease(b.pitch, 0, 10, dt)
    b.roll = ease(b.roll, 0, 10, dt)
    b.crouch = ease(b.crouch, 0, 8, dt)
    b.actT += dt
    const u = clamp(b.actT / (b.actD || 1))
    if (b.actT >= b.actD) {
      b.actT = 0
      b.lift = 0
      const pick = random()
      if (b.kind === 'piper') {
        b.act = pick < 0.34 ? 'peck' : pick < 0.66 ? 'run' : pick < 0.74 ? 'hop' : pick < 0.8 ? 'preen' : 'look'
        b.actD = b.act === 'peck' ? between(0.6, 1.6) : b.act === 'run' ? between(0.35, 1.1) : b.act === 'hop' ? 0.3 : between(0.4, 1.4)
        // along the tideline, and back towards the others when it has strayed
        b.turn = dist(b, f.centre) > 4 ? bearing(b, f.centre) : b.yaw + between(-1.3, 1.3)
      } else {
        const mate = f.birds.find((o) => o !== b && o.state === 'ground' && o.act !== 'squabble' && dist(o, b) < 2.2 && Math.abs(o.y - b.y) < 0.9)
        b.act = pick < 0.34 ? 'look' : pick < 0.56 ? 'preen' : pick < 0.66 ? 'ruffle' : pick < 0.73 ? 'stretch' : pick < 0.85 ? 'hop' : mate ? 'squabble' : 'look'
        b.actD = b.act === 'preen' ? between(1.6, 3.2) : b.act === 'hop' ? 0.45 : b.act === 'ruffle' ? 0.7 : b.act === 'stretch' ? 1.5 : between(0.9, 2.6)
        b.turn = b.act === 'hop' ? b.yaw + between(1, 2.6) * (random() < 0.5 ? -1 : 1) : random() < 0.5 ? -1 : 1
        if (b.act === 'squabble' && mate) {
          b.actD = mate.actD = between(1, 1.8)
          mate.act = 'squabble'
          mate.actT = 0
          b.turn = bearing(b, mate)
          mate.turn = bearing(mate, b)
        }
      }
    }
    let hy = 0, hp = 0, bp = 0, moving = 0
    if (b.act === 'look') hy = Math.sin(b.actD * 37) * 1.3 * (u < 0.55 ? 1 : -0.4)
    if (b.act === 'peck') {
      const dip = Math.max(0, Math.sin(b.actT * 13))
      hp = -0.9 * dip
      bp = -0.55 * dip
    } else if (b.act === 'preen') {
      hy = (b.turn < 0 ? -1 : 1) * 2.3
      hp = -0.55 + 0.22 * Math.sin(b.actT * 15)
      b.fold = ease(b.fold, 0.72, 12, dt)
    } else if (b.act === 'ruffle') {
      b.roll = Math.sin(b.actT * 34) * 0.16 * (1 - u)
      b.fold = ease(b.fold, 0.6, 12, dt)
    } else if (b.act === 'stretch') {
      b.fold = ease(b.fold, 0.05, 6, dt)
      b.amp = u > 0.4 ? 0.5 : 0
      b.flap += dt * 12
      bp = 0.2
    } else if (b.act === 'squabble') {
      b.yaw += clamp(wrap(b.turn - b.yaw), -5 * dt, 5 * dt)
      const lunge = Math.max(0, Math.sin(b.actT * 11 + b.k * 3))
      hp = -0.35 * lunge
      bp = -0.3 * lunge
      b.fold = ease(b.fold, 0.35, 10, dt)
      b.amp = 0.35 * lunge
      b.flap += dt * 22
    } else if (b.act === 'hop') {
      b.lift = Math.sin(u * Math.PI) * (b.kind === 'piper' ? 0.07 : 0.14)
      b.yaw += clamp(wrap(b.turn - b.yaw), -7 * dt, 7 * dt)
      b.fold = ease(b.fold, 0.6, 14, dt)
      b.amp = 0.5
      b.flap += dt * 30
    } else if (b.act === 'run') {
      const yaw = b.yaw + clamp(wrap(b.turn - b.yaw), -8 * dt, 8 * dt), p = step(b, yaw, 0.95 * dt), h = ground(p)
      b.yaw = yaw
      if (h > 0.03 && h < 0.8 && close(p).every((w) => offOf(w, p, 0.15)) && !f.birds.some((o) => o !== b && dist(o, p) < GAP && dist(o, p) < dist(o, b))) {
        b.x = p.x
        b.z = p.z
        b.y = h
        b.walk += dt * 30
        moving = 1
      } else b.turn = b.yaw + 2
    }
    b.moving = ease(b.moving, moving, 14, dt)
    b.headYaw = ease(b.headYaw, hy, 14, dt)
    b.headPitch = ease(b.headPitch, hp, 18, dt)
    b.bodyPitch = ease(b.bodyPitch, bp, 16, dt)
  }

  // -------------------------------------------------- one tick

  const threatTo = (f: Flock, s: World): Point | null => {
    const r = RULES[f.kind]
    for (const b of f.birds) {
      if (b.state === 'fly' || b.state === 'crouch') continue
      const d = dist(b, s.j)
      if (!s.sailing && (d < r.shy * (s.crouch ? 0.6 : 1) || (s.speed > 4.2 && d < r.near * (s.crouch ? 0.6 : 1)) || (s.combat.strike > 0.3 && d < 10))) return s.j
      const mob = s.combat.live.find((m) => dist(m, b) < r.mob)
      if (mob) return mob
      const bang = noises.find((n) => dist(n.p, b) < n.r)
      if (bang) return bang.p
    }
    return null
  }

  return {
    flocks,
    /** A heavy landing, a slam or a gun: everything within r takes wing */
    noise(p: Point, r: number) {
      noises.push({ p: { x: p.x, z: p.z }, r })
    },
    update(s: World) {
      const site = nearSite(s.j).id, { v: here, dt, seen } = isle(site, s)
      if (here !== shown) {
        if (shown) Object.assign(shown, { retry, fighting }) // the rng keeps its own state
        shown = here
        island = site
        ;({ random, retry } = here)
        fighting = here.fighting < 0 ? s.combat.live.length : here.fighting
        flocks.length = 0
        flocks.push(...here.list)
      }
      if (dt <= 0) return
      obstacles(s)
      const started = !fighting && s.combat.live.length > 0
      fighting = s.combat.live.length
      const tried = (retry -= dt) <= 0
      if (tried) retry = Math.max(retry, -1) + 2
      for (const f of flocks) {
        if (!f.placed) {
          if (tried) place(f, s)
          continue
        }
        // left far behind, out of sight: set them down again where the hero is now
        if (dist(f.birds[0], s.j) > (f.kind === 'piper' ? 90 : 170)) {
          f.placed = f.air = false
          continue
        }
        let threat: Point | null | undefined
        for (const o of seen.keys()) if ((threat = threatTo(f, o))) break
        threat ??= started && dist(f.birds[0], s.j) < 30 ? s.j : null
        if (threat) flush(f, s, threat)
        if (f.air) {
          f.wait -= dt
          if (f.wait <= 0 && f.birds.every((b) => b.state === 'fly' && !b.goal)) head(f, s)
          if (f.birds.every((b) => b.state === 'ground')) {
            f.air = false
            f.wait = between(18, 45)
          }
        } else if (f.kind === 'macaw' && (f.wait -= dt) <= 0) {
          // off for a turn round the village
          const c = f.birds[0]
          for (const b of f.birds) lift(b, 0.1 + b.k * 0.22, c.yaw + between(-0.6, 0.6))
          f.air = true
          f.wait = between(12, 24)
          f.centre = step(c, random() * tau, 9)
          f.alt = between(10, 15)
        }
        for (const b of f.birds) {
          if (b.state === 'ground') perch(b, f, s, s.time, dt)
          else if (b.state === 'crouch') {
            // the stagger, then a crouch: body down, wings half up, then away
            b.delay -= dt
            b.lift = 0
            b.act = 'idle'
            if (b.delay < 0.14) {
              b.crouch = ease(b.crouch, 1, 22, dt)
              b.fold = ease(b.fold, 0.35, 14, dt)
              b.headYaw = ease(b.headYaw, 0, 14, dt)
              b.headPitch = ease(b.headPitch, 0.2, 14, dt)
            }
            if (b.delay <= 0) {
              b.state = 'fly'
              b.yaw = b.turn
              b.speed = 2.2
              b.vy = b.kind === 'piper' ? 2.6 : 3.4
              b.boost = 0.9
              b.air = 0
              b.amp = 1.15
              b.flap = Math.PI / 2 // wings start high, the first beat is down
              b.bodyPitch = b.headPitch = b.walk = b.moving = 0
            }
          } else {
            const x = b.x, y = b.y, z = b.z
            b.crouch = ease(b.crouch, 0, 10, dt)
            b.headPitch = ease(b.headPitch, 0, 8, dt)
            b.headYaw = ease(b.headYaw, clamp(b.yawRate * -0.4, -0.7, 0.7), 8, dt)
            if (b.state === 'fly') fly(b, f, s, s.time, dt)
            else land(b, dt)
            collide(b, close(b), crown)
            // lifted over a roof or pushed out of a stone, it still moves at a bird's pace, never a metre in one tick
            const far = Math.hypot(b.x - x, b.y - y, b.z - z), most = 12 * dt, on = b.state as Bird['state'] === 'ground'
            if (far > most && !on) { b.x = x + ((b.x - x) * most) / far; b.y = y + ((b.y - y) * most) / far; b.z = z + ((b.z - z) * most) / far }
          }
        }
        if (f.kind === 'piper') apart(f.birds)
      }
      noises.length = 0
    },
  }
}

// ---------------------------------------------------------------- the drawing

const PARTS = ['body', 'head', 'tail', 'wingL', 'wingR', 'tipL', 'tipR', 'folded', 'legL', 'legR'] as const
type Part = (typeof PARTS)[number]
const PARENT: Record<Part, Part | null> = { body: null, head: 'body', tail: 'body', wingL: 'body', wingR: 'body', tipL: 'wingL', tipR: 'wingR', folded: 'body', legL: null, legR: null }
// geometry round each part's own pivot, and that pivot in the bird (feet at y = 0, forward -Z)
type Parts = Record<Part, { geo: T.BufferGeometry; at: T.Vector3 }>
type Model = { part: Parts; material: T.Material } // one material a bird
// the kiln nodes (tools/kiln/examples/tideborn/birds.py): the macaw has two-part wings and painted feet, the sandpiper no tail
const NODES: Record<Kind, Partial<Record<Part, string>>> = {
  macaw: { body: 'body', head: 'head', tail: 'tail', wingL: 'wingL1', tipL: 'wingL2', wingR: 'wingR1', tipR: 'wingR2', folded: 'wingF', legL: 'legL', legR: 'legR' },
  piper: { body: 'body', head: 'head', wingL: 'wingL', wingR: 'wingR', legL: 'legL', legR: 'legR' },
}
// how the wings lie when folded (sweep back, chord on edge), how far out from the flank, how much shorter
const FOLD = { macaw: { x: 1.3, y: 1.5, out: 0.025, shrink: 0.35 }, piper: { x: 1.36, y: 1.47, out: 0.008, shrink: 0.3 } }

function paint(g: T.BufferGeometry, color: number) {
  const n = g.index ? g.toNonIndexed() : g
  const c = new T.Color(color), count = n.getAttribute('position').count, data = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) data.set([c.r, c.g, c.b], i * 3)
  n.setAttribute('color', new T.BufferAttribute(data, 3))
  n.deleteAttribute('uv')
  return n
}
function merge(list: T.BufferGeometry[]) {
  const out = new T.BufferGeometry()
  for (const [name, { itemSize }] of Object.entries(list[0].attributes)) {
    const data: number[] = []
    for (const g of list) {
      const a = g.getAttribute(name)
      for (let i = 0; i < a.count; i++) for (let c = 0; c < itemSize; c++) data.push(a.getComponent(i, c))
    }
    out.setAttribute(name, new T.Float32BufferAttribute(data, itemSize))
  }
  return out
}
const egg = (color: number, rx: number, ry: number, rz: number, x = 0, y = 0, z = 0) => paint(new T.SphereGeometry(1, 9, 7).scale(rx, ry, rz).translate(x, y, z), color)
// a flat feathered blade from the pivot: out along x (wing) or back along z (tail)
function blade(color: number, span: number, root: number, tip: number, side: number, z = 0, y = 0) {
  const g = new T.BoxGeometry(span, 0.012, 1, 3, 1, 1), p = g.getAttribute('position')
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) / span + 0.5, chord = root + (tip - root) * u
    p.setXYZ(i, side * u * span, p.getY(i) + y, z + p.getZ(i) * chord + u * u * root * 0.35)
  }
  if (side < 0) {
    // mirroring turned the faces inside out
    const index = g.getIndex()!
    for (let i = 0; i < index.count; i += 3) {
      const a = index.getX(i + 1)
      index.setX(i + 1, index.getX(i + 2))
      index.setX(i + 2, a)
    }
  }
  g.computeVertexNormals()
  return paint(g, color)
}

// Stand-ins with the parts the kiln birds carry, until public/fauna/*.glb is there
function standIn(kind: Kind): Parts {
  const m = kind === 'macaw'
  const v = (x: number, y: number, z: number) => new T.Vector3(x, y, z)
  const [coat, belly, band, flight, horn, leg] = m ? [0xc4271c, 0xd8361f, 0xe8b622, 0x1f56b0, 0xe9dfc6, 0x3a332c] : [0x8a755c, 0xe8e2d2, 0xbda98a, 0x4c4238, 0x201c18, 0x2c2620]
  const s = m ? 1 : 0.42
  const eye = (x: number, y: number, z: number) => egg(0x14110f, 0.011, 0.011, 0.011, x, y, z)
  const head = m
    ? merge([egg(coat, 0.07, 0.072, 0.078, 0, 0.02, -0.02), egg(horn, 0.058, 0.042, 0.04, 0, 0.012, -0.068), paint(new T.ConeGeometry(0.036, 0.085, 7).rotateX(-2.3).translate(0, 0.004, -0.11), horn), eye(0.058, 0.04, -0.07), eye(-0.058, 0.04, -0.07)])
    : merge([egg(coat, 0.03, 0.028, 0.032, 0, 0.006, -0.008), egg(belly, 0.026, 0.018, 0.026, 0, -0.008, -0.012), paint(new T.ConeGeometry(0.005, 0.066, 5).rotateX(-Math.PI / 2).translate(0, 0, -0.068), horn), eye(0.024, 0.012, -0.024), eye(-0.024, 0.012, -0.024)])
  const part = (geo: T.BufferGeometry, x: number, y: number, z: number) => ({ geo, at: v(x * s, y * s, z * s) })
  const wing = (side: number) => merge([blade(coat, 0.27 * s, 0.19 * s, 0.17 * s, side), blade(band, 0.24 * s, 0.07 * s, 0.07 * s, side, 0.02 * s, 0.009)])
  const tip = (side: number) => blade(flight, 0.34 * s, 0.17 * s, 0.035 * s, side)
  const shank = () => merge([paint(new T.CylinderGeometry(0.011 * s, 0.009 * s, (m ? 0.1 : 0.16) * s, 5).translate(0, (m ? -0.05 : -0.08) * s, 0), leg), paint(new T.BoxGeometry(0.03 * s, 0.012 * s, 0.08 * s).translate(0, (m ? -0.096 : -0.156) * s, -0.012 * s), leg)])
  const hip = m ? 0.1 : 0.16
  return {
    body: part(merge([egg(coat, 0.092 * s, 0.096 * s, 0.17 * s), egg(belly, 0.078 * s, 0.075 * s, 0.12 * s, 0, -0.028 * s, -0.035 * s)]), 0, hip + 0.07, 0),
    head: part(head, 0, hip + 0.16, -0.14),
    tail: part(m ? merge([-1, 0, 1].map((i) => paint(new T.ConeGeometry(0.034, i ? 0.34 : 0.48, 4).rotateX(Math.PI / 2).scale(1, 0.3, 1).translate(i * 0.032, 0, (i ? 0.17 : 0.24) - 0.02), i ? flight : coat))) : merge([egg(flight, 0.02, 0.008, 0.035, 0, 0, 0.022)]), 0, hip + 0.06, 0.14),
    wingL: part(wing(-1), -0.072, hip + 0.12, -0.04),
    wingR: part(wing(1), 0.072, hip + 0.12, -0.04),
    tipL: part(tip(-1), -0.342, hip + 0.12, -0.04),
    tipR: part(tip(1), 0.342, hip + 0.12, -0.04),
    folded: part(m ? merge([-1, 1].map((i) => egg(flight, 0.022, 0.05, 0.19, i * 0.08, 0, 0.05))) : egg(flight, 0, 0, 0), 0, hip + 0.09, 0),
    legL: part(shank(), -0.04, hip, 0.01),
    legR: part(shank(), 0.04, hip, 0.01),
  }
}

// A rigid-part GLB: take each named node's own meshes and the point it turns about
function fromScene(scene: T.Object3D, kind: Kind): Model | null {
  scene.updateMatrixWorld(true)
  const names = NODES[kind], out = {} as Parts, taken = new Set(Object.values(names))
  let material: T.Material | null = null, keys: [string, number][] = []
  for (const name of PARTS) {
    if (!names[name]) continue
    const node = scene.getObjectByName(names[name]!)
    if (!node) return null
    const turns = new T.Vector3().setFromMatrixPosition(node.matrixWorld)
    const meshes: T.BufferGeometry[] = []
    node.traverse((o) => {
      const mesh = o as T.Mesh
      // a child that is itself a named part draws as that part
      for (let p: T.Object3D | null = mesh; p && p !== node; p = p.parent) if (taken.has(p.name)) return
      if (!mesh.isMesh) return
      material ??= mesh.material as T.Material
      soften(mesh.geometry)
      const g = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry
      if (!keys.length) keys = Object.entries(g.attributes).map(([k, a]) => [k, a.itemSize])
      const clean = new T.BufferGeometry()
      for (const [key, size] of keys) {
        const a = g.getAttribute(key), data = new Float32Array(g.getAttribute('position').count * size)
        for (let i = 0; i < data.length / size; i++) for (let c = 0; c < size; c++) data[i * size + c] = a.getComponent(i, c)
        clean.setAttribute(key, new T.BufferAttribute(data, size))
      }
      meshes.push(clean.applyMatrix4(mesh.matrixWorld).translate(-turns.x, -turns.y, -turns.z))
    })
    if (!meshes.length) return null
    out[name] = { geo: merge(meshes), at: turns }
  }
  if (!material) return null
  // parts this bird has not got: an empty triangle keeps the rig and the batch the same for all
  for (const name of PARTS)
    if (!out[name]) {
      const empty = new T.BufferGeometry()
      for (const [key, size] of keys) empty.setAttribute(key, new T.BufferAttribute(new Float32Array(3 * size), size))
      out[name] = { geo: empty, at: new T.Vector3() }
    }
  // the game's forward is -Z and its ground y = 0: turn a +Z model round, stand it on its lowest point
  if (out.head.at.z > out.body.at.z)
    for (const name of PARTS) {
      out[name].geo.rotateY(Math.PI)
      out[name].at.set(-out[name].at.x, out[name].at.y, -out[name].at.z)
    }
  let low = Infinity
  for (const name of PARTS)
    if (names[name]) {
      out[name].geo.computeBoundingBox()
      low = Math.min(low, out[name].at.y + out[name].geo.boundingBox!.min.y)
    }
  for (const name of PARTS) if (names[name]) out[name].at.y -= low
  return { part: out, material: moving(material) }
}

const models = {} as Record<Kind, Model>
const version = { n: 0 }
const fetched = new Set<Kind>()
const painted = () => moving(new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: T.DoubleSide }))
function model(kind: Kind) {
  models[kind] ??= { part: standIn(kind), material: painted() }
  if (!fetched.has(kind) && typeof window !== 'undefined') {
    fetched.add(kind)
    void import('three/addons/loaders/GLTFLoader.js')
      .then(async ({ GLTFLoader }) => new GLTFLoader().setMeshoptDecoder((await import('three/addons/libs/meshopt_decoder.module.js')).MeshoptDecoder).loadAsync(`/fauna/${kind === 'macaw' ? 'macaw' : 'sandpiper'}.glb`))
      .then((f) => {
        const next = fromScene(f.scene, kind)
        if (!next) return console.warn('bird model lacks the part names', kind, Object.values(NODES[kind]).join(' '))
        models[kind] = next
        version.n++
      })
      .catch((e) => console.warn('bird model not loaded, stand-in kept', kind, e))
  }
  return models[kind]
}

type Rig = { root: T.Object3D; part: Record<Part, T.Object3D> }
function rig(): Rig {
  const root = new T.Object3D(), part = {} as Record<Part, T.Object3D>
  for (const name of PARTS) {
    part[name] = new T.Object3D()
    ;(PARENT[name] ? part[PARENT[name]!] : root).add(part[name])
  }
  root.rotation.order = 'YXZ'
  part.head.rotation.order = part.wingL.rotation.order = part.wingR.rotation.order = 'YXZ'
  return { root, part }
}

type Pose = Pick<Bird, 'kind' | 'pitch' | 'roll' | 'flap' | 'amp' | 'fold' | 'tuck' | 'crouch' | 'headYaw' | 'headPitch' | 'bodyPitch' | 'walk' | 'moving'>
function pose(r: Rig, m: Model, b: Pose) {
  const p = r.part, way = FOLD[b.kind]
  for (const name of PARTS) p[name].position.copy(m.part[name].at).sub(PARENT[name] ? m.part[PARENT[name]!].at : ZERO)
  const sit = b.crouch * (b.kind === 'piper' ? 0.02 : 0.05)
  p.body.position.y -= sit
  // a resting parrot sits upright, chest up and tail hanging; a sandpiper stays level
  const up = b.kind === 'macaw' ? 0.6 * b.fold * (1 - b.crouch * 0.5) : 0
  p.body.rotation.x = up + b.bodyPitch - b.crouch * 0.15
  p.head.rotation.set(b.headPitch - b.bodyPitch * 0.2 - up * 0.85, b.headYaw, 0)
  const fold = b.fold, open = 1 - fold
  const beat = Math.sin(b.flap) * b.amp, lag = Math.sin(b.flap - 1.15) * b.amp
  for (const [wing, tip, side] of [[p.wingL, p.tipL, -1], [p.wingR, p.tipR, 1]] as const) {
    // folding sweeps the wing back along the flank and stands its chord on edge
    wing.position.x += side * fold * way.out
    wing.rotation.set(fold * way.x, -side * fold * way.y, side * (0.12 + beat * 0.85) * open)
    wing.scale.x = 1 - fold * way.shrink
    // a macaw has a shut wing of its own: the spread one folds most of the way, then they trade places
    if (b.kind === 'macaw') wing.scale.setScalar(fold > 0.62 ? 0 : 1 - fold * 0.5)
    tip.rotation.set(0, -side * fold * 0.1, side * (lag * 0.6 + 0.05) * open)
    tip.scale.x = 1 - fold * way.shrink
  }
  p.folded.scale.setScalar(b.kind === 'macaw' && fold > 0.62 ? 1 : 0)
  p.tail.rotation.x = (b.kind === 'macaw' ? 0.05 * fold : 0) -b.pitch * 0.25 - Math.sin(b.flap) * 0.06 * b.amp - b.bodyPitch * 0.3
  p.legL.rotation.x = -1.35 * Math.max(0, b.tuck) - Math.min(0, b.tuck) * 1.3 + Math.sin(b.walk) * 0.7 * b.moving
  p.legR.rotation.x = -1.35 * Math.max(0, b.tuck) - Math.min(0, b.tuck) * 1.3 - Math.sin(b.walk) * 0.7 * b.moving
}
const ZERO = new T.Vector3()

const SCALE: Record<Kind, number> = { macaw: 1.5, piper: 2.2 } // smaller and the game camera loses a macaw on the roofs, a sandpiper on the sand

/** The catalogue macaw: the same bird, sitting on its own post, never leaving it */
export function perchedMacaw() {
  const root = new T.Group()
  const wood = new T.MeshStandardMaterial({ color: 0x5d4128, roughness: 0.95 })
  const post = new T.Mesh(new T.CylinderGeometry(0.05, 0.085, 1.14, 7).translate(0, 0.57, 0), wood)
  const bar = new T.Mesh(new T.CylinderGeometry(0.035, 0.035, 0.5, 6).rotateZ(Math.PI / 2).translate(0, 1.14, 0), wood)
  const r = rig(), m = model('macaw')
  for (const name of PARTS) r.part[name].add(new T.Mesh(m.part[name].geo, m.material))
  r.root.position.y = 1.17
  r.root.scale.setScalar(1.6)
  root.add(post, bar, r.root)
  root.traverse((o) => (o.castShadow = true))
  root.userData.bird = { rig: r, version: version.n }
  return root
}

/** Sits, looks about, preens, stretches and hops by the clock; faces a near hero and lifts its wings at one too near.
 * bearing: the way to the hero as this root's own local yaw, d: how far */
export function posePerched(obj: T.Object3D, t: number, seed: number, d: number, bearing: number) {
  const data = obj.userData.bird as { rig: Rig; version: number }, r = data.rig, m = model('macaw')
  if (data.version !== version.n) {
    for (const name of PARTS) Object.assign(r.part[name].children.find((c) => (c as T.Mesh).isMesh)!, { geometry: m.part[name].geo, material: m.material })
    data.version = version.n
  }
  const c = (t + seed) % 12, during = (a: number, b: number) => clamp((c - a) * 4) * clamp((b - c) * 4)
  const preen = during(3, 5.6), stretch = during(7, 8.6), hop = c > 10 && c < 10.45 ? Math.sin(((c - 10) / 0.45) * Math.PI) : 0
  const near = clamp((10 - d) / 3), shy = clamp((4 - d) / 1.5)
  const open = Math.max(stretch, shy, hop * 0.6)
  const look = Math.sin(Math.floor((t + seed) / 1.7) * 2.4) * 1.1
  const turn = wrap(bearing) * near
  r.root.rotation.y = turn * 0.6 + (hop > 0 || c >= 10.45 ? 0.45 * clamp((c - 10) / 0.45) * clamp((11.8 - c) / 0.8) : 0)
  r.root.position.y = 1.17 + 0.16 * hop + 0.06 * shy * Math.abs(Math.sin(t * 9))
  pose(r, m, {
    kind: 'macaw', pitch: 0, roll: 0, tuck: 0, walk: 0, moving: 0, crouch: hop * 0.4,
    fold: 1 - Math.max(open * 0.9, preen * 0.3),
    amp: Math.max(stretch * 0.55, shy * 0.8, hop * 0.5),
    flap: t * (shy > 0.1 ? 17 : 9),
    headYaw: (look * (1 - near) + turn * 0.4) * (1 - preen) + 2.3 * preen,
    headPitch: preen * (-0.55 + 0.22 * Math.sin(t * 15)) + 0.08 * Math.sin(t * 2.3) * (1 - preen),
    bodyPitch: 0.14 * stretch,
  })
}

export function createFlock(scene: T.Object3D, compact: boolean) {
  // the crown of each palm, read off the grove's own instances (the barrier only knows the foot of the trunk)
  let walls: Barrier[] | null = null, crowns = new Map<number, XYZ>()
  const surveyed = new WeakMap<Barrier[], Map<number, XYZ>>() // a shared world swaps arrays every slot
  const key = (x: number, z: number) => Math.round(x * 4) * 100000 + Math.round(z * 4)
  const crown: Crown = (w) => crowns.get(key(w.x, w.z))
  function survey(next: Barrier[]) {
    walls = next
    const known = surveyed.get(next)
    if (known) { crowns = known; return }
    surveyed.set(next, (crowns = new Map()))
    const palms = new Map(next.filter((w) => w.k === 'palm').map((w) => [key(w.x, w.z), size(w)]))
    if (!palms.size) return
    const m = new T.Matrix4(), v = new T.Vector3()
    scene.traverse((o) => {
      const mesh = o as T.InstancedMesh
      if (!mesh.isInstancedMesh) return
      mesh.updateWorldMatrix(true, false)
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, m)
        m.premultiply(mesh.matrixWorld)
        v.setFromMatrixPosition(m)
        const at = key(v.x, v.z), s = palms.get(at)
        if (s === undefined || Math.abs(m.getMaxScaleOnAxis() - s) > 0.02) continue
        v.set(1.25, 7.72, 0).applyMatrix4(m)
        crowns.set(at, { x: v.x, y: v.y, z: v.z })
      }
    })
  }

  const sim = createBirds(compact, crown)
  const rigs: Record<Kind, Rig> = { macaw: rig(), piper: rig() }
  const count = { piper: compact ? 4 : 6, macaw: compact ? 3 : 8 }
  const batches = {} as Record<Kind, { mesh: T.BatchedMesh; slots: number[][] }>
  let built = -1
  // every part of every bird of a kind in one batched mesh: two draws for all the birds
  function build() {
    for (const kind of ['piper', 'macaw'] as const) {
      if (batches[kind]) {
        scene.remove(batches[kind].mesh)
        batches[kind].mesh.dispose()
      }
      const m = model(kind)
      const vertices = PARTS.reduce((k, p) => k + m.part[p].geo.getAttribute('position').count, 0)
      const mesh = new T.BatchedMesh(count[kind] * PARTS.length, vertices, 0, m.material)
      const ids = PARTS.map((p) => mesh.addGeometry(m.part[p].geo))
      const slots = Array.from({ length: count[kind] }, () => ids.map((id) => mesh.addInstance(id)))
      mesh.castShadow = true
      mesh.frustumCulled = false // the instances move; each is still culled on its own
      mesh.sortObjects = false
      scene.add(mesh)
      batches[kind] = { mesh, slots }
    }
    built = version.n
  }

  return {
    sim,
    crown,
    pulse(e: Pulse) {
      if (e.kind === 'burst' && e.radius >= 2) sim.noise(e.p, 14 + e.radius * 3)
      else if (e.kind === 'gun' || e.kind === 'strike') sim.noise(e.p, 35)
    },
    update(s: Simulation) {
      if (s.barriers !== walls) survey(s.barriers)
      sim.update(s)
      if (built !== version.n) build()
      const used = { piper: 0, macaw: 0 }
      for (const f of sim.flocks)
        for (const b of f.birds) {
          const { mesh, slots } = batches[f.kind], slot = slots[used[f.kind]++]
          const show = f.placed && dist(b, s.j) < (f.kind === 'piper' ? 70 : 160)
          const r = rigs[f.kind]
          if (show) {
            pose(r, model(f.kind), b)
            r.root.position.set(b.x, b.y + b.lift, b.z)
            r.root.rotation.set(b.pitch, -b.yaw, b.roll)
            r.root.scale.setScalar(SCALE[f.kind])
            r.root.updateMatrixWorld(true)
          }
          PARTS.forEach((p, i) => {
            mesh.setVisibleAt(slot[i], show)
            if (show) mesh.setMatrixAt(slot[i], r.part[p].matrixWorld)
          })
        }
      for (const kind of ['piper', 'macaw'] as const) {
        batches[kind].mesh.visible = !s.below && !s.diving && used[kind] > 0
        for (let i = used[kind]; i < count[kind]; i++) for (const id of batches[kind].slots[i]) batches[kind].mesh.setVisibleAt(id, false)
      }
    },
  }
}
