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
// shortcut: a failed model is retried only on the next attach after this long (gear change), never per frame (Critic M6); add backoff if
// files ever go missing in production
const FORGED_RETRY_MS = 30_000

// Forged-GLB cache by model file. One request at a time per file (B actors.ts:156 re-requested every frame).
type Forged = T.Group | 'loading' | { failedAt: number }
const forged = new Map<string, Forged>()
const halves = new Map<string, T.Group>()
const loader = new GLTFLoader()
// Actors whose last attach waited on a forged model; re-run when that load settles.
const worn = new WeakMap<Actor, { equipped: Equipped; weapon: number }>()
const waiting = new Set<Actor>()

// The ITEM_MODEL_NAMES key an item draws with: its unique's model first, then its base's (assets.ts). undefined = procedural.
export function itemModelKey(item: Pick<ItemInstance, 'baseId' | 'uniqueId'>): string | undefined {
  if (item.uniqueId && Object.hasOwn(ITEM_MODEL_NAMES, item.uniqueId)) return item.uniqueId
  return Object.hasOwn(ITEM_MODEL_NAMES, item.baseId) ? item.baseId : undefined
}

// The cached scene of a model key, requesting it when absent (or failed longer ago than FORGED_RETRY_MS). 'loading' until it settles.
export function requestForged(key: string): T.Group | 'loading' | 'failed' {
  const name = ITEM_MODEL_NAMES[key],
    url = itemModelUrl(key),
    c = forged.get(name)
  if (!url) return 'failed'
  if (c instanceof T.Group || c === 'loading') return c
  if (c && performance.now() - c.failedAt < FORGED_RETRY_MS) return 'failed'
  forged.set(name, 'loading')
  loader
    .loadAsync(url)
    .then(
      (g) => {
        g.scene.traverse((o) => {
          if (o instanceof T.Mesh) o.castShadow = o.receiveShadow = true
        })
        forged.set(name, g.scene)
      },
      () => forged.set(name, { failedAt: performance.now() }),
    )
    .finally(() => {
      for (const a of [...waiting]) {
        const w = worn.get(a)
        if (w) attachGear(a, w.equipped, w.weapon)
      }
    })
  return 'loading'
}

// Mount transform of each forged model in its bone's local space, sized to the Amana rig: weapons match the procedural loadout grip
// (actors.ts gear(): grip 0.26 m below the hand, tip toward -Z), armour wraps the bone it rides. Tuned against a render of the rig.
type Mount = { p: [number, number, number]; r: [number, number, number]; s: number }
const GRIP: Mount['r'] = [-Math.PI / 2, 0, 0] // model +Y (tip) to -Z
const MOUNT: Record<string, Mount> = {
  'macana-obsidian': { p: [0, 0.23, 0], r: [0, 0, 0], s: 0.7 }, // upright like the CarvedClub it replaces (hand y -0.15..0.71)
  'tidecall-staff': { p: [0.026, -0.26, -0.05], r: GRIP, s: 0.92 },
  'azagaya-harpoon': { p: [0.026, -0.26, -0.3], r: GRIP, s: 0.92 },
  'sovereign-glaive': { p: [0.026, -0.26, -0.3], r: GRIP, s: 0.92 },
  'guayacan-bow': { p: [0.05, -0.04, 0], r: [-0.19, Math.PI, 0], s: 0.92 }, // as the IslandBow: limbs on Y, nocked arrow to -Z
  'pedernal-dagger': { p: [0.026, -0.26, -0.1], r: GRIP, s: 0.85 },
  'sunfire-atlatl': { p: [0.026, -0.26, -0.12], r: GRIP, s: 0.95 },
  'toledo-sabre': { p: [0.026, -0.26, -0.12], r: GRIP, s: 0.95 },
  'shield-chimalli': { p: [-0.06, -0.21, -0.14], r: [-0.55, 0.6, 0.25], s: 0.88 },
  'helm-ironclad-morion': { p: [0, 0.135, 0.01], r: [0, 0, 0], s: 0.76 },
  'helm-sun-crown': { p: [0, 0.135, 0.01], r: [0, 0, 0], s: 0.76 },
  'chest-jaguar-cuirass': { p: [0, -0.06, 0], r: [0, 0, 0], s: 1 },
  'chest-reef-mantle': { p: [0, -0.06, 0], r: [0, 0, 0], s: 1 },
  'gloves-coral-bracers': { p: [0, 0.05, 0], r: [0, 0, 0], s: 0.6 },
  'boots-wind-sandals': { p: [0, -0.4, 0], r: [0, 0, 0], s: 0.6 },
  'amulet-zemi-heart': { p: [0, 0.12, -0.14], r: [0, 0, 0], s: 0.35 },
  'ring-serpent-jade': { p: [0, -0.12, 0], r: [Math.PI / 2, 0, 0], s: 0.12 },
}
// Gloves and boots models hold a pair side by side (+X right, -X left); each hand or foot takes its own half.
const PAIRED = new Set(['gloves-coral-bracers', 'boots-wind-sandals'])

