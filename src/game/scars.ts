// World damage: what a swing leaves behind in the scenery. Only small integers are saved (per island,
// keyed by a 2 m cell and the kind), the rubble is regenerated from them. Hits here change visuals only.
import { angle, delta, dist, islands, rand, step, type Point } from './world'
import type { Journey } from './journey'
import type { Barrier, Simulation } from './simulation'
import type { Zone } from './zones'
import { changes, ray, type Part } from './solids'
import { sound } from './sound'

export const KIND = { palm: 0, plant: 1, boulder: 2, hut: 3, prop: 4, column: 5, stall: 6 } as const
export type Kind = keyof typeof KIND
export const KINDS = Object.keys(KIND) as Kind[]
export const STATE = { intact: 0, hit: 1, broken: 2, charred: 3 } as const
const W = 2048, HALF = 1024 // 2 m island-local grid, 11 bits each, +-2 km around the island centre
export const MAX_PER_ISLAND = 300
export const MAX_TOTAL = 1200
export const MAX_EDITS = 24 // instances one swing may change

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n))
export function cell(island: number, x: number, z: number) {
  const a = islands[island]
  return clamp(Math.floor((x - a.x) / 2) + HALF, 0, W - 1) * W + clamp(Math.floor((z - a.z) / 2) + HALF, 0, W - 1)
}
export const pack = (gx: number, gz: number, kind: number, state: number) => (gx * W + gz) * 32 + kind * 4 + state
export function unpack(v: number) {
  const c = Math.floor(v / 32), low = v - c * 32
  return { gx: Math.floor(c / W), gz: c % W, kind: low >> 2, state: low & 3 }
}
// A barrier's id is its cell and kind: the same tree gets the same id however the scatter around it changes
export const barrierId = (island: number, x: number, z: number, k: Kind) => cell(island, x, z) * 8 + KIND[k]
export const idOf = (v: number) => Math.floor(v / 4)
export function centre(island: number, id: number): Point {
  const c = Math.floor(id / 8), a = islands[island]
  return { x: a.x + (Math.floor(c / W) - HALF) * 2 + 1, z: a.z + ((c % W) - HALF) * 2 + 1 }
}
export const states = (list: number[] = []) => new Map(list.map((v) => [idOf(v), v & 3]))

// Understory: one 16-bit mask per 4 m cell (4x4 sub-cells of 1 m); a swing sets a swath of bits
export function subKey(island: number, x: number, z: number) {
  const a = islands[island], lx = clamp(Math.floor(x - a.x) + 2048, 0, 4095), lz = clamp(Math.floor(z - a.z) + 2048, 0, 4095)
  return ((lx >> 2) * 1024 + (lz >> 2)) * 16 + (lz & 3) * 4 + (lx & 3)
}
export const maskKey = (island: number) => `${island}m`
export function cutKeys(list: number[] = []) {
  const keys = new Set<number>()
  for (const v of list) { const c = Math.floor(v / 65536), m = v - c * 65536; for (let b = 0; b < 16; b++) if (m & (1 << b)) keys.add(c * 16 + b) }
  return keys
}

const total = (all: Record<string, number[]>) => Object.values(all).reduce((n, l) => n + l.length, 0)
// Oldest first out, but never the ones near a quest target (keep says where those are)
function trim(all: Record<string, number[]>, island: number, keep?: (p: Point) => boolean) {
  const mk = maskKey(island), n = (key: string) => all[key]?.length ?? 0
  const evict = (key: string) => {
    const at = keep ? all[key].findIndex((v) => !keep(key === mk ? maskCentre(island, v) : centre(island, idOf(v)))) : 0
    all[key].splice(at < 0 ? 0 : at, 1)
  }
  while (n(String(island)) + n(mk) > MAX_PER_ISLAND) evict(n(mk) > n(String(island)) ? mk : String(island))
  while (total(all) > MAX_TOTAL) all[Object.keys(all).reduce((a, b) => (all[b].length > all[a].length ? b : a))].shift()
}
function maskCentre(island: number, v: number): Point {
  const c = Math.floor(v / 65536), a = islands[island]
  return { x: a.x + (Math.floor(c / 1024) * 4 - 2048) + 2, z: a.z + ((c % 1024) * 4 - 2048) + 2 }
}
export function scarId(j: Journey, island: number, id: number, state: number, keep?: (p: Point) => boolean) {
  const all = (j.scars ??= {}), list = (all[island] ??= [])
  const at = list.findIndex((v) => idOf(v) === id)
  if (at >= 0) list.splice(at, 1)
  if (state > 0) list.push(id * 4 + state)
  trim(all, island, keep)
}
export const scar = (j: Journey, island: number, p: Point, kind: Kind, state: number, keep?: (p: Point) => boolean) =>
  scarId(j, island, barrierId(island, p.x, p.z, kind), state, keep)
