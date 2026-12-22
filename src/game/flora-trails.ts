// 0.26 Paths between an island's places and the landmarks along the way, so the walk always has something to head for. terrain.ts paints the
// paths, village.ts keeps them clear and builds the landmarks. Seeded by island and cell. No three.js here
import { bare, dist, place, rand, road, tau, temple, type Point, type Site } from './world'
import { reach, wildSites } from './wilds'
import { packSpots } from './packs'
import { markers } from './places'

// ---- Paths ----
const WIDE = 6 // metres round a path that know how far they are from it
type Trail = { near: Uint8Array; w: number; h: number; x: number; z: number; points: Point[] }
const trails = new Map<number, Trail>()

export function trail(a: Site): Trail {
  let t = trails.get(a.id)
  if (t) return t
  const x = Math.ceil(a.rx), z = Math.ceil(a.rz), w = x * 2 + 1, h = z * 2 + 1
  t = { near: new Uint8Array(a.id < 8 ? w * h : 0).fill(255), w, h, x, z, points: [] }
  trails.set(a.id, t)
  if (a.id >= 8) return t
  const todo: Point[] = [temple(a.id), ...wildSites(a.id).filter((q) => q.kind !== 'hunt' && q.kind !== 'patrol')]
  const done: Point[] = [place(a.id, 0, 62)], rng = rand(8800 + a.id * 61)
  // nearest place to what is already joined, again and again: every place gets one path in
  while (todo.length) {
    let from = done[0], to = 0, best = Infinity
    for (const p of done) todo.forEach((q, k) => { const d = dist(p, q); if (d < best) { best = d; from = p; to = k } })
    const q = todo.splice(to, 1)[0], n = Math.ceil(best / 1.5), bend = (rng() - 0.5) * Math.min(36, best * 0.28)
    done.push(q)
    for (let k = 0; k <= n; k++) {
      const s = k / n, off = Math.sin(s * Math.PI) * bend + Math.sin(s * best * 0.11) * 2 * Math.sin(s * Math.PI)
      const p = { x: from.x + (q.x - from.x) * s - ((q.z - from.z) / (best || 1)) * off, z: from.z + (q.z - from.z) * s + ((q.x - from.x) / (best || 1)) * off }
      if (bare(p, a) < 0.8 || Math.abs(p.x - a.x) > x || Math.abs(p.z - a.z) > z) continue // no path over water
      t.points.push(p)
      const lx = p.x - a.x, lz = p.z - a.z
      for (let i = Math.max(-x, Math.floor(lx - WIDE)); i <= Math.min(x, lx + WIDE); i++)
        for (let j = Math.max(-z, Math.floor(lz - WIDE)); j <= Math.min(z, lz + WIDE); j++) {
          const at = (j + z) * w + i + x, d = Math.round(Math.hypot(i - lx, j - lz) * 32)
          if (d < t.near[at]) t.near[at] = d
        }
    }
  }
  return t
}
/** Metres to the nearest path, 100 when none is within WIDE */
export function trailAt(a: Site, px: number, pz: number) {
  const t = trail(a), i = Math.round(px - a.x) + t.x, j = Math.round(pz - a.z) + t.z
  if (!t.near.length || i < 0 || j < 0 || i >= t.w || j >= t.h) return 100
  const d = t.near[j * t.w + i]
  return d < WIDE * 32 ? d / 32 : 100
}

// ---- Landmarks ----
export const MARK_CELL = 52 // one landmark a cell: something new about every 60 m of walking
export type Landmark = Point & {
  kind: 'stones' | 'tree' | 'flowers' | 'ridge'
  r: number // ground it keeps clear
  trunk: number // size of the dead tree, 0 for none
  rocks: (Point & { size: number; lift: number })[] // lift: metres of the rock's centre line above its own ground
  flowers: (Point & { size: number; yaw: number })[]
}
const marks = new Map<number, { list: Landmark[]; at: Map<number, Landmark> }>()
const key = (x: number, z: number) => x * 4096 + z