// Triangles of a paired model on one side of x = 0, re-centred on x. Built once per model and side.
function half(name: string, scene: T.Group, side: 1 | -1): T.Group {
  const key = name + side
  const cached = halves.get(key)
  if (cached) return cached
  const g = new T.Group()
  scene.updateMatrixWorld(true)
  let lo = Infinity,
    hi = -Infinity
  scene.traverse((o) => {
    if (!(o instanceof T.Mesh)) return
    const src = o.geometry.clone().applyMatrix4(o.matrixWorld)
    const flat = src.index ? src.toNonIndexed() : src
    const pos = flat.getAttribute('position')
    const keep: number[] = []
    for (let t = 0; t < pos.count; t += 3) if ((pos.getX(t) + pos.getX(t + 1) + pos.getX(t + 2)) * side > 0) keep.push(t)
    if (!keep.length) return
    const geo = new T.BufferGeometry()
    for (const [attr, a] of Object.entries(flat.attributes) as [string, T.BufferAttribute][]) {
      const n = a.itemSize,
        out = new Float32Array(keep.length * 3 * n)
      keep.forEach((t, k) => {
        for (let v = 0; v < 3; v++) for (let c = 0; c < n; c++) out[(k * 3 + v) * n + c] = a.getComponent(t + v, c)
      })
      geo.setAttribute(attr, new T.BufferAttribute(out, n))
    }
    geo.computeBoundingBox()
    lo = Math.min(lo, geo.boundingBox!.min.x)
    hi = Math.max(hi, geo.boundingBox!.max.x)
    const m = new T.Mesh(geo, o.material)
    m.castShadow = m.receiveShadow = true
    g.add(m)
  })
  for (const m of g.children) (m as T.Mesh).geometry.translate(-(lo + hi) / 2, 0, 0)
  halves.set(key, g)
  return g
}

const material = (color: number | string) => new T.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.2 })
function part(geo: T.BufferGeometry, color: number | string, pos: [number, number, number], rot: [number, number, number] = [0, 0, 0]) {
  const m = new T.Mesh(geo, material(color))
  m.position.set(...pos)
  m.rotation.set(...rot)
  return m
}

