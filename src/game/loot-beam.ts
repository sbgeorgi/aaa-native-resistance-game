import * as T from 'three'
import { RARITIES_ORDER, RARITY_COLORS, type ItemInstance, type Rarity } from './items'
import { ground } from './world'

// A dropped item on the ground: T3's groundItems entity (simulation.ts, C4). Read-only here.
export interface GroundItemLike {
  item: ItemInstance
  x: number
  z: number
  age: number // seconds since the drop
}

// Beam height runs from 6 m (normal) to 14 m (ancestral) (spec 9.1, DESIGN). Rarities between them are spaced evenly by RARITIES_ORDER.
const BEAM_MIN_H = 6
const BEAM_MAX_H = 14
// Spec 9.1 says the beam fades after 60 s unpicked, but gives no fade length. It is hidden at 60 s with no fade (open question).
const BEAM_TTL_S = 60
// shortcut: visual radius with no spec value, tune by eye, no gameplay effect
const BEAM_RADIUS = 0.08

// Unit-height open cylinder with its base at the origin, so scale.y is the height in metres. Shared by every beam.
const geometry = new T.CylinderGeometry(BEAM_RADIUS, BEAM_RADIUS, 1, 8, 1, true)
geometry.translate(0, 0.5, 0)
const materials = new Map<Rarity, T.MeshBasicMaterial>()
function materialFor(rarity: Rarity): T.MeshBasicMaterial {
  let m = materials.get(rarity)
  if (!m) {
    m = new T.MeshBasicMaterial({ color: RARITY_COLORS[rarity].beam, transparent: true, blending: T.AdditiveBlending, depthWrite: false })
    materials.set(rarity, m)
  }
  return m
}

export const beamHeight = (rarity: Rarity) =>
  BEAM_MIN_H + ((BEAM_MAX_H - BEAM_MIN_H) * RARITIES_ORDER.indexOf(rarity)) / (RARITIES_ORDER.length - 1)

// One additive beam per ground item, keyed by item uid. sync() is cheap: a beam is built once per drop and removed when the drop leaves the list.
export function createLootBeams(parent: T.Object3D) {
  const beams = new Map<string, T.Mesh>()
  return {
    sync(drops: readonly GroundItemLike[]) {
      const live = new Set<string>()
      for (const d of drops) {
        const uid = d.item.uid
        live.add(uid)
        let beam = beams.get(uid)
        if (!beam) {
          beam = new T.Mesh(geometry, materialFor(d.item.rarity))
          beam.position.set(d.x, ground({ x: d.x, z: d.z }), d.z)
          beam.scale.y = beamHeight(d.item.rarity)
          parent.add(beam)
          beams.set(uid, beam)
        }
        beam.visible = d.age < BEAM_TTL_S
      }
      for (const [uid, beam] of beams) {
        if (live.has(uid)) continue
        beam.removeFromParent()
        beams.delete(uid)
      }
    },
    dispose() {
      for (const beam of beams.values()) beam.removeFromParent()
      beams.clear()
    },
  }
}
