import * as T from 'three'
import { RARITIES_ORDER, RARITY_COLORS, type ItemInstance, type Rarity } from './items'
import { GROUND_TTL_S } from './simulation'
import { ground } from './world'

// A dropped item on the ground: T3's groundItems entity (simulation.ts, C4). Read-only here.
interface GroundItemLike {
  item: ItemInstance
  x: number
  z: number
  age: number // seconds since the drop
}

// Beam height runs from 6 m (normal) to 14 m (ancestral) (spec 9.1, DESIGN). Rarities between them are spaced evenly by RARITIES_ORDER.
const BEAM_MIN_H = 6
const BEAM_MAX_H = 14
// Spec 9.1: the beam fades after 60 s unpicked (GROUND_TTL_S, the item expires then). shortcut: no spec fade length, 8 s by eye
const FADE_S = 8
// shortcut: visual radius with no spec value, tune by eye, no gameplay effect. Rarer drops get a thicker beam (up to 2.5x).
const BEAM_RADIUS = 0.11
const beamWidth = (rarity: Rarity) => 1 + (1.5 * RARITIES_ORDER.indexOf(rarity)) / (RARITIES_ORDER.length - 1)

// Unit-height open cylinder with its base at the origin, so scale.y is the height in metres. Shared by every beam.
const geometry = new T.CylinderGeometry(BEAM_RADIUS, BEAM_RADIUS, 1, 8, 1, true)
geometry.translate(0, 0.5, 0)
// The landing ring at the foot of a beam, flat on the ground. Shared too.
const ringGeometry = new T.RingGeometry(0.34, 0.46, 24)
ringGeometry.rotateX(-Math.PI / 2)
const materials = new Map<Rarity, T.MeshBasicMaterial>()
function materialFor(rarity: Rarity): T.MeshBasicMaterial {
  let m = materials.get(rarity)
  if (!m) {
    m = new T.MeshBasicMaterial({ color: RARITY_COLORS[rarity].beam, transparent: true, blending: T.AdditiveBlending, depthWrite: false })
    materials.set(rarity, m)
  }
  return m
}

const beamHeight = (rarity: Rarity) =>
  BEAM_MIN_H + ((BEAM_MAX_H - BEAM_MIN_H) * RARITIES_ORDER.indexOf(rarity)) / (RARITIES_ORDER.length - 1)

// One additive beam per ground item, keyed by item uid. sync() runs every frame and allocates nothing in steady state: a beam is built
// once per drop, gets its own material only when it starts to fade, and is removed when the drop leaves the list.
export function createLootBeams(parent: T.Object3D) {
  const beams = new Map<string, T.Mesh>()
  const live = new Set<string>()
  const drop = (uid: string, beam: T.Mesh) => {
    beam.removeFromParent()
    if (beam.material !== materialFor((beam.userData as { rarity: Rarity }).rarity)) (beam.material as T.Material).dispose()
    beams.delete(uid)
  }
  return {
    sync(drops: readonly GroundItemLike[]) {
      if (!drops.length && !beams.size) return
      live.clear()
      for (const d of drops) {
        const uid = d.item.uid
        live.add(uid)
        let beam = beams.get(uid)
        if (!beam) {
          beam = new T.Mesh(geometry, materialFor(d.item.rarity))
          beam.userData = { rarity: d.item.rarity }
          beam.position.set(d.x, ground({ x: d.x, z: d.z }), d.z)
          beam.scale.set(beamWidth(d.item.rarity), beamHeight(d.item.rarity), beamWidth(d.item.rarity))
          const ring = new T.Mesh(ringGeometry, beam.material)
          ring.position.y = 0.06 / beam.scale.y // the parent scales y by the beam height
          beam.add(ring)
          parent.add(beam)
          beams.set(uid, beam)
        }
        const left = GROUND_TTL_S - d.age
        if (left < FADE_S) {
          if (beam.material === materialFor(d.item.rarity)) {
            beam.material = materialFor(d.item.rarity).clone()
            ;(beam.children[0] as T.Mesh).material = beam.material
          }
          ;(beam.material as T.MeshBasicMaterial).opacity = Math.max(0, left / FADE_S)
        }
      }
      for (const [uid, beam] of beams) if (!live.has(uid)) drop(uid, beam)
    },
    dispose() {
      for (const [uid, beam] of beams) drop(uid, beam)
    },
  }
}