// One procedural piece per slot, in the local space of the bone it mounts on (the bone list is in mountsOf).
export function procedural(slot: Slot, base: BaseDef, rarity: ItemInstance['rarity']): T.Group {
  const color = PALETTE[BASES.indexOf(base) % PALETTE.length],
    g = new T.Group()
  switch (slot) {
    case 'offhand':
      g.add(part(new T.CylinderGeometry(0.14, 0.14, 0.03, 16), color, [0, -0.08, 0.04], [Math.PI / 2, 0, 0]))
      break
    case 'helm':
      g.add(part(new T.SphereGeometry(0.13, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), color, [0, 0.14, 0]))
      break
    case 'chest':
      g.add(part(new T.CylinderGeometry(0.16, 0.18, 0.26, 12, 1, true), color, [0, -0.04, 0]))
      break
    case 'gloves':
      g.add(part(new T.CylinderGeometry(0.04, 0.045, 0.06, 8), color, [0, -0.02, 0]))
      break
    case 'boots':
      g.add(part(new T.CylinderGeometry(0.06, 0.065, 0.12, 8), color, [0, -0.4, 0])) // the Foot bone pivots at the knee
      break
    case 'amulet':
      g.add(part(new T.SphereGeometry(0.03, 10, 8), color, [0, 0.1, -0.14])) // the figure faces -Z
      break
    case 'ring1':
    case 'ring2':
      g.add(part(new T.TorusGeometry(0.02, 0.006, 6, 12), RARITY_COLORS[rarity].hex, [0, -0.12, 0], [Math.PI / 2, 0, 0]))
      break
  }
  return g
}

// Candidate bones per object; the first one the figure has wins. Gloves and boots take one piece per side (right first).
// The weapon mounts inside actors.ts's loadout group of its school (`Weapon<i>`), so it draws and stows with it.
function mountsOf(slot: Slot, weapon: number, school: number | undefined): string[][] {
  switch (slot) {
    case 'weapon':
      return school === undefined ? [] : [['Weapon' + school]]
    case 'offhand':
      return [weapon === BOW_SCHOOL ? ['Back'] : ['HandL']]
    case 'helm':
      return [['Head']]
    case 'amulet': // hangs on the chest, so the head turn does not swing it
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

// A forged piece placed for its bone; paired models give each side its half.
function forgedPiece(name: string, scene: T.Group, side: 1 | -1 | 0): T.Object3D {
  const piece = (side && PAIRED.has(name) ? half(name, scene, side) : scene).clone(true)
  const m = MOUNT[name]
  if (m) {
    piece.position.set(...m.p)
    piece.rotation.set(...m.r)
    piece.scale.setScalar(m.s)
  }
  piece.userData.forged = true
  return piece
}

// Mount the equipped gear on the actor's bones. Idempotent: each slot's previous piece is removed before the new one is added.
// weapon is journey.weapon (the drawn school). A weapon with a forged model replaces the procedural mesh of its loadout group; without one
// the loadout's own mesh (actors.ts gear()) shows, as before.
export function attachGear(actor: Actor, equipped: Equipped, weapon: number): void {
  const figure = actor.figure
  worn.set(actor, { equipped, weapon })
  waiting.delete(actor)
  let pending = false
  for (const slot of SLOTS) {
    const stale: T.Object3D[] = []
    figure.traverse((o) => {
      if (o.userData.slot === slot) stale.push(o)
    })
    for (const o of stale) {
      const host = o.parent
      o.removeFromParent()
      dispose(o)
      if (slot === 'weapon') host?.children.forEach((c) => (c.visible = true))
    }
    const item = equipped[slot]
    const base = item && BASE_BY_ID[item.baseId]
    if (!item || !base) continue
    const key = itemModelKey(item),
      name = key && ITEM_MODEL_NAMES[key]
    const scene = key ? requestForged(key) : 'failed'
    if (scene === 'loading') pending = true
    if (slot === 'weapon' && !(scene instanceof T.Group)) continue // the loadout mesh stays
    mountsOf(slot, weapon, base.weaponSchool).forEach((candidates, i, all) => {
      const bone = candidates.map((n) => figure.getObjectByName(n)).find((b) => b !== undefined)
      if (!bone) return
      const side = all.length < 2 ? 0 : i === 0 ? 1 : -1
      const piece = name && scene instanceof T.Group ? forgedPiece(name, scene, side) : procedural(slot, base, item.rarity)
      if (slot === 'weapon') bone.children.forEach((c) => (c.visible = false))
      piece.userData.slot = slot
      bone.add(piece)
    })
  }
  if (pending) waiting.add(actor)
}
