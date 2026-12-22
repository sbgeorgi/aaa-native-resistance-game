// What the HUD and the Atlas draw from the sim, as plain data (checked in tools/ui-depth-check.cjs)
import { items } from '@/game/catalog'
import type { Pin, PinKind } from '@/game/living'
import type { SlotView } from '@/game/satchel'
import type { Simulation } from '@/game/simulation'
import { wildSites } from '@/game/wilds'
import { angle, delta, dist, type Point } from '@/game/world'

export const GROUPS = { wild: 'Places', chest: 'Chests', event: 'Events', spring: 'Springs', sea: 'Under sea', loot: 'Loot', quest: 'Side quests' } as const
export type PinGroup = keyof typeof GROUPS
const GROUP: Record<PinKind, PinGroup> = {
  camp: 'wild', stronghold: 'wild', cache: 'wild', grove: 'wild', hunt: 'wild', patrol: 'wild', hamlet: 'wild',
  chest: 'chest', hoard: 'chest', spring: 'spring', event: 'event', hunter: 'event', lair: 'event', loot: 'loot',
  reef: 'sea', wreck: 'sea', ruin: 'sea', seacave: 'sea', pearl: 'sea', quest: 'quest',
}
export const pinGroup = (kind: PinKind) => GROUP[kind]
/** Shape and colour by group, hoards and hunters told apart by their own shape */
export const pinClass = (p: Pin) => `mark g-${GROUP[p.kind]} k-${p.kind} ${p.state}`

/** The four keys. Until the satchel draws its own view, the bar is j.bar counted against the pack */
export function barView(sim: Simulation): SlotView[] {
  const view = sim.satchel.view
  if (view.length) return view
  return [0, 1, 2, 3].map((k) => {
    const id = sim.j.bar[k] ?? '', n = id ? (sim.j.inventory[id] ?? 0) : 0
    return { id, name: items[id]?.name ?? '', n, left: 0, of: 0, usable: n > 0 }
  })
}

export const feedLines = (sim: Simulation) => sim.life.feed.filter((l) => sim.time - l.t < 6).slice(-4)

/** Markers within the compass arc, the nearest six. `at` is percent from the middle, the needle's own scale */
export function compassPins(pins: Pin[], from: Point & { yaw: number }) {
  return pins
    .filter((p) => p.state !== 'spent')
    .map((pin) => ({ pin, at: delta(from.yaw, angle(from, pin)) * 38, d: dist(from, pin) }))
    .filter((v) => Math.abs(v.at) <= 46)
    .sort((a, b) => a.d - b.d)
    .slice(0, 6)
}

/** An island's places for the Atlas: the board's pins plus the wild sites they do not carry */
export function places(sim: Simulation, site: number): Pin[] {
  const pins = sim.life.pins(Infinity, site), held = new Set(pins.map((p) => p.id))
  for (const w of wildSites(site)) {
    if (held.has(w.id)) continue
    const state = sim.wilds.state(w.id)
    pins.push({ id: w.id, x: w.x, z: w.z, site, kind: w.kind, label: w.name, state: state === 'active' ? 'live' : state })
  }
  return pins
}