export function cutBits(j: Journey, island: number, keys: number[], keep?: (p: Point) => boolean) {
  const all = (j.scars ??= {}), list = (all[maskKey(island)] ??= [])
  for (const key of keys) {
    const c = Math.floor(key / 16), bit = 1 << (key % 16), at = list.findIndex((v) => Math.floor(v / 65536) === c)
    if (at < 0) list.push(c * 65536 + bit)
    else { const v = list.splice(at, 1)[0]; list.push(v - c * 65536 & bit ? v : v + bit) } // + not |: the entry is wider than 32 bits
  }
  trim(all, island, keep)
}

// What each surface answers with: a rock rings and only chips, a pot breaks, wood splits
export const SURFACE: Record<Kind, { color: number; sound: 'chop' | 'clink' | 'crash' | 'step'; chips: number }> = {
  palm: { color: 0x9a7b4f, sound: 'chop', chips: 3 },
  plant: { color: 0x7fa84a, sound: 'step', chips: 2 },
  boulder: { color: 0xb9b2a4, sound: 'clink', chips: 2 },
  hut: { color: 0xa88f66, sound: 'chop', chips: 2 },
  prop: { color: 0xb5643a, sound: 'crash', chips: 5 },
  column: { color: 0xcfc6b2, sound: 'clink', chips: 2 },
  stall: { color: 0x9a7b4f, sound: 'chop', chips: 3 },
}

export type ScarEvent = { island: number; id: number; k: Kind | 'cut'; state: number; x: number; z: number; y: number; size: number; cut?: number[]; yaw?: number } // yaw: the way the blow went, a felled tree goes with it
export type Shard = { dx: number; dy: number; dz: number; sx: number; sy: number; sz: number; yaw: number; color: number }
// The loose pieces a scar leaves, from its id alone so a reload draws the same heap
export function rubble(e: Pick<ScarEvent, 'id' | 'k' | 'state' | 'size'>) {
  const rng = rand(e.id * 4 + e.state + 7), out: Shard[] = [], r = Math.max(0.2, e.size)
  const spread = e.k === 'palm' ? 1.4 : e.k === 'stall' ? 1.3 : e.k === 'hut' ? r : 0.8
  const add = (n: number, sx: number, sy: number, sz: number, colors: number[]) => {
    for (let i = 0; i < n; i++) {
      const a = rng() * Math.PI * 2, d = 0.15 + rng() * spread
      out.push({ dx: Math.cos(a) * d, dy: sy * 0.5, dz: Math.sin(a) * d, sx: sx * (0.6 + rng() * 0.8), sy, sz: sz * (0.6 + rng() * 0.8), yaw: rng() * 6.28, color: colors[Math.floor(rng() * colors.length)] })
    }
  }
  if (e.k === 'palm') e.state === 1 ? add(7, 0.5, 0.03, 0.14, [0x5f8c3a, 0x7aa24a]) : add(5, 0.34, 0.07, 0.08, [0x8a6a42, 0xb99565])
  else if (e.k === 'prop') add(8, 0.22 * r + 0.1, 0.05, 0.16 * r + 0.08, [0xc2663a, 0xd98a5a, 0xa3522f, 0xe3c9a0])
  else if (e.k === 'stall') add(6, 0.42, 0.05, 0.07, [0x8a6a42, 0xb99565])
  else if (e.k === 'hut') add(e.state >= 2 ? 9 : 4, 0.55, 0.06, 0.1, [0x231e1a, 0x34291f, 0x4a3b2a]) // charred beams and thatch ends
  return { shards: out, soot: e.k === 'hut' ? r * (e.state >= 2 ? 1.2 : 0.85) : e.k === 'prop' || (e.k === 'palm' && e.state === 2) ? 0.5 + r * 0.3 : 0 }
}

