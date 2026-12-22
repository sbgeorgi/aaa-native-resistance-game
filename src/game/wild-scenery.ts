// The scenery of the free-roam sites (0.20): which prop stands where. Pure layout: village.ts sets the models and the collision circles.
// The props are the frontier kit (public/models/frontier-kit.glb) and the village's own hut, fire and pots.
import { step, tau, type Point } from './world'
import type { WildKind, WildSite } from './wilds'

// name, metres from the centre, bearing (turns), facing (turns; 0 looks at the centre), size, collision radius (0: walk through),
// and for a long prop the half-distance between its two circles along its width (x) or its depth (z).
// A fight sets its foes on a 3.6 m ring round the centre, so nothing solid but the fire stands within 5 m of it.
type Spec = readonly [name: string, d: number, at: number, face: number, size: number, r: number, along?: 'x' | 'z', half?: number]

// The stronghold's wall: 16 stretches on an 11 m ring, the gate in the first and two breaches, so a fight can spill out
const WALL: Spec[] = Array.from({ length: 16 }, (_, k): Spec | null =>
  k === 0 ? ['Gate', 11, 0, 0, 1, 0.4, 'x', 2.1] : k === 5 || k === 11 ? null : ['Palisade', 11, k / 16, 0, 1, 1.05, 'x', 1.1],
).filter((s): s is Spec => !!s)

export const LAYOUT: Record<WildKind, readonly Spec[]> = {
  patrol: [],
  // The storm rift's ring and two fires. rift-view.ts draws them; village.ts only lays their collision circles
  rift: [
    ...Array.from({ length: 9 }, (_, k): Spec => ['RiftStone', 9, (k + 0.5) / 9, 0, k % 2 ? 1.12 : 0.9, 0.8]),
    ['Brazier', 6.4, 0, 0, 1, 0.55],
    ['Brazier', 6.4, 0.5, 0, 1, 0.55],
  ],
  hunt: [['Den', 8, 0, 0, 1, 2.4]],
  grove: [
    ['Cairn', 0, 0, 0, 1, 1.1],
    ['Conuco', 4.1, 0.3, 0, 0.62, 0],
  ],
  cache: [
    ['Strongbox', 0, 0, 0.5, 1.25, 0.7],
    ['Supplies', 2.7, 0.3, 0.1, 1, 1],
    ['Stakes', 5.6, 0.62, 0.5, 1, 0.9, 'x', 1],
  ],
  camp: [
    ['fire', 0, 0, 0, 1, 0.7],
    ['Tent', 7.2, 0.05, 0, 1, 1.3, 'z', 1.5],
    ['Tent', 7.2, 0.38, 0, 1, 1.3, 'z', 1.5],
    ['Tent', 7.4, 0.71, 0, 1, 1.3, 'z', 1.5],
    ['Supplies', 5.6, 0.22, 0.1, 1, 1],
    ['ArmsRack', 5.4, 0.55, 0, 1, 0.8],
    ['Cage', 8.6, 0.21, 0.1, 1, 1.2],
    ['Banner', 5.6, 0.88, 0.25, 1, 0.3],
    ['Stakes', 10.2, 0.88, 0.5, 1, 0.9, 'x', 1],
    ['Stakes', 10.2, 0.55, 0.5, 1, 0.9, 'x', 1],
  ],
  stronghold: [
    ...WALL,
    ['Watchtower', 7.2, 0.5, 0, 1, 2.1],
    ['Tent', 7.4, 0.27, 0.25, 1, 1.3, 'z', 1.5],
    ['Tent', 7.4, 0.73, 0.25, 1, 1.3, 'z', 1.5],
    ['Falconet', 8.4, 0.045, 0.5, 1, 0.8],
    ['ArmsRack', 7.6, 0.14, 0, 1, 0.8],
    ['Supplies', 7.6, 0.86, 0.1, 1, 1],
    ['Banner', 9.2, 0.955, 0.25, 1, 0.3],
    ['Cage', 5.6, 0.62, 0.1, 1, 1.2],
  ],
  hamlet: [
    ['fire', 0, 0, 0, 1, 0.7],
    ['bohio', 10, 0.1, 0, 1, 3.04],
    ['bohio', 10.4, 0.43, 0, 1, 3.04],
    ['bohio', 10, 0.76, 0, 1, 3.04],
    ['Conuco', 11.6, 0.27, 0, 1, 0],
    ['FishRack', 6.6, 0.6, 0, 1, 0.8, 'x', 0.9],
    ['pots', 5.2, 0.92, 0.2, 0.83, 0.5],
    ['Supplies', 6.4, 0.26, 0.1, 0.8, 0.8],
  ],
}

export type WildProp = Point & { name: string; yaw: number; size: number; bars: (Point & { r: number })[] }

// Each site is turned its own way, so two camps never match
const turn = (w: WildSite) => (w.n * 0.37 + w.site * 0.11 + 0.07) % 1

export function wildProps(w: WildSite): WildProp[] {
  const t = turn(w)
  return LAYOUT[w.kind].map(([name, d, at, face, size, r, along, half = 0]) => {
    const b = (t + at) * tau, p = step(w, b, d), yaw = -b + face * tau // three's rotation.y: local +z looks at the centre at -b
    const ax = along === 'x' ? { x: Math.cos(yaw), z: -Math.sin(yaw) } : { x: Math.sin(yaw), z: Math.cos(yaw) }
    const bars = !r ? [] : along ? [-1, 1].map((k) => ({ x: p.x + ax.x * half * size * k, z: p.z + ax.z * half * size * k, r: r * size })) : [{ ...p, r: r * size }]
    return { ...p, name, yaw, size, bars }
  })
}

// The ground a site keeps clear of trees: its own circle, or (a hunt has none) the ground round its den
export const wildCuts = (w: WildSite): (Point & { r: number })[] =>
  w.r ? [{ x: w.x, z: w.z, r: w.r }] : wildProps(w).filter((o) => o.bars.length).map((o) => ({ x: o.x, z: o.z, r: 5.5 }))