function laid(a: Site) {
  let held = marks.get(a.id)
  if (held) return held
  held = { list: [], at: new Map() }
  marks.set(a.id, held)
  if (a.id >= 26) return held
  const main = a.id < 8, wild = wildSites(a.id), packs = main ? packSpots(a.id) : [], t = main ? temple(a.id) : null
  const spots = markers.filter((o) => o.site === a.id)
  const flat = (p: Point, h: number) => [0, 1, 2, 3].every((k) => Math.abs(bare({ x: p.x + Math.sin((k * tau) / 4) * 4, z: p.z + Math.cos((k * tau) / 4) * 4 }, a) - h) < 2.6)
  for (let cx = Math.floor(-a.rx / MARK_CELL); cx * MARK_CELL < a.rx; cx++)
    for (let cz = Math.floor(-a.rz / MARK_CELL); cz * MARK_CELL < a.rz; cz++) {
      const rng = rand(Math.imul((cx * 73856093) ^ (cz * 19349663) ^ ((a.id + 1) * 83492791), 2654435761) >>> 0)
      rng()
      for (let tries = 0; tries < 10; tries++) {
        const x = (cx + 0.12 + rng() * 0.76) * MARK_CELL, z = (cz + 0.12 + rng() * 0.76) * MARK_CELL, p = { x: a.x + x, z: a.z + z }
        if (Math.abs(x) >= a.rx || Math.abs(z) >= a.rz) continue
        const h = bare(p, a)
        if (h < 1.5 || h > a.peak * 0.86 || !flat(p, h)) continue
        if (main && ((z + a.rz < 72 && Math.abs(x) < 46) || road(a, x, z) < 9 || dist(p, t!) < 18 || trailAt(a, p.x, p.z) < 6)) continue
        if (wild.some((q) => dist(p, q) < reach(q.kind, q.r) + 10) || packs.some((q) => dist(p, q) < 10) || spots.some((q) => dist(p, q) < 9)) continue
        const pick = rng(), yaw = rng() * tau
        const m: Landmark = { ...p, kind: pick < 0.34 ? 'stones' : pick < 0.58 ? 'tree' : pick < 0.84 ? 'flowers' : 'ridge', r: 7, trunk: 0, rocks: [], flowers: [] }
        const around = (d: number, turn: number) => ({ x: p.x + Math.sin(turn) * d, z: p.z + Math.cos(turn) * d })
        const stone = (d: number, turn: number, size: number, lift = -size * 0.28) => m.rocks.push({ ...around(d, turn), size, lift })
        if (m.kind === 'stones') {
          // a cairn of three, taller than the hero, with scree at its foot
          const s = 3.2 + rng() * 1.3
          stone(0, 0, s, -s * 0.2)
          stone(0.3, yaw, s * 0.66, s * 0.78)
          stone(0.5, yaw + 2, s * 0.4, s * 1.34)
          for (let k = 0; k < 3; k++) stone(s + 0.6 + rng(), yaw + k * 2.2, 0.5 + rng() * 0.5)
        } else if (m.kind === 'tree') {
          m.r = 5
          m.trunk = 1.25 + rng() * 0.55
          for (let k = 0; k < 3; k++) stone(0.9 + rng() * 1.6, yaw + k * 2.1, 0.35 + rng() * 0.55)
        } else if (m.kind === 'flowers') {
          for (let k = 0; k < 9; k++) {
            const q = around(0.6 + Math.sqrt(rng()) * 4.4, rng() * tau)
            if (bare(q, a) > 1) m.flowers.push({ ...q, size: 0.9 + rng() * 0.8, yaw: rng() * tau })
          }
          for (let k = 0; k < 4; k++) stone(5.4, yaw + k * 1.57, 0.55 + rng() * 0.3)
        } else {
          m.r = 9
          for (let k = -3; k <= 3; k++) {
            const q = around(k * 2.7, yaw)
            if (bare(q, a) > 1.2) m.rocks.push({ x: q.x + rng() - 0.5, z: q.z + rng() - 0.5, size: 2.9 - Math.abs(k) * 0.45 + rng() * 0.4, lift: -0.4 })
          }
        }
        held.list.push(m)
        held.at.set(key(cx, cz), m)
        break
      }
    }
  return held
}
/** The landmarks of one island (none on a skerry) */
export const landmarks = (a: Site): readonly Landmark[] => laid(a).list
/** Is this point inside the ground a landmark keeps clear (part of its radius) */
export function atLandmark(a: Site, p: Point, part = 1) {
  const { at } = laid(a), cx = Math.floor((p.x - a.x) / MARK_CELL), cz = Math.floor((p.z - a.z) / MARK_CELL)
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const m = at.get(key(cx + i, cz + j))
    if (m && dist(m, p) < m.r * part) return true
  }
  return false
}