// First solid on the straight line from a, `y` high, to b, `to` high (chest height over b's own feet where b tells them, else level:
// the bare ground under a foe on a rock is inside the rock): exact parts where a thing has them, else its circle, and an end inside a circle is not cover
export function blocker(bs: Barrier[], a: Point, b: Point, y: number, to?: number) {
  const on = (b as { on?: number }).on
  to ??= on === undefined ? y : on + 0.9
  const dx = b.x - a.x, dz = b.z - a.z, len = dx * dx + dz * dz, low = Math.min(y, to)
  let best: Barrier | undefined, bt = 2
  for (const w of bs) {
    if (w.h <= low) continue
    if (w.parts) {
      const t = ray(w.parts, a.x, y, a.z, b.x, to, b.z)
      if (t < bt && t < 1) { bt = t; best = w }
      continue
    }
    const t = len ? clamp(((w.x - a.x) * dx + (w.z - a.z) * dz) / len, 0, 1) : 0
    if (w.h <= y + (to - y) * t || Math.hypot(a.x + dx * t - w.x, a.z + dz * t - w.z) >= w.r || dist(a, w) < w.r || dist(b, w) < w.r) continue
    if (t < bt) { bt = t; best = w }
  }
  return best
}

const mid = { x: 0, z: 0 }
/** A shot or a throw from a to b that bows `lift` metres upward: the share of the way flown to the first part in it, 1 when it gets there */
export function flight(s: Simulation, ax: number, ay: number, az: number, bx: number, by: number, bz: number, lift = 0) {
  const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 2)) // short pieces: near() looks only round one spot
  let x = ax, y = ay, z = az
  for (let k = 1; k <= n; k++) {
    const f = k / n, nx = ax + (bx - ax) * f, ny = ay + (by - ay) * f + Math.sin(Math.PI * f) * lift, nz = az + (bz - az) * f
    mid.x = (x + nx) / 2
    mid.z = (z + nz) / 2
    const t = ray(s.near(mid), x, y, z, nx, ny, nz, 0.03)
    if (t < 1) return (k - 1 + t) / n
    x = nx; y = ny; z = nz
  }
  return 1
}

// How far a swing gets before it meets the exact shape, looking every few degrees across its arc; `at` is where. Infinity: it misses
function met(parts: Part[], from: Point, y: number, facing: number, cone: number, far: number) {
  let d = Infinity, at = from
  const n = Math.ceil(cone / 0.15)
  for (let i = -n; i <= n; i++) {
    const yaw = facing + (n ? (cone * i) / n : 0), end = step(from, yaw, far), t = ray(parts, from.x, y, from.z, end.x, y, end.z, 0.2)
    if (t < 1 && t * far < d) { d = t * far; at = step(from, yaw, d) }
  }
  return { d, at }
}

