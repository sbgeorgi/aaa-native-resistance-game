import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import type { Actor } from './actor'
import { ITEM_MODEL_NAMES, itemModelUrl } from './assets'
import { BASE_BY_ID, BASES, RARITY_COLORS, SLOTS, type BaseDef, type ItemInstance, type Slot } from './items'

type Equipped = Partial<Record<Slot, ItemInstance>>

// Catalog index of the bow. actors.ts loadout puts the bow on HandL, so an offhand rides the Back bone instead (Critic H9).
const BOW_SCHOOL = 3
// Per-base variant colour, by catalog order. Placeholder look until art exists (no source value).
const PALETTE = [0x8a5a33, 0x3f6e7a, 0x9c8a4e, 0x5e4a7a]

// Forged-GLB cache. A failure stays as a 'failed' marker and is never retried (one try per model; B actors.ts:156 re-requested every frame).
type Forged = T.Group | 'loading' | 'failed'
const forged = new Map<string, Forged>()
const loader = new GLTFLoader()
// Actors whose last attach still waited on a forged model; re-run when that load settles.
const worn = new WeakMap<Actor, Equipped>()
const waiting = new Set<Actor>()

function requestForged(id: string) {
  if (forged.has(id)) return
  forged.set(id, 'loading')
  loader
    .loadAsync(itemModelUrl(id))
    .then(
      (g) => forged.set(id, g.scene),
      () => forged.set(id, 'failed'),
    )
    .finally(() => {
      for (const a of [...waiting]) attachGear(a, worn.get(a) ?? {})
    })
}

const material = (color: number | string) => new T.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.2 })
function part(geo: T.BufferGeometry, color: number | string, pos: [number, number, number], rot: [number, number, number] = [0, 0, 0]) {
  const m = new T.Mesh(geo, material(color))
  m.position.set(...pos)
  m.rotation.set(...rot)
  return m
}

// One procedural piece per slot, in the local space of the bone it mounts on (the bone list is in mountsOf).
function procedural(slot: Slot, base: BaseDef, rarity: ItemInstance['rarity']): T.Group {
  const color = PALETTE[BASES.indexOf(base) % PALETTE.length],
    g = new T.Group()
  switch (slot) {
    case 'offhand':
      g.add(part(new T.CylinderGeometry(0.14, 0.14, 0.03, 16), color, [0, -0.08, 0.04], [Math.PI / 2, 0, 0]))
      break
    case 'helm':
      g.add(part(new T.SphereGeometry(0.13, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), color, [0, 0.08, 0]))
      break
    case 'chest':
      g.add(part(new T.CylinderGeometry(0.16, 0.18, 0.26, 12, 1, true), color, [0, -0.04, 0]))
      break
    case 'gloves':
      g.add(part(new T.CylinderGeometry(0.04, 0.045, 0.06, 8), color, [0, -0.02, 0]))
      break
    case 'boots':
      g.add(part(new T.CylinderGeometry(0.06, 0.065, 0.12, 8), color, [0, 0.04, 0]))
      break
    case 'amulet':
      g.add(part(new T.SphereGeometry(0.03, 10, 8), color, [0, -0.12, 0.1]))
      break
    case 'ring1':
    case 'ring2':
      g.add(part(new T.TorusGeometry(0.02, 0.006, 6, 12), RARITY_COLORS[rarity].hex, [0, -0.12, 0], [Math.PI / 2, 0, 0]))
      break
  }
  return g
}

// Candidate bones per object; the first one the figure has wins. Gloves and boots take one piece per side.
function mountsOf(slot: Slot, equipped: Equipped): string[][] {
  switch (slot) {
    case 'offhand':
      return [equipped.weapon && BASE_BY_ID[equipped.weapon.baseId]?.weaponSchool === BOW_SCHOOL ? ['Back'] : ['HandL']]
    case 'helm':
    case 'amulet':
      return [['Head']]
    case 'chest':
      return [['Chest', 'Torso']] // actor.ts:171 falls back to Torso when there is no Chest bone
    case 'gloves':
      return [['HandR'], ['HandL']]
    case 'boots':
      return [['FootR', 'LegR'], ['FootL', 'LegL']]
    case 'ring1':
      return [['HandL']]
    case 'ring2':
      return [['HandR']]
    default:
      return []
  }
}

function dispose(o: T.Object3D) {
  if (o.userData.forged) return // a forged clone shares its cached geometry and materials
  o.traverse((c) => {
    if (c instanceof T.Mesh) {
      const m = c.material as T.Material
      c.geometry.dispose()
      m.dispose()
    }
  })
}

// Mount the equipped gear on the actor's bones. Idempotent: each slot's previous piece is removed before the new one is added.
// The weapon slot is not handled here; the weapon stays the actor's own loadout (actors.ts, setWeapon in simulation.ts).
export function attachGear(actor: Actor, equipped: Equipped): void {
  const figure = actor.figure
  worn.set(actor, equipped)
  waiting.delete(actor)
  let pending = false
  for (const slot of SLOTS) {
    if (slot === 'weapon') continue
    const stale: T.Object3D[] = []
    figure.traverse((o) => {
      if (o.userData.slot === slot) stale.push(o)
    })
    for (const o of stale) {
      o.removeFromParent()
      dispose(o)
    }
    const item = equipped[slot]
    const base = item && BASE_BY_ID[item.baseId]
    if (!item || !base) continue
    const useForged = ITEM_MODEL_NAMES.includes(base.id)
    if (useForged) requestForged(base.id)
    const scene = useForged ? forged.get(base.id) : undefined
    if (scene === 'loading') pending = true
    for (const candidates of mountsOf(slot, equipped)) {
      const bone = candidates.map((n) => figure.getObjectByName(n)).find((b) => b !== undefined)
      if (!bone) continue
      const clone = scene instanceof T.Group ? scene.clone(true) : undefined
      const piece = clone ?? procedural(slot, base, item.rarity)
      if (clone) clone.userData.forged = true
      piece.userData.slot = slot
      bone.add(piece)
    }
  }
  if (pending) waiting.add(actor)
}