export class World {
  events: ScarEvent[] = []
  plants = new Set<number>() // understory sub-cells that still hold a plant (the landscape fills it)
  private hits = new Map<number, number>()
  constructor(private s: Simulation) {}
  // Scripted fire, never a swing: a hut scorches (1) or falls in (2). Same save path as any scar, so a reload shows it.
  private hut(island: number, id: number, at: Point, state: number, w?: Barrier) {
    const s = this.s, size = w?.r ?? 3
    if (w) w.s = state
    scarId(s.j, island, id, state, this.keep)
    this.events.push({ island, id, k: 'hut', state, x: at.x, z: at.z, y: s.floor(at), size })
    s.persist()
  }
  // The village is to burn (mission 3-4): every bohio on the island scorches and about a third fall in, by id so a replay burns the same ones
  burn(island: number) {
    if (this.s.islandId !== island) return
    for (const w of this.s.barriers) if (w.k === 'hut' && w.b && !w.s) this.hut(island, w.id!, w, rand(w.id! + 3)() < 0.34 ? 2 : 1, w)
  }
  // An enemy-held watch that falls to a challenge: its hut is in ruins (the hut stands 4 m east, 2 m north of the watch)
  fall(island: number, watch: Point) {
    const at = { x: watch.x + 4, z: watch.z - 2 }
    this.hut(island, barrierId(island, at.x, at.z, 'hut'), at, 2)
  }
  private keep = (p: Point) => !!this.s.goal && dist(this.s.goal, p) < 40
  // One swing or shot. Never touches stamina, zone history, the whiff window, xp or poise.
  hitTest(origin: Point, facing: number, reach: number, zone: Zone, _power: number, tool: number) {
    const s = this.s, j = s.j, island = s.islandId
    if (s.below || s.sailing || s.swimming || !s.barriers.length && !this.plants.size) return 0
    const strike = s.y + 0.9, cone = zone === 'thrust' ? 0.5 : 1.05
    const feel = (w: Point, k: Kind, ring = true, at = step(w, angle(w, origin), (w as Barrier).r ?? 0)) => {
      const c = SURFACE[k]
      const stone = c.sound === 'clink'
      for (let n = stone ? 3 : 1; n--;) s.pulse('step', 0.9, at, c.color) // a rock throws up a heavier puff of dust
      if (ring) s.pulse('spark', 0.5 + c.chips * 0.1, at, c.color, undefined, undefined, undefined, stone ? 0 : undefined)
      sound.play(c.sound)
    }
    let edits = 0
    if (reach > 5) { // an arrow or bolt that ends in the scenery: chip, ring, no damage
      const end = step(origin, facing, reach)
      let wall = blocker(s.barriers, origin, end, strike) // level, as the drawn arrow flies
      const t = wall?.parts?.length ? ray(wall.parts, origin.x, strike, origin.z, end.x, strike, end.z) : 1 // no girth: a wider ray grazes the temple's steps
      const at = t < 1 ? step(origin, facing, t * reach) : undefined
      // stone drawn by one solid for many circles (the temple, the Lintel) has no kind: the circle where the shot strikes it, or ends, answers
      if (!wall?.k) wall = s.barriers.find((w) => !!w.k && !!w.parts && !w.parts.length && dist(at ?? end, w) < w.r + 0.3)
      if (wall?.k) {
        feel(wall, wall.k, true, at)
        edits++
      }
    } else {
      const near: { w: Barrier; d: number; at?: Point }[] = []
      for (const w of s.barriers) {
        // a blade reaches down to a pot (0.8 m) though a pot is no cover: anything above the shins can be struck
        if (!w.k || w.h <= s.y + 0.3 || (w.k === 'palm' && w.s === 2) || dist(origin, w) >= reach + w.r + 0.25) continue
        if (w.parts?.length) { // the drawn shape, not the circle round it: a corner is there, the air beside a wall is not
          const hit = met(w.parts, origin, s.y + 0.5, facing, cone, reach + 0.25)
          if (hit.d < Infinity) near.push({ w, d: hit.d, at: hit.at })
        } else if (Math.abs(delta(facing, angle(origin, w))) < cone + Math.atan2(w.r, Math.max(0.5, dist(origin, w)))) near.push({ w, d: dist(origin, w) - w.r })
      }
      near.sort((u, v) => u.d - v.d)
      for (const { w, at } of near.slice(0, 3)) {
        const k = w.k!, was = w.s ?? 0
        let next = was
        if (k === 'palm') next = was === 0 ? 1 : 2
        else if (k === 'prop') next = 2
        else if (k === 'stall') { const n = (this.hits.get(w.id!) ?? 0) + 1; this.hits.set(w.id!, n); if (n >= 2 && was === 0) next = 1 }
        const e: ScarEvent = { island, id: w.id!, k, state: next, x: w.x, z: w.z, y: s.floor(w), size: w.r, yaw: facing }
        if (next > was) {
          w.s = next
          changes.n++
          if (k === 'palm' && next === 2) { w.r = 0.25; w.h = s.floor(w) + 0.6; w.parts = undefined } // a stump is a low circle
          if (k === 'prop') s.barriers.splice(s.barriers.indexOf(w), 1)
          scarId(j, island, w.id!, next, this.keep)
          this.events.push(e)
          s.persist()
        }
        feel(w, k, next === was, at)
        edits++
        if (k !== 'prop') break // a solid thing stops the swing
      }
      if (this.plants.size && edits < MAX_EDITS) edits += this.cut(origin, facing, reach, cone, MAX_EDITS - edits)
    }
    if (edits) { s.combat.impact = Math.max(s.combat.impact, 0.03); s.shake = Math.max(s.shake, 0.021) }
    return edits
  }
  // The understory in the swing's cone goes down, a swath at a time
  private cut(origin: Point, facing: number, reach: number, cone: number, room: number) {
    const s = this.s, keys: number[] = []
    for (let x = Math.floor(origin.x - reach); x <= origin.x + reach && keys.length < room; x++)
      for (let z = Math.floor(origin.z - reach); z <= origin.z + reach && keys.length < room; z++) {
        const c = { x: x + 0.5, z: z + 0.5 }, key = subKey(s.islandId, c.x, c.z)
        if (this.plants.has(key) && dist(origin, c) < reach && Math.abs(delta(facing, angle(origin, c))) < cone) keys.push(key)
      }
    if (!keys.length) return 0
    for (const key of keys) this.plants.delete(key)
    cutBits(s.j, s.islandId, keys, this.keep)
    this.events.push({ island: s.islandId, id: 0, k: 'cut', state: 2, x: origin.x, z: origin.z, y: s.y, size: 1, cut: keys })
    s.pulse('step', 0.8, step(origin, facing, Math.min(reach, 1.6)), 0x7fa84a)
    s.persist()
    return keys.length
  }
}
